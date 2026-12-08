// Every kind of execution and rear takedown on Elite bodies, in the execution sandbox on the frozen clock: whether it
// starts and ends, the scene's own measures beside the same scene on an ordinary trooper, errors, and three frames of each
// (before the blow, at it, after) for a contact sheet.
//
//   node tools/shot.mjs --port <yours> --url "/?sandbox=executions&type=elite_trooper" --w 1280 --h 720 --wait 0 \
//     --timeout 3000 --script tools/scripts/elite-exec-check.mjs --out tools/out/<you>/exec/x.png
//
// EXEC_TYPES, EXEC_LIST ("pistol:stand,knife:stand,..."), EXEC_AT ("0.35,0.7,1.2" s), EXEC_CAM (fp | side).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

const DEFAULT_LIST = 'pistol:stand,knife:stand,headRip:stand,grenade:stand,spearHand:stand,boneSpear:stand,faceDent:stand,'
  + 'pistol:kneel,floorPistol:floor,floorKnife:floor,stomp:floor,floorKnife:downed,takedownStab:back,takedownSlit:back,takedownBrute:back,'
  + 'katanaDraw:stand,katanaBehead:stand,katanaSkewer:stand,katanaYSplit:stand,katanaStab:floor';

export default async function (page, { outDir }) {
  const base = new URL(page.url());
  const types = (process.env.EXEC_TYPES ?? 'trooper,elite_trooper,elite_brute,elite_riot,elite_flamer,elite_advisor').split(',');
  const list = (process.env.EXEC_LIST ?? DEFAULT_LIST).split(',').map(s => s.split(':'));
  const times = (process.env.EXEC_AT ?? '0.45,0.9,1.5').split(',').map(Number);
  const cam = process.env.EXEC_CAM ?? 'fp';
  const dir = outDir ?? dirname(process.env.OUT ?? '.');
  const results = [];
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 300)));
  for (const [kind, state] of list) {
    for (const type of types) {
      const url = new URL(base);
      url.searchParams.set('sandbox', 'executions');
      url.searchParams.set('type', type);
      url.searchParams.set('exec', kind);
      url.searchParams.set('state', state);
      url.searchParams.set('cam', cam);
      if (kind.startsWith('katana')) url.searchParams.set('weapon', 'sword');
      else url.searchParams.delete('weapon');
      const before = errors.length;
      const name = `${kind}-${state}-${type}`;
      try {
        await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
        await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
        if (process.env.EXEC_EVAL) await page.evaluate(process.env.EXEC_EVAL);
        const started = await page.evaluate(() => window.__exec.play());
        let at = 0;
        if (started) {
          for (let i = 0; i < times.length; i++) {
            const frames = Math.round((times[i] - at) / (steady.FRAME_MS / 1000));
            await steady.frames(page, frames);
            at = times[i];
            await page.screenshot({ path: join(dir, `${name}-${i}.png`) });
          }
          const length = await page.evaluate(() => window.__exec.metrics().length + (window.__exec.x.scenes.find(s => s.id === window.__exec.metrics().id)?.tail ?? 0));
          await steady.frames(page, Math.max(0, Math.round((length + 1 - at) / (steady.FRAME_MS / 1000))));
        } else await page.screenshot({ path: join(dir, `${name}-0.png`) });
        const m = await page.evaluate(() => {
          const x = window.__exec;
          const v = x.victim?.();
          const e = v?.e ?? v;
          return { metrics: x.metrics(), alive: e?.alive ?? null, running: !!x.x.run };
        });
        results.push({ name, kind, state, type, started: !!started, ...m, errors: errors.slice(before) });
      } catch (err) {
        results.push({ name, kind, state, type, failed: String(err.message ?? err).slice(0, 300), errors: errors.slice(before) });
      }
      writeFileSync(join(dir, `results-${process.env.EXEC_TAG ?? 'a'}.json`), JSON.stringify(results, null, 1));
    }
  }
  return { runs: results.length, notStarted: results.filter(r => !r.started).map(r => r.name), failed: results.filter(r => r.failed).map(r => `${r.name}: ${r.failed}`), errors: errors.slice(0, 10) };
}

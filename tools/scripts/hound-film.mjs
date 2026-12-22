// Films the Graft-Hound's executions (src/sandbox/hound.ts) frame by frame on a frozen clock, several in one browser run.
//   HOUND_JOBS="houndJawRip:first,houndJawRip:side" HOUND_EVERY=5 node tools/shot.mjs --port <yours> --url "/?sandbox=hound" \
//     --wait 0 --timeout 600 --script tools/scripts/hound-film.mjs --out tools/out/<you>/film.png
// Every frame also logs where the dog's head, neck and hips and the player's eye are: <kind>-<view>.json, for tools/scripts/hound-plot.py.
// Writes <kind>-<view>-<ms>.jpg beside --out, one every HOUND_EVERY frames of 16 ms, and returns what the game logged.
import { writeFileSync } from 'node:fs';
import * as steady from './lib/steady.mjs';

/** World places this frame, metres: the live or dead dog's own bones, or in two, the piece still in the hand. */
const probe = () => {
  const h = window.__hound, s = h.scene, torn = s?.torn?.root.visible ? s.torn : null;
  const at = b => { const e = b.matrixWorld.elements; return [e[12], e[13], e[14]].map(v => +v.toFixed(4)); };
  const e = h.ctx.player.eye, bones = h.e?.char?.bones;
  const row = { t: s?.t ?? null, killed: !!s?.killed, eye: [e.x, e.y, e.z], pitch: h.ctx.player.pitch, yaw: h.ctx.player.yaw };
  if (torn) for (const k of ['upper', 'lower']) row[k] = s.held[k].thrown ? null : { head: at(torn[k].bones[4]), chest: at(torn[k].bones[2]), hip: at(torn[k].bones[0]) };
  else if (bones?.[0]) Object.assign(row, { head: at(bones[4]), neck: at(bones[3]), chest: at(bones[2]), hip: at(bones[0]), paw: at(bones[15]) });
  return row;
};

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

export default async function (page, { outDir }) {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.stack ?? e).slice(0, 500)));
  await steady.ready(page, { until: '!!window.__hound', timeout: 90000 });
  await steady.frames(page, 20);
  const every = Number(process.env.HOUND_EVERY ?? 5), only = (process.env.HOUND_AT ?? '').split(',').filter(Boolean).map(Number);
  const done = [];
  for (const job of (process.env.HOUND_JOBS ?? 'houndJawRip:first').split(',')) {
    const [kind, view = 'first', far = '6.2'] = job.split(':');
    await page.evaluate(([k, v, d]) => window.__hound.play(k, v, d), [kind, view, Number(far)]);
    let waited = 0;
    while (waited < 500 && !(await page.evaluate(() => !!window.__hound.scene))) { await steady.frames(page, 2); waited += 2; }
    // With HOUND_AT, straight to those moments (ms from the catch; past 3000: that long after the scene is over).
    let after = 0;
    const motion = [];
    const targets = only.slice();
    for (let i = 0; i < 400 && after < Number(process.env.HOUND_AFTER ?? 45); i++) {
      const t = await page.evaluate(() => window.__hound.scene?.t ?? null);
      const ms = t === null ? 3000 + after * 16 : Math.round(t * 1000);
      if (!only.length || ms >= targets[0]) {
        while (targets.length && targets[0] <= ms) targets.shift();
        await page.screenshot({ path: `${outDir}/${kind}-${view}-${String(ms + 1000).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 });
        if (only.length && !targets.length) break;
      }
      const n = only.length ? Math.max(1, Math.min(6, Math.ceil((targets[0] - ms) / 16))) : every;
      for (let k = 0; k < n; k++) { await steady.frames(page, 1); motion.push(await page.evaluate(probe)); }
      if (t === null) after += n;
    }
    writeFileSync(`${outDir}/${kind}-${view}.json`, JSON.stringify(motion));
    done.push({ job, waited });
  }
  return { done, errors: errors.slice(0, 4), log: await page.evaluate(() => window.__hound.log) };
}

// Executions on a creature, many scenes on one page: first person and side on, one row a scene, on the frozen clock.
//
//   EXEC_SET=bare node tools/shot.mjs --port <yours> --url "/?sandbox=executions&type=spitter&warm=0" --w 960 --h 600 --dpr 1 \
//     --wait 0 --timeout 280 --script tools/scripts/exec-creatures.mjs --out tools/out/<you>/spitter-bare.png
//
// Many at once: EXEC_JOBS="husk:floor1,spitter:katana1,..." films the list on EXEC_PAGES pages (default 3) of the one browser, one sheet a job
// (<out's folder>/<type>-<set>-sheet.png); start it with any `type` in the url.
//
// EXEC_SET: bare1, bare2, floor1, floor2, back, fours, katana1, katana2, claymore1, claymore2, anvil, furrow1, furrow2; or EXEC_LIST="scene:state:weapon,...".
// The sheet is <out>-sheet.png: six first-person moments round the kill, and four from the side under them. Prints each scene's metrics.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as steady from './lib/steady.mjs';

const on = (ids, state, weapon = '') => ids.split(' ').map(id => [id, state, weapon]);
const SETS = {
  bare1: on('pistol knife headRip boneSpear', 'stand'),
  bare2: on('spearHand faceDent headChop backhand grenade', 'stand'),
  floor1: [...on('stomp floorPistol floorKnife', 'floor'), ...on('stomp', 'downed')],
  floor2: [...on('katanaStab katanaReversal', 'downed', 'sword'),
    ...on('claymoreStake', 'downed', 'greatsword'), ...on('furrowPin furrowChop', 'downed', 'furrow')],
  back: on('takedownStab takedownBack takedownSlit takedownBrute', 'back'),
  fours: [...on('foursFace', 'fours', 'crowbar'), ...on('foursStock', 'fours', 'smg'), ...on('foursPistol', 'fours', 'judge'),
    ...on('katanaFours', 'fours', 'sword'), ...on('claymoreFours', 'fours', 'greatsword'), ...on('furrowFours', 'fours', 'furrow')],
  katana1: on('katanaDraw katanaBehead katanaSkewer katanaCuts katanaRise', 'stand', 'sword'),
  katana2: on('katanaSpin katanaFace katanaBash katanaBisect katanaYSplit', 'stand', 'sword'),
  claymore1: on('claymoreCrownfall claymoreUndertow claymoreReaper claymoreSaltire', 'stand', 'greatsword'),
  claymore2: on('claymoreBreaker claymoreMillwheel', 'stand', 'greatsword'),
  anvil: on('claymoreAnvil', 'downed', 'greatsword'),
  furrow1: on('furrowRam furrowSwitchback furrowReap furrowLift', 'stand', 'furrow'),
  furrow2: on('furrowCrosscut furrowTriple furrowTwist', 'stand', 'furrow'),
};
const OUT = process.argv[process.argv.indexOf('--out') + 1].replace(/\.png$/, '');

export const before = page => steady.install(page, { seed: 1 });

/** Many 16 ms frames in one call: nothing is loading by now, so the per-frame wait for downloads is not needed. */
const run = (page, n) => page.evaluate(ms => globalThis.__pwClock.controller.runFor(ms), n * steady.FRAME_MS);

export default async function (page) {
  if (!process.env.EXEC_JOBS) return film(page, process.env.EXEC_LIST ? process.env.EXEC_LIST.split(',').map(x => x.split(':')) : SETS[process.env.EXEC_SET ?? 'bare1'], OUT);
  const jobs = process.env.EXEC_JOBS.split(',').map(x => x.split(':')), url = page.url(), done = [];
  await page.goto('about:blank');
  await Promise.all(Array.from({ length: Number(process.env.EXEC_PAGES ?? 3) }, async () => {
    for (let job; (job = jobs.shift());) {
      const [type, set] = job, // The frozen clock is a context's: one each.
        context = await page.context().browser().newContext({ viewport: page.viewportSize() }), p = await context.newPage();
      try {
        await before(p);
        await p.goto(url.replace(/type=[^&]*/, `type=${type}`));
        await film(p, SETS[set], join(dirname(OUT), `${type}-${set}`));
        done.push(`${type}:${set}`);
      } catch (e) { done.push(`${type}:${set} FAILED ${e}`); }
      console.error(done.at(-1));
      await context.close();
    }
  }));
  return done;
}

async function film(page, list, OUT) {
  await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  const rows = [], results = [];
  for (const [id, state, weapon] of list) {
    await page.evaluate(([k, st, w]) => window.__exec.again(k, st, w || null), [id, state, weapon]);
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      await run(page, 10);
      ready = await page.evaluate(() => window.__exec.ready);
    }
    // Fours, floor and the rest: whatever the body looks like before F.
    const start = await page.evaluate(k => {
      const x = window.__exec, ok = x.play(k);
      // A scene whose conditions this body fails is replaced by another: say which one really played.
      return { ok, played: x.x.run?.scene.id, killAt: x.x.metrics.killAt, length: x.x.metrics.length };
    }, id);
    const tiles = [];
    if (!start.ok) { results.push({ id, state, ready, started: false }); continue; }
    const { killAt: k, length } = start;
    const plan = [...[0.2, k - 0.14, k - 0.03, k + 0.05, k + 0.2, length - 0.12].map(t => ({ t, side: false })),
      ...[k - 0.2, k - 0.02, k + 0.1, k + 0.5].map(t => ({ t, side: true }))].sort((a, b) => a.t - b.t);
    let done = 0;
    for (const shot of plan) {
      const f = Math.max(done + 1, Math.round(shot.t * 1000 / steady.FRAME_MS));
      if (shot.side) {
        await run(page, f - 1 - done);
        await page.evaluate(() => {
          const { ctx, victim } = window.__exec, a = ctx.player.position, b = victim().char.bones[0].getWorldPosition(ctx.player.position.clone());
          const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const px = mx - (b.z - a.z) / d * 1.7, pz = mz + (b.x - a.x) / d * 1.7;
          ctx.camera.setSeat({ position: a.clone().set(px, 1.35, pz), yaw: Math.atan2(-(mx - px), -(mz - pz)), pitch: -0.14, roll: 0, shake: 0 });
          ctx.render.viewScene.visible = false;
        });
        await run(page, 1);
      } else await run(page, f - done);
      done = f;
      tiles.push({ ...shot, data: (await page.screenshot({ type: 'jpeg', quality: 80 })).toString('base64') });
      if (shot.side) await page.evaluate(() => { window.__exec.ctx.camera.setSeat(null); window.__exec.ctx.render.viewScene.visible = true; });
    }
    await run(page, Math.max(1, Math.ceil((length + 0.55) / 0.016) - done));
    const m = await page.evaluate(() => {
      const { ctx, victim } = window.__exec, m = window.__exec.metrics();
      const r = v => (typeof v === 'number' ? +v.toFixed(2) : v);
      return { kills: m.kills, cam: r(m.camNearest), L: r(m.contactErrL), R: r(m.contactErrR), jump: r(m.beginJump), hand: r(m.handoffJump), arm: m.armEndSeen,
        hurt: r(m.playerDamage), planeErr: m.planeErr, alive: victim().alive, parked: ctx.player.parked };
    });
    m.played = start.played;
    results.push({ id, state, ...m });
    rows.push({ id, state, m, tiles: [...tiles.filter(t => !t.side), ...tiles.filter(t => t.side)] });
  }
  const type = new URL(page.url()).searchParams.get('type');
  const html = `<body style="margin:0;background:#111;color:#eee;font:13px monospace">${rows.map(r => `<div style="padding:2px 4px">${type} <b style="color:#fc6">${r.id}</b> ${r.m.played === r.id ? '' : `REPLACED BY ${r.m.played}`} ${r.state} cam ${r.m.cam} L ${r.m.L} R ${r.m.R} jump ${r.m.jump} handoff ${r.m.hand} arm ${r.m.arm} hurt ${r.m.hurt} kills ${r.m.kills}</div><div style="display:flex;flex-wrap:wrap">${r.tiles.map(t => `<img width=320 height=200 style="${t.side ? 'outline:1px solid #456' : ''}" src="data:image/jpeg;base64,${t.data}">`).join('')}</div>`).join('')}</body>`;
  const context = await page.context().browser().newContext({ viewport: { width: 1920, height: 100 } });
  const sheet = await context.newPage();
  await sheet.setContent(html);
  await sheet.waitForFunction(() => [...document.images].every(i => i.complete));
  await sheet.screenshot({ path: `${OUT}-sheet.png`, fullPage: true });
  await context.close();
  writeFileSync(`${OUT}.json`, JSON.stringify(results, null, 1));
  return results;
}

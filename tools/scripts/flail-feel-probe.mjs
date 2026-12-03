// The numbers behind tools/scripts/flail-feel.mjs: holds the Flail's trigger 1.5 s on the Test Range on a frozen clock, then
// lets go for 1 s, and reads every frame how far the camera sits off the player's aim (kick + shake, pitch / yaw / roll) and
// its FOV. Prints per-window peak and mean absolute offsets in degrees.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --script tools/scripts/flail-feel-probe.mjs \
//     --out tools/out/<you>/probe.png        (FLAIL_MODS=flailBolt as in flail-feel.mjs)
import * as steady from './lib/steady.mjs';
import { setup } from './flail-feel.mjs';

export const before = page => steady.install(page, { seed: 1 });

export default async function flailFeelProbe(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page, { until: '!!window.__op2' });
  process.env.FLAIL_CREW = '0';
  await setup(page, h);
  const read = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const cam = ctx.render.camera;
    const p = ctx.player;
    const d = 180 / Math.PI;
    return { t: ctx.time.playerElapsed, p: (cam.rotation.x - p.pitch) * d, y: (cam.rotation.y - p.yaw) * d, r: cam.rotation.z * d, fov: cam.fov, aim: p.pitch * d };
  });
  const rows = [];
  const fired0 = await page.evaluate(() => window.__op2.ctx.weapons.ammo('flail').mag);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  for (let i = 0; i < 94; i++) { await steady.frames(page, 1); rows.push({ ...(await read()), on: true }); }
  const fired = fired0 - await page.evaluate(() => window.__op2.ctx.weapons.ammo('flail').mag);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
  for (let i = 0; i < 62; i++) { await steady.frames(page, 1); rows.push({ ...(await read()), on: false }); }
  const win = (from, to) => {
    const s = rows.slice(from, to);
    const stat = k => ({ peak: +Math.max(...s.map(r => Math.abs(r[k]))).toFixed(3), mean: +(s.reduce((a, r) => a + Math.abs(r[k]), 0) / s.length).toFixed(3) });
    return { pitch: stat('p'), yaw: stat('y'), roll: stat('r'), fovPeak: +Math.max(...s.map(r => r.fov)).toFixed(2) };
  };
  const out = {
    mods: process.env.FLAIL_MODS ?? '', fired,
    first300ms: win(0, 19), last500ms: win(63, 94), after250to1000ms: win(110, 156),
    aimClimbDeg: +(rows[93].aim - rows[0].aim).toFixed(3),
  };
  await h.shot();
  return out;
}

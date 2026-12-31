// The same frozen moment in the Office with one of the renderer's switches off and on, for before and after pictures.
//
//   LOOK_PLACES=lobby,meeting node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1&dev=1&time=night" \
//     --dpr 2 --w 1440 --h 900 --wait 0 --timeout 300 --script tools/scripts/office-look.mjs --out tools/out/<you>/look.png
//
// Writes <place>-off.png and <place>-on.png beside --out, and the graphics card's time for the contact shadow pass both ways.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const PLACES = {
  lobby: [5, 0, 13.5, 5, 1.0, 5, 5], meeting: [-5.4, 4.4, 6.6, -9.7, 5.2, 2.9, 3], open: [25, 4.4, 15, 11, 5.2, 6, 7], break: [-24, 0, 13, -19, 0.8, 6, 5], server: [-16, 0, -7.2, -23, 1.2, -8.6, 4],
  garage: [43, 0, 16, 59, 1, 0, 7], alley: [34, 0, 9, 34, 1.4, -11, 6], corridor: [-20, 0, -4, -8, 1, -5.5, 5], plaza: [17, 0, 38, 3, 1.8, 22, 6], desks: [18, 4.4, 11, 11, 4.9, 6, 3],
};
export async function before(page) { await page.addInitScript(q => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: q, autoQuality: false, music: 0 })), Number(process.env.LOOK_QUALITY ?? 3)); }
export default async function (page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 240000 });
  const out = {};
  await page.evaluate(() => { const { ctx } = window.__op2; ctx.player.modifiers.invulnerable = true; ctx.waves.update = () => {}; document.querySelectorAll('#hud, .hud, #ui').forEach(e => { e.style.visibility = 'hidden'; }); });
  for (const name of (process.env.LOOK_PLACES ?? Object.keys(PLACES).join()).split(',')) {
    const at = PLACES[name];
    await page.evaluate(([x, y, z, tx, ty, tz, far]) => {
      const { ctx } = window.__op2, p = ctx.player, v = p.position.clone();
      for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
      p.teleport(v.set(x, y + 0.1, z), Math.atan2(x - tx, z - tz)); p.pitch = Math.atan2(ty - y - 1.6, Math.hypot(tx - x, tz - z));
      const d = Math.hypot(tx - x, tz - z), dx = (tx - x) / d, dz = (tz - z) / d;
      ['trooper', 'riot', 'gunner'].forEach((id, i) => { const m = ctx.enemies.spawn(id, v.clone().set(x + dx * (far + i % 2) - dz * (i - 1) * 1.5, y, z + dz * (far + i % 2) + dx * (i - 1) * 1.5)); if (m) m.yaw = Math.atan2(-dx, -dz); });
    }, at);
    await sleep(1400);
    const pics = await page.evaluate(async () => {
      const { ctx, game } = window.__op2, r = ctx.render, c = r.renderer.domElement, frame = game.frame, tick = ctx.time.tick, on = r.look?.roomShadow ?? 0;
      game.frame = ctx.time.tick = () => {}; r.viewScene.visible = false;
      const t = ctx.time.realElapsed, keep = ['realDt', 'dt', 'realElapsed'].map(k => [k, Object.getOwnPropertyDescriptor(ctx.time, k)]); for (const [k, v] of [['realDt', 0], ['dt', 0], ['realElapsed', t]]) Object.defineProperty(ctx.time, k, { configurable: true, get: () => v });
      const pic = async s => { r.gtao.setRoom(s); for (let i = 0; i < 30; i++) { r.render(); if (i % 6 === 0) await new Promise(f => setTimeout(f)); } r.render(); return c.toDataURL('image/png'); };
      const gl = r.renderer.getContext(), px = new Uint8Array(4), time = s => { r.gtao.setRoom(s); const l = []; for (let k = 0; k < 12; k++) { gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const a = performance.now(); for (let i = 0; i < 20; i++) r.gtao.renderAo(r.renderer, r.tanHalf); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); l.push((performance.now() - a) / 20); } return +l.sort((a, b) => a - b)[3].toFixed(3); };
      const term = () => { const T = r.gtao.blurred, w = T.width, h = T.height, b = new Uint8Array(w * h * 4); r.renderer.readRenderTargetPixels(T, 0, 0, w, h, b); const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'), im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = b[((h - 1 - y) * w + x) * 4], o = (y * w + x) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = 255; } g.putImageData(im, 0, 0); return cv.toDataURL('image/png'); };
      const off = await pic(0), termOff = term(), lit = await pic(on), termOn = term(), ms = [time(0), time(on)];
      for (const [k, d] of keep) if (d) Object.defineProperty(ctx.time, k, d); else delete ctx.time[k]; game.frame = frame; ctx.time.tick = tick; r.viewScene.visible = true;
      return { off, lit, termOff, termOn, ms };
    });
    for (const k of ['off', 'lit', 'termOff', 'termOn']) writeFileSync(join(outDir, `${name}-${k === 'lit' ? 'on' : k}.png`), Buffer.from(pics[k].split(',')[1], 'base64'));
    out[name] = pics.ms;
  }
  return out;
}

// Does leaving hidden things out change the picture on this map? After CULL_WAIT ms of play the clock is frozen and the view is drawn all
// round (and from a storey up) with everything and then with what is hidden left out; differences over the frame's own noise are counted.
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&autostart=1" --wait 0 --script tools/scripts/cull-check.mjs --out ...
export async function before(page) { await page.addInitScript(() => { localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false, music: 0 })); localStorage.setItem('op2.played.v1', '1'); }); }
export default async function (page, { sleep }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 200000 });
  await page.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
  await sleep(Number(process.env.CULL_WAIT ?? 12000));
  return page.evaluate(async () => {
    const { ctx, game } = window.__op2, r = ctx.render, gl = r.renderer.getContext(), cam = r.camera, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, t = ctx.time.realElapsed;
    game.frame = ctx.time.tick = () => {}; for (const [k, v] of [['realDt', 0], ['dt', 0], ['realElapsed', t]]) Object.defineProperty(ctx.time, k, { configurable: true, get: () => v });
    r.viewScene.visible = false; const at = cam.position.clone(), rows = [];
    const shot = async on => { r.passes.hide = r.passes.shade = on; for (let i = 0; i < 26; i++) { r.render(); gl.finish(); if (i % 4 === 0) await new Promise(f => setTimeout(f, 3)); } r.render(); const b = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, b); return [b, r.lastCalls]; };
    const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 8) n++; return n; };
    for (let i = 0; i < 10; i++) { cam.position.copy(at); if (i > 7) cam.position.y += 4; cam.rotation.set(-0.1 - (i > 7 ? 0.3 : 0), i * 0.785, 0, 'YXZ'); cam.updateMatrixWorld(true); const [a, ca] = await shot(false), [b] = await shot(false), [c, cc] = await shot(true); rows.push([ca, cc, diff(a, b), diff(b, c)]); }
    return { map: ctx.world?.map?.id ?? ctx.world?._def?.id, enemies: ctx.enemies.alive.length, drawsBefore: Math.round(rows.reduce((s, x) => s + x[0], 0) / 10), drawsAfter: Math.round(rows.reduce((s, x) => s + x[1], 0) / 10), worstOverNoise: Math.max(...rows.map(x => x[3] - x[2])), rows };
  });
}

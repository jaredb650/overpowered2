// A slow walk through the Office with everything standing still, each picture drawn without and with the room shadows (post/Gtao.ts).
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1&time=day" --wait 0 --timeout 500 --w 1280 --h 720 \
//     --script tools/scripts/office-shadow-walk.mjs --out <folder>/x.png       (writes off/f0000.jpg and on/f0000.jpg on, 30 a second)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
export { before } from './office-look.mjs';
export default async function (page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 240000 });
  for (const k of ['off', 'on']) mkdirSync(join(outDir, k), { recursive: true });
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, V = p.eye.constructor; ctx.waves.update = () => {}; p.modifiers.invulnerable = true; for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
    p.teleport(new V(25, 4.5, 15), 1);
    for (const [id, x, z] of [['trooper', 19.2, 12.4], ['gunner', 16.4, 10.4], ['riot', 13.4, 11.6], ['trooper', 11.6, 8.6]]) ctx.enemies.spawn(id, new V(x, 4.4, z));
  });
  await sleep(900);
  await page.evaluate(() => {
    const { ctx, game } = window.__op2, r = ctx.render, cam = r.camera, t = ctx.time.realElapsed; game.frame = ctx.time.tick = () => {}; r.viewScene.visible = false;
    for (const [k, v] of [['realDt', 0], ['dt', 0], ['realElapsed', t]]) Object.defineProperty(ctx.time, k, { configurable: true, get: () => v });
    const path = [[24, 15, 18, 11.5], [20.5, 14.2, 15, 9.5], [16.5, 13.8, 12, 8.5], [13.6, 12.8, 9, 6.5]], mix = (a, b, k) => a + (b - a) * k;
    window.__walk = (i, n) => { const u = i / n * (path.length - 1.001), j = Math.floor(u), k0 = u - j, k = k0 * k0 * (3 - 2 * k0), a = path[j], b = path[j + 1], x = mix(a[0], b[0], k), z = mix(a[1], b[1], k); cam.position.set(x, 5.95, z); cam.fov = 75; cam.updateProjectionMatrix(); cam.lookAt(mix(a[2], b[2], k), 4.75, mix(a[3], b[3], k)); cam.updateMatrixWorld(true);
      return [0, 1].map(s => { r.gtao.setRoom(s); for (let q = 0; q < 3; q++) r.render(); return r.renderer.domElement.toDataURL('image/jpeg', 0.93).split(',')[1]; }); };
  });
  const n = 240;
  for (let i = 0; i < n; i++) { const [a, b] = await page.evaluate(([i, n]) => window.__walk(i, n), [i, n]); writeFileSync(join(outDir, 'off', `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(a, 'base64')); writeFileSync(join(outDir, 'on', `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(b, 'base64')); }
  return n;
}

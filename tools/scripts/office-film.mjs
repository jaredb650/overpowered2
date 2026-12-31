// A fight in the Office through the player's eyes on a fixed clock, a picture every other frame, for before and after films.
//   FILM_SECONDS=14 node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1" --wait 0 --timeout 500 --w 1280 --h 720 \
//     --script tools/scripts/office-film.mjs --out <folder>/x.png      (writes f0000.jpg on beside --out, 30 a second)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mulberry32 } from './lib/steady.mjs';
export async function before(page) {
  await page.addInitScript(`Math.random = (${mulberry32})(5);`);
  await page.addInitScript(() => { localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0, quality: 3, autoQuality: false })); localStorage.setItem('op2.played.v1', '1'); });
}
export default async function (page, { outDir }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 200000 });
  await page.evaluate(() => {
    const { ctx, game } = window.__op2, p = ctx.player, V = p.eye.constructor, frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time), c = ctx.render.renderer.domElement;
    game.frame = ctx.time.tick = () => {}; ctx.waves.update = () => {}; p.modifiers.invulnerable = true; ctx.weapons.modifiers.bottomlessMag = true;
    const guns = ['harrow', 'shotgun', 'ultramag', 'gimlet'].filter(g => { try { ctx.weapons.give(g); return true; } catch { return false; } });
    p.teleport(new V(18, 4.5, 13), 1.1); let n = 0, target = null, held = 0; ctx.weapons.switchTo('harrow');
    const spots = [[13.6, 4.4, 11.2], [12.6, 4.4, 13.6], [14.2, 4.4, 9.4], [13, 4.4, 12.4]];
    window.__film = count => { const out = []; for (let k = 0; k < count; k++, n++) {
      if (n % 210 === 0 && n) ctx.weapons.switchTo(guns[(n / 210) % guns.length]);
      if (n % 45 === 0 && ctx.enemies.alive.length < 3) { const s = spots[(n / 45) % 4]; try { ctx.enemies.spawn(['trooper', 'trooper', 'gunner'][(n / 45) % 3], new V(...s)); } catch { /* full */ } }
      if (!target?.alive || n % 240 === 0) { if (target && !target.alive && held < 34) held++; else { held = 0; target = [...ctx.enemies.alive].sort((a, b) => a.position.distanceToSquared(p.eye) - b.position.distanceToSquared(p.eye))[0] ?? target; } }
      let on = false;
      if (target) { const t = new V(0, 0.08, 0).applyMatrix4(target.char.bones[n % 420 < 300 ? 2 : 4].matrixWorld).sub(p.eye), y = Math.atan2(-t.x, -t.z), x = Math.atan2(t.y, Math.hypot(t.x, t.z)); let d = y - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); p.yaw += d * 0.16; p.pitch += (x - p.pitch) * 0.16; on = target.alive && Math.abs(d) < 0.03; }
      p.health = p.maxHealth ?? 100; ctx.input.simulate('fire', on && n % 12 < 7); tick(1 / 60); frame(true); if (n > 40 && n % 2 === 0) out.push(c.toDataURL('image/jpeg', 0.92).split(',')[1]); } return out; };
  });
  let i = 0; const total = Number(process.env.FILM_SECONDS ?? 14) * 60;
  for (let done = 0; done < total; done += 30) for (const raw of await page.evaluate(() => window.__film(30))) writeFileSync(join(outDir, `f${String(i++).padStart(4, '0')}.jpg`), Buffer.from(raw, 'base64'));
  return { frames: i };
}

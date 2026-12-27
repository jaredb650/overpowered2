// The spotter drone's moments, set up for tools/sheet.mjs (frozen clock): the sheet is taken from where this ends.
//
//   FILM=launch node tools/sheet.mjs --port <yours> --url "/?contract=outpost&autostart=1&dev=1" --script tools/scripts/spotter-film.mjs \
//     --frames 24 --every 160 --out tools/out/<you>/launch.png --video tools/out/<you>/launch.mp4
//
// FILM: launch (from beside the radio man), room (following it through the Office: add &map=office), high (the search over the yard),
// lock (the player's own eyes as it finds him), down (shot out of the air, player's eyes), orphan (its man dies).
import * as steady from './lib/steady.mjs';
import { stage } from './spotter-look.mjs';

export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false, music: 0 })));
}

export default async function film(page) {
  const what = process.env.FILM ?? 'launch';
  const until = async (js, most = 3000) => {
    for (let i = 0; i < most; i += 5) {
      if (await page.evaluate(js)) return true;
      await steady.frames(page, 5);
    }
    return false;
  };
  const out = { ready: await until('window.__op2?.game?.state === "playing"') };
  const spot = JSON.parse(process.env.SPOT_AT ?? '{"x":-3,"z":25,"px":5,"pz":36}');
  out.stage = await page.evaluate(stage, spot);
  await steady.frames(page, 40);
  await page.evaluate(what => {
    const { ctx } = window.__op2, sp = ctx.enemies.outpost.spotter, cam = ctx.render.camera;
    const V = ctx.player.position.constructor;
    if (what !== 'lock') { window.__gather = sp.gather; sp.gather = () => 0; }
    document.querySelectorAll('.lab-hint, .lab-aim').forEach(e => e.remove());
    sp.launchNow();
    const d = window.__d = sp.all.find(x => x.alive);
    // Somebody else's camera: `at` and `to` are asked for every frame.
    window.__watch = (at, to, fov = 60) => {
      ctx.viewmodel.update = () => {}; ctx.viewmodel.root.visible = false;
      const eye = new V(), look = new V(); let first = true;
      const hud = document.querySelector('#hud, .hud'); if (hud) hud.style.visibility = 'hidden';
      ctx.camera.update = () => {
        const a = at(d), b = to(d), k = first ? 1 : what === 'room' ? 0.4 : 0.12; first = false;
        eye.lerp(new V(...a), k); look.lerp(new V(...b), k);
        cam.position.copy(eye); cam.lookAt(look); cam.fov = fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      };
    };
    window.__eyes = () => {
      const p = ctx.player;
      const up = sp.update.bind(sp);
      sp.update = (a, b) => { up(a, b); if (window.__hold) return; const t = d.center; p.yaw = Math.atan2(p.position.x - t.x, p.position.z - t.z); p.pitch = Math.atan2(t.y - p.eye.y, Math.hypot(t.x - p.eye.x, t.z - p.eye.z)); };
    };
  }, what);
  if (what === 'launch') {
    await page.evaluate(() => {
      const { ctx } = window.__op2, d = window.__d, e = d.op.e, s = Math.sin(e.yaw), c = Math.cos(e.yaw), b = e.position.clone();
      // From three quarters in front of him, or the nearest side of that with a clear view.
      const from = b.clone().setY(b.y + 1.2); let at = null;
      for (const k of [0.65, -0.65, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2, 3]) {
        const dir = b.clone().set(Math.sin(e.yaw + k), 0.06, Math.cos(e.yaw + k)).normalize();
        if (!at && !ctx.physics.raycast(from, dir, 3.6, 1)) at = from.clone().addScaledVector(dir, 3.2);
      }
      at ??= from.clone().setY(b.y + 3);
      window.__watch(() => at.toArray(), d => [b.x + s * 0.5, Math.max(b.y + 0.75, Math.min(b.y + 3.2, d.pos.y)), b.z + c * 0.5]);
    });
  } else if (what === 'room') {
    await page.evaluate(() => {
      window.__watch(d => [d.pos.x - Math.sin(d.yaw) * 1.25, d.pos.y + 0.16, d.pos.z - Math.cos(d.yaw) * 1.25], d => [d.pos.x + Math.sin(d.yaw) * 1.5, d.pos.y - 0.25, d.pos.z + Math.cos(d.yaw) * 1.5], 66);
    });
    // Every door of the Office stands open: this is about going through one.
    await page.evaluate(() => { const o = window.__op2.ctx.world.objects.doors; for (const d of o?.doors ?? []) if (d.make === 'wood' || d.make === 'steel') o.swing(d, 1); });
    out.moved = await until('window.__d.slow && window.__d.speed > 1', 4000);
    await steady.frames(page, Number(process.env.SKIP ?? 0));
  } else if (what === 'high') {
    await page.evaluate(() => window.__watch(d => [d.pos.x - 6, d.pos.y + 1.2, d.pos.z + 7], d => [d.pos.x + 2, d.pos.y * 0.72, d.pos.z - 2], 62));
    out.up = await until('window.__d.pos.y > 12.5', 1500);
  } else if (what === 'lock' || what === 'down') {
    await page.evaluate(() => window.__eyes());
    if (what === 'lock') out.seen = await until('window.__d.show.lock > 0.02', 4000);
    else {
      out.up = await until('window.__d.pos.y > 1.9', 600);
      await page.evaluate(() => {
        const { ctx } = window.__op2, sp = ctx.enemies.outpost.spotter, d = window.__d;
        // Held at a working height in front of him, and then three rounds of his own.
        const p = ctx.player, V = p.position.constructor, f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
        d.pos.copy(p.position).addScaledVector(f, 3.6).setY(p.position.y + 2.3); d.fly = () => {};
        window.__shoot = () => {
          const dir = d.center.clone().sub(p.eye).normalize();
          ctx.combat.fireRay(p.eye.clone(), dir, { damage: 18, source: 'smg', team: 'player', tracer: 'heavy' });
          return [d.hp, d.phase];
        };
      });
      await steady.frames(page, 30);
      out.shots = [];
      for (let i = 0; i < 3; i++) { if (i) await steady.frames(page, 7); if (i === 2) await page.evaluate(() => { window.__hold = false; }); out.shots.push(await page.evaluate(() => window.__shoot())); }
      out.score = await page.evaluate(() => window.__op2.ctx.progression.score);
    }
  } else if (what === 'orphan') {
    await page.evaluate(() => window.__eyes());
    await until('window.__d.pos.y > 1.9', 600);
    await page.evaluate(() => { const d = window.__d; d.op.e.manager; window.__op2.ctx.enemies.withdraw(d.op.e); });
  }
  out.d = await page.evaluate(() => { const d = window.__d; return [d.phase, d.layer, ...d.pos.toArray()]; });
  return out;
}

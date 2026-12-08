// A short film of one moment of a real fight, for tools/clip.mjs: the bot plays until the moment starts (a casualty being
// fetched, or a deserter being warned), then stops fighting, stands where it can watch from 7 to 11 m and keeps the man in
// view while the film runs. The player cannot be hurt while watching. Nothing in the moment is staged.
//
//   MOMENT=rescue node tools/clip.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=21&ot=1&autostart=1" \
//     --w 1440 --h 900 --dpr 2 --seconds 9 --lead 0 --no-click --timeout 700 --script tools/scripts/elite-moment.mjs --out <...>.mp4
//
// MOMENT: rescue | deserter. MOMENT_WAIT (400 s).
import { install } from './lib/elite-bot.mjs';

export default async function (page, { sleep }) {
  const moment = process.env.MOMENT ?? 'rescue';
  await install(page, { style: 'mixed', turn: 5, ease: 8, armour: 100 });
  // The sound wakes on a click. It is given now (run clip.mjs with --no-click), or the shot would land in the moment.
  await page.mouse.click(Math.round(page.viewportSize().width / 2), Math.round(page.viewportSize().height / 2));
  // The General's box sits over the middle of the view: left out of these short looks.
  await page.addStyleTag({ content: '.lab-hint, .lab-tip, .cmd-box { display: none !important; }' });
  await page.evaluate(moment => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav;
    window.__moment = null;
    const watchFrom = (a, b) => {
      const mid = a.position.clone().add(b.position).multiplyScalar(0.5);
      const spots = [];
      // Not under 6.5 m: with the player on top of a casualty nobody comes for him.
      for (let r = 6.8; r <= 11; r += 1.1) {
        for (let k = 0; k < 24; k++) {
          const t = (k / 24) * Math.PI * 2;
          const q = new V(mid.x + Math.sin(t) * r, mid.y, mid.z + Math.cos(t) * r);
          const g = nav.groundHeight(q.x, q.y + 1, q.z);
          if (Number.isNaN(g) || Math.abs(g - mid.y) > 0.6) continue;
          q.y = g;
          const eye = new V(q.x, q.y + 1.65, q.z);
          let clear = true;
          for (const m of [a, b]) {
            const d = m.center.clone().sub(eye);
            const len = d.length();
            if (ctx.physics.raycast(eye, d.normalize(), len - 0.3)) clear = false;
          }
          if (clear) spots.push(q);
        }
        if (spots.length) break;
      }
      return spots[Math.floor(spots.length / 2)] ?? null;
    };
    const take = (a, b) => {
      if (window.__moment) return;
      const spot = watchFrom(a, b);
      if (!spot) return;
      window.__moment = { a, b };
      window.__eb.paused = true;
      ctx.player.modifiers.invulnerable = true;
      const look = a.center;
      ctx.player.teleport(spot, Math.atan2(-(look.x - spot.x), -(look.z - spot.z)));
      let last = performance.now();
      const aim = now => {
        requestAnimationFrame(aim);
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const p = ctx.player;
        p.modifiers.invulnerable = true;
        const x = (a.center.x + b.center.x) / 2, y = (a.center.y + b.center.y) / 2, z = (a.center.z + b.center.z) / 2;
        let yaw = Math.atan2(-(x - p.eye.x), -(z - p.eye.z)) - p.yaw;
        yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        const pitch = Math.atan2(y - p.eye.y, Math.hypot(x - p.eye.x, z - p.eye.z)) - p.pitch;
        p.yaw += yaw * Math.min(1, dt * 4);
        p.pitch += pitch * Math.min(1, dt * 4);
      };
      requestAnimationFrame(aim);
    };
    if (moment === 'deserter') {
      ctx.events.on('elite:deserter', d => { if (d.what === 'warn' && d.target) take(d.enemy, d.target); });
    } else {
      ctx.events.on('elite:rescue', r => { if (r.what === 'fetch' && r.by) take(r.by, r.enemy); });
    }
  }, moment);
  await page.waitForFunction(() => window.__moment, null, { timeout: Number(process.env.MOMENT_WAIT ?? 400) * 1000, polling: 'raf' });
  return { moment };
}

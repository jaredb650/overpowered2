// Close pictures of Elite bodies inside real fights: the bot plays, and whenever an Elite is doing something worth a look
// (dragging, screening, warning a deserter, spraying foam, rolling, treating, downed, surrendered, running, kneeling, an
// Advisor, a specialist) the player is stood a few metres off him for a moment, with the HUD and gun hidden, and put back.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=20&ot=1&autostart=1" \
//     --w 1440 --h 900 --timeout 900 --script tools/scripts/elite-closeups.mjs --out tools/out/<you>/c.png
//
// CLOSE_SHOTS (30), CLOSE_SECONDS (420), CLOSE_STYLE (mixed), CLOSE_DIST (4.2).
import { install } from './lib/elite-bot.mjs';

export default async function (page, { sleep, shot }) {
  const want = Number(process.env.CLOSE_SHOTS ?? 30);
  const seconds = Number(process.env.CLOSE_SECONDS ?? 420);
  const dist = Number(process.env.CLOSE_DIST ?? 4.2);
  await install(page, { style: process.env.CLOSE_STYLE ?? 'mixed', armour: 100 });
  await page.addStyleTag({ content: 'body.noui #ui, body.noui .lab-hint, body.noui .lab-tip { visibility: hidden !important; }' });
  const taken = {};
  const list = [];
  const t0 = Date.now();
  while (Date.now() - t0 < seconds * 1000 && list.length < want) {
    await sleep(700);
    const pick = await page.evaluate(([taken, dist]) => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      const V = ctx.player.position.constructor;
      const nav = ctx.world.nav;
      const cands = [];
      for (const s of o.elite.soldiers) {
        const e = s.e;
        if (!e.alive) continue;
        const job = s.elite.survival?.job;
        const speed = Math.hypot(e.velocity.x, e.velocity.z);
        let what = null;
        if (job && job !== 'none') what = job;
        else if (s.surrendered) what = 'surrendered';
        else if (s.downed) what = 'downed';
        else if (e.burning > 0) what = 'burning';
        else if (s.elite.special) what = `special-${s.elite.special}`;
        else if (s.elite.id === 'elite_advisor') what = e.char.anim.moving || speed > 4 ? 'advisor-move' : 'advisor';
        else if (speed > 3.6) what = `run-${s.elite.id.slice(6)}`;
        else if (speed > 1) what = `walk-${s.elite.id.slice(6)}`;
        else if (s.elite.tactics?.kneel || e.crouch > 0.5) what = `kneel-${s.elite.id.slice(6)}`;
        else what = `stand-${s.elite.id.slice(6)}`;
        const count = taken[what] ?? 0;
        if (count >= 2) continue;
        const rank = (job && job !== 'none' ? 0 : s.downed || s.surrendered ? 1 : s.elite.special ? 2 : s.elite.id === 'elite_advisor' ? 3 : 5) + count * 10;
        cands.push({ s, what, rank });
      }
      cands.sort((a, b) => a.rank - b.rank || Math.random() - 0.5);
      for (const c of cands.slice(0, 6)) {
        const e = c.s.e;
        // Three quarters from his front, where there is floor and a clear line.
        for (const turn of [0.7, -0.7, 1.3, -1.3, 0, 2.2, -2.2]) {
          const a = e.yaw + turn;
          const q = new V(e.position.x + Math.sin(a) * dist, e.position.y, e.position.z + Math.cos(a) * dist);
          const g = nav.groundHeight(q.x, q.y + 1, q.z);
          if (Number.isNaN(g) || Math.abs(g - e.position.y) > 0.6) continue;
          q.y = g;
          const eye = new V(q.x, q.y + 1.65, q.z);
          const at = e.center.clone();
          const d = at.clone().sub(eye);
          const len = d.length();
          if (ctx.physics.raycast(eye, d.normalize(), len - 0.2)) continue;
          window.__eb.paused = true;
          window.__back = { p: ctx.player.position.clone(), yaw: ctx.player.yaw, pitch: ctx.player.pitch };
          ctx.player.teleport(q, Math.atan2(-(at.x - q.x), -(at.z - q.z)));
          ctx.player.pitch = Math.atan2(at.y - 0.15 - eye.y, Math.hypot(at.x - q.x, at.z - q.z));
          ctx.player.modifiers.invulnerable = true;
          ctx.render.viewScene.visible = false;
          document.body.classList.add('noui');
          return { what: c.what, unit: c.s.elite.id };
        }
      }
      return null;
    }, [taken, dist]);
    if (!pick) continue;
    await sleep(120);
    taken[pick.what] = (taken[pick.what] ?? 0) + 1;
    await shot(`${String(list.length).padStart(2, '0')}-${pick.what}-${pick.unit.slice(6)}`);
    list.push(`${pick.what} (${pick.unit})`);
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const b = window.__back;
      ctx.player.teleport(b.p, b.yaw);
      ctx.player.pitch = b.pitch;
      ctx.render.viewScene.visible = true;
      document.body.classList.remove('noui');
      ctx.player.modifiers.invulnerable = false;
      window.__eb.paused = false;
    });
  }
  return { list };
}

// A trigger for tools/clip.mjs (main checkout): soldiers' pain grunts heard over the player's own rifle in a real Endless Humans fight
// (docs/notes/audio.md, "Soldier pain grunts"). The player (invulnerable, music off) stands about 10 m, then about 25 m, from a
// living trooper with a clear line to his chest and fires the HARROW in short bursts; the range swaps every 15 s. Returns the
// grunts played with their distance.
//
//   node /home/jared/jared/overpowered2/tools/clip.mjs --port <yours> --url "/?contract=outpost&autostart=1&dev=1" --script tools/scripts/pain-grunts-clip.mjs \
//     --seconds 120 --w 1440 --h 900 --dpr 1 --out tools/out/review/pain-grunts/clip-loud.mp4
const GUN = process.env.PG_GUN ?? 'harrow';
const SECONDS = Number(process.env.PG_CLIP_SECONDS ?? 118);
const SWAP = Number(process.env.PG_SWAP ?? 15);

export default async function setup(page, h) {
  const started = Date.now();
  while (Date.now() - started < 120000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && (window.__op2.ctx.enemies.outpost?.soldiers.filter(s => s.e.alive).length ?? 0) >= 3)) break;
    await h.sleep(1000);
  }
  await h.sleep(1500);
  return page.evaluate(gun => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    P.maxHealth = P.health = 1e6;
    ctx.audio.setVolumes?.(0.8, 1, 0);
    ctx.weapons.give(gun);
    ctx.weapons.switchTo(gun);
    const log = [];
    const play = ctx.audio.play.bind(ctx.audio);
    ctx.audio.play = (id, o) => {
      if (id.startsWith('pain_')) log.push({ t: +ctx.time.realElapsed.toFixed(2), id, dist: o?.position ? +P.position.distanceTo(o.position).toFixed(1) : null });
      return play(id, o);
    };
    window.__pgc = { log };
    return true;
  }, GUN);
}

export async function during(page) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const t0 = Date.now();
  let target = null;
  while (Date.now() - t0 < SECONDS * 1000) {
    const d = Math.floor((Date.now() - t0) / 1000 / SWAP) % 2 === 0 ? 10 : 25;
    target = await page.evaluate(({ d, target }) => {
      const { ctx } = window.__op2;
      const P = ctx.player;
      const V = P.position.constructor;
      const men = ctx.enemies.alive.filter(e => !e.isBoss && !e.machine && e.alive);
      men.sort((a, b) => a.center.distanceTo(P.position) - b.center.distanceTo(P.position));
      const cur = men.find(m => m.uid === target);
      if (cur) men.unshift(cur);
      let best = null, e = null;
      for (const m of men.slice(0, 24)) {
        for (let k = 0; k < 48 && !best; k++) {
          const a = (k / 24) * Math.PI * 2;
          const r = k < 24 ? d : d * 0.85;
          const spot = new V(m.center.x + Math.sin(a) * r, m.position.y + 0.1, m.center.z + Math.cos(a) * r);
          const eye = spot.clone(); eye.y += 1.6;
          const dir = m.center.clone().sub(eye);
          const len = dir.length();
          dir.divideScalar(len);
          if (!ctx.physics.raycast(eye, dir, len - 0.6) && ctx.physics.raycast(eye, new V(0, -1, 0), 4)) best = spot;
        }
        if (best) { e = m; break; }
      }
      if (!best) return null;
      // Stay put while the same man is still at about the right range, so the picture does not jump every burst.
      if (!(e.uid === target && Math.abs(P.position.distanceTo(e.center) - d) < 4)) {
        P.teleport(best, 0);
        P.velocity.set(0, 0, 0);
      }
      const dx = e.center.x - P.eye.x, dy = e.center.y + 0.15 - P.eye.y, dz = e.center.z - P.eye.z;
      P.yaw = Math.atan2(-dx, -dz);
      P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      ctx.weapons.refillMagazines?.();
      ctx.input.simulate('fire', true);
      return e.uid;
    }, { d, target });
    await sleep(200);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    await sleep(450);
  }
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
  return page.evaluate(() => window.__pgc.log);
}

// A picture of an Elite team stood on open ground in the Kill House: the shield in front, the others fanned behind it.
// ELITE_TEAM (default phalanx) picks it; ELITE_AI=on leaves them fighting instead of standing for the picture.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --w 1440 --h 900 --dpr 2 \
//     --script tools/scripts/elite-team-shot.mjs --out <png>
export default async function (page, { sleep, shot }) {
  const team = process.env.ELITE_TEAM ?? 'phalanx';
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 150000 });
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(1500);
  const info = await page.evaluate(team => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 59; }
    document.head.insertAdjacentHTML('beforeend', '<style>.lab-hint{display:none!important}</style>');
    ctx.enemies.killAll('lab');
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav;
    const clear = (a, b) => {
      const d = b.clone().sub(a);
      const len = d.length();
      return !ctx.physics.raycast(a, d.normalize(), len, 1);
    };
    // The most open stretch of yard: a standing place and a bearing with room 11 m out and 3.6 m each side.
    let best = null;
    for (let x = -18; x <= 18; x += 2) for (let z = -33; z <= 33; z += 2) {
      const p = new V(x, 0, z);
      const g = nav.groundHeight(x, 2, z);
      if (Number.isNaN(g) || Math.abs(g) > 0.2) continue;
      for (let k = 0; k < 8; k++) {
        const yaw = (k / 8) * Math.PI * 2;
        const f = new V(Math.sin(yaw), 0, Math.cos(yaw)), r = new V(-f.z, 0, f.x);
        let score = 0;
        for (const [side, out] of [[0, 8], [-3.6, 10], [3.6, 10], [-3.6, 7], [3.6, 7], [0, 12], [-2, 11], [2, 11]]) {
          const q = p.clone().addScaledVector(f, out).addScaledVector(r, side);
          const gy = nav.groundHeight(q.x, 2, q.z);
          if (!Number.isNaN(gy) && Math.abs(gy) < 0.2 && clear(new V(p.x, 1.6, p.z), new V(q.x, 1.2, q.z))) score++;
        }
        // Ties go to the south yard, looking out across it.
        const rank = score * 100 - Math.hypot(x - 2, z - 20) - (f.z < 0.9 ? 20 : 0);
        if (!best || rank > best.rank) best = { rank, score, p, yaw, f, r };
      }
    }
    const { p, f, r } = best;
    ctx.player.teleport(p.clone(), Math.atan2(-f.x, -f.z));
    // Seats in the template's order: where each stands, metres right of the line and out from the player.
    const spots = {
      phalanx: [[-3.3, 9.2], [0, 7.4], [-1.75, 8.5], [1.75, 8.5], [3.3, 9.4], [-0.55, 10.8]],
      hammer: [[-3.4, 9.5], [0, 7.8], [1.9, 9.4], [3.6, 10.6], [-1.8, 8.8], [0.7, 11]],
    }[team] ?? [[-3.3, 9], [-2, 8], [-0.7, 7.5], [0.7, 7.5], [2, 8], [3.3, 9]];
    const places = spots.map(([side, out]) => {
      const q = p.clone().addScaledVector(f, out).addScaledVector(r, side);
      const gy = nav.groundHeight(q.x, 2, q.z);
      if (!Number.isNaN(gy)) q.y = gy;
      return q;
    });
    const men = ctx.enemies.outpost.elite.deploy(team, places);
    for (const e of men) {
      e.yaw = Math.atan2(p.x - e.position.x, p.z - e.position.z);
    }
    window.__men = men;
    return { score: best.score, men: men.map(e => e.id), at: p.toArray() };
  }, team);
  if (process.env.ELITE_AI !== 'on') {
    await page.evaluate(() => {
      for (const e of window.__men) {
        e.behaviours = [];
        e.behaviour = null;
        e.attacks = [];
        e.mode = 'hold';
        e.face = 'player';
      }
    });
  }
  await sleep(1800);
  await shot(team);
  return info;
}

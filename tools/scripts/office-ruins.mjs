// Whether the game goes on once the Office is down. Two parts, live in the real game:
//
//   drop    the floor goes from under the player and six husks upstairs: do they fall, land on something, and get hurt?
//   ruins   the whole building is flattened, the player stands in the middle of the rubble, and the waves run. A stand-in for the
//           player's aim kills only what comes near (or, for a man with a gun, what can see the player), so a wave ends only if
//           everybody finds a way over the ruins. `stuck` lists anyone who stayed in one place, far off, for 15 seconds.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" --wait 0 --timeout 280 \
//     --script tools/scripts/office-ruins.mjs --out tools/out/<you>/ruins.png
//
// contract=outpost gives soldiers. RUINS_PARTS=drop,ruins picks parts, RUINS_WAVES (2) how many waves, RUINS_SECONDS (75) the limit;
// RUINS_WHOLE=1 leaves the building standing, to compare with.
export default async function (page, h) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.waves, null, { timeout: 180000, polling: 50 });
  const parts = (process.env.RUINS_PARTS ?? 'drop,ruins').split(','), out = {};
  if (parts.includes('drop')) {
    await page.evaluate(() => {
      const { ctx } = window.__op2, p = ctx.player, V = (x, y, z) => p.position.clone().set(x, y, z);
      ctx.waves.nextWaveIn = 1e9;
      p.teleport(V(-14, 4.5, 4), 0);
      p.modifiers.invulnerable = false;
      const t0 = ctx.time.elapsed, take = p.takeDamage.bind(p);
      window.__hurt = [];
      p.takeDamage = d => { window.__hurt.push([+(ctx.time.elapsed - t0).toFixed(1), d.source ?? d.type, Math.round(d.amount)]); return take(d); };
      window.__six = Array.from({ length: 6 }, (_, i) => ctx.enemies.spawn('husk', V(-17 + (i % 3) * 2.6, 4.45, i < 3 ? 1.5 : 6.5)));
      window.__fall = { player: [p.health, +p.position.y.toFixed(2)], husks: window.__six.map(e => [Math.round(e.hp ?? e.health), +e.position.y.toFixed(2)]) };
    });
    await h.sleep(300);
    // From the room below: rockets by default, so only the floor goes; RUINS_BLAST=ac130_105mm,13.5,680 takes the room with it.
    await page.evaluate(([source, radius, damage]) => {
      const { ctx } = window.__op2, V = (x, y, z) => ctx.player.position.clone().set(x, y, z);
      [[-18, 5], [-14, 1], [-10, 5], [-14, 8], [-14, 4], [-16, 3]].forEach(([x, z], i) => setTimeout(() => ctx.world.objects.destruction.blast(V(x, 3.9, z), +radius, +damage, source), i * 200));
    }, (process.env.RUINS_BLAST ?? 'rocket,8,100').split(','));
    await h.sleep(1500);
    await h.shot('drop');
    await h.sleep(4500);
    out.drop = await page.evaluate(() => {
      const { ctx } = window.__op2, p = ctx.player;
      return { before: window.__fall, hurt: window.__hurt, after: { player: [Math.round(p.health), +p.position.y.toFixed(2), p.grounded ?? p.onGround], husks: window.__six.map(e => [e.alive, Math.round(e.hp ?? e.health), +e.position.y.toFixed(2)]) } };
    });
  }
  if (parts.includes('ruins')) {
    await page.evaluate(whole => {
      const { ctx } = window.__op2;
      ctx.player.modifiers.invulnerable = true;
      ctx.waves.nextWaveIn = 1e9;
      ctx.player.teleport(ctx.player.position.clone().set(0, 0.2, 34), 0);
      if (!whole) ctx.world.objects.nukeSweep(ctx.player.position.clone().set(0, 0, 0), 340);
    }, process.env.RUINS_WHOLE === '1');
    await h.sleep(4000);
    await page.waitForFunction(() => window.__op2.ctx.world.objects.destruction.getCluster('office').frame.idle, null, { timeout: 40000, polling: 250 });
    out.ruins = await page.evaluate(async ([waves, seconds]) => {
      const { ctx } = window.__op2, p = ctx.player, at = p.position.clone();
      ctx.world.navGraph.nearest(at.clone().set(4, 0.8, 4), 8, at);
      p.teleport(at.setY(at.y + 0.2), 0);
      ctx.waves.nextWaveIn = 0;
      const seen = new Map(), log = [], stuck = new Map(), first = ctx.waves.wave, t0 = ctx.time.elapsed, dir = at.clone();
      let wave = first, killed = 0, most = 0;
      while (ctx.time.elapsed - t0 < seconds && ctx.waves.wave < first + waves + 1) {
        await new Promise(r => setTimeout(r, 250));
        const now = ctx.time.elapsed - t0;
        if (ctx.waves.wave !== wave) { wave = ctx.waves.wave; log.push([wave, +now.toFixed(1)]); }
        if (ctx.waves.phase !== 'active' && ctx.waves.nextWaveIn > 1) ctx.waves.nextWaveIn = 0.5;
        most = Math.max(most, ctx.enemies.alive.length);
        for (const e of [...ctx.enemies.alive]) {
          const s = seen.get(e.uid) ?? { x: e.position.x, z: e.position.z, t: now, born: now };
          seen.set(e.uid, s);
          if (Math.hypot(e.position.x - s.x, e.position.z - s.z) > 1.5) { s.x = e.position.x; s.z = e.position.z; s.t = now; }
          const d = e.position.distanceTo(p.position);
          dir.subVectors(e.center, p.eye).normalize();
          const clear = !ctx.physics.raycast(p.eye, dir, Math.max(0.1, d - 1), 1);
          if (now - s.t > 15 && d > 12 && !clear) stuck.set(e.uid, [e.type ?? e.kind, ...e.position.toArray().map(v => +v.toFixed(1)), Math.round(d)]);
          // A man with a gun is shot when he can be seen, anyone else once he is near.
          if (d < 6 || (clear && d < (ctx.contract?.id === 'outpost' || e.soldier ? 60 : 12) && now - s.born > 1.5)) {
            ctx.enemies.applyDamage(e, { amount: 9999, type: 'bullet', source: 'smg', region: 'chest', force: 10, point: e.center.clone(), dir: dir.clone() });
            killed++;
          }
        }
      }
      const left = ctx.enemies.alive.map(e => [e.type ?? e.kind, ...e.position.toArray().map(v => +v.toFixed(1))]);
      return { from: first, wave: ctx.waves.wave, phase: ctx.waves.phase, log, killed, most, stuck: [...stuck.values()], left, player: p.position.toArray().map(v => +v.toFixed(2)), seconds: +(ctx.time.elapsed - t0).toFixed(1) };
    }, [Number(process.env.RUINS_WAVES ?? 2), Number(process.env.RUINS_SECONDS ?? 75)]);
    await h.shot('ruins');
  }
  return JSON.stringify(out);
}

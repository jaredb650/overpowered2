// Elite Troops smoke: every one of the 11 units spawns, wears his look and plates, moves, shoots and dies, one at a time.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --wait 3000 --timeout 400 \
//     --script tools/scripts/elite-smoke.mjs --out tools/out/<you>/smoke.png
//   (the Test Range: --url "/?map=range&autostart=1", where Elites stand and fight with no squad)
//
// The player cannot be hurt, and the wave's own men are cleared before each unit. SMOKE_ONLY=<id,id> picks units.
export default async function (page, { sleep }) {
  const only = process.env.SMOKE_ONLY?.split(',');
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 150000 });
  const ids = only ?? ['elite_trooper', 'elite_gunner', 'elite_smg', 'elite_lmg', 'elite_brute', 'elite_rocketeer', 'elite_sniper', 'elite_riot', 'elite_warden', 'elite_flamer', 'elite_advisor'];
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(1500);
  const out = {};
  for (const id of ids) {
    const spawned = await page.evaluate(id => {
      const { ctx } = window.__op2;
      ctx.player.modifiers.invulnerable = true;
      // Nothing else on the field, and no wave coming while he is measured.
      ctx.enemies.killAll('lab');
      if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 1e9; }
      const V = ctx.player.position.constructor;
      const range = id === 'elite_gunner' || id === 'elite_flamer' ? 9 : id === 'elite_sniper' || id === 'elite_rocketeer' ? 24 : 14;
      // Open ground: a spot that far off on the floor with a clear line from the player's eye, turning until one is found.
      const eye = ctx.player.eye;
      let at = null;
      for (let i = 0; i < 192 && !at; i++) {
        const a = (i / 48) * Math.PI * 2;
        // Nearer, if nothing that far off is open.
        const d0 = range * (1 - Math.floor(i / 48) * 0.18);
        const q = new V(eye.x + Math.sin(a) * d0, ctx.player.position.y, eye.z + Math.cos(a) * d0);
        if (!ctx.world.nav.nearest(q, 2, q)) continue;
        const chest = new V(q.x, q.y + 1.4, q.z);
        const d = chest.clone().sub(eye);
        const len = d.length();
        if (!ctx.physics.raycast(eye, d.normalize(), len - 0.2, 1)) at = q;
      }
      if (!at) return { error: 'no open floor' };
      const yaw = Math.atan2(-(at.x - eye.x), -(at.z - eye.z));
      ctx.player.teleport?.(ctx.player.position.clone(), yaw);
      const e = window.__lab.spawner.place(id, at, 'on');
      if (!e) return { error: 'no room' };
      const o = ctx.enemies.outpost;
      const s = o?.soldierOf(e);
      if (s) { s.squad.adopt(ctx.player.position, ctx.time.elapsed); s.alertUntil = ctx.time.elapsed + 60; }
      window.__smoke = { e, travelled: 0, last: e.position.clone() };
      return {
        uid: e.uid, hp: e.maxHealth, plates: e.plates.map(pl => Math.round(pl.hp)), look: e.char.archetype, soldier: !!s,
        role: s?.role ?? null, voice: s?.voice ?? null, shield: e.shield, damageMul: e.damageMul, score: e.score,
      };
    }, id);
    if (spawned.error) { out[id] = spawned; continue; }
    // Watch him for a while: where he walks, and every attack he starts and rounds he looses.
    let attacks = {};
    const until = Date.now() + 14000;
    while (Date.now() < until) {
      const seen = await page.evaluate(() => {
        const { ctx } = window.__op2;
        ctx.player.modifiers.invulnerable = true;
        const m = window.__smoke;
        m.travelled += m.e.position.distanceTo(m.last);
        m.last.copy(m.e.position);
        const o = ctx.enemies.outpost;
        const sol = o?.soldierOf(m.e);
        if (sol) {
          sol.alertUntil = ctx.time.elapsed + 30;
          if (sol.sees) m.saw = (m.saw ?? 0) + 1;
          if (sol.exposed) m.exposed = (m.exposed ?? 0) + 1;
        }
        return { attack: m.e.attack?.name ?? null, phase: m.e.attackPhase, shots: m.e.attackShots, alive: m.e.alive };
      });
      if (seen.attack && seen.phase === 'active') attacks[seen.attack] = Math.max(attacks[seen.attack] ?? 0, seen.shots);
      else if (seen.attack) attacks[seen.attack] ??= 0;
      if (!seen.alive) break;
      await sleep(80);
    }
    const end = await page.evaluate(() => {
      const { ctx } = window.__op2;
      const m = window.__smoke;
      const e = m.e;
      const moved = Math.round(m.travelled * 10) / 10;
      const health = Math.round(e.health);
      // Alone on the field, an Elite gives up after a few seconds in contact (and a kneeling man takes five times the hit),
      // so `surrendered` says which count this is. From his front, the way the player's own round would travel.
      // The Bulwark's shield stops a rifle from the front for ever, so he is shot in the back.
      const dir = e.shield ? e.center.clone().set(Math.sin(e.yaw), 0, Math.cos(e.yaw)) : e.center.clone().sub(ctx.player.eye).setY(0).normalize();
      const sol = ctx.enemies.outpost?.soldierOf(e);
      const state = sol ? { surrendered: sol.surrendered, sees: m.saw ?? 0, exposedTicks: m.exposed ?? 0, task: sol.task, mag: sol.mag, dist: Math.round(e.dist), los: e.hasLos } : null;
      let hits = 0;
      while (e.alive && hits < 400) {
        ctx.enemies.applyDamage(e, { amount: 60, type: 'bullet', point: e.center.clone(), dir: dir.clone(), force: 20, source: 'harrow', region: 'chest' });
        hits++;
      }
      return { moved, health, dead: !e.alive, harrowBodyHits: hits, state };
    });
    out[id] = { ...spawned, attacks, ...end };
    await sleep(500);
  }
  return out;
}

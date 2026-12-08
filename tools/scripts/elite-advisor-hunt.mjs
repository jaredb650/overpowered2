// A team of four Advisors hunting a player who keeps moving, on a real map: nobody may fall out of it, get stuck or throw.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --wait 1000 --timeout 600 \
//     --script tools/scripts/elite-advisor-hunt.mjs --out tools/out/<you>/hunt.png
//   (the Office: map=office)
//
// HUNT_SECONDS (default 90) game seconds, HUNT_SEED picks where the player goes. The player cannot be hurt. He is moved to a
// new place every 9 s and every few seconds turns to look at the nearest Advisor (which they are meant to dislike).
// HUNT_WITH=phalanx,breach brings those Elite teams too, to see the two sides of the faction together.
export default async function (page, { sleep, shot }) {
  const seconds = Number(process.env.HUNT_SECONDS ?? 90);
  const seed = Number(process.env.HUNT_SEED ?? 7);
  // A control run with ordinary Elites (HUNT_TEAM=blitz) tells the game's own walking apart from the Advisors'.
  const team = process.env.HUNT_TEAM ?? 'advisors';
  const others = (process.env.HUNT_WITH ?? '').split(',').filter(Boolean);
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 200000 });
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(2500);
  await page.evaluate(async ({ seed, team, others }) => {
    const { ctx } = window.__op2;
    const adv = await import('/src/enemies/outpost/elite/advisors.ts');
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 1e9; }
    ctx.enemies.killAll('lab');
    const nav = ctx.world.nav;
    const V = ctx.player.position.constructor;
    let state = seed * 2654435761 >>> 0;
    const rnd = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
    // Every place a man can stand, from the nav grid, and the biggest connected one reached from where the player starts.
    const spots = [];
    for (let i = 0; i < nav.nodeCount; i++) {
      if (nav.clearance[i] < 2) continue;
      spots.push(new V(nav.px[i], nav.py[i], nav.pz[i]));
    }
    const o = ctx.enemies.outpost;
    const reachable = p => {
      const route = { clear() { this.count = 0; }, count: 0 };
      void route;
      return Number.isFinite(nav.pathDistance(p));
    };
    const pick = (from, near, far) => {
      for (let i = 0; i < 600; i++) {
        const s = spots[Math.floor(rnd() * spots.length)];
        const d = Math.hypot(s.x - from.x, s.z - from.z);
        if (d >= near && d <= far && reachable(s)) return s.clone();
      }
      return null;
    };
    const start = ctx.player.position.clone();
    const places = [];
    for (let i = 0; i < (team === 'advisors' ? 4 : 5); i++) places.push(pick(start, 18, 60) ?? pick(start, 6, 80));
    for (const other of others) o.elite.deploy(other, Array.from({ length: 6 }, () => pick(start, 14, 50) ?? pick(start, 6, 80)));
    const radio = [];
    ctx.events.on('comms:line', l => { const m = /elite (advisor\w+)/.exec(l.why); if (m) radio.push(m[1]); });
    const men = o.elite.deploy(team, places);
    const debug = adv.advisorsOf(o.elite);
    const H = window.__hunt = {
      men, soldiers: men.map(e => o.soldierOf(e)), debug, moves: {}, aborted: 0, fell: [], offmap: [], stuck: [], track: men.map(e => ({ at: e.position.clone(), since: ctx.time.elapsed, worst: 0 })),
      inside: [], lastMove: {}, jumps: [], low: [], seen: '', radio, minY: 99, maxDist: 0, closest: men.map(() => 999), kicksHit: 0, shots: 0, smokes: 0, last: ctx.time.elapsed, rnd, pick, deaths: 0, gaits: {},
    };
    ctx.events.on('elite:advisorMove', m => {
      H.moves[m.kind] = (H.moves[m.kind] ?? 0) + 1;
      H.lastMove[m.enemy.uid] = `${m.kind}@${ctx.time.elapsed.toFixed(1)} from ${m.from.x.toFixed(1)},${m.from.z.toFixed(1)}`;
    });
    ctx.events.on('player:damaged', d => { if (d?.source === 'elite_advisor' && d?.type === 'melee') H.kicksHit++; });
    ctx.events.on('enemy:killed', () => H.deaths++);
    // Every frame: the moment a man's chest goes into something solid, and what carried him there.
    H.entries = [];
    const was = men.map(() => ({ inside: false, at: new V() }));
    const solid = p => {
      const chest = new V(p.x, p.y + 1.1, p.z);
      return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([x, z]) => {
        const h = ctx.physics.raycast(chest, new V(x, 0, z), 0.3, 1);
        return h && h.distance < 0.001;
      }).length >= 2;
    };
    const trace = () => {
      requestAnimationFrame(trace);
      men.forEach((e, i) => {
        if (!e.alive || e.downed) return;
        const now = solid(e.position);
        const w = was[i];
        if (now && !w.inside && H.entries.length < 20) {
          const st = H.soldiers[i].elite?.advisor;
          H.entries.push({
            i, t: +ctx.time.elapsed.toFixed(2), at: e.position.toArray().map(v => +v.toFixed(2)), before: w.at.toArray().map(v => +v.toFixed(2)),
            move: st?.move.kind ?? null, to: st?.move.kind ? st.move.to.toArray().map(v => +v.toFixed(2)) : null, last: H.lastMove[e.uid] ?? null,
            air: e.airborne, physical: !!e.physical, behaviour: e.behaviour?.name ?? null, gait: st?.gait,
          });
        }
        w.inside = now;
        w.at.copy(e.position);
      });
    };
    requestAnimationFrame(trace);
    return { spots: spots.length, men: men.length };
  }, { seed, team, others });

  let elapsed = 0;
  let step = 0;
  const shots = [];
  while (elapsed < seconds) {
    await sleep(250);
    const r = await page.evaluate(step => {
      const H = window.__hunt;
      const { ctx } = window.__op2;
      const nav = ctx.world.nav;
      const now = ctx.time.elapsed;
      const V = ctx.player.position.constructor;
      ctx.player.modifiers.invulnerable = true;
      // The player moves on every 9 s.
      if (step > 0 && step % 36 === 0) {
        const to = H.pick(ctx.player.position, 8, 30);
        if (to) ctx.player.teleport(to, H.rnd() * Math.PI * 2);
      }
      // And now and then looks straight at the nearest of them for a moment.
      if (step % 14 === 0) {
        let best = null;
        for (const e of H.men) if (e.alive && (!best || e.position.distanceTo(ctx.player.position) < best.position.distanceTo(ctx.player.position))) best = e;
        if (best) {
          const d = best.center.clone().sub(ctx.player.eye);
          ctx.player.teleport(ctx.player.position.clone(), Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)));
        }
      }
      H.men.forEach((e, i) => {
        if (!e.alive) return;
        const s = H.soldiers[i];
        const st = s.elite?.advisor;
        const p = e.position;
        H.minY = Math.min(H.minY, p.y);
        if (p.y < -0.3 && H.low.length < 12) H.low.push({ i, at: p.toArray().map(v => +v.toFixed(2)), move: st?.move.kind ?? null, mt: st?.move.t, air: e.airborne, downed: e.downed, from: st?.move.kind ? st.move.from.toArray().map(v => +v.toFixed(2)) : null, to: st?.move.kind ? st.move.to.toArray().map(v => +v.toFixed(2)) : null });
        H.maxDist = Math.max(H.maxDist, p.distanceTo(ctx.player.position));
        H.closest[i] = Math.min(H.closest[i], p.distanceTo(ctx.player.position));
        H.gaits[st?.gait] = (H.gaits[st?.gait] ?? 0) + 1;
        // What a leap or a vault actually went over, once each.
        if ((st?.move.kind === 'leap' || st?.move.kind === 'vault') && H.seen !== `${e.uid}:${st.move.from.x}`) {
          H.seen = `${e.uid}:${st.move.from.x}`;
          const a = st.move.from, b = st.move.to;
          const mids = [0.25, 0.5, 0.75].map(u => {
            const x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u;
            const top = ctx.physics.raycast(new V(x, Math.max(a.y, b.y) + 1.9, z), new V(0, -1, 0), 8, 1);
            const f = nav.groundHeight(x, Math.max(a.y, b.y) + 0.35, z);
            return `${top ? (Math.max(a.y, b.y) + 1.9 - top.distance).toFixed(1) : '-'}|${Number.isNaN(f) ? '-' : f.toFixed(1)}`;
          });
          H.jumps.push(`${st.move.kind} ${a.toArray().map(v => v.toFixed(1))} -> ${b.toArray().map(v => v.toFixed(1))} top|floor ${mids.join(' ')}`);
        }
        // Out of the map: under it, or nowhere to stand near him (in the air in a move is his business).
        if (!e.airborne && !e.downed) {
          const near = nav.nearest(p, 1.6, new V());
          if (!near) H.offmap.push({ i, at: p.toArray().map(v => +v.toFixed(1)), t: +now.toFixed(1) });
          if (p.y < -0.6) H.fell.push({ i, at: p.toArray().map(v => +v.toFixed(1)), t: +now.toFixed(1) });
        }
        // Inside a wall: his chest more than a few centimetres inside something solid (rays from inside report nothing to
        // travel). Told apart by what he was doing: a move putting him there is a fault of the moves.
        const chest = new V(p.x, p.y + 1.1, p.z);
        const inside = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([x, z]) => {
          const h = ctx.physics.raycast(chest, new V(x, 0, z), 0.3, 1);
          return h && h.distance < 0.001;
        }).length;
        if (inside >= 2 && !e.downed) {
          H.inside.push({ i, at: p.toArray().map(v => +v.toFixed(2)), t: +now.toFixed(1), move: st?.move.kind ?? null, last: H.lastMove[e.uid] ?? null, gait: st?.gait });
        }
        // Stuck: going nowhere for 6 s while far from the player and not doing anything.
        const t = H.track[i];
        if (p.distanceTo(t.at) > 0.8 || e.dist < 7 || st?.move.kind || e.attack || st?.patched || e.downed) {
          t.at.copy(p);
          t.since = now;
        }
        t.worst = Math.max(t.worst, now - t.since);
        if (now - t.since > 6) {
          H.stuck.push({ i, at: p.toArray().map(v => +v.toFixed(1)), t: +now.toFixed(1), gait: st?.gait, mode: e.mode, beh: e.behaviour?.name, dist: +e.dist.toFixed(1) });
          t.since = now;
        }
      });
      return { now };
    }, step);
    step++;
    elapsed += 0.25;
    if (step % 80 === 40) {
      await shot(`hunt-${step}`);
      shots.push(`hunt-${step}`);
    }
  }
  return page.evaluate(() => {
    const H = window.__hunt;
    const { ctx } = window.__op2;
    return {
      alive: H.men.filter(e => e.alive).length,
      moves: H.moves,
      closest: H.closest.map(v => +v.toFixed(1)),
      minY: +H.minY.toFixed(2),
      maxDist: +H.maxDist.toFixed(1),
      worstStill: H.track.map(t => +t.worst.toFixed(1)),
      fell: H.fell.slice(0, 8), fellCount: H.fell.length,
      offmap: H.offmap.slice(0, 8), offmapCount: H.offmap.length,
      inside: H.inside.slice(0, 12), insideCount: H.inside.length,
      insideByMove: H.inside.reduce((n, x) => (n[x.move] = (n[x.move] ?? 0) + 1, n), {}),
      entries: H.entries,
      low: H.low,
      jumps: H.jumps.slice(0, 14), jumpCount: H.jumps.length,
      stuck: H.stuck.slice(0, 10), stuckCount: H.stuck.length,
      gaits: H.gaits,
      radio: H.radio.reduce((n, k) => (n[k] = (n[k] ?? 0) + 1, n), {}),
      deaths: H.deaths,
      time: +ctx.time.elapsed.toFixed(1),
    };
  });
}

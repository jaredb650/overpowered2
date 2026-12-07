// A soldier throws a live flashbang. Measure player blindness and the actual burst position, including when the player returns it.
// The return cases press melee or grenade, or hold the katana guard, with a soldier downrange.
//
//   FLASH_CASES=face,away,cover,kick,throw,katana,run node tools/shot.mjs --port 5299 --url "/?contract=outpost&autostart=1&dev=1" \
//     --script tools/scripts/flash-eyes.mjs --out tools/out/flash-eyes/probe.png --wait 500 --timeout 170
//
// FLASH_SHUTTERS=1 fits the eye-protection hardware first. FLASH_SHOTS=1 photographs each case at its worst.
const cases = (process.env.FLASH_CASES ?? 'face,away,cover,kick,throw,katana,run').split(',');
const shutters = process.env.FLASH_SHUTTERS === '1';
const photos = process.env.FLASH_SHOTS === '1';

export default async function probe(page, h) {
  const started = Date.now();
  while (Date.now() - started < 90000) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing')) break;
    await h.sleep(1000);
  }
  const setup = await page.evaluate(async shutters => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const updateEnemy = ctx.enemies.updateEnemy.bind(ctx.enemies);
    ctx.enemies.updateEnemy = (enemy, dt) => {
      if (enemy !== window.__defender) updateEnemy(enemy, dt);
    };
    window.__ctx = ctx;
    window.__o = o;
    ctx.player.maxHealth = ctx.player.health = 1e5;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
    const weapons = await import('/src/enemies/outpost/weapons.ts');
    window.__grenade = weapons.soldierAttacks('trooper').find(a => a.name === 'grenade');
    // Every white-out, with where it came from.
    window.__log = [];
    const sup = o.suppression;
    const flash = sup.flash.bind(sup);
    sup.flash = (at, ...rest) => {
      const p = ctx.player;
      const hit = flash(at, ...rest);
      window.__log.push({ kind: 'white', at: at.toArray().map(n => +n.toFixed(2)), d: +p.eye.distanceTo(at).toFixed(2), t: +ctx.time.elapsed.toFixed(2), hit, strength: +(sup.last ? sup.last.strength : sup.blind).toFixed(3), seconds: +(sup.last ? sup.last.seconds : sup.blindSeconds ?? 0).toFixed(2), dazed: o.dazed ?? null });
      return hit;
    };
    ctx.events.on('flashbang:bang', b => {
      const defender = o.soldiers.find(s => s.e === window.__defender);
      window.__log.push({
        kind: 'bang', at: b.position.toArray().map(n => +n.toFixed(2)), returned: b.returned,
        d: +ctx.player.eye.distanceTo(b.position).toFixed(2), t: +ctx.time.elapsed.toFixed(2),
        daze: defender ? +(defender.injuries.concussedUntil - o.w.now).toFixed(2) : null,
      });
    });
    // The contract with chatter: what a return says (absent before this branch).
    ctx.events.on('grenade:returned', r => window.__log.push({ kind: 'returned', how: r.how, thrower: r.thrower, grenade: r.kind, pos: r.pos.toArray().map(n => +n.toFixed(2)) }));
    let fitted = false;
    if (shutters) {
      // As the lab's row does (lab/implants.ts): hand it over, open the slots, fit it.
      const l = ctx.progression.loadout;
      l.grant('glareShutters');
      while (l.openSlot('hardware')) { /* opened */ }
      l.fit('glareShutters', true);
      fitted = l.fitted.has('glareShutters') && ctx.player.flashStrengthScale === 0.4;
    }
    return { fitted };
  }, shutters);

  // The soldier 10 m off the player's left, the player at a fixed spot facing +x.
  const place = (x, z, yaw) => page.evaluate(({ x, z, yaw }) => {
    const { ctx } = window.__op2;
    const p = ctx.player;
    const at = p.position.clone().set(x, 0.1, z);
    ctx.world.nav.nearest(at, 6, at);
    p.teleport(at, yaw);
    p.velocity.set(0, 0, 0);
    p.pitch = -0.15;
    return at.toArray();
  }, { x, z, yaw });

  const throwAtPlayer = (ahead = 1.2, from = [10, 0], guard = false) => page.evaluate(({ ahead, from, guard }) => {
    const { ctx } = window.__op2;
    const o = window.__o;
    const p = ctx.player;
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
    const at = p.position.clone();
    at.x += from[0];
    at.z += from[1];
    ctx.world.nav.nearest(at, 6, at);
    o.formSquad(1, at);
    const e = ctx.enemies.spawn('trooper', at);
    const s = e.soldier ?? o.soldiers.find(x => x.e === e);
    s.throwKind = 'flash';
    s.flashes = 2;
    // At the player's feet, a little in front of where he looks.
    // Along the way he faces (his yaw, not `forward`, which waits for the next frame after a teleport).
    s.throwAt.copy(p.position);
    s.throwAt.x += -Math.sin(p.yaw) * ahead;
    s.throwAt.z += -Math.cos(p.yaw) * ahead;
    s.throwAt.y = guard ? p.eye.y - 0.5 : p.position.y + 0.1;
    s.sees = false;
    window.__log.length = 0;
    window.__thrownAt = ctx.time.elapsed;
    window.__grenade.fire(e, o.w);
    // He has thrown: he goes, so nothing else he does gets in the measurement.
    window.__from = e.position.clone();
    ctx.enemies.withdraw?.(e);
    return { soldier: at.toArray().map(n => +n.toFixed(1)), target: s.throwAt.toArray().map(n => +n.toFixed(2)) };
  }, { ahead, from, guard });

  const addDefender = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const at = ctx.player.position.clone();
    at.x += 10;
    ctx.world.nav.nearest(at, 2, at);
    o.formSquad(1, at);
    const e = ctx.enemies.spawn('trooper', at);
    e.yaw = -Math.PI / 2;
    e.char.root.rotation.y = e.yaw;
    window.__defender = e;
  });

  // Waits until the live enemy grenade is within `reach` of the eye and (if asked) on the floor, then runs `act` in the page.
  const whenNear = (reach, act) => page.evaluate(({ reach, act }) => new Promise(done => {
    const { ctx } = window.__op2;
    const pool = Array.from({ length: 4 }, () => ({ position: new ctx.player.position.constructor(), fuse: 0, maxFuse: 0, distance: 0, flash: false, inReach: false }));
    const t0 = performance.now();
    const tick = () => {
      const n = ctx.combat.listIncomingGrenades(ctx.player.eye, 8, pool);
      if (n > 0 && pool[0].distance <= reach && pool[0].position.y < ctx.player.eye.y) {
        const before = pool[0].position.toArray().map(v => +v.toFixed(2));
        const fuse = +pool[0].fuse.toFixed(2);
        const action = act === 'kick' ? 'melee' : 'grenade';
        ctx.input.simulate(action, true);
        requestAnimationFrame(() => requestAnimationFrame(() => ctx.input.simulate(action, false)));
        done({ act, at: before, fuse, ms: Math.round(performance.now() - t0) });
        return;
      }
      if (performance.now() - t0 > 4000) { done({ act, missed: true }); return; }
      requestAnimationFrame(tick);
    };
    tick();
  }), { reach, act });

  const settle = async () => {
    await h.sleep(3200);
    return page.evaluate(() => {
      const log = window.__log.slice();
      const white = log.find(x => x.kind === 'white');
      const bang = log.find(x => x.kind === 'bang');
      return {
        blinded: white ? white.hit : false,
        strength: white?.hit ? white.strength : 0,
        seconds: white?.hit ? white.seconds : 0,
        bangAt: bang?.at, bangDist: bang?.d, bangT: bang ? +(bang.t - window.__thrownAt).toFixed(2) : null,
        bangs: log.filter(x => x.kind === 'bang').length,
        defenderDaze: bang?.daze,
        returned: log.filter(x => x.kind === 'returned').map(x => `${x.how}/${x.grenade}/${x.thrower ? 'uid' : 'null'}`).join(',') || null,
        dazed: white?.dazed ?? null,
        log,
      };
    });
  };

  const reset = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const sup = window.__o.suppression;
    ctx.input.simulate('aim', false);
    window.__defender = null;
    sup.reset();
    ctx.render.post.flash?.(0xffffff, 0, 0.01);
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
  });

  // An open spot: nothing solid for 14 m either way along x, at knee and head height.
  const SPOT = await page.evaluate(() => {
    const { ctx } = window.__op2;
    const p = ctx.player;
    const V = p.position.constructor;
    for (let x = -100; x <= 100; x += 5) for (let z = -100; z <= 100; z += 5) {
      const at = new V(x, 0.1, z);
      if (!ctx.world.nav.nearest(at, 1.5, at)) continue;
      let clear = true;
      for (const y of [0.3, 1.0, 1.8, 3.5]) for (const sx of [1, -1]) {
        const eye = at.clone(); eye.y += y;
        if (ctx.physics.raycast(eye, new V(sx, 0, 0), sx > 0 ? 13 : 14, 1)) clear = false;
      }
      if (clear) return [+at.x.toFixed(2), +at.z.toFixed(2)];
    }
    return [-30, -10];
  });
  const FACE = -Math.PI / 2; // forward +x, toward the soldier
  const out = { setup, spot: SPOT, cases: {} };
  for (const c of cases) {
    await reset();
    await h.sleep(600);
    let r = {};
    if (c === 'face' || c === 'away') {
      await place(SPOT[0], SPOT[1], FACE);
      r.thrown = await throwAtPlayer(1.5);
      // Wherever it came to rest, he looks straight at it, or turns his back on it, just before it goes.
      r.look = await page.evaluate(away => new Promise(done => {
        const { ctx } = window.__op2;
        const pool = Array.from({ length: 4 }, () => ({ position: new ctx.player.position.constructor(), fuse: 0, maxFuse: 0, distance: 0, flash: false, inReach: false }));
        const t0 = performance.now();
        const tick = () => {
          const n = ctx.combat.listIncomingGrenades(ctx.player.eye, 14, pool);
          if (n > 0 && pool[0].fuse < 0.25) {
            const p = ctx.player;
            const to = pool[0].position.clone().sub(p.eye);
            p.yaw = Math.atan2(-to.x, -to.z) + (away ? Math.PI : 0);
            p.pitch = away ? 0 : Math.asin(Math.max(-1, Math.min(1, to.y / to.length())));
            done({ at: pool[0].position.toArray().map(v => +v.toFixed(2)), d: +pool[0].distance.toFixed(2) });
            return;
          }
          if (performance.now() - t0 > 4000) { done({ missed: true }); return; }
          requestAnimationFrame(tick);
        };
        tick();
      }), c === 'away');
      if (photos) await h.sleep(60);
    } else if (c === 'cover') {
      // A wall between: find the nearest wall from the spot and put the player 1 m in front of it, the throw lands 2 m behind it.
      const wall = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const p = ctx.player;
        for (const [x, z] of [[-30, -10], [-20, -10], [-10, 0], [0, -19], [-30, 10], [10, 10]]) {
          const at = p.position.clone().set(x, 0.1, z);
          ctx.world.nav.nearest(at, 6, at);
          for (let k = 0; k < 16; k++) {
            const a = (k / 16) * Math.PI * 2;
            const dir = new at.constructor(Math.cos(a), 0, Math.sin(a));
            const eye = at.clone(); eye.y += 1.6;
            const hit = ctx.physics.raycast(eye, dir, 6, 1);
            if (!hit || hit.distance < 1.5) continue;
            // Something solid at eye height and still solid 2 m past the near face (a wall, not a post).
            const behind = eye.clone().addScaledVector(dir, hit.distance + 2.2);
            const back = ctx.physics.raycast(behind, dir.clone().negate(), 2.2, 1);
            if (!back) continue;
            return { stand: eye.clone().addScaledVector(dir, hit.distance - 1.2).setY(at.y).toArray(), dir: dir.toArray(), wall: hit.distance };
          }
        }
        return null;
      });
      r.wall = wall;
      if (!wall) { out.cases[c] = { skipped: 'no wall found' }; continue; }
      const yaw = Math.atan2(-wall.dir[0], -wall.dir[2]);
      await place(wall.stand[0], wall.stand[2], yaw);
      // The soldier on the far side of the wall: lands 2.5 m behind it.
      r.thrown = await page.evaluate(({ wall }) => {
        const { ctx } = window.__op2;
        const o = window.__o;
        const p = ctx.player;
        const dir = p.position.clone().set(...wall.dir);
        const at = p.position.clone().addScaledVector(dir, 12);
        ctx.world.nav.nearest(at, 8, at);
        o.formSquad(1, at);
        const e = ctx.enemies.spawn('trooper', at);
        const s = o.soldiers.find(x => x.e === e);
        s.throwKind = 'flash';
        s.flashes = 2;
        s.throwAt.copy(p.position).addScaledVector(dir, 3.7);
        s.throwAt.y = p.position.y + 0.1;
        s.sees = false;
        window.__log.length = 0;
        window.__thrownAt = ctx.time.elapsed;
        window.__grenade.fire(e, o.w);
        // It is the bang behind the wall that is measured, so the grenade is put there whatever its arc did.
        const g = ctx.combat.projectiles?.live?.find?.(q => q.live && q.kind === 'grenade');
        if (g) { g.position.copy(s.throwAt); g.position.y += 0.3; g.velocity.set(0, 0, 0); }
        return { soldier: at.toArray().map(n => +n.toFixed(1)), target: s.throwAt.toArray().map(n => +n.toFixed(2)), moved: !!g };
      }, { wall });
    } else if (['kick', 'throw', 'katana'].includes(c)) {
      await place(SPOT[0], SPOT[1], FACE);
      if (c === 'katana') {
        await page.evaluate(() => {
          const { ctx } = window.__op2;
          ctx.player.pitch = 0;
          ctx.weapons.give('sword');
          ctx.weapons.switchTo('sword');
        });
        await h.sleep(600);
        await page.evaluate(() => window.__op2.ctx.input.simulate('aim', true));
        await page.waitForFunction(() => window.__op2.ctx.weapons.guarding, null, { timeout: 5000 });
      }
      r.thrown = await throwAtPlayer(c === 'katana' ? 0 : 1.2, [10, 0], c === 'katana');
      await addDefender();
      if (c !== 'katana') r.act = await whenNear(c === 'kick' ? 2.6 : 3.6, c);
      if (photos) {
        await page.waitForFunction(() => window.__log.some(e => e.kind === 'bang'), null, { timeout: 6000 });
        await h.shot(`${c}-flash`);
      }
    } else if (c === 'squad') {
      // Three men 10 m off; one throws; the player throws it back at them. How many are dazed, and for how long.
      await place(SPOT[0], SPOT[1], FACE);
      r.thrown = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const o = window.__o;
        const p = ctx.player;
        for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
        const at = p.position.clone(); at.x += 10;
        ctx.world.nav.nearest(at, 6, at);
        o.formSquad(3, at);
        const men = [0, 1, 2].map(i => { const q = at.clone(); q.z += (i - 1) * 1.6; ctx.world.nav.nearest(q, 3, q); return ctx.enemies.spawn('trooper', q); });
        const s = o.soldiers.find(x => x.e === men[1]);
        s.throwKind = 'flash'; s.flashes = 2; s.sees = false;
        s.throwAt.copy(p.position); s.throwAt.x += 1.2; s.throwAt.y = p.position.y + 0.1;
        window.__men = men;
        window.__dazed0 = o.dazed;
        window.__log.length = 0;
        window.__thrownAt = ctx.time.elapsed;
        window.__grenade.fire(men[1], o.w);
        window.__from = at.clone();
        return { men: men.length };
      });
      r.act = await whenNear(3.6, 'throw');
      await h.sleep(1500);
      r.men = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const o = window.__o;
        return { dazed: o.dazed - window.__dazed0, seconds: window.__men.map(e => { const s = o.soldiers.find(x => x.e === e); return s ? +Math.max(0, s.injuries.concussedUntil - o.w.now).toFixed(2) : null; }) };
      });
    } else if (c === 'run') {
      await place(SPOT[0], SPOT[1], FACE);
      r.thrown = await throwAtPlayer(1.2);
      // He sees it coming at 0.3 s, turns and goes: 9 m/s with one dash's worth on top, along the floor (scripted, so the
      // distance is the same every run).
      r.ran = await page.evaluate(() => new Promise(done => {
        const { ctx } = window.__op2;
        const p = ctx.player;
        const start = p.position.clone();
        const t0 = ctx.time.elapsed;
        const tick = () => {
          const t = ctx.time.elapsed - t0;
          if (t > 0.3) {
            const d = Math.min(Math.min(t - 0.3, 2) * 9 + (t > 0.45 ? 4 : 0), 13);
            p.teleport(start.clone().setX(start.x - d), Math.PI / 2);
          }
          if (t > 2.4) { done(+p.position.distanceTo(start).toFixed(1)); return; }
          requestAnimationFrame(tick);
        };
        tick();
      }));
    }
    if (photos && (c === 'face' || c === 'away')) {
      await h.sleep(250);
      await h.shot(`${c}${shutters ? '-shutters' : ''}`);
    }
    Object.assign(r, await settle());
    out.cases[c] = r;
  }
  // The table: one line a case.
  out.table = Object.entries(out.cases).map(([c, r]) => `${c.padEnd(6)} blinded=${r.blinded ? 'yes' : 'no '} strength=${(r.strength ?? 0).toFixed(2)} seconds=${(r.seconds ?? 0).toFixed(2)} bang ${r.bangDist ?? '-'} m from eyes at t=${r.bangT ?? '-'} s; soldier daze ${r.defenderDaze ?? '-'} s${r.returned ? ` [event ${r.returned}]` : ''}`);
  out.passed = ['kick', 'throw', 'katana'].every((name, i) => {
    const r = out.cases[name];
    return !r || (r.bangs === 1 && r.bangDist > 6 && r.defenderDaze > 0 && !r.blinded
      && r.returned?.startsWith(`${['kick', 'throw', 'slice'][i]}/flash/`));
  });
  return out;
}

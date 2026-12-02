// A satchel charge goes with what it is planted on. The trigger for two motion sheets on the Test Range:
//
//   SATCHEL_STEP=enemy  a charge on the chest of a soldier walking his beat: it rides him as he walks, rides his ragdoll when
//                       he is shot, and goes off where the body lies.
//   SATCHEL_STEP=moto   three charges tossed onto a parked motorcycle; the player gets on, rides, jumps off; the bike rolls
//                       on with the charges into a group of enemies, and RMB sets them off there.
//
//   SATCHEL_STEP=enemy node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/satchel-ride.mjs \
//     --until "window.__op2?.game?.state === 'playing'" --frames 24 --every 160 --cols 4 --tile 720 --dpr 2 --w 1440 --h 900 \
//     --out tools/out/satchel/enemy.png
//   SATCHEL_STEP=moto  ... --every 250 --out tools/out/satchel/moto.png
//
// For the numbers, the same script through shot.mjs with SATCHEL_READ=1 (real time): it plays the scene out and returns how
// far each charge ever was from the bone or the hull it is on (`worst`, metres, measured as each frame is drawn), where the
// bike was when the player left it and when the charges went off, and where the blasts were.
//   SATCHEL_STEP=moto SATCHEL_READ=1 node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/satchel-ride.mjs \
//     --out tools/out/satchel/moto-end.png --wait 1500 --timeout 150
export default async function satchelRide(page, h) {
  const step = process.env.SATCHEL_STEP ?? 'enemy';
  // The lab (the range's spawner) is loaded a moment after the game is.
  for (let i = 0; i < 80 && !(await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')); i++) await h.sleep(100);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    // The range's own parked vehicles and anything else in the way.
    ctx.progression.driveables.clear();
    ctx.weapons.give('satchel');
    ctx.weapons.switchTo('satchel');
    window.__sat = { log: {}, worst: 0, blasts: [] };
    const explode = ctx.combat.explode.bind(ctx.combat);
    ctx.combat.explode = (at, spec) => {
      if (spec.source === 'satchel') window.__sat.blasts.push(at.toArray().map(n => +n.toFixed(2)));
      explode(at, spec);
    };
  });
  const look = (px, py, pz, tx, ty, tz) => page.evaluate(([px, py, pz, tx, ty, tz]) => {
    const { player } = window.__op2.ctx;
    player.teleport(player.position.clone().set(px, py, pz));
    const dx = tx - px, dy = ty - (py + 1.6), dz = tz - pz;
    player.yaw = Math.atan2(-dx, -dz);
    player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }, [px, py, pz, tx, ty, tz]);
  const tap = async (action, ms = 48) => {
    await page.evaluate(a => window.__op2.ctx.input.simulate(a, true), action);
    await h.sleep(ms);
    await page.evaluate(a => window.__op2.ctx.input.simulate(a, false), action);
  };
  const charges = () => page.evaluate(() => window.__op2.ctx.combat.projectiles.active
    .filter(p => p.sticky && p.source === 'satchel')
    .map(p => ({ resting: p.resting, hold: p.hold.kind, at: p.position.toArray().map(n => +n.toFixed(2)) })));
  // SATCHEL_READ=1 (through shot.mjs, real time): play it out and hand back the numbers.
  const read = async result => {
    if (!process.env.SATCHEL_READ) return result;
    await h.sleep(step === 'enemy' ? 4500 : 7500);
    const s = await page.evaluate(() => ({ worst: window.__sat.worst, blasts: window.__sat.blasts, log: window.__sat.log }));
    return { ...result, ...s, left: await charges() };
  };
  await h.sleep(400);

  if (step === 'enemy') {
    await look(0, 0, 9, 0, 1.2, 2);
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const at = ctx.player.position.clone().set(0, 0, 2);
      // The lab's own patrol: he walks a 10 m beat across the player's view and does not shoot.
      const e = window.__lab.spawner.place('trooper', at, 'patrol');
      window.__sat.enemy = e;
    });
    await h.sleep(900);
    // A charge at his chest, by the same road a tossed one takes (Combat.spawnProjectile, then Projectiles.stickCharge).
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const e = window.__sat.enemy;
      const o = ctx.player.eye.clone();
      const d = e.center.clone().addScaledVector(e.velocity, 0.12).sub(o).normalize();
      ctx.combat.spawnProjectile({
        origin: o, velocity: d.multiplyScalar(60), kind: 'shell', team: 'player', damage: 15, source: 'satchel', gravity: 22,
        lifetime: 14, sticky: true, trail: 'none', explosion: { radius: 10.5, damage: 420, kind: 'barrel', selfDamage: 0 },
      });
    });
    await h.sleep(250);
    const planted = await charges();
    // The timeline the sheet's frames run under: measure every frame, shoot him at 1.6 s, set the charge off at 3.1 s.
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const s = window.__sat;
      const t0 = ctx.time.elapsed;
      const p = ctx.combat.projectiles.active.find(q => q.sticky && q.source === 'satchel');
      const bone = p?.hold.object;
      const probe = ctx.player.position.clone();
      s.log.kind = p?.hold.kind;
      s.log.track = [];
      let shot = false, blown = false;
      ctx.render.beforeDraw.add(() => {
        const t = ctx.time.elapsed - t0;
        if (p && p.live && p.resting && bone) {
          // How far the charge is from where its own bone puts it, after everything has moved this frame.
          bone.updateWorldMatrix(true, false);
          const off = probe.copy(p.hold.local).applyMatrix4(p.hold.object.matrixWorld).distanceTo(p.position);
          s.worst = Math.max(s.worst, off);
          if (s.log.track.length < 40 && Math.floor(t * 8) > s.log.track.length - 1) s.log.track.push([+t.toFixed(2), ...p.position.toArray().map(n => +n.toFixed(2)), s.enemy.alive ? 1 : 0]);
        }
        if (!shot && t > 1.6) {
          shot = true;
          const o = ctx.player.eye.clone();
          const d = s.enemy.center.clone().sub(o).normalize();
          s.log.aliveBefore = s.enemy.alive;
          for (let i = 0; i < 6; i++) ctx.combat.fireRay(o, d, { damage: 400, source: 'smg', team: 'player', tracer: 'bullet', force: 60 });
          s.log.aliveAfter = s.enemy.alive;
          s.log.holdAfterDeath = p?.hold.kind;
        }
        if (!blown && t > 3.1) {
          blown = true;
          s.log.at = p?.position.toArray().map(n => +n.toFixed(2));
          s.log.restingAtBlast = p?.resting;
          s.log.set = ctx.combat.projectiles.detonateStickies('satchel');
        }
      });
    });
    return read({ step, planted });
  }

  // The motorcycle: parked across the lane, nose to +X.
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const d = ctx.progression.driveables;
    const at = ctx.player.position.clone().set(-25, 0, 15);
    window.__sat.bike = d.spawn('moto', at, Math.PI / 2);
    // The crowd it is going to: six men standing guard 45 m down the lane.
    const men = [];
    for (let i = 0; i < 6; i++) {
      const e = window.__lab.spawner.place(i % 2 ? 'trooper' : 'husk', at.clone().set(13 + (i % 3) * 2.2, 0, 13.7 + Math.floor(i / 3) * 2.6), 'off');
      if (e) men.push(e);
    }
    window.__sat.men = men;
  });
  await h.sleep(500);
  // Three real tosses onto its side, from 3 m.
  // (A toss leaves the hand with 3.5 m/s of lift, so the aim is a little under where each is to land.)
  const aims = [[-25.6, 0.5], [-24.5, 0.75], [-25.05, 0.2]];
  for (const [x, y] of aims) {
    await look(-25.3, 0, 11.6, x, y, 15);
    await h.sleep(120);
    await tap('fire');
    await h.sleep(1000);
  }
  const planted = await charges();
  // On the bike, throttle open.
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const s = window.__sat;
    s.bike.board(0);
    ctx.input.simulate('forward', true);
    const t0 = ctx.time.elapsed;
    const body = s.bike.model.body;
    const probe = ctx.player.position.clone();
    const mine = () => ctx.combat.projectiles.active.filter(p => p.sticky && p.source === 'satchel');
    s.log.kinds = mine().map(p => p.hold.kind);
    let left = false, blown = false, aimAt = 0;
    ctx.render.beforeDraw.add(() => {
      const t = ctx.time.elapsed - t0;
      const bike = s.bike;
      for (const p of mine()) {
        if (!p.resting || p.hold.object !== body) continue;
        const off = probe.copy(p.hold.local).applyMatrix4(body.matrixWorld).distanceTo(p.position);
        s.worst = Math.max(s.worst, off);
      }
      if (!left && t > 0.7) {
        left = true;
        ctx.input.simulate('forward', false);
        s.log.left = { t: +t.toFixed(2), x: +bike.position.x.toFixed(1), speed: +bike.speed.toFixed(1), resting: mine().filter(p => p.resting).length };
        bike.exit(false);
      }
      if (left && bike.alive) {
        // The player watches it go.
        const { player } = ctx;
        const dx = bike.position.x - player.position.x, dz = bike.position.z - player.position.z;
        player.yaw = Math.atan2(-dx, -dz);
        player.pitch = Math.atan2(0.9 - (player.position.y + 1.6), Math.hypot(dx, dz));
      }
      if (left && !blown && (bike.position.x > 13.5 || bike.speed < 2.5)) {
        blown = true;
        aimAt = t;
        s.log.blown = {
          t: +t.toFixed(2), x: +bike.position.x.toFixed(1), speed: +bike.speed.toFixed(1), rolled: +(bike.position.x - s.log.left.x).toFixed(1),
          y: +bike.position.y.toFixed(2), charges: mine().map(p => p.position.toArray().map(n => +n.toFixed(2))), weapon: ctx.weapons.current,
          menAlive: s.men.filter(e => e.alive).length, holstered: ctx.weapons.holstered,
        };
        // The clacker: right click with the satchel in hand. (Pressed after this frame ends, so the next one sees the press.)
        ctx.weapons.switchTo('satchel');
        Promise.resolve().then(() => ctx.input.simulate('aim', true));
      }
      if (blown && aimAt >= 0 && t > aimAt + 0.05) {
        Promise.resolve().then(() => ctx.input.simulate('aim', false));
        // Still out after the click (the hands were not up yet)? Then by the same call the click makes.
        if (t > aimAt + 0.5) {
          s.log.byClick = mine().length === 0;
          if (!s.log.byClick) ctx.combat.projectiles.detonateStickies('satchel', true);
          s.log.menAfter = s.men.filter(e => e.alive).length;
          aimAt = -1;
        }
      }
    });
  });
  return read({ step, planted });
}

// Browser proof sheets for wf-quiver (`tools/sheet.mjs --port 5281 --url "/?sandbox=range&live=1&map=range&load=husk,brute" --until "!!window.__range"`).
// QWF_CASE selects:
//   sam-top-tank    SAM + Top attack climbing 20 m on the Test Range, tipping over, and diving vertically onto a real tank.
//   tandem-tank     Full-size Quiver Tandem hitting a real 1000 HP tank and destroying it in one shot.
//   micro-mirv-nano Micro pod + MIRV splitting short of targets into tiny sparkling nano rockets.
export default async function quiverWfSheets(page, h) {
  const which = process.env.QWF_CASE ?? 'sam-top-tank';
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => !!window.__range, null, { timeout: 120000 });

  const arm = mods => ev(list => {
    const { ctx } = window.__range;
    ctx.player.modifiers.invulnerable = true;
    ctx.render.dynamicResolution.enabled = false;
    if (window.__lab?.settings) window.__lab.settings.overlay = false;
    const w = ctx.weapons;
    w.give('quiver');
    w.switchTo('quiver');
    w.modifiers.bottomlessMag = false;
    for (const id of [...w.fitted]) w.fitMod(id, false);
    for (const id of list) { w.grantMod(id); w.fitMod(id, true); }
    w.refillMagazines();
    for (const e of ctx.enemies.alive) { e.health = 0; e.alive = false; }
  }, mods);

  const waitFor = async (test, ms, arg) => {
    for (let t = 0; t < ms; t += 16) {
      if (await ev(test, arg)) return true;
      await h.sleep(16);
    }
    return false;
  };

  if (which === 'sam-top-tank') {
    await arm(['quiverSam', 'quiverTop']);
    await h.sleep(300);
    await ev(() => {
      const R = window.__range;
      const { ctx } = R;
      const tank = ctx.enemies.vehicles.spawnGround('tank', {
        x: 16, y: 0.01, z: 0, route: [], tag: null, crew: [], crewTag: null, holds: false, holdYaw: NaN, parked: true,
      });
      tank.drive.yaw = 0.65;
      ctx.player.teleport(ctx.player.position.clone().set(-22, 0.01, 0), -Math.PI / 2);
      R.aim(16, 1.8, 0);
      window.__qwf = { tank };
    });
    await h.sleep(300);
    await ev(() => {
      const R = window.__range;
      const { ctx } = R;
      const { tank } = window.__qwf;
      const from = ctx.player.eye.clone().add(ctx.player.forward.clone().multiplyScalar(1.2));
      const aimAt = tank.center.clone();
      aimAt.y += tank.aimLift ?? 0;
      const dir = aimAt.sub(from).normalize();
      ctx.combat.spawnProjectile({
        origin: from,
        velocity: dir.multiplyScalar(55),
        kind: 'rocket',
        team: 'player',
        damage: 99,
        source: 'quiver',
        trail: 'missile',
        target: tank,
        turnRate: 9.2,
        steerDelay: 0.04,
        weave: 0,
        accel: 195,
        topSpeed: 190,
        size: 0.6,
        lifetime: 6,
        // MOTOR.top = 3!
        quiver: { warhead: 0, motor: 3, mirv: 0, charge: 0, sam: true, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1 },
        explosion: { radius: 4.0, damage: 90, kind: 'rocket', scale: 0.85, shake: 0.03 },
      });
      // Wide elevated side camera spanning launcher (-22) to tank (+16) and sky up to y=24!
      ctx.render.viewScene.visible = false;
      ctx.player.teleport(ctx.player.position.clone().set(-3, 9.5, 25), 0);
      R.aim(-3, 10.5, 0);
    });
    return;
  }

  if (which === 'tandem-tank') {
    await arm(['quiverTandem']);
    await h.sleep(300);
    await ev(() => {
      const R = window.__range;
      const { ctx } = R;
      const tank = ctx.enemies.vehicles.spawnGround('tank', {
        x: 10, y: 0.01, z: 0, route: [], tag: null, crew: [], crewTag: null, holds: false, holdYaw: NaN, parked: true,
      });
      tank.drive.yaw = 0.55;
      ctx.player.teleport(ctx.player.position.clone().set(-10, 0.01, 0), -Math.PI / 2);
      R.aim(10, 1.8, 0);
      window.__qwf = { tank, hpBefore: tank.health };
    });
    await h.sleep(300);
    await ev(() => {
      const R = window.__range;
      const { ctx } = R;
      const { tank } = window.__qwf;
      const from = ctx.player.eye.clone().add(ctx.player.forward.clone().multiplyScalar(1.2));
      const aimAt = tank.center.clone();
      aimAt.y += tank.aimLift ?? 0;
      const dir = aimAt.sub(from).normalize();
      ctx.combat.spawnProjectile({
        origin: from,
        velocity: dir.multiplyScalar(54),
        kind: 'rocket',
        team: 'player',
        damage: 110,
        source: 'quiver',
        trail: 'swarm',
        target: tank,
        turnRate: 3.4,
        steerDelay: 0.05,
        weave: 0.02,
        accel: 42,
        topSpeed: 54,
        size: 0.6,
        lifetime: 6,
        // WARHEAD.tandem = 2!
        quiver: { warhead: 2, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1 },
        explosion: { radius: 3.5, damage: 90, kind: 'rocket', scale: 0.7, shake: 0.025 },
      });
      ctx.render.viewScene.visible = false;
      ctx.player.teleport(ctx.player.position.clone().set(2, 3.0, 14), 0);
      R.aim(10, 2.2, 0);
    });
    await waitFor(() => {
      const { ctx } = window.__range;
      const { tank } = window.__qwf;
      const p = ctx.combat.projectiles.active.find(x => x.quiver?.active);
      return !p || !tank.alive || p.position.distanceTo(tank.center) < 9.5;
    }, 2500);
    return;
  }

  // micro-mirv-nano on Test Range
  await arm(['quiverMicro', 'quiverMirv']);
  await h.sleep(300);

  await ev(() => {
    const R = window.__range;
    const { ctx } = R;
    ctx.player.teleport(ctx.player.position.clone().set(0, 0.01, 10), 0);
    const p = ctx.player;
    const base = p.position.clone().set(0, 0.01, -10);
    const e1 = ctx.enemies.spawn('brute', base.clone());
    const e2 = ctx.enemies.spawn('husk', base.clone().set(-3.0, 0.01, -11.5));
    const e3 = ctx.enemies.spawn('husk', base.clone().set(3.0, 0.01, -11.5));
    for (const e of [e1, e2, e3]) if (e) { e.health = e.maxHealth = 4000; e.dummy = true; }
    window.__qwf = { targets: [e1, e2, e3].filter(Boolean), base };
    R.aim(0, 1.4, -10);
  });
  await h.sleep(300);

  // Fire 4 micro+MIRV missiles slightly staggered so splits -> fanning tiny nanos -> sparkling pops all show!
  await ev(() => {
    const { ctx } = window.__range;
    const { targets, base } = window.__qwf;
    const p = ctx.player;
    for (let i = 0; i < 4; i++) {
      const t = targets[i % targets.length] ?? null;
      const from = p.eye.clone().set((i - 1.5) * 0.65, p.eye.y + 0.15, 8.2 - i * 1.3);
      const aimPt = t ? t.center.clone() : base.clone();
      const dir = aimPt.sub(from).normalize();
      ctx.combat.spawnProjectile({
        origin: from,
        velocity: dir.multiplyScalar(32),
        kind: 'rocket',
        team: 'player',
        damage: 42,
        source: 'quiver',
        trail: 'swarm',
        target: t,
        turnRate: 2.4,
        steerDelay: 0.05,
        weave: 0.12,
        accel: 55,
        topSpeed: 60,
        size: 0.34,
        lifetime: 5,
        quiver: { warhead: 0, motor: 0, mirv: 3, charge: 0, sam: false, micro: true, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1 },
        explosion: { radius: 2, damage: 38, kind: 'rocket', scale: 0.4, shake: 0.01 },
      });
    }
  });
  await waitFor(() => {
    const { ctx } = window.__range;
    const { base } = window.__qwf;
    const p = ctx.combat.projectiles.active.find(x => x.quiver?.active);
    return !p || p.quiver.round.child || p.position.distanceTo(base) < 12.0;
  }, 2000);
}

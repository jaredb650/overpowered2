// Trigger for tools/sheet.mjs: the Quiver mods' review-fix proofs on the live range (`/?sandbox=range&live=1&load=husk,brute`).
// QFX_CASE picks the scene; the sheet's frames start when this returns.
//
//   tandem       one Tandem round crosses the view into a brute with a husk behind him: precursor flash, the copper-white
//                jet through both, spall out of the far side. --frames 24 --every 33
//   fuse         one Delayed-fuse round from the side into a husk: the punch, the burning motor throwing the body across the
//                view, the blast.
//                --frames 24 --every 80
//   loiter       two dumb Loiter shots from open ground; the view then stands 35 m back, so the climb and the whole orbit
//                show; a husk turns up under it at 3.4 s, the view comes down and they dive on him. --frames 24 --every 250
//
//   QFX_CASE=fuse node tools/sheet.mjs --port 5302 --url "/?sandbox=range&live=1&load=husk,brute" --until "!!window.__range" \
//     --wait 2500 --script tools/scripts/quiver-fix-sheets.mjs --frames 24 --every 80 --dpr 2 --w 1440 --h 900 \
//     --out tools/out/quiver-fix/fuse.png
export default async function quiverFixSheets(page, h) {
  const which = process.env.QFX_CASE ?? 'tandem';
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => !!window.__range, null, { timeout: 120000 });

  const arm = mods => ev(list => {
    const { ctx } = window.__range;
    ctx.player.modifiers.invulnerable = true;
    const w = ctx.weapons;
    w.give('quiver');
    w.switchTo('quiver');
    w.modifiers.bottomlessMag = false;
    for (const id of [...w.fitted]) w.fitMod(id, false);
    for (const id of list) { w.grantMod(id); w.fitMod(id, true); }
    w.refillMagazines();
    // Nobody shoots back or wanders off: these are pictures of the rounds.
    for (const e of ctx.enemies.alive) { e.health = 0; e.alive = false; }
  }, mods);

  /** Frozen-clock wait until `test` (page-side) is true or `ms` pass. */
  const waitFor = async (test, ms, arg) => {
    for (let t = 0; t < ms; t += 16) {
      if (await ev(test, arg)) return true;
      await h.sleep(16);
    }
    return false;
  };

  if (which === 'tandem') {
    await arm(['quiverTandem']);
    await h.sleep(800);
    await ev(() => {
      const R = window.__range;
      const { ctx } = R;
      const p = ctx.player;
      const fwd = p.forward.clone().setY(0).normalize();
      const right = fwd.clone().set(-fwd.z, 0, fwd.x);
      // Brute 13 m ahead and 2 m left; a husk on the round's line 3.2 m behind him. The round comes in from the right, so
      // the jet crosses the view.
      const at = p.position.clone().addScaledVector(fwd, 13).addScaledVector(right, -2);
      const from = p.position.clone().addScaledVector(fwd, 7).addScaledVector(right, 7);
      from.y = p.eye.y;
      const line = at.clone().sub(from).setY(0).normalize();
      const e1 = ctx.enemies.spawn('brute', at);
      const e2 = ctx.enemies.spawn('husk', at.clone().addScaledVector(line, 3.2));
      for (const e of [e1, e2]) if (e) { e.health = e.maxHealth = 3000; e.yaw = Math.atan2(-line.x, -line.z); }
      window.__qfx = { from, at, e1 };
      R.aim(at.x + line.x * 1.5, p.eye.y - 0.2, at.z + line.z * 1.5);
    });
    await h.sleep(500);
    await ev(() => {
      const { ctx } = window.__range;
      const { from, at, e1 } = window.__qfx;
      const target = (e1 ? e1.center : at).clone();
      const dir = target.sub(from).normalize();
      ctx.combat.spawnProjectile({
        origin: from.clone(), velocity: dir.multiplyScalar(58), kind: 'rocket', team: 'player', damage: 110, source: 'quiver',
        turnRate: 0.0001, accel: 0, topSpeed: 58, size: 0.6, trail: 'swarm',
        quiver: { warhead: 2, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1 },
        explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
      });
    });
    // Start the sheet a few frames before the impact.
    await waitFor(() => {
      const { ctx } = window.__range;
      const p = ctx.combat.projectiles.active.find(x => x.quiver?.active);
      return !p || p.position.distanceTo(window.__qfx.at) < 4.5;
    }, 2000);
    return;
  }

  if (which === 'fuse') {
    await arm(['quiverFuse']);
    await h.sleep(800);
    await ev(() => {
      const R = window.__range;
      const { ctx } = R;
      const p = ctx.player;
      const fwd = p.forward.clone().setY(0).normalize();
      const right = fwd.clone().set(-fwd.z, 0, fwd.x);
      // A husk 11 m ahead; the round comes in from the right, so the motor throws him across the view.
      const at = p.position.clone().addScaledVector(fwd, 11).addScaledVector(right, 1.5);
      const e = ctx.enemies.spawn('husk', at);
      if (e) e.health = e.maxHealth = 260;
      const from = p.position.clone().addScaledVector(fwd, 7).addScaledVector(right, 9);
      from.y = p.eye.y;
      window.__qfx = { from, at, e };
      R.aim(at.x - right.x * 3.5 + fwd.x * 2, p.eye.y + 0.6, at.z - right.z * 3.5 + fwd.z * 2);
    });
    await h.sleep(400);
    await ev(() => {
      const { ctx } = window.__range;
      const { from, at, e } = window.__qfx;
      const dir = (e ? e.center : at).clone().sub(from).normalize();
      ctx.combat.spawnProjectile({
        origin: from.clone(), velocity: dir.multiplyScalar(58), kind: 'rocket', team: 'player', damage: 110, source: 'quiver',
        turnRate: 0.0001, accel: 0, topSpeed: 58, size: 0.6, trail: 'swarm', gib: false,
        quiver: { warhead: 3, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1 },
        explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
      });
    });
    await waitFor(() => window.__range.ctx.combat.projectiles.active.some(p => p.quiver?.phase === 4), 1500);
    return;
  }

  if (which === 'loiter') {
    await arm(['quiverLoiter']);
    await ev(() => { window.__range.ctx.weapons.ammo('quiver').mag = 2; });
    await h.sleep(800);
    await ev(() => {
      const R = window.__range;
      const { ctx } = R;
      // Fired from open ground (no ceiling over the shooter or the orbit: the range's arch would keep it from loitering),
      // facing +x, steeply up.
      const p = ctx.player;
      p.teleport(p.position.clone().set(10, 0.01, 55), -Math.PI / 2);
      p.pitch = 0.7;
      ctx.input.simulate('fire', true);
      const start = ctx.time.elapsed;
      let stage = 0;
      const tick = () => {
        const t = ctx.time.elapsed - start;
        if (t > 0.08 && stage === 0) {
          stage = 1;
          ctx.input.simulate('fire', false);
        }
        // Then 35 m back, so the whole orbit is in view: two rounds climbing and circling over x 22.
        if (t > 0.5 && stage === 1) {
          stage = 2;
          p.teleport(p.position.clone().set(-26, 0.01, 55), -Math.PI / 2);
          p.pitch = 0.42;
        }
        // At 3.4 s a husk turns up under the orbit; the view comes down to watch the dive.
        if (t > 3.4 && stage === 2) {
          stage = 3;
          const e = ctx.enemies.spawn('husk', p.position.clone().set(22, 0.01, 55));
          if (e) e.health = e.maxHealth = 400;
        }
        if (stage === 3) p.pitch += (0.1 - p.pitch) * 0.06;
        if (t < 9) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await h.sleep(100);
    return;
  }

  throw new Error(`QFX_CASE ${which}?`);
}

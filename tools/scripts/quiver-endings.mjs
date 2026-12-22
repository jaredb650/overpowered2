// Trigger for tools/sheet.mjs: one Quiver shot at a squad on the live range, any fit, seen from the shooter's own eyes.
//   QE_MODS=quiverTandem,quiverAirburst   the fit
//   QE_FIRE=right|left                    right click (default) or hold and let go (QE_HOLD ms, default 700)
//   QE_AT=22                              metres to the squad
//   QE_START=arrive|now                   first frame a moment before the first missile gets there (default), or at the shot
//   QE_WHO=husk                           what stands there; QE_HP their health (default 260: tough enough to be seen struck)
//   QE_SIDE=-1                            the view from the other side
//   QE_TANK=1                             a tank in the middle of them
//   QE_CAM=11                             after the shot the view stands this far from them, off to a side, HUD and gun hidden (0: stays)
//
//   QE_MODS=quiverCryo,quiverRing node tools/sheet.mjs --port 5287 --url "/?sandbox=range&live=1&map=range&load=husk,brute" \
//     --until "!!window.__range" --wait 2500 --script tools/scripts/quiver-endings.mjs --frames 12 --every 112 --cols 6 \
//     --dpr 1 --w 1280 --h 720 --out tools/out/quiver2/ring-cryo.png
export default async function quiverEndings(page, h) {
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => !!window.__range, null, { timeout: 120000 });
  const mods = (process.env.QE_MODS ?? '').split(',').filter(Boolean);
  const at = Number(process.env.QE_AT ?? 22);
  const left = process.env.QE_FIRE === 'left';
  await ev(list => {
    const { ctx } = window.__range;
    ctx.player.modifiers.invulnerable = true;
    ctx.render.dynamicResolution.enabled = false;
    const w = ctx.weapons;
    w.give('quiver');
    w.switchTo('quiver');
    w.modifiers.bottomlessMag = false;
    for (const id of [...w.fitted]) w.fitMod(id, false);
    for (const id of list) { w.grantMod(id); w.fitMod(id, true); }
    w.refillMagazines();
    for (const e of ctx.enemies.alive) { e.health = 0; e.alive = false; }
  }, mods);
  if (process.env.QE_POS !== '0') await ev(() => {
    // The Test Range's open floor.
    const { ctx } = window.__range;
    if (new URLSearchParams(location.search).get('map') === 'range') {
      // The longest clear lane, eight metres wide, from a few places on the floor.
      const at = ctx.player.position.clone();
      let best = 0, where = null;
      for (const x of [-22, -10, 0, 10, 22]) for (const z of [-22, -10, 0, 10, 22]) for (let k = 0; k < 24; k++) {
        const t = (k / 24) * Math.PI * 2;
        const d = at.clone().set(Math.cos(t), 0, Math.sin(t));
        let reach = 60;
        for (const s of [-4, -2, 0, 2, 4]) for (const y of [0.4, 1.6, 5]) {
          const o = at.clone().set(x - d.z * s, y, z + d.x * s);
          const hit = ctx.physics.raycast(o, d, 60, 1);
          if (hit) reach = Math.min(reach, hit.distance);
        }
        if (ctx.physics.raycast(at.clone().set(x, 0.5, z), at.clone().set(0, 1, 0), 20, 1)) reach = 0;
        if (reach > best) { best = reach; where = { x, z, yaw: Math.atan2(-d.x, -d.z) }; }
      }
      ctx.player.teleport(at.set(where.x, 0.01, where.z), where.yaw);
      window.__lane = { best, ...where };
    }
  });
  await h.sleep(700);
  await ev(([dist, who, hp, withTank]) => {
    const R = window.__range;
    const { ctx } = R;
    const men = [];
    for (const [dz, dx] of [[0, 0], [-1.4, -1.8], [-1.2, 1.9], [1.8, -3], [2.2, 2.8], [3.2, 0.4]]) {
      const e = R.spawn(who, dist + dz, dx);
      if (e) { e.health = e.maxHealth = hp; men.push(e); }
    }
    if (withTank) {
      const p = ctx.player;
      const f = p.forward.clone().setY(0).normalize();
      const c = p.position.clone().addScaledVector(f, dist + 1);
      const tank = ctx.enemies.vehicles.spawnGround('tank', { x: c.x, y: 0.01, z: c.z, route: [], tag: null, crew: [], crewTag: null, holds: false, holdYaw: NaN, parked: true });
      window.__qe = { men, tank };
      R.aim(c.x, 1.4, c.z);
      return;
    }
    window.__qe = { men };
    R.aimAt(men[0]);
  }, [at, process.env.QE_WHO ?? 'husk', Number(process.env.QE_HP ?? 260), process.env.QE_TANK === '1']);
  await h.sleep(250);
  // They walk at the shooter: aimed again on the frame it goes.
  await ev(tank => { if (!tank) window.__range.aimAt(window.__qe.men[0]); }, process.env.QE_TANK === '1');
  const key = left ? 'fire' : 'aim';
  await ev(k => window.__range.ctx.input.simulate(k, true), key);
  await h.sleep(left || mods.includes('quiverOvercharge') ? Number(process.env.QE_HOLD ?? 700) : 32);
  await ev(k => window.__range.ctx.input.simulate(k, false), key);
  await h.sleep(32);
  const sgn = Number(process.env.QE_SIDE ?? 1);
  const cam = Number(process.env.QE_CAM ?? 11);
  if (cam > 0) await ev(([dist, c, sg]) => {
    const R = window.__range;
    const { ctx } = R;
    const p = ctx.player;
    const f = p.forward.clone().setY(0).normalize();
    const side = f.clone().set(-f.z, 0, f.x);
    const mid = p.position.clone().addScaledVector(f, dist);
    const eye = mid.clone().addScaledVector(f, -c * 0.82).addScaledVector(side, -c * 0.57 * sg);
    eye.y = p.position.y;
    p.teleport(eye, p.yaw);
    p.velocity.set(0, 0, 0);
    R.aim(mid.x, p.position.y + 2.6, mid.z);
    ctx.render.viewScene.visible = false;
    const css = document.createElement('style');
    css.textContent = 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important; }';
    document.head.append(css);
  }, [at, cam, sgn]);
  if (process.env.QE_START === 'now') return;
  for (let t = 0; t < 4000; t += 16) {
    const near = await ev(() => {
      const { ctx } = window.__range;
      const list = ctx.combat.projectiles.active.filter(p => p.quiver);
      if (list.length === 0) return true;
      return list.some(p => (p.helix ? p.helix.reach - p.helixTravel < 5 : window.__qe.men.some(m => m.center.distanceTo(p.position) < 6)));
    });
    if (near) return;
    await h.sleep(16);
  }
}

// Desert Raid's rooftop minigun, by hand: walks the player from the street up the stairs with his own legs, mounts the gun with his own key,
// then asks where its rounds go. Every aim point is a man-high spot in the street; `first` is what a round meets on the way there. Then it
// holds the trigger on four men standing below and says what is left of them.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=the_warren" --script tools/scripts/desert-minigun.mjs --out tools/out/you/minigun.png --w 1200 --h 750 --wait 500 --timeout 200
export default async function desertMinigun(page, h) {
  const log = {};
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat ?? null)); i++) await h.sleep(250);
  await h.sleep(1500);
  await page.evaluate(() => {
    const op = window.__op2, { ctx } = op;
    window.__hurt = 0;
    const real = ctx.player.takeDamage;
    ctx.player.takeDamage = function hurt(d) { window.__hurt += d.amount ?? 0; return real.call(this, { ...d, amount: 0 }); };
    op.campaign.host.sweep();
    window.__gun = () => ctx.progression.callInsManager.emplacements.all.find(e => Math.abs(e.spec.pos.x + 14) < 3 && Math.abs(e.spec.pos.z - 22) < 3);
  });
  log.guns = await page.evaluate(() => window.__op2.ctx.progression.callInsManager.emplacements.all.map(e => ({ at: e.spec.pos.toArray(), stand: e.standAt.toArray().map(n => +n.toFixed(2)), yaw: e.spec.yaw, arc: e.spec.arc, level: e.levelNumber, pitchMin: e.spec.pitchMin ?? null, destroyed: e.destroyed })));
  // Up the stairs on foot.
  log.climb = await page.evaluate(() => new Promise(done => {
    const { ctx } = window.__op2, p = ctx.player, V = p.position.constructor;
    p.teleport(new V(-14, 0.05, 34), 0);
    const path = [], t0 = ctx.time.elapsed;
    const legs = [[-14, 31.8], [-14, 24], [-14, 23.2]];
    let leg = 0;
    const step = () => {
      const [x, z] = legs[leg];
      p.yaw = Math.atan2(-(x - p.position.x), -(z - p.position.z)); p.pitch = 0;
      ctx.input.simulate('forward', true);
      if (path.length === 0 || Math.abs(path[path.length - 1][2] - p.position.z) > 1) path.push(p.position.toArray().map(n => +n.toFixed(2)));
      if (Math.hypot(x - p.position.x, z - p.position.z) < 0.5) leg++;
      if (leg >= legs.length || ctx.time.elapsed - t0 > 12) { ctx.input.simulate('forward', false); return done({ reached: leg >= legs.length, seconds: +(ctx.time.elapsed - t0).toFixed(1), path }); }
      requestAnimationFrame(step);
    };
    step();
  }));
  await h.sleep(300);
  await h.shot('1-on-the-deck');
  log.prompt = await page.evaluate(() => [...document.querySelectorAll('.hud *')].filter(e => e.children.length === 0 && /MAN GUN/i.test(e.textContent)).map(e => e.textContent));
  await page.evaluate(() => { window.__op2.ctx.input.simulate('interact', true); });
  await h.sleep(120);
  await page.evaluate(() => { window.__op2.ctx.input.simulate('interact', false); });
  await h.sleep(900);
  log.mounted = await page.evaluate(() => window.__gun()?.occupant === 'player');
  await h.shot('2-mounted');
  // Where a round from the muzzle goes for a chest at each of these spots, with the gun's own dip limit applied.
  log.reach = await page.evaluate(async () => {
    const { ctx } = window.__op2, g = window.__gun(), V = ctx.player.position.constructor;
    const { CG } = await import('/src/core/contracts.ts');
    const out = [];
    const spots = { 'below N': [-13, 17], 'below NE': [-9, 17], 'near N': [-10, 12], 'avenue 10 m': [-5, 13], 'avenue mid': [0, 6], 'avenue 25 m': [-2, -3], 'pump gate': [0, -10], 'pump yard': [0, -20], 'east near': [-6, 20], 'east street': [5, 22], 'east far': [22, 16], 'south east': [0, 30] };
    const pitchMin = g.seat?.plan.pitchMin ?? -0.15;
    for (const [name, [x, z]] of Object.entries(spots)) {
      const to = new V(x, 1.2, z), from = g.pivot.clone();
      const d = to.clone().sub(from); const flat = Math.hypot(d.x, d.z);
      const pitch = Math.atan2(d.y, flat);
      const yaw = Math.atan2(-d.x, -d.z), off = Math.abs(Math.atan2(Math.sin(yaw - g.spec.yaw), Math.cos(yaw - g.spec.yaw)));
      const dir = d.clone().normalize();
      const start = from.clone().addScaledVector(dir, 1.2);
      const hit = ctx.physics.raycast(start, dir, d.length() - 1.2, CG.World);
      const at = hit ? start.clone().addScaledVector(dir, hit.distance).toArray().map(n => +n.toFixed(1)) : null;
      out.push({ name, dist: +flat.toFixed(1), needPitch: +pitch.toFixed(3), dips: pitch >= pitchMin, inArc: off <= g.spec.arc, first: at, clear: !hit });
    }
    return { pitchMin, spots: out };
  });
  // Four men in the street, and the trigger held on each in turn.
  const men = [[-9, 17], [-5, 13], [0, 6], [-2, -3]];
  log.fire = [];
  for (const [i, [x, z]] of men.entries()) {
    log.fire.push(await page.evaluate(([mx, mz]) => new Promise(done => {
      const { ctx } = window.__op2, V = ctx.player.position.constructor, g = window.__gun();
      const e = ctx.enemies.spawn('trooper', new V(mx, 0, mz));
      if (!e || g.occupant !== 'player') return done({ man: [mx, mz], skipped: g.occupant !== 'player' ? 'not on the gun' : 'no body' });
      const t0 = ctx.time.elapsed, full = e.health + (e.armor ?? 0), hp0 = g.hp;
      const step = () => {
        const t = ctx.time.elapsed - t0;
        e.velocity.set(0, 0, 0); e.moveTarget?.copy(e.position);
        // The seat takes the angles a mouse would have reached; its own limits clamp them on the next frame.
        const seat = g.seat, c = e.center, eye = seat.view.position;
        const dx = c.x - eye.x, dy = c.y - eye.y, dz = c.z - eye.z, want = Math.atan2(dy, Math.hypot(dx, dz));
        seat.yaw = Math.atan2(-dx, -dz);
        seat.pitch = want;
        ctx.input.simulate('fire', true);
        if (!e.alive || t > 4) {
          ctx.input.simulate('fire', false);
          const left = e.alive ? e.health + (e.armor ?? 0) : 0;
          const r = { man: [mx, mz], alive: e.alive, health: `${Math.round(left)}/${Math.round(full)}`, seconds: +t.toFixed(1), gunPitch: +g.aimPitch.toFixed(3), wantPitch: +want.toFixed(3) };
          return done(r);
        }
        requestAnimationFrame(step);
      };
      step();
    }), [x, z]));
    await h.shot(`3-fire-${i}`);
    await page.evaluate(() => window.__op2.campaign.host.sweep());
    await h.sleep(2500);
  }
  log.parapet = await page.evaluate(() => {
    const d = window.__op2.ctx.world.objects.destruction;
    const c = d?.getCluster?.('warren.minigun.cover');
    return c ? { collapsed: c.collapsed } : null;
  });
  return log;
}

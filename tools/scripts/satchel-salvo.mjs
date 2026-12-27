// All satchels at once in the Office: plants OS_N (default 16) charges through a room and squeezes the clacker, then reports the
// longest frames and how many blasts each frame held. OS_AT=lobby|tower|spread. Run it through tools/shot.mjs on /?autostart=1&map=office.
export default async function (page, h) {
  for (let i = 0; i < 400 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing')); i++) await h.sleep(250);
  await h.sleep(1500);
  return page.evaluate(async ([n, where]) => {
    const { ctx } = window.__op2, P = ctx.player, V = P.position.constructor, pr = ctx.combat.projectiles;
    P.modifiers.invulnerable = true;
    if (ctx.waves) ctx.waves.update = () => {};
    P.teleport(where === 'tower' ? new V(20, 8.9, 14) : new V(5, 0.1, 40), 0.3);
    const frames = [], blasts = []; let count = 0;
    const blast = ctx.combat.blast.bind(ctx.combat); ctx.combat.blast = (...a) => { count++; return blast(...a); };
    const frame = () => new Promise(r => requestAnimationFrame(r));
    for (let i = 0; i < 90; i++) await frame();
    // The gun's own charge, caught as it is thrown, then dropped where it is wanted.
    let toss = null; const spawn = pr.spawn.bind(pr);
    ctx.weapons.give('satchel'); ctx.weapons.switchTo('satchel');
    for (let i = 0; i < 60; i++) await frame();
    pr.spawn = spec => { toss = { ...spec, explosion: { ...spec.explosion } }; };
    ctx.input.simulate('fire', true); await frame(); await frame(); ctx.input.simulate('fire', false);
    delete pr.spawn; void spawn;
    if (!toss) return 'no toss';
    for (let i = 0; i < n; i++) {
      const at = where === 'tower' ? new V(-26 + (i % 8) * 2.9, 13.3, i < 8 ? -8 : -12.5) : where === 'lobby' ? new V(-2 + (i % 4) * 4, 0.1, 4 + Math.floor(i / 4) * 3) : new V(-24 + (i % 8) * 6.6, i < 8 ? 0.1 : 4.5, i % 2 ? -4 : 5);
pr.spawn({ ...toss, origin: at.clone().add(new V(0, 0.6, 0)), visualFrom: undefined, velocity: new V(0, -8, 0) });
    }
    for (let i = 0; i < 90; i++) await frame();
    const planted = pr.stickyCount('satchel');
    const cost = {}, wrap = (o, name, label = name) => { const f = o?.[name]; if (typeof f !== 'function') return; o[name] = (...a) => { const t0 = performance.now(); try { return f.apply(o, a); } finally { cost[label] = +((cost[label] ?? 0) + performance.now() - t0).toFixed(1); } }; };
    const O = ctx.world.objects;
    for (const k of ['damageExplosivesInRadius', 'blastFrame', 'blastOwn', 'blastCars']) wrap(O, k);
    for (const k of ['breakables', 'props', 'doors', 'destruction', 'cars', 'furniture', 'trees', 'cradles']) wrap(O[k], 'blast', k + '.blast');
    wrap(ctx.fx, 'explosion', 'fx.explosion'); wrap(ctx.physics, 'radialImpulse'); wrap(ctx.gore, 'explosion', 'gore.explosion'); wrap(ctx.render.decals, 'add', 'decals');
    count = 0; const t = performance.now(); pr.detonateStickies('satchel'); const press = performance.now() - t, atOnce = count, costs = { ...cost };
    let last = performance.now();
    for (let i = 0; i < 180; i++) { await frame(); const now = performance.now(); frames.push(+(now - last).toFixed(1)); last = now; blasts.push(count); }
    return { costs, where, planted, atOnce, total: count, pressMs: +press.toFixed(1), first12: frames.slice(0, 12), worst: Math.max(...frames), over50: frames.filter(f => f > 50).length };
  }, [Number(process.env.OS_N ?? 16), process.env.OS_AT ?? 'spread']);
}

// Shoots down every Overtime helicopter several ways and logs how high its wreck and pieces go (docs/notes/overtime.md):
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1&dev=1" --script tools/scripts/heli-wreck-rise.mjs --timeout 600
// A wreck may never climb more than a few metres over where the craft was hit. HELI_CASES picks the cases, HELI_RUNS how many rounds of them.
export default async function (page, { sleep }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 240000 });
  return page.evaluate(async ([runs, cases]) => {
    const { ctx } = window.__op2, p = ctx.player, V = p.position.constructor;
    p.modifiers.invulnerable = true;
    ctx.waves.enterOvertime?.();
    const machines = ctx.waves.overtimeLoop.machines, veh = ctx.enemies.vehicles;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.despawn?.(e);
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const wait = async s => { const t = ctx.time.now ?? 0, w = performance.now(); while (performance.now() - w < s * 1000) await frame(); return t; };
    const rows = [];
    const marks = machines.getMarks()?.hover ?? [];
    if (!marks.length) for (let i = 0; i < 9; i++) marks.push({ x: -24 + (i % 3) * 24, y: 0, z: -24 + Math.floor(i / 3) * 24, hover: 20 });
    const kinds = cases;
    for (let n = 0; n < runs * kinds.length; n++) {
      const [what, how] = kinds[n % kinds.length].split(':');
      const m = marks[(n * 3 + Math.floor(n / kinds.length)) % marks.length];
      const over = new V(m.x, m.y + m.hover, m.z);
      let craft;
      if (what === 'gun') {
        const h = { id: 900 + n, support: false, state: 'inbound', onStationFor: 0, spawned: false, chopper: null };
        machines.spawnHelicopter(h, veh);
        craft = h.chopper;
        (craft.pilot.position ?? craft.position).copy(over);
      } else if (what === 'door') craft = veh.spawnDoorGunner(over, new V(m.x, 0, m.z));
      else craft = veh.spawnTransport(over, new V(m.x, m.y, m.z), over.y, []);
      await wait(0.6);
      const from = craft.position.clone(), had = new Set(veh.wrecks);
      if (how === 'midair') craft.take(5000, null, 'rocket', from.clone());
      else if (how === 'dive') for (let i = 0; i < 60 && craft.health > 1; i++) craft.take(100, null, 'rifle', from.clone());
      else { const part = craft.parts.find(q => q.def.id === how); for (let i = 0; i < 60 && !part.broken; i++) { craft.health = 500; craft.take(100, part, 'rifle', from.clone()); } }
      let wreck = null, peak = -1e9, piece = -1e9, landed = null, live = -1e9; const path = [];
      const w0 = performance.now();
      while (performance.now() - w0 < 9000) {
        await frame();
        if (craft.alive) live = Math.max(live, craft.position.y);
        if (!wreck) { wreck = veh.wrecks.find(w => !had.has(w)) ?? null; if (wreck) landed = wreck.root.position.toArray().map(v => +v.toFixed(1)); }
        if (!wreck) continue;
        const y = wreck.root.position.y; peak = Math.max(peak, y);
        for (const f of wreck.flung) piece = Math.max(piece, f.mesh.position.y);
        const t = (performance.now() - w0) / 1000; if (t > path.length * 0.5) path.push(+y.toFixed(1));
      }
      // How far the hull rests over the first solid thing under it: about its belly's height, or it hangs in the air.
      let gap = null;
      if (wreck) {
        const r = wreck.root.position, own = new Set(wreck.colliders.map(c => c.handle));
        const hit = ctx.physics.raycast(new V(r.x, r.y + 0.2, r.z), new V(0, -1, 0), 80, undefined, c => !own.has(c.handle));
        gap = hit ? +(r.y - hit.point.y).toFixed(1) : null;
      }
      rows.push({ gap, case: kinds[n % kinds.length], hitY: +from.y.toFixed(1), live: +live.toFixed(1), landed, peak: +peak.toFixed(1), piece: +piece.toFixed(1), end: wreck ? +wreck.root.position.y.toFixed(1) : null, bad: peak > from.y + 8 || (wreck?.root.position.y ?? 0) > from.y, path: path.join(' ') });
      if (craft.alive) craft.remove();
    }
    return { framed: veh.framed, bounds: [ctx.world.bounds.min, ctx.world.bounds.max], rows };
  }, [Number(process.env.HELI_RUNS ?? 1), (process.env.HELI_CASES ?? 'gun:dive,gun:tail,gun:rotor,gun:midair,door:dive,door:midair,heli:dive,heli:midair').split(',')]);
}

// What Gore 13 costs: MEN men in a block, every one shot in the chest, arm and face on staggered frames, then watched. Times the
// whole frame with the GPU drained, and the pieces of the new system. Run with and without &gore13=0.
export { before } from './gore13.mjs';
export default async function perf(page) {
  const o = { men: +(process.env.MEN ?? 12), arch: process.env.ARCH ?? 'trooper', gap: +(process.env.GAP ?? 6), kill: !!process.env.KILL };
  await page.waitForFunction(() => window.__op2?.game.state === 'playing' && !!window.__lab, null, { timeout: 125000 });
  return page.evaluate(async o => {
    const { ctx, game } = window.__op2, lab = window.__lab, p = ctx.player, r = ctx.render, gl = r.renderer.getContext(), V = p.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const px = new Uint8Array(4);
    const step = () => { const t = performance.now(); tick(1 / 60); frame(true); const cpu = performance.now() - t; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [cpu, performance.now() - t]; };
    r.dynamicResolution.enabled = lab.settings.overlay = lab.settings.progression = false;
    p.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    p.teleport(new V(0, 0.1, 9), 0);
    for (let i = 0; i < 40; i++) step();
    const men = [];
    for (let i = 0; i < o.men; i++) men.push(lab.spawner.place(o.arch, new V((i % 6 - 2.5) * 0.95, 0, 5.4 - Math.floor(i / 6) * 1.3), 'off'));
    for (let i = 0; i < 90; i++) step();
    const parts = {}, watch = (obj, name, label) => { if (!obj?.[name]) return; const f = obj[name].bind(obj), list = parts[label] = []; obj[name] = (...a) => { const t = performance.now(), q = f(...a); list.push(performance.now() - t); return q; }; };
    watch(ctx.gore, 'update', 'gore.update'); watch(ctx.gore.flaps, 'update', 'flaps.update'); watch(ctx.gore.flaps, 'opened', 'flaps.cut');
    for (const e of men) if (e.char.fitSolidNow) { const f = e.char.fitSolidNow.bind(e.char), list = parts.fitStage ??= []; e.char.fitSolidNow = () => { const t = performance.now(), v = f(); list.push(performance.now() - t); return v; }; }
    const rest = [], hit = [], after = [], hurt = (e, k) => {
      e.health = e.maxHealth = o.kill ? 1 : 1e7;
      const c = e.char, b = c.bones[[2, 5, 4][k]], at = new V(0.03, k === 1 ? -0.12 : 0.06, 0).applyMatrix4(b.matrixWorld), eye = new V(at.x, 1.5, 8.5);
      for (let i = 0; i < (k === 2 ? 1 : 8); i++) {
        const d = at.clone().add(new V(Math.cos(i * 2.4) * 0.05, Math.sin(i * 2.4) * 0.05, 0)).sub(eye).normalize(), h = ctx.gore.raycastCharacter(c, eye, d, 12, true);
        if (!h) continue;
        const info = { amount: 26, type: k === 2 ? 'bullet' : 'pellet', point: h.point.clone(), dir: d, force: 40, source: k === 2 ? 'harrow' : 'shotgun', region: h.region, bone: h.bone, surface: h.surface };
        if (h.surface?.part >= 0) info.surface = undefined;
        ctx.gore.wound(c, info, 0.7);
        if (!i && !k) ctx.gore.blowOut(c, info);
      }
    };
    for (let i = 0; i < 60; i++) rest.push(step());
    let n = 0;
    for (let k = 0; k < 3; k++) for (const e of men) { hurt(e, k); for (let i = 0; i < o.gap; i++) { hit.push(step()); n++; } }
    const busy = ctx.gore.flaps?.stats;
    for (let i = 0; i < 180; i++) step();
    for (let i = 0; i < 120; i++) after.push(step());
    const sum = l => { const s = [...l].sort((a, b) => a - b), q = f => +s[Math.min(s.length - 1, Math.floor(s.length * f))].toFixed(2); return s.length ? { n: s.length, median: q(0.5), p95: q(0.95), max: q(1) } : null; };
    const two = l => ({ cpu: sum(l.map(v => v[0])), all: sum(l.map(v => v[1])) });
    let verts = 0;
    for (const e of men) e.char.root.traverse(m => { if (m.name === 'solid-flesh') verts += m.geometry.attributes.position.count; });
    return { rest: two(rest), hit: two(hit), after: two(after), parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, sum(v)])), busy, settled: ctx.gore.flaps?.stats, verts: Math.round(verts / men.length),
      calls: r.renderer.info.render.calls, tris: r.renderer.info.render.triangles, gl: gl.getError() };
  }, o);
}

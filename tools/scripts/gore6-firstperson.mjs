// Animation Studio trigger. Reuse the historical range input and record the
// actual pooled view geometry and world handoffs. Optional GEAR_LOOK=1
// follows the falling drops using ordinary mouse input.
import { appendFileSync } from 'node:fs';
import range from './gore4-firstPerson.mjs';

export default async function firstPerson(page, h) {
  const trace = process.env.GEAR_TRACE;
  if (trace) await page.exposeFunction('pathTrace', r => appendFileSync(trace + '.paths', JSON.stringify(r) + '\n'));
  for (let i = 0; i < 480; ++i) {
    const frame = await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'
      ? window.__op2.ctx.time.frame : -1);
    if (frame >= 120) break;
    await h.sleep(frame < 0 ? 96 : 16 * (120 - frame));
  }
  if (trace) await page.evaluate(() => {
    const { ctx } = window.__op2, fx = ctx.fx;
    const liquid = fx.core.liquid;
    const events = window.__gearEvents = [];
    if (!liquid || !fx.gearDrop) return;
    const flights = liquid.runoff.flights;
    const send = fx.gearDrop.bind(fx), release = flights.release.bind(flights), land = flights.land;
    const seeds = new Set();
    fx.gearDrop = (p, v, radius, seed) => {
      const live = flights.stats.live, checks = liquid.checks;
      const accepted = send(p, v, radius, seed);
      if (accepted) seeds.add(seed);
      events.push({ type: 'release', p: p.toArray(), v: v.toArray(), radius, seed, accepted, live, checks });
      return accepted;
    };
    flights.release = (at, p, v, ink, seed, ...rest) => {
      const ok = release(at, p, v, ink, seed, ...rest);
      if (seeds.has(seed)) events.push({ type: 'world', at, p: p.toArray(), v: v.toArray(), ink, seed, ok });
      return ok;
    };
    flights.land = (now, s, c, ink, ...rest) => {
      land(now, s, c, ink, ...rest);
      if (seeds.delete(s.beadSeed)) events.push({
        type: 'hit', at: s.at, p: s.position.toArray(), normal: s.normal.toArray(), ink, seed: s.beadSeed,
        screen: s.position.clone().project(ctx.render.camera).toArray(),
      });
    };
  });
  const result = await range(page, h);
  if (process.env.GEAR_PROFILE === '1') {
    // Optional CPU-only replay of the same posed geometry, from tools/shot
    // with a real clock. No mutation of the ordinary input capture.
    return page.evaluate(() => {
      const { ctx } = window.__op2, rig = ctx.viewmodel, g = rig.gear;
      if (!g) throw Error('The replay did not produce a return');
      const root = rig.def.model.root, r = rig.armR, l = rig.armL;
      const dir = ctx.player.eye.clone().set(0, 0.31, -1).normalize();
      const deposit = () => {
        g.clear();
        g.prepare(root, r, l);
        g.deposit(root, dir, 0.47, 0.056, undefined, 0);
        g.deposit(r.mesh, dir, 0.29, 0.07, r.bones[3], 0);
        g.deposit(l.mesh, dir, 0.39, 0.06, l.bones[3], 0);
      };
      const sample = (work, size) => {
        for (let i = 0; i < 20; ++i) work();
        const measurements = [];
        for (let i = 0; i < 60; ++i) {
          const start = performance.now();
          for (let j = 0; j < size; ++j) work();
          measurements.push((performance.now() - start) / size);
        }
        measurements.sort((a, b) => a - b);
        return { median: measurements[30], p95: measurements[56], size };
      };
      const contact = sample(deposit, 8);
      let clock = 0;
      const posing = sample(() => g.update(0.095 + (++clock % 7) * 0.01, 0.01, root, true), 200);
      return { contact, posing, triangles: g.film?.mesh.geometry.drawRange.count / 3 || 0, instances: g.mesh.count };
    });
  }
  await page.evaluate(({ skip, look, swap, trace, stacks, steps }) => {
    const { ctx, game } = window.__op2, rig = ctx.viewmodel;
    const frame = game.frame;
    let n = skip;
    const calls = [];
    if (stacks) {
      const random = Math.random;
      Math.random = () => {
        const r = random();
        calls.push([r, new Error().stack.split('\n').slice(2, 5)]);
        return r;
      };
    }
    const record = () => {
      if (!trace) return;
      const gear = rig.gear;
      const pieces = gear?.slots.filter(s => s.frame && Number.isFinite(s.cast)).map(s => {
        const path = s.path;
        return {
          surface: s.hand ? s.owner.name : 'gear', born: s.born, cast: s.cast, sent: s.sent, released: s.release <= rig.bloodClock,
          distance: path?.count ? path.length : s.skid.length(), travel: s.travel,
          lip: path?.lip, turns: path?.count ? path.knots.slice(0, path.count + 1).map(k =>
            [k.distance, ...k.p.toArray(), ...k.n.toArray()]) : [],
          start: s.local.clone().applyMatrix4(s.frame.matrixWorld).project(ctx.render.viewCamera).toArray(),
          end: s.local.clone().add(s.skid).applyMatrix4(s.frame.matrixWorld).project(ctx.render.viewCamera).toArray(),
        };
      });
      window.pathTrace({
        n, time: rig.bloodClock, model: rig.def.id, pieces, events: window.__gearEvents.splice(0),
        film: gear?.film?.mesh.geometry.drawRange.count ?? 0, balance: ctx.fx.core.liquid?.balance(),
        calls: stacks ? calls.splice(0) : undefined,
        gl: ctx.render.renderer.getContext().getError(),
      });
    };
    record();
    game.frame = () => {
      ++n;
      if (look && n >= 23 && n < 44) ctx.input.simulateLook(-1, 26);
      if (swap && (n === 37 || n === 39 || n === 64 || n === 66)) ctx.input.simulate('weaponNext', n === 37 || n === 64);
      frame();
      record();
    };
    for (let i = 0; i < steps; ++i) game.frame();
  }, { skip: Number(process.env.GEAR_SKIP || 0), look: process.env.GEAR_LOOK === '1',
    swap: process.env.GEAR_SWAP === '1', trace: !!trace, stacks: process.env.GEAR_STACKS === '1',
    steps: Number(process.env.GEAR_STEPS || 0) });
  return result;
}

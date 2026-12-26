// The Office's parked cars being shot, blown up, burnt, dropped and crushed, one scene at a time from a fixed camera. Used as
// office-structure.mjs is: a trigger for tools/sheet.mjs, or with OFFICE_AT (ms, comma list) stills through shot.mjs.
//
//   CARS_SCENE=side OFFICE_AT=100,2600 node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1&time=night" \
//     --dpr 2 --w 1440 --h 900 --script tools/scripts/office-cars.mjs --out tools/out/<you>/side.png --wait 0 --timeout 300
//
// Several scenes on one page, with a world.reset() between them: CARS_SCENE="glass:2300/4600,burn:3500/13000" (then no OFFICE_AT).
// CARS_VIEW="x,y,z,x,y,z": the same scene from elsewhere. CARS_SCENE=perf: draws, triangles and frame time before, damaged, and in a chain
// of six with 20 enemies.
import * as steady from './lib/steady.mjs';

const line = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** A point of the van, in its own frame: along it, out from its middle, up. */
const van = (x, z, y) => [-48 + x * Math.cos(0.3) + z * Math.sin(0.3), y, -30 - x * Math.sin(0.3) + z * Math.cos(0.3)];
// `fire`: [ms, from, to, damage]; `blasts`: [ms, x, y, z, source, radius, damage].
export const SCENES = {
  whole: { eye: [47.8, 1.7, 8.6], look: [43.6, 0.7, 4.6] },
  side: { eye: [46.6, 1.6, 8.4], look: [43.2, 0.75, 5], fire: line(30, i => [200 + i * 70, [44.5, 1.5, 11], [41.4 + ((i * 7) % 30) * 0.12, 0.5 + ((i * 5) % 7) * 0.07, 5.4], 22]) },
  glass: { eye: [46.8, 1.7, 8], look: [43.4, 0.9, 5], fire: [...line(9, i => [300 + i * 220, [44, 1.6, 11], [42.4 + (i % 3) * 0.75, 1.16, 5.2], 22]),
    ...line(6, i => [2500 + i * 120, [43.5, 1.2, 11], [i < 3 ? 41.8 : 44.6, 0.32, 5.5], 22]), ...line(2, i => [3400 + i * 200, [49, 1, 4.5], [45.4, 0.68, 4 + i * 1.06], 22])] },
  street: { eye: [12.6, 1.7, 45.4], look: [10.1, 0.8, 50.4], fire: line(34, i => [200 + i * 70, [9, 1.6, 44], [8.2 + ((i * 7) % 34) * 0.11, 0.5 + ((i * 5) % 9) * 0.1, 49.6], 22]) },
  rocket: { eye: [15.6, 2, 44.4], look: [10, 0.9, 50.5], blasts: [[300, 10.4, 0.5, 49.2, 'rocket', 8, 260]] },
  bomb: { eye: [18, 2.4, 42], look: [10, 1.6, 50.5], blasts: [[300, 10.3, 0.1, 48.6, 'bomb', 12, 1200]] },
  burn: { eye: [15, 1.9, 45.4], look: [10, 0.9, 50.5], fire: line(44, i => [200 + i * 60, [14, 1.5, 45], [11.8, 0.75, 49.6], 24]) },
  // The van in the alley: its side, glass, a tyre and the engine, until it burns and goes up. Then a rocket under its sill.
  van: { eye: [-44.4, 1.8, -22.8], look: [-48, 1.2, -30], fire: line(74, i => [250 + i * 65, van(1.4, 7, 1.7), i < 12 ? van(-2 + i * 0.27, 0.99, 0.6 + (i % 4) * 0.33) : i < 18 ? van(0.72, 0.96, 1.62) : i < 22 ? van(1.7, 0.99, 0.3) : i < 40 ? van(-0.4 + (i % 3) * 0.2, 0.95, 1.45) : van(1.9, 0.98, 0.78), i < 40 ? 22 : 28]) },
  'van-rocket': { eye: [-43, 2.1, -22.4], look: [-48, 1.3, -30], blasts: [[300, ...van(-0.3, 1.5, 0.4), 'rocket', 8, 260]] },
  chain: { eye: [49.6, 2, 17], look: [45, 0.9, -2], blasts: [[300, 45.8, 0.5, 6, 'rocket', 8, 300]] },
  // Two bays of the first deck go, with the cars on them, on to the cars below.
  floor: { eye: [55.5, 6.6, 15.5], look: [43.5, 2.4, 1], shed: [44, 4.2, -2, 6, 9] },
  // The same from the ground, where they land.
  under: { eye: [51.5, 2.2, 5.5], look: [43.6, 0.9, -2.2], shed: [44, 4.2, -2, 6, 9] },
};

export const before = page => (process.env.CARS_SCENE === 'perf' ? undefined : steady.install(page, { seed: 1 }));

const still = page => page.evaluate(() => {
  const { ctx } = window.__op2, p = ctx.player;
  p.modifiers.invulnerable = true;
  ctx.waves.update = () => {};
  for (const e of [...ctx.enemies.alive]) ctx.enemies.despawn?.(e);
});

export default async function (page, h0) {
  if (process.env.CARS_SCENE === 'perf') return perf(page, h0);
  const h = steady.helpers(page, h0), out = {};
  await steady.ready(page, { until: "window.__op2?.game?.state === 'playing'", timeout: 240000 });
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await still(page);
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, v = a => p.position.clone().set(...a), { cars } = ctx.world.objects;
    p.teleport(v([-30, 0.1, 44]), 0);
    const { camera } = ctx.render, draw = ctx.render.render.bind(ctx.render);
    let run = 0, eye, look;
    ctx.render.render = () => {
      ctx.viewmodel.root.visible = false;
      if (eye) { camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(look); camera.fov = 62; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); }
      draw();
    };
    window.__cars = () => ({ ...cars.stats, cars: cars.cars.filter(c => c.live).map(c => [c.id, c.stage, Math.round(c.hp), c.pos.toArray().map(n => +n.toFixed(2)), c.panes.join(''), c.panels.map(p => p.state).join(''), +c.crush.toFixed(2), cars.held(c)]) });
    window.__scene = scene => {
      const mine = ++run;
      ctx.world.reset(); ctx.fx.clear(); ctx.render.decals.clear?.();
      eye = v(scene.eye); look = v(scene.look);
      for (const [ms, from, to, damage] of scene.fire ?? []) setTimeout(() => {
        if (mine !== run) return;
        const a = v(from), d = v(to).sub(a).normalize(), hit = ctx.physics.raycast(a, d, 40, 1), car = hit && cars.byCollider.get(hit.collider.handle);
        if (!car) return;
        ctx.fx.impact(hit.point, hit.normal, 'car', 1);
        cars.hitById(car.id, damage, 'smg', a.setY(a.y - 1.4), hit.point);
      }, ms);
      for (const [ms, x, y, z, source, radius, damage] of scene.blasts ?? []) setTimeout(() => { if (mine === run) ctx.combat.explode(v([x, y, z]), { radius, damage, kind: 'rocket', source, team: 'player' }); }, ms);
      if (scene.shed) setTimeout(() => {
        const c = ctx.world.objects.destruction.getCluster('office');
        for (const n of c.nodes.filter(n => n.navWalkable && Math.abs(n.basePos.y - scene.shed[1]) < 0.8 && Math.abs(n.basePos.x - scene.shed[0]) < scene.shed[3] && Math.abs(n.basePos.z - scene.shed[2]) < scene.shed[4])) c.frame.shed(n, null);
      }, 300);
    };
  });
  const list = (process.env.CARS_SCENE ?? 'side').split(',').map(s => s.split(':')), view = (process.env.CARS_VIEW ?? '').split(',').map(Number);
  for (const [name, at] of list) {
    const scene = { ...SCENES[name] };
    if (view.length === 6) Object.assign(scene, { eye: view.slice(0, 3), look: view.slice(3) });
    await page.evaluate(scene => window.__scene(scene), scene);
    let now = 0;
    for (const ms of (at?.split('/') ?? (process.env.OFFICE_AT ?? '').split(',')).filter(Boolean).map(Number)) {
      await h.sleep(ms - now);
      now = ms;
      await h.shot(at ? `${name}-${ms}` : String(ms));
    }
    if (at) out[name] = await page.evaluate(() => window.__cars());
  }
  return out;
}

async function perf(page, h) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 240000 });
  await still(page);
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player;
    ctx.render.setQuality?.(3);
    p.teleport(p.position.clone().set(49.6, 0.1, 15), 0);
    p.yaw = 0.25; p.pitch = -0.1;
  });
  await h.sleep(2500);
  const measure = seconds => page.evaluate(seconds => new Promise(done => {
    const { ctx, game } = window.__op2, gaps = [], work = [], calls = [], tris = [], t0 = performance.now();
    let last = t0;
    const mid = (a, f) => +a.sort((x, y) => x - y)[Math.floor((a.length - 1) * f)].toFixed(2);
    const step = now => {
      gaps.push(now - last); last = now;
      work.push(game.cpuMs);
      calls.push(ctx.render.lastCalls ?? ctx.render.renderer.info.render.calls); tris.push(ctx.render.lastTriangles ?? ctx.render.renderer.info.render.triangles);
      if (now - t0 < seconds * 1000) return requestAnimationFrame(step);
      done({ gap: [mid(gaps, 0.5), mid(gaps, 0.95), mid(gaps, 1)], cpu: [mid(work, 0.5), mid(work, 0.95), mid(work, 1)], draws: [mid(calls, 0.5), mid(calls, 1)], triangles: [mid(tris, 0.5), mid(tris, 1)] });
    };
    requestAnimationFrame(step);
  }), seconds);
  const out = { whole: await measure(4) };
  if (await page.evaluate(() => !window.__op2.ctx.world.objects.cars)) return out;
  // The first hit of all, on its own: is there a hitch?
  out.firstHit = await page.evaluate(() => new Promise(done => {
    const { ctx } = window.__op2, c = ctx.world.objects.cars.cars[10], frames = [];
    let last = performance.now(), n = 0;
    const step = now => {
      frames.push(+(now - last).toFixed(1)); last = now;
      if (n === 5) { const t = performance.now(); ctx.world.objects.cars.hitById(10, 20, 'smg', c.pos.clone().set(44, 0, 12), c.pos.clone().set(43.6, 0.7, 5.42)); frames.push(`hit ${(performance.now() - t).toFixed(1)}`); }
      if (n++ < 14) requestAnimationFrame(step); else done(frames);
    };
    requestAnimationFrame(step);
  }));
  out.oneHit = await measure(3);
  const crowd = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    for (let i = ctx.enemies.alive.length; i < 20; i++) ctx.enemies.spawn('husk', ctx.player.position.clone().set(48 + (i % 5) * 1.3, 0, -10 + Math.floor(i / 5) * 2.2));
    return ctx.enemies.alive.length;
  });
  out.enemies = await crowd();
  await h.sleep(1500);
  out.crowd = await measure(3);
  await page.evaluate(() => { const { cars } = window.__op2.ctx.world.objects; [9, 10, 11, 12, 13, 14].forEach((id, i) => setTimeout(() => { const c = cars.cars[id]; cars.hurt(c, 990, 'smg'); cars.hurt(c, 20, 'smg'); c.clock = 0.3; }, 200 + i * 160)); });
  out.chain = await measure(4);
  out.after = await measure(4);
  out.booms = await page.evaluate(() => window.__op2.ctx.world.objects.cars.stats);
  return out;
}

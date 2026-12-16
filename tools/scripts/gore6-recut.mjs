// Range close-up, controlled surface events on a held pose. Contacts
// stay in character space, independent of the material and camera.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as steady from './lib/steady.mjs';
import { before as setup } from './gore6-island.mjs';

const sheet = !!process.env.OP2_SHEET, bench = !!process.env.BENCH;
export async function before(page) {
  if (!sheet && !bench) await steady.install(page);
  await setup(page);
}

export default async function capture(page, h) {
  const ready = "!!window.__lab && window.__op2?.game.state === 'playing'";
  if (sheet) {
    for (let i = 0; i < 240 && !await page.evaluate(ready); i++) await h.sleep(96);
  } else if (bench) await page.waitForFunction(ready);
  else await steady.ready(page, { until: ready, grace: 18 });
  const { images, ...run } = await page.evaluate(async o => {
    const { Gore6 } = await import('/src/core/gore6.ts');
    const { ctx, game } = window.__op2, lab = window.__lab;
    const V = ctx.player.eye.constructor, r = ctx.render, camera = r.camera;
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.time.frame = 0;
    // Same loadout as the perimeter take, without the starter lamp.
    if (!o.lamp) { ctx.weapons.give('lance'); ctx.weapons.switchTo('lance'); ctx.weapons.refillMagazines(); }
    for (let i = 0; i < 40; i++) step();
    const actor = lab.spawner.place('trooper', new V(0, 0, 5.15), 'off');
    actor.yaw = o.facing;
    for (let i = 0; i < 50; i++) step();
    const c = actor.char, bone = c.bones[o.bone], field = ctx.gore.fabric;
    c.setLod(0, true);
    for (let i = 5; i <= 10; i++) {
      c.bones[i].rotation.set(0, 0, i === 5 ? 0.26 : i === 8 ? -0.26 : 0);
      c.bones[i].updateMatrix();
    }
    for (const p of c.props) if (p.bone === 10) p.object.visible = false;
    c.root.updateMatrixWorld(true);
    c.skeletonDirty = true;
    r.viewScene.visible = false;
    const at = p => bone.localToWorld(p.sub(c.a.bindPositions[o.bone]));
    const turn = p => p.transformDirection(bone.matrixWorld);
    const axis = turn(new V(0, 0, 1)), side = turn(new V(1, 0, 0));
    const base = new V(o.x, o.y, o.z), goal = at(base.clone()).addScaledVector(axis, o.skin - o.z);
    const points = Array.from({ length: o.sides }, (_, i) => {
      const a = (2 * i - 1) * Math.PI / o.sides - Math.PI / 2;
      return new V(Math.cos(a) * (0.091 + 0.011 * Math.sin(a)), 0.074 * Math.sin(a) + 0.008 * Math.cos(2 * a))
        .multiplyScalar(o.scale).applyAxisAngle(new V(0, 0, 1), o.tilt).add(base);
    });
    const times = points.map((_, i) => Math.round(8 + 57 * i / (points.length - 1)));
    const stroke = (point, along, length, radius) => ({ kind: 3, family: 5, bone: o.bone, point,
      dir: axis.clone().negate(), radius, depth: 0.088, ragged: 0.13, along, length });
    const follow = goal.clone().addScaledVector(side, o.miss ? 0.108 : o.offset);
    const impact = o.load || o.miss ?
      { kind: 2, family: 2, bone: o.bone, point: follow, dir: axis.clone().negate(), radius: 0.021, depth: 0.087, ragged: 0.43 } :
      stroke(follow, turn(new V(Math.cos(o.angle), Math.sin(o.angle), 0)), o.length, 0.018);
    const canvas = r.renderer.domElement, samples = [], images = [];
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    const dt = 1 / o.hz, look = goal.clone(), centre = new V();
    const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    let i = 0;
    const draws = window.draws;
    function next() {
      tick(dt);
      const k = times.indexOf(i);
      let hit;
      if (k >= 0) {
        const a = points[k], b = points[(k + 1) % points.length];
        hit = stroke(at(a.clone().lerp(b, 0.5)), turn(b.clone().sub(a)), 0.65 * a.distanceTo(b), o.radius);
      }
      if (o.hot && i === o.when - 2) hit = { kind: 4, bone: o.bone, family: 8, point: goal.clone().addScaledVector(side, 0.051 * o.scale),
        radius: 0.052 * o.scale, depth: 0.043, dir: axis.clone().negate(), ragged: 0.1 };
      if (i === o.when && !o.omit) hit = impact;
      if (hit) c.wound(hit);
      const before = window.draws, start = performance.now();
      if (hit) field.hit(c, hit);
      field.update(dt);
      const cpu = performance.now() - start, spent = window.draws - before;
      const t = (i - o.when) * dt, pan = ease((t + 0.45) / 0.76);
      const yaw = o.yaw + o.turn * pan, fall = ease((t - 0.1) / 0.42);
      const target = centre.setScalar(0);
      for (const p of field.lifted) target.add(p.motion.centre);
      if (field.lifted.length && !o.lock) look.lerpVectors(goal, target.divideScalar(field.lifted.length), ease((t + 0.038) / 0.093));
      const distance = o.dist + 0.12 * (1 - ease((t + 0.48) / 0.46)) + o.pull * fall;
      camera.position.copy(look).addScaledVector(axis, distance * Math.cos(yaw)).addScaledVector(side, Math.sin(yaw) * distance);
      camera.position.y += o.up + 0.23 * fall;
      camera.fov = o.fov;
      camera.lookAt(look);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      r.render();
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
      samples.push({ i, draws: window.draws - draws, spent, cpu, camera: camera.matrixWorld.toArray(),
        hp: actor.health, cells: c.book.cells.length, openings: c.opens.count, calls: r.renderer.info.render.calls,
        parts: field.lifted.map(({ motion: m, surface, support, ink }) => ({
          sectors: m.sectors, held: m.held, centre: m.centre.toArray(), hub: m.p[6].toArray(), rigid: m.rigid,
          volume: m.leastVolumeRatio, speed: Math.max(...m.nodes.map(j => m.velocity[j].length())),
          contact: m.leaf.contact, printed: !!support[0].printed, ink, coverage: surface.cut.coverage,
          hot: m.heat && [...m.heat.arc], dose: m.heat && [...m.heat.dose], vertices: surface.cut.vertices.length, triangles: surface.cut.indices.length / 3,
          radius: m.patch.radius, thickness: m.patch.thickness, n: m.normal.toArray(),
        })) });
      if (!o.sheet && i >= o.first && (o.film || o.views.includes(i)))
        images.push([i, canvas.toDataURL('image/webp', 0.985).split(',')[1]]);
      i++;
    }
    if (o.bench) {
      // Alternate a whole patch and both portions on the same pose.
      // No draw calls or scene queries are inside the timings.
      const { recutContact, divideIsland } = await import('/src/gore/islandRecut.ts');
      while (i < o.when) next();
      const src = field.lifted[0], m = src.motion, { cut, mesh, burn } = src.surface;
      const pose = bone.matrixWorld.clone().multiply(c.mesh.skeleton.boneInverses[o.bone]);
      const batch = 16, frames = 24, groups = [], load = 0.41 + 15 * impact.radius + 3.6 * impact.depth;
      for (let k = 0; k < 36; k++) {
        const row = {};
        for (const divide of k % 2 ? [true, false] : [false, true]) {
          const work = [];
          const add = (body, surface) => work.push([body, new src.surface.constructor(surface, mesh.material, body, src.dry, burn)]);
          const start = performance.now();
          for (let j = 0; j < batch; j++) {
            if (divide) {
              const mask = recutContact(m, impact, load);
              if (!mask) throw Error('Benchmark needs a crossing');
              for (const part of divideIsland(m, cut, mask, impact, load)) add(part.motion, part.cut);
            } else {
              const whole = new m.constructor(m.patch, pose, m.rigid, src.point.clone().applyMatrix4(pose),
                src.sweep.clone().transformDirection(pose));
              for (let j = 66; j < o.when; j++) whole.update(dt, pose);
              whole.strike(impact.point, impact.dir, load);
              add(whole, cut);
            }
          }
          const motion = performance.now();
          if (divide) row.divide = (motion - start) * 1000 / batch;
          for (let f = 0; f < frames; f++) for (const [body, surface] of work) {
            body.update(1 / 60, pose);
            surface.sync(body);
          }
          row[divide ? 'both' : 'whole'] = (performance.now() - motion) * 1000 / (frames * batch);
          for (const [, surface] of work) surface.dispose();
        }
        if (k >= 10) groups.push(row);
      }
      return { images: [], groups, batch, frames, units: 'microseconds per patch' };
    }
    if (o.sheet) { while (i <= o.first) next(); game.frame = next; }
    else while (i < o.n) next();
    return { images, samples, enabled: Gore6.recut, size: [canvas.width, canvas.height], options: o, point: follow.toArray() };
  }, { sheet, bench, lamp: !!process.env.LAMP, film: !!process.env.FILM, lock: !!process.env.LOCK, load: !!process.env.LOAD,
    omit: !!process.env.OMIT, hot: !!process.env.HOT, miss: !!process.env.MISS, n: +(process.env.N ?? 166), first: +(process.env.FIRST ?? (sheet ? 60 : 0)),
    hz: +(process.env.HZ ?? 120), dist: +(process.env.DIST ?? 0.366), fov: +(process.env.FOV ?? 32), pull: +(process.env.PULL ?? 0.4),
    when: +(process.env.WHEN ?? 70), length: +(process.env.LENGTH ?? 0.126), angle: +(process.env.ANGLE ?? 1.12),
    yaw: +(process.env.YAW ?? -0.46), turn: +(process.env.TURN ?? 0.83), facing: +(process.env.FACING ?? 0), up: +(process.env.UP ?? 0.052),
    sides: +(process.env.SIDES ?? 6), tilt: +(process.env.TILT ?? 0.16), radius: +(process.env.RADIUS ?? 0.013),
    x: +(process.env.X ?? 0), y: +(process.env.Y ?? 1.37), z: +(process.env.Z ?? 0.128), offset: +(process.env.OFFSET ?? 0),
    skin: +(process.env.SKIN ?? 0.154), bone: +(process.env.BONE ?? 2), scale: +(process.env.SCALE ?? 1),
    views: (process.env.VIEWS ?? '0,45,64,66,69,70,71,73,77,81,86,92,105,114,126,140,155').split(',').map(Number) });
  if (sheet) return { first: run.samples.at(-1)?.i };
  for (const [i, data] of images) writeFileSync(join(h.outDir, String(i).padStart(3, '0') + '.webp'), Buffer.from(data, 'base64'));
  writeFileSync(join(h.outDir, 'trace.json'), JSON.stringify(run));
  if (bench) return { batches: run.groups.length };
  const { samples, enabled, options: o } = run;
  const first = samples.find(s => s.parts.length), divided = samples.find(s => s.parts.length === 2);
  const parts = samples.flatMap(s => s.parts);
  return { first: first?.i, divided: divided?.i, size: run.size, vertices: first?.parts[0]?.vertices,
    freed: [0, 1].map(k => samples.find(s => s.parts[k]?.held === 0)?.i),
    landed: [0, 1].map(k => samples.find(s => s.parts[k]?.contact)?.i),
    low: Math.min(...parts.map(p => p.volume)), checks: [
      { ok: first?.i === 66, label: 'lift' },
      { ok: !!divided === (enabled && !o.miss && !o.omit && o.length > 0.04) && (!divided || divided.i === o.when), label: 'second contact' },
      { ok: samples.every(s => s.spent === 0 && s.openings === +(s.i >= 66)), label: 'random stream and original opening' },
      { ok: samples.slice(66).every(s => s.parts.reduce((n, p) => n + p.vertices, 0) === first?.parts[0]?.vertices
          && s.parts.reduce((n, p) => n + p.triangles, 0) === first?.parts[0]?.triangles
          && s.parts.reduce((n, p) => n + p.ink, 0) <= first?.parts[0]?.ink + 1e-6), label: 'original triangles and wet budget' },
      { ok: parts.every(p => p.speed < 8.01 && p.volume > 0.1), label: 'cell volume and velocity' },
    ] };
}

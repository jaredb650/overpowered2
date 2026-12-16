// Test Range. The player replay uses the same inputs as the strip comparison.
// Two measured shin sites give a soft fold and the earlier, stiffer panel.
// Only the close-ups prescribe a pose. No points on the fabric are moved.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as range } from './gore5-fracture.mjs';
import replay from './gore6-splinters.mjs';
import * as steady from './lib/steady.mjs';

const sheet = !!process.env.OP2_SHEET, bench = !!process.env.BENCH;
export async function before(page) {
  if (!sheet && !bench) await steady.install(page, { seed: 91 });
  await range(page);
}

export default async function capture(page, h) {
  const ready = "!!window.__lab && window.__op2?.game.state === 'playing'";
  if (sheet) {
    for (let i = 0; i < 240 && !await page.evaluate(ready); i++) await h.sleep(96);
  } else if (bench) await page.waitForFunction(ready);
  else await steady.ready(page, { until: ready, grace: 18 });
  if (process.env.LIVE) {
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const field = ctx.gore.fabric, update = field.update.bind(field);
      window.hems = [];
      field.update = dt => {
        update(dt);
        if (field.count) window.hems.push({ frame: ctx.time.frame, pieces: field.pieces.map(p => ({
          held: p.motion.held, bone: p.frame.bone, rigid: p.motion.rigid,
          left: p.motion.leaves[0].centre.toArray(), right: p.motion.leaves[1].centre.toArray(),
          count: p.contact?.count, ink: p.ink,
        })) });
      };
    });
    const result = await replay(page, h);
    const details = await page.evaluate(() => window.hems);
    writeFileSync(join(h.outDir, 'leaves.json'), JSON.stringify(details));
    return { ...result, clothFrames: details.length };
  }

  const { images, ...run } = await page.evaluate(async opt => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const V = ctx.player.eye.constructor, r = ctx.render, camera = r.camera;
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
    ctx.time.frame = 60;
    ctx.camera.shakeHold = 0;
    let seed = 927, draws = 0;
    Math.random = () => { draws++; return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296; };
    for (let i = 0; i < 34; i++) step();
    ctx.fx.clear();
    seed = 33;
    const enemy = lab.spawner.place('trooper', new V(0, 0, 5.95), 'off');
    enemy.yaw = 0;
    for (let i = 0; i < 24; i++) step();
    const c = enemy.char, field = ctx.gore.fabric, planner = ctx.gore.wounds;
    c.setLod(0, true);
    c.root.updateMatrixWorld(true);
    r.viewScene.visible = false;
    const [point, normal] = opt.stiff
      ? [new V(0.1, 0.1416, 0.05594917), new V(-0.2580973, -0.0476689, 0.9649422)]
      : [new V(0.08321645, 0.11366244, 0.03543612), new V(-0.25014645, -0.16971141, 0.95321812)];
    normal.normalize();
    const joint = c.bones[12], foot = c.bones[13];
    const focus = joint.localToWorld(point.clone().sub(c.a.bindPositions[12]));
    const axis = normal.clone().transformDirection(joint.matrixWorld);
    const surface = { point, normal, part: -1, mask: 8 };
    const hit = radius => {
      planner.family = opt.stiff ? 1 : 2;
      planner.cast = planner.scripted = false;
      planner.travel.copy(axis).negate();
      planner.cut(c, 0, 12, focus, planner.travel, radius, opt.stiff ? 0.05 : 0.06, 0.4, 0, undefined, surface);
    };
    const rest = foot.quaternion.clone(), heel = new V(0, -0.059, -0.068);
    const pivot = heel.clone().applyQuaternion(rest).add(foot.position);
    const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    const samples = [], images = [], canvas = r.renderer.domElement;

    // As in gore6-catch, measure against posed mesh triangles independently
    // of the contact solver. The solid angle gives the sign away from the
    // open shin seam. Include both sides of each rendered clothing leaf.
    const faces = [], vertices = new Map();
    if (opt.check) {
      const source = await (await fetch('/src/gore/stripContact.ts')).text();
      const { Triangle } = await import(source.match(/from "([^"]+\/deps\/three\.js[^"]*)"/)[1]);
      const { index, attributes } = c.mesh.geometry;
      for (let j = 0; j < index.count; j += 3) {
        const ids = [index.getX(j), index.getX(j + 1), index.getX(j + 2)];
        if (!ids.some(id => attributes.skinIndex.getX(id) === 13)) continue;
        for (const id of ids) if (!vertices.has(id)) vertices.set(id, new V());
        faces.push(new Triangle(...ids.map(id => vertices.get(id))));
      }
    }
    const q = new V(), u = new V(), v = new V(), w = new V(), cross = new V();
    const gap = p => {
      let best = Infinity, angle = 0;
      for (const f of faces) {
        f.closestPointToPoint(p, q);
        best = Math.min(best, p.distanceToSquared(q));
        u.subVectors(f.a, p).normalize();
        v.subVectors(f.b, p).normalize();
        w.subVectors(f.c, p).normalize();
        angle += Math.atan2(u.dot(cross.crossVectors(v, w)), 1 + u.dot(v) + v.dot(w) + w.dot(u));
      }
      return (Math.abs(angle) > Math.PI ? -1 : 1) * Math.sqrt(best);
    };
    // Warm, interleaved CPU batches on the same fitted panel and rig.
    // Construction, rendering, impacts and mesh writes stay outside.
    function cost(piece) {
      const pose = joint.matrixWorld.clone().multiply(c.mesh.skeleton.boneInverses[12]);
      const m = piece.motion, cut = piece.surface.cut;
      const batch = 16, frames = 40, dt = 1 / 60;
      const groups = [];
      for (let j = 0; j < 36; j++) {
        const row = {};
        for (const enabled of j % 2 ? [true, false] : [false, true]) {
          const motions = Array.from({ length: batch }, () =>
            new m.constructor(m.frame, pose, cut.offset, m.rigid, m.force, m.bias));
          const contacts = motions.map(() => enabled ? new piece.contact.constructor(ctx, c, 12).fit(cut) : undefined);
          let ms = 0;
          for (let k = 0; k < frames; k++) {
            if (k === 19) for (const motion of motions) motion.strike(focus, planner.travel, 0.851);
            const a = performance.now();
            for (let i = 0; i < batch; i++) motions[i].update(dt, pose, undefined, contacts[i]);
            ms += performance.now() - a;
          }
          row[enabled ? 'on' : 'off'] = ms * 1000 / (batch * frames);
        }
        if (j >= 10) groups.push(row);
      }
      return { images, groups, dt, frames, batch, unit: 'microseconds per awake panel update' };
    }

    const dt = 1 / 120;
    let i = 0;
    draws = 0;
    function next() {
      tick(dt);
      if (i === 10) {
        if (opt.stiff) for (let k = 0; k < 5; k++) hit(0.0125);
        else hit(0.032);
      }
      if (opt.stiff && i === 21) hit(0.0125);
      if (i === 49) hit(opt.stiff ? 0.0125 : 0.015);
      const t = (i - 49) * dt;
      const bend = opt.lift * smooth((t - 0.025) / 0.16) * (1 - smooth((t - 0.24) / 0.24));
      if (opt.lift) {
        foot.quaternion.copy(rest);
        foot.rotateX(-bend);
        foot.position.copy(pivot).sub(heel.clone().applyQuaternion(foot.quaternion));
        foot.updateMatrix();
        c.root.updateMatrixWorld(true);
      }
      const prior = draws;
      field.update(dt);
      const used = draws - prior;
      const piece = field.pieces[0], m = piece?.motion;
      const pan = smooth((t + 0.023) / 0.26);
      const angle = opt.yaw + pan * opt.turn;
      const look = focus.clone().lerp(new V(opt.x, opt.y, opt.z), pan);
      camera.position.copy(look).add(new V(0.34 * Math.sin(angle), opt.rise + 0.07 * pan, 0.34 * Math.cos(angle)));
      camera.fov = opt.fov;
      camera.lookAt(look);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      c.skeletonDirty = true;
      r.render();
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
      if (opt.check && m) for (const [index, v] of vertices) c.mesh.getVertexPosition(index, v).applyMatrix4(c.mesh.matrixWorld);
      const local = opt.check && foot.matrixWorld.clone().invert();
      const leaves = m?.leaves.map((leaf, b) => {
        const cloth = piece.surface, points = m.p.slice(10 * b, 10 * b + 10);
        const position = cloth.mesh.geometry.attributes.position;
        let nearest = Infinity, checked = 0;
        if (opt.check && !(m.held & (1 << b))) {
          const src = cloth.cut.vertices, p = new V();
          for (let j = 0; j < 2 * src.length; j++) {
            if ((src[j % src.length].first >= 10) !== !!b) continue;
            p.fromBufferAttribute(position, j);
            if (q.copy(p).applyMatrix4(local).z < 0.082) continue;
            nearest = Math.min(nearest, gap(p));
            checked++;
          }
        }
        return { centre: leaf.centre.toArray(), points: points.map(p => p.toArray()), contact: leaf.contact,
          printed: !!piece.support[b].printed, gap: checked ? nearest : undefined, checked };
      });
      samples.push({ i, draws, used, foot: foot.matrixWorld.toArray(), camera: camera.matrixWorld.toArray(),
        hp: enemy.health, hits: c.book.cells[0]?.hits, held: m?.held, rigid: m?.rigid, ink: piece?.ink, leaves,
        count: piece?.contact?.count, speed: m && Math.max(...m.velocity.map(v => v.length())) });
      if (!opt.sheet && i >= opt.first && (opt.film || opt.views.includes(i))) {
        images.push([String(i).padStart(3, '0') + '.webp', canvas.toDataURL('image/webp', 0.98).split(',')[1]]);
      }
      i++;
    }
    if (opt.bench) {
      while (i <= 12) next();
      return cost(field.pieces[0]);
    }
    if (opt.sheet) { while (i <= opt.first) next(); game.frame = next; }
    else while (i < opt.n) next();
    return { samples, images, triangles: faces.length, hz: 120, lift: opt.lift, size: [canvas.width, canvas.height] };
  }, { n: +(process.env.N ?? 114), sheet, bench, film: !!process.env.FILM, stiff: !!process.env.STIFF,
    first: +(process.env.FIRST ?? (sheet ? 43 : 0)), lift: +(process.env.LIFT ?? 0), check: !!process.env.CHECK,
    yaw: +(process.env.YAW ?? 0.15), turn: +(process.env.TURN ?? 0.19), fov: +(process.env.FOV ?? 24),
    x: +(process.env.X ?? 0.177), y: +(process.env.Y ?? 0.046), z: +(process.env.Z ?? 6.122),
    rise: +(process.env.RISE ?? 0.092),
    views: (process.env.VIEWS ?? '9,11,14,20,28,39,48,50,53,55,57,59,61,63,65,68,71,74,77,82,92,103').split(',').map(Number) });
  if (sheet) return { first: run.samples.at(-1)?.i };
  for (const [name, data] of images) writeFileSync(join(h.outDir, name), Buffer.from(data, 'base64'));
  writeFileSync(join(h.outDir, 'trace.json'), JSON.stringify(run));
  if (bench) return { groups: run.groups.length };
  return { size: run.size, triangles: run.triangles, draws: Math.max(...run.samples.map(s => s.used)),
    first: run.samples.find(s => s.leaves)?.i, release: run.samples.find(s => s.held < 3)?.i,
    landings: [0, 1].map(k => run.samples.find(s => s.leaves?.[k].contact)?.i),
    minGap: Math.min(...run.samples.flatMap(s => s.leaves?.map(l => l.gap ?? Infinity) ?? [])) };
}

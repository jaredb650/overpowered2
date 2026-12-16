// Fixed Range close-up of the same two strips as gore6-splinters. LIFT
// turns the posed boot about its heel, leaving both free pieces alone.
// LIVE uses the original moving input replay. Animation Studio runs the
// close-up one sample per sheet tick without installing a second clock.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as range } from './gore5-fracture.mjs';
import replay from './gore6-splinters.mjs';
import * as steady from './lib/steady.mjs';

const sheet = !!process.env.OP2_SHEET;
export async function before(page) {
  if (!sheet) await steady.install(page, { seed: 91 });
  await range(page);
}

export default async function capture(page, h) {
  if (process.env.LIVE && !sheet) {
    process.env.FIX_CLOCK = '1';
    return replay(page, h);
  }
  if (!sheet) await steady.ready(page, { until: "!!window.__lab && window.__op2?.game.state === 'playing'", grace: 18 });
  else for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game.state === 'playing')) break;
    await h.sleep(96);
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
    const point = new V(0.1, 0.1416, 0.05594917), normal = new V(-0.2580973, -0.0476689, 0.9649422).normalize();
    const joint = c.bones[12], foot = c.bones[13];
    const focus = joint.localToWorld(point.clone().sub(c.a.bindPositions[12]));
    const axis = normal.clone().transformDirection(joint.matrixWorld);
    const surface = { point, normal, part: -1, mask: 8 };
    const hit = () => {
      planner.family = 1;
      planner.cast = planner.scripted = false;
      planner.travel.copy(axis).negate();
      planner.cut(c, 0, 12, focus, planner.travel, 0.0125, 0.05, 0.4, 0, undefined, surface);
    };
    const rest = foot.quaternion.clone(), heel = new V(0, -0.059, -0.068);
    const pivot = heel.clone().applyQuaternion(rest).add(foot.position);
    const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    const samples = [], contacts = [], images = [], canvas = r.renderer.domElement;
    // Optional CPU check against the actual posed, foot-owned triangles.
    // The material's per-pixel cutouts and displacements are excluded.
    const faces = [], vertices = new Map();
    if (opt.check) {
      const source = await (await fetch('/src/gore/stripContact.ts')).text();
      const { Triangle } = await import(source.match(/from "([^"]+\/deps\/three\.js[^"]*)"/)[1]);
      const { index, attributes } = c.mesh.geometry;
      const vertex = id => {
        if (!vertices.has(id)) vertices.set(id, new V());
        return vertices.get(id);
      };
      for (let j = 0; j < index.count; j += 3) {
        const ids = [index.getX(j), index.getX(j + 1), index.getX(j + 2)];
        if (ids.some(id => attributes.skinIndex.getX(id) === 13)) faces.push(new Triangle(...ids.map(vertex)));
      }
    }
    // A nearest face's normal is ambiguous when the closest point
    // lies on the toe seam. Sum the solid angle over the whole foot.
    const q = new V(), u = new V(), v = new V(), w = new V(), cross = new V();
    const gap = p => {
      let best = Infinity, halfAngle = 0;
      for (const f of faces) {
        f.closestPointToPoint(p, q);
        best = Math.min(best, p.distanceToSquared(q));
        u.subVectors(f.a, p).normalize();
        v.subVectors(f.b, p).normalize();
        w.subVectors(f.c, p).normalize();
        halfAngle += Math.atan2(u.dot(cross.crossVectors(v, w)), 1 + u.dot(v) + v.dot(w) + w.dot(u));
      }
      return (Math.abs(halfAngle) > Math.PI ? -1 : 1) * Math.sqrt(best);
    };
    const save = (i, prefix = '') => images.push([prefix + String(i).padStart(3, '0') + '.webp',
      canvas.toDataURL('image/webp', 0.98).split(',')[1]]);
    let i = 0;
    draws = 0;
    function next() {
      tick(1 / opt.hz);
      if (!i) for (let k = 0; k < 5; k++) hit();
      if (i === 11 || i === 39) hit();
      if (i === 39) for (const [index, { contact }] of field.chips.entries()) {
        if (!contact) continue;
        const impulse = contact.impulse.bind(contact);
        contact.impulse = (m, inertia, hard) => {
          const before = m.velocity.toArray();
          impulse(m, inertia, hard);
          contacts.push({ i, index, hard, before, after: m.velocity.toArray(), arm: contact.lever.toArray(),
            normal: contact.normal.toArray(), motion: contact.motion.toArray() });
        };
      }
      const t = (i - 39) / opt.hz;
      const bend = opt.lift * smooth((t - 0.04) / 0.14) * (1 - smooth((t - 0.24) / 0.24));
      if (opt.lift) {
        foot.quaternion.copy(rest);
        foot.rotateX(-bend);
        foot.position.copy(pivot).sub(heel.clone().applyQuaternion(foot.quaternion));
        foot.updateMatrix();
        c.root.updateMatrixWorld(true);
      }
      if (i === opt.shock) field.blast(focus.clone().add(new V(0.15, -0.16, 0)), 0.92, 17);
      const prior = draws;
      if (i !== 39) field.update(1 / opt.hz);
      const used = draws - prior;
      // Both sides of the comparison get the same camera path.
      const change = smooth((t + 0.025) / 0.28), angle = opt.yaw + change * opt.turn;
      const pan = opt.lift ? smooth((t - 0.074) / 0.28) : change;
      const look = focus.clone().lerp(new V(opt.x, opt.y, opt.z), pan);
      camera.position.copy(look).add(new V(0.36 * Math.sin(angle), opt.rise + 0.07 * change, 0.36 * Math.cos(angle)));
      camera.fov = opt.fov;
      camera.lookAt(look);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      c.skeletonDirty = true;
      r.render();
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
      if (opt.check && field.chips.length) for (const [index, v] of vertices) {
        c.mesh.getVertexPosition(index, v).applyMatrix4(c.mesh.matrixWorld);
      }
      const local = opt.check && foot.matrixWorld.clone().invert();
      const strips = field.chips.map(({ motion: m, ink, support, contact }) => {
        const corners = m.corners.map(v => v.clone().applyQuaternion(m.mesh.quaternion).add(m.centre));
        // Only the front of the foot is a closed surface. The back of
        // this triangle subset opens into the shin and its cutout.
        const toe = opt.check ? corners.filter(v => q.copy(v).applyMatrix4(local).z > 0.082) : [];
        return { centre: m.centre.toArray(), velocity: m.velocity.toArray(), spin: m.spin.toArray(),
          pose: m.mesh.quaternion.toArray(), gap: toe.length ? Math.min(...toe.map(gap)) : undefined,
          ink, printed: !!support[0].printed, landing: !!m.leaf.contact, count: contact?.count };
      });
      samples.push({ i, draws, used, foot: foot.matrixWorld.toArray(), camera: camera.matrixWorld.toArray(),
        hits: c.book.cells[0]?.hits, hp: enemy.health, strips });
      if (!opt.sheet && i >= opt.first && (opt.film || opt.views.includes(i))) {
        save(i);
        if (opt.gap && strips.length) {
          for (const p of field.chips) p.motion.mesh.visible = false;
          r.render();
          save(i, 'gap-');
          for (const p of field.chips) p.motion.mesh.visible = true;
        }
      }
      i++;
    }
    if (opt.sheet) { while (i <= opt.first) next(); game.frame = next; }
    else while (i < opt.n) next();
    return { samples, contacts, images, triangles: faces.length, hz: opt.hz, lift: opt.lift, size: [canvas.width, canvas.height] };
  }, { n: +(process.env.N ?? 129), hz: +(process.env.HZ ?? 120), sheet, film: !!process.env.FILM,
    first: +(process.env.FIRST ?? (sheet ? 33 : 0)), lift: +(process.env.LIFT ?? 0), shock: +(process.env.SHOCK ?? -1),
    yaw: +(process.env.YAW ?? -0.16), turn: +(process.env.TURN ?? -0.25), fov: +(process.env.FOV ?? 31),
    x: +(process.env.X ?? 0.104), y: +(process.env.Y ?? 0.029), z: +(process.env.Z ?? 6.16),
    rise: +(process.env.RISE ?? 0.082), gap: !!process.env.GAP, check: !!process.env.CHECK,
    views: (process.env.VIEWS ?? '24,38,41,44,46,48,50,52,54,57,60,63,65,70,76,86,98,114').split(',').map(Number) });
  if (sheet) return { first: run.samples.at(-1)?.i };
  for (const [name, data] of images) writeFileSync(join(h.outDir, name), Buffer.from(data, 'base64'));
  writeFileSync(join(h.outDir, 'trace.json'), JSON.stringify(run));
  return { size: run.size, triangles: run.triangles, first: run.contacts[0], contacts: run.contacts.length,
    maxDraws: Math.max(...run.samples.map(s => s.used)),
    landings: [0, 1].map(k => run.samples.find(s => s.strips[k]?.landing)?.i) };
}

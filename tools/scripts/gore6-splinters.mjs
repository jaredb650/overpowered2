// Test Range, held pose. Use the shipped planner to revisit the measured
// sites in gore5-fracture. The shot can follow a freed piece to the floor.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as range } from './gore5-fracture.mjs';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  if (process.env.FIX_CLOCK) await steady.install(page, { seed: 91 });
  await range(page);
}

export default async function snap(page, { outDir }) {
  const ready = () => !!window.__lab && window.__op2?.game.state === 'playing';
  if (process.env.FIX_CLOCK) await steady.ready(page, { until: '(' + ready.toString() + ')()', grace: 18 });
  else await page.waitForFunction(ready, null, { timeout: 90000 });
  await page.exposeFunction('stripImage', (name, data) => writeFileSync(join(outDir, name), Buffer.from(data, 'base64')));
  const report = await page.evaluate(async opt => {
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
    let warm = 927;
    Math.random = () => (warm = Math.imul(warm, 1664525) + 1013904223 >>> 0) / 4294967296;
    if (opt.live) {
      ctx.weapons.give('smg');
      ctx.weapons.switchTo('smg');
      ctx.weapons.refillMagazines();
    }
    for (let i = 0; i < (opt.live ? 54 : 34); i++) step();
    ctx.fx.clear();
    warm = 33;
    const enemy = lab.spawner.place('trooper', new V(0, 0, 5.95), 'off');
    enemy.yaw = 0;
    for (let i = 0; i < 24; i++) step();
    const c = enemy.char, field = ctx.gore.fabric, planner = ctx.gore.wounds;
    c.setLod(0, true);
    if (opt.site === 'rib' && !opt.live) {
      for (let i = 5; i <= 10; i++) {
        c.bones[i].rotation.set(0, 0, i === 5 ? 0.26 : i === 8 ? -0.26 : 0);
        c.bones[i].updateMatrix();
      }
      for (const p of c.props) if (p.bone === 10) p.object.visible = false;
    }
    c.root.updateMatrixWorld(true);
    r.viewScene.visible = opt.live;
    const [bone, mask, point, normal] = {
      rib: [2, 1, new V(-0.072, 1.2756, 0.13985953), new V(-0.156491, -0.197903, 0.967649)],
      shin: [12, 8, new V(0.1, 0.1416, 0.05594917), new V(-0.2580973, -0.0476689, 0.9649422)],
      leg: [11, 8, new V(0.088, 0.5912, 0.07879042), new V(-0.1218499, -0.2088948, 0.9703172)],
    }[opt.site];
    const joint = c.bones[bone];
    normal.normalize();
    const focus = joint.localToWorld(point.clone().sub(c.a.bindPositions[bone]));
    const axis = normal.clone().transformDirection(joint.matrixWorld);
    const side = new V().crossVectors(new V(0, 1, 0), axis).normalize();
    const look = focus.clone();
    const surface = { point, normal, part: -1, mask };
    const land = [];
    const captures = [];
    const samples = [];
    const canvas = r.renderer.domElement;
    const hit = () => {
      planner.family = 1;
      planner.cast = planner.scripted = false;
      planner.travel.copy(axis).negate();
      planner.cut(c, 0, bone, focus, planner.travel, 0.0125, 0.05, 0.4, 0, undefined, surface);
    };
    const dt = 1 / opt.speed;
    let draws = 0;
    const source = Math.random;
    const rolls = [];
    Math.random = () => {
      if (opt.audit) rolls.push(new Error().stack.split('\n').slice(2, 6).map(s => s.replace(/http:.*?\/src\//, '').replace(/\?t=\d+/g, '')).join(' '));
      draws++;
      return source();
    };
    // Finish the synchronous replay before letting background loading
    // callbacks run between recorded inputs.
    const files = [];
    const save = (index, prefix = '') => files.push([prefix + String(index).padStart(3, '0') + '.webp',
      canvas.toDataURL('image/webp', 0.98).split(',')[1]]);
    const flush = async () => {
      Math.random = source;
      for (const pair of files) await window.stripImage(...pair);
    };
    if (opt.live) {
      // The optional wear is confined to the starting state. Leave the
      // shot, control, movement, damage and follow-through to game.frame.
      for (let i = 0; i < opt.wear; i++) {
        c.wound({ kind: 0, bone, point: focus, dir: planner.travel.copy(axis).negate(), radius: 0.0125,
          depth: 0.05, ragged: 0.4, surface });
      }
      const hits = [];
      const handoffs = [];
      const admit = field.hit.bind(field);
      field.hit = (who, h, before) => {
        const n = field.splinterCount;
        admit(who, h, before);
        handoffs.push({ frame: ctx.time.frame, family: h.family, actor: who === c, bone: h.bone, kind: h.kind,
          detail: field.detail(), point: h.surface?.point.toArray(), starts: field.splinterCount - n,
          pre: before?.strips.map(s => [s.cell.bone, s.hits, s.cell.hits, s.cell.visible, s.cell.fracture, s.threshold]) });
      };
      ctx.events.on('enemy:hit', ({ enemy: who, damage }) => {
        if (who === enemy) hits.push({ frame: ctx.time.frame, point: damage.point.toArray(), bone: damage.bone,
          site: damage.surface?.point.toArray(), region: damage.region, amount: damage.amount });
      });
      for (let i = 0; i < opt.frames; i++) {
        if (i <= 6 || i < opt.hold + 6) {
          const p = joint.localToWorld(point.clone().sub(c.a.bindPositions[bone])).sub(ctx.player.eye);
          ctx.player.yaw = Math.atan2(-p.x, -p.z);
          ctx.player.pitch = Math.atan2(p.y, Math.hypot(p.x, p.z));
        }
        if (i === 6 || i === opt.hold + 6) ctx.input.simulate('fire', i === 6);
        step();
        const piece = field.chips[0], m = piece?.motion, cell = c.book.cells[0];
        let bridges = 0, sections = 0;
        const attr = c.inside?.getObjectByName('torn-surface')?.geometry.attributes;
        if (attr) for (let k = 0; k < attr.aTint.count; k++) {
          if (attr.aTint.getW(k) !== 106) continue;
          sections++;
          if (attr.aFibre.getX(k) === Math.fround(0.72)) bridges++;
        }
        samples.push({ i, hp: enemy.health, draws, yaw: ctx.player.yaw, pitch: ctx.player.pitch,
          frame: ctx.time.frame, bridges, sections, radius: cell?.radius, depth: cell?.depth,
          tear: cell?.tear, visible: cell?.visible, dressed: c.inside?.visible, index: c.lod,
          pos: ctx.player.eye.toArray(), calls: r.renderer.info.render.calls, hits: cell?.hits,
          fraction: cell?.fracture, total: field.splinterCount, sites: c.book.cells.length,
          ink: piece?.ink, at: m?.centre.toArray(), mark: piece?.support[0].printed });
        if (m?.leaf.contact) land.push(i);
        if (opt.all || opt.views.includes(i)) save(i);
        if (r.renderer.getContext().getError()) throw Error('Live WebGL error');
      }
      await flush();
      return { land, hits, handoffs, focus: focus.toArray(), samples, rolls };
    }
    for (let i = 0; i < opt.frames; i++) {
      tick(dt);
      if (i === 0) for (let j = 0; j < 5; j++) hit();
      if (i === 11 || i === 39) hit();
      if (i === opt.shock) field.blast(focus.clone().add(new V(0.15, -0.16, 0)), 0.92, 17);
      const before = draws, then = performance.now();
      if (i !== 39) field.update(dt);
      const elapsed = performance.now() - then;
      const delta = draws - before;
      const piece = field.chips[0], m = piece?.motion;
      const s = Math.min(1, Math.max(0, (i - 39) / (opt.speed * 0.25)));
      if (opt.track && m) {
        const mid = m.centre.clone();
        if (field.chips[1]) mid.lerp(field.chips[1].motion.centre, 0.5);
        look.lerp(mid, Math.min(1, 0.28 + 3 * s));
      }
      const angle = opt.yaw + opt.turn * s;
      camera.position.copy(look).addScaledVector(axis, 0.36 * Math.cos(angle)).addScaledVector(side, 0.36 * Math.sin(angle));
      camera.position.y += 0.027 + Math.max(0, s - 0.38) * 0.18;
      camera.position.y = Math.max(0.11, camera.position.y);
      camera.fov = opt.fov;
      camera.lookAt(look);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      c.skeletonDirty = true;
      r.render();
      const gl = r.renderer.getContext().getError();
      if (gl) throw Error('WebGL error ' + gl);
      const cell = c.book.cells.find(s => s.bone === bone);
      const projected = m?.centre.clone().project(camera);
      if (m?.leaf.contact) land.push(i);
      samples.push({ i, elapsed, draws, delta, calls: r.renderer.info.render.calls,
        hits: cell?.hits, fraction: cell?.fracture, total: field.splinterCount, other: field.count,
        fragments: field.chips.map(p => ({ centre: p.motion.centre.toArray(), credit: p.ink, stamped: p.support[0].printed === true })),
        centre: m?.centre.toArray(), speed: m?.velocity.length(), rest: m?.rest, spin: m?.spin.length(),
        length: m?.length, width: m?.width, radius: m?.radius, support: !!piece?.plane,
        mark: piece?.support[0].printed, minY: m && Math.min(...m.corners.map(v => v.clone().applyQuaternion(m.mesh.quaternion).y + m.centre.y)),
        x: projected?.x, y: projected?.y, ink: piece?.ink });
      if (opt.all || opt.views.includes(i)) {
        save(i);
        if (opt.isolate && m) {
          m.mesh.visible = false;
          r.render();
          save(i, 'gap-');
          m.mesh.visible = true;
        }
        captures.push(i);
      }
    }
    await flush();
    return { land, focus: focus.toArray(), captures, samples, rolls };
  }, { site: process.env.SITE || 'leg', frames: +(process.env.N || 162), speed: +(process.env.SPEED || 180),
    live: !!process.env.LIVE, audit: !!process.env.AUDIT, hold: +(process.env.HOLD ?? 1), wear: +(process.env.WEAR ?? 6),
    views: (process.env.VIEWS || '2,21,38,39,43,46,49,58,78,94,110,124,146,160').split(',').map(Number),
    track: process.env.TRACK !== '0', all: !!process.env.FILM, isolate: !!process.env.GAP,
    yaw: +(process.env.YAW || 0), turn: +(process.env.TURN || 0.69), fov: +(process.env.FOV || 26), shock: +(process.env.SHOCK || -1) });
  writeFileSync(join(outDir, 'trace.json'), JSON.stringify(report));
  return { land: report.land, hits: report.hits, focus: report.focus, first: report.samples.find(s => s.total), last: report.samples.at(-1) };
}

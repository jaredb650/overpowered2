// Real Range inputs from the loose-plate replay. VIEW=close follows the same
// events. VIEW=bench holds the live model still and revisits a marked cell
// with the game's corpse-plate adapter, without sparks or camera impulse.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import replay, { before as seedReplay } from './gore4-emergent.mjs';
import * as steady from './lib/steady.mjs';

const fixed = process.env.AUDIT === '1' && !process.env.OP2_SHEET;
export async function before(page) {
  if (fixed) await steady.install(page, { seed: 122 });
  await seedReplay(page);
}

export default async function capture(page, helpers) {
  if (fixed) {
    await steady.ready(page, { until: '!!window.__lab && window.__op2?.game.state === "playing" && window.__op2.ctx.audio.loaded', grace: 10 });
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = 1;
      ctx.time.frame = 60;
      ctx.camera.shakeHold = 0;
    });
  } else if (process.env.AUDIT) await page.waitForFunction(() => window.__op2?.ctx.audio.loaded, undefined, { timeout: 75000 });
  await replay(page, helpers);
  const options = {
    view: process.env.VIEW ?? 'fp', n: Number(process.env.N ?? 0),
    first: Number(process.env.FIRST ?? 0), hz: Number(process.env.HZ ?? 60),
    audit: !!process.env.AUDIT, distance: Number(process.env.DISTANCE ?? 0),
    x: Number(process.env.X ?? 0.056), y: Number(process.env.Y ?? 0.097),
    z: Number(process.env.Z ?? 0.096), yaw: Number(process.env.YAW ?? -0.52),
    fov: Number(process.env.FOV ?? 32), profile: !!process.env.PROFILE,
  };
  const start = await page.evaluate(opt => {
    const { ctx, game } = window.__op2, { render: r, enemies: e } = ctx;
    const camera = r.camera, canvas = r.renderer.domElement, V = camera.position.constructor;
    game.frame = () => {};
    const actor = e.alive[0], plate = actor.plates[0], mesh = plate.mesh;
    const fixture = ctx.gore.charPlates.get(actor.char)[0];
    const log = window.tetherLog, field = e.debris.finish;
    log.opts = opt;
    log.query = location.search;
    log.initial = { size: [canvas.width, canvas.height], programs: r.renderer.info.programs.length,
      geometry: r.renderer.info.memory.geometries, quality: r.qualityLevel, enabled: !!field };
    log.samples = [];
    log.local = [];
    ctx.events.on('enemy:hit', ({ enemy, damage: d }) => {
      if (enemy === actor && d.surface) log.local.push([i, d.surface.point.toArray(), d.surface.normal.toArray()]);
    });
    if (opt.distance) {
      ctx.player.teleport(new V(0, 0.1, 4.75 + opt.distance), 0);
      ctx.player.pitch = Math.atan2(-0.08, opt.distance);
    }
    if (opt.view === 'bench') {
      // Rest pose takes the forearms out of the path of the close camera.
      for (let bone = 5; bone <= 10; bone++) {
        actor.char.bones[bone].rotation.set(0, 0, 0);
        actor.char.bones[bone].updateMatrix();
      }
      actor.char.skeletonDirty = true;
      actor.char.root.updateMatrixWorld(true);
    }
    const at = new V(opt.x, opt.y, opt.z), normal = new V(0, 0, 1);
    const hit = () => {
      const point = mesh.localToWorld(at.clone());
      const dir = normal.clone().transformDirection(mesh.matrixWorld).negate();
      const response = fixture.hit({ type: 'bullet', amount: 25, force: 12, source: 'smg', point, dir }, at, normal);
      log.hits.push({ n: i, through: response.through, broken: response.broken, point: point.toArray(), hp: plate.hp });
    };
    let i = log.frames.length;
    const source = mesh.localToWorld(at.clone().add(new V(0.006, -0.046, 0)));
    // The held input replay installs its seeded Math.random as the first
    // operation of each frame. Count calls to that stream only, including
    // Three's UUIDs. Private temporary replacements keep their own streams.
    if (opt.audit) log.draws = [];
    const watch = () => {
      const property = Object.getOwnPropertyDescriptor(Math, 'random');
      let draw = property.value;
      const counted = () => {
        const value = draw();
        log.draws.push([i, value, new Error().stack.split('\n').slice(2, 6).join(' ')
          .replaceAll(/http:\/\/127.0.0.1:\d+\/|\?t=\d+/g, '')]);
        return value;
      };
      if (opt.view === 'bench') Math.random = counted;
      else Object.defineProperty(Math, 'random', { configurable: true, set(fn) {
        draw = fn;
        Object.defineProperty(Math, 'random', { ...property, value: counted });
      } });
      return () => Object.defineProperty(Math, 'random', { ...property, value: draw });
    };
    const step = () => {
      if (opt.view !== 'bench') return window.nextTetherFrame();
      if (i === 12 || i === 42) hit();
      e.debris.update(1 / opt.hz);
      actor.char.root.updateMatrixWorld(true);
    };
    if (opt.view !== 'fp') {
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
    const jpg = () => canvas.toDataURL('image/jpeg', 0.975).split(',')[1];
    window.finishFrame = save => {
      const endAudit = opt.audit && watch();
      step();
      const pos = camera.position.clone(), q = camera.quaternion.clone(), fov = camera.fov;
      const calls = r.drawCalls(), triangles = r.triangles(), programs = r.renderer.info.programs.length;
      if (opt.view !== 'fp') {
        const bench = opt.view === 'bench';
        const t = Math.max(0, Math.min(1, (i - 12) / 57)), turn = t * t * (3 - 2 * t);
        const angle = opt.yaw + (bench ? 0.5 : 0.1) * turn;
        const focus = bench ? source.clone() : new V(0, 1.555, 5.11);
        const distance = bench ? 0.47 : 0.96;
        camera.position.copy(focus).add(new V(Math.sin(angle) * distance, bench ? 0.035 : 0.092, Math.cos(angle) * distance));
        camera.lookAt(focus);
        camera.fov = opt.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        r.viewScene.visible = false;
        r.render();
      }
      if (endAudit) endAudit();
      const pieces = (field?.slots ?? []).map(s => ({
        panel: actor.plates.findIndex(p => p.mesh === s.bed.parent), face: s.quad, load: s.load, age: s.age,
        shade: s.tint.getHexString(), pivot: s.pivot.toArray(), origin: s.origin.toArray(),
        center: s.cap.getWorldPosition(new V()).toArray(), screen: s.cap.getWorldPosition(new V()).project(camera).toArray(),
        state: !s.cap.parent ? 'spent' : s.loose ? 'free' : 'lift', angle: s.cap.rotation.toArray().slice(0, 3),
      }));
      log.samples.push({ i, hp: plate.hp, pose: mesh.matrixWorld.toArray(), health: actor.health, calls, triangles,
        programs, geometry: r.renderer.info.memory.geometries, viewCalls: r.drawCalls(), viewTriangles: r.triangles(), pieces });
      if (r.renderer.getContext().getError()) throw Error('WebGL error at ' + i);
      const image = save ? jpg() : null;
      if (opt.view !== 'fp') {
        camera.position.copy(pos);
        camera.quaternion.copy(q);
        camera.fov = fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        r.viewScene.visible = true;
      }
      i++;
      return image;
    };
    if (opt.profile && field && opt.view === 'bench') window.profileFinish = () => {
      // Time only the cosmetic work on an already deformed plate, after
      // capture. All eight borrowers read the same private geometry.
      const panels = Array.from({ length: 8 }, () => mesh.clone(false));
      const fit = panel => field.strike(panel, at, normal, mesh.geometry.attributes.color.array, mesh.material);
      const measure = (before, fn, n) => {
        const values = [];
        for (let k = -12; k < 48; k++) {
          before();
          const start = performance.now();
          for (let j = 0; j < n; j++) fn();
          const ms = (performance.now() - start) / n;
          if (k >= 0) values.push(ms);
        }
        values.sort((a, b) => a-b);
        return { median: values[24], p95: values[45], n, values };
      };
      field.clear();
      for (const p of panels) mesh.parent.add(p);
      let draws = 0;
      const previous = Math.random;
      Math.random = () => { draws++; return previous(); };
      try {
        const reset = () => {
          field.clear();
          for (const p of panels) fit(p);
          if (field.slots.filter(s => s.bed.parent).length !== 8) throw Error('Expected eight occupied slots');
        };
        const contact = measure(() => {}, () => { fit(panels[0]); field.forget(panels[0]); }, 64);
        const attached = measure(reset, () => field.update(0.00025), 400);
        const flight = measure(() => { reset(); for (const p of panels) field.loosen(p); },
          () => field.update(0.0005), 512);
        const bytes = field.slots.reduce((sum, s) => sum + [s.bed, s.cap].flatMap(m =>
          Object.values(m.geometry.attributes)).reduce((n, a) => n + a.array.byteLength, 0), 0);
        log.cost = { contact, attached, flight, draws, bytes };
      } finally {
        Math.random = previous;
        field.clear();
        for (const p of panels) p.removeFromParent();
      }
    };
    while (i < opt.first) window.finishFrame(false);
    if (!opt.n) game.frame = () => window.finishFrame(false);
    return i;
  }, options);
  if (!options.n) return options;
  const picks = new Set((process.env.PICKS ?? '').split(',').map(Number));
  for (let i = start; i < options.n; i++) {
    const image = await page.evaluate(save => window.finishFrame(save), process.env.WRITE === '1' || picks.has(i));
    if (image) writeFileSync(join(helpers.outDir, String(i).padStart(3, '0') + '.jpg'), Buffer.from(image, 'base64'));
  }
  const log = await page.evaluate(() => { window.profileFinish?.(); return window.tetherLog; });
  if (log.draws) {
    writeFileSync(join(helpers.outDir, 'draws.json.gz'), gzipSync(JSON.stringify(log.draws)));
    log.counts = Array.from({ length: options.n }, () => 0);
    for (const [i] of log.draws) log.counts[i]++;
    delete log.draws;
  }
  writeFileSync(join(helpers.outDir, 'track.json'), JSON.stringify(log));
  return { initial: log.initial, hits: log.hits.map(h => [h.n, h.hp]), launches: log.launches,
    pieces: log.samples.filter(({ pieces }, i, frames) => pieces.some((s, j) => s.state !== frames[i-1]?.pieces[j]?.state ||
      s.load !== frames[i-1]?.pieces[j]?.load)).map(f => [f.i, f.pieces.map(s => [s.panel, s.face, s.load, s.state])]) };
}

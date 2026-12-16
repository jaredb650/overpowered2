// Three controlled contacts on an in-game surface, with independent camera and optional readback.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    window.draws = 0;
    Math.random = () => {
      window.draws++;
      return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function island(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { samples, images } = await page.evaluate(async ({ all, pair, orbit, track, web, sides, y, x, size, speed, count, tilt, interrupt, diag }) => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const camera = r.camera, V = ctx.player.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.weapons.give("lance"); ctx.weapons.switchTo("lance"); ctx.weapons.refillMagazines();
    for (let i = 0; i < 40; i++) step();
    const actor = lab.spawner.place('trooper', new V(0, 0, 5.15), 'off');
    actor.yaw = 0;
    for (let i = 0; i < 50; i++) step();
    const c = actor.char, bone = c.bones[2];
    c.setLod(0, true);
    // The normal ready pose holds equipment directly in front of this sample.
    for (let i = 5; i <= 10; i++) {
      c.bones[i].rotation.set(0, 0, i === 5 ? 0.26 : i === 8 ? -0.26 : 0);
      c.bones[i].updateMatrix();
    }
    for (const p of c.props) if (p.bone === 10) p.object.visible = false;
    c.skeletonDirty = true;
    c.root.updateMatrixWorld(true);
    const target = bone.localToWorld(new V(x, y, 0.154).sub(c.a.bindPositions[2]));
    const axis = new V(0, 0, 1).transformDirection(bone.matrixWorld);
    const side = new V(1, 0, 0).transformDirection(bone.matrixWorld);
    camera.position.copy(target).addScaledVector(axis, 0.583).addScaledVector(side, -0.04);
    camera.position.y += 0.065;
    camera.fov = 31;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    r.viewScene.visible = false;
    const samples = [], images = [];
    const place = p => bone.localToWorld(p.sub(c.a.bindPositions[2]));
    const travel = p => p.transformDirection(bone.matrixWorld);
    const field = ctx.gore.fabric;
    const dt = 1 / speed;
    const points = sides === 3 ? [new V(-0.088, -0.052), new V(0.088, -0.052), new V(0, 0.094)] :
      Array.from({ length: sides }, (_, i) => {
        const a = (2 * i - 1) * Math.PI / sides - Math.PI / 2;
        return new V(Math.cos(a) * (0.091 + 0.011 * Math.sin(a)), 0.074 * Math.sin(a) + 0.008 * Math.cos(2 * a));
      });
    const pts = points.map(v =>
      v.multiplyScalar(size * (web ? 0.412 : 1)).applyAxisAngle(new V(0, 0, 1), tilt)
        .add(new V(x, y, web ? 0.154 : 0.128)));
    const times = sides === 3 ? [8, 35, 65] : pts.map((_, i) => Math.round(8 + 57 * i / (sides - 1)));
    const strike = k => {
      const a = pts[k], b = pts[(k + 1) % sides], diff = b.clone().sub(a), length = 0.65 * diff.length();
      const hit = web ? { kind: 2, family: 2, bone: 2, point: place(a.clone()), dir: travel(new V(0, 0, -1)),
        radius: 0.029 * size, depth: 0.074, ragged: 0.46, surface: { point: a.clone(), normal: new V(0, 0, 1), mask: 1, part: -1 },
      } : { kind: 3, bone: 2, family: 5, point: place(a.clone().lerp(b, 0.5)), dir: travel(new V(0, 0, -1)),
        radius: 0.017, depth: 0.088, ragged: 0.13, along: travel(diff.normalize()), length };
      c.wound(hit);
      const before = window.draws;
      field.hit(c, hit);
      return window.draws - before;
    };
    const costs = [];
    if (diag) for (const [obj, name] of [[field, 'lift'], [c, 'liftPatch'], [c, 'showInside']]) {
      const call = obj[name].bind(obj);
      obj[name] = (...args) => {
        const start = performance.now(), result = call(...args);
        costs.push([name, performance.now() - start]);
        return result;
      };
    }
    const look = target.clone();
    for (let i = 0; i < count; i++) {
      tick(dt);
      const spent = times.includes(i) ? strike(times.indexOf(i)) : 0;
      if (interrupt && i === 70) field.blast(target, 0.52, 36);
      const before = window.draws, start = performance.now();
      field.update(dt);
      const cpu = performance.now() - start, draws = window.draws - before + spent;
      const piece = field.lifted[0], m = piece?.motion, mesh = piece?.surface.mesh, cut = piece?.surface.cut;
      if (orbit || track) {
        const u = Math.min(i / 128, 1);
        const yaw = (track ? 0.71 : 0.46) * Math.sin(Math.PI * (u - 0.39));
        const distance = 0.532 - 0.152 * Math.sin(Math.PI * u);
        if (track && m) look.lerp(m.centre, Math.min(1, (i - 65) / 15));
        camera.position.copy(look).addScaledVector(axis, distance * Math.cos(yaw)).addScaledVector(side, Math.sin(yaw) * distance);
        camera.position.y += 0.11 - 0.089 * u + (track && m ? Math.min(0.19, (i - 65) * 0.0014) : 0);
        camera.lookAt(look);
        camera.updateMatrixWorld();
      }
      r.render();
      samples.push({ i, cpu, draws, calls: r.renderer.info.render.calls, queued: !!field.candidate, active: field.count,
        sites: c.book.cells.length, lines: c.book.incisions?.length, opens: c.opens.count, quality: r.qualityLevel,
        held: m?.held, source: piece?.patch.perimeter, radius: piece?.patch.radius, coverage: cut?.coverage,
        offset: cut?.offset, vertices: cut?.vertices.length, rigid: cut?.rigid, centre: m?.centre.toArray(), ink: piece?.ink,
        volume: m?.leastVolumeRatio, height: m && Math.min(...m.p.map(v => v.y)), speed: m && Math.max(...m.velocity.map(v => v.length())),
        rest: m?.rest, support: piece?.support[0].supported, n: m?.normal.toArray(),
        ...(i === 65 ? { patch: field.candidate?.patch, cells: c.book.cells, costs } : {}) });
      if (all || [0, 8, 14, 33, 35, 39, 50, 64, 65, 66, 69, 73, 78, 81, 87, 93, 98, 101, 110, 121, 132, 144, 152, 164, 190].includes(i)) {
        const take = prefix => images.push([i, r.renderer.domElement.toDataURL(pair ? 'image/png' : 'image/webp', 0.97).split(',')[1], prefix]);
        take('');
        if (pair && mesh) {
          const head = c.opens.base;
          mesh.visible = false;
          r.render();
          take('opening-');
          if (diag && i === 93) {
            for (const [key, obj] of [['backing', c.backing], ['interior', c.inside], ['skin', c.mesh],
              ['lips', c.inside.getObjectByName('torn-surface')]]) {
              const visible = obj.visible;
              obj.visible = false;
              r.render();
              take('no-' + key + '-');
              obj.visible = visible;
            }
            const g = c.inside.geometry;
            c.inside.geometry = c.a.interiorFar;
            r.render(); take('far-');
            c.inside.geometry = g;
            const depth = c.data[head + 12];
            for (const value of [0.39, 0.5, 0.78]) {
              c.data[head + 12] = value;
              c.skeleton.boneTexture.needsUpdate = true;
              r.render(); take('d-' + value + '-');
            }
            c.data[head + 12] = depth;
          }
          const saved = c.data[head];
          c.data[head] = 0;
          c.skeleton.boneTexture.needsUpdate = true;
          r.render();
          take('attached-');
          c.data[head] = saved;
          c.skeleton.boneTexture.needsUpdate = true;
          mesh.visible = true;
          r.render();
          take('restored-');
        }
      }
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
    }
    return { samples, images };
  }, { all: Boolean(process.env.ALL), pair: Boolean(process.env.PAIR), web: Boolean(process.env.WEB), sides: Number(process.env.SIDES || 3),
    diag: Boolean(process.env.DIAG), orbit: Boolean(process.env.ORBIT), track: Boolean(process.env.TRACK), interrupt: Boolean(process.env.KICK),
    y: Number(process.env.Y ?? 1.37), x: Number(process.env.X ?? 0),
    tilt: Number(process.env.TILT ?? 0), size: Number(process.env.SIZE ?? 1),
    speed: Number(process.env.HZ ?? 120), count: Number(process.env.N ?? 195) });
  for (const [i, data, prefix] of images) writeFileSync(join(outDir, prefix + String(i).padStart(3, '0') +
    (process.env.PAIR ? '.png' : '.webp')), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'island.json'), JSON.stringify(samples));
  const enabled = await page.evaluate(n => {
    const q = new URLSearchParams(location.search);
    return q.get('islands6') !== '0' && (n === 3 || q.get('loops6') !== '0');
  }, Number(process.env.SIDES || 3));
  return { frames: images.length, events: [65, 66, 70, 84, 128, 190].map(i => samples[i]), checks: [
    { ok: samples[65].queued === enabled && !samples[65].centre && !!samples[66].held === enabled, label: 'fit on the next step' },
    { ok: samples.every(v => !v.draws), label: 'field random draws' },
    { ok: samples.slice(66).every(v => v.opens === +enabled), label: 'persistent opening' },
    { ok: !enabled || samples.slice(66).every(v => v.volume > 0.16 && v.height > -0.01 && v.speed <= 8.01), label: 'motion' },
  ] };
}

// Controlled game mesh. Hold the pose and render the same fit through two interruptions.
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

export default async function fabric(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { samples, images } = await page.evaluate(async ({ all, pair, orbit, angle, track }) => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const camera = r.camera, V = ctx.player.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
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
    const target = bone.localToWorld(new V(0.014, 1.357, 0.13).sub(c.a.bindPositions[2]));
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
    const dt = 1 / 120;
    const strike = i => {
      const x = i === 48 ? -0.024 : 0.022;
      const at = new V(x, 1.37, 0.158);
      const hit = i === 8 ? {
        kind: 3, bone: 2, family: 5, point: place(new V(0, 1.369, 0.128)), dir: travel(new V(0, 0, -1)),
        radius: 0.024, depth: 0.088, ragged: 0.13, along: travel(new V(Math.cos(angle), Math.sin(angle), 0)), length: 0.161,
      } : {
        kind: 0, bone: 2, family: 2, point: place(at.clone()), dir: travel(new V(0, 0, -1)), radius: 0.015, depth: 0.06,
        ragged: 0.36, surface: { point: at, normal: new V(0, 0, 1), mask: 1, part: -1 },
      };
      c.wound(hit);
      const before = window.draws;
      field.hit(c, hit);
      return window.draws - before;
    };
    const look = target.clone();
    for (let i = 0; i < 245; i++) {
      tick(dt);
      const spent = [8, 48, 86].includes(i) ? strike(i) : 0;
      const before = window.draws;
      const start = performance.now();
      field.update(dt);
      const cpu = performance.now() - start;
      const draws = window.draws - before + spent;
      const piece = field.pieces[0], m = piece?.motion, mesh = piece?.surface.mesh, cut = piece?.surface.cut;
      if (orbit || track) {
        const u = Math.min(i / 155, 1), yaw = 0.55 * Math.sin(Math.PI * (u - 0.54));
        const distance = 0.492 - 0.073 * Math.sin(Math.PI * u);
        if (track && m && i > 43) {
          const p = m.p;
          const free = p[m.held === 2 ? 5 : m.held === 1 ? 15 : 5];
          look.lerp(free, 0.36);
        }
        camera.position.copy(look).addScaledVector(axis, distance * Math.cos(yaw)).addScaledVector(side, Math.sin(yaw) * distance);
        camera.position.y += 0.079 + 0.067 * u;
        camera.lookAt(look);
        camera.updateMatrixWorld();
      }
      r.render();
      const info = r.renderer.info.render;
      samples.push({ i, cpu, draws, calls: info.calls, queued: !!field.pending, age: m?.age, held: m?.held, split: m?.split,
        centre: m?.centre.toArray(), speed: m && Math.max(...m.velocity.map(v => v.length())), height: m && Math.min(...m.p.map(v => v.y)),
        rest: m?.rest, offsets: m && [m.p[5].toArray(), m.p[15].toArray()], coverage: cut?.coverage, vertices: cut?.vertices.length,
        rigid: cut?.rigid, ink: piece?.ink, probes: field.probes, support: piece?.support?.map(f => f.supported) ?? piece?.supported });
      if (all || [0, 8, 9, 11, 14, 17, 23, 33, 38, 47, 48, 51, 58, 73, 85, 86, 87, 91, 96, 112, 124, 142, 156, 192, 244].includes(i)) {
        const take = prefix => images.push([i, r.renderer.domElement.toDataURL(pair ? 'image/png' : 'image/webp', 0.97).split(',')[1], prefix]);
        take('');
        if (pair && mesh) {
          mesh.visible = false;
          r.render();
          take('hidden-');
          mesh.visible = true;
          r.render();
          take('restored-');
        }
      }
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
    }
    return { samples, images };
  }, { all: Boolean(process.env.FABRIC_ALL), pair: Boolean(process.env.FABRIC_PAIR), angle: Number(process.env.FABRIC_ANGLE ?? 0.12),
    orbit: Boolean(process.env.FABRIC_ORBIT), track: Boolean(process.env.FABRIC_TRACK) });
  for (const [i, data, prefix] of images) writeFileSync(join(outDir, prefix + String(i).padStart(3, '0') +
    (process.env.FABRIC_PAIR ? '.png' : '.webp')), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'fabric.json'), JSON.stringify(samples));
  return { frames: images.length, events: [8, 9, 14, 48, 86, 154, 244].map(i => samples[i]), checks: [
    { ok: samples[8].queued && !samples[8].centre && samples[9].held === 3, label: 'fit off the contact frame' },
    { ok: samples.every(v => !v.draws), label: 'no gameplay randomness' },
    { ok: [1, 2].includes(samples[48].held) && samples[86].held === 0, label: 'independent interruptions' },
    { ok: samples.slice(9).every(v => v.height > -0.01 && v.speed <= 9.01), label: 'floor support' },
  ] };
}

// Held-pose material load in the range, with a paired draw omitting
// only the arm motion. No displacement exaggeration. Use tools/shot.mjs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function material(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { samples, images } = await page.evaluate(({ all, pair }) => {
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
    c.root.updateMatrixWorld(true);
    const target = bone.localToWorld(new V(0.135, 1.438, 0.136).sub(c.a.bindPositions[2]));
    const axis = new V(0, 0, 1).transformDirection(bone.matrixWorld);
    const side = new V(1, 0, 0).transformDirection(bone.matrixWorld);
    camera.position.copy(target).addScaledVector(axis, 0.536).addScaledVector(side, -0.075);
    camera.position.y += 0.065;
    camera.fov = 31;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    r.viewScene.visible = false;
    const samples = [], images = [], start = ctx.time.elapsed;
    for (let i = 0; i < 138; i++) {
      ctx.time.elapsed = start + i / 120;
      if ([8, 54, 59, 67, 74, 80].includes(i)) {
        const point = new V(0.104, 1.424, 0.15521), normal = new V(0.0488, 0.10069, 0.99372).normalize();
        c.wound({ kind: 0, bone: 2, family: 2, point, dir: normal.clone().negate(), radius: 0.0125, depth: 0.05,
          ragged: 0.4, surface: { point, normal, part: -1, mask: 1 } });
      }
      r.render();
      const bulk = c.book.bulk, rows = [];
      for (const m of bulk?.active ?? []) {
        const s = bulk.shapes[m.region], n = 4 * s.x * s.z;
        rows[m.region] = Array.from({ length: s.y }, (_, y) => {
          let peak = 0;
          for (let p = n * y; p < n * (y + 1); p += 4) peak = Math.max(peak, Math.hypot(m.u[p], m.u[p + 1], m.u[p + 2]));
          return +(peak * 1000).toFixed(7);
        });
      }
      const info = r.renderer.info.render;
      samples.push({ i, rows, hits: c.book.cells.map(c => c.hits), splits: c.book.cells.map(c => c.breaks), draws: info.calls, tris: info.triangles });
      if (all || [0, 8, 9, 10, 12, 14, 16, 18, 21, 24, 28, 32, 40, 54, 55, 61, 70, 77, 81, 84, 87, 94, 100, 111, 137].includes(i)) {
        const take = prefix => images.push([i, r.renderer.domElement.toDataURL(pair ? 'image/png' : 'image/webp', 0.97).split(',')[1], prefix]);
        // Flush first-draw upload and history changes before comparing the three passes.
        if (pair) r.render();
        take('');
        if (pair && rows[1] && ![0, 137].includes(i)) {
          const h = bulk.first + 4 * bulk.shapes[1].offset + 3, amount = bulk.data[h];
          for (const [val, name] of [[0, 'held-'], [amount, 'restored-']]) {
            bulk.data[h] = val;
            c.skeleton.boneTexture.needsUpdate = true;
            r.render();
            take(name);
          }
        }
      }
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
    }
    return { samples, images };
  }, { all: Boolean(process.env.MATERIAL_ALL), pair: Boolean(process.env.MATERIAL_PAIR) });
  for (const [i, data, prefix] of images) writeFileSync(join(outDir, prefix + String(i).padStart(3, '0') + (process.env.MATERIAL_PAIR ? '.png' : '.webp')), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'material.json'), JSON.stringify(samples));
  return { frames: images.length, peakMm: samples[18].rows.map((_, n) =>
    Math.max(...samples.slice(8, 52).flatMap(v => v.rows[n] ?? [0]))), checks: [
    { ok: samples[8].hits[0] === 1 && samples[80].hits[0] === 6, label: 'one site' },
    { ok: samples.every(v => v.rows.flat().every(Number.isFinite)), label: 'finite' },
    { ok: !samples.at(-1).rows.length, label: 'settled' },
  ] };
}

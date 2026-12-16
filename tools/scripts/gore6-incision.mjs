// Game-range sweep, reverse pass, later impact and cross-cut in material space.
// Preserves the rendered contact sizes. Run with tools/shot.mjs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function incision(page, { outDir }) {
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
    const samples = [], images = [], start = ctx.time.elapsed;
    const place = p => bone.localToWorld(p.sub(c.a.bindPositions[2]));
    const travel = p => p.transformDirection(bone.matrixWorld);
    const stroke = (angle, reverse = false) => {
      const point = place(new V(0, 1.369, 0.128));
      const along = travel(new V(Math.cos(angle), Math.sin(angle), 0)).multiplyScalar(reverse ? -1 : 1);
      c.wound({ kind: 3, bone: 2, family: 5, point, dir: travel(new V(0, 0, -1)), radius: 0.024, depth: 0.088,
        ragged: 0.13, along, length: 0.161 });
    };
    for (let i = 0; i < 246; i++) {
      ctx.time.elapsed = start + i / 120;
      if (i === 12 || i === 51 || i === 94) stroke(0.12, i === 51);
      if (i === 150 || i === 164) {
        const point = new V(0.016, 1.424, 0.15392), normal = new V(-0.04207, 0.08561, 0.99544).normalize();
        c.wound({ kind: 0, bone: 2, family: 2, point, dir: normal.clone().negate(), radius: 0.0125, depth: 0.05,
          ragged: 0.4, surface: { point, normal, part: -1, mask: 1 } });
      }
      if (i === 190) stroke(-0.83);
      r.render();
      const bulk = c.book.bulk, grid = bulk?.active.find(s => !s.region);
      const section = c.book.materialCuts?.sections[0], shape = bulk?.shapes[0];
      const info = r.renderer.info.render;
      let peak = 0;
      if (grid) for (let n = 0; n < grid.u.length; n += 4) peak = Math.max(peak, Math.hypot(grid.u[n], grid.u[n + 1], grid.u[n + 2]));
      const fields = section ? { links: section.edge.filter(Boolean).length, severed: section.edge.filter(v => v === 255).length,
        split: section.plane?.filter(Boolean).length ?? 0, pressure: section.pressure.filter(Boolean).length } : {};
      const spans = c.root.getObjectByName('torn-surface');
      samples.push({ i, ...fields, peakMm: +(peak * 1000).toFixed(4), count: c.book.count, lines: c.book.incisions?.length,
        strips: spans?.geometry.index.count / 3 || 0, hits: c.book.cells.map(c => c.hits), splits: c.book.cells.map(c => c.breaks),
        draws: info.calls, tris: info.triangles });
      if (all || [0, 12, 14, 17, 23, 48, 52, 59, 68, 94, 98, 112, 145, 152, 157, 164, 170, 190, 193, 198, 226, 245].includes(i)) {
        const take = prefix => images.push([i, r.renderer.domElement.toDataURL(pair ? 'image/png' : 'image/webp', 0.97).split(',')[1], prefix]);
        if (pair) r.render();
        take('');
        if (pair && fields.split && grid && shape) {
          const base = bulk.first + 4 * (shape.offset + 1 + shape.y);
          for (const name of ['mixed-', 'restored-']) {
            for (let k = 0; k < section.plane.length; k++) if (section.plane[k]) {
              bulk.data[base + 4 * k + 3] = name === 'mixed-' ? 1 : -section.plane[k];
            }
            c.skeleton.boneTexture.needsUpdate = true;
            r.render();
            take(name);
          }
        }
      }
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
    }
    return { samples, images };
  }, { all: Boolean(process.env.INCISION_ALL), pair: Boolean(process.env.INCISION_PAIR) });
  for (const [i, data, prefix] of images) writeFileSync(join(outDir, prefix + String(i).padStart(3, '0') +
    (process.env.INCISION_PAIR ? '.png' : '.webp')), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'incision.json'), JSON.stringify(samples));
  return { frames: images.length, events: [12,51,94,152,190].map(i => samples[i]), checks: [
    { ok: samples[12].lines === 1 && samples[190].lines === 2, label: 'fitted independent strokes' },
    { ok: samples.every(v => Number.isFinite(v.peakMm)), label: 'bounded' },
    { ok: !samples.at(-1).peakMm, label: 'settled' },
  ] };
}

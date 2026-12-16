// Controlled range close-up of four measured contacts. Works with the
// public bundle and development builds. Run on ?map=range via tools/shot.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function sheet(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { samples, images } = await page.evaluate(({ all }) => {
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
    const target = bone.localToWorld(new V(0.038, 1.424, 0.156).sub(c.a.bindPositions[2]));
    const axis = new V(0, 0, 1).transformDirection(bone.matrixWorld);
    camera.position.copy(target).addScaledVector(axis, 0.256).add(new V(0.052, 0.033, 0));
    camera.fov = 31;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    r.viewScene.visible = false;
    // raySkin triangle samples in the material frame, same surface on both builds.
    const marks = [
      [-0.028, 1.424, 0.15374, 0.00304, 0.16583, 0.98615],
      [0.016, 1.424, 0.15392, -0.04207, 0.08561, 0.99544],
      [0.06, 1.424, 0.15681, -0.12254, 0.12523, 0.98453],
      [0.104, 1.424, 0.15521, 0.0488, 0.10069, 0.99372],
    ];
    const samples = [], images = [], start = ctx.time.elapsed;
    const schedule = new Map([[6, 0], [14, 1], [22, 2], [30, 3], [90, 0], [105, 2], [120, 1], [129, 3]]);
    for (let i = 0; i < 180; i++) {
      ctx.time.elapsed = start + i / 120;
      const site = schedule.get(i);
      if (site != null) {
        const p = marks[site], point = new V().fromArray(p), normal = new V().fromArray(p, 3).normalize();
        c.wound({ kind: 0, bone: 2, point, dir: normal.clone().negate(), radius: 0.0125, depth: 0.05,
          ragged: 0.4, surface: { point, normal, part: -1, mask: 1 } });
      }
      r.render();
      const gl = r.renderer.getContext().getError();
      if (gl) throw Error('WebGL error ' + gl);
      const field = c.book.tissue;
      const moving = field?.patches.filter(p => p.cell && field.lastTissueAt !== -Infinity) ?? [];
      const offsets = marks.map(mark => {
        const p = moving.find(p => Math.abs(p.cell.cx - mark[0]) < 1e-5);
        if (!p) return null;
        return +(p.p[0].z * p.radius * 1000).toFixed(6);
      });
      samples.push({ i, site, offsets, splits: c.book.cells.map(c => c.breaks), hits: c.book.cells.map(c => c.hits),
        draws: r.renderer.info.render.calls, tris: r.renderer.info.render.triangles });
      if (all || [0, 6, 14, 22, 30, 32, 35, 89, 90, 92, 95, 108, 121, 129, 140, 179].includes(i)) {
        images.push([i, r.renderer.domElement.toDataURL('image/webp', 0.96).split(',')[1]]);
      }
    }
    return { samples, images };
  }, { all: Boolean(process.env.SHEET_ALL) });
  for (const [i, data] of images) writeFileSync(join(outDir, String(i).padStart(3, '0') + '.webp'), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'sheet.json'), JSON.stringify(samples));
  return { frames: images.length, peak: Math.max(...samples.map(s => s.offsets.filter(n => n !== null).length)),
    first: samples[30], restart: samples.slice(90, 94).map(s => s.offsets), final: samples.at(-1) };
}

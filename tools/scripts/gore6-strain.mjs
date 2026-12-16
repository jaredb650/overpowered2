// One finite pass on the fitted Trooper, then leave the surface alone.
// Use ?strain6=0 on a second page for the fixed-connectivity control.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fitRange } from './gore6-punctures.mjs';
export { before } from './gore6-punctures.mjs';

export default async function strain(page, { outDir }) {
  await fitRange(page);
  await page.exposeFunction('strainFrame', (name, data) => writeFileSync(join(outDir, name), Buffer.from(data, 'base64')));
  const trace = await page.evaluate(async opt => {
    const { EXTRA_VOLUME } = await import('/src/characters/anatomy/glsl.ts');
    const { Gore6 } = await import('/src/core/gore6.ts');
    const { c, ctx, r, camera, V, axis, side, bone, place, hit, locate } = window.__fit;
    const canvas = r.renderer.domElement, start = ctx.time.elapsed;
    const focus = place(new V(opt.x, opt.y, 0.141));
    const travel = p => p.transformDirection(bone.matrixWorld);
    const at = c.extras + EXTRA_VOLUME * 4, shape = c.a.volumes[0], base = at + 4 + shape.rows.length;
    const samples = [];
    for (let i = 0; i < opt.n; i++) {
      const a = opt.angle + i / opt.n * opt.turn;
      camera.fov = opt.fov;
      camera.position.copy(focus).addScaledVector(axis, Math.cos(a)*0.40).addScaledVector(side, Math.sin(a)*0.40);
      camera.position.y += opt.rise;
      camera.lookAt(focus);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      ctx.time.elapsed = start + i / opt.rate;
      if (i === opt.stroke) {
        c.wound({ kind: 3, family: 5, bone: 2, point: place(new V(opt.x, opt.y, opt.z)),
          dir: travel(new V(0, 0, -1)), radius: opt.radius, depth: opt.depth, ragged: 0.13,
          along: travel(new V(Math.cos(opt.a), Math.sin(opt.a), 0)), length: opt.length, traverse: opt.travel });
      }
      if (i === opt.touch) hit(...locate(opt.x + opt.dx, opt.y + opt.dy, 1), 0.016, 2);
      c.stepTissue(true);
      r.render();
      const cut = c.book.materialCuts?.sections[0];
      const count = arr => arr?.filter(Boolean).length || 0;
      const motion = [], d = c.data;
      for (let j = base; j < base + 4 * shape.anchoring.length; j += 4) {
        motion.push(d[j], d[j + 1], d[j + 2]);
      }
      const record = { i, cuts: c.book.count, lines: c.book.incisions?.length || 0,
        hits: c.book.cells.map(v => v.hits), spokes: c.book.cells.map(v => v.breaks),
        damaged: count(cut?.edge), torn: cut?.edge.filter(v => v === 255).length || 0,
        waiting: count(cut?.scored), planes: count(cut?.plane), divided: cut?.pressure.filter(v => v === 255).length || 0,
        wear: cut?.edge.reduce((sum, v) => sum + v, 0) || 0,
        motion, draws: r.renderer.info.render.calls, tris: r.renderer.info.render.triangles };
      if (!motion.every(Number.isFinite)) throw Error('invalid grid');
      samples.push(record);
      const still = opt.views.includes(i);
      if (opt.film || still) await window.strainFrame(String(i).padStart(3, '0') + (still ? '.png' : '.webp'),
        canvas.toDataURL(still ? 'image/png' : 'image/webp', 0.97).split(',')[1]);
    }
    return { ...opt, enabled: Gore6.strain, travel: opt.travel && Gore6.traverse, samples };
  }, { n: +(process.env.N || 72), stroke: +(process.env.STROKE || 5), touch: +(process.env.TOUCH || -1),
    x: +(process.env.X || 0), y: +(process.env.Y || 1.305), z: +(process.env.Z || 0.128),
    a: +(process.env.SWEEP || 0.78), length: +(process.env.HALF || 0.161), radius: +(process.env.RADIUS || 0.018),
    depth: +(process.env.DEPTH || 0.13), rate: +(process.env.HZ || 120),
    angle: +(process.env.ANGLE || 0.68), turn: +(process.env.TURN || 0), fov: +(process.env.FOV || 33),
    rise: +(process.env.RISE || 0.04), dx: +(process.env.DX || -0.021), dy: +(process.env.DY || 0.039),
    travel: process.env.TRAVEL === '1', film: process.env.FILM === '1',
    views: (process.env.VIEWS || '').split(',').filter(Boolean).map(Number) });
  writeFileSync(join(outDir, 'strain.json'), JSON.stringify(trace));
  return { enabled: trace.enabled, peak: Math.max(...trace.samples.map(s => s.planes)), events: trace.samples.flatMap((s,i) =>
    i && s.wear !== trace.samples[i - 1].wear ? [[i,s.torn,s.waiting,s.planes,s.wear]] : []) };
}

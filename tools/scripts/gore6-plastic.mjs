// Trace repeated controlled contacts, then suppress *only* the residual
// displacement for a second draw at the same time. No simulation advances.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fitRange } from './gore6-punctures.mjs';
export { before } from './gore6-punctures.mjs';

export default async function plastic(page, { outDir }) {
  await fitRange(page);
  await page.exposeFunction('shapeFrame', (name, data) => writeFileSync(join(outDir, name), Buffer.from(data, 'base64')));
  const trace = await page.evaluate(async opt => {
    const { EXTRA_ALL, EXTRA_VOLUME } = await import('/src/characters/anatomy/glsl.ts');
    const { Gore6 } = await import('/src/core/gore6.ts');
    const { c, ctx, r, camera, side, axis, locate, hit, place, V } = window.__fit;
    const canvas = r.renderer.domElement, start = ctx.time.elapsed;
    const point = locate(opt.x, opt.y, 1), focus = place(new V(...point.slice(0, 3)));
    const root = c.extras + EXTRA_ALL * 4, at = c.extras + EXTRA_VOLUME * 4;
    const samples = [], photos = [];
    const still = async name => {
      r.render();
      await window.shapeFrame(name + '.png', canvas.toDataURL('image/png').split(',')[1]);
    };
    function frame(t) {
      const a = opt.angle + t * opt.turn;
      camera.fov = opt.fov;
      camera.position.copy(focus).addScaledVector(axis, Math.cos(a)*0.40).addScaledVector(side, Math.sin(a)*0.40);
      camera.position.y += 0.035;
      camera.lookAt(focus);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    const peak = (u, width, first, end) => {
      let best = 0;
      if (u) for (let j = first; j < end; j += width) best = Math.max(best, u[j]**2 + u[j+1]**2 + u[j+2]**2);
      return Math.sqrt(best);
    };
    const restore = () => {
      const state = c.snapshot();
      c.reset();
      if (c.data[root + 3] || c.data[at + 3]) throw Error('Residual pose survived reset');
      c.restore(state);
      c.setLod(0, true);
      c.root.updateMatrixWorld(true);
    };
    for (let i = 0; i < opt.frames; i++) {
      frame(i / opt.frames);
      ctx.time.elapsed = start + i / 60;
      if (opt.contacts.includes(i)) hit(...point, opt.radius, opt.family);
      c.stepTissue(true);
      r.render();
      const cut = c.book.materialCuts?.sections[0], rest = cut?.rest;
      const s = c.a.volumes[0], base = at + 4 + s.rows.length;
      const d = c.data;
      const now = { i, slots: c.book.count, hits: c.book.cells.map(v => v.hits), latch: d[root + 3], weight: d[at+3],
        set: peak(rest, 3, 0, rest?.length) * 1000 / 65536,
        shown: peak(d, 4, base, base + 4 * s.anchoring.length)*1000,
        draws: r.renderer.info.render.calls, triangles: r.renderer.info.render.triangles,
        bytes: rest?.byteLength || 0, active: c.book.lastTissueAt !== -Infinity };
      samples.push(now);
      if (opt.film) await window.shapeFrame(String(i).padStart(3, '0') + '.webp',
        canvas.toDataURL('image/webp', 0.97).split(',')[1]);
      if (opt.views.includes(i)) {
        const name = String(i).padStart(3, '0');
        await still(name + '-live');
        if (now.active || !rest) continue;
        const original = d[at + 3];
        d[at + 3] = 0;
        c.skeleton.boneTexture.needsUpdate = true;
        await still(name + '-muted');
        d[at + 3] = original;
        c.skeleton.boneTexture.needsUpdate = true;
        await still(name + '-returned');
        photos.push(i);
      }
    }
    const prev = c.data.slice(at, at + 4*c.a.volumes[0].words);
    const last = samples.at(-1);
    await still('end-held');
    restore();
    await still('woken');
    const equal = prev.every((v, j) => v === c.data[at + j]);
    if (r.renderer.getContext().getError() || last.active || !equal || Gore6.plastic && opt.check && !last.set)
      throw Error(JSON.stringify({ last, equal }));
    return { samples, photos, equal, active: Gore6.plastic, opt, point, peak: Math.max(...samples.map(x => x.shown)), last };
  }, { film: process.env.FILM === '1', angle: Number(process.env.ANGLE ?? 0.98), turn: Number(process.env.TURN ?? -0.32),
    fov: Number(process.env.FOV ?? 22), radius: Number(process.env.RADIUS ?? 0.026),
    x: Number(process.env.X ?? 0.016), y: Number(process.env.Y ?? 1.424), family: Number(process.env.FAMILY ?? 2),
    frames: Number(process.env.N ?? 130), contacts: (process.env.TAPS || '12,51,90').split(',').map(Number),
    views: (process.env.VIEWS || '0,14,43,53,83,94,129').split(',').map(Number), check: !process.env.OPTIONAL });
  writeFileSync(join(outDir, 'plastic.json'), JSON.stringify(trace));
  return { ...trace, samples: trace.samples.length };
}

// An intentionally severe, CPU-only test of the fitted mesh path.
// The five initial contacts go through the actual held Range pose.
// For measurement keep 1, 2 or 4 copies moving under the same camera.
import { fitRange, before } from './gore6-punctures.mjs';
export { before };

export default async function cost(page) {
  await fitRange(page);
  return page.evaluate(() => {
    const { ctx, r, c, hit, locate, camera, V } = window.__fit;
    const chunks = ctx.gore.chunks;
    c.skeleton.pose();
    c.root.position.set(0, 0, 5.15);
    c.root.quaternion.identity();
    c.root.updateMatrixWorld(true);
    c.skeletonDirty = true;
    const a = locate(-0.048, 1.39, 1);
    for (let i = 0; i < 5; i++) {
      hit(...a, 0.024, 2);
      ctx.time.elapsed += 1/60;
      r.render();
      for (let j = 0; j < 4; j++) {
        ctx.time.elapsed += 1/60;
        r.render();
      }
    }
    const injuries = c.organInjuries;
    camera.position.set(0, 1.2, 7.9);
    camera.lookAt(0, 1.2, 6.7);
    camera.updateMatrixWorld();
    const pieces = [];
    const report = { src: document.querySelector('script[type=module]').src,
      query: location.search, quality: r.qualityLevel, loss: injuries?.[0]?.loss, runs: [] };
    const time = performance.now.bind(performance);
    function batch(size, cuts, hz) {
      while (pieces.length < size) {
        const p = chunks.spawn('lung', (pieces.length - 1.5) * 0.31, 1.2, 6.7, 0, -2, 0, 0.118, c.root.quaternion, 0);
        p.inertia.inherit(injuries, false);
        chunks.write(p, 1);
        pieces.push(p);
      }
      const dt = 1 / hz;
      const start = time();
      chunks.updateSections(dt);
      const cold = time() - start;
      const surgery = [];
      for (let k = 0; k < cuts; k++) for (const p of pieces) {
        if (!p.detail) continue;
        p.q.identity();
        chunks.write(p, 1);
        const dir = new V(k ? 0.6 : -0.33, k ? 0.74 : -0.27, -1).normalize();
        const from = p.p.clone().addScaledVector(dir, -0.5);
        const at = time();
        const d = chunks.raycastOrgan(from, dir, 0.8);
        if (chunks.organHit !== p || d < 0) throw Error('Miss '+[d,k,p.slot,p.p.toArray(),p.detail.mesh.instanceMatrix.array.slice(12,15)]);
        chunks.burstHit(p, dir, { amount: 44, type: 'bullet' }, from.addScaledVector(dir, d));
        surgery.push(time() - at);
        if (!p.alive || p.detail.section.material.cuts !== k+1) throw Error('Failed to reopen');
      }
      const axis = new V(0, 1, 0);
      const step = i => {
        for (const p of pieces) {
          p.v.y = 1.8 * Math.sin(i * 0.18);
          p.q.setFromAxisAngle(axis, Math.sin(i * 0.03) * 0.34);
        }
        const t = time();
        chunks.updateSections(dt);
        return time() - t;
      };
      for (let i = -30; i < 0; i++) step(i);
      const ticks = [], baseline = pieces.map(p => p.detail.flex.steps);
      for (let i = 0; i < 144; i++) ticks.push(step(i));
      r.render();
      const info = pieces.map(p => [p.detail?.flex?.steps, p.detail?.flex?.volume.length, p.detail?.section.lining.length]);
      const gl = r.renderer.getContext();
      if (gl.isContextLost() || gl.getError()) throw Error('WebGL error');
      const walls = pieces.map((p, i) => {
        const { flex: f, section } = p.detail;
        let peak = 0, sum = 0, n = 0;
        for (let j = 0; j < section.lining.length; ++j) {
          if (!section.lining[j]) continue;
          let d = 0;
          for (let k = 3*j; k < 3*j+3; ++k) d += (f.p[k] - f.rest[k]) ** 2;
          sum += d;
          peak = Math.max(peak, Math.sqrt(d));
          n++;
        }
        if (!n || !f.p.every(Number.isFinite) || !p.detail.mesh.visible || f.steps <= baseline[i]) throw Error('Inactive mesh');
        return { cells: f.volume.length, n, mobileMM: 1000 * p.size * Math.sqrt(sum/n), maxMM: 1000 * p.size * peak,
          steps: f.steps - baseline[i], cuts: section.material.cuts };
      });
      report.runs.push({ size, cuts, hz, cold, info, surgery, ticks, walls, calls: r.renderer.info.render.calls });
    }
    for (const size of [1,2,4]) batch(size, 0, 60);
    batch(4, 2, 60);
    batch(4, 0, 30);
    // Re-run identical geometry through both solvers outside the timer.
    // Measure deviation in mm of local-space wall motion before GPU bend.
    const p = pieces[0], view = p.detail, { section, scale, mesh, flex } = view;
    const axis = new V(0, 1, 0);
    report.error = [];
    for (const hz of [30, 60, 120]) {
      const a = flex.constructor.fit(section, scale), b = flex.constructor.fit(section, scale);
      const pos = new Float32Array(a.p.length);
      let n = 0, max = 0, sum = 0, motion = 0;
      for (let i = 0; i < hz; i++) {
        p.v.y = 1.8 * Math.sin(i * 10.8 / hz);
        p.q.setFromAxisAngle(axis, Math.sin(i * 1.8 / hz) * 0.34);
        a.advance(1 / hz, p, mesh, false, pos);
        b.advance(1 / hz, p, mesh, false, pos, true);
        for (let j = 0; j < section.lining.length; ++j) {
          if (!section.lining[j]) continue;
          let d = 0;
          for (let k = 3*j; k < 3*j+3; ++k) {
            d += (a.p[k] - b.p[k]) ** 2;
            motion += (a.p[k] - a.rest[k]) ** 2;
          }
          max = Math.max(max, d);
          sum += d;
          n++;
        }
      }
      report.error.push({ hz, n, deviationMM: 1000*p.size*Math.sqrt(sum/n),
        movingMM: 1000*p.size*Math.sqrt(motion/n), peakMM: 1000*p.size*Math.sqrt(max) });
    }
    return report;
  });
}

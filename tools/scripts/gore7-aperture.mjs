// Hold a single fitted opening while switching both post AO and shadow maps
// on the same material. Compare with ?aperture7=0, including on Low (Q=0).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import run, { before as init } from './gore7-seams.mjs';

export async function before(page) {
  await init(page);
  await page.addInitScript(q => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: q, autoQuality: false }));
  }, Number(process.env.Q ?? 3));
}

export default async function aperture(page, capture) {
  const { camera } = await run(page, capture);
  const { images, stats } = await page.evaluate(() => {
    const { r } = window.__fit;
    const gl = r.renderer.getContext(), canvas = r.renderer.domElement;
    const images = [], stats = [], saved = { ...r.passes };
    try {
      for (const [name, ao, shadows] of [['base', true, true], ['noao', false, true], ['noshadow', true, false], ['bare', false, false]]) {
        Object.assign(r.passes, { ao, shadows });
        r.render();
        r.render();
        images.push([name, canvas.toDataURL('image/png').split(',')[1]]);
        if (gl.getError() || gl.isContextLost()) throw Error('Failed drawing ' + name);
        if (!ao && r.ambientOcclusion) throw Error('Stale AO setting');
        stats.push({ name, ao: r.ambientOcclusion, draws: r.renderer.info.render.calls, quality: r.qualityLevel });
      }
    } finally {
      Object.assign(r.passes, saved);
    }
    return { images, stats };
  });
  for (const [name, data] of images) writeFileSync(join(capture.outDir, name + '.png'), Buffer.from(data, 'base64'));
  return { stats, camera };
}

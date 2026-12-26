// The Office's street, yard and roof furniture, close up and from where the owner stood (his pictures of 2026-12-26). No HUD, no gun.
//
//   for t in day night; do OP2_SHOT_SLOTS=3 node tools/shot.mjs --port <yours> --url "/?sandbox=map&map=office&time=$t" --dpr 2 --w 1440 --h 900 \
//     --wait 0 --timeout 280 --script tools/scripts/office-props.mjs --out tools/out/<you>/$t/x.png & done; wait
//
// OP2_VIEWS=owner1,skip1 shoots only those. OP2_CAMS='[["name",x,y,z,tx,ty,tz,fov]]' shoots your own instead. Writes <view>.jpg beside --out.
import { join } from 'node:path';

export const CAMS = [
  // The owner's own angles.
  ['owner1-bench', 1.1, 1.7, 28.4, -1.2, 0.35, 25.8, 65],
  ['owner3-skip', -37.2, 1.7, 5.9, -33.9, 1.05, 10.6, 65],
  ['owner4-yard', -39.3, 1.7, 4.9, -33, 1.2, 4.9, 65],
  ['owner5-tank', -49.2, 1.7, -5.4, -49.9, 1.5, -10, 65],
  ['owner6-mast', -48.6, 1.7, -22.5, -49.4, 1.8, -30, 65],
  ['owner7-skylight', 8.9, 10.9, 7.3, 4.6, 8.3, 5.6, 65],
  // Close.
  ['skip-waste', -36.6, 1.6, 6.6, -34, 0.8, 4, 50],
  ['skip-recycling', -31.2, 1.7, 12.9, -34, 0.8, 10.5, 50],
  ['container', -36.4, 1.9, 5.4, -39, 1.2, 1.4, 60],
  ['bin', 24.6, 1.5, 36.9, 23, 0.6, 35.5, 45],
  ['seat', 17.6, 1.5, 40.6, 16, 0.4, 38.6, 50],
  ['lamp-foot', 20, 1.5, 46.2, 18, 0.7, 44.6, 45],
  ['lamp-head', 20.4, 4.6, 41.5, 18, 6.7, 44, 45],
  ['mast', -55.5, 1.7, -26, -58, 3.6, -31.5, 60],
  ['tank', -47.2, 1.9, -7.6, -50, 1.4, -10, 50],
  ['skylight-close', 9.3, 10.3, 9.3, 7.4, 9.3, 7.4, 45],
  ['skylight-below', 8.6, 6, 9.4, 6, 8.8, 6, 65],
  ['plaza', 8, 1.7, 45, -6, 1.2, 30, 65],
  ['street', -46, 1.7, 47.5, -20, 2.2, 44, 65],
  ['yard', -56, 1.8, 12, -38, 1.4, 0, 65],
  ['alley', 22, 1.7, -33, 40, 1.4, -20, 65],
  ['alley-west', -10, 1.7, -30, -30, 1.2, -19, 65],
  ['park', 44, 1.7, 30, 58, 2, 22, 65],
  ['roof', 14, 11, 16, -4, 9, 2, 65],
  ['roof-east', 9, 10.6, -4, 24, 9, 6, 65],
  ['roof-west', -6, 10.6, 14, -22, 9, 6, 65],
];

export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false })));
}

export default async function props(page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.view, null, { timeout: 240000 });
  const only = process.env.OP2_VIEWS?.split(','), cams = process.env.OP2_CAMS ? JSON.parse(process.env.OP2_CAMS) : CAMS;
  const report = await page.evaluate(() => { window.__op2.ctx.render.dynamicResolution.enabled = false; return window.__op2.world.report; });
  if (process.env.OP2_EVAL) await page.evaluate(process.env.OP2_EVAL);
  for (const [name, x, y, z, tx, ty, tz, fov] of cams) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(([x, y, z, tx, ty, tz, fov]) => {
      const c = window.__op2.ctx.render.camera;
      c.fov = fov;
      c.updateProjectionMatrix();
      c.position.set(x, y, z);
      c.lookAt(tx, ty, tz);
    }, [x, y, z, tx, ty, tz, fov]);
    await sleep(Number(process.env.OP2_SETTLE ?? 600));
    await page.screenshot({ path: join(outDir, `${name}.jpg`), type: 'jpeg', quality: 88 });
  }
  return { triangles: report.triangles, meshes: report.meshes };
}

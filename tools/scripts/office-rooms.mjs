// Every room inside the Office from two or more corners, to find what looks bad and to show a fix before and after.
//
//   OP2_SHOT_SLOTS=3 node tools/shot.mjs --port <yours> --url "/?sandbox=map&map=office&time=night" --dpr 2 --w 1440 --h 900 \
//     --wait 0 --timeout 280 --script tools/scripts/office-rooms.mjs --out tools/out/<you>/x.png
//
// Writes <view>.jpg beside --out. OP2_VIEWS=lobby,copy keeps the views whose name starts so. OP2_LIFT=<n> multiplies the exposure
// (3 shows what stands in a dark corner). OP2_PNG=1 writes PNGs.
import { join } from 'node:path';

const G = 1.62, F = 4.4 + 1.62;
// name, camera x y z, target x y z, vertical field of view
export const VIEWS = [
  ['owner-10', 10.6, G, -1.6, 9.2, 0.5, 3.6, 74],
  ['owner-11', -5, F, -10.4, -7.4, 5.1, -6.6, 74],
  ['owner-15', -2.9, G, -16.2, -1.2, 1.7, -10, 80],
  ['lobby-gates', 12.6, G, -1.2, 0, 0.7, 4, 70],
  ['gates-public', 9.6, G, 9.4, 10.4, 0.7, 4.3, 62],
  ['gates-near', 11.2, 1.45, 6.7, 10.3, 0.6, 4.4, 62],
  ['gates-staff', 8.1, 1.5, 1.6, 10.6, 0.6, 4.6, 66],
  ['gates-west', 4, G, 9.6, -0.5, 0.6, 4.2, 62],
  ['lobby-south', 5, G, 16.5, 5, 1.2, 0, 70],
  ['lobby-west', 12.8, G, 16.5, -3.5, 1, 3, 70],
  ['lobby-east', -3, G, 16.5, 13.5, 1, 2, 70],
  ['lobby-desk', 5, G, 1.2, 5, 0.8, 5, 74],
  ['server-w', -15, G, -7.2, -27, 1, -14, 74],
  ['server-e', -27, G, -17, -15, 1, -9, 74],
  ['copy-n', -9, G, -7, -9, 0.8, -17, 74],
  ['copy-bins', -9.6, G, -9.2, -6.4, 0.5, -6.4, 58],
  ['copy-table', -6.6, G, -10, -9, 0.75, -12, 62],
  ['print-bins', -11, F, -9.4, -13.4, 4.9, -6.4, 58],
  ['copy-stock', -10.6, G, -12.6, -13.9, 0.9, -15.4, 70],
  ['copy-east', -7.4, G, -12.6, -4.2, 0.9, -11.6, 74],
  ['copy-sorter', -11.4, 1.5, -10, -13.9, 0.9, -8.7, 62],
  ['copy-board', -11.6, G, -15.6, -12.05, 1.7, -18, 74],
  ['waiting-seat', -9.6, 1.4, 13.2, -11.4, 0.5, 10.4, 66],
  ['waiting-row', -8.6, 1.4, 13.4, -6.4, 0.5, 16, 66],
  ['director-wall', -18, F, -14, -14.2, 5.7, -15.2, 66],
  ['director-corner', -23, F, -11, -27, 5.4, -7.8, 70],
  ['exec-wall', -24, F, 1.6, -25.2, 5.6, -2, 66],
  ['exec3-wall', -22.4, F, 11.6, -25, 5.6, 8, 70],
  ['it-bench', 11, F, -9.4, 14, 5.4, -8.2, 70],
  ['hall-clock', 8, 2.4, -3.8, 8, 2.9, -6, 60],
  ['copy-s', -4.8, G, -17, -12, 0.7, -7, 74],
  ['stairs-side', 1.4, G, -8, -1.4, 1.5, -12.5, 78],
  ['stairs-foot', -1.2, G, -6.9, -2.6, 2, -14, 74],
  ['stairs-back', 1.2, G, -16.6, -2.6, 1.5, -14.6, 78],
  // OP2_OPEN=1 opens the store's doors and breaks the screen in front of the den first.
  ['store-door', -2, G, -16.9, -2.1, 1.1, -12, 74],
  ['store-in', -2.6, G, -14.5, -1.4, 1, -12.6, 88],
  ['store-west', -1.35, G, -14.5, -3.8, 1, -13.2, 88],
  ['store-hatch', -2.2, 1.5, -13.6, -2.5, 1, -11, 86],
  ['den-in', -2.6, 1.45, -12.6, -1.5, 0.8, -10.9, 90],
  ['den-back', -3.1, 1.3, -11.2, -1.2, 0.8, -12.8, 90],
  ['stairs-g', -0.6, G, -6.6, -2, 1.6, -15, 74],
  ['stairs-f', 0.8, F, -7, -2, 4.6, -16, 74],
  ['lift-g', 4, G, -6.6, 4, 1.2, -15, 74],
  ['lift-f', 4, F, -6.6, 4, 5.6, -15, 74],
  ['supply-n', 10, G, -6.8, 10, 1, -17.5, 74],
  ['supply-s', 10, G, -17, 10, 1, -7, 74],
  ['hall-w', 13, G, -3.2, -20, 1.2, -4, 66],
  ['hall-e', -27, G, -3, 5, 1.2, -4.2, 66],
  ['break-n', -21, G, 17, -21, 0.9, 0, 72],
  ['break-e', -27, G, 0.4, -15, 0.8, 11, 72],
  ['break-w', -15, G, 17, -27, 0.8, 8, 72],
  ['records-s', -9, G, -1.2, -9, 0.9, 8, 74],
  ['records-n', -4.8, G, 7, -12, 0.8, -1.5, 74],
  ['waiting-s', -9, G, 8.9, -9, 0.7, 18, 74],
  ['waiting-n', -13.2, G, 17, -5.5, 0.8, 8.5, 74],
  ['cubicles-n', 21, G, 1, 21, 0.9, -18, 72],
  ['cubicles-s', 21, G, -5, 21, 0.9, 18, 72],
  ['cubicles-w', 27, G, -3, 14.5, 0.9, -16, 72],
  ['director-w', -15, F, -7, -25, 5.2, -17, 72],
  ['director-e', -27, F, -16.6, -15, 5.2, -7.5, 72],
  ['print-n', -9, F, -7, -9, 5.2, -17, 74],
  ['print-s', -4.8, F, -17, -12, 5, -7, 74],
  ['it-n', 10, F, -6.8, 10, 5.2, -17.5, 74],
  ['it-s', 10, F, -17, 10, 5.2, -7, 74],
  ['hall2-w', 13, F, -3.2, -20, 5.6, -4, 66],
  ['hall2-e', -27, F, -3, 5, 5.6, -4.2, 66],
  ['exec-w', -15, F, -1.2, -25, 5.2, 7, 72],
  ['exec-e', -27, F, 7, -15, 5.2, -1, 72],
  ['exec3-w', -15, F, 9, -25, 5.2, 17, 72],
  ['exec3-e', -27, F, 17, -15, 5.2, 9, 72],
  ['meeting-a', -4.8, F, -1.2, -13, 5.2, 7, 74],
  ['meeting-b', -4.8, F, 17, -13, 5.2, 9, 74],
  ['meeting-c', -13.2, F, 17, -5, 5.2, 9, 74],
  ['open-w', 27, F, 17, 0, 5, 2, 66],
  ['open-e', -3, F, 17, 25, 5, 2, 66],
  ['open-n', -3, F, -1, 26, 5, 14, 66],
  ['open2-n', 27, F, -3, 15, 5, -17, 72],
  ['open2-s', 27, F, -17, 15, 5, -3, 72],
  ['bridge-w', 39, F, -10, 28, 5.6, -10, 72],
  ['bridge-e', 28.4, F, -10, 40, 5.6, -10, 72],
  ['park-g-n', 42, G, 18, 60, 1, -14, 68],
  ['park-g-s', 68, G, -16, 45, 1, 14, 68],
  ['park-g-w', 68.5, G, 18, 42, 1, -6, 68],
  ['park-1-n', 42, F, 18, 60, 5.2, -14, 68],
  ['park-1-s', 68, F, -16, 45, 5.2, 14, 68],
  ['park-2-n', 42, F + 4.4, 18, 60, 9.4, -14, 68],
  ['park-2-s', 68, F + 4.4, -16, 45, 9.4, 14, 68],
];

export async function before(page) {
  await page.addInitScript(q => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: q, autoQuality: false })), Number(process.env.OP2_QUALITY ?? 2));
}

export default async function rooms(page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.view, null, { timeout: 240000 });
  const only = process.env.OP2_VIEWS?.split(','), lift = Number(process.env.OP2_LIFT ?? 1), png = process.env.OP2_PNG;
  const report = await page.evaluate(k => {
    const r = window.__op2.ctx.render;
    r.dynamicResolution.enabled = false;
    if (k !== 1) r.renderer.toneMappingExposure *= k;
    return window.__op2.world.report;
  }, lift);
  if (process.env.OP2_OPEN) {
    await page.evaluate(() => {
      const { world, ctx } = window.__op2, o = world.objects;
      const d = o.doors.doors.find(d => Math.abs(d.center.x + 2) < 0.1 && Math.abs(d.center.z + 15) < 0.1);
      o.doors.adopt([d.id, 1, -1, -1], true);
      const v = ctx.render.camera.position.clone().set(-2.5, 1, -12.8);
      for (const p of o.props.list ?? o.props.props ?? []) if (p.kind === 'divider' && p.p.distanceTo(v) < 1.2) o.props.hurt?.(p, 999, 'collapse');
    });
    await sleep(2500);
  }
  let n = 0;
  for (const [name, x, y, z, tx, ty, tz, fov] of VIEWS) {
    if (only && !only.some(o => name.startsWith(o))) continue;
    await page.evaluate(([x, y, z, tx, ty, tz, fov]) => {
      const c = window.__op2.ctx.render.camera;
      c.fov = fov;
      c.updateProjectionMatrix();
      c.position.set(x, y, z);
      c.lookAt(tx, ty, tz);
    }, [x, y, z, tx, ty, tz, fov]);
    await sleep(Number(process.env.OP2_SETTLE ?? 600));
    await page.screenshot({ path: join(outDir, `${name}.${png ? 'png' : 'jpg'}`), ...(png ? {} : { type: 'jpeg', quality: 90 }) });
    n++;
  }
  return { shots: n, triangles: report.triangles, lights: report.lights, colliders: report.colliders };
}

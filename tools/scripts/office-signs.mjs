// Every sign on the Office map, walked up to and from where a player would first read it.
//
//   for t in night day; do OP2_SHOT_SLOTS=3 node tools/shot.mjs --port <yours> --url "/?sandbox=map&map=office&time=$t" \
//     --dpr 2 --w 1440 --h 900 --wait 0 --timeout 280 --script tools/scripts/office-signs.mjs --out tools/out/<you>/$t/x.png & done; wait
//
// Writes <view>.jpg beside --out. OP2_VIEWS=room,tariff shoots only the names that start so.
import { join } from 'node:path';
export { before } from './office-views.mjs';

const F = 4.4, N = [0, 1], S = [0, -1], E = [1, 0], W = [-1, 0];
/** Straight on: the sign's middle, the way it faces, how far off. */
const on = (name, x, y, z, [dx, dz], d, fov = 60, aside = 0) => [name, x + dx * d + dz * aside, y, z + dz * d + dx * aside, x, y, z, fov];
export const SIGNS = [
  ['facade', 5, 1.7, 33, 5, 6.2, 18, 62], ['facade-near', 9, 7.4, 23.5, 3.5, 9, 18.3, 60], on('hours', 10.6, 1.65, 20.3, W, 1.1), on('entrance', -28.3, 1.6, 9.75, W, 2.2),
  ['lobby', 9, 1.7, 15.5, 4, 2, 0, 66], on('reception', 5, 2.2, 6.2, N, 3), on('desk', 5, 0.75, 5.49, N, 1.5), on('compliance', 13.845, 2.6, 1.6, W, 3), on('thanks', -3.845, 1.75, 16.5, E, 1.6),
  on('way-lobby', 5, 3.05, -1.7, N, 3.4), on('way-lobby-back', 5, 3.05, -1.7, S, 2.6), ['turnstile', 7.4, 1.6, 6.6, 8.6, 0.7, 4.6, 60], on('exit', 5, 3.68, 17.695, S, 2.6), on('way-east', 13.845, 3, 6, W, 5),
  on('directory', 1.1, 1.7, -5.84, N, 1.3), on('evacuation', 7.7, 1.6, -5.84, N, 1.1), on('evacuation-first', 7.7, F + 1.6, -5.84, N, 1.1), on('room-g06', -7.3, 1.55, -5.84, N, 1), on('room-101', -16.3, F + 1.55, -5.84, N, 1),
  on('room-106', -3.9, F + 1.55, 4.2, E, 1), ['corridor', -13, 1.65, -3.6, 2, 2.1, -4.4, 58], ['corridor-first', 5, F + 1.65, -3.4, -12, F + 1.9, -4.4, 58], on('lift-notice', 6.1, 1.55, -5.84, N, 0.8), ['lift', 4.4, 1.6, -8.4, 3.2, 1.3, -14, 62],
  on('compliance-poster', -5.4, 1.75, -2.155, S, 1.6), on('morale', -5.1, F + 1.75, -5.84, N, 1.6), on('triplicate', 14.16, F + 1.7, -8.2, E, 2.2), on('noticeboard', -14.16, 1.75, 8, W, 1.5), ['serving', -9, 1.65, 12.5, -9, 2.2, 8.2, 60],
  on('number', -8.5, 1.4, 8.16, N, 1.2), ['cubicles', 21, 1.65, 3, 21, 2.3, -6, 60], on('over-park', 27.695, 3, -10, W, 4), on('escape', 12, F + 2.6, -17.695, N, 4), ['open', 11, F + 1.65, 14, 11, F + 2.4, 4, 60], on('smile', 15.75, F + 1.5, 17.695, S, 0.9),
  ['meeting', -8.4, F + 1.65, 1.6, -13.8, F + 1.8, 5.8, 62], ['monitor', 5.3, 1.5, 3.2, 5, 1.05, 4.3, 55],
  ['ticket-office', 52, 1.7, 33, 53.5, 1.9, 24, 60], on('tariff', 59.55, 1.95, 25.33, N, 1.9), on('pay', 53.14, 1.05, 25.25, N, 1.1), on('queue', 55.26, 0.7, 25.62, N, 1.9), ['ramp-up', 65, 1.6, 21.6, 65, 3, 16.7, 62], ['ramp-roof', 53, F + 1.6, -17.6, 53, F + 3, -13.7, 62], ['park-front', 32, 1.7, 6, 39.8, 4.4, 1, 62], ['park-rear', 53, 1.7, -28, 55, 4.6, -18, 60],
  ['road-5', 39.4, 2.1, 23.6, 39.4, 2.3, 20.8, 60], ['road-park', 47.2, 1.8, 33.5, 47.2, 2.4, 30.4, 60], ['charger', 42.6, 10.3, -8.6, 41, 10.2, -9, 55], on('volts', -39.36, 1.52, -8.4, N, 2), on('loading', -37.08, 1.27, 2.1, N, 2), on('parcels', 14.38, 2.2, -25.47, S, 2),
  ['archive', 14, 1.7, -33, 11, 3.3, -42, 62], ['gate', -12, 1.7, -30, -12, 3.4, -42, 66], ['stop', -33.6, 1.7, 44.2, -34.6, 1.9, 48.5, 66], on('timetable', -35.1, 1.5, 48.84, S, 1.1), on('loitering', -37.6, 1.75, 48.84, S, 1.1), on('street-name', 8.2, 0.95, 45.1, N, 1.8),
  ...Array.from({ length: 10 }, (_, i) => [`shop-${i}`, -62 + 14 * i, 1.7, 50.4, -62 + 14 * i, 2.9, 59.9, 66]), ['shop-near', 8.7, 1.65, 57.2, 7.2, 2.3, 59.7, 62],
  ['billboard', 34, 1.7, 14, 34, 11, -13.4, 60], ['billboard-street', 34, 1.7, 47, 34, 8, -13.4, 60], ['billboard-lane', 34, 1.7, -36, 34, 9, -13.6, 60], ['billboard-slant', 29.6, 11, -12, 40, 11.6, -13.4, 62], ['billboard-near', 34, 11.6, -7.6, 34, 11.8, -13.4, 70], ['billboard-back', 34, 12.4, -24, 34, 11.8, -13.6, 62], ['billboard-touch', 30, 11, -12.2, 31, 11, -13.4, 62],
].filter(v => v[7]);

export default async function signs(page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.view, null, { timeout: 240000 });
  const only = process.env.OP2_VIEWS?.split(',');
  await page.evaluate(() => { window.__op2.ctx.render.dynamicResolution.enabled = false; });
  await sleep(500);
  for (const [name, ...cam] of SIGNS) {
    if (only && !only.some(o => name.startsWith(o))) continue;
    await page.evaluate(([x, y, z, tx, ty, tz, fov]) => {
      const c = window.__op2.ctx.render.camera;
      c.fov = fov;
      c.updateProjectionMatrix();
      c.position.set(x, y, z);
      c.lookAt(tx, ty, tz);
    }, cam);
    await sleep(350);
    await page.screenshot({ path: join(outDir, `${name}.jpg`), type: 'jpeg', quality: 88 });
  }
  return {};
}

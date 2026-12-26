// A walk for tools/clip.mjs, to catch shimmer, popping and crawling reflections that stills hide: lobby, open office, car park, plaza.
//
//   node tools/clip.mjs --port <yours> --url "/?sandbox=map&map=office&time=night" --until "!!window.__op2?.view" --no-click \
//     --w 1440 --h 900 --seconds 22 --script tools/scripts/office-walk.mjs --out tools/out/<you>/walk-night.mp4
import { before as quality } from './office-play.mjs';

// eye from x y z, to x y z, looking from x y z, to x y z
const LEGS = [
  [5, 1.6, 21, 1, 1.6, 8, 5, 1.7, 5, 9, 1.7, 2],
  [25, 6, 15, 8, 6, 12.5, 11, 5.8, 6, -4, 5.8, 8],
  [50, 1.55, 18, 49, 1.55, 5, 58, 1.5, 0, 62, 1.5, -6],
  [25, 1.6, 29, 10, 1.6, 40, 8, 3, 20, 2, 3, 22],
];
const LEG_MS = 5200;

export const before = quality;

export async function during(page) {
  await page.evaluate(([legs, ms]) => new Promise(done => {
    const { render } = window.__op2.ctx, c = render.camera, start = performance.now();
    c.fov = 60;
    c.updateProjectionMatrix();
    const step = now => {
      const t = Math.max(0, now - start) / ms, leg = legs[Math.floor(t)];
      if (!leg) return done();
      const at = i => leg[i] + (leg[i + 3] - leg[i]) * (t % 1);
      c.position.set(at(0), at(1), at(2));
      c.lookAt(at(6), at(7), at(8));
      requestAnimationFrame(step);
    };
    step(start);
  }), [LEGS, LEG_MS]);
}

export default async function () {}

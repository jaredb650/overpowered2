// The Flail with its Heavy barrel in the real game on the Test Range, at the hip, on a frozen clock (steady.mjs).
//   FLAIL_MODS=flailHeavy node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/flail-heavy-live.mjs --out tools/out/<you>/live-heavy.png
import * as steady from './lib/steady.mjs';
import { setup } from './flail-feel.mjs';

export const before = page => steady.install(page, { seed: 1 });

export default async function flailHeavyLive(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page, { until: '!!window.__op2' });
  await setup(page, h);
  await steady.frames(page, 30);
  return { mods: process.env.FLAIL_MODS ?? '' };
}

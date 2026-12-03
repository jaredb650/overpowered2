// The Flail's box in the real game on the Test Range, on a frozen clock (steady.mjs): at the hip, or aimed with FLAIL_ADS=1, and
// looking down a little with FLAIL_PITCH=<radians> so the box under the gun is in frame.
//   FLAIL_MODS=flailBox node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/flail-box-live.mjs --out tools/out/<you>/live-box.png
import * as steady from './lib/steady.mjs';
import { setup } from './flail-feel.mjs';

export const before = page => steady.install(page, { seed: 1 });

export default async function flailBoxLive(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page, { until: '!!window.__op2' });
  await setup(page, h);
  const pitch = Number(process.env.FLAIL_PITCH ?? '-0.02');
  const ads = process.env.FLAIL_ADS === '1';
  await page.evaluate(([p, a]) => {
    const { ctx } = window.__op2;
    ctx.player.pitch = p;
    if (a) ctx.input.simulate('aim', true);
  }, [pitch, ads]);
  await steady.frames(page, ads ? 60 : 30);
  return { mods: process.env.FLAIL_MODS ?? '', pitch, ads };
}

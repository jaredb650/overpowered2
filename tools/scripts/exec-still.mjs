// Executions (build plan section 5, view V6): one still of a scene EXEC_AT seconds in, on the frozen clock.
//
//   EXEC_AT=0.25 node tools/shot.mjs --port <yours> --url "/?sandbox=executions&exec=pistol&state=stand&cam=fp" --w 1440 --h 900 \
//     --dpr 2 --wait 0 --script tools/scripts/exec-still.mjs --out <...>.png
//
// EXEC_AT absent or negative: the page before the scene starts (the prompt's still: the player stands in reach, nothing played).
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

export default async function (page) {
  const loading = await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  const at = Number(process.env.EXEC_AT ?? -1);
  if (at < 0) {
    // The prompt: his brain on, so he is a target, and a few frames for the look (every 0.1 s) to find him.
    await page.evaluate(() => window.__exec.wake());
    await steady.frames(page, 30);
    return { loading, at, started: false };
  }
  const started = await page.evaluate(() => window.__exec.play());
  const frames = Math.round(at / (steady.FRAME_MS / 1000));
  await steady.frames(page, frames);
  return { loading, at, frames, started };
}

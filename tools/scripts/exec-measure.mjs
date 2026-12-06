// Executions (build plan section 5, view M): plays the scene the URL names on the frozen clock, runs it to its end plus 1 s
// and returns `window.__exec.metrics()` (shot.mjs prints it as scriptResult). Then, for the frame times only, the same page
// again on the real clock in a fresh browser context (a frozen clock stops the game's own CPU timer): frameMs, idleMs, worstMs.
//
//   node tools/shot.mjs --port <yours> --url "/?sandbox=executions&exec=pistol&state=stand&cam=fp" --wait 0 \
//     --script tools/scripts/exec-measure.mjs --out <...>/M-pistol-stand.png
//
// EXEC_TIMING=0 skips the real-clock pass.
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

const wait = ms => new Promise(r => setTimeout(r, ms));

export default async function (page) {
  await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  const started = await page.evaluate(() => window.__exec.play());
  const length = await page.evaluate(() => window.__exec.metrics().length + (window.__exec.x.scenes.find(s => s.id === window.__exec.metrics().id)?.tail ?? 0));
  await steady.frames(page, Math.round((length + 1) / (steady.FRAME_MS / 1000)));
  const metrics = await page.evaluate(() => {
    const m = window.__exec.metrics();
    return m.id === 'spearHand' && globalThis.__spearHandMetrics ? { ...m, spearHand: { ...globalThis.__spearHandMetrics } } : m;
  });
  let timing = null;
  if (process.env.EXEC_TIMING !== '0') {
    const context = await page.context().browser().newContext({ viewport: page.viewportSize() ?? { width: 1280, height: 720 } });
    try {
      const real = await context.newPage();
      await real.goto(page.url(), { waitUntil: 'load', timeout: 90000 });
      await real.waitForFunction('window.__exec && window.__exec.ready', null, { timeout: 120000 });
      await wait(1200);
      await real.evaluate(() => window.__exec.play());
      await wait((length + 0.6) * 1000);
      const m = await real.evaluate(() => window.__exec.metrics());
      timing = { frameMs: m.frameMs, idleMs: m.idleMs, worstMs: m.worstMs };
    } finally {
      await context.close();
    }
  }
  return { started, ...metrics, ...(timing ?? {}), timing: timing !== null };
}

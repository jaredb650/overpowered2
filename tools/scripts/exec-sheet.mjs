// Executions (docs/proposals/executions-build.md section 5, view V4/V5): a tools/sheet.mjs trigger that starts the scene the
// page's URL names (`window.__exec.play()`, exactly as a completed hold of F) and then moves the frozen clock on by EXEC_FROM
// seconds, so a sheet can start in the middle of a scene (0.10 s before the kill, for the handoff).
//
//   EXEC_FROM=0.15 node tools/sheet.mjs --port <yours> --url "/?sandbox=executions&exec=pistol&state=stand&cam=fp" --w 1440 --h 900 \
//     --frames 24 --every 32 --until "window.__exec&&window.__exec.ready" --script tools/scripts/exec-sheet.mjs --out <...>.png
import * as steady from './lib/steady.mjs';

export default async function (page) {
  const started = await page.evaluate(() => window.__exec.play());
  const from = Number(process.env.EXEC_FROM ?? 0);
  const frames = Math.round(from / (steady.FRAME_MS / 1000));
  if (frames > 0) await steady.frames(page, frames);
  return { started, from, frames };
}

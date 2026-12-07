// Smoothness of an execution scene, on the frozen clock: plays the scene the URL names and reads every frame each hand's
// target (view space), the eye (world) and the look's direction, then reports (shot.mjs prints it as scriptResult):
//
//   jerk      per track (R, L, eye, look): the largest frame-to-frame change of speed (m/s, or deg/s for the look), over
//             the whole scene and outside the windows EXEC_QUIET names ("from-to,from-to", seconds: the declared holds,
//             stops dead and impacts, where a sudden change is the point)
//   dips      per track: the times a moving track all but stops between two moves (a low of its speed under a quarter of
//             the fastest within 60 ms on each side, both of those over 0.15 m/s or 30 deg/s): the "clicking" between poses,
//             outside the quiet windows
//
//   EXEC_SERIES="1.1-1.3" also lists each track's speed frame by frame in that stretch.
//
//   EXEC_QUIET="0.37-0.39,0.44-0.51" node tools/shot.mjs --port <yours> --url "/?sandbox=executions&exec=katanaDraw&..." \
//     --wait 0 --script tools/scripts/exec-smooth.mjs --out <...>.png
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

export default async function (page) {
  await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  const started = await page.evaluate(() => window.__exec.play());
  const rows = [];
  for (let i = 0; i < 160; i++) {
    await steady.frames(page, 1);
    const r = await page.evaluate(() => {
      const run = window.__exec.x.run;
      if (!run) return null;
      const { ctx } = window.__op2;
      const h = ctx.viewmodel.execHands;
      const cam = ctx.render.camera;
      cam.updateMatrixWorld();
      const e = cam.matrixWorld.elements;
      const p = ctx.player;
      return {
        t: run.t, R: h.R.shown ? [h.R.position.x, h.R.position.y, h.R.position.z] : null, L: h.L.shown ? [h.L.position.x, h.L.position.y, h.L.position.z] : null,
        eye: [p.eye.x, p.eye.y, p.eye.z], look: [-e[8], -e[9], -e[10]],
      };
    });
    if (r) rows.push(r);
    else if (rows.length > 0) break;
  }
  const quiet = (process.env.EXEC_QUIET ?? '').split(',').filter(Boolean).map(s => s.split('-').map(Number));
  const inQuiet = t => quiet.some(([a, b]) => t >= a && t <= b);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const ang = (a, b) => (Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b)))) * 180) / Math.PI;
  const out = {};
  for (const [name, f, fast] of [['R', dist, 0.15], ['L', dist, 0.15], ['eye', dist, 0.15], ['look', ang, 30]]) {
    const key = name === 'R' || name === 'L' ? name : name;
    const v = [];
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1][key], b = rows[i][key];
      v.push(a && b ? { t: rows[i].t, s: f(a, b) / (rows[i].t - rows[i - 1].t) } : null);
    }
    let all = 0, allAt = 0, open = 0, openAt = 0;
    for (let i = 1; i < v.length; i++) {
      if (!v[i] || !v[i - 1]) continue;
      const d = Math.abs(v[i].s - v[i - 1].s);
      if (d > all) { all = d; allAt = v[i].t; }
      if (!inQuiet(v[i].t) && !inQuiet(v[i - 1].t) && d > open) { open = d; openAt = v[i].t; }
    }
    // A stop between moves: a low of speed under a quarter of the fastest within 60 ms on each side (each of those over
    // `fast`), outside the quiet windows.
    const dips = [];
    for (let i = 1; i < v.length - 1; i++) {
      if (!v[i] || inQuiet(v[i].t)) continue;
      let before = 0, after = 0;
      for (let j = i - 1; j >= 0 && v[j] && v[i].t - v[j].t <= 0.061; j--) before = Math.max(before, v[j].s);
      for (let j = i + 1; j < v.length && v[j] && v[j].t - v[i].t <= 0.061; j++) after = Math.max(after, v[j].s);
      if (before > fast && after > fast && v[i].s < 0.25 * Math.min(before, after) && v[i].s <= v[i - 1].s && v[i].s <= v[i + 1].s) dips.push(+v[i].t.toFixed(3));
    }
    const series = process.env.EXEC_SERIES ? v.filter(x => x && x.t >= Number(process.env.EXEC_SERIES.split('-')[0]) && x.t <= Number(process.env.EXEC_SERIES.split('-')[1])).map(x => [+x.t.toFixed(3), +x.s.toFixed(2)]) : undefined;
    out[name] = { ...(series ? { series } : {}), jerk: +all.toFixed(2), at: +allAt.toFixed(3), jerkOutside: +open.toFixed(2), outsideAt: +openAt.toFixed(3), dips };
  }
  return { started, frames: rows.length, quiet, ...out };
}

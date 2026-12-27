// The Office from the owner's 18 concept cameras: 01 to 12 at night, 13 to 18 by day. No HUD, no gun.
//
//   for t in night day; do OP2_SHOT_SLOTS=3 node tools/shot.mjs --port <yours> --url "/?sandbox=map&map=office&time=$t" \
//     --dpr 2 --w 1440 --h 810 --wait 0 --timeout 280 --script tools/scripts/office-views.mjs --out tools/out/<you>/x.png & done; wait
//
// Writes <view>.png beside --out. OP2_VIEWS=06-garage,07-alley shoots only those; OP2_AT="name:x,y,z,tx,ty,tz,fov;..." shoots from
// anywhere instead; OP2_QUALITY=0..3 picks the preset (default 2,
// High); OP2_JPG=1 writes small JPEGs; OP2_EVAL=<js> runs in the page first (`r` is the renderer); OP2_BENCH=1 also times each view.
//
// The bench draws one still frame over and over with a GPU sync at each end. It takes the best of several rounds, so load from
// other programs matters less, and gives the median and p95 of single synced frames as well.
// `gpu` is the lower quartile of the GPU's own timer. The canvas is capped at the preset's pixel budget, so --dpr changes nothing here.
import { join } from 'node:path';

// name, camera x y z, target x y z, vertical field of view
export const NIGHT = [
  ['01-fountain', 10.6, 1.25, 38, 3.5, 3.6, 22, 61],
  ['02-reception', 5, 1.54, 14.9, 5, 1.58, 5, 57],
  ['03-rack', -15.9, 1.56, -6.8, -23, 1.37, -10.5, 62],
  ['04-open', 11.15, 6, 16.9, 11, 5.93, 4.8, 60],
  ['05-meeting', -5.3, 5.92, 6.9, -9.7, 5.55, 2.95, 63],
  ['06-garage', 43, 1.48, 17, 59, 1.55, 0, 60],
  ['07-alley', 34, 1.43, 6, 34, 4, -11, 58],
  ['08-bridge', 29.2, 5.83, -10, 41, 5.94, -10, 66],
  ['09-street', -24, 1.55, 52, 7, 3.6, 35, 55],
  ['10-director', -17.7, 5.85, -7.3, -21.2, 5.62, -13.4, 59],
  ['11-hall', -23.6, 1.45, -4.3, 5, 1.68, -4, 58],
  ['12-break', -26.4, 1.6, 15.8, -19, 1.42, 6, 59],
];
export const DAY = [
  ['13-garden', 18.5, 1.72, 40, 2, 3.6, 21, 57],
  ['14-workday', 25.6, 6.37, 15.6, 11, 5.75, 6, 58],
  ['15-exit', 2, 1.7, 7, 7, 1.7, 17, 59],
  ['16-drive', 48, 1.35, 23, 59, 1.7, 10, 60],
  ['17-tower', 34.4, 1.62, 16, 33.3, 6, -10, 57],
  ['18-stairs', -2, 1.47, -6.35, -2, 4, -15, 63],
];

/** Runs in the page. */
async function bench(frames) {
  const r = window.__op2.ctx.render, gl = r.renderer.getContext(), px = new Uint8Array(4);
  const fbo = window.__benchFbo ??= (() => {
    const f = gl.createFramebuffer(), b = gl.createRenderbuffer(), keep = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.bindRenderbuffer(gl.RENDERBUFFER, b);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, b);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, keep);
    return f;
  })();
  // gl.finish() is only a flush in Chrome. Reading a pixel back waits, but only for a clear queued behind the work.
  const sync = () => {
    const keep = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const mask = gl.getParameter(gl.COLOR_WRITEMASK), scissor = gl.isEnabled(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.colorMask(true, true, true, true);
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    gl.colorMask(...mask);
    gl.bindFramebuffer(gl.FRAMEBUFFER, keep);
  };
  let best = Infinity;
  for (let round = 0; round < 5; round++) {
    sync();
    const t = performance.now();
    for (let i = 0; i < 10; i++) r.render();
    sync();
    best = Math.min(best, (performance.now() - t) / 10);
  }
  const each = [];
  for (let i = 0; i < frames; i++) { const t = performance.now(); r.render(); sync(); each.push(performance.now() - t); }
  each.sort((a, b) => a - b);
  const ms = v => Math.round(v * 100) / 100;
  // The GPU's own clock, where the browser gives it: the steadiest number of the four.
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), gpu = [];
  for (let i = 0; ext && i < frames; i++) {
    const q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    r.render();
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    gl.flush();
    while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) await new Promise(f => setTimeout(f, 0));
    if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
    gl.deleteQuery(q);
  }
  gpu.sort((a, b) => a - b);
  return { gpu: Math.round((gpu[gpu.length >> 2] ?? 0) * 1000) / 1000, best: ms(best), median: ms(each[frames >> 1]), p95: ms(each[Math.floor(frames * 0.95)]), draws: r.drawCalls(), tris: r.triangles() };
}

export async function before(page) {
  const quality = Number(process.env.OP2_QUALITY ?? 2);
  await page.addInitScript(q => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: q, autoQuality: false }));
  }, quality);
  if (process.env.OP2_BENCH) await (await import('./lib/glmem.mjs')).inject(page);
}

export default async function views(page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.view, null, { timeout: 240000 });
  const day = new URL(page.url()).searchParams.get('time') === 'day';
  const only = process.env.OP2_VIEWS?.split(',');
  const out = { report: await page.evaluate(() => { window.__op2.ctx.render.dynamicResolution.enabled = false; return window.__op2.world.report; }), views: {} };
  if (process.env.OP2_EVAL) await page.evaluate(`(r => { ${process.env.OP2_EVAL} })(window.__op2.ctx.render)`);
  if (process.env.OP2_BENCH) out.memory = await (await import('./lib/glmem.mjs')).sample(page);
  const own = process.env.OP2_AT?.split(';').filter(Boolean).map(v => { const [name, at] = v.split(':'); return [name, ...at.split(',').map(Number)]; });
  for (const [name, x, y, z, tx, ty, tz, fov = 60] of own ?? (day ? DAY : NIGHT)) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(([x, y, z, tx, ty, tz, fov]) => {
      const c = window.__op2.ctx.render.camera;
      c.fov = fov;
      c.updateProjectionMatrix();
      c.position.set(x, y, z);
      c.lookAt(tx, ty, tz);
    }, [x, y, z, tx, ty, tz, fov]);
    await sleep(Number(process.env.OP2_SETTLE ?? 700));
    const jpg = process.env.OP2_JPG;
    await page.screenshot({ path: join(outDir, `${name}.${jpg ? 'jpg' : 'png'}`), ...(jpg ? { type: 'jpeg', quality: 88 } : {}) });
    out.views[name] = process.env.OP2_BENCH ? await page.evaluate(bench, 60) : true;
  }
  return out;
}

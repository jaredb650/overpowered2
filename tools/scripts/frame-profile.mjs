// Where a frame's CPU time goes in a live fight: V8's sampling profiler over a bot's run, by function (self), by file and by
// system (inclusive, from the frame's own top-level calls), plus the work time per frame and the GPU's time for the whole frame.
//
//   PROF_SCENARIO=office PROF_SECONDS=40 node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1" \
//     --wait 0 --timeout 300 --dpr 2 --w 1440 --h 900 --script tools/scripts/frame-profile.mjs --out tools/out/<you>/prof.png
//
// PROF_SCENARIO (tools/scripts/lib/solo-scenarios.mjs), PROF_SECONDS, PROF_TOP (rows a table), PROF_LABEL (file name),
// PROF_GUNS (comma list, changed every 3 s), PROF_SLOW (how many of the slowest frames to break down),
// PROF_CROWD (keep at least this many men alive), PROF_SEED, PROF_WARM (seconds of fight before the recording).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mulberry32 } from './lib/steady.mjs';
import { SCENARIOS } from './lib/solo-scenarios.mjs';

const env = process.env, scenario = SCENARIOS[env.PROF_SCENARIO ?? 'office'];
/** Notes every program linked: when, and what its shaders say they are. */
function watchLinks() {
  const links = window.__links = [], proto = WebGL2RenderingContext.prototype, link = proto.linkProgram;
  proto.linkProgram = function (program) {
    let what = '';
    try {
      const src = (this.getAttachedShaders(program) || []).map(sh => this.getShaderSource(sh) || '');
      const defs = [...new Set(src.join('\n').match(/#define\s+(USE_\w+|OP2?_\w+|STANDARD|PHYSICAL|FLAT_SHADED|DOUBLE_SIDED|FLIP_SIDED|SHADER_NAME \S+|NUM_POINT_LIGHTS \d+|NUM_DIR_LIGHTS \d+|OPAQUE)\b/g) || [])].map(d => d.slice(8));
      what = defs.join(' ') + ' len ' + src.map(x => x.length);
    } catch { /* lost */ }
    links.push([performance.now(), what, window.__drawing ?? '']);
    return link.call(this, program);
  };
}
export const before = async page => {
  await page.addInitScript(`(${watchLinks})();`);
  await page.addInitScript(`Math.random = (${mulberry32})(${Number(env.PROF_SEED ?? 1)});`);
  await page.addInitScript(() => { localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0, quality: 2, autoQuality: false })); localStorage.setItem('op2.played.v1', '1'); });
};
const r2 = v => Math.round(v * 100) / 100;

export default async function (page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 200000 });
  if (scenario.setup) await page.evaluate(`window.__solo = { memo: {} }; (${scenario.setup})(window.__op2.ctx, window.__op2.game)`);
  await page.evaluate(([src, crowd, guns]) => {
    const { ctx, game } = window.__op2, bot = src ? (0, eval)(`(${src})`) : null, memo = window.__solo?.memo ?? {};
    ctx.player.modifiers.invulnerable = true;
    const gl = ctx.render.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const f = window.__f = { cpu: [], gpu: [], calls: [], tris: [], alive: [], on: false, ext: !!ext };
    const frame = game.frame.bind(game), open = [];
    game.frame = (...a) => {
      const q = f.on && ext && open.length < 8 ? gl.createQuery() : null;
      if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      const t = performance.now();
      try { return frame(...a); } finally {
        if (f.on) f.cpu.push(performance.now() - t);
        if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); open.push(q); }
        while (open.length && gl.getQueryParameter(open[0], gl.QUERY_RESULT_AVAILABLE)) { const d = open.shift(); f.gpu.push(gl.getQueryParameter(d, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(d); }
      }
    };
    let n = 0;
    if (guns) { ctx.weapons.modifiers.bottomlessMag = true; guns = guns.filter(g => { try { ctx.weapons.give(g); return true; } catch { return false; } }); }
    const tick = () => {
      requestAnimationFrame(tick);
      if (bot) try { bot(ctx, game, n, memo); } catch { /* goes on */ }
      if (guns && n % 180 === 0) ctx.weapons.switchTo(guns[(n / 180) % guns.length]);
      if (crowd && n % 60 === 0) for (let i = 0; ctx.enemies.alive.length < crowd && i < 6; i++) { const s = ctx.world.spawnPoints; ctx.enemies.spawn('trooper', s[(n / 60 + i) % s.length | 0].position); }
      if (f.on) { f.calls.push(ctx.render.lastCalls ?? 0); f.tris.push(ctx.render.lastTriangles ?? 0); f.alive.push(ctx.enemies.alive.length); }
      n++;
    };
    requestAnimationFrame(tick);
  }, [scenario.bot ? String(scenario.bot) : null, Number(env.PROF_CROWD ?? 0), env.PROF_GUNS ? env.PROF_GUNS.split(',') : null]);
  const linked0 = await page.evaluate(() => {
    const r = window.__op2.ctx.render, gl = r.renderer, dc = gl.renderBufferDirect.bind(gl);
    // What was being drawn as a program is linked in play.
    gl.renderBufferDirect = (cam, scene, g, m, ob, grp) => { let nm = ob.name; for (let q = ob; q && !nm; q = q.parent) nm = q.name; window.__drawing = `${ob.type}${ob.isInstancedMesh ? '#' : ''}${ob.instanceColor ? 'c' : ''}|${nm}|${m.name || m.type}|${r.listMode}|attrs ${Object.keys(g.attributes)}`; try { return dc(cam, scene, g, m, ob, grp); } finally { window.__drawing = ''; } };
    return window.__links.length;
  });
  await sleep(Number(env.PROF_WARM ?? 10) * 1000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
  await page.evaluate(() => { window.__f.on = true; });
  await cdp.send('Profiler.start');
  await sleep(Number(env.PROF_SECONDS ?? 40) * 1000);
  const { profile } = await cdp.send('Profiler.stop');
  const f = await page.evaluate(() => { window.__f.on = false; return window.__f; });
  const nodes = new Map(profile.nodes.map(n => [n.id, { ...n, self: 0, parent: null }]));
  for (const n of nodes.values()) for (const c of n.children ?? []) nodes.get(c).parent = n;
  profile.samples.forEach((id, i) => { nodes.get(id).self += (profile.timeDeltas[i] ?? 0) / 1000; });
  const file = n => n.callFrame.url.replace(/[?#].*$/, '').replace(/^https?:\/\/[^/]+\//, '').replace(/^node_modules\/\.vite\/deps\//, 'dep/');
  const name = n => `${n.callFrame.functionName || '(anon)'} ${file(n)}:${n.callFrame.lineNumber + 1}`;
  const self = new Map(), files = new Map(), incl = new Map(), add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
  for (const n of nodes.values()) {
    if (!n.self) continue;
    add(self, name(n), n.self); add(files, file(n) || n.callFrame.functionName, n.self);
    const seen = new Set();
    for (let p = n; p; p = p.parent) { const k = name(p); if (!seen.has(k)) { seen.add(k); add(incl, k, n.self); } }
  }
  const frames = f.cpu.length, top = (m, n = Number(env.PROF_TOP ?? 45)) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / frames).toFixed(3)} ${k}`);
  const q = list => { const s = [...list].sort((a, b) => a - b), at = p => r2(s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0); return { mean: r2(s.reduce((a, b) => a + b, 0) / (s.length || 1)), p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) }; };
  // The slowest frames: runs of samples under the frame's wrapper, each by what it spent its time in (inclusive, source functions only).
  const under = new Map(); const inFrame = n => { if (!n) return false; let v = under.get(n.id); if (v === undefined) under.set(n.id, v = n.callFrame.functionName === 'game.frame' || inFrame(n.parent)); return v; };
  const runs = []; let run = null, clock = 0;
  profile.samples.forEach((id, i) => { const n = nodes.get(id), dt = (profile.timeDeltas[i] ?? 0) / 1000; clock += dt; if (inFrame(n)) { run ??= { at: clock, ms: 0, list: [] }; run.ms += dt; run.list.push([n, dt]); } else if (run) { runs.push(run); run = null; } });
  const slow = runs.sort((a, b) => b.ms - a.ms).slice(0, Number(env.PROF_SLOW ?? 12)).map(({ at, ms, list }) => {
    const by = new Map();
    for (const [n, dt] of list) { const seen = new Set(); for (let q = n; q; q = q.parent) { const k = name(q); if (!seen.has(k)) { seen.add(k); by.set(k, (by.get(k) ?? 0) + dt); } } }
    return { atS: r2(at / 1000), ms: r2(ms), top: [...by].filter(([k]) => !/game\.frame|Game\.ts|capture\.ts|\(root\)|\(anon\) :/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => `${v.toFixed(1)} ${k}`) };
  });
  // What the frames over the budget have in common: time by function in frames over 12 ms, less what the same function takes in a middling one.
  // Every frame over PROF_OVER ms (default 14) together: which functions of ours they spent it in, by itself and with what they call.
  const over = runs.filter(r => r.ms > Number(env.PROF_OVER ?? 14)), oSelf = new Map(), oIncl = new Map();
  for (const { list } of over) for (const [n, dt] of list) { add(oSelf, name(n), dt); const seen = new Set(); for (let q = n; q; q = q.parent) { const k = name(q); if (!seen.has(k)) { seen.add(k); add(oIncl, k, dt); } } }
  const share = (m, c) => [...m].filter(([k]) => /src\//.test(k)).sort((a, b) => b[1] - a[1]).slice(0, c).map(([k, v]) => `${(v / Math.max(1, over.length)).toFixed(2)} ${k}`);
  const heavy = { frames: over.length, of: runs.length, self: share(oSelf, 45), inclusive: share(oIncl, 110) };
  const links = await page.evaluate(n => window.__links.slice(n), linked0);
  const out = { heavy, links, slow, frames, cpuMs: q(f.cpu), gpuMs: q(f.gpu), calls: q(f.calls), tris: q(f.tris), alive: q(f.alive), self: top(self), files: top(files), inclusive: top(incl, 110) };
  writeFileSync(join(outDir, `prof.${env.PROF_LABEL ?? 'run'}.json`), JSON.stringify(out, null, 1));
  return { frames, cpuMs: out.cpuMs, gpuMs: out.gpuMs, calls: out.calls, tris: out.tris };
}

// What does one more round cost? The same rounds into the same standing men on the Test Range, frames stepped by hand, so two builds can
// be compared hit for hit: the time of each frame with a hit in it and of the nine after, and the graphics calls that wait for an answer.
//   COST_MEN=6 COST_ROUNDS=40 node tools/shot.mjs --port <yours> --url "/?map=range&contract=outpost&autostart=1&dev=1" --wait 0 --timeout 600 \
//     --script tools/scripts/hit-cost.mjs --out tools/out/<you>/cost.png
// COST_PROFILE=1 adds where the slow frames' time goes, by function. COST_GUNS (comma list), COST_ARCH, COST_DIST (metres).
import { mulberry32 } from './lib/steady.mjs';
const env = process.env;
export async function before(page) {
  await page.addInitScript(`Math.random = (${mulberry32})(7);`);
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false, music: 0 }));
    const w = window.__asks = { n: {}, on: false }, P = WebGL2RenderingContext.prototype;
    for (const k of ['getBufferSubData', 'clientWaitSync', 'getProgramParameter', 'getProgramInfoLog', 'getShaderParameter', 'getShaderInfoLog', 'getParameter', 'getError', 'readPixels', 'getActiveUniform', 'linkProgram']) {
      const f = P[k]; P[k] = function (...a) { if (w.on) w.n[k] = (w.n[k] ?? 0) + 1; return f.apply(this, a); };
    }
  });
}
export default async function (page) {
  const cdp = env.COST_PROFILE ? await page.context().newCDPSession(page) : null;
  await page.waitForFunction(() => window.__op2?.game.state === 'playing' && !!window.__lab, null, { timeout: 125000 });
  if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
  const out = await page.evaluate(async o => {
    const { ctx, game } = window.__op2, lab = window.__lab, p = ctx.player, V = p.eye.constructor, w = window.__asks;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time); game.frame = ctx.time.tick = () => {};
    lab.settings.overlay = lab.settings.progression = false; p.modifiers.invulnerable = true; ctx.weapons.modifiers.bottomlessMag = true;
    let hits = 0; ctx.events.on('enemy:hit', () => { hits++; });
    const spans = [], step = () => { tick(1 / 60); const t = performance.now(); frame(true); const d = performance.now() - t; spans.push([t, d, w.on]); return d; };
    const q = (l, f) => { const s = [...l].sort((a, b) => a - b); return +(s[Math.floor((s.length - 1) * f)] ?? 0).toFixed(1); }, rows = [];
    for (const gun of o.guns) {
      try { ctx.weapons.give(gun); ctx.weapons.switchTo(gun); } catch (e) { rows.push([gun, String(e)]); continue; }
      const on = [], after = [], idle = []; hits = 0; w.n = {};
      for (let k = 0; k < o.men; k++) {
        ctx.enemies.reset(); lab.spawner.clearBodies(); p.teleport(new V(0, 0.1, 9), 0);
        const e = lab.spawner.place(o.arch, new V(0, 0, 9 - o.dist), 'off'); e.health = 1e5; if ('maxHealth' in e) e.maxHealth = 1e5;
        for (let i = 0; i < 40; i++) step(); for (let i = 0; i < 20; i++) idle.push(step());
        w.on = true;
        for (let r = 0, since = 99; r < o.rounds * 10; r++) {
          const n = Math.floor(r / 10), bone = e.char.bones[[2, 1, 2, 0][n % 4]], t = new V((n * 0.7548 % 1 - 0.5) * 0.26, (n * 0.5698 % 1) * 0.2, 0).applyMatrix4(bone.matrixWorld).sub(p.eye);
          p.yaw = Math.atan2(-t.x, -t.z); p.pitch = Math.atan2(t.y, Math.hypot(t.x, t.z)); ctx.input.simulate('fire', r % 10 < 2);
          const was = hits, ms = step(); if (hits > was) { on.push(ms); since = 0; } else if (++since < 10) after.push(ms);
          if (r % 60 === 59) await new Promise(f => setTimeout(f));
        }
        w.on = false; ctx.input.simulate('fire', false);
      }
      rows.push(`${gun}: hits ${hits} | still ${q(idle, 0.5)} | hit frame p50 ${q(on, 0.5)} p95 ${q(on, 0.95)} worst ${q(on, 1)} | after p50 ${q(after, 0.5)} p95 ${q(after, 0.95)} worst ${q(after, 1)} | asks ${JSON.stringify(w.n)}`);
    }
    return { rows, spans, now: performance.now() };
  }, { guns: (env.COST_GUNS ?? 'harrow,gimlet,shotgun,ultramag,smg').split(','), men: Number(env.COST_MEN ?? 5), rounds: Number(env.COST_ROUNDS ?? 30), arch: env.COST_ARCH ?? 'trooper', dist: Number(env.COST_DIST ?? 5) });
  const { rows, spans } = out;
  if (!cdp) return { rows };
  // Self and inclusive time by function in the frames over 8 ms with firing going on, per such frame.
  const { profile: f } = await cdp.send('Profiler.stop'), nodes = new Map(f.nodes.map(n => [n.id, n])), up = new Map(); for (const n of f.nodes) for (const c of n.children ?? []) up.set(c, n.id);
  const heavy = spans.filter(x => x[2] && x[1] > 8), self = {}, all = {}; let t = f.startTime, i = 0;
  const zero = f.endTime / 1000 - out.now; const name = n => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/').split('?')[0]}:${n.callFrame.lineNumber + 1}`;
  for (let k = 0; k < f.samples.length; k++) {
    t += f.timeDeltas[k]; const ms = t / 1000 - zero, d = (f.timeDeltas[k + 1] ?? 0) / 1000; while (i < heavy.length && ms > heavy[i][0] + heavy[i][1]) i++;
    if (i >= heavy.length) break; if (ms < heavy[i][0]) continue;
    const seen = new Set(); for (let id = f.samples[k], first = true; id; id = up.get(id), first = false) { const nm = name(nodes.get(id)); if (first) self[nm] = (self[nm] ?? 0) + d; if (!seen.has(nm)) { seen.add(nm); all[nm] = (all[nm] ?? 0) + d; } }
  }
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / heavy.length).toFixed(2)} ms ${k}`);
  return { rows, heavyFrames: heavy.length, meanMs: +(heavy.reduce((a, x) => a + x[1], 0) / heavy.length).toFixed(1), self: top(self, 34), inclusive: top(all, 75) };
}

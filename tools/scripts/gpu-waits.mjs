// How often, and for how long, does the page stop to hear from the graphics process in a fight? Calls that need an answer (readbacks, link
// states, parameters) wait for everything queued before them, so on a machine that is busy making a shader one call costs what the shader costs.
// Counts them by name once play has begun, with the page's own frame times. WAITS_BUSY=<lines> gives the graphics process a shader of that length to
// chew on after a hit; WAITS_TOUGH=<x> multiplies the men's health; WAITS_GUNS is a comma list.
//   WAITS_SECONDS=25 node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1" --wait 0 --script tools/scripts/gpu-waits.mjs --out ...
import { mulberry32 } from './lib/steady.mjs';
import { SCENARIOS } from './lib/solo-scenarios.mjs';
const env = process.env;
export async function before(page) {
  await page.addInitScript(`Math.random = (${mulberry32})(1);`);
  await page.addInitScript(q => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0, quality: q, autoQuality: false })); localStorage.setItem('op2.played.v1', '1');
    const w = window.__waits = { on: false, calls: {}, frames: [], long: [] }, P = WebGL2RenderingContext.prototype;
    for (const k of ['getBufferSubData', 'clientWaitSync', 'getSyncParameter', 'getProgramParameter', 'getProgramInfoLog', 'getShaderParameter', 'getShaderInfoLog', 'getParameter', 'getError', 'readPixels', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation', 'checkFramebufferStatus', 'finish', 'linkProgram', 'compileShader']) {
      const f = P[k]; P[k] = function (...a) { if (!w.on) return f.apply(this, a); const t = performance.now(); try { return f.apply(this, a); } finally { const d = performance.now() - t, c = w.calls[k] ??= { n: 0, ms: 0, worst: 0 }; c.n++; c.ms += d; if (d > c.worst) c.worst = d; } };
    }
  }, Number(env.WAITS_QUALITY ?? 2));
}
export default async function (page, { sleep }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 200000 });
  await page.evaluate(([src, busy, tough, only]) => {
    const { ctx, game } = window.__op2, bot = (0, eval)(`(${src})`), w = window.__waits, gl = ctx.render.renderer.getContext(), frame = game.frame.bind(game);
    ctx.player.modifiers.invulnerable = true; ctx.weapons.modifiers.bottomlessMag = true; w.hits = 0;
    const guns = (only ? only.split(',') : ['shotgun', 'harrow', 'judge', 'ultramag', 'gimlet']).filter(g => { try { ctx.weapons.give(g); return true; } catch { return false; } });
    let owed = false, k = 0;
    ctx.events.on('enemy:hit', () => { w.hits++; owed = true; });
    game.frame = (...a) => {
      const t = performance.now(); try { return frame(...a); } finally {
        if (w.on) w.frames.push(performance.now() - t);
        // What a Mac does at a first kill: a thing is drawn with a program never used before, and the graphics process stands still until it
        // is built. Nobody asks for the answer, so the page need not know. New text each time, or it is remembered.
        if (busy && owed && t - (w.last ?? 0) > 500) {
          w.last = t; w.jobs = (w.jobs ?? 0) + 1; const on = w.on; w.on = false; k++;
          const sh = (type, text) => { const x = gl.createShader(type); gl.shaderSource(x, `#version 300 es\nprecision highp float;${text}`); gl.compileShader(x); return x; };
          let body = ''; for (let i = 0; i < busy; i++) body += `a+=sin(a*${i}.${k}1+b.x)*b.y;b=b.yx+a*${k}.${i};`;
          const p = gl.createProgram(), old = gl.getParameter(gl.CURRENT_PROGRAM), box = gl.getParameter(gl.VIEWPORT);
          gl.attachShader(p, sh(gl.VERTEX_SHADER, 'void main(){gl_Position=vec4(2.);gl_PointSize=1.;}')); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `out vec4 c;void main(){float a=1.;vec2 b=gl_FragCoord.xy;${body}c=vec4(a,b,1.);}`));
          gl.linkProgram(p); gl.useProgram(p); gl.drawArrays(gl.POINTS, 0, 1); gl.useProgram(old); gl.viewport(...box); gl.flush(); w.on = on;
        }
        owed = false;
      }
    };
    const sq = ctx.render.shaders; if (sq) { const st = sq.start.bind(sq), m = w.made = { n: 0, ms: 0, worst: 0, what: {} }; sq.start = target => { const l = sq.asked, t = performance.now(), was = sq.made; for (const q of l) { let nm = q.object.name; for (let o = q.object; o && !nm; o = o.parent) nm = o.name; const key = `${q.material.name || q.material.type} on ${nm || q.object.type}`; m.what[key] = (m.what[key] ?? 0) + 1; } st(target); const d = performance.now() - t; if (sq.made > was) { m.n += sq.made - was; m.ms += d; m.worst = Math.max(m.worst, d); } }; }
    let n = 0; const memo = {}, seen = new WeakSet(); const tick = () => { requestAnimationFrame(tick); try { bot(ctx, game, n, memo); } catch { /* on */ }
      if (tough) for (const e of ctx.enemies.alive) if (!seen.has(e)) { seen.add(e); e.health *= tough; if ('maxHealth' in e) e.maxHealth *= tough; }
      if (n % 180 === 0) ctx.weapons.switchTo(guns[(n / 180) % guns.length]); if (n % 50 === 0 && ctx.enemies.alive.length < 9) { const p = ctx.player.position, a = Math.random() * 6.28; try { ctx.enemies.spawn('trooper', p.clone().set(p.x + Math.cos(a) * 5, p.y, p.z + Math.sin(a) * 5)); } catch { /* full */ } } n++; }; requestAnimationFrame(tick);
  }, [String(SCENARIOS.office.bot), Number(env.WAITS_BUSY ?? 0), Number(env.WAITS_TOUGH ?? 0), env.WAITS_GUNS ?? '']);
  await sleep(4000); await page.evaluate(() => { window.__waits.on = true; }); await sleep(Number(env.WAITS_SECONDS ?? 25) * 1000);
  return page.evaluate(() => { const w = window.__waits; w.on = false; const s = [...w.frames].sort((a, b) => a - b), q = f => +s[Math.floor((s.length - 1) * f)].toFixed(1), hp = window.__op2.ctx.enemies.alive.map(e => Math.round(e.health)); return { line: `frames ${s.length} p50 ${q(0.5)} p95 ${q(0.95)} p99 ${q(0.99)} worst ${q(1)} over20 ${s.filter(x => x > 20).length} over50 ${s.filter(x => x > 50).length} hits ${w.hits} jobs ${w.jobs ?? 0} shaders made ${w.made?.n} in ${w.made?.ms.toFixed(1)} ms, worst ${w.made?.worst.toFixed(1)} hp ${hp}`, calls: Object.entries(w.calls).sort((a, b) => b[1].ms - a[1].ms).slice(0, 4).map(([k, c]) => `${k} ${c.n}x ${c.ms.toFixed(0)}ms worst ${c.worst.toFixed(1)}`), what: Object.entries(w.made?.what ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 14).map(x => x.join(' x')) }; });
}

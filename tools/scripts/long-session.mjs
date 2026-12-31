// A long session in a few minutes: men are spawned round the player and killed with a rotation of guns on a fixed clock, frames
// stepped as fast as the machine goes, and every LONG_STEP kills the scene is counted: draws by owner, triangles, geometries and
// textures the renderer holds, and the frame's own CPU time standing still. Answers "what piles up?".
//
//   LONG_KILLS=200 node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1" --wait 0 --timeout 900 \
//     --dpr 2 --w 1440 --h 900 --script tools/scripts/long-session.mjs --out tools/out/<you>/long.png
//
// LONG_GUNS (comma list), LONG_KILLS, LONG_STEP (kills between counts), LONG_SEED, LONG_QUALITY (0..3), LONG_WHO=1: list the geometry's
// makers (a stack for every BufferGeometry the renderer still holds at the end, grouped).
import { mulberry32 } from './lib/steady.mjs';
const env = process.env;
export async function before(page) {
  await page.addInitScript(`Math.random = (${mulberry32})(${Number(env.LONG_SEED ?? 1)});`);
  await page.addInitScript(q => { localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0, quality: q, autoQuality: false })); localStorage.setItem('op2.played.v1', '1'); }, Number(env.LONG_QUALITY ?? 2));
}
export default async function (page) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 200000 });
  const result = await page.evaluate(async o => {
    const { ctx, game } = window.__op2, p = ctx.player, V = p.eye.constructor, r = ctx.render, gl = r.renderer;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    ctx.waves.update = () => {};
    p.modifiers.invulnerable = true;
    ctx.weapons.modifiers.bottomlessMag = true;
    const guns = o.guns.filter(g => { try { ctx.weapons.give(g); return true; } catch { return false; } });
    const spots = [[5, 0, 12], [-9, 0, 12], [8, 4.4, 6], [-16, 0, -4], [25, 4.4, 15]];
    let kills = 0, n = 0; ctx.events.on('enemy:killed', () => { kills++; });
    const errors = [], counts = [];
    // LONG_WHO: which mesh each geometry the renderer took was first drawn by, and whether it was ever let go.
    const made = new Map();
    if (o.who) {
      const dc = gl.renderBufferDirect.bind(gl);
      gl.renderBufferDirect = (cam, scene, g, m, ob, grp) => {
        if (!made.has(g)) { let nm = ob.name; for (let q = ob; q && !nm; q = q.parent) nm = q.name; made.set(g, `${ob.type}|${(nm || '').replace(/[\d-]+/g, '*').slice(0, 30)}|${m.name || m.type}|${Object.keys(g.attributes).join(',').slice(0, 60)}`); g.addEventListener('dispose', () => made.delete(g)); }
        return dc(cam, scene, g, m, ob, grp);
      };
    }
    const step = draw => { try { tick(1 / 60); frame(draw); } catch (e) { errors.push(String(e.stack).slice(0, 300)); } n++; };
    const breathe = () => new Promise(f => setTimeout(f));
    const count = async () => {
      const at = p.position.clone(), yaw = p.yaw;
      // Wide view over the first killing floor, the same each time.
      ctx.input.simulate('fire', false);
      for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
      for (let i = 0; i < 90; i++) { step(i % 8 === 0); if (i % 30 === 0) await breathe(); }
      p.teleport(new V(5, 0.1, 15.5), 0); p.pitch = -0.12;
      for (let i = 0; i < 30; i++) step(true);
      const who = {}, seen = new Set(), dc = gl.renderBufferDirect.bind(gl);
      gl.renderBufferDirect = (cam, scene, g, m, ob, grp) => {
        let name = ob.name || ''; for (let q = ob; q && !name; q = q.parent) name = q.name || '';
        const k = `${ob.type}${ob.isInstancedMesh ? '#' + (ob.count > 1 ? 'n' : '1') : ''}|${name.replace(/[\d-]+/g, '*').slice(0, 28)}|${m.name || m.type}${cam.isOrthographicCamera ? '|shadow' : ''}`;
        const w = who[k] ??= [0, 0]; w[0]++; w[1] += ((g.index ?? g.attributes.position)?.count ?? 0) / 3 * (ob.isInstancedMesh ? ob.count : 1);
        return dc(cam, scene, g, m, ob, grp);
      };
      step(true); gl.renderBufferDirect = dc;
      const ts = []; for (let i = 0; i < 60; i++) { const t = performance.now(); step(true); ts.push(performance.now() - t); if (i % 20 === 0) await breathe(); }
      ts.sort((a, b) => a - b);
      let objects = 0, vis = 0; r.scene.traverse(x => { objects++; }); r.scene.traverseVisible(() => { vis++; });
      counts.push({ kills, frame: n, cpu: +ts[30].toFixed(2), p95: +ts[57].toFixed(2), calls: r.lastCalls ?? gl.info.render.calls, tris: Math.round((r.lastTriangles ?? 0) / 1e4) / 100, geo: gl.info.memory.geometries, tex: gl.info.memory.textures,
        objects, vis, colliders: ctx.physics.world.colliders.len(), bodies: ctx.physics.world.bodies.len(), gore: ctx.gore.stats?.(),
        who: Object.entries(who).sort((a, b) => b[1][0] - a[1][0]).slice(0, 26).map(([k, v]) => `${v[0]} ${Math.round(v[1] / 1000)}k ${k}`) });
      p.teleport(at, yaw);
    };
    const men = () => ctx.enemies.alive;
    await count();
    let next = o.step, spot = 0, since = 0;
    while (kills < o.kills && n < o.kills * 220) {
      if (n % 1500 === 0) { const s = spots[spot++ % spots.length]; p.teleport(new V(s[0], s[1] + 0.1, s[2]), 0); }
      if (n % 40 === 0 && men().length < 8) { const a = Math.random() * 6.28, d = 3 + Math.random() * 6, q = p.position; const id = ['trooper', 'trooper', 'gunner', 'riot', 'husk'][Math.floor(Math.random() * 5)]; const at = new V(q.x + Math.cos(a) * d, q.y, q.z + Math.sin(a) * d); const node = new V(); if (ctx.world.nav?.nearest?.(at, 3, node) !== false) try { ctx.enemies.spawn(id, node.lengthSq() ? node : at); } catch (e) { errors.push(String(e)); } }
      if (n % 300 === 0) ctx.weapons.switchTo(guns[(n / 300) % guns.length]);
      let best = null, bd = 1e9; for (const e of men()) { const d = e.position.distanceToSquared(p.eye); if (d < bd) { bd = d; best = e; } }
      if (best) { const b = best.char.bones[[2, 4, 11, 5, 1][Math.floor(n / 37) % 5]] ?? best.char.root; const t = new V().setFromMatrixPosition(b.matrixWorld).sub(p.eye); p.yaw = Math.atan2(-t.x, -t.z); p.pitch = Math.atan2(t.y, Math.hypot(t.x, t.z)); }
      ctx.input.simulate('fire', n % 16 < 9);
      step(n % 6 === 0);
      if (n % 60 === 0) await breathe();
      if (kills >= next) { next += o.step; await count(); }
      if (errors.length > 5) break;
      since++;
    }
    await count();
window.__still = async (frames, draw = true) => {
      // The game's own time and the graphics card's, apart: the queue is emptied after every frame, outside the clock.
      const g = gl.getContext(), px = new Uint8Array(4), cpu = [], gpu = [];
      for (let i = 0; i < frames; i++) { const t = performance.now(); step(draw); const u = performance.now(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); const v = performance.now(); if (i > 10) { cpu.push(u - t); gpu.push(v - u); } if (i % 25 === 0) await breathe(); }
      const q = (l, f) => { const s = [...l].sort((x, y) => x - y); return +s[Math.floor(s.length * f)].toFixed(2); };
      return { cpu: q(cpu, 0.5), cpuLow: q(cpu, 0.1), wait: q(gpu, 0.5), waitLow: q(gpu, 0.1) };
    };
    p.teleport(new V(5, 0.1, 15.5), 0); p.pitch = -0.12;
    const held = {};
    const geos = new Set(); r.scene.traverse(x => { if (x.geometry && !geos.has(x.geometry)) { geos.add(x.geometry); let nm = x.name; for (let q = x; q && !nm; q = q.parent) nm = q.name; const k = `${x.type}|${(nm || '').replace(/[\d-]+/g, '*').slice(0, 26)}|${Array.isArray(x.material) ? 'multi' : x.material?.name || x.material?.type}|${x.visible ? 'v' : 'h'}`; held[k] = (held[k] ?? 0) + 1; } });
    const loose = {}; for (const [g, k] of made) { const kk = (geos.has(g) ? 'scene ' : 'LOOSE ') + k; loose[kk] = (loose[kk] ?? 0) + 1; }
    const makers = Object.entries(loose).sort((a, b) => b[1] - a[1]).slice(0, 50);
    return { makers, errors, guns, counts, inScene: geos.size, held: Object.entries(held).sort((a, b) => b[1] - a[1]).slice(0, 40) };
  }, { guns: (env.LONG_GUNS ?? 'shotgun,harrow,smg,judge,sword,rocket,ultramag,gimlet').split(','), who: env.LONG_WHO === '1', kills: Number(env.LONG_KILLS ?? 120), step: Number(env.LONG_STEP ?? 40) });
  // LONG_PROOF=<views>: the same frozen moment drawn with everything (cull off) and with hidden things left out, from many places in
  // the building. `noise` is two pictures with it off: what the frame's own noise changes. Pictures of the worst go beside --out.
  if (env.LONG_PROOF) {
    result.proof = await page.evaluate(async views => {
      const { ctx } = window.__op2, r = ctx.render, gl = r.renderer.getContext(), p = ctx.player, V = p.eye.constructor;
      const real = { t: ctx.time.realElapsed, d: ctx.time.realDt, w: ctx.time.dt };
      const nav = ctx.world.nav, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, bytes = () => { const b = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
      const cam = r.camera, rows = [];
      const shot = async on => { r.passes.hide = r.passes.shade = on; for (let i = 0; i < 26; i++) { r.render(); gl.finish(); if (i % 4 === 0) await new Promise(f => setTimeout(f, 3)); } r.render(); return bytes(); };
      const diff = (a, b) => { let n = 0, top = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (d > 8) n++; if (d > top) top = d; } return [n, top]; };
      Object.defineProperty(ctx.time, 'realDt', { configurable: true, get: () => 0 }); Object.defineProperty(ctx.time, 'dt', { configurable: true, get: () => 0 }); Object.defineProperty(ctx.time, 'realElapsed', { configurable: true, get: () => real.t });
      const at = new V();
      for (let i = 0; i < views; i++) {
        const spots = [[5, 0, 12], [-9, 0, 12], [8, 4.4, 6], [-16, 0, -4], [25, 4.4, 15]], s = spots[i % 5], a = i * 2.39996, d = 1.5 + (i * 0.618 % 1) * 9;
        if (nav?.nearest?.(new V(s[0] + Math.cos(a) * d, s[1], s[2] + Math.sin(a) * d), 4, at) === false) continue;
        cam.position.set(at.x, at.y + 1.6, at.z); cam.rotation.set(-0.15 - (i % 3) * 0.12, i * 1.7, 0, 'YXZ'); cam.updateMatrixWorld(true);
        r.viewScene.visible = false;
        const off = await shot(false), calls0 = r.lastCalls, again = await shot(false), on = await shot(true);
        const bad = [];
        if (diff(again, on)[0] > diff(off, again)[0] + 150) {
          // Which of the things left out would have shown: each put back alone.
          const test = r.hidden.test.bind(r.hidden), balls = []; r.hidden.test = (...b) => { const v = test(...b); if (v) balls.push(b.slice(0, 4).join()); return v; };
          await shot(true); const left = [...new Set(balls)];
          for (const key of left) {
            r.hidden.test = (...b) => b.slice(0, 4).join() !== key && test(...b);
            const back = await shot(true), n = diff(on, back)[0];
            if (n > 150) { const names = []; r.hidden.test = test; for (const o of r.drawables) { const g = o.geometry; if (!g) continue; const bs = o.boundingSphere ?? g.boundingSphere; if (!bs) continue; const c = bs.center.clone().applyMatrix4(o.matrixWorld); if (Math.abs(c.x - +key.split(',')[0]) < 1e-3 && Math.abs(c.z - +key.split(',')[2]) < 1e-3) { let nm = o.name; for (let q = o; q && !nm; q = q.parent) nm = q.name; names.push(`${o.type}|${nm}|${(Array.isArray(o.material) ? o.material[0] : o.material).type}|own ${o.boundingSphere !== undefined}`); } } bad.push([n, key, names]); }
          }
          r.hidden.test = test;
        }
        rows.push({ i, bad, off: calls0, on: r.lastCalls, hidden: r.skipped.hidden, shaded: r.skipped.shaded, noise: diff(off, again), diff: diff(again, on) });
      }
      return rows;
    }, Number(env.LONG_PROOF));
  }
  // LONG_MOVE=<frames>: a camera that strafes, runs and turns through the rooms faster than a man, each frame drawn as the player
  // gets it and then again with nothing left out. Counts the frames where something that should have been seen was missing.
  if (env.LONG_MOVE) {
    result.move = await page.evaluate(async frames => {
      const { ctx } = window.__op2, r = ctx.render, gl = r.renderer.getContext(), V = ctx.player.eye.constructor, cam = r.camera, nav = ctx.world.nav;
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, a = new Uint8Array(W * H * 4), b = new Uint8Array(W * H * 4), real = ctx.time.realElapsed;
      for (const k of ['realDt', 'dt']) Object.defineProperty(ctx.time, k, { configurable: true, get: () => 0 }); Object.defineProperty(ctx.time, 'realElapsed', { configurable: true, get: () => real });
      r.viewScene.visible = false; for (const k of ['fog', 'ssr', 'bloom']) r.passes[k] = false;
      const read = to => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, to); };
      const rows = [], spots = [[5, 0, 12], [-9, 0, 12], [8, 4.4, 6], [-16, 0, -4], [25, 4.4, 15]]; let bad = 0, worst = 0, run = 0, longest = 0, hidden = 0;
      const p = new V(), to = new V();
      for (let i = 0; i < frames; i++) {
        if (i % 60 === 0) { const s = spots[(i / 60) % 5]; nav.nearest(new V(...s), 4, p); const an = i * 0.7; nav.nearest(new V(s[0] + Math.cos(an) * 7, s[1], s[2] + Math.sin(an) * 7), 4, to); r.hidden.reset(); }
        const k = (i % 60) / 60; cam.position.set(p.x + (to.x - p.x) * k, p.y + 1.6 + (to.y - p.y) * k, p.z + (to.z - p.z) * k); cam.rotation.set(-0.12, i * 0.045 * ((i / 60 | 0) % 2 ? 1 : -1) + i * 0.3 * 0, 0, 'YXZ'); cam.updateMatrixWorld(true);
        r.passes.hide = r.passes.shade = true; r.render(); read(a); hidden += r.skipped.hidden;
        const seen = r.hidden.capture; r.hidden.capture = () => {}; const reset = r.hidden.reset; r.hidden.reset = () => {}; r.passes.hide = r.passes.shade = false; r.render(); r.hidden.capture = seen; r.hidden.reset = reset; read(b);
        let n = 0; for (let j = 0; j < a.length; j += 4) if (Math.abs(a[j] - b[j]) > 14 || Math.abs(a[j + 1] - b[j + 1]) > 14 || Math.abs(a[j + 2] - b[j + 2]) > 14) n++;
        if (n > 60) { bad++; run++; worst = Math.max(worst, n); longest = Math.max(longest, run); rows.push([i, n]); } else run = 0;
        await new Promise(f => setTimeout(f, 4));
      }
      return { frames, metresAFrame: 7 / 60, bad, worst, longest, hidden: Math.round(hidden / frames), rows: rows.slice(0, 40) };
    }, Number(env.LONG_MOVE));
  }
  // LONG_WHY=1: which draws make three.js look their shader up again, and why; and what a frame uploads.
  if (env.LONG_WHY) {
    result.why = await page.evaluate(async () => {
      const { ctx } = window.__op2, r = ctx.render, gl = r.renderer, P = gl.properties, seen = {}, dc = gl.renderBufferDirect.bind(gl), g2 = gl.getContext();
      const calls = {}, names = Object.getOwnPropertyNames(WebGL2RenderingContext.prototype).filter(k => { try { return typeof g2[k] === 'function'; } catch { return false; } });
      gl.renderBufferDirect = (cam, scene, g, m, ob, grp) => {
        const q = P.get(m), why = [], col = g.attributes.color, va = m.vertexColors === true && !!col && col.itemSize === 4, vt = !!g.attributes.tangent && (!!m.normalMap || m.anisotropy > 0), l0 = q.lightsStateVersion;
        if (m.version !== q.__version) why.push('version ' + m.version + '/' + q.__version); if (!!ob.isInstancedMesh !== !!q.instancing) why.push('instancing'); if (!!ob.isSkinnedMesh !== !!q.skinning) why.push('skinning');
        if (ob.isInstancedMesh && !!q.instancingColor !== (ob.instanceColor !== null)) why.push('icolor'); if (q.vertexAlphas !== va) why.push('alphas'); if (q.vertexTangents !== vt) why.push('tangents');
        const out = dc(cam, scene, g, m, ob, grp); if (q.lightsStateVersion !== l0) why.push('lights');
        if (why.length) { let nm = ob.name; for (let z = ob; z && !nm; z = z.parent) nm = z.name; const k = `${why} | ${m.name || m.type} | ${cam.isOrthographicCamera ? 'shadow' : scene === r.viewScene ? 'view' : 'world'} ${r.listMode} | ${ob.type}${ob.isInstancedMesh ? '#' : ''} ${(nm || '').slice(0, 18)}`; seen[k] = (seen[k] ?? 0) + 1; }
        return out;
      };
      // Which attribute each big upload belongs to.
      const up = {}, at = gl.properties; void at; const owner = new Map(); r.scene.traverse(o => { const g = o.geometry; if (!g) return; let nm = o.name; for (let z = o; z && !nm; z = z.parent) nm = z.name; for (const [k, v] of Object.entries(g.attributes)) owner.set((v.isInterleavedBufferAttribute ? v.data : v).array, `${nm || o.type}.${k}`); if (o.instanceMatrix) owner.set(o.instanceMatrix.array, `${nm || o.type}.instanceMatrix`); if (o.instanceColor) owner.set(o.instanceColor.array, `${nm || o.type}.instanceColor`); });
      const sub = g2.bufferSubData; g2.bufferSubData = function (...a) { const v = a.find(x => ArrayBuffer.isView(x)); if (v) { const kb = (a.length > 3 && a[4] ? a[4] * v.BYTES_PER_ELEMENT : v.byteLength) / 1024, k = `${owner.get(v) ?? '?' + v.length} of ${Math.round(v.byteLength / 1024)}`; up[k] = (up[k] ?? 0) + kb; } return sub.apply(g2, a); };
      for (const k of names) { const f = g2[k]; g2[k] = function (...a) { calls[k] = (calls[k] ?? 0) + 1; if (k === 'bufferSubData' || k === 'texSubImage2D') calls[k + ' KB'] = (calls[k + ' KB'] ?? 0) + ((a.find(x => ArrayBuffer.isView(x))?.byteLength ?? 0) / 1024); return f.apply(g2, a); }; }
      const o = await window.__still(20); void o; gl.renderBufferDirect = dc; for (const k of names) delete g2[k];
      const per = e => Object.entries(e).sort((a, b) => b[1] - a[1]).slice(0, 36).map(([k, v]) => `${(v / 20).toFixed(1)} ${k}`);
      return { shader: per(seen), gl: per(calls), uploads: per(up) };
    });
  }
  // LONG_AB=1: the frame with each saving off and on by turns in this same page, so a busy machine hits both alike.
  if (env.LONG_AB) {
    result.ab = await page.evaluate(async () => {
      const { ctx } = window.__op2, r = ctx.render, w = ctx.physics.world, quiet = w.mapNewSoftBodies, loud = Object.getPrototypeOf(w).mapNewSoftBodies.bind(w), p = ctx.player, V = p.eye.constructor;
      const set = { hide: on => { r.passes.hide = on; }, shade: on => { r.passes.shade = on; }, physics: on => { w.mapNewSoftBodies = on ? quiet : loud; } };
      const all = on => { for (const f of Object.values(set)) f(on); }, out = {}, med = l => [...l].sort((a, b) => a - b)[l.length >> 1];
      const places = [[5, 0, 15.5, 0], [-9, 0, 14, 0.6], [8, 4.5, 9, 1.4], [-16, 0, -4, 3], [25, 4.5, 15, 1.2]];
      const run = { old: [], new: [], callsOld: [], callsNew: [], gpuOld: [], gpuNew: [], hide: [], shade: [], physics: [] };
      for (let k = 0; k < 20; k++) {
        const s = places[k % 5]; p.teleport(new V(s[0], s[1] + 0.1, s[2]), s[3]); p.pitch = -0.12; await window.__still(20);
        all(false); const a = await window.__still(45); run.callsOld.push(r.lastCalls);
        all(true); const b = await window.__still(45); run.callsNew.push(r.lastCalls);
        run.old.push(a.cpu); run.new.push(b.cpu); run.gpuOld.push(a.wait); run.gpuNew.push(b.wait);
        for (const name of Object.keys(set)) { set[name](false); const c = await window.__still(30); set[name](true); run[name].push(c.cpu - b.cpu); }
      }
      for (const [k, l] of Object.entries(run)) out[k] = +med(l).toFixed(2);
      return out;
    });
  }
  // Where the frame goes when nothing is happening: V8's sampler over 300 frames, standing still.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
  const frames = 300; const perFrame = await page.evaluate(n => window.__still(n), frames);
  const { profile } = await cdp.send('Profiler.stop');
  const nodes = new Map(profile.nodes.map(n => [n.id, { ...n, self: 0 }]));
  for (const n of nodes.values()) for (const c of n.children ?? []) nodes.get(c).parent = n;
  profile.samples.forEach((id, i) => { nodes.get(id).self += (profile.timeDeltas[i] ?? 0) / 1000; });
  const name = n => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/[?#].*$/, '').replace(/^https?:\/\/[^/]+\//, '').replace(/^node_modules\/\.vite\/deps\//, 'dep/')}:${n.callFrame.lineNumber + 1}`;
  const self = new Map(), incl = new Map(), add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
  for (const n of nodes.values()) if (n.self) { add(self, name(n), n.self); const seen = new Set(); for (let q = n; q; q = q.parent) { const k = name(q); if (!seen.has(k)) { seen.add(k); add(incl, k, n.self); } } }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / frames).toFixed(3)} ${k}`);
  return { ...result, still: { perFrame, self: top(self, 40), inclusive: top(incl, 100) } };
}

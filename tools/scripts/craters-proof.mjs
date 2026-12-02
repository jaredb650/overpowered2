// Explosion craters (docs/notes/fx.md, "Craters"): real blasts through combat.explode, the marks they leave after the smoke.
//   CR_SCENE=rocket node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/craters-proof.mjs \
//     --dpr 2 --w 1440 --h 900 --wait 1500 --timeout 240 --out tools/out/craters/rocket.png
// Scenes (CR_SCENE): rocket (concrete, range), wall (a rocket into a wall, range), metal (a rocket onto a metal top, range),
// shell (a 105 on dirt, `?contract=badlands&autostart=1`), bomb (a 28 m bomb, badlands), field (thirty blasts of every size,
// any map), perf (CR_N blasts of CR_KIND at radius CR_R spread in view, then the frame time over four seconds: run it on
// two builds).
// Each scene saves <out>-fresh.png a moment after the blast and <out>.png once the smoke has gone. The result lists every mark.
const SCENE = process.env.CR_SCENE ?? 'rocket';
const N = Number(process.env.CR_N ?? 120);

async function ready(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  await h.sleep(1500);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    if (lab) {
      lab.settings.progression = false;
      lab.flags.progression = false;
      lab.settings.overlay = false;
    }
    if (ctx.waves) {
      ctx.waves.update = () => {};
      ctx.waves.start = () => {};
    }
    ctx.enemies.killAll?.('proof');
    ctx.enemies.reset?.();
    ctx.player.modifiers.invulnerable = true;
    ctx.render.viewScene.visible = false;
    const canvas = document.querySelector('canvas');
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    const V = ctx.player.position.constructor;
    const hit = { point: new V(), normal: new V(), distance: 0, surface: 'concrete', collider: null };
    window.__cr = {
      V,
      hit,
      ray(o, d, dist) {
        return ctx.physics.raycastInto(o, d.clone().normalize(), dist, 1, hit) ? { p: hit.point.clone(), n: hit.normal.clone(), s: hit.surface, d: hit.distance } : null;
      },
      ground(x, z, from = 40) {
        return window.__cr.ray(new V(x, from, z), new V(0, -1, 0), from + 40);
      },
      /** A point of open, fairly flat ground of `surface` between `from` and `to` metres away, with `room` metres clear round it. */
      open(origin, surface, from, to, room) {
        for (let r = from; r <= to; r += 4) {
          for (let k = 0; k < 24; k++) {
            const a = (k / 24) * Math.PI * 2;
            const c = window.__cr.ground(origin.x + Math.sin(a) * r, origin.z - Math.cos(a) * r);
            if (!c || c.s !== surface || c.n.y < 0.97) continue;
            let ok = true;
            for (let j = 0; j < 12 && ok; j++) {
              const b = (j / 12) * Math.PI * 2;
              for (const q of [room * 0.5, room]) {
                const g = window.__cr.ground(c.p.x + Math.cos(b) * q, c.p.z + Math.sin(b) * q);
                if (!g || g.s !== surface || Math.abs(g.p.y - c.p.y) > 0.25 + q * 0.04) ok = false;
              }
            }
            // And the eye's line to it is clear.
            if (ok) return { ...c, dir: a };
          }
        }
        return null;
      },
      /** Feet at `feet`, looking at `at`. */
      look(feet, at) {
        ctx.player.park(feet);
        const eye = ctx.player.eye;
        const d = at.clone().sub(eye);
        ctx.player.yaw = Math.atan2(-d.x, -d.z);
        ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      },
      boom(at, radius, kind, normal) {
        ctx.combat.explode(at, { radius, damage: 1, kind, source: 'proof', team: 'player', selfDamage: 0, normal });
      },
      marks() {
        const p = ctx.render.decals.craters;
        const out = [];
        // The build before craters: no pool.
        if (!p) return out;
        for (let i = 0; i < p.high; i++) {
          if (p.tier[i] < 0) continue;
          out.push({ tier: ['grenade', 'rocket', 'shell', 'bomb', 'huge'][p.tier[i]], size: +p.size[i].toFixed(2), at: [p.x[i], p.y[i], p.z[i]].map(v => +v.toFixed(2)), n: [p.nx[i], p.ny[i], p.nz[i]].map(v => +v.toFixed(2)), fading: p.dieAt[i] >= 0 });
        }
        return out;
      },
    };
  });
}

async function frameTimes(page, seconds) {
  return page.evaluate(async s => {
    const t = [];
    let last = performance.now();
    const end = last + s * 1000;
    while (performance.now() < end) {
      await new Promise(r => requestAnimationFrame(r));
      const now = performance.now();
      t.push(now - last);
      last = now;
    }
    t.sort((a, b) => a - b);
    const mean = t.reduce((a, b) => a + b, 0) / t.length;
    return { frames: t.length, mean: +mean.toFixed(2), p50: +t[Math.floor(t.length * 0.5)].toFixed(2), p95: +t[Math.floor(t.length * 0.95)].toFixed(2) };
  }, seconds);
}

export default async function cratersProof(page, h) {
  await ready(page, h);
  const info = await page.evaluate(scene => {
    const { V, ray, ground, look, boom } = window.__cr;
    const p0 = window.__op2.ctx.player.position.clone();
    if (scene === 'rocket') {
      const g = ground(p0.x, p0.z - 8);
      look(new V(p0.x + 2.5, g.p.y + 2.4, p0.z - 2.5), g.p);
      boom(g.p.clone().setY(g.p.y + 0.3), 8, 'rocket');
      return { at: g.p, surface: g.s };
    }
    if (scene === 'wall') {
      let best = null;
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        const r = ray(new V(p0.x, p0.y + 1.6, p0.z), new V(Math.sin(a), 0, Math.cos(a)), 60);
        if (!r || Math.abs(r.n.y) > 0.2 || r.d < 8 || (best && r.d > best.d)) continue;
        // A wide flat face: the same plane two metres either side and above.
        const side = new V(-r.n.z, 0, r.n.x);
        let flat = true;
        for (const [u, v] of [[-2.2, 0], [2.2, 0], [0, 1.6], [-1.6, 1.2], [1.6, 1.2]]) {
          const o = r.p.clone().addScaledVector(r.n, 1).addScaledVector(side, u);
          o.y += v;
          const q = ray(o, r.n.clone().negate(), 2);
          if (!q || Math.abs(q.d - 1) > 0.05) flat = false;
        }
        if (flat) best = r;
      }
      if (!best) return { error: 'no wall' };
      const at = best.p.clone().addScaledVector(best.n, 0.25);
      const feet = best.p.clone().addScaledVector(best.n, 7.5);
      const g = ground(feet.x, feet.z, best.p.y + 5);
      feet.y = g ? g.p.y : p0.y;
      look(feet, best.p);
      boom(at, 8, 'rocket', best.n);
      return { at: best.p, n: best.n, surface: best.s };
    }
    if (scene === 'metal' || scene === 'grate') {
      // The middle of the widest patch of metal near the start.
      let best = null;
      for (let x = -40; x <= 40; x += 1) {
        for (let z = -40; z <= 40; z += 1) {
          const top = p0.y + 2.5;
          const c = ground(p0.x + x, p0.z + z, top);
          if (!c || (c.s !== 'metal' && c.s !== 'grate') || c.n.y < 0.9) continue;
          let room = 0;
          for (const r of [0.8, 1.6, 2.4, 3.2]) {
            let ok = true;
            for (let k = 0; k < 8 && ok; k++) {
              const a = (k / 8) * Math.PI * 2;
              const q = ground(c.p.x + Math.cos(a) * r, c.p.z + Math.sin(a) * r, top);
              ok = !!q && q.s === c.s && Math.abs(q.p.y - c.p.y) < 0.05;
            }
            if (!ok) break;
            room = r;
          }
          if (!best || room > best.room) best = { ...c, room };
          if (best.room >= 3.2) break;
        }
      }
      if (!best) return { error: 'no metal' };
      look(new V(best.p.x + 1, best.p.y + 2.6, best.p.z + 3.6), best.p);
      boom(best.p.clone().setY(best.p.y + 0.3), best.room >= 2.4 ? 8 : 5, best.room >= 2.4 ? 'rocket' : 'grenade');
      return { at: best.p, surface: best.s, room: best.room };
    }
    if (scene === 'shell') {
      const g = window.__cr.open(p0, 'dirt', 56, 140, 8);
      if (!g) return { error: 'no open dirt' };
      look(new V(g.p.x + 4, g.p.y + 4.5, g.p.z + 9), g.p);
      boom(g.p.clone().setY(g.p.y + 0.4), 13.5, 'howitzer');
      return { at: g.p, surface: g.s };
    }
    if (scene === 'bomb') {
      const surface = ground(p0.x, p0.z).s;
      const g = window.__cr.open(p0, surface, surface === 'dirt' ? 60 : 14, 160, 9);
      if (!g) return { error: 'no open ground' };
      look(new V(g.p.x + 6, g.p.y + 11, g.p.z + 18), g.p);
      boom(g.p.clone().setY(g.p.y + 0.5), 28, 'finisher');
      return { at: g.p, surface: g.s };
    }
    if (scene === 'field' || scene === 'perf') {
      const kinds = [[5.5, 'grenade'], [8, 'rocket'], [13.5, 'howitzer'], [4, 'grenade'], [8, 'rocket'], [28, 'finisher']];
      const n = scene === 'perf' ? Number(window.__crN) : 30;
      const c0 = ground(p0.x, p0.z - 20).p;
      const g0 = { p: c0 };
      const out = [];
      for (let i = 0; i < n; i++) {
        const a = (i * 2.399963) % (Math.PI * 2);
        const d = 3 + 19 * Math.sqrt((i + 0.5) / n);
        const x = c0.x + Math.sin(a) * d * 1.3, z = c0.z + Math.cos(a) * d * 0.8;
        const g = ground(x, z);
        if (!g) continue;
        const [r, k] = scene === 'perf' ? [Number(window.__crR), window.__crK] : i === 0 ? [28, 'finisher'] : kinds[i % 5];
        out.push([+(x.toFixed(1)), +(z.toFixed(1)), k]);
        setTimeout(() => boom(g.p.clone().setY(g.p.y + 0.3), r, k), i * 90);
      }
      look(new V(c0.x, g0.p.y + 17, c0.z + 27), new V(c0.x, g0.p.y, c0.z - 3));
      return { blasts: out.length };
    }
    return { error: 'unknown scene ' + scene };
  }, SCENE === 'perf' ? (await page.evaluate(([n, r, k]) => { window.__crN = n; window.__crR = r; window.__crK = k; }, [N, process.env.CR_R ?? '8', process.env.CR_KIND ?? 'rocket']), SCENE) : SCENE);
  if (info.error) return info;
  if (SCENE !== 'perf' && SCENE !== 'field') {
    await h.sleep(SCENE === 'bomb' || SCENE === 'shell' ? 900 : 500);
    await h.shot('fresh');
  }
  // Long enough for the smoke of a bomb to clear.
  await h.sleep(SCENE === 'field' || SCENE === 'perf' ? 16000 : SCENE === 'bomb' ? 14000 : 10000);
  const marks = await page.evaluate(() => window.__cr.marks());
  let perf;
  if (SCENE === 'perf') {
    const gpu = await page.evaluate(() => {
      const gl = window.__op2.ctx.render.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });
    // GPU time of a whole frame (EXT_disjoint_timer_query_webgl2), with the decal pass on and off in turn, six rounds of 30
    // frames each way: the median of each. CPU load from other jobs on the machine does not enter it.
    const drawMs = await page.evaluate(async () => {
      const r = window.__op2.ctx.render;
      const gl = r.renderer.getContext();
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (!ext) return { error: 'no timer query' };
      const frame = () => new Promise(res => requestAnimationFrame(res));
      const round = async () => {
        const qs = [];
        for (let i = 0; i < 30; i++) {
          const q = gl.createQuery();
          gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
          r.render();
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          qs.push(q);
          await frame();
        }
        for (let k = 0; k < 120 && !gl.getQueryParameter(qs[qs.length - 1], gl.QUERY_RESULT_AVAILABLE); k++) await frame();
        const t = qs.filter(q => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)).map(q => gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        qs.forEach(q => gl.deleteQuery(q));
        t.sort((a, b) => a - b);
        return t[Math.floor(t.length / 2)];
      };
      const on = [], off = [];
      for (let i = 0; i < 6; i++) {
        r.passes.decals = true;
        on.push(await round());
        r.passes.decals = false;
        off.push(await round());
      }
      r.passes.decals = true;
      const med = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
      return { frame: +med(on).toFixed(3), noDecals: +med(off).toFixed(3), decalPass: +(med(on) - med(off)).toFixed(3) };
    });
    perf = { gpu, drawMs, marks: marks.length, scorches: await page.evaluate(() => window.__op2.ctx.render.decals.live?.('scorch')), frame: await frameTimes(page, 4) };
  }
  return { scene: SCENE, info, marks: marks.length, sample: marks.slice(0, 6), perf };
}

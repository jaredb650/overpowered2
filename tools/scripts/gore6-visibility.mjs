// Range trigger for tools/shot.mjs and Animation Studio. The game advances
// at 60 Hz. Leave VIS_N unset to let the sheet driver advance the clock.
import { deepStrictEqual } from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';

export async function before(page) {
  await page.addInitScript(settings => {
    let seed = 221;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify(settings));
  }, {
    quality: Number(process.env.VIS_Q ?? 2), autoQuality: false,
    gore: Number(process.env.VIS_GORE ?? 1), bloodPuffScale: Number(process.env.VIS_PUFF ?? 3),
  });
}

export default async function visibility(page, { sleep, outDir }) {
  for (let i = 0; i < 240; ++i) {
    if (await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing')) break;
    await sleep(96);
  }
  const { images, ...run } = await page.evaluate(({ item, ticks, hold, pitch, distance, seed, hide, capture, gap, targets, stock, stats, drs, probe, off, twin, hud }) => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render, rig = ctx.viewmodel;
    const p = ctx.player, V = p.eye.constructor, core = ctx.fx.core;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = draw => { tick(1 / 60); frame(draw); };
    const gl = r.renderer.getContext(), canvas = r.renderer.domElement;
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    if (drs) {
      r.dynamicResolution.index = drs;
      r.applyResolution();
    }
    if (off && core.contacts) core.contacts.strike = () => {};
    const hint = document.querySelector('.lab-hint');
    if (hint) hint.style.visibility = 'hidden';
    p.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    p.teleport(new V(0, 0.1, 9), 0);
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = rig.a.time = rig.bloodClock = 1;
    ctx.time.frame = 60;
    ctx.camera.shakeHold = 0;
    ctx.weapons.give(item);
    ctx.weapons.switchTo(item);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 45; ++i) step(true);
    ctx.fx.clear();
    let s = 9337, n = -4, rolls = 0;
    Math.random = () => { ++rolls; return (s = Math.imul(s, 1664525) + 1013904223 >>> 0) / 4294967296; };
    const actors = [];
    for (let i = 0; i < targets; ++i) {
      const x = twin ? (i === 0 ? -twin : twin) : i === 0 ? 0 : i === 1 ? -0.69 : 0.69;
      const a = lab.spawner.place('trooper', new V(x, 0, 9 - distance), 'off');
      a.yaw = 0;
      if (!stock) {
        a.health = a.maxHealth = 3000;
        for (const key of a.limbHp.keys()) a.limbHp.set(key, 1e6);
      }
      actors.push(a);
    }
    p.pitch = pitch;
    for (let i = 0; i < 46; ++i) step(true);
    const marks = [], hits = [], samples = [], images = [], errors = [], puffs = [];
    for (const [who, a] of actors.entries()) {
      const c = a.char, add = c.book.add.bind(c.book);
      c.book.add = (w, surface, bone, ...args) => {
        add(w, surface, bone, ...args);
        if (bone < 0 || !c.bones[bone]) return;
        const local = new V(w.cx, w.cy, w.cz).sub(c.a.bindPositions[bone]);
        marks.push({ n, who, bone, kind: w.kind, surface, radius: c.book.radius(c.book.lastSlot), local: local.toArray() });
      };
    }
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      const who = actors.indexOf(enemy);
      if (who >= 0) hits.push({ n, who, region: damage.region, amount: damage.amount, point: damage.point.toArray() });
    });
    const puff = ctx.fx.bloodPuff.bind(ctx.fx);
    ctx.fx.bloodPuff = (point, dir, weight, scale, kind) => {
      puffs.push({ n, point: point.toArray(), weight, scale, kind, active: core.contacts?.active });
      puff(point, dir, weight, scale, kind);
    };
    const { width, height } = canvas;
    const captureSize = Math.round(height * 0.26) * 2;
    const crop = document.createElement('canvas');
    crop.width = crop.height = captureSize;
    const raster = probe && crop.getContext('2d');
    const project = m => {
      const v = new V(...m.local).applyMatrix4(actors[m.who].char.bones[m.bone].matrixWorld);
      const depth = -v.clone().applyMatrix4(r.camera.matrixWorldInverse).z;
      v.project(r.camera);
      return [(v.x + 1) * width / 2, (1 - v.y) * height / 2, m.radius * r.camera.projectionMatrix.elements[5] * height / (2 * depth)];
    };
    // Diagnostics only. No hidden materials or lights in the playback traces.
    for (const scene of [r.scene, r.viewScene]) scene.traverse(o => {
      if (o.name?.startsWith('fx.') && (hide.includes(o.name.slice(3)) || hide.includes('fx'))) o.material.visible = false;
    });
    const pixel = new Uint8Array(4);
    function next() {
      if (n === 0) { s = seed; rolls = 0; }
      if (n === 0 || n === hold) ctx.input.simulate('fire', n === 0);
      const draw = n < 0 || (n + 1) % gap === 0;
      const t0 = performance.now();
      step(draw);
      if (draw) {
        if (stats) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const ms = performance.now() - t0;
        const sample = { n, rolls, s, ms, camera: [...r.camera.position.toArray(), ...r.camera.quaternion.toArray()],
          time: ctx.time.elapsed, blood: core.bloodNow, hp: actors.map(a => a.health), slots: actors.map(a => a.char.book.count),
          particles: core.blood.ring.countLive(core.bloodNow), calls: r.drawCalls(), triangles: r.lastTriangles,
          contact: Array.from(core.uniforms.uContactSites?.value || []).slice(0, 4 * (core.uniforms.uContactCount?.value || 0)),
          torch: rig.torch.intensity, light: r.pool.getLiveLights().filter(l => l.intensity > 0).map(l => [l.intensity, l.distance, ...l.position.toArray()]),
          screen: marks.map(project) };
        if (hud) sample.ticks = [...document.querySelectorAll('.hm-body polygon,.hm-head polygon')].map(item => {
          const m = item.getScreenCTM();
          if (!m || !item.getBoundingClientRect().width) return;
          const outer = item.points.getItem(0), inner = item.points.getItem(2);
          return [m.a,m.b,m.c,m.d,m.e,m.f, item.closest('.hm').className, innerWidth, innerHeight, -inner.y, -outer.y, inner.x];
        }).filter(Boolean);
        samples.push(sample);
        if (capture) {
          let data;
          if (probe) {
            raster.drawImage(canvas, (captureSize - width) / 2, (captureSize - height) / 2);
            data = crop.toDataURL('image/png');
          } else data = canvas.toDataURL('image/webp', 0.98);
          images.push([n, data.split(',')[1]]);
        }
        const error = gl.getError();
        if (error) errors.push(error);
      }
      ++n;
    }
    if (ticks) for (; n < ticks;) next();
    else { game.frame = next; next(); }
    const gpu = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl.getParameter(gpu?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    return { item, quality: r.qualityLevel, width, height, renderer, hold, gap, distance, pitch, viewport: r.renderSize(), off, probe, captureSize, twin,
      hide, stock, seed, targets, marks, hits, puffs, samples, errors, images };
  }, {
    item: process.env.VIS_ITEM ?? 'smg', ticks: Number(process.env.VIS_N ?? 0), hold: Number(process.env.VIS_HOLD ?? 13),
    pitch: Number(process.env.VIS_PITCH ?? -0.198), distance: Number(process.env.VIS_DISTANCE ?? 1.53),
    seed: Number(process.env.VIS_SEED ?? 6457), hide: (process.env.VIS_HIDE ?? '').split(',').filter(Boolean),
    gap: Number(process.env.VIS_GAP ?? 1), capture: !!process.env.VIS_N && !process.env.VIS_STATS,
    targets: process.env.VIS_TWIN ? 2 : Number(process.env.VIS_TARGETS ?? 1), stock: !!process.env.VIS_STOCK, stats: !!process.env.VIS_STATS,
    twin: Number(process.env.VIS_TWIN ?? 0),
    hud: Number(process.env.VIS_HUD ?? 0),
    drs: Number(process.env.VIS_DRS ?? 0), probe: !!process.env.VIS_PROBE, off: !!process.env.VIS_OFF,
  });
  if (process.env.VIS_N) {
    for (const [n, data] of images) writeFileSync(join(outDir, String(n + 4).padStart(4, '0') + (run.probe ? '.png' : '.webp')), Buffer.from(data, 'base64'));
    writeFileSync(join(outDir, 'run.json'), JSON.stringify(run));
    if (!run.hits.length || run.errors.length) throw Error('No hit or GL error in ' + outDir);
  }
  return { q: run.quality, size: [run.width, run.height], hits: run.hits.length, marks: run.marks.length, errors: run.errors };
}

// Compare three lossless renders from identical 60 Hz runs. Pass directory
// prefixes on the command line. The suffixes are off, on and ref (VIS_HIDE=fx).
function audit(prefix) {
  const dirs = ['off', 'on', 'ref'].map(key => prefix + key);
  const [off, on, ref] = dirs.map(dir => JSON.parse(readFileSync(join(dir, 'run.json'))));
  let maxLightDelta = 0;
  for (const other of [off, ref]) {
    for (const key of ['marks', 'hits', 'width', 'height', 'quality', 'viewport', 'errors']) deepStrictEqual(on[key], other[key]);
    // Pooled light transforms can differ by one float32 ULP between loads.
    const lights = run => run.samples.flatMap(s => s.light.flat());
    const a = lights(on), b = lights(other);
    deepStrictEqual(a.length, b.length);
    for (let i = 0; i < a.length; ++i) maxLightDelta = Math.max(maxLightDelta, Math.abs(a[i] - b[i]));
    if (maxLightDelta > 1e-6) throw Error('Light drift in ' + prefix);
    const samples = run => run.samples.map(({ ms, contact, light, calls, triangles, ...s }) =>
      other === ref ? s : { ...s, calls, triangles });
    deepStrictEqual(samples(on), samples(other));
  }
  const { marks, samples, width, height, captureSize: size } = on;
  const counts = () => ({ pixels: 0, close: [0, 0], difference: [0, 0], outer: [0, 0] });
  const all = counts(), first = counts(), frames = [];
  const result = c => ({
    pixels: c.pixels,
    within24: c.close.map(n => +(100 * n / c.pixels).toFixed(2)),
    meanAbsRGB: c.difference.map(n => +(n / (3 * c.pixels)).toFixed(2)),
    outerChanged: c.outer,
  });
  for (const sample of samples) {
    const { n } = sample;
    if (n < 0) continue;
    const discs = [];
    let fresh = false;
    for (const [index, [x, y, r]] of sample.screen.entries()) {
      const m = marks[index];
      if (!m.surface || ![0, 2].includes(m.kind) || n - m.n > 9) continue;
      discs.push([x - (width - size) / 2, y - (height - size) / 2, Math.max(2, r) ** 2]);
      if (n - m.n < on.gap) fresh = true;
    }
    if (!discs.length) continue;
    const images = dirs.map(dir => PNG.sync.read(readFileSync(join(dir, String(n + 4).padStart(4, '0') + '.png'))).data);
    const frame = counts();
    for (let y = 0; y < size; ++y) for (let x = 0; x < size; ++x) {
      const marked = discs.some(([a, b, r2]) => (a - x - 0.5) ** 2 + (b - y - 0.5) ** 2 <= r2);
      const outside = (x - size / 2) ** 2 + (y - size / 2) ** 2 >= (0.12 * height) ** 2;
      if (!marked && !outside) continue;
      const p = (y * size + x) * 4;
      if (marked) ++frame.pixels;
      for (let i = 0; i < 2; ++i) {
        const a = images[i], b = images[2];
        const dr = Math.abs(a[p] - b[p]), dg = Math.abs(a[p+1] - b[p+1]), db = Math.abs(a[p+2] - b[p+2]);
        const close = Math.max(dr, dg, db) <= 24;
        if (marked) {
          frame.difference[i] += dr + dg + db;
          if (close) ++frame.close[i];
        } else if (!close) ++frame.outer[i];
      }
    }
    for (const total of fresh ? [all, first] : [all]) {
      total.pixels += frame.pixels;
      for (const key of ['difference', 'close', 'outer']) for (let i = 0; i < 2; ++i) total[key][i] += frame[key][i];
    }
    frames.push({ n, fresh, ...result(frame) });
  }
  return { prefix, width, height, viewport: on.viewport, maxLightDelta, hits: on.hits.length, marks: marks.length,
    total: result(all), first: result(first), frames };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(process.argv.slice(2).map(audit), null, 2));
}

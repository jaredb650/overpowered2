// Run via tools/shot.mjs against ?map=range. Both modules share a single
// game, renderer, Three instance and preloaded characters. Only the page
// under test sees this module selector. No switches in the game itself.
import { deepStrictEqual, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadavg } from 'node:os';
import { transformWithOxc } from 'vite';
import visibility, { before as inputSettings } from './gore6-visibility.mjs';
import * as steady from './lib/steady.mjs';

const source = 'src/characters/anatomy/tears.ts';
const previous = '47a3250bc';
const rounds = Number(process.env.PERF_ROUNDS ?? 4);
const frames = 216;
const modes = ['near', 'mixed', 'middle', 'far'];

export async function before(page) {
  await compareTears(page, previous);
}

export async function compareTears(page, revision) {
  if (process.env.VIS_N) {
    await steady.install(page, { seed: 221 });
    await page.addInitScript(() => {
      window.requestIdleCallback = cb => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 12 }), 2);
      window.cancelIdleCallback = clearTimeout;
    });
  }
  await inputSettings(page);
  const prior = execFileSync('git', ['show', revision + ':' + source], { encoding: 'utf8' });
  const { code } = await transformWithOxc(prior, source, { target: 'esnext' });
  await page.route('**/' + source + '?previous', async route => {
    const response = await route.fetch();
    const three = (await response.text()).match(/import \* as THREE from "([^"]+)"/)?.[1];
    ok(three);
    const body = code.replace(/from "([^"]+)";/g, (_, spec) =>
      'from "' + (spec === 'three' ? three : new URL(spec + '.ts', response.url()).pathname) + '";');
    await route.fulfill({ contentType: 'text/javascript', body });
  });
  await page.route('**/' + source, route => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import * as previous from "/${source}?previous";
      import * as current from "/${source}?current";
      if (previous === current) throw Error("Expected separate modules");
      export let { fitTears, needsSectionFit, tearGeometry } = current;
      window.selectTears = old => {
        ({ fitTears, needsSectionFit, tearGeometry } = old ? previous : current);
      };
    `,
  }));
}

export async function setup() {
  const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
  const { rankInsides } = await import('/src/characters/insideCap.ts');
  const tears = await import('/src/characters/anatomy/tears.ts');
  const { DevFlags } = await import('/src/core/devflags.ts');
  const V = ctx.player.eye.constructor;
  const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
  game.frame = ctx.time.tick = () => {};
  const step = () => { tick(1 / 60); frame(true); };
  lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
  ctx.enemies.reset();
  lab.spawner.clearBodies();
  ctx.player.teleport(new V(0, 0.1, 9), 0);
  ctx.player.pitch = -0.08;
  ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = 1;
  ctx.time.frame = 60;
  for (let i = 0; i < 45; i++) step();
  const bodies = Array.from({ length: 9 }, (_, i) => {
    const row = i < 5 ? 0 : 1;
    const a = lab.spawner.place('trooper', new V((i % 5 - 2 + 0.5 * row) * 1.18, 0, 5.3 - row * 1.8), 'off');
    a.yaw = 0;
    return a.char;
  });
  for (let i = 0; i < 45; i++) step();
  const poses = bodies.map(c => [c.root, ...c.bones].map(o => [o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
  const gl = r.renderer.getContext(), pixel = new Uint8Array(4);
  const gpu = gl.getExtension('WEBGL_debug_renderer_info');
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const normal = new V(0.0488, 0.10069, 0.99372).normalize();
  // A small grid in the plate's tangent plane, with repeated impacts.
  const contacts = Array.from({ length: 12 }, (_, i) => {
    const point = new V(0.104 - i % 4 * 0.043, 1.424 - Math.floor(i / 4) * 0.037, 0.15521);
    return { kind: 0, bone: 2, family: 2, point, dir: normal.clone().negate(), radius: 0.0125, depth: 0.05,
      ragged: 0.4, surface: { point, normal, part: -1, mask: 1 } };
  });
  let seed, rolls;
  const random = () => { ++rolls; return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296; };
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const pending = [];
  const poll = () => {
    if (!timer) return;
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) throw Error('GPU clock disjoint');
    while (pending.length && gl.getQueryParameter(pending[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [q, sample] = pending.shift();
      sample.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
    }
  };
  // Compare all live attributes, normal updates, index storage and bone uploads
  // on selected frames. Drop each byte reference after its matching check.
  const reference = [];
  function audit(old, n, checked) {
    const compare = (array, key) => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      checked.bytes += bytes.length;
      if (old) return reference.push([key, array.constructor.name, bytes.slice()]);
      const [name, type, other] = reference.shift();
      if (name !== key || type !== array.constructor.name || other.length !== bytes.length) throw Error('Layout drift ' + key);
      for (let j = 0; j < other.length; ++j) if (other[j] !== bytes[j]) throw Error('Byte drift at ' + key + '/' + j);
    };
    for (const [i, c] of bodies.entries()) {
      const key = n + '/' + i + '/';
      compare(c.data, key + 'upload');
      const g = c.inside?.getObjectByName('torn-surface')?.geometry;
      if (!g) continue;
      ++checked.meshes;
      compare(g.index.array, key + 'index');
      for (const [name, attr] of Object.entries(g.attributes)) compare(attr.array, key + name);
    }
  }
  // Alternate short batches against exactly the same last near contact.
  // No character updates or draws take place in these intervals.
  window.meshCost = () => {
    const c = bodies[0], book = c.book;
    const triangles = c.inside.getObjectByName('torn-surface').geometry.index.count / 3;
    const build = old => {
      window.selectTears(old);
      const start = performance.now();
      for (let i = 0; i < 4; ++i) {
        const g = tears.tearGeometry(c.mesh.geometry, c.data, book.first, book.count, c.hidden,
          book.cells, undefined, book.incisions, c.inside.geometry, book.materialCuts);
        if (g.index.count !== 3 * triangles) throw Error('Unexpected rebuild');
        g.dispose();
      }
      return (performance.now() - start) / 4;
    };
    const samples = [[], []];
    for (let i = 0; i < 56; ++i) {
      const k = i % 2;
      const a = build(!k), b = build(!!k);
      if (i < 8) continue;
      samples[k].push(a);
      samples[1 - k].push(b);
    }
    return { samples, triangles };
  };
  window.bench = async ({ old, mode, count, check, timed }) => {
    const outer = Math.random;
    Math.random = random;
    seed = 4341;
    rolls = 0;
    for (const [i, c] of bodies.entries()) {
      c.reset();
      for (const [o, p, q, scale] of poses[i]) {
        o.position.copy(p); o.quaternion.copy(q); o.scale.copy(scale); o.updateMatrix();
      }
      c.root.updateMatrixWorld(true);
      c.setLod(mode === 'mixed' ? i % 3 : mode === 'far' ? 2 : mode === 'middle' ? 1 : 0, true);
    }
    r.render();
    sync();
    window.selectTears(old);
    const checked = { bytes: 0, meshes: 0 }, samples = [];
    seed = 29771;
    rolls = 0;
    for (let n = 0; n < count; ++n) {
      ctx.time.elapsed = 5 + n / 60;
      const hit = n % 6 === 0;
      const q = timed && timer ? gl.createQuery() : null;
      const start = performance.now();
      if (hit) for (const c of bodies) c.wound(contacts[n / 6 % contacts.length]);
      const marked = performance.now();
      rankInsides(ctx.player.eye, DevFlags.insideCap, bodies, r.camera);
      let active = 0;
      for (const c of bodies) if (c.stepTissue()) ++active;
      const advanced = performance.now();
      if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      r.render();
      if (q) gl.endQuery(timer.TIME_ELAPSED_EXT);
      const submitted = performance.now();
      sync();
      const end = performance.now();
      if (gl.getError()) throw Error('WebGL error on frame ' + n);
      const sample = { n, active, rolls, seed, slots: bodies[0].book.count, calls: r.drawCalls(), triangles: r.lastTriangles,
        mark: marked - start, step: advanced - marked, render: submitted - advanced, wait: end - submitted, total: end - start };
      samples.push(sample);
      if (check && (check === 'all' || n % 12 === 0 || n % 12 === 2 || n === count - 1)) audit(old, n, checked);
      if (q) {
        pending.push([q, sample]);
        if (n % 12 === 11 || n === count - 1) {
          Math.random = outer;
          await new Promise(resolve => setTimeout(resolve, 0));
          Math.random = random;
          poll();
        }
      }
    }
    Math.random = outer;
    for (let i = 0; i < 12 && pending.length; i++) {
      await new Promise(resolve => setTimeout(resolve, 8));
      poll();
    }
    if (pending.length) throw Error('Missing GPU query results');
    if (check && !old && reference.length) throw Error('Missing attribute arrays');
    return { old, mode, samples, checked };
  };
  return { renderer: gl.getParameter(gpu?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER), timer: !!timer,
    cap: DevFlags.insideCap, viewport: r.renderSize(), quality: r.qualityLevel, agent: navigator.userAgent };
}

export function match(a, b) {
  const trace = run => run.samples.map(({ n, active, rolls, seed, slots, calls, triangles }) =>
    [n, active, rolls, seed, slots, calls, triangles]);
  deepStrictEqual(trace(a), trace(b));
  deepStrictEqual(a.checked, b.checked);
}

function describe(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const pct = p => +v[Math.ceil(p * v.length) - 1].toFixed(3);
  return { median: pct(0.5), p95: pct(0.95), mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(3) };
}

export function summary(runs) {
  const total = runs.flatMap(r => r.samples);
  const phase = samples => Object.fromEntries(['mark', 'step', 'render', 'wait', 'total', 'gpu'].map(key =>
    [key, describe(samples.map(d => d[key]))]));
  return {
    frames: total.length,
    active: Math.max(...total.map(d => d.active)),
    hits: phase(total.filter(d => !(d.n % 6))),
    triple: phase(total.filter(d => d.n % 6 < 3)),
    next: phase(total.filter(d => d.n % 6 === 1 || d.n % 6 === 2)),
    plain: phase(total.filter(d => d.n % 6 >= 3)),
    first: phase(total.filter(d => d.n === 0)),
    sustained: phase(total.filter(d => d.n >= 72 && !(d.n % 6))),
    perRound: runs.map(r => describe(r.samples.filter(d => !(d.n % 6)).map(d => d.mark))),
  };
}

// CDP sampling materially affects time. Collect it outside the timing runs.
async function sample(session, trial, mode, old) {
  await session.send('HeapProfiler.startSampling', {
    samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true,
  });
  const trace = await trial({ mode, old });
  const { profile } = await session.send('HeapProfiler.stopSampling');
  const bytes = { all: 0, wound: 0, geometry: 0 }, top = new Map();
  const visit = (node, parent = '', wound = false, mesh = false) => {
    const { functionName, url } = node.callFrame;
    const key = url.includes('/src/') ? url.split('/').pop().split('?')[0] + ' ' + (functionName || '(anonymous)') : parent;
    wound ||= key === 'Character.ts wound';
    mesh ||= key === 'tears.ts tearGeometry';
    bytes.all += node.selfSize;
    if (wound) bytes.wound += node.selfSize;
    if (mesh) bytes.geometry += node.selfSize;
    if (key && node.selfSize) top.set(key, (top.get(key) ?? 0) + node.selfSize);
    for (const child of node.children) visit(child, key, wound, mesh);
  };
  visit(profile.head);
  return { trace, stats: { old, mode, bytes, top: [...top].sort((a, b) => b[1] - a[1]).slice(0, 10) } };
}

// Wait for the sound bank on both loads. Reloading while the bank is
// still filling would abort requests and change the sounds available.
export async function replay(page, helpers) {
  const control = process.env.PERF_AA === '1';
  const play = async (old, label) => {
    const dir = join(helpers.outDir, label);
    mkdirSync(dir, { recursive: true });
    await steady.ready(page, { until: "!!window.__lab && window.__op2?.game.state === 'playing'", grace: 4 });
    await steady.ready(page, { until: 'window.__op2.ctx.audio.loaded', grace: 2, patience: 10000, timeout: 60000 });
    await steady.frames(page, 45);
    await page.evaluate(before => {
      window.selectTears(before);
      // A pooled animator keeps its original idle phase from loading.
      // Start every replay in the same pose before the first real tick.
      const library = window.__op2.ctx.characters, spawn = library.spawn;
      library.spawn = function (...args) {
        const c = spawn.apply(this, args);
        Object.assign(c.anim, { time: 7, seed: 23, tickCount: 0 });
        return c;
      };
    }, old);
    await visibility(page, { ...helpers, outDir: dir });
    const patches = await page.evaluate(() => window.__op2.ctx.enemies.alive.map(a =>
      (a.char?.inside?.getObjectByName('torn-surface')?.geometry.index.count ?? 0) / 3));
    const { hits, marks, puffs, samples } = JSON.parse(readFileSync(join(dir, 'run.json')));
    // Report any screen drift separately from a difference in game state.
    const trace = samples.map(({ ms, screen, ...rest }) => rest);
    return { core: { patches, hits, marks, puffs, trace }, samples };
  };
  const a = await play(true, 'previous');
  await page.reload();
  const b = await play(control, control ? 'repeat' : 'current');
  deepStrictEqual(a.core, b.core);
  let maxPixels = 0, firstDrift = null;
  for (const [i, sample] of a.samples.entries()) {
    const left = sample.screen.flat(), right = b.samples[i].screen.flat();
    deepStrictEqual(left.length, right.length);
    for (let j = 0; j < left.length; j++) {
      const change = Math.abs(left[j] - right[j]);
      if (change && firstDrift === null) firstDrift = sample.n;
      maxPixels = Math.max(maxPixels, change);
    }
  }
  const { hits, marks, patches } = a.core;
  const result = { control, frames: a.samples.length, hits: hits.length, marks: marks.length,
    rolls: a.samples.at(-1).rolls, patches, firstDrift, maxPixels };
  writeFileSync(join(helpers.outDir, 'input.json'), JSON.stringify(result, null, 2));
  ok(hits.length && marks.length, 'No contacts in input replay');
  ok(firstDrift === null, 'Projection drift from frame ' + firstDrift + ' up to ' + maxPixels + ' px');
  return result;
}

export default async function run(page, helpers) {
  const { outDir } = helpers;
  if (process.env.VIS_N) return replay(page, helpers);
  ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 8);
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const meta = await page.evaluate(setup);
  const trial = options => page.evaluate(opts => window.bench(opts), { count: frames, ...options });
  const runs = [], checks = {}, heap = [], stats = {};
  // Give each character its first interior, then warm both code paths.
  await trial({ old: true, mode: 'near', count: 84 });
  for (const mode of modes) {
    const a = await trial({ mode, old: true, check: true });
    const b = await trial({ mode, old: false, check: true });
    match(a, b);
    checks[mode] = a.checked;
    if (mode === 'near') {
      const { samples, triangles } = await page.evaluate(() => window.meshCost());
      checks.mesh = { triangles, batches: samples[0].length, previous: describe(samples[0]), current: describe(samples[1]) };
    }
  }
  ok(checks.near.meshes && checks.mixed.meshes && !checks.middle.meshes && !checks.far.meshes);
  for (let i = 0; i < rounds; ++i) {
    for (let j = 0; j < modes.length; ++j) {
      const mode = modes[(j + i) % modes.length];
      const a = await trial({ mode, old: !(i % 2), timed: true });
      const b = await trial({ mode, old: !!(i % 2), timed: true });
      match(a, b);
      runs.push(a, b);
    }
    console.error('[performance] completed timing round ' + (i + 1));
  }
  for (const mode of modes) {
    const pick = old => summary(runs.filter(r => r.mode === mode && r.old === old));
    stats[mode] = { previous: pick(true), current: pick(false) };
  }
  writeFileSync(join(outDir, 'timings.json'), JSON.stringify(runs));
  const session = await page.context().newCDPSession(page);
  for (let i = 0; i < Math.min(2, rounds); i++) {
    for (const mode of ['near', 'mixed']) {
      const a = await sample(session, trial, mode, !i);
      const b = await sample(session, trial, mode, !!i);
      match(a.trace, b.trace);
      heap.push(a.stats, b.stats);
    }
  }
  await session.detach();
  const result = { previous, source, meta, frames, rounds, loadavg: loadavg(), checks, stats, heap };
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(result, null, 2));
  return { meta, checks, mark: [stats.near.previous.hits.mark, stats.near.current.hits.mark], heap: heap.map(t => t.bytes) };
}

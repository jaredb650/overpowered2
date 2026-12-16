// One game, one first impact per tools/shot.mjs process. See docs/notes/gore6/cold.md.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as steady from './lib/steady.mjs';

const fixed = process.env.COLD_FIXED === '1';
const sync = process.env.COLD_SYNC === '1';
const detail = process.env.COLD_DETAIL !== '0';

export async function before(page) {
  if (fixed) await steady.install(page, { seed: 723 });
  await page.addInitScript(q => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: q, autoQuality: false }));
    const clock = window.__pwClock?.builtins.performance ?? performance;
    clock.setResourceTimingBufferSize(5000);
    const links = window.coldLinks = [], indices = window.coldIndices = new WeakMap();
    const proto = WebGL2RenderingContext.prototype, link = proto.linkProgram;
    proto.linkProgram = function (program) {
      indices.set(program, links.length);
      links.push(clock.now());
      return link.call(this, program);
    };
    let seed = 723;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  }, Number(process.env.COLD_Q ?? 3));
}

function instrument({ fixed, sync, detail, ready }) {
  const { game, ctx } = window.__op2;
  const api = window.__exec, lab = window.__lab, r = ctx.render;
  const { renderer } = r, gl = renderer.getContext(), perf = window.__pwClock?.builtins.performance ?? performance;
  const timer = detail && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const gpu = gl.getExtension('WEBGL_debug_renderer_info'), pixel = new Uint8Array(4);
  const result = window.cold = {
    query: location.search, fixed, sync, detail, ready, boot: perf.now(), quality: r.qualityLevel,
    size: r.renderSize(), gpu: gl.getParameter(gpu?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
    parallel: !!gl.getExtension('KHR_parallel_shader_compile'), world: { ...ctx.world?.report },
    initial: renderer.info.programs.length, initialMemory: { ...renderer.info.memory },
    initialPrograms: renderer.info.programs.map(p => ({ i: window.coldIndices.get(p.program), key: p.cacheKey })),
    frames: [], events: [], programs: [], resources: [],
  };
  r.dynamicResolution.enabled = false;
  const now = () => perf.now();
  const run = game.frame.bind(game), draw = r.render.bind(r);
  let actor, i, sample, startAt, last, endAt = Infinity;
  const queries = [], linked = new WeakMap();
  const poll = () => {
    if (!timer) return;
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) result.disjoint = true;
    while (queries.length && gl.getQueryParameter(queries[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [q, frame] = queries.shift();
      frame.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
    }
  };
  if (detail) {
    for (const key of ['linkProgram', 'getProgramInfoLog', 'getProgramParameter', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation',
      'getShaderInfoLog', 'compileShader', 'bufferData', 'bufferSubData', 'texSubImage2D', 'texImage2D']) {
      const call = gl[key].bind(gl);
      gl[key] = (...args) => {
        const t = now();
        const res = call(...args);
        const ms = now() - t;
        if (key === 'linkProgram') {
          const info = { i, pass: r.listMode, index: result.programs.length };
          result.programs.push(info);
          linked.set(args[0], info);
        }
        if (sample && ms > 0.5) (sample.gl ??= []).push({ key, ms, pass: r.listMode, programIndex: linked.get(args[0])?.index });
        return res;
      };
    }
    const submit = renderer.renderBufferDirect.bind(renderer);
    renderer.renderBufferDirect = (...args) => {
      const t = now();
      submit(...args);
      const ms = now() - t;
      if (sample && ms > 1) {
        const mat = args[3], program = renderer.properties.get(mat).currentProgram;
        (sample.draw ??= []).push({ ms, pass: r.listMode, object: args[4].name, mat: mat.name, id: program?.id });
      }
    };
  }
  for (const name of ['enemy:hit', 'execution:start', 'execution:kill', 'enemy:killed', 'execution:end']) {
    ctx.events.on(name, e => {
      if (e.enemy !== actor) return;
      result.events.push({ i, name, kind: e.kind, aborted: e.aborted, region: e.damage?.region });
      if (name === 'execution:end') endAt = i;
    });
  }
  if (api) {
    actor = api.victim();
    i = 0;
    startAt = 12;
    for (const squad of api.o.squads) squad.thinkAt = ctx.time.elapsed + 0.3;
    api.x.force = api.metrics().kind;
    api.wake();
  } else {
    const V = ctx.player.eye.constructor;
    lab.settings.overlay = lab.settings.progression = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.player.pitch = -0.198;
    ctx.weapons.give('smg');
    ctx.weapons.switchTo('smg');
    ctx.weapons.refillMagazines();
    actor = lab.spawner.place('trooper', new V(0, 0, 9 - 1.53), 'off');
    actor.yaw = 0;
    i = -90;
    startAt = 0;
    endAt = 24;
  }
  let seed = 723;
  Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const wound = actor.char.wound.bind(actor.char);
  actor.char.wound = (...args) => {
    const start = now(), value = wound(...args);
    if (sample) sample.wound = (sample.wound ?? 0) + now() - start;
    return value;
  };
  r.render = () => {
    if (!sample) return draw();
    const q = timer && gl.createQuery();
    if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
    const begin = now();
    draw();
    const submitted = now();
    if (q) { gl.endQuery(timer.TIME_ELAPSED_EXT); queries.push([q, sample]); }
    if (sync) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    sample.update = begin - sample.t;
    sample.render = submitted - begin;
    sample.wait = now() - submitted;
  };
  game.frame = draw => {
    if (!draw || result.done) return run(draw);
    poll();
    if (i === startAt && api && !api.x.focus) result.error = 'Execution prompt missing';
    if (i === startAt || i === startAt + 1) ctx.input.simulate(api ? 'melee' : 'fire', i === startAt);
    sample = { i, t: now() };
    if (last) last.interval = sample.t - last.t;
    run(draw);
    sample.total = now() - sample.t;
    sample.calls = r.lastCalls;
    sample.triangles = r.lastTriangles;
    sample.marks = actor.char.book.count;
    sample.active = api?.x.active;
    sample.programs = renderer.info.programs.length;
    if (detail) for (const p of renderer.info.programs) {
      const program = linked.get(p.program);
      if (program && program.id == null) Object.assign(program, { id: p.id, key: p.cacheKey });
    }
    result.frames.push(sample);
    last = sample;
    sample = undefined;
    if (++i >= endAt + 24 || i > 480 || result.error) {
      result.done = true;
      poll();
      for (const [q] of queries) gl.deleteQuery(q);
      result.glError = gl.getError();
      result.links = window.coldLinks;
      result.finalMemory = { ...renderer.info.memory };
      result.resources = perf.getEntriesByType('resource').filter(e => e.responseEnd >= result.boot)
        .map(e => ({ url: new URL(e.name).pathname, start: e.startTime, end: e.responseEnd, bytes: e.transferSize }));
    }
  };
}

export default async function firstImpact(page, { outDir }) {
  const exec = page.url().includes('sandbox=executions');
  const until = exec ? '!!window.__exec' : 'window.__lab && window.__op2?.game.state === "playing"';
  if (fixed) await steady.ready(page, { until, grace: 9 });
  else await page.waitForFunction(until, undefined, { timeout: 100000 });
  const ready = await page.evaluate(() => (window.__pwClock?.builtins.performance ?? performance).now());
  if (fixed) {
    await page.evaluate(() => {
      const time = window.__op2.ctx.time;
      const tick = time.tick.bind(time), split = time.split.bind(time);
      time.tick = () => tick(1 / 60);
      time.split = (_, ms) => split(1 / 60, ms);
    });
    await steady.frames(page, exec ? 180 : 6);
  } else if (exec) {
    await page.waitForFunction('window.__exec.ready', undefined, { timeout: 100000 });
  }
  await page.evaluate(instrument, { fixed, sync, detail, ready });
  if (fixed) {
    for (let i = 0; i < 600; i++) {
      if (await page.evaluate(async () => {
        await window.__pwClock.controller.runFor(16);
        return window.cold.done;
      })) break;
    }
  } else {
    await page.waitForFunction(() => window.cold.done, undefined, { timeout: 60000 });
  }
  const trace = await page.evaluate(() => window.cold);
  writeFileSync(join(outDir, 'cold.json'), JSON.stringify(trace, null, 2));
  if (trace.quality !== Number(process.env.COLD_Q ?? 3) || !trace.done || trace.error || trace.glError || trace.disjoint ||
      !trace.events.some(e => exec ? e.name === 'execution:end' && !e.aborted : e.name === 'enemy:hit')) {
    throw Error(trace.error ?? 'Incomplete trace or GL error');
  }
  const frames = trace.frames.filter(f => f.i >= 0);
  const worst = key => frames.filter(f => f[key] != null).sort((a, b) => b[key] - a[key]).slice(0, 5).map(f => [f.i, +f[key].toFixed(1)]);
  const hit = frames.find(f => f.marks || f.wound != null);
  const first = hit && { i: hit.i, total: hit.total, update: hit.update, render: hit.render, gpu: hit.gpu, wait: hit.wait };
  return { n: frames.length, ready: trace.ready, first, total: worst('total'), interval: worst('interval'),
    events: trace.events, links: trace.links.filter(t => t >= trace.boot).length };
}

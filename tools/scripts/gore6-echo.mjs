// See docs/notes/gore6/echo.md. Use tools/shot.mjs with a private Vite
// server. Each pass boots the real Crucible and runs on its audio clock.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wave } from './gore6-sound.mjs';

const out = process.env.OUT, port = Number(process.env.PORT);
const take = process.env.TAKE ?? 'transit';
assert.ok(Number.isInteger(port) && port > 0 && port !== 5173);
assert.ok(['transit', 'play', 'load', 'views'].includes(take));
const file = suffix => join(out, take + '-' + suffix);

export async function before(page) {
  await page.route('**/echo.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
}

async function boot(page, after) {
  await page.addInitScript(() => {
    // Hold only the automatic frame scheduler. Run the same number of ticks
    // with the same input in each context, leaving Web Audio on its own clock.
    Object.defineProperty(window, '__op2', { configurable: true, set(value) {
      Object.defineProperty(window, '__op2', { configurable: true, writable: true, value });
      value.game.run = () => {};
    } });
    let s = 122;
    Math.random = () => ((s = Math.imul(s, 1664525) + 1013904223 >>> 0) / 4294967296);
  });
  await page.goto('http://127.0.0.1:' + port + '/?contract=crucible&autostart=1&dev=1&echo6=' + Number(after));
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 120000 });
}

// Runs inside the browser. Transit uses the level's real colliders and impact
// events with the game loop held. Play runs input and every game system.
async function record(take) {
  const { ctx, game } = window.__op2, lab = window.__lab;
  const { player, time, audio: engine, gore, physics } = ctx;
  const V = player.position.constructor, up = new V(0, 1, 0);
  const [{ mulberry32 }, { ContactAcoustics }, { Gore6 }] = await Promise.all([
    '/src/core/math.ts', '/src/audio/contactAcoustics.ts', '/src/core/gore6.ts',
  ].map(url => import(url)));
  const live = take === 'play', load = take === 'load';
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  engine.unlock();
  await Promise.race([engine.ready, wait(75000).then(() => { throw Error('Bank timeout'); })]);
  const ac = engine.context, mixer = engine.mixerForTests;
  await ac.resume();
  engine.setVolumes(0.8, 1, 0);
  const seconds = load ? 14 : live ? 5 : 10, rate = ac.sampleRate;
  const hits = [], landings = [], edits = [], starts = [], frames = [], timings = {};
  let actor;
  const step = () => { time.tick(1 / 60); game.frame(false); };
  const look = () => {
    const delta = actor.center.clone().sub(player.eye);
    player.yaw = Math.atan2(-delta.x, -delta.z);
    player.pitch = Math.atan2(delta.y - 0.095, Math.hypot(delta.x, delta.z));
  };
  lab.settings.overlay = lab.settings.progression = false;
  player.modifiers.invulnerable = true;
  ctx.enemies.reset();
  lab.spawner.clearBodies();
  time.elapsed = time.playerElapsed = time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
  time.frame = 60;
  physics.flushQueries();
  player.teleport(new V(-94.5, -5.8, -6), 0);
  if (live) {
    ctx.waves.update = () => {};
    Math.random = mulberry32(927);
    ctx.weapons.give('smg');
    ctx.weapons.give('judge');
    ctx.weapons.switchTo('smg');
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 45; i++) step();
    Math.random = mulberry32(73);
    actor = lab.spawner.place('trooper', new V(-95.5, -5.87, -9.2), 'off');
    actor.health = actor.maxHealth = 3000;
    for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
    actor.yaw = 0;
    for (let i = 0; i < 45; i++) { look(); step(); }
    ctx.events.on('enemy:hit', ({ damage, result }) => {
      hits.push([time.frame, damage.region, result.dealt, damage.point.toArray(), damage.bone]);
    });
  } else {
    // Suppress the ambient bed only in these isolated landings. Keep zone
    // detection, the room convolver, the regular token limits and impacts.
    engine.inRun = false;
    engine.updateZone(player.position);
  }
  ctx.events.on('gore:impact', e => landings.push([time.frame, e.kind, e.strength, e.position.toArray()]));
  const L = new Float32Array(rate * seconds), R = new Float32Array(L.length);
  let first = Infinity, end = null, slips = 0, repeats = 0, gaps = 0, check;
  if (!load) {
    const processor = `class Output extends AudioWorkletProcessor {
      process(inputs) {
        const left = inputs[0][0] || new Float32Array(128);
        this.port.postMessage([currentFrame, left, inputs[0][1] || left]);
        return true;
      }
    }
    registerProcessor('output', Output)`;
    await ac.audioWorklet.addModule(URL.createObjectURL(new Blob([processor], { type: 'text/javascript' })));
    const sink = new AudioWorkletNode(ac, 'output', { channelCount: 2, channelCountMode: 'explicit' });
    sink.port.onmessage = ({ data: [stamp, l, r] }) => {
      if (check) {
        for (let i = 0; i < l.length; i++) {
          check.peak = Math.max(check.peak, Math.abs(l[i]), Math.abs(r[i]));
          check.energy += l[i] ** 2 + r[i] ** 2;
        }
        check.blocks++;
        return;
      }
      if (end === null && stamp < first) return;
      const frame = end ?? stamp;
      if (frame + l.length > first + L.length) return;
      if (stamp !== frame) slips++;
      if (end === null && stamp > first) gaps++;
      const at = frame - first;
      if (at && l.some(v => Math.abs(v) > 1e-4) && l.every((v, i) => v === L[at - l.length + i])) repeats++;
      L.set(l, at);
      R.set(r, at);
      end = frame + l.length;
    };
    mixer.clipper.connect(sink);
    sink.connect(ac.destination);
  }
  await wait(350);
  const baseline = engine.stats();
  let draws = 0, rand, mixMs = 0, rayCount = 0, mixing = false;
  Math.random = () => { draws++; return rand(); };
  const cast = physics.raycastInto.bind(physics);
  physics.raycastInto = (...args) => {
    if (mixing) rayCount++;
    return cast(...args);
  };
  const elapsed = () => +(ac.currentTime - first / rate).toFixed(5);
  const mix = ContactAcoustics.prototype.mix;
  ContactAcoustics.prototype.mix = function(...args) {
    mixing = true;
    rayCount = 0;
    const then = performance.now();
    const buffer = mix.apply(this, args);
    const ms = performance.now() - then;
    mixing = false;
    mixMs += ms;
    const p = this.paths;
    edits.push({ frame: time.frame, t: elapsed(), ms, rays: rayCount, at: args[4].toArray(), ear: args[5].toArray(),
      detail: { ...args[2] }, pressure: args[9], cover: p?.cover, span: p?.span, send: this.send,
      returns: this.space.gain.flatMap((gain, i) => gain > 0 ?
        [{ gain, delay: this.space.delay[i], wall: p?.point[i].toArray() }] : []) });
    return buffer;
  };
  const begin = engine.startVoice.bind(engine);
  engine.startVoice = (...args) => {
    const v = begin(...args);
    if (v) starts.push([time.frame, v.soundId, args[0].lastPick, v.gain, v.pitch, v.sendLevel, elapsed()]);
    return v;
  };
  const at = new V(), ear = new V(), forward = new V();
  const place = (x, y, z, dx, dz, turn = 0) => {
    player.position.set(x, y, z);
    engine.setListener(ear.set(x, y + 1.62, z), forward.set(Math.sin(turn), 0, -Math.cos(turn)), up);
    at.set(x + dx, y + 0.16, z + dz);
  };
  const mark = name => { timings[name] = elapsed(); };
  const land = (speed = 8, wet = false, material = 'flesh') =>
    gore.impacts.land('body', 6, speed, at, 0, 1, { dir: up, wet, material });
  const storm = i => {
    if (i === 0) for (let n = 0; n < 24; n++) {
      gore.chunks.spawn(n % 3 ? 'bone' : 'meat', -94.9 + n % 5 * 0.26, -4.95 + n * 0.073, -8 - n % 3 * 0.25,
        -0.4 + n % 5 * 0.24, -4 - n % 3, -1.3 + n % 4 * 0.18, 0.09);
    }
    if (i % 5 === 0) land(i % 10 ? 8.3 : 10.4, true, 'armored');
    if (i % 3 === 0) gore.impacts.land('limb', 5, 7.7, at, 0, 1, { dir: up, wet: true, material: 'armored' });
  };
  const wallStart = performance.now();
  first = Math.ceil((ac.currentTime + 0.1) * rate / 128) * 128;
  let reduction = 0, duck = 0, taps = 0, worstLate = 0;
  for (let i = 0; i < 60 * seconds; i++) {
    const aim = first / rate + i / 60;
    while (ac.currentTime < aim) {
      if (performance.now() - wallStart > 1000 * (seconds + 12)) throw Error('Stalled audio clock');
      await wait(Math.max(1, (aim - ac.currentTime) * 1000 - 4));
    }
    worstLate = Math.max(worstLate, ac.currentTime - aim);
    rand = mulberry32(40123 + i * 257);
    if (live) {
      if ([18, 148, 206].includes(i)) {
        mark(i === 18 ? 'burst' : i === 148 ? 'heavy' : 'revisit');
        look();
        ctx.input.simulate('fire', true);
      }
      if ([37, 149, 207].includes(i)) ctx.input.simulate('fire', false);
      if (i === 89) ctx.weapons.switchTo('judge');
      step();
    } else {
      time.tick(1 / 60);
      gore.impacts.frame();
      if (load) {
        const j = i % 120;
        place(-94.5, -5.9, -6, -1.3, -3, 0.75 * Math.sin(i * 0.1));
        if (j < 84) storm(j);
        if (j === 111) land();
      } else {
        if (i < 120) place(-94, -5.9, -8, -1.5, -0.5, 0.32 - 1.55 * Math.min(1, Math.max(0, (i - 65) / 17)));
        else if (i < 180) place(-94, -5.9, -37, -1, -3);
        else if (i < 240) place(-105, 8.4, 28, 2, -3);
        else if (i < 360) place(-85, 0, 12, -3, i < 300 ? -3 : -1);
        else place(-94.5, -5.9, -6, -2, -3, 0.48);
        const index = [12, 68, 132, 192, 252, 312, 500].indexOf(i);
        if (index !== -1) {
          mark(['side', 'turn', 'bridge', 'roof', 'clear', 'screen', 'isolated'][index]);
          // Same landing variant when comparing the two sides of the ticket gate.
          if (i === 252 || i === 312) {
            rand = mulberry32(2100);
            engine.sounds.get('body_fall_concrete').lastPick = -1;
          }
          land();
        }
        if (i === 375) mark('pile');
        if (i >= 375 && i < 459) storm(i - 375);
      }
      physics.step(time.dt);
      gore.chunks.update(time.dt);
      engine.reactions.update(time.dt, mixer.currentRoom);
      engine.update();
    }
    const s = engine.stats();
    reduction = Math.min(reduction, mixer.filters.gainReduction);
    duck = Math.max(duck, mixer.duckValue);
    const used = engine.echoes?.taps.filter(a => a.freeAt > ac.currentTime).length ?? 0;
    taps = Math.max(taps, used);
    frames.push([draws, s.voices3d + s.voices2d, s.loadStep, s.clockRate, s.underrunShare, used]);
  }
  await wait(180);
  engine.startVoice = begin;
  physics.raycastInto = cast;
  ContactAcoustics.prototype.mix = mix;
  const stats = engine.stats(), checks = {};
  const db = x => +(20 * Math.log10(Math.max(x, 1e-7))).toFixed(3);
  const measure = (a, b) => {
    let l = 0, r = 0, peak = 0, n = 0;
    for (let i = Math.round(rate * a); i < Math.min(L.length, Math.round(rate * b)); i++) {
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      l += L[i] ** 2;
      r += R[i] ** 2;
      n++;
    }
    return { rms: db(Math.sqrt((l + r) / (2 * n))), left: db(Math.sqrt(l / n)), right: db(Math.sqrt(r / n)), peak: db(peak) };
  };
  const windows = {};
  for (const [key, t] of Object.entries(timings)) {
    windows[key] = { attack: measure(t, t + 0.108), tail: measure(t + 0.38, t + 0.67),
      full: measure(t, t + (key === 'pile' ? 1.5 : 0.8)) };
  }
  if (take === 'transit' && Gore6.echo) {
    // Separate from the recording. Same quiet, real landing through the new
    // wall sends at full level, half gain and both kinds of mute.
    await wait(1500);
    const sound = engine.sounds.get('body_fall_concrete');
    const o = { position: at, variant: 1, pitchJitter: 0, volume: 0.1, dry: true, delay: 0.04, contact: edits[0].detail };
    const before = draws;
    for (const [id, master, sfx] of [['full', 0.8, 1], ['half', 0.8, 0.5], ['muted', 0.8, 0], ['master', 0, 1]]) {
      engine.setVolumes(master, sfx, 0);
      await wait(230);
      time.tick(1 / 60);
      engine.accents.reset();
      check = { peak: 0, energy: 0, blocks: 0 };
      const v = begin(sound, o, { id: '' }, 0);
      if (!v || !engine.echoes?.taps.some(t => t.input === v.dist)) throw Error('Missing return during gain test');
      await wait(520);
      checks[id] = { peak: db(check.peak), rms: db(Math.sqrt(check.energy / rate)), blocks: check.blocks };
      check = null;
    }
    o.volume = 1;
    for (const id of ['priority', 'pressure', 'governor']) {
      await wait(110);
      time.tick(1 / 60);
      engine.setVoicePriority(id === 'priority');
      engine.active = id === 'pressure' ? 35 : 0;
      engine.governor.step = id === 'governor' ? 1 : 0;
      const v = begin(sound, o, { id: '' }, 0);
      if (!v) throw Error('Inaudible guard sample ' + id);
      checks[id] = v.source.buffer === sound.buffers[1] && !engine.echoes.taps.some(t => t.input === v.dist);
      v.stop(0);
    }
    if (before !== draws) throw Error('Additional RNG during guards');
  }
  const result = {
    enabled: Gore6.echo, room: mixer.currentRoom, rate, seconds, timings, windows, starts, hits, landings, edits, draws,
    frames, taps, gaps, repeats, slips, missing: load ? 0 : first + L.length - end, mixMs, reduction, duck, worstLate, checks,
    entire: load ? null : measure(0, seconds), peakVoices: Math.max(...frames.map(f => f[1])),
    worstLoad: Math.max(...frames.map(f => f[2])), clock: Math.min(...frames.map(f => f[3])),
    underruns: Math.max(...frames.map(f => f[4])),
    counts: Object.fromEntries(['played', 'stolen', 'dropped', 'culled', 'collapsed', 'missed', 'invalid',
      'thinnedQuiet', 'thinnedRepeat', 'notRunning'].map(k => [k, stats[k] - baseline[k]])),
  };
  if (live) ctx.render.render();
  if (!load) {
    const pcm = new DataView(new ArrayBuffer(L.length * 4));
    for (let i = 0; i < L.length; i++) {
      pcm.setInt16(i * 4, Math.round(L[i] * 32767), true);
      pcm.setInt16(i * 4 + 2, Math.round(R[i] * 32767), true);
    }
    let binary = '';
    const data = new Uint8Array(pcm.buffer);
    for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
    result.pcm = btoa(binary);
  }
  return result;
}

// Location references. Face the landing area for the screenshots. During
// the listening test the player turns as specified by place() above.
async function views(tab) {
  await boot(tab, true);
  const shots = {};
  for (const [name, ...view] of [
    ['platform', -94, -5.9, -8, -1.5, -0.5],
    ['bridge', -94, -5.9, -37, -1, -3],
    ['roof', -105, 8.4, 28, 2, -3],
    ['gate', -85, 0, 12, -3, -1],
  ]) {
    shots[name] = await tab.evaluate(([x, y, z, dx, dz]) => {
      const { ctx, game } = window.__op2;
      const V = ctx.player.position.constructor;
      ctx.waves.update = () => {};
      window.__lab.settings.overlay = false;
      window.__lab.hint.remove();
      ctx.player.teleport(new V(x, y + 0.1, z), Math.atan2(-dx, -dz));
      for (let i = 0; i < 24; i++) {
        ctx.player.yaw = Math.atan2(-dx, -dz);
        ctx.player.pitch = -0.35;
        ctx.time.tick(1 / 60);
        game.frame(i === 23);
      }
      return { listener: ctx.audio.listener.toArray(), contact: [x + dx, y + 0.16, z + dz] };
    }, view);
    await tab.screenshot({ path: file(name + '.png') });
  }
  return shots;
}

export default async function compare(tab) {
  if (take === 'views') return views(tab);
  const results = {};
  for (const name of ['before', 'after']) {
    const context = await tab.context().browser().newContext({ viewport: { width: 960, height: 600 } });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      await boot(page, name === 'after');
      const { pcm, ...trace } = await page.evaluate(record, take);
      if (take === 'play') await page.screenshot({ path: file(name + '.png') });
      if (pcm) writeFileSync(file(name + '.wav'), wave(trace.rate, Buffer.from(pcm, 'base64')));
      results[name] = trace;
      console.log(name, trace.entire, trace.counts, { edits: trace.edits.length, taps: trace.taps, peak: trace.peakVoices });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
  writeFileSync(file('measures.json'), JSON.stringify(results) + '\n');
  const { before, after } = results;
  assert.equal(before.enabled, false);
  assert.equal(after.enabled, true);
  assert.equal(before.taps, 0);
  assert.ok(after.taps > 0 && after.taps <= 4);
  assert.equal(before.rate, after.rate);
  for (const s of [before, after]) {
    assert.equal(s.room, 'transit');
    assert.equal(s.gaps + s.missing + s.repeats + s.counts.invalid + s.counts.missed + s.counts.notRunning, 0);
    assert.equal(s.worstLoad, 0);
    if (s.entire) assert.ok(s.entire.peak < 0 && s.entire.peak > -20);
  }
  assert.deepEqual(before.hits, after.hits);
  assert.deepEqual(before.landings, after.landings);
  assert.deepEqual(before.frames.map(f => f[0]), after.frames.map(f => f[0]));
  // Background synth trims may differ by a few parts per million
  // between workers. Check every frame, id, take and pitch, then gain.
  const order = r => r.starts.map(([frame, id, variant, , pitch]) => [frame, id, variant, pitch]);
  assert.deepEqual(order(before), order(after));
  assert.ok(before.starts.every((s, i) => Math.abs(s[3] - after.starts[i][3]) < 0.0001));
  assert.equal(before.duck, after.duck);
  if (take === 'transit') {
    const c = after.checks;
    assert.ok(c.priority && c.pressure && c.governor);
    assert.ok(Math.abs(c.full.rms - c.half.rms - 6.02) < 0.15);
    assert.ok(c.master.peak < -80 && c.muted.peak < -80);
    assert.ok(after.edits[0].returns[0].wall[0] > after.edits[0].ear[0]);
    assert.equal(after.edits[3].returns.length, 0);
    assert.equal(after.edits[4].cover, 0);
    assert.equal(after.edits[5].cover, 1);
  }
  if (take === 'play') assert.ok(after.hits.length >= 5);
  return { draws: after.draws, edits: after.edits.length, taps: after.taps, voices: after.peakVoices,
    starts: after.starts.length, clock: after.clock, underruns: after.underruns };
}

// Match each pair in integrated loudness. Keep both takes' internal level
// changes (notably the two sides of the gate) and leave true peak headroom.
function levels(rate, pcm) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-f', 's16le', '-ar', String(rate),
    '-ac', '2', '-i', 'pipe:0', '-af', 'ebur128=peak=true:framelog=verbose', '-f', 'null', '-'], { input: pcm });
  assert.equal(result.status, 0);
  const text = result.stderr.toString();
  const integrated = +text.match(/I:\s*([-0-9.]+) LUFS/)[1];
  const peak = +text.match(/Peak:\s*([-0-9.]+) dBFS/)[1];
  return { integrated, peak };
}

// Independent of the geometry trace. Correlate the two channels of the
// first landing, differenced once to put more weight on transient detail.
function arrival(wav, rate, time) {
  const n = Math.floor(rate * 0.105);
  const start = 44 + 4 * Math.round(rate * time);
  const l = new Float64Array(n), r = new Float64Array(n);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const pos = start + i * 4;
    l[i] = wav.readInt16LE(pos + 4) - wav.readInt16LE(pos);
    r[i] = wav.readInt16LE(pos + 6) - wav.readInt16LE(pos + 2);
    a += l[i] ** 2;
    b += r[i] ** 2;
  }
  let samples = 0, peak = 0;
  for (let lag = 0; lag < 0.02 * rate; lag++) {
    let dot = 0;
    for (let i = lag; i < n; i++) dot += l[i - lag] * r[i];
    if (Math.abs(dot) > Math.abs(peak)) { samples = lag; peak = dot; }
  }
  return { samples, delay: samples / rate, correlation: peak / Math.sqrt(a * b) };
}

export function reel() {
  const parts = [], pairs = [], originals = {}, arrivals = {};
  const trace = JSON.parse(readFileSync(join(out, 'transit-measures.json'), 'utf8'));
  let rate;
  const clips = [
    ['transit', 'platform', 0, 1],
    ['transit', 'bridge-roof', 2, 2],
    ['transit', 'ticket-gate', 4, 2],
    ['transit', 'pile-landing', 6, 3.5],
    ['play', 'burst', 0, 1.5],
    ['play', 'separate', 2.25, 2.5],
  ];
  let time = 0;
  for (const [scene, label, start, length] of clips) {
    const pair = ['before', 'after'].map(name => {
      const id = scene + '-' + name;
      const wav = readFileSync(join(out, id + '.wav'));
      rate ??= wav.readUInt32LE(24);
      assert.equal(rate, wav.readUInt32LE(24));
      originals[id] ??= levels(rate, wav.subarray(44));
      if (label === 'platform') arrivals[name] = arrival(wav, rate, trace[name].timings.side);
      const pos = 44 + Math.round(start * rate) * 4, frames = Math.round(length * rate);
      const pcm = Buffer.from(wav.subarray(pos, pos + frames * 4));
      const fade = Math.round(rate * 0.008);
      for (let i = 0; i < fade; i++) for (const j of [i, frames - 1 - i]) {
        for (const k of [j * 4, j * 4 + 2]) pcm.writeInt16LE(Math.round(pcm.readInt16LE(k) * i / fade), k);
      }
      return { name, pcm, raw: levels(rate, pcm) };
    });
    const target = Math.min(-18, ...pair.map(({ raw }) => raw.integrated - raw.peak - 1));
    const emitted = [];
    for (const { name, pcm, raw } of pair) {
      const gain = target - raw.integrated;
      for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(Math.round(pcm.readInt16LE(i) * 10 ** (gain / 20)), i);
      const output = levels(rate, pcm);
      assert.ok(Math.abs(output.integrated - target) < 0.15 && output.peak <= -0.8);
      parts.push(pcm);
      emitted.push({ name, time, raw, gain, output });
      time += length;
    }
    pairs.push({ scene, label, start, length, emitted });
  }
  arrivals.predicted = trace.after.edits[0].returns[0].delay;
  assert.ok(Math.abs(arrivals.after.delay - arrivals.predicted) < 0.0002 && arrivals.after.correlation > 0.4);
  writeFileSync(join(out, 'listen.wav'), wave(rate, Buffer.concat(parts)));
  writeFileSync(join(out, 'levels.json'), JSON.stringify({ originals, arrivals, pairs }, null, 2) + '\n');
}

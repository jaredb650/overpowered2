// Single-player campaign capture for tools/shot.mjs. Inputs and 60 Hz timing in play.md.
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const takes = {
  docks: {
    seed: 321, fov: 70, warm: 235, lead: 22, count: 153,
    position: [67, 7.88, -26.5], yaw: -2.3, pitch: -0.15, item: "greatsword",
    keys: [["forward", 0, 14], ["fire", 11, 22]],
    look: [[-16, 3, "chest", 0.1], [40, 4, "chest", 0.11], [65, [69.7, 8.35, -22.75], "chest", 0, 0.038], [112, [70.5, 8.0, -23.2], "chest", 0, 0.022]],
  },
  tower: {
    seed: 321, fov: 72, warm: 221, lead: 17, count: 240,
    position: [-27.26, 3.68, -95.2], yaw: -2.45, pitch: -0.15, item: "thresher",
    keys: [["fire", 30, 58], ["fire", 94, 128], ["fire", 176, 195]],
    look: [[-16, 1, "chest", 0.1], [40, 4, "chest", 0.11], [70, 2, "chest", 0.11], [114, 2, "hips"], [134, 3, "chest", 0.1, 0.085], [190, 3, "hips"]],
  },
  yard: {
    seed: 321, fov: 70, warm: 125, lead: 24, count: 190,
    position: [42, 0.09, 50], yaw: -0.55, pitch: -0.15, item: "smg",
    keys: [["forward", 2, 10], ["fire", 28, 43], ["fire", 96, 132], ["forward", 145, 161]],
    look: [[-16, 1, "chest", 0.05], [68, 2, "chest", 0.09], [133, 2, "hips", 0.05, 0.04]],
  },
  atrium: {
    seed: 921, fov: 74, warm: 276, lead: 9, count: 240,
    position: [0.55, 10.4, 4.2], yaw: 0, pitch: -1.16, item: "sword",
    keys: [["slide", 17, 28], ["forward", 96, 102], ["fire", 94, 105], ["fire", 133, 145], ["fire", 167, 175]],
    look: [[-8, 6, "chest", 0.07], [24, 8, "chest", 0.09, 0.035], [183, 8, "hips", 0.03, 0.042]],
  },
  warren: {
    seed: 321, fov: 70, warm: 120, lead: 20, count: 106,
    position: [-2.7, 0.09, 39.6], yaw: -1.36, pitch: -0.15, item: "deuce",
    keys: [["forward", 3, 9], ["fire", 27, 30], ["fire", 68, 72]],
    look: [[-15, 1, "chest", 0.13], [40, 3, "chest", 0.11], [102, 3, "hips"]],
  },
};
const take = process.env.PLAY ?? 'docks';
const cfg = takes[take] ?? JSON.parse(readFileSync(take, 'utf8'));
const stride = Number(process.env.PLAY_STRIDE ?? 1);

export async function before(page) {
  await page.addInitScript(({ seed, fov, warm, count }) => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false, fov, music: 0 }));
    // Hold the normal RAF loop before the first step. startGame still sets up the world and starts the run.
    Object.defineProperty(window, '__op2', { configurable: true, set(api) {
      Object.defineProperty(window, '__op2', { configurable: true, writable: true, value: api });
      api.game.run = () => {};
    } });
    window.seedPlay = seed => {
      Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    };
    window.seedPlay(seed);
    // Step the browser's mix alongside the pictures. The regular graph, voices, limiter and listener remain
    // connected. Streamed music and radio dialogue use media elements, separate from this effects pass.
    window.AudioContext = class extends OfflineAudioContext {
      constructor() { super(2, (warm + count + 1) * 800, 48000); }
      get state() { return super.state === 'closed' ? 'closed' : 'running'; }
      createMediaElementSource(el) { el.muted = true; return this.createGain(); }
    };
  }, cfg);
}

async function capture({ cfg, stride }) {
  const { game, ctx } = window.__op2;
  const { input, time, events, render, player: p, weapons, audio, enemies } = ctx;
  const { seed, warm, count, position, yaw, pitch, item, keys, look } = cfg;
  const { HumanoidBone: H } = await import('/src/characters/rig.ts');
  const V = p.eye.constructor, ac = audio.context, canvas = render.renderer.domElement;
  const gl = render.renderer.getContext(), camera = render.camera;
  render.dynamicResolution.enabled = false;
  audio.unlock();
  await audio.ready;
  window.seedPlay(seed);
  let i = -warm, output;
  const actors = new Map(), samples = [], cues = [], errors = [];
  const vec = a => a?.toArray().map(v => +v.toFixed(5));
  const pos = (a, k) => new V().setFromMatrixPosition(a.char.bones[H[k]].matrixWorld);
  const cue = (name, data) => cues.push({ i, name, ...data });
  const muzzle = ctx.combat.enemyMuzzle.bind(ctx.combat);
  ctx.combat.enemyMuzzle = (from, dir, kind) => {
    cue('enemyMuzzle', { from: vec(from), dir: vec(dir), kind });
    return muzzle(from, dir, kind);
  };
  for (const name of ['enemy:spawned', 'enemy:hit', 'enemy:severed', 'enemy:killed', 'enemy:shieldBroken',
    'weapon:fired', 'weapon:impact', 'player:damaged', 'player:died', 'player:slide', 'player:wetStep',
    'player:slamstart', 'player:dropkill', 'player:slam', 'player:landed', 'gore:impact', 'execution:start', 'execution:kill', 'execution:end']) {
    events.on(name, e => {
      const { enemy: a, damage: d, result: r } = e;
      // The enemy wrapper returns to a pool on death. Follow the same character's skeleton into the fall.
      if (name === 'enemy:killed' && actors.has(a.uid)) {
        const { uid, id, char } = a;
        actors.set(uid, { uid, id, char, health: 0, alive: false, position: a.position.clone(), mode: 'dead' });
      }
      cue(name, { uid: a?.uid ?? e.targetUid, id: a?.id, source: d?.source ?? e.source, region: e.region ?? d?.region,
        point: vec(d?.point ?? e.position ?? e.from ?? e.origin), dir: vec(e.dir), kind: e.kind ?? e.type,
        amount: r?.dealt ?? e.amount, blocked: r?.blocked, killed: r?.killed, hp: a?.health, weapon: e.weapon });
    });
  }
  const stepMixer = async tick => {
    const gate = ac.suspend((Math.round(tick * 800 / 128) * 128 + 0.25) / 48000);
    if (!output) output = ac.startRendering();
    else await ac.resume();
    await gate;
  };
  // Mission starts and assembles its own squads before we move to the selected starting mark.
  const setup = () => {
    if (position) p.teleport(new V(...position), yaw);
    if (pitch != null) p.pitch = pitch;
    if (cfg.bare) weapons.setLoadout([item], { mods: [], exclusiveMods: true });
    else if (item) { weapons.give(item); weapons.switchTo(item); }
  };
  let dx = 0, dy = 0;
  function controls() {
    for (const [action, from, to] of keys) if (i === from || i === to) input.simulate(action, i === from);
    // Ease the mouse toward one character or a world point. No pose, aim or camera writes during a take.
    const cmd = look.findLast(k => k[0] <= i);
    if (!cmd) return [0, 0];
    const [, who, bone = 'chest', offset = 0, speed = 0.058] = cmd;
    const actor = actors.get(who);
    if (actor && actor.uid !== who) return [0, 0];
    if (!actor?.char && !Array.isArray(who)) return [0, 0];
    const v = (actor?.char ? pos(actor, bone) : new V(...who)).sub(p.eye);
    const da = Math.atan2(-v.x, -v.z) - p.yaw;
    const db = Math.atan2(v.y + offset, Math.hypot(v.x, v.z)) - p.pitch;
    const delta = (prev, goal) => prev * .5 + .5 * Math.max(-speed, Math.min(speed, .22 * goal));
    dx = delta(dx, Math.atan2(Math.sin(da), Math.cos(da)));
    dy = delta(dy, db);
    const d = -1 / (p.sensitivity * p.lookScale);
    const move = [Math.round(dx * d), Math.round(dy * d)];
    input.simulateLook(...move);
    return move;
  }
  for (; i < count; ++i) {
    if (i === -cfg.lead) setup();
    for (const a of enemies.alive) if (a.char && (a.position.distanceTo(p.position) < 18 || look.some(l => l[1] === a.uid))) actors.set(a.uid, a);
    const mouse = controls(), draw = i >= -cfg.lead || i % 15 === 0;
    const mix = ac.currentTime, start = performance.now();
    time.tick(1 / 60);
    game.frame(draw);
    if (i >= -cfg.lead) {
      const cpuMs = performance.now() - start, poses = [];
      for (const [uid, a] of actors) {
        if (a.uid !== uid || !a.char || a.position.distanceTo(p.position) > 18) continue;
        if (!a.alive && !ctx.gore.owned.has(a.char)) { actors.delete(uid); continue; }
        const at = bone => vec(pos(a, bone));
        poses.push({ uid, id: a.id, hp: a.health, alive: a.alive, dummy: a.dummy, scripted: a.scriptedNpc,
          frozen: a.frozen, pos: a.alive ? vec(a.position) : at('hips'),
          vel: vec(a.velocity), mode: a.mode, attack: a.attackPhase, marks: a.char.book?.count,
          hips: at('hips'), head: at('head'), chest: at('chest'), footL: at('footL'), footR: at('footR') });
      }
      samples.push({ i, cpuMs, tick: time.frame, real: time.realElapsed, world: time.elapsed, dt: time.dt, mix, mouse,
        pos: vec(p.position), hp: p.health, armor: p.armor, view: [p.yaw, p.pitch], eye: vec(camera.position),
        rotation: vec(camera.quaternion), fov: camera.fov, item: weapons.current, calls: render.lastCalls, poses });
      if (i >= 0 && i % stride === 0) await window.playSave(i, canvas.toDataURL('image/jpeg', stride > 1 ? 0.88 : 0.99).split(',')[1]);
      const error = gl.getError();
      if (error) errors.push([i, error]);
    }
    await stepMixer(i + warm + 1);
  }
  await ac.resume();
  const finished = await output;
  const pcm = new Int16Array(count * 800 * 2);
  for (let channel = 0; channel < 2; ++channel) {
    const data = finished.getChannelData(channel);
    for (let i = 0; i < count * 800; ++i) pcm[i * 2 + channel] = Math.round(data[warm * 800 + i] * 32767);
  }
  let bytes = '', raw = new Uint8Array(pcm.buffer);
  for (let i = 0; i < raw.length; i += 16384) bytes += String.fromCharCode(...raw.subarray(i, i + 16384));
  return { effects: btoa(bytes), url: location.search, cfg, stride, size: render.renderSize(), state: game.state,
    cues, samples, errors, audio: { samples: finished.length, rate: ac.sampleRate, counts: audio.counts } };
}

export default async function play(page, { outDir }) {
  await page.waitForFunction(() => window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  await page.exposeFunction('playSave', (i, data) => writeFileSync(join(outDir, String(i).padStart(4, '0') + '.jpg'), Buffer.from(data, 'base64')));
  const { effects, ...data } = await page.evaluate(capture, { cfg, stride });
  writeFileSync(join(outDir, 'fx.s16le'), Buffer.from(effects, 'base64'));
  writeFileSync(join(outDir, 'trace.json.gz'), gzipSync(JSON.stringify(data)));
  const events = data.cues.filter(e => e.i >= 0);
  const n = event => events.filter(e => e.name === event).length;
  return { size: data.size, state: data.state, errors: data.errors, in: n('enemyMuzzle'), injuries: n('player:damaged'),
    out: n('weapon:fired'), hits: n('enemy:hit'), deaths: n('enemy:killed'), cuts: n('enemy:severed'), hp: data.samples.at(-1).hp };
}

// Render the live execution sandbox from the player's eye. See docs/notes/gore6/executions.md.
// EX_WRITE=1 saves every frame. EX_PICKS=16,20,... saves selected frames. EX_INPUT=1
// waits for the genuine F offer and taps the melee key. EX_HZ selects the game rate.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { Euler, Quaternion } from 'three';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  await steady.install(page, { seed: 723 });
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function record(page, { outDir }) {
  const hz = Number(process.env.EX_HZ || 60);
  if (!Number.isInteger(hz) || hz < 20 || hz > 120) throw Error('Choose a game rate from 20 to 120 Hz');
  const input = process.env.EX_INPUT === '1';
  const stride = process.env.EX_WRITE === '1' ? 1 : Number(process.env.EX_STRIDE || 0);
  const picks = new Set((process.env.EX_PICKS || '').split(',').filter(Boolean).map(Number));
  await steady.ready(page, { until: '!!window.__exec', grace: 9 });
  await page.evaluate(hz => {
    const { time, render } = window.__exec.ctx;
    const tick = time.tick.bind(time), split = time.split.bind(time);
    // The harness's requestAnimationFrame uses 16 ms steps. Give every game
    // frame a full simulation tick, including warmup and the control probe.
    time.tick = () => tick(1 / hz);
    time.split = (_, ms) => split(1 / hz, ms);
    render.dynamicResolution.enabled = false;
  }, hz);
  await steady.frames(page, Math.max(180, 3 * hz));
  const end = await page.evaluate(({ hz, input, rng, fixedShake }) => {
    const api = window.__exec, { ctx, game, x } = api;
    const { player, events, input: controls, weapons, gore, time, viewmodel: rig, render: r } = ctx;
    const { camera, viewCamera, renderer } = r;
    const canvas = renderer.domElement, gl = renderer.getContext(), pixel = new Uint8Array(4);
    const { kind, state, type } = api.metrics();
    const actor = api.victim(), body = actor.char, hands = rig.execHands;
    const scene = x.scenes.find(s => s.id === kind);
    if (!scene || !api.ready) throw Error('Execution sandbox did not settle');
    const audit = window.execAudit = {
      query: location.search, hz, input, fixedShake, kind, state, type,
      size: [canvas.width, canvas.height], start: time.frame,
      timing: [scene.killAt, scene.ragdollAt, scene.drawAt, scene.length, scene.tail],
      events: [], frames: [],
    };
    // Boot may spend a different number of draws on asset setup. Align the
    // first idle squad update as well as the random stream after settling.
    for (const squad of api.o.squads) squad.thinkAt = time.elapsed + 0.3;
    let i = 0, free, seed = 723, calls = 0;
    if (rng) audit.rng = [];
    Math.random = () => {
      calls++;
      if (rng) audit.rng.push([i, new Error().stack.split('\n').slice(2, 6).join(' ').replaceAll(/http:\/\/127.0.0.1:\d+\/|\?t=\d+/g, '')]);
      return (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    };
    // Optional *separate* control. Consume the ordinary rolls but feed only
    // camera shake a repeatable sequence, leaving every other caller alone.
    if (fixedShake) {
      const shake = ctx.camera.updateShake.bind(ctx.camera);
      let noise = 723;
      ctx.camera.updateShake = dt => {
        const next = Math.random;
        Math.random = () => {
          next();
          return (noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0) / 4294967296;
        };
        try { shake(dt); } finally { Math.random = next; }
      };
    }
    for (const name of ['execution:start', 'execution:kill', 'enemy:killed', 'execution:end']) {
      events.on(name, e => {
        if (e.enemy !== actor) return;
        if (name === 'execution:end') free = i;
        const d = e.damage;
        audit.events.push({ i, name, kind: e.kind, aborted: e.aborted, health: e.health, armor: e.armour,
          source: d?.source, region: d?.region, amount: d?.amount, gibbed: e.gibbed, sliced: e.sliced });
      });
    }
    const transform = o => [...o.position.toArray(), ...o.quaternion.toArray()];
    const matrix = b => b.matrixWorld.elements.slice(0, 15);
    const bones = list => list.map(b => b ? matrix(b) : null);
    const arm = (a, target) => ({
      shown: a.mesh.visible, rig: bones(a.bones),
      target: target.shown ? [...transform(target), ...target.pose, target.trigger] : null,
    });
    const perf = window.__pwClock.builtins.performance;
    const run = game.frame.bind(game);
    game.frame = draw => {
      if (free !== undefined && i === free + 1) controls.simulate('right', true);
      if (free !== undefined && i === free + 1 + Math.round(hz / 8)) controls.simulate('right', false);
      const start = perf.now();
      run(draw);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const ms = perf.now() - start;
      if (gl.getError() || !draw) throw Error('Missing game render at ' + i);
      const hang = gore.hanging.list.find(t => t.char === body);
      const cleave = gore.cleaveHold();
      const props = {};
      for (const [name, prop] of Object.entries(hands.props)) {
        if (prop?.shown) props[name] = matrix(prop.model.root);
      }
      const mark = body.book, surface = body.root.getObjectByName('torn-surface');
      const split = gore.ysplits.list.find(s => s.mounted && s.char === body);
      const canyon = gore.canyon.canyons.find(c => c.on && c.char === body);
      const model = rig.def?.model.root;
      const metrics = x.metrics;
      const frame = {
        i, ms, calls,
        flags: { sleeve: metrics.armEndSeen, player: metrics.playerThroughWall, trunk: metrics.victimThroughWall,
          contactL: metrics.contactErrL, contactR: metrics.contactErrR },
        clock: [time.frame, time.playerElapsed, time.elapsed, time.scale, x.run?.t],
        shake: [ctx.camera.shakeP, ctx.camera.shakeR, ctx.camera.shakeY, ctx.camera.trauma],
        camera: [...transform(camera), camera.fov, viewCamera.fov],
        view: transform(viewCamera),
        player: [...player.position.toArray(), ...player.eye.toArray(), player.yaw, player.pitch],
        simulation: [...player.pos.toArray(), ...player.velocity.toArray()],
        controls: { active: x.active, parked: player.parked, hands: hands.owner, locked: weapons.inputLocked(),
          holstered: weapons.holstered, model: weapons.current, bayonet: weapons.bayonetUp, mag: weapons.slots[weapons.current]?.ammo.mag },
        equipped: model?.visible ? matrix(model) : null,
        hands: [arm(rig.armL, hands.L), arm(rig.armR, hands.R)], props,
        bones: bones(body.bones),
        damage: { alive: actor.alive, hp: actor.health, detached: [...body.severed],
          rag: !!gore.owned.get(body)?.rag, marks: mark.count, open: mark.open,
          tether: hang?.to, gap: hang ? gore.hangGap(body) : null, held: !!cleave,
          canyon: canyon ? [canyon.carve, canyon.opened] : null, y: !!split,
          shape: cleave ? { ...cleave.shape } : null, cap: body.activeCaps.size,
          snap: gore.whip.legs.map(l => l.thrown), pieces: gore.sliced.count, limbs: gore.limbs.length },
        pivots: split?.halves.map(h => matrix(h.pivot)),
        fragments: gore.sliced.halves.map(h => [...h.p.toArray(), ...h.q.toArray(), !!h.ragRoot, ...bones(h.ragBones ?? [])]),
        loose: gore.limbs.map(l => l.rag.parts.map(p => matrix(l.piece.bones[p.bone]))),
        snapped: gore.whip.legs.map(l => l.joints.map(p => p.toArray())),
        fx: { folds: gore.pours.parting.folds?.pieces.filter(f => f.live).length ?? 0,
          torn: surface?.visible ? surface.geometry.drawRange.count : 0,
          grids: mark.bulk?.active.map(v => v.region), retained: mark.retainedCuts,
          inside: !!body.inside?.visible, draws: r.lastCalls },
      };
      audit.frames.push(frame);
      if (window.execSave) window.execImage = canvas.toDataURL('image/jpeg', 0.966).split(',')[1];
      i++;
    };
    // Keep a short run-in. Input runs wait for the prompt while the sandbox
    // holds the starting state and the normal action picker checks eligibility.
    if (input) { x.force = kind; api.wake(); }
    window.execStart = () => {
      if (!input) { if (!api.play()) throw Error('Cannot start ' + kind); return; }
      if (!x.focus) throw Error('No live F prompt for ' + kind);
      controls.simulate('melee', true);
    };
    return Math.ceil((scene.length + (scene.tail ?? 0) + (state === 'air' ? 0.6 : 0) + 0.8) * hz);
  }, { hz, input, rng: process.env.EX_RNG === '1', fixedShake: process.env.EX_FIX_SHAKE === '1' });
  const lead = Math.ceil(hz / 5);
  for (let i = 0; i <= end + lead; i++) {
    const save = (stride > 0 && i % stride === 0) || picks.has(i);
    const jpg = await page.evaluate(async ({ save, offset, input }) => {
      window.execSave = save;
      if (!offset) window.execStart();
      if (offset === 1 && input) window.__exec.ctx.input.simulate('melee', false);
      await window.__pwClock.controller.runFor(16);
      if (save) return window.execImage;
    }, { save, offset: i - lead, input });
    if (save) writeFileSync(join(outDir, String(i).padStart(4, '0') + '.jpg'), Buffer.from(jpg, 'base64'));
  }
  const trace = await page.evaluate(() => JSON.stringify({
    ...window.execAudit, metrics: window.__exec.x.readMetrics(),
    sceneMetrics: window['__' + window.execAudit.kind + 'Metrics'],
  }));
  writeFileSync(join(outDir, 'trace.json.gz'), gzipSync(trace));
  const { frames, events, metrics, size, kind } = JSON.parse(trace);
  const ms = frames.filter(f => f.controls.active).map(f => f.ms).sort((a, b) => a - b);
  const ends = events.filter(e => e.name === 'execution:end');
  const free = ends[0]?.i, released = frames[free]?.controls;
  if (metrics.id !== kind || frames.length !== end + lead + 1 || metrics.kills !== 1 ||
    events.filter(e => e.name === 'execution:kill').length !== 1 || ends.length !== 1 || ends[0].aborted ||
    !released || released.locked || released.parked || released.hands === 'exec' ||
    frames.at(-1).controls.locked || frames.at(-1).damage.alive)
    throw Error('Incomplete execution, inspect trace');
  return { hz, input, size, lead, frames: frames.length, events, metrics,
    median: ms[Math.ceil(ms.length / 2) - 1], p95: ms[Math.ceil(ms.length * .95) - 1] };
}

/** Compare the actual draw matrices, including the recovery after the
 * execution system has stopped updating its own frame counters. */
export function compare(previous, current) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const key of ['kind', 'state', 'type', 'hz', 'input', 'fixedShake', 'size', 'start', 'timing']) {
    if (!same(previous[key], current[key])) throw Error('Unmatched take: ' + key);
  }
  const query = t => {
    const params = new URLSearchParams(t.query);
    params.delete('gore6');
    return params.toString();
  };
  if (query(previous) !== query(current)) throw Error('Different scene settings');
  const { kind, frames, events, metrics } = current;
  if (previous.frames.length !== frames.length) throw Error('Unmatched durations');
  const at = name => events.find(e => e.name === name)?.i;
  const start = at('execution:start'), kill = at('enemy:killed'), end = at('execution:end');
  if ([start, kill, end].some(i => !Number.isInteger(i))) throw Error('Missing event for ' + kind);
  const changed = {}, first = {}, peak = {};
  function difference(key, i) {
    changed[key] = (changed[key] ?? 0) + 1;
    first[key] ??= i;
  }
  function max(key, value) {
    if (!Number.isFinite(value)) throw Error('Invalid ' + key);
    peak[key] = Math.max(peak[key] ?? 0, value);
  }
  const mm = (a, b, i = 0) => 1000 * Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
  // CameraRig writes its Euler angles in YXZ order. Keep the actual
  // rotation difference and separately measure the track without jitter.
  const rotation = f => new Quaternion().fromArray(f.camera, 3);
  const steadyView = f => {
    const e = new Euler().setFromQuaternion(rotation(f), 'YXZ');
    e.x -= f.shake[0];
    e.y -= f.shake[2];
    e.z -= f.shake[1];
    return new Quaternion().setFromEuler(e);
  };
  const degrees = (a, b) => {
    const r = a.invert().multiply(b);
    return 360 / Math.PI * Math.atan2(Math.hypot(r.x, r.y, r.z), Math.abs(r.w));
  };
  for (const b of frames) {
    const a = previous.frames[b.i];
    for (const key of ['clock', 'controls', 'player', 'simulation', 'calls', 'shake', 'camera', 'view', 'hands', 'props', 'equipped',
      'bones', 'pivots', 'fragments', 'loose', 'snapped', 'fx']) {
      if (!same(a[key], b[key])) difference(key, b.i);
    }
    for (const key of new Set([...Object.keys(a.damage), ...Object.keys(b.damage)])) {
      if (!same(a.damage[key], b.damage[key])) difference(key, b.i);
    }
    if (!same(a.camera.slice(7), b.camera.slice(7))) difference('fov', b.i);
    if (a.shake[3] !== b.shake[3]) difference('trauma', b.i);
    max('eyeMM', mm(a.camera, b.camera));
    max('cameraDeg', degrees(rotation(a), rotation(b)));
    max('trackDeg', degrees(steadyView(a), steadyView(b)));
    max('playerMM', mm(a.player, b.player));
    max('aimDeg', 180 / Math.PI * Math.hypot(a.player[6] - b.player[6], a.player[7] - b.player[7]));
    for (let j = 0; j < b.bones.length; j++) {
      const offset = mm(a.bones[j], b.bones[j], 12);
      max(b.i < kill ? 'liveBoneMM' : 'afterBoneMM', offset);
    }
    for (const side of [0, 1]) {
      const u = a.hands[side], v = b.hands[side];
      if (u.shown !== v.shown) difference('visibility' + side, b.i);
      if (u.shown && v.shown) {
        const wrist = mm(u.rig[3], v.rig[3], 12);
        max('wristMM', wrist);
        max(b.i < kill ? 'liveWristMM' : 'afterWristMM', wrist);
        max('elbowMM', mm(u.rig[1], v.rig[1], 12));
      }
    }
  }
  const draw = frames.find(f => f.i > start && !f.controls.holstered)?.i;
  // Displacement along player right rejects a residual fall or forward drift.
  const [x, , z, , , , yaw] = frames[end].player;
  const right = f => 1000 * ((f.player[0] - x) * Math.cos(yaw) - (f.player[2] - z) * Math.sin(yaw));
  const reached = frames.find(f => f.i > end && right(f) > 0.1)?.i;
  const movement = right(frames[end + Math.round(current.hz / 8)]);
  const simStart = frames[end].simulation;
  const simReached = simStart && frames.find(f => f.i > end && (
    (f.simulation[0] - simStart[0]) * Math.cos(yaw) - (f.simulation[2] - simStart[2]) * Math.sin(yaw)
  ) > 0.0001)?.i;
  const recovered = frames.slice(end).every(({ controls: c }) => !c.locked && !c.parked && !c.active && c.hands !== 'exec');
  const active = frames.filter(f => f.controls.active).map(f => f.ms).sort((a, b) => a - b);
  const timing = p => active[Math.ceil(active.length * p) - 1];
  return { kind, samples: frames.length, start, kill, draw, end, reached, simReached, movement, recovered, peak, first, changed,
    eventsMatch: same(previous.events, events), kills: metrics.kills, playerDamage: metrics.playerDamage,
    sleeve: metrics.armEndSeen, throughWall: metrics.playerThroughWall || metrics.victimThroughWall,
    speed: [timing(.5), timing(.95)] };
}

// The setups in the December sweep, grouped by the options needed to
// present each variant. List one shot command's parameters per line.
function list() {
  const film = new Set(['katanaFace', 'katanaBisect', 'furrowSwitchback', 'whipSnap']);
  const scenes = (opts, ids) => {
    for (const id of ids.split(' ')) {
      const [w, h] = film.has(id) ? [1920, 1080] : [1280, 720];
      console.log([id, 'exec=' + id + opts, id === 'airTakedown' ? 0 : 1, w, h].join('\t'));
    }
  };
  scenes('', 'pistol knife grenade headRip boneSpear spearHand faceDent');
  scenes('&state=floor', 'floorPistol floorKnife stomp');
  scenes('&state=floor&weapon=sword', 'katanaStab katanaReversal');
  scenes('&weapon=sword', 'katanaDraw katanaBehead katanaSkewer katanaCuts katanaRise katanaSpin katanaFace katanaBash katanaBisect katanaYSplit');
  scenes('&weapon=sword&armed=1', 'katanaDisarm');
  scenes('&state=kneel', 'headChop furrowSwitchback');
  scenes('&state=floor&behind=1', 'whipSnap');
  scenes('&state=back', 'takedownStab takedownBack takedownSlit');
  scenes('&state=back&type=brute', 'takedownBrute');
  scenes('&weapon=greatsword', 'claymoreCrownfall claymoreUndertow claymoreReaper claymoreSaltire claymoreBreaker claymoreMillwheel');
  scenes('&state=floor&weapon=greatsword', 'claymoreAnvil claymoreStake');
  scenes('&state=fours&weapon=knife', 'foursFace');
  scenes('&state=fours&weapon=smg', 'foursStock');
  scenes('&state=fours&weapon=judge', 'foursPistol');
  scenes('&state=fours&weapon=sword', 'katanaFours');
  scenes('&state=fours&weapon=greatsword', 'claymoreFours');
  scenes('&state=fours', 'furrowFours');
  scenes('&weapon=furrow', 'furrowRam furrowReap furrowCrosscut furrowTriple furrowTwist');
  scenes('&furrowScope=1&furrowLong=1', 'furrowLift');
  scenes('&state=floor&weapon=furrow', 'furrowPin furrowChop');
  scenes('&weapon=smg&state=air&behind=1', 'airTakedown');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const traces = process.argv.slice(2);
  if (traces.length === 1 && traces[0] === '--list') {
    list();
  } else {
    if (traces.length !== 2) throw Error('Pass --list or the previous and current trace.json.gz paths');
    const read = file => JSON.parse(gunzipSync(readFileSync(file)));
    console.log(JSON.stringify(compare(read(traces[0]), read(traces[1])), null, 2));
  }
}

// The katana on the Test Range for tools/clip.mjs (video WITH sound), with a log of every sound the audio engine was asked for
// while recording: what started, at what gain after distance, and what was dropped and why (collapsed by perFrame, thinned,
// culled, dropped for its family or the budget, a voice stolen, no buffer so a fallback played).
//
//   KAT=chain node tools/clip.mjs --port <yours> --url "/?map=range" --script tools/scripts/katana-clip.mjs --seconds 4 \
//     --w 1440 --h 900 --out tools/out/<you>/chain.mp4
//
// KAT as tools/scripts/katana-range.mjs, plus hits (the chain at troopers that do not die) crowd (twelve troopers), armor (a Brute's plates), machine (a Skitter), wall (two
// swings at the floor) and behead (one cut at a trooper's neck, KAT_PITCH to aim): chain (three slashes at three troopers, then the tornado), stab (one stab at a trooper
// 3 m off), stabkill (the same, the trooper on 1 health), guard (six blocks, then a parry). The `during` result has the log:
// `sounds` (one row a request, `t` in ms since the first input, `ac` the audio clock), `inputs`, and the engine's counters.
const KAT = process.env.KAT ?? 'chain';
/** KAT_NOBED=1 silences the room's ambience bed (`amb_*`), to measure the katana's own sounds alone. */
const NOBED = process.env.KAT_NOBED === '1';
/** KAT_SOLO=<regexp>: only sound ids it matches are played (the rest are logged as `solo-dropped`), to measure one layer of the mix alone. */
const SOLO = process.env.KAT_SOLO ?? '';

/** KAT_SLOWNET=<ms>: every sound file arrives that much later, as on the public site over an ordinary connection. */
export async function before(page) {
  const ms = Number(process.env.KAT_SLOWNET ?? 0);
  if (ms > 0) await page.route('**/audio/sfx/**', async route => { await new Promise(r => setTimeout(r, ms)); await route.continue(); });
}

export default async function setup(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(250);
  }
  // Every sound loaded first (the bank finishes about 1 to 2 s after the range starts): a sound asked for before its file has
  // decoded plays its fallback or nothing, which a player a minute into a run never hears.
  // KAT_FRESH=1 skips that wait, as a player drawing the katana the moment the range opens (and as the first clips were made).
  let loadMs = 0;
  for (let i = 0; i < 240 && !(loadMs > 0) && process.env.KAT_FRESH !== '1'; i++) {
    loadMs = await page.evaluate(() => window.__op2.ctx.audio.bank?.stats.loadMs ?? 0).catch(() => 0);
    if (!(loadMs > 0)) await h.sleep(250);
  }
  await page.mouse.click(400, 500);
  await h.sleep(300);
  await page.evaluate(arg => {
    const [KAT, nb, PITCH, ...solo] = arg.split(',');
    const SOLO = solo.join(',') ? new RegExp(solo.join(',')) : null;
    const NOBED = nb === 'true';
    const lab = window.__lab;
    const { ctx } = window.__op2;
    ctx.audio.setVolumes(0.8, 1, 0);
    if (NOBED) {
      const A = ctx.audio;
      const startLoop = A.startLoop.bind(A);
      A.startLoop = (id, o) => startLoop(id.startsWith('amb_') ? '__none__' : id, o);
      for (const v of A.pool2d.all) if (v.soundId?.startsWith('amb_')) v.cut();
    }
    Object.assign(lab.settings, { ai: 'off', overlay: false });
    lab.changed();
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 0), 0);
    lab.draw('sword');
    const at = (ahead, side) => new V(side, 0, -ahead);
    if (KAT === 'chain' || KAT === 'hits') {
      lab.spawner.place('trooper', at(2.3, 0), 'off');
      lab.spawner.place('trooper', at(2.6, 1.0), 'off');
      lab.spawner.place('trooper', at(2.6, -1.0), 'off');
      lab.spawner.place('trooper', at(3.6, 0.1), 'off');
    } else if (KAT === 'crowd') {
      // Twelve troopers in an arc 1.8 to 2.8 m off: a crowd for the chain, to see whether a busy mix thins the katana's hits.
      for (let i = 0; i < 12; i++) {
        const a = -0.9 + (1.8 * i) / 11;
        const r = 1.8 + (i % 3) * 0.5;
        lab.spawner.place('trooper', at(r * Math.cos(a), r * Math.sin(a)), 'off');
      }
    } else if (KAT === 'behead') {
      // A beheading: swings 1 and 2 cut the air (they cut on a steep plane, splitting a body lengthwise); a trooper is put
      // in front for swing 3, the flat cut, at his neck (KAT_PITCH), on 1 health so it kills him standing.
    } else if (KAT === 'armor') {
      lab.spawner.place('juggernaut', at(2.4, 0), 'off');
    } else if (KAT === 'machine') {
      lab.spawner.place('skitter', at(1.9, 0), 'off');
    } else if (KAT === 'stab' || KAT === 'stabkill') {
      lab.spawner.place('trooper', at(3.2, 0), 'off');
    }
    window.__aim = () => {
      P.teleport(new V(0, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = KAT === 'wall' ? -1.05 : KAT === 'machine' ? -0.35 : KAT === 'behead' ? Number(PITCH || 0.05) : -0.06;
    };
    window.__aim();

    // Every body cut: where the plane went, against the head, the base of the neck and the hips (gore.slice).
    window.__cuts = [];
    const G = ctx.gore;
    if (G.slice) {
      const slice = G.slice.bind(G);
      G.slice = (char, point, normal, damage) => {
        const pos = i => { const v = new V(); v.setFromMatrixPosition(char.bones[i].matrixWorld); return v; };
        const neck = char.rig.bones.findIndex(b => /neck/i.test(b.name ?? ''));
        const side = v => +(v.clone().sub(point).dot(normal)).toFixed(3);
        const head = neck >= 0 ? G.headAt?.(char, neck) : null;
        window.__cuts.push({ y: +point.y.toFixed(2), n: [normal.x, normal.y, normal.z].map(x => +x.toFixed(2)), head: head && side(head), neck: neck >= 0 ? side(pos(neck)) : null, hips: side(pos(0)), offHead: G.cutsHeadOff?.(char, point, normal) });
        return slice(char, point, normal, damage);
      };
    }

    // The log: wrap the engine's own entry points (nothing it does changes).
    const A = ctx.audio;
    const log = (window.__sndLog = []);
    window.__sndT0 = null;
    const tNow = () => (window.__sndT0 === null ? -1 : Math.round(performance.now() - window.__sndT0));
    const dist = o => {
      const p = o?.position;
      if (!p) return null;
      const l = A.listener;
      return +Math.hypot(p.x - l.x, p.y - l.y, p.z - l.z).toFixed(2);
    };
    const play = A.play.bind(A);
    A.play = (id, options) => {
      const s = A.find?.(id);
      if (window.__sndT0 !== null) {
        log.push({ t: tNow(), f: ctx.time.frame, ac: +A.ac.currentTime.toFixed(3), call: 'play', id, kind: s?.def.kind, loaded: s ? !!s.buffers || s.def.kind !== 'sample' : null, d: dist(options), vol: options?.volume, pitch: options?.pitch });
      }
      if (SOLO && !SOLO.test(id)) return;
      return play(id, options);
    };
    const startVoice = A.startVoice.bind(A);
    A.startVoice = (sound, options, layer, when) => {
      const before = { ...A.counts };
      const v = startVoice(sound, options, layer, when);
      if (window.__sndT0 !== null) {
        const changed = Object.keys(before).filter(k => A.counts[k] !== before[k]);
        log.push({
          t: tNow(), f: ctx.time.frame, call: 'voice', id: sound.def.id, layer: layer?.id, d: dist(options),
          started: !!v, why: changed.join(','), gain: v ? +v.loudness.toFixed(4) : null,
          defVol: +sound.def.volume.toFixed(3), trim: +sound.trim.toFixed(3), prio: sound.def.priority, family: sound.def.family ?? null,
          slowmo: A.slowmo, active: A.active, budget: A.governor.budget,
        });
      }
      return v;
    };
  }, [KAT, NOBED, process.env.KAT_PITCH ?? '', SOLO].join(','));
  await h.sleep(900);
  await page.evaluate(() => window.__aim());
  await h.sleep(50);
  const unloaded = await page.evaluate(() => [...window.__op2.ctx.audio.sounds.values()].filter(s => s.def.kind === 'sample' && !s.buffers).map(s => s.def.id));
  return { kat: KAT, bankLoadMs: Math.round(loadMs), unloadedAtSetup: unloaded.length, katanaUnloaded: unloaded.filter(id => id.startsWith('katana_')).length };
}

export async function during(page) {
  return page.evaluate(([KAT, SPAWN]) => new Promise(done => {
    const { ctx } = window.__op2;
    const input = ctx.input;
    const P = ctx.player;
    const inputs = [];
    window.__sndT0 = performance.now();
    const liveAtStart = [...ctx.audio.pool2d.all, ...ctx.audio.pool3d.all].filter(v => v.soundId !== null && !v.releasing).map(v => `${v.soundId}:${(v.loudness ?? 0).toFixed(2)}`);
    ctx.audio.mixer.enableMeters?.();
    ctx.audio.mixer.peakPre = 0;
    ctx.audio.mixer.peakPost = 0;
    const t0 = window.__sndT0;
    const shot = side => () => {
      const from = P.eye.clone().addScaledVector(P.forward, 14);
      from.x += side;
      from.y += 0.2;
      const to = P.eye.clone();
      to.y -= 0.35;
      ctx.combat.fireRay(from, to.sub(from).normalize(), { damage: 12, source: 'trooper', team: 'enemy', tracer: 'enemy' });
    };
    const key = (a, on) => () => input.simulate(a, on);
    const plan = {
      chain: [[6, key('fire', true)], [58, key('fire', false)], [100, key('aim', true)], [103, key('aim', false)]],
      crowd: [[6, key('fire', true)], [100, key('fire', false)], [104, key('aim', true)], [107, key('aim', false)]],
      armor: [[6, key('fire', true)], [40, key('fire', false)]],
      machine: [[6, key('fire', true)], [40, key('fire', false)]],
      wall: [[6, key('fire', true)], [40, key('fire', false)]],
      // Swings 1 and 2 cut on a steep plane (they split a body lengthwise); swing 3 is the flat cut, so he lives to it.
      behead: [[6, key('fire', true)], [SPAWN, () => {
        window.__lab.spawner.place('trooper', new P.position.constructor(0, 0, -2.0), 'off');
        for (const e of ctx.enemies.alive) e.health = 1;
      }], [58, key('fire', false)]],
      hits: [[6, key('fire', true)], [58, key('fire', false)], [100, key('aim', true)], [103, key('aim', false)]],
      stab: [[6, key('aim', true)], [9, key('aim', false)]],
      stabkill: [[6, key('aim', true)], [9, key('aim', false)]],
      guard: [
        [6, key('aim', true)],
        [50, shot(0.6)], [57, shot(-0.4)], [64, shot(0.2)], [71, shot(-0.7)], [78, shot(0.5)], [85, shot(-0.2)],
        [100, key('aim', false)], [108, key('aim', true)], [138, shot(0.3)], [156, key('aim', false)],
      ],
    }[KAT].map(([f, fn], i) => [f, fn, i]);
    if (KAT === 'stabkill') for (const e of ctx.enemies.alive) e.health = 1;
    // hits: the troopers take the chain without dying, so every blow is a plain hit (`katana_flesh_hit`).
    if (KAT === 'hits' || KAT === 'armor' || KAT === 'machine') for (const e of ctx.enemies.alive) e.health = 5000;
    const kills = [];
    const offKill = ctx.events.on?.('enemy:killed', k => kills.push({ t: Math.round(performance.now() - t0), sliced: !!k.sliced, source: k.damage?.source }));
    const severs = [];
    const offSever = ctx.events.on?.('enemy:severed', s => severs.push({ t: Math.round(performance.now() - t0), part: s.part ?? s.zone ?? s.limb }));
    let f = 0;
    const tick = () => {
      f++;
      while (plan.length && f >= plan[0][0]) {
        const [, fn, i] = plan.shift();
        inputs.push({ i, t: Math.round(performance.now() - t0), frame: ctx.time.frame });
        fn();
      }
      if (plan.length) requestAnimationFrame(tick);
      else setTimeout(() => {
        offKill?.();
        offSever?.();
        done({ inputs, kills, severs, sounds: window.__sndLog, counts: { ...ctx.audio.counts }, meters: { pre: ctx.audio.mixer.peakPre, post: ctx.audio.mixer.peakPost }, liveAtStart, cuts: window.__cuts });
      }, 1800);
    };
    requestAnimationFrame(tick);
  }), [KAT, Number(process.env.KAT_SPAWN ?? 40)]);
}

// The katana on the Test Range for tools/clip.mjs (video WITH sound), with a log of every sound the audio engine was asked for
// while recording: what started, at what gain after distance, and what was dropped and why (collapsed by perFrame, thinned,
// culled, dropped for its family or the budget, a voice stolen, no buffer so a fallback played).
//
//   KAT=chain node tools/clip.mjs --port <yours> --url "/?map=range" --script tools/scripts/katana-clip.mjs --seconds 4 \
//     --w 1440 --h 900 --out tools/out/<you>/chain.mp4
//
// KAT as tools/scripts/katana-range.mjs, plus hits (the chain at troopers that do not die) crowd (twelve troopers), armor (a Brute's plates), machine (a Skitter), wall (two
// swings at the floor) and behead (one cut at a trooper's neck, KAT_PITCH to aim): chain (three slashes at three troopers, then the tornado), stab (one stab at a trooper
// 3 m off), stabkill (the same, the trooper on 1 health), guard (six blocks, then a parry), reel (about 11 s: the chain held
// through three groups of troopers, turning to each, then a beheading with swing 3, the flat cut, at neck height), combos
// (cleave, tornado, flying slash and flurry one after another, each on its own troopers, a quick look round between them,
// --seconds 14), and the cuts of 2026-12-06 (katana-cuts branch): neck (three flat swipes at neck height, three beheadings),
// joints (a hand, both forearms with the belly, both shins, an arm at the shoulder, then both forearms at the elbows across
// a husk's belly), stab (two stabs into a man who lives, one that kills, then the camera held on the holes), shake (the chain
// on tough troopers, then a swing into the floor) and gash (KAT=gash: three swings at different angles on one tough trooper,
// then held on him). The `during` result has the log:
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
    } else if (KAT === 'reel') {
      // Three groups, ahead, to the left and to the right: [ahead, side, health] in the frame of the way the group is faced.
      // Tough men (300) lose limbs before they fall; men on 1 health are cut in two.
      const groups = [
        [0, [[2.2, 0, 300], [2.5, 0.9, 1], [2.5, -0.9, 300], [3.4, 0.2, 1]]],
        [Math.PI / 2, [[2.2, 0.2, 1], [2.4, -0.9, 300], [2.6, 1.0, 300], [3.3, -0.1, 1]]],
        [-Math.PI / 2, [[2.2, -0.2, 300], [2.4, 0.9, 1], [2.6, -1.0, 1], [3.3, 0.3, 300]]],
      ];
      window.__reelHealth = [];
      for (const [yaw, men] of groups) {
        const f = [-Math.sin(yaw), -Math.cos(yaw)], r = [Math.cos(yaw), -Math.sin(yaw)];
        for (const [ahead, side, hp] of men) {
          lab.spawner.place('trooper', new V(f[0] * ahead + r[0] * side, 0, f[1] * ahead + r[1] * side), 'off');
          window.__reelHealth.push(hp);
        }
      }
    }
    window.__reelPitch = Number(PITCH || -0.01);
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
  // KAT=plates: the rifleman's plate carrier and helmet (enemies/wounds/armour.ts), to fit on the range's troopers (who wear none).
  // KAT_CHEST, KAT_BELLY, KAT_NECK, KAT_HEAD, KAT_STEEP: the camera's pitch for each of its cuts.
  if (KAT === 'plates') await page.evaluate(async pitches => {
    const A = await import('/src/enemies/wounds/armour.ts');
    window.__kits = { rifle: A.ARMOUR.rifle, helmet: [A.HELMET] };
    window.__pitches = pitches;
  }, Object.fromEntries(['CHEST', 'BELLY', 'NECK', 'HEAD', 'STEEP'].filter(k => process.env[`KAT_${k}`]).map(k => [k, Number(process.env[`KAT_${k}`])])));
  // KAT_BEFORE=1: the cut breaks no armour (the build before katana-armor-break), for a before/after pair.
  if (KAT === 'plates' && process.env.KAT_BEFORE === '1') await page.evaluate(() => { window.__op2.ctx.enemies.model.cutArmour = () => {}; });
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
    if (['reel', 'combos', 'neck', 'joints', 'stab2', 'shake', 'gash', 'plates', 'owner', 'stabhit'].includes(KAT)) {
      const lab = window.__lab;
      const V = P.position.constructor;
      const a = ctx.viewmodel.a;
      const kills = [];
      const severs = [];
      const offKill = ctx.events.on?.('enemy:killed', k => kills.push({ t: Math.round(performance.now() - t0), sliced: !!k.sliced, source: k.damage?.source }));
      const offSever = ctx.events.on?.('enemy:severed', s => severs.push({ t: Math.round(performance.now() - t0), region: s.region, cut: s.cut ?? null }));
      const plates = [];
      const offPlates = ctx.events.on?.('enemy:armourCut', p => plates.push({ t: Math.round(performance.now() - t0), mask: p.plates, y: +p.damage.point.y.toFixed(2) }));
      const finish = () => setTimeout(() => {
        offKill?.();
        offSever?.();
        offPlates?.();
        input.simulate('fire', false);
        input.simulate('aim', false);
        done({ inputs, kills, severs, plates, left: (window.__dressed ?? []).map(m => m.plates.map(p => p.hp > 0 ? 'on' : 'off').join('/')), sounds: window.__sndLog, counts: { ...ctx.audio.counts }, meters: { pre: ctx.audio.mixer.peakPre, post: ctx.audio.mixer.peakPost }, liveAtStart, cuts: window.__cuts });
      }, 1500);
      const note = what => inputs.push({ i: what, t: Math.round(performance.now() - t0), frame: ctx.time.frame });
      // One step a frame; each step returns true when it is done.
      const wait = n => () => --n <= 0;
      const turn = (to, frames = 16) => {
        let k = 0, from = null;
        return () => {
          if (from === null) { from = P.yaw; note(`turn ${to.toFixed(2)}`); }
          k++;
          const u = Math.min(1, k / frames);
          const e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
          P.yaw = from + (to - from) * e;
          P.velocity.set(0, 0, 0);
          return u >= 1;
        };
      };
      const press = (b, on) => () => { input.simulate(b, on); note(`${b} ${on ? 'down' : 'up'}`); return true; };
      const run = fn => () => { fn(); return true; };
      const until = test => () => test();
      const at = (ahead, side) => {
        const f = [-Math.sin(P.yaw), -Math.cos(P.yaw)], r = [Math.cos(P.yaw), -Math.sin(P.yaw)];
        return new V(P.position.x + f[0] * ahead + r[0] * side, 0, P.position.z + f[1] * ahead + r[1] * side);
      };
      // A combo by its inputs, as katana-range.mjs: [the move that must be under way (null: start), button, which start of it].
      const combo = list => {
        let i = 0, held = null, since = 0, starts = 0, last = null, lastP = 0;
        return () => {
          if (a.swing && (a.swing !== last || a.swingP < lastP - 0.2)) starts = a.swing === last ? starts + 1 : 1;
          last = a.swing; lastP = a.swingP;
          if (held && ctx.time.elapsed - since > 0.04) { input.simulate(held, false); held = null; }
          if (!held && i < list.length) {
            const [need, button, nth] = list[i];
            const ok = need === null || (a.swing === need && a.swingP > 0.35 && a.swingP < 0.95 && (!nth || starts >= nth));
            if (ok) { input.simulate(button, true); held = button; since = ctx.time.elapsed; note(`${button} for ${need ?? 'start'}`); i++; }
          }
          return i >= list.length && !held;
        };
      };
      const idle = () => !a.swing;
      let steps;
      // One cut (katana-cuts): turned to `yaw`, at `pitch`, the chain held until `swing` winds up, a man of `kind` on `hp`
      // put 2 m ahead (on 1 health the cut kills him), let go, then held on what it did.
      const cut = (swing, pitch, kind, yaw, hp = 1, hold = 70, dist = 2.0) => [
        turn(yaw, 12), run(() => { P.pitch = pitch; }), wait(4), press('fire', true),
        until(() => a.swing === swing),
        run(() => { const m = lab.spawner.place(kind, at(dist, 0), 'off'); if (m) { m.health = hp; m.yaw = P.yaw; } note(`${kind} ${swing} ${pitch}`); }),
        until(() => a.swing === swing && a.swingP > 0.3), press('fire', false), until(idle), wait(hold),
      ];
      const stab = (pitch, settle = 50) => [run(() => { P.pitch = pitch; }), wait(3), press('aim', true), wait(3), press('aim', false), until(idle), wait(settle)];
      const placeAt = (kind, ahead, side, hp) => run(() => { const m = lab.spawner.place(kind, at(ahead, side), 'off'); if (m) { m.health = hp; m.yaw = P.yaw; } note(`placed ${kind}`); });
      // KAT=plates: cuts through armour (katana-armor-break): `kit` is 'rifle' (plate carrier and helmet) or 'helmet' (one kit a
      // scene: a pooled body keeps the plate meshes of the first kit it was fitted with, EnemyManager.fitPlates).
      const plated = (swing, pitch, kit, yaw, hold = 80, dist = 2.2) => [
        turn(yaw, 12), run(() => { P.pitch = pitch; }), wait(4), press('fire', true),
        until(() => a.swing === swing),
        run(() => {
          const m = lab.spawner.place('trooper', at(dist, 0), 'off');
          if (m) { ctx.enemies.fitPlates(m, window.__kits[kit]); m.health = 1; m.yaw = P.yaw; (window.__dressed ??= []).push(m); }
          note(`${kit} ${swing} ${pitch}`);
        }),
        until(() => a.swing === swing && a.swingP > 0.3), press('fire', false), until(idle), wait(hold),
      ];
      if (KAT === 'plates') {
        const pitch = name => window.__pitches?.[name] ?? { CHEST: -0.2, BELLY: -0.3, NECK: -0.1, HEAD: 0.0, STEEP: -0.18 }[name];
        steps = [
          wait(10),
          ...plated('light3', pitch('CHEST'), 'rifle', 0),      // flat through the plate carrier: it bursts, the helmet stays
          ...plated('light3', pitch('BELLY'), 'rifle', 0.9),    // flat across the belly, under the carrier: it stays on
          ...plated('light3', pitch('NECK'), 'rifle', -0.9),    // flat at the neck, under the helmet: the head goes with it on
          ...plated('light3', pitch('HEAD'), 'rifle', 1.8),     // flat through the helmet: it bursts
          ...plated('light1', pitch('STEEP'), 'rifle', -1.8),   // the steep cut down through him: carrier and helmet both
        ];
      } else if (KAT === 'owner') {
        // The owner's stab and behead sounds (2026-12-06): two stabs into a man who lives, the flurry (swing, then aim, aim) on
        // a man who stays standing, then two flat cuts at neck height, two beheadings.
        const clear = run(() => { ctx.enemies.reset(); lab.spawner.clearBodies(); P.teleport(new V(0, 0.1, 0), 0); P.velocity.set(0, 0, 0); note('clear'); });
        const tough = (ahead, hp = 5000) => run(() => { const m = lab.spawner.place('trooper', at(ahead, 0), 'off'); if (m) { m.health = m.maxHealth = hp; for (const r of m.limbHp.keys()) m.limbHp.set(r, 1e9); m.yaw = P.yaw; } note('placed'); });
        steps = [
          wait(8), tough(2.6), wait(20), ...stab(-0.235, 30), ...stab(-0.205, 50),
          turn(Math.PI / 2, 12), clear, turn(Math.PI, 12), run(() => { P.pitch = -0.1; }), tough(2.3, 1e6), wait(20),
          combo([[null, 'fire'], ['light1', 'aim'], ['stab', 'aim', 1]]), until(idle), wait(50),
          turn(1.5 * Math.PI, 12), clear, run(() => { P.yaw = 0; }),
          ...cut('light3', -0.1, 'trooper', 0, 1, 60), ...cut('light3', -0.1, 'trooper', 0.9, 1, 80),
        ];
      } else if (KAT === 'stabhit') {
        // The stab's chop and pull-out (katana-stab-hit, 2026-12-06): two stabs into a man who lives with a pause between them,
        // a stab that kills, then the flurry (swing, then aim, aim) on a man who stays standing, so all six land.
        const clear = run(() => { ctx.enemies.reset(); lab.spawner.clearBodies(); P.teleport(new V(0, 0.1, 0), 0); P.velocity.set(0, 0, 0); note('clear'); });
        const tough = (ahead, hp = 5000) => run(() => { const m = lab.spawner.place('trooper', at(ahead, 0), 'off'); if (m) { m.health = m.maxHealth = hp; for (const r of m.limbHp.keys()) m.limbHp.set(r, 1e9); m.yaw = P.yaw; } note('placed'); });
        steps = [
          wait(8), tough(2.6), wait(20), ...stab(-0.235, 60), ...stab(-0.205, 60),
          turn(Math.PI / 2, 12), clear, placeAt('trooper', 2.6, 0, 1), wait(20), ...stab(-0.2, 90),
          turn(Math.PI, 12), clear, run(() => { P.pitch = -0.1; }), tough(2.3, 1e6), wait(20),
          combo([[null, 'fire'], ['light1', 'aim'], ['stab', 'aim', 1]]), until(idle), wait(60),
        ];
      } else if (KAT === 'neck') {
        steps = [wait(10), ...cut('light3', -0.1, 'trooper', 0), ...cut('light3', -0.1, 'trooper', 0.9), ...cut('light3', -0.1, 'trooper', -0.9), turn(0, 20), wait(40)];
      } else if (KAT === 'joints') {
        steps = [
          wait(10),
          ...cut('light1', -0.2, 'gunner', 0),          // the right hand at the wrist, and the trunk sliced
          ...cut('light3', -0.2, 'trooper', 0.9),       // the left forearm at the elbow and the right hand, across the belly
          ...cut('light3', -0.55, 'trooper', 1.8),      // both shins at the knees
          ...cut('light1', -0.2, 'husk', 2.7),          // the right arm at the shoulder
          ...cut('light3', -0.3, 'husk', 3.6, 1, 110),  // both forearms at the elbows, and the belly sliced
        ];
      } else if (KAT === 'stab2') {
        steps = [
          wait(8), placeAt('trooper', 2.6, 0, 5000), wait(20),
          // Under the rifle and the arms that hold it across his chest: the belly at the belt, then a hand higher.
          ...stab(-0.235), ...stab(-0.205, 60),
          turn(1.1, 14), run(() => { const m = lab.spawner.place('trooper', at(2.6, 0), 'off'); if (m) { m.health = 1; m.yaw = P.yaw; } window.__victim = m; note('placed victim'); }),
          wait(20), ...stab(-0.19, 70),
          // Up to the man who lived, 1.3 m in front of him and looking at his stomach: the holes and the blood running down.
          turn(0, 14), run(() => {
            const e = ctx.enemies.alive[0];
            if (!e) return;
            const f = [Math.sin(e.yaw), Math.cos(e.yaw)];
            P.teleport(new V(e.position.x + f[0] * 1.2, e.position.y + 0.1, e.position.z + f[1] * 1.2), 0);
            P.velocity.set(0, 0, 0);
            P.yaw = Math.atan2(f[0], f[1]);
            P.pitch = -0.45;
            note('close');
          }), wait(200),
          // Then over the one the stab killed, lying where the pull-out threw him: 1.2 m from his middle, looking down at it.
          run(() => {
            const m = window.__victim;
            const c = new V();
            if (!m || !ctx.gore.centerOf?.(m.char, c)) return;
            const from = new V(c.x + 0.5, P.position.y, c.z + 0.5);
            P.teleport(from, 0);
            P.velocity.set(0, 0, 0);
            const d = c.clone().sub(new V(from.x, P.eye.y, from.z));
            P.yaw = Math.atan2(-d.x, -d.z);
            P.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
            note('over the body');
          }), wait(120),
        ];
      } else if (KAT === 'shake') {
        steps = [
          wait(8), placeAt('trooper', 2.3, 0, 5000), placeAt('trooper', 2.6, 1.0, 5000), placeAt('trooper', 2.6, -1.0, 5000), wait(20),
          run(() => { P.pitch = -0.06; }), press('fire', true), wait(100), press('fire', false), until(idle), wait(30),
          run(() => { P.pitch = -1.05; }), wait(4), press('fire', true), wait(4), press('fire', false), until(idle), wait(40),
        ];
      } else if (KAT === 'gash') {
        // One trooper who neither dies nor loses a limb, so every swing is a gash: the chain's three (the steep cut, the rising
        // diagonal, the flat one), then the camera 1.1 m in front of him, held while the cuts bleed.
        steps = [
          wait(8), run(() => {
            const m = lab.spawner.place('trooper', at(2.2, 0), 'off');
            if (m) { m.health = m.maxHealth = 1e6; for (const r of m.limbHp.keys()) m.limbHp.set(r, 1e9); m.yaw = P.yaw; }
            window.__gashed = m;
            note('placed');
          }), wait(20), run(() => { P.pitch = -0.16; }),
          press('fire', true), until(() => a.swing === 'light3' && a.swingP > 0.5), press('fire', false), until(idle), wait(20),
          // The swings put him down: wait for him to be back on his feet (6 s at most), then step in.
          (() => { let n = 0; return () => { const e = window.__gashed; return ++n > 360 || !e || (!e.downed && !(e.rising > 0) && !(e.stagger > 0)); }; })(),
          run(() => {
            const e = window.__gashed;
            if (!e) return;
            const f = [Math.sin(e.yaw), Math.cos(e.yaw)];
            P.teleport(new V(e.position.x + f[0] * 1.1, e.position.y + 0.1, e.position.z + f[1] * 1.1), 0);
            P.velocity.set(0, 0, 0);
            P.yaw = Math.atan2(f[0], f[1]);
            P.pitch = -0.32;
            note('close');
          }), wait(200),
        ];
      } else if (KAT === 'reel') {
        const health = window.__reelHealth ?? [];
        ctx.enemies.alive.forEach((e, i) => { e.health = health[i] ?? e.health; });
        steps = [
          wait(6), press('fire', true), wait(100), press('fire', false), until(idle), wait(8),
          turn(Math.PI / 2), wait(4), press('fire', true), wait(100), press('fire', false), until(idle), wait(8),
          turn(-Math.PI / 2, 22), wait(4), press('fire', true), wait(100), press('fire', false), until(idle), wait(8),
          // The beheading: behind, swings 1 and 2 cut the air; a man on 1 health steps in for swing 3, the flat cut, at his neck.
          turn(-Math.PI, 16), run(() => { P.pitch = Number(window.__reelPitch ?? 0.05); }), wait(6), press('fire', true),
          // Swing 2 still cuts past the middle of its move: he steps in as swing 3 winds up, 80 ms before its blow.
          until(() => a.swing === 'light3'),
          run(() => { const m = lab.spawner.place('trooper', at(2.0, 0), 'off'); if (m) m.health = 1; else for (const e of ctx.enemies.alive) if (e.position.distanceTo(P.position) < 2.4) e.health = 1; note('behead target'); }),
          until(() => a.swing === 'light3' && a.swingP > 0.3), press('fire', false), until(idle), wait(30),
        ];
      } else {
        // While looking aside: the last move's bodies go, and the player is put back on the range's origin (a cleave or a
        // stab in a chain dashes at its man).
        const fresh = () => {
          ctx.enemies.reset();
          lab.spawner.clearBodies();
          const yaw = P.yaw;
          P.teleport(new V(0, 0.1, 0), yaw);
          P.yaw = yaw;
          P.velocity.set(0, 0, 0);
        };
        // Tough through the opening inputs (so the move itself does the killing), on 1 health as the combo move starts.
        const place = list => run(() => {
          for (const [ah, sd] of list) { const m = lab.spawner.place('trooper', at(ah, sd), 'off'); if (m) m.health = 600; }
          note(`placed ${list.length}`);
        });
        const soften = run(() => { for (const e of ctx.enemies.alive) e.health = Math.min(e.health, 1); note('soften'); });
        const combo1 = list => [combo(list), soften];
        const look = to => [turn(to - Math.PI / 2, 8), run(fresh), turn(to, 8)];
        steps = [
          place([[2.3, 0], [2.5, 0.9], [3.4, -0.2]]), wait(20), ...combo1([[null, 'fire'], ['light1', 'fire'], ['light2', 'aim']]), until(idle), wait(45),
          ...look(Math.PI), place([[2.3, 0], [2.4, 1.1], [2.4, -1.1], [0.2, 2.3], [0.2, -2.3], [-2.2, 0.4], [3.4, 0.2]]), wait(20),
          ...combo1([[null, 'fire'], ['light1', 'fire'], ['light2', 'fire'], ['light3', 'aim']]), until(idle), wait(45),
          ...look(2 * Math.PI), place([[2.6, 0], [6, 0.5], [6.5, -0.7], [10, 0.2], [14, -0.4]]), wait(20),
          ...combo1([[null, 'aim'], ['stab', 'aim', 1], ['stab', 'fire', 2]]), until(idle), wait(50),
          ...look(3 * Math.PI), place([[2.3, 0], [3.3, 0.1]]), wait(20),
          ...combo1([[null, 'fire'], ['light1', 'aim'], ['stab', 'aim', 1]]), until(idle), wait(40),
        ];
      }
      const tick = () => {
        while (steps.length && steps[0]()) steps.shift();
        if (steps.length) requestAnimationFrame(tick);
        else finish();
      };
      requestAnimationFrame(tick);
      return;
    }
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

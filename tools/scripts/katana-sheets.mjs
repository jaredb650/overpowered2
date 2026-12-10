// The katana's moves on the viewmodel test page, for tools/sheet.mjs: one named scene, its rig calls scheduled on the page's
// own clock so they happen while the sheet is taken. Plan: docs/proposals/katana-animation.md; hooks:
// docs/proposals/katana-animation-neon-briefs.md, "The hooks".
//
//   KAT=chain node tools/sheet.mjs --port <PORT> --url "/?sandbox=viewmodels&weapon=sword" \
//     --script tools/scripts/katana-sheets.mjs --frames 72 --every 16 --w 1440 --h 900 --dpr 2 --out tools/out/<job>/chain.png
//
// KAT (default chain):
//   chain      the three swings back to back, then rest (about 1.2 s)
//   light1 light2 light3 stab cleave spin wave flurry
//              one move from rest, with a fake contact at its hit time (KAT_CONTACT=none|flesh|kill|hard, default flesh)
//   guard      raise, three blocks 120 ms apart, release, raise, one parry (about 2.2 s: --frames 140)
//   stream     raise, ten deflects 100 ms apart at cut points spread over the screen (about 1.6 s: --frames 100)
//   energy     the chain with the energy blade fitted
//   sink       the blade at rest with 30 cm hidden from 0.2 to 0.6 s (KAT_SINK=metres; --frames 48); KAT_ENERGY=1 for the beam
// KAT_BURY=hit|kill (with KAT=stab): hides the blade as the game does when the stab meets a body (melee/stabSink.ts: 0.6 m
//   on a hit, 0.7 m on a kill, in from the contact, held, ripped out), driven by the swing's progress, so the hands and the
//   steel that shows can be judged together on the test page.
// KAT_IMPACT=0 plays every move with its hit on the click (today's timing). Otherwise each move gets the plan's hit share.
// KAT_LOG=1 also prints the sword's pose on every frame ("[kat] pose ..."), and tools/scripts/katana-measure.mjs turns a
// sheet's JSON with those lines into the finish-line numbers (hand travel, edge lead, speed, the contact picture).
// KAT_LOG=1 prints each move's end and each deflect's count as "[kat] ..." console errors, so they show in the sheet's
// `errors` list (the only page output a sheet reports after its frames). Otherwise the page logs nothing; the trigger returns the scene's schedule, and `window.__kat` holds what the hooks saw
// (`deflects`: a.deflect.n after each deflect, `ends`: seconds at which each move's time ran out).
const KAT = process.env.KAT ?? 'chain';
const CONTACT = process.env.KAT_CONTACT ?? 'flesh';
const IMPACT = process.env.KAT_IMPACT;
const SINK = Number(process.env.KAT_SINK ?? 0.3);
const LOG = process.env.KAT_LOG === '1';
const ENERGY = KAT === 'energy' || process.env.KAT_ENERGY === '1';
// KAT=poses KAT_POSES=<file.json>: stills of given poses ([[x, y, z, eulerX, eulerY, eulerZ], ...], the clip's own form),
//   one every 48 ms (--every 48 --frames <count>), through the clip's `clipProbe`: for judging a pose before it is in a move.
const POSES = KAT === 'poses' ? JSON.parse((await import('node:fs')).readFileSync(process.env.KAT_POSES, 'utf8')) : null;
const BURY = process.env.KAT_BURY ? { hit: 0.6, kill: 0.7 }[process.env.KAT_BURY] ?? 0 : 0;
const HEAVY_CHARGE = process.env.KAT_CHARGE !== undefined ? Number(process.env.KAT_CHARGE) : 0;
const LOAD_LEN = process.env.KAT_LOAD_LEN !== undefined ? Number(process.env.KAT_LOAD_LEN) : 1.2;

/** Move lengths at normal speed (seconds) and the plan's hit share of each (section 3, "Contact times"). */
const MOVES = {
  light1: [0.25, 70 / 250],
  light2: [0.3, 70 / 300],
  light3: [0.35, 100 / 350],
  stab: [0.4, 80 / 400],
  stab1: [0.22, 60 / 220],
  stab2: [0.24, 64 / 240],
  stab3: [0.3, 84 / 300],
  cleave: [0.5, 0.36],
  spin: [0.5, 60 / 500],
  wave: [0.42, 0.4],
  flurry: [0.55, 0],
  heavyUp: [0.52, 135 / 520],
  heavyOverhead: [0.6, 160 / 600],
  heavyLeft: [0.56, 150 / 560],
  heavyRight: [0.56, 150 / 560],
  heavyThrust: [0.62, 150 / 620],
  parryWhiff: [0.22, 0],
};

const HEAVY_LOAD = {
  heavyUp: 'up',
  heavyOverhead: 'overhead',
  heavyLeft: 'left',
  heavyRight: 'right',
  heavyThrust: 'thrust',
};

/** One entry: [seconds after the trigger, what, ...args]. */
function schedule() {
  const q = [];
  const move = (t, m, charge = HEAVY_CHARGE) => {
    const [len, hit] = MOVES[m];
    const impact = IMPACT === undefined ? hit : Number(IMPACT);
    q.push([t, 'swing', m, len, impact, charge]);
    if (CONTACT !== 'none') q.push([t + len * impact, 'contact', CONTACT]);
  };
  const deflect = (t, x, y, parry) => q.push([t, 'deflect', x, y, -0.6, parry]);
  if (KAT === 'chain' || KAT === 'energy') {
    move(0.1, 'light1');
    move(0.35, 'light2');
    move(0.65, 'light3');
  } else if (KAT === 'stabs') {
    move(0.10, 'stab1');
    move(0.32, 'stab2');
    move(0.56, 'stab3');
    move(0.90, 'stab1');
    move(1.12, 'stab2');
  } else if (HEAVY_LOAD[KAT]) {
    const release = 0.10 + LOAD_LEN;
    q.push([0.10, 'load', HEAVY_LOAD[KAT]]);
    q.push([0.10 + LOAD_LEN * 0.58, 'charge', 1]);
    q.push([release, 'charge', 0]);
    move(release, KAT);
  } else if (KAT === 'heavy-quick') {
    q.push([0.10, 'load', 'right']);
    move(0.18, 'heavyRight');
  } else if (KAT === 'heavy-switch') {
    q.push([0.10, 'load', 'right']);
    q.push([0.50, 'load', 'left']);
    q.push([0.90, 'load', 'overhead']);
    move(1.30, 'heavyOverhead');
  } else if (KAT === 'heavy-cancel') {
    q.push([0.10, 'load', 'up']);
    q.push([0.70, 'load', null]);
  } else if (KAT === 'heavy-noload') {
    move(0.10, 'heavyRight');
  } else if (KAT === 'parry-hit') {
    q.push([0.10, 'swing', 'parryWhiff', 0.22, 0]);
    deflect(0.15, 0.02, 0.05, true);
    deflect(0.27, -0.02, 0.04, true);
  } else if (KAT === 'parry-whiff') {
    q.push([0.10, 'swing', 'parryWhiff', 0.22, 0]);
  } else if (KAT === 'parry') {
    q.push([0.10, 'swing', 'parryWhiff', 0.22, 0]);
    deflect(0.15, 0.02, 0.05, true);
    deflect(0.27, -0.02, 0.04, true);
    q.push([1.10, 'swing', 'parryWhiff', 0.22, 0]);
  } else if (KAT === 'combo-cleave') {
    move(0.1, 'light1'); move(0.35, 'light2'); move(0.65, 'cleave');
  } else if (KAT === 'combo-spin') {
    move(0.1, 'light1'); move(0.35, 'light2'); move(0.65, 'light3'); move(1.0, 'spin');
  } else if (KAT === 'combo-wave') {
    move(0.1, 'stab'); move(0.36, 'stab'); move(0.62, 'wave');
  } else if (KAT === 'combo-flurry') {
    move(0.1, 'light1'); move(0.35, 'stab'); move(0.61, 'flurry');
  } else if (MOVES[KAT]) {
    move(0.1, KAT);
  } else if (KAT === 'guard') {
    q.push([0.1, 'swing', 'windup', 0.3, 0], [0.1, 'charge', 1]);
    // Three blocks: high, low, middle (third block swipes), then release, raise, non-home block, and parry from it.
    deflect(0.55, 0.02, 0.14, false);
    deflect(0.67, -0.04, -0.14, false);
    deflect(0.79, 0.01, 0.0, false);
    q.push([1.15, 'charge', 0]);
    q.push([1.42, 'swing', 'windup', 0.3, 0], [1.42, 'charge', 1]);
    deflect(1.62, 0.18, 0.01, false);
    deflect(1.70, -0.04, 0.02, true);
    q.push([2.12, 'charge', 0]);
  } else if (KAT === 'stream') {
    q.push([0.1, 'swing', 'windup', 0.3, 0], [0.1, 'charge', 1]);
    // Ten shots 100 ms apart spread across high, low, middle, left, right (0.6 m ahead), then hold to show 220 ms return.
    const pts = [
      [0.02, 0.15],   // high
      [-0.03, -0.15], // low
      [0.01, 0.0],    // middle
      [-0.18, 0.02],  // left
      [0.18, 0.01],   // right
      [-0.16, 0.05],  // left
      [0.04, 0.14],   // high
      [-0.02, -0.14], // low
      [0.17, -0.02],  // right
      [-0.17, 0.01],  // left
    ];
    pts.forEach(([x, y], i) => deflect(0.45 + i * 0.1, x, y, false));
    q.push([1.75, 'charge', 0]);
  } else if (KAT === 'poses') {
    // Nothing scheduled: the poses are shown by the clock below.
  } else if (KAT === 'sink') {
    // At rest, where the blade stands up full length: hidden from 0.2 s to 0.6 s.
    q.push([0.2, 'sink', SINK], [0.6, 'sink', 0]);
  } else {
    throw new Error(`katana-sheets: no scene ${KAT}`);
  }
  return q.sort((a, b) => a[0] - b[0]);
}

export default async function katanaSheets(page) {
  const q = schedule();
  return page.evaluate(async ({ q, energy, log, bury, buryKind, poses }) => {
    const v = window.__vm;
    const probe = poses ? (await import('/src/weapons/viewmodels/models/swordClip.ts')).clipProbe : null;
    // The clip's own module (the page's copy), for its time inside a move and the cuts' planes and beats.
    const clipMod = log || bury ? await import('/src/weapons/viewmodels/models/swordClip.ts') : null;
    const guardMod = log ? await import('/src/weapons/viewmodels/models/swordGuard.ts') : null;
    if (log && clipMod?.KATANA_BEATS) {
      for (const [m, b] of Object.entries(clipMod.KATANA_BEATS)) console.error(`[kat] beats ${m} ${[b.load, b.hit, b.stop, b.settle, b.set].map(x => x.toFixed(4)).join(' ')} n ${clipMod.KATANA_CUTS[m].n.map(x => x.toFixed(4)).join(' ')} p ${clipMod.KATANA_CUTS[m].pivot.map(x => x.toFixed(4)).join(' ')}`);
      if (clipMod.STAB) console.error(`[kat] stab ${JSON.stringify(clipMod.STAB)}`);
      if (clipMod.THRUSTS) {
        for (const [m, th] of Object.entries(clipMod.THRUSTS)) console.error(`[kat] thrust ${m} ${JSON.stringify(th)}`);
      }
    }
    const r = v.rig;
    const a = r.a;
    if (energy) v.fakeWeapons.fitted = new Set(['swordEnergy']);
    const t0 = v.ctx.time.elapsed;
    const kat = (window.__kat = { deflects: [], ends: [], calls: [] });
    const update = r.update.bind(r);
    r.update = () => {
      const t = v.ctx.time.elapsed - t0;
      if (probe) probe.pose = poses[Math.min(poses.length - 1, Math.max(0, Math.round(t / 0.048)))];
      while (q.length && t >= q[0][0] - 1e-6) {
        const [, what, ...args] = q.shift();
        kat.calls.push([+t.toFixed(3), what, ...args]);
        if (what === 'swing') {
          // Before the hooks there was no impact argument; the extra one is ignored there.
          if (args[0] === 'stab' || args[0] === 'stab1' || args[0] === 'stab2' || args[0] === 'stab3' || args[0] === 'heavyThrust') {
            kat.stab = { move: args[0], t, len: args[1] };
          }
          if (args[0] === 'windup' || args[0] === 'block') r.swing(args[0], args[1]);
          else r.swing(args[0], args[1], args[2], args[3] ?? 0);
        } else if (what === 'load') {
          r.load?.(args[0]);
        } else if (what === 'charge') r.setCharge(args[0]);
        else if (what === 'contact') {
          r.contact?.(args[0]);
          if (kat.stab && kat.stab.hit === undefined) kat.stab.hit = t;
        }
        else if (what === 'sink') r.setSink?.(args[0]);
        else if (what === 'deflect') {
          if (r.deflect) {
            r.deflect(args[0], args[1], args[2], args[3]);
            kat.deflects.push(a.deflect.n);
            if (log) console.error(`[kat] deflect n=${a.deflect.n} at ${t.toFixed(3)} s`);
          } else r.swing('block', 0.16);
        }
      }
      const before = a.swing && a.swing !== 'windup' && a.swing !== 'load' && a.swingP < 1 ? a.swing : null;
      if (bury && kat.stab) {
        const s = (t - kat.stab.t) / kat.stab.len;
        const at = kat.stab.hit === undefined ? 2 : (kat.stab.hit - kat.stab.t) / kat.stab.len;
        if (kat.stab.move === 'stab') {
          // As Melee does it (melee/stabSink.ts, stabSinkDepth), before the rig updates: by the move's own time since the
          // click, in over 0.12 of the move from the contact (fast, slowing), held to 0.825, out by 0.935 (slow, yanked, settling).
          if (s < at || s > 1) r.setSink(0);
          else {
            const going = Math.min(1, (s - at) / 0.12);
            const hold = Math.max(0.825, at + 0.12);
            const left = s <= hold ? 1 : Math.max(0, 1 - (s - hold) / (0.935 - hold));
            r.setSink(bury * (1 - (1 - going) ** 2) * (left * left * (3 - 2 * left)));
          }
        } else if (clipMod?.THRUSTS?.[kat.stab.move]) {
          const thr = a.heavyCharge >= (clipMod.HEAVY_CHARGED_THRESHOLD ?? 0.85) && clipMod.CHARGED_THRUSTS?.[kat.stab.move];
          const S = thr || clipMod.THRUSTS[kat.stab.move];
          const depth = buryKind === 'kill' ? Math.min(0.75, S.full + 0.1) : S.full;
          if (s < at || s > 1) r.setSink(0);
          else {
            const driveDur = Math.max(0.04, S.in - S.hit);
            const going = Math.min(1, (s - at) / driveDur);
            const hold = Math.max(S.hold, at + driveDur);
            const left = s <= hold ? 1 : Math.max(0, 1 - (s - hold) / Math.max(0.02, S.out - hold));
            r.setSink(depth * (1 - (1 - going) ** 2) * (left * left * (3 - 2 * left)));
          }
        }
      }
      update();
      // When the move's own time ran out (swingP reached 1), with or without drag on the way.
      if (before && a.swing === before && a.swingP >= 1) {
        kat.ends.push([before, +(v.ctx.time.elapsed - t0).toFixed(3)]);
        if (log) console.error(`[kat] ${before} ended at ${(v.ctx.time.elapsed - t0).toFixed(3)} s`);
      }
      if (log) {
        const g = r.gun;
        const f = x => x.toFixed(5);
        const ld = a.load ?? '-';
        const gid = guardMod?.getActiveGuardId?.() ?? 'home';
        const gh = guardMod?.isGuardHolding?.() ? 1 : 0;
        console.error(`[kat] pose ${(v.ctx.time.elapsed - t0).toFixed(4)} ${a.swing ?? '-'} ${f(a.swingP)} ${f(clipMod?.clipTime?.t ?? -1)} ${a.contact >= 0 ? f(a.contact) : -1} ${f(a.sink)} ${f(g.position.x)} ${f(g.position.y)} ${f(g.position.z)} ${f(g.quaternion.x)} ${f(g.quaternion.y)} ${f(g.quaternion.z)} ${f(g.quaternion.w)} ${ld} ${gid} ${gh}`);
      }
      if (log && a.contact >= 0 && a.contact < 0.1) console.error(`[kat] t=${(v.ctx.time.elapsed - t0).toFixed(3)} contact ${a.contactKind} +${(a.contact * 1000).toFixed(0)} ms swingP=${a.swingP.toFixed(3)}`);
    };
    return { scene: q.map(e => e.slice()), energy };
  }, { q, energy: ENERGY, log: LOG, bury: BURY, buryKind: process.env.KAT_BURY ?? '', poses: POSES });
}

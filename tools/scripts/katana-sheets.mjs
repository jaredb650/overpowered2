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
// KAT_IMPACT=0 plays every move with its hit on the click (today's timing). Otherwise each move gets the plan's hit share.
// KAT_LOG=1 prints each move's end and each deflect's count as "[kat] ..." console errors, so they show in the sheet's
// `errors` list (the only page output a sheet reports after its frames). Otherwise the page logs nothing; the trigger returns the scene's schedule, and `window.__kat` holds what the hooks saw
// (`deflects`: a.deflect.n after each deflect, `ends`: seconds at which each move's time ran out).
const KAT = process.env.KAT ?? 'chain';
const CONTACT = process.env.KAT_CONTACT ?? 'flesh';
const IMPACT = process.env.KAT_IMPACT;
const SINK = Number(process.env.KAT_SINK ?? 0.3);
const LOG = process.env.KAT_LOG === '1';
const ENERGY = KAT === 'energy' || process.env.KAT_ENERGY === '1';

/** Move lengths at normal speed (seconds) and the plan's hit share of each (section 3, "Contact times"). */
const MOVES = {
  light1: [0.25, 70 / 250],
  light2: [0.3, 70 / 300],
  light3: [0.35, 100 / 350],
  stab: [0.26, 80 / 260],
  cleave: [0.5, 0.36],
  spin: [0.5, 60 / 500],
  wave: [0.42, 50 / 420],
  flurry: [0.55, 0],
};

/** One entry: [seconds after the trigger, what, ...args]. */
function schedule() {
  const q = [];
  const move = (t, m) => {
    const [len, hit] = MOVES[m];
    const impact = IMPACT === undefined ? hit : Number(IMPACT);
    q.push([t, 'swing', m, len, impact]);
    if (CONTACT !== 'none') q.push([t + len * impact, 'contact', CONTACT]);
  };
  const deflect = (t, x, y, parry) => q.push([t, 'deflect', x, y, -0.6, parry]);
  if (KAT === 'chain' || KAT === 'energy') {
    move(0.1, 'light1');
    move(0.35, 'light2');
    move(0.65, 'light3');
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
  return page.evaluate(({ q, energy, log }) => {
    const v = window.__vm;
    const r = v.rig;
    const a = r.a;
    if (energy) v.fakeWeapons.fitted = new Set(['swordEnergy']);
    const t0 = v.ctx.time.elapsed;
    const kat = (window.__kat = { deflects: [], ends: [], calls: [] });
    const update = r.update.bind(r);
    r.update = () => {
      const t = v.ctx.time.elapsed - t0;
      while (q.length && t >= q[0][0] - 1e-6) {
        const [, what, ...args] = q.shift();
        kat.calls.push([+t.toFixed(3), what, ...args]);
        if (what === 'swing') {
          // Before the hooks there was no impact argument; the extra one is ignored there.
          if (args[0] === 'windup' || args[0] === 'block') r.swing(args[0], args[1]);
          else r.swing(args[0], args[1], args[2]);
        } else if (what === 'charge') r.setCharge(args[0]);
        else if (what === 'contact') r.contact?.(args[0]);
        else if (what === 'sink') r.setSink?.(args[0]);
        else if (what === 'deflect') {
          if (r.deflect) {
            r.deflect(args[0], args[1], args[2], args[3]);
            kat.deflects.push(a.deflect.n);
            if (log) console.error(`[kat] deflect n=${a.deflect.n} at ${t.toFixed(3)} s`);
          } else r.swing('block', 0.16);
        }
      }
      const before = a.swing && a.swing !== 'windup' && a.swingP < 1 ? a.swing : null;
      update();
      // When the move's own time ran out (swingP reached 1), with or without drag on the way.
      if (before && a.swing === before && a.swingP >= 1) {
        kat.ends.push([before, +(v.ctx.time.elapsed - t0).toFixed(3)]);
        if (log) console.error(`[kat] ${before} ended at ${(v.ctx.time.elapsed - t0).toFixed(3)} s`);
      }
      if (log && a.contact >= 0 && a.contact < 0.1) console.error(`[kat] t=${(v.ctx.time.elapsed - t0).toFixed(3)} contact ${a.contactKind} +${(a.contact * 1000).toFixed(0)} ms swingP=${a.swingP.toFixed(3)}`);
    };
    return { scene: q.map(e => e.slice()), energy };
  }, { q, energy: ENERGY, log: LOG });
}

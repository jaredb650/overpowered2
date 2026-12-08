// The katana's finish-line numbers from a sheet taken with KAT_LOG=1 (tools/scripts/katana-sheets.mjs or
// katana-range.mjs): reads the "[kat] pose" lines in the sheet's JSON and prints, for each cut in it, how far the hands
// travelled on screen, whether the flat ever led, how the blade lay and which way its edge faced as it landed and at the
// end of the wind-up, how fast it went, and the picture on the frame of contact; for a
// stab, the tip against the crosshair and the buried length frame by frame.
//
//   KAT=chain KAT_LOG=1 node tools/sheet.mjs ... --out tools/out/<job>/chain.png > tools/out/<job>/chain.json
//   node tools/scripts/katana-measure.mjs tools/out/<job>/chain.json [--frames]
//
// Screen positions are (across %, down %) of the 1440 by 900 view; frames are 16 ms apart, so "degrees a frame" is at 60 fps.
import fs from 'node:fs';

const file = process.argv[2];
const FRAMES = process.argv.includes('--frames');
const W = 1440, H = 900, DIAG = Math.hypot(W, H), T = Math.tan((29 * Math.PI) / 180), A = W / H;
const report = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^[^{]*/, ''));
const lines = report.errors.map(e => e.replace(/^\[error\] /, '')).filter(e => e.startsWith('[kat] '));
const beats = {};
const thrusts = {};
const deflects = [];
let stab = null;
const frames = [];
for (const l of lines) {
  const w = l.split(' ');
  if (w[1] === 'beats') {
    beats[w[2]] = {
      load: +w[3], hit: +w[4], stop: +w[5], settle: +w[6], set: +w[7],
      n: [+w[9], +w[10], +w[11]],
      pivot: w[12] === 'p' ? [+w[13], +w[14], +w[15]] : null,
    };
  } else if (w[1] === 'stab' && l.includes('{')) stab = JSON.parse(l.slice(l.indexOf('{')));
  else if (w[1] === 'thrust' && l.includes('{')) thrusts[w[2]] = JSON.parse(l.slice(l.indexOf('{')));
  else if (w[1] === 'deflect') {
    const m = l.match(/n=(\d+) at ([0-9.]+)/);
    if (m) deflects.push({ n: +m[1], t: +m[2] });
  } else if (w[1] === 'pose') {
    const [t, move, p, ct, contact, sink, x, y, z, qx, qy, qz, qw] = [w[2], w[3], ...w.slice(4, 15)].map((v, i) => (i === 1 ? v : +v));
    frames.push({
      t, move, p, ct, contact, sink,
      h: [x, y, z], q: [qx, qy, qz, qw],
      load: w[15] && w[15] !== '-' ? w[15] : null,
      guardId: w[16] ?? 'home',
      holding: w[17] === '1',
    });
  }
}
const REST_H = frames[0]?.h ?? [0.20, -0.205, -0.43];
const rot = (q, v) => {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
};
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(...a);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const deg = r => (r * 180) / Math.PI;
const angle = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b))))));
const scr = v => [(50 + (50 * (v[0] / -v[2])) / (T * A)), 50 - (50 * (v[1] / -v[2])) / T];
const pc = s => `(${s[0].toFixed(0)},${s[1].toFixed(0)})`;
const px = (a, b) => Math.hypot(((a[0] - b[0]) * W) / 100, ((a[1] - b[1]) * H) / 100);
/** Angle between two orientations, degrees, and the part of it that is a turn about `axis` (the blade's own length). */
function turn(q0, q1, axis) {
  // rel = q1 * conj(q0)
  const [x0, y0, z0, w0] = [-q0[0], -q0[1], -q0[2], q0[3]], [x1, y1, z1, w1] = q1;
  let r = [w1 * x0 + x1 * w0 + y1 * z0 - z1 * y0, w1 * y0 - x1 * z0 + y1 * w0 + z1 * x0, w1 * z0 + x1 * y0 - y1 * x0 + z1 * w0, w1 * w0 - x1 * x0 - y1 * y0 - z1 * z0];
  if (r[3] < 0) r = r.map(v => -v);
  return { all: deg(2 * Math.acos(Math.min(1, r[3]))), twist: deg(2 * Math.atan2(dot(r, axis), r[3])) };
}
for (const f of frames) {
  f.b = rot(f.q, [0, 0, -1]);
  f.e = rot(f.q, [0, -1, 0]);
  f.g3 = add(f.h, f.b, 0.112);
  f.t3 = add(f.h, f.b, 0.98);
  f.hs = scr(f.h);
  f.guard = scr(f.g3);
  f.tip = scr(f.t3);
  f.mid = add(f.h, f.b, 0.54);
}
/** Distance (px) from the crosshair to the guard-to-tip line on screen, and that line's length (px). */
function across(f) {
  const g = [((f.guard[0] - 50) * W) / 100, ((f.guard[1] - 50) * H) / 100], t = [((f.tip[0] - 50) * W) / 100, ((f.tip[1] - 50) * H) / 100];
  const d = [t[0] - g[0], t[1] - g[1]], L = Math.hypot(...d);
  const u = Math.max(0, Math.min(1, -(g[0] * d[0] + g[1] * d[1]) / (L * L)));
  return { dist: Math.hypot(g[0] + u * d[0], g[1] + u * d[1]), L, u };
}

// Global on-screen hilt depth check.
let minDepth = Infinity, minDepthF = null;
for (const f of frames) {
  const on = f.hs[0] >= 0 && f.hs[0] <= 100 && f.hs[1] >= 0 && f.hs[1] <= 100;
  if (on && f.h[2] < 0 && -f.h[2] < minDepth) { minDepth = -f.h[2]; minDepthF = f; }
}
console.log(`== global (${frames.length} frames): min on-screen hilt depth ${minDepth < Infinity ? `${minDepth.toFixed(3)} m at t=${minDepthF.t.toFixed(3)}s (${minDepthF.move})` : 'none'}`);

// Split into moves: runs of frames of one move (and same load dir for 'load') with p rising.
const runs = [];
for (let i = 0; i < frames.length; i++) {
  const f = frames[i];
  if (f.move === '-' || f.move === 'windup') continue;
  const last = runs[runs.length - 1];
  const sameLoad = f.move !== 'load' || (last && last.load === f.load);
  if (last && last.move === f.move && sameLoad && frames[i - 1] === last.frames[last.frames.length - 1] && f.p >= last.frames[last.frames.length - 1].p) {
    last.frames.push(f);
  } else {
    runs.push({ move: f.move, load: f.load, frames: [f], prev: frames[i - 1], startIdx: i });
  }
}

const stabArrivals = [];
for (const run of runs) {
  const fr = run.move === 'load' ? run.frames : run.frames.filter(f => f.p <= 1);
  if (!fr.length) continue;
  const B = beats[run.move];
  const label = run.move === 'load' ? `load:${run.load ?? '?'}` : run.move;
  console.log(`\n== ${label} (${fr.length} frames, from ${fr[0].t.toFixed(3)} s)`);
  if (FRAMES) for (const f of fr) console.log(`   t=${(f.t * 1000).toFixed(0)} p=${f.p.toFixed(3)} own=${f.ct.toFixed(3)} hilt ${pc(f.hs)} z=${f.h[2].toFixed(2)} guard ${pc(f.guard)} tip ${pc(f.tip)}${f.contact >= 0 ? ` contact +${(f.contact * 1000).toFixed(0)}ms` : ''}${f.sink > 0 ? ` sink ${f.sink.toFixed(3)}` : ''}`);

  // Release jump check (frame 0 vs frame 1 when preceded by a load).
  if (run.prev && run.prev.move === 'load' && fr.length >= 2) {
    const j0 = len(sub(fr[0].h, run.prev.h)) * 1000;
    const j1 = len(sub(fr[1].h, fr[0].h)) * 1000;
    console.log(`   release from load:${run.prev.load}: frame-0 jump ${j0.toFixed(1)} mm vs frame-1 ${j1.toFixed(1)} mm (${j0 <= j1 + 0.5 ? 'no pop' : 'POP'})`);
  }

  if (run.move === 'load') {
    const f20 = fr.find(f => f.ct >= 0.2);
    const f16 = fr.find(f => f.ct >= 0.16);
    const f90 = fr.reduce((b, x) => (Math.abs(x.ct - 0.9) < Math.abs(b.ct - 0.9) ? x : b), fr[0]);
    const fEnd = fr[fr.length - 1];
    const creep20 = f20 ? len(sub(f90.h, f20.h)) * 100 : 0;
    const creep16 = f16 ? len(sub(f90.h, f16.h)) * 100 : 0;
    let post95 = 0;
    for (let i = 1; i < fr.length; i++) if (fr[i - 1].ct >= 0.95) post95 = Math.max(post95, len(sub(fr[i].h, fr[i - 1].h)) * 1000);
    console.log(`   load: hilt creep T=0.20..0.90s ${creep20.toFixed(2)} cm (T=0.16..0.90s ${creep16.toFixed(2)} cm); after 0.95s max ${post95.toFixed(2)} mm/f; HOLD end hilt ${pc(fEnd.hs)} guard ${pc(fEnd.guard)} tip ${pc(fEnd.tip)}`);
    if (run.load === 'thrust') {
      let maxTremTip = 0;
      for (const f of fr) if (f.ct >= 0.5) maxTremTip = Math.max(maxTremTip, px(f.tip, [50, 50]));
      console.log(`   load thrust tremor: max tip to crosshair (T>=0.5s) ${maxTremTip.toFixed(2)} px`);
    }
    if (run.load === 'overhead') {
      let maxAbsX = 0;
      for (const f of fr) if (f.ct >= 0.16) maxAbsX = Math.max(maxAbsX, Math.abs(f.h[0]), Math.abs(f.g3[0]), Math.abs(f.t3[0]));
      console.log(`   load overhead centred: max abs(x) (T>=0.16s) ${maxAbsX.toFixed(4)} m`);
    }
    // Check cancel if followed by rest ('-').
    const afterIdx = run.startIdx + run.frames.length;
    if (frames[afterIdx] && frames[afterIdx].move === '-') {
      const tCancel = frames[afterIdx - 1].t;
      const j0 = len(sub(frames[afterIdx].h, frames[afterIdx - 1].h)) * 1000;
      const j1 = frames[afterIdx + 1] ? len(sub(frames[afterIdx + 1].h, frames[afterIdx].h)) * 1000 : 0;
      let restMs = -1;
      for (let i = afterIdx; i < frames.length && frames[i].move === '-'; i++) {
        if (len(sub(frames[i].h, REST_H)) < 0.002) { restMs = (frames[i].t - tCancel) * 1000; break; }
      }
      console.log(`   cancel: frame-0 jump ${j0.toFixed(1)} mm vs frame-1 ${j1.toFixed(1)} mm; reached REST in ${restMs >= 0 ? `${restMs.toFixed(0)} ms` : 'not reached'}`);
    }
    continue;
  }

  if (B) {
    // The last frame of the load and the first at the follow-through's far end (the frame of furthest travel).
    let iLoad = 0;
    for (let i = 0; i < fr.length; i++) if (Math.abs(fr[i].ct - B.load) < Math.abs(fr[iLoad].ct - B.load)) iLoad = i;
    // The far end: the last frame at or before the follow-through's furthest point (after it the blade comes back).
    let iStop = iLoad;
    for (let i = iLoad; i < fr.length; i++) if (fr[i].ct <= B.stop + 1e-6) iStop = i;
    const iHit = fr.findIndex(f => f.contact >= 0) >= 0 ? fr.findIndex(f => f.contact >= 0) : fr.findIndex(f => f.ct >= B.hit);
    if (iHit < 0) { console.log('   cut off before its blow landed: no numbers'); continue; }
    const a = fr[iLoad], z = fr[iStop], c = fr[iHit];
    const clampS = s => [Math.max(0, Math.min(100, s[0])), Math.max(0, Math.min(100, s[1]))];
    let crosses = false;
    for (let i = iLoad; i < iStop; i++) if ((fr[i].hs[0] - 50) * (fr[i + 1].hs[0] - 50) <= 0) crosses = true;
    let lead = 0, plane = 0, twist = 0, total = 0, peak = 0, peakAt = 0;
    let handArc = 0, tipPath = 0, guardPath = 0, hiltSpdPeak = 0, hiltSpdAt = 0;
    for (let i = iLoad; i < iStop; i++) {
      const v = add(fr[i + 1].mid, fr[i].mid, -1);
      const e = add(fr[i].e, fr[i + 1].e);
      if (len(v) > 0.01) lead = Math.max(lead, angle(v, e));
      const bm = add(fr[i].b, fr[i + 1].b);
      const tw = turn(fr[i].q, fr[i + 1].q, bm.map(x => x / len(bm)));
      twist += tw.twist;
      total += tw.all;
      if (tw.all > peak) { peak = tw.all; peakAt = i + 1; }
      const dh = len(sub(fr[i + 1].h, fr[i].h));
      handArc += dh;
      if (dh > hiltSpdPeak) { hiltSpdPeak = dh; hiltSpdAt = i + 1; }
      if (i < iHit) {
        tipPath += len(sub(fr[i + 1].t3, fr[i].t3));
        guardPath += len(sub(fr[i + 1].g3, fr[i].g3));
      }
    }
    for (let i = iLoad; i <= iStop; i++) plane = Math.max(plane, Math.abs(deg(Math.asin(Math.max(-1, Math.min(1, dot(fr[i].b, B.n)))))));
    const into = iHit > 1 ? Math.max(turn(fr[iHit - 1].q, fr[iHit].q, fr[iHit].b).all, turn(fr[iHit - 2].q, fr[iHit - 1].q, fr[iHit].b).all) : 0;
    const steps = [];
    for (let i = Math.max(1, iLoad); i <= Math.min(fr.length - 1, iStop + 1); i++) steps.push(turn(fr[i - 1].q, fr[i].q, fr[i].b).all.toFixed(0) + (i === iHit ? '*' : ''));
    let loadMax = 0;
    for (let i = 1; i <= iLoad; i++) if (fr[i].ct >= B.load - 0.02 / (fr[fr.length - 1].t - fr[0].t + 0.016) - 1e-6) loadMax = Math.max(loadMax, turn(fr[i - 1].q, fr[i].q, fr[i].b).all);
    let holdMax = 0, holdMm = 0, holdStillMm = 0;
    for (let i = 1; i < fr.length; i++) {
      if (fr[i - 1].ct >= B.settle && fr[i].ct <= B.set) {
        holdMax = Math.max(holdMax, turn(fr[i - 1].q, fr[i].q, fr[i].b).all);
        holdMm = Math.max(holdMm, len(sub(fr[i].h, fr[i - 1].h)) * 1000);
      }
      if (run.move === 'heavyOverhead' && fr[i - 1].ct >= 300 / 600 && fr[i].ct <= B.set) {
        holdStillMm = Math.max(holdStillMm, len(sub(fr[i].h, fr[i - 1].h)) * 1000);
      }
    }
    const x = across(c);
    const tilt = f => deg(Math.atan2(Math.abs(f.tip[1] - f.guard[1]) * H, Math.abs(f.tip[0] - f.guard[0]) * W));
    const FWD = [0, 0, -1];
    let tiltMax = 0, flat = 0, draw = 0, edgeMin = 1;
    for (let i = iLoad; i <= iHit; i++) {
      tiltMax = Math.max(tiltMax, tilt(fr[i]));
      edgeMin = Math.min(edgeMin, dot(fr[i].e, FWD));
    }
    for (let i = iLoad; i < iStop; i++) {
      const v = add(fr[i + 1].mid, fr[i].mid, -1);
      if (len(v) < 0.01) continue;
      const b = fr[i].b, e = fr[i].e;
      const nrm = cross(b, e);
      flat = Math.max(flat, Math.abs(deg(Math.asin(Math.max(-1, Math.min(1, dot(v, nrm) / len(v)))))));
      if (i < iHit) draw = Math.max(draw, angle(v, e));
    }
    const guardDiagPct = (px(a.guard, z.guard) / DIAG) * 100;
    const handStraight = len(sub(z.h, a.h));
    console.log(`   hands: load end ${pc(a.hs)} -> contact ${pc(c.hs)} -> far end ${pc(z.hs)}: ${(px(a.hs, z.hs) / W * 100).toFixed(0)} % of the width (${(px(clampS(a.hs), clampS(z.hs)) / W * 100).toFixed(0)} % counted inside the screen), crosses the middle: ${crosses}`);
    console.log(`   heavy: guard diag ${guardDiagPct.toFixed(1)} %; hand arc ${handArc.toFixed(3)} m (straight ${handStraight.toFixed(3)} m); tip/guard ${guardPath > 1e-4 ? (tipPath / guardPath).toFixed(2) : '?'}; hilt speed peak frame ${hiltSpdAt} (hit ${iHit}, dt ${((fr[hiltSpdAt]?.t - c.t) * 1000).toFixed(0)} ms); hold ${holdMm.toFixed(2)} mm/f${run.move === 'heavyOverhead' ? ` (300-330ms ${holdStillMm.toFixed(2)} mm/f)` : ''}`);
    console.log(`   edge: flat leading (travel out of the blade's own plane) ${flat.toFixed(1)} deg; edge to travel ${lead.toFixed(0)} deg overall, ${draw.toFixed(0)} before contact (a drawn cut: the rest is along the blade); blade within ${plane.toFixed(1)} deg of its cutting plane; roll about its own length ${twist.toFixed(1)} deg; blade turn ${total.toFixed(0)} deg`);
    console.log(`   contact (frame ${iHit}, own time ${c.ct.toFixed(3)} vs hit ${B.hit.toFixed(3)}): blade ${pc(c.guard)} to ${pc(c.tip)}, ${x.L.toFixed(0)} px = ${(x.L / W * 100).toFixed(0)} % of the width (${(x.L / H * 100).toFixed(0)} % of the height), ${x.dist.toFixed(1)} px = ${(x.dist / H * 100).toFixed(1)} % of the height from the crosshair`);
    console.log(`   contact, new rules: on screen ${tilt(c).toFixed(0)} deg from level (most in the strike ${tiltMax.toFixed(0)}); blade ${angle(c.b, FWD).toFixed(0)} deg off the line of sight; edge into the scene ${dot(c.e, FWD).toFixed(2)} (least in the strike ${edgeMin.toFixed(2)}); tip above the hilt on screen: ${c.tip[1] < c.hs[1]}; the blade's real tilt above level ${deg(Math.asin(c.b[1])).toFixed(0)} deg`);
    console.log(`   wind-up end: edge ${angle(a.e, FWD).toFixed(0)} deg off straight at the target, ${angle(a.e, c.e).toFixed(0)} deg off where it faces as it lands; the blade's real tilt above level ${deg(Math.asin(a.b[1])).toFixed(0)} deg`);
    const lin = i => len(add(fr[i].mid, fr[i - 1].mid, -1)) / Math.max(1e-6, fr[i].t - fr[i - 1].t);
    let linPeak = 0, linAt = 0;
    for (let i = Math.max(1, iLoad); i <= iStop; i++) if (lin(i) > linPeak) { linPeak = lin(i); linAt = i; }
    console.log(`   speed: blade's middle ${iHit > 0 ? lin(iHit).toFixed(0) : '?'} m/s into contact, fastest ${linPeak.toFixed(0)} (frame ${linAt}); blade turn, deg a frame: the two frames into contact ${into.toFixed(0)}, fastest ${peak.toFixed(0)} (frame ${peakAt}), last 20 ms of the load ${loadMax.toFixed(1)}, hold ${holdMax.toFixed(1)}; frame by frame from the load (* contact): ${steps.join(' ')}`);

    if (run.move === 'heavyUp') {
      let crossMs = null;
      for (let i = iHit; i < fr.length - 1; i++) {
        if ((fr[i].tip[1] - 50) * (fr[i + 1].tip[1] - 50) <= 0 && fr[i].tip[1] !== fr[i + 1].tip[1]) {
          const u = (50 - fr[i].tip[1]) / (fr[i + 1].tip[1] - fr[i].tip[1]);
          crossMs = (fr[i].t + u * (fr[i + 1].t - fr[i].t) - c.t) * 1000;
          break;
        }
      }
      const guardRisePct = a.guard[1] - z.guard[1];
      const bladeIn = f => {
        for (let k = 0; k <= 20; k++) {
          const p = add(f.g3, sub(f.t3, f.g3), k / 20);
          if (p[2] < -0.01) {
            const s = scr(p);
            if (s[0] >= 0 && s[0] <= 100 && s[1] >= 0 && s[1] <= 100) return true;
          }
        }
        return false;
      };
      const missSteel = fr.filter(f => f.ct <= B.set && !bladeIn(f)).length;
      console.log(`   heavyUp: guard rise ${guardRisePct.toFixed(1)} % H; tip crosses crosshair height at ${crossMs !== null ? `+${crossMs.toFixed(1)} ms` : 'never'} after blow; steel-missing frames (0..set) ${missSteel}`);
    }
    if (run.move === 'heavyOverhead' && B.pivot) {
      const p0 = B.pivot;
      const n = norm(B.n);
      const uAxis = norm(sub(c.h, p0));
      const vAxis = norm(cross(n, uAxis));
      const ang2 = v => Math.atan2(dot(v, vAxis), dot(v, uAxis));
      let armTurn = 0, wristTurn = 0, bladeTurn = 0;
      const wrap = d => Math.atan2(Math.sin(d), Math.cos(d));
      let prevPhi = null, prevW = null;
      for (let i = iLoad; i <= iStop; i++) {
        const av = norm(sub(fr[i].h, p0));
        const phi = ang2(av);
        const theta = ang2(fr[i].b);
        const w = wrap(theta - phi);
        if (prevPhi !== null) {
          const dPhi = wrap(phi - prevPhi);
          const dW = wrap(w - prevW);
          armTurn += Math.abs(dPhi);
          wristTurn += Math.abs(dW);
          bladeTurn += Math.abs(dPhi + dW);
        }
        prevPhi = phi;
        prevW = w;
      }
      const guardDropPct = z.guard[1] - a.guard[1];
      let maxAbsX = 0;
      for (const f of fr) {
        if (f.ct <= B.set) maxAbsX = Math.max(maxAbsX, Math.abs(f.h[0]), Math.abs(f.g3[0]), Math.abs(f.t3[0]));
      }
      console.log(`   heavyOverhead: guard drop ${guardDropPct.toFixed(1)} % H; arm ${deg(armTurn).toFixed(1)} deg, wrist ${deg(wristTurn).toFixed(1)} deg, wrist share ${(wristTurn / Math.max(1e-6, bladeTurn) * 100).toFixed(1)} %; max abs(x) (0..set) ${maxAbsX.toFixed(4)} m`);
    }
    if (run.move === 'cleave') {
      const fAt = ms => fr.reduce((b, x) => (Math.abs((x.t - fr[0].t) * 1000 - ms) < Math.abs((b.t - fr[0].t) * 1000 - ms) ? x : b), fr[0]);
      const fHigh = fAt(80), fLoad = fAt(128), fHit = fAt(180);
      let stillMax = 0, stuckMax = 0, crossX = null;
      for (let i = 1; i < fr.length; i++) {
        const ms = (fr[i].t - fr[0].t) * 1000;
        const d = turn(fr[i - 1].q, fr[i].q, fr[i].b).all;
        if (ms >= 96 && ms <= 128) stillMax = Math.max(stillMax, d);
        if (ms >= 290 && ms <= 400) stuckMax = Math.max(stuckMax, d);
        if (ms >= 128 && ms <= 185 && (fr[i - 1].tip[1] - 50) * (fr[i].tip[1] - 50) <= 0 && fr[i - 1].tip[1] !== fr[i].tip[1]) {
          const u = (50 - fr[i - 1].tip[1]) / (fr[i].tip[1] - fr[i - 1].tip[1]);
          crossX = fr[i - 1].tip[0] + u * (fr[i].tip[0] - fr[i - 1].tip[0]);
        }
      }
      console.log(`   cleave: HIGH@80 hilt ${pc(fHigh.hs)} guard ${pc(fHigh.guard)}; still(96-128) ${stillMax.toFixed(2)} deg/f; fall hilt travel ${(fHit.hs[1] - fLoad.hs[1]).toFixed(1)} % H; tip crosses y=50 at x=${crossX?.toFixed(1) ?? '?'} %; stuck(290-400) ${stuckMax.toFixed(2)} deg/f`);
    }
    if (run.move === 'wave') {
      const fAt = ms => fr.reduce((b, x) => (Math.abs((x.t - fr[0].t) * 1000 - ms) < Math.abs((b.t - fr[0].t) * 1000 - ms) ? x : b), fr[0]);
      const fG = fAt(40), fH = fAt(230);
      let still1 = 0, still2 = 0;
      for (let i = 1; i < fr.length; i++) {
        const ms = (fr[i].t - fr[0].t) * 1000;
        const d = turn(fr[i - 1].q, fr[i].q, fr[i].b).all;
        if (ms >= 60 && ms <= 120) still1 = Math.max(still1, d);
        if (ms >= 240 && ms <= 420) still2 = Math.max(still2, d);
      }
      const gClip = (a, b) => {
        if (b[0] <= 100) return px(a, b);
        const u = Math.max(0, Math.min(1, (100 - a[0]) / (b[0] - a[0])));
        return px(a, [100, a[1] + u * (b[1] - a[1])]);
      };
      console.log(`   wave: GATHER@40 hilt ${pc(fG.hs)} guard ${pc(fG.guard)} on-screen ${gClip(fG.guard, fG.tip).toFixed(0)} px; still(60-120) ${still1.toFixed(2)} deg/f; HELD@230 guard ${pc(fH.guard)} tip ${pc(fH.tip)} ${px(fH.guard, fH.tip).toFixed(0)} px; held(240-420) ${still2.toFixed(2)} deg/f`);
    }
  }
  if (run.move === 'spin') {
    const onScr = f => [f.hs, f.guard, f.tip].some(p => p[0] >= 0 && p[0] <= 100 && p[1] >= 0 && p[1] <= 100) && f.h[2] < 0;
    const gaps = [];
    let gap = 0;
    for (const f of fr) {
      if (!onScr(f)) gap++;
      else if (gap > 0) { gaps.push(gap); gap = 0; }
    }
    if (gap > 0) gaps.push(gap);
    const fAt = ms => fr.reduce((b, x) => (Math.abs((x.t - fr[0].t) * 1000 - ms) < Math.abs((b.t - fr[0].t) * 1000 - ms) ? x : b), fr[0]);
    const fR = fAt(380);
    const topClip = (a, b) => {
      if (b[1] >= 0) return px(a, b);
      const u = Math.max(0, Math.min(1, (0 - a[1]) / (b[1] - a[1])));
      return px(a, [a[0] + u * (b[0] - a[0]), 0]);
    };
    let heldMax = 0;
    for (let i = 1; i < fr.length; i++) {
      const ms = (fr[i].t - fr[0].t) * 1000;
      if (ms >= 420 && ms <= 500) heldMax = Math.max(heldMax, turn(fr[i - 1].q, fr[i].q, fr[i].b).all);
    }
    const passes = [60, 160, 260].map(ms => { const f = fAt(ms); return `${ms}ms(actual ${((f.t - fr[0].t) * 1000).toFixed(0)}ms): guard ${pc(f.guard)} tip ${pc(f.tip)}`; }).join(' | ');
    console.log(`   spin: ${passes}`);
    console.log(`   spin: empty gaps (frames) [${gaps.join(', ')}]; RAISED@380 hilt ${pc(fR.hs)} guard ${pc(fR.guard)} on-screen ${topClip(fR.guard, fR.tip).toFixed(0)} px; held(420-500) ${heldMax.toFixed(2)} deg/f`);
  }
  if (run.move === 'flurry') {
    const fAt = ms => fr.reduce((b, x) => (Math.abs((x.t - fr[0].t) * 1000 - ms) < Math.abs((b.t - fr[0].t) * 1000 - ms) ? x : b), fr[0]);
    for (const [k, ms] of [25, 92, 183, 275, 367, 458].entries()) {
      const f = fAt(ms);
      const fBack = k > 0 ? fAt(ms - 30) : null;
      const dist = fBack ? px(fBack.hs, f.hs).toFixed(0) : '-';
      console.log(`   flurry stab ${k + 1} @${ms}ms (actual ${((f.t - fr[0].t) * 1000).toFixed(0)}ms): hilt ${pc(f.hs)} guard ${pc(f.guard)} tip ${pc(f.tip)} last30ms=${dist}px`);
    }
    const fEnd = fAt(490);
    console.log(`   flurry drive@490: hilt ${pc(fEnd.hs)} guard ${pc(fEnd.guard)} tip ${pc(fEnd.tip)}`);
  }
  if (run.move === 'stab' || thrusts[run.move]) {
    const S = run.move === 'stab' ? stab : thrusts[run.move];
    const hitIdx = fr.findIndex(f => f.contact >= 0) >= 0 ? fr.findIndex(f => f.contact >= 0) : fr.findIndex(f => S && f.ct >= S.hit);
    const hitF = hitIdx >= 0 ? fr[hitIdx] : null;
    if (hitF) {
      console.log(`   contact: tip ${pc(hitF.tip)}: ${px(hitF.tip, [50, 50]).toFixed(1)} px (${(px(hitF.tip, [50, 50]) / H * 100).toFixed(1)} % H) from crosshair; guard ${pc(hitF.guard)}`);
      stabArrivals.push({ move: run.move, guard: hitF.guard });
    }
    let twist = 0, tipLunge = 0, tipHold = 0, hiltPeak = 0, hiltPeakIdx = 0;
    for (let i = 1; i < fr.length; i++) {
      const f = fr[i], prev = fr[i - 1];
      if (S && prev.ct >= S.load && f.ct <= S.in) twist += turn(prev.q, f.q, f.b).twist;
      if (S && f.ct >= S.cock && f.ct <= S.hit) tipLunge = Math.max(tipLunge, px(f.tip, [50, 50]));
      if (S && f.ct >= S.hit && f.ct <= S.hold) tipHold = Math.max(tipHold, px(f.tip, [50, 50]));
      if (S && f.ct >= S.load && f.ct <= S.in) {
        const d = len(sub(f.h, prev.h));
        if (d > hiltPeak) { hiltPeak = d; hiltPeakIdx = i; }
      }
    }
    console.log(`   thrust: tip STILL..arrive max ${tipLunge.toFixed(1)} px; driven..hold max ${tipHold.toFixed(1)} px; roll ${twist.toFixed(1)} deg; hilt speed peak frame ${hiltPeakIdx} (hit ${hitIdx}, dt ${hitF && fr[hiltPeakIdx] ? ((fr[hiltPeakIdx].t - hitF.t) * 1000).toFixed(0) : '?'} ms)`);
    if (run.move === 'heavyThrust' && S) {
      const fBack = fr.reduce((b, x) => (Math.abs(x.ct - S.load) < Math.abs(b.ct - S.load) ? x : b), fr[0]);
      const fDrive = fr.reduce((b, x) => (Math.abs(x.ct - S.in) < Math.abs(b.ct - S.in) ? x : b), fr[0]);
      const pullBack = len(sub(fBack.h, S.hilt));
      const stroke = len(sub(fDrive.h, fBack.h));
      let maxAhead = 0;
      for (const f of fr) if (f.ct >= S.hit && f.ct <= S.hold) maxAhead = Math.max(maxAhead, -f.h[2]);
      const bladeIn = f => {
        for (let k = 0; k <= 20; k++) {
          const p = add(f.g3, sub(f.t3, f.g3), k / 20);
          if (p[2] < -0.01) {
            const s = scr(p);
            if (s[0] >= 0 && s[0] <= 100 && s[1] >= 0 && s[1] <= 100) return true;
          }
        }
        return false;
      };
      const missSteel = fr.filter(f => f.ct <= S.out && !bladeIn(f)).length;
      console.log(`   heavyThrust: pull-back ${pullBack.toFixed(3)} m; stroke ${stroke.toFixed(3)} m; max hilt ahead ${maxAhead.toFixed(3)} m; steel-missing frames (0..out) ${missSteel}`);
    }
    console.log('   ms   own    guard     shown-end  buried  hilt z');
    for (const f of fr) {
      const end = scr(add(f.h, f.b, 0.98 - f.sink));
      console.log(`   ${((f.t - fr[0].t) * 1000).toFixed(0).padStart(3)}  ${f.ct.toFixed(3)}  ${pc(f.guard).padEnd(9)} ${pc(end).padEnd(9)}  ${f.sink.toFixed(3)}   ${f.h[2].toFixed(3)}`);
    }
  }
  if (run.move === 'parryWhiff') {
    const anyNonHome = fr.some(f => f.guardId !== 'home');
    const anyHolding = fr.some(f => f.holding);
    let restMs = -1;
    for (const f of fr) {
      if ((f.t - fr[0].t) >= 0.12 && len(sub(f.h, REST_H)) < 0.002) { restMs = (f.t - fr[0].t) * 1000; break; }
    }
    const lastF = fr[fr.length - 1];
    const endDistMm = len(sub(lastF.h, REST_H)) * 1000;
    console.log(`   parryWhiff: end dist from REST ${endDistMm.toFixed(2)} mm (reached REST at ${restMs >= 0 ? `${restMs.toFixed(0)} ms` : 'after run'}); nonHome=${anyNonHome} holding=${anyHolding}`);
  }
}

if (stabArrivals.length >= 2) {
  console.log('\n== stab arrival guard spacing');
  for (let i = 1; i < stabArrivals.length; i++) {
    const a = stabArrivals[i - 1], b = stabArrivals[i];
    console.log(`   ${a.move} ${pc(a.guard)} -> ${b.move} ${pc(b.guard)}: ${px(a.guard, b.guard).toFixed(1)} px`);
  }
}

if (deflects.length) {
  console.log('\n== deflect / parry-from-rest timeline');
  for (const d of deflects) {
    const startIdx = frames.findIndex(f => f.t >= d.t - 1e-4);
    let activeMs = 0;
    for (let i = startIdx; i < frames.length; i++) {
      if (len(sub(frames[i].h, REST_H)) > 0.003) activeMs = (frames[i].t - d.t) * 1000;
      else if ((frames[i].t - d.t) > 0.05) break;
    }
    console.log(`   deflect n=${d.n} at ${d.t.toFixed(3)}s: non-REST reaction lasted ${activeMs.toFixed(0)} ms (guardId at +32ms: ${frames[startIdx + 2]?.guardId ?? '?'})`);
  }
}

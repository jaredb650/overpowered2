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
const W = 1440, H = 900, T = Math.tan((29 * Math.PI) / 180), A = W / H;
const report = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^[^{]*/, ''));
const lines = report.errors.map(e => e.replace(/^\[error\] /, '')).filter(e => e.startsWith('[kat] '));
const beats = {};
let stab = null;
const frames = [];
for (const l of lines) {
  const w = l.split(' ');
  if (w[1] === 'beats') beats[w[2]] = { load: +w[3], hit: +w[4], stop: +w[5], settle: +w[6], set: +w[7], n: [+w[9], +w[10], +w[11]] };
  else if (w[1] === 'stab' && l.includes('{')) stab = JSON.parse(l.slice(l.indexOf('{')));
  else if (w[1] === 'pose') {
    const [t, move, p, ct, contact, sink, x, y, z, qx, qy, qz, qw] = [w[2], w[3], ...w.slice(4)].map((v, i) => (i === 1 ? v : +v));
    frames.push({ t, move, p, ct, contact, sink, h: [x, y, z], q: [qx, qy, qz, qw] });
  }
}
const rot = (q, v) => {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
};
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(...a);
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
  f.hs = scr(f.h);
  f.guard = scr(add(f.h, f.b, 0.112));
  f.tip = scr(add(f.h, f.b, 0.98));
  f.mid = add(f.h, f.b, 0.54);
}
/** Distance (px) from the crosshair to the guard-to-tip line on screen, and that line's length (px). */
function across(f) {
  const g = [((f.guard[0] - 50) * W) / 100, ((f.guard[1] - 50) * H) / 100], t = [((f.tip[0] - 50) * W) / 100, ((f.tip[1] - 50) * H) / 100];
  const d = [t[0] - g[0], t[1] - g[1]], L = Math.hypot(...d);
  const u = Math.max(0, Math.min(1, -(g[0] * d[0] + g[1] * d[1]) / (L * L)));
  return { dist: Math.hypot(g[0] + u * d[0], g[1] + u * d[1]), L, u };
}
// Split into moves: runs of frames of one move with p rising.
const runs = [];
for (let i = 0; i < frames.length; i++) {
  const f = frames[i];
  if (f.move === '-' || f.move === 'windup') continue;
  const last = runs[runs.length - 1];
  if (last && last.move === f.move && frames[i - 1] === last.frames[last.frames.length - 1] && f.p >= last.frames[last.frames.length - 1].p) last.frames.push(f);
  else runs.push({ move: f.move, frames: [f], prev: frames[i - 1] });
}
for (const run of runs) {
  const fr = run.frames.filter(f => f.p <= 1);
  const B = beats[run.move];
  console.log(`\n== ${run.move} (${fr.length} frames, from ${fr[0].t.toFixed(3)} s)`);
  if (FRAMES) for (const f of fr) console.log(`   t=${(f.t * 1000).toFixed(0)} p=${f.p.toFixed(3)} own=${f.ct.toFixed(3)} hilt ${pc(f.hs)} z=${f.h[2].toFixed(2)} guard ${pc(f.guard)} tip ${pc(f.tip)}${f.contact >= 0 ? ` contact +${(f.contact * 1000).toFixed(0)}ms` : ''}${f.sink > 0 ? ` sink ${f.sink.toFixed(3)}` : ''}`);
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
    for (let i = iLoad; i < iStop; i++) {
      const v = add(fr[i + 1].mid, fr[i].mid, -1);
      const e = add(fr[i].e, fr[i + 1].e);
      if (len(v) > 0.01) lead = Math.max(lead, angle(v, e));
      const bm = add(fr[i].b, fr[i + 1].b);
      const tw = turn(fr[i].q, fr[i + 1].q, bm.map(x => x / len(bm)));
      twist += tw.twist;
      total += tw.all;
      if (tw.all > peak) { peak = tw.all; peakAt = i + 1; }
    }
    for (let i = iLoad; i <= iStop; i++) plane = Math.max(plane, Math.abs(deg(Math.asin(dot(fr[i].b, B.n)))));
    const into = iHit > 1 ? Math.max(turn(fr[iHit - 1].q, fr[iHit].q, fr[iHit].b).all, turn(fr[iHit - 2].q, fr[iHit - 1].q, fr[iHit].b).all) : 0;
    const steps = [];
    for (let i = Math.max(1, iLoad); i <= Math.min(fr.length - 1, iStop + 1); i++) steps.push(turn(fr[i - 1].q, fr[i].q, fr[i].b).all.toFixed(0) + (i === iHit ? '*' : ''));
    let loadMax = 0;
    for (let i = 1; i <= iLoad; i++) if (fr[i].ct >= B.load - 0.02 / (fr[fr.length - 1].t - fr[0].t + 0.016) - 1e-6) loadMax = Math.max(loadMax, turn(fr[i - 1].q, fr[i].q, fr[i].b).all);
    let holdMax = 0;
    for (let i = 1; i < fr.length; i++) if (fr[i - 1].ct >= B.settle && fr[i].ct <= B.set) holdMax = Math.max(holdMax, turn(fr[i - 1].q, fr[i].q, fr[i].b).all);
    const x = across(c);
    // The new rules (cutting planes out through the target): the blade on the screen at contact, which way it and its
    // edge face, and what the edge did from the end of the wind-up.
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
      const nrm = [b[1] * e[2] - b[2] * e[1], b[2] * e[0] - b[0] * e[2], b[0] * e[1] - b[1] * e[0]];
      flat = Math.max(flat, Math.abs(deg(Math.asin(Math.max(-1, Math.min(1, dot(v, nrm) / len(v)))))));
      if (i < iHit) draw = Math.max(draw, angle(v, e));
    }
    console.log(`   hands: load end ${pc(a.hs)} -> contact ${pc(c.hs)} -> far end ${pc(z.hs)}: ${(px(a.hs, z.hs) / W * 100).toFixed(0)} % of the width (${(px(clampS(a.hs), clampS(z.hs)) / W * 100).toFixed(0)} % counted inside the screen), crosses the middle: ${crosses}`);
    console.log(`   edge: flat leading (travel out of the blade's own plane) ${flat.toFixed(1)} deg; edge to travel ${lead.toFixed(0)} deg overall, ${draw.toFixed(0)} before contact (a drawn cut: the rest is along the blade); blade within ${plane.toFixed(1)} deg of its cutting plane; roll about its own length ${twist.toFixed(1)} deg; blade turn ${total.toFixed(0)} deg`);
    console.log(`   contact (frame ${iHit}, own time ${c.ct.toFixed(3)} vs hit ${B.hit.toFixed(3)}): blade ${pc(c.guard)} to ${pc(c.tip)}, ${x.L.toFixed(0)} px = ${(x.L / W * 100).toFixed(0)} % of the width (${(x.L / H * 100).toFixed(0)} % of the height), ${(x.dist / H * 100).toFixed(1)} % of the height from the crosshair`);
    console.log(`   contact, new rules: on screen ${tilt(c).toFixed(0)} deg from level (most in the strike ${tiltMax.toFixed(0)}); blade ${angle(c.b, FWD).toFixed(0)} deg off the line of sight; edge into the scene ${dot(c.e, FWD).toFixed(2)} (least in the strike ${edgeMin.toFixed(2)}); tip above the hilt on screen: ${c.tip[1] < c.hs[1]}; the blade's real tilt above level ${deg(Math.asin(c.b[1])).toFixed(0)} deg`);
    console.log(`   wind-up end: edge ${angle(a.e, FWD).toFixed(0)} deg off straight at the target, ${angle(a.e, c.e).toFixed(0)} deg off where it faces as it lands; the blade's real tilt above level ${deg(Math.asin(a.b[1])).toFixed(0)} deg`);
    const lin = i => len(add(fr[i].mid, fr[i - 1].mid, -1)) / Math.max(1e-6, fr[i].t - fr[i - 1].t);
    let linPeak = 0, linAt = 0;
    for (let i = Math.max(1, iLoad); i <= iStop; i++) if (lin(i) > linPeak) { linPeak = lin(i); linAt = i; }
    console.log(`   speed: blade's middle ${iHit > 0 ? lin(iHit).toFixed(0) : '?'} m/s into contact, fastest ${linPeak.toFixed(0)} (frame ${linAt}); blade turn, deg a frame: the two frames into contact ${into.toFixed(0)}, fastest ${peak.toFixed(0)} (frame ${peakAt}), last 20 ms of the load ${loadMax.toFixed(1)}, hold ${holdMax.toFixed(1)}; frame by frame from the load (* contact): ${steps.join(' ')}`);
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
      // Visible length of steel on screen at GATHER (clipped to x <= 100).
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
  if (run.move === 'stab') {
    const hitF = fr.find(f => f.contact >= 0) ?? fr.find(f => stab && f.ct >= stab.hit);
    if (hitF) console.log(`   contact: tip ${pc(hitF.tip)}: ${(px(hitF.tip, [50, 50]) / H * 100).toFixed(1)} % of the height from the crosshair; guard ${pc(hitF.guard)}`);
    let twist = 0;
    for (let i = 1; i < fr.length; i++) if (stab && fr[i - 1].ct >= stab.load) twist += turn(fr[i - 1].q, fr[i].q, fr[i].b).twist;
    console.log(`   roll about the blade from the load on: ${twist.toFixed(1)} deg`);
    console.log('   ms   own    guard     shown-end  buried  hilt z');
    for (const f of fr) {
      const end = scr(add(f.h, f.b, 0.98 - f.sink));
      console.log(`   ${((f.t - fr[0].t) * 1000).toFixed(0).padStart(3)}  ${f.ct.toFixed(3)}  ${pc(f.guard).padEnd(9)} ${pc(end).padEnd(9)}  ${f.sink.toFixed(3)}   ${f.h[2].toFixed(3)}`);
    }
  }
}

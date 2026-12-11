/**
 * The katana's cuts, measured: every rule the owner set for a swing is a number here, taken from the clip itself played
 * at 960 steps a second. The cutting planes go out through the target (the blade reaches out, level on the flat cut, its
 * edge into the scene from the end of the wind-up until it has cut), the hands cross the screen, the flat never leads,
 * the blade never leaves its cutting plane or turns about its own length, it is fastest as it lands and lies long across
 * the screen there; the stab runs down its own line to the crosshair and its hands follow the buried steel.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { Anim } from '../def';
import { clip, clipPose, KATANA_BEATS, KATANA_CUTS, KATANA_POSES, resetClip, spinAngle, STAB } from './swordClip';
import { cutPose, cutThrough, solveCut } from './swordCut';

const W = 1440;
const H = 900;
const TAN = Math.tan((29 * Math.PI) / 180);
const HZ = 960;
const DEG = 180 / Math.PI;

/** Seconds and hit share of each move, as the game plays them (weapons/data.ts SWORD.chain, melee/data.ts KATANA). */
const MOVES = { light1: [0.25, 0.28], light2: [0.3, 0.23], light3: [0.35, 0.29], wave: [0.42, 0.4], cleave: [0.5, 0.36] } as const;
type Move = keyof typeof MOVES;

interface Frame { t: number; h: THREE.Vector3; q: THREE.Quaternion; b: THREE.Vector3; e: THREE.Vector3 }

/** A point of view space on the screen, pixels. */
function screen(v: THREE.Vector3): THREE.Vector2 {
  return new THREE.Vector2((0.5 + (0.5 * (v.x / -v.z)) / (TAN * (W / H))) * W, (0.5 - (0.5 * (v.y / -v.z)) / TAN) * H);
}

function frame(t: number): Frame {
  const p = clipPose();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(p[3], p[4], p[5], 'XYZ'));
  return { t, h: new THREE.Vector3(p[0], p[1], p[2]), q, b: new THREE.Vector3(0, 0, -1).applyQuaternion(q), e: new THREE.Vector3(0, -1, 0).applyQuaternion(q) };
}

function step(a: Anim, p: number): void {
  a.swingP = p;
  a.gunP.set(0, 0, 0);
  a.gunR.set(0, 0, 0);
  clip(a);
}

/** Plays `move` from rest (or straight after `prev`, as in a held chain) with no contact, one frame per 1/960 s. */
function play(move: Move, prev: Move | null = null): Frame[] {
  resetClip();
  const a = new Anim();
  a.dt = 1 / HZ;
  if (prev) {
    a.swing = prev;
    a.swingSeconds = MOVES[prev][0];
    a.impact = MOVES[prev][1];
    for (let i = 0; i / HZ <= a.swingSeconds; i++) step(a, i / HZ / a.swingSeconds);
  }
  const [seconds, impact] = MOVES[move];
  a.swing = move;
  a.swingSeconds = seconds;
  a.impact = impact;
  const out: Frame[] = [];
  for (let i = 0; i / HZ <= seconds + 1e-9; i++) {
    step(a, i / HZ / seconds);
    out.push(frame(i / HZ));
  }
  return out;
}

/** The frame index of a beat (a share of the move at its authored hit time) in a move played at its own hit time. */
function at(move: Move, beat: number): number {
  const [seconds, impact] = MOVES[move];
  const hit = KATANA_BEATS[move].hit;
  // The clip stretches the time before and after the blow to put the hit at `impact`; one frame is held back until it.
  const share = beat <= hit ? (beat / hit) * impact : impact + ((beat - hit) / (1 - hit)) * (1 - impact);
  return Math.round(share * seconds * HZ) + 1;
}

const mid = (f: Frame) => f.h.clone().addScaledVector(f.b, 0.54);
/** Degrees the blade turns in one 60 fps frame at frame `i`. */
const speed = (fr: Frame[], i: number) => fr[Math.min(fr.length - 1, i + 1)]!.q.angleTo(fr[i]!.q) * DEG * (HZ / 60);

beforeEach(() => resetClip());

describe('the cut solver', () => {
  it('keeps the blade in the cutting plane with its edge square to it, facing the travel, at any angle', () => {
    const cut = solveCut({ pivot: [0.1, -0.4, 0.1], lever: [-0.2, 0.5, -0.8], sweep: [-1, -0.3, 0.1], from: -0.9, to: 0.8, reach: [0.5, 0.62, 0.55], wrist: [-0.6, -0.1, 0.4] });
    const n = new THREE.Vector3(...cut.n);
    const out = new Float64Array(6);
    const next = new Float64Array(6);
    for (let angle = -1.1; angle <= 1; angle += 0.07) {
      cutPose(out, cut, angle);
      cutPose(next, cut, angle + 1e-4);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(out[3], out[4], out[5], 'XYZ'));
      const blade = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const edge = new THREE.Vector3(0, -1, 0).applyQuaternion(q);
      expect(Math.abs(blade.dot(n))).toBeLessThan(1e-9);
      expect(Math.abs(edge.dot(n))).toBeLessThan(1e-9);
      // The blade's tip moves the way the edge faces.
      const tip = (p: Float64Array, b: THREE.Vector3) => new THREE.Vector3(p[0], p[1], p[2]).addScaledVector(b, 0.98);
      const q2 = new THREE.Quaternion().setFromEuler(new THREE.Euler(next[3], next[4], next[5], 'XYZ'));
      const travel = tip(next, new THREE.Vector3(0, 0, -1).applyQuaternion(q2)).sub(tip(out, blade));
      expect(travel.angleTo(edge) * DEG).toBeLessThan(25);
    }
  });
});

describe('a cut through the target', () => {
  it('lies in a plane that holds the line from beside the eye to the target, with the edge into the scene until it has cut', () => {
    const t = { side: 30, off: 0.2, aim: 1.4, pivot: [-0.4, 0.05], hilt: [[0.5, 0.4], [0.65, -0.2], [0.6, -0.4]], blade: [60, 45, -30] } as const;
    const cut = cutThrough(t);
    const n = new THREE.Vector3(...cut.n);
    // The plane: through the point `off` beside the eye (a quarter turn clockwise of `side`) and the point `aim` ahead.
    const r = (t.side * Math.PI) / 180;
    const beside = new THREE.Vector3(t.off * Math.sin(r), -t.off * Math.cos(r), 0);
    const target = new THREE.Vector3(0, 0, -t.aim);
    const pivot = new THREE.Vector3(...cut.pivot);
    expect(Math.abs(beside.clone().sub(pivot).dot(n))).toBeLessThan(1e-9);
    expect(Math.abs(target.clone().sub(pivot).dot(n))).toBeLessThan(1e-9);
    expect(Math.abs(new THREE.Vector3(Math.cos(r), Math.sin(r), 0).dot(n))).toBeLessThan(1e-9);
    const out = new Float64Array(6);
    const facing = (angle: number) => {
      cutPose(out, cut, angle);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(out[3], out[4], out[5], 'XYZ'));
      const blade = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const edge = new THREE.Vector3(0, -1, 0).applyQuaternion(q);
      expect(Math.abs(blade.dot(n))).toBeLessThan(1e-9);
      expect(Math.abs(edge.dot(n))).toBeLessThan(1e-9);
      return { blade, edge, hilt: new THREE.Vector3(out[0], out[1], out[2]) };
    };
    const line = target.clone().sub(beside).normalize();
    // Wound up and as it lands the blade is on the wind-up side of the line to the target, by the angles given, and its
    // edge faces down that line; at the end it has passed through and the edge faces back.
    const load = facing(cut.from);
    const land = facing(0);
    const end = facing(cut.to);
    expect(load.blade.angleTo(line) * DEG).toBeCloseTo(60, 6);
    expect(land.blade.angleTo(line) * DEG).toBeCloseTo(45, 6);
    expect(end.blade.angleTo(line) * DEG).toBeCloseTo(30, 6);
    expect(load.edge.dot(line)).toBeCloseTo(Math.sin(60 / DEG), 6);
    expect(land.edge.dot(line)).toBeCloseTo(Math.sin(45 / DEG), 6);
    expect(end.edge.dot(line)).toBeCloseTo(-Math.sin(30 / DEG), 6);
    // The hilt is where it was put: 0.65 m out along the line and 0.2 m to the far side as the blow lands.
    const want = beside.clone().addScaledVector(line, 0.65).addScaledVector(new THREE.Vector3(Math.cos(r), Math.sin(r), 0), -0.2);
    expect(land.hilt.distanceTo(want)).toBeLessThan(1e-9);
  });
});

describe.each(['light1', 'light2', 'light3'] as const)('%s', move => {
  const B = KATANA_BEATS[move];
  const prev = ({ light1: 'light3', light2: 'light1', light3: 'light2' } as const)[move];
  const forward = new THREE.Vector3(0, 0, -1);
  /** The blade on the screen: guard, tip, the hilt, and its angle from level (degrees). */
  const picture = (f: Frame) => {
    const guard = screen(f.h.clone().addScaledVector(f.b, 0.112));
    const tip = screen(f.h.clone().addScaledVector(f.b, 0.98));
    const along = tip.clone().sub(guard);
    return { guard, tip, along, tilt: Math.atan2(Math.abs(along.y), Math.abs(along.x)) * DEG };
  };

  it('drags the hands across the screen and over its middle line', () => {
    const fr = play(move);
    const a = screen(fr[at(move, B.load)]!.h);
    const z = screen(fr[at(move, B.stop)]!.h);
    expect(a.distanceTo(z) / W).toBeGreaterThan(move === 'light3' ? 0.75 : 0.55);
    expect((a.x - W / 2) * (z.x - W / 2)).toBeLessThan(0);
    // And they stay in view: wound up at one edge, stopped at the other.
    for (const p of [a, z]) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(W);
      expect(p.y).toBeLessThan(H);
    }
  });

  it('never leads with the flat, stays in its plane and does not turn about its own length, from the load to the far end', () => {
    const fr = play(move);
    const n = new THREE.Vector3(...KATANA_CUTS[move].n);
    let twist = 0;
    for (let i = at(move, B.load); i < at(move, B.stop) - 1; i++) {
      const f = fr[i]!;
      const g = fr[i + 1]!;
      const v = mid(g).sub(mid(f));
      if (v.length() * HZ > 0.5) {
        // The blade's middle travels in the blade's own plane (along the edge and along its length: a drawn cut), never
        // across its flat, and the edge is in front, not the back.
        const flat = new THREE.Vector3().crossVectors(f.b, f.e);
        expect(Math.abs(Math.asin(v.clone().normalize().dot(flat))) * DEG).toBeLessThan(0.5);
        expect(v.dot(f.e)).toBeGreaterThan(0);
      }
      expect(Math.abs(Math.asin(f.b.dot(n))) * DEG).toBeLessThan(0.01);
      const rel = g.q.clone().multiply(f.q.clone().invert());
      if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
      twist += 2 * Math.atan2(new THREE.Vector3(rel.x, rel.y, rel.z).dot(f.b), rel.w) * DEG;
    }
    expect(Math.abs(twist)).toBeLessThan(1);
  });

  it('has its edge on the target from the end of the wind-up, and carries it in without turning it', () => {
    const fr = play(move, prev);
    const load = fr[at(move, B.load)]!;
    const land = fr[at(move, B.hit)]!;
    // Wound up: the edge within 25 degrees of straight at the target. As it lands: still into the scene.
    expect(load.e.angleTo(forward) * DEG).toBeLessThan(25);
    expect(land.e.dot(forward)).toBeGreaterThan(0.3);
    expect(load.e.angleTo(land.e) * DEG).toBeLessThan(15);
    // No frame of the strike shows the edge turned away from the target.
    for (let i = at(move, B.load); i <= at(move, B.hit); i++) expect(fr[i]!.e.dot(forward)).toBeGreaterThan(0.3);
  });

  it('reaches out toward the target as it lands: long on the screen, under the crosshair, not upright and not a stub', () => {
    const fr = play(move);
    const f = fr[at(move, B.hit)]!;
    const p = picture(f);
    const centre = new THREE.Vector2(W / 2, H / 2);
    const u = THREE.MathUtils.clamp(centre.clone().sub(p.guard).dot(p.along) / p.along.lengthSq(), 0, 1);
    // Seen from 14 degrees off its plane the blade passes a little to one side of the crosshair, not over it.
    // The rising cut most: its hands stay low and right so the arms do not cross the view, and the blade trails below.
    expect(p.guard.clone().addScaledVector(p.along, u).distanceTo(centre) / H).toBeLessThan(move === 'light2' ? 0.14 : 0.11);
    expect(p.along.length() / W).toBeGreaterThan(0.4);
    // 30 to 70 degrees off the line of sight: out toward the enemy, and still long on the screen.
    const off = f.b.angleTo(forward) * DEG;
    expect(off).toBeGreaterThan(30);
    expect(off).toBeLessThan(70);
    if (move === 'light3') {
      // The flat cut: level with the ground, at contact and all through the strike.
      expect(p.tilt).toBeLessThan(15);
      expect(Math.abs(Math.asin(f.b.y)) * DEG).toBeLessThan(8);
      for (let i = at(move, B.load); i <= at(move, B.hit); i++) expect(picture(fr[i]!).tilt).toBeLessThan(20);
    } else {
      expect(p.tilt).toBeGreaterThan(25);
      expect(p.tilt).toBeLessThan(60);
      // Never standing up: within 30 degrees of level, above it on the way down and below it on the way up.
      expect(Math.asin(f.b.y) * DEG * (move === 'light1' ? 1 : -1)).toBeGreaterThan(0);
      expect(Math.abs(Math.asin(f.b.y)) * DEG).toBeLessThan(30);
    }
  });

  it('is fastest as it lands, and all but still at the end of the load and in the hold', () => {
    // After the cut before it, as in a held chain: the wind-up was reached in that cut's set.
    const fr = play(move, prev);
    const hit = at(move, B.hit);
    const travel = (i: number) => mid(fr[Math.min(fr.length - 1, i + 1)]!).distanceTo(mid(fr[i]!)) * HZ;
    let peak = 0;
    let peakAt = 0;
    let turn = 0;
    let turnAt = 0;
    for (let i = at(move, B.load); i < at(move, B.stop); i++) {
      if (travel(i) > peak) { peak = travel(i); peakAt = i; }
      if (speed(fr, i) > turn) { turn = speed(fr, i); turnAt = i; }
    }
    // The blade's middle is at its fastest within a frame of landing, and well over 20 m/s.
    expect(travel(hit - 2)).toBeGreaterThan(20);
    expect(Math.abs(peakAt - hit)).toBeLessThan(0.012 * HZ);
    // Its turn is let go as it lands: fastest just after, over 28 degrees a frame.
    expect(turn).toBeGreaterThan(28);
    expect(turnAt).toBeGreaterThanOrEqual(hit - 2);
    expect(turnAt - hit).toBeLessThan(0.012 * HZ);
    for (let i = at(move, B.load) - Math.round(0.02 * HZ); i < at(move, B.load) - 2; i++) expect(speed(fr, i)).toBeLessThan(6);
    for (let i = at(move, B.settle) + 2; i < at(move, B.set) - 2; i++) expect(speed(fr, i)).toBeLessThan(6);
  });
});

describe('the bite', () => {
  it('shows the cut exactly where its blow lands on the frame the blade meets a body, however late that frame is', () => {
    const contact = new Float64Array(KATANA_POSES.light3.contact);
    for (const late of [0.2, 0.9, 1.6]) {
      resetClip();
      const a = new Anim();
      a.dt = 1 / 60;
      a.swing = 'light3';
      a.swingSeconds = 0.35;
      a.impact = 0.29;
      const frameShare = a.dt / a.swingSeconds;
      let p = 0;
      while (p + frameShare < a.impact + late * frameShare) {
        p += frameShare;
        step(a, p);
        // Until the blow lands the blade is never shown past its mark.
        expect(clipPose()[0]).toBeGreaterThanOrEqual(contact[0]! - 1e-6);
      }
      a.contact = a.dt;
      a.contactKind = 'flesh';
      step(a, p + frameShare * 0.33);
      for (let i = 0; i < 6; i++) expect(clipPose()[i]).toBeCloseTo(contact[i]!, 5);
    }
  });
});

describe('the stab', () => {
  function stab(sinkAt: (p: number) => number): { p: number; f: Frame; sink: number }[] {
    resetClip();
    const a = new Anim();
    a.dt = 1 / HZ;
    a.swing = 'stab';
    a.swingSeconds = 0.26;
    a.impact = STAB.hit;
    const out: { p: number; f: Frame; sink: number }[] = [];
    for (let i = 0; i / HZ <= 0.26; i++) {
      const p = i / HZ / 0.26;
      a.sink = sinkAt(p);
      step(a, p);
      out.push({ p, f: frame(i / HZ), sink: a.sink });
    }
    return out;
  }

  it('loads at the hip and puts the tip on the crosshair, the blade on one line all the way', () => {
    const fr = stab(() => 0);
    const load = fr.find(x => x.p >= STAB.load)!.f;
    const hit = fr.find(x => x.p >= STAB.hit)!.f;
    // The hip: low, right and close; the hands come 30 cm up the line from there.
    expect(load.h.x).toBeGreaterThan(0.1);
    expect(load.h.y).toBeLessThan(-0.1);
    expect(hit.h.distanceTo(load.h)).toBeGreaterThan(0.28);
    const tip = screen(hit.h.clone().addScaledVector(hit.b, 0.98));
    expect(tip.distanceTo(new THREE.Vector2(W / 2, H / 2)) / H).toBeLessThan(0.03);
    for (const x of fr) if (x.p >= STAB.load) expect(x.f.b.angleTo(load.b) * DEG).toBeLessThan(0.01);
  });

  it('drives the hands in and rips them out in step with the steel that is buried, whatever its timing', () => {
    // A buried length on a clock of its own: met late, in slowly, out early.
    const depth = (p: number) => 0.7 * THREE.MathUtils.smoothstep(p, 0.4, 0.55) * (1 - THREE.MathUtils.smoothstep(p, 0.62, 0.8));
    const fr = stab(depth);
    const along = (f: Frame) => f.h.z;
    const before = fr.find(x => x.p >= 0.4)!;
    const deep = fr.find(x => x.p >= 0.58)!;
    const out = fr.find(x => x.p >= 0.82)!;
    expect(along(before.f) - along(deep.f)).toBeGreaterThan(0.12);
    expect(along(out.f) - along(deep.f)).toBeGreaterThan(0.3);
    // In: the hilt goes forward only while more steel goes in. Out: back only while it comes out.
    let last = fr[0]!;
    for (const x of fr) {
      if (x.p > 0.4 && x.p < 0.62) expect(along(x.f)).toBeLessThanOrEqual(along(last.f) + 1e-9);
      if (x.p > 0.56 && x.p < 0.61) expect(Math.abs(along(x.f) - along(last.f))).toBeLessThan(1e-4);
      if (x.p > 0.62 && x.p < 0.8) expect(along(x.f)).toBeGreaterThanOrEqual(along(last.f) - 1e-9);
      last = x;
    }
  });
});

function pct(v: THREE.Vector3): readonly [number, number] {
  const p = screen(v);
  return [(p.x / W) * 100, (p.y / H) * 100];
}

function expectPct(got: readonly [number, number], want: readonly [number, number], tol: number): void {
  expect(Math.abs(got[0] - want[0])).toBeLessThanOrEqual(tol);
  expect(Math.abs(got[1] - want[1])).toBeLessThanOrEqual(tol);
}

describe('the cleave', () => {
  it('hits HIGH and PLANTED within 2 %, stays in its plane with no roll, and pulls straight back 0.12 m', () => {
    const fr = play('cleave', 'light2');
    const msAt = (ms: number) => fr[Math.round((ms / 1000) * HZ) + 1]!;
    const high = msAt(80);
    const load = msAt(128);
    const planted = msAt(180);
    // Kept HIGH lowered four 2% steps from (84, 38) to (84, 46) to remove the open left sleeve cuff from the bottom edge.
    expectPct(pct(high.h), [84, 46], 2);
    expectPct(pct(high.h.clone().addScaledVector(high.b, 0.112)), [86, 26], 2);
    expectPct(pct(planted.h), [80, 73], 2);
    expect(pct(planted.h)[1] - pct(load.h)[1]).toBeGreaterThanOrEqual(30);
    const pGuard = screen(planted.h.clone().addScaledVector(planted.b, 0.112));
    const pTip = screen(planted.h.clone().addScaledVector(planted.b, 0.98));
    expectPct([(pTip.x / W) * 100, (pTip.y / H) * 100], [47, 89], 2);
    expect(pGuard.distanceTo(pTip) / H).toBeGreaterThan(0.38);

    // In its plane within 0.01 deg and roll under 1 deg from 128 to 190 ms.
    const n = new THREE.Vector3(...KATANA_CUTS.cleave.n);
    const i0 = Math.round(0.128 * HZ) + 2;
    const i1 = Math.round(0.19 * HZ);
    let twist = 0;
    for (let i = i0; i < i1; i++) {
      const f = fr[i]!;
      const g = fr[i + 1]!;
      expect(Math.abs(Math.asin(f.b.dot(n))) * DEG).toBeLessThan(0.01);
      const rel = g.q.clone().multiply(f.q.clone().invert());
      if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
      twist += 2 * Math.atan2(new THREE.Vector3(rel.x, rel.y, rel.z).dot(f.b), rel.w) * DEG;
    }
    expect(Math.abs(twist)).toBeLessThan(1);

    // Pull-out (400 to 500 ms): blade direction unchanged (< 0.1 deg), hilt moves 0.12 m straight back along blade.
    const pull0 = fr[Math.round(0.4 * HZ)]!;
    const pull1 = fr[fr.length - 1]!;
    for (let i = Math.round(0.4 * HZ); i < fr.length; i++) {
      expect(fr[i]!.b.angleTo(pull0.b) * DEG).toBeLessThan(0.1);
    }
    expect(pull1.h.distanceTo(pull0.h)).toBeCloseTo(0.12, 3);
    expect(pull1.h.clone().sub(pull0.h).normalize().dot(pull0.b)).toBeCloseTo(-1, 4);
  });
});

describe('the tornado', () => {
  function playSpin(): Frame[] {
    resetClip();
    const a = new Anim();
    a.dt = 1 / HZ;
    a.swing = 'light3';
    a.swingSeconds = 0.35;
    a.impact = 0.29;
    for (let i = 0; i / HZ <= 0.35; i++) step(a, i / HZ / 0.35);
    a.swing = 'spin';
    a.swingSeconds = 0.5;
    a.impact = 0.12;
    const out: Frame[] = [];
    for (let i = 0; i / HZ <= 0.5 + 1e-9; i++) {
      step(a, i / HZ / 0.5);
      out.push(frame(i / HZ));
    }
    return out;
  }

  it('hits 0, 360 and 720 degrees at 60, 160 and 260 ms, reaches RAISED by 380 ms, and stands up about its edge', () => {
    expect(spinAngle(60) * DEG).toBeCloseTo(0, 3);
    expect(spinAngle(160) * DEG).toBeCloseTo(360, 3);
    expect(spinAngle(260) * DEG).toBeCloseTo(720, 3);

    const fr = playSpin();
    const raised = fr[Math.round(0.38 * HZ)]!;
    const want = KATANA_POSES.spin.raised;
    expect(raised.h.distanceTo(new THREE.Vector3(want[0], want[1], want[2]))).toBeLessThan(1e-3);
    const qWant = new THREE.Quaternion().setFromEuler(new THREE.Euler(want[3], want[4], want[5], 'XYZ'));
    expect(raised.q.angleTo(qWant) * DEG).toBeLessThan(0.5);

    // Rotation axis from the cut's end (308 ms) to RAISED is within 5 degrees of the end pose's edge.
    const end = fr[Math.round(0.308 * HZ)]!;
    const rel = qWant.clone().multiply(end.q.clone().invert());
    if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
    const axis = new THREE.Vector3(rel.x, rel.y, rel.z).normalize();
    const offEdge = Math.min(axis.angleTo(end.e) * DEG, axis.angleTo(end.e.clone().negate()) * DEG);
    expect(offEdge).toBeLessThan(5);

    // Held still from 420 to 500 ms.
    for (let i = Math.round(0.42 * HZ); i < fr.length - 1; i++) expect(speed(fr, i)).toBeLessThan(0.5);
  });
});

describe('the flying slash', () => {
  it('hits GATHER, RELEASE and HELD within 2 %, stays still in its holds, stays level, and never whips through', () => {
    const fr = play('wave');
    const msAt = (ms: number) => fr[Math.round((ms / 1000) * HZ) + 1]!;
    const gather = msAt(40);
    const release = msAt(168);
    const held = msAt(230);

    expectPct(pct(gather.h), [68, 76], 2);
    expectPct(pct(gather.h.clone().addScaledVector(gather.b, 0.112)), [78, 74], 2);
    expectPct(pct(release.h), [22, 68], 2);
    expectPct(pct(release.h.clone().addScaledVector(release.b, 0.112)), [31, 66], 2);
    expectPct(pct(release.h.clone().addScaledVector(release.b, 0.98)), [71, 54], 2);
    expectPct(pct(held.h), [18, 69], 2);
    expectPct(pct(held.h.clone().addScaledVector(held.b, 0.112)), [27, 65], 2);
    expectPct(pct(held.h.clone().addScaledVector(held.b, 0.98)), [61, 52], 2);

    // Still from 60 to 120 ms and from 240 to 420 ms: under 0.5 deg a frame.
    for (let i = Math.round(0.06 * HZ); i < Math.round(0.12 * HZ); i++) expect(speed(fr, i)).toBeLessThan(0.5);
    for (let i = Math.round(0.24 * HZ); i < fr.length - 1; i++) expect(speed(fr, i)).toBeLessThan(0.5);

    // Tilt on screen under 15 deg from 40 to 420 ms; blade never passes 30 deg off the line to the target.
    const toTarget = new THREE.Vector3(0, 0.24, -1.65).normalize();
    for (let i = Math.round(0.04 * HZ) + 2; i < fr.length; i++) {
      const f = fr[i]!;
      const g = screen(f.h.clone().addScaledVector(f.b, 0.112));
      const t = screen(f.h.clone().addScaledVector(f.b, 0.98));
      const tilt = Math.atan2(Math.abs(t.y - g.y), Math.abs(t.x - g.x)) * DEG;
      expect(tilt).toBeLessThan(15);
      expect(f.b.angleTo(toTarget) * DEG).toBeGreaterThan(30);
    }
  });
});

describe('the flurry', () => {
  function playFlurry(sinkAt?: (p: number) => number): Frame[] {
    resetClip();
    const a = new Anim();
    a.dt = 1 / HZ;
    a.swing = 'stab';
    a.swingSeconds = 0.26;
    a.impact = STAB.hit;
    for (let i = 0; i / HZ <= 0.26; i++) step(a, i / HZ / 0.26);
    a.swing = 'flurry';
    a.swingSeconds = 0.55;
    a.impact = 0;
    const out: Frame[] = [];
    for (let i = 0; i / HZ <= 0.55 + 1e-9; i++) {
      const p = i / HZ / 0.55;
      a.sink = sinkAt ? sinkAt(p) : 0;
      step(a, p);
      out.push(frame(i / HZ));
    }
    return out;
  }

  it('lands six alternating stabs within 1 % of their table points with over 250 px hilt travel between stabs', () => {
    const fr = playFlurry();
    const want: readonly (readonly [number, number, number, number])[] = [
      [25, 52, 53, 1],
      [92, 47, 48, -1],
      [183, 53, 47, 1],
      [275, 48, 53, -1],
      [367, 51, 46, 1],
      [458, 50, 50, 1],
    ];
    for (let k = 0; k < want.length; k++) {
      const [ms, tx, ty, side] = want[k]!;
      const f = fr[Math.round((ms / 1000) * HZ)]!;
      expectPct(pct(f.h.clone().addScaledVector(f.b, 0.98)), [tx, ty], 1);
      const hx = pct(f.h)[0];
      if (side > 0) expect(hx).toBeGreaterThan(50);
      else expect(hx).toBeLessThan(50);
      if (k > 0) {
        const prevMs = want[k - 1]![0];
        const iStart = Math.round(((prevMs + 16) / 1000) * HZ);
        const iOut = Math.round((ms / 1000) * HZ);
        let travel = 0;
        for (let i = iStart; i < iOut; i++) travel += screen(fr[i]!.h).distanceTo(screen(fr[i + 1]!.h));
        expect(travel).toBeGreaterThan(250);
        const fBack = fr[Math.round(((ms - 30) / 1000) * HZ)]!;
        expect(screen(f.h).distanceTo(screen(fBack.h))).toBeGreaterThan(300);
      }
    }
    // Last stab drives to (58, 63) by 490 ms.
    const drive = fr[Math.round(0.49 * HZ)]!;
    expectPct(pct(drive.h), [58, 63], 2);
  });

  it('pulls the hilt back in step with a falling sink on the last stab', () => {
    const depth = (p: number) => (p < 458 / 550 ? 0 : p < 0.9 ? 0.3 : 0.3 * (1 - (p - 0.9) / 0.1));
    const fr = playFlurry(depth);
    const held = fr[Math.round(0.495 * HZ)]!;
    const end = fr[fr.length - 1]!;
    // Visible end stays pinned while hands pull back 0.3 m.
    const vis0 = held.h.clone().addScaledVector(held.b, 0.98 - 0.3);
    const vis1 = end.h.clone().addScaledVector(end.b, 0.98);
    expect(vis1.distanceTo(vis0)).toBeLessThan(0.02);
    expect(end.h.distanceTo(held.h)).toBeGreaterThan(0.28);
  });
});


describe('katana transitions', () => {
  it.each(['light1', 'light2', 'light3'] as const)('%s spends the load bringing the hands around before the wrists', move => {
    const a = new Anim();
    a.dt = 0;
    a.swing = move;
    a.swingSeconds = MOVES[move][0];
    const beats = KATANA_BEATS[move];
    a.impact = beats.hit;
    step(a, 0);
    const start = frame(0);
    step(a, beats.load / 2);
    const halfway = frame(0);
    step(a, beats.load);
    const loaded = frame(0);
    const straight = start.h.clone().lerp(loaded.h, 0.5);
    expect(halfway.h.distanceTo(straight)).toBeGreaterThan(0.01);
    const turn = start.q.angleTo(halfway.q) / start.q.angleTo(loaded.q);
    expect(turn).toBeGreaterThan(0.25);
    expect(turn).toBeLessThan(0.5);
    expect(loaded.h.distanceTo(new THREE.Vector3().fromArray(KATANA_POSES[move].load))).toBeLessThan(1e-6);
  });

  it('starts the ground slam recovery from the extracted blade', () => {
    const a = new Anim();
    const beats = KATANA_BEATS.groundSlam;
    a.dt = 0;
    a.swing = 'groundSlam';
    a.swingSeconds = 0.56;
    a.impact = beats.hit;
    step(a, 0.68);
    const planted = frame(0);
    step(a, beats.set - 1e-6);
    const pulled = frame(0);
    step(a, beats.set + 1e-6);
    const recovery = frame(0);
    expect(planted.h.distanceTo(pulled.h)).toBeCloseTo(0.14, 5);
    expect(pulled.h.distanceTo(recovery.h)).toBeLessThan(1e-5);
    expect(pulled.q.angleTo(recovery.q)).toBeLessThan(1e-5);
    expect(a.sink).toBe(0);
  });

  it.each([30, 60, 120])('catches a parry and returns to rest at %d fps', hz => {
    const a = new Anim();
    a.dt = 1 / hz;
    step(a, 0);
    const start = frame(0);
    a.deflect.n++;
    a.deflect.parry = true;
    let first = 0, peak = 0;
    for (let i = 1; i <= Math.ceil(hz * 0.32); i++) {
      a.time = i / hz;
      step(a, 0);
      const travel = frame(0).h.distanceTo(start.h);
      if (i === 1) first = travel;
      peak = Math.max(peak, travel);
    }
    expect(first).toBeGreaterThan(0.04);
    expect(first).toBeLessThan(peak * 0.8);
    expect(peak).toBeGreaterThan(0.7);
    expect(frame(0).h.distanceTo(start.h)).toBeLessThan(1e-5);
  });
});

it('keeps the same hilt and point throughout a thrust whether the body masks the blade or not', () => {
  function thrust(masked: boolean) {
    resetClip();
    const a = new Anim();
    a.dt = 1 / 120;
    a.swing = 'heavyThrust';
    a.swingSeconds = 0.66;
    a.impact = 0.23;
    a.stabDepth = masked;
    const poses = [];
    for (let i = 0; i <= 79; i++) {
      const p = i * a.dt / a.swingSeconds;
      a.sink = 0.72 * THREE.MathUtils.smoothstep(p, a.impact, 0.38) * (1 - THREE.MathUtils.smoothstep(p, 0.69, 0.83));
      step(a, p);
      const { h, b } = frame(i * a.dt);
      poses.push([h, h.clone().addScaledVector(b, 0.98)]);
    }
    return poses;
  }
  expect(thrust(true)).toEqual(thrust(false));
});

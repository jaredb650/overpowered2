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
import { clip, clipPose, KATANA_BEATS, KATANA_CUTS, KATANA_POSES, resetClip, STAB } from './swordClip';
import { cutPose, cutThrough, solveCut } from './swordCut';

const W = 1440;
const H = 900;
const TAN = Math.tan((29 * Math.PI) / 180);
const HZ = 960;
const DEG = 180 / Math.PI;

/** Seconds and hit share of each move, as the game plays them (weapons/data.ts SWORD.chain, melee/data.ts KATANA). */
const MOVES = { light1: [0.25, 0.28], light2: [0.3, 0.23], light3: [0.35, 0.29], wave: [0.42, 0.12], cleave: [0.5, 0.36] } as const;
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

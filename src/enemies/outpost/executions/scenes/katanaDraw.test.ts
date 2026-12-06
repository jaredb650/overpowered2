/**
 * The quiet draw (scenes/katanaDraw.ts, katana plan section 7.2): its times and tracks against the contract, the dash, the
 * cut in the slice plane landing exactly on him at 0.45, the machine checks the owner asked for (the swing travels with the
 * arm, the sheath's wall and far end, his breathing while locked, the arms within their limits), and the whole scene once on
 * the real Outpost and damage model (one slice kill, every sound at its moment).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { inView } from '../../../../weapons/viewmodels/execution';
import { bladePose } from '../../../../weapons/viewmodels/katanaKit';
import { SAYA } from '../../../../weapons/viewmodels/models/saya';
import { KATANA } from '../../../../weapons/viewmodels/models/sword';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { armCheck, realHands, wristOf } from '../armCheck';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { bodyDir, cameraAt, checkScene, smoothAt, stepLegSmooth, stepsAt, type TimedKey } from '../scene';
import draw, {
  ARRIVE, BREATH, BRIGHT, CALL_SOUNDS, CHOP_SOUND, CLEAR, DASH, DASH_LEN, DASH_SIDE, DRAW, FACE, FLASH, HIP, HIT, HOME, KILL, LAID, LENGTH, LIFT,
  LOWERED, MONO_ALONG, MONO_EDGE, NOTO, PART, POINT_IN, SHAKE_AT, SHING, SLANT, SLICE, SPLIT_SOUND, STAND, STEPS, STOP, SWING_LEAD, THUMB, TIP_ALONG,
  TURNED_BY, DROP_AT, SHORT, GUARD_KEYS, GUARD_KEYS_ENERGY, LIFT_KEYS, MOUTH_KEYS, OPEN_KEYS, DASH_YAW, DASH_ANGLE, TURNED_TO_LINE, WEB_LIFT, contact, cutPose, inPlane, notoLine, notoPose, onLine, line, planeAxes, through,
  PLAIN, SIDE,
} from './katanaDraw';
import { SHAKE, SHAKE_CALL, SHAKE_SOUNDS, SWING_PEAK } from './katanaShake';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

describe('the quiet draw: its numbers', () => {
  it('is the registry\'s katanaDraw, real, standing only, the katana only, 2.05 s', () => {
    expect(SCENES.find(s => s.id === 'katanaDraw')).toBe(draw);
    expect(draw.placeholder).toBeFalsy();
    expect(draw.bodies).toEqual(['stand']);
    expect(draw.weapons).toEqual(['sword']);
    expect(draw.blade).toBe(true);
    expect(draw.fov).toBe(76);
    expect(draw.framing.stand).toEqual({ dist: 1.4, aim: 'sternum', drop: 0 });
    expect(draw.length).toBe(LENGTH);
    expect(LENGTH).toBe(2.05);
    expect(draw.killAt).toBe(1.52);
    expect(draw.drawAt).toBe(DRAW);
    expect(DRAW).toBe(1.88);
  });

  it('keeps the scene contract (K22)', () => {
    expect(checkScene(draw, sounds)).toEqual([]);
  });

  it('times: thumb 0.34, dash 0.38 to 0.50, the hit 0.45, stopped by 0.48, shake 0.86, home 1.50, kill 1.52 (K1)', () => {
    expect(THUMB).toBe(0.34);
    expect(DASH).toBe(0.38);
    expect(HIT).toBe(0.45);
    expect(ARRIVE).toBe(0.5);
    expect(SHAKE_AT).toBe(0.86);
    expect(LIFT).toBeCloseTo(1.08, 9);
    expect(POINT_IN).toBe(1.34);
    expect(HOME).toBe(1.5);
    expect(KILL).toBe(1.52);
    expect(PART).toBeCloseTo(1.66, 9);
    // Total stillness between the thumb and the dash: the draw's wind-up.
    expect(DASH - THUMB).toBeGreaterThanOrEqual(0.03);
    // The cut: from the blade leaving the mouth to the stop, 0.10 s or less (law 3), the hit inside it.
    expect(STOP - CLEAR).toBeLessThanOrEqual(0.1);
    expect(CLEAR).toBeLessThan(HIT);
    expect(HIT).toBeLessThan(STOP);
    expect(draw.cuts).toEqual([{ from: CLEAR, to: STOP, noWind: true }]);
    // Turns about the blade's length only between moves: with the sheath as it comes out, the shake's carry, onto the hand.
    expect(draw.turns).toEqual([{ from: DASH, to: TURNED_BY }, { from: SHAKE_AT, to: SHAKE_AT + SHAKE.wind + 0.005 }, { from: LIFT, to: LAID }]);
    expect(TURNED_BY - CLEAR).toBeLessThanOrEqual(1 / 60 + 1e-9);
    // The sheathing is not rushed: 0.42 s from the lift to the click; the look is on him 0.10 s before it.
    expect(HOME - LIFT).toBeCloseTo(0.42, 9);
    expect(draw.camera[draw.camera.length - 1]).toMatchObject({ t: 1.4, free: 0 });
    expect(draw.length).toBeLessThanOrEqual(2.1);
  });

  it('one kill at 1.52: a slash that splits him on the slant with gore\'s own hold; no slow motion', () => {
    const k = draw.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.slice).toBe(SLICE);
    expect(k.hold).toBeUndefined();
    expect(k.part).toBe(0.7);
    expect(k.slide).toBe(1.8);
    const n = V(...SLICE.normal);
    expect(n.length()).toBeCloseTo(1, 9);
    // Rising toward his left, SLANT degrees from level: `/` from the front, `\` from behind.
    expect(deg(Math.acos(Math.abs(n.y)))).toBeCloseTo(SLANT, 6);
    expect(n.x).toBeGreaterThan(0);
    expect(n.y).toBeLessThan(0);
    expect(SLANT).toBeGreaterThanOrEqual(30);
  });

  it('the dash: 2.90 m on one straight line to the player\'s right (past his left side), at least 0.55 m from his chest, ending 1 m and more past him (9.4)', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    stepsAt(draw, DASH, a);
    stepsAt(draw, ARRIVE, b);
    expect(a.length()).toBe(0);
    expect(Math.abs(b.length() - 2.9)).toBeLessThan(0.05);
    expect(DASH_LEN).toBe(2.9);
    expect(STEPS[STEPS.length - 1]!.t).toBe(ARRIVE);
    // One straight line: every key on it.
    const dir = b.clone().normalize();
    let nearest = Infinity;
    for (let t = DASH; t <= ARRIVE + 1e-9; t += 0.002) {
      stepsAt(draw, t, a);
      expect(Math.abs(a.x * dir.z - a.z * dir.x)).toBeLessThan(1e-9);
      // His chest at (STAND, 0), the player's eye over (fwd, right).
      nearest = Math.min(nearest, Math.hypot(a.x - STAND, a.z));
    }
    expect(nearest).toBeGreaterThanOrEqual(0.55);
    expect(nearest).toBeCloseTo(DASH_SIDE, 1);
    // To the right: he is on the player's left as they pass.
    expect(SIDE).toBe(1);
    expect(b.z).toBeGreaterThan(0);
    expect(b.x - STAND).toBeGreaterThanOrEqual(1);
    // Speeding up into the cut: under a third of the way by 0.45, the rest by 0.50 and a dead stop.
    stepsAt(draw, HIT, a);
    expect(a.length()).toBeLessThan(DASH_LEN / 3);
  });

  it('he turns to face where the player will be at the cut, then never turns again; his root is still for the last 0.10 s', () => {
    // Toward the player's line, which is on his left: his front turns to the screen's right.
    expect(FACE).toBeGreaterThan(0);
    expect(deg(FACE)).toBeLessThan(30);
    for (const k of draw.victim) {
      expect(k.shape.flare ?? 0).toBe(0);
      expect(k.shape.x ?? 0).toBeLessThanOrEqual(0.16);
      if (k.t >= 0.34) {
        expect(k.yaw).toBe(FACE);
        expect(k.pull).toBe(-0.05);
      }
    }
  });

  it('every sound is a catalog id; whoosh peaks 0.04 to 0.07 s before HIT and meteor chop sits on HIT (K21)', () => {
    for (const c of draw.cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of [...CALL_SOUNDS, ...SHAKE_SOUNDS]) expect(isSound(id), id).toBe(true);
    expect(isSound(BRIGHT.id)).toBe(true);
    expect(CHOP_SOUND).toBe('katana_meteor_chop');
    expect(SPLIT_SOUND).toBe('katana_split_full');
    expect(CALL_SOUNDS).toContain(CHOP_SOUND);
    expect(CALL_SOUNDS).toContain(SPLIT_SOUND);
    // The sword whoosh (`katana_swing_light` + bright airy `BRIGHT.id`) peaks 0.04 to 0.07 s before `HIT`.
    expect(SWING_LEAD).toBeGreaterThanOrEqual(0.04);
    expect(SWING_LEAD).toBeLessThanOrEqual(0.07);
    const swing = draw.cues.find(c => 'sound' in c && c.sound === 'katana_swing_light');
    const bright = draw.cues.find(c => 'sound' in c && c.sound === BRIGHT.id);
    expect(swing).toBeDefined();
    expect(bright).toBeDefined();
    const swingPeakBeforeHit = HIT - (swing!.t + SWING_PEAK.katana_swing_light);
    const brightPeakBeforeHit = HIT - (bright!.t + BRIGHT.peak);
    expect(swingPeakBeforeHit).toBeGreaterThanOrEqual(0.04 - 1e-6);
    expect(swingPeakBeforeHit).toBeLessThanOrEqual(0.07 + 1e-6);
    expect(brightPeakBeforeHit).toBeGreaterThanOrEqual(0.04 - 1e-6);
    expect(brightPeakBeforeHit).toBeLessThanOrEqual(0.07 + 1e-6);
    expect(draw.cues.some(c => 'call' in c && c.call === SHAKE_CALL.energySwing && c.t === swing!.t)).toBe(true);
    // The meteor chop sits on the hit frame (`HIT`), and the split kill sound stays on `KILL`.
    expect(draw.cues.some(c => 'call' in c && c.call === 'draw:chop' && Math.abs(c.t - HIT) < 1e-6)).toBe(true);
    expect(draw.cues.some(c => 'call' in c && c.call === 'draw:split' && Math.abs(c.t - KILL) < 1e-6)).toBe(true);
    // The shake's beam-off is not used: the energy blade's beam goes at the click.
    expect(draw.cues.some(c => 'call' in c && c.call === SHAKE_CALL.off)).toBe(false);
    expect(draw.cues.find(c => 'fov' in c)).toEqual({ t: DASH, fov: [5, 0.15] });
  });
});

// ---------------------------------------------------------------------------------------------
// The cut in the plane
// ---------------------------------------------------------------------------------------------

describe('the quiet draw: the cut', () => {
  /** A contact frame as the scene sees it: him 1 m ahead and a little right, facing the player, the plane on the slant. */
  const frame = () => {
    const c = contact();
    c.P.set(0.25, -0.2, -0.95);
    const front = V(-0.25, 0, 0.95).normalize();
    const left = new THREE.Vector3().crossVectors(V(0, 1, 0), front).normalize();
    const n = left.clone().multiplyScalar(SLICE.normal[0]).addScaledVector(V(0, 1, 0), SLICE.normal[1]);
    return planeAxes(c, n, front);
  };

  it('lands exactly: the cutting part on his point at 0.45, to the millimetre (K12)', () => {
    const c = frame();
    const p = cutPose(bladePose(), HIT, c);
    const mono = p.guard.clone().addScaledVector(p.dir, MONO_ALONG).addScaledVector(p.edge, MONO_EDGE);
    expect(mono.distanceTo(c.P)).toBeLessThan(0.001);
  });

  it('one plane, the edge leading, no roll, from the blade leaving the mouth to the stop (laws 5, 6, 8)', () => {
    const c = frame();
    const a = bladePose(), b = bladePose();
    let lead = 0;
    for (let t = CLEAR; t < STOP - 1e-6; t += 0.002) {
      cutPose(a, t, c);
      cutPose(b, t + 0.002, c);
      // In the plane: the blade's line and its edge.
      expect(Math.abs(b.dir.dot(c.N))).toBeLessThan(1e-6);
      expect(Math.abs(b.edge.dot(c.N))).toBeLessThan(1e-6);
      const ma = a.guard.clone().addScaledVector(a.dir, MONO_ALONG), mb = b.guard.clone().addScaledVector(b.dir, MONO_ALONG);
      const v = mb.sub(ma);
      if (v.length() > 0.002) lead = Math.max(lead, deg(v.angleTo(b.edge.clone().add(a.edge))));
    }
    // The lead on the real man and arms is the arm check's (below); on this stand-in frame it is within a few degrees of it.
    expect(lead).toBeLessThanOrEqual(20);
  });

  it('`through` runs through its three keys, never past them, and arrives at the stop still moving', () => {
    expect(through(CLEAR, 0, 1, 2)).toBe(0);
    expect(through(HIT, 0, 1, 2)).toBeCloseTo(1, 9);
    expect(through(STOP, 0, 1, 2)).toBe(2);
    let last = -1;
    for (let t = CLEAR; t <= STOP; t += 0.001) {
      const v = through(t, 0, 1, 2);
      expect(v).toBeGreaterThanOrEqual(last - 1e-9);
      expect(v).toBeLessThanOrEqual(2 + 1e-9);
      last = v;
    }
    expect(through(STOP - 0.001, 0, 1, 2)).toBeLessThan(2 - 0.01);
  });

  it('the in-plane edge is square to the blade', () => {
    const c = frame();
    const d = new THREE.Vector3(), e = new THREE.Vector3();
    for (const th of [-2, -1, 0, 0.5, 1.2]) {
      inPlane(c, th, d, e);
      expect(Math.abs(d.dot(e))).toBeLessThan(1e-9);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The sheathing
// ---------------------------------------------------------------------------------------------

describe('the quiet draw: the sheathing', () => {
  it('the back of the blade crosses the left hand at the mouth until the point is at the mouth; then it is on the sheath\'s line to the millimetre (9.4)', () => {
    const from = line();
    from.p.set(-0.3, -0.42, -0.24);
    from.d.set(-0.42, -0.5, 0.76).normalize();
    from.e.set(0, 1, 0).addScaledVector(from.d, -from.d.y).normalize();
    const l = line();
    const p = bladePose(), q = bladePose();
    for (let t = LAID; t < DROP_AT; t += 0.005) {
      notoLine(l, t, from);
      notoPose(p, t, l);
      // The blade lies across the web (the mouth, lifted): the web is on its line, between the guard and just past the point.
      const off = l.p.clone().addScaledVector(l.e, WEB_LIFT).sub(p.guard);
      const along = off.dot(p.dir);
      expect(off.clone().addScaledVector(p.dir, -along).length()).toBeLessThan(1e-6);
      expect(along).toBeGreaterThan(0);
      expect(along).toBeLessThan(TIP_ALONG + SHORT + 1e-6);
    }
    for (let t = POINT_IN; t <= HOME; t += 0.005) {
      notoLine(l, t, from);
      notoPose(p, t, l);
      // Home along the sheath's own curve, edge square to the blade.
      expect(Math.abs(p.edge.dot(p.dir))).toBeLessThan(1e-6);
    }
    notoLine(l, HOME, from);
    notoPose(p, HOME, l);
    onLine(q, l, 0);
    expect(p.guard.distanceTo(q.guard)).toBeLessThan(0.001);
    expect(deg(p.dir.angleTo(q.dir))).toBeLessThan(0.1);
  });
});

// ---------------------------------------------------------------------------------------------
// The real hands: the owner's machine checks
// ---------------------------------------------------------------------------------------------

describe('the quiet draw on the real arms (arm check, swing travel, the sheath)', () => {
  const hands = realHands();
  type Row = { t: number; mono: THREE.Vector3; tip: THREE.Vector3; palm: THREE.Vector3; fore: THREE.Vector3; blade: THREE.Vector3; wR: number; sheathBad: number; capSeen: boolean; sheath: boolean };
  const rows: Row[] = [];
  const tan = Math.tan(THREE.MathUtils.degToRad(76 / 2));
  const C = V(0, KATANA.bow, KATANA.rootZ - KATANA.guardZ);
  const seat: number[] = [];
  const bad: string[] = [];
  let report: ReturnType<typeof armCheck>;
  beforeAll(() => {
    const solve = hands.solve.bind(hands);
    (hands as unknown as { solve: (t: number) => void }).solve = (t: number) => {
      solve(t);
      if (!hands.propShown('katana')) return;
      const k = hands.prop('katana');
      k.root.updateMatrixWorld(true);
      const w = (n: string) => new THREE.Vector3().setFromMatrixPosition(k.sockets[n]!.matrixWorld);
      const tip = w('tip'), mono = w('mono'), guard = w('guard');
      const arm = hands.arm('R');
      const fore = new THREE.Vector3().subVectors(arm.bones[3]!.position, arm.bones[1]!.position).normalize();
      // The blade against the sheath. Every point of the blade keeps its distance from the centre of the bow it slides on
      // (sheathLine turns it about that centre), so a point inside the sheath's body is either on its own place in the slot
      // (the seated frame's distance) or through the wall. Points clear of the body (3 cm and more off the slot) are not in it.
      let sheathBad = 0, capSeen = false;
      const sheath = hands.propShown('sheath');
      if (sheath) {
        const s = hands.prop('sheath');
        s.root.updateMatrixWorld(true);
        const inv = s.root.matrixWorld.clone().invert();
        for (let i = 0; i <= 8; i++) {
          const p = guard.clone().lerp(tip, i / 8).applyMatrix4(inv);
          const r = Math.hypot(p.y - C.y, p.z - C.z);
          if (seat[i] === undefined) seat[i] = r;
          if (p.z < -0.01 && p.z > -SAYA.length) {
            const off = Math.hypot(p.x, r - seat[i]!);
            if (off < 0.03) sheathBad = Math.max(sheathBad, off);
            if (off < 0.03 && off > 0.004) bad.push(`${t.toFixed(3)} point ${i}/8, ${(-p.z).toFixed(3)} m in, ${(off * 100).toFixed(1)} cm off the slot`);
          }
        }
        const cap = V(0, 0, -SAYA.length).applyMatrix4(s.root.matrixWorld);
        capSeen = inView(cap, tan, 1.6);
      }
      rows.push({ t, mono, tip, palm: hands.R.position.clone(), fore, blade: tip.clone().sub(guard).normalize(), wR: wristOf(hands, 'R'), sheathBad, capSeen, sheath });
    };
    report = armCheck(draw, 'stand', { dt: 1 / 120 });
    (hands as unknown as { solve: unknown }).solve = solve;
  });

  it('arm check: the wrists, the sleeves and the lead in the cut (K5, K9)', () => {
    // The two numbers the check still names, each one frame under or at the edge of the screen, are written up in
    // docs/notes/executions.md: the palm 0.82 m out mid-draw (no sleeve end seen in the game), the hold change at 1.134.
    const known = /right palm 0\.8\d m from the eye on the screen at 0\.4\d s|right wrist 5[0-3] degrees at 1\.1\d s/;
    expect(report.over.filter(o => !known.test(o))).toEqual([]);
    expect(report.cuts[0]!.lead).toBeLessThanOrEqual(15);
    expect(report.roll).toBeLessThanOrEqual(5);
    expect(rows.some(r => r.t >= CLEAR && r.t <= STOP && r.wR > 50)).toBe(false);
  });

  it('swing travel: the hands go 0.5 m and more in the draw-cut, and the wrist turns under 30% of the blade\'s turn', () => {
    const cut = rows.filter(r => r.t >= DASH - 1e-6 && r.t <= STOP + 1e-6);
    let travel = 0;
    for (let i = 1; i < cut.length; i++) travel += cut[i]!.palm.distanceTo(cut[i - 1]!.palm);
    expect(travel).toBeGreaterThanOrEqual(0.5);
    const arc = rows.filter(r => r.t >= CLEAR - 1e-6 && r.t <= STOP + 1e-6);
    let turn = 0, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < arc.length; i++) {
      if (i > 0) turn += deg(arc[i]!.blade.angleTo(arc[i - 1]!.blade));
      const a = deg(arc[i]!.fore.angleTo(arc[i]!.blade));
      lo = Math.min(lo, a);
      hi = Math.max(hi, a);
    }
    expect(turn).toBeGreaterThan(45);
    expect((hi - lo) / turn).toBeLessThan(0.3);
  });

  it('the sheath: the blade never through its wall, its far end never on the screen', () => {
    expect(rows.filter(r => r.sheath).length).toBeGreaterThan(100);
    expect(bad).toEqual([]);
    expect(Math.max(...rows.map(r => r.sheathBad))).toBeLessThan(0.004);
    expect(rows.some(r => r.capSeen)).toBe(false);
  });

  it('the right hand holds the hilt the plain way from first to last, never over 32 degrees', () => {
    expect(PLAIN).toEqual({ R: false });
    expect(report.worst.R.wrist).toBeLessThanOrEqual(32);
  });

  it('the draw is seen: the guard on the screen while the blade comes out of the mouth', () => {
    const r = report.rows.find(x => Math.abs(x.t - SHING) < 0.005)!;
    expect(r.prop).not.toBeNull();
    expect(Math.abs(r.prop!.base[0])).toBeLessThan(1);
    expect(Math.abs(r.prop!.base[1])).toBeLessThan(1);
  });

  it('the ready: the sheath\'s mouth at the left hip, low left on the screen', () => {
    expect(HIP.p.x).toBeLessThan(0);
    expect(-HIP.p.y / -HIP.p.z).toBeLessThan(0.8 * tan / Math.tan(THREE.MathUtils.degToRad(38)));
    expect(NOTO.p.x).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Smooth: no stop-motion
// ---------------------------------------------------------------------------------------------

/**
 * Every key of a channel that is not a hold, where the channel goes on the same way on both sides, is passed moving: its
 * speed there at least a third of the slower of the two slopes either side, and the same just before and just after (no
 * kink). Returns the keys that fail, in words.
 */
function stops<K extends TimedKey>(name: string, keys: readonly K[], get: (k: K) => number): string[] {
  const out: string[] = [];
  const at = (t: number): number => smoothAt(keys, t, get);
  for (let i = 1; i + 1 < keys.length; i++) {
    const k = keys[i]!;
    if (k.hold) continue;
    const d0 = (get(k) - get(keys[i - 1]!)) / (k.t - keys[i - 1]!.t), d1 = (get(keys[i + 1]!) - get(k)) / (keys[i + 1]!.t - k.t);
    if (d0 * d1 <= 0) continue;
    const h = 1e-4;
    const v = (at(k.t + h) - at(k.t - h)) / (2 * h);
    const before = (at(k.t - h) - at(k.t - 2 * h)) / h, after = (at(k.t + 2 * h) - at(k.t + h)) / h;
    if (Math.abs(v) < Math.min(Math.abs(d0), Math.abs(d1)) / 3) out.push(`${name} all but stops at ${k.t}`);
    if (Math.abs(before - after) > 0.05 * Math.abs(v) + 1e-3) out.push(`${name} kinks at ${k.t}`);
  }
  return out;
}

describe('the quiet draw: smooth, no stop-motion', () => {
  it('is a smooth scene: its keyed tracks are one curve through their keys (scene.ts smoothAt)', () => {
    expect(draw.smooth).toBe(true);
  });

  it('no key that is not a hold is a stop: the camera, the dash, his root, the sheathing\'s own channels', () => {
    const bad = [
      ...stops('yaw', draw.camera, k => k.yaw ?? 0), ...stops('pitch', draw.camera, k => k.pitch ?? 0),
      ...stops('drop', draw.camera, k => k.drop ?? 0), ...stops('free', draw.camera, k => k.free ?? 0),
      ...stops('dash fwd', STEPS, k => k.fwd), ...stops('dash right', STEPS, k => k.right),
      ...stops('his pull', draw.victim, k => k.pull ?? 0), ...stops('his turn', draw.victim, k => k.yaw ?? 0),
      ...stops('guard', GUARD_KEYS, k => k.v), ...stops('guard (energy)', GUARD_KEYS_ENERGY, k => k.v),
      ...stops('mouth', MOUTH_KEYS, k => k.v), ...stops('lift', LIFT_KEYS, k => k.v), ...stops('open', OPEN_KEYS, k => k.v),
    ];
    expect(bad).toEqual([]);
  });

  it('the dash: from rest, through the cut at speed, a burst, and a dead stop at 0.50', () => {
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    const v = (t: number, h = 1e-4) => stepsAt(draw, t + h, p).distanceTo(stepsAt(draw, t - h, q)) / (2 * h);
    expect(v(DASH + 2e-4, 1e-4)).toBeLessThan(0.5);
    expect(v(HIT)).toBeGreaterThan(10);
    expect(v(ARRIVE - 3e-4, 1e-4)).toBeGreaterThan(40);
    expect(v(ARRIVE + 3e-4, 1e-4)).toBe(0);
    const leg = { leg: 0, frac: 0 };
    stepLegSmooth(STEPS, HIT, leg);
    expect(leg.leg).toBe(2);
  });

  it('the beats stay still: the look from the stop to the lift, the blade from the stop to the shake', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    cameraAt(draw, 0.62, a);
    for (let t = 0.62; t <= LIFT; t += 0.01) expect(cameraAt(draw, t, b).distanceTo(a)).toBeLessThan(1e-9);
    // The thumb's stillness: the look from 0.34 to 0.38.
    cameraAt(draw, THUMB, a);
    for (let t = THUMB; t <= DASH; t += 0.005) expect(cameraAt(draw, t, b).distanceTo(a)).toBeLessThan(1e-9);
  });

  it('the look turns right, down the dash line, as the dash starts (he is on the left as the player closes), and back to him by 1.40', () => {
    const c = new THREE.Vector3();
    expect(-DASH_YAW).toBeGreaterThan(0.6 * DASH_ANGLE);
    expect(cameraAt(draw, DASH, c).x).toBe(0);
    expect(cameraAt(draw, TURNED_TO_LINE, c).x).toBeCloseTo(DASH_YAW, 9);
    expect(cameraAt(draw, HIT, c).x).toBeCloseTo(DASH_YAW, 9);
    expect(cameraAt(draw, 1.4, c).x).toBe(0);
  });
});

describe('the quiet draw: his breath while locked', () => {
  it('locked from the cut, never a frozen picture: a breath at least every 0.20 s until 0.10 s before the kill', () => {
    const keys = draw.victim.filter(k => k.t >= HIT);
    expect(keys[0]).toBe(BREATH[0]);
    for (let i = 1; i < keys.length; i++) expect(keys[i]!.t - keys[i - 1]!.t).toBeLessThanOrEqual(0.2 + 1e-9);
    expect(KILL - keys[keys.length - 1]!.t).toBeLessThanOrEqual(0.2);
    // He does not walk, turn or fall: the root keys never change after the flinch.
    for (const k of keys) expect([k.pull, k.yaw]).toEqual([-0.05, FACE]);
  });
});

// ---------------------------------------------------------------------------------------------
// The whole scene once, on the real EnemyManager, Outpost and damage model
// ---------------------------------------------------------------------------------------------


function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(),
    update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn() } as unknown as CharacterInstance;
}

function game(energy: boolean) {
  const slices: { point: THREE.Vector3; normal: THREE.Vector3; d: DamageInfo }[] = [];
  const gore = { wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), blowOut: vi.fn(),
    slice: vi.fn((_c: unknown, point: THREE.Vector3, normal: THREE.Vector3, d: DamageInfo) => { slices.push({ point: point.clone(), normal: normal.clone(), d }); }),
    vaporize: vi.fn(), owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true), flickLine: vi.fn() };
  const physics = {
    raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false, sweepCapsule: () => null, radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
  };
  const log: { what: string; t: number }[] = [];
  let started = -1;
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  const record = (name: string) => new Proxy({}, { get: (_t, call) => (...a: unknown[]) => { log.push({ what: `${name}.${String(call)}(${a.filter(x => typeof x !== 'object').join(',')})`, t: ctx.time.playerElapsed - started }); } });
  (ctx as { fx: unknown }).fx = record('fx');
  (ctx as { camera: unknown }).camera = record('camera');
  const player = {
    position: new THREE.Vector3(0, 0, 6), eye: new THREE.Vector3(0, 1.62, 6), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200, alive: true, state: 'ground', parked: false, grace: 0,
    grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false, interceptor: null as unknown,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { player.position.copy(at); },
    heal(n: number) { player.health = Math.min(player.maxHealth, player.health + n); },
    addArmor(n: number) { player.armor = Math.min(player.armorCap, player.armor + n); },
    takeDamage(d: { amount: number }) {
      if (player.parked || player.grace > 0) return;
      player.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  (ctx as { player: unknown }).player = player;
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const props: string[] = [];
  const sheath: boolean[] = [];
  const katana: string[] = [];
  let shown = false;
  // A hand layer with the katana: enough of E2's for the core and the kit to drive (execution.ts is tested on its own).
  const socketStub = new THREE.Object3D();
  const model = { root: new THREE.Group(), sockets: { tip: socketStub, mono: socketStub, guard: socketStub, gripR: socketStub, gripLturn: socketStub }, parts: {} };
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0), root: new THREE.Group(),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, hand: string, show: boolean, socket?: string) => {
      if (id === 'katana' && show !== shown) props.push(`${id}:${hand}:${show}:${socket ?? ''}`);
      if (id === 'sheath') sheath.push(show);
      if (id === 'katana') shown = show;
    },
    placeProp: vi.fn(), gripTarget: vi.fn(), setHand: vi.fn(), solve: vi.fn(),
    propShown: (id: string) => id === 'katana' && shown,
    prop: (id: string) => (id === 'katana' ? model : id === 'sheath' ? { root: new THREE.Group(), sockets: {}, parts: {} } : undefined),
    setKatana: (o: { energy: boolean }) => katana.push(`energy:${o.energy}`),
    clipBlade: (m: number | null) => { if (m !== null) katana.push('clip'); },
    trail: (on: boolean) => katana.push(`trail:${on}`),
    bladeBlood: (a: number) => katana.push(`blood:${a}`),
    beam: (a: number) => katana.push(`beam:${a}`),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as { weapons: unknown }).weapons = { current: 'sword', fitted: new Set(energy ? ['swordEnergy'] : []), setHolstered: vi.fn(), meleeHold: null as unknown };
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  // The game offers the katana's scenes only with registry KATANA_EXECUTIONS on; this test plays its own scene either way.
  x.scenes = SCENES;
  const w = (manager as unknown as { w: { now: number } }).w;
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const man = (surrendered: boolean) => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    if (surrendered) {
      s.squad.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
    } else {
      s.injuries.condition = 'mortal';
      s.injuries.mortalUntil = Infinity;
    }
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'katanaDraw');
  };
  return { ctx, o, x, player, hands, props, sheath, katana, log, slices, gore, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}


describe('the quiet draw on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const energy of [false, true]) {
    it(`${energy ? 'the energy blade' : 'steel'}: one slice kill at 1.52 on the slant, every sound at its moment, 2.90 m carried, free at 2.05 (K1, K16, K21)`, () => {
      const g = game(energy);
      const s = g.man(false);
      g.run(0.3);
      const kills: { t: number; k: KillEvent; yaw: number }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k, yaw: k.enemy.yaw }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('katanaDraw');
      const feet: { t: number; p: THREE.Vector3 }[] = [];
      let side: { cross: number; heading: number; lateral: number } | null = null;
      const run = () => (g.x as unknown as { run: { e: { position: THREE.Vector3 } } | null }).run;
      for (let i = 0; i < Math.round((LENGTH + 0.5) * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        const before = g.player.position.clone();
        g.frame();
        feet.push({ t: g.now(), p: g.player.position.clone() });
        if (!side && g.now() >= HIT - 1e-6 && run()) {
          // At the cut: where he is from the player, against the way the player faces and the way the player is moving.
          const him = run()!.e.position.clone().sub(g.player.position).setY(0);
          const f = g.player.forward.clone().setY(0).normalize();
          const move = g.player.position.clone().sub(before).setY(0).normalize();
          side = { cross: f.z * him.x - f.x * him.z, heading: move.z * him.x - move.x * him.z, lateral: him.dot(new THREE.Vector3(-f.z, 0, f.x)) };
        }
        expect(g.ctx.time.scale).toBe(scale);
      }
      // He is on the player's LEFT at the cut (the owner's side): left of the way the player faces and of the way the
      // player is running, half a metre and more.
      expect(side, 'no frame at the cut').not.toBeNull();
      expect(side!.cross).toBeGreaterThan(0);
      expect(side!.heading).toBeGreaterThan(0);
      expect(side!.lateral).toBeLessThan(-0.3);
      expect(hurt).toBe(0);
      expect(kills).toHaveLength(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_katanaDraw');
      expect(g.slices).toHaveLength(1);
      const want = bodyDir(kills[0]!.yaw, SLICE.normal, new THREE.Vector3()).normalize();
      expect(deg(g.slices[0]!.normal.angleTo(want))).toBeLessThan(0.5);
      expect(g.slices[0]!.d.sliceOpts).toEqual({ part: 0.7, slide: 1.8 });
      expect(g.slices[0]!.d.vaporize === true).toBe(energy);
      // The dash: 2.90 m from 0.38 to 0.50.
      const at = (t: number) => feet.reduce((b, f) => (Math.abs(f.t - t) < Math.abs(b.t - t) ? f : b)).p;
      const moved = at(ARRIVE + 0.02).clone().sub(at(DASH - 0.01));
      moved.y = 0;
      expect(Math.abs(moved.length() - 2.9)).toBeLessThan(0.05);
      // Each sound within a frame of its time.
      const when = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      const near = (what: string, t: number): void => {
        expect(when(what), what).toBeGreaterThanOrEqual(t - 1e-6);
        expect(when(what), what).toBeLessThan(t + 1 / 60 + 1e-6);
      };
      near('gear_rustle', 0.22);
      near('katana_swing_light', +(HIT - SWING_LEAD - SWING_PEAK.katana_swing_light).toFixed(3));
      near(BRIGHT.id, +(HIT - SWING_LEAD - BRIGHT.peak).toFixed(3));
      near('blade_dash', DASH);
      near('camera.fovPunch', DASH);
      near('fx.dashStreaks', DASH);
      near('fx.slash', FLASH);
      near('camera.addTrauma(0.12)', HIT);
      if (energy) {
        near('katana_energy_swing', +(HIT - SWING_LEAD - SWING_PEAK.katana_swing_light).toFixed(3));
        near('katana_energy_off', HOME);
        near('lance_plasma', SHING);
        expect(g.log.some(l => ['katana_thumb', 'katana_sheath', 'katana_click', 'flesh_slice', CHOP_SOUND, 'blood_spray_jet', 'blood_drip', 'katana_exec_blood_shake', SPLIT_SOUND].includes(l.what))).toBe(false);
        expect(g.katana).toContain('beam:0');
      } else {
        near('katana_thumb', THUMB);
        near('katana_shing', SHING);
        near('flesh_slice', FLASH);
        near(CHOP_SOUND, HIT);
        near('blood_drip', 0.75);
        near('katana_exec_blood_shake', SHAKE_AT + SHAKE.whoosh);
        near('katana_sheath', POINT_IN);
        near('katana_click', HOME);
        near(SPLIT_SOUND, KILL);
        near('blood_spray_jet', PART);
        // He does not bleed at the cut: no blood effect before the kill but the blade's own drip and flick.
        expect(g.log.some(l => l.what.startsWith('fx.bloodHit') && l.t < 0.7)).toBe(false);
      }
      expect(g.gore.flickLine).toHaveBeenCalledTimes(1);
      // The katana: shown at 0.18 by its grip and put away under the screen, sheathed, at 1.86.
      expect(g.props).toEqual(['katana:R:true:gripR', 'katana:R:false:']);
      expect(LOWERED).toBe(1.86);
      // The sheath: shown at 0.18 and put away with the sword; never with the energy blade, which has none (core, fireCues).
      expect(g.sheath).toEqual(energy ? [false, false] : [true, false]);
      expect(ends).toHaveLength(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(g.player.parked).toBe(false);
    });
  }
});

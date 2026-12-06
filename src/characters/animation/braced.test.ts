/**
 * The braced posture (postures.ts `braced`, and the `fours`, `breath`, `quake` and `turn` numbers any scripted shape can
 * carry), run on the real HumanoidAnimator: a man shoved down onto his hands and knees holds himself up on palms planted
 * flat on the floor that do not slide, with his shoulders over them, his back bent forward and his neck level, and he is
 * never still: the breath lifts his back, the shake runs through every part of his trunk, and his arms flex under it.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../archetypes';
import { HumanoidBone as H } from '../rig';
import { HumanoidAnimator, palmPoint } from './HumanoidAnimator';
import { postureShape, type PostureShape } from './postures';

const DT = 1 / 60;
/** Motionless: under 2 mm in a 1/60 s frame (0.12 m/s), whatever the frame rate. */
export const STILL_SPEED = 0.12;
const TRUNK = [H.hips, H.chest, H.head] as const;

function makeMan(id: string, yaw = 0, floorY = 0) {
  const arch = archetypeById(id as never);
  const rig = rigFor(arch);
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  scene.add(root);
  root.position.set(0.3, floorY, -0.2);
  root.rotation.y = yaw;
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  const anim = new HumanoidAnimator(bones, rig, arch, root, new Set(), () => false);
  root.updateMatrixWorld(true);
  return { rig, root, bones, anim, height: rig.height };
}

const at = (b: THREE.Object3D, out = new THREE.Vector3()) => {
  b.updateWorldMatrix(true, false);
  return out.setFromMatrixPosition(b.matrixWorld);
};

interface Braced {
  /** Worst cm from palm to floor, and worst cm a palm slid, over the held window. */
  gapCm: number;
  slideCm: number;
  /** Worst horizontal cm from a shoulder to its palm. */
  overCm: number;
  /** Elbow bend range, degrees (0 straight): least, most. */
  elbowMin: number;
  elbowMax: number;
  /** Degrees the neck's axis is off level, worst. */
  neckDeg: number;
  /** Degrees the back (hips to the base of the neck) is bent forward from upright, least. */
  backDeg: number;
  /** Lowest knee joint and hips, metres over the floor. */
  kneeY: number;
  hipY: number;
  /** cm the chest rose and fell. */
  heaveCm: number;
  /** Longest seconds any trunk bone stood still. */
  stillS: number;
}

/** Kneeling, then the braced shape at `from` s, held to `to` s; measured over the last `held` s. */
export function braceFor(
  id: string, shape: Readonly<PostureShape>,
  opts: { yaw?: number; floorY?: number; to?: number; held?: number; aimYaw?: number; aimPitch?: number; ground?: (x: number, y: number, z: number) => number } = {},
): Braced {
  const m = makeMan(id, opts.yaw ?? 0, opts.floorY ?? 0);
  if (opts.ground) m.anim.groundAt = opts.ground;
  const floor = opts.floorY ?? 0;
  const end = opts.to ?? 2.4;
  const from = end - (opts.held ?? 1.4);
  m.anim.scriptPosture(postureShape('kneel'), 14);
  // A soldier aims at the player all the while (the game's brain sets it every frame): side-on, that is far to his side.
  if (opts.aimYaw || opts.aimPitch) m.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 0, aimYaw: opts.aimYaw ?? 0, aimPitch: opts.aimPitch ?? 0 } as never);
  const r: Braced = { gapCm: 0, slideCm: 0, overCm: 0, elbowMin: 180, elbowMax: 0, neckDeg: 0, backDeg: 180, kneeY: 9, hipY: 9, heaveCm: 0, stillS: 0 };
  const palm0 = [new THREE.Vector3(), new THREE.Vector3()];
  const p = new THREE.Vector3(), q = new THREE.Vector3(), e = new THREE.Vector3(), w = new THREE.Vector3();
  const last = TRUNK.map(() => new THREE.Vector3());
  const run = TRUNK.map(() => 0);
  let chestLo = Infinity, chestHi = -Infinity;
  for (let t = 0, i = 0; t <= end; t += DT, i++) {
    if (i === 30) m.anim.scriptPosture(shape, 12);
    m.anim.update(DT, 0);
    m.root.updateMatrixWorld(true);
    TRUNK.forEach((b, k) => {
      at(m.bones[b]!, p);
      if (t >= 0.6) {
        run[k] = p.distanceTo(last[k]!) < STILL_SPEED * DT ? run[k]! + DT : 0;
        r.stillS = Math.max(r.stillS, run[k]!);
      }
      last[k]!.copy(p);
    });
    if (t < from) continue;
    const first = palm0[0]!.lengthSq() === 0;
    for (const [k, side] of [[0, 1], [1, -1]] as const) {
      const hand = m.bones[side > 0 ? H.handL : H.handR]!;
      palmPoint(hand, side, m.height, p);
      r.gapCm = Math.max(r.gapCm, Math.abs(p.y - floor) * 100);
      if (first) palm0[k]!.copy(p);
      else r.slideCm = Math.max(r.slideCm, Math.hypot(p.x - palm0[k]!.x, p.z - palm0[k]!.z) * 100);
      at(m.bones[side > 0 ? H.upperArmL : H.upperArmR]!, q);
      r.overCm = Math.max(r.overCm, Math.hypot(q.x - p.x, q.z - p.z) * 100);
      at(m.bones[side > 0 ? H.foreArmL : H.foreArmR]!, e);
      at(hand, w);
      const bend = 180 - THREE.MathUtils.radToDeg(q.sub(e).angleTo(w.sub(e)));
      r.elbowMin = Math.min(r.elbowMin, bend);
      r.elbowMax = Math.max(r.elbowMax, bend);
    }
    at(m.bones[H.neck]!, p);
    at(m.bones[H.head]!, q);
    r.neckDeg = Math.max(r.neckDeg, Math.abs(THREE.MathUtils.radToDeg(Math.asin((q.y - p.y) / q.distanceTo(p)))));
    at(m.bones[H.hips]!, q);
    r.backDeg = Math.min(r.backDeg, THREE.MathUtils.radToDeg(Math.acos((p.y - q.y) / p.distanceTo(q))));
    r.hipY = Math.min(r.hipY, q.y - floor);
    for (const s of [H.shinL, H.shinR]) r.kneeY = Math.min(r.kneeY, at(m.bones[s]!, p).y - floor);
    const cy = at(m.bones[H.chest]!, p).y;
    chestLo = Math.min(chestLo, cy);
    chestHi = Math.max(chestHi, cy);
  }
  r.heaveCm = (chestHi - chestLo) * 100;
  return r;
}

const fmt = (id: string, r: Braced) =>
  `[braced ${id}] gap ${r.gapCm.toFixed(2)}cm slide ${r.slideCm.toFixed(2)}cm over ${r.overCm.toFixed(1)}cm elbow ${r.elbowMin.toFixed(0)}-${r.elbowMax.toFixed(0)}deg ` +
  `neck ${r.neckDeg.toFixed(1)}deg back ${r.backDeg.toFixed(0)}deg knee ${r.kneeY.toFixed(3)}m hips ${r.hipY.toFixed(2)}m heave ${r.heaveCm.toFixed(1)}cm still ${r.stillS.toFixed(3)}s`;

describe('the braced posture: on his hands and knees, holding himself up', () => {
  const BODIES = ['trooper', 'warden', 'sniper', 'gunner', 'brute', 'stalker', 'civilian'];
  for (const id of BODIES) {
    it(`${id}: palms flat on the floor and pinned, arms bearing his weight, back bent, neck level, never still`, () => {
      const r = braceFor(id, postureShape('braced'));
      console.log(fmt(id, r));
      // Palms on the floor (3 cm) and not sliding (1 cm).
      expect(r.gapCm).toBeLessThan(3);
      expect(r.slideCm).toBeLessThan(1);
      // Shoulders over the hands (a hand's length), arms straight or a little bent, and flexing as he shakes and breathes.
      expect(r.overCm).toBeLessThan(18);
      expect(r.elbowMax).toBeLessThan(60);
      expect(r.elbowMax - r.elbowMin).toBeGreaterThan(2);
      // The back bent well forward with the shove; the neck carried level.
      expect(r.backDeg).toBeGreaterThan(55);
      expect(r.neckDeg).toBeLessThan(8);
      // Knees on the floor; nothing of his trunk on it.
      expect(r.kneeY).toBeLessThan(0.14);
      expect(r.kneeY).toBeGreaterThan(0);
      expect(r.hipY).toBeGreaterThan(0.3);
      // Breathing to be seen, and no trunk bone still for 0.15 s.
      expect(r.heaveCm).toBeGreaterThan(1);
      expect(r.stillS).toBeLessThan(0.15);
    });
  }

  it('turned in the world and on a raised floor, the palms land on his own floor', () => {
    const r = braceFor('trooper', postureShape('braced'), { yaw: -Math.PI / 2, floorY: 0.3 });
    console.log(fmt('trooper yaw -90 floor 0.3', r));
    expect(r.gapCm).toBeLessThan(3);
    expect(r.slideCm).toBeLessThan(1);
  });

  it('aiming hard to his side (at the player beside him), his trunk does not twist off his planted palms', () => {
    const r = braceFor('trooper', postureShape('braced'), { aimYaw: 1.4, aimPitch: 0.5 });
    console.log(fmt('trooper aiming 80deg aside', r));
    expect(r.gapCm).toBeLessThan(3);
    expect(r.slideCm).toBeLessThan(1);
    expect(r.overCm).toBeLessThan(18);
    expect(r.neckDeg).toBeLessThan(8);
  });

  it('beside the edge of a step down, his hands find his own level, in toward his hips, and stay on it', () => {
    // He kneels (root at x 0.3, facing +Z) with a 0.3 m drop starting 15 cm out from his middle, inside his left shoulder.
    const edge = 0.3 + 0.15;
    const r = braceFor('trooper', postureShape('braced'), { ground: (x: number) => (x > edge ? -0.3 : 0) });
    console.log(fmt('trooper at a step edge', r));
    expect(r.gapCm).toBeLessThan(3);
    expect(r.slideCm).toBeLessThan(1);
  });

  it('plantAt reports the pinned palm on the floor in the world, and lets go when the posture ends', () => {
    const m = makeMan('trooper', 0.7);
    m.anim.scriptPosture(postureShape('braced'), 12);
    for (let t = 0; t < 1.2; t += DT) m.anim.update(DT, 0);
    m.root.updateMatrixWorld(true);
    const out = new THREE.Vector3();
    const palm = new THREE.Vector3();
    for (const side of [1, -1] as const) {
      expect(m.anim.plantAt(side, out)).toBe(true);
      expect(out.y).toBeCloseTo(0, 3);
      palmPoint(m.bones[side > 0 ? H.handL : H.handR]!, side, m.height, palm);
      expect(Math.hypot(palm.x - out.x, palm.z - out.z)).toBeLessThan(0.02);
    }
    expect(m.anim.fours).toBeGreaterThan(0.99);
    m.anim.setPosture('kneel');
    for (let t = 0; t < 1.2; t += DT) m.anim.update(DT, 0);
    expect(m.anim.fours).toBeLessThan(0.01);
    expect(m.anim.plantAt(1, out)).toBe(false);
  });

  it('every posture in the table but braced leaves the new numbers at nothing', () => {
    for (const name of ['stand', 'crouch', 'cover', 'kneel', 'cower', 'handsUp', 'downed', 'cuffed', 'burning'] as const) {
      const s = postureShape(name);
      expect([s.fours, s.breath, s.quake, s.turn]).toEqual([0, 0, 0, 0]);
    }
  });
});

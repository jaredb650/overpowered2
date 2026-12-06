import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HumanoidBone as H, humanoidRig, type GoreRegion, type RigDef } from '../characters/rig';
import { CUT_ROUTE, routeCut, routesCuts } from './cutRoute';

const rig = humanoidRig('trooper');

/** The rig's bones as a posed tree, bind pose unless `pose` turns some (rotations in the parent's frame). */
function body(r: RigDef = rig, pose: Partial<Record<number, THREE.Euler>> = {}): THREE.Bone[] {
  const bones = r.bones.map(def => {
    const b = new THREE.Bone();
    b.position.set(def.offset[0], def.offset[1], def.offset[2]);
    return b;
  });
  r.bones.forEach((def, i) => {
    if (def.parent >= 0) bones[def.parent]!.add(bones[i]!);
    const turn = pose[i];
    if (turn) bones[i]!.quaternion.setFromEuler(turn);
  });
  bones[0]!.updateMatrixWorld(true);
  return bones;
}

const at = (bones: THREE.Bone[], i: number) => new THREE.Vector3().setFromMatrixPosition(bones[i]!.matrixWorld);
const level = (y: number) => [new THREE.Vector3(0.05, y, 0.02), new THREE.Vector3(0, 1, 0)] as const;
const none = new Set<GoreRegion>();

describe('routeCut: where a katana kill goes', () => {
  const bones = body();
  const neck = at(bones, H.neck).y;

  it('reads the humanoid rig only', () => {
    expect(routesCuts(rig)).toBe(true);
    expect(routesCuts({ id: 'x', height: 1, bones: rig.bones.slice(0, 5) })).toBe(false);
  });

  it('a level cut through the neck takes the head off, and nothing else', () => {
    for (const dy of [0, 0.03, -0.03, CUT_ROUTE.neckAbove - 0.005, -CUT_ROUTE.neckBelow + 0.005]) {
      const [p, n] = level(neck + dy);
      const r = routeCut(rig, bones, p, n, none);
      expect(r, `dy ${dy}`).toEqual({ decap: true, amputations: [], slice: false });
    }
  });

  it('clipping the tops of the shoulders is still the neck', () => {
    // The shoulder joints are 4.5 cm under the neck's; 5.5 cm under it the plane crosses both upper arms just under them.
    const shoulder = at(bones, H.upperArmL).y;
    expect(neck - shoulder).toBeGreaterThan(0.03);
    const [p, n] = level(neck - 0.055);
    expect(routeCut(rig, bones, p, n, none)).toEqual({ decap: true, amputations: [], slice: false });
  });

  it('a tilted cut through the neck inside the band beheads; one through the jaw or the collarbones slices', () => {
    const n = new THREE.Vector3(0.25, 1, 0.15).normalize();
    expect(routeCut(rig, bones, new THREE.Vector3(0, neck + 0.05, 0.01), n, none).decap).toBe(true);
    const jaw = routeCut(rig, bones, new THREE.Vector3(0, neck + 0.12, 0.01), n, none);
    expect(jaw.decap).toBe(false);
    expect(jaw.slice).toBe(true);
    const chest = routeCut(rig, bones, new THREE.Vector3(0, neck - 0.12, 0.01), new THREE.Vector3(0, 1, 0), none);
    expect(chest.decap).toBe(false);
    expect(chest.slice).toBe(true);
  });

  it('a cut over a joint, inside the margin, takes the limb off there and leaves the body whole', () => {
    // Level, 2 cm over both knees: both shins off, no slice.
    const knee = at(bones, H.shinL).y;
    const [p, n] = level(knee + 0.02);
    expect(routeCut(rig, bones, p, n, none)).toEqual({ decap: false, amputations: ['shinL', 'shinR'], slice: false });
    // Upright, through the left forearm 3 cm from the elbow: the forearm off at the elbow.
    const elbow = at(bones, H.foreArmL);
    const r = routeCut(rig, bones, new THREE.Vector3(elbow.x + 0.01, 1, 0), new THREE.Vector3(1, 0, 0), none);
    expect(r).toEqual({ decap: false, amputations: ['forearmL'], slice: false });
    // Just over the wrist: the hand.
    const wrist = at(bones, H.handL);
    const w = routeCut(rig, bones, new THREE.Vector3(wrist.x - 0.005, 1, 0), new THREE.Vector3(1, 0, 0), none);
    expect(w).toEqual({ decap: false, amputations: ['handL'], slice: false });
  });

  it('a cut on a limb outside the margin is a slice, as before', () => {
    const knee = at(bones, H.shinL).y;
    const [p, n] = level(knee + CUT_ROUTE.joint + 0.04);
    expect(routeCut(rig, bones, p, n, none)).toEqual({ decap: false, amputations: [], slice: true });
  });

  it('through the elbows and across the stomach: both forearms off and the trunk sliced', () => {
    const elbow = at(bones, H.foreArmL).y;
    const [p, n] = level(elbow + 0.005);
    expect(routeCut(rig, bones, p, n, none)).toEqual({ decap: false, amputations: ['forearmL', 'forearmR'], slice: true });
  });

  it('a forearm across the belly: the cut through its elbow and the belly takes it off and slices the trunk', () => {
    // Left upper arm hanging, forearm bent 90 degrees forward and across the belly, the way a man holds a rifle low.
    const bent = body(rig, { [H.upperArmL]: new THREE.Euler(0, 0, -0.35), [H.foreArmL]: new THREE.Euler(-Math.PI / 2, 0, 0) });
    const elbow = at(bent, H.foreArmL);
    const hand = at(bent, H.handL);
    expect(Math.abs(hand.y - elbow.y)).toBeLessThan(0.05);
    // A diagonal swing coming down through the elbow and on through the stomach to the other hip.
    const p = elbow.clone();
    const n = new THREE.Vector3(1, 1.4, 0).normalize();
    const r = routeCut(rig, bent, p, n, none);
    expect(r.amputations).toContain('forearmL');
    expect(r.slice).toBe(true);
    expect(r.decap).toBe(false);
  });

  it('a cut straight across the chest, far from every joint, stays a slice', () => {
    const chest = at(bones, H.chest).y;
    const [p, n] = level(chest + 0.06);
    expect(routeCut(rig, bones, p, n, none)).toEqual({ decap: false, amputations: [], slice: true });
  });

  it('a plane that misses the body is still a slice (the slice moves it onto him)', () => {
    expect(routeCut(rig, bones, new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, 1, 0), none)).toEqual({ decap: false, amputations: [], slice: true });
  });

  it('parts already off are not cut again', () => {
    const [p, n] = level(neck);
    expect(routeCut(rig, bones, p, n, new Set<GoreRegion>(['head'])).decap).toBe(false);
    const knee = at(bones, H.shinL).y;
    const [kp, kn] = level(knee + 0.02);
    expect(routeCut(rig, bones, kp, kn, new Set<GoreRegion>(['legL'])).amputations).toEqual(['shinR']);
  });

  it('the margins scale with the body', () => {
    const big = humanoidRig('brute', { scale: 1.3 });
    const b = body(big);
    const knee = at(b, H.shinL).y;
    // 9 cm over the knee is outside the margin on a 1.85 m body, inside it on a 2.4 m one (10.4 cm).
    const [p, n] = level(knee + 0.09);
    expect(routeCut(big, b, p, n, none).amputations).toEqual(['shinL', 'shinR']);
  });
});

/**
 * The two-hand layer's per-hand arm options (execution.ts `ExecHandTarget.relief`, `.forearm`; arms.ts `Arm.solve`): a
 * hand hooked round something with its wrist bent (the face dent's clinch). Left out, both arms solve exactly as before.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Arm, FORE_LEN, UPPER_LEN } from './arms';
import { ExecHands, wristFrame } from './execution';
import { Kit } from './kit/kit';
import type { VmMaterials } from './kit/materials';
import { HANDS } from './poses';
import { SHOULDER_L, SHOULDER_R } from './rig';

/** rig.ts's elbow poles (not exported there). */
const POLE_R = new THREE.Vector3(0.75, -0.7, 0.1);
const POLE_L = new THREE.Vector3(-0.55, -0.85, 0.1);

let hands: ExecHands;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  const kit = new Kit({
    hard: material, soft: material, glass: material, decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials);
  hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, POLE_R, POLE_L);
});

afterAll(() => vi.unstubAllGlobals());

/** The left hand hooked behind a head half a metre ahead: its palm back at the player, its fingers across and up. */
function hook(): void {
  hands.own(true);
  const h = hands.L;
  wristFrame(new THREE.Vector3(-0.01, -0.04, -0.6), new THREE.Vector3(0, -0.07, 1).normalize(), new THREE.Vector3(0.74, 0.65, 0.17).normalize(), h.position, h.quaternion);
  h.pose.set(HANDS.open);
  h.shown = true;
}

const elbow = (): THREE.Vector3 => hands.arm('L').bones[1]!.position.clone();

describe('a hand hooked round something: the forearm laid by the scene', () => {
  it('left out, the arm is solved as it always was (full wrist relief, the elbow where the solve leaves it)', () => {
    hook();
    hands.solve(0);
    const plain = elbow();
    hands.L.relief = 1;
    hands.L.forearm = null;
    hands.solve(0);
    expect(elbow().distanceTo(plain)).toBeLessThan(1e-9);
    // A forearm of no length takes nothing.
    hands.L.forearm = new THREE.Vector3();
    hands.solve(0);
    expect(elbow().distanceTo(plain)).toBeLessThan(1e-9);
  });

  it('`relief` 0 is the plain two-bone solve: the elbow an upper arm from the shoulder and a forearm from the wrist', () => {
    hook();
    hands.solve(0);
    const relieved = elbow();
    hands.L.relief = 0;
    hands.solve(0);
    const plain = elbow();
    // The hand's fingers point across and up, well off the arm's own line: following them (the relief) moves the elbow.
    expect(plain.distanceTo(relieved)).toBeGreaterThan(0.05);
    expect(plain.distanceTo(hands.L.position)).toBeCloseTo(FORE_LEN, 6);
    // `endL` is the shoulder the solve used (slid toward a far hand): the plain elbow is on both bones' lengths from it
    // and from the wrist; the relieved one has left the upper arm's.
    expect(plain.distanceTo(hands.endL)).toBeCloseTo(UPPER_LEN, 6);
    expect(Math.abs(relieved.distanceTo(hands.endL) - UPPER_LEN)).toBeGreaterThan(0.01);
  });

  it('`forearm` puts the elbow a forearm\'s length back along that line from the wrist; its length is how much is taken', () => {
    hook();
    hands.L.relief = 0;
    hands.solve(0);
    const plain = elbow();
    const line = new THREE.Vector3(0.3, 0.62, -0.72).normalize();
    hands.L.forearm = line.clone();
    hands.solve(0);
    const laid = elbow();
    expect(laid.distanceTo(hands.L.position.clone().addScaledVector(line, -FORE_LEN))).toBeLessThan(1e-6);
    // Half taken: between the two, still a forearm's length from the wrist.
    hands.L.forearm = line.clone().multiplyScalar(0.5);
    hands.solve(0);
    const half = elbow();
    expect(half.distanceTo(hands.L.position)).toBeCloseTo(FORE_LEN, 6);
    expect(half.distanceTo(plain)).toBeGreaterThan(0.005);
    expect(half.distanceTo(laid)).toBeGreaterThan(0.005);
    expect(half.distanceTo(plain) + half.distanceTo(laid)).toBeLessThan(plain.distanceTo(laid) * 1.2);
  });

  it('both are cleared when the layer is taken or given back: the next scene starts with the arms as they always were', () => {
    hook();
    hands.L.relief = 0;
    hands.L.forearm = new THREE.Vector3(0, 1, 0);
    hands.R.relief = 0.3;
    hands.own(false);
    expect(hands.L.relief).toBeUndefined();
    expect(hands.L.forearm ?? null).toBeNull();
    expect(hands.R.relief).toBeUndefined();
    hands.L.relief = 0;
    hands.own(true);
    expect(hands.L.relief).toBeUndefined();
  });
});

/**
 * Asymmetric hand split (`ax`, `ay`, `az`) in `Postures.hand`: zero leaves the two wrist targets mirrored as before;
 * non-zero moves the left hand by `+(ax, ay, az)` and the right by `-(ax, ay, az)` in arm-length units.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Postures, postureShape } from './postures';

describe('Postures asymmetric hand split (ax, ay, az)', () => {
  it('leaves the two wrist targets mirror images when ax, ay, az are 0, and parts them by 2*ay arm lengths when ay is 0.1', () => {
    const chest = new THREE.Quaternion();
    const arm = 0.6;
    const shL = new THREE.Vector3(0.2, 1.4, 0);
    const shR = new THREE.Vector3(-0.2, 1.4, 0);

    const pSym = new Postures();
    pSym.script({ ...postureShape('stand'), hands: 1, x: 0.24, y: 0.25, z: 0.42 }, 1000);
    pSym.step(1);
    const tL0 = new THREE.Vector3(), tR0 = new THREE.Vector3();
    const poleL0 = new THREE.Vector3(), poleR0 = new THREE.Vector3();
    pSym.hand(1, arm, chest, shL, tL0, poleL0);
    pSym.hand(-1, arm, chest, shR, tR0, poleR0);
    expect(tL0.x).toBeCloseTo(-tR0.x, 6);
    expect(tL0.y).toBeCloseTo(tR0.y, 6);
    expect(tL0.z).toBeCloseTo(tR0.z, 6);

    const pSplit = new Postures();
    pSplit.script({ ...postureShape('stand'), hands: 1, x: 0.24, y: 0.25, z: 0.42, ay: 0.1 }, 1000);
    pSplit.step(1);
    const tL1 = new THREE.Vector3(), tR1 = new THREE.Vector3();
    const poleL1 = new THREE.Vector3(), poleR1 = new THREE.Vector3();
    pSplit.hand(1, arm, chest, shL, tL1, poleL1);
    pSplit.hand(-1, arm, chest, shR, tR1, poleR1);
    expect(tL1.y - tR1.y).toBeCloseTo(0.2 * arm, 6);
    expect(tL1.x).toBeCloseTo(-tR1.x, 6);
    expect(tL1.z).toBeCloseTo(tR1.z, 6);
  });
});

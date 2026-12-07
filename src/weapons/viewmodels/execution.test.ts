/**
 * The two-hand layer's pure parts (execution.ts): the wrist frame matches `Model.grasp`, and REACH, the furthest a hand may
 * be keyed from the eye in the lower half of the screen before the sleeve's cut upper end slides onto the screen (`Arm.solve`
 * slides the shoulder toward a far hand). Measured here over the whole lower half at the widest scene field of view.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { REACH, FOV_RANGE } from '../../enemies/outpost/executions/scene';
import { inView, palmOf, sleeveEnd, wristFrame } from './execution';
import { SHOULDER_L, SHOULDER_R } from './rig';

/** The furthest palm distance at which no sleeve end is seen, for any hand in the lower half of the screen. */
function measureReach(fovDeg: number, aspect: number): number {
  const tan = Math.tan((fovDeg * Math.PI) / 360);
  const end = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const at = new THREE.Vector3();
  let reach = Infinity;
  for (let nx = -0.95; nx <= 0.95; nx += 0.05) {
    for (let ny = -0.95; ny <= 0.0; ny += 0.05) {
      dir.set(nx * tan * aspect, ny * tan, -1).normalize();
      let ok = 0;
      for (let d = 0.2; d <= 1.2; d += 0.005) {
        at.copy(dir).multiplyScalar(d);
        const seen = inView(sleeveEnd(at, SHOULDER_R, end), tan, aspect) || inView(sleeveEnd(at, SHOULDER_L, end), tan, aspect);
        if (seen) break;
        ok = d;
      }
      reach = Math.min(reach, ok);
    }
  }
  return reach;
}

describe('the two-hand layer', () => {
  it('turns a palm contact into the wrist frame Model.grasp authors, and back', () => {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const contact = new THREE.Vector3(0.05, -0.1, -0.4);
    wristFrame(contact, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), p, q);
    // The fingers leave along -Z of the hand, the palm faces -Y.
    expect(new THREE.Vector3(0, 0, -1).applyQuaternion(q).y).toBeCloseTo(1, 6);
    expect(new THREE.Vector3(0, -1, 0).applyQuaternion(q).z).toBeCloseTo(-1, 6);
    expect(palmOf(p, q, new THREE.Vector3()).distanceTo(contact)).toBeLessThan(1e-9);
  });

  it(`REACH (${REACH} m) keeps both sleeves' cut ends off the screen for a hand anywhere in the lower half`, () => {
    const measured = Math.min(measureReach(FOV_RANGE[1], 16 / 10), measureReach(FOV_RANGE[1], 16 / 9));
    // The wrist sits 6.7 cm behind and above the palm: REACH is the measured palm distance less that.
    expect(REACH).toBeLessThanOrEqual(measured - 0.067 + 1e-9);
    // And it is not thrown away: within 5 cm of what was measured.
    expect(REACH).toBeGreaterThan(measured - 0.067 - 0.05);
  });
});

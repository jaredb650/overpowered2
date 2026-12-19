import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { StabPivot } from './stabPivot';

describe('a buried blade pivots with the player', () => {
  for (const side of [-1, 1]) {
    it(`keeps the cut planted while the grip follows a sidestep (${side})`, () => {
      const camera = new THREE.PerspectiveCamera();
      const pivot = new StabPivot();
      const gun = new THREE.Group();
      gun.rotation.set(0.2, 0.5, -0.3);
      gun.position.set(0.3, -0.2, -0.5);
      const cut = -0.34;
      const edge = () => new THREE.Vector3(0, 0, cut).applyQuaternion(gun.quaternion).add(gun.position);
      const planted = edge(), initial = gun.position.clone();
      pivot.begin(new THREE.Vector3(0, 0, -2), camera);
      camera.position.x = side * 0.18;
      camera.updateMatrixWorld();
      pivot.apply(gun, camera, cut, 1);
      expect(edge().distanceTo(planted)).toBeLessThan(1e-7);
      expect((gun.position.x - initial.x) * side).toBeGreaterThan(0.02);
    });
  }

  it('holds still at rest, limits a fast turn and releases with the sink', () => {
    const camera = new THREE.PerspectiveCamera();
    const pivot = new StabPivot();
    const at = new THREE.Vector3(0, 0, -2);
    pivot.begin(at, camera);
    const angle = (weight: number) => {
      const gun = new THREE.Group();
      pivot.apply(gun, camera, -0.25, weight);
      return gun.quaternion.angleTo(new THREE.Quaternion());
    };
    expect(angle(1)).toBe(0);
    camera.rotation.y = 0.7;
    camera.updateMatrixWorld();
    expect(angle(1)).toBeCloseTo(Math.PI / 20);
    expect(angle(0.5)).toBeCloseTo(angle(1) / 2);
    expect(angle(0)).toBe(0);
    pivot.begin(at, camera);
    expect(angle(1)).toBe(0);
  });
});

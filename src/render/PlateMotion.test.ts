import { BoxGeometry, Group, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PlateMotion } from './PlateMotion';

const corner = new Vector3(0.17, 0.08, 0.015);
const normal = new Vector3(0, 0, 1);

function fixture() {
  const parent = new Group();
  const mesh = new Mesh(new BoxGeometry(0.4, 0.35, 0.03));
  mesh.geometry.computeBoundingBox();
  parent.add(mesh);
  parent.rotation.y = 0.6;
  mesh.position.set(0.03, 0.23, 0.19);
  mesh.rotation.set(0.15, -0.08, 0.12);
  mesh.userData.plateHits = 1;
  parent.updateMatrixWorld(true);
  const motion = new PlateMotion();
  motion.kick(mesh, corner, normal, 0.78, false, 1);
  return { parent, mesh, motion };
}

describe('attached armor during the render pass', () => {
  it('moves the struck edge more than the far one, rebounds and always restores the exact hit transform', () => {
    const { parent, mesh, motion } = fixture();
    const rest = mesh.matrixWorld.clone(), local = mesh.matrix.clone();
    const v = (p: Vector3) => p.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(rest.clone().invert()).sub(p);
    const turn = mesh.quaternion.clone(), position = mesh.position.clone();
    for (const t of [1, 1, 1.058, 1.29]) {
      motion.begin(t);
      parent.updateMatrixWorld(true);
      if (t === 1) {
        expect(v(corner).z).toBeLessThan(-0.012);
        expect(v(corner).z).toBeLessThan(v(corner.clone().negate()).z);
      } else if (t < 1.1) expect(v(corner).z).toBeGreaterThan(0.002);
      else expect(motion.active).toBe(false);
      motion.end();
      expect(mesh.matrixAutoUpdate).toBe(true);
      expect(mesh.quaternion.equals(turn)).toBe(true);
      expect(mesh.position.equals(position)).toBe(true);
      expect(mesh.matrix.equals(local)).toBe(true);
      expect(mesh.matrixWorld.equals(rest)).toBe(true);
    }
  });

  it('drops a hidden, detached or recycled plate immediately', () => {
    for (const reason of ['debris', 'reset', 'hidden', 'clear']) {
      const { motion, mesh } = fixture();
      if (reason === 'debris') new Group().add(mesh);
      if (reason === 'reset') mesh.userData.plateHits = 0;
      if (reason === 'hidden') mesh.visible = false;
      if (reason === 'clear') motion.clear();
      motion.begin(1.02);
      expect(motion.active).toBe(false);
      expect(mesh.matrixAutoUpdate).toBe(true);
    }
  });

  it('cannot accumulate an unbounded offset from repeated hits and can reset inside a draw', () => {
    const { motion, mesh } = fixture();
    const rest = mesh.matrix.clone();
    for (let i = 0; i < 30; i++) {
      mesh.userData.plateHits++;
      motion.kick(mesh, corner, normal, 1, false, 1.01);
    }
    motion.begin(1.02);
    expect(new Vector3().setFromMatrixPosition(mesh.matrix).distanceTo(mesh.position)).toBeLessThan(0.02);
    motion.clear();
    motion.end();
    expect(mesh.matrix.equals(rest)).toBe(true);
    expect(mesh.matrixAutoUpdate).toBe(true);
  });
});

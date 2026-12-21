import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { ArmorDamage } from './armorDamage';
import { ownPanel } from '../vehicles/drive/panels';

const ctx = {} as Ctx;
const V = THREE.Vector3;

it('creases only the struck machine and carries separate entry and exit tears through a turn and a reset', () => {
  const armor = new ArmorDamage(ctx);
  const root = new THREE.Group(), shell = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 3), new THREE.MeshStandardMaterial());
  const spare = shell.clone();
  root.add(shell);
  root.position.set(8, 3, 4);
  root.rotation.y = Math.PI / 2;
  root.visible = false; // Inside the pilot seat.
  armor.hit(root, new V(9.5, 3, 4), 1, new V(-1, 0, 0), true);
  expect(shell.geometry).not.toBe(spare.geometry);
  const entry = shell.getObjectByName('stake.entry')!, exit = shell.getObjectByName('stake.exit')!;
  expect(entry.getWorldPosition(new V()).x).toBeCloseTo(9.5);
  expect(exit.getWorldPosition(new V()).x).toBeCloseTo(6.5);
  root.rotation.y = 0;
  expect(entry.getWorldPosition(new V()).z).toBeCloseTo(5.5);
  expect(exit.getWorldPosition(new V()).z).toBeCloseTo(2.5);
  armor.clear();
  expect(shell.geometry).toBe(spare.geometry);
  expect(shell.children).toHaveLength(0);
});

it('limits ordinary dents to 18 cm and never creates a puncture for gunfire', () => {
  const armor = new ArmorDamage(ctx);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 2), new THREE.MeshStandardMaterial());
  for (let i = 0; i < 12; i++) armor.hit(panel, new V(0, 0, 1), 0.65, new V(0, 0, -1));
  const { rest } = ownPanel(ctx, panel);
  const pos = panel.geometry.attributes.position;
  let max = 0;
  for (let i = 0; i < pos.count; i++) {
    const p = new V().fromBufferAttribute(pos, i);
    max = Math.max(max, p.distanceTo(new V().fromArray(rest, i * 3)));
    if (rest[3 * i + 2] < 0) expect(p.z).toEqual(rest[3 * i + 2]);
  }
  expect(max).toBeCloseTo(0.18, 4);
  expect(panel.children).toHaveLength(0);
  armor.clear();
});

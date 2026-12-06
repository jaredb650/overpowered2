import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HumanoidBone as H } from '../characters/rig';
import { edgeOf, isKatanaThrust, STAB_HOLE, StabBook, stabHoles } from './stabHole';

describe('the katana stab hole', () => {
  it('is the katana thrust in a trunk only', () => {
    expect(isKatanaThrust({ type: 'slash', source: 'sword_stab' })).toBe(true);
    expect(isKatanaThrust({ type: 'slash', source: 'sword_flurry' })).toBe(true);
    // A slash, the energy blade and another weapon's thrust are not.
    expect(isKatanaThrust({ type: 'slash', source: 'sword' })).toBe(false);
    expect(isKatanaThrust({ type: 'slash', source: 'sword_stab', vaporize: true })).toBe(false);
    expect(isKatanaThrust({ type: 'melee', source: 'sword_stab' })).toBe(false);
    for (const bone of [H.hips, H.spine, H.chest]) expect(stabHoles({ type: 'slash', source: 'sword_stab', bone })).toBe(true);
    for (const bone of [H.neck, H.head, H.upperArmL, H.thighR, undefined]) expect(stabHoles({ type: 'slash', source: 'sword_stab', bone })).toBe(false);
  });

  it('is a slot along the blade: 2 to 3 cm wide, 5 to 6 cm tall, the tunnel as big as the slot', () => {
    const { half, radius } = STAB_HOLE.slot;
    expect(2 * radius).toBeGreaterThanOrEqual(0.02);
    expect(2 * radius).toBeLessThanOrEqual(0.03);
    expect(2 * half).toBeGreaterThanOrEqual(0.05);
    expect(2 * half).toBeLessThanOrEqual(0.06);
    // The two bores overlap into one tunnel the slot's size, inside it.
    expect(STAB_HOLE.offset).toBeLessThan(STAB_HOLE.radius * 1.2);
    expect(STAB_HOLE.offset + STAB_HOLE.radius).toBeLessThanOrEqual(half + 0.001);
    expect(STAB_HOLE.radius).toBeLessThanOrEqual(radius + 0.001);
    expect(STAB_HOLE.exit.radius).toBeGreaterThanOrEqual(radius);
  });

  it('runs its edge up the body, square to the blade, whichever way the stab goes', () => {
    const out = new THREE.Vector3();
    for (const dir of [new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, -0.3, 0.2).normalize(), new THREE.Vector3(0, -1, 0)]) {
      edgeOf(dir, out);
      expect(out.length()).toBeCloseTo(1, 6);
      expect(Math.abs(out.dot(dir))).toBeLessThan(1e-6);
    }
    expect(edgeOf(new THREE.Vector3(0, 0, -1), out).y).toBeCloseTo(1, 6);
  });

  it('a flurry into one spot is one hole; a body keeps two at most', () => {
    const book = new StabBook();
    book.reset(1);
    expect(book.near(H.chest, 0, 0.1, 0.15, 1)).toBe(-1);
    expect(book.add(H.chest, 0, 0.1, 0.15)).toBe(true);
    expect(book.near(H.chest, 0.02, 0.12, 0.15, 1)).toBe(0);
    expect(book.near(H.spine, 0.02, 0.12, 0.15, 1)).toBe(-1);
    expect(book.near(H.chest, 0.1, 0.1, 0.15, 1)).toBe(-1);
    expect(book.add(H.chest, 0.1, 0.1, 0.15)).toBe(true);
    expect(book.add(H.chest, -0.1, 0.1, 0.15)).toBe(false);
    // A body given back to the pool starts again.
    book.reset(2);
    expect(book.count).toBe(0);
  });
});

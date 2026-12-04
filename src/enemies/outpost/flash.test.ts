/**
 * The flashbang's rules (suppression.ts): distance, which way the eyes look, a wall, and Glare Shutters (owner, 2026-12-04:
 * "looking away should reduce the effects of the flash").
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BACK_TURNED, BLIND_MIN_SECONDS, BLIND_RANGE, BLIND_SECONDS, DAZE_SECONDS, flashSeconds, flashStrength, soldierDaze } from './suppression';
import { GLARE_SHUTTERS } from '../../progression/hardware';

describe('flashStrength', () => {
  it('is full dead ahead and close, and nothing at range', () => {
    expect(flashStrength(1, 1)).toBe(1);
    expect(flashStrength(2, 1)).toBe(1);
    expect(flashStrength(BLIND_RANGE, 1)).toBe(0);
    expect(flashStrength(40, 1)).toBe(0);
  });

  it('falls off with distance: most of it at 5 m, a fifth at 10 m, barely anything at 12 m', () => {
    expect(flashStrength(5, 1)).toBeGreaterThan(0.75);
    expect(flashStrength(10, 1)).toBeLessThan(0.2);
    expect(flashStrength(12, 1)).toBeLessThan(0.03);
    let last = 2;
    for (let d = 0; d < BLIND_RANGE; d += 0.5) {
      const s = flashStrength(d, 1);
      expect(s).toBeLessThanOrEqual(last);
      last = s;
    }
  });

  it('looking away strongly reduces it: a third side on, a tenth with the back turned', () => {
    expect(flashStrength(2, 0)).toBeCloseTo(BACK_TURNED + (1 - BACK_TURNED) * 0.25, 5);
    expect(flashStrength(2, -1)).toBeCloseTo(BACK_TURNED, 5);
    expect(BACK_TURNED).toBeLessThanOrEqual(0.1);
  });

  it('with the back turned it is a brief white-out at most: under a second', () => {
    expect(flashSeconds(flashStrength(1, -1))).toBeLessThan(1);
    expect(flashSeconds(1)).toBe(BLIND_SECONDS);
    expect(flashSeconds(0)).toBe(BLIND_MIN_SECONDS);
  });

  it('Glare Shutters cut a bang dead ahead at 3 m from 5.3 s of white to about 1.2 s', () => {
    const bare = flashStrength(3, 1);
    const worn = bare * GLARE_SHUTTERS.strength;
    expect(flashSeconds(bare)).toBeGreaterThan(5);
    expect(flashSeconds(worn) * GLARE_SHUTTERS.seconds).toBeLessThan(1.4);
    expect(worn).toBeLessThan(0.45);
  });
});

describe('soldierDaze: a flash thrown back at his squad does to them what theirs does to the player', () => {
  const open = (): boolean => true;
  const walled = (): boolean => false;
  const man = (x: number, z: number, yaw: number) => ({ e: { position: new THREE.Vector3(x, 0, z), yaw } });
  // A soldier faces +z at yaw 0 (enemies/attacks.ts).
  const bang = new THREE.Vector3(0, 1.6, 3);

  it('dazes a man facing it for up to DAZE_SECONDS', () => {
    const s = soldierDaze(man(0, 0, 0), bang, open);
    expect(s).toBeGreaterThan(DAZE_SECONDS * 0.9);
    expect(s).toBeLessThanOrEqual(DAZE_SECONDS);
  });

  it('a man with his back to it is not dazed, nor one behind a wall, nor one out of range', () => {
    expect(soldierDaze(man(0, 0, Math.PI), bang, open)).toBe(0);
    expect(soldierDaze(man(0, 0, 0), bang, walled)).toBe(0);
    expect(soldierDaze(man(0, -20, 0), bang, open)).toBe(0);
  });
});

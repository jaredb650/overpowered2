/**
 * The flashbang's rules (suppression.ts): distance, which way the eyes look, a wall, and Glare Shutters (owner, 2026-12-04:
 * "looking away should reduce the effects of the flash").
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AiWorld } from '../aiWorld';
import { BACK_TURNED, BLIND_MIN_SECONDS, BLIND_RANGE, BLIND_SECONDS, FLASH_FLOOR, Suppression, flashSeconds, flashStrength, soldierDaze } from './suppression';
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

describe('soldierDaze: the same rules as the player\'s eyes (a flash thrown back at his squad does to them what theirs does to him)', () => {
  const open = (): boolean => true;
  const walled = (): boolean => false;
  const man = (x: number, z: number, yaw: number) => ({ e: { position: new THREE.Vector3(x, 0, z), yaw } });
  // A soldier faces +z at yaw 0 (enemies/attacks.ts); his eyes are 1.6 m up.
  const bang = new THREE.Vector3(0, 1.6, 3);

  it('a man facing it is dazed for the player\'s seconds at the player\'s strength', () => {
    expect(soldierDaze(man(0, 0, 0), bang, open)).toBeCloseTo(flashSeconds(flashStrength(3, 1)), 5);
    expect(soldierDaze(man(0, 0, 0), bang, open)).toBeGreaterThan(5);
  });

  it('a man with his back to a bang close by gets a short daze, as the player gets a brief haze', () => {
    const daze = soldierDaze(man(0, 0, Math.PI), bang, open);
    expect(daze).toBeGreaterThan(0);
    expect(daze).toBeLessThan(1);
    expect(daze).toBeCloseTo(flashSeconds(flashStrength(3, -1)), 5);
  });

  it('the same floor as the player: where the player only hears it, so does he', () => {
    // 11.7 m dead ahead is just over the floor; 12.4 m is under it.
    for (const d of [8, 11.5, 12.4]) {
      const player = flashStrength(d, 1) >= FLASH_FLOOR;
      expect(soldierDaze(man(0, 3 - d, 0), bang, open) > 0, `at ${d} m`).toBe(player);
    }
  });

  it('a wall or range stops it', () => {
    expect(soldierDaze(man(0, 0, 0), bang, walled)).toBe(0);
    expect(soldierDaze(man(0, -20, 0), bang, open)).toBe(0);
  });
});

describe('Suppression.flash: what the player sees', () => {
  function eyes(scale?: { strength: number; seconds: number }) {
    const flash = vi.fn();
    const player = { flashStrengthScale: scale?.strength, flashSecondsScale: scale?.seconds };
    const ctx = {
      player,
      render: { post: { flash, chromatic: vi.fn(), setSuppression: vi.fn() } },
      camera: { addTrauma: vi.fn(), kick: vi.fn() },
      audio: { duck: vi.fn(), play: vi.fn() },
      hud: { dazzle: vi.fn() },
    };
    const w = {
      ctx, now: 0,
      player: { decoy: false, eye: new THREE.Vector3(0, 1.6, 0), forward: new THREE.Vector3(0, 0, -1) },
      director: { clearLine: () => true },
    };
    return { sup: new Suppression(w as unknown as AiWorld), flash };
  }

  it('the white is 11 times the square of the strength: full in the face a white-out, behind a faint haze', () => {
    for (const [at, facing] of [[new THREE.Vector3(0, 1.6, -3), 1], [new THREE.Vector3(0, 1.6, 3), -1]] as const) {
      const { sup, flash } = eyes();
      expect(sup.flash(at)).toBe(true);
      const s = flashStrength(3, facing);
      expect(sup.last.strength).toBeCloseTo(s, 5);
      expect(flash.mock.calls[0]![1]).toBeCloseTo(11 * s * s, 5);
      expect(flash.mock.calls[0]![2]).toBeCloseTo(flashSeconds(s), 5);
    }
  });

  it('Glare Shutters on the player scale strength and seconds', () => {
    const { sup, flash } = eyes(GLARE_SHUTTERS);
    sup.flash(new THREE.Vector3(0, 1.6, -3));
    const s = flashStrength(3, 1) * GLARE_SHUTTERS.strength;
    expect(sup.last.strength).toBeCloseTo(s, 5);
    expect(sup.last.seconds).toBeCloseTo(flashSeconds(s) * GLARE_SHUTTERS.seconds, 5);
    expect(flash.mock.calls[0]![1]).toBeCloseTo(11 * s * s, 5);
  });

  it('a bang under the floor is only heard', () => {
    const { sup, flash } = eyes();
    expect(sup.flash(new THREE.Vector3(0, 1.6, -12.6))).toBe(false);
    expect(flash).not.toHaveBeenCalled();
  });
});

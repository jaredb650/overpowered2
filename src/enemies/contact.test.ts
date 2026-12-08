/** Running into a body: how hard the hit is, and whether it goes down. The rest of contact is the lab's (`lab-contact.mjs`). */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { MOVE } from '../player/tuning';
import type { AiWorld } from './aiWorld';
import type { Enemy } from './Enemy';
import { ENEMIES } from './data';
import { CHECK_MIN, checkStrength, updateContact } from './contact';

const mass = (id: keyof typeof ENEMIES) => ENEMIES[id].mass;

describe('body check', () => {
  it('ordinary walking and running never knock down a standing enemy, while dashing does', () => {
    expect(checkStrength(MOVE.runSpeed, mass('husk'), false)).toBeLessThan(CHECK_MIN);
    expect(checkStrength(MOVE.runSpeed, mass('trooper'), false)).toBeLessThan(CHECK_MIN);
    expect(checkStrength(MOVE.runSpeed, mass('riot'), false)).toBeLessThan(CHECK_MIN);
    expect(checkStrength(15.5, mass('husk'), false)).toBeLessThan(CHECK_MIN);

    expect(checkStrength(MOVE.dashSpeed, mass('husk'), false)).toBeGreaterThanOrEqual(CHECK_MIN);
    expect(checkStrength(MOVE.dashSpeed, mass('trooper'), false)).toBeGreaterThanOrEqual(CHECK_MIN);
    expect(checkStrength(MOVE.dashSpeed, mass('riot'), false)).toBeGreaterThanOrEqual(CHECK_MIN);
  });

  it('a Brute never goes down from running, dashing, sliding, or landing from above', () => {
    expect(mass('riot')).toBe(0.35);
    expect(mass('brute')).toBe(0.8);
    for (let closing = 0; closing <= 30; closing += 0.5) {
      expect(checkStrength(closing, mass('brute'), false)).toBeLessThan(CHECK_MIN);
      expect(checkStrength(closing, mass('brute'), true)).toBeLessThan(CHECK_MIN);
      expect(checkStrength(closing, mass('brute'), false, 15)).toBeLessThan(CHECK_MIN);
    }
  });

  it('a slide sweeps the legs of a light body at 10 m/s, where a run that fast does not', () => {
    expect(checkStrength(10, mass('husk'), true)).toBeGreaterThanOrEqual(CHECK_MIN);
    expect(checkStrength(10, mass('husk'), false)).toBeLessThan(CHECK_MIN);
  });

  it('a slide past a body, or one it walks into from the side, does not sweep it', () => {
    // A husk 0.7 m beside a 10 m/s slide: first touched at its reach of 0.87 m, closing at 5.9.
    const reach = (ENEMIES.husk.contactRadius ?? ENEMIES.husk.radius) + 0.45;
    const closing = 10 * Math.sqrt(1 - (0.7 / reach) ** 2);
    expect(checkStrength(closing, mass('husk'), true)).toBeLessThan(CHECK_MIN);
    expect(checkStrength(0, mass('husk'), true)).toBe(0);
    expect(checkStrength(-3, mass('husk'), true)).toBe(0);
  });

  it('landing on an enemy from above knocks down light and medium bodies, while a small hop does not', () => {
    expect(checkStrength(0, mass('husk'), false, 9.5)).toBeGreaterThanOrEqual(CHECK_MIN);
    expect(checkStrength(0, mass('trooper'), false, 9.5)).toBeGreaterThanOrEqual(CHECK_MIN);
    expect(checkStrength(0, mass('riot'), false, 9.5)).toBeGreaterThanOrEqual(CHECK_MIN);
    expect(checkStrength(0, mass('husk'), false, 4)).toBeLessThan(CHECK_MIN);
  });

  it('grows with speed and stays inside 0..1', () => {
    let last = -1;
    for (let closing = 0; closing <= 30; closing += 0.5) {
      const s = checkStrength(closing, 0, true);
      expect(s).toBeGreaterThanOrEqual(last);
      expect(s).toBeLessThanOrEqual(1);
      last = s;
    }
  });
});

interface ContactOpts {
  vx?: number;
  vy?: number;
  vz?: number;
  py?: number;
  grounded?: boolean;
  sliding?: boolean;
  dashing?: boolean;
  speedMult?: number;
  kickingIn?: boolean;
  physical?: boolean;
  bodyCheckResult?: boolean;
}

function runContact(opts: ContactOpts = {}) {
  const {
    vx = 0, vy = 0, vz = -MOVE.runSpeed, py = 0.2,
    grounded = true, sliding = false, dashing = false, speedMult = 1,
    kickingIn = false, physical = false, bodyCheckResult = true,
  } = opts;
  const bodyCheck = vi.fn((_e: Enemy, _dir: THREE.Vector3, _closing: number, _sliding: boolean, _fallSpeed = 0) => bodyCheckResult);
  const stagger = vi.fn();
  const flinch = vi.fn();
  const present = vi.fn(() => physical);
  const unpresent = vi.fn();
  const e = {
    airborne: false, pinned: false, carried: false, isBoss: false, physical, lastBumpAt: -10, maim: { legs: 2 },
    yaw: 0, position: new THREE.Vector3(0, 0, -0.5), center: new THREE.Vector3(0, 1, -0.5), push: new THREE.Vector3(),
    def: ENEMIES.trooper, char: { rig: { height: 1.8 }, anim: { flinch } },
  } as unknown as Enemy;
  const speed = Math.hypot(vx, vz);
  const p = { alive: true, position: new THREE.Vector3(0, py, 0), velocity: new THREE.Vector3(vx, vy, vz), speed, grounded, nudgeAt: 0 };
  const w = {
    player: p, now: 5, enemies: { model: { bodyCheck }, stagger },
    ctx: {
      player: { vaulting: false, sliding, dashing, state: grounded ? 'ground' : 'air', modifiers: { speed: speedMult }, push: vi.fn() },
      time: { playerDt: 1 / 60 },
      weapons: { kickingIn },
      gore: { present, unpresent },
      audio: { play: vi.fn() },
      camera: { addTrauma: vi.fn() },
    },
  } as unknown as AiWorld;
  updateContact(e, w);
  return { bodyCheck, stagger, flinch, present, unpresent, e };
}

describe('updateContact standing stability', () => {
  it('running into an enemy never calls bodyCheck — only a controlled shoulder-bump shove and brief stumble', () => {
    const res = runContact({ vz: -MOVE.runSpeed, grounded: true, physical: true });
    expect(res.bodyCheck).not.toHaveBeenCalled();
    expect(res.stagger).toHaveBeenCalledTimes(1);
    expect(res.flinch).toHaveBeenCalledTimes(1);
    expect(res.present).toHaveBeenCalledTimes(1);
    expect(res.unpresent).toHaveBeenCalledTimes(1);
    // Shove stays modest so an AlwaysOn physical body catches itself instead of ripping off its hips.
    expect(res.e.push.length()).toBeGreaterThan(0);
    expect(res.e.push.length()).toBeLessThanOrEqual(4);
  });

  it('speed-buffed grounded running still does not ragdoll standing enemies', () => {
    const res = runContact({ vz: -(MOVE.runSpeed * 1.4), grounded: true, speedMult: 1.4 });
    expect(res.bodyCheck).not.toHaveBeenCalled();
    expect(res.stagger).toHaveBeenCalledTimes(1);
  });

  it('dashing into an enemy calls bodyCheck and knocks them down', () => {
    const res = runContact({ vz: -MOVE.dashSpeed, grounded: true, dashing: true });
    expect(res.bodyCheck).toHaveBeenCalledTimes(1);
    expect(res.stagger).not.toHaveBeenCalled();
  });

  it('sliding into an enemy calls bodyCheck with sliding=true', () => {
    const res = runContact({ vz: -11, grounded: true, sliding: true });
    expect(res.bodyCheck).toHaveBeenCalledTimes(1);
    expect(res.bodyCheck.mock.calls[0]![3]).toBe(true);
    expect(res.stagger).not.toHaveBeenCalled();
  });

  it('landing on an enemy from above calls bodyCheck with vertical fallSpeed even with zero horizontal speed', () => {
    const res = runContact({ vx: 0, vy: -9.5, vz: 0, py: 1.4, grounded: false });
    expect(res.bodyCheck).toHaveBeenCalledTimes(1);
    expect(res.bodyCheck.mock.calls[0]![4]).toBeCloseTo(9.5, 5);
    expect(res.stagger).not.toHaveBeenCalled();
  });
});

describe('a kick flying in (owner, 2026-12-06: the body reached the man before the boot and floored him at 3.5 m/s)', () => {
  it('leaves the man to the boot: no shove, no body check, until the kick has landed', () => {
    const during = runContact({ vz: -22, grounded: false, kickingIn: true });
    expect(during.bodyCheck).not.toHaveBeenCalled();
    expect(during.e.push.length()).toBe(0);
    // With no kick on (or once its boot has landed), the same airborne charge floors him.
    const after = runContact({ vz: -22, grounded: false, kickingIn: false });
    expect(after.bodyCheck).toHaveBeenCalledTimes(1);
    expect(after.e.push.length()).toBeGreaterThan(0);
  });
});

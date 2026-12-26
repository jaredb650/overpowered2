import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { ModelBuilder } from '../../progression/modelkit';
import { TUNING } from '../../weapons/data';
import { FRAME } from '../data';
import { HOWITZER_ARM, HOWITZER_CUES, HOWITZER_STROKE, howitzerRecoil } from '../models/howitzer105';
import { Howitzer105ArmGun } from './howitzer105';
import type { ArmUpdateContext } from './types';

const DT = 1 / 60;

function rig(side: 'left' | 'right' = 'right') {
  const sounds: string[] = [];
  const cases: THREE.Vector3[] = [];
  const slides: number[] = [];
  const stages: number[] = [];
  const noop = () => undefined;
  const ctx = {
    audio: { play: (id: string) => sounds.push(id) },
    camera: { addTrauma: noop, kick: noop },
    fx: { muzzleFlash: noop, vaporRing: noop, ring: noop, smoke: noop, shellCasing: (_: unknown, v: THREE.Vector3) => cases.push(v.clone()) },
  } as unknown as Ctx;
  const u = {
    ctx, side, held: true, pressed: true, recoilMult: 1,
    rounds: { fire: noop },
    sight: { range: 40, point: new THREE.Vector3(0, 2, -40) },
    arm: {
      muzzle: (v: THREE.Vector3) => v.set(0, 2, 0), bore: (v: THREE.Vector3) => v.set(0, 0, -1),
      recoil: (m: number) => slides.push(m), setActive: (p: number) => stages.push(p),
    },
  } as unknown as { -readonly [K in keyof ArmUpdateContext]: ArmUpdateContext[K] };
  return { gun: new Howitzer105ArmGun(ctx), u, sounds, cases, slides, stages };
}

describe('the 105 mm on the arm', () => {
  it('acts its reload out in order and slams the breech on the frame it is ready, in 2.1 s', () => {
    const { gun, u, sounds, cases, stages } = rig();
    gun.update(DT, u);
    expect(sounds).toEqual(['howitzer_shot']);
    expect(cases).toHaveLength(0);
    u.held = u.pressed = false;
    const when = new Map<string, number>();
    let t = 0;
    while (!gun.clock.mag.ready && t < 5) {
      t += DT;
      gun.update(DT, u);
      for (const id of sounds) if (!when.has(id)) when.set(id, t);
    }
    expect(t).toBeCloseTo(2.1, 1);
    expect(sounds).toEqual(['howitzer_shot', 'howitzer_eject', 'reload_shell_in', 'metal_clang']);
    expect(when.get('howitzer_eject')).toBeCloseTo(HOWITZER_CUES.open * 2.1, 1);
    expect(when.get('reload_shell_in')).toBeCloseTo(HOWITZER_CUES.ram * 2.1, 1);
    expect(when.get('metal_clang')).toBe(t);
    // Loaded and shut.
    expect(stages.at(-1)).toBe(0);
  });

  it('finishes a reload quietly on a Frame its pilot has left', () => {
    const { gun, u, sounds, stages } = rig();
    gun.update(DT, u);
    for (let i = 0; i < 60; i++) gun.idleUpdate(DT);
    expect(stages.at(-1)).toBeGreaterThan(0.4);
    for (let i = 0; i < 80; i++) gun.idleUpdate(DT);
    expect(stages.at(-1)).toBe(0);
    expect(sounds).toEqual(['howitzer_shot']);
  });

  it.each([['left', -1], ['right', 1]] as const)('drops the empty case away from the cab on the %s arm', (side, sign) => {
    const { gun, u, cases } = rig(side);
    gun.update(DT, u);
    u.held = u.pressed = false;
    for (let i = 0; i < 60; i++) gun.update(DT, u);
    expect(cases).toHaveLength(1);
    expect(Math.sign(cases[0]!.x)).toBe(sign);
  });

  it('runs the barrel back its whole stroke and home again before the breech opens', () => {
    expect(howitzerRecoil(0)).toBe(0);
    expect(howitzerRecoil(0.06)).toBe(HOWITZER_STROKE);
    expect(howitzerRecoil(0.62)).toBeCloseTo(0);
    expect(howitzerRecoil(HOWITZER_CUES.open * FRAME.howitzer.reload)).toBeLessThan(0.15);
  });

  it('lifts the long barrel clear of the ground when the pilot aims at the feet, and nowhere else', () => {
    const { gun, u } = rig();
    let aim = -1.28, lift = 0;
    u.feet = new THREE.Vector3(0, 10, 0);
    u.held = u.pressed = false;
    Object.assign(u.arm, {
      pivot: (v: THREE.Vector3) => v.set(1.75, 14.05, 0),
      bore: (v: THREE.Vector3) => v.set(0, Math.sin(aim + lift), -Math.cos(aim + lift)),
      setPose: (_: number, pitch: number) => { lift = pitch; },
    });
    const height = () => 14.05 + Math.sin(aim + lift) * -HOWITZER_ARM.muzzle[2] - u.feet!.y;
    Object.assign(u.sight, { range: 5.4 });
    for (let i = 0; i < 3; i++) gun.update(DT, u);
    expect(height()).toBeCloseTo(0.45, 2);
    aim = -0.5;
    gun.update(DT, u);
    expect(lift).toBe(0);
    // In the air over a target the arm points where the pilot does.
    aim = -1.28;
    Object.assign(u.sight, { range: 40 });
    gun.update(DT, u);
    expect(lift).toBe(0);
  });

  it('leaves the handheld 105 mm its own numbers', () => {
    expect(TUNING.howitzer).not.toBe(FRAME.howitzer);
    expect(TUNING.howitzer).not.toHaveProperty('reload', FRAME.howitzer.reload);
  });
});

describe('the 105 mm model', () => {
  const b = new ModelBuilder();
  HOWITZER_ARM.moving(b);
  const at = b.solidGeometry()!.getAttribute('position');

  it('slides its barrel through the shield without touching it', () => {
    // Everything that passes the shield's sleeve on a full stroke (z -1.92 to -2.32), below the recuperators.
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), y = at.getY(i) - 0.04, z = at.getZ(i);
      if (z > -1.84 || z < -2.32 - HOWITZER_STROKE || y > 0.45) continue;
      expect(Math.hypot(x, y)).toBeLessThan(0.349);
    }
  });

  it('starts the flash just off the mouth and stops the breech short of the magazine house', () => {
    let front = 0, back = -9;
    for (let i = 0; i < at.count; i++) {
      front = Math.min(front, at.getZ(i));
      back = Math.max(back, at.getZ(i));
    }
    expect(front - HOWITZER_ARM.muzzle[2]).toBeGreaterThan(0);
    expect(front - HOWITZER_ARM.muzzle[2]).toBeLessThan(0.1);
    expect(back + HOWITZER_STROKE).toBeLessThan(-0.52);
  });
});

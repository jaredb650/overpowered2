/**
 * The Hydraulic Arm with executions (build plan A11): with an execution target in focus the melee press grabs no limb (the
 * press is the execution's hold); with none it grabs as today. Its interact grab is untouched either way.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../../../core/contracts';
import { EventBus } from '../../../core/events';
import { MOVE } from '../../../player/tuning';
import { HardwareRuntime } from '../../../progression/hardware';
import type { ImplantId } from '../../../progression/implants';
import { Stims } from '../../../progression/stims';
import { AdsZoom } from '../../../weapons/adsZoom';

function harness(offered: boolean, held = -1) {
  const pressed = new Set<string>();
  const player = {
    alive: true, parked: false, grounded: true, crouched: false, dashing: false, sliding: false, speed: 0, health: 100, maxHealth: MOVE.maxHealth,
    armor: 0, position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.65, 0), forward: new THREE.Vector3(0, 0, -1), velocity: new THREE.Vector3(),
    modifiers: { speed: 1, jump: 1, damageTaken: 1, invulnerable: false, infiniteDash: false }, armorCap: MOVE.maxArmor, heal: vi.fn(), addArmor: vi.fn(),
  };
  const ctx = {
    events: new EventBus<GameEvents>(), player,
    time: { dt: 0.05, realDt: 0.05, playerDt: 0.05, realElapsed: 10, elapsed: 10, paused: false },
    waves: { phase: 'combat' }, enemies: { alive: [], knockdown: vi.fn(), applyDamage: vi.fn() },
    weapons: { adsZoom: new AdsZoom(), occupy: vi.fn(), meleeHold: { offer: () => offered, begin: vi.fn() }, meleeHeld: held },
    input: { pressed: (a: string) => pressed.has(a) },
    combat: { explode: vi.fn() }, physics: { raycastInto: vi.fn(() => false), raycast: vi.fn(() => null) },
    fx: { ring: vi.fn(), bloodSpray: vi.fn(), tracer: vi.fn() }, audio: { play: vi.fn() },
    hud: { banner: vi.fn(), feed: vi.fn(), follow: vi.fn(() => vi.fn()) }, camera: { addTrauma: vi.fn() },
    render: { post: { flash: vi.fn() }, scene: null }, contracts: {},
  } as unknown as Ctx;
  const hw = new HardwareRuntime(ctx, new Stims(ctx));
  hw.init();
  hw.sync(new Set<ImplantId>(['hydraulicArm']));
  const grab = vi.spyOn(hw, 'tryHurlNearbyLimb');
  return { hw, pressed, grab };
}

describe('the Hydraulic Arm and an execution target (A11)', () => {
  it('no target in focus: the melee press grabs, as today', () => {
    const h = harness(false);
    h.pressed.add('melee');
    h.hw.update(0.016, 0.016);
    expect(h.grab).toHaveBeenCalledTimes(1);
  });
  it('a target in focus: the melee press grabs nothing', () => {
    const h = harness(true);
    h.pressed.add('melee');
    h.hw.update(0.016, 0.016);
    expect(h.grab).not.toHaveBeenCalled();
  });
  it('a hold under way: nothing either', () => {
    const h = harness(false, 0.1);
    h.pressed.add('melee');
    h.hw.update(0.016, 0.016);
    expect(h.grab).not.toHaveBeenCalled();
  });
  it('the interact grab is untouched', () => {
    const h = harness(true);
    h.pressed.add('interact');
    h.hw.update(0.016, 0.016);
    expect(h.grab).toHaveBeenCalledTimes(1);
  });
});

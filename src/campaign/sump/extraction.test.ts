import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { createHeadlessGame } from '../../player/testkit/headless';
import { UTILITY_AIRFRAME } from '../../vehicles/utilityModel';
import { Kit } from '../../world/kit/kit';
import { BORE, EXFIL_PATH, LAUNCH_Z, SUMP_KETTLE_PLACES, TERRACE } from '../../world/map/sumpKettle/plan';
import { authorTerrace } from '../../world/map/sumpKettle/terrace';
import { onExtractionRamp, SumpExtraction } from './extraction';

const hold = new THREE.Vector3(...EXFIL_PATH[EXFIL_PATH.length - 1]!);
const sill = new THREE.Vector3(...SUMP_KETTLE_PLACES.exfilRampSill.at);
const dt = 1 / 60;

function setup() {
  const scene = new THREE.Scene();
  const loop = { stop: vi.fn(), setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn() };
  let id = 0;
  const lights = { addFixture: vi.fn(() => id++), setFixtureIntensity: vi.fn(), removeFixture: vi.fn() };
  const dust = vi.fn();
  const ctx = {
    render: { scene, materials: { patch: (m: THREE.Material) => m }, lights },
    audio: { has: () => true, startLoop: () => loop },
    player: { eye: new THREE.Vector3(0, 13.62, 29) },
    fx: { dust },
  } as unknown as Ctx;
  const rescue = new SumpExtraction(ctx);
  const ship = scene.getObjectByName('packmule')!;
  const ramp = ship.getObjectByName('Packmule ramp')!;
  return { scene, lights, loop, rescue, ship, ramp, dust };
}

describe('Kettle Packmule extraction', () => {
  it('clears the Bore lip with both rotors while turning into the hover', () => {
    const { rescue, ship } = setup();
    const from = new THREE.Vector3(...EXFIL_PATH[EXFIL_PATH.length - 2]!);
    const position = new THREE.Vector3();
    const hub = new THREE.Vector3();
    for (let frame = 0; frame <= 160; frame++) {
      const u = frame / 160;
      position.lerpVectors(from, hold, u);
      rescue.update(dt, position, 1 - (1 - u) / (EXFIL_PATH.length - 1), false);
      for (const rotor of UTILITY_AIRFRAME.rotors) {
        hub.set(...rotor.at).applyQuaternion(ship.quaternion).add(ship.position);
        const rise = rotor.axis === 'y' ? 0.8 : rotor.disc;
        if (hub.y + rise >= BORE.y0 - 0.6) {
          expect(Math.hypot(hub.x, hub.z) + rotor.disc).toBeLessThan(BORE.radius);
        }
      }
    }
    rescue.dispose();
  });

  it('flies the real rotors, extends the ramp to the marked sill and removes the entire flight on reset', () => {
    const { scene, lights, loop, rescue, ship, ramp, dust } = setup();
    const high = new THREE.Vector3(...EXFIL_PATH[1]!);
    rescue.update(dt, high, 1 / 3, false);
    expect(ship.position.equals(high)).toBe(true);
    expect(ramp.visible).toBe(false);
    expect(dust).not.toHaveBeenCalled();
    const rotor = ship.children.find(c => c.position.y === 2.5)!;
    const angle = rotor.rotation.y;
    for (let i = 0; i < 120; i++) rescue.update(dt, hold, 1, false);
    expect(rotor.rotation.y).not.toBeCloseTo(angle);
    expect(ramp.visible).toBe(true);
    const hinge = ramp.localToWorld(new THREE.Vector3());
    const tip = ramp.localToWorld(new THREE.Vector3(0, 0, hinge.distanceTo(sill)));
    expect(tip.distanceTo(sill)).toBeLessThan(0.04);
    expect(lights.addFixture).toHaveBeenCalledTimes(2);
    expect(lights.setFixtureIntensity).toHaveBeenCalled();
    expect(dust.mock.calls.length).toBeGreaterThan(0);
    expect(dust.mock.calls.length).toBeLessThanOrEqual(21);

    rescue.update(1.2, hold, 1, true);
    expect(ship.position.y).toBeGreaterThan(hold.y);
    expect(ramp.visible).toBe(false);
    rescue.update(1, hold, 1, true);
    expect(ship.position.y).toBeGreaterThan(BORE.y0);
    expect(Math.hypot(ship.position.x, ship.position.z) + 8.2).toBeLessThan(BORE.radius);
    rescue.update(4.9, hold, 1, true);
    expect(ship.position.y).toBeGreaterThan(BORE.y1);
    expect(ship.position.x).toBeGreaterThan(BORE.radius);
    expect(hold.toArray()).toEqual(EXFIL_PATH[EXFIL_PATH.length - 1]);
    const geometry = (ramp.children[0] as THREE.Mesh).geometry;
    const disposed = vi.spyOn(geometry, 'dispose');
    rescue.dispose();
    rescue.dispose();
    rescue.update(dt, hold, 1, false);
    expect(scene.children).toHaveLength(0);
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(lights.removeFixture.mock.calls).toEqual([[0], [1]]);
    expect(loop.stop).toHaveBeenCalledTimes(2);
  });

  it('rejects near misses and players above or below the deck', () => {
    expect(onExtractionRamp(sill)).toBe(true);
    expect(onExtractionRamp(sill.clone().setX(2.5))).toBe(false);
    expect(onExtractionRamp(sill.clone().setZ(sill.z + 1))).toBe(false);
    expect(onExtractionRamp(sill.clone().setY(sill.y + 2))).toBe(false);
    expect(onExtractionRamp(sill.clone().setZ(hold.z))).toBe(false);
  });

  it.each(['jump', 'dash', 'run'] as const)('catches a %s-first leap from the real terrace and removes the deck at takeoff', async first => {
    const { ctx, player, input, frame } = await createHeadlessGame(physics => authorTerrace(new Kit(physics)));
    const rescue = new SumpExtraction(ctx);
    const down = new THREE.Vector3(0, -1, 0);
    const probe = sill.clone().add(new THREE.Vector3(0, 4, -0.5));
    const hit = () => ctx.physics.raycast(probe, down, 6);
    rescue.update(dt, hold, 0.99, false);
    ctx.physics.step(dt);
    expect(hit()).toBeNull();
    rescue.update(dt, hold, 1, false);
    ctx.physics.step(dt);
    expect(hit()?.point.y).toBeGreaterThan(sill.y);
    player.teleport(new THREE.Vector3(0, TERRACE.y + 0.05, TERRACE.innerR + 4), 0);
    input.simulate('forward', true);
    const launch = first === 'run' ? LAUNCH_Z + 0.5 : SUMP_KETTLE_PLACES.exfilLeap.at[2];
    for (let i = 0; i < 60 && player.position.z > launch; i++) frame(dt);
    const tap = (action: 'jump' | 'dash') => {
      input.simulate(action, true);
      frame(dt);
      input.simulate(action, false);
    };
    if (first === 'run') tap('jump');
    else {
      tap(first);
      if (first === 'jump') for (let i = 0; i < 7; i++) frame(dt);
      tap(first === 'jump' ? 'dash' : 'jump');
    }
    for (let i = 0; i < 60 && !player.grounded; i++) frame(dt);
    expect(player.grounded).toBe(true);
    expect(onExtractionRamp(player.position)).toBe(true);
    rescue.update(dt, hold, 1, true);
    ctx.physics.step(dt);
    expect(hit()).toBeNull();
    rescue.dispose();
  });
});

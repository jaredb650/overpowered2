import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Physics } from '../../physics/Physics';
import { NavGraph } from '../../world/nav';
import { VehicleSystem } from './index';
import type { WreckDef } from './data';
import { Wreck } from './wreck';

describe('Holdfast pressure front', () => {
  it.each([false, true])('relaunches old wrecks and loose metal without restoring crushed cover (flattened %s)', flattened => {
    const closeGround = vi.fn();
    const system = { closeGround, groundUnder: (v: THREE.Vector3) => v.x > 30 ? -6 : 0,
      ctx: { fx: { dust: vi.fn() }, audio: { play: vi.fn() } } } as unknown as VehicleSystem;
    const root = new THREE.Group();
    root.position.set(12, 0, 0);
    const w = new Wreck(system, root, [], { cookOffs: [] } as unknown as WreckDef, 1, 2, null, true);
    const panel = new THREE.Group();
    panel.position.set(13, 0.5, 0);
    w.fling({ mesh: panel, collider: null, velocity: new THREE.Vector3(), spin: new THREE.Vector3(), floor: 0.5, flying: false });
    if (flattened) w.flatten();
    w.scatterFrom(new THREE.Vector3());
    for (let i = 0; i < 30; i++) w.update(1 / 60);
    expect(w.airborne).toBe(true);
    expect(root.position.x).toBeGreaterThan(20);
    expect(panel.position.y).toBeGreaterThan(root.position.y);
    for (let i = 0; i < 600; i++) w.update(1 / 60);
    expect(root.position.y).toBe(-6);
    expect(panel.position.y).toBe(-5.5);
    expect(w.airborne).toBe(false);
    expect(closeGround.mock.calls.at(-1)?.[4]).toBe(!flattened);
  });
});

describe('a helicopter shot down in the air', () => {
  // `framed`: the Office, whose floors are felt for. Otherwise the Outpost, here over a wall top the walk map does not cover.
  it.each([true, false])('falls, never stands on its own hull, and drops down a wall it meets (framed %s)', async framed => {
    const physics = await Physics.create();
    physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(200, 0.5, 200), null, 'concrete');
    // A tower beside it, taller than where it was hit.
    physics.addStaticBox(new THREE.Vector3(9, 20, 0), new THREE.Vector3(5, 20, 60), null, 'concrete');
    const nav = Object.create(NavGraph.prototype) as NavGraph;
    Object.assign(nav, { physics, minX: -200, minZ: -200, cell: 400, nx: 1, nz: 1, colStart: [0, 0], levels: null });
    const sys = {
      framed, part: () => null, closeGround: vi.fn(),
      groundUnder: VehicleSystem.prototype.groundUnder,
      inSolid: VehicleSystem.prototype.inSolid,
      ctx: { physics, fx: { dust: vi.fn() }, audio: { play: vi.fn() }, world: { nav, bounds: { min: new THREE.Vector3(0, -4, 0) } } },
    } as unknown as VehicleSystem;
    const root = new THREE.Group();
    root.position.set(0, 20, 0);
    const hull = physics.addStaticBox(root.position, new THREE.Vector3(1.2, 1.2, 4), null, 'metal');
    const w = new Wreck(sys, root, [hull], { belly: 1.2, cookOffs: [] } as unknown as WreckDef, 1.2, 4, null, true);
    w.toss(new THREE.Vector3(6, 4, 3));
    let peak = 0;
    for (let i = 0; i < 480; i++) {
      physics.step(1 / 60);
      w.update(1 / 60);
      peak = Math.max(peak, root.position.y);
    }
    expect(peak).toBeLessThan(21);
    expect(root.position.y).toBeCloseTo(1.2, 1);
    expect(root.position.x).toBeLessThan(4);
    expect(w.airborne).toBe(false);
  });
});

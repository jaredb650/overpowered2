import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { VehicleSystem } from './index';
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

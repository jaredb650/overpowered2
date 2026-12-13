import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ally } from '../../allies';
import type { Ctx } from '../../core/contracts';
import { Incursion, transportZ } from './incursion';

function setup() {
  let uid = 0;
  const scene = new THREE.Scene();
  const loop = { stop: vi.fn(), setPitch: vi.fn(), setVolume: vi.fn(), setPosition: vi.fn() };
  const removeCollider = vi.fn();
  const soldier = (x: number, z: number) => ({
    state: 'up', body: { uid: ++uid, position: new THREE.Vector3(x, 0, z), velocity: new THREE.Vector3(),
      char: { root: new THREE.Group() }, lastProgress: new THREE.Vector3(), groundSampleAt: new THREE.Vector2() },
  } as unknown as Ally);
  const ctx = {
    player: { eye: new THREE.Vector3(), position: new THREE.Vector3() },
    render: { scene, materials: { patch: <T>(m: T) => m } },
    audio: { startLoop: () => loop },
    physics: { addStaticBox: () => ({ isValid: () => true, setTranslation: vi.fn() }), world: { removeCollider } },
    fx: { smoke: vi.fn() },
    allies: { spawn: (_: string, p: THREE.Vector3) => soldier(p.x, p.z) },
  } as unknown as Ctx;
  const landing = new Incursion(ctx);
  return { landing, scene, soldier, removeCollider, loop };
}

describe('Holdfast landings', () => {
  it('brakes before unloading, lets the squad dismount, then backs off the map', () => {
    const { landing, scene, removeCollider, loop } = setup();
    const men: Ally[] = [];
    landing.drive(['rifleman', 'gunner', 'medic'], men, new THREE.Vector3(112, 0, 96));
    expect(transportZ(0)).toBeGreaterThan(124);
    expect(transportZ(6)).toBe(transportZ(10));
    expect(transportZ(13)).toBeGreaterThan(124);
    const advance = (frames: number) => { for (let i = 0; i < frames; i++) landing.update(1 / 60); };
    advance(359);
    expect(men).toHaveLength(0);
    advance(12);
    expect(men).toHaveLength(1);
    expect(men[0]!.inTransit).toBe(true);
    advance(125);
    expect(men).toHaveLength(3);
    expect(men.every(m => m.detached && !m.inTransit && m.body.position.y === 0)).toBe(true);
    expect(scene.children.length).toBeGreaterThan(0);
    advance(810);
    expect(scene.children).toHaveLength(0);
    expect(removeCollider).toHaveBeenCalledTimes(1);
    expect(loop.stop).toHaveBeenCalled();
    landing.clear();
    expect(removeCollider).toHaveBeenCalledTimes(1);
  });

  it('drops the real roster, lands them on the salt and releases flight resources on reset', () => {
    const { landing, scene, soldier } = setup();
    const men = Array.from({ length: 6 }, () => soldier(40, 95));
    landing.jump(men);
    expect(men.every(m => m.inTransit && m.body.airborne && m.body.position.y > 20)).toBe(true);
    for (let i = 0; i < 300; i++) landing.update(1 / 60);
    expect(men[0]!.inTransit).toBe(false);
    expect(men[5]!.inTransit).toBe(true);
    landing.clear();
    expect(men.every(m => !m.inTransit && !m.body.airborne && m.body.position.y === 0)).toBe(true);
    expect(scene.children).toHaveLength(0);
  });

  it('uses a single pass for both flanks and never relocates a recycled actor', () => {
    const { landing, scene, soldier } = setup();
    const west = soldier(33, 67), east = soldier(118, 66);
    landing.flank([west]);
    landing.flank([east]);
    expect(scene.children).toHaveLength(3);
    for (let i = 0; i < 265; i++) landing.update(1 / 60);
    expect(west.body.char.root.visible).toBe(true);
    expect(east.body.char.root.visible).toBe(false);
    west.body.uid++;
    west.body.position.set(75, 0, 20);
    for (let i = 0; i < 400; i++) landing.update(1 / 60);
    expect(west.body.position.toArray()).toEqual([75, 0, 20]);
    expect(east.body.position.toArray()).toEqual([118, 0, 66]);
    expect(east.body.char.root.visible).toBe(true);
    landing.clear();
    expect(scene.children).toHaveLength(0);
  });
});

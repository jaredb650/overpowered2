import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { MOVE } from '../player/tuning';
import { ModelMaterials } from '../progression/modelkit';
import { StandIn } from './cockpit';
import { defaultLoadout, FRAME_PART_ORDER, FRAME_PARTS } from './loadout';
import { FrameLaunch } from './launch';
import { GATE, SEATED, SQUEEZE } from './models/cabin';

it('leaves an unobstructed rear passage and space for the unfolding armour on all 90 builds', () => {
  const ctx = { render: { materials: { patch: (m: THREE.Material) => m } } } as unknown as Ctx;
  const body = new StandIn(new ModelMaterials(ctx), new THREE.Scene());
  const slots = (slot: string) => FRAME_PART_ORDER.filter(key => FRAME_PARTS[key].slot === slot);
  const passage = new THREE.Box3(new THREE.Vector3(-0.47, 0.64, GATE), new THREE.Vector3(0.47, 2.07, 4.2));
  const swept = new THREE.Box3(new THREE.Vector3(-2.22, 0.44, 2.59), new THREE.Vector3(2.22, 2.28, 4.34));
  const tri = new THREE.Triangle();
  const checked = new Set<THREE.Mesh>();
  let builds = 0;
  for (const cockpit of slots('cockpit')) for (const engine of slots('engine')) {
    body.setLoadout({ ...defaultLoadout(), cockpit, engine });
    body.hatch.pose(1);
    body.hull.updateMatrixWorld(true);
    body.hull.traverseVisible(o => {
      if (!(o instanceof THREE.Mesh)) return;
      checked.add(o);
      let part = o.parent;
      while (part && part !== body.hatch.root) part = part.parent;
      const g = o.geometry, p = g.getAttribute('position'), idx = g.index;
      const vertex = (v: THREE.Vector3, i: number) => v.fromBufferAttribute(p, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld);
      for (let i = 0; i < (idx?.count ?? p.count); i += 3) {
        vertex(tri.a, i); vertex(tri.b, i + 1); vertex(tri.c, i + 2);
        if (passage.intersectsTriangle(tri) || (!part && swept.intersectsTriangle(tri))) {
          throw new Error(`${cockpit} / ${engine} obstruction at ${tri.a.toArray()} (${part?.name ?? 'hardware'})`);
        }
      }
    });
    builds++;
  }
  expect(builds).toBe(90);
  expect(checked.size).toBeGreaterThan(35);
});

it('keeps the whole cab behind the opening and in front of the hull, from any distance', () => {
  const windscreen = SEATED.z - 0.87;
  for (let near = 0.2; near < 400; near *= 1.3) {
    // Depth is linear in 1 / distance, so this is where the squeezed far wall lands.
    const drawn = 1 / ((1 - SQUEEZE) / near + SQUEEZE / (near + GATE - windscreen));
    expect(drawn).toBeGreaterThan(near);
    expect(drawn - near).toBeLessThan(GATE - 1.83);
  }
});

describe('Frame launch', () => {
  async function yard(roof = 20, wall = 10) {
    const physics = await Physics.create();
    const box = (y: number, z: number, h: number, d: number) =>
      physics.addStaticBox(new THREE.Vector3(0, y, z), new THREE.Vector3(20, h, d), null, 'concrete');
    box(-0.5, 0, 0.5, 20);
    box(roof + 0.5, 0, 0.5, 20);
    box(5, wall + 0.5, 5, 0.5);
    physics.flushQueries();
    return { physics } as unknown as Ctx;
  }

  it('gains 3–4 m over the cockpit and lands within reach at 4.5 m', async () => {
    const shot = new FrameLaunch();
    expect(shot.plan(await yard(), new THREE.Vector3(), 0)).toBe(true);
    let peak = 0;
    const p = shot.start.clone(), v = shot.velocity.clone();
    while (p.y > 0) {
      v.y -= MOVE.gravity / MOVE.hz;
      p.addScaledVector(v, 1 / MOVE.hz);
      peak = Math.max(peak, p.y + MOVE.eyeStand - 5.2);
    }
    expect(peak).toBeGreaterThan(3);
    expect(peak).toBeLessThan(4);
    expect(p.z).toBeCloseTo(4.5, 1);
  });
  it('inherits the airborne walker velocity and yields aim to the first mouse movement', async () => {
    const shot = new FrameLaunch(), feet = new THREE.Vector3(), ctx = await yard();
    const pitch = { pitch: 0, alive: true, eye: new THREE.Vector3(0, 7, 4), teleport() {}, launch() {} };
    const frameLook = { x: 0, y: 0 };
    Object.assign(ctx, { player: pitch, input: { frameLook }, camera: { addTrauma() {} }, weapons: { setHolstered() {} } });
    expect(shot.plan(ctx, feet, 0)).toBe(true);
    const plain = shot.velocity.clone(), inherited = new THREE.Vector3(2, 1, -1);
    expect(shot.fire(ctx, feet, 0, inherited)).toBe(true);
    expect(shot.velocity).toEqual(plain.add(inherited));
    shot.follow(ctx, 0.18, feet, 0);
    expect(pitch.pitch).toBeLessThan(-0.5);
    pitch.pitch = frameLook.x = 0.2;
    shot.follow(ctx, 0.01, feet, 0);
    frameLook.x = 0;
    shot.follow(ctx, 0.05, feet, 0);
    expect(pitch.pitch).toBe(0.2);
  });

  it('ducks under a ceiling, angles off a wall or yields to the side exit', async () => {
    const shot = new FrameLaunch(), feet = new THREE.Vector3();
    expect(shot.plan(await yard(6.25), feet, 0)).toBe(true);
    expect(shot.velocity.y).toBeLessThan(6);
    expect(shot.plan(await yard(20, 3.4), feet, 0)).toBe(true);
    expect(Math.abs(shot.start.x)).toBeGreaterThan(1);
    const tight = await yard(5.2), beside = new THREE.Vector3();
    expect(shot.plan(tight, feet, 0)).toBe(false);
    expect(shot.findExitSpot(tight, feet, 0, true, beside)).toBe(true);
    expect(Math.abs(beside.x)).toBeGreaterThan(3);
    expect(beside.y).toBeCloseTo(0.05);
  });
});

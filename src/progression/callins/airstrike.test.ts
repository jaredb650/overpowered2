/** The bombing run: where and when every bomb lands, whatever stands in the way, and that they come off the aircraft. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { ExplosionSpec, ProjectileSpec } from '../../core/gameplay';
import type { Physics } from '../../physics/Physics';
import { makeRange, type Range } from '../../weapons/testkit';
import { AIRSTRIKE as A } from '../data';
import { ModelMaterials } from '../modelkit';
import { Airstrike } from './airstrike';
import { GroundProbe } from './ground';
import { Ordnance } from './ordnance';
import type { StrikeKit } from './shared';

interface Blast { t: number; at: THREE.Vector3; radius: number }

let r: Range;
let scene: THREE.Scene;
let clock: number;
let drops: { t: number; from: THREE.Vector3; plane: THREE.Vector3 }[];
let blasts: Blast[];
const MARK = new THREE.Vector3(0, 0, -30);

beforeEach(async () => {
  r = await makeRange();
  r.reset();
  scene = new THREE.Scene();
  const ctx = r.ctx as Ctx & Record<string, unknown>;
  ctx.render = new Proxy(ctx.render, {
    get: (t, k) => (k === 'scene' ? scene : k === 'materials' ? { patch: (m: THREE.Material) => m } : Reflect.get(t, k)),
  });
  clock = 0;
  drops = [];
  blasts = [];
});

function block(at: [number, number, number], half: [number, number, number]): void {
  const physics = r.ctx.physics as Physics;
  physics.addStaticBox(new THREE.Vector3(...at), new THREE.Vector3(...half), null, 'concrete');
  physics.flushQueries();
}

function fly(fps = 60): void {
  const real = r.ctx.combat;
  const explode = real.explode.bind(real);
  // Every blast of the strike passes through the combat system itself, a projectile's own included.
  real.explode = (at: THREE.Vector3, spec: ExplosionSpec) => { blasts.push({ t: clock, at: at.clone(), radius: spec.radius }); explode(at, spec); };
  const spawn = real.spawnProjectile.bind(real);
  real.spawnProjectile = (spec: ProjectileSpec) => { drops.push({ t: clock, from: spec.origin.clone(), plane: plane().position.clone() }); spawn(spec); };
  const kit: StrikeKit = { ctx: r.ctx, probe: new GroundProbe(r.ctx), materials: new ModelMaterials(r.ctx), ordnance: new Ordnance(r.ctx, new ModelMaterials(r.ctx)), jet: new THREE.Group() };
  const strike = new Airstrike(kit, { point: MARK.clone(), heading: new THREE.Vector3(1, 0, 0), seed: 11 });
  const plane = (): THREE.Object3D => (strike as unknown as { plane: { rig: { root: THREE.Object3D } } }).plane.rig.root;
  let over = false;
  try {
    while (!over && clock < 14) {
      clock += 1 / fps;
      over = strike.update(1 / fps);
      kit.ordnance.update(1 / fps);
      r.run(1 / fps);
    }
    strike.dispose();
  } finally {
    real.explode = explode;
    real.spawnProjectile = spawn;
  }
  expect(over).toBe(true);
  expect(plane().visible).toBe(false);
}

const ground = (p: THREE.Vector3): number => Math.hypot(p.x - MARK.x, p.z - MARK.z);
const LAST = A.bombsLandAt + (A.bombs - 1) * A.bombGap;

function landsAsDrawn(slack = 0.12): void {
  expect(blasts).toHaveLength(A.bombs + 1);
  const small = blasts.slice(0, -1), big = blasts.at(-1)!;
  for (const b of small) {
    expect(b.radius).toBe(A.bombRadius);
    // No blast reaches outside the ring the player was shown.
    expect(ground(b.at) + b.radius).toBeLessThan(A.finaleRadius + 1);
    expect(b.at.y).toBeLessThan(1.5);
    expect(b.t).toBeGreaterThan(A.bombsLandAt - slack);
    expect(b.t).toBeLessThan(LAST + slack);
  }
  expect(big.radius).toBe(A.finaleRadius);
  expect(ground(big.at)).toBeLessThan(1);
  expect(Math.abs(big.t - A.finaleAt)).toBeLessThan(slack);
}

describe('the bombing run', () => {
  it.each([60, 30])('drops the whole stick from the belly and lands it inside the ring, on time, at %i frames a second', fps => {
    fly(fps);
    expect(drops).toHaveLength(A.bombs);
    for (const d of drops) {
      expect(d.from.y).toBeGreaterThan(A.bomber.altitude);
      expect(d.from.distanceTo(d.plane)).toBeLessThan(8);
    }
    landsAsDrawn();
    // It walks: the first bombs land at one end of the mark and the last at the other, toward the caller.
    const mean = (list: Blast[]) => list.reduce((s, b) => s + b.at.z, 0) / list.length;
    expect(mean(blasts.slice(18, 24)) - mean(blasts.slice(0, 6))).toBeGreaterThan(10);
  });

  it('lands on the marked floor when there is a roof over it', () => {
    block([0, 6, -30], [40, 0.3, 40]);
    fly();
    for (const d of drops) expect(d.from.y).toBeLessThan(6);
    landsAsDrawn();
  });

  it('flies over a tower beside the mark, and a tower in the bombs\' way costs none of them', () => {
    // Under the run, 50 m before the mark: the bombs' own way down goes through it.
    block([-28, 45, -71], [14, 45, 14]);
    fly();
    expect(Math.max(...drops.map(d => d.from.y))).toBeGreaterThan(90 + A.bomber.clear);
    landsAsDrawn();
  });
});

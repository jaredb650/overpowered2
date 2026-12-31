/** The bombing run: every bomb comes off the aircraft and falls behind it, where and when each one lands, and what it does to a roof or a tower in its way. */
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
import { Targeting } from './targeting';
import type { StrikeKit } from './shared';

interface Blast { t: number; at: THREE.Vector3; radius: number }

let r: Range;
let scene: THREE.Scene;
let clock: number;
let drops: { t: number; from: THREE.Vector3; plane: THREE.Vector3 }[];
/** The furthest any bomb of the stick, or the big one, was ever ahead of the aircraft's nose bay. */
let lead: number;
let blasts: Blast[];
const MARK = new THREE.Vector3(0, 0, -30);
/** The way it flies when the caller looks down -Z. */
const RUN = new THREE.Vector3(Math.sin(A.bomber.slant), 0, Math.cos(A.bomber.slant));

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
  lead = -Infinity;
});

function block(at: [number, number, number], half: [number, number, number], breaks = false): void {
  const physics = r.ctx.physics as Physics;
  const box = physics.addStaticBox(new THREE.Vector3(...at), new THREE.Vector3(...half), null, 'concrete');
  const objects = { givesWayTo: (c: { handle: number }) => breaks && c.handle === box.handle, damageExplosivesInRadius: () => undefined };
  const { world } = r.ctx;
  Object.assign(r.ctx, { world: new Proxy(world, { get: (t, k) => (k === 'objects' ? objects : Reflect.get(t, k)) }) });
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
      const live = (r.combat.projectiles as unknown as { live: { live: boolean; bomb: boolean; position: THREE.Vector3 }[] }).live.filter(p => p.live && p.bomb).map(p => p.position);
      const big = (kit.ordnance as unknown as { shots: { live: boolean; group: THREE.Group }[] }).shots.filter(x => x.live).map(x => x.group.position);
      for (const p of [...live, ...big]) lead = Math.max(lead, p.clone().sub(plane().position).setY(0).dot(RUN));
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

function landsAsDrawn(slack = 0.12, wide = 1): void {
  const small = blasts.filter(b => b.radius === A.bombRadius), big = blasts.filter(b => b.radius === A.finaleRadius);
  expect(small).toHaveLength(A.bombs);
  for (const b of small) {
    // No blast reaches outside the ring the player was shown.
    expect(ground(b.at) + b.radius).toBeLessThan(A.finaleRadius + wide);
    expect(b.at.y).toBeLessThan(1.5);
    expect(b.t).toBeGreaterThan(A.bombsLandAt - slack);
    expect(b.t).toBeLessThan(LAST + slack);
  }
  expect(big).toHaveLength(1);
  expect(ground(big[0]!.at)).toBeLessThan(1);
  expect(big[0]!.at.y).toBeLessThan(1.5);
  expect(Math.abs(big[0]!.t - A.finaleAt)).toBeLessThan(slack);
}

/** Whatever stands about: all of them out of the belly, and none of them ever out ahead of the aircraft. */
function comesOffTheAircraft(fps = 60): void {
  expect(drops).toHaveLength(A.bombs);
  for (const d of drops) {
    expect(d.from.y).toBeGreaterThan(A.bomber.altitude);
    expect(d.from.distanceTo(d.plane)).toBeLessThan(8);
  }
  // The front bay is 4.9 m ahead of the aircraft's middle, and its nose 14: a frame's flight is all that is ever added.
  expect(lead).toBeLessThan(5.5 + A.bomber.speed / fps);
}

describe('the bombing run', () => {
  it.each([60, 30])('drops the whole stick from the belly and lands it inside the ring, on time, at %i frames a second', fps => {
    fly(fps);
    comesOffTheAircraft(fps);
    landsAsDrawn();
    // It walks: the first bombs land at one end of the mark and the last at the other, toward the caller.
    const mean = (list: Blast[]) => list.reduce((s, b) => s + b.at.z, 0) / list.length;
    expect(mean(blasts.slice(18, 24)) - mean(blasts.slice(0, 6))).toBeGreaterThan(10);
  });

  it('breaks its way through a roof that can break, and goes off on the marked floor', () => {
    block([0, 6, -30], [40, 0.3, 40], true);
    fly();
    comesOffTheAircraft();
    // Each roof holds a bomb up for part of a frame.
    landsAsDrawn(0.12, 2.5);
    const holes = blasts.filter(b => b.radius === A.bore.radius), big = blasts.filter(b => b.radius === A.bigBore.radius);
    expect(holes).toHaveLength(A.bombs);
    expect(big).toHaveLength(1);
    for (const h of [...holes, ...big]) expect(h.at.y).toBeCloseTo(6.35, 1);
  });

  it('goes off on a roof that cannot', () => {
    block([0, 6, -30], [40, 0.3, 40]);
    fly();
    comesOffTheAircraft();
    expect(blasts).toHaveLength(A.bombs + 1);
    for (const b of blasts) expect(b.at.y).toBeGreaterThan(6);
  });

  it('comes in from the other side of a tower that is in the bombs\' way', () => {
    // Under the usual run, 25 m before the mark.
    block([-14, 45, -51], [8, 45, 8], true);
    fly();
    expect(drops).toHaveLength(A.bombs);
    expect(drops[0]!.from.x).toBeGreaterThan(20);
    landsAsDrawn();
  });

  it('with towers on both sides, the bombs that meet one go off on it, and none is lost', () => {
    block([0, 45, -60], [40, 45, 6], true);
    fly();
    comesOffTheAircraft();
    const small = blasts.filter(b => b.radius === A.bombRadius);
    expect(small).toHaveLength(A.bombs);
    expect(small.filter(b => b.at.y > 5).length).toBeGreaterThan(0);
    // It is in their way, and not over their floor: nothing is bored.
    expect(blasts).toHaveLength(A.bombs + 1);
  });

  it('clears the tallest roof under the run', () => {
    block([0, 60, -80], [60, 60, 10]);
    fly();
    expect(Math.max(...drops.map(d => d.from.y))).toBeGreaterThan(120 + A.bomber.clear);
    comesOffTheAircraft();
  });
});

describe('marking it', () => {
  /** Whether the spot 30 m ahead of a player on the ground can be marked. */
  const markable = (): boolean => {
    const targeting = new Targeting(r.ctx);
    r.player.eye.set(0, 1.6, 0);
    r.player.forward.set(0, -1.6, -30).normalize();
    targeting.enter('airstrike');
    targeting.update(1 / 60);
    const { valid } = targeting;
    targeting.exit();
    return valid;
  };

  it('takes open ground, and a floor under a roof its bombs can break', () => {
    expect(markable()).toBe(true);
    block([0, 6, -30], [12, 0.3, 12], true);
    expect(markable()).toBe(true);
  });

  it('is refused under a roof they cannot', () => {
    block([0, 6, -30], [12, 0.3, 12]);
    expect(markable()).toBe(false);
  });

  it('is not refused for a beam over the mark', () => {
    block([0, 6, -30], [12, 0.3, 1]);
    expect(markable()).toBe(true);
  });
});

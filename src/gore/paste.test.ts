import { readFileSync } from 'node:fs';
import { Matrix4, MeshBasicMaterial, Scene, Vector3 } from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Character } from '../characters/Character';
import { archetypeById, rigFor } from '../characters/archetypes';
import { CAV_PULSES, CAV_TEXELS, EXTRA_CAV } from '../characters/anatomy/glsl';
import { parseModel } from '../characters/model';
import { droneRig, HumanoidBone as B, humanoidRig } from '../characters/rig';
import type { Ctx, DamageInfo } from '../core/contracts';
import { packHit, unpackHit } from '../net/world/hitWire';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { CavitationTuning, cavityEnvelope, cavityPush, pasteCavity, PASTE_FRONTS } from './cavitation';
import { createGoreSystem, type Gore } from './index';
import { MAX_PASTES } from './paste';
import { TestDummy } from './testDummy';
import { planGib } from './torso';

const scene = new Scene();
let ctx: Ctx, gore: Gore;
const bursts: Vector3[] = [];
const strength = CavitationTuning.strength;

class Target extends TestDummy {
  epoch = 0;
  pulses: { point: Vector3; dir: Vector3; height: number; reach: number }[] = [];
  tears: Vector3[] = [];
  constructor(machine = false) {
    super(machine ? droneRig('drone') : humanoidRig('human'));
    scene.add(this.root);
    this.root.updateMatrixWorld(true);
  }
  cavitate(_bone: number, point: Vector3, dir: Vector3, _surface: unknown, height: number, _width: number, reach: number): boolean {
    this.pulses.push({ point: point.clone(), dir: dir.clone(), height, reach });
    return true;
  }
  openPatch(_bone: number, p: Vector3): boolean { this.tears.push(p.clone()); return true; }
  override release(): void { this.epoch++; super.release(); }
}

function shot(source = 'auger', x = 0): DamageInfo {
  return { amount: 180, force: 240, source, gib: true, type: 'bullet', bone: B.chest, region: 'chest',
    point: new Vector3(x, 1.35, 0.16), dir: new Vector3(0, 0, -1), from: new Vector3(0, 1.35, 2) };
}

function run(ms: number): void {
  for (let i = 0; i < ms; i += 5) {
    ctx.time.tick(0.005);
    gore.update();
  }
}

beforeAll(async () => {
  ctx = makeCtx({
    physics: await Physics.create(),
    render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
    player: { eye: new Vector3(0, 1.35, 2), position: new Vector3(0, 0, 2) } as Ctx['player'],
    fx: new Proxy({}, { get: (_, k) => k === 'gibBurst' ? (_p: Vector3, dir: Vector3) => bursts.push(dir.clone()) : () => null }) as Ctx['fx'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
});
beforeEach(() => {
  bursts.length = 0;
  CavitationTuning.strength = 10;
  ctx.time.tick(0.01);
});
afterEach(() => {
  CavitationTuning.strength = strength;
  ctx.time.clearScales();
  gore.clear();
});

describe('ballistic Pasted', () => {
  it('advances down the measured track, opens both ends, then throws the original kill once', () => {
    const c = new Target();
    const d = shot();
    const variant = planGib(d, d.force).mode;
    gore.wound(c, d, 1);
    c.pulses.length = c.tears.length = 0;
    gore.gib(c, d.point, d.force, d);
    expect(gore.owns(c)).toBe(true);
    expect(gore.stats().corpses).toBe(0);
    expect(unpackHit(packHit(d))!.torso).toBe(variant);
    expect(c.pulses).toHaveLength(1);
    expect(c.pulses[0]!.point).toEqual(d.point);
    gore.gib(c, d.point, d.force, d);
    d.point.setScalar(100);
    d.dir.set(1, 0, 0);
    d.torso = variant === 'waist' ? 'crack' : 'waist';
    run(55);
    expect(c.pulses).toHaveLength(3);
    expect(c.pulses[1]!.point.z).toBeCloseTo(0.16 - 0.32 * 0.39, 3);
    expect(c.pulses[2]!.point.z).toBeCloseTo(0.16 - 0.32 * 0.85, 3);
    expect(c.tears).toHaveLength(0);
    run(20);
    expect(c.tears).toHaveLength(2);
    expect(c.tears[1]!.z).toBeCloseTo(-0.16, 3);
    expect(gore.stats().limbs).toBe(0);
    expect(c.root.parent).toBe(scene);
    run(25);
    expect(bursts).toHaveLength(0);
    run(10);
    expect(c.epoch).toBe(1);
    expect(gore.owns(c)).toBe(false);
    expect(gore.stats().limbs).toBeGreaterThanOrEqual(5);
    expect(gore.stats().halves === 2).toBe(variant === 'waist');
    expect(bursts[0]!.z).toBeLessThan(-0.7);
    run(120);
    expect(bursts).toHaveLength(1);
  });

  it('uses distinct Mattock pellet rays from this volley, bounded by the three shader slots', () => {
    const c = new Target();
    const d = shot('mattock');
    d.type = 'pellet';
    d.amount = 14;
    d.point.x = 0.4;
    gore.wound(c, d, 0.1);
    run(5);
    c.pulses.length = 0;
    for (let i = -6; i <= 6; i++) {
      d.point.x = i * 0.015;
      d.dir.set(d.point.x, 0, -1).normalize();
      gore.wound(c, d, 0.1);
    }
    gore.gib(c, d.point, d.force, d);
    run(80);
    expect(c.pulses).toHaveLength(3);
    expect(c.pulses.map(p => Math.round(p.dir.x / 0.015))).toEqual([6, -6, 0]);
    expect(c.tears).toHaveLength(3);
    expect(c.tears.map(p => p.x)).toEqual([0.09, -0.09, 0]);
  });

  it.each(['autocannon', 'howitzer', 'mattock'])('keeps direct %s hits on the world clock and preserves a guest waist tear', source => {
    const c = new Target();
    const d = unpackHit(packHit({ ...shot(source), torso: 'waist' }))!;
    ctx.time.pushScale('slow', 0.1, 0, 0);
    gore.gib(c, d.point, d.force, d);
    run(250);
    expect(c.pulses).toHaveLength(2);
    expect(c.epoch).toBe(0);
    ctx.time.popScale('slow');
    run(90);
    expect(c.epoch).toBe(1);
    expect(gore.stats().halves).toBe(2);
  });

  it('leaves blasts, machines, disabled cavitation and unsupported bodies immediate', () => {
    for (const mode of ['blast', 'machine', 'far', 'off']) {
      const c = new Target(mode === 'machine');
      const d = shot('autocannon');
      if (mode === 'blast') d.type = 'explosive';
      if (mode === 'far') c.cavitate = () => false;
      if (mode === 'off') CavitationTuning.strength = 0;
      gore.gib(c, d.point, d.force, d);
      expect(c.pulses, mode).toHaveLength(0);
      expect(c.epoch, mode).toBe(1);
    }
  });

  it('cannot tear or release a recycled instance, even if it is back in the scene', () => {
    const c = new Target(), d = shot();
    gore.gib(c, d.point, d.force, d);
    c.release();
    scene.add(c.root);
    expect(gore.owns(c)).toBe(false);
    run(150);
    expect(c.epoch).toBe(1);
    expect(c.tears).toHaveLength(0);
    expect(bursts).toHaveLength(0);
    c.release();
  });

  it.each(['sweep', 'reset', 'releaseChar'] as const)('cleans up a pending burst on %s', method => {
    const c = new Target(), d = shot();
    gore.gib(c, d.point, d.force, d);
    if (method === 'releaseChar') gore.releaseChar(c);
    else gore[method]();
    run(150);
    expect(gore.owns(c)).toBe(false);
    expect(c.epoch).toBe(method === 'releaseChar' ? 0 : 1);
    expect(bursts).toHaveLength(0);
    if (!c.epoch) c.release();
  });

  it('falls back to instant debris at capacity', () => {
    const d = shot();
    for (let i = 0; i <= MAX_PASTES; i++) {
      const c = new Target();
      gore.gib(c, d.point, d.force, d);
      expect(gore.owns(c)).toBe(i < MAX_PASTES);
    }
    expect(bursts).toHaveLength(1);
  });

  it('supports unlisted ballistic sources and excludes blunt rounds and explosive splash', () => {
    expect(pasteCavity('bullet', 'unlisted')).toBeGreaterThan(0);
    expect(pasteCavity('pellet', 'unlisted')).toBeGreaterThan(0);
    expect(pasteCavity('pellet', 'unlisted', 'rubber')).toBe(0);
    expect(pasteCavity('explosive', 'autocannon')).toBe(0);
    const c = new Target();
    const d = { ...shot('unlisted'), trackLimit: 0.09 };
    d.dir.set(0.6, 0, -0.8);
    gore.gib(c, d.point, d.force, d);
    run(80);
    expect(c.pulses).toHaveLength(3);
    for (const pulse of c.pulses) {
      const offset = pulse.point.clone().sub(d.point);
      expect(offset.length() + pulse.reach).toBeLessThanOrEqual(d.trackLimit + 1e-6);
      expect(offset.cross(d.dir).length()).toBeCloseTo(0, 6);
    }
    expect(c.tears).toHaveLength(1);
  });

  it('replaces the ordinary Auger swell on the actual husk skin, with only torso pulses left', () => {
    const raw = readFileSync('public/assets/characters/husk.bin');
    const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const def = archetypeById('husk'), rig = rigFor(def);
    const bones = model.meta.skeleton;
    const bindPositions = bones.map(b => new Vector3(...b.pos));
    const material = new MeshBasicMaterial();
    const c = new Character({
      id: def.id, def, rig, model, material, woundMaterial: material, woundDiscardMaterial: material, farMaterial: material,
      interior: null, interiorMaterial: null, backingMaterial: null, time: ctx.time, boneCount: bones.length, bindPositions,
      bindInverses: bindPositions.map(p => new Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
      children: bones.map((_, i) => bones.flatMap((b, j) => b.parent === i ? [j] : [])),
      acquireLimb() { throw new Error('unexpected limb'); },
    });
    scene.add(c.root);
    c.root.updateMatrixWorld(true);
    const d = shot();
    const data = c.skeleton.boneMatrices!;
    const slots = Array.from({ length: CAV_PULSES }, (_, i) => bones.length * 16 + (EXTRA_CAV + i * CAV_TEXELS) * 4);
    gore.wound(c, d, 1);
    expect(data[slots[0]! + 8]).toBeGreaterThan(0.3);
    gore.gib(c, d.point, d.force, d);
    run(55);
    c.skeleton.update();
    for (const o of slots) {
      expect(data[o + 9]).toBe(-1);
      expect(data[o + 3]).toBeGreaterThan(0);
      expect(data[o + 3]).toBeLessThan(0.13);
      expect(data[o + 8]).toBeLessThan(0.27);
    }
    gore.releaseChar(c);
    c.root.removeFromParent();
    c.reset();
    material.dispose();
  });

  it('widens both sides at the wound, with no movement of pure arm and head vertices', () => {
    const out = (x: number, trunk = 1) => PASTE_FRONTS.reduce((total, f) => total + cavityPush(
      [x, 0, 0.16], [Math.sign(x), 0, 0], [0, 0, 0.32 * f.along], [0, 0, 0.32 * f.reach],
      f.width, f.girth, f.height * cavityEnvelope((CavitationTuning.pasteRupture - f.at) / f.slow),
      -1, 0, undefined, 0, trunk,
    )[0], 0);
    expect(out(0.2)).toBeGreaterThan(0.10);
    expect(out(0.2)).toBeLessThan(0.18);
    expect(out(0.2, 0)).toBe(0);
    expect(out(0.2, 0.5)).toBeCloseTo(out(0.2) / 2);
    expect(out(-0.2)).toBeCloseTo(-out(0.2));
    expect(out(0)).toBe(0);
  });
});

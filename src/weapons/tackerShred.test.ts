/**
 * The Tacker shreds (owner, 2026-12-03): every round tears the skin, throws blood and leaves the body bleeding, and a spray
 * that keeps landing pushes like a firehose (weapons/hose.ts) while one round barely does.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { bleedShare } from '../enemies/damage';
import { EnemyManager } from '../enemies/EnemyManager';
import { hitPuff, puffOf } from '../gore/blood';
import { isSmallArm, wearScaleOf, woundBloodTier } from '../gore/wounds';
import { makeCtx } from '../sandbox/harness';
import { AMMO, WEAPONS } from './data';
import { HOSES, HoseMeter, hoseShove } from './hose';
import { moddedDef } from './mods';

const HOSE = HOSES.tacker!;
const STEP = WEAPONS.tacker.interval;

describe('the firehose meter', () => {
  it('builds over about 0.4 s of steady hits and empties as fast once they stop', () => {
    const m = new HoseMeter();
    const key = {};
    let level = 0;
    let t = 0;
    let full = -1;
    for (let i = 0; i < 30; i++, t += STEP) {
      level = m.hit(key, HOSE, t);
      if (full < 0 && level >= 0.9) full = t;
    }
    expect(full).toBeGreaterThan(0.25);
    expect(full).toBeLessThan(0.5);
    // One hit alone is a fifth of it.
    expect(new HoseMeter().hit({}, HOSE, 0)).toBeCloseTo(HOSE.step, 6);
    const stop = t - STEP;
    expect(m.level(key, HOSE, stop + 0.3)).toBeLessThan(0.35);
    expect(m.level(key, HOSE, stop + 1)).toBeLessThan(0.02);
  });

  it('fills faster at the needles\' and akimbo\'s rates, keeps bodies apart, and reuses its slots', () => {
    const fillTime = (interval: number): number => {
      const m = new HoseMeter();
      const key = {};
      for (let t = 0; t < 2; t += interval) if (m.hit(key, HOSE, t) >= 0.9) return t;
      return Infinity;
    };
    const needle = moddedDef('tacker', new Set(['tackerNeedle'])).interval;
    expect(fillTime(needle)).toBeLessThan(fillTime(STEP));
    expect(fillTime(STEP / 2)).toBeLessThan(fillTime(needle));
    const m = new HoseMeter();
    const a = {}, b = {};
    for (let t = 0; t < 0.5; t += STEP) m.hit(a, HOSE, t);
    expect(m.level(b, HOSE, 0.5)).toBe(0);
    for (let i = 0; i < 100; i++) m.hit({}, HOSE, 1);
    expect(m.level(a, HOSE, 1)).toBe(0);
  });

  it('shoves a man of 70 hp hardest, a brute less, and never past its top speed', () => {
    expect(hoseShove(HOSE, 1, 70, 0)).toBeCloseTo(HOSE.shove, 6);
    expect(hoseShove(HOSE, 1, 260, 0)).toBeLessThan(HOSE.shove * 0.5);
    expect(hoseShove(HOSE, 0, 70, 0)).toBe(0);
    expect(hoseShove(HOSE, 1, 70, HOSE.maxSpeed)).toBe(0);
    expect(hoseShove(HOSE, 1, 70, HOSE.maxSpeed - 0.1)).toBeCloseTo(0.1, 6);
  });
});

describe('the Tacker\'s rounds shred', () => {
  it('is no longer a 9 mm small arm: it scuffs the skin, oozes wide, and its puff has a floor', () => {
    const d = { type: 'bullet' as const, source: 'tacker', amount: WEAPONS.tacker.damage, force: WEAPONS.tacker.force, load: undefined, bone: B.chest };
    expect(isSmallArm(d)).toBe(false);
    expect(wearScaleOf(d, 'trunk')).toBeGreaterThan(0);
    expect(woundBloodTier(d, false)).toBe(2);
    expect(isSmallArm({ type: 'bullet', source: 'smg' })).toBe(true);
    expect(hitPuff(d)).toBeGreaterThan(puffOf({ type: 'bullet', amount: WEAPONS.smg.damage, force: WEAPONS.smg.force }));
    expect(hitPuff({ ...d, amount: 9 })).toBeGreaterThan(0.3);
    expect(hitPuff({ type: 'bullet', source: 'smg', amount: 9, force: 0 })).toBe(0);
  });

  it('leaves each round to bleed on, the needles more, and no other bullet', () => {
    expect(bleedShare({ source: 'tacker', load: undefined })).toBeGreaterThan(0.15);
    for (const load of ['ap', 'hp', 'plusP'] as const) expect(bleedShare({ source: 'tacker', load })).toBe(bleedShare({ source: 'tacker', load: undefined }));
    expect(bleedShare({ source: 'tacker', load: 'needle' })).toBeGreaterThan(bleedShare({ source: 'tacker', load: undefined }));
    expect(bleedShare({ source: 'tacker', load: 'needle' })).toBeGreaterThan(AMMO.flechette.bleed);
    expect(bleedShare({ source: 'smg', load: undefined })).toBe(0);
    expect(bleedShare({ source: 'shotgun', load: 'flechette' })).toBe(AMMO.flechette.bleed);
  });
});

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), strippedLimbs: new Map(), torsoTrauma: { energy: 0, at: 0, opened: false }, anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn() } as unknown as CharacterInstance;
}

function world() {
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), stripLimb: vi.fn(() => true), sever: vi.fn(() => null),
    knockdown: vi.fn(() => true), downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(),
    ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), vaporize: vi.fn(), owns: () => false, blowOut: vi.fn(),
  };
  const ctx: Ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  return { ctx, manager, gore };
}

const hit = (source: 'tacker' | 'smg', extra: Partial<DamageInfo> = {}): DamageInfo => ({
  amount: WEAPONS[source].damage, type: 'bullet', point: new THREE.Vector3(0, 1.2, -5.8), dir: new THREE.Vector3(0, 0, -1),
  force: WEAPONS[source].force, source, region: 'chest', bone: B.chest, headshotMult: 2, severMult: 0, ...extra,
});

describe('a Tacker spray on a man', () => {
  /** The push each of `n` hits `gap` apart adds on a fresh trooper, from rest each time (no frames run to decay it). */
  const pushes = (source: 'tacker' | 'smg', n: number, gap: number, extra: Partial<DamageInfo> = {}) => {
    const { manager, gore } = world();
    const e = manager.spawn('trooper', new THREE.Vector3(0, 0, -6))!;
    e.health = e.maxHealth = 1e5;
    e.plates.length = 0;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      manager.aiWorld.now = 10 + i * gap;
      e.push.set(0, 0, 0);
      manager.applyDamage(e, hit(source, extra));
      out.push(-e.push.z);
    }
    return { out, e, gore };
  };

  it('pushes a little for one round and builds to several times that over a sustained spray', () => {
    const { out } = pushes('tacker', 10, STEP);
    expect(out[0]!).toBeGreaterThan(0);
    expect(out[9]!).toBeGreaterThan(out[0]! * 2.5);
    // The round's own shove is force / hp x 1.35; the tenth hosed round's is more than five of those.
    expect(out[9]!).toBeGreaterThan(5 * (WEAPONS.tacker.force / 70) * 1.35);
    // Spaced half a second apart, nothing builds.
    const slow = pushes('tacker', 6, 0.6).out;
    expect(slow[5]!).toBeLessThan(slow[0]! * 1.6);
    // Another gun's rounds push the same every time.
    const smg = pushes('smg', 10, STEP).out;
    expect(smg[9]!).toBeCloseTo(smg[0]!, 6);
  });

  it('opens a wound and leaves blood to bleed on with every round', () => {
    const { e, gore } = pushes('tacker', 10, STEP);
    expect(gore.wound).toHaveBeenCalledTimes(10);
    expect(e.darts).toBeGreaterThan(10 * WEAPONS.tacker.damage * 0.15);
    const needle = moddedDef('tacker', new Set(['tackerNeedle']));
    const n = pushes('tacker', 10, needle.interval, { amount: needle.damage, load: 'needle' });
    expect(n.e.darts / (10 * needle.damage)).toBeGreaterThan(e.darts / (10 * WEAPONS.tacker.damage));
  });
});

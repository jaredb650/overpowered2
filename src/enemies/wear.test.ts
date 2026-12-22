/**
 * Wear you can see (the gore update's W1), at the damage model: the skin is told how far each pool is spent, on the host
 * and on a co-op guest's copy, and telling it changes nothing a hit does. The real EnemyManager and DamageModel.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { WearKind } from '../characters/anatomy/wear';
import type { GoreRegion } from '../characters/rig';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import type { EnemyId } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import { bladeSoak, GASH } from '../gore/bladeGash';
import { WearTuning } from './damage';
import { EnemyManager } from './EnemyManager';

/** A body that keeps what it is told of its wear, as `Character` does. */
function character(id: EnemyId) {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = new Proxy({}, { get: () => vi.fn() });
  const worn = new Map<GoreRegion, { amount: number; kind: number }>();
  return { archetype: id, rig, root, bones, severed: new Set<GoreRegion>(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), worn,
    setWear: (r: GoreRegion, spent: number, kind: number) => worn.set(r, { amount: Math.min(1, Math.max(spent, worn.get(r)?.amount ?? 0)), kind }),
    addWear: (r: GoreRegion, share: number, kind: number, most = 1) => worn.set(r, { amount: Math.min((worn.get(r)?.amount ?? 0) + share, most), kind }),
    wearOf: (r: GoreRegion) => worn.get(r)?.amount ?? 0 };
}
type Body = ReturnType<typeof character>;

function world() {
  const player = { position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const gore = new Proxy({
    wound: vi.fn(() => false), headPellets: () => 1, knockdown: () => true, downed: () => null, handedBack: () => null, owns: () => false,
    sever: (char: Body, region: GoreRegion) => { char.severed.add(region); return { regions: [region], stump: new THREE.Vector3() }; },
  } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (t[k] = vi.fn()) });
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId) => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, -6))!;
    e.dist = 6;
    e.inView = true;
    return e;
  };
  return { manager, spawn, gore };
}

const hit = (region: GoreRegion, amount: number, type: DamageInfo['type'] = 'bullet', extra: Partial<DamageInfo> = {}): DamageInfo => ({
  amount, type, point: new THREE.Vector3(0, 1.2, -5.8), dir: new THREE.Vector3(0, 0, -1), force: 0, source: type === 'slash' ? 'sword' : 'smg',
  region, bone: region === 'head' ? B.head : region === 'armR' ? B.upperArmR : B.chest, ...extra,
});
const body = (e: { char: CharacterInstance }) => e.char as unknown as Body;

afterEach(() => { DevFlags.wear = true; });

describe('wear follows the pools proportionally by weapon class', () => {
  it.each([['shotgun', 'pellet'], ['smg', 'bullet']] as const)('keeps %s damage local while still spending the arm pool and severing', (source, type) => {
    const { manager, spawn, gore } = world();
    const e = spawn('trooper');
    const whole = e.limbHp.get('armR')!;
    manager.applyDamage(e, hit('armR', 8, type, { source }));
    expect(e.limbHp.get('armR')).toBeLessThan(whole);
    expect(gore.wound).toHaveBeenCalledTimes(1);
    for (let i = 1; i < 12 && !e.char.severed.has('armR'); i++) {
      manager.applyDamage(e, hit('armR', 8, type, { source }));
    }
    expect(e.char.severed.has('armR')).toBe(true);
    expect(body(e).worn.size).toBe(0);
  });

  it.each(['rivet', 'smg', 'harrow', 'awl'])('leaves %s trunk hits to the wound planner', source => {
    const { manager, spawn, gore } = world();
    const torso = spawn('trooper');
    manager.applyDamage(torso, hit('chest', 25, 'bullet', { source }));
    expect(gore.wound).toHaveBeenCalledTimes(1);
    expect(body(torso).worn.size).toBe(0);
  });

  it('changes nothing a hit does: the same strikes take the same pools and the same limb with it off', () => {
    const run = (on: boolean) => {
      DevFlags.wear = on;
      const { manager, spawn } = world();
      const e = spawn('trooper');
      const log: (number | undefined)[] = [];
      for (let i = 0; i < 8; i++) {
        manager.applyDamage(e, hit(i % 2 ? 'armR' : 'chest', 7, 'slash', { source: 'knife' }));
        log.push(e.limbHp.get('armR'), e.health, e.char.severed.size);
      }
      return { log, worn: body(e).worn.size };
    };
    const off = run(false), on = run(true);
    expect(on.log).toEqual(off.log);
    expect(off.worn).toBe(0);
    expect(on.worn).toBeGreaterThan(0);
  });

  it('does not flay a limb one blow takes off whole', () => {
    const { manager, spawn } = world();
    const e = spawn('trooper');
    // A blade that wears (the katana does not: below).
    manager.applyDamage(e, hit('armR', 60, 'slash', { severMult: 3, source: 'knife' }));
    expect(e.char.severed.has('armR')).toBe(true);
    expect(body(e).wearOf('armR')).toBeCloseTo(WearTuning.step);
    expect(body(e).worn.get('armR')!.kind).toBe(WearKind.cut);
  });

  it('wears the trunk under blasts and keeps that wear unchanged by pellets', () => {
    const { manager, spawn } = world();
    const e = spawn('trooper');
    const before = e.health;
    manager.applyDamage(e, hit('chest', 10, 'explosive', { source: 'rocket' }));
    expect(body(e).wearOf('chest')).toBeCloseTo((before - e.health) / e.maxHealth * WearTuning.trunk * 0.6, 5);
    expect(body(e).wearOf('abdomen')).toBeCloseTo((before - e.health) / e.maxHealth * WearTuning.trunk * 0.6, 5);
    const blast = body(e).wearOf('chest');
    e.health = e.maxHealth = 1e6;
    for (let i = 0; i < 40; i++) manager.applyDamage(e, hit('chest', 1e5, 'pellet', { source: 'shotgun' }));
    expect(body(e).wearOf('chest')).toBe(blast);
  });

  it('wears nothing under the katana, any of its moves, on trunk, limbs or head: its gashes show instead', () => {
    const { manager, spawn } = world();
    const e = spawn('trooper');
    e.health = e.maxHealth = 1e6;
    for (const source of ['sword', 'sword_stab', 'sword_flurry', 'sword_tornado', 'sword_wave']) {
      manager.applyDamage(e, hit('chest', 400, 'slash', { source }));
      manager.applyDamage(e, hit('abdomen', 400, 'slash', { source, bone: B.spine }));
      manager.applyDamage(e, hit('armR', 5, 'slash', { source }));
      manager.applyDamage(e, hit('head', 5, 'slash', { source }));
    }
    expect(body(e).worn.size).toBe(0);
    // The same blows from another blade do wear.
    manager.applyDamage(e, hit('chest', 400, 'slash', { source: 'knife' }));
    expect(body(e).wearOf('chest')).toBeGreaterThan(0);
  });

  it('shows fire as no wear of its own: the char is fire\'s to draw', () => {
    const { manager, spawn } = world();
    const e = spawn('trooper');
    manager.applyDamage(e, hit('chest', 10, 'fire'));
    expect(body(e).wearOf('chest')).toBe(0);
  });

  it('keeps a heavy round and same-frame pellets off the rest of the head', () => {
    const { manager, spawn } = world();
    const heavy = spawn('trooper');
    heavy.health = heavy.maxHealth = 1000;
    manager.applyDamage(heavy, hit('head', 220, 'bullet', { source: 'awl' }));
    expect(body(heavy).worn.size).toBe(0);

    const pellets = spawn('trooper');
    pellets.health = pellets.maxHealth = 1000;
    for (let i = 0; i < 8; i++) manager.applyDamage(pellets, hit('head', 26, 'pellet', { source: 'shotgun' }));
    expect(body(pellets).worn.size).toBe(0);
  });

  it.each([0.5, 0.99])('keeps lethal Harrow jaw hits local on both host and prediction at roll %s', roll => {
    const { manager, spawn, gore } = world();
    const e = spawn('trooper');
    e.health = 1;
    const head = e.char.bones[B.head]!;
    head.rotation.x = 0.84;
    const point = head.localToWorld(new THREE.Vector3(0, 0.01, 0.115));
    const d = hit('head', 60, 'bullet', { source: 'harrow', point });
    const random = vi.spyOn(Math, 'random').mockReturnValue(roll);
    try {
      const predicted = manager.model.guessKill(e, d, { blast: null, shatter: false, heavyHead: false, wound: 0 });
      expect(predicted.headOutcome).toBe('hole');
      expect(manager.applyDamage(e, d).killed).toBe(true);
      expect(manager.model.foundKill.headOutcome).toBe('hole');
      expect(gore.wound).toHaveBeenCalledTimes(1);
      expect(body(e).worn.size).toBe(0);
    } finally {
      random.mockRestore();
    }
  });
});

describe('the katana bleeds tight (owner, 2026-12-06: no coat of blood over his chest)', () => {
  it('the heavy bleed a badly hurt man starts at each hit is a tight stain under the katana, a full soak under a gun', () => {
    const { manager, spawn, gore } = world();
    const e = spawn('trooper');
    const bleeds = (gore as unknown as { bleedWound: ReturnType<typeof vi.fn> }).bleedWound;
    e.health = e.maxHealth * 0.3;
    manager.applyDamage(e, hit('chest', 2, 'slash', { source: 'sword' }));
    const katana = bleeds.mock.calls.at(-1)!;
    expect(katana[4]).toMatchObject({ soak: GASH.soak, soakMost: GASH.soakMost });
    e.health = e.maxHealth * 0.3;
    manager.applyDamage(e, hit('chest', 2, 'pellet', { source: 'shotgun' }));
    const gun = bleeds.mock.calls.at(-1)!;
    expect(gun).not.toBe(katana);
    expect(gun[4].soakMost).toBeUndefined();
    expect(gun[4].soak).toBeUndefined();
  });

  it('bladeSoak names every katana move and nothing else', () => {
    for (const s of ['sword', 'sword_stab', 'sword_flurry', 'sword_tornado', 'sword_wave']) expect(bladeSoak(s)?.soakMost).toBe(GASH.soakMost);
    for (const s of ['knife', 'smg', 'shotgun', 'sword_deflect', 'rocket']) expect(bladeSoak(s)).toBeUndefined();
  });
});

describe('a co-op guest wears its own copy', () => {
  it('keeps predicted rounds local while still counting limb damage', () => {
    const { manager, spawn } = world();
    const e = spawn('trooper');
    const whole = e.limbHp.get('armR')!, head = e.limbHp.get('head')!;
    manager.predictDamage(e, hit('armR', 8, 'pellet', { source: 'shotgun' }));
    expect(e.limbHp.get('armR')).toBeLessThan(whole);
    const res = manager.predictDamage(e, hit('head', 5, 'pellet', { source: 'shotgun' }));
    expect(res.dealt).toBeGreaterThan(0);
    expect(e.limbHp.get('head')).toBe(head);
    expect(body(e).worn.size).toBe(0);
    expect(e.health).toBe(e.maxHealth);
  });
});

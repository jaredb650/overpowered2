/** What a swordsman's blade changes in the damage model (bladework.ts): the real manager and model, a blade that says what it is told. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import type { BladeMeet, Bladework } from './bladework';
import { EnemyManager } from './EnemyManager';
import { platesOf } from './outpost/overtime/bosses/duel/duelists';
import { DUELISTS, SHEETS } from './outpost/overtime/bosses/duel/numbers';
import { BLADE_SLOTS } from '../characters/blade/ids';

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

function man(met: BladeMeet | null, o: Partial<Bladework> = {}) {
  const gore = { wound: vi.fn(() => false), headPellets: vi.fn(() => 1), stripLimb: vi.fn(() => true), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), vaporize: vi.fn(), owns: () => false, blowOut: vi.fn() };
  const player = { position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1), grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const ctx: Ctx = makeCtx({ gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'] });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const e = manager.spawn('husk', new THREE.Vector3(0, 0, -6))!;
  e.maxHealth = e.health = 1000;
  e.isBoss = true;
  manager.fitPlates(e, [{ regions: ['chest'], bone: B.chest, hp: 0.3, size: [0.5, 0.4, 0.09], offset: [0, 0, 0.2], shape: 'slab', paint: { body: 1, rib: 1, edge: 1, bolt: 1, stripe: 1 } } as never]);
  e.blade = { meet: () => met, turn: () => null, blastThrough: 0.5, kneeling: false, taken: () => {}, ...o };
  return { manager, e, gore };
}
const hit = (type: DamageInfo['type'], amount: number, extra: Partial<DamageInfo> = {}): DamageInfo => ({ amount, type, source: type === 'slash' ? 'sword' : 'smg', point: new THREE.Vector3(0, 1.2, -5.8), dir: new THREE.Vector3(0, 0, -1), force: 5, region: 'chest', bone: B.chest, ...extra });

describe('his blade before his plates', () => {
  it('a round cut in the air costs him nothing, plate or flesh, and is told apart from one the plate stopped', () => {
    const { manager, e, gore } = man('cut');
    const r = manager.applyDamage(e, hit('bullet', 40))!;
    expect(r).toMatchObject({ blocked: true, cut: true, killed: false });
    expect(e.health).toBe(1000);
    expect(e.plates[0]!.hp).toBe(300);
    expect(gore.wound).not.toHaveBeenCalled();
  });

  it('one that got past it meets the plate like any other', () => {
    const { manager, e } = man(null);
    const r = manager.applyDamage(e, hit('bullet', 40))!;
    expect(r.cut).toBeFalsy();
    expect(e.plates[0]!.hp).toBe(260);
    expect(e.health).toBe(1000);
  });

  it('a met swing does nothing; one into an open man goes past the plate and takes it with it', () => {
    const { manager, e } = man('parry');
    expect(manager.applyDamage(e, hit('slash', 90))!.blocked).toBe(true);
    expect(e.health).toBe(1000);
    const o = man('open');
    o.manager.applyDamage(o.e, hit('slash', 90));
    expect(o.e.health).toBeLessThan(1000);
    expect(o.e.plates[0]!.hp).toBeLessThanOrEqual(0);
  });

  it('on his knees he is only cut: his armour is not stripped by the swing', () => {
    const o = man('open', { kneeling: true });
    o.manager.applyDamage(o.e, hit('slash', 90));
    expect(o.e.health).toBeLessThan(1000);
    expect(o.e.plates[0]!.hp).toBe(300);
  });

  it('a blast shakes the man inside however good the plate', () => {
    const { manager, e } = man(null);
    manager.applyDamage(e, hit('explosive', 80, { source: 'rocket', region: undefined, bone: undefined, reach: 0.4, blastKind: 'rocket' }));
    expect(e.health).toBeLessThanOrEqual(960);
    expect(e.health).toBeGreaterThan(900);
  });
});

describe('their armour', () => {
  it('every piece comes off by itself: the samurai has 21, the knight 26, and the knight\'s are worth more', () => {
    const total = (id: (typeof DUELISTS)[number]) => platesOf(id).reduce((n, p) => n + p.hp * SHEETS[id].health, 0);
    expect(platesOf('retainer')).toHaveLength(21);
    expect(platesOf('incumbent')).toHaveLength(26);
    expect(total('incumbent')).toBeGreaterThan(total('retainer') * 3);
    for (const id of DUELISTS) expect(new Set(platesOf(id).map(p => p.eliteSlot)).size).toBe(platesOf(id).length);
  });

  it('the knight is covered head to toe: every part of a body has a piece over it', () => {
    const covered = new Set(Object.values(BLADE_SLOTS.ot_incumbent).map(row => row[1]));
    for (const region of ['head', 'chest', 'abdomen', 'armL', 'armR', 'forearmL', 'forearmR', 'handL', 'handR', 'legL', 'legR', 'shinL', 'shinR', 'footL', 'footR'] as const) expect(covered.has(region), region).toBe(true);
  });
});

/**
 * Gore overhaul 2b's plate rule in the damage model: a co-op guest's own guess on a man wearing plates draws no bore (gore's
 * `holdOpen`) until the host says the round got in; the host, and a guest shown the host's word, draw it at once.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import type { GoreRegion } from '../characters/rig';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, GameEvents } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import { WEAPONS } from '../weapons/data';
import { newFacts, type HitFacts } from './damage';
import { EnemyManager } from './EnemyManager';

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

const lose = (char: CharacterInstance, region: GoreRegion) => (char.severed as Set<GoreRegion>).add(region);

/** A world with one real enemy manager in it. `knock`: whether gore has room to take a body down. */
function world(knock = true) {
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const gore = {
    wound: vi.fn((_char: CharacterInstance, _d: DamageInfo, _severity: number) => false), headPellets: vi.fn(() => 1),
    stripLimb: vi.fn((char: CharacterInstance, d: DamageInfo) => {
      char.strippedLimbs!.set(d.bone!, ctx.time.frame);
      return true;
    }),
    sever: vi.fn((char: CharacterInstance, region: GoreRegion) => { lose(char, region); return { regions: [region], stump: new THREE.Vector3() }; }),
    knockdown: vi.fn(() => knock), downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(),
    ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), vaporize: vi.fn(), owns: () => false,
    blowOut: vi.fn((char: CharacterInstance, d: DamageInfo) => {
      char.torsoTrauma!.opened = true;
      d.torso = 'blowout';
    }),
  };
  const sounds: string[] = [];
  const ctx: Ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { sounds.push(id); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const events = { hits: [] as GameEvents['enemy:hit'][], kills: 0, severs: [] as GameEvents['enemy:severed'][] };
  ctx.events.on('enemy:hit', e => events.hits.push({ ...e, result: { ...e.result } }));
  ctx.events.on('enemy:killed', () => events.kills++);
  ctx.events.on('enemy:severed', e => events.severs.push(e));
  const spawn = (id: EnemyId, z = -6): ReturnType<EnemyManager['spawn']> & object => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, z))!;
    e.dist = Math.abs(z);
    e.inView = true;
    return e;
  };
  return { ctx, manager, gore, events, sounds, spawn, player };
}

const round = (source: keyof typeof WEAPONS, region: DamageInfo['region'] = 'chest', extra: Partial<DamageInfo> = {}): DamageInfo => {
  const def = WEAPONS[source];
  return { amount: def.damage, type: def.pellets > 1 ? 'pellet' : 'bullet', point: new THREE.Vector3(0, 1.2, -5.8), dir: new THREE.Vector3(0, 0, -1),
    force: def.force, source, region, bone: region === 'head' ? B.head : B.chest, ...extra };
};
const holds = (gore: ReturnType<typeof world>['gore']): boolean[] =>
  gore.wound.mock.calls.map(c => (c as unknown[])[3] !== undefined && ((c as unknown[])[3] as { holdOpen?: boolean }).holdOpen === true);

describe('the plate rule for bores (gore overhaul 2b)', () => {
  it('a guest\'s own Sabot dart into a plated man is drawn without its bore, held for the host\'s word', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('brute');
    e.health = e.maxHealth = 1e5;
    expect(e.plates.length).toBeGreaterThan(0);
    const res = manager.predictDamage(e, round('sabot'));
    expect(res.blocked).toBe(false);
    expect(gore.wound).toHaveBeenCalledOnce();
    expect(holds(gore)).toEqual([true]);
  });

  it('holds nothing on a man without plates, nor on the host, nor when the host\'s word is shown', () => {
    const { manager, gore, spawn } = world();
    const bare = spawn('husk');
    bare.health = bare.maxHealth = 1e5;
    manager.predictDamage(bare, round('sabot'));
    const plated = spawn('brute', -9);
    plated.health = plated.maxHealth = 1e5;
    manager.applyDamage(plated, round('sabot'));
    const shown = spawn('brute', -12);
    shown.health = shown.maxHealth = 1e5;
    manager.showDamage(shown, round('sabot'), { ...newFacts(), amount: 600, armour: 'broken' } as HitFacts, null);
    expect(gore.wound).toHaveBeenCalledTimes(3);
    expect(holds(gore)).toEqual([false, false, false]);
  });
});

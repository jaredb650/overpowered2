/**
 * White phosphorus on an enemy (gore overhaul 2, stage 3c; enemies/phosphorus.ts): every white phosphorus source marks
 * what it burns with; it is not rolled out; it cooks a body through in 1.5 s whatever his build and he dies 2 s later; a
 * man caught by it stops, claws and kneels, and a zombie does not; the host's word crosses to a guest. The real
 * EnemyManager and DamageModel, with gore counted instead of drawn.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import type { EnemyId, EnemyInstance } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import type { AiWorld } from './aiWorld';
import type { Outpost } from './outpost';
import { Soldier } from './outpost/soldier';
import { WoundSystem } from './wounds';
import { Telegraphs } from './telegraph';
import { cloudBites, PHOS_BURN_THROUGH_SECONDS, PHOS_COLLAPSE_SECONDS, searedReacts } from './phosphorus';
import { WP, WP_FLOOR_FLAMES, WpCloud } from '../weapons/wp';
import { Phosphorus } from '../progression/callins/ac130';
import { decodeChunk, encodeChunk, PHOSPHORUS, POSTURES, BURNING } from '../net/world/snapshot';

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = {
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(),
    posture: { name: 'stand' }, setPosture(name: string) { anim.posture.name = name; },
  };
  const char = { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), setFrost: vi.fn(),
    burn: 0, setBurn(amount: number) { char.burn = amount; }, setEmber: vi.fn(), setBurnOrigin: vi.fn() };
  return char as unknown as CharacterInstance;
}

function world() {
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const alight: { char: CharacterInstance; kind: unknown; seed: unknown }[] = [];
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null),
    knockdown: vi.fn(() => true), downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(),
    ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(),
    vaporize: vi.fn(), owns: () => false, burnOn: vi.fn(),
    alight: vi.fn((char: CharacterInstance, _f: boolean, kind: unknown, _c: number, seed: unknown) => { alight.push({ char, kind, seed }); }),
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId, z = -6) => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, z))!;
    e.dist = Math.abs(z);
    e.inView = true;
    e.entrance = 'none';
    return e;
  };
  /** White phosphorus on him, as each cloud does it. */
  const phos = (e: Enemy, seconds = 6) => {
    manager.afflict(e, 'burn', seconds, 'sticky');
    e.burnKind = 'wp';
  };
  return { ctx, manager, gore, alight, spawn, phos };
}

type Loop = { w: AiWorld; hasHazards: boolean; updateStatus(e: Enemy, dt: number): void; updateEnemy(e: Enemy, dt: number): void };

/** The real status tick (and with `whole`, the rest of his frame), the clock moving, until he dies or time is up. */
function burnFor(manager: EnemyManager, e: Enemy, seconds: number, whole = false, each?: (t: number) => void): number {
  const loop = manager as unknown as Loop;
  loop.hasHazards = false;
  let frame = 0;
  for (; frame < seconds * 60 && e.alive; frame++) {
    loop.w.now = (frame + 1) / 60;
    if (whole) loop.updateEnemy(e, 1 / 60);
    else loop.updateStatus(e, 1 / 60);
    each?.(loop.w.now);
  }
  return frame / 60;
}

afterEach(() => {
  DevFlags.phosphorus = DevFlags.fireRules = DevFlags.fire = true;
  vi.restoreAllMocks();
});

describe('every white phosphorus source says so', () => {
  const near = (e: EnemyInstance) => ({
    query: (_p: THREE.Vector3, _r: number, out: EnemyInstance[]) => { out[0] = e; return 1; },
    afflict: vi.fn(), applyDamage: vi.fn(), alive: [e],
  });
  const body = () => ({ uid: 9, id: 'trooper', isBoss: false, machine: false, alive: true, burning: 0, position: new THREE.Vector3(0, 0, 0),
    center: new THREE.Vector3(0, 1, 0), char: { rig: { height: 1.8 } }, def: {} }) as unknown as EnemyInstance;

  it('the rocket\'s cloud', () => {
    const e = body();
    const enemies = near(e);
    const cloud = new WpCloud(makeCtx({ enemies: enemies as unknown as Ctx['enemies'] }));
    cloud.spawn(new THREE.Vector3(0, 1, 0), 'rocket_wp');
    cloud.update(WP.tick);
    expect(enemies.afflict).toHaveBeenCalledWith(e, 'burn', WP.burnSeconds, 'sticky');
    expect(e.burnKind).toBe('wp');
    // On a man the burn will cook through, its own bite is left to the burn.
    expect(enemies.applyDamage).not.toHaveBeenCalled();
    DevFlags.phosphorus = false;
    cloud.update(WP.tick);
    expect(enemies.applyDamage).toHaveBeenCalled();
  });

  it('the rocket\'s cloud burns low and white on the floor: a third of the flames, and white sparks', () => {
    const run = (on: boolean) => {
      DevFlags.phosphorus = on;
      const seen = { heat: 0, spits: 0 };
      const fx = { napalm: (_p: unknown, _n: unknown, _r: number, heat: number) => { seen.heat += heat; }, phosSpit: () => { seen.spits++; }, phosSpeck: () => {} };
      const physics = { raycastInto: (o: THREE.Vector3, _d: unknown, _l: number, _g: unknown, hit: { point: THREE.Vector3 }) => { hit.point.set(o.x, 0, o.z); return true; } };
      const cloud = new WpCloud(makeCtx({ fx: fx as unknown as Ctx['fx'], physics: physics as unknown as Ctx['physics'] }));
      cloud.spawn(new THREE.Vector3(0, 1, 0), 'rocket_wp');
      for (let i = 0; i < 60; i++) cloud.update(1 / 60);
      return seen;
    };
    const was = run(false);
    const now = run(true);
    expect(now.heat).toBeCloseTo(was.heat * WP_FLOOR_FLAMES, 5);
    expect(was.spits).toBe(0);
    expect(now.spits).toBeGreaterThan(8);
  });

  it('the AC-130\'s round', () => {
    const e = body();
    const enemies = near(e);
    const cloud = new Phosphorus(makeCtx({ enemies: enemies as unknown as Ctx['enemies'] }));
    cloud.add(new THREE.Vector3(0, 0, 0));
    cloud.update(0.1);
    expect(enemies.afflict).toHaveBeenCalledWith(e, 'burn', expect.any(Number), 'sticky');
    expect(e.burnKind).toBe('wp');
  });

  it('a co-op guest\'s drawn cloud only marks a copy already burning', () => {
    const e = body();
    const enemies = near(e);
    const cloud = new Phosphorus(makeCtx({ enemies: enemies as unknown as Ctx['enemies'] }), true);
    cloud.add(new THREE.Vector3(0, 0, 0));
    cloud.update(0.1);
    expect(e.burnKind).toBeUndefined();
    e.burning = 1;
    cloud.update(0.1);
    expect(e.burnKind).toBe('wp');
    expect(enemies.afflict).not.toHaveBeenCalled();
  });

  it('the cloud still bites what the burn cannot cook', () => {
    for (const [id, isBoss, machine] of [['titan', true, false], ['drone', false, true], ['juggernaut', false, false]] as const) {
      expect(cloudBites({ id, isBoss, machine }), id).toBe(true);
    }
    expect(cloudBites({ id: 'trooper', isBoss: false, machine: false })).toBe(false);
    expect(cloudBites({ id: 'husk', isBoss: false, machine: false })).toBe(false);
  });
});

describe('the rule', () => {
  it('rolling does not put it out, and it sticks for as long as it burns', () => {
    const { ctx, manager, spawn, phos } = world();
    const e = spawn('trooper');
    const ai = { ctx, now: 2 } as AiWorld;
    const wounds = new WoundSystem(ai, {} as Outpost, manager);
    const soldier = new Soldier();
    soldier.e = e;
    soldier.injuries.rollAt = 1.5;
    phos(e, 4);
    const drop = vi.spyOn(manager.model, 'drop').mockImplementation(() => {});
    const tick = wounds as unknown as { tickStanding(s: Soldier, b: Soldier['injuries'], now: number): void };
    tick.tickStanding(soldier, soldier.injuries, ai.now);
    expect(e.burning).toBe(4);
    expect(drop).not.toHaveBeenCalled();
    // Burned a while, with the burn renewed past the coating it started with: still stuck.
    burnFor(manager, e, 0.5);
    e.burning = 8;
    burnFor(manager, e, 0.2);
    expect(e.stickyBurn).toBeGreaterThanOrEqual(e.burning);
  });

  it.each(['trooper', 'brute', 'husk', 'gunner'] as const)('cooks a %s through in 1.5 s whatever his build, and he is dead by 3.5 s', id => {
    const { ctx, manager, spawn, phos } = world();
    const e = spawn(id);
    let death = '';
    ctx.events.on('enemy:killed', event => { death = event.damage?.type ?? ''; });
    phos(e, 8);
    let collapseAt = 0;
    const end = burnFor(manager, e, 8, false, () => { if (!collapseAt && e.burnCollapseAt > 0) collapseAt = e.burnCollapseAt; });
    if (collapseAt) expect(collapseAt - PHOS_COLLAPSE_SECONDS).toBeCloseTo(PHOS_BURN_THROUGH_SECONDS, 1);
    expect(end).toBeLessThanOrEqual(PHOS_BURN_THROUGH_SECONDS + PHOS_COLLAPSE_SECONDS + 0.05);
    // Slower than a direct napalm hit (2.5 s), and not so fast a man is dead before he is on his knees.
    expect(end).toBeGreaterThan(2.5);
    expect(e.alive).toBe(false);
    expect(death).toBe('fire');
  });

  it('with the switch off it is napalm: the Brute burns through as napalm takes him', () => {
    DevFlags.phosphorus = false;
    const { manager, spawn, phos } = world();
    const e = spawn('brute');
    phos(e, 8);
    burnFor(manager, e, PHOS_BURN_THROUGH_SECONDS + 0.1);
    expect(e.burnCollapseAt).toBe(0);
  });

  it('gore is told it is white phosphorus, with his id to place the specks by', () => {
    const { manager, alight, spawn, phos } = world();
    const e = spawn('trooper');
    phos(e, 3);
    burnFor(manager, e, 0.2);
    expect(alight.length).toBeGreaterThan(0);
    expect(alight.at(-1)).toMatchObject({ char: e.char, kind: 'wp', seed: e.uid });
  });
});

describe('caught by WP: the reaction', () => {
  it('a man stops dead, claws at himself, lurches, goes to his knees, and dies there', () => {
    const { manager, spawn, phos } = world();
    const e = spawn('trooper');
    const stagger = vi.spyOn(manager.model, 'stagger');
    e.mode = 'point';
    phos(e, 8);
    const postures: string[] = [];
    let kneelAt = 0;
    burnFor(manager, e, 6, true, t => {
      const name = (e.char.anim as unknown as { posture: { name: string } }).posture.name;
      if (postures.at(-1) !== name) postures.push(name);
      if (!kneelAt && name === 'searedKneel') kneelAt = t;
      if (e.alive) expect(e.mode).toBe('hold');
    });
    expect(postures).toEqual(['seared', 'searedKneel']);
    expect(kneelAt).toBeCloseTo(PHOS_BURN_THROUGH_SECONDS, 1);
    expect(stagger.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(e.alive).toBe(false);
  });

  it.each(['trooper', 'gunner', 'rocketeer', 'sniper', 'riot', 'warden', 'brute'] as const)('a %s reacts', id => {
    const { spawn, phos } = world();
    const e = spawn(id);
    phos(e);
    expect(searedReacts(e)).toBe(true);
  });

  it.each(['husk', 'stalker', 'leaper', 'bomber', 'juggernaut', 'burner'] as const)('a %s does not: it keeps coming, sparking', id => {
    const { manager, spawn, phos, alight } = world();
    const e = spawn(id);
    phos(e);
    expect(searedReacts(e)).toBe(false);
    // Its attacks' warnings need a scene this harness does not build: they are left out, the attacks are not.
    vi.spyOn(Telegraphs.prototype, 'glint').mockImplementation(() => {});
    vi.spyOn(Telegraphs.prototype, 'zone').mockImplementation(() => {});
    burnFor(manager, e, 0.5, true);
    const name = (e.char.anim as unknown as { posture: { name: string } }).posture.name;
    expect(name).not.toBe('seared');
    expect(e.searedAt).toBe(0);
    if (id !== 'burner') expect(alight.some(a => a.kind === 'wp')).toBe(true);
  });

  it('napalm is the hunched burning man, not this', () => {
    const { manager, spawn } = world();
    const e = spawn('trooper');
    manager.afflict(e, 'burn', 4, 'sticky');
    burnFor(manager, e, 0.3, true);
    expect((e.char.anim as unknown as { posture: { name: string } }).posture.name).toBe('burning');
    expect(e.searedAt).toBe(0);
  });

  it('with the switch off a man caught by it is a napalm-burning man', () => {
    DevFlags.phosphorus = false;
    const { manager, spawn, phos } = world();
    const e = spawn('trooper');
    phos(e);
    burnFor(manager, e, 0.3, true);
    expect((e.char.anim as unknown as { posture: { name: string } }).posture.name).toBe('burning');
  });
});

describe('co-op', () => {
  it('the host\'s word that he burns with white phosphorus crosses in the record\'s spare bit, and the postures by number', () => {
    const frame = (flags: number) => ({ uid: 5, id: 'trooper' as EnemyId, position: [1, 2, 3] as [number, number, number], velocity: [0, 0, 0] as [number, number, number],
      yaw: 0, health: 70, maxHealth: 70, armor: 0, flags, animation: 0, severed: 0, plates: 0, posture: 'seared' as const, full: true });
    for (const flags of [BURNING | PHOSPHORUS, BURNING, 255 | PHOSPHORUS, 0]) {
      const back = decodeChunk(encodeChunk({ time: 1, tick: 1, wave: 1, enemies: [frame(flags)] }))!;
      expect(back.enemies[0]!.flags).toBe(flags);
      expect(back.enemies[0]!.posture).toBe('seared');
    }
    expect(POSTURES).toContain('searedKneel');
  });

  it('a guest\'s copy burns with it on the host\'s word', () => {
    const { manager, spawn, alight } = world();
    const e = spawn('trooper');
    const view = { frost: 0, frozen: false, burning: true, aiming: false, feet: null, eye: null, legs: 2, rising: false, phosphorus: true };
    manager.placeReplica(e, 1 / 60, 'seared', view);
    expect(e.burnKind).toBe('wp');
    expect(alight.at(-1)).toMatchObject({ kind: 'wp', seed: e.uid });
  });
});

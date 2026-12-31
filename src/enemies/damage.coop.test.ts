/**
 * The damage model with the facts off: what a co-op guest runs on its copy of the host's enemy (`predict`, `show`,
 * `severShown`, `killShown`). The real EnemyManager and DamageModel, with gore, effects and sound counted instead of drawn.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Reactions } from '../audio/reactions';
import { archetypeById, rigFor } from '../characters/archetypes';
import type { GoreRegion } from '../characters/rig';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, GameEvents } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { SeizeState } from '../gore/seize';
import { BREAKAWAY_VISOR } from '../gore/surface';
import { makeCtx } from '../sandbox/harness';
import { WEAPONS } from '../weapons/data';
import { metalSource } from './metalBore';
import { newFacts, poolStrengths, type HitFacts } from './damage';
import type { Enemy } from './Enemy';
import { EnemyManager } from './EnemyManager';
import { discharge, enlist, Soldier } from './outpost/soldier';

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
const told = (extra: Partial<HitFacts>): HitFacts => ({ ...newFacts(), ...extra });

function limbRound(e: ReturnType<ReturnType<typeof world>['spawn']>, bone: number, along: number, source: 'smg' | 'ultramag' | 'shotgun') {
  const { rig, bones } = e.char;
  const def = rig.bones[bone]!;
  const end = def.distalJoint === undefined ? def.hit!.to : rig.bones[def.distalJoint]!.offset;
  const point = bones[bone]!.localToWorld(new THREE.Vector3(...end).multiplyScalar(along).add(new THREE.Vector3(0, 0, 0.03)));
  return round(source, def.region, { point, bone, severMult: source === 'shotgun' ? 7.2 : WEAPONS[source].severMult });
}

describe('firearm cuts', () => {
  it.each([[B.handL, 'handL', 'forearmL'], [B.handR, 'handR', 'forearmR'], [B.footL, 'footL', 'shinL'], [B.footR, 'footR', 'shinR']] as const)(
    'cuts the struck hand or foot (%s) through its own pool',
    (bone, region, parent) => {
      const { manager, gore, spawn } = world();
      const e = spawn('husk');
      expect(e.char.rig.bones[bone]).toMatchObject({ region, severable: true });
      expect(e.limbHp.get(region)).toBe(45);
      manager.applyDamage(e, limbRound(e, bone, 0.5, 'ultramag'));
      expect(gore.sever.mock.calls.map(([, cut]) => cut)).toEqual([region]);
      expect(e.char.severed.has(parent)).toBe(false);
    },
  );

  it('needs three SMG rounds near the knee and uses the ankle at the far end', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('husk');
    expect(e.limbHp.get('shinR')).toBe(60);
    for (let n = 0; n < 2; n++) manager.applyDamage(e, limbRound(e, B.shinR, 0.1, 'smg'));
    expect(e.limbHp.get('shinR')).toBe(10);
    expect(gore.sever).not.toHaveBeenCalled();
    manager.applyDamage(e, limbRound(e, B.shinR, 0.1, 'smg'));
    expect(gore.sever.mock.calls[0]?.[1]).toBe('shinR');

    const another = spawn('husk');
    manager.applyDamage(another, limbRound(another, B.shinR, 0.9, 'ultramag'));
    expect(gore.sever.mock.calls[1]?.[1]).toBe('footR');
  });

  it('strips the calf first and only a later heavy hit tears it off at the nearer joint', () => {
    const { manager, gore, spawn, ctx } = world();
    const e = spawn('husk');
    e.health = 500;
    const shoot = (source: 'smg' | 'shotgun' | 'ultramag') => manager.applyDamage(e, limbRound(e, B.shinR, 0.4, source));
    const strips = vi.fn();
    ctx.events.on('enemy:stripped', strips);
    shoot('shotgun');
    shoot('shotgun');
    shoot('smg');
    expect(strips).toHaveBeenCalledOnce();
    expect(gore.stripLimb).toHaveBeenCalledOnce();
    expect(gore.sever).not.toHaveBeenCalled();
    shoot('ultramag');
    expect(gore.sever.mock.calls[0]?.[1]).toBe('shinR');
  });

  it('keeps a lethal calf strip on the body and does not predict one on a guest', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('husk');
    manager.predictDamage(e, limbRound(e, B.shinR, 0.5, 'ultramag'));
    expect(gore.stripLimb).not.toHaveBeenCalled();
    expect(gore.sever).not.toHaveBeenCalled();
    manager.applyDamage(e, limbRound(e, B.shinR, 0.5, 'ultramag'));
    expect(gore.stripLimb).toHaveBeenCalledOnce();
    expect(gore.sever).not.toHaveBeenCalled();
    expect(e.alive).toBe(false);
  });
});

describe('trunk openings', () => {
  it('opens on a cannon-strong chest hit at range without needing a particular weapon or a kill', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('trooper', -18);
    e.health = e.maxHealth = 400;
    const d = round('harrow', 'chest', { amount: 250, force: 30 });
    expect(manager.applyDamage(e, d).killed).toBe(false);
    expect(d.torso).toBe('blowout');
    expect(gore.blowOut).toHaveBeenCalledWith(e.char, d);
    manager.applyDamage(e, round('harrow', 'chest', { amount: 250 }));
    expect(gore.blowOut).toHaveBeenCalledTimes(1);
  });

  it('adds a shell\'s pellets where they land and records the opening on the killing hit', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('husk', -8);
    e.health = e.maxHealth = 100;
    const shell = Array.from({ length: 4 }, () => round('shotgun'));
    for (const pellet of shell.slice(0, 3)) {
      expect(manager.applyDamage(e, pellet).killed).toBe(false);
      expect(pellet.torso).toBeUndefined();
    }
    expect(manager.applyDamage(e, shell[3]!).killed).toBe(true);
    expect(shell[3]!.torso).toBe('blowout');
    expect(gore.blowOut).toHaveBeenCalledTimes(1);
  });

  it('gives way where the rounds pile up, however slowly, and never from rounds spread over him', () => {
    const { manager, spawn } = world();
    const ai = (manager as unknown as { w: { now: number } }).w;
    const same = spawn('trooper'), spread = spawn('trooper'), pistol = spawn('trooper');
    for (const e of [same, spread, pistol]) e.health = e.maxHealth = 5000;
    const at = (x: number, y: number) => ({ point: new THREE.Vector3(x, 1.2 + y, -5.8) });
    for (let i = 0; i < 4; i++) {
      ai.now = i * 2;
      manager.applyDamage(same, round('harrow', 'chest', at((i % 2) * 0.02, 0)));
      expect(same.char.torsoTrauma!.opened).toBe(i === 3);
    }
    expect(same.char.torsoTrauma!.load).toBeGreaterThan(0);
    // Eight rounds, a hand's width and more apart: eight holes.
    for (let i = 0; i < 8; i++) manager.applyDamage(spread, round('harrow', 'chest', at((i % 4) * 0.13 - 0.2, i < 4 ? 0 : 0.14)));
    expect(spread.char.torsoTrauma!.opened).toBe(false);
    // Four of a pistol's blew him open before.
    for (let i = 0; i < 6; i++) manager.applyDamage(pistol, round('sprig'));
    expect(pistol.char.torsoTrauma!.opened).toBe(false);
    // Nothing left behind to shrink an execution's opening.
    expect(pistol.char.torsoTrauma!.load).toBeUndefined();
  });
});

it('carries the Frame kick through death as one whole-body throw above the normal fling limit', () => {
  const { manager, gore, spawn } = world();
  const fling = vi.fn(() => true);
  Object.assign(gore, { fling });
  const target = spawn('trooper');
  const dir = new THREE.Vector3(0, 0.45, -1).normalize();
  const hit = manager.applyDamage(target, {
    type: 'crush', source: 'frame_kick', point: target.center.clone(), dir, amount: 550, force: 2950, gib: false,
  });
  expect(hit.killed).toBe(true);
  expect(fling).toHaveBeenCalledOnce();
  expect(fling).toHaveBeenCalledWith(target.char, dir.clone().multiplyScalar(2950), 0.1, 56);
});

describe('a guest draws its own hit with nothing decided', () => {
  it('wounds at the size the host will, and takes no health, armour or life', () => {
    const host = world(), guest = world();
    const there = host.spawn('trooper'), here = guest.spawn('trooper');
    const real = { ...host.manager.applyDamage(there, round('harrow')) };
    const guess = { ...guest.manager.predictDamage(here, round('harrow')) };
    expect(guess.dealt).toBe(real.dealt);
    expect(guess.blocked).toBe(false);
    // The same wound, at the same severity.
    expect(guest.gore.wound.mock.calls[0]![2]).toBe(host.gore.wound.mock.calls[0]![2]);
    expect(guest.gore.wound.mock.calls[0]![2]).toBeCloseTo(real.dealt / there.maxHealth, 6);
    expect(there.health).toBe(there.maxHealth - real.dealt);
    expect(here.health).toBe(here.maxHealth);
    expect(here.alive).toBe(true);
    // The hit flash, the blood on the skin and the flinch are the same lines on both.
    expect(here.char.hitFlash).toHaveBeenCalledTimes(1);
    expect(here.char.setBloodiness).toHaveBeenCalledTimes(1);
    // Its own `enemy:hit`, so the shooter's score events and hit sounds work as in single player.
    expect(guest.events.hits).toHaveLength(1);
    expect(guest.events.hits[0]!.result.killed).toBe(false);
  });

  it('tells the shooter of a kill once: a later round into a body already reckoned dead is a round into a corpse', () => {
    const { manager, gore, events, spawn } = world();
    const e = spawn('husk');
    e.health = 20;
    const first = { ...manager.predictDamage(e, round('shotgun')) };
    expect(first.killSoon).toBe(true);
    e.owed += first.dealt;
    const second = { ...manager.predictDamage(e, round('shotgun')) };
    expect(second.doomed).toBe(true);
    expect(second.killSoon).toBeFalsy();
    // It still marks the body, and it is nobody's `enemy:hit` (no marker, no hit sound, no score event).
    expect(gore.wound).toHaveBeenCalledTimes(2);
    expect(events.hits).toHaveLength(1);
  });

  it('never kills, cuts or bursts what the host has not: a round that would is only a guess for the shooter', () => {
    const { manager, gore, events, spawn } = world();
    const e = spawn('husk');
    e.health = 10;
    const res = manager.predictDamage(e, round('judge'));
    expect(res.killed).toBe(false);
    expect(res.killSoon).toBe(true);
    expect(e.alive).toBe(true);
    expect(e.health).toBe(10);
    expect(events.kills).toBe(0);
    // A limb's pool run out here cuts nothing: the limb comes off when the host says.
    for (let i = 0; i < 40; i++) manager.predictDamage(e, round('shotgun', 'armL', { bone: B.upperArmL }));
    expect(gore.sever).not.toHaveBeenCalled();
    for (const death of [gore.ragdoll, gore.collapse, gore.headshot, gore.gib, gore.slice]) expect(death).not.toHaveBeenCalled();
    expect(events.severs).toHaveLength(0);
  });

  it('guesses the kill from the health last heard less its own hits still unanswered, and never for a boss', () => {
    const { manager, spawn } = world();
    const e = spawn('husk');
    e.health = 100;
    expect(manager.predictDamage(e, round('smg')).killSoon).toBe(false);
    e.owed = 80;
    expect(manager.predictDamage(e, round('smg')).killSoon).toBe(true);
    // The rest of a blast on a body already reckoned dead: the kill was told once.
    e.owed = 120;
    const rest = manager.predictDamage(e, round('smg'));
    expect(rest.killSoon).toBeFalsy();
    expect(rest.doomed).toBe(true);
    e.owed = 80;
    e.isBoss = true;
    expect(manager.predictDamage(e, round('smg')).killSoon).toBe(false);
  });

  it('is stopped by the plate the host will stop it with, and wears its own copy of it', () => {
    const { manager, gore, sounds, spawn } = world();
    const e = spawn('brute');
    const armour = e.armor;
    const res = manager.predictDamage(e, round('rivet'));
    expect(res.blocked).toBe(true);
    expect(res.armour).toBe('stopped');
    expect(manager.model.found.stop).toBe('plate');
    expect(gore.wound).not.toHaveBeenCalled();
    // The armour number is the host's; the plate here is this machine's guess, and breaks off when it wears through.
    expect(e.armor).toBe(armour);
    const plate = e.plates[manager.model.found.plate]!;
    for (let i = 0; i < 60 && plate.hp > 0; i++) manager.predictDamage(e, round('rivet'));
    expect(plate.hp).toBeLessThanOrEqual(0);
    expect(sounds).toContain('armor_plate_off');
  });

  it('uses the struck plate rather than blocking the entire chest region', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('brute');
    const plate = e.plates.findIndex(p => p.spec.bone === B.chest && p.spec.facing === 'front');
    expect(plate).toBeGreaterThanOrEqual(0);
    const point = new THREE.Vector3();
    const normal = new THREE.Vector3(0, 0, 1);
    const blocked = manager.predictDamage(e, round('rivet', 'chest', { surface: { point, normal, part: plate, mask: 0 } }));
    expect(blocked.blocked).toBe(true);
    expect(gore.wound).not.toHaveBeenCalled();
    const cloth = manager.predictDamage(e, round('rivet', 'chest', { surface: { point, normal, part: -1, mask: 1 } }));
    expect(cloth.blocked).toBe(false);
    expect(gore.wound).toHaveBeenCalledOnce();
  });

  it('a helmet stun voices one personality groan instead of the grunt from an earlier pellet', () => {
    const { ctx, manager, sounds, spawn } = world();
    manager.tune({ healthPct: 100, damagePct: 100, helmetsFrom: 1 });
    const e = spawn('gunner');
    const s = new Soldier();
    s.e = e;
    s.voice = 2;
    enlist(e, s);
    const reactions = new Reactions(ctx, ctx.audio);
    try {
      manager.applyDamage(e, round('smg', 'chest', { amount: 2, force: 1 }));
      const d = round('smg', 'head', { amount: 2, force: 25 });
      d.surface = { point: d.point, normal: new THREE.Vector3(0, 0, 1), part: 0, mask: 0 };
      expect(manager.applyDamage(e, d)).toMatchObject({ blocked: true, helmet: true, headStun: true, killed: false });
      reactions.hitGrunts.flush();
      expect(sounds.filter(id => id.startsWith('agonal_') || id.startsWith('pain_'))).toEqual(['agonal_t4']);
    } finally {
      discharge(e);
    }
  });

  it('reacts on the frame of the hit: a round to the head that the body lives through puts it on the floor', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('husk');
    e.health = e.maxHealth = 5000;
    e.limbHp.set('head', 1e6);
    manager.predictDamage(e, round('smg', 'head'));
    expect(manager.model.found.level).toBe('felled');
    expect(gore.knockdown).toHaveBeenCalledTimes(1);
    expect(e.downed).toBe(true);
  });
});

describe('a guest is shown a hit the host decided', () => {
  it('cues the matching voice on a surviving head stagger or KO, excluding flinches and body staggers', () => {
    for (const [region, level, expected] of [
      ['head', 'stagger', true], ['head', 'felled', true], ['head', 'flinch', false], ['chest', 'stagger', false],
    ] as const) {
      const { ctx, manager, events, spawn } = world();
      const enemy = spawn('trooper');
      const stunned: boolean[] = [];
      ctx.events.on('enemy:pained', e => stunned.push(e.result.headStun === true));
      manager.showDamage(enemy, round('smg', region), told({ amount: 20, level, headshot: region === 'head' }), null);
      expect(stunned).toEqual([expected]);
      expect(events.hits).toHaveLength(0);
    }
  });

  it('wounds at the host\'s severity, with the host\'s headshot verdict, and tells nobody it was theirs', () => {
    const { manager, gore, events, spawn } = world();
    const e = spawn('trooper');
    const res = manager.showDamage(e, round('smg', 'head'), told({ amount: 37, headshot: true }), null);
    expect(gore.wound.mock.calls[0]![2]).toBeCloseTo(37 / e.maxHealth, 6);
    expect(res.dealt).toBe(37);
    expect(res.headshot).toBe(true);
    expect(e.health).toBe(e.maxHealth);
    // A teammate's hit is not this player's news: no hit marker sound, no score event.
    expect(events.hits).toHaveLength(0);
  });

  it('does what the host\'s body did: down when it went down, on its feet when it did not', () => {
    const felled = world(), flinched = world();
    const a = felled.spawn('husk'), b = flinched.spawn('husk');
    felled.manager.showDamage(a, round('smg'), told({ amount: 25, level: 'felled', strength: 0.6 }), null);
    expect(felled.gore.knockdown).toHaveBeenCalledTimes(1);
    // The same round to the head would floor it here: the host says it only flinched.
    flinched.manager.showDamage(b, round('smg', 'head'), told({ amount: 25, level: 'flinch', headshot: true }), null);
    expect(flinched.gore.knockdown).not.toHaveBeenCalled();
    expect(b.char.anim.flinch).toHaveBeenCalled();
  });

  it('a kick, a bowled body and a wall splat floor the copy only when the host\'s man went down (its floor may have been full)', () => {
    const kickHit = (source: string, amount: number, force: number): DamageInfo => ({
      amount, type: source === 'bodyBowl' ? 'crush' : 'melee', point: new THREE.Vector3(0, 1.1, -5.8), dir: new THREE.Vector3(0, 0.2, -1).normalize(),
      force, source, region: 'chest', bone: B.chest, severMult: 0,
    });
    for (const source of ['bodyBowl', 'kick', 'legSweep', 'wallSplat']) {
      // The host staggered him (its knockdown pool was full): this screen has room, and still keeps him up.
      const up = world();
      const a = up.spawn('trooper');
      up.manager.showDamage(a, kickHit(source, 5, 600), told({ amount: 5, level: 'flinch' }), null);
      expect(up.gore.knockdown, `${source} told flinch`).not.toHaveBeenCalled();
      // The host floored him: so does this screen.
      const down = world();
      const b = down.spawn('trooper');
      down.manager.showDamage(b, kickHit(source, 5, 600), told({ amount: 5, level: 'thrown', strength: 0.85 }), null);
      expect(down.gore.knockdown, `${source} told thrown`).toHaveBeenCalledTimes(1);
    }
  });

  it('shows a stopped round as stopped, and shoots the plate off when the host broke it', () => {
    const { manager, gore, sounds, spawn } = world();
    const e = spawn('brute');
    const res = manager.showDamage(e, round('rivet'), told({ amount: 30, stop: 'plate', armour: 'broken', plate: 0, broke: true }), null);
    expect(res.blocked).toBe(true);
    expect(res.armour).toBe('broken');
    expect(gore.wound).not.toHaveBeenCalled();
    expect(e.plates[0]!.hp).toBe(0);
    expect(sounds).toContain('armor_plate_off');
  });

  it('sizes what gore sizes by range from the shooter\'s eye, not the watcher\'s', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('trooper', -40);
    const eye = new THREE.Vector3(0, 1.6, -39);
    manager.showDamage(e, round('shotgun', 'chest', { point: new THREE.Vector3(0, 1.2, -39.8) }), told({ amount: 26 }), eye);
    const seen = gore.wound.mock.calls[0]![1];
    expect(seen.from).toBeDefined();
    expect(seen.from!.distanceTo(seen.point)).toBeLessThan(2);
    // The local player's own hit carries none: gore reads the local eye.
    manager.predictDamage(e, round('shotgun'));
    expect(gore.wound.mock.calls[1]![1].from).toBeUndefined();
  });

  it('cuts a limb through the model\'s own path: the sound, the scream, and what is left of the body read again', () => {
    const { manager, gore, sounds, events, spawn } = world();
    const e = spawn('trooper');
    manager.showSever(e, 'legL', round('shotgun', 'legL'), null, false);
    expect(gore.sever).toHaveBeenCalledTimes(1);
    expect(sounds).toContain('limb_sever');
    expect(e.maim.legs).toBe(1);
    expect(e.limbHp.has('legL')).toBe(false);
    // A teammate's cut is not this player's `enemy:severed`; the shooter's own is.
    expect(events.severs).toHaveLength(0);
    manager.showSever(e, 'legR', round('shotgun', 'legR'), null, true);
    expect(e.maim.legs).toBe(0);
    expect(events.severs).toHaveLength(1);
    // Twice told is once cut.
    manager.showSever(e, 'legR', round('shotgun', 'legR'), null, true);
    expect(gore.sever).toHaveBeenCalledTimes(2);
  });

  it.each(['survival', 'death'])('makes an observer’s paired cut after the wound and before %s is shown', outcome => {
    const { manager, gore, events, sounds, spawn } = world();
    const e = spawn('trooper');
    const hp = e.health;
    const shot = limbRound(e, B.handR, 0.6, 'ultramag');
    if (outcome === 'survival') {
      manager.showDamage(e, shot, told({ amount: 40, level: 'thrown', strength: 0.85, shownCut: 'handR' }), null);
      expect(e.health).toBe(hp);
      expect(gore.sever).toHaveBeenCalledBefore(gore.knockdown);
    } else {
      manager.replayDeath(e, shot, false, { blast: null, shatter: false, heavyHead: false, wound: 40, shownCut: 'handR' });
      expect(gore.sever).toHaveBeenCalledBefore(gore.ragdoll);
    }
    expect(gore.wound).toHaveBeenCalledOnce();
    expect(gore.wound).toHaveBeenCalledBefore(gore.sever);
    expect(gore.sever).toHaveBeenCalledOnce();
    expect(e.char.severed.has('handR')).toBe(true);
    expect(sounds.filter(id => id === 'limb_sever')).toHaveLength(1);
    expect(events).toEqual({ hits: [], kills: 0, severs: [] });
  });

  it('captures the guest’s local voice and skips generic dying audio only when the body actually seizes', () => {
    for (const active of [false, true]) {
      const { ctx, manager, spawn, events, sounds } = world();
      const enemy = spawn('trooper');
      const voice = vi.fn();
      ctx.events.on('enemy:deathVoice', voice);
      const state = new SeizeState({ kind: 'shock' }, false, () => 0.5);
      ctx.gore.seizure = char => active && char === enemy.char ? state : null;
      manager.replayDeath(enemy, round('smg', 'chest', { type: 'shock' }), false, { blast: null, shatter: false, heavyHead: false });
      expect(events.kills).toBe(0);
      expect(voice).toHaveBeenCalledWith(enemy);
      expect(sounds.includes('vox_dying_human')).toBe(!active);
    }
  });

  it('dies the death the host found: a frozen body shatters, a blast\'s roll is the host\'s, and nothing is cut on the way', () => {
    const shattered = world();
    const frozen = shattered.spawn('husk');
    shattered.manager.replayDeath(frozen, round('smg'), false, { blast: null, shatter: true, heavyHead: false });
    expect(shattered.gore.gib).toHaveBeenCalledTimes(1);
    expect(frozen.alive).toBe(false);
    expect(shattered.events.kills).toBe(0);

    const torn = world();
    const body = torn.spawn('trooper');
    torn.manager.replayDeath(body, { ...round('rocket'), type: 'explosive', bone: undefined }, false, { blast: 'waist', shatter: false, heavyHead: false });
    // The waist cut and the limbs a blast took came ahead of the death as cuts of their own: none is made here.
    expect(torn.gore.sever).not.toHaveBeenCalled();
    expect(torn.gore.ragdoll).toHaveBeenCalledTimes(1);

    // The killing round leaves its wound on the way, at the size the host found, as it does where the kill was decided.
    const marked = world();
    const shot = marked.spawn('trooper');
    marked.manager.replayDeath(shot, round('harrow'), false, { blast: null, shatter: false, heavyHead: false, wound: 60 });
    expect(marked.gore.wound).toHaveBeenCalledTimes(1);
    expect(marked.gore.wound.mock.calls[0]![2]).toBeCloseTo(60 / shot.maxHealth, 6);

    const burst = world();
    const head = burst.spawn('husk');
    burst.manager.replayDeath(head, round('smg', 'head', { amount: 20 }), false, { blast: null, shatter: false, heavyHead: true, headOutcome: 'hole' });
    expect(burst.gore.headshot.mock.calls[0]![3]).toBe('hole');
  });
});

describe('the deciding machine says what it found', () => {
  it('breaks an exposed visor bracket without scoring a hit on the wearer', () => {
    const { manager, spawn, gore } = world();
    const e = spawn('trooper');
    const visor = new THREE.Mesh();
    visor.name = BREAKAWAY_VISOR;
    e.char.attachProp(B.head, visor, true);
    const hp = e.health;
    const surface = { point: new THREE.Vector3(0.13, 0, 0), normal: new THREE.Vector3(0, 0, 1), part: -2, mask: 0 };
    const res = manager.applyDamage(e, round('smg', 'head', { surface }));
    expect(res).toMatchObject({ blocked: true, killed: false, headshot: false, dealt: 0, armour: 'broken' });
    expect(manager.model.found).toMatchObject({ stop: 'plate', plate: -1, broke: true });
    expect(e.health).toBe(hp);
    expect(gore.wound).not.toHaveBeenCalled();
  });

  it('records the amount, what stopped the round and what the body did, for the other screens', () => {
    const { manager, spawn } = world();
    const e = spawn('brute');
    manager.applyDamage(e, round('rivet'));
    expect(manager.model.found).toMatchObject({ stop: 'plate', armour: 'stopped', plate: 0, broke: false });
    const t = spawn('trooper');
    const res = manager.applyDamage(t, round('harrow'));
    expect(manager.model.found.stop).toBe('none');
    expect(manager.model.found.amount).toBe(res.dealt);
  });

  it('names a cut once, at the region it was made, however many regions it took', () => {
    const { manager, gore, events, spawn } = world();
    gore.sever.mockImplementation((char: CharacterInstance) => { lose(char, 'armL'); lose(char, 'forearmL'); return { regions: ['forearmL', 'armL'], stump: new THREE.Vector3() }; });
    const e = spawn('trooper');
    manager.model.sever(e, 'armL', round('shotgun', 'armL'), null);
    expect(events.severs.map(s => s.cut)).toEqual(['armL', undefined]);
  });

  it('single player is as it was: a kill is a kill, on the frame of the hit', () => {
    const { manager, gore, events, spawn } = world();
    const e = spawn('husk');
    const res = manager.applyDamage(e, round('judge', 'chest', { amount: 5000 }));
    expect(res.killed).toBe(true);
    expect(res.killSoon).toBeUndefined();
    expect(e.alive).toBe(false);
    expect(events.kills).toBe(1);
    expect(gore.wound.mock.calls[0]![1].from).toBeUndefined();
  });
});

describe('a tank that goes up inside a hit does not take the hit\'s own findings with it', () => {
  /** A blast that, like the real one, runs a bystander's hit through the model before it returns. */
  function blasts(w: ReturnType<typeof world>, bystander: ReturnType<ReturnType<typeof world>['spawn']>): { count: number } {
    const seen = { count: 0 };
    (w.ctx as { combat: unknown }).combat = {
      explode: (center: THREE.Vector3, spec: { damage: number; source: string }) => {
        seen.count++;
        w.manager.applyDamage(bystander, { amount: 1, type: 'bullet', point: center.clone(), dir: new THREE.Vector3(0, 0, -1), force: 0, source: spec.source, region: 'chest', bone: B.chest });
      },
    };
    return seen;
  }

  it('a head shot that kills a Bomber: the hit and the kill say what that round found, not what its blast did to the next man', () => {
    const w = world();
    const bomber = w.spawn('bomber');
    const brute = w.spawn('brute', -8);
    const seen = blasts(w, brute);
    const at = { hit: null as HitFacts | null, wound: -1 };
    w.ctx.events.on('enemy:hit', e => { if (e.enemy === bomber) at.hit = { ...w.manager.model.found }; });
    w.ctx.events.on('enemy:killed', e => { if (e.enemy === bomber) at.wound = w.manager.model.foundKill.wound ?? -1; });
    bomber.health = 5;
    const res = w.manager.applyDamage(bomber, round('harrow', 'head'));
    expect(res.killed).toBe(true);
    expect(seen.count).toBe(1);
    // The bystander's plate stopped its round inside the blast: that is the bystander's finding, not the Bomber's.
    expect(at.hit).toMatchObject({ stop: 'none', plate: -1, amount: res.dealt });
    expect(at.wound).toBe(res.dealt);
  });

  it('a round into the tank itself: the hit that goes out is that round\'s, with nothing found of the bystander', () => {
    const w = world();
    const bomber = w.spawn('bomber');
    const brute = w.spawn('brute', -8);
    const seen = blasts(w, brute);
    let hit: HitFacts | null = null;
    w.ctx.events.on('enemy:hit', e => { if (e.enemy === bomber) hit = { ...w.manager.model.found }; });
    const res = w.manager.applyDamage(bomber, round('harrow', 'chest'));
    expect(res.killed).toBe(true);
    expect(seen.count).toBe(1);
    expect(hit).toMatchObject({ stop: 'none', plate: -1, armour: undefined });
  });
});

describe('kill prediction: a guest starts a death it is sure of on the frame of the shot', () => {
  const sure = (manager: EnemyManager, on = true) => { (manager.model as unknown as { predictKills: boolean }).predictKills = on; };

  it('is off unless asked for: the result never says `sure`, and the body reacts as a living one', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('husk');
    e.health = 5;
    const res = manager.predictDamage(e, round('judge'));
    expect(res.killSoon).toBe(true);
    expect(res.sure).toBeUndefined();
    expect(gore.knockdown.mock.calls.every(call => (call as unknown[])[1] === undefined || (call as unknown as [unknown, { knockout?: boolean }])[1].knockout !== true)).toBe(true);
  });

  it('drops the body for dead when the hit is clearly over what it has left, and only then', () => {
    const { manager, gore, events, spawn } = world();
    sure(manager);
    const e = spawn('husk');
    const smg = WEAPONS.smg.damage;
    // Gore is handed one reused options object: whether a knockdown was a knock-out is read as it comes.
    const colds: boolean[] = [];
    (gore.knockdown as unknown as { mockImplementation(run: (char: unknown, o?: { knockout?: boolean }) => boolean): void })
      .mockImplementation((_char, o) => { colds.push(o?.knockout === true); return true; });
    // Plenty left: a hit, not a kill.
    e.health = e.maxHealth;
    expect(manager.predictDamage(e, round('smg')).sure).toBeUndefined();
    // A kill by the numbers, but by a hair: the marker says kill, the body waits for the host.
    e.health = smg - 1;
    const close = { ...manager.predictDamage(e, round('smg')) };
    expect(close.killSoon).toBe(true);
    expect(close.sure).toBeUndefined();
    // (Whatever a living body does about such a round, it is not knocked cold.)
    const cold = () => colds.filter(Boolean).length;
    expect(cold()).toBe(0);
    // Clearly dead: what is left is under the round by more than the margin. It goes down limp, now, and is not a corpse.
    const f = spawn('husk', -8);
    f.health = 2;
    const clear = { ...manager.predictDamage(f, round('smg')) };
    expect(clear.sure).toBe('fall');
    expect(cold()).toBe(1);
    expect(f.alive).toBe(true);
    expect(f.downed).toBe(true);
    expect(f.health).toBe(2);
    expect(events.kills).toBe(0);
    for (const death of [gore.ragdoll, gore.collapse, gore.headshot, gore.gib, gore.slice]) expect(death).not.toHaveBeenCalled();
  });

  it('counts its own hits still in the air: the round that takes the last of it is the one that drops it', () => {
    const { manager, spawn } = world();
    sure(manager);
    const e = spawn('husk');
    const smg = WEAPONS.smg.damage;
    e.health = smg * 2 + 2;
    expect(manager.predictDamage(e, round('smg')).sure).toBeUndefined();
    e.owed = smg;
    expect(manager.predictDamage(e, round('smg')).sure).toBeUndefined();
    e.owed = smg * 2;
    expect(manager.predictDamage(e, round('smg')).sure).toBe('fall');
  });

  it('plays the whole death itself only beyond doubt: three times what is left and half its health to spare, and never a blast', () => {
    const { manager, gore, spawn } = world();
    sure(manager);
    const e = spawn('husk');
    e.health = 4;
    const big = round('judge', 'chest', { amount: e.maxHealth });
    const res = { ...manager.predictDamage(e, big) };
    expect(res.sure).toBe('kill');
    // The model leaves the body standing for the caller's kill flow: no knockdown, no flinch of a living body.
    expect(gore.knockdown).not.toHaveBeenCalled();
    expect(e.char.anim.flinch).not.toHaveBeenCalled();
    // A rocket's own contact (area damage with no ring to roll): the death's kind is still not this machine's to pick, so
    // the body only drops.
    const f = spawn('husk', -8);
    f.health = 4;
    expect(manager.predictDamage(f, { ...big, type: 'explosive', region: undefined, bone: undefined, source: 'rocket' }).sure).toBe('fall');
    // A blast: the host rolls its ring, and the roll sets the damage. Nothing is started ahead of that.
    const g = spawn('husk', -10);
    g.health = 4;
    const blast = { ...manager.predictDamage(g, { ...big, type: 'explosive', region: undefined, bone: undefined, source: 'rocket', reach: 0.3, blastKind: 'rocket' }) };
    expect(blast.killSoon).toBe(true);
    expect(blast.sure).toBeUndefined();
  });

  it('is never sure of a death that is not plain arithmetic: a boss, a man with anatomy, armour in the way, a ward, frost, a tank, a drone', () => {
    const { manager, spawn } = world();
    sure(manager);
    const big = (e: { maxHealth: number }) => round('judge', 'chest', { amount: e.maxHealth * 2 });
    const boss = spawn('husk'); boss.health = 3; boss.isBoss = true;
    expect(manager.predictDamage(boss, big(boss)).sure).toBeUndefined();
    const warded = spawn('husk', -7); warded.health = 3; warded.ward = 50;
    expect(manager.predictDamage(warded, big(warded)).sure).toBeUndefined();
    const frozen = spawn('husk', -8); frozen.health = 3; frozen.frozen = 2;
    expect(manager.predictDamage(frozen, big(frozen)).sure).toBeUndefined();
    const shielded = spawn('husk', -9); shielded.health = 3; shielded.shield = true;
    expect(manager.predictDamage(shielded, big(shielded)).sure).toBeUndefined();
    const drone = spawn('drone', -10); drone.health = 1;
    expect(manager.predictDamage(drone, { ...big(drone), bone: 0 }).sure).toBeUndefined();
    const burner = spawn('burner', -11); burner.health = 1;
    expect(manager.predictDamage(burner, big(burner)).sure).toBeUndefined();
  });

  it('a head it is sure of bursts the way the host would burst it', () => {
    const host = world(), guest = world();
    sure(guest.manager);
    const there = host.spawn('husk'), here = guest.spawn('husk');
    there.health = here.health = 3;
    const shot = () => round('judge', 'head', { amount: there.maxHealth * 2 });
    host.manager.applyDamage(there, shot());
    const heavy = host.manager.model.foundKill.heavyHead;
    const res = { ...guest.manager.predictDamage(here, shot()) };
    expect(res.sure).toBe('kill');
    const told = guest.manager.model.guessKill(here, shot(), { blast: null, shatter: false, heavyHead: false, wound: 0 });
    expect(told).toMatchObject({ blast: null, shatter: false, heavyHead: heavy, wound: 0 });
    // The whole death, through the one kill flow: the same death the host picked.
    guest.manager.replayDeath(here, shot(), false, told, null);
    expect(here.alive).toBe(false);
    expect(guest.gore.headshot).toHaveBeenCalledTimes(host.gore.headshot.mock.calls.length);
    expect(guest.gore.ragdoll).toHaveBeenCalledTimes(host.gore.ragdoll.mock.calls.length);
    // Decided nothing: no kill event of this machine's own.
    expect(guest.events.kills).toBe(0);
  });

  it('the host\'s kill turns a body dropped for dead into the corpse where it lies', () => {
    const { manager, gore, events, spawn } = world();
    sure(manager);
    const e = spawn('husk');
    e.health = 2;
    expect(manager.predictDamage(e, round('smg')).sure).toBe('fall');
    expect(e.downed).toBe(true);
    manager.replayDeath(e, round('smg', 'chest', { force: 0.01 }), false, { blast: null, shatter: false, heavyHead: false, wound: 0 }, null);
    expect(e.alive).toBe(false);
    expect(gore.ragdoll).toHaveBeenCalledTimes(1);
    expect(gore.collapse).not.toHaveBeenCalled();
    expect(events.kills).toBe(0);
  });
});

describe('a guest and the host roll the same for the same hit', () => {
  /** How a body took `count` body hits of the same gun, one every `gap` seconds: each hit's reaction level, in order. */
  const levels = (w: ReturnType<typeof world>, guest: boolean, count: number, numbered: boolean, gun: keyof typeof WEAPONS = 'harrow') => {
    const e = w.spawn('trooper');
    e.health = e.maxHealth = 1e7;
    for (const region of [...e.limbHp.keys()]) e.limbHp.set(region, 1e9);
    const out: string[] = [];
    for (let i = 1; i <= count; i++) {
      const d = round(gun, i % 3 === 0 ? 'legL' : 'chest', numbered ? { claim: i } : {});
      if (guest) w.manager.predictDamage(e, d);
      else w.manager.applyDamage(e, d);
      out.push(w.manager.model.found.level);
      // The next hit meets it on its feet again, as a still target is after it gets up: this compares the rolls.
      e.downed = false; e.rising = 0; e.fallIn = 0; e.stagger = 0; e.reactAt = 0;
    }
    return out;
  };

  it('a hit with the guest\'s number on it does the same to the body on both machines, hit after hit', () => {
    // `knock` false: gore takes no body down, so each machine's own physics is out of it and only the rule is compared.
    const host = world(false), guest = world(false);
    const there = levels(host, false, 120, true), here = levels(guest, true, 120, true);
    expect(here).toEqual(there);
    // And it is not all one answer: the gun does knock them about.
    expect(new Set(there).size).toBeGreaterThan(1);
  });

  it('a hit with no number (single player, the host\'s own gun) is this machine\'s own dice, as it always was', () => {
    const a = levels(world(false), false, 120, false), b = levels(world(false), false, 120, false);
    expect(a).not.toEqual(b);
  });
});

describe('a copy of an enemy with more health than this page would have given it', () => {
  it('has limbs as whole as the host\'s: the pools follow the host\'s health, a fixed head pool does not', () => {
    const host = world(), guest = world();
    // The host's wave is deep (or its rules say double health): its enemy is made with three times the health.
    (host.manager as unknown as { tuning: { health: number } }).tuning.health = 3;
    const there = host.spawn('trooper'), here = guest.spawn('trooper');
    expect(there.maxHealth).toBeCloseTo(here.maxHealth * 3, 6);
    const whole = (e: typeof here) => poolStrengths(e, { legL: 0, legR: 0, armL: 0, armR: 0, trunk: 0, neck: 0 });
    expect(whole(there)).toMatchObject({ legL: 1, legR: 1, armL: 1, armR: 1 });
    // The snapshot's health alone, as it was: every limb reads a third gone (0.66), and worse the deeper the wave.
    const head = here.limbHp.get('head')!;
    const built = here.maxHealth;
    here.maxHealth = there.maxHealth;
    expect(whole(here).legL).toBeLessThan(0.7);
    // Fitted: the same as the host's, limb for limb and pool for pool.
    here.maxHealth = built;
    guest.manager.fitReplicaHealth(here, there.maxHealth);
    expect(here.maxHealth).toBe(there.maxHealth);
    expect(whole(here)).toMatchObject({ legL: 1, legR: 1, armL: 1, armR: 1 });
    for (const region of ['legL', 'shinR', 'armL', 'forearmR'] as const) expect(here.limbHp.get(region)).toBeCloseTo(there.limbHp.get(region)!, 6);
    expect(here.limbHp.get('head')).toBeCloseTo(there.limbHp.get('head')!, 6);
    expect(head).toBeGreaterThan(0);
    // The same health: nothing moves.
    const before = [...here.limbHp.values()];
    guest.manager.fitReplicaHealth(here, there.maxHealth);
    expect([...here.limbHp.values()]).toEqual(before);
  });

  it('has plates as strong as the host\'s: a plate is a share of the body\'s health, and is fitted with the limbs', () => {
    const host = world(), guest = world();
    (host.manager as unknown as { tuning: { health: number } }).tuning.health = 2;
    const there = host.spawn('brute'), here = guest.spawn('brute');
    expect(there.plates.length).toBeGreaterThan(0);
    // As it was: the copy's plates were cut from this page's idea of his health, half the host's.
    expect(here.plates[0]!.hp).toBeCloseTo(there.plates[0]!.hp / 2, 6);
    guest.manager.fitReplicaHealth(here, there.maxHealth);
    for (let i = 0; i < there.plates.length; i++) expect(here.plates[i]!.hp).toBeCloseTo(there.plates[i]!.hp, 6);
    expect(here.armor).toBeCloseTo(there.armor, 6);
  });
});

describe('a copy of a soldier whose rank this page rolled differently', () => {
  it('has the host\'s limb pools from the first state: spawn cuts them again after the rank, so the host\'s word on it moves nothing', () => {
    const host = world(), guest = world();
    const pools = (e: Enemy) => Object.fromEntries([...e.limbHp].map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
    // The Outpost commissions each from inside `spawn`: the host's man is a veteran (tougher), this page rolled him a conscript.
    const VETERAN = 1.35, CONSCRIPT = 0.8;
    const ranked = (w: typeof host, toughness: number) => {
      (w.manager as unknown as { outpost: unknown }).outpost = { onSpawn: (e: Enemy) => { e.maxHealth *= toughness; e.health = e.maxHealth; } };
      return w.spawn('trooper') as Enemy;
    };
    const there = ranked(host, VETERAN), here = ranked(guest, CONSCRIPT);
    guest.manager.fitReplicaHealth(here, there.maxHealth);
    expect(pools(here)).toEqual(pools(there));
    guest.manager.rerankReplica(here, CONSCRIPT, VETERAN);
    expect(pools(here)).toEqual(pools(there));
  });

  it('a kind born with plates has them cut before his rank too, and they follow', () => {
    const host = world(), guest = world();
    const there = host.spawn('brute'), here = guest.spawn('brute');
    const plates = there.plates.map(p => p.hp), armor = there.armor;
    there.maxHealth *= 1.35;
    guest.manager.fitReplicaHealth(here, there.maxHealth);
    guest.manager.rerankReplica(here, 1, 1.35);
    for (let i = 0; i < plates.length; i++) expect(here.plates[i]!.hp).toBeCloseTo(plates[i]!, 6);
    expect(here.armor).toBeCloseTo(armor, 6);
  });
});

describe('a guest is on the host\'s wave and counts what is left as the host does', () => {
  it('a copy made on a late wave is made with that wave\'s numbers once the manager is on the host\'s wave', () => {
    const host = world(), guest = world();
    host.manager.setWave(21); guest.manager.setWave(21);
    expect(guest.manager.level).toBe(21);
    const there = host.spawn('trooper'), here = guest.spawn('trooper');
    expect(here.maxHealth).toBe(there.maxHealth);
    expect(here.damageMul).toBe(there.damageMul);
    expect(here.damageMul).toBeCloseTo(2, 6);
    // As it was: the guest's manager never left wave 1.
    const stale = world();
    expect(stale.manager.level).toBe(1);
    expect(stale.spawn('trooper').damageMul).toBe(1);
  });

  it('takes the Crucible\'s rules as the numbers a spawn is made with', () => {
    const w = world();
    w.manager.tune({ healthPct: 200, damagePct: 150, helmetsFrom: 1 });
    const husk = w.spawn('husk'), gunner = w.spawn('gunner');
    const plain = world();
    expect(husk.maxHealth).toBe(plain.spawn('husk').maxHealth * 2);
    expect(husk.damageMul).toBe(1.5);
    // Helmets from wave 1: a Gunner wears one on the first wave. On the standard game he does not until wave 8.
    expect(gunner.plates).toHaveLength(1);
    expect(plain.spawn('gunner').plates).toHaveLength(0);
  });

  it('counts the host\'s queue and prisoners on top of the copies alive here, and for itself when alone', () => {
    const w = world();
    w.spawn('husk'); w.spawn('husk');
    w.manager.queued = 5;
    expect(w.manager.remaining).toBe(7);
    // A guest: nothing is ever queued on its page; the host has 30 more to come.
    w.manager.queued = 0;
    w.manager.hostMore = 30;
    expect(w.manager.remaining).toBe(32);
    w.manager.hostMore = -5;
    expect(w.manager.remaining).toBe(0);
    // A new run counts for itself until it is told again.
    w.manager.reset();
    expect(w.manager.hostMore).toBeNull();
    expect(w.manager.remaining).toBe(0);
  });

  it('qualifies for a burst on 2+ shotgun pellets, 7.62 mm Trommel, and Gimlet, while a single stray pellet leaves a hole', () => {
    const stray = world();
    const a = stray.spawn('trooper'); a.health = 1;
    stray.gore.headPellets.mockReturnValue(1);
    stray.manager.applyDamage(a, round('shotgun', 'head', { amount: 28 }));
    expect(stray.gore.headshot.mock.calls[0]![3]).toBe('hole');

    const pair = world();
    const b = pair.spawn('trooper'); b.health = 1;
    pair.gore.headPellets.mockReturnValue(2);
    pair.manager.applyDamage(b, round('shotgun', 'head', { amount: 28 }));
    expect(pair.manager.model.foundKill.heavyHead).toBe(true);

    const trommel = world();
    const c = trommel.spawn('trooper'); c.health = 1;
    trommel.manager.applyDamage(c, round('buzzsaw', 'head', { amount: 32 }));
    expect(trommel.manager.model.foundKill.heavyHead).toBe(true);

    const gimlet = world();
    const d = gimlet.spawn('trooper'); d.health = 1;
    gimlet.manager.applyDamage(d, round('gimlet', 'head', { amount: 30 }));
    expect(gimlet.manager.model.foundKill.heavyHead).toBe(true);
  });
});

describe('a round through armour', () => {
  function target(helmet = false) {
    const w = world();
    if (helmet) w.manager.tune({ healthPct: 100, damagePct: 100, helmetsFrom: 1 });
    const e = w.spawn(helmet ? 'gunner' : 'brute');
    const plate = e.plates[0]!;
    const surface = { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 0, 1), part: 0, mask: 0 };
    plate.mesh.geometry.computeBoundingBox();
    const box = plate.mesh.geometry.boundingBox!;
    box.getCenter(surface.point);
    surface.point.z = box.max.z;
    const point = plate.mesh.localToWorld(surface.point.clone());
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(plate.mesh.matrixWorld);
    const shot = (extra: Partial<DamageInfo> = {}) => round('harrow', helmet ? 'head' : 'chest', { point, dir, surface, amount: 20, armour: 'heavy', ...extra });
    return { ...w, e, plate, shot };
  }

  it.each([
    { load: undefined, share: 0.5 }, { load: 'ap' as const, share: 0.75 }, { load: 'flechette' as const, share: 0.9 },
  ])('cuts an intact plate and sends just the $share share into flesh', ({ load, share }) => {
    const { manager, gore, e, plate, shot } = target();
    const d = shot({ load });
    const hp = e.health, armor = e.armor, metal = plate.hp;
    const result = manager.applyDamage(e, d);
    expect(result).toMatchObject({ blocked: false, armour: 'through', dealt: 20 * share });
    expect(e.health).toBeCloseTo(hp - 20 * share);
    expect(e.armor).toBeCloseTo(armor - 20);
    expect(plate.hp).toBeCloseTo(metal - 20);
    expect(metalSource(plate.mesh)).toBeDefined();
    expect(gore.wound).toHaveBeenCalledOnce();
    const [, flesh, severity] = gore.wound.mock.calls[0]!;
    expect(flesh.amount).toBeCloseTo(20 * share);
    expect(flesh.surface).toBe(d.surface);
    expect(flesh.point).toBe(d.point);
    expect(flesh.dir).toBe(d.dir);
    expect(severity).toBeCloseTo(result.dealt / e.maxHealth);
    expect(d.amount).toBe(20);
  });

  it.each([false, true])('pierces before launch and wounds before death, including a dart (%s)', dart => {
    const { manager, gore, e, plate, shot } = target();
    plate.hp = 5;
    e.health = 1;
    const seen: string[] = [];
    vi.spyOn(manager.debris, 'launch').mockImplementation(p => {
      expect(p).toBe(plate);
      expect(metalSource(p.mesh)).toBeDefined();
      seen.push('launch');
    });
    gore.wound.mockImplementation(() => { seen.push('wound'); return false; });
    const d = shot({ pierces: dart, armorPiercing: dart });
    const result = manager.applyDamage(e, d);
    expect(result).toMatchObject({ killed: true, blocked: false, armour: 'broken', dealt: dart ? 20 : 10 });
    expect(seen).toEqual(['launch', 'wound']);
    expect(manager.model.foundKill.transfer).toEqual({ plate: 0, broke: true, share: dart ? 1 : 0.5 });
    expect(gore.wound.mock.calls[0]![1].amount).toBe(dart ? 20 : 10);
  });

  it('leaves no hole or wound on a stop, even when it breaks the plate', () => {
    const { manager, gore, e, plate, shot } = target();
    const hp = e.health;
    const res = manager.applyDamage(e, shot({ armour: 'medium' }));
    expect(res).toMatchObject({ armour: 'broken', blocked: true });
    expect(metalSource(plate.mesh)).toBeUndefined();
    expect(e.health).toBe(hp);
    expect(gore.wound).not.toHaveBeenCalled();
    expect(manager.model.found.transfer).toBeUndefined();
  });

  it('a knee can break the plate and wound without drilling a bullet hole', () => {
    const { manager, gore, e, plate, shot } = target();
    const res = manager.applyDamage(e, shot({ type: 'melee', source: 'flyingKnee' }));
    expect(res).toMatchObject({ armour: 'broken', blocked: false });
    expect(metalSource(plate.mesh)).toBeUndefined();
    expect(gore.wound).toHaveBeenCalledOnce();
  });

  it('counts only pellets reaching the head and passes the volley on to the corpse', () => {
    const { manager, gore, e, plate, shot } = target(true);
    plate.hp = 100;
    e.health = 75;
    e.limbHp.set('head', 75);
    let pellets = 0;
    gore.headPellets.mockImplementation(() => ++pellets);
    const pellet = shot({ type: 'pellet', source: 'shotgun', amount: 22 });
    expect(manager.applyDamage(e, pellet).blocked).toBe(true);
    expect(manager.applyDamage(e, pellet).blocked).toBe(true);
    expect(pellets).toBe(0);
    expect(plate.hp).toBe(0);
    expect(manager.applyDamage(e, pellet).killed).toBe(false);
    expect(manager.applyDamage(e, pellet).killed).toBe(true);
    expect(pellets).toBe(2);
    expect(gore.wound).toHaveBeenCalledTimes(2);
    expect(manager.model.foundKill.heavyHead).toBe(true);
  });

  it('replays the plate, the scaled wound and the host’s burst once in order', () => {
    const { manager, gore, e, plate, shot } = target(true);
    const launch = vi.spyOn(manager.debris, 'launch').mockImplementation(() => {});
    const d = shot({ type: 'pellet', source: 'shotgun', amount: 32, load: 'ap' });
    manager.replayDeath(e, d, false, { wound: 48, blast: null, shatter: false, heavyHead: true, headOutcome: 'burst',
      transfer: { plate: 0, broke: true, share: 0.75 } });
    expect(metalSource(plate.mesh)).toBeDefined();
    expect(launch).toHaveBeenCalledOnce();
    expect(gore.wound).toHaveBeenCalledOnce();
    expect(gore.wound.mock.calls[0]![1].amount).toBe(24);
    expect(launch).toHaveBeenCalledBefore(gore.wound);
    expect(gore.wound).toHaveBeenCalledBefore(gore.headshot);
    expect(gore.headshot.mock.calls[0]![3]).toBe('burst');
    expect(gore.headPellets).toHaveBeenCalledOnce();
  });

  it('keeps a host stop even on a guest missing that piece', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('husk');
    const result = manager.showDamage(e, round('harrow'), told({ amount: 20, plate: 3, stop: 'plate', armour: 'broken', broke: true }), null);
    expect(result).toMatchObject({ blocked: true, armour: 'broken' });
    expect(gore.wound).not.toHaveBeenCalled();
  });

  it('uses the host’s transmitted fraction on a nonlethal replay without charging HP twice', () => {
    const { manager, gore, e, plate, shot } = target();
    const hp = e.health, armor = e.armor;
    manager.showDamage(e, shot(), told({ amount: 15, plate: 0, armour: 'through', transfer: { plate: 0, broke: false, share: 0.75 } }), null);
    expect(metalSource(plate.mesh)).toBeDefined();
    expect(gore.wound.mock.calls[0]![1].amount).toBe(15);
    expect(e.health).toBe(hp);
    expect(e.armor).toBe(armor);
  });

  it('keeps a guessed hole out of surviving metal and confirms it without a second wound', () => {
    const { manager, gore, e, plate, shot } = target();
    const d = shot({ claim: 54 });
    manager.predictDamage(e, d);
    expect(metalSource(plate.mesh)).toBeUndefined();
    manager.replayDeath(e, d, false, { wound: 0, blast: null, shatter: false, heavyHead: false,
      transfer: { plate: 0, broke: false, share: 0.5 } });
    expect(metalSource(plate.mesh)).toBeDefined();
    expect(gore.wound).toHaveBeenCalledOnce();
  });
});

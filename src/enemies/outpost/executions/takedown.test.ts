/**
 * Rear knife takedowns (Piece 1): eligibility, rear cone, range + fleeing velocity prediction, priority over standing
 * executions while preserving surrendered/cower/floor/downed, prompt & tap-F trigger, katana override & strict
 * alternation, rear placement (`findRearSpot`), `ragdollAt` split lifecycle & `GLIDE_TAKEDOWN`, `gunRoll` respecting
 * `turns`, stealth / witness 14 m LOS fear & quiet squad loss, `STYLE.takedown` (+150) & reward, and `knife.ts`
 * `gripRrev` + `ExecHands.own()` socket reset.
 */
import { RANKS } from '../rank';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../contracts/select';
import type { CharacterInstance, Ctx, RayHit } from '../../../core/contracts';
import type { EnemyId, KillEvent, ProgressionSystem } from '../../../core/gameplay';
import { noop } from '../../../core/stubs';
import { createProgression } from '../../../progression/index';
import { STYLE } from '../../../progression/data';
import { makeCtx } from '../../../sandbox/harness';
import { Kit } from '../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../weapons/viewmodels/kit/materials';
import { knifeDef } from '../../../weapons/viewmodels/models/knife';
import { ExecHands, wristFrame } from '../../../weapons/viewmodels/execution';
import { HANDS } from '../../../weapons/viewmodels/poses';
import type { Arm } from '../../../weapons/viewmodels/arms';
import { EnemyManager } from '../../EnemyManager';
import type { Outpost } from '../index';
import type { Soldier } from '../soldier';
import { FEAR, WITNESS_RANGE } from '../morale';
import { Executions, PROMPT_COLOR } from './index';
import { allowedScenes, pickScene } from './pick';
import { findRearSpot, type PlaceWorld, type Placement } from './place';
import { placeholder } from './placeholder';
import { SCENES } from './registry';
import {
  EXEC_IDS, GLIDE_TAKEDOWN, KATANA_IDS, TAKEDOWN_IDS, checkScene, isTakedownId,
  type ExecId, type ExecScene, type PickFacts,
} from './scene';
import {
  BODY_OF, TAKEDOWN_ANGLE_DEG, TAKEDOWN_REACH, TAKEDOWN_REACH_FLEE, TAKEDOWN_RISE, TAKEDOWN_RUN_SPEED,
  canTakedown, inTakedownReach, isMovingAwayFast, isTakedownRear, playerMay, type ManFacts,
} from './targets';
import { victimLine } from './voice';

const { stand } = vi.hoisted(() => ({
  stand: (name: string) => async () => {
    const { noop: stub } = await import('../../../core/stubs');
    return { [name]: class { constructor() { return stub(name); } } };
  },
}));
vi.mock('../../../progression/callins/manager', stand('CallInManager'));
vi.mock('../../../progression/pickups/pickups', stand('Pickups'));
vi.mock('../../../progression/pickups/pods', stand('DropPods'));
vi.mock('../../../progression/frost', stand('FrostNova'));

function baseMan(o: Partial<ManFacts> = {}): ManFacts {
  return {
    alive: true, id: 'trooper', isBoss: false, machine: false, scriptedNpc: false,
    pinned: false, carried: false, burning: false, nonHostile: false, headOn: true,
    goreDown: false, rising: false, airborne: false, healthFrac: 1, dazed: false,
    stagger: 0, injured: false, limbLost: false, surrendered: false, fate: 'none',
    released: false, cuffed: false, collared: false, corner: 'none', fake: null,
    mortal: false, floored: false, crawlingProne: false, morale: 'steady',
    attacking: false, executing: false, ...o,
  };
}

function makeCharacter(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  const anim = {
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(),
    getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim,
    hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(),
    isFractured: () => false, attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

function standInPlayer(ctx: { events: Ctx['events'] }) {
  const p = {
    position: new THREE.Vector3(0, 0, 5.6), eye: new THREE.Vector3(0, 1.62, 5.6), velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1), yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200,
    alive: true, state: 'ground', parked: false, grace: 0, grounded: true, sliding: false, wallRunning: false,
    speed: 0, crouched: false, interceptor: null as unknown,
    park(feet: THREE.Vector3) { p.parked = true; p.position.copy(feet); },
    unpark(g: number) { p.parked = false; p.grace = g; },
    carry(feet: THREE.Vector3) { if (!p.parked) return; p.position.copy(feet); p.eye.copy(feet); p.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { p.position.copy(at); p.eye.copy(at); p.eye.y += 1.62; },
    heal(n: number) { p.health = Math.min(p.maxHealth, p.health + n); },
    addArmor(n: number) { p.armor = Math.min(p.armorCap, p.armor + n); },
    takeDamage(d: { amount: number }) {
      if (p.parked || p.grace > 0) return;
      p.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  return p;
}

function makePhysics(wallTest?: (origin: THREE.Vector3, dir: THREE.Vector3, max: number) => boolean) {
  return {
    raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: RayHit) => {
      if (wallTest && wallTest(o, d, max)) {
        out.distance = max * 0.5;
        out.point.copy(o).addScaledVector(d, out.distance);
        return true;
      }
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: vi.fn(() => false),
    sweepCapsule: () => null,
    radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
  };
}

function stubMats(): VmMaterials {
  const std = new THREE.MeshStandardMaterial();
  return {
    hard: std,
    glass: std,
    decal: std,
    glow: () => new THREE.MeshBasicMaterial(),
    decalRegions: {},
  } as unknown as VmMaterials;
}

function standInHands(withKnife = false) {
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const arm = { bones: [bone(), bone(), bone(), bone()] };
  const knifeModel = withKnife ? knifeDef(new Kit(stubMats())).model : null;
  let knifeShown = false;
  const h = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0),
    own(on: boolean) { h.owns = on; if (!on) knifeShown = false; },
    setProp: vi.fn((id: string, _hand: string, show: boolean) => { if (id === 'knife') knifeShown = show; }),
    setHand: vi.fn((sideId: 'L' | 'R', contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3) => {
      const target = sideId === 'R' ? h.R : h.L;
      wristFrame(contact, palm, fingers, target.position, target.quaternion);
    }),
    solve: vi.fn(() => {
      if (knifeModel && knifeShown) {
        knifeModel.root.position.copy(h.R.position);
        knifeModel.root.quaternion.copy(h.R.quaternion);
      }
    }),
    propShown: (id: string) => id === 'knife' && knifeShown,
    prop: (id: string) => (id === 'knife' ? knifeModel : undefined),
    arm: () => arm,
  };
  return h;
}

let savedContract: ActiveContract;
beforeAll(() => {
  savedContract = { ...ACTIVE };
  Object.assign(ACTIVE, pickContract('outpost', null));
});
afterAll(() => {
  Object.assign(ACTIVE, savedContract);
});

function setupWorld(opts: { wallTest?: (o: THREE.Vector3, d: THREE.Vector3, max: number) => boolean; meleeKey?: string; weapon?: string; withKnife?: boolean } = {}) {
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false),
    downed: vi.fn((): unknown => null), handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(),
    headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
    fling: vi.fn(() => true), giveBack: vi.fn(() => true),
  };
  const physics = makePhysics(opts.wallTest);
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => makeCharacter(id) } as unknown as Ctx['characters'],
    audio: { play: vi.fn(), playOneOf: vi.fn(), startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  const player = standInPlayer(ctx);
  (ctx as { player: unknown }).player = player;
  const hands = standInHands(opts.withKnife);
  const weapons = {
    current: opts.weapon ?? 'smg',
    fitted: new Set<string>(),
    setHolstered: vi.fn(),
    meleeHold: null as unknown,
    grenadeCooking: false,
  };
  (ctx as { weapons: unknown }).weapons = weapons;
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  (ctx as { hud: unknown }).hud = hud;
  (ctx as { input: unknown }).input = { labelFor: (act: string) => (act === 'melee' ? (opts.meleeKey ?? 'F') : act.toUpperCase()) };
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  const w = (manager as unknown as { w: { now: number } }).w;

  const spawn = (id: EnemyId = 'trooper', where = new THREE.Vector3(0, 0, 4), yaw = Math.PI): Soldier => {
    const squad = o.muster(1, where.clone());
    const e = o.enlistInto(squad, id, where.clone())!;
    e.yaw = yaw;
    return o.soldierOf(e)!;
  };
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  return { ctx, manager, o, x, player, weapons, hands, hud, physics, spawn, frame, run, w };
}

describe('1. takedown eligibility & single-player gating', () => {
  it('accepts all standing non-excluded Outpost roles (including brute and riot) in fighting, patrolling, fleeing, mortal, hurt, and panic states', () => {
    for (const id of ['trooper', 'gunner', 'brute', 'rocketeer', 'sniper', 'riot', 'warden'] as EnemyId[]) {
      expect(canTakedown(baseMan({ id }))).toBe(true);
    }
    expect(canTakedown(baseMan({ fate: 'flee', morale: 'broken' }))).toBe(true);
    expect(canTakedown(baseMan({ mortal: true }))).toBe(true);
    expect(canTakedown(baseMan({ healthFrac: 0.25, dazed: true }))).toBe(true);
    expect(canTakedown(baseMan({ morale: 'panicked', attacking: false }))).toBe(true);
    expect(canTakedown(baseMan({ attacking: true }))).toBe(true);
    expect(canTakedown(baseMan({ burning: true }))).toBe(true);
  });

  it('rejects boss, machine, scriptedNpc, recruits, pinned, carried, headless, airborne, surrendered, cowering, floored, and downed', () => {
    const bad: Partial<ManFacts>[] = [
      { alive: false }, { isBoss: true }, { machine: true },
      { scriptedNpc: true }, { nonHostile: true }, { pinned: true },
      { carried: true }, { headOn: false }, { airborne: true }, { cuffed: true }, { collared: true },
      { released: true }, { executing: true }, { fake: 'pinned' },
      { surrendered: true, fate: 'surrender' }, { corner: 'cower' },
      { goreDown: true }, { rising: true }, { floored: true }, { crawlingProne: true },
    ];
    for (const patch of bad) expect(canTakedown(baseMan(patch))).toBe(false);
  });

  it('requires standing on ground in single-player; rejects crouched/sliding/airborne/parked/co-op/PvP', () => {
    expect(playerMay({ alive: true, state: 'ground', parked: false, blocked: false })).toBe(true);
    expect(playerMay({ alive: true, state: 'crouch', parked: false, blocked: false })).toBe(false);
    expect(playerMay({ alive: true, state: 'slide', parked: false, blocked: false })).toBe(false);
    expect(playerMay({ alive: true, state: 'air', parked: false, blocked: false })).toBe(false);
    expect(playerMay({ alive: true, state: 'ground', parked: true, blocked: false })).toBe(false);
    expect(playerMay({ alive: true, state: 'ground', parked: false, blocked: true })).toBe(false);

    const g = setupWorld();
    g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    (g.ctx as { coop?: unknown }).coop = { world: {} };
    g.run(0.2);
    expect(g.x.focused).toBeNull();
    (g.ctx as { coop?: unknown }).coop = undefined;
    (g.ctx as { pvp?: unknown }).pvp = { active: true };
    g.run(0.2);
    expect(g.x.focused).toBeNull();
  });
});

describe('2. rear cone geometry', () => {
  it(`accepts >= ${TAKEDOWN_ANGLE_DEG} deg from victim forward and rejects < ${TAKEDOWN_ANGLE_DEG} deg across yaws`, () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 3]) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const atDeg = (deg: number) => {
        const rad = (deg * Math.PI) / 180;
        return [fx * Math.cos(rad) + rx * Math.sin(rad), fz * Math.cos(rad) + rz * Math.sin(rad)] as const;
      };
      expect(isTakedownRear(yaw, ...atDeg(0))).toBe(false);
      expect(isTakedownRear(yaw, ...atDeg(90))).toBe(false);
      expect(isTakedownRear(yaw, ...atDeg(124))).toBe(false);
      expect(isTakedownRear(yaw, ...atDeg(125))).toBe(true);
      expect(isTakedownRear(yaw, ...atDeg(150))).toBe(true);
      expect(isTakedownRear(yaw, ...atDeg(180))).toBe(true);
    }
  });
});

describe('3. ranges, height, fleeing velocity prediction & LOS', () => {
  it('enforces 2.0 m standing/walking, 2.4 m fleeing/running with 0.15 s velocity prediction, and 0.5 m height', () => {
    const yaw = Math.PI; // facing -Z; player at +Z is straight behind (dx=0, dz=-dist)
    // Standing/walking
    expect(inTakedownReach(yaw, 'none', 0, 0, -TAKEDOWN_REACH, 1, 0, 0)).toBe(true);
    expect(inTakedownReach(yaw, 'none', 0, 0, -(TAKEDOWN_REACH + 0.05), 1, 0, 0)).toBe(false);
    // Walking away slowly (< TAKEDOWN_RUN_SPEED) stays at 2.0 m limit
    expect(isMovingAwayFast('none', 0, -(TAKEDOWN_RUN_SPEED - 0.3), 0, -2.2)).toBe(false);
    expect(inTakedownReach(yaw, 'none', 0, 0, -2.2, 1, 0, -(TAKEDOWN_RUN_SPEED - 0.3))).toBe(false);
    // Running away (>= TAKEDOWN_RUN_SPEED) or fate === 'flee' opens 2.4 m
    expect(isMovingAwayFast('flee', 0, -6, 0, -2.4)).toBe(true);
    expect(inTakedownReach(yaw, 'flee', 0, 0, -TAKEDOWN_REACH_FLEE, 1, 0, -6)).toBe(true);
    expect(inTakedownReach(yaw, 'none', 0, 0, -2.35, 1, 0, -3.5)).toBe(true);
    // Out-of-range fleeing (2.5 m stationary player) rejected
    expect(inTakedownReach(yaw, 'flee', 0, 0, -2.5, 1, 0, -6)).toBe(false);
    // Chasing player closing at 8 m/s on a 6 m/s fleeing soldier at 2.55 m: 0.15 s prediction puts relative gap at 2.25 m <= 2.4 m!
    expect(inTakedownReach(yaw, 'flee', 0, 0, -2.55, 1, 0, -6, 0, -8)).toBe(true);
    // Moving toward player never expands range
    expect(isMovingAwayFast('flee', 0, 6, 0, -2.2)).toBe(false);
    expect(inTakedownReach(yaw, 'flee', 0, 0, -2.2, 1, 0, 6)).toBe(false);
    // Height check
    expect(inTakedownReach(yaw, 'none', 0, TAKEDOWN_RISE, -1.5, 1)).toBe(true);
    expect(inTakedownReach(yaw, 'none', 0, TAKEDOWN_RISE + 0.05, -1.5, 1)).toBe(false);
  });

  it('rejects a back-facing target when a wall blocks LOS to his upper back', () => {
    const g = setupWorld({
      wallTest: (_o, d, max) => Math.abs(d.y) < 0.5 && max > 0.5,
    });
    g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    g.run(0.2);
    expect(g.x.focused).toBeNull();
  });
});

describe('4. priority rules & prompt / tap-F trigger', () => {
  it('prefers rear takedown over normal standing execution when behind a standing mortal/hurt/panic target, and falls back outside 2.0 m', () => {
    const g = setupWorld();
    const s = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    s.injuries.condition = 'mortal';
    // 1.6 m behind: takedown wins
    g.player.teleport(new THREE.Vector3(0, 0, 5.6));
    g.run(0.2);
    expect(g.x.focused).toBe(s);
    expect(g.x.promptPart(s)).toBe('Tap [F] to take down');

    // 2.3 m behind: outside 2.0 m standing takedown reach, inside 2.8 m normal execution reach -> normal Execute wins
    g.player.teleport(new THREE.Vector3(0, 0, 6.3));
    g.run(0.2);
    expect(g.x.focused).toBe(s);
    expect(g.x.promptPart(s)).toBe('[F] Execute');
  });

  it('keeps surrendered, cowering, and floored soldiers as normal executions even from behind', () => {
    const g = setupWorld();
    const p = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    p.squad.leave(p);
    p.fate = 'surrender';
    g.o.onSurrender(p);
    g.run(0.2);
    expect(g.x.focused).toBe(p);
    expect(g.x.promptPart(p)).toBe('[F] Execute');

    const g2 = setupWorld();
    const c = g2.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    c.corner = 'cower';
    g2.run(0.2);
    expect(g2.x.focused).toBe(c);
    expect(g2.x.promptPart(c)).toBe('[F] Execute');

    const g3 = setupWorld();
    const fl = g3.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    fl.injuries.floored = true;
    g3.player.pitch = -0.6;
    g3.player.forward.set(0, Math.sin(-0.6), -Math.cos(-0.6));
    g3.run(0.2);
    expect(g3.x.promptPart(fl)).not.toBe('Tap [F] to take down');
  });

  it('respects remapped melee key label and triggers instantly on tap-F with no slow-mo', () => {
    const g = setupWorld({ meleeKey: 'V' });
    const s = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    g.run(0.2);
    expect(g.x.promptPart(s)).toBe('Tap [V] to take down');
    const call = g.hud.follow.mock.calls.at(-1) as unknown as [THREE.Vector3, string, string];
    expect(call[1]).toBe('Tap [V] to take down');
    expect(call[2]).toBe(PROMPT_COLOR);
    expect(g.x.hold.offer()).toBe(true);
    expect(g.x.hold.begin()).toBe(true);
    expect(g.x.active).toBe(true);
    expect(isTakedownId(g.x.metrics.id)).toBe(true);
    expect(g.ctx.time.scale).toBe(1);
  });

  it('allows initiating a rear stealth takedown while crouched, while rejecting airborne/sliding/dashing', () => {
    const g = setupWorld();
    const s = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    g.player.state = 'crouch';
    g.player.crouched = true;
    g.run(0.2);
    expect(g.x.focused).toBe(s);
    expect(g.x.promptPart(s)).toBe('Tap [F] to take down');

    for (const bad of ['air', 'slide', 'dash'] as const) {
      g.player.state = bad;
      g.run(0.05);
      expect(g.x.focused).toBeNull();
    }

    g.player.state = 'crouch';
    g.run(0.1);
    expect(g.x.hold.begin()).toBe(true);
    expect(isTakedownId(g.x.metrics.id)).toBe(true);
  });
});

describe('5. scene contract, katana override & strict alternation (pick.ts)', () => {
  it('separates KATANA_IDS (14) and TAKEDOWN_IDS (3), and validates ragdollAt in checkScene', () => {
    expect(KATANA_IDS).toHaveLength(14);
    expect(KATANA_IDS).not.toContain('takedownStab');
    expect(KATANA_IDS).not.toContain('takedownSlit');
    expect(KATANA_IDS).not.toContain('takedownBrute');
    expect(TAKEDOWN_IDS).toEqual(['takedownStab', 'takedownBack', 'takedownSlit', 'takedownBrute']);
    expect(EXEC_IDS.filter(isTakedownId)).toEqual(TAKEDOWN_IDS);
    expect(BODY_OF.takedown).toBe('back');

    const sounds = { has: () => true } as unknown as ReadonlySet<string>;
    const ok = placeholder('takedownStab');
    expect(checkScene(ok, sounds)).toEqual([]);
    expect(checkScene({ ...ok, ragdollAt: ok.killAt - 0.1 }, sounds).join('\n')).toMatch(/before killAt/);
    expect(checkScene({ ...ok, ragdollAt: ok.length + 0.2 }, sounds).join('\n')).toMatch(/outside the scene/);
    // In the scene's tail (the player free, the man still the scene's until he falls: the katana disarm's kneel): fine.
    expect(checkScene({ ...ok, ragdollAt: ok.length + 0.2, tail: 0.3 }, sounds)).toEqual([]);
    expect(checkScene({ ...ok, ragdollAt: ok.length + 0.4, tail: 0.3 }, sounds).join('\n')).toMatch(/outside the scene and its tail/);
  });

  it('picks takedown scenes even with katana + swordEnergy equipped, and strictly alternates takedowns', () => {
    const facts: PickFacts = {
      body: 'back', state: 'takedown', headWhole: true, armR: true, armL: true,
      lane: true, weapon: 'sword', type: 'trooper', energy: true, armed: true,
    };
    const allowed = allowedScenes(SCENES, facts);
    expect(allowed.map(s => s.id)).toEqual(['takedownStab', 'takedownBack', 'takedownSlit']);

    for (const roll of [0, 0.25, 0.5, 0.99]) {
      for (const last of allowed) {
        const next = pickScene(allowed, facts, [last.id], null, roll);
        expect(allowed).toContain(next);
        expect(next?.id).not.toBe(last.id);
      }
    }

    // Live engine with katana + energy blade: picks takedown and forces run.energy = false.
    const g = setupWorld({ weapon: 'sword' });
    g.weapons.fitted.add('swordEnergy');
    const s = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    g.run(0.2);
    expect(g.x.hold.begin()).toBe(true);
    expect(isTakedownId(g.x.metrics.id)).toBe(true);
    expect((g.x as unknown as { lastRun: { energy: boolean } }).lastRun.energy).toBe(false);
    g.run(1.2);
    expect(s.e.alive).toBe(false);
  });
});

describe('6. placement (findRearSpot) & stationary victim', () => {
  const flatWorld = (blockedAt?: (feet: THREE.Vector3) => boolean): PlaceWorld => ({
    overlapCapsule: (center: THREE.Vector3) => (blockedAt ? blockedAt(new THREE.Vector3(center.x, center.y - 0.96, center.z)) : false),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: RayHit) => {
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    sweepCapsule: () => null,
  });

  it('places behind victim yaw with lateral right offset, aims at victim, and never slides victim', () => {
    const out: Placement = { spot: new THREE.Vector3(), victim: new THREE.Vector3(), yaw: 0 };
    const victim = new THREE.Vector3(0, 0, 4);
    const player = new THREE.Vector3(0, 0, 5.6);
    // Victim facing -Z (yaw = PI): straight behind is +Z, player's right = victim's right = +X.
    expect(findRearSpot(flatWorld(), victim, Math.PI, player, 0.6, 0.12, out)).toBe(true);
    expect(out.victim.distanceTo(victim)).toBe(0);
    expect(out.spot.x).toBeCloseTo(0.12, 5);
    expect(out.spot.z).toBeCloseTo(4.6, 5);
    // Player forward (-sin(yaw), -cos(yaw)) points toward victim.
    const fwd = new THREE.Vector3(-Math.sin(out.yaw), 0, -Math.cos(out.yaw));
    const toVictim = victim.clone().sub(out.spot).setY(0).normalize();
    expect(fwd.dot(toVictim)).toBeGreaterThan(0.999);
  });

  it('falls back within the rear cone when straight behind is blocked, and rejects when whole rear cone is blocked', () => {
    const out: Placement = { spot: new THREE.Vector3(), victim: new THREE.Vector3(), yaw: 0 };
    const victim = new THREE.Vector3(0, 0, 4);
    const player = new THREE.Vector3(0, 0, 5.6);
    // Block straight behind (|x| < 0.1)
    expect(findRearSpot(flatWorld(f => Math.abs(f.x) < 0.1), victim, Math.PI, player, 0.6, 0, out)).toBe(true);
    expect(Math.abs(out.spot.x)).toBeGreaterThan(0.1);
    expect(out.victim.distanceTo(victim)).toBe(0);
    // Block all spots
    expect(findRearSpot(flatWorld(() => true), victim, Math.PI, player, 0.6, 0, out)).toBe(false);
  });

  it('never turns or slides the victim during a rear takedown', () => {
    const g = setupWorld();
    const s = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    const startPos = s.e.position.clone();
    g.run(0.2);
    expect(g.x.startOn(s, 'takedownStab')).toBe(true);
    g.run(0.3);
    expect(s.e.position.distanceTo(startPos)).toBeLessThan(1e-6);
    expect(s.e.yaw).toBeCloseTo(Math.PI, 6);
  });
});

describe('7. ragdollAt split lifecycle, GLIDE_TAKEDOWN & gunRoll turns', () => {
  it('rewards & silences at killAt, keeps victim alive until ragdollAt, kills once at ragdollAt, and glides in 0.18 s', () => {
    const g = setupWorld();
    const custom: ExecScene = {
      ...placeholder('takedownStab'),
      placeholder: false,
      length: 1.2,
      killAt: 0.6,
      ragdollAt: 0.9,
      drawAt: 1.05,
    };
    g.x.scenes = [custom];
    const s = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    const silenceSpy = vi.spyOn(g.o.comms, 'silence');
    const execKills: { kind: string; takedown?: boolean }[] = [];
    let enemyKills = 0;
    g.ctx.events.on('enemy:killed', () => { enemyKills++; });
    g.ctx.events.on('execution:kill', e => { execKills.push({ kind: e.kind, takedown: e.takedown }); });

    g.run(0.15);
    expect(g.x.startOn(s, 'takedownStab')).toBe(true);
    const hp0 = g.player.health;
    const ar0 = g.player.armor;

    // Right past GLIDE_TAKEDOWN (0.18 s): player has reached stand spot.
    g.run(GLIDE_TAKEDOWN + 0.02);
    expect(g.x.metrics.standError).toBeLessThan(0.01);
    expect(g.player.health).toBe(hp0);
    expect(s.e.alive).toBe(true);

    // At t = 0.65 s (between killAt 0.60 and ragdollAt 0.90): rewarded once, silenced, still alive!
    g.run(0.45);
    expect(g.player.health).toBeGreaterThan(hp0);
    expect(g.player.armor).toBeGreaterThan(ar0);
    expect(silenceSpy).toHaveBeenCalledWith(s.e);
    expect(s.e.alive).toBe(true);
    expect(enemyKills).toBe(0);
    const hpAfterFatal = g.player.health;
    const arAfterFatal = g.player.armor;
    const feedCalls = g.hud.feed.mock.calls.map(c => c[0] as string);
    expect(feedCalls.some(msg => msg.startsWith('TAKEDOWN  +'))).toBe(true);

    // At t = 0.95 s (past ragdollAt 0.90): killed once, reward NOT doubled.
    g.run(0.3);
    expect(s.e.alive).toBe(false);
    expect(enemyKills).toBe(1);
    expect(execKills).toEqual([{ kind: 'takedownStab', takedown: true }]);
    expect(g.player.health).toBe(hpAfterFatal);
    expect(g.player.armor).toBe(arAfterFatal);
  });

  it('deals the kill without double-rewarding if aborted between killAt and ragdollAt', () => {
    const g = setupWorld();
    const custom: ExecScene = {
      ...placeholder('takedownSlit'),
      placeholder: false,
      length: 1.2,
      killAt: 0.5,
      ragdollAt: 0.9,
      drawAt: 1.05,
    };
    g.x.scenes = [custom];
    const s = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    g.run(0.15);
    expect(g.x.startOn(s, 'takedownSlit')).toBe(true);
    g.run(0.6); // past killAt, before ragdollAt
    const hp = g.player.health;
    const ar = g.player.armor;
    expect(s.e.alive).toBe(true);
    g.x.abort('test');
    expect(s.e.alive).toBe(false);
    expect(g.player.health).toBe(hp);
    expect(g.player.armor).toBe(ar);
  });

  it('gunRoll ignores deliberate twist inside scene.turns and measures twist outside turns', () => {
    const twistScene = (withTurns: boolean): ExecScene => ({
      ...placeholder('takedownStab'),
      placeholder: false,
      length: 0.9,
      killAt: 0.6,
      drawAt: 0.75,
      ...(withTurns ? { turns: [{ from: 0.2, to: 0.55 }] } : {}),
      right: [
        { t: 0, at: { view: [0.2, -0.7, -0.34] }, palm: [-1, 0, 0], fingers: [0, 0, -1], pose: HANDS.hilt },
        { t: 0.2, at: { view: [0.2, -0.2, -0.35] }, palm: [-1, 0, 0], fingers: [0, 0, -1], pose: HANDS.hilt },
        { t: 0.5, at: { view: [0.2, -0.2, -0.35] }, palm: [0, -1, 0], fingers: [0, 0, -1], pose: HANDS.hilt, ease: 'linear' },
        { t: 0.75, at: { view: [0.2, -0.7, -0.34] }, palm: [0, -1, 0], fingers: [0, 0, -1], pose: HANDS.open },
      ],
      props: [
        { t: 0.01, prop: 'knife', hand: 'R', show: true, socket: 'gripR' },
        { t: 0.75, prop: 'knife', hand: 'R', show: false },
      ],
    });

    const g1 = setupWorld({ withKnife: true });
    g1.x.scenes = [twistScene(false)];
    const s1 = g1.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    g1.run(0.15);
    expect(g1.x.startOn(s1, 'takedownStab')).toBe(true);
    g1.run(1.0);

    const g2 = setupWorld({ withKnife: true });
    g2.x.scenes = [twistScene(true)];
    const s2 = g2.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    g2.run(0.15);
    expect(g2.x.startOn(s2, 'takedownStab')).toBe(true);
    g2.run(1.0);

    expect(g1.x.metrics.gunRoll).toBeGreaterThan(50);
    expect(g2.x.metrics.gunRoll).toBeLessThan(15);
  });
});

describe('8. stealth, witness 14 m LOS fear & quiet squad loss', () => {
  it('mutes victimLine for takedowns', () => {
    const g = setupWorld();
    const s = g.spawn('trooper', new THREE.Vector3(0, 0, 4), Math.PI);
    const say = vi.spyOn(g.o.comms, 'say');
    const silence = vi.spyOn(g.o.comms, 'silence');
    victimLine(g.o, s, 'takedown');
    expect(silence).toHaveBeenCalledWith(s.e);
    expect(say).not.toHaveBeenCalled();
  });

  it('in stealth mode with no LOS witness within 14 m: 0 fear, no squad.onLoss, no lockdown, corpse registered', () => {
    // Wall blocks horizontal sightlines between victim (0,0,4) and witness at (8,0,4)
    const g = setupWorld({
      wallTest: (o, d, max) => Math.abs(d.x) > 0.5 && max > 2 && o.y > 1,
    });
    g.o.setStealthMode(true);
    const squad = g.o.muster(2, new THREE.Vector3(0, 0, 4));
    const vE = g.o.enlistInto(squad, 'trooper', new THREE.Vector3(0, 0, 4))!;
    const wE = g.o.enlistInto(squad, 'trooper', new THREE.Vector3(8, 0, 4))!;
    const farE = g.o.enlistInto(squad, 'trooper', new THREE.Vector3(0, 0, 4 - (WITNESS_RANGE + 4)))!;
    vE.yaw = Math.PI;
    const victim = g.o.soldierOf(vE)!;
    const blockedWitness = g.o.soldierOf(wE)!;
    const farSquadmate = g.o.soldierOf(farE)!;
    const onLoss = vi.spyOn(squad, 'onLoss');
    const registerCorpse = vi.spyOn(g.o.stealth, 'registerCorpse');
    const m1 = blockedWitness.morale;
    const m2 = farSquadmate.morale;

    g.run(0.15);
    expect(g.x.startOn(victim, 'takedownStab')).toBe(true);
    g.run(1.0);

    expect(vE.alive).toBe(false);
    expect(blockedWitness.witnessed).toBe(0);
    expect(blockedWitness.morale).toBe(m1);
    expect(farSquadmate.witnessed).toBe(0);
    expect(farSquadmate.morale).toBe(m2);
    expect(onLoss).not.toHaveBeenCalled();
    expect(g.o.stealth.lockdown).toBe(false);
    expect(registerCorpse).toHaveBeenCalledTimes(1);
  });

  it('frightens a witness within 14 m who HAS clear LOS during a takedown', () => {
    const g = setupWorld();
    g.o.setStealthMode(true);
    const squad = g.o.muster(2, new THREE.Vector3(0, 0, 4));
    const vE = g.o.enlistInto(squad, 'trooper', new THREE.Vector3(0, 0, 4))!;
    const wE = g.o.enlistInto(squad, 'trooper', new THREE.Vector3(8, 0, 4))!;
    vE.yaw = Math.PI;
    const victim = g.o.soldierOf(vE)!;
    const clearWitness = g.o.soldierOf(wE)!;
    // A regular, whatever the dice said: a man's rank decides how much of it frightens him, which this is not about.
    clearWitness.rank = 'regular';
    clearWitness.rankDef = RANKS.regular;
    const morale0 = clearWitness.morale;

    g.run(0.15);
    expect(g.x.startOn(victim, 'takedownSlit')).toBe(true);
    g.run(1.0);

    expect(clearWitness.witnessed).toBe(1);
    // The squad is his now, and that steadies him by 12 (squad.ts `onLoss`).
    expect(morale0 - clearWitness.morale + 12).toBeGreaterThanOrEqual(FEAR.execution);
  });
});

describe('9. score & STYLE.takedown (+150)', () => {
  it('awards TAKEDOWN (+150) for takedown kills and EXECUTED (+150) for normal executions', () => {
    expect(STYLE.takedown).toEqual({ label: 'TAKEDOWN', bonus: 150 });
    vi.stubGlobal('window', { addEventListener: () => undefined });
    const player = {
      modifiers: { speed: 1, invulnerable: false }, velocity: new THREE.Vector3(), grounded: true,
      eye: new THREE.Vector3(), position: new THREE.Vector3(), heal: () => undefined, alive: true, parked: true,
    };
    const weapons = { current: 'smg', modifiers: { shotLayers: [] as string[] }, refillMagazines: () => undefined, addAmmo: () => undefined };
    const ctx = makeCtx({
      player: player as unknown as Ctx['player'],
      weapons: weapons as unknown as Ctx['weapons'],
      waves: { phase: 'combat', wave: 1 } as unknown as Ctx['waves'],
      hud: noop('hud'), enemies: noop('enemies'), combat: noop('combat'), viewmodel: noop('viewmodel'), contracts: noop('contracts'),
    });
    const prog = createProgression(ctx) as ProgressionSystem & { init(): void; reset(): void };
    ctx.progression = prog;
    prog.init();
    prog.reset();
    const enemy = { uid: 7, id: 'trooper', score: 100, isBoss: false, center: new THREE.Vector3(), position: new THREE.Vector3(), alive: false };
    const scores: { points: number; reason: string }[] = [];
    ctx.events.on('score:gain', e => scores.push({ points: e.points, reason: e.reason }));

    ctx.events.emit('execution:kill', { enemy: enemy as never, kind: 'takedownStab', health: 12, armour: 10, takedown: true });
    ctx.events.emit('execution:kill', { enemy: enemy as never, kind: 'pistol', health: 12, armour: 10 });
    expect(scores).toEqual([
      { points: 150, reason: 'TAKEDOWN' },
      { points: 150, reason: 'EXECUTED' },
    ]);

    // Adrenaline still trips on execute_takedownStab kills.
    const kill = (source: string) => ctx.events.emit('enemy:killed', {
      enemy, damage: { source, type: 'melee', amount: 200 }, headshot: false, gibbed: false, sliced: false,
      severedCount: 0, playerAirborne: false, playerSliding: false, playerWallRunning: false, playerSpeed: 0, distance: 0.6, explosionId: null,
    } as unknown as KillEvent);
    for (let i = 0; i < 3; i++) kill('execute_takedownStab');
    expect(prog.isActive('adrenaline')).toBe(true);
  });
});

describe('10. knife gripRrev socket & ExecHands.own() reset', () => {
  it('authors gripRrev with blade out little-finger side (+X), cutting edge forward (-Z), and palm pressing handle (+X)', () => {
    const kit = new Kit(stubMats());
    const knife = knifeDef(kit).model;
    knife.root.updateMatrixWorld(true);
    const rev = knife.sockets.gripRrev;
    expect(rev).toBeDefined();

    // Transform knife model axes into hand space (inverse of socket quaternion).
    const invQ = rev!.quaternion.clone().invert();
    const bladeInHand = new THREE.Vector3(0, 0, -1).applyQuaternion(invQ);
    const edgeInHand = new THREE.Vector3(0, -1, 0).applyQuaternion(invQ);
    // Blade leaves the little-finger side (+X_hand).
    expect(bladeInHand.x).toBeGreaterThan(0.99);
    // Cutting edge faces forward along curled fingers (-Z_hand).
    expect(edgeInHand.z).toBeLessThan(-0.9);
    // Palm (-Y_hand) in model space points into the handle (+X_model from the -0.0135 contact slab).
    const palmInModel = new THREE.Vector3(0, -1, 0).applyQuaternion(rev!.quaternion);
    expect(palmInModel.x).toBeGreaterThan(0.9);
  });

  it('ExecHands.own() resets knife socket from gripRrev back to gripR', () => {
    const kit = new Kit(stubMats());
    const fakeArm = { mesh: { visible: true }, bones: [], solve: vi.fn() } as unknown as Arm;
    const hands = new ExecHands(
      kit, fakeArm, fakeArm,
      new THREE.Vector3(0.2, -0.2, 0), new THREE.Vector3(-0.2, -0.2, 0),
      new THREE.Vector3(0.4, -0.6, -0.2), new THREE.Vector3(-0.4, -0.6, -0.2),
    );
    expect(hands.propSocket('knife')).toBe('gripR');
    hands.setProp('knife', 'R', true, 'gripRrev');
    expect(hands.propSocket('knife')).toBe('gripRrev');
    hands.own(false);
    expect(hands.propSocket('knife')).toBe('gripR');
    hands.setProp('knife', 'R', true, 'gripRrev');
    hands.own(true);
    expect(hands.propSocket('knife')).toBe('gripR');
  });
});

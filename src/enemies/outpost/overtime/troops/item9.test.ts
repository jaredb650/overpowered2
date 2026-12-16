import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { humanoidRig, HumanoidBone as B } from '../../../../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, GameEvents, PhysicsSystem, RayHit } from '../../../../core/contracts';
import { EventBus } from '../../../../core/events';
import type { AiWorld } from '../../../aiWorld';
import { Enemy } from '../../../Enemy';
import type { EnemyManager } from '../../../EnemyManager';
import { TROOPS } from '../plan';
import { builderOf, isBuilt } from '../troops';
import {
  applyItem9PartDamage,
  buildItem9Body,
  canItem9See,
  classifyItem9Hit,
  createItem9State,
  damagedFlicker,
  deployPulseShield,
  isFrontalApproach,
  ITEM9_NUMBERS,
  ITEM9_SCALE,
  Item9System,
  partStateOf,
  setActiveItem9System,
  simulateItem9Cadence,
  simulateItem9Fight,
  stepItem9Shield,
  syncItem9Visuals,
} from './item9';

function makeMockCharacter(): CharacterInstance {
  const rig = humanoidRig('husk');
  const root = new THREE.Group();
  const bones: THREE.Bone[] = [];
  for (const b of rig.bones) {
    const bone = new THREE.Bone();
    bone.name = b.name;
    bone.position.set(b.offset[0], b.offset[1], b.offset[2]);
    if (b.parent >= 0) bones[b.parent]!.add(bone);
    else root.add(bone);
    bones.push(bone);
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.8, 0.3)) as unknown as THREE.SkinnedMesh;
  root.add(mesh);
  const props: { bone: number; object: THREE.Object3D; untilReset: boolean }[] = [];
  return {
    root,
    bones,
    rig,
    mesh,
    severed: new Set(),
    anim: { reset() {}, play() {}, update() {} } as unknown as CharacterInstance['anim'],
    attachProp(bone: number, obj: THREE.Object3D, untilReset = true) {
      bones[bone]?.add(obj);
      props.push({ bone, object: obj, untilReset });
    },
    release() {},
  } as unknown as CharacterInstance;
}

function makeMockEnv() {
  const events = new EventBus<GameEvents>();
  const projectiles: {
    live: boolean;
    team: 'player' | 'enemy';
    kind: string;
    explosive: boolean;
    position: THREE.Vector3;
    velocity: THREE.Vector3;
  }[] = [];

  const ctx = {
    events,
    time: { elapsed: 0, dt: 0.016, realDt: 0.016, slowmo: 1 },
    player: {
      position: new THREE.Vector3(0, 0, 0),
      eye: new THREE.Vector3(0, 1.65, 0),
      forward: new THREE.Vector3(0, 0, 1),
      velocity: new THREE.Vector3(),
      alive: true,
      takeDamage: vi.fn(),
      launch: vi.fn(),
    },
    audio: { play: vi.fn(), loop: vi.fn() },
    fx: {
      sparks: vi.fn(),
      smoke: vi.fn(),
      muzzleFlash: vi.fn(),
      beam: vi.fn(), ring: vi.fn(), dust: vi.fn(),
      embers: vi.fn(),
    },
    physics: {
      raycast: vi.fn(() => null),
    },
    combat: {
      spawnProjectile: vi.fn(),
      projectiles: { all: projectiles },
    },
    world: {
      nav: { groundHeight: () => 0, nearest: () => false },
    },
  } as unknown as Ctx;

  let uidSeq = 1;
  const alive: Enemy[] = [];
  const manager = {
    alive,
    spawn(_id: string, at: THREE.Vector3) {
      const e = new Enemy();
      e.uid = uidSeq++;
      e.id = 'husk';
      e.alive = true;
      e.position.copy(at);
      e.center.copy(at).setY(at.y + 1.38);
      e.char = makeMockCharacter();
      alive.push(e);
      return e;
    },
  } as unknown as EnemyManager;

  const sys = new Item9System(ctx, manager);
  setActiveItem9System(sys);
  return { ctx, events, manager, sys, projectiles, alive };
}

function makeWallPhysics(wallXs: readonly number[], wallHalfThick = 0.25): Pick<PhysicsSystem, 'raycast'> {
  return {
    raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RayHit | null {
      // Sorted X-planes for simple box slabs along X
      let bestDist = Infinity;
      let hitNormalX = 0;
      for (const wx of wallXs) {
        const minX = wx - wallHalfThick;
        const maxX = wx + wallHalfThick;
        if (origin.x >= minX && origin.x <= maxX) {
          // Inside slab -> Rapier returns distance === 0
          return {
            point: origin.clone(),
            normal: new THREE.Vector3(-Math.sign(dir.x) || 1, 0, 0),
            distance: 0,
            surface: 'concrete',
            collider: null,
          };
        }
        if (Math.abs(dir.x) < 1e-6) continue;
        const entryX = dir.x > 0 ? minX : maxX;
        const t = (entryX - origin.x) / dir.x;
        if (t > 0 && t <= maxDist && t < bestDist) {
          bestDist = t;
          hitNormalX = dir.x > 0 ? -1 : 1;
        }
      }
      if (!Number.isFinite(bestDist)) return null;
      return {
        point: origin.clone().addScaledVector(dir, bestDist),
        normal: new THREE.Vector3(hitNormalX, 0, 0),
        distance: bestDist,
        surface: 'concrete',
        collider: null,
      };
    },
  };
}

describe('Stage 3F — Item 9, the Cyborg', () => {
  it('matches exact TROOPS.item9 numbers, 5 part health pools, and light states', () => {
    const s = createItem9State();
    expect(s.parts.leftArm.maxHp).toBe(180);
    expect(s.parts.rightArm.maxHp).toBe(180);
    expect(s.parts.legs.maxHp).toBe(220);
    expect(s.parts.head.maxHp).toBe(150);
    expect(s.parts.core.maxHp).toBe(250);
    expect(ITEM9_NUMBERS.shieldSeconds).toBe(1.5);
    expect(ITEM9_NUMBERS.shieldRecharge).toBe(4);
    expect(ITEM9_NUMBERS.burst).toBe(3);
    expect(ITEM9_NUMBERS.leap).toBe(12);
    expect(ITEM9_NUMBERS.wallsSeen).toBe(1);
    expect(ITEM9_NUMBERS.coreOpensAfter).toBe(1);
    expect(TROOPS.item9.slowMoOnDeath).toBe(false);
    expect(TROOPS.item9.capture.allowed).toBe(false);

    // Light readout transitions: working (>50%) -> damaged (<=50%) -> destroyed (0)
    expect(partStateOf(180, 180)).toBe('working');
    expect(partStateOf(91, 180)).toBe('working');
    expect(partStateOf(90, 180)).toBe('damaged');
    expect(partStateOf(1, 180)).toBe('damaged');
    expect(partStateOf(0, 180)).toBe('destroyed');
  });

  it('armoured core takes 0 damage across 100 hits while all 4 limbs are intact, then opens after 1 limb breaks', () => {
    const s = createItem9State();
    let totalDealt = 0;
    for (let i = 0; i < 100; i++) {
      const res = applyItem9PartDamage(s, 'core', 40);
      totalDealt += res.dealt;
      expect(res.blocked).toBe(true);
      expect(res.reason).toBe('coreLocked');
    }
    expect(totalDealt).toBe(0);
    expect(s.parts.core.hp).toBe(250);
    expect(s.coreOpen).toBe(false);
    expect(s.alive).toBe(true);

    // Front torso steel armour also takes 0 damage
    const chestHit = applyItem9PartDamage(s, 'armour', 100);
    expect(chestHit.dealt).toBe(0);
    expect(chestHit.reason).toBe('armour');

    // Damage head below 50% -> transitions to 'damaged', core still closed
    const headDmg = applyItem9PartDamage(s, 'head', 80);
    expect(headDmg.transitions).toEqual([{ part: 'head', from: 'working', to: 'damaged' }]);
    expect(s.coreOpen).toBe(false);

    // Destroy head (1st limb destroyed) -> opens back core!
    const headBreak = applyItem9PartDamage(s, 'head', 80);
    expect(headBreak.transitions).toEqual([{ part: 'head', from: 'damaged', to: 'destroyed' }]);
    expect(headBreak.coreJustOpened).toBe(true);
    expect(s.coreOpen).toBe(true);
    expect(s.alive).toBe(true);

    // Now core takes full damage and destroying it kills Item 9
    const coreHalf = applyItem9PartDamage(s, 'core', 130);
    expect(coreHalf.blocked).toBe(false);
    expect(coreHalf.dealt).toBe(130);
    expect(coreHalf.transitions).toEqual([{ part: 'core', from: 'working', to: 'damaged' }]);
    expect(s.alive).toBe(true);

    const coreKill = applyItem9PartDamage(s, 'core', 130);
    expect(coreKill.killed).toBe(true);
    expect(s.alive).toBe(false);
    expect(s.parts.core.state).toBe('destroyed');
  });

  it('also kills Item 9 if all 4 limbs are destroyed even without shooting his core', () => {
    const s = createItem9State();
    applyItem9PartDamage(s, 'leftArm', 180);
    expect(s.alive).toBe(true);
    applyItem9PartDamage(s, 'rightArm', 180);
    expect(s.alive).toBe(true);
    applyItem9PartDamage(s, 'legs', 220);
    expect(s.alive).toBe(true);
    const last = applyItem9PartDamage(s, 'head', 150);
    expect(last.killed).toBe(true);
    expect(s.alive).toBe(false);
  });

  it('leftArm pulse shield blocks frontal explosives for 1.5 s, recharges for 4.0 s, and vanishes when leftArm breaks', () => {
    const s = createItem9State();

    // First frontal rocket triggers the pulse shield and is blocked for 0 damage
    const r1 = applyItem9PartDamage(s, 'leftArm', 120, { explosive: true, frontal: true });
    expect(r1.blocked).toBe(true);
    expect(r1.reason).toBe('pulseShield');
    expect(r1.shieldTriggered).toBe(true);
    expect(s.shieldActive).toBeCloseTo(1.5, 4);
    expect(s.parts.leftArm.hp).toBe(180);

    // Second frontal rocket 1.0 s later is still blocked by the active shield
    stepItem9Shield(s, 1.0);
    expect(s.shieldActive).toBeCloseTo(0.5, 4);
    const r2 = applyItem9PartDamage(s, 'legs', 120, { explosive: true, frontal: true });
    expect(r2.blocked).toBe(true);
    expect(r2.reason).toBe('pulseShield');
    expect(r2.shieldTriggered).toBe(false);

    // After another 0.6 s (total 1.6 s > 1.5 s), shield drops and enters 4.0 s recharge (3.9 s left)
    stepItem9Shield(s, 0.6);
    expect(s.shieldActive).toBe(0);
    expect(s.shieldCooldown).toBeCloseTo(3.9, 4);

    // While recharging, a frontal rocket IS NOT blocked and deals full damage
    const r3 = applyItem9PartDamage(s, 'legs', 60, { explosive: true, frontal: true });
    expect(r3.blocked).toBe(false);
    expect(r3.dealt).toBe(60);

    // Wait out the full 4.0 s recharge -> shield is ready again
    stepItem9Shield(s, 4.0);
    expect(s.shieldCooldown).toBe(0);
    expect(deployPulseShield(s)).toBe(true);
    expect(s.shieldActive).toBeCloseTo(1.5, 4);

    // Destroying leftArm immediately kills the pulse shield permanently
    const armBreak = applyItem9PartDamage(s, 'leftArm', 180, { explosive: false, frontal: true });
    expect(armBreak.transitions.some(t => t.part === 'leftArm' && t.to === 'destroyed')).toBe(true);
    expect(s.shieldActive).toBe(0);
    expect(deployPulseShield(s)).toBe(false);

    // Frontal rocket now hits cleanly even with 0 cooldown
    const r4 = applyItem9PartDamage(s, 'legs', 80, { explosive: true, frontal: true });
    expect(r4.blocked).toBe(false);
    expect(r4.dealt).toBe(80);
  });

  it('classifies torso hits into armoured front vs back-mounted core accurately', () => {
    const pos = new THREE.Vector3(0, 0, 0);
    const yaw = 0; // Facing +Z
    expect(classifyItem9Hit('head', new THREE.Vector3(0, 1.9, 0.05), new THREE.Vector3(0, 0, -1), pos, yaw)).toBe('head');
    expect(classifyItem9Hit('armL', undefined, undefined, pos, yaw)).toBe('leftArm');
    expect(classifyItem9Hit('forearmR', undefined, undefined, pos, yaw)).toBe('rightArm');
    expect(classifyItem9Hit('shinL', undefined, undefined, pos, yaw)).toBe('legs');

    // Front chest hit (+Z point, shot coming from +Z toward -Z) -> 'armour'
    expect(classifyItem9Hit('chest', new THREE.Vector3(0, 1.35, 0.14), new THREE.Vector3(0, 0, -1), pos, yaw)).toBe('armour');
    // Back chest hit (-Z point, shot coming from -Z toward +Z) -> 'core'
    expect(classifyItem9Hit('chest', new THREE.Vector3(0, 1.35, -0.16), new THREE.Vector3(0, 0, 1), pos, yaw)).toBe('core');

    // Frontal approach helper
    expect(isFrontalApproach(pos, yaw, new THREE.Vector3(0, 1, 8))).toBe(true);
    expect(isFrontalApproach(pos, yaw, new THREE.Vector3(0, 1, -8))).toBe(false);
  });

  it('head optical sensor tracks through 1 wall, is blocked by 2 walls, and goes blind when destroyed', () => {
    const eye = new THREE.Vector3(0, 1.9, 0);
    const target = new THREE.Vector3(16, 1.6, 0);

    const openWorld = makeWallPhysics([]);
    expect(canItem9See(eye, target, openWorld, true).sees).toBe(true);

    const oneWall = makeWallPhysics([8]);
    const r1 = canItem9See(eye, target, oneWall, true);
    expect(r1.sees).toBe(true);
    expect(r1.walls).toBe(1);

    const twoWalls = makeWallPhysics([5, 11]);
    const r2 = canItem9See(eye, target, twoWalls, true);
    expect(r2.sees).toBe(false);

    // Head destroyed -> blind even in open air (must hunt by sound only)
    const rBlind = canItem9See(eye, target, openWorld, false);
    expect(rBlind.sees).toBe(false);
  });

  it('over 200 simulated runs of rounds 15–30, Item 9 averages 3 to 4 appearances, never twice, never on machine/boss rounds', () => {
    const sim = simulateItem9Cadence(200, 9001);
    expect(sim.averageAppearances).toBeGreaterThanOrEqual(3.0);
    expect(sim.averageAppearances).toBeLessThanOrEqual(4.0);
    expect(sim.preRound15Appearances).toBe(0);
    expect(sim.machineOrBossAppearances).toBe(0);
    expect(sim.doubleInSameRound).toBe(0);
  });

  it('combat balance: Round-15 kit shooting limbs -> core kills in 12–30 s; chest-only bot fails to kill in 60 s', () => {
    const smart = simulateItem9Fight('limbs_then_core', { weaponId: 'smg', seed: 9015 });
    expect(smart.killed).toBe(true);
    expect(smart.coreOpenAt).not.toBeNull();
    expect(smart.seconds).toBeGreaterThanOrEqual(ITEM9_NUMBERS.killMin);
    expect(smart.seconds).toBeLessThanOrEqual(ITEM9_NUMBERS.killMax);

    // Also verify across another limb target (`rightArm`)
    const armSim = simulateItem9Fight('limbs_then_core', { weaponId: 'smg', targetLimb: 'rightArm', seed: 9042 });
    expect(armSim.killed).toBe(true);
    expect(armSim.seconds).toBeGreaterThanOrEqual(ITEM9_NUMBERS.killMin);
    expect(armSim.seconds).toBeLessThanOrEqual(ITEM9_NUMBERS.killMax);

    // Bot shooting ONLY armoured chest/core without breaking a limb does NOT kill him in 60 s
    const chestOnly = simulateItem9Fight('chest_only', { weaponId: 'smg', maxSeconds: ITEM9_NUMBERS.chestOnlySurvives, seed: 9099 });
    expect(chestOnly.killed).toBe(false);
    expect(chestOnly.seconds).toBeGreaterThanOrEqual(ITEM9_NUMBERS.chestOnlySurvives);
    expect(chestOnly.hitsLanded).toBe(0);
    expect(chestOnly.finalState.coreOpen).toBe(false);
    expect(chestOnly.finalState.parts.core.hp).toBe(250);
  });

  it('marks the final round ahead of a moving target and keeps that mark after a dodge', () => {
    const { ctx, sys } = makeMockEnv();
    const e = sys.spawn(new THREE.Vector3(0, 0, 10))!;
    const cannon = e.attacks.find(a => a.name === 'item9_cannon')!;
    const player = { chest: new THREE.Vector3(0, 1.3, 0), velocity: new THREE.Vector3(6, 0, 0), evasion: 0 };
    const w = { ctx, player } as unknown as AiWorld;
    e.dist = 10;
    e.damageMul = 1;
    e.attackWindup = cannon.windup;
    e.attackClock = 0.37;
    cannon.begin!(e, w);
    cannon.windupTick!(e, w, 0.01);
    const mark = e.aimPoint.clone();
    expect(mark.x).toBeGreaterThan(2);
    expect(ctx.fx.beam).toHaveBeenCalled();
    player.chest.x = -5;
    e.attackClock = e.attackWindup - 0.05;
    cannon.windupTick!(e, w, 0.01);
    expect(e.aimPoint).toEqual(mark);
    cannon.fire(e, w, 2);
    const round = vi.mocked(ctx.combat.spawnProjectile).mock.calls[0]![0];
    expect(round.damage).toBe(26);
    expect(round.velocity!.clone().normalize().dot(mark.sub(round.origin).normalize())).toBeCloseTo(1, 5);
    sys.damagePart(e, 'rightArm', 500);
    cannon.fire(e, w, 2);
    expect(ctx.combat.spawnProjectile).toHaveBeenCalledTimes(1);
    sys.reset();
  });

  it('a jumped landing leaves Item 9 unable to turn or attack for a full second', () => {
    const { ctx, sys } = makeMockEnv();
    const e = sys.spawn(new THREE.Vector3())!;
    const leap = e.attacks.find(a => a.name === 'item9_leap')!;
    const w = { ctx, player: ctx.player } as unknown as AiWorld;
    ctx.player.position.set(0, 1.3, 1);
    e.attackStage = 1;
    e.airborne = false;
    leap.activeTick!(e, w, 0.02);
    expect(ctx.player.takeDamage).not.toHaveBeenCalled();
    expect(sys.getUnit(e)!.overrun).toBeGreaterThan(1);
    e.behaviours[0]!.frame!(e, w, 0.02);
    expect([e.face, e.mode]).toEqual(['lock', 'hold']);
    expect(e.attacks.every(a => !a.requires!(e))).toBe(true);
    sys.update(1.2);
    expect(sys.getUnit(e)!.overrun).toBe(0);
    sys.reset();
  });

  it('live Item9System registers builder, emits Overtime/Item9Talk events, crawls on leg loss, and hunts by sound on head loss', () => {
    const { ctx, events, sys, projectiles } = makeMockEnv();
    expect(isBuilt('item9')).toBe(true);

    const troopEvents: { troop: string; state: string; id: number }[] = [];
    const limbEvents: { id: number; part: string; state: string }[] = [];
    const facts: { fact: string; on: boolean }[] = [];
    const comms: { speaker: string | null; text: string }[] = [];
    const cuts: { speaker: string | null | undefined }[] = [];

    events.on('overtime:troop', e => troopEvents.push(e));
    events.on('overtime:limb', e => limbEvents.push(e));
    events.on('overtime:fact', e => facts.push(e));
    events.on('comms:line', e => comms.push({ speaker: e.speaker, text: e.text }));
    events.on('comms:cut', e => cuts.push({ speaker: e.speaker }));

    const b = builderOf('item9')!;
    const e = b.arrive!(new THREE.Vector3(0, 0, 10), 'gate') as Enemy;
    expect(e).toBeTruthy();
    expect(e.isBoss).toBe(false); // No HUD health bar, no slow-mo on death!
    expect(sys.aliveCount).toBe(1);
    expect(e.char.root.scale.y).toBeCloseTo(ITEM9_SCALE.y, 4);
    expect(e.char.root.scale.x).toBeCloseTo(ITEM9_SCALE.x, 4);
    expect(e.char.mesh.visible).toBe(false);

    // Overtime cap: never spawns a second Item 9 while one is alive
    expect(b.arrive!(new THREE.Vector3(5, 0, 10), 'gate')).toBeNull();

    // Arrival events + fact
    expect(troopEvents).toEqual([{ troop: 'item9', state: 'arrived', id: e.uid }]);
    expect(facts).toEqual([{ fact: 'item9Out', on: true }]);

    // Advance clock so Item9Talk plays arrival exchange / lines
    sys.update(0.1);
    expect(comms.length).toBeGreaterThan(0);

    // Proactive frontal rocket interception by leftArm pulse shield
    e.yaw = Math.PI; // Facing -Z (toward player at origin)
    projectiles.push({
      live: true,
      team: 'player',
      kind: 'rocket',
      explosive: true,
      position: new THREE.Vector3(0, 1.3, 8.2), // 1.8 m in front of Item 9, closing
      velocity: new THREE.Vector3(0, 0, 28),
    });
    sys.update(0.05);
    expect(projectiles[0]!.live).toBe(false);
    expect(sys.getUnit(e)!.state.shieldActive).toBeGreaterThan(0);
    expect(sys.getUnit(e)!.rig.shieldGroup.visible).toBe(true);

    // Destroy legs -> switches to crawl (`maim.legs === 0`), opens core, emits overtime:limb, rightArm still intact
    sys.damagePart(e, 'legs', 120);
    sys.damagePart(e, 'legs', 120);
    expect(e.maim.legs).toBe(0);
    expect(sys.getUnit(e)!.state.coreOpen).toBe(true);
    expect(limbEvents).toContainEqual({ id: e.uid, part: 'legs', state: 'damaged' });
    expect(limbEvents).toContainEqual({ id: e.uid, part: 'legs', state: 'destroyed' });

    // Arm cannon still requires rightArm intact even when legs are gone
    const cannonAttack = e.attacks.find(a => a.name === 'item9_cannon')!;
    const leapAttack = e.attacks.find(a => a.name === 'item9_leap')!;
    expect(cannonAttack.requires!(e)).toBe(true);
    expect(leapAttack.requires!(e)).toBe(false);

    // Heavy hit while talking cuts Item 9 off (`comms:cut`)
    sys.talk.say(e.uid, 'hunt');
    sys.update(0.2);
    sys.damagePart(e, 'head', 80); // >= TALK_CUT_DAMAGE while talking
    expect(cuts.some(c => c.speaker === 'Item 9')).toBe(true);

    // Destroy head -> switches to sound-only hunting and follows decoy noise position!
    sys.damagePart(e, 'head', 80);
    const unit = sys.getUnit(e)!;
    expect(unit.state.parts.head.state).toBe('destroyed');
    expect(unit.hasHuntTarget).toBe(false);
    const decoyPos = new THREE.Vector3(14, 0, 12);
    sys.hearNoise(decoyPos, 30);
    expect(unit.hasHuntTarget).toBe(true);
    expect(unit.huntTarget.distanceTo(decoyPos)).toBeLessThan(0.01);

    // Kill via open back core through damageFilter -> returns true to let DamageModel finish with NO slow-mo
    const lethalHit: DamageInfo = {
      amount: 300,
      type: 'bullet',
      source: 'gimlet',
      region: 'chest',
      point: new THREE.Vector3(0, 1.38, 10.2), // Behind Item 9 (facing -Z)
      dir: new THREE.Vector3(0, 0, -1),
      force: 10,
    };
    const passThrough = e.damageFilter!(lethalHit);
    expect(passThrough).toBe(true);
    expect(e.isBoss).toBe(false);
    expect(unit.state.alive).toBe(false);
    expect(troopEvents).toContainEqual({ troop: 'item9', state: 'dead', id: e.uid });
    expect(facts).toContainEqual({ fact: 'item9Out', on: false });

    // Silence unused ctx warning
    expect(ctx.audio.play).toHaveBeenCalled();
  });

  it('visual readout updates white -> flickering -> dark light materials and opens back core shutters', () => {
    const char = makeMockCharacter();
    const rig = buildItem9Body(char);
    const state = createItem9State();

    // Working state: bright white lights, core shutters closed
    syncItem9Visuals(rig, state, 1.0, 0.1);
    expect(rig.parts.rightArm.lightMat.emissiveIntensity).toBeGreaterThan(2.5);
    expect(rig.shutterL.rotation.y).toBe(0);
    expect(rig.shieldGroup.visible).toBe(false);

    // Damaged state: flickering varies over time
    applyItem9PartDamage(state, 'rightArm', 100);
    const fA = damagedFlicker(0.2, 2);
    const fB = damagedFlicker(0.35, 2);
    expect(fA).not.toBe(fB);
    syncItem9Visuals(rig, state, 0.2, 0.1);
    expect(rig.parts.rightArm.lightMat.emissiveIntensity).toBeGreaterThan(0);

    // Destroyed limb -> dark light line + back core shutters swing open
    applyItem9PartDamage(state, 'rightArm', 100);
    for (let i = 0; i < 20; i++) syncItem9Visuals(rig, state, 1.0 + i * 0.05, 0.05);
    expect(rig.parts.rightArm.lightMat.emissiveIntensity).toBe(0);
    expect(rig.parts.rightArm.haloMat.opacity).toBe(0);
    expect(rig.shutterL.rotation.y).toBeGreaterThan(0.6);
    expect(rig.shutterR.rotation.y).toBeLessThan(-0.6);
  });

  it('Stage 3F dialogue staging file has >=10 squad lines, >=4 Whitcombe/platoon exchanges, and cut-off lines', () => {
    const raw = readFileSync(resolve(process.cwd(), 'tools/voice/ot-3f-item9-lines.json'), 'utf8');
    const data = JSON.parse(raw) as {
      troop: string;
      stage: string;
      squadLines: unknown[];
      netExchanges: { turns: unknown[] }[];
      cutOffLines: unknown[];
    };
    expect(data.troop).toBe('item9');
    expect(data.stage).toBe('3F');
    expect(data.squadLines.length).toBeGreaterThanOrEqual(10);
    expect(data.netExchanges.length).toBeGreaterThanOrEqual(4);
    for (const ex of data.netExchanges) expect(ex.turns.length).toBeGreaterThanOrEqual(2);
    expect(data.cutOffLines.length).toBeGreaterThanOrEqual(1);
  });
});

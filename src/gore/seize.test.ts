import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { droneRig, houndRig, HumanoidBone as B, humanoidRig, misprintRig, skitterRig } from '../characters/rig';
import type { Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import type { Rag } from './rag';
import { rigInfo } from './rigInfo';
import {
  canSeizeRig,
  decodeKoPosture,
  encodeKoPosture,
  fencingSideFromHit,
  rollHeadshotSeize,
  rollKoPosture,
  rollShockSeize,
  rollSpineSeize,
  SeizeTuning,
  type KoPosture,
} from './seize';
import { TestDummy } from './testDummy';

const trooper = archetypeById('trooper');
const rig = rigFor(trooper);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const at = (c: TestDummy, bone: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[bone]!.matrixWorld);

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({
    physics,
    render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(120, 0.5, 120), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  (DevFlags as { seize: boolean }).seize = true;
  gore.clear();
  for (let i = scene.children.length - 1; i >= 0; i--) scene.remove(scene.children[i]!);
});

function spawnLiving(x = 0, z = 0, yaw = 0): TestDummy {
  const c = new TestDummy(rig);
  c.root.position.set(x, 0, z);
  c.root.rotation.y = yaw;
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  const anim = new HumanoidAnimator(c.bones, rig, trooper, c.root, c.severed, b => (c as unknown as { hidden: Uint8Array }).hidden[b] === 1);
  (c as { anim: unknown }).anim = anim;
  for (let i = 0; i < 20; i++) {
    anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    anim.update(1 / 60, 0);
  }
  c.root.updateMatrixWorld(true);
  return c;
}

function stepFrames(count: number, dt = 1 / 60): void {
  for (let i = 0; i < count; i++) {
    ctx.time.tick(dt);
    physics.step(ctx.time.dt);
    gore.update();
  }
}

const ragOf = (c: TestDummy): Rag => (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;

function hingeAngle(q: THREE.Quaternion, axis: THREE.Vector3): number {
  let a = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w);
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function shot(point: THREE.Vector3, dir: THREE.Vector3, amount = 25, force = 12, region: DamageInfo['region'] = 'head'): DamageInfo {
  return {
    amount,
    type: 'bullet',
    point: point.clone(),
    dir: dir.clone().normalize(),
    force,
    source: 'test',
    bone: region === 'head' ? B.head : B.chest,
    region,
  };
}

describe('seize pure helpers', () => {
  it('roundtrips KoPosture wire codes 0..6 and unknown defaults to undefined', () => {
    expect(encodeKoPosture(undefined)).toBe(0);
    expect(decodeKoPosture(0)).toBeUndefined();
    expect(decodeKoPosture(99)).toBeUndefined();

    const cases: KoPosture[] = [
      { kind: 'fencing', side: 1 },
      { kind: 'fencing', side: -1 },
      { kind: 'decorticate', side: 1 },
      { kind: 'decerebrate', side: 1 },
      { kind: 'spine', side: 1 },
      { kind: 'shock', side: 1 },
    ];
    const codes = new Set<number>();
    for (const p of cases) {
      const code = encodeKoPosture(p);
      expect(code).toBeGreaterThanOrEqual(1);
      expect(code).toBeLessThanOrEqual(6);
      codes.add(code);
      expect(decodeKoPosture(code)).toEqual(p);
    }
    expect(codes.size).toBe(cases.length);
  });

  it('picks fencing side toward head snap direction across yaws and breaks dead-center ties', () => {
    // Facing +Z (yaw 0): local +X (left) is world +X.
    expect(fencingSideFromHit(0, v(1, 0, 0), 0.9)).toBe(1);
    expect(fencingSideFromHit(0, v(-1, 0, 0), 0.1)).toBe(-1);
    // Facing +X (yaw +pi/2): local +X (left) is world -Z.
    expect(fencingSideFromHit(Math.PI / 2, v(0, 0, -1), 0.9)).toBe(1);
    expect(fencingSideFromHit(Math.PI / 2, v(0, 0, 1), 0.1)).toBe(-1);
    // Facing -Z (yaw pi): local +X (left) is world -X.
    expect(fencingSideFromHit(Math.PI, v(-1, 0, 0), 0.9)).toBe(1);
    // Dead-center frontal hit uses tieRoll.
    expect(fencingSideFromHit(0, v(0, 0, -1), 0.2)).toBe(1);
    expect(fencingSideFromHit(0, v(0, 0, -1), 0.8)).toBe(-1);
  });

  it('gates canSeizeRig to arm+spine rigs only', () => {
    expect(canSeizeRig(rigInfo(humanoidRig('h')))).toBe(true);
    expect(canSeizeRig(rigInfo(misprintRig('m')))).toBe(true);
    expect(canSeizeRig(rigInfo(droneRig('d')))).toBe(false);
    expect(canSeizeRig(rigInfo(skitterRig('s')))).toBe(false);
    expect(canSeizeRig(rigInfo(houndRig('q')))).toBe(false);
  });

  it('respects roll odds for KO postures, headshot outcomes, spine, shock, and DevFlags.seize', () => {
    expect(rollKoPosture(0.05, -1, 'normal')).toEqual({ kind: 'fencing', side: -1 });
    expect(rollKoPosture(0.35, 1, 'normal')).toEqual({ kind: 'decorticate', side: 1 });
    expect(rollKoPosture(0.50, 1, 'normal')).toEqual({ kind: 'decerebrate', side: 1 });
    expect(rollKoPosture(0.70, 1, 'normal')).toBeNull();
    // Heavy KO lowers limp share to 30%.
    expect(rollKoPosture(0.65, 1, 'heavy')).toEqual({ kind: 'decerebrate', side: 1 });
    expect(rollKoPosture(0.85, 1, 'heavy')).toBeNull();

    // Burst and full decap ('off') never roll a seize.
    expect(rollHeadshotSeize('burst', false, () => 0.01)).toBeNull();
    expect(rollHeadshotSeize('off', false, () => 0.01)).toBeNull();

    // Hole: 40% tonic+clonic, 40% clonic-only, 20% limp.
    const holeTonic = rollHeadshotSeize('hole', false, () => 0.1, 1);
    expect(holeTonic?.kind).toBe('headshot');
    expect(holeTonic?.skipTonic).toBe(false);
    const holeClonic = rollHeadshotSeize('hole', false, () => 0.55, -1);
    expect(holeClonic?.kind).toBe('headshot');
    expect(holeClonic?.skipTonic).toBe(true);
    expect(rollHeadshotSeize('hole', false, () => 0.9)).toBeNull();

    // Partial decap: 55% tonic+clonic, 30% clonic-only, 15% limp.
    const partialTonic = rollHeadshotSeize('partial', false, () => 0.45, 1);
    expect(partialTonic?.kind).toBe('partial');
    expect(partialTonic?.skipTonic).toBe(false);
    const partialClonic = rollHeadshotSeize('partial', false, () => 0.70, 1);
    expect(partialClonic?.kind).toBe('partial');
    expect(partialClonic?.skipTonic).toBe(true);
    expect(rollHeadshotSeize('partial', false, () => 0.95)).toBeNull();

    // Spine & shock.
    expect(rollSpineSeize(() => 0.1)?.kind).toBe('spine');
    expect(rollSpineSeize(() => 0.95)).toBeNull();
    expect(rollShockSeize(() => 0.1)?.kind).toBe('shock');
    expect(rollShockSeize(() => 0.95)).toBeNull();

    // DevFlags.seize = false turns everything off.
    (DevFlags as { seize: boolean }).seize = false;
    expect(rollKoPosture(0.01, 1, 'heavy')).toBeNull();
    expect(rollHeadshotSeize('hole', false, () => 0.01)).toBeNull();
    expect(rollHeadshotSeize('partial', false, () => 0.01)).toBeNull();
    expect(rollSpineSeize(() => 0.01)).toBeNull();
    expect(rollShockSeize(() => 0.01)).toBeNull();
  });
});

describe('seize ragdoll physics', () => {
  it('cues one groan after the impact on living and fatal seizures, skipping an interrupted one', () => {
    const living = spawnLiving(-4);
    const dead = spawnLiving(0);
    const interrupted = spawnLiving(4);
    const cues: string[] = [];
    const off = ctx.events.on('gore:seize', ({ char, position, state }) => {
      expect(gore.seizure(char)).toBe(state);
      expect(position).toBe(ragOf(char as TestDummy).center);
      cues.push(state.kind);
    });
    try {
      gore.knockdown(living, { knockout: true, lie: 1.5, posture: { kind: 'fencing', side: 1, hold: 1.5 } });
      gore.ragdoll(dead, { limp: true, seize: { kind: 'headshot', tonic: 0.9, clonic: 2 } });
      gore.ragdoll(interrupted, { limp: true, seize: { kind: 'shock' } });
      stepFrames(5);
      expect(cues).toEqual([]);
      ragOf(interrupted).goLimp();
      stepFrames(10);
      expect(cues.sort()).toEqual(['fencing', 'headshot']);
      stepFrames(110);
      expect(cues.sort()).toEqual(['fencing', 'headshot']);
    } finally {
      off();
    }
  });

  it('drives asymmetric fencing elbows on a living KO and fades back to hand-back', () => {
    const c = spawnLiving(0, 0, 0);
    const ok = gore.knockdown(c, {
      lie: 1.0,
      rise: 0.6,
      hurt: 0.5,
      knockout: true,
      topple: v(0, 0, -2.2),
      posture: { kind: 'fencing', side: 1, hold: 0.6 },
    });
    expect(ok).toBe(true);

    // Let tonic snap settle (0.25 s).
    stepFrames(15);
    const rag = ragOf(c);
    const reflex = rag.muscle?.reflex;
    expect(reflex?.seize?.phase).toBe('tonic');

    const foreL = rag.parts.find(p => p.bone === B.foreArmL)!;
    const foreR = rag.parts.find(p => p.bone === B.foreArmR)!;
    const targetL = hingeAngle(foreL.muscle!.pose, foreL.muscle!.hingeAxis);
    const targetR = hingeAngle(foreR.muscle!.pose, foreR.muscle!.hingeAxis);
    // Left arm is extended (close to 0), right arm is strongly flexed (negative X hinge).
    expect(Math.abs(targetL)).toBeLessThan(0.5);
    expect(targetR).toBeLessThan(-1.6);

    // Advance past hold (0.6 s) + fade (0.42 s) and verify posture completes and body eventually gets back up.
    stepFrames(90);
    expect(reflex?.seize?.active ?? false).toBe(false);
    stepFrames(180);
    expect(gore.downed(c)).toBeNull();
  });

  it('drives decorticate tight flexion and decerebrate rigid extension + back arch', () => {
    const cDecort = spawnLiving(-3, 0, 0);
    const cDecereb = spawnLiving(3, 0, 0);
    gore.knockdown(cDecort, {
      lie: 1.4, rise: 0.6, knockout: true, topple: v(0, 0, -2),
      posture: { kind: 'decorticate', side: 1, hold: 1.0 },
    });
    gore.knockdown(cDecereb, {
      lie: 1.4, rise: 0.6, knockout: true, topple: v(0, 0, -2),
      posture: { kind: 'decerebrate', side: 1, hold: 1.0 },
    });

    stepFrames(18);
    const rDecort = ragOf(cDecort);
    const rDecereb = ragOf(cDecereb);
    const dFL = rDecort.parts.find(p => p.bone === B.foreArmL)!;
    const dFR = rDecort.parts.find(p => p.bone === B.foreArmR)!;
    expect(hingeAngle(dFL.muscle!.pose, dFL.muscle!.hingeAxis)).toBeLessThan(-1.7);
    expect(hingeAngle(dFR.muscle!.pose, dFR.muscle!.hingeAxis)).toBeLessThan(-1.7);

    const bFL = rDecereb.parts.find(p => p.bone === B.foreArmL)!;
    const bFR = rDecereb.parts.find(p => p.bone === B.foreArmR)!;
    const bChest = rDecereb.parts.find(p => p.bone === B.chest)!;
    expect(hingeAngle(bFL.muscle!.pose, bFL.muscle!.hingeAxis)).toBeGreaterThan(-0.45);
    expect(hingeAngle(bFR.muscle!.pose, bFR.muscle!.hingeAxis)).toBeGreaterThan(-0.45);
    // Negative X quaternion component corresponds to backward spine arch (opisthotonos).
    const chestSign = bChest.muscle!.pose.w >= 0 ? 1 : -1;
    expect(bChest.muscle!.pose.x * chestSign).toBeLessThan(-0.14);
  });

  it('keeps legs completely paralysed (drive === 0) on spine seize while driving upper body', () => {
    const c = spawnLiving(0, 0, 0);
    gore.ragdoll(c, {
      limp: true,
      velocity: v(0, 0, -1.2),
      seize: { kind: 'spine', tonic: 0.5, clonic: 0.8 },
    });

    const rag = ragOf(c);
    // Check during both tonic and clonic phases.
    for (const frames of [12, 35]) {
      stepFrames(frames);
      for (const p of rag.parts) {
        if (!p.muscle) continue;
        if (p.muscle.role === 'leg') {
          expect(p.muscle.drive).toBe(0);
        }
      }
      const arm = rag.parts.find(p => p.bone === B.upperArmL)!;
      expect(arm.muscle!.drive).toBeGreaterThan(0.05);
    }
  });

  it('runs dead shock and headshot seizes without hip hopping and restores gravity & drives when done', () => {
    const cHead = spawnLiving(-3, 0, 0);
    const cShock = spawnLiving(3, 0, 0);
    gore.ragdoll(cHead, {
      limp: true,
      velocity: v(0, 0, -1.2),
      seize: { kind: 'headshot', pose: 'fencing', side: 1, skipTonic: false, tonic: 0.35, clonic: 0.9, fade: 0.25 },
    });
    gore.ragdoll(cShock, {
      limp: true,
      velocity: v(0, 0, -1.2),
      seize: { kind: 'shock', side: 1, tonic: 0.45, clonic: 0.55, fade: 0.25 },
    });

    const rHead = ragOf(cHead);
    const rShock = ragOf(cShock);
    expect(rHead.muscle?.seizing).toBe(true);
    expect(rShock.muscle?.seizing).toBe(true);

    // Let them hit the floor first (0.9 s), then measure grounded hip rise across clonic bursts.
    stepFrames(54);
    let minHipsY = Infinity;
    let maxRise = 0;
    for (let i = 0; i < 60; i++) {
      stepFrames(1);
      const y = rHead.parts[0]!.p.y;
      if (y < minHipsY) minHipsY = y;
      else maxRise = Math.max(maxRise, y - minHipsY);
    }
    expect(maxRise).toBeLessThan(0.08);

    // Run past tonic + clonic + fade and confirm clean release.
    stepFrames(90);
    expect(rHead.muscle?.seizing).toBe(false);
    expect(rShock.muscle?.seizing).toBe(false);
    for (const p of rHead.parts) {
      if (p.muscle) expect(p.muscle.drive).toBe(0);
      expect(p.body.gravityScale()).toBeCloseTo(rHead.gravity, 3);
    }
  });

  it('never seizes on a burst headshot and cancels an active corpse seize on a later-frame head double-tap (not same-frame pellet)', () => {
    // 1. Burst headshot stays pure limp.
    const cBurst = spawnLiving(-4, 0, 0);
    gore.headshot(cBurst, shot(at(cBurst, B.head), v(0, 0, -1), 60, 20, 'head'), undefined, 'burst');
    expect(ragOf(cBurst).muscle?.seize).toBeNull();

    // 2. Active headshot seize survives a same-frame pellet, then dies immediately on a later-frame head hit.
    const c = spawnLiving(0, 0, 0);
    gore.ragdoll(c, {
      limp: true,
      seize: { kind: 'headshot', skipTonic: false, tonic: 0.8, clonic: 1.5 },
    });
    const rag = ragOf(c);
    expect(rag.muscle?.seizing).toBe(true);

    const owned = (gore as unknown as { owned: Map<TestDummy, unknown> }).owned.get(c)!;
    const headPart = rag.parts.find(p => p.bone === B.head)!;
    const hitSameFrame = {
      handle: owned,
      bone: B.head,
      region: 'head' as const,
      point: headPart.p.clone(),
      normal: v(0, 0, 1),
      distance: 1,
    };
    // Same-frame shotgun pellet must NOT kill the just-started seize.
    gore.damageCorpse(hitSameFrame, { ...shot(headPart.p, v(0, 0, -1), 10, 6, 'head'), type: 'pellet' });
    expect(rag.muscle?.seizing).toBe(true);

    // Advance frames so elapsed moves past freshAt, then double-tap the head -> instant goLimp.
    stepFrames(6);
    const hitLater = { ...hitSameFrame, point: headPart.p.clone() };
    gore.damageCorpse(hitLater, shot(headPart.p, v(0, 0, -1), 20, 10, 'head'));
    expect(rag.muscle?.seize).toBeNull();
    expect(rag.muscle?.seizing).toBe(false);
  });

  it('never seizes machine archetypes', () => {
    const c = spawnLiving(0, 0, 0);
    (c as { archetype: string }).archetype = 'drone';
    gore.ragdoll(c, {
      limp: true,
      seize: { kind: 'shock', tonic: 0.8, clonic: 1.0 },
    });
    expect(ragOf(c).muscle?.seize).toBeNull();
  });

  it('caps simultaneous active dead seizes to the nearest SeizeTuning.maxActive corpses', () => {
    const playerPos = (ctx.player as { position: THREE.Vector3 }).position;
    playerPos.set(0, 0, 0);

    const total = SeizeTuning.maxActive + 4;
    const dummies: TestDummy[] = [];
    for (let i = 0; i < total; i++) {
      const c = spawnLiving((i + 1) * 3, 0, 0);
      gore.ragdoll(c, {
        limp: true,
        seize: { kind: 'headshot', skipTonic: false, tonic: 2.0, clonic: 2.0 },
      });
      dummies.push(c);
    }

    stepFrames(2);
    let nonFadeActive = 0;
    for (let i = 0; i < total; i++) {
      const seize = ragOf(dummies[i]!).muscle?.seize;
      if (seize && seize.active && seize.phase !== 'fade') nonFadeActive++;
    }
    expect(nonFadeActive).toBe(SeizeTuning.maxActive);
    // Nearest corpse stays in tonic; farthest corpse was cancelled into fade.
    expect(ragOf(dummies[0]!).muscle?.seize?.phase).toBe('tonic');
    expect(ragOf(dummies[total - 1]!).muscle?.seize?.phase).toBe('fade');
  });

  it('cancels non-shock living posture on a hard follow-up hit', () => {
    const c = spawnLiving(0, 0, 0);
    gore.knockdown(c, {
      lie: 1.8, rise: 0.6, knockout: true, topple: v(0, 0, -2),
      posture: { kind: 'fencing', side: 1, hold: 1.5 },
    });
    stepFrames(6);
    const reflex = ragOf(c).muscle?.reflex;
    expect(reflex?.seize?.phase).toBe('tonic');
    reflex!.struck(0.8);
    expect(reflex?.seize?.phase).toBe('fade');
  });
});

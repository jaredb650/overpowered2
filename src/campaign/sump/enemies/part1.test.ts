import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HoundBone as H, HumanoidBone } from '../../../characters/rig';
import { SUMP_ANCHORS, SUMP_NEW_ENEMIES, SUMP_WEAKSPOTS } from '../ids';
import {
  HOUND_ACTION_TIMING,
  HOUND_HINGE_LIMITS,
  HoundAnimator,
  classifyHoundGait,
  computeHoundGaitWeights,
  createHoundBoneHierarchy,
  type HoundAction,
} from './houndAnimator';
import {
  BileSpitterAI,
  SPITTER_PERCH_ANCHORS,
  SPITTER_STATS,
  computeLobVelocity,
  resolveSacBurstTargets,
  sampleLobPosition,
} from './spitter';
import { GraftHoundAI, HOUND_STATS } from './hound';
import { BUTCHER_STATS, HookButcherAI } from './butcher';
import { BLOATER_CYST_SPECS, BLOATER_STATS, VatBloaterAI } from './bloater';

const eulerOut = new THREE.Euler(0, 0, 0, 'YXZ');
function boneEulerX(bone: THREE.Bone): number {
  eulerOut.setFromQuaternion(bone.quaternion, 'YXZ');
  return eulerOut.x;
}
function boneEulerY(bone: THREE.Bone): number {
  eulerOut.setFromQuaternion(bone.quaternion, 'YXZ');
  return eulerOut.y;
}

function assertAllHingesInBounds(bones: readonly THREE.Bone[]): void {
  const eps = 1e-4;
  const check = (idx: number, min: number, max: number) => {
    const x = boneEulerX(bones[idx]!);
    expect(x).toBeGreaterThanOrEqual(min - eps);
    expect(x).toBeLessThanOrEqual(max + eps);
  };
  check(H.jaw, HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);
  check(H.lowerFL, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
  check(H.lowerFR, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
  check(H.shinBL, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
  check(H.shinBR, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
  check(H.hockBL, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
  check(H.hockBR, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
}

describe('HoundAnimator (21-bone quadruped rig)', () => {
  it('classifies gaits cleanly across speed bands and blends weights continuously', () => {
    expect(classifyHoundGait(0)).toBe('idle');
    expect(classifyHoundGait(1.2)).toBe('walk');
    expect(classifyHoundGait(4.0)).toBe('lope');
    expect(classifyHoundGait(7.5)).toBe('gallop');

    for (const speed of [0, 0.8, 1.9, 2.2, 4.5, 6.0, 8.2]) {
      const w = computeHoundGaitWeights(speed);
      expect(w.idle + w.walk + w.lope + w.gallop).toBeCloseTo(1, 5);
    }
    expect(computeHoundGaitWeights(1.0).walk).toBeGreaterThan(0.9);
    expect(computeHoundGaitWeights(4.0).lope).toBeGreaterThan(0.9);
    expect(computeHoundGaitWeights(8.0).gallop).toBeGreaterThan(0.9);
  });

  it('drives all gaits within strict fore-elbow and hind-hock hinge limits and flexes spine at gallop', () => {
    const { root, bones } = createHoundBoneHierarchy();
    expect(bones.length).toBe(21);
    const anim = new HoundAnimator(bones, root);
    anim.treadmill = true;

    const footsteps: number[] = [];
    anim.onFootstep = (_x, _y, _z, strength) => footsteps.push(strength);

    // Sample idle, walk, lope, gallop across multiple cycles.
    let maxGallopSpineFlex = 0;
    let sawAntiphaseSpineChest = false;

    for (const speed of [0, 1.4, 4.2, 8.0]) {
      anim.setLocomotion({ speed, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
      for (let i = 0; i < 40; i++) {
        anim.update(0.025, 0);
        assertAllHingesInBounds(bones);
        if (speed > 6) {
          const sx = boneEulerX(bones[H.spine]!);
          const cx = boneEulerX(bones[H.chest]!);
          maxGallopSpineFlex = Math.max(maxGallopSpineFlex, Math.abs(sx));
          if (Math.abs(sx) > 0.2 && sx * cx < 0) {
            sawAntiphaseSpineChest = true;
          }
        }
      }
    }

    expect(maxGallopSpineFlex).toBeGreaterThan(0.24);
    expect(sawAntiphaseSpineChest).toBe(true);
    expect(footsteps.length).toBeGreaterThan(4);
  });

  it('executes lungeLow (0.9 s) with crouch drop, jaw open, launch (0.25) and bite (0.8) marks', () => {
    const { root, bones } = createHoundBoneHierarchy();
    const restPelvisY = bones[H.pelvis]!.position.y;
    const anim = new HoundAnimator(bones, root);
    const marks: Array<{ mark: string; t: number }> = [];
    let elapsed = 0;

    anim.onMark(mark => marks.push({ mark, t: elapsed }));
    const dur = anim.play('lungeLow');
    expect(dur).toBeCloseTo(0.9, 5);

    let minCrouchY = Infinity;
    let maxFlightJaw = 0;

    for (let i = 0; i < 45; i++) {
      elapsed += 0.02;
      anim.update(0.02, 0);
      assertAllHingesInBounds(bones);
      if (elapsed <= 0.26) {
        minCrouchY = Math.min(minCrouchY, bones[H.pelvis]!.position.y);
      }
      if (elapsed >= 0.3 && elapsed <= 0.78) {
        maxFlightJaw = Math.max(maxFlightJaw, boneEulerX(bones[H.jaw]!));
      }
    }

    expect(restPelvisY - minCrouchY).toBeGreaterThan(0.16);
    expect(maxFlightJaw).toBeGreaterThanOrEqual(0.75);
    expect(marks.map(m => m.mark)).toEqual(['launch', 'bite']);
    expect(marks[0]!.t).toBeCloseTo(0.25, 1);
    expect(marks[1]!.t).toBeCloseTo(0.8, 1);
    expect(anim.isPlaying('lungeLow')).toBe(false);
  });

  it('executes vaultCover, biteHold (5 Hz head shake), flinchSkid, howlIdle, deathTumble, deathDrop', () => {
    const { root, bones } = createHoundBoneHierarchy();
    const anim = new HoundAnimator(bones, root);

    // biteHold loop: 5 Hz ±0.4 rad head yaw shake
    expect(anim.play('biteHold')).toBe(0);
    let minYaw = Infinity;
    let maxYaw = -Infinity;
    for (let i = 0; i < 40; i++) {
      anim.update(0.01, 0);
      assertAllHingesInBounds(bones);
      const y = boneEulerY(bones[H.head]!);
      minYaw = Math.min(minYaw, y);
      maxYaw = Math.max(maxYaw, y);
    }
    expect(maxYaw).toBeGreaterThan(0.32);
    expect(minYaw).toBeLessThan(-0.32);
    expect(anim.isPlaying('biteHold')).toBe(true);
    anim.stopAction();
    expect(anim.isPlaying()).toBe(false);

    // Check remaining finite actions fire their expected marks and keep hinges valid.
    const actions: readonly HoundAction[] = [
      'vaultCover',
      'flinchSkid',
      'howlIdle',
      'deathTumble',
      'deathDrop',
    ];
    for (const act of actions) {
      anim.reset();
      const fired: string[] = [];
      const unsub = anim.onMark(m => fired.push(m));
      anim.play(act);
      const steps = Math.ceil((HOUND_ACTION_TIMING[act].duration + 0.1) / 0.025);
      for (let i = 0; i < steps; i++) {
        anim.update(0.025, 0);
        assertAllHingesInBounds(bones);
      }
      unsub();
      expect(fired).toEqual(HOUND_ACTION_TIMING[act].marks.map(m => m.name));
    }
  });

  it('adapts posture for 1 missing forelimb (three_legged) and 2 missing forelimbs (chest_push)', () => {
    const { root, bones } = createHoundBoneHierarchy();
    const hidden = new Set<number>();
    const anim = new HoundAnimator(bones, root, b => hidden.has(b));
    anim.treadmill = true;
    anim.setLocomotion({ speed: 4.5, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });

    anim.update(0.05, 0);
    const normalY = bones[H.pelvis]!.position.y;
    expect(anim.getMobilityMode()).toBe('normal');

    // Sever left forelimb -> three-legged low lope
    hidden.add(H.upperFL);
    hidden.add(H.lowerFL);
    anim.update(0.05, 0);
    const threeLegY = bones[H.pelvis]!.position.y;
    expect(anim.getMobilityMode()).toBe('three_legged');
    expect(threeLegY).toBeLessThan(normalY - 0.05);
    assertAllHingesInBounds(bones);

    // Sever right forelimb too -> hind-leg chest push
    hidden.add(H.upperFR);
    hidden.add(H.lowerFR);
    anim.update(0.05, 0);
    const chestPushY = bones[H.pelvis]!.position.y;
    expect(anim.getMobilityMode()).toBe('chest_push');
    expect(chestPushY).toBeLessThan(threeLegY - 0.12);
    assertAllHingesInBounds(bones);
  });
});

describe('BileSpitterAI & Parabolic Lob Math', () => {
  it('solves exact parabolic acid-bile lobs for flat, elevated Drop Shaft perch, and uphill shots', () => {
    const cases = [
      { origin: { x: 0, y: 1.2, z: 0 }, target: { x: 0, y: 0, z: 16 } },
      // Elevated Drop Shaft perch shooting down 14 m
      { origin: { x: 4, y: 14.5, z: -8 }, target: { x: -3, y: 0, z: 6 } },
      // Ground spitter lobbing onto a high catwalk
      { origin: { x: 0, y: 1.2, z: 0 }, target: { x: 10, y: 7.5, z: 10 } },
    ];

    for (const c of cases) {
      const sol = computeLobVelocity(c.origin, c.target);
      expect(sol.flightTime).toBeGreaterThan(0.2);
      expect(sol.apexY).toBeGreaterThan(Math.max(c.origin.y, c.target.y));
      const landed = sampleLobPosition(c.origin, sol.velocity, sol.gravity, sol.flightTime);
      expect(landed.x).toBeCloseTo(c.target.x, 4);
      expect(landed.y).toBeCloseTo(c.target.y, 4);
      expect(landed.z).toBeCloseTo(c.target.z, 4);
    }
  });

  it('operates in perchIdle turret mode on Drop Shaft ledges and completes 1.3 s spitLob leaving an acid puddle', () => {
    const spitter = new BileSpitterAI({
      mode: 'perch',
      perchAnchor: SUMP_ANCHORS.works.dropSpitterPerch1,
      position: { x: 0, y: 10, z: 0 },
    });
    expect(spitter.id).toBe(SUMP_NEW_ENEMIES.spitter);
    expect(SPITTER_PERCH_ANCHORS).toContain(SUMP_ANCHORS.works.dropSpitterPerch1);
    expect(spitter.state).toBe('perchIdle');

    const target = { x: 0, y: 0, z: 14 };
    let releasedAt = -1;
    let elapsed = 0;
    let maxJawSwell = 0;

    // Wait out initial cooldown (0.6 s) + full 1.3 s spitLob + flight time
    for (let i = 0; i < 120; i++) {
      const out = spitter.update({ dt: 0.05, targetPos: target, hasLineOfSight: true });
      elapsed += 0.05;
      maxJawSwell = Math.max(maxJawSwell, out.jawSwell);
      if (out.releasedGlob) releasedAt = elapsed;
      // Perch turret must stay anchored on its ledge
      expect(out.moveVelocity.length()).toBe(0);
      expect(spitter.position.x).toBe(0);
      expect(spitter.position.y).toBe(10);
      expect(spitter.position.z).toBe(0);
    }

    expect(releasedAt).toBeGreaterThan(1.0);
    expect(maxJawSwell).toBeGreaterThan(0.85);
    expect(spitter.state).toBe('perchIdle');
    expect(spitter.activePuddles.length).toBeGreaterThanOrEqual(1);

    const puddle = spitter.activePuddles[0]!;
    expect(puddle.position.distanceTo(new THREE.Vector3(target.x, target.y, target.z))).toBeLessThan(0.5);
    expect(spitter.samplePuddleDamage(target, 0.5)).toBeCloseTo(SPITTER_STATS.puddleDps * 0.5, 4);
  });

  it('detects dorsal sac weakspot hits and triggers sacBurst chain-detonation AoE on destruction', () => {
    const spitter = new BileSpitterAI({ position: { x: 0, y: 0, z: 0 }, yaw: 0 });

    // Frontal chest shot below shoulder line should NOT hit dorsal sac.
    const frontMiss = spitter.applyDamage({
      amount: 20,
      region: 'chest',
      point: { x: 0, y: 1.0, z: 0.2 },
      dir: { x: 0, y: 0, z: -1 }, // travelling -Z into +Z-facing spitter = frontal hit
    });
    expect(frontMiss.hitSac).toBe(false);
    expect(frontMiss.triggeredSacBurst).toBe(false);
    expect(spitter.alive).toBe(true);

    // Shot into dorsal `sac` weakspot empties sac pool -> instant kill + sacBurst AoE!
    const sacHit = spitter.applyDamage({
      amount: SPITTER_STATS.sacHp,
      weakspotKey: SUMP_WEAKSPOTS.spitterSac,
    });
    expect(sacHit.hitSac).toBe(true);
    expect(sacHit.triggeredSacBurst).toBe(true);
    expect(sacHit.killed).toBe(true);
    expect(spitter.alive).toBe(false);
    expect(spitter.anim).toBe('sacBurst');
    expect(spitter.sacDestroyed).toBe(true);
    expect(spitter.jawSacIntact).toBe(true);
    expect(sacHit.sacBurstEvent).not.toBeNull();
    expect(sacHit.sacBurstEvent!.weakspotKey).toBe(SUMP_WEAKSPOTS.spitterSac);

    // Chain detonation damages nearby Husk & chain-detonates an adjacent Spitter, spares distant enemy.
    const blastHits = resolveSacBurstTargets(sacHit.sacBurstEvent!, [
      { id: 'husk_near', position: { x: 2, y: 1, z: 0 } },
      { id: 'spitter_neighbor', position: { x: 0, y: 1.2, z: 3 }, isSpitter: true },
      { id: 'far_enemy', position: { x: 15, y: 0, z: 0 } },
    ]);
    expect(blastHits.map(h => h.id)).toEqual(['husk_near', 'spitter_neighbor']);
    expect(blastHits[0]!.damage).toBeGreaterThan(50);
    expect(blastHits[1]!.chainDetonatesSpitter).toBe(true);
  });
});

describe('GraftHoundAI (pack flanker, vaultCover, lungeLow, biteHold)', () => {
  it('steers along opposite flank arcs for left/right pack members', () => {
    const leftFlanker = new GraftHoundAI({ position: { x: 0, y: 0, z: 0 }, flankSide: 1 });
    const rightFlanker = new GraftHoundAI({ position: { x: 0, y: 0, z: 0 }, flankSide: -1 });
    const target = { x: 0, y: 0, z: 12 };

    const leftDir = leftFlanker.computeFlankDirection(target);
    const rightDir = rightFlanker.computeFlankDirection(target);

    // Direct vector is +Z; flankers should curve noticeably in opposite X directions.
    expect(leftDir.x).toBeLessThan(-0.3);
    expect(rightDir.x).toBeGreaterThan(0.3);
  });

  it('vaults low cover (<= 1.1 m) via vaultCover and refuses obstacles taller than 1.1 m', () => {
    const { root, bones } = createHoundBoneHierarchy();
    const anim = new HoundAnimator(bones, root);
    const hound = new GraftHoundAI({ position: { x: 0, y: 0, z: 0 }, animator: anim });

    // Too tall (1.6 m) -> cannot vault
    expect(hound.canVaultObstacle({ height: 1.6, distance: 1.0, topY: 1.6 })).toBe(false);

    // Low obstacle (1.0 m <= 1.1 m) -> starts vaultCover
    const out = hound.update({
      dt: 0.05,
      targetPos: { x: 0, y: 0, z: 10 },
      obstacleAhead: { height: 1.0, distance: 1.2, topY: 1.0, depth: 0.8 },
    });
    expect(out.startedVault).toBe(true);
    expect(hound.state).toBe('vault');
    expect(anim.isPlaying('vaultCover')).toBe(true);

    // Advance vault to completion and verify clearance above obstacle
    let peakY = 0;
    for (let i = 0; i < 20; i++) {
      hound.update({ dt: 0.05, targetPos: { x: 0, y: 0, z: 10 } });
      peakY = Math.max(peakY, hound.position.y);
    }
    expect(peakY).toBeGreaterThan(1.0);
    expect(hound.state).toBe('flank');
  });

  it('executes lungeLow at 4-6 m range, locks into biteHold on contact, and releases on shake-off', () => {
    const { root, bones } = createHoundBoneHierarchy();
    const anim = new HoundAnimator(bones, root);
    const hound = new GraftHoundAI({ position: { x: 0, y: 0, z: 0 }, animator: anim });
    const target = { x: 0, y: 0, z: 5.0 };

    const first = hound.update({ dt: 0.05, targetPos: target, hasLineOfSight: true });
    expect(first.startedLunge).toBe(true);
    expect(hound.state).toBe('lunge');

    let lungeDamage = 0;
    let locked = false;
    for (let i = 0; i < 20; i++) {
      const out = hound.update({ dt: 0.05, targetPos: target, hasLineOfSight: true });
      lungeDamage += out.biteDamageDealt;
      if (out.lockedOnTarget) {
        locked = true;
        break;
      }
    }

    expect(locked).toBe(true);
    expect(hound.state).toBe('biteHold');
    expect(lungeDamage).toBeGreaterThanOrEqual(HOUND_STATS.lungeBiteDamage);
    expect(anim.isPlaying('biteHold')).toBe(true);

    // Continuous biteHold DPS while locked
    const holdTick = hound.update({ dt: 0.25, targetPos: target });
    expect(holdTick.biteDamageDealt).toBeCloseTo(HOUND_STATS.biteHoldDps * 0.25, 4);

    // Shaking off releases biteHold into flinchSkid
    expect(hound.applyShakeOff(0.4)).toBe(false);
    expect(hound.state).toBe('biteHold');
    expect(hound.applyShakeOff(0.7)).toBe(true);
    expect(hound.state).toBe('flinch');
    expect(anim.isPlaying('flinchSkid')).toBe(true);
  });

  it('adapts to severed forelimbs and selects deathTumble at speed vs deathDrop standing', () => {
    const fastHound = new GraftHoundAI({ position: { x: 0, y: 0, z: 0 } });
    fastHound.update({ dt: 0.1, targetPos: { x: 0, y: 0, z: 20 } });
    const tumbleRes = fastHound.applyDamage({ amount: 200, region: 'chest' });
    expect(tumbleRes.killed).toBe(true);
    expect(tumbleRes.deathAction).toBe('deathTumble');

    const standingHound = new GraftHoundAI({ position: { x: 0, y: 0, z: 0 } });
    standingHound.severRegion('armL');
    expect(standingHound.getMobilityMode()).toBe('three_legged');
    standingHound.severRegion('armR');
    expect(standingHound.getMobilityMode()).toBe('chest_push');
    expect(standingHound.canVaultObstacle({ height: 0.8, distance: 1.0, topY: 0.8 })).toBe(false);

    const dropRes = standingHound.applyDamage({ amount: 200, region: 'head' });
    expect(dropRes.killed).toBe(true);
    expect(dropRes.deathAction).toBe('deathDrop');
  });
});

describe('HookButcherAI (cleaverArm sever, blade flat sparks, chain hook)', () => {
  it('opens a floor-bury counter window during cleaveOverhead (1.0..1.5 s)', () => {
    const butcher = new HookButcherAI({ position: { x: 0, y: 0, z: 0 } });
    expect(butcher.id).toBe(SUMP_NEW_ENEMIES.butcher);
    expect(butcher.canSeverBone(HumanoidBone.foreArmL)).toBe(false);
    expect(butcher.canSeverBone(HumanoidBone.foreArmR)).toBe(true);

    butcher.startOverheadCleave();
    let hitDamage = 0;
    let sawBuriedWindow = false;
    let elapsed = 0;

    for (let i = 0; i < 32; i++) {
      const out = butcher.update({ dt: 0.05, targetPos: { x: 0, y: 0, z: 2.2 } });
      elapsed += 0.05;
      hitDamage += out.meleeDamageDealt;
      if (elapsed >= 1.05 && elapsed <= 1.45 && out.bladeBuried) {
        sawBuriedWindow = true;
      }
    }

    expect(hitDamage).toBeCloseTo(BUTCHER_STATS.cleaveOverheadDamage, 4);
    expect(sawBuriedWindow).toBe(true);
    expect(butcher.bladeBuried).toBe(false);
  });

  it('sparks for 0 damage on blade flat, then severs foreArmR on collar depletion halving melee damage and switching to chainLash', () => {
    const butcher = new HookButcherAI({ position: { x: 0, y: 0, z: 0 } });
    const fullSweepDmg = butcher.getMeleeDamage('cleaveSweep');
    expect(fullSweepDmg).toBe(BUTCHER_STATS.cleaveSweepDamage);
    expect(butcher.getSweepActionName()).toBe('cleaveSweep');

    // Shot hitting flat of the cleaver blade -> 0 damage + sparks
    const sparkRes = butcher.applyDamage({ amount: 60, hitPart: 'bladeFlat', bone: HumanoidBone.handR });
    expect(sparkRes.dealt).toBe(0);
    expect(sparkRes.sparked).toBe(true);
    expect(sparkRes.deflectedByBlade).toBe(true);
    expect(butcher.hp).toBe(BUTCHER_STATS.hp);

    // Deplete elbow collar pool (`SUMP_WEAKSPOTS.butcherCleaverArm`)
    const severRes = butcher.applyDamage({
      amount: BUTCHER_STATS.cleaverCollarHp,
      weakspotKey: SUMP_WEAKSPOTS.butcherCleaverArm,
    });
    expect(severRes.hitCollar).toBe(true);
    expect(severRes.severedCleaverArm).toBe(true);
    expect(severRes.severedBone).toBe(HumanoidBone.foreArmR);
    expect(butcher.cleaverSevered).toBe(true);
    expect(butcher.state).toBe('armLost');
    expect(butcher.anim).toBe('armLost');
    expect(butcher.meleeDamageMultiplier).toBe(0.5);
    expect(butcher.getSweepActionName()).toBe('chainLash');
    expect(butcher.getMeleeDamage('chainLash')).toBeCloseTo(fullSweepDmg * 0.5, 4);

    // Finish armLost (1.1 s) and verify sweep executes `chainLash` at half damage
    for (let i = 0; i < 24; i++) {
      butcher.update({ dt: 0.05, targetPos: { x: 0, y: 0, z: 2.4 } });
    }
    expect(butcher.startSweepAttack()).toBe('chainLash');
    let lashDamage = 0;
    let lashMove: string | null = null;
    for (let i = 0; i < 24; i++) {
      const out = butcher.update({ dt: 0.05, targetPos: { x: 0, y: 0, z: 2.4 } });
      if (out.meleeDamageDealt > 0) {
        lashDamage = out.meleeDamageDealt;
        lashMove = out.meleeAttackUsed;
      }
    }
    expect(lashMove).toBe('chainLash');
    expect(lashDamage).toBeCloseTo(fullSweepDmg * 0.5, 4);
  });

  it('throws 9 m chain hook and hauls player unless dodged by a sideways dash', () => {
    // Case A: Stationary player at 7 m gets hooked & hauled toward Butcher
    const butcherA = new HookButcherAI({ position: { x: 0, y: 0, z: 0 } });
    butcherA.startHookSequence();
    let enteredHaul = false;
    let pullSpeed = 0;
    for (let i = 0; i < 35; i++) {
      const out = butcherA.update({ dt: 0.05, targetPos: { x: 0, y: 0, z: 7.0 } });
      if (out.state === 'hookHaul') {
        enteredHaul = true;
        pullSpeed = Math.max(pullSpeed, out.playerPullVelocity.length());
        // Pull velocity must point back toward Butcher (-Z)
        expect(out.playerPullVelocity.z).toBeLessThan(0);
        break;
      }
    }
    expect(enteredHaul).toBe(true);
    expect(pullSpeed).toBeCloseTo(BUTCHER_STATS.hookHaulSpeed, 3);

    // Sideways dash breaks out of active hookHaul
    const escapeOut = butcherA.update({
      dt: 0.05,
      targetPos: { x: 0, y: 0, z: 6.5 },
      playerDashingSideways: true,
    });
    expect(escapeOut.hookDodged).toBe(true);
    expect(butcherA.state).toBe('hookMiss');

    // Case B: Player dashing sideways during hookThrow dodges into hookMiss cleanly
    const butcherB = new HookButcherAI({ position: { x: 0, y: 0, z: 0 } });
    butcherB.startHookSequence();
    let dodgedInFlight = false;
    for (let i = 0; i < 30; i++) {
      const out = butcherB.update({
        dt: 0.05,
        targetPos: { x: 0, y: 0, z: 6.0 },
        playerDashingSideways: true,
      });
      if (out.hookDodged) dodgedInFlight = true;
    }
    expect(dodgedInFlight).toBe(true);
    expect(butcherB.state).not.toBe('hookHaul');
  });
});

describe('VatBloaterAI (4 brood cysts, sloppy torso pop vs headshot/fire/gib cook)', () => {
  it('pops all 4 intact cysts on sloppy torso/abdomen kill, spawning 4 Skitters + toxic mist cloud', () => {
    const bloater = new VatBloaterAI({ position: { x: 2, y: 0, z: 4 }, yaw: 0 });
    expect(bloater.id).toBe(SUMP_NEW_ENEMIES.bloater);
    expect(bloater.weakspotKey).toBe(SUMP_WEAKSPOTS.bloaterCysts);
    expect(bloater.cysts.length).toBe(4);
    expect(bloater.countCysts('whole')).toBe(4);
    expect(bloater.canSeverBone(HumanoidBone.spine)).toBe(false);
    expect(bloater.canSeverBone(HumanoidBone.thighL)).toBe(false);
    expect(bloater.canSeverBone(HumanoidBone.neck)).toBe(true);

    // Sloppy abdomen bullet kill
    const res = bloater.applyDamage({ amount: 500, type: 'bullet', region: 'abdomen' });
    expect(res.killed).toBe(true);
    expect(res.killMethod).toBe('torso_sloppy');
    expect(res.cystsCooked).toBe(false);
    expect(res.popWindupStarted).toBe(true);
    expect(bloater.state).toBe('popWindup');

    // Advance 0.5 s popWindup to pop mark
    let popEvent = null;
    for (let i = 0; i < 12; i++) {
      const out = bloater.update({ dt: 0.05, targetPos: { x: 2, y: 0, z: 10 } });
      if (out.popEvent) popEvent = out.popEvent;
    }

    expect(popEvent).not.toBeNull();
    expect(popEvent!.skitters.length).toBe(4);
    expect(popEvent!.poppedCystIds).toEqual(['cyst1', 'cyst2', 'cyst3', 'cyst4']);
    expect(bloater.countCysts('popped')).toBe(4);
    expect(bloater.countCysts('whole')).toBe(0);

    // Verify each Skitter spawns at its cyst socket world position
    for (let i = 0; i < 4; i++) {
      const spawn = popEvent!.skitters[i]!;
      const spec = BLOATER_CYST_SPECS[i]!;
      expect(spawn.enemyId).toBe('skitter');
      expect(spawn.position.x).toBeCloseTo(2 + spec.rootOffset[0], 4);
      expect(spawn.position.y).toBeCloseTo(spec.rootOffset[1], 4);
      expect(spawn.position.z).toBeCloseTo(4 + spec.rootOffset[2], 4);
    }

    // Toxic mist cloud deals DPS inside radius
    expect(bloater.activeMistCloud).not.toBeNull();
    expect(bloater.sampleMistDamage({ x: 2, y: 1.2, z: 4 }, 1.0)).toBeCloseTo(
      BLOATER_STATS.toxicMistDps,
      4,
    );
    expect(bloater.sampleMistDamage({ x: 20, y: 1.2, z: 20 }, 1.0)).toBe(0);
  });

  it('cooks all 4 cysts with ZERO Skitters on clean headshot kill', () => {
    const bloater = new VatBloaterAI();
    const res = bloater.applyDamage({ amount: 300, type: 'bullet', region: 'head' });
    expect(res.killed).toBe(true);
    expect(res.killMethod).toBe('headshot');
    expect(res.cystsCooked).toBe(true);
    expect(res.popWindupStarted).toBe(false);
    expect(bloater.state).toBe('deathClean');
    expect(bloater.countCysts('cooked')).toBe(4);
    expect(bloater.countCysts('popped')).toBe(0);

    // Tick through full deathClean (1.2 s) -> never spawns Skitters or mist
    for (let i = 0; i < 30; i++) {
      const out = bloater.update({ dt: 0.05, targetPos: { x: 0, y: 0, z: 5 } });
      expect(out.popEvent).toBeNull();
    }
    expect(bloater.lastPopEvent).toBeNull();
    expect(bloater.activeMistCloud).toBeNull();
  });

  it('cooks all 4 cysts with ZERO Skitters on Fire (The Kiln) kill and on burning torso finish', () => {
    // Direct Kiln fire kill
    const b1 = new VatBloaterAI();
    const r1 = b1.applyDamage({ amount: 400, type: 'fire', region: 'chest', source: 'kiln' });
    expect(r1.killed).toBe(true);
    expect(r1.killMethod).toBe('fire');
    expect(r1.cystsCooked).toBe(true);
    expect(b1.countCysts('cooked')).toBe(4);
    expect(b1.lastPopEvent).toBeNull();

    // Ignited by Kiln first, then finished with a torso bullet while burning -> still cooked!
    const b2 = new VatBloaterAI();
    b2.applyDamage({ amount: 50, type: 'fire', region: 'chest', source: 'kiln' });
    expect(b2.burning).toBe(true);
    const r2 = b2.applyDamage({ amount: 400, type: 'bullet', region: 'abdomen' });
    expect(r2.killed).toBe(true);
    expect(r2.killMethod).toBe('fire');
    expect(r2.cystsCooked).toBe(true);
    expect(b2.countCysts('cooked')).toBe(4);
  });

  it('cooks all 4 cysts with ZERO Skitters on heavy gib / heavy explosive kill', () => {
    const b1 = new VatBloaterAI();
    const r1 = b1.applyDamage({ amount: 400, type: 'explosive', region: 'chest', gib: true });
    expect(r1.killed).toBe(true);
    expect(r1.killMethod).toBe('heavy_gib');
    expect(r1.cystsCooked).toBe(true);
    expect(b1.countCysts('cooked')).toBe(4);
    expect(b1.activeMistCloud).toBeNull();

    const b2 = new VatBloaterAI();
    const r2 = b2.applyDamage({
      amount: 420,
      type: 'explosive',
      region: 'abdomen',
      force: 150,
    });
    expect(r2.killed).toBe(true);
    expect(r2.killMethod).toBe('heavy_gib');
    expect(b2.countCysts('cooked')).toBe(4);
  });
});

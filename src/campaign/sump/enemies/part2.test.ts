import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HumanoidBone as B } from '../../../characters/rig';
import {
  SUMP_ANCHORS,
  SUMP_NEW_ENEMIES,
  SUMP_SIGNALS,
  SUMP_SPEAKERS,
  SUMP_VARIANTS,
  SUMP_VOICES,
  SUMP_WEAKSPOTS,
} from '../ids';
import {
  CLONE_HAYWIRE_DEFAULTS,
  HaywireCloneAI,
  type CloneBurstShotEvent,
  type CloneRebarHitEvent,
  type CloneVoiceBarkEvent,
} from './cloneHaywire';
import {
  HOWLER_SPEAKER_SOCKET,
  STATIC_HOWLER_DEFAULTS,
  StaticHowlerAI,
  type HowlerEnrageBuff,
  type HowlerFeedbackShockwave,
} from './howler';
import {
  LURKER_FILAMENT_COLOR,
  PIPE_LURKER_DEFAULTS,
  PipeLurkerAI,
  type LurkerDropEvent,
  type LurkerSnareState,
  type SnareReleaseReason,
} from './lurker';
import {
  CLEAVE_OVERHEAD_DURATION,
  HOOK_WINDUP_DURATION,
  SHRIEK_CHANNEL_DURATION,
  SHRIEK_TELEGRAPH_DURATION,
  SPIT_LOB_DURATION,
  STUMP_SWING_DURATION,
  SUMP_ANIM_STYLES,
  SUMP_HUMANOID_ENEMY_IDS,
  SUMP_MOVE_POSES,
  SUMP_RIG_LIMITS,
  TENDRIL_SPIT_DURATION,
  TURNED_BAILIFF_ANIM_STYLE,
  applySumpPose,
  ceilingHang,
  cleaveOverhead,
  collectCrossedMarks,
  evaluateSumpMove,
  hangLimp,
  hookWindup,
  shriekCone,
  spitLob,
  stumpSwing,
  tendrilSpit,
  type SumpMoveName,
} from './sumpStyles';
import {
  DAMAGED_TITAN_DEFAULTS,
  DamagedTitanController,
  TURNED_BAILIFF_CONFIG,
  sampleBailiffBeaconIntensity,
  type DamagedTitanDownPayload,
  type DamagedTitanHammerHitEvent,
  type DamagedTitanShockwaveEvent,
} from './variants';

// -----------------------------------------------------------------------------
// 1. SUMP_ANIM_STYLES & Procedural Bone-Pose Helpers (`sumpStyles.ts`)
// -----------------------------------------------------------------------------

describe('sumpStyles — SUMP_ANIM_STYLES & procedural bone-pose helpers', () => {
  const expectedMoveStyleKeys = [
    'hunch',
    'gazeLift',
    'crouch',
    'stance',
    'armsOut',
    'cadence',
    'bounce',
    'twitch',
    'armLift',
  ] as const;

  it('defines complete MoveStyle rows for all 6 new humanoid Sump enemies', () => {
    const expectedIds = [
      SUMP_NEW_ENEMIES.spitter,
      SUMP_NEW_ENEMIES.butcher,
      SUMP_NEW_ENEMIES.bloater,
      SUMP_NEW_ENEMIES.cloneHaywire,
      SUMP_NEW_ENEMIES.howler,
      SUMP_NEW_ENEMIES.lurker,
    ];
    expect(SUMP_HUMANOID_ENEMY_IDS).toEqual(expectedIds);
    expect(Object.keys(SUMP_ANIM_STYLES).sort()).toEqual([...expectedIds].sort());

    for (const id of expectedIds) {
      const style = SUMP_ANIM_STYLES[id];
      for (const field of expectedMoveStyleKeys) {
        expect(typeof style[field]).toBe('number');
        expect(Number.isFinite(style[field])).toBe(true);
      }
    }

    // Spot-check canonical numbers from docs/notes/sump-models.md §3.
    expect(SUMP_ANIM_STYLES.spitter).toMatchObject({ hunch: 0.75, gazeLift: 1.0, crouch: 0.84, stance: 1.15 });
    expect(SUMP_ANIM_STYLES.butcher).toMatchObject({ hunch: 0.3, crouch: 0.92, stance: 1.35, armLift: 0.1 });
    expect(SUMP_ANIM_STYLES.bloater).toMatchObject({ hunch: 0.12, stance: 1.7, armsOut: 0.9, armLift: 0.25 });
    expect(SUMP_ANIM_STYLES.clone_haywire).toMatchObject({ hunch: 0.2, cadence: 1.35, twitch: 0.6 });
    expect(SUMP_ANIM_STYLES.howler).toMatchObject({ hunch: 0.4, gazeLift: 1.0, armsOut: 0.45, twitch: 0.35 });
    expect(SUMP_ANIM_STYLES.lurker).toMatchObject({ hunch: 0.7, crouch: 0.6, stance: 1.3, twitch: 0.05 });
    expect(TURNED_BAILIFF_ANIM_STYLE).toMatchObject({ hunch: 0.45, crouch: 0.9, cadence: 0.8, twitch: 0.3 });
  });

  it('evaluates all 8 signature moves and enforces rig safety guardrails', () => {
    const moveNames: SumpMoveName[] = [
      'spitLob',
      'cleaveOverhead',
      'hookWindup',
      'shriekCone',
      'ceilingHang',
      'tendrilSpit',
      'hangLimp',
      'stumpSwing',
    ];
    expect(Object.keys(SUMP_MOVE_POSES).sort()).toEqual([...moveNames].sort());

    for (const move of moveNames) {
      const pose = evaluateSumpMove(move, 0.5);
      expect(pose.move).toBe(move);
      expect(Object.keys(pose.bones).length).toBeGreaterThan(0);
    }

    // Spitter `spitLob`: neck pitch back never exceeds 0.5 rad (dorsal sac clearance) + release mark at 0.7 s.
    for (let t = 0; t <= SPIT_LOB_DURATION; t += 0.05) {
      const p = spitLob(t);
      expect(Math.abs(p.bones[B.neck]!.pitch)).toBeLessThanOrEqual(SUMP_RIG_LIMITS.spitterNeckBackMax + 1e-6);
    }
    expect(collectCrossedMarks(spitLob(0).marks, 0.65, 0.72)).toEqual(['release']);

    // Butcher `cleaveOverhead`: rigid cleaver contract (handR unbent, foreArmR untwisted) + hit at 1.0 s.
    for (let t = 0; t <= CLEAVE_OVERHEAD_DURATION; t += 0.1) {
      const p = cleaveOverhead(t);
      expect(p.bones[B.handR]).toEqual({ pitch: 0, yaw: 0, roll: 0 });
      expect(p.bones[B.foreArmR]!.yaw).toBe(0);
      expect(p.bones[B.foreArmR]!.roll).toBe(0);
    }
    expect(collectCrossedMarks(cleaveOverhead(0).marks, 0.95, 1.05)).toEqual(['hit']);

    // Butcher `hookWindup`: throw mark at 0.9 s.
    expect(hookWindup(HOOK_WINDUP_DURATION).progress).toBe(1);
    expect(collectCrossedMarks(hookWindup(0).marks, 0.85, 0.9)).toEqual(['throw']);

    // Howler `shriekCone`: 1.1 s telegraph + 1.8 s channel, arms >= 0.25 rad off ribs, neck in [-0.8, 0.2].
    expect(shriekCone(0).duration).toBeCloseTo(SHRIEK_TELEGRAPH_DURATION + SHRIEK_CHANNEL_DURATION, 5);
    for (let t = 0; t <= SHRIEK_TELEGRAPH_DURATION + SHRIEK_CHANNEL_DURATION; t += 0.1) {
      const p = shriekCone(t);
      expect(p.bones[B.upperArmL]!.roll).toBeGreaterThanOrEqual(SUMP_RIG_LIMITS.howlerArmMinSpread - 1e-6);
      expect(p.bones[B.upperArmR]!.roll).toBeLessThanOrEqual(-SUMP_RIG_LIMITS.howlerArmMinSpread + 1e-6);
      expect(p.bones[B.neck]!.pitch).toBeGreaterThanOrEqual(-SUMP_RIG_LIMITS.howlerNeckBackMax - 1e-6);
      expect(p.bones[B.neck]!.pitch).toBeLessThanOrEqual(SUMP_RIG_LIMITS.howlerNeckForwardMax + 1e-6);
    }

    // Lurker `ceilingHang` & `tendrilSpit`: inverted sag near -0.45 m, neck back 1.4 rad, spit mark at 0.6 s.
    const hang = ceilingHang(0.4);
    expect(hang.loop).toBe(true);
    expect(hang.hipOffsetY).toBeCloseTo(-0.45, 1);
    expect(hang.bones[B.neck]!.pitch).toBeCloseTo(-1.4, 5);
    expect(tendrilSpit(TENDRIL_SPIT_DURATION * 0.55).blends.filamentPulse).toBeCloseTo(1, 2);
    expect(collectCrossedMarks(tendrilSpit(0).marks, 0.55, 0.62)).toEqual(['spit']);

    // Damaged Titan `hangLimp` & `stumpSwing`.
    expect(hangLimp(1.0).loop).toBe(true);
    expect(stumpSwing(STUMP_SWING_DURATION).progress).toBe(1);
    expect(collectCrossedMarks(stumpSwing(0).marks, 0.5, 1.2)).toEqual(['lookStump', 'switchHammer']);
  });

  it('writes valid unit quaternions onto Three.js bones via applySumpPose', () => {
    const bones = Array.from({ length: 17 }, () => new THREE.Bone());
    const pose = stumpSwing(0.8);
    applySumpPose(bones, pose, 1);
    expect(bones[B.head]!.quaternion.length()).toBeCloseTo(1, 5);
    expect(bones[B.upperArmR]!.quaternion.equals(new THREE.Quaternion())).toBe(false);
  });
});

// -----------------------------------------------------------------------------
// 2. Haywire Clone (`cloneHaywire.ts`)
// -----------------------------------------------------------------------------

describe('HaywireCloneAI — dormant vs active, burst SMG -> rebar rush & bark cooldowns', () => {
  it('stays motionless and dim in Section 17 dormant mode until provoked by proximity or damage', () => {
    const barks: CloneVoiceBarkEvent[] = [];
    const shots: CloneBurstShotEvent[] = [];

    const clone = new HaywireCloneAI({
      dormant: true,
      batchNumber: 42,
      position: { x: 0, y: 0, z: 0 },
      dormantWakeRadius: 2.8,
      onVoiceBark: e => barks.push(e),
      onFireBurstShot: s => shots.push(s),
    });

    expect(clone.batchTag).toBe('7712-042');
    expect(clone.isDormant).toBe(true);

    // Player walks nearby (5 m away) — outside tight 2.8 m wake radius: stays dormant & silent.
    const out1 = clone.step(0.5, { playerPosition: { x: 0, y: 0, z: 5 } });
    expect(out1.state).toBe('dormant');
    expect(out1.pose).toBe('dormantStand');
    expect(out1.gogglesLevel).toBe(CLONE_HAYWIRE_DEFAULTS.dormantGogglesLevel);
    expect(out1.desiredVelocity).toEqual({ x: 0, y: 0, z: 0 });
    expect(shots).toHaveLength(0);
    expect(barks).toHaveLength(0);

    // Player steps inside tight 2.8 m trigger -> provokes & emits `sump_clone` wake bark.
    const out2 = clone.step(0.1, { playerPosition: { x: 0, y: 0, z: 2.2 } });
    expect(out2.state).toBe('waking');
    expect(out2.pose).toBe('wake');
    expect(out2.gogglesLevel).toBe(CLONE_HAYWIRE_DEFAULTS.activeGogglesLevel);
    expect(barks).toHaveLength(1);
    expect(barks[0]!.voiceId).toBe(SUMP_VOICES.cloneHaywire);
    expect(barks[0]!.speakerId).toBe(SUMP_SPEAKERS.cloneHaywire);
    expect(barks[0]!.category).toBe('wake');

    // Damage also immediately wakes a separate dormant clone even from far range.
    const damagedClone = new HaywireCloneAI({ dormant: true, position: { x: 0, y: 0, z: 0 } });
    const dmgRes = damagedClone.applyDamage(10);
    expect(dmgRes.provoked).toBe(true);
    expect(damagedClone.state).toBe('waking');
  });

  it('fires erratic SMG bursts and switches to desperate rebar melee rush when mag empties or at close range', () => {
    const shots: CloneBurstShotEvent[] = [];
    const rebarHits: CloneRebarHitEvent[] = [];

    const clone = new HaywireCloneAI({
      dormant: false,
      magSize: 6, // 2 bursts of 3 rounds
      burstShots: 3,
      burstCooldown: 0.2,
      glitchFreezeDuration: 0.3,
      meleeRushRange: 5.0,
      position: { x: 0, y: 0, z: 0 },
      rng: () => 0.5,
      onFireBurstShot: s => shots.push(s),
      onRebarHit: h => rebarHits.push(h),
    });

    const farPlayer = { x: 0, y: 0, z: 14 };

    // First sight triggers `glitch_freeze` (head snaps upright: headRollRad = 0).
    const sightOut = clone.step(0.05, { playerPosition: farPlayer, position: { x: 0, y: 0, z: 0 } });
    expect(sightOut.state).toBe('glitch_freeze');
    expect(sightOut.headRollRad).toBe(0);

    // Step through glitch freeze + 2 full 3-round bursts until mag empties.
    for (let i = 0; i < 40; i++) {
      clone.step(0.1, { playerPosition: farPlayer, position: { x: 0, y: 0, z: 0 } });
    }

    expect(shots).toHaveLength(6);
    expect(shots[2]!.recoilPitchRad).toBeGreaterThan(shots[0]!.recoilPitchRad);
    expect(clone.ammo).toBe(0);
    expect(clone.weapon).toBe('rebar');
    expect(clone.state).toBe('rebar_rush');

    // Close range triggers `rebar_lunge` and connects melee hit at 0.6 s.
    for (let i = 0; i < 12; i++) {
      clone.step(0.1, { playerPosition: { x: 0, y: 0, z: 1.8 }, position: { x: 0, y: 0, z: 0 } });
    }
    expect(rebarHits.length).toBeGreaterThanOrEqual(1);
    expect(rebarHits[0]!.damage).toBe(CLONE_HAYWIRE_DEFAULTS.rebarDamage);

    // Close range also triggers rebar rush even with a full SMG magazine.
    const closeClone = new HaywireCloneAI({
      dormant: false,
      magSize: 12,
      glitchFreezeDuration: 0.1,
      meleeRushRange: 5.0,
    });
    closeClone.step(0.05, { playerPosition: { x: 0, y: 0, z: 3.5 }, position: { x: 0, y: 0, z: 0 } });
    closeClone.step(0.15, { playerPosition: { x: 0, y: 0, z: 3.5 }, position: { x: 0, y: 0, z: 0 } });
    expect(closeClone.state).toBe('rebar_rush');
    expect(closeClone.weapon).toBe('rebar');
  });

  it('throttles cracked Bureau voice barks (`sump_clone`) via per-clone and shared cooldowns', () => {
    const barks: CloneVoiceBarkEvent[] = [];
    let allowShared = true;

    const clone = new HaywireCloneAI({
      dormant: false,
      barkCooldown: 5.0,
      canEmitSharedBark: () => allowShared,
      onVoiceBark: e => barks.push(e),
    });

    // First bark succeeds.
    expect(clone.tryBark('spot')).toBe(true);
    expect(barks).toHaveLength(1);

    // Within 5.0 s cooldown -> throttled.
    clone.step(2.0, { playerPosition: { x: 0, y: 0, z: 20 } });
    expect(clone.tryBark('burst')).toBe(false);
    expect(barks).toHaveLength(1);

    // After cooldown expires, shared throttle can still block it.
    clone.step(4.0, { playerPosition: { x: 0, y: 0, z: 20 } });
    allowShared = false;
    expect(clone.tryBark('pain')).toBe(false);
    expect(barks).toHaveLength(1);

    // Once shared throttle allows it, bark fires again.
    allowShared = true;
    expect(clone.tryBark('rush')).toBe(true);
    expect(barks).toHaveLength(2);
    expect(barks[1]!.voiceId).toBe(SUMP_VOICES.cloneHaywire);

    // Lethal damage bypasses cooldown for death bark.
    clone.applyDamage(999);
    expect(barks).toHaveLength(3);
    expect(barks[2]!.category).toBe('death');
  });
});

// -----------------------------------------------------------------------------
// 3. Static Howler (`howler.ts`)
// -----------------------------------------------------------------------------

describe('StaticHowlerAI — shriekCone visor fuzz, 18m ally enrage & speaker weakspot interrupt', () => {
  it('channels telegraph + 1.8 s shriekCone emitting visor fuzz and enraging enemies within 18 m', () => {
    const fuzzCalls: Array<{ intensity: number; duration: number }> = [];
    const enrageBuffs: HowlerEnrageBuff[] = [];

    const howler = new StaticHowlerAI({
      position: { x: 0, y: 4, z: 0 },
      onVisorFuzz: (intensity, duration) => fuzzCalls.push({ intensity, duration }),
      onEnrageEnemies: buff => enrageBuffs.push(buff),
    });

    expect(howler.enrageRadius).toBe(18);
    expect(howler.weakspotKey).toBe(SUMP_WEAKSPOTS.howlerSpeaker);

    const nearby = [
      { id: 'husk_near', position: { x: 6, y: 0, z: 8 } }, // ~10.8 m -> inside 18 m
      { id: 'butcher_edge', position: { x: 0, y: 4, z: 18 } }, // exactly 18 m -> inside
      { id: 'spitter_far', position: { x: 0, y: 4, z: 22 } }, // 22 m -> outside 18 m
      { id: 'dead_husk', position: { x: 2, y: 4, z: 2 }, alive: false }, // dead -> excluded
    ];
    const playerPos = { x: 0, y: 1.6, z: 12 };

    // Starts perched -> transitions to telegraph on first tick.
    const t0 = howler.step(0.1, { playerPosition: playerPos, nearbyEnemies: nearby });
    expect(t0.state).toBe('telegraph');
    expect(fuzzCalls).toHaveLength(0);

    // Finish 1.1 s telegraph -> enters `shrieking` and emits opening wave immediately.
    const t1 = howler.step(STATIC_HOWLER_DEFAULTS.telegraphDuration, {
      playerPosition: playerPos,
      nearbyEnemies: nearby,
    });
    expect(t1.state).toBe('shrieking');
    expect(t1.pose).toBe('shriekCone');
    expect(fuzzCalls.length).toBeGreaterThanOrEqual(1);
    expect(fuzzCalls[0]!.intensity).toBeGreaterThan(0.3);
    expect(fuzzCalls[0]!.duration).toBeGreaterThan(0);

    expect(enrageBuffs).toHaveLength(1);
    expect(enrageBuffs[0]!.enemyIds).toEqual(['husk_near', 'butcher_edge']);
    expect(enrageBuffs[0]!.speedMul).toBeGreaterThan(1);
    expect(enrageBuffs[0]!.aggressionMul).toBeGreaterThan(1);
    expect(enrageBuffs[0]!.radius).toBe(18);

    // Step across the full 1.8 s shriek channel -> multiple waves fire, then returns to perched.
    for (let i = 0; i < 6; i++) {
      howler.step(0.32, { playerPosition: playerPos, nearbyEnemies: nearby });
    }
    expect(fuzzCalls.length).toBeGreaterThanOrEqual(4);
    expect(howler.state).toBe('perched');
  });

  it('pops speaker weakspot to immediately interrupt shriek, trigger feedback shockwave stun, and instant headshot kill', () => {
    const shockwaves: HowlerFeedbackShockwave[] = [];
    const howler = new StaticHowlerAI({
      position: { x: 0, y: 0, z: 0 },
      maxHp: 110,
      speakerHp: 35,
      onFeedbackShockwave: ev => shockwaves.push(ev),
    });

    const nearby = [
      { id: 'clone_close', position: { x: 4, y: 0, z: 3 } }, // 5 m -> stunned
      { id: 'hound_far', position: { x: 15, y: 0, z: 0 } }, // 15 m -> outside 10 m feedback radius
    ];
    const playerPos = { x: 0, y: 1.6, z: 10 };

    // Enter active shriek.
    howler.step(0.1, { playerPosition: playerPos, nearbyEnemies: nearby });
    howler.step(1.2, { playerPosition: playerPos, nearbyEnemies: nearby });
    expect(howler.isShrieking).toBe(true);
    expect(howler.enragedEnemyIds).toEqual(['clone_close', 'hound_far']);

    // Pop `SUMP_WEAKSPOTS.howlerSpeaker` (`'speaker'`) with a single 40 dmg headshot (less than 110 body HP!).
    const hit = howler.applyHit({
      damage: 40,
      weakspot: SUMP_WEAKSPOTS.howlerSpeaker,
      nearbyEnemies: nearby,
    });

    expect(hit.hitSpeaker).toBe(true);
    expect(hit.speakerPopped).toBe(true);
    expect(hit.interruptedShriek).toBe(true);
    expect(hit.instantHeadshotKill).toBe(true);
    expect(hit.hp).toBe(0);
    expect(hit.alive).toBe(false);
    expect(howler.isShrieking).toBe(false);
    expect(howler.speakerIntact).toBe(false);
    expect(howler.killReason).toBe('speaker_headshot');
    expect(howler.enragedEnemyIds).toEqual([]);
    expect(howler.state).toBe('silenced');

    expect(shockwaves).toHaveLength(1);
    expect(shockwaves[0]!.weakspot).toBe(SUMP_WEAKSPOTS.howlerSpeaker);
    expect(shockwaves[0]!.interruptedShriek).toBe(true);
    expect(shockwaves[0]!.stunDuration).toBeGreaterThan(0);
    expect(shockwaves[0]!.stunnedEnemyIds).toEqual(['clone_close']);

    // Also verifies world-space sphere hit detection against the 0.20 m `speaker` socket.
    const sphereHowler = new StaticHowlerAI({ position: { x: 5, y: 2, z: -3 }, speakerHp: 30 });
    const center = sphereHowler.getSpeakerWorldPosition();
    const sphereHit = sphereHowler.applyHit({
      damage: 35,
      hitPoint: { x: center.x + HOWLER_SPEAKER_SOCKET.radius * 0.5, y: center.y, z: center.z },
    });
    expect(sphereHit.speakerPopped).toBe(true);
    expect(sphereHit.instantHeadshotKill).toBe(true);
  });
});

// -----------------------------------------------------------------------------
// 4. Pipe Lurker (`lurker.ts`)
// -----------------------------------------------------------------------------

describe('PipeLurkerAI — silent overhead perch, dropAmbush & tendrilSpit snare release', () => {
  it('waits silently on overhead pipe perch with golden-white spine filaments, then executes silent dropAmbush', () => {
    const drops: LurkerDropEvent[] = [];
    const lurker = new PipeLurkerAI({
      perchId: SUMP_ANCHORS.deep.lurkerPerches[1],
      perchPosition: { x: 10, y: 6, z: 10 },
      floorY: 0,
      ambushMode: 'auto',
      onDropAmbush: ev => drops.push(ev),
    });

    // Player far away -> remains perched, silent, subtle golden-white spine filaments (0.35).
    const idle = lurker.step(0.2, { playerPosition: { x: 30, y: 0, z: 30 } });
    expect(idle.state).toBe('perched');
    expect(idle.pose).toBe('ceilingHang');
    expect(idle.hanging).toBe(true);
    expect(idle.vocalNoiseLevel).toBe(0);
    expect(idle.filamentColorHex).toBe(LURKER_FILAMENT_COLOR);
    expect(idle.filamentEmissive).toBeCloseTo(PIPE_LURKER_DEFAULTS.filamentRestEmissive, 5);

    // Player walks directly beneath perch cone -> silent ceiling drop!
    const underPos = { x: 10.8, y: 0, z: 10.4 };
    const startDrop = lurker.step(0.05, { playerPosition: underPos });
    expect(startDrop.state).toBe('drop_ambush');
    expect(startDrop.pose).toBe('dropSilent');
    expect(startDrop.vocalNoiseLevel).toBe(0);
    expect(startDrop.filamentEmissive).toBe(PIPE_LURKER_DEFAULTS.filamentStrikeEmissive);

    // Step across full 0.8 s drop -> release + land events, both silent, lands at floorY = 0.
    for (let i = 0; i < 9; i++) {
      lurker.step(0.1, { playerPosition: underPos });
    }
    expect(drops.map(d => d.phase)).toEqual(['release', 'land']);
    expect(drops.every(d => d.silent)).toBe(true);
    expect(drops[1]!.ambushDamage).toBe(PIPE_LURKER_DEFAULTS.dropAmbushDamage);
    expect(lurker.hanging).toBe(false);
    expect(lurker.position.y).toBe(0);
    expect(lurker.state).toBe('floor_hunt');

    // Staying right next to the landed Lurker immediately transitions to a floor rake strike.
    const followUp = lurker.step(0.1, { playerPosition: underPos });
    expect(followUp.state).toBe('floor_strike');
  });

  it('fires tendrilSpit snare tether slowing & dragging player, and releases on tether sever or Lurker stagger', () => {
    const snareUpdates: LurkerSnareState[] = [];
    const releases: SnareReleaseReason[] = [];

    const lurker = new PipeLurkerAI({
      perchId: SUMP_ANCHORS.deep.lurkerPerches[2],
      perchPosition: { x: 0, y: 5.5, z: 0 },
      dropConeRadius: 3.0,
      snareConeRadius: 10.5,
      tetherHp: 30,
      onSnareUpdate: s => snareUpdates.push(s),
      onSnareReleased: r => releases.push(r),
    });

    // Player enters outer snare cone (7 m away, outside 3 m direct drop cone) -> tendrilSpit.
    const outerPlayer = { x: 0, y: 0, z: 7 };
    const windup = lurker.step(0.1, { playerPosition: outerPlayer });
    expect(windup.state).toBe('tendril_windup');

    // Cross the 0.6 s `spit` mark -> snare attaches, slowing & dragging player toward (0, *, 0).
    const attached = lurker.step(0.6, { playerPosition: outerPlayer });
    expect(attached.state).toBe('snaring');
    expect(attached.snare.active).toBe(true);
    expect(attached.snare.playerSpeedMul).toBeLessThan(0.5);
    expect(attached.snare.dragVelocity.z).toBeLessThan(0); // pulling from z=7 toward z=0

    // Case A: Player severs the tether with weapon fire -> released immediately.
    const partial = lurker.damageTether(15);
    expect(partial.severed).toBe(false);
    expect(lurker.snareActive).toBe(true);
    const severed = lurker.damageTether(20);
    expect(severed.severed).toBe(true);
    expect(lurker.snareActive).toBe(false);
    expect(releases).toEqual(['tether_severed']);
    expect(snareUpdates[snareUpdates.length - 1]!.playerSpeedMul).toBe(1);

    // Case B: Second Lurker gets staggered while snaring -> snare releases immediately.
    const releases2: SnareReleaseReason[] = [];
    const lurker2 = new PipeLurkerAI({
      perchPosition: { x: 0, y: 5.5, z: 0 },
      ambushMode: 'snare',
      staggerThreshold: 25,
      onSnareReleased: r => releases2.push(r),
    });
    lurker2.step(0.1, { playerPosition: outerPlayer });
    lurker2.step(0.6, { playerPosition: outerPlayer });
    expect(lurker2.snareActive).toBe(true);

    const dmg = lurker2.applyDamage(30); // >= 25 stagger threshold
    expect(dmg.staggered).toBe(true);
    expect(dmg.snareReleased).toBe(true);
    expect(lurker2.snareActive).toBe(false);
    expect(lurker2.state).toBe('staggered');
    expect(releases2).toEqual(['lurker_staggered']);
  });

  it('drops when two gripping limbs are cut while hanging and keeps filaments lit for 3 s after death', () => {
    const lurker = new PipeLurkerAI({ perchPosition: { x: 0, y: 6, z: 0 }, floorY: 0, maxHp: 50 });
    expect(lurker.severGrippingLimb('handL')).toEqual({ fell: false, intactGrips: 3 });
    expect(lurker.hanging).toBe(true);
    expect(lurker.severGrippingLimb('footR')).toEqual({ fell: true, intactGrips: 2 });
    expect(lurker.hanging).toBe(false);
    expect(lurker.position.y).toBe(0);

    // Kill it and verify spine filaments linger for 3.0 s before fading to 0 (§3.7).
    lurker.applyDamage(999);
    const after1s = lurker.step(1.0, { playerPosition: { x: 5, y: 0, z: 5 } });
    expect(after1s.alive).toBe(false);
    expect(after1s.filamentEmissive).toBeGreaterThan(0);

    const after3s = lurker.step(2.1, { playerPosition: { x: 5, y: 0, z: 5 } });
    expect(after3s.filamentEmissive).toBe(0);
  });
});

// -----------------------------------------------------------------------------
// 5. Variants — `TURNED_BAILIFF_CONFIG` & `DamagedTitanController` (`variants.ts`)
// -----------------------------------------------------------------------------

describe('variants — TURNED_BAILIFF_CONFIG & DamagedTitanController', () => {
  it('configures turned_bailiff as hostile with dull stripe, erratic burst, and cold-white flickering beacon cone', () => {
    expect(TURNED_BAILIFF_CONFIG.id).toBe(SUMP_VARIANTS.turnedBailiff);
    expect(TURNED_BAILIFF_CONFIG.hostile).toBe(true);
    expect(TURNED_BAILIFF_CONFIG.crosshairTone).toBe('hostile');
    expect(TURNED_BAILIFF_CONFIG.stripeEmissive).toBe(0);
    expect(TURNED_BAILIFF_CONFIG.flashlightCone.socketName).toBe('beacon');
    expect(TURNED_BAILIFF_CONFIG.flashlightCone.colorHex).toBe(0xe2f5ff);
    expect(TURNED_BAILIFF_CONFIG.burst.spreadRad).toBeGreaterThan(0.1);
    expect(TURNED_BAILIFF_CONFIG.supportsDormantThroatMode).toBe(true);

    // Flickering beacon stays positive and fluctuates over time.
    const samples = [0, 0.05, 0.11, 0.17, 0.23, 0.31].map(t => sampleBailiffBeaconIntensity(t));
    expect(samples.every(v => v > 0 && v <= TURNED_BAILIFF_CONFIG.flashlightCone.intensity)).toBe(true);
    expect(Math.max(...samples)).toBeGreaterThan(Math.min(...samples));
  });

  it('spawns DamagedTitan at 60% HP with foreArmR severed, hangs 18 m up, drops -> dropLand -> one-time stumpSwing -> beam-only combat -> sump:titan_down', () => {
    const hideLimb = vi.fn();
    const setBurn = vi.fn();
    const shockwaves: DamagedTitanShockwaveEvent[] = [];
    const hammerHits: DamagedTitanHammerHitEvent[] = [];
    const beamTicks: number[] = [];
    const signals: Array<{ signal: string; payload: DamagedTitanDownPayload }> = [];

    const titan = new DamagedTitanController({
      fullMaxHp: 9000,
      groundPosition: { x: 0, y: 0, z: 0 },
      character: { hideLimb, setBurn },
      onShockwave: ev => shockwaves.push(ev),
      onHammerHit: ev => hammerHits.push(ev),
      onBeamDamageTick: dmg => beamTicks.push(dmg),
      onSignal: (signal, payload) => signals.push({ signal, payload }),
    });

    // Spawns at 60% HP with right cannon forearm severed & burn applied.
    expect(titan.hp).toBe(5400);
    expect(titan.hpFraction).toBeCloseTo(0.6, 5);
    expect(titan.severedBone).toBe(B.foreArmR);
    expect(hideLimb).toHaveBeenCalledWith(B.foreArmR);
    expect(setBurn).toHaveBeenCalledWith(DAMAGED_TITAN_DEFAULTS.burnAmount);
    expect(titan.hoistAnchor).toBe(SUMP_ANCHORS.deep.pressTitanHook);

    // Starts in `hangLimp` 18 m up on `press_titan_hook`.
    const hangOut = titan.step(0.2, { playerPosition: { x: 0, y: 0, z: 20 } });
    expect(hangOut.state).toBe('hanging');
    expect(hangOut.move).toBe('hangLimp');
    expect(hangOut.position.y).toBe(18);
    expect(hangOut.light.solePressHallLight).toBe(true);
    expect(hangOut.light.colorHex).toBe(0xff5a1e);
    expect(hangOut.light.reactorIntensity).toBeGreaterThan(0);

    // Release from hook -> falls to floor -> `dropLand` (1.6 s) with impact shockwave -> one-time `stumpSwing`.
    expect(titan.releaseFromHook()).toBe(true);
    expect(titan.releaseFromHook()).toBe(false); // already released

    let sawDropLand = false;
    let sawStumpTell = false;
    const midPlayer = { x: 0, y: 0, z: 22 };
    for (let i = 0; i < 60; i++) {
      const o = titan.step(0.1, { playerPosition: midPlayer });
      if (o.state === 'drop_land') sawDropLand = true;
      if (o.state === 'stump_tell') sawStumpTell = true;
      if (o.state === 'combat') break;
    }

    expect(sawDropLand).toBe(true);
    expect(sawStumpTell).toBe(true);
    expect(titan.state).toBe('combat');
    expect(titan.position.y).toBe(0);
    expect(titan.stumpSwingPlayed).toBe(true);
    expect(shockwaves).toHaveLength(1);
    expect(shockwaves[0]!.radius).toBe(DAMAGED_TITAN_DEFAULTS.dropShockwaveRadius);

    // Beam-only ranged combat: cannon/barrage is strictly disallowed.
    expect(titan.getRangedAttacks()).toEqual(['thermal_beam']);
    expect(titan.requestAttack('barrage', midPlayer)).toBe(false);
    expect(titan.requestAttack('cannon', midPlayer)).toBe(false);

    // Trigger sweeping thermal beam -> illuminates Press Hall and damages stationary player as sweep crosses.
    expect(titan.requestAttack('thermal_beam', midPlayer)).toBe(true);
    let sawBeamLight = false;
    for (let i = 0; i < 52; i++) {
      const o = titan.step(0.1, { playerPosition: midPlayer });
      if (o.beam.active && o.light.beamActive && o.light.beamIntensity > o.light.reactorIntensity) {
        sawBeamLight = true;
      }
    }
    expect(sawBeamLight).toBe(true);
    expect(beamTicks.length).toBeGreaterThanOrEqual(1);

    // At close range after beam finishes, verify left forge-hammer melee sweep connects.
    for (let i = 0; i < 16; i++) {
      titan.step(0.1, { playerPosition: { x: 0, y: 0, z: 6 } });
    }
    expect(hammerHits.length).toBeGreaterThanOrEqual(1);
    expect(hammerHits[0]!.arm).toBe('left_forge_hammer');

    // Death emits `SUMP_SIGNALS.titanDown` (`sump:titan_down`) exactly once and dims reactor light.
    const killRes = titan.applyDamage(99999);
    expect(killRes.killed).toBe(true);
    expect(killRes.signalEmitted).toBe(SUMP_SIGNALS.titanDown);
    expect(titan.state).toBe('dead');
    expect(titan.titanDownEmitted).toBe(true);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.signal).toBe('sump:titan_down');
    expect(signals[0]!.payload.variantId).toBe(SUMP_VARIANTS.damagedTitan);

    // Extra damage after death never double-emits `sump:titan_down`.
    expect(titan.applyDamage(500).signalEmitted).toBeNull();
    expect(signals).toHaveLength(1);

    const deadOut = titan.step(0.1, { playerPosition: midPlayer });
    expect(deadOut.light.reactorIntensity).toBe(0);
    expect(deadOut.light.beamActive).toBe(false);
  });
});

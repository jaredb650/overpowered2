/**
 * Unit tests for The Remainder 3-phase final boss controller
 * (`src/campaign/sump/bosses/remainder/controller.ts`).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  SUMP_CALLS,
  SUMP_NEW_BOSSES,
  SUMP_SIGNALS,
  SUMP_WEAKSPOTS,
  type SumpSignalName,
} from '../../ids';
import { POTS, TERRACE } from '../../../../world/map/sumpKettle/plan';
import {
  REMAINDER_CONFIG,
  RemainderBossController,
  type ArmSeverEvent,
  type LidMove,
  type RemainderAnimSink,
  type RemainderCallbacks,
  type RemainderMovePayload,
  type RemainderPhase,
} from './controller';

function makeHarness(overrides?: { config?: Partial<typeof REMAINDER_CONFIG> }) {
  const phases: { next: RemainderPhase; prev: RemainderPhase }[] = [];
  const signals: SumpSignalName[] = [];
  const calls: { call: string; payload?: Record<string, unknown> }[] = [];
  const moves: RemainderMovePayload[] = [];
  const lidMoves: { move: LidMove; brakeIndex?: number }[] = [];
  const visorGlitches: (1 | 2)[] = [];
  const armSevers: ArmSeverEvent[] = [];
  const armDeaths: ('L' | 'R')[] = [];
  const chokeBlows: { intakeIndex: number; damage: number; platesStripped: number }[] = [];
  const swallows: { intakeIndex: number; corpseId: string | null; healed: number; newPlateCount: number }[] = [];
  const flungCorpses: { side: 'L' | 'R'; corpseId: string | null }[] = [];
  const slamImpacts: { side: 'L' | 'R'; vulnSeconds: number }[] = [];
  const rakeHits: ('L' | 'R')[] = [];
  const airstrikeImpacts: { strikeNumber: 1 | 2 | 3; coreState: string; coreHealth: number }[] = [];
  let deathSloughDone = false;

  const callbacks: RemainderCallbacks = {
    onPhaseChange: (next, prev) => phases.push({ next, prev }),
    onSignal: (sig) => signals.push(sig),
    onDirectorCall: (call, payload) => calls.push({ call, payload }),
    onMove: (payload) => moves.push(payload),
    onLidMove: (move, brakeIndex) => lidMoves.push({ move, brakeIndex }),
    onVisorGlitch: (level) => visorGlitches.push(level),
    onArmSever: (ev) => armSevers.push(ev),
    onArmDie: (side) => armDeaths.push(side),
    onBomberChokeBlow: (intakeIndex, _pos, damage, platesStripped) =>
      chokeBlows.push({ intakeIndex, damage, platesStripped }),
    onIntakeSwallow: (intakeIndex, corpseId, healed, newPlateCount) =>
      swallows.push({ intakeIndex, corpseId, healed, newPlateCount }),
    onCorpseFlung: (side, _origin, _target, corpseId) => flungCorpses.push({ side, corpseId }),
    onArmSlamImpact: (side, _target, vulnSeconds) => slamImpacts.push({ side, vulnSeconds }),
    onArmRakeHit: (side) => rakeHits.push(side),
    onBoreAirstrikeImpact: (strikeNumber, _target, coreState, coreHealth) =>
      airstrikeImpacts.push({ strikeNumber, coreState, coreHealth }),
    onDeathSloughComplete: () => {
      deathSloughDone = true;
    },
  };

  const animSink: RemainderAnimSink = {
    play: vi.fn(() => 1),
    playLid: vi.fn(() => 1),
    syncState: vi.fn(),
  };

  const boss = new RemainderBossController({
    config: overrides?.config,
    callbacks,
    animSink,
  });

  return {
    boss,
    animSink,
    phases,
    signals,
    calls,
    moves,
    lidMoves,
    visorGlitches,
    armSevers,
    armDeaths,
    chokeBlows,
    swallows,
    flungCorpses,
    slamImpacts,
    rakeHits,
    airstrikeImpacts,
    isDeathSloughDone: () => deathSloughDone,
  };
}

/** Helper to advance past Phase 1 cleanly into Phase 2 with both arms emerged. */
function advanceToPhase2Ready(boss: RemainderBossController): void {
  boss.wake({ skipIntro: true });
  // Open & break all 3 intakes
  for (const idx of [0, 1, 2] as const) {
    boss.openIntake(idx);
  }
  boss.update(1.0); // intakes gape open
  for (const idx of [0, 1, 2] as const) {
    if (boss.getIntakeView(idx).state !== 'gaping') {
      boss.openIntake(idx);
      boss.update(1.0);
    }
    boss.damageIntake(idx, 2000);
  }
  // Finish `arm_emerge` (3.0 s)
  boss.update(3.1);
}

/** Helper to advance into Phase 3 with Crown exposed and Lid Brakes active. */
function advanceToPhase3Ready(boss: RemainderBossController): void {
  advanceToPhase2Ready(boss);
  // Sever both arms to trigger Phase 3
  boss.damageArmSegment('L', 6, 1100);
  boss.damageArmSegment('R', 5, 1100);
  // Let `arm_brace_lid` (3.0 s) and `core_expose` (2.5 s) finish
  boss.update(3.1);
}

describe('RemainderBossController', () => {
  describe('Phase 1 — Receiving (Intakes, Corpse Eating, Starvation & Bomber Choke)', () => {
    it('wakes into receiving, opens first intake on first_gape, and blocks damage while shut', () => {
      const h = makeHarness();
      expect(h.boss.bossId).toBe(SUMP_NEW_BOSSES.remainder);
      expect(h.boss.getPhase()).toBe('dormant');

      h.boss.wake();
      expect(h.boss.getPhase()).toBe('receiving');
      expect(h.moves.some((m) => m.move === 'wake')).toBe(true);

      // Intake 0 is shut before wake's `first_gape` at 3.0 s
      const blocked = h.boss.damageIntake(0, 300);
      expect(blocked.blocked).toBe(true);
      expect(blocked.reason).toBe('intake_shut');
      expect(blocked.appliedDamage).toBe(0);

      // Step through wake (4.0 s -> first_gape at 3.0 s -> intake_gape open at 3.8 s)
      h.boss.update(4.1);
      expect(h.boss.getIntakeView(0).state).toBe('gaping');
      expect(h.moves.some((m) => m.move === 'intake_gape' && m.intakeIndex === 0)).toBe(true);
      expect(h.moves.some((m) => m.move === 'intake_draw' && m.intakeIndex === 0)).toBe(true);
      expect(h.moves.some((m) => m.move === 'idle_breathe')).toBe(true);

      const hit = h.boss.damageIntake(0, 300);
      expect(hit.blocked).toBe(false);
      expect(hit.appliedDamage).toBe(300);
      expect(hit.remainingHealth).toBe(REMAINDER_CONFIG.intakeMaxHealth - 300);
    });

    it('pulls intact corpses into gaping intakes, heals, grows scab plates, and reduces damage until shed', () => {
      const h = makeHarness();
      h.boss.wake({ skipIntro: true });
      h.boss.update(1.0); // intake 0 gaping
      expect(h.boss.getIntakeView(0).state).toBe('gaping');

      // Wound intake 0 first so healing is observable
      h.boss.damageIntake(0, 400);
      expect(h.boss.getIntakeView(0).health).toBe(800);

      // Place an intact corpse 6 m in front of intake 0 (within 16 m suction radius)
      const mawPos = h.boss.getIntakeView(0).mawPosition;
      h.boss.registerCorpse({
        id: 'corpse_1',
        position: new THREE.Vector3(mawPos.x, 0, mawPos.z - 6),
      });

      // Step until corpse is sucked in and `eaten` mark (0.5 s into intake_swallow) fires
      h.boss.update(2.0);
      expect(h.swallows.length).toBe(1);
      expect(h.swallows[0]!.corpseId).toBe('corpse_1');
      expect(h.swallows[0]!.healed).toBe(REMAINDER_CONFIG.corpseHealAmount);
      expect(h.boss.getIntakeView(0).health).toBe(800 + REMAINDER_CONFIG.corpseHealAmount);
      expect(h.boss.getScabPlateCount()).toBe(1);
      expect(h.moves.some((m) => m.move === 'intake_swallow')).toBe(true);
      expect(h.moves.some((m) => m.move === 'plate_grow' && m.plateIndex === 0)).toBe(true);

      // Wait for intake_swallow to finish and re-open intake 0 to test scab plate DR
      h.boss.update(1.0);
      h.boss.openIntake(0);
      h.boss.update(1.0);
      expect(h.boss.getIntakeView(0).state).toBe('gaping');

      const withPlate = h.boss.damageIntake(0, 100);
      expect(withPlate.damageReduction).toBeCloseTo(REMAINDER_CONFIG.plateDrPerPlate, 5);
      expect(withPlate.appliedDamage).toBeCloseTo(100 * (1 - REMAINDER_CONFIG.plateDrPerPlate), 5);

      // Shooting the scab plate sheds it and restores full damage
      const shed = h.boss.damageScabPlate(0, REMAINDER_CONFIG.plateMaxHealth);
      expect(shed.shed).toBe(true);
      expect(h.boss.getScabPlateCount()).toBe(0);
      expect(h.moves.some((m) => m.move === 'plate_shed' && m.plateIndex === 0)).toBe(true);

      const withoutPlate = h.boss.damageIntake(0, 100);
      expect(withoutPlate.damageReduction).toBe(0);
      expect(withoutPlate.appliedDamage).toBe(100);
    });

    it('denies feeding when corpses are burned with the Kiln or gibbed (starvation counterplay)', () => {
      const h = makeHarness();
      h.boss.wake({ skipIntro: true });
      h.boss.update(1.0); // intake 0 gaping

      const mawPos = h.boss.getIntakeView(0).mawPosition;
      h.boss.registerCorpse({
        id: 'corpse_burned',
        position: new THREE.Vector3(mawPos.x, 0, mawPos.z - 4),
      });
      h.boss.registerCorpse({
        id: 'corpse_gibbed',
        position: new THREE.Vector3(mawPos.x + 1, 0, mawPos.z - 3),
      });

      // Burn one with the Kiln, gib the other
      expect(h.boss.burnCorpse('corpse_burned')).toBe(true);
      expect(h.boss.gibCorpse('corpse_gibbed')).toBe(true);

      const startBurnPos = h.boss.getCorpse('corpse_burned')!.position.clone();
      h.boss.update(2.0);

      // Neither corpse moves toward intake or gets swallowed
      expect(h.boss.getCorpse('corpse_burned')!.position.distanceTo(startBurnPos)).toBe(0);
      expect(h.swallows.length).toBe(0);
      expect(h.boss.getScabPlateCount()).toBe(0);

      // Direct feed attempts on burned/gibbed corpses are also rejected
      expect(h.boss.feedCorpse(0, 'corpse_burned')).toBe(false);
      expect(h.boss.feedCorpse(0, 'corpse_gibbed')).toBe(false);
    });

    it('triggers Bomber tank choke (2.6 s swell + blow at 2.0 s) dealing 65% HP and stripping scab plates', () => {
      const h = makeHarness();
      h.boss.wake({ skipIntro: true });
      h.boss.update(1.0); // intake 0 gaping

      // Grow 4 scab plates first by feeding 4 corpses to intake 0 across cycles
      for (let i = 0; i < 4; i++) {
        if (h.boss.getIntakeView(0).state !== 'gaping') {
          h.boss.openIntake(0);
          h.boss.update(1.0);
        }
        expect(h.boss.feedCorpse(0)).toBe(true);
        h.boss.update(1.3);
      }
      expect(h.boss.getScabPlateCount()).toBe(4);

      // Re-open intake 0 and feed a live Bomber tank
      h.boss.openIntake(0);
      h.boss.update(1.0);
      expect(h.boss.getIntakeView(0).state).toBe('gaping');

      expect(h.boss.feedBomberTank(0)).toBe(true);
      expect(h.boss.getIntakeView(0).state).toBe('choked');
      expect(h.moves.some((m) => m.move === 'intake_choke' && m.intakeIndex === 0)).toBe(true);

      // Before blow mark (2.0 s), intake is still swelling
      h.boss.update(1.5);
      expect(h.chokeBlows.length).toBe(0);

      // Cross 2.0 s blow mark -> massive 65% HP chunk bypassing plate DR + 3 plates stripped
      h.boss.update(0.6);
      expect(h.chokeBlows.length).toBe(1);
      expect(h.chokeBlows[0]!.damage).toBeCloseTo(
        REMAINDER_CONFIG.intakeMaxHealth * REMAINDER_CONFIG.bomberChokeDamageFrac,
        5,
      );
      expect(h.chokeBlows[0]!.platesStripped).toBe(REMAINDER_CONFIG.bomberChokePlatesStripped);
      expect(h.boss.getScabPlateCount()).toBe(1);
      expect(h.boss.getIntakeView(0).health).toBeCloseTo(
        REMAINDER_CONFIG.intakeMaxHealth * (1 - REMAINDER_CONFIG.bomberChokeDamageFrac),
        5,
      );

      // Second Bomber choke on the wounded intake instantly breaks it!
      h.boss.update(0.7); // finish choke -> shut
      h.boss.openIntake(0);
      h.boss.update(1.0);
      expect(h.boss.feedBomberTank(0)).toBe(true);
      h.boss.update(2.1);
      expect(h.boss.getIntakeView(0).state).toBe('broken');
      expect(h.moves.some((m) => m.move === 'intake_break' && m.intakeIndex === 0)).toBe(true);
    });

    it('automatically triggers intake_choke when suction pulls a live Bomber with an intact tank into a gaping intake', () => {
      const h = makeHarness();
      h.boss.wake({ skipIntro: true });
      h.boss.update(1.0); // intake 0 gaping

      const mawPos = h.boss.getIntakeView(0).mawPosition;
      h.boss.registerCorpse({
        id: 'bomber_live_1',
        position: new THREE.Vector3(mawPos.x, 0, mawPos.z - 5),
        isBomber: true,
        bomberTankIntact: true,
      });

      // Pull Bomber into intake (~0.5 s) + wait past blow mark (2.0 s)
      h.boss.update(3.0);
      expect(h.boss.getCorpse('bomber_live_1')?.consumed).toBe(true);
      expect(h.chokeBlows.length).toBe(1);
      expect(h.boss.getIntakeView(0).health).toBeCloseTo(
        REMAINDER_CONFIG.intakeMaxHealth * (1 - REMAINDER_CONFIG.bomberChokeDamageFrac),
        5,
      );
    });

    it('destroying all 3 intakes emits remainderIntakesDown and transitions to Phase 2 (arrears)', () => {
      const h = makeHarness();
      h.boss.wake({ skipIntro: true });

      for (const idx of [0, 1, 2] as const) {
        if (h.boss.getIntakeView(idx).state === 'shut') {
          h.boss.openIntake(idx);
        }
        h.boss.update(1.0);
        const res = h.boss.damageIntake(idx, REMAINDER_CONFIG.intakeMaxHealth);
        expect(res.brokeIntake).toBe(true);
      }

      expect(h.signals).toContain(SUMP_SIGNALS.remainderIntakesDown);
      expect(h.boss.getPhase()).toBe('arrears');
      expect(h.visorGlitches).toEqual([1]);
      expect(h.calls).toContainEqual({
        call: SUMP_CALLS.visorInterferencePulse,
        payload: { level: 1 },
      });
    });
  });

  describe('Phase 2 — Arrears (12-Segment Rope Arms, Severing & Visor Glitches)', () => {
    it('severs at the highest-damaged segment, drops tail segments, emits visor glitch 2, and keeps stump swinging until arm_die', () => {
      const h = makeHarness();
      advanceToPhase2Ready(h.boss);

      expect(h.boss.getPhase()).toBe('arrears');
      expect(h.visorGlitches).toEqual([1]);
      expect(h.boss.getArmView('L').activeSegments).toBe(12);
      expect(h.boss.getArmView('L').visualState).toBe('whole');

      // Spread damage across segments on Arm L; segment 5 takes the most damage!
      h.boss.damageArmSegment('L', 2, 200);
      h.boss.damageArmSegment('L', 8, 300);
      expect(h.armSevers.length).toBe(0);

      // Push pool past armSeverDamageThreshold (1000) with segment 5 highest (550 > 300 > 200)
      const severRes = h.boss.damageArmSegment('L', 5, 550);
      expect(severRes.severed).toBe(true);
      expect(severRes.severedAtSegment).toBe(5);
      expect(severRes.droppedSegments).toEqual([5, 6, 7, 8, 9, 10, 11]);
      expect(severRes.armDied).toBe(false);

      // Verify callback payload & arm stump visual state
      expect(h.armSevers.length).toBe(1);
      expect(h.armSevers[0]!.side).toBe('L');
      expect(h.armSevers[0]!.cutSegment).toBe(5);
      expect(h.armSevers[0]!.remainingSegments).toBe(5);
      expect(h.armSevers[0]!.droppedSegments).toEqual([5, 6, 7, 8, 9, 10, 11]);
      expect(h.armSevers[0]!.tailWorldPositions.length).toBe(7);

      expect(h.boss.getArmView('L').visualState).toBe('cut_5');
      expect(h.boss.getArmView('L').activeSegments).toBe(5);
      expect(h.moves.some((m) => m.move === 'arm_sever' && m.side === 'L' && m.segment === 5)).toBe(true);

      // First arm sever fires Visor Glitch Level 2
      expect(h.visorGlitches).toEqual([1, 2]);
      expect(h.calls).toContainEqual({
        call: SUMP_CALLS.visorInterferencePulse,
        payload: { level: 2 },
      });

      // Detached tail segments can no longer be hit
      const detachedHit = h.boss.damageArmSegment('L', 7, 100);
      expect(detachedHit.blocked).toBe(true);
      expect(detachedHit.reason).toBe('segment_detached');

      // Stump recovers from arm_sever (1.2 s) and continues swinging/attacking with shortened reach
      h.boss.update(4.2);
      expect(h.boss.getArmView('L').visualState).toBe('cut_5');
      expect(h.boss.getArmView('L').reachMeters).toBeCloseTo(
        REMAINDER_CONFIG.armFloorMaxReach * (5 / 12),
        4,
      );
      expect(h.boss.getPhase()).toBe('arrears'); // Arm R untouched, still Phase 2

      // Finishing the stump kills Arm L (`arm_die`)
      const killRes = h.boss.damageArmSegment('L', 3, 2000);
      expect(killRes.armDied).toBe(true);
      expect(h.boss.getArmView('L').visualState).toBe('dead');
      expect(h.armDeaths).toContain('L');
      expect(h.moves.some((m) => m.move === 'arm_die' && m.side === 'L')).toBe(true);
    });

    it('runs arm_sweep_low (jump & rendering pot cover), arm_slam (0.7 s vulnerability), arm_rake, and arm_grab_corpse -> arm_fling', () => {
      const h = makeHarness();
      advanceToPhase2Ready(h.boss);

      // Register a corpse so `arm_grab_corpse` -> `arm_fling` can execute in the cycle
      h.boss.registerCorpse({ id: 'floor_body', position: new THREE.Vector3(4, 0, 8) });

      // Step through Arm L's first attack: `arm_sweep_low` (cooldown 0.6 s + sweep_start at 1.0 s)
      const pot = POTS[0]!;
      const exposedPos = new THREE.Vector3(0, 0.5, 10);
      h.boss.update({ dt: 1.7, playerPos: exposedPos });
      expect(h.boss.getArmView('L').action).toBe('arm_sweep_low');

      // Exposed low point inside 120° arc is hit; jumping above 1.8 m avoids it
      expect(h.boss.isPointHitBySweep(exposedPos, 'L')).toBe(true);
      expect(h.boss.isPointHitBySweep(new THREE.Vector3(0, 2.2, 10), 'L')).toBe(false);

      // Standing behind a rendering pot shelters the player
      const behindPot = new THREE.Vector3(pot.at[0] * 1.15, 0.5, pot.at[2] * 1.15);
      expect(h.boss.isShelteredByPot(behindPot)).toBe(true);

      // Step into Arm R's `arm_slam` impact -> 0.7 s vulnerability window gives 1.5x damage
      h.boss.update({ dt: 2.0, playerPos: exposedPos });
      expect(h.slamImpacts.length).toBeGreaterThanOrEqual(1);
      const slammedSide = h.slamImpacts[0]!.side;
      expect(h.slamImpacts[0]!.vulnSeconds).toBeCloseTo(REMAINDER_CONFIG.armSlamVulnerabilityWindow, 5);
      expect(h.boss.getArmView(slammedSide).slamVulnerableLeft).toBeGreaterThan(0);

      const vulnHit = h.boss.damageArmSegment(slammedSide, 4, 100);
      expect(vulnHit.vulnerabilityBonus).toBe(true);
      expect(vulnHit.appliedDamage).toBeCloseTo(100 * REMAINDER_CONFIG.armSlamVulnerabilityMult, 5);

      // Continue cycling until corpse grab -> fling fires
      h.boss.update({ dt: 7.5, playerPos: exposedPos });
      expect(h.moves.some((m) => m.move === 'arm_grab_corpse')).toBe(true);
      expect(h.moves.some((m) => m.move === 'arm_fling')).toBe(true);
      expect(h.flungCorpses.length).toBeGreaterThanOrEqual(1);

      // Move player up onto the Terrace Ring -> next arm attack chooses `arm_rake`
      const terracePos = new THREE.Vector3(0, TERRACE.y, -TERRACE.innerR - 2);
      h.boss.update({ dt: 4.5, playerPos: terracePos });
      expect(h.moves.some((m) => m.move === 'arm_rake')).toBe(true);
      expect(h.rakeHits.length).toBeGreaterThanOrEqual(1);
    });

    it('transitions to Phase 3 when one arm dies and the other drops below threshold (or regenerates tendril if both killed)', () => {
      // Case A: Arm L dies, Arm R drops below threshold -> Arm R braces the Lid
      const hA = makeHarness();
      advanceToPhase2Ready(hA.boss);
      hA.boss.damageArmSegment('L', 4, 3000); // kills L
      expect(hA.boss.getPhase()).toBe('arrears');

      // Drop Arm R below 35% HP (without killing it)
      hA.boss.damageArmSegment('R', 5, 1650);
      expect(hA.signals).toContain(SUMP_SIGNALS.remainderArmsDown);
      expect(hA.boss.getPhase()).toBe('open_lid');
      expect(hA.boss.getArmView('R').isBracingLid).toBe(true);
      expect(hA.boss.getArmView('R').regeneratedTendril).toBe(false);

      // Case B: Kill Arm L, then one-shot kill Arm R -> regenerated brace tendril braces Lid
      const hB = makeHarness();
      advanceToPhase2Ready(hB.boss);
      hB.boss.damageArmSegment('L', 4, 3000);
      hB.boss.damageArmSegment('R', 4, 3000);
      expect(hB.boss.getPhase()).toBe('open_lid');
      expect(hB.boss.getArmView('R').isBracingLid).toBe(true);
      expect(hB.boss.getArmView('R').regeneratedTendril).toBe(true);
    });
  });

  describe('Phase 3 — Open the Lid (Twin Lid Brakes, 3 Bore Airstrikes & Death Slough)', () => {
    it('opens crown, destroys both Lid Brakes -> lid_half -> lid_open -> 3 Bore airstrikes -> Core burst -> remainderDead', () => {
      const h = makeHarness();
      advanceToPhase3Ready(h.boss);

      expect(h.boss.getPhase()).toBe('open_lid');
      expect(h.boss.getModelState().crown).toBe('open');
      expect(h.boss.getModelState().core).toBe('caged');
      expect(h.boss.getModelState().lid).toBe('closed');
      expect(h.boss.getBrakeView(0).state).toBe('active');
      expect(h.boss.getBrakeView(1).state).toBe('active');
      expect(h.moves.some((m) => m.move === 'arm_brace_lid')).toBe(true);
      expect(h.moves.some((m) => m.move === 'arm_brace_hold')).toBe(true);
      expect(h.moves.some((m) => m.move === 'core_expose')).toBe(true);

      // Bore airstrike is locked while Lid is closed
      const earlyStrike = h.boss.triggerBoreAirstrike();
      expect(earlyStrike.accepted).toBe(false);
      expect(earlyStrike.reason).toBe('lid_not_open');

      // Destroy Lid Brake 1 (`lid_brake_1`) -> `brake_destroyed` + `lid_half`
      const b1 = h.boss.damageLidBrake(0, REMAINDER_CONFIG.brakeMaxHealth);
      expect(b1.destroyed).toBe(true);
      expect(b1.lidOpenedStarted).toBe(false);
      expect(h.boss.getModelState().lid).toBe('half');
      expect(h.lidMoves.some((m) => m.move === 'brake_destroyed' && m.brakeIndex === 0)).toBe(true);
      expect(h.lidMoves.some((m) => m.move === 'lid_half')).toBe(true);

      // Destroy Lid Brake 2 (`lid_brake_2`) -> `lid_open` (4.0 s) + `lid_lost`
      const b2 = h.boss.damageLidBrake(1, REMAINDER_CONFIG.brakeMaxHealth);
      expect(b2.destroyed).toBe(true);
      expect(b2.lidOpenedStarted).toBe(true);
      expect(h.boss.getModelState().lid).toBe('opening');
      expect(h.lidMoves.some((m) => m.move === 'lid_open')).toBe(true);
      expect(h.moves.some((m) => m.move === 'lid_lost')).toBe(true);

      // Advance past `lid_lost` mark `falls` (0.6 s) and `lid_open` mark `open` (3.2 s)
      h.boss.update(3.3);
      expect(h.boss.getModelState().lid).toBe('open');
      expect(h.boss.getModelState().moonlightActive).toBe(true);
      expect(h.boss.isBoreAirstrikeUnlocked()).toBe(true);
      expect(h.signals).toContain(SUMP_SIGNALS.lidOpened);
      expect(h.boss.getArmView('L').isBracingLid).toBe(false);
      expect(h.boss.getArmView('R').isBracingLid).toBe(false);

      // Strike 1: `caged` -> `cracked_1`
      const s1 = h.boss.triggerBoreAirstrike();
      expect(s1).toEqual({ accepted: true, strikeNumber: 1 });
      // Cannot overlap another strike while airstrike_hit (2.0 s) is active
      expect(h.boss.triggerBoreAirstrike().reason).toBe('strike_in_progress');
      h.boss.update(2.1);
      expect(h.boss.getModelState().core).toBe('cracked_1');

      // Strike 2: `cracked_1` -> `cracked_2`
      const s2 = h.boss.triggerBoreAirstrike();
      expect(s2).toEqual({ accepted: true, strikeNumber: 2 });
      h.boss.update(2.1);
      expect(h.boss.getModelState().core).toBe('cracked_2');

      // Strike 3: `cracked_2` -> `burst` -> `death_slough` + `SUMP_SIGNALS.remainderDead`
      const s3 = h.boss.triggerBoreAirstrike();
      expect(s3).toEqual({ accepted: true, strikeNumber: 3 });
      h.boss.update(0.25); // cross impact mark at 0.2 s
      expect(h.boss.getModelState().core).toBe('burst');
      expect(h.boss.getPhase()).toBe('dead');
      expect(h.signals).toContain(SUMP_SIGNALS.remainderDead);
      expect(h.moves.some((m) => m.move === 'death_slough')).toBe(true);
      expect(h.airstrikeImpacts.map((a) => a.coreState)).toEqual(['cracked_1', 'cracked_2', 'burst']);

      // Advance through `death_slough` (6.0 s): core goes dark at 1.5 s, biomass sloughs at 5.5 s leaving steel column
      h.boss.update(1.6);
      expect(h.boss.getModelState().coreLit).toBe(false);
      expect(h.boss.getModelState().biomassSloughed).toBe(false);

      h.boss.update(4.5);
      expect(h.boss.getModelState().biomassSloughed).toBe(true);
      expect(h.boss.getModelState().steelColumnStanding).toBe(true);
      expect(h.boss.isDeathSloughComplete()).toBe(true);
      expect(h.isDeathSloughDone()).toBe(true);
    });

    it('allows heavy direct Core fire + Bore airstrikes to finish Core once the Lid is open (but caps Core HP before Lid opens)', () => {
      const h = makeHarness();
      advanceToPhase3Ready(h.boss);

      // Before Lid opens, heavy Core gunfire chips down to 15% floor without killing
      const preLid = h.boss.damageCore(5000);
      expect(preLid.hit).toBe(true);
      expect(preLid.bursted).toBe(false);
      expect(preLid.remainingHealth).toBeCloseTo(
        REMAINDER_CONFIG.coreMaxHealth * REMAINDER_CONFIG.coreMinHpBeforeLidOpenFrac,
        5,
      );
      expect(h.boss.getPhase()).toBe('open_lid');

      // Open the Lid by destroying both brakes
      h.boss.damageLidBrake(0, REMAINDER_CONFIG.brakeMaxHealth);
      h.boss.damageLidBrake(1, REMAINDER_CONFIG.brakeMaxHealth);
      h.boss.update(3.5);
      expect(h.boss.isBoreAirstrikeUnlocked()).toBe(true);

      // Now heavy Core fire can burst the weakened Core directly!
      const finish = h.boss.damageCore(600);
      expect(finish.bursted).toBe(true);
      expect(finish.coreState).toBe('burst');
      expect(h.boss.getPhase()).toBe('dead');
      expect(h.signals).toContain(SUMP_SIGNALS.remainderDead);
    });
  });

  describe('End-to-End 3-Phase Signal Order, Weakspots & AnimSink Contract', () => {
    it('emits all 4 canonical Sump signals in order and exposes all canonical weakspot keys', () => {
      const h = makeHarness();
      h.boss.wake({ skipIntro: true });
      h.boss.update(1.0);

      // Phase 1 weakspot check (`maw`)
      const p1Targets = h.boss.getWeakspotTargets();
      const maws = p1Targets.filter((t) => t.weakspotKey === SUMP_WEAKSPOTS.remainderIntakeMaw);
      expect(maws.length).toBe(3);
      expect(maws.some((m) => m.vulnerable)).toBe(true);

      // Complete Phase 1
      for (const idx of [0, 1, 2] as const) {
        h.boss.openIntake(idx);
      }
      h.boss.update(1.0);
      for (const idx of [0, 1, 2] as const) {
        if (h.boss.getIntakeView(idx).state !== 'gaping') {
          h.boss.openIntake(idx);
          h.boss.update(1.0);
        }
        h.boss.damageIntake(idx, 2000);
      }
      h.boss.update(3.1);

      // Phase 2 weakspot check (`armSegment` x24)
      const p2Targets = h.boss.getWeakspotTargets();
      const segTargets = p2Targets.filter((t) => t.weakspotKey === SUMP_WEAKSPOTS.remainderArmSegment);
      expect(segTargets.length).toBe(24);
      expect(segTargets.every((s) => s.vulnerable)).toBe(true);

      // Complete Phase 2
      h.boss.damageArmSegment('L', 7, 1200);
      h.boss.damageArmSegment('R', 4, 1200);
      h.boss.update(3.1);

      // Phase 3 weakspot check (`brake` x2 + `core` x1)
      const p3Targets = h.boss.getWeakspotTargets();
      expect(p3Targets.filter((t) => t.weakspotKey === SUMP_WEAKSPOTS.lidBrakeHousing).length).toBe(2);
      expect(p3Targets.filter((t) => t.weakspotKey === SUMP_WEAKSPOTS.remainderCore).length).toBe(1);

      // Complete Phase 3
      h.boss.damageLidBrake(0, 1000);
      h.boss.damageLidBrake(1, 1000);
      h.boss.update(3.5);
      for (let i = 0; i < 3; i++) {
        expect(h.boss.triggerBoreAirstrike().accepted).toBe(true);
        h.boss.update(2.1);
      }
      h.boss.update(6.0);

      expect(h.signals).toEqual([
        SUMP_SIGNALS.remainderIntakesDown,
        SUMP_SIGNALS.remainderArmsDown,
        SUMP_SIGNALS.lidOpened,
        SUMP_SIGNALS.remainderDead,
      ]);
      expect(h.visorGlitches).toEqual([1, 2]);
      expect(h.boss.getHudState().overallProgress).toBe(0);
      expect(h.animSink.play).toHaveBeenCalled();
      expect(h.animSink.playLid).toHaveBeenCalled();
      expect(h.animSink.syncState).toHaveBeenCalled();
    });
  });
});

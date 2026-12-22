import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  MISPRINT_WINCHES,
  SUMP_ANCHORS,
  SUMP_NEW_BOSSES,
  SUMP_NEW_ENEMIES,
  SUMP_SIGNALS,
  SUMP_WEAKSPOTS,
} from '../../ids';
import type { MisprintWinchKind, SumpSignalName } from '../../ids';
import {
  HANG,
  LV,
  SUMP_WORKS_ANCHORS,
  WINCHES,
} from '../../../../world/map/sumpWorks/plan';
import {
  MISPRINT_BOSS_ID,
  MISPRINT_DOWN_SIGNAL,
  MISPRINT_STATS,
  MISPRINT_TIMING,
  MISPRINT_WINCH_WEAKSPOT,
  MisprintBossController,
  WINCH_TIMING,
} from './controller';
import type {
  FeedCloneSpawnEvent,
  FirstTetherSlingEvent,
  MisprintAttackHitEvent,
  MisprintBoneName,
  MisprintMoveName,
  MisprintRegrowMove,
  MisprintThrowEvent,
} from './controller';

/** Helper: move Misprint directly under a specific winch so that winch is guaranteed nearest. */
function moveNearWinch(boss: MisprintBossController, kind: MisprintWinchKind): void {
  const anchor = SUMP_WORKS_ANCHORS[WINCHES[kind].anchor];
  boss.setPosition(anchor.at[0], LV.floor, anchor.at[2]);
}

/** Helper: knock Misprint down to threshold, destroy the opened winch, and finish its cut anim. */
function destroyWinchThroughThreshold(
  boss: MisprintBossController,
  kind: MisprintWinchKind,
  playerPos = new THREE.Vector3(0, 0, 15),
): void {
  moveNearWinch(boss, kind);
  const dmg = boss.damageBody(boss.maxHp);
  expect(dmg.triggeredCollapse).toBe(true);
  expect(dmg.openedWinch).toBe(kind);
  expect(boss.getWinch(kind).state).toBe('open');

  const res = boss.damageWinch(kind, MISPRINT_STATS.winchHp, SUMP_WEAKSPOTS.misprintWinchShutter);
  expect(res.destroyed).toBe(true);
  expect(boss.getWinch(kind).state).toBe('destroyed');
  expect(boss.phase).toBe('winch_cut');
  expect(boss.currentMove).toBe(`winch_cut_${kind}`);

  // Finish winch_cut_* animation and return to combat
  boss.update(2.0, playerPos);
  expect(boss.phase).toBe('combat');
}

describe('MisprintBossController — setup, canonical IDs & intro', () => {
  it('wires canonical Sump IDs, 3 winches from sumpWorks/plan.ts, and complete §5.1 move tables', () => {
    const boss = new MisprintBossController();

    expect(boss.id).toBe(SUMP_NEW_BOSSES.misprint);
    expect(MISPRINT_BOSS_ID).toBe('misprint');
    expect(MISPRINT_WINCH_WEAKSPOT).toBe(SUMP_WEAKSPOTS.misprintWinchShutter);
    expect(MISPRINT_DOWN_SIGNAL).toBe(SUMP_SIGNALS.misprintDown);
    expect(MISPRINT_STATS.craneRailY).toBe(HANG.craneRail);
    expect(MISPRINT_STATS.winchHp).toBe(700);

    // Starts dormant at misprint_spawn hanging 5 m overhead
    const spawnAt = SUMP_WORKS_ANCHORS[SUMP_ANCHORS.works.misprintSpawn].at;
    expect(boss.phase).toBe('dormant');
    expect(boss.currentMove).toBe('hang_idle');
    expect(boss.position.toArray()).toEqual([...spawnAt]);

    // All 3 winches match plan.ts anchors, crane rail height 8.4 m, 700 HP, closed shutter
    const winches = boss.getWinches();
    expect(winches).toHaveLength(3);
    for (const kind of MISPRINT_WINCHES) {
      const w = boss.getWinch(kind);
      const expectedAnchor = SUMP_WORKS_ANCHORS[WINCHES[kind].anchor].at;
      expect(w.hp).toBe(700);
      expect(w.maxHp).toBe(700);
      expect(w.state).toBe('closed');
      expect(w.weakspotKey).toBe(SUMP_WEAKSPOTS.misprintWinchShutter);
      expect(w.position.toArray()).toEqual([...expectedAnchor]);
      expect(w.railStart.y).toBe(HANG.craneRail);
      expect(w.railEnd.y).toBe(HANG.craneRail);
      expect(w.shutterRadius).toBe(0.6);
    }

    // Verify all 28 boss moves and 7 winch moves from docs/notes/sump-models.md §5.1 exist
    expect(Object.keys(MISPRINT_TIMING)).toHaveLength(28);
    expect(Object.keys(WINCH_TIMING)).toHaveLength(7);
  });

  it('plays drop_in (3.0 s, feet_down at 2.2 s) on startEncounter and lowers Misprint to floor', () => {
    const marks: Array<[MisprintMoveName, string]> = [];
    const boss = new MisprintBossController({
      hooks: {
        onMoveMark: (move, mark) => marks.push([move, mark]),
      },
    });

    boss.startEncounter();
    expect(boss.phase).toBe('intro');
    expect(boss.currentMove).toBe('drop_in');

    // Ignores premature damage during intro drop
    const earlyHit = boss.damageBody(500);
    expect(earlyHit.applied).toBe(0);

    boss.update(2.2);
    expect(marks).toContainEqual(['drop_in', 'feet_down']);
    expect(boss.position.y).toBeCloseTo(LV.floor, 3);
    expect(boss.phase).toBe('intro');

    boss.update(0.85);
    expect(boss.phase).toBe('combat');
  });
});

describe('MisprintBossController — invulnerability floor & shutter lifecycle', () => {
  it('enforces 75% / 45% / 15% HP floors until all 3 winches are destroyed and deflects closed shutters', () => {
    const deflected: MisprintWinchKind[] = [];
    const boss = new MisprintBossController({
      startInCombat: true,
      hooks: {
        onWinchDeflect: kind => deflected.push(kind),
      },
    });

    // Closed shutters deflect damage
    for (const kind of MISPRINT_WINCHES) {
      const r = boss.damageWinch(kind, 500);
      expect(r.deflected).toBe(true);
      expect(r.applied).toBe(0);
      expect(r.reason).toBe('shutter_closed');
      expect(boss.getWinch(kind).hp).toBe(700);
    }
    expect(deflected).toEqual(['feed', 'repair', 'tether']);

    // Massive overkill with 3 winches alive clamps at 75% (3000) and collapses
    moveNearWinch(boss, 'feed');
    const r1 = boss.damageBody(999_999);
    expect(r1.hp).toBe(3000);
    expect(r1.clampedByFloor).toBe(true);
    expect(r1.triggeredCollapse).toBe(true);
    expect(r1.openedWinch).toBe('feed');
    expect(r1.triggeredDeath).toBe(false);
    expect(boss.isDyingOrDead).toBe(false);

    // Wrong weakspot key on open winch still deflects
    const wrongSpot = boss.damageWinch('feed', 300, 'not_a_shutter');
    expect(wrongSpot.deflected).toBe(true);
    expect(wrongSpot.reason).toBe('wrong_weakspot');
    expect(boss.getWinch('feed').hp).toBe(700);

    // Additional body hits during collapse do not bypass floor
    const duringCollapse = boss.damageBody(50_000);
    expect(duringCollapse.applied).toBe(0);
    expect(boss.hp).toBe(3000);

    // Destroy winch 1 -> floor drops to 45% (1800)
    boss.damageWinch('feed', 700);
    boss.update(2.0);
    expect(boss.survivingWinchCount).toBe(2);
    expect(boss.hpFloor).toBe(1800);

    // Massive overkill with 2 winches alive clamps at 45% (1800)
    moveNearWinch(boss, 'repair');
    const r2 = boss.damageBody(999_999);
    expect(r2.hp).toBe(1800);
    expect(r2.triggeredCollapse).toBe(true);
    expect(r2.openedWinch).toBe('repair');
    expect(boss.isDyingOrDead).toBe(false);

    boss.damageWinch('repair', 700);
    boss.update(2.0);
    expect(boss.survivingWinchCount).toBe(1);
    expect(boss.hpFloor).toBe(600);

    // Massive overkill with 1 winch alive clamps at 15% (600)
    moveNearWinch(boss, 'tether');
    const r3 = boss.damageBody(999_999);
    expect(r3.hp).toBe(600);
    expect(r3.triggeredCollapse).toBe(true);
    expect(r3.openedWinch).toBe('tether');
    expect(boss.isDyingOrDead).toBe(false);

    boss.damageWinch('tether', 700);
    boss.update(2.0);
    expect(boss.survivingWinchCount).toBe(0);
    expect(boss.hpFloor).toBe(0);
    expect(boss.getThresholdProgress().killable).toBe(true);
  });

  it('closes shutter and plays haul_up if the 10 s window expires before winch dies, preserving partial winch damage', () => {
    const events: string[] = [];
    const boss = new MisprintBossController({
      startInCombat: true,
      hooks: {
        onShutterOpen: k => events.push(`open:${k}`),
        onShutterClose: k => events.push(`close:${k}`),
        onHaulUp: k => events.push(`haul_up:${k}`),
        onMoveMark: (m, mark) => {
          if (m === 'collapse' || m === 'haul_up') events.push(`${m}:${mark}`);
        },
      },
    });

    moveNearWinch(boss, 'feed');
    boss.damageBody(1000);
    expect(boss.phase).toBe('collapsed');
    expect(boss.currentMove).toBe('collapse');
    expect(boss.getWinch('feed').state).toBe('open');
    expect(boss.getWinch('feed').openRemaining).toBe(10);

    // Deal partial damage (400 / 700) to open FEED winch
    const partial = boss.damageWinch('feed', 400);
    expect(partial.destroyed).toBe(false);
    expect(boss.getWinch('feed').hp).toBe(300);

    // Advance 9.5 s — shutter is still open, collapse 'down' mark fired
    boss.update(9.5);
    expect(boss.getWinch('feed').state).toBe('open');
    expect(events).toContain('collapse:down');

    // Advance past 10 s — shutter closes, Misprint plays haul_up, recovers re-collapse HP buffer
    boss.update(0.6);
    expect(boss.getWinch('feed').state).toBe('closed');
    expect(boss.getWinch('feed').hp).toBe(300); // partial winch damage preserved
    expect(boss.phase).toBe('haul_up');
    expect(boss.currentMove).toBe('haul_up');
    expect(boss.hp).toBeGreaterThan(boss.hpFloor);

    // Complete haul_up (1.8 s, mark 'up' at 1.5 s)
    boss.update(1.9);
    expect(events).toContain('haul_up:up');
    expect(boss.phase).toBe('combat');

    // Move near TETHER and hit threshold again -> TETHER (now nearest) opens instead of FEED
    moveNearWinch(boss, 'tether');
    const secondCollapse = boss.damageBody(1000);
    expect(secondCollapse.triggeredCollapse).toBe(true);
    expect(secondCollapse.openedWinch).toBe('tether');
    expect(boss.getWinch('tether').state).toBe('open');
    expect(boss.getWinch('feed').state).toBe('closed');
  });

  it('supports sphere hit-testing against winch shutter centres (0.6 m radius)', () => {
    const boss = new MisprintBossController({ startInCombat: true });
    const repair = boss.getWinch('repair');
    expect(boss.hitTestWinchShutter(repair.shutterCenter)).toBe('repair');
    expect(boss.hitTestWinchShutter(new THREE.Vector3(0, 0, 0))).toBeNull();
  });
});

describe('MisprintBossController — all 6 winch destruction orders & sump:misprint_down', () => {
  const permutations: readonly (readonly [MisprintWinchKind, MisprintWinchKind, MisprintWinchKind])[] = [
    ['feed', 'repair', 'tether'],
    ['feed', 'tether', 'repair'],
    ['repair', 'feed', 'tether'],
    ['repair', 'tether', 'feed'],
    ['tether', 'feed', 'repair'],
    ['tether', 'repair', 'feed'],
  ];

  for (const order of permutations) {
    it(`completes full boss kill & emits sump:misprint_down in order [${order.join(' -> ')}]`, () => {
      const signals: SumpSignalName[] = [];
      const deathMarks: string[] = [];
      const winchMarks: Array<[MisprintWinchKind, string]> = [];
      let misprintDownCount = 0;

      const boss = new MisprintBossController({
        startInCombat: true,
        hooks: {
          onSignal: s => signals.push(s),
          onMisprintDown: () => misprintDownCount++,
          onMoveMark: (move, mark) => {
            if (move === 'death_unregister') deathMarks.push(mark);
          },
          onWinchMark: (kind, _move, mark) => winchMarks.push([kind, mark]),
        },
      });

      for (const kind of order) {
        destroyWinchThroughThreshold(boss, kind);
      }

      // Every winch destroyed & line_falls mark fired for each
      expect(boss.survivingWinchCount).toBe(0);
      expect(boss.unslung).toBe(true);
      for (const kind of order) {
        expect(winchMarks).toContainEqual([kind, 'line_falls']);
      }
      expect(signals).toHaveLength(0);

      // Final kill triggers death_unregister (3.2 s)
      const kill = boss.damageBody(boss.hp + 100);
      expect(kill.triggeredDeath).toBe(true);
      expect(boss.phase).toBe('dying');
      expect(boss.currentMove).toBe('death_unregister');
      expect(signals).toHaveLength(0);

      // Halfway through death_unregister (1.85 s): 'split' fired, still dying
      boss.update(1.85);
      expect(deathMarks).toEqual(['split']);
      expect(boss.isDead).toBe(false);

      // Finish death_unregister (3.2 s total): 'still' fired + sump:misprint_down emitted once
      boss.update(1.4);
      expect(deathMarks).toEqual(['split', 'still']);
      expect(boss.phase).toBe('dead');
      expect(boss.isDead).toBe(true);
      expect(signals).toEqual([SUMP_SIGNALS.misprintDown]);
      expect(misprintDownCount).toBe(1);

      // Extra ticks never re-emit the signal
      boss.update(5.0);
      expect(signals).toEqual([SUMP_SIGNALS.misprintDown]);
      expect(misprintDownCount).toBe(1);
    });
  }
});

describe('MisprintBossController — FEED winch mechanics', () => {
  it('periodically runs feed_call -> drops 2-3 clone_haywire rejects, and stops permanently once FEED is cut', () => {
    const spawns: FeedCloneSpawnEvent[] = [];
    // Deterministic rng alternating between 2 and 3 clones
    let rngToggle = 0;
    const boss = new MisprintBossController({
      startInCombat: true,
      rng: () => (rngToggle++ % 2 === 0 ? 0.1 : 0.9),
      config: {
        feedCooldown: 4.0,
        repairCooldown: 999,
        tetherCooldown: 999,
      },
      hooks: {
        onSpawnFeedClones: e => spawns.push(e),
      },
    });

    // Advance until first feed_call triggers and hits mark 'drop' (1.2 s)
    boss.update(5.0);
    expect(spawns).toHaveLength(1);
    expect(spawns[0]!.enemyId).toBe(SUMP_NEW_ENEMIES.cloneHaywire);
    expect(spawns[0]!.count).toBe(2);
    expect(spawns[0]!.positions).toHaveLength(2);

    // Second feed_call spawns 3 clones
    boss.update(4.0);
    expect(spawns).toHaveLength(2);
    expect(spawns[1]!.count).toBe(3);
    expect(spawns[1]!.positions).toHaveLength(3);

    // Cut FEED winch
    destroyWinchThroughThreshold(boss, 'feed');
    expect(boss.isWinchAlive('feed')).toBe(false);
    expect(boss.triggerFeedCall()).toBe(false);

    // No further clones ever spawn
    boss.update(30.0);
    expect(spawns).toHaveLength(2);
  });
});

describe('MisprintBossController — REPAIR winch healing & limb regrowth', () => {
  it('enforces limb sever rules, heals on repair_stitch, regrows severed limbs via onRestoreLimb, and stops once REPAIR is cut', () => {
    const heals: number[] = [];
    const restored: Array<[MisprintBoneName, MisprintRegrowMove]> = [];

    const boss = new MisprintBossController({
      startInCombat: true,
      config: {
        feedCooldown: 999,
        repairCooldown: 4.0,
        tetherCooldown: 999,
        repairHealAmount: 300,
      },
      hooks: {
        onHeal: amount => heals.push(amount),
        onRestoreLimb: (bone, move) => restored.push([bone, move]),
      },
    });

    // While winches live, spine / neck / thighs cannot be severed; limbs & echo arm can
    expect(boss.canSeverLimb('spine')).toBe(false);
    expect(boss.canSeverLimb('neck')).toBe(false);
    expect(boss.canSeverLimb('thighL')).toBe(false);
    expect(boss.severLimb('spine')).toBe(false);

    expect(boss.severLimb('upperArmL')).toBe(true);
    expect(boss.severLimb('echoUpperArm')).toBe(true);
    expect(boss.severedLimbs).toContain('upperArmL');
    expect(boss.severedLimbs).toContain('echoUpperArm');

    // Chip body HP below max without hitting 75% collapse threshold or heavy stagger
    boss.damageBody(250);
    boss.damageBody(250);
    const hpBeforeRepair = boss.hp;
    expect(hpBeforeRepair).toBe(3500);

    // Trigger repair_stitch (2.4 s, mark 'healed' at 2.0 s) -> chains into regrow_arm_l (1.4 s, mark 'whole' at 1.2 s)
    expect(boss.triggerRepairStitch()).toBe(true);
    expect(boss.currentMove).toBe('repair_stitch');

    boss.update(2.1);
    expect(heals).toEqual([300]);
    expect(boss.hp).toBe(3800);

    // Finish repair_stitch -> transitions to regrow_arm_l
    boss.update(0.35);
    expect(boss.currentMove).toBe('regrow_arm_l');

    // Cross 'whole' mark (1.2 s) -> calls onRestoreLimb and marks limb pale/wet for 10 s
    boss.update(1.25);
    expect(restored).toEqual([['upperArmL', 'regrow_arm_l']]);
    expect(boss.severedLimbs).not.toContain('upperArmL');
    expect(boss.regrownWetLimbs).toContain('upperArmL');

    // Next periodic repair cycle triggers automatically and regrows echoUpperArm via regrow_echo
    boss.update(0.3); // finish regrow_arm_l; repairCooldown (4.0 s) expires and starts next repair_stitch
    expect(boss.currentMove).toBe('repair_stitch');
    boss.update(2.45);
    expect(boss.currentMove).toBe('regrow_echo');
    boss.update(1.3);
    expect(restored).toEqual([
      ['upperArmL', 'regrow_arm_l'],
      ['echoUpperArm', 'regrow_echo'],
    ]);

    // Regrown limb wetness expires after 10 s
    boss.update(10.5);
    expect(boss.regrownWetLimbs).toHaveLength(0);

    // Sever another limb, then cut REPAIR winch -> healing & regrowth disabled permanently
    expect(boss.severLimb('shinR')).toBe(true);
    destroyWinchThroughThreshold(boss, 'repair');
    expect(boss.isWinchAlive('repair')).toBe(false);
    expect(boss.triggerRepairStitch()).toBe(false);

    const healsBefore = heals.length;
    const restoredBefore = restored.length;
    boss.update(25.0);
    expect(heals).toHaveLength(healsBefore);
    expect(restored).toHaveLength(restoredBefore);
    expect(boss.severedLimbs).toContain('shinR');

    // Once all remaining winches are also cut, spine/neck/thighs become severable
    destroyWinchThroughThreshold(boss, 'feed');
    destroyWinchThroughThreshold(boss, 'tether');
    expect(boss.canSeverLimb('spine')).toBe(true);
    expect(boss.severLimb('neck')).toBe(true);
  });
});

describe('MisprintBossController — TETHER sling & permanent unslung knuckle-walking', () => {
  it('opens the live encounter with the warned west-rail pass before pursuing the player', () => {
    const warn = vi.fn(), first = vi.fn();
    const boss = new MisprintBossController({ hooks: { onSlingTelegraph: warn, onFirstTetherSling: first } });
    boss.startEncounter();
    const player = new THREE.Vector3(2, 0, 16);
    boss.update(3.3, player);
    expect(boss.currentMove).toBe('sling_windup');
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      laneId: 'lane_mid', from: new THREE.Vector3(0, 0, 3), to: new THREE.Vector3(-24, 0, 3),
    }));
    expect(first).not.toHaveBeenCalled();
    boss.update(1.6, player);
    expect(first).toHaveBeenCalledOnce();
    expect(boss.currentMove).toBe('sling_land');
  });

  it('executes sling_windup -> sling_fly -> sling_land, emits 8->6 Bailiff hook once, and drops permanently unslung on cut', () => {
    const moveHistory: MisprintMoveName[] = [];
    const firstSlingEvents: FirstTetherSlingEvent[] = [];
    const attackHits: MisprintAttackHitEvent[] = [];
    let unslungHookCalls = 0;

    const boss = new MisprintBossController({
      startInCombat: true,
      config: {
        feedCooldown: 999,
        repairCooldown: 999,
        tetherCooldown: 4.0,
      },
      hooks: {
        onMoveStart: m => moveHistory.push(m),
        onFirstTetherSling: e => firstSlingEvents.push(e),
        onAttackHit: e => attackHits.push(e),
        onUnslungTransition: () => unslungHookCalls++,
      },
    });

    // Trigger first tether sling down the central conveyor lane
    expect(boss.triggerTetherSling()).toBe(true);
    expect(boss.currentMove).toBe('sling_windup');

    // Cross 'taut' (0.9 s) -> enters sling_fly
    boss.update(0.95);
    expect(boss.currentMove).toBe('sling_fly');
    expect(boss.position.y).toBeCloseTo(MISPRINT_STATS.slingFlyHeight, 2);

    // Complete high-speed flight across lane_mid + sling_land (0.8 s, impact at 0.15 s)
    boss.update(2.2);
    expect(moveHistory).toContain('sling_windup');
    expect(moveHistory).toContain('sling_fly');
    expect(moveHistory).toContain('sling_land');
    expect(boss.position.y).toBeCloseTo(LV.floor, 2);

    // Scripted 8 -> 6 Bailiff loss hook fired once on lane_mid
    expect(firstSlingEvents).toEqual([
      { laneId: 'lane_mid', bailiffLossCount: 2, remainingBailiffs: 6 },
    ]);
    expect(attackHits.some(h => h.move === 'sling_land' && h.mark === 'impact')).toBe(true);

    // Second tether sling does NOT re-fire the first-sling Bailiff casualty hook
    expect(boss.triggerTetherSling()).toBe(true);
    boss.update(3.5);
    expect(firstSlingEvents).toHaveLength(1);

    // Cut TETHER first (while FEED & REPAIR still live!) -> permanent unslung knuckle-walking mode
    expect(boss.unslung).toBe(false);
    moveNearWinch(boss, 'tether');
    boss.damageBody(boss.maxHp);
    expect(boss.getWinch('tether').state).toBe('open');
    boss.damageWinch('tether', MISPRINT_STATS.winchHp);
    expect(boss.currentMove).toBe('winch_cut_tether');

    // Finish winch_cut_tether (1.6 s, mark 'falls' at 0.5 s) with no target -> unslung_idle
    boss.update(1.7);
    expect(boss.phase).toBe('combat');
    expect(boss.unslung).toBe(true);
    expect(unslungHookCalls).toBe(1);
    expect(boss.isWinchAlive('tether')).toBe(false);
    expect(boss.triggerTetherSling()).toBe(false);

    // Idle & chasing locomotion now exclusively use unslung_idle / unslung_walk
    expect(boss.currentMove).toBe('unslung_idle');
    boss.update(0.4, new THREE.Vector3(-18, 0, 12));
    expect(boss.currentMove).toBe('unslung_walk');
  });
});

describe('MisprintBossController — melee cycle, echo grab, goggle flare, stagger & Stage 2 anim adapter', () => {
  it('runs goggle_flare rush, fist_drag_swing, overhead_double, echo_grab -> throw_held, and stagger_heavy', () => {
    const moves: MisprintMoveName[] = [];
    const hits: MisprintAttackHitEvent[] = [];
    const throws: MisprintThrowEvent[] = [];
    let flareCount = 0;
    let grabCount = 0;
    const adapterPlay = vi.fn(() => 0);

    const boss = new MisprintBossController({
      startInCombat: true,
      anim: { play: adapterPlay },
      config: {
        feedCooldown: 999,
        repairCooldown: 999,
        tetherCooldown: 999,
        meleeCooldown: 0.2,
        echoGrabCooldown: 0.2,
        goggleFlareCooldown: 0.2,
      },
      hooks: {
        onMoveStart: m => moves.push(m),
        onAttackHit: e => hits.push(e),
        onGoggleFlare: () => flareCount++,
        onEchoGrab: () => grabCount++,
        onThrowHeld: e => throws.push(e),
      },
    });

    // Mid-range target triggers goggle_flare (0.8 s, flash at 0.5 s) -> high-speed rush
    boss.update(6.0, new THREE.Vector3(0, 0, 16));
    expect(moves).toContain('goggle_flare');
    expect(flareCount).toBeGreaterThanOrEqual(1);

    // Point-blank target triggers echo_grab (1.0 s, grab 0.5 s) -> throw_held (0.9 s, release 0.4 s)
    const closeTarget = new THREE.Vector3(boss.position.x, 0, boss.position.z + 1.8);
    boss.update(3.0, closeTarget);
    expect(moves).toContain('echo_grab');
    expect(grabCount).toBeGreaterThanOrEqual(1);
    expect(moves).toContain('throw_held');
    expect(throws.length).toBeGreaterThanOrEqual(1);

    // Sever echo arm so melee cycle exercises fist_drag_swing & overhead_double cleanly
    hits.length = 0;
    expect(boss.severLimb('echoUpperArm')).toBe(true);
    boss.update(5.0, new THREE.Vector3(boss.position.x, 0, boss.position.z + 2.5));
    expect(moves).toContain('fist_drag_swing');
    expect(moves).toContain('overhead_double');
    expect(hits.some(h => h.move === 'fist_drag_swing' && h.mark === 'hit' && h.hitTarget)).toBe(true);
    expect(hits.some(h => h.move === 'overhead_double' && h.mark === 'hit')).toBe(true);
    // Because echoUpperArm was severed, overhead_double's echo follow-up 'hit2' does not deal damage
    expect(hits.some(h => h.move === 'overhead_double' && h.mark === 'hit2')).toBe(false);

    // Heavy stagger hit interrupts combat with stagger_heavy (1.1 s)
    const staggerRes = boss.damageBody(50, { stagger: true });
    expect(staggerRes.triggeredStagger).toBe(true);
    expect(boss.currentMove).toBe('stagger_heavy');

    // Stage 2 animation adapter received play calls for boss moves
    expect(adapterPlay).toHaveBeenCalled();
  });
});

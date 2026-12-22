import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TiamatAlly } from '../../allies/tiamat/controller';
import type { Ctx } from '../../core/contracts';
import { EventBus } from '../../core/events';
import { RunReport } from '../../ui/runreport';
import { SLURRY_TRENCH } from '../../world/map/sumpRim/plan';
import { MissionRunner } from '../runner';
import type { Mission, MissionHost, Script, Step } from '../types';
import {
  clearSeraphimSeeded,
  clearSumpChain,
  isSeraphimSeeded,
  loadSumpChain,
  SUMP_INITIAL_BAILIFFS,
} from './chain';
import {
  ALL_SUMP_DIRECTOR_CALLS,
  isSumpMissionId,
  SUMP_EXTRA_CALLS,
  SUMP_MISSION_IDS,
  SumpDirector,
  VAT_STATS_LINE_IDS,
  type SumpDirectorOptions,
} from './director';
import {
  MISPRINT_WINCHES,
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_MISSIONS,
  SUMP_POWER,
  SUMP_SIGNALS,
  SUMP_SPEAKERS,
  SUMP_WEAKSPOTS,
} from './ids';
import { sumpDeepMission } from './missions/deep';
import { sumpKettleMission } from './missions/kettle';
import { sumpRimMission } from './missions/rim';
import { sumpWorksMission } from './missions/works';
import { SumpSfx } from './sfx';

// ---- Headless Test Storage & Harness Helpers ------------------------------------------------------------------

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function createNoopHost(): MissionHost {
  return {
    playerAt: () => {},
    listen: () => () => {},
    speak: (_line, done) => done(),
    hush: () => {},
    objectives: () => {},
    hint: () => {},
    banner: () => {},
    door: (_id, _def, _open, _sec, done) => done(),
    squad: () => {},
    release: () => {},
    sweep: () => {},
    drill: () => false,
    place: () => {},
    vehicle: () => {},
    boss: () => {},
    health: () => 1,
    arrived: () => true,
    rounds: () => Infinity,
    give: () => {},
    grenades: () => {},
    rack: () => {},
    drop: () => {},
    cutscene: (_id, _scene, done) => done(false),
    ride: (_seat, _route, done) => done(),
    sortie: (_over, done) => done(),
    frame: (_act, _at, done) => done(),
    roster: () => {},
    callins: () => {},
    battle: () => {},
    stop: () => {},
    adapt: () => {},
    field: () => {},
    threat: () => {},
    music: () => {},
    call: () => {},
    deploy: () => {},
    saved: () => {},
    finished: () => {},
  };
}

interface MockCtxBundle {
  ctx: Ctx;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  events: EventBus<Record<string, unknown>>;
  playerPos: THREE.Vector3;
  playerVel: THREE.Vector3;
  flashes: Array<{ pos: THREE.Vector3; color: THREE.ColorRepresentation; intensity: number; radius: number }>;
}

function createMockCtx(): MockCtxBundle {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 500);
  camera.position.set(0, 1.7, 0);
  const events = new EventBus<Record<string, unknown>>();
  const playerPos = new THREE.Vector3(0, 0, 0);
  const playerVel = new THREE.Vector3(0, 0, 0);
  const flashes: MockCtxBundle['flashes'] = [];

  const ctx = {
    events,
    render: {
      scene,
      camera,
      lights: {
        flash: (
          pos: THREE.Vector3,
          color: THREE.ColorRepresentation,
          intensity: number,
          radius: number,
        ) => {
          flashes.push({ pos: pos.clone(), color, intensity, radius });
        },
      },
    },
    player: {
      position: playerPos,
      velocity: playerVel,
      teleport: (to: THREE.Vector3) => { playerPos.copy(to); },
      health: 92,
      armor: 64,
      weapons: {
        ids: ['rifle', 'kiln', 'rocket'],
        activeIndex: 1,
        ammoByWeapon: { rifle: 180, kiln: 120, rocket: 6 },
      },
    },
    audio: {},
  } as unknown as Ctx;

  return { ctx, scene, camera, events, playerPos, playerVel, flashes };
}

/** Clones a mission's lines array shallowly so `vatStatsInject` text mutations never leak across tests. */
function cloneMissionForTest(mission: Mission): Mission {
  return {
    ...mission,
    lines: mission.lines.map(l => ({ ...l })),
  };
}

function createHarness(
  mission: Mission = sumpRimMission,
  options: SumpDirectorOptions = {},
) {
  const bundle = createMockCtx();
  const clonedMission = cloneMissionForTest(mission);
  const runner = new MissionRunner(clonedMission, createNoopHost());
  const signals: string[] = [];
  const origSignal = runner.signal.bind(runner);
  vi.spyOn(runner, 'signal').mockImplementation((name: string) => {
    signals.push(name);
    origSignal(name);
  });

  const sfx = options.sfx ?? new SumpSfx({ context: null });
  const director = new SumpDirector(bundle.ctx, runner, undefined, () => false, {
    sfx,
    ...options,
  });

  return { ...bundle, runner, signals, sfx, director, mission: clonedMission };
}

/** Recursively collects every `{ do: 'call', name, arg }` step inside a mission script. */
function collectMissionCalls(mission: Mission): Array<{ name: string; arg?: string }> {
  const out: Array<{ name: string; arg?: string }> = [];
  const walk = (steps: Script | undefined): void => {
    if (!steps) return;
    for (const step of steps as readonly Step[]) {
      if (step.do === 'call') {
        out.push({ name: step.name, arg: step.arg });
      }
    }
  };
  for (const beat of mission.beats) {
    walk(beat.start);
    if (beat.cues) {
      for (const cue of beat.cues) walk(cue.run);
    }
  }
  return out;
}

/** Minimal mock of `TiamatAlly` satisfying `SumpTiamatSector` & `tiamatLeapJuggernaut`. */
function createMockTiamatAlly() {
  let friendly = false;
  let sectorConstraint: unknown = null;
  let action = 'idle';
  let leapTarget: THREE.Vector3 | null = null;
  let leapOnImpact: ((at: THREE.Vector3) => void) | null = null;
  let leapTimer = 0;

  const mock = {
    deployed: true,
    alive: true,
    position: new THREE.Vector3(56, 6, 0),
    velocity: new THREE.Vector3(0, 0, 0),
    yaw: -Math.PI / 2,
    get isFriendly() {
      return friendly;
    },
    get status() {
      return { action };
    },
    setPurelyFriendly(flag: boolean) {
      friendly = flag;
    },
    setSectorConstraint(constraint: unknown) {
      sectorConstraint = constraint;
    },
    getSectorConstraint() {
      return sectorConstraint;
    },
    triggerLeapSlam(
      target: THREE.Vector3,
      _force?: boolean,
      opts?: { onImpact?: (at: THREE.Vector3) => void },
    ) {
      leapTarget = target.clone();
      leapOnImpact = opts?.onImpact ?? null;
      action = 'leap_air';
      leapTimer = 0.2;
      return true;
    },
    triggerJuggernautRip(
      jugg: unknown,
      _force?: boolean,
      onRip?: (j: unknown, at: THREE.Vector3) => void,
    ) {
      action = 'jugg_rip_tear';
      onRip?.(jugg, mock.position.clone());
      action = 'idle';
      return true;
    },
    triggerTaunt(kind: string) {
      action = kind;
      return true;
    },
    stepMock(dt: number) {
      if (action === 'leap_air' && leapTarget) {
        leapTimer -= dt;
        if (leapTimer <= 0) {
          const dest = leapTarget.clone();
          const cb = leapOnImpact;
          mock.position.copy(dest);
          action = 'idle';
          leapTarget = null;
          leapOnImpact = null;
          cb?.(dest);
        }
      }
    },
  };

  return mock as unknown as TiamatAlly & { readonly isFriendly: boolean; stepMock(dt: number): void };
}

// ---- Test Lifecycle -------------------------------------------------------------------------------------------

beforeEach(() => {
  vi.stubGlobal('sessionStorage', createMemoryStorage());
  vi.stubGlobal('localStorage', createMemoryStorage());
  clearSumpChain();
  clearSeraphimSeeded();
});

afterEach(() => {
  clearSumpChain();
  clearSeraphimSeeded();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ---- Tests ----------------------------------------------------------------------------------------------------

describe('SumpDirector — Mission Registry & Construction', () => {
  it('recognizes all 4 Sump mission IDs and rejects non-Sump IDs', () => {
    expect(SUMP_MISSION_IDS.size).toBe(4);
    expect(isSumpMissionId(SUMP_MISSIONS.rim)).toBe(true);
    expect(isSumpMissionId(SUMP_MISSIONS.works)).toBe(true);
    expect(isSumpMissionId(SUMP_MISSIONS.deep)).toBe(true);
    expect(isSumpMissionId(SUMP_MISSIONS.kettle)).toBe(true);
    expect(isSumpMissionId('crossfire_airbase')).toBe(false);
    expect(isSumpMissionId('outpost')).toBe(false);
  });

  it('constructs with the exact 2-arg CrossfireDirector signature in headless Node', () => {
    const bundle = createMockCtx();
    const runner = new MissionRunner(cloneMissionForTest(sumpRimMission), createNoopHost());
    const director = new SumpDirector(bundle.ctx, runner);
    expect(() => director.ensureBuilt()).not.toThrow();
    expect(() => director.update(0.016)).not.toThrow();
    expect(() => director.clear()).not.toThrow();
    expect(() => director.reset()).not.toThrow();
  });
});

describe('SumpDirector — Exhaustive Call Dispatch Coverage', () => {
  it('handles every canonical SUMP_CALLS entry and every SUMP_EXTRA_CALLS entry without unhandled warnings', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { director } = createHarness(sumpKettleMission);

    const sampleArgs: Partial<Record<string, string>> = {
      [SUMP_CALLS.setDarkness]: 'deep',
      [SUMP_EXTRA_CALLS.bailiffStage]: 'rear',
      [SUMP_EXTRA_CALLS.breachGlass]: '0',
      [SUMP_CALLS.lampSnapOff]: SUMP_ANCHORS.deep.tallowLamps.join(','),
      [SUMP_CALLS.flareFireSpill]: SUMP_ANCHORS.deep.flareFireSpill,
      [SUMP_CALLS.bailiffDropAbyss]: SUMP_ANCHORS.works.dropBailiffFall,
      [SUMP_CALLS.bailiffHoistHooks]: SUMP_ANCHORS.deep.tallowHoistPoint,
      [SUMP_CALLS.visorInterferencePulse]: SUMP_ANCHORS.kettle.remainderColumn,
      [SUMP_CALLS.seraphimShow48Cities]: SUMP_ANCHORS.kettle.hologramRing,
      [SUMP_CALLS.borePackmuleExtract]: `${SUMP_ANCHORS.kettle.exfilPackmuleDrop},${SUMP_ANCHORS.kettle.boreCenter}`,
      [SUMP_CALLS.tiamatHoldEastRim]: `${SUMP_ANCHORS.rim.tiamatEastAnchor},${SUMP_ANCHORS.rim.tiamatEastSurge1}`,
      [SUMP_CALLS.tiamatLeapRipJugg]: `${SUMP_ANCHORS.rim.tiamatLeapTarget},${SUMP_ANCHORS.rim.juggSpawn2}`,
      [SUMP_CALLS.tiamatReturnEastRim]: `${SUMP_ANCHORS.rim.tiamatEastAnchor},${SUMP_ANCHORS.rim.tiamatEastSurge2}`,
    };

    for (const callName of ALL_SUMP_DIRECTOR_CALLS) {
      expect(director.call(callName, sampleArgs[callName]), `call ${callName} should return true`).toBe(true);
    }
    // Visor alias
    expect(director.call('sump.councilReclaimVisor')).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();

    // Unknown call warns and returns false
    expect(director.call('sump.nonExistentCall')).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Invalid darkness grade warns and returns false
    expect(director.call(SUMP_CALLS.setDarkness, 'ultraviolet')).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('handles EVERY { do: "call" } step across all 4 authored Sump mission scripts', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missions: readonly Mission[] = [
      sumpRimMission,
      sumpWorksMission,
      sumpDeepMission,
      sumpKettleMission,
    ];

    let totalCalls = 0;
    for (const mission of missions) {
      const calls = collectMissionCalls(mission);
      expect(calls.length).toBeGreaterThan(0);
      const { director } = createHarness(mission);
      for (const { name, arg } of calls) {
        totalCalls += 1;
        expect(
          director.call(name, arg),
          `[${mission.id}] unhandled call "${name}" (arg="${arg ?? ''}")`,
        ).toBe(true);
      }
      director.reset();
    }

    expect(totalCalls).toBeGreaterThanOrEqual(30);
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe('SumpDirector — Part 1 (sump_rim): TIAMAT & Slurry Trench Guard', () => {
  it('enforces the Slurry Trench player boundary on sump_rim update(dt)', () => {
    const { director, playerPos, playerVel } = createHarness(sumpRimMission);
    director.ensureBuilt();

    // Attempt to dash/double-jump eastward past SLURRY_TRENCH.denyX
    playerPos.set(SLURRY_TRENCH.denyX + 6, 4, 0);
    playerVel.set(22, 5, 0);

    director.update(0.016);

    expect(playerPos.x).toBeLessThanOrEqual(SLURRY_TRENCH.denyX);
  });

  it('lifts the body of a player who falls in the trench out of it, and not only the camera', () => {
    const { ctx, director, playerPos } = createHarness(sumpRimMission);
    director.ensureBuilt();
    // `position` is a mirror: every frame it shows where the body is, and only `teleport` moves that.
    const body = new THREE.Vector3(24, -2.5, 40), player = ctx.player as unknown as { parked: boolean; grounded: boolean; teleport: ReturnType<typeof vi.fn> };
    player.teleport = vi.fn((to: THREE.Vector3) => { body.copy(to); playerPos.copy(to); });
    const frame = () => {
      playerPos.copy(body);
      director.update(0.016);
    };
    player.parked = true;
    frame();
    expect(player.teleport).not.toHaveBeenCalled();
    player.parked = false;
    frame();
    expect(body.x).toBeLessThan(SLURRY_TRENCH.x0);
    expect(body.y).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) frame();
    expect(player.teleport).toHaveBeenCalledOnce();

    // Thrown in beside the berm, where the bank itself is solid: back to where he last stood.
    player.grounded = true;
    body.set(15, 0, 18);
    frame();
    player.grounded = false;
    body.set(24, -2.5, 21);
    frame();
    expect(body.toArray()).toEqual([15, 0, 18]);
  });

  it('emits sump:tiamat_rip_done via fallback leap timer when running headless without TiamatAlly', () => {
    const { director, signals } = createHarness(sumpRimMission, { fallbackRipDuration: 0.5 });

    expect(director.call(SUMP_CALLS.tiamatHoldEastRim)).toBe(true);
    expect(director.tiamatMode).toBe('east_hold');

    expect(director.call(SUMP_CALLS.tiamatLeapRipJugg, 'tiamat_leap_target,jugg_spawn_2')).toBe(true);
    expect(director.tiamatMode).toBe('leap_juggernaut');

    director.update(0.3);
    expect(signals).not.toContain(SUMP_SIGNALS.tiamatRipDone);

    director.update(0.3);
    expect(signals).toContain(SUMP_SIGNALS.tiamatRipDone);
    expect(director.tiamatMode).toBe('east_hold');

    // Ramp overlook arg routes cleanly to ramp_farewell
    expect(director.call(SUMP_CALLS.tiamatReturnEastRim, 'tiamatRampOverlook,tiamat_east_anchor')).toBe(true);
    expect(director.tiamatMode).toBe('ramp_farewell');
  });

  it('drives a real SumpTiamatSector purely friendly and forwards sump:tiamat_rip_done when TiamatAlly is attached', () => {
    const tiamat = createMockTiamatAlly();
    const { director, signals } = createHarness(sumpRimMission, { tiamat });

    expect(director.call(SUMP_CALLS.tiamatHoldEastRim)).toBe(true);
    expect(tiamat.isFriendly).toBe(true);
    expect(director.tiamatMode).toBe('east_hold');

    expect(director.call(SUMP_CALLS.tiamatLeapRipJugg)).toBe(true);
    expect(director.tiamatMode).toBe('leap_juggernaut');

    // Advance mock TIAMAT + director until leap -> slam -> rip -> roar -> return-leap finishes
    for (let i = 0; i < 60; i++) {
      tiamat.stepMock(0.1);
      director.update(0.1);
    }

    expect(signals).toContain(SUMP_SIGNALS.tiamatRipDone);
    expect(tiamat.isFriendly).toBe(true);
    expect(director.call(SUMP_EXTRA_CALLS.tiamatRampFarewell)).toBe(true);
    expect(director.tiamatMode).toBe('ramp_farewell');
  });
});

describe('SumpDirector — Part 2 (sump_works): Misprint Boss, Vat Gallery Stats & Drop Shaft', () => {
  it('runs Misprint 3-winch boss, updates Bailiffs 8 -> 6 on first tether sling, plays SFX, and emits sump:misprint_down', () => {
    const { director, sfx, signals } = createHarness(sumpWorksMission, {
      misprintOptions: { startInCombat: true },
    });

    const shutterSpy = vi.spyOn(sfx, 'misprintWinchShutter');
    const cableSnapSpy = vi.spyOn(sfx, 'misprintCableSnap');
    const regrowSpy = vi.spyOn(sfx, 'misprintRegrowWet');

    expect(director.call(SUMP_EXTRA_CALLS.misprintStart)).toBe(true);
    const misprint = director.misprint!;
    expect(misprint).not.toBeNull();
    expect(director.bailiffsAlive).toBe(SUMP_INITIAL_BAILIFFS);

    // Trigger first TETHER sling -> Bailiffs drop 8 -> 6
    expect(misprint.triggerTetherSling()).toBe(true);
    for (let i = 0; i < 40; i++) {
      director.update(0.1);
    }
    expect(director.bailiffsAlive).toBe(6);
    expect(loadSumpChain()?.bailiffsAlive).toBe(6);

    // Sever a limb & trigger REPAIR stitch to verify regrow SFX hook
    misprint.severLimb('foreArmL');
    if (misprint.triggerRepairStitch()) {
      for (let i = 0; i < 45; i++) director.update(0.1);
      expect(regrowSpy).toHaveBeenCalled();
    }

    // Cut all 3 winches by collapsing at 75% / 45% / 15% floors and shooting open shutters
    for (let w = 0; w < MISPRINT_WINCHES.length; w++) {
      // Ensure Misprint is back in combat before triggering next floor collapse
      for (let i = 0; i < 30 && misprint.phase !== 'combat'; i++) {
        director.update(0.1);
      }
      const res = misprint.damageBody(2500);
      expect(res.triggeredCollapse).toBe(true);
      expect(res.openedWinch).not.toBeNull();

      const winchRes = misprint.damageWinch(
        res.openedWinch!,
        misprint.getWinch(res.openedWinch!).maxHp + 50,
        SUMP_WEAKSPOTS.misprintWinchShutter,
      );
      expect(winchRes.destroyed).toBe(true);
      expect(director.bossHud?.pips.filter(p => p.broken)).toHaveLength(w + 1);

      // Step through winch_cut recovery animation
      for (let i = 0; i < 30; i++) director.update(0.1);
    }

    expect(shutterSpy).toHaveBeenCalledWith(true);
    expect(cableSnapSpy).toHaveBeenCalledTimes(3);
    expect(misprint.survivingWinchCount).toBe(0);

    // Finish Misprint after all 3 winches are cut -> emits sump:misprint_down
    const killRes = misprint.damageBody(misprint.hp + 500);
    expect(killRes.triggeredDeath).toBe(true);
    for (let i = 0; i < 50; i++) director.update(0.1);

    expect(misprint.isDead).toBe(true);
    expect(signals).toContain(SUMP_SIGNALS.misprintDown);
  });

  it('injects live {kills} and {limbs} from op2.sump.chain into Vat Gallery lines', () => {
    const { director, events, mission } = createHarness(sumpWorksMission);
    director.ensureBuilt();

    // Accumulate kills & severed limbs both directly and via ctx.events
    director.recordKill(35);
    events.emit('enemy:killed', {});
    events.emit('enemy:killed', {});
    director.recordLimbSever(18);
    events.emit('enemy:severed', {});

    expect(director.call(SUMP_EXTRA_CALLS.vatStatsInject)).toBe(true);

    const stats = director.lastVatStats!;
    expect(stats.kills).toBe(37);
    expect(stats.limbsSevered).toBe(19);
    expect(stats.killsBand.id).toBe('dozens');
    expect(stats.limbsBand.id).toBe('dozens');
    expect(stats.killsText).toContain('37');
    expect(stats.killsText).not.toContain('{kills}');
    expect(stats.limbsText).toContain('19');
    expect(stats.limbsText).not.toContain('{limbs}');

    const killsLine = mission.lines.find(l => l.id === VAT_STATS_LINE_IDS.kills)!;
    const limbsLine = mission.lines.find(l => l.id === VAT_STATS_LINE_IDS.limbs)!;
    expect(killsLine.text).toBe(stats.killsText);
    expect(limbsLine.text).toBe(stats.limbsText);

    // Re-injecting after additional kills re-interpolates cleanly from cached template
    director.recordKill(20);
    expect(director.call(SUMP_EXTRA_CALLS.vatStatsInject)).toBe(true);
    expect(killsLine.text).toContain('57');
    expect(killsLine.text).not.toContain('37');
  });
});

describe('SumpDirector — Part 3 (sump_deep): Darkness, 8-Lamp Blackout, Bailiff 8->6->5->3->0 & Damaged Titan', () => {
  it('progresses darkness through surface -> dim -> deep -> pitch and snaps all 8 tallow lamps into pitch + flicker_40', () => {
    const { director, sfx, signals } = createHarness(sumpDeepMission);
    const breakerSpy = vi.spyOn(sfx, 'lampBreakerSnap');

    expect(director.call(SUMP_CALLS.setDarkness, 'surface')).toBe(true);
    expect(director.depthDark.getState().targetGrade).toBe('surface');

    expect(director.call(SUMP_CALLS.setDarkness, 'dim')).toBe(true);
    expect(director.depthDark.getState().targetGrade).toBe('dim');

    expect(director.call(SUMP_CALLS.setDarkness, 'deep')).toBe(true);
    expect(director.depthDark.getState().targetGrade).toBe('deep');
    expect(director.depthDark.getState().helmetLampMode).toBe('normal');

    // Mirror deep.ts lines 342-343: lampSnapOff immediately followed by setDarkness('pitch')
    expect(director.call(SUMP_CALLS.lampSnapOff, SUMP_ANCHORS.deep.tallowLamps.join(','))).toBe(true);
    expect(director.call(SUMP_CALLS.setDarkness, 'pitch')).toBe(true);

    expect(signals).toContain(SUMP_POWER.breakers);
    expect(signals).not.toContain(SUMP_POWER.lightsOut);
    // Lamp 0 snaps immediately; advance 7 * 0.55s = 3.85s (+ margin) for lamps 1..7
    for (let i = 0; i < 45; i++) {
      director.update(0.1);
    }

    expect(breakerSpy).toHaveBeenCalledTimes(8);
    expect(signals.filter(s => s === SUMP_POWER.lightsOut)).toHaveLength(1);
    expect(breakerSpy.mock.calls.map(c => c[0])).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);

    const snap = director.depthDark.getState();
    expect(snap.targetGrade).toBe('pitch');
    expect(snap.helmetLampMode).toBe('flicker_40');
    expect(snap.blackoutActive).toBe(false);
    expect(snap.blackoutCompleted).toBe(true);
    expect(snap.lampsSnappedOff).toBe(8);
  });

  it('tracks the exact 8 -> 6 -> 5 -> 3 -> 0 Bailiff attrition curve and plays Flare Fire Spill audio + firelight', () => {
    const { director, sfx, flashes } = createHarness(sumpDeepMission, {
      misprintOptions: { startInCombat: true },
    });
    const fireRoarSpy = vi.spyOn(sfx, 'tallowFireRoar');
    const hoistSpy = vi.spyOn(sfx, 'lurkerWetDrop');

    director.ensureBuilt();
    expect(director.bailiffsAlive).toBe(8);

    // 8 -> 6 (Misprint first tether sling)
    director.call(SUMP_EXTRA_CALLS.misprintStart);
    director.misprint!.triggerTetherSling();
    for (let i = 0; i < 40; i++) director.update(0.1);
    expect(director.bailiffsAlive).toBe(6);

    // 6 -> 5 (Drop Shaft Bailiff abyss fall)
    expect(director.call(SUMP_CALLS.bailiffDropAbyss, SUMP_ANCHORS.works.dropBailiffFall)).toBe(true);
    expect(director.bailiffsAlive).toBe(5);
    expect(loadSumpChain()?.bailiffsAlive).toBe(5);

    // 5 -> 3 (Flare Line ruptured tallow fire spill)
    expect(director.call(SUMP_CALLS.flareFireSpill, SUMP_ANCHORS.deep.flareFireSpill)).toBe(true);
    expect(director.bailiffsAlive).toBe(3);
    expect(loadSumpChain()?.bailiffsAlive).toBe(3);
    expect(fireRoarSpy).toHaveBeenCalledTimes(1);
    expect(flashes.length).toBeGreaterThan(0);
    expect(director.depthDark.getState().activeFireLightCount).toBeGreaterThan(0);

    // 3 -> 0 (Tallow Blackout ceiling hoist wipe)
    expect(director.call(SUMP_CALLS.bailiffHoistHooks, SUMP_ANCHORS.deep.tallowHoistPoint)).toBe(true);
    expect(director.bailiffsAlive).toBe(0);
    expect(loadSumpChain()?.bailiffsAlive).toBe(0);
    expect(hoistSpy).toHaveBeenCalledTimes(1);
  });

  it('drops the Damaged Titan from press_titan_hook and emits sump:titan_down on death', () => {
    const { director, signals } = createHarness(sumpDeepMission);

    expect(director.call(SUMP_EXTRA_CALLS.damagedTitanDrop)).toBe(true);
    const titan = director.damagedTitan!;
    expect(titan).not.toBeNull();
    expect(titan.state).toBe('dropping');

    // Advance through drop -> drop_land -> stump_tell -> combat
    for (let i = 0; i < 80; i++) {
      director.update(0.1);
    }
    expect(titan.state).toBe('combat');
    expect(titan.stumpSwingPlayed).toBe(true);

    // Kill Damaged Titan -> emits sump:titan_down
    const res = titan.applyDamage(titan.hp + 100);
    expect(res.killed).toBe(true);
    expect(signals).toContain(SUMP_SIGNALS.titanDown);
  });
});

describe('SumpDirector — Part 4 (sump_kettle): Remainder Boss, Bore Airstrikes, Seraphim Hijack & Completion', () => {
  it('runs the full 3-phase Remainder fight, emits all 4 boss signals, and fires Bore airstrikes + SFX', () => {
    const { director, sfx, signals } = createHarness(sumpKettleMission);
    const armSeverSpy = vi.spyOn(sfx, 'remainderArmSever');
    const brakeBlowSpy = vi.spyOn(sfx, 'remainderLidBrakeBlow');
    const lidOpenSpy = vi.spyOn(sfx, 'remainderLidOpen');
    const airstrikeSpy = vi.spyOn(sfx, 'boreAirstrikeImpact');

    expect(director.call(SUMP_EXTRA_CALLS.remainderWake)).toBe(true);
    const remainder = director.remainder!;
    expect(remainder).not.toBeNull();
    expect(remainder.getPhase()).toBe('receiving');

    // Step past 4.0 s wake intro
    for (let i = 0; i < 45; i++) director.update(0.1);

    // Phase 1: destroy all 3 Intakes -> sump:remainder_intakes_down
    for (const idx of [0, 1, 2] as const) {
      remainder.openIntake(idx);
      for (let i = 0; i < 12; i++) director.update(0.1);
      remainder.damageIntake(idx, remainder.config.intakeMaxHealth + 500, { bypassPlates: true });
      for (let i = 0; i < 20; i++) director.update(0.1);
    }
    expect(signals).toContain(SUMP_SIGNALS.remainderIntakesDown);
    expect(remainder.getPhase()).toBe('arrears');
    expect(director.bossHud?.health).toBeCloseTo(2 / 3);
    expect(director.bossHud?.pips.map(p => p.label)).toEqual(['L ARM', 'R ARM']);

    // Step past arm emergence
    for (let i = 0; i < 35; i++) director.update(0.1);

    // Phase 2: destroy both Corpse-Rope Arms -> sump:remainder_arms_down + visor glitch
    for (const side of ['L', 'R'] as const) {
      for (let hit = 0; hit < 10 && remainder.getArmView(side).visualState !== 'dead'; hit++) {
        remainder.damageArmSegment(side, 5, remainder.config.armSeverDamageThreshold + 100);
        director.update(0.2);
      }
    }
    for (let i = 0; i < 35; i++) director.update(0.1);

    expect(armSeverSpy).toHaveBeenCalled();
    expect(signals).toContain(SUMP_SIGNALS.remainderArmsDown);
    expect(remainder.getPhase()).toBe('open_lid');

    expect(director.bossHud?.health).toBeCloseTo(1 / 3);
    expect(director.bossHud?.pips).toHaveLength(3);
    // Step past crown open & lid brace
    for (let i = 0; i < 35; i++) director.update(0.1);

    // Phase 3: destroy both Lid Brake Housings -> sump:lid_opened
    remainder.damageLidBrake(0, remainder.config.brakeMaxHealth + 200);
    for (let i = 0; i < 20; i++) director.update(0.1);
    remainder.damageLidBrake(1, remainder.config.brakeMaxHealth + 200);
    for (let i = 0; i < 50; i++) director.update(0.1);

    expect(brakeBlowSpy).toHaveBeenCalledTimes(2);
    expect(lidOpenSpy).toHaveBeenCalledTimes(1);
    expect(signals).toContain(SUMP_SIGNALS.lidOpened);

    // Trigger 3 Bore Airstrikes -> sump:remainder_dead
    for (let strike = 0; strike < 3; strike++) {
      expect(director.call(SUMP_EXTRA_CALLS.boreAirstrike)).toBe(true);
      for (let i = 0; i < 30; i++) director.update(0.1);
    }
    // Let death_slough complete
    for (let i = 0; i < 65; i++) director.update(0.1);

    expect(airstrikeSpy).toHaveBeenCalledTimes(3);
    expect(signals).toContain(SUMP_SIGNALS.remainderDead);
    expect(remainder.getPhase()).toBe('dead');
    expect(director.bossHud).toBeNull();
  });

  it('orchestrates Phase 2 tag-peel, Section 19 ORION -> Seraphim hijack, 48-city wall mesh, Council reclaim, Packmule extraction, and mission completion', () => {
    const { director, sfx, scene, signals } = createHarness(sumpKettleMission);
    const unfoldSpy = vi.spyOn(sfx, 'seraphimUnfoldChord');
    const reclaimSpy = vi.spyOn(sfx, 'councilCarrierSlam');

    // Phase 2 interference pulses escalate 1 -> 2 and peel Bureau labels
    expect(director.call(SUMP_CALLS.visorInterferencePulse, SUMP_ANCHORS.kettle.remainderColumn)).toBe(true);
    expect(director.visor.tagPeelLevel).toBe(1);
    expect(director.visor.resolveTargetLabel('HOSTILE BIOMASS').label).toBe('HOLDFAST CIVILIAN');

    expect(director.call(SUMP_CALLS.visorInterferencePulse, SUMP_ANCHORS.kettle.remainderColumn)).toBe(true);
    expect(director.visor.tagPeelLevel).toBe(2);

    // Section 19 Step 1: ORION-0 opens
    expect(director.call(SUMP_CALLS.seraphimHijackStart)).toBe(true);
    expect(director.visor.state).toBe('orion_intro');
    expect(director.visor.activeSpeaker).toBe(SUMP_SPEAKERS.orion);
    expect(director.visor.husksFrozen).toBe(true);

    // Section 19 Step 2: 2 s wing unfold & voice shift to Seraphim (`angel`)
    expect(director.call(SUMP_CALLS.seraphimShiftVoice)).toBe(true);
    expect(director.visor.state).toBe('unfolding');
    expect(director.visor.activeSpeaker).toBe(SUMP_SPEAKERS.angel);
    expect(unfoldSpy).toHaveBeenCalledTimes(1);

    // Section 19 Step 3: 48-city Brine hologram attaches to scene
    expect(director.call(SUMP_CALLS.seraphimShow48Cities, SUMP_ANCHORS.kettle.hologramRing)).toBe(true);
    expect(director.visor.state).toBe('showing_48_cities');
    expect(director.visor.hologram.isActive).toBe(true);
    expect(scene.children.some(c => c.name === 'seraphim_48_cities_wall')).toBe(true);

    // Section 20 Step 1: Council slams carrier back -> seraphimSeeded = true, uncompliant = false
    expect(director.call(SUMP_CALLS.councilRegainControl)).toBe(true);
    expect(reclaimSpy).toHaveBeenCalledTimes(1);
    expect(director.visor.state).toBe('council_reclaim');
    expect(director.visor.visorCrackVisible).toBe(true);
    expect(director.visor.seraphimSeeded).toBe(true);
    expect(director.visor.uncompliant).toBe(false);
    expect(signals).toContain(SUMP_SIGNALS.seraphimHackDone);
    expect(scene.children.some(c => c.name === 'seraphim_48_cities_wall')).toBe(false);
    expect(loadSumpChain()?.seraphimSeeded).toBe(true);
    expect(loadSumpChain()?.uncompliant).toBe(false);
    expect(isSeraphimSeeded()).toBe(true);

    // Packmule descent & TIAMAT Rim flyby wave
    expect(director.call(SUMP_CALLS.borePackmuleExtract, 'exfil_packmule_drop,bore_center')).toBe(true);
    expect(director.packmuleExtractActive).toBe(true);
    const startY = director.packmulePosition.y;
    for (let i = 0; i < 40; i++) director.update(0.1);
    expect(director.packmulePosition.y).toBeLessThan(startY);
    expect(director.exfilWaveState).not.toBeNull();
    expect(director.exfilWaveState!.waving).toBe(true);

    // Finalize Mission 8 (`sump.completeMission`)
    expect(director.call(SUMP_CALLS.completeMission)).toBe(true);
    const finalState = director.lastCompletedState!;
    expect(finalState.active).toBe(false);
    expect(finalState.seraphimSeeded).toBe(true);
    expect(finalState.uncompliant).toBe(false);
    expect(loadSumpChain()).toBeNull();
    expect(isSeraphimSeeded()).toBe(true);
  });
});

describe('SumpDirector — skipping the hijack', () => {
  it('wants the key held, and only while the hijack plays', () => {
    const { ctx, runner, director, signals } = createHarness(sumpKettleMission);
    let held = false;
    director.ensureBuilt();
    Object.assign(ctx, { input: { isDown: (k: string) => held && k === 'interact' } });
    const hold = (seconds: number, on: boolean) => { held = on; for (let t = 0; t < seconds; t += 0.1) director.update(0.1); };
    runner.start('remainder_boss');
    hold(2, true);
    runner.start('seraphim_hack');
    hold(0.1, false);
    hold(0.4, true);
    hold(0.1, false);
    hold(0.5, true);
    expect(signals).not.toContain(SUMP_SIGNALS.hackSkipped);
    hold(2, true);
    expect(signals.filter(s => s === SUMP_SIGNALS.hackSkipped)).toHaveLength(1);
  });
});

describe('SumpDirector — Multi-Map Handoffs & Lifecycle Cleanup', () => {
  it('persists carried chain state across handoffToWorks -> handoffToDeep -> handoffToKettle', () => {
    const transitions: string[] = [];
    const { director } = createHarness(sumpRimMission, {
      transitionFn: async (nextPart, snapshot) => {
        transitions.push(String(nextPart));
        // Exercise real headless transition persistence (no browser navigation in Node)
        const { transitionToSumpPart } = await import('./chain');
        return transitionToSumpPart(nextPart, snapshot);
      },
    });

    director.ensureBuilt();
    director.recordKill(42);
    director.recordLimbSever(15);

    expect(director.call(SUMP_CALLS.handoffToWorks)).toBe(true);
    expect(director.lastTransition?.targetPart).toBe(1);
    expect(loadSumpChain()?.currentMap).toBe('sump_works');
    expect(loadSumpChain()?.kills).toBe(42);
    expect(loadSumpChain()?.limbsSevered).toBe(15);
    expect(loadSumpChain()?.health).toBe(92);
    expect(loadSumpChain()?.armor).toBe(64);
    expect(loadSumpChain()?.uncompliant).toBe(false);

    expect(director.call(SUMP_CALLS.handoffToDeep)).toBe(true);
    expect(director.lastTransition?.targetPart).toBe(2);
    expect(loadSumpChain()?.currentMap).toBe('sump_deep');

    expect(director.call(SUMP_CALLS.handoffToKettle)).toBe(true);
    expect(director.lastTransition?.targetPart).toBe(3);
    expect(loadSumpChain()?.currentMap).toBe('sump_kettle');

    expect(transitions).toEqual([
      SUMP_CALLS.handoffToWorks,
      SUMP_CALLS.handoffToDeep,
      SUMP_CALLS.handoffToKettle,
    ]);
  });

  it('carries the whole bill down four maps, and leaves no chain behind once the mission is over', () => {
    const parts = [[sumpRimMission, SUMP_CALLS.handoffToWorks], [sumpWorksMission, SUMP_CALLS.handoffToDeep], [sumpDeepMission, SUMP_CALLS.handoffToKettle], [sumpKettleMission, null]] as const;
    for (const [mission, handoff] of parts) {
      const { director, ctx, events } = createHarness(mission);
      const progression = { score: 0, kills: 0, headshots: 0 };
      const report = new RunReport({ events: { on: () => undefined } } as unknown as Ctx);
      let vehicles = 0;
      Object.assign(ctx, { progression, hud: { report }, campaign: { tally: () => ({ vehicles }) } });
      director.ensureBuilt();
      // As the runtime does it at the start of a run.
      const up = director.carried!;
      report.begin(0);
      report.resume(up);
      vehicles = up.vehicles;
      progression.score = up.score;
      // The same play on every map, with the best run of it on the first.
      progression.score += 1000;
      vehicles += 2;
      report.limbs += 5;
      report.shots += 100;
      report.hits += 40;
      report.bestCombo = Math.max(report.bestCombo, mission === sumpRimMission ? 31 : 9);
      report.weaponKills.set('harrow', (report.weaponKills.get('harrow') ?? 0) + 3);
      report.weaponKills.set('shotgun', (report.weaponKills.get('shotgun') ?? 0) + (mission === sumpDeepMission ? 20 : 0));
      if (handoff) {
        director.call(handoff);
        continue;
      }
      expect({ vehicles, score: progression.score, limbs: report.limbs, shots: report.shots, hits: report.hits, combo: report.bestCombo })
        .toEqual({ vehicles: 8, score: 4000, limbs: 20, shots: 400, hits: 160, combo: 31 });
      expect(report.topWeapons(2)).toEqual([['shotgun', 20], ['harrow', 12]]);
      director.call(SUMP_CALLS.completeMission);
      events.emit('enemy:killed', {});
      events.emit('enemy:severed', {});
      expect(loadSumpChain()).toBeNull();
    }
  });

  it('cleans up event subscriptions and resets cleanly on clear() / reset()', () => {
    const { director, events } = createHarness(sumpWorksMission);
    director.ensureBuilt();

    events.emit('enemy:killed', {});
    expect(loadSumpChain()?.kills).toBe(1);

    director.reset();

    // After reset(), stale event listeners must NOT increment chain kills
    events.emit('enemy:killed', {});
    expect(loadSumpChain()?.kills).toBe(1);

    // Safe to rebuild after reset()
    expect(() => director.ensureBuilt()).not.toThrow();
    expect(director.call(SUMP_CALLS.setDarkness, 'dim')).toBe(true);
  });

  it('mounts and drives interactive tallowKit 3D props across sump_works, sump_deep, and sump_kettle', () => {
    // 1. sump_works: 3 Misprint crane winches (feed, repair, tether) + live 3-cable rig
    const works = createHarness(sumpWorksMission);
    works.director.ensureBuilt();
    expect(works.director.misprintWinches.feed?.group.parent).toBe(works.scene);
    expect(works.director.misprintWinches.repair?.group.parent).toBe(works.scene);
    expect(works.director.misprintWinches.tether?.group.parent).toBe(works.scene);
    expect(works.director.misprintCableRig?.group.parent).toBe(works.scene);
    expect(works.director.misprintCableRig?.cables.feed?.attached).toBe(true);
    expect(works.director.misprintCableRig?.cables.repair?.attached).toBe(true);
    expect(works.director.misprintCableRig?.cables.tether?.attached).toBe(true);
    works.director.call(SUMP_EXTRA_CALLS.misprintStart);
    works.director.update(0.1);
    works.director.misprintCableRig?.cut('feed');
    works.director.update(0.1);
    expect(works.director.misprintCableRig?.cables.feed?.attached).toBe(false);
    works.director.clear();
    expect(works.director.misprintCableRig?.cables.feed?.attached).toBe(true);
    works.director.reset();
    expect(works.director.misprintWinches.feed).toBeUndefined();
    expect(works.director.misprintCableRig).toBeNull();

    // 2. sump_deep: 8 sodium Tallow lamps + Cage news monitor, lamps snap off on blackout
    const deep = createHarness(sumpDeepMission);
    deep.director.ensureBuilt();
    expect(deep.director.tallowLamps).toHaveLength(8);
    expect(deep.director.tallowLamps.every(l => l.lit)).toBe(true);
    expect(deep.director.cageMonitor?.group.parent).toBe(deep.scene);
    deep.director.call(SUMP_CALLS.lampSnapOff, '8');
    // Step through the 8-lamp blackout sequence
    for (let i = 0; i < 40; i++) deep.director.update(0.25);
    expect(deep.director.tallowLamps.every(l => !l.lit)).toBe(true);
    deep.director.clear();
    expect(deep.director.tallowLamps.every(l => l.lit)).toBe(true);
    deep.director.reset();
    expect(deep.director.tallowLamps).toHaveLength(0);
    expect(deep.director.cageMonitor).toBeNull();

    // 3. sump_kettle: 18 m twin-leaf Bore Lid + 2 Lid Brake Housings + 25 m Remainder 3D boss model
    const kettle = createHarness(sumpKettleMission);
    kettle.director.ensureBuilt();
    expect(kettle.director.boreLid?.group.parent).toBe(kettle.scene);
    expect(kettle.director.lidBrakes).toHaveLength(2);
    expect(kettle.director.lidBrakes.every(b => !b.destroyed)).toBe(true);
    expect(kettle.director.remainderModel?.group.parent).toBe(kettle.scene);
    expect(kettle.director.remainderModel?.triangles).toBeGreaterThan(20000);
    kettle.director.call(SUMP_EXTRA_CALLS.remainderWake);
    expect(kettle.director.remainderModel?.is('wake')).toBe(true);
    kettle.director.update(0.1);
    kettle.director.reset();
    expect(kettle.director.boreLid).toBeNull();
    expect(kettle.director.lidBrakes).toHaveLength(0);
    expect(kettle.director.remainderModel).toBeNull();
  });
});

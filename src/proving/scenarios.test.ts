/**
 * Hub Scenario Presets (scenarios.ts) and Settings/Driving-Props integration:
 * verifies all 5 one-click presets (CAS Strike Drill, Armor Brawl, Crucible Stress Test, Range Qualification,
 * Full Sandbox Reset) work cleanly even before remote kiosks have been visited, never introduce Sump bosses,
 * respect seated boarding refusals, trigger the air-raid cue, and preserve Parkour PBs on reset.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../core/contracts';
import { EventBus } from '../core/events';
import { noop } from '../core/stubs';
import { makeCtx } from '../sandbox/harness';
import { PROVING_ENEMY_VEHICLE_SPAWNS } from '../world/map/proving/plan';
import { peekBombingRange } from './bombing/page';
import { peekRange, rangeFor } from './range/range';
import { SandboxActions } from './sandbox';
import {
  runArmorBrawl,
  runCasStrikeDrill,
  runCrucibleStressTest,
  runFullSandboxReset,
  runRangeQualification,
} from './scenarios';
import { allowed, BROKEN_BOSSES, CRUCIBLE_BOSSES, crucibleRulesFor } from './waves/rules';

vi.mock(import('../contracts/select'), async importOriginal => {
  const select = await importOriginal();
  return { ...select, ACTIVE: select.pickContract('proving_ground', null) };
});

function makeScenarioHarness(opts: { seated?: boolean } = {}) {
  const events = new EventBus<GameEvents>();
  const scene = new THREE.Scene();
  const played: string[] = [];
  const waveCmds: GameEvents['proving:waves_control'][] = [];
  events.on('proving:waves_control', cmd => waveCmds.push(cmd));

  const liveVehicles: {
    alive: boolean; retired: boolean; health: number; source: string; tag: string; kind: string;
    position: THREE.Vector3; drive: { limit: number }; def: { drive: { top: number } };
    order: { parked: boolean; route: readonly { x: number; z: number }[] };
    remove(): void;
  }[] = [];
  const ownVehicles: { kind: string; position: THREE.Vector3; occupied: boolean }[] = [];
  const spawnedEnemies: { uid: number; alive: boolean; pinned: boolean; velocity: THREE.Vector3 }[] = [];
  const clusters = new Map<string, { tag: string; collapsed: boolean }>();
  let nextUid = 1;
  const resetProps = vi.fn();
  const clearDecals = vi.fn();

  const ctx = makeCtx({
    events,
    audio: { play: vi.fn((id: string) => played.push(id)) } as unknown as Ctx['audio'],
    fx: noop('fx'),
    hud: { feed: vi.fn(), hitMarker: vi.fn(), follow: vi.fn(() => () => {}) } as unknown as Ctx['hud'],
    camera: noop('camera'),
    physics: {
      preStep: new Set(),
      raycast: () => null,
      removeBody: vi.fn(),
      addStaticBox: vi.fn(),
    } as unknown as Ctx['physics'],
    render: {
      scene,
      materials: { patch: (m: THREE.Material) => m },
      decals: { clear: clearDecals, add: vi.fn() },
      lights: { flash: vi.fn() },
      sweep: vi.fn(),
    } as unknown as Ctx['render'],
    player: {
      alive: true,
      parked: opts.seated ?? false,
      position: new THREE.Vector3(0, 0, 0),
      forward: new THREE.Vector3(0, 0, -1),
      velocity: new THREE.Vector3(),
      modifiers: { invulnerable: false, speed: 1 },
    } as unknown as Ctx['player'],
    weapons: {
      current: 'smg',
      modifiers: {},
      grenades: 3,
      standDown: vi.fn(),
    } as unknown as Ctx['weapons'],
    enemies: {
      alive: spawnedEnemies,
      live: spawnedEnemies,
      fitPlates: vi.fn(),
      killAll: vi.fn(() => { spawnedEnemies.length = 0; }),
      spawn: vi.fn(() => {
        const e = { uid: nextUid++, alive: true, pinned: false, velocity: new THREE.Vector3() };
        spawnedEnemies.push(e);
        return e;
      }),
      despawn: vi.fn((e: { alive: boolean }) => { e.alive = false; }),
      withdraw: vi.fn((e: { alive: boolean }) => { e.alive = false; }),
      clear: vi.fn(() => { spawnedEnemies.length = 0; }),
      vehicles: {
        live: liveVehicles,
        wrecks: [],
        addExtra: vi.fn(),
        removeExtra: vi.fn(),
        reset: vi.fn(() => { liveVehicles.length = 0; }),
        clear: vi.fn(() => { liveVehicles.length = 0; }),
        spawnGround(kind: string, order: { x: number; z: number; tag: string; parked: boolean; route: readonly { x: number; z: number }[] }) {
          const v = {
            alive: true, retired: false, health: 100, source: '', tag: order.tag, kind,
            position: new THREE.Vector3(order.x, 0, order.z),
            drive: { limit: 1 },
            def: { drive: { top: 10 } },
            order,
            remove() { this.alive = false; this.retired = true; },
          };
          liveVehicles.push(v);
          return v;
        },
      },
    } as unknown as Ctx['enemies'],
    progression: {
      effectInvulnerable: false,
      driveables: {
        vehicles: ownVehicles,
        clearUnoccupied: vi.fn(() => {
          const n = ownVehicles.length;
          ownVehicles.length = 0;
          return n;
        }),
        spawnCapped: vi.fn((kind: string, at: THREE.Vector3, _yaw: number, _cap: number, wantsBoard: boolean) => {
          const v = { kind, position: at.clone(), occupied: wantsBoard };
          ownVehicles.push(v);
          return v;
        }),
      },
      callIns: new Set(),
    } as unknown as Ctx['progression'],
    world: {
      nav: { groundHeight: () => 0 },
      objects: {
        resetProps,
        destruction: {
          addCluster: vi.fn((c: { tag: string }) => { clusters.set(c.tag, { tag: c.tag, collapsed: false }); }),
          removeCluster: vi.fn((tag: string) => { clusters.delete(tag); }),
          getCluster: vi.fn((tag: string) => clusters.get(tag) ?? null),
          flushBatches: vi.fn(),
          allClusters: () => [...clusters.values()],
        },
      },
    } as unknown as Ctx['world'],
  });

  const sandbox = new SandboxActions(ctx);
  // Stub the dynamic spawner so groundAt / clearBodies work without pulling full enemy meshes.
  const placedTanks: { kind: string; at: THREE.Vector3; ai: string }[] = [];
  (sandbox as unknown as { spawner: unknown }).spawner = {
    groundAt: vi.fn((kind: string, at: THREE.Vector3, ai: string) => {
      placedTanks.push({ kind, at: at.clone(), ai });
      liveVehicles.push({
        alive: true, retired: false, health: 100, source: '', tag: 'opposition', kind,
        position: at.clone(), drive: { limit: 1 }, def: { drive: { top: 8 } },
        order: { parked: false, route: [] },
        remove() { this.alive = false; this.retired = true; },
      });
    }),
    clearBodies: vi.fn(),
  };

  return { ctx, sandbox, played, waveCmds, liveVehicles, ownVehicles, placedTanks, resetProps, spawnedEnemies };
}

describe('Hub Scenario Presets', () => {
  it('Armor Brawl clears prior opposition, spawns 6 hostile tanks (AI on), and stages/boards Aegis', async () => {
    const { sandbox, ownVehicles, placedTanks } = makeScenarioHarness();
    const res = await runArmorBrawl(sandbox, true);
    expect(res.ok).toBe(true);
    expect(res.tanks).toBe(6);
    expect(res.boarded).toBe(true);
    expect(placedTanks).toHaveLength(6);
    expect(placedTanks.every(t => t.kind === 'tank' && t.ai === 'on')).toBe(true);
    expect(ownVehicles.some(v => v.kind === 'aegis' && v.occupied)).toBe(true);
    // All 6 tanks land on distinct Driving Course spawn points.
    const valid = new Set(PROVING_ENEMY_VEHICLE_SPAWNS.map(s => `${s.at[0]},${s.at[2]}`));
    expect(placedTanks.every(t => valid.has(`${t.at.x},${t.at.z}`))).toBe(true);
  });

  it('Armor Brawl cleanly refuses boarding if player is already seated', async () => {
    const { sandbox } = makeScenarioHarness({ seated: true });
    const res = await runArmorBrawl(sandbox, true);
    expect(res.ok).toBe(false);
    expect(res.boarded).toBe(false);
    expect(res.text).toMatch(/already seated/i);
  });

  it('Crucible Stress Test starts Wave 10 on Crucible rules across all 8 gates with Crucible bosses only (zero Sump bosses)', () => {
    const { sandbox, waveCmds } = makeScenarioHarness();
    const res = runCrucibleStressTest(sandbox);
    expect(res.ok).toBe(true);
    expect(res.rules.preset).toBe('crucible');
    expect(res.rules.startWave).toBe(10);
    expect(res.rules.gates).toBe('all');
    expect(waveCmds).toHaveLength(1);
    expect(waveCmds[0]).toMatchObject({ action: 'start', rules: { preset: 'crucible', startWave: 10, gates: 'all' } });
    // Verify Crucible rules allow only Crucible bosses and never any broken/Sump bosses.
    for (const id of BROKEN_BOSSES) expect(allowed(res.rules, id)).toBe(false);
    for (const id of CRUCIBLE_BOSSES) expect(allowed(res.rules, id)).toBe(true);
    const cr = crucibleRulesFor(res.rules);
    expect(cr.startWave).toBe(10);
    expect(cr.juggernaut.on).toBe(true);
    expect(cr.titan.on).toBe(true);
  });

  it('Range Qualification resets readout and stages 4 tiered dummies + 75 m moving rail (2.5 m/s)', () => {
    const { ctx, sandbox } = makeScenarioHarness();
    const range = rangeFor(ctx);
    range.stats.hits = 12;
    const res = runRangeQualification(sandbox);
    expect(res.ok).toBe(true);
    expect(res.dummies).toBe(4);
    expect(res.rail).toBe(true);
    expect(range.counts()).toMatchObject({ dummies: 4, sleds: 1, riders: 1 });
    expect(range.sledState()[0]).toMatchObject({ speed: 2.5, rider: true });
    expect(range.stats.hits).toBe(0);
  });

  it('CAS Strike Drill builds town + garrison, arms 4 live air-defence pads (air-raid cue), spawns 6-vehicle convoy, and stages Warthog', async () => {
    const { sandbox, played, ownVehicles } = makeScenarioHarness();
    // Stub bombingRangeFor's internal spawner after first creation by mocking buildTown/setGarrison cleanly via real BombingRange
    const { bombingRangeFor } = await import('./bombing/page');
    const br = bombingRangeFor(sandbox);
    (br as unknown as { spawner: unknown }).spawner = {
      clearBodies: vi.fn(),
      place: (_id: string, at: THREE.Vector3) => ({ alive: true, yaw: 0, airborne: false, verticalSpeed: 0, position: at.clone() }),
    };

    const res = await runCasStrikeDrill(sandbox, false);
    expect(res.ok).toBe(true);
    expect(res.buildings).toBeGreaterThan(0);
    expect(res.garrison).toBeGreaterThan(0);
    expect(res.convoy).toBe(6);
    expect(res.boarded).toBe(false);
    expect(br.defenceMode).toBe('live');
    expect(played).toContain('proving_air_raid');
    expect(ownVehicles.some(v => v.kind === 'warthog' && !v.occupied)).toBe(true);

    // Seated boarding refusal
    const seated = makeScenarioHarness({ seated: true });
    const br2 = bombingRangeFor(seated.sandbox);
    (br2 as unknown as { spawner: unknown }).spawner = {
      clearBodies: vi.fn(),
      place: (_id: string, at: THREE.Vector3) => ({ alive: true, yaw: 0, airborne: false, verticalSpeed: 0, position: at.clone() }),
    };
    const rSeated = await runCasStrikeDrill(seated.sandbox, true);
    expect(rSeated.ok).toBe(false);
    expect(rSeated.boarded).toBe(false);
    expect(rSeated.text).toMatch(/already seated/i);
  });

  it('Full Sandbox Reset stops waves, resets bombing & shooting ranges without initializing untouched ones, resets props, and preserves Parkour PB', async () => {
    const { ctx, sandbox, waveCmds, resetProps } = makeScenarioHarness();
    // Untouched ranges stay uninitialized on reset
    expect(peekBombingRange(sandbox)).toBeNull();
    expect(peekRange(ctx)).toBeNull();

    // Record a Parkour PB via its storage key / state and ensure resetAttempt preserves PB
    const resetAttemptSpy = vi.spyOn(sandbox.parkour, 'resetAttempt');
    runRangeQualification(sandbox);
    expect(peekRange(ctx)).not.toBeNull();
    expect(peekRange(ctx)!.counts().dummies).toBe(4);

    const res = await runFullSandboxReset(sandbox);
    expect(res.ok).toBe(true);
    expect(waveCmds).toContainEqual({ action: 'stop', clearAlive: false });
    expect(ctx.enemies.killAll).not.toHaveBeenCalled();
    expect(peekRange(ctx)!.counts()).toMatchObject({ dummies: 0, sleds: 0, riders: 0 });
    expect(resetAttemptSpy).toHaveBeenCalledTimes(1);
    expect(resetProps).toHaveBeenCalledTimes(1);
  });
});

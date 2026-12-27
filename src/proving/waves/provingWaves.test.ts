import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx, GameEvents, SpawnPoint } from '../../core/contracts';
import { EventBus } from '../../core/events';
import type { EnemyId } from '../../core/gameplay';
import { ProvingGroundWaves } from '../../enemies/provingWaves';
import { PROVING_SURVIVAL_GATES } from '../../world/map/proving/plan';
import { BROKEN_BOSSES, cleanRules, HUMANS_LAST_WAVE, presetRules } from './rules';

interface FakeEnemy { id: EnemyId; at: THREE.Vector3; alive: boolean }
interface FakeVehicle { kind: string; alive: boolean; crew: readonly EnemyId[]; route: readonly { x: number; z: number }[]; at: THREE.Vector3 }

/** A stub game round The Sandbox's waves: the 8 gates and 4 air points, a manager that records spawns, vehicles, a clock. */
function harness() {
  const events = new EventBus<GameEvents>();
  const gates: SpawnPoint[] = PROVING_SURVIVAL_GATES.map(g => ({ position: new THREE.Vector3(g.spawn[0], 0.1, g.spawn[2]), zone: g.zone, kind: 'ground' }));
  const air: SpawnPoint[] = [{ position: new THREE.Vector3(0, 75, -650), zone: 'x', kind: 'air' }];
  const alive: FakeEnemy[] = [];
  const spawned: FakeEnemy[] = [];
  const bosses: EnemyId[] = [];
  const live: FakeVehicle[] = [];
  const entered: SpawnPoint[] = [];
  let killAlls = 0;
  let tallowLoads = 0;
  const player = { position: new THREE.Vector3(-30, 0, 118) };
  const time = { dt: 0.1, elapsed: 0 };
  const manager = {
    alive,
    queued: 0,
    fieldCleared: false,
    bossDying: false,
    tuning: { health: 1, damage: 1, helmetsFrom: 0 },
    setWave: () => {},
    spawn: (id: EnemyId, at: THREE.Vector3) => {
      const e = { id, at: at.clone(), alive: true };
      alive.push(e);
      spawned.push(e);
      return e;
    },
    pairUp: (_last: unknown, _id: EnemyId, _at: THREE.Vector3, spawn: () => unknown) => spawn(),
    spawnBoss: (id: EnemyId) => {
      bosses.push(id);
      alive.push({ id, at: new THREE.Vector3(), alive: true });
      return {};
    },
    spawner: {
      spawnPack: (ids: readonly EnemyId[]) => {
        for (const id of ids) manager.spawn(id, air[0]!.position);
        return ids.length;
      },
      enter: (_e: unknown, p: SpawnPoint) => entered.push(p),
    },
    aiWorld: { director: { makeSquad: (size: number, bearing: number) => ({ id: 1, size, bearing }), joinSquad: () => {} }, player },
    vehicles: {
      live,
      spawnGround: (kind: string, o: { x: number; y: number; z: number; crew: readonly EnemyId[]; route: readonly { x: number; z: number }[] }) => {
        const v = { kind, alive: true, crew: o.crew, route: o.route, at: new THREE.Vector3(o.x, o.y, o.z) };
        live.push(v);
        return v;
      },
    },
    killAll: () => {
      killAlls++;
      for (const e of alive) e.alive = false;
      alive.length = 0;
      for (const v of live) v.alive = false;
    },
    preloadTallow: () => {
      tallowLoads++;
      return Promise.resolve();
    },
  };
  const ctx = {
    events,
    time,
    enemies: manager,
    player,
    audio: { music: () => {}, play: () => {} },
    hud: { feed: () => {} },
    world: {
      spawnPoints: [...gates, ...air],
      nav: { nearest: () => true, groundHeight: () => 0 },
      objects: { setReactorState: () => {} },
    },
  } as unknown as Ctx;
  const waves = new ProvingGroundWaves();
  waves.init(ctx);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += time.dt) {
      time.elapsed += time.dt;
      waves.update();
    }
  };
  /** Every enemy on foot dies (and the vehicles, with `vehicles`). */
  const kill = (vehicles = false) => {
    for (const e of alive) e.alive = false;
    alive.length = 0;
    if (vehicles) for (const v of live) v.alive = false;
  };
  return {
    events, waves, run, kill, gates, alive, spawned, bosses, live, entered, player, manager,
    killAlls: () => killAlls,
    tallowLoads: () => tallowLoads,
  };
}

const nearGate = (gates: readonly SpawnPoint[], at: THREE.Vector3) =>
  gates.some(g => Math.hypot(g.position.x - at.x, g.position.z - at.z) < 6);

describe('The Sandbox waves (Wave Control)', () => {
  it('stay idle until started, then start, stop (enemies stay) and clear & stop (enemies go)', () => {
    const h = harness();
    h.waves.start();
    h.run(10);
    expect(h.waves.active).toBe(false);
    expect(h.spawned.length).toBe(0);

    h.waves.startWaves(presetRules('crucible'));
    expect(h.waves.active).toBe(true);
    expect(h.tallowLoads()).toBe(1);
    h.run(8);
    expect(h.waves.wave).toBe(1);
    expect(h.alive.length).toBeGreaterThan(0);
    // Every squad on foot walks in at a gate.
    for (const e of h.spawned) expect(nearGate(h.gates, e.at)).toBe(true);

    const before = h.alive.length;
    h.waves.stopWaves(false);
    expect(h.waves.active).toBe(false);
    expect(h.alive.length).toBe(before);
    h.run(30);
    expect(h.spawned.length).toBe(before);

    h.waves.startWaves();
    h.run(8);
    h.waves.stopWaves(true);
    expect(h.waves.active).toBe(false);
    expect(h.killAlls()).toBe(1);
    expect(h.alive.length).toBe(0);
    // Asking for the models again reuses the first load.
    expect(h.tallowLoads()).toBe(1);
  });

  it('start the next wave after the break once the field is cleared', () => {
    const h = harness();
    h.waves.startWaves(cleanRules({ ...presetRules('crucible'), breakSeconds: 5 }));
    for (let i = 0; i < 60 && h.waves.phase !== 'clearing'; i++) h.run(1);
    expect(h.waves.wave).toBe(1);
    h.kill();
    h.run(0.3);
    expect(h.waves.phase).toBe('intermission');
    expect(h.waves.nextWaveIn).toBeGreaterThan(4);
    h.run(5.5);
    expect(h.waves.wave).toBe(2);
    expect(h.waves.phase).not.toBe('intermission');
  });

  it('hold the alive count at the cap, up to the map limit of 72', () => {
    const h = harness();
    h.waves.startWaves(cleanRules({ ...presetRules('crucible', 30), cap: 72 }));
    h.run(80);
    expect(h.alive.length).toBeGreaterThan(48);
    expect(h.alive.length).toBeLessThanOrEqual(72 + 9);
    const g = harness();
    g.waves.startWaves(cleanRules({ ...presetRules('crucible', 30), cap: 16 }));
    g.run(80);
    expect(g.alive.length).toBeLessThanOrEqual(16 + 1);
  });

  it('use only the 4 gates farthest from the player when asked', () => {
    const h = harness();
    // The player at the south-west gate of the driving course: it and its neighbours are never used.
    h.player.position.copy(h.gates[6]!.position);
    h.waves.startWaves(cleanRules({ ...presetRules('crucible', 12), gates: 'far' }));
    h.run(40);
    const used = new Set(h.entered.map(p => h.gates.indexOf(p)));
    expect(used.size).toBeGreaterThan(1);
    expect(used.has(6)).toBe(false);
    expect(used.has(3)).toBe(false);
    for (const i of used) expect(i).toBeGreaterThanOrEqual(0);
  });

  it('play Endless Humans from wave 3 as soldiers only, and stop after wave 10', () => {
    const h = harness();
    h.waves.startWaves(presetRules('humans', 3));
    h.run(6);
    expect(h.waves.wave).toBe(3);
    expect(h.spawned.length).toBeGreaterThan(0);
    for (const e of h.spawned) expect(['trooper', 'gunner', 'brute', 'rocketeer', 'sniper', 'riot', 'warden']).toContain(e.id);

    const last = harness();
    last.waves.startWaves(presetRules('humans', HUMANS_LAST_WAVE));
    last.run(5);
    expect(last.waves.wave).toBe(10);
    let highest = 0;
    for (let i = 0; i < 120 && last.waves.active; i++) {
      last.run(1);
      highest = Math.max(highest, last.waves.wave);
      last.kill();
    }
    expect(highest).toBe(10);
    expect(last.waves.active).toBe(false);
  });

  it('send Vehicle Assault vehicles from the gates toward the player, crewed, and hold the wave until they are gone', () => {
    const h = harness();
    h.waves.startWaves(presetRules('vehicles', 3));
    h.run(40);
    expect(h.live.length).toBeGreaterThanOrEqual(3);
    expect(h.live.some(v => v.kind === 'tank')).toBe(true);
    for (const v of h.live) {
      expect(nearGate(h.gates, v.at)).toBe(true);
      const end = v.route[v.route.length - 1]!;
      const before = Math.hypot(v.at.x - h.player.position.x, v.at.z - h.player.position.z);
      expect(Math.hypot(end.x - h.player.position.x, end.z - h.player.position.z)).toBeLessThan(before);
    }
    expect(h.live.find(v => v.kind === 'truck')!.crew.length).toBe(6);
    h.kill();
    h.run(3);
    expect(h.waves.phase).not.toBe('intermission');
    h.kill(true);
    h.run(1);
    expect(h.waves.phase).toBe('intermission');
  });

  it('run Boss Rush with the Crucible bosses only, never a Sump boss', () => {
    const h = harness();
    h.waves.startWaves(cleanRules({ ...presetRules('bosses'), breakSeconds: 0 }));
    for (let w = 0; w < 8; w++) {
      h.run(12);
      h.kill();
    }
    expect(h.bosses.length).toBeGreaterThan(4);
    expect(new Set(h.bosses)).toEqual(new Set(['juggernaut', 'titan']));
    for (const b of BROKEN_BOSSES) expect(h.bosses).not.toContain(b);
  });

  it('change the cap and the break on waves in progress, and start over on a new preset', () => {
    const h = harness();
    h.waves.startWaves(cleanRules({ ...presetRules('crucible'), breakSeconds: 40 }));
    h.run(8);
    h.waves.setRules(cleanRules({ ...h.waves.settings, cap: 12, breakSeconds: 2 }));
    expect(h.waves.active).toBe(true);
    expect(h.waves.wave).toBe(1);
    expect(h.waves.rules.maxAlive).toBe(12);
    expect(h.waves.rules.breakSeconds).toBe(2);
    h.waves.setRules(presetRules('humans', 5));
    expect(h.waves.settings.preset).toBe('humans');
    h.run(5);
    expect(h.waves.wave).toBe(5);
  });

  it('obey the terminal event too', () => {
    const h = harness();
    h.events.emit('proving:waves_control', { action: 'start', rules: presetRules('humans', 2) });
    expect(h.waves.active).toBe(true);
    expect(h.waves.settings.preset).toBe('humans');
    h.events.emit('proving:waves_control', { action: 'stop', clearAlive: true });
    expect(h.waves.active).toBe(false);
  });
});

describe('The Sandbox waves and the shop', () => {
  it("keep Wave Control's break when Procurement stretches it after a clear", () => {
    const h = harness();
    h.waves.startWaves(cleanRules({ ...presetRules('crucible'), breakSeconds: 5 }));
    for (let i = 0; i < 60 && h.waves.phase !== 'clearing'; i++) h.run(1);
    h.kill();
    h.run(0.2);
    expect(h.waves.phase).toBe('intermission');
    // The shop's supply break (contracts/shop/index.ts) the frame after the clear.
    h.waves.nextWaveIn = 25;
    h.run(0.1);
    expect(h.waves.nextWaveIn).toBeLessThanOrEqual(5);
  });

  it('count each of the 8 gates once, though the map lists each twice', () => {
    const h = harness();
    const ctx = (h.waves as unknown as { boundCtx: { world: { spawnPoints: SpawnPoint[] } } }).boundCtx;
    const doubled = h.gates.map(g => ({ ...g, kind: 'gate' as const }));
    ctx.world.spawnPoints.push(...doubled);
    h.waves.startWaves(cleanRules({ ...presetRules('crucible', 12), gates: 'far' }));
    h.run(40);
    const used = new Set(h.entered.map(p => `${Math.round(p.position.x)},${Math.round(p.position.z)}`));
    expect(used.size).toBeLessThanOrEqual(4);
    expect(h.entered.every(p => p.kind === 'gate')).toBe(true);
    expect((h.waves as unknown as { gates: unknown[] }).gates.length).toBe(8);
  });
});

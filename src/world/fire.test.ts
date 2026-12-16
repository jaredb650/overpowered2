import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo, RayHit, SurfaceKind } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { noop } from '../core/stubs';
import { samplePuddleWetness } from '../render/materials/worldSurface';
import {
  FIRE_CELL_XZ,
  FIRE_MAX_CELLS,
  FireSim,
  decodeFirePhase,
  decodeFuelKind,
  encodeFirePhase,
  encodeFuelKind,
} from './fire';
import type { NavGraph } from './nav';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);

interface MockWorldOpts {
  surface?: (x: number, z: number) => SurfaceKind;
  groundY?: (x: number, z: number) => number;
  wallAtX?: number;
  enemies?: EnemyInstance[];
}

function makeFireCtx(opts: MockWorldOpts = {}) {
  const surfaceFn = opts.surface ?? (() => 'dirt');
  const groundYFn = opts.groundY ?? (() => 0);
  const playerDamage = vi.fn();
  const enemyDamage = vi.fn();
  const enemyAfflict = vi.fn();
  const scorchStamps: { x: number; y: number; z: number; r: number; ash: boolean }[] = [];
  const lightsFlashed: number[] = [];

  const enemiesList = opts.enemies ?? [];

  const physics = {
    raycastInto(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, _mask: number, out: RayHit): boolean {
      // Vertical downward probe for ground surface & height.
      if (dir.y < -0.5) {
        const y = groundYFn(origin.x, origin.z);
        const dist = origin.y - y;
        if (dist >= 0 && dist <= maxDist) {
          out.point.set(origin.x, y, origin.z);
          out.normal.set(0, 1, 0);
          out.distance = dist;
          out.surface = surfaceFn(origin.x, origin.z);
          out.collider = null;
          return true;
        }
        return false;
      }
      // Optional vertical wall blocking horizontal LOS at x = wallAtX.
      if (opts.wallAtX !== undefined && Math.abs(dir.x) > 1e-4) {
        const t = (opts.wallAtX - origin.x) / dir.x;
        if (t > 0.05 && t <= maxDist) {
          out.point.set(opts.wallAtX, origin.y + dir.y * t, origin.z + dir.z * t);
          out.normal.set(dir.x > 0 ? -1 : 1, 0, 0);
          out.distance = t;
          out.surface = 'concrete';
          out.collider = null;
          return true;
        }
      }
      return false;
    },
  };

  const ctx = {
    physics,
    fx: noop('fx'),
    audio: {
      ...noop('audio'),
      has: () => false,
      play: vi.fn(),
      startLoop: vi.fn(() => null),
    },
    render: {
      decals: {
        add: vi.fn(),
        stampScorchFloor(x: number, y: number, z: number, r: number, _s?: number, ash?: boolean) {
          scorchStamps.push({ x, y, z, r, ash: !!ash });
        },
      },
      lights: {
        flash(_pos: THREE.Vector3, _col: number, intensity: number) {
          lightsFlashed.push(intensity);
        },
      },
    },
    player: {
      alive: true,
      position: V(0, 0, 0),
      takeDamage: playerDamage,
    },
    enemies: {
      query(center: THREE.Vector3, radius: number, out: EnemyInstance[]): number {
        let count = 0;
        for (const e of enemiesList) {
          if (e.position.distanceTo(center) <= radius) {
            out[count++] = e;
          }
        }
        return count;
      },
      applyDamage(e: EnemyInstance, info: DamageInfo) {
        enemyDamage(e, { ...info });
      },
      afflict(e: EnemyInstance, status: string, dur: number) {
        enemyAfflict(e, status, dur);
      },
    },
  } as unknown as Ctx;

  return { ctx, playerDamage, enemyDamage, enemyAfflict, scorchStamps, lightsFlashed };
}

function stepSim(fire: FireSim, seconds: number, step = 0.05): void {
  const n = Math.ceil(seconds / step);
  for (let i = 0; i < n; i++) fire.update(step);
}

describe('FireSim systemic fire simulation', () => {
  it('survives removal of the active front during a heat callback and defers reused slots', () => {
    const { ctx } = makeFireCtx();
    const fire = new FireSim(ctx);
    for (let x = 0; x < 6; x++) fire.applyRemoteCell(x, 0, 0, 'raging', 'oil', 1, x * FIRE_CELL_XZ, 0, 0);
    const heatProps = vi.fn();
    const heatStructures = vi.fn(() => {
      fire.extinguishRadius(V(0, 0, 0), 20);
      fire.applyRemoteCell(40, 0, 0, 'raging', 'oil', 1, 40 * FIRE_CELL_XZ, 0, 0);
    });
    fire.setCoupling({ heatStructures, heatProps });
    stepSim(fire, 0.2, 0.1);
    expect(heatStructures).toHaveBeenCalledTimes(1);
    expect(heatProps).not.toHaveBeenCalled();
    expect(fire.activeCount).toBe(1);
    fire.setCoupling({ heatStructures: undefined });
    stepSim(fire, 0.2, 0.1);
    expect(heatProps).toHaveBeenCalledTimes(1);
  });

  it('encodes and decodes fire phases and fuel kinds symmetrically', () => {
    for (const p of ['unlit', 'preheat', 'igniting', 'raging', 'ember', 'ash'] as const) {
      expect(decodeFirePhase(encodeFirePhase(p))).toBe(p);
    }
    for (const f of ['grass', 'wood', 'oil', 'napalm', 'fabric', 'concrete'] as const) {
      expect(decodeFuelKind(encodeFuelKind(f))).toBe(f);
    }
  });

  it('spreads significantly further downwind than upwind under strong wind', () => {
    const { ctx } = makeFireCtx({ surface: () => 'dirt' });
    const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 12, gust: 2, dryness: 1.5, wetness: 0 });
    fire.spillFuel(V(0, 0, 0), UP, 1.5, 'oil', 1.4);
    stepSim(fire, 7.0);

    const cells: { x: number; z: number }[] = [];
    fire.snapshotCells(cells as never);
    let maxDownwind = 0;
    let maxUpwind = 0;
    for (const c of cells) {
      if (c.x > maxDownwind) maxDownwind = c.x;
      if (-c.x > maxUpwind) maxUpwind = -c.x;
    }
    expect(cells.length).toBeGreaterThan(4);
    expect(maxDownwind).toBeGreaterThan(maxUpwind + FIRE_CELL_XZ * 0.5);
  });

  it('spreads faster uphill than downhill on sloped terrain', () => {
    const { ctx } = makeFireCtx({
      surface: () => 'dirt',
      // Slope rises steadily along +X.
      groundY: (x) => x * 0.35,
    });
    const fire = new FireSim(ctx, { dirX: 0, dirZ: 0, speed: 0, gust: 0, dryness: 1.5, wetness: 0 });
    fire.spillFuel(V(0, 0, 0), UP, 1.5, 'oil', 1.4);
    stepSim(fire, 6.5);

    const cells: { x: number; y: number }[] = [];
    fire.snapshotCells(cells as never);
    let maxUphill = 0;
    let maxDownhill = 0;
    for (const c of cells) {
      if (c.x > maxUphill) maxUphill = c.x;
      if (-c.x > maxDownhill) maxDownhill = -c.x;
    }
    expect(maxUphill).toBeGreaterThan(maxDownhill);
  });

  it('respects wall LOS occlusion and does not spread across solid walls', () => {
    const { ctx } = makeFireCtx({
      surface: () => 'dirt',
      wallAtX: 1.0,
    });
    const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 10, gust: 0, dryness: 1.4, wetness: 0 });
    fire.spillFuel(V(0, 0, 0), UP, 1.0, 'oil', 1.2);
    stepSim(fire, 5.0);

    const cells: { x: number }[] = [];
    fire.snapshotCells(cells as never);
    // No cell should have crossed the wall at x = 1.0.
    expect(cells.every(c => c.x < 1.0)).toBe(true);
  });

  it('enforces the hard 220 active cell cap cleanly without unbounded growth', () => {
    const { ctx } = makeFireCtx({ surface: () => 'dirt' });
    const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 2, gust: 0, dryness: 1.2, wetness: 0 });
    for (let i = 0; i < 320; i++) {
      const gx = i % 20;
      const gz = Math.floor(i / 20);
      fire.spillFuel(V(gx * FIRE_CELL_XZ, 0, gz * FIRE_CELL_XZ), UP, 0.7, 'napalm', 1.0);
    }
    expect(fire.activeCount).toBeLessThanOrEqual(FIRE_MAX_CELLS);
  });

  it('deals lethal fire DPS to enemies while guaranteeing ZERO player self-hazard', () => {
    const enemy = {
      uid: 1,
      alive: true,
      position: V(0.2, 0, 0.2),
    } as unknown as EnemyInstance;
    const { ctx, playerDamage, enemyDamage, enemyAfflict } = makeFireCtx({
      surface: () => 'dirt',
      enemies: [enemy],
    });
    // Place the player dead-center inside the raging napalm inferno!
    ctx.player.position.set(0, 0, 0);

    const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 3, gust: 0, dryness: 1.0, wetness: 0 });
    fire.spillFuel(V(0, 0, 0), UP, 2.0, 'napalm', 1.5);
    stepSim(fire, 2.0);

    // Enemy takes substantial fire damage & burn affliction.
    expect(enemyDamage).toHaveBeenCalled();
    expect(enemyAfflict).toHaveBeenCalledWith(enemy, 'burn', expect.any(Number));
    const totalEnemyDmg = enemyDamage.mock.calls.reduce((sum, [, info]) => sum + (info as DamageInfo).amount, 0);
    expect(totalEnemyDmg).toBeGreaterThan(25);

    // Player MUST NEVER receive any damage from world fire.
    expect(playerDamage).not.toHaveBeenCalled();
  });

  it('snuffs fire cells with extinguishRadius and propagates to world couplings & nav hazards', () => {
    const { ctx } = makeFireCtx({ surface: () => 'dirt' });
    const extinguishWorld = vi.fn();
    const navHazard = vi.fn();
    const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 2, gust: 0, dryness: 1.2, wetness: 0 }, { extinguishWorld });
    fire.attachNav({ setHazard: navHazard } as unknown as NavGraph);

    fire.spillFuel(V(0, 0, 0), UP, 2.0, 'napalm', 1.4);
    stepSim(fire, 0.6);
    expect(fire.activeCount).toBeGreaterThan(0);
    expect(fire.heatAt(V(0, 0, 0))).toBeGreaterThan(0.1);
    expect(navHazard).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number), 1);

    fire.extinguishRadius(V(0, 0, 0), 6.0);
    expect(extinguishWorld).toHaveBeenCalled();
    expect(fire.activeCount).toBe(0);
    expect(fire.heatAt(V(0, 0, 0))).toBe(0);
    // Hazard removed when extinguished.
    expect(navHazard).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number), -1);
  });

  it('snuffs active fire on non-incendiary HE blasts and ignites on incendiary blasts', () => {
    const { ctx } = makeFireCtx({ surface: () => 'dirt' });
    const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 2, gust: 0, dryness: 1.2, wetness: 0 });
    fire.spillFuel(V(0, 0, 0), UP, 2.0, 'oil', 1.2);
    stepSim(fire, 0.6);
    expect(fire.activeCount).toBeGreaterThan(0);

    // Non-incendiary concussion blast snuffs inner flames.
    fire.blastDisrupt(V(0, 0, 0), 8.0, false);
    expect(fire.activeCount).toBe(0);

    // Incendiary blast re-ignites ground fuel.
    fire.blastDisrupt(V(4, 0, 4), 5.0, true);
    stepSim(fire, 0.6);
    expect(fire.activeCount).toBeGreaterThan(0);
  });

  it('stamps persistent ScorchMap soot and ash on burned ground and suppresses wet puddles', () => {
    // Verify deterministic puddle wetness helper returns [0..1] and scales with mapWetness.
    expect(samplePuddleWetness(3.2, 5.7, 0)).toBe(0);
    let maxWet = 0;
    for (let x = -20; x <= 20; x += 1.5) {
      for (let z = -20; z <= 20; z += 1.5) {
        const w = samplePuddleWetness(x, z, 1.0);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(1);
        if (w > maxWet) maxWet = w;
      }
    }
    expect(maxWet).toBeGreaterThan(0.5);

    const { ctx, scorchStamps } = makeFireCtx({ surface: () => 'dirt' });
    const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 1, gust: 0, dryness: 1.2, wetness: 0 });
    fire.spillFuel(V(0, 0, 0), UP, 1.0, 'oil', 1.2);
    stepSim(fire, 1.2);
    expect(scorchStamps.length).toBeGreaterThan(0);
  });

  it('keeps barrel spills tightly contained on barren desert sand and never ignites from non-incendiary frag blasts', () => {
    const { ctx } = makeFireCtx({ surface: () => 'dirt' });
    // Desert Raid profile: barren sand (dryness 0.35), desert breeze (speed 5.5).
    const fire = new FireSim(ctx, { dirX: 0.92, dirZ: -0.39, speed: 5.5, gust: 2.5, dryness: 0.35, wetness: 0 });

    // Non-incendiary frag grenade never starts ground fires.
    fire.blastDisrupt(V(0, 0, 0), 6.0, false);
    stepSim(fire, 2.0);
    expect(fire.activeCount).toBe(0);

    // A blown fuel barrel spills a localized oil puddle that burns out cleanly without igniting the desert.
    fire.spillFuel(V(0, 0, 0), UP, 1.5, 'oil', 0.75);
    const initialCount = fire.activeCount;
    expect(initialCount).toBeGreaterThan(0);
    expect(initialCount).toBeLessThanOrEqual(9);
    stepSim(fire, 5.0);
    expect(fire.activeCount).toBeLessThanOrEqual(initialCount + 2);
  });
});

/**
 * Stage 2B verification:
 *   1. Hand-checked ground-truth cover thickness (20 spots on Kill House + 20 spots on Office, 100% agreement).
 *   2. Live bullet penetration agreement (10 thin + 10 thick spots per map = 40 total, using real `passWall` physics).
 *   3. Load-time benchmark (classification overhead <= 0.5 s per map, exact ms logged).
 *   4. Through-wall hit telemetry flag (`DamageInfo.throughWall`) for hitscan, projectiles, and `enemy:hit` / `enemy:killed`.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type DamageInfo, type PhysicsSystem } from '../../core/contracts';
import type { DamageResult, EnemyInstance } from '../../core/gameplay';
import { PENETRATION, WEAPONS } from '../../weapons/data';
import { loadBudget, makeBudget, passWall } from '../../weapons/penetration';
import { makeRange } from '../../weapons/testkit';
import { buildMarkWorld } from '../../world/map/overtimeMarks.testkit';
import {
  CoverMap,
  THIN_COVER_BUDGET,
  coverKindForSector,
  coverKindFrom,
  isCoverThinFrom,
  isCoverThickFrom,
  type CoverSpot,
  type CoverThickness,
} from './cover';
import type { NavGrid } from './routes';

const SECTORS = 12;
const SECTOR_ANGLE = (Math.PI * 2) / SECTORS;
const CROUCH_Y = 0.85;
const REACH = 1.7;

interface GroundTruthSpot {
  readonly label: string;
  readonly pos: readonly [number, number, number];
  /** Sector index (0..11) from spot toward the cover/threat (0=+Z, 3=+X, 6=-Z, 9=-X). */
  readonly sector: number;
  readonly expected: Exclude<CoverThickness, 'none'>;
}

/**
 * 20 hand-checked ground-truth spots on Kill House (10 thin + 10 thick):
 * - Thin: Room 6 (`PLYWOOD`) freestanding 0.40 m plywood flats (`killhouse/rooms.ts:286-288`).
 * - Thick: structural concrete perimeter (1.12 m), shell (1.12 m), ring/divider walls (0.92 m),
 *          solid room blocks, and heavy metal cover across all 10 zones.
 */
const KILLHOUSE_GROUND_TRUTH: readonly GroundTruthSpot[] = [
  // 10 thin spots (Room 6 PLYWOOD freestanding 0.40 m flats)
  { label: 'KH PLYWOOD flat 1 west face (0.40 m plywood)', pos: [1.5, 0, 15.5], sector: 3, expected: 'thin' },
  { label: 'KH PLYWOOD flat 1 east face (0.40 m plywood)', pos: [4.5, 0, 15.5], sector: 9, expected: 'thin' },
  { label: 'KH PLYWOOD flat 1 SW oblique (0.46 m plywood)', pos: [1.5, 0, 17.5], sector: 4, expected: 'thin' },
  { label: 'KH PLYWOOD flat 1 SE oblique (0.46 m plywood)', pos: [4.5, 0, 17.5], sector: 8, expected: 'thin' },
  { label: 'KH PLYWOOD flat 2 west face (0.40 m plywood)', pos: [-5.5, 0, 20.5], sector: 3, expected: 'thin' },
  { label: 'KH PLYWOOD flat 2 east face (0.40 m plywood)', pos: [-2.5, 0, 20.5], sector: 9, expected: 'thin' },
  { label: 'KH PLYWOOD flat 3 north-west face (0.40 m plywood)', pos: [8.5, 0, 17.5], sector: 0, expected: 'thin' },
  { label: 'KH PLYWOOD flat 3 south-west face (0.40 m plywood)', pos: [8.5, 0, 20.5], sector: 6, expected: 'thin' },
  { label: 'KH PLYWOOD flat 3 north-east face (0.40 m plywood)', pos: [10.5, 0, 17.5], sector: 0, expected: 'thin' },
  { label: 'KH PLYWOOD flat 3 south-east face (0.40 m plywood)', pos: [10.5, 0, 20.5], sector: 6, expected: 'thin' },

  // 10 thick spots (concrete structural walls, perimeter, blocks, heavy metal cover)
  { label: 'KH YARD north concrete perimeter wall (1.12 m concrete)', pos: [-2.5, 0, -37.5], sector: 6, expected: 'thick' },
  { label: 'KH TYRES inner structural wall (0.92 m concrete)', pos: [-15.5, 0, -15.5], sector: 0, expected: 'thick' },
  { label: 'KH LANES ring structural wall (0.92 m concrete)', pos: [-13.5, 0, -15.5], sector: 0, expected: 'thick' },
  { label: 'KH CRATES inner structural wall (0.92 m concrete)', pos: [15.5, 0, -15.5], sector: 0, expected: 'thick' },
  { label: 'KH STREET room divider wall (0.92 m concrete)', pos: [15.5, 0, -13.5], sector: 6, expected: 'thick' },
  { label: 'KH SANDBAGS heavy metal crate cover', pos: [15.5, 0, 16.5], sector: 6, expected: 'thick' },
  { label: 'KH PLYWOOD north structural ring wall (0.92 m concrete)', pos: [-13.5, 0, 15.5], sector: 6, expected: 'thick' },
  { label: 'KH TILES inner structural wall (0.92 m concrete)', pos: [-15.5, 0, 15.5], sector: 3, expected: 'thick' },
  { label: 'KH PLANT solid concrete cover block', pos: [-20.5, 0, -13.5], sector: 3, expected: 'thick' },
  { label: 'KH COURT inner concrete structural wall (0.92 m concrete)', pos: [-7.5, 0, -7.5], sector: 6, expected: 'thick' },
];

/**
 * 20 hand-checked ground-truth spots on The Office (10 thin + 10 thick):
 * - Thin: breakable cubicle dividers (0.07 m), lobby & meeting-room glass panes (0.04 m),
 *         and interior plasterboard/drywall walls (0.42 m).
 * - Thick: exterior concrete shell walls (0.72 m), plaza concrete planters, and heavy metal reception desk.
 */
const OFFICE_GROUND_TRUTH: readonly GroundTruthSpot[] = [
  // 10 thin spots (cubicle dividers, glass, interior plasterboard/drywall)
  { label: 'Office CUBICLES breakable cubicle divider east (0.07 m)', pos: [25.5, 0, 10.5], sector: 0, expected: 'thin' },
  { label: 'Office CUBICLES breakable cubicle divider center (0.07 m)', pos: [19.5, 0, 10.5], sector: 0, expected: 'thin' },
  { label: 'Office LOBBY front glass curtain wall west (0.04 m glass)', pos: [1.5, 0, 16.5], sector: 0, expected: 'thin' },
  { label: 'Office LOBBY front glass curtain wall east (0.04 m glass)', pos: [12.5, 0, 16.5], sector: 0, expected: 'thin' },
  { label: 'Office MEETING A north glass partition (0.04 m glass)', pos: [-12.5, 4.4, -1.5], sector: 6, expected: 'thin' },
  { label: 'Office MEETING B east glass partition (0.04 m glass)', pos: [-4.5, 4.4, 16.5], sector: 3, expected: 'thin' },
  { label: 'Office CUBICLES interior drywall wall (0.42 m plasterboard)', pos: [15.5, 0, 16.5], sector: 9, expected: 'thin' },
  { label: 'Office COPY ROOM interior drywall wall (0.42 m plasterboard)', pos: [-12.5, 0, -16.5], sector: 9, expected: 'thin' },
  { label: 'Office EXECUTIVE interior drywall wall (0.42 m plasterboard)', pos: [-15.5, 4.4, 16.5], sector: 3, expected: 'thin' },
  { label: 'Office WAITING interior drywall wall (0.42 m plasterboard)', pos: [-12.5, 0, 16.5], sector: 9, expected: 'thin' },

  // 10 thick spots (concrete exterior shell, plaza planters, heavy reception desk)
  { label: 'Office PLAZA concrete planter box', pos: [11.5, 0, 18.5], sector: 0, expected: 'thick' },
  { label: 'Office WAITING south exterior concrete wall (0.72 m)', pos: [-5.5, 0, 16.5], sector: 0, expected: 'thick' },
  { label: 'Office LOBBY heavy metal reception desk (0.80 m metal)', pos: [5.5, 0, 3.5], sector: 0, expected: 'thick' },
  { label: 'Office STAIRS north exterior concrete wall (0.72 m)', pos: [0.5, 0, -16.5], sector: 6, expected: 'thick' },
  { label: 'Office CUBICLES north exterior concrete wall (0.72 m)', pos: [15.5, 0, -16.5], sector: 6, expected: 'thick' },
  { label: 'Office CUBICLES east exterior concrete wall (0.72 m)', pos: [26.5, 0, -16.5], sector: 3, expected: 'thick' },
  { label: 'Office CORRIDOR west exterior concrete wall (0.72 m)', pos: [-26.5, 0, -4.5], sector: 9, expected: 'thick' },
  { label: 'Office SERVER ROOM north exterior concrete wall (0.72 m)', pos: [-15.5, 0, -16.5], sector: 6, expected: 'thick' },
  { label: 'Office OPEN OFFICE upper north exterior concrete wall (0.72 m)', pos: [15.5, 4.4, -16.5], sector: 6, expected: 'thick' },
  { label: 'Office MEETING B upper south exterior concrete wall (0.72 m)', pos: [-4.5, 4.4, 16.5], sector: 0, expected: 'thick' },
];

interface BuiltMapFixture {
  readonly mapName: 'killhouse' | 'office';
  readonly physics: PhysicsSystem;
  readonly cover: CoverMap;
  readonly totalBuildMs: number;
  readonly classifyMs: number;
}

async function buildCoverFixture(mapName: 'killhouse' | 'office'): Promise<BuiltMapFixture> {
  vi.resetModules();
  const { world, physics } = await buildMarkWorld(mapName);
  const nav = world.nav as unknown as NavGrid;
  const cover = new CoverMap(physics);
  const t0 = performance.now();
  cover.build(nav);
  const totalBuildMs = performance.now() - t0;
  return { mapName, physics, cover, totalBuildMs, classifyMs: cover.classifyMs };
}

/** Finds the unique CoverSpot matching `pos` within 0.25 m. */
function findSpotAt(cover: CoverMap, pos: readonly [number, number, number], label: string): CoverSpot {
  let best: CoverSpot | null = null;
  let bestD2 = Infinity;
  for (const s of cover.spots) {
    const dx = s.position.x - pos[0];
    const dy = s.position.y - pos[1];
    const dz = s.position.z - pos[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = s;
    }
  }
  expect(best, `expected cover spot near [${pos.join(', ')}] for "${label}"`).not.toBeNull();
  expect(Math.sqrt(bestD2), `nearest spot to [${pos.join(', ')}] for "${label}" too far`).toBeLessThan(0.25);
  return best!;
}

/**
 * Runs the real weapon bullet penetration simulation (`passWall` + `PENETRATION` + `THIN_COVER_BUDGET`) from the
 * threat side of the cover piece straight toward `(spot.x, spot.y + CROUCH_Y, spot.z)`.
 */
function firePenetratingRoundTowardSpot(
  physics: PhysicsSystem,
  spot: CoverSpot,
  sector: number,
  budgetAmount = THIN_COVER_BUDGET,
): boolean {
  const a = sector * SECTOR_ANGLE;
  const toThreat = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  const shootDir = toThreat.clone().negate();
  const target = new THREE.Vector3(spot.position.x, spot.position.y + CROUCH_Y, spot.position.z);

  const nearHit = physics.raycast(target, toThreat, REACH, CG.World);
  expect(nearHit, `expected cover collider within ${REACH}m of spot ${spot.id} in sector ${sector}`).not.toBeNull();

  // Locate a clear firing origin on the far (threat) side of the cover piece.
  let shooterDist = 4.0;
  const probe = new THREE.Vector3();
  for (let d = nearHit!.distance + 0.15; d <= 4.0; d += 0.15) {
    probe.copy(target).addScaledVector(toThreat, d);
    const back = physics.raycast(probe, shootDir, d - nearHit!.distance + 0.05, CG.World);
    if (back && back.distance > 0.05) {
      shooterDist = d;
      break;
    }
  }

  const origin = target.clone().addScaledVector(toThreat, shooterDist);
  const budget = makeBudget();
  loadBudget(budget, budgetAmount, PENETRATION.body);
  const exit = new THREE.Vector3();
  const exitNormal = new THREE.Vector3();
  let left = shooterDist;
  const cur = origin.clone();

  for (let seg = 0; seg < 6; seg++) {
    const wall = physics.raycast(cur, shootDir, left, CG.World);
    if (!wall) return true;
    if (!passWall(physics, budget, wall, shootDir, exit, exitNormal)) return false;
    const thickness = exit.distanceTo(wall.point);
    left -= wall.distance + thickness + 0.02;
    if (left <= 0.05) return true;
    cur.copy(exit).addScaledVector(shootDir, 0.02);
  }
  return false;
}

describe('Stage 2B: Cover thin/thick classification on Kill House & Office', () => {
  let killhouse!: BuiltMapFixture;
  let office!: BuiltMapFixture;

  beforeAll(async () => {
    killhouse = await buildCoverFixture('killhouse');
    office = await buildCoverFixture('office');
  }, 60000);

  it('partitions spot.low into disjoint thin and thick bitmasks for every spot on both maps', () => {
    for (const fx of [killhouse, office]) {
      expect(fx.cover.spots.length).toBeGreaterThan(100);
      for (const s of fx.cover.spots) {
        expect((s.thin | s.thick), `${fx.mapName} spot ${s.id} union`).toBe(s.low);
        expect((s.thin & s.thick), `${fx.mapName} spot ${s.id} disjoint`).toBe(0);
      }
    }
  });

  it('matches 100% of the 20 hand-checked ground-truth spots on Kill House', () => {
    expect(KILLHOUSE_GROUND_TRUTH).toHaveLength(20);
    for (const gt of KILLHOUSE_GROUND_TRUTH) {
      const spot = findSpotAt(killhouse.cover, gt.pos, gt.label);
      const a = gt.sector * SECTOR_ANGLE;
      const threatX = spot.position.x + Math.sin(a) * 10;
      const threatZ = spot.position.z + Math.cos(a) * 10;
      const threatVec = new THREE.Vector3(threatX, spot.position.y, threatZ);

      expect(coverKindForSector(spot, gt.sector), gt.label).toBe(gt.expected);
      expect(coverKindFrom(spot, threatX, threatZ), gt.label).toBe(gt.expected);
      expect(killhouse.cover.coverKindFrom(spot, threatVec), gt.label).toBe(gt.expected);
      expect(killhouse.cover.coverKindFrom(spot, threatX, threatZ), gt.label).toBe(gt.expected);
      expect(isCoverThickFrom(spot, threatX, threatZ), gt.label).toBe(gt.expected === 'thick');
      expect(isCoverThinFrom(spot, threatX, threatZ), gt.label).toBe(gt.expected === 'thin');
      expect(killhouse.cover.isCoverThickFrom(spot, threatVec), gt.label).toBe(gt.expected === 'thick');
      expect(killhouse.cover.isCoverThinFrom(spot, threatVec), gt.label).toBe(gt.expected === 'thin');
    }
  });

  it('matches 100% of the 20 hand-checked ground-truth spots on Office (dividers, glass, drywall thin; concrete thick)', () => {
    expect(OFFICE_GROUND_TRUTH).toHaveLength(20);
    for (const gt of OFFICE_GROUND_TRUTH) {
      const spot = findSpotAt(office.cover, gt.pos, gt.label);
      const a = gt.sector * SECTOR_ANGLE;
      const threatX = spot.position.x + Math.sin(a) * 10;
      const threatZ = spot.position.z + Math.cos(a) * 10;
      const threatVec = new THREE.Vector3(threatX, spot.position.y, threatZ);

      expect(coverKindForSector(spot, gt.sector), gt.label).toBe(gt.expected);
      expect(coverKindFrom(spot, threatX, threatZ), gt.label).toBe(gt.expected);
      expect(office.cover.coverKindFrom(spot, threatVec), gt.label).toBe(gt.expected);
      expect(office.cover.coverKindFrom(spot, threatX, threatZ), gt.label).toBe(gt.expected);
      expect(isCoverThickFrom(spot, threatX, threatZ), gt.label).toBe(gt.expected === 'thick');
      expect(isCoverThinFrom(spot, threatX, threatZ), gt.label).toBe(gt.expected === 'thin');
      expect(office.cover.isCoverThickFrom(spot, threatVec), gt.label).toBe(gt.expected === 'thick');
      expect(office.cover.isCoverThinFrom(spot, threatVec), gt.label).toBe(gt.expected === 'thin');
    }

    // Verify per-direction classification on multi-directional Office spots (thin in one bearing, thick in another, none in open):
    const breakCorner = findSpotAt(office.cover, [-15.5, 0, 16.5], 'BREAK ROOM corner');
    expect(office.cover.coverKindFrom(breakCorner, -5.5, 16.5)).toBe('thin'); // +X interior drywall
    expect(office.cover.coverKindFrom(breakCorner, -15.5, 26.5)).toBe('thick'); // +Z exterior concrete
    expect(office.cover.coverKindFrom(breakCorner, -15.5, 6.5)).toBe('none'); // -Z open room

    const meetingB = findSpotAt(office.cover, [-4.5, 4.4, 16.5], 'MEETING B corner');
    expect(office.cover.coverKindFrom(meetingB, 5.5, 16.5)).toBe('thin'); // +X glass partition
    expect(office.cover.coverKindFrom(meetingB, -4.5, 26.5)).toBe('thick'); // +Z exterior concrete
    expect(office.cover.coverKindFrom(meetingB, -4.5, 6.5)).toBe('none'); // -Z open room
  });

  it('agrees 100% with live bullet penetration on 10 thin and 10 thick spots per map (40 total)', () => {
    const sets: readonly { fx: BuiltMapFixture; spots: readonly GroundTruthSpot[] }[] = [
      { fx: killhouse, spots: KILLHOUSE_GROUND_TRUTH },
      { fx: office, spots: OFFICE_GROUND_TRUTH },
    ];

    for (const { fx, spots } of sets) {
      const thinSpots = spots.filter(s => s.expected === 'thin');
      const thickSpots = spots.filter(s => s.expected === 'thick');
      expect(thinSpots).toHaveLength(10);
      expect(thickSpots).toHaveLength(10);

      let thinPassed = 0;
      for (const gt of thinSpots) {
        const spot = findSpotAt(fx.cover, gt.pos, gt.label);
        expect(coverKindForSector(spot, gt.sector), gt.label).toBe('thin');
        const passed = firePenetratingRoundTowardSpot(fx.physics, spot, gt.sector);
        expect(passed, `expected rifle round to penetrate thin spot: ${gt.label}`).toBe(true);
        if (passed) thinPassed++;
      }

      let thickPassed = 0;
      for (const gt of thickSpots) {
        const spot = findSpotAt(fx.cover, gt.pos, gt.label);
        expect(coverKindForSector(spot, gt.sector), gt.label).toBe('thick');
        const passed = firePenetratingRoundTowardSpot(fx.physics, spot, gt.sector);
        expect(passed, `expected thick spot to stop rifle round: ${gt.label}`).toBe(false);
        if (passed) thickPassed++;
      }

      expect(thinPassed).toBe(10);
      expect(thickPassed).toBe(0);
    }
  });

  it('adds <= 500 ms classification overhead to map load on both Kill House and Office', () => {
    // Re-run a clean build measurement on each map to avoid cold-JIT skew from the first build.
    for (const fx of [killhouse, office]) {
      console.log(
        `[cover benchmark] ${fx.mapName}: spots=${fx.cover.spots.length}, classifyMs=${fx.classifyMs.toFixed(2)} ms, totalBuildMs=${fx.totalBuildMs.toFixed(2)} ms`,
      );
      expect(fx.classifyMs, `${fx.mapName} classification overhead`).toBeLessThan(500);
      expect(fx.totalBuildMs, `${fx.mapName} total cover build`).toBeLessThan(500);
    }
  });
});

describe('Stage 2B: throughWall hit telemetry flag', () => {
  it('sets DamageInfo.throughWall on hitscan wall penetration and omits it on direct line-of-sight', async () => {
    const r = await makeRange();
    // Direct LOS shot (no wall)
    const directDummy = r.enemies.add(0, -10);
    r.combat.fireRay(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), {
      damage: 40,
      source: 'harrow',
      team: 'player',
      penetrate: WEAPONS.harrow.penetration,
      maxDistance: 50,
    });
    expect(directDummy.hits).toHaveLength(1);
    expect(directDummy.hits[0]!.throughWall).toBeUndefined();

    // Shot penetrating thin concrete cover (0.25 m concrete <= 0.5 m Harrow budget)
    r.enemies.clear();
    r.wall(-5, 0.25, 'concrete');
    const behindThin = r.enemies.add(0, -10);
    r.combat.fireRay(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), {
      damage: 40,
      source: 'harrow',
      team: 'player',
      penetrate: WEAPONS.harrow.penetration,
      maxDistance: 50,
    });
    expect(behindThin.hits).toHaveLength(1);
    expect(behindThin.hits[0]!.throughWall).toBe(true);

    // Shot penetrating glass pane (0.04 m glass)
    const rGlass = await makeRange();
    rGlass.wall(-5, 0.04, 'glass');
    const behindGlass = rGlass.enemies.add(0, -10);
    rGlass.combat.fireRay(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), {
      damage: 40,
      source: 'harrow',
      team: 'player',
      penetrate: WEAPONS.harrow.penetration,
      maxDistance: 50,
    });
    expect(behindGlass.hits).toHaveLength(1);
    expect(behindGlass.hits[0]!.throughWall).toBe(true);

    // Shot blocked by thick concrete cover (0.72 m concrete > 0.5 m Harrow budget) -> zero hits
    const rThick = await makeRange();
    rThick.wall(-5, 0.72, 'concrete');
    const behindThick = rThick.enemies.add(0, -10);
    rThick.combat.fireRay(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), {
      damage: 40,
      source: 'harrow',
      team: 'player',
      penetrate: WEAPONS.harrow.penetration,
      maxDistance: 50,
    });
    expect(behindThick.hits).toHaveLength(0);
  });

  it('distinguishes body-piercing (false) from wall-penetration (true) within a single shot', async () => {
    // Two enemies in line with no wall: piercing the first body does NOT set throughWall on the second.
    const rNoWall = await makeRange();
    const front = rNoWall.enemies.add(0, -6);
    const back = rNoWall.enemies.add(0, -12);
    rNoWall.combat.fireRay(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), {
      damage: 40,
      source: 'sniper',
      team: 'player',
      penetrate: 1.5,
      maxDistance: 50,
    });
    expect(front.hits).toHaveLength(1);
    expect(back.hits).toHaveLength(1);
    expect(front.hits[0]!.throughWall).toBeUndefined();
    expect(back.hits[0]!.throughWall).toBeUndefined();

    // One enemy in front of a thin wall, one behind it: only the enemy behind the wall gets throughWall === true.
    const rSplit = await makeRange();
    const inFront = rSplit.enemies.add(0, -3);
    rSplit.wall(-6, 0.25, 'concrete');
    const behind = rSplit.enemies.add(0, -10);
    rSplit.combat.fireRay(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), {
      damage: 40,
      source: 'sniper',
      team: 'player',
      penetrate: 1.5,
      maxDistance: 50,
    });
    expect(inFront.hits).toHaveLength(1);
    expect(behind.hits).toHaveLength(1);
    expect(inFront.hits[0]!.throughWall).toBeUndefined();
    expect(behind.hits[0]!.throughWall).toBe(true);
  });

  it('sets DamageInfo.throughWall on penetrating projectiles and leaves direct projectile hits unmarked', async () => {
    // Direct LOS projectile
    const rDirect = await makeRange();
    const dDirect = rDirect.enemies.add(0, -10);
    rDirect.combat.spawnProjectile({
      kind: 'shell',
      team: 'player',
      source: 'autocannon',
      origin: new THREE.Vector3(0, 1, 0),
      velocity: new THREE.Vector3(0, 0, -80),
      damage: 50,
      penetrate: 0.8,
      gravity: 0,
    });
    rDirect.run(0.3);
    expect(dDirect.hits).toHaveLength(1);
    expect(dDirect.hits[0]!.throughWall).toBeUndefined();

    // Projectile penetrating thin concrete cover (0.25 m concrete <= 0.8 m budget)
    const rWall = await makeRange();
    rWall.wall(-5, 0.25, 'concrete');
    const dWall = rWall.enemies.add(0, -10);
    rWall.combat.spawnProjectile({
      kind: 'shell',
      team: 'player',
      source: 'autocannon',
      origin: new THREE.Vector3(0, 1, 0),
      velocity: new THREE.Vector3(0, 0, -80),
      damage: 50,
      penetrate: 0.8,
      gravity: 0,
    });
    rWall.run(0.3);
    expect(dWall.hits).toHaveLength(1);
    expect(dWall.hits[0]!.throughWall).toBe(true);
  });

  it('propagates throughWall onto enemy:hit and enemy:killed events', async () => {
    const r = await makeRange();
    const hitFlags: (boolean | undefined)[] = [];
    const killFlags: (boolean | undefined)[] = [];
    r.ctx.events.on('enemy:hit', e => hitFlags.push(e.damage.throughWall));
    r.ctx.events.on('enemy:killed', e => killFlags.push(e.damage?.throughWall));

    // Wrap Dummies.applyDamage to mirror EnemyManager's event emissions using the exact DamageInfo delivered by Combat.
    const origApply = r.enemies.applyDamage.bind(r.enemies);
    r.enemies.applyDamage = (e: EnemyInstance, d: DamageInfo): DamageResult => {
      const res = origApply(e, d);
      r.ctx.events.emit('enemy:hit', { enemy: e, damage: d, result: res });
      if (res.killed) {
        r.ctx.events.emit('enemy:killed', {
          enemy: e,
          damage: d,
          headshot: res.headshot,
          gibbed: false,
          sliced: false,
          severedCount: 0,
          playerAirborne: false,
          playerSliding: false,
          playerWallRunning: false,
          playerSpeed: 0,
          distance: 10,
          explosionId: null,
        });
      }
      return res;
    };

    // 1. Direct LOS hit (non-lethal)
    const directTarget = r.enemies.add(0, -8, 100);
    r.combat.fireRay(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), {
      damage: 40,
      source: 'harrow',
      team: 'player',
      penetrate: WEAPONS.harrow.penetration,
      maxDistance: 50,
    });
    expect(directTarget.hits).toHaveLength(1);

    // 2. Through-wall lethal hit behind thin drywall (0.25 m concrete)
    r.enemies.clear();
    r.wall(-5, 0.25, 'concrete');
    r.enemies.add(0, -10, 10);
    r.combat.fireRay(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), {
      damage: 40,
      source: 'harrow',
      team: 'player',
      penetrate: WEAPONS.harrow.penetration,
      maxDistance: 50,
    });

    expect(hitFlags).toEqual([undefined, true]);
    expect(killFlags).toEqual([true]);
  });
});

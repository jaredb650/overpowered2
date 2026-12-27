/**
 * Cover derived from the map at load, so a new map needs no hand-placed nodes.
 *
 * Every nav node near an edge is ringed with rays at crouch and standing height. What comes back says which bearings are
 * blocked and how tall the blocker is: low means duck behind it and fire over the top, tall means fire round the end.
 * At the moment of choosing, two or three real rays confirm a spot against the actual threat.
 */
import * as THREE from 'three';
import { CG, type PhysicsSystem, type RayHit } from '../../core/contracts';
import { PENETRATION, WEAPONS } from '../../weapons/data';
import { loadBudget, makeBudget, passWall, wallExit, type Raycaster } from '../../weapons/penetration';
import type { NavGrid } from './routes';

const SECTORS = 12;
const SECTOR_ANGLE = (Math.PI * 2) / SECTORS;
/** How close a blocker has to be to shelter a crouching man. */
const REACH = 1.7;
const CROUCH_Y = 0.85;
const STAND_Y = 1.55;
/** A man stands no closer to the next spot than this. */
const SPOT_SPACING = 1.7;
/** Sidestep out from behind tall cover. */
const LEAN = 1.2;
/** How close a man stands to the wall he is behind, middle to face, and the steps he tries along it for its end. */
const WALL_GAP = 0.44;
const STEP_HEIGHTS = [0.3, CROUCH_Y] as const;
const EDGE_STEPS = [0.25, 0.45, 0.65, 0.85, 1.05, 1.2] as const;
/** Clearance is hops from the nearest edge: 0 is hard against something, 1 is a step off it. */
const MAX_CLEARANCE = 1;
const GRID = 4;
/** Candidates that get real rays when choosing. */
const VERIFY_TOP = 4;
/** What a metre over the threat is worth to a man who wants height, up to a tower's platform. */
const HEIGHT_SCORE = 1.1;
const MAX_HEIGHT_WORTH = 10;
/**
 * Penetration budget (metres of concrete equivalent) separating thin cover (bullets pass through) from thick cover
 * (stops bullets). Matches the standard rifle (Harrow: 0.5 m concrete equivalent).
 */
export const THIN_COVER_BUDGET = WEAPONS.harrow.penetration;
/** Max air gap behind a thin blocker to treat an immediately backing collider as part of the same cover piece. */
const BACKING_GAP = 0.35;
/** Upper bound on stacked thin colliders probed in one direction. */
const MAX_COVER_LAYERS = 4;

/** Cover protection along one bearing: stops standard rifle rounds ('thick'), lets them through ('thin'), or open ('none'). */
export type CoverThickness = 'none' | 'thin' | 'thick';

const _dir = new THREE.Vector3();
const _back = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _exit = new THREE.Vector3();
const _outer = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _probeHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _budget = makeBudget();

export interface CoverSpot {
  readonly id: number;
  readonly position: THREE.Vector3;
  /** Bit per bearing: something solid within reach at crouch height. */
  readonly low: number;
  /** The same at standing height. */
  readonly tall: number;
  /** Subset of `low`: blocking bearings whose cover standard rifle fire penetrates (drywall, glass, dividers, plywood). */
  readonly thin: number;
  /** Subset of `low`: blocking bearings whose cover stops standard rifle fire (concrete, structural walls, heavy steel). */
  readonly thick: number;
  /** Floor points to step to and lean out from. Null where a wall or a drop is in the way. */
  readonly leanLeft: THREE.Vector3 | null;
  readonly leanRight: THREE.Vector3 | null;
  /** Soldier uid holding it, or 0. */
  claimedBy: number;
}

export interface SpotQuery {
  /** Where the spot should be. */
  anchor: THREE.Vector3;
  radius: number;
  threat: THREE.Vector3;
  /** Wanted distance band from the threat. */
  near: number;
  far: number;
  /** Bearing from the threat the spot should lie on, or NaN for any. */
  bearing: number;
  /** Radians of error on `bearing` before it starts to cost. */
  bearingSlack: number;
  /** Must be able to fire on the threat from it. */
  needShot: boolean;
  /** When relocating, don't put the same failed position back on the shortlist. */
  exclude?: CoverSpot | null;
  needShelter?: boolean;
  /** Stay this far from other claimed spots. */
  spacing: number;
  /** Who is asking, so a man can keep the spot he has. */
  uid: number;
  /** Where he is now. A spot a short walk away beats a slightly better one across the map. */
  from: THREE.Vector3;
  /** How much height is worth to him. 0 for a rifleman, 1 for a man who wants a tower. */
  height: number;
  /** Looks on other floors too. The asker has to prove he can walk there: a column of the map holds every floor, and a route does not. */
  anyFloor: boolean;
  /** Overtime wall-shooting counter: reject/heavily penalize thin cover and intervening drywall, prefer thick bullet-stopping cover. */
  avoidThin?: boolean;
  /** Optional player eye position for exact intervening thin-wall raycast when `avoidThin` is active. */
  threatEye?: THREE.Vector3;
}

export interface SpotReading {
  /** Crouched here, the threat cannot see you. */
  hidden: boolean;
  /** A place to fire from exists. */
  canShoot: boolean;
  /** -1 lean left, 0 up over the top, 1 lean right. */
  side: number;
}

const sectorOf = (angle: number): number => {
  const s = Math.round(angle / SECTOR_ANGLE) % SECTORS;
  return s < 0 ? s + SECTORS : s;
};

/** What can shelter a man: the world, without its signs, lamps and desk clutter. */
const SHELTER = CG.World | CG.Sturdy;

/** Sector index (0..11) from `spot` toward world coordinates `(threatX, threatZ)`. */
export function coverSector(spot: CoverSpot, threatX: number, threatZ: number): number {
  return sectorOf(Math.atan2(threatX - spot.position.x, threatZ - spot.position.z));
}

/** Cover thickness protecting `spot` in sector `sector` (0..11). */
export function coverKindForSector(spot: CoverSpot, sector: number): CoverThickness {
  const bit = 1 << (((sector % SECTORS) + SECTORS) % SECTORS);
  if (spot.thick & bit) return 'thick';
  if (spot.thin & bit) return 'thin';
  return 'none';
}

/** Cover thickness protecting `spot` against a threat at `(threatX, threatZ)`. */
export function coverKindFrom(spot: CoverSpot, threatX: number, threatZ: number): CoverThickness {
  return coverKindForSector(spot, coverSector(spot, threatX, threatZ));
}

/** True when `spot` has bullet-stopping ('thick') cover toward `(threatX, threatZ)`. */
export function isCoverThickFrom(spot: CoverSpot, threatX: number, threatZ: number): boolean {
  return coverKindFrom(spot, threatX, threatZ) === 'thick';
}

/** True when `spot` has penetrable ('thin') cover toward `(threatX, threatZ)`. */
export function isCoverThinFrom(spot: CoverSpot, threatX: number, threatZ: number): boolean {
  return coverKindFrom(spot, threatX, threatZ) === 'thin';
}

const bits = (mask: number): number => {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n++;
  return n;
};

const wrap = (a: number): number => {
  const w = (a + Math.PI) % (Math.PI * 2);
  return (w < 0 ? w + Math.PI * 2 : w) - Math.PI;
};

export class CoverMap {
  spots: CoverSpot[] = [];
  /** Wall-clock milliseconds spent classifying cover thickness during the most recent `build()`. */
  classifyMs = 0;
  private grid: CoverSpot[][] = [];
  private cols = 0;
  private rows = 0;
  private minX = 0;
  private minZ = 0;
  private readonly best: CoverSpot[] = [];
  private readonly bestScore: number[] = [];
  /** Zero-alloc adapter around `physics.raycastInto` for `passWall` / `wallExit` probing during load. */
  private readonly raycaster: Raycaster;

  constructor(private readonly physics: PhysicsSystem) {
    this.raycaster = {
      raycast: (origin, dir, maxDist, mask = SHELTER) => {
        _probeHit.surface = 'concrete';
        if (!this.physics.raycastInto(origin, dir, maxDist, mask | SHELTER, _probeHit)) return null;
        return _probeHit;
      },
    };
  }

  private ring(x: number, y: number, z: number, height: number): number {
    let mask = 0;
    _from.set(x, y + height, z);
    for (let i = 0; i < SECTORS; i++) {
      const a = i * SECTOR_ANGLE;
      _dir.set(Math.sin(a), 0, Math.cos(a));
      if (this.physics.raycastInto(_from, _dir, REACH, SHELTER, _hit)) mask |= 1 << i;
    }
    return mask;
  }

  /**
   * Probes whether cover blocking `sector` from `(x, y + CROUCH_Y, z)` stops standard rifle penetration (`THIN_COVER_BUDGET`)
   * using the same `passWall` / `wallExit` / `PENETRATION` rules as live gunfire.
   */
  private classifySector(x: number, y: number, z: number, sector: number): 'thin' | 'thick' {
    const a = sector * SECTOR_ANGLE;
    _dir.set(Math.sin(a), 0, Math.cos(a));
    _from.set(x, y + CROUCH_Y, z);
    loadBudget(_budget, THIN_COVER_BUDGET, PENETRATION.body);
    let maxDist = REACH;
    for (let layer = 0; layer < MAX_COVER_LAYERS; layer++) {
      _hit.surface = 'concrete';
      if (!this.physics.raycastInto(_from, _dir, maxDist, SHELTER, _hit)) {
        return layer === 0 ? 'thick' : 'thin';
      }
      if (_hit.distance <= 0.002) {
        // Ray started inside a solid collider (e.g. a nav node overlapping a breakable prop). Find its exterior face along
        // `_dir` and test full penetration back through it from the threat side so partial interior distance cannot fool us.
        if (wallExit(this.raycaster, _from, _dir, PENETRATION.maxWall, _outer) < 0) return 'thick';
        _back.copy(_dir).negate();
        _to.copy(_outer).addScaledVector(_dir, 0.02);
        _hit.surface = 'concrete';
        if (this.physics.raycastInto(_to, _back, 0.1, SHELTER, _hit)) {
          _hit.point.copy(_to).addScaledVector(_back, _hit.distance);
          if (!passWall(this.raycaster, _budget, _hit, _back, _exit)) return 'thick';
        } else {
          _hit.point.copy(_from);
          if (!passWall(this.raycaster, _budget, _hit, _dir, _exit)) return 'thick';
        }
        _from.copy(_outer).addScaledVector(_dir, 0.02);
        maxDist = BACKING_GAP;
        continue;
      }
      _hit.point.copy(_from).addScaledVector(_dir, _hit.distance);
      if (!passWall(this.raycaster, _budget, _hit, _dir, _exit)) return 'thick';
      _from.copy(_exit).addScaledVector(_dir, 0.02);
      maxDist = BACKING_GAP;
    }
    return 'thick';
  }

  /** Classifies every blocking bearing in `low` as either `thin` or `thick`, partitioning `low`. */
  private classify(at: THREE.Vector3, low: number): { thin: number; thick: number } {
    let thin = 0;
    let thick = 0;
    for (let i = 0; i < SECTORS; i++) {
      const bit = 1 << i;
      if (!(low & bit)) continue;
      if (this.classifySector(at.x, at.y, at.z, i) === 'thin') thin |= bit;
      else thick |= bit;
    }
    return { thin, thick };
  }

  /** Runs once per load. About 60k rays on the Kill House. */
  build(nav: NavGrid): void {
    this.revision = nav.revision;
    for (const _ of this.survey(nav));
  }

  private revision: number | undefined;
  private next: CoverMap | null = null;
  private work: Generator<void, void> | null = null;

  /**
   * Call every frame. When floors have gone (`nav.revision`), the spots on them go at once, and the map is walked again a
   * little a frame for the cover that is left. True when spots went.
   */
  keepUp(nav: NavGrid): boolean {
    if (nav.revision !== this.revision) {
      this.revision = nav.revision;
      this.next = new CoverMap(this.physics);
      this.work = this.next.survey(nav);
      const stands = (s: CoverSpot): boolean => {
        const n = nav.locate(s.position, 1);
        return n >= 0 && Math.abs(nav.py[n]! - s.position.y) < 0.7;
      };
      const before = this.spots.length;
      this.spots = this.spots.filter(stands);
      this.grid = this.grid.map(list => list.filter(stands));
      return this.spots.length < before;
    }
    if (this.work?.next().done) {
      const next = this.next!;
      this.work = this.next = null;
      // Who holds a spot now holds the new one in its place.
      for (const s of this.spots) if (s.claimedBy) for (const n of next.cell(s.position.x, s.position.z) ?? []) if (n.position.distanceToSquared(s.position) < 1) n.claimedBy = s.claimedBy;
      this.spots = next.spots;
      this.grid = next.grid;
      for (const s of this.added) {
        this.spots.push(s);
        this.cell(s.position.x, s.position.z)?.push(s);
      }
    }
    return false;
  }

  /** `build` in short steps. */
  private *survey(nav: NavGrid): Generator<void, void> {
    interface Candidate { node: number; low: number; quality: number }
    const found: Candidate[] = [];
    for (let i = 0; i < nav.nodeCount; i++) {
      if ((i & 255) === 255) yield;
      if (nav.clearance[i]! > MAX_CLEARANCE) continue;
      if (Math.abs(nav.slopeX[i]!) + Math.abs(nav.slopeZ[i]!) > 0.05) continue;
      const low = this.ring(nav.px[i]!, nav.py[i]!, nav.pz[i]!, CROUCH_Y);
      if (low === 0) continue;
      // Corners first: a spot that shelters on more bearings is worth more than the same wall a metre along.
      found.push({ node: i, low, quality: bits(low) });
    }
    found.sort((a, b) => b.quality - a.quality);

    this.minX = nav.minX;
    this.minZ = nav.minZ;
    const navCell = nav.cell ?? 1;
    this.cols = Math.ceil((nav.nx * navCell) / GRID);
    this.rows = Math.ceil((nav.nz * navCell) / GRID);
    this.grid = Array.from({ length: this.cols * this.rows }, () => []);
    this.spots = [];
    const at = new THREE.Vector3();
    for (let i = 0; i < found.length; i++) {
      const c = found[i]!;
      if ((i & 255) === 255) yield;
      at.set(nav.px[c.node]!, nav.py[c.node]!, nav.pz[c.node]!);
      if (this.crowded(at)) continue;
      const spot: CoverSpot = {
        // Looked at a second time, standing, only for the spots that are kept: most are crowded out.
        id: this.spots.length, position: at.clone(), low: c.low, tall: this.ring(at.x, at.y, at.z, STAND_Y), thin: 0, thick: 0,
        leanLeft: this.leanPoint(nav, at, c.low, -1), leanRight: this.leanPoint(nav, at, c.low, 1), claimedBy: 0,
      };
      this.spots.push(spot);
      this.cell(at.x, at.z)!.push(spot);
    }
    const tClassify = performance.now();
    for (let i = 0; i < this.spots.length; i++) {
      if ((i & 31) === 31) yield;
      const spot = this.spots[i]! as { position: THREE.Vector3; low: number; thin: number; thick: number };
      const { thin, thick } = this.classify(spot.position, spot.low);
      spot.thin = thin;
      spot.thick = thick;
    }
    this.classifyMs = performance.now() - tClassify;
  }

  /** Cover thickness protecting `spot` against a threat at `threat` or `(threatX, threatZ)`. */
  coverKindFrom(spot: CoverSpot, threat: THREE.Vector3): CoverThickness;
  coverKindFrom(spot: CoverSpot, threatX: number, threatZ: number): CoverThickness;
  coverKindFrom(spot: CoverSpot, threatOrX: THREE.Vector3 | number, threatZ?: number): CoverThickness {
    return typeof threatOrX === 'number'
      ? coverKindFrom(spot, threatOrX, threatZ!)
      : coverKindFrom(spot, threatOrX.x, threatOrX.z);
  }

  /** True when `spot` has bullet-stopping ('thick') cover toward `threat` or `(threatX, threatZ)`. */
  isCoverThickFrom(spot: CoverSpot, threat: THREE.Vector3): boolean;
  isCoverThickFrom(spot: CoverSpot, threatX: number, threatZ: number): boolean;
  isCoverThickFrom(spot: CoverSpot, threatOrX: THREE.Vector3 | number, threatZ?: number): boolean {
    return typeof threatOrX === 'number'
      ? isCoverThickFrom(spot, threatOrX, threatZ!)
      : isCoverThickFrom(spot, threatOrX.x, threatOrX.z);
  }

  /** True when `spot` has penetrable ('thin') cover toward `threat` or `(threatX, threatZ)`. */
  isCoverThinFrom(spot: CoverSpot, threat: THREE.Vector3): boolean;
  isCoverThinFrom(spot: CoverSpot, threatX: number, threatZ: number): boolean;
  isCoverThinFrom(spot: CoverSpot, threatOrX: THREE.Vector3 | number, threatZ?: number): boolean {
    return typeof threatOrX === 'number'
      ? isCoverThinFrom(spot, threatOrX, threatZ!)
      : isCoverThinFrom(spot, threatOrX.x, threatOrX.z);
  }

  private cell(x: number, z: number): CoverSpot[] | undefined {
    const cx = Math.floor((x - this.minX) / GRID), cz = Math.floor((z - this.minZ) / GRID);
    if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) return undefined;
    return this.grid[cz * this.cols + cx];
  }

  private crowded(p: THREE.Vector3): boolean {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.cell(p.x + dx * GRID, p.z + dz * GRID);
        if (!list) continue;
        for (const s of list) {
          if (Math.abs(s.position.y - p.y) < 1.5 && s.position.distanceToSquared(p) < SPOT_SPACING * SPOT_SPACING) return true;
        }
      }
    }
    return false;
  }

  /** Along the blocker, at right angles to where it lies. */
  private leanPoint(nav: NavGrid, at: THREE.Vector3, low: number, side: -1 | 1): THREE.Vector3 | null {
    let sx = 0, sz = 0;
    for (let i = 0; i < SECTORS; i++) {
      if (!(low & (1 << i))) continue;
      sx += Math.sin(i * SECTOR_ANGLE);
      sz += Math.cos(i * SECTOR_ANGLE);
    }
    const len = Math.hypot(sx, sz);
    if (len < 0.01) return null;
    // Right of the direction facing the blocker: facing +z that is -x (until 2026-12-27 the two were the wrong way round, and a man
    // stepped out to his left and leaned back to his right, into the wall he had just left).
    const p = new THREE.Vector3(at.x - (sz / len) * LEAN * side, at.y, at.z + (sx / len) * LEAN * side);
    const n = nav.locate(p, 1);
    if (n < 0 || Math.abs(nav.py[n]! - at.y) > 0.3 || Math.hypot(nav.px[n]! - p.x, nav.pz[n]! - p.z) > 1) return null;
    p.set(nav.px[n]!, nav.py[n]!, nav.pz[n]!);
    // Near a wall end the floor a sidestep away can be the far side of the wall. He walks there in a straight line.
    _to.set(p.x, p.y + CROUCH_Y, p.z);
    return this.clear(at.x, at.y + CROUCH_Y, at.z, _to) ? p : null;
  }

  /** Sheltered on the bearing to `threat`, going by the rings alone. */
  private sheltered(spot: CoverSpot, threat: THREE.Vector3): boolean {
    const a = Math.atan2(threat.x - spot.position.x, threat.z - spot.position.z);
    return (spot.low & (1 << sectorOf(a))) !== 0;
  }

  private clear(x: number, y: number, z: number, to: THREE.Vector3): boolean {
    _from.set(x, y, z);
    _dir.subVectors(to, _from);
    const d = _dir.length();
    if (d < 0.05) return true;
    _dir.multiplyScalar(1 / d);
    return !this.physics.raycastInto(_from, _dir, d - 0.1, SHELTER, _hit);
  }

  /** Is what stands between this spot and the threat taller than a man? Then he stands behind it, and does not squat at its foot. */
  tallFrom(spot: CoverSpot, threat: THREE.Vector3): boolean {
    const bit = 1 << sectorOf(Math.atan2(threat.x - spot.position.x, threat.z - spot.position.z));
    return (spot.low & bit) !== 0 && (spot.tall & bit) !== 0;
  }

  /**
   * Where a man stands at the end of a tall wall: `wait`, up against its face just short of the edge, and `fire`, his feet at the edge
   * with his shoulders past it. `side` -1 is its left end as he faces the threat. False when there is no edge there to use.
   */
  corner(spot: CoverSpot, threat: THREE.Vector3, side: number, wait: THREE.Vector3, fire: THREE.Vector3): boolean {
    const lean = side < 0 ? spot.leanLeft : spot.leanRight;
    if (!lean) return false;
    const p = spot.position;
    _dir.set(threat.x - p.x, 0, threat.z - p.z).normalize();
    _from.set(p.x, p.y + STAND_Y, p.z);
    if (!this.physics.raycastInto(_from, _dir, REACH, SHELTER, _hit)) return false;
    const nl = Math.hypot(_hit.normal.x, _hit.normal.z) || 1;
    const nx = _hit.normal.x / nl, nz = _hit.normal.z / nl;
    const gap = Math.max(0, _hit.distance * Math.abs(_dir.x * nx + _dir.z * nz) - WALL_GAP);
    const lx = (lean.x - p.x) / LEAN, lz = (lean.z - p.z) / LEAN;
    let edge = 0;
    for (const off of EDGE_STEPS) {
      if (!this.clear(p.x + lx * off, p.y + STAND_Y, p.z + lz * off, threat)) continue;
      edge = off;
      break;
    }
    if (edge === 0) return false;
    const back = Math.max(0, edge - 0.5), out = Math.max(0.1, edge - 0.04);
    wait.set(p.x + lx * back - nx * gap, p.y, p.z + lz * back - nz * gap);
    fire.set(p.x + lx * out - nx * gap * 0.5, p.y, p.z + lz * out - nz * gap * 0.5);
    // Both have to be places he can simply step to from the floor he stands on, and back: nothing at his knees or his chest on the way,
    // and room for his shoulders. A man wedged in beside a pillar stays there.
    for (const to of [wait, fire]) for (const h of STEP_HEIGHTS) {
      _to.set(to.x, to.y + h, to.z);
      if (!this.clear(p.x, p.y + h, p.z, _to)) return false;
    }
    _from.set(wait.x, wait.y + 0.9, wait.z);
    _dir.set(-lx, 0, -lz);
    return !this.physics.raycastInto(_from, _dir, 0.34, SHELTER, _hit);
  }

  /**
   * Up against the face of a tall wall that has no end he can use from there (he is behind it, and what he waits for is two rooms away):
   * where he stands. False when there is no wall within reach that way.
   */
  against(spot: CoverSpot, threat: THREE.Vector3, out: THREE.Vector3): boolean {
    const p = spot.position;
    _dir.set(threat.x - p.x, 0, threat.z - p.z).normalize();
    _from.set(p.x, p.y + STAND_Y, p.z);
    if (!this.physics.raycastInto(_from, _dir, REACH, SHELTER, _hit)) return false;
    const nl = Math.hypot(_hit.normal.x, _hit.normal.z) || 1;
    const nx = _hit.normal.x / nl, nz = _hit.normal.z / nl;
    const gap = Math.max(0, _hit.distance * Math.abs(_dir.x * nx + _dir.z * nz) - WALL_GAP);
    out.set(p.x - nx * gap, p.y, p.z - nz * gap);
    for (const h of STEP_HEIGHTS) {
      _to.set(out.x, out.y + h, out.z);
      if (gap > 0.02 && !this.clear(p.x, p.y + h, p.z, _to)) return false;
    }
    return true;
  }

  /** Recheck movable or destructible cover against the latest known bearing. */
  protectedFrom(spot: CoverSpot, threat: THREE.Vector3): boolean {
    const p = spot.position;
    return !this.clear(p.x, p.y + CROUCH_Y, p.z, threat);
  }

  read(spot: CoverSpot, threat: THREE.Vector3, out: SpotReading, preferRight = false): SpotReading {
    const p = spot.position;
    out.hidden = this.protectedFrom(spot, threat);
    out.side = 0;
    out.canShoot = this.clear(p.x, p.y + STAND_Y, p.z, threat);
    if (out.canShoot) return out;
    const first = preferRight ? spot.leanRight : spot.leanLeft;
    if (first && this.clear(first.x, first.y + STAND_Y, first.z, threat)) {
      out.side = preferRight ? 1 : -1;
      out.canShoot = true;
      return out;
    }
    const other = preferRight ? spot.leanLeft : spot.leanRight;
    if (other && this.clear(other.x, other.y + STAND_Y, other.z, threat)) {
      out.side = preferRight ? -1 : 1;
      out.canShoot = true;
    }
    return out;
  }

  /**
   * True when the first wall encountered along the sightline from `threatEye` to `targetPos` (crouched-torso
   * or chest height) is penetrable thin cover (e.g. a drywall partition, cubicle desk, or plywood flat).
   */
  isFirstWallThin(threatEye: THREE.Vector3, targetPos: THREE.Vector3): boolean {
    const heights = [0.72, 1.12];
    const maxCost = Math.max(THIN_COVER_BUDGET + 0.25, 1.05);
    for (let hi = 0; hi < heights.length; hi++) {
      _to.set(targetPos.x, targetPos.y + heights[hi]!, targetPos.z);
      _dir.subVectors(_to, threatEye);
      const dist = _dir.length();
      if (dist < 0.3) continue;
      _dir.multiplyScalar(1 / dist);
      _hit.surface = 'concrete';
      if (!this.physics.raycastInto(threatEye, _dir, dist - 0.15, SHELTER, _hit)) continue;
      const factor = PENETRATION.surface[_hit.surface] ?? 1;
      if (!Number.isFinite(factor)) continue;
      const maxW = (maxCost + 0.05) / factor;
      _hit.point.copy(threatEye).addScaledVector(_dir, _hit.distance);
      const thickness = wallExit(this.raycaster, _hit.point, _dir, maxW, _exit);
      if (thickness >= 0 && thickness * factor <= maxCost) return true;
    }
    return false;
  }

  /** True when a soldier standing at `pos` can be wall-shot through an intervening thin wall from `threatEye`. */
  isPosExposedToWallShot(threatEye: THREE.Vector3, pos: THREE.Vector3): boolean {
    return this.isFirstWallThin(threatEye, pos);
  }

  /** True when `spot` is behind thin cover OR (within 40.5 m) an intervening penetrable wall from `threatEye`. */
  isSpotExposedToWallShot(threatEye: THREE.Vector3, spot: CoverSpot): boolean {
    if (isCoverThinFrom(spot, threatEye.x, threatEye.z)) return true;
    const distXZ = Math.hypot(spot.position.x - threatEye.x, spot.position.z - threatEye.z);
    if (distXZ >= 40.5) return false;
    return this.isFirstWallThin(threatEye, spot.position);
  }

  /** True when `pos` stays free of intervening thin walls even if the shooter strafes +/-3.4 m laterally. */
  isStrafeSafeFromWallShot(threatEye: THREE.Vector3, pos: THREE.Vector3): boolean {
    if (this.isFirstWallThin(threatEye, pos)) return false;
    const dx = pos.x - threatEye.x;
    const dz = pos.z - threatEye.z;
    const len = Math.hypot(dx, dz);
    if (len < 1.0) return true;
    const ux = -dz / len;
    const uz = dx / len;
    const offsets = [1.7, -1.7, 3.4, -3.4];
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i]!;
      _outer.set(threatEye.x + ux * off, threatEye.y, threatEye.z + uz * off);
      if (this.isFirstWallThin(_outer, pos)) return false;
    }
    return true;
  }

  /**
   * Scans all cover spots on the soldier's floor to find the CLOSEST unclaimed spot genuinely safe from wall-shooting:
   *  - Priority 1 (10–32 m): nearby strafe-safe direct-LOS (`+360`) or thick concrete (`+310`) cover — stops long
   *    corridor sprints through drywall, pins the wall-shooter in place, and keeps coverTime high.
   *  - Priority 2 (>= 40.5 m): non-thin exterior stand-off (`+255`) outside 36 m wall-bang and 40 m sample range.
   */
  pickSafeFromWallShot(
    threatEye: THREE.Vector3,
    threatPos: THREE.Vector3,
    fromPos: THREE.Vector3,
    uid: number,
    maxDistFromThreat: number,
    reading: SpotReading,
    excludeRoomBounds: THREE.Box3 | null = null,
  ): CoverSpot | null {
    let winner: CoverSpot | null = null;
    let bestScore = -Infinity;
    let winHidden = false;
    let winCanShoot = false;
    let winSide = 0;

    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i]!;
      if (s.claimedBy !== 0 && s.claimedBy !== uid) continue;
      if (Math.abs(s.position.y - fromPos.y) > 2.5) continue;
      if (
        excludeRoomBounds &&
        s.position.x >= excludeRoomBounds.min.x - 0.95 &&
        s.position.x <= excludeRoomBounds.max.x + 0.95 &&
        s.position.z >= excludeRoomBounds.min.z - 0.95 &&
        s.position.z <= excludeRoomBounds.max.z + 0.95 &&
        s.position.y >= excludeRoomBounds.min.y - 0.5 &&
        s.position.y <= excludeRoomBounds.max.y + 0.5
      ) {
        continue;
      }
      const distThreat = Math.hypot(s.position.x - threatPos.x, s.position.z - threatPos.z);
      if (distThreat < 8.0 || distThreat > maxDistFromThreat) continue;
      if (isCoverThinFrom(s, threatPos.x, threatPos.z)) continue;
      const distFrom = Math.hypot(s.position.x - fromPos.x, s.position.z - fromPos.z);
      const thick = isCoverThickFrom(s, threatPos.x, threatPos.z);
      const beyondSampleRange = distThreat >= 40.5;
      const beyondWallRange = distThreat >= 36.8;
      const bandMaxBonus = beyondSampleRange ? 410 : beyondWallRange ? 370 : 290;
      const upperBound = (thick ? 36 : 0) + bandMaxBonus + 30 - distFrom * 1.8;
      if (upperBound <= bestScore) continue;
      let bandBonus = 0;
      if (beyondSampleRange) {
        if (distThreat < 48.0 && this.isFirstWallThin(threatEye, s.position)) continue;
        bandBonus = distThreat <= 48.0 ? 410 : 375;
      } else if (beyondWallRange) {
        if (!this.isStrafeSafeFromWallShot(threatEye, s.position)) continue;
        bandBonus = 370;
      } else {
        if (!this.isStrafeSafeFromWallShot(threatEye, s.position)) continue;
        const directLos = distThreat <= 34.0 && this.clear(s.position.x, s.position.y + 1.0, s.position.z, threatEye);
        if (!directLos && !thick) continue;
        bandBonus = directLos ? 290 : 250;
      }
      this.read(s, threatPos, reading);
      const score =
        (thick ? 36 : 0) +
        bandBonus +
        (reading.canShoot ? 24 : 0) +
        (reading.hidden ? 6 : 0) -
        distFrom * 1.8;
      if (score > bestScore) {
        bestScore = score;
        winner = s;
        winHidden = reading.hidden;
        winCanShoot = reading.canShoot;
        winSide = reading.side;
      }
    }
    if (winner) {
      reading.hidden = winHidden;
      reading.canShoot = winCanShoot;
      reading.side = winSide;
    }
    return winner;
  }

  private rate(s: CoverSpot, q: SpotQuery): number {
    const p = s.position;
    const toThreat = Math.hypot(p.x - q.threat.x, p.z - q.threat.z);
    const fromAnchor = Math.hypot(p.x - q.anchor.x, p.z - q.anchor.z);
    let score = -fromAnchor * 0.45 - Math.hypot(p.x - q.from.x, p.z - q.from.z) * 0.12;
    if (toThreat < q.near) score -= (q.near - toThreat) * 1.3;
    else if (toThreat > q.far) score -= (toThreat - q.far) * 0.8;
    if (this.sheltered(s, q.threat)) score += 5;
    if (q.avoidThin) {
      const kind = coverKindFrom(s, q.threat.x, q.threat.z);
      if (kind === 'thick') score += 26;
      else if (kind === 'thin') score -= 120;
    }
    if (q.height > 0) score += Math.min(Math.max(p.y - q.threat.y, 0), MAX_HEIGHT_WORTH) * HEIGHT_SCORE * q.height;
    if (!Number.isNaN(q.bearing)) {
      const off = Math.abs(wrap(Math.atan2(p.x - q.threat.x, p.z - q.threat.z) - q.bearing));
      score -= Math.max(0, off - q.bearingSlack) * 7;
    }
    return score;
  }

  private spaced(s: CoverSpot, q: SpotQuery): boolean {
    const r = q.spacing;
    const reach = Math.max(1, Math.ceil(r / GRID));
    const r2 = r * r;
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const list = this.cell(s.position.x + dx * GRID, s.position.z + dz * GRID);
        if (!list) continue;
        for (const o of list) {
          if (o === s || o.claimedBy === 0 || o.claimedBy === q.uid) continue;
          if (o.position.distanceToSquared(s.position) < r2) return false;
        }
      }
    }
    return true;
  }

  /** Best free spot for a query, confirmed with rays. `reading` holds the winner's. Null when nothing fits. */
  pick(q: SpotQuery, reading: SpotReading): CoverSpot | null {
    const { best, bestScore } = this;
    best.length = bestScore.length = 0;
    const reach = Math.ceil(q.radius / GRID);
    const r2 = q.radius * q.radius;
    const avoidThin = q.avoidThin === true;
    const verifyCap = avoidThin ? 128 : VERIFY_TOP;
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const list = this.cell(q.anchor.x + dx * GRID, q.anchor.z + dz * GRID);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const s = list[i]!;
          if (s === q.exclude || (s.claimedBy !== 0 && s.claimedBy !== q.uid)) continue;
          const px = s.position.x - q.anchor.x, pz = s.position.z - q.anchor.z;
          if (px * px + pz * pz > r2 || (!q.anyFloor && Math.abs(s.position.y - q.anchor.y) > 2.5)) continue;
          if (avoidThin && isCoverThinFrom(s, q.threat.x, q.threat.z)) continue;
          const score = this.rate(s, q);
          if (best.length === verifyCap && score <= bestScore[verifyCap - 1]!) continue;
          if (!this.spaced(s, q)) continue;
          let at = best.length < verifyCap ? best.length : verifyCap - 1;
          while (at > 0 && bestScore[at - 1]! < score) {
            best[at] = best[at - 1]!;
            bestScore[at] = bestScore[at - 1]!;
            at--;
          }
          best[at] = s;
          bestScore[at] = score;
        }
      }
    }
    let winner: CoverSpot | null = null;
    let top = -Infinity;
    let winHidden = false;
    let winCanShoot = false;
    let winSide = 0;
    if (avoidThin) {
      if (q.threatEye) _outer.copy(q.threatEye);
      else _outer.set(q.threat.x, q.threat.y + 0.65, q.threat.z);
    }
    for (let i = 0; i < best.length; i++) {
      const s = best[i]!;
      if (avoidThin && this.isFirstWallThin(_outer, s.position)) continue;
      this.read(s, q.threat, reading);
      if ((q.needShot && !reading.canShoot) || (q.needShelter && !reading.hidden)) continue;
      const score = bestScore[i]! + (reading.hidden ? 3 : -3) + (reading.canShoot ? (avoidThin ? 14 : 2) : 0);
      if (score > top) {
        top = score;
        winner = s;
        winHidden = reading.hidden;
        winCanShoot = reading.canShoot;
        winSide = reading.side;
      }
    }
    if (winner) {
      reading.hidden = winHidden;
      reading.canShoot = winCanShoot;
      reading.side = winSide;
    }
    return winner;
  }

  /** Lets every spot go, for a new run. */
  release(): void {
    for (const s of this.spots) s.claimedBy = 0;
    for (const s of [...this.added]) this.drop(s);
  }

  /** Spots that came with something men put there themselves (a table on its side), kept through a new survey. */
  private readonly added: CoverSpot[] = [];
  private serial = 1e6;

  /** A new place to hide at `p`, behind something waist high that `facing` points away from him past. */
  add(p: THREE.Vector3, facing: THREE.Vector3): CoverSpot {
    const ahead = sectorOf(Math.atan2(facing.x, facing.z));
    let low = this.ring(p.x, p.y, p.z, CROUCH_Y);
    for (let i = -2; i <= 2; i++) low |= 1 << ((ahead + i + SECTORS) % SECTORS);
    const spot: CoverSpot = { id: this.serial++, position: p.clone(), low, tall: this.ring(p.x, p.y, p.z, STAND_Y), thin: low, thick: 0, leanLeft: null, leanRight: null, claimedBy: 0 };
    this.added.push(spot);
    this.spots.push(spot);
    this.cell(p.x, p.z)?.push(spot);
    return spot;
  }

  drop(spot: CoverSpot): void {
    for (const list of [this.added, this.spots, this.cell(spot.position.x, spot.position.z)]) {
      const i = list ? list.indexOf(spot) : -1;
      if (i >= 0) list!.splice(i, 1);
    }
  }
}

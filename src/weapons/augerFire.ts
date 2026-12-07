/**
 * The AUGER's rules as the game runs them (the numbers and pure rules are weapons/auger.ts):
 *
 * - `Spall`: the fragment cones. While a round with `spall` is traced (`Combat.playerRay`), every place it comes out of
 *   something only notes a cone; `Combat.fireRay` then flushes them, one slot down the ray stack, so the main round's result
 *   is not overwritten. Every screen runs it: a watcher's copy of a friend's round draws the same cones from the same seed.
 * - `augerWave`: the crack beside its path. The shooter alone, or the host (for a guest's round, the host's watcher).
 * - `augerPush`: the shove on the shooter.
 *
 * Nothing here allocates once built: the cone list, the fragment spec, its struck list, the vectors and the seeded random.
 */
import * as THREE from 'three';
import type { Ctx, PlayerSystem } from '../core/contracts';
import type { EnemyInstance, ShotSpec, StruckList } from '../core/gameplay';
import { SeededRandom, randomInSpread } from '../core/math';
import { AUGER, augerShove, spallAllowed, waveDazes, type SpallCone, type SpallSpec } from './auger';
import { PENETRATION } from './data';
import { inMove, type Mover as HandlingMover } from './handling';

/** What a watcher's copies of friends' AUGER rounds drew and threw (weapons/watch.ts reads it; tests and probes too). */
export const AUGER_WATCHED = { spall: 0 };

/** Most cones a round notes, whatever its spec says (the spec's own `cones` is the rule; this is the list's size). */
const MAX_CONES = 4;
/** Hot steel: the sparks out of every exit. */
const SPARK = 0xffe2b0;

type ConeKind = 'body' | 'wall';

interface Noted {
  readonly point: THREE.Vector3;
  readonly dir: THREE.Vector3;
  kind: ConeKind;
  /** The body it came out of: no fragment of its cone strikes him. */
  from: EnemyInstance | null;
}

/** What `Spall` needs of Combat: its ray, and whether this screen is drawing a friend's round. */
export interface SpallHost {
  fireRay(origin: THREE.Vector3, dir: THREE.Vector3, spec: ShotSpec): unknown;
  readonly watching: number;
}

export class Spall {
  private readonly noted: Noted[] = Array.from({ length: MAX_CONES }, () => ({
    point: new THREE.Vector3(), dir: new THREE.Vector3(), kind: 'body' as ConeKind, from: null,
  }));
  private count = 0;
  /** Fragment rays traced this frame, all rounds and all players together, against `perFrame`. */
  private used = 0;
  private frame = -1;
  /** Rays traced and cones thrown by the last flush, for tests and probes. */
  lastRays = 0;
  lastCones = 0;
  private readonly rng = new SeededRandom();
  private readonly dir = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly falloff = { from: 0, to: 5, floor: 0.5 };
  private readonly struck: StruckList = { count: 0, walls: 0, points: [new THREE.Vector3()], enemies: [null] };
  private readonly spec: ShotSpec = {
    damage: 0, source: '', team: 'player', type: 'pellet', tracer: 'augerSpall', maxDistance: 5, penetrate: 0, pierce: 0,
    ricochet: 0, headHops: 0, severMult: 1, force: 20, headshotMult: 1.5, skipCorpses: true, gib: false, killStop: 0,
    impactScale: 0.45, cleave: 0, armorPiercing: false,
  };

  constructor(private readonly ctx: Ctx, private readonly host: SpallHost) {
    this.spec.struck = this.struck;
    this.spec.falloff = this.falloff;
    this.spec.tracerFrom = this.origin;
  }

  /** A new round: no cones yet. */
  begin(): void {
    this.count = 0;
  }

  /** Notes a cone out of `point` along `dir`: out of a body (`from`) or off the far face of a wall. Past `cones`, nothing. */
  note(spall: SpallSpec, kind: ConeKind, point: THREE.Vector3, dir: THREE.Vector3, from: EnemyInstance | null): void {
    if ((kind === 'body' ? spall.body : spall.wall).count <= 0) return;
    if (this.count >= Math.min(spall.cones, MAX_CONES)) return;
    const n = this.noted[this.count++]!;
    n.kind = kind;
    n.from = from;
    n.dir.copy(dir);
    n.point.copy(point).addScaledVector(dir, kind === 'body' ? PENETRATION.bodyDepth : AUGER.wallOut);
  }

  /** How many cones are noted and not yet thrown. */
  get pending(): number {
    return this.count;
  }

  /**
   * Throws the noted cones of the round `round` (its `spall`, `source`, `team` and `spallSeed`): each exit drawn, and its
   * fragments traced through `fireRay`, directions drawn in order from the round's seed (or `Math.random` when it has none),
   * until the frame's cap is spent; past it the exit is still drawn.
   */
  flush(round: ShotSpec): void {
    const spall = round.spall;
    const n = this.count;
    this.count = 0;
    this.lastRays = 0;
    this.lastCones = n;
    if (!spall || n === 0) return;
    const c = this.ctx;
    const frame = c.time.frame;
    if (frame !== this.frame) {
      this.frame = frame;
      this.used = 0;
    }
    const random = round.spallSeed ? this.rng.seed(round.spallSeed) : Math.random;
    const s = this.spec;
    s.source = round.source;
    s.team = round.team;
    s.force = spall.force;
    s.headshotMult = spall.headshotMult;
    this.falloff.floor = spall.edge;
    const watching = this.host.watching > 0;
    for (let k = 0; k < n; k++) {
      const cone = this.noted[k]!;
      const spec: SpallCone = cone.kind === 'body' ? spall.body : spall.wall;
      this.draw(cone);
      if (watching) AUGER_WATCHED.spall++;
      const allowed = spallAllowed(this.used, spec.count, spall.perFrame);
      this.used += allowed;
      s.damage = spec.damage;
      s.maxDistance = spec.range;
      s.throughWall = cone.kind === 'wall';
      this.falloff.to = spec.range;
      this.origin.copy(cone.point);
      for (let i = 0; i < spec.count; i++) {
        // Every direction is drawn, traced or not, so a screen past its cap stays in step with the seed.
        randomInSpread(cone.dir, spec.cone, undefined, this.dir, random);
        if (i >= allowed) continue;
        // The body it came out of is never struck by its own cone; the list holds only him (a wall cone: nobody).
        // A wall cone has nobody to pass over, so it takes the cheaper single-hit ray.
        this.struck.count = 1;
        this.struck.walls = 0;
        this.struck.enemies[0] = cone.from;
        s.struck = cone.from ? this.struck : undefined;
        this.host.fireRay(cone.point, this.dir, s);
        this.lastRays++;
      }
      cone.from = null;
    }
  }

  /** The exit itself, on every screen: hot metal and blood out of a man's back; sparks off a wall's far face (exitWall did the rest). */
  private draw(cone: Noted): void {
    const fx = this.ctx.fx;
    if (cone.kind === 'body') {
      fx.bloodHit(cone.point, cone.dir, 2.2);
      fx.bloodMist(cone.point, 1.0);
      fx.sparks(cone.point, cone.dir, 6, SPARK);
    } else fx.sparks(cone.point, cone.dir, 14, SPARK);
  }

  reset(): void {
    this.count = 0;
    this.used = 0;
    this.frame = -1;
    for (const n of this.noted) n.from = null;
    this.struck.enemies[0] = null;
  }
}

/**
 * The crack beside the round's path from `from` to `to` (where it stopped): every living man who is not a boss or a machine,
 * within `AUGER.wave.radius` (level) of the path and not struck by it, staggers `AUGER.wave.daze` s. Never knocked flat, no
 * damage. Alone or the host only: a guest's round is waved by the host's watcher (weapons/watch.ts). Returns how many.
 */
export function augerWave(c: Ctx, from: THREE.Vector3, to: THREE.Vector3, found: EnemyInstance[]): number {
  const mid = _mid.addVectors(from, to).multiplyScalar(0.5);
  const n = c.enemies.query(mid, from.distanceTo(to) * 0.5 + AUGER.wave.radius + 1, found);
  let dazed = 0;
  const vx = to.x - from.x, vz = to.z - from.z;
  const l2 = vx * vx + vz * vz;
  for (let j = 0; j < n; j++) {
    const e = found[j]!;
    if (!e.alive || e.isBoss || e.machine) continue;
    // Level distance to the path and how far along it (mattock.ts `pathDistance`, inline: no object a man).
    const p = e.position;
    const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((p.x - from.x) * vx + (p.z - from.z) * vz) / l2)) : 0;
    const d = Math.hypot(p.x - (from.x + vx * t), p.z - (from.z + vz * t));
    if (!waveDazes(d, t)) continue;
    c.enemies.afflict(e, 'daze', AUGER.wave.daze);
    dazed++;
  }
  return dazed;
}
const _mid = new THREE.Vector3();
const _flat = new THREE.Vector3();

type Mover = HandlingMover & Pick<PlayerSystem, 'forward'>;

/**
 * The shove on the shooter (`augerShove`): back along the level aim on the ground, back along the aim in the air, none in a
 * move or while `braced`. Returns the m/s given.
 */
export function augerPush(p: Mover, braced = false): number {
  const speed = augerShove(p.grounded, inMove(p), braced);
  if (speed <= 0) return 0;
  const f = p.forward;
  if (p.grounded) {
    const flat = _flat.set(f.x, 0, f.z);
    if (flat.lengthSq() < 1e-6) return 0;
    flat.normalize();
    p.velocity.x -= flat.x * speed;
    p.velocity.z -= flat.z * speed;
  } else p.velocity.addScaledVector(f, -speed);
  return speed;
}

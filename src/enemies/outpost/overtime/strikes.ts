/**
 * Endless Humans: Overtime — Stage 5A: Strikes on the Player (`OvertimeStrikes`).
 *
 * Implements section 2.5 of `docs/proposals/endless-humans-overtime.md` and the `STRIKES` / `LIAISON_RULES`
 * contracts in `plan.ts`:
 *  1. `shelling` (R12+): Red smoke >= 2.8 s + whistle 2.0 s before -> 4 shells, 55 dmg each, 6 m radius.
 *  2. `strafe`   (R15+): Red 60 m ground line >= 3.0 s + jet heard 2.0 s before -> 18 cannon shells walking the
 *                        line, 35 dmg each, 4 m half-width. Shoot down the incoming jet -> cancels the run!
 *  3. `rocket`   (R16+): 12 m ground ring (6 m radius) >= 2.5 s -> 8 rockets inside the ring (45 dmg each).
 *  4. `bombs`    (R19+): Siren + row of 5 ground rings over 50 m >= 3.5 s -> 5 bombs, 120 dmg at center, 9 m each.
 *
 * Fairness & invariants:
 *  - Strictly gated to Overtime ordinary rounds (`round >= 12`, `round.sky.strikes.length > 0`, NEVER on machine
 *    rounds, boss rounds, round 11, or rounds 1–10).
 *  - Warning duration is NEVER shorter than `STRIKES[kind].warn`.
 *  - Never two marks on the same player within `minMarkGap` (3 s) before round 24.
 *  - Absolute Roof Safety: every ordnance impact resolves from sky downward AND explicitly checks overhead roof/deck
 *    occlusion (`isUnderRoof`) above every player (Office indoors & Kill House catwalk decks = 0 damage, always).
 *  - Air Liaison link: accurate while a live Liaison has LOS; when dead/blind, strikes fall `>= 12 m` wide of
 *    last-seen and every 3rd blind strike is cancelled (`overtime:strikeCancelled`).
 *  - Deterministic from `StrikeOrder.seed` and emits `overtime:strike` / `overtime:strikeCancelled` for Stage 5N.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CG, type Ctx, type ExplosionKind, type PhysicsSystem, type PlayerSystem } from '../../../core/contracts';
import type { ExplosionSpec, MissileTarget, VehicleRadarTarget } from '../../../core/gameplay';
import { clamp, TAU } from '../../../core/math';
import { GroundRing, GroundStrip } from '../../../progression/callins/ground';
import { warthogModel } from '../../../progression/callins/warthog';
import { ModelMaterials } from '../../../progression/modelkit';
import type { EnemyManager } from '../../EnemyManager';
import type { ExtraTarget } from '../../vehicles';
import type { Outpost } from '../index';
import type { Soldier } from '../soldier';
import { approachFrom } from './marks';
import {
  LIAISON_RULES, STRIKES, type ApproachMark, type OvertimeMarks, type OvertimeRound, type Point, type StrikeKind,
  type StrikeOrder,
} from './plan';
import type { SkySlots } from './sky';
import { isGuest } from '../../../core/coop';
import {
  directorHasLock, findSpottingLiaison, markTargetWithLiaison, updateAirLiaisons,
} from './troops/airLiaison';
import { SPECIAL } from '../elite/specialistPlan';

// ---------------------------------------------------------------------------------------------------------------------------
// Constants & Strike Tuning (strictly honoring STRIKES & LIAISON_RULES in plan.ts)
// ---------------------------------------------------------------------------------------------------------------------------

/** Physics raycast mask for sky/roof queries: hits solid roofs, floors, walls, catwalks; passes invisible containment. */
export const ROOF_SKY_MASK = CG.World | CG.Air;
/** Default sky ceiling (m) when map marks aren't available (e.g. Test Range or synthetic unit tests). */
const DEFAULT_CEILING = 33;
/** Enemy strike danger red for ground marks & smoke. */
const STRIKE_MARK_COLOR = 0xff2618;
/** Red smoke plume colour (matching Commander fire mission smoke). */
const SMOKE_COLOR = 0xff2a12;
/** Shelling tuning (4 shells, 55 dmg, 6 m radius). */
const SHELL_GAP = 0.55;
const SHELL_SCATTER = 3.2;
const SHELL_RING_LEAD = 1.2;
const SMOKE_EVERY = 0.14;
/** Strafe tuning (34 cannon shells walking 60 m line, 35 dmg each, 4 m half-width). */
export const STRAFE_SHELL_COUNT = 34;
const STRAFE_SHELL_GAP = 0.045;
export const STRAFE_JET_HP = 160;
const STRAFE_JET_SPEED = 66;
const STRAFE_JET_HIT_RADIUS = 5.5;
const STRAFE_JET_SCORE = 350;
/** Rocket run tuning (8 rockets inside 12 m ring / 6 m radius). */
export const ROCKET_DAMAGE = 45;
const ROCKET_BLAST_RADIUS = 4.4;
const ROCKET_GAP = 0.16;
const ROCKET_HEARD_LEAD = 1.8;
/** Bomb stick tuning (5 bombs over 50 m, 120 dmg at center, 9 m radius each). */
const BOMB_GAP = 0.28;
const BOMB_WHISTLE_LEAD = 1.8;
/** Blind spread jitter added above the 12 m minimum so spread is always >= 12 m (never tighter). */
const BLIND_EXTRA_SPREAD = 5.0;
/** Initial grace delay at start of an ordinary Overtime round before the first strike can fire (s). */
const FIRST_STRIKE_GRACE_MAX = 12;
/** Extra margin above `pos.y` when testing overhead roof clearance. */
const ROOF_PROBE_START_Y = 0.5;
/** Margin below sky ceiling so we never hit a skybox cap collider at the ceiling itself. */
const CEILING_EPS = 0.35;
/** Pooled GroundRing slots (enough for 2 concurrent bomb sticks + shelling/rockets with zero per-strike shader alloc). */
const RING_POOL_MAX = 14;
/** Pooled GroundStrip slots (enough for concurrent strafes). */
const STRIP_POOL_MAX = 3;

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _sky = new THREE.Vector3();
const _heading = new THREE.Vector3();
const _look = new THREE.Vector3();
const _enemyBuf: import('../../../core/gameplay').EnemyInstance[] = [];

// ---------------------------------------------------------------------------------------------------------------------------
// Deterministic seeded PRNG & Pure Impact Generator (shared by host, co-op 5N, and tests)
// ---------------------------------------------------------------------------------------------------------------------------

/** Fast 32-bit deterministic PRNG (Mulberry32) so host & Stage 5N guests reproduce exact impact points from `seed`. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PlannedImpact {
  readonly index: number;
  /** World time (s) when this shell/rocket/bomb impacts. */
  readonly atTime: number;
  /** World X/Y/Z target coordinate before sky-downward ray resolution. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly damage: number;
  ringed: boolean;
  whistled: boolean;
  landed: boolean;
}

/**
 * Pure deterministic impact schedule for any `StrikeOrder` from its `seed`.
 * Guarantees `hitsAt - markAt >= STRIKES[order.kind].warn` and exact table footprints.
 */
export function generateStrikeImpacts(order: StrikeOrder): PlannedImpact[] {
  const def = STRIKES[order.kind];
  const rng = seededRng(order.seed);
  const impacts: PlannedImpact[] = [];
  // Travel direction for camera yaw: (-sin(yaw), 0, -cos(yaw)).
  const hx = -Math.sin(order.yaw);
  const hz = -Math.cos(order.yaw);
  // Perpendicular right vector in XZ.
  const rx = -hz;
  const rz = hx;

  if (order.kind === 'shelling') {
    const count = def.count ?? 4;
    const dmg = def.damage ?? 55;
    for (let i = 0; i < count; i++) {
      const ang = rng() * TAU;
      const r = i === 0 ? rng() * 0.9 : (0.35 + rng() * 0.65) * SHELL_SCATTER;
      impacts.push({
        index: i,
        atTime: order.hitsAt + i * SHELL_GAP,
        x: order.at.x + Math.sin(ang) * r,
        y: order.at.y,
        z: order.at.z + Math.cos(ang) * r,
        radius: def.radius,
        damage: dmg,
        ringed: false,
        whistled: false,
        landed: false,
      });
    }
  } else if (order.kind === 'strafe') {
    const count = STRAFE_SHELL_COUNT;
    const dmg = def.damage ?? 35;
    const halfLen = def.length * 0.5; // 30 m -> 60 m total
    for (let i = 0; i < count; i++) {
      const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
      const along = frac * def.length;
      const across = (rng() * 2 - 1) * 1.1; // tight stream inside the 4 m half-width corridor
      impacts.push({
        index: i,
        atTime: order.hitsAt + i * STRAFE_SHELL_GAP,
        x: order.at.x + hx * along + rx * across,
        y: order.at.y,
        z: order.at.z + hz * along + rz * across,
        radius: def.radius, // 4 m half-width
        damage: dmg,
        ringed: true,
        whistled: true,
        landed: false,
      });
    }
    void halfLen;
  } else if (order.kind === 'rocket') {
    const count = def.count ?? 8;
    const ringR = def.radius; // 6 m radius (12 m diameter)
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * TAU + (rng() - 0.5) * 0.55;
      // First two rockets saturate the center; remaining 6 saturate inside the 6 m ring.
      const r = i < 2 ? rng() * 1.6 : (0.25 + rng() * 0.65) * (ringR - 0.8);
      impacts.push({
        index: i,
        atTime: order.hitsAt + i * ROCKET_GAP,
        x: order.at.x + Math.cos(ang) * r,
        y: order.at.y,
        z: order.at.z + Math.sin(ang) * r,
        radius: ROCKET_BLAST_RADIUS,
        damage: ROCKET_DAMAGE,
        ringed: true,
        whistled: false,
        landed: false,
      });
    }
  } else {
    // bombs: row of 5 rings over 50 m (-25, -12.5, 0, +12.5, +25), 120 dmg at center, 9 m radius each
    const count = def.count ?? 5;
    const dmg = def.damage ?? 120;
    for (let i = 0; i < count; i++) {
      const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
      const along = frac * def.length;
      impacts.push({
        index: i,
        atTime: order.hitsAt + i * BOMB_GAP,
        x: order.at.x + hx * along,
        y: order.at.y,
        z: order.at.z + hz * along,
        radius: def.radius, // 9 m
        damage: dmg, // 120 at center
        ringed: true,
        whistled: false,
        landed: false,
      });
    }
  }

  return impacts;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Absolute Roof Safety & Sky-Downward Impact Resolution
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * Absolute roof/deck occlusion check: returns `true` if ANY solid geometry (Office building roof/ceiling,
 * Kill House catwalk deck, overhang, etc.) lies directly overhead above `pos` below `ceiling`.
 * Uses `CG.World | CG.Air` so invisible sky containment never registers as a roof.
 */
export function isUnderRoof(
  physics: Pick<PhysicsSystem, 'raycast'> | null | undefined,
  pos: { x: number; y: number; z: number },
  ceiling = DEFAULT_CEILING,
  /** Which colliders may count as a roof. All of them, if left out. */
  include?: Parameters<PhysicsSystem['raycast']>[4],
): boolean {
  if (!physics?.raycast) return false;
  const startY = pos.y + ROOF_PROBE_START_Y;
  const maxDist = Math.max(1.5, ceiling - startY - CEILING_EPS);
  _vA.set(pos.x, startY, pos.z);
  const hit = include ? physics.raycast(_vA, UP, maxDist, ROOF_SKY_MASK, include) : physics.raycast(_vA, UP, maxDist, ROOF_SKY_MASK);
  return hit !== null;
}

/**
 * Resolves where aerial ordnance descending vertically at `(x, z)` from `ceiling` actually detonates:
 * always on the topmost solid surface exposed to the sky (roof, catwalk deck top, or open ground),
 * NEVER passing through a roof onto an indoor floor below.
 */
export function resolveSkyImpact(
  physics: Pick<PhysicsSystem, 'raycast'> | null | undefined,
  x: number,
  z: number,
  fallbackY: number,
  ceiling: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  if (!physics?.raycast) return out.set(x, fallbackY, z);
  const topY = Math.max(ceiling - CEILING_EPS, fallbackY + 12);
  _vA.set(x, topY, z);
  const hit = physics.raycast(_vA, DOWN, topY - fallbackY + 24, ROOF_SKY_MASK);
  if (hit) return out.set(hit.point.x, hit.point.y, hit.point.z);
  return out.set(x, fallbackY, z);
}

/**
 * Computes exact blind strike target displaced `>= LIAISON_RULES.missWide` (12 m) horizontally from `lastSeen`.
 */
export function computeBlindTarget(
  lastSeen: Point,
  rng: () => number,
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null,
): { x: number; y: number; z: number } {
  const dist = LIAISON_RULES.missWide + rng() * BLIND_EXTRA_SPREAD;
  const baseAng = rng() * TAU;
  // Try up to 8 angles around the circle so if we're near a map edge, we aim inward while keeping dist >= 12 m!
  for (let attempt = 0; attempt < 8; attempt++) {
    const ang = baseAng + (attempt * Math.PI) / 4;
    const x = lastSeen.x + Math.cos(ang) * dist;
    const z = lastSeen.z + Math.sin(ang) * dist;
    if (!bounds || (x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ)) {
      return { x, y: lastSeen.y, z };
    }
  }
  // Fallback: push directly toward the center of the map bounds by exactly `dist` (>= 12 m).
  const cx = bounds ? (bounds.minX + bounds.maxX) * 0.5 : 0;
  const cz = bounds ? (bounds.minZ + bounds.maxZ) * 0.5 : 0;
  let dx = cx - lastSeen.x;
  let dz = cz - lastSeen.z;
  const len = Math.hypot(dx, dz);
  if (len > 0.01) {
    dx /= len;
    dz /= len;
  } else {
    dx = 1;
    dz = 0;
  }
  return { x: lastSeen.x + dx * dist, y: lastSeen.y, z: lastSeen.z + dz * dist };
}

/** Closest point on vertical segment `[foot, head]` to `p` (zero allocation). */
function closestOnBody(
  p: THREE.Vector3,
  foot: { x: number; y: number; z: number },
  eye: { x: number; y: number; z: number },
  out: THREE.Vector3,
): THREE.Vector3 {
  const vx = eye.x - foot.x;
  const vy = eye.y - foot.y;
  const vz = eye.z - foot.z;
  const lenSq = vx * vx + vy * vy + vz * vz;
  const t = lenSq > 1e-6
    ? clamp(((p.x - foot.x) * vx + (p.y - foot.y) * vy + (p.z - foot.z) * vz) / lenSq, 0, 1)
    : 0;
  return out.set(foot.x + vx * t, foot.y + vy * t, foot.z + vz * t);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Shootable Strafe Jet (`no jet, no run` — implements ExtraTarget so rifles/rockets/Quiver/AA Sentry can shoot it down)
// ---------------------------------------------------------------------------------------------------------------------------

export class StrafeJet implements ExtraTarget {
  alive = true;
  hp = STRAFE_JET_HP;
  readonly maxHp = STRAFE_JET_HP;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly heading = new THREE.Vector3();
  readonly mesh: THREE.Group | null;
  private body: RAPIER.RigidBody | null = null;
  private collider: RAPIER.Collider | null = null;
  private disposed = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly manager: EnemyManager,
    readonly strikeId: number,
    readonly center: THREE.Vector3,
    yaw: number,
    readonly altitude: number,
    readonly passAt: number,
    private readonly onShotDown: () => void,
    materials: ModelMaterials | null,
    private readonly onRemoteHit?: (strikeId: number, amount: number, source: string) => void,
  ) {
    this.heading.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
    this.velocity.copy(this.heading).multiplyScalar(STRAFE_JET_SPEED);
    this.samplePosition(ctx.time?.elapsed ?? 0, this.position);

    if (ctx.render?.scene && materials) {
      this.mesh = warthogModel(materials);
      this.mesh.name = `overtime_strafe_jet_${strikeId}`;
      this.mesh.scale.setScalar(0.72); // crisp scale for Kill House / Office sky ceiling
      this.mesh.position.copy(this.position);
      this.samplePosition((ctx.time?.elapsed ?? 0) + 0.1, _look);
      this.mesh.lookAt(_look);
      ctx.render.scene.add(this.mesh);
    } else {
      this.mesh = null;
    }

    // Attach a kinematic hit collider so hitscan weapons and rockets can shoot the jet directly out of the sky!
    const phys = ctx.physics;
    if (phys?.R && phys.world) {
      try {
        const R = phys.R;
        const rbDesc = R.RigidBodyDesc.kinematicPositionBased().setTranslation(this.position.x, this.position.y, this.position.z);
        this.body = phys.world.createRigidBody(rbDesc);
        const colDesc = R.ColliderDesc.ball(STRAFE_JET_HIT_RADIUS)
          .setCollisionGroups(((CG.Enemy & 0xffff) << 16) | 0xffff);
        this.collider = phys.world.createCollider(colDesc, this.body);
      } catch {
        this.body = null;
        this.collider = null;
      }
    }

    this.manager.vehicles?.addExtra?.(this);
  }

  /** Exposed collider handle for tests / hit checks. */
  get hitCollider(): RAPIER.Collider | null {
    return this.collider;
  }

  samplePosition(now: number, out: THREE.Vector3): THREE.Vector3 {
    const along = (now - this.passAt) * STRAFE_JET_SPEED;
    const climb = along > 0 ? along * along * 0.0014 : along * along * 0.00018;
    return out
      .copy(this.center)
      .addScaledVector(this.heading, along)
      .setY(Math.min(this.altitude + 14, this.altitude + climb));
  }

  update(now: number): void {
    if (!this.alive || this.disposed) return;
    this.samplePosition(now, this.position);
    if (this.mesh) {
      this.mesh.position.copy(this.position);
      this.samplePosition(now + 0.08, _look);
      this.mesh.lookAt(_look);
    }
    if (this.body) {
      this.body.setNextKinematicTranslation({ x: this.position.x, y: this.position.y, z: this.position.z });
    }
  }

  /** Direct damage entry point (used by ExtraTarget hits and tests). Returns true if this damage downed the jet. */
  damage(amount: number, source = 'weapon'): boolean {
    if (!this.alive || this.disposed || amount <= 0) return false;
    // Guest: forward jet damage to the host authoritatively; host explodes & cancels for everyone.
    if (this.onRemoteHit) {
      this.ctx.hud?.hitMarker?.('body');
      this.ctx.fx?.sparks?.(this.position, UP, 6, 0xffaa44);
      this.onRemoteHit(this.strikeId, amount, source);
      return false;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.ctx.hud?.hitMarker?.(this.hp <= 0 ? 'kill' : 'body');
    if (this.hp > 0) {
      this.ctx.fx?.sparks?.(this.position, UP, 6, 0xffaa44);
      return false;
    }
    this.alive = false;
    this.ctx.fx?.explosion?.(this.position, { radius: 10, scale: 1.4, kind: 'shell' });
    this.ctx.fx?.sparks?.(this.position, UP, 18, 0xff9933);
    this.ctx.audio?.play?.('hellfirerocket_explode', { position: this.position, volume: 0.85 });
    this.ctx.progression?.award?.(STRAFE_JET_SCORE, 'STRAFE JET DOWN', this.position);
    this.ctx.hud?.feed?.('STRAFE JET DOWN — RUN CANCELLED', '#ffd166');
    void source;
    this.onShotDown();
    this.dispose();
    return true;
  }

  /** Guest: play the explosion & kill feed when the host reports this jet was shot down. */
  explodeRemote(): void {
    if (!this.alive || this.disposed) return;
    this.alive = false;
    this.ctx.fx?.explosion?.(this.position, { radius: 10, scale: 1.4, kind: 'shell' });
    this.ctx.fx?.sparks?.(this.position, UP, 18, 0xff9933);
    this.ctx.audio?.play?.('hellfirerocket_explode', { position: this.position, volume: 0.85 });
    this.ctx.hud?.feed?.('STRAFE JET DOWN — RUN CANCELLED', '#ffd166');
    this.dispose();
  }

  // ---- ExtraTarget implementation ----

  shot(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, source: string): boolean {
    if (!this.alive || this.disposed) return false;
    const hitByCollider = this.collider !== null && collider === this.collider;
    const hitByProximity = point.distanceToSquared(this.position) <= (STRAFE_JET_HIT_RADIUS + 2.5) ** 2;
    if (!hitByCollider && !hitByProximity) return false;
    this.damage(amount, source);
    return true;
  }

  direct(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, _kind: ExplosionKind, source: string): boolean {
    return this.shot(collider, point, amount * 1.4, source);
  }

  blast(center: THREE.Vector3, spec: ExplosionSpec): number {
    if (!this.alive || this.disposed) return 0;
    const dist = center.distanceTo(this.position);
    if (dist > spec.radius + STRAFE_JET_HIT_RADIUS) return 0;
    const falloff = clamp(1 - Math.max(0, dist - STRAFE_JET_HIT_RADIUS) / Math.max(1, spec.radius), 0.35, 1);
    const dmg = Math.round(spec.damage * falloff);
    this.damage(dmg, spec.source);
    return dmg;
  }

  paintable(out: MissileTarget[]): void {
    if (!this.alive || this.disposed) return;
    out.push({
      center: this.position,
      alive: this.alive && !this.disposed,
      paintRadius: STRAFE_JET_HIT_RADIUS,
    });
  }

  radarTargets(out: VehicleRadarTarget[]): void {
    if (!this.alive || this.disposed) return;
    out.push({
      id: 90000 + this.strikeId,
      kind: 'chopper',
      label: 'STRAFE JET',
      position: this.position,
      velocity: this.velocity,
      airborne: true,
    });
  }

  frameBlow(at: THREE.Vector3, radius: number, damage: number, _dir: THREE.Vector3 | null, source: string): number {
    if (!this.alive || this.disposed) return 0;
    if (at.distanceTo(this.position) > radius + STRAFE_JET_HIT_RADIUS) return 0;
    this.damage(damage, source);
    return damage;
  }

  highlightMeshes(out: THREE.Object3D[]): void {
    if (this.alive && !this.disposed && this.mesh) out.push(this.mesh);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.manager.vehicles?.removeExtra?.(this);
    if (this.mesh) {
      this.mesh.visible = false;
      this.mesh.removeFromParent();
    }
    const phys = this.ctx.physics;
    if (phys?.world) {
      if (this.collider) {
        try { phys.world.removeCollider(this.collider, false); } catch { /* already gone */ }
      }
      if (this.body) {
        try { phys.world.removeRigidBody(this.body); } catch { /* already gone */ }
      }
    }
    this.collider = null;
    this.body = null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Active Strike Runtime State & Pooled Ground Markers
// ---------------------------------------------------------------------------------------------------------------------------

interface ActiveStrike {
  readonly order: StrikeOrder;
  readonly impacts: PlannedImpact[];
  readonly remote: boolean;
  readonly altitude: number;
  cancelled: boolean;
  heardPlayed: boolean;
  smokeNextAt: number;
  readonly rings: GroundRing[];
  strip: GroundStrip | null;
  jet: StrafeJet | null;
  readonly endAt: number;
}

const RADIO_WARN_TEXT: Readonly<Record<StrikeKind, string>> = {
  shelling: 'Fire mission on the deck! Clear the red smoke!',
  strafe: 'Fast air inbound, get off the yard!',
  rocket: 'Rockets coming down! Out of the ring!',
  bombs: 'Bombs away! Stick across the yard, get under cover!',
};

export interface StrikeTriggerOptions {
  /** Override exact target point (used by tests and visual review harness). */
  at?: Point;
  /** Override approach yaw (radians). */
  yaw?: number;
  /** Override deterministic seed. */
  seed?: number;
  /** Target player id (null = solo / host player). */
  targetId?: string | null;
  /** Bypass Air Liaison lookup and force accurate/blind mode (tests only). */
  forceAccurate?: boolean;
  /** Bypass round gating (visual review / sandbox tests only). */
  force?: boolean;
}

export class OvertimeStrikes {
  private round: OvertimeRound | null = null;
  private marks: OvertimeMarks | null = null;
  private readonly active: ActiveStrike[] = [];
  private readonly ringPool: GroundRing[] = [];
  private readonly stripPool: GroundStrip[] = [];
  private materials: ModelMaterials | null = null;

  private nextStrikeId = 1;
  private nextStrikeAt = Infinity;
  private blindCount = 0;
  private readonly lastMarkAtByTarget = new Map<string, number>();
  private readonly lastSeenByTarget = new Map<string, THREE.Vector3>();
  private roll: () => number = Math.random;
  /** Telemetry counters for tests & diagnostics. */
  readonly stats = {
    ordered: 0,
    cancelledBlind: 0,
    cancelledJetDown: 0,
    impacts: 0,
    roofBlockedHits: 0,
    playerHits: 0,
    worstFrameMs: 0,
  };

  constructor(
    private readonly ctx: Ctx,
    private readonly o: Outpost,
    private readonly manager: EnemyManager,
    private readonly sky: SkySlots,
    marks: OvertimeMarks | null = null,
  ) {
    this.marks = marks;
  }

  /** Sets deterministic RNG (tests). */
  setRoll(fn: () => number): void {
    this.roll = fn;
  }

  /** Updates map marks reference if needed. */
  setMarks(marks: OvertimeMarks | null): void {
    this.marks = marks;
  }

  /** Current sky ceiling from map marks, or default 33 m. */
  get ceiling(): number {
    return this.marks?.ceiling ?? DEFAULT_CEILING;
  }

  /** Currently active (in-flight / warning / impacting) strikes. */
  get activeStrikes(): readonly ActiveStrike[] {
    return this.active;
  }

  /** Returns the active StrafeJet for a strike id, if any (used by tests & diagnostics). */
  jetOf(strikeId: number): StrafeJet | null {
    return this.active.find(a => a.order.id === strikeId)?.jet ?? null;
  }

  /** Records a confirmed sighting of a target player (for blind-strike last-seen targeting). */
  recordSighting(targetId: string | null, pos: Point): void {
    const key = targetId ?? 'local';
    let v = this.lastSeenByTarget.get(key);
    if (!v) {
      v = new THREE.Vector3();
      this.lastSeenByTarget.set(key, v);
    }
    v.set(pos.x, pos.y, pos.z);
  }

  /** Last seen position for a target player, or null. */
  lastSeenOf(targetId: string | null): THREE.Vector3 | null {
    return this.lastSeenByTarget.get(targetId ?? 'local') ?? null;
  }

  /** Called when an Overtime round begins (`loop.begin`). Strictly gates strikes to ordinary rounds >= 12. */
  begin(r: OvertimeRound): void {
    this.clearActive();
    this.round = r;
    this.blindCount = 0;
    this.lastMarkAtByTarget.clear();
    const now = this.ctx.time?.elapsed ?? 0;

    if (this.isRoundEligible(r) && r.sky.strikeEvery !== null) {
      const grace = Math.min(FIRST_STRIKE_GRACE_MAX, r.sky.strikeEvery * 0.45);
      this.nextStrikeAt = now + grace;
    } else {
      this.nextStrikeAt = Infinity;
    }
  }

  /** True iff `r` is an ordinary Overtime round eligible for sky strikes (R12+, never machine or boss rounds). */
  isRoundEligible(r: OvertimeRound | null): boolean {
    if (!r) return false;
    if (r.round < 12) return false;
    if (r.miniBoss !== null || r.boss !== null) return false;
    return r.sky.strikes.length > 0 && r.sky.strikeEvery !== null;
  }

  /** Stops all in-flight strikes and releases pooled visuals cleanly. */
  clearActive(): void {
    for (const s of this.active) this.finishStrike(s);
    this.active.length = 0;
  }

  /** Full reset between runs. */
  reset(): void {
    this.clearActive();
    this.round = null;
    this.nextStrikeAt = Infinity;
    this.blindCount = 0;
    this.lastMarkAtByTarget.clear();
    this.lastSeenByTarget.clear();
    this.stats.ordered = 0;
    this.stats.cancelledBlind = 0;
    this.stats.cancelledJetDown = 0;
    this.stats.impacts = 0;
    this.stats.roofBlockedHits = 0;
    this.stats.playerHits = 0;
    this.stats.worstFrameMs = 0;
  }

  /** Per-frame update (called from `OvertimeLoop.update`). Host/solo only — guests drive visuals via `tickRemote`. */
  update(dt: number, activeCombat: boolean): void {
    if (isGuest(this.ctx)) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const now = this.ctx.time?.elapsed ?? 0;

    // 1. Update Air Liaisons (red designator beams + `observerUp` fact sync).
    updateAirLiaisons(this.ctx);

    // 2. Refresh last-seen player positions whenever any living soldier sees a player.
    this.sampleSightings();

    // 3. Schedule next automatic strike during eligible Overtime rounds.
    if (activeCombat && this.isRoundEligible(this.round) && this.ctx.player?.alive) {
      const r = this.round!;
      if (now >= this.nextStrikeAt) {
        const canOverlap = r.sky.overlap;
        if (canOverlap || this.active.length === 0) {
          this.scheduleRoundStrike(r, now);
          // An Elite Strike Director with a lock calls them sooner (outpost/elite/specialistPlan.ts).
          this.nextStrikeAt = now + r.sky.strikeEvery! * (directorHasLock() ? SPECIAL.director.cadence : 1);
        } else {
          // Wait for current strike to finish before scheduling next when overlap is off.
          this.nextStrikeAt = now + 0.5;
        }
      }
    }

    // 4. Advance all active strikes (marks, smoke, jet flight, whistles, detonations).
    for (let i = this.active.length - 1; i >= 0; i--) {
      const s = this.active[i]!;
      const done = this.tickStrike(s, now, dt);
      if (done) {
        this.finishStrike(s);
        this.active.splice(i, 1);
      }
    }

    if (typeof performance !== 'undefined') {
      const elapsedMs = performance.now() - t0;
      if (elapsedMs > this.stats.worstFrameMs) this.stats.worstFrameMs = elapsedMs;
    }
  }

  /** Co-op host: snapshot of currently active strikes (for guest catch-up and wire altitude lookup). */
  activeOrders(): { order: StrikeOrder; altitude: number }[] {
    const out: { order: StrikeOrder; altitude: number }[] = [];
    for (const s of this.active) {
      if (!s.cancelled) out.push({ order: s.order, altitude: s.altitude });
    }
    return out;
  }

  /** Co-op host: altitude of an active strike by id (or default ceiling - 4). */
  altitudeOf(strikeId: number): number {
    const found = this.active.find(s => s.order.id === strikeId);
    return found ? found.altitude : Math.min(28, this.ceiling - 4);
  }

  /** Co-op host: apply authoritative damage from a guest shooting a StrafeJet. Returns true if downed. */
  applyRemoteJetHit(strikeId: number, amount: number, source = 'coop_weapon'): boolean {
    if (isGuest(this.ctx) || !Number.isFinite(amount) || amount <= 0) return false;
    const entry = this.active.find(s => !s.cancelled && s.order.id === strikeId);
    if (!entry?.jet || !entry.jet.alive) return false;
    return entry.jet.damage(Math.min(250, amount), source);
  }

  /**
   * Co-op guest: receive a host-decided strike order and draw the exact same ground marks, smoke, jet,
   * whistles, cosmetic explosions, and HUD warning chip from `order.seed`. NEVER applies local damage!
   */
  receiveRemoteOrder(
    order: StrikeOrder,
    altitude: number,
    onJetHit?: (strikeId: number, amount: number, source: string) => void,
  ): void {
    if (this.active.some(s => s.order.id === order.id)) return;
    const ap: ApproachMark = { id: 'remote', yaw: order.yaw, altitude };
    this.activateStrike(order, ap, true, onJetHit);
    // Mark already-elapsed impacts landed on late catch-up so they don't detonate in a burst.
    const now = this.ctx.time?.elapsed ?? 0;
    const entry = this.active[this.active.length - 1];
    if (entry && entry.order.id === order.id) {
      for (const imp of entry.impacts) {
        if (imp.atTime < now - 0.15) imp.landed = true;
      }
    }
    this.stats.ordered++;
    this.ctx.events.emit('overtime:strike', order);
  }

  /** Co-op guest: cancel an active remote strike immediately (e.g. strafe jet shot down on host). */
  receiveRemoteCancel(id: number, jetDown = false): void {
    const idx = this.active.findIndex(s => s.order.id === id);
    if (idx >= 0) {
      const s = this.active[idx]!;
      s.cancelled = true;
      for (const imp of s.impacts) imp.landed = true;
      if (s.strip) s.strip.hide();
      if (jetDown && s.jet && s.jet.alive) {
        s.jet.explodeRemote();
        s.jet = null;
      }
      this.finishStrike(s);
      this.active.splice(idx, 1);
      if (jetDown) this.stats.cancelledJetDown++;
    }
    this.ctx.events.emit('overtime:strikeCancelled', { id });
  }

  /** Co-op guest: per-frame cosmetic playback of active remote strikes (called from `CoopWorld.updateGuests`). */
  tickRemote(dt: number): void {
    if (this.active.length === 0) return;
    const now = this.ctx.time?.elapsed ?? 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const s = this.active[i]!;
      const done = this.tickStrike(s, now, dt);
      if (done) {
        this.finishStrike(s);
        this.active.splice(i, 1);
      }
    }
  }

  /**
   * Issues a strike of `kind` now (respecting round gating, minMarkGap before R24, Air Liaison accuracy/blind
   * rules, and deterministic seed unless overridden in `opts`). Returns the emitted `StrikeOrder` or `null`
   * if gated, blocked by `minMarkGap`, or cancelled (every 3rd blind strike).
   */
  triggerStrike(kind: StrikeKind, opts: StrikeTriggerOptions = {}): StrikeOrder | null {
    const r = this.round;
    if (!opts.force && (!this.isRoundEligible(r) || !r!.sky.strikes.includes(kind))) {
      return null;
    }

    const now = this.ctx.time?.elapsed ?? 0;
    const targetKey = opts.targetId ?? 'local';
    const minGap = r ? r.sky.minMarkGap : 3;

    // Never two marks on one player within 3 s (`minMarkGap`) before round 24.
    if (!opts.force && minGap > 0) {
      const prev = this.lastMarkAtByTarget.get(targetKey);
      if (prev !== undefined && now - prev < minGap) {
        return null;
      }
    }

    const playerPos = opts.at ?? this.targetPlayerPosition(opts.targetId ?? null);
    const liaison = opts.forceAccurate === undefined
      ? findSpottingLiaison(playerPos, this.ctx.physics, this.ctx.events)
      : null;
    const accurate = opts.forceAccurate !== undefined ? opts.forceAccurate : liaison !== null;

    const id = this.nextStrikeId++;
    const seed = opts.seed ?? ((Math.floor(this.roll() * 0x7fffffff) ^ (id * 2654435761)) >>> 0);
    const rng = seededRng(seed);

    if (!accurate) {
      this.blindCount++;
      // Every third blind strike is cancelled!
      if (this.blindCount % LIAISON_RULES.cancelEvery === 0) {
        this.stats.cancelledBlind++;
        this.ctx.events.emit('overtime:strikeCancelled', { id });
        return null;
      }
    }

    // Compute final target coordinate:
    // - Accurate: exact player position (snapped to floor).
    // - Blind (no live Liaison with LOS): last-seen position displaced >= 12 m wide.
    let at: Point;
    if (accurate) {
      at = { x: playerPos.x, y: playerPos.y, z: playerPos.z };
      this.recordSighting(opts.targetId ?? null, playerPos);
    } else {
      const lastSeen = this.lastSeenOf(opts.targetId ?? null) ?? playerPos;
      const displaced = computeBlindTarget(lastSeen, rng, this.mapBounds());
      // Snap Y to walkable floor if nav exists, without pulling XZ closer than 12 m!
      const groundY = this.ctx.world?.nav?.groundHeight?.(displaced.x, displaced.y + 4, displaced.z);
      at = {
        x: displaced.x,
        y: groundY !== undefined && !Number.isNaN(groundY) ? groundY : displaced.y,
        z: displaced.z,
      };
    }

    const def = STRIKES[kind];
    const ap = this.pickApproach(rng);
    const yaw = opts.yaw ?? ap.yaw;
    const markAt = now;
    // Guarantee warning duration is NEVER shorter than STRIKES[kind].warn!
    const hitsAt = markAt + def.warn;

    const order: StrikeOrder = {
      id,
      kind,
      target: opts.targetId ?? null,
      at,
      yaw,
      markAt,
      hitsAt,
      seed,
      accurate,
    };

    this.lastMarkAtByTarget.set(targetKey, markAt);
    this.stats.ordered++;

    // If a live Liaison designated this strike, light his red beam & broadcast his calm count!
    if (liaison) {
      markTargetWithLiaison(liaison, at, now, def.warn + 1.0);
    }

    this.activateStrike(order, ap);
    this.ctx.events.emit('overtime:strike', order);
    return order;
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Internals: scheduling, visuals, audio, jet, impacts, and roof-safe damage
  // -------------------------------------------------------------------------------------------------------------------------

  private scheduleRoundStrike(r: OvertimeRound, now: number): void {
    const allowed = r.sky.strikes;
    if (allowed.length === 0) return;

    // Pick a living player (in co-op, pick among living players respecting minMarkGap).
    const targetId = this.pickTargetPlayerId(now, r.sky.minMarkGap);
    if (targetId === undefined) return;

    const kind = allowed[Math.floor(this.roll() * allowed.length)]!;
    this.triggerStrike(kind, { targetId });
  }

  private pickTargetPlayerId(now: number, minGap: number): string | null | undefined {
    const crowd = this.o.crowd?.players();
    if (!crowd || crowd.length === 0) {
      if (!this.ctx.player?.alive) return undefined;
      const prev = this.lastMarkAtByTarget.get('local');
      if (minGap > 0 && prev !== undefined && now - prev < minGap) return undefined;
      return null;
    }
    const eligible: (string | null)[] = [];
    for (const c of crowd) {
      if (!c.player.alive) continue;
      const key = c.own ? 'local' : c.id;
      const prev = this.lastMarkAtByTarget.get(key);
      if (minGap > 0 && prev !== undefined && now - prev < minGap) continue;
      eligible.push(c.own ? null : c.id);
    }
    if (eligible.length === 0) return undefined;
    return eligible[Math.floor(this.roll() * eligible.length)]!;
  }

  private targetPlayerPosition(targetId: string | null): Point {
    if (targetId && this.o.crowd) {
      for (const c of this.o.crowd.players()) {
        if (c.id === targetId && c.player.alive) {
          return { x: c.player.position.x, y: c.player.position.y, z: c.player.position.z };
        }
      }
    }
    const p = this.ctx.player?.position;
    return p ? { x: p.x, y: p.y, z: p.z } : { x: 0, y: 0, z: 0 };
  }

  private sampleSightings(): void {
    // Whenever any living soldier or Air Liaison sees the player, refresh last-seen.
    if (!this.o?.soldiers) return;
    for (const s of this.o.soldiers) {
      if (!s.fighting || !s.e.alive || !s.sees) continue;
      const q = s.e.quarry ?? this.ctx.player;
      if (q?.alive) this.recordSighting(null, q.position);
      return;
    }
  }

  private pickApproach(rng: () => number): ApproachMark {
    const list = this.marks?.approaches;
    if (list && list.length > 0) {
      return list[Math.floor(rng() * list.length)]!;
    }
    const yaws = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    return { id: 'default', yaw: yaws[Math.floor(rng() * yaws.length)]!, altitude: 28 };
  }

  private mapBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
    if (!this.marks) return null;
    if (this.marks.map === 'killhouse') {
      return { minX: -32, maxX: 32, minZ: -32, maxZ: 32 };
    }
    return { minX: -66, maxX: 66, minZ: -44, maxZ: 54 };
  }

  private acquireRing(): GroundRing | null {
    if (!this.ctx.render?.scene) return null;
    const reused = this.ringPool.pop();
    if (reused) return reused;
    const r = new GroundRing(this.ctx);
    r.setColor(STRIKE_MARK_COLOR, 2.3);
    return r;
  }

  private releaseRing(r: GroundRing): void {
    r.hide();
    if (this.ringPool.length < RING_POOL_MAX) this.ringPool.push(r);
    else r.dispose();
  }

  private acquireStrip(): GroundStrip | null {
    if (!this.ctx.render?.scene) return null;
    const reused = this.stripPool.pop();
    if (reused) return reused;
    const s = new GroundStrip(this.ctx);
    s.setColor(STRIKE_MARK_COLOR, 2.3);
    return s;
  }

  private releaseStrip(s: GroundStrip): void {
    s.hide();
    if (this.stripPool.length < STRIP_POOL_MAX) this.stripPool.push(s);
    else s.dispose();
  }

  private activateStrike(
    order: StrikeOrder,
    ap: ApproachMark,
    remote = false,
    onJetHit?: (strikeId: number, amount: number, source: string) => void,
  ): void {
    const def = STRIKES[order.kind];
    const impacts = generateStrikeImpacts(order);
    const lastImpactAt = impacts.length > 0 ? impacts[impacts.length - 1]!.atTime : order.hitsAt;
    const rings: GroundRing[] = [];
    let strip: GroundStrip | null = null;
    let jet: StrafeJet | null = null;
    const altitude = Math.min(ap.altitude, this.ceiling - 4);

    const skyAt = resolveSkyImpact(this.ctx.physics, order.at.x, order.at.z, order.at.y, this.ceiling, _vA);

    if (order.kind === 'shelling') {
      // Red smoke + ground ring showing true 6 m footprint on the sky-exposed surface.
      const ring = this.acquireRing();
      if (ring) {
        ring.setColor(STRIKE_MARK_COLOR, 2.2);
        ring.show(skyAt, def.radius, 0);
        rings.push(ring);
      }
      this.ctx.audio?.play?.('mortar_tube', { position: skyAt, volume: 0.7 });
      this.ctx.audio?.play?.('grenade_bounce', { position: skyAt, pitch: 0.65 });
      this.ctx.audio?.play?.('steam_burst', { position: skyAt, volume: 0.65 });
      this.spawnRedSmoke(skyAt);
    } else if (order.kind === 'strafe') {
      // 60 m red ground strip (8 m wide = 4 m half-width) + shootable incoming jet!
      strip = this.acquireStrip();
      if (strip) {
        _heading.set(-Math.sin(order.yaw), 0, -Math.cos(order.yaw));
        strip.setColor(STRIKE_MARK_COLOR, 2.3);
        strip.show(skyAt, _heading, def.length, def.radius * 2, 0.5);
      }
      this.ctx.audio?.play?.('airstrike_activate', { volume: 0.55 });
      if (this.ctx.render?.materials && !this.materials) {
        this.materials = new ModelMaterials(this.ctx);
      }
      const strikeCenter = new THREE.Vector3(skyAt.x, skyAt.y, skyAt.z);
      const passAt = order.hitsAt + (STRAFE_SHELL_COUNT * STRAFE_SHELL_GAP) * 0.5;
      const entry: ActiveStrike = {
        order,
        impacts,
        remote,
        altitude,
        cancelled: false,
        heardPlayed: false,
        smokeNextAt: Infinity,
        rings,
        strip,
        jet: null,
        endAt: lastImpactAt + 1.4,
      };
      jet = new StrafeJet(
        this.ctx,
        this.manager,
        order.id,
        strikeCenter,
        order.yaw,
        altitude,
        passAt,
        () => this.cancelStrafeOnJetDown(entry),
        this.materials,
        remote ? onJetHit : undefined,
      );
      entry.jet = jet;
      this.sky.add('jet', () => !entry.cancelled && jet!.alive && (this.ctx.time?.elapsed ?? 0) < entry.endAt);
      this.active.push(entry);
      if (!remote) this.broadcastSquadWarning(order);
      return;
    } else if (order.kind === 'rocket') {
      // 12 m diameter (6 m radius) ground ring with inner scatter ring.
      const ring = this.acquireRing();
      if (ring) {
        ring.setColor(STRIKE_MARK_COLOR, 2.3);
        ring.show(skyAt, def.radius, 3.4);
        rings.push(ring);
      }
      this.ctx.audio?.play?.('airstrike_activate', { volume: 0.6 });
    } else {
      // bombs: Siren + row of 5 ground rings over 50 m (each 9 m radius), projected from sky downward.
      for (const imp of impacts) {
        const ring = this.acquireRing();
        if (ring) {
          ring.setColor(STRIKE_MARK_COLOR, 2.2);
          resolveSkyImpact(this.ctx.physics, imp.x, imp.z, imp.y, this.ceiling, _vB);
          ring.show(_vB, imp.radius, 2.0);
          rings.push(ring);
        }
      }
      this.ctx.audio?.play?.('nuke_siren', { volume: 0.52, pitch: 1.12 });
    }

    this.active.push({
      order,
      impacts,
      remote,
      altitude,
      cancelled: false,
      heardPlayed: false,
      smokeNextAt: order.kind === 'shelling' ? order.markAt + SMOKE_EVERY : Infinity,
      rings,
      strip,
      jet,
      endAt: lastImpactAt + 0.6,
    });

    if (!remote) this.broadcastSquadWarning(order);
  }

  private cancelStrafeOnJetDown(s: ActiveStrike): void {
    if (s.cancelled) return;
    s.cancelled = true;
    this.stats.cancelledJetDown++;
    for (const imp of s.impacts) imp.landed = true;
    if (s.strip) s.strip.hide();
    this.ctx.events.emit('overtime:strikeCancelled', { id: s.order.id });
  }

  private broadcastSquadWarning(order: StrikeOrder): void {
    // Alert nearby troopers so they clear the area AND let a listening player hear the second warning!
    _vA.set(order.at.x, order.at.y, order.at.z);
    this.o.noise?.(_vA, 32);
    if (!this.o.comms) return;
    let speaker: Soldier | null = null;
    for (const s of this.o.soldiers) {
      if (!s.fighting || !s.e.alive) continue;
      speaker = s;
      break;
    }
    if (speaker) {
      this.o.comms.relay(RADIO_WARN_TEXT[order.kind], speaker, null, null, true);
    }
  }

  private spawnRedSmoke(at: Point): void {
    if (!this.ctx.fx?.smoke) return;
    resolveSkyImpact(this.ctx.physics, at.x, at.z, at.y, this.ceiling, _vB);
    const ang = this.roll() * TAU;
    const r = this.roll() * 0.65;
    _vB.set(_vB.x + Math.sin(ang) * r, _vB.y + 0.35 + this.roll() * 0.9, _vB.z + Math.cos(ang) * r);
    this.ctx.fx.smoke(_vB, SMOKE_COLOR, 2.2 + this.roll() * 1.1, 2.0);
  }

  private tickStrike(s: ActiveStrike, now: number, _dt: number): boolean {
    if (s.cancelled) return true;
    const { order } = s;
    const def = STRIKES[order.kind];
    const age = Math.max(0, now - order.markAt);

    // 1. Update ground mark pulse animation.
    const pulse = 0.55 + Math.sin(age * 7) * 0.3;
    for (const ring of s.rings) {
      ring.setOpacity(now <= s.endAt - 0.3 ? pulse : 0.2);
      ring.tick(age);
    }
    if (s.strip) {
      s.strip.setOpacity(now < order.hitsAt ? 0.6 + Math.sin(age * 8) * 0.28 : 0.72);
      s.strip.tick(age);
    }

    // 2. Shelling red smoke plume while waiting for shells.
    if (order.kind === 'shelling' && now < s.endAt && now >= s.smokeNextAt) {
      s.smokeNextAt = now + SMOKE_EVERY;
      this.spawnRedSmoke(order.at);
    }

    // 3. Strafe jet flight + abort check ("no jet, no run").
    if (s.jet) {
      if (!s.jet.alive) {
        if (!s.remote) this.cancelStrafeOnJetDown(s);
        return true;
      }
      s.jet.update(now);
    }

    // 4. Approach sound cue (e.g. jet heard 2.0 s before strafe, rockets 1.8 s before).
    if (!s.heardPlayed) {
      const lead = order.kind === 'rocket' ? ROCKET_HEARD_LEAD : (def.heard ?? 0);
      if (lead > 0 && now >= order.hitsAt - lead) {
        s.heardPlayed = true;
        if (order.kind === 'strafe') {
          this.ctx.audio?.play?.('warthog_flyby', { volume: 1.35 });
        } else if (order.kind === 'rocket') {
          _vA.set(order.at.x, order.at.y + 18, order.at.z);
          this.ctx.audio?.play?.('enemy_rocket_fire', { position: _vA, volume: 0.9 });
          this.ctx.audio?.play?.('missile_incoming', { position: _vA, volume: 0.8 });
        } else if (order.kind === 'bombs') {
          _vA.set(order.at.x, order.at.y + 16, order.at.z);
          this.ctx.audio?.play?.('mortar_whistle', { position: _vA, pitch: 0.78, volume: 0.9 });
        }
      }
    }

    // 5. Individual impact whistles & detonations.
    let anyLeft = false;
    for (const imp of s.impacts) {
      if (imp.landed) continue;
      anyLeft = true;

      if (!imp.whistled) {
        const wLead = order.kind === 'shelling' ? (def.heard ?? 2.0) : order.kind === 'bombs' ? BOMB_WHISTLE_LEAD : 0;
        if (wLead > 0 && now >= imp.atTime - wLead) {
          imp.whistled = true;
          _vA.set(imp.x, imp.y, imp.z);
          this.ctx.audio?.play?.('mortar_whistle', {
            position: _vA,
            pitch: order.kind === 'bombs' ? 0.75 : 0.96,
            volume: 0.8,
          });
        }
      }

      if (order.kind === 'shelling' && !imp.ringed && now >= imp.atTime - SHELL_RING_LEAD) {
        imp.ringed = true;
        // Re-center ring briefly or flash impact point via smoke puff.
        _vA.set(imp.x, imp.y + 0.2, imp.z);
        this.ctx.fx?.smoke?.(_vA, SMOKE_COLOR, 1.5, 1.0);
      }

      if (now >= imp.atTime) {
        this.detonateImpact(s, imp);
      }
    }

    return !anyLeft && now >= s.endAt;
  }

  private detonateImpact(s: ActiveStrike, imp: PlannedImpact): void {
    imp.landed = true;
    this.stats.impacts++;
    const kind = s.order.kind;
    const ceiling = this.ceiling;

    // 1. Resolve sky-downward impact so ordnance ALWAYS detonates on the exposed top roof/deck/ground.
    const hitPos = resolveSkyImpact(this.ctx.physics, imp.x, imp.z, imp.y, ceiling, _vB);

    // 2. Incoming sky tracer visual.
    if (s.jet && s.jet.alive) {
      this.ctx.fx?.tracer?.(s.jet.position, hitPos, 'heavy');
      this.ctx.audio?.play?.('30mmShell_flyBy', { position: hitPos, volume: 0.65 });
    } else {
      const ap = approachFrom({ id: 'sky', yaw: s.order.yaw, altitude: ceiling }, hitPos.x, hitPos.z, kind === 'shelling' ? 4 : 18);
      _sky.set(ap.x, Math.max(ceiling, hitPos.y + 24), ap.z);
      this.ctx.fx?.tracer?.(_sky, hitPos, 'heavy');
    }

    // 3. Cosmetic explosion visual + sound + camera shake (kept well inside particle & < 2 ms frame budgets!).
    // Using `cosmetic: true` guarantees `Combat.blastPlayer` can NEVER bypass our strict `isUnderRoof` check!
    const blastKind: ExplosionKind = kind === 'bombs' ? 'shell' : kind === 'rocket' ? 'rocket' : 'enemy';
    const fxScale = kind === 'bombs' ? 1.15 : kind === 'strafe' ? 0.55 : kind === 'rocket' ? 0.85 : 0.95;
    _vC.set(hitPos.x, hitPos.y + 0.45, hitPos.z);
    if (this.ctx.combat?.explode) {
      this.ctx.combat.explode(_vC, {
        radius: imp.radius,
        damage: imp.damage,
        kind: blastKind,
        source: `overtime_${kind}`,
        team: 'enemy',
        scale: fxScale,
        cosmetic: true,
      });
    } else {
      this.ctx.fx?.explosion?.(_vC, { radius: imp.radius, scale: fxScale, kind: blastKind });
    }

    // 4. Host-authoritative roof-safe damage ONLY: co-op guests NEVER self-apply strike damage!
    if (!s.remote && !isGuest(this.ctx)) {
      this.applyRoofSafeDamage(_vC, imp.radius, imp.damage, `overtime_${kind}`);
    }
  }

  /**
   * Applies blast damage strictly to targets NOT under a roof/deck (`!isUnderRoof`).
   * Guarantees **0 hits** whenever a player stands under an Office roof or Kill House catwalk deck!
   */
  private applyRoofSafeDamage(center: THREE.Vector3, radius: number, damage: number, source: string): void {
    const physics = this.ctx.physics;
    const ceiling = this.ceiling;

    // Damage living players (host/solo + co-op crowd if present).
    const crowd = this.o.crowd?.players();
    if (crowd && crowd.length > 0) {
      for (const c of crowd) this.damagePlayerIfExposed(c.player, center, radius, damage, source, physics, ceiling);
    } else if (this.ctx.player) {
      this.damagePlayerIfExposed(this.ctx.player, center, radius, damage, source, physics, ceiling);
    }

    // Also hurt exposed enemies caught in the blast (strikes don't spare their own men who stayed in the yard).
    if (this.ctx.enemies?.query) {
      const n = this.ctx.enemies.query(center, radius + 1.2, _enemyBuf) || 0;
      for (let i = 0; i < n; i++) {
        const e = _enemyBuf[i]!;
        if (!e.alive) continue;
        if (isUnderRoof(physics, e.position, ceiling)) continue;
        const dist = e.position.distanceTo(center);
        if (dist > radius) continue;
        const falloff = clamp(1 - (dist / radius) * 0.65, 0.35, 1);
        _vC.subVectors(e.position, center);
        if (_vC.lengthSq() < 1e-4) _vC.set(0, 1, 0);
        else _vC.normalize();
        this.ctx.enemies.applyDamage?.(e, {
          amount: Math.round(damage * 0.65 * falloff),
          type: 'explosive',
          point: e.position.clone(),
          dir: _vC.clone(),
          force: 10 * falloff,
          source,
        });
      }
    }
  }

  private damagePlayerIfExposed(
    player: PlayerSystem,
    center: THREE.Vector3,
    radius: number,
    damage: number,
    source: string,
    physics: PhysicsSystem | null | undefined,
    ceiling: number,
  ): void {
    if (!player.alive) return;

    // ABSOLUTE ROOF SAFETY: nobody under any roof or catwalk deck is EVER hurt by any strike!
    if (isUnderRoof(physics, player.position, ceiling)) {
      this.stats.roofBlockedHits++;
      return;
    }

    const eye = player.eye ?? _vA.set(player.position.x, player.position.y + 1.65, player.position.z);
    const near = closestOnBody(center, player.position, eye, _vA);
    const dist = near.distanceTo(center);
    if (dist > radius) return;

    // Horizontal solid-wall occlusion check between detonation and player.
    if (dist > 0.12 && physics?.raycast) {
      _heading.subVectors(near, center).divideScalar(dist);
      if (physics.raycast(center, _heading, dist - 0.1, CG.World)) {
        return;
      }
    }

    const falloff = clamp(1 - (dist / radius) * 0.65, 0.35, 1);
    const amount = Math.round(damage * falloff);
    if (amount <= 0) return;

    // Respect player Bulwark shield if active.
    if (this.ctx.shields?.list?.length && this.ctx.shields.clip(center, near, amount, _look)) {
      return;
    }

    this.stats.playerHits++;
    player.takeDamage({ amount, from: center.clone(), type: 'explosive', source });
  }

  private finishStrike(s: ActiveStrike): void {
    for (const r of s.rings) this.releaseRing(r);
    s.rings.length = 0;
    if (s.strip) {
      this.releaseStrip(s.strip);
      s.strip = null;
    }
    if (s.jet) {
      s.jet.dispose();
      s.jet = null;
    }
  }
}

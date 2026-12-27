/**
 * Stage 6A: Machine Rounds (Attack Helicopter & Strike Jets) for Endless Humans: Overtime.
 *
 * Strictly gated to Overtime rounds (`round >= 14`: machine rounds 14, 17, 23, 26, 29, ... plus
 * `sky.supportHelicopter` on ordinary rounds 22, 25, 28, ...). Never runs on rounds 1–10 or boss rounds.
 * Leaves a clean `TankMachineHandler` hook for Stage 7A (`kind: 'tank'` and the tank slot in `'combined'`).
 *
 * Reuses `EnemyChopper` (chin gun, rocket salvos, weak tail rotor & cockpit) and the real PBR jet rigs
 * (`buildVehicleModel('warthog' | 'harrier')` + `VehicleSystem` ExtraTarget / MissileTarget / RadarTarget),
 * without altering Rooftop, Badlands, Dogfight, or Foreclosure.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx, type ExplosionKind, type PhysicsSystem } from '../../../core/contracts';
import type { ExplosionSpec, MissileTarget, ProjectileSpec, VehicleRadarTarget } from '../../../core/gameplay';
import { clamp, damp, rand } from '../../../core/math';
import { ModelMaterials } from '../../../progression/modelkit';
import { buildVehicleModel, type VehicleModelRig } from '../../../vehicles/drive/models';
import { EXPLOSIONS } from '../../../weapons/data';
import { AI_JET_PROFILES, type AiJetKind } from '../../dogfight/aiJet';
import type { EnemyManager } from '../../EnemyManager';
import { EnemyChopper } from '../../vehicles/chopper';
import { CHOPPER } from '../../vehicles/data';
import type { ExtraTarget, VehicleSystem } from '../../vehicles/index';
import type { Outpost } from '../index';
import { Route, type RouteFinder } from '../routes';
import type { OvertimeHooks } from './loop';
import { approachFrom } from './marks';
import {
  COMBINED_STAGGER_SECONDS, FIRST_MINI_BOSS_ROUND, JET_PASS_GAP, MACHINES, MINI_BOSS_CLEAR_BONUS,
  type ApproachMark, type MachineKind, type OvertimeMarks, type OvertimeRound,
} from './plan';
import type { SkySlots } from './sky';

/** Seconds from round start to first attack helicopter spawn (requirement: <= 10 s). */
export const HELI_SPAWN_DELAY = 3.0;
/** Stagger between first and second helicopter on 2-helicopter rounds (e.g. R23). */
export const HELI_SECOND_STAGGER = 12.0;
/** Seconds from round start to first strike jet pass on pure jet rounds. */
export const JET_FIRST_PASS_DELAY = 3.5;
/** Attack helicopter fuel duration on station before flying home (150 s). */
export const HELI_FUEL_LIMIT = MACHINES.helicopter.leavesAfter ?? 150;
/** Strike jet maximum passes before departing on fuel (6 passes each). */
export const JET_MAX_PASSES = MACHINES.jet.passes ?? 6;
/** Strike jet small-map pass speed (m/s): keeps passes visible >= 2.5 s above >= 10 deg on both Kill House and Office. */
export const JET_PASS_SPEED = 36;
/** Half-length of each strike pass corridor from anchor (m). */
export const JET_PASS_HALF_LENGTH = 120;
/** Distance off-map for helicopter ingress / egress (m). */
export const HELI_APPROACH_DIST = 115;
/** Minimum horizontal distance (m) from any live player where a shot-down aircraft wreck may land (requirement: >= 8 m). */
export const SAFE_WRECK_PLAYER_DIST = 8.5;
/** Minimum horizontal clearance (m) from spawn gates so wrecks never plug gate mouths. */
export const SAFE_WRECK_GATE_DIST = 8.5;
/** Minimum spacing (m) between placed aircraft wrecks inside the arena to avoid chokepoint walls. */
export const SAFE_WRECK_SPACING = 5.5;
/** Minimum unobstructed visibility duration (s) per jet pass from map center. */
export const MIN_PASS_VISIBLE_S = 2.5;
/** Minimum elevation angle (degrees above horizon) for visible strike jet passes. */
export const MIN_PASS_ELEV_DEG = 10;
/** Score awarded when a strike jet is shot down (0 when it departs on fuel). */
export const JET_DOWN_SCORE = MINI_BOSS_CLEAR_BONUS;

const JET_PAINT_RADIUS = 8.2;
const JET_PARKED_Y = -1e4;
const JET_KINDS: readonly AiJetKind[] = ['warthog', 'harrier'];
const HELI_WRECK_HALF_W = CHOPPER.halfWidth;
const HELI_WRECK_HALF_L = CHOPPER.halfLength;

const _v = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const _v2 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

const JET_ROCKET: ProjectileSpec = {
  origin: _pos,
  velocity: _vel,
  kind: 'rocket',
  team: 'enemy',
  damage: 34,
  source: 'overtime_jet_rocket',
  explosion: { radius: 4.5, damage: 34, kind: 'enemy' },
  trail: 'smoke',
  lifetime: 4,
};

/** Clean plug-in interface for Stage 7A (Tank Drop) on round 20 and combined-arms rounds (R29+). */
export interface TankMachineHandler {
  /** Called when a machine round schedules `count` tank(s), staggered by `delaySeconds`. */
  schedule(count: number, round: OvertimeRound, marks: OvertimeMarks | null, delaySeconds: number): void;
  /** True while any scheduled or live tank still holds the round from clearing. */
  holdsClear(): boolean;
  /** Frame tick while Overtime runs. */
  update(dt: number): void;
  /** True if at least one tank was destroyed this round (counts toward machine clear bonus). */
  anyDowned?(): boolean;
  /** Clear state on run reset. */
  reset(): void;
}

export interface JetPassPlan {
  readonly approachId: string;
  readonly start: THREE.Vector3;
  readonly anchor: THREE.Vector3;
  readonly end: THREE.Vector3;
  readonly dir: THREE.Vector3;
  readonly yaw: number;
  readonly altitude: number;
  readonly speed: number;
  readonly duration: number;
}

export interface PassVisibilityReport {
  readonly visibleSeconds: number;
  readonly minElevationDeg: number;
  readonly maxElevationDeg: number;
  readonly minRange: number;
}

/** Computes the open-sky horizontal centroid of a map's `OvertimeMarks` (never hard-coded map coordinates). */
export function marksCenter(marks: OvertimeMarks | null): THREE.Vector3 {
  if (!marks) return new THREE.Vector3(0, 0, 0);
  const src = marks.hover.length > 0 ? marks.hover : marks.drop;
  if (src.length === 0) return new THREE.Vector3(0, 0, 0);
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < src.length; i++) {
    sx += src[i]!.x;
    sz += src[i]!.z;
  }
  return new THREE.Vector3(sx / src.length, 0, sz / src.length);
}

/**
 * Builds a small-map strike pass strictly from `marks.approaches` and `marks.ceiling`, centered near
 * `focus` (typically the player's position or map open center). If `physics` is provided, checks the
 * pass altitude line against tall map obstacles (like the Office tower) and shifts laterally to stay clear.
 */
export function buildJetPassPlan(
  marks: OvertimeMarks | null,
  approachIndex: number,
  focus: THREE.Vector3,
  physics?: Pick<PhysicsSystem, 'raycast'> | null,
  speed = JET_PASS_SPEED,
): JetPassPlan {
  const approaches = marks?.approaches;
  const ap: ApproachMark = approaches && approaches.length > 0
    ? approaches[((approachIndex % approaches.length) + approaches.length) % approaches.length]!
    : { id: 'default-n', yaw: 0, altitude: 28 };
  const ceiling = marks?.ceiling ?? 33;
  // Fly at the approach's marked altitude, capped safely below the sky ceiling and high enough for >= 10 deg sightlines.
  const altitude = Math.min(ceiling - 1.5, Math.max(ap.altitude, 28));
  // Travel vector for camera yaw convention (yaw 0 travels along -Z, matching marks.ts `approachFrom`).
  const dir = new THREE.Vector3(-Math.sin(ap.yaw), 0, -Math.cos(ap.yaw)).normalize();
  const right = new THREE.Vector3(-dir.z, 0, dir.x);

  const anchor = new THREE.Vector3(focus.x, altitude, focus.z);
  const halfLen = JET_PASS_HALF_LENGTH;

  // Verify the pass line at `altitude` is clear of any tall superstructure (e.g., Office's 60 m tower).
  if (physics && typeof physics.raycast === 'function') {
    const offsets = [0, 14, -14, 26, -26, 38, -38];
    const probeStart = new THREE.Vector3();
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i]!;
      const cx = focus.x + right.x * off;
      const cz = focus.z + right.z * off;
      probeStart.set(cx - dir.x * halfLen, altitude, cz - dir.z * halfLen);
      const blocked = physics.raycast(probeStart, dir, halfLen * 2, CG.World | CG.Air);
      if (!blocked) {
        anchor.set(cx, altitude, cz);
        break;
      }
    }
  }

  const start = anchor.clone().addScaledVector(dir, -halfLen);
  const end = anchor.clone().addScaledVector(dir, halfLen);
  const modelYaw = Math.atan2(dir.x, dir.z);
  const duration = (halfLen * 2) / Math.max(1, speed);
  return { approachId: ap.id, start, anchor, end, dir, yaw: modelYaw, altitude, speed, duration };
}

/**
 * Evaluates a `JetPassPlan` from `eye` against real physics geometry (`CG.World | CG.Air`),
 * measuring total unobstructed time while at least `MIN_PASS_ELEV_DEG` (10 deg) above the horizon.
 */
export function measurePassVisibility(
  plan: JetPassPlan,
  eye: THREE.Vector3,
  physics: Pick<PhysicsSystem, 'raycast'>,
  step = 0.05,
  paintRadius = JET_PAINT_RADIUS,
): PassVisibilityReport {
  let visibleSeconds = 0;
  let minElev = Infinity;
  let maxElev = -Infinity;
  let minRange = Infinity;
  const sample = new THREE.Vector3();
  const to = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let t = 0; t <= plan.duration; t += step) {
    const frac = clamp(t / plan.duration, 0, 1);
    sample.lerpVectors(plan.start, plan.end, frac);
    to.subVectors(sample, eye);
    const dist = to.length();
    if (dist < 0.01) continue;
    const horiz = Math.hypot(to.x, to.z);
    const elevDeg = (Math.atan2(to.y, Math.max(0.001, horiz)) * 180) / Math.PI;
    dir.copy(to).divideScalar(dist);
    const hit = physics.raycast(eye, dir, dist, CG.World | CG.Air);
    const clear = !hit || hit.distance >= dist - paintRadius;
    if (clear && elevDeg >= MIN_PASS_ELEV_DEG) {
      visibleSeconds += step;
      if (elevDeg < minElev) minElev = elevDeg;
      if (elevDeg > maxElev) maxElev = elevDeg;
      if (dist < minRange) minRange = dist;
    }
  }
  return {
    visibleSeconds,
    minElevationDeg: Number.isFinite(minElev) ? minElev : 0,
    maxElevationDeg: Number.isFinite(maxElev) ? maxElev : 0,
    minRange: Number.isFinite(minRange) ? minRange : Infinity,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Safe Wrecks: never within 8 m of any player, never seals any spawn gate's walking path even after 14 wrecks.
// ---------------------------------------------------------------------------------------------------------------------------

export interface WreckSafetyContext {
  readonly marks: OvertimeMarks | null;
  readonly bounds: { min: THREE.Vector3; max: THREE.Vector3 };
  readonly gates: readonly THREE.Vector3[];
  readonly center: THREE.Vector3;
  readonly groundAt: (x: number, z: number) => number;
  readonly routes: RouteFinder | null;
  readonly existingWrecks: () => readonly { x: number; z: number }[];
}

const _routeScratch = new Route();

/**
 * Pure check: returns true if closing a wreck footprint at `(x, z)` still leaves a valid walking path
 * from every spawn gate in `gates` to `center` on `routes`. Always restores the closed cells afterward.
 */
export function preservesWalkingRoutes(
  routes: RouteFinder | null,
  gates: readonly THREE.Vector3[],
  center: THREE.Vector3,
  x: number,
  z: number,
  yaw = 0,
  halfWidth = HELI_WRECK_HALF_W,
  halfLength = HELI_WRECK_HALF_L,
): boolean {
  if (!routes || !routes.ready || gates.length === 0) return true;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const toggle = (shut: boolean): void => {
    for (let across = 1 - halfWidth; across < halfWidth; across += 2) {
      routes.setClosed(x + c * across, z - s * across, c, -s, halfLength * 2, shut);
    }
  };
  toggle(true);
  let ok = true;
  for (let i = 0; i < gates.length; i++) {
    const g = gates[i]!;
    if (!routes.find(g, center, _routeScratch)) {
      ok = false;
      break;
    }
  }
  toggle(false);
  return ok;
}

/**
 * Resolves a guaranteed-safe landing coordinate `(x, y, z)` for a shot-down Overtime aircraft wreck:
 *  1. Horizontally `>= SAFE_WRECK_PLAYER_DIST` (8.5 m > 8 m) from EVERY live player.
 *  2. Horizontally `>= SAFE_WRECK_GATE_DIST` from every spawn gate.
 *  3. Spaced away from already-placed wrecks so wrecks cannot form an impassable wall.
 *  4. Verified against `RouteFinder` (when available) so every spawn gate retains a valid walking route
 *     to map center even after 14 wrecks. Falls back to clean off-perimeter crash zones outside the wall.
 */
export function pickSafeWreckSpot(
  proposed: THREE.Vector3,
  players: readonly THREE.Vector3[],
  safety: WreckSafetyContext,
  out: THREE.Vector3,
): THREE.Vector3 {
  const existing = safety.existingWrecks();
  const { bounds, gates, center, marks, routes } = safety;

  const isPlayerSafe = (x: number, z: number): boolean => {
    for (let i = 0; i < players.length; i++) {
      const p = players[i]!;
      if (Math.hypot(x - p.x, z - p.z) < SAFE_WRECK_PLAYER_DIST) return false;
    }
    return true;
  };

  const isGateSafe = (x: number, z: number): boolean => {
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i]!;
      if (Math.hypot(x - g.x, z - g.z) < SAFE_WRECK_GATE_DIST) return false;
    }
    return true;
  };

  const isSpaced = (x: number, z: number): boolean => {
    for (let i = 0; i < existing.length; i++) {
      const w = existing[i]!;
      if (Math.hypot(x - w.x, z - w.z) < SAFE_WRECK_SPACING) return false;
    }
    return true;
  };

  const insideBounds = (x: number, z: number): boolean =>
    x >= bounds.min.x + 3 && x <= bounds.max.x - 3 && z >= bounds.min.z + 3 && z <= bounds.max.z - 3;

  const validInArena = (x: number, z: number): boolean =>
    insideBounds(x, z) &&
    isPlayerSafe(x, z) &&
    isGateSafe(x, z) &&
    isSpaced(x, z) &&
    preservesWalkingRoutes(routes, gates, center, x, z);

  // 1. Keep the proposed spot if it already satisfies all safety & route-preservation invariants.
  if (validInArena(proposed.x, proposed.z)) {
    return out.set(proposed.x, safety.groundAt(proposed.x, proposed.z), proposed.z);
  }

  // 2. Gather arena candidates from map marks + local offsets around `proposed`, sorted by distance from `proposed`.
  const candidates: { x: number; z: number; d2: number }[] = [];
  const addCand = (x: number, z: number): void => {
    const dx = x - proposed.x;
    const dz = z - proposed.z;
    candidates.push({ x, z, d2: dx * dx + dz * dz });
  };
  for (const r of [10, 15, 22]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      addCand(proposed.x + Math.cos(a) * r, proposed.z + Math.sin(a) * r);
    }
  }
  if (marks) {
    for (const m of marks.hover) addCand(m.x, m.z);
    for (const m of marks.drop) addCand(m.x, m.z);
    for (const m of marks.mechPads) addCand(m.x, m.z);
    for (const m of marks.pads) addCand(m.x, m.z);
  }
  candidates.sort((a, b) => a.d2 - b.d2);

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    if (validInArena(c.x, c.z)) {
      return out.set(c.x, safety.groundAt(c.x, c.z), c.z);
    }
  }

  // 3. Guaranteed off-perimeter fallback: crashes cleanly just beyond the outer perimeter wall
  // (flaming wreck + smoke column outside the fence, never within 8 m of any player and zero interior blockage).
  const cx = (bounds.min.x + bounds.max.x) * 0.5;
  const cz = (bounds.min.z + bounds.max.z) * 0.5;
  const rx = Math.max(20, (bounds.max.x - bounds.min.x) * 0.5 + 14);
  const rz = Math.max(20, (bounds.max.z - bounds.min.z) * 0.5 + 14);
  const baseAngle = Math.atan2(proposed.z - cz, proposed.x - cx);
  for (let ring = 0; ring < 3; ring++) {
    const pad = ring * 10;
    for (let i = 0; i < 16; i++) {
      const a = baseAngle + (i / 16) * Math.PI * 2;
      const ox = cx + Math.cos(a) * (rx + pad);
      const oz = cz + Math.sin(a) * (rz + pad);
      if (isPlayerSafe(ox, oz) && isGateSafe(ox, oz) && isSpaced(ox, oz)) {
        return out.set(ox, Math.max(0, bounds.min.y), oz);
      }
    }
  }
  // Final unreachable-in-practice safeguard far outside the perimeter.
  const fx = cx + Math.cos(baseAngle) * (rx + 36);
  const fz = cz + Math.sin(baseAngle) * (rz + 36);
  return out.set(fx, Math.max(0, bounds.min.y), fz);
}

/** Smoothly pushes a falling helicopter's horizontal drift away from any player within 12 m. */
export function steerCrashAwayFromPlayers(
  at: THREE.Vector3,
  drift: THREE.Vector3,
  players: readonly THREE.Vector3[],
  dt: number,
): void {
  const avoidRadius = SAFE_WRECK_PLAYER_DIST + 4;
  for (let i = 0; i < players.length; i++) {
    const p = players[i]!;
    const dx = at.x - p.x;
    const dz = at.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d >= avoidRadius) continue;
    const nx = d > 0.05 ? dx / d : 1;
    const nz = d > 0.05 ? dz / d : 0;
    const push = (avoidRadius - d) * 2.4;
    drift.x += nx * push * dt;
    drift.z += nz * push * dt;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// OvertimeStrikeJet: small-map pass-flying combat jet reusing real PBR jet rigs + VehicleSystem ExtraTarget/MissileTarget
// ---------------------------------------------------------------------------------------------------------------------------

export type StrikeJetPhase = 'holding' | 'pass' | 'downed' | 'departed';

interface DebrisChunk {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  floorY: number;
  life: number;
  /** The engine and what is round it: the piece that goes through a roof, on a map with one to lose. */
  heavy: boolean;
}

let nextOtMachineId = 100_000;

export class OvertimeStrikeJet implements ExtraTarget, MissileTarget {
  readonly uid: number;
  readonly kind: AiJetKind;
  readonly name: string;
  readonly position = new THREE.Vector3();
  readonly center = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly aimLift = 0;
  readonly paintRadius = JET_PAINT_RADIUS;

  alive = true;
  health: number;
  readonly maxHealth: number;
  phase: StrikeJetPhase = 'holding';
  passesCompleted = 0;
  readonly maxPasses: number;
  currentPlan: JetPassPlan | null = null;

  private passTime = 0;
  private strafeCd = 0;
  private strafeWalk = 14;
  private rocketFiredThisPass = false;
  private readonly lastSeen = new THREE.Vector3();
  private readonly rig: VehicleModelRig | null;
  private collider: RAPIER.Collider | null = null;
  private readonly meshes: THREE.Object3D[] = [];
  private readonly debris: DebrisChunk[] = [];
  private readonly remoteMode: boolean;
  private readonly onRemoteHit: ((jet: OvertimeStrikeJet, point: THREE.Vector3, amount: number, source: string, direct: boolean) => void) | null;
  private disposed = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly vehicles: VehicleSystem,
    materials: ModelMaterials | null,
    kind: AiJetKind,
    maxPasses: number,
    private readonly onDowned: (jet: OvertimeStrikeJet, crashPoint: THREE.Vector3, source: string, airPos?: THREE.Vector3) => void,
    private readonly onPassFinished: (jet: OvertimeStrikeJet) => void,
    private readonly resolveCrash: (at: THREE.Vector3, out: THREE.Vector3) => THREE.Vector3,
    opts?: {
      uidOverride?: number;
      remoteMode?: boolean;
      onRemoteHit?: (jet: OvertimeStrikeJet, point: THREE.Vector3, amount: number, source: string, direct: boolean) => void;
    },
  ) {
    this.uid = opts?.uidOverride ?? nextOtMachineId++;
    this.remoteMode = opts?.remoteMode === true;
    this.onRemoteHit = opts?.onRemoteHit ?? null;
    this.kind = kind;
    const profile = AI_JET_PROFILES[kind];
    this.name = profile.name;
    this.maxHealth = kind === 'warthog' ? 300 : 240;
    this.health = this.maxHealth;
    this.maxPasses = maxPasses;

    if (materials && ctx.render?.scene) {
      this.rig = buildVehicleModel(kind, materials);
      if (this.rig.landingGear) this.rig.landingGear.visible = false;
      if (this.rig.resupplyRing) this.rig.resupplyRing.visible = false;
      this.rig.root.visible = false;
      this.rig.root.position.set(0, JET_PARKED_Y, 0);
      ctx.render.scene.add(this.rig.root);
      this.rig.root.traverse(o => {
        if ((o as THREE.Mesh).isMesh) this.meshes.push(o);
      });
    } else {
      this.rig = null;
    }

    if (ctx.physics?.addStaticBox) {
      const [hx, hy, hz] = profile.hitboxHalf;
      this.collider = ctx.physics.addStaticBox(
        _v.set(0, JET_PARKED_Y, 0),
        _v2.set(hx, hy, hz),
        null,
        'metal',
      );
    }

    this.position.set(0, JET_PARKED_Y, 0);
    this.center.copy(this.position);
    this.vehicles.addExtra(this);
  }

  /** Seconds elapsed in the current strike pass (used for Stage 6N co-op catch-up). */
  get passElapsed(): number {
    return this.passTime;
  }

  /** Advances or reconciles pass progress on a co-op guest mirror. */
  setPassTime(seconds: number): void {
    const plan = this.currentPlan;
    if (!plan || this.phase !== 'pass') return;
    this.passTime = clamp(seconds, 0, plan.duration);
    const frac = this.passTime / Math.max(0.01, plan.duration);
    this.position.lerpVectors(plan.start, plan.end, frac);
    const climbOffset = frac < 0.2 ? (0.2 - frac) * 18 : frac > 0.72 ? (frac - 0.72) * 26 : 0;
    this.position.y = plan.altitude + climbOffset;
    this.center.copy(this.position);
    this.velocity.copy(plan.dir).multiplyScalar(plan.speed);
    this.syncTransform(frac);
  }

  /** Starts a new strike pass along `plan`. */
  startPass(plan: JetPassPlan, focusTarget: THREE.Vector3): void {
    if (!this.alive || this.phase === 'downed' || this.phase === 'departed') return;
    this.currentPlan = plan;
    this.phase = 'pass';
    this.passTime = 0;
    this.strafeCd = 0.25;
    this.strafeWalk = 14;
    this.rocketFiredThisPass = false;
    this.lastSeen.copy(focusTarget);
    this.position.copy(plan.start);
    this.center.copy(plan.start);
    this.velocity.copy(plan.dir).multiplyScalar(plan.speed);
    if (this.rig) this.rig.root.visible = true;
    this.syncTransform(0);
  }

  /** Marks this jet as departed on fuel after completing its passes (pays 0 score). */
  depart(): void {
    if (this.phase === 'departed' || this.phase === 'downed') return;
    this.phase = 'departed';
    this.alive = false;
    this.currentPlan = null;
    this.park();
    this.dispose();
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    this.updateDebris(dt);
    if (!this.alive || this.phase !== 'pass' || !this.currentPlan) return;

    const plan = this.currentPlan;
    this.passTime += dt;
    const frac = this.passTime / plan.duration;
    if (frac >= 1) {
      this.passesCompleted++;
      this.currentPlan = null;
      this.phase = 'holding';
      this.park();
      if (!this.remoteMode) this.onPassFinished(this);
      return;
    }

    // Smooth pass trajectory: slight shallow dive on ingress, level over target, gentle pull-up on exit.
    this.position.lerpVectors(plan.start, plan.end, frac);
    const climbOffset = frac < 0.2 ? (0.2 - frac) * 18 : frac > 0.72 ? (frac - 0.72) * 26 : 0;
    this.position.y = plan.altitude + climbOffset;
    this.center.copy(this.position);
    this.velocity.copy(plan.dir).multiplyScalar(plan.speed);

    this.syncTransform(frac);
    if (!this.remoteMode) this.attackWindow(dt, frac, playerPos);
  }

  private attackWindow(dt: number, frac: number, playerPos: THREE.Vector3): void {
    // Engage during the central approach window (before passing directly overhead) with walking tracers.
    if (frac < 0.22 || frac > 0.56) return;
    this.lastSeen.lerp(playerPos, clamp(dt * 2.2, 0, 1));
    this.strafeWalk = Math.max(0, this.strafeWalk - 9.5 * dt);
    this.strafeCd -= dt;
    if (this.strafeCd <= 0) {
      this.strafeCd = 0.16;
      const { combat, audio } = this.ctx;
      _pos.copy(this.position).addScaledVector(this.currentPlan!.dir, 4.5);
      _pos.y -= 0.7;
      _v.copy(this.lastSeen);
      _v.y += 1.0;
      _v.addScaledVector(this.currentPlan!.dir, -this.strafeWalk);
      _dir.subVectors(_v, _pos).normalize();
      _dir.x += rand(-0.028, 0.028);
      _dir.y += rand(-0.02, 0.02);
      _dir.z += rand(-0.028, 0.028);
      _dir.normalize();
      combat.fireRay(_pos, _dir, {
        damage: 6,
        source: 'overtime_jet_gun',
        team: 'enemy',
        maxDistance: 160,
        tracer: 'enemy',
        shooter: this,
      });
      audio.play('gunship_gun', { position: _pos, volume: 0.45, pitch: 1.2 });
    }

    // Fire one strike rocket on alternate passes as it lines up.
    if (!this.rocketFiredThisPass && frac >= 0.34 && this.passesCompleted % 2 === 1) {
      this.rocketFiredThisPass = true;
      _pos.copy(this.position).addScaledVector(this.currentPlan!.dir, 3.5);
      _pos.y -= 1.0;
      _v.copy(this.lastSeen).addScaledVector(this.currentPlan!.dir, -4);
      _vel.subVectors(_v, _pos).normalize().multiplyScalar(58);
      JET_ROCKET.shooter = this;
      this.ctx.combat.spawnProjectile(JET_ROCKET);
      this.ctx.audio.play('enemy_rocket_fire', { position: _pos, volume: 0.6 });
    }
  }

  private syncTransform(frac: number): void {
    const plan = this.currentPlan;
    if (!plan) return;
    const pitch = frac < 0.2 ? 0.08 : frac > 0.72 ? -0.14 : 0;
    const roll = frac < 0.18 ? 0.22 : frac > 0.75 ? -0.26 : 0;
    if (this.rig) {
      this.rig.root.position.copy(this.position);
      this.rig.root.rotation.set(pitch, plan.yaw, roll, 'YXZ');
      for (const g of this.rig.boostGlow) {
        g.visible = this.alive;
        g.scale.set(1, 1, 1.15);
      }
    }
    if (this.collider) {
      _euler.set(pitch, plan.yaw, roll, 'YXZ');
      _quat.setFromEuler(_euler);
      this.collider.setTranslation(this.position);
      this.collider.setRotation(_quat);
    }
  }

  private park(): void {
    this.position.set(0, JET_PARKED_Y, 0);
    this.center.copy(this.position);
    this.velocity.set(0, 0, 0);
    if (this.rig) {
      this.rig.root.visible = false;
      this.rig.root.position.copy(this.position);
    }
    if (this.collider) {
      this.collider.setTranslation(this.position);
    }
  }

  // ---- ExtraTarget & MissileTarget ------------------------------------------------------------

  paintable(out: MissileTarget[]): void {
    if (this.alive && this.phase === 'pass') out.push(this);
  }

  radarTargets(out: VehicleRadarTarget[]): void {
    if (!this.alive || this.phase !== 'pass') return;
    out.push({
      id: this.uid,
      kind: 'chopper',
      label: this.name,
      position: this.center.clone(),
      velocity: this.velocity.clone(),
      airborne: true,
    });
  }

  highlightMeshes(out: THREE.Object3D[]): void {
    if (!this.alive || this.phase !== 'pass') return;
    for (let i = 0; i < this.meshes.length; i++) out.push(this.meshes[i]!);
  }

  shot(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, source: string): boolean {
    if (!this.alive || this.phase !== 'pass' || !this.collider || collider.handle !== this.collider.handle) return false;
    if (this.remoteMode) {
      this.ctx.fx.sparks(point, _up, 14, 0xffc864);
      this.ctx.hud.hitMarker('body');
      this.ctx.audio.play('hit_marker');
      this.onRemoteHit?.(this, point, amount, source, false);
      return true;
    }
    this.applyDamage(amount, source, point);
    return true;
  }

  direct(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, _kind: ExplosionKind, source: string): boolean {
    if (!this.alive || this.phase !== 'pass' || !this.collider || collider.handle !== this.collider.handle) return false;
    if (this.remoteMode) {
      this.ctx.fx.sparks(point, _up, 18, 0xffc864);
      this.ctx.hud.hitMarker('body');
      this.ctx.audio.play('hit_marker');
      this.onRemoteHit?.(this, point, amount, source, true);
      return true;
    }
    // Direct missile/rocket hit hits hard so a Quiver lock-on reliably brings down a strike jet.
    this.applyDamage(Math.max(amount * 1.4, this.maxHealth), source, point);
    return true;
  }

  blast(center: THREE.Vector3, spec: ExplosionSpec): number {
    if (this.remoteMode) return 0;
    if (!this.alive || this.phase !== 'pass') return 0;
    const dist = this.position.distanceTo(center);
    const reach = spec.radius + this.paintRadius;
    if (dist > reach) return 0;
    const def = EXPLOSIONS[spec.kind];
    const falloff = clamp(1 - (dist / Math.max(0.5, reach)) * (1 - def.edgeDamage), 0.25, 1);
    const amt = spec.instakill ? this.maxHealth : spec.damage * falloff * (spec.kind === 'rocket' ? 1.5 : 1);
    this.applyDamage(amt, spec.source, center);
    return 1;
  }

  /** Applies damage directly (also usable in headless tests without collider rays). */
  applyDamage(amount: number, source: string, point?: THREE.Vector3): void {
    if (!this.alive || amount <= 0) return;
    const hitPt = point ?? this.position;
    if (this.remoteMode) {
      this.ctx.fx.sparks(hitPt, _up, 14, 0xffc864);
      this.ctx.hud.hitMarker('body');
      this.ctx.audio.play('hit_marker');
      this.onRemoteHit?.(this, hitPt, amount, source, false);
      return;
    }
    this.health -= amount;
    this.ctx.fx.sparks(hitPt, _up, 14, 0xffc864);
    const killed = this.health <= 0;
    this.ctx.hud.hitMarker(killed ? 'kill' : 'body');
    this.ctx.audio.play(killed ? 'hit_marker_kill' : 'hit_marker');
    if (killed) this.shootDown(source);
  }

  /** Co-op guest: plays the host-authoritative airburst and safe debris crash at exact host coordinates. */
  remoteDown(airPos: THREE.Vector3, safeSpot: THREE.Vector3): void {
    if (this.phase === 'downed') return;
    this.alive = false;
    this.health = 0;
    this.phase = 'downed';
    this.currentPlan = null;
    this.vehicles.airburst(airPos);
    this.spawnSafeDebris(airPos, safeSpot);
    this.park();
    this.removeColliderAndExtra();
    this.ctx.hud.feed(`${this.name} SHOT DOWN`, '#ff7a30');
  }

  private shootDown(source: string): void {
    const airPos = this.position.clone();
    this.alive = false;
    this.phase = 'downed';
    this.currentPlan = null;
    this.vehicles.airburst(airPos);
    const safeSpot = this.resolveCrash(airPos, new THREE.Vector3());
    this.spawnSafeDebris(airPos, safeSpot, true);
    this.park();
    this.removeColliderAndExtra();
    if (source.length > 0) {
      this.ctx.progression?.award?.(JET_DOWN_SCORE, this.name, airPos);
      this.ctx.hud.feed(`${this.name} SHOT DOWN`, '#ff7a30');
    }
    this.onDowned(this, safeSpot, source, airPos);
  }

  private spawnSafeDebris(from: THREE.Vector3, safeSpot: THREE.Vector3, real = false): void {
    const { fx, render } = this.ctx;
    fx.smoke(safeSpot, '#282420', 3.2, 5.5);
    render.decals?.add?.('scorch', safeSpot, _up, 7.5, rand(0, Math.PI * 2));
    if (!render?.scene) return;
    const mat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.9, metalness: 0.35 });
    const sizes: readonly [number, number, number][] = [
      [2.6, 0.35, 1.1],
      [1.2, 0.55, 2.8],
      [1.8, 0.25, 0.9],
    ];
    const fallTime = Math.max(0.8, Math.sqrt((2 * Math.max(2, from.y - safeSpot.y)) / 18));
    for (let i = 0; i < sizes.length; i++) {
      const [sx, sy, sz] = sizes[i]!;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      mesh.position.copy(from);
      render.scene.add(mesh);
      fx.attachEmitter(mesh, 'fireTrail', new THREE.Vector3(0, 0, 0), 4.5);
      // Aim ballistic arc directly toward the verified safe landing spot so debris lands clear of players & gates.
      const vx = (safeSpot.x + rand(-1.5, 1.5) - from.x) / fallTime;
      const vz = (safeSpot.z + rand(-1.5, 1.5) - from.z) / fallTime;
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(vx, rand(1, 3.5), vz),
        spin: new THREE.Vector3(rand(-7, 7), rand(-7, 7), rand(-7, 7)),
        floorY: safeSpot.y + sy * 0.5,
        life: 14,
        heavy: i === 0 && real,
      });
    }
  }

  private updateDebris(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]!;
      d.life -= dt;
      if (this.vehicles.framed) d.floorY = this.vehicles.groundUnder(d.mesh.position) + 0.2;
      if (d.mesh.position.y > d.floorY) {
        d.vel.y -= 18 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.spin.x * dt;
        d.mesh.rotation.y += d.spin.y * dt;
        d.mesh.rotation.z += d.spin.z * dt;
        if (d.mesh.position.y <= d.floorY) {
          d.mesh.position.y = d.floorY;
          if (d.heavy && this.vehicles.framed) {
            d.heavy = false;
            this.ctx.combat.explode(d.mesh.position, {
              radius: 0, damage: 0, kind: 'barrel', source: 'vehicle_blast', team: 'player', worldObject: true,
              crash: { point: d.mesh.position.clone(), velocity: d.vel.clone(), size: 'chopper', force: 1 },
            });
          }
          d.vel.set(0, 0, 0);
          d.spin.set(0, 0, 0);
          this.ctx.fx.dust(d.mesh.position, _up, 3.2);
          this.ctx.audio.play('wreck_land', { position: d.mesh.position, volume: 0.7 });
        }
      }
      if (d.life <= 0) {
        d.mesh.removeFromParent();
        d.mesh.geometry.dispose();
        this.debris.splice(i, 1);
      }
    }
  }

  private removeColliderAndExtra(): void {
    this.vehicles.removeExtra(this);
    if (this.collider) {
      this.ctx.physics?.world?.removeCollider?.(this.collider, true);
      this.collider = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.alive = false;
    this.removeColliderAndExtra();
    if (this.rig) {
      this.rig.root.visible = false;
      this.rig.root.removeFromParent();
    }
    for (const d of this.debris) {
      d.mesh.removeFromParent();
      d.mesh.geometry.dispose();
    }
    this.debris.length = 0;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// OvertimeMachines: OvertimeHooks controller managing Attack Helicopters, Strike Jets, Combined Arms, and 7A Tank hook
// ---------------------------------------------------------------------------------------------------------------------------

interface ScheduledHeli {
  id: number;
  spawnAt: number;
  support: boolean;
  spawned: boolean;
  chopper: EnemyChopper | null;
  onStationFor: number;
  state: 'scheduled' | 'inbound' | 'engaged' | 'leaving' | 'gone' | 'downed';
  tailLostAnnounced: boolean;
}

interface ScheduledJetWing {
  count: number;
  launchAt: number;
  launched: boolean;
  jets: OvertimeStrikeJet[];
  nextPassIn: number;
  turnIndex: number;
  approachIndex: number;
}

export interface MachineRoundStats {
  scheduledHelicopters: number;
  scheduledJets: number;
  scheduledTanks: number;
  downedHelicopters: number;
  departedHelicopters: number;
  downedJets: number;
  departedJets: number;
  crashSites: THREE.Vector3[];
}

const freshMachineStats = (): MachineRoundStats => ({
  scheduledHelicopters: 0,
  scheduledJets: 0,
  scheduledTanks: 0,
  downedHelicopters: 0,
  departedHelicopters: 0,
  downedJets: 0,
  departedJets: 0,
  crashSites: [],
});

export interface HeliNetState {
  readonly id: number;
  readonly state: 'inbound' | 'engaged' | 'leaving' | 'gone' | 'downed' | 'tailLost';
  readonly support: boolean;
}

export class OvertimeMachines implements OvertimeHooks {
  stats: MachineRoundStats = freshMachineStats();

  /** Stage 6N co-op host hooks (wired by `src/net/world/overtimeMachines.ts`). */
  onJetPass: ((jet: OvertimeStrikeJet, plan: JetPassPlan) => void) | null = null;
  onJetDown: ((jet: OvertimeStrikeJet, airPos: THREE.Vector3, safeSpot: THREE.Vector3) => void) | null = null;
  onJetDepart: ((jet: OvertimeStrikeJet, rtb: boolean) => void) | null = null;
  onHeliEvent: ((ev: HeliNetState) => void) | null = null;

  private activeRound: OvertimeRound | null = null;
  private roundTime = 0;
  private helis: ScheduledHeli[] = [];
  private wing: ScheduledJetWing | null = null;
  private tankHandler: TankMachineHandler | null = null;
  private materials: ModelMaterials | null = null;
  private readonly crashRecord: { x: number; z: number }[] = [];
  private readonly roll: () => number;

  constructor(
    private readonly ctx: Ctx,
    private readonly o: Outpost,
    private readonly manager: EnemyManager,
    private readonly sky: SkySlots,
    private readonly getMarks: () => OvertimeMarks | null,
    roll: () => number = Math.random,
  ) {
    this.roll = roll;
  }

  /** Plugs Stage 7A's tank drop handler into machine rounds (R20 and combined-arms R29+). */
  setTankHandler(handler: TankMachineHandler | null): void {
    this.tankHandler = handler;
  }

  /** Currently live Overtime attack helicopters (for tests, HUD/audio, and visual review). */
  get liveHelicopters(): readonly EnemyChopper[] {
    const out: EnemyChopper[] = [];
    for (const h of this.helis) if (h.chopper && h.chopper.alive && !h.chopper.retired) out.push(h.chopper);
    return out;
  }

  /** Currently managed Overtime strike jets (active or holding between passes). */
  get liveJets(): readonly OvertimeStrikeJet[] {
    if (!this.wing) return [];
    return this.wing.jets.filter(j => j.alive && j.phase !== 'departed' && j.phase !== 'downed');
  }

  /** Stage 6N catch-up: all strike jets currently flying a pass. */
  getActiveJetPasses(): { jet: OvertimeStrikeJet; plan: JetPassPlan; age: number }[] {
    if (!this.wing) return [];
    const out: { jet: OvertimeStrikeJet; plan: JetPassPlan; age: number }[] = [];
    for (const jet of this.wing.jets) {
      if (jet.alive && jet.phase === 'pass' && jet.currentPlan) {
        out.push({ jet, plan: jet.currentPlan, age: jet.passElapsed });
      }
    }
    return out;
  }

  /** Stage 6N catch-up: current state of all spawned Overtime helicopters. */
  getHeliStates(): HeliNetState[] {
    const out: HeliNetState[] = [];
    for (const h of this.helis) {
      if (!h.spawned || h.state === 'scheduled') continue;
      out.push({ id: h.id, state: h.state, support: h.support });
      if (h.tailLostAnnounced && h.state !== 'gone' && h.state !== 'downed') {
        out.push({ id: h.id, state: 'tailLost', support: h.support });
      }
    }
    return out;
  }

  /** Stage 6N host-authoritative damage applied from a guest hitting a replicated Overtime strike jet. */
  applyRemoteJetHit(uid: number, point: THREE.Vector3, amount: number, source: string, direct = false): { hit: boolean; alive: boolean; hp: number } {
    if (!this.wing) return { hit: false, alive: false, hp: 0 };
    const jet = this.wing.jets.find(j => j.uid === uid);
    if (!jet || !jet.alive || jet.phase !== 'pass') return { hit: false, alive: false, hp: 0 };
    const dmg = direct ? Math.max(amount * 1.4, jet.maxHealth) : amount;
    jet.applyDamage(dmg, source, point);
    return { hit: true, alive: jet.alive, hp: Math.max(0, Math.round(jet.health)) };
  }

  /** True if at least one mini-boss machine was shot down this round. */
  get anyDowned(): boolean {
    if (this.stats.downedHelicopters > 0 || this.stats.downedJets > 0) return true;
    return this.tankHandler?.anyDowned?.() === true;
  }

  /**
   * True on a machine round where aircraft were scheduled, all have finished, and ZERO were shot down
   * (player waited them all out on fuel -> no `MINI_BOSS_CLEAR_BONUS` paid).
   */
  get allMachinesDeparted(): boolean {
    if (!this.activeRound?.miniBoss) return false;
    const totalAir = this.stats.scheduledHelicopters + this.stats.scheduledJets;
    if (totalAir === 0) return false;
    const departedAir = this.stats.departedHelicopters + this.stats.departedJets;
    return !this.anyDowned && departedAir >= totalAir;
  }

  reset(): void {
    this.cleanupRoundMachines();
    this.activeRound = null;
    this.roundTime = 0;
    this.stats = freshMachineStats();
    this.crashRecord.length = 0;
    this.tankHandler?.reset();
  }

  // ---- OvertimeHooks --------------------------------------------------------------------------

  round(r: OvertimeRound): void {
    this.cleanupRoundMachines();
    this.activeRound = r;
    this.roundTime = 0;
    this.stats = freshMachineStats();

    // Strict gating: never before R14, never on boss rounds.
    if (r.round < FIRST_MINI_BOSS_ROUND || r.boss !== null) return;

    const marks = this.getMarks();

    if (r.miniBoss) {
      const mb = r.miniBoss;
      const isCombined = mb.kind === 'combined';
      let groupOffset = 0;

      if (mb.helicopters > 0) {
        for (let i = 0; i < mb.helicopters; i++) {
          const delay = HELI_SPAWN_DELAY + groupOffset + i * HELI_SECOND_STAGGER;
          this.helis.push({
            id: nextOtMachineId++,
            spawnAt: delay,
            support: false,
            spawned: false,
            chopper: null,
            onStationFor: 0,
            state: 'scheduled',
            tailLostAnnounced: false,
          });
        }
        this.stats.scheduledHelicopters = mb.helicopters;
        if (isCombined) groupOffset += COMBINED_STAGGER_SECONDS;
      }

      if (mb.jets > 0) {
        const launchAt = isCombined ? HELI_SPAWN_DELAY + groupOffset : 0;
        this.wing = {
          count: mb.jets,
          launchAt,
          launched: false,
          jets: [],
          nextPassIn: isCombined ? 1.0 : JET_FIRST_PASS_DELAY,
          turnIndex: 0,
          approachIndex: Math.floor(this.roll() * Math.max(1, marks?.approaches.length ?? 4)),
        };
        this.stats.scheduledJets = mb.jets;
        if (isCombined) groupOffset += COMBINED_STAGGER_SECONDS;
      }

      if (mb.tanks > 0) {
        this.stats.scheduledTanks = mb.tanks;
        const tankDelay = isCombined ? HELI_SPAWN_DELAY + groupOffset : HELI_SPAWN_DELAY;
        this.tankHandler?.schedule(mb.tanks, r, marks, tankDelay);
      }
      return;
    }

    // Ordinary round with plain-support attack helicopter (R22, R25, R28, ...).
    if (r.sky.supportHelicopter) {
      this.helis.push({
        id: nextOtMachineId++,
        spawnAt: HELI_SPAWN_DELAY,
        support: true,
        spawned: false,
        chopper: null,
        onStationFor: 0,
        state: 'scheduled',
        tailLostAnnounced: false,
      });
      this.stats.scheduledHelicopters = 1;
    }
  }

  holdsClear(): boolean {
    for (let i = 0; i < this.helis.length; i++) {
      const h = this.helis[i]!;
      if (h.state !== 'gone' && h.state !== 'downed') return true;
    }
    if (this.wing) {
      if (!this.wing.launched) return true;
      for (let i = 0; i < this.wing.jets.length; i++) {
        const j = this.wing.jets[i]!;
        if (j.phase !== 'departed' && j.phase !== 'downed') return true;
      }
    }
    if (this.tankHandler?.holdsClear()) return true;
    return false;
  }

  update(dt: number): void {
    if (!this.activeRound) return;
    this.roundTime += dt;
    this.updateHelicopters(dt);
    this.updateJets(dt);
    this.tankHandler?.update(dt);
  }

  cleared(): void {
    // Round is over; clean up any lingering jet debris handles cleanly without disturbing grounded wrecks.
    if (this.wing) {
      for (const j of this.wing.jets) {
        if (j.alive) j.depart();
      }
      this.wing = null;
    }
  }

  // ---- Attack Helicopters ---------------------------------------------------------------------

  private updateHelicopters(dt: number): void {
    const vehicles = this.manager.vehicles;
    for (let i = 0; i < this.helis.length; i++) {
      const h = this.helis[i]!;
      if (h.state === 'gone' || h.state === 'downed') continue;

      if (!h.spawned) {
        if (this.roundTime < h.spawnAt) continue;
        if (!vehicles) {
          // Headless test without vehicles: retire gracefully so loop never softlocks.
          h.spawned = true;
          h.state = 'gone';
          this.stats.departedHelicopters++;
          continue;
        }
        this.spawnHelicopter(h, vehicles);
        continue;
      }

      const c = h.chopper!;
      if (c.departed) {
        h.state = 'gone';
        this.stats.departedHelicopters++;
        this.emitMachine('helicopter', h.id, 'gone');
        this.onHeliEvent?.({ id: h.id, state: 'gone', support: h.support });
        continue;
      }
      if (!c.alive || c.retired) {
        h.state = 'downed';
        this.stats.downedHelicopters++;
        this.emitMachine('helicopter', h.id, 'downed');
        this.onHeliEvent?.({ id: h.id, state: 'downed', support: h.support });
        continue;
      }

      if (!h.tailLostAnnounced && !c.hasTail) {
        h.tailLostAnnounced = true;
        this.onHeliEvent?.({ id: h.id, state: 'tailLost', support: h.support });
      }

      // Transition from inbound -> engaged once it enters the patrol airspace.
      if (h.state === 'inbound') {
        const center = marksCenter(this.getMarks());
        if (Math.hypot(c.position.x - center.x, c.position.z - center.z) <= 68) {
          h.state = 'engaged';
          this.emitMachine('helicopter', h.id, 'engaged');
          this.onHeliEvent?.({ id: h.id, state: 'engaged', support: h.support });
        }
      }

      // Enforce 150 s fuel limit while still flying (if already stricken/falling, let it crash!).
      if (!c.isStricken) {
        h.onStationFor += dt;
        if (h.onStationFor >= HELI_FUEL_LIMIT && h.state !== 'leaving') {
          h.state = 'leaving';
          const exit = this.pickExitPoint(c.position);
          c.orderDepart(exit);
          this.emitMachine('helicopter', h.id, 'leaving');
          this.onHeliEvent?.({ id: h.id, state: 'leaving', support: h.support });
          this.ctx.hud.feed('ATTACK HELICOPTER RTB', '#7ac7ff');
        }
      }
    }
  }

  private spawnHelicopter(h: ScheduledHeli, vehicles: VehicleSystem): void {
    const marks = this.getMarks();
    const center = marksCenter(marks);
    const approaches = marks?.approaches;
    const ap: ApproachMark = approaches && approaches.length > 0
      ? approaches[Math.floor(this.roll() * approaches.length)]!
      : { id: 'default-s', yaw: 0, altitude: 28 };
    const fromPt = approachFrom(ap, center.x, center.z, HELI_APPROACH_DIST);
    const from = new THREE.Vector3(fromPt.x, Math.max(fromPt.y, CHOPPER.pilot.altitude), fromPt.z);

    // Derive patrol hover points directly from `marks.hover` (never hard-coded positions).
    const patrolMarks: THREE.Vector3[] = marks && marks.hover.length > 0
      ? marks.hover.map(m => new THREE.Vector3(m.x, m.y + m.hover, m.z))
      : [new THREE.Vector3(center.x, CHOPPER.pilot.altitude, center.z)];

    const chopper = vehicles.spawnChopper(from, patrolMarks, null);
    // Attach Overtime safe-wreck hooks so downed helicopters never land within 8 m of a player or seal gates.
    chopper.crashSteer = (at, drift, dt) => {
      steerCrashAwayFromPlayers(at, drift, this.livePlayerPositions(), dt);
    };
    chopper.crashResolver = (at, out) => {
      const { x, y, z } = at;
      const safe = this.resolveCrashPoint(at, out);
      // Over a building that can break, a hull that may come down where it is falls there by itself (wreck.ts).
      // Anywhere else it lies on its belly: put down by its middle it is half buried.
      if (vehicles.framed && safe.x === x && safe.z === z) safe.y = y;
      else safe.y += CHOPPER.wreck.belly!;
      this.stats.crashSites.push(safe.clone());
    };

    h.spawned = true;
    h.chopper = chopper;
    h.onStationFor = 0;
    h.state = 'inbound';
    this.sky.add('helicopter', () => h.state !== 'gone' && h.state !== 'downed' && chopper.alive && !chopper.retired);
    this.emitMachine('helicopter', h.id, 'inbound');
    this.onHeliEvent?.({ id: h.id, state: 'inbound', support: h.support });
    this.ctx.hud.feed(h.support ? 'SUPPORT HELICOPTER INBOUND' : 'ATTACK HELICOPTER INBOUND', '#ff7a30');
  }

  private pickExitPoint(from: THREE.Vector3): THREE.Vector3 {
    const marks = this.getMarks();
    const center = marksCenter(marks);
    const dx = from.x - center.x;
    const dz = from.z - center.z;
    const len = Math.hypot(dx, dz);
    const ux = len > 1 ? dx / len : 0;
    const uz = len > 1 ? dz / len : -1;
    const alt = Math.max(marks?.ceiling ? marks.ceiling - 2 : 30, from.y + 6);
    return new THREE.Vector3(center.x + ux * (HELI_APPROACH_DIST + 40), alt, center.z + uz * (HELI_APPROACH_DIST + 40));
  }

  // ---- Strike Jets ----------------------------------------------------------------------------

  private updateJets(dt: number): void {
    const w = this.wing;
    if (!w) return;
    const vehicles = this.manager.vehicles;

    if (!w.launched) {
      if (this.roundTime < w.launchAt) return;
      w.launched = true;
      if (!vehicles) {
        this.stats.departedJets += w.count;
        return;
      }
      if (!this.materials && this.ctx.render?.scene) {
        this.materials = new ModelMaterials(this.ctx);
      }
      for (let i = 0; i < w.count; i++) {
        const kind = JET_KINDS[i % JET_KINDS.length]!;
        const jet = new OvertimeStrikeJet(
          this.ctx,
          vehicles,
          this.materials,
          kind,
          JET_MAX_PASSES,
          (downedJet, crashSpot, _src, airPos) => {
            this.stats.downedJets++;
            this.stats.crashSites.push(crashSpot.clone());
            this.emitMachine('jet', downedJet.uid, 'downed');
            this.onJetDown?.(downedJet, airPos ?? downedJet.position.clone(), crashSpot);
          },
          finishedJet => {
            if (finishedJet.passesCompleted >= finishedJet.maxPasses) {
              this.emitMachine('jet', finishedJet.uid, 'leaving');
              finishedJet.depart();
              this.stats.departedJets++;
              this.emitMachine('jet', finishedJet.uid, 'gone');
              this.onJetDepart?.(finishedJet, true);
              this.ctx.hud.feed('STRIKE JET RTB', '#7ac7ff');
            }
          },
          (at, out) => this.resolveCrashPoint(at, out),
        );
        w.jets.push(jet);
        this.sky.add('jet', () => jet.alive && jet.phase !== 'departed' && jet.phase !== 'downed');
        this.emitMachine('jet', jet.uid, 'inbound');
      }
      this.ctx.hud.feed(w.count > 1 ? `STRIKE JETS INBOUND (${w.count})` : 'STRIKE JET INBOUND', '#ff7a30');
    }

    const playerPos = this.primaryPlayerPosition();
    let anyPassing = false;
    let anyHolding = false;
    for (let i = 0; i < w.jets.length; i++) {
      const j = w.jets[i]!;
      j.update(dt, playerPos);
      if (j.alive && j.phase === 'pass') anyPassing = true;
      else if (j.alive && j.phase === 'holding') anyHolding = true;
    }

    // Coordinate passes 12 to 18 s apart, taking turns across surviving jets.
    if (!anyHolding) return;
    w.nextPassIn -= dt;
    if (w.nextPassIn > 0 || anyPassing) return;

    const picked = this.pickNextHoldingJet(w);
    if (!picked) return;
    const marks = this.getMarks();
    const focus = this.passAnchorForPlayer(playerPos, marks);
    const plan = buildJetPassPlan(marks, w.approachIndex++, focus, this.ctx.physics);
    picked.startPass(plan, playerPos);
    this.emitMachine('jet', picked.uid, 'engaged');
    this.onJetPass?.(picked, plan);
    w.nextPassIn = JET_PASS_GAP.min + this.roll() * (JET_PASS_GAP.max - JET_PASS_GAP.min);
  }

  private pickNextHoldingJet(w: ScheduledJetWing): OvertimeStrikeJet | null {
    const n = w.jets.length;
    for (let step = 0; step < n; step++) {
      const idx = (w.turnIndex + step) % n;
      const jet = w.jets[idx]!;
      if (jet.alive && jet.phase === 'holding' && jet.passesCompleted < jet.maxPasses) {
        w.turnIndex = (idx + 1) % n;
        return jet;
      }
    }
    return null;
  }

  /** Anchors each strike pass over the playable open area near the player (never hard-coded map coords). */
  private passAnchorForPlayer(playerPos: THREE.Vector3, marks: OvertimeMarks | null): THREE.Vector3 {
    const center = marksCenter(marks);
    if (!marks || marks.hover.length === 0) return playerPos.clone();
    // Blend slightly toward map open center if player is deep in a corner so the corridor crosses the main play area.
    return new THREE.Vector3(
      damp(playerPos.x, center.x, 0.25, 1),
      playerPos.y,
      damp(playerPos.z, center.z, 0.25, 1),
    );
  }

  // ---- Shared Helpers -------------------------------------------------------------------------

  private livePlayerPositions(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const everyone = this.ctx.coop?.world?.hostPlayers?.();
    if (everyone && everyone.length > 0) {
      for (let i = 0; i < everyone.length; i++) {
        const p = everyone[i]!;
        if (p.alive) out.push(p.position);
      }
      if (out.length > 0) return out;
    }
    if (this.ctx.player?.position) out.push(this.ctx.player.position);
    return out;
  }

  private primaryPlayerPosition(): THREE.Vector3 {
    const list = this.livePlayerPositions();
    return list[0] ?? new THREE.Vector3(0, 0, 0);
  }

  private resolveCrashPoint(proposed: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const marks = this.getMarks();
    const vehicles = this.manager.vehicles;
    const world = this.ctx.world;
    const gates: THREE.Vector3[] = world?.spawnPoints
      ? world.spawnPoints.map(g => g.position.clone())
      : [];
    const center = marksCenter(marks);
    const bounds = world?.bounds ?? { min: new THREE.Vector3(-40, 0, -40), max: new THREE.Vector3(40, 40, 40) };

    const safety: WreckSafetyContext = {
      marks,
      bounds,
      gates,
      center,
      groundAt: (x, z) => {
        if (vehicles) {
          const from = vehicles.framed ? bounds.max.y - 1 : 12;
          const y = vehicles.groundUnder(_v.set(x, from, z));
          if (vehicles.framed || y > bounds.min.y + 1) return y;
          // The walk map knows of no floor there (a wall top, a tight corner): whatever is solid will do.
          return this.ctx.physics.raycast(_v.set(x, from, z), DOWN, 60, CG.World)?.point.y ?? Math.max(0, bounds.min.y);
        }
        return Math.max(0, bounds.min.y);
      },
      routes: this.o?.routes ?? null,
      existingWrecks: () => {
        const list: { x: number; z: number }[] = [...this.crashRecord];
        if (vehicles) {
          for (let i = 0; i < vehicles.wrecks.length; i++) {
            const p = vehicles.wrecks[i]!.root.position;
            list.push({ x: p.x, z: p.z });
          }
        }
        return list;
      },
    };
    pickSafeWreckSpot(proposed, this.livePlayerPositions(), safety, out);
    this.crashRecord.push({ x: out.x, z: out.z });
    return out;
  }

  private emitMachine(kind: MachineKind, id: number, state: 'inbound' | 'engaged' | 'leaving' | 'gone' | 'downed'): void {
    this.ctx.events.emit('overtime:machine', { kind, id, state });
  }

  private cleanupRoundMachines(): void {
    for (const h of this.helis) {
      if (h.chopper && !h.chopper.retired) h.chopper.remove();
    }
    this.helis.length = 0;
    if (this.wing) {
      for (const j of this.wing.jets) j.dispose();
      this.wing = null;
    }
  }
}

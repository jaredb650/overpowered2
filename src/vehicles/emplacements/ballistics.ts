/**
 * Ballistics, terrain-following mortar preview ring, AA proximity & lead solver, and pooled
 * ordnance simulation for player-usable emplacements (`mortar`, `aa`, `gl`).
 *
 * All projectiles live in fixed-capacity pools (zero per-frame heap allocations in hot paths)
 * and advance strictly on `dt` from `ctx.time`. All explosions route through `ctx.combat.explode`
 * so gore, ragdolls, vehicle armour, and enemy reactions work natively.
 */
import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../../core/contracts';
import type { ExplosionSpec, VehicleRadarTarget } from '../../core/gameplay';
import { clamp } from '../../core/math';
import { ENEMIES } from '../../enemies/data';

// ---- Mortar tuning ------------------------------------------------------------------------------

export const MORTAR_MIN_RANGE = 40;
export const MORTAR_MAX_RANGE = 350;
export const MORTAR_GRAVITY = 15.0;
export const MORTAR_CYCLE_SECONDS = 2.5;
export const MORTAR_DROP_DELAY = 0.34;
export const MORTAR_BLAST_RADIUS = 8.0;
/** 138 base with BLAST.edgeDamage 0.5 -> ~95 dmg at 5 m (lethal to troopers/gunners inside 5 m), ~69 at 8 m. */
export const MORTAR_BLAST_DAMAGE = 138;

// ---- AA Gun tuning ------------------------------------------------------------------------------

export const AA_RPS = 6.0;
export const AA_SHELL_SPEED = 240;
export const AA_GRAVITY = 2.0;
export const AA_PROX_RADIUS = 6.0;
export const AA_MAX_RANGE = 800;
/**
 * Airburst near enemy aircraft. Measured on the Test Range (2026-12-04): 165 put the attack helicopter (620 HP) into its
 * fatal dive about 1.9 s after the first shot, about 56 HP a burst after armour and falloff. 110 gives about 37 HP a
 * burst: the 17th round, about 2.9 s, is the fatal one. A helicopter at 0 HP crash-dives at 1 HP and is destroyed when it
 * reaches the ground (`EnemyChopper.take`), so time to kill counts to the fatal hit, not the wreck landing.
 */
export const AA_AIRBURST_RADIUS = 9.5;
export const AA_AIRBURST_DAMAGE = 110;
/** Ground / direct obstacle impact: smaller crisp burst. */
export const AA_GROUND_RADIUS = 2.6;
export const AA_GROUND_DAMAGE = 68;
/** Overheat: 36 rounds at 6 rps = 6.0 s continuous fire, 3.0 s full lockout cool-down. */
export const AA_HEAT_PER_SHOT = 1 / 36;
export const AA_COOL_RATE = 0.28;
export const AA_VENT_RATE = 1 / 3.0;

// ---- Grenade Launcher Mount tuning --------------------------------------------------------------

export const GL_RPS = 5.0;
export const GL_SPEED = 75;
export const GL_GRAVITY = 18.0;
export const GL_BLAST_RADIUS = 3.5;
export const GL_BLAST_DAMAGE = 145;
export const GL_BELT_SIZE = 48;
export const GL_RELOAD_SECONDS = 4.0;

// ---- Pool capacities ----------------------------------------------------------------------------

export const MAX_MORTAR_SHELLS = 16;
export const MAX_AA_SHELLS = 64;
export const MAX_GL_GRENADES = 32;

const MAX_AIR_TARGETS = 16;
const RING_OUTER_SEGS = 48;
const RING_INNER_SEGS = 36;
const ARC_PREVIEW_POINTS = 24;

// ---- Pure ballistic math (unit-testable without WebGL) ------------------------------------------

/**
 * Mortar flight time in seconds as a smooth monotone function of horizontal range (40..350 m).
 * Spans 4.20 s at 40 m to 8.60 s at 350 m (strictly inside the 4..9 s spec).
 */
export function mortarFlightTime(rangeM: number): number {
  const r = clamp(rangeM, MORTAR_MIN_RANGE, MORTAR_MAX_RANGE);
  const t = (r - MORTAR_MIN_RANGE) / (MORTAR_MAX_RANGE - MORTAR_MIN_RANGE);
  return 4.2 + t * 4.4;
}

export interface MortarSolution {
  tof: number;
  elevationRad: number;
}

/**
 * Solves exact initial launch velocity from `origin` to `target` with constant gravity `MORTAR_GRAVITY`
 * so the closed-form parabolic arc hits `target` at time `tof = mortarFlightTime(rangeM)`.
 */
export function solveMortarLaunch(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  rangeM: number,
  outVel: THREE.Vector3,
): MortarSolution {
  const tof = mortarFlightTime(rangeM);
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const vx = dx / tof;
  const vz = dz / tof;
  const vy = (dy + 0.5 * MORTAR_GRAVITY * tof * tof) / tof;
  outVel.set(vx, vy, vz);
  const vh = Math.hypot(vx, vz);
  const elevationRad = Math.atan2(vy, Math.max(1e-4, vh));
  return { tof, elevationRad };
}

/** Evaluates closed-form parabolic position at elapsed flight time `t`. */
export function sampleParabola(
  origin: THREE.Vector3,
  vel0: THREE.Vector3,
  gravity: number,
  t: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  return out.set(
    origin.x + vel0.x * t,
    origin.y + vel0.y * t - 0.5 * gravity * t * t,
    origin.z + vel0.z * t,
  );
}

/**
 * Exact squared distance between 3D line segment A->B and point P.
 * Writes the closest point on the segment into `outClosest` if provided.
 */
export function segmentPointDistSq(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  px: number, py: number, pz: number,
  outClosest?: THREE.Vector3,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq, 0, 1);
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  if (outClosest) outClosest.set(cx, cy, cz);
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Solves exact linear-motion intercept point for an AA lead marker:
 * finds smallest positive `t` such that `|r + v*t| = speed * t`, returning `targetPos + targetVel * t`.
 */
export function solveLeadPoint(
  origin: THREE.Vector3,
  targetPos: THREE.Vector3,
  targetVel: THREE.Vector3,
  projSpeed: number,
  out: THREE.Vector3,
): number {
  const rx = targetPos.x - origin.x;
  const ry = targetPos.y - origin.y;
  const rz = targetPos.z - origin.z;
  const vx = targetVel.x;
  const vy = targetVel.y;
  const vz = targetVel.z;
  const s = Math.max(10, projSpeed);
  const a = vx * vx + vy * vy + vz * vz - s * s;
  const b = 2 * (rx * vx + ry * vy + rz * vz);
  const c = rx * rx + ry * ry + rz * rz;
  let t = Math.sqrt(c) / s;
  if (Math.abs(a) < 1e-4) {
    if (Math.abs(b) > 1e-4) {
      const lin = -c / b;
      if (lin > 0) t = lin;
    }
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      const t1 = (-b - sq) / (2 * a);
      const t2 = (-b + sq) / (2 * a);
      const best = t1 > 0 && t2 > 0 ? Math.min(t1, t2) : t1 > 0 ? t1 : t2 > 0 ? t2 : t;
      t = best;
    }
  }
  t = clamp(t, 0.02, 4.0);
  out.set(targetPos.x + vx * t, targetPos.y + vy * t, targetPos.z + vz * t);
  return t;
}

// ---- Ground probe helper ------------------------------------------------------------------------

const _probeOrigin = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _probeHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** Samples terrain / world floor height at `(x, z)` near `hintY`, falling back to `fallbackY`. */
export function sampleTerrainY(ctx: Ctx, x: number, z: number, hintY: number, fallbackY: number): number {
  const physics = ctx.physics;
  if (typeof physics?.raycastInto === 'function') {
    _probeOrigin.set(x, hintY + 140, z);
    if (physics.raycastInto(_probeOrigin, _down, 280, CG.World, _probeHit)) {
      return _probeHit.point.y;
    }
  } else if (typeof physics?.raycast === 'function') {
    _probeOrigin.set(x, hintY + 140, z);
    const h = physics.raycast(_probeOrigin, _down, 280, CG.World);
    if (h) return h.point.y;
  }
  const navY = ctx.world?.nav?.groundHeight?.(x, hintY + 30, z);
  if (navY !== undefined && Number.isFinite(navY)) return navY;
  return fallbackY;
}

// ---- Enemy aircraft track scratch buffer --------------------------------------------------------

export interface AircraftTrack {
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  radius: number;
}

const _radarScratch: VehicleRadarTarget[] = [];

/**
 * Collects all live enemy aircraft (helicopters, transports, doorGunners, airborne jets from extras,
 * and enemy drones) into a pre-allocated scratch array without per-frame allocations in our code.
 */
export function collectEnemyAircraft(ctx: Ctx, pool: readonly AircraftTrack[]): number {
  let count = 0;

  // 1. Live airborne vehicles & extras via VehicleSystem.listTargets
  const vs = (ctx.enemies as {
    vehicles?: {
      listTargets?: (out: VehicleRadarTarget[]) => number;
      listTargetsPooled?: (out: VehicleRadarTarget[]) => number;
    } | null;
  } | undefined)?.vehicles;
  if (vs?.listTargets) {
    _radarScratch.length = 0;
    // Called up to twice a frame (lead pips, flak fuzes): the pooled list allocates nothing.
    if (vs.listTargetsPooled) vs.listTargetsPooled(_radarScratch);
    else vs.listTargets(_radarScratch);
    for (let i = 0; i < _radarScratch.length && count < pool.length; i++) {
      const rt = _radarScratch[i]!;
      if (!rt.airborne) continue;
      const slot = pool[count++]!;
      slot.pos.copy(rt.position);
      slot.vel.copy(rt.velocity);
      slot.radius = AA_PROX_RADIUS;
    }
  }

  // 2. Live enemy drones from ctx.enemies.alive
  const alive = ctx.enemies?.alive;
  if (alive) {
    for (let i = 0; i < alive.length && count < pool.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.id !== 'drone') continue;
      const slot = pool[count++]!;
      slot.pos.copy(e.center);
      slot.vel.copy(e.velocity);
      slot.radius = AA_PROX_RADIUS;
    }
  }

  return count;
}

// ---- Terrain-following Mortar Landing Ring (3 tiny draw calls, hidden when unmanned) ------------

export class MortarLandingRing {
  readonly group = new THREE.Group();
  private readonly outerPos = new Float32Array(RING_OUTER_SEGS * 3);
  private readonly innerPos = new Float32Array(RING_INNER_SEGS * 3);
  private readonly arcPos = new Float32Array(ARC_PREVIEW_POINTS * 3);
  private readonly outerLine: THREE.LineLoop;
  private readonly innerLine: THREE.LineLoop;
  private readonly arcLine: THREE.Line;
  private readonly samplePt = new THREE.Vector3();
  // Infinity, not NaN: every comparison with NaN is false, so the first update never counted as a move and the ring's
  // points were never written (it sat as a dot at the world origin).
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastTof = Infinity;

  constructor(scene: THREE.Scene) {
    this.group.name = 'mortar-landing-ring';
    this.group.visible = false;

    const outerGeo = new THREE.BufferGeometry();
    outerGeo.setAttribute('position', new THREE.BufferAttribute(this.outerPos, 3));
    const outerMat = new THREE.LineBasicMaterial({
      color: 0xffae3a,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      fog: false,
    });
    this.outerLine = new THREE.LineLoop(outerGeo, outerMat);
    this.outerLine.frustumCulled = false;

    const innerGeo = new THREE.BufferGeometry();
    innerGeo.setAttribute('position', new THREE.BufferAttribute(this.innerPos, 3));
    const innerMat = new THREE.LineBasicMaterial({
      color: 0x39e0ff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: false,
    });
    this.innerLine = new THREE.LineLoop(innerGeo, innerMat);
    this.innerLine.frustumCulled = false;

    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPos, 3));
    const arcMat = new THREE.LineBasicMaterial({
      color: 0x39e0ff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      fog: false,
    });
    this.arcLine = new THREE.Line(arcGeo, arcMat);
    this.arcLine.frustumCulled = false;

    this.group.add(this.outerLine, this.innerLine, this.arcLine);
    // The lines are rewritten in place as the range changes, so their bounding spheres would stay where the ring first was
    // and cull it once it moves out of that spot's view (the arc is already exempt). Two lines are never worth culling.
    this.outerLine.frustumCulled = false;
    this.innerLine.frustumCulled = false;
    scene.add(this.group);
  }

  hide(): void {
    this.group.visible = false;
  }

  update(
    ctx: Ctx,
    muzzle: THREE.Vector3,
    target: THREE.Vector3,
    vel0: THREE.Vector3,
    tof: number,
  ): void {
    this.group.visible = true;
    const moved = Math.abs(target.x - this.lastX) > 0.08
      || Math.abs(target.z - this.lastZ) > 0.08
      || Math.abs(tof - this.lastTof) > 0.01;
    if (!moved) return;
    this.lastX = target.x;
    this.lastZ = target.z;
    this.lastTof = tof;

    // Outer 8 m blast-radius ring draped onto terrain.
    for (let i = 0; i < RING_OUTER_SEGS; i++) {
      const a = (i / RING_OUTER_SEGS) * Math.PI * 2;
      const rx = target.x + Math.cos(a) * MORTAR_BLAST_RADIUS;
      const rz = target.z + Math.sin(a) * MORTAR_BLAST_RADIUS;
      const ry = sampleTerrainY(ctx, rx, rz, target.y, target.y) + 0.16;
      const o = i * 3;
      this.outerPos[o] = rx;
      this.outerPos[o + 1] = ry;
      this.outerPos[o + 2] = rz;
    }
    (this.outerLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // Inner 5 m lethal-zone ring draped onto terrain.
    for (let i = 0; i < RING_INNER_SEGS; i++) {
      const a = (i / RING_INNER_SEGS) * Math.PI * 2;
      const rx = target.x + Math.cos(a) * 5.0;
      const rz = target.z + Math.sin(a) * 5.0;
      const ry = sampleTerrainY(ctx, rx, rz, target.y, target.y) + 0.18;
      const o = i * 3;
      this.innerPos[o] = rx;
      this.innerPos[o + 1] = ry;
      this.innerPos[o + 2] = rz;
    }
    (this.innerLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // Ballistic arc preview line from muzzle to landing ring.
    for (let i = 0; i < ARC_PREVIEW_POINTS; i++) {
      const frac = i / (ARC_PREVIEW_POINTS - 1);
      sampleParabola(muzzle, vel0, MORTAR_GRAVITY, frac * tof, this.samplePt);
      const o = i * 3;
      this.arcPos[o] = this.samplePt.x;
      this.arcPos[o + 1] = this.samplePt.y;
      this.arcPos[o + 2] = this.samplePt.z;
    }
    (this.arcLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.outerLine.geometry.dispose();
    (this.outerLine.material as THREE.Material).dispose();
    this.innerLine.geometry.dispose();
    (this.innerLine.material as THREE.Material).dispose();
    this.arcLine.geometry.dispose();
    (this.arcLine.material as THREE.Material).dispose();
  }
}

// ---- Pooled projectile simulation ---------------------------------------------------------------

interface MortarShell {
  active: boolean;
  readonly origin: THREE.Vector3;
  readonly vel0: THREE.Vector3;
  readonly pos: THREE.Vector3;
  readonly prev: THREE.Vector3;
  readonly target: THREE.Vector3;
  age: number;
  tof: number;
  smokeIn: number;
  mesh: THREE.Object3D;
}

interface AaShell {
  active: boolean;
  readonly pos: THREE.Vector3;
  readonly prev: THREE.Vector3;
  readonly vel: THREE.Vector3;
  dist: number;
  mesh: THREE.Object3D;
}

interface GlGrenade {
  active: boolean;
  readonly origin: THREE.Vector3;
  readonly vel0: THREE.Vector3;
  readonly pos: THREE.Vector3;
  readonly prev: THREE.Vector3;
  age: number;
  smokeIn: number;
  mesh: THREE.Object3D;
}

const _segDir = new THREE.Vector3();
const _curVel = new THREE.Vector3();
const _closest = new THREE.Vector3();
const _rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _blastSpec: ExplosionSpec = { radius: 8, damage: 138, kind: 'rocket', source: 'emplacement_mortar', team: 'player', scale: 1 };
const _up = new THREE.Vector3(0, 1, 0);

export class EmplacementOrdnance {
  private readonly mortarPool: MortarShell[] = [];
  private readonly aaPool: AaShell[] = [];
  private readonly glPool: GlGrenade[] = [];
  private readonly airTracks: AircraftTrack[] = Array.from({ length: MAX_AIR_TARGETS }, () => ({
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    radius: AA_PROX_RADIUS,
  }));
  private readonly root = new THREE.Group();
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  /** Recorded last mortar impact position (for telemetry & automated proofs). */
  readonly lastMortarImpact = new THREE.Vector3();
  lastMortarImpactTof = 0;
  mortarImpactCount = 0;
  aaProximityBurstCount = 0;

  constructor(private readonly ctx: Ctx) {
    this.root.name = 'emplacement-ordnance';

    // Shared lightweight geometries & materials (1 geo + 1 mat per projectile kind!).
    const mortarGeo = new THREE.ConeGeometry(0.065, 0.34, 8);
    mortarGeo.rotateX(Math.PI / 2);
    const mortarMat = new THREE.MeshStandardMaterial({ color: 0x454d42, emissive: 0xff8c28, emissiveIntensity: 0.45, roughness: 0.5, metalness: 0.4 });

    const aaGeo = new THREE.CylinderGeometry(0.032, 0.018, 2.4, 6);
    aaGeo.rotateX(Math.PI / 2);
    const aaMat = new THREE.MeshBasicMaterial({ color: 0xffc864, toneMapped: false });

    const glGeo = new THREE.CapsuleGeometry(0.042, 0.09, 4, 8);
    glGeo.rotateX(Math.PI / 2);
    const glMat = new THREE.MeshStandardMaterial({ color: 0xc8a448, emissive: 0xff9a30, emissiveIntensity: 0.5, roughness: 0.4, metalness: 0.7 });

    this.sharedGeos.push(mortarGeo, aaGeo, glGeo);
    this.sharedMats.push(mortarMat, aaMat, glMat);

    for (let i = 0; i < MAX_MORTAR_SHELLS; i++) {
      const mesh = new THREE.Mesh(mortarGeo, mortarMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.mortarPool.push({
        active: false,
        origin: new THREE.Vector3(),
        vel0: new THREE.Vector3(),
        pos: new THREE.Vector3(),
        prev: new THREE.Vector3(),
        target: new THREE.Vector3(),
        age: 0,
        tof: 0,
        smokeIn: 0,
        mesh,
      });
    }

    for (let i = 0; i < MAX_AA_SHELLS; i++) {
      const mesh = new THREE.Mesh(aaGeo, aaMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.aaPool.push({
        active: false,
        pos: new THREE.Vector3(),
        prev: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        dist: 0,
        mesh,
      });
    }

    for (let i = 0; i < MAX_GL_GRENADES; i++) {
      const mesh = new THREE.Mesh(glGeo, glMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.glPool.push({
        active: false,
        origin: new THREE.Vector3(),
        vel0: new THREE.Vector3(),
        pos: new THREE.Vector3(),
        prev: new THREE.Vector3(),
        age: 0,
        smokeIn: 0,
        mesh,
      });
    }

    ctx.render.scene.add(this.root);
  }

  get activeMortars(): number {
    let n = 0;
    for (let i = 0; i < this.mortarPool.length; i++) if (this.mortarPool[i]!.active) n++;
    return n;
  }

  get activeAa(): number {
    let n = 0;
    for (let i = 0; i < this.aaPool.length; i++) if (this.aaPool[i]!.active) n++;
    return n;
  }

  get activeGl(): number {
    let n = 0;
    for (let i = 0; i < this.glPool.length; i++) if (this.glPool[i]!.active) n++;
    return n;
  }

  /** Returns the first active mortar shell's live world position (for camera tracking / proofs), or null. */
  firstActiveMortarPos(out: THREE.Vector3): boolean {
    for (let i = 0; i < this.mortarPool.length; i++) {
      const s = this.mortarPool[i]!;
      if (!s.active) continue;
      out.copy(s.pos);
      return true;
    }
    return false;
  }

  spawnMortar(origin: THREE.Vector3, target: THREE.Vector3, vel0: THREE.Vector3, tof: number): boolean {
    for (let i = 0; i < this.mortarPool.length; i++) {
      const s = this.mortarPool[i]!;
      if (s.active) continue;
      s.active = true;
      s.origin.copy(origin);
      s.vel0.copy(vel0);
      s.pos.copy(origin);
      s.prev.copy(origin);
      s.target.copy(target);
      s.age = 0;
      s.tof = tof;
      s.smokeIn = 0.04;
      s.mesh.position.copy(origin);
      s.mesh.visible = true;
      return true;
    }
    return false;
  }

  spawnAa(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    for (let i = 0; i < this.aaPool.length; i++) {
      const s = this.aaPool[i]!;
      if (s.active) continue;
      s.active = true;
      s.pos.copy(origin);
      s.prev.copy(origin);
      s.vel.copy(dir).normalize().multiplyScalar(AA_SHELL_SPEED);
      s.dist = 0;
      s.mesh.position.copy(origin);
      _closest.copy(origin).add(s.vel);
      s.mesh.lookAt(_closest);
      s.mesh.visible = true;
      return true;
    }
    return false;
  }

  spawnGl(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    for (let i = 0; i < this.glPool.length; i++) {
      const g = this.glPool[i]!;
      if (g.active) continue;
      g.active = true;
      g.origin.copy(origin);
      g.vel0.copy(dir).normalize().multiplyScalar(GL_SPEED);
      g.pos.copy(origin);
      g.prev.copy(origin);
      g.age = 0;
      g.smokeIn = 0.03;
      g.mesh.position.copy(origin);
      _closest.copy(origin).add(g.vel0);
      g.mesh.lookAt(_closest);
      g.mesh.visible = true;
      return true;
    }
    return false;
  }

  clear(): void {
    for (let i = 0; i < this.mortarPool.length; i++) {
      this.mortarPool[i]!.active = false;
      this.mortarPool[i]!.mesh.visible = false;
    }
    for (let i = 0; i < this.aaPool.length; i++) {
      this.aaPool[i]!.active = false;
      this.aaPool[i]!.mesh.visible = false;
    }
    for (let i = 0; i < this.glPool.length; i++) {
      this.glPool[i]!.active = false;
      this.glPool[i]!.mesh.visible = false;
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.updateMortars(dt);
    this.updateAa(dt);
    this.updateGl(dt);
  }

  private updateMortars(dt: number): void {
    const { combat, fx, physics } = this.ctx;
    for (let i = 0; i < this.mortarPool.length; i++) {
      const s = this.mortarPool[i]!;
      if (!s.active) continue;
      s.prev.copy(s.pos);
      s.age += dt;
      sampleParabola(s.origin, s.vel0, MORTAR_GRAVITY, s.age, s.pos);
      _curVel.set(s.vel0.x, s.vel0.y - MORTAR_GRAVITY * s.age, s.vel0.z);

      s.mesh.position.copy(s.pos);
      _closest.copy(s.pos).add(_curVel);
      s.mesh.lookAt(_closest);

      s.smokeIn -= dt;
      if (s.smokeIn <= 0) {
        s.smokeIn = 0.075;
        fx.smoke?.(s.pos, 0x9aa4ae, 0.55, 0.65);
      }

      // Check terrain/world collision along segment (after clearing the mortar tube) or reaching landing time.
      let hit = false;
      if (s.age > 0.25 && typeof physics?.raycastInto === 'function') {
        _segDir.subVectors(s.pos, s.prev);
        const segLen = _segDir.length();
        if (segLen > 1e-4) {
          _segDir.multiplyScalar(1 / segLen);
          if (physics.raycastInto(s.prev, _segDir, segLen, CG.World, _rayHit)) {
            s.pos.copy(_rayHit.point);
            hit = true;
          }
        }
      }
      // Fallback / exact terminal landing guard (works in flat headless tests too).
      if (!hit && s.age >= s.tof && _curVel.y <= 0) {
        sampleParabola(s.origin, s.vel0, MORTAR_GRAVITY, s.tof, s.pos);
        hit = true;
      }
      if (!hit && s.age > 14) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }

      if (hit) {
        s.active = false;
        s.mesh.visible = false;
        this.lastMortarImpact.copy(s.pos);
        this.lastMortarImpactTof = Math.min(s.age, s.tof + dt);
        this.mortarImpactCount++;
        _blastSpec.radius = MORTAR_BLAST_RADIUS;
        _blastSpec.damage = MORTAR_BLAST_DAMAGE;
        _blastSpec.kind = 'rocket';
        _blastSpec.source = 'emplacement_mortar';
        _blastSpec.team = 'player';
        _blastSpec.scale = 1.6;
        _blastSpec.normal = _up;
        combat.explode(s.pos, _blastSpec);
      }
    }
  }

  private updateAa(dt: number): void {
    let anyActive = false;
    for (let i = 0; i < this.aaPool.length; i++) {
      if (this.aaPool[i]!.active) {
        anyActive = true;
        break;
      }
    }
    if (!anyActive) return;

    const { combat, fx, physics, enemies } = this.ctx;
    const airCount = collectEnemyAircraft(this.ctx, this.airTracks);

    for (let i = 0; i < this.aaPool.length; i++) {
      const s = this.aaPool[i]!;
      if (!s.active) continue;
      s.prev.copy(s.pos);
      s.vel.y -= AA_GRAVITY * dt;
      s.pos.addScaledVector(s.vel, dt);
      const stepDist = s.pos.distanceTo(s.prev);
      s.dist += stepDist;

      s.mesh.position.copy(s.pos);
      _closest.copy(s.pos).add(s.vel);
      s.mesh.lookAt(_closest);

      // 1. Proximity fuze check against every live enemy aircraft (<= 6 m).
      let proxHit = false;
      for (let a = 0; a < airCount; a++) {
        const t = this.airTracks[a]!;
        const dSq = segmentPointDistSq(
          s.prev.x, s.prev.y, s.prev.z,
          s.pos.x, s.pos.y, s.pos.z,
          t.pos.x, t.pos.y, t.pos.z,
          _closest,
        );
        if (dSq <= t.radius * t.radius) {
          s.active = false;
          s.mesh.visible = false;
          this.aaProximityBurstCount++;
          _blastSpec.radius = AA_AIRBURST_RADIUS;
          _blastSpec.damage = AA_AIRBURST_DAMAGE;
          _blastSpec.kind = 'shell';
          _blastSpec.source = 'emplacement_aa';
          _blastSpec.team = 'player';
          _blastSpec.scale = 0.85;
          _blastSpec.normal = undefined;
          combat.explode(_closest, _blastSpec);
          fx.smoke?.(_closest, 0x1a1e24, 2.0, 1.5);
          proxHit = true;
          break;
        }
      }
      if (proxHit) continue;

      // 2. Check direct hit on ground enemy soldier along segment.
      let groundHit = false;
      if (enemies?.alive && s.dist > 2.2) {
        for (let eIdx = 0; eIdx < enemies.alive.length; eIdx++) {
          const e = enemies.alive[eIdx]!;
          if (!e.alive || e.id === 'drone') continue;
          const r = (ENEMIES[e.id]?.radius ?? 0.5) + 0.35;
          const dSq = segmentPointDistSq(
            s.prev.x, s.prev.y, s.prev.z,
            s.pos.x, s.pos.y, s.pos.z,
            e.center.x, e.center.y, e.center.z,
            _closest,
          );
          if (dSq <= r * r) {
            groundHit = true;
            break;
          }
        }
      }

      // 3. Check world geometry collision along segment (ignore own mount within 2.5 m of muzzle).
      if (!groundHit && s.dist > 2.5 && stepDist > 1e-4 && typeof physics?.raycastInto === 'function') {
        _segDir.subVectors(s.pos, s.prev).multiplyScalar(1 / stepDist);
        if (physics.raycastInto(s.prev, _segDir, stepDist, CG.World, _rayHit)) {
          _closest.copy(_rayHit.point);
          groundHit = true;
        }
      }

      if (groundHit) {
        s.active = false;
        s.mesh.visible = false;
        _blastSpec.radius = AA_GROUND_RADIUS;
        _blastSpec.damage = AA_GROUND_DAMAGE;
        _blastSpec.kind = 'shell';
        _blastSpec.source = 'emplacement_aa';
        _blastSpec.team = 'player';
        _blastSpec.scale = 0.48;
        _blastSpec.normal = _up;
        combat.explode(_closest, _blastSpec);
        continue;
      }

      // 4. Max range self-destruct airburst at 800 m.
      if (s.dist >= AA_MAX_RANGE) {
        s.active = false;
        s.mesh.visible = false;
        fx.explosion?.(s.pos, { radius: 3.0, kind: 'shell', scale: 0.55 });
        fx.smoke?.(s.pos, 0x1c2026, 1.8, 1.2);
      }
    }
  }

  private updateGl(dt: number): void {
    const { combat, fx, physics, enemies } = this.ctx;
    for (let i = 0; i < this.glPool.length; i++) {
      const g = this.glPool[i]!;
      if (!g.active) continue;
      g.prev.copy(g.pos);
      g.age += dt;
      sampleParabola(g.origin, g.vel0, GL_GRAVITY, g.age, g.pos);
      _curVel.set(g.vel0.x, g.vel0.y - GL_GRAVITY * g.age, g.vel0.z);

      g.mesh.position.copy(g.pos);
      _closest.copy(g.pos).add(_curVel);
      g.mesh.lookAt(_closest);

      g.smokeIn -= dt;
      if (g.smokeIn <= 0) {
        g.smokeIn = 0.055;
        fx.smoke?.(g.pos, 0x8d959e, 0.28, 0.35);
      }

      let hit = false;
      _segDir.subVectors(g.pos, g.prev);
      const segLen = _segDir.length();

      // Enemy contact check along segment.
      if (enemies?.alive && g.age > 0.04) {
        for (let eIdx = 0; eIdx < enemies.alive.length; eIdx++) {
          const e = enemies.alive[eIdx]!;
          if (!e.alive) continue;
          const r = (ENEMIES[e.id]?.radius ?? 0.5) + 0.32;
          const dSq = segmentPointDistSq(
            g.prev.x, g.prev.y, g.prev.z,
            g.pos.x, g.pos.y, g.pos.z,
            e.center.x, e.center.y, e.center.z,
            _closest,
          );
          if (dSq <= r * r) {
            g.pos.copy(_closest);
            hit = true;
            break;
          }
        }
      }

      // World geometry raycast along segment (after 0.04 s muzzle clearance).
      if (!hit && g.age > 0.04 && segLen > 1e-4 && typeof physics?.raycastInto === 'function') {
        _segDir.multiplyScalar(1 / segLen);
        if (physics.raycastInto(g.prev, _segDir, segLen, CG.World, _rayHit)) {
          g.pos.copy(_rayHit.point);
          hit = true;
        }
      }

      if (!hit && g.age > 9.0) {
        g.active = false;
        g.mesh.visible = false;
        continue;
      }

      if (hit) {
        g.active = false;
        g.mesh.visible = false;
        _blastSpec.radius = GL_BLAST_RADIUS;
        _blastSpec.damage = GL_BLAST_DAMAGE;
        _blastSpec.kind = 'grenade';
        _blastSpec.source = 'emplacement_gl';
        _blastSpec.team = 'player';
        _blastSpec.scale = 0.95;
        _blastSpec.normal = _up;
        combat.explode(g.pos, _blastSpec);
      }
    }
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}

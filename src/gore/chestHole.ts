/**
 * Chest-through hole gore (`spearHand` bare-hand execution): punches a hand-shaped see-through tunnel (~7 cm wide x 5 cm
 * tall) through a man's chest using the shared bore layer (`BreakGore.tunnel` -> `Character.boreThrough`), sprays 1-2
 * pressurized blood jets (`SpurtField`) and small gibs out of his back, pours Overgrowth-style blood streams down both
 * his front and back openings (`SurfaceBloodField`) as the hand retracts, and provides a live bore ray query to verify
 * clear line-of-sight straight through the tunnel (alive or ragdoll).
 */
import * as THREE from 'three';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { HumanoidBone as H } from '../characters/rig';
import { OpenDepth } from '../characters/anatomy/open';
import { clamp, rand, randomInCone } from '../core/math';
import type { BloodField } from './blood';
import type { BreakGore } from './breaks';
import type { ChunkField } from './chunks';
import { CAP_STRIDE, markSevered, rigInfo } from './rigInfo';
import { boneRay, rayBones } from './raycast';
import { epochOf } from './sliced';
import type { SpurtField } from './spurt';
import type { SurfaceBloodField } from './surfaceBlood';

export const ChestHoleTuning = {
  /** Radius of the round bore at 1.85 m height (17 cm skin opening, ~13.2 cm clear daylight, ~1.9 cm flesh/rib ring). */
  radius: 0.085,
  /** Single round bore (no twin separation). */
  twinOffset: 0,
  /** Wall depth (> 1) giving a ~1.9 cm torn muscle & cut-rib ring framing clear daylight. */
  depth: 1.5,
  /** Edge raggedness 0..1. */
  ragged: 0.6,
  /** Fallback front-to-back chest thickness at 1.85 m when exit raycast misses. */
  through: 0.28,
  /** Rear pressurized blood jets out of his back (seconds, power, count). */
  spurtSeconds: 2.2,
  spurtPower: 1.35,
  spurtCount: 2,
  /** Pouring surface blood duration on front and back openings, seconds. */
  bleedDuration: 18,
  /** Tight soak around each rim so vertical Overgrowth streaks read clearly. */
  soak: 0.45,
  soakMost: 0.025,
} as const;

/**
 * Radial thickness of the visible flesh/rib wall inside a bore's skin edge before `op2OpenDepth` reaches
 * `OpenDepth.bone` (0.9, where all interior layers discard to open daylight). Mirrors `anatomy/glsl.ts`.
 */
export function clearWallThickness(radius: number, depth: number): number {
  if (depth <= OpenDepth.bone) return radius;
  const feather = clamp(radius * 0.45, 0.012, 0.04);
  return ((OpenDepth.bone - OpenDepth.skin) / (depth - OpenDepth.skin)) * feather;
}

/** Clear daylight radius of one bore lobe after subtracting the visible flesh/rib inner wall. */
export function clearLobeRadius(radius: number, depth: number = ChestHoleTuning.depth): number {
  return Math.max(0, radius - clearWallThickness(radius, depth));
}

export interface ChestHoleRecord {
  readonly epoch: number;
  readonly bone: number;
  readonly entryLocal: THREE.Vector3;
  readonly exitLocal: THREE.Vector3;
  readonly dirLocal: THREE.Vector3;
  readonly acrossLocal: THREE.Vector3;
  readonly boreRadius: number;
  readonly clearRadius: number;
  readonly twinOffset: number;
  readonly scale: number;
  bleedingBack: boolean;
  bleedingFront: boolean;
  bleeding: boolean;
  readonly spurtIds: number[];
}

export interface WorldChestHole {
  readonly center: THREE.Vector3;
  readonly entry: THREE.Vector3;
  readonly exit: THREE.Vector3;
  readonly dir: THREE.Vector3;
  readonly across: THREE.Vector3;
  readonly clearRadius: number;
  readonly twinOffset: number;
  readonly clearWidth: number;
  readonly clearHeight: number;
  readonly bleedingBack: boolean;
  readonly bleedingFront: boolean;
  readonly bleeding: boolean;
}

export interface BoreRayResult {
  /** True if the ray struck solid tissue/bone on the character; false if it missed or passed cleanly through the hole. */
  hit: boolean;
  /** True if the ray crossed the trunk's hit volume cleanly inside the open daylight chest hole. */
  throughHole: boolean;
  /** Bone index hit when `hit` is true; -1 when `hit` is false. */
  hitBone: number;
  /** Minimum metres of clearance from the daylight tunnel walls along the trunk chord (> 0 when cleanly through). */
  clearMargin: number;
}

const EPS = 1e-9;
const _up = new THREE.Vector3(0, 1, 0);
const _inv = new THREE.Matrix4();
const _dir = new THREE.Vector3();
const _across = new THREE.Vector3();
const _exit = new THREE.Vector3();
const _from = new THREE.Vector3();
const _back = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _jetDir = new THREE.Vector3();
const _jetLocal = new THREE.Vector3();
const _offLocal = new THREE.Vector3();
const _skip = new Uint8Array(64);

const _qEntry = new THREE.Vector3();
const _qExit = new THREE.Vector3();
const _qCenter = new THREE.Vector3();
const _qDir = new THREE.Vector3();
const _qAcross = new THREE.Vector3();
const _qSample = new THREE.Vector3();
const _qLobe = new THREE.Vector3();
const _qRel = new THREE.Vector3();

const isTrunkBone = (bone: number): boolean => bone === H.chest || bone === H.spine || bone === H.hips;

/**
 * Full entry/exit interval `[t0, t1]` of a unit-direction ray intersecting capsule `a..b` of radius `r`.
 * Returns false if the ray misses or lies completely behind `t = 0`.
 */
function rayCapsuleInterval(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r: number,
  out: [number, number],
): boolean {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const aox = ox - ax, aoy = oy - ay, aoz = oz - az;
  const baba = abx * abx + aby * aby + abz * abz;
  const r2 = r * r;
  let tMin = Infinity;
  let tMax = -Infinity;

  const include = (t: number) => {
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  };

  // Infinite cylinder hits clipped to the segment [0, baba].
  if (baba > EPS) {
    const bard = abx * dx + aby * dy + abz * dz;
    const baoa = abx * aox + aby * aoy + abz * aoz;
    const rdoa = dx * aox + dy * aoy + dz * aoz;
    const oaoa = aox * aox + aoy * aoy + aoz * aoz;
    const a = baba - bard * bard;
    if (a > EPS) {
      const b = baba * rdoa - baoa * bard;
      const c = baba * oaoa - baoa * baoa - r2 * baba;
      const h = b * b - a * c;
      if (h >= 0) {
        const sh = Math.sqrt(h);
        for (const t of [(-b - sh) / a, (-b + sh) / a]) {
          const y = baoa + t * bard;
          if (y >= 0 && y <= baba) include(t);
        }
      }
    }
  }

  // End-cap spheres at `a` and `b`.
  for (const [cx, cy, cz] of [[aox, aoy, aoz], [ox - bx, oy - by, oz - bz]] as const) {
    const b = cx * dx + cy * dy + cz * dz;
    const c = cx * cx + cy * cy + cz * cz - r2;
    const h = b * b - c;
    if (h >= 0) {
      const sh = Math.sqrt(h);
      include(-b - sh);
      include(-b + sh);
    }
  }

  if (tMax < 0 || tMin > tMax) return false;
  out[0] = Math.max(0, tMin);
  out[1] = tMax;
  return true;
}

const _interval: [number, number] = [0, 0];

/** Signed clearance of world point `p` inside the twin-lobe daylight bore cross-section (> 0 strictly inside). */
function pointMarginInHole(
  p: THREE.Vector3,
  center: THREE.Vector3,
  dir: THREE.Vector3,
  across: THREE.Vector3,
  twinOffset: number,
  clearRadius: number,
): number {
  let best = -Infinity;
  for (const side of [-1, 1]) {
    _qLobe.copy(center).addScaledVector(across, side * twinOffset);
    _qRel.subVectors(p, _qLobe);
    const along = _qRel.dot(dir);
    _qRel.addScaledVector(dir, -along);
    const margin = clearRadius - _qRel.length();
    if (margin > best) best = margin;
  }
  return best;
}

/**
 * Pure bore ray query against `char` and an optional live `ChestHoleRecord`:
 * tests non-trunk capsules (arms, head, legs) and trunk capsules (`chest`, `spine`, `hips`).
 * A ray crossing the trunk passes cleanly (`hit: false, throughHole: true`) iff every sample along its chord
 * through the trunk lies strictly inside the open daylight cross-section of the chest hole and no other bone blocks it.
 */
export function queryChestHoleRay(
  char: Pick<CharacterInstance, 'rig' | 'bones' | 'severed' | 'root'>,
  record: ChestHoleRecord | null,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist = 4,
  trunkOnly = false,
): BoreRayResult {
  char.root.updateMatrixWorld(true);
  const info = rigInfo(char.rig);
  _dir.copy(dir).normalize();

  // 1. Check non-trunk bones first (arms/hands/head/legs are not bored and can block the hole).
  let hitOther = false;
  let otherDist = Infinity;
  let otherBone = -1;
  if (!trunkOnly) {
    markSevered(info, char.severed, _skip);
    for (let i = 0; i < info.count; i++) if (isTrunkBone(i)) _skip[i] = 1;
    hitOther = rayBones(info, char.bones, _skip, origin.x, origin.y, origin.z, _dir.x, _dir.y, _dir.z, maxDist);
    otherDist = hitOther ? boneRay.distance : Infinity;
    otherBone = hitOther ? boneRay.bone : -1;
  }

  // 2. Check trunk capsules and gather the full chord [trunkEnter, trunkExit] through the torso.
  markSevered(info, char.severed, _skip);
  for (let i = 0; i < info.count; i++) if (!isTrunkBone(i)) _skip[i] = 1;
  let trunkEnter = Infinity;
  let trunkExit = -Infinity;
  let trunkBone = -1;
  const caps = info.caps;
  for (let c = 0; c < info.capCount; c++) {
    const bone = info.capBone[c]!;
    if (_skip[bone] === 1) continue;
    const m = char.bones[bone]!.matrixWorld.elements;
    const scale = Math.sqrt(m[0]! * m[0]! + m[1]! * m[1]! + m[2]! * m[2]!);
    if (scale < 1e-4) continue;
    const o = c * CAP_STRIDE;
    const fx = caps[o]!, fy = caps[o + 1]!, fz = caps[o + 2]!;
    const tx = caps[o + 3]!, ty = caps[o + 4]!, tz = caps[o + 5]!;
    const ax = m[0]! * fx + m[4]! * fy + m[8]! * fz + m[12]!;
    const ay = m[1]! * fx + m[5]! * fy + m[9]! * fz + m[13]!;
    const az = m[2]! * fx + m[6]! * fy + m[10]! * fz + m[14]!;
    const bx = m[0]! * tx + m[4]! * ty + m[8]! * tz + m[12]!;
    const by = m[1]! * tx + m[5]! * ty + m[9]! * tz + m[13]!;
    const bz = m[2]! * tx + m[6]! * ty + m[10]! * tz + m[14]!;
    if (!rayCapsuleInterval(origin.x, origin.y, origin.z, _dir.x, _dir.y, _dir.z, ax, ay, az, bx, by, bz, caps[o + 6]! * scale, _interval)) continue;
    if (_interval[0] > maxDist) continue;
    if (_interval[0] < trunkEnter) {
      trunkEnter = _interval[0];
      trunkBone = bone;
    }
    if (_interval[1] > trunkExit) trunkExit = Math.min(maxDist, _interval[1]);
  }

  // Ray hits nothing on the trunk.
  if (trunkBone < 0) {
    return hitOther
      ? { hit: true, throughHole: false, hitBone: otherBone, clearMargin: -1 }
      : { hit: false, throughHole: false, hitBone: -1, clearMargin: 0 };
  }

  // A non-trunk bone (e.g. his hand or forearm) sits in front of the trunk and blocks the ray.
  if (hitOther && otherDist <= trunkEnter) {
    return { hit: true, throughHole: false, hitBone: otherBone, clearMargin: -1 };
  }

  // No open chest hole on this body: trunk blocks the ray.
  if (!record || record.clearRadius <= 0) {
    return { hit: true, throughHole: false, hitBone: trunkBone, clearMargin: -1 };
  }

  const chest = char.bones[record.bone];
  if (!chest) return { hit: true, throughHole: false, hitBone: trunkBone, clearMargin: -1 };
  chest.updateWorldMatrix(true, false);
  _qEntry.copy(record.entryLocal).applyMatrix4(chest.matrixWorld);
  _qExit.copy(record.exitLocal).applyMatrix4(chest.matrixWorld);
  _qCenter.addVectors(_qEntry, _qExit).multiplyScalar(0.5);
  _qDir.copy(record.dirLocal).transformDirection(chest.matrixWorld).normalize();
  _qAcross.copy(record.acrossLocal).transformDirection(chest.matrixWorld).normalize();

  // Check every point along the trunk chord against the twin-bore daylight cross-section.
  const SAMPLES = 9;
  let minMargin = Infinity;
  for (let i = 0; i < SAMPLES; i++) {
    const f = i / (SAMPLES - 1);
    const t = trunkEnter + (trunkExit - trunkEnter) * f;
    _qSample.copy(origin).addScaledVector(_dir, t);
    const m = pointMarginInHole(_qSample, _qCenter, _qDir, _qAcross, record.twinOffset, record.clearRadius);
    if (m < minMargin) minMargin = m;
  }

  if (minMargin > 0) {
    // Passed straight through the open chest hole, unless a non-trunk bone behind it (e.g. back-side limb) catches it.
    if (hitOther && otherDist >= trunkExit) {
      return { hit: true, throughHole: false, hitBone: otherBone, clearMargin: minMargin };
    }
    return { hit: false, throughHole: true, hitBone: -1, clearMargin: minMargin };
  }
  return { hit: true, throughHole: false, hitBone: trunkBone, clearMargin: minMargin };
}

export class ChestHoleGore {
  private readonly records = new WeakMap<CharacterInstance, ChestHoleRecord>();
  /** Counters for tests and diagnostics. */
  readonly made = { holes: 0, spurts: 0, gibs: 0, bleeds: 0 };

  constructor(
    private readonly ctx: Ctx,
    _breaks: BreakGore,
    private readonly blood: BloodField,
    private readonly chunks: ChunkField,
    private readonly spurts: SpurtField,
    private readonly surfaceBlood: SurfaceBloodField,
  ) {}

  /** Active chest-hole record on `char`, or null if none (or if the body was reused for a new epoch). */
  recordOf(char: CharacterInstance): ChestHoleRecord | null {
    const rec = this.records.get(char);
    if (!rec) return null;
    if (rec.epoch !== epochOf(char)) {
      this.records.delete(char);
      return null;
    }
    return rec;
  }

  /**
   * Punches a 17 cm round see-through chest tunnel (~13.2 cm clear daylight) through `char`'s chest from `entryWorld`
   * along unit `dirWorld` using two direct `char.boreThrough` calls (entry along `dir`, exit along `-dir`) and sets
   * `char.cleanBores(true)`. Launches 2 pressurized rear `spurt` jets, mist, splatter and gibs out of his back.
   */
  punch(
    char: CharacterInstance,
    entryWorld: THREE.Vector3,
    dirWorld: THREE.Vector3,
    acrossWorld?: THREE.Vector3,
  ): WorldChestHole | null {
    const chest = char.bones[H.chest];
    if (!chest || !char.boreThrough) return null;
    char.root.updateMatrixWorld(true);
    const scale = char.rig.height / 1.85;
    const T = ChestHoleTuning;

    _dir.copy(dirWorld).normalize();
    if (acrossWorld && acrossWorld.lengthSq() > 1e-6) {
      _across.copy(acrossWorld).addScaledVector(_dir, -acrossWorld.dot(_dir));
      if (_across.lengthSq() < 1e-6) _across.crossVectors(_up, _dir);
      _across.normalize();
    } else {
      _across.crossVectors(_up, _dir);
      if (_across.lengthSq() < 1e-6) _across.set(1, 0, 0);
      else _across.normalize();
    }

    // Locate the exit on his back by raycasting back toward the front along -dir against trunk capsules.
    const reach = 0.7 * scale;
    _from.copy(entryWorld).addScaledVector(_dir, reach);
    _back.copy(_dir).negate();
    const info = rigInfo(char.rig);
    markSevered(info, char.severed, _skip);
    for (let i = 0; i < info.count; i++) if (!isTrunkBone(i)) _skip[i] = 1;
    if (rayBones(info, char.bones, _skip, _from.x, _from.y, _from.z, _back.x, _back.y, _back.z, reach - 0.02)) {
      _exit.copy(_from).addScaledVector(_back, boneRay.distance);
    } else {
      _exit.copy(entryWorld).addScaledVector(_dir, T.through * scale);
    }

    // Two round bores directly on HB.chest (entry along axis, exit along reverse axis) with per-body clean daylight.
    const boreRadius = T.radius * scale;
    const twinOffset = T.twinOffset * scale;
    char.cleanBores?.(true);
    const openedEntry = char.boreThrough(H.chest, entryWorld, _dir, boreRadius, 0, T.depth, T.ragged);
    const openedExit = char.boreThrough(H.chest, _exit, _back, boreRadius, 0, T.depth, T.ragged);
    if (!openedEntry && !openedExit) return null;

    // Store geometry in `HB.chest` local frame so it rides sway and ragdoll collapse intact.
    chest.updateWorldMatrix(true, false);
    _inv.copy(chest.matrixWorld).invert();
    const entryLocal = entryWorld.clone().applyMatrix4(_inv);
    const exitLocal = _exit.clone().applyMatrix4(_inv);
    const dirLocal = _dir.clone().transformDirection(_inv).normalize();
    const acrossLocal = _across.clone().transformDirection(_inv).normalize();

    const spurtIds: number[] = [];
    // 2 pressurized arterial jets blasting backward out of his back.
    const spurtAngles = T.spurtCount >= 2 ? [-0.12, 0.14] : [0];
    for (let i = 0; i < spurtAngles.length; i++) {
      const ang = spurtAngles[i]!;
      _jetDir.copy(_dir).addScaledVector(_across, ang).addScaledVector(_up, 0.08 + i * 0.06).normalize();
      _jetLocal.copy(_jetDir).transformDirection(_inv).normalize();
      _offLocal.copy(exitLocal).addScaledVector(acrossLocal, (i === 0 ? -0.01 : 0.012) * scale);
      const id = this.spurts.start(chest, _offLocal, _jetLocal, char.root, T.spurtSeconds, T.spurtPower, 0.14);
      if (id > 0) {
        spurtIds.push(id);
        this.made.spurts++;
      }
    }

    // Rear burst of blood, mist, wall splatter and gibs blown out of his back.
    const { fx } = this.ctx;
    fx.bloodHit(_exit, _dir, 2.2);
    fx.bloodSpray?.(_exit, _dir, 1.4);
    fx.bloodMist(_exit, 0.55, 'blowout');
    fx.boneFlecks?.(_exit, _dir, 10);
    this.blood.fan(_exit, _dir, 1.8);
    this.blood.sheetBehind(_exit, _dir, 1.5);
    this.blood.splatterAlong(_exit, _dir, 7, 7, 0.6);
    this.blood.spray(_exit, _dir, 18, 7.5, 0.42, 0.14);
    this.blood.stainBelow(_exit, 0.85);

    const gibs: readonly (readonly ['meat' | 'boneSliver', number])[] = [
      ['meat', 0.032], ['meat', 0.026], ['meat', 0.022], ['meat', 0.02], ['meat', 0.018],
      ['boneSliver', 0.03], ['boneSliver', 0.035], ['boneSliver', 0.04],
    ];
    for (const [kind, size] of gibs) {
      randomInCone(_dir, 0.48, _vel).multiplyScalar(rand(3.2, 6.8));
      _vel.y += rand(0.3, 1.5);
      this.chunks.spawn(kind, _exit.x, _exit.y, _exit.z, _vel.x, _vel.y, _vel.z, size * scale);
      this.made.gibs++;
    }

    // Entry burst at the front sternum.
    fx.bloodHit(entryWorld, _back, 1.2);
    this.blood.spray(entryWorld, _back, 6, 3.2, 0.55, 0.1);
    this.blood.stainBelow(entryWorld, 0.7);
    char.setBloodiness(Math.max((char as { bloodiness?: number }).bloodiness ?? 0, 0.55));

    const record: ChestHoleRecord = {
      epoch: epochOf(char),
      bone: H.chest,
      entryLocal,
      exitLocal,
      dirLocal,
      acrossLocal,
      boreRadius,
      clearRadius: clearLobeRadius(boreRadius, T.depth),
      twinOffset,
      scale,
      bleedingBack: false,
      bleedingFront: false,
      bleeding: false,
      spurtIds,
    };
    this.records.set(char, record);
    this.made.holes++;
    return this.worldHole(char);
  }

  /**
   * Starts tier-3 Overgrowth-style pouring surface blood (`SurfaceBloodField.bleedWound`) from the named end:
   * - `'back'` (at DEEP): exit lower lip, running down his back past the forearm.
   * - `'front'` (at CLEAR): entry lower lip, plus the front gush (`fx.bloodHit`, `blood.spray`, `blood.bleed` on both ends).
   */
  bleed(char: CharacterInstance, end: 'back' | 'front'): boolean {
    const rec = this.recordOf(char);
    if (!rec) return false;
    const chest = char.bones[rec.bone];
    if (!chest) return false;
    char.root.updateMatrixWorld(true);
    chest.updateWorldMatrix(true, false);
    const T = ChestHoleTuning;

    const entry = _from.copy(rec.entryLocal).applyMatrix4(chest.matrixWorld);
    const exit = _exit.copy(rec.exitLocal).applyMatrix4(chest.matrixWorld);
    const dir = _dir.copy(rec.dirLocal).transformDirection(chest.matrixWorld).normalize();
    const frontNormal = _back.copy(dir).negate();
    const lipDrop = rec.boreRadius * 0.85;

    if (end === 'back') {
      _pt.copy(exit);
      _pt.y -= lipDrop;
      this.surfaceBlood.bleedWound(char, {
        bone: rec.bone,
        point: _pt,
        normal: dir,
        tier: 3,
        duration: T.bleedDuration,
        withSpurt: false,
        soak: T.soak,
        soakMost: T.soakMost,
      });
      rec.bleedingBack = true;
    } else {
      _pt.copy(entry);
      _pt.y -= lipDrop;
      this.surfaceBlood.bleedWound(char, {
        bone: rec.bone,
        point: _pt,
        normal: frontNormal,
        tier: 3,
        duration: T.bleedDuration,
        withSpurt: false,
        soak: T.soak,
        soakMost: T.soakMost,
      });

      // Wet pull-out gush and falling drops out of both ends.
      this.ctx.fx.bloodHit(entry, frontNormal, 1.0);
      this.blood.spray(entry, frontNormal, 7, 3.0, 0.5, 0.1);
      this.blood.bleed(chest, entry, 9, 0.25, char.root);
      this.blood.bleed(chest, exit, 9, 0.25, char.root);
      rec.bleedingFront = true;
    }

    rec.bleeding = rec.bleedingBack && rec.bleedingFront;
    this.made.bleeds++;
    return true;
  }

  /** Live world-space chest hole geometry (tracks `HB.chest` while standing, swaying, or collapsed as a ragdoll). */
  worldHole(char: CharacterInstance): WorldChestHole | null {
    const rec = this.recordOf(char);
    if (!rec) return null;
    const chest = char.bones[rec.bone];
    if (!chest) return null;
    char.root.updateMatrixWorld(true);
    chest.updateWorldMatrix(true, false);
    const entry = rec.entryLocal.clone().applyMatrix4(chest.matrixWorld);
    const exit = rec.exitLocal.clone().applyMatrix4(chest.matrixWorld);
    const center = new THREE.Vector3().addVectors(entry, exit).multiplyScalar(0.5);
    const dir = rec.dirLocal.clone().transformDirection(chest.matrixWorld).normalize();
    const across = rec.acrossLocal.clone().transformDirection(chest.matrixWorld).normalize();
    return {
      center,
      entry,
      exit,
      dir,
      across,
      clearRadius: rec.clearRadius,
      twinOffset: rec.twinOffset,
      clearWidth: 2 * (rec.twinOffset + rec.clearRadius),
      clearHeight: 2 * rec.clearRadius,
      bleedingBack: rec.bleedingBack,
      bleedingFront: rec.bleedingFront,
      bleeding: rec.bleeding,
    };
  }

  /** Bore ray query: returns whether a world ray hits solid body or passes cleanly through the open chest hole. */
  queryRay(char: CharacterInstance, origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 4, trunkOnly = false): BoreRayResult {
    return queryChestHoleRay(char, this.recordOf(char), origin, dir, maxDist, trunkOnly);
  }
}

/**
 * The katana's stab wound (owner, 2026-12-06: "a gaping wound ... a clean hole all the way through the torso where the stab
 * landed, and then it should bleed and run blood down it"). A thrust of the katana (`sword_stab`, the flurry's stabs) that
 * lands in a trunk bores a hole through him along the blade's line with the bores rounds use (`Character.boreThrough`):
 * two bores side by side along the blade's edge, so the hole is taller than wide, a slot the blade's shape. It then bleeds
 * from where it went in and where it came out (`SurfaceBloodField.bleedWound`, the Overgrowth streaks).
 *
 * Read off the hit alone (its source, bone, point and direction, all on the co-op wire), so every screen draws the same.
 * Pure numbers and rules here, tested in Node (`stabHole.test.ts`); `Gore.stabHole` does the drawing.
 */
import * as THREE from 'three';
import type { CharacterInstance, DamageInfo } from '../core/contracts';
import { HumanoidBone as H } from '../characters/rig';
import { DevFlags } from '../core/devflags';
import { findNearestTri, type WalkMesh } from '../characters/anatomy/bloodSurface';

export interface StabBladeSpec {
  readonly slot: { readonly half: number; readonly radius: number; readonly depth: number };
  readonly exit: { readonly half: number; readonly radius: number };
  readonly radius: number;
  readonly offset: number;
  readonly ragged: number;
  readonly bleed: number;
  readonly soak: number;
  readonly soakMost: number;
}

export type StabBlade = 'katana' | 'knife';

export const STAB_HOLE = {
  /**
   * The slot the blade leaves where it goes in and where it comes out, in the skin and what the body wears: a puncture
   * (`WoundKind.hole`) and an exit (`WoundKind.exit`) drawn long, as a gash is (clean straight sides, pointed ends), `half` up
   * and down along the edge and `radius` across at its widest: 6 cm tall and 3 cm wide. Not a gash: a gash keeps the
   * meat under it (it is a cut, not a hole), which closed both ends of the tunnel.
   */
  slot: { half: 0.03, radius: 0.015, depth: 0.09 },
  /** The far end: a little wider and longer, the blade's widest part having gone through. */
  exit: { half: 0.034, radius: 0.018 },
  /**
   * The tunnel between them: bores side by side along the edge, each `radius`, `offset` either side of the middle, inside
   * the slot (a bore wider than the slot cuts its own round outline in the skin round it).
   */
  radius: 0.015,
  offset: 0.015,
  /** The tunnel's edge: a blade's clean cut (a round's bore is 0.6, torn). */
  ragged: 0.15,
  /** A stab landing this near a hole already in him (metres, in the struck bone's frame) opens no new one: it bleeds again. */
  same: 0.045,
  /** Holes kept a body: each is two of its 12 openings (bands, bores and burn points share them) and two of its 32 wounds. */
  perBody: 2,
  /** How long both ends bleed on a living man, seconds. */
  bleed: 16,
  /** The soak round each end's bleed, as a share of a plain wound's: the streaks running down are the blood, not a stain. */
  soak: 0.4,
  /** The farthest that soak reaches past the hole's lower end, metres, however much he has bled (as `GASH.soakMost`). */
  soakMost: 0.02,
  /** The pull-out on a kill: a gush out of the hole, back and down, and drops off its lower lip. */
  gush: { jet: 0.75, drops: 5 },
} as const;

/** Shiv / knife stab slot: ~1.5 cm wide by ~3 cm long (`2 * radius` by `2 * half`). */
export const STAB_KNIFE: StabBladeSpec = {
  slot: { half: 0.015, radius: 0.0075, depth: 0.065 },
  exit: { half: 0.017, radius: 0.009 },
  radius: 0.008,
  offset: 0.0075,
  ragged: 0.14,
  bleed: 12,
  soak: 0.4,
  soakMost: 0.016,
};

export const STAB_BLADES: Readonly<Record<StabBlade, StabBladeSpec>> = {
  katana: STAB_HOLE,
  knife: STAB_KNIFE,
};

export interface StabConfig {
  blade: StabBlade;
  spec: StabBladeSpec;
  through: boolean;
  energy: boolean;
  snap: boolean;
  edge?: THREE.Vector3;
}

const _cfg: StabConfig = { blade: 'katana', spec: STAB_HOLE, through: true, energy: false, snap: false };

/** A stab of the katana: its right-click thrust, or one of the flurry's stabs. Not the energy blade: it cauterizes. */
export function isKatanaThrust(d: Pick<DamageInfo, 'type' | 'source' | 'vaporize'>): boolean {
  return d.type === 'slash' && !d.vaporize && (d.source === 'sword_stab' || d.source === 'sword_flurry');
}

/** The trunk's bones on a man, which a combat katana thrust bores through: hips, spine, chest. */
export const isTrunkBone = (bone: number | undefined): boolean => bone === H.hips || bone === H.spine || bone === H.chest;

/** Bones that can take a stab hole: trunk, neck, and head. */
export const isStabBone = (bone: number | undefined): boolean =>
  bone === H.hips || bone === H.spine || bone === H.chest || bone === H.neck || bone === H.head;

/**
 * Resolves the blade spec and options for any stab that should leave a real stab hole:
 * - explicit `d.stab` (execution stabs: knife or katana, trunk/neck/head, through or entry-only, steel or energy);
 * - combat katana thrusts (`sword_stab`, `sword_flurry`) in the trunk (steel or energy).
 * Returns null if the hit is not a stab hole.
 */
export function stabConfigOf(
  d: Pick<DamageInfo, 'type' | 'source' | 'vaporize' | 'bone' | 'stab'>,
  out: StabConfig = _cfg,
): StabConfig | null {
  if (!DevFlags.stabHole || d.type !== 'slash') return null;
  if (d.stab && isStabBone(d.bone)) {
    out.blade = d.stab.blade;
    out.spec = STAB_BLADES[d.stab.blade];
    out.through = d.stab.through === true;
    out.energy = d.vaporize === true;
    out.snap = d.stab.snap === true;
    out.edge = d.stab.edge;
    return out;
  }
  if ((d.source === 'sword_stab' || d.source === 'sword_flurry') && isTrunkBone(d.bone)) {
    out.blade = 'katana';
    out.spec = STAB_HOLE;
    out.through = true;
    out.energy = d.vaporize === true;
    out.snap = false;
    out.edge = undefined;
    return out;
  }
  return null;
}

/** Whether a stab draws a hole: a katana thrust in the trunk, or an explicit stab on trunk/neck/head. */
export function stabHoles(d: Pick<DamageInfo, 'type' | 'source' | 'vaporize' | 'bone' | 'stab'>): boolean {
  return stabConfigOf(d) !== null;
}

/**
 * The line along the blade's edge at a stab going `dir`: `preferred` when given (projected square to `dir`), else
 * the world's up square to the blade (or world x for a vertical stab). Written to `out` and returned.
 */
export function edgeOf(dir: THREE.Vector3, out: THREE.Vector3, preferred?: THREE.Vector3): THREE.Vector3 {
  if (preferred && preferred.lengthSq() > 1e-6) {
    out.copy(preferred).addScaledVector(dir, -preferred.dot(dir));
    if (out.lengthSq() > 1e-4) return out.normalize();
  }
  out.set(0, 1, 0).addScaledVector(dir, -dir.y);
  if (out.lengthSq() < 1e-4) out.set(1, 0, 0).addScaledVector(dir, -dir.x);
  return out.normalize();
}

/**
 * Builds an orthonormal `(outDir, outEdge)` stab frame. When `preferred` is given (e.g. horizontal left-to-right on
 * a neck stab), `outEdge` keeps `preferred`'s exact direction and `outDir` is orthogonalized against it so `placeWound`
 * never tilts the slot's long axis away from `preferred`.
 */
export function alignStabFrame(
  dir: THREE.Vector3,
  preferred: THREE.Vector3 | undefined,
  outDir: THREE.Vector3,
  outEdge: THREE.Vector3,
): void {
  if (dir.lengthSq() > 1e-8) outDir.copy(dir).normalize();
  else outDir.set(0, 0, -1);
  if (preferred && preferred.lengthSq() > 1e-6) {
    outEdge.copy(preferred).normalize();
    outDir.addScaledVector(outEdge, -outDir.dot(outEdge));
    if (outDir.lengthSq() < 1e-4) {
      outDir.set(0, -1, 0).addScaledVector(outEdge, outEdge.y);
      if (outDir.lengthSq() < 1e-4) outDir.set(0, 0, -1).addScaledVector(outEdge, outEdge.z);
    }
    outDir.normalize();
    return;
  }
  edgeOf(outDir, outEdge);
}

interface WalkChar {
  readonly a?: {
    readonly walkMesh?: WalkMesh | null;
    readonly bindPositions?: readonly THREE.Vector3[];
  };
}

const _snapInv = new THREE.Matrix4();
const _snapBary = new Float32Array(3);
const _snapLocal = new THREE.Vector3();
const _snapN = new THREE.Vector3();

/**
 * Snaps a world-space stab entry point onto the nearest skin triangle of `char`'s `WalkMesh` (searching across all
 * bones so joint points like the neck/collar notch land cleanly on skin), clamped within `maxSnap` metres of the
 * blade's entry point. Also writes an inward surface direction into `outDir` when snapped. Zero allocations.
 */
export function snapStabToSkin(
  char: CharacterInstance,
  bone: number,
  worldPoint: THREE.Vector3,
  worldDir: THREE.Vector3,
  maxSnap: number,
  outPoint: THREE.Vector3,
  outDir: THREE.Vector3,
): boolean {
  outPoint.copy(worldPoint);
  if (worldDir.lengthSq() > 1e-8) outDir.copy(worldDir).normalize();
  else outDir.set(0, 0, -1);

  const bObj = char.bones[bone];
  const a = (char as unknown as WalkChar).a;
  const mesh = a?.walkMesh;
  const bind = a?.bindPositions?.[bone];
  if (!bObj || !mesh || !bind || mesh.triCount === 0) return false;

  bObj.updateWorldMatrix(true, false);
  _snapInv.copy(bObj.matrixWorld).invert();
  _snapLocal.copy(worldPoint).applyMatrix4(_snapInv);
  const bx = _snapLocal.x + bind.x;
  const by = _snapLocal.y + bind.y;
  const bz = _snapLocal.z + bind.z;

  // Search full mesh (-1) so points sitting at a head/neck/shoulder joint find the nearest skin regardless of bone owner.
  const tri = findNearestTri(mesh, -1, bx, by, bz, _snapBary);
  if (tri < 0) return false;

  const p = tri * 9;
  const b0 = _snapBary[0]!, b1 = _snapBary[1]!, b2 = _snapBary[2]!;
  const sx = mesh.triPos[p]! * b0 + mesh.triPos[p + 3]! * b1 + mesh.triPos[p + 6]! * b2;
  const sy = mesh.triPos[p + 1]! * b0 + mesh.triPos[p + 4]! * b1 + mesh.triPos[p + 7]! * b2;
  const sz = mesh.triPos[p + 2]! * b0 + mesh.triPos[p + 5]! * b1 + mesh.triPos[p + 8]! * b2;

  let dx = sx - bx, dy = sy - by, dz = sz - bz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > maxSnap && dist > 1e-6) {
    const k = maxSnap / dist;
    dx *= k; dy *= k; dz *= k;
  }

  _snapLocal.set(bx + dx - bind.x, by + dy - bind.y, bz + dz - bind.z);
  outPoint.copy(_snapLocal).applyMatrix4(bObj.matrixWorld);

  // Inward surface normal from the snapped triangle (negated outward face normal, transformed to world space).
  const n3 = tri * 3;
  _snapN.set(-mesh.triNormal[n3]!, -mesh.triNormal[n3 + 1]!, -mesh.triNormal[n3 + 2]!).transformDirection(bObj.matrixWorld);
  if (_snapN.lengthSq() > 1e-6) outDir.copy(_snapN).normalize();
  return true;
}

/**
 * The holes a body has, in the struck bone's frame: a stab within `STAB_HOLE.same` of one is the same hole. `epoch` is the
 * body's (a pooled body given back starts again).
 */
export class StabBook {
  epoch = -1;
  count = 0;
  /** bone, x, y, z a hole. */
  readonly at = new Float32Array(STAB_HOLE.perBody * 4);

  /** Index of the hole near (`bone`, local point), or -1. `scale`: the body's height over 1.85 m. */
  near(bone: number, x: number, y: number, z: number, scale: number): number {
    const r = STAB_HOLE.same * scale;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      if (this.at[o] !== bone) continue;
      if (Math.hypot(this.at[o + 1]! - x, this.at[o + 2]! - y, this.at[o + 3]! - z) <= r) return i;
    }
    return -1;
  }

  /** Adds a hole; false when the body already has `perBody`. */
  add(bone: number, x: number, y: number, z: number): boolean {
    if (this.count >= STAB_HOLE.perBody) return false;
    const o = this.count++ * 4;
    this.at[o] = bone;
    this.at[o + 1] = x;
    this.at[o + 2] = y;
    this.at[o + 3] = z;
    return true;
  }

  reset(epoch: number): void {
    this.epoch = epoch;
    this.count = 0;
  }
}

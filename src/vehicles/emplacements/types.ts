/**
 * Shared types and HUD bridge for player-usable emplacements (`mg`, `mortar`, `aa`, `gl`).
 * Keeping HUD state in a WeakMap keyed by `GunnerSeat` avoids modifying `src/vehicles/seat.ts`.
 */
import * as THREE from 'three';
import type { GunnerSeat } from '../seat';

export type EmplacementKind = 'mg' | 'mortar' | 'aa' | 'gl';

/** Hand pose name mapped to `HANDS` in `src/weapons/viewmodels/poses.ts`. */
export type EmplacementHandPose = 'foregrip' | 'grip' | 'support' | 'cup' | 'pinch' | 'ball' | 'open' | 'radio' | 'relaxed';

/** Per-emplacement extra HUD state read by `GunnerHud` when `tone === 'mount'`. Zero allocation per frame. */
export interface MountHudState {
  kind: EmplacementKind;
  /** True for weapons that use ammo/cycle rather than barrel heat (mortar, gl). */
  hideHeat: boolean;
  /** Mortar set range in metres (40..350), or NaN for non-mortar mounts. */
  mortarRangeM: number;
  /** Mortar predicted flight time in seconds, or NaN. */
  mortarTofS: number;
  /** World-space AA lead marker positions for live enemy aircraft. */
  leadPips: readonly (readonly [number, number, number])[];
}

const mountHudMap = new WeakMap<GunnerSeat, MountHudState>();

export function setMountHud(seat: GunnerSeat, state: MountHudState): void {
  mountHudMap.set(seat, state);
}

export function getMountHud(seat: GunnerSeat): MountHudState | null {
  return mountHudMap.get(seat) ?? null;
}

export function clearMountHud(seat: GunnerSeat): void {
  mountHudMap.delete(seat);
}

/**
 * Common articulated scene graph returned by each procedural emplacement model builder.
 * Convention: `root` sits at the emplacement ground position (`y = 0` = floor).
 * Forward downrange at `yaw = 0` is `-Z`, right is `+X`, up is `+Y`.
 */
export interface EmplacementModelRig {
  readonly kind: Exclude<EmplacementKind, 'mg'>;
  /** World-placed root at `spec.pos`. */
  readonly root: THREE.Group;
  /** Ground-anchored static structure rotated to `spec.yaw`. */
  readonly base: THREE.Group;
  /** Traversing assembly rotated on Y to live `yaw`. */
  readonly turret: THREE.Group;
  /** Elevating assembly inside `turret` rotated on X. */
  readonly elevation: THREE.Group;
  /** Charred wrecked silhouette shown when `destroyed === true`. */
  readonly wreck: THREE.Group;
  /** Named sockets (muzzle, muzzleL, muzzleR, handL, handR, handRDrop, handLCan, etc.). */
  readonly sockets: Record<string, THREE.Object3D>;
  /** Named articulated sub-parts for recoil, elevation wheel spin, shell drop, reload can swap, etc. */
  readonly parts: Record<string, THREE.Group>;
  /** Total mesh draw calls in the intact model. */
  readonly draws: number;
  /** Disposes all geometries created for this rig. */
  dispose(): void;
}

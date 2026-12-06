import * as THREE from 'three';
import { clamp, rand } from '../../core/math';
import type { FxCore } from '../core';

/** Bright arterial tone for drops and wound mist shed from pressurized arterial spurts. */
const ARTERIAL_TONE = 1;
/** Half-width of a shed arterial drop strand (m) at size = 1. */
const DROP_HALF = 0.010;
/** Stain quad size relative to a shed drop's half-width. */
const DROP_STAIN_SCALE = 15;

/**
 * One bright arterial drop shed from an arterial blood jet (at tear points between pulse slugs,
 * off the aged tail, or dribbling slowly off the underside of the arc at the end of a beat).
 * Uses `BloodLayer.add` so it flies with drag, catches scene lighting, and stains where it lands.
 */
export function bloodJetDrop(
  core: FxCore,
  position: THREE.Vector3,
  velocity: THREE.Vector3,
  size = 1,
  floor?: number,
): void {
  const { x, y, z } = position;
  const ground = floor !== undefined && floor > -1e3 ? floor : core.floorAt(x, y, z);
  const b = core.blood.begin(core.bloodNow, ground, null, ARTERIAL_TONE);
  const s = clamp(size, 0.45, 1.65);
  const half = DROP_HALF * s * rand(0.75, 1.25);
  // Short trail so slow underside drops read as plump liquid teardrops rather than thin needles.
  const trail = rand(0.018, 0.036) * (0.75 + 0.3 * s);
  const drag = rand(0.55, 1.15);
  const l = b.add(
    x,
    y,
    z,
    velocity.x + rand(-0.32, 0.32),
    velocity.y + rand(-0.22, 0.18),
    velocity.z + rand(-0.32, 0.32),
    half,
    trail,
    drag,
  );
  if (l.nx !== 0 || l.ny !== 0 || l.nz !== 0) {
    core.stains.book(core.bloodNow + l.time, l, half * DROP_STAIN_SCALE);
  }
}

/**
 * One faint, short arterial mist record puffed right at the wound on each strong systolic beat.
 */
export function bloodJetMist(
  core: FxCore,
  position: THREE.Vector3,
  dir: THREE.Vector3,
  strength = 1,
): void {
  const s = clamp(strength, 0.2, 1.3);
  const { x, y, z } = position;
  const b = core.blood.begin(core.bloodNow, -1e6, null, ARTERIAL_TONE);
  const spd = rand(1.4, 2.5) * (0.7 + 0.35 * s);
  b.mist(
    x + dir.x * 0.03,
    y + dir.y * 0.03,
    z + dir.z * 0.03,
    dir.x * spd + rand(-0.25, 0.25),
    dir.y * spd + rand(-0.14, 0.25),
    dir.z * spd + rand(-0.25, 0.25),
    rand(0.065, 0.105) * (0.8 + 0.28 * s),
    rand(0.18, 0.28),
    rand(5.2, 7.2),
    clamp(rand(0.28, 0.42) * s, 0.16, 0.48),
  );
}

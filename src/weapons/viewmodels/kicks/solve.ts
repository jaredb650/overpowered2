/**
 * The leg's two-bone solve as pure functions (plan 4.2), used by `legs.ts` to place the meshes and by `metrics.ts` to measure
 * a kick, plus the small curve helpers the pose files share. No mesh, no `Kit`, no rig.
 */
import * as THREE from 'three';

/** Thigh and shin lengths, metres (6.2). */
export const THIGH = 0.44;
export const SHIN = 0.43;
/** The furthest the solve lets the ankle be from the hip; past it the hip is pulled toward the foot. */
export const LEG_REACH = (THIGH + SHIN) * 0.985;

const _d = new THREE.Vector3();
const _up = new THREE.Vector3();
const _hip = new THREE.Vector3();

/**
 * The hip the solve actually uses: `hip` pulled toward `ankle` when the ankle is out of reach (the hip is never in the
 * picture, so this is never seen). Writes `out` and returns it; `hip` is not changed.
 */
export function hipOf(hip: THREE.Vector3, ankle: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(hip);
  _d.subVectors(ankle, out);
  const d = _d.length();
  if (d > LEG_REACH) out.addScaledVector(_d, 1 - LEG_REACH / d);
  return out;
}

/**
 * The knee of a leg from its hip, ankle and pole (the direction the knee bends toward), into `out`. The hip is pulled as
 * `hipOf` says first. Pure: no input is changed.
 */
export function kneeOf(hip: THREE.Vector3, ankle: THREE.Vector3, pole: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  hipOf(hip, ankle, _hip);
  _d.subVectors(ankle, _hip);
  const d = Math.min(_d.length(), LEG_REACH);
  _d.normalize();
  const a = (THIGH * THIGH - SHIN * SHIN + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, THIGH * THIGH - a * a));
  _up.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  return out.copy(_hip).addScaledVector(_d, a).addScaledVector(_up, h);
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Straight blend between two points given as arrays. */
export function lerp3(a: readonly number[], b: readonly number[], t: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(mix(a[0]!, b[0]!, t), mix(a[1]!, b[1]!, t), mix(a[2]!, b[2]!, t));
}

/** Quadratic curve through three points, passing through `b` at the middle, for a foot's path. */
export function along(a: readonly number[], b: readonly number[], c: readonly number[], t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  const bx = 2 * b[0]! - 0.5 * (a[0]! + c[0]!);
  const by = 2 * b[1]! - 0.5 * (a[1]! + c[1]!);
  const bz = 2 * b[2]! - 0.5 * (a[2]! + c[2]!);
  return out.set(
    u * u * a[0]! + 2 * u * t * bx + t * t * c[0]!,
    u * u * a[1]! + 2 * u * t * by + t * t * c[1]!,
    u * u * a[2]! + 2 * u * t * bz + t * t * c[2]!,
  );
}

/**
 * Part 2's placeholder phases: maps 0..1 progress so the pose's own chamber ends at 0.16 and its strike at 0.70 land on the
 * move's hit (`impact`, seconds) and live end (`live`), of `duration`.
 */
export function phaseU(u: number, impact: number, live: number, duration: number): number {
  const c = impact / duration;
  const s = live / duration;
  if (u < c) return (u / c) * 0.16;
  if (u < s) return 0.16 + ((u - c) / (s - c)) * 0.54;
  return 0.70 + ((u - s) / (1 - s)) * 0.30;
}

/** Today's gun dip: down over the first 9 %, held to `holdEnd`, back up by the end. */
export function dipOf(u: number, holdEnd: number): number {
  if (u < 0.09) return u / 0.09;
  if (u < holdEnd) return 1;
  return clamp01((1 - u) / (1 - holdEnd));
}

/** Sets a leg pose from four points. */
export function setLeg(
  leg: { hip: THREE.Vector3; ankle: THREE.Vector3; pole: THREE.Vector3; toe: THREE.Vector3; visible: boolean },
  hip: THREE.Vector3, ankle: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3,
): void {
  leg.hip.copy(hip);
  leg.ankle.copy(ankle);
  leg.pole.copy(pole);
  leg.toe.copy(toe);
  leg.visible = true;
}

/** Progress along the second half of a swing, from the centre (1) to the far side (2).
 * Keep the contact bearing, give a little and continue from there. The short end of the
 * arc has proportionally less room to give, so even the very last hit exits on time. */
export function followArc(t: number, hitT: number, impact: number, end: number, give: number): number {
  const contact = Math.max(impact, hitT >= 0 ? t - hitT : t);
  const u = clamp01((contact - impact) / (end - impact));
  const at = 2 - (1 - u) ** 1.65;
  if (hitT < 0 || contact >= end) return at;
  const since = Math.max(0, t - contact);
  const load = Math.min(0.025, (end - contact) * 0.33);
  const held = at - give * Math.min(1, (end - contact) / 0.08);
  if (since < load) return mix(at, held, Math.sin(0.5 * Math.PI * since / load));
  const k = clamp01((since - load) / (end - contact - load));
  return mix(held, 2, k * k * (3 - 2 * k));
}

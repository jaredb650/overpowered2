/** A long line cut has a different material frame from a round opening.
 * Eight stations along it retain independent lip and backing connectivity.
 * Only ordinary game cuts with a recorded edge imprint qualify. */
import { Vector3 as V } from 'three';
import { Family } from '../../gore/damageFamily';
import type { DamageCell } from './damageMemory';
import { WOUND_TEXELS, WoundKind, WoundRegion } from './wounds';

const stride = WOUND_TEXELS * 4;
const line = new V(), axis = new V(), q = new V(), other = new V(), off = new V();
export const ZONES = 8;
export const DRAW_CUTS = 2;

/** A deep edge can score the hard layer before the supporting tissue
 * is gone. Its actual path must still intersect a rigid shell. Reuse the
 * saved layer state so a detail change or a detached piece agrees. */
export function bladeBite(c: DamageCell): number {
  const reach = Math.min(1, Math.max(0, (c.depth - 0.043) / 0.045));
  const open = 0.12 * (1 - c.skin) + 0.74 * (1 - c.muscle) + 0.28 * (1 - c.boneIntegrity);
  return Math.max(c.fracture, Math.min(1, reach * open));
}

/** The order of the contacts may reverse while the two ends stay put. */
export function orderLine(h: V): boolean {
  const x = Math.abs(h.x), y = Math.abs(h.y), z = Math.abs(h.z);
  if ((x >= y && x >= z ? h.x : y >= z ? h.y : h.z) >= 0) return false;
  h.negate();
  return true;
}

export function incision(c: DamageCell, marks: Float32Array | undefined, data: Float32Array, first: number): boolean {
  if (c.kind !== WoundKind.gash || c.surface || c.slot < 0 || c.bone < 0 || !marks ||
      c.regions & WoundRegion.cranial || c.regions === WoundRegion.all || c.radius < 0.008 ||
      Math.floor(marks[c.slot * 4 + 2]!) !== Family.edge) return false;
  const at = first + stride * c.slot;
  const h = line.fromArray(data, at + 4).lengthSq();
  return h >= 0.025 ** 2 && h <= 0.34 ** 2 && (data[at + 11]! & 7) === WoundKind.gash;
}

/** Keep independent slashes through the same centre. Finding a previous
 * parallel cut also lets a reverse sweep transfer its existing breaks. */
export function sameCut(c: DamageCell, hx: number, hy: number, hz: number, data: Float32Array, first: number): boolean {
  if (c.slot < 0 || c.kind !== WoundKind.gash) return false;
  line.fromArray(data, first + c.slot * stride + 4);
  const dot = line.x * hx + line.y * hy + line.z * hz;
  return dot * dot > line.lengthSq() * (hx * hx + hy * hy + hz * hz) * 0.86;
}

/** A crossing can take a small section of either wall. Measure on the
 * original contact lines, so a loose surface strip cannot move the damage.
 * Subsamples protect short returns that fall on the border of two zones. */
export function crossCut(c: DamageCell, b: DamageCell, data: Float32Array, first: number): boolean {
  if (b === c || !b.visible || b.slot < 0 || !(c.regions & b.regions) || b.regions & WoundRegion.cranial ||
      b.kind > WoundKind.gash || c.nx * b.nx + c.ny * b.ny + c.nz * b.nz < 0.46) return false;
  const at = first + c.slot * stride, hit = first + b.slot * stride;
  line.fromArray(data, at + 4);
  orderLine(line);
  other.fromArray(data, hit + 4);
  if (data[hit + 11]! >> 3 & WoundRegion.channel) return false;
  const limit = line.length() + other.length() + b.radius + c.radius + 0.09;
  off.fromArray(data, at).sub(q.fromArray(data, hit));
  if (off.lengthSq() > limit * limit) return false;
  axis.set(c.nx, c.ny, c.nz);
  const before = c.breaks;
  const inv = 1 / Math.max(1e-7, other.lengthSq());
  for (let i = 0; i < ZONES * 3; i++) {
    q.copy(off).addScaledVector(line, (2 * i + 1) / (ZONES * 3) - 1);
    const t = Math.min(1, Math.max(-1, q.dot(other) * inv));
    q.addScaledVector(other, -t);
    const depth = axis.dot(q);
    if (Math.abs(depth) > (b.surface ? 0.087 : 0.047)) continue;
    const d = q.addScaledVector(axis, -depth).length();
    const reach = b.radius * Math.sqrt(1 - t * t);
    const bit = 1 << Math.floor(i / 3);
    if (d < reach + c.radius * 0.46) c.breaks |= bit;
    if (d < reach + 0.002 && b.depth >= 0.026) c.breaks |= bit << 8;
  }
  return before !== c.breaks;
}

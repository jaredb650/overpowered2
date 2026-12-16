import { Vector3 as V, type BufferAttribute, type InterleavedBufferAttribute, type Matrix3, type Quaternion } from 'three';
import type { DamageCell } from './damageMemory';
import type { FibreMotion } from './fibreMotion';
import { patchNormals } from './patchNormals';
import { SECTORS } from './solidDamage';
import type { SolidFit } from './solidShell';
import { projectVolume, volume6 } from './tetra';
import { cap } from './volumeContact';

type Attribute = BufferAttribute | InterleavedBufferAttribute;
const delta = new V(), load = new V(), radial = new V();
const mapping = new Uint8Array(SECTORS * 6);
// Scratch belongs to one synchronous solve. Every active body may use it
// without keeping a copy of the refined surface or the XPBD multipliers.
const previous = new Float32Array(SECTORS * 18);
const lambda = new Float32Array(SECTORS * 12);
const stretch = new Float32Array(SECTORS * 18);
let surface = new Float32Array(0), normals = new Float32Array(0);

export interface SolidPose {
  outer: number;
  inner: number;
  points: Int16Array;
}

interface Tie { fibre: FibreMotion; node: number; span: number }

/** Match a deep strand to an actual neighbouring face. Never tie to
 * a root, across an absent sector or to the far side of the opening. */
function ties(fit: SolidFit, fibres: readonly FibreMotion[]): Tie[] {
  const result: Tie[] = [];
  for (const fibre of fibres) {
    if (fibre.span.side === undefined || fibre.span.outer || fibre.span.neighbour) continue;
    const end = fibre.probe.rest;
    let best = 0.012 ** 2, node = -1;
    for (let i = 0; i < fit.keys.length; i++) {
      if (fit.keys[i] % 6 < 2) continue;
      const d = delta.fromArray(fit.rest, 3*i).distanceToSquared(end);
      if (d < best) { node = 3*i; best = d; }
    }
    if (node >= 0) result.push({ fibre, node, span: Math.sqrt(best) });
    if (result.length === 6) break;
  }
  return result;
}

/** A small material volume local to the opening. Fixed roots keep their
 * measured skin weights. The inner row can still pull on the neighbouring
 * cells when a new stroke removes the root directly behind it. */
export class SolidMotion {
  readonly p: Float32Array;
  readonly v: Float32Array;
  readonly set: Float32Array;
  readonly mass: Float32Array;
  private readonly lengths: Float32Array;
  private readonly volume: Float32Array;
  private readonly alpha: Float32Array;
  private readonly attachments: Tie[];
  private readonly gravity = new V();
  private readonly limit: number;
  private quiet = 0;
  private opened = false;
  active = false;
  changed = false;

  constructor(readonly fit: SolidFit, private readonly cell: DamageCell, fibres: readonly FibreMotion[], old?: SolidMotion) {
    const { rest, keys, tets, edges } = fit;
    this.p = rest.slice();
    this.v = new Float32Array(rest.length);
    this.set = new Float32Array(rest.length);
    this.mass = new Float32Array(keys.length);
    this.limit = Math.min(0.023, 0.52 * cell.radius + 0.003);
    if (old) {
      mapping.fill(255);
      for (let i = 0; i < old.fit.keys.length; i++) mapping[old.fit.keys[i]] = i;
      this.opened = !!((old.fit.outer & ~fit.outer) | (old.fit.inner & ~fit.inner));
    }
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], row = (key % 6) >> 1;
      if (!row) continue;
      this.mass[i] = row === 1 ? 0.58 : 1;
      if (!old || mapping[key] === 255) continue;
      const a = 3*i, b = 3*mapping[key];
      for (let j = 0; j < 3; j++) {
        this.p[a+j] += old.p[b+j] - old.fit.rest[b+j];
        this.v[a+j] = old.v[b+j];
        this.set[a+j] = old.set[b+j];
      }
    }
    this.lengths = new Float32Array(edges.length/2);
    for (let i = 0; i < edges.length; i += 2) {
      const a = 3*edges[i], b = 3*edges[i+1];
      this.lengths[i>>1] = Math.hypot(rest[b]-rest[a], rest[b+1]-rest[a+1], rest[b+2]-rest[a+2]);
    }
    this.volume = new Float32Array(tets.length/4);
    this.alpha = new Float32Array(this.volume.length);
    for (let i = 0; i < tets.length; i += 4) {
      const vol = volume6(rest, 3*tets[i], 3*tets[i+1], 3*tets[i+2], 3*tets[i+3]);
      this.volume[i>>2] = vol;
      this.alpha[i>>2] = Math.abs(vol * Math.cbrt(vol)) * 1.15;
    }
    if (old) this.limitFold(rest);
    this.attachments = ties(fit, fibres);
  }

  park(): void {
    this.v.fill(0);
    this.opened = this.active = this.changed = false;
  }

  begin(n: V, inv: Quaternion, change: V, spin: Matrix3, down: V, reset: boolean, impulse: boolean,
      dt: number, dry: number): void {
    this.changed = this.active = false;
    const { fit, v, cell, mass } = this;
    const turn = spin.elements;
    const rotating = turn[0]**2 + turn[1]**2 + turn[3]**2 + turn[4]**2 + turn[6]**2 + turn[7]**2 > 0.012;
    if (reset || impulse || this.opened || change.lengthSq() > 1e-5 || rotating ||
        down.distanceToSquared(this.gravity) > 1e-4) {
      this.quiet = 0;
      this.gravity.copy(down);
    } else if ((this.quiet += dt) > 0.53) return;
    const kick = (impulse ? 0.91 : this.opened ? 0.42 : 0) * (1 - dry * 0.58) * Math.min(1, cell.radius / 0.023);
    this.opened = false;
    if (reset) {
      v.fill(0);
      // A first sample of an old fit only establishes its basis.
      if (!kick) return;
    }
    this.active = true;
    for (let i = 0; i < mass.length; i++) {
      if (!mass[i]) continue;
      const j = 3*i;
      radial.set(fit.rest[j] - cell.cx, fit.rest[j+1] - cell.cy, fit.rest[j+2] - cell.cz);
      load.copy(radial).applyMatrix3(spin).add(change).applyQuaternion(inv).clampLength(0, 1.6);
      if (kick) {
        radial.projectOnPlane(n).normalize();
        // The lip first packs inwards, then rebounds against the backing.
        // Vary the travel over the material, not with the frame clock.
        const strength = kick * (0.68 + 0.37 * Math.abs(radial.y) + 0.19 * radial.x);
        load.addScaledVector(n, -strength).addScaledVector(radial, strength * 0.42);
      }
      load.multiplyScalar(mass[i] * (1 - 0.44*dry));
      v[j] += load.x; v[j+1] += load.y; v[j+2] += load.z;
      cap(v, j, 1.7);
    }
  }

  /** A flip is possible after the final travel cap, especially on a
   * thin, one-sided attachment. Shorten that motion toward the last
   * valid pose. Keep the same signed volume convention on either side. */
  private limitFold(origin: Float32Array): void {
    const { p, volume } = this, t = this.fit.tets;
    for (let pass = 0; pass < 5; pass++) {
      let valid = true;
      for (let i = 0; i < t.length; i += 4) {
        const v = volume[i >> 2];
        if (Math.abs(v) < 1e-12) continue;
        const current = volume6(p, 3*t[i], 3*t[i+1], 3*t[i+2], 3*t[i+3]);
        if (current * v < 0.045*v*v) { valid = false; break; }
      }
      if (valid) return;
      for (let k = 0; k < p.length; k++) p[k] = 0.5 * (p[k] + origin[k]);
    }
    p.set(origin.subarray(0,p.length));
  }

  step(h: number, dry: number): void {
    const { fit, p, v, mass, gravity, set } = this;
    const { edges, tets, rest } = fit;
    const scale = 1 / (120*h) ** 2;
    const damp = 1 / (1 + (13 + 21*dry)*h);
    previous.set(p);
    for (let i = 0; i < mass.length; i++) {
      if (!mass[i]) continue;
      const j = i*3, spring = (1280 - 820 * mass[i]) * (1 + dry * 1.6);
      v[j] += gravity.x * 5.3*h;
      v[j+1] += gravity.y * 5.3*h;
      v[j+2] += gravity.z * 5.3*h;
      for (let k = j; k < j+3; k++) {
        v[k] = (v[k] + (rest[k] + set[k] - p[k]) * spring*h) * damp;
        p[k] += v[k]*h;
      }
    }
    const compliance = scale * (1 - 0.53*dry);
    stretch.fill(0, 0, this.lengths.length);
    lambda.fill(0, 0, this.volume.length);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < edges.length; i += 2) {
        const ia = edges[i], ib = edges[i+1], a = ia*3, b = ib*3;
        const x = p[b]-p[a], y = p[b+1]-p[a+1], z = p[b+2]-p[a+2];
        const length = Math.sqrt(x*x + y*y + z*z);
        if (length < 1e-7) continue;
        const alpha = 0.72 * compliance;
        const dl = (this.lengths[i>>1] - length - alpha * stretch[i>>1]) / (mass[ia] + mass[ib] + alpha);
        stretch[i>>1] += dl;
        const l = mass[ia] * dl / length, r = mass[ib] * dl / length;
        p[a] -= l*x; p[a+1] -= l*y; p[a+2] -= l*z;
        p[b] += r*x; p[b+1] += r*y; p[b+2] += r*z;
      }
      for (let i = 0; i < tets.length; i += 4) {
        const k = i >> 2;
        lambda[k] = projectVolume(p, 3*tets[i], 3*tets[i+1], 3*tets[i+2], 3*tets[i+3],
          this.volume[k], this.alpha[k] * compliance, lambda[k], mass);
      }
    }
    for (let i = 0; i < mass.length; i++) {
      if (!mass[i]) continue;
      const j = i*3;
      const limit = this.limit * mass[i];
      delta.set(p[j] - rest[j], p[j+1] - rest[j+1], p[j+2] - rest[j+2]);
      if (delta.lengthSq() > limit*limit) {
        delta.setLength(limit);
        p[j] = rest[j] + delta.x; p[j+1] = rest[j+1] + delta.y; p[j+2] = rest[j+2] + delta.z;
      }
    }
    this.limitFold(previous);
    for (let i = 0; i < mass.length; i++) {
      if (!mass[i]) continue;
      const j = i*3, limit = this.limit * mass[i];
      delta.set(p[j] - rest[j], p[j+1] - rest[j+1], p[j+2] - rest[j+2]);
      // Only a rising load beyond yield leaves a new crease. A stationary
      // droop must not creep farther on every sleep/wake cycle.
      const yieldAt = limit * (0.46 + 0.15 * dry);
      const r2 = delta.lengthSq();
      const speed = delta.x*(p[j] - previous[j]) + delta.y*(p[j+1] - previous[j+1]) + delta.z*(p[j+2] - previous[j+2]);
      if (r2 > yieldAt*yieldAt && speed > 0) {
        const gain = 0.27 * Math.min(1, speed / r2);
        set[j] += gain*delta.x; set[j+1] += gain*delta.y; set[j+2] += gain*delta.z;
        cap(set, j, limit * 0.36);
      }
      for (let k = j; k < j+3; k++) v[k] = (p[k] - previous[k])/h;
      cap(v, j, 1.85);
      this.changed ||= Math.abs(v[j]) + Math.abs(v[j+1]) + Math.abs(v[j+2]) > 0.00065;
    }
    // A surviving strand and the lip exchange opposite impulses. Neither
    // endpoint is projected onto the other or dragged across a cut.
    for (const t of this.attachments) {
      if (!t.fibre.active) continue;
      const end = t.fibre.probe, j = t.node;
      const length = delta.fromArray(p, j).sub(end.p).length();
      if (length < t.span + 0.0004) continue;
      const f = Math.min(0.19, (length - t.span) * 1290*h);
      delta.multiplyScalar(f / length);
      end.v.add(delta);
      v[j] -= delta.x; v[j+1] -= delta.y; v[j+2] -= delta.z;
    }
  }

  write(position: Attribute, normal: Attribute): void {
    const { first, skin } = this.fit;
    const length = 3 * skin.size;
    if (surface.length < length) {
      surface = new Float32Array(length);
      normals = new Float32Array(length);
    }
    skin.project(this.p, surface);
    patchNormals(surface, skin.triangles, normals, length);
    for (let i = 0, j = 0; i < skin.size; i++, j += 3) {
      position.setXYZ(first+i, surface[j], surface[j+1], surface[j+2]);
      normal.setXYZ(first+i, normals[j], normals[j+1], normals[j+2]);
    }
  }

  /** Store free material only. A sleeping pose contains the bend and
   * permanent set. Only live transfers carry a velocity. */
  capture(live: boolean): SolidPose {
    const { outer, inner, rest } = this.fit;
    let count = 0;
    for (const a of this.mass) if (a) count++;
    const points = new Int16Array(count * (live ? 9 : 6));
    let at = 0;
    for (let i = 0; i < this.mass.length; i++) if (this.mass[i]) {
      for (let k = i*3; k < i*3+3; k++) {
        points[at++] = Math.round((this.p[k] - rest[k]) * 100000);
        points[at++] = Math.round(this.set[k] * 100000);
        if (live) points[at++] = Math.round(this.v[k] * 10000);
      }
    }
    return { outer, inner, points };
  }

  restore(pose: SolidPose, live: boolean): boolean {
    const { outer, inner, rest } = this.fit;
    if (outer !== pose.outer || inner !== pose.inner) return false;
    let count = 0;
    for (const a of this.mass) if (a) count++;
    if (pose.points.length !== count * (live ? 9 : 6)) return false;
    this.park();
    let at = 0;
    for (let i = 0; i < this.mass.length; i++) if (this.mass[i]) {
      for (let k = i*3; k < i*3+3; k++) {
        this.p[k] = rest[k] + pose.points[at++] * 0.00001;
        this.set[k] = pose.points[at++] * 0.00001;
        if (live) this.v[k] = pose.points[at++] * 0.0001;
      }
    }
    this.limitFold(rest);
    this.quiet = 0;
    return true;
  }
}

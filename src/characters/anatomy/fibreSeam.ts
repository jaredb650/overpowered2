import { Vector3 as V, type BufferAttribute, type InterleavedBufferAttribute } from 'three';
import type { DamageCell } from './damageMemory';
import type { FibreMotion } from './fibreMotion';

/** The two short ends already have their own moving centrelines, skin
 * weights and free lengths. While they pull back, the material between
 * their last rows carries tension. Resolve that last extension separately
 * across the width so one edge can still hold after the other has let go. */
type Attribute = BufferAttribute | InterleavedBufferAttribute;
const MAX = 5, STRIDE = 6 + MAX * 2;
const d = new V(), v = new V(), a = new V(), b = new V(), shift = new V(), n = new V();

export class FibreSeam {
  private readonly release = new Float32Array(MAX);
  private readonly speed = new Float32Array(MAX);
  private work = 0;
  private age = 0;
  private toughness: number;
  private direction: number;
  private span: number;
  private readonly curl = new V();
  private offset = 0;
  private rate = 0;
  done = false;

  constructor(public left: FibreMotion, public right: FibreMotion, c: DamageCell, source: Float32Array) {
    const x = left.span, y = right.span;
    // The span uses the *two fitted roots*, independent of the most recent
    // hole radius. Plane tilt and an off-centre split affect the tension.
    this.span = Math.max(0.008, a.fromArray(source, (x.first + (x.width >> 1)) * 3)
      .distanceTo(b.fromArray(source, (y.first + (y.width >> 1)) * 3)));
    const grain = Math.sin(41 * c.cx + 132 * c.cy - 65 * c.cz + x.key.charCodeAt(x.key.length - 1) * 2.63);
    this.direction = grain < 0 ? -1 : 1;
    const support = x.outer ? c.skin : c.muscle;
    const resistance = x.seam === 'blade' ? 0.022 : x.seam === 'fascia' ? 0.065 : x.outer ? 0.032 : 0.046;
    this.toughness = resistance * (0.8 + 0.53 * support + 0.27 * Math.abs(grain));
    // Both strips start with a shared outward velocity. A narrower sheet
    // turns outward less. The moving roots still determine the actual grip.
    this.rate = Math.min(0.91, this.span * 14) * (0.9 + 0.24 * grain);
    // Keep a little of the transverse grain, including on a broad lip.
    this.curl.fromArray(source, (x.first + x.width - 1) * 3).sub(a.fromArray(source, x.first * 3))
      .multiplyScalar(0.32 * grain);
  }

  get started(): boolean { return this.age > 0; }

  /** The same fixed substep as the loose edges. Tensile work is cumulative.
   * A fast pull loads a join early. A slackening sheet arrests the tear.
   * The two equal and opposite forces act back on the free ends. */
  step(h: number, dry: number): void {
    if (this.done || !(h > 0)) return;
    this.age += h;
    const elapsed = this.age - (this.left.span.arrival ?? 0);
    if (elapsed <= 0) return;
    h = Math.min(h, elapsed);
    const p = this.left.probe, q = this.right.probe, width = this.left.span.width;
    const length = d.subVectors(q.p, p.p).length();
    d.multiplyScalar(1 / Math.max(1e-6, length));
    const strain = Math.min(1, length / this.span);
    const pull = Math.max(0, Math.min(1, v.subVectors(q.v, p.v).dot(d)));
    this.work += h * (Math.min(1.48, strain * 2.9) + pull * 0.34) * (1 + dry * 0.47);
    let held = 0, moving = false;
    for (let j = 0; j < width; j++) {
      const across = (this.direction < 0 ? width - j - 1 : j) / (width - 1);
      // Each rail has a different distance to the advancing tear front.
      // A broken rail stays broken even if the ends momentarily cross.
      const threshold = this.toughness * (0.72 + 0.55 * across);
      if (this.work < threshold && elapsed < 0.091) {
        held++;
        continue;
      }
      let x = this.release[j]!, speed = this.speed[j]!;
      speed += ((1 - x) * 3320 - 66 * speed) * h;
      x += speed * h;
      this.speed[j] = speed;
      this.release[j] = x;
      moving ||= Math.abs(1 - x) > 0.001 || Math.abs(speed) > 0.09;
    }
    if (held) {
      const tension = Math.min(41, 69 * strain + 11 * pull) * Math.sqrt(held / width);
      p.v.addScaledVector(d, tension * h).clampLength(0, 2.1);
      q.v.addScaledVector(d, -tension * h).clampLength(0, 2.1);
    }
    this.rate += (-1510 * this.offset - 32 * this.rate) * h;
    this.offset += h * this.rate;
    this.done = !held && !moving;
  }

  /** The last rows meet rail for rail. Spread the extension into the
   * preceding rows, keep the roots fixed and smooth the normal over the
   * join. No second mesh or material. Always call after the free fit. */
  write(position: Attribute, normal: Attribute, outward: V): void {
    if (this.done) return;
    const l = this.left.span, r = this.right.span;
    const endL = l.first + l.width * (l.rows - 1), endR = r.first + r.width * (r.rows - 1);
    // A free rail is still attached to its neighbours along its length.
    // Limit shear by the actual width of one rail. A long, narrow strand
    // can peel at the tip without turning into a broad triangle.
    const last = l.width - 1;
    const width = v.fromBufferAttribute(position, endL).distanceTo(a.fromBufferAttribute(position, endL + last))
      + v.fromBufferAttribute(position, endR).distanceTo(a.fromBufferAttribute(position, endR + last));
    const allowed = Math.min(0.38, 1.4 * width / (last * Math.max(0.002,
      this.left.probe.p.distanceTo(this.right.probe.p))));
    let previous = 1.1;
    for (let k = 0; k <= last; k++) {
      const col = this.direction > 0 ? last - k : k;
      const i = endL + col, j = endR + col;
      previous = Math.min(this.release[col]!, previous + allowed);
      const hold = 1 - previous;
      a.fromBufferAttribute(position, i);
      b.fromBufferAttribute(position, j);
      shift.subVectors(b, a).multiplyScalar(0.5 * hold);
      n.fromBufferAttribute(normal, i).add(v.fromBufferAttribute(normal, j));
      if (n.lengthSq() < 1e-6) n.copy(outward);
      else n.normalize();
      for (let row = 1; row < l.rows; row++) {
        const t = row / (l.rows - 1), w = t * (0.57 + 0.43 * t);
        const x = l.first + row * l.width + col, y = r.first + row * r.width + col;
        for (let side = 0; side <= 1; side++) {
          const id = side ? y : x;
          v.fromBufferAttribute(position, id).addScaledVector(shift, side ? -w : w)
            .addScaledVector(outward, this.offset * w * hold)
            .addScaledVector(this.curl, (side ? -1 : 1) * 4 * t * (1 - t) * hold);
          position.setXYZ(id, v.x, v.y, v.z);
          v.fromBufferAttribute(normal, id).lerp(n, Math.max(0, hold) * w).normalize();
          normal.setXYZ(id, v.x, v.y, v.z);
        }
      }
    }
  }

  /** Only a live handoff needs this small state. The receiving owner first
   * checks the entire fold layout, then binds the matching pair by index. */
  static capture(seams: FibreSeam[], fibres: FibreMotion[]): Float32Array {
    const out = new Float32Array(seams.length * STRIDE);
    let at = 0;
    for (const s of seams) {
      out[at++] = fibres.indexOf(s.left);
      out[at++] = s.work;
      out[at++] = s.age;
      out[at++] = s.span;
      out[at++] = s.offset;
      out[at++] = s.rate;
      out.set(s.release, at); at += MAX;
      out.set(s.speed, at); at += MAX;
    }
    return out;
  }

  static restore(data: Float32Array, fibres: FibreMotion[], c: DamageCell, source: Float32Array): FibreSeam[] | undefined {
    const seams: FibreSeam[] = [];
    for (let at = 0; at + STRIDE <= data.length && seams.length < MAX; at += STRIDE) {
      const index = data[at]!, l = fibres[index], r = fibres[index + 1];
      if (!pair(l, r)) continue;
      const s = new FibreSeam(l!, r!, c, source);
      s.work = data[at + 1]!;
      s.age = data[at + 2]!;
      s.span = data[at + 3]!;
      s.offset = data[at + 4]!;
      s.rate = data[at + 5]!;
      s.release.set(data.subarray(at + 6, at + 6 + MAX));
      s.speed.set(data.subarray(at + 6 + MAX, at + STRIDE));
      seams.push(s);
    }
    return seams.length ? seams : undefined;
  }
}

function pair(l?: FibreMotion, r?: FibreMotion): boolean {
  const x = l?.span, y = r?.span;
  return !!x?.seam && x.side === -1 && y?.side === 1 && x.key === y.key && x.neighbour === y.neighbour &&
    x.width === y.width && x.width > 1 && x.width <= MAX && x.rows === y.rows && x.rows > 1;
}

/** Only a fresh hit can leave new bonds. A refit caused by another site,
 * recycling or a detail change can carry an existing tear, never replay it. */
export function fitSeams(cell: DamageCell, fibres: FibreMotion[], source: Float32Array, struck: number,
    previous?: FibreMotion[], pending?: FibreSeam[]): FibreSeam[] | undefined {
  let result: FibreSeam[] | undefined;
  // Carry surviving bonds first. A dense refit can both lose old strips
  // and add new ones. Count only strips that still exist, exactly once.
  if (pending) for (const old of pending) {
    const x = old.left.span;
    const i = fibres.findIndex(f => f.span.side === -1 && f.span.key === x.key && f.span.neighbour === x.neighbour);
    if (i < 0 || !pair(fibres[i], fibres[i + 1])) continue;
    old.left = fibres[i]!;
    old.right = fibres[i + 1]!;
    (result ??= []).push(old);
  }
  if (struck < 0) return result;
  for (let i = 0; i < fibres.length - 1 && (result?.length ?? 0) < MAX; i++) {
    const l = fibres[i]!, r = fibres[i + 1]!;
    if (!pair(l, r) || result?.some(s => s.left === l)) continue;
    const x = l.span;
    if (cell.slot !== struck && x.neighbour?.slot !== struck) continue;
    const before = previous?.find(f => f.span.key === x.key && f.span.neighbour === x.neighbour);
    const firstFit = x.neighbour ? x.neighbour.hits === 1 : cell.hits === (x.seam === 'blade' ? 1 : 2);
    if (before ? before.span.side !== 0 : !firstFit) continue;
    const length = l.probe.rest.distanceTo(r.probe.rest);
    if (length < 0.003 || length > 0.068) continue;
    (result ??= []).push(new FibreSeam(l, r, cell, source));
  }
  return result;
}

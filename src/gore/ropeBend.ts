import { Vector3 } from 'three';
import { HumanoidBone as H } from '../characters/rig';
import type { CharacterInstance } from '../core/contracts';
import { clamp, mulberry32, smoothstep } from '../core/math';
import type { Rope } from './rope';

// A hanging fold crosses itself in depth. Units are nominal link lengths.
// An offset on the way back keeps the two sides of the eye separate.
const returnPath = [
  [-1, 0, 0],
  [-1.04, -0.88, 0.32],
  [-0.36, -1.55, 0.55],
  [0.59, -1.8, 0.44],
  [1.08, -2.65, 0.53],
  [0.48, -3.45, 0.83],
  [-0.54, -3.42, 0.99],
  [-1.12, -2.62, 1.28],
  [-0.4, -1.87, 1.44],
  [0.43, -1.13, 1.03],
  [1, 0, 0],
];
const p = new Vector3(),
  q = new Vector3(),
  average = new Vector3();
const guardBones = [H.hips, H.thighL, H.thighR];
const spans = [2, 4, 6];

/** Soft bending constraints between points a few links apart. The stored
 * quantities are distances, so they never pull a fold back toward a spot
 * or direction in the room. Pins, tension and collisions get the last say. */
export class RopeBend {
  readonly shape: Float32Array;
  private supported = 0;
  private readonly chords: Float32Array;
  constructor(points: number) {
    this.shape = new Float32Array(points * 3);
    this.chords = new Float32Array(points * spans.length);
  }

  reset(seed: number, loop = false, hanging = false): void {
    this.supported = 0;
    const rnd = mulberry32(seed ^ 0xb4382e);
    const count = this.shape.length / 3;
    const phase = rnd() * Math.PI * 2;
    const turn = rnd() < 0.5 ? 1 : -1;
    const wind = 0.91 + rnd() * 0.19;
    const reach = 0.84 + rnd() * 0.3;
    const style = rnd();
    const bias = rnd() - 0.5;
    const elbow = 0.46 + 0.14 * bias;
    let angle = phase;
    p.setScalar(0);
    average.setScalar(0);
    for (let j = 0; j < count; j++) {
      const k = j / (count - 1);
      if (loop) {
        const pos = k * (returnPath.length - 1);
        const start = Math.min(Math.floor(pos), returnPath.length - 2);
        p.fromArray(returnPath[start]!).lerp(q.fromArray(returnPath[start + 1]!), pos - start);
        const twist = Math.sin(Math.PI * k);
        p.set(p.x * reach + 0.61 * turn * twist, p.y + 0.28 * bias * Math.sin(2 * Math.PI * k), p.z * wind + 0.33 * turn * twist);
      } else if (j && hanging) {
        // Start with a curl at the tail. Match its chords so the first
        // constraint step cannot fire the strand back toward its anchor.
        const lean = Math.max(0, j - 4.5) * (0.81 + 0.13 * wind);
        q.set(turn * Math.sin(lean), -Math.cos(lean), Math.cos(j * 0.66 + phase) * 0.24);
        p.add(q.normalize());
      } else if (j) {
        // The inside turn is tighter, leaving a gap as the next turn
        // comes around. Vary the bend through the length, not every frame.
        // A run of alternating loops, a tight eye with a loose tail or an
        // opening spiral, each with some irregularity in the bends.
        const curve =
          style < 0.32
            ? 1.19 * (1 - 2 * smoothstep(elbow, elbow + 0.16, k))
            : style < 0.69
              ? 1.43 - 0.89 * k - 1.64 * smoothstep(0.69 + bias * 0.12, 0.96, k)
              : 1.36 - 1.16 * k + 0.26 * smoothstep(0.83, 1, k);
        angle += turn * wind * (curve + 0.24 * Math.sin(j * 1.51 + phase) + 0.16 * Math.cos(2.6 * j + phase));
        p.x += Math.cos(angle);
        p.z += Math.sin(angle);
        p.y = 0.3 * Math.sin(j * 1.17 + phase) + 0.46 * k;
      }
      average.add(p);
      p.toArray(this.shape, 3 * j);
    }
    if (!loop && !hanging) {
      average.divideScalar(count);
      for (let i = 0; i < this.shape.length; i += 3) p.fromArray(this.shape, i).sub(average).toArray(this.shape, i);
    }
    let at = 0;
    for (const d of spans)
      for (let j = 0; j < count - d; j++) {
        this.chords[at++] = p.fromArray(this.shape, 3 * j).distanceTo(q.fromArray(this.shape, 3 * (j + d)));
      }
  }

  /** On an animated owner the thighs may not have a physics body yet.
   * Use the same posed capsules while the loop hangs in front. Correct
   * velocity as well as position so passing a knee cannot sling the coil. */
  deflect(r: Rope, character: CharacterInstance, radius: number): void {
    const { x, px, held } = r;
    for (const index of guardBones) {
      const bone = character.bones[index],
        def = character.rig.bones[index];
      const hit = def?.hit;
      if (!bone || !def || !hit || character.severed.has(def.region)) continue;
      p.fromArray(hit.from).applyMatrix4(bone.matrixWorld);
      q.fromArray(hit.to).applyMatrix4(bone.matrixWorld).sub(p);
      const size = hit.radius + radius;
      const inverse = 1 / Math.max(1e-9, q.lengthSq());
      for (let i = 1; i < held.length - 1; i++) {
        if (held[i]) continue;
        const j = i * 3;
        average.fromArray(x, j).sub(p);
        average.addScaledVector(q, -clamp(average.dot(q) * inverse));
        const d2 = average.lengthSq();
        if (d2 >= size * size || d2 < 1e-10) continue;
        const d = Math.sqrt(d2);
        average.multiplyScalar(Math.min(radius * 0.7, size - d) / d);
        x[j] += average.x;
        x[j + 1] += average.y;
        x[j + 2] += average.z;
        px[j] += average.x * 0.88;
        px[j + 1] += average.y * 0.88;
        px[j + 2] += average.z * 0.88;
      }
    }
  }

  relax(r: Rope, h: number): void {
    const n = r.held.length,
      last = 3 * (n - 1);
    const { x, held, segment: s } = r;
    if (s < 1e-5 || r.snags > 0) return;
    const span = p.fromArray(x).distanceTo(q.fromArray(x, last)) / (s * (n - 1));
    const taut = smoothstep(0.45, 0.83, span);
    // A loose strand takes a set under its own weight. Stop storing
    // bending energy at rest so the constraints cannot walk it across a floor.
    let load = 0;
    if (!r.target && r.motion) for (let i = 0; i < n; i++) load += r.motion.support[i]!;
    this.supported = clamp(this.supported + (load > n * 0.34 ? h : -3 * h), 0, 0.42);
    const strength = (1 - smoothstep(0.065, 0.38, this.supported)) * clamp(h * h * 14400) * (1 - r.pull) * (1 - taut);
    if (strength < 0.001) return;
    // Resist twisting about the two attachment points. Only the broad
    // crosswise bend has memory here. The fold can swing, stretch and drag.
    if (r.character && r.looped) {
      p.fromArray(x);
      q.fromArray(x, last).sub(p).normalize();
      const middle = 0.5 * (this.shape[0]! + this.shape[last]!);
      for (let j = 2; j < n - 2; j++) {
        const offset = 3 * j;
        const lateral = average.fromArray(x, offset).sub(p).dot(q);
        const target = (this.shape[offset]! - middle) * s;
        const move = clamp((target - lateral) * 0.024 * strength, -s * 0.02, s * 0.02);
        x[offset] += q.x * move;
        x[offset + 1] += q.y * move;
        x[offset + 2] += q.z * move;
      }
    }
    let at = 0;
    for (const d of spans) {
      const ease = strength * (d === 2 ? 0.115 : d === 4 ? 0.032 : 0.019) * (r.character ? 1.48 : 1);
      for (let j = 0; j < n - d; j++) {
        const a = 3 * j,
          b = a + 3 * d;
        const goal = this.chords[at++]! * s;
        const left = !!held[j] || (!!r.target && !a);
        const right = !!held[j + d] || (r.looped && b === last);
        if (left && right) continue;
        const dx = x[b]! - x[a]!,
          dy = x[b + 1]! - x[a + 1]!,
          dz = x[b + 2]! - x[a + 2]!;
        const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (length < 1e-6) continue;
        const gain = clamp(ease * (length - goal), -s * 0.052, s * 0.052) / length;
        // Equal and opposite corrections. A held end never moves.
        if (!left) {
          x[a] += dx * gain;
          x[a + 1] += dy * gain;
          x[a + 2] += dz * gain;
        }
        if (!right) {
          x[b] -= dx * gain;
          x[b + 1] -= dy * gain;
          x[b + 2] -= dz * gain;
        }
      }
    }
  }
}

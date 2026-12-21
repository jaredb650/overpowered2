import type { Skeleton } from 'three';
import { EXTRA_BURN, EXTRA_INFO, EXTRA_OPEN, EXTRA_WEAR, EXTRA_WOUNDS } from './glsl';
import { OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenShape } from './open';
import { wearAmount, WEAR_REGIONS } from './wear';
import { WOUND_TEXELS, WoundKind } from './wounds';

const ease = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};

interface Change {
  at: number;
  kind: number;
  opening: boolean;
  oldRadius: number;
}

/** Snapshot just the surface rows before the first pellet, once per body per volley.
 * Only the selected victim needs the second copy and the per-draw upload. */
export class ImpactReveal {
  private readonly before = new Float32Array(EXTRA_BURN * 4);
  private readonly changes: Change[] = [];
  private final!: Float32Array;
  private drawn!: Float32Array;
  private base = 0;
  age = 0;
  exitAge = 0;

  capture(skeleton: Skeleton): void {
    this.base = skeleton.bones.length * 16;
    this.before.set(skeleton.boneMatrices!.subarray(this.base, this.base + this.before.length));
  }

  prepare(skeleton: Skeleton, exitAge: number): void {
    const data = skeleton.boneMatrices!;
    this.exitAge = exitAge;
    if (this.drawn?.length !== data.length) this.drawn = new Float32Array(data.length);
    this.final ??= new Float32Array(this.before.length);
    this.final.set(data.subarray(this.base, this.base + this.before.length));
    this.changes.length = 0;
    this.collect(EXTRA_INFO, EXTRA_WOUNDS, WOUND_TEXELS, false);
    this.collect(EXTRA_OPEN, EXTRA_OPEN + OPEN_HEAD_TEXELS, OPEN_TEXELS, true);
  }

  private collect(head: number, start: number, stride: number, opening: boolean): void {
    const a = this.before, b = this.final;
    const count = Math.floor(b[head * 4]), previous = Math.floor(a[head * 4]);
    // Full books compact. Compare positions rather than assuming the last N rows are new.
    for (let i = 0; i < count; i++) {
      const at = (start + i * stride) * 4;
      const kind = opening ? b[at + 11] >> 5 : b[at + 11] & 7;
      if (opening ? kind >= OpenShape.island || b[at + 10] !== 0 : kind > WoundKind.crater) continue;
      let oldRadius = 0;
      for (let j = 0; j < previous; j++) {
        const o = (start + j * stride) * 4;
        if (a[o] === b[at] && a[o + 1] === b[at + 1] && a[o + 2] === b[at + 2]) {
          oldRadius = Math.max(oldRadius, a[o + 7]);
        }
      }
      if (oldRadius < b[at + 7]) this.changes.push({ at, kind, opening, oldRadius });
    }
  }

  /** Called after the pose and cavitation updates. The wound books, collision,
   * detached parts and snapshots always use the resolved, unmodified data. */
  frame(source: Float32Array, data: Float32Array): Float32Array {
    const { age, drawn: out, final, base } = this;
    out.set(source);
    for (const { at, kind, opening, oldRadius } of this.changes) {
      const o = base + at;
      // A fresh head ring grows in place on the world clock. Keep staging its
      // current radius until the burst, without applying this hit to a reused slot.
      if (data[o] !== final[at] || data[o + 1] !== final[at + 1] || data[o + 2] !== final[at + 2]
        || data[o + 11] !== final[at + 11]) continue;
      const growing = opening && kind === OpenShape.patch && !oldRadius && data[o + 7] > final[at + 7]
        && data[o + 8] === 1 && final[at + 8] === 1 && data[o + 10] === 0;
      if (!growing && data[o + 7] !== final[at + 7]) continue;
      if (!opening) {
        const exit = kind === WoundKind.exit;
        const t = exit ? age - this.exitAge : age;
        // A pinprick, then the stretched rim splits, overshoots and settles.
        const open = 0.24 * ease(t / 0.055) + 0.76 * ease((t - 0.026) / 0.21)
          + 0.13 * ease((t - 0.11) / 0.12) * (1 - ease((t - 0.23) / 0.15));
        out[o + 7] = Math.max(0.0001, oldRadius + (data[o + 7] - oldRadius) * open);
        if (!oldRadius) {
          out[o + 3] *= ease(t / 0.135);
          for (let j = 8; j <= 10; j++) out[o + j] *= 0.05 + 0.95 * ease(t / 0.14);
        }
        continue;
      }
      const split = ease((age - 0.028) / 0.32);
      if (kind === OpenShape.section) {
        const shift = (1 - split) * data[o + 7] * 0.63 / Math.max(1e-6, Math.hypot(data[o + 4], data[o + 5], data[o + 6]));
        for (let j = 0; j < 3; j++) out[o + j] = data[o + j] + shift * data[o + 4 + j];
      } else {
        out[o + 7] = Math.max(0.0001, oldRadius + (data[o + 7] - oldRadius) * split);
        if (!oldRadius && (kind === OpenShape.channel || kind === OpenShape.bore)) {
          // Keep the near end fixed as the cut advances along the actual bore.
          const travel = 0.02 + 0.98 * ease(age / Math.max(0.09, this.exitAge));
          for (let j = 0; j < 3; j++) {
            out[o + j] = data[o + j] - data[o + 4 + j] * (1 - travel);
            out[o + 4 + j] = data[o + 4 + j] * travel;
          }
        }
      }
      // The three shader thresholds uncover skin, muscle, then bone.
      if (!oldRadius) out[o + 8] = data[o + 8] * ease((age - 0.018) / 0.29);
    }
    for (let i = 0; i < WEAR_REGIONS.length; i++) {
      const at = EXTRA_WEAR * 4 + i;
      if (data[base + at] !== final[at]) continue;
      const gain = wearAmount(final[at]) - wearAmount(this.before[at]);
      if (gain > 0) out[base + at] -= gain * (1 - ease((age - 0.07) / 0.39));
    }
    return out;
  }
}

import type { Skeleton } from 'three';
import { impactAge } from '../../player/bulletImpact';
import { Family } from '../../gore/damageFamily';
import { EXTRA_BURN, EXTRA_IDENTITY, EXTRA_INFO, EXTRA_OPEN, EXTRA_WEAR, EXTRA_WOUNDS } from './glsl';
import { OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenShape } from './open';
import { wearAmount, WEAR_REGIONS } from './wear';
import { MAX_WOUNDS, WOUND_TEXELS, WoundKind, WoundRegion, type WoundSpec } from './wounds';

const ease = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};

interface Change {
  at: number;
  kind: number;
  opening: boolean;
  oldRadius: number;
  delay: number;
}

// A slow-motion capture can overlap the director's capture of the same volley.
// Each reader starts at its own cursor. Discarded replays retain no character.
interface Track {
  count: number;
  rows: Float32Array;
}
const tracks = new WeakMap<Skeleton, Track>();

/** Snapshot just the surface rows before the first pellet, once per body per volley.
 * Only a body drawn during the reveal needs the second copy and the per-draw upload. */
export class ImpactReveal {
  private readonly before = new Float32Array(EXTRA_BURN * 4);
  private readonly changes: Change[] = [];
  private final!: Float32Array;
  private drawn!: Float32Array;
  private base = 0;
  private track?: Track;
  private first = 0;
  age = 0;
  exitAge = 0;

  private realtimeAt?: number;
  private openings = 0;
  get realtime(): boolean { return this.realtimeAt !== undefined; }

  // The opening book has 32 slots. A head patch has the same region bits as a chest patch.
  bodyOpening(slot: number, body: boolean): void {
    if (body) this.openings |= 1 << slot;
    else this.openings &= ~(1 << slot);
  }

  capture(skeleton: Skeleton, realtimeAt?: number): void {
    this.base = skeleton.bones.length * 16;
    this.before.set(skeleton.boneMatrices!.subarray(this.base, this.base + this.before.length));
    this.realtimeAt = realtimeAt === undefined ? undefined : Math.fround(realtimeAt);
    this.openings = 0;
    this.track = undefined;
    if (this.realtime) return; // Only slow motion and replay follow measured travel.
    let track = tracks.get(skeleton);
    if (!track) {
      track = { count: 0, rows: new Float32Array(MAX_WOUNDS * 5) };
      tracks.set(skeleton, track);
    }
    this.track = track;
    this.first = track.count;
  }

  /** Use the book's float precision and bind centre. Compaction can move a cut to another slot. */
  static record(skeleton: Skeleton, spec: WoundSpec, depth: number): void {
    const track = tracks.get(skeleton);
    if (!track || !Number.isFinite(depth) || depth < 0) return;
    const i = (track.count++ % MAX_WOUNDS) * 5, rows = track.rows;
    rows[i] = spec.cx; rows[i + 1] = spec.cy; rows[i + 2] = spec.cz;
    rows[i + 3] = spec.kind;
    rows[i + 4] = depth;
  }

  private delay(at: number, kind: number): number {
    // Start a live entry at the stretched rim so even the impact frame reads.
    if (this.realtime) return kind === WoundKind.exit ? this.exitAge : -0.055;
    const track = this.track, b = this.final;
    if (track) {
      const { rows, count } = track;
      const first = Math.max(this.first, count - MAX_WOUNDS);
      for (let n = count - 1; n >= first; n--) {
        const i = (n % MAX_WOUNDS) * 5;
        if (rows[i] === b[at] && rows[i + 1] === b[at + 1] && rows[i + 2] === b[at + 2] && rows[i + 3] === kind)
          return impactAge(rows[i + 4]);
      }
    }
    return kind === WoundKind.exit ? this.exitAge : 0;
  }

  prepare(skeleton: Skeleton, exitAge: number): void {
    const data = skeleton.boneMatrices!;
    this.exitAge = exitAge;
    if (this.drawn?.length !== data.length) this.drawn = new Float32Array(data.length);
    this.final ??= new Float32Array(this.before.length);
    this.final.set(data.subarray(this.base, this.base + this.before.length));
    this.changes.length = 0;
    if (this.track !== tracks.get(skeleton)) this.track = undefined;
    this.collect(EXTRA_INFO, EXTRA_WOUNDS, WOUND_TEXELS, false, data);
    this.track = undefined;
    this.collect(EXTRA_OPEN, EXTRA_OPEN + OPEN_HEAD_TEXELS, OPEN_TEXELS, true, data);
  }

  private collect(head: number, start: number, stride: number, opening: boolean, data: Float32Array): void {
    const a = this.before, b = this.final;
    const count = Math.floor(b[head * 4]), previous = Math.floor(a[head * 4]);
    // Full books compact. Compare positions rather than assuming the last N rows are new.
    for (let i = 0; i < count; i++) {
      const at = (start + i * stride) * 4;
      const kind = opening ? b[at + 11] >> 5 : b[at + 11] & 7;
      if (opening ? kind >= OpenShape.island || b[at + 10] !== 0 : kind > WoundKind.crater) continue;
      if (this.realtime) {
        if (opening) {
          if (!(this.openings & (1 << i)) || b[at + 9] !== 0) continue;
        } else {
          // A pellet volley can also hit the head. Leave those rows entirely to HeadTear.
          const stamp = this.base + (EXTRA_IDENTITY + i) * 4;
          if (data[stamp + 3] !== this.realtimeAt || (b[at + 11] >> 3 & WoundRegion.cranial)) continue;
          const family = Math.floor(data[stamp + 2]);
          if (family < Family.rapid || family > Family.spread) continue;
        }
      }
      // Below capacity a fallback hit can shift a merged wound's centre but keeps its slot.
      let oldRadius = this.realtime && !opening && count < MAX_WOUNDS && i < previous ? a[at + 7] : 0;
      for (let j = 0; j < previous; j++) {
        const o = (start + j * stride) * 4;
        if (a[o] === b[at] && a[o + 1] === b[at + 1] && a[o + 2] === b[at + 2]) {
          oldRadius = Math.max(oldRadius, a[o + 7]);
        }
      }
      if (oldRadius < b[at + 7]) this.changes.push({ at, kind, opening, oldRadius, delay: opening ? 0 : this.delay(at, kind) });
    }
  }

  /** Called after the pose and cavitation updates. The wound books, collision,
   * detached parts and snapshots always use the resolved, unmodified data. */
  frame(source: Float32Array, data: Float32Array): Float32Array {
    const { age, drawn: out, final, base } = this;
    if (this.realtime && !this.changes.length) return source;
    out.set(source);
    for (const { at, kind, opening, oldRadius, delay } of this.changes) {
      const o = base + at;
      // A fresh head ring grows in place on the world clock. Keep staging its
      // current radius until the burst, without applying this hit to a reused slot.
      if (data[o] !== final[at] || data[o + 1] !== final[at + 1] || data[o + 2] !== final[at + 2]
        || data[o + 11] !== final[at + 11]) continue;
      const growing = opening && kind === OpenShape.patch && !oldRadius && data[o + 7] > final[at + 7]
        && data[o + 8] === 1 && final[at + 8] === 1 && data[o + 10] === 0;
      if (!growing && data[o + 7] !== final[at + 7]) continue;
      if (!opening) {
        const t = age - delay;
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
    if (this.realtime) return out;
    for (let i = 0; i < WEAR_REGIONS.length; i++) {
      const at = EXTRA_WEAR * 4 + i;
      if (data[base + at] !== final[at]) continue;
      const gain = wearAmount(final[at]) - wearAmount(this.before[at]);
      if (gain > 0) out[base + at] -= gain * (1 - ease((age - 0.07) / 0.39));
    }
    return out;
  }
}

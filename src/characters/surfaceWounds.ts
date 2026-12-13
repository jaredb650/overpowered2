import { DevFlags } from '../core/devflags';
import { WoundRegion, newWoundSpec, MAX_WOUNDS, WOUND_TEXELS, WoundBook, WoundKind, type WoundSpec } from './anatomy/wounds';

/** Keep a fresh impact on its own surface. Merging into a distant slot can drag the only mark off the shot. */
export class SurfaceWoundBook extends WoundBook {
  constructor(private readonly texels: Float32Array, private readonly first: number, onCount: (count: number) => void) {
    super(texels, first, onCount);
  }

  override add(wound: WoundSpec, surface = false): void {
    if (!surface) {
      super.add(wound);
      return;
    }
    const mark = this.weather(wound);
    if (this.count === MAX_WOUNDS) this.recycle();
    this.lastPromoted = false;
    this.append(mark);
  }

  private readonly worn = newWoundSpec();

  /** Use prior openings on the same face of the same body part. Working in
   * bind space makes this survive pose changes, severing and corpse baking.
   * Only the new visual cut grows. Nothing reports a gameplay promotion. */
  private weather(w: WoundSpec): WoundSpec {
    if (w.hx || w.hy || w.hz || w.regions & (WoundRegion.cranial | WoundRegion.channel)) return w;
    const layers = DevFlags.layeredWounds;
    if (w.kind === WoundKind.crater && layers) {
      const out = Object.assign(this.worn, w);
      out.regions |= WoundRegion.impact;
      return out;
    }
    if (w.kind !== WoundKind.hole || (!layers && !DevFlags.woundGrowth)) return w;
    // The outer material breaks back a few millimetres beyond a small contact.
    // Keep the input immutable: gameplay, the exit and the blood walker each use it.
    const out = Object.assign(this.worn, w);
    if (layers) {
      out.regions |= WoundRegion.impact;
      const breakBack = Math.min(w.radius * 0.42, 0.0055, Math.max(0, (0.031 - w.radius) * 0.5));
      out.radius = Math.max(w.radius, Math.min(w.limit, w.radius + breakBack));
      out.ragged = Math.max(0.56, w.ragged);
    }
    if (!DevFlags.woundGrowth) return out;
    let wear = 0;
    const d = this.texels;
    for (let i = 0; i < this.count && wear < 4; i++) {
      const o = this.first + i * WOUND_TEXELS * 4;
      const code = Math.floor(d[o + 11]!);
      if ((code & 7) !== WoundKind.hole && (code & 7) !== WoundKind.crater) continue;
      const regions = code >> 3;
      if (!(regions & w.regions & WoundRegion.all) || regions & WoundRegion.cranial) continue;
      if (d[o + 4] || d[o + 5] || d[o + 6]) continue;
      const dx = w.cx - d[o]!, dy = w.cy - d[o + 1]!, dz = w.cz - d[o + 2]!;
      const dist2 = dx * dx + dy * dy + dz * dz;
      const reach = Math.min(0.065, out.radius + d[o + 7]! + 0.012);
      if (dist2 >= reach * reach) continue;
      const ax = d[o + 8]!, ay = d[o + 9]!, az = d[o + 10]!;
      if (ax * w.nx + ay * w.ny + az * w.nz <= 0.55 * Math.hypot(ax, ay, az)) continue;
      wear += 1 - dist2 / (reach * reach);
    }
    if (wear === 0) return out;
    const load = Math.min(1, wear / 4);
    out.radius = Math.max(out.radius, Math.min(w.limit, out.radius * (1 + 1.35 * load)));
    out.ragged += (1 - out.ragged) * load;
    out.depth = w.depth + Math.min(0.035, Math.max(0, 0.2 - w.depth)) * load;
    if (wear >= 2.5 && out.radius >= 0.024) out.kind = WoundKind.crater;
    return out;
  }

  private recycle(): void {
    let oldest = 0;
    let best = Infinity;
    for (let i = 0; i < this.count; i++) {
      const kind = this.kind(i);
      // Keep torn-open wounds and cuts before small paint and punctures. Equal sizes keep their age order.
      const priority = kind === WoundKind.graze ? 0 : kind === WoundKind.hole || kind === WoundKind.dent ? 1 : 2;
      const score = priority + this.radius(i);
      if (score >= best) continue;
      oldest = i;
      best = score;
    }
    const saved = this.save();
    const stride = WOUND_TEXELS * 4;
    this.texels.copyWithin(this.first + oldest * stride, this.first + (oldest + 1) * stride, this.first + saved.count * stride);
    saved.limits.copyWithin(oldest, oldest + 1, saved.count);
    saved.count--;
    this.load(saved);
  }
}

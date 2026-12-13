import { DevFlags } from '../core/devflags';
import { WoundRegion, newWoundSpec, MAX_WOUNDS, WOUND_TEXELS, WoundBook, WoundKind, TEAR_SHIFT, type WoundSpec } from './anatomy/wounds';

/** Keep a fresh impact on its own surface. Merging into a distant slot can drag the only mark off the shot. */
export class SurfaceWoundBook extends WoundBook {
  constructor(private readonly texels: Float32Array, private readonly first: number, onCount: (count: number) => void) {
    super(texels, first, onCount);
  }

  override add(wound: WoundSpec, surface = false): void {
    if (!surface) {
      const count = this.count;
      super.add(wound);
      if (this.torn && count === this.count) this.markTears();
      return;
    }
    const mark = this.weather(wound);
    const recycled = this.count === MAX_WOUNDS;
    if (recycled) this.recycle();
    this.lastPromoted = false;
    this.append(mark);
    if (this.count > 1) this.markTears(!recycled);
  }

  /** Which of the current precise openings have lost the strip of material between them.
   * The texels carry the answer to a detached part or restored body. Only a changed book
   * needs to refit the close-up folds. */
  torn = false;
  refit = false;

  override clear(): void {
    super.clear();
    this.torn = this.refit = false;
  }

  override adopt(from: WoundBook): void {
    super.adopt(from);
    this.markTears();
  }

  override load(saved: ReturnType<WoundBook['save']>): void {
    super.load(saved);
    this.markTears();
  }

  private markTears(appended = false): void {
    const enabled = DevFlags.underSkin && DevFlags.layeredWounds && DevFlags.tornSurfaces;
    if (!enabled && !this.torn && appended) return;
    const d = this.texels;
    const step = WOUND_TEXELS * 4;
    const end = this.first + this.count * step;
    // On append only compare the new mark. Merging, restoring and recycling have to
    // revisit the surviving pairs. An unrelated contact leaves the fitted mesh intact.
    const extend = appended && enabled;
    if (!extend) this.torn = this.refit = false;
    for (let a = extend ? end - step : this.first; a < end; a += step) {
      const code = Math.floor(d[a + 11]!);
      d[a + 11] -= (code >> TEAR_SHIFT) << TEAR_SHIFT;
      if (!enabled || !canTear(d, a, code)) continue;
      for (let b = this.first; b < a; b += step) {
        const other = Math.floor(d[b + 11]!);
        if (!canTear(d, b, other) || !((code & other) >> 3 & WoundRegion.all)) continue;
        const dx = d[a]! - d[b]!, dy = d[a + 1]! - d[b + 1]!, dz = d[a + 2]! - d[b + 2]!;
        const r = Math.min(0.074, d[a + 7]! + d[b + 7]! + 0.004);
        const dsq = dx * dx + dy * dy + dz * dz;
        if (dsq >= r * r) continue;
        const ax = d[a + 8]!, ay = d[a + 9]!, az = d[a + 10]!;
        const bx = d[b + 8]!, by = d[b + 9]!, bz = d[b + 10]!;
        const l = Math.hypot(ax, ay, az), m = Math.hypot(bx, by, bz);
        if (ax * bx + ay * by + az * bz <= 0.57 * l * m) continue;
        // Opposite sides, and stacked parallel layers of a thin sleeve, must stay separate.
        // A curve can turn between contacts, but its chord runs across their average normal.
        const gap = (dx * ax + dy * ay + dz * az) / l + (dx * bx + dy * by + dz * bz) / m;
        if (Math.abs(gap) > 0.006 + 0.43 * Math.sqrt(dsq)) continue;
        if (d[a + 11]! < (3 << TEAR_SHIFT)) d[a + 11] += 1 << TEAR_SHIFT;
        if (d[b + 11]! < (3 << TEAR_SHIFT)) d[b + 11] += 1 << TEAR_SHIFT;
        this.torn = this.refit = true;
      }
    }
  }

  private readonly worn = newWoundSpec();

  /** Use prior openings on the same face of the same body part. Working in
   * bind space makes this survive pose changes, severing and corpse baking.
   * Only the new visual cut grows. Nothing reports a gameplay promotion. */
  private weather(w: WoundSpec): WoundSpec {
    if (w.depth <= 0 || w.hx || w.hy || w.hz || w.regions & (WoundRegion.cranial | WoundRegion.channel)) return w;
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
    super.load(saved);
  }
}

function canTear(d: Float32Array, i: number, code: number): boolean {
  const kind = code & 7, region = code >> 3;
  return (kind === WoundKind.hole || kind === WoundKind.crater) && !!(region & WoundRegion.impact)
    && !(region & (WoundRegion.cranial | WoundRegion.channel)) && (region & WoundRegion.all) !== WoundRegion.all
    && d[i + 7]! >= 0.008 && d[i + 7]! <= 0.042 && !d[i + 4] && !d[i + 5] && !d[i + 6];
}

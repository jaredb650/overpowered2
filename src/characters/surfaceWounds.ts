import { MAX_WOUNDS, WOUND_TEXELS, WoundBook, WoundKind, type WoundSpec } from './anatomy/wounds';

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
    if (this.count === MAX_WOUNDS) this.recycle();
    const regions = wound.regions;
    // An empty region mask prevents the ordinary overlap search. Restore the region bits in the written slot.
    wound.regions = 0;
    super.add(wound);
    wound.regions = regions;
    const code = this.first + this.count * WOUND_TEXELS * 4 - 1;
    this.texels[code] = this.texels[code]! + regions * 8;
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

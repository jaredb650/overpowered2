/** Per-world crowding and emission limits. Dust can overlap well beyond the edges of a mark. */
export class ImpactHistory {
  private readonly hits: Float64Array;
  private next = 0;
  private frame = -Infinity;
  frameCount = 0;
  overlaps = 0;

  constructor(slots: number) {
    this.hits = new Float64Array(slots * 4).fill(-Infinity);
  }

  clear(): void {
    this.hits.fill(-Infinity);
    this.next = this.frameCount = this.overlaps = 0;
    this.frame = -Infinity;
  }

  inFrame(now: number): number {
    if (now !== this.frame) {
      this.frame = now;
      this.frameCount = 0;
    }
    return this.frameCount++;
  }

  record(x: number, y: number, z: number, now: number, radius: number, window: number, markRadius = 0): number {
    const hits = this.hits;
    let crowd = 0;
    this.overlaps = 0;
    for (let i = 0; i < hits.length; i += 4) {
      const age = now - hits[i + 3]!;
      if (age < 0 || age > window) continue;
      const dx = hits[i]! - x, dy = hits[i + 1]! - y, dz = hits[i + 2]! - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < radius * radius) crowd++;
      if (d2 < markRadius * markRadius) this.overlaps++;
    }
    const i = this.next;
    hits[i] = x;
    hits[i + 1] = y;
    hits[i + 2] = z;
    hits[i + 3] = now;
    this.next = (i + 4) % hits.length;
    return crowd;
  }
}

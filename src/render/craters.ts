/**
 * The marks blasts leave (docs/notes/fx.md, "Craters"): which picture of the crater atlas a mark is drawn from, and the
 * pool that decides which slot it takes. Pure: no three, no GL, so the rules are tested on their own
 * (`craters.test.ts`). `Decals.crater` writes what the pool decides into the decal buffer.
 *
 * The rules:
 * - `limit` marks at most (the quality preset's `craters`), in fixed slots, never allocated after load.
 * - A few slots of that are kept for marks fading out (`fadeRoom`): once the marks not fading fill the rest, each new
 *   one starts the oldest fading, over `CRATER_FADE` seconds, and its slot is free again when it is gone. Nothing pops.
 * - When every slot is full of marks still fading, a small mark (grenade, rocket) is skipped; a big one takes the slot
 *   that has faded furthest.
 * - A mark landing on one already there (same face, centre within a third of the larger's width) refreshes it instead
 *   of stacking a second: it becomes the newest, and grows to the bigger of the two.
 */
import type { CraterSet, CraterTier } from '../core/contracts';
import { CRATER_ATLAS } from './craterAtlas';

export const CRATER_TIERS: readonly CraterTier[] = ['grenade', 'rocket', 'shell', 'bomb', 'huge'];
/** Apparent depth as a fraction of the decal width. Metal dents, dirt gives way, wall soot stays flat. */
export const CRATER_DEPTH: Readonly<Record<CraterSet, number>> = { concrete: 0.085, dirt: 0.105, metal: 0.045, wall: 0 };
/** The slots the buffer has for marks: the most any quality uses. */
export const CRATER_CAPACITY = 128;
/** Seconds a mark takes to fade away once a newer one needs its place. */
export const CRATER_FADE = 3;
/** Seconds a fresh big mark's embers glow. */
export const CRATER_GLOW = 2.2;
/** Tiers from here up take a slot even when every slot is still fading: they are rare and they are the point. */
const BIG = 2;

/** Slots kept for marks fading out, out of `limit`. */
export function fadeRoom(limit: number): number {
  return Math.max(2, Math.ceil(limit / 8));
}

/** The atlas pictures for each set and tier, by their place on the atlas. Every set and tier has at least one. */
export const CRATER_CELLS: Readonly<Record<CraterSet, Readonly<Record<CraterTier, readonly number[]>>>> = (() => {
  const names = CRATER_ATLAS.names as readonly string[];
  const out = {} as Record<CraterSet, Record<CraterTier, number[]>>;
  const walls = names.flatMap((n, i) => (n.startsWith('wall-') ? [i] : []));
  for (const set of ['concrete', 'dirt', 'metal', 'wall'] as const) {
    out[set] = {} as Record<CraterTier, number[]>;
    for (const tier of CRATER_TIERS) {
      const own = set === 'wall' ? walls : names.flatMap((n, i) => (n.startsWith(`${tier}-${set}-`) ? [i] : []));
      out[set][tier] = own.length > 0 ? own : names.flatMap((n, i) => (n.startsWith(`${tier}-concrete-`) ? [i] : []));
    }
  }
  return out;
})();

export class CraterPool {
  readonly capacity: number;
  /** Slots in use, at most `capacity`. */
  limit: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly nx: Float32Array;
  readonly ny: Float32Array;
  readonly nz: Float32Array;
  readonly size: Float32Array;
  /** Tier index, -1 for an empty slot. */
  readonly tier: Int8Array;
  /** World time it was laid or last refreshed. */
  readonly born: Float64Array;
  /** World time it started fading, -1 while it stays. */
  readonly dieAt: Float64Array;
  /** One past the last slot that holds a mark: the draw runs this far. */
  high = 0;
  /** What the last `place` did: refreshed an old mark (and whether that grew it), or laid a new one. */
  refreshed = false;
  upgraded = false;
  /** Small marks skipped since the last clear because every slot was still fading. */
  skipped = 0;

  constructor(capacity = CRATER_CAPACITY, limit = capacity) {
    this.capacity = capacity;
    this.limit = Math.max(1, Math.min(capacity, limit));
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.z = new Float32Array(capacity);
    this.nx = new Float32Array(capacity);
    this.ny = new Float32Array(capacity);
    this.nz = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.tier = new Int8Array(capacity).fill(-1);
    this.born = new Float64Array(capacity);
    this.dieAt = new Float64Array(capacity).fill(-1);
  }

  /** Marks that stay (not fading). */
  get staying(): number {
    let n = 0;
    for (let i = 0; i < this.high; i++) if (this.tier[i]! >= 0 && this.dieAt[i]! < 0) n++;
    return n;
  }

  /** Marks fading out. */
  get fading(): number {
    let n = 0;
    for (let i = 0; i < this.high; i++) if (this.tier[i]! >= 0 && this.dieAt[i]! >= 0) n++;
    return n;
  }

  /**
   * Finds the slot for a mark `size` wide of tier `tier` (index into `CRATER_TIERS`) at a point on a face with unit
   * normal (nx, ny, nz), and records it there. Returns the slot, or -1 when the mark is skipped. `refreshed` and
   * `upgraded` say what happened.
   */
  place(now: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number, size: number, tier: number): number {
    this.refreshed = false;
    this.upgraded = false;
    // A repeat hit on the same spot of the same face refreshes the mark already there.
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.high; i++) {
      if (this.tier[i]! < 0 || this.dieAt[i]! >= 0) continue;
      if (nx * this.nx[i]! + ny * this.ny[i]! + nz * this.nz[i]! < 0.9) continue;
      const dx = px - this.x[i]!, dy = py - this.y[i]!, dz = pz - this.z[i]!;
      const off = dx * this.nx[i]! + dy * this.ny[i]! + dz * this.nz[i]!;
      if (Math.abs(off) > 0.6) continue;
      const along = dx * dx + dy * dy + dz * dz - off * off;
      const reach = Math.max(size, this.size[i]!) / 3;
      if (along < reach * reach && along < bestD) {
        best = i;
        bestD = along;
      }
    }
    if (best >= 0) {
      this.refreshed = true;
      this.born[best] = now;
      if (tier > this.tier[best]! || size > this.size[best]! * 1.05) {
        this.upgraded = true;
        this.tier[best] = Math.max(tier, this.tier[best]!);
        this.size[best] = Math.max(size, this.size[best]!);
      }
      return best;
    }
    let slot = -1;
    for (let i = 0; i < this.limit; i++) {
      if (this.tier[i]! < 0 || (this.dieAt[i]! >= 0 && now - this.dieAt[i]! >= CRATER_FADE)) {
        slot = i;
        break;
      }
    }
    if (slot < 0) {
      if (tier < BIG) {
        this.skipped++;
        return -1;
      }
      // A big mark takes the slot that has faded furthest, or failing that the oldest.
      let first = Infinity;
      for (let i = 0; i < this.limit; i++) {
        const t = this.dieAt[i]! >= 0 ? this.dieAt[i]! - 1e9 : this.born[i]!;
        if (t < first) {
          first = t;
          slot = i;
        }
      }
    }
    this.x[slot] = px;
    this.y[slot] = py;
    this.z[slot] = pz;
    this.nx[slot] = nx;
    this.ny[slot] = ny;
    this.nz[slot] = nz;
    this.size[slot] = size;
    this.tier[slot] = tier;
    this.born[slot] = now;
    this.dieAt[slot] = -1;
    if (slot >= this.high) this.high = slot + 1;
    this.retireOldest(now, slot);
    return slot;
  }

  /** While more marks stay than the limit leaves room for, the oldest start fading. `keep` is never chosen. */
  private retireOldest(now: number, keep: number): void {
    let over = this.staying - (this.limit - fadeRoom(this.limit));
    while (over-- > 0) {
      let oldest = -1;
      let t = Infinity;
      for (let i = 0; i < this.high; i++) {
        if (i === keep || this.tier[i]! < 0 || this.dieAt[i]! >= 0) continue;
        if (this.born[i]! < t) {
          t = this.born[i]!;
          oldest = i;
        }
      }
      if (oldest < 0) return;
      this.dieAt[oldest] = now;
    }
  }

  /**
   * Empties every slot whose fade has finished, writing their numbers into `out` (as many as fit). Returns how many.
   * `high` shrinks past empty slots at the end.
   */
  sweep(now: number, out: Int32Array): number {
    let n = 0;
    for (let i = 0; i < this.high; i++) {
      if (this.tier[i]! >= 0 && this.dieAt[i]! >= 0 && now - this.dieAt[i]! >= CRATER_FADE) {
        this.tier[i] = -1;
        this.dieAt[i] = -1;
        if (n < out.length) out[n++] = i;
      }
    }
    while (this.high > 0 && this.tier[this.high - 1]! < 0) this.high--;
    return n;
  }

  /** A new limit (a quality change). Marks past it are dropped at once; then the oldest fade to make room. */
  setLimit(limit: number, now: number): void {
    this.limit = Math.max(1, Math.min(this.capacity, Math.floor(limit)));
    for (let i = this.limit; i < this.high; i++) {
      this.tier[i] = -1;
      this.dieAt[i] = -1;
    }
    if (this.high > this.limit) this.high = this.limit;
    while (this.high > 0 && this.tier[this.high - 1]! < 0) this.high--;
    this.retireOldest(now, -1);
  }

  clear(): void {
    this.tier.fill(-1);
    this.dieAt.fill(-1);
    this.high = 0;
    this.skipped = 0;
    this.refreshed = false;
    this.upgraded = false;
  }
}

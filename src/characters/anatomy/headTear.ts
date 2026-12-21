import { OpenDepth } from './open';

/** Short-lived draw state for attached heads. The books, hit tests, severed
 * parts and corpse snapshots always see the finished wound. Only the texels
 * uploaded with this frame's bones get the smaller opening. */
export type TearLayer = 'entry' | 'exit' | 'patch' | 'channel' | 'section';
interface Tear {
  layer: TearLayer;
  start: number;
  x: number;
  y: number;
  z: number;
}

export class HeadTear {
  private readonly slots = new Map<number, Tear>();
  private readonly drawn: Float32Array;

  constructor(private readonly data: Float32Array) {
    this.drawn = new Float32Array(data.length);
  }

  get active(): boolean { return this.slots.size > 0; }

  clear(): void { this.slots.clear(); }

  start(offset: number, layer: TearLayer, now: number): void {
    const d = this.data;
    this.slots.set(offset, { layer, start: now, x: d[offset]!, y: d[offset + 1]!, z: d[offset + 2]! });
  }

  /** A lethal hit can promote the new cut before its first draw, moving
   * its slot in the opening book. Only carry over a tear from this hit. */
  replaceSection(tag: number, now: number): boolean {
    for (const [o, tear] of this.slots) {
      if (tear.layer !== 'section' || this.data[o + 9] !== tag) continue;
      this.slots.delete(o);
      return tear.start === now;
    }
    return false;
  }

  /** Called after Skeleton.update writes the pose, before the one texture upload. */
  frame(now: number): Float32Array {
    const d = this.data, out = this.drawn;
    out.set(d);
    for (const [o, tear] of this.slots) {
      const { layer, start, x, y, z } = tear;
      const age = Math.max(0, now - start);
      const duration = layer === 'entry' ? 0.052 : layer === 'section' ? 0.080 : 0.068;
      // Either book can compact or recycle a slot under a volley. Never pull
      // the replacement closed, even if it lands during the same frame.
      // A scripted burst can merge its growing ring into an existing patch.
      // Leave that slot entirely to stepRing, including on the impact frame.
      const ring = layer === 'patch' && d[o + 8]! >= OpenDepth.through;
      if (ring || age >= duration || d[o] !== x || d[o + 1] !== y || d[o + 2] !== z) {
        this.slots.delete(o);
        continue;
      }
      const left = (1 - age / duration) ** 2;
      if (layer === 'section') {
        // Drive the fracture from the outside down to the fitted lining.
        // Translating along its normal keeps the jagged profile intact.
        const shift = left * d[o + 7]! * 0.55 / Math.max(1e-6, Math.hypot(d[o + 4]!, d[o + 5]!, d[o + 6]!));
        for (let j = 0; j < 3; j++) out[o + j] += shift * d[o + 4 + j]!;
      } else {
        // The puncture leads, then the exit and surrounding skin tear back.
        const scale = 1 - left * (layer === 'entry' ? 0.68 : 0.84);
        out[o + 7] *= scale;
        // A patch's half-vector is its depth. Keep through-shot paths fixed.
        if (layer === 'patch') for (let j = 4; j < 7; j++) out[o + j] *= scale;
      }
    }
    return this.active ? out : d;
  }
}

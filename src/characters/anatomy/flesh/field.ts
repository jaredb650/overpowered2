/** The CPU's side of the shared edge (fieldGlsl.ts): the same sines, the same order, so both cut one line. */
import { EXTRA_INFO, EXTRA_OPEN, EXTRA_WOUNDS } from '../glsl';
import { BAND_SIDE, OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenDepth, OpenShape } from '../open';
import { TEAR_SHIFT, TEAR_STEP, WOUND_TEXELS, WoundKind, WoundRegion } from '../wounds';
import { ABOVE, DEEP, EXTRA, FLESH_MIN, JOIN, Layer, SHARE, type LayerId } from './fieldGlsl';

export { FLESH_MIN, Layer, type LayerId };

/** Whether a wound record is one this system cuts and lines. `r` with its tears. */
export function isFleshWound(code: number, r: number): boolean {
  const kind = code & 7;
  return (kind === WoundKind.hole || kind === WoundKind.exit || kind === WoundKind.crater)
    && !((code >> 3) & (WoundRegion.channel | WoundRegion.cranial)) && r >= FLESH_MIN;
}

/** Sine to a few parts in a hundred million, at a third of the cost: an edge asks for a hundred thousand of them. */
export function wave(x: number): number {
  let k = x * 0.15915494309189535;
  k -= Math.floor(k + 0.5);
  let t = k * 6.283185307179586;
  if (t > 1.5707963267948966) t = 3.141592653589793 - t;
  else if (t < -1.5707963267948966) t = -3.141592653589793 - t;
  const q = t * t;
  return t * (1 + q * (-0.16666666641626524 + q * (0.008333329385889463 + q * (-0.00019839334836096632 + q * 0.0000027181216275479))));
}

const wander = (x: number, y: number, z: number, ph: number): number =>
  wave(x * 2.1 + y * 1.3 + ph) * 0.45 + wave(y * 3.7 - z * 2.9 + ph * 1.7) * 0.32 + wave(z * 6.1 + x * 5.3 - ph * 2.3) * 0.23;
const fray = (x: number, y: number, z: number, ph: number): number =>
  wave(x * 171 + y * 83 + ph) * wave(y * 137 - z * 191 + ph * 1.3);
const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

interface Site {
  /** 0 a wound, else its `OpenShape` + 1. */
  shape: number;
  x: number; y: number; z: number;
  ax: number; ay: number; az: number;
  half: number;
  r: number;
  /** A wound's radius before its tears: how far under the skin it still cuts. */
  own: number;
  depth: number;
  ragged: number;
  regions: number;
  ph: number;
  reach: number;
}

/** The CPU's side of `op2FleshEdge`, over the openings a body has now. */
export class FleshField {
  readonly sites: Site[] = [];
  /** Changes whenever what is open does: two fields with one key cut the same. */
  key = '';
  /** The opening the last `edge` asked about was nearest to. */
  private at = -1;
  /** The openings that can matter to the triangle being worked on (`focus`), and how many. */
  private readonly close: Site[] = [];
  private focused = false;

  /** @param extras Float offset of the body's extra texels in its bone texture. */
  load(d: Float32Array, extras: number): this {
    this.sites.length = 0;
    this.key = '';
    const count = Math.trunc(d[extras + EXTRA_INFO * 4]!);
    for (let i = 0; i < count; i++) {
      const o = extras + (EXTRA_WOUNDS + i * WOUND_TEXELS) * 4;
      const coded = d[o + 11]!, code = Math.trunc(coded);
      const r = d[o + 7]! + (code >> TEAR_SHIFT) * TEAR_STEP;
      if (!isFleshWound(code, r)) continue;
      const x = d[o]!, y = d[o + 1]!, z = d[o + 2]!;
      const nx = d[o + 8]!, ny = d[o + 9]!, nz = d[o + 10]!, depth = Math.hypot(nx, ny, nz), k = 1 / Math.max(depth, 1e-4);
      this.push({ shape: 0, x, y, z, ax: nx * k, ay: ny * k, az: nz * k, half: 0, r, own: d[o + 7]!, depth, ragged: coded - code,
        regions: (code >> 3) & 31, ph: x * 37.1 + y * 91.7 + z * 53.3, reach: 2 * r + 0.23 });
    }
    const head = extras + EXTRA_OPEN * 4, opens = Math.trunc(d[head]!);
    for (let i = 0; i < opens; i++) {
      const o = head + (OPEN_HEAD_TEXELS + i * OPEN_TEXELS) * 4;
      const coded = d[o + 11]!, code = Math.trunc(coded), shape = code >> 5;
      if (shape > OpenShape.bore || d[o + 8]! <= OpenDepth.skin + 0.001) continue;
      const x = d[o]!, y = d[o + 1]!, z = d[o + 2]!, half = Math.hypot(d[o + 4]!, d[o + 5]!, d[o + 6]!), k = half > 1e-4 ? 1 / half : 0;
      this.push({ shape: shape + 1, x, y, z, ax: d[o + 4]! * k, ay: k ? d[o + 5]! * k : 1, az: d[o + 6]! * k, half, r: d[o + 7]!, own: d[o + 7]!,
        depth: d[o + 8]!, ragged: coded - code, regions: code & 31, ph: x * 37.1 + y * 91.7 + z * 53.3, reach: d[o + 3]! });
    }
    return this;
  }

  private push(s: Site): void {
    this.sites.push(s);
    this.key += `${s.shape},${s.x.toFixed(4)},${s.y.toFixed(4)},${s.z.toFixed(4)},${s.half.toFixed(4)},${s.r.toFixed(4)},${s.depth.toFixed(3)},${s.regions};`;
  }

  /**
   * Looks only at openings that reach into a ball, until `blur`. The edge itself is the same: what is left out is farther off
   * than any two openings pull on each other. False if none does.
   */
  focus(x: number, y: number, z: number, r: number): boolean {
    this.close.length = 0;
    this.focused = true;
    for (const s of this.sites) {
      const q = (s.shape ? s.reach : 1.75 * s.r + 0.03) + r;
      if ((x - s.x) ** 2 + (y - s.y) ** 2 + (z - s.z) ** 2 < q * q) this.close.push(s);
    }
    return this.close.length > 0;
  }

  blur(): void {
    this.focused = false;
  }

  get any(): boolean {
    return this.sites.length > 0;
  }

  /** Whether an opening can reach a ball. */
  near(x: number, y: number, z: number, r: number): boolean {
    for (const s of this.sites) {
      const q = (s.shape ? s.reach : 1.5 * s.r + 0.03) + r;
      if ((x - s.x) ** 2 + (y - s.y) ** 2 + (z - s.z) ** 2 < q * q) return true;
    }
    return false;
  }

  /** Metres outside the nearest edge of `layer`; under 0, it has gone. */
  edge(x: number, y: number, z: number, region: number, layer: LayerId): number {
    const share = SHARE[layer]!, add = layer === 4 ? EXTRA[3]! : EXTRA[layer]!, deep = DEEP[layer]!;
    let best = 1, first = 1;
    this.at = -1;
    const sites = this.focused ? this.close : this.sites;
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i]!;
      if (!(s.regions & region)) continue;
      const dx = x - s.x, dy = y - s.y, dz = z - s.z, d2 = dx * dx + dy * dy + dz * dz;
      const along = dx * s.ax + dy * s.ay + dz * s.az;
      if (!s.shape) {
        if (d2 > s.own * s.own * 4 + 0.05 || s.depth < deep) continue;
        const back = layer < 2 ? Math.max(0.07, s.own * 0.6) : region > 1 ? 0.012 + s.r * 0.75 : layer === 2 ? 0.05 + s.r * 0.35 : 0.035 + s.r * 0.3;
        const past = Math.max(-along - ABOVE, along - back, 0);
        const rl = s.r * share + add, k = 1 / s.r, plain = Math.sqrt(Math.max(0, d2 - along * along)) + past * 2 - rl;
        // Tracing a line, only what is near it has to be exact: farther off than it can wander, its side is all that matters.
        if (this.focused && Math.abs(plain) > rl * (layer === 0 ? 0.46 : 0.24) + 0.017) {
          if (plain < first) { first = plain; this.at = i; }
          best = smin(best, plain, Math.min(JOIN, s.r * 0.5));
          continue;
        }
        const rag = layer === 0 ? 0.3 * wander(dx * 2.2 * k, dy * 2.2 * k, dz * 2.2 * k, s.ph) + 0.16 * wander(dx * 4.1 * k, dy * 4.1 * k, dz * 4.1 * k, s.ph + 2)
          : 0.24 * s.ragged * wander(dx * k, dy * k, dz * k, s.ph + layer * 0.9);
        const f = plain - rl * rag + Math.min(0.0032, s.r * 0.09) * fray(x, y, z, s.ph + layer);
        if (f < first) { first = f; this.at = i; }
        best = smin(best, f, Math.min(JOIN, s.r * 0.5));
        continue;
      }
      if (d2 > s.reach * s.reach) continue;
      const cut = layer < 2 ? OpenDepth.skin : layer === 2 ? OpenDepth.muscle : OpenDepth.bone;
      if (s.depth <= cut + 0.001) continue;
      const shape = s.shape - 1;
      let inside: number;
      if (shape === OpenShape.band) {
        const k = 1 / Math.max(s.r, 0.02);
        const end = s.half + 0.012 * s.ragged * wander(dx * k, dy * k, dz * k, s.ph + Math.sign(along) * 2 + layer);
        inside = Math.min(end - Math.abs(along), s.r * BAND_SIDE - Math.sqrt(Math.max(0, d2 - along * along)));
      } else {
        const t = Math.min(s.half, Math.max(-s.half, along)), k = 1 / s.r;
        let r = s.r * (1 + 0.2 * s.ragged * wander(dx * k, dy * k, dz * k, s.ph + layer));
        if (shape === OpenShape.bore) r *= 1 + 0.3 * t / Math.max(s.half, 1e-4);
        inside = r - Math.hypot(dx - s.ax * t, dy - s.ay * t, dz - s.az * t);
      }
      const feather = shape === OpenShape.band ? Math.min(0.07, Math.max(0.035, s.r * 0.95)) : Math.min(0.04, Math.max(0.012, s.r * 0.45));
      if (layer > 1) inside -= feather * (cut - OpenDepth.skin) / Math.max(s.depth - OpenDepth.skin, 0.01) * (shape === OpenShape.bore ? 0.45 : 0.8);
      if (layer === 0) inside += 0.005;
      if (-inside < first) { first = -inside; this.at = i; }
      best = smin(best, 0.0028 * fray(x, y, z, s.ph + layer) - inside, JOIN);
    }
    if (layer > 1 && best < 0.2) {
      if (layer === 2) best += 0.011 * wave(y * 61 + x * 23) * wave(x * 37 + 0.6);
      else if (layer === 3) best += 0.021 * wave(y * 97 + Math.abs(x) * 21 + Math.sign(x) * 1.1) + 0.012 * wave(x * 31 + y * 9);
      else best += 0.009 * wave(y * 113 + x * 53);
    }
    return best;
  }

  /** How wide the opening is that the last `edge` found nearest: what its edge has to be drawn as fine as. */
  get size(): number {
    return this.at < 0 ? 0.05 : (this.focused ? this.close : this.sites)[this.at]!.r;
  }

  /** Whether a surface facing that way, at the place last asked about, is the outside of him there and not the back of his kit. */
  faces(x: number, y: number, z: number, nx: number, ny: number, nz: number): boolean {
    if (this.at < 0) return true;
    const s = (this.focused ? this.close : this.sites)[this.at]!;
    // Down a bullet's hole only what it went in through is seen: not every shirt under every vest needs a rim.
    if (!s.shape && s.r < 0.04 && (x - s.x) * s.ax + (y - s.y) * s.ay + (z - s.z) * s.az > 0.011 + s.r * 0.5) return false;
    if (!s.shape || s.shape - 1 === OpenShape.patch) return nx * s.ax + ny * s.ay + nz * s.az < 0.25;
    const dx = x - s.x, dy = y - s.y, dz = z - s.z, t = dx * s.ax + dy * s.ay + dz * s.az;
    if (s.shape - 1 === OpenShape.bore) return (nx * s.ax + ny * s.ay + nz * s.az) * Math.sign(t || 1) > -0.25;
    return nx * (dx - s.ax * t) + ny * (dy - s.ay * t) + nz * (dz - s.az * t) > 0;
  }
}

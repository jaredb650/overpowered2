/**
 * Where a body's skin is open (gore overhaul 2, stage 1): the places its skin, and under it its muscle or everything, has
 * been taken off for good, so what is under the skin shows there. One list a body, kept where the shaders read it, in spare
 * texels of the bone texture after the wear. Bullets write openings here (`Character.stripLimb`, `boreThrough`,
 * `openPatch`); fire has one number of its own beside the list (`Character.setBurnOpen`), which opens the skin in holes
 * spreading from where the fire caught. The skin, what is under it and the far wall all read the same values
 * (`OPEN_COMMON` in glsl.ts), so they agree about what has gone.
 *
 * Pure data, with no three.js, so it is tested in Node.
 */

/** Three texels each: the centre and how far it reaches; half its length along its line, and its radius; depth, char and a code. */
export const OPEN_TEXELS = 3;
/**
 * Openings a body can carry: a band on each of eight limb segments, and more for bores and burn points. 32 since
 * 2026-12-06 (was 24): a katana stab hole is two bores (gore/stabHole.ts) and a body keeps twelve of them (a flurry through
 * an arm into the torso is up to 12 holes = 24 bores), leaving room for other openings. The shaders loop only to the count a
 * body has, so a body with few pays for few.
 */
export const MAX_OPENS = 32;
/**
 * One texel ahead of the list: x how many openings, y how far fire has opened the skin (0..1), z which burnt face the
 * body has (`BurntFace`), w the height of its neck in the bind pose (where the face begins, for that choice).
 */
export const OPEN_HEAD_TEXELS = 1;

/**
 * The two burnt faces (the owner's choice, 2 Dec 2026: keep both). `skull`: fire opens the face's skin like the rest
 * of the body, on to the charred skull with its teeth bared. `mask`: the face's skin (the balaclava, the mask) does not
 * burn open; it stays on the skull, melted into the face and charred, with the bone showing only in slivers.
 */
export const BurntFace = { skull: 0, mask: 1 } as const;
export type BurntFaceId = (typeof BurntFace)[keyof typeof BurntFace];

/**
 * Which burnt face a body has, from its id (an enemy's `uid`): the same number on every co-op screen, so every screen
 * picks the same face and nothing is sent. Three in four get the skull (2026-12-02: the owner wants the skulls seen once
 * the helmet has melted off), one in four the mask.
 */
export function burntFaceFor(id: number): BurntFaceId {
  let h = Math.imul((id | 0) ^ 0x5bd1e995, 0x2c1b3c6d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 12;
  return (h & 3) === 3 ? BurntFace.mask : BurntFace.skull;
}

/**
 * How deep an opening goes, 0 to 1. The layers come off at these marks, and an opening ramps from its edge to its own
 * depth over a few centimetres, so a deep one is a funnel: skin gone widest, then muscle, then bone.
 */
export const OpenDepth = {
  /** Past this the skin (and the clothes: they are one surface) is gone, and the muscle under it shows. */
  skin: 0.3,
  /** Past this the muscle is gone too: bones, ribs and organs show. */
  muscle: 0.6,
  /** Past this bone and organs are gone as well: a hole right through. */
  bone: 0.9,
  /** What to ask for to bare the muscle, to strip to the bone, and to bore right through. */
  toMuscle: 0.5,
  toBone: 0.78,
  through: 1,
} as const;

export const OpenShape = {
  /** A bite out of the body, centred on the skin: a patch torn or burnt off. `h` points into the body, half its radius long. */
  patch: 0,
  /** A band right round a limb, between two flat ends: the limb stripped. `h` runs along the limb. */
  band: 1,
  /** A tunnel along a shot's line, a little wider where it comes out. `h` runs along the shot. */
  bore: 2,
  /** Bounded opening along a stab or a paired head wound. */
  channel: 3,
  /** A bounded fracture across the head. h points towards the missing section. */
  section: 4,
  /** An isolated patch. Two vectors from the centroid specify its actual
   * corners. The second uses the radius and the otherwise unused tag. */
  island: 5,
} as const;
export type OpenShapeId = (typeof OpenShape)[keyof typeof OpenShape];

/** One opening on its way in, in bind space. */
export interface OpenSpec {
  shape: OpenShapeId;
  cx: number; cy: number; cz: number;
  /** From the centre to one end of its line. Zero for a patch. */
  hx: number; hy: number; hz: number;
  /** A patch's and a bore's radius. For a band, how thick the limb's flesh is there: the skin at its ends is drawn in to it. */
  radius: number;
  /** `OpenDepth`. */
  depth: number;
  /** 0 raw and wet, 1 charred: what the opening bares. */
  char: number;
  /** 0 a clean edge, 1 torn. */
  ragged: number;
  /** `WoundRegion` bits: the parts of the body it may touch. */
  regions: number;
  /** Whose it is, so it can be closed again by name (`OpenBook.removeTag`): a stab hole's number. 0 for none. */
  tag?: number;
  /** Six 2D positions encoded in four exact 24-bit words for a lifted perimeter. */
  outline?: readonly number[];
}

export const newOpenSpec = (): OpenSpec => ({ shape: OpenShape.patch, cx: 0, cy: 0, cz: 0, hx: 0, hy: 0, hz: 0, radius: 0.05, depth: OpenDepth.toMuscle, char: 0, ragged: 0.7, regions: 31 });

/** The most a bore's depth is kept at: past 1 it only steepens the wall (a scripted tunnel, gore/breaks.ts). */
export const DEPTH_MOST = 2;
/** Ragged lives in the fraction of the code, and must never round the whole number up. */
const RAGGED_SCALE = 0.99;
/** How far past its own size an opening's trace reaches: the bruise outside its edge, and the skin drawn in at a band's ends. */
export const OPEN_MARGIN = 0.08;
/** How far under a patch or a bore the inside of the body is still in view through it, in metres. */
export const OPEN_UNDER = 0.22;
/** A band reaches this many flesh radii out sideways, so gear standing proud of the limb goes with the skin. */
export const BAND_SIDE = 2.4;
/** Bands on one limb closer than this (metres between their nearest ends) are one band. */
const BAND_JOIN = 0.03;

export class OpenBook {
  count = 0;
  private _clean = false;
  /** The neck's height in the bind pose: kept in the head texel's w through a clear. Set by the body once. */
  private neckY = 0;

  /**
   * @param data The bone texture's array.
   * @param base Float offset of the head texel; the list follows it.
   * @param onChange Told whenever the list changes, so the shaders are given it.
   */
  constructor(private readonly data: Float32Array, private readonly base: number, private readonly onChange: () => void) {}

  private at(i: number): number {
    return this.base + (OPEN_HEAD_TEXELS + i * OPEN_TEXELS) * 4;
  }

  /** Whether bores past bone depth discard interior muscle strands on this body only (encoded as +0.25 in head texel x). */
  get clean(): boolean {
    return this._clean;
  }

  set clean(on: boolean) {
    if (this._clean === on) return;
    this._clean = on;
    this.data[this.base] = this.count + (on ? 0.25 : 0);
    this.onChange();
  }

  shape(i: number): number {
    return Math.floor(this.data[this.at(i) + 11]!) >> 5;
  }

  radius(i: number): number {
    return this.data[this.at(i) + 7]!;
  }

  depth(i: number): number {
    return this.data[this.at(i) + 8]!;
  }

  char(i: number): number {
    return Math.max(0, this.data[this.at(i) + 10]!);
  }

  halfLength(i: number): number {
    const o = this.at(i);
    if (this.data[o + 10]! < 0) return 0;
    return Math.hypot(this.data[o + 4]!, this.data[o + 5]!, this.data[o + 6]!);
  }

  /** How far fire has opened the skin, 0 to 1. */
  get fire(): number {
    return this.data[this.base + 1]!;
  }

  set fire(v: number) {
    this.data[this.base + 1] = v;
  }

  /** Which burnt face (`BurntFace`). Back to the skull on a clear. */
  get face(): BurntFaceId {
    return this.data[this.base + 2]! > 0.5 ? BurntFace.mask : BurntFace.skull;
  }

  set face(v: BurntFaceId) {
    this.data[this.base + 2] = v;
  }

  /** Where the face begins: the neck's height in the bind pose. */
  set neck(y: number) {
    this.neckY = y;
    this.data[this.base + 3] = y;
  }

  /** Whether anything here takes skin off: an opening, or fire's. */
  get any(): boolean {
    return this.count > 0 || this.fire > 0;
  }

  /** A shallow lift is backed by the same muscle surface as the
   * surrounding cuts. It needn't promote and refit the entire interior. */
  get needsFullInside(): boolean {
    if (this.fire > 0) return true;
    for (let i = 0; i < this.count; i++) {
      if (this.shape(i) !== OpenShape.island || this.depth(i) > OpenDepth.muscle) return true;
    }
    return false;
  }

  /** Adds an opening, or grows one already there. Returns its slot. A new one always lands: full, the smallest goes. */
  add(w: OpenSpec): number {
    let i = this.joins(w);
    if (i >= 0) this.grow(i, w);
    else {
      if (this.count === MAX_OPENS) this.remove(this.smallest());
      i = this.count++;
      this.write(i, w);
    }
    this.data[this.base] = this.count + (this._clean ? 0.25 : 0);
    this.onChange();
    return i;
  }

  /** A lift has to be unique and fit in existing space. Leave the last
   * 24 entries available for paired scripted cuts. */
  canLift(w: OpenSpec): boolean {
    if (this.count >= MAX_OPENS - 24 || w.shape !== OpenShape.island || !(w.tag! < 0)) return false;
    let lifted = 0;
    for (let i = 0; i < this.count; i++) {
      const o = this.at(i), code = this.data[o + 11]! | 0;
      const shape = code >> 5;
      if (shape === OpenShape.island && ++lifted >= 3) return false;
      if (!(w.regions & code & 31)) continue;
      const dx = this.data[o]! - w.cx, dy = this.data[o + 1]! - w.cy, dz = this.data[o + 2]! - w.cz;
      const span = Math.max(this.halfLength(i), this.radius(i));
      const gap = shape === OpenShape.island ? Math.max(0.021, (span + w.radius) * 0.68) : span;
      if (dx * dx + dy * dy + dz * dz <= gap * gap) return false;
    }
    return true;
  }

  /** Copies another book's count across, for a limb leaving its body. The caller has already copied the texels. */
  adopt(from: OpenBook): void {
    this.count = from.count;
    this._clean = from._clean;
  }

  /** The count as the texels have it, for a body stood up again from a snapshot. The caller has put the texels back. */
  load(): void {
    const raw = this.data[this.base]!;
    this.count = Math.min(MAX_OPENS, Math.max(0, Math.round(raw)));
    this._clean = raw - Math.floor(raw) > 0.2;
  }

  clear(): void {
    this.count = 0;
    this._clean = false;
    this.data.fill(0, this.base, this.base + (OPEN_HEAD_TEXELS + MAX_OPENS * OPEN_TEXELS) * 4);
    this.data[this.base + 3] = this.neckY;
    this.onChange();
  }

  private write(i: number, w: OpenSpec): void {
    const d = this.data;
    const o = this.at(i);
    const half = Math.hypot(w.hx, w.hy, w.hz);
    const side = w.shape === OpenShape.band ? w.radius * BAND_SIDE : w.radius * (w.shape === OpenShape.bore ? 1.75 : 1.35);
    // A patch's and a bore's reach also takes in what lies deep under them (`OPEN_UNDER`): it is in view through them.
    d[o] = w.cx; d[o + 1] = w.cy; d[o + 2] = w.cz; d[o + 3] = Math.hypot(half + OPEN_MARGIN, side) + OPEN_MARGIN * 0.5 + (w.shape === OpenShape.band ? 0 : OPEN_UNDER);
    d[o + 4] = w.hx; d[o + 5] = w.hy; d[o + 6] = w.hz; d[o + 7] = w.radius;
    // Over 1 (to `DEPTH_MOST`) a bore's wall is steeper: it reaches "right through" nearer its edge (`op2OpenDepth` caps what it gives at 1).
    d[o + 8] = Math.min(Math.max(w.depth, 0), w.shape >= OpenShape.bore ? DEPTH_MOST : 1);
    // A negative code on a lifted island is a packed direction.
    d[o + 9] = w.tag ?? 0;
    d[o + 10] = Math.min(Math.max(w.char, 0), 1);
    if (w.shape === OpenShape.island && w.outline) {
      // A closed outline carries no line axis. Its fourth word replaces
      // raw char with a negative marker. Radius and reach remain ordinary.
      d[o + 4] = w.outline[0]!;
      d[o + 5] = w.outline[1]!;
      d[o + 6] = w.outline[2]!;
      d[o + 10] = -1 - w.outline[3]!;
    }
    d[o + 11] = (w.regions & 31) + w.shape * 32 + Math.min(Math.max(w.ragged, 0), 1) * RAGGED_SCALE;
  }

  /** The opening a new one belongs to: a band overlapping a band on the same limb, a patch whose centre lies in a patch. */
  private joins(w: OpenSpec): number {
    const d = this.data;
    for (let i = 0; i < this.count; i++) {
      const o = this.at(i);
      const code = Math.floor(d[o + 11]!);
      if (code >> 5 !== w.shape || (code & 31 & w.regions) === 0) continue;
      const dx = w.cx - d[o]!, dy = w.cy - d[o + 1]!, dz = w.cz - d[o + 2]!;
      if (w.shape === OpenShape.patch) {
        if (Math.hypot(dx, dy, dz) < Math.max(d[o + 7]!, w.radius)) return i;
      } else if (w.shape === OpenShape.band) {
        const half = this.halfLength(i);
        if (half <= 1e-5) continue;
        const ax = d[o + 4]! / half, ay = d[o + 5]! / half, az = d[o + 6]! / half;
        const along = dx * ax + dy * ay + dz * az;
        // On the same line (the same limb's bone), and its ends within reach.
        const off = Math.hypot(dx - ax * along, dy - ay * along, dz - az * along);
        if (off < w.radius && Math.abs(along) < half + Math.hypot(w.hx, w.hy, w.hz) + BAND_JOIN) return i;
      }
    }
    return -1;
  }

  /** Slot `i` takes `w` in: a band is stretched to cover both, a patch widens. The deeper depth and the higher char win. */
  private grow(i: number, w: OpenSpec): void {
    const d = this.data;
    const o = this.at(i);
    const code = Math.floor(d[o + 11]!);
    const ragged = Math.max(d[o + 11]! - code, Math.min(Math.max(w.ragged, 0), 1) * RAGGED_SCALE);
    const next: OpenSpec = {
      shape: w.shape, cx: d[o]!, cy: d[o + 1]!, cz: d[o + 2]!, hx: d[o + 4]!, hy: d[o + 5]!, hz: d[o + 6]!,
      radius: Math.max(d[o + 7]!, w.radius), depth: Math.max(d[o + 8]!, w.depth), char: Math.max(d[o + 10]!, w.char),
      ragged: ragged / RAGGED_SCALE, regions: (code & 31) | w.regions, tag: d[o + 9]!,
    };
    if (w.shape === OpenShape.band) {
      const half = Math.hypot(next.hx, next.hy, next.hz);
      const ax = next.hx / half, ay = next.hy / half, az = next.hz / half;
      const along = (w.cx - next.cx) * ax + (w.cy - next.cy) * ay + (w.cz - next.cz) * az;
      const wHalf = Math.hypot(w.hx, w.hy, w.hz);
      const lo = Math.min(-half, along - wHalf);
      const hi = Math.max(half, along + wHalf);
      const mid = (lo + hi) * 0.5;
      const len = (hi - lo) * 0.5;
      next.cx += ax * mid; next.cy += ay * mid; next.cz += az * mid;
      next.hx = ax * len; next.hy = ay * len; next.hz = az * len;
    }
    this.write(i, next);
  }

  private smallest(): number {
    let small = 0;
    let size = Infinity;
    for (let i = 0; i < this.count; i++) {
      if (this.shape(i) === OpenShape.island) return i;
      // These have matching cut surfaces on the body. Keep them as long as those exist.
      if (this.shape(i) >= OpenShape.channel) continue;
      const s = (this.halfLength(i) + this.radius(i)) * this.depth(i);
      if (s < size) { size = s; small = i; }
    }
    return small;
  }

  /** Closes every opening tagged `tag` (not 0). Answers how many went. */
  removeTag(tag: number): number {
    if (tag === 0) return 0;
    let gone = 0;
    for (let i = this.count - 1; i >= 0; i--) {
      if (this.shape(i) === OpenShape.island || this.data[this.at(i) + 9] !== tag) continue;
      this.remove(i);
      gone++;
    }
    if (gone > 0) {
      this.data[this.base] = this.count + (this._clean ? 0.25 : 0);
      this.onChange();
    }
    return gone;
  }

  /** Last into the gap: shaders loop to `count`, so the slots have to stay packed. */
  private remove(i: number): void {
    const last = this.count - 1;
    if (i !== last) this.data.copyWithin(this.at(i), this.at(last), this.at(last) + OPEN_TEXELS * 4);
    this.count = last;
  }
}

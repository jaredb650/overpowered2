import { describe, expect, it } from 'vitest';
import { BurntFace, burntFaceFor, MAX_OPENS, newOpenSpec, OPEN_HEAD_TEXELS, OPEN_TEXELS, OPEN_UNDER, OpenBook, OpenDepth, OpenShape, type OpenSpec } from './open';
import { BONE_TEXTURE_SIZE, BURN_POINTS, EXTRA_BURN, EXTRA_OPEN, EXTRA_TEXELS, OPEN_COMMON, OPEN_PINCH_VERTEX } from './glsl';

const TEXELS = OPEN_HEAD_TEXELS + MAX_OPENS * OPEN_TEXELS;

function book(): { book: OpenBook; data: Float32Array; changes: () => number } {
  // A few floats ahead of the block, as on a real bone texture, to catch a wrong base.
  const data = new Float32Array(8 + TEXELS * 4);
  let changes = 0;
  return { book: new OpenBook(data, 8, () => { changes++; }), data, changes: () => changes };
}

const band = (y: number, half: number, over: Partial<OpenSpec> = {}): OpenSpec => ({
  ...newOpenSpec(), shape: OpenShape.band, cx: 0.1, cy: y, cz: 0, hx: 0, hy: -half, hz: 0, radius: 0.05, depth: OpenDepth.toBone, regions: 8, ...over,
});
const patch = (x: number, radius: number, over: Partial<OpenSpec> = {}): OpenSpec => ({
  ...newOpenSpec(), shape: OpenShape.patch, cx: x, cy: 1.3, cz: 0.1, hx: 0, hy: 0, hz: -radius * 0.5, radius, regions: 1, ...over,
});

describe('where the skin is open', () => {
  it('keeps matched cranial openings when normal wounds fill the book', () => {
    const b = book().book;
    b.add(patch(0, 0.012, { shape: OpenShape.channel, depth: 2, tag: -1 }));
    b.add(patch(0, 0.15, { shape: OpenShape.section, depth: 2, tag: -2 }));
    for (let i = 0; i < MAX_OPENS + 5; i++) b.add(patch(i, 0.09));
    expect(b.count).toBe(MAX_OPENS);
    expect(b.removeTag(-1)).toBe(1);
    expect(b.removeTag(-2)).toBe(1);
  });

  it('writes an opening where the shaders read it: the count in the head texel, three texels a slot', () => {
    const b = book();
    const slot = b.book.add(band(0.3, 0.08, { char: 0.4, ragged: 0.5 }));
    expect(slot).toBe(0);
    expect(b.book.count).toBe(1);
    expect(b.data[8]).toBe(1);
    const o = 8 + OPEN_HEAD_TEXELS * 4;
    expect([...b.data.subarray(o, o + 3)]).toEqual([Math.fround(0.1), Math.fround(0.3), 0]);
    expect(b.data[o + 5]).toBeCloseTo(-0.08);
    expect(b.data[o + 7]).toBeCloseTo(0.05);
    expect(b.data[o + 8]).toBeCloseTo(OpenDepth.toBone);
    expect(b.data[o + 10]).toBeCloseTo(0.4);
    // The code: region bits, the shape above them, raggedness in the fraction and never rounding the whole number up.
    const code = b.data[o + 11]!;
    expect(Math.floor(code) & 31).toBe(8);
    expect(Math.floor(code) >> 5).toBe(OpenShape.band);
    expect(code - Math.floor(code)).toBeCloseTo(0.5 * 0.99);
    expect(b.changes()).toBe(1);
    expect(b.book.any).toBe(true);
  });

  it('reaches far enough that nothing in or just outside an opening is skipped', () => {
    const b = book();
    b.book.add(band(0.3, 0.08));
    b.book.add(patch(0.1, 0.1));
    const o = 8 + OPEN_HEAD_TEXELS * 4;
    // A band: its end, plus the 7 cm the skin is drawn in over, and out to the side as far as it takes skin.
    expect(b.data[o + 3]).toBeGreaterThan(Math.hypot(0.08 + 0.07, 0.05 * 2.4));
    // A patch: what lies deep under it is in view through it.
    expect(b.data[o + OPEN_TEXELS * 4 + 3]).toBeGreaterThan(0.1 + OPEN_UNDER);
  });

  it('makes one band of two that touch on the same limb, covering both', () => {
    const b = book();
    b.book.add(band(0.3, 0.05));
    b.book.add(band(0.22, 0.05, { char: 1 }));
    expect(b.book.count).toBe(1);
    // From 0.35 down to 0.17: the middle at 0.26, 0.09 either side.
    const o = 8 + OPEN_HEAD_TEXELS * 4;
    expect(b.data[o + 1]).toBeCloseTo(0.26);
    expect(b.book.halfLength(0)).toBeCloseTo(0.09);
    expect(b.book.char(0)).toBe(1);
  });

  it('keeps bands apart that are on other limbs, or far apart on one', () => {
    const b = book();
    b.book.add(band(0.3, 0.05));
    b.book.add(band(0.3, 0.05, { cx: -0.1, regions: 16 }));
    b.book.add(band(0.75, 0.05));
    expect(b.book.count).toBe(3);
  });

  it('grows a patch when it is opened again from inside it: the wider, the deeper, the more charred', () => {
    const b = book();
    b.book.add(patch(0, 0.03, { depth: OpenDepth.toMuscle }));
    b.book.add(patch(0.01, 0.07, { depth: OpenDepth.toBone, char: 1 }));
    expect(b.book.count).toBe(1);
    expect(b.book.radius(0)).toBeCloseTo(0.07);
    expect(b.book.depth(0)).toBeCloseTo(OpenDepth.toBone);
    expect(b.book.char(0)).toBe(1);
    // And never shrinks or heals.
    b.book.add(patch(0, 0.02, { depth: OpenDepth.toMuscle }));
    expect(b.book.radius(0)).toBeCloseTo(0.07);
    expect(b.book.depth(0)).toBeCloseTo(OpenDepth.toBone);
  });

  it('always lands a new opening: full, the smallest goes and the slots stay packed', () => {
    const b = book();
    for (let i = 0; i < MAX_OPENS; i++) b.book.add(patch(i, i === 4 ? 0.01 : 0.05));
    expect(b.book.count).toBe(MAX_OPENS);
    b.book.add(patch(100, 0.06));
    expect(b.book.count).toBe(MAX_OPENS);
    const xs = Array.from({ length: MAX_OPENS }, (_v, i) => b.data[8 + (OPEN_HEAD_TEXELS + i * OPEN_TEXELS) * 4]!);
    expect(xs).not.toContain(4);
    expect(xs).toContain(100);
    expect(b.data[8]).toBe(MAX_OPENS);
  });

  it("keeps fire's own number beside the list, and clears both", () => {
    const b = book();
    expect(b.book.any).toBe(false);
    b.book.fire = 0.6;
    expect(b.data[9]).toBeCloseTo(0.6);
    expect(b.book.any).toBe(true);
    b.book.add(patch(0, 0.05));
    b.book.clear();
    expect(b.book.count).toBe(0);
    expect(b.book.any).toBe(false);
    expect([...b.data.subarray(8)].every(v => v === 0)).toBe(true);
  });

  it('goes with a limb that leaves its body, and with a body stood up again from its texels', () => {
    const a = book();
    a.book.add(band(0.3, 0.05));
    a.book.add(patch(0, 0.05));
    const limb = book();
    limb.data.set(a.data);
    limb.book.adopt(a.book);
    expect(limb.book.count).toBe(2);
    const again = book();
    again.data.set(a.data);
    again.book.load();
    expect(again.book.count).toBe(2);
    expect(again.book.shape(0)).toBe(OpenShape.band);
  });

  it('keeps the per-body clean switch in the head texel fraction without altering the whole count', () => {
    const b = book();
    expect(b.book.clean).toBe(false);
    expect(b.data[8]).toBe(0);

    // Turning clean on writes +0.25 while keeping Math.round / Math.floor count whole.
    b.book.clean = true;
    expect(b.book.clean).toBe(true);
    expect(b.data[8]).toBeCloseTo(0.25);
    expect(Math.floor(b.data[8]!)).toBe(0);
    expect(Math.round(b.data[8]!)).toBe(0);

    // Add with clean on: head texel carries count + 0.25.
    b.book.add(patch(0, 0.05, { tag: 7 }));
    b.book.add(patch(0.5, 0.05, { tag: 8 }));
    expect(b.book.count).toBe(2);
    expect(b.data[8]).toBeCloseTo(2.25);
    expect(Math.floor(b.data[8]!)).toBe(2);
    expect(Math.round(b.data[8]!)).toBe(2);

    // removeTag keeps the clean switch intact and count whole.
    expect(b.book.removeTag(7)).toBe(1);
    expect(b.book.count).toBe(1);
    expect(b.book.clean).toBe(true);
    expect(b.data[8]).toBeCloseTo(1.25);
    expect(Math.floor(b.data[8]!)).toBe(1);
    expect(Math.round(b.data[8]!)).toBe(1);

    // load() restores both whole count and clean flag from the head texel.
    const loaded = book();
    loaded.data.set(b.data);
    loaded.book.load();
    expect(loaded.book.count).toBe(1);
    expect(loaded.book.clean).toBe(true);

    // Turning clean off clears the fraction while keeping count whole.
    loaded.book.clean = false;
    expect(loaded.book.clean).toBe(false);
    expect(loaded.data[8]).toBe(1);
    const loadedOff = book();
    loadedOff.data.set(loaded.data);
    loadedOff.book.load();
    expect(loadedOff.book.count).toBe(1);
    expect(loadedOff.book.clean).toBe(false);

    // clear() resets both count and clean switch.
    b.book.clear();
    expect(b.book.count).toBe(0);
    expect(b.book.clean).toBe(false);
    expect(b.data[8]).toBe(0);
  });
});

describe('the texels and the shaders', () => {
  it('fit after the bones of the biggest rig, with the rest of the surface', () => {
    // The openings, then fire's burn points (stage 3a: a head texel and BURN_POINTS).
    expect(EXTRA_BURN - EXTRA_OPEN).toBe(TEXELS);
    expect(EXTRA_TEXELS - EXTRA_BURN).toBe(1 + BURN_POINTS);
    // 46 bones (the Misprint) is the most a body has.
    expect(46 * 4 + EXTRA_TEXELS).toBeLessThan(BONE_TEXTURE_SIZE * BONE_TEXTURE_SIZE);
  });

  it('agree with the depths the callers ask for', () => {
    expect(OpenDepth.skin).toBeLessThan(OpenDepth.toMuscle);
    expect(OpenDepth.toMuscle).toBeLessThan(OpenDepth.muscle);
    expect(OpenDepth.muscle).toBeLessThan(OpenDepth.toBone);
    expect(OpenDepth.toBone).toBeLessThan(OpenDepth.bone);
    expect(OpenDepth.bone).toBeLessThan(OpenDepth.through);
    expect(OPEN_COMMON).toContain(`#define OP2_OPEN_SKIN ${OpenDepth.skin.toFixed(2)}`);
    expect(OPEN_COMMON).toContain(`#define OP2_OPEN_MUSCLE ${OpenDepth.muscle.toFixed(2)}`);
    expect(OPEN_COMMON).toContain(`#define OP2_OPEN_BONE ${OpenDepth.bone.toFixed(2)}`);
    expect(OPEN_COMMON).toContain(`#define OP2_MAX_OPENS ${MAX_OPENS}`);
    expect(OPEN_PINCH_VERTEX).toContain('op2SkinPinch');
  });
});

describe('the two burnt faces', () => {
  it('are picked from the id alone, about three skulls to one mask', () => {
    let masks = 0;
    for (let id = 1; id <= 2000; id++) {
      const f = burntFaceFor(id);
      expect(burntFaceFor(id)).toBe(f);
      if (f === BurntFace.mask) masks++;
    }
    expect(masks).toBeGreaterThan(400);
    expect(masks).toBeLessThan(600);
    // Neighbouring ids (a wave spawned together) do not all get the same one.
    const run = [1, 2, 3, 4, 5, 6, 7, 8].map(burntFaceFor);
    expect(new Set(run).size).toBe(2);
  });

  it('ride in the head texel beside the neck height, and a clear goes back to the skull but keeps the neck', () => {
    const { book: b, data } = book();
    b.neck = 1.52;
    expect(b.face).toBe(BurntFace.skull);
    b.face = BurntFace.mask;
    expect(b.face).toBe(BurntFace.mask);
    expect(data[8 + 2]).toBe(BurntFace.mask);
    expect(data[8 + 3]).toBeCloseTo(1.52);
    b.clear();
    expect(b.face).toBe(BurntFace.skull);
    expect(data[8 + 3]).toBeCloseTo(1.52);
  });

  it('reach the shaders: fire does not open the face above the neck when it keeps its mask', () => {
    expect(OPEN_COMMON).toContain('head.z > 0.5');
    expect(OPEN_COMMON).toContain('op2Tear');
  });
});

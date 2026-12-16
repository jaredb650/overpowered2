import { Bone, Texture, Vector3 as V } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, WoundHit } from '../../core/contracts';
import { Gore5 } from '../../core/gore5';
import { Gore6 } from '../../core/gore6';
import type { FxCore } from '../../fx/core';
import { ContactFlecks } from '../../fx/recipes/contactFlecks';
import { Family, type DamageFamily } from '../../gore/damageFamily';
import { createCharacterMaterial } from '../material';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_DRAW, EXTRA_IDENTITY, EXTRA_ROAD, EXTRA_WOUNDS } from './glsl';
import { createInteriorMaterial } from './interior';
import { WoundKind, WoundRegion, newWoundSpec } from './wounds';

function fixture() {
  const texels = new Float32Array(EXTRA_DRAW * 4 + 1);
  const bindPositions = Array.from({ length: 17 }, () => new V(0.4, 1.1, 0));
  const upload = vi.fn();
  const book = new SurfaceWoundBook(texels, EXTRA_WOUNDS * 4, upload, { bindPositions });
  const stamp = (i: number) => texels.slice((EXTRA_IDENTITY + i) * 4, (EXTRA_IDENTITY + i + 1) * 4);
  const tag = (i: number) => stamp(i)[2]!;
  return { book, texels, stamp, tag, upload };
}
const mark = { ...newWoundSpec(), kind: WoundKind.burn, nz: -1, radius: 0.034, regions: WoundRegion.armR };

describe('drawn material history', () => {
  it('links energy to the nearest previous facet on the same sheet, using the bind tangent', () => {
    const { book, tag, stamp } = fixture();
    for (const patch of [{ regions: WoundRegion.armL }, { nz: 1 }, { cz: 0.04 }, { cx: 0.24 }, { cx: 0.080 }, { cy: 0.044 }]) {
      book.add({ ...mark, ...patch }, true, B.foreArmR, Family.energy, 1);
    }
    for (let i = 0; i < 5; i++) expect(tag(i)).toBe(Family.energy);
    book.add(mark, true, B.foreArmR, Family.energy, 3);
    expect([...stamp(6).slice(0, 2)]).toEqual([0, -1]);
    // Two repeats, nearest at 11 * 4 mm.
    expect(tag(6)).toBe(Family.energy + 2 / 8 + (11 << 3) / 2048);
    const saved = book.save();
    book.clear();
    book.load(saved, 303);
    expect(stamp(6)).toEqual(saved.identity!.slice(24));
  });

  it('remembers a local burn, glass and opened cloth in a new contact without promoting it', () => {
    const { book, tag } = fixture();
    book.add(mark, true, B.foreArmR, Family.heat, 1);
    book.add({ ...mark, cx: 0.018, kind: WoundKind.hole }, true, B.foreArmR, Family.rapid, 2);
    book.add(mark, true, B.foreArmR, Family.energy, 3);
    expect(tag(2)).toBe(Family.energy + 5 / 2048);
    const cells = book.cells.map(c => [c.hits, c.loss]);
    book.add({ ...mark, kind: WoundKind.graze }, true, B.foreArmR, Family.vehicle, 5);
    expect(tag(3)).toBe(Family.vehicle + 7 / 2048);
    expect(book.cells.map(c => [c.hits, c.loss])).toEqual(cells);
    book.add({ ...mark, nz: 1 }, true, B.foreArmR, Family.blast, 6);
    expect(tag(4)).toBe(Family.blast);
  });

  it('treats all fragments in one blast as one event', () => {
    const { book, tag } = fixture();
    for (const at of [0.03, 0.03, 0.03, 0.13, 0.13]) book.add(mark, true, B.foreArmR, Family.blast, at);
    expect([0,1,2,3,4].map(tag)).toEqual([6, 6, 6, 6.125, 6.125]);
  });

  it('keeps the original grain when reheated and carries the chipped seam into a separated piece', () => {
    const f = fixture(), limb = fixture();
    f.book.add(mark, false, B.foreArmR, Family.heat, 1, new V(0, 1, 0));
    const grain = f.stamp(0).slice(0, 2);
    f.book.add({ ...mark, cx: 0.003 }, false, B.foreArmR, Family.heat, 2, new V(1, 0, 0));
    expect(f.book.count).toBe(1);
    expect(f.stamp(0).slice(0, 2)).toEqual(grain);
    expect(f.tag(0)).toBe(Family.heat + 1 / 8);
    f.book.add(mark, true, B.foreArmR, Family.energy, 3);
    f.book.add({ ...mark, cx: 0.044 }, true, B.foreArmR, Family.energy, 4);
    f.book.add({ ...mark, kind: WoundKind.hole }, true, B.foreArmR, Family.rapid, 60);
    expect(f.tag(2)).toBe(Family.energy + 1 / 8 + ((11 << 3) | 5) / 2048);
    const chain = new Uint8Array(17);
    chain[B.foreArmR] = 1;
    const saved = f.book.save();
    limb.book.adopt(f.book, chain, 301);
    f.book.clear();
    expect(limb.book.save().identity).toEqual(saved.identity);
    expect(limb.stamp(2)[3]).toBe(4);
    limb.book.clear();
    expect(limb.stamp(2).some(Boolean)).toBe(false);
  });

  it('chips a cooled facet without refreshing its clock or disturbing the back of the sheet', () => {
    const { book, stamp, tag } = fixture();
    book.add(mark, true, B.foreArmR, Family.energy, 2);
    book.add({ ...mark, cx: -0.04 }, true, B.foreArmR, Family.energy, 3);
    book.add({ ...mark, nz: 1 }, true, B.foreArmR, Family.energy, 3);
    const before = stamp(1);
    book.add({ ...mark, kind: WoundKind.hole }, true, B.foreArmR, Family.rapid, 300);
    expect(tag(0)).toBe(Family.energy + 4 / 2048);
    before[2] += 4 / 2048;
    expect(stamp(1)).toEqual(before);
    expect(tag(2)).toBe(Family.energy);
  });

  it('keeps a road impression in the struck chain through movement, transfer, cooling and reuse', () => {
    const f = fixture(), a = fixture(), b = fixture(), hand = B.handR;
    const start = EXTRA_ROAD * 4, end = start + 8;
    f.texels[start - 1] = 17;
    f.texels[end] = 29;
    const joint = new Bone();
    joint.position.set(1, 2, 3);
    joint.rotation.y = Math.PI * 0.5;
    joint.updateMatrixWorld(true);
    f.book.add({ ...mark, kind: WoundKind.graze }, true, B.chest, Family.vehicle, 5);
    const road = f.book.road!;
    expect(road.until).toBe(8.5);
    expect(f.book.save().road).toBeUndefined();
    road.scrape(hand, joint, new V(1, 2, 3.02), new V(0,1,0), new V(1,0,0), 0.6, 6);
    expect(f.upload).toHaveBeenLastCalledWith(1);
    expect(f.texels[start - 1]).toBe(17);
    expect(f.texels[end]).toBe(29);
    expect(road.bone).toBe(hand);
    expect(road.data[0]).toBeCloseTo(0.38);
    expect(road.data[1]).toBeCloseTo(1.1);
    const snap = f.book.save(), before = road.data.slice();
    expect(snap.road?.byteLength).toBe(32);
    road.scrape(B.footR, joint, new V(1, 2, 3), new V(0,1,0), new V(1,0,0), 0.13, 7);
    road.scrape(hand, joint, new V(1, 2, 3), new V(0,1,0), new V(1,0,0), 0.72, 9);
    expect(road.data).toEqual(before);
    const chain = new Uint8Array(17);
    chain[hand] = 1;
    a.book.adopt(f.book, chain);
    b.book.adopt(f.book, new Uint8Array(17));
    f.book.clear();
    expect(road.data.some(Boolean)).toBe(false);
    expect(a.book.road?.data).toEqual(before);
    expect(a.book.road?.until).toBe(-Infinity);
    expect(b.book.road).toBeUndefined();
    f.book.load(snap, 306);
    expect(f.book.road?.data).toEqual(before);
    expect(f.book.road?.until).toBe(-Infinity);
    f.book.clear();
    expect(f.book.road).toBeUndefined();
    expect(f.texels.subarray(start,end).some(Boolean)).toBe(false);
  });

  it('respects distant, unwounded, low detail and earlier heat controls', () => {
    const compare = Gore6.identity, thermal = Gore5.heat;
    const detail = new Texture();
    const define = (qualityLevel = 2, far = false, wounds = true) => {
      const ctx = { render: { qualityLevel } } as unknown as Ctx;
      const outer = createCharacterMaterial(ctx, { detail, atlasA: null, atlasB: null, extraBase: 0, wounds, far, woundDiscard: true });
      const inside = createInteriorMaterial(ctx, detail, 0);
      return [outer.defines, inside.defines];
    };
    try {
      for (const m of define()) expect(m).toMatchObject({ OP2_RESPONSE: 1, OP2_RESPONSE_HEAT: 1 });
      expect(define(2,true)[0]?.OP2_RESPONSE).toBeUndefined();
      expect(define(2,false,false)[0]?.OP2_RESPONSE).toBeUndefined();
      for (const m of define(0)) expect(m?.OP2_RESPONSE).toBeUndefined();
      Gore5.heat = false;
      for (const m of define()) {
        expect(m?.OP2_RESPONSE).toBe(1);
        expect(m?.OP2_RESPONSE_HEAT).toBeUndefined();
      }
      Gore6.identity = false;
      for (const m of define()) expect(m?.OP2_RESPONSE).toBeUndefined();
      const { book, tag } = fixture();
      book.add(mark, true, B.handR, Family.energy, 1);
      book.add({ ...mark, cx: 0.044 }, true, B.handR, Family.energy, 2);
      expect(tag(1)).toBe(8.125);
      book.add(mark, true, B.handR, Family.vehicle, 3);
      expect(book.road).toBeUndefined();
    } finally {
      Gore6.identity = compare;
      Gore5.heat = thermal;
    }
  });
});

describe('contact releases', () => {
  function draw(family: DamageFamily, starved = false) {
    const render = { qualityLevel: 2, dynamicResolution: { starved } };
    const chips = vi.fn(), smoke = vi.fn();
    const layer = (add: typeof chips) => ({ begin: () => ({ add }) });
    const fx = { ctx: { player: { eye: new V(0,2,2) }, render }, now: 7, smoke: layer(smoke), chips: layer(chips) };
    const hit: WoundHit = { family, kind: WoundKind.burn, bone: B.chest, point: new V(0,1,0), dir: new V(0,0,-1),
      radius: 0.05, depth: 0.03, ragged: 0.7 };
    new ContactFlecks().cast(fx as unknown as FxCore, hit);
    return { chips: chips.mock.calls, smoke: smoke.mock.calls };
  }

  it('uses the contact seed for every phase and replaces most debris with a short rising trail', () => {
    const rng = vi.spyOn(Math, 'random');
    try {
      const a = draw(Family.energy);
      expect(a).toEqual(draw(Family.energy));
      expect(a.smoke).toHaveLength(2);
      expect(a.chips).toHaveLength(2);
      for (const vapour of a.smoke) {
        expect(vapour[4]).toBeGreaterThan(0);
        expect(vapour[7]).toBeGreaterThanOrEqual(0);
      }
      for (const f of [Family.heat, Family.energy, Family.blast, Family.vehicle]) {
        const limited = draw(f, true);
        expect(limited.chips).toHaveLength(2);
        expect(limited.smoke).toHaveLength(0);
      }
      expect(rng).not.toHaveBeenCalled();
    } finally { rng.mockRestore(); }
  });
});

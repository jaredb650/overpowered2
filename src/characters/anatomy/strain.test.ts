import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 as V } from 'three';
import { describe, expect, it } from 'vitest';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { archetypeById, rigFor } from '../archetypes';
import { parseModel } from '../model';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { measureBody } from './build';
import { splitScores, type SectionCuts } from './cutField';
import { BONE_TEXTURE_SIZE, EXTRA_WOUNDS } from './glsl';
import { sampleEdges, unloadEdges } from './strain';
import { BODY_Y, VolumeShape } from './volumeShape';
import { WoundKind, WoundRegion, newWoundSpec } from './wounds';

const s = new VolumeShape(0, 0, 0.6, 1, Array.from({ length: BODY_Y }, (_, i) =>
  ({ rx: 0.2, rz: 0.15, x: 0, z: 0, bone: i === 0 ? B.spine : B.chest })));
function fixture(lost = 196, j = 0) {
  const u = new Float32Array(s.anchoring.length * 4);
  const cut: SectionCuts = { region: 0, edge: new Uint8Array(s.links.length / 2), pressure: new Uint8Array(s.cellEdges.length / 12) };
  cut.edge[j] = lost;
  const a = s.links[j * 2], b = s.links[j * 2 + 1];
  u[a + 3] = u[b + 3] = 1;
  const start = u.slice();
  return { j, cut, u, a, b, start, move: () => unloadEdges(s, cut, u, start) };
}

describe('failure under new elastic work', () => {
  it('resists a small opening, compression, holding, relaxing, common translation and a missing end', () => {
    for (const [end, begin, both, skip] of [[0.002, 0], [-0.012, 0], [0.011, 0.011], [0.01, 0.012], [0.012, 0, 1], [0.012, 0, 0, 1]]) {
      const p = fixture();
      p.u[p.a] = end;
      p.start[p.a] = begin;
      if (both) p.u[p.b] = end;
      if (skip) p.u[p.b + 3] = 0;
      expect(p.move()).toBe(false);
      expect(p.cut.edge[0]).toBe(196);
      expect(p.cut.rest).toBeUndefined();
    }
  });

  it('never invents a line on healthy or singly nicked edges, even under high strain', () => {
    for (const lost of [0, 1, 35, 255]) {
      const p = fixture(lost);
      p.u[p.a] = 0.018;
      p.u[p.b] = -0.018;
      p.move();
      expect(p.cut.edge[0]).toBe(lost);
      expect(p.cut.plane).toBeUndefined();
      expect(p.cut.rest).toBeUndefined();
    }
  });

  it('distinguishes slip from extension and softens the shared cell without cutting an arbitrary plane', () => {
    const slide = fixture(), pull = fixture();
    slide.u[slide.a + 1] = pull.u[pull.a] = 0.01;
    for (const p of [slide, pull]) {
      expect(p.move()).toBe(false);
      expect(p.cut.edge[0]).toBeGreaterThan(196);
      expect(p.cut.pressure[0]).toBeGreaterThan(0);
      expect(p.cut.plane).toBeUndefined();
    }
    expect(slide.cut.edge[0]).toBeLessThan(pull.cut.edge[0]);
  });

  it('survives a rotation between rows, including a large motion common to both sides', () => {
    const j = s.crossing.indexOf(1), q = new Quaternion().setFromAxisAngle(new V(0, 0, 1), -Math.PI / 2);
    const p = fixture(215, j), upper = [new Quaternion(), q], lower = [new Quaternion(), q.clone().invert()];
    p.u[p.a + 1] = 0.015;
    p.u[p.b] = -0.015;
    unloadEdges(s, p.cut, p.u, p.start, upper, lower);
    expect(p.cut.edge[j]).toBe(215);
    const prior = sampleEdges(p.u);
    p.u[p.b] = 0.005;
    unloadEdges(s, p.cut, p.u, prior, upper, lower);
    expect(p.cut.edge[j]).toBe(255);
    const rest = p.cut.rest!;
    const ia = 3 * (p.a >> 2), ib = 3 * (p.b >> 2);
    expect(rest[ia + 1]).toBeGreaterThan(0);
    expect(rest[ia + 1]).toBe(rest[ib]);
    expect(rest[ia]).toBe(0);
    expect(rest[ib + 1]).toBe(0);
    expect(p.u[p.a + 1] + rest[ia + 1] / 65536).toBeCloseTo(0.015, 8);
    expect(p.u[p.b] + rest[ib] / 65536).toBeCloseTo(0.005, 8);
  });

  it('only removes the cross-cell pressure and basis when the last crossing gives way', () => {
    const p = fixture(235);
    p.cut.scored = new Uint32Array(p.cut.pressure.length);
    // x-negative against x-positive. Three of the four crossings are gone.
    p.cut.scored[0] = 0x8010aa;
    for (const k of [2, 5, 9]) p.cut.edge[s.cellEdges[k]] = 255;
    expect(splitScores(s, p.cut)).toBe(false);
    expect(p.cut.plane).toBeUndefined();
    expect(p.cut.pressure[0]).toBeLessThan(255);
    p.u[p.a] = 0.015;
    expect(p.move()).toBe(true);
    expect(p.cut.plane?.[0]).toBe(0x8010aa);
    expect(p.cut.pressure[0]).toBe(255);
    expect(p.cut.scored).toBeUndefined();
    const retained = p.cut.rest?.slice();
    expect(p.move()).toBe(false);
    expect(p.cut.rest).toEqual(retained);
    expect(p.cut.junction).toBeUndefined();
  });
});

const file = readFileSync('public/assets/characters/trooper.bin');
const model = parseModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const anatomy = measureBody(model, rigFor(archetypeById('trooper')), model.meta.skeleton.map(s => new V(...s.pos)));
const stroke = { ...newWoundSpec(), kind: WoundKind.gash, cy: 1.305, cz: 0.128, nz: -1,
  hx: 0.161 * Math.cos(0.78), hy: 0.161 * Math.sin(0.78), depth: 0.13, radius: 0.018, regions: WoundRegion.trunk, ragged: 0.13 };

function actor() {
  const data = new Float32Array(BONE_TEXTURE_SIZE ** 2 * 4);
  return new SurfaceWoundBook(data, 4 * EXTRA_WOUNDS, () => {}, anatomy, new Uint8Array(17));
}

describe('real fitted section', () => {
  it('opens in stages without a second contact or another wound', () => {
    const a = actor();
    a.add(stroke, false, B.chest, Family.edge, 0);
    const section = a.materialCuts!.sections[0]!;
    const progression = [];
    for (let i = 0; i <= 4; i++) {
      a.stepTissue(i / 120);
      progression.push([section.edge.filter(n => n === 255).length, section.plane?.filter(Boolean).length ?? 0]);
    }
    expect(progression).toEqual([[5, 0], [7, 1], [9, 2], [9, 2], [10, 4]]);
    expect(a.count).toBe(1);
    expect(section.scored).toBeUndefined();
    expect(section.pressure.filter(v => v === 255)).toHaveLength(4);
  });

  it('matches 30, 60 and 120 Hz, then reuses the same pending stroke from an independent save', () => {
    const run = (rate: number) => {
      const a = actor();
      a.add(stroke, false, B.chest, Family.edge, 0);
      for (let i = 1; i <= rate / 5; i++) a.stepTissue(i / rate);
      return a.save().cuts;
    };
    const at120 = run(120);
    expect(run(60)).toEqual(at120);
    expect(run(30)).toEqual(at120);
    const a = actor(), b = actor();
    a.add(stroke, false, B.chest, Family.edge, 0);
    a.stepTissue(1 / 120);
    const saved = a.save(1 / 120);
    b.load(saved, 1 / 120);
    expect(b.materialCuts!.sections[0]!.scored).not.toBe(saved.cuts![0].scored);
    b.stepTissue(0.2);
    expect(saved.cuts![0].scored!.filter(Boolean)).toHaveLength(3);
    expect(a.materialCuts!.sections[0]!.scored!.filter(Boolean)).toHaveLength(3);
    expect(b.save().cuts).toEqual(at120);
  });

  it('can run the former fixed connectivity as a control', () => {
    const flag = Gore6.strain;
    try {
      Gore6.strain = false;
      const a = actor();
      a.add(stroke, false, B.chest, Family.edge, 0);
      const cut = a.save().cuts![0];
      expect(cut.scored).toBeUndefined();
      a.stepTissue(0.2);
      const settled = a.save().cuts![0];
      expect(settled.edge).toEqual(cut.edge);
      expect(settled.pressure).toEqual(cut.pressure);
      expect(settled.plane).toBeUndefined();
    } finally { Gore6.strain = flag; }
  });
});

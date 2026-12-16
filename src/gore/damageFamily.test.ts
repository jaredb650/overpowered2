import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Matrix4, MeshBasicMaterial, Vector3 as V } from 'three';
import { Family, damageFamily, type DamageFamily } from './damageFamily';
import { WoundPlanner, WoundTuning } from './wounds';
import { TestDummy } from './testDummy';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import { archetypeById, rigFor } from '../characters/archetypes';
import { Character, SeveredPart, type ArchetypeData } from '../characters/Character';
import { parseModel } from '../characters/model';
import { MAX_WOUNDS, WoundKind, WoundRegion, newWoundSpec } from '../characters/anatomy/wounds';
import { EXTRA_ALL, EXTRA_IDENTITY, EXTRA_WOUNDS } from '../characters/anatomy/glsl';
import { SurfaceWoundBook } from '../characters/surfaceWounds';
import type { Ctx, DamageInfo, DamageType, WoundHit } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import type { FxCore } from '../fx/core';
import { ContactFlecks, MAX_FLECKS } from '../fx/recipes/contactFlecks';

const enabled = Gore4.identity, level = WoundTuning.level;
afterEach(() => {
  Gore4.identity = enabled;
  WoundTuning.level = level;
  vi.restoreAllMocks();
});

const cases: [DamageType, string, DamageFamily, number][] = [
  ['bullet', 'smg', Family.rapid, WoundKind.hole],
  ['bullet', 'awl', Family.heavy, WoundKind.crater],
  ['pellet', 'mattock', Family.spread, WoundKind.crater],
  ['melee', 'kick', Family.blunt, WoundKind.graze],
  ['slash', 'shiv', Family.edge, WoundKind.gash],
  ['explosive', 'rocket', Family.blast, WoundKind.crater],
  ['fire', 'kiln', Family.heat, WoundKind.burn],
  ['shock', 'frame_laser_orbit', Family.energy, WoundKind.burn],
  ['melee', 'jackal_roadkill', Family.vehicle, WoundKind.graze],
];

function rig(machine = false) {
  const actor = new TestDummy(humanoidRig('dummy'));
  actor.root.updateMatrixWorld(true);
  const p = new V(0, 0.1, 0).applyMatrix4(actor.bones[B.chest]!.matrixWorld);
  const marks: WoundHit[] = [], casts: WoundHit[] = [];
  const copy = (hit: WoundHit) => ({ ...hit, point: hit.point.clone(), dir: hit.dir.clone(), travel: hit.travel?.clone(), along: hit.along?.clone() });
  actor.wound = hit => { marks.push(copy(hit)); };
  const ctx = {
    player: { eye: new V(0, 1.6, 2) },
    audio: { play() {} },
    fx: { bloodHit() {}, castFlecks(hit: WoundHit) { casts.push(copy(hit)); } },
  } as unknown as Ctx;
  const planner = new WoundPlanner(ctx, () => machine, () => {});
  const land = (type: DamageType, source: string, extra: Partial<DamageInfo> = {}) => {
    const area = type === 'explosive' || type === 'shock' || type === 'crush' || source.endsWith('_roadkill');
    const d: DamageInfo = { amount: 18, force: 21, type, source, dir: new V(0,0,-1), point: p.clone(), ...extra };
    if (!area) {
      d.bone = B.chest;
      d.point.z += 0.15;
    }
    const before = { ...d, point: d.point.clone(), dir: d.dir.clone() };
    planner.onBody(actor, d, 0.27);
    expect(d).toEqual(before);
  };
  return { marks, casts, planner, actor, land, p };
}

function particles() {
  const out: { layer: string; args: unknown[]; particle: number[] }[] = [];
  const layer = (name: string) => ({ begin: (...args: unknown[]) => ({
    add: (...particle: number[]) => { out.push({ layer: name, args, particle }); },
  }) });
  const fx = { now: 3, ctx: { player: { eye: new V(0,1,3) } }, chips: layer('chip'), streaks: layer('streak') };
  const flecks = new ContactFlecks();
  return { fx, out, draw: (hit: WoundHit) => flecks.cast(fx as unknown as FxCore, hit) };
}

describe('damage delivery all the way through a surface response', () => {
  it.each(cases)('%s %s places a family on each mark but releases material only once', (type, source, family, kind) => {
    const { marks, casts, land, planner, actor } = rig();
    land(type, source);
    expect(marks[0]).toMatchObject({ family, kind });
    expect(marks.every(h => h.family === family)).toBe(true);
    expect(casts).toHaveLength(1);
    expect(casts[0]).toEqual(marks[0]);
    if (family === Family.vehicle || family === Family.energy) {
      expect(marks[0]!.point.z).toBeGreaterThan(0.06);
      expect(planner.openedHeavy || planner.broke || planner.exitPlaced).toBe(false);
      expect(actor.stress.every(x => !x)).toBe(true);
    }
    const a = particles(), b = particles();
    const rng = vi.spyOn(Math, 'random');
    a.draw(casts[0]!);
    b.draw(casts[0]!);
    expect(rng).not.toHaveBeenCalled();
    expect(a.out).toEqual(b.out);
    expect(a.out.length).toBeGreaterThan(0);
    for (const q of a.out) {
      const o = q.layer === 'chip' ? 2 : 1;
      expect(q.args[o]).toBeGreaterThan(a.fx.now);
      expect(q.args[o + 1]).toBeLessThan(0.75);
      expect(q.particle.every(Number.isFinite)).toBe(true);
    }
  });

  it('separates a slug from pellets, energy from heat and a collision from a generic crush', () => {
    const classify = (type: DamageType, source: string) => damageFamily({ type, source });
    expect(classify('bullet', 'mattock')).toBe(Family.heavy);
    expect(classify('bullet', 'ally_shotgun')).toBe(Family.spread);
    expect(classify('fire', 'lance')).toBe(Family.energy);
    expect(classify('fire', 'burn')).toBe(Family.none);
    expect(classify('melee', 'sword')).toBe(Family.blunt);
    expect(classify('crush', 'frame_foot')).toBe(Family.vehicle);
    expect(classify('crush', 'bodyBowl')).toBe(Family.blunt);
    expect(classify('explosive', 'jackal_atgm')).toBe(Family.blast);
    expect(damageFamily({ type: 'pellet', source: 'mattock', load: 'flash' })).toBe(Family.none);
  });

  it('misses, true damage, stopped contacts, machines and disabled presentation do not cast or make extra marks', () => {
    const a = rig();
    a.land('shock', 'frame_plasma', { point: new V(3,5,2) });
    a.land('melee', 'jackal_roadkill', { dir: new V() });
    a.land('true', 'bleed');
    a.land('bullet', 'smg', { surface: { point: new V(), normal: new V(0,0,1), part: 1, mask: 1 } });
    expect(a.casts).toEqual([]);
    expect(a.marks).toEqual([]);
    for (const mode of ['off', 'machine', 'low']) {
      Gore4.identity = mode !== 'off';
      WoundTuning.level = mode === 'low' ? 0 : 1;
      const b = rig(mode === 'machine');
      b.land('shock', 'frame_plasma');
      b.land('crush', 'frame_foot');
      b.land('bullet', 'smg');
      expect(b.casts).toEqual([]);
      expect(b.marks).toHaveLength(1);
      expect(b.marks[0]!.family).toBeUndefined();
    }
  });

  it('keeps nearby capacity for the first close contact and resets the frame limit without timers', () => {
    const a = rig();
    a.land('explosive','rocket');
    const h = a.casts[0]!, { draw, fx, out } = particles();
    fx.ctx.player.eye.z = 31;
    draw(h);
    expect(out).toHaveLength(0);
    fx.ctx.player.eye.z = 15;
    for (let i = 0; i < 80; i++) draw(h);
    expect(out.length).toBeLessThan(MAX_FLECKS / 2);
    fx.ctx.player.eye.z = 3;
    for (let i = 0; i < 80; i++) draw(h);
    expect(out).toHaveLength(MAX_FLECKS);
    fx.now += 0.05;
    draw(h);
    expect(out.length).toBeGreaterThan(MAX_FLECKS);
  });
});

function surface() {
  const texels = new Float32Array(EXTRA_ALL * 4);
  const book = new SurfaceWoundBook(texels, EXTRA_WOUNDS * 4, () => {});
  const stamp = (i: number) => Array.from(texels.slice((EXTRA_IDENTITY + i) * 4, (EXTRA_IDENTITY + i + 1) * 4));
  return { texels, book, stamp };
}

const mark = { ...newWoundSpec(), regions: WoundRegion.armR, nz: -1, kind: WoundKind.graze };
describe('material stored on the character', () => {
  it('keeps the impact tangent and lifetime, and accumulates only local same-facing imprints', () => {
    const { book, stamp } = surface();
    const sweep = new V(1,0,0);
    book.add(mark, true, 7, Family.vehicle, 2, sweep);
    expect(stamp(0)).toEqual([1, 0, Family.vehicle, 2]);
    for (const [index, patch] of [{ nz: 1 }, { regions: WoundRegion.armL }, { cx: 0.12 }, { cz: 0.018 }].entries()) {
      book.add({ ...mark, ...patch }, true, 7, Family.vehicle, 3, sweep);
      expect(stamp(index + 1)[2]).toBe(Family.vehicle);
    }
    book.add(mark, true, 7, Family.heat, 4);
    expect(stamp(5)[2]).toBe(Family.heat);
    for (let i = 1; i <= 6; i++) {
      book.add(mark, true, 7, Family.vehicle, 4 + i, sweep);
      expect(stamp(i + 5)[2]).toBe(Family.vehicle + Math.min(3, i) / 8);
    }
    expect(book.open).toBe(0);
    expect(book.cells).toHaveLength(0);
  });

  it('keeps packed ages after ordered retirement, merge, fallback last-slot swap and reuse', () => {
    const s = surface();
    for (let i = 0; i < MAX_WOUNDS + 3; i++) s.book.add({ ...mark, cx: i * 0.2 }, true, 7, Family.blunt, i);
    for (let i = 0; i < MAX_WOUNDS; i++) expect(s.stamp(i)[3]).toBe(i + 3);
    s.book.add({ ...mark, cx: -1 }, false, 7, Family.vehicle, 90);
    expect(s.stamp(0)[3]).toBe(MAX_WOUNDS + 2);
    expect(s.stamp(MAX_WOUNDS - 1)[3]).toBe(90);
    s.book.add({ ...mark, cx: -1 }, false, 7, Family.vehicle, 91);
    expect(s.stamp(MAX_WOUNDS - 1).slice(2)).toEqual([Family.vehicle + 0.125, 91]);
    s.book.add({ ...mark, cx: -1 });
    expect(s.stamp(MAX_WOUNDS - 1).slice(2)).toEqual([Family.vehicle + 0.125, 91]);
    s.book.clear();
    expect(s.texels.subarray(EXTRA_IDENTITY * 4).some(x => x !== 0)).toBe(false);
    s.book.add(mark);
    expect(s.stamp(0)).toEqual([0,0,0,0]);
  });

  it('retains the same local streak through pose change, detached copy and five-minute snapshot restore on a game model', () => {
    const raw = readFileSync('public/assets/characters/trooper.bin');
    const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const def = archetypeById('trooper'), skel = model.meta.skeleton;
    const bindPositions = skel.map(x => new V(...x.pos));
    const bindInverses = bindPositions.map(p => new Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    const children: number[][] = skel.map(() => []);
    skel.forEach((x,i) => { if (x.parent >= 0) children[x.parent]!.push(i); });
    const mat = new MeshBasicMaterial();
    const a: ArchetypeData = {
      id: 'trooper', def, rig: rigFor(def), model, children, bindPositions, bindInverses,
      material: mat, woundMaterial: mat, woundDiscardMaterial: mat, farMaterial: mat, interior: null,
      interiorMaterial: null, backingMaterial: null, time: { elapsed: 12.5 }, boneCount: skel.length,
      acquireLimb: () => new SeveredPart(a),
    };
    const c = new Character(a), bone = B.foreArmR;
    const at = a.boneCount * 16 + EXTRA_IDENTITY * 4;
    const read = (target: Character | SeveredPart) => Array.from(target.mesh.skeleton.boneMatrices!.slice(at,at+4));
    c.root.rotation.y = 0.61;
    c.root.updateMatrixWorld(true);
    c.wound({ family: Family.vehicle, bone, kind: WoundKind.graze, point: new V(), dir: new V(0,0,-1),
      travel: new V(1,0,0).transformDirection(c.bones[bone]!.matrixWorld), radius: 0.066, depth: 0.01, ragged: 0.4,
      surface: { mask: WoundRegion.armR, normal: new V(0,0,1), point: bindPositions[bone]!, part: -1 } });
    const stored = read(c);
    expect(stored[0]).toBeCloseTo(1,5);
    expect(stored.slice(2)).toEqual([Family.vehicle,12.5]);
    const snap = c.snapshot(), part = new SeveredPart(a);
    part.pose(c, bone);
    c.reset();
    expect(read(c)).toEqual([0,0,0,0]);
    expect(read(part)).toEqual(stored);
    a.time.elapsed += 300;
    c.restore(snap);
    expect(read(c)).toEqual(stored);
    expect(snap.wounds.identity).toHaveLength(4);
    part.release();
    c.reset();
  });
});

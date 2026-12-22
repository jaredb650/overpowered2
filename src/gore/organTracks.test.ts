import { readFileSync } from 'node:fs';
import { Matrix4, MeshBasicMaterial, Ray, SkinnedMesh, Vector3 as V } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { Character, type ArchetypeData } from '../characters/Character';
import { archetypeById, rigFor } from '../characters/archetypes';
import { insideBodies } from '../characters/insideCap';
import { parseModel } from '../characters/model';
import { HumanoidBone as B } from '../characters/rig';
import { buildInterior, measureBody, Organ, Part } from '../characters/anatomy/build';
import { OpenDepth } from '../characters/anatomy/open';
import { organVolumes } from '../characters/anatomy/organVolume';
import type { RibSource } from '../characters/anatomy/organRibs';
import type { Ctx, DamageInfo } from '../core/contracts';
import { nextCapsuleHit } from './raycast';
import { raySkin } from './surface';
import { WoundPlanner } from './wounds';

const raw = readFileSync('public/assets/characters/trooper.bin');
const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const def = archetypeById('trooper'), rig = rigFor(def);
const skeleton = model.meta.skeleton;
const bindPositions = skeleton.map(s => new V(...s.pos));
const measure = measureBody(model, rig, bindPositions);
const interior = buildInterior(model, rig, bindPositions, 17, 1, measure);
const material = new MeshBasicMaterial();
const body: ArchetypeData = {
  id: 'trooper', def, rig, model, material, woundMaterial: material, woundDiscardMaterial: material, farMaterial: material,
  interior, interiorFar: buildInterior(model, rig, bindPositions, 17, 0.5, measure), flesh: measure.flesh,
  interiorMaterial: null, backingMaterial: null, time: { elapsed: 0 }, boneCount: skeleton.length, bindPositions,
  bindInverses: bindPositions.map(p => new Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
  children: skeleton.map((_, i) => skeleton.flatMap((s, j) => s.parent === i ? [j] : [])),
  acquireLimb() { throw new Error('unexpected limb'); },
};
const count = insideBodies.length;
afterEach(() => { insideBodies.length = count; });
const fitted = organVolumes(interior);
const lung = fitted.find(s => s.id === Organ.lungL)!;
const front = new V(0,0,1);
function setup() {
  const c = new Character(body);
  c.reset();
  c.root.position.set(-1.7,0.3,2.8);
  c.root.rotation.y = 1.1;
  c.bones[B.chest].rotation.x = 0.23;
  c.root.updateMatrixWorld(true);
  const ctx = { fx: { bloodHit() {} } } as unknown as Ctx;
  const planner = new WoundPlanner(ctx, () => false, () => {});
  const upper = new Matrix4().multiplyMatrices(c.bones[B.chest].matrixWorld, body.bindInverses[B.chest]);
  const dir = front.clone().negate().transformDirection(upper);
  const fire = (target: V, options: Partial<DamageInfo> = {}, direction = dir) => {
    const from = target.clone().applyMatrix4(upper).addScaledVector(direction, -2);
    const entry = nextCapsuleHit();
    expect(raySkin(c.mesh, rig, null, from, direction, 5, entry)).toBe(true);
    expect(entry.bone).toBeLessThanOrEqual(B.chest);
    planner.onBody(c, { point: entry.point, dir: direction, from, surface: entry.surface, bone: entry.bone,
      type: 'bullet', amount: 24, force: 10, source: 'smg', ...options }, 0.24);
    return entry.point.clone();
  };
  const patch = () => (c.root.getObjectByName('torn-surface') as SkinnedMesh)?.geometry;
  return { c, dir, upper, planner, fire, patch };
}

describe('individual projectile paths in a posed trooper', () => {
  it('retains an unseen hit through a corpse snapshot, exposure and an interior detail change', () => {
    const { c, fire, patch, planner } = setup();
    const point = fire(lung.centre);
    expect(planner.exitPlaced).toBe(false);
    expect(patch()).toBeUndefined();
    const before = c.organInjuries!.find(s => s.id === Organ.lungL)!;
    expect(before.loss).toBeGreaterThan(0);
    expect(before.surface?.lining.some(v => v > 0)).toBe(true);
    expect(c.organInjuries?.some(s => s.id === Organ.lungR)).toBe(false);
    const snapshot = c.snapshot();
    c.reset();
    expect(c.organInjuries).toBeUndefined();
    c.restore(snapshot);
    expect(c.openPatch(B.chest, point, 0.13, OpenDepth.toBone)).toBe(true);
    const after = c.organInjuries!.find(s => s.id === Organ.lungL)!;
    expect(after.loss).toBeCloseTo(before.loss, 6);
    expect(after.surface?.faces).toEqual(before.surface?.faces);
    expect(patch().userData.linedOrgans & (1 << Organ.lungL)).toBeTruthy();
    c.allowFullInside(false);
    expect(c.organInjuries!.find(s => s.id === Organ.lungL)?.loss).toBeGreaterThan(0);
    c.allowFullInside(true);
    expect(c.organInjuries!.find(s => s.id === Organ.lungL)?.loss).toBeCloseTo(before.loss, 6);
  });

  it.each([{ load: 'ap' }, { load: 'api' }, { armorPiercing: true }, { pierces: true }] as const)(
    'links the SMG entry to the measured exit for %j and respects the stopping surface', options => {
      const { fire, planner, c, dir } = setup();
      const p = fire(lung.centre, options);
      expect(planner.exitPlaced).toBe(true);
      expect(planner.exitPoint.distanceTo(p.clone().addScaledVector(dir, planner.exitPoint.distanceTo(p)))).toBeLessThan(1e-5);
      const injury = c.organInjuries!.find(s => s.id === Organ.lungL)!;
      expect(injury.loss).toBeGreaterThan(0);
      const { points, faces } = injury.surface!;
      const ray = new Ray(new V(0,0,2), new V(0,0,-1)), hit = new V();
      const vertex = (i: number) => new V().fromArray(points, faces[i]*3);
      for (let j = 0; j < faces.length; j += 3) {
        if (ray.intersectTriangle(vertex(j), vertex(j+1), vertex(j+2), false, hit)) {
          throw new Error('uncut membrane in a through channel at ' + hit.toArray());
        }
      }
      const stopped = setup();
      stopped.fire(lung.centre, { ...options, trackLimit: 0.009 });
      expect(stopped.planner.exitPlaced).toBe(false);
      expect(stopped.c.organInjuries).toBeUndefined();
    });

  it('retains separate pellet lines through a merged skin opening and unites repeated overlaps', () => {
    const { c, fire, planner } = setup();
    const pellet = { type: 'pellet', source: 'shotgun' } as const;
    const a = lung.centre.clone().add(new V(-0.014,0,0));
    const b = lung.centre.clone().add(new V(0.014,0,0));
    const loss = () => c.organInjuries!.find(s => s.id === Organ.lungL)!.loss;
    fire(a,pellet);
    const one = loss();
    fire(b,pellet);
    const both = loss();
    expect(c.woundCells.some(cell => cell.hits === 2)).toBe(true);
    expect(both).toBeGreaterThan(one);
    fire(a,pellet);
    planner.flushPellets();
    expect(loss()).toBeCloseTo(both, 6);
  });

  it('fits the whole volley only once and retains the same damage as immediate exposure', () => {
    const { c, fire, planner, patch } = setup();
    const pellet = { type: 'pellet', source: 'shotgun' } as const;
    for (let i = 0; i < 6; i++) {
      fire(lung.centre.clone().add(new V(0, (i-2)*0.015, 0)), pellet);
      expect(patch()?.userData.linedOrgans).toBeUndefined();
    }
    const saved = c.snapshot();
    planner.flushPellets();
    const fitted = patch();
    expect(fitted.userData.linedOrgans & (1 << Organ.lungL)).toBeTruthy();
    const restored = setup().c;
    restored.restore(saved);
    const loss = (body: Character) => body.organInjuries!.find(s => s.id === Organ.lungL)!.loss;
    expect(loss(restored)).toBeCloseTo(loss(c), 6);
    planner.flushPellets();
    expect(patch()).toBe(fitted);
  });

  it('follows one oblique line through both lungs instead of the near skin normal', () => {
    const { c, upper, fire, planner } = setup();
    c.hideLimb(B.upperArmL, false);
    c.root.updateMatrixWorld(true);
    const target = lung.centre.clone().add(new V(0,0.038,0.025));
    const dir = new V(-1,0,-0.32).transformDirection(upper);
    fire(target, { source: 'harrow' }, dir);
    expect(planner.exitPlaced).toBe(true);
    const ids = c.organInjuries!.map(w => w.id);
    expect(ids).toContain(Organ.lungL);
    expect(ids).toContain(Organ.lungR);
  });

  it.each([Organ.heart, Organ.liver, Organ.stomach])('follows the actual skin weights for organ %i', id => {
    const { c, upper, fire } = setup();
    const shape = fitted.find(s => s.id === id)!;
    const target = shape.centre.clone();
    if (id !== Organ.heart) {
      const spine = new Matrix4().multiplyMatrices(c.bones[B.spine].matrixWorld, body.bindInverses[B.spine]);
      const weights = interior.attributes.skinWeight;
      target.applyMatrix4(spine).multiplyScalar(weights.getX(shape.source))
        .addScaledVector(shape.centre.clone().applyMatrix4(upper), weights.getY(shape.source))
        .applyMatrix4(upper.clone().invert());
    }
    fire(target, { source: 'harrow' });
    const hit = c.organInjuries!.find(s => s.id === id)!;
    expect(hit?.loss).toBeGreaterThan(0);
    expect(Math.abs(hit.x)).toBeLessThan(0.18);
    expect(Math.abs(hit.y)).toBeLessThan(0.18);
  });

  it('keeps a hidden wound when a near slice is the first exposure', () => {
    const { c, fire, patch } = setup();
    fire(lung.centre);
    expect(patch()).toBeUndefined();
    const cut = c.bakeInteriorPose({ keepSkinning: true })!;
    const spans = patch().userData.organSpans;
    expect(spans.some((s: { id: number }) => s.id === Organ.lungL)).toBe(true);
    expect(cut.index!.array.every(i => i < cut.attributes.position.count)).toBe(true);
    expect(cut.attributes.normal.array.every(Number.isFinite)).toBe(true);
    cut.dispose();
  });

  it('severs only intersected cage bands and gives the broken ends marrow', () => {
    const { c, fire, patch } = setup();
    const rib = (interior.userData.cage as RibSource[])[8];
    const p = new V().fromBufferAttribute(interior.attributes.position, rib.first + (rib.rings-3)*rib.sides);
    const entry = fire(p);
    c.openPatch(B.chest, entry, 0.15, OpenDepth.toBone);
    const g = patch();
    expect(g.userData.ribs & (1 << rib.bit)).toBeTruthy();
    expect(g.userData.ribs & (1 << 7)).toBe(0);
    const tint = g.attributes.aTint;
    let marrow = 0;
    for (let i = 0; i < tint.count; i++) if (tint.getW(i) === Part.bone && tint.getY(i) === 12) marrow++;
    expect(marrow).toBeGreaterThan(0);
    const cut = c.bakeInteriorPose({ keepSkinning: true })!;
    const parts = cut.attributes.aPart;
    const start = parts.count - g.userData.ribSpan.count;
    expect(start).toBeGreaterThan(0);
    for (let i = start; i < parts.count; i++) {
      if (parts.getX(i) !== Part.bone || cut.attributes.skinIndex.getX(i) !== B.chest) throw Error('orphaned rib');
    }
    cut.dispose();
    const stopped = setup();
    const near = stopped.fire(p, { trackLimit: 0.003 });
    stopped.c.openPatch(B.chest, near, 0.15, OpenDepth.toBone);
    expect(stopped.patch()?.userData.ribs).toBeUndefined();
  });
});

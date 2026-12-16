import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { stillSkeleton } from '../gore/mess';
import { Character, type ArchetypeData } from './Character';
import { EXTRA_ALL } from './anatomy/glsl';
import { TISSUE_SETTLE } from './anatomy/tissueField';
import { WoundKind, WoundRegion } from './anatomy/wounds';
import { archetypeById, rigFor } from './archetypes';
import { insideBodies, rankInsides } from './insideCap';
import { parseModel } from './model';
import { HumanoidBone as B } from './rig';

// Use a game skeleton and real skin records. Distinct geometry handles suffice to check the two interior levels.
const raw = readFileSync('public/assets/characters/husk.bin');
const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const def = archetypeById('husk'), skel = model.meta.skeleton, mat = new THREE.MeshBasicMaterial();
const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
const children: number[][] = skel.map(() => []);
skel.forEach((s, i) => { if (s.parent >= 0) children[s.parent]!.push(i); });
const time = { elapsed: 0 };
const a: ArchetypeData = {
  id: def.id, def, rig: rigFor(def), model, time, children, bindPositions, boneCount: skel.length,
  bindInverses: bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
  material: mat, woundMaterial: mat, woundDiscardMaterial: mat, farMaterial: mat,
  interior: new THREE.BufferGeometry(), interiorFar: new THREE.BufferGeometry(), interiorMaterial: mat, backingMaterial: mat,
  acquireLimb() { throw new Error('unused'); },
};
const start = insideBodies.length, cap = DevFlags.insideCap, tissue = Gore4.tissue;
afterEach(() => {
  time.elapsed = 0;
  insideBodies.length = start;
  DevFlags.insideCap = cap;
  Gore4.tissue = tissue;
});

const eye = new THREE.Vector3(0, 1, 0);
function body(distance: number, x = 0) {
  const c = new Character(a);
  new THREE.Scene().add(c.root);
  c.root.position.set(x, 0, -distance);
  c.root.updateMatrixWorld(true);
  return c;
}
function touch(c: Character, wide = true, measured = true) {
  const point = bindPositions[B.chest]!.clone();
  c.wound({
    bone: B.chest, point: point.clone().applyMatrix4(c.root.matrixWorld), dir: new THREE.Vector3(0, 0, -1),
    kind: wide ? WoundKind.crater : WoundKind.hole, radius: wide ? 0.055 : 0.013, depth: 0.05, ragged: 0.7,
    surface: measured ? { point, normal: new THREE.Vector3(0, 0, 1), part: -1, mask: WoundRegion.trunk } : undefined,
  });
}
const full = (c: Character) => c.inside!.geometry === a.interior;
const offset = a.boneCount * 16 + EXTRA_ALL * 4;
function draw(c: Character) {
  c.skeleton.update();
  const data = c.skeleton.boneMatrices!;
  return data[offset + 3]! > 0 ? data[offset + 10]! : 0;
}

describe('detail under pressure', () => {
  it('keeps a direct hit ahead of a nearer, more recent landing', () => {
    const landed = body(1), fresh = body(4);
    touch(fresh);
    time.elapsed = 0.08;
    touch(landed);
    Object.defineProperty(landed, 'secondaryMotion', { get: () => true });
    rankInsides(eye, 1, [landed, fresh]);
    expect(draw(fresh)).not.toBe(0);
    expect(draw(landed)).toBe(0);
    expect(full(fresh)).toBe(true);
    expect(full(landed)).toBe(false);
  });
  it('lets the fresh actor through the nearest idle bodies until its response settles, even at time zero', () => {
    const first = body(1), tied = body(1), target = body(6);
    touch(first, true, false);
    touch(tied, true, false);
    touch(target);
    const bodies = [first, tied, target];
    expect(rankInsides(eye, 2, bodies)).toBe(3);
    expect(bodies.map(full)).toEqual([true, false, true]);
    expect(draw(target)).toBeLessThan(0);
    time.elapsed = TISSUE_SETTLE;
    rankInsides(eye, 2, bodies);
    expect(bodies.map(full)).toEqual([true, true, false]);
    expect(draw(target)).toBe(0);
    touch(target);
    rankInsides(eye, 1, bodies);
    expect(bodies.map(full)).toEqual([false, false, true]);
    expect(draw(target)).toBeLessThan(0);
  });

  it('admits only the newest six of 64 live contacts, then returns every slot to the nearest six', () => {
    const bodies = Array.from({ length: 64 }, (_, i) => body(1 + i / 10));
    for (const c of bodies) {
      time.elapsed += 0.001;
      touch(c);
    }
    expect(rankInsides(eye, 6, bodies)).toBe(64);
    expect(bodies.filter(full)).toEqual(bodies.slice(-6));
    expect(bodies.filter(c => draw(c) !== 0)).toEqual(bodies.slice(-6));
    time.elapsed += TISSUE_SETTLE + 0.01;
    rankInsides(eye, 6, bodies);
    expect(bodies.filter(full)).toEqual(bodies.slice(0, 6));
    expect(bodies.every(c => draw(c) === 0)).toBe(true);
  });

  it('caps small contacts separately, retains damage and admits a new hit on a previously rejected body', () => {
    const open = body(1), early = body(2), late = body(5);
    const bodies = [open, early, late];
    touch(open, true, false);
    touch(early, false);
    expect(rankInsides(eye, 1, bodies)).toBe(1);
    expect(full(open)).toBe(true);
    expect(full(early)).toBe(false);
    expect(draw(early)).toBeLessThan(0);
    const saved = { ...early.woundCells[0] };
    time.elapsed += 1 / 60;
    touch(late, false);
    rankInsides(eye, 1, bodies);
    expect(draw(early)).toBe(0);
    expect(early.woundCells[0]).toEqual(saved);
    expect(draw(late)).toBeLessThan(0);
    expect(full(open)).toBe(true);
    time.elapsed += 1 / 60;
    touch(early, false);
    rankInsides(eye, 1, bodies);
    expect(draw(early)).toBeLessThan(0);
    expect(draw(late)).toBe(0);
    expect(early.woundCells[0]!.hits).toBe(2);
    rankInsides(eye, 0, bodies);
    expect(bodies.map(full)).toEqual([false, false, false]);
    expect(draw(early)).toBe(0);
    const sent = early.skeleton.boneTexture!.version;
    draw(early);
    expect(early.skeleton.boneTexture!.version).toBe(sent);
  });

  it('rejects distant, off-camera, detached and lower detail requests before they can displace a visible one', () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(40, 1, 0);
    camera.updateMatrixWorld(true);
    const bodies = [body(6, 40), body(9, 40), body(-4, 40), body(2, 40), body(1, 40)];
    for (const c of bodies) touch(c);
    bodies[3]!.root.removeFromParent();
    bodies[4]!.setLod(1);
    rankInsides(camera.position, 1, bodies, camera);
    expect(bodies.map(c => draw(c) !== 0)).toEqual([true, false, false, false, false]);
    expect(full(bodies[0]!)).toBe(true);
  });

  it('keeps the original distance order when disabled and supports a zero budget on direct draws', () => {
    const near = body(2), far = body(5);
    touch(near, true, false);
    Gore4.tissue = false;
    touch(far);
    rankInsides(eye, 1, [near, far]);
    expect([near, far].map(full)).toEqual([true, false]);
    expect(draw(far)).toBe(0);
    Gore4.tissue = true;
    DevFlags.insideCap = 0;
    touch(far);
    expect(draw(far)).toBe(0);
    expect(far.woundCells[0]!.hits).toBe(2);
  });

  it.each(['explicit', 'motion'])('keeps the skin update through sleep, %s wake and reuse', wake => {
    const c = body(3), update = c.skeleton.update;
    stillSkeleton(c, true);
    touch(c, false);
    rankInsides(eye, 1, [c]);
    const first = draw(c);
    expect(first).toBeLessThan(0);
    const sent = c.skeleton.boneTexture!.version;
    expect(draw(c)).toBe(first);
    expect(c.skeleton.boneTexture!.version).toBe(sent);
    time.elapsed += 1 / 60;
    const resting = draw(c);
    expect(resting).not.toBe(first);
    expect(c.skeleton.boneTexture!.version).toBe(sent + 1);
    if (wake === 'explicit') stillSkeleton(c, false);
    else {
      c.root.position.y -= 0.1;
      c.root.updateMatrixWorld(true);
    }
    time.elapsed += 1 / 60;
    expect(draw(c)).not.toBe(resting);
    expect(c.skeleton.update).toBe(update);
    const moving = draw(c);
    const saved = c.snapshot();
    c.reset();
    c.restore(saved);
    // A same-frame ownership change must preserve exactly what was drawn.
    expect(c.tissueAge).toBeCloseTo(2 / 60);
    expect(draw(c)).toBe(moving);
    c.reset();
    time.elapsed += TISSUE_SETTLE;
    c.restore(saved);
    expect(c.tissueAge).toBeUndefined();
    expect(draw(c)).toBe(0);
    // Direct draw with a late hit in the same frame.
    touch(c, false);
    expect(draw(c)).toBeLessThan(0);
    c.reset();
    expect(draw(c)).toBe(0);
  });
});

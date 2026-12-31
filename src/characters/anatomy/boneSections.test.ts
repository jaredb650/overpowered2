import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Character, SeveredPart, type ArchetypeData } from '../Character';
import { archetypeById, rigFor } from '../archetypes';
import { insideBodies } from '../insideCap';
import { parseModel } from '../model';
import { HumanoidBone as B } from '../rig';
import { buildInterior, measureBody, Part } from './build';
import { EXTRA_ALL, EXTRA_STRATA, EXTRA_VOLUME } from './glsl';
import { Family } from '../../gore/damageFamily';
import { BoneSection } from './boneSections';
import { brokenStrips, fittedStrips } from './fractureStrip';
import { Splinter } from '../../gore/splinter';
import { PeelField } from '../../gore/peelField';
import { WoundPlanner } from '../../gore/wounds';
import { wetFields } from '../../gore/wetBindings';
import type { WetContacts } from '../../gore/wetContact';
import type { Ctx, RayHit } from '../../core/contracts';
import { Gore6 } from '../../core/gore6';
import { WoundKind, WoundRegion } from './wounds';

// The lining and loose chips from before gore 13, which `?gore13=0` still draws.
vi.mock('../../core/gore13', () => ({ Gore13: { solid: false, flaps: false, chest: false, head: false } }));

const raw = readFileSync('public/assets/characters/trooper.bin');
const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const def = archetypeById('trooper'), rig = rigFor(def), material = new THREE.MeshBasicMaterial();
const bones = model.meta.skeleton, children: number[][] = bones.map(() => []);
bones.forEach((s, i) => { if (s.parent >= 0) children[s.parent]!.push(i); });
const bindPositions = bones.map(s => new THREE.Vector3(...s.pos));
const measure = measureBody(model, rig, bindPositions);
const a: ArchetypeData = {
  id: def.id, def, rig, model, material, woundMaterial: material, woundDiscardMaterial: material,
  farMaterial: material, interiorMaterial: material, backingMaterial: material, time: { elapsed: 0 },
  bindPositions, children, boneCount: bones.length, volumes: measure.volumes,
  bindInverses: bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
  interior: buildInterior(model, rig, bindPositions, 17, 1, measure),
  interiorFar: buildInterior(model, rig, bindPositions, 17, 0.5, measure),
  acquireLimb: () => new SeveredPart(a),
};
const start = insideBodies.length;
afterEach(() => { insideBodies.length = start; a.time.elapsed = 0; });

// Bind-space samples of the shipped Trooper skin. The second lands on
// two separate bones driven by the same transform.
function contact(bone: number, point: THREE.Vector3, normal: THREE.Vector3) {
  return { kind: WoundKind.hole, bone, point, dir: normal.clone().negate(), radius: 0.0125,
    depth: 0.05, ragged: 0.4, surface: { point, normal, part: -1, mask: WoundRegion.legL } };
}
const thigh = contact(B.thighL, new THREE.Vector3(0.088, 0.5912, 0.07879042),
  new THREE.Vector3(-0.1218499, -0.2088948, 0.9703172).normalize());
const shin = contact(B.shinL, new THREE.Vector3(0.1, 0.1416, 0.05594917),
  new THREE.Vector3(-0.2580973, -0.0476689, 0.9649422).normalize());

function read(root: THREE.Object3D) {
  const mesh = root.getObjectByName('torn-surface') as THREE.SkinnedMesh | undefined;
  const points: number[] = [];
  let centres = 0, bridge = 0, faces = 0;
  if (mesh) {
    const { position, aTint, aFibre } = mesh.geometry.attributes;
    const code = Part.bone | (BoneSection.code << 3);
    for (let i = 0; i < position!.count; i++) {
      if (aTint!.getW(i) !== code) continue;
      points.push(position!.getX(i), position!.getY(i), position!.getZ(i));
      if (aFibre!.getX(i) === 0) centres++;
      if (aFibre!.getX(i) === Math.fround(BoneSection.bridge)) bridge++;
    }
    const idx = mesh.geometry.index!.array;
    for (let i = 0; i < idx.length; i += 3) if (aTint!.getW(idx[i]!) === code) faces++;
  }
  return { points, centres, bridge, faces };
}

function repeat(hit: typeof thigh) {
  const c = new Character(a);
  c.reset();
  c.root.updateMatrixWorld(true);
  c.setLod(0, true);
  for (let i = 0; i < 6; i++) c.wound(hit);
  return c;
}

describe('Trooper hard layer continuity', () => {
  const section = (c: Character | SeveredPart, slot: number) =>
    c.skeleton.boneMatrices![a.boneCount * 16 + (EXTRA_STRATA + slot) * 4 + 1]!;
  const stroke = (bone: number, point: THREE.Vector3, angle: number) => ({
    kind: WoundKind.gash, family: Family.edge, bone, point, dir: new THREE.Vector3(0, 0, -1),
    along: new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0), length: 0.161,
    radius: 0.024, depth: 0.088, ragged: 0.13,
  });

  it.each([0.12, 1.45, -0.8])('fits a rigid notch from the first deep line at %s radians, including an end ring', angle => {
    const c = new Character(a);
    c.reset();
    c.root.updateMatrixWorld(true);
    c.setLod(0, true);
    const first = stroke(B.chest, new THREE.Vector3(0, 1.369, 0.128), angle);
    c.wound(first);
    const bias = section(c, 0);
    expect(bias).toBeLessThan(-(B.chest + 1));
    expect(read(c.root).faces).toBeGreaterThan(0);
    c.wound({ ...first, along: first.along.clone().negate() });
    expect(section(c, 0)).toBe(0);
    expect(section(c, 1)).toBeLessThan(bias);
    const small = read(c.root);
    c.openPatch(B.chest, bindPositions[B.chest]!, 0.05);
    const full = read(c.root);
    expect(full.faces).toBeGreaterThan(0);
    expect(full.points).not.toEqual(small.points);
    c.allowFullInside(false);
    expect(read(c.root)).toEqual(small);
    c.allowFullInside(true);
    expect(read(c.root)).toEqual(full);
    c.setLod(2);
    expect(section(c, 1)).toBe(0);
    const snap = c.snapshot();
    c.reset();
    expect(read(c.root).faces).toBe(0);
    c.restore(snap);
    c.setLod(0, true);
    expect(section(c, 1)).toBeLessThan(bias);
    expect(read(c.root)).toEqual(full);
  });

  it('passes only the rigid cut owned by the detached branch to its rendered geometry', () => {
    const c = new Character(a);
    c.reset();
    c.root.updateMatrixWorld(true);
    c.setLod(0, true);
    c.wound(stroke(B.chest, new THREE.Vector3(0, 1.369, 0.128), 0.12));
    c.wound(stroke(B.shinL, shin.point, 0.13));
    expect(section(c, 0)).toBeLessThan(0);
    expect(section(c, 1)).toBeLessThan(0);
    c.skeleton.update();
    const leg = c.spawnSevered(B.shinL) as SeveredPart;
    expect(section(leg, 1)).toBeLessThan(0);
    expect(section(leg, 0)).toBe(0);
    expect(read(leg.root).faces).toBeGreaterThan(0);
    expect(read(leg.root).points.filter((_, i) => i % 3 === 1).every(y => y < 0.4)).toBe(true);
  });

  it('refits on both interior detail changes and comes back from a distant bake with the same faces', () => {
    const c = repeat(thigh);
    const small = read(c.root);
    expect(small.centres).toBe(2);
    expect(small.bridge).toBe(3);
    expect(c.inside!.geometry).toBe(a.interiorFar);
    c.openPatch(B.chest, bindPositions[B.chest]!, 0.05);
    expect(c.inside!.geometry).toBe(a.interior);
    const full = read(c.root);
    expect(full.centres).toBe(2);
    expect(full.bridge).toBe(3);
    expect(full.faces).toBeGreaterThan(small.faces);
    const random = vi.spyOn(Math, 'random');
    try {
      c.allowFullInside(false);
      expect(read(c.root)).toEqual(small);
      c.allowFullInside(true);
      expect(read(c.root)).toEqual(full);
      expect(random.mock.calls).toHaveLength(0);
    } finally { random.mockRestore(); }
    c.setLod(2);
    const snap = c.snapshot();
    c.reset();
    expect(read(c.root).points).toHaveLength(0);
    c.restore(snap);
    c.setLod(0, true);
    expect(read(c.root)).toEqual(full);
  });

  it('passes the current surface motion to the separated mesh without transferring another branch', () => {
    const c = new Character(a);
    c.reset();
    c.root.updateMatrixWorld(true);
    c.setLod(0, true);
    c.wound(thigh);
    c.wound(shin);
    c.skeleton.update();
    const leg = c.spawnSevered(B.shinL) as SeveredPart;
    const at = a.boneCount * 16 + EXTRA_ALL * 4;
    const data = leg.skeleton.boneMatrices!;
    leg.skeleton.update();
    expect(data[at]).toBeCloseTo(shin.point.x, 5);
    expect(data[at + 1]).toBeCloseTo(shin.point.y, 5);
    expect(data[at + 3]).toBeGreaterThan(0);
    const initial = new THREE.Vector3().fromArray(data, at + 8);
    expect(initial.length()).toBeGreaterThan(0.001);
    c.reset();
    a.time.elapsed = 1 / 60;
    leg.skeleton.update();
    const moved = new THREE.Vector3().fromArray(data, at + 8);
    expect(moved.distanceTo(initial)).toBeGreaterThan(0.0001);
    expect(moved.length()).toBeGreaterThan(0.0001);
    a.time.elapsed = 0.5;
    leg.skeleton.update();
    expect(data[at + 3]).toBe(0);
    leg.release();
  });

  it('a new separation carries only its own rows of the moving volume', () => {
    const c = new Character(a);
    c.reset();
    c.root.updateMatrixWorld(true);
    c.setLod(0, true);
    c.wound(shin);
    c.wound(thigh);
    a.time.elapsed = 1 / 60;
    c.skeleton.update();
    const s = measure.volumes![3]!;
    const off = a.boneCount * 16 + (EXTRA_VOLUME + s.offset + 1 + s.y) * 4, row = 4 * s.x * s.z;
    const before = c.skeleton.boneMatrices!.slice(off, off + row * s.y);
    const leg = c.spawnSevered(B.shinL) as SeveredPart;
    c.hideLimb(B.shinL);
    leg.skeleton.update();
    const detached = leg.skeleton.boneMatrices!.slice(off, off + row * s.y);
    for (let i = 0; i < s.y; i++) {
      const start = i * row, end = start + row;
      if (s.bones[i] === B.shinL || s.bones[i] === B.footL) expect(detached.slice(start, end)).toEqual(before.slice(start, end));
      else expect(detached.slice(start, end).some(Boolean)).toBe(false);
    }
    a.time.elapsed = 2 / 60;
    leg.skeleton.update();
    c.skeleton.update();
    for (let i = 0; i < s.y; i++) {
      const start = off + i * row, end = start + row;
      const onLeg = (s.bones[i] === B.shinL || s.bones[i] === B.footL);
      expect(c.skeleton.boneMatrices!.slice(start, end).some(Boolean)).toBe(!onLeg);
      expect(leg.skeleton.boneMatrices!.slice(start, end).some(Boolean)).toBe(onLeg);
    }
    const held = c.skeleton.boneMatrices!.slice(off, off + row * s.y);
    c.restoreLimb(B.shinL);
    c.skeleton.update();
    const restored = c.skeleton.boneMatrices!.slice(off, off + row * s.y);
    for (let i = 0; i < s.y; i++) {
      if (s.bones[i] === B.shinL || s.bones[i] === B.footL) {
        for (let j = i * row; j < (i + 1) * row; j += 4) {
          expect(restored[j + 3]).toBeGreaterThan(0);
          expect(new THREE.Vector3().fromArray(restored, j).length()).toBe(0);
        }
      } else expect(restored.slice(i * row, (i + 1) * row)).toEqual(held.slice(i * row, (i + 1) * row));
    }
    a.time.elapsed = 0.075;
    c.skeleton.update();
    expect(c.skeleton.boneMatrices!.slice(off, off + row).some((v, i) => i % 4 !== 3 && v !== 0)).toBe(true);
    leg.release();
  });

  it('keeps the two shafts separate on a detached leg and only retires its own bridges', () => {
    const c = repeat(shin);
    const held = read(c.root);
    expect(held.centres).toBe(4);
    expect(held.bridge).toBe(6);
    const leg = c.spawnSevered(B.shinL);
    c.hideLimb(B.shinL);
    expect(read(c.root).points).toHaveLength(0);
    expect(read(leg.root)).toEqual(held);
    leg.wound(shin);
    const broken = read(leg.root);
    expect(broken.bridge).toBe(0);
    expect(broken.centres).toBe(4);
    c.restoreLimb(B.shinL);
    expect(read(c.root)).toEqual(held);
    c.wound(shin);
    expect(read(c.root)).toEqual(broken);
    leg.release();
    expect(read(leg.root).points).toHaveLength(0);
  });

  it('releases only the strip that joined the two real contours, with a closed surface in the current pose', () => {
    const c = repeat(thigh);
    const prior = fittedStrips(c.woundCells)!;
    expect(prior.strips).toHaveLength(1);
    expect(brokenStrips(prior, c.woundCells, B.thighL)).toBeUndefined();
    c.wound(thigh);
    const lost = brokenStrips(prior, c.woundCells, B.thighL)!;
    expect(lost).toHaveLength(1);
    expect(brokenStrips(prior, c.woundCells, B.shinL)).toBeUndefined();
    expect(fittedStrips(c.woundCells)).toBeUndefined();
    expect(read(c.root).bridge).toBe(0);
    const pose = new THREE.Matrix4().makeRotationZ(-0.51).setPosition(2, 0.13, -0.7);
    const random = vi.spyOn(Math, 'random');
    const m = new Splinter(prior, lost[0]!, pose, material, 0.5, thigh.dir, 0, 0);
    try { expect(random).not.toHaveBeenCalled(); } finally { random.mockRestore(); }
    const g = m.mesh.geometry;
    const positions = g.attributes.position!;
    const key = (i: number) => new THREE.Vector3().fromBufferAttribute(positions, i)
      .toArray().map(x => Math.round(1e7 * x)).join(',');
    const seams = new Map<string, number>();
    const indices = g.index!.array;
    for (let i = 0; i < indices.length; i += 3) for (let j = 0; j < 3; j++) {
      const a = key(indices[i + j]!), b = key(indices[i + (j + 1) % 3]!);
      const pair = a < b ? a + '/' + b : b + '/' + a;
      seams.set(pair, (seams.get(pair) ?? 0) + (a < b ? 1 : -1));
    }
    expect(seams.size).toBe(indices.length / 2);
    expect([...seams.values()].every(v => v === 0)).toBe(true);
    const vertices = Array.from({ length: positions.count }, (_, i) =>
      new THREE.Vector3().fromBufferAttribute(positions, i).add(m.centre));
    for (const id of lost[0]!.ids) {
      const old = new THREE.Vector3().fromBufferAttribute(prior.geometry.attributes.position!, id).applyMatrix4(pose);
      expect(vertices.some(p => p.distanceTo(old) < 1e-7)).toBe(true);
    }
    m.dispose();
  });

  it('keeps both joins on one detached shin independent of the intact copy and each other', () => {
    const c = repeat(shin);
    const leg = c.spawnSevered(B.shinL) as SeveredPart;
    c.hideLimb(B.shinL);
    const prior = fittedStrips(leg.woundCells)!;
    expect(prior.strips).toHaveLength(2);
    leg.wound(shin);
    const lost = brokenStrips(prior, leg.woundCells, B.shinL)!;
    expect(lost).toHaveLength(2);
    expect(lost[0]!.ids.some(id => lost[1]!.ids.includes(id))).toBe(false);
    c.restoreLimb(B.shinL);
    expect(brokenStrips(prior, c.woundCells, B.shinL)).toBeUndefined();
    expect(fittedStrips(c.woundCells)!.strips).toHaveLength(2);
    leg.release();
  });

  it.each([30, 60, 120])('passes one planner contact to the floor at %i Hz and limits each outward wave to one response', rate => {
    const scene = new THREE.Scene(), c = repeat(thigh);
    scene.add(c.root);
    const rub = vi.fn(), impression = vi.fn(() => true);
    const eye = new THREE.Vector3(0, 1.1, 2);
    const raycastInto = vi.fn((p: THREE.Vector3, _: THREE.Vector3, dist: number, _mask: number, out: RayHit) => {
      out.distance = p.y;
      out.normal.set(0, 1, 0);
      out.point.set(p.x, 0, p.z);
      return p.y > 0 && p.y < dist;
    });
    const ctx = { render: { scene, camera: { position: eye }, qualityLevel: 3, decals: { rub } },
      physics: { raycastInto }, time: { frame: 0 }, player: { eye }, fx: { bloodHit() {} }, audio: { play() {} } } as unknown as Ctx;
    wetFields.set(ctx.physics, { impression, deposits: 0, id: () => 1 } as unknown as WetContacts);
    const field = new PeelField(ctx);
    const planner = new WoundPlanner(ctx, () => false, () => {}, field.hit.bind(field));
    planner.onBody(c, { type: 'bullet', source: 'smg', point: thigh.point, bone: thigh.bone, surface: thigh.surface,
      dir: thigh.dir, amount: 5, force: 1 }, 0.2);
    expect(field.splinterCount).toBe(1);
    const chip = scene.getObjectByName('fracture-strip') as THREE.Mesh;
    const dispose = vi.spyOn(chip.geometry, 'dispose');
    const advance = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        const before = raycastInto.mock.calls.length;
        ctx.time.frame++;
        field.update(1 / rate);
        expect(raycastInto.mock.calls.length - before).toBeLessThanOrEqual(4);
      }
    };
    advance(rate);
    expect(chip.position.y).toBeLessThan(0.022);
    expect(chip.position.y).toBeGreaterThan(0);
    expect(impression).toHaveBeenCalledTimes(1);
    expect(rub).toHaveBeenCalledTimes(1);
    const m = (field as unknown as { chips: { motion: Splinter }[] }).chips[0]!.motion;
    const band = { id: 7, inner: 0.04, outer: 0.37 };
    const from = chip.position.clone().add(new THREE.Vector3(0.04, -0.13, 0));
    field.blast(from, 0.9, 39, band);
    const rising = m.velocity.clone();
    expect(rising.y).toBeGreaterThan(1);
    field.blast(from, 0.9, 39, band);
    expect(m.velocity).toEqual(rising);
    advance(rate);
    expect(impression).toHaveBeenCalledTimes(1);
    expect(m.rest).toBeGreaterThan(0.15);
    advance(6 * rate);
    expect(field.splinterCount).toBe(0);
    expect(chip.parent).toBeNull();
    expect(dispose).toHaveBeenCalledTimes(1);
    field.clear();
    dispose.mockRestore();
  });

  it('cannot emit a second piece on refit, restore or a fresh actor, or when disabled', () => {
    const c = repeat(thigh);
    const first = fittedStrips(c.woundCells)!;
    const save = c.snapshot();
    c.openPatch(B.chest, bindPositions[B.chest]!, 0.05);
    expect(brokenStrips(first, c.woundCells, B.thighL)).toBeUndefined();
    c.reset();
    c.restore(save);
    c.setLod(0, true);
    c.wound(thigh);
    expect(brokenStrips(first, c.woundCells, B.thighL)).toBeUndefined();
    const prior = Gore6.splinters;
    Gore6.splinters = false;
    try {
      const ref = repeat(thigh);
      expect(fittedStrips(ref.woundCells)).toBeUndefined();
      expect(read(ref.root).bridge).toBe(3);
      ref.wound(thigh);
      expect(read(ref.root).bridge).toBe(0);
    } finally { Gore6.splinters = prior; }
  });
});

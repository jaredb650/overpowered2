import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { finishFlesh, type FleshOwner } from '../characters/anatomy/flesh';
import { buildInterior, measureBody } from '../characters/anatomy/build';
import { WoundKind } from '../characters/anatomy/wounds';
import { archetypeById, rigFor } from '../characters/archetypes';
import { Character, type ArchetypeData } from '../characters/Character';
import { parseModel } from '../characters/model';
import { HumanoidBone as B } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { ACROSS, DOWN, FlapField, FlapTuning, type Flap, type FlapHost } from './flaps';

const time = { elapsed: 1, frame: 1 };
const archetype = (id: string): ArchetypeData => {
  const raw = readFileSync(`public/assets/characters/${id}.bin`), model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const def = archetypeById(id), rig = rigFor(def), skel = model.meta.skeleton, material = new THREE.MeshBasicMaterial();
  const bindPositions = skel.map(b => new THREE.Vector3(...b.pos)), children: number[][] = skel.map(() => []);
  skel.forEach((b, i) => { if (b.parent >= 0 && i < model.meta.rigBoneCount) children[b.parent]!.push(i); });
  const measure = measureBody(model, rig, bindPositions), interior = buildInterior(model, rig, bindPositions, 7, 1, measure);
  return { id, def, rig, model, material, woundMaterial: material, woundDiscardMaterial: material, farMaterial: material, interior, fleshy: true, flesh: measure.flesh, interiorMaterial: material,
    backingMaterial: material, fleshMaterial: material, flapMaterial: material, time, boneCount: skel.length, bindInverses: bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
    bindPositions, children, acquireLimb() { throw new Error('no limbs here'); } } as unknown as ArchetypeData;
};
const husk = archetype('husk'), trooper = archetype('trooper');
let scene: THREE.Scene, field: FlapField, ctx: Ctx;

beforeEach(() => {
  scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.4, 3);
  ctx = { render: { scene, camera, qualityLevel: 3 }, physics: { raycastInto: () => false } } as unknown as Ctx;
  field = new FlapField(ctx);
});

/** A man with his chest blown open by a shotgun, and what hangs from it. */
function open(a: ArchetypeData, radius = 0.1): { char: Character; host: FlapHost } {
  const char = new Character(a);
  scene.add(char.root);
  char.root.updateMatrixWorld(true);
  const at = new THREE.Vector3(0.03, 0.1, 0.12).applyMatrix4(char.bones[B.chest]!.matrixWorld);
  char.wound({ kind: WoundKind.crater, bone: B.chest, point: at, dir: new THREE.Vector3(0, 0, -1), radius, depth: 0.092, ragged: 1 });
  finishFlesh(char as unknown as FleshOwner);
  field.opened(char as unknown as FlapHost);
  return { char, host: char as unknown as FlapHost };
}
const run = (seconds: number, each?: (t: number) => void) => { for (let i = 0; i < seconds * 60; i++) { each?.(i / 60); scene.updateMatrixWorld(true); field.update(1 / 60); } };
const point = (f: Flap, i: number) => new THREE.Vector3(f.p[i * 3], f.p[i * 3 + 1], f.p[i * 3 + 2]);
const lowest = (f: Flap) => Math.min(...Array.from({ length: ACROSS * DOWN }, (_, i) => f.p[i * 3 + 1]!));
/** How thick the solid is through its middle. */
function thickness(f: Flap): number {
  const p = f.mesh.geometry.attributes.position!, half = 9 * 13, out: number[] = [];
  for (let r = 3; r < 9; r++) { const i = r * 9 + 4; out.push(new THREE.Vector3().fromBufferAttribute(p, i).distanceTo(new THREE.Vector3().fromBufferAttribute(p, i + half))); }
  return out.sort((a, b) => a - b)[3]!;
}

describe('flaps of a torn-open body', () => {
  it('hangs skin and muscle from a blown chest, and cloth or plate too from a dressed one', () => {
    open(husk);
    const bare = new Set(field.flaps.map(f => f.kind));
    expect(bare.has('skin')).toBe(true);
    expect(bare.has('muscle')).toBe(true);
    expect(bare.has('cloth') || bare.has('plate')).toBe(false);
    field.clear();
    open(trooper);
    const dressed = new Set(field.flaps.map(f => f.kind));
    expect(dressed.has('cloth') || dressed.has('plate') || dressed.has('rubber')).toBe(true);
    expect(field.flaps.length).toBeLessThanOrEqual(FlapTuning.perBody);
  });

  it('is thick, and stays as thick while it bends, swings and settles', () => {
    open(husk);
    const skin = field.flaps.find(f => f.kind === 'skin')!, before = thickness(skin);
    expect(before).toBeGreaterThan(0.006);
    run(0.3); const mid = thickness(skin);
    run(2); const after = thickness(skin);
    for (const t of [mid, after]) expect(Math.abs(t - before) / before).toBeLessThan(0.15);
    const muscle = field.flaps.find(f => f.kind === 'muscle')!;
    expect(thickness(muscle)).toBeGreaterThan(thickness(skin));
  });

  it('is held by the edge, opens away from the hole, falls under its own weight and comes to rest', () => {
    open(husk);
    const skin = field.flaps.find(f => f.kind === 'skin')!, root = point(skin, 1).clone();
    run(4);
    expect(point(skin, 1).distanceTo(root)).toBeLessThan(0.004);
    expect(field.flaps.every(f => f.asleep)).toBe(true);
    for (const f of field.flaps) for (const v of f.p) expect(Number.isFinite(v)).toBe(true);
    // Something of it hangs lower than where it is held.
    expect(Math.min(...field.flaps.map(f => lowest(f) - point(f, 1).y))).toBeLessThan(-0.02);
  });

  it('lags behind a sudden turn, then catches up', () => {
    const { char } = open(husk);
    run(3);
    const skin = field.flaps.find(f => f.kind === 'skin')!, tip = ACROSS * DOWN - 2, local = () => char.root.worldToLocal(point(skin, tip));
    // Asleep it rides its bone: its points are read once it wakes.
    let worst = 0, rest: THREE.Vector3 | undefined;
    run(0.4, t => { char.root.rotation.y = Math.min(1.6, t * 8); if (!skin.asleep) { rest ??= local(); worst = Math.max(worst, local().distanceTo(rest)); } });
    expect(worst).toBeGreaterThan(0.012);
    run(3);
    expect(skin.asleep).toBe(true);
  });

  it('comes off when it is shot hard enough at the root, and drops', () => {
    const { char } = open(husk);
    run(1);
    const skin = field.flaps.find(f => f.kind === 'skin')!, y = skin.centre.y;
    for (let i = 0; i < 4 && !skin.free; i++) {
      skin.wake();
      field.hit(char, { kind: WoundKind.hole, bone: B.chest, point: skin.centre.clone(), dir: new THREE.Vector3(0, 0, -1), radius: 0.03, depth: 0.1, ragged: 1 });
      run(0.05);
    }
    expect(skin.free).toBe(true);
    run(0.35);
    expect(skin.centre.y).toBeLessThan(y - 0.15);
  });

  it('lets go where a later hit takes the edge it hung from', () => {
    const { char, host } = open(husk, 0.06);
    run(0.5);
    const before = field.flaps.filter(f => !f.free);
    expect(before.length).toBeGreaterThan(0);
    const at = new THREE.Vector3(0.03, 0.08, 0.12).applyMatrix4(char.bones[B.chest]!.matrixWorld);
    char.openPatch(B.chest, at, 0.17, 0.97);
    finishFlesh(char as unknown as FleshOwner);
    field.opened(host);
    expect(before.some(f => f.free)).toBe(true);
  });

  it('stays lying there while its body is laid by, goes back to him, and leaves with him when he is taken away', () => {
    const { char } = open(husk);
    run(3);
    const n = field.flaps.length, kept = field.park(char);
    expect(kept.length).toBe(n);
    char.release();
    run(0.5);
    expect(field.flaps.length).toBe(n);
    expect(field.flaps.every(f => f.mesh.visible)).toBe(true);
    const again = open(husk).char;
    const more = field.flaps.length;
    field.unpark(kept, again as unknown as FlapHost);
    run(0.2);
    expect(field.flaps.length).toBe(more);
    again.release();
    run(0.1);
    expect(field.flaps.length).toBe(0);
  });

  it('keeps to its limits, and draws and solves nothing at the lowest quality', () => {
    for (let i = 0; i < 24; i++) open(husk).char.root.position.x = i * 0.1;
    expect(field.flaps.length).toBeLessThanOrEqual(FlapTuning.most[3]!);
    run(0.1);
    expect(field.stats.live).toBeLessThanOrEqual(FlapTuning.live[3]!);
    (ctx.render as { qualityLevel: number }).qualityLevel = 0;
    run(0.05);
    expect(field.flaps.length).toBe(0);
    open(husk);
    expect(field.flaps.length).toBe(0);
  });
});

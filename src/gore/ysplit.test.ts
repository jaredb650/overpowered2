/**
 * The head split in a Y (gore/ysplit.ts), on the real Trooper model, the real gore system and real physics: cut down his
 * middle from the throat up, each half leaned to its side with its cut face to the front, whatever he wears on his head
 * cut with it; it rides him on his feet and as a ragdoll, and is freed when his body goes back to the pool.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { buildInterior, measureBody } from '../characters/anatomy/build';
import { Character, type ArchetypeData } from '../characters/Character';
import { HumanoidBone as HB, humanoidRig } from '../characters/rig';
import type { Ctx, HeadSplit } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';
import { sectionOutline, tissueAt, YSplitTuning } from './ysplit';

let physics: Physics;
let ctx: ReturnType<typeof makeCtx>;
let gore: Gore;
let trooper: ArchetypeData;
const scene = new THREE.Scene();

function archetype(): ArchetypeData {
  const def = archetypeById('trooper');
  const rig = rigFor(def);
  const raw = readFileSync(resolve(process.cwd(), 'public/assets/characters/trooper.bin'));
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const skel = model.meta.skeleton;
  const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = skel.map(() => []);
  for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
  const measure = measureBody(model, rig, bindPositions);
  const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
  return {
    id: 'trooper', def, rig, model, material: mat, woundMaterial: mat, woundDiscardMaterial: mat, farMaterial: mat,
    interior: buildInterior(model, rig, bindPositions, 17, 1, measure), interiorFar: buildInterior(model, rig, bindPositions, 17, 0.5, measure),
    flesh: measure.flesh, interiorMaterial: null, backingMaterial: null, time: { elapsed: 0 }, boneCount: skel.length,
    bindInverses, bindPositions, children,
    acquireLimb() {
      throw new Error('acquireLimb unused');
    },
  };
}

beforeAll(async () => {
  physics = await Physics.create();
  const fx = new Proxy({}, { get: (_, name) => (name === 'attachEmitter' ? () => ({ stop() {}, alive: true }) : () => {}) }) as Ctx['fx'];
  ctx = makeCtx({
    physics, fx,
    render: {
      scene, camera: new THREE.PerspectiveCamera(), lights: { flash: () => {} },
      decals: { add: () => {}, splat() {}, clear() {} },
    } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
  trooper = archetype();
});

beforeEach(() => gore.clear());

/** A Trooper at the origin facing +Z (his left +X), with a plain box worn on his head (as a helmet is). */
function spawn(): { c: Character; hat: THREE.Mesh } {
  const c = new Character(trooper);
  c.reset();
  scene.add(c.root);
  const hat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.24), new THREE.MeshStandardMaterial({ color: 0x223344 }));
  hat.name = 'hat';
  hat.position.y = 0.2;
  c.attachProp(HB.head, hat);
  c.root.updateMatrixWorld(true);
  return { c, hat };
}

const run = (frames: number): void => {
  for (let i = 0; i < frames; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
  }
};
const v = () => new THREE.Vector3();
const headAt = (c: Character) => v().setFromMatrixPosition(c.bones[HB.head]!.matrixWorld);
const split = (c: Character, seared = false): HeadSplit => {
  const s = gore.prepareHeadSplit(c, { seared })!;
  expect(s).not.toBeNull();
  expect(s.mount()).toBe(true);
  return s;
};
/** Every mesh of one half. */
const half = (s: HeadSplit, side: 'left' | 'right'): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  s.group.getObjectByName(`ysplit:${side}`)!.traverse(o => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
  return out;
};
/** A half's own vertices in the head's frame, as it stands closed. */
const xs = (m: THREE.Mesh): number[] => {
  const p = m.geometry.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => p.getX(i));
};

describe('the head split in a Y', () => {
  it('stands in for his head: the head and what he wears on it are folded away, and two halves are there in their place', () => {
    const { c, hat } = spawn();
    const s = gore.prepareHeadSplit(c)!;
    // Built and not yet shown: nothing of him has changed.
    expect(hat.visible).toBe(true);
    expect(c.hasStandIn(HB.head)).toBe(false);
    expect(s.mount()).toBe(true);
    expect(c.hasStandIn(HB.head)).toBe(true);
    expect(hat.visible).toBe(false);
    expect(s.group.parent).toBe(c.bones[HB.head]);
    expect(half(s, 'left').length).toBeGreaterThanOrEqual(3);
    expect(half(s, 'right').length).toBeGreaterThanOrEqual(3);
  });

  it('cuts down his middle: each half has only its own side of the head, the helmet\'s cut with it', () => {
    const { c, hat } = spawn();
    const s = split(c);
    for (const m of half(s, 'left')) for (const x of xs(m)) expect(x).toBeGreaterThan(-0.02);
    for (const m of half(s, 'right')) for (const x of xs(m)) expect(x).toBeLessThan(0.02);
    // The box he wore went to both, with its own material.
    for (const side of ['left', 'right'] as const) {
      const worn = half(s, side).filter(m => m.material === hat.material);
      expect(worn.length, side).toBe(1);
      expect(worn[0]!.geometry.getAttribute('position').count).toBeGreaterThan(0);
    }
  });

  it('gapes the throat on his neck before the cut, and the cut takes the gape', () => {
    const { c } = spawn();
    const s = gore.prepareHeadSplit(c)!;
    const gape = () => c.bones[HB.neck]!.getObjectByName('ysplit:throat');
    s.throat(0);
    expect(gape()).toBeUndefined();
    s.throat(0.2);
    const small = gape()!.scale.y;
    s.throat(1);
    expect(gape()!.scale.y).toBeGreaterThan(small * 2.5);
    expect(gape()!.visible).toBe(true);
    // On the front of his neck (+Z), under the head joint.
    c.root.updateMatrixWorld(true);
    const at = v().setFromMatrixPosition(gape()!.matrixWorld);
    expect(at.z).toBeGreaterThan(v().setFromMatrixPosition(c.bones[HB.neck]!.matrixWorld).z + 0.05);
    expect(at.y).toBeLessThan(headAt(c).y);
    s.mount();
    expect(gape()!.visible).toBe(false);
    c.reset();
    run(1);
    expect(gape()).toBeUndefined();
  });

  it('takes an armour plate bolted straight on the head bone with it, leaving none of it behind', () => {
    const { c } = spawn();
    // As EnemyManager fits a plate: a mesh put on the bone itself, not through the body's props.
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.02), new THREE.MeshStandardMaterial({ color: 0x445566 }));
    plate.position.set(0, 0.08, 0.14);
    c.bones[HB.head]!.add(plate);
    c.root.updateMatrixWorld(true);
    const s = split(c);
    expect(plate.visible).toBe(false);
    for (const side of ['left', 'right'] as const) expect(half(s, side).filter(m => m.material === plate.material).length, side).toBe(1);
    // The body goes back to the pool: the plate is itself again for the next man.
    c.reset();
    run(1);
    expect(plate.visible).toBe(true);
    c.bones[HB.head]!.remove(plate);
  });

  it('is a whole head shut, and opens in a Y from the throat up: the crowns apart, the throat together', () => {
    const { c } = spawn();
    const s = split(c);
    s.open(0);
    const l0 = s.tip(1, v()), r0 = s.tip(-1, v());
    expect(l0.distanceTo(r0)).toBeLessThan(0.05);
    // The hinge is at his throat, under the head joint.
    const base = s.base(v());
    expect(base.y).toBeLessThan(headAt(c).y);
    expect(base.y).toBeGreaterThan(headAt(c).y - 0.09);
    s.open(1);
    const l = s.tip(1, v()), r = s.tip(-1, v());
    // Each to its own side (+X is his left), a long way apart at the top.
    expect(l.x).toBeGreaterThan(0.07);
    expect(r.x).toBeLessThan(-0.07);
    expect(l.x - r.x).toBeGreaterThan(0.22);
    // And still high: a peel from the bottom, not two halves fallen off.
    expect(l.y).toBeGreaterThan(base.y + 0.12);
    expect(r.y).toBeGreaterThan(base.y + 0.12);
    // The two cut faces look to his front (+Z), where whoever cut him stands.
    expect(s.faceNormal(1, v()).z).toBeGreaterThan(0.45);
    expect(s.faceNormal(-1, v()).z).toBeGreaterThan(0.45);
    expect(YSplitTuning.lean).toBeGreaterThan(0.5);
  });

  it('paints the cut face of a head: skin and bone at the edge, brain in the skull, mouth and teeth in the face', () => {
    expect(tissueAt(0, 0.12, 0.99).name).toBe('skin');
    expect(tissueAt(0, 0.19, 0.86).name).toBe('bone');
    const inside = new Set<string>();
    for (let y = 0.1; y < 0.17; y += 0.004) for (let z = -0.06; z < 0.06; z += 0.004) inside.add(tissueAt(z, y, 0.4).name);
    expect([...inside].sort()).toEqual(['brain', 'fold']);
    expect(tissueAt(0.07, 0.004, 0.6).name).toBe('tooth');
    expect(tissueAt(-0.025, -0.01, 0.6).name === 'bone' || tissueAt(-0.025, -0.01, 0.6).name === 'dura').toBe(true);
    // The outline carries round where the surface is open (the neck): every direction gets a radius.
    const r = sectionOutline([0.1, 0.08, 0, 0.2, -0.1, 0.08, 0, 0.2], [0, 0.08], 32);
    expect(Math.min(...r)).toBeGreaterThan(0.03);
  });

  it('stays open on him as he dies and falls, and is gone with his body', () => {
    const { c } = spawn();
    const s = split(c);
    s.open(1);
    const closedAngle = s.group.getObjectByName('ysplit:left')!.quaternion.clone();
    gore.ragdoll(c);
    run(120);
    c.root.updateMatrixWorld(true);
    expect(s.group.parent).toBe(c.bones[HB.head]);
    expect(s.mounted).toBe(true);
    // Still as it was left: nothing closed it on the way down.
    expect(s.group.getObjectByName('ysplit:left')!.quaternion.angleTo(closedAngle)).toBeLessThan(1e-6);
    // The pool takes the body back: the halves leave it, and gore lets go of them.
    c.reset();
    expect(s.group.parent).toBeNull();
    run(1);
    expect((gore as unknown as { ysplits: { count: number } }).ysplits.count).toBe(0);
  });

  it('is seared by the energy blade: no sinews, a hot edge that cools', () => {
    const { c } = spawn();
    const wet = split(spawn().c);
    wet.open(0.4);
    const strands = (s: HeadSplit) => s.group.children.filter(o => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.type === 'CylinderGeometry');
    expect(strands(wet).length).toBeGreaterThan(0);
    expect(strands(wet).some(o => o.visible)).toBe(true);
    // Wide open, the high ones have parted; the ones low at the throat still stretch. A parted one stays parted.
    wet.open(1);
    const gone = strands(wet).filter(o => !o.visible);
    expect(gone.length).toBeGreaterThanOrEqual(2);
    expect(strands(wet).length - gone.length).toBeGreaterThanOrEqual(1);
    wet.open(0.3);
    expect(gone.every(o => !o.visible)).toBe(true);
    const dry = split(c, true);
    dry.open(0.4);
    expect(strands(dry).length).toBe(0);
    const glow = (half(dry, 'left').find(m => (m.material as THREE.MeshBasicMaterial).type === 'MeshBasicMaterial'))!;
    dry.glow(1);
    expect(glow.visible).toBe(true);
    dry.glow(0);
    expect(glow.visible).toBe(false);
  });

  it('is not offered for a head that is gone, or a rig with no head to cut', () => {
    const { c } = spawn();
    c.hideLimb(HB.neck);
    expect(c.severed.has('head')).toBe(true);
    expect(gore.prepareHeadSplit(c)).toBeNull();
    const dummy = new TestDummy({ ...humanoidRig('test'), bones: humanoidRig('test').bones.map((b, i) => (i === HB.head ? { ...b, name: 'lamp' } : b)) });
    scene.add(dummy.root);
    expect(gore.prepareHeadSplit(dummy)).toBeNull();
  });
});

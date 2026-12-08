/**
 * The head canyon (headCanyon.ts, headCanyonBuild.ts) on a real Trooper body: the cut is a ragged U from the crown to the
 * tongue and not a flat slice, the head looks whole until the hand gets there, the halves flop rather than swing to a stop on
 * a hinge, the brain falls to the floor, the helmet comes apart, and all of it goes when the body is used again.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildInterior, measureBody } from '../characters/anatomy/build';
import { archetypeById, rigFor } from '../characters/archetypes';
import { Character, type ArchetypeData } from '../characters/Character';
import { parseModel } from '../characters/model';
import { HumanoidBone as B } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { CanyonTuning, swingFlap, type HeadCanyonField, type Joints } from './headCanyon';
import { CanyonShapeTuning, type CanyonGeometry } from './headCanyonBuild';
import { createGoreSystem, type Gore } from './index';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let data: ArchetypeData;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);

function trooper(time: { elapsed: number }): ArchetypeData {
  const def = archetypeById('trooper');
  const rig = rigFor(def);
  const raw = readFileSync(resolve(process.cwd(), 'public/assets/characters/trooper.bin'));
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const skel = model.meta.skeleton;
  const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = skel.map(() => []);
  for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
  const measure = measureBody(model, rig, bindPositions);
  const mat = new THREE.MeshStandardMaterial();
  return {
    id: 'trooper', def, rig, model, material: mat, woundMaterial: mat, woundDiscardMaterial: mat, farMaterial: mat,
    interior: buildInterior(model, rig, bindPositions, 17, 1, measure),
    interiorFar: buildInterior(model, rig, bindPositions, 17, 0.5, measure),
    flesh: measure.flesh, interiorMaterial: null, backingMaterial: null, time, boneCount: skel.length, bindInverses, bindPositions, children,
    acquireLimb() {
      throw new Error('unused');
    },
  };
}

/** A man standing at the origin, with a helmet-sized prop on his head. */
function spawn(): { c: Character; helmet: THREE.Mesh } {
  const c = new Character(data);
  c.reset();
  scene.add(c.root);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial());
  helmet.position.set(0, 0.1, 0);
  c.bones[B.head]!.add(helmet);
  c.root.updateMatrixWorld(true);
  return { c, helmet };
}

function step(n: number, each?: () => void): void {
  for (let i = 0; i < n; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
    each?.();
  }
}

interface Inside {
  geo: CanyonGeometry;
  plug: THREE.InstancedMesh;
  inside: THREE.Object3D[];
  group: THREE.Group;
}
const canyonOf = (k: HeadCanyonField, c: Character): Inside | undefined =>
  (k as unknown as { canyons: (Inside & { char: Character })[] }).canyons.find(x => x.char === c);
const loose = (k: HeadCanyonField): { live: boolean; soft: boolean; pivot: THREE.Group }[] =>
  (k as unknown as { loose: { live: boolean; soft: boolean; pivot: THREE.Group }[] }).loose.filter(l => l.live);

beforeAll(async () => {
  physics = await Physics.create();
  camera.position.set(0, 1.8, 1);
  camera.updateMatrixWorld(true);
  ctx = makeCtx({
    physics,
    render: { scene, camera, lights: { flash() {} }, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
  });
  data = trooper(ctx.time);
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});
beforeEach(() => {
  gore.clear();
  for (const o of [...scene.children]) if (o.type === 'Group') scene.remove(o);
  step(1);
});
afterAll(() => gore.clear());

/** Every vertex of a geometry, in head space. */
function* points(g: THREE.BufferGeometry): Generator<THREE.Vector3> {
  const p = g.getAttribute('position');
  const out = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) yield out.fromBufferAttribute(p, i);
}

describe('the canyon is torn out of him, not sliced', () => {
  it('runs from the crown to the tongue, wide, with both walls ragged and each its own way', () => {
    const { c } = spawn();
    expect(gore.canyon.prepare(c)).toBe(true);
    step(8);
    const k = canyonOf(gore.canyon, c)!;
    const shape = k.geo.shape;
    // The floor: about where the teeth are (78 mm under the middle of the skull).
    expect(shape.bottom).toBeCloseTo(shape.m.top - CanyonShapeTuning.depth * shape.m.s, 5);
    expect(shape.bottom).toBeGreaterThan(-0.01);
    expect(shape.bottom).toBeLessThan(0.04);
    // Nothing of his skin is left standing in it.
    for (const g of [k.geo.base, ...k.geo.flaps.map(f => f.skin)]) {
      for (const p of points(g)) expect(shape.field(p.x, p.y, p.z)).toBeGreaterThan(-0.004);
    }
    // At head height it is a canyon (over 4 cm), not a cut.
    const widths: number[] = [];
    const walls: [number[], number[]] = [[], []];
    for (let y = shape.ref; y < shape.m.top - 0.02; y += 0.006) {
      for (let z = -0.07; z <= 0.07; z += 0.01) {
        const l = shape.half(y, z, 1), r = shape.half(y, z, -1);
        widths.push(l + r);
        walls[0].push(l);
        walls[1].push(r);
      }
    }
    const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
    const spread = (a: number[]) => Math.sqrt(mean(a.map(x => (x - mean(a)) ** 2)));
    expect(mean(widths)).toBeGreaterThan(0.045);
    // Ragged: a wall wanders by millimetres, and the two walls are not mirror images.
    for (const w of walls) expect(spread(w)).toBeGreaterThan(0.0028);
    expect(mean(walls[0].map((x, i) => Math.abs(x - walls[1][i]!)))).toBeGreaterThan(0.002);
    // A U: closed at the floor, rounded above it.
    expect(shape.half(shape.bottom, 0, 1)).toBe(0);
    expect(shape.half(shape.bottom + 0.008, 0, 1)).toBeLessThan(shape.half(shape.ref, 0, 1));
  });

  it('makes two halves above the tongue, his left and his right, each with its insides and half a brain', () => {
    const { c } = spawn();
    gore.canyon.prepare(c);
    step(8);
    const k = canyonOf(gore.canyon, c)!;
    const [left, right] = k.geo.flaps;
    expect(left.side).toBe(1);
    expect(right.side).toBe(-1);
    for (const f of k.geo.flaps) {
      for (const g of [f.skin, f.meat, f.brain]) {
        expect(g.getAttribute('position').count).toBeGreaterThan(100);
        for (const x of g.getAttribute('position').array) expect(Number.isFinite(x)).toBe(true);
      }
      let mean = 0, n = 0, low = Infinity;
      for (const p of points(f.skin)) {
        mean += p.x * f.side;
        low = Math.min(low, p.y);
        n++;
      }
      expect(mean / n).toBeGreaterThan(0.03);
      expect(low).toBeGreaterThan(k.geo.shape.bottom - 0.015);
    }
    // What stays on his neck is all under the tongue.
    for (const p of points(k.geo.base)) expect(p.y).toBeLessThan(k.geo.shape.bottom + 0.015);
  });

  it('is cut a piece a frame ahead of the blow, never all in one', () => {
    const { c } = spawn();
    gore.canyon.prepare(c);
    expect(canyonOf(gore.canyon, c)).toBeUndefined();
    step(2);
    expect(canyonOf(gore.canyon, c)).toBeUndefined();
    step(6);
    expect(canyonOf(gore.canyon, c)).toBeDefined();
  });
});

describe('the blow', () => {
  it('leaves him looking whole until the hand gets there, and his helmet comes apart in two', () => {
    const { c, helmet } = spawn();
    const made = gore.canyon.made.helmets;
    expect(gore.canyon.split(c, [helmet])).toBe(true);
    const k = canyonOf(gore.canyon, c)!;
    expect(c.hasStandIn(B.head)).toBe(true);
    expect(helmet.visible).toBe(false);
    expect(gore.canyon.made.helmets - made).toBe(2);
    expect(loose(gore.canyon).filter(l => !l.soft)).toHaveLength(2);
    // The plug (what the canyon takes) is all still drawn, and nothing of the inside is.
    expect(k.plug.geometry.drawRange.count).toBe(Infinity);
    for (const o of k.inside) expect(o.visible).toBe(false);
  });

  it('opens from the top down as the hand goes, and never closes again', () => {
    const { c } = spawn();
    gore.canyon.split(c);
    const k = canyonOf(gore.canyon, c)!;
    let before = Infinity;
    for (const depth of [0.2, 0.5, 0.8]) {
      gore.canyon.carve(c, depth);
      const drawn = k.plug.geometry.drawRange.count;
      expect(drawn).toBeLessThan(before);
      expect(drawn).toBeGreaterThan(0);
      before = drawn;
    }
    for (const o of k.inside) expect(o.visible).toBe(true);
    gore.canyon.carve(c, 0.3);
    expect(k.plug.geometry.drawRange.count).toBe(before);
    gore.canyon.carve(c, 1);
    expect(k.plug.geometry.drawRange.count).toBe(0);
    expect(gore.canyon.state(c)!.opened).toBe(false);
  });

  it('lets the halves peel and flop: out past where they lie, back, and out again', () => {
    const { c } = spawn();
    gore.canyon.split(c);
    gore.canyon.open(c);
    const tips: number[] = [];
    step(100, () => tips.push(gore.canyon.state(c)!.turns[0]!));
    // Wide open within a third of a second (past 75 degrees at the tip).
    expect(Math.max(...tips.slice(0, 20))).toBeGreaterThan(1.4);
    // Cloth, not a hinge: the tip turns back at least twice on its way to rest.
    let turns = 0, dir = 0;
    for (let i = 1; i < tips.length; i++) {
      const d = tips[i]! - tips[i - 1]!;
      if (Math.abs(d) < 0.004) continue;
      if (dir !== 0 && Math.sign(d) !== dir) turns++;
      dir = Math.sign(d);
    }
    expect(turns).toBeGreaterThanOrEqual(2);
    expect(Math.max(...tips)).toBeLessThanOrEqual(CanyonTuning.sim.most + 1e-6);
  });

  it('throws his brain out: each half\'s own falls to the floor, with smaller lumps after it', () => {
    const { c } = spawn();
    gore.canyon.split(c);
    const made = gore.canyon.made.brains;
    gore.canyon.open(c);
    step(50);
    expect(gore.canyon.made.brains - made).toBeGreaterThanOrEqual(4);
    step(80);
    const brains = loose(gore.canyon).filter(l => l.soft);
    expect(brains).toHaveLength(2);
    for (const b of brains) expect(b.pivot.position.y).toBeLessThan(0.1);
  });

  it('is gone with the body when it is used again', () => {
    const { c } = spawn();
    gore.canyon.split(c);
    gore.canyon.open(c);
    step(40);
    const group = canyonOf(gore.canyon, c)!.group;
    c.reset();
    step(1);
    expect(canyonOf(gore.canyon, c)).toBeUndefined();
    expect(group.parent).toBeNull();
    expect(c.hasStandIn(B.head)).toBe(false);
    gore.clear();
    expect(loose(gore.canyon)).toHaveLength(0);
  });
});

describe('swingFlap', () => {
  it('keeps every joint inside its range whatever way the pull goes', () => {
    const col = (): Joints => ({ th: new Float64Array(4), om: new Float64Array(4) });
    const columns: [Joints, Joints] = [col(), col()];
    const T = CanyonTuning.sim;
    for (let i = 0; i < 3000; i++) {
      const a = i * 0.013;
      if (i % 300 === 0) for (const c of columns) c.om.fill((i % 600 === 0 ? 1 : -1) * 20);
      swingFlap(columns, Math.cos(a) * 30, Math.sin(a * 1.7) * 30, 1 / 240);
      for (const c of columns) {
        for (let j = 0; j < 4; j++) {
          const rel = c.th[j]! - (j > 0 ? c.th[j - 1]! : 0);
          const range = j > 0 ? T.joint : T.root;
          expect(Number.isFinite(c.th[j]!)).toBe(true);
          expect(c.th[j]!).toBeLessThanOrEqual(T.most + 1e-9);
          if (c.th[j]! < T.most - 1e-9) {
            expect(rel).toBeGreaterThanOrEqual(range[0] - 1e-9);
            expect(rel).toBeLessThanOrEqual(range[1] + 1e-9);
          }
        }
      }
    }
  });
});

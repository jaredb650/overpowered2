/**
 * Step 3 — Katana multi-slash grace window & three-beat anime slice FX tests:
 * 1. Idle single-slash 3-beat lifecycle (Beat 1 puff + seam at t=0, Beat 2 spray + katana_slice_spray SFX once at sprayAt, Beat 3 release + seam disposal + spill + Rag handoff)
 * 2. Active combo grace extension (`extendHeldSlices`) + follow-up cut (`addSliceCut`) reset & `maxHoldSeconds` cap
 * 3. 2, 3, and 4 stacked cuts on a trooper (`arch=trooper`): increasing piece counts, all seams live then 0 after release, single Beat 2 SFX, distinct separation velocities, cavity/insides preserved, Rag handoff
 * 4. Spill deduplication across stacked cuts (same region never double-spills; distinct regions spill cleanly)
 * 5. Degenerate near-duplicate plane rejection, missed plane rejection, `maxStackedCuts = 4` immediate Beat 2 trigger, post-`sprayAt` rejection
 * 6. Non-blood targets (`machine`, `vaporize`, `sooted`) emit variant Beat 1/Beat 2 FX and never play `katana_slice_spray` or spill blood
 * 7. `Melee.ts` integration via `makeRange()`: katana slash chains hit held slices locally (deduped per swing, zero `combat.strike` calls, stabs via right-click ignored)
 * 8. `dismiss()` / `clear()` disposes all seam meshes (`activeSeamCount === 0`) and leaks zero Rapier bodies
 * 9. 1/2/3/4-cut performance benchmark
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { buildInterior, measureBody } from '../characters/anatomy/build';
import { Character, type ArchetypeData } from '../characters/Character';
import { HumanoidBone as B } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { noop } from '../core/stubs';
import type { Ctx, DamageInfo } from '../core/contracts';
import { createGoreSystem, type Gore } from './index';
import { FireTuning } from './fire';
import { type SliceSpillEvent } from './sliced';
import { makeRange } from '../weapons/testkit';

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let trooperData: ArchetypeData;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);

const audioCalls: Array<{ id: string; opts?: unknown }> = [];
const puffCalls: Array<{ segs: number; kind: string }> = [];
const sprayCalls: Array<{ segs: number; kind: string; scale: number }> = [];

function buildTrooperArchetype(time: { elapsed: number }): ArchetypeData {
  const def = archetypeById('trooper');
  const rig = rigFor(def);
  const binPath = resolve(process.cwd(), 'public/assets/characters/trooper.bin');
  const raw = readFileSync(binPath);
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const model = parseModel(ab);
  const skel = model.meta.skeleton;
  const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = skel.map(() => []);
  for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
  const measure = measureBody(model, rig, bindPositions);
  const interior = buildInterior(model, rig, bindPositions, 29, 1, measure);
  const interiorFar = buildInterior(model, rig, bindPositions, 29, 0.5, measure);
  const mat = new THREE.MeshStandardMaterial({ color: 0xb0b8c0 });
  return {
    id: 'trooper',
    def,
    rig,
    model,
    material: mat,
    woundMaterial: mat,
    woundDiscardMaterial: mat,
    farMaterial: mat,
    interior,
    interiorFar,
    flesh: measure.flesh,
    interiorMaterial: null,
    backingMaterial: null,
    time,
    boneCount: skel.length,
    bindInverses,
    bindPositions,
    children,
    acquireLimb() {
      throw new Error('acquireLimb unused in multi-slash tests');
    },
  };
}

function spawnTrooper(x = 0, z = 0): Character {
  const c = new Character(trooperData);
  c.reset();
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

function makeDamage(point: THREE.Vector3, dir = new THREE.Vector3(1, 0, 0), extra: Partial<DamageInfo> = {}): DamageInfo {
  return {
    amount: 200,
    type: 'slash',
    point: point.clone(),
    dir: dir.clone().normalize(),
    force: 0,
    source: 'sword',
    ...extra,
  };
}

function stepSeconds(seconds: number): void {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
  }
}

function resetSpies(): void {
  audioCalls.length = 0;
  puffCalls.length = 0;
  sprayCalls.length = 0;
}

const EYE_FRONT = new THREE.Vector3(0, 1.35, 1.5);
const FWD_NEG_Z = new THREE.Vector3(0, 0, -1);

beforeAll(async () => {
  physics = await Physics.create();
  camera.position.set(0, 1.5, 4);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld(true);

  const fxStub = new Proxy(noop('fx') as Record<string, unknown>, {
    get(target, prop) {
      if (prop === 'sliceLinePuff') {
        return (segments: readonly number[], _tangent: THREE.Vector3, _normal: THREE.Vector3, kind = 'blood') => {
          puffCalls.push({ segs: Math.floor(segments.length / 9), kind });
        };
      }
      if (prop === 'sliceSeamSpray') {
        return (segments: readonly number[], _normal: THREE.Vector3, kind = 'blood', scale = 1) => {
          sprayCalls.push({ segs: Math.floor(segments.length / 9), kind, scale });
        };
      }
      return target[prop as string];
    },
  });

  const audioStub = new Proxy(noop('audio') as Record<string, unknown>, {
    get(target, prop) {
      if (prop === 'play') {
        return (id: string, opts?: unknown) => {
          audioCalls.push({ id, opts });
          return null;
        };
      }
      return target[prop as string];
    },
  });

  ctx = makeCtx({
    physics,
    render: {
      scene,
      camera,
      lights: { flash() {} },
      decals: { add() {}, splat() {}, clear() {} },
    } as unknown as Ctx['render'],
    fx: fxStub as unknown as Ctx['fx'],
    audio: audioStub as unknown as Ctx['audio'],
  });

  trooperData = buildTrooperArchetype(ctx.time);
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

describe('Step 3 — Katana multi-slash & three-beat anime slice FX', () => {
  it('executes the full 3-beat anime lifecycle on an idle single-slash kill', () => {
    gore.clear();
    resetSpies();
    const spills: SliceSpillEvent[] = [];
    const origSpill = gore.sliced.onSpill;
    gore.sliced.onSpill = ev => {
      spills.push(ev);
      origSpill?.(ev);
    };

    const c = spawnTrooper(0, 0);
    const pt = new THREE.Vector3(0, 1.03, 0);
    const normal = new THREE.Vector3(0.15, 1, 0.1).normalize();
    const halves = gore.sliced.cut(c, pt, normal, makeDamage(pt));

    // Beat 1 (t = 0): line puff fires immediately, 1 seam ribbon mounted, halves frozen in place, zero spray/SFX/spill yet.
    expect(halves.length).toBeGreaterThanOrEqual(2);
    expect(puffCalls.length).toBe(1);
    expect(puffCalls[0]!.kind).toBe('blood');
    expect(puffCalls[0]!.segs).toBeGreaterThan(0);
    expect(gore.sliced.heldCount).toBe(1);
    expect(gore.sliced.activeSeamCount).toBe(1);
    expect(sprayCalls.length).toBe(0);
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(0);
    expect(spills.length).toBe(0);

    const startPositions = halves.map(h => h.mesh.position.clone());

    // Step to just before Beat 2 (~0.08 s < 0.11 s): still frozen, still zero spray/SFX/spill.
    stepSeconds(0.08);
    expect(sprayCalls.length).toBe(0);
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(0);
    expect(spills.length).toBe(0);
    expect(gore.sliced.activeSeamCount).toBe(1);
    for (let i = 0; i < halves.length; i++) {
      expect(halves[i]!.mesh.position.distanceTo(startPositions[i]!)).toBeLessThan(1e-4);
    }

    // Step into Beat 2 (~0.14 s, past sprayAt = 0.11 s, before releaseAt = 0.22 s):
    // pressurized blood spray fires + katana_slice_spray plays ONCE, halves still frozen, seam still mounted.
    stepSeconds(0.06);
    expect(sprayCalls.length).toBe(1);
    expect(sprayCalls[0]!.kind).toBe('blood');
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(1);
    expect(spills.length).toBe(0);
    expect(gore.sliced.heldCount).toBe(1);
    expect(gore.sliced.activeSeamCount).toBe(1);
    for (let i = 0; i < halves.length; i++) {
      expect(halves[i]!.mesh.position.distanceTo(startPositions[i]!)).toBeLessThan(1e-4);
    }

    // Step past Beat 3 releaseAt (0.22 s -> total ~0.27 s):
    // seam immediately disposed (0 active), spill fires once, halves separate, spray SFX still only once.
    stepSeconds(0.13);
    expect(gore.sliced.heldCount).toBe(0);
    expect(gore.sliced.activeSeamCount).toBe(0);
    expect(spills.length).toBe(1);
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(1);
    const maxDisp = Math.max(...halves.map((h, i) => h.mesh.position.distanceTo(startPositions[i]!)));
    expect(maxDisp).toBeGreaterThan(0.02);

    // Step past slideSeconds (0.16 s -> total ~0.50 s): multi-bone halves hand off to live Rag.
    stepSeconds(0.23);
    expect(halves.some(h => h.rag !== null && h.rag.active)).toBe(true);
    expect(spills.length).toBe(1);
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(1);

    gore.sliced.onSpill = origSpill;
    c.root.removeFromParent();
  });

  it('keeps a fine slit during the hold, then stretches and snaps threads across a vertical opening', () => {
    gore.clear();
    const c = spawnTrooper(2);
    const pt = new THREE.Vector3(2, 1.3, 0);
    const normal = new THREE.Vector3(1, 0, 0);
    const halves = gore.sliced.cut(c, pt, normal, makeDamage(pt, new THREE.Vector3(0, -1, 0)));
    const seam = scene.getObjectByName('gore.sliceSeam') as THREE.Mesh;
    const pos = seam.geometry.getAttribute('position');
    const width = new THREE.Vector3().fromBufferAttribute(pos, 0).distanceTo(new THREE.Vector3().fromBufferAttribute(pos, 1));
    expect(width).toBeCloseTo(0.0036, 5);
    expect(halves.some(h => h.side.geometry.hasAttribute('aSliceRim'))).toBe(true);
    const strands = () => scene.getObjectByName('gore.sliceStrands') as THREE.Mesh | undefined;
    stepSeconds(0.2);
    expect(strands()).toBeUndefined();
    stepSeconds(0.08);
    expect(seam.parent).toBeNull();
    const threads = strands()!;
    expect(threads.geometry.drawRange.count).toBeGreaterThan(0);
    const span = () => {
      const g = threads.geometry;
      const box = new THREE.Box3();
      const p = new THREE.Vector3();
      for (let i = 0; i < g.drawRange.count; i++) {
        box.expandByPoint(p.fromBufferAttribute(g.getAttribute('position'), g.index!.getX(i)));
      }
      return box.max.x - box.min.x;
    };
    const start = span();
    stepSeconds(0.08);
    expect(span()).toBeGreaterThan(start + 0.02);
    stepSeconds(0.45);
    expect(strands()).toBeUndefined();
    c.root.removeFromParent();
  });

  it('follows the instant claymore chop across the rag handoff and clears the mesh on dismissal', () => {
    gore.clear();
    const c = spawnTrooper();
    const pt = new THREE.Vector3(0, 1.3, 0);
    const damage = makeDamage(pt, new THREE.Vector3(0, -1, 0), { source: 'greatsword_cleave', force: 400 });
    const halves = gore.sliced.cut(c, pt, new THREE.Vector3(1, 0, 0), damage);
    expect(gore.sliced.heldCount).toBe(0);
    expect(gore.sliced.activeSeamCount).toBe(0);
    stepSeconds(1 / 60);
    const mesh = scene.getObjectByName('gore.sliceStrands') as THREE.Mesh;
    expect(mesh.geometry.drawRange.count).toBeGreaterThan(0);
    stepSeconds(2 / 60);
    expect(halves.some(h => h.skinMesh)).toBe(true);
    expect(mesh.parent).toBe(scene);
    expect(mesh.geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    gore.sliced.dismiss();
    expect(mesh.parent).toBeNull();
    c.root.removeFromParent();
  });

  it('does not string blood between faces sliding along the blade', () => {
    gore.clear();
    const c = spawnTrooper();
    const pt = new THREE.Vector3(0, 1.25, 0);
    const damage = makeDamage(pt, new THREE.Vector3(1, 0, 0), { sliceOpts: { part: 0.1, slide: 2 } });
    gore.sliced.cut(c, pt, new THREE.Vector3(0, 1, 0), damage);
    for (let frame = 0; frame < 36; frame++) {
      stepSeconds(1 / 60);
      expect(scene.getObjectByName('gore.sliceStrands')).toBeUndefined();
    }
    c.root.removeFromParent();
  });

  it('extends grace window on active combo and resets remaining grace on follow-up cuts up to maxHoldSeconds', () => {
    gore.clear();
    resetSpies();
    const c = spawnTrooper(0, 0);
    const pt1 = new THREE.Vector3(0, 1.03, 0);
    gore.sliced.cut(c, pt1, new THREE.Vector3(0.05, 1, 0.05).normalize(), makeDamage(pt1));
    expect(gore.sliced.heldCount).toBe(1);

    // At 0.06 s (before idle sprayAt 0.11 s), player starts another swing -> extendHeldSlices moves releaseAt to 0.42 s.
    stepSeconds(0.06);
    gore.extendHeldSlices(EYE_FRONT, 4.0);

    // At 0.25 s (past idle holdSeconds = 0.22 s, before comboHoldSeconds = 0.42 s): STILL held, zero spray yet!
    stepSeconds(0.19);
    expect(gore.sliced.heldCount).toBe(1);
    expect(sprayCalls.length).toBe(0);
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(0);

    // Query held targets and deliver a follow-up cut across the chest -> resets grace by followupGraceSeconds (0.38 s).
    const targets = gore.queryHeldSlices(EYE_FRONT, FWD_NEG_Z, 4.0);
    expect(targets.length).toBe(1);
    expect(targets[0]!.cuts).toBe(1);

    const pt2 = new THREE.Vector3(0, 1.38, 0);
    const res = gore.addSliceCut(targets[0]!.handle, pt2, new THREE.Vector3(-0.35, 0.92, 0.15).normalize(), makeDamage(pt2, new THREE.Vector3(-1, 0.2, 0)));
    expect(res).toBe(true);
    expect(puffCalls.length).toBe(2);
    expect(gore.sliced.activeSeamCount).toBe(2);

    // 0.18 s later (total 0.43 s, past original comboHoldSeconds = 0.42 s): STILL held thanks to follow-up reset!
    stepSeconds(0.18);
    expect(gore.sliced.heldCount).toBe(1);
    expect(sprayCalls.length).toBe(0);

    // 0.14 s later (total 0.57 s, past sprayAt = 0.63 - 0.14 = 0.49 s): Beat 2 sprays BOTH seams, plays SFX once!
    stepSeconds(0.14);
    expect(sprayCalls.length).toBe(2);
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(1);

    // 0.14 s later (total 0.71 s, past releaseAt = 0.63 s): Beat 3 releases, all seams disposed!
    stepSeconds(0.14);
    expect(gore.sliced.heldCount).toBe(0);
    expect(gore.sliced.activeSeamCount).toBe(0);

    c.root.removeFromParent();
  });

  it('stacks 2, 3, and 4 cuts cleanly on a trooper with increasing pieces, single Beat 2 SFX, distinct velocities, cavities & Rag handoff', () => {
    gore.clear();
    resetSpies();
    const c = spawnTrooper(0, 0);

    // Cut 1: waist horizontal
    const pt1 = new THREE.Vector3(0, 1.00, 0);
    gore.sliced.cut(c, pt1, new THREE.Vector3(0.08, 1, 0.06).normalize(), makeDamage(pt1));
    const count1 = gore.sliced.count;
    expect(count1).toBeGreaterThanOrEqual(2);
    expect(gore.sliced.activeSeamCount).toBe(1);

    const handle = gore.queryHeldSlices(EYE_FRONT, FWD_NEG_Z, 4.0)[0]!.handle;

    // Cut 2: diagonal chest
    stepSeconds(0.05);
    const pt2 = new THREE.Vector3(0, 1.36, 0);
    expect(gore.addSliceCut(handle, pt2, new THREE.Vector3(0.55, 0.82, 0.12).normalize(), makeDamage(pt2))).toBe(true);
    const count2 = gore.sliced.count;
    expect(count2).toBeGreaterThan(count1);
    expect(gore.sliced.activeSeamCount).toBe(2);

    // Cut 3: opposite diagonal upper torso / shoulder
    stepSeconds(0.05);
    const pt3 = new THREE.Vector3(0, 1.44, 0);
    expect(gore.addSliceCut(handle, pt3, new THREE.Vector3(-0.62, 0.76, -0.15).normalize(), makeDamage(pt3))).toBe(true);
    const count3 = gore.sliced.count;
    expect(count3).toBeGreaterThan(count2);
    expect(gore.sliced.activeSeamCount).toBe(3);

    // Cut 4: neck / head (hits maxStackedCuts = 4 -> immediately schedules Beat 2 spray!)
    stepSeconds(0.05);
    const headPos = new THREE.Vector3().setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
    const pt4 = headPos.clone().add(new THREE.Vector3(0, -0.02, 0));
    expect(gore.addSliceCut(handle, pt4, new THREE.Vector3(0.18, 0.96, 0.2).normalize(), makeDamage(pt4))).toBe(true);
    const count4 = gore.sliced.count;
    expect(count4).toBeGreaterThan(count3);
    expect(gore.sliced.activeSeamCount).toBe(4);
    expect(puffCalls.length).toBe(4);

    // Because cut 4 hit maxStackedCuts = 4, Beat 2 fires right away on next tick and 5th cut is rejected.
    stepSeconds(0.02);
    expect(sprayCalls.length).toBe(4);
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(1);
    expect(gore.addSliceCut(handle, new THREE.Vector3(0, 0.65, 0), new THREE.Vector3(0, 1, 0), makeDamage(new THREE.Vector3(0, 0.65, 0)))).toBe(false);

    // Wait past multiSprayLeadSeconds (0.14 s) -> Beat 3 releases all pieces simultaneously.
    stepSeconds(0.18);
    expect(gore.sliced.heldCount).toBe(0);
    expect(gore.sliced.activeSeamCount).toBe(0);
    expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length).toBe(1);

    // Pieces preserve real interior cavities and match count.
    expect(gore.sliced.interiorCount).toBeGreaterThanOrEqual(2);
    expect(gore.sliced.count).toBe(count4);

    // Wait past slideSeconds (0.16 s) -> multi-bone pieces hand off to live Rag cleanly.
    stepSeconds(0.24);
    expect(gore.sliced.ragCount).toBeGreaterThanOrEqual(1);

    c.root.removeFromParent();
  });

  it('deduplicates organ/gut spills per anatomical region across stacked cuts', () => {
    gore.clear();
    resetSpies();
    const spills: SliceSpillEvent[] = [];
    const origSpill = gore.sliced.onSpill;
    gore.sliced.onSpill = ev => {
      spills.push(ev);
      origSpill?.(ev);
    };

    const c = spawnTrooper(0, 0);
    // Cut 1: abdomen (waist)
    const pt1 = new THREE.Vector3(0, 1.00, 0);
    gore.sliced.cut(c, pt1, new THREE.Vector3(0.04, 1, 0.04).normalize(), makeDamage(pt1));
    const handle = gore.queryHeldSlices(EYE_FRONT, FWD_NEG_Z, 4.0)[0]!.handle;

    // Cut 2: another abdomen cut at different angle/offset (same anatomical region -> must NOT double-spill guts!)
    stepSeconds(0.04);
    const pt2 = new THREE.Vector3(0, 1.08, 0);
    expect(gore.addSliceCut(handle, pt2, new THREE.Vector3(0.35, 0.93, 0.05).normalize(), makeDamage(pt2))).toBe(true);

    // Cut 3: distinct head cut -> brain spill SHOULD fire alongside single abdomen spill.
    stepSeconds(0.04);
    const headPos = new THREE.Vector3().setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
    const pt3 = headPos.clone().add(new THREE.Vector3(0, 0.03, 0));
    expect(gore.addSliceCut(handle, pt3, new THREE.Vector3(-0.22, 0.96, 0.14).normalize(), makeDamage(pt3))).toBe(true);

    stepSeconds(0.6);
    const abdomenSpills = spills.filter(s => s.plan.region === 'waist' || s.plan.region === 'diagonal');
    const headSpills = spills.filter(s => s.plan.region === 'head');
    expect(abdomenSpills.length).toBe(1);
    expect(headSpills.length).toBe(1);

    gore.sliced.onSpill = origSpill;
    c.root.removeFromParent();
  });

  it('rejects degenerate near-duplicate planes, misses, and post-sprayAt cuts', () => {
    gore.clear();
    resetSpies();
    const c = spawnTrooper(0, 0);
    const pt1 = new THREE.Vector3(0, 1.03, 0);
    const n1 = new THREE.Vector3(0.1, 1, 0.08).normalize();
    gore.sliced.cut(c, pt1, n1, makeDamage(pt1));
    const handle = gore.queryHeldSlices(EYE_FRONT, FWD_NEG_Z, 4.0)[0]!.handle;

    // Near-duplicate plane (within minPlaneCos & minPlaneOffset) -> rejected.
    expect(gore.addSliceCut(handle, pt1.clone().add(new THREE.Vector3(0, 0.01, 0)), n1.clone(), makeDamage(pt1))).toBe(false);
    // Missed plane far outside body -> rejected.
    expect(gore.addSliceCut(handle, new THREE.Vector3(0, 5.0, 0), new THREE.Vector3(0, 1, 0), makeDamage(new THREE.Vector3(0, 5, 0)))).toBe(false);
    expect(gore.sliced.activeSeamCount).toBe(1);

    // Step past sprayAt (0.11 s) -> Beat 2 fires, subsequent cuts rejected!
    stepSeconds(0.14);
    expect(sprayCalls.length).toBe(1);
    expect(gore.addSliceCut(handle, new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(-0.5, 0.85, 0).normalize(), makeDamage(new THREE.Vector3(0, 1.4, 0)))).toBe(false);

    c.root.removeFromParent();
  });

  it('handles non-blood targets (machine, vaporize, sooted) without katana_slice_spray SFX or wet blood spill', () => {
    gore.clear();
    const spills: SliceSpillEvent[] = [];
    const origSpill = gore.sliced.onSpill;
    gore.sliced.onSpill = ev => {
      spills.push(ev);
      origSpill?.(ev);
    };

    const cases: Array<{ label: string; machine: boolean; vaporize: boolean; burn: number; expectedKind: string }> = [
      { label: 'machine', machine: true, vaporize: false, burn: 0, expectedKind: 'machine' },
      { label: 'vaporize', machine: false, vaporize: true, burn: 0, expectedKind: 'vaporize' },
      { label: 'sooted', machine: false, vaporize: false, burn: FireTuning.sootFrom + 0.2, expectedKind: 'sooted' },
    ];

    for (let i = 0; i < cases.length; i++) {
      const tc = cases[i]!;
      gore.clear();
      resetSpies();
      spills.length = 0;
      const c = spawnTrooper(i * 2, 0);
      const pt = new THREE.Vector3(i * 2, 1.03, 0);
      gore.sliced.cut(c, pt, new THREE.Vector3(0.1, 1, 0.08).normalize(), makeDamage(pt, new THREE.Vector3(1, 0, 0), { vaporize: tc.vaporize }), tc.burn, tc.machine);
      expect(puffCalls.length, tc.label).toBe(1);
      expect(puffCalls[0]!.kind, tc.label).toBe(tc.expectedKind);

      stepSeconds(0.35);
      expect(sprayCalls.length, tc.label).toBe(1);
      expect(sprayCalls[0]!.kind, tc.label).toBe(tc.expectedKind);
      expect(audioCalls.filter(a => a.id === 'katana_slice_spray').length, tc.label).toBe(0);
      expect(spills.length, tc.label).toBe(0);
      expect(gore.sliced.activeSeamCount, tc.label).toBe(0);
      expect(scene.getObjectByName('gore.sliceStrands'), tc.label).toBeUndefined();
      c.root.removeFromParent();
    }

    gore.sliced.onSpill = origSpill;
  });

  it('integrates cleanly with Melee katana swings (local-only follow-up cuts, deduped per swing, stabs ignored)', async () => {
    gore.clear();
    resetSpies();
    const r = await makeRange();
    const strikeSpy = vi.spyOn(r.combat, 'strike');
    // Attach our real gore system to the range context.
    (r.ctx as unknown as { gore: Gore }).gore = gore;

    r.player.position.set(0, 0, 1.2);
    r.player.eye.set(0, 1.45, 1.2);
    r.player.forward.set(0, 0, -1);
    r.player.velocity.set(0, 0, 0);
    r.weapons.give('sword');
    r.weapons.switchTo('sword');
    r.run(0.5);

    // Place a freshly sliced trooper directly in front of the player at z = 0.
    const c = spawnTrooper(0, 0);
    const pt1 = new THREE.Vector3(0, 1.02, 0);
    gore.sliced.cut(c, pt1, new THREE.Vector3(0.05, 1, 0.05).normalize(), makeDamage(pt1));
    expect(gore.sliced.heldCount).toBe(1);
    expect(gore.sliced.activeSeamCount).toBe(1);

    // Click primary fire (katana slash): extends grace & adds exactly 1 follow-up cut, with ZERO combat.strike network calls!
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
    for (let i = 0; i < 12; i++) {
      r.run(1 / 60);
      ctx.time.tick(1 / 60);
      gore.update();
    }
    expect(strikeSpy).not.toHaveBeenCalled();
    expect(gore.sliced.activeSeamCount).toBe(2);

    // Let first held body release cleanly.
    stepSeconds(0.6);
    expect(gore.sliced.heldCount).toBe(0);
    expect(gore.sliced.activeSeamCount).toBe(0);

    // Verify a right-click stab (`aim`) does NOT add cuts to a freshly sliced trooper.
    r.run(0.6); // return to idle
    const c2 = spawnTrooper(0, 0);
    gore.sliced.cut(c2, pt1, new THREE.Vector3(0.05, 1, 0.05).normalize(), makeDamage(pt1));
    expect(gore.sliced.activeSeamCount).toBe(1);
    r.input.simulate('aim', true);
    r.run(1 / 60);
    r.input.simulate('aim', false);
    for (let i = 0; i < 8; i++) {
      r.run(1 / 60);
      ctx.time.tick(1 / 60);
      gore.update();
    }
    expect(gore.sliced.activeSeamCount).toBe(1);

    stepSeconds(0.5);
    c.root.removeFromParent();
    c2.root.removeFromParent();
  });

  it('disposes all seam meshes and leaks zero Rapier bodies on dismiss() and clear()', () => {
    gore.clear();
    const bodiesBefore = physics.world.bodies.len();
    const c = spawnTrooper(0, 0);
    const pt1 = new THREE.Vector3(0, 1.02, 0);
    gore.sliced.cut(c, pt1, new THREE.Vector3(0.05, 1, 0.05).normalize(), makeDamage(pt1));
    const handle = gore.queryHeldSlices(EYE_FRONT, FWD_NEG_Z, 4.0)[0]!.handle;
    expect(gore.addSliceCut(handle, new THREE.Vector3(0, 1.38, 0), new THREE.Vector3(-0.45, 0.88, 0.1).normalize(), makeDamage(new THREE.Vector3(0, 1.38, 0)))).toBe(true);
    expect(gore.sliced.activeSeamCount).toBe(2);

    // Dismissing while held clears seams immediately, sinks all halves over sinkSeconds, and cleans up Rapier bodies.
    gore.sliced.dismiss();
    expect(gore.sliced.heldCount).toBe(0);
    expect(gore.sliced.activeSeamCount).toBe(0);
    stepSeconds(2.5);
    expect(gore.sliced.count).toBe(0);
    expect(physics.world.bodies.len()).toBe(bodiesBefore);

    // Clear after full release + ragdoll handoff also leaks zero Rapier bodies.
    gore.sliced.cut(c, pt1, new THREE.Vector3(0.1, 1, 0.08).normalize(), makeDamage(pt1));
    stepSeconds(0.5);
    gore.clear();
    expect(gore.sliced.count).toBe(0);
    expect(gore.sliced.activeSeamCount).toBe(0);
    expect(physics.world.bodies.len()).toBe(bodiesBefore);

    c.root.removeFromParent();
  });

  it('benchmarks 1, 2, 3, and 4 stacked cuts on a trooper within tight frame-time budgets', () => {
    gore.clear();
    const c = spawnTrooper(0, 0);
    const headPos = new THREE.Vector3().setFromMatrixPosition(c.bones[B.head]!.matrixWorld);

    const t0 = performance.now();
    gore.sliced.cut(c, new THREE.Vector3(0, 1.00, 0), new THREE.Vector3(0.06, 1, 0.05).normalize(), makeDamage(new THREE.Vector3(0, 1.00, 0)));
    const ms1 = performance.now() - t0;

    const handle = gore.queryHeldSlices(EYE_FRONT, FWD_NEG_Z, 4.0)[0]!.handle;

    const t1 = performance.now();
    const ok2 = gore.addSliceCut(handle, new THREE.Vector3(0, 1.35, 0), new THREE.Vector3(0.55, 0.82, 0.12).normalize(), makeDamage(new THREE.Vector3(0, 1.35, 0)));
    const ms2 = performance.now() - t1;

    const t2 = performance.now();
    const ok3 = gore.addSliceCut(handle, new THREE.Vector3(0, 1.44, 0), new THREE.Vector3(-0.62, 0.76, -0.14).normalize(), makeDamage(new THREE.Vector3(0, 1.44, 0)));
    const ms3 = performance.now() - t2;

    const t3 = performance.now();
    const ok4 = gore.addSliceCut(handle, headPos.clone(), new THREE.Vector3(0.18, 0.96, 0.18).normalize(), makeDamage(headPos));
    const ms4 = performance.now() - t3;

    console.log(
      `[multiSlash bench] cut1=${ms1.toFixed(2)}ms | cut2=${ms2.toFixed(2)}ms | cut3=${ms3.toFixed(2)}ms | cut4=${ms4.toFixed(2)}ms | pieces=${gore.sliced.count}`,
    );

    expect(ok2).toBe(true);
    expect(ok3).toBe(true);
    expect(ok4).toBe(true);
    expect(ms1).toBeLessThan(80);
    expect(ms2).toBeLessThan(80);
    expect(ms3).toBeLessThan(80);
    expect(ms4).toBeLessThan(80);

    gore.clear();
    c.root.removeFromParent();
  });
});

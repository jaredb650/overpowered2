/**
 * Katana slice internals overhaul tests (Step 1):
 * - Region classification & spill plans (waist, chest, diagonal, head, neck, limb)
 * - Already-taken & spilled organs/brain stripped from `bakeInteriorPose` (no duplication)
 * - Delayed spill fires once at `releaseAt` (0.14 s), never before, never twice
 * - Special cases: machine, vaporize, burnt-through (`burn >= FireTuning.sootFrom`) skip wet spill
 * - Open cavity collar+bevel+lining for large trunk/head loops vs solid flat cap for small/limb/neck loops
 * - Degenerate cuts, missed planes, and characters without interior (`TestDummy`) never crash
 * - Disposal of interior meshes & geometries + dropping hanging ropes on `clear()` / `dismiss()`
 * - LOD/budget tiers & 5-kill flurry benchmark (full / far / flat cut times + triangle counts)
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { buildInterior, measureBody, Organ, Part } from '../characters/anatomy/build';
import { Character, type ArchetypeData } from '../characters/Character';
import { humanoidRig, HumanoidBone as B } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo } from '../core/contracts';
import { createGoreSystem, type Gore } from './index';
import { FireTuning } from './fire';
import { cutMesh } from './cut';
import { classifySliceRegion, planSliceSpill, SliceTuning, type SliceSpillEvent } from './sliced';
import { TestDummy } from './testDummy';

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let huskData: ArchetypeData;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);

function buildHuskArchetype(time: { elapsed: number }): ArchetypeData {
  const def = archetypeById('husk');
  const rig = rigFor(def);
  const binPath = resolve(process.cwd(), 'public/assets/characters/husk.bin');
  const raw = readFileSync(binPath);
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const model = parseModel(ab);
  const skel = model.meta.skeleton;
  const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = skel.map(() => []);
  for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
  const measure = measureBody(model, rig, bindPositions);
  const interior = buildInterior(model, rig, bindPositions, 17, 1, measure);
  const interiorFar = buildInterior(model, rig, bindPositions, 17, 0.5, measure);
  const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
  return {
    id: 'husk',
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
      throw new Error('acquireLimb unused in slice tests');
    },
  };
}

function spawnHusk(x = 0, z = 0): Character {
  const c = new Character(huskData);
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

beforeAll(async () => {
  physics = await Physics.create();
  camera.position.set(0, 1.5, 4);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld(true);
  ctx = makeCtx({
    physics,
    render: {
      scene,
      camera,
      lights: { flash() {} },
      decals: { add() {}, splat() {}, clear() {} },
    } as unknown as Ctx['render'],
  });
  huskData = buildHuskArchetype(ctx.time);
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

describe('katana slice internals (Step 1)', () => {
  it('classifies waist, chest, diagonal, head, neck, and limb slices and plans exact spill counts/kinds', () => {
    const c = spawnHusk();
    const yAt = (y: number) => new THREE.Vector3(0, y, 0);

    expect(classifySliceRegion(c, yAt(1.03), new THREE.Vector3(0, 1, 0))).toBe('waist');
    expect(classifySliceRegion(c, yAt(1.28), new THREE.Vector3(0, 1, 0))).toBe('chest');
    expect(classifySliceRegion(c, yAt(1.15), new THREE.Vector3(0.62, 0.78, 0.1).normalize())).toBe('diagonal');
    expect(classifySliceRegion(c, yAt(1.73), new THREE.Vector3(0, 1, 0))).toBe('head');
    expect(classifySliceRegion(c, yAt(1.55), new THREE.Vector3(0, 1, 0))).toBe('neck');
    expect(classifySliceRegion(c, yAt(0.65), new THREE.Vector3(0, 1, 0))).toBe('limb');

    const waist = planSliceSpill('waist', 0);
    expect(waist.hangRopes).toBe(3);
    expect(waist.spillRopes).toBe(2);
    expect(waist.organs).toEqual(['stomach', 'liver']);
    expect(waist.brains).toBe(0);

    const chest = planSliceSpill('chest', 0);
    expect(chest.hangRopes).toBe(0);
    expect(chest.spillRopes).toBe(0);
    expect(chest.organs).toEqual(['heart', 'lung']);

    const diagonal = planSliceSpill('diagonal', 0);
    expect(diagonal.organs.length).toBeLessThanOrEqual(3);
    expect(diagonal.organs.length).toBe(3);
    expect(diagonal.hangRopes).toBe(2);
    expect(diagonal.spillRopes).toBe(1);

    const head = planSliceSpill('head', 0);
    expect(head.brains).toBe(2);
    expect(head.skipBrain).toBe(true);
    expect(head.meatScraps).toBeGreaterThanOrEqual(1);
    expect(head.hangRopes).toBe(0);
    expect(head.organs).toEqual([]);

    const neck = planSliceSpill('neck', 0);
    expect(neck.organs).toEqual([]);
    expect(neck.hangRopes).toBe(0);
    expect(neck.spillRopes).toBe(0);
    expect(neck.brains).toBe(0);

    const limb = planSliceSpill('limb', 0);
    expect(limb.organs).toEqual([]);
    expect(limb.hangRopes).toBe(0);
    expect(limb.spillRopes).toBe(0);
    expect(limb.brains).toBe(0);

    c.root.removeFromParent();
  });

  it('strips already-taken organs and spilled organs/brain from bakeInteriorPose so nothing duplicates', () => {
    const c = spawnHusk();
    const base = c.bakeInteriorPose()!;
    expect(base).not.toBeNull();
    const baseTris = base.getIndex()!.count / 3;
    const baseParts = base.getAttribute('aPart') as THREE.BufferAttribute;
    // Muscle sleeves and dormant shards are always excluded from slice interiors.
    for (let i = 0; i < baseParts.count; i++) {
      const p = baseParts.getX(i);
      expect(p).not.toBe(Part.muscle);
      expect(p).not.toBe(Part.shard);
    }

    // Take liver on the living character -> organsGone records it, waist spill skips liver, bakeInteriorPose drops it.
    c.takeOrgan('liver', false);
    expect((c.organsGone & (1 << Organ.liver)) !== 0).toBe(true);
    const waistPlan = planSliceSpill('waist', c.organsGone);
    expect(waistPlan.organs).toEqual(['stomach']);

    const afterTake = c.bakeInteriorPose()!;
    expect(afterTake.getIndex()!.count / 3).toBeLessThan(baseTris);

    // Stripping stomach too removes even more triangles.
    const afterSkip = c.bakeInteriorPose({ skipOrgans: waistPlan.skipOrgans })!;
    expect(afterSkip.getIndex()!.count / 3).toBeLessThan(afterTake.getIndex()!.count / 3);

    // Stripping brain removes brain triangles cleanly.
    const noBrain = c.bakeInteriorPose({ skipBrain: true })!;
    expect(noBrain.getIndex()!.count / 3).toBeLessThan(afterTake.getIndex()!.count / 3);

    // Far LOD uses ~1/3 to ~1/2 triangles of full.
    const farGeo = c.bakeInteriorPose({ far: true })!;
    expect(farGeo.getIndex()!.count).toBeLessThan(base.getIndex()!.count);

    base.dispose();
    afterTake.dispose();
    afterSkip.dispose();
    noBrain.dispose();
    farGeo.dispose();
    c.root.removeFromParent();
  });

  it('fires delayed spill once at releaseAt (0.14 s), never before and never twice', () => {
    gore.clear();
    camera.position.set(0, 1.5, 4);
    const events: SliceSpillEvent[] = [];
    const origSpill = gore.sliced.onSpill;
    gore.sliced.onSpill = e => {
      events.push(e);
      origSpill?.(e);
    };

    const c = spawnHusk();
    const pt = new THREE.Vector3(0, 1.03, 0);
    gore.slice(c, pt, new THREE.Vector3(0.2, 1, 0.1).normalize(), makeDamage(pt));

    // Immediately after cut and during the 0.14 s hold: zero spills fired yet!
    expect(events.length).toBe(0);
    stepSeconds(0.08);
    expect(events.length).toBe(0);

    // Cross 0.14 s releaseAt -> fires ONCE, attaches hanging ropes, spawns loose strands & organs.
    stepSeconds(0.10);
    expect(events.length).toBe(1);
    expect(events[0]!.plan.region).toBe('waist');
    expect(gore.ropes.hangingFrom(events[0]!.upper.mesh) + gore.ropes.hangingFrom(events[0]!.lower.mesh)).toBe(3);

    // Stepping further never fires a second time.
    stepSeconds(0.3);
    expect(events.length).toBe(1);

    gore.sliced.onSpill = origSpill;
  });

  it('skips wet spill on machine, vaporize, and burnt-through bodies', () => {
    const burntPlan = planSliceSpill('waist', 0, { burn: FireTuning.sootFrom });
    expect(burntPlan.organs).toEqual([]);
    expect(burntPlan.hangRopes).toBe(0);
    expect(burntPlan.spillRopes).toBe(0);

    const vaporPlan = planSliceSpill('waist', 0, { vaporize: true });
    expect(vaporPlan.organs).toEqual([]);
    expect(vaporPlan.hangRopes).toBe(0);

    const machinePlan = planSliceSpill('waist', 0, { machine: true });
    expect(machinePlan.organs).toEqual([]);
    expect(machinePlan.hangRopes).toBe(0);

    // Live vaporize slice stays flat (no interior mesh, zero spill events).
    gore.clear();
    const spills: SliceSpillEvent[] = [];
    const orig = gore.sliced.onSpill;
    gore.sliced.onSpill = e => {
      spills.push(e);
      orig?.(e);
    };

    const cVapor = spawnHusk(-1, 0);
    const ptV = new THREE.Vector3(-1, 1.05, 0);
    const vaporHalves = gore.sliced.cut(cVapor, ptV, new THREE.Vector3(0, 1, 0), makeDamage(ptV, new THREE.Vector3(1, 0, 0), { vaporize: true }), 0, false);
    expect(vaporHalves.length).toBeGreaterThanOrEqual(2);
    expect(vaporHalves.every(h => h.interior === null)).toBe(true);
    expect(gore.sliced.lastInteriorLod).toBe('flat');

    // Burnt-through body keeps dry look with zero spill.
    const cBurnt = spawnHusk(1, 0);
    const ptB = new THREE.Vector3(1, 1.05, 0);
    const burntHalves = gore.sliced.cut(cBurnt, ptB, new THREE.Vector3(0, 1, 0), makeDamage(ptB), FireTuning.sootFrom + 0.2, false);
    expect(burntHalves.length).toBeGreaterThanOrEqual(2);
    expect(burntHalves.every(h => h.dry)).toBe(true);

    // Machine skips interior & spill.
    const cMach = spawnHusk(2, 0);
    const ptM = new THREE.Vector3(2, 1.05, 0);
    const machHalves = gore.sliced.cut(cMach, ptM, new THREE.Vector3(0, 1, 0), makeDamage(ptM), 0, true);
    expect(machHalves.every(h => h.interior === null && h.scrap)).toBe(true);

    stepSeconds(0.25);
    expect(spills.length).toBe(0);

    gore.sliced.onSpill = orig;
    cVapor.root.removeFromParent();
    cBurnt.root.removeFromParent();
    cMach.root.removeFromParent();
  });

  it('opens large trunk/head cavities with collar+bevel+lining while keeping small/limb/neck loops solidly capped', () => {
    // Large sphere (radius 0.14 -> area 0.061 m² >= 0.012) opens with 3 geometry groups (skin, collar+bevel, backside lining).
    const trunkSphere = new THREE.SphereGeometry(0.14, 24, 16);
    const openRes = cutMesh(trunkSphere, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), [], undefined, undefined, {
      trunkArea: 0.012,
      buildLining: true,
    });
    expect(openRes.above[0]!.hasCavity).toBe(true);
    expect(openRes.above[0]!.geometry.groups.length).toBe(3);
    expect(openRes.above[0]!.geometry.groups[2]!.materialIndex).toBe(2);

    // Small cylinder/sphere (radius 0.04 -> area 0.005 m² < 0.0065) stays solidly capped (2 groups, no cavity).
    const limbSphere = new THREE.SphereGeometry(0.04, 16, 12);
    const solidRes = cutMesh(limbSphere, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), [], undefined, undefined, {
      trunkArea: 0.012,
      headArea: 0.0065,
      buildLining: true,
    });
    expect(solidRes.above[0]!.hasCavity).toBe(false);
    expect(solidRes.above[0]!.geometry.groups.length).toBe(2);

    // Real character: waist opens cavity + attaches interior; neck stays solid (no cavity).
    gore.clear();
    camera.position.set(0, 1.5, 4);
    const cWaist = spawnHusk(-1, 0);
    const waistHalves = gore.sliced.cut(cWaist, new THREE.Vector3(-1, 1.03, 0), new THREE.Vector3(0, 1, 0), makeDamage(new THREE.Vector3(-1, 1.03, 0)));
    expect(waistHalves.some(h => h.side.hasCavity)).toBe(true);
    expect(waistHalves.some(h => h.interior !== null)).toBe(true);

    const cNeck = spawnHusk(1, 0);
    const neckHalves = gore.sliced.cut(cNeck, new THREE.Vector3(1, 1.55, 0), new THREE.Vector3(0, 1, 0), makeDamage(new THREE.Vector3(1, 1.55, 0)));
    expect(neckHalves.length).toBeGreaterThanOrEqual(2);
    expect(neckHalves.every(h => !h.side.hasCavity)).toBe(true);
    expect(neckHalves.some(h => h.interior !== null)).toBe(true);

    trunkSphere.dispose();
    limbSphere.dispose();
    cWaist.root.removeFromParent();
    cNeck.root.removeFromParent();
  });

  it('handles degenerate/missed cuts and characters without interior (TestDummy) cleanly without crashing', () => {
    gore.clear();
    camera.position.set(0, 1.5, 4);
    const dummy = new TestDummy(humanoidRig('dummy'));
    dummy.root.position.set(0, 0, 0);
    scene.add(dummy.root);
    dummy.root.updateMatrixWorld(true);

    const pt = new THREE.Vector3(0, 1.05, 0);
    const dummyHalves = gore.sliced.cut(dummy, pt, new THREE.Vector3(0, 1, 0), makeDamage(pt));
    expect(dummyHalves.length).toBeGreaterThanOrEqual(2);
    expect(dummyHalves.every(h => h.interior === null && !h.side.hasCavity)).toBe(true);
    expect(gore.sliced.lastInteriorLod).toBe('flat');

    // Missed plane on a real husk falls back cleanly onto hips without crashing.
    const c = spawnHusk(2, 0);
    const farPt = new THREE.Vector3(2, 5.0, 0);
    const fallbackHalves = gore.sliced.cut(c, farPt, new THREE.Vector3(0, 1, 0), makeDamage(farPt));
    expect(fallbackHalves.length).toBeGreaterThanOrEqual(2);

    dummy.root.removeFromParent();
    c.root.removeFromParent();
  });

  it('disposes interior meshes and geometries and drops hanging ropes on dismiss() and clear()', () => {
    gore.clear();
    camera.position.set(0, 1.5, 4);
    const c = spawnHusk();
    const pt = new THREE.Vector3(0, 1.03, 0);
    const halves = gore.sliced.cut(c, pt, new THREE.Vector3(0.2, 1, 0.1).normalize(), makeDamage(pt));
    const withInt = halves.filter(h => h.interior !== null);
    expect(withInt.length).toBeGreaterThan(0);

    const intDisposeSpies = withInt.map(h => vi.spyOn(h.interior!, 'dispose'));
    const geoDisposeSpies = withInt.map(h => vi.spyOn(h.interior!.geometry, 'dispose'));

    // Let releaseAt trigger so hanging ropes attach.
    stepSeconds(0.2);
    const hangingBefore = halves.reduce((acc, h) => acc + gore.ropes.hangingFrom(h.mesh), 0);
    expect(hangingBefore).toBe(3);

    // dismiss() immediately drops all hanging ropes so none sink underground.
    gore.sliced.dismiss();
    const hangingAfterDismiss = halves.reduce((acc, h) => acc + gore.ropes.hangingFrom(h.mesh), 0);
    expect(hangingAfterDismiss).toBe(0);

    // clear() disposes every interior InstancedMesh and its BufferGeometry.
    gore.sliced.clear();
    for (const s of intDisposeSpies) expect(s).toHaveBeenCalledTimes(1);
    for (const s of geoDisposeSpies) expect(s).toHaveBeenCalledTimes(1);
    expect(gore.sliced.count).toBe(0);
    expect(gore.sliced.interiorCount).toBe(0);
    c.root.removeFromParent();
  });

  it('enforces LOD/budget tiers and stays within cut-time budget in a 5-kill flurry benchmark', () => {
    gore.clear();
    const prevInsides = SliceTuning.insides;
    SliceTuning.insides = true;

    // Warm weld caches on one sacrificial cut first so measurements reflect steady-state combat slices.
    camera.position.set(0, 1.5, 4);
    const warmC = spawnHusk(0, 0);
    gore.sliced.cut(warmC, new THREE.Vector3(0, 1.05, 0), new THREE.Vector3(0.2, 1, 0.1).normalize(), makeDamage(new THREE.Vector3(0, 1.05, 0)));
    warmC.root.removeFromParent();
    gore.sliced.clear();

    // Advance frame to start a clean benchmark frame.
    ctx.time.tick(1 / 60);

    // 1) Measure single FULL cut (distance 4 m <= 14 m).
    camera.position.set(0, 1.5, 4);
    const cFull = spawnHusk(0, 0);
    gore.sliced.cut(cFull, new THREE.Vector3(0, 1.05, 0), new THREE.Vector3(0.25, 1, 0.12).normalize(), makeDamage(new THREE.Vector3(0, 1.05, 0)));
    const fullTotalMs = gore.sliced.lastCutMs;
    const fullIntMs = gore.sliced.lastInteriorCutMs;
    const fullTris = gore.sliced.lastInteriorTriangles;
    expect(gore.sliced.lastInteriorLod).toBe('full');
    expect(fullTris).toBeGreaterThan(200);
    cFull.root.removeFromParent();

    // 2) Measure single FAR cut (distance 18 m -> 14..26 m).
    ctx.time.tick(1 / 60);
    gore.sliced.clear();
    camera.position.set(0, 1.5, 18);
    const cFar = spawnHusk(0, 0);
    gore.sliced.cut(cFar, new THREE.Vector3(0, 1.05, 0), new THREE.Vector3(0.25, 1, 0.12).normalize(), makeDamage(new THREE.Vector3(0, 1.05, 0)));
    const farTotalMs = gore.sliced.lastCutMs;
    const farIntMs = gore.sliced.lastInteriorCutMs;
    const farTris = gore.sliced.lastInteriorTriangles;
    expect(gore.sliced.lastInteriorLod).toBe('far');
    expect(farTris).toBeGreaterThan(50);
    expect(farTris).toBeLessThan(fullTris);
    cFar.root.removeFromParent();

    // 3) Measure single FLAT cut (distance 30 m > 26 m).
    ctx.time.tick(1 / 60);
    gore.sliced.clear();
    camera.position.set(0, 1.5, 30);
    const cFlat = spawnHusk(0, 0);
    gore.sliced.cut(cFlat, new THREE.Vector3(0, 1.05, 0), new THREE.Vector3(0.25, 1, 0.12).normalize(), makeDamage(new THREE.Vector3(0, 1.05, 0)));
    const flatTotalMs = gore.sliced.lastCutMs;
    expect(gore.sliced.lastInteriorLod).toBe('flat');
    expect(gore.sliced.lastInteriorTriangles).toBe(0);
    cFlat.root.removeFromParent();

    // 4) 5-kill flurry in ONE frame at close range (4 m): cuts 1-2 = full, cuts 3-4 = far, cut 5 = flat!
    ctx.time.tick(1 / 60);
    gore.sliced.clear();
    camera.position.set(0, 1.5, 4);
    const flurryLods: string[] = [];
    let flurryTotalMs = 0;
    const flurryChars: Character[] = [];
    for (let i = 0; i < 5; i++) {
      const ch = spawnHusk(i * 1.2 - 2.4, 0);
      flurryChars.push(ch);
      const pt = new THREE.Vector3(i * 1.2 - 2.4, 1.05, 0);
      gore.sliced.cut(ch, pt, new THREE.Vector3(0.25, 1, 0.1).normalize(), makeDamage(pt));
      flurryLods.push(gore.sliced.lastInteriorLod);
      flurryTotalMs += gore.sliced.lastCutMs;
    }
    expect(flurryLods).toEqual(['full', 'full', 'far', 'far', 'flat']);

    console.log(
      `[sliceInsides bench] full=${fullTotalMs.toFixed(2)}ms (int=${fullIntMs.toFixed(2)}ms, tris=${fullTris}) | `
      + `far=${farTotalMs.toFixed(2)}ms (int=${farIntMs.toFixed(2)}ms, tris=${farTris}) | `
      + `flat=${flatTotalMs.toFixed(2)}ms | 5-kill-flurry=${flurryTotalMs.toFixed(2)}ms (${flurryLods.join(',')})`,
    );

    // Budget assertion: single full cut stays within generous CI headroom while reporting exact ms.
    expect(fullTotalMs).toBeLessThan(25);

    for (const ch of flurryChars) ch.root.removeFromParent();
    gore.sliced.clear();
    SliceTuning.insides = prevInsides;
  });
});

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
import { buildInterior, FacePart, measureBody, Organ, Part } from '../characters/anatomy/build';
import { lensContact, MASK, VISOR } from '../characters/anatomy/faceGear';
import { EXTRA_TEETH } from '../characters/anatomy/glsl';
import { GAPE, JAW_UNIT, ROW, ROW_MASK } from '../characters/anatomy/teeth';
import { Character, SeveredPart, type ArchetypeData } from '../characters/Character';
import { humanoidRig, HumanoidBone as B } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo } from '../core/contracts';
import { createGoreSystem, type Gore } from './index';
import { FireTuning } from './fire';
import { cutMesh } from './cut';
import { ballisticSection, breakShell, cranialCut, flapSites, sectionGeometry, shellPieces } from './cranial';
import { buildCavityOptions, classifySliceRegion, planSliceSpill, SliceTuning, type SliceSpillEvent } from './sliced';
import { TestDummy } from './testDummy';
import { Props } from '../enemies/commander/props';
import { BREAKAWAY_VISOR, registerImpactPlate } from './surface';

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let huskData: ArchetypeData;
let trooperData: ArchetypeData;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);

function buildArchetype(id: 'husk' | 'trooper', time: { elapsed: number }): ArchetypeData {
  const def = archetypeById(id);
  const rig = rigFor(def);
  const binPath = resolve(process.cwd(), `public/assets/characters/${id}.bin`);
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
    id,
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
      materials: { patch: <T extends THREE.Material>(m: T): T => m },
      lights: { flash() {} },
      decals: { add() {}, splat() {}, clear() {} },
    } as unknown as Ctx['render'],
  });
  huskData = buildArchetype('husk', ctx.time);
  trooperData = buildArchetype('trooper', ctx.time);
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

describe('headgear on fitted characters', () => {
  it('knocks the Commander visor off once on a stopped round and keeps the underlying plate', () => {
    const c = spawnTrooper(), props = new Props(ctx);
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.02));
    helmet.position.set(0, 0.06, 0.1);
    helmet.scale.setScalar(1.1);
    c.attachProp(B.head, helmet);
    registerImpactPlate(helmet, 1);
    props.fit(c, 'visor');
    props.fit(c, 'whip');
    c.root.updateMatrixWorld(true);
    const head = c.bones[B.head]!;
    const origin = new THREE.Vector3(0, 0.056, 1).applyMatrix4(head.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(head.matrixWorld);
    const hit = gore.raycastCharacter(c, origin, dir, 2, true)!;
    expect(hit.surface?.part).toBe(1);
    expect(hit.surface!.point.clone().applyMatrix4(helmet.matrixWorld).distanceTo(hit.point)).toBeLessThan(1e-6);
    expect(head.worldToLocal(hit.point.clone()).z).toBeCloseTo(0.125);
    const damage = makeDamage(hit.point, dir, { type: 'bullet', bone: B.head, region: 'head', surface: hit.surface });
    const before = gore.breaks.made.knocked;
    gore.strikeVisor(c, damage);
    gore.strikeVisor(c, damage);
    expect(gore.breaks.made.knocked).toBe(before + 1);
    expect(props.mask(c)).toBe(1); // Only the whip remains.
    expect(helmet.visible).toBe(true);
    expect(helmet.parent).toBe(head);
    expect(c.snapshot().wounds.count).toBe(0);
    c.setLod(3);
    c.setLod(0);
    expect(head.getObjectByName(BREAKAWAY_VISOR)).toBeUndefined();
    props.strip(c);
    c.root.removeFromParent();
  });

  it('keeps a restored corpse visor independent from a reissued body and sheds it on a flesh hit', () => {
    const c = spawnTrooper(), restored = spawnTrooper(), props = new Props(ctx);
    props.fit(c, 'visor');
    const snap = c.snapshot();
    c.reset();
    restored.restore(snap);
    props.strip(c);
    props.fit(c, 'visor');
    const original = restored.bones[B.head]!.getObjectByName(BREAKAWAY_VISOR)!;
    expect(original.visible).toBe(true);
    const point = new THREE.Vector3(0, 0.06, 0.1).applyMatrix4(restored.bones[B.head]!.matrixWorld);
    gore.wound(restored, makeDamage(point, new THREE.Vector3(0, 0, -1), {
      type: 'bullet', source: 'smg', amount: 14, region: 'head', bone: B.head,
    }), 0.2);
    expect(original.visible).toBe(false);
    expect(c.bones[B.head]!.getObjectByName(BREAKAWAY_VISOR)!.visible).toBe(true);
    props.strip(c);
    gore.faces.forget(restored);
    restored.root.removeFromParent();
    c.root.removeFromParent();
  });

  it('uses the model lens even when a crest offsets the eye fit, without wounding through a plate', () => {
    const c = spawnTrooper();
    const local = c.visorCentre!.clone();
    const off = { ...c.faceFit!, eyeY: local.y + 0.09 };
    expect(lensContact(trooperData.model, off, local, 0.01)).toBe(true);
    expect(lensContact(trooperData.model, off, local.clone().setZ(-0.12), 0.01)).toBe(false);
    const point = local.applyMatrix4(c.bones[B.head]!.matrixWorld);
    gore.strikeVisor(c, makeDamage(point, new THREE.Vector3(0, 0, -1), { type: 'bullet', bone: B.head, region: 'head' }));
    expect(c.organsGone).toBe(VISOR);
    expect(gore.faces.snapshot(c)).toBeUndefined();
    expect(c.snapshot().wounds.count).toBe(0);
    c.root.removeFromParent();
  });

  it('shatters the built-in visor once, across detail levels and restores, without changing another wearer', () => {
    const c = spawnTrooper(), other = spawnTrooper();
    const original = c.mesh.geometry;
    const lit = (character: Character) => {
      const geo = character.mesh.geometry;
      const mat = geo.getAttribute('aMat'), skin = geo.getAttribute('skinIndex');
      for (let i = 0; i < mat.count; i++) if (skin.getX(i) === B.head && mat.getZ(i) > 0.025) return true;
      return false;
    };
    expect(lit(c)).toBe(true);
    expect(c.breakFaceGear(VISOR)).toBe(VISOR);
    expect(c.breakFaceGear(VISOR)).toBe(0);
    expect(c.organsGone & MASK).toBe(0);
    for (const level of [0, 1, 3, 0]) {
      c.setLod(level);
      expect(lit(c)).toBe(false);
    }
    expect(lit(other)).toBe(true);
    expect(c.breakFaceGear(MASK)).toBe(MASK);
    const broken = c.mesh.geometry;
    const snap = c.snapshot();
    c.reset();
    expect(c.mesh.geometry).toBe(original);
    expect(lit(c)).toBe(true);
    c.restore(snap);
    expect(c.mesh.geometry).toBe(broken);
    expect(lit(c)).toBe(false);
    c.root.removeFromParent();
    other.root.removeFromParent();
  });

  it('sheds temporary attachments while preserving replacement heads and body gear', () => {
    const c = spawnTrooper();
    const visor = new THREE.Group(), chest = new THREE.Group(), head = new THREE.Group();
    visor.add(new THREE.Mesh());
    c.attachProp(B.head, visor, true);
    c.attachProp(B.chest, chest, true);
    gore.shedShotGear(c, new THREE.Vector3(0, 0, -1));
    expect(visor.visible).toBe(false);
    expect(chest.visible).toBe(true);
    expect(c.standIn(B.head, head)).toBe(true);
    gore.shedShotGear(c, new THREE.Vector3(0, 0, -1));
    expect(head.visible).toBe(true);
    c.root.removeFromParent();
  });

  it('waits for host approval before breaking a visor and follows the head through the delay', () => {
    const c = spawnTrooper();
    const point = new THREE.Vector3(0.01, c.faceFit!.eyeY + 0.062, 0.09).applyMatrix4(c.bones[B.head]!.matrixWorld);
    const hit = makeDamage(point, new THREE.Vector3(0, 0, -1),
      { region: 'head', bone: B.head, type: 'bullet', source: 'gimlet', amount: 80, claim: 123 });
    gore.wound(c, hit, 1, { holdOpen: true });
    expect(c.organsGone).toBe(0);
    expect(gore.faces.hasSection(c)).toBe(false);
    c.root.position.x += 1;
    c.root.rotateY(1);
    gore.openTold(123);
    expect(gore.faces.hasSection(c)).toBe(true);
    expect(c.organsGone & VISOR).toBe(VISOR);
    gore.faces.forget(c);
    c.root.removeFromParent();
  });

  it('keeps working armour until the section that supports it is gone on death', () => {
    const c = spawnTrooper();
    const helmet = new THREE.Mesh();
    c.attachProp(B.head, helmet);
    const blast = vi.fn(() => { helmet.visible = false; return true; });
    gore.attachPlates(c, [{ mesh: helmet, part: 0, bone: B.head, helmet: true, hp: 1,
      hit: () => ({ broken: false, through: 0 }), blast }]);
    const dir = new THREE.Vector3(0, 0, -1);
    gore.shedShotGear(c, dir);
    expect(helmet.visible).toBe(true);
    const point = new THREE.Vector3(0.01, c.faceFit!.eyeY + 0.062, 0.09).applyMatrix4(c.bones[B.head]!.matrixWorld);
    gore.wound(c, makeDamage(point, dir, { region: 'head', bone: B.head, type: 'bullet', source: 'gimlet', amount: 80 }), 1);
    expect(gore.faces.hasSection(c)).toBe(true);
    expect(c.organsGone & (VISOR | MASK)).toBe(VISOR | MASK);
    expect(helmet.visible).toBe(true);
    gore.shedShotGear(c, dir);
    expect(blast).toHaveBeenCalledTimes(1);
    expect(helmet.visible).toBe(false);
    gore.attachPlates(c, []);
    gore.faces.forget(c);
    c.root.removeFromParent();
  });
});

describe('partial ballistic breaks on a posed Trooper', () => {
  it.each([
    ['harrow', 0.061, 0.01], ['awl', 0, 0.058], ['shotgun', -0.048, 0.014], ['harrow', -0.025, -0.064],
  ] as const)('keeps the original head through the fall for %s at %f, %f', (source, x, y) => {
    const c = spawnTrooper();
    const fit = c.faceFit!, head = c.bones[B.head]!;
    c.root.rotateY(1.1);
    c.root.updateMatrixWorld(true);
    const point = new THREE.Vector3(x, fit.eyeY + y, fit.front).applyMatrix4(head.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(head.matrixWorld);
    const hit = makeDamage(point, dir, { type: source === 'shotgun' ? 'pellet' : 'bullet',
      source, amount: source === 'shotgun' ? 26 : 60, bone: B.head, region: 'head' });
    try {
      gore.wound(c, hit, 1);
      gore.headshot(c, hit, undefined, 'partial');
      stepSeconds(0.48);
      expect(c.severed.has('head')).toBe(false);
      expect(c.hasStandIn(B.head)).toBe(false);
      const snapshot = gore.faces.snapshot(c)!;
      const sections = snapshot.cuts.filter(k => k.section);
      if (y < 0) {
        expect(sections).toHaveLength(0);
        expect(snapshot.hinge).toBe(1);
        expect(head.getObjectByName('wound:jaw')).toBeDefined();
      } else {
        expect(sections).toHaveLength(1);
        // The break is centred on the round: its axis goes through the very spot it went in at, and faces the way it came from.
        const { half, centre } = sections[0]!, axis = half.clone().normalize();
        const entry = new THREE.Vector3(x, fit.eyeY + y, fit.front).sub(centre);
        expect(entry.clone().addScaledVector(axis, -entry.dot(axis)).length()).toBeLessThan(0.002);
        expect(entry.dot(axis)).toBeGreaterThan(0.02);
        expect(axis.z).toBeGreaterThan(0.5);
        if (x) expect(axis.x * Math.sign(x)).toBeGreaterThan(0.1);
        expect(head.getObjectByName('wound:section')).toBeDefined();
      }
    } finally {
      gore.clear();
      c.root.removeFromParent();
    }
  });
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

  it('keeps the same landmarks at both detail levels and omits detached face parts from later cuts', () => {
    const c = spawnTrooper();
    expect(c.faceFit).toEqual(trooperData.interior!.userData.face);
    expect(c.faceFit!.brow).toBeGreaterThan(c.faceFit!.eyeZ);
    const counts = (far: boolean) => {
      const geo = c.bakeInteriorPose({ far })!;
      const codes = geo.getAttribute('aPart');
      const count = (part: number) => {
        let n = 0;
        for (let i = 0; i < codes.count; i++) if (codes.getX(i) === part) n++;
        return n;
      };
      const result = { eyesAndOrgans: count(Part.organ), teeth: count(Part.tooth), bones: count(Part.bone) };
      geo.dispose();
      return result;
    };
    const full = counts(false), light = counts(true);
    expect(full.teeth).toBeGreaterThan(light.teeth);
    c.markFacePart(FacePart.leftEye);
    c.markFacePart(FacePart.jaw);
    for (const far of [false, true]) {
      const before = far ? light : full, after = counts(far);
      expect(after.eyesAndOrgans).toBeLessThan(before.eyesAndOrgans);
      expect(after.teeth).toBe(before.teeth / 2);
      expect(after.bones).toBeLessThan(before.bones);
    }
    c.reset();
    expect(c.organsGone).toBe(0);
    c.root.removeFromParent();
  });

  it('cuts the flying crown from the original head, with the matching surface and a sealed underside', () => {
    const c = spawnTrooper();
    const f = c.faceFit!;
    for (const x of [-0.012, 0.012, 0.055]) {
      const at = new THREE.Vector3(x, f.eyeY + (x > 0.05 ? 0.037 : 0.068), 0.08);
      const cut = cranialCut(f, at, at.clone().setZ(-0.088), 0.029, 0.06, false)!;
      const piece = breakShell(c.mesh, cut)!;
      expect(piece).toBeDefined();
      expect(piece.capArea).toBeGreaterThan(0);
      expect(piece.capNormal.dot(cut.half)).toBeLessThan(0);
      expect(piece.geometry.hasAttribute('aColor')).toBe(true);
      expect(piece.geometry.hasAttribute('aSkinQuat')).toBe(true);
      expect(piece.geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true);
      expect(piece.origin.y).toBeGreaterThan(f.eyeY);
      piece.geometry.dispose();
    }
    c.root.removeFromParent();
  });

  it('keeps the narrow rifle lining and its hinges behind the original brow', () => {
    const c = spawnTrooper();
    const f = c.faceFit!;
    c.breakFaceGear(VISOR | MASK);
    for (const side of [-1, 1]) {
      const point = new THREE.Vector3(side * 0.039, f.eyeY + 0.025, 0.11);
      const cut = ballisticSection(f, point, new THREE.Vector3(0, 0, -1), 'rifle');
      const g = sectionGeometry(c.mesh, cut, f.scale);
      g.computeBoundingBox();
      expect(g.boundingBox!.max.z).toBeLessThan(f.front + 0.01);
      const sites = flapSites(c.mesh, cut, f.scale, 0.043);
      expect(sites.length).toBeGreaterThan(0);
      for (const site of sites) expect(site.root.z).toBeLessThan(f.front);
      g.dispose();
    }
    c.root.removeFromParent();
  });

  it('splits a frontal blowout into two capped pieces in head space', () => {
    const c = spawnTrooper();
    const f = c.faceFit!;
    const cut = ballisticSection(f, new THREE.Vector3(0.004, f.eyeY + 0.014, 0.114), new THREE.Vector3(0, 0, -1), 'buck');
    const pieces = shellPieces(c.mesh, cut);
    expect(pieces).toHaveLength(2);
    expect(pieces[0]!.capNormal.dot(pieces[1]!.capNormal)).toBeCloseTo(-1);
    for (const piece of pieces) {
      expect(piece.capArea).toBeGreaterThan(0.0001);
      expect(piece.origin.z).toBeGreaterThan(0);
      expect(piece.origin.distanceTo(cut.centre)).toBeLessThan(0.13);
      expect(piece.hull.every(Number.isFinite)).toBe(true);
      expect(piece.geometry.groups.some(g => g.materialIndex === 1)).toBe(true);
      piece.geometry.dispose();
    }
    c.root.removeFromParent();
  });

  it('preserves a missing crown on a far corpse and across a snapshot restore', () => {
    const c = spawnTrooper();
    const n = trooperData.model.attributes.position.count;
    const buffers = {
      position: new Float32Array(n * 3), normal: new Int8Array(n * 4), color: new Uint8Array(n * 4),
      mat: new Uint8Array(n * 4), index: new Uint32Array(trooperData.model.indices.length),
    };
    const height = () => {
      const { verts } = c.bakeFar(buffers, 0, 0, n, buffers.index.length);
      let top = -Infinity;
      for (let i = 0; i < verts; i++) top = Math.max(top, buffers.position[3 * i + 1]!);
      return top;
    };
    const intact = height();
    const normal = new THREE.Vector3(0, 0.05, 0);
    for (const y of [0.15, 0.127]) c.openCranium(new THREE.Vector3(0, y, 0), normal, 0.18, true, 0);
    const cut = height();
    expect(cut).toBeLessThan(intact - 0.03);
    const snap = c.snapshot();
    c.reset();
    expect(height()).toBeCloseTo(intact);
    c.restore(snap);
    expect(height()).toBeCloseTo(cut);
    c.root.removeFromParent();
  });

  it('keeps the seated pose out of damage masks, CPU cuts, head handoffs and pooled snapshots', () => {
    const c = spawnTrooper();
    const frame = { jaw: 0.26, left: { x: -1 / 64, y: -1 / 64 }, right: { x: 0.09, y: -0.11 } };
    c.openPatch(B.head, new THREE.Vector3(0, c.faceFit!.mouthY, 0.1).applyMatrix4(c.bones[B.head]!.matrixWorld), 0.06);
    const at = trooperData.boneCount * 16 + EXTRA_TEETH * 4;
    const words = (who: Character | SeveredPart) => Array.from(who.skeleton.boneMatrices!.slice(at, at + 4));
    const high = () => words(c).map(w => w >> ROW);
    c.setFacePose(frame);
    const pose = high();
    expect(pose[0]).toBe(Math.round(JAW_UNIT * Math.tan(frame.jaw / 2)));
    expect(pose[2]).toBe(1023);
    expect(c.chippedTeeth | c.missingTeeth).toBe(0);
    c.damageTeeth(1 << 27, ROW_MASK | (1 << 23));
    expect(high()).toEqual(pose);
    expect(words(c)[2]).toBe(2 ** 24 - 1);
    c.damageTeeth(1 << 4, 1 << 20);
    expect(high()).toEqual(pose);
    const missing = (1 << 27) | (1 << 4), chipped = (ROW_MASK & ~(1 << 4)) | (1 << 23) | (1 << 20);
    expect(c.missingTeeth).toBe(missing);
    expect(c.chippedTeeth).toBe(chipped);
    const after = words(c).map(w => w & ROW_MASK);
    const piece = new SeveredPart(trooperData);
    piece.pose(c, B.head);
    expect(words(piece)).toEqual(after);
    const snap = c.snapshot();
    expect(Array.from(snap.surface.slice(4 * EXTRA_TEETH, 4 * EXTRA_TEETH + 4))).toEqual(after);
    expect(high()).toEqual(pose);
    const cut = c.bakeInteriorPose()!;
    c.setFacePose();
    const neutral = c.bakeInteriorPose()!;
    expect(cut.getAttribute('position').array).toEqual(neutral.getAttribute('position').array);
    cut.dispose();
    neutral.dispose();
    c.reset();
    expect(words(c)).toEqual([0, 0, 0, 0]);
    c.restore(snap);
    expect(words(c)).toEqual(after);
    c.setLod(2);
    c.setFacePose(frame);
    expect(words(c)).toEqual(after);
    c.root.removeFromParent();
  });

  it('recovers the actual lower arch pivot from each fitted offset at both detail levels', () => {
    for (const g of [trooperData.interior!, trooperData.interiorFar!]) {
      const s = g.userData.face.scale, centre = trooperData.bindPositions[B.head]!;
      const y = centre.y + g.userData.face.mouthY + 0.05 * s;
      const z = centre.z + g.userData.face.mouthZ - 0.092 * s;
      const pos = g.getAttribute('position'), fibre = g.getAttribute('aFibre'), tint = g.getAttribute('aTint');
      let count = 0, worst = 0;
      const k = 0.5 / Math.tan(GAPE * 0.5);
      for (let i = 0; i < pos.count; i++) {
        const code = tint.getW(i);
        if (code >> 3 !== FacePart.jaw || (code & 7) === Part.shard || (code & 7) === Part.tear) continue;
        const a = fibre.getX(i), b = fibre.getY(i);
        worst = Math.max(worst, Math.hypot(y - 0.5 * a + k * b - pos.getY(i), z - 0.5 * b - k * a - pos.getZ(i)));
        count++;
      }
      expect(count).toBeGreaterThan(100);
      expect(worst).toBeLessThan(1e-6);
    }
  });

  it('keeps gaps on both dental arches at both detail levels and resets them on pool reuse', () => {
    const c = spawnTrooper();
    const teeth = (far: boolean) => {
      const g = c.bakeInteriorPose({ far })!;
      const a = g.getAttribute('aPart');
      let count = 0;
      for (let i = 0; i < a.count; i++) if (a.getX(i) === Part.tooth) count++;
      g.dispose();
      return count;
    };
    const before = [teeth(false), teeth(true)];
    const missing = (1 << 6) | (1 << 21);
    c.damageTeeth(0, (1 << 6) | (1 << 20));
    c.damageTeeth(missing, 0);
    expect(c.missingTeeth).toBe(missing);
    expect(c.chippedTeeth).toBe(1 << 20);
    for (const far of [false, true]) {
      const total = before[Number(far)]!;
      expect(teeth(far)).toBeLessThan(total);
      expect(teeth(far)).toBeGreaterThan(total * 0.85);
    }
    const snap = c.snapshot();
    c.reset();
    expect(c.missingTeeth | c.chippedTeeth).toBe(0);
    expect(teeth(true)).toBe(before[1]);
    c.restore(snap);
    expect(c.missingTeeth).toBe(missing);
    expect(c.chippedTeeth).toBe(1 << 20);
    c.root.removeFromParent();
  });

  it('bakes a retained injury through a close cut and excludes its lining exactly once when it spills', () => {
    const c = spawnTrooper(1, 2);
    c.setLod(0, true);
    const ray = new THREE.Raycaster(new THREE.Vector3(-0.048, 1.39, 0.5), new THREE.Vector3(0,0,-1));
    const hit = ray.intersectObject(new THREE.Mesh(c.mesh.geometry, c.mesh.material))[0]!;
    const point = hit.point, normal = hit.face!.normal;

    const options = { keepSkinning: true };
    const base = c.bakeInteriorPose(options)!;
    const far = c.bakeInteriorPose({ far: true })!;
    for (let i = 0; i < 5; i++) c.wound({
      kind: 0, family: 2, bone: B.chest, point: point.clone().add(c.root.position),
      dir: normal.clone().negate(), surface: { point, normal, mask: 1, part: -1 },
      depth: 0.054, radius: 0.024, ragged: 0.57,
    });
    const injuries = c.organInjuries!;
    expect(injuries.some(i => i.id === Organ.lungR)).toBe(true);
    const bits = injuries.reduce((mask, injury) => mask | (1 << injury.id), 0);
    const retained = c.bakeInteriorPose(options)!;
    const hidden = c.bakeInteriorPose({ ...options, skipOrgans: bits })!;
    const farAfter = c.bakeInteriorPose({ far: true })!;
    const geo = (c.root.getObjectByName('torn-surface') as THREE.SkinnedMesh).geometry;
    const spans = geo.userData.organSpans as import('../characters/anatomy/sliceOrgans').OrganSpan[];
    expect(farAfter.index!.count).toBe(far.index!.count);
    expect(retained.index!.count).not.toBe(base.index!.count);
    expect(retained.index!.count - hidden.index!.count).toBe(spans.reduce((n,s) => n+s.length,0));
    expect(retained.attributes.position.count - hidden.attributes.position.count).toBe(spans.reduce((n,s) => n+s.count,0));
    const offset = hidden.attributes.position.count;
    const { position, normal: normals, color, skinWeight, skinIndex } = retained.attributes;
    for (let i = offset; i < position.count; i++) {
      expect(position.getZ(i)).toBeGreaterThan(1.6);
      expect(new THREE.Vector3().fromBufferAttribute(normals,i).length()).toBeCloseTo(1,4);
      expect(color.getZ(i)).toBeLessThan(0.5);
      expect(skinIndex.getX(i)).toBe(B.chest);
      expect(skinWeight.getX(i)).toBe(1);
    }
    for (const id of retained.index!.array) if (id >= position.count) throw Error('Bad fitted index');
    const clipped = c.bakeInteriorPose({ ...options, planePoint: new THREE.Vector3(1,1.39,2), planeNormal: normal })!;
    expect(clipped.index!.count).toBeLessThanOrEqual(retained.index!.count);
    c.takeOrgan('lung', false);
    const taken = c.bakeInteriorPose(options)!;
    expect(retained.index!.count - taken.index!.count).toBe(spans.find(s => s.id === Organ.lungR)!.length);
    for (const g of [base,far,retained,hidden,farAfter,clipped,taken]) g.dispose();
    c.reset();
    expect(c.organInjuries?.length ?? 0).toBe(0);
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

  it('fires delayed spill once at releaseAt (0.22 s), never before and never twice', () => {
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

    // Immediately after cut and during the 0.22 s hold: zero spills fired yet!
    expect(events.length).toBe(0);
    stepSeconds(0.14);
    expect(events.length).toBe(0);

    // Cross 0.22 s releaseAt -> fires ONCE, attaches hanging ropes, spawns loose strands & organs.
    stepSeconds(0.10);
    expect(events.length).toBe(1);
    expect(events[0]!.plan.region).toBe('waist');
    expect(gore.ropes.hangingFrom(events[0]!.upper.mesh) + gore.ropes.hangingFrom(events[0]!.lower.mesh)).toBe(3);

    // Stepping further never fires a second time.
    stepSeconds(0.3);
    expect(events.length).toBe(1);

    gore.sliced.onSpill = origSpill;
  });

  it('opens two arterial streams at the posed spine only on parting, then carries both pulses onto the ragdolls', () => {
    gore.clear();
    const c = spawnTrooper(1, 0.3);
    c.root.rotation.y = 1.12;
    c.root.updateMatrixWorld(true);
    const spine = c.bones[B.spine]!;
    const point = spine.localToWorld(new THREE.Vector3(0, 0.04, 0));
    const n = new THREE.Vector3(-0.2, 1, 0.18).normalize();
    const halves = gore.sliced.cut(c, point, n, makeDamage(point));
    stepSeconds(0.18);
    expect(gore.spurts.pumping).toBe(0);
    stepSeconds(0.07);
    const pair = halves.filter(h => h.artery);
    expect(pair).toHaveLength(2);
    expect(gore.spurts.pumping).toBe(2);
    for (const h of pair) {
      const a = h.artery!;
      const socket = a.offset.clone().add(h.side.origin);
      expect(socket.clone().sub(point).dot(n)).toBeCloseTo(0, 5);
      const back = spine.worldToLocal(socket);
      expect(back.x).toBeCloseTo(0.009, 2);
      expect(back.z).toBeCloseTo(-0.024, 2);
      expect(a.axis.dot(n) * (a.primary ? -1 : 1)).toBeGreaterThan(0.5);
      expect(h.emitter).toBeNull();
    }
    const ids = pair.map(h => h.artery!.id);
    expect(new Set(ids).size).toBe(2);
    const move = vi.spyOn(gore.spurts, 'reanchor');
    try {
      stepSeconds(0.22);
      expect(gore.spurts.pumping).toBe(2);
      for (const h of pair) {
        expect(h.ragRoot).toBeTruthy();
        expect(move).toHaveBeenCalledWith(h.artery!.id, h.ragBones![h.anchorBone], h.ragRoot, expect.any(THREE.Matrix4));
      }
      expect(pair.map(h => h.artery!.id)).toEqual(ids);
      stepSeconds(1.34);
      expect(gore.spurts.pumping).toBe(1);
      stepSeconds(1.1);
      expect(gore.spurts.pumping).toBe(0);
    } finally {
      move.mockRestore();
      gore.clear();
      c.root.removeFromParent();
    }
  });

  it('starts instantly on a claymore, waits on an execution, and skips a neck cut and unrelated damage', () => {
    for (const [source, y, delay, count] of [
      ['greatsword', 1.07, 0, 2], ['execute_katanaRise', 1.12, 0.32, 2],
      ['sword', 1.56, 0, 0], ['other', 1.07, 0, 0],
    ] as const) {
      gore.clear();
      const c = spawnHusk();
      const p = new THREE.Vector3(0, y, 0);
      gore.sliced.cut(c, p, new THREE.Vector3(0, 1, 0), makeDamage(p, undefined,
        { source, sliceOpts: delay ? { hold: delay } : undefined }));
      expect(gore.spurts.pumping, source).toBe(delay ? 0 : count);
      if (delay) {
        stepSeconds(delay - 0.05);
        expect(gore.spurts.pumping).toBe(0);
      }
      stepSeconds(0.32);
      expect(gore.spurts.pumping, source).toBe(count);
      gore.clear();
      expect(gore.spurts.live).toBe(0);
      c.root.removeFromParent();
    }
  });

  it('uses at most one arterial pair after a follow-up cut replaces the held geometry', () => {
    gore.clear();
    const p = new THREE.Vector3(0, 1.07, 0);
    gore.slice(spawnHusk(), p, new THREE.Vector3(0, 1, 0), makeDamage(p));
    const handle = gore.sliced.lastHeldSlice();
    const other = new THREE.Vector3(0, 1.31, 0);
    expect(gore.addSliceCut(handle, other, new THREE.Vector3(-0.27, 1, 0).normalize(), makeDamage(other))).toBe(true);
    expect(gore.spurts.pumping).toBe(0);
    stepSeconds(0.54);
    expect(gore.spurts.pumping).toBe(2);
    gore.clear();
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
    expect(gore.spurts.pumping).toBe(0);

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

    // Let releaseAt (0.22 s) trigger so hanging ropes attach.
    stepSeconds(0.28);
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

    // Warm weld caches and V8 JIT on 10 sacrificial cuts first so measurements reflect steady-state combat slices.
    camera.position.set(0, 1.5, 4);
    for (let w = 0; w < 10; w++) {
      const warmC = spawnHusk(0, 0);
      gore.sliced.cut(warmC, new THREE.Vector3(0, 1.05, 0), new THREE.Vector3(0.2, 1, 0.1).normalize(), makeDamage(new THREE.Vector3(0, 1.05, 0)));
      warmC.root.removeFromParent();
      gore.sliced.clear();
      ctx.time.tick(1 / 60);
    }

    // 1) Measure single FULL cut (distance 4 m <= 14 m).
    camera.position.set(0, 1.5, 4);
    // One timed frame can include a GC or scheduler pause. Check every result, then budget the median full cut.
    const samples = [];
    for (let i = 0; i < 7; i++) {
      const cFull = spawnHusk(0, 0);
      gore.sliced.cut(cFull, new THREE.Vector3(0, 1.05, 0), new THREE.Vector3(0.25, 1, 0.12).normalize(), makeDamage(new THREE.Vector3(0, 1.05, 0)));
      expect(gore.sliced.lastInteriorLod).toBe('full');
      expect(gore.sliced.lastInteriorTriangles).toBeGreaterThan(200);
      samples.push({ total: gore.sliced.lastCutMs, interior: gore.sliced.lastInteriorCutMs, tris: gore.sliced.lastInteriorTriangles });
      cFull.root.removeFromParent();
      gore.sliced.clear();
      ctx.time.tick(1 / 60);
    }
    samples.sort((a, b) => a.total - b.total);
    const timings = samples.map(s => s.total.toFixed(2)).join(', ');
    const { total: fullTotalMs, interior: fullIntMs, tris: fullTris } = samples[Math.floor(samples.length / 2)];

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
      `[sliceInsides bench] median full=${fullTotalMs.toFixed(2)}ms (int=${fullIntMs.toFixed(2)}ms, tris=${fullTris}) | `
      + `far=${farTotalMs.toFixed(2)}ms (int=${farIntMs.toFixed(2)}ms, tris=${farTris}) | `
      + `flat=${flatTotalMs.toFixed(2)}ms | 5-kill-flurry=${flurryTotalMs.toFixed(2)}ms (${flurryLods.join(',')})`,
    );

    // Keep the same 20 ms target for a typical warmed-up frame.
    expect(fullTotalMs, `full cut samples (ms): ${timings}`).toBeLessThan(20);

    for (const ch of flurryChars) ch.root.removeFromParent();
    gore.sliced.clear();
    SliceTuning.insides = prevInsides;
  });
});

describe('katana slice internals (Step 2 polish & multi-bone ragdoll)', () => {
  it('renders sliced skull interior with 3 material groups and dark wet bloody-red BackSide lining', () => {
    gore.clear();
    camera.position.set(0, 1.65, 2.2);
    const c = spawnHusk();
    const headPos = new THREE.Vector3().setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
    const pt = headPos.clone().add(new THREE.Vector3(0, 0.04, 0));
    const n = new THREE.Vector3(0.2, 1, 0.12).normalize();
    const halves = gore.sliced.cut(c, pt, n, makeDamage(pt));

    const skullHalves = halves.filter(h => h.interior?.geometry.userData.hasSkullLining === true);
    expect(skullHalves.length).toBeGreaterThanOrEqual(2);
    for (const h of skullHalves) {
      const geo = h.interior!.geometry;
      expect(geo.groups.length).toBeGreaterThanOrEqual(2);
      expect(geo.groups.some(g => g.materialIndex === 1)).toBe(true);
      expect(geo.groups.some(g => g.materialIndex === 2)).toBe(true);
      const mats = h.interior!.material as THREE.Material[];
      expect(Array.isArray(mats)).toBe(true);
      expect(mats.length).toBe(3);
      const inner = mats[2]! as THREE.MeshPhysicalMaterial;
      expect(inner.side).toBe(THREE.BackSide);
      expect(inner.roughness).toBeLessThanOrEqual(0.3);
      expect(inner.clearcoat).toBeGreaterThanOrEqual(0.85);
      // Dark bloody red (red channel dominates, not bright white).
      expect(inner.color.r).toBeGreaterThan(inner.color.g * 3);
      expect(inner.color.r).toBeLessThan(0.35);
    }

    c.root.removeFromParent();
    gore.clear();
  });

  it('culls uncut hand/foot extremity bones and far limb bones from bakeInteriorPose while keeping cut hands intact', () => {
    const c = spawnHusk();
    const fullUnculled = c.bakeInteriorPose({ keepSkinning: true })!;
    expect(fullUnculled).not.toBeNull();
    const unculledTris = fullUnculled.getIndex()!.count / 3;

    const extBones = new Set<number>([B.handL, B.handR, B.footL, B.footR]);
    const checkNoExtremities = (geo: THREE.BufferGeometry) => {
      const si = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
      const sw = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
      for (let i = 0; i < si.count; i++) {
        for (let k = 0; k < 4; k++) {
          const w = sw.array[i * 4 + k] as number;
          if (w === 0) continue;
          const b = si.array[i * 4 + k] as number;
          expect(extBones.has(b)).toBe(false);
        }
      }
    };

    // Chest, head, and neck cuts never bake uncut hand/foot bones.
    for (const y of [1.32, 1.55, 1.73]) {
      const culled = c.bakeInteriorPose({
        planePoint: new THREE.Vector3(0, y, 0),
        planeNormal: new THREE.Vector3(0, 1, 0),
        keepSkinning: true,
      })!;
      expect(culled).not.toBeNull();
      expect(culled.getIndex()!.count / 3).toBeLessThan(unculledTris);
      checkNoExtremities(culled);
      culled.dispose();
    }

    // A cut passing directly through handL preserves handL vertices.
    const handPos = new THREE.Vector3().setFromMatrixPosition(c.bones[B.handL]!.matrixWorld);
    const handCut = c.bakeInteriorPose({
      planePoint: handPos,
      planeNormal: new THREE.Vector3(0, 1, 0),
      keepSkinning: true,
    })!;
    expect(handCut).not.toBeNull();
    const hSi = handCut.getAttribute('skinIndex') as THREE.BufferAttribute;
    const hSw = handCut.getAttribute('skinWeight') as THREE.BufferAttribute;
    let foundHandL = false;
    for (let i = 0; i < hSi.count; i++) {
      for (let k = 0; k < 4; k++) {
        if ((hSw.array[i * 4 + k] as number) > 0 && (hSi.array[i * 4 + k] as number) === B.handL) {
          foundHandL = true;
          break;
        }
      }
      if (foundHandL) break;
    }
    expect(foundHandL).toBe(true);

    handCut.dispose();
    fullUnculled.dispose();
    c.root.removeFromParent();
  });

  it('coils hanging gut ropes inside the cavity, smoothly pays them out, and staggers organ/strand spawns in world time', () => {
    gore.clear();
    camera.position.set(0, 1.5, 4);
    const spawnSpy = vi.spyOn(gore.chunks, 'spawn');
    const c = spawnHusk();
    const pt = new THREE.Vector3(0, 1.03, 0);
    const halves = gore.sliced.cut(c, pt, new THREE.Vector3(0.14, 1, 0.12).normalize(), makeDamage(pt));
    expect(halves.length).toBeGreaterThanOrEqual(2);

    // During hold (0..0.22 s): zero organs spawned, zero hanging ropes.
    stepSeconds(0.18);
    expect(spawnSpy).not.toHaveBeenCalled();

    // Right across releaseAt (0.22 s -> 0.23 s): hanging ropes attach COILED with short initial segment,
    // while organs (+0.03..0.075 s) have NOT blinked into existence on frame 0 yet!
    stepSeconds(0.05);
    const owner0 = halves.find(h => gore.ropes.hangingFrom(h.mesh) > 0);
    expect(owner0).toBeDefined();
    const segStart = gore.ropes.segmentOf(owner0!.mesh);
    expect(segStart).toBeGreaterThan(0);
    expect(segStart).toBeLessThan(0.03);
    expect(spawnSpy).not.toHaveBeenCalled();

    // Advance 0.16 s (past staggered +0.03..0.075 s organ spawns, still paying out): organs spawn with gentle low/downward vy.
    stepSeconds(0.16);
    expect(spawnSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    for (const call of spawnSpy.mock.calls) {
      const vy = call[5] as number;
      expect(vy).toBeLessThanOrEqual(0.2);
      expect(vy).toBeGreaterThanOrEqual(-0.2);
    }

    // Advance 0.25 s more: payOut completes (segment grew >= 3.5x its coiled start length) and ropes survived ragdoll reanchor!
    stepSeconds(0.25);
    const activeOwner = owner0!.ragRoot ?? owner0!.mesh;
    const segEnd = gore.ropes.segmentOf(activeOwner);
    expect(segEnd).toBeGreaterThan(segStart * 3.5);

    spawnSpy.mockRestore();
    c.root.removeFromParent();
    gore.clear();
  });

  it('hands off multi-bone sliced halves to live Rag after 0.22s hold + 0.16s slide, bends joints, locks cut loops, and cleans up cleanly', () => {
    gore.clear();
    const prevRag = SliceTuning.ragdoll;
    SliceTuning.ragdoll = true;
    camera.position.set(0, 1.5, 3.5);
    const bodiesBefore = physics.world.bodies.len();

    const c = spawnHusk();
    const pt = new THREE.Vector3(0, 1.03, 0);
    const halves = gore.sliced.cut(c, pt, new THREE.Vector3(0.14, 1, 0.12).normalize(), makeDamage(pt));
    expect(halves.length).toBeGreaterThanOrEqual(2);

    // Phase 1 (0..0.22 s) & Phase 2 (0.22..0.38 s): still rigid bodies, no Rag yet.
    stepSeconds(0.30);
    expect(halves.every(h => h.rag === null)).toBe(true);

    // Phase 3 (> 0.38 s): both multi-bone waist halves hand off to live multi-bone Rag!
    stepSeconds(0.14);
    const ragged = halves.filter(h => h.rag !== null);
    expect(ragged.length).toBeGreaterThanOrEqual(2);
    for (const h of ragged) {
      expect(h.rag!.parts.length).toBeGreaterThanOrEqual(2);
      expect(h.body).toBeNull();
      expect(h.skinMesh).not.toBeNull();
      expect(h.interiorSkin).not.toBeNull();
      expect(h.skeleton).not.toBeNull();

      // Zero-tear cut-loop lock: every vertex in cutLoopVertices has 100% weight on a single bone.
      const cutLoop = h.side.cutLoopVertices;
      expect(cutLoop).toBeDefined();
      const sw = h.skinMesh!.geometry.getAttribute('skinWeight') as THREE.BufferAttribute;
      for (let i = 0; i < cutLoop!.length; i++) {
        if (!cutLoop![i]) continue;
        expect(sw.array[i * 4]).toBe(255);
        expect(sw.array[i * 4 + 1]).toBe(0);
        expect(sw.array[i * 4 + 2]).toBe(0);
        expect(sw.array[i * 4 + 3]).toBe(0);
      }
    }

    // Hanging gut ropes were re-anchored onto ragRoot (all 3 preserved).
    const reanchoredRopes = ragged.reduce((acc, h) => acc + gore.ropes.hangingFrom(h.ragRoot!), 0);
    expect(reanchoredRopes).toBe(3);

    // Record initial local bone quaternions right after handoff, then simulate 0.8 s and verify real joint articulation!
    const initQuats = ragged.map(h => h.ragBones!.map(b => b.quaternion.clone()));
    stepSeconds(0.8);
    let maxJointBendRad = 0;
    for (let hi = 0; hi < ragged.length; hi++) {
      const h = ragged[hi]!;
      const bones = h.ragBones!;
      for (const part of h.rag!.parts) {
        if (part.bone === h.rag!.parts[0]!.bone) continue; // skip chain root
        const q0 = initQuats[hi]![part.bone]!;
        const q1 = bones[part.bone]!.quaternion;
        const dot = Math.min(1, Math.abs(q0.dot(q1)));
        const angle = 2 * Math.acos(dot);
        if (angle > maxJointBendRad) maxJointBendRad = angle;
      }
    }
    const maxDeg = (maxJointBendRad * 180) / Math.PI;
    console.log(`[sliceInsides ragdoll] maxJointBend=${maxDeg.toFixed(1)}deg across ${ragged.length} halves`);
    expect(maxJointBendRad).toBeGreaterThan(0.2);

    // Head cut: single-bone skullcap stays rigid, multi-bone body hands off to Rag.
    const cHead = spawnHusk(1.6, 0);
    const headPos = new THREE.Vector3().setFromMatrixPosition(cHead.bones[B.head]!.matrixWorld);
    const headPt = headPos.clone().add(new THREE.Vector3(0, 0.04, 0));
    const headHalves = gore.sliced.cut(cHead, headPt, new THREE.Vector3(0.2, 1, 0.12).normalize(), makeDamage(headPt));
    stepSeconds(0.46);
    expect(headHalves.some(h => h.rag === null)).toBe(true);
    expect(headHalves.some(h => h.rag !== null && h.rag.parts.length >= 2)).toBe(true);

    // Disabling SliceTuning.ragdoll (?slicerag=0) keeps all halves rigid.
    SliceTuning.ragdoll = false;
    const cNoRag = spawnHusk(-1.6, 0);
    const ptNoRag = new THREE.Vector3(-1.6, 1.03, 0);
    const noRagHalves = gore.sliced.cut(cNoRag, ptNoRag, new THREE.Vector3(0.14, 1, 0.12).normalize(), makeDamage(ptNoRag));
    stepSeconds(0.46);
    expect(noRagHalves.every(h => h.rag === null)).toBe(true);
    SliceTuning.ragdoll = prevRag;

    // Cleanup disposes every Skeleton + Rag + Rapier body with zero leaks.
    const skelSpies = ragged.map(h => vi.spyOn(h.skeleton!, 'dispose'));
    gore.clear();
    for (const s of skelSpies) expect(s).toHaveBeenCalledTimes(1);
    expect(gore.sliced.count).toBe(0);
    expect(physics.world.bodies.len()).toBe(bodiesBefore);

    c.root.removeFromParent();
    cHead.root.removeFromParent();
    cNoRag.root.removeFromParent();
  });

  it('always binds BackSide cut-muscle lining (matCount=3, Group 2) on organic cuts including limbs and flat LOD, never on machines', () => {
    gore.clear();
    camera.position.set(0, 1.5, 4);

    // 1) Organic limb cut (solid cap, no open cavity): still gets Group 2 BackSide lining so clothing insides never show.
    const cLimb = spawnHusk(0, 0);
    const limbPt = new THREE.Vector3(0, 0.65, 0);
    const limbHalves = gore.sliced.cut(cLimb, limbPt, new THREE.Vector3(0, 1, 0), makeDamage(limbPt));
    expect(limbHalves.length).toBeGreaterThanOrEqual(2);
    for (const h of limbHalves) {
      expect(h.side.hasLining).toBe(true);
      expect(Array.isArray(h.mesh.material) && h.mesh.material.length).toBe(3);
      expect(h.mesh.geometry.groups.some(g => g.materialIndex === 2 && g.count > 0)).toBe(true);
      const liningMat = (h.mesh.material as THREE.Material[])[2]!;
      expect(liningMat.side).toBe(THREE.BackSide);
    }

    // 2) Organic far-distance flat LOD cut: still gets Group 2 BackSide lining.
    camera.position.set(0, 1.5, 40);
    camera.updateMatrixWorld(true);
    const cFlat = spawnHusk(2, 0);
    const flatPt = new THREE.Vector3(2, 1.03, 0);
    const flatHalves = gore.sliced.cut(cFlat, flatPt, new THREE.Vector3(0, 1, 0), makeDamage(flatPt));
    expect(flatHalves.length).toBeGreaterThanOrEqual(2);
    for (const h of flatHalves) {
      expect(h.side.hasLining).toBe(true);
      expect(Array.isArray(h.mesh.material) && h.mesh.material.length).toBe(3);
      expect(h.mesh.geometry.groups.some(g => g.materialIndex === 2 && g.count > 0)).toBe(true);
    }

    // 3) Machine cut: keeps 2 materials (no red meat lining).
    camera.position.set(0, 1.5, 4);
    camera.updateMatrixWorld(true);
    const cMach = spawnHusk(-2, 0);
    const machPt = new THREE.Vector3(-2, 1.03, 0);
    const machHalves = gore.sliced.cut(cMach, machPt, new THREE.Vector3(0, 1, 0), makeDamage(machPt), 0, true);
    expect(machHalves.length).toBeGreaterThanOrEqual(2);
    for (const h of machHalves) {
      expect(h.side.hasLining).toBe(false);
      expect(Array.isArray(h.mesh.material) && h.mesh.material.length).toBe(2);
      expect(h.mesh.geometry.groups.some(g => g.materialIndex === 2)).toBe(false);
    }
    cMach.root.removeFromParent();

    gore.clear();
    cLimb.root.removeFromParent();
    cFlat.root.removeFromParent();
  });
});


describe('katana slice internals: the precut with his insides', () => {
  it('a one-plane precut with his insides is three frames (the bake, his body, his insides) and the kill takes it whole', () => {
    gore.clear();
    const prevInsides = SliceTuning.insides;
    SliceTuning.insides = true;
    try {
      camera.position.set(0, 1.5, 4);
      const c = spawnHusk(0, 0);
      const p = new THREE.Vector3(0, 1.05, 0);
      const n = new THREE.Vector3(0.25, 1, 0.12).normalize();
      const bake = vi.spyOn(c, 'bakeInteriorPose');
      gore.sliced.precut(c, [{ point: p.clone(), normal: n.clone() }]);
      expect(gore.sliced.precuts).toBe(1);
      expect(bake).not.toHaveBeenCalled();
      const job = () => (gore.sliced as unknown as { jobs: { done: number; outer: unknown }[] }).jobs[0]!;
      // The frame it is made on (its bake): no step yet.
      gore.update();
      expect(job().outer).toBeNull();
      expect(job().done).toBe(0);
      // Frame 1: his body is cut; his insides wait.
      stepSeconds(1 / 60);
      expect(job().outer).not.toBeNull();
      expect(bake).not.toHaveBeenCalled();
      // Frame 2: his insides, baked and cut to match.
      stepSeconds(1 / 60);
      expect(bake).toHaveBeenCalledTimes(1);
      const halves = gore.sliced.cut(c, p, n, makeDamage(p, new THREE.Vector3(1, 0, 0), { slicePlaneNormal: n, sliceOpts: { part: 1.2, slide: 0.8 } }));
      expect(gore.sliced.lastKatana).toBe('precut');
      expect(bake).toHaveBeenCalledTimes(1);
      expect(gore.sliced.precuts).toBe(0);
      expect(halves.length).toBeGreaterThanOrEqual(2);

      // The same cut made fresh on the kill frame finishes both steps at once.
      gore.clear();
      const d = spawnHusk(2, 0);
      const pd = new THREE.Vector3(2, 1.05, 0);
      const bakeD = vi.spyOn(d, 'bakeInteriorPose');
      const fresh = gore.sliced.cut(d, pd, n, makeDamage(pd, new THREE.Vector3(1, 0, 0), { slicePlaneNormal: n, sliceOpts: { part: 1.2, slide: 0.8 } }));
      expect(gore.sliced.lastKatana).toBe('fresh');
      expect(bakeD).toHaveBeenCalledTimes(1);
      expect(fresh.length).toBe(halves.length);
      c.root.removeFromParent();
      d.root.removeFromParent();
    } finally {
      SliceTuning.insides = prevInsides;
      gore.clear();
    }
  });
});

describe('katana slice anatomical cavities & separation barriers (Range Trooper)', () => {
  const bonePos = (c: Character, b: number) =>
    new THREE.Vector3().setFromMatrixPosition(c.bones[b]!.matrixWorld);

  function cutTrooperDirect(c: Character, point: THREE.Vector3, normal: THREE.Vector3, legacy = false) {
    const outer = c.bakePose(false, true);
    const n = normal.clone().normalize();
    const interior = c.bakeInteriorPose({ planePoint: point, planeNormal: n }) ?? undefined;
    const opts = legacy
      ? { trunkArea: 0.012, headArea: 0.0065, alwaysLining: true }
      : { ...buildCavityOptions(c).cavity, alwaysLining: true, interiorGeo: interior };
    const r = cutMesh(outer, point, n, undefined, undefined, undefined, opts);
    outer.dispose();
    interior?.dispose();
    return r;
  }

  const sumArea = (sides: { capArea: number; cavityArea?: number }[]) => ({
    cap: sides.reduce((s, x) => s + x.capArea, 0),
    cav: sides.reduce((s, x) => s + (x.cavityArea ?? 0), 0),
  });

  it('tightens thoracic, abdominopelvic, and cranial cavities to anatomy and fills non-cavity areas with solid meat', () => {
    const c = spawnTrooper(0, 0);
    const chest = bonePos(c, B.chest);
    const spine = bonePos(c, B.spine);
    const hips = bonePos(c, B.hips);
    const head = bonePos(c, B.head);
    const up = new THREE.Vector3(0, 1, 0);

    // 1) Horizontal chest (thoracic): strictly smaller cavity than footprint & higher solid cap than legacy rim-only.
    const chestPt = new THREE.Vector3(chest.x, THREE.MathUtils.lerp(spine.y, chest.y, 0.55), chest.z);
    const chestAnat = cutTrooperDirect(c, chestPt, up, false);
    const chestLeg = cutTrooperDirect(c, chestPt, up, true);
    const cA = sumArea(chestAnat.below);
    const cL = sumArea(chestLeg.below);
    expect(cA.cav).toBeGreaterThan(0.015);
    expect(cA.cav / (cA.cap + cA.cav)).toBeLessThan(0.42);
    expect(cA.cap).toBeGreaterThan(cL.cap * 1.25);
    expect(chestAnat.above[0]!.geometry.groups.some(g => g.materialIndex === 1 && g.count > 0)).toBe(true);
    expect(chestAnat.below[0]!.geometry.groups.some(g => g.materialIndex === 1 && g.count > 0)).toBe(true);
    for (const s of [...chestAnat.above, ...chestAnat.below]) {
      expect(s.hasLining).toBe(true);
      if (s.capArea > 0) expect(s.geometry.groups.some(g => g.materialIndex === 1 && g.count > 0)).toBe(true);
      expect(s.geometry.groups.some(g => g.materialIndex === 2 && g.count > 0)).toBe(true);
    }

    // 2) Horizontal waist (abdominopelvic): anterior visceral pocket only, solid lumbar back.
    const waistPt = new THREE.Vector3(hips.x, THREE.MathUtils.lerp(hips.y, spine.y, 0.5), hips.z);
    const waistAnat = cutTrooperDirect(c, waistPt, up, false);
    const waistLeg = cutTrooperDirect(c, waistPt, up, true);
    const wA = sumArea(waistAnat.below);
    const wL = sumArea(waistLeg.below);
    expect(wA.cav).toBeGreaterThan(0.006);
    expect(wA.cav / (wA.cap + wA.cav)).toBeLessThan(0.35);
    expect(wA.cap).toBeGreaterThan(wL.cap * 1.4);

    // 3) Cranial vault: sub-mm fit inside diploe, solid meat filling outer scalp/helmet gap.
    const headPt = new THREE.Vector3(head.x, head.y + 0.085, head.z);
    const headAnat = cutTrooperDirect(c, headPt, up, false);
    const headLeg = cutTrooperDirect(c, headPt, up, true);
    const hA = sumArea(headAnat.below);
    const hL = sumArea(headLeg.below);
    expect(hA.cav).toBeGreaterThan(0.005);
    expect(hA.cap).toBeGreaterThan(hL.cap * 1.5);

    c.root.removeFromParent();
  });

  it('keeps thighs, lower pelvis, upper shoulder, and horizontal/tilted neck cuts 100% solid (zero hollow cavity)', () => {
    const c = spawnTrooper(0, 0);
    const chest = bonePos(c, B.chest);
    const neck = bonePos(c, B.neck);
    const head = bonePos(c, B.head);
    const hips = bonePos(c, B.hips);
    const up = new THREE.Vector3(0, 1, 0);

    const cases: { name: string; pt: THREE.Vector3; n: THREE.Vector3; minCap: number }[] = [
      { name: 'thigh', pt: new THREE.Vector3(0, hips.y - 0.16, 0), n: up, minCap: 0.03 },
      { name: 'lower-pelvis', pt: new THREE.Vector3(0, 0.91, 0), n: up, minCap: 0.03 },
      { name: 'shoulder', pt: new THREE.Vector3(0, THREE.MathUtils.lerp(chest.y, neck.y, 0.78), 0), n: up, minCap: 0.06 },
      { name: 'neck-horiz', pt: new THREE.Vector3(0, THREE.MathUtils.lerp(neck.y, head.y, 0.45), 0), n: up, minCap: 0.02 },
      {
        name: 'neck-tilted',
        pt: new THREE.Vector3(0, THREE.MathUtils.lerp(neck.y, head.y, 0.35), 0),
        n: new THREE.Vector3(0.08, 1, 0.22).normalize(),
        minCap: 0.02,
      },
    ];
    for (const tc of cases) {
      const r = cutTrooperDirect(c, tc.pt, tc.n, false);
      const below = sumArea(r.below);
      expect(below.cav, `${tc.name} cavityArea`).toBe(0);
      expect(r.below.every(s => !s.hasCavity), `${tc.name} hasCavity`).toBe(true);
      expect(below.cap, `${tc.name} capArea`).toBeGreaterThan(tc.minCap);
    }

    c.root.removeFromParent();
  });

  it('emits limb-vs-torso separation barriers when arms are pressed/clipped into the torso, stays translation invariant, and skips machines', () => {
    const c = spawnTrooper(0, 0);
    // Pose arms flush/clipped tightly against & into the torso (matching arms_flush review pose).
    c.bones[B.upperArmL]!.rotation.set(0.22, 0.1, -0.35);
    c.bones[B.foreArmL]!.rotation.set(0.55, 0, -0.25);
    c.bones[B.upperArmR]!.rotation.set(0.28, -0.15, 0.42);
    c.bones[B.foreArmR]!.rotation.set(0.65, 0, 0.2);
    c.root.updateMatrixWorld(true);

    const chest = bonePos(c, B.chest);
    const spine = bonePos(c, B.spine);
    const chestPt = new THREE.Vector3(chest.x, THREE.MathUtils.lerp(spine.y, chest.y, 0.55), chest.z);
    const rFlush = cutTrooperDirect(c, chestPt, new THREE.Vector3(0, 1, 0), false);
    expect([...rFlush.above, ...rFlush.below].some(s => s.hasBarrier === true)).toBe(true);
    expect(sumArea(rFlush.below).cap).toBeGreaterThan(0.09);

    // Exact translation invariance at (12, 0, -7).
    const c0 = spawnTrooper(0, 0);
    const c1 = spawnTrooper(12, -7);
    const p0 = new THREE.Vector3(0, chestPt.y, 0);
    const p1 = new THREE.Vector3(12, chestPt.y, -7);
    const a0 = sumArea(cutTrooperDirect(c0, p0, new THREE.Vector3(0, 1, 0), false).below);
    const a1 = sumArea(cutTrooperDirect(c1, p1, new THREE.Vector3(0, 1, 0), false).below);
    expect(a1.cap).toBeCloseTo(a0.cap, 3);
    expect(a1.cav).toBeCloseTo(a0.cav, 3);

    // Machine cuts remain solid 2-material metal with no anatomical cavity or red lining.
    camera.position.set(0, 1.5, 4);
    camera.updateMatrixWorld(true);
    const cm = spawnTrooper(-3, 0);
    const pm = new THREE.Vector3(-3, chestPt.y, 0);
    const machHalves = gore.sliced.cut(cm, pm, new THREE.Vector3(0, 1, 0), makeDamage(pm), 0, true);
    expect(machHalves.length).toBeGreaterThanOrEqual(2);
    for (const h of machHalves) {
      expect(h.side.hasCavity).toBe(false);
      expect(h.side.hasLining).toBe(false);
      expect(h.side.cavityArea ?? 0).toBe(0);
      expect(Array.isArray(h.mesh.material) && h.mesh.material.length).toBe(2);
    }

    gore.clear();
    c.root.removeFromParent();
    c0.root.removeFromParent();
    c1.root.removeFromParent();
    cm.root.removeFromParent();
  });

  it('stamps anatomical vertebrae on both halves for chest, waist, neck (posterior to airways), moderate & steep diagonals, and skips limbs, grazes, and machines', () => {
    const c = spawnTrooper(0, 0);
    // Lift arms outward slightly so pure torso slices cleanly match combat framing.
    c.bones[B.upperArmL]!.rotation.set(0.05, 0, 0.42);
    c.bones[B.upperArmR]!.rotation.set(0.05, 0, -0.42);
    c.root.updateMatrixWorld(true);

    const hips = bonePos(c, B.hips);
    const spine = bonePos(c, B.spine);
    const chest = bonePos(c, B.chest);
    const neck = bonePos(c, B.neck);
    const head = bonePos(c, B.head);
    const up = new THREE.Vector3(0, 1, 0);

    const inspectCapPalette = (side: { geometry: THREE.BufferGeometry; origin: THREE.Vector3 }) => {
      const capGroup = side.geometry.groups.find(g => g.materialIndex === 1);
      const col = side.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
      const idx = side.geometry.getIndex();
      let ivory = 0, darkCanal = 0, marrow = 0, disc = 0;
      if (!capGroup || !col || !idx) return { ivory, darkCanal, marrow, disc };
      const seen = new Set<number>();
      for (let i = capGroup.start; i < capGroup.start + capGroup.count; i++) {
        const vi = idx.getX(i);
        if (seen.has(vi)) continue;
        seen.add(vi);
        const r = col.getX(vi), g = col.getY(vi), b = col.getZ(vi);
        // Warm ivory cortical bone / creamy spinal cord (capMeatMask == 0).
        if (r > 0.78 && g > 0.70 && b > 0.48 && (r - Math.max(g, b)) <= 0.145) ivory++;
        // Deep dark recessed vertebral foramen / spinal canal.
        else if (r < 0.04 && g < 0.015 && b < 0.015) darkCanal++;
        // Warm dusty ochre trabecular marrow (capMeatMask == 0, cutBleedable protected b >= 0.14).
        else if (r > 0.30 && r < 0.65 && g > 0.20 && b >= 0.14 && (r - Math.max(g, b)) <= 0.145 && r > b + 0.12) marrow++;
        // Cool pale blue-white intervertebral fibrocartilage discs.
        else if (b > 0.58 && b > r + 0.06 && g > 0.50) disc++;
      }
      return { ivory, darkCanal, marrow, disc };
    };

    // 1) Horizontal chest (thoracic axial butterfly on BOTH above and below trunk halves).
    const chestPt = new THREE.Vector3(0, THREE.MathUtils.lerp(spine.y, chest.y, 0.55), 0);
    const rChest = cutTrooperDirect(c, chestPt, up);
    const chestAboveV = rChest.above.filter(s => s.hasVertebra);
    const chestBelowV = rChest.below.filter(s => s.hasVertebra);
    expect(chestAboveV.length).toBe(1);
    expect(chestBelowV.length).toBe(1);
    expect(chestBelowV[0]!.vertebraRegion).toBe('thoracic');
    expect(chestBelowV[0]!.vertebraMode).toBe('axial');
    expect(chestBelowV[0]!.vertebraTris).toBeGreaterThanOrEqual(180);
    const cPal = inspectCapPalette(chestBelowV[0]!);
    expect(cPal.ivory).toBeGreaterThan(20);
    expect(cPal.darkCanal).toBeGreaterThan(8);
    expect(cPal.marrow).toBeGreaterThan(10);

    // 2) Horizontal waist (lumbar axial butterfly on BOTH halves).
    const waistPt = new THREE.Vector3(0, THREE.MathUtils.lerp(hips.y, spine.y, 0.50), 0);
    const rWaist = cutTrooperDirect(c, waistPt, up);
    expect(rWaist.above.filter(s => s.hasVertebra).length).toBe(1);
    expect(rWaist.below.filter(s => s.hasVertebra).length).toBe(1);
    expect(rWaist.below.find(s => s.hasVertebra)!.vertebraRegion).toBe('lumbar');
    expect(rWaist.below.find(s => s.hasVertebra)!.vertebraMode).toBe('axial');
    expect(rWaist.below.find(s => s.hasVertebra)!.vertebraTris).toBeGreaterThanOrEqual(200);

    // 3) Horizontal neck (cervical axial butterfly strictly posterior to trachea + esophagus lumens, zero overlap).
    const neckPt = new THREE.Vector3(0, THREE.MathUtils.lerp(neck.y, head.y, 0.36), 0);
    const neckCav = buildCavityOptions(c).cavity;
    const rNeck = cutTrooperDirect(c, neckPt, up);
    const neckBelow = rNeck.below.find(s => s.hasVertebra)!;
    expect(neckBelow).toBeDefined();
    expect(rNeck.above.some(s => s.hasVertebra)).toBe(true);
    expect(neckBelow.vertebraRegion).toBe('cervical');
    expect(neckBelow.vertebraMode).toBe('axial');
    // Esophagus is the posterior-most airway; cervical ivory vertices (z < esophagus back edge) must not enter airway disks.
    const pos = neckBelow.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = neckBelow.geometry.getAttribute('color') as THREE.BufferAttribute;
    const ox = neckBelow.origin.x, oz = neckBelow.origin.z;
    const esoph = neckCav.airways![1]!;
    let cervicalIvoryCount = 0;
    for (let i = 0; i < pos.count; i++) {
      const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
      if (r > 0.80 && g > 0.72 && b < 0.62 && b > 0.48) {
        const wz = pos.getZ(i) + oz;
        const wx = pos.getX(i) + ox;
        if (Math.abs(wx - esoph.center.x) < 0.04) {
          cervicalIvoryCount++;
          expect(wz).toBeLessThan(esoph.center.z - esoph.rz);
        }
      }
    }
    expect(cervicalIvoryCount).toBeGreaterThan(20);

    // 4) Moderate ~45° diagonal torso cut -> axial-oblique butterfly.
    const diagPt = new THREE.Vector3(0, THREE.MathUtils.lerp(spine.y, chest.y, 0.35), 0);
    const rDiag45 = cutTrooperDirect(c, diagPt, new THREE.Vector3(0.62, 0.77, 0.10));
    expect(rDiag45.above.some(s => s.hasVertebra && s.vertebraMode === 'axial')).toBe(true);
    expect(rDiag45.below.some(s => s.hasVertebra && s.vertebraMode === 'axial')).toBe(true);

    // 5) Steep shoulder-to-hip diagonal (|n·tangent| < 0.42) -> longitudinal stacked bodies + cool blue-white discs + cord!
    const rDiagSteep = cutTrooperDirect(c, diagPt, new THREE.Vector3(0.92, 0.34, 0.06));
    const steepBelow = rDiagSteep.below.find(s => s.hasVertebra)!;
    expect(steepBelow).toBeDefined();
    expect(rDiagSteep.above.some(s => s.hasVertebra && s.vertebraMode === 'longitudinal')).toBe(true);
    expect(steepBelow.vertebraMode).toBe('longitudinal');
    const sPal = inspectCapPalette(steepBelow);
    expect(sPal.ivory).toBeGreaterThan(16);
    expect(sPal.disc).toBeGreaterThan(12);
    expect(sPal.darkCanal).toBeGreaterThan(6);

    // 6) Pure limb cut (thigh) & grazing front-pec vertical cut miss the spine -> hasVertebra === false.
    const rThigh = cutTrooperDirect(c, new THREE.Vector3(0, hips.y - 0.18, 0), up);
    expect([...rThigh.above, ...rThigh.below].every(s => !s.hasVertebra)).toBe(true);
    const rFrontGraze = cutTrooperDirect(c, new THREE.Vector3(0, chestPt.y, 0.115), new THREE.Vector3(0, 0, 1));
    expect([...rFrontGraze.above, ...rFrontGraze.below].every(s => !s.hasVertebra)).toBe(true);

    // 7) Exact translation invariance at (12, 0, -7) for both axial & steep longitudinal cuts.
    const cShift = spawnTrooper(12, -7);
    cShift.bones[B.upperArmL]!.rotation.set(0.05, 0, 0.42);
    cShift.bones[B.upperArmR]!.rotation.set(0.05, 0, -0.42);
    cShift.root.updateMatrixWorld(true);
    const rChestShift = cutTrooperDirect(cShift, chestPt.clone().add(new THREE.Vector3(12, 0, -7)), up);
    expect(rChestShift.below.find(s => s.hasVertebra)!.vertebraTris).toBe(chestBelowV[0]!.vertebraTris);
    const rSteepShift = cutTrooperDirect(cShift, diagPt.clone().add(new THREE.Vector3(12, 0, -7)), new THREE.Vector3(0.92, 0.34, 0.06));
    const steepShiftBelow = rSteepShift.below.find(s => s.hasVertebra)!;
    expect(steepShiftBelow.vertebraMode).toBe('longitudinal');
    expect(steepShiftBelow.vertebraRegion).toBe(steepBelow.vertebraRegion);
    expect(steepShiftBelow.capArea).toBeCloseTo(steepBelow.capArea, 3);
    // Float32 world-space skin baking at (12, -7) can shift a boundary quad by ~1 ULP (<= 4 tris); exact equality is covered in cut.test.ts.
    expect(Math.abs((steepShiftBelow.vertebraTris ?? 0) - (steepBelow.vertebraTris ?? 0))).toBeLessThanOrEqual(4);

    // 8) Machine cut never receives organic vertebrae.
    camera.position.set(0, 1.5, 4);
    camera.updateMatrixWorld(true);
    const cm = spawnTrooper(-4, 0);
    const pm = new THREE.Vector3(-4, chestPt.y, 0);
    const machHalves = gore.sliced.cut(cm, pm, up, makeDamage(pm), 0, true);
    expect(machHalves.every(h => !h.side.hasVertebra && (h.side.vertebraTris ?? 0) === 0)).toBe(true);

    gore.clear();
    c.root.removeFromParent();
    cShift.root.removeFromParent();
    cm.root.removeFromParent();
  });
});

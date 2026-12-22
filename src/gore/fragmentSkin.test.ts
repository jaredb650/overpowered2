import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Character, SeveredPart, type ArchetypeData } from '../characters/Character';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { createCharacterMaterial } from '../characters/material';
import { HumanoidBone as B } from '../characters/rig';
import { FacePart, Organ, buildInterior, measureBody } from '../characters/anatomy/build';
import { EXTRA_BLOOD_MAP, EXTRA_CAV, EXTRA_DRAW, EXTRA_INFO, EXTRA_OPEN, EXTRA_PARAMS, EXTRA_WOUNDS, HISTORY_FIRST } from '../characters/anatomy/glsl';
import { WoundKind } from '../characters/anatomy/wounds';
import { Physics } from '../physics/Physics';
import type { Ctx, DamageInfo } from '../core/contracts';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { FragmentSkin, fragmentSurface, missingAnatomy } from './fragmentSkin';
import { kitPieces, planGib } from './torso';

const scene = new THREE.Scene();
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const raw = readFileSync('public/assets/characters/trooper.bin');
const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const def = archetypeById('trooper'), rig = rigFor(def), bones = model.meta.skeleton;
const bindPositions = bones.map(s => v(...s.pos)), children: number[][] = bones.map(() => []);
bones.forEach((s, i) => { if (s.parent >= 0) children[s.parent]!.push(i); });
const base = bones.length * 16;
let gore: Gore, data: ArchetypeData;

function spawn() {
  const body = new Character(data);
  body.reset();
  body.releaseHook = c => { c.root.removeFromParent(); c.reset(); };
  scene.add(body.root);
  body.root.updateMatrixWorld(true);
  return body;
}
const impact = (): DamageInfo => ({
  source: 'rocket', type: 'explosive', force: 1900, amount: 300, torso: 'crack',
  point: v(0.04, 1.35, 0.14), dir: v(0, 0, -1),
});
const wound = { kind: WoundKind.hole, bone: B.chest, point: impact().point, dir: impact().dir, radius: 0.034, depth: 0.13, ragged: 0.4 };

beforeAll(async () => {
  const physics = await Physics.create();
  const ctx = makeCtx({
    physics, render: { camera: new THREE.PerspectiveCamera(), scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
    characters: { spawn } as unknown as Ctx['characters'],
  });
  const material = createCharacterMaterial(ctx, { detail: new THREE.Texture(), atlasA: null, atlasB: null, extraBase: base / 4 });
  const measure = measureBody(model, rig, bindPositions);
  data = {
    id: def.id, def, rig, model, material, woundMaterial: material, woundDiscardMaterial: material,
    farMaterial: material, interiorMaterial: material, backingMaterial: material, time: ctx.time,
    bindPositions, children, boneCount: bones.length, flesh: measure.flesh,
    bindInverses: bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
    interior: buildInterior(model, rig, bindPositions, 17, 1, measure),
    acquireLimb: () => new SeveredPart(data),
  };
  gore = createGoreSystem(ctx);
  gore.init();
});
afterEach(() => { gore.clear(); vi.restoreAllMocks(); });

function shaderOf(material: THREE.Material) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe('damage on the rigid pieces of the same Trooper', () => {
  it('keeps the selected kit, entry and open back after returning the wounded body to its pool', () => {
    const body = spawn(), hit = impact();
    body.wound(wound);
    expect(body.openPatch(B.chest, v(0, 1.35, -0.14), 0.09)).toBe(true);
    const source = body.skeleton.boneMatrices!;
    const before = source.slice(base + EXTRA_WOUNDS * 4, base + EXTRA_WOUNDS * 4 + 12);
    body.takeOrgan('lung', true);
    body.takeOrgan('heart');
    body.takeOrgan('liver');
    body.takeOrgan('stomach');
    const dispose = vi.spyOn(FragmentSkin.prototype, 'dispose');
    gore.gib(body, v(0, 1, 1), hit.force, hit);
    expect(source[base + EXTRA_INFO * 4]).toBe(0);
    const kit = gore.kitFor(body), pieces = kitPieces(kit, planGib(hit, hit.force));
    expect(pieces).toHaveLength(6);
    for (const piece of pieces) {
      const mesh = scene.children.find(m => (m as THREE.Mesh).geometry === piece.side.geometry) as THREE.Mesh;
      const skin = (mesh.material as THREE.Material[])[0]!;
      expect(skin).not.toBe(body.skinMaterial);
      const shader = shaderOf(skin);
      expect(shader.uniforms.uPieceOrigin!.value).toEqual(piece.side.origin);
      const copy = shader.uniforms.boneTexture!.value.image.data;
      expect(copy.slice(base + EXTRA_WOUNDS * 4, base + EXTRA_WOUNDS * 4 + 12)).toEqual(before);
      expect(copy[base + EXTRA_OPEN * 4]).toBeGreaterThan(0);
      expect(piece.side.geometry.hasAttribute('skinWeight')).toBe(true);
    }
    expect(gore.chunks.aliveOf('lung')).toBe(1);
    for (const organ of ['heart','liver','stomach'] as const) expect(gore.chunks.aliveOf(organ)).toBe(0);
    const slabs = kit.slabs.filter((_, i) => gore.chunks.aliveOf(`slab:trooper:${i}`));
    expect(slabs.length).toBeGreaterThan(0);
    for (const slab of slabs) {
      const mesh = scene.children.find(m => (m as THREE.Mesh).geometry === slab.geometry) as THREE.Mesh;
      const shader = shaderOf((mesh.material as THREE.Material[])[0]!);
      expect(shader.uniforms.boneTexture!.value.image.data[base + EXTRA_OPEN * 4]).toBeGreaterThan(0);
    }
    gore.clear();
    expect(dispose).toHaveBeenCalledTimes(pieces.length + slabs.length);
    expect(fragmentSurface(body)).toBeUndefined();
    expect(gore.kitFor(body)).toBe(kit);
  });

  it('bursts a detached, wounded upper half without restoring a hand, heart or lung', () => {
    const body = spawn();
    body.takeOrgan('lung', true);
    body.takeOrgan('lung', false);
    body.takeOrgan('heart');
    body.wound(wound);
    body.hideLimb(B.handL);
    const cut = gore.sever(body, 'abdomen', { ...impact(), type: 'slash', bone: B.spine })!;
    cut.torso?.kill();
    const handle = cut.limb!;
    const hit = impact();
    gore.damageCorpse({ ...handle, bone: B.chest, region: 'chest', point: hit.point }, hit);
    expect(gore.chunks.aliveOf('lung')).toBe(0);
    expect(gore.chunks.aliveOf('heart')).toBe(0);
    const kit = gore.kitFor(body);
    const lower = kit.limbs[0]!.find(p => p.bone === B.foreArmL)!;
    const mesh = scene.children.find(m => (m as THREE.Mesh).geometry === lower.side.geometry) as THREE.Mesh;
    const shader = shaderOf((mesh.material as THREE.Material[])[0]!);
    const packed = shader.uniforms.boneTexture!.value.image.data;
    expect(packed[0] & (1 << B.handL)).toBeTruthy();
    expect(packed[0] & (1 << B.foreArmL)).toBeFalsy();
    expect(packed[base + EXTRA_INFO * 4]).toBeGreaterThan(0);
    for (const piece of kit.crack3.filter(p => p.bone === B.chest)) {
      const chest = scene.children.find(m => (m as THREE.Mesh).geometry === piece.side.geometry) as THREE.Mesh;
      const surface = shaderOf((chest.material as THREE.Material[])[0]!);
      expect(surface.uniforms.boneTexture!.value.image.data[base + EXTRA_INFO * 4]).toBeGreaterThan(0);
    }
    body.release();
  });

  it('isolates packed surface records and clears a reused slot, including transient donor state', () => {
    const body = spawn();
    body.wound(wound);
    const part = body.spawnSevered(B.spine);
    const source = fragmentSurface(part, 1 << B.handL)!;
    const stride = source.data.length;
    source.data[base + EXTRA_BLOOD_MAP * 4] = 23;
    source.data[base + EXTRA_PARAMS * 4 + 1] = 1;
    source.data[base + EXTRA_CAV * 4 + 3] = 0.3;
    const skin = new FragmentSkin(body.skinMaterial, v(), 2);
    skin.write(0, source);
    skin.write(1, source);
    part.release();
    body.release();
    const packed = skin.texture.image.data!;
    expect(packed[0]).toBe(1 << B.handL);
    expect(packed[base + EXTRA_BLOOD_MAP * 4]).toBe(0);
    expect(packed[base + EXTRA_PARAMS * 4 + 1]).toBe(0);
    expect(packed[base + EXTRA_CAV * 4 + 3]).toBe(0);
    skin.write(0);
    expect(packed.slice(0, stride).every(x => !x)).toBe(true);
    expect(packed[stride + base + EXTRA_INFO * 4]).toBe(1);
    // On shorter skeletons, puncture pairs can precede the reserved blade records.
    const start = 17 * 16;
    expect(start + EXTRA_DRAW * 4).toBeLessThan(HISTORY_FIRST * 4);
    const short = new Float32Array(stride);
    short[HISTORY_FIRST * 4 - 1] = 0xa80201;
    skin.write(0, { data: short, missing: 0, start });
    expect(packed[HISTORY_FIRST * 4 - 1]).toBe(0xa80201);
    const shader = shaderOf(skin.material);
    expect(shader.vertexShader).toContain('transformed += uPieceOrigin');
    expect(shader.vertexShader).toContain('vPieceSlot = gl_InstanceID');
    expect(shader.fragmentShader).toContain('vPieceSlot * 1024');
    expect(shader.fragmentShader).toContain('if (vMissing >= 0.5) discard;');
    skin.dispose();
  });

  it('clears just the outgoing slab when its ring wraps onto an undamaged replacement', () => {
    const body = spawn();
    const slab = gore.kitFor(body).slabs[0]!;
    const mesh = scene.children.find(m => (m as THREE.Mesh).geometry === slab.geometry) as THREE.InstancedMesh;
    const materials = mesh.material as THREE.Material[];
    const clean = materials[0];
    body.wound(wound);
    const surface = fragmentSurface(body)!;
    const throwSlab = (missing?: number) => gore.chunks.spawn('slab:trooper:0', 0, 1, 0, 0, 0, 0, 1,
      undefined, 12, 0, missing ? { ...surface, missing } : undefined);
    throwSlab(1);
    throwSlab(2);
    const packed = shaderOf(materials[0]!).uniforms.boneTexture!.value.image.data as Float32Array;
    const stride = surface.data.length;
    const first = packed.findIndex((value, i) => !(i % stride) && value === 1);
    expect(first).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < packed.length / stride; i++) throwSlab();
    expect(packed.subarray(first, first + stride).every(x => x === 0)).toBe(true);
    expect(packed[(first + stride) % packed.length]).toBe(2);
    gore.clear();
    expect(materials[0]).toBe(clean);
    body.release();
  });

  it('does not grow an ejected eye, jaw or brain back when a detached top bursts', () => {
    const body = spawn();
    for (const id of [FacePart.leftEye, FacePart.jaw]) body.markFacePart(id);
    const part = body.spawnSevered(B.spine);
    body.release();
    gore.chunks.burstHead(v(), new THREE.Quaternion(), 0.1, v(1), undefined, missingAnatomy(part) | (1 << Organ.brain));
    expect(gore.chunks.aliveOf('eye')).toBe(1);
    expect(gore.chunks.aliveOf('brain')).toBe(0);
    expect(gore.chunks.aliveOf('jaw')).toBe(0);
    expect(gore.chunks.aliveOf('cranium')).toBe(3);
    part.release();
  });
});

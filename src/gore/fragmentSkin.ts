/** A kit stores the undamaged skin once. Give the character shader the donor's surface texels
 * and its original bind coordinates when a rigid fragment needs the same holes and wear.
 * No slicing at runtime, no reference to a pooled skeleton or blood-map layer. */
import * as THREE from 'three';
import type { CharacterInstance, SeveredLimb } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { DevFlags } from '../core/devflags';
import {
  BONE_TEXTURE_SIZE as SIZE, EXTRA_ALL, EXTRA_BEND, EXTRA_BLOOD_MAP, EXTRA_BURN, EXTRA_FIRE, EXTRA_INFO,
  EXTRA_DRAW, EXTRA_OPEN, EXTRA_PARAMS, EXTRA_STRATA, EXTRA_TEXELS, EXTRA_VOLUME, HISTORY_FIRST,
} from '../characters/anatomy/glsl';

const STRIDE = SIZE * SIZE * 4;
type Donor = Pick<CharacterInstance | SeveredLimb, 'mesh'>;

/** Stand-ins (a partial head, for instance) collapse the inverse bind
 * rather than removing a bone from physics. Its intact kit cannot come back. */
export function folded(donor: Donor, bone: number): boolean {
  const inverse = donor.mesh?.skeleton?.boneInverses?.[bone];
  return !!inverse && inverse.getMaxScaleOnAxis() < 0.001;
}

export function missingAnatomy(donor: Donor): number {
  const sk = donor.mesh?.skeleton;
  return sk?.boneMatrices?.[sk.bones.length * 16 + EXTRA_FIRE * 4 + 6] ?? 0;
}

/** Only read while spawning. The draw slot takes its own copy before the donor is released. */
export function fragmentSurface(donor: Donor, missing = 0) {
  const sk = donor.mesh?.skeleton;
  const data = sk?.boneMatrices;
  if (!data || data.length !== STRIDE) return;
  const start = sk.bones.length * 16;
  const info = start + EXTRA_INFO * 4, open = start + EXTRA_OPEN * 4;
  for (let b = B.hips as number; b <= B.footR; b++) if (folded(donor, b)) missing |= 1 << b;
  if (!missing && !data[info] && !data[info + 3] && !data[open] && !data[open + 1]
    && !data[start + EXTRA_BURN * 4 + 1] && !data[start + EXTRA_PARAMS * 4] && !data[start + EXTRA_FIRE * 4 + 5]) return;
  return { data, start, missing };
}

export type FragmentSurface = NonNullable<ReturnType<typeof fragmentSurface>>;

/** Each slot has the character's usual layout. The first unused bone texel carries
 * the mask of missing extremities (a hand and the wrist share a kit piece). */
export class FragmentSkin {
  private readonly data: Float32Array;
  readonly texture: THREE.DataTexture;
  readonly material: THREE.MeshStandardMaterial;

  constructor(skin: THREE.Material, origin: THREE.Vector3, count: number) {
    this.data = new Float32Array(STRIDE * count);
    this.texture = new THREE.DataTexture(this.data, SIZE, SIZE * count, THREE.RGBAFormat, THREE.FloatType);
    const material = this.material = skin.clone() as THREE.MeshStandardMaterial;
    material.defines = { ...material.defines, OP2_SKINNED: 1, OP2_WOUNDS: 1, OP2_WOUND_DISCARD: 1 };
    if (DevFlags.layeredWounds) {
      material.defines.OP2_LAYERED_WOUNDS = 1;
      if (DevFlags.tornSurfaces) material.defines.OP2_TORN_SURFACES = 1;
      if (DevFlags.punctureLining) material.defines.OP2_PUNCTURE_LINING = 1;
    }
    if (DevFlags.armourMarks) material.defines.OP2_KIT_HOLES = 1;
    material.customProgramCacheKey = () => skin.customProgramCacheKey() + ':fragment';
    material.onBeforeCompile = (shader, renderer) => {
      skin.onBeforeCompile(shader, renderer);
      shader.uniforms.boneTexture = { value: this.texture };
      shader.uniforms.uPieceOrigin = { value: origin };
      // Keep uExtraBase relative to ONE skeleton for cutHistory. Offset only the actual fetch.
      const perSlot = (code: string) => code
        .replace('#include <common>', '#include <common>\nflat varying int vPieceSlot;\nvarying float vMissing;')
        .replace('int t = uExtraBase + i;', `int t = uExtraBase + i + vPieceSlot * ${SIZE * SIZE};`);
      shader.vertexShader = perSlot(shader.vertexShader)
        .replace('#include <skinning_pars_vertex>', `
          uniform highp sampler2D boneTexture;
          uniform vec3 uPieceOrigin;
          attribute vec4 skinIndex;
          attribute vec4 skinWeight;`)
        .replace('attribute float aEdge;', 'const float aEdge = 12.0;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vPieceSlot = gl_InstanceID;
          int absent = int(texelFetch(boneTexture, ivec2(0, vPieceSlot * ${SIZE}), 0).x);
          vMissing = 0.0;
          for (int k = 0; k < 4; k++) {
            if ((absent & (1 << int(skinIndex[k]))) != 0) vMissing += skinWeight[k];
          }
          transformed += uPieceOrigin;
          vec3 pieceBind = transformed;
          #define position pieceBind`)
        .replace('#include <morphtarget_vertex>', `#undef position
          transformed -= uPieceOrigin;
          #include <morphtarget_vertex>`);
      shader.fragmentShader = perSlot(shader.fragmentShader)
        .replace('vec3 sAlb = vColorAO.rgb;', 'if (vMissing >= 0.5) discard;\nvec3 sAlb = vColorAO.rgb;')
        .replace('burn = ex.z,', 'burn = max(ex.z, clamp((1.0 - vColor.r) / 0.94, 0.0, 1.0)),');
    };
  }

  write(slot: number, surface?: FragmentSurface): void {
    const at = slot * STRIDE;
    this.data.fill(0, at, at + STRIDE);
    if (surface) {
      const { data, start, missing } = surface;
      this.data[at] = missing;
      this.data.set(data.subarray(start, start + EXTRA_TEXELS * 4), at + start);
      // Carry settled cuts, including older punctures. Leave out momentary pressure and impact pulses.
      this.data.set(data.subarray(start + EXTRA_STRATA * 4, start + EXTRA_ALL * 4), at + start + EXTRA_STRATA * 4);
      this.data.set(data.subarray(start + EXTRA_BEND * 4, start + EXTRA_VOLUME * 4), at + start + EXTRA_BEND * 4);
      // Puncture pairs can extend below the blade archive into the spare texels.
      const tail = start + EXTRA_DRAW * 4;
      if (tail <= HISTORY_FIRST * 4) this.data.set(data.subarray(tail), at + tail);
      this.data[at + start + EXTRA_BLOOD_MAP * 4] = 0;
      this.data[at + start + EXTRA_PARAMS * 4 + 1] = 0;
      this.data[at + start + EXTRA_FIRE * 4 + 4] = 0;
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}

/** A thrown trunk piece owns one instance. SliceField disposes that instance at retirement. */
export function dressFragment(mesh: THREE.Mesh, origin: THREE.Vector3, surface?: FragmentSurface): void {
  if (!surface || !Array.isArray(mesh.material) || !mesh.geometry.hasAttribute('skinWeight')) return;
  const skin = new FragmentSkin(mesh.material[0]!, origin, 1);
  skin.write(0, surface);
  mesh.material[0] = skin.material;
  (mesh as THREE.InstancedMesh).addEventListener('dispose', () => skin.dispose());
}

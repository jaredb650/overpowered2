/**
 * The one material every stump is drawn with (docs/notes/stumps.md). A wet physical material like gore's loose pieces
 * (`ChunkField.ensure`), with what a vertex is made of read from two attributes the kit writes:
 *
 *   aTis   how much of the muscle grain, the brain's folds, the bone's pitting and the brain's cut section it takes
 *   aCoat  how wet it is, how much of the body's own neck colour and head colour it is multiplied by, and how much
 *          blood lies over it (drawn with a ragged edge, so a stain does not follow the triangles)
 *
 * The grain, folds and pitting are drawn per pixel from the position on the model, so a stump of two or three thousand
 * triangles still has detail up close and needs no texture. One draw call a stump.
 */
import { FACE_BLOOD_COLOR, FACE_BLOOD_PARS } from './faceBloodShader';
import { TISSUE_NOISE } from '../../characters/anatomy/tissue';
import * as THREE from 'three';
import { registerCharredResolver } from '../../characters/material';

export interface StumpLook {
  /** The body's covering on the neck and on the head (skin, or the hood over it), sRGB. */
  neck: THREE.ColorRepresentation;
  head: THREE.ColorRepresentation;
  /** 'dead' is the Husk's flesh: dried dark and brown, the blood near black. */
  look?: 'fresh' | 'dead';
  /** Burnt black and dry, swapped in by `charKit` when a body burns past the char threshold. */
  charred?: boolean;
  /**
   * A torn limb (limbs.ts): its muscle is drawn as fibres standing apart, dark between them, with pale threads of sinew
   * through it. The head and neck stumps are cut across the grain and keep the plain look.
   */
  limb?: boolean;
  /**
   * A stump whose vertices move (the head canyon's soft halves, headCanyon.ts): the grain, folds and pitting are drawn
   * from an `aRest` attribute, the vertices' places as built, so they do not swim over it.
   */
  rest?: boolean;
}

export type StumpPatch = <T extends THREE.MeshStandardMaterial>(m: T) => T;

export interface StumpMaterialMeta {
  neck: THREE.Color;
  head: THREE.Color;
  look: 'fresh' | 'dead';
  charred: boolean;
  limb: boolean;
  rest: boolean;
  patch?: StumpPatch;
}

const VERT_PARS = /* glsl */ `
attribute vec4 aTis;
attribute vec4 aCoat;
varying vec4 vStumpTis;
varying vec4 vStumpCoat;
varying vec3 vStumpAt;
`;

const FRAG_PARS = /* glsl */ `
varying vec4 vStumpTis;
varying vec4 vStumpCoat;
varying vec3 vStumpAt;
uniform vec3 uStumpNeck;
uniform vec3 uStumpHead;
uniform float uStumpDead;
uniform float uStumpChar;
uniform float uStumpLimb;
float stumpHeight = 0.0;
float stumpFold = 0.0;
float stumpWet = 0.0;
${TISSUE_NOISE}
`;

const FRAG_COLOR = /* glsl */ `
{
  vec3 sp = vStumpAt;
  float wet = vStumpCoat.x;
  // The body's own colours, where this is still its skin or hood.
  diffuseColor.rgb *= mix(vec3(1.0), uStumpNeck, vStumpCoat.y) * mix(vec3(1.0), uStumpHead, vStumpCoat.z);
  // Brain: folds as thin dark lines where a warped noise crosses zero, the gyri between them swelling.
  float warp = stumpNoise(sp * 22.0 + 3.0);
  float sulcus = brainGroove(sp, warp) * vStumpTis.y;
  stumpFold = sulcus;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.004, 0.008), sulcus * 0.94);
  diffuseColor.rgb *= 1.0 + vStumpTis.y * 0.12 * stumpNoise(sp * 150.0);
  // A brain cut across: the same folds seen in section, grey-pink cortex in ribbons through the white, a dark line down each.
  float fold2 = 1.0 - abs(stumpNoise(vec3(sp.x * 52.0, sp.y * 44.0, sp.z * 52.0) + warp * 1.3));
  float ribbon = smoothstep(0.52, 0.7, fold2);
  vec3 section = mix(vec3(0.80, 0.60, 0.40), vec3(0.46, 0.13, 0.10), ribbon);
  section = mix(section, vec3(0.2, 0.012, 0.018), smoothstep(0.9, 0.98, fold2));
  diffuseColor.rgb = mix(diffuseColor.rgb, section * (0.9 + 0.2 * stumpNoise(sp * 130.0)), vStumpTis.w);
  // Muscle: grain running up the neck, which a cut across shows end on as stipple.
  float grain = stumpNoise(vec3(sp.x * 330.0, sp.y * 42.0, sp.z * 330.0));
  float bundle = stumpNoise(sp * 85.0);
  diffuseColor.rgb *= 1.0 + vStumpTis.x * (grain * 0.34 + bundle * 0.22);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.3, 0.22), vStumpTis.x * smoothstep(0.62, 0.95, bundle * grain + 0.35) * 0.22);
  // Torn along the grain (a limb): the fibres stand apart with dark between them, and pale sinew runs through in threads.
  float torn = uStumpLimb * vStumpTis.x;
  float strand = stumpNoise(vec3(sp.x * 470.0, sp.y * 26.0, sp.z * 470.0) + warp * 0.9);
  float cleft = smoothstep(0.1, -0.55, strand);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.2, 0.06, 0.08), torn * cleft * 0.85);
  float sinew = smoothstep(0.7, 0.92, stumpNoise(vec3(sp.x * 250.0 + 9.0, sp.y * 15.0, sp.z * 250.0) + warp * 0.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.42, 0.36), torn * sinew * 0.5);
  // Bone: pitted, and stained where blood has soaked into it.
  float pit = stumpNoise(sp * 210.0);
  float stain = smoothstep(0.05, 0.6, stumpNoise(sp * 46.0 + 7.0) + 0.25 * pit);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.16, 0.12), vStumpTis.z * stain * 0.55);
  diffuseColor.rgb *= 1.0 - vStumpTis.z * 0.22 * smoothstep(0.2, 0.8, pit);
  // Anything wet is uneven: thicker and darker in places.
  float film = stumpNoise(sp * 120.0 + 11.0);
  diffuseColor.rgb *= 1.0 - wet * 0.16 * film;
  stumpHeight = -sulcus * 1.4 - vStumpTis.w * smoothstep(0.86, 0.98, fold2) * 0.6 + vStumpTis.x * (grain * 0.13 + bundle * 0.03) + vStumpTis.z * pit * 0.5 + wet * film * 0.1
    + torn * (0.7 * sinew - 0.9 * cleft);
  // Blood over a dry surface: run down in streaks, its edge ragged, thick and dark in places.
  float run = 0.6 * stumpNoise(vec3(sp.x * 75.0, sp.y * 11.0, sp.z * 75.0)) + 0.4 * stumpNoise(vec3(sp.x * 210.0, sp.y * 34.0, sp.z * 210.0));
  float edge = 0.5 + 0.42 * run;
  float bled = smoothstep(edge - 0.05, edge + 0.05, vStumpCoat.w);
  vec3 blood = mix(vec3(0.25, 0.004, 0.006), vec3(0.06, 0.001, 0.002), smoothstep(-0.5, 0.6, film + 0.6 * (vStumpCoat.w - 0.5)));
  diffuseColor.rgb = mix(diffuseColor.rgb, blood, bled * 0.94);
  stumpWet = max(wet, bled);
  stumpHeight += bled * 0.5;
  // Dead flesh: dried dark and gone brown and grey, nothing bright red left, the blood near black.
  float lum = dot(diffuseColor.rgb, vec3(0.4, 0.4, 0.2));
  float pale = smoothstep(0.08, 0.5, lum);
  vec3 dead = mix(vec3(0.085, 0.022, 0.014), vec3(0.46, 0.42, 0.30), pale) * (0.55 + lum * 0.9);
  dead = mix(dead, dead * vec3(0.8, 1.0, 0.75), 0.5 + 0.5 * stumpNoise(sp * 30.0 + 5.0));
  float tinted = max(vStumpCoat.y, vStumpCoat.z) * (1.0 - bled);
  diffuseColor.rgb = mix(diffuseColor.rgb, dead, uStumpDead * (1.0 - tinted) * 0.9);
  // Burnt flesh: matte charcoal-brown all over, bone a hair paler than meat.
  vec3 charredCol = vec3(0.055, 0.036, 0.028) * (0.35 + lum * 1.6 + vStumpTis.z * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, charredCol, uStumpChar);
}
`;

const FRAG_ROUGH = /* glsl */ `
roughnessFactor = mix(mix(0.72, 0.3, stumpWet) + stumpFold * 0.12 + uStumpDead * 0.22 * stumpWet, 0.88, uStumpChar);
`;

/** Tilts the shading normal by the height drawn above, from its screen derivatives: no tangents, no UVs. */
const FRAG_NORMAL = /* glsl */ `
{
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec2 dh = vec2(dFdx(stumpHeight), dFdy(stumpHeight)) * 0.0011;
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  normal = normalize(abs(det) * normal - grad);
}
`;

const FRAG_COAT = /* glsl */ `
#ifdef USE_CLEARCOAT
material.clearcoat *= stumpWet * (1.0 - 0.7 * uStumpDead) * (1.0 - uStumpChar);
#endif
`;

/** A breath of each surface's own colour, as gore's loose meat has: dark red on a dark blue-lit floor reads as nothing. */
const FRAG_GLOW = /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * 0.055 * (1.0 - 0.6 * uStumpDead) * (1.0 - uStumpChar);
`;

const unpatchedCache = new Map<string, THREE.MeshPhysicalMaterial>();
const patchedCaches = new WeakMap<StumpPatch, Map<string, THREE.MeshPhysicalMaterial>>();
const materialMeta = new WeakMap<THREE.Material, StumpMaterialMeta>();

/** Metadata for a stump material (used by far-batch baking and charred material swapping). */
export function stumpMaterialInfo(material: THREE.Material): StumpMaterialMeta | undefined {
  return materialMeta.get(material);
}

registerCharredResolver(material => {
  const meta = materialMeta.get(material);
  if (!meta || meta.charred) return null;
  return stumpMaterial({ neck: meta.neck, head: meta.head, look: meta.look, charred: true, limb: meta.limb, rest: meta.rest }, meta.patch);
});

/**
 * The material for a body of these colours. `patch` is `ctx.render.materials.patch`, which lights it as everything else in
 * the world is lit; leave it out only where there is no renderer (tests). One material per set of colours per patcher,
 * shared by every stump on such a body.
 */
export function stumpMaterial(look: StumpLook, patch?: StumpPatch, faceAge?: THREE.Vector2): THREE.MeshPhysicalMaterial {
  const neck = new THREE.Color(look.neck);
  const head = new THREE.Color(look.head);
  const dead = look.look === 'dead' ? 1 : 0;
  const charred = look.charred ? 1 : 0;
  const limb = look.limb ? 1 : 0;
  const rest = look.rest === true;
  const key = `${neck.getHexString()}|${head.getHexString()}|${dead}|${charred}|${limb}|${rest ? 1 : 0}`;
  let bucket = unpatchedCache;
  if (patch) {
    let foundBucket = patchedCaches.get(patch);
    if (!foundBucket) {
      foundBucket = new Map();
      patchedCaches.set(patch, foundBucket);
    }
    bucket = foundBucket;
  }
  const found = bucket.get(key);
  if (found && !faceAge) return found;
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.5, metalness: 0, clearcoat: 0.32, clearcoatRoughness: 0.3,
  });
  m.name = charred ? 'stump:charred' : 'stump';
  const uniforms = {
    uStumpNeck: { value: neck },
    uStumpHead: { value: head },
    uStumpDead: { value: dead },
    uStumpChar: { value: charred },
    uStumpLimb: { value: limb },
  };
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    if (faceAge) shader.uniforms.uFaceAge = { value: faceAge };
    // Loose folds keep this material when they enter ChunkField. Only the red
    // instance channel is a tint. Green and blue carry time and per-piece data.
    if (rest) shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `
      #include <color_vertex>
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb = color.rgb * instanceColor.r;
      #endif`);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}${rest ? 'attribute vec3 aRest;\n' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvStumpTis = aTis;\nvStumpCoat = aCoat;\nvStumpAt = ${rest ? 'aRest' : 'position'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}${faceAge ? FACE_BLOOD_PARS : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR}${faceAge ? FACE_BLOOD_COLOR : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAG_ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL}`)
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n#ifdef USE_CLEARCOAT\nclearcoatNormal = normalize(mix(nonPerturbedNormal, normal, 0.65));\n#endif')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${FRAG_COAT}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAG_GLOW}`);
  };
  m.customProgramCacheKey = () => faceAge ? 'op2-stump-face' : rest ? 'op2-stump-rest' : 'op2-stump';
  const out = patch ? (patch(m) ?? m) : m;
  materialMeta.set(out, { neck, head, look: look.look ?? 'fresh', charred: Boolean(look.charred), limb: Boolean(look.limb), rest, patch });
  if (!faceAge) bucket.set(key, out);
  return out;
}

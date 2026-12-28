/** The solid edges' own material: the palette and the light of lookGlsl.ts on the vertices of walls.ts. */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import { DevFlags } from '../../../core/devflags';
import { CAVITY_VERTEX, EXTRA_FIRE, EXTRA_PARAMS, FIRE_REACH, OPEN_COMMON, WOUND_COMMON, WOUND_REGION } from '../glsl';
import { FLESH_LIGHT, FLESH_LOOK, FLESH_MARK } from './lookGlsl';
import { Flesh } from './walls';

const FRAG_PARS = /* glsl */ `
varying vec4 vFlesh;
varying vec4 vFleshTint;
varying vec3 vRest;
varying vec3 vRestN;
varying vec2 vState;
varying vec3 vPaint;
uniform sampler2D tDetail;
#ifdef OP2_PAINTED
uniform sampler2D tAtlasA;
#endif
${FLESH_LOOK}
vec4 op2TriF(vec3 p, vec3 w) {
  return texture2D(tDetail, p.zy) * w.x + texture2D(tDetail, p.xz) * w.y + texture2D(tDetail, p.xy) * w.z;
}
vec3 op2BumpF(vec3 pos, vec3 n, float h, float face) {
  vec3 sx = dFdx(pos), sy = dFdy(pos), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;

/** A skull broken away, or a stab right through, takes the edge of whatever was there before it. */
const GONE = /* glsl */ `
#ifdef OP2_WORN
{
  float under;
  vec4 lost = op2Opens(vRest, 1, 0.0, under);
  if (vHead > 0.5 && lost.w > 1.5 && lost.w < 2.5 && lost.x > OP2_OPEN_SKIN + 0.12) discard;
}
#endif
`;

const FRAG_SURFACE = /* glsl */ `
int op2Code = int(vFlesh.x + 0.5);
vec3 tw = pow(abs(normalize(vRestN)), vec3(4.0));
tw /= tw.x + tw.y + tw.z;
vec4 micro = op2TriF(vRest * 11.0, tw), macro = op2TriF(vRest * 2.3 + 0.23, tw);
float fu = vFlesh.y, fv = vFlesh.z;
int fkind = int(vFleshTint.w + 0.5);
Op2Flesh fl;
float op2Lit = 1.0;
// His own colour there: out of his texture, if that is where it is.
vec3 ownTint = vFleshTint.rgb;
#ifdef OP2_PAINTED
if (vPaint.z > 0.5) ownTint = textureLod(tAtlasA, vPaint.xy, 1.0).rgb;
#endif
if (op2Code == ${Flesh.hem}) {
  // Cloth torn through: its own colour, the threads in it pale where the dye never reached, soaked from the edge.
  float weave = texture2D(tDetail, vec2(fu * 44.0, fv * 0.6)).g, thread = texture2D(tDetail, vec2(fu * 90.0, fv * 0.21 + 0.4)).a;
  vec3 own = ownTint;
  float edge = smoothstep(0.12, 0.42, fv) * (1.0 - smoothstep(0.7, 1.0, fv));
  if (fkind == 2) {
    // Painted plate, broken: its own paint, chipped to dark primer, with the steel bright only along the very break.
    float lineAt = smoothstep(0.3, 0.42, fv) * (1.0 - smoothstep(0.46, 0.6, fv)) * smoothstep(0.35, 0.6, micro.g + macro.r * 0.4);
    fl.alb = mix(mix(own, vec3(0.035, 0.037, 0.041), edge * 0.8), vec3(0.24, 0.245, 0.255), lineAt * 0.75); fl.rough = 0.42; fl.h = 0.0; fl.wet = 0.0;
    op2Glaze(fl, 0.4 + macro.a, 0.75);
  } else {
    fl.alb = mix(own * 1.1 + 0.006, own * 1.35 + vec3(0.075, 0.064, 0.058), edge * smoothstep(0.5, 0.78, thread));
    fl.rough = 0.86; fl.h = (weave - 0.5) * 0.0009; fl.wet = 0.0;
    float soak = smoothstep(0.25, 0.75, macro.a * 0.6 + macro.r * 0.25 + 0.5 + (fv - 0.5) * 0.3);
    fl.alb = mix(fl.alb, fl.alb * vec3(0.34, 0.06, 0.055) + vec3(0.050, 0.0013, 0.0017), soak * 0.9);
    fl.rough = mix(0.88, 0.55, soak);
    fl.wet = soak * 0.3;
  }
} else if (op2Code == ${Flesh.under}) {
  // The skin the shirt covered: bruised and smeared, and it is skin.
  fl.alb = mix(vec3(0.19, 0.070, 0.048), vec3(0.30, 0.135, 0.096), macro.r) * (0.80 + 0.4 * micro.a);
  // Blood has run and been smeared under the shirt, thick here and rubbed thin there.
  float smeared = smoothstep(0.30, 0.62, macro.a * 0.55 + op2TriF(vRest * vec3(6.0, 1.6, 6.0) + 0.37, tw).a * 0.45);
  fl.alb = mix(fl.alb, fl.alb * vec3(0.45, 0.06, 0.055) + vec3(0.052, 0.0013, 0.0017), 0.35 + 0.6 * smeared);
  fl.alb = mix(fl.alb, vec3(0.13, 0.009, 0.009), (1.0 - smoothstep(0.0, 0.020, fv)) * 0.85);
  fl.rough = 0.46; fl.h = (micro.a - 0.5) * 0.0004; fl.wet = 0.2;
  op2Glaze(fl, 0.35 + macro.a, 0.86);
  // Smeared, not pooled: it does not catch a lamp in sparks.
  fl.rough = 0.82; fl.h *= 0.3; fl.wet = 0.0;
} else if (op2Code == ${Flesh.skin}) {
  // Under a shirt the outside of the lip is that skin; on a bare body it is the body's own.
  vec3 own = fkind == 0 ? ownTint : mix(vec3(0.27, 0.125, 0.088), vec3(0.36, 0.19, 0.138), macro.r);
  own = mix(own, own * vec3(0.42, 0.07, 0.06) + vec3(0.060, 0.0014, 0.0019), 0.55 + 0.42 * smoothstep(0.35, 0.65, macro.a));
  #ifdef OP2_HANGS
  fl = op2Section(vRest.xy, fu, fv, own, micro, macro);
  #else
  fl = op2Section(vec2(fu, fv * 0.024), fu, fv, own, micro, macro);
  #endif
  op2Lit = 1.0 - 0.5 * smoothstep(0.72, 1.0, fv);
} else if (op2Code == ${Flesh.muscle}) {
  fl = op2Muscle(vFlesh.w, fu, micro, macro);
  // Torn across its fibres the ends of them show: blunt wet knots, each with a pale rim.
  float ends = smoothstep(0.38, 0.72, vFleshTint.r) * smoothstep(0.10, 0.2, fv) * (1.0 - smoothstep(0.86, 0.96, fv));
  if (ends > 0.0) {
    vec3 kq = vRest * vec3(9.0, 11.0, 9.0);
    vec2 kn = vec2(kq.x + kq.z, kq.y);
    float knot = texture2D(tDetail, kn * 0.55).a * 0.6 + texture2D(tDetail, kn * 1.35 + 0.4).a * 0.4;
    float top = smoothstep(0.42, 0.62, knot), ring = 1.0 - smoothstep(0.0, 0.07, abs(knot - 0.47));
    vec3 cutEnd = mix(vec3(0.050, 0.0026, 0.0030), vec3(0.21, 0.022, 0.018), top) + vec3(0.12, 0.052, 0.038) * ring * 0.55;
    fl.alb = mix(fl.alb, cutEnd, ends); fl.h = mix(fl.h, (knot - 0.5) * 0.004, ends);
  }
  // Torn ends are pulped and paler; its underside is the sheath it lay on.
  float torn = smoothstep(0.1, 0.3, fv) * (1.0 - smoothstep(0.5, 0.9, fv));
  fl.alb = mix(fl.alb, fl.alb * 1.12 + vec3(0.020, 0.0035, 0.0028), torn);
  op2Lit = 1.0 - 0.45 * smoothstep(0.6, 1.0, fv);
} else if (op2Code == ${Flesh.web}) {
  fl = op2Muscle(vFlesh.w, fu, micro, macro);
  fl.alb = mix(fl.alb, vec3(0.30, 0.080, 0.060), 0.22 * smoothstep(0.1, 0.4, fv));
  op2Lit = 0.9;
} else if (op2Code == ${Flesh.bone}) {
  fl = op2Bone(fv, micro, macro);
} else {
  // A strand: stretched fibre, pale at its thin end.
  fl.alb = mix(vec3(0.13, 0.008, 0.007), vec3(0.32, 0.085, 0.060), fu * 0.7 + micro.r * 0.3);
  fl.rough = 0.24; fl.h = 0.0; fl.wet = 0.8;
  op2Glaze(fl, macro.a, 0.4);
}
// How deep in him it is.
#ifdef OP2_WORN
op2Lit *= mix(0.17, 1.0, pow(op2Sky(vRest), 1.35));
#endif
float op2Char = vState.x, op2Wet = fl.wet * (1.0 - 0.8 * vState.y);
fl.alb *= mix(vec3(1.0), vec3(0.62, 0.50, 0.49), vState.y * (op2Code == ${Flesh.bone} ? 0.35 : 1.0));
fl.rough = mix(fl.rough, max(fl.rough, 0.6), vState.y);
fl.alb = mix(fl.alb, mix(vec3(0.052, 0.034, 0.026), vec3(0.018, 0.014, 0.012), micro.a), op2Char);
fl.rough = mix(fl.rough, 0.9, op2Char);
diffuseColor.rgb = fl.alb;
`;

/** `skinned`: on a body's own skeleton, which carries how burnt and how dry he is. Otherwise two uniforms do. */
export function createFleshMaterial(ctx: Ctx, detail: THREE.Texture, extraBase: number, skinned = true, atlas: THREE.Texture | null = null): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  if (!skinned) {
    material.defines = { ...material.defines, OP2_HANGS: 1 };
    // A flap lying flat on him wins over the skin it lies on, or the two would show through each other in specks.
    material.polygonOffset = true; material.polygonOffsetFactor = -1.5; material.polygonOffsetUnits = -6;
  }
  if (atlas) material.defines = { ...material.defines, OP2_PAINTED: 1 };
  const state = { value: new THREE.Vector2(0, 0) };
  material.userData.state = state;
  const moves = skinned && DevFlags.cavitation > 0;
  material.onBeforeCompile = shader => {
    shader.uniforms.tDetail = { value: detail };
    if (atlas) shader.uniforms.tAtlasA = { value: atlas };
    if (skinned) shader.uniforms.uExtraBase = { value: extraBase };
    else shader.uniforms.uState = state;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aFlesh;
attribute vec4 aTint;
attribute vec3 aPaint;
${skinned ? 'attribute vec4 aOut;' : ''}
varying vec3 vPaint;
varying vec4 vFlesh;
varying vec4 vFleshTint;
varying vec3 vRest;
varying vec3 vRestN;
varying vec2 vState;
${skinned ? 'flat varying float vHead;' : 'uniform vec2 uState;\nattribute vec3 aRest;'}`)
      .replace('#include <skinning_pars_vertex>', skinned ? `#include <skinning_pars_vertex>
uniform int uExtraBase;
#ifndef OP2_FIRE_REACH
#define OP2_FIRE_REACH ${FIRE_REACH.toFixed(2)}
#endif
${WOUND_COMMON}
${WOUND_REGION.replace('attribute float aEdge;', '')}
${moves ? CAVITY_VERTEX : ''}
${OPEN_COMMON}` : '#include <skinning_pars_vertex>')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vFlesh = aFlesh;
vPaint = aPaint;
vFleshTint = vec4(aTint.rgb / 255.0, aTint.w);
vRest = ${skinned ? 'position' : 'aRest'};
vRestN = normal;
${skinned ? `{
  vHead = step(3.5, skinIndex.x) * step(skinIndex.x, 4.5);
  vec4 ex = op2Extra(${EXTRA_PARAMS});
  float burnt = 0.0;
  if (ex.z > 0.001) {
    vec4 at = op2Extra(${EXTRA_FIRE});
    float from = at.w > 0.5 ? 0.21 + clamp(distance(position, at.xyz) / OP2_FIRE_REACH, 0.0, 1.0) * 0.72 : 0.5;
    burnt = smoothstep(-0.1, 0.08, min(ex.z, 1.0) * 1.45 - 0.2 - from);
  }
  vState = vec2(max(burnt, smoothstep(OP2_OPEN_SKIN - 0.15, OP2_OPEN_SKIN + 0.1, op2FireOpen(position, 0.5))), op2Extra(${EXTRA_FIRE + 1}).w);
  // Being vaporized there is nothing solid left of him.
  if (ex.z > 1.02) transformed = vec3(0.0);
  ${moves ? 'vec3 tilt = vec3(0.0);\n  if (aOut.w > 0.5) transformed += op2Cavity(position, normalize(aOut.xyz), 0.0, tilt);' : ''}
}` : 'vState = uState;'}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${skinned ? `#define OP2_WORN\nflat varying float vHead;\nuniform highp sampler2D boneTexture;\nuniform int uExtraBase;\n${WOUND_COMMON}\n${OPEN_COMMON}` : ''}\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', GONE + FRAG_SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fl.rough;')
      .replace('#include <normal_fragment_maps>', 'normal = op2BumpF(-vViewPosition, normal, fl.h, faceDirection);')
      .replace('#include <aomap_fragment>', FLESH_LIGHT)
      .replace('#include <dithering_fragment>', FLESH_MARK);
  };
  material.customProgramCacheKey = () => `op2flesh13${skinned}${!!atlas}`;
  return ctx.render.materials?.patch?.(material) ?? material;
}

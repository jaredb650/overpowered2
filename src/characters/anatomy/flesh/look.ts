/** The solid edges' own material: the palette and the light of lookGlsl.ts on the vertices of walls.ts. */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import { DevFlags } from '../../../core/devflags';
import { CAVITY_VERTEX, EXTRA_FIRE, EXTRA_PARAMS, FIRE_REACH, OPEN_COMMON, WOUND_COMMON, WOUND_REGION } from '../glsl';
import { FLESH_LIGHT, FLESH_LOOK } from './lookGlsl';
import { Flesh } from './walls';

const FRAG_PARS = /* glsl */ `
varying vec4 vFlesh;
varying vec4 vFleshTint;
varying vec3 vRest;
varying vec3 vRestN;
varying vec2 vState;
uniform sampler2D tDetail;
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

const FRAG_SURFACE = /* glsl */ `
int op2Code = int(vFlesh.x + 0.5);
vec3 tw = pow(abs(normalize(vRestN)), vec3(4.0));
tw /= tw.x + tw.y + tw.z;
vec4 micro = op2TriF(vRest * 11.0, tw), macro = op2TriF(vRest * 2.3 + 0.23, tw);
float fu = vFlesh.y, fv = vFlesh.z;
int fkind = int(vFleshTint.w + 0.5);
Op2Flesh fl;
float op2Lit = 1.0;
if (op2Code == ${Flesh.hem}) {
  // Cloth torn through: its own colour, the threads in it pale where the dye never reached, soaked from the edge.
  float weave = texture2D(tDetail, vec2(fu * 44.0, fv * 0.6)).g, thread = texture2D(tDetail, vec2(fu * 90.0, fv * 0.21 + 0.4)).a;
  vec3 own = vFleshTint.rgb;
  float edge = smoothstep(0.12, 0.42, fv) * (1.0 - smoothstep(0.7, 1.0, fv));
  if (fkind == 2) {
    fl.alb = mix(own, vec3(0.36, 0.37, 0.39), edge * 0.8); fl.rough = 0.4; fl.h = 0.0; fl.wet = 0.0;
    op2Glaze(fl, macro.a, 0.35);
  } else {
    fl.alb = mix(own * 1.15 + 0.012, own * 1.7 + vec3(0.115, 0.10, 0.09), edge * smoothstep(0.34, 0.7, thread));
    fl.rough = 0.86; fl.h = (weave - 0.5) * 0.0009; fl.wet = 0.0;
    float soak = smoothstep(0.25, 0.75, macro.a * 0.6 + macro.r * 0.25 + 0.36 + (fv - 0.5) * 0.3);
    fl.alb = mix(fl.alb, fl.alb * vec3(0.6, 0.12, 0.11) + vec3(0.13, 0.003, 0.004), soak * 0.88);
    fl.rough = mix(0.86, 0.38, soak);
    fl.wet = soak * 0.3;
  }
} else if (op2Code == ${Flesh.under}) {
  // The skin the shirt covered: bruised and smeared, and it is skin.
  fl.alb = mix(vec3(0.50, 0.29, 0.215), vec3(0.60, 0.375, 0.29), macro.r) * (0.9 + 0.2 * micro.a);
  fl.alb = mix(fl.alb, vec3(0.44, 0.10, 0.09), (1.0 - smoothstep(0.0, 0.017, fv)) * 0.72);
  fl.rough = 0.46; fl.h = (micro.a - 0.5) * 0.0004; fl.wet = 0.2;
  op2Glaze(fl, 0.15 + macro.a, 0.72);
} else if (op2Code == ${Flesh.skin}) {
  // Under a shirt the outside of the lip is that skin; on a bare body it is the body's own.
  vec3 own = fkind == 0 ? vFleshTint.rgb : mix(vec3(0.50, 0.29, 0.215), vec3(0.60, 0.375, 0.29), macro.r);
  own = mix(own, own * vec3(0.8, 0.22, 0.2) + vec3(0.09, 0.003, 0.004), 0.5 + 0.3 * macro.a);
  fl = op2Section(fu, fv, own, micro, macro);
  op2Lit = 1.0 - 0.5 * smoothstep(0.72, 1.0, fv);
} else if (op2Code == ${Flesh.muscle}) {
  fl = op2Muscle(fv * 0.034, fu, micro, macro);
  // Torn ends are pulped and paler; its underside is the sheath it lay on.
  float torn = smoothstep(0.1, 0.3, fv) * (1.0 - smoothstep(0.5, 0.9, fv));
  fl.alb = mix(fl.alb, fl.alb * 1.12 + vec3(0.055, 0.014, 0.011), torn);
  op2Lit = 1.0 - 0.45 * smoothstep(0.6, 1.0, fv);
} else if (op2Code == ${Flesh.web}) {
  fl = op2Muscle(fv * 0.012, fu, micro, macro);
  fl.alb = mix(fl.alb, vec3(0.62, 0.235, 0.18), 0.26 * smoothstep(0.1, 0.4, fv));
  op2Lit = 0.9;
} else if (op2Code == ${Flesh.bone}) {
  fl = op2Bone(fv, micro, macro);
} else {
  // A strand: stretched fibre, pale at its thin end.
  fl.alb = mix(vec3(0.34, 0.03, 0.026), vec3(0.62, 0.23, 0.17), fu * 0.7 + micro.r * 0.3);
  fl.rough = 0.24; fl.h = 0.0; fl.wet = 0.8;
  op2Glaze(fl, macro.a, 0.4);
}
float op2Char = vState.x, op2Wet = fl.wet * (1.0 - 0.8 * vState.y);
fl.alb *= mix(vec3(1.0), vec3(0.62, 0.50, 0.49), vState.y * (op2Code == ${Flesh.bone} ? 0.35 : 1.0));
fl.rough = mix(fl.rough, max(fl.rough, 0.6), vState.y);
fl.alb = mix(fl.alb, mix(vec3(0.052, 0.034, 0.026), vec3(0.018, 0.014, 0.012), micro.a), op2Char);
fl.rough = mix(fl.rough, 0.9, op2Char);
diffuseColor.rgb = fl.alb;
`;

/** `skinned`: on a body's own skeleton, which carries how burnt and how dry he is. Otherwise two uniforms do. */
export function createFleshMaterial(ctx: Ctx, detail: THREE.Texture, extraBase: number, skinned = true): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const state = { value: new THREE.Vector2(0, 0) };
  material.userData.state = state;
  const moves = skinned && DevFlags.cavitation > 0;
  material.onBeforeCompile = shader => {
    shader.uniforms.tDetail = { value: detail };
    if (skinned) shader.uniforms.uExtraBase = { value: extraBase };
    else shader.uniforms.uState = state;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aFlesh;
attribute vec4 aTint;
varying vec4 vFlesh;
varying vec4 vFleshTint;
varying vec3 vRest;
varying vec3 vRestN;
varying vec2 vState;
${skinned ? '' : 'uniform vec2 uState;\nattribute vec3 aRest;'}`)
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
vFleshTint = vec4(aTint.rgb / 255.0, aTint.w);
vRest = ${skinned ? 'position' : 'aRest'};
vRestN = normal;
${skinned ? `{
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
  ${moves ? 'vec3 tilt = vec3(0.0);\n  transformed += op2Cavity(position, normal, 0.0, tilt);' : ''}
}` : 'vState = uState;'}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', FRAG_SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fl.rough;')
      .replace('#include <normal_fragment_maps>', 'normal = op2BumpF(-vViewPosition, normal, fl.h, faceDirection);')
      .replace('#include <aomap_fragment>', FLESH_LIGHT);
  };
  material.customProgramCacheKey = () => `op2flesh13${skinned}`;
  return ctx.render.materials?.patch?.(material) ?? material;
}

/**
 * The skin seen from inside, in one cheap draw that does two jobs for an opened body.
 *
 * In the main pass its back faces are the far wall of the body: what a hole looks onto past the flesh. The skin itself
 * cannot do that, because going double-sided costs a body a third of its shading. Drawn after the skin, this loses the
 * depth test everywhere but in the holes.
 *
 * In the moon's depth pass it is the shadow, holes and all. That pass draws every caster with one plain material, which
 * knows nothing of wounds, and the skin's own program cannot stand in because it samples the map being drawn. The moon is
 * the only orthographic camera a body ever sees, so `isOrthographic` tells the two apart.
 */
import * as THREE from 'three';
import { DevFlags } from '../../core/devflags';
import { Gore13 } from '../../core/gore13';
import { FLESH_SIGHT } from './flesh/fieldGlsl';
import { BURN_SHRINK_VERTEX, CAVITY_VERTEX, EXTRA_PARAMS, OPEN_COMMON, OPEN_PATCHES, OPEN_PINCH_VERTEX, WOUND_COMMON, WOUND_REGION, WOUND_VERTEX_LOOP } from './glsl';

/** The far wall shrinks with the skin of a burnt body (material.ts, the charred look), or it would stand out round it. */
const SHRINKS = DevFlags.burnLook;
/**
 * The far wall is cut wherever the skin is open (glsl.ts, `OPEN_COMMON`), as the skin is, and is drawn as the wet dark
 * inside of a body and not as flat black (gore overhaul 2, stage 1; `?underskin=0` for the old).
 */
const OPENS = DevFlags.underSkin;
/** The far wall swells with the skin round a rifle round (gore/cavitation.ts), or the hole's rim would lift off it. */
const CAVITY = DevFlags.cavitation > 0;

const VERT_PARS = /* glsl */ `
varying vec3 vBind;
varying float vWoundNear;
varying float vFacing;
flat varying int vRegion;
${OPENS ? 'varying vec2 vOpenNear;\nvarying vec3 vViewAt;' : ''}
${Gore13.solid ? 'varying vec4 vToEye;' : ''}
`;

const VERT_SKIN_PARS = /* glsl */ `
uniform int uExtraBase;
${WOUND_COMMON}
${WOUND_REGION}
${SHRINKS || OPENS || CAVITY ? 'attribute vec4 aMat;' : ''}
${CAVITY ? CAVITY_VERTEX : ''}
${SHRINKS ? BURN_SHRINK_VERTEX : ''}
${OPENS ? `${OPEN_COMMON}\n${OPEN_PINCH_VERTEX}` : ''}
`;

const VERT_MAIN = /* glsl */ `
vBind = position;
vRegion = op2Region();
vec3 op2Push = vec3(0.0), op2Tilt = vec3(0.0);
float op2Near = -1.0;
${WOUND_VERTEX_LOOP}
${CAVITY ? 'op2Push += op2Cavity(position, normal, aMat.g, op2Tilt);' : ''}
vWoundNear = op2Near;
transformed += op2Push;
${SHRINKS ? 'transformed += op2BurnShrink(position, normal, aMat.g);' : ''}
${OPENS ? `// x: within reach of an opening; y: plate, which fire does not open.
vOpenNear = vec2(op2OpenNear(position, aEdge * 0.01 + 0.03), aMat.g);
if (vOpenNear.x > 0.0) transformed += op2SkinPinch(position, vRegion, aMat.g, 0.0) + op2FireCling(position, normal, aMat.g);` : ''}
`;

const VERT_FACING = /* glsl */ `
vFacing = dot(normalize(transformedNormal), -mvPosition.xyz);
${OPENS ? 'vViewAt = mvPosition.xyz;' : ''}
${Gore13.solid ? `#ifdef USE_SKINNING
// The way to the eye in his own rest pose; w: cloth and plate, which hang off him in folds.
vToEye = vec4(-mvPosition.xyz * mat3(modelViewMatrix) * mat3(skinMatrix), mod(floor(aMat.a * 255.0 + 0.5), 4.0) < 0.5 ? 0.0 : 1.0);
#else
vToEye = vec4(0.0);
#endif` : ''}
`;

const FRAG_PARS = /* glsl */ `
varying vec3 vBind;
varying float vWoundNear;
varying float vFacing;
flat varying int vRegion;
uniform highp sampler2D boneTexture;
uniform int uExtraBase;
${WOUND_COMMON}
${OPENS ? `varying vec2 vOpenNear;
varying vec3 vViewAt;
${Gore13.solid ? 'varying vec4 vToEye;' : ''}
uniform sampler2D tDetail;
${OPEN_COMMON}
${OPEN_PATCHES}
${Gore13.solid ? FLESH_SIGHT : ''}` : ''}
`;

const FRAG_MAIN = /* glsl */ `
${Gore13.solid ? 'float op2Deep = 0.0;' : ''}
// The bake leaves the odd triangle wound backwards. It is not the far wall of anything. three flips normals on a material
// that draws back faces, so here a true far wall faces the eye and that triangle faces away.
if (!isOrthographic && vFacing < 0.0) discard;
if (vWoundNear > 0.0) {
  int count = int(op2Extra(OP2_INFO).x);
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= count) break;
    int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
    vec4 t0 = op2Extra(base);
    if (op2Run(vBind - t0.xyz) > t0.w) continue;
    vec4 t2 = op2Extra(base + 2);
    int code = int(t2.w);
    int kind = code & 7;
    if (((code >> 3) & vRegion) == 0 || kind > OP2_GASH) continue;
    vec4 t1 = op2Extra(base + 1);
    ${Gore13.solid ? 'if (op2IsFlesh(code, t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP)) continue;' : ''}
    float depth = length(t2.xyz);
    vec3 axis = t2.xyz / max(depth, 1e-4);
    float along, radius;
    vec3 off;
    if ((code & OP2_CHANNEL) != 0) t1.xyz = vec3(0.0);
    float dist = op2Slot(vBind, t0, t1, axis, along, off, radius);
    if (dist + op2SlotEnds(along, OP2_SKIN_ABOVE, op2SkinBelow(t1.w)) * 2.0 < radius) discard;
  }
}
${Gore13.solid ? `float rimAt = op2FleshEdge(vBind, vRegion, vOpenNear.y > 0.5 ? 0 : 1);
  if (rimAt < 0.0) discard;
  // The inside of his skin: fat in lobes over a wet red sheet, lighter where it faces the eye.
  float sheet = clamp(vFacing / max(length(vViewAt), 1e-4), 0.0, 1.0);
  float fat = texture2D(tDetail, vec2(vBind.x + vBind.z * 0.8, vBind.y) * 5.0).a, fine = texture2D(tDetail, vec2(vBind.x * 1.1 + vBind.z, vBind.y * 0.45) * 13.0 + 0.3).a;
  vec3 op2Lining = mix(vec3(0.085, 0.009, 0.009), vec3(0.20, 0.030, 0.024), sheet) * (0.7 + 0.6 * fine);
  op2Lining = mix(op2Lining, vec3(0.27, 0.080, 0.052) * (0.45 + 0.6 * sheet), smoothstep(0.48, 0.74, fat * 0.7 + fine * 0.3) * 0.55);
  // It has no light of its own to go by: it dims away from the hole, to a dark red and no farther.
  op2Lining *= mix(1.0, 0.8, smoothstep(0.03, 0.2, rimAt));
  float nearest = 9.0, bladeAt = 9.0;
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= int(op2Extra(OP2_INFO).x)) break;
    vec4 at = op2Extra(OP2_WOUND_BASE + i * OP2_WOUND_TEXELS);
    vec4 size = op2Extra(OP2_WOUND_BASE + i * OP2_WOUND_TEXELS + 1);
    int kindOf = int(op2Extra(OP2_WOUND_BASE + i * OP2_WOUND_TEXELS + 2).w);
    float off = distance(vBind, at.xyz) - size.w * 2.0;
    nearest = min(nearest, off);
    if (!op2IsFlesh(kindOf, size.w + float(kindOf >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP) && op2Run(vBind - at.xyz) < at.w * 1.1) bladeAt = 0.0;
  }
  for (int i = 0; i < OP2_MAX_OPENS; i++) {
    if (i >= int(op2Extra(OP2_OPEN).x)) break;
    int at = OP2_OPEN + 1 + i * 3;
    nearest = min(nearest, distance(vBind, op2Extra(at).xyz) - op2Extra(at + 1).w * 2.0);
  }
  // Well away from any wound this is only the inside of a coat, seen up under its hem.
  op2Deep = 1.0 - smoothstep(0.2, 0.36, nearest);
  // His collar and the skirts of his coat show their insides with no wound at all: there it is a hole he is seen through, or it is cloth.
  if (vToEye.w > 0.5 && op2Deep > 0.0 && rimAt > 0.02) op2Deep *= max(1.0 - smoothstep(0.0, 0.05, op2Through(vBind, normalize(vToEye.xyz))), 1.0 - smoothstep(0.0, 0.05, bladeAt));
  op2Lining = mix(vec3(0.013, 0.012, 0.014), op2Lining, op2Deep);
  if (!isOrthographic) diffuseColor.rgb = mix(op2Lining, vec3(0.006, 0.005, 0.005), smoothstep(0.0, 0.9, op2Extra(${EXTRA_PARAMS}).z));` : ''}
${OPENS ? `if (vOpenNear.x > 0.0) {
  // Open where the skin is open: the far wall of a stripped limb has gone with the near one, and a bore comes out.
  float under;
  float open = max(op2Opens(vBind, vRegion, 0.0, under).x, vOpenNear.y * op2FirePlate(vBind) > 0.5 ? 0.0 : op2FireOpen(vBind, op2Patches(vBind)));
  if (open > OP2_OPEN_SKIN) discard;
  // The inside of a body is wet and dark red where light gets in at an opening, and black further in; burnt, it is black.
  // It has some form too: what faces the eye is a little lighter than what turns away.
  float burnt = smoothstep(0.0, 0.9, op2Extra(${EXTRA_PARAMS}).z);
  float turn = clamp(vFacing / max(length(vViewAt), 1e-4), 0.0, 1.0);
  ${Gore13.solid ? 'vec3 wall = op2Lining;' : `vec3 wall = mix(vec3(0.014, 0.002, 0.002), vec3(0.04, 0.005, 0.005), turn);
  wall = mix(wall, vec3(0.075, 0.009, 0.009), smoothstep(0.0, OP2_OPEN_SKIN, open));`}
  diffuseColor.rgb = mix(wall, vec3(0.006, 0.005, 0.005), burnt);
}` : ''}
`;

export function createBackingMaterial(extraBase: number, detail: THREE.Texture | null = null): THREE.MeshBasicMaterial {
  // Offset as the shared depth pass offsets, or a wounded body would shadow itself differently from a healthy one.
  const material = new THREE.MeshBasicMaterial({ side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  // Nothing in there has any light to speak of.
  if (Gore13.solid) material.color.setRGB(0.13, 0.016, 0.014);
  else material.color.setRGB(0.012, 0.001, 0.001);
  material.allowOverride = false;
  material.onBeforeCompile = shader => {
    shader.uniforms.uExtraBase = { value: extraBase };
    if (OPENS) shader.uniforms.tDetail = { value: detail };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\n${VERT_SKIN_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_FACING}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', FRAG_MAIN)
      .replace('#include <dithering_fragment>', Gore13.solid ? '#include <dithering_fragment>\ngl_FragColor.a = 1.0 + op2Deep;' : '#include <dithering_fragment>');
  };
  material.customProgramCacheKey = () => (OPENS ? 'op2backing2' : 'op2backing');
  return material;
}

/**
 * The surface of everything under the skin. Drawn after the skin, so depth testing throws away all but what shows where
 * the skin is open, and this shader only ever runs on those pixels: through a wound's hole, in a limb stripped to the
 * bone, and wherever fire has burnt the skin off (glsl.ts, `OPEN_COMMON`: the skin and this read the same values).
 *
 * Two looks for what shows. Raw: wet red muscle with its fibres running along the limb and pale tendon at its ends, a
 * line of fat where the skin stops, pale bone with blood on it. Charred (an opening's own char, fire's opening, or a
 * body burnt black round a wound): a matt black-brown crust that has shrunk on to the bone and split, bone gone sooty
 * grey, teeth still pale. Charred flesh never leaves a clean skeleton: it comes off the bone in patches, thin flesh
 * first (shins, forearms, hands, the face, the ribs), and at least a quarter of it clings however long the fire burns.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { CAVITY_VERTEX, EXTRA_BURN, EXTRA_BLOOD_MAP, EXTRA_STRATA, EXTRA_FIRE, EXTRA_PARAMS, EXTRA_TEETH, OPEN_COMMON, OPEN_PATCHES, WOUND_COMMON, WOUND_REGION } from './glsl';
import { CUT_LINING, CUT_PROGRESS } from './identitySurface';
import { OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenShape } from './open';
import { FacePart, Organ, Part } from './build';
import { EYE_UNIT, GAPE, JAW_UNIT, ROW } from './teeth';
import { TISSUE_NOISE } from './tissue';
import { Gore4 } from '../../core/gore4';
import { Gore5 } from '../../core/gore5';
import { Gore8 } from '../../core/gore8';
import { LINED_ORGAN } from './organCut';
import { SOLID_PART } from './solidShell';
import { Gore7 } from '../../core/gore7';
import { ORGAN_COORDS, ORGAN_SURFACE } from './organSurface';
import { GRAIN_UV, GRAIN_MATERIAL } from './fibreGrain';
import { Gore6 } from '../../core/gore6';
import { RESPONSE_BEGIN, RESPONSE_FRAGMENT, RESPONSE_INNER, RESPONSE_INNER_FIND, RESPONSE_INNER_VERTEX,
  RESPONSE_VERTEX, RESPONSE_VERTEX_BEGIN } from './materialResponse';
import { BoneSection } from './boneSections';
import { KERF_DISCARD } from './kerf';
import { HEAT_LAYER, HEAT_VERTEX, heatEnabled } from './heat';
import { DevFlags } from '../../core/devflags';
import { Gore13 } from '../../core/gore13';
import { FLESH_LOOK, FLESH_MARK } from './flesh/lookGlsl';
import { FLESH_SIGHT, WEB_SUB } from './flesh/fieldGlsl';

/** Burnt away (stage 3a, `?burnaway=0`): burnt bone is sootier and keeps charred meat stuck to it. Read once at load. */
const BURN_AWAY = DevFlags.burnAway;

/**
 * The most light a charred pixel gives back, as radiance before the tone map, whatever is shone on it: the skin's own
 * rule for char (material.ts, `COAL`: 0.022 for its crust). Charred flesh is held a little above the crust, so the two
 * can be told apart, and no higher: at 0.045 a weapon light turned a burnt body orange (lit concrete at night is about
 * 0.05). Bone and teeth are what stand out of a burnt body under a light.
 */
const COAL = { meat: 0.03, bone: 0.1, tooth: 0.2 };
/** Bared raw flesh is lit a second time by the brightness of the light on it, as on the skin (material.ts, `BARE`). */
const BARE = { gain: 0.8, most: 0.55 };

/** Shared by both stages: the lumps charred flesh breaks into, and how much of it the fire has taken off the bone. */
const CLING = /* glsl */ `
// Lumps the size of a fist, 0 to 1 and spread about evenly over that, by place: where charred flesh holds and where it
// has gone. Big enough that the flesh's own mesh can sink to the bone round each gap (the vertex stage reads it too).
float op2Lump(vec3 p) {
  float f = sin(p.x * 47.0 + p.y * 19.0) * sin(p.z * 43.0 - p.y * 27.0) * 0.7 + sin(p.y * 61.0 + p.x * 31.0 - p.z * 37.0) * 0.3;
  return clamp(0.5 + f * 1.1, 0.0, 1.0);
}
// The share of the lumps that fire has taken off the bone, from how open the fire has burnt the body here and how thin
// the flesh is there. Never more than CLING_MOST of them, and that only where it is skin over bone (a shin, a forearm, a
// hand, the face): charred muscle still clings to the bone. A thigh loses an eighth.
#define OP2_CLING_MOST 0.55
float op2Gone(float fire, float thin) {
  return clamp((fire - 0.5) * 2.0 * max(thin - 0.12, 0.0) * 0.7, 0.0, OP2_CLING_MOST);
}
`;

/**
 * Torn muscle (the owner's review of stage 1: shredded, stringy muscle, not a clean cut). Long strips by the way its
 * fibres run, 0 to 1: high where a strip of meat is left. A limb's sleeve reads its own along and round (\`aFibre\`);
 * the trunk's runs round the body, as the meat between the ribs does.
 */
const SHREDS = /* glsl */ `
float op2Shreds(vec3 fibre, vec3 p) {
  if (abs(fibre.x - 0.5) > 1e-4) {
    vec2 uv = vec2(fibre.y * 9.0 + 0.31, fibre.x * 0.9 + p.y * 0.6);
    return texture2D(tDetail, uv).a * 0.7 + texture2D(tDetail, uv * vec2(3.7, 2.1) + 0.53).r * 0.3;
  }
  vec2 uv = vec2((p.x + p.z) * 2.2 + 0.17, p.y * 16.0);
  return texture2D(tDetail, uv).a * 0.7 + texture2D(tDetail, uv * vec2(2.3, 3.1) + 0.41).r * 0.3;
}
`;

const VERT_PARS = /* glsl */ `
attribute vec4 aTint;
attribute vec3 aIn;
attribute vec3 aFibre;
varying vec3 vBind;
varying vec3 vBindN;
varying vec3 vTint;
varying vec3 vFibre;
varying vec3 vSk0;
varying vec3 vSk1;
varying vec3 vSk2;
varying float vWoundNear;
varying float vOpenNear;
// Fire's opening at the vertex, and the local char (dose on heated folds).
varying vec2 vFire;
flat varying int vPart;
flat varying int vSub;
flat varying int vRegion;
flat varying float vRun;
`;

const VERT_SKIN_PARS = /* glsl */ `
uniform int uExtraBase;
#define OP2_LOOSE ${Part.tear}
${WOUND_COMMON}
${RESPONSE_VERTEX}
${WOUND_REGION}
${Gore7.mounted ? '#define OP2_MOUNTED\nfloat op2Follow = 0.0;' : ''}
${(Gore4.tissue || (Gore4.contact && DevFlags.compression)) && DevFlags.cavitation > 0 ? '#define OP2_PRESS_INSIDE\n' + CAVITY_VERTEX : ''}
${OPEN_COMMON}
${CLING}
`;

// aFibre.xy on the lower arch is (R(gape) - I) * arm. Invert that
// constant matrix once to recover each vertex's actual lever. For the
// eyes, aIn already points 45 percent of the way to the socket centre.
// A tangent half angle rotates both the radius and its shading normal.
const GAPE_TAN = Math.tan(GAPE / 2);
const FACE_MOTION = /* glsl */ `
  bool eye = vPart == ${Part.organ} && (vSub == ${FacePart.leftEye} || vSub == ${FacePart.rightEye});
  if (jaw || eye) {
    ivec4 motion = ivec4(op2Extra(${EXTRA_TEETH})) >> ${ROW};
    int code = jaw ? motion.x : (vSub == ${FacePart.leftEye} ? motion.z : motion.w);
    if (code != 0) {
      vec3 radius, axis;
      if (jaw) {
        vec2 d = aFibre.xy;
        // Include the loss from a chipped crown and any pulled muscle.
        radius = vec3(0.0, -0.5 * d + vec2(d.y, -d.x) * ${0.5 / GAPE_TAN}) + (transformed - position);
        // A tongue opening already applied its authored displacement. Turn
        // only the difference so chipped crowns and light settle to that pose.
        float t = float(code) / ${JAW_UNIT}.0;
        if ((anatomy & ${1 << FacePart.gape}) != 0) t = (t - ${GAPE_TAN}) / (1.0 + t * ${GAPE_TAN});
        axis = vec3(t, 0.0, 0.0);
      } else {
        radius = aIn * (charV - 1.0 / 0.45);
        ivec2 xy = ((ivec2(code, code >> 5) + 16) & 31) - 16;
        axis = vec3(-float(xy.y), float(xy.x), 0.0) / ${EYE_UNIT}.0;
      }
      float factor = 2.0 / (1.0 + dot(axis, axis));
      vec3 r = cross(axis, radius), n = cross(axis, vBindN);
      transformed += factor * (r + cross(axis, r));
      vBindN += factor * (n + cross(axis, n));
    }
  }
`;

const VERT_MAIN = /* glsl */ `
{
  vBind = position;
  vBindN = normal;
  vTint = aTint.rgb / 255.0;
  vFibre = aFibre;
  vRun = aFibre.y > 50.0 ? aFibre.y - 100.0 : 0.0;
  vSk0 = skinMatrix[0].xyz; vSk1 = skinMatrix[1].xyz; vSk2 = skinMatrix[2].xyz;
  vRegion = op2Region();
  vWoundNear = -1.0;
  int code = int(aTint.a + 0.5);
  vPart = code & 7;
  vSub = code >> 3;
  ${Gore8.organs ? `bool op2Lined = vPart == ${Part.organ} && vSub > ${LINED_ORGAN};
  if (op2Lined) vSub -= ${LINED_ORGAN};` : ''}
  ${Gore7.vessels ? ORGAN_COORDS : ''}
  ${Gore8.organs ? `if (op2Lined) {
    vFibre = aFibre;
    if (aTint.b >= 128.0) vTint.b = (128.0 - aTint.b) / 127.0;
  }` : ''}
  ${RESPONSE_VERTEX_BEGIN}
  int op2Count = int(op2Extra(OP2_INFO).x);
  ${CUT_LINING}
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= op2Count) break;
    vec4 t0 = op2Extra(OP2_WOUND_BASE + i * OP2_WOUND_TEXELS);
    vWoundNear = max(vWoundNear, t0.w + 0.32 - op2Run(position - t0.xyz));
    ${RESPONSE_INNER_VERTEX}
  }
  #ifdef OP2_RESPONSE
  transformed += forcePush;
  #endif
  #ifdef OP2_PRESS_INSIDE
  // The near wall and its folded scraps must follow the cup while under load.
  // Leave the underlying structure in place during the outward swell.
  if (vWoundNear > 0.0) {
    vec3 insideTilt = vec3(0.0);
    #ifdef OP2_MOUNTED
    // Keep the frame, skull, removed organs and material at the rim on
    // their old motion. The two lungs and the gut have the most freedom.
    if (vPart == ${Part.gut}) op2Follow = 0.90;
    if (vPart == ${Part.organ} && vSub >= ${Organ.lungL} && vSub <= ${Organ.stomach}) {
      op2Follow = vSub <= ${Organ.lungR} ? 0.93 : vSub == ${Organ.heart} ? 0.56 : 0.79;
      ${Gore8.organs ? 'if (op2Lined) op2Follow += 0.30 * max(0.0, -vTint.b);' : ''}
    }
    #endif
    transformed += op2Cavity(position, normal, 0.0, insideTilt);
    #ifdef OP2_MOUNTED
    // The tether bends the glossy face as well as its silhouette. Project
    // its gradient onto the tangent plane before the skin rotation.
    if (op2Follow > 0.0) {
      vec3 slope = insideTilt - normal * dot(insideTilt, normal);
      vBindN = normalize(normal + slope * min(1.0, 0.24 / max(0.0001, length(slope))));
    }
    #endif
  }
  #endif
  // Collapsed to one point until the joint it belongs to has gone.
  if (vPart == ${Part.shard} && ((int(op2Extra(OP2_INFO).z) >> (code >> 3)) & 1) == 0) transformed = vec3(0.0);

  vOpenNear = op2OpenNear(position, 0.05);
  // How charred the body is here: where fire has opened the skin, and where the char on the skin has reached.
  float fire = op2FireOpen(position, 0.5);
  vec4 ex = op2Extra(${EXTRA_PARAMS});
  float burnt = 0.0, behind = -1.0;
  if (ex.z > 0.001 && ex.z <= 1.0) {
    vec4 at = op2Extra(${EXTRA_FIRE});
    behind = ex.z * 1.45 - 0.2 - (at.w > 0.5 ? 0.21 + clamp(distance(position, at.xyz) / OP2_FIRE_REACH, 0.0, 1.0) * 0.72 : 0.5);
    burnt = smoothstep(-0.1, 0.08, behind);
  }
  float charV = max(smoothstep(OP2_OPEN_SKIN - 0.15, OP2_OPEN_SKIN + 0.1, fire), burnt);
  vec2 blastWind = op2Extra(${EXTRA_BURN}).zw;
  if (dot(blastWind,blastWind) > 0.25) charV *= 1.0 - smoothstep(-0.05,0.04,dot(position.xz,blastWind));
  vFire = vec2(fire, charV);
  #ifdef OP2_STRATA
  if (vPart == ${Part.tear}) {
    bool heated = false;
    #ifdef OP2_TEAR_HEAT
    heated = vSub != 12 && ex.z > 0.001 && ex.z <= 1.0;
    #endif
    ${HEAT_VERTEX}
    if (vSub == 8 && !heated) {
      // Turn back the remaining warp toward its underside as the ends char.
      transformed += normal * (0.018 * charV * aFibre.x * aFibre.x);
    }
  }
  #endif
  // Flesh is drawn in to the bone (aIn): to nothing at the end of a stripped band, and by about two fifths, in lumps,
  // where it is charred. Where the fire is about to take a lump off the bone, the flesh round it has sunk to the bone.
  float pull = 0.0;
  vec3 swell = vec3(0.0);
  if (vPart == ${Part.muscle}) {
    float lump = op2Lump(position);
    int opens = int(op2Extra(OP2_OPEN).x);
    for (int i = 0; i < OP2_MAX_OPENS; i++) {
      if (i >= opens) break;
      int base = OP2_OPEN + ${OPEN_HEAD_TEXELS} + i * ${OPEN_TEXELS};
      vec4 t0 = op2Extra(base);
      vec3 d = position - t0.xyz;
      if (dot(d, d) > t0.w * t0.w) continue;
      vec4 t2 = op2Extra(base + 2);
      int oc = int(t2.w);
      if ((oc & vRegion & 31) == 0 || t2.x <= OP2_OPEN_MUSCLE) continue;
      ${Gore13.solid ? `// A solid edge is cut in the muscle as it stands.
      if ((oc >> 5) <= ${OpenShape.bore}) continue;` : ''}
      vec4 t1 = op2Extra(base + 1);
      vec3 radial;
      float inside = op2OpenInside(position, t0, t1, t2, 1.0, radial);
      if ((oc >> 5) == ${OpenShape.band}) {
        // At a stripped band's end the flesh fills the skin's torn mouth (it swells out to the limb's own thickness
        // there, which the skin is drawn in to), then comes down to the bone in a taper.
        float rl = length(radial);
        float collar = smoothstep(-0.06, 0.0, inside) * step(rl, t1.w);
        swell += radial / max(rl, 1e-4) * ((t1.w - rl) * collar);
        float taper = smoothstep(0.0, op2OpenFeather(t1, t2) * 0.6, inside);
        // A charred band keeps some of its flesh, burnt on to the bone in lumps: the rest sinks to nothing round them.
        pull = max(pull, taper * mix(1.0, 0.78 + 0.22 * smoothstep(OP2_CLING_MOST + 0.2, OP2_CLING_MOST + 0.02, lump), t2.z));
      } else if ((oc >> 5) == ${OpenShape.patch}) {
        // Under a patch torn to the bone the flesh left is drawn down on to it (on the trunk, on to the ribs): what
        // clings there in shreds (the fragment stage) lies on the bone, and round the edge it comes down in a funnel.
        // Not all of it is down: lumps of it lie across the bone (on the trunk, over the ribs).
        pull = max(pull, smoothstep(-0.01, op2OpenFeather(t1, t2) * 1.4, inside) * mix(0.55, 1.0, step(0.45, lump)));
      }
      charV = max(charV, t2.z * step(-0.03, inside));
    }
    pull = max(pull, charV * (0.1 + 0.14 * lump));
    float gone = op2Gone(fire, aFibre.z);
    if (gone > 0.0) pull = max(pull, smoothstep(gone + 0.2, gone + 0.02, lump));
    pull = min(pull, 1.0);
    transformed += aIn * pull + swell * (1.0 - pull);
  } else if (vPart == ${Part.organ} || vPart == ${Part.gut}) {
    // Organs shrivel.
    transformed += ${Gore8.organs ? '(op2Lined ? -0.3 * aFibre : aIn)' : 'aIn'} * charV;
  }
  int anatomy = int(op2Extra(${EXTRA_FIRE + 1}).z + 0.5);
  // A torn thread can also have subcode nine. It belongs to its own opening.
  bool jaw = vPart != ${Part.shard} ${Gore6.cranium ? `&& vPart != ${Part.tear}` : ''} && vSub == ${FacePart.jaw};
  if (vPart == ${Part.tooth}) {
    ivec4 teeth = ivec4(op2Extra(${EXTRA_TEETH}));
    int bit = 1 << int(aFibre.z);
    if (((jaw ? teeth.w : teeth.z) & bit) != 0) {
      transformed.y += aIn.y;
      vTint *= mix(vec3(1.0), vec3(0.61, 0.18, 0.11), smoothstep(0.002, 0.008, abs(aIn.y)));
    }
    if (((jaw ? teeth.y : teeth.x) & bit) != 0) {
      transformed = vec3(0.0);
      jaw = false;
    }
  }
  if (jaw) {
    vFibre.xy = vec2(0.5, 0.0);
    if ((anatomy & ${1 << FacePart.gape}) != 0) transformed.yz += aFibre.xy;
  }
  ${Gore6.cranium ? FACE_MOTION : ''}
  ${Gore8.organs ? `if (vPart == ${Part.organ} && !op2Lined && vSub >= ${Organ.lungL} && vSub <= ${Organ.stomach}) {
    if (((int(op2Extra(${EXTRA_BLOOD_MAP}).w) >> vSub) & 1) != 0) transformed = vec3(0.0);
  }` : ''}
  ${Gore8.organs ? `if (vPart == ${Part.bone} && vSub == 0 && aFibre.y <= -7.0) {
    if (((int(op2Extra(${EXTRA_BLOOD_MAP}).w) >> int(-aFibre.y)) & 1) != 0) transformed = vec3(0.0);
  }` : ''}
  if ((vPart == ${Part.organ} || jaw) && vSub > 0 && ((anatomy >> vSub) & 1) == 1) transformed = vec3(0.0);
}
`;

const FRAG_PARS = /* glsl */ `
${Gore6.readability && DevFlags.compression ? '#define OP2_CLOSE_SPOT true' : ''}
#define OP2_LOOSE ${Part.tear}
#ifdef OP2_APERTURE
uniform float uCavityBounce;
#endif
#ifdef OP2_RESPONSE
uniform float uImprintTime;
#endif
${TISSUE_NOISE}
#define OP2_COAL_MEAT ${COAL.meat.toFixed(3)}
#define OP2_COAL_BONE ${COAL.bone.toFixed(3)}
#define OP2_COAL_TOOTH ${COAL.tooth.toFixed(3)}
#define OP2_BARE_GAIN ${BARE.gain.toFixed(2)}
#define OP2_BARE_MOST ${BARE.most.toFixed(2)}
varying vec3 vBind;
varying vec3 vBindN;
varying vec3 vTint;
varying vec3 vFibre;
varying vec3 vSk0;
varying vec3 vSk1;
varying vec3 vSk2;
varying float vWoundNear;
varying float vOpenNear;
varying vec2 vFire;
flat varying int vPart;
flat varying int vSub;
flat varying int vRegion;
flat varying float vRun;
uniform mat3 normalMatrix;
uniform sampler2D tDetail;
#ifdef OP2_TEAR_HEAT
uniform float uHeatTime;
#endif
uniform highp sampler2D boneTexture;
uniform int uExtraBase;
${WOUND_COMMON}
${RESPONSE_FRAGMENT}
${OPEN_COMMON}
${OPEN_PATCHES}
${CLING}
${SHREDS}
${Gore13.solid ? FLESH_LOOK + FLESH_SIGHT : ''}
vec4 op2Tri(vec3 p, vec3 w) {
  return texture2D(tDetail, p.zy) * w.x + texture2D(tDetail, p.xz) * w.y + texture2D(tDetail, p.xy) * w.z;
}
vec3 op2Bump(vec3 pos, vec3 n, float h, float face) {
  vec3 sx = dFdx(pos), sy = dFdy(pos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;

const FRAG_SURFACE = /* glsl */ `
if (vWoundNear <= 0.0 && vOpenNear <= 0.0 && vPart != ${Part.shard} && vPart != ${Part.tear}) discard;
bool liningBone = vPart == ${Part.bone} && vSub == ${FacePart.lining};
bool isBone = vPart == ${Part.bone} || vPart == ${Part.tooth} || vPart == ${Part.shard};
vec3 sN = normalize(vBindN);
vec3 tw = pow(abs(sN), vec3(4.0));
tw /= tw.x + tw.y + tw.z;
vec4 micro = op2Tri(vBind * 9.0, tw);
vec4 macro = op2Tri(vBind * 1.6 + 0.23, tw);
float tear = (macro.a - 0.5) * 2.0;
// How much light gets down here, from the open wound it has the best view of. Anything no wound opens onto is seen
// past an edge, from deep inside, and stays dark.
float sLight = 0.04;
// Nearest distance to the clean middle of a wound, which is where the layers have been taken away.
float sCore = 1.0;
float sGore = 0.0, sChannel = 0.0;
// Whether this is under a hole at all. Nothing here is fitted so closely that it never comes through the skin.
float sHole = 1.0;
${RESPONSE_BEGIN}
#ifdef OP2_TORN_SURFACES
float sRecess = 0.0;
#ifdef OP2_APERTURE
float sReturn = 0.0;
// The inverse rotation is the transpose for a rigid bone. The
// interpolated basis approximates it where two bones share a face.
vec3 eyeBind = (vViewPosition * normalMatrix) * mat3(vSk0, vSk1, vSk2);
#endif
#ifdef OP2_CUT_BANKS
float sSlit = 0.0;
#ifdef OP2_WICKING
float sLoad = 0.0, sWindow = 0.0;
#endif
#endif
#ifdef OP2_STRATA
float sExposed = 0.0;
float sBroken = 0.0;
float sAperture = 0.0;
#endif
#endif
if (vWoundNear > 0.0) {
  int count = int(op2Extra(OP2_INFO).x);
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= count) break;
    int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
    vec4 t0 = op2Extra(base);
    if (op2Run(vBind - t0.xyz) > t0.w + 0.26) continue;
    vec4 t1 = op2Extra(base + 1), t2 = op2Extra(base + 2);
    int code = int(t2.w);
    float ragged = fract(t2.w);
    int kind = code & 7;
    ${Gore13.solid ? 'if (op2IsFlesh(code, t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP)) continue;' : ''}
    ${RESPONSE_INNER_FIND}
    if (kind == OP2_BURN || kind == OP2_GRAZE || kind == OP2_DENT) continue;
    float depth = length(t2.xyz);
    vec3 axis = t2.xyz / max(depth, 1e-4);
    float along, radius;
    vec3 off;
    float dist, past;
    float wick = 1.0;
    if ((code & OP2_CHANNEL) != 0) {
      // The surface normal and the channel diverge on a grazing hit. Keep the tissue
      // behind the entire lip visible, even beyond the narrower cut through the skull.
      float mouth = length(vBind - t0.xyz);
      float lining = 1.0 - smoothstep(t1.w * 0.82, t1.w * 1.68, mouth);
      // Keep the interior under the unbroken scalp at the edge of the opening.
      float inset = dot(vBind - t0.xyz, axis);
      sHole = min(sHole, max(mouth - t1.w * 1.2, -inset - 0.002));
      sLight = max(sLight, 0.84 * lining);
      sGore = max(sGore, lining);
      sChannel = max(sChannel, lining);
      dist = op2Channel(vBind, t0, t1, along, radius, past);
    } else {
      dist = op2Slot(vBind, t0, t1, axis, along, off, radius);
      ${CUT_PROGRESS}
      #if defined(OP2_TISSUE) && defined(OP2_TORN_SURFACES)
      if ((code >> OP2_TEAR_SHIFT) > 0 && vRegion > 1 && vRegion < 31) dist = op2BoundRadius(i, dist);
      #endif
      // Stop the entry cut short. The channel owns the far side.
      float back = (code & OP2_CRANIAL) != 0 ? min(depth, 0.055) : depth + t1.w + 0.1;
      past = op2SlotEnds(along, OP2_SKIN_ABOVE, back);
    }
    #ifdef OP2_TORN_SURFACES
    #ifdef OP2_CUT_BANKS
    if (kind == OP2_GASH && ((code >> 3) & vRegion) != 0 && along > -0.035 && along < depth + 0.038) {
      vec4 loss = op2Extra(OP2_STRATA_BASE + i);
      if (loss.w < 0.0 && radius > 0.0001) {
        float r = (dist + past) / radius + (micro.a - 0.5) * 0.17 + (macro.r - 0.5) * 0.14;
        float vein = 0.11 * (micro.r - 0.5) + 0.06 * (macro.a - 0.5);
        float behind = 1.0 - smoothstep(depth * 0.38, depth + 0.004, along);
        sSlit = max(sSlit, 1.0 - smoothstep(0.64, 1.26, r));
        #ifdef OP2_WICKING
        sLoad = max(sLoad, wick * min(1.0, 0.21 + 0.72 * loss.x + 0.24 * loss.z) * (1.0 - smoothstep(0.86, 1.5, r)));
        // The width actually open at this station governs how much of
        // the sky can reach it. A crossed arm must not count the key twice.
        float view = radius / (radius + 0.65 * max(0.0, along));
        sWindow = max(sWindow, view * smoothstep(0.002, 0.016, radius) * (1.0 - smoothstep(0.36, 1.1, r)));
        #endif
        if (vPart == ${Part.muscle} && r < (0.14 + 0.56 * loss.x + vein) * behind) discard;
        #ifdef OP2_SECTIONS
        if (vPart == ${Part.bone} && (vSub == 0 || (vSub == ${BoneSection.code} && int(vFibre.z + 0.5) != i))) {
          ${KERF_DISCARD}
          sExposed = max(sExposed, loss.z * (1.0 - smoothstep(0.47, 1.12, r)));
        }
        #endif
      }
    }
    #endif
    #ifdef OP2_APERTURE
    // A shallow contact can reveal a much deeper surface. Trace back to
    // the measured mouth, independently of how far the damage reached.
    // Stay on this body region and never open or remove another layer.
    if (uCavityBounce > 0.0 && vPart != ${Part.tear} && (code >> OP2_TEAR_SHIFT) > 0 && ((code >> 3) & vRegion) != 0 &&
        along > 0.012 && along < 0.24) {
      float rim = radius + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP;
      float facing = -dot(eyeBind, axis);
      if (rim > 0.016 && facing > 0.0001) {
        vec3 ray = eyeBind / facing;
        vec3 atMouth = vBind - t0.xyz + ray * along;
        float r2 = rim * rim;
        float view = dot(atMouth, atMouth) / r2;
        float distance2 = along * along * dot(ray, ray);
        float transmission = (1.0 - smoothstep(0.15, 1.32, view)) *
          smoothstep(0.016, 0.035, rim) * (r2 / (r2 + 0.13 * distance2));
        // Overlapping contacts describe one aperture. Do not add a light
        // per hit or brighten the whole body in a sustained burst.
        sReturn = max(sReturn, transmission);
      }
    }
    #endif
    if ((code >> OP2_TEAR_SHIFT) > 0 && ((code >> 3) & vRegion) != 0 && along > -0.027 && along < depth + 0.025) {
      radius += float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP;
      // Do not let a broad, low-detail muscle poke through the fitted wall.
      float opening = 1.0 - smoothstep(0.71, 1.15, dist / radius);
      if (vPart != ${Part.tear} && opening > 0.02 && along < 0.012 + opening * 0.006) discard;
      sRecess = max(sRecess, opening);
      #ifdef OP2_STRATA
      // Use the actual muscle, bone and organ surfaces inside the skinned body.
      // A torn opening can look down to the next layer before it cuts that layer.
      vec4 loss = op2Extra(${EXTRA_STRATA} + i);
      if (loss.w > 0.5 && along >= 0.0) {
        #ifdef OP2_TISSUE
        if (loss.w > 256.0) radius += op2Split(int(loss.w - 1.0) >> 8, off, axis) * min(0.012, radius * 0.38);
        #endif
        float radial = dist / max(0.001, radius);
        sAperture = max(sAperture, opening * loss.x * smoothstep(0.014, 0.041, radius));
        float cut = radial + (micro.a - 0.5) * 0.16 + (macro.r - 0.5) * 0.22;
        if (vPart == ${Part.muscle} && cut < 0.28 + 0.61 * loss.x) discard;
        if (isBone && loss.x > 0.24 && cut < 1.10) {
          sExposed = max(sExposed, loss.x * smoothstep(1.10, 0.68, cut));
          #ifdef OP2_SECTIONS
          if (vPart == ${Part.bone} && (vSub == 0 || vSub == ${BoneSection.code})) {
            // Match boneSections.radiusOf before the moving muscle expands.
            // Another opening can cross a section. Never cut away its own ends.
            if (loss.y > 0.0 && !(vSub == ${BoneSection.code} && int(vFibre.z + 0.5) == i)) {
              vec3 side = normalize(cross(abs(axis.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0), axis));
              vec2 q = abs(vec2(dot(off, side), dot(off, cross(side, axis))));
              float octagon = max(max(q.x, q.y), 0.70710678 * (q.x + q.y));
              float bore = (t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP) * (${BoneSection.base} + ${BoneSection.growth} * sqrt(loss.y));
              if (octagon * octagon + max(0.0, dist * dist - dot(off, off)) < bore * bore) discard;
            }
            float seam = abs(macro.r + 0.28 * micro.a - 0.62);
            sBroken = max(sBroken, (1.0 - loss.z) * 0.53 * (1.0 - smoothstep(0.004, 0.041, seam)));
          } else
          #endif
          {
            float splinter = abs(dot(vBind, vec3(14.3, 115.0, 27.0)) + 0.56 * micro.r - 0.27 * macro.r);
            float crack = smoothstep(0.19, 0.02, abs(fract(splinter) - 0.5));
            float gap = sqrt(loss.y) * (0.68 + 0.18 * crack + 0.09 * (1.0 - loss.z));
            if (loss.y > 0.0 && cut < gap) discard;
            sBroken = max(sBroken, (1.0 - loss.z) * (crack + 0.42 * smoothstep(0.13, 0.0, abs(cut - gap))));
          }
        }
        if ((vPart == ${Part.organ} || vPart == ${Part.gut}) && loss.y > 0.74 && cut < 0.46 * loss.y &&
            along < depth * 0.97) discard;
      }
      #endif
    }
    #endif
    float under = max(along, 0.0);
    float open = smoothstep(radius * 1.15, radius * 0.45, dist + ((code & OP2_CRANIAL) != 0 ? past : 0.0));
    #ifdef OP2_RECESS_LIGHT
    // A pinhole in a sleeve cannot pass as much light as an open surface.
    // Limit the key and the wet fill together. A wider tear or a missing
    // section can light the same spot through its own opening below.
    bool puncture = (code & OP2_IMPACT) != 0 && kind == OP2_HOLE;
    #ifdef OP2_PUNCTURE_LINING
    float lining = puncture ? op2LimbLining(vRegion, radius) : 0.0;
    #endif
    if (puncture) {
      float aperture = smoothstep(0.013, 0.041, radius);
      float shade = (0.145 + aperture * 0.5) / (1.0 + 0.38 * under / max(radius, 0.001));
      open *= mix(shade * (0.57 + 0.76 * micro.a), 1.0, aperture * aperture);
      #ifdef OP2_PUNCTURE_LINING
      // The folded wall occludes the bright light on the circular inner lip.
      open *= mix(1.0, 0.38 + 0.53 * micro.a, lining);
      #endif
    }
    #endif
    // Never all the way down to nothing, or a small hole shows as a black dot with no flesh in it.
    sLight = max(sLight, open * (0.8 + 0.5 * exp(-under / (radius * 1.5 + 0.015))));
    // Layers go by how far the wound reached. A gash only opens what it passes through.
    // A crater as wide as a partial head wound breaks the skull open most of the way out to its edge.
    bool breaksBone = kind == OP2_CRATER || (kind == OP2_EXIT && (code & OP2_CRANIAL) != 0);
    float reachShare = isBone ? mix(0.3, 0.62, smoothstep(0.035, 0.055, radius) * float(breaksBone)) : kind == OP2_CRATER || kind == OP2_EXIT ? 0.72 : 0.4;
    if (liningBone) reachShare *= 0.81;
    bool brainCut = vPart == ${Part.organ} && vSub == ${Organ.brain} && (code & OP2_CHANNEL) != 0;
    if (brainCut) {
      // Tear neighbouring folds to different depths, widening towards the exit.
      float spread = smoothstep(0.036, 0.062, t1.w);
      float fold = stumpNoise(vBind * 63.0 + 1.7 * macro.a);
      reachShare = (0.26 + spread * 0.57) * (1.0 + fold * 0.37);
    }
    float enough = brainCut ? 1.0 : vPart == ${Part.muscle} && kind != OP2_GASH ? step(0.03, depth) : isBone && vPart != ${Part.shard} && breaksBone ? step(0.075, depth) : 0.0;
    ${Gore8.organs ? `// A measured crater cannot project another fracture down the skin normal.
    if (vPart == ${Part.bone} && vSub == 0 && vFibre.y < -0.5 && (code & OP2_IMPACT) != 0) enough = 0.0;` : ''}
    #ifdef OP2_STRATA
    // A group of small contacts graduates to a crater before the hard layer
    // breaks. Let the cell's fracture mask open that layer instead.
    if (isBone && (code >> OP2_TEAR_SHIFT) > 0) enough = 0.0;
    #endif
    if (((code >> 3) & vRegion) != 0 && enough > 0.5) {
      float m = dist + past * 3.0 - radius * reachShare * (1.0 + tear * mix(0.15, 0.45, ragged));
      #ifdef OP2_RECESS_LIGHT
      if (puncture) m += (micro.r - 0.5) * min(0.008, radius * 0.48);
      #endif
      sCore = min(sCore, m);
    }
    sGore = max(sGore, smoothstep(radius * 2.2, radius * 0.6, dist + past));
    if (((code >> 3) & vRegion) != 0) {
      float margin = (code & OP2_CRANIAL) != 0 ? 1.08 : 1.5;
      float hole = dist + past * 2.0 - radius * margin;
      #ifdef OP2_RECESS_LIGHT
      // Precise hits have an actual surface point and inward normal. Do
      // not let the low detail body's larger muscle cross the sleeve.
      if (puncture) {
        float lip = (0.66 + tear * 0.27 + (micro.a - 0.5) * 0.28) * radius;
        #ifdef OP2_PUNCTURE_LINING
        // Let a few fibres break through. Keep the rest under the lip.
        lip -= lining * radius * (0.063 + 0.21 * (micro.g - 0.5));
        #endif
        hole = max(hole, dist - lip - under * 0.75);
      }
      #endif
      sHole = min(sHole, hole);
    }
  }
}
// Where the skin is open (glsl.ts, OPEN_COMMON): the openings in the body's list, and fire's.
vec4 sOpn = vec4(0.0, 0.0, -1.0, 0.0);
float sFireO = 0.0, sUnder = -1.0;
if (vOpenNear > 0.0) {
  sOpn = op2Opens(vBind, vRegion, float(vPart == ${Part.muscle}), sUnder);
  sFireO = op2FireOpen(vBind, op2Patches(vBind));
}
float sOpen = max(sOpn.x, sFireO);
${Gore13.solid ? `// Gore 13: seen through a solid opening. Each layer stops on its own edge; what is behind it is all still there.
bool sSolid = false;
float sDeep = 1.0, sGive = 0.4;
if (vPart != ${Part.tear} && vPart != ${Part.shard}) {
  float skinAt = op2FleshEdge(vBind, vRegion, ${'1'});
  bool webbed = vPart == ${Part.muscle} && vSub == ${WEB_SUB};
  int own = webbed ? 3 : isBone ? 4 : 2;
  bool inner = webbed || isBone || vPart == ${Part.organ} || vPart == ${Part.gut};
  // Muscle fills the skin so closely that it could come through it: only near the opening. What is inside the cage cannot.
  if (inner && vRegion == 1) {
    // Behind a hole he is seen into, to the far wall. What the line of sight does not come to through a hole has his skin
    // over it: a thin man's collar bones, or his ribs as he bends, would come out through it.
    vec3 toEye = normalize((vViewPosition * normalMatrix) * mat3(vSk0, vSk1, vSk2));
    float sight = op2Through(vBind, toEye);
    // The outer half of a rib lies right under his skin: that is only seen where the skin over it has gone.
    bool outer = isBone && dot(sN.xz, normalize(vBind.xz + vec2(1e-5, 0.0))) > -0.1;
    sSolid = outer ? skinAt < 0.003 || (sight < -0.045 && skinAt < 0.03) : skinAt < 0.012 || sight < 0.02;
  } else sSolid = skinAt < (inner ? 0.05 : 0.03);
  if (sSolid && vPart != ${Part.organ} && vPart != ${Part.gut} && op2FleshEdge(vBind, vRegion, own) < 0.0) discard;
  if (sSolid && sHole > 0.0) sHole = 0.0;
  #ifdef OP2_CUT_BANKS
  // Down a blade's cut it is the same flesh in the same light.
  if (!sSolid && sSlit > 0.04 && sHole <= 0.0) { sSolid = true; sDeep = 0.0; }
  #endif
}` : ''}
#ifdef OP2_TORN_SURFACES
bool oldWall = vSub == 15 && sOpn.w < -1.5 && sOpn.x > sFireO;
#endif
${Gore6.history ? `#if defined(OP2_TORN_SURFACES) && defined(OP2_CUT_BANKS)
if (sOpn.w < 0.0 && sOpn.x > sFireO) {
  sSlit = max(sSlit, smoothstep(-0.009, 0.0, sOpn.z));
  sOpn.w = 0.0;
}
#endif` : ''}
// In a broad facial peel, keep the strands and the darkest blood at the
// perimeter. Leave the original sculpt and socket shading visible in the middle.
float peeled = 0.0;
if (sOpn.x > OP2_OPEN_MUSCLE && sOpn.w < 0.5 && sFireO == 0.0 && vBind.y > op2Extra(OP2_OPEN).w) {
  peeled = smoothstep(0.012, 0.036, sOpn.z) * smoothstep(OP2_OPEN_MUSCLE, 0.77, sOpn.x) * (1.0 - sOpn.y);
}
// How much of what shows here shows through open skin and not down a wound's hole: under an opening as seen down its
// own line (so the lungs behind an opened chest count), or where fire has taken the skin.
float sAir = max(smoothstep(-0.012, 0.004, sUnder), smoothstep(OP2_OPEN_SKIN - 0.12, OP2_OPEN_SKIN + 0.04, sFireO));
${Gore13.solid ? `if (sSolid) {
  // The light that comes in at the holes in him: full at the skin, a sixth of it on the far wall.
  bool deepIn = vPart == ${Part.organ} || vPart == ${Part.gut};
  if (deepIn) sGive = 0.75;
  sAir = 1.0;
  sLight = (vPart == ${Part.muscle} && vSub == ${WEB_SUB} ? 0.85 : 1.0) * (gl_FrontFacing || deepIn ? 1.0 : 0.8) * (deepIn ? 1.0 : isBone ? 0.66 : 0.44) * mix(1.0, mix(deepIn ? 0.30 : 0.17, 1.0, pow(op2Sky(vBind), 1.35)), sDeep);
  sGore = 0.0; sChannel = 0.0;
}` : ''}
if ((sOpn.w > 1.5 && sOpn.x > 0.84) || sCore < 0.0 || (liningBone && sChannel <= 0.0)) discard;
vec4 ex = op2Extra(${EXTRA_PARAMS});
#ifdef OP2_TORN_SURFACES
bool heated = false;
#ifdef OP2_TEAR_HEAT
heated = vSub != 12 && ex.z > 0.001 && ex.z <= 1.0;
#endif
if (vPart == ${Part.tear}) {
  // Stripping, fire and a separate deep opening take the hanging edge with the skin.
  if (sOpen > OP2_OPEN_SKIN && !oldWall) discard;
  if (vSub == 15 && sHole <= 0.0) discard;
  if (!heated && vFire.y > (vSub == 8 ? 0.81 - vFibre.x * 0.58 : 0.15)) discard;
} else
#endif
if (vPart != ${Part.shard}) {
  // Under no hole and no open skin: this is the inside poking through, or about to.
  if (sHole > 0.0 && sAir <= 0.0) discard;
  // The layers an opening took: muscle, then everything.
  if (vPart == ${Part.muscle}) {
    // A through-hole past bone depth leaves open daylight on bodies marked clean (open.ts, +0.25 in OP2_OPEN.x).
    if (sOpn.x > OP2_OPEN_BONE && fract(op2Extra(OP2_OPEN).x) > 0.2) discard;
    // Charred flesh comes off the bone lump by lump, with a broken edge. Raw flesh is torn: where it comes down from
    // the skin's edge to the bone it is in strands with gaps between, and past that only shreds of it cling to the bone,
    // more near the edge than in the middle (the owner's review of stage 1: the old wounds' stringy meat).
    float lump = op2Lump(vBind) + (macro.a - 0.5) * 0.07;
    float shreds = op2Shreds(vFibre, vBind) + (micro.a - 0.5) * 0.05;
    float raw = 1.0 - sOpn.y;
${Gore6.islands ? `    if (sOpn.w > 2.5) {
      // A lifted patch leaves an intact bed between the incisions.
      // If that backing has also failed, pull out coherent bundles.
      float left = macro.a * 0.48 + micro.r * 0.28 + shreds * 0.24;
      float wear = smoothstep(0.50, 0.72, sOpn.x);
      if (left < 0.13 + wear * 0.49) discard;
    } else` : ''}
    if (sOpn.x > OP2_OPEN_MUSCLE) {
      bool burntOn = lump >= mix(1.5, OP2_CLING_MOST, sOpn.y * sOpn.w);
      bool clings = raw > 0.5 && shreds > mix(0.5, 0.58, smoothstep(0.01, 0.08, sOpn.z)) + 0.34 * peeled;
      if (!burntOn && !clings) discard;
    } else if (raw > 0.5 && shreds < smoothstep(OP2_OPEN_SKIN + 0.06, OP2_OPEN_MUSCLE, sOpn.x) * 0.44) discard;
    if (lump < op2Gone(vFire.x, vFibre.z)) discard;
  } else if (sOpn.x > (isBone ? OP2_OPEN_BONE : OP2_OPEN_BONE - 0.08)) discard;
}
// Bone that has come out through the skin is in the open air, and so is everything where the skin has gone; the far
// side of a hollow is in its shade.
if (vPart == ${Part.shard}) sLight = max(sLight, 0.85);
${Gore13.solid ? 'if (!sSolid) ' : ''}sLight = max(sLight, sAir * (gl_FrontFacing ? 1.0 : 0.3) * mix(1.0, 0.55, smoothstep(0.03, 0.12, sUnder) * (1.0 - sOpn.w) * step(sFireO, 0.0)));

// How charred what shows is: an opening's own char, fire's opening, or the char on the skin round a wound.
float sChar = max(sOpn.y * max(step(OP2_OPEN_SKIN - 0.1, sOpn.x), step(0.0, sUnder)), smoothstep(OP2_OPEN_SKIN - 0.12, OP2_OPEN_SKIN, sFireO));
float sHeat = 0.0;
if (ex.z > 0.001) {
  vec4 skinMacro = op2Tri(vBind * 0.9 + 0.37, tw);
  float n = (skinMacro.r * 0.6 + skinMacro.a * 0.4) * 0.7 + micro.b * 0.3;
  vec4 fireAt = op2Extra(${EXTRA_FIRE});
  if (fireAt.w > 0.5) n = n * 0.42 + clamp(distance(vBind, fireAt.xyz) / OP2_FIRE_REACH, 0.0, 1.0) * 0.72;
  sChar = max(sChar, smoothstep(-0.1, 0.08, min(ex.z, 1.0) * 1.45 - 0.2 - n));
  sHeat = op2Extra(${EXTRA_FIRE + 1}).x;
}
vec2 sWind = op2Extra(${EXTRA_BURN}).zw;
bool sBlasted = dot(sWind, sWind) > 0.25;
if (sBlasted) sChar *= 1.0 - smoothstep(-0.05, 0.04, dot(vBind.xz, sWind));
float sDry = op2Extra(${EXTRA_FIRE + 1}).w;

// Channel g of the detail texture is cloth weave, and shows up on anything it is used for as a bandage.
vec3 sAlb = vTint;
float sRough = 0.34;
float sHeight = 0.0;
vec3 sGlow = vec3(0.0);
float sMost = OP2_COAL_MEAT;
vec3 sFlat = vec3(0.0, 0.0, 1.0);
// Splits in a crust, as the skin's char has them (material.ts, op2Crack).
float crack = 1.0 - smoothstep(0.006, 0.022, abs(macro.a - 0.5 + (micro.a - 0.5) * 0.05));
#ifdef OP2_TORN_SURFACES
if (vPart == ${Part.tear}) {
  float t = vFibre.x;
  sChannel = 0.86;
  sGore = 0.0;
  #ifdef OP2_STRATA
  if (vSub == 12) {
    // Archived marks sit on intact skin only. A later active opening wins.
    float radius = length(vFibre.xy);
    float grain = (micro.a - 0.5) * 0.36 + (macro.a - 0.5) * 0.39;
    float r = radius + grain;
    if (sHole <= 0.0 || r > 1.42 + (micro.r - 0.32) * 0.77 + grain * 0.56) discard;
    float fibreEdge = 1.0 - smoothstep(0.02, 0.17, abs(r - 0.89));
    float torn = smoothstep(0.17, 0.74, micro.r * 0.56 + macro.a * 0.44);
    float wall = smoothstep(0.47, 0.84, r) * (1.0 - smoothstep(0.85, 1.41, r));
    sAlb = vec3(0.005, 0.0001, 0.0004) + vec3(0.087, 0.002, 0.006) * wall;
    sAlb += (vTint * 0.58 + vec3(0.049, 0.032, 0.028)) * fibreEdge * torn;
    sAlb += vec3(0.028, 0.001, 0.004) * smoothstep(1.06, 1.47, r);
    sAlb *= 0.4 + 0.92 * macro.r;
    sHeight = -0.002 * (1.0 - smoothstep(0.21, 0.82, radius)) + 0.00078 * fibreEdge;
    sRough = 0.68 - 0.44 * fibreEdge + sDry * 0.16;
    sAir = 0.03;
    sLight = 0.25 + 0.29 * smoothstep(0.51, 0.79, r) + 0.42 * fibreEdge;
  } else if (vSub == 8) {
    float u = vFibre.y;
    // Fixed fabric coordinates keep the weave attached while the strip twists.
    vec2 st = vec2(u * 9.0, t * 19.0);
    float thread = sin(st.x * 6.283) * sin(st.y * 6.283);
    float weave = thread * (1.0 - smoothstep(0.18, 0.89, length(fwidth(st))));
    float fibre = texture2D(tDetail, vec2(u * 0.81, t * 0.082)).g;
    float hem = abs(u - 0.5) * 2.0;
    if (t > 0.81 + fibre * 0.25 || hem > 0.92 + 0.18 * fibre) discard;
    float wet = 1.0 - smoothstep(0.08, 0.95, t + (fibre - 0.5) * 0.66);
    float fray = smoothstep(0.72, 0.98, max(t, hem)) * (0.29 + 0.68 * fibre);
    vec3 fabric = mix(vTint * (gl_FrontFacing ? 0.93 : 0.64), vec3(0.41, 0.30, 0.245), fray);
    sAlb = mix(fabric, vec3(0.091, 0.0028, 0.007), 0.85 * wet) * (0.77 + 0.14 * weave + 0.34 * fibre);
    if (!heated) sAlb = mix(sAlb, vec3(0.012, 0.006, 0.003), smoothstep(0.05, 0.34, vFire.y));
    sHeight = weave * 0.00024 + fibre * 0.00051;
    sLight = 0.42 + t * 0.54;
    sAir = 0.86;
    sRough = 0.79 - 0.49 * wet;
  } else if (vSub >= 3) {
    vec2 op2Grain = vec2(vBind.x * 41.0 + vBind.z * 25.0, vBind.y * 4.0 + vBind.x * 1.9);
    ${Gore7.grain ? GRAIN_UV : ''}
    ${Gore8.solid ? `if (vSub == ${SOLID_PART}) {
      vec2 uv = vTint.xy - 0.5;
      op2Grain = vec2(uv.x * 3.08 + uv.y * (vTint.b - 0.5) + 0.24 * t, uv.y * 0.96 + 0.18 * vFibre.y);
    }` : ''}
    float fibre = texture2D(tDetail, op2Grain).a;
    float ridges = smoothstep(0.23, 0.81, fibre * 0.6 + micro.r * 0.4);
    float highlight = smoothstep(0.51, 0.83, micro.a * 0.65 + macro.a * 0.35);
    if (vSub == 3) {
      // A curved flap shows a narrow fatty edge and a darker underside.
      float raw = smoothstep(0.04, 0.28, t + (fibre - 0.5) * 0.3);
      sAlb = mix(vec3(0.092, 0.004, 0.009), vec3(0.41, 0.064, 0.038), raw * (gl_FrontFacing ? 0.81 : 0.35));
      sAlb += vec3(0.29, 0.126, 0.061) * smoothstep(0.72, 1.03, t + (micro.g - 0.5) * 0.25);
      if (t > 0.69 + 0.31 * micro.b + 0.28 * fibre) discard;
      sAlb *= (0.13 + 0.36 * ridges + 0.07 * highlight) * (0.6 + 0.58 * macro.a);
      sLight = 0.46;
    #ifdef OP2_CUT_BANKS
    } else if (vSub == 13) {
      float nick = smoothstep(0.18, 0.30, t + micro.b * 0.07);
      float bevel = 1.0 - smoothstep(0.008, 0.046, abs(t - 0.235 - 0.035 * fibre));
      float wet = smoothstep(0.26, 0.4, t + 0.05 * micro.a);
      sAlb = mix(vTint * 0.41, vec3(0.096, 0.105, 0.114), nick);
      sAlb = mix(sAlb, vec3(0.063, 0.002, 0.005), wet);
      sAlb += vec3(0.27, 0.25, 0.20) * bevel * (0.4 + 0.6 * ridges);
      sLight = 0.79 - t;
    } else if (vSub == 14) {
      float crest = 1.0 - smoothstep(0.035, 0.46, abs(t - 0.57 + 0.14 * micro.g));
      float core = 0.28 + 0.68 * ridges + 0.16 * highlight;
      sAlb = mix(vec3(0.033, 0.001, 0.002), vec3(0.34, 0.007, 0.016), crest) * core;
      sAlb += vec3(0.28, 0.062, 0.027) * smoothstep(0.61, 0.85, t) * highlight;
      sLight = 0.18 + 0.27 * crest;
    #endif
    } else if (vSub == 10) {
      // The sliced exterior rolls into a darker, pleated recess. Narrow
      // edges take the colour of the remaining cloth or exposed plating.
      float metal = step(1.5, vFibre.z);
      float raw = smoothstep(0.14, 0.38 + 0.11 * metal, t + 0.08 * fibre);
      float line = 1.0 - smoothstep(0.0, 0.09, abs(t - 0.37 - 0.06 * fibre));
      vec3 rim = mix(vTint * 0.51, vec3(0.21, 0.17, 0.14), 0.36 + metal * 0.48);
      sAlb = mix(rim, vec3(0.26, 0.008, 0.017) * (0.4 + 0.99 * ridges), raw);
      sAlb += vec3(0.33, 0.15, 0.09) * line * (0.31 + 0.69 * highlight);
      sAlb *= 1.0 - 0.78 * smoothstep(0.59, 0.99, t);
      sLight = 0.68 - t * 0.36;
    } else if (vSub == 9) {
      // Wet raised edges around a stretched strip. Keep the centre darker
      // than the folded edge and let the narrow cord underneath show through.
      vec2 grain = vec2(vFibre.y * 0.49 + sin(t * 11.0) * 0.05, t * 0.14);
      float thread = texture2D(tDetail, grain).g;
      float lip = smoothstep(0.25, 0.47, abs(vFibre.y - 0.5) + (thread - 0.5) * 0.16);
      float tension = 4.0 * t * (1.0 - t);
      sAlb = mix(vec3(0.083, 0.001, 0.003), vec3(0.39, 0.022, 0.015), tension * 0.62);
      sAlb += vec3(0.33, 0.107, 0.065) * (lip * 0.85 + 0.43 * smoothstep(0.55, 0.88, thread));
      sAlb *= 0.40 + 0.69 * thread + 0.39 * ridges;
      sLight = 0.49 + 0.20 * tension;
    } else if (vSub == 6) {
      // A slim convex ridge on a translucent strand. A red meniscus at
      // the edge lets the centre catch a glint even inside a dark recess.
      float centre = smoothstep(0.21, 0.87, vFibre.y + (fibre - 0.5) * 0.46);
      sAlb = mix(vec3(0.10, 0.002, 0.005), vec3(0.52, 0.104, 0.067), centre);
      sAlb += vec3(0.18, 0.105, 0.072) * highlight * centre;
      sAlb *= 0.61 + 0.47 * ridges;
      sLight = 0.37 + 0.27 * centre;
    } else if (vSub == 7 || vSub == 15) {
      // Ridges break up the transition from the lip into the deeper shadow.
      float crest = 1.0 - smoothstep(0.03, 0.43, abs(t - 0.38 + (fibre - 0.5) * 0.25));
      sAlb = mix(vec3(0.086, 0.001, 0.004), vec3(0.39, 0.018, 0.014), ridges);
      sAlb += vec3(0.22, 0.059, 0.036) * crest * highlight;
      sLight = 0.20 + 0.31 * crest + 0.10 * ridges - 0.17 * t;
    } else {
      sAlb = mix(vec3(0.043, 0.001, 0.004), vec3(0.46, 0.026, 0.021), 0.20 + 0.61 * ridges);
      sAlb += vec3(0.18, 0.056, 0.032) * highlight;
      if (vSub == 5) sAlb = mix(sAlb, vec3(0.51, 0.24, 0.17), 0.26 + 0.47 * ridges);
      sLight = 0.29 + 0.25 * t;
      sAlb *= 0.40 + 0.2 * macro.a;
    }
    sAlb *= 0.58 + 0.58 * vFibre.y;
    sHeight = (fibre - 0.5) * 0.0017 + (macro.a - 0.5) * 0.0006;
    sRough = vSub == 6 ? 0.23 : mix(0.28, 0.43, 1.0 - highlight);
    ${Gore7.grain ? GRAIN_MATERIAL : ''}
    ${Gore8.solid ? `if (vSub == ${SOLID_PART}) {
      float front = smoothstep(0.20, 0.86, vFibre.y);
      float crest = 1.0 - smoothstep(0.02, 0.47, abs(t - 0.56 + (fibre - 0.5) * 0.23));
      float thread = smoothstep(0.58, 0.79, fibre * 0.82 + micro.a * 0.18);
      float rim = smoothstep(0.79, 1.0, t + (fibre - 0.54) * 0.35);
      sAlb = mix(vec3(0.012, 0.0004, 0.001), vec3(0.23, 0.008, 0.012), (0.23 + 0.77 * front) * (0.39 + 0.61 * ridges));
      sAlb += vec3(0.162, 0.054, 0.029) * (rim * (0.3 + 0.62 * thread) + crest * thread * front * 0.72);
      sAlb *= (0.38 + 0.47 * micro.a + 0.34 * macro.r);
      sHeight = (fibre - 0.5) * 0.00112 + crest * 0.00032 + (highlight - 0.5) * 0.00056;
      sLight = 0.20 + 0.28 * front + 0.13 * crest;
      sRough = 0.37 - 0.11 * crest - 0.055 * highlight;
    }` : ''}
    #ifdef OP2_WICKING
    if ((vSub == 13 || vSub == 10) && sLoad > 0.0) {
      float reach = t + (macro.r - 0.5) * 0.38 + (micro.b - 0.5) * 0.16 + 0.22 * sLoad;
      float wet = smoothstep(0.09, 0.31, reach) * (1.0 - smoothstep(0.5, 0.87, t)) * smoothstep(0.0, 0.15, sLoad);
      float ripple = smoothstep(0.26, 0.72, 0.6 * fibre + 0.4 * macro.a);
      sAlb = mix(sAlb, mix(vec3(0.052, 0.001, 0.002), vec3(0.27, 0.006, 0.011), ripple), wet * 0.89);
      sHeight = mix(sHeight, 0.00042 * ripple, wet);
      sRough = mix(sRough, 0.21, wet);
    }
    #endif
    sAir = 0.16;
    ${Gore13.solid ? `if (vSub != 12) {
      // The banks of a cut and the shreds in it, in the flesh of the solid edges: fat under the skin, then red, never black.
      Op2Flesh fl = op2Muscle(vBind.y + 0.4 * t * 0.02, vBind.x + vBind.z + t * 0.02, micro, macro), fat = op2Fat(vec2(vBind.x + vBind.z, vBind.y), micro, macro);
      float bank = float(vSub == 10 || vSub == 13), fatty = bank * smoothstep(0.16, 0.30, t) * (1.0 - smoothstep(0.42, 0.62, t));
      vec3 deepRed = mix(fl.alb, fat.alb, fatty);
      float keep = bank * (1.0 - smoothstep(0.10, 0.24, t));
      sAlb = mix(deepRed, max(sAlb, vTint * 0.4), keep);
      sRough = min(sRough, fl.rough);
      sLight = max(sLight, 0.82 - 0.22 * t);
      sAir = 0.75;
    }` : ''}
  } else
  #endif
  if (vSub == 0) {
    // The inner wall is fitted to the skin. Keep the wet grooves aligned across
    // overlapping mouths and let the body's actual anatomy show in the core.
    float vein = texture2D(tDetail, vec2(vBind.x * 32.0 + vBind.z * 26.0, vBind.y * 4.0 + vBind.x * 2.0)).a;
    float strand = smoothstep(0.32, 0.72, vein * 0.34 + micro.r * 0.32 + macro.r * 0.34);
    float deep = smoothstep(0.06, 0.89, t + (micro.a - 0.5) * 0.24 + (macro.r - 0.5) * 0.28);
    sAlb = mix(vec3(0.025, 0.0009, 0.002), vec3(0.23, 0.010, 0.012), strand) * (0.54 + vFibre.y * 0.72);
    float strandTip = smoothstep(0.60, 0.78, vein * 0.51 + micro.g * 0.49);
    sAlb += vec3(0.21, 0.049, 0.03) * strandTip * (0.23 + strand);
    // A tattered, lighter seam is only exposed on the shallowest ridges.
    float seam = 1.0 - smoothstep(0.015, 0.095, abs(t - 0.17 + (macro.r - 0.5) * 0.16));
    sAlb += vec3(0.14, 0.043, 0.021) * strand * seam;
    sAlb *= 1.0 - deep * 0.81;
    sHeight = (vein - 0.5) * 0.00058 + (micro.b - 0.5) * 0.00063 + (macro.a - 0.5) * 0.003 + 0.00056 * seam;
    sLight = mix(0.51, 0.057, deep);
    sRough = 0.28 + 0.22 * deep;
  } else {
    // The front keeps some of the original colour. Red wicks into the underside.
    float fibre = smoothstep(0.14, 0.90, micro.g * 0.7 + micro.r * 0.3);
    vec3 raw = vec3(0.049, 0.0019, 0.003) * (0.6 + fibre);
    vec3 face = vFibre.z < 0.5 ? vec3(0.19, 0.013, 0.008) : vTint * (0.3 + fibre * 0.45);
    bool paint = vFibre.z > 1.5 && vFibre.z < 2.5;
    if (paint) face = mix(face, vec3(0.39, 0.40, 0.43), 0.37 + 0.32 * fibre);
    else if (vFibre.z > 0.5) face = mix(face, vec3(0.46, 0.35, 0.28), 0.18 + 0.42 * fibre);
    if (vSub == 1 && t > 0.85 + 0.20 * fibre) discard;
    float worn = vSub == 2 ? 0.79 : clamp(0.14 + 0.83 * t + 0.38 * (fibre - 0.5), 0.0, 1.0);
    sAlb = mix(raw, face, worn * (gl_FrontFacing ? 0.82 : 0.54));
    sAlb += vec3(0.12, 0.095, 0.069) * smoothstep(0.73, 1.0, t) * fibre;
    sRough = paint ? 0.28 : 0.34 + 0.34 * worn;
    sAlb *= 0.55 + 0.69 * vFibre.y;
    if (!paint) sAlb = mix(sAlb, raw, 0.74 * (1.0 - smoothstep(0.54, 1.0, t + (micro.r - 0.5) * 0.56)));
    if (vSub == 2) sAlb += vec3(0.13, 0.08, 0.055) * (0.41 + fibre);
    sHeight = (fibre - 0.5) * 0.0008;
    sLight = mix(0.41, 0.85, t);
    sAir = 0.84;
  }
  ${HEAT_LAYER}
} else
#endif
if (vPart == ${Part.muscle}) {
  // Long along the muscle, the way its fibres run: round a limb's sleeve fast and along it slow; anything else by the
  // body's own up and down.
  float streak;
  if (abs(vFibre.x - 0.5) > 1e-4) {
    vec2 fuv = vec2(vFibre.y * 13.0, vFibre.x * 1.1 + vBind.y * 0.9);
    streak = texture2D(tDetail, fuv).a * 0.65 + texture2D(tDetail, fuv * vec2(2.3, 1.9) + 0.37).r * 0.35;
  } else {
    vec4 fibre = op2Tri(vBind * vec3(13.0, 2.4, 13.0), tw);
    streak = fibre.a * 0.65 + fibre.r * 0.35;
  }
  sAlb = mix(vec3(0.25, 0.031, 0.03), vec3(0.075, 0.006, 0.01), smoothstep(0.3, 0.7, streak));
  // Fat in clumps between the fibres, thin here and thick there.
  sAlb = mix(sAlb, vec3(0.4, 0.27, 0.13), smoothstep(0.6, 0.7, macro.a * 0.7 + micro.a * 0.3) * 0.28);
  // Pale tendon where a muscle runs out at its ends, in strands.
  float tendon = (smoothstep(0.84, 0.97, vFibre.x) + smoothstep(0.16, 0.03, vFibre.x)) * smoothstep(0.3, 0.7, streak);
  sAlb = mix(sAlb, vec3(0.4, 0.26, 0.22), tendon * 0.6);
  // The fat under the skin, as a pale line where the skin stops.
  float fatLine = sOpn.z > 0.0 && gl_FrontFacing ? 1.0 - smoothstep(0.0005, 0.003 + macro.a * 0.003, sOpn.z) : 0.0;
  sAlb = mix(sAlb, vec3(0.36, 0.23, 0.12) * (0.8 + micro.a * 0.4), fatLine * 0.45);
  // Torn: stringy, the fibres standing apart, pale and wet along each strand and dark between them (the old wounds'
  // look the owner chose over stage 1's), most where it was torn from the skin and on what clings to the bone.
  float fine = texture2D(tDetail, vec2(vFibre.y * 41.0 + vBind.x * 3.0 + 0.11, vFibre.x * 2.3 + vBind.y * 2.0)).r;
  float string = smoothstep(0.55, 0.8, fine * 0.6 + streak * 0.4);
  float tornHere = max(smoothstep(OP2_OPEN_SKIN + 0.02, OP2_OPEN_MUSCLE, sOpn.x), sAir * 0.6) * (1.0 - sOpn.y);
${Gore6.islands ? `  if (sOpn.w > 2.5) {
    float slip = (macro.a - 0.5) * 0.38 + (micro.a - 0.5) * 0.09;
    vec2 fibre = vec2(dot(vBind, vec3(12.1, 6.4, 5.0)) + slip, dot(vBind, vec3(-1.9, 2.85, 0.0)));
    vec4 strip = texture2D(tDetail, fibre);
    float across = smoothstep(0.24, 0.74, strip.a * 0.65 + strip.r * 0.35);
    sAlb *= mix(vec3(0.51, 0.36, 0.52), vec3(1.07, 1.08, 0.91), across);
    sAlb += vec3(0.079, 0.011, 0.012) * across * (1.0 - smoothstep(0.005, 0.042, sOpn.z));
    streak = mix(streak, across, 0.38);
  }` : ''}
  sAlb = mix(sAlb, vec3(0.36, 0.09, 0.08), string * tornHere * 0.45);
  sAlb *= 1.0 - smoothstep(0.38, 0.18, fine * 0.6 + streak * 0.4) * tornHere * 0.4;
  // In the open it is wet over fine ridges: it catches the light along each strand.
  sRough = mix(0.22, 0.42, streak) + tendon * 0.12 + sAir * 0.05 - string * tornHere * 0.1;
  sHeight = (streak - 0.5) * mix(0.005, 0.003, sAir) + (string - 0.5) * 0.0016 * tornHere;
  // Charred: a black-brown crust, lumpy, split, darker in its fibres. Dark red deep in the splits; they glow while hot.
  vec3 crust = mix(vec3(0.055, 0.037, 0.029), vec3(0.02, 0.016, 0.014), smoothstep(0.25, 0.7, streak * 0.6 + macro.r * 0.4));
  crust = mix(crust, vec3(0.078, 0.053, 0.04), smoothstep(0.6, 0.8, macro.a * 0.6 + micro.r * 0.4) * 0.6);
  crust = mix(crust, mix(vec3(0.022, 0.005, 0.004), vec3(0.1, 0.009, 0.006), sHeat), crack);
  if (sBlasted) {
    // Missing strips on the blast side expose the actual shin and foot bones.
    if (sFireO > .56 && macro.a * .58 + micro.a * .42 > .54) discard;
    float fibre = smoothstep(.34,.68,streak * .7 + fine * .3);
    crust = mix(vec3(.012,.006,.005),vec3(.171,.009,.008),fibre * (.3 + .7 * macro.a));
  }
  sAlb = mix(sAlb, crust, sChar);
  sRough = mix(sRough, 0.88 - crack * 0.3 * sHeat, sChar);
  sHeight = mix(sHeight, (macro.a - 0.5) * 0.009 + (micro.a - 0.5) * 0.0015 - crack * 0.0012, sChar);
  float lit = sHeat * smoothstep(1.0 - sHeat * 1.15, 1.25 - sHeat * 1.15, macro.r * 0.55 + micro.a * 0.45);
  sGlow = vec3(0.95, 0.3, 0.05) * crack * lit * 0.85 * sChar;
} else if (isBone) {
  bool tooth = vPart == ${Part.tooth};
  // Never clean. Blood sits on it in a film, and the bone shows through where it has run off.
  // In the open it has mostly run off: stains, not a coat.
  // Near where it was torn from the meat (within a few centimetres of a round's opening's edge) it is coated.
  float coat = (1.0 - sOpn.y) * (1.0 - smoothstep(0.03, 0.09, sOpn.z)) * step(-0.5, sOpn.z) * (tooth ? 0.3 : 1.0);
  coat *= 1.0 - peeled * 0.92;
  float film = smoothstep(mix(0.34, 0.36, sAir) - coat * 0.22, mix(0.62, 0.7, sAir) - coat * 0.12, macro.a * 0.55 + micro.a * 0.45) * (tooth ? 0.4 : 1.0);
  film *= 1.0 - peeled * 0.6;
  sAlb = mix(vTint * (0.6 + micro.r * 0.22 + macro.r * 0.14), vec3(0.11, 0.011, 0.009), film * mix(0.82, 0.74, sAir));
  // Torn meat stuck to it in threads, by its own grain, where it was torn from the meat.
  float threads = smoothstep(0.52, 0.66, texture2D(tDetail, vec2(vBind.x * 31.0 + vBind.z * 23.0, vBind.y * 6.0 + 0.4)).a) * coat;
  sAlb = mix(sAlb, vec3(0.24, 0.022, 0.02), threads * 0.9);
  sRough = mix(tooth ? 0.3 : 0.42, 0.2, film);
  sHeight = (micro.a - 0.5) * mix(0.0016, 0.0006, sAir);
  if (isBone && sChannel > 0.0 && !tooth) {
    float flecks = smoothstep(0.34, 0.67, micro.a * 0.7 + macro.r * 0.3);
    vec3 table = liningBone ? mix(vec3(0.16, 0.019, 0.014), vec3(0.63, 0.37, 0.22), flecks)
                            : mix(vec3(0.47, 0.30, 0.16), vec3(0.85, 0.73, 0.52), flecks);
    sAlb = mix(sAlb, table, 0.8 * sChannel);
    sHeight += (flecks - 0.5) * 0.0012;
  }
  // Charred: sooty grey-brown, black in patches, never cream; a hollow stays a hollow. Teeth keep some of their pale.
  float soot = smoothstep(0.42, 0.74, macro.r * 0.6 + micro.a * 0.4);
  float shade = clamp(vTint.r / 0.66, 0.08, 1.2);
  vec3 burntBone = mix((tooth ? vec3(0.34, 0.3, 0.21) : vec3(0.17, 0.145, 0.112)) * (0.72 + micro.r * 0.3), vec3(0.026, 0.022, 0.02), soot * (tooth ? 0.45 : 0.85)) * shade;
  ${BURN_AWAY ? `// Burnt away (stage 3a): never a clean bone. Soot over most of it, and charred meat still stuck to it in patches,
  // standing proud, as the owner asked ("chunks of charred muscle still on the bone"); teeth keep their pale.
  if (!tooth) {
    float stuck = smoothstep(0.5, 0.62, op2Lump(vBind * 1.6 + 0.3) * 0.55 + macro.a * 0.3 + micro.r * 0.15);
    burntBone = mix(burntBone * mix(1.0, 0.45, smoothstep(0.3, 0.6, macro.r)), mix(vec3(0.045, 0.03, 0.022), vec3(0.016, 0.012, 0.01), micro.a), stuck);
    sHeight += stuck * 0.0025 * sChar;
  }` : ''}
  if (sBlasted) burntBone = mix(burntBone, vec3(.32,.23,.16), .42 * micro.r);
  sAlb = mix(sAlb, burntBone, sChar);
  sRough = mix(sRough, 0.74, sChar);
  sMost = tooth ? OP2_COAL_TOOTH : OP2_COAL_BONE * shade;
} else {
  vec4 fibre = op2Tri(vBind * vec3(13.0, 2.4, 13.0), tw);
  float veins = smoothstep(0.86, 0.97, 1.0 - abs(fibre.a * 2.0 - 1.0));
  // An eye is smooth and wet, with a few red threads: by its colour, which no other organ has.
  float eye = max(step(0.5, vTint.g), step(vTint.r, 0.08));
  sAlb = vTint * mix(0.5 + macro.a * 0.8, 0.95, eye);
  sAlb = mix(sAlb, sAlb * vec3(0.42, 0.2, 0.32), veins * mix(0.7, 0.0, eye));
  sAlb = mix(sAlb, vec3(0.3, 0.02, 0.02), eye * step(0.5, vTint.g) * smoothstep(0.9, 0.98, 1.0 - abs(micro.a * 2.0 - 1.0)) * 0.6);
  sRough = mix(0.15 + micro.a * 0.14, 0.08, eye);
  sHeight = ((macro.a - 0.5) * 0.008 + (micro.a - 0.5) * 0.0012) * (1.0 - eye);
  ${Gore7.vessels ? ORGAN_SURFACE : ''}
  ${Gore8.organs ? `if (vTint.b < 0.0 && vPart == ${Part.organ}) {
    // Vessels end at the cut. Its wet rim gives way to a darker, rough
    // cross-section with depth. Keep the shared charring and drying path.
    float depth = -vTint.b;
    float crest = 1.0 - smoothstep(0.035, 0.28, abs(depth - 0.22 + 0.13 * (micro.a - 0.5)));
    float groove = smoothstep(0.29, 0.77, 0.63 * fibre.a + 0.37 * micro.r);
    float shine = smoothstep(0.58, 0.8, micro.a * 0.48 + macro.a * 0.52);
    float wall = smoothstep(0.0, 0.18, depth);
    vec3 cut = ${Gore13.solid ? 'mix(vec3(0.21,0.026,0.024), vec3(0.075,0.0055,0.0068), smoothstep(0.1,0.9,depth))' : 'mix(vec3(0.18,0.004,0.008), vec3(0.014,0.0005,0.002), smoothstep(0.1,0.9,depth))'};
    cut *= ${Gore13.solid ? '0.66 + 0.48' : '0.40 + 0.68'} * groove;
    cut += vec3(0.19,0.045,0.022) * crest * (0.18 + 0.64 * shine);
    sAlb = mix(max(sAlb, vec3(0.0)), cut, wall);
    sHeight = mix(sHeight, (fibre.a - 0.5) * 0.00135 + (micro.a - 0.5) * 0.0011 + 0.0006 * crest, wall);
    sRough = mix(sRough, 0.31 + 0.11*depth - 0.12*crest, wall);
    sLight = mix(sLight, 0.85 - 0.41*depth, wall);
  }` : ''}
  if (vSub == ${Organ.brain}) {
    float warp = stumpNoise(vBind * 22.0 + 3.0);
    float crease = brainGroove(vBind, warp);
    float vessel = 1.0 - smoothstep(0.01, 0.065, abs(stumpNoise(vBind * 34.0 + warp * 0.42)));
    sAlb = mix(sAlb * vec3(1.05, 0.85, 0.80), vec3(0.089, 0.004, 0.008), crease * 0.94);
    sAlb = mix(sAlb, vec3(0.24, 0.007, 0.012), vessel * 0.75);
    sHeight += 0.00055 * vessel - 0.0035 * crease;
    sRough = 0.32 - 0.11 * crease;
  }
  // Charred: shrivelled and black.
  sAlb = mix(sAlb, mix(vec3(0.022, 0.012, 0.009), vec3(0.008), macro.a), sChar);
  sRough = mix(sRough, 0.85, sChar);
  sHeight *= 1.0 + sChar;
}
${Gore13.solid ? `if (sSolid && vPart != ${Part.tooth}) {
  if (vPart == ${Part.muscle}) {
    // Along the fibres of whichever muscle it is.
    vec2 run;
    if (abs(vFibre.x - 0.5) > 1e-4) run = vec2(vFibre.x * 0.3, vFibre.y);
    else {
      float ang = vRun;
      vec2 at = vec2(abs(sN.x) > 0.75 ? vBind.z * sign(sN.x) : vBind.x * sign(sN.z + 1e-4), vBind.y);
      run = vec2(at.x * cos(ang) + at.y * sin(ang), -at.x * sin(ang) + at.y * cos(ang));
    }
    Op2Flesh fl = op2Muscle(run.x, run.y, micro, macro);
    if (vSub == ${WEB_SUB}) {
      // Between the ribs: thin red meat outside, the wet lining of the chest inside.
      fl.alb = gl_FrontFacing ? mix(fl.alb * 0.92, vec3(0.26, 0.070, 0.054), 0.18) : mix(fl.alb * vec3(0.8, 0.9, 1.0), vec3(0.20, 0.034, 0.030), 0.28 * smoothstep(0.35, 0.7, macro.r * 0.6 + micro.a * 0.4));
      fl.rough = gl_FrontFacing ? fl.rough : 0.24;
    }
    sAlb = mix(fl.alb, sAlb, sChar); sRough = mix(fl.rough, sRough, sChar); sHeight = mix(fl.h, sHeight, sChar);
  } else if (isBone) {
    // Blood left on it in streaks along the bone and pooled at the edges of what still clings, not in spots.
    vec4 smear = op2Tri(vBind * vec3(5.0, 3.1, 5.0) + 0.41, tw), fineS = op2Tri(vBind * vec3(17.0, 9.0, 17.0) + 0.17, tw);
    // Pitted, and streaked along its length, with blood down in the pits and thin on the rest.
    vec4 pit = op2Tri(vBind * vec3(43.0, 31.0, 43.0) + 0.29, tw);
    float pits = 1.0 - smoothstep(0.28, 0.52, pit.a * 0.6 + fineS.r * 0.4);
    float film = smoothstep(0.42, 0.68, smear.a * 0.50 + fineS.a * 0.32 + pit.r * 0.18);
    vec3 bone = vTint * mix(vec3(0.58, 0.50, 0.40), vec3(0.80, 0.72, 0.60), fineS.r);
    bone = mix(bone, bone * vec3(0.34, 0.050, 0.042) + vec3(0.040, 0.0011, 0.0013), 0.34 + film * 0.60);
    bone *= 1.0 - 0.10 * smoothstep(0.4, 0.7, pit.g);
    bone = mix(bone, vec3(0.105, 0.012, 0.009), pits * 0.72);
    sHeight = mix((smear.a - 0.5) * 0.0016 + (fineS.a - 0.5) * 0.0009, sHeight, sChar);
    sAlb = mix(bone, sAlb, sChar); sRough = mix(mix(0.38, 0.15, film), sRough, sChar);
  } else {
    float film = smoothstep(0.35, 0.7, macro.a * 0.6 + micro.r * 0.4);
    // Each organ keeps a colour of its own among the red: pink lungs, a dark heart, a brown liver, a pale stomach.
    vec3 hue = vec3(1.0);
    if (vPart == ${Part.organ}) hue = vSub == ${Organ.lungL} || vSub == ${Organ.lungR} ? vec3(1.10, 1.62, 1.60) : vSub == ${Organ.heart} ? vec3(0.72, 0.50, 0.58) : vSub == ${Organ.liver} ? vec3(0.80, 1.55, 1.20) : vSub == ${Organ.stomach} ? vec3(1.30, 1.75, 1.35) : hue;
    // What each is made of, close to: lobes and a net of fine vessels on a lung, fibres and fat on a heart, grain in a liver.
    vec4 g1 = op2Tri(vBind * 7.5 + 0.13, tw), g2 = op2Tri(vBind * 21.0 + 0.57, tw), g3 = op2Tri(vBind * vec3(26.0, 4.0, 26.0) + 0.21, tw);
    // Vessels are drawn as lines, not read from the texture, which is too coarse for them: two sizes, thinning out and joining up.
    vec3 q1 = vBind * 88.0, q2 = vBind * 215.0 + 1.7;
    q1 += 0.55 * sin(q1.yzx * 1.7 + 0.4) + (macro.a - 0.5) * 1.6; q2 += 0.6 * sin(q2.zxy * 1.4) + (macro.r - 0.5) * 2.2;
    float n1 = sin(q1.x + 1.6 * sin(q1.y * 0.62 + q1.z * 0.4)) + 0.8 * sin(q1.y * 1.25 - 1.3 * sin(q1.x * 0.71 - q1.z));
    float n2 = sin(q2.x + 1.5 * sin(q2.y * 0.7 + q2.z * 0.5)) + 0.8 * sin(q2.y * 1.2 - 1.4 * sin(q2.x * 0.66 - q2.z));
    float w1 = 0.02 + 0.085 * smoothstep(0.35, 0.75, g1.r), aa1 = fwidth(n1), aa2 = fwidth(n2);
    float net = max((1.0 - smoothstep(w1, w1 + 0.05 + aa1, abs(n1))) * (1.0 - smoothstep(0.5, 1.6, aa1)) * smoothstep(0.34, 0.60, g1.g * 0.6 + macro.r * 0.4), 0.5 * (1.0 - smoothstep(0.07, 0.14 + aa2, abs(n2))) * smoothstep(0.35, 0.6, g1.a) * (1.0 - smoothstep(0.4, 1.4, aa2)));
    float grain = smoothstep(0.28, 0.72, g2.r * 0.55 + g1.r * 0.45);
    if (vPart == ${Part.organ} && sLight > 0.0) {
      bool isLung = vSub == ${Organ.lungL} || vSub == ${Organ.lungR};
      hue *= isLung ? 0.76 + 0.44 * grain : 0.66 + 0.62 * grain;
      if (vSub == ${Organ.heart}) hue *= mix(0.74, 1.20, smoothstep(0.3, 0.7, g3.a));
      sAlb = mix(sAlb, sAlb * (isLung ? vec3(0.52, 0.15, 0.24) : vec3(0.45, 0.35, 0.40)), net * (isLung ? 0.80 : 0.5));
      if (vSub == ${Organ.heart} || vSub == ${Organ.stomach}) sAlb = mix(sAlb, vec3(0.33, 0.175, 0.070), smoothstep(0.58, 0.72, macro.a * 0.7 + g1.g * 0.3) * (vSub == ${Organ.heart} ? 0.55 : 0.3));
      sHeight += (g1.r - 0.5) * 0.0010 + net * 0.0003 + (vSub == ${Organ.heart} ? (g3.a - 0.5) * 0.0002 : 0.0);
      sRough = mix(sRough + 0.04, sRough + 0.20, grain);
    }
    // Blood in streaks and pools over it, not all of it.
    sAlb = mix(mix(sAlb * hue, sAlb * vec3(0.45, 0.12, 0.12) + vec3(0.045, 0.0012, 0.0016), smoothstep(0.35, 1.0, film) * 0.60), sAlb, sChar);
  }
}` : ''}
// Everything near a wound has blood on it, unless it is burnt.
sAlb = mix(sAlb, vec3(0.11, 0.005, 0.006), sGore * 0.4 * (isBone ? 0.5 : 1.0) * (1.0 - sChar));
// Dried (Character.setDry): darker, browner and dull, as on the skin. Not for bone, which only loses the wet on it.
#ifdef OP2_STRATA
// With the inner lining gone, light reaches the exposed folds. Leave
// punctures, sealed tissue, bare outside surfaces and bone to their own paths.
if (sAperture > 0.0 && !isBone && vPart != ${Part.tear}) {
  float through = sAperture * (1.0 - sAir) * (1.0 - sChar);
  sRecess *= 1.0 - 0.64 * through;
  sLight = max(sLight, 0.47 * through);
}
if (sExposed > 0.0) {
  float breakLine = clamp(sBroken, 0.0, 1.0);
  sAlb = mix(sAlb, vec3(0.34, 0.21, 0.11) * (0.45 + 0.85 * micro.a), 0.47 * sExposed * (1.0 - sChar));
  sAlb *= 1.0 - 0.89 * breakLine;
  sHeight -= 0.0022 * breakLine;
  sLight = max(sLight, 0.86 * sExposed);
  sRecess *= 1.0 - 0.59 * sExposed;
  sChannel = max(sChannel, 0.85 * sExposed);
}
#ifdef OP2_CUT_BANKS
if (isBone && sSlit > 0.0) {
  float pulp = smoothstep(0.28, 0.84, micro.r * 0.71 + macro.a * 0.29);
  sAlb = mix(sAlb, vec3(0.20, 0.036, 0.021) * (0.44 + 0.98 * pulp),
    sSlit * (0.36 + 0.44 * pulp) * (1.0 - sChar));
}
#endif
#ifdef OP2_SECTIONS
if (vPart == ${Part.bone} && vSub == ${BoneSection.code}) {
  // Begin in the uncut bone's finish. Leave pale ridges on the new shell
  // around a darker, recessed core, even where the two materials overlap.
  float fresh = max(1.0 - vFibre.x, smoothstep(0.0, 0.23, abs(vFibre.y - ${BoneSection.root}))) * (1.0 - sChar);
  float pores = smoothstep(0.34, 0.68, micro.a * 0.64 + macro.r * 0.36);
  vec3 core = mix(vec3(0.055, 0.005, 0.004), vec3(0.30, 0.063, 0.024), pores);
  vec3 shell = mix(vec3(0.22, 0.104, 0.055), vec3(0.66, 0.47, 0.29), pores);
  sAlb = mix(sAlb, mix(core, shell, vFibre.x) * (0.41 + 0.71 * vFibre.y), fresh);
  sHeight += (pores - 0.5) * 0.0014 * fresh;
  sLight = max(sLight, 0.74 * fresh);
}
#endif
#endif
${RESPONSE_INNER}
sAlb *= mix(vec3(1.0), mix(vec3(1.0), vec3(0.58, 0.44, 0.44), sDry), (isBone ? 0.4 : 1.0) * (1.0 - sChar));
sRough = mix(sRough, max(sRough, 0.62), sDry * (1.0 - sChar));
diffuseColor.rgb = sAlb;
`;

const FRAG_NORMAL = /* glsl */ `
{
  vec3 op2Obj = mat3(vSk0, vSk1, vSk2) * sN;
  normal = normalize(normalMatrix * op2Obj) * faceDirection;
  // The rim is taken off the surface as built: off the bumped one it draws a light line along every split in a crust.
  sFlat = normal;
  normal = op2Bump(-vViewPosition, normal, sHeight, faceDirection);
}
`;

// The rim is the skin's own readability cheat (material.ts): what is in the open has to separate from a dark world as
// the rest of the body does.
const FRAG_EMISSIVE = /* glsl */ `
totalEmissiveRadiance += sGlow + vec3(0.32, 0.48, 0.72) * (pow(1.0 - saturate(dot(sFlat, normalize(vViewPosition))), 3.0) * 0.22 * sAir * (1.0 - sChar * 0.6) * float(gl_FrontFacing));
`;

const FRAG_AO = /* glsl */ `
{
  #ifdef OP2_TORN_SURFACES
  #ifdef OP2_CUT_BANKS
  if (vPart != ${Part.tear} && sSlit > 0.0${Gore13.solid ? ' && !sSolid' : ''}) {
    sLight *= 1.0 - sSlit * (isBone ? 0.76 : 0.78);
    sChannel = max(sChannel, sSlit);
    reflectedLight.directSpecular *= 1.0 - 0.73 * sSlit;
    reflectedLight.indirectSpecular *= 1.0 - 0.76 * sSlit;
  }
  #endif
  ${Gore13.solid ? 'if (sSolid) sRecess = 0.0;' : ''}
  if (vPart != ${Part.tear}) sLight *= 1.0 - 0.77 * sRecess;
  if (vPart == ${Part.tear} || sRecess > 0.0) {
    float direct = dot(reflectedLight.directDiffuse / max(material.diffuseColor, vec3(0.003)), vec3(0.2126, 0.7152, 0.0722));
    float wet = vPart == ${Part.tear} ? (vSub >= 3 ? 0.43 : vSub == 0 ? 0.32 : 0.085) : sRecess * 0.41;
    reflectedLight.directDiffuse /= 1.0 + direct * wet;
    reflectedLight.directSpecular /= 1.0 + direct * wet * 1.2;
  }
  #endif
  reflectedLight.indirectDiffuse *= sLight;
  reflectedLight.indirectSpecular *= sLight;
  reflectedLight.directDiffuse *= sLight;
  reflectedLight.directSpecular *= sLight;
  // Keep a wet highlight without blowing out the detail inside the cut under a bright key light.
  if (sChannel > 0.0) {
    vec3 spec = reflectedLight.directSpecular;
    reflectedLight.directSpecular /= 1.0 + sChannel * 3.0 * max(spec.r, max(spec.g, spec.b));
  }
  float op2Facing = saturate(dot(normal, normalize(vViewPosition)));
  float op2Raw = 1.0 - sChar;
  // Down a wound's hole: a warm light from the viewer's side. This map lights everything blue and dim, which turns red
  // to black, and a wound has to read as flesh wherever it is. Coming from the eye, it shapes what it falls on and gives
  // wet things a shine.
  float op2Hole = (1.0 - sAir) * op2Raw;
  #ifdef OP2_APERTURE
  if (sReturn > 0.0) {
    // Screen-space AO also darkens our baked recess. Restore a little
    // return through the opening, preserving dry, burnt and shadowed folds.
    float reveal = uCavityBounce * sReturn * op2Hole * (1.0 - 0.65 * sDry) * (1.0 - 0.76 * min(sLight, 1.0));
    float wrap = 0.37 + 0.63 * op2Facing;
    float ridge = smoothstep(0.19, 0.84, 0.55 * micro.a + 0.45 * macro.r);
    vec3 bounce = material.diffuseColor * vec3(1.0, 0.59, 0.47) * (isBone ? 0.35 : 1.0);
    float wet = pow(op2Facing, 12.0) * (0.32 + 0.68 * ridge);
    reflectedLight.indirectDiffuse += bounce * (1.8 * reveal * wrap * (0.55 + 0.57 * ridge));
    reflectedLight.indirectSpecular += vec3(0.13, 0.052, 0.047) * wet * reveal * (1.0 - sDry);
  }
  #endif
  #ifdef OP2_WICKING
  if (sWindow > 0.0 && vPart != ${Part.tear}) {
    // Keep the return diffuse so the lamp never produces a flat white
    // stripe at the bottom. Retain the hard layer under the wet finish.
    vec3 lining = material.diffuseColor * vec3(1.0, 0.75, 0.65);
    reflectedLight.indirectDiffuse += lining * (op2Hole * uFill * sWindow *
      (0.36 + op2Facing * 0.75) * (1.0 - 0.75 * sRecess));
  }
  #endif
  reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1.0, 0.8, 0.78) * (uFill * sLight * (0.2 + op2Facing * 0.8) * op2Hole);
  reflectedLight.directSpecular += vec3(1.0, 0.86, 0.8) * (pow(op2Facing, 42.0) * (1.0 - sRough) * 0.3 * sLight * op2Hole);
  // In the open, where the skin has gone: lit a second time by the brightness of what reaches it, whatever colour that
  // is, and not by a fixed amount, or a stripped limb in a dark corner is the brightest thing on the screen (the skin's
  // own rule for bared flesh: material.ts, FRAG_AO).
  if (sAir > 0.0) {
    vec3 op2Lit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(material.diffuseColor, vec3(0.004));
    float op2Lum = min(dot(op2Lit, vec3(0.2126, 0.7152, 0.0722)), OP2_BARE_MOST);
    reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1.0, 0.8, 0.78) * (op2Lum * sAir * op2Raw * OP2_BARE_GAIN * ${Gore13.solid ? '(sSolid ? sGive : 1.0) * ' : ''}(0.45 + op2Facing * 0.55));
  }
  ${Gore13.solid ? `if (sSolid) {
    // A trace of light gets into flesh and out again: the back of a cavity is the darkest red there is.
    reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1.0, 0.84, 0.80) * ((0.012 + 0.020 * op2Facing) * op2Raw * (0.45 + 0.55 * sLight));
    vec3 blood = isBone || sGive > 0.5 ? vec3(1.0, 0.93, 0.90) : vec3(1.10, 0.80, 0.66);
    reflectedLight.directDiffuse *= blood; reflectedLight.indirectDiffuse *= blood; reflectedLight.indirectSpecular *= vec3(1.0, 0.70, 0.64);
    float glint = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
    reflectedLight.directSpecular *= vec3(1.0, 0.74, 0.70) / (1.0 + glint * 0.8);
  }` : ''}
  // Burnt things are dark whatever is shone on them: what a charred pixel gives back levels off, as on the skin.
  if (sChar > 0.0) {
    vec3 op2All = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float op2Bright = dot(op2All, vec3(0.2126, 0.7152, 0.0722));
    float op2Keep = mix(1.0, sMost * (1.0 - exp(-op2Bright / sMost)) / max(op2Bright, 1e-5), sChar);
    reflectedLight.directDiffuse *= op2Keep;
    reflectedLight.indirectDiffuse *= op2Keep;
    reflectedLight.directSpecular *= op2Keep;
    reflectedLight.indirectSpecular *= op2Keep;
  }
}
`;

export function createInteriorMaterial(ctx: Ctx, detail: THREE.Texture, extraBase: number): THREE.MeshStandardMaterial {
  // Both sides: a sleeve of muscle is hollow, and through a hole in it the far side of it is what is seen.
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  if (Gore4.anatomy && DevFlags.layeredWounds && DevFlags.tornSurfaces) material.defines = { ...material.defines, OP2_STRATA: 1 };
  if (Gore4.tissue && Gore5.fracture && material.defines?.OP2_STRATA) material.defines.OP2_SECTIONS = 1;
  if (heatEnabled() && material.defines?.OP2_STRATA) material.defines.OP2_TEAR_HEAT = 1;
  if (Gore6.identity && Gore4.identity && material.defines?.OP2_STRATA && ctx.render.qualityLevel !== 0) {
    material.defines.OP2_RESPONSE = 1;
    if (heatEnabled()) material.defines.OP2_RESPONSE_HEAT = 1;
  }
  if (DevFlags.layeredWounds && DevFlags.tornSurfaces) material.defines = { ...material.defines, OP2_TORN_SURFACES: 1 };
  if (Gore7.aperture && material.defines?.OP2_STRATA && DevFlags.recessLight) material.defines.OP2_APERTURE = 1;
  if (DevFlags.layeredWounds && DevFlags.recessLight) material.defines = { ...material.defines, OP2_RECESS_LIGHT: 1 };
  if (DevFlags.layeredWounds && DevFlags.recessLight && DevFlags.punctureLining) material.defines = { ...material.defines, OP2_PUNCTURE_LINING: 1 };
  material.onBeforeCompile = shader => {
    shader.uniforms.tDetail = { value: detail };
    shader.uniforms.uExtraBase = { value: extraBase };
    shader.uniforms.uFill = { value: 0.6 };
    if (material.defines?.OP2_APERTURE) {
      shader.uniforms.uCavityBounce = { get value() { return ctx.render.ambientOcclusion ? 3 : 0; } };
    }
    if (material.defines?.OP2_TEAR_HEAT) shader.uniforms.uHeatTime = { get value() { return ctx.time.elapsed; } };
    if (material.defines?.OP2_RESPONSE) shader.uniforms.uImprintTime = { get value() { return ctx.time.elapsed; } };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\n${VERT_SKIN_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uFill;\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', FRAG_SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE)
      .replace('#include <aomap_fragment>', FRAG_AO)
      .replace('#include <dithering_fragment>', Gore13.solid ? FLESH_MARK : '#include <dithering_fragment>');
  };
  material.customProgramCacheKey = () => Gore13.solid ? 'op2interior13' : 'op2interior2';
  const patched = ctx.render.materials?.patch?.(material);
  return patched ?? material;
}

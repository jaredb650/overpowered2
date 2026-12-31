import * as THREE from 'three';
import type { MaterialLibrary } from '../../core/contracts';
import { InstanceRing } from '../gpu/ring';
import { liquid } from './globs';
import type { FxUniforms } from './shared';

/**
 * Blood that pours (gore 14): a sheet over the lip of a big hole that draws in to a rope as it falls, or a rope from the start.
 * One record is the piece of a stream that left the wound between two frames. Both its ends fall by themselves from then on, in
 * closed form, and the next piece starts where this one ends, so a stream is one unbroken skin that swings and trails when the
 * wound moves, and nothing is rebuilt from frame to frame.
 *
 *   aP, aQ  where its older and newer end left, and when     aV, aU  how fast, and how wide the stream was there
 *   aW, aX  which way it was wide, and how thick it was      aF      floor, tone, seed, life
 */
const ATTRS = ['aP', 'aV', 'aQ', 'aU', 'aW', 'aX', 'aF'] as const;
const RINGS = 4;
const SIDES = 12;
export const FALL_GRAVITY = 11;
/** Nothing falls longer than this. */
const LONGEST = 1.6;

const VERT_PARS = /* glsl */ `
attribute vec4 aP; attribute vec4 aV; attribute vec4 aQ; attribute vec4 aU; attribute vec4 aW; attribute vec4 aX; attribute vec4 aF;
uniform float uTime;
varying vec4 vGlob;
varying vec3 vGlobAt;
const float G = ${FALL_GRAVITY.toFixed(1)};
vec3 fallAt(float u) {
  float a = uTime - mix(aP.w, aQ.w, u), born = mix(aP.w, aQ.w, u);
  vec3 p = mix(aP.xyz, aQ.xyz, u) + mix(aV.xyz, aU.xyz, u) * a - vec3(0.0, 0.5 * G * a * a, 0.0);
  // It never hangs quite straight.
  return p + mix(aW.xyz, aX.xyz, u) * (sin(born * 7.3 + aF.z * 31.0) + 0.6 * sin(born * 19.0 + aF.z * 11.0)) * 0.06 * a;
}
`;

// `position` is (place along the piece 0..1, angle round it, 0).
const VERT = /* glsl */ `
float fU = position.x, fAng = position.y;
float fBorn = mix(aP.w, aQ.w, fU), fAge = uTime - fBorn;
bool gDead = uTime < aP.w || uTime >= aP.w + aF.w;
vec3 fV = mix(aV.xyz, aU.xyz, fU);
float fWide = mix(aV.w, aU.w, fU), fThick = mix(aW.w, aX.w, fU);
float fH = max(mix(aP.y, aQ.y, fU) - aF.x, 0.0);
float fLand = (fV.y + sqrt(fV.y * fV.y + 2.0 * G * fH)) / G;
float fDown = fAge - fLand;
vec3 gP = fallAt(fU);
vec3 fAlong = fallAt(fU - 0.05) - fallAt(fU + 0.05);
float fAlongLen = length(fAlong);
fAlong = fAlongLen > 1e-5 ? fAlong / fAlongLen : vec3(0.0, -1.0, 0.0);
// Falling faster it has to be thinner, and its own skin draws a sheet in to a rope.
float fDraw = smoothstep(0.02, 0.30, fAge), fThin = sqrt(1.0 / max(length(fV - vec3(0.0, G * fAge, 0.0)) / max(length(fV), 0.75), 1.0));
float fRopeish = clamp(fThick / max(fWide, 1e-4), 0.0, 1.0);
float fW = fWide * mix(1.0, mix(0.40, 1.0, fRopeish), fDraw) * mix(1.0, fThin, 0.65), fT = fThick * mix(1.0, mix(1.5, 1.0, fRopeish), fDraw) * mix(1.0, fThin, 0.65);
// Lumps in it fall with it. The longer it has fallen and the thinner it is the deeper they cut, until it is drops.
float fL1 = sin(fBorn * 88.0 + aF.z * 20.0 + 1.9 * sin(fBorn * 31.0 + aF.z * 7.0)), fL2 = sin(fBorn * 211.0 + aF.z * 47.0 + 1.3 * sin(fBorn * 67.0));
float fHold = mix(0.20, 0.62, smoothstep(0.006, 0.032, fWide));
float fCut = smoothstep(fHold, fHold + 0.34, fAge) * 1.35;
float fLump = (1.0 + (0.12 + 0.26 * fDraw) * fL1 + 0.15 * fL2) * smoothstep(0.0, 0.35, 1.0 + 0.62 * fL1 + 0.38 * fL2 - fCut);
// Spreads as it meets the floor, and is gone into the pool.
fLump *= (1.0 + 0.9 * smoothstep(-0.028, 0.0, fDown)) * (1.0 - smoothstep(0.0, 0.03, fDown));
if (fDown > 0.0) gP.y = aF.x;
vec3 fAcross = mix(aW.xyz, aX.xyz, fU);
fAcross = fAcross - fAlong * dot(fAcross, fAlong);
fAcross = length(fAcross) > 1e-3 ? normalize(fAcross) : normalize(cross(fAlong, vec3(0.31, 0.2, 0.93)));
vec3 fOut = cross(fAlong, fAcross);
float fC = cos(fAng), fS = sin(fAng);
// A sheet is not flat: it is a few ropes side by side with a skin between them.
float fSheet = 1.0 - fRopeish;
float fRib = 1.0 + 0.42 * fSheet * sin(fC * 7.0 + sin(fBorn * 11.0 + aF.z * 9.0) * 2.0 + aF.z * 6.0) + 0.09 * sin(fAng * 3.0 + fBorn * 43.0);
// The edges of a sheet run in and out by themselves, each its own way.
float fEdge = 1.0 + (0.10 + 0.30 * fDraw) * fSheet * (fC > 0.0 ? sin(fBorn * 47.0 + aF.z * 5.0 + 1.4 * sin(fBorn * 19.0)) : sin(fBorn * 39.0 + aF.z * 23.0 + 1.4 * sin(fBorn * 23.0)));
vec2 fR = vec2(fW * fEdge, fT * fRib) * fLump;
vec3 gOff = fAcross * (fC * fR.x) + fOut * (fS * fR.y);
if (fDown > -0.02) gOff.y = max(gOff.y, aF.x - gP.y + 0.002);
float fValley = cos(fC * 7.0 + sin(fBorn * 11.0 + aF.z * 9.0) * 2.0 + aF.z * 6.0) * fSheet;
vec3 objectNormal = normalize(normalize(fAcross * (fC / max(fR.x, 1e-4)) + fOut * (fS / max(fR.y, 1e-4)) + vec3(1e-5)) - fAcross * fValley * 0.55 + fAlong * (0.26 * cos(fBorn * 88.0 + aF.z * 20.0 + 1.9 * sin(fBorn * 31.0 + aF.z * 7.0)) + 0.09 * cos(fBorn * 211.0 + aF.z * 47.0 + 1.3 * sin(fBorn * 67.0))));
vGlob = vec4(aF.y, 2.0, fAge, aF.z);
// Ripples ride down on it.
vGlobAt = vec3(fC * mix(1.6, 2.6, fSheet), fBorn * 62.0, fS * 1.6);
#ifdef USE_TANGENT
vec3 objectTangent = vec3(tangent.xyz);
#endif
`;

function sleeve(): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  for (let i = 0; i < RINGS; i++) for (let k = 0; k < SIDES; k++) position.push(i / (RINGS - 1), k / SIDES * Math.PI * 2, 0);
  for (let r = 0; r < RINGS - 1; r++) for (let k = 0; k < SIDES; k++) {
    const a = r * SIDES + k, b = r * SIDES + (k + 1) % SIDES;
    // The newer end is the upper one: the other way round from a glob's tube.
    index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(position.length).fill(1), 3));
  g.setIndex(index);
  return g;
}

/** The end of a stream still in the wound. The caller keeps it and moves it with `fx.bloodFall`. */
export class FallTip {
  readonly at = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  readonly across = new THREE.Vector3(1, 0, 0);
  width = 0;
  thick = 0;
  /** Blood clock it was last moved at. Under 0: nothing has left it yet. */
  born = -1;
  seed = 0;
  /** Where and in how long what leaves it now comes down. `lands` false over a drop. */
  readonly land = new THREE.Vector3();
  time = 0;
  lands = false;
  splashAt = 0;
}

export class FallLayer {
  readonly ring: InstanceRing;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, materials: MaterialLibrary, cap = 1280) {
    this.ring = new InstanceRing(sleeve(), cap, ATTRS, true);
    this.ring.lifeAt = 27;
    const material = liquid('fx.falls', uniforms, VERT_PARS, VERT);
    const mesh = new THREE.Mesh(this.ring.geometry, materials.patch(material) ?? material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.receiveShadow = true;
    mesh.name = 'fx.falls';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  /** The piece between where `a` was and where it is now (`at`, `v`, ...), then moves `a` there. */
  add(a: FallTip, at: THREE.Vector3, v: THREE.Vector3, across: THREE.Vector3, width: number, thick: number, floor: number, tone: number, now: number): void {
    // A stream that stopped, or a long frame, starts afresh.
    if (a.born >= 0 && now > a.born && now - a.born < 0.12 && (a.width > 0 || width > 0)) {
      const h = Math.max(a.at.y - floor, 0), t = Math.min((a.v.y + Math.sqrt(a.v.y * a.v.y + 2 * FALL_GRAVITY * h)) / FALL_GRAVITY, LONGEST);
      const life = now - a.born + t + 0.08;
      const o = this.ring.alloc(a.born + life), d = this.ring.data;
      d[o] = a.at.x; d[o + 1] = a.at.y; d[o + 2] = a.at.z; d[o + 3] = a.born;
      d[o + 4] = a.v.x; d[o + 5] = a.v.y; d[o + 6] = a.v.z; d[o + 7] = a.width;
      d[o + 8] = at.x; d[o + 9] = at.y; d[o + 10] = at.z; d[o + 11] = now;
      d[o + 12] = v.x; d[o + 13] = v.y; d[o + 14] = v.z; d[o + 15] = width;
      d[o + 16] = a.across.x; d[o + 17] = a.across.y; d[o + 18] = a.across.z; d[o + 19] = a.thick;
      d[o + 20] = across.x; d[o + 21] = across.y; d[o + 22] = across.z; d[o + 23] = thick;
      d[o + 24] = floor; d[o + 25] = tone; d[o + 26] = a.seed; d[o + 27] = life;
    }
    a.at.copy(at); a.v.copy(v); a.across.copy(across);
    a.width = width; a.thick = thick; a.born = now;
  }
}

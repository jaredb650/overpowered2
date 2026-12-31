import * as THREE from 'three';
import type { MaterialLibrary } from '../../core/contracts';
import { InstanceRing } from '../gpu/ring';
import { BLOOD } from '../palette';
import type { FxUniforms } from './shared';

/**
 * Blood with a body (gore 14). One record is a gout: a rope of liquid that leaves the wound whole, stretches because its front
 * is faster than its back, necks between its lobes and breaks into separate globs that fall and slap flat. It is real geometry,
 * opaque, lit and in the depth buffer, so it turns, covers what is behind it and is covered by what is in front.
 *
 * Every lobe flies its own arc under gravity alone (big drops do not feel the air), which has a closed form, so the vertex
 * shader and `lobe` below work out the same flight and the same landing. The rings of the tube are dealt out to the lobes, not
 * along its length: a lobe stays round however far the rope is pulled.
 *
 *   aP  origin xyz, birth                   aV  velocity of the front xyz, life
 *   aW  velocity of the back xyz, seconds over which it leaves the wound
 *   aC  tone, radius of the front lobe, lobes, seed
 *   aF  floor height, plane distance, gravity, 1 with a plane      aN  plane normal xyz, how flat and torn it starts
 */
const ATTRS = ['aP', 'aV', 'aW', 'aC', 'aF', 'aN'] as const;
export const LOBES = 5;
const RINGS = 13;
const SIDES = 16;
/** Seconds a landed lobe takes to slap flat, and to sink into the stain that is by then under it. */
const SLAP = 0.07;
const SINK = 0.24;
/** Nothing flies longer than this: over a drop it is gone. */
export const GLOB_FLIGHT = 2.2;

const f = (n: number) => n.toFixed(4);

/** The same arithmetic as `lobe` in TypeScript. Only slow sines, so 32 and 64 bits agree to a millimetre or two. */
const LOBE = /* glsl */ `
float gRadius(float j) { return aC.y * (j < 0.5 ? 1.0 : 0.60 + 0.36 * sin(j * 2.3 + aC.w * 19.0)); }
vec3 gVel(float j) {
  float u = aC.z > 1.5 ? j / (aC.z - 1.0) : 0.0;
  vec3 v = mix(aV.xyz, aW.xyz, u);
  float s = length(aV.xyz) * 0.10;
  return v + s * vec3(sin(j * 2.1 + aC.w * 6.0) - sin(aC.w * 6.0), sin(j * 1.7 + aC.w * 11.0) - sin(aC.w * 11.0), sin(j * 2.6 + aC.w * 17.0) - sin(aC.w * 17.0));
}
float gLeave(float j) { return aC.z > 1.5 ? aW.w * j / (aC.z - 1.0) : 0.0; }
float gLand(vec3 v, float r) {
  float g = aF.z, h = max(aP.y - aF.x - r * 0.35, 0.0);
  float t = (v.y + sqrt(v.y * v.y + 2.0 * g * h)) / g;
  if (aF.w > 0.5) {
    float toward = -dot(v, aN.xyz);
    float d = dot(aP.xyz, aN.xyz) - aF.y - r * 0.35;
    if (toward > 0.01 && d > 0.0) t = min(t, d / toward);
  }
  return t;
}
void gLobe(float j, float age, out vec3 p, out vec3 vel, out float landed) {
  vec3 v = gVel(j);
  float t = max(age - gLeave(j), 0.0), T = gLand(v, gRadius(j));
  landed = t - T;
  t = min(t, T);
  p = aP.xyz + v * t - vec3(0.0, 0.5 * aF.z * t * t, 0.0);
  vel = v - vec3(0.0, aF.z * t, 0.0);
}
`;

const VERT_PARS = /* glsl */ `
attribute vec4 aP; attribute vec4 aV; attribute vec4 aW; attribute vec4 aC; attribute vec4 aF; attribute vec4 aN;
uniform float uTime;
varying vec4 vGlob;
varying vec3 vGlobAt;
${LOBE}
`;

// `position` is (lobe, place along it -1 front .. 1 back, angle round it).
const VERT = /* glsl */ `
float gAge = uTime - aP.w, gN = aC.z;
bool gDead = gAge < 0.0 || gAge >= aV.w;
float gJ = min(position.x, gN - 1.0), gS = position.x > gN - 0.5 ? 1.0 : position.y;
vec3 gP, gA, gB, gV, gVa, gVb;
float gDown, gDownA, gDownB;
gLobe(gJ, gAge, gP, gV, gDown);
bool gHasA = gJ > 0.5, gHasB = gJ < gN - 1.5;
gLobe(gHasA ? gJ - 1.0 : gJ, gAge, gA, gVa, gDownA);
gLobe(gHasB ? gJ + 1.0 : gJ, gAge, gB, gVb, gDownB);
float gR = gRadius(gJ), gSpeed = length(gV);
// Swells out of the wound rather than appearing beside it.
float gOut = smoothstep(-0.005, 0.045, gAge - gLeave(gJ));
gR *= gOut;
vec3 gAxis = gB - gA;
float gAxisLen = length(gAxis);
vec3 gFall = gSpeed > 0.05 ? -gV / gSpeed : vec3(0.0, 1.0, 0.0);
gAxis = gAxisLen > gR * 0.5 ? gAxis / gAxisLen : gFall;
// A lobe on its own again turns along its own fall.
bool gBack = gS > 0.0;
bool gJoin = gBack ? gHasB : gHasA;
float gGap = gBack ? distance(gB, gP) : distance(gA, gP);
float gOther = gRadius(gBack ? gJ + 1.0 : gJ - 1.0) * gOut;
// The neck to the next lobe: thick while they touch, a string as they part, then gone. Some hold on longer.
float gHold = 3.0 + 4.8 * fract(aC.w * 13.7 + (gBack ? gJ : gJ - 1.0) * 0.37);
float gNeck = 0.0, gTie = 0.0;
if (gJoin && gDown < 0.0 && (gBack ? gDownB : gDownA) < 0.0) {
  float x = gGap / max(gR + gOther, 1e-4);
  gTie = 1.0 - smoothstep(gHold * 0.6, gHold, x);
  gNeck = min(gR, gOther) * mix(0.84, 0.10, smoothstep(0.5, 2.9, x)) * gTie;
}
float gWob = 0.26 * sin(gAge * (13.0 + 0.36 / max(aC.y, 0.01)) + gJ * 2.0 + aC.w * 30.0) * exp(-gAge * 1.1);
// Fast liquid is drawn out along its flight.
float gLong = (1.0 + gWob) * (1.12 + min(gSpeed * 0.07, 0.75) * (0.5 + 0.8 * fract(aC.w * 7.3 + gJ * 0.41)));
float gBody = gR / sqrt(gLong), gHalf = gR * gLong;
// Its rings cover it and half the way to the next one, so the two meet in one skin.
float gReach = gJoin ? min(gGap * 0.5, gHalf * mix(1.0, 2.1, gTie)) : gHalf;
// Most of the rings go on the round of it, the last ones on the string.
float gA_ = abs(gS), gX = gReach * sin(gS * 1.5708);
if (gJoin) gX = sign(gS) * (gReach > gHalf ? (gA_ < 0.7 ? gHalf * sin(gA_ * 2.244) : mix(gHalf, gReach, (gA_ - 0.7) / 0.3)) : gReach * gA_);
float gUnit = clamp(gX / max(gHalf, 1e-5), -1.0, 1.0);
float gRound = sqrt(max(1.0 - gUnit * gUnit, 0.0));
// A free end comes to a drop's point behind and a blunt head in front.
if (gBack && !gJoin) gRound *= 1.0 - 0.45 * gUnit;
float gT = gBody * gRound;
if (gJoin) {
  // The next lobe's skin where it is the outer one, and a fillet where a neck runs into a lobe.
  float far_ = gGap - abs(gX), other = gOther * gOther - far_ * far_ / 1.4;
  gT = sqrt(max(gT * gT, max(other, 0.0) * 0.92));
  float fillet = gNeck + (gBody * 0.62 - gNeck) * exp(-max(abs(gX) / gHalf - 0.62, 0.0) * 3.4) * gTie;
  gT = max(gT, fillet);
}
vec3 gE1 = cross(gAxis, abs(gAxis.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0));
gE1 = normalize(gE1);
vec3 gE2 = cross(gAxis, gE1);
// Torn and flat as it leaves, pulled round by its own skin after.
float gTorn = aN.w * (0.22 + 0.78 * exp(-gAge * 3.6));
float gAng = position.z, gTwist = aC.w * 6.283 + (gJ + gS * 0.5) * 1.3;
vec2 gC = vec2(cos(gAng), sin(gAng));
vec2 gQ = mat2(cos(gTwist), sin(gTwist), -sin(gTwist), cos(gTwist)) * gC;
gQ *= vec2(1.0 + 1.1 * gTorn, 1.0 / (1.0 + 1.3 * gTorn));
float gLump = 1.0 + (0.10 + 0.22 * gTorn) * sin(gAng * 2.0 + gAge * 9.0 + gJ * 3.1 + aC.w * 40.0) * gRound + 0.10 * sin(gAng * 3.0 - gAge * 11.0 + gS * 4.0 + aC.w * 9.0) * gRound + 0.10 * sin(gS * 5.0 + gJ * 4.7 + gAge * 8.0 + aC.w * 21.0);
vec3 gSide = gE1 * gQ.x + gE2 * gQ.y;
vec3 gOff = gSide * (gT * gLump) + gAxis * gX;
vec3 objectNormal = normalize(gE1 * gC.x * cos(gTwist) + gE1 * gC.y * -sin(gTwist) + gE2 * (gC.x * sin(gTwist) + gC.y * cos(gTwist)) + gSide * 0.6 + gAxis * (gUnit * 1.5 / max(gRound, 0.22)) * mix(1.0, 0.25, gTie * step(0.62, abs(gUnit))));
if (gDown > 0.0) {
  // Slaps flat on what it hit, wider than it was, and sinks into its own stain.
  bool gWall = aF.w > 0.5 && gP.y > aF.x + gR * 1.2;
  vec3 gUp = gWall ? aN.xyz : vec3(0.0, 1.0, 0.0);
  float k = clamp(gDown / ${f(SLAP)}, 0.0, 1.0), sink = 1.0 - smoothstep(${f(SLAP * 0.8)}, ${f(SINK)}, gDown);
  float up = dot(gOff, gUp);
  vec3 flat_ = gOff - gUp * up;
  gOff = flat_ * mix(1.0, 2.1, sqrt(k)) * mix(0.75, 1.0, sink) + gUp * (up * mix(1.0, 0.16, k) * sink - gR * 0.35 * k);
  objectNormal = normalize(mix(objectNormal, gUp, 0.75 * k));
  if (sink <= 0.0) gDead = true;
}
vGlob = vec4(aC.x, gRound, gAge, aC.w + gJ * 0.13);
vGlobAt = gOff / max(aC.y, 0.005);
#ifdef USE_TANGENT
vec3 objectTangent = vec3(tangent.xyz);
#endif
`;

const FRAG_PARS = /* glsl */ `
varying vec4 vGlob;
varying vec3 vGlobAt;
uniform vec3 uVenous;
uniform vec3 uArterial;
uniform float uLift;
vec3 gShine = vec3(0.0);
`;

/** Thick in the middle, so near black red; the edge is thin and lets the light through. */
const FRAG_LIGHT = /* glsl */ `
#include <lights_fragment_end>
{
  float gLit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
  gLit = clamp(gLit, 0.30, 0.80);
  vec3 eye = normalize(vViewPosition);
  float facing = clamp(dot(normal, eye), 0.0, 1.0);
  float thin = pow(1.0 - facing, 1.7);
  vec3 tint = mix(uVenous, uArterial, clamp(vGlob.x, 0.0, 1.0));
  tint *= mix(vec3(0.27, 0.13, 0.15), vec3(0.98, 0.72, 0.68), thin);
  // Light from above comes down through it and gathers low on the far side.
  tint *= 0.86 + 0.34 * clamp(-dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0, 1.0);
  vec3 half1 = normalize(normalize((viewMatrix * vec4(0.35, 0.86, 0.30, 0.0)).xyz) + eye);
  vec3 half2 = normalize(normalize((viewMatrix * vec4(-0.62, 0.55, -0.40, 0.0)).xyz) + eye);
  float s1 = pow(max(dot(normal, half1), 0.0), 90.0), s2 = pow(max(dot(normal, half2), 0.0), 46.0);
  float scene = clamp(dot(reflectedLight.directSpecular, vec3(0.2126, 0.7152, 0.0722)), 0.0, 0.7);
  float rim = pow(1.0 - facing, 4.0);
  if (vGlob.y > 1.5) {
    // Something hanging straight down shines in lines along it, off to a side of its middle.
    vec2 flat_ = normalize(normal.xz + vec2(1e-4)), to = normalize(eye.xz + vec2(1e-4));
    vec2 one = normalize(to + vec2(0.62, 0.45)), two = normalize(to + vec2(-0.95, 0.3));
    s1 = max(s1, pow(max(dot(flat_, one), 0.0), 95.0) * (0.12 + 0.46 * smoothstep(-0.15, 0.3, normal.y)));
    s2 = max(s2, 0.5 * pow(max(dot(flat_, two), 0.0), 60.0));
  }
  gShine = min(vec3(1.0, 0.80, 0.80) * ((s1 * 0.70 + s2 * 0.20) * gLit + scene * 0.5 + rim * 0.07 * gLit), vec3(0.62, 0.47, 0.48));
  reflectedLight.directSpecular = vec3(0.0);
  reflectedLight.indirectSpecular = vec3(0.0);
  reflectedLight.directDiffuse = vec3(0.0);
  reflectedLight.indirectDiffuse = tint * gLit * uLift;
}
`;

/** Ripples on the skin of it, finer than its rings. */
const FRAG_NORMAL = /* glsl */ `
{
  vec3 q = vGlobAt * 3.4 + vec3(vGlob.w * 31.0, vGlob.z * 7.0, vGlob.w * 11.0);
  vec3 ripple = vec3(sin(q.y * 1.7 + sin(q.z * 2.1)), sin(q.z * 1.9 + sin(q.x * 1.6)), sin(q.x * 1.8 + sin(q.y * 2.3)));
  vec3 fine = vec3(sin(q.z * 4.3 + ripple.x * 2.0), sin(q.x * 4.7 + ripple.y * 2.0), sin(q.y * 4.1 + ripple.z * 2.0));
  normal = normalize(normal + ripple * 0.23 + fine * 0.085);
}
`;

// Alpha over 1 marks raw blood for the screen shade, which goes through deep red there and not black (Combine.ts).
const FRAG_END = /* glsl */ `
gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(0.34, 0.055, 0.055)) + gShine;
#include <tonemapping_fragment>
`;

/** Thick wet blood on a shape the vertex code makes. `vert` sets `gP`, `gOff`, `gDead`, `objectNormal`, `vGlob` and `vGlobAt`. */
export function liquid(name: string, uniforms: FxUniforms, pars: string, vert: string): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ name, roughness: 0.18, metalness: 0 });
  const own = {
    uLift: { value: 3.0 },
    uVenous: { value: new THREE.Vector3(BLOOD.venous.r, BLOOD.venous.g, BLOOD.venous.b) },
    uArterial: { value: new THREE.Vector3(BLOOD.arterial.r, BLOOD.arterial.g, BLOOD.arterial.b) },
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${pars}`)
      .replace('#include <beginnormal_vertex>', vert)
      .replace('#include <begin_vertex>', 'vec3 transformed = gP + gOff;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nif (gDead) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${FRAG_PARS}`)
      .replace('#include <map_fragment>', 'diffuseColor = vec4(1.0);')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <lights_fragment_end>', FRAG_LIGHT)
      .replace('#include <tonemapping_fragment>', FRAG_END)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 2.0;');
  };
  // Two shapes share this function, so its text cannot tell their programs apart.
  material.customProgramCacheKey = () => name;
  return material;
}

function tube(): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  const total = LOBES * RINGS;
  for (let j = 0; j < LOBES; j++) for (let i = 0; i < RINGS; i++) for (let k = 0; k < SIDES; k++)
    position.push(j, i / (RINGS - 1) * 2 - 1, k / SIDES * Math.PI * 2);
  for (let r = 0; r < total - 1; r++) for (let k = 0; k < SIDES; k++) {
    const a = r * SIDES + k, b = r * SIDES + (k + 1) % SIDES;
    index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  // Only so that the material shades it smooth: the shader works out its own.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(position.length).fill(1), 3));
  g.setIndex(index);
  return g;
}

export interface GlobPlane { x: number; y: number; z: number; nx: number; ny: number; nz: number }

/** Where and when one lobe comes down. */
export interface GlobLanding { time: number; radius: number; wall: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number }

/** One gout, filled in by the recipe and read by `add` and `lobe`. */
export class Gout {
  readonly at = new THREE.Vector3();
  readonly front = new THREE.Vector3();
  readonly back = new THREE.Vector3();
  leave = 0;
  tone = 0;
  radius = 0.03;
  lobes = 4;
  seed = 0;
  floor = 0;
  gravity = 13;
  torn = 1;
  plane: GlobPlane | null = null;
}

/** The flight of lobe `j`, as the shader has it. */
export function lobe(g: Gout, j: number, out: GlobLanding): GlobLanding {
  const u = g.lobes > 1 ? j / (g.lobes - 1) : 0, s = g.front.length() * 0.10, q = g.seed;
  const r = g.radius * (j ? 0.60 + 0.36 * Math.sin(j * 2.3 + q * 19) : 1);
  const vx = g.front.x + (g.back.x - g.front.x) * u + s * (Math.sin(j * 2.1 + q * 6) - Math.sin(q * 6));
  const vy = g.front.y + (g.back.y - g.front.y) * u + s * (Math.sin(j * 1.7 + q * 11) - Math.sin(q * 11));
  const vz = g.front.z + (g.back.z - g.front.z) * u + s * (Math.sin(j * 2.6 + q * 17) - Math.sin(q * 17));
  const h = Math.max(g.at.y - g.floor - r * 0.35, 0);
  let t = (vy + Math.sqrt(vy * vy + 2 * g.gravity * h)) / g.gravity;
  out.wall = false;
  const w = g.plane;
  if (w) {
    const toward = -(vx * w.nx + vy * w.ny + vz * w.nz);
    const d = (g.at.x - w.x) * w.nx + (g.at.y - w.y) * w.ny + (g.at.z - w.z) * w.nz - r * 0.35;
    if (toward > 0.01 && d > 0 && d / toward < t) { t = d / toward; out.wall = true; }
  }
  out.time = t + g.leave * u;
  out.radius = r;
  out.x = g.at.x + vx * t;
  out.y = g.at.y + vy * t - 0.5 * g.gravity * t * t;
  out.z = g.at.z + vz * t;
  out.vx = vx;
  out.vy = vy - g.gravity * t;
  out.vz = vz;
  return out;
}

const landing: GlobLanding = { time: 0, radius: 0, wall: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

export class GlobLayer {
  readonly ring: InstanceRing;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, materials: MaterialLibrary, cap = 224) {
    this.ring = new InstanceRing(tube(), cap, ATTRS, true);
    const material = liquid('fx.globs', uniforms, VERT_PARS, VERT);
    const mesh = new THREE.Mesh(this.ring.geometry, materials.patch(material) ?? material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.receiveShadow = true;
    mesh.name = 'fx.globs';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  /** One gout, `delay` seconds from `now`. Returns when its last lobe is gone. */
  add(g: Gout, now: number, delay = 0): number {
    let life = 0;
    for (let j = 0; j < g.lobes; j++) life = Math.max(life, lobe(g, j, landing).time);
    life = Math.min(life, GLOB_FLIGHT) + SINK;
    const { ring } = this, d = ring.data, birth = now + delay;
    const o = ring.alloc(birth + life), w = g.plane;
    d[o] = g.at.x; d[o + 1] = g.at.y; d[o + 2] = g.at.z; d[o + 3] = birth;
    d[o + 4] = g.front.x; d[o + 5] = g.front.y; d[o + 6] = g.front.z; d[o + 7] = life;
    d[o + 8] = g.back.x; d[o + 9] = g.back.y; d[o + 10] = g.back.z; d[o + 11] = g.leave;
    d[o + 12] = g.tone; d[o + 13] = g.radius; d[o + 14] = g.lobes; d[o + 15] = g.seed;
    d[o + 16] = g.floor; d[o + 17] = w ? w.x * w.nx + w.y * w.ny + w.z * w.nz : 0; d[o + 18] = g.gravity; d[o + 19] = w ? 1 : 0;
    d[o + 20] = w?.nx ?? 0; d[o + 21] = w?.ny ?? 0; d[o + 22] = w?.nz ?? 0; d[o + 23] = g.torn;
    return life;
  }
}

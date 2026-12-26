import * as THREE from 'three';
import type { ShaderHook } from './patch';

export interface WorldSurfaceParams {
  albedo: THREE.Texture;
  surface: THREE.Texture;
  /** Meters covered by one tile of the texture set. */
  tile: number;
  normalScale: number;
  /** 0 dry, 1 very wet. Only surfaces facing up pool water. */
  wetness: number;
  /** Strength of low-frequency variation, which hides the tiling at a distance. */
  macro: number;
  /** Lava: `surface.a` is heat rather than metalness. */
  lava?: boolean;
  sand?: boolean;
  masked?: boolean;
  deck?: boolean;
  dry?: boolean;
}

const PARS = /* glsl */ `
uniform sampler2D opT0;
uniform sampler2D opT1;
uniform sampler2D opNoise;
uniform vec4 opSurf;
#ifdef OPAQUE
uniform float opViewPass;
#endif
uniform float opTime;
#ifdef OP_RAIN
uniform float opRain;
#endif
`;

/**
 * Projects textures from world position instead of mesh UVs: geometry needs no UVs at all, scaled boxes
 * tile at true size, and neighbouring meshes line up. Faces of a box hit one axis, so the
 * branches skip the other two projections and it costs one lookup per texture.
 */
const SURFACE = /* glsl */ `
mat3 opCamRot = mat3(opCamToWorld);
vec3 opPos = (opCamToWorld * vec4(-vViewPosition, 1.0)).xyz;
vec3 opGeoN = normalize(opCamRot * vNormal);
#ifdef DOUBLE_SIDED
  opGeoN *= gl_FrontFacing ? 1.0 : -1.0;
#endif
// World-space projection would swim on a viewmodel, which is rigid in eye space instead.
vec3 opTexP = opViewPass > 0.5 ? -vViewPosition : opPos;
vec3 opTexN = opViewPass > 0.5 ? normalize(vNormal) : opGeoN;
vec3 opW = abs(opTexN);
opW *= opW;
vec3 opW4 = opW * opW;
opW = opW4 * opW4 * opW4;
opW /= opW.x + opW.y + opW.z;
opW = max(opW - 0.02, 0.0);
opW /= opW.x + opW.y + opW.z;
float opTile = opSurf.x;
vec3 opP = opTexP * opTile;
#ifdef OP_SAND
// Bend the ripple field gradually so tiling does not draw parallel tracks across the entire basin.
opP.xz += (texture(opNoise, opTexP.xz * 0.0019).rg - 0.5) * 1.35;
#endif
vec3 opRawDx = dFdx(opTexP);
vec3 opRawDy = dFdy(opTexP);
vec3 opDx = opRawDx * opTile;
vec3 opDy = opRawDy * opTile;
vec4 opA = vec4(0.0);
vec4 opS = vec4(0.0);
vec3 opNrm = vec3(0.0);
if (opW.x > 0.0) {
  vec4 a = textureGrad(opT0, opP.zy, opDx.zy, opDy.zy);
  vec4 s = textureGrad(opT1, opP.zy, opDx.zy, opDy.zy);
  vec2 t = (s.xy * 2.0 - 1.0) * opSurf.y;
  float tz = sqrt(max(1.0 - dot(t, t), 0.0));
  opA += a * opW.x;
  opS += s * opW.x;
  opNrm += vec3(tz * opTexN.x, t.y + opTexN.y, t.x + opTexN.z) * opW.x;
}
if (opW.y > 0.0) {
  vec4 a = textureGrad(opT0, opP.xz, opDx.xz, opDy.xz);
  vec4 s = textureGrad(opT1, opP.xz, opDx.xz, opDy.xz);
  vec2 t = (s.xy * 2.0 - 1.0) * opSurf.y;
  float tz = sqrt(max(1.0 - dot(t, t), 0.0));
  opA += a * opW.y;
  opS += s * opW.y;
  opNrm += vec3(t.x + opTexN.x, tz * opTexN.y, t.y + opTexN.z) * opW.y;
}
if (opW.z > 0.0) {
  vec4 a = textureGrad(opT0, opP.xy, opDx.xy, opDy.xy);
  vec4 s = textureGrad(opT1, opP.xy, opDx.xy, opDy.xy);
  vec2 t = (s.xy * 2.0 - 1.0) * opSurf.y;
  float tz = sqrt(max(1.0 - dot(t, t), 0.0));
  opA += a * opW.z;
  opS += s * opW.z;
  opNrm += vec3(t.x + opTexN.x, t.y + opTexN.y, tz * opTexN.z) * opW.z;
}
opNrm = normalize(opNrm);
float opRough = opS.z;
float opMetal = opS.w;
float opHeight = opA.w;
vec3 opAlbedo = opA.rgb;
#ifdef OP_DECK
opAlbedo *= mix(0.12, 1.0, opA.a);
#endif

// Macro variation at scales the tile cannot repeat: broad stains, plus vertical runs on walls.
vec3 opPosDx = opViewPass > 0.5 ? dFdx(opPos) : opRawDx;
vec3 opPosDy = opViewPass > 0.5 ? dFdy(opPos) : opRawDy;
vec4 opMacro = texture(opNoise, opPos.xz * 0.019 + opPos.y * 0.011);
float opWall = 1.0 - abs(opGeoN.y);
float opRun = 0.0;
if (opWall > 0.01) {
  vec2 opRunUv = vec2(dot(opPos.xz, vec2(0.13, 0.11)), opPos.y * 0.008);
  vec2 opRunDx = vec2(dot(opPosDx.xz, vec2(0.13, 0.11)), opPosDx.y * 0.008);
  vec2 opRunDy = vec2(dot(opPosDy.xz, vec2(0.13, 0.11)), opPosDy.y * 0.008);
  opRun = textureGrad(opNoise, opRunUv, opRunDx, opRunDy).g;
}
float opVar = (opMacro.r - 0.5) * opSurf.w;
opAlbedo *= 1.0 + opVar - opWall * smoothstep(0.42, 0.7, opRun) * opSurf.w * 0.8;
opRough = clamp(opRough * (1.0 - opVar * 0.55), 0.04, 1.0);

#ifdef OP_DRY
{
  // The tar seals and worn hollows of the tile, half a metre and wider, read as frost in a low sun. The grain stays.
  float lod = max(5.0, 0.5 * log2(max(max(dot(opDx, opDx), dot(opDy, opDy)) * 1048576.0, 1.0)));
  vec3 broad = textureLod(opT0, opP.xz, lod).rgb, even = textureLod(opT0, opP.xz, 10.0).rgb;
  opAlbedo *= mix(vec3(1.0), even / max(broad, vec3(0.004)), 0.8 * step(0.5, opW.y));
  opRough = max(opRough, 0.88);
}
#endif

#ifdef OP_WET
#ifdef OP_RAIN
{
  // It has rained. Damp ground is dark and dully shining and keeps its own grain; water stands only where it dips, joints first,
  // in patches with ragged edges. Only those are smooth enough to mirror a lamp.
  float up = smoothstep(0.82, 0.97, opGeoN.y);
  if (up > 0.0) {
    float wide = textureGrad(opNoise, opPos.xz * 0.013 + 0.17, opPosDx.xz * 0.013, opPosDy.xz * 0.013).r;
    float mid = textureGrad(opNoise, opPos.xz * 0.047, opPosDx.xz * 0.047, opPosDy.xz * 0.047).g;
    float fine = textureGrad(opNoise, opPos.xz * 0.21 + 0.3, opPosDx.xz * 0.21, opPosDy.xz * 0.21).b;
    float level = wide * 0.5 + mid * 0.7 + fine * 0.34 + (0.5 - opHeight) * 0.26 + (opSurf.z - 1.5) * 0.3 + (opRain - 1.0) * 0.16;
    float puddle = up * smoothstep(0.79, 0.815, level);
    float soaked = smoothstep(0.62, 0.8, level);
    opAlbedo *= mix(1.0, mix(1.0 - 0.2 * opRain, 0.6, soaked) * (1.0 - puddle * 0.3), up);
    opRough = mix(opRough, mix(mix(0.34, 0.18, opRain) + opRough * 0.2, 0.12 + opRough * 0.17, soaked), up);
    opRough = mix(opRough, 0.07, puddle);
    opMetal *= 1.0 - up * soaked;
    if (puddle > 0.0) {
      vec2 ripple = (textureGrad(opNoise, opPos.xz * 0.9 + opTime * 0.013, opPosDx.xz * 0.9, opPosDy.xz * 0.9).gb - 0.5) * 0.05;
      vec3 still = normalize(opGeoN + vec3(ripple.x, 0.0, ripple.y));
      opNrm = normalize(mix(opNrm, still, puddle * 0.86));
    }
  }
}
#else
{
  // Water collects in dips at three scales. The broad term makes whole areas dry or wet, so puddles
  // cluster like they do on a real slab instead of covering it in an even camouflage.
  float up = smoothstep(0.82, 0.97, opGeoN.y);
  if (up > 0.0) {
    float wide = textureGrad(opNoise, opPos.xz * 0.0067 + 0.17, opPosDx.xz * 0.0067, opPosDy.xz * 0.0067).r;
    float mid = textureGrad(opNoise, opPos.xz * 0.029, opPosDx.xz * 0.029, opPosDy.xz * 0.029).r;
    float baseDepth = mid * 0.5 + wide * 0.32 + (0.5 - opHeight) * 0.07 + (opSurf.z - 0.5) * 0.16;
    if (baseDepth > 0.24) {
      float fine = textureGrad(opNoise, opPos.xz * 0.13 + 0.3, opPosDx.xz * 0.13, opPosDy.xz * 0.13).g;
      float depth = baseDepth + fine * 0.18;
      if (depth > 0.42) {
        float puddle = up * smoothstep(0.545, 0.6, depth);
        float damp = up * smoothstep(0.42, 0.56, depth);
        opAlbedo *= mix(1.0, 0.6, damp);
        opRough = mix(opRough, opRough * 0.5, damp);
        opRough = mix(opRough, 0.05, puddle);
        opMetal *= 1.0 - puddle;
        if (puddle > 0.0) {
          // A faint, slow ripple keeps a puddle from being a perfect mirror of the sky.
          vec2 ripple = (textureGrad(opNoise, opPos.xz * 0.9 + opTime * 0.013, opPosDx.xz * 0.9, opPosDy.xz * 0.9).gb - 0.5) * 0.03;
          vec3 still = normalize(opGeoN + vec3(ripple.x, 0.0, ripple.y));
          opNrm = normalize(mix(opNrm, still, puddle * 0.95));
        }
      }
    }
  }
}
#endif
#endif

#ifdef OP_SAND
// Thin beds follow a gently folding plane, cross-cut by darker vertical run-off.
vec4 wash = texture(opNoise, opPos.xz * 0.0027 + opMacro.rg * 0.044);
float bed = opPos.y + 2.6 * wash.r + opMacro.r * 0.7 + 0.066 * opMacro.b;
float seam = texture(opNoise, vec2(bed * 0.19, 0.11)).g;
float varnish = smoothstep(0.53, 0.8, opRun + 0.1 * wash.g);
vec3 iron = mix(vec3(0.76, 0.47, 0.35), vec3(1.21, 1.14, 1.05), smoothstep(0.24, 0.68, seam));
iron *= 1.0 - 0.46 * varnish;
vec3 salt = mix(vec3(0.78, 0.54, 0.37), vec3(1.1, 1.19, 1.28), smoothstep(0.28, 0.69, wash.r));
opAlbedo *= mix(salt, iron, smoothstep(0.08, 0.65, opWall));
#endif

diffuseColor.rgb *= opAlbedo;
#ifdef OP_MASKED
  // Mips average the bars away until nothing passes the 0.5 test but stray dots. Lowering the
  // threshold with distance turns a far grating solid instead of breaking it into a moire.
  float opLod = 0.5 * log2(max(max(dot(opDx, opDx), dot(opDy, opDy)) * 1048576.0, 1e-6));
  diffuseColor.a *= opA.a * mix(1.0, 3.0, smoothstep(0.5, 3.5, opLod));
#endif
`;

const NORMAL = /* glsl */ `
// Eye-space normal. opCamRot is a pure rotation here, so transposing it inverts it, and opNrm is already unit-length.
normal = opViewPass > 0.5 ? opNrm : (opNrm * opCamRot);
`;

const LAVA = /* glsl */ `
{
  // Heat flows: the crack mask is resampled through a slowly scrolling distortion.
  vec2 flow = opPos.xz * 0.05 + vec2(opTime * 0.006, -opTime * 0.0045);
  float pulse = 0.72 + 0.28 * sin(opTime * 0.7 + texture(opNoise, flow).r * 12.0);
  float heat = pow(clamp(opS.w, 0.0, 1.0), 1.5) * pulse;
  vec3 ramp = mix(vec3(1.0, 0.12, 0.012), vec3(1.0, 0.55, 0.08), smoothstep(0.35, 0.8, heat));
  ramp = mix(ramp, vec3(1.0, 0.86, 0.46), smoothstep(0.82, 1.0, heat));
  totalEmissiveRadiance = ramp * heat * (0.6 + heat * 34.0) + vec3(0.34, 0.03, 0.0) * smoothstep(0.0, 0.3, heat);
}
`;

export function worldSurfaceHook(p: WorldSurfaceParams, shared: { opNoise: THREE.IUniform; opViewPass: THREE.IUniform; opTime: THREE.IUniform; opRain?: THREE.IUniform }): ShaderHook {
  const own = {
    opT0: { value: p.albedo },
    opT1: { value: p.surface },
    opSurf: { value: new THREE.Vector4(1 / p.tile, p.normalScale, p.wetness, p.macro) },
  };
  return shader => {
    Object.assign(shader.uniforms, own, shared);
    let f = shader.fragmentShader;
    const defines = `#define OP_WORLD_SURF\n${p.wetness > 0 ? '#define OP_WET\n' : ''}${p.wetness > 1 ? '#define OP_RAIN\n' : ''}${p.masked ? '#define OP_MASKED\n' : ''}${p.deck ? '#define OP_DECK\n' : ''}${p.dry ? '#define OP_DRY\n' : ''}`;
    f = f.replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${defines}${PARS}`);
    f = f.replace('#include <map_fragment>', SURFACE);
    f = f.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * opRough;');
    f = f.replace('#include <metalnessmap_fragment>', `float metalnessFactor = ${p.lava ? '0.0' : 'metalness * opMetal'};`);
    f = f.replace('#include <normal_fragment_maps>', NORMAL);
    if (p.sand) {
      // The kilometre-scale outer ranges extend past the local volumetric fog.
      f = '#define OP_SAND\n' + f.replace('#include <opaque_fragment>', `
        float dust = 1.0 - exp(-max(0.0, length(vViewPosition) - 115.0) * 0.00154);
        outgoingLight = mix(outgoingLight, vec3(0.71, 0.46, 0.34), dust * 0.94);
        #include <opaque_fragment>`);
    }
    if (p.lava) f = f.replace('#include <emissivemap_fragment>', LAVA);
    shader.fragmentShader = f;
  };
}

function hash2(ix: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic CPU puddle wetness evaluator mirroring the `OP_WET` multi-scale frequencies
 * (`0.0067`, `0.029`, `0.13`) so systemic fire slows and extinguishes naturally over puddles.
 * Returns 0 (dry) to 1 (standing puddle).
 */
export function samplePuddleWetness(x: number, z: number, mapWetness = 0.35): number {
  if (mapWetness <= 0.01) return 0;
  const wide = valueNoise2(x * 0.0067 * 8 + 1.36, z * 0.0067 * 8 + 1.36, 1);
  const mid = valueNoise2(x * 0.029 * 8, z * 0.029 * 8, 2);
  const fine = valueNoise2(x * 0.13 * 8 + 2.4, z * 0.13 * 8 + 2.4, 3);
  const depth = mid * 0.5 + wide * 0.32 + fine * 0.18 + (mapWetness - 0.5) * 0.16;
  return smoothstep(0.545, 0.6, depth);
}

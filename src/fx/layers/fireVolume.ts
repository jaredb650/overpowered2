import * as THREE from 'three';
import { clamp, mulberry32, smoothstep } from '../../core/math';
import { gpuQueue } from '../../render/gpuQueue';
import type { Ctx } from '../../core/contracts';
import { INCANDESCENCE } from '../gpu/combustion';
import { OUTPUT_FRAG } from '../gpu/glsl';
import { ORDER, type FxUniforms } from './shared';

/**
 * The Guided Heavy Missile's fireball: a ray-marched volume, so it has a near side, a far side and folds the fire shows
 * through, which a shell of triangles or a stack of sprites has not. One box a blast, drawn from its back faces so the eye can
 * be inside it. The shape is a distance field (a ball climbing off a fat column) pushed in and out by a tiling 3D noise
 * texture that climbs through it. A ray jumps through empty air and stops in the first few metres of smoke, so what it costs is
 * its outline on the screen, not its depth.
 *
 * Nothing here is touched after `add` but the uniforms of a live blast. The texture and the program are made by `prime`,
 * when a Frame with the missile on its shoulder is built, never on the frame of the blast.
 */
export const FIRE_VOLUME_CAP = 4;
/** Seconds until the last of the smoke has gone. */
export const FIRE_VOLUME_LIFE = 10;
const NOISE = 48;
/** March steps by quality preset, Low to Ultra. */
const STEPS = [20, 28, 40, 52] as const;

export interface FireShape {
  /** The ball: height of its middle and its radius, m. */
  height: number;
  radius: number;
  /** The column under it, m. */
  column: number;
  /** 1 white-hot, 0 only smoke. */
  heat: number;
  /** Metres the smoke has worn back by. */
  wear: number;
  /** How far the wind has carried the top, m. */
  lean: number;
  fade: number;
}

/** The blast `t` seconds in, at scale 1. */
export function fireShape(t: number, out: FireShape): FireShape {
  const burst = 1 - Math.exp(-t * 9);
  const climb = 1 - Math.exp(-t * 0.62);
  out.radius = 5 + 19 * burst + 3 * climb;
  out.height = 5 + 7 * burst + 29 * climb;
  // Nearly as wide as the ball, and wider as it cools: a tower of smoke, never a cap on a stalk.
  out.column = 6 + 10 * burst + 5 * climb;
  out.heat = Math.exp(-t * 0.6) * (1 - 0.35 * smoothstep(2, 5, t));
  out.wear = 15 * smoothstep(4.6, FIRE_VOLUME_LIFE, t);
  out.lean = 1.1 * t;
  out.fade = 1 - smoothstep(6.8, FIRE_VOLUME_LIFE, t);
  return out;
}

/** Two tiling fields in one texture: r heaped billows (large), g finer ones, both 0..1. */
function noiseTexture(): THREE.Data3DTexture {
  const N = NOISE;
  const rng = mulberry32(41);
  const data = new Uint8Array(N * N * N * 2);
  // Heaps of overlapping balls: distance to the nearest of `cells`^3 jittered points, wrapped at the edge.
  const heaps = (cells: number) => {
    const pts = new Float32Array(cells ** 3 * 3);
    for (let i = 0; i < pts.length; i++) pts[i] = rng();
    const field = new Float32Array(N * N * N);
    const size = N / cells;
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const px = x / size, py = y / size, pz = z / size;
      const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
      let best = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const o = (((cz + k + cells) % cells) * cells * cells + ((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells)) * 3;
        const dx = cx + i + pts[o]! - px, dy = cy + j + pts[o + 1]! - py, dz = cz + k + pts[o + 2]! - pz;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      field[(z * N + y) * N + x] = 1 - Math.min(1, Math.sqrt(best));
    }
    return field;
  };
  const a = heaps(3), b = heaps(6), c = heaps(12);
  for (let i = 0; i < a.length; i++) {
    data[i * 2] = 255 * clamp(a[i]! * 0.72 + b[i]! * 0.34);
    data[i * 2 + 1] = 255 * clamp(b[i]! * 0.55 + c[i]! * 0.55);
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
#include <packing>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform sampler2D uDepth;
uniform vec2 uDepthRes;
uniform vec2 uNearFar;
uniform mat4 projectionMatrix;
uniform float uFogDensity;
uniform float uFogAmount;
uniform vec3 uFogColor;
/** Ground zero, and metres to a unit of the shape. */
uniform vec4 uOrigin;
uniform vec3 uBox;
/** height, radius, column, lean */
uniform vec4 uShape;
/** heat, wear, fade */
uniform vec3 uState;
uniform float uAge;
uniform float uSeed;
uniform int uSteps;
varying vec3 vWorld;
${INCANDESCENCE}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

/** The smooth body, before the billows. */
float body(vec3 p) {
  float up = clamp(p.y / uShape.x, 0.0, 1.3);
  p.x -= uShape.w * up * up + sin(p.y * 0.11 + uSeed * 6.0) * 3.0 * up;
  p.z -= cos(p.y * 0.09 + uSeed * 9.0) * 3.0 * up;
  vec3 b = p - vec3(0.0, uShape.x, 0.0);
  b.y *= b.y > 0.0 ? 1.06 : 1.25;
  float ball = length(b) - uShape.y;
  // Broad at the ground, drawn in below the ball: too fat for a stem.
  float r = uShape.z * (1.0 + 0.3 * (1.0 - smoothstep(0.0, 0.4, up)) - 0.08 * up);
  float col = length(vec3(p.x, max(p.y - uShape.x, 0.0), p.z)) - r;
  // A second heave on the shoulder, so no side of it is the outline of a ball.
  vec3 q = p - vec3(cos(uSeed * 40.0), 0.0, sin(uSeed * 40.0)) * uShape.y * 0.52 - vec3(0.0, uShape.x * 0.62, 0.0);
  float heave = length(q) - uShape.y * 0.62;
  return smin(smin(ball, heave, 8.0), col, 11.0);
}

/** It wears through from the ground up. */
float worn(vec3 p) {
  return uState.y * (1.45 - 0.75 * clamp(p.y / uShape.x, 0.0, 1.0));
}

/** Billows riding on the body. */
vec2 billow(vec3 p) {
  float up = clamp(p.y / uShape.x, 0.0, 1.3);
  vec3 q = p - vec3(uShape.w * up * up, uShape.x * 0.7, 0.0);
  // Swelling: the billows grow with the ball instead of sliding under it.
  q *= 26.0 / uShape.y;
  // The folds climb through the shape and lean on each other, so it boils instead of sliding.
  q.y -= uAge * 2.4;
  q += 2.2 * sin(q.yzx * 0.16 + uAge * vec3(0.9, 0.5, 1.1));
  q += uSeed * vec3(17.0, 5.0, 29.0);
  float big = texture(uNoise, q / 52.0).r;
  float fine = texture(uNoise, q / 19.0 - vec3(big * 0.1, uAge * 0.09, big * 0.16)).g;
  return vec2(big, fine);
}

const float BIG = 15.0;
const float FINE = 5.4;

float shell(vec3 p, out vec2 n) {
  n = billow(p);
  float swell = min(1.0, uShape.y / 22.0);
  return body(p) + ((0.60 - n.x) * BIG + (0.52 - n.y) * FINE) * swell + worn(p);
}

void main() {
  vec3 ro = (cameraPosition - uOrigin.xyz) / uOrigin.w;
  vec3 rd = normalize(vWorld - cameraPosition);
  // The box, and whatever solid stands in it.
  vec3 inv = 1.0 / rd;
  vec3 t0 = (vec3(-uBox.x, -0.6, -uBox.x) - ro) * inv;
  vec3 t1 = (vec3(uBox.x, uBox.y, uBox.x) - ro) * inv;
  vec3 lo = min(t0, t1), hi = max(t0, t1);
  float t = max(max(lo.x, max(lo.y, lo.z)), 0.0);
  float end = min(hi.x, min(hi.y, hi.z));
  vec3 ahead = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  float facing = max(dot(rd, ahead), 0.05);
  float raw = texture2D(uDepth, gl_FragCoord.xy / uDepthRes).r;
  float solid = -perspectiveDepthToViewZ(raw, uNearFar.x, uNearFar.y) / facing / uOrigin.w;
  end = min(end, solid);
  if (t >= end) discard;

  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float fine = 62.0 / float(uSteps);
  float heat = uState.x;
  vec3 light = normalize(vec3(0.42, 0.85, 0.30));
  vec3 sum = vec3(0.0);
  float clear = 1.0;
  float first = -1.0;
  t += grain * 0.8;
  for (int i = 0; i < uSteps; i++) {
    if (t >= end || clear < 0.03) break;
    vec3 p = ro + rd * t;
    float base = body(p) + worn(p);
    // Farther out than any billow can reach: jump to where they start.
    float gap = base - (BIG * 0.44 + FINE * 0.5);
    if (gap > 1.0) { t += gap + 0.4; continue; }
    vec2 n;
    float d = shell(p, n);
    if (d > 0.9) { t += max(d * 0.62, 0.7); continue; }
    // Thin at the skin, solid a couple of metres in, and frayed as it wears away.
    float thick = smoothstep(0.9, -2.6 - uState.y * 0.35, d) * mix(0.95, 0.26, smoothstep(0.0, 13.0, uState.y));
    float dt = fine * (0.55 + 0.45 * smoothstep(0.0, -4.0, d));
    dt *= clamp(uShape.y / 24.0, 0.35, 1.0);
    float a = 1.0 - exp(-thick * dt);

    vec2 m;
    float open = clamp(0.5 + (shell(p + light * 5.0, m) - d) * 0.13, 0.0, 1.0);
    float h = clamp(p.y / (uShape.x + uShape.y), 0.0, 1.0);
    // Folds stay hot after the faces have sooted over, and the foot after the crown.
    float fold = 0.62 - (n.x * 0.66 + n.y * 0.42);
    float glow = heat * 1.72 + fold * (1.5 + 1.5 * (1.0 - heat)) - 0.42 - 0.34 * h * (1.0 - heat * heat) + min(-d, 5.0) * 0.035;
    glow -= (1.0 - smoothstep(0.0, 0.12, heat)) * 0.9;
    // Only what is already white is pushed over white: lift the reds and the tone map turns them pink.
    vec3 fire = incandescence(glow) * (1.0 + 1.5 * heat * smoothstep(0.6, 1.1, glow));
    vec3 soot = mix(vec3(0.016, 0.017, 0.020), vec3(0.150, 0.150, 0.156), open * open * (0.45 + 0.55 * h));
    // Fire below lights the smoke above it from underneath.
    soot += vec3(0.62, 0.15, 0.02) * heat * heat * smoothstep(0.55, 0.25, n.x) * (1.0 - 0.6 * h);
    vec3 c = mix(soot, fire, smoothstep(-0.10, 0.24, glow));
    sum += clear * a * c;
    clear *= 1.0 - a;
    if (first < 0.0 && clear < 0.6) first = t;
    t += dt;
  }
  float alpha = (1.0 - clear) * uState.z;
  if (alpha < 0.004) discard;
  sum *= uState.z;
  float away = (first > 0.0 ? first : t) * uOrigin.w * facing;
  float haze = (1.0 - exp(-uFogDensity * uFogDensity * away * away)) * uFogAmount;
  sum = mix(sum, uFogColor * alpha, haze * 0.7);
  gl_FragColor = vec4(sum, alpha);
  // Where it is thick it hides what is behind it, sparks and dust included. Where it is thin the wall behind keeps its depth.
  float z = -away;
  gl_FragDepth = first > 0.0 && alpha > 0.55
    ? 0.5 + 0.5 * (projectionMatrix[2][2] * z + projectionMatrix[3][2]) / -z : raw;
  ${OUTPUT_FRAG}
}
`;

interface Slot {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  birth: number;
}

const CENTRE = new THREE.Vector3();

export class FireVolumeLayer {
  private readonly slots: Slot[] = [];
  private readonly shape: FireShape = { height: 0, radius: 0, column: 0, heat: 0, wear: 0, lean: 0, fade: 0 };
  private primed = false;
  private live = 0;

  constructor(private readonly ctx: Ctx, private readonly uniforms: FxUniforms) {}

  /** Makes the noise and links the program. Seconds ahead of a blast; a blast that comes sooner makes them itself. */
  prime(): void {
    if (this.primed) return;
    this.primed = true;
    const { render } = this.ctx;
    const noise = { value: noiseTexture() };
    const box = new THREE.BoxGeometry(1, 1, 1);
    const { uDepth, uDepthRes, uNearFar, uFogDensity, uFogAmount, uFogColor } = this.uniforms;
    for (let i = 0; i < FIRE_VOLUME_CAP; i++) {
      const material = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uDepth, uDepthRes, uNearFar, uFogDensity, uFogAmount, uFogColor, uNoise: noise,
          uOrigin: { value: new THREE.Vector4(0, 0, 0, 1) }, uBox: { value: new THREE.Vector3(1, 1, 1) },
          uShape: { value: new THREE.Vector4() }, uState: { value: new THREE.Vector3() },
          uAge: { value: 0 }, uSeed: { value: 0 }, uSteps: { value: 28 },
        },
        transparent: true,
        depthFunc: THREE.AlwaysDepth,
        side: THREE.BackSide,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      });
      const mesh = new THREE.Mesh(box, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      // Under the particles: they are hidden by its depth where they are behind it, and drawn over it where they are not.
      mesh.renderOrder = ORDER.smoke - 1;
      mesh.name = `fx.fireVolume.${i}`;
      render.scene.add(mesh);
      this.slots.push({ mesh, material, birth: -Infinity });
    }
    const { renderer } = render;
    if (!renderer?.compile) return;
    renderer.initTexture?.(noise.value);
    void gpuQueue(renderer).compile(this.slots[0]!.mesh, render.camera, render.scene).catch(() => undefined);
  }

  /** A blast on the ground at (x, floor, z). `scale` 1 is the missile's. With every slot alight the oldest gives way. */
  add(x: number, floor: number, z: number, birth: number, scale: number): void {
    this.prime();
    let slot = this.slots[0]!;
    for (const s of this.slots) if (s.birth < slot.birth) slot = s;
    slot.birth = birth;
    const u = slot.material.uniforms;
    (u.uOrigin!.value as THREE.Vector4).set(x, floor, z, scale);
    u.uSeed!.value = Math.random();
    u.uSteps!.value = STEPS[clamp(this.ctx.render.qualityLevel ?? 2, 0, STEPS.length - 1)]!;
  }

  /** Blasts still smoking. */
  get count(): number {
    return this.live;
  }

  sync(now: number): void {
    if (!this.primed) return;
    this.live = 0;
    const f = this.shape;
    for (const { mesh, material, birth } of this.slots) {
      const age = now - birth;
      mesh.visible = age >= 0 && age < FIRE_VOLUME_LIFE && this.uniforms.uDepth.value !== null;
      if (!mesh.visible) continue;
      this.live++;
      fireShape(age, f);
      const u = material.uniforms;
      const o = u.uOrigin!.value as THREE.Vector4;
      const half = Math.max(f.radius * 1.14, f.column * 1.3) + 12 + f.lean;
      const top = f.height + f.radius + 9;
      (u.uBox!.value as THREE.Vector3).set(half, top, half);
      (u.uShape!.value as THREE.Vector4).set(f.height, f.radius, f.column, f.lean);
      (u.uState!.value as THREE.Vector3).set(f.heat, f.wear, f.fade);
      u.uAge!.value = age;
      CENTRE.set(o.x, o.y + (top - 0.6) * 0.5 * o.w, o.z);
      mesh.position.copy(CENTRE);
      mesh.scale.set(half * 2 * o.w, (top + 0.6) * o.w, half * 2 * o.w);
    }
  }

  clear(): void {
    this.live = 0;
    for (const s of this.slots) {
      s.birth = -Infinity;
      s.mesh.visible = false;
    }
  }
}

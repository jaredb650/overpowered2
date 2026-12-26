import * as THREE from 'three';
import { FullscreenPass, readArea } from '../fullscreen';

/** Half-resolution linear depth from the full-resolution hardware depth. */
const PREP = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uProj;
uniform vec2 uFullSize;
uniform bool uPlanar;
in vec2 vUv;
out vec4 outColor;
float linear(float d) { return d >= 1.0 ? 30000.0 : -uProj.y / (d * 2.0 - 1.0 + uProj.x) * -1.0; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  ivec2 hi = ivec2(uFullSize) - 1;
  float a = texelFetch(tDepth, min(p, hi), 0).r;
  float b = texelFetch(tDepth, min(p + ivec2(1, 0), hi), 0).r;
  float c = texelFetch(tDepth, min(p + ivec2(0, 1), hi), 0).r;
  float d = texelFetch(tDepth, min(p + ivec2(1, 1), hi), 0).r;
  // Alternating min and max in a checkerboard keeps both sides of every silhouette, so the bilateral
  // upsample always finds a sample on the right side of an edge.
  bool odd = (((p.x >> 1) ^ (p.y >> 1)) & 1) == 1;
  float m = odd ? max(max(a, b), max(c, d)) : min(min(a, b), min(c, d));
  if (uPlanar) {
    // Depth is linear in screen space, so on one surface the mean of four is its exact depth at this texel's centre. Min and max
    // would lift every other texel off a wall seen at a glance, which reads as stripes of occlusion.
    float n = linear(min(min(a, b), min(c, d))), f = linear(max(max(a, b), max(c, d)));
    if (f - n < n * 0.05) m = (a + b + c + d) * 0.25;
  }
  outColor = vec4(linear(m), 0.0, 0.0, 1.0);
}`;

/** Ground-truth AO (Jimenez 2016), evaluated from linear depth. */
const AO = /* glsl */ `
#define PI 3.14159265
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform vec2 uTanHalf;
uniform float uRadius;
uniform float uViewCut;
uniform vec2 uScale;
uniform vec2 uEdge;
uniform vec2 uLast;
in vec2 vUv;
out vec4 outColor;

vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uTanHalf * z, -z); }
float fastAcos(float x) {
  float ax = abs(x);
  float r = (-0.156583 * ax + 1.5707963) * sqrt(max(1.0 - ax, 0.0));
  return x >= 0.0 ? r : PI - r;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float z = texelFetch(tDepth, p, 0).r;
  if (z > 2e4 || z < uViewCut) { outColor = vec4(1.0, min(z, 30000.0), 0.0, 1.0); return; }
  vec3 P = viewPos(vUv, z);

  // Pick the flatter neighbour on each axis, so a silhouette does not bend the normal.
  ivec2 last = ivec2(uLast);
  float zl = texelFetch(tDepth, max(p - ivec2(1, 0), ivec2(0)), 0).r;
  float zr = texelFetch(tDepth, min(p + ivec2(1, 0), last), 0).r;
  float zd = texelFetch(tDepth, max(p - ivec2(0, 1), ivec2(0)), 0).r;
  float zu = texelFetch(tDepth, min(p + ivec2(0, 1), last), 0).r;
  vec3 l = viewPos(vUv - vec2(uTexel.x, 0.0), zl), r = viewPos(vUv + vec2(uTexel.x, 0.0), zr);
  vec3 d = viewPos(vUv - vec2(0.0, uTexel.y), zd), u = viewPos(vUv + vec2(0.0, uTexel.y), zu);
  vec3 dx = abs(P.z - l.z) < abs(r.z - P.z) ? P - l : r - P;
  vec3 dy = abs(P.z - d.z) < abs(u.z - P.z) ? P - d : u - P;
  vec3 N = normalize(cross(dx, dy));
  vec3 V = normalize(-P);

  // 4x4 interleaved rotation. The blur pass averages exactly one tile, which removes the pattern.
  ivec2 c = p & 3;
  float rot = float(((c.x + c.y * 4) * 7) & 15) * 0.0625;
  float shift = float(((c.x * 4 + c.y) * 5) & 15) * 0.0625;

  float screenRadius = min(uRadius / (z * uTanHalf.y * 2.0), 0.22);
  vec2 radScale = vec2(uTanHalf.y / uTanHalf.x, 1.0) * screenRadius;
  vec2 uvBase = vUv * uScale;
  vec2 ndcTan = (vUv * 2.0 - 1.0) * uTanHalf;
  vec2 twoTanHalf = 2.0 * uTanHalf;
  float invR2 = 1.0 / (uRadius * uRadius);
  const float invSteps = 1.0 / float(STEPS);
  const float invSlices = 1.0 / float(SLICES);
  float vis = 0.0;
  for (int s = 0; s < SLICES; s++) {
    float phi = (float(s) + rot) * (PI * invSlices);
    vec2 dir = vec2(cos(phi), sin(phi));
    vec2 step_ = dir * radScale;
    vec2 bias_ = uTexel * sign(step_) * 1.2;
    vec2 stepS = step_ * uScale;
    vec2 biasS = bias_ * uScale;
    vec2 stepTan = step_ * twoTanHalf;
    vec2 biasTan = bias_ * twoTanHalf;
    vec3 sliceDir = vec3(dir, 0.0);
    vec3 orthoDir = sliceDir - dot(sliceDir, V) * V;
    vec3 axis = normalize(cross(orthoDir, V));
    vec3 projN = N - axis * dot(N, axis);
    float projLen = length(projN);
    float cosN = clamp(dot(projN / max(projLen, 1e-4), V), -1.0, 1.0);
    float sgnN = sign(dot(orthoDir, projN));
    float n = sgnN * fastAcos(cosN);
    float h0 = -1.0, h1 = -1.0;
    for (int j = 0; j < STEPS; j++) {
      float t = (float(j) + shift + 0.15) * invSteps;
      t *= t;
      vec2 oTan = stepTan * t + biasTan;
      vec2 oS = stepS * t + biasS;
      float zs0 = textureLod(tDepth, min(uvBase + oS, uEdge), 0.0).r;
      float zs1 = textureLod(tDepth, min(uvBase - oS, uEdge), 0.0).r;
      vec3 a0 = vec3((ndcTan + oTan) * zs0, -zs0) - P;
      vec3 a1 = vec3((ndcTan - oTan) * zs1, -zs1) - P;
      float d02 = dot(a0, a0), d12 = dot(a1, a1);
      // Weight falls off with distance, so a wall far behind a thin rail casts no halo.
      float w0 = zs0 < uViewCut ? 0.0 : clamp(1.0 - d02 * invR2, 0.0, 1.0);
      float w1 = zs1 < uViewCut ? 0.0 : clamp(1.0 - d12 * invR2, 0.0, 1.0);
      h0 = max(h0, mix(-1.0, clamp(dot(a0, V) * inversesqrt(max(d02, 1e-8)), -1.0, 1.0), w0));
      h1 = max(h1, mix(-1.0, clamp(dot(a1, V) * inversesqrt(max(d12, 1e-8)), -1.0, 1.0), w1));
    }
    float a0 = n + clamp(-fastAcos(h1) - n, -PI * 0.5, PI * 0.5);
    float a1 = n + clamp(fastAcos(h0) - n, -PI * 0.5, PI * 0.5);
    float cn = cosN, sn = sgnN * sqrt(max(1.0 - cosN * cosN, 0.0));
    vis += projLen * 0.25 * ((cn + 2.0 * a0 * sn - cos(2.0 * a0 - n)) + (cn + 2.0 * a1 * sn - cos(2.0 * a1 - n)));
  }
  // Depth rides along so the blur reads one texture instead of two.
  outColor = vec4(clamp(vis * invSlices, 0.0, 1.0), min(z, 30000.0), 0.0, 1.0);
}`;

/** Separable 1D 4-tap bilateral blur (-2..+1): H pass keeps depth in .g, V pass writes final R8 AO. */
const BLUR_1D = /* glsl */ `
uniform sampler2D tAo;
uniform vec2 uLast;
in vec2 vUv;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 last = ivec2(uLast);
  vec2 center = texelFetch(tAo, p, 0).rg;
  float z = center.y;
  if (z > 2e4 || z < 0.16) { outColor = vec4(1.0, z, 0.0, 1.0); return; }
  float sum = center.x, wsum = 1.0;
  float invRange = -1.44269504 / max(z * 0.02, 0.02);
  const ivec2 axis = ivec2(AXIS_X, AXIS_Y);
  vec2 s0 = texelFetch(tAo, clamp(p - axis * 2, ivec2(0), last), 0).rg;
  vec2 s1 = texelFetch(tAo, clamp(p - axis, ivec2(0), last), 0).rg;
  vec2 s2 = texelFetch(tAo, clamp(p + axis, ivec2(0), last), 0).rg;
  float w0 = exp2(abs(s0.y - z) * invRange);
  float w1 = exp2(abs(s1.y - z) * invRange);
  float w2 = exp2(abs(s2.y - z) * invRange);
  sum += s0.x * w0 + s1.x * w1 + s2.x * w2;
  wsum += w0 + w1 + w2;
  outColor = vec4(sum / max(wsum, 1e-4), z, 0.0, 1.0);
}`;

export class Gtao {
  depth!: THREE.WebGLRenderTarget;
  private raw!: THREE.WebGLRenderTarget;
  private blurTmp!: THREE.WebGLRenderTarget;
  private blurred!: THREE.WebGLRenderTarget;
  private readonly prep = new FullscreenPass(PREP, { tDepth: { value: null }, uProj: { value: new THREE.Vector2() }, uFullSize: { value: new THREE.Vector2() }, uPlanar: { value: false } });
  private readonly aoCache = new Map<string, FullscreenPass>();
  private ao: FullscreenPass | null = null;
  private readonly blurH = new FullscreenPass(BLUR_1D, { tAo: { value: null }, uLast: { value: new THREE.Vector2() } }, { AXIS_X: 1, AXIS_Y: 0 });
  private readonly blurV = new FullscreenPass(BLUR_1D, { tAo: { value: null }, uLast: { value: new THREE.Vector2() } }, { AXIS_X: 0, AXIS_Y: 1 });
  radius = 1.6;
  /** Smooth occlusion on surfaces seen at a glance (`SceneLook`). Off on the other maps, whose pictures must not move. */
  planar = false;
  private width = 1;
  private height = 1;
  private readonly scale = new THREE.Vector2(1, 1);
  private readonly edge = new THREE.Vector2(1, 1);
  private readonly last = new THREE.Vector2(1, 1);
  private readonly aoUniforms = {
    tDepth: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2() },
    uTanHalf: { value: new THREE.Vector2() },
    uRadius: { value: 1 },
    uViewCut: { value: 0.16 },
    uScale: { value: this.scale },
    uEdge: { value: this.edge },
    uLast: { value: this.last },
  };

  get texture(): THREE.Texture {
    return this.blurred.texture;
  }

  configure(slices: number, steps: number): void {
    const key = `${slices}:${steps}`;
    let pass = this.aoCache.get(key);
    if (!pass) {
      pass = new FullscreenPass(AO, this.aoUniforms, { SLICES: slices, STEPS: steps });
      this.aoCache.set(key, pass);
    }
    this.ao = pass;
  }

  resize(fullWidth: number, fullHeight: number): void {
    this.depth?.dispose();
    this.raw?.dispose();
    this.blurTmp?.dispose();
    this.blurred?.dispose();
    const w = fullWidth / 2;
    const h = fullHeight / 2;
    const base = { depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.depth = new THREE.WebGLRenderTarget(w, h, { ...base, type: THREE.HalfFloatType, format: THREE.RedFormat });
    this.raw = new THREE.WebGLRenderTarget(w, h, { ...base, type: THREE.HalfFloatType, format: THREE.RGFormat });
    this.blurTmp = new THREE.WebGLRenderTarget(w, h, { ...base, type: THREE.HalfFloatType, format: THREE.RGFormat });
    this.blurred = new THREE.WebGLRenderTarget(w, h, {
      ...base, type: THREE.UnsignedByteType, format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
  }

  /** `width` and `height` are the full-resolution area, always even. */
  setArea(width: number, height: number): void {
    this.width = width / 2;
    this.height = height / 2;
    for (const t of [this.depth, this.raw, this.blurTmp, this.blurred]) t.viewport.set(0, 0, this.width, this.height);
    readArea(this.depth, this.scale, this.edge);
    this.last.set(this.width - 1, this.height - 1);
    (this.prep.uniforms.uFullSize!.value as THREE.Vector2).set(width, height);
    (this.blurH.uniforms.uLast!.value as THREE.Vector2).copy(this.last);
    (this.blurV.uniforms.uLast!.value as THREE.Vector2).copy(this.last);
  }

  renderDepth(renderer: THREE.WebGLRenderer, depth: THREE.Texture, camera: THREE.PerspectiveCamera): void {
    const e = camera.projectionMatrix.elements;
    const p = this.prep.uniforms;
    p.tDepth!.value = depth;
    p.uPlanar!.value = this.planar;
    (p.uProj!.value as THREE.Vector2).set(e[10]!, e[14]!);
    this.prep.render(renderer, this.depth);
  }

  renderAo(renderer: THREE.WebGLRenderer, tanHalf: THREE.Vector2): void {
    const a = this.aoUniforms;
    a.tDepth.value = this.depth.texture;
    a.uTexel.value.set(1 / this.width, 1 / this.height);
    a.uTanHalf.value.copy(tanHalf);
    a.uRadius.value = this.radius;
    this.ao!.render(renderer, this.raw);
    this.blurH.uniforms.tAo!.value = this.raw.texture;
    this.blurH.render(renderer, this.blurTmp);
    this.blurV.uniforms.tAo!.value = this.blurTmp.texture;
    this.blurV.render(renderer, this.blurred);
  }

  async warm(renderer: THREE.WebGLRenderer): Promise<void> {
    const keep = renderer.getRenderTarget();
    const getOrMake = (slices: number, steps: number): FullscreenPass => {
      const key = `${slices}:${steps}`;
      let p = this.aoCache.get(key);
      if (!p) {
        p = new FullscreenPass(AO, this.aoUniforms, { SLICES: slices, STEPS: steps });
        this.aoCache.set(key, p);
      }
      return p;
    };
    const variants = new Set<FullscreenPass>([getOrMake(2, 4), getOrMake(3, 5)]);
    if (this.ao) variants.add(this.ao);
    const jobs = [
      this.prep.compile(renderer, this.depth),
      this.blurH.compile(renderer, this.blurTmp),
      this.blurV.compile(renderer, this.blurred),
      ...[...variants].map(p => p.compile(renderer, this.raw)),
    ];
    renderer.setRenderTarget(keep);
    await Promise.all(jobs);
  }

  dispose(): void {
    this.depth?.dispose();
    this.raw?.dispose();
    this.blurTmp?.dispose();
    this.blurred?.dispose();
    this.prep.dispose();
    for (const p of this.aoCache.values()) p.dispose();
    this.aoCache.clear();
    this.ao = null;
    this.blurH.dispose();
    this.blurV.dispose();
  }
}

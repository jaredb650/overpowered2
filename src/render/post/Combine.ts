import * as THREE from 'three';
import { FullscreenPass, readArea } from '../fullscreen';
import { VIEW_DEPTH_MAX } from '../engine';

const FRAG = /* glsl */ `
uniform sampler2D tScene;
#if USE_AO || USE_FOG || USE_SSR
uniform sampler2D tDepth;
uniform sampler2D tHalfDepth;
#endif
#if USE_AO
uniform sampler2D tAo;
uniform float uAo;
#endif
#if USE_FOG
uniform sampler2D tFog;
uniform float uFog;
#endif
#if USE_SSR
uniform sampler2D tSsr;
uniform float uSsr;
#endif
#if USE_AO || USE_FOG || USE_SSR
uniform vec2 uProj;
uniform vec2 uHalfScale;
uniform vec2 uHalfEdge;
uniform vec2 uHalfSize;
#endif
in vec2 vUv;
out vec4 outColor;

#if USE_AO || USE_FOG || USE_SSR
float linear(float d) { return d >= 1.0 ? 30000.0 : uProj.y / (d * 2.0 - 1.0 + uProj.x); }
#endif

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 sceneTexel = texelFetch(tScene, p, 0);
  vec3 c = sceneTexel.rgb;
#if USE_AO || USE_FOG || USE_SSR
  float d = texelFetch(tDepth, p, 0).r;
  if (d < ${VIEW_DEPTH_MAX.toFixed(4)}) { outColor = vec4(c, 1.0); return; }

  #if USE_AO
  bool needAo = d < 0.99999;
  float ao = 1.0;
  #endif
  #if USE_FOG
  vec4 fog = vec4(0.0, 0.0, 0.0, 1.0);
  #endif
  #if USE_SSR
  bool needSsr = sceneTexel.a < 0.999;
  vec4 ssr = vec4(0.0);
  #endif

  #if USE_FOG
  bool needAny = true;
  #elif USE_AO && USE_SSR
  bool needAny = needAo || needSsr;
  #elif USE_AO
  bool needAny = needAo;
  #else
  bool needAny = needSsr;
  #endif

  if (needAny) {
    float z = linear(d);
    // Depth-aware upsample. Where all four half-res neighbours agree with this pixel, one hardware
    // bilinear tap per texture is exact, and that is nearly every pixel. On a silhouette it takes the
    // single neighbour closest in depth, so fog and AO stop exactly at the edge.
    ivec2 h = (p - 1) >> 1;
    ivec2 hiBound = ivec2(uHalfSize) - 1;
    ivec2 q0 = clamp(h, ivec2(0), hiBound);
    ivec2 q1 = clamp(h + ivec2(1, 0), ivec2(0), hiBound);
    ivec2 q2 = clamp(h + ivec2(0, 1), ivec2(0), hiBound);
    ivec2 q3 = clamp(h + ivec2(1, 1), ivec2(0), hiBound);
    float e0 = abs(texelFetch(tHalfDepth, q0, 0).r - z);
    float e1 = abs(texelFetch(tHalfDepth, q1, 0).r - z);
    float e2 = abs(texelFetch(tHalfDepth, q2, 0).r - z);
    float e3 = abs(texelFetch(tHalfDepth, q3, 0).r - z);
    if (max(max(e0, e1), max(e2, e3)) < z * 0.025) {
      vec2 uv = min(vUv * uHalfScale, uHalfEdge);
      #if USE_SSR
      vec2 bent = uv;
      if (needSsr && uSsr > 1.0) {
        // Wet ground (SceneLook.wet): its grain, which is in the reflectivity, breaks the picture lying on it.
        float r0 = sceneTexel.a;
        vec2 grain = vec2(texelFetch(tScene, p + ivec2(2, 0), 0).a, texelFetch(tScene, p + ivec2(0, 2), 0).a) - r0;
        bent = clamp(uv + clamp(grain, -0.12, 0.12) * vec2(0.05, 0.16) * uHalfScale, vec2(0.0), uHalfEdge);
      }
      #endif
      #if USE_AO
      if (needAo) ao = texture(tAo, uv).r;
      #endif
      #if USE_FOG
      fog = texture(tFog, uv);
      #endif
      #if USE_SSR
      if (needSsr) ssr = texture(tSsr, bent);
      #endif
    } else {
      ivec2 q = q0;
      float best = e0;
      if (e1 < best) { best = e1; q = q1; }
      if (e2 < best) { best = e2; q = q2; }
      if (e3 < best) { q = q3; }
      #if USE_AO
      if (needAo) ao = texelFetch(tAo, q, 0).r;
      #endif
      #if USE_FOG
      fog = texelFetch(tFog, q, 0);
      #endif
      #if USE_SSR
      if (needSsr) ssr = texelFetch(tSsr, q, 0);
      #endif
    }
  }
  #if USE_AO
  if (needAo) {
    if (isnan(ao) || isinf(ao)) ao = 1.0;
    float hot = smoothstep(1.0, 3.5, max(c.r, max(c.g, c.b)));
    // Raw flesh marks itself with an alpha over 1 (characters/anatomy/flesh/lookGlsl.ts): what little light is left in a wound is red.
    float flesh = clamp(sceneTexel.a - 1.0, 0.0, 1.0);
    vec3 shade = mix(vec3(ao), mix(vec3(0.20, 0.065, 0.062), vec3(1.0, 0.97, 0.965), ao), flesh);
    c *= mix(vec3(1.0), shade, uAo * (1.0 - hot));
  }
  #endif
  #if USE_SSR
  // ssr.rgb is premultiplied by nothing, a is ray confidence. The reflection replaces part of what the
  // forward pass guessed from the volume, so it only adds where it finds something brighter.
  if (needSsr) {
    if (any(isnan(ssr)) || any(isinf(ssr))) ssr = vec4(0.0);
    float reflectivity = min((1.0 - sceneTexel.a) * uSsr, 1.0) * ssr.a;
    c = mix(c, max(c, c * (1.0 - reflectivity) + ssr.rgb * reflectivity), min(reflectivity * 8.0, 1.0));
  }
  #endif
  #if USE_FOG
  if (any(isnan(fog)) || any(isinf(fog))) fog = vec4(0.0, 0.0, 0.0, 1.0);
  c = mix(c, c * fog.a + fog.rgb, uFog);
  #endif
#endif
  outColor = vec4(c, 1.0);
}`;

export class Combine {
  private readonly sharedUniforms = {
    tScene: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tHalfDepth: { value: null as THREE.Texture | null },
    tAo: { value: null as THREE.Texture | null },
    tFog: { value: null as THREE.Texture | null },
    tSsr: { value: null as THREE.Texture | null },
    uProj: { value: new THREE.Vector2() },
    uAo: { value: 1 },
    uFog: { value: 1 },
    uSsr: { value: 0 },
    uHalfScale: { value: new THREE.Vector2(1, 1) },
    uHalfEdge: { value: new THREE.Vector2(1, 1) },
    uHalfSize: { value: new THREE.Vector2(1, 1) },
  };
  private readonly passes: (FullscreenPass | null)[] = new Array<FullscreenPass | null>(8).fill(null);

  private getPass(mask: number): FullscreenPass {
    let p = this.passes[mask];
    if (!p) {
      p = new FullscreenPass(FRAG, this.sharedUniforms, {
        USE_AO: (mask & 1) ? 1 : 0,
        USE_FOG: (mask & 2) ? 1 : 0,
        USE_SSR: (mask & 4) ? 1 : 0,
      });
      this.passes[mask] = p;
    }
    return p;
  }

  /** Takes any half-resolution target, because they all share an area. */
  setArea(half: THREE.WebGLRenderTarget): void {
    const u = this.sharedUniforms;
    readArea(half, u.uHalfScale.value, u.uHalfEdge.value);
    u.uHalfSize.value.set(half.viewport.z, half.viewport.w);
  }

  render(
    renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, scene: THREE.Texture, depth: THREE.Texture, halfDepth: THREE.Texture,
    ao: THREE.Texture, fog: THREE.Texture, ssr: THREE.Texture, camera: THREE.PerspectiveCamera, aoAmount: number, fogAmount: number, ssrAmount: number,
  ): void {
    const u = this.sharedUniforms;
    const e = camera.projectionMatrix.elements;
    u.tScene.value = scene;
    u.tDepth.value = depth;
    u.tHalfDepth.value = halfDepth;
    u.tAo.value = ao;
    u.tFog.value = fog;
    u.tSsr.value = ssr;
    u.uProj.value.set(e[10]!, e[14]!);
    u.uAo.value = aoAmount;
    u.uFog.value = fogAmount;
    u.uSsr.value = ssrAmount;
    const mask = (aoAmount > 0 ? 1 : 0) | (fogAmount > 0 ? 2 : 0) | (ssrAmount > 0 ? 4 : 0);
    this.getPass(mask).render(renderer, target);
  }

  async warm(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): Promise<void> {
    const keep = renderer.getRenderTarget();
    // Pre-compile the 3 preset masks: Low (fog=2), Med/frame-0 (ao+fog=3), High/Ultra (ao+fog+ssr=7).
    const jobs = [2, 3, 7].map(m => this.getPass(m).compile(renderer, target));
    renderer.setRenderTarget(keep);
    await Promise.all(jobs);
  }

  dispose(): void {
    for (let i = 0; i < this.passes.length; i++) {
      this.passes[i]?.dispose();
      this.passes[i] = null;
    }
  }
}

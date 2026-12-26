import * as THREE from 'three';
import { FullscreenPass, readArea } from '../fullscreen';

/**
 * Screen-space reflections at half resolution. The scene target's alpha is a free G-buffer channel:
 * patched materials write 1 - reflectivity there, so only wet and polished pixels trace. The ray
 * samples last frame's finished HDR image, which is why explosions and tracers show up in puddles.
 */
const FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform sampler2D tScene;
uniform sampler2D tPrev;
uniform vec2 uTexel;
uniform vec2 uTanHalf;
uniform mat4 uCurToPrev;
uniform float uViewCut;
uniform vec2 uScale;
uniform vec2 uEdge;
uniform vec2 uPrevScale;
uniform vec2 uPrevEdge;
uniform vec2 uLast;
uniform int uSteps;
uniform float uInvSteps;
uniform bool uSolid;
in vec2 vUv;
out vec4 outColor;

vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uTanHalf * z, -z); }
vec2 project(vec3 p) { return vec2(p.x / (-p.z * uTanHalf.x), p.y / (-p.z * uTanHalf.y)) * 0.5 + 0.5; }

void main() {
  outColor = vec4(0.0);
  float refl = 1.0 - textureLod(tScene, vUv * uScale, 0.0).a;
  if (refl < 0.02) return;
  ivec2 p = ivec2(gl_FragCoord.xy);
  float z = texelFetch(tDepth, p, 0).r;
  if (z > 2e4 || z < uViewCut) return;
  vec3 P = viewPos(vUv, z);
  ivec2 last = ivec2(uLast);
  float zl = texelFetch(tDepth, max(p - ivec2(1, 0), ivec2(0)), 0).r;
  float zr = texelFetch(tDepth, min(p + ivec2(1, 0), last), 0).r;
  float zd = texelFetch(tDepth, max(p - ivec2(0, 1), ivec2(0)), 0).r;
  float zu = texelFetch(tDepth, min(p + ivec2(0, 1), last), 0).r;
  // Gratings and silhouettes have no usable normal. Tracing them only scatters noise.
  float spread = max(abs(zl - zr), abs(zd - zu));
  if (spread > z * 0.06 + 0.02) return;
  vec3 l = viewPos(vUv - vec2(uTexel.x, 0.0), zl), r = viewPos(vUv + vec2(uTexel.x, 0.0), zr);
  vec3 d = viewPos(vUv - vec2(0.0, uTexel.y), zd), u = viewPos(vUv + vec2(0.0, uTexel.y), zu);
  vec3 dx = abs(P.z - l.z) < abs(r.z - P.z) ? P - l : r - P;
  vec3 dy = abs(P.z - d.z) < abs(u.z - P.z) ? P - d : u - P;
  vec3 N = normalize(cross(dx, dy));
  vec3 V = normalize(P);
  vec3 R = reflect(V, N);
  if (R.z > 0.45) return;

  // Clip the ray to the near plane, then walk it in screen space, interpolating 1/z so the march
  // stays perspective-correct.
  float maxLen = min(z * 2.5 + (uSolid ? 36.0 : 16.0), 90.0);
  float len = R.z > 0.0 ? min(maxLen, (-0.2 - P.z) / R.z) : maxLen;
  vec3 E = P + R * len;
  vec2 uv0 = vUv;
  vec2 uv1 = project(E);
  float iz0 = 1.0 / -P.z;
  float iz1 = 1.0 / -E.z;
  vec2 span = uv1 - uv0;
  // Stop at the screen edge. Anything beyond it has nothing to sample.
  vec2 lim = vec2(span.x > 0.0 ? (1.0 - uv0.x) / span.x : span.x < 0.0 ? -uv0.x / span.x : 1e3,
                  span.y > 0.0 ? (1.0 - uv0.y) / span.y : span.y < 0.0 ? -uv0.y / span.y : 1e3);
  float tMax = min(1.0, min(lim.x, lim.y));
  if (tMax <= 0.001) return;

  vec2 uv0S = uv0 * uScale;
  vec2 spanS = span * uScale;
  ivec2 c = p & 3;
  float jitter = float(((c.x + c.y * 4) * 7) & 15) * 0.0625;
  float invSteps = uInvSteps;
  float fBase = (0.5 + jitter * 0.8) * invSteps;
  float tLast = 0.0;
  float zFrom = -P.z;
  float hit = -1.0;
  float zHit = 0.0;
  for (int i = 0; i < 40; i++) {
    if (i >= uSteps) break;
    float f = float(i) * invSteps + fBase;
    float t = f * f * tMax;
    float rayZ = 1.0 / mix(iz0, iz1, t);
    float sceneZ = textureLod(tDepth, min(uv0S + spanS * t, uEdge), 0.0).r;
    float thickness = 0.25 + rayZ * 0.05;
    // uSolid takes any surface the step passed through. Without it a long step jumps over a facade across the street.
    // It also has to ignore the floor the ray left, which a long step dips under at a low angle.
    if (rayZ > sceneZ && (uSolid ? min(zFrom, rayZ) : rayZ) - sceneZ < thickness && sceneZ > uViewCut
      && (!uSolid || dot(viewPos(uv0 + span * t, sceneZ) - P, N) > 0.06)) {
      float lo = tLast, hi = t;
      zHit = sceneZ;
      // Two more halvings for the wet street: a neon tube is thinner than what four leave, and breaks into columns that crawl.
      for (int b = 0; b < (uSolid ? 6 : 4); b++) {
        float m = (lo + hi) * 0.5;
        float rz = 1.0 / mix(iz0, iz1, m);
        float zm = textureLod(tDepth, min(uv0S + spanS * m, uEdge), 0.0).r;
        if (rz > zm) { hi = m; zHit = zm; } else lo = m;
      }
      hit = hi;
      break;
    }
    tLast = t;
    zFrom = rayZ;
  }
  if (hit < 0.0 || zHit > 2e4) return;
  vec2 uvHit = uv0 + span * hit;
  vec3 pHit = viewPos(uvHit, zHit);
  // Last frame's image, so the hit point has to be carried through last frame's camera.
  vec4 prev = uCurToPrev * vec4(pHit, 1.0);
  if (prev.w <= 1e-4) return;
  vec2 uvPrev = prev.xy / prev.w * 0.5 + 0.5;
  vec2 edge = min(uvPrev, 1.0 - uvPrev);
  float fade = smoothstep(0.0, 0.07, min(edge.x, edge.y));
  fade *= smoothstep(0.45, 0.05, R.z);
  if (!uSolid) fade *= 1.0 - smoothstep(0.75, 1.0, hit / max(tMax, 1e-3));
  // A ray that passed behind a thin lamp and not through it: fade it with the miss, or every tube leaves a solid block of light.
  else fade *= exp(-max(1.0 / mix(iz0, iz1, hit) - zHit, 0.0) * 3.2 / (0.5 + zHit * 0.05));
  outColor = vec4(min(texture(tPrev, min(uvPrev * uPrevScale, uPrevEdge)).rgb, vec3(24.0)), fade);
}`;

/**
 * Averages the 4x4 jitter of the march (steps of an odd number of rows meet every one of the four) and drags it out up and down, the way a wet
 * street smears a lamp. Without it a thin tube is hit by a ray here and there, which shows as loose white dots.
 */
const SMEAR = /* glsl */ `
uniform sampler2D tSsr;
uniform sampler2D tScene;
uniform vec2 uScale;
uniform vec2 uLast;
uniform int uStep;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = vec4(0.0);
  if (textureLod(tScene, vUv * uScale, 0.0).a > 0.98) return;
  ivec2 p = ivec2(gl_FragCoord.xy), last = ivec2(uLast);
  float total = 0.0;
  for (int y = -4; y <= 4; y++) {
    float w = 5.0 - abs(float(y));
    for (int x = -1; x <= 2; x++) {
      vec4 s = texelFetch(tSsr, clamp(p + ivec2(x, y * uStep + (x * uStep) / 4), ivec2(0), last), 0);
      outColor += vec4(s.rgb * s.a, s.a) * w;
      total += w;
    }
  }
  outColor = vec4(outColor.rgb / max(outColor.a, 1e-4), outColor.a / total);
}`;

export class Ssr {
  /** Smeared, wet reflections (`SceneLook.wet`). The other maps keep the plain march. */
  smear = false;
  private smearPass: FullscreenPass | null = null;
  private smeared: THREE.WebGLRenderTarget | null = null;
  private pass: FullscreenPass | null = null;
  private target!: THREE.WebGLRenderTarget;
  private width = 1;
  private height = 1;
  private readonly prevViewProj = new THREE.Matrix4();
  private readonly scale = new THREE.Vector2(1, 1);
  private readonly edge = new THREE.Vector2(1, 1);
  private readonly last = new THREE.Vector2(1, 1);
  /** The area of last frame's image, which a resolution step leaves different from this frame's. */
  private readonly prevScale = new THREE.Vector2(1, 1);
  private readonly prevEdge = new THREE.Vector2(1, 1);
  private readonly uSteps = { value: 24 };
  private readonly uInvSteps = { value: 1 / 24 };

  get texture(): THREE.Texture {
    return (this.smear && this.smeared ? this.smeared : this.target).texture;
  }

  configure(steps: number): void {
    const s = Math.max(1, Math.min(40, Math.round(steps)));
    this.uSteps.value = s;
    this.uInvSteps.value = 1 / s;
    if (!this.pass) {
      this.pass = new FullscreenPass(FRAG, {
        tDepth: { value: null }, tScene: { value: null }, tPrev: { value: null },
        uTexel: { value: new THREE.Vector2() }, uTanHalf: { value: new THREE.Vector2() },
        uCurToPrev: { value: new THREE.Matrix4() }, uViewCut: { value: 0.16 },
        uScale: { value: this.scale }, uEdge: { value: this.edge }, uPrevScale: { value: this.prevScale }, uPrevEdge: { value: this.prevEdge },
        uLast: { value: this.last }, uSteps: this.uSteps, uInvSteps: this.uInvSteps, uSolid: { value: false },
      });
    }
  }

  resize(fullWidth: number, fullHeight: number): void {
    this.target?.dispose();
    this.smeared?.dispose();
    this.smeared = null;
    this.target = new THREE.WebGLRenderTarget(fullWidth / 2, fullHeight / 2, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
  }

  /** `width` and `height` are the full-resolution area, always even. */
  setArea(width: number, height: number): void {
    this.width = width / 2;
    this.height = height / 2;
    this.target.viewport.set(0, 0, this.width, this.height);
    this.smeared?.viewport.copy(this.target.viewport);
    readArea(this.target, this.scale, this.edge);
    this.last.set(this.width - 1, this.height - 1);
  }

  render(renderer: THREE.WebGLRenderer, depth: THREE.Texture, scene: THREE.Texture, previous: THREE.Texture, camera: THREE.PerspectiveCamera, tanHalf: THREE.Vector2): void {
    const u = this.pass!.uniforms;
    u.uSolid!.value = this.smear;
    u.tDepth!.value = depth;
    u.tScene!.value = scene;
    u.tPrev!.value = previous;
    (u.uTexel!.value as THREE.Vector2).set(1 / this.width, 1 / this.height);
    (u.uTanHalf!.value as THREE.Vector2).copy(tanHalf);
    (u.uCurToPrev!.value as THREE.Matrix4).multiplyMatrices(this.prevViewProj, camera.matrixWorld);
    this.pass!.render(renderer, this.target);
    if (!this.smear) return;
    this.makeSmear();
    this.smearPass!.uniforms.tSsr!.value = this.target.texture;
    this.smearPass!.uniforms.tScene!.value = scene;
    // The same length on every screen, and odd.
    this.smearPass!.uniforms.uStep!.value = Math.round(this.last.y / 160) * 2 + 1;
    this.smearPass!.render(renderer, this.smeared!);
  }

  private makeSmear(): void {
    this.smearPass ??= new FullscreenPass(SMEAR, { tSsr: { value: null }, tScene: { value: null }, uScale: { value: this.scale }, uLast: { value: this.last }, uStep: { value: 3 } });
    this.smeared ??= this.target.clone();
  }

  /** Call after the frame's image is finished, so next frame can reproject into it. `image` is that frame's target. */
  endFrame(camera: THREE.PerspectiveCamera, image: THREE.WebGLRenderTarget): void {
    this.prevViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    readArea(image, this.prevScale, this.prevEdge);
  }

  async warm(renderer: THREE.WebGLRenderer): Promise<void> {
    if (!this.pass || !this.target) return;
    const keep = renderer.getRenderTarget();
    const jobs = [this.pass.compile(renderer, this.target)];
    if (this.smear) {
      this.makeSmear();
      jobs.push(this.smearPass!.compile(renderer, this.smeared!));
    }
    renderer.setRenderTarget(keep);
    await Promise.all(jobs);
  }

  dispose(): void {
    this.pass?.dispose();
    this.smearPass?.dispose();
    this.target?.dispose();
    this.smeared?.dispose();
  }
}

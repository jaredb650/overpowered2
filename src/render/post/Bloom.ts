import * as THREE from 'three';
import { FullscreenPass, readArea } from '../fullscreen';

const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform vec2 uScale;
uniform vec2 uEdge;
in vec2 vUv;
out vec4 outColor;
// 13-tap Call of Duty downsample: no box artefacts, so the halo stays round at every level.
void main() {
  vec2 base = vUv * uScale;
  vec2 t1 = uTexel;
  vec2 t2 = uTexel * 2.0;
  vec3 a = texture(tSrc, min(base + vec2(-t2.x, t2.y), uEdge)).rgb;
  vec3 b = texture(tSrc, min(base + vec2(0.0, t2.y), uEdge)).rgb;
  vec3 c = texture(tSrc, min(base + t2, uEdge)).rgb;
  vec3 d = texture(tSrc, min(base + vec2(-t2.x, 0.0), uEdge)).rgb;
  vec3 e = texture(tSrc, min(base, uEdge)).rgb;
  vec3 f = texture(tSrc, min(base + vec2(t2.x, 0.0), uEdge)).rgb;
  vec3 g = texture(tSrc, min(base - t2, uEdge)).rgb;
  vec3 h = texture(tSrc, min(base + vec2(0.0, -t2.y), uEdge)).rgb;
  vec3 i = texture(tSrc, min(base + vec2(t2.x, -t2.y), uEdge)).rgb;
  vec3 j = texture(tSrc, min(base + vec2(-t1.x, t1.y), uEdge)).rgb;
  vec3 k = texture(tSrc, min(base + t1, uEdge)).rgb;
  vec3 l = texture(tSrc, min(base - t1, uEdge)).rgb;
  vec3 m = texture(tSrc, min(base + vec2(t1.x, -t1.y), uEdge)).rgb;
  outColor = vec4(e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125, 1.0);
}`;

/**
 * First level: four bilinear taps, each already averaging a 2x2 block of the full-resolution image.
 * This pass is by far the most bandwidth in the chain. Weighting each block by inverse brightness
 * (Karis) stops a single sub-pixel spark from pumping the pyramid and flickering.
 */
const PREFILTER = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
uniform vec2 uScale;
uniform vec2 uEdge;
in vec2 vUv;
out vec4 outColor;
float karis(vec3 c) { return 1.0 / (1.0 + max(c.r, max(c.g, c.b))); }
// Soft-knee threshold: anything under the threshold contributes nothing, so only hot pixels glow.
vec3 hot(vec3 c) {
  float peak = max(c.r, max(c.g, c.b));
  float soft = clamp(peak - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  return c * (max(soft, peak - uThreshold) / max(peak, 1e-4));
}
void main() {
  vec2 base = vUv * uScale;
  vec3 a = min(texture(tSrc, min(base - uTexel, uEdge)).rgb, vec3(64000.0));
  vec3 b = min(texture(tSrc, min(base + vec2(uTexel.x, -uTexel.y), uEdge)).rgb, vec3(64000.0));
  vec3 c = min(texture(tSrc, min(base + vec2(-uTexel.x, uTexel.y), uEdge)).rgb, vec3(64000.0));
  vec3 d = min(texture(tSrc, min(base + uTexel, uEdge)).rgb, vec3(64000.0));
  float wa = karis(a), wb = karis(b), wc = karis(c), wd = karis(d);
  outColor = vec4(hot((a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd)), 1.0);
}`;

const UP = /* glsl */ `
uniform sampler2D tLow;
uniform vec2 uTexel;
uniform float uWeight;
uniform vec2 uLowScale;
uniform vec2 uLowEdge;
in vec2 vUv;
out vec4 outColor;
// Four bilinear taps over the lower level, hardware-added into the higher level in-place.
void main() {
  vec2 base = vUv * uLowScale;
  vec2 o = uTexel * 0.707;
  vec3 s = texture(tLow, min(base - o, uLowEdge)).rgb
    + texture(tLow, min(base + vec2(o.x, -o.y), uLowEdge)).rgb
    + texture(tLow, min(base + vec2(-o.x, o.y), uLowEdge)).rgb
    + texture(tLow, min(base + o, uLowEdge)).rgb;
  outColor = vec4(s * (uWeight * 0.25), 1.0);
}`;

/** Physically shaped bloom pyramid. Output is half resolution, and the final pass samples it bilinearly. */
export class Bloom {
  private down: THREE.WebGLRenderTarget[] = [];
  private levelScale: THREE.Vector2[] = [];
  private levelEdge: THREE.Vector2[] = [];
  private levelTexel: THREE.Vector2[] = [];
  private readonly first = new FullscreenPass(PREFILTER, {
    tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.1 }, uKnee: { value: 0.55 },
    uScale: { value: new THREE.Vector2(1, 1) }, uEdge: { value: new THREE.Vector2(1, 1) },
  });
  private readonly downPass = new FullscreenPass(DOWN, {
    tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uScale: { value: new THREE.Vector2(1, 1) }, uEdge: { value: new THREE.Vector2(1, 1) },
  });
  private readonly upPass = new FullscreenPass(UP, {
    tLow: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 },
    uLowScale: { value: new THREE.Vector2(1, 1) }, uLowEdge: { value: new THREE.Vector2(1, 1) },
  });
  levels = 6;

  constructor() {
    // Accumulate upsample directly into down[i] via hardware additive blend, halving bloom VRAM and removing tHigh fetches.
    const m = this.upPass.material;
    m.transparent = true;
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
  }

  /** The finished bloom, for reading with `readArea`. */
  get outputTarget(): THREE.WebGLRenderTarget {
    return this.down[0]!;
  }

  get output(): THREE.Texture {
    return this.outputTarget.texture;
  }

  resize(width: number, height: number, levels: number): void {
    for (const t of this.down) t.dispose();
    this.down = [];
    this.levelScale = [];
    this.levelEdge = [];
    this.levelTexel = [];
    this.levels = levels;
    let w = width;
    let h = height;
    for (let i = 0; i < levels; i++) {
      w = Math.max(2, Math.ceil(w / 2));
      h = Math.max(2, Math.ceil(h / 2));
      // Packed float halves the bandwidth of every level, and bloom never needs alpha or 16-bit precision.
      const options = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
      this.down.push(new THREE.WebGLRenderTarget(w, h, options));
      this.levelScale.push(new THREE.Vector2(1, 1));
      this.levelEdge.push(new THREE.Vector2(1, 1));
      this.levelTexel.push(new THREE.Vector2(1 / w, 1 / h));
    }
  }

  setArea(width: number, height: number): void {
    let w = width;
    let h = height;
    for (let i = 0; i < this.levels; i++) {
      w = Math.max(2, Math.ceil(w / 2));
      h = Math.max(2, Math.ceil(h / 2));
      const rt = this.down[i]!;
      rt.viewport.set(0, 0, w, h);
      readArea(rt, this.levelScale[i]!, this.levelEdge[i]!);
    }
  }

  render(renderer: THREE.WebGLRenderer, src: THREE.WebGLRenderTarget): void {
    const f = this.first.uniforms;
    f.tSrc!.value = src.texture;
    (f.uTexel!.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
    readArea(src, f.uScale!.value as THREE.Vector2, f.uEdge!.value as THREE.Vector2);
    this.first.render(renderer, this.down[0]!);
    const d = this.downPass.uniforms;
    for (let i = 1; i < this.levels; i++) {
      const prev = this.down[i - 1]!;
      d.tSrc!.value = prev.texture;
      (d.uTexel!.value as THREE.Vector2).copy(this.levelTexel[i - 1]!);
      (d.uScale!.value as THREE.Vector2).copy(this.levelScale[i - 1]!);
      (d.uEdge!.value as THREE.Vector2).copy(this.levelEdge[i - 1]!);
      this.downPass.render(renderer, this.down[i]!);
    }
    const u = this.upPass.uniforms;
    for (let i = this.levels - 2; i >= 0; i--) {
      const low = this.down[i + 1]!;
      u.tLow!.value = low.texture;
      (u.uTexel!.value as THREE.Vector2).copy(this.levelTexel[i + 1]!);
      (u.uLowScale!.value as THREE.Vector2).copy(this.levelScale[i + 1]!);
      (u.uLowEdge!.value as THREE.Vector2).copy(this.levelEdge[i + 1]!);
      // Lower levels carry the wide halo. Weights over 1 fatten it without raising the core.
      u.uWeight!.value = 1.0 + i * 0.06;
      this.upPass.render(renderer, this.down[i]!, true);
    }
  }

  async warm(renderer: THREE.WebGLRenderer): Promise<void> {
    const target = this.down[0];
    if (!target) return;
    const keep = renderer.getRenderTarget();
    const jobs = [
      this.first.compile(renderer, target),
      this.downPass.compile(renderer, this.down[1] ?? target),
      this.upPass.compile(renderer, target),
    ];
    renderer.setRenderTarget(keep);
    await Promise.all(jobs);
  }

  dispose(): void {
    for (const t of this.down) t.dispose();
    this.first.dispose();
    this.downPass.dispose();
    this.upPass.dispose();
  }
}

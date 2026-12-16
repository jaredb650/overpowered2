import * as THREE from 'three';
import { CONTACT_FRAGMENT } from '../contactVisibility';
import { COMMON_VERT, OUTPUT_FRAG, SOFT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { quad } from '../gpu/shapes';
import { ORDER, type FxUniforms, type Rgb } from './shared';

/**
 * Everything soft: smoke, dust, mist and fire, in one draw call through premultiplied blending.
 * Spawn order is the sort order, so a recipe layers by emitting back to front.
 *
 * These do not fade. Each sprite thresholds the atlas density and the threshold climbs with age, so
 * a puff is eaten away from its outline inward. That keeps a hard silhouette on a soft class and is
 * the same "exit by shrinking" the chips do. A low `soft` gives flat cel-shaded fire, a high one mist.
 *
 *   aP  origin xyz, birth      aV  velocity xyz, life
 *   aC  HDR colour rgb, alpha  aF  start size, end size, drag, buoyancy
 *   aR  rotation, spin, edge softness, mode (see SmokeMode)
 */
const ATTRS = ['aP', 'aV', 'aC', 'aF', 'aR'] as const;

const VERT = /* glsl */ `
attribute vec4 aP;
attribute vec4 aV;
attribute vec4 aC;
attribute vec4 aF;
attribute vec4 aR;
varying vec4 vColor;
varying vec2 vUv;
varying vec2 vCell;
varying vec2 vRot;
varying vec3 vErode;
varying float vViewZ;
${COMMON_VERT}

void main() {
  float age = uTime - aP.w;
  float life = aV.w;
  if (age < 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float k = age / life;
  vec3 vel;
  vec3 pos = dragged(aP.xyz, aV.xyz, vec3(0.0, aF.w, 0.0), aF.z, age, vel);

  // Fast at first, then settled: no attack time, the sprite is already big on frame one.
  float inv = 1.0 - k;
  float size = mix(aF.x, aF.y, 1.0 - inv * inv * inv);

  float rot = aR.x + aR.y * age;
  float c = cos(rot), s = sin(rot);
  vec2 corner = position.xy;
  vec2 q = vec2(corner.x * c - corner.y * s, corner.x * s + corner.y * c) * size;

  bool flame = aR.w == 3.0;
  bool vapour = aR.w == 5.0;
  if (vapour) {
    // A narrow rising column opening out as it cools. Rotate the
    // turbulence inside the column, leaving its axis upright.
    q = corner * size * vec2(0.42 + 0.17 * k, 1.06);
    q.x += q.y * 0.17 * s;
  }
  if (flame) {
    // Fast fire pulls into tongues along its motion instead of flying as round balls.
    vec3 moving = mat3(viewMatrix) * vel;
    float across = length(moving.xy);
    if (across > 1.0) {
      vec2 along = moving.xy / across;
      q += along * dot(q, along) * min(across * 0.07, 1.3);
    }
  }

  vec4 view = viewMatrix * vec4(pos, 1.0);
  // Fades as the camera enters it: clip invisible close-up quads in the vertex shader to save fillrate.
  float near = vapour ? smoothstep(0.13, 0.54, -view.z) : clamp((-view.z - 0.4) / 1.6, 0.0, 1.0);
  float alpha = aC.a * near;
  if (vapour) alpha *= 1.0 - k * 0.75;
  if (near <= 0.004 || alpha <= 0.004) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  view.xy += q;
  vViewZ = view.z;
  gl_Position = projectionMatrix * view;

  // Fire takes the torn row of the atlas, everything else the billows.
  float column = floor(hash11(aR.x * 0.73 + aP.w) * 2.0);
  vCell = vec2(column, flame ? 1.0 : 0.0) * 0.5;
  vUv = (corner * 0.5 + 0.5);
  vRot = vec2(c, s);
  // Eases in slowly so the body holds, then collapses at the end of life.
  vErode = vec3(mix(0.03, 1.0, k * k * (0.45 + 0.55 * k)), aR.z, aR.w);
  // Slight per-sprite value shift, so overlapping lobes separate instead of merging into one cut-out.
  float vary = flame ? 0.9 + 0.2 * hash11(aR.x * 1.31) : 1.0;
  // Fade the warm spill from the fireball as the smoke rolls away.
  vec3 tint = aC.rgb * vary;
  if (aR.w == 4.0) {
    float heat = 1.0 - smoothstep(0.035, 0.38, age);
    tint += vec3(1.10, 0.31, 0.052) * heat * heat;
  }
  vColor = vec4(applyFog(tint, -view.z), alpha);
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec4 vColor;
varying vec2 vUv;
varying vec2 vCell;
varying vec2 vRot;
varying vec3 vErode;
varying float vViewZ;
${SOFT_FRAG}
#define OP2_CONTACT_VIEW
${CONTACT_FRAGMENT}

void main() {
  float thr = vErode.x;
  vec3 col = vColor.rgb;
  bool isGlow = vErode.z > 1.5 && vErode.z < 2.5;
  float a;
  // A glow is the one round thing here: skip the atlas texture fetch entirely.
  if (isGlow) {
    float r = max(1.0 - length(vUv * 2.0 - 1.0), 0.0);
    a = r * r * (1.0 - thr);
    if (a <= 0.004) discard;
  } else {
    // Half a texel inset keeps the bilinear footprint inside the cell.
    vec2 st = vUv;
    if (vErode.z > 4.5) {
      float curl = sin(8.0 * st.y + 6.8 * vRot.x + 6.0 * thr);
      st.x += curl * 0.121;
      st.y += (st.x - 0.5) * vRot.y * 0.38;
      if (any(lessThan(st, vec2(0.0))) || any(greaterThan(st, vec2(1.0)))) discard;
    }
    vec2 uv = vCell + (0.004 + st * 0.492);
    vec4 t = texture2D(uAtlas, uv);
    float density = t.r + (t.a - 0.5) * 0.1 * (1.0 - t.r);
    a = smoothstep(thr, thr + vErode.y, density);
    if (a <= 0.004) discard;
    if (vErode.z < 0.5 || vErode.z > 3.5) {
      vec2 slope = (t.gb - 0.5) * 2.0;
      vec2 world = vec2(slope.x * vRot.x - slope.y * vRot.y, slope.x * vRot.y + slope.y * vRot.x);
      // Overhead light on billows with a lifted ambient floor so shaded undersides stay grey under pbrNeutral.
      float lit = clamp(0.95 - world.y * 0.55 + world.x * 0.18, 0.72, 1.35);
      col *= lit;
    } else if (vErode.z > 2.5) {
      // Cel-painted heat: each lobe has flat bands that step toward yellow at its core. The bands are
      // in space, not time, so this is still no colour over life, and the core is what drives the bloom.
      float aa = fwidth(density) * 1.2 + 0.004;
      float band1 = smoothstep(thr + 0.2 - aa, thr + 0.2 + aa, density);
      float band2 = smoothstep(thr + 0.46 - aa, thr + 0.46 + aa, density);
      float top = max(col.r, col.b);
      col.g = min(col.g + abs(col.r - col.b) * (0.22 * band1 + 0.5 * band2), top * 0.85);
      // A dark torn edge and hot ridges separate overlapping tongues, in the same atlas fetch.
      float ridge = (t.g - 0.5) * vRot.y + (t.b - 0.5) * vRot.x;
      col *= 0.68 + 0.36 * band1 + 0.62 * band2 - 0.35 * ridge + (t.a - 0.5) * 0.22;
    }
  }

  a *= vColor.a * softFade(vViewZ, vErode.z > 4.5 ? 0.041 : 0.5);
  #ifdef OP2_FRESH_CONTACT
    // Only the first-person wisp. Smoke in the world still blocks the view.
    if (vErode.z < -0.5) {
      float open = op2Parting();
      float veil = 1.0 - open;
      a *= uContactBurst ? mix(0.018, 1.0, veil * veil * veil * veil) : 1.0 - 0.93 * open;
    }
  #endif
  gl_FragColor = vec4(col * a, isGlow ? 0.0 : a);
  ${OUTPUT_FRAG}
}
`;

export enum SmokeMode {
  /** Lit billows in front of the player. */
  ViewWisp = -1,
  /** Billows lit from above. Smoke and dust. */
  Lit = 0,
  /** One unlit colour. Mist. */
  Flat = 1,
  /** Additive. Hand-made bloom that stays saturated. */
  Glow = 2,
  /** Torn outline with hot cel bands. Everything that burns. */
  Fire = 3,
  /** Dust rolling off a hot front, briefly lit from inside. */
  Backlit = 4,
  /** Small, short-lived vents rising directly off a hot seam. */
  Vapour = 5,
}

export class SmokeLayer {
  readonly ring: InstanceRing;
  readonly material: THREE.ShaderMaterial;

  private birth = 0;
  private life = 1;
  private cr = 0.1;
  private cg = 0.1;
  private cb = 0.1;
  private ca = 1;
  private s0 = 1;
  private s1 = 2;
  private drag = 1;
  private buoyancy = 0;
  private soft = 0.08;
  private mode = 0;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, atlas: THREE.Texture, cap = 2000) {
    this.ring = new InstanceRing(quad(), cap, ATTRS, false, true);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...uniforms, uAtlas: { value: atlas } },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(this.ring.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = ORDER.smoke;
    mesh.name = 'fx.smoke';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  /** Called once the renderer publishes a depth texture. */
  enableSoftDepth(): void {
    if (this.material.defines!.SOFT_DEPTH) return;
    this.material.defines!.SOFT_DEPTH = 1;
    this.material.needsUpdate = true;
  }

  begin(
    color: Rgb, alpha: number, birth: number, life: number, size0: number, size1: number,
    drag: number, buoyancy: number, soft: number, mode: SmokeMode,
  ): this {
    this.cr = color.r;
    this.cg = color.g;
    this.cb = color.b;
    this.ca = alpha;
    this.birth = birth;
    this.life = life;
    this.s0 = size0;
    this.s1 = size1;
    this.drag = drag;
    this.buoyancy = buoyancy;
    this.soft = soft;
    this.mode = mode;
    return this;
  }

  setLife(life: number): void {
    this.life = life;
  }

  setSize(size0: number, size1: number): void {
    this.s0 = size0;
    this.s1 = size1;
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, spin = 0, rotation?: number): void {
    const ring = this.ring;
    const d = ring.data;
    const o = ring.alloc(this.birth + this.life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = this.birth;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = this.life;
    d[o + 8] = this.cr;
    d[o + 9] = this.cg;
    d[o + 10] = this.cb;
    d[o + 11] = this.ca;
    d[o + 12] = this.s0;
    d[o + 13] = this.s1;
    d[o + 14] = this.drag;
    d[o + 15] = this.buoyancy;
    d[o + 16] = rotation ?? Math.random() * 6.2832;
    d[o + 17] = spin;
    d[o + 18] = this.soft;
    d[o + 19] = this.mode;
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}

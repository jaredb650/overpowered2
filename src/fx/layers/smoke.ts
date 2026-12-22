import { Fallout } from '../../progression/callins/nukeBands';
import * as THREE from 'three';
import { CONTACT_FRAGMENT } from '../contactVisibility';
import { INCANDESCENCE } from '../gpu/combustion';
import { COMMON_VERT, OUTPUT_FRAG, SOFT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { quad } from '../gpu/shapes';
import { ORDER, type FxUniforms, type Rgb } from './shared';

/**
 * Everything soft: smoke, dust, mist and fire, in one draw call through premultiplied blending.
 * Spawn order is the sort order, so a recipe layers by emitting back to front.
 *
 * Smoke erodes from the outline in. Fire pulls its shape and its temperature from two
 * moving samples of the same atlas, with different profiles for bursts, jets and rising flames.
 *
 *   aP  origin xyz, birth      aV  velocity xyz, life
 *   aC  HDR colour rgb, alpha  aF  start size, end size, drag, buoyancy
 *   aR  rotation, spin, edge softness, mode (see SmokeMode)
 *
 * vErode carries threshold, softness, mode, unused for the original puffs.
 * For combustion it carries normalised age, flash intensity, mode and fog.
 */
const ATTRS = ['aP', 'aV', 'aC', 'aF', 'aR', 'aBlast'] as const;

export enum SmokeMode {
  ViewWisp = -1, // First-person smoke thins briefly over a fresh contact
  Lit = 0,
  Flat = 1,
  Glow = 2,
  Fire = 3,     // Expanding fireball
  Backlit = 4,  // Dust lit from inside
  Vapour = 5,   // Narrow vents from hot seams, using the billow atlas
  Flame = 6,    // Rising from a burning surface
  Jet = 7,      // Follows its velocity
  Energy = 8,   // Uses the recipe's own spectrum
  Soot = 9,     // Turbulent smoke or dust without a flash
  Wisp = 10,    // A thin thread close to the eye
}

const VERT = /* glsl */ `
attribute vec4 aP;
attribute vec4 aV;
attribute vec4 aC;
attribute vec4 aF;
attribute vec4 aR;
attribute vec4 aBlast;
varying vec4 vColor;
varying vec2 vUv;
varying vec2 vCell;
varying vec2 vRot;
varying vec4 vErode;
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
  bool wisp = aR.w == ${SmokeMode.Wisp}.0;
  float size = mix(aF.x, aF.y, wisp ? k * (0.52 + 0.48 * k) : 1.0 - inv * inv * inv);
  if (aBlast.w > 0.) {
    float scale = mix(.15, 1., smoothstep(${Fallout.growFrom}, ${Fallout.growTo}, uTime - (aBlast.w - 1.)));
    pos = mix(aBlast.xyz, pos, scale);
    size *= scale;
  }
  if (wisp) {
    // Neighbouring samples share a phase. Separate their paths slowly as they rise.
    float phase = aR.x + age * 3.3;
    pos.xz += age * vec2(0.052 * sin(phase), 0.043 * cos(phase * 0.83));
  }

  float rot = aR.x + aR.y * age;
  float c = cos(rot), s = sin(rot);
  vec2 corner = position.xy;
  vec2 q = vec2(corner.x * c - corner.y * s, corner.x * s + corner.y * c) * size;

  bool rooted = aR.w == ${SmokeMode.Flame}.0;
  bool jet = aR.w == ${SmokeMode.Jet}.0;
  bool vapour = aR.w == ${SmokeMode.Vapour}.0;
  if (vapour) {
    // A narrow rising column opening out as it cools. Rotate the
    // turbulence inside the column, leaving its axis upright.
    q = corner * size * vec2(0.42 + 0.17 * k, 1.06);
    q.x += q.y * 0.17 * s;
  } else if (rooted || jet) {
    // Project the rise into the camera plane. Looking down into fire foreshortens the tip.
    vec2 motion = (mat3(viewMatrix) * (rooted ? vec3(0.0, 1.0, 0.0) : vel)).xy;
    float speed = length(motion);
    vec2 along = speed > 0.001 ? motion / speed : vec2(0.0, 1.0);
    vec2 side = vec2(along.y, -along.x);
    float stretch = rooted ? 0.67 + 0.45 * speed : 1.0 + min(1.45, speed * 0.07);
    float lean = rooted ? 0.14 * s * (corner.y + 0.72) : 0.0;
    q = (side * (corner.x + lean) + along * corner.y * stretch) * size;
    if (rooted) {
      // Hold the foot on the source while the flame grows, then let the tip lift free.
      pos.y = mix(aP.y, pos.y, k * k * k) + size * 0.61;
    }
  } else if (aR.w == ${SmokeMode.Fire}.0 || aR.w == ${SmokeMode.Energy}.0) {
    vec2 motion = (mat3(viewMatrix) * vel).xy;
    float speed = length(motion);
    vec2 along = motion / max(speed, 0.001);
    q += along * dot(q, along) * min(speed * 0.045, 0.55);
  }

  vec4 view = viewMatrix * vec4(pos, 1.0);
  // Fades as the camera enters it: clip invisible close-up quads in the vertex shader to save fillrate.
  float near = vapour ? smoothstep(0.13, 0.54, -view.z) : clamp((-view.z - 0.4) / 1.6, 0.0, 1.0);
  if (wisp) near = smoothstep(0.10, 0.36, -view.z);
  float alpha = aC.a * near;
  if (vapour) alpha *= 1.0 - k * 0.75;
  if (near <= 0.004 || alpha <= 0.004) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  view.xy += q;
  vViewZ = view.z;
  gl_Position = projectionMatrix * view;

  vUv = corner * 0.5 + 0.5;
  vRot = vec2(c, s);
  float seed = hash11(aR.x * 0.73 + aP.w);
  if (!vapour && aR.w >= ${SmokeMode.Fire}.0) {
    // Sample centres leave room for both scroll and distortion within the lower half.
    vCell = vec2(0.29 + 0.42 * seed, 0.75);
    float flash = 1.0 - smoothstep(0.035, 0.46, age);
    float fog = (1.0 - exp(-uFogDensity * uFogDensity * view.z * view.z)) * uFogAmount;
    vErode = vec4(k, flash * flash, aR.w, fog);
    vColor = vec4(aC.rgb, alpha);
  } else {
    vCell = vec2(floor(seed * 2.0) * 0.5, 0.0);
    float threshold = mix(0.03, 1.0, k * k * (0.45 + 0.55 * k));
    vErode = vec4(threshold, aR.z, aR.w, 0.0);
    vColor = vec4(applyFog(aC.rgb, -view.z), alpha);
  }
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uFogColor;
varying vec4 vColor;
varying vec2 vUv;
varying vec2 vCell;
varying vec2 vRot;
varying vec4 vErode;
varying float vViewZ;
${SOFT_FRAG}
#define OP2_CONTACT_VIEW
${CONTACT_FRAGMENT}
${INCANDESCENCE}

vec4 combustion(vec2 p) {
  float k = vErode.x;
  float mode = floor(vErode.z + 0.5);
  bool rooted = mode == ${SmokeMode.Flame}.0;
  bool tongue = rooted || mode == ${SmokeMode.Jet}.0;
  bool wisp = mode == ${SmokeMode.Wisp}.0;
  bool smoke = mode == ${SmokeMode.Backlit}.0 || mode == ${SmokeMode.Soot}.0;
  float r2 = dot(p, p);
  if (!tongue && r2 > 1.0) discard;

  // Broad rolls carry smaller folds upward. The second field moves through the first
  // so the surface turns over even when its particle is at rest.
  float t = k - 0.5;
  vec2 scroll = tongue ? vec2(0.02 * vRot.x, -0.26) : vec2(vRot.y, -vRot.x) * 0.09;
  vec2 scale = tongue ? vec2(0.20, 0.085) : vec2(0.155);
  vec4 flow = texture2D(uAtlas, vCell + p * scale + t * scroll) - 0.5;
  vec2 eddy = vec2(1.0 - vCell.x, vCell.y) + flow.rg * 0.10;
  vec4 fold = texture2D(uAtlas, eddy + p * vec2(-0.2, 0.13) + t * scroll * 0.48) - 0.5;
  float n = flow.b * 0.78 + fold.b * 0.58 + fold.a * 0.27;
  float ridge = 0.20 - abs(flow.a + 0.55 * fold.g);
  float erosion = k * k * (0.38 + 0.62 * k);
  vec3 c;
  float a;
  if (wisp) {
    float radius = length(p + flow.rg * (0.25 + k * 0.44));
    a = (1.0 - smoothstep(0.04, 0.94, radius)) * (0.77 + 0.76 * n);
    a *= (1.0 - smoothstep(0.66, 1.0, r2)) * (1.0 - k) * (1.0 - k);
    c = vColor.rgb * (0.86 + 0.36 * n);
  } else if (tongue) {
    float h = p.y * 0.5 + 0.5;
    float x = abs(p.x + flow.r * (0.2 + 0.6 * h) + fold.r * 0.19);
    float body = 1.02 - x * (0.89 + 0.62 * h) - h * (rooted ? 1.14 : 0.86);
    body -= max(0.0, 0.24 - h) * (rooted ? 1.7 : 3.1);
    float fuel = body + n * (0.9 + 1.48 * h) + ridge * 0.21 - 0.62 * erosion;
    float edge = max(abs(p.x), abs(p.y));
    a = smoothstep(0.025, 0.35, fuel) * (1.0 - smoothstep(0.69, 1.0, edge));
    float heat = fuel * 0.94 + 0.48 * ridge + 0.19 * min(vColor.g, 1.5) - 0.10 * k;
    c = incandescence(heat);
  } else {
    float mass = 0.74 - r2 + 0.91 * n + flow.r * 0.42 - erosion * 0.83;
    a = smoothstep(0.0, smoke ? 0.58 : 0.31, mass) * (1.0 - smoothstep(0.74, 1.0, r2));
    float up = dot(p, vRot.yx);
    if (smoke) {
      float lit = 0.65 + 0.32 * up + 0.82 * n + 0.39 * flow.g;
      c = vColor.rgb * max(0.2, lit);
      if (mode == ${SmokeMode.Backlit}.0) {
        c += vec3(2.20, 0.65, 0.071) * vErode.y * max(0.0, 0.74 - up + ridge - n);
      }
    } else {
      float heat = 0.86 - 0.50 * r2 + n * 1.2 + ridge * 0.72 - 0.61 * k - 0.18 * up;
      if (mode == ${SmokeMode.Energy}.0) {
        c = vColor.rgb * (0.32 + 1.75 * smoothstep(0.0, 0.82, heat));
        c += vec3(0.75) * smoothstep(0.73, 1.05, heat);
      } else {
        // Cooler pockets roll across the face. Light survives in the creases as the shell cools.
        float pocket = smoothstep(-0.21, 0.16, flow.g - fold.r * 0.7 + flow.a * 0.46);
        heat += min(0.54, 0.94 * vColor.g) + 0.23 * ridge - pocket * (0.25 + 0.43 * k);
        heat += 0.23 * fold.a + 0.13;
        vec3 soot = vec3(0.076, 0.063, 0.057) * (1.0 + 0.55 * up + n);
        c = mix(soot, incandescence(heat), smoothstep(-0.11, 0.20, heat));
      }
    }
  }
  if (a <= 0.004) discard;
  return vec4(mix(c, uFogColor, vErode.w), a * (1.0 - smoothstep(0.8, 1.0, k)));
}

void main() {
  float thr = vErode.x;
  vec3 col = vColor.rgb;
  bool vapour = abs(vErode.z - ${SmokeMode.Vapour}.0) < 0.5;
  bool isGlow = vErode.z > 1.5 && vErode.z < 2.5;
  float a;
  // A glow is the one round thing here: skip the atlas texture fetch entirely.
  if (isGlow) {
    float r = max(1.0 - length(vUv * 2.0 - 1.0), 0.0);
    a = r * r * (1.0 - thr);
    if (a <= 0.004) discard;
  } else if (!vapour && vErode.z > 2.5) {
    vec4 gas = combustion(vUv * 2.0 - 1.0);
    col = gas.rgb;
    a = gas.a;
  } else {
    // Half a texel inset keeps the bilinear footprint inside the cell.
    vec2 st = vUv;
    if (vapour) {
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
    if (vapour || vErode.z < 0.5) {
      vec2 slope = (t.gb - 0.5) * 2.0;
      vec2 world = vec2(slope.x * vRot.x - slope.y * vRot.y, slope.x * vRot.y + slope.y * vRot.x);
      // Overhead light on billows with a lifted ambient floor so shaded undersides stay grey under pbrNeutral.
      float lit = clamp(0.95 - world.y * 0.55 + world.x * 0.18, 0.72, 1.35);
      col *= lit;
    }
  }

  a *= vColor.a * softFade(vViewZ, vapour ? 0.041 : 0.5);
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

export class SmokeLayer {
  /** Per-puff birth and centre, so simultaneous call-ins can grow independently. */
  readonly blast = new THREE.Vector4(0, 0, 0, 0);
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
    this.blast.toArray(d, o + 20);
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}

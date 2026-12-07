import * as THREE from 'three';
import { COMMON_VERT, OUTPUT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { ORDER, type FxUniforms, type Rgb } from './shared';

/**
 * Thin solid annuli. The first game's 30mm pulses are octagons that accelerate outward and tint
 * toward white in their last frames; the round variant is for ground shock fronts and pads.
 *
 *   aP  centre xyz, birth    aN  normal xyz, life
 *   aC  HDR colour rgb, alpha
 *   aS  final radius, band (fraction of radius), curve (0 original accelerating, 1 ease-out;
 *       when aS.z < 0 and aS.w >= 0: held-ring mode where -aS.z is ease-out expand time in seconds, then holds at full
 *       radius and fades smoothly over the rest of life), white tint
 *       (when aS.w < 0: soft sonic mode where -aS.w is start radius fraction, smooth quadratic fade, Gaussian band)
 */
const ATTRS = ['aP', 'aN', 'aC', 'aS'] as const;

const VERT = /* glsl */ `
attribute vec4 aP;
attribute vec4 aN;
attribute vec4 aC;
attribute vec4 aS;
varying vec3 vColor;
varying float vAcross;
varying float vSoft;
${COMMON_VERT}

void main() {
  float age = uTime - aP.w;
  float life = aN.w;
  if (age < 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float k = age / life;
  float accel = pow(1.0 + k * 25.0, 1.5) / 132.6;
  float inv = 1.0 - k;
  float ease = 1.0 - inv * inv * inv;
  bool soft = aS.w < 0.0;
  bool held = !soft && aS.z < 0.0;
  float expand = held ? -aS.z : 0.0;
  float effExpand = expand <= 0.001 ? 0.0 : expand;
  float ge = held ? (effExpand <= 0.0 ? 1.0 : clamp(age / effExpand, 0.0, 1.0)) : k;
  float invE = 1.0 - ge;
  float easeHeld = 1.0 - invE * invE * invE;
  float r = soft
    ? aS.x * mix(-aS.w, 1.0, ease)
    : held
      ? aS.x * easeHeld
      : aS.x * mix(accel, ease, aS.z);

  vec3 n = aN.xyz;
  vec3 ref = abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 u = normalize(cross(ref, n));
  vec3 v = cross(n, u);

  float depth = max(-(viewMatrix * vec4(aP.xyz, 1.0)).z, 0.05);
  float band = max(r * aS.y, uPixelWorld * depth * 1.3);
  // position.xy is the unit direction, position.z is 0 for the outer edge and 1 for the inner.
  float radius = r - band * position.z;
  vec3 world = aP.xyz + (u * position.x + v * position.y) * radius;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

  vAcross = position.z;
  vSoft = soft ? 1.0 : 0.0;
  if (soft) {
    // Faint sonic pulse: smooth quadratic fade, no whiten/bloom spike.
    float fade = inv * inv;
    vColor = aC.rgb * aC.a * fade;
  } else if (held) {
    // Expands at full strength over effExpand, then holds at full radius while fading smoothly over the remaining life.
    float hk = clamp((age - effExpand) / max(life - effExpand, 0.001), 0.0, 1.0);
    float fade = 1.0 - hk * hk * (3.0 - 2.0 * hk);
    vec3 c = mix(aC.rgb, vec3(max(aC.r, max(aC.g, aC.b))), ge * aS.w);
    vColor = c * aC.a * fade;
  } else {
    // Holds full strength for 80% of life, then pops off, as the original did.
    float fade = clamp((1.0 - k) / 0.2, 0.0, 1.0);
    vec3 c = mix(aC.rgb, vec3(max(aC.r, max(aC.g, aC.b))), k * aS.w);
    vColor = c * aC.a * fade;
  }
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAcross;
varying float vSoft;
void main() {
  vec3 col = vColor;
  if (vSoft > 0.5) {
    float u = vAcross * 2.0 - 1.0;
    col *= exp(-u * u * 4.5);
  }
  gl_FragColor = vec4(col, 0.0);
  ${OUTPUT_FRAG}
}
`;

function annulus(segments: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2 + Math.PI / segments;
    const x = Math.cos(a);
    const y = Math.sin(a);
    pos.push(x, y, 0, x, y, 1);
    const n = (i + 1) % segments;
    idx.push(i * 2, n * 2, i * 2 + 1, i * 2 + 1, n * 2, n * 2 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export class RingLayer {
  readonly ring: InstanceRing;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, segments: number, cap: number, name: string) {
    this.ring = new InstanceRing(annulus(segments), cap, ATTRS, true);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...uniforms },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(this.ring.geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = ORDER.rings;
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  add(
    x: number, y: number, z: number, nx: number, ny: number, nz: number, color: Rgb, alpha: number,
    birth: number, life: number, radius: number, band = 0.1, curve = 0, whiten = 1,
  ): void {
    const d = this.ring.data;
    const o = this.ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = nx;
    d[o + 5] = ny;
    d[o + 6] = nz;
    d[o + 7] = life;
    d[o + 8] = color.r;
    d[o + 9] = color.g;
    d[o + 10] = color.b;
    d[o + 11] = alpha;
    d[o + 12] = radius;
    d[o + 13] = band;
    d[o + 14] = curve;
    d[o + 15] = whiten;
  }

  /**
   * Shortens every live ring tagged with `tag` so it fades smoothly to 0 over `fadeDuration` seconds from `now`,
   * preserving its current radius and brightness with no pop. Never prolongs a ring past its current death time.
   */
  fadeTag(tag: number, now: number, fadeDuration: number): number {
    if (tag <= 0) return 0;
    const dur = Math.max(fadeDuration, 0.001);
    const d = this.ring.data;
    const deaths = this.ring.deaths;
    return this.ring.forEachTag(tag, (slot, o) => {
      const death = deaths[slot]!;
      if (death <= now) return false;
      const birth = d[o + 3]!;
      const life = d[o + 7]!;
      if (life <= 0) return false;
      const age = Math.max(0, now - birth);
      const fadeLife = Math.min(dur, death - now);
      if (fadeLife <= 0) return false;

      const radius = d[o + 12]!;
      const alpha = d[o + 11]!;
      const curve = d[o + 14]!;
      const whiten = d[o + 15]!;
      let curR = radius;
      let curFade = 1;
      let curWhiten = whiten;

      if (whiten < 0) {
        const k = Math.min(age / life, 1);
        const inv = 1 - k;
        const ease = 1 - inv * inv * inv;
        curR = radius * (-whiten + (1 + whiten) * ease);
        curFade = inv * inv;
        curWhiten = 0;
      } else if (curve < 0) {
        const expand = -curve;
        const effExpand = expand <= 0.001 ? 0 : expand;
        const ge = effExpand <= 0 ? 1 : Math.min(age / effExpand, 1);
        const invE = 1 - ge;
        curR = Math.max(radius * (1 - invE * invE * invE), radius * 0.35);
        const holdLife = Math.max(life - effExpand, 0.001);
        const hk = Math.min(Math.max((age - effExpand) / holdLife, 0), 1);
        curFade = 1 - hk * hk * (3 - 2 * hk);
        curWhiten = ge * whiten;
      } else {
        const k = Math.min(age / life, 1);
        const accel = Math.pow(1 + k * 25, 1.5) / 132.6;
        const inv = 1 - k;
        const ease = 1 - inv * inv * inv;
        curR = radius * (accel + (ease - accel) * curve);
        curFade = Math.min(Math.max((1 - k) / 0.2, 0), 1);
        curWhiten = k * whiten;
      }

      d[o + 3] = now;
      d[o + 7] = fadeLife;
      d[o + 11] = alpha * curFade;
      d[o + 12] = curR;
      d[o + 14] = -0.0005;
      d[o + 15] = curWhiten;
      deaths[slot] = now + fadeLife;
      return true;
    });
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}

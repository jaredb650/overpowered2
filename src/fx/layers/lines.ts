import * as THREE from 'three';
import { CONTACT_FRAGMENT } from '../contactVisibility';
import { COMMON_VERT, OUTPUT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { quad } from '../gpu/shapes';
import { ORDER, type FxUniforms, type Rgb } from './shared';

/**
 * Tracers and beams share one draw call: both are a hot needle between two points.
 *
 * A tracer has a head that races from A to B and a tail `len` behind it, tapered to a point. Its
 * travel is a function of age, so slow-mo slows tracers and a shot hanging in the air is real. A beam
 * spans A to B at once and leaves by narrowing.
 *
 *   aA  from xyz, birth     aB  to xyz, life
 *   aC  rim colour rgb, width
 *   aS  speed (0 = beam, negative = growing wake), length, core gain, min pixels (negative: a bolt, see `bolt`)
 *
 * A bolt is a tracer that is all head: its brightness falls off steeply toward the tail as well as its width, its head is
 * rounded, and it flickers frame to frame. It is how a very fast round reads (recipes/supersonic.ts): a short hot dart, not a
 * ruled line.
 */
const ATTRS = ['aA', 'aB', 'aC', 'aS'] as const;

const VERT = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
attribute vec4 aS;
varying vec3 vColor;
varying vec3 vUv;
varying float vCore;
varying float vPixel;
varying float vFlick;
${COMMON_VERT}

void main() {
  float age = uTime - aA.w;
  float life = aB.w;
  if (age < 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float k = age / life;
  vec3 span = aB.xyz - aA.xyz;
  float dist = length(span);
  vec3 dir = span / max(dist, 1e-4);
  bool beam = aS.x <= 0.0;
  bool bolt = aS.w < 0.0;
  float minPx = abs(aS.w);
  float head = aS.x == 0.0 ? dist : min(abs(aS.x) * age, dist);
  float tail = beam ? 0.0 : clamp(aS.x * age - aS.y, 0.0, dist);
  float width = aC.w * (beam ? 1.0 - k * k : 1.0);

  vec4 va = viewMatrix * vec4(aA.xyz + dir * tail, 1.0);
  vec4 vb = viewMatrix * vec4(aA.xyz + dir * head, 1.0);
  const float nearZ = -0.12;
  if (va.z > nearZ && vb.z > nearZ) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (va.z > nearZ) va = mix(va, vb, (nearZ - va.z) / (vb.z - va.z));
  else if (vb.z > nearZ) vb = mix(vb, va, (nearZ - vb.z) / (va.z - vb.z));
  vec4 ca = projectionMatrix * va;
  vec4 cb = projectionMatrix * vb;

  vec2 aspect = vec2(uRes.x / uRes.y, 1.0);
  vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * aspect;
  float dl = length(d);
  d = dl > 1e-6 ? d / dl : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);

  float along = position.y * 0.5 + 0.5;
  vec4 c = mix(ca, cb, along);
  float depth = c.w;
  // Thin world width holds at close range; the pixel floor keeps a far tracer legible as a line.
  float w = max(width, uPixelWorld * depth * minPx);
  float px = w / (uPixelWorld * depth);
  // One spare pixel each side, so the tapered tail can thin out below a pixel without breaking into dashes.
  float quadPx = px + 1.0;
  c.xy += n * position.x * (quadPx * 2.0 / uRes.y) / aspect * c.w;
  gl_Position = c;

  // A wake cools behind its leading edge. Fade the light as well as the width,
  // since the pixel floor keeps distant lines at a constant width until expiry.
  float heat = 1.0;
  if (aS.x < 0.0) {
    float speed = -aS.x;
    float cooling = max(life - dist / speed, 1e-4);
    heat = 1.0 - smoothstep(0.0, cooling, age - along * head / speed);
  }
  vColor = applyFog(aC.rgb, depth) * heat;
  vUv = vec3(position.x * quadPx / px, along, beam ? 0.0 : bolt ? 2.0 : 1.0);
  vCore = aS.z * heat;
  vPixel = 1.0 / px;
  // A bolt flickers: a new brightness every frame (60 Hz steps of the world clock), its own for each record.
  vFlick = bolt ? 0.7 + 0.55 * hash11(floor(uTime * 60.0) * 1.37 + aA.w * 91.7 + aA.x) : 1.0;
}
`;

const FRAG = /* glsl */ `
#define OP2_CONTACT_LINE
${CONTACT_FRAGMENT}
varying vec3 vColor;
varying vec3 vUv;
varying float vCore;
varying float vPixel;
varying float vFlick;
void main() {
  // Tracers: a point at the tail widening to the head. Beams: constant with pinched ends. Bolts: a tracer with a rounded head.
  float y = vUv.y;
  float taper;
  if (vUv.z > 1.5) {
    float cap = clamp((y - 0.9) / 0.1, 0.0, 1.0);
    taper = pow(y, 0.75) * sqrt(1.0 - cap * cap);
  } else {
    taper = mix(smoothstep(0.0, 0.03, y) * smoothstep(1.0, 0.97, y), pow(y, 1.3), vUv.z);
  }
  float x = abs(vUv.x);
  // Below a pixel wide a line loses brightness, not coverage.
  float edge = max(taper, vPixel * 0.6);
  float a = (1.0 - smoothstep(edge - vPixel * 0.5, edge + vPixel * 0.5, x)) * min(taper / (vPixel * 0.6), 1.0);
  if (a <= 0.003) discard;
  float core = 1.0 - smoothstep(taper * 0.26, taper * 0.5, x);
  vec3 col = mix(vColor, vec3(vCore), core);
  // A bolt's light is in its head: the tail dies away in brightness, not just in width.
  if (vUv.z > 1.5) col *= y * y * (0.35 + 0.65 * y) * vFlick;
  #ifdef OP2_FRESH_CONTACT
    if (vUv.z > 0.5) {
      float open = op2Parting();
      if (uContactBurst) {
        float tip = 1.0 - open;
        col *= mix(0.0004, 1.0, tip * tip) / (1.0 + 0.45 * vCore * open);
      } else {
        col *= 1.0 - 0.99 * open;
      }
    }
  #endif
  gl_FragColor = vec4(col * a, 0.0);
  ${OUTPUT_FRAG}
}
`;

export class LineLayer {
  readonly ring: InstanceRing;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, cap = 512) {
    this.ring = new InstanceRing(quad(), cap, ATTRS, true);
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
    mesh.renderOrder = ORDER.tracers;
    mesh.name = 'fx.lines';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  private write(
    from: THREE.Vector3, to: THREE.Vector3, color: Rgb, width: number, birth: number, life: number,
    speed: number, length: number, coreGain: number, minPx: number,
  ): void {
    const d = this.ring.data;
    const o = this.ring.alloc(birth + life);
    d[o] = from.x;
    d[o + 1] = from.y;
    d[o + 2] = from.z;
    d[o + 3] = birth;
    d[o + 4] = to.x;
    d[o + 5] = to.y;
    d[o + 6] = to.z;
    d[o + 7] = life;
    d[o + 8] = color.r;
    d[o + 9] = color.g;
    d[o + 10] = color.b;
    d[o + 11] = width;
    d[o + 12] = speed;
    d[o + 13] = length;
    d[o + 14] = coreGain;
    d[o + 15] = minPx;
  }

  tracer(
    from: THREE.Vector3, to: THREE.Vector3, color: Rgb, width: number, birth: number,
    speed: number, length: number, coreGain: number, minPx = 1.3,
  ): void {
    const dist = from.distanceTo(to);
    this.write(from, to, color, width, birth, (dist + length) / speed, speed, length, coreGain, minPx);
  }

  /** A tracer whose light is in its head (see the header): brightness falls off down the tail, a round nose, a flicker. */
  bolt(
    from: THREE.Vector3, to: THREE.Vector3, color: Rgb, width: number, birth: number,
    speed: number, length: number, coreGain: number, minPx = 1.3, life?: number,
  ): void {
    const dist = from.distanceTo(to);
    this.write(from, to, color, width, birth, life ?? (dist + length) / speed, speed, length, coreGain, -Math.max(minPx, 0.01));
  }

  /** A fading line that grows only as far as its leading bolt has travelled. */
  wake(from: THREE.Vector3, to: THREE.Vector3, color: Rgb, width: number, birth: number,
    life: number, speed: number, coreGain: number, minPx: number): void {
    this.write(from, to, color, width, birth, life + from.distanceTo(to) / speed, -speed, 0, coreGain, minPx);
  }

  beam(
    from: THREE.Vector3, to: THREE.Vector3, color: Rgb, width: number, birth: number, life: number,
    coreGain: number, minPx = 1.5,
  ): void {
    this.write(from, to, color, width, birth, life, 0, 0, coreGain, minPx);
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}

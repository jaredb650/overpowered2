import * as THREE from 'three';
import { COMMON_VERT, OUTPUT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { ORDER, type FxUniforms, type Rgb } from './shared';

/**
 * The torn air a very fast round leaves (recipes/supersonic.ts): one record is a whole wake, a bent ribbon of `SEGMENTS`
 * pieces laid from `from` to `to` at once and uncovered by a head running at `speed`. Each point of it is as old as the time
 * since the head passed and is gone `linger` later, so it clears from the muzzle forward, as the Heat Slug's refraction tube
 * does. As a point ages it widens, wanders off the line (two slow waves across it, a little rise), thins and breaks into
 * pieces, so it is never a ruled line: fresh, it is a thin bright thread just behind the round; old, a frayed wisp.
 * Premultiplied: the vapour covers what is behind it a touch, and the moment the round passes a point it gives off a little
 * light of its own (`heat`, added with no cover), which is what makes the thread read as hot and fast.
 *
 *   aA  from xyz, birth     aB  to xyz, linger
 *   aC  vapour rgb, alpha   aS  head speed, width (m, fresh), seed, wander (m, fully aged, negative for pellet breakup)
 *   aH  heat rgb, arc offset or negative helix radius
 */
const ATTRS = ['aA', 'aB', 'aC', 'aS', 'aH'] as const;

/** Pieces along a wake. Each bends on its own, so this is how smooth the curve is. */
export const VAPOR_SEGMENTS = 72;
/** A triple flechette blast can leave 420 wakes alongside rifle and body trails. */
export const VAPOR_CAP = 512;

const VERT = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
attribute vec4 aS;
attribute vec4 aH;
varying vec4 vColor;
varying vec3 vHeat;
varying vec4 vW;
${COMMON_VERT}

vec3 side1;
vec3 side2;

/** Where the wake is at distance s along the chord (and arc-length sWave for wave continuity), aged kt / tau seconds. */
vec3 wakeAt(vec3 from, vec3 dir, float s, float sWave, float kt, float tau, float seed, float wander, float helixR) {
  // Straight where it leaves the gun (seen end on from behind the sight, a wander there is a corkscrew round the crosshair),
  // free from about six metres out.
  float g = sqrt(kt) * mix(0.15, 1.0, smoothstep(0.5, 6.0, sWave));
  // A pellet sheds a turbulent tail almost immediately. Keep both ends on the ray.
  if (wander < 0.0) {
    g = smoothstep(0.0, 0.014, tau) * (0.45 + sqrt(kt))
      * smoothstep(0.6, 4.5, s) * smoothstep(0.0, 2.0, length(aB.xyz - from) - s);
  }
  float w1 = sin(sWave * 0.55 + seed) + 0.55 * sin(sWave * 1.9 - seed * 1.7 + tau * 2.0) + 0.12 * sin(sWave * 4.3 + seed * 3.1);
  float w2 = sin(sWave * 0.47 + seed * 2.3) + 0.5 * sin(sWave * 1.6 + seed + tau * 1.6) + 0.12 * sin(sWave * 3.7 - seed);
  vec3 off = (side1 * w1 + side2 * w2) * abs(wander) * g;
  if (helixR > 0.0) {
    // Rifled spin-vortex corkscrew (Auger 20 mm): spirals cleanly around the flight axis, unfurling and expanding with age.
    float hEnv = smoothstep(0.4, 2.6, s) * (0.35 + 1.55 * sqrt(kt));
    float hAng = s * 1.65 + seed + tau * 2.1;
    off += (side1 * cos(hAng) + side2 * sin(hAng)) * (helixR * hEnv);
  }
  return from + dir * s + off + vec3(0.0, (helixR > 0.0 ? 0.16 : 0.09) * tau, 0.0);
}

void main() {
  float age = uTime - aA.w;
  vec3 span = aB.xyz - aA.xyz;
  float dist = length(span);
  float speed = max(aS.x, 1.0);
  float linger = aB.w;
  if (age < 0.0 || age >= dist / speed + linger || dist < 0.05) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 dir = span / dist;
  vec3 ref = abs(dir.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  side1 = normalize(cross(dir, ref));
  side2 = cross(dir, side1);

  // The strip only covers what is alive: from the oldest point still there to the head.
  float sHead = min(speed * age, dist);
  float sTail = clamp(speed * (age - linger), 0.0, dist);
  float along = position.y * 0.5 + 0.5;
  float s = mix(sTail, sHead, along);
  float rawOff = aH.w;
  bool chained = rawOff > 0.0;
  float helixR = rawOff < 0.0 ? -rawOff : 0.0;
  float sBase = chained ? rawOff : 0.0;
  float sGlobal = sBase + s;
  float wScale = chained ? 0.42 : 1.0;
  float tau = max(age - s / speed, 0.0);
  float kt = min(tau / linger, 1.0);
  float seed = aS.z;
  vec3 p = wakeAt(aA.xyz, dir, s, sGlobal * wScale, kt, tau, seed, aS.w, helixR);
  float ds = max((sHead - sTail) / ${VAPOR_SEGMENTS}.0, 0.02);
  float s2 = min(s + ds, dist);
  float s1 = max(s2 - ds, 0.0);
  float tau1 = max(age - s1 / speed, 0.0);
  float tau2 = max(age - s2 / speed, 0.0);
  vec3 pa = wakeAt(aA.xyz, dir, s1, (sBase + s1) * wScale, min(tau1 / linger, 1.0), tau1, seed, aS.w, helixR);
  vec3 pb = wakeAt(aA.xyz, dir, s2, (sBase + s2) * wScale, min(tau2 / linger, 1.0), tau2, seed, aS.w, helixR);

  vec4 view = viewMatrix * vec4(p, 1.0);
  vec4 va = viewMatrix * vec4(pa, 1.0);
  vec4 vb = viewMatrix * vec4(pb, 1.0);
  float depth = -view.z;
  if (depth < 0.15) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec4 c = projectionMatrix * view;
  vec4 ca = projectionMatrix * va;
  vec4 cb = projectionMatrix * vb;
  vec2 aspect = vec2(uRes.x / uRes.y, 1.0);
  vec2 d = (cb.xy / max(cb.w, 0.01) - ca.xy / max(ca.w, 0.01)) * aspect;
  float dl = length(d);
  d = dl > 1e-6 ? d / dl : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);

  // Widens as it ages and spreads. Under a pixel it keeps a pixel and loses brightness instead.
  float width = aS.y * (helixR > 0.0 ? (0.65 + 3.2 * sqrt(kt)) : (0.45 + 2.6 * sqrt(kt)));
  float truePx = width / (uPixelWorld * depth);
  float px = max(truePx, 0.9);
  c.xy += n * position.x * (px * 2.0 / uRes.y) / aspect * c.w;
  gl_Position = c;

  // Fades in over the first few hundredths behind the round, and out with age. Tapers at the gun and at the far end, and is
  // gone within a metre of the eye, so the shooter's own wake never sits on his sight. Chained body-trail segments feather
  // only at the launch origin so consecutive curved chords join seamlessly.
  float fade = smoothstep(0.0, helixR > 0.0 ? 0.012 : 0.025, tau) * (helixR > 0.0 ? pow(1.0 - kt, 1.45) : (1.0 - kt) * (1.0 - kt));
  float ends = chained
    ? smoothstep(0.25, 1.8, sGlobal)
    : (helixR > 0.0
      ? smoothstep(0.3, 1.8, s) * smoothstep(0.0, 0.4, dist - s)
      : smoothstep(0.4, 3.0, s) * smoothstep(0.0, 0.8, dist - s));
  float nearEye = smoothstep(0.8, 3.0, depth);
  float thin = min(truePx / px, 1.0);
  vColor = vec4(applyFog(aC.rgb, depth), aC.a * fade * ends * nearEye * thin);
  // The light right behind the round: a hot wake chasing the head, longer for the 20 mm helical vortex.
  float cooling = aS.w < 0.0 ? 0.009 : (helixR > 0.0 ? 0.24 : 0.03);
  float hot = exp(-tau / cooling) * ends * nearEye * min(truePx / px * 1.8, 1.0);
  vHeat = aH.rgb * hot;
  // Pack helix flag into sign of seed for cohesive-to-wispy fragment breakup on helical ribbons.
  vW = vec4(position.x, sGlobal, aS.w < 0.0 ? -kt : kt, helixR > 0.0 ? -(abs(seed) + 0.01) : abs(seed));
}
`;

const FRAG = /* glsl */ `
varying vec4 vColor;
varying vec3 vHeat;
varying vec4 vW;

float vnoise(float x) {
  float i = floor(x);
  float f = fract(x);
  float a = fract(sin(i * 12.9898) * 43758.5453);
  float b = fract(sin((i + 1.0) * 12.9898) * 43758.5453);
  return mix(a, b, f * f * (3.0 - 2.0 * f));
}

void main() {
  float x = vW.x;
  float s = vW.y;
  bool pellet = vW.z < 0.0;
  float kt = abs(vW.z);
  bool isHelix = vW.w < 0.0;
  float seed = abs(vW.w);
  // Soft across, a hot thin middle while fresh.
  float body = exp(-x * x * (isHelix ? 2.4 : 3.2));
  // Torn into pieces along its length, more so the older it is: two scales of noise against a rising threshold.
  float n = vnoise(s * 1.3 + seed * 7.0) * 0.62 + vnoise(s * 4.1 - seed * 3.0) * 0.38;
  float cut = isHelix ? (0.04 + 0.56 * kt) : (0.12 + 0.5 * kt);
  float torn = isHelix ? mix(0.65 + 0.35 * smoothstep(cut, cut + 0.26, n), smoothstep(cut, cut + 0.26, n), smoothstep(0.08, 0.45, kt))
                       : smoothstep(cut, cut + 0.28, n);
  if (pellet) torn = smoothstep(0.32 + 0.4 * kt, 0.58 + 0.4 * kt, n);
  // A little grain inside each piece, sliding across with x so the edges are not clean.
  float grain = 0.8 + 0.2 * vnoise(s * 9.0 + x * 2.5 + seed);
  float a = vColor.a * body * torn * grain;
  float core = exp(-x * x * (isHelix ? 8.5 : 14.0));
  vec3 heat = vHeat * core * (pellet ? torn : mix(1.0, torn, 0.45));
  if (a <= 0.002 && max(heat.r, max(heat.g, heat.b)) <= 0.002) discard;
  gl_FragColor = vec4(vColor.rgb * a + heat, a);
  ${OUTPUT_FRAG}
}
`;

function strip(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 2, 1, VAPOR_SEGMENTS);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

export class VaporLayer {
  readonly ring: InstanceRing;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, cap = VAPOR_CAP) {
    this.ring = new InstanceRing(strip(), cap, ATTRS);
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
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(this.ring.geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = ORDER.vapor;
    mesh.name = 'fx.vapor';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  /**
   * A wake from `from` to `to`, uncovered by a head leaving `from` at `birth` at `speed`; each point lives `linger` after the
   * head passed. `width` is its width when fresh (it grows about threefold), `wander` how far it drifts off the line by the end.
   * When `sOffset > 0`, this chord continues a curved body wake seamlessly from that arc-length offset.
   */
  add(
    from: THREE.Vector3, to: THREE.Vector3, birth: number, speed: number, linger: number,
    color: Rgb, alpha: number, width: number, wander: number, heat: Rgb, seed: number, sOffset = 0, pellet = false,
  ): void {
    const d = this.ring.data;
    const flight = from.distanceTo(to) / speed;
    const o = this.ring.alloc(birth + flight + linger);
    d[o] = from.x;
    d[o + 1] = from.y;
    d[o + 2] = from.z;
    d[o + 3] = birth;
    d[o + 4] = to.x;
    d[o + 5] = to.y;
    d[o + 6] = to.z;
    d[o + 7] = linger;
    d[o + 8] = color.r;
    d[o + 9] = color.g;
    d[o + 10] = color.b;
    d[o + 11] = alpha;
    d[o + 12] = speed;
    d[o + 13] = width;
    d[o + 14] = seed;
    d[o + 15] = pellet ? -wander : wander;
    d[o + 16] = heat.r;
    d[o + 17] = heat.g;
    d[o + 18] = heat.b;
    d[o + 19] = sOffset;
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}

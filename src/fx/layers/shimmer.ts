import * as THREE from 'three';
import { COMMON_VERT, OUTPUT_FRAG, SOFT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { quad } from '../gpu/shapes';
import { FrameGrab } from './frameGrab';
import { ORDER, type FxUniforms } from './shared';

/**
 * Screen-space distortion: rising heat and the refraction ring of a shock front. Both read the frame
 * so far from a copy taken mid-pass, right before this draw call. The copy happens in onBeforeRender,
 * which only runs while something is alive, so an idle frame pays nothing.
 *
 *   aP  centre xyz, birth     aS  radius, life, strength, kind (0 heat, 1 shock front)
 *
 * A second ring of records, `wake`, is the air a round tore through (recipes/heatSlug.ts). Same material, same copy of the
 * frame, its own slots, so a gun never takes an explosion's heat away and an explosion never takes a shot's. Its kinds bend the
 * picture by their own size on screen, so one twenty metres off moves a pixel and not a hand's width:
 *
 *   2  tube     aP from xyz, birth    aS half width, linger, strength, 2 + 0.4 x how open it starts    aQ to xyz, head speed
 *   3  ring     aP centre xyz, birth  aS final radius, life, strength, 3    aQ normal xyz
 *   4  pulse    aP centre xyz, birth  aS final radius, life, strength, 4    (a ring that faces the eye)
 *
 * A tube is drawn behind a head that runs from `from` to `to`; each point of it is as old as the time since the head passed,
 * and is gone `linger` later, so it leaves from the gun's end forward.
 */
const ATTRS = ['aP', 'aS', 'aQ'] as const;

export const SHIMMER_KIND = { heat: 0, shock: 1, tube: 2, ring: 3, pulse: 4 } as const;
/** Records in the wake ring: sixteen shots in the air at once, sixteen records a shot at most (recipes/heatSlug.ts). */
export const WAKE_CAP = 256;

const VERT = /* glsl */ `
attribute vec4 aP;
attribute vec4 aS;
attribute vec4 aQ;
varying vec2 vUv;
varying vec4 vP;
varying float vViewZ;
varying vec4 vQ;
varying vec2 vW;
${COMMON_VERT}

void main() {
  float age = uTime - aP.w;
  float life = aS.y;
  float kind = aS.w;
  float seed = aP.x * 3.1 + aP.z * 1.7;
  vQ = vec4(0.0);
  vW = vec2(0.0);

  if (kind > 1.5 && kind < 2.5) {
    // A tube: the line from the tail (where the air has settled) to the head, widened on screen.
    vec3 span = aQ.xyz - aP.xyz;
    float dist = length(span);
    float speed = max(aQ.w, 1.0);
    if (age < 0.0 || age >= dist / speed + life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec3 dir = span / max(dist, 1e-4);
    float sb = min(speed * age, dist);
    float sa = clamp(speed * (age - life), 0.0, dist);
    vec4 va = viewMatrix * vec4(aP.xyz + dir * sa, 1.0);
    vec4 vb = viewMatrix * vec4(aP.xyz + dir * sb, 1.0);
    const float nearZ = -0.12;
    if (va.z > nearZ && vb.z > nearZ) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    if (va.z > nearZ) {
      float f = (nearZ - va.z) / (vb.z - va.z);
      va = mix(va, vb, f);
      sa = mix(sa, sb, f);
    } else if (vb.z > nearZ) {
      float f = (nearZ - vb.z) / (va.z - vb.z);
      vb = mix(vb, va, f);
      sb = mix(sb, sa, f);
    }
    vec4 ca = projectionMatrix * va;
    vec4 cb = projectionMatrix * vb;
    vec2 aspect = vec2(uRes.x / uRes.y, 1.0);
    vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * aspect;
    float dl = length(d);
    d = dl > 1e-6 ? d / dl : vec2(1.0, 0.0);
    vec2 n = vec2(-d.y, d.x);
    float along = position.y * 0.5 + 0.5;
    vec4 c = mix(ca, cb, along);
    const float pad = 1.95;
    float px = aS.x * pad / (uPixelWorld * c.w);
    c.xy += n * position.x * (px * 2.0 / uRes.y) / aspect * c.w;
    gl_Position = c;
    vViewZ = -c.w;
    vUv = vec2(position.x * pad, mix(sa, sb, along));
    vP = vec4(age, aS.z, kind, seed);
    vQ = vec4(n, aS.x, 0.0);
    vW = vec2(speed, life);
    return;
  }

  if (age < 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float k = age / life;

  if (kind > 2.5) {
    // A ring across a round's path, or a pulse facing the eye. The quad is its final size; the front grows inside it.
    // When kind == 3 and aQ.w < 0, held-hoop mode eases out over -aQ.w s, holds full size, and smoothstep-fades across life.
    vec4 view;
    vec2 su = vec2(1.0, 0.0);
    vec2 sv = vec2(0.0, 1.0);
    bool held = kind < 3.5 && aQ.w < 0.0;
    float pX = k;
    float wY = 0.0;
    if (held) {
      float expand = -aQ.w;
      float effExpand = expand <= 0.001 ? 0.0 : expand;
      float ge = effExpand <= 0.0 ? 1.0 : clamp(age / effExpand, 0.0, 1.0);
      float invE = 1.0 - ge;
      float growHeld = 1.0 - invE * invE * invE;
      float hk = clamp((age - effExpand) / max(life - effExpand, 0.001), 0.0, 1.0);
      pX = 1.0 - hk * hk * (3.0 - 2.0 * hk);
      wY = max(growHeld, 1e-4);
    }
    if (kind < 3.5) {
      vec3 nrm = aQ.xyz;
      vec3 toCam = normalize(cameraPosition - aP.xyz);
      float facing = dot(nrm, toCam);
      if (abs(facing) < 0.28) {
        float sgn = facing >= 0.0 ? 1.0 : -1.0;
        nrm = normalize(nrm + toCam * (sgn * 0.28 - facing));
      }
      vec3 ref = abs(nrm.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
      vec3 u = normalize(cross(ref, nrm));
      vec3 v = cross(nrm, u);
      view = viewMatrix * vec4(aP.xyz + (u * position.x + v * position.y) * aS.x, 1.0);
      su = (viewMatrix * vec4(u, 0.0)).xy;
      sv = (viewMatrix * vec4(v, 0.0)).xy;
    } else {
      view = viewMatrix * vec4(aP.xyz, 1.0);
      view.xy += position.xy * aS.x;
    }
    vViewZ = view.z;
    gl_Position = projectionMatrix * view;
    vUv = position.xy;
    vP = vec4(pX, aS.z, kind, seed);
    vQ = vec4(su, sv);
    vW = vec2(aS.x, wY);
    return;
  }

  // Heat rises off what made it. A shock front grows from nothing to its radius.
  float grow = kind > 0.5 ? 1.0 - (1.0 - k) * (1.0 - k) : 1.0;
  vec3 centre = aP.xyz + vec3(0.0, kind > 0.5 ? 0.0 : aS.x * 0.35 + age * 1.5, 0.0);
  vec4 view = viewMatrix * vec4(centre, 1.0);
  view.xy += position.xy * aS.x * grow;
  vViewZ = view.z;
  gl_Position = projectionMatrix * view;
  vUv = position.xy;
  vP = vec4(k, aS.z, kind, seed);
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uGrab;
uniform float uClock;
uniform vec2 uGrabRes;
uniform vec2 uGrabEdge;
uniform float uHasGrab;
uniform vec2 uRes;
uniform float uPixelWorld;
varying vec2 vUv;
varying vec4 vP;
varying float vViewZ;
varying vec4 vQ;
varying vec2 vW;
${SOFT_FRAG}

void main() {
  if (uHasGrab < 0.5) discard;
  float k = vP.x;
  float r = length(vUv);
  vec2 off;
  float mask;
  float soft = 0.6;
  // The wake's kinds darken and lighten the air a touch, as heat does against a bright wall. 0 for the rest.
  float glint = 0.0;
  bool isHeldHoop = vP.z >= 2.5 && vW.y > 0.0;
  if (vP.z < 0.5) {
    mask = (1.0 - smoothstep(0.35, 1.0, r)) * min((1.0 - k) * 3.0, 1.0);
    float t = uClock + vP.w;
    off = vec2(
      sin(vUv.y * 13.0 + t * 8.0) + 0.5 * sin(vUv.y * 29.0 - t * 12.0 + vUv.x * 7.0),
      sin(vUv.x * 11.0 - t * 6.5) * 0.6
    ) * 0.0035 * vP.y * mask;
  } else if (vP.z < 1.5) {
    float band = 1.0 - smoothstep(0.0, 0.2, abs(r - 0.82));
    mask = band * (1.0 - k);
    off = (vUv / max(r, 1e-3)) * 0.022 * vP.y * mask;
  } else {
    // How far the picture is moved, in metres across the view at this depth, and which way on screen.
    float metres;
    vec2 way;
    float depth = max(-vViewZ, 0.05);
    soft = 0.2;
    if (vP.z < 2.5) {
      float s = vUv.y;
      float tau = vP.x - s / vW.x;
      float kt = tau / vW.y;
      if (tau < 0.0 || kt >= 1.0) discard;
      float t = uClock;
      // A finger wide where it leaves the gun and full width four metres out; it spreads as it cools.
      float open = clamp((vP.z - 2.0) * 2.5, 0.0, 1.0);
      float rl = vQ.z * mix(mix(0.22, 1.0, open), 1.0, smoothstep(0.0, 4.0, s)) * mix(0.5, 1.0, sqrt(kt));
      // The thread snakes more the older it is, so from the side it is a wavy line and not a ruled one.
      float snake = (sin(s * 2.1 + vP.w + t * 5.5) + 0.6 * sin(s * 5.7 - vP.w * 1.7 - t * 9.0)) * (0.24 + 0.52 * sqrt(kt));
      float x = vUv.x * vQ.z / rl - snake;
      float body = max(1.0 - x * x, 0.0);
      float fade = min(tau / 0.02, 1.0) * (1.0 - kt) * (1.0 - kt * kt);
      mask = body * fade;
      float ripple = sin(s * 11.0 - t * 26.0 + vP.w) + 0.5 * sin(s * 27.0 + t * 41.0 + vP.w * 2.3);
      float bend = (x * 1.45 + ripple * 1.05) * mask * vP.y;
      metres = rl * bend;
      way = vQ.xy;
      glint = (ripple * 0.55 + x * 0.35) * mask * vP.y;
      mask = smoothstep(0.0, 0.25, mask);
    } else {
      bool held = isHeldHoop;
      float grow = held ? vW.y : (1.0 - (1.0 - k) * (1.0 - k));
      float fade = held ? k : (1.0 - k);
      float rr = r / max(grow, 1e-3);
      float halfW = held ? 0.16 : 0.2;
      float band = (1.0 - smoothstep(0.0, halfW, abs(rr - 0.84))) * step(rr, held ? 1.0 : 1.06);
      mask = band * fade;
      vec2 dir = vQ.xy * vUv.x + vQ.zw * vUv.y;
      way = dir / max(length(dir), 1e-4);
      if (held) {
        // Liquid shock-ring lens: smooth radial ripple + gentle living shimmer so floor & walls visibly warp like water.
        float theta = atan(vUv.y, vUv.x);
        float ripple = 1.0 + 0.16 * sin(theta * 9.0 + uClock * 4.5 + vP.w) + 0.09 * sin(theta * 17.0 - uClock * 6.5);
        float wave = sin((rr - 0.84) / halfW * 3.14159);
        metres = vW.x * grow * (0.76 * mask + 0.32 * wave * fade * band) * vP.y * ripple;
        glint = ((rr - 0.84) / halfW * 0.72 + 0.14 * (ripple - 1.0)) * mask * vP.y;
      } else {
        metres = vW.x * grow * 0.55 * vP.y * mask;
        glint = (rr - 0.84) * 3.0 * mask * vP.y;
      }
    }
    // Too near the eye it would fill the screen.
    mask *= smoothstep(0.2, 0.6, depth);
    float maxOff = isHeldHoop ? 0.056 : 0.03;
    float share = metres / (uPixelWorld * depth * uRes.y);
    off = way * clamp(share, -maxOff, maxOff) * vec2(uRes.y / uRes.x, 1.0) * uGrabEdge;
  }
  if (mask <= 0.003) discard;
  float edgeMask = isHeldHoop ? smoothstep(0.0, 0.36, mask) : min(mask * 4.0, 1.0);
  float m = edgeMask * softFade(vViewZ, soft);
  vec2 uv = gl_FragCoord.xy / uGrabRes;
  if (isHeldHoop) {
    // Fade screen-space offset to 0 near frame borders so inside-the-hoop FP views never clamp and streak edge pixels.
    vec2 screenUv = uv / max(uGrabEdge, vec2(1e-4));
    vec2 edgeFade = smoothstep(vec2(0.0), vec2(0.09), min(screenUv, 1.0 - screenUv));
    off *= edgeFade;
    off = clamp(uv + off, uGrabEdge * 0.002, uGrabEdge * 0.998) - uv;
  }
  vec2 sampleUv = clamp(uv + off, vec2(0.001), uGrabEdge);
  vec3 col = texture2D(uGrab, sampleUv).rgb * (1.0 + glint * 0.12);
  gl_FragColor = vec4(col * m, m);
  ${OUTPUT_FRAG}
}
`;

const _shimmerProj = new THREE.Matrix4();
const _shimmerFrustum = new THREE.Frustum();
const _shimmerSphere = new THREE.Sphere();

export class ShimmerLayer {
  readonly ring: InstanceRing;
  /** The air behind a round (kinds 2 to 4): its own slots, the same material and the same copy of the frame. */
  readonly wake: InstanceRing;
  private readonly material: THREE.ShaderMaterial;
  private readonly grab = new FrameGrab();
  /** The render call the frame was last copied in, so the two meshes share one copy. */
  private grabbedIn = -1;

  constructor(scene: THREE.Scene, private readonly uniforms: FxUniforms, cap = 24, wakeCap = WAKE_CAP, name = 'fx.shimmer') {
    this.ring = new InstanceRing(quad(), cap, ATTRS);
    this.ring.lifeAt = 5;
    this.wake = new InstanceRing(quad(), wakeCap, ATTRS);
    this.wake.lifeAt = 5;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        ...uniforms,
        uGrab: { value: null },
        uGrabRes: { value: new THREE.Vector2(1, 1) },
        uGrabEdge: { value: new THREE.Vector2(0.999, 0.999) },
        uHasGrab: { value: 0 },
        uClock: uniforms.uTime,
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.ring.object = this.mesh(scene, this.ring, name);
    this.wake.object = this.mesh(scene, this.wake, `${name}Wake`);
  }

  private mesh(scene: THREE.Scene, ring: InstanceRing, name: string): THREE.Mesh {
    const mesh = new THREE.Mesh(ring.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = ORDER.shimmer;
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.onBeforeRender = this.copyFrame;
    scene.add(mesh);
    return mesh;
  }

  private readonly copyFrame = (renderer: THREE.WebGLRenderer): void => {
    // Both meshes draw in one render call when both are alive: the second uses the first's copy.
    const call = renderer.info?.render.frame ?? -1;
    if (call >= 0 && call === this.grabbedIn) return;
    this.grabbedIn = call;
    const fallback = this.uniforms.uDepthRes.value;
    const snap = this.grab.capture(renderer, fallback.x, fallback.y);
    if (!snap) {
      this.material.uniforms.uHasGrab!.value = 0;
      return;
    }
    this.material.uniforms.uGrab!.value = snap.texture;
    (this.material.uniforms.uGrabRes!.value as THREE.Vector2).set(snap.width, snap.height);
    (this.material.uniforms.uGrabEdge!.value as THREE.Vector2).set(
      (snap.viewWidth - 0.5) / snap.width,
      (snap.viewHeight - 0.5) / snap.height,
    );
    this.material.uniforms.uHasGrab!.value = 1;
  };

  /** Compiled in once the renderer publishes depth, so distortion stops at walls in front of it. */
  enableSoftDepth(): void {
    if (this.material.defines!.SOFT_DEPTH) return;
    this.material.defines!.SOFT_DEPTH = 1;
    this.material.needsUpdate = true;
  }

  add(x: number, y: number, z: number, radius: number, birth: number, life: number, strength: number, kind: 0 | 1): void {
    const d = this.ring.data;
    const o = this.ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = radius;
    d[o + 5] = life;
    d[o + 6] = strength;
    d[o + 7] = kind;
    d[o + 8] = d[o + 9] = d[o + 10] = d[o + 11] = 0;
  }

  /**
   * The bent air behind a head that leaves `from` at `birth` and runs to `to` at `speed`: `radius` wide at its fullest, each
   * point of it gone `linger` after the head passed. It opens from a finger's width over its first four metres; `open` (0 to
   * 1) is how open it is already where it starts, for one that carries another on.
   */
  tube(
    fx: number, fy: number, fz: number, tx: number, ty: number, tz: number,
    radius: number, birth: number, speed: number, linger: number, strength: number, open = 0,
  ): void {
    const d = this.wake.data;
    const flight = Math.hypot(tx - fx, ty - fy, tz - fz) / speed;
    const o = this.wake.alloc(birth + flight + linger);
    d[o] = fx;
    d[o + 1] = fy;
    d[o + 2] = fz;
    d[o + 3] = birth;
    d[o + 4] = radius;
    d[o + 5] = linger;
    d[o + 6] = strength;
    d[o + 7] = SHIMMER_KIND.tube + 0.4 * Math.min(Math.max(open, 0), 1);
    d[o + 8] = tx;
    d[o + 9] = ty;
    d[o + 10] = tz;
    d[o + 11] = speed;
  }

  /** A ring of bent air that opens to `radius` across the unit normal `n`, born at `birth` (which may be ahead of now). */
  hoop(x: number, y: number, z: number, nx: number, ny: number, nz: number, radius: number, birth: number, life: number, strength: number): void {
    const d = this.wake.data;
    const o = this.wake.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = radius;
    d[o + 5] = life;
    d[o + 6] = strength;
    d[o + 7] = SHIMMER_KIND.ring;
    d[o + 8] = nx;
    d[o + 9] = ny;
    d[o + 10] = nz;
    d[o + 11] = 0;
  }

  /**
   * A held ring of bent air that eases out to `radius` over `expand` s, holds full size, and smoothstep-fades across `life`.
   */
  heldHoop(
    x: number, y: number, z: number, nx: number, ny: number, nz: number,
    radius: number, birth: number, life: number, expand: number, strength: number,
  ): void {
    const d = this.wake.data;
    const o = this.wake.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = radius;
    d[o + 5] = life;
    d[o + 6] = strength;
    d[o + 7] = SHIMMER_KIND.ring;
    d[o + 8] = nx;
    d[o + 9] = ny;
    d[o + 10] = nz;
    d[o + 11] = -Math.max(expand, 0.001);
  }

  /**
   * Shortens every live wake hoop tagged with `tag` so it fades smoothly to 0 over `fadeDuration` s from `now`,
   * preserving its current expanded radius and refraction strength with no pop. Never prolongs past current death.
   */
  fadeTag(tag: number, now: number, fadeDuration: number): number {
    if (tag <= 0) return 0;
    const dur = Math.max(fadeDuration, 0.001);
    const d = this.wake.data;
    const deaths = this.wake.deaths;
    return this.wake.forEachTag(tag, (slot, o) => {
      const death = deaths[slot]!;
      if (death <= now) return false;
      const kind = d[o + 7]!;
      if (kind < 2.5 || kind >= 3.5) return false;
      const birth = d[o + 3]!;
      const life = d[o + 5]!;
      if (life <= 0) return false;
      const age = Math.max(0, now - birth);
      const fadeLife = Math.min(dur, death - now);
      if (fadeLife <= 0) return false;

      const radius = d[o + 4]!;
      const strength = d[o + 6]!;
      const enc = d[o + 11]!;
      let curGrow = 1;
      let curFade = 1;
      if (enc < 0) {
        const expand = -enc;
        const effExpand = expand <= 0.001 ? 0 : expand;
        const ge = effExpand <= 0 ? 1 : Math.min(age / effExpand, 1);
        const invE = 1 - ge;
        curGrow = Math.max(1 - invE * invE * invE, 0.35);
        const holdLife = Math.max(life - effExpand, 0.001);
        const hk = Math.min(Math.max((age - effExpand) / holdLife, 0), 1);
        curFade = 1 - hk * hk * (3 - 2 * hk);
      } else {
        const k = Math.min(age / life, 1);
        curGrow = Math.max(1 - (1 - k) * (1 - k), 0.35);
        curFade = 1 - k;
      }

      d[o + 3] = now;
      d[o + 4] = radius * curGrow;
      d[o + 5] = fadeLife;
      d[o + 6] = strength * curFade;
      d[o + 11] = -0.0005;
      deaths[slot] = now + fadeLife;
      return true;
    });
  }

  /** The same ring facing the eye: a thump where a round lands. */
  pulse(x: number, y: number, z: number, radius: number, birth: number, life: number, strength: number): void {
    const d = this.wake.data;
    const o = this.wake.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = radius;
    d[o + 5] = life;
    d[o + 6] = strength;
    d[o + 7] = SHIMMER_KIND.pulse;
    d[o + 8] = d[o + 9] = d[o + 10] = d[o + 11] = 0;
  }

  sync(now: number, camera?: THREE.Camera | null): void {
    this.ring.sync(now);
    this.wake.sync(now);
    const anyRing = this.ring.object.visible && this.ring.highCount > 0;
    const anyWake = this.wake.object.visible && this.wake.highCount > 0;
    if ((!anyRing && !anyWake) || !camera) return;
    // Skip the expensive full-resolution HDR copyFramebufferToTexture when every live shimmer is off-screen.
    _shimmerProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _shimmerFrustum.setFromProjectionMatrix(_shimmerProj);
    if (anyRing) this.ring.object.visible = inView(this.ring, now);
    if (anyWake) this.wake.object.visible = inView(this.wake, now);
  }

  warm(): void {
    this.ring.warm();
    this.wake.warm();
  }

  clear(): void {
    this.ring.clear();
    this.wake.clear();
  }
}

/** Whether any live record of `ring` is on screen. The frustum is `_shimmerFrustum`, set by the caller. */
function inView(ring: InstanceRing, now: number): boolean {
  const d = ring.data;
  const deaths = ring.deaths;
  const s = ring.stride;
  const high = ring.highCount;
  for (let i = 0, o = 0; i < high; i++, o += s) {
    if (deaths[i]! <= now) continue;
    const age = now - d[o + 3]!;
    if (age < 0) continue;
    const radius = d[o + 4]!;
    const kind = d[o + 7]!;
    if (kind > 1.5 && kind < 2.5) {
      // A tube: the ball round the whole of its line.
      const hx = (d[o + 8]! - d[o]!) * 0.5, hy = (d[o + 9]! - d[o + 1]!) * 0.5, hz = (d[o + 10]! - d[o + 2]!) * 0.5;
      _shimmerSphere.center.set(d[o]! + hx, d[o + 1]! + hy, d[o + 2]! + hz);
      _shimmerSphere.radius = Math.hypot(hx, hy, hz) + radius;
    } else {
      const cy = d[o + 1]! + (kind > 0.5 ? 0 : radius * 0.35 + age * 1.5);
      _shimmerSphere.center.set(d[o]!, cy, d[o + 2]!);
      _shimmerSphere.radius = radius * 1.15;
    }
    if (_shimmerFrustum.intersectsSphere(_shimmerSphere)) return true;
  }
  return false;
}

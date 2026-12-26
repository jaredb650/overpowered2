import * as THREE from 'three';
import { COMMON_VERT, OUTPUT_FRAG, SOFT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { FrameGrab } from './frameGrab';
import { ORDER, type FxUniforms } from './shared';

/**
 * The wall of a pressure wave: a thin shell of squeezed air that leaves a blast at a set speed, like the condensation
 * shock of a big blast filmed from afar. What reads is the air bending what is behind it toward the shell's limb; over
 * that lies a faint, patchy white haze only where the eye looks along the shell, a hairline at its very edge and a low
 * haze where it meets the ground. No fill face on and nothing brighter than white. All of it falls off as (1 - age)^1.5. One instance a wave; its size is a function of time in the vertex shader on the world clock, so nothing is
 * touched after it is added and the gameplay wave (weapons/pressure.ts), which leaves at the same speed, stays with it.
 *
 *   aP  centre xyz, birth              aS  speed m/s, reach m, opacity, refraction
 *   aF  floor y, start radius m, life s, warmth (0 cold vapour .. 1 lit by the fireball; -1 - warmth marks a sonic wall)
 *
 * A sonic wall (thermobaric only) is the exception to the faint look: a torn, bright white ridge at the limb and along the
 * ground with a ragged skirt over it and a hard kick of bent, darkened air behind, held until it reaches the edge.
 */
const ATTRS = ['aP', 'aS', 'aF'] as const;

/** Shells at once, one to a wave. A rocket's lasts under half a second and a bomb's about one. */
export const SHOCK_WALL_CAP = 24;

const VERT = /* glsl */ `
attribute vec4 aP;
attribute vec4 aS;
attribute vec4 aF;
varying vec3 vN;
varying vec3 vV;
varying vec3 vDir;
varying vec4 vK;
varying vec3 vH;
varying float vViewZ;
varying float vBoom;
varying float vSonic;
${COMMON_VERT}

void main() {
  float age = uTime - aP.w;
  float life = aF.z;
  if (age < 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float k = age / life;
  float sonic = step(aF.w, -0.5);
  float r;
  float boom = 0.0;
  if (aS.x >= 0.0) {
    r = aF.y + aS.x * age;
    if (sonic > 0.5) {
      // The air crosses the footprint at game speed. Let its condensation break up at
      // the edge for a few frames, even if the whole charge fits inside one step.
      float travel = (aS.y - aF.y) / max(aS.x, 0.01);
      float tail = clamp((age - travel) / max(life - travel, 0.001), 0.0, 1.0);
      r = min(r, aS.y) + aS.y * 0.09 * tail;
      k = 0.8 * min(age / max(travel, 0.001), 1.0) + 0.2 * tail;
    }
  } else {
    // Ease-out expansion (flying knee boom): fastest at the start, reaching full size by -aS.x s, then drifting gently as it fades.
    boom = 1.0;
    float expandTime = max(-aS.x, 0.01);
    float u = clamp(age / expandTime, 0.0, 1.0);
    float inv = 1.0 - u;
    float ease = 1.0 - inv * inv * inv;
    float drift = max(0.0, (age - expandTime) / max(life - expandTime, 0.01)) * 0.08;
    r = aF.y + (aS.y - aF.y) * (ease + drift);
  }
  // A shell that trails another starts behind the centre: nothing to draw until it has come through.
  if (r <= 0.02) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // The front is not a perfect ball: it bulges and lags in banks, each shell its own way, more as it spreads and thins.
  float seed = aP.x * 1.7 + aP.z * 2.3 + aF.y * 3.1;
  float bank = sin(position.x * 6.3 + seed) * sin(position.y * 5.1 + seed * 1.7) * sin(position.z * 5.7 - seed * 0.6)
    + 0.5 * sin(position.x * 13.0 - seed * 2.0) * sin(position.z * 11.0 + seed) * sin(position.y * 9.0 + 1.3);
  r *= 1.0 + bank * mix(0.005 + 0.011 * k, 0.012 + 0.012 * k, sonic);
  vec3 world = aP.xyz + position * r;
  vec4 view = viewMatrix * vec4(world, 1.0);
  vN = mat3(viewMatrix) * position;
  vV = -view.xyz;
  vDir = position;
  vK = vec4(k, aS.z, aS.w, mix(aF.w, -1.0 - aF.w, sonic));
  // Height above the floor in wave radii, the radius, and a seed so no two walls streak alike.
  vH = vec3((world.y - aF.x) / max(r, 0.001), r, seed);
  vViewZ = view.z;
  vBoom = boom;
  vSonic = sonic;
  gl_Position = projectionMatrix * view;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uGrab;
uniform vec2 uGrabRes;
uniform vec2 uGrabEdge;
uniform float uHasGrab;
varying vec3 vN;
varying vec3 vV;
varying vec3 vDir;
varying vec4 vK;
varying vec3 vH;
varying float vViewZ;
varying float vBoom;
varying float vSonic;
${SOFT_FRAG}

float swHash(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.7, 53.3))) * 43758.5453); }
float swNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(swHash(i), swHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(swHash(i + vec3(0.0, 1.0, 0.0)), swHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(swHash(i + vec3(0.0, 0.0, 1.0)), swHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(swHash(i + vec3(0.0, 1.0, 1.0)), swHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z
  );
}

void main() {
  float k = vK.x;
  vec3 N = normalize(vN);
  vec3 V = normalize(vV);
  // 0 seen face on, 1 at the limb. A thin shell is only seen where the eye looks along it: at the limb.
  float f = 1.0 - abs(dot(N, V));
  if (f < 0.25 && vH.x > (vSonic > 0.5 ? 0.36 : 0.22)) discard;
  float limb = smoothstep(0.5, 1.0, f);
  limb *= limb;
  // The leading front: a hairline at the very edge.
  float edge = smoothstep(0.955, 0.997, f);
  // Torn, not a perfect bubble: patches and streaks of condensation that run with the wave.
  vec3 d = normalize(vDir);
  vec3 q = d * (3.2 + vH.y * 0.1) + vec3(vH.z, k * 1.6, -vH.z);
  float tear = swNoise(q) * 0.55 + swNoise(q * 2.7 + 3.1) * 0.3 + swNoise(q * 6.1) * 0.15;
  float mist = smoothstep(0.32, 0.78, tear);
  // A faint low haze where it shears the ground.
  float low = 1.0 - smoothstep(0.0, 0.22, vH.x);
  float skirt = low * low * step(-0.04, vH.x);
  // Sudden, then thinning fast as it grows: (1 - k)^1.5 of its strength, a third of it by the time it is halfway out.
  float left = 1.0 - k;
  float fade = smoothstep(0.0, 0.03, k) * left * sqrt(left);
  // The bending outlives the haze a little: the air is still squeezed after the mist has gone.
  float fadeB = smoothstep(0.0, 0.03, k) * pow(left, 1.3);
  // Thin bright rim for the ease-out knee boom so the expanding shell reads sharply against any room.
  float rim = vBoom * smoothstep(0.92, 0.996, f);
  float vapour = clamp(
    (limb * (0.06 + 0.46 * mist) + edge * (0.16 + 0.24 * mist) + skirt * 0.14 * mist + rim * 0.56) * fade * vK.y,
    0.0, mix(0.5, 0.8, vBoom)
  );
  float bend = smoothstep(0.25, 0.97, f) * (0.75 + 0.5 * mist) * fadeB * vK.z;
  float kick = 0.0;
  float soft = 0.8;
  if (vSonic > 0.5) {
    // The vertex shader reserves the last fifth of k for the fading condensation.
    float hold = smoothstep(0.0, 0.03, k) * (1.0 - smoothstep(0.8, 1.0, k));
    // Tears stand upright: fine round the wave, stretched up it.
    vec3 t = d * vec3(13.0, 4.0, 13.0) + vec3(vH.z, -k * 2.0, vH.z);
    float rag = smoothstep(0.2, 0.8, swNoise(t) * 0.6 + swNoise(t * 2.6 + 5.3) * 0.4);
    float h = vH.x;
    float ground = smoothstep(-0.04, 0.0, h);
    float top = mix(0.05, 0.19, rag);
    float curtain = ground * (1.0 - smoothstep(top * 0.5, top, h));
    float ridge = ground * (1.0 - smoothstep(0.015, 0.04 + 0.045 * rag, h));
    // A few percent of the radius thick with a torn inner edge, and weaker overhead so it reads as a front, not a bubble.
    float lip = smoothstep(0.59 + 0.23 * rag, 0.94, f) * (0.46 + 0.54 * rag) * mix(1.0, 0.52, smoothstep(0.2, 0.9, d.y));
    // Break the upper rim into wisps as the wave passes. Keep a thinner kick at the floor.
    float wisps = 1.0 - smoothstep(0.8, 0.94, k) * (1.0 - rag * mist);
    vapour = max(lip * wisps, max(ridge * (0.42 + 0.39 * rag), curtain * (0.22 + 0.34 * mist)));
    vapour = min(vapour * vK.y, 0.85) * hold;
    kick = max(smoothstep(0.3, 0.75, f) * wisps, ground * (1.0 - smoothstep(top, top + 0.08, h))) * hold;
    bend = kick * (0.75 + 0.5 * mist) * vK.z;
    soft = 0.25;
  }
  float m = max(vapour, min(bend * 4.0, 1.0)) * softFade(vViewZ, soft);
  if (m <= 0.004) discard;

  // Pale, cold condensation, never brighter than white: no bloom off it. The fireball only tints its first moments.
  vec3 cold = vec3(0.86, 0.9, 0.95);
  vec3 lit = vec3(0.95, 0.88, 0.8);
  vec3 col = mix(cold, lit, vK.w * left * left * left * 0.6);
  // Crisp cold-white sheen right on the knee boom's leading rim.
  col = mix(col, vec3(0.95, 0.98, 1.02), rim * 0.72);
  // The sonic ridge has to beat fire behind it, so it alone goes a little over white.
  if (vSonic > 0.5) col = vec3(1.46, 1.5, 1.56);

  vec3 scene = col;
  float through = 0.0;
  if (uHasGrab > 0.5) {
    vec2 uv = gl_FragCoord.xy / uGrabRes;
    // Bent toward the limb, with a ripple from the same patches so it reads as moving air, not glass.
    vec2 off = (N.xy * 0.034 + (vec2(tear, swNoise(q * 1.9 + 7.0)) - 0.5) * 0.008) * bend;
    // Extra throw, and a shove upward where the skirt faces the eye and the normal alone would bend nothing.
    if (vSonic > 0.5) off = off * 1.45 + vec2(0.0, 0.015) * bend * (1.0 - f);
    scene = vec3(
      texture2D(uGrab, clamp(uv + off * 1.04, vec2(0.001), uGrabEdge)).r,
      texture2D(uGrab, clamp(uv + off, vec2(0.001), uGrabEdge)).g,
      texture2D(uGrab, clamp(uv + off * 0.96, vec2(0.001), uGrabEdge)).b
    );
    // Squeezed air is a shade darker right at the sonic front, which sets the white ridge off from the fire.
    scene *= 1.0 - 0.3 * kick;
    through = 1.0;
  }
  float a = through > 0.5 ? vapour / max(m, 0.001) : 1.0;
  float alpha = through > 0.5 ? m : vapour * softFade(vViewZ, soft);
  gl_FragColor = vec4(mix(scene, col, clamp(a, 0.0, 1.0)) * alpha, alpha);
  ${OUTPUT_FRAG}
}
`;

export class ShockWallLayer {
  readonly ring: InstanceRing;
  private readonly material: THREE.ShaderMaterial;
  private readonly grab = new FrameGrab();

  constructor(scene: THREE.Scene, private readonly uniforms: FxUniforms, cap = SHOCK_WALL_CAP) {
    this.ring = new InstanceRing(new THREE.SphereGeometry(1, 96, 48), cap, ATTRS);
    this.ring.lifeAt = 10;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        ...uniforms,
        uGrab: { value: null },
        uGrabRes: { value: new THREE.Vector2(1, 1) },
        uGrabEdge: { value: new THREE.Vector2(0.999, 0.999) },
        uHasGrab: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(this.ring.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = ORDER.shimmer + 1;
    mesh.name = 'fx.shockwall';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.onBeforeRender = this.copyFrame;
    this.ring.object = mesh;
    scene.add(mesh);
  }

  /** The frame so far, copied right before the walls draw: only while one is alive, so an idle frame pays nothing. */
  private readonly copyFrame = (renderer: THREE.WebGLRenderer): void => {
    const fallback = this.uniforms.uDepthRes.value;
    const snap = this.grab.capture(renderer, fallback.x, fallback.y);
    const u = this.material.uniforms;
    if (!snap) {
      u.uHasGrab!.value = 0;
      return;
    }
    u.uGrab!.value = snap.texture;
    (u.uGrabRes!.value as THREE.Vector2).set(snap.width, snap.height);
    (u.uGrabEdge!.value as THREE.Vector2).set((snap.viewWidth - 0.5) / snap.width, (snap.viewHeight - 0.5) / snap.height);
    u.uHasGrab!.value = 1;
  };

  /** Compiled in once the renderer publishes depth, so the wall fades into the ground instead of cutting a line on it. */
  enableSoftDepth(): void {
    if (this.material.defines!.SOFT_DEPTH) return;
    this.material.defines!.SOFT_DEPTH = 1;
    this.material.needsUpdate = true;
  }

  /**
   * A wall leaving (x, y, z) at `speed` m/s from `start` m out to `reach` m. `opacity` scales the white of it and
   * `refraction` the bending; `warmth` (0..1) tints its first moments with the fireball's light.
   * `sonic` draws the bright torn thermobaric front instead (`warmth` is then unused by the look), stored as `-1 - warmth`.
   */
  add(
    x: number, y: number, z: number, birth: number, speed: number, reach: number, floorY: number,
    opacity = 1, refraction = 1, start = 0, warmth = 0, sonic = false,
  ): void {
    const d = this.ring.data;
    const life = Math.max(0.01, (reach - start) / Math.max(speed, 0.01)) + (sonic ? 0.085 : 0);
    const o = this.ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = speed;
    d[o + 5] = reach;
    d[o + 6] = opacity;
    d[o + 7] = refraction;
    d[o + 8] = floorY;
    d[o + 9] = start;
    d[o + 10] = life;
    d[o + 11] = sonic ? -1 - warmth : warmth;
  }

  /**
   * A violent ease-out wall (flying knee boom): blasts from `start` m to `reach` m radius in `expand` s (fastest at the
   * start), then fades out by `life` s with a crisp thin bright rim. Encoded by a negative `aS.x` (`-expand`).
   */
  addEaseOut(
    x: number, y: number, z: number, birth: number, expand: number, life: number, reach: number, floorY: number,
    opacity = 1, refraction = 1.2, start = 0, warmth = 0.2,
  ): void {
    const d = this.ring.data;
    const span = Math.max(0.01, life);
    const o = this.ring.alloc(birth + span);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = -Math.max(0.01, expand);
    d[o + 5] = reach;
    d[o + 6] = opacity;
    d[o + 7] = refraction;
    d[o + 8] = floorY;
    d[o + 9] = start;
    d[o + 10] = span;
    d[o + 11] = warmth;
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}

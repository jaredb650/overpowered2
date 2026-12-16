import * as THREE from 'three';
import { CONTACT_FRAGMENT, CONTACT_SITES, CONTACT_UNIFORMS } from '../contactVisibility';
import { COMMON_VERT, OUTPUT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { quad } from '../gpu/shapes';
import { ORDER, type FxUniforms, type Rgb } from './shared';

/**
 * Explosion cores and impact pops use a polygon star
 * with a flat white-hot inner star, not a soft sprite, so one frame of it already reads as a shape.
 * Muzzle layers use the same records with a separate flow-field shader.
 *
 *   aP  position xyz, birth         aC  HDR colour rgb, life
 *   aS  size, rotation, points (0 = disc), inner radius
 *   aD  axis xyz, axial length (0 = camera-facing; > 0 = a petal along the axis)
 *   aE  scale at end of life, white core size, core gain, seed
 */
const ATTRS = ['aP', 'aC', 'aS', 'aD', 'aE'] as const;

const VERT = /* glsl */ `
attribute vec4 aP;
attribute vec4 aC;
attribute vec4 aS;
attribute vec4 aD;
attribute vec4 aE;
varying vec3 vColor;
varying vec2 vUv;
varying vec4 vShape;
varying vec2 vCore;
varying float vAge;
${COMMON_VERT}

void main() {
  float age = uTime - aP.w;
  float life = aC.w;
  if (age < 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float k = age / life;
  vAge = k;
  float s = aS.x * mix(1.0, aE.x, k);
  vec2 corner = position.xy;

  vec4 view;
  if (aD.w > 0.0) {
    vec3 axis = aD.xyz;
    vec3 toCam = normalize(cameraPosition - aP.xyz);
    vec3 side = normalize(cross(axis, toCam) + vec3(1e-4, 0.0, 0.0));
    vec3 world = aP.xyz + axis * (corner.y * 0.5 + 0.5) * aD.w * mix(1.0, aE.x, k) + side * corner.x * s;
    view = viewMatrix * vec4(world, 1.0);
  } else {
    float c = cos(aS.y), sn = sin(aS.y);
    view = viewMatrix * vec4(aP.xyz, 1.0);
    vec2 ray = vec2(corner.x * c - corner.y * sn, corner.x * sn + corner.y * c);
    #ifdef OP2_FRESH_CONTACT
      if (uContactBurst && aS.z > 0.5 && view.z < -0.05) {
        // Project the root in tenths of the active viewport height. This
        // remains correct at reduced resolution, where uRes is canvas size.
        float f = projectionMatrix[1][1] / -view.z;
        float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
        vec2 center = (view.xy * f + vec2(aspect, 1.0)) * 5.0;
        float pulse = 0.0;
        for (int i = 0; i < ${CONTACT_SITES}; i++) {
          if (i >= uContactCount) break;
          vec4 site = uContactSites[i];
          vec2 delta = center - site.xy * sqrt(uContactDepth.w);
          pulse = max(pulse, site.w * (1.0 - smoothstep(0.8, 3.0, dot(delta, delta))));
        }
        // Restore energy to the sides of large overlapping stars. The two
        // opposite corners move equally, keeping the root at the same pixel.
        pulse *= smoothstep(0.20, 0.33, f * s);
        vec2 wing = vec2(-view.y, view.x);
        ray += wing * dot(wing, ray) * (0.19 * pulse / max(0.0001, dot(wing, wing)));
        ray *= 1.0 + 0.025 * pulse;
      }
    #endif
    view.xy += ray * s;
  }
  gl_Position = projectionMatrix * view;
  vUv = corner;
  vColor = aC.rgb;
  vShape = vec4(aS.z, aS.w, aD.w > 0.0 ? 1.0 : 0.0, aE.w);
  vCore = aE.yz;
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying vec2 vUv;
varying vec4 vShape;
varying vec2 vCore;

float hash(float n) { return fract(sin(n) * 43758.5453); }

/** Signed distance to a straight-edged star whose spike lengths vary by sector. Negative inside. */
float star(vec2 p, float n, float inner, float seed) {
  float seg = 6.2831853 / n;
  float ang = atan(p.y, p.x) + 3.14159265;
  float sector = floor(ang / seg + 0.5);
  float a = ang - sector * seg;
  float tipLen = 0.56 + 0.44 * hash(mod(sector, n) * 7.13 + seed * 31.7);
  float r = length(p);
  vec2 q = r * vec2(cos(a), abs(sin(a)));
  vec2 tip = vec2(tipLen, 0.0);
  vec2 notch = inner * vec2(cos(seg * 0.5), sin(seg * 0.5));
  vec2 e = notch - tip;
  return ((q.x - tip.x) * e.y - (q.y - tip.y) * e.x) / length(e);
}

float shape(vec2 p, float scale) {
  vec2 q = p / scale;
  float d;
  if (vShape.z > 0.5) {
    // Flame petal: fat near the root, tapering to a sharp tip.
    float y = q.y * 0.5 + 0.5;
    float half_ = sqrt(max(y, 0.0)) * (1.0 - y) * 2.1;
    d = (abs(q.x) - half_) * 0.5;
    if (y < 0.0 || y > 1.0) d = 1.0;
  } else if (vShape.x < 0.5) {
    d = length(q) - 0.98;
  } else {
    d = star(q, vShape.x, vShape.y, vShape.w);
  }
  return d * scale;
}

void main() {
  float d = shape(vUv, 1.0);
  float aa = max(fwidth(d), 1e-4);
  float a = 1.0 - smoothstep(-aa, aa * 0.5, d);
  if (a <= 0.003) discard;
  float dc = shape(vUv, max(vCore.x, 0.001));
  float ac = 1.0 - smoothstep(-aa, aa * 0.5, dc);
  vec3 col = mix(vColor, vec3(vCore.y), ac);
  #ifdef OP2_FRESH_CONTACT
    // Pull the glare back from a fresh break, keeping the star's outline.
    float open = op2Parting();
    if (uContactBurst) {
      // Overlapping white cores drive the broad halo. Compress the peak
      // before adding the layers and retain a narrow hot edge on each ray.
      float spill = smoothstep(0.0, 1.0, open);
      float flare = smoothstep(0.055, 1.0, 2.0 * (1.0 - open));
      float peak = max(col.r, max(col.g, col.b));
      float rim = smoothstep(-0.05, -0.005, d);
      col *= mix(0.0005, 1.0, flare * flare) / (1.0 + 1.5 * peak * spill);
      col *= 1.0 + 1.75 * rim * spill;
    } else {
      col *= mix(1.0, 0.006, open * (2.0 - open));
    }
  #endif
  gl_FragColor = vec4(col * a, 0.0);
  ${OUTPUT_FRAG}
}
`;

// A small radial ignition seen head-on and sheets of gas seen in profile. Advect the
// fine field through the broad folds so each pulse breaks up as it cools.
const MUZZLE_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec3 vColor;
varying vec2 vUv;
varying vec4 vShape;
varying vec2 vCore;
varying float vAge;

void main() {
  bool jet = vShape.z > 0.5;
  float k = vAge;
  vec2 p = vUv;
  float h = p.y * 0.5 + 0.5;
  vec2 seed = vec2(0.29 + 0.42 * vShape.w, 0.75);
  vec2 flowUV = jet ? vec2(p.x * 0.14, p.y * 0.13 - 0.13 * (k - 0.5))
                    : p * (0.19 - 0.06 * k);
  vec4 flow = texture2D(uAtlas, seed + flowUV) - 0.5;
  vec4 fine = texture2D(uAtlas, vec2(1.0 - seed.x, 0.75) + p * vec2(0.22, 0.15)
                          + 0.11 * flow.rg - vec2(0.0, 0.06 * (k - 0.5))) - 0.5;
  float n = flow.b + 0.68 * fine.b + 0.43 * fine.a;
  float edge = 1.0 - smoothstep(0.72, 1.0, max(abs(p.x), abs(p.y)));
  float gas;
  if (jet) {
    float x = abs(p.x + (flow.r * 0.68 + fine.g * 0.26) * h);
    gas = 1.0 - x * (1.75 - 0.8 * h) - h * 1.1 + n * (0.45 + h);
    edge = smoothstep(0.0, 0.024, h) * (1.0 - smoothstep(0.73, 1.0, max(abs(p.x), p.y)));
  } else {
    float r = length(p);
    gas = 0.94 - 1.91 * r + (n + 0.35 * flow.g) * (0.45 + 1.22 * r);
    edge *= 1.0 - smoothstep(0.63, 1.0, r);
  }
  gas -= 0.42 * k;
  float glow = smoothstep(-0.34, 0.62, gas);
  float heat = smoothstep(0.12, 0.96, gas);
  vec3 rim = vColor * mix(vec3(1.0, 0.48, 0.16), vec3(1.0), step(vColor.r, vColor.b));
  vec3 color = rim * (0.06 * glow + 0.84 * glow * glow) + vec3(vCore.y) * heat * heat;
  #ifdef OP2_FRESH_CONTACT
    float open = op2Parting();
    color *= mix(1.0, 0.006, open * (2.0 - open));
  #endif
  gl_FragColor = vec4(color * edge * (1.0 - smoothstep(0.05, 1.0, k)), 0.0);
  ${OUTPUT_FRAG}
}
`;

export interface FlashOpts {
  points?: number;
  inner?: number;
  rotation?: number;
  endScale?: number;
  core?: number;
  coreGain?: number;
  delay?: number;
}

export class FlashLayer {
  readonly ring: InstanceRing;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, cap = 256, name = 'fx.flashes', atlas?: THREE.Texture) {
    this.ring = new InstanceRing(quad(), cap, ATTRS, true);
    this.ring.lifeAt = 7;
    const fragment = atlas ? MUZZLE_FRAG : FRAG;
    const inView = name === 'fx.muzzleView';
    const material = new THREE.ShaderMaterial({
      vertexShader: inView ? CONTACT_UNIFORMS + VERT : VERT,
      fragmentShader: inView ? '#define OP2_CONTACT_VIEW\n#define OP2_CONTACT_FLASH\n' + CONTACT_FRAGMENT + fragment : fragment,
      uniforms: atlas ? { ...uniforms, uAtlas: { value: atlas } } : { ...uniforms },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(this.ring.geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = ORDER.flashes;
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  /** A camera-facing star or disc. `points` 0 is a disc. */
  star(
    x: number, y: number, z: number, color: Rgb, size: number, birth: number, life: number,
    points: number, inner: number, endScale = 0.6, core = 0.5, coreGain = 8,
  ): void {
    const d = this.ring.data;
    const o = this.ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = color.r;
    d[o + 5] = color.g;
    d[o + 6] = color.b;
    d[o + 7] = life;
    d[o + 8] = size;
    d[o + 9] = Math.random() * 6.2832;
    d[o + 10] = points;
    d[o + 11] = inner;
    d[o + 12] = 0;
    d[o + 13] = 0;
    d[o + 14] = 0;
    d[o + 15] = 0;
    d[o + 16] = endScale;
    d[o + 17] = core;
    d[o + 18] = coreGain;
    d[o + 19] = Math.random();
  }

  /** A flame petal from the point along `dir`. `width` is half the root width. */
  petal(
    x: number, y: number, z: number, dx: number, dy: number, dz: number, color: Rgb, length: number,
    width: number, birth: number, life: number, endScale = 0.7, core = 0.55, coreGain = 8,
  ): void {
    const d = this.ring.data;
    const o = this.ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = color.r;
    d[o + 5] = color.g;
    d[o + 6] = color.b;
    d[o + 7] = life;
    d[o + 8] = width;
    d[o + 9] = 0;
    d[o + 10] = 0;
    d[o + 11] = 0;
    d[o + 12] = dx;
    d[o + 13] = dy;
    d[o + 14] = dz;
    d[o + 15] = length;
    d[o + 16] = endScale;
    d[o + 17] = core;
    d[o + 18] = coreGain;
    d[o + 19] = Math.random();
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}

import * as THREE from 'three';
import { COMMON_VERT, OUTPUT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { ORDER, type FxUniforms, type Rgb } from './shared';

/**
 * Sword trails. A crescent on the swing plane: its head wipes through the arc fast, its tail chases
 * it, and the blade's outer edge stays a hot hairline while the sheet behind it is thin colour.
 *
 *   aP  centre xyz, birth      aU  start direction * radius xyz, life
 *   aV  in-plane perpendicular * radius xyz, arc radians
 *   aC  HDR colour rgb, width as a fraction of radius
 *   aS  sheet opacity, wipe fraction of life, edge gain, blood start arc frac (>= 1.5 = clean)
 */
const ATTRS = ['aP', 'aU', 'aV', 'aC', 'aS'] as const;
const STATIONS = 32;

const VERT = /* glsl */ `
attribute vec4 aP;
attribute vec4 aU;
attribute vec4 aV;
attribute vec4 aC;
attribute vec4 aS;
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vSheet;
varying vec2 vArcBlood;
${COMMON_VERT}

void main() {
  float age = uTime - aP.w;
  float life = aU.w;
  if (age < 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float k = age / life;
  float head = min(k / aS.y, 1.0);
  head = 1.0 - (1.0 - head) * (1.0 - head);
  float tail = clamp((k - aS.y * 0.5) / (1.0 - aS.y * 0.5), 0.0, 1.0);
  tail = tail * tail;

  // position.y spans the visible part of the arc, so every station is used at every moment.
  float t = mix(tail, head, position.y);
  float env = pow(max(sin(position.y * 3.14159265), 0.0), 0.85);
  float a = t * aV.w;
  float radial = 1.0 - position.x * aC.w * env * (1.0 - k * 0.4);
  vec3 world = aP.xyz + (aU.xyz * cos(a) + aV.xyz * sin(a)) * radial;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  vColor = aC.rgb;
  vUv = vec2(position.x, position.y);
  vSheet = vec3(aS.x * (1.0 - k), aS.z, k);
  vArcBlood = vec2(t, aS.w);
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vSheet;
varying vec2 vArcBlood;
void main() {
  float k = vSheet.z;
  float arcEnv = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
  float aa = fwidth(vUv.x) * 1.35;
  float fade = (1.0 - k * 0.75) * arcEnv;

  // Razor-sharp leading steel-glint edge that tapers to points at both ends.
  float edge = (1.0 - smoothstep(0.0, 0.045 + aa, vUv.x)) * fade;
  // Secondary fine air-shear filament trailing closely behind the leading edge.
  float filament = exp(-pow((vUv.x - 0.14) / 0.045, 2.0)) * fade;
  // Delicate anisotropic velocity striations across a steep feathery wake.
  float stria = 0.72 + 0.28 * sin(vUv.x * 42.0 + vUv.y * 6.0) * sin(vUv.x * 19.0 - vUv.y * 3.0);
  float sheet = pow(1.0 - vUv.x, 3.2) * stria * arcEnv * vSheet.x;

  vec3 glint = mix(vColor, vec3(1.0), 0.72) * (vSheet.y * edge);
  vec3 shear = vColor * (sheet + filament * (0.38 * vSheet.x + 0.16 * vSheet.y));
  vec3 cleanRgb = shear + glint;

  // Blood transition along the arc: clean original colour before entry, deep arterial blood after entry.
  float t = vArcBlood.x;
  float bloodAt = vArcBlood.y;
  float blood = 0.0;
  if (bloodAt < 1.5) {
    float streakOff = (sin(vUv.x * 26.0 + t * 18.0) * 0.5 + sin(vUv.x * 53.0 - t * 9.0) * 0.5) * 0.025 * vUv.x;
    blood = smoothstep(bloodAt - 0.025 + streakOff, bloodAt + 0.055 + streakOff, t);
  }

  float bStreak = 0.74 + 0.26 * sin(vUv.x * 34.0 - t * 22.0) * sin(vUv.x * 61.0 + t * 11.0);
  float bBody = pow(1.0 - vUv.x, 2.0) * bStreak * arcEnv * (1.0 - k * 0.65);
  float bloodAlpha = clamp((bBody * 0.88 + filament * 0.55 + edge * 0.94) * blood, 0.0, 0.92);
  // Keep red below Khronos Neutral's salmon threshold so bright skies and dark interiors both read rich crimson.
  vec3 bloodCol = mix(vec3(0.46, 0.006, 0.007), vec3(0.95, 0.022, 0.016), clamp(edge * 1.15 + filament * 0.55, 0.0, 1.0));
  vec3 bloodRgb = bloodCol * bloodAlpha + vec3(0.42, 0.010, 0.008) * edge * blood;

  vec3 rgb = mix(cleanRgb, bloodRgb, blood);
  gl_FragColor = vec4(rgb, bloodAlpha);
  ${OUTPUT_FRAG}
}
`;

function strip(): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= STATIONS; i++) {
    const t = i / STATIONS;
    pos.push(0, t, 0, 1, t, 0);
    if (i < STATIONS) {
      const b = i * 2;
      idx.push(b, b + 1, b + 3, b, b + 3, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export class SlashLayer {
  readonly ring: InstanceRing;
  private nextTag = 1;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, cap = 48) {
    this.ring = new InstanceRing(strip(), cap, ATTRS, true);
    this.ring.lifeAt = 7;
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
    mesh.renderOrder = ORDER.slashes;
    mesh.name = 'fx.slashes';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  add(
    centre: THREE.Vector3, startDir: THREE.Vector3, perp: THREE.Vector3, radius: number, arc: number,
    color: Rgb, width: number, birth: number, life: number, sheet: number, wipe: number, edgeGain: number,
    bloodAt = 2,
  ): number {
    const tag = this.nextTag;
    this.nextTag = tag >= 0x7fffffff ? 1 : tag + 1;
    this.ring.setAllocTag(tag);
    const d = this.ring.data;
    const o = this.ring.alloc(birth + life);
    this.ring.setAllocTag(0);
    d[o] = centre.x;
    d[o + 1] = centre.y;
    d[o + 2] = centre.z;
    d[o + 3] = birth;
    d[o + 4] = startDir.x * radius;
    d[o + 5] = startDir.y * radius;
    d[o + 6] = startDir.z * radius;
    d[o + 7] = life;
    d[o + 8] = perp.x * radius;
    d[o + 9] = perp.y * radius;
    d[o + 10] = perp.z * radius;
    d[o + 11] = arc;
    d[o + 12] = color.r;
    d[o + 13] = color.g;
    d[o + 14] = color.b;
    d[o + 15] = width;
    d[o + 16] = sheet;
    d[o + 17] = wipe;
    d[o + 18] = edgeGain;
    d[o + 19] = bloodAt;
    return tag;
  }

  /** Marks an active slash bloody from normalized arc fraction `bloodAt` (0..1) onward, keeping the earliest entry point. */
  stain(tag: number, bloodAt: number): void {
    if (tag <= 0) return;
    const clamped = Math.max(0, Math.min(1, bloodAt));
    const d = this.ring.data;
    this.ring.updateTag(tag, (_slot, o) => {
      const cur = d[o + 19]!;
      if (clamped < cur) {
        d[o + 19] = clamped;
        return true;
      }
      return false;
    });
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}

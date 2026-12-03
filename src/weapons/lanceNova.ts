/**
 * The look of the Lance's beam + plasma ball combo that the particle layers cannot give: one body of light the size of the
 * blast. Drawn by `lanceComboFx` (lance.ts), on the screen that set it off and on every co-op screen told of it (`lanceCombo*`
 * booms, net/world/booms.ts), on top of the `lanceCombo*` explosion recipes (fx/recipes/explosions.ts).
 *
 * Supports all 4 ball-mod variants (`plain`, `sticky`, `arc`, `implosion`) plus an `overcharged` orbital magenta-white tier:
 * - a white-hot boiling core that expands quickly and cools into its variant's palette over 1.9 s;
 * - an inner shock shell racing out to the full blast radius, bright at its rim so it reads as a front;
 * - an outer plasma shell past it, a tilted 3D equatorial corona ring, and a true circular shock ring along the floor.
 *
 * Pooled: `SLOTS` combos at once, the oldest reused, built once the first time (`warmNova` builds them early, while the gun
 * charges, so the programs are compiled before the first combo). Updated as the frame is drawn (render `beforeDraw`) and
 * only while one is alive. No allocation once built.
 */
import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { clamp, smoothstep } from '../core/math';
import type { LanceComboVariant } from './lanceMods';

const SLOTS = 6;
/** Seconds a combo's light lasts on the world clock. */
const LIFE = 1.95;
const DOWN = new THREE.Vector3(0, -1, 0);
/**
 * Seconds the nova burns at full strength whatever the distance: the hit of light. After it, a camera close to the blast
 * (inside its shells or near them) sees it dimmed to `NEAR_FLOOR` of its power within `NEAR_FADE` seconds, so the player can
 * still see after their own combo; from two and a half blast radii away it is drawn at full power throughout.
 */
const NEAR_HOLD = 0.1;
const NEAR_FADE = 0.15;
const NEAR_FLOOR = 0.16;
/** The core is the body of light that fills the view when the blast throws the player just outside it: dimmed further. */
const NEAR_CORE_FLOOR = 0.015;

const VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vView;
varying vec3 vObj;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  vObj = position;
  gl_Position = projectionMatrix * mv;
}`;

/** The core: white where it faces the eye, its colour at the rim, boiling. */
const CORE_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uPower;
varying vec3 vN;
varying vec3 vView;
varying vec3 vObj;
void main() {
  float f = abs(dot(normalize(vN), normalize(vView)));
  // Plasma boiling over its face: three drifting sine fields, so the ball never reads as a smooth bubble.
  float n = sin(vObj.x * 13.0 + vObj.y * 5.0 + uTime * 23.0) * sin(vObj.y * 17.0 - vObj.z * 4.0 - uTime * 31.0)
    + 0.6 * sin(vObj.z * 29.0 + vObj.x * 11.0 + uTime * 41.0) * sin(vObj.y * 23.0 + uTime * 19.0);
  float boil = 0.55 + 0.45 * clamp(0.5 + 0.5 * n, 0.0, 1.0);
  vec3 c = uRim * pow(f, 0.8) * boil + uCore * pow(f, 2.6) * (0.7 + 0.3 * boil);
  gl_FragColor = vec4(c * uPower, 1.0);
}`;

/** A shell: nearly clear face on, bright where it is seen edge on, so the eye reads a front and not a ball. */
const SHELL_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uPower;
varying vec3 vN;
varying vec3 vView;
varying vec3 vObj;
void main() {
  float f = abs(dot(normalize(vN), normalize(vView)));
  float edge = pow(1.0 - f, 3.0);
  float streak = 0.8 + 0.2 * sin(atan(vObj.z, vObj.x) * 24.0 + vObj.y * 9.0 - uTime * 12.0);
  vec3 c = uRim * (0.06 + edge * 1.4) * streak + uCore * pow(edge, 3.0) * 1.2;
  gl_FragColor = vec4(c * uPower, 1.0);
}`;

/** Circular shock ring on a unit XZ disc (`CircleGeometry` rotated -PI/2 about X), hot at its outer edge. */
const RING_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const RING_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uPower;
uniform float uBand;
varying vec2 vP;
void main() {
  float r = length(vP);
  float t = clamp((r - (1.0 - uBand)) / uBand, 0.0, 1.0);
  float a = smoothstep(0.0, 1.0, t) * (1.0 - smoothstep(0.92, 1.0, t));
  vec3 c = uRim * a + uCore * pow(a, 6.0);
  gl_FragColor = vec4(c * uPower, 1.0);
}`;

interface Palette {
  coreC: string; coreCG: number; coreR: string; coreRG: number;
  shAC: string; shACG: number; shAR: string; shARG: number;
  shBC: string; shBCG: number; shBR: string; shBRG: number;
  ringC: string; ringCG: number; ringR: string; ringRG: number;
  corC: string; corCG: number; corR: string; corRG: number;
}

const PALETTES: Readonly<Record<LanceComboVariant, Palette>> = {
  plain: {
    coreC: '#ffffff', coreCG: 5.5, coreR: '#2ef6ff', coreRG: 3.2,
    shAC: '#f0ffff', shACG: 3.5, shAR: '#3ff0ff', shARG: 3.0,
    shBC: '#e8fff4', shBCG: 2.0, shBR: '#1effa0', shBRG: 2.2,
    ringC: '#ffffff', ringCG: 3.0, ringR: '#38f2ff', ringRG: 2.6,
    corC: '#e8ffff', corCG: 2.8, corR: '#1effcc', corRG: 2.6,
  },
  sticky: {
    coreC: '#f4fff8', coreCG: 5.4, coreR: '#22ff88', coreRG: 3.6,
    shAC: '#e6fff0', shACG: 3.4, shAR: '#28ff90', shARG: 3.2,
    shBC: '#d8fff4', shBCG: 2.0, shBR: '#14d878', shBRG: 2.5,
    ringC: '#f0fff6', ringCG: 3.0, ringR: '#22ff88', ringRG: 2.8,
    corC: '#e8fff2', corCG: 2.8, corR: '#36ffaa', corRG: 2.8,
  },
  arc: {
    coreC: '#ffffff', coreCG: 6.2, coreR: '#62efff', coreRG: 3.8,
    shAC: '#f6fcff', shACG: 4.0, shAR: '#4ad8ff', shARG: 3.4,
    shBC: '#dceeff', shBCG: 2.4, shBR: '#3890ff', shBRG: 2.8,
    ringC: '#ffffff', ringCG: 3.4, ringR: '#60e8ff', ringRG: 3.0,
    corC: '#ffffff', corCG: 3.2, corR: '#58c8ff', corRG: 3.0,
  },
  implosion: {
    coreC: '#fff2ff', coreCG: 6.0, coreR: '#c46eff', coreRG: 3.8,
    shAC: '#f8e6ff', shACG: 3.8, shAR: '#b854ff', shARG: 3.4,
    shBC: '#e2d8ff', shBCG: 2.2, shBR: '#5e88ff', shBRG: 2.8,
    ringC: '#fff0ff', ringCG: 3.2, ringR: '#c868ff', ringRG: 3.0,
    corC: '#f8e6ff', corCG: 3.2, corR: '#d85eff', corRG: 3.2,
  },
};

interface Slot {
  live: boolean;
  born: number;
  radius: number;
  floorY: number;
  overcharged: boolean;
  readonly at: THREE.Vector3;
  readonly core: THREE.Mesh;
  readonly shellA: THREE.Mesh;
  readonly shellB: THREE.Mesh;
  readonly corona: THREE.Mesh;
  readonly ground: THREE.Mesh;
}

function material(frag: string, core: string, coreGain: number, rim: string, rimGain: number, vert = VERT, side: THREE.Side = THREE.FrontSide): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side, toneMapped: false, fog: false,
    uniforms: {
      uCore: { value: new THREE.Color(core).multiplyScalar(coreGain) },
      uRim: { value: new THREE.Color(rim).multiplyScalar(rimGain) },
      uTime: { value: 0 }, uPower: { value: 0 }, uBand: { value: 0.2 },
    },
  });
}

function tint(m: THREE.Mesh, core: string, coreGain: number, rim: string, rimGain: number): void {
  const u = (m.material as THREE.ShaderMaterial).uniforms;
  (u.uCore!.value as THREE.Color).set(core).multiplyScalar(coreGain);
  (u.uRim!.value as THREE.Color).set(rim).multiplyScalar(rimGain);
}

const easeOut = (k: number): number => 1 - (1 - clamp(k)) ** 3;

class NovaPool {
  private readonly slots: Slot[] = [];
  private readonly hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private registered = false;
  private warmFrames = 0;

  constructor(private readonly ctx: Ctx) {
    const sphere = new THREE.SphereGeometry(1, 40, 24);
    const disc = new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2);
    const scene = ctx.render.scene;
    for (let i = 0; i < SLOTS; i++) {
      const mesh = (geo: THREE.BufferGeometry, mat: THREE.ShaderMaterial, order: number): THREE.Mesh => {
        const m = new THREE.Mesh(geo, mat);
        m.frustumCulled = false;
        m.visible = false;
        m.renderOrder = order;
        m.name = 'lance.nova';
        scene.add(m);
        return m;
      };
      this.slots.push({
        live: false, born: 0, radius: 1, floorY: 0, overcharged: false, at: new THREE.Vector3(),
        core: mesh(sphere, material(CORE_FRAG, '#ffffff', 5.5, '#2ef6ff', 3.2), 30),
        shellA: mesh(sphere, material(SHELL_FRAG, '#f0ffff', 3.5, '#3ff0ff', 3.0, VERT, THREE.DoubleSide), 31),
        shellB: mesh(sphere, material(SHELL_FRAG, '#e8fff4', 2.0, '#1effa0', 2.2, VERT, THREE.DoubleSide), 31),
        corona: mesh(disc, material(RING_FRAG, '#e8ffff', 2.8, '#1effcc', 2.6, RING_VERT, THREE.DoubleSide), 31),
        ground: mesh(disc, material(RING_FRAG, '#ffffff', 3.0, '#38f2ff', 2.6, RING_VERT, THREE.DoubleSide), 31),
      });
    }
  }

  /** Draws every slot once at nothing, so their programs are compiled now and not on a combo's frame. */
  warm(): void {
    this.warmFrames = 2;
    for (const s of this.slots) {
      for (const m of [s.core, s.shellA, s.shellB, s.corona, s.ground]) {
        m.visible = true;
        m.scale.setScalar(1e-3);
        (m.material as THREE.ShaderMaterial).uniforms.uPower!.value = 0;
      }
    }
    this.register();
  }

  start(at: THREE.Vector3, radius: number, variant: LanceComboVariant = 'plain', overcharged = false): void {
    let slot = this.slots[0]!;
    for (const s of this.slots) {
      if (!s.live) { slot = s; break; }
      if (s.born < slot.born) slot = s;
    }
    slot.live = true;
    slot.born = this.ctx.time.elapsed;
    slot.radius = radius;
    slot.overcharged = overcharged;
    slot.at.copy(at);
    const ground = this.ctx.physics?.raycastInto?.(at, DOWN, radius, CG.World, this.hit) ? this.hit.point.y : at.y - radius;
    slot.floorY = ground;
    const p = PALETTES[variant];
    const boost = overcharged ? 1.28 : 1;
    tint(slot.core, p.coreC, p.coreCG * boost, overcharged ? '#f066ff' : p.coreR, p.coreRG * boost);
    tint(slot.shellA, p.shAC, p.shACG * boost, p.shAR, p.shARG * boost);
    tint(slot.shellB, p.shBC, p.shBCG * boost, overcharged ? '#e84dff' : p.shBR, p.shBRG * boost);
    tint(slot.corona, overcharged ? '#ffffff' : p.corC, p.corCG * boost, overcharged ? '#f055ff' : p.corR, p.corRG * boost);
    tint(slot.ground, p.ringC, p.ringCG * boost, p.ringR, p.ringRG * boost);
    // Tilt the equatorial corona disc slightly off horizontal so it reads boldly in 3D from any angle.
    slot.corona.rotation.set(0.32, (slot.born * 1.7) % 6.28, -0.24);
    this.register();
    this.update();
  }

  private register(): void {
    if (this.registered) return;
    this.ctx.render.beforeDraw?.add(this.update);
    this.registered = true;
  }

  private readonly update = (): void => {
    const now = this.ctx.time.elapsed;
    let any = false;
    if (this.warmFrames > 0 && --this.warmFrames === 0) {
      for (const s of this.slots) {
        if (!s.live) s.core.visible = s.shellA.visible = s.shellB.visible = s.corona.visible = s.ground.visible = false;
      }
    }
    for (const s of this.slots) {
      if (!s.live) continue;
      const a = now - s.born;
      if (a >= LIFE || a < 0) {
        s.live = false;
        s.core.visible = s.shellA.visible = s.shellB.visible = s.corona.visible = s.ground.visible = false;
        continue;
      }
      any = true;
      const R = s.radius;
      // Close to the blast, everything past its first tenth of a second is dimmed (see NEAR_HOLD).
      const camD = this.ctx.render.camera.position.distanceTo(s.at);
      const near = 1 - smoothstep(R * 0.5, R * 2.5, camD);
      const dim = near * clamp((a - NEAR_HOLD) / NEAR_FADE);
      const ov = (s.overcharged ? 1.18 : 1) * (1 - dim * (1 - NEAR_FLOOR));
      const coreOv = (s.overcharged ? 1.18 : 1) * (1 - dim * (1 - NEAR_CORE_FLOOR));
      // The core: white-hot bloom in a fifth of a second, then cooling and fading over nearly two seconds.
      const coreR = R * (0.14 + 0.44 * easeOut(a / 0.2) + 0.08 * clamp((a - 0.2) / 1.25));
      const corePower = (a < 0.14 ? 1.9 : 1.9 * (1 - clamp((a - 0.14) / (LIFE - 0.18))) ** 1.75) * coreOv;
      this.set(s.core, s.at, coreR, corePower, now);
      // The primary shock front: out to the full radius in a third of a second.
      const shockR = R * (0.08 + 0.98 * easeOut(a / 0.32));
      this.set(s.shellA, s.at, shockR, 1.55 * ov * (1 - clamp((a - 0.2) / 0.45)), now);
      // A slower outer plasma shell past it.
      const b = a - 0.06;
      const shellR = R * (0.05 + 1.28 * easeOut(b / 0.78));
      this.set(s.shellB, s.at, shellR, b < 0 ? 0 : 0.9 * ov * (1 - clamp((b - 0.35) / 0.85)), now);
      // The tilted 3D equatorial corona ring cutting across the detonation centre.
      const cor = s.corona;
      const corR = R * (0.14 + 1.22 * easeOut(a / 0.45));
      const corPow = 1.4 * ov * (1 - clamp((a - 0.24) / 0.65));
      cor.visible = corPow > 0.001;
      cor.position.copy(s.at);
      cor.scale.setScalar(Math.max(corR, 1e-3));
      cor.updateMatrixWorld();
      const cm = cor.material as THREE.ShaderMaterial;
      cm.uniforms.uPower!.value = corPow;
      cm.uniforms.uBand!.value = 0.3 - 0.2 * easeOut(a / 0.45);
      // The floor shock ring, out to the full radius, its band narrowing as it goes.
      const g = s.ground;
      const ringR = R * (0.1 + 0.98 * easeOut(a / 0.4));
      const floorPow = 1.35 * ov * (1 - clamp((a - 0.3) / 0.65)) * (s.at.y - s.floorY < R ? 1 : 0);
      g.visible = floorPow > 0.001;
      g.position.set(s.at.x, s.floorY + 0.08, s.at.z);
      g.scale.setScalar(Math.max(ringR, 1e-3));
      g.updateMatrixWorld();
      const gm = g.material as THREE.ShaderMaterial;
      gm.uniforms.uPower!.value = floorPow;
      gm.uniforms.uBand!.value = 0.35 - 0.25 * easeOut(a / 0.4);
    }
    if (!any && this.warmFrames === 0 && this.registered) {
      this.ctx.render.beforeDraw?.delete(this.update);
      this.registered = false;
    }
  };

  private set(m: THREE.Mesh, at: THREE.Vector3, r: number, power: number, time: number): void {
    m.visible = power > 0.001;
    m.position.copy(at);
    m.scale.setScalar(Math.max(r, 1e-3));
    m.updateMatrixWorld();
    const u = (m.material as THREE.ShaderMaterial).uniforms;
    u.uPower!.value = power;
    u.uTime!.value = time;
  }

  clear(): void {
    for (const s of this.slots) {
      s.live = false;
      s.core.visible = s.shellA.visible = s.shellB.visible = s.corona.visible = s.ground.visible = false;
    }
  }
}

const POOLS = new WeakMap<object, NovaPool>();

function pool(ctx: Ctx): NovaPool | null {
  // A test range draws nothing.
  if (!ctx.render?.scene || !ctx.render.beforeDraw) return null;
  let p = POOLS.get(ctx);
  if (!p) POOLS.set(ctx, p = new NovaPool(ctx));
  return p;
}

/** Builds the pool and draws it once at nothing, to compile its programs ahead of the first combo. */
export function warmNova(ctx: Ctx): void {
  const p = ctx.render?.scene && ctx.render.beforeDraw && !POOLS.has(ctx) ? pool(ctx) : null;
  p?.warm();
}

/** A combo's body of light at `at`, out to `radius` (the blast's), styled for `variant` and `overcharged`. */
export function novaBurst(ctx: Ctx, at: THREE.Vector3, radius: number, variant: LanceComboVariant = 'plain', overcharged = false): void {
  pool(ctx)?.start(at, radius, variant, overcharged);
}

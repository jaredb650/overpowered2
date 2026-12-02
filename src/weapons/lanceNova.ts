/**
 * The look of the Lance's beam + plasma ball combo that the particle layers cannot give: one body of light the size of the
 * blast. Drawn by `lanceComboFx` (lance.ts), on the screen that set it off and on every co-op screen told of it (`lanceCombo`
 * boom, net/world/booms.ts), on top of the `lanceCombo` explosion recipe (fx/recipes/explosions.ts).
 *
 * - a white-hot core 9 m across by 0.2 s that burns on, cooling to cyan, for a second and a half;
 * - a shock shell racing out to the full blast radius in a third of a second, bright at its rim so it reads as a front;
 * - a second, slower emerald shell past it, and a ring along the floor out to the full radius.
 *
 * Pooled: `SLOTS` combos at once, the oldest reused, built once the first time (`warmNova` builds them early, while the gun
 * charges, so the programs are compiled before the first combo). Updated as the frame is drawn (render `beforeDraw`) and
 * only while one is alive. No allocation once built.
 */
import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { clamp } from '../core/math';

const SLOTS = 3;
/** Seconds a combo's light lasts on the world clock. */
const LIFE = 1.9;
const DOWN = new THREE.Vector3(0, -1, 0);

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

/** The floor ring: a soft band at the rim of a unit disc, hot at its outer edge. */
const RING_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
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

interface Slot {
  live: boolean;
  born: number;
  radius: number;
  floorY: number;
  readonly at: THREE.Vector3;
  readonly core: THREE.Mesh;
  readonly shellA: THREE.Mesh;
  readonly shellB: THREE.Mesh;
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
        live: false, born: 0, radius: 1, floorY: 0, at: new THREE.Vector3(),
        core: mesh(sphere, material(CORE_FRAG, '#ffffff', 5.5, '#2ef6ff', 3.2), 30),
        shellA: mesh(sphere, material(SHELL_FRAG, '#f0ffff', 3.5, '#3ff0ff', 3.0, VERT, THREE.DoubleSide), 31),
        shellB: mesh(sphere, material(SHELL_FRAG, '#e8fff4', 2.0, '#1effa0', 2.2, VERT, THREE.DoubleSide), 31),
        ground: mesh(disc, material(RING_FRAG, '#ffffff', 3.0, '#38f2ff', 2.6, RING_VERT, THREE.DoubleSide), 31),
      });
    }
  }

  /** Draws every slot once at nothing, so their programs are compiled now and not on a combo's frame. */
  warm(): void {
    this.warmFrames = 2;
    for (const s of this.slots) {
      for (const m of [s.core, s.shellA, s.shellB, s.ground]) {
        m.visible = true;
        m.scale.setScalar(1e-3);
        (m.material as THREE.ShaderMaterial).uniforms.uPower!.value = 0;
      }
    }
    this.register();
  }

  start(at: THREE.Vector3, radius: number): void {
    let slot = this.slots[0]!;
    for (const s of this.slots) {
      if (!s.live) { slot = s; break; }
      if (s.born < slot.born) slot = s;
    }
    slot.live = true;
    slot.born = this.ctx.time.elapsed;
    slot.radius = radius;
    slot.at.copy(at);
    const ground = this.ctx.physics?.raycastInto?.(at, DOWN, radius, CG.World, this.hit) ? this.hit.point.y : at.y - radius;
    slot.floorY = ground;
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
      for (const s of this.slots) if (!s.live) s.core.visible = s.shellA.visible = s.shellB.visible = s.ground.visible = false;
    }
    for (const s of this.slots) {
      if (!s.live) continue;
      const a = now - s.born;
      if (a >= LIFE || a < 0) {
        s.live = false;
        s.core.visible = s.shellA.visible = s.shellB.visible = s.ground.visible = false;
        continue;
      }
      any = true;
      const R = s.radius;
      // The core: 9 m across in a fifth of a second, white-hot to an eighth, then cooling and fading for a second and a half.
      const coreR = R * (0.14 + 0.42 * easeOut(a / 0.2) + 0.08 * clamp((a - 0.2) / 1.2));
      const corePower = a < 0.12 ? 1.8 : 1.8 * (1 - clamp((a - 0.12) / (LIFE - 0.15))) ** 1.8;
      this.set(s.core, s.at, coreR, corePower, now);
      // The shock front: out to the full radius in a third of a second, gone by 0.6 s.
      const shockR = R * (0.08 + 0.96 * easeOut(a / 0.32));
      this.set(s.shellA, s.at, shockR, 1.5 * (1 - clamp((a - 0.2) / 0.42)), now);
      // A slower emerald shell past it.
      const b = a - 0.06;
      const shellR = R * (0.05 + 1.25 * easeOut(b / 0.75));
      this.set(s.shellB, s.at, shellR, b < 0 ? 0 : 0.85 * (1 - clamp((b - 0.35) / 0.8)), now);
      // The floor ring, out to the full radius, its band narrowing as it goes.
      const g = s.ground;
      const ringR = R * (0.1 + 0.95 * easeOut(a / 0.4));
      g.visible = true;
      g.position.set(s.at.x, s.floorY + 0.08, s.at.z);
      g.scale.setScalar(ringR);
      g.updateMatrixWorld();
      const gm = g.material as THREE.ShaderMaterial;
      gm.uniforms.uPower!.value = 1.3 * (1 - clamp((a - 0.3) / 0.6)) * (s.at.y - s.floorY < R ? 1 : 0);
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
      s.core.visible = s.shellA.visible = s.shellB.visible = s.ground.visible = false;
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

/** A combo's body of light at `at`, out to `radius` (the blast's). */
export function novaBurst(ctx: Ctx, at: THREE.Vector3, radius: number): void {
  pool(ctx)?.start(at, radius);
}

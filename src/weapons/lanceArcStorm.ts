/**
 * Pooled hovering lightning supercell spawned by the Lance's Arc Ball + Beam midair combo (`lanceComboArc`).
 *
 * A blazing white-cyan (or magenta-cyan when overcharged) plasma storm core hovers where the beam struck the Arc Ball
 * for 2.2–3.2 s, unleashing thick branching lightning bolts into every enemy in the room and chaining secondary arcs
 * between nearby enemies, while whipping grounding strikes into nearby walls and floors so it reads unmistakably even
 * after the room is cleared. Fixed pool (`MAX_STORMS`), zero hot-path allocations. Host-authoritative in co-op; guests
 * run a cosmetic copy with identical visuals and audio.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { clamp, rand, randomUnit, smoothstep } from '../core/math';
import type { Combat } from './Combat';
import { LANCE_MODS } from './lanceMods';

const AC = LANCE_MODS.combo.arc;
const MAX_STORMS = 4;
const UP = new THREE.Vector3(0, 1, 0);
const CYAN = 0x62f2ff;
const WHITE = 0xf4ffff;
const BLUE = 0x3890ff;
const MAGENTA = 0xf060ff;

const STORM_VERT = /* glsl */ `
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

const STORM_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uPower;
uniform float uTime;
varying vec3 vN;
varying vec3 vView;
varying vec3 vObj;
void main() {
  float f = abs(dot(normalize(vN), normalize(vView)));
  float crackle = 0.72 + 0.28 * sin(vObj.x * 19.0 + uTime * 47.0) * sin(vObj.y * 23.0 - uTime * 39.0);
  float edge = pow(1.0 - f, 2.2);
  vec3 col = uCore * pow(f, 2.4) * crackle + uRim * (0.2 + edge * 2.4) * crackle;
  gl_FragColor = vec4(col * uPower, 1.0);
}`;

interface StormMesh {
  group: THREE.Group;
  core: THREE.Mesh;
  shell: THREE.Mesh;
  ringA: THREE.Mesh;
  ringB: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  ringMat: THREE.MeshBasicMaterial;
}

interface StormSlot {
  active: boolean;
  age: number;
  duration: number;
  radius: number;
  damage: number;
  maxTargets: number;
  tickIn: number;
  cosmetic: boolean;
  overcharged: boolean;
  readonly center: THREE.Vector3;
  mesh: StormMesh | null;
}

export class ArcStormPool {
  private readonly slots: StormSlot[] = [];
  private readonly near: EnemyInstance[] = [];
  private readonly chainNear: EnemyInstance[] = [];
  private readonly hitSet = new Set<number>();
  private readonly dir = new THREE.Vector3();
  private readonly targetPt = new THREE.Vector3();
  private readonly hopPt = new THREE.Vector3();
  private sharedSphere: THREE.BufferGeometry | null = null;
  private sharedRing: THREE.BufferGeometry | null = null;
  /** Counters for Vitest verification. */
  readonly stats = { spawned: 0, bolts: 0, chains: 0 };

  constructor(private readonly ctx: Ctx) {
    for (let i = 0; i < MAX_STORMS; i++) {
      this.slots.push({
        active: false, age: 0, duration: AC.stormDuration, radius: AC.stormRadius, damage: AC.boltDamage,
        maxTargets: AC.maxTargets, tickIn: 0, cosmetic: false, overcharged: false,
        center: new THREE.Vector3(), mesh: null,
      });
    }
  }

  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i]!.active) n++;
    return n;
  }

  spawn(
    at: THREE.Vector3,
    radius: number,
    duration: number,
    damage: number,
    maxTargets: number,
    cosmetic: boolean,
    overcharged: boolean,
  ): void {
    let slot: StormSlot | null = null;
    for (let i = 0; i < this.slots.length; i++) {
      if (!this.slots[i]!.active) { slot = this.slots[i]!; break; }
    }
    if (!slot) {
      slot = this.slots[0]!;
      for (let i = 1; i < this.slots.length; i++) if (this.slots[i]!.age > slot.age) slot = this.slots[i]!;
    }
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.radius = radius;
    slot.damage = damage;
    slot.maxTargets = maxTargets;
    slot.tickIn = 0;
    slot.cosmetic = cosmetic;
    slot.overcharged = overcharged;
    slot.center.copy(at);

    const mesh = this.ensureMesh(slot);
    if (mesh) {
      mesh.group.visible = true;
      mesh.group.position.copy(at);
      (mesh.mat.uniforms.uCore!.value as THREE.Color).set(overcharged ? '#ffffff' : '#f0ffff').multiplyScalar(overcharged ? 6.5 : 5.2);
      (mesh.mat.uniforms.uRim!.value as THREE.Color).set(overcharged ? '#f060ff' : '#4ee8ff').multiplyScalar(overcharged ? 4.4 : 3.6);
      mesh.ringMat.color.setHex(overcharged ? MAGENTA : CYAN).multiplyScalar(3.4);
    }
    this.stats.spawned++;
  }

  update(dt: number, combat: Combat): void {
    if (dt <= 0) return;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (!s.active) continue;
      this.step(s, dt, combat);
    }
  }

  private step(s: StormSlot, dt: number, combat: Combat): void {
    const c = this.ctx;
    s.age += dt;
    if (s.age >= s.duration) {
      s.active = false;
      if (s.mesh) s.mesh.group.visible = false;
      return;
    }
    const k = clamp(s.age / s.duration);
    const fade = 1 - smoothstep(0.72, 1.0, k);
    const power = smoothstep(0, 0.08, k) * fade;
    if (s.mesh) {
      const time = c.time.elapsed;
      const baseR = (s.overcharged ? 1.35 : 0.95) * (0.85 + 0.15 * Math.sin(time * 43)) * (0.4 + 0.6 * fade);
      s.mesh.group.position.copy(s.center);
      s.mesh.core.scale.setScalar(Math.max(0.08, baseR * 0.55));
      s.mesh.shell.scale.setScalar(Math.max(0.12, baseR * 1.45));
      s.mesh.ringA.scale.setScalar(Math.max(0.15, baseR * 2.5));
      s.mesh.ringB.scale.setScalar(Math.max(0.15, baseR * 2.1));
      s.mesh.ringA.rotation.set(Math.PI / 2 + 0.45 * Math.sin(time * 7), time * 11, 0.35);
      s.mesh.ringB.rotation.set(Math.PI / 2 - 0.5 * Math.cos(time * 8), -time * 13, -0.4);
      s.mesh.mat.uniforms.uPower!.value = Math.max(0.15, power * 1.4);
      s.mesh.mat.uniforms.uTime!.value = time;
      s.mesh.ringMat.opacity = clamp(0.85 * power, 0, 1);
    }

    s.tickIn -= dt;
    if (s.tickIn > 0) return;
    s.tickIn += AC.stormTick;

    const mainCol = s.overcharged ? MAGENTA : CYAN;
    const altCol = s.overcharged ? CYAN : BLUE;
    this.hitSet.clear();

    const n = c.enemies.query(s.center, s.radius, this.near) || 0;
    let struck = 0;
    for (let i = 0; i < n && struck < s.maxTargets; i++) {
      const e = this.near[i]!;
      if (!e.alive || this.hitSet.has(e.uid)) continue;
      this.targetPt.copy(e.center);
      this.dir.subVectors(this.targetPt, s.center);
      const dist = this.dir.length();
      if (dist > 0.2) {
        this.dir.divideScalar(dist);
        const wall = c.physics.raycast(s.center, this.dir, dist - 0.15, CG.World);
        if (wall) continue;
      }
      this.hitSet.add(e.uid);
      struck++;
      this.stats.bolts++;
      c.fx.arc(s.center, this.targetPt, struck % 2 === 0 ? WHITE : mainCol, 0.16, s.overcharged ? 0.08 : 0.06);
      c.fx.sparks(this.targetPt, UP, 7, mainCol);
      if (!s.cosmetic) {
        const o = combat.strikeOptions('fire', 'lance');
        o.force = 24;
        o.severMult = 0.8;
        o.quiet = true;
        o.vaporize = true;
        combat.strike(e, this.targetPt, UP, this.dir, undefined, 'chest', s.damage, o);
      }

      // Chain secondary lightning hops from each primary target to nearby enemies.
      const cn = c.enemies.query(this.targetPt, AC.chainRange, this.chainNear) || 0;
      let hops = 0;
      for (let j = 0; j < cn && hops < AC.chainHops; j++) {
        const next = this.chainNear[j]!;
        if (!next.alive || this.hitSet.has(next.uid)) continue;
        this.hitSet.add(next.uid);
        this.hopPt.copy(next.center);
        c.fx.arc(this.targetPt, this.hopPt, altCol, 0.14, 0.045);
        c.fx.sparks(this.hopPt, UP, 4, altCol);
        hops++;
        this.stats.chains++;
        if (!s.cosmetic) {
          this.dir.subVectors(this.hopPt, this.targetPt).normalize();
          const o = combat.strikeOptions('fire', 'lance');
          o.force = 16;
          o.severMult = 0.5;
          o.quiet = true;
          o.vaporize = true;
          combat.strike(next, this.hopPt, UP, this.dir, undefined, 'chest', s.damage * AC.chainMult, o);
        }
      }
      this.chainNear.length = 0;
    }
    this.near.length = 0;

    // Grounding & ambient storm arcs so the supercell crackles wildly across walls and floor even after targets drop.
    const ambientCount = s.overcharged ? 4 : 3;
    for (let i = 0; i < ambientCount; i++) {
      randomUnit(this.dir);
      // Bias slightly downward so dramatic bolts strike the floor around the storm.
      this.dir.y = clamp(this.dir.y - 0.3, -1, 1);
      this.dir.normalize();
      const maxD = s.radius * rand(0.45, 0.95);
      const hit = c.physics.raycast(s.center, this.dir, maxD, CG.World);
      if (hit) {
        this.targetPt.copy(hit.point);
        c.fx.sparks(this.targetPt, hit.normal, 5, mainCol);
      } else {
        this.targetPt.copy(s.center).addScaledVector(this.dir, maxD * 0.65);
      }
      c.fx.arc(s.center, this.targetPt, i === 0 ? WHITE : i % 2 === 1 ? mainCol : altCol, 0.15, s.overcharged ? 0.075 : 0.055);
    }

    c.render.lights?.flash?.(s.center, mainCol, (s.overcharged ? 44 : 30) * power, s.radius * 2.2, 0.11);
    if (struck > 0 || Math.random() < 0.45) {
      c.audio.play('lance_arc', { position: s.center, pitch: rand(0.82, 1.18), volume: 0.72 * power });
    }
    if (struck > 0 && !s.cosmetic) c.hud.hitMarker('body');
  }

  private ensureMesh(slot: StormSlot): StormMesh | null {
    if (slot.mesh) return slot.mesh;
    const scene = this.ctx.render?.scene;
    if (!scene) return null;
    if (!this.sharedSphere) {
      this.sharedSphere = new THREE.IcosahedronGeometry(1, 2);
      this.sharedRing = new THREE.RingGeometry(0.84, 1.0, 32);
    }
    const mat = new THREE.ShaderMaterial({
      vertexShader: STORM_VERT,
      fragmentShader: STORM_FRAG,
      uniforms: {
        uCore: { value: new THREE.Color('#f0ffff').multiplyScalar(5.2) },
        uRim: { value: new THREE.Color('#4ee8ff').multiplyScalar(3.6) },
        uPower: { value: 1 },
        uTime: { value: 0 },
      },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(CYAN).multiplyScalar(3.4),
      transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const group = new THREE.Group();
    const core = new THREE.Mesh(this.sharedSphere, mat);
    const shell = new THREE.Mesh(this.sharedSphere, mat);
    const ringA = new THREE.Mesh(this.sharedRing!, ringMat);
    const ringB = new THREE.Mesh(this.sharedRing!, ringMat);
    core.frustumCulled = shell.frustumCulled = ringA.frustumCulled = ringB.frustumCulled = false;
    group.add(core, shell, ringA, ringB);
    group.visible = false;
    scene.add(group);
    slot.mesh = { group, core, shell, ringA, ringB, mat, ringMat };
    return slot.mesh;
  }

  clear(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      s.active = false;
      if (s.mesh) s.mesh.group.visible = false;
    }
  }

  dispose(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      s.active = false;
      if (s.mesh) {
        s.mesh.group.removeFromParent();
        s.mesh.mat.dispose();
        s.mesh.ringMat.dispose();
        s.mesh = null;
      }
    }
    this.sharedSphere?.dispose();
    this.sharedRing?.dispose();
    this.sharedSphere = null;
    this.sharedRing = null;
  }
}

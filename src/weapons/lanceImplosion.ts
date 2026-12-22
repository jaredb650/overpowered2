/**
 * Pooled gravity singularities spawned by the Lance's Implosion Ball mod (`lanceImplosion`), its charged Giant Ball,
 * and the Beam × Implosion Ball midair combo (`lanceComboImplosion` Super-Singularity).
 *
 * On impact (or midair beam strike), opens a bright violet-cyan (or violet-magenta when overcharged) event-horizon vortex
 * that drags nearby living enemies (wall-checked) and pulls loose ragdolls, severed limbs, and debris inward via negative
 * `Physics.radialImpulse`, then collapses and detonates outward. Fixed pool (`MAX_VORTICES`), zero hot-path allocations.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance, ExplosionSpec } from '../core/gameplay';
import { clamp, rand, randomUnit, smoothstep } from '../core/math';
import type { Combat } from './Combat';
import { LANCE_MODS } from './lanceMods';
import { novaBurst } from './lanceNova';

const IM = LANCE_MODS.implosion;
const CI = LANCE_MODS.combo.implosion;
const MAX_VORTICES = 10;
const UP = new THREE.Vector3(0, 1, 0);
const TILT_A = new THREE.Vector3(0.55, 0.78, 0.3).normalize();
const TILT_B = new THREE.Vector3(-0.6, 0.72, -0.35).normalize();
const VIOLET = 0xb86eff;
const MAGENTA = 0xf058ff;
const CYAN = 0x6ef2ff;
const WHITE_VIOLET = 0xf8e8ff;

/** The Quiver's gravity heads: the ring's orange and the slivers' yellow. */
const BLAZE = 0xff7a1e;
const EMBER = 0xffc860;
const accentOf = (s: { warm: boolean; overcharged: boolean }): number => (s.warm ? BLAZE : s.overcharged ? MAGENTA : VIOLET);

const HALO_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const HALO_FRAG = /* glsl */ `
precision highp float;
uniform float uPower;
uniform float uTime;
uniform vec3 uInner;
uniform vec3 uOuter;
varying vec3 vN;
varying vec3 vView;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vView)));
  float pulse = 0.8 + 0.2 * sin(uTime * 28.0);
  float rim = pow(f, 3.2) * 5.0 + pow(f, 1.3) * 0.9;
  vec3 col = mix(uInner, uOuter, f);
  gl_FragColor = vec4(col * rim * pulse * uPower, 1.0);
}`;

interface VortexMesh {
  group: THREE.Group;
  core: THREE.Mesh;
  halo: THREE.Mesh;
  ring: THREE.Mesh;
  ring2: THREE.Mesh;
  haloMat: THREE.ShaderMaterial;
  ringMat: THREE.MeshBasicMaterial;
  ring2Mat: THREE.MeshBasicMaterial;
}

export interface ImplosionParams {
  pullTime: number;
  pullRadius: number;
  enemySpeed: number;
  bodyWake: number;
  bodyPull: number;
  popRadius: number;
  popDamage: number;
  popImpulse: number;
  lift: number;
  cosmetic: boolean;
  superCombo?: boolean;
  overcharged?: boolean;
  mirrored?: boolean;
  noSelfBlast?: boolean;
  fxScale?: number;
  /** Whose kill it is. Unset is the Lance's. */
  source?: string;
  /** The Quiver's gravity heads: a white-hot core in a burning orange ring, where the Lance's is violet. */
  warm?: boolean;
  /** Multiplies the drawn orb (the SAM's jumbo). 1 unset. */
  orb?: number;
}

interface VortexSlot {
  active: boolean;
  age: number;
  pullTick: number;
  ringTick: number;
  cosmetic: boolean;
  superCombo: boolean;
  overcharged: boolean;
  mirrored: boolean;
  noSelfBlast: boolean;
  pullTime: number;
  pullRadius: number;
  enemySpeed: number;
  bodyPull: number;
  popRadius: number;
  damage: number;
  popImpulse: number;
  fxScale: number;
  source: string;
  warm: boolean;
  orb: number;
  readonly center: THREE.Vector3;
  readonly normal: THREE.Vector3;
  mesh: VortexMesh | null;
}

export class ImplosionPool {
  private readonly slots: VortexSlot[] = [];
  private readonly near: EnemyInstance[] = [];
  private readonly pull = new THREE.Vector3();
  private readonly swirl = new THREE.Vector3();
  private readonly rayFrom = new THREE.Vector3();
  private readonly arcFrom = new THREE.Vector3();
  private readonly popSpec: ExplosionSpec = {
    radius: IM.popRadius,
    damage: IM.popDamage,
    kind: 'plasma',
    source: 'lance',
    team: 'player',
    scale: 1.45,
    shake: 0.28,
    playerPush: 10,
    selfDamage: 0.15,
  };
  private readonly superPopSpec: ExplosionSpec = {
    radius: 16,
    damage: 1600,
    kind: 'lanceComboImplosion',
    source: 'lance',
    team: 'player',
    scale: 3.0,
    shake: 0.85,
    playerPush: 22,
    selfDamage: 0.15,
    vaporize: true,
    mirrored: true,
  };
  private sharedCoreGeo: THREE.BufferGeometry | null = null;
  private sharedCoreMat: THREE.MeshBasicMaterial | null = null;
  private sharedRingGeo: THREE.BufferGeometry | null = null;
  /** Counts spawned and popped vortices: for tests. */
  readonly stats = { spawned: 0, popped: 0, superSpawned: 0, superPopped: 0, pulledEnemies: 0 };

  constructor(private readonly ctx: Ctx) {
    for (let i = 0; i < MAX_VORTICES; i++) {
      this.slots.push({
        active: false, age: 0, pullTick: 0, ringTick: 0, cosmetic: false, superCombo: false, overcharged: false, mirrored: false, noSelfBlast: false,
        pullTime: IM.pullTime, pullRadius: IM.pullRadius, enemySpeed: IM.enemySpeed, bodyPull: IM.bodyPull,
        popRadius: IM.popRadius, damage: IM.popDamage, popImpulse: IM.popImpulse, fxScale: 1.45, source: 'lance', warm: false, orb: 1,
        center: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), mesh: null,
      });
    }
  }

  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i]!.active) n++;
    return n;
  }

  /** Opens a standard implosion singularity at `at` (lifted along `normal` so bodies pull cleanly into view). */
  spawn(at: THREE.Vector3, normal: THREE.Vector3 | null, damage: number, cosmetic: boolean): void {
    this.spawnEx(at, normal, {
      pullTime: IM.pullTime,
      pullRadius: IM.pullRadius,
      enemySpeed: IM.enemySpeed,
      bodyWake: IM.bodyWake,
      bodyPull: IM.bodyPull,
      popRadius: IM.popRadius,
      popDamage: damage,
      popImpulse: IM.popImpulse,
      lift: IM.lift,
      cosmetic,
    });
  }

  /** Opens a parameterized singularity (used by Giant Implosion balls and Beam × Implosion Super-Singularities). */
  spawnEx(at: THREE.Vector3, normal: THREE.Vector3 | null, params: ImplosionParams): void {
    let slot: VortexSlot | null = null;
    for (let i = 0; i < this.slots.length; i++) {
      if (!this.slots[i]!.active) { slot = this.slots[i]!; break; }
    }
    if (!slot) {
      // Reuse the oldest vortex if all slots are occupied.
      slot = this.slots[0]!;
      for (let i = 1; i < this.slots.length; i++) if (this.slots[i]!.age > slot.age) slot = this.slots[i]!;
    }
    slot.active = true;
    slot.age = 0;
    slot.pullTick = 0;
    slot.ringTick = 0;
    slot.cosmetic = params.cosmetic;
    slot.superCombo = params.superCombo === true;
    slot.overcharged = params.overcharged === true;
    slot.mirrored = params.mirrored === true;
    slot.noSelfBlast = params.noSelfBlast === true;
    slot.pullTime = params.pullTime;
    slot.pullRadius = params.pullRadius;
    slot.enemySpeed = params.enemySpeed;
    slot.bodyPull = params.bodyPull;
    slot.popRadius = params.popRadius;
    slot.damage = params.popDamage;
    slot.popImpulse = params.popImpulse;
    slot.fxScale = params.fxScale ?? (slot.superCombo ? 3.0 : 1.45);
    slot.source = params.source ?? 'lance';
    slot.warm = params.warm === true;
    slot.orb = params.orb ?? 1;
    if (normal && normal.lengthSq() > 1e-6) slot.normal.copy(normal).normalize();
    else slot.normal.set(0, 1, 0);
    slot.center.copy(at).addScaledVector(slot.normal, params.lift);

    const mesh = this.ensureMesh(slot);
    if (mesh) {
      mesh.group.visible = true;
      mesh.group.position.copy(slot.center);
      mesh.group.scale.setScalar(slot.superCombo ? 0.5 : 0.15);
      mesh.ring2.visible = slot.superCombo;
      (mesh.haloMat.uniforms.uInner!.value as THREE.Color).set(slot.warm ? '#fff0c8' : slot.overcharged ? '#f066ff' : '#72eaff');
      (mesh.haloMat.uniforms.uOuter!.value as THREE.Color).set(slot.warm ? '#ff7a1e' : slot.overcharged ? '#c43cff' : '#be6bff');
      mesh.ringMat.color.setHex(accentOf(slot)).multiplyScalar(slot.superCombo ? 4.4 : 3.2);
      mesh.ring2Mat.color.setHex(slot.overcharged ? WHITE_VIOLET : CYAN).multiplyScalar(3.6);
    }

    const c = this.ctx;
    const accent = accentOf(slot);
    const second = slot.warm ? EMBER : CYAN;
    c.audio.play('lance_implode_pull', {
      position: slot.center,
      pitch: slot.superCombo ? (slot.overcharged ? 0.56 : 0.64) : 1.0,
      volume: slot.superCombo ? 1.0 : 0.85,
    });
    c.fx.ring(slot.center, UP, accent, slot.pullRadius * 0.95);
    c.fx.ring(slot.center, slot.normal, second, slot.pullRadius * 0.65);
    if (slot.superCombo) {
      c.fx.ring(slot.center, TILT_A, accent, slot.pullRadius * 1.15);
      c.fx.ring(slot.center, TILT_B, CYAN, slot.pullRadius * 0.85);
      const close = clamp(1 - slot.center.distanceTo(c.player.position) / (slot.pullRadius * 4));
      c.camera.addTrauma(0.28 + 0.35 * close);
      c.render.post.chromatic(0.8 * close + 0.2, 0.35);
    }
    c.render.lights?.flash?.(slot.center, accent, slot.superCombo ? 42 : 16, slot.pullRadius * 2.4, slot.superCombo ? 0.35 : 0.2);
    // Wake sleeping corpses & loose ragdolls right away with an unmistakable inward tug.
    c.physics.radialImpulse?.(slot.center, slot.pullRadius * 1.25, params.bodyWake);
    this.stats.spawned++;
    if (slot.superCombo) this.stats.superSpawned++;
  }

  update(dt: number, combat: Combat): void {
    if (dt <= 0) return;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (!s.active) continue;
      this.step(s, dt, combat);
    }
  }

  private step(s: VortexSlot, dt: number, combat: Combat): void {
    const c = this.ctx;
    s.age += dt;
    const t = clamp(s.age / s.pullTime);
    const grow = smoothstep(0, 0.16, t);
    const pinch = smoothstep(0.84, 1.0, t);
    const power = grow * (1 - 0.35 * pinch);
    const scaleBoost = s.superCombo ? (s.overcharged ? 3.2 : 2.55) : (s.pullRadius / IM.pullRadius) * s.orb;
    const accent = accentOf(s);
    const second = s.warm ? EMBER : CYAN;

    // Visual singularity orb + swirling accretion halo.
    if (s.mesh) {
      const time = c.time.elapsed;
      const coreR = (0.32 + 0.14 * grow + 0.04 * Math.sin(time * 36)) * scaleBoost * (1 - 0.76 * pinch);
      s.mesh.group.position.copy(s.center);
      s.mesh.group.scale.setScalar(1);
      s.mesh.core.scale.setScalar(Math.max(0.05, coreR));
      s.mesh.halo.scale.setScalar(Math.max(0.09, coreR * (s.superCombo ? 2.25 : 1.9)));
      s.mesh.ring.scale.setScalar(Math.max(0.12, (1.6 - 1.05 * t) * scaleBoost * (1 + 0.12 * Math.sin(time * 24))));
      s.mesh.ring.rotation.z = time * (s.superCombo ? 12.5 : 9.5);
      s.mesh.ring.rotation.x = Math.PI / 2 + Math.sin(time * 5.2) * 0.35;
      if (s.superCombo) {
        s.mesh.ring2.scale.setScalar(Math.max(0.15, (2.25 - 1.35 * t) * scaleBoost * (1 + 0.1 * Math.cos(time * 19))));
        s.mesh.ring2.rotation.z = -time * 10.5;
        s.mesh.ring2.rotation.x = Math.PI / 2 - 0.55 + Math.cos(time * 4.3) * 0.3;
        s.mesh.ring2Mat.opacity = clamp(0.82 * power, 0, 1);
      }
      s.mesh.haloMat.uniforms.uPower!.value = Math.max(0.28, power * (s.superCombo ? 1.85 : 1.35));
      s.mesh.haloMat.uniforms.uTime!.value = time;
      s.mesh.ringMat.opacity = clamp(0.88 * power, 0, 1);
    }

    // Living enemies: brisk feet-first drag with wall clearance check so nobody clips into walls.
    if (!s.cosmetic) {
      const n = c.enemies.query(s.center, s.pullRadius, this.near);
      for (let i = 0; i < n; i++) {
        const e = this.near[i]!;
        if (!e.alive || e.isBoss) continue;
        this.pull.subVectors(s.center, e.position).setY(0);
        const d = this.pull.length();
        if (d < 0.45) continue;
        this.pull.divideScalar(d);
        const closeness = 1 - clamp(d / s.pullRadius);
        const speed = s.enemySpeed * (0.55 + 0.85 * closeness) * (0.45 + 0.55 * grow);
        // Add a slight comedic spiral so enemies whirl into the center pile.
        this.swirl.crossVectors(UP, this.pull).multiplyScalar(s.superCombo ? 0.32 : 0.26).add(this.pull).normalize();
        const move = Math.min(d - 0.35, speed * dt);
        if (move <= 0) continue;
        this.rayFrom.set(e.position.x, e.position.y + 0.9, e.position.z);
        const blocked = c.physics.raycast(this.rayFrom, this.swirl, move + 0.55, CG.World);
        if (!blocked) {
          e.position.addScaledVector(this.swirl, move);
          this.stats.pulledEnemies++;
        }
      }
      this.near.length = 0;
    }

    // Loose ragdolls, gibs, and debris: periodic negative radialImpulse pulls them right into the glowing orb.
    s.pullTick -= dt;
    if (s.pullTick <= 0) {
      s.pullTick += IM.bodyTick;
      c.physics.radialImpulse?.(s.center, s.pullRadius * 1.25, s.bodyPull * (0.6 + 0.7 * grow));
      c.fx.inhale?.(s.center, s.pullRadius * (0.95 - 0.45 * t), s.superCombo ? 14 : 5, accent);
      // Inward crackling gravity arcs so the suction reads unmistakably from across the room.
      const arcs = s.superCombo ? 3 : 1;
      for (let a = 0; a < arcs; a++) {
        randomUnit(this.arcFrom).multiplyScalar(rand(0.35, 0.92) * s.pullRadius * (1 - 0.38 * t)).add(s.center);
        c.fx.arc(this.arcFrom, s.center, a === 0 ? accent : second, s.superCombo ? 0.14 : 0.11, s.superCombo ? 0.045 : 0.024);
      }
      c.render.lights?.flash?.(s.center, accent, (s.superCombo ? 28 : 12) + (s.superCombo ? 26 : 10) * t, s.pullRadius * 2.2, 0.09);

      // Super-Singularity gently crushes enemies trapped inside the event horizon while pulling.
      if (s.superCombo && !s.cosmetic) {
        const cn = c.enemies.query(s.center, CI.crushRadius, this.near);
        for (let i = 0; i < cn; i++) {
          const e = this.near[i]!;
          if (!e.alive) continue;
          const o = combat.strikeOptions('fire', 'lance');
          o.force = 4;
          o.severMult = 0.5;
          o.quiet = true;
          o.vaporize = true;
          combat.strike(e, s.center, UP, UP, undefined, 'chest', CI.crushTickDmg, o);
        }
        this.near.length = 0;
      }
    }

    s.ringTick -= dt;
    if (s.ringTick <= 0) {
      s.ringTick += s.superCombo ? 0.18 : 0.22;
      c.fx.ring(s.center, UP, s.superCombo ? accent : second, s.pullRadius * (0.92 - 0.65 * t));
      if (s.superCombo) c.fx.ring(s.center, TILT_A, CYAN, s.pullRadius * (0.78 - 0.55 * t));
    }

    if (s.age >= s.pullTime) {
      this.pop(s, combat);
    }
  }

  private pop(s: VortexSlot, combat: Combat): void {
    const c = this.ctx;
    s.active = false;
    if (s.mesh) s.mesh.group.visible = false;
    this.stats.popped++;
    const accent = accentOf(s);
    const second = s.warm ? EMBER : CYAN;

    if (s.superCombo) {
      this.stats.superPopped++;
      c.audio.play('lance_combo', { position: s.center, pitch: s.overcharged ? 0.72 : 0.8 });
      c.audio.play('lance_implode_pop', { position: s.center, pitch: 0.7, volume: 0.95 });
      if (!s.cosmetic) {
        this.superPopSpec.radius = s.popRadius;
        this.superPopSpec.damage = s.damage;
        this.superPopSpec.scale = s.fxScale;
        this.superPopSpec.mirrored = s.mirrored;
        this.superPopSpec.selfDamage = s.noSelfBlast ? 0 : 0.15;
        this.superPopSpec.playerPush = s.noSelfBlast ? 0 : 22;
        combat.explode(s.center, this.superPopSpec);
      } else {
        c.fx.explosion(s.center, { radius: s.popRadius, kind: 'lanceComboImplosion', scale: s.fxScale });
      }
      novaBurst(c, s.center, s.popRadius, 'implosion', s.overcharged);
      c.physics.radialImpulse?.(s.center, s.pullRadius * 1.4, s.popImpulse);
      c.fx.ring(s.center, UP, accent, s.popRadius * 2.2);
      c.fx.ring(s.center, TILT_A, CYAN, s.popRadius * 2.0);
      c.fx.ring(s.center, TILT_B, WHITE_VIOLET, s.popRadius * 1.85);
      for (let i = 0; i < 20; i++) {
        randomUnit(this.arcFrom).multiplyScalar(rand(0.55, 1.05) * s.popRadius).add(s.center);
        c.fx.arc(s.center, this.arcFrom, i % 3 === 0 ? WHITE_VIOLET : i % 3 === 1 ? accent : CYAN, rand(0.3, 0.55), 0.1);
      }
      c.fx.sparks(s.center, UP, 42, accent);
      c.fx.sparks(s.center, UP, 32, CYAN);
      c.fx.heatShimmer(s.center, s.popRadius * 1.35, 1.6);
      c.render.lights?.flash?.(s.center, accent, 105, s.popRadius * 4.2, 1.15);
      const close = clamp(1 - s.center.distanceTo(c.player.position) / (s.popRadius * 4.5));
      c.render.post.flash(WHITE_VIOLET, 0.48 + 0.6 * close, 0.42);
      c.render.post.chromatic(2.4 * close + 0.45, 0.75);
      c.render.post.radialBlur(0.65 * close + 0.14, 0.55);
      c.camera.addTrauma(0.5 + 0.5 * close);
      return;
    }

    c.audio.play('lance_implode_pop', { position: s.center });
    if (!s.cosmetic) {
      this.popSpec.radius = s.popRadius;
      this.popSpec.damage = s.damage;
      this.popSpec.scale = s.fxScale;
      this.popSpec.source = s.source;
      this.popSpec.kind = s.warm ? 'rocket' : 'plasma';
      combat.explode(s.center, this.popSpec);
    }
    // Strong outward burst so the whole pile of sucked-in ragdolls and limbs pops out in every direction!
    c.physics.radialImpulse?.(s.center, s.pullRadius * 1.35, s.popImpulse);
    c.fx.ring(s.center, UP, accent, s.popRadius * 2.0);
    c.fx.ring(s.center, s.normal, second, s.popRadius * 1.35);
    c.fx.sparks(s.center, UP, 28, second);
    c.fx.sparks(s.center, UP, 20, accent);
    c.fx.embers(s.center, 22, s.popRadius * 0.35);
    c.fx.heatShimmer(s.center, s.popRadius, 0.55);
    c.render.lights?.flash?.(s.center, second, 34, s.popRadius * 3.2, 0.35);
  }

  private ensureMesh(slot: VortexSlot): VortexMesh | null {
    if (slot.mesh) return slot.mesh;
    const scene = this.ctx.render?.scene;
    if (!scene) return null;
    if (!this.sharedCoreGeo) {
      this.sharedCoreGeo = new THREE.IcosahedronGeometry(1, 2);
      this.sharedCoreMat = new THREE.MeshBasicMaterial({ color: 0x05020d, toneMapped: false, fog: false });
      this.sharedRingGeo = new THREE.RingGeometry(0.72, 1.0, 28);
    }
    const haloMat = new THREE.ShaderMaterial({
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      uniforms: {
        uPower: { value: 1 },
        uTime: { value: 0 },
        uInner: { value: new THREE.Color('#72eaff') },
        uOuter: { value: new THREE.Color('#be6bff') },
      },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(VIOLET).multiplyScalar(3.2),
      transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const ring2Mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(CYAN).multiplyScalar(3.6),
      transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const group = new THREE.Group();
    const core = new THREE.Mesh(this.sharedCoreGeo, this.sharedCoreMat!);
    const halo = new THREE.Mesh(this.sharedCoreGeo, haloMat);
    const ring = new THREE.Mesh(this.sharedRingGeo!, ringMat);
    const ring2 = new THREE.Mesh(this.sharedRingGeo!, ring2Mat);
    core.frustumCulled = halo.frustumCulled = ring.frustumCulled = ring2.frustumCulled = false;
    ring2.visible = false;
    group.add(core, halo, ring, ring2);
    group.visible = false;
    scene.add(group);
    slot.mesh = { group, core, halo, ring, ring2, haloMat, ringMat, ring2Mat };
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
        s.mesh.haloMat.dispose();
        s.mesh.ringMat.dispose();
        s.mesh.ring2Mat.dispose();
        s.mesh = null;
      }
    }
    this.sharedCoreGeo?.dispose();
    this.sharedCoreMat?.dispose();
    this.sharedRingGeo?.dispose();
    this.sharedCoreGeo = null;
    this.sharedCoreMat = null;
    this.sharedRingGeo = null;
  }
}

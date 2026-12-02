/**
 * Pooled gravity singularities spawned by the Lance's Implosion Ball mod (`lanceImplosion`).
 *
 * On impact, a ball opens a bright violet-cyan vortex that drags nearby living enemies (wall-checked)
 * and pulls loose ragdolls, severed limbs, and debris inward via negative `Physics.radialImpulse` for
 * `LANCE_MODS.implosion.pullTime` seconds, then collapses and pops in a plasma blast that flings the
 * whole pile back out. Fixed pool (`MAX_VORTICES`), zero hot-path allocations.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance, ExplosionSpec } from '../core/gameplay';
import { clamp, rand, randomUnit, smoothstep } from '../core/math';
import type { Combat } from './Combat';
import { LANCE_MODS } from './lanceMods';

const IM = LANCE_MODS.implosion;
const MAX_VORTICES = 8;
const UP = new THREE.Vector3(0, 1, 0);
const VIOLET = 0xb86eff;
const CYAN = 0x6ef2ff;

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
varying vec3 vN;
varying vec3 vView;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vView)));
  float pulse = 0.8 + 0.2 * sin(uTime * 28.0);
  float rim = pow(f, 3.2) * 5.0 + pow(f, 1.3) * 0.9;
  vec3 col = mix(vec3(0.45, 0.92, 1.0), vec3(0.75, 0.42, 1.0), f);
  gl_FragColor = vec4(col * rim * pulse * uPower, 1.0);
}`;

interface VortexMesh {
  group: THREE.Group;
  core: THREE.Mesh;
  halo: THREE.Mesh;
  ring: THREE.Mesh;
  haloMat: THREE.ShaderMaterial;
  ringMat: THREE.MeshBasicMaterial;
}

interface VortexSlot {
  active: boolean;
  age: number;
  pullTick: number;
  ringTick: number;
  cosmetic: boolean;
  damage: number;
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
  private sharedCoreGeo: THREE.BufferGeometry | null = null;
  private sharedCoreMat: THREE.MeshBasicMaterial | null = null;
  private sharedRingGeo: THREE.BufferGeometry | null = null;
  /** Counts spawned and popped vortices: for tests. */
  readonly stats = { spawned: 0, popped: 0, pulledEnemies: 0 };

  constructor(private readonly ctx: Ctx) {
    for (let i = 0; i < MAX_VORTICES; i++) {
      this.slots.push({
        active: false, age: 0, pullTick: 0, ringTick: 0, cosmetic: false, damage: IM.popDamage,
        center: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), mesh: null,
      });
    }
  }

  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i]!.active) n++;
    return n;
  }

  /** Opens a new implosion singularity at `at` (lifted along `normal` so bodies pull cleanly into view). */
  spawn(at: THREE.Vector3, normal: THREE.Vector3 | null, damage: number, cosmetic: boolean): void {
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
    slot.cosmetic = cosmetic;
    slot.damage = damage;
    if (normal && normal.lengthSq() > 1e-6) slot.normal.copy(normal).normalize();
    else slot.normal.set(0, 1, 0);
    slot.center.copy(at).addScaledVector(slot.normal, IM.lift);

    const mesh = this.ensureMesh(slot);
    if (mesh) {
      mesh.group.visible = true;
      mesh.group.position.copy(slot.center);
      mesh.group.scale.setScalar(0.15);
    }

    const c = this.ctx;
    c.audio.play('lance_implode_pull', { position: slot.center });
    c.fx.ring(slot.center, UP, VIOLET, IM.pullRadius * 0.9);
    c.fx.ring(slot.center, slot.normal, CYAN, IM.pullRadius * 0.55);
    c.render.lights?.flash?.(slot.center, VIOLET, 16, IM.pullRadius * 2.2, 0.2);
    // Wake sleeping corpses & loose ragdolls right away with an unmistakable inward tug.
    c.physics.radialImpulse?.(slot.center, IM.pullRadius * 1.25, IM.bodyWake);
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

  private step(s: VortexSlot, dt: number, combat: Combat): void {
    const c = this.ctx;
    s.age += dt;
    const t = clamp(s.age / IM.pullTime);
    const grow = smoothstep(0, 0.16, t);
    const pinch = smoothstep(0.84, 1.0, t);
    const power = grow * (1 - 0.35 * pinch);

    // Visual singularity orb + swirling accretion halo.
    if (s.mesh) {
      const time = c.time.elapsed;
      const coreR = (0.32 + 0.14 * grow + 0.04 * Math.sin(time * 36)) * (1 - 0.72 * pinch);
      s.mesh.group.position.copy(s.center);
      s.mesh.group.scale.setScalar(1);
      s.mesh.core.scale.setScalar(Math.max(0.05, coreR));
      s.mesh.halo.scale.setScalar(Math.max(0.09, coreR * 1.9));
      s.mesh.ring.scale.setScalar(Math.max(0.12, (1.6 - 1.05 * t) * (1 + 0.12 * Math.sin(time * 24))));
      s.mesh.ring.rotation.z = time * 9.5;
      s.mesh.ring.rotation.x = Math.PI / 2 + Math.sin(time * 5.2) * 0.35;
      s.mesh.haloMat.uniforms.uPower!.value = Math.max(0.25, power * 1.35);
      s.mesh.haloMat.uniforms.uTime!.value = time;
      s.mesh.ringMat.opacity = clamp(0.85 * power, 0, 1);
    }

    // Living enemies: brisk feet-first drag with wall clearance check so nobody clips into walls.
    if (!s.cosmetic) {
      const n = c.enemies.query(s.center, IM.pullRadius, this.near);
      for (let i = 0; i < n; i++) {
        const e = this.near[i]!;
        if (!e.alive || e.isBoss) continue;
        this.pull.subVectors(s.center, e.position).setY(0);
        const d = this.pull.length();
        if (d < 0.45) continue;
        this.pull.divideScalar(d);
        const closeness = 1 - clamp(d / IM.pullRadius);
        const speed = IM.enemySpeed * (0.55 + 0.85 * closeness) * (0.45 + 0.55 * grow);
        // Add a slight comedic spiral so enemies whirl into the center pile.
        this.swirl.crossVectors(UP, this.pull).multiplyScalar(0.26).add(this.pull).normalize();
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
      c.physics.radialImpulse?.(s.center, IM.pullRadius * 1.25, IM.bodyPull * (0.6 + 0.7 * grow));
      c.fx.inhale?.(s.center, IM.pullRadius * (0.95 - 0.45 * t), 5, VIOLET);
      // Inward crackling gravity arcs so the suction reads unmistakably from across the room.
      randomUnit(this.arcFrom).multiplyScalar(rand(0.35, 0.88) * IM.pullRadius * (1 - 0.4 * t)).add(s.center);
      c.fx.arc(this.arcFrom, s.center, Math.random() < 0.5 ? VIOLET : CYAN, 0.11, 0.024);
      c.render.lights?.flash?.(s.center, VIOLET, 12 + 10 * t, IM.pullRadius * 2, 0.08);
    }

    s.ringTick -= dt;
    if (s.ringTick <= 0) {
      s.ringTick += 0.22;
      c.fx.ring(s.center, UP, CYAN, IM.pullRadius * (0.9 - 0.65 * t));
    }

    if (s.age >= IM.pullTime) {
      this.pop(s, combat);
    }
  }

  private pop(s: VortexSlot, combat: Combat): void {
    const c = this.ctx;
    s.active = false;
    if (s.mesh) s.mesh.group.visible = false;
    this.stats.popped++;

    c.audio.play('lance_implode_pop', { position: s.center });
    if (!s.cosmetic) {
      this.popSpec.damage = s.damage;
      combat.explode(s.center, this.popSpec);
    }
    // Strong outward burst so the whole pile of sucked-in ragdolls and limbs pops out in every direction!
    c.physics.radialImpulse?.(s.center, IM.pullRadius * 1.35, IM.popImpulse);
    c.fx.ring(s.center, UP, VIOLET, IM.popRadius * 2.0);
    c.fx.ring(s.center, s.normal, CYAN, IM.popRadius * 1.35);
    c.fx.sparks(s.center, UP, 28, CYAN);
    c.fx.sparks(s.center, UP, 20, VIOLET);
    c.fx.embers(s.center, 22, IM.popRadius * 0.35);
    c.fx.heatShimmer(s.center, IM.popRadius, 0.55);
    c.render.lights?.flash?.(s.center, CYAN, 34, IM.popRadius * 3.2, 0.35);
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
      uniforms: { uPower: { value: 1 }, uTime: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(VIOLET).multiplyScalar(3.2),
      transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const group = new THREE.Group();
    const core = new THREE.Mesh(this.sharedCoreGeo, this.sharedCoreMat!);
    const halo = new THREE.Mesh(this.sharedCoreGeo, haloMat);
    const ring = new THREE.Mesh(this.sharedRingGeo!, ringMat);
    core.frustumCulled = halo.frustumCulled = ring.frustumCulled = false;
    group.add(core, halo, ring);
    group.visible = false;
    scene.add(group);
    slot.mesh = { group, core, halo, ring, haloMat, ringMat };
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

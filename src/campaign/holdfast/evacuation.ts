/** The market's remaining shift evacuates on foot. These are local bystanders, never
 * enlisted as units, tagged as targets, counted in combat stats or put on the ledger. */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { HumanoidBone } from '../../characters/rig';
import { CG, type CharacterInstance, type Ctx } from '../../core/contracts';
import type { ExplosionSpec } from '../../core/gameplay';
import type { ExtraTarget, VehicleSystem } from '../../enemies/vehicles';
import { groups } from '../../physics/Physics';

type Point = readonly [number, number];
interface Crossing {
  beat: string;
  at: Point;
  radius: number;
  runs: readonly number[];
  path: readonly Point[];
}

// Ground-level paths between real doorways. Stagger the groups by the player's
// advance, then the people in each group by time. Leave the courier flyover clear.
export const CROSSINGS: readonly Crossing[] = [
  {
    beat: 'market', at: [68, 42], radius: 16, runs: [0, 0.62, 1.58],
    path: [[51.4, 38.5], [53.7, 38.8], [56.4, 38.8], [66, 39.7], [78.2, 39.9],
      [82.6, 39.55], [85, 39.43], [88, 39.43], [89.4, 40.12]],
  },
  {
    beat: 'market', at: [70, 34], radius: 10, runs: [0.35, 1.22],
    path: [[88.7, 33.7], [86, 34.1], [83, 34.2], [80, 31.4], [74, 29.8], [67, 29],
      [63, 30.4], [61.8, 32.2], [58.6, 32.2], [56, 31.4], [55, 32.4], [53.8, 32.55], [51, 31.95]],
  },
  {
    beat: 'stacks', at: [70, 24], radius: 15, runs: [0.05, 0.79, 1.94],
    path: [[87.4, 19.1], [85, 19.1], [82, 18.6], [79, 16], [68, 15.7], [56.6, 15.7],
      [51, 15.8], [49.5, 16.45], [49.44, 18.6], [50.7, 20]],
  },
];

interface Worker {
  char: CharacterInstance;
  coat: THREE.Mesh;
  path: readonly Point[];
  next: number;
  speed: number;
  waiting: boolean;
  pace: number;
  hp: number;
  body?: RAPIER.RigidBody;
  collider?: RAPIER.Collider;
}

const eye = new THREE.Vector3(), step = new THREE.Vector3();
const upright = new THREE.Quaternion();
const walking = groups(CG.Player, CG.World);

/** Fitted oilskin over the baked civilian jacket, with two reflective bands. */
function oilskin(tint: number): THREE.Mesh {
  const rings = [[0.19, -0.2], [0.19, -0.14], [0.19, -0.1], [0.193, 0.08], [0.196, 0.115],
    [0.203, 0.157], [0.197, 0.218], [0.115, 0.254], [0.076, 0.257]] as const;
  const geo = new THREE.LatheGeometry(rings.map(([x, y]) => new THREE.Vector2(x, y)), 14);
  geo.scale(1, 1, 0.77);
  const paint = new THREE.Color(tint), tape = new THREE.Color(0xffefc9);
  const colors = [];
  for (let i = 0; i < geo.attributes.position!.count; i++) {
    const j = i % rings.length;
    const c = j === 1 || j === 4 ? tape : paint;
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 }));
}

export class MarketEvacuation implements ExtraTarget {
  private ready = false;
  private readonly groups = CROSSINGS.map(route => ({ route, elapsed: -1, next: 0 }));
  private readonly live = new Set<Worker>();
  private readonly coats = [0xf89737, 0x27a9ab, 0xeebc3f].map(oilskin);
  private readonly shape: RAPIER.Capsule;
  private readonly sight: RAPIER.Ray;
  private readonly loco = { speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: -0.08, grounded: true,
    attention: { yaw: 0, pitch: -0.07, tilt: 0, brace: 0.65 } };

  constructor(private readonly ctx: Ctx, private readonly vehicles: VehicleSystem | null) {
    const { R } = ctx.physics;
    this.shape = new R.Capsule(0.52, 0.3);
    this.sight = new R.Ray(eye, step);
    void ctx.characters?.load?.(['civilian'])?.then(() => { this.ready = true; }, () => {});
  }

  update(dt: number, beat?: string): void {
    if (!this.ready || dt <= 0) return;
    const p = this.ctx.player.position;
    for (const group of this.groups) {
      const { route } = group;
      if (beat !== route.beat || group.next === route.runs.length) continue;
      if (group.elapsed < 0) {
        if (Math.hypot(p.x - route.at[0], p.z - route.at[1]) > route.radius) continue;
        group.elapsed = 0;
      }
      group.elapsed += dt;
      if (group.elapsed >= route.runs[group.next]!) this.leave(route.path, group.next++);
    }
    for (const worker of this.live) this.run(worker, dt);
  }

  private leave(path: readonly Point[], index: number): void {
    const { physics, characters, render } = this.ctx;
    const [x, z] = path[0]!;
    // Don't introduce somebody inside fallen masonry or on top of the preceding runner.
    if (physics.overlapCapsule(eye.set(x, 0.93, z), 0.3, 0.52)) return;
    const char = characters.spawn('civilian');
    const coat = this.coats[index]!.clone();
    char.bones[HumanoidBone.chest]!.add(coat);
    char.root.position.set(x, 0, z);
    char.root.rotation.y = Math.atan2(path[1]![0] - x, path[1]![1] - z);
    render.scene.add(char.root);
    const w: Worker = { char, coat, path, next: 1, hp: 36, speed: 2.7, waiting: false, pace: 5.85 - index * 0.32 };
    // Local scenery on network screens must never intercept another player's traces.
    if (this.vehicles && !this.ctx.coop?.world) {
      const { world, R } = physics;
      this.vehicles.addExtra(this);
      w.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, 0.86, z));
      w.collider = world.createCollider(R.ColliderDesc.capsule(0.57, 0.28)
        .setCollisionGroups(groups(CG.World, CG.Projectile)), w.body);
    }
    this.live.add(w);
  }

  private run(w: Worker, dt: number): void {
    const { char, path } = w, root = char.root, p = root.position;
    const { physics, player } = this.ctx;
    const distance = p.distanceTo(player.position);
    if (distance > 65) return this.remove(w);
    const target = path[w.next];
    let moving = false;
    if (target) {
      step.set(target[0] - p.x, 0, target[1] - p.z);
      const remaining = step.length();
      const yaw = Math.atan2(step.x, step.z) - root.rotation.y;
      root.rotation.y += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * (1 - Math.exp(-dt * 16));
      w.speed = Math.min(w.pace, w.speed + 12 * dt);
      step.clampLength(0, w.speed * dt);
      // Check the next stride against new wreckage, ignoring the bystanders' own hit shapes.
      eye.set(p.x, 0.93, p.z);
      // Keep a little room in a doorway when the leader is still visible inside.
      let queued = false;
      for (const other of this.live) {
        if (other === w) break;
        if (other.path === path && other.char.root.position.distanceToSquared(p) < 0.84) queued = true;
      }
      if (!queued && !physics.world.castShape(eye, upright, step, this.shape, 0, 1, true, undefined, walking)) {
        p.add(step);
        if (remaining <= w.speed * dt) w.next++;
        w.body?.setNextKinematicTranslation(eye.set(p.x, 0.86, p.z));
        moving = true;
      }
    }
    if (!moving) {
      // If a doorway is blown out or the player follows, keep the person visible at cover.
      // Wait for a real obstruction before retiring the actor.
      this.sight.origin = player.eye;
      this.sight.dir = step.set(p.x, 1.28, p.z).sub(player.eye);
      if (physics.world.castRay(this.sight, 0.99, true, undefined, walking)) return this.remove(w);
      if (!w.waiting) char.anim.play('block');
      w.speed = 0;
    }
    w.waiting = !moving;
    const lod = distance > 32 ? 2 : distance > 18 ? 1 : 0;
    this.loco.speed = w.speed;
    this.loco.moveZ = moving ? 1 : 0;
    this.loco.attention.yaw = moving && w.next === 3 ? -0.62 : 0;
    char.anim.setLocomotion(this.loco);
    char.anim.update(dt, lod);
    char.setLod?.(lod);
    char.setShadowActive?.(distance < 28);
  }

  private remove(w: Worker, impulse?: THREE.Vector3): void {
    this.live.delete(w);
    if (w.body) this.ctx.physics.world.removeRigidBody(w.body);
    w.coat.removeFromParent();
    if (impulse) this.ctx.gore.ragdoll(w.char, { velocity: impulse });
    else w.char.release();
  }

  shot(collider: RAPIER.Collider, point: THREE.Vector3, amount: number): boolean {
    for (const w of this.live) {
      if (w.collider?.handle !== collider.handle) continue;
      const dir = step.copy(point).sub(this.ctx.player.eye).normalize();
      if ((w.hp -= amount) <= 0) this.remove(w, dir.clone().multiplyScalar(3));
      else w.char.anim.flinch(HumanoidBone.chest, dir, 0.72, point);
      return true;
    }
    return false;
  }

  direct(collider: RAPIER.Collider, point: THREE.Vector3, amount: number): boolean {
    return this.shot(collider, point, amount);
  }

  blast(center: THREE.Vector3, spec: ExplosionSpec): number {
    return this.frameBlow(center, spec.radius, spec.damage);
  }

  frameBlow(center: THREE.Vector3, radius: number, damage: number): number {
    for (const w of this.live) {
      const dir = step.copy(w.char.root.position).sub(center);
      dir.y += 0.9;
      const d = dir.length();
      if (d >= radius) continue;
      if ((w.hp -= damage * (1 - d / radius)) <= 0) {
        const velocity = dir.clone().normalize().multiplyScalar(6);
        velocity.y = 3;
        this.remove(w, velocity);
      }
    }
    // Never count a bystander as a combat hit or award a vehicle kill.
    return 0;
  }

  clear(): void {
    for (const w of this.live) this.remove(w);
    this.vehicles?.removeExtra(this);
    for (const g of this.groups) { g.elapsed = -1; g.next = 0; }
  }
}

/**
 * Guns on the floor. A broken man's weapon leaves his hands as its own mesh, so it stays where he dropped it after he has
 * gone. Cheap arcs with no physics body, for the same reason armour plates have none: nothing needs to hit them.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { rand } from '../../core/math';
import { HumanoidBone as B } from '../../characters/rig';
import type { Enemy } from '../Enemy';
import { FloorWatch } from '../../world/floorWatch';

const MAX_DROPPED = 16;
const GRAVITY = 16;
/** A hand-held prop, as the library attaches it. */
interface Carried {
  bone: number;
  object: THREE.Object3D;
}
interface Holding {
  props?: readonly Carried[];
}

interface Drop {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  resting: boolean;
  /** Who dropped it, and the mesh in his hand it came from, for as long as he might come back for it. */
  owner: Enemy | null;
  prop: THREE.Object3D | null;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _spin = new THREE.Euler();
const _flat = new THREE.Euler();

export class DroppedWeapons {
  private readonly drops: Drop[] = [];
  private cursor = 0;
  private readonly floors = new FloorWatch();

  constructor(private readonly ctx: Ctx) {}

  /** Lets go of everything in his hands, or in one of them. Returns where the last of it is, so he can go after it. */
  drop(e: Enemy, hand?: number): THREE.Vector3 | null {
    const props = (e.char as unknown as Holding).props;
    if (!props) return null;
    let last: THREE.Vector3 | null = null;
    for (const p of props) {
      if (hand !== undefined && p.bone !== hand) continue;
      if ((p.bone !== B.handR && p.bone !== B.handL) || !p.object.visible || !(p.object instanceof THREE.Mesh)) continue;
      last = this.release(p.object, e);
      p.object.visible = false;
    }
    return last;
  }

  /**
   * The gun just dropped at `at` (what `drop` returned) thrown instead: `velocity` m/s, and a hard tumble (the katana's
   * disarm knocks it out of his hands). False if no drop is there.
   */
  fling(at: THREE.Vector3, velocity: THREE.Vector3): boolean {
    const d = this.drops.find(x => x.mesh.position === at);
    if (!d) return false;
    d.velocity.copy(velocity);
    d.spin.set(rand(-9, 9), rand(-6, 6), rand(-9, 9));
    d.resting = false;
    return true;
  }

  /** He got back to it. It leaves the floor and goes back in his hand. False if the slot went to a newer drop while he crawled for it. */
  reclaim(at: THREE.Vector3, e: Enemy): boolean {
    const d = this.drops.find(x => x.mesh.position === at);
    if (!d || d.owner !== e || !d.prop) return false;
    d.mesh.visible = false;
    d.prop.visible = true;
    d.owner = d.prop = null;
    return true;
  }

  /** Somebody else has picked up the one at `at`. */
  take(at: THREE.Vector3): boolean {
    const d = this.drops.find(x => x.mesh.position === at);
    if (!d) return false;
    d.mesh.visible = false;
    d.owner = d.prop = null;
    return true;
  }

  private release(from: THREE.Mesh, e: Enemy): THREE.Vector3 {
    const d = this.slot(from);
    from.getWorldPosition(_p);
    from.getWorldQuaternion(_q);
    from.getWorldScale(_s);
    d.mesh.position.copy(_p);
    d.mesh.quaternion.copy(_q);
    d.mesh.scale.copy(_s);
    // Parts that ride on the weapon (a minigun's barrels, a siege shield's wings) go to the floor with it.
    d.mesh.clear();
    for (const part of from.children) {
      if (!part.userData.dropWith || !(part instanceof THREE.Mesh)) continue;
      const copy = new THREE.Mesh(part.geometry, part.material);
      copy.position.copy(part.position);
      copy.quaternion.copy(part.quaternion);
      copy.scale.copy(part.scale);
      copy.castShadow = true;
      d.mesh.add(copy);
    }
    d.mesh.userData.detachedFrame = this.ctx.time?.frame;
    d.mesh.visible = true;
    d.resting = false;
    d.velocity.set(e.velocity.x * 0.5 + rand(-0.8, 0.8), rand(0.6, 1.6), e.velocity.z * 0.5 + rand(-0.8, 0.8));
    d.spin.set(rand(-5, 5), rand(-3, 3), rand(-5, 5));
    d.owner = e;
    d.prop = from;
    return d.mesh.position;
  }

  /** Oldest out once the cap is reached. */
  private slot(from: THREE.Mesh): Drop {
    if (this.drops.length < MAX_DROPPED) {
      const mesh = new THREE.Mesh(from.geometry, from.material);
      mesh.castShadow = true;
      this.ctx.render.scene.add(mesh);
      const d: Drop = { mesh, velocity: new THREE.Vector3(), spin: new THREE.Vector3(), resting: false, owner: null, prop: null };
      this.drops.push(d);
      return d;
    }
    const d = this.drops[this.cursor]!;
    this.cursor = (this.cursor + 1) % MAX_DROPPED;
    d.mesh.geometry = from.geometry;
    d.mesh.material = from.material;
    return d;
  }

  update(dt: number): void {
    const nav = this.ctx.world.nav;
    const lost = this.floors.lost(this.ctx.world);
    for (const d of this.drops) {
      if (lost && d.resting) {
        d.resting = false;
        d.velocity.setScalar(0);
        d.spin.setScalar(0);
      }
      if (d.resting || !d.mesh.visible) continue;
      d.velocity.y -= GRAVITY * dt;
      d.mesh.position.addScaledVector(d.velocity, dt);
      _spin.set(d.spin.x * dt, d.spin.y * dt, d.spin.z * dt);
      d.mesh.quaternion.multiply(_q.setFromEuler(_spin));
      const ground = nav.groundHeight(d.mesh.position.x, d.mesh.position.y + 0.5, d.mesh.position.z);
      if (Number.isNaN(ground) || d.mesh.position.y > ground + 0.06) continue;
      d.mesh.position.y = ground + 0.06;
      if (d.velocity.y < -2.2) {
        // One clatter, then it lies down on its side.
        d.velocity.y *= -0.3;
        d.velocity.x *= 0.5;
        d.velocity.z *= 0.5;
        d.spin.multiplyScalar(0.4);
        this.ctx.audio.play('casing_heavy', { position: d.mesh.position, volume: 0.7, pitch: 0.6 });
        continue;
      }
      d.resting = true;
      _flat.setFromQuaternion(d.mesh.quaternion, 'YXZ');
      d.mesh.quaternion.setFromEuler(_flat.set(0, _flat.y, Math.PI / 2, 'YXZ'));
    }
  }

  clear(): void {
    for (const d of this.drops) d.mesh.visible = false;
    this.cursor = 0;
  }
}

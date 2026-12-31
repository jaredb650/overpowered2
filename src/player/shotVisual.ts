import * as THREE from 'three';
import { WEAPONS, type WeaponDef } from '../weapons/data';
import { sharedHarpoonGeometry } from '../weapons/harpoon';
import { stakeBody } from '../weapons/ProjectileVisuals';
import { ENTRY, type BulletCam } from './bulletCam';
import type { BulletImpact } from './bulletImpact';
import { mushroom, rounds, vapor, type RoundFinish, type Model } from './bulletVisual';

function shaft(length: number, range: number, tip: number, geometry: () => THREE.BufferGeometry): Model {
  return { length, range, wake: 0, spin: false, build() {
    const steel = new THREE.MeshStandardMaterial({ color: 0xc5d0da, metalness: 0.54, roughness: 0.32 });
    const piece = new THREE.Mesh(geometry(), steel);
    piece.rotation.x = Math.PI / 2;
    piece.position.z = -tip;
    return new THREE.Group().add(piece);
  } };
}

const pellet: Model = {
  length: 0.018, range: 0.29, wake: 0.5, spin: false, build(finish) {
    const metal = new THREE.MeshStandardMaterial({
      color: finish === 'dragon' ? 0xff903c : 0x535357, metalness: 0.22, roughness: 0.52,
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.009, 24, 16), metal);
    ball.position.z = -0.009;
    return new THREE.Group().add(ball);
  },
};

export const models = {
  ...rounds, pellet,
  stake: shaft(0.98, 1.6, 0.55, stakeBody),
  spear: shaft(1.2023, 1.9, 0.34, sharedHarpoonGeometry),
};

export type ProjectileShape = 'stake' | 'spear' | 'shell' | 'howitzer' | 'flak';
export type Shape = keyof typeof models;

/** Resolve the actual chamber and load. Tracers can be shared by completely different projectiles. */
export function shapeOf(def: WeaponDef): Shape {
  if (def.round === 'stake') return def.harpoon ? 'spear' : 'stake';
  if (def.round === 'shell') return def.id === 'howitzer' ? 'howitzer' : def.flak ? 'flak' : 'shell';
  if (def.load === 'needle') return 'needle';
  if (def.id === 'bodkin') return def.tracer === 'sabot' ? 'bodkinTungsten' : 'bodkin';
  if (def.load === 'flechette') return 'flechette';
  if (def.pellets > 1) return 'pellet';
  if (def.slug || WEAPONS[def.id].pellets > 1) return def.id === 'mattock' ? 'mattockSlug' : 'slug';
  switch (def.id) {
    case 'smg': case 'rivet': case 'sprig': return 'pistol';
    case 'tacker': return 'compact';
    case 'autoraffica': return 'subsonic';
    case 'judge': return 'revolver';
    case 'ultramag':
      if (def.tracer === 'heatGhost') return 'ghost';
      return def.casing === 'cannon' ? 'hyper' : 'magnum';
    case 'gimlet': case 'flail': return 'carbine';
    case 'shear': return 'hyperburst';
    case 'harrow': return def.chamber === '9mm' ? 'pistol' : def.chamber === '556' ? 'carbine' : 'rifle';
    case 'furrow': return 'service';
    case 'metalstorm': return 'stacked';
    case 'buzzsaw': return def.muzzlePattern === 'trommel12' ? 'heavy' : 'rotary';
    case 'awl': return def.muzzlePattern === 'awl50' ? 'fifty' : 'heavy';
    case 'piledriver': return 'heavy';
    case 'sabot': return 'sabot';
    case 'auger': return def.spall?.scab ? 'scab' : def.tracer === 'sabot' ? 'tungsten' : 'auger';
    default: return 'rifle';
  }
}

export interface PelletRay {
  dir: THREE.Vector3;
  origin: THREE.Vector3;
  stop: number;
  contact?: number;
  impact?: BulletImpact;
}

export interface FollowUp extends PelletRay {
  kind: Shape;
  finish?: RoundFinish;
  plane: number;
  launch: number;
}

const forward = new THREE.Vector3(0, 0, 1);

/** A Mattock can fire 140 darts. Batch by piece so the whole fan costs
 * the same draw calls as a single dart. Each instance follows its own world-space ray. */
export class ShotVisual {
  private readonly pool = new Map<string, THREE.Group>();
  private readonly fans = new Map<string, { capacity: number; group: THREE.Group }>();
  private readonly volleys = new Map<string, THREE.Group>();
  private readonly salvo = new THREE.Group();
  private readonly pose = new THREE.Object3D();
  private readonly matrix = new THREE.Matrix4();

  private readonly clock = { value: 0 };
  private readonly fade = { value: 1 };
  private readonly spent = new THREE.Group();
  private readonly deformed = new Map<Shape, THREE.InstancedMesh>();

  beginFrame(): void {
    this.spent.clear();
    for (const mesh of this.deformed.values()) mesh.count = 0;
  }

  deform(kind: Shape, impact: BulletImpact, dir: THREE.Vector3, age: number): void {
    const half = models[kind].length / 2;
    let mesh = this.deformed.get(kind);
    if (!mesh) {
      // The body comes first in every model. Fins and cores do not widen the spent round.
      const { geometry } = models[kind].build().children[0] as THREE.Mesh;
      geometry.computeBoundingBox();
      this.deformed.set(kind, mesh = mushroom(geometry.boundingBox!.max.x, half, 512));
    }
    if (!mesh.count) this.spent.add(mesh);
    impact.sample(this.pose, dir, age, half);
    this.pose.updateMatrix();
    this.pose.scale.setScalar(1);
    mesh.setMatrixAt(mesh.count++, this.pose.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  spentRounds(): THREE.Group | null { return this.spent.children.length ? this.spent : null; }

  private model(kind: Shape, finish?: RoundFinish, follow = false): THREE.Group {
    const { build, length, wake } = models[kind];
    const root = build(finish);
    if (wake) {
      const small = kind === 'pellet' || kind === 'flechette' || kind === 'needle';
      const trail = vapor(this.clock, follow ? { value: 1 } : this.fade, wake, small ? 0.39 : 0.8);
      trail.position.z = -length;
      root.add(trail);
    }
    return root;
  }

  private batch(kind: Shape, count: number, finish?: RoundFinish, follow = false): THREE.Group {
    const source = this.model(kind, finish, follow);
    source.updateMatrixWorld();
    const group = new THREE.Group();
    source.traverse(piece => {
      if (!(piece instanceof THREE.Mesh)) return;
      const mesh = new THREE.InstancedMesh(piece.geometry, piece.material, count);
      mesh.name = piece.name;
      mesh.frustumCulled = false;
      mesh.userData.local = piece.matrixWorld.clone();
      group.add(mesh);
    });
    return group;
  }

  /** One round by itself at `at`, flying along `way`: the seeking dart the camera rides. */
  solo(kind: Shape, at: THREE.Vector3, way: THREE.Vector3, seconds: number, finish?: RoundFinish): THREE.Group {
    this.clock.value = seconds;
    this.fade.value = 1;
    const key = finish ? kind + ':' + finish : kind;
    let group = this.pool.get(key);
    if (!group) this.pool.set(key, group = this.model(kind, finish));
    group.position.copy(at);
    group.quaternion.setFromUnitVectors(forward, way);
    return group;
  }

  place(kind: Shape, cam: BulletCam, spread: readonly PelletRay[], seconds: number, finish?: RoundFinish, showLead = true): THREE.Group {
    const lead = cam.bullet;
    const age = seconds - cam.contact;
    this.clock.value = seconds;
    this.fade.value = 1 - THREE.MathUtils.smoothstep(age, 0, ENTRY);
    const key = finish ? kind + ':' + finish : kind;
    if (!spread.length) {
      let group = this.pool.get(key);
      if (!group) this.pool.set(key, group = this.model(kind, finish));
      group.position.copy(lead);
      group.quaternion.setFromUnitVectors(forward, cam.tangent);
      if (models[kind].spin) group.rotateZ(seconds * 8);
      return group;
    }
    const count = spread.length + 1;
    let fan = this.fans.get(key);
    if (!fan || fan.capacity < count) {
      for (const piece of fan?.group.children ?? []) {
        const mesh = piece as THREE.InstancedMesh;
        mesh.dispose();
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      const capacity = Math.max(160, count);
      this.fans.set(key, fan = { capacity, group: this.batch(kind, capacity, finish) });
    }
    const group = fan.group;
    const pieces = group.children as THREE.InstancedMesh[];
    let visible = 0;
    for (let i = showLead ? 0 : 1; i < count; i++) {
      const ray = spread[i - 1];
      const dir = ray ? ray.dir : cam.tangent;
      if (ray) {
        const travel = ray.contact === undefined ? cam.travel
          : cam.travel <= cam.distance ? ray.contact * (cam.travel / cam.distance)
          : ray.contact + (cam.travel - cam.distance);
        if (ray.impact && ray.impact.outcome !== 'through' && age > 0) {
          this.deform(kind, ray.impact, dir, age);
          continue;
        }
        if (travel > ray.stop + 1e-5) continue;
        this.pose.position.copy(ray.origin).addScaledVector(dir, travel);
      } else {
        this.pose.position.copy(lead);
      }
      this.pose.quaternion.setFromUnitVectors(forward, dir);
      if (models[kind].spin) this.pose.rotateZ(seconds * 8);
      this.pose.updateMatrix();
      for (const mesh of pieces) mesh.setMatrixAt(visible, this.matrix.multiplyMatrices(this.pose.matrix, mesh.userData.local));
      visible++;
    }
    for (const mesh of pieces) {
      mesh.count = visible;
      mesh.instanceMatrix.needsUpdate = true;
    }
    return group;
  }

  /** Each entry comes from a fired ray, including every pellet. Travel quickly
   * to the edge of the close-up, then cross the last meter in slow motion.
   * A miss continues past the subject instead of snapping onto the body. */
  follow(rounds: FollowUp[], seconds: number): THREE.Group {
    this.clock.value = seconds;
    this.salvo.clear();
    let kept = 0;
    for (const shot of rounds) {
      const age = seconds - shot.launch;
      const start = Math.max(0, shot.plane - 1.32);
      const travel = age < 0.08 ? start * age / 0.08 : start + (age - 0.08) * 2.55;
      if (shot.impact && shot.impact.outcome !== 'through' && shot.contact !== undefined && travel > shot.contact) {
        const hitAt = shot.contact < start ? 0.08 * shot.contact / start : 0.08 + (shot.contact - start) / 2.55;
        this.deform(shot.kind, shot.impact, shot.dir, age - hitAt);
        rounds[kept++] = shot;
        continue;
      }
      if (travel > shot.stop) continue;
      rounds[kept++] = shot;
      const key = shot.finish ? shot.kind + ':' + shot.finish : shot.kind;
      let group = this.volleys.get(key);
      if (!group) {
        this.volleys.set(key, group = this.batch(shot.kind, 256, shot.finish, true));
      }
      const pieces = group.children as THREE.InstancedMesh[];
      if (!group.parent) {
        for (const mesh of pieces) mesh.count = 0;
        this.salvo.add(group);
      }
      const index = pieces[0].count;
      if (index >= pieces[0].instanceMatrix.count) continue;
      this.pose.position.copy(shot.origin).addScaledVector(shot.dir, travel);
      this.pose.quaternion.setFromUnitVectors(forward, shot.dir);
      this.pose.updateMatrix();
      for (const mesh of pieces) {
        mesh.setMatrixAt(index, this.matrix.multiplyMatrices(this.pose.matrix, mesh.userData.local));
        mesh.count++;
      }
    }
    rounds.length = kept;
    for (const group of this.salvo.children) {
      for (const mesh of group.children as THREE.InstancedMesh[]) mesh.instanceMatrix.needsUpdate = true;
    }
    return this.salvo;
  }
}

import * as THREE from 'three';
import { isDart } from '../core/contracts';
import { WEAPONS, type WeaponDef } from '../weapons/data';
import { sharedHarpoonGeometry } from '../weapons/harpoon';
import { stakeBody } from '../weapons/ProjectileVisuals';
import type { BulletCam } from './bulletCam';
import type { BulletImpact } from './bulletImpact';
import { makeRound, mushroom } from './bulletVisual';

export type ProjectileShape = 'stake' | 'spear' | 'shell';
export type Shape = ProjectileShape | 'round' | 'pellet' | 'slug' | 'flechette' | 'sabot';

export function shapeOf(def: WeaponDef): Shape {
  if (isDart(def.load)) return 'flechette';
  if (def.pellets > 1) return 'pellet';
  if (def.slug || def.tracer.startsWith('heatSlug') || def.id === 'judge' || WEAPONS[def.id].pellets > 1) return 'slug';
  if (def.tracer === 'sabot' || def.tracer === 'auger') return 'sabot';
  return 'round';
}

export const radius: Record<Shape, number> = {
  round: 0.22, pellet: 0.29, slug: 0.21, flechette: 0.32, sabot: 0.53, shell: 0.52, stake: 1.6, spear: 1.9,
};

// Distance from the model origin to the point that touches the surface first.
const nose: Record<Shape, number> = {
  round: 0.037, pellet: 0.011, slug: 0.024, flechette: 0.068, sabot: 0.1258, shell: 0.125, stake: 0.49, spear: 0.6,
};

export interface PelletRay {
  dir: THREE.Vector3;
  origin: THREE.Vector3;
  stop: number;
  /** Distance to the featured body, even if the pellet kept going. */
  contact?: number;
  impact?: BulletImpact;
}

export interface FollowUp extends PelletRay {
  kind: Shape;
  plane: number;
  launch: number;
}

const forward = new THREE.Vector3(0, 0, 1);

function model(kind: Shape): THREE.Group {
  if (kind === 'round') return makeRound();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.rotation.x = Math.PI / 2;
  const steel = new THREE.MeshStandardMaterial({ color: 0xc5d0da, metalness: 0.54, roughness: 0.32, emissive: 0x4e5259 });
  const copper = new THREE.MeshStandardMaterial({ color: 0xea903f, metalness: 0.48, roughness: 0.34, emissive: 0x522008 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.81, 0.08) });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y = 0) => {
    const piece = new THREE.Mesh(geo, mat);
    piece.position.y = y;
    body.add(piece);
    return piece;
  };
  switch (kind) {
    case 'spear': add(sharedHarpoonGeometry(), steel, 0.26); break;
    case 'stake': add(stakeBody(), steel, -0.06); break;
    case 'pellet': add(new THREE.SphereGeometry(0.011, 16, 12), copper); break;
    case 'shell':
    case 'slug':
      add(new THREE.CylinderGeometry(0.018, 0.021, 0.048, 24), steel);
      add(new THREE.CylinderGeometry(0.0215, 0.0215, 0.013, 24), copper, -0.012);
      add(new THREE.CylinderGeometry(0.021, 0.021, 0.002, 24), glow, -0.023);
      if (kind === 'shell') {
        add(new THREE.ConeGeometry(0.018, 0.039, 24), copper, 0.043);
        body.scale.setScalar(2);
      }
      break;
    case 'sabot':
    case 'flechette':
      add(new THREE.CylinderGeometry(0.003, 0.004, 0.085, 10), steel);
      add(new THREE.ConeGeometry(0.004, 0.026, 10), copper, 0.055);
      for (let i = 0; i < 2; i++)
        add(new THREE.BoxGeometry(0.021, 0.018, 0.0014), steel, -0.037).rotation.y = i * Math.PI / 2;
      add(new THREE.CylinderGeometry(0.004, 0.004, 0.004, 10), glow, -0.046);
      if (kind === 'sabot') body.scale.setScalar(1.85);
  }
  return root;
}

/** A Mattock can fire 140 darts. Batch by piece so the whole fan costs
 * the same draw calls as a single dart. Each instance follows its own world-space ray. */
export class ShotVisual {
  private readonly pool = new Map<Shape, THREE.Group>();
  private readonly fans = new Map<Shape, { capacity: number; group: THREE.Group }>();
  private readonly volleys = new Map<Shape, THREE.Group>();
  private readonly salvo = new THREE.Group();
  private readonly pose = new THREE.Object3D();
  private readonly matrix = new THREE.Matrix4();

  private readonly spent = new THREE.Group();
  private readonly deformed = new Map<Shape, THREE.InstancedMesh>();

  beginFrame(): void {
    this.spent.clear();
    for (const mesh of this.deformed.values()) mesh.count = 0;
  }

  deform(kind: Shape, impact: BulletImpact, dir: THREE.Vector3, age: number): void {
    let mesh = this.deformed.get(kind);
    if (!mesh) {
      const radius = kind === 'slug' ? 0.021 : kind === 'pellet' ? 0.011 : kind === 'flechette' ? 0.005 : 0.013;
      this.deformed.set(kind, mesh = mushroom(radius, nose[kind], 512));
    }
    if (!mesh.count) this.spent.add(mesh);
    impact.sample(this.pose, dir, age, nose[kind]);
    this.pose.updateMatrix();
    this.pose.scale.setScalar(1);
    mesh.setMatrixAt(mesh.count++, this.pose.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  spentRounds(): THREE.Group | null { return this.spent.children.length ? this.spent : null; }

  private batch(kind: Shape, count: number): THREE.Group {
    const source = model(kind);
    source.updateMatrixWorld();
    const group = new THREE.Group();
    source.traverse(piece => {
      if (!(piece instanceof THREE.Mesh)) return;
      const mesh = new THREE.InstancedMesh(piece.geometry, piece.material, count);
      mesh.frustumCulled = false;
      mesh.userData.local = piece.matrixWorld.clone();
      group.add(mesh);
    });
    return group;
  }

  place(kind: Shape, cam: BulletCam, spread: readonly PelletRay[], showLead = true, age = 0): THREE.Group {
    let group = this.pool.get(kind);
    if (!spread.length) {
      if (!group) this.pool.set(kind, group = model(kind));
      group.position.copy(cam.bullet).addScaledVector(cam.tangent, -nose[kind]);
      group.quaternion.setFromUnitVectors(forward, cam.tangent);
      return group;
    }
    const count = spread.length + 1;
    let fan = this.fans.get(kind);
    if (!fan || fan.capacity < count) {
      for (const piece of fan?.group.children ?? []) {
        const mesh = piece as THREE.InstancedMesh;
        mesh.dispose();
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      const capacity = Math.max(160, count);
      this.fans.set(kind, fan = { capacity, group: this.batch(kind, capacity) });
    }
    group = fan.group;
    const pieces = group.children as THREE.InstancedMesh[];
    let visible = 0;
    for (let i = showLead ? 0 : 1; i < count; i++) {
      const ray = spread[i - 1];
      const dir = ray ? ray.dir : cam.tangent;
      if (ray) {
        // Synchronize entry with the wound reveal. Misses and cover use
        // the lead pellet's travel distance along their own rays.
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
        this.pose.position.copy(cam.bullet);
      }
      this.pose.position.addScaledVector(dir, -nose[kind]);
      this.pose.quaternion.setFromUnitVectors(forward, dir);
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
      let group = this.volleys.get(shot.kind);
      if (!group) {
        this.volleys.set(shot.kind, group = this.batch(shot.kind, 256));
      }
      const pieces = group.children as THREE.InstancedMesh[];
      if (!group.parent) {
        for (const mesh of pieces) mesh.count = 0;
        this.salvo.add(group);
      }
      const index = pieces[0].count;
      if (index >= pieces[0].instanceMatrix.count) continue;
      this.pose.position.copy(shot.origin).addScaledVector(shot.dir, travel - nose[shot.kind]);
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

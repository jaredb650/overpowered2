import * as THREE from 'three';
import { isDart } from '../core/contracts';
import { WEAPONS, type WeaponDef } from '../weapons/data';
import { sharedHarpoonGeometry } from '../weapons/harpoon';
import { stakeBody } from '../weapons/ProjectileVisuals';
import { ENTRY, type BulletCam } from './bulletCam';
import { makeRound, vapor } from './bulletVisual';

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

export interface FollowUp {
  kind: Shape;
  dir: THREE.Vector3;
  origin: THREE.Vector3;
  stop: number;
  plane: number;
  launch: number;
}

const forward = new THREE.Vector3(0, 0, 1);

function solid(kind: Shape): THREE.Group {
  if (kind === 'round') return makeRound();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.rotation.x = Math.PI / 2;
  const steel = new THREE.MeshStandardMaterial({ color: 0xc5d0da, metalness: 0.54, roughness: 0.32 });
  const copper = new THREE.MeshStandardMaterial({ color: 0xea903f, metalness: 0.48, roughness: 0.34 });
  const lead = new THREE.MeshStandardMaterial({ color: 0x535357, metalness: 0.22, roughness: 0.52 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y = 0) => {
    const piece = new THREE.Mesh(geo, mat);
    piece.position.y = y;
    body.add(piece);
    return piece;
  };
  switch (kind) {
    case 'spear': add(sharedHarpoonGeometry(), steel, 0.26); break;
    case 'stake': add(stakeBody(), steel, -0.06); break;
    case 'pellet': add(new THREE.SphereGeometry(0.011, 24, 16), lead); break;
    case 'shell':
    case 'slug':
      add(new THREE.CylinderGeometry(0.018, 0.021, 0.048, 24), steel);
      add(new THREE.CylinderGeometry(0.0215, 0.0215, 0.013, 24), copper, -0.012);
      add(new THREE.CylinderGeometry(0.021, 0.021, 0.002, 24), lead, -0.023);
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
      add(new THREE.CylinderGeometry(0.004, 0.004, 0.004, 10), lead, -0.046);
      if (kind === 'sabot') body.scale.setScalar(1.85);
  }
  return root;
}

/** A Mattock can fire 140 darts. Batch by piece so the whole fan costs
 * the same draw calls as a single dart. All positions are local to the lethal ray. */
export class ShotVisual {
  private readonly pool = new Map<Shape, THREE.Group>();
  private readonly fans = new Map<Shape, { capacity: number; group: THREE.Group }>();
  private readonly volleys = new Map<Shape, THREE.Group>();
  private readonly salvo = new THREE.Group();
  private readonly pose = new THREE.Object3D();
  private readonly matrix = new THREE.Matrix4();

  private readonly clock = { value: 0 };
  private readonly fade = { value: 1 };

  private model(kind: Shape, follow = false): THREE.Group {
    const root = solid(kind);
    if (kind === 'spear' || kind === 'stake') return root;
    const small = kind === 'pellet' || kind === 'flechette';
    const size = small ? 0.56 : kind === 'shell' || kind === 'sabot' ? 1.6 : 1;
    const wake = vapor(this.clock, follow ? { value: 1 } : this.fade, size, small ? 0.39 : 0.8);
    wake.position.z = kind === 'sabot' ? -0.089 : kind === 'flechette' ? -0.048 : kind === 'shell' ? -0.048 : -nose[kind];
    root.add(wake);
    return root;
  }

  private batch(kind: Shape, count: number, follow = false): THREE.Group {
    const source = this.model(kind, follow);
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

  place(kind: Shape, cam: BulletCam, spread: readonly THREE.Vector3[], seconds: number): THREE.Group {
    const fraction = Math.min(seconds / cam.contact, 1);
    this.clock.value = seconds;
    this.fade.value = 1 - THREE.MathUtils.smoothstep(seconds - cam.contact, 0, ENTRY);
    let group = this.pool.get(kind);
    if (!spread.length) {
      if (!group) this.pool.set(kind, group = this.model(kind));
      group.position.copy(cam.bullet).addScaledVector(cam.tangent, -nose[kind]);
      group.quaternion.setFromUnitVectors(forward, cam.tangent);
      if (kind === 'round') group.rotateZ(seconds * 8);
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
    group.position.copy(cam.bullet).addScaledVector(cam.tangent, -nose[kind]);
    const pieces = group.children as THREE.InstancedMesh[];
    for (let i = 0; i < count; i++) {
      const dir = i ? spread[i - 1] : cam.tangent;
      this.pose.quaternion.setFromUnitVectors(forward, dir);
      // Keep the actual angular pattern. Stagger neighbors along their paths
      // to separate overlapping silhouettes without consuming gameplay RNG.
      this.pose.position.subVectors(dir, cam.direction).multiplyScalar(0.85 + fraction * 1.95);
      if (i) this.pose.position.addScaledVector(dir, -((i * 0.618) % 1) * (0.045 + fraction * 0.14) * (1 - fraction ** 6));
      this.pose.updateMatrix();
      for (const mesh of pieces) mesh.setMatrixAt(i, this.matrix.multiplyMatrices(this.pose.matrix, mesh.userData.local));
    }
    for (const mesh of pieces) {
      mesh.count = count;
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
      if (travel > Math.min(shot.stop + nose[shot.kind] * 2, shot.plane + 2.5)) continue;
      rounds[kept++] = shot;
      let group = this.volleys.get(shot.kind);
      if (!group) {
        this.volleys.set(shot.kind, group = this.batch(shot.kind, 256, true));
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

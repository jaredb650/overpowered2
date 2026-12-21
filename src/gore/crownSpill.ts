/** Loose folds start seated in the exposed cavity. While inside the lip they
 * slide in the head frame. Once clear they become independent physics chunks. */
import * as THREE from 'three';
import type { ChunkField } from './chunks';
import { fractureRadii, rimHeight, type CranialCut } from './cranial';
import { blob, noise, Soup, tissue, tube } from './stumps/kit';

const V = THREE.Vector3;
const front = new V(0, 0, 1);
const dir = new V(), drop = new V(), p = new V(), v = new V();
const acceleration = new V(), radial = new V();
const orientation = new THREE.Quaternion(), worldRotation = new THREE.Quaternion();
const inverse = new THREE.Quaternion();
const half = new V();

let geometry: THREE.BufferGeometry | undefined;
function folds(): THREE.BufferGeometry {
  if (geometry) return geometry;
  const s = new Soup();
  for (let i = -1; i <= 1; i++) {
    blob(s, 14, 9, (n, out) => {
      const r = 0.012 + 0.0019 * noise(n.x * 2, n.y * 3, n.z * 3 + i) + 0.002 * Math.abs(Math.sin(n.y * 5 + n.x + i));
      out.set(i * 0.011 + n.x * r * 0.76 + 0.003 * Math.sin(n.y * 3 + i),
        n.y * r * (1.54 - 0.16 * i) + i * 0.002, n.z * r - Math.abs(i) * 0.003);
    }, (x, o) => tissue.brain(o, 0.5 + 0.28 * Math.cos(220 * x.y + i)).blood(0.47 + 0.17 * Math.sin(i + 280 * x.x), 0.44).stain(0.39));
  }
  const vein = Array.from({ length: 10 }, (_, i) => new V(0.006 + 0.002 * Math.sin(i), (i - 5) * 0.004,
    Math.sqrt(Math.max(0, 1 - ((i - 5) / 5) ** 2)) * 0.011));
  tube(s, vein, (_, t) => 0.0016 - 0.0008 * t, (_, o) => tissue.vein(o).blood(0.34), { sides: 5 });
  geometry = s.geometry();
  geometry.setAttribute('aRest', geometry.getAttribute('position').clone());
  geometry.boundingBox!.getSize(half).multiplyScalar(0.5);
  return geometry;
}

interface Fold {
  id: number;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  offset: THREE.Vector3;
  travel: THREE.Vector3;
  age: number;
  slide: THREE.Vector3;
  sliding: boolean;
}

export const SPILLED = 7;

export class CrownSpill {
  private readonly folds: Fold[] = [];
  private readonly prev = new V();
  private readonly velocity = new V();
  private readonly normal: THREE.Vector3;
  private readonly toPlane: THREE.Quaternion;
  private readonly radius: Float32Array;

  constructor(readonly cut: CranialCut, private readonly scale: number, public released: number,
    mat: THREE.Material, group: THREE.Group, skin: THREE.SkinnedMesh) {
    this.normal = cut.half.clone().normalize();
    const rotation = new THREE.Quaternion().setFromUnitVectors(front, this.normal);
    this.toPlane = rotation.clone().invert();
    this.radius = fractureRadii(skin, cut, scale, rotation);
    this.prev.copy(cut.centre).applyMatrix4(group.matrixWorld);
    for (let i = 0; i < 3; i++) {
      if (released & (1 << i)) continue;
      const a = cut.centre.y * 115 + i * 2.094;
      const mesh = new THREE.Mesh(folds(), mat);
      const size = cut.classic ? 1.14 + 0.12 * Math.sin(a * 1.7) : 0.92 + 0.16 * Math.sin(a * 1.7);
      mesh.scale.setScalar(scale * (size - i * 0.14));
      const offset = new V(Math.cos(a) * 0.024, Math.sin(a) * 0.024, -0.003 - i * 0.002).multiplyScalar(scale).applyQuaternion(rotation);
      mesh.quaternion.copy(rotation).multiply(orientation.setFromAxisAngle(front, a + 0.37));
      mesh.position.copy(cut.centre).add(offset).addScaledVector(this.normal, rimHeight(cut, offset));
      mesh.name = 'wound:loose-fold';
      group.add(mesh);
      this.folds.push({ id: i, mesh, offset, travel: new V(), slide: new V(), age: 0, sliding: false });
    }
  }

  update(matrix: THREE.Matrix4, dt: number, chunks: ChunkField, interrupted: boolean): number {
    if (dt <= 0 || !this.folds.length) return this.released;
    const { centre } = this.cut, s = this.scale;
    p.copy(centre).applyMatrix4(matrix);
    v.subVectors(p, this.prev).multiplyScalar(1 / dt);
    if (dt > 0.15 || this.prev.distanceToSquared(p) > 0.16) {
      v.setScalar(0);
      this.velocity.setScalar(0);
    }
    this.prev.copy(p);
    acceleration.subVectors(this.velocity, v).multiplyScalar(1 / dt).clampLength(0, 15);
    this.velocity.copy(v).clampLength(0, 6);
    worldRotation.setFromRotationMatrix(matrix);
    inverse.copy(worldRotation).invert();
    drop.set(0, -1, 0).addScaledVector(acceleration, 0.035).applyQuaternion(inverse);
    const tilt = drop.dot(this.normal);
    dir.copy(drop).addScaledVector(this.normal, -tilt);
    const delta = Math.min(dt, 0.066);
    for (let i = this.folds.length - 1; i >= 0; i--) {
      const fold = this.folds[i]!, { mesh, travel, slide, id, offset } = fold;
      // Friction initially holds the folds in place. A shallow tilt can free
      // one while the rest stay seated until the head rolls farther.
      const open = interrupted || tilt > -0.64 + 0.19 * id;
      fold.age = open ? fold.age + delta : Math.max(0, fold.age - delta * 2);
      if (fold.age > 0.032 + id * 0.043 || interrupted) fold.sliding = true;
      if (!fold.sliding) continue;
      // Gravity drives the slide, including a reversal if the body rolls back.
      // An inverted cavity or another break can also free tissue straight out.
      slide.multiplyScalar(Math.exp(-delta * (open ? 7 : 18)));
      slide.addScaledVector(dir, (open ? 4.6 : 0.3) * delta);
      slide.addScaledVector(this.normal, Math.max(interrupted ? 2.8 : 0, tilt * 5.5) * delta);
      travel.addScaledVector(slide, delta);
      const lift = travel.dot(this.normal);
      radial.copy(offset).add(travel).applyQuaternion(this.toPlane);
      const count = this.radius.length;
      const angle = Math.atan2(radial.y, radial.x) * count / (2 * Math.PI);
      const rim = this.radius[(count + Math.round(angle)) % count]!;
      const edge = Math.hypot(radial.x, radial.y) / Math.max(0.046 * s, rim * 0.94);
      const ramp = THREE.MathUtils.smoothstep(edge, 0.38, 0.92);
      const rise = rimHeight(this.cut, radial.copy(offset).add(travel));
      mesh.position.copy(centre).add(radial).addScaledVector(this.normal, rise + 0.027 * s * ramp);
      mesh.rotateX(delta * slide.length() * (4.8 + id));
      if (edge < 1 && lift < 0.045 * s) continue;
      p.copy(mesh.position).applyMatrix4(matrix);
      v.copy(slide).applyQuaternion(worldRotation).add(this.velocity);
      orientation.multiplyQuaternions(worldRotation, mesh.quaternion);
      chunks.register('part:brain-fold', mesh.geometry, mesh.material, half, 36);
      chunks.spawn('part:brain-fold', p.x, p.y, p.z, v.x, v.y, v.z, mesh.scale.x, orientation, 6);
      mesh.removeFromParent();
      this.folds.splice(i, 1);
      this.released |= 1 << id;
    }
    return this.released;
  }

  dispose(): void {
    // Geometry is shared with the chunk pool and the other heads.
    for (const fold of this.folds) fold.mesh.removeFromParent();
    this.folds.length = 0;
  }
}

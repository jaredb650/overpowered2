import { BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { smoothstep } from '../../core/math';

const count = 11, sides = 7, rings = 12;
const a = new Vector3(), b = new Vector3(), centre = new Vector3();
const dir = new Vector3(), right = new Vector3(), normal = new Vector3();

/** A single moving surface spanning two animated anchors. Each fibre has
 * its own slack and breaking point. The loose tips whip back to either end. */
export class Ligaments {
  private readonly position = new Float32BufferAttribute(new Float32Array(3 * count * rings * sides), 3)
    .setUsage(DynamicDrawUsage);
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;

  private readonly neck: boolean;

  constructor(site: 'neck' | 'back' = 'back') {
    this.neck = site === 'neck';
    const geometry = new BufferGeometry(), triangles: number[] = [], colors: number[] = [];
    const color = new Color();
    for (let i = 0; i < count; i++) {
      color.setHex([0x58040b, 0x98130f, 0x4d0911, 0xc45137, 0x7e1511][i % 5]!);
      for (let j = 0; j < rings; j++) {
        const start = (i * rings + j) * sides;
        for (let k = 0; k < sides; k++) {
          const shade = 0.74 + 0.28 * Math.sin(4 * k + i + j * 0.6);
          colors.push(color.r * shade, color.g * shade, color.b * shade);
          if (j === 0) continue;
          const u = start + k, v = start + (k + 1) % sides;
          triangles.push(u - sides, v - sides, u, u, v - sides, v);
        }
      }
    }
    geometry.setIndex(triangles);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    this.mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.28, side: DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Endpoints in mesh parent space. Progress continues after the rigid parts separate. */
  pose(start: Vector3, end: Vector3, radius: number, progress: number): void {
    this.mesh.visible = progress >= 0 && progress < 1;
    if (!this.mesh.visible) return;
    dir.subVectors(end, start).normalize();
    right.set(0, 0, 1);
    if (Math.abs(dir.z) > 0.9) right.set(1, 0, 0);
    right.cross(dir).normalize();
    normal.crossVectors(dir, right);
    const taut = this.neck ? smoothstep(0.19, 0.42, start.distanceTo(end)) : 0;
    for (let i = 0; i < count; i++) {
      const phase = 2.4 * i + (this.neck ? 0.38 * Math.cos(3.2 * i) : 0);
      const x = Math.sin(phase) * radius, z = Math.cos(phase) * radius;
      const snap = this.neck && i === 6 ? 0.16 : 0.31 + 0.049 * ((i * 7) % count);
      const recoil = smoothstep(snap, snap + 0.19, progress);
      const loose = Math.sin(Math.PI * recoil);
      a.copy(i % 2 ? start : end).addScaledVector(right, x).addScaledVector(normal, z);
      b.copy(i % 2 ? end : start).addScaledVector(right, 0.56 * x).addScaledVector(normal, z * 0.42);
      b.lerp(a, recoil).addScaledVector(right, x * loose).addScaledVector(normal, z * loose);
      for (let j = 0; j < rings; j++) {
        const t = j / (rings - 1), belly = Math.sin(t * Math.PI);
        centre.lerpVectors(a, b, t).addScaledVector(right, x * belly * (0.17 + loose));
        centre.y -= radius * belly * (0.7 * (1 - progress) + loose * 1.1) * (1 - recoil);
        if (this.neck) {
          // Twisted strips wind around the column. Slack disappears at
          // different rates on the two sides when the helmet starts to lift.
          const wrap = belly * (0.46 * Math.sin(phase + t * 3) + 0.09 * Math.sin(t * 13 + i) * (1 - taut));
          centre.addScaledVector(normal, wrap * x).addScaledVector(right, -wrap * z);
        }
        let width = radius * (i % 3 ? 0.137 : 0.29) * (1 - recoil) * (1 - 0.57 * belly)
          * (0.9 + 0.16 * Math.sin(j * 2.5 + i));
        if (this.neck) {
          const knot = Math.sin(j * 1.18 + 2.73 * i);
          width *= (1.1 + 0.51 * knot + 0.24 * Math.cos(j * 2.2 + i)) * (1 - 0.6 * taut * belly);
        }
        const depth = this.neck ? width * (0.74 + 0.33 * Math.cos(j + i)) : width;
        for (let k = 0; k < sides; k++) {
          const angle = k * Math.PI * 2 / sides, u = width * Math.cos(angle), v = depth * Math.sin(angle);
          this.position.setXYZ((i * rings + j) * sides + k,
            centre.x + u * right.x + v * normal.x, centre.y + u * right.y + v * normal.y, centre.z + u * right.z + v * normal.z);
        }
      }
    }
    this.position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

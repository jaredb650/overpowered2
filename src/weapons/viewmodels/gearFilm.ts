import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { clamp, smoothstep } from '../../core/math';
import { MAX_STEPS, type GearPath } from './gearSurface';

const centre = new Vector3(), normal = new Vector3(), side = new Vector3(), p = new Vector3(), n = new Vector3();
const EXTRA_SECTIONS = 27;

/** One strip buffer for the entire rig. At a bend both adjoining faces share
 * the same three vertices. The edges sit on the surface, with a wet ridge
 * down the middle and a little more material at the two ends. */
export class GearFilm {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  private readonly position: BufferAttribute;
  private readonly normal: BufferAttribute;
  private readonly color: BufferAttribute;
  private readonly index: BufferAttribute;
  private verts = 0;
  private indices = 0;

  constructor(slots: number) {
    const g = new BufferGeometry();
    const sections = slots * (MAX_STEPS + EXTRA_SECTIONS + 1);
    const channel = (name: string) => {
      const a = new BufferAttribute(new Float32Array(sections * 9), 3).setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.position = channel('position');
    this.normal = channel('normal');
    this.color = channel('color');
    this.index = new BufferAttribute(new Uint16Array(sections * 12), 1).setUsage(DynamicDrawUsage);
    g.setIndex(this.index);
    g.setDrawRange(0, 0);
    this.mesh = new Mesh(g, new MeshStandardMaterial({
      name: 'vm-wet-film', roughness: 0.22, emissive: 0x310004, vertexColors: true,
    }));
    this.mesh.visible = this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.verts = this.indices = 0;
    this.mesh.visible = false;
  }

  write(path: GearPath, pose: Matrix4, travel: number, radius: number, wet: number): void {
    if (travel < 0.00035 || radius < 0.00035) return;
    const first = this.verts;
    const orientation = pose.determinant() < 0 ? -1 : 1;
    for (let i = 0; i < path.count; ++i) {
      const k = path.knots[i]!, next = path.knots[i + 1]!;
      if (k.distance >= travel) break;
      const length = next.distance - k.distance;
      if (length < 1e-6) continue;
      const full = Math.min(1, (travel - k.distance) / length);
      // Each crossed face gets at least one interval. Share the rest
      // by arc length, so a long flat can't turn into a straight wedge.
      const steps = 1 + Math.floor(EXTRA_SECTIONS * length / path.length);
      for (let j = this.verts === first ? 0 : 1; j <= steps; ++j) {
        const f = full * j / steps;
        const d = k.distance + f * length, u = d / travel;
        centre.lerpVectors(k.p, next.p, f).applyMatrix4(pose);
        normal.copy(k.n);
        if (f === 1) normal.add(next.n).normalize();
        normal.transformDirection(pose);
        side.lerpVectors(k.rail, next.rail, f);
        const stretch = side.length();
        side.transformDirection(pose).multiplyScalar(orientation);
        const cap = 0.12 + 0.88 * smoothstep(0, radius * 0.78, Math.min(d, travel - d));
        const bead = Math.exp(-1 * ((d - radius * 0.64) / (radius * 0.54)) ** 2);
        const ridge = 0.40 + 0.49 * bead + 0.18 * u ** 3 + 0.078 * Math.sin(d * 478);
        const width = Math.min(k.width * (1 - f) + next.width * f, radius * cap * ridge) * stretch;
        centre.addScaledVector(side, width * 0.18 * Math.sin(d * 339) * (4 * f * (1 - f)));
        const h = 0.00016 + radius * 0.17 * ridge;
        for (let t = -1; t <= 1; ++t) {
          p.copy(centre).addScaledVector(side, width * t).addScaledVector(normal, t ? 0.00008 : h);
          n.copy(normal).addScaledVector(side, t * 0.42).normalize();
          this.position.setXYZ(this.verts, p.x, p.y, p.z);
          this.normal.setXYZ(this.verts, n.x, n.y, n.z);
          this.color.setXYZ(this.verts, 0.07 + wet * (t ? 0.12 : 0.26) * clamp(0.76 + 0.3 * u), 0.003, 0.007);
          this.verts++;
        }
        if (this.verts > first + 3) {
          for (let v = this.verts - 6; v < this.verts - 4; ++v) {
            this.index.array[this.indices++] = v;
            this.index.array[this.indices++] = v + 1;
            this.index.array[this.indices++] = v + 3;
            this.index.array[this.indices++] = v + 1;
            this.index.array[this.indices++] = v + 4;
            this.index.array[this.indices++] = v + 3;
          }
        }
      }
    }
  }

  end(): void {
    this.mesh.geometry.setDrawRange(0, this.indices);
    if (!this.indices) return;
    this.mesh.visible = true;
    this.upload(this.index, this.indices);
    this.upload(this.position, this.verts * 3);
    this.upload(this.normal, this.verts * 3);
    this.upload(this.color, this.verts * 3);
  }

  private upload(a: BufferAttribute, n: number): void {
    a.clearUpdateRanges();
    a.addUpdateRange(0, n);
    a.needsUpdate = true;
  }
}

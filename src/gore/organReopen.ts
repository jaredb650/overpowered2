import { Matrix4, Ray, Triangle, Vector3, type InstancedMesh } from 'three';
import { polygonizeOrgan } from '../characters/anatomy/organCut';
import { SECTION_VERTICES, type CutMaterial, type OrganSection } from '../characters/anatomy/organId';
import { materialPoint, sectionFromCut } from '../characters/anatomy/organMaterial';
import { clamp } from '../core/math';

const tmp = new Vector3(), hit = new Vector3(), normal = new Vector3();
const a = new Vector3(), b = new Vector3(), c = new Vector3(), bary = new Vector3();
const ray = new Ray(), matrix = new Matrix4();
const start = new Vector3(), direction = new Vector3(), original = new Vector3();
const posed = new Float32Array(3 * SECTION_VERTICES);

function seat(p: Vector3, data: ArrayLike<number>, knee: number): void {
  normal.fromArray(data);
  const h = p.dot(normal) + data[3]!;
  if (h >= knee || normal.lengthSq() < 0.5) return;
  const t = clamp(0.5 + 0.5*h/knee);
  tmp.copy(p).addScaledVector(normal, -p.dot(normal));
  p.addScaledVector(normal, knee*t*t - h).addScaledVector(tmp, 0.13*(1-t)*(1-t));
}

/** Evaluate the same bend and both contact planes as deformOrgan only
 * after a broad phase hit. A hole between two lobes remains empty. */
function pose(mesh: InstancedMesh, count: number): void {
  const g = mesh.geometry.attributes;
  const low = g.aOrganLow!.array, high = g.aOrganHigh!.array;
  const across = low[3]! < 0;
  const m = mesh.instanceMatrix.array;
  const k = Math.max(0.002, 0.17 * Math.hypot(m[4], m[5], m[6]));
  matrix.fromArray(m).setPosition(0,0,0);
  for (let i = 0; i < count; i++) {
    a.fromBufferAttribute(g.position!, i);
    const y = across ? a.x : a.y;
    const lag = y < 0 ? low : high;
    const u = y * Math.abs(lag[3]!);
    const bend = 0.5 * lag[across ? 0 : 1]! * Math.abs(u) * u;
    const width = 1 / Math.sqrt(Math.max(0.12, 1 + 3 * bend));
    a.multiplyScalar(width).addScaledVector(b.fromArray(lag), u*y);
    if (across) a.x = y * (1 + bend);
    else a.y = y * (1 + bend);
    a.applyMatrix4(matrix);
    seat(a, g.aOrganSide!.array, k);
    seat(a, g.aOrganSeat!.array, k);
    a.x += m[12]; a.y += m[13]; a.z += m[14];
    a.toArray(posed, 3*i);
  }
}

export function intersectSection(mesh: InstancedMesh, s: OrganSection, from: Vector3, dir: Vector3,
    max: number, material?: Vector3): number {
  if (!mesh.visible) return -1;
  ray.set(from, dir);
  pose(mesh, s.lining.length);
  let triangle = -1;
  const f = s.faces;
  for (let i = 0; i < f.length; i += 3) {
    a.fromArray(posed, f[i]! * 3);
    b.fromArray(posed, f[i+1]! * 3);
    c.fromArray(posed, f[i+2]! * 3);
    if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
    const d = tmp.subVectors(hit, from).dot(dir);
    if (d < 0 || d >= max) continue;
    triangle = i;
    max = d;
    if (material) Triangle.getBarycoord(hit, a, b, c, bary);
  }
  if (triangle < 0) return -1;
  if (material && s.material) {
    materialPoint(s.material, f[triangle]!, material).multiplyScalar(bary.x);
    material.addScaledVector(materialPoint(s.material, f[triangle+1]!, b), bary.y);
    material.addScaledVector(materialPoint(s.material, f[triangle+2]!, c), bary.z);
  }
  return max;
}

/** Subtract from the existing signed distances. All cuts use the same
 * field, including previously exposed material on the far side. */
export function deepen(m: CutMaterial, p: Vector3, axis: Vector3, strength: number): OrganSection | undefined {
  const { points, grain, radius } = m.shape, field = m.field.slice();
  const width = radius * (0.14 + 0.115 * strength);
  const depth = radius * (0.24 + 0.58 * strength);
  let lost = false;
  for (let i = 0; i < field.length; ++i) {
    tmp.fromArray(points, i * 3).sub(p);
    const t = clamp(tmp.dot(axis), 0, depth);
    const d = tmp.addScaledVector(axis, -t).length() - width * grain[i] * (1 - 0.22*t/depth);
    if (d >= field[i]) continue;
    if (d < 0 && field[i] > 0) lost = true;
    field[i] = d < 0 ? Math.min(-1e-6,d) : Math.max(1e-6,d);
  }
  if (!lost) return;
  const cut = polygonizeOrgan(m.shape, field, true, m.cuts + 1);
  if (!cut || cut.loss <= m.loss + 0.0001 || cut.loss > 0.64) return;
  return sectionFromCut(cut);
}

export function reopenSection(mesh: InstancedMesh, s: OrganSection, scale: Vector3, point: Vector3,
    dir: Vector3, strength: number): OrganSection | undefined {
  if (!s.material || s.material.cuts >= 2 || dir.lengthSq() < 1e-6) return;
  start.copy(point).addScaledVector(dir, -0.006);
  if (intersectSection(mesh, s, start, dir, 0.038, original) < 0) return;
  matrix.fromArray(mesh.instanceMatrix.array).invert();
  direction.copy(dir).transformDirection(matrix).divide(scale).multiply(s.material.shape.bounds).normalize();
  return deepen(s.material, original, direction, strength);
}

/** Short-lived blood threads. Each end rides the same cut vertex, even through the rigid -> rag handoff. */
import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import type { CutPlane, Half } from './sliced';

const MAX = 128;
const PER_CUT = 32;
const PER_STACK_PLANE = 9;
const SIDES = 6;
const STEPS = 7;
const VERTS = (STEPS + 1) * SIDES;
const INDICES = STEPS * SIDES * 6;
const ATTRIBUTES = ['position', 'normal'];
const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

interface End {
  half: Half;
  vertex: number;
}

interface Thread {
  a: End;
  b: End;
  normal: THREE.Vector3;
  span: THREE.Vector3;
  limit: number;
  radius: number;
  split: number;
  slack: number;
  age: number;
  snapped: number;
  cleave: boolean;
}

function anchor({ half, vertex }: End, out: THREE.Vector3): void {
  const skin = half.skinMesh;
  if (skin) {
    skin.getVertexPosition(vertex, out).applyMatrix4(skin.matrixWorld);
  } else {
    out.fromBufferAttribute(half.side.geometry.getAttribute('position'), vertex)
      .applyQuaternion(half.mesh.quaternion).add(half.mesh.position);
  }
}

/** Match cut vertices in the original pose. Only group zero belongs to the outside of the body.
 * Matching both sides also keeps a cut through an arm in front of the chest from linking the two. */
function pairs(pieces: readonly Half[], { point, normal }: CutPlane) {
  const ends = new Map<number, End>();
  const matches: { a: End; b: End; position: THREE.Vector3 }[] = [];
  const p = new THREE.Vector3();
  for (const positive of [true, false]) {
    for (const half of pieces) {
      if (!half.cutFace || half.dry || half.sinking >= 0) continue;
      const { geometry, origin } = half.side;
      const offset = p.subVectors(origin, point).dot(normal);
      if ((offset >= 0) !== positive) continue;
      const index = geometry.index;
      const pos = geometry.getAttribute('position');
      const group = geometry.groups[0];
      if (!group || !index) continue;
      for (let i = group.start; i < group.start + group.count; i++) {
        const vertex = index.getX(i);
        p.fromBufferAttribute(pos, vertex);
        if (Math.abs(p.dot(normal) + offset) > 0.0002) continue;
        p.add(origin).sub(point);
        // Millimetre cells relative to the cut; enough slack for the float32 recentering of each piece.
        const key = (Math.round(p.x * 1000) * 65536 + Math.round(p.y * 1000)) * 65536 + Math.round(p.z * 1000);
        if (positive) {
          if (!ends.has(key)) ends.set(key, { half, vertex });
        } else {
          const a = ends.get(key);
          if (!a) continue;
          ends.delete(key);
          matches.push({ a, b: { half, vertex }, position: p.clone() });
        }
      }
    }
  }
  return matches;
}

const a = new THREE.Vector3(), b = new THREE.Vector3(), delta = new THREE.Vector3();
const axis = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
const centre = new THREE.Vector3(), radial = new THREE.Vector3();
const cos = Array.from({ length: SIDES }, (_, j) => Math.cos(j * 2 * Math.PI / SIDES));
const sin = Array.from({ length: SIDES }, (_, j) => Math.sin(j * 2 * Math.PI / SIDES));

/** All the threads share one draw. Two tapered tubes meet at the neck until it parts. */
export class SliceStrands {
  private readonly threads: Thread[] = [];
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  private tubes = 0;

  connect(pieces: readonly Half[], plane: CutPlane, motion: 'slice' | 'chop' | 'cleave' | 'stack' = 'slice'): void {
    if (pieces.length < 2 || this.threads.length >= MAX) return;
    const candidates = pairs(pieces, plane);
    const random = mulberry32(candidates.length * 7919 + pieces[0]!.sliceGroup);
    const normal = plane.normal.clone().normalize();
    const count = motion === 'stack' ? PER_STACK_PLANE : PER_CUT;
    const selected: THREE.Vector3[] = [];
    while (candidates.length && selected.length < count && this.threads.length < MAX) {
      const i = Math.floor(random() * candidates.length);
      const pair = candidates[i]!;
      candidates[i] = candidates[candidates.length - 1]!;
      candidates.pop();
      if (selected.some(p => p.distanceToSquared(pair.position) < 0.029 ** 2)) continue;
      selected.push(pair.position);
      // Thicker ropes usually outlast the fine threads between them.
      const weight = random();
      this.threads.push({
        a: pair.a, b: pair.b, normal, span: new THREE.Vector3(),
        // A chop starts with a 64 mm gap and pulls much faster than a held katana cut.
        limit: (0.12 + weight * 0.09 + random() * 0.23) * (motion === 'chop' ? 1.55 : 1),
        radius: 0.0055 + weight * 0.008, split: 0.24 + random() * 0.52, slack: 0.04 + random() * 0.34,
        age: 0, snapped: -1, cleave: motion === 'cleave',
      });
    }
  }

  private build(): NonNullable<SliceStrands['mesh']> {
    const geo = new THREE.BufferGeometry();
    for (const name of ATTRIBUTES) {
      geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(MAX * 2 * VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    }
    const indices = [];
    for (let t = 0; t < MAX * 2; t++) {
      for (let i = 0; i < STEPS; i++) {
        const start = t * VERTS + i * SIDES;
        for (let j = 0; j < SIDES; j++) {
          const x = start + j, y = start + (j + 1) % SIDES;
          indices.push(x, y, x + SIDES, y, y + SIDES, x + SIDES);
        }
      }
    }
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      color: 0xb70b10, emissive: 0x760609, roughness: 0.23,
    }));
    mesh.name = 'gore.sliceStrands';
    mesh.frustumCulled = false;
    return mesh;
  }

  private tube(s: Thread, root: THREE.Vector3, fraction: number, tension: number, pull: number): void {
    const g = this.mesh!.geometry;
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
    const start = this.tubes++ * VERTS;
    axis.copy(s.span).multiplyScalar(fraction);
    side.crossVectors(axis, Math.abs(axis.y) > 0.9 * axis.length() ? X : UP).normalize();
    up.crossVectors(axis, side).normalize();
    const sag = s.span.length() * s.slack * (1 - 0.76 * tension);
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      const u = Math.abs(fraction) * t;
      centre.copy(root).addScaledVector(axis, t * (1 - pull) ** 2);
      const along = fraction < 0 ? u : 1 - u;
      const droop = 4 * u * (1 - u) * (1 + (along - 0.5) * (s.split - 0.5) * 5);
      centre.y -= droop * sag + pull * t * t * 0.032;
      const taper = (1 - t) ** 3;
      // Wide foot, narrowing wet neck. Each loose end gathers into a bead as it springs back.
      const bead = Math.max(0, 1 - Math.abs(t - 0.72) * 7) * s.slack;
      let radius = s.radius * (0.86 - 0.59 * tension + 1.15 * taper + bead);
      if (s.snapped >= 0) {
        radius *= (1 - pull) * (i === STEPS ? 0 : i === STEPS - 1 ? 2.4 : 1);
      }
      for (let j = 0; j < SIDES; j++) {
        radial.copy(side).multiplyScalar(cos[j]!).addScaledVector(up, sin[j]!);
        const v = start + i * SIDES + j;
        pos.setXYZ(v, centre.x + radial.x * radius, centre.y + radial.y * radius, centre.z + radial.z * radius);
        nor.setXYZ(v, radial.x, radial.y, radial.z);
      }
    }
  }

  private step(s: Thread, dt: number): boolean {
    const x = s.a.half, y = s.b.half;
    if (x.sinking >= 0 || y.sinking >= 0 || x.dry || y.dry) return false;
    // The scripted bisection bends its halves apart while both bodies are still pinned.
    if (!s.cleave && x.releaseAt > 0 && y.releaseAt > 0) return true;
    s.age += dt;
    anchor(s.a, a);
    anchor(s.b, b);
    if (s.snapped < 0) {
      delta.subVectors(a, b);
      const gap = delta.dot(s.normal);
      const length = delta.length();
      const expired = s.age > (s.cleave ? 1.45 : 0.36);
      // Only bridge a widening gap. A standing bisection can slide down a little as the feet catch.
      const opening = gap > 0.006 && gap > length * (Math.abs(s.normal.y) < 0.35 ? 0.44 : 0.72);
      if (!opening || length >= s.limit || expired) {
        if (s.span.lengthSq() === 0) return length < 0.012 && !expired;
        s.snapped = 0;
      } else {
        s.span.copy(delta);
      }
    }
    if (s.snapped >= 0) s.snapped += dt;
    const pull = Math.max(0, s.snapped / 0.078);
    if (pull >= 1) return false;
    this.mesh ??= this.build();
    const tension = s.span.length() / s.limit;
    this.tube(s, a, -s.split, tension, pull);
    this.tube(s, b, 1 - s.split, tension, pull);
    return true;
  }

  update(scene: THREE.Scene, dt: number): void {
    if (!this.threads.length) return;
    this.tubes = 0;
    for (let i = this.threads.length - 1; i >= 0; i--) {
      if (!this.step(this.threads[i]!, dt)) this.threads.splice(i, 1);
    }
    if (!this.tubes) {
      this.mesh?.removeFromParent();
      return;
    }
    const mesh = this.mesh!;
    mesh.geometry.setDrawRange(0, this.tubes * INDICES);
    for (const name of ATTRIBUTES) {
      const attr = mesh.geometry.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.tubes * VERTS * 3);
      attr.needsUpdate = true;
    }
    if (!mesh.parent) scene.add(mesh);
  }

  remove(half: Half): void {
    for (let i = this.threads.length - 1; i >= 0; i--) {
      const s = this.threads[i]!;
      if (s.a.half === half || s.b.half === half) this.threads.splice(i, 1);
    }
    if (!this.threads.length) this.mesh?.removeFromParent();
  }

  clear(): void {
    this.threads.length = 0;
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.mesh?.material.dispose();
    this.mesh = null;
  }
}

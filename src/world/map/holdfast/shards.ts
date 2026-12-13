/** Loose secondary fragments. Their three axes follow length, width and thickness.
 * Profiles are built at load and shared by the whole destruction pool. */
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import type { DebrisMat, ShardProfile } from '../../debris';
import { Geo } from '../../kit/geo';

type V = [number, number, number];
type Face = (a: V, b: V, c: V, tint: number) => void;

/** Stone fractures to a rough belt between two unequal spalled faces. The two sides
 * reuse the belt vertices, so there are no holes as the piece turns in the light. */
function spall(face: Face, rng: () => number, variant: number): void {
  const n = 7 + variant, middle: V[] = [], front: V[] = [], back: V[] = [];
  const offset = variant * 1.8 + 0.33;
  for (let i = 0; i < n; ++i) {
    const a = offset + (i + rng() * 0.43) * 2 * Math.PI / n;
    const radius = 0.33 + rng() * 0.22, x = radius * Math.cos(a), y = radius * Math.sin(a);
    const cut = 0.43 + rng() * 0.45;
    middle.push([x, y, 0.36 * (rng() - 0.5)]);
    front.push([x * cut - 0.035, y * cut + 0.01, 0.27 - x * 0.37 + rng() * 0.16]);
    back.push([x * (1.27 - cut) + 0.04, y * (1.27 - cut), -0.32 + y * 0.25 - rng() * 0.1]);
  }
  const h: V = [-0.04, 0.03, 0.45], l: V = [0.03, 0, -0.48];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = middle[i]!, b = middle[j]!;
    const c = front[i]!, d = front[j]!, e = back[i]!, f = back[j]!;
    face(h, c, d, 0.98 + rng() * 0.12);
    face(a, b, c, 0.58 + rng() * 0.33);
    face(b, d, c, 0.65 + rng() * 0.32);
    face(a, e, f, 0.73 + rng() * 0.16);
    face(a, f, b, 0.55 + rng() * 0.34);
    face(l, f, e, 0.9 + rng() * 0.11);
  }
}

/** The actual outline of a rip, including the thin return face of the sheet.
 * Each rib runs lengthwise and terminates independently along the two tears. */
function strip(face: Face, rng: () => number, variant: number, wood: boolean): void {
  const n = wood ? 9 : 7, rows: V[][] = [];
  for (let i = 0; i <= n; ++i) {
    const y = i / n - 0.5, tooth = i % 2 === 0;
    const a = wood ? (tooth ? 0.48 : 0.22) : 0.44 - y * 0.24;
    const b = wood ? (tooth ? 0.29 : 0.5) : 0.38 + y * 0.21;
    const fold = variant === 0 ? Math.abs(y) * 1.43 - 0.31 : variant === 1
      ? Math.sin(y * 6.5) * 0.35 : Math.max(-0.21, (y - 0.18) * 1.76);
    const z = wood ? (rng() - 0.5) * 0.13 : fold + (tooth ? 0.045 : -0.045);
    const depth = wood ? 0.36 + rng() * 0.12 : 0.063;
    const left: V = [-a + rng() * 0.1, y, z + depth + y * 0.24];
    const right: V = [b - rng() * 0.11, y, z + depth - y * 0.12];
    const bottom = ([x, h, d]: V): V => [x, h, d - depth * 2];
    rows.push([left, right, bottom(right), bottom(left)]);
  }
  for (let i = 0; i < n; i++) {
    const a = rows[i]!, b = rows[i + 1]!;
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      const tint = j % 2 ? (wood ? 1.36 : 1.6) : 0.74 + rng() * 0.28;
      face(a[j]!, a[k]!, b[k]!, tint);
      face(a[j]!, b[k]!, b[j]!, tint * 0.96);
    }
  }
  const a = rows[0]!, b = rows[n]!;
  face(a[0]!, a[2]!, a[1]!, 0.68); face(a[0]!, a[3]!, a[2]!, 0.68);
  face(b[0]!, b[1]!, b[2]!, 0.75); face(b[0]!, b[2]!, b[3]!, 0.75);
}

function shard(mat: DebrisMat, variant: number): ShardProfile {
  const geo = new Geo(), points = new Set<V>();
  geo.setChunkBounds(-2, 20);
  geo.use(mat);
  const rng = mulberry32(0x0007c531 + 411 * variant + mat.charCodeAt(0));
  const face: Face = (a, b, c, tint) => {
    points.add(a); points.add(b); points.add(c);
    geo.tint(tint).tri(...a, ...b, ...c);
  };
  if (mat === 'rust' || mat === 'steelDark' || mat === 'plywood') strip(face, rng, variant, mat === 'plywood');
  else spall(face, rng, variant);
  const bucket = [...geo.buckets.values()][0]!;
  // Normalize after drawing so the vertex normals and contact hull share exactly one frame.
  const bounds = new THREE.Box3().setFromArray([...points].flat());
  const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(bucket.p.slice(0, 3 * bucket.nv), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(bucket.n.slice(0, 3 * bucket.nv), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(bucket.uv.slice(0, 2 * bucket.nv), 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(bucket.c.slice(0, 4 * bucket.nv), 4, true));
  geometry.translate(-center.x, -center.y, -center.z).scale(1 / size.x, 1 / size.y, 1 / size.z);
  const hull = new Float32Array([...points].flatMap(([x, y, z]) =>
    [(x - center.x) / size.x, (y - center.y) / size.y, (z - center.z) / size.z]));
  return { geometry, hull };
}

export function portShards(mat: DebrisMat): ShardProfile[] | undefined {
  if (mat === 'glass') return undefined;
  return [shard(mat, 0), shard(mat, 1), shard(mat, 2)];
}

import { sectionFromCut, solverCells } from './organMaterial';
import { Organ, SECTION_VERTICES, type CutMaterial, type OrganInjury } from './organId';
import type { DamageCell } from './damageMemory';
import { organVolumes, type OrganVolume } from './organVolume';
import { TRACK_STRIDE, type OrganTracks } from './organTracks';
import { HumanoidBone as B } from '../rig';
import type { BufferGeometry } from 'three';
import { Gore11 } from '../../core/gore11';
import { WOUND_TEXELS, WoundKind, WoundRegion } from './wounds';

export const LINED_ORGAN = 16;
export interface OrganCut {
  material?: CutMaterial;
  cells?: Uint16Array;
  /** Offsets relative to the original organ centre. */
  vertices: number[];
  triangles: number[];
  /** Zero on the intact membrane, one on the deepest exposed tissue. */
  lining: number[];
  /** Local coordinate of the largest loss, and the fraction removed. */
  x: number;
  y: number;
  z: number;
  loss: number;
}

export function reachesOrgans(c: DamageCell): boolean {
  if (c.ballistic || !(c.regions & WoundRegion.trunk) || c.regions & WoundRegion.cranial || c.bone < 0 || c.bone > 2) return false;
  return c.surface ? c.muscle < 0.9 && (c.hits > 1 || c.kind === WoundKind.crater)
    : c.visible && (c.kind === WoundKind.gash || c.kind === WoundKind.sear);
}

let distance = new Float32Array(0), remap = new Int32Array(0);
let touched = new Uint8Array(0);
const pos = new Uint16Array(4), neg = new Uint16Array(4);
const face = new Uint16Array(4);
const shared = new Map<number, number>();

/** Sample each finite cavity in the organ's fitted coordinates. A point
 * loses material once, even where several channels intersect. */
function carve(s: OrganVolume, c: DamageCell, data: Float32Array, first: number): boolean {
  const x = c.cx - s.centre.x, y = c.cy - s.centre.y, z = c.cz - s.centre.z;
  const n = 1 / (Math.sqrt(c.nx*c.nx + c.ny*c.ny + c.nz*c.nz) || 1);
  const nx = c.nx*n, ny = c.ny*n, nz = c.nz*n;
  const line = !c.surface, at = first + WOUND_TEXELS * 4 * c.slot;
  const dx = line ? data[at+4] : 0, dy = line ? data[at+5] : 0, dz = line ? data[at+6] : 0;
  const length2 = dx*dx + dy*dy + dz*dz;
  const inv = length2 > 1e-8 ? 1 / length2 : 0;
  const radius = Math.min(0.056, c.radius * (line ? 0.83 : 0.54 + 0.18 * (1-c.muscle)));
  const depth = c.depth + (line ? 0 : 0.53 * c.radius * (1-c.muscle));
  if (radius < 0.004 || depth < 0.028) return false;
  const reach = s.radius + radius * 1.23 + Math.sqrt(length2);
  const projection = Math.min(depth, Math.max(0, -nx*x - ny*y - nz*z));
  if ((x+nx*projection)**2 + (y+ny*projection)**2 + (z+nz*projection)**2 > reach*reach) return false;
  const p = s.points;
  let removed = false;
  for (let i = 0, j = 0; i < p.length; i += 3, j++) {
    const a = p[i]-x, b = p[i+1]-y, e = p[i+2]-z;
    const u = inv ? Math.min(1, Math.max(-1, (dx*a + dy*b + dz*e)*inv)) : 0;
    const q = a-dx*u, r = b-dy*u, t = e-dz*u;
    const v = Math.min(depth, Math.max(0, nx*q + ny*r + nz*t));
    const d2 = (q-nx*v)**2 + (r-ny*v)**2 + (t-nz*v)**2;
    const width = radius * (1 - 0.19 * v / depth) * s.grain[j];
    if (d2 >= (width + distance[j]) ** 2 && distance[j] > 0) continue;
    const d = Math.sqrt(d2) - width;
    if (d >= distance[j]) continue;
    distance[j] = d < 0 ? Math.min(-1e-6,d) : Math.max(1e-6,d);
    if (d < 0) removed = true;
  }
  return removed;
}

function determinant(p: number[] | Float32Array, a: number, b: number, c: number): number {
  a *= 3; b *= 3; c *= 3;
  return p[a]*(p[b+1]*p[c+2] - p[b+2]*p[c+1]) +
    p[a+1]*(p[b+2]*p[c] - p[b]*p[c+2]) + p[a+2]*(p[b]*p[c+1] - p[b+1]*p[c]);
}

/** A finite, flat-ended channel. Distance outside either end stays
 * positive even when the projectile stopped a millimetre short. */
function bore(shape: OrganVolume, tracks: OrganTracks, hidden?: Uint8Array): boolean {
  const { points, centre, grain } = shape;
  const lower = shape.id === Organ.liver || shape.id === Organ.stomach;
  if (hidden?.[lower ? B.spine : B.chest]) return false;
  const d = tracks.data;
  let removed = false;
  for (let i = 0; i < tracks.used; i += TRACK_STRIDE) {
    const a = lower ? i + 6 : i;
    const x = d[a] - centre.x, y = d[a+1] - centre.y, z = d[a+2] - centre.z;
    const u = d[a+3] - d[a], v = d[a+4] - d[a+1], w = d[a+5] - d[a+2];
    const length = Math.sqrt(u*u + v*v + w*w);
    if (!(length > 0.0001)) continue;
    const nx = u/length, ny = v/length, nz = w/length;
    const at = Math.max(0, Math.min(length, -(nx*x + ny*y + nz*z)));
    const radius = d[i+12];
    if ((x + at*nx)**2 + (y + at*ny)**2 + (z + at*nz)**2 > (shape.radius + radius * 1.4)**2) continue;
    for (let j = 0, k = 0; j < points.length; j += 3, k++) {
      const px = points[j]-x, py = points[j+1]-y, pz = points[j+2]-z;
      const t = px*nx + py*ny + pz*nz;
      const cap = Math.max(-t, t-length);
      if (cap >= distance[k]) continue;
      const r = radius * (0.92 + 0.08 * grain[k] + 0.21 * Math.min(1, Math.max(0, t/length)));
      const radial = Math.sqrt((px-nx*t)**2 + (py-ny*t)**2 + (pz-nz*t)**2) - r;
      const value = Math.max(cap, radial);
      if (value >= distance[k]) continue;
      distance[k] = value < 0 ? Math.min(-1e-6, value) : Math.max(1e-6, value);
      if (value < 0) removed = true;
    }
  }
  return removed;
}

/** A closed torso can be split or eject a piece before the near mesh
 * ever draws. Resolve the same field on demand without a temporary mesh. */
export function internalInjuries(g: BufferGeometry, tracks: OrganTracks, cells: readonly DamageCell[],
    data: Float32Array, first: number, hidden: Uint8Array): OrganInjury[] | undefined {
  const wounds: OrganInjury[] = [];
  for (const shape of organVolumes(g)) {
    const cut = cutOrgan(shape, cells, data, first, hidden, Gore11.shape, tracks);
    if (!cut) continue;
    const { x, y, z, loss } = cut;
    wounds.push({ id: shape.id, x, y, z, loss, surface: sectionFromCut(cut) });
  }
  return wounds.length ? wounds : undefined;
}

/** Clip the original membrane and polygonize the interior at the same
 * zero crossings. Every crossing has one shared vertex, including where
 * the exposed lining meets the existing skin. */
export function cutOrgan(shape: OrganVolume, cells: readonly DamageCell[], data: Float32Array, first: number,
    hidden?: Uint8Array, retain = false, tracks?: OrganTracks): OrganCut | undefined {
  const count = shape.points.length / 3;
  if (distance.length < count) {
    distance = new Float32Array(count);
    remap = new Int32Array(count);
  }
  distance.fill(Infinity, 0, count);
  let removed = tracks ? bore(shape, tracks, hidden) : false;
  for (const c of cells) if (reachesOrgans(c) && !hidden?.[c.bone] && carve(shape,c,data,first)) removed = true;
  if (!removed) return;
  return polygonizeOrgan(shape, distance.subarray(0, count), retain);
}

/** Reuse exactly the same membrane intersections on both sides of
 * separation. The supplied field can only lose more material. */
export function polygonizeOrgan(shape: OrganVolume, distance: Float32Array, retain: boolean, cuts = 0,
    solve = false): OrganCut | undefined {
  const { points, faces, tets, width } = shape;
  const count = points.length / 3;
  if (remap.length < count) remap = new Int32Array(count);
  // Every radial column shares the centre. If it survives, only
  // columns with a removed sample can have an exposed interior face.
  const core = distance[count-1] < 0;
  if (touched.length < width) touched = new Uint8Array(width);
  else touched.fill(0, 0, width);
  let x = 0, y = 0, z = 0, total = 0;
  for (let i = 0; i < count; i++) if (distance[i] < 0) {
    touched[i % width] = 1;
    const m = -distance[i];
    x += points[i*3]*m; y += points[i*3+1]*m; z += points[i*3+2]*m;
    total += m;
  }
  remap.fill(-1, 0, width);
  shared.clear();
  const vertices: number[] = [], triangles: number[] = [], lining: number[] = [];
  const shell = (i: number) => {
    let id = remap[i];
    if (id >= 0) return id;
    remap[i] = id = vertices.length/3;
    vertices.push(points[i*3], points[i*3+1], points[i*3+2]);
    lining.push(0);
    return id;
  };
  const crossing = (a: number, b: number) => {
    const key = Math.min(a,b) * count + Math.max(a,b);
    const saved = shared.get(key);
    if (saved !== undefined) return saved;
    const id = vertices.length/3;
    shared.set(key,id);
    const u = distance[a] / (distance[a] - distance[b]);
    for (let k = 0; k < 3; k++) vertices.push(points[a*3+k]*(1-u) + points[b*3+k]*u);
    const layer = Math.floor(a/width)*(1-u) + Math.floor(b/width)*u;
    lining.push(0.24 + Math.min(0.76, layer * 0.32));
    return id;
  };
  let full = 0;
  for (let i = 0; i < faces.length; i += 3) {
    full += determinant(points, faces[i], faces[i+1], faces[i+2]);
    let n = 0;
    for (let j = 0; j < 3; j++) {
      const a = faces[i+j], b = faces[i+(j+1)%3];
      if (distance[a] > 0) face[n++] = shell(a);
      if ((distance[a] < 0) !== (distance[b] < 0)) face[n++] = crossing(a,b);
    }
    if (n >= 3) triangles.push(face[0],face[1],face[2]);
    if (n === 4) triangles.push(face[0],face[2],face[3]);
  }
  // Loose pieces need the surviving volume on this frame. Reuse the
  // crossing indices below while they are live instead of building a
  // second edge map. Do no extra clipping for still-mounted surfaces.
  const cells: number[] | undefined = solve ? [] : undefined;
  const anchor = (k: number) => k < width ? remap[k]! : ~k;
  for (let i = 0, j = 0; i < tets.length; j += 3) {
    const end = i + shape.stride;
    if (!core && !(touched[faces[j]] | touched[faces[j+1]] | touched[faces[j+2]])) {
      i = end;
      continue;
    }
    for (; i < end; i += 4) {
      let inn = 0, out = 0;
      for (let k = i; k < i+4; k++) {
        const index = tets[k];
        if (distance[index] < 0) neg[inn++] = index;
        else pos[out++] = index;
      }
      if (!inn || !out) continue;
      if (inn === 2) {
        face[0] = crossing(pos[0], neg[0]); face[1] = crossing(pos[1], neg[0]);
        face[2] = crossing(pos[1], neg[1]); face[3] = crossing(pos[0], neg[1]);
      } else {
        const solo = inn === 1 ? neg : pos, other = inn === 1 ? pos : neg;
        for (let k = 0; k < 3; k++) face[k] = crossing(solo[0], other[k]);
      }
      if (cells) {
        // One inside vertex leaves a tetrahedron. Two or three leave
        // a prism. Use the diagonal of the rendered quad (face 0 to 2).
        const a = anchor(pos[0]), u = face[0], v = face[1], w = face[2];
        if (out === 1) cells.push(a,u,v,w);
        else {
          const b = anchor(pos[1]);
          if (out === 2) cells.push(a,u,face[3],w, a,u,v,w, a,b,v,w);
          else {
            const c = anchor(pos[2]);
            cells.push(a,b,c,w, a,b,v,w, a,u,v,w);
          }
        }
      }
      // The exposed surface must face the missing half-space, including
      // on a back wall. The prism subdivision can have either orientation.
      const a = face[0]*3, b = face[1]*3, c = face[2]*3, d = neg[0]*3;
      const bx = vertices[b]-vertices[a], by = vertices[b+1]-vertices[a+1], bz = vertices[b+2]-vertices[a+2];
      const cx = vertices[c]-vertices[a], cy = vertices[c+1]-vertices[a+1], cz = vertices[c+2]-vertices[a+2];
      const dot = (by*cz-bz*cy)*(points[d]-vertices[a]) + (bz*cx-bx*cz)*(points[d+1]-vertices[a+1]) +
        (bx*cy-by*cx)*(points[d+2]-vertices[a+2]);
      if (dot > 0) {
        triangles.push(face[0],face[1],face[2]);
        if (inn === 2) triangles.push(face[0],face[2],face[3]);
      } else {
        triangles.push(face[0],face[2],face[1]);
        if (inn === 2) triangles.push(face[0],face[3],face[2]);
      }
    }
  }
  let kept = 0;
  for (let i = 0; i < triangles.length; i += 3) kept += determinant(vertices, triangles[i], triangles[i+1], triangles[i+2]);
  const loss = Math.max(0, Math.min(1, 1 - kept / full));
  if (!(loss > 0.0001)) return;
  x /= total * shape.bounds.x;
  y /= total * shape.bounds.y;
  z /= total * shape.bounds.z;
  let material: CutMaterial | undefined;
  if (retain && lining.length && lining.length <= SECTION_VERTICES) {
    const keys = new Uint32Array(lining.length);
    for (let i = 0; i < width; i++) if (remap[i] >= 0) keys[remap[i]] = i * count + i;
    for (const [k, index] of shared) keys[index] = k;
    material = { shape, field: distance.slice(), keys, cuts, loss, x, y, z };
  }
  return { vertices, triangles, lining, loss, material, x, y, z,
    cells: cells && material ? solverCells(cells, lining.length) : undefined };
}

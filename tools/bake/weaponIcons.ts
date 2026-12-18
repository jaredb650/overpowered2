/** Bake the shop's unmodified, loaded models into single-path SVG icons. Run with npx tsx tools/bake/weaponIcons.ts. */
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import type { WeaponId } from '../../src/core/gameplay';
import { WEAPON_ORDER } from '../../src/weapons/data';
import type { ViewDef } from '../../src/weapons/viewmodels/def';
import { Kit } from '../../src/weapons/viewmodels/kit/kit';
import { VmMaterials } from '../../src/weapons/viewmodels/kit/materials';
import { buildDef } from '../../src/weapons/viewmodels/models';
import { buzzsawDef } from '../../src/weapons/viewmodels/models/buzzsaw';
import { dressModel, restingModel } from '../../src/weapons/viewmodels/rest';

// Only geometry matters. Provide blank canvases for the models with screens and optics.
const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
const hard = new THREE.MeshStandardMaterial();
const kit = new Kit({
  hard, glass: hard, decal: hard, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
  glow: VmMaterials.prototype.glow,
} as VmMaterials);

const SCALE = 10;
const W = 96 * SCALE, H = 32 * SCALE;
type Point = THREE.Vector2;

// Fill each triangle at pixel centres. The union of all depths gives the profile, including through holes.
function triangle(mask: Uint8Array, a: Point, b: Point, c: Point): void {
  if (a.y > b.y) [a, b] = [b, a];
  if (b.y > c.y) [b, c] = [c, b];
  if (a.y > b.y) [a, b] = [b, a];
  const edge = (p: Point, q: Point, y: number) => Math.round(p.x + (q.x - p.x) * (y - p.y) / (q.y - p.y));
  for (let row = Math.round(a.y); row < Math.round(c.y); row++) {
    const y = row + 0.5;
    const x1 = edge(a, c, y);
    const x2 = y < b.y ? edge(a, b, y) : edge(b, c, y);
    mask.fill(1, row * W + Math.min(x1, x2), row * W + Math.max(x1, x2));
  }
}

function project(id: WeaponId, def: ViewDef) {
  const { root } = restingModel(id, def);
  dressModel(root, def, new Set());
  // Show the broad face of the spade, and lay the two handheld items side by side.
  if (id === 'shovel') root.rotation.z = Math.PI / 2;
  if (id === 'satchel') root.getObjectByName('clacker')!.position.z = -0.18;
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box2();
  const meshes: { points: Point[]; index: THREE.BufferAttribute | null }[] = [];
  const v = new THREE.Vector3();
  root.traverseVisible(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geometry: THREE.BufferGeometry = obj.geometry;
    const pos = geometry.getAttribute('position');
    const points = Array.from({ length: pos.count }, (_, i) => {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      const p = new THREE.Vector2(-v.z, -v.y);
      bounds.expandByPoint(p);
      return p;
    });
    meshes.push({ points, index: geometry.index });
  });
  const size = bounds.getSize(new THREE.Vector2());
  const center = bounds.getCenter(new THREE.Vector2());
  // Reserve one unit all around for the HUD stroke and the edge walk below.
  const scale = SCALE * Math.min(94 / size.x, 30 / size.y);
  const mask = new Uint8Array(W * H);
  const offset = new THREE.Vector2(W / 2, H / 2);
  for (const { points, index } of meshes) {
    for (const p of points) p.sub(center).multiplyScalar(scale).add(offset);
    const at = (i: number) => points[index ? index.getX(i) : i];
    for (let i = 0; i < (index?.count ?? points.length); i += 3) triangle(mask, at(i), at(i + 1), at(i + 2));
  }
  // Close hairline seams between meshes. The two long tools also have gaps between separate sections.
  const across = id === 'baton' || id === 'crowbar' ? 3 : 0.2;
  closeGaps(mask, 1, across);
  closeGaps(mask, W, 0.2);
  return { mask, width: Math.round(size.x * scale) / SCALE, height: Math.round(size.y * scale) / SCALE };
}

function closeGaps(mask: Uint8Array, stride: number, limit: number): void {
  for (let i = stride; i < mask.length; i++) {
    if (mask[i] || !mask[i - stride]) continue;
    let j = i;
    while (!mask[j] && j - i < limit * SCALE * stride) j += stride;
    if (stride === 1 && Math.floor(j / W) !== Math.floor((i - 1) / W)) continue;
    if (mask[j]) for (let k = i; k < j; k += stride) mask[k] = 1;
  }
}

// Douglas-Peucker: keep corners within a fraction of a HUD pixel, dropping the raster stair steps.
function simplify(loop: Point[]): Point[] {
  // Thin profiles (blades, handles) and small cutouts need finer corners.
  const area = Math.abs(THREE.ShapeUtils.area(loop));
  const tolerance = (area < 400 * SCALE * SCALE ? 0.15 : 0.3) * SCALE;
  const out: Point[] = [];
  const v = new THREE.Vector2();
  function visit(start: number, end: number): void {
    const a = loop[start], b = loop[end], ab = b.clone().sub(a);
    let max = tolerance ** 2, split = -1;
    const lengthSq = ab.lengthSq();
    for (let i = start + 1; i < end; i++) {
      const t = lengthSq ? THREE.MathUtils.clamp(v.subVectors(loop[i], a).dot(ab) / lengthSq, 0, 1) : 0;
      const d = v.lerpVectors(a, b, t).distanceToSquared(loop[i]);
      if (d > max) { max = d; split = i; }
    }
    if (split < 0) out.push(a);
    else { visit(start, split); visit(split, end); }
  }
  visit(0, loop.length - 1);
  return out;
}

function trace(mask: Uint8Array): string {
  // Walk exposed pixel edges with solid always on the right. Holes then wind opposite the outer path.
  const edges = new Map<number, number[]>();
  function edge(from: number, to: number) {
    const next = edges.get(from);
    if (next) next.push(to);
    else edges.set(from, [to]);
  }
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    if (!mask[i - W]) edge(i, i + 1);
    if (!mask[i + 1]) edge(i + 1, i + 1 + W);
    if (!mask[i + W]) edge(i + 1 + W, i + W);
    if (!mask[i - 1]) edge(i + W, i);
  }
  let path = '';
  for (const start of edges.keys()) {
    const loop: Point[] = [];
    let i = start;
    do {
      loop.push(new THREE.Vector2(i % W, Math.floor(i / W)));
      const next = edges.get(i)!;
      if (next.length === 1) edges.delete(i);
      i = next.pop()!;
    } while (i !== start);
    loop.push(loop[0]);
    const points = simplify(loop);
    if (Math.abs(THREE.ShapeUtils.area(points)) < SCALE * SCALE * 0.5) continue;
    path += 'M' + points.map(p => `${p.x / SCALE} ${p.y / SCALE}`).join(' ') + 'Z';
  }
  return path;
}

function bake(id: WeaponId, def = buildDef(kit, id)): string {
  // Bare hands have no weapon mesh to project.
  if (id === 'fists') return "{ width: 32, height: 30, d: 'M32 15 34 12 38 12 38 6 40 4 44 4 44 12 45 12 45 3 47 1 51 1 51 12 52 12 52 4 56 4 58 6 58 13 59 13 59 7 62 7 64 9 64 19 60 25 60 31 39 31 39 26 32 20ZM35 14 35 18 42 18 46 22 46 16 44 14Z' }";
  if (!def) throw new Error(`No model for ${id}`);
  const { mask, width, height } = project(id, def);
  const path = trace(mask);
  if (!path) throw new Error(`Empty icon for ${id}`);
  return `{ width: ${width}, height: ${height}, d: '${path}' }`;
}

const file = new URL('../../src/ui/weaponProfiles.ts', import.meta.url);
const rows = WEAPON_ORDER.map(id => `  ${id}: ${bake(id)},`);
const source = `// Generated by npx tsx tools/bake/weaponIcons.ts. Side profiles on the UI's 96 × 32 grid.
import type { WeaponId } from '../core/gameplay';

interface Profile { width: number; height: number; d: string }

export const WEAPON_PROFILES: Record<WeaponId, Profile> = {
${rows.join('\n')}
};

export const LEGACY_BUZZSAW: Profile = ${bake('buzzsaw', buzzsawDef(kit))};
`;
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== source) throw new Error('Stale weapon icons. Run npx tsx tools/bake/weaponIcons.ts');
} else writeFileSync(file, source);

/**
 * A round sweeps a polygonal punch along its whole line. Clip the actual kit triangles,
 * including the liner, ribs, optics and any illuminated overlays. Neither the point the
 * body reported nor the plate's nominal box is necessarily on the metal.
 */
import * as THREE from 'three';
import { mulberry32, TAU } from '../core/math';
import type { DamageInfo } from '../core/contracts';
import { finishPieces } from '../characters/plateStress';

type V = THREE.Vector3;
interface Punch {
  center: V;
  // Dual basis in mesh space. Dotting with u/v gives metres across the shot even under nonuniform scale.
  u: V; v: V;
  x: V; y: V; axis: V;
  radius: number;
  phase: number;
}
interface Cut {
  source: THREE.BufferGeometry;
  display: THREE.BufferGeometry;
  punches: Punch[];
}
const cuts = new WeakMap<THREE.Mesh, Cut>();
const MAX_PUNCHES = 6;

export function metalSource(mesh: THREE.Mesh): THREE.BufferGeometry | undefined {
  const cut = cuts.get(mesh);
  return cut && cut.display === mesh.geometry ? cut.source : undefined;
}

/** Later stopped rounds may dent the same place. Keep their opaque decal out of the opening. */
export function overMetalOpening(mesh: THREE.Mesh, local: V): boolean {
  const cut = cuts.get(mesh);
  if (!cut || mesh.geometry !== cut.display) return false;
  const delta = new THREE.Vector3();
  for (const p of cut.punches) {
    delta.subVectors(local, p.center);
    if (Math.hypot(delta.dot(p.u), delta.dot(p.v)) < p.radius + 0.009) return true;
  }
  return false;
}

function punchFor(mesh: THREE.Mesh, point: V, travel: V, damage: DamageInfo): Punch {
  const toWorld = new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld);
  const inverse = toWorld.clone().invert();
  const axis = travel.clone().normalize();
  const u = new THREE.Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0).cross(axis).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u);
  const x = u.clone().applyMatrix3(inverse), y = v.clone().applyMatrix3(inverse);
  const center = point.clone().applyMatrix4(mesh.matrixWorld.clone().invert());
  const radius = damage.type === 'pellet' || damage.load === 'flechette' ? 0.012 :
    damage.force >= 300 || damage.source === 'sabot' || damage.source === 'lance' ? 0.043 :
    0.018 + Math.min(0.019, Math.max(0, damage.amount) * 0.00013);
  const phase = (center.x * 43 + center.y * 29 + center.z * 17) % TAU;
  toWorld.transpose();
  return { center, u: u.applyMatrix3(toWorld), v: v.applyMatrix3(toWorld), x, y, axis: axis.applyMatrix3(inverse), radius, phase };
}

// Concentric shots stretch the existing tear. Nearby off-axis hits are subtracted as
// a union, so overlapping mouths keep their individual shapes without a web across them.
function combined(punches: Punch[], p: Punch): Punch[] | undefined {
  const delta = new THREE.Vector3();
  for (const old of punches) {
    delta.subVectors(p.center, old.center);
    if (Math.hypot(old.axis.dot(p.u), old.axis.dot(p.v)) > 0.025 ||
        Math.hypot(delta.dot(p.u), delta.dot(p.v)) > old.radius * 0.38) continue;
    const radius = Math.min(0.065, Math.max(old.radius, p.radius) + p.radius * 0.25);
    if (radius === old.radius) return;
    return punches.map(q => q === old ? { ...old, radius } : q);
  }
  if (punches.length < MAX_PUNCHES) return [...punches, p];
}

/** A clipped vertex still knows its barycentrics on the original triangle. */
interface Corner {
  pos: V;
  w: V;
  index: number;
}
type Polygon = Corner[];
interface Tool {
  punch: Punch;
  planes: THREE.Plane[];
  outside: Uint16Array;
}

function toolFor(p: Punch, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Tool {
  const planes: THREE.Plane[] = [];
  const outside = new Uint16Array(pos.count);
  for (let j = 0; j < 10; j++) {
    const angle = p.phase + TAU * j / 10;
    const n = p.u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(p.v, Math.sin(angle));
    const reach = p.radius * (0.955 + 0.049 * Math.sin(j * 13.7 + p.phase));
    planes.push(new THREE.Plane(n, -n.dot(p.center) - reach));
  }
  // Cohen-Sutherland outcodes. Most triangles are entirely beyond a single plane.
  const q = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    q.fromBufferAttribute(pos, i);
    let mask = 0;
    for (let j = 0; j < planes.length; j++) if (planes[j].distanceToPoint(q) > 0) mask |= 1 << j;
    outside[i] = mask;
  }
  return { punch: p, planes, outside };
}

/** Emit only the portions outside the cutter. The discarded polygon supplies
 * the exact edges of the hole on this face, even if no old vertex lay inside it. */
function subtract(face: Polygon, tool: Tool, kept: Polygon[]): Polygon | undefined {
  let core = face;
  const start = kept.length;
  for (const plane of tool.planes) {
    const inside: Polygon = [], outside: Polygon = [];
    let a = core[core.length - 1], da = plane.distanceToPoint(a.pos);
    for (const b of core) {
      const db = plane.distanceToPoint(b.pos);
      if (da * db < 0) {
        const t = da / (da - db);
        const cut = { pos: a.pos.clone().lerp(b.pos, t), w: a.w.clone().lerp(b.w, t), index: -1 };
        inside.push(cut);
        outside.push(cut);
      }
      if (db <= 0) inside.push(b);
      if (db >= 0) outside.push(b);
      a = b;
      da = db;
    }
    if (inside.length < 3) {
      kept.length = start;
      kept.push(face);
      return;
    }
    if (outside.length >= 3) kept.push(outside);
    core = inside;
  }
  return core;
}

interface Added {
  vertex: Corner;
  tri: number[];
  normal?: V;
  steel: number;
}

/** One pressed fold and its dark sheared return along a cut segment. Vary tip
 * height and reach around the circumference, continuously across triangle seams. */
function folded(c: Corner, p: Punch, sign: number, inner: boolean): Corner {
  const q = c.pos.clone().sub(p.center);
  const u = q.dot(p.u), v = q.dot(p.v);
  const angle = Math.atan2(v, u) - p.phase;
  const tear = 0.5 + 0.20 * Math.sin(5 * angle) + 0.21 * Math.cos(3 * angle + p.phase) + 0.09 * Math.sin(7 * angle);
  const inset = 0.1 + 0.32 * tear + (inner ? 0.025 : 0);
  // The entry rolls into the plate. The far face petals out in the direction of travel.
  const height = sign < 0 ? (inner ? -0.59 : -0.06 - 0.31 * tear) : (inner ? -0.48 : 0.035 + 0.42 * tear);
  const pos = c.pos.clone().addScaledVector(p.x, -inset * u).addScaledVector(p.y, -inset * v)
    .addScaledVector(p.axis, sign * p.radius * height);
  return { pos, w: c.w, index: -1 };
}

// Three allocates UUIDs via Math.random. A cosmetic cut must not change the
// following shatter roll or any other random draws in the simulation.
const ids = mulberry32(0x21b011);
function geometry(): THREE.BufferGeometry {
  const saved = Math.random;
  try {
    Math.random = ids;
    return new THREE.BufferGeometry();
  } finally { Math.random = saved; }
}

function build(source: THREE.BufferGeometry, punches: Punch[], lips: boolean, fresh?: Punch): THREE.BufferGeometry | undefined {
  const pos = source.attributes.position;
  const tools = punches.map(p => toolFor(p, pos));
  const indices: number[] = [], added: Added[] = [];
  const index = source.index?.array;
  const { start, count } = source.drawRange;
  const end = Math.min(index?.length ?? pos.count, start + count);
  let changed = false;
  const corner = (i: number, w: V): Corner => ({ pos: new THREE.Vector3().fromBufferAttribute(pos, i), w, index: i });
  const areas = new THREE.Vector3(), edge = new THREE.Vector3();
  function emit(face: Polygon, tri: number[], steel = 0) {
    const a = face[0];
    for (let j = 2; j < face.length; j++) {
      const b = face[j - 1], c = face[j];
      areas.subVectors(b.pos, a.pos).cross(edge.subVectors(c.pos, a.pos));
      if (areas.lengthSq() < 1e-22) continue;
      const normal = steel ? areas.clone().normalize() : undefined;
      for (const vertex of [a, b, c]) {
        if (!steel && vertex.index >= 0) indices.push(vertex.index);
        else {
          const i = pos.count + added.length;
          added.push({ vertex, tri, normal, steel });
          if (!steel) vertex.index = i;
          indices.push(i);
        }
      }
    }
  }
  function lip(face: Polygon, tri: number[], tool: Tool, steel: number) {
    let pieces = [face];
    for (const other of tools) {
      if (other === tool) continue;
      const next: Polygon[] = [];
      for (const part of pieces) subtract(part, other, next);
      pieces = next;
    }
    for (const piece of pieces) emit(piece, tri, steel);
  }
  for (let i = start; i + 2 < end; i += 3) {
    const a = index ? index[i] : i, b = index ? index[i + 1] : i + 1, c = index ? index[i + 2] : i + 2;
    let parts: Polygon[] | undefined;
    let tri: number[] | undefined;
    for (const tool of tools) {
      const m = tool.outside;
      if (m[a] & m[b] & m[c]) continue;
      tri ??= [a, b, c];
      parts ??= [[corner(a, new THREE.Vector3(1, 0, 0)), corner(b, new THREE.Vector3(0, 1, 0)), corner(c, new THREE.Vector3(0, 0, 1))]];
      const next: Polygon[] = [];
      for (const part of parts) {
        const core = subtract(part, tool, next);
        if (!core) continue;
        if (!fresh || tool.punch === fresh) changed = true;
        if (!lips) continue;
        const p = tool.punch;
        const n = THREE.Triangle.getNormal(part[0].pos, part[1].pos, part[2].pos, areas);
        const sign = n.dot(p.axis) < 0 ? -1 : 1;
        for (let j = 0; j < core.length; j++) {
          const from = core[j], to = core[(j + 1) % core.length];
          if (!tool.planes.some(plane => Math.abs(plane.distanceToPoint(from.pos)) < 1e-8 &&
              Math.abs(plane.distanceToPoint(to.pos)) < 1e-8)) continue;
          const s = folded(from, p, sign, false), t = folded(to, p, sign, false);
          lip([from, to, t, s], tri, tool, 0.55 + 0.2 * Math.sin(j + i));
          lip([s, t, folded(to, p, sign, true), folded(from, p, sign, true)], tri, tool, 0.046);
        }
      }
      parts = next;
    }
    if (parts) for (const part of parts) emit(part, tri!);
    else indices.push(a, b, c);
  }
  if (!changed) return;

  // Keep old vertices packed as-is. Only new corners need attribute interpolation.
  const g = geometry();
  for (const [name, attr] of Object.entries(source.attributes)) {
    const size = attr.itemSize;
    const array = new (attr.array.constructor as THREE.TypedArrayConstructor)((pos.count + added.length) * size);
    array.set(attr.array);
    const out = new THREE.BufferAttribute(array, size, attr.normalized);
    for (let j = 0; j < added.length; j++) {
      const { vertex, tri, normal, steel } = added[j];
      const i = pos.count + j;
      const { pos: v, w } = vertex;
      if (name === 'position') out.setXYZ(i, v.x, v.y, v.z);
      else if (normal && name === 'normal') out.setXYZ(i, normal.x, normal.y, normal.z);
      else if (steel && name === 'color') out.setXYZ(i, steel * 0.88, steel * 0.94, steel);
      else if (steel && name === 'aColor') {
        const tint = steel ** (1 / 2.2);
        out.setXYZW(i, tint * 0.94, tint * 0.97, tint, 1);
      } else if (steel && name === 'aMat') out.setXYZW(i, 0.41, 0.66, 0, 0);
      else if (steel && name === 'uv') out.setXY(i, 0.45, 0);
      else for (let k = 0; k < size; k++) {
        out.setComponent(i, k, attr.getComponent(tri[0], k) * w.x + attr.getComponent(tri[1], k) * w.y + attr.getComponent(tri[2], k) * w.z);
      }
    }
    g.setAttribute(name, out);
  }
  g.setIndex(indices);
  g.userData = { ...source.userData };
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function install(mesh: THREE.Mesh, source: THREE.BufferGeometry, punches: Punch[], fresh?: Punch): boolean {
  // A painted shell folds. An unlit stripe on top of it only loses material.
  const lips = !!(source.attributes.color || source.attributes.aColor) || mesh.material instanceof THREE.MeshStandardMaterial;
  const display = build(source, punches, lips, fresh);
  if (!display) return false;
  cuts.get(mesh)?.display.dispose();
  cuts.set(mesh, { source, display, punches });
  mesh.geometry = display;
  mesh.userData.deformed = true;
  return true;
}

/** Reclip a freshly dented source. The dent code retains its original vertex and quad numbering. */
export function refitMetal(mesh: THREE.Mesh): void {
  const cut = cuts.get(mesh);
  if (cut && !install(mesh, mesh.geometry, cut.punches)) {
    cut.display.dispose();
    cuts.delete(mesh);
  }
}

export function pierceMetal(root: THREE.Mesh, point: V, dir: V, damage: DamageInfo): boolean {
  if (!(dir.lengthSq() > 1e-12) || !Number.isFinite(dir.lengthSq() + point.lengthSq())) return false;
  root.updateWorldMatrix(true, true);
  let changed = false;
  root.traverseVisible(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || finishPieces.has(mesh) || !mesh.geometry.attributes.position || mesh.geometry.userData.meltPiece ||
        Math.abs(mesh.matrixWorld.determinant()) < 1e-10) return;
    const p = punchFor(mesh, point, dir, damage);
    const punches = combined(cuts.get(mesh)?.punches ?? [], p);
    if (punches && install(mesh, metalSource(mesh) ?? mesh.geometry, punches, punches.includes(p) ? p : undefined)) changed = true;
  });
  return changed;
}

/** The prefab pieces share the plate's axes but have their own origins. Transfer
 * each cutter into piece space before the plate and its private geometry retire. */
export function carryMetalCuts(plate: THREE.Mesh, plateScale: V, shard: THREE.Mesh, offset: V): void {
  const cut = cuts.get(plate);
  if (!cut || Math.abs(plateScale.x * plateScale.y * plateScale.z) < 1e-10) return;
  const ratio = shard.scale.clone().divide(plateScale);
  const punches = cut.punches.map(p => ({
    ...p, center: p.center.clone().divide(ratio).sub(offset),
    u: p.u.clone().multiply(ratio), v: p.v.clone().multiply(ratio),
    x: p.x.clone().divide(ratio), y: p.y.clone().divide(ratio), axis: p.axis.clone().divide(ratio),
  }));
  install(shard, shard.geometry, punches);
}

export function resetMetal(root: THREE.Mesh): void {
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    const cut = cuts.get(mesh);
    if (!cut) return;
    if (mesh.geometry === cut.display) mesh.geometry = cut.source;
    cut.display.dispose();
    cuts.delete(mesh);
    mesh.userData.deformed = false;
  });
}

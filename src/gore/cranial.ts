/** Fractures on the fitted head. All descriptors stay in head space so the
 * openings, their cut faces and the pose can survive a corpse LOD change. */
import * as THREE from 'three';
import { HumanoidBone as B } from '../characters/rig';
import { fractureHeight } from '../characters/anatomy/cranialProfile';
import { belowCranium, type HeadImpact } from './headTrauma';
import type { FaceFit } from '../core/contracts';
import { cutMesh, weldTable, type CutSide } from './cut';
import { layCranialRim, trimCranialRim } from './cranialMaterial';
import { blob, fan, loft, noise, Paint, Soup, tissue, tube } from './stumps/kit';

const V = THREE.Vector3;
const front = new V(0, 0, 1);
const SIDES = 64;
const OVERHANG = 0.021;
export const MAX_CUTS = 3;
export interface CranialCut {
  centre: THREE.Vector3;
  half: THREE.Vector3;
  radius: number;
  section: boolean;
  /** Original open skull profile with rigid plates and fuller exposed folds. */
  classic?: boolean;
  /** Orientation around the cut normal, in turns. Half length sets the
   * transition from a long split to a bowl without another shader slot. */
  roll?: number;
}

function cutRoll(n: THREE.Vector3, path: THREE.Vector3): number {
  const u = (Math.abs(n.z) < 0.94 ? new V(n.y, -n.x, 0) : new V(0, n.z, -n.y)).normalize();
  const side = new V().crossVectors(n, path);
  return 0.5 + Math.atan2(side.dot(new V().crossVectors(n, u)), side.dot(u)) / (Math.PI * 2);
}

/** Height above the reference plane. The input is an offset from cut.centre. */
export function rimHeight(cut: CranialCut, d: THREE.Vector3): number {
  const h = cut.half, l = h.length();
  return fractureHeight(d.x, d.y, d.z, h.x / l, h.y / l, h.z / l, cut.radius, l, cut.roll ?? 0.5);
}

const delta = new V();
export function sectionDistance(cut: CranialCut, p: THREE.Vector3): number {
  delta.subVectors(p, cut.centre);
  return Math.min(cut.radius - delta.length(), delta.dot(cut.half) / cut.half.length() - rimHeight(cut, delta));
}

export interface FlapSite {
  root: THREE.Vector3;
  outward: THREE.Vector3;
  normal: THREE.Vector3;
  length: number;
  width: number;
  phase: number;
  /** Only the folded covering survives at a facial margin. */
  soft?: boolean;
  /** Broad scalp fold attached along a section, with a flexible distal edge. */
  scalp?: boolean;
}

/** A wide surface crater can tear off an edge even without a second surface
 * sample. Keep the break shallow and pointed at that actual contact. */
export function crownChip(f: FaceFit, point: THREE.Vector3, radius: number): CranialCut | undefined {
  const s = f.scale;
  if (radius < 0.0185 * s || point.y < f.eyeY + (radius > 0.023 * s ? 0.012 : 0.026) * s) return;
  const vault = new V(0, f.eyeY + 0.016 * s, f.eyeZ - 0.05 * s);
  const out = point.clone().sub(vault);
  out.z *= 0.62;
  if (out.lengthSq() < (0.045 * s) ** 2) return;
  const reach = out.length();
  out.normalize();
  // Straight under the contact, as deep as before.
  const centre = point.clone().addScaledVector(out, THREE.MathUtils.clamp(0.078 * s - radius, 0.035 * s, 0.058 * s) - reach);
  const bowl = THREE.MathUtils.clamp(0.083 * s - radius * 0.68, 0.045 * s, 0.07 * s);
  return { centre, roll: cutRoll(out, front), half: out.multiplyScalar(bowl), radius: 0.176 * s, section: true };
}

/** Wide, off-centre crossings can carry the outline away. More central ones
 * leave a clear core. An ordinary opening still exposes intact folds. */
export function cranialCut(f: FaceFit, entry: THREE.Vector3, exit: THREE.Vector3, entryR: number,
  exitR: number, repeated: boolean): CranialCut | undefined {
  const s = f.scale;
  const low = Math.min(entry.y, exit.y);
  if (belowCranium(f, low) || exitR < 0.034 * s || entry.distanceTo(exit) < 0.058 * s) return;
  if (entryR < 0.0185 * s && !repeated) return;
  const centre = new V().lerpVectors(entry, exit, 0.5);
  const vault = new V(0, f.eyeY + 0.016 * s, f.eyeZ - 0.05 * s);
  const offset = centre.clone().sub(vault);
  const lateral = Math.hypot(offset.x, offset.z * 0.72);
  if (offset.y > 0.026 * s || (offset.y > -0.014 * s && lateral > 0.033 * s)) {
    const path = new V().subVectors(exit, entry).normalize();
    const normal = new V(offset.x, Math.max(offset.y, lateral * 0.66), offset.z * 0.72).normalize();
    const skew = Math.abs(path.dot(normal));
    const depth = THREE.MathUtils.clamp(offset.dot(normal) - exitR * (repeated ? 0.62 : 0.37), 0.012 * s, 0.051 * s);
    const bowl = THREE.MathUtils.clamp(0.037 * s + 0.042 * skew * s + 0.28 * (0.05 * s - exitR), 0.035 * s, 0.07 * s);
    return { centre: vault.addScaledVector(normal, depth), roll: cutRoll(normal, path),
      half: normal.multiplyScalar(bowl), radius: 0.176 * s, section: true };
  }
  if (low < f.eyeY && exitR < 0.043 * s) return;
  // Between the centre and the outline, the near wall can collapse into a
  // deep pocket while the opposite side and most of the crown survive.
  const edge = Math.abs(entry.x) + (entry.y - f.eyeY) * 0.52;
  if (!repeated && entryR >= 0.022 * s && exitR >= 0.043 * s && edge > 0.031 * s && entry.y > f.eyeY) {
    const normal = entry.clone().sub(vault);
    normal.y = Math.max(normal.y, 0.02 * s);
    normal.normalize();
    const depth = THREE.MathUtils.clamp(0.088 * s - exitR * 0.57, 0.042 * s, 0.064 * s);
    return { centre: vault.addScaledVector(normal, depth), roll: cutRoll(normal, exit.clone().sub(entry)),
      half: normal.multiplyScalar(0.07 * s), radius: 0.176 * s, section: true };
  }
  const half = new V().subVectors(exit, entry).multiplyScalar(0.5);
  half.setLength(half.length() + OVERHANG * s);
  return { centre, half, radius: Math.min(0.031 * s, exitR * (repeated ? 0.5 : 0.39)), section: false };
}

/**
 * How deep under the skin a break's middle lies on a fatal hit, on a head of the usual size. The walls of a break stand about 3 cm over
 * its middle: deeper than that and it has no far side, and a round in the brow opened him down to the chin.
 */
const BREAK_DEPTH: Record<HeadImpact, number> = { rifle: 0.022, heavyRifle: 0.0235, slug: 0.025, buck: 0.026 };
/** The share of a break's axis that leans back along the round. The rest stands straight out of the skull there. */
const LEAN = 0.35;

/**
 * The part that gives way on a fatal hit. Its middle lies under the very spot the round went in at, on a line that stands out of the
 * skull there and leans a little back along the round, so the opening is where the shot was and faces the way it came from. It used to be
 * worked out from the middle of the skull and moved some of the way toward the hit: 6 cm off the round's path as a rule and up to 14,
 * on a head 18 cm wide.
 */
export function ballisticSection(f: FaceFit, contact: THREE.Vector3, path: THREE.Vector3, impact: HeadImpact,
  classic = false): CranialCut {
  const s = f.scale;
  const vault = new V(0, f.eyeY + 0.016 * s, f.eyeZ - 0.05 * s);
  const offset = contact.clone().sub(vault).divideScalar(s);
  const broad = impact === 'buck' || impact === 'slug';
  const out = offset.clone().normalize().multiplyScalar(1 - LEAN).addScaledVector(path, -LEAN);
  if (out.lengthSq() < 1e-4) out.copy(path).negate();
  out.normalize();
  // A brow or a midface hit takes the face where it struck, bounded on every side.
  if (!classic && offset.z > 0.065 && path.z < -0.55 && offset.y < 0.038 && offset.y > -0.081 &&
      Math.abs(offset.x) < 0.046) {
    const span = impact === 'buck' ? 0.146 : impact === 'slug' ? 0.135 : impact === 'heavyRifle' ? 0.117 : 0.098;
    const deep = (offset.z - (broad ? 0.038 : 0.056)) / Math.max(0.5, out.z);
    return { centre: contact.clone().addScaledVector(out, -deep * s), roll: 0.5 + 0.055 * Math.sin(offset.x * 71 + offset.y * 49 + path.x),
      half: out.multiplyScalar(span * s), radius: 0.176 * s, section: true };
  }
  // Square on, a crater closed all round. Along the skull, a furrow that runs with the round.
  const square = THREE.MathUtils.smoothstep(Math.abs(out.dot(path)), 0.3, 0.75);
  return { classic, centre: contact.clone().addScaledVector(out, -BREAK_DEPTH[impact] * s), roll: cutRoll(out, path),
    half: out.multiplyScalar(THREE.MathUtils.lerp(broad ? 0.056 : 0.036, 0.07, square) * s), radius: 0.176 * s, section: true };
}

/** A second pass down the same opening widens it. Keep the previous axis so
 * that points that were already missing do not grow back at the other edge. */
export function cutSlot(cuts: readonly CranialCut[], next: CranialCut, scale: number): number {
  const d = new V();
  for (const [i, old] of cuts.entries()) {
    if (old.section !== next.section || old.half.angleTo(next.half) > 0.085) continue;
    d.subVectors(next.centre, old.centre);
    if (next.section) {
      // Nearby facial craters can be parallel but centred on opposite features.
      if (isFacialBreak(old) !== isFacialBreak(next)) continue;
      if (isFacialBreak(old) && d.clone().projectOnPlane(old.half.clone().normalize()).length() > 0.012 * scale) continue;
      // Only advance into the retained part.
      const shift = d.dot(old.half) / old.half.length();
      next.centre.copy(old.centre).addScaledVector(old.half, Math.min(0, shift) / old.half.length());
      next.roll = old.roll;
      next.classic = old.classic;
    } else {
      if (d.length() > 0.006 * scale) continue;
      next.centre.copy(old.centre);
      next.radius = Math.max(old.radius, next.radius);
    }
    next.half.copy(old.half);
    return i;
  }
  return cuts.length;
}

/** Lining of a through opening. The surface runs from the entry towards the
 * exit with inward normals and no end caps, even at the smallest ring. */
export function channelGeometry(cut: CranialCut, scale: number): THREE.BufferGeometry {
  const s = new Soup();
  const axis = cut.half.clone().normalize().negate();
  const rot = new THREE.Quaternion().setFromUnitVectors(front, axis);
  const span = cut.half.length() - OVERHANG * scale;
  const phase = cut.centre.y * 164 + cut.centre.z * 239;
  const rings = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const lip = i === 0 || i === 16;
    return Array.from({ length: 32 }, (_, j) => {
      const a = j * Math.PI / 16;
      const fold = Math.sin(5 * a + phase + t * 4) * 0.078 + Math.sin(11 * a - i * 1.9) * 0.052;
      const r = cut.radius * (0.77 + t * 0.45 + fold + (lip ? 0.47 : 0));
      const z = THREE.MathUtils.lerp(span - 0.008 * scale, -span + 0.014 * scale, t);
      return new V(Math.cos(a) * r, Math.sin(a) * r, z + Math.sin(7 * a + i) * 0.003 * scale);
    });
  });
  loft(s, rings, (_, o, i, j) => {
    const k = 0.5 + 0.42 * Math.sin(phase + j * 1.8 + i);
    if (i === 1 || i === 15) return tissue.bone(o).stain(0.26 + k * 0.62);
    if (i > 2 && i < 14) return tissue.brain(o, k).blood(0.42 + k * 0.31);
    return tissue.muscle(o, k).blood(0.56);
  });
  return inHeadSpace(s, rot, cut);
}

function inHeadSpace(s: Soup, rot: THREE.Quaternion, cut: CranialCut): THREE.BufferGeometry {
  const g = s.geometry();
  g.setAttribute('aRest', g.getAttribute('position').clone());
  g.applyQuaternion(rot).translate(cut.centre.x, cut.centre.y, cut.centre.z);
  return g;
}

// The hood is rigid on the head bone. Keep only its triangles, once per source
// geometry, for outline measurements and the blade slicer's loose piece.
interface HeadShell { geometry: THREE.BufferGeometry; weld: Int32Array }
const shells = new WeakMap<THREE.BufferGeometry, HeadShell>();
function headShell(mesh: THREE.SkinnedMesh): HeadShell | undefined {
  const src = mesh?.geometry, inverse = mesh?.skeleton?.boneInverses[B.head];
  if (!inverse || !src?.hasAttribute('skinIndex')) return;
  const cached = shells.get(src);
  if (cached) return cached;
  const position = src.getAttribute('position'), skin = src.getAttribute('skinIndex'), index = src.index;
  const ids = new Map<number, number>(), triangles: number[] = [];
  const count = index ? index.count : position.count;
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
    if (skin.getX(a) !== B.head || skin.getX(b) !== B.head || skin.getX(c) !== B.head) continue;
    for (const j of [a, b, c]) {
      if (!ids.has(j)) ids.set(j, ids.size);
      triangles.push(ids.get(j)!);
    }
  }
  if (!triangles.length) return;
  const geometry = new THREE.BufferGeometry().setIndex(triangles);
  for (const name of ['position', 'normal', 'aColor', 'aMat', 'uv']) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const size = name === 'position' || name === 'normal' ? 3 : a.itemSize;
    const attr = name === 'uv' ? new THREE.Uint16BufferAttribute(ids.size * size, size, true)
      : name === 'aColor' || name === 'aMat' ? new THREE.Uint8BufferAttribute(ids.size * size, size, true)
      : new THREE.Float32BufferAttribute(ids.size * size, size);
    for (const [from, to] of ids) {
      for (let k = 0; k < size; k++) attr.setComponent(to, k, a.getComponent(from, k));
    }
    geometry.setAttribute(name, attr);
  }
  geometry.applyMatrix4(inverse);
  const q = new THREE.Quaternion().setFromRotationMatrix(inverse);
  const quat = new THREE.Float32BufferAttribute(ids.size * 4, 4);
  for (let i = 0; i < ids.size; i++) quat.setXYZW(i, q.x, q.y, q.z, q.w);
  geometry.setAttribute('aSkinQuat', quat);
  const shell = { geometry, weld: weldTable(geometry) };
  shells.set(src, shell);
  return shell;
}

/** Fit the hinge to the remaining hood after any lenses and mask have broken.
 * Evaluated once per new tear, in the same head space as the fitted skull. */
export function fitFlapRoot(mesh: THREE.SkinnedMesh, root: THREE.Vector3): boolean {
  const g = headShell(mesh)?.geometry;
  if (!g?.index) return false;
  const pos = g.getAttribute('position'), tri = new THREE.Triangle(), nearest = new V(), p = new V();
  let best = 0.03 ** 2;
  for (let i = 0; i < g.index.count; i += 3) {
    tri.a.fromBufferAttribute(pos, g.index.getX(i));
    tri.b.fromBufferAttribute(pos, g.index.getX(i + 1));
    tri.c.fromBufferAttribute(pos, g.index.getX(i + 2));
    tri.closestPointToPoint(root, p);
    const d = p.distanceToSquared(root);
    if (d < best) { best = d; nearest.copy(p); }
  }
  if (best >= 0.03 ** 2) return false;
  root.copy(nearest);
  return true;
}

/** Only the first break has a complete shell to eject. Subsequent hits on
 * exposed tissue must not throw another copy of the original head. */
export function breakShell(mesh: THREE.SkinnedMesh, cut: CranialCut): CutSide | undefined {
  const shell = headShell(mesh);
  if (!shell || !shell.geometry.hasAttribute('aColor') || !cut.section) return;
  // Flatten the curved boundary for the existing slicer and invert that
  // transform on the loose piece. Never modify the shared bind mesh.
  const normal = cut.half.clone().normalize(), p = new V(), offset = new V();
  const flat = shell.geometry.clone();
  const pos = flat.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    p.addScaledVector(normal, -rimHeight(cut, offset.subVectors(p, cut.centre)));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  const split = cutMesh(flat, cut.centre, normal, [], shell.weld, 1, { buildLining: false, shouldOpen: () => false });
  flat.dispose();
  const piece = split.above[0];
  for (const rest of split.below) rest.geometry.dispose();
  if (!piece) return;
  if (!split.loops || !split.below.length || piece.capArea < 0.0004) {
    piece.geometry.dispose();
    return;
  }
  const restore = (v: THREE.Vector3) => v.addScaledVector(normal, rimHeight(cut, offset.copy(v).add(piece.origin).sub(cut.centre)));
  const vertices = piece.geometry.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    restore(p.fromBufferAttribute(vertices, i));
    vertices.setXYZ(i, p.x, p.y, p.z);
  }
  for (let i = 0; i < piece.hull.length; i += 3) restore(p.fromArray(piece.hull, i)).toArray(piece.hull, i);
  restore(piece.capCenter);
  piece.geometry.computeBoundingBox();
  piece.geometry.computeBoundingSphere();
  piece.min.copy(piece.geometry.boundingBox!.min);
  piece.max.copy(piece.geometry.boundingBox!.max);
  return piece;
}

/** A wide facial section otherwise comes away as a complete mask. Divide
 * that shell once, retaining both the original cut face and the new seam.
 * The second slice returns origins relative to the first, not the head. */
export function shellPieces(mesh: THREE.SkinnedMesh, cut: CranialCut): CutSide[] {
  const shell = breakShell(mesh, cut);
  if (!shell) return [];
  if (!isFacialBreak(cut)) return [shell];
  const axis = cut.half.clone().normalize();
  const normal = new V(1, 0.27 * Math.sin(cut.centre.y * 93), 0).projectOnPlane(axis).normalize();
  const centre = shell.min.clone().lerp(shell.max, 0.5);
  const split = cutMesh(shell.geometry, centre, normal, [], weldTable(shell.geometry), 1,
    { buildLining: false, shouldOpen: () => false });
  const pieces = [...split.above, ...split.below];
  if (!split.loops || pieces.length !== 2 || pieces.some(p => p.capArea < 0.0001)) {
    for (const piece of pieces) piece.geometry.dispose();
    return [shell];
  }
  shell.geometry.dispose();
  for (const piece of pieces) piece.origin.add(shell.origin);
  return pieces;
}

// The moving folds, hinge roots and the stationary cut face share one measurement.
const contours = new WeakMap<CranialCut, { source: THREE.BufferGeometry; radii: Float32Array }>();
export function fractureRadii(mesh: THREE.SkinnedMesh, cut: CranialCut, scale: number, rot: THREE.Quaternion): Float32Array {
  const cached = contours.get(cut);
  if (cached && cached.source === mesh.geometry) return cached.radii;
  const radii = outline(mesh, cut, scale, rot);
  contours.set(cut, { source: mesh.geometry, radii });
  return radii;
}

/** Trace the skinned model's bind triangles across this particular fracture.
 * Sample its outer contour, skipping loose props, then tuck the surface just
 * inside the hood. No replacement head or archetype-specific cut mesh. */
function outline(mesh: THREE.SkinnedMesh, cut: CranialCut, scale: number, rot: THREE.Quaternion): Float32Array {
  const radii = new Float32Array(SIDES);
  const geo = headShell(mesh)?.geometry;
  const facial = isFacialBreak(cut);
  const depth = new Float32Array(SIDES);
  if (!geo) {
    if (facial) return fitFaceContour(cut, rot, radii, depth.fill(0.044 * scale));
    return radii.fill(0.076 * scale);
  }
  const position = geo.getAttribute('position'), index = geo.index!;
  const intoPlane = new THREE.Matrix4().makeRotationFromQuaternion(rot.clone().invert())
    .multiply(new THREE.Matrix4().makeTranslation(-cut.centre.x, -cut.centre.y, -cut.centre.z));
  const a = new V(), b = new V(), c = new V(), hit = new V();
  const heights = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    heights[i] = rimHeight(cut, hit.fromBufferAttribute(position, i).sub(cut.centre));
  }
  const sample = (p: THREE.Vector3, q: THREE.Vector3, hp: number, hq: number) => {
    if ((p.z < 0) === (q.z < 0)) return;
    const t = p.z / (p.z - q.z);
    hit.lerpVectors(p, q, t);
    const r = Math.hypot(hit.x, hit.y);
    if (r > cut.radius) return;
    const j = (SIDES + Math.round(Math.atan2(hit.y, hit.x) * SIDES / (2 * Math.PI))) % SIDES;
    if (r > radii[j]!) {
      radii[j] = r;
      depth[j] = THREE.MathUtils.lerp(hp, hq, t);
    }
  };
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i)).applyMatrix4(intoPlane);
    b.fromBufferAttribute(position, index.getX(i + 1)).applyMatrix4(intoPlane);
    c.fromBufferAttribute(position, index.getX(i + 2)).applyMatrix4(intoPlane);
    const ha = heights[index.getX(i)]!, hb = heights[index.getX(i + 1)]!, hc = heights[index.getX(i + 2)]!;
    a.z -= ha;
    b.z -= hb;
    c.z -= hc;
    sample(a, b, ha, hb); sample(b, c, hb, hc); sample(c, a, hc, ha);
  }
  const raw = radii.slice(), rawDepth = depth.slice();
  for (let i = 0; i < SIDES; i++) {
    let sum = 0, z = 0, count = 0;
    for (let j = -3; j <= 3; j++) {
      const k = (i + j + SIDES) % SIDES, r = raw[k]!;
      if (r > 0) { sum += r; z += rawDepth[k]!; count++; }
    }
    depth[i] = THREE.MathUtils.clamp(count ? z / count : 0.044 * scale, 0, 0.09 * scale);
    radii[i] = THREE.MathUtils.clamp(count ? sum / count : 0.078 * scale, 0.036 * scale, 0.138 * scale);
  }
  return facial ? fitFaceContour(cut, rot, radii, depth) : radii;
}

// A few millimetres of error across a steep socket wall can turn into
// centimetres along the shot. Solve for the radius at the measured skin
// depth in each direction before placing the hinge, vessel or lining.
function fitFaceContour(cut: CranialCut, rot: THREE.Quaternion, radii: Float32Array, depth: Float32Array): Float32Array {
  const ray = new V(), at = new V();
  for (let i = 0; i < SIDES; i++) {
    const a = i * Math.PI * 2 / SIDES;
    ray.set(Math.cos(a), Math.sin(a), 0).applyQuaternion(rot);
    let lo = 0, hi = cut.radius;
    for (let j = 0; j < 11; j++) {
      const r = (lo + hi) * 0.5;
      if (rimHeight(cut, at.copy(ray).multiplyScalar(r)) > depth[i]!) hi = r;
      else lo = r;
    }
    radii[i] = lo;
  }
  return radii;
}

function isFacialBreak(cut: CranialCut): boolean {
  return cut.section && cut.half.lengthSq() > 0.25 * cut.radius * cut.radius;
}

/** Choose intact stretches of the fitted rim. Small changes in the break
 * change which side keeps skin and the width of the surviving hinge. */
export function flapSites(mesh: THREE.SkinnedMesh, cut: CranialCut, scale: number, radius: number): FlapSite[] {
  if (!cut.section) return [];
  const phase = (cut.half.x * 67 + cut.half.z * 91 + cut.centre.y * 57) / scale + (cut.roll ?? 0.5) * 5;
  const strength = THREE.MathUtils.clamp((radius / scale - 0.018) / 0.013, 0, 1);
  const facial = isFacialBreak(cut);
  const spread = strength + 0.44 * Math.sin(phase * 2.73);
  if (spread < -0.19) return [];
  const count = spread > 1.21 ? 3 : spread > 0.53 ? 2 : 1;
  const normal = cut.half.clone().normalize();
  const rot = new THREE.Quaternion().setFromUnitVectors(front, normal);
  const radii = fractureRadii(mesh, cut, scale, rot);
  const sites: FlapSite[] = [];
  // Follow the surviving rim. A narrow ledge carries less bone than a broad
  // one. Avoid hanging the largest plate directly over the open centre.
  const start = new V(normal.x < 0 ? -1 : 1, 0.1, 0.55).applyQuaternion(rot.clone().invert());
  const angle = facial ? (normal.x < 0 ? Math.PI : 0) + 0.34 * Math.sin(phase)
    : Math.atan2(start.y, start.x) + 0.76 * Math.sin(phase);
  for (let i = 0; i < count; i++) {
    const seed = phase + i * 2.47;
    const stagger = facial && i === 1 && count === 2 ? 0.68 * Math.cos(seed) : 0;
    const theta = angle + i * Math.PI * 2 / count + 0.24 * Math.cos(seed * 2) + stagger;
    const j = (SIDES + Math.round(theta * SIDES / (2 * Math.PI))) % SIDES;
    const a = j * Math.PI * 2 / SIDES;
    const outward = new V(Math.cos(a), Math.sin(a), 0).applyQuaternion(rot);
    const root = cut.centre.clone().addScaledVector(outward, radii[j]! * (facial ? 0.975 : 0.915));
    root.addScaledVector(normal, rimHeight(cut, root.clone().sub(cut.centre)));
    // At a steep wall the strip comes out of the face before turning
    // back over the skin. Give the longest surviving margin the broad fold.
    if ((!cut.classic && i === 0 && strength > 0.55) || facial) {
      const bend = facial ? 0.94 : 0.34;
      const away = outward.clone().multiplyScalar(Math.cos(bend)).addScaledVector(normal, Math.sin(bend));
      const into = normal.clone().multiplyScalar(Math.cos(bend)).addScaledVector(outward, -Math.sin(bend));
      const size = scale * (i === 0 ? 1 : i === 1 ? 0.64 : 0.43);
      sites.push({ root, outward: away, normal: into, phase: seed, scalp: true,
        length: Math.min(size * (0.096 + 0.018 * Math.sin(seed * 1.7)), radii[j]! * 1.54),
        width: Math.min(size * (0.044 + 0.008 * Math.cos(seed * 3)), radii[j]! * 0.69) });
      continue;
    }
    const size = scale * (1 - i * 0.17);
    const length = size * (0.051 + 0.043 * strength + 0.014 * Math.sin(seed * 1.7));
    const width = size * (0.021 + 0.014 * strength + 0.008 * Math.cos(seed * 3));
    sites.push({ root, outward, normal, phase: seed, length: Math.min(length, radii[j]! * 1.38),
      width: Math.min(width, radii[j]! * 0.49) });
  }
  return sites;
}

/** The cut edge turns from flesh through both bone tables into a recessed,
 * irregular tissue bed. Its orientation and outline come from this body. */
export function sectionGeometry(mesh: THREE.SkinnedMesh, cut: CranialCut, scale: number): THREE.BufferGeometry {
  const s = new Soup();
  const rot = new THREE.Quaternion().setFromUnitVectors(front, cut.half.clone().normalize());
  const radius = fractureRadii(mesh, cut, scale, rot);
  // Shape the walls before attaching the little vessels and fragments.
  // Warping every tooth and strand separately stretches them down the wall.
  const lip = isFacialBreak(cut) ? radius.map((r, j) => {
    const a = j * Math.PI * 2 / SIDES;
    return rimHeight(cut, new V(r * Math.cos(a), r * Math.sin(a), 0).applyQuaternion(rot));
  }) : undefined;
  const phase = (cut.centre.x * 182 + cut.centre.y * 103) / scale;
  const radii = [1.006, 0.958, 0.90, 0.84, 0.80, 0.75, 0.71, 0.68, 0.58, 0.43, 0.26, 0.12, 0.046];
  const heights = [-0.014, -0.002, 0.004, 0.006, 0.003, 0.002, -0.005, -0.015, -0.023, -0.031, -0.027, -0.034, -0.032];
  const rings = radii.map((k, i) => Array.from({length: SIDES}, (_, j) => {
    const a = j * Math.PI * 2 / SIDES;
    const fracture = Math.sin(3 * a + phase) * Math.cos(6 * a - phase);
    const jag = Math.sin(13 * a + phase) * 0.003 + Math.sin(23 * a - phase) * 0.002 + fracture * 0.004;
    const fold = Math.sin(6 * a + i * 1.4 + phase) * Math.cos(3 * a - i * 2.2);
    const shift = (i === 2 || i === 3 ? 0.034 : 0.09) * fracture;
    const r = radius[j]! * (k + (i > 1 && i < 9 ? shift : 0)) + scale * jag * (i > 1 ? 0.8 : 0.2) * Math.min(1, k * 4);
    const z = heights[i]! + (jag * (i >= 3 && i <= 6 ? 1.6 : 0.56) + 0.006 * fold) * Math.min(1, k * 4);
    const rise = lip ? THREE.MathUtils.lerp(-0.014 * scale, lip[j]!, THREE.MathUtils.smoothstep(k, 0.33, 1)) : 0;
    return new V(r * Math.cos(a), r * Math.sin(a), z * scale + rise);
  }));
  const ids = loft(s, rings, (_, o, i, j) => {
    const stain = 0.48 + 0.34 * Math.cos(j * 0.52 + phase) + 0.16 * Math.sin(j * 1.83 + i);
    if (i === 3) return tissue.fat(o, stain).blood(0.4 + 0.42 * stain);
    if (i === 5) return tissue.bone(o).stain(stain).blood(0.26 + 0.52 * stain);
    if (i === 4) return tissue.sponge(o, 0.6).blood(stain * 0.52);
    if (i >= 7) {
      tissue.brain(o).blood(0.58 + stain * 0.29, 0.72).shade(i === 7 ? 0.48 : 0.32 + stain * 0.38);
      o.slice = 0.045 * stain;
      return o;
    }
    return tissue.muscle(o, 0.55 + 0.3 * Math.sin(j)).blood(0.42);
  });
  fan(s, ids[ids.length - 1]!, new V(0, 0, (lip ? -0.046 : -0.032) * scale), tissue.blood(new Paint(), 0.84));
  for (let i = 0; i < 14; i++) {
    const j = (i * 23) % SIDES;
    const base = rings[4]![j]!, tip = base.clone().multiplyScalar(0.85 + 0.092 * Math.cos(1.7 * i));
    tip.z += scale * (0.004 + 0.008 * Math.sin(phase + i));
    if (cut.classic || i % 3 !== 1) tube(s, [base, base.clone().lerp(tip, 0.45), tip], (_, t) => scale * (0.005 - t * 0.0045),
      (_, o, k) => k ? tissue.bone(o).stain(0.44).blood(0.24) : tissue.sponge(o), { sides: 4, squash: 0.53 });
    // The middle is reserved for the mobile folds. Leave remnants around the rim.
    if (i % 3 === 0) continue;
    const at = rings[8 + i % 2]![j]!;
    const turn = new THREE.Quaternion().setFromAxisAngle(front, i * 2.4 + phase);
    blob(s, 14, 9, (n, out) => {
      const crease = Math.abs(Math.sin(4 * n.y + 2 * n.x + i));
      const r = (0.011 + 0.004 * Math.cos(i + phase) + 0.002 * noise(n.x * 2, n.y * 3, i) + 0.003 * crease) * scale;
      out.set(n.x * r * 0.72, n.y * r * 1.37, n.z * r * 0.81).applyQuaternion(turn).add(at);
    }, (p, o) => tissue.brain(o, 0.45 + 0.32 * Math.sin(160 * p.x)).blood(0.57, 0.52).stain(0.42 + 0.16 * Math.cos(j)));
    if (i % 3 === 1) {
      const mid = base.clone().lerp(at, 0.55);
      mid.z += 0.008 * scale;
      tube(s, [base, mid, at], (_, t) => (0.003 - 0.0016 * t) * scale,
        (_, o) => tissue.vein(o).blood(0.32), { sides: 5 });
    }
  }
  // Reopening the same section can recess its centre. Its retained axis and
  // roll keep the same attachments around the edge as it moves.
  const seed = (cut.half.y * 154 + cut.half.z * 321 + cut.half.x * 167) / scale + (cut.roll ?? 0.5) * 23;
  const rim = layCranialRim(s, rings[3]!, 'section', scale, seed, cut.classic);
  const g = inHeadSpace(s, rot, cut);
  if (lip) {
    rim?.(g);
    return g;
  }
  const axis = cut.half.clone().normalize(), p = new V();
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).sub(cut.centre);
    p.addScaledVector(axis, rimHeight(cut, p)).add(cut.centre);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  rim?.(g);
  return g;
}

/** Trim auxiliary surfaces against later openings so crossing wounds do not
 * leave an old lip or bridge of cut tissue suspended in the gap. */
export function trimSection(g: THREE.BufferGeometry, cut: CranialCut, others: readonly CranialCut[]): void {
  const idx = g.index!, pos = g.getAttribute('position');
  const p = new V(), d = new V();
  const keep: number[] = [];
  const removed = (point: THREE.Vector3) => others.some(o => {
    if (o === cut) return false;
    if (o.section) return sectionDistance(o, point) > 0;
    d.subVectors(point, o.centre);
    d.addScaledVector(o.half, -THREE.MathUtils.clamp(d.dot(o.half) / o.half.lengthSq(), -1, 1));
    return d.lengthSq() < o.radius * o.radius;
  });
  const first = trimCranialRim(g, removed);
  for (let i = 0; i < idx.count; i += 3) {
    if (idx.getX(i) < first) {
      p.setScalar(0);
      for (let j = 0; j < 3; j++) p.add(d.fromBufferAttribute(pos, idx.getX(i + j)));
      if (removed(p.multiplyScalar(1 / 3))) continue;
    }
    keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
  }
  g.setIndex(keep);
}

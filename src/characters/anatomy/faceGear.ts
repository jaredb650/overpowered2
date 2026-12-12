/** Some visors and respirators are part of the skinned model. There is no
 * second surface below them. Pull the exposed lining back onto the fitted
 * face, keeping a closed surface for later cuts, shadows and skin hits. */
import * as THREE from 'three';
import type { FaceFit } from '../../core/contracts';
import type { LoadedModel } from '../model';
import { HumanoidBone as B } from '../rig';

// Stored above the anatomy bits in the existing snapshot's missing-part mask.
export const VISOR = 1 << 12;
export const MASK = 1 << 13;
export const FACE_GEAR = VISOR | MASK;

type Surface = Pick<LoadedModel['attributes'], 'position' | 'normal' | 'aMat' | 'aColor'>;
interface Gear {
  worn: number;
  lens: THREE.Box3;
  centre: THREE.Vector3;
  vertices: Map<number, number>;
  surfaces: Map<number, Surface>;
}
const models = new WeakMap<LoadedModel, Gear>();
const variants = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

function identify(model: LoadedModel, fit: FaceFit): Gear {
  const existing = models.get(model);
  if (existing) return existing;
  const gear: Gear = { worn: 0, lens: new THREE.Box3(), centre: new THREE.Vector3(), vertices: new Map(), surfaces: new Map() };
  models.set(model, gear);
  const { position, skinIndex, aMat } = model.attributes;
  const head = model.meta.skeleton[B.head]?.pos;
  if (!head || !skinIndex) return gear;
  // Raised hoods, crests and long jaws put the fitted eye sockets well away
  // from some of the actual lenses. Measure the lit strip in head space.
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== B.head || aMat.getZ(i) <= 0.025) continue;
    p.set(position.getX(i) - head[0], position.getY(i) - head[1], position.getZ(i) - head[2]);
    if (p.z > 0.02 * fit.scale && p.y > 0 && p.y < 0.18 * fit.scale) gear.lens.expandByPoint(p);
  }
  if (gear.lens.isEmpty()) gear.centre.set(0, fit.eyeY, fit.brow);
  else gear.lens.getCenter(gear.centre);
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== B.head) continue;
    const z = position.getZ(i) - head[2], y = position.getY(i) - head[1];
    const light = aMat.getZ(i) > 0.025;
    const hard = aMat.getY(i) > 0.45 || (Math.round(aMat.getW(i) * 255) & 3) === 2;
    if (!light && (!hard || z < 0.025 * fit.scale || y < gear.centre.y - 0.14 * fit.scale)) continue;
    const zone = light || y > gear.centre.y - 0.036 * fit.scale ? VISOR : MASK;
    gear.vertices.set(i, zone);
    gear.worn |= zone;
  }
  // Cover the narrow atlas seam too. Some of the lit texels on the edge of
  // the strip belong to triangles with one or two cloth vertices.
  const tri = model.indices;
  const seam = new Map<number, number>();
  for (let i = 0; gear.worn && i < tri.length; i += 3) {
    const a = tri[i]!, b = tri[i + 1]!, c = tri[i + 2]!;
    const side = gear.vertices.get(a) ?? gear.vertices.get(b) ?? gear.vertices.get(c);
    if (side) for (const v of [a, b, c]) {
      if (!gear.vertices.has(v) && skinIndex.getX(v) === B.head) seam.set(v, side);
    }
  }
  for (const [v, side] of seam) gear.vertices.set(v, side);
  return gear;
}

export function wornFaceGear(model: LoadedModel, fit: FaceFit): number {
  return identify(model, fit).worn;
}

/** Test the visible band even on a hit reported on the plate ahead of it. */
export function lensContact(model: LoadedModel, fit: FaceFit, point: THREE.Vector3, radius: number): boolean {
  const { lens } = identify(model, fit);
  if (lens.isEmpty()) return false;
  const margin = radius + 0.018 * fit.scale;
  return point.z > 0.012 * fit.scale && point.z >= lens.min.z - margin - 0.04 * fit.scale
    && point.x >= lens.min.x - margin && point.x <= lens.max.x + margin
    && point.y >= lens.min.y - margin && point.y <= lens.max.y + margin;
}

export function lensCentre(model: LoadedModel, fit: FaceFit): THREE.Vector3 {
  return identify(model, fit).centre;
}

/** Share one set of replacement attributes for each break state across all
 * poses and LODs. The original attributes, indices and atlas stay untouched. */
export function brokenFaceGeometry(model: LoadedModel, src: THREE.BufferGeometry, fit: FaceFit, bits: number): THREE.BufferGeometry {
  const gear = identify(model, fit);
  const missing = bits & gear.worn;
  if (!missing) return src;
  let byMask = variants.get(src);
  if (!byMask) variants.set(src, byMask = new Map());
  const prev = byMask.get(missing);
  if (prev) return prev;
  let surface = gear.surfaces.get(missing);
  if (!surface) {
    const { position, aMat, aColor } = model.attributes;
    const p = position.clone(), mat = aMat.clone(), color = aColor.clone(), normal = model.attributes.normal.clone();
    const [hx, hy, hz] = model.meta.skeleton[B.head]!.pos;
    const s = fit.scale;
    const cy = gear.centre.y;
    const n = new THREE.Vector3();
    for (const [i, zone] of gear.vertices) {
      if (!(zone & missing)) continue;
      const x = p.getX(i) - hx, y = p.getY(i) - hy, z = p.getZ(i) - hz;
      const grain = 0.5 + 0.5 * Math.sin((x * 315 + y * 223 + z * 194) / s);
      // Clip projecting lenses, filter canisters and cheek plates to the hood.
      const radius = Math.hypot(x / (0.083 * s), (y - cy) / (0.125 * s), z / (0.089 * s));
      const k = Math.min(1, (0.98 + grain * 0.04) / Math.max(radius, 0.01));
      p.setXYZ(i, hx + x * k, hy + cy + (y - cy) * k, hz + z * k);
      // Old lens normals still cast the outline of intact glass on the recess.
      if (k < 1) {
        n.set(x, (y - cy) * 0.44, z * 0.87).normalize();
        normal.setXYZ(i, n.x, n.y, n.z);
      }
      mat.setXYZW(i, 0.64, 0, 0, 0);
      const cloth = 0.023 + grain * 0.025;
      const tear = Math.max(0, Math.sin(y * 125 / s + x * 13) - 0.6);
      color.setXYZ(i, cloth + tear * 0.16, cloth * 0.78, cloth * 0.91);
    }
    surface = { position: p, normal, aMat: mat, aColor: color };
    gear.surfaces.set(missing, surface);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) out.setAttribute(name, attr);
  out.setAttribute('position', surface.position);
  out.setAttribute('normal', surface.normal);
  out.setAttribute('aMat', surface.aMat);
  out.setAttribute('aColor', surface.aColor);
  out.setIndex(src.index);
  out.boundingSphere = src.boundingSphere;
  out.boundingBox = src.boundingBox;
  byMask.set(missing, out);
  return out;
}

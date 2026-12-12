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

type Surface = Pick<LoadedModel['attributes'], 'position' | 'aMat' | 'aColor'>;
interface Gear {
  worn: number;
  vertices: Map<number, number>;
  surfaces: Map<number, Surface>;
}
const models = new WeakMap<LoadedModel, Gear>();
const variants = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

function identify(model: LoadedModel, fit: FaceFit): Gear {
  const existing = models.get(model);
  if (existing) return existing;
  const gear: Gear = { worn: 0, vertices: new Map(), surfaces: new Map() };
  models.set(model, gear);
  const { position, skinIndex, aMat } = model.attributes;
  const head = model.meta.skeleton[B.head]?.pos;
  if (!head || !skinIndex) return gear;
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== B.head) continue;
    const z = position.getZ(i) - head[2], y = position.getY(i) - head[1];
    const light = aMat.getZ(i) > 0.025;
    const hard = aMat.getY(i) > 0.45 || (Math.round(aMat.getW(i) * 255) & 3) === 2;
    if (!light && (!hard || z < 0.025 * fit.scale || y < fit.mouthY - 0.066 * fit.scale)) continue;
    const zone = light || y > fit.eyeY - 0.036 * fit.scale ? VISOR : MASK;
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
    const p = position.clone(), mat = aMat.clone(), color = aColor.clone();
    const [hx, hy, hz] = model.meta.skeleton[B.head]!.pos;
    const s = fit.scale;
    for (const [i, zone] of gear.vertices) {
      if (!(zone & missing)) continue;
      const x = p.getX(i) - hx, y = p.getY(i) - hy, z = p.getZ(i) - hz;
      const grain = 0.5 + 0.5 * Math.sin((x * 315 + y * 223 + z * 194) / s);
      // Clip projecting lenses, filter canisters and cheek plates to the hood.
      const radius = Math.hypot(x / (0.083 * s), (y - fit.eyeY) / (0.125 * s), z / (0.095 * s));
      const k = Math.min(1, (0.98 + grain * 0.04) / Math.max(radius, 0.01));
      p.setXYZ(i, hx + x * k, hy + fit.eyeY + (y - fit.eyeY) * k, hz + z * k);
      mat.setXYZW(i, 0.64, 0, 0, 0);
      color.setXYZ(i, 0.19 + grain * 0.12, 0.085 + grain * 0.045, 0.074 + grain * 0.05);
    }
    surface = { position: p, aMat: mat, aColor: color };
    gear.surfaces.set(missing, surface);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) out.setAttribute(name, attr);
  out.setAttribute('position', surface.position);
  out.setAttribute('aMat', surface.aMat);
  out.setAttribute('aColor', surface.aColor);
  out.setIndex(src.index);
  out.boundingSphere = src.boundingSphere;
  out.boundingBox = src.boundingBox;
  byMask.set(missing, out);
  return out;
}

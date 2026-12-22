/** Geometry and shader data for the material left across a deepening wound.
 * The skin, muscle and skeleton share a bind-space opening, including on loose
 * limbs. No camera-facing cards or extra draw calls. */
import * as THREE from 'three';
import { Gore4 } from '../../core/gore4';
import { Gore5 } from '../../core/gore5';
import { Gore6 } from '../../core/gore6';
import { bladeBite, LINED_CUTS } from './incision';
import { EXTRA_STRATA, EXTRA_WOUNDS } from './glsl';
import { MAX_WOUNDS, WoundRegion } from './wounds';
import type { DamageCell } from './damageMemory';
import type { FibreSpan } from './fibreMotion';
import { splitAt } from './tissueField';

const V = THREE.Vector3;
const tau = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;

/** One spare texel per wound after the transient cavities. Rebuilt on restore,
 * never copied as a substitute for the source cells. A fresh or recycled slot
 * must not inherit a neighbour's tunnel through the muscle. Return whether
 * a hard section needs fitting, without scanning the book a second time. */
export function writeStrata(data: Float32Array, first: number, cells: readonly DamageCell[], lines?: readonly DamageCell[]): boolean {
  if (!Gore4.anatomy) return false;
  const base = first + (EXTRA_STRATA - EXTRA_WOUNDS) * 4;
  if (base + MAX_WOUNDS * 4 > data.length) return false;
  let fractured = false;
  data.fill(0, base, base + MAX_WOUNDS * 4);
  for (const cell of cells) {
    if (cell.slot < 0 || !cell.surface || cell.regions & WoundRegion.cranial) continue;
    const o = base + 4 * cell.slot;
    if (!cell.tear) {
      // A single contact can part the skin before enough of the wall
      // has come loose to warrant an additional mesh.
      if (Gore4.tissue && (cell.breaks & 255)) data[o + 3] = 1 + (cell.breaks & 255);
      continue;
    }
    // The measured path already cut the cage and organs. A second
    // extrusion along the skin normal would break a neighbouring rib.
    const fracture = cell.ballistic ? 0 : cell.fracture;
    if (fracture > 0) fractured = true;
    data[o] = 1 - cell.muscle;
    data[o + 1] = fracture;
    data[o + 2] = cell.boneIntegrity;
    data[o + 3] = 1 + (Gore4.tissue ? cell.breaks : 0);
  }
  // Keep the exposed material on every distinct active line, even when its
  // extra geometry has aged out. Scripted openings have no edge imprint.
  if (Gore6.cutting && lines) for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.slot < 0) continue;
    const o = base + 4 * line.slot;
    data[o] = 1 - line.muscle;
    if (i < LINED_CUTS && bladeBite(line) > 0) fractured = true;
    data[o + 1] = line.fracture;
    data[o + 2] = 1 - line.boneIntegrity;
    data[o + 3] = -1 - line.breaks;
  }
  return fractured && Gore4.tissue && Gore5.fracture;
}

interface Surface {
  centre: THREE.Vector3;
  outward: THREE.Vector3;
  radius: number;
  region: number;
}

type Vertex = (point: THREE.Vector3, layer: number, freedom: number, tone: number) => number;
type Strip = (left: number, right: number, rows: number) => void;

/** Retain loose strips across the cavity as tension falls. Exterior strips
 * remain anchored under the lip. Deep bundles shorten from the centre out,
 * leaving a ragged tunnel onto the actual underlying skeletal mesh. */
export function layStrata(m: Surface, c: DamageCell, add: Vertex, strip: Strip, spans?: FibreSpan[]): void {
  const r = Math.min(0.082, m.radius), axis = m.outward, p = new V();
  if (r < 0.012 || c.hits < 2) return;
  // The pattern belongs to the original site, not to the most recent impact.
  const phase = (c.bone + 1) * 7.71 + c.cx * 13 + c.cy * 6 + c.cz * 5;
  const rand = (i: number) => {
    const s = Math.sin(phase + i * 34.114) * 1937.921;
    return s - Math.floor(s);
  };
  const alongArm = (m.region & (WoundRegion.armL | WoundRegion.armR)) !== 0;
  const a = alongArm ? new V(1, -0.32, 0) : new V(0, 1, 0);
  a.addScaledVector(axis, -a.dot(axis));
  if (a.lengthSq() < 0.02) a.crossVectors(axis, new V(0, 0, 1));
  a.normalize().applyAxisAngle(axis, 0.65 * (rand(8) - 0.5));
  const b = new V().crossVectors(axis, a).normalize();
  const at = (x: number, y: number, z: number) => p.copy(m.centre)
    .addScaledVector(a, r * x).addScaledVector(b, r * y).addScaledVector(axis, z);
  const dir = new V();
  const parted = (x: number, y: number, deep = true) =>
    spans ? splitAt(c, dir.copy(a).multiplyScalar(x).addScaledVector(b, y), deep) : 0;
  const loss = 1 - c.muscle;
  if (spans && c.fracture >= 0.96) return;
  // Loosened patches of skin. A short band folds over its own root and
  // drapes down one side. Each strip disappears at a different damage level.
  for (let j = 0; j < 4; j++) {
    const seed = rand(91 + j);
    if (c.fracture > seed + 0.13 || (j === 3 && c.hits < 3)) continue;
    const phi = phase + (j + seed * 0.54) * tau / 4;
    const exposed = parted(Math.cos(phi), Math.sin(phi), false);
    const lost = loss * parted(Math.cos(phi), Math.sin(phi));
    if (lost * exposed * (1 - 0.5 * c.boneIntegrity) > 0.46 + seed * 0.36) continue;
    const span = (spans ? 0.21 : 0.09) + 0.25 * rand(j + 7);
    const length = Math.min(0.036, r * (0.26 + seed * 0.6)) * (1 - 0.52 * lost);
    let last = -1;
    for (let k = 0; k <= 3; k++) {
      const angle = phi + span * (k / 3 - 0.5);
      const x = Math.cos(angle), y = Math.sin(angle), shade = 0.18 + rand(22 + j * 4 + k) * 0.82;
      const radial = (d: number, z: number, t: number, curl: number) =>
        add(at(x * d - y * curl, y * d + x * curl, z), 3, t, shade);
      const first = radial(0.80, -0.012, 0, 0);
      if (!k) spans?.push({ key: `fold${j}`, first, rows: 5, width: 4 });
      if (spans) {
        // A thick, rounded fold turns back at the crest. Draw the sides in
        // toward a narrower, irregular free margin as its support gives way.
        const arc = Math.sin(k * Math.PI / 3);
        const taper = (1.5 - k) * span * 0.115;
        const peel = (0.14 + exposed * 0.22) * (1 - 0.61 * lost);
        const roll = 0.09 * (seed - 0.5);
        radial(0.74, -0.005, 0.17, 0.014);
        radial(0.78 + peel * 0.14, length * (0.11 + 0.06 * arc), 0.39, roll);
        radial(0.8 + peel * 0.61, length * (0.24 + 0.31 * seed + 0.13 * arc), 0.75, roll + taper * 0.35);
        radial(0.8 + peel * (0.79 + 0.57 * shade), length * (0.12 + 0.23 * shade + 0.15 * arc), 1, roll + taper);
      } else {
        radial(0.76, -0.005, 0.17, 0.02);
        radial(0.82, length * (0.09 + 0.13 * shade), 0.39, -0.03);
        radial(0.85 + 0.16 * shade, length * (0.14 + 0.33 * seed), 0.75, -0.11);
        radial(0.85 + 0.34 * shade, length * (0.11 + 0.48 * shade), 1, -0.095 + seed * 0.15);
      }
      if (last !== -1) strip(last, first, 5);
      last = first;
    }
  }
  // The deeper plane is built from curved, separately fraying bands. At
  // first both attachments hold. Repeated strain pulls the centre apart.
  // The thin fascia outlasts the heavy bands. Keep a chord anchored on
  // both walls until its own threshold, then recoil each end separately.
  // Use the site's frame, so a returning hit fractures the existing fibres.
  if (loss > 0.25 && c.fracture < 0.96 && r >= 0.018) {
    for (let j = 0; j < 3; j++) {
      const pattern = rand(133 + j);
      const phi = (pattern - 0.5) * 0.47 + 0.42 + 0.29 * j;
      const dx = Math.cos(phi), dy = Math.sin(phi);
      const offset = (j - 1) * 0.33 + 0.23 * (rand(141 + j) - 0.5);
      const span = Math.sqrt(0.82 ** 2 - offset ** 2);
      const strain = 1 - c.boneIntegrity;
      const exhausted = spans && (c.breaks >> 8) === 255 && strain > 0.68;
      const broken = exhausted || strain >= 0.17 + 0.27 * j + 0.15 * pattern;
      const width = r * (0.034 + 0.046 * rand(155 + j));
      for (let side = -1; side <= (broken ? 1 : -1); side += 2) {
        const steps = broken ? 4 : 8;
        const loose = parted(side * span * dx - offset * dy, side * span * dy + offset * dx);
        const reach = spans ? (0.68 - 0.39 * strain) * (1 - 0.5 * loose) : 0.24 + 0.22 * strain;
        const pull = broken ? reach + rand(167 + 2 * j + side) * 0.36 : 1.0;
        let last = -1;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps, flex = broken ? t : 4 * t * (1 - t);
          const along = side * span * (1 - (broken ? pull : 2) * t);
          const fold = Math.sin(t * 6.6 + phase + 1.6 * j) * flex;
          const across = offset + flex * (0.38 * pattern - 0.10) + 0.073 * fold;
          const h = -0.009 + r * (0.057 * fold + flex * (broken ? 0.18 * pattern : 0.09 * strain - 0.13 * pattern));
          const w = width * (1 - flex * (broken ? 0.74 : 0.50 + 0.20 * strain) + 0.19 * fold);
          const v = (edge: number) => {
            const u = across + w / r * edge;
            return add(at(along * dx - u * dy, along * dy + u * dx, h + (1 - Math.abs(edge)) * w * 0.78),
              6, flex * (broken ? 1 : 0.54), edge === 0 ? 0.86 + 0.14 * pattern : 0.14 + 0.27 * pattern);
          };
          const first = v(-1);
          if (!k) spans?.push({ key: `fascia${j}`, seam: broken ? 'fascia' : undefined, grain: pattern,
            first, rows: steps + 1, width: 3, side: broken ? side : 0 });
          v(0); v(1);
          if (last !== -1) strip(last, first, 3);
          last = first;
        }
      }
    }
  }
  for (let j = 0; j < 9; j++) {
    const seed = rand(j + 50);
    const y = (j - 4) * 0.183 + (seed - 0.5) * 0.043;
    const reach = Math.sqrt(1 - y * y);
    const left = parted(-reach, y), right = parted(reach, y);
    const split = loss + 0.25 * Math.max(left, right) >= 0.13 + 0.51 * seed;
    const width = (0.035 + rand(j + 18) * 0.064) * (1 - 0.32 * c.fracture);
    const base = -0.008 - r * (0.09 + 0.18 * seed + 0.14 * loss);
    const gap = Math.min(0.97, Math.sqrt(Math.max(0, (0.16 + loss * 0.68) ** 2 - y * y)));
    for (let side = -1; side <= (split ? 1 : -1); side += 2) {
      const recession = 0.23 * loss * (side < 0 ? left : right) + (spans ? 0.19 * c.fracture : 0);
      const end = split ? clamp(gap + recession + 0.26 * (rand(j * 9 + side) - 0.5), 0.04, reach) : -reach;
      if (reach - end < 0.055) continue;
      let last = -1;
      for (let k = 0; k <= 4; k++) {
        const t = k * 0.25, free = split ? t : 0;
        const x = side * (reach * (1 - t) + end * t);
        const v = y + 0.22 * (seed - 0.5) * Math.sin(t * Math.PI);
        const z = base - 0.006 * x * x + free * free * (0.005 + seed * 0.014);
        const w = width * (1 - free * 0.74);
        const layer = j === 3 && seed > 0.38 ? 5 : 4;
        const flex = spans && !split ? 1.44 * t * (1 - t) : free;
        const first = add(at(x, v - w, z), layer, flex, seed * 0.74);
        if (!k) spans?.push({ key: `band${j}`, seam: split ? 'band' : undefined, grain: seed,
          first, rows: 5, width: 3, side: split ? side : 0 });
        const ridge = spans ? Math.min(0.0047, w * r * (0.87 + 0.38 * seed)) : 0.0034;
        add(at(x - free * 0.04, v, z + ridge), layer, flex, seed);
        add(at(x, v + w, z), layer, flex, seed * 0.56);
        if (last !== -1) strip(last, first, 3);
        last = first;
      }
    }
  }
}

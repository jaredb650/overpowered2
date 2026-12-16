import { Vector3 as V, type Quaternion } from 'three';
import { Gore6 } from '../../core/gore6';
import { splitScores, type SectionCuts } from './cutField';
import { transferSet } from './plasticity';
import type { VolumeShape } from './volumeShape';

const chord = new V(), relative = new V(), previous = new V();
let set = new Float32Array(0);

/** Only extension and tangential slip can pull a cut apart. Compression
 * by itself never spends a ligament. Values are dimensionless strain. */
function opening(d: V, inverse: number): number {
  const along = d.dot(chord) * inverse;
  const shear2 = Math.max(0, d.lengthSq() - along * along);
  return Math.sqrt(0.35 * shear2 + (along > 0 ? along * along : 0)) * inverse;
}

/** Integrate the rising part of strain above yield in a common frame.
 * Sample both sides of the actual capped step. Unused velocity, a held
 * offset and unloading do no work. */
export function unloadEdges(s: VolumeShape, cut: SectionCuts, u: Float32Array, prior: Float32Array,
                            toUpper?: readonly Quaternion[], toLower?: readonly Quaternion[]): boolean {
  const { links, positions: p } = s;
  let changed = false, slipping = false;
  for (let j = 0; j < cut.edge.length; j++) {
    const lost = cut.edge[j];
    if (lost < 36 || lost === 255) continue;
    const a = links[j * 2], b = links[j * 2 + 1];
    if (!u[a + 3] || !u[b + 3]) continue;
    const bend = s.crossing[j];
    relative.fromArray(u, b);
    if (bend && toUpper) relative.applyQuaternion(toUpper[bend]);
    relative.x -= u[a]; relative.y -= u[a + 1]; relative.z -= u[a + 2];
    const x = (a >> 2) * 3, y = (b >> 2) * 3;
    chord.set(p[y] - p[x], p[y + 1] - p[x + 1], p[y + 2] - p[x + 2]);
    const length2 = Math.max(0.0004 * s.scale * s.scale, chord.lengthSq());
    const limit = 0.016 + 0.16 * (1 - lost / 255);
    if (relative.lengthSq() <= limit * limit * length2) continue;
    const inverse = 1 / Math.sqrt(length2);
    const strain = opening(relative, inverse);
    if (strain <= limit) continue;
    previous.fromArray(prior, b);
    if (bend && toUpper) previous.applyQuaternion(toUpper[bend]);
    previous.x -= prior[a]; previous.y -= prior[a + 1]; previous.z -= prior[a + 2];
    const last = opening(previous, inverse);
    const work = Math.min(65, Math.round(1500 * (strain - Math.max(last, limit))));
    if (work <= 0) continue;
    changed = true;
    const next = cut.edge[j] = Math.min(255, lost + work);
    if (next < 255 || !Gore6.plastic) continue;
    // Preserve part of the separation that actually occurred. Accumulate
    // first so a neighbouring edge sees exactly the same loaded state.
    if (!slipping) {
      if (set.length < u.length) set = new Float32Array(u.length);
      else set.fill(0, 0, u.length);
      slipping = true;
    }
    relative.multiplyScalar(0.14);
    set[a] -= relative.x; set[a + 1] -= relative.y; set[a + 2] -= relative.z;
    if (bend && toLower) relative.applyQuaternion(toLower[bend]);
    set[b] += relative.x; set[b + 1] += relative.y; set[b + 2] += relative.z;
  }
  if (slipping) for (let i = 0; i < u.length; i += 4) {
    if (set[i] || set[i + 1] || set[i + 2]) transferSet(cut, s.scale, u, i, set[i], set[i + 1], set[i + 2]);
  }
  if (!changed) return false;
  // The same support carries pressure for punctures and partial sweeps.
  // Once weakened, neighbouring cells must not retain a stronger bypass.
  for (let i = 0; i < cut.pressure.length; i++) {
    if (cut.pressure[i] === 255) continue;
    let loss = 0;
    for (let j = i * 12; j < i * 12 + 12; j++) loss += cut.edge[s.cellEdges[j]];
    cut.pressure[i] = Math.max(cut.pressure[i], Math.min(255, Math.round(loss / 4)));
  }
  return splitScores(s, cut);
}

// Each region completes its solve before the next one starts.
let prior = new Float32Array(0);
export function sampleEdges(u: Float32Array): Float32Array {
  if (prior.length < u.length) prior = new Float32Array(u.length);
  prior.set(u);
  return prior;
}

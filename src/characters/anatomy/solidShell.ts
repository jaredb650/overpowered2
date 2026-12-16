import { Vector3 as V } from 'three';
import type { DamageCell } from './damageMemory';
import { ALL_SECTORS, connectedLip, rimPhase, sampleRim, SECTORS } from './solidDamage';
import { SolidSkin } from './solidSkin';
import { CUBE } from './tetra';

export const SOLID_PART = 16;

/** Each original rail has three radial stations and a front and back.
 * key = 6 * rail + 2 * station + depth. Only supported points get vertex
 * IDs. Keep the keys separate so a refit never reassigns a moving point. */
export interface Shell {
  first: number;
  outer: number;
  inner: number;
  keys: Uint8Array;
  faces: Uint8Array;
  edges: Uint8Array;
  tets: Uint8Array;
}

export interface SolidFit extends Shell {
  rest: Float32Array;
  skin: SolidSkin;
}

const ids = new Uint8Array(SECTORS * 6);
const block = new Uint8Array(8);
const linked = new Uint8Array(SECTORS * 6);

/** Assemble face neighbours from the same cells the solver uses. Expose
 * the two triangles at a fracture and omit every buried interface. */
export function buildShell(outer: number, inner: number, first: number): Shell {
  inner = connectedLip(outer, inner);
  // Remove a diagonal-only attachment at a step in the fracture line.
  // Such an edge would have four incident surfaces and transmit load
  // between pieces which only touch along a corner of the cross-section.
  const next = (mask: number) => ((mask << 1) & ALL_SECTORS) | (mask >>> (SECTORS - 1));
  const prev = (mask: number) => (mask >>> 1) | ((mask & 1) << (SECTORS - 1));
  inner &= ~((next(outer & ~inner) | prev(outer & ~inner)) & ~outer);
  inner = connectedLip(outer, inner);
  const keys: number[] = [], faces: number[] = [], edges: number[] = [], tets: number[] = [];
  const id = (key: number) => {
    if (ids[key] === 255) ids[key] = keys.push(key) - 1;
    return ids[key];
  };
  const quad = (a: number, b: number, c: number, d: number) =>
    faces.push(block[a],block[b],block[c], block[a],block[c],block[d]);
  ids.fill(255);
  linked.fill(0);
  for (let i = 0; i < SECTORS; i++) for (let band = 0; band < 2; band++) {
    const mask = band ? inner : outer, bit = 1 << i;
    if (!(mask & bit)) continue;
    const j = (i + 1) % SECTORS;
    for (let k = 0; k < 8; k++) {
      block[k] = id(6 * (k & 1 ? j : i) + 2 * band + (k & 2) + (k >> 2));
    }
    // x advances around the rim, y points inwards and z into the body.
    quad(0,1,3,2);
    quad(4,6,7,5);
    if (!(next(mask) & bit)) quad(0,2,6,4);
    if (!(prev(mask) & bit)) quad(1,5,7,3);
    if (!band || !(outer & bit)) quad(0,4,5,1);
    if (band || !(inner & bit)) quad(2,3,7,6);
    for (let k = 0; k < 24; k++) tets.push(block[CUBE[k]]);
    for (let k = 0; k < 8; k++) for (let dir = 1; dir <= 4; dir <<= 1) {
      const n = block[k];
      if (k & dir || linked[n] & dir) continue;
      linked[n] |= dir;
      edges.push(n, block[k | dir]);
    }
  }
  return { first, outer, inner, keys: Uint8Array.from(keys), faces: Uint8Array.from(faces),
    edges: Uint8Array.from(edges), tets: Uint8Array.from(tets) };
}

const at = new V(), delta = new V(), radial = new V();
interface Opening { centre: V; outward: V; radius: number }

/** Roots come directly from the curved skin fit. End the solid where a
 * ray missed, a joint turned away or another mouth has eaten the lip. */
export function fitSolid<T extends { bind: V }>(m: Opening, cell: DamageCell, roots: readonly (T | null)[],
    first: number, distance: (p: V) => number, vertex: (r: T, p: V, profile: number, shade: number) => void,
    triangle: (a: number, b: number, c: number) => void): SolidFit | undefined {
  const { radius, centre, outward } = m;
  if (radius < 0.012 || !cell.surface) return;
  let anchors = 0;
  for (let i = 0; i < SECTORS; i++) {
    const root = roots[i];
    if (!root) continue;
    delta.subVectors(root.bind, centre);
    if (Math.abs(delta.dot(outward)) > radius * 0.61 + 0.004) continue;
    if (delta.projectOnPlane(outward).lengthSq() < (0.81 * radius) ** 2) continue;
    if (distance(at.lerpVectors(centre, root.bind, 0.76)) < -radius * 0.44) continue;
    anchors |= 1 << i;
  }
  let available = 0;
  for (let i = 0; i < SECTORS; i++) {
    const j = (i + 1) % SECTORS;
    if (!(anchors & (1 << i)) || !(anchors & (1 << j))) continue;
    if (roots[i]!.bind.distanceToSquared(roots[j]!.bind) > (radius * 0.72 + 0.006) ** 2) continue;
    at.lerpVectors(roots[i]!.bind, roots[j]!.bind, 0.5);
    if (distance(at) >= 0.0002) available |= 1 << i;
  }
  const outer = available & ~(cell.undercut ?? 0);
  if (!outer) return;
  const shell = buildShell(outer, available & ~(cell.chips ?? 0), first);
  const skin = new SolidSkin(shell.keys.length, shell.faces);
  const rest = new Float32Array(shell.keys.length * 3), material = new Float32Array(rest.length);
  const phase = rimPhase(cell.cx, cell.cy, cell.cz);
  const size = Math.min(radius, 0.047);
  for (let index = 0; index < shell.keys.length; index++) {
    const key = shell.keys[index];
    const i = Math.floor(key / 6), station = (key % 6) >> 1, back = key & 1;
    const root = roots[i]!;
    const seed = sampleRim(phase, 320 + i), f = sampleRim(phase, 360 + i);
    radial.subVectors(root.bind, centre).projectOnPlane(outward);
    const width = radial.length();
    radial.multiplyScalar(1 / width);
    const ridge = Math.min(radius * (0.78 + 0.105 * seed), width - size * 0.12);
    const tip = Math.min(ridge - size * 0.13, radius * (0.36 + 0.25*f + 0.11*(1 - cell.muscle)));
    const reach = station === 0 ? width : station === 1 ? ridge : tip;
    // Arch the exposed face above the old lining. The thinner free edge
    // turns down into the cavity. Keep both layers under the intact skin.
    const front = station === 0 ? -0.007 : station === 1 ? size * (0.16*seed - 0.063)
      : size * (0.21*seed - 0.28);
    const thick = size * (station === 1 ? 0.32 + 0.16*f : station === 0 ? 0.21 : 0.10 + 0.14*f);
    const drop = (1 - reach / width) * delta.subVectors(root.bind, centre).dot(outward);
    at.copy(root.bind).addScaledVector(radial, reach - width).addScaledVector(outward, front - drop - back*thick);
    at.toArray(rest, index*3);
    material[index*3] = station * 0.5;
    material[index*3+1] = (back ? 0.12 : 0.64) + f * 0.33;
  }
  const points = new Float32Array(3*skin.size), tones = new Float32Array(points.length);
  skin.project(rest, points);
  skin.project(material, tones);
  for (let i = 0; i < skin.size; i++) {
    const root = roots[Math.floor(shell.keys[skin.parent[i]] / 6)]!;
    vertex(root, at.fromArray(points, 3*i), tones[3*i], tones[3*i+1]);
  }
  const f = skin.triangles;
  for (let i = 0; i < f.length; i += 3) triangle(first + f[i], first + f[i+1], first + f[i+2]);
  return { ...shell, skin, rest };
}

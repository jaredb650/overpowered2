/** Rest geometry for attached wounds. Same tissue channels and paints as the head-chop execution. */
import * as THREE from 'three';
import { ROW } from '../characters/anatomy/teeth';
import { eyeGlobe } from './stumps/faceDent';
import { blob, BLOOD, fan, loft, noise, Paint, Soup, tissue, tube } from './stumps/kit';

const V = THREE.Vector3;

function rested(s: Soup): THREE.BufferGeometry {
  const g = s.geometry();
  g.setAttribute('aRest', g.getAttribute('position').clone());
  return g;
}

let globe: THREE.BufferGeometry | undefined;
export function eyeGeometry(): THREE.BufferGeometry {
  if (!globe) {
    const s = new Soup();
    eyeGlobe(s, new V(), new V(0, 0, 1), 0.013, 2);
    globe = rested(s);
  }
  return globe;
}

/** A loose mandible with the arch, two ascending branches and a full row of individual teeth.
 * Its origin is near the centre of the physics box. All archetypes scale this one mesh. */
let mandible: THREE.BufferGeometry | undefined;
export function jawGeometry(): THREE.BufferGeometry {
  if (mandible) return mandible;
  const s = new Soup();
  const arch = (a: number) => new V(0.046 * Math.sin(a), -0.018 + 0.007 * Math.abs(a), 0.044 - 0.08 * (1 - Math.cos(a)) / 0.83);
  const path = Array.from({ length: 21 }, (_, i) => arch((i - 10) * 0.14));
  tube(s, path, (_, t) => 0.011 + 0.004 * Math.sin(Math.PI * t),
    (p, o) => tissue.bone(o).blood(0.36 + 0.32 * Math.cos(p.x * 180), 0.45), { sides: 9, side: new V(0, 1, 0), squash: 0.58 });
  for (const side of [-1, 1]) {
    const end = arch(side * 1.4);
    tube(s, [end, end.clone().add(new V(side * 0.004, 0.026, 0.002)), end.clone().add(new V(side * 0.007, 0.052, -0.008))],
      (_, t) => 0.014 - t * 0.006, (_, o, i) => i > 1 ? tissue.sponge(o) : tissue.bone(o).blood(0.5),
      { sides: 8, side: new V(0, 0, 1), squash: 0.42 });
  }
  const gum = path.slice(3, 18).map(p => new V(p.x * 0.78, p.y + 0.012, p.z));
  tube(s, gum, () => 0.006, (_, o) => tissue.gum(o), { sides: 7 });
  const dental: number[] = new Array(s.pos.length / 3 * 2).fill(0);
  for (let i = 0; i < ROW; i++) {
    const p = gum[i]!.clone().lerp(gum[i + 1]!, 0.5);
    p.y += 0.007;
    const start = s.pos.length / 3;
    blob(s, 6, 4, (n, out) => out.set(n.x * 0.0042, n.y * 0.006, n.z * 0.0038).add(p),
      (_, o) => tissue.tooth(o).blood(i % 3 === 1 ? 0.23 : 0.04));
    for (let j = start; j < s.pos.length / 3; j++) dental.push(3 ** i, (p.y - 0.005 - s.pos[j * 3 + 1]!) * 0.58);
  }
  mandible = s.geometry();
  mandible.setAttribute('aDental', new THREE.Float32BufferAttribute(dental, 2));
  return mandible;
}

/** Vascular wall around the inside of an exit. Local +Z points out. The centre
 * stays open so the actual skull and moving head can be seen behind the chips. */
export function exitLining(radius: number, depth: number, phase: number): THREE.BufferGeometry {
  const s = new Soup();
  const layers = [1.02, 0.81, 0.69, 0.64, 0.60, 0.55];
  const ring = (a: number, i: number): THREE.Vector3 => {
    const jitter = 0.073 * Math.sin(5 * a + phase) + 0.042 * Math.sin(11 * a - phase) + 0.023 * Math.sin(17 * a + 2 * i);
    const r = radius * (layers[i]! + jitter);
    const inset = [0.48, 0.42, 0.48, 0.56, 0.64, 0.86][i]!;
    return new V(Math.cos(a) * r, Math.sin(a) * r, -depth * inset - radius * 0.048 * Math.cos(a * 7 + phase));
  };
  loft(s, layers.map((_, i) => Array.from({ length: 37 }, (_, j) => ring(j * Math.PI * 2 / 37, i))),
    (_, o, i, j) => {
      if (i === 2 || i === 4) return tissue.bone(o).stain(0.22 + 0.19 * Math.sin(j));
      if (i === 3) return tissue.sponge(o);
      return tissue.muscle(o, 0.53 + 0.38 * Math.cos(j * 2.2)).blood(0.4);
    });
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4 + phase;
    const start = ring(a, 2), tip = start.clone().multiplyScalar(0.68 + 0.14 * Math.sin(i * 3.7));
    tip.z = start.z + radius * (0.09 + 0.05 * Math.sin(a));
    const mid = start.clone().lerp(tip, 0.44);
    tube(s, [start, mid, tip], (_, t) => radius * (0.075 - t * 0.066),
      (_, o, k) => k === 0 ? tissue.sponge(o) : tissue.bone(o).stain(0.15), { sides: 4, squash: 0.48 });
  }
  return rested(s);
}

export const LINKS = 10, ROOTS = 3, SIDES = 16;

/** A soft ribbon built as a closed tube. Its second axis flattens the tongue. */
export function strandGeometry(tongue: boolean): THREE.BufferGeometry {
  const s = new Soup();
  const rings = Array.from({ length: ROOTS + LINKS + 1 }, (_, index) => {
    const i = index - ROOTS, t = Math.max(0, i / LINKS);
    const width = tongue ? 0.012 + 0.002 * Math.sin(Math.PI * t) : 0.004 - 0.0019 * t;
    const r = width * (i === LINKS ? 0.03 : i === LINKS - 1 ? 0.78 : i < 0 ? 1.2 : 1);
    return Array.from({ length: SIDES }, (_, j) => {
      const a = j * 2 * Math.PI / SIDES;
      const x = Math.cos(a);
      const z = Math.sin(a) * (tongue ? (0.50 - 0.16 * Math.exp(-x * x * 18)) : 1);
      return new V(x * r, i < 0 ? -i * 0.012 : -t * (tongue ? 0.038 : 0.063), z * r);
    });
  });
  loft(s, rings, (p, o, i, j) => tongue
    ? tissue.tongue(o, 0.47 + 0.3 * Math.cos(i + 0.6 * j)).shade(j === 4 || j === 12 ? 0.26 : 0.5)
      .blood(0.39 + Math.max(0, 0.22 + Math.min(p.y, 0) * 8), 0.76).stain(0.28 + 0.1 * Math.cos(j * 2.4 + i))
    : j % 4 === 0 ? tissue.vein(o) : tissue.cord(o).tint(BLOOD, 0.58).stain(0.58 + 0.25 * Math.cos(i + j)));
  const g = rested(s);
  (g.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  (g.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  return g;
}

/** Join the outside of a hood to the recessed sockets and dental arch. The inner loop
 * frames the existing teeth and the empty socket. Torn strands span individual folds. */
export function faceWall(eye: boolean, jaw: boolean, depth: number, scale: number): THREE.BufferGeometry {
  const s = new Soup();
  const sides = 40;
  const width = eye ? 0.032 : jaw ? 0.055 : 0.043;
  const height = eye ? 0.030 : jaw ? 0.046 : 0.037;
  const recess = eye ? 0.014 : jaw ? 0.036 : 0.02;
  const rings = Array.from({ length: 9 }, (_, i) => {
    // Roll the margin back under the skin. A broad recessed skirt closes oblique sight lines.
    const t = Math.max(0, i - 2) / 6;
    const roll = i === 0 ? 1.32 : i === 1 ? 1.13 : 1;
    const w = (width + ((eye ? 0.012 : 0.032) - width) * t) * roll;
    const h = (height + ((eye ? 0.011 : jaw ? 0.023 : 0.017) - height) * t) * roll;
    return Array.from({ length: sides }, (_, j) => {
      const a = j * Math.PI * 2 / sides;
      const k = 1 + 0.069 * Math.cos(5 * a + 3 * t) + 0.048 * Math.cos(13 * a + i * 0.54);
      const setback = (i === 0 ? 1 : i === 1 ? 0.38 : 0) * recess;
      const bend = (eye ? 0.006 : 0.012) * (1 - t) * Math.abs(Math.cos(a));
      const z = -depth * t - scale * (setback + bend + 0.003 * Math.sin(3 * a + i) + 0.002 * Math.sin(11 * a));
      return new V(Math.cos(a) * w * k * scale, Math.sin(a) * h * k * scale, z);
    });
  });
  const ids = loft(s, rings, (p, o, i, j) => {
    const mottling = noise(p.x * 180, p.y * 180, p.z * 180);
    if (i === 7 && eye && j % 5 !== 0) return tissue.bone(o).stain(0.53);
    if (!eye && i >= 7) return tissue.gum(o, 0.5).blood(0.55).shade(0.58);
    if (i === 3 && j % 7 < 2) return tissue.fat(o).blood(0.58).shade(0.6);
    return tissue.muscle(o, 0.48 + 0.4 * mottling).shade(0.65 + 0.26 * mottling)
      .stain(0.45 + 0.24 * mottling).blood(i >= 7 ? 0.65 : 0.22, 0.8);
  });
  const inner = ids[ids.length - 1]!;
  fan(s, inner, new V(0, 0, -depth - 0.034 * scale), tissue.blood(new Paint(), 1).shade(0.28));
  for (let j = 0; j < sides; j += 3) {
    const points = rings.slice(2, 8).map((ring, i) => {
      const p = ring[(j + Math.round(i * (0.6 + Math.sin(j)))) % sides]!.clone();
      p.x *= 0.94;
      p.y *= 0.95;
      return p;
    });
    tube(s, points, (_, t) => (0.0006 + 0.0009 * Math.abs(2 * t - 1)) * scale,
      (_, o, i) => (j % 2 ? tissue.vein(o) : tissue.cord(o)).blood(0.54, 0.78).stain(0.45 + 0.18 * Math.sin(j + i)), { sides: 5 });
  }
  return rested(s);
}

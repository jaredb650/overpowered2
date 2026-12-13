/** Holdfast's harbour control tower. Every gallery, lamp, conduit and aerial belongs to its
 * own structural bay. Parts of a facade cannot hang in the air after the bay gives way. */
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';
import { FACE, Geo } from '../../world/kit/geo';
import type { TowerBlock } from './flakTower';

const STEEL = [0.085, 0.116, 0.133] as const;
const GREEN = [0.045, 0.175, 0.17] as const;
const SAFETY = [0.93, 0.4, 0.046] as const;
const CHALK = [0.86, 0.81, 0.64] as const;
const DARK = [0.023, 0.028, 0.032] as const;
const HALF_PI = Math.PI * 0.5;
const FACEPLATE = FACE.pz | FACE.py | FACE.ny | FACE.px | FACE.nx;

function draw(g: Geo, material: THREE.Material, glow: THREE.Material): THREE.Group {
  const root = new THREE.Group();
  for (const b of g.buckets.values()) {
    const m = new THREE.BufferGeometry();
    const lit = b.mat === 'emissiveOrange';
    m.setAttribute('position', new THREE.BufferAttribute(b.p.slice(0, 3 * b.nv), 3));
    m.setAttribute('normal', new THREE.BufferAttribute(b.n.slice(0, 3 * b.nv), 3));
    const colour = new Float32Array(b.nv * 3);
    for (let i = 0; i < colour.length; i++) {
      colour[i] = b.c[Math.floor(i / 3) * 4 + i % 3]! * (lit ? 2.8 / 255 : 1 / 255);
    }
    m.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    m.setIndex(new THREE.BufferAttribute(new Uint16Array(b.idx.subarray(0, b.ni)), 1));
    const skin = new THREE.Mesh(m, lit ? glow : material);
    skin.name = lit ? 'Harbour lamps' : 'Salt-weathered concrete';
    skin.receiveShadow = !lit;
    root.add(skin);
  }
  return root;
}

function light(g: Geo, x: number, h: number, z: number, width: number, height: number, red = false): void {
  g.use('emissiveOrange').tint(1, red ? 0.025 : 0.46, red ? 0.01 : 0.095);
  g.box(x, h, z, width, height, 0.035, FACEPLATE);
  g.use('panel');
}

/** Tapered pilasters give the piers a battered foot and carry a projecting observation gallery. */
function buttress(g: Geo, x: number, h: number, width: number, foot: number, top: number): void {
  g.push(x, 0, 0);
  const r = width, l = -r;
  g.tint(0.33, 0.31, 0.27).quad(l, 0, foot, r, 0, foot, r, h, top, l, h, top);
  g.tint(0.21, 0.22, 0.21).quad(r, 0, foot, r, 0, -0.12, r, h, -0.12, r, h, top);
  g.quad(l, 0, -0.12, l, 0, foot, l, h, top, l, h, -0.12);
  g.tint(...STEEL).bevel(0, h - 0.21, top * 0.5, r + 0.09, 0.21, top * 0.5 + 0.15, 0.05);
  g.tint(0.14).box(0, 0.25, foot * 0.5, r + 0.075, 0.25, foot * 0.5 + 0.045);
  g.pop();
}

function gantry(g: Geo, w: number, height: number): void {
  g.tint(...STEEL).box(0, height - 0.1, 0.45, w, 0.1, 0.55);
  g.tint(...SAFETY).box(0, height - 0.06, 1.02, w, 0.055, 0.04, FACEPLATE);
  for (const y of [0.5, 1.04]) g.box(0, height + y, 0.94, w, 0.034, 0.034);
  for (let i = -2; i <= 2; i++) {
    const x = i * (w - 0.12) / 2;
    g.box(x, height + 0.52, 0.94, 0.038, 0.53, 0.038);
    if (Math.abs(i) === 1) g.tint(...STEEL).cyl(x, height - 1.06, 0.05, x, height - 0.16, 0.95, 0.076, 0.076, 6);
    g.tint(...SAFETY);
  }
}

function serial(g: Geo, at: number): void {
  // Painted berth number and the diagonal dock pennant. Flat pigment, no atlas.
  g.push(0, at, 0.17);
  g.tint(...GREEN).bevel(0, 0, -0.08, 1.91, 1.86, 0.092, 0.075);
  g.tint(...CHALK);
  for (const x of [-1.35, -0.39]) g.box(x, 0, 0.02, 0.15, 1.04, 0.01, FACE.pz);
  for (const y of [-1.12, 1.12]) g.box(-0.87, y, 0.02, 0.62, 0.15, 0.01, FACE.pz);
  g.box(0.88, 1.12, 0.02, 0.68, 0.15, 0.01, FACE.pz);
  g.quad(0.23, -1.27, 0.032, 0.61, -1.27, 0.032, 1.54, 0.98, 0.032, 1.15, 0.98, 0.032);
  g.tint(...SAFETY).quad(-1.9, -1.77, 0.035, 0.64, -1.77, 0.035, 0.8, -1.52, 0.035, -1.9, -1.52, 0.035);
  g.pop();
}

function facade(g: Geo, w: number, y0: number, height: number, middle: boolean, seed: number): void {
  const rng = mulberry32(seed);
  const top = y0 + height;
  // Split cast lifts, formwork tie holes, runoff stains under the cap.
  for (let y = 1.28; y < height; y += 1.58) {
    g.tint(0.135, 0.13, 0.125).box(0, y, 0.004, w - 0.11, 0.015, 0.018, FACEPLATE);
    for (const s of [-1, 1]) g.box(s * (w - 0.77), y - 0.16, 0.012, 0.043, 0.043, 0.016, FACE.pz);
  }
  for (let i = 0; i < 18; i++) {
    const x = (rng() * 2 - 1) * (w - 0.18), d = 0.02 + rng() * 0.13;
    const y = height - 0.22 - rng() * 0.16;
    g.tint(0.19 + rng() * 0.05, 0.17, 0.128).tri(x, y, 0.01, x - d, y, 0.01, x, y - rng() * 2.9, 0.01);
  }
  if (y0 === 0) {
    g.tint(...GREEN).box(0, 1.3, 0, w, 1.3, 0.045, FACEPLATE);
    g.tint(...SAFETY).box(0, 2.59, 0.035, w, 0.073, 0.055, FACEPLATE);
    if (middle) {
      g.tint(...DARK).box(0, 1.93, 0.12, 1.78, 1.93, 0.09, FACEPLATE);
      for (let h = 0.18; h < 3.65; h += 0.24) g.tint(0.1, 0.14, 0.15).box(0, h, 0.23, 1.59, 0.101, 0.042, FACEPLATE);
      g.tint(...SAFETY).box(0, 3.9, 0.26, 1.86, 0.13, 0.32, FACEPLATE);
      light(g, 0, 4.24, 0.22, 0.66, 0.066);
    }
  }
  if (top >= 8 && y0 < 8) gantry(g, w, 7.92 - y0);
  if (middle) {
    if (top === 11) {
      // Cast ventilation ring above the service shutter.
      g.push(0, 5.98, 0);
      g.tint(...STEEL).cyl(0, 0, 0, 0, 0, 0.24, 1.51, 1.46, 24, false, true);
      g.tint(...DARK).cyl(0, 0, 0.23, 0, 0, 0.26, 1.29, 1.29, 24, false, true);
      for (let i = 0; i < 8; i++) {
        g.push(0, 0, 0.33, 0, i * Math.PI / 4);
        g.tint(0.22, 0.27, 0.26).quad(0.12, 0, 0, 1.15, -0.2, 0.055, 1.21, 0.23, -0.02, 0.22, 0.13, -0.05);
        g.pop();
      }
      g.tint(...SAFETY).cyl(0, 0, 0.26, 0, 0, 0.52, 0.31, 0.26, 12, false, true);
      for (let i = -5; i <= 5; i++) {
        const y = i * 0.235;
        g.tint(...STEEL).box(0, y, 0.56, Math.sqrt(1.32 ** 2 - y * y), 0.023, 0.03);
      }
      g.pop();
    }
    if (y0 === 8 || y0 === 11) serial(g, 13.43 - y0);
    if (y0 !== 11 && y0 !== 16) return;
  } else {
    for (const s of [-1, 1]) {
      buttress(g, s * (w - 0.43), height, 0.29, y0 === 0 ? 0.82 : 0.38, top === 22 ? 0.79 : 0.38);
    }
    if (top <= 16) {
      const y = height * 0.62;
      g.tint(...DARK).bevel(0, y, 0.08, w - 1.08, 1.07, 0.12, 0.065);
      for (let j = -4; j <= 4; j++) {
        g.push(0, y + j * 0.2, 0.21, 0, 0, -0.38);
        g.tint(...STEEL).box(0, 0, 0, w - 1.17, 0.073, 0.095);
        g.pop();
      }
      for (const sign of [-1, 1]) {
        const x = sign * (w - 0.96);
        g.tint(0.33, 0.17, 0.076).cyl(x, 0.12, 0.26, x, height, 0.26, 0.11, 0.11, 8);
        for (let j = 0.85; j < height; j += 2.7) g.tint(...STEEL).cyl(x, j, 0.26, x, j + 0.14, 0.26, 0.155, 0.155, 8);
      }
      g.tint(...CHALK).box(0, y - 1.22, 0.17, w - 1.15, 0.057, 0.17);
      return;
    }
  }
  // The warm harbour gallery is continuous across the eastern, western and southern sides.
  const y = 19 - y0;
  gantry(g, w, y - 1.8);
  g.tint(...STEEL).bevel(0, y, 0.19, w - 0.23, 1.06, 0.22, 0.11);
  g.tint(...GREEN).box(0, y + 1.16, 0.38, w, 0.17, 0.71);
  for (let i = 0; i < 6; i++) {
    const u = (i - 2.5) * (w - 0.37) / 3;
    const span = (w - 0.37) / 6 - 0.06;
    g.tint(...DARK).box(u, y, 0.426, span + 0.03, 0.78, 0.035);
    if (rng() < 0.62) light(g, u, y, 0.47, span, 0.51 + rng() * 0.19);
    else g.tint(0.077, 0.15, 0.18).box(u, y, 0.468, span, 0.63, 0.026);
    g.tint(...STEEL).box(u, y + 0.25, 0.53, span, 0.045, 0.032);
  }
}

function crown(g: Geo, middle: THREE.Vector3, half: THREE.Vector3): void {
  const x = Math.sign(middle.x), z = Math.sign(middle.z), y = half.y;
  for (const face of [0, 1]) {
    g.push(face ? x * half.x : 0, y, face ? 0 : z * half.z, face ? x * HALF_PI : z > 0 ? 0 : Math.PI);
    const w = face ? half.z : half.x;
    g.tint(...GREEN).box(0, -0.91, 0, w, 0.64, 0.16);
    g.tint(...STEEL).bevel(0, -0.07, 0, w, 0.21, 0.42, 0.084);
    g.tint(...SAFETY).box(0, -0.52, 0.18, w, 0.075, 0.065);
    for (let i = -3; i <= 3; i++) {
      const dx = i * w / 3.5;
      g.tint(0.24).bevel(dx, 0.45, -0.19, w / 7 - 0.042, 0.51, 0.25, 0.06);
      g.tint(...STEEL).box(dx, -1.1, 0.175, 0.11, 0.47, 0.09);
      if (i === 0) light(g, dx, 0.43, 0.105, 0.32, 0.096, true);
    }
    g.pop();
  }
  if (z > 0) return;
  // Two mismatched tide station masts and an elevated warning lantern.
  g.push(-x * (half.x - 1.12), y, 0);
  const h = x > 0 ? 5.1 : 7.6;
  for (const s of [-1, 1]) {
    g.tint(...STEEL).cyl(s * 0.74, 0, 0, 0, h * 0.56, 0, 0.105, 0.064, 7);
    for (const hh of [h * 0.58, h * 0.77]) g.cyl(0, hh, 0, 0, hh, s * 0.85, 0.046, 0.046, 6);
  }
  g.tint(...CHALK).cyl(0, 0, 0, 0, h, 0, 0.16, 0.055, 8);
  for (let m = 0.3; m < h; m += 1.22) g.tint(0.6, 0.06, 0.024).cyl(0, m, 0, 0, m + 0.48, 0, 0.17 - m * 0.1 / h, 0.155 - m * 0.1 / h, 8);
  g.tint(...DARK).cyl(0, h - 0.2, 0, 0, h, 0.24, 0.21, 8);
  g.use('emissiveOrange').tint(1, 0.015, 0.008).cyl(0, h, 0, 0, h + 0.28, 0, 0.18, 0.14, 8, true, true);
  g.pop();
}

export function portTowerBay(
  tier: TowerBlock['tier'], center: THREE.Vector3, half: THREE.Vector3, solid: THREE.Material, glow: THREE.Material,
): THREE.Group {
  const g = new Geo();
  g.setChunkBounds(-20, 100);
  const h = half.y, floor = center.y - h;
  const seed = Math.round(center.x * 93 + center.y * 141 + center.z * 563);
  const shade = 0.245 + mulberry32(seed)() * 0.065;
  g.use('panel').tint(shade * 1.04, shade, shade * 0.85).bevel(0, 0, 0, half.x, h, half.z, 0.095);
  if (tier === 'roof') crown(g, center, half);
  else {
    for (const side of [-1, 1]) {
      if (Math.abs(center.x + half.x * side) === 8) {
        g.push(half.x * side, -h, 0, HALF_PI * side);
        facade(g, half.z, floor, h * 2, center.z === 0, seed);
        g.pop();
      }
      if (Math.abs(center.z + half.z * side) === 7) {
        g.push(0, -h, half.z * side, side > 0 ? 0 : Math.PI);
        facade(g, half.x, floor, h * 2, center.x === 0, seed + 27);
        g.pop();
      }
    }
  }
  return draw(g, solid, glow);
}

/** A low rubble windrow, crumpled railings and buried inspection ladders. The same
 * silhouette is present on a checkpoint load with the tower already razed. */
export function portTowerRuin(halfX: number, halfZ: number, solid: THREE.Material): THREE.Group {
  const g = new Geo().use('panel');
  g.setChunkBounds(-20, 100);
  const rng = mulberry32(275014);
  const stone = (x: number, y: number, z: number, r: number, h: number, shape: number) => {
    const count = 5 + Math.floor(4 * rng());
    const lower: [number, number, number][] = [], upper: [number, number, number][] = [];
    const offset = rng() * 5;
    for (let j = 0; j < count; j++) {
      const a = (j + rng() * 0.35) * 2 * Math.PI / count + offset;
      const radius = r * (0.72 + rng() * 0.38);
      const u = Math.cos(a) * radius, v = -Math.sin(a) * radius * shape;
      const bevel = 0.39 + rng() * 0.57;
      lower.push([x + u, y - 0.14, z + v]);
      upper.push([x + u * bevel, y + h * (0.31 + rng() * 0.63), z + v * bevel]);
    }
    const tint = 0.08 + rng() * 0.18;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      g.tint(tint, tint * 0.95, tint * 0.84).tri(...lower[i]!, ...lower[j]!, ...upper[i]!);
      g.tint(tint * 0.7).tri(...upper[i]!, ...lower[j]!, ...upper[j]!);
      g.tint(tint * 1.32, tint * 1.24, tint).tri(...upper[i]!, ...upper[j]!, x, y + h, z);
    }
  };
  stone(0, 0, 0, halfX, 0.68, halfZ / halfX);
  for (let i = 0; i < 116; i++) {
    const radius = Math.sqrt(rng()), a = i * 2.399;
    const x = halfX * Math.cos(a) * radius, z = halfZ * Math.sin(a) * radius;
    const r = (0.24 + rng() * 1.72) * (1.25 - 0.53 * radius);
    stone(x, 0.47 * (1 - radius), z, r, (0.24 + rng() * 0.45) * (1.01 - 0.43 * radius), 0.48 + rng() * 0.64);
    if (i % 6) continue;
    g.push(x, 0.33 * (1 - radius), z, a);
    for (const u of [-0.2, 0, 0.19]) {
      const v = 0.39 + rng() * 0.17;
      g.tint(0.085, 0.065, 0.061).cyl(u, 0, 0, u, v, 0, 0.023, 0.026, 5);
      g.cyl(u, v, 0, u + rng() * 0.14, v + 0.12 + rng() * 0.15, 0.3 + rng() * 0.3, 0.026, 0.018, 5);
    }
    g.pop();
  }
  for (let i = 0; i < 5; i++) {
    g.push((rng() - 0.5) * 11, 0.54, (rng() - 0.5) * 9, i * 1.8, 0.18, -0.26);
    for (const z of [-0.34, 0.34]) g.tint(i % 2 ? SAFETY[0] : 0.12, 0.24, 0.056).cyl(-1.19, 0, z, 1.24, 0.31, z, 0.046, 0.035, 7);
    for (let i = 0; i < 7; i++) g.tint(...STEEL).cyl(-1.1 + i * 0.35, i * 0.047, -0.36, -1.1 + i * 0.35, i * 0.047, 0.36, 0.034, 0.034, 6);
    g.pop();
  }
  return draw(g, solid, solid);
}

/** Holdfast's fitted interiors and raised service decks. Fixtures share the owning
 * structural node, so fittings never remain hovering after that node detaches. */
import * as THREE from 'three';
import type { StructuralClusterSpec as Cluster, StructuralNodeSpec as Part, Vec3Like } from '../../destruction';
import { FACE, Geo } from '../../kit/geo';
import type { Rgb, Vec } from './plan';

/** Convert one skin without a permanent scene object. Keep the whole part in one local panel bucket. */
export function skin(draw: (geo: Geo) => void): THREE.BufferGeometry {
  const geo = new Geo();
  geo.setChunkBounds(-20, 100);
  draw(geo.use('panel'));
  const [b] = geo.buckets.values();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.p.slice(0, 3 * b.nv), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(b.n.slice(0, 3 * b.nv), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(b.uv.slice(0, 2 * b.nv), 2));
  g.setAttribute('color', new THREE.BufferAttribute(b.c.slice(0, 4 * b.nv), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(b.idx.subarray(0, b.ni)), 1));
  return g;
}

const RED: Rgb = [0.92, 0.035, 0.018], IVORY: Rgb = [1, 0.87, 0.57], IRON: Rgb = [0.13, 0.16, 0.18];
const OCHRE: Rgb = [1, 0.49, 0.061], OIL: Rgb = [0.08, 0.28, 0.29];
const xyz = (p: Vec3Like): Vec => p instanceof THREE.Vector3 ? [p.x, p.y, p.z] : p;

/** A flammable-material lozenge on either side of the drum. */
function badge(g: Geo, radius: number, y: number): void {
  const s = radius * 0.43;
  for (const side of [0, Math.PI]) {
    g.push(0, y, 0, side);
    const d = radius + 0.004;
    g.tint(...IVORY).quad(-s, 0, d, 0, -s, d, s, 0, d, 0, s, d);
    g.tint(0.04, 0.019, 0.013);
    // Three overlapping tongues and a line underneath.
    for (let i = -1; i <= 1; ++i) {
      const x = i * 0.16 * s;
      g.tri(x - s * 0.17, -0.27 * s, d + 0.002, x + s * 0.22, -0.27 * s, d + 0.002,
        x + i * 0.16 * s, (i === 0 ? 0.59 : i < 0 ? 0.22 : 0.14) * s, d + 0.002);
    }
    g.quadRect(-0.4 * s, -0.415 * s, d + 0.002, 0.4 * s, -0.34 * s, 0, 0, 1, 1);
    g.pop();
  }
}

/** Rolled lips, reinforcing hoops, faded cream band and two recessed bungs. */
export function drum(g: Geo, r: number, h: number): void {
  const y = h * 0.5, seg = 16;
  g.tint(...RED).cyl(0, -y, 0, 0, y - 0.025, 0, r, r, seg);
  for (const fraction of [-0.95, -0.43, 0.43, 0.95]) {
    const a = y * fraction, lip = Math.abs(fraction) > 0.8;
    g.tint(...(lip ? IRON : [0.67, 0.023, 0.013] as const));
    g.lathe([r, a - 0.046 * y, r * 1.044, a - 0.025 * y, r * 1.044, a + 0.025 * y, r - 0.01, a + 0.05 * y], 0, 0, 0, seg);
  }
  g.tint(...IVORY).lathe([r + 0.005, y * 0.54, r + 0.005, y * 0.79], 0, 0, 0, seg);
  for (const side of [-1, 1]) {
    const x = r * 0.61 * side, rad = r * (side > 0 ? 0.145 : 0.091);
    g.tint(...IRON).cyl(x, y - 0.027, 0, x, y, 0, rad, rad, 8);
    g.tint(0.45).cyl(x, y, 0, x, y + 0.009, 0, rad * 0.72, rad * 0.72, 6);
  }
  badge(g, r, 0);
}

/** The twin cylinders, skid, pressure dial and short pipe returns detach together. */
function receiver(g: Geo, r: number, h: number, tint: Rgb): void {
  const bottom = -h, top = h - 0.14;
  g.tint(...tint).lathe([0.001, bottom, r * 0.84, bottom, r, bottom + r * 0.22,
    r, top - r * 0.57, 0.94 * r, top - r * 0.35, 0.72 * r, top - r * 0.17,
    0.38 * r, top, 0.001, top], 0, 0, 0, 18, true);
  for (const d of [-0.77, 0.55]) {
    const level = d * h;
    g.tint(...IRON).lathe([r, level - 0.064, r + 0.028, level - 0.045, r + 0.028, level + 0.045, r, level + 0.064], 0, 0, 0, 18);
  }
  g.tint(...IVORY).lathe([r + 0.004, -0.68 * h, r + 0.004, -0.49 * h], 0, 0, 0, 18);
  g.tint(...IRON).cyl(0, top - 0.05, 0, 0, top + 0.1, 0, r * 0.24, r * 0.23, 8);
  g.tint(...OCHRE).cyl(-0.6 * r, top + 0.1, 0, 0.6 * r, top + 0.1, 0, 0.032, 0.032, 8);
  badge(g, r, -0.05);
}

function volatile(g: Geo, n: Part): void {
  const [w, h, d] = xyz(n.half);
  if (n.id.startsWith('boiler')) {
    receiver(g, w * 0.85, h, RED);
    for (const side of [-1, 1]) {
      const x = side * w * 0.82;
      g.tint(0.81, 0.33, 0.12).cyl(x, -h, 0.51, x, h * 0.8, 0.51, 0.095, 0.095, 8);
      g.cyl(x, h * 0.8, 0.51, x * 0.65, h * 0.8, 0.18, 0.095, 0.095, 8);
      for (const y of [-1.45, 0.12, 1.32]) g.tint(...IRON).cyl(x, y, 0.51, x, y + 0.11, 0.51, 0.138, 0.138, 8);
    }
    g.tint(...IRON).cyl(0, 0.68, 0.78, 0, 0.68, 1.04, 0.23, 0.23, 16);
    g.tint(...IVORY).cyl(0, 0.68, 1.04, 0, 0.68, 1.06, 0.19, 0.19, 16);
    g.push(0, 0.68, 1.066, 0, 0.71);
    g.tint(...IRON).box(0.042, 0, 0, 0.106, 0.013, 0.008);
    g.pop();
  } else if (n.id === 'munitions_core' || n.id === 'gen_hazard') {
    for (const s of [-1, 1]) {
      g.tint(...IRON).box(s * 0.64, -h + 0.05, 0, 0.083, 0.05, d);
      g.tint(0.26).box(0, -h + 0.136, s * 0.52, w, 0.042, 0.124);
      g.push(s * w * 0.49, 0.09, 0.145, -s * 0.23);
      receiver(g, w * 0.442, h - 0.09, s > 0 ? RED : [0.71, 0.053, 0.021]);
      g.pop();
      g.tint(...IRON).box(s * (w - 0.039), 0, -0.52, 0.039, h * 0.91, 0.043);
    }
    for (const y of [-0.22, h * 0.67]) g.tint(...OCHRE).box(0, y, -0.52, w, 0.053, 0.047);
    g.tint(0.54, 0.32, 0.14).cyl(-0.44, h - 0.08, 0.145, 0.44, h - 0.08, 0.145, 0.034, 0.034, 8);
  } else {
    drum(g, Math.min(w * 0.92, d * 0.92, 0.8 * h), 2 * h);
  }
}

/** Alternating courses of pinched canvas sacks. A seam runs across each
 * bag's widest part and every other course wraps around the end of the row. */
export function bags(g: Geo, w: number, h: number, d: number): void {
  const turn = d > w, length = Math.max(w, d), depth = Math.min(w, d);
  g.push(0, 0, 0, turn ? Math.PI / 2 : 0);
  const rows = Math.max(2, Math.round(h / 0.135)), rise = h / rows;
  for (let j = 0; j < rows; j++) {
    const count = Math.max(2, Math.round(length / 0.54)) + j % 2, l = length / count;
    for (let i = 0; i < count; i++) {
      const k = Math.sin(31 * j + i * 13);
      g.push((2 * i + 1) * l - length, (2 * j + 1) * rise - h, k * 0.035, k * 0.082, k * 0.037);
      const c = 0.61 + k * 0.098;
      g.tint(c, c * 0.82, c * 0.54).bevel(0, 0, 0, l + 0.013, rise + 0.006, depth - 0.019, rise * 0.8);
      g.tint(c * 0.71, c * 0.59, c * 0.4);
      for (const s of [-1, 1]) {
        g.box(0, 0.002, s * (depth - 0.021), l - rise * 0.62, 0.011, 0.012, FACE.sides);
        g.box(s * (l * 0.46), 0.018, 0, 0.018, rise * 0.83, depth - 0.013, FACE.sides);
      }
      g.pop();
    }
  }
  g.pop();
}

/** Retain a continuous walkable ramp for the feet. The folded tread pans
 * are level in the world, counter-rotated from the carrier's incline. */
function treads(g: Geo, x: number, y: number, z: number, roll: number): void {
  const count = Math.ceil(2 * x * Math.sin(roll) / 0.19);
  const stride = 2 * x / count, run = stride * Math.cos(roll), rise = stride * Math.sin(roll);
  for (let j = 0; j < count; j++) {
    g.push(-x + (j + 0.5) * stride, y, 0, 0, -roll);
    g.tint(0.35, 0.43, 0.46).box(0, -0.019, 0, run / 2, 0.028, z - 0.045);
    g.tint(...IRON).box(-run / 2, -rise / 2, 0, 0.014, rise / 2, z - 0.05);
    g.tint(...OCHRE).box(-run / 2 + 0.024, 0.006, 0, 0.026, 0.008, z - 0.058);
    for (const t of [-0.11, 0.21]) g.tint(...IRON).box(t * run, 0.011, 0, 0.008, 0.003, z - 0.075);
    g.pop();
  }
  for (const s of [-1, 1]) {
    g.tint(...OIL).box(0, -0.008, s * (z - 0.04), x, y * 0.79, 0.044);
    g.tint(0.39, 0.41, 0.42).box(0, -y * 0.8, s * (z - 0.036), x, 0.028, 0.062);
    for (let j = 1; j < count; j += 3) {
      const u = -x + j * stride;
      g.tint(...IVORY).cyl(u, 0, s * (z - 0.02), u, 0, s * (z + 0.023), 0.034, 0.034, 6);
    }
  }
}

function catwalk(g: Geo, x: number, y: number, z: number): void {
  g.tint(0.27, 0.32, 0.34).box(0, 0.62 * y, 0, x, 0.38 * y, z);
  const pieces = Math.ceil(x / 0.72);
  for (let j = 0; j < pieces; j++) {
    const u = ((2 * j + 1) / pieces - 1) * x;
    g.tint(j % 2 ? 0.46 : 0.38).box(u, y, 0, x / pieces - 0.014, 0.007, z - 0.09, FACE.py);
    g.tint(...IRON).box(u, -y * 0.26, 0, 0.051, y * 0.6, z - 0.04);
  }
  for (const s of [-1, 1]) {
    g.tint(...OIL).box(0, -y * 0.3, s * (z - 0.07), x, 0.63 * y, 0.041);
    for (const dy of [-0.87, 0.21]) g.tint(0.21, 0.25, 0.26).box(0, y * dy, s * (z - 0.079), x, 0.027, 0.087);
    g.tint(...OCHRE).box(0, y * 0.72, s * (z - 0.043), x, y * 0.28, 0.062);
    g.tint(...IRON).box(s * (x - 0.05), -y * 0.35, 0, 0.054, 0.65 * y, z);
    for (let u = -x + 0.37; u < x; u += 0.82) {
      g.tint(0.53).cyl(u, -y * 0.27, s * (z - 0.06), u, -y * 0.27, s * z, 0.035, 0.035, 6);
    }
  }
}

function stanchion(g: Geo, x: number, y: number, z: number): void {
  // Recessed steel web with two bolted gussets and a battered concrete shoe.
  g.tint(0.21, 0.26, 0.27).box(0, 0, 0, x * 0.66, y, z - 0.068);
  g.tint(0.38, 0.45, 0.46).box(0, y - 0.086, 0, x + 0.024, 0.086, z);
  g.tint(0.43, 0.43, 0.38).bevel(0, 0.155 - y, 0, x + 0.04, 0.155, z + 0.016, 0.044);
  for (const s of [-1, 1]) {
    g.tint(...OIL).box(0, 0.124, s * (z - 0.055), x, y - 0.124, 0.056);
    g.tint(...OCHRE).box(0, y * 0.36, s * (z - 0.045), x + 0.012, 0.099, 0.062);
    for (const u of [-1, 1]) {
      g.tint(0.68).cyl(u * x * 0.66, -y + 0.42, s * (z - 0.01), u * x * 0.66, -y + 0.42, s * (z + 0.03), 0.037, 0.037, 6);
    }
    if (z > 0.75) {
      for (const u of [-1, 1]) {
        g.tint(0.46, 0.5, 0.48).cyl(s * x * 0.8, -y + 0.31, u * (z - 0.13), s * x * 0.8, y - 0.17, -u * (z - 0.13), 0.069, 0.069, 5);
      }
    }
  }
}

/** A bunk against one side, a bank of vented lockers against the other.
 * Each piece is a separate breakable and leaves the central lane clear. */
function barracks(c: Cluster): void {
  const front = c.nodes.find(n => n.id === 'lintel_front')!;
  const [x, y, z] = xyz(front.pos), yaw = front.yaw ?? 0;
  const pos = (u: number, h: number, v: number): Vec =>
    [x + u * Math.cos(yaw) + v * Math.sin(yaw), y + h, z + v * Math.cos(yaw) - u * Math.sin(yaw)];
  const props = { kind: 'wall', tier: 0, mat: 'paintWhite', supportRole: 'infill', materialClass: 'metal', yaw } as const;
  front.geometry = () => skin(g => {
    g.tint(0.25).box(0, 0, 0, 4.5, 0.4, 0.26);
    for (let i = -3; i <= 3; i++) {
      g.tint(...OIL).box(0, i * 0.108, 0.281, 4.48, 0.046, 0.032);
      g.tint(0.36).box(0, i * 0.108 + 0.034, 0.306, 4.48, 0.011, 0.019);
    }
    for (const side of [-1, 1]) {
      g.tint(...IRON).box(side * 4.41, 0, 0.3, 0.093, 0.398, 0.058);
      g.tint(...OCHRE).box(side * 4.412, -0.11, 0.36, 0.095, 0.074, 0.012);
    }
  });
  front.mat = 'paintWhite';
  c.nodes = [...c.nodes, {
    ...props, id: 'bunk', hp: 65, anchored: true, navBlock: true,
    pos: pos(3.87, -2.47, -3.91), half: [0.59, 0.93, 1.15],
    geometry: () => skin(g => {
      for (const side of [-1, 1]) for (const end of [-1, 1]) {
        g.tint(...OIL).cyl(0.54 * side, -0.93, end * 1.09, 0.54 * side, 0.93, end * 1.09, 0.045, 0.045, 6);
      }
      for (const h of [-0.52, 0.52]) {
        g.tint(...OIL).box(0, h, 0, 0.59, 0.055, 1.14);
        g.tint(0.63, 0.61, 0.52).bevel(0, h + 0.153, 0, 0.538, 0.098, 1.05, 0.048);
        g.tint(...IVORY).bevel(0, h + 0.296, -0.798, 0.38, 0.066, 0.177, 0.061);
        g.tint(h > 0 ? 0.18 : 0.41, 0.31, 0.27).bevel(0, h + 0.214, 0.35, 0.561, 0.088, 0.65, 0.056);
        g.tint(...OCHRE).box(0, h + 0.305, 0, 0.54, 0.006, 0.033, FACE.py);
      }
    }),
  }, {
    ...props, id: 'lockers', hp: 100, anchored: true, navBlock: true,
    pos: pos(-3.83, -2.43, -4.1), half: [0.45, 0.97, 1.13],
    geometry: () => skin(g => {
      g.tint(...IRON).box(-0.026, 0, 0, 0.409, 0.97, 1.13);
      for (let i = -1; i <= 1; i++) {
        const u = i * 0.743;
        g.tint(i ? 0.21 : 0.32, 0.4, 0.41).bevel(0.403, 0, u, 0.031, 0.92, 0.361, 0.024);
        g.tint(...IRON);
        for (let j = 0; j < 4; j++) g.box(0.438, 0.52 + j * 0.071, u, 0.01, 0.018, 0.206);
        g.box(0.454, 0.06, u - 0.262, 0.031, 0.136, 0.036);
        g.tint(...IVORY).box(0.44, 0.344, u, 0.009, 0.044, 0.13);
      }
    }),
  }, {
    ...props, id: 'bunk.light', anchored: false, hp: 8, supports: ['lintel_front'],
    mat: 'emissiveDim', structuralMaterial: 'glass', pos: pos(0, -0.13, -0.328), half: [1.4, 0.063, 0.065],
  }];
}

export function fitHardware(c: Cluster): void {
  if (c.kind === 'barracks') barracks(c);
  const raised = ['emplacementPlatform', 'wallGunPad', 'watchtower', 'firingStep', 'catwalk'].includes(c.kind);
  for (const n of c.nodes) {
    if (n.geometry) continue;
    const [x, y, z] = xyz(n.half);
    if (n.kind === 'hazard') {
      n.mat = 'paintWhite';
      n.materialClass = 'metal';
      n.geometry = () => skin(g => volatile(g, n));
    } else if (n.id === 'stair' && n.roll && (raised || c.kind === 'shantyHouse')) {
      n.mat = 'paintWhite';
      n.materialClass = 'metal';
      n.geometry = () => skin(g => treads(g, x, y, z, n.roll!));
      n.breakup = 'sheet';
    } else if ((raised && (n.id.startsWith('cheek_') || n.id.startsWith('parapet'))) ||
      n.id === 'sandbag_front' || (c.kind === 'pillbox' && n.kind === 'wall')) {
      n.mat = 'paintWhite';
      n.materialClass = 'stone';
      n.geometry = () => skin(g => bags(g, x, y, z));
    } else if (raised && n.id.startsWith('deck')) {
      n.mat = 'paintWhite';
      n.materialClass = 'metal';
      n.geometry = () => skin(g => catwalk(g, x, y, z));
      n.breakup = 'sheet';
    } else if (raised && n.kind === 'column' && !n.id.startsWith('post.')) {
      n.mat = 'paintWhite';
      n.materialClass = 'metal';
      n.geometry = () => skin(g => stanchion(g, x, y, z));
    }
  }
}

import * as THREE from 'three';
import type { ModelBuilder, Placement } from '../../progression/modelkit';
import { BRASS, DARK, GUNMETAL, IRON, OBSIDIAN, PLATE, STEEL } from './shared';

// Armour lofted from nose to tail. Each section is a clipped rectangle in the XY plane.
// Offset its centre as well as changing its dimensions for compound slopes and swept plates.
type Section = [z: number, width: number, height: number, y?: number, x?: number];
export function shell(b: ModelBuilder, color: string, sections: Section[], p?: Placement): void {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const [z, w, h, y = 0, x = 0] of sections) {
    const a = w / 2, d = h / 2, cut = Math.min(a, d) * 0.47;
    const start = vertices.length / 3;
    for (const [u, v] of [[-a + cut, -d], [a - cut, -d], [a, -d + cut], [a, d - cut],
      [a - cut, d], [-a + cut, d], [-a, d - cut], [-a, -d + cut]]) {
      vertices.push(x + u, y + v, z);
    }
    if (start) for (let j = 0; j < 8; j++) {
      const l = start + j, r = start + (j + 1) % 8;
      indices.push(l - 8, r - 8, r, l - 8, r, l);
    }
  }
  const end = vertices.length / 3 - 8;
  for (let i = 1; i < 7; i++) indices.push(0, i + 1, i, end, end + i, end + i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  b.solid(g.setIndex(indices), color, p);
}

export function grille(b: ModelBuilder, x: number, y: number, z: number, w: number, h: number, rows = 4): void {
  b.box(w, h, 0.09, DARK, { at: [x, y, z] });
  for (let i = 0; i < rows; i++) {
    b.box(w * 0.88, h * 0.44 / rows, 0.072, GUNMETAL, {
      at: [x, y + h * ((i + 0.5) / rows - 0.5), z - 0.054], rot: [-0.36, 0, 0],
    });
  }
}

export function bearing(b: ModelBuilder, x: number, y: number, z: number, r: number, span: number): void {
  const rot = [0, 0, Math.PI / 2] as const;
  const at = [x, y, z] as const;
  b.cyl(r, r, span, 12, DARK, { at, rot });
  b.cyl(r * 0.83, r * 0.83, span + 0.05, 12, GUNMETAL, { at, rot });
  b.cyl(r * 0.65, r * 0.65, span + 0.08, 10, IRON, { at, rot });
  b.cyl(r * 0.26, r * 0.26, span + 0.11, 6, STEEL, { at, rot });
}

// Mirrored clevises span each chassis' own upper arm sockets. Keep the rotating wrist clear.
export function yoke(b: ModelBuilder, reach: number, height: number, wide = false): void {
  for (const s of [-1, 1]) {
    const x = reach * s;
    bearing(b, x, 1.22, -0.34, 0.43, 1);
    shell(b, IRON, [[-1.2, 0.5, 0.47, 0.26], [-0.7, 0.72, 0.96, 0.68], [-0.12, 0.61, 1.1, 0.86]], { at: [x, 0, 0] });
    for (const t of [-1, 1]) {
      b.cyl(0.07, 0.09, 0.95, 10, STEEL, { at: [x + t * 0.36, 0.76, -0.75], rot: [0.62, 0, 0] });
      b.cyl(0.108, 0.108, 0.38, 10, IRON, { at: [x + t * 0.36, 0.92, -0.64], rot: [0.62, 0, 0] });
    }
    const at = [x + 0.23 * s, height - 0.67, -0.13] as const;
    const rot = [0, -0.1 * s, -0.23 * s] as const;
    shell(b, OBSIDIAN, [[-1.31, 0.93, 0.6, -0.06], [-0.41, 1.42, 1.16], [0.84, 1.26, 1.08], [1.29, 0.72, 0.48]], { at, rot });
    shell(b, PLATE, [[-1.47, 0.8, 0.13, 0.12], [-0.62, 1.36, 0.49, 0.42], [0.74, 1.44, 0.46, 0.49], [1.36, 0.75, 0.15, 0.27]], { at, rot });
    // A separate outer mantlet hangs clear of the moving elbow. Its length distinguishes
    // flight frames from the armoured transport even with identical weapons fitted.
    const light = reach < 1.7;
    const offset = wide ? 0.94 : 0.72;
    const depth = wide ? 1.1 : light ? 0.38 : 0.74;
    shell(b, OBSIDIAN, [[-0.91, 0.19, 0.28, -0.18, 0.66 * s],
      [-0.27, 0.33, depth, -0.44, (offset + 0.18) * s], [0.93, 0.24, depth, -0.27, (offset + 0.23) * s],
      [1.69, 0.1, 0.24, light ? 0.39 : -0.16, (offset + 0.31) * s]], { at, rot });
    shell(b, GUNMETAL, [[-1.22, 0.41, 0.13, 0.29], [-0.63, 0.64, 0.16, 0.61],
      [0.6, 0.72, 0.17, 0.7], [1.07, 0.45, 0.09, 0.51]], { at, rot });
    shell(b, GUNMETAL, [[-1.25, 0.18, 0.46, -0.21, 0.4 * s], [-0.52, 0.35, 1.05, -0.1, s * offset],
      [0.69, 0.28, 1.18, -0.08, s * offset], [1.48, 0.12, 0.35, 0.06, s * (offset + 0.24)]], { at, rot });
    const px = x + s * 0.14;
    grille(b, px, at[1] - 0.13, -1.48, 0.65, 0.34);
    b.box(0.72, 0.087, 0.14, IRON, { at: [px, at[1] + 0.072, -1.53] });
    for (let i = 0; i < 4; i++) b.box(0.063, 0.08, 0.018, i === 0 ? STEEL : BRASS,
      { at: [px + s * (-0.06 + i * 0.104), at[1] + 0.072, -1.606], rot: [0, 0, -s * 0.38] });
  }
}

/** Segmented thrust collar for the tall hover, track and wheeled undercarriages. */
export function suspension(b: ModelBuilder, y: number, front: number): void {
  for (const s of [-1, 1]) {
    shell(b, GUNMETAL, [[-0.34, 0.29, 0.83], [0, 0.64, 1.24, 0.04], [0.92, 0.7, 1.16]],
      { at: [s * 0.72, y, front], rot: [0.16, 0, s * -0.19] });
    b.cyl(0.1, 0.1, 1.4, 10, STEEL, { at: [s * 1.14, y, front + 0.27], rot: [0.25, 0, s * 0.36] });
    b.cyl(0.16, 0.16, 0.62, 10, IRON, { at: [s * 1.25, y - 0.28, front + 0.19], rot: [0.25, 0, s * 0.36] });
  }
  grille(b, 0, y, front - 0.17, 0.85, 0.96, 7);
  b.box(0.92, 0.1, 0.26, STEEL, { at: [0, y + 0.52, front - 0.12] });
}

/** Layered outboard wrist guard. Native side is mirrored with the whole arm by Gun. */
export function gauntlet(b: ModelBuilder, s: number, long: boolean): void {
  const tip = long ? -1.29 : -0.67;
  shell(b, GUNMETAL, [[tip, 0.22, 0.28, 0.08, s * 0.42], [-0.38, 0.45, 0.66, 0.09, s * 0.48],
    [0.39, 0.51, 0.82, 0.03, s * 0.49], [0.91, 0.31, 0.45, 0.02, s * 0.34]]);
  shell(b, PLATE, [[tip - 0.06, 0.19, 0.08, 0.25, s * 0.42], [-0.33, 0.44, 0.23, 0.39, s * 0.51],
    [0.42, 0.48, 0.26, 0.41, s * 0.49], [0.81, 0.28, 0.15, 0.31, s * 0.42]]);
  b.box(0.065, 0.32, 0.76, DARK, { at: [s * 0.718, 0.06, 0.05] });
  for (let i = 0; i < 5; i++) {
    b.box(0.084, 0.255, 0.057, i === 0 ? BRASS : GUNMETAL,
      { at: [s * 0.755, 0.06, 0.32 - i * 0.138], rot: [-0.36, 0, 0] });
  }
  b.box(0.31, 0.04, 0.47, IRON, { at: [s * 0.52, 0.522, 0.04] });
  for (const dz of [-0.11, 0, 0.11]) {
    b.box(0.17, 0.021, 0.052, STEEL, { at: [s * 0.52, 0.548, dz], rot: [0, 0.42 * s, 0] });
  }
}

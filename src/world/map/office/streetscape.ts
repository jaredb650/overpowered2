/** The public side of the block. All the leaves, signs and shop fronts join the map's existing material batches. */
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import type { TreeSpec } from '../../trees';
import { FACE, STREET } from '../../kit/geo';
import { floorStencil, stencil } from '../../kit/stencil';
import type { Builder } from './build';
import { CROSSINGS, FOUNTAIN, SITE, STREET_Z, type Rgb } from './plan';
import { item, loose, P } from './props';
import { plate, shopFront } from './signage';
import { SHOPS } from './signs/art';

const CREAM: Rgb = [0.97, 0.91, 0.78];
const BRASS: Rgb = [0.86, 0.53, 0.17];
const SEA: Rgb = [0.034, 0.32, 0.33];
const BRICK: Rgb = [0.64, 0.15, 0.06];
const INK: Rgb = [0.12, 0.16, 0.2];

/**
 * An uneven skirt and crown per bough, with loose sprays of leaves breaking up the outline. Trunk and boughs each get a bone, so
 * they come apart (world/trees.ts, which counts on the order things are written in here).
 */
export function tree(b: Pick<Builder, 'g' | 'k' | 'spec'>, x: number, z: number, height: number, autumn: boolean): void {
  const { g, k } = b, set = b.spec.furniture;
  // Keep the dressing independent of the seeded office layout and item order.
  const random = mulberry32(10007 * x + 97 * z);
  k.push(x, 0, z);
  g.use('steelDark').tint(0.45).box(0, 0.021, 0, 1.03, 0.02, 1.03);
  g.use('grate').tint(0.67).box(0, 0.044, 0, 0.955, 0.008, 0.955, FACE.py);
  set.bone(k, () => k.geo.use('dirt').tint(0.43, 0.29, 0.18).cyl(0, 0.05, 0, 0, 0.078, 0, 0.49, 0.48, 10, false));
  const trunk = set.bone(k, () => {
    k.geo.use('plywood').tint(0.46, 0.32, 0.24).cyl(0, 0, 0, 0.06, 2.45, 0, 0.195, 0.135, 8, true, false);
    k.geo.cyl(0.06, 2.4, 0, -0.26, height - 0.45, 0.12, 0.145, 0.044, 7, false);
  });
  const collider = k.collide(0, 1.67, 0, 0.17, 1.67, 0.17, 'concrete', false);
  const boughs: TreeSpec['boughs'] = [], leaf = [0, 0, 0] as [number, number, number];
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.4 + random() * 0.33;
    const rise = height - 1.66 + i * 0.21 + random() * 0.35;
    const spread = i < 6 ? 1.34 + random() * 0.54 : (8 - i) * 0.58;
    const cx = Math.cos(angle) * spread, cz = Math.sin(angle) * spread;
    const tint: Rgb = autumn ? [1, 0.3 + random() * 0.38, 0.05] : [0.19 + random() * 0.16, 0.39 + random() * 0.18, 0.064];
    const size = 1.05 + random() * 0.52;
    for (let a = 0; a < 3; a++) leaf[a]! += tint[a]! * 0.6 / 9;
    const bone = set.bone(k, () => {
      const g = k.geo;
      g.use('plywood').tint(0.37, 0.24, 0.15);
      g.cyl(0, 2.3 + i * 0.089, 0, cx * 0.72, rise - 0.83, cz * 0.65, 0.094, 0.052, 5, false, false);
      g.cyl(cx * 0.72, rise - 0.83, cz * 0.65, cx, rise, cz, 0.054, 0.016, 5, false, false);
      // The bottom of every spray starts at the twig. Rotate the sprays independently to fill out the canopy.
      for (let j = 0; j < 22; j++) {
        const reach = (0.68 + random() * 0.62) * size;
        const yaw = j * 2.39996 + angle;
        const lean = 0.45 + random() * 1.58;
        const gain = 1.55 - 0.4 * lean + random() * 0.19;
        k.push(cx, rise - 0.32, cz, yaw, 0, lean);
        k.push(0, 0, 0, random() * Math.PI, (random() - 0.5) * 0.46);
        g.use('foliage').tint(tint[0] * gain, tint[1] * gain, tint[2] * gain);
        // Folded along the stalk, so that no spray is one flat card.
        for (const s of [0, 1]) {
          k.push(0, 0, 0, s ? 0.42 : -0.42);
          g.quadRect(reach * 0.66 * (s - 1), 0, 0, reach * 0.66 * s, reach * 1.34, s / 2, 0, (s + 1) / 2, 1);
          k.pop();
        }
        k.pop();
        k.pop();
      }
    });
    boughs.push({ bone, at: new THREE.Vector3(x, 2.3 + i * 0.089, z), tip: new THREE.Vector3(x + cx, rise, z + cz) });
  }
  set.trees.push({ x, z, height, tint: leaf, collider, trunk, boughs });
  // Clusters of fallen leaves collect by the grates, out of the centre of the path.
  for (let i = 0; i < 48; i++) {
    const a = random() * Math.PI * 2, r = 1.16 + random() ** 2 * 2.92;
    const lx = Math.sin(a) * r, lz = Math.cos(a) * r;
    g.use('paintWhite').tint(0.48 + random() * 0.42, 0.29 + random() * 0.21, 0.058);
    g.tri(lx, 0.014, lz, lx + 0.03, 0.022, lz + 0.076, lx + 0.07, 0.014, lz + 0.17 * Math.cos(i));
  }
  g.tint(1);
  k.pop();
}

function promenade(b: Builder): void {
  const { g, k } = b;
  // Keep the fountain approaches open, with a pair of planted walks flanking the pool.
  for (const x of [-48, -27, -6, 16, 30, 53, 67]) b.g.own(STREET, () => tree(b, x, 40, 5.2 + Math.cos(x) * 0.48, x === -27 || x === 16 || x === 53));
  for (const x of [-39, -16, 25, 47, 66]) b.g.own(STREET, () => tree(b, x, 25, 5.75 + 0.63 * Math.sin(x), x === -16 || x === 47));
  const { x, z } = FOUNTAIN;
  for (const r of [7.6, 7.92]) {
    g.use('paintWhite').tint(...SEA).lathe([r, 0.014, r - 0.13, 0.014], x, 0, z, 88);
  }
  for (let i = 0; i < 36; i++) {
    k.push(x, 0, z, i * Math.PI / 18);
    g.use('paintWhite').tint(...BRASS).box(6.96, 0.01, 0, 0.57, 0.002, i % 3 ? 0.016 : 0.067, FACE.py);
    k.pop();
  }
  for (const tx of [-27, -6, 16, 30, 53]) {
    // Narrow seats at the tree grates, recessed legs and separate slats.
    item(b, tx, 0, 38.58, 0, () => {
      const legs = [-1.09, 1.09].map(dx => P(b, { stuff: 'metal', solid: true }, () => b.g.use('steelDark').tint(...INK).box(dx, 0.224, 0, 0.083, 0.224, 0.28)));
      for (let j = 0; j < 5; j++) P(b, { stuff: 'wood', on: legs, need: 2, solid: true }, () => b.g.use('plywood').tint(0.85, 0.56, 0.28).box(0, 0.47, -0.26 + 0.129 * j, 1.43, 0.044, 0.055));
      b.g.tint(1);
    }, { thin: true });
  }
  for (const x of [-62, -42, -19, 23, 41, 59]) item(b, x, 0, 35.5, 0, () => P(b, { stuff: 'metal', hp: 150, solid: true, paper: 5 }, () => {
    const g = b.g;
    g.use('steelDark').tint(...INK).cyl(0, 0.02, 0, 0, 0.98, 0, 0.28, 0.32, 12);
    for (let i = 0; i < 12; i++) {
      k.push(0, 0, 0, i * Math.PI / 6);
      g.use('plywood').tint(0.82, 0.52, 0.28).box(0.31, 0.46, 0, 0.024, 0.38, 0.064);
      k.pop();
    }
    g.use('steel').tint(0.68).lathe([0.349, 0.92, 0.31, 1.02, 0.177, 1.02], 0, 0, 0, 12);
    k.collide(0, 0.5, 0, 0.26, 0.5, 0.26, 'metal', false);
    g.tint(1);
  }));
  g.tint(1);
}

/** Narrow retail units below the office blocks. The shop windows share a column grid. */
function shops(b: Builder): void {
  const { g, k } = b;
  for (let i = 0; i < SHOPS.length; i++) {
    const x = SITE.x0 + 8 + 14 * i;
    const color = [SEA, BRICK, INK, BRASS][i % 4]!;
    k.push(x, 0, SITE.z1 - 0.12, Math.PI);
    g.use('concreteDark').tint(0.76).box(0, 0.26, 0, 6.2, 0.26, 0.27);
    for (const side of [-1, 1]) {
      g.use('plaster').tint(...CREAM).box(side * 6.01, 2.34, 0.1, 0.32, 2.34, 0.23);
      g.use('paintWhite').tint(...color).box(side * 5.62, 2.22, 0.28, 0.09, 2.2, 0.16);
      g.use('steel').tint(0.17, 0.32, 0.35).box(side * 0.74, 1.53, 0.13, 0.72, 1.5, 0.03);
      g.use('steel').tint(0.8).box(side * 0.16, 1.11, 0.23, 0.026, 0.34, 0.034);
      for (let j = 0; j < 3; j++) {
        const tx = side * (2.18 + j * 1.34);
        g.use('steel').tint(0.15, 0.26, 0.32).box(tx, 1.77, 0.05, 0.66, 1.34, 0.06);
        g.use('steelDark').tint(...INK).box(tx - 0.65, 1.77, 0.18, 0.047, 1.36, 0.055);
        g.use('emissiveDim').box(tx, 2.72, 0.134, 0.53, 0.029, 0.034);
        g.use('paintWhite').tint(...color).box(tx, 1.15, 0.15, 0.66, 0.084, 0.017);
      }
    }
    g.use('steelDark').tint(...INK).box(0, 3.87, 0.22, 5.7, 0.88, 0.21);
    for (let j = 0; j < 20; j++) {
      k.push((j - 9.5) * 0.55, 3.18, 0.97, 0, 0, 0.33);
      g.use('paintWhite').tint(...(i % 3 && j % 2 ? CREAM : color)).box(0, 0, 0, 0.275, 0.043, 0.84, j === 0 ? FACE.all - FACE.px : j === 19 ? FACE.all - FACE.nx : FACE.all - FACE.px - FACE.nx);
      k.pop();
    }
    g.use('paintWhite').tint(...color).box(0, 2.84, 1.76, 5.49, 0.111, 0.052);
    g.tint(1);
    shopFront(b, i);
    // One climbable canopy per shop, set back from the moving traffic.
    k.push(0, 3.18, 0.97, 0, 0, 0.33);
    k.collide(0, 0, 0, 5.5, 0.043, 0.84, 'metal', false);
    k.pop();
    k.collide(0, 1.48, 0.11, 6.31, 1.48, 0.17, 'concrete', false);
    k.pop();
  }
  for (const x of CROSSINGS) {
    for (let j = 0; j < 11; j++) {
      g.use('paintWhite').tint(...CREAM).box(x, 0.016, STREET_Z + 0.84 + j * 1.015, 1.69, 0.002, 0.26, FACE.py);
    }
    for (const s of [-1, 1]) g.box(x + s * 2.36, 0.012, 52.6, 0.096, 0.002, 5.45, FACE.py);
  }
  for (let x = -65; x < 73; x += 10) {
    g.use('grate').tint(0.48).box(x, 0.01, STREET_Z + 0.32, 0.68, 0.008, 0.166, FACE.py);
    g.use('paintWhite').tint(...BRASS).box(x, 0.012, STREET_Z + 0.7, 4.37, 0.003, 0.043, FACE.py);
  }
  for (const x of [-54, -17, 18, 48]) {
    floorStencil(k, 'ARROW', x, 51, Math.PI / 2, 2.17, CREAM);
    floorStencil(k, 'ARROW', x, 55, -Math.PI / 2, 2.17, CREAM);
  }
  g.tint(1);
}

/** The entrances back onto the loading courts. The lamps reach past each spawn, so the front of a runner is lit too. */
function serviceGate(b: Builder, x: number, z: number, yaw: number, number: number, apron: number): void {
  const { k, g } = b;
  k.push(x, 0, z, yaw);
  const accent = number % 3 === 0 ? BRICK : SEA;
  // Deep precast surround, rolling shutter, glazed lights and side channels.
  g.use('plaster').tint(...CREAM).box(0, 2.95, 0.11, 5.75, 2.95, 0.16);
  g.use('steelDark').tint(...INK).box(0, 2.11, 0.29, 3.9, 2.11, 0.038);
  for (let i = 0; i < 20; i++) {
    g.use('paintWhite').tint(0.72, 0.78, 0.77).box(0, 0.112 + 0.208 * i, 0.348, 3.61, 0.098, 0.022, FACE.pz | FACE.py);
  }
  for (let j = -3; j <= 3; j++) {
    g.use('rubber').tint(0.8).box(j, 3.22, 0.382, 0.443, 0.189, 0.018);
    g.use('steel').tint(...SEA).box(j, 3.22, 0.404, 0.4, 0.15, 0.014, FACE.pz);
    g.use('emissiveDim').box(j, 3.33, 0.423, 0.38, 0.014, 0.006, FACE.pz);
  }
  for (const s of [-1, 1]) {
    g.use('paintWhite').tint(...accent).box(s * 4.83, 2.13, 0.32, 0.925, 2.13, 0.06);
    g.use('hazard').tint(1).box(s * 3.78, 0.94, 0.402, 0.14, 0.94, 0.06);
    g.use('emissiveDim').box(s * 3.78, 3.02, 0.402, 0.029, 0.99, 0.06);
    stencil(k, String(number % 10), s * 4.83, 2.37, 0.394, 2.04, CREAM);
    g.use('paintWhite').tint(...BRASS).box(s * 3.59, 0.012, 3.26, 0.075, 0.004, 2.79, FACE.py);
  }
  g.use('steelDark').tint(...INK).box(0, 4.37, 0.34, 5.8, 0.11, 0.62);
  g.use('paintWhite').tint(...accent).box(0, 5.19, 0.32, 5.73, 0.68, 0.05);
  g.use('emissiveDim').box(0, 4.232, 0.81, 3.66, 0.033, 0.05);
  g.tint(1);
  plate(b, 0, 5.2, 0.375, 0, `gate-${(number + 9) % 10}`);
  k.noClimb(() => k.collide(0, 2.95, 0.2, 5.75, 2.95, 0.2, 'concrete', false));
  // The mast stands just outside the drive. Its cantilever throws light back across the entrance.
  // Keep the eastern alley and western yard landing circles free of masts.
  const offset = [1, 5, 6, 7, 9].includes(number) ? 4.16 : -4.16;
  k.unit('post', () => {
    k.collide(offset, 3, apron, 0.16, 3, 0.16, 'metal', false);
    g.use('steelDark').tint(0.8).cyl(offset, 0, apron, offset, 6, apron, 0.132, 0.089, 8);
    g.box(offset * 0.64, 6, apron, 1.59, 0.077, 0.083);
    g.use('steel').tint(0.62).box(offset * 0.35, 5.88, apron, 0.69, 0.11, 0.29);
    g.use('paintWhite').tint(...BRASS).cyl(offset, 0.06, apron, offset, 1.08, apron, 0.19, 0.16, 8);
  });
  loose(b, offset, 5.75, apron, 0, { stuff: 'lamp', hp: 30 }, () => b.g.use('panelLit').box(offset * -0.65, 0, 0, 0.56, 0.021, 0.21, FACE.ny));
  k.light(offset * 0.35, 5.18, apron, 0xffefda, b.day ? 50 : 34, 21);
  g.tint(1);
  k.pop();
}

function yards(b: Builder): void {
  const { g, k } = b;
  for (const [i, x] of [-62, -12, 34, 66].entries()) serviceGate(b, x, SITE.z0, 0, i + 1, 10.5);
  for (const [i, z] of [-6, 12, 30, 53].entries()) serviceGate(b, SITE.x0, z, Math.PI / 2, i + 5, z === 30 ? 15 : 9.4);
  serviceGate(b, SITE.x1, 34, -Math.PI / 2, 9, 12.3);
  serviceGate(b, SITE.x1, 53, -Math.PI / 2, 0, 7.7);
  // Between the rolling doors the rear street carries the archive's cooling and cable runs.
  for (const [a, c] of [[-56, -18], [-6, 28], [40, 60]] as const) {
    const x = (a + c) / 2;
    for (const y of [1.23, 1.63, 2.26]) {
      g.use(y > 2 ? 'paintWhite' : 'steel').tint(...(y > 2 ? BRICK : CREAM)).cyl(a, y, -41.75, c, y, -41.75, 0.135, 0.135, 8);
    }
    for (let t = a + 0.36; t < c; t += 3.24) {
      g.use('steelDark').tint(0.7).box(t, 1.72, -41.71, 0.072, 0.91, 0.19);
    }
    for (let t = a + 2.5; t < c - 2; t += 6.4) {
      g.use('paintWhite').tint(...BRASS).box(t, 0.01, -36.3, 1.42, 0.003, 0.055, FACE.py);
    }
    g.tint(1);
    plate(b, x, 3.55, -41.86, 0, 'archive', { stand: 0.05 });
    if (b.day) k.light(x, 4.4, -37, 0xffedce, 26, 17);
  }
  // A covered wall light over the eastern service entrance under the skybridge approach.
  for (const z of [13.42, 14.98]) {
    g.use('steelDark').tint(0.7).box(39.66, 3.63, z, 0.039, 0.29, 0.038);
    g.box(39.86, 3.93, z, 0.24, 0.08, 0.074);
  }
  g.use('steelDark').tint(...INK).box(39.61, 3.28, 14.2, 0.17, 0.13, 1.09);
  g.use('panelLit').box(39.43, 3.23, 14.2, 0.025, 0.061, 0.97);
  g.tint(1);
  k.light(37.6, 2.99, 14.2, 0xffe9c8, 20, 14);
}

export function streetscape(b: Builder): void {
  promenade(b);
  shops(b);
  yards(b);
}

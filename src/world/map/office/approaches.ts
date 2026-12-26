/** Three routes through the service structures outside. Gold nosings mark the edges you can grab. */
import * as THREE from 'three';
import { FACE } from '../../kit/geo';
import { floorStencil } from '../../kit/stencil';
import type { Builder } from './build';
import { item, P } from './props';
import { face, hungPlate, plate } from './signage';
import { type Rgb } from './plan';

const INK: Rgb = [0.11, 0.17, 0.2];
const GOLD: Rgb = [1, 0.54, 0.085];
const IVORY: Rgb = [0.95, 0.91, 0.78];
const TEAL: Rgb = [0.04, 0.43, 0.4];

/** From the long flowerbed to the ticket office, then left into the deck or up the two louvred service enclosures. */
function entry(b: Builder): void {
  const { g, k } = b;
  const posts = [48.58, 50.5];
  // The roof stands on its two posts and the booth.
  k.unit('deck', () => {
    b.box('steelDark', INK, 48.2, 2.97, 20.23, 58, 3.24, 25.6, 0.035, 'metal');
    g.use('paintWhite').tint(...GOLD).box(53.1, 3.18, 25.602, 4.87, 0.058, 0.018);
    for (let i = 0; i < 26; i++) {
      g.use(i % 8 ? 'plywood' : 'emissiveDim').tint(0.93, 0.66, 0.39).box(48.4 + i * 0.372, 2.937, 22.9, 0.079, 0.033, 2.62);
    }
    g.tint(1);
    hungPlate(b, 51.9, 2.64, 25.38, 0, 'ticket-office', 1.5, 2.97);
    floorStencil(k, 'CHEVRON', 56.4, 23, -Math.PI / 2, 1.42, GOLD, 3.259);
  }, [...posts.map(x => new THREE.Vector3(x, 2.5, 25.05)), new THREE.Vector3(54.4, 2.5, 24), new THREE.Vector3(56.2, 2.5, 24)]);
  b.plan.decks.push({ x0: 48.2, z0: 20.23, x1: 58, z1: 25.6 });
  for (const x of posts) k.unit('post', () => {
    b.box('steel', INK, x - 0.105, 0, 24.94, x + 0.105, 2.98, 25.15, 0.018, 'metal');
    g.use('paintWhite').tint(...GOLD).box(x, 0.72, 25.045, 0.11, 0.34, 0.11, FACE.sides);
  });
  // The booth's front is flush with the roof, giving a continuous climbing face.
  k.unit('cabin', () => {
    b.box('paintWhite', TEAL, 53.55, 0, 22.32, 56.98, 2.97, 25.6);
    g.use('rubber').tint(0.6).box(55.265, 0.11, 23.96, 1.728, 0.11, 1.65, FACE.sides);
    for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
      k.push(55.265, 0, 23.96, yaw);
      const d = Math.abs(Math.cos(yaw)) > 0.5 ? 1.65 : 1.725;
      g.use('steelDark').tint(...INK).box(0, 1.82, d, 1.48, 0.71, 0.032);
      for (const s of [-1, 1]) {
        g.use('steel').tint(0.18, 0.34, 0.39).box(s * 0.719, 1.82, d + 0.036, 0.677, 0.64, 0.012, FACE.pz);
        g.use('emissiveDim').box(s * 0.719, 2.39, d + 0.055, 0.65, 0.018, 0.004, FACE.pz);
      }
      g.use('steel').tint(...IVORY).box(0, 1.12, d + 0.045, 1.52, 0.04, 0.072);
      k.pop();
    }
    g.tint(1);
    plate(b, 55.26, 0.66, 25.61, 0, 'queue');
    if (!b.day) k.light(55.26, 2.3, 27.4, 0xffe6c4, 18, 6);
  });
  b.block(53.55, 22.32, 56.98, 25.6);
  // Payment station and two card readers by the open pedestrian lane.
  for (const x of [53.14, 57.39]) k.unit('hull', () => {
    b.box('paintWhite', INK, x - 0.23, 0, 24.81, x + 0.23, 1.52, 25.23, 0.044);
    g.use('paintWhite').tint(...GOLD).box(x, 1.23, 25.02, 0.233, 0.21, 0.214);
    face(b, x, 1.27, 25.24, 0, 'screen-pay');
    plate(b, x, 0.78, 25.23, 0, 'pay-here', { stand: 0, k: 0.92 });
    g.use('rubber').tint(0.7).box(x, 1.093, 25.24, 0.10, 0.018, 0.01);
  });
  for (const [x0, x1, z, y] of [[58, 61.1, 25.25, 5.72], [61.1, 63.58, 24.45, 7.86]] as const) {
    const cx = (x0 + x1) / 2, w = (x1 - x0) / 2;
    k.unit('cabin', () => {
      b.box('panel', INK, x0, 0, 20.3, x1, y, z, 0.025, 'metal');
      for (let h = 0.28; h < y - 0.2; h += 0.19) {
        g.use('paintWhite').tint(0.32, 0.41, 0.43).box(cx, h, z, w - 0.16, 0.044, 0.07, FACE.py | FACE.pz | FACE.ny);
      }
      for (const s of [-1, 1]) g.use('paintWhite').tint(...IVORY).box(cx + s * (w - 0.1), y / 2, z, 0.083, y / 2, 0.085);
      g.use('paintWhite').tint(...GOLD).box(cx, y - 0.074, z, w, 0.074, 0.1);
      g.box(x0, y - 0.074, (z + 20.3) / 2, 0.013, 0.074, (z - 20.3) / 2);
      g.use('emissiveDim').box(x0 + 0.1, y / 2, z + 0.095, 0.021, y / 2 - 0.2, 0.012);
      if (x1 > 63) floorStencil(k, 'CHEVRON', 62.35, 21.8, 0, 1.3, GOLD, 7.88);
    });
    b.block(x0, 20.3, x1, z);
  }
  plate(b, 59.55, 1.95, 25.33, 0, 'tariff', { stand: 0.03 });
  g.tint(1);
  k.light(51.85, 2.55, 24.1, b.day ? 0xfff2e0 : 0xffe3aa, b.day ? 12 : 25, 10);
}

/** A portable compressor, its raised loading pallet, and a running jump to the existing scaffold. */
function serviceYard(b: Builder): void {
  const { g, k } = b;
  for (const [x, z, w, h, d, color] of [
    [-41, -10, 3.33, 2.2, 1.52, TEAL], [-38.72, 0.62, 3.25, 2.58, 1.46, [0.65, 0.205, 0.063]],
  ] as const) {
    const y = z < 0 ? 0.25 : 0;
    b.block(x - w, z - d, x + w, z + d);
    // One stands on the pen's slab, which is ground.
    k.unit('cabin', () => {
      b.box('paintWhite', color, x - w, y, z - d, x + w, y + h, z + d, 0.045);
      for (const s of [-1, 1]) {
        k.push(x, y, z, s < 0 ? Math.PI : 0);
        for (const edge of [0.09, h - 0.09]) g.use('steelDark').tint(...INK).box(0, edge, d, w, 0.09, 0.05);
        for (let i = -10; i <= 10; i++) {
          g.use('paintWhite').tint(...color).box(i * 0.298, h * 0.5, d, 0.061, h / 2 - 0.18, 0.042, FACE.sides);
        }
        if (z < 0) {
          g.use('steelDark').tint(...INK).box(-1.19, 1.15, d + 0.07, 1.5, 0.7, 0.041);
          for (let i = 0; i < 10; i++) g.use('steel').tint(0.63).box(-1.19, 0.62 + 0.12 * i, d + 0.116, 1.45, 0.017, 0.035);
        }
        g.tint(1);
        plate(b, 1.64, 1.27, d + 0.045, 0, z < 0 ? 'volts' : 'loading');
        k.pop();
        for (const offset of [-0.87, 0, 0.87]) g.use('steel').tint(0.74).box(x + s * w, y + h / 2, z + offset, 0.045, h / 2 - 0.1, 0.032);
      }
      g.use('paintWhite').tint(...GOLD).box(x - w, y + h - 0.09, z, 0.034, 0.084, d);
      if (z < 0) {
        for (const dx of [1.4, 2.14]) {
          g.use('steelDark').cyl(x + dx, 2.42, z, x + dx, 3.47, z, 0.15, 0.15, 10);
          g.use('steel').tint(0.73).cyl(x + dx, 3.38, z, x + dx, 3.55, z, 0.22, 0.17, 10);
        }
      } else floorStencil(k, 'CHEVRON', x + 1.85, z, -Math.PI / 2, 1.55, GOLD, h + 0.017);
    }, z < 0 ? [new THREE.Vector3(x, 0, z)] : []);
  }
  // Six pallets, each on the one below.
  item(b, -43.17, 0, 0.6, 0, () => {
    b.solid(-0.93, 0, -1.26, 0.93, 1.08, 1.26, 'metal');
    for (let i = 0, under = -1; i < 6; i++) under = P(b, { stuff: 'wood', hp: 110, solid: true, ...(i ? { on: [under] } : {}) }, () => {
      const g = b.g.use('plywood').tint(0.73, 0.51, 0.26), y = i * 0.18;
      for (const dz of [-0.95, 0, 0.95]) g.box(0, y + 0.073, dz, 0.92, 0.073, 0.102);
      for (let j = 0; j < 7; j++) g.box(-0.8 + 0.267 * j, y + 0.16, 0, 0.123, 0.02, 1.26);
    });
    b.g.tint(1);
  });
  g.tint(1);
}

/** The parcel cages sit below the fire escape. A gap in its guard rail admits the jump from the loading awning. */
function loadingDock(b: Builder): void {
  const { g, k } = b;
  const at = (y: number, z: number) => [11.6, 14.9].map(x => new THREE.Vector3(x, y, z));
  k.unit('pier', () => {
    b.box('concrete', [0.67, 0.67, 0.62], 10.9, 0, -28.65, 15.65, 1.02, -25.38, 0.04);
    for (const x of [12.18, 14.38]) g.use('rubber').box(x, 0.53, -28.67, 0.234, 0.43, 0.09);
    g.use('paintWhite').tint(...GOLD).box(13.28, 0.96, -28.66, 2.36, 0.055, 0.025);
  });
  // The cages sit on a second block and the awning on them, but it is the front one that holds them: it goes, and they come down.
  k.unit('pier', () => b.box('concrete', [0.67, 0.67, 0.62], 10.9, 0, -25.38, 15.65, 1.02, -23.14));
  k.unit('cabin', () => {
    b.box('paintWhite', INK, 10.92, 1.02, -25.42, 15.63, 2.96, -23.1);
    for (const x of [12.18, 14.38]) {
      g.use('steel').tint(0.72).box(x, 1.94, -25.426, 1.025, 0.91, 0.016);
      for (let i = 0; i < 12; i++) g.use('steelDark').tint(...INK).box(x, 1.08 + i * 0.139, -25.448, 0.99, 0.018, 0.016);
      g.use('hazard').tint(1).box(x, 1.16, -25.47, 0.99, 0.086, 0.015);
    }
    for (const x of [10.92, 15.64]) g.use('emissiveDim').box(x, 1.95, -25.463, 0.033, 0.86, 0.04);
  }, at(0.9, -25.5));
  k.unit('deck', () => {
    b.box('steelDark', INK, 10.66, 2.96, -25.52, 15.9, 3.13, -22.94, 0.03, 'metal');
    g.use('paintWhite').tint(...GOLD).box(13.28, 3.035, -25.523, 2.61, 0.079, 0.02);
    floorStencil(k, 'CHEVRON', 13.27, -24.1, Math.PI, 1.32, GOLD, 3.147);
  }, at(2.8, -24.2));
  b.block(10.9, -28.65, 15.65, -23.1);
  g.tint(1);
  plate(b, 14.38, 2.35, -25.47, Math.PI, 'parcels');
  k.light(13.3, 2.77, -26.3, 0xffda98, 19, 10);
}

export function outdoorClimbs(b: Builder): void {
  entry(b);
  serviceYard(b);
  loadingDock(b);
}

/** Stake Blaster. Native left arm, +X toward the pilot, -Z down the stroke.
 * The two end stops ride outside the guides even at +0.51 m cock and -6.4 m drive. */
import * as THREE from 'three';
import { clamp } from '../../core/math';
import { ModelBuilder } from '../../progression/modelkit';
import type { GunSpec } from '../../vehicles/guns';
import { shell } from './armor';
import { ACROSS, ALONG_Z, BRASS, DARK, GUNMETAL, IRON, OBSIDIAN, PLATE, STEEL, ngon, prism } from './shared';

// Offset the bore from the outboard gauntlet. Dimensions of the octagons are flat to centre.
const X = 0.11;
const TIP = -3.8;
// 12.64 m of uninterrupted stock behind the rear guide, still 6.24 m at full stroke.
const TAIL = 14.2;
export const BUNKER_SPIKE_LENGTH = TAIL - TIP;

const PAINT = '#e89b21';
const WARNING = '#e94b20';
const ENAMEL = '#ffe5ab';
const POLISHED = '#d0d9df';
const FORGED = '#95a5b2';
const OCT = Math.PI / 8;
const AXLE = [0, 0, Math.PI / 2] as const;

// Each guide is a casting with an open bore, including the bevel on the inside lip.
function guide(b: ModelBuilder, z: number, depth: number, outer: number, color: string, bevel = 0.025): void {
  const loop = (r: number) => ngon(r / Math.cos(OCT), 8, OCT).map(([x, y]) => new THREE.Vector2(x, y));
  const shape = new THREE.Shape(loop(outer - bevel));
  shape.holes.push(new THREE.Path(loop(0.263 + bevel).reverse()));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  });
  b.solid(g, color, { at: [X, 0, z - depth / 2 + bevel] });
}

function chassis(b: ModelBuilder): void {
  // A deep underslung keel leaves the sliding steel visible through the open bridge.
  shell(b, OBSIDIAN, [
    [-1.73, 0.66, 0.23, -0.39], [-1.27, 1.04, 0.35, -0.45],
    [0.48, 1.12, 0.4, -0.48], [1.32, 0.84, 0.23, -0.39],
  ], { at: [X, 0, 0] });
  guide(b, -1.79, 0.14, 0.36, STEEL, 0.016);
  guide(b, -1.565, 0.33, 0.49, PAINT);
  guide(b, -1.35, 0.12, 0.43, IRON, 0.016);
  guide(b, -1.25, 0.1, 0.355, BRASS, 0.012);

  // Stepped combustion breech and rear wiper. The split trunnions stop short of the bore.
  guide(b, 0.32, 0.16, 0.4, STEEL);
  guide(b, 0.8, 0.86, 0.55, GUNMETAL, 0.055);
  guide(b, 1.27, 0.19, 0.49, PAINT);
  guide(b, 1.41, 0.13, 0.405, IRON);
  guide(b, 1.515, 0.09, 0.34, BRASS, 0.015);

  for (const s of [-1, 1]) {
    const x = X + s * 0.49;
    const axle = (r: number, width: number, offset: number, color: string, sides = 16) =>
      b.cyl(r, r, width, sides, color, { at: [x + s * offset, 0.02, 0.81], rot: AXLE });
    axle(0.355, 0.3, 0, IRON);
    axle(0.295, 0.065, 0.17, PLATE);
    axle(0.211, 0.05, 0.212, DARK);
    axle(0.163, 0.05, 0.232, BRASS, 8);
    axle(0.095, 0.04, 0.247, IRON, 6);

    // Paired recuperators: chrome rod, red dust seal, banded cylinder and anchor block.
    const ram = (r: number, z: number, length: number, color: string) =>
      b.cyl(r, r, length, 12, color, { at: [x, -0.24, z], rot: ALONG_Z });
    ram(0.09, -1.09, 0.92, POLISHED);
    ram(0.165, -0.04, 1.39, PLATE);
    ram(0.13, -0.79, 0.14, IRON);
    ram(0.14, -0.81, 0.04, WARNING);
    for (const z of [-0.65, 0.32]) ram(0.183, z, 0.105, STEEL);
    ram(0.157, -1.56, 0.32, IRON);
    ram(0.112, -1.73, 0.07, STEEL);
    ram(0.071, -1.77, 0.025, DARK);

    // High rails stand clear of the pile. Their wear strips run into the forward shoe.
    shell(b, PLATE, [
      [-1.64, 0.23, 0.33, 0.16], [-1.26, 0.26, 0.48, 0.18],
      [-0.86, 0.19, 0.24, 0.24], [0.48, 0.22, 0.24, 0.24],
    ], { at: [X + s * 0.39, 0, 0] });
    b.cyl(0.056, 0.056, 1.35, 8, POLISHED, { at: [X + s * 0.377, 0.344, -0.305], rot: ALONG_Z });
    b.solid(prism([
      [0.67, 0.2], [0.94, 0.04], [1.7, 0.04], [1.7, 0.26], [1.49, 0.43], [1.16, 0.43],
    ], 0.16, 0.023), OBSIDIAN, { at: [x, 0, 0], rot: ACROSS });
    // Arrowheads painted on both cheek plates remain readable on the mirrored arm.
    for (const u of [0.98, 1.19, 1.4]) {
      b.solid(prism([[0, 0], [0.09, 0], [0.18, 0.108], [0.09, 0.216], [0, 0.216], [0.084, 0.108]],
        0.014, 0.002), u > 1.3 ? ENAMEL : PAINT, { at: [x + s * 0.081, 0.116, -u], rot: ACROSS });
    }
    for (const z of [-1.59, -1.15]) {
      b.cyl(0.061, 0.061, 0.06, 6, STEEL, { at: [x, 0.451, z] });
      b.cyl(0.032, 0.032, 0.01, 6, DARK, { at: [x, 0.483, z] });
    }
  }

  // Pilot looks down the striped bridge and straight through the rails to the stake.
  shell(b, IRON, [
    [-1.76, 0.61, 0.07, 0.415], [-1.59, 1, 0.12, 0.47],
    [-1.11, 1, 0.12, 0.47], [-1.02, 0.86, 0.075, 0.42],
  ], { at: [X, 0, 0] });
  for (let i = -2; i <= 2; i++) {
    b.solid(prism([[-0.12, 0], [-0.037, 0], [0.12, 0.44], [0.037, 0.44]], 0.016, 0.003),
      PAINT, { at: [X + i * 0.18, 0.53, -1.13], rot: [-Math.PI / 2, 0, 0] });
  }

  // Armoured breech lid with inset exhaust louvres and a captive release handle.
  shell(b, PLATE, [
    [0.26, 0.54, 0.12, 0.44], [0.49, 0.8, 0.23, 0.51],
    [1.03, 0.8, 0.23, 0.51], [1.22, 0.68, 0.16, 0.42],
  ], { at: [X, 0, 0] });
  for (let i = 0; i < 4; i++) {
    b.solid(prism([[-0.21, 0], [0.21, 0], [0.17, 0.068], [-0.17, 0.068]], 0.034, 0.008),
      DARK, { at: [X, 0.62, 0.59 + i * 0.125], rot: [-Math.PI / 2, 0, 0] });
  }
  b.solid(prism([[0, 0], [0.12, 0.14], [0.53, 0.14], [0.6, 0], [0.51, 0], [0.47, 0.066],
    [0.16, 0.066], [0.09, 0]], 0.071, 0.01), WARNING, { at: [X + 0.29, 0.56, 1.08], rot: ACROSS });
}

// The stock, seal lands and paint bands share the same eight flats. No overlap between paint and steel.
function stock(front: number, back: number, a: number, b = a): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(b / Math.cos(OCT), a / Math.cos(OCT), back - front, 8, 1, false, OCT)
    .rotateX(Math.PI / 2).translate(X, 0, (front + back) / 2);
}

/** Four chisel grinds. Each broad flat splits down its centre into two planes
 * that meet in a hollow, leaving four bright cutting ridges all the way to the point. */
function bit(b: ModelBuilder): void {
  const shoulder = ngon(0.24 / Math.cos(OCT), 8, OCT);
  for (const side of [0, 1]) {
    const points: number[] = [];
    for (let i = side; i < 8; i += 2) {
      const [x, y] = shoulder[i];
      const [nx, ny] = shoulder[(i + 1) % 8];
      const k = side === 0 ? 0.76 : 0.42;
      const l = side === 0 ? 0.42 : 0.76;
      const a = [x, y, -2.81], d = [nx, ny, -2.81];
      const p = [x * k, y * k, -3.13], q = [nx * l, ny * l, -3.13];
      points.push(...a, ...p, ...q, ...a, ...q, ...d, ...p, 0, 0, TIP, ...q);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    b.solid(g, side === 0 ? POLISHED : STEEL, { at: [X, 0, 0] });
  }
}

const FRONT_STOP = -2.64;
const REAR_STOP = TAIL - 0.28;
const SEALS = [FRONT_STOP, REAR_STOP];

function stake(b: ModelBuilder): void {
  bit(b);
  // Shrunk-on ferrules, with two recessed pressure seals on each. The back end
  // finishes in a solid peened hammer face, deliberately unlike a second muzzle.
  for (const z of SEALS) {
    b.solid(stock(z - 0.17, z - 0.12, 0.24, 0.304), STEEL);
    b.solid(stock(z - 0.12, z - 0.065, 0.304), IRON);
    b.solid(stock(z - 0.065, z + 0.065, 0.271), DARK);
    b.solid(stock(z - 0.024, z + 0.024, 0.295), BRASS);
    b.solid(stock(z + 0.065, z + 0.12, 0.304), IRON);
    b.solid(stock(z + 0.12, z + 0.17, 0.304, 0.24), STEEL);
  }
  b.solid(stock(REAR_STOP + 0.17, TAIL - 0.04, 0.24, 0.285), WARNING);
  b.solid(stock(TAIL - 0.04, TAIL, 0.285, 0.234), FORGED);

  let start = FRONT_STOP + 0.17;
  for (const [end, color] of [
    [-2.34, WARNING], [-2.27, IRON], [-2.21, ENAMEL],
    [1.91, FORGED], [1.99, IRON], [2.06, PAINT], [2.14, IRON],
    [5.97, FORGED], [6.03, IRON], [6.17, PAINT], [6.23, IRON],
    [9.97, FORGED], [10.03, IRON], [10.17, PAINT], [10.23, IRON],
    [TAIL - 1.45, FORGED], [TAIL - 1.33, IRON], [TAIL - 1.16, ENAMEL],
    [TAIL - 1.04, IRON], [TAIL - 0.87, ENAMEL], [TAIL - 0.75, IRON], [REAR_STOP - 0.17, WARNING],
  ] as const) {
    b.solid(stock(start, end, 0.24), color);
    start = end;
  }

  // Long polished contact tracks and a painted depth scale sweep through the guides.
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const face = (u: number, z: number) => ({
      at: [X + Math.cos(angle) * u - Math.sin(angle) * 0.241,
        Math.sin(angle) * u + Math.cos(angle) * 0.241, z] as const,
      rot: [0, 0, angle] as const,
    });
    for (const s of [-1, 1]) {
      b.solid(prism([[-0.012, -0.004], [0.012, -0.004], [0.012, 0.004], [-0.012, 0.004]], 14.94, 0.002),
        POLISHED, face(s * 0.077, 5.28));
    }
    for (let j = 0; j < 42; j++) {
      const width = j % 4 === 0 ? 0.099 : 0.044;
      b.solid(prism([[0, 0], [width, 0], [width, 0.005], [0, 0.005]], 0.033, 0.001),
        IRON, face(-0.05, 2.32 + j * 0.25));
    }
  }
}

export const BUNKER_ARM: GunSpec = {
  name: 'frame-bunker',
  build: chassis,
  moving: stake,
  extra(materials, palette) {
    // Gun attaches this to the moving group. Only the seals light up, and the
    // geometry stays seated in the recess at every pressure and slide position.
    const seals = new ModelBuilder();
    for (const z of SEALS) {
      for (const s of [-1, 1]) {
        const center = z + s * 0.045;
        seals.glow(stock(center - 0.021, center + 0.021, 0.281), 0xffffff, 1);
      }
    }
    const group = new THREE.Group();
    const g = seals.glowGeometry()!;
    group.add(new THREE.Mesh(g, materials.glow));
    const colors = g.getAttribute('color');
    const hot = new THREE.Color('#ff7918').lerp(new THREE.Color(palette.secondaryGlow), 0.25);
    const white = new THREE.Color('#fff2c4');
    const tint = new THREE.Color();
    let last = -1;
    const setActive = (amount: number) => {
      const t = clamp(amount);
      if (last === t) return;
      last = t;
      tint.copy(hot).lerp(white, t ** 3 * 0.65).multiplyScalar(0.28 + t * 4.5);
      for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
      colors.needsUpdate = true;
    };
    setActive(0);
    return { group, setActive };
  },
  muzzle: [X, 0, TIP],
  follow: 24,
  return: 12,
};

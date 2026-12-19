/** Close-up Packmule fittings. All static hardware joins the cabin's two existing batches. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ModelBuilder } from '../../progression/modelkit';
import { doorGunFeedPath } from '../../vehicles/doorGunModel';

type XYZ = [number, number, number];
const steel = '#838d8b', dark = '#141b21', gunmetal = '#39434a', rubber = '#0e1113', brass = '#c49354';
const forward: XYZ = [Math.PI / 2, 0, 0];

function cable(b: ModelBuilder, radius: number, points: XYZ[], color = rubber): void {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  b.solid(new THREE.TubeGeometry(curve, points.length * 4, radius, 7), color);
}

function pad(b: ModelBuilder, at: XYZ, size: XYZ, radius: number, color: string): void {
  b.solid(new RoundedBoxGeometry(...size, 2, radius), color, { at });
}

/** Tie-down rails, inset sockets and the two footwells. The floor is y = -1. */
function deck(b: ModelBuilder): void {
  for (const x of [-0.67, 0.01, 0.69]) {
    for (let i = 0; i < 4; i++) {
      const z = 1.94 - i * 1.04;
      b.box(0.628, 0.008, 1.025, i % 2 ? '#495359' : '#414b52', { at: [x, -0.997, z] });
      for (const side of [-1, 1]) {
        b.box(0.008, 0.005, 1.02, steel, { at: [x + side * 0.306, -0.994, z] });
        b.box(0.59, 0.004, 0.008, gunmetal, { at: [x, -0.992, z + side * 0.485] });
      }
    }
    b.box(0.048, 0.008, 4.1, dark, { at: [x + 0.34, -0.997, 0.4] });
    for (let i = 0; i < 28; i++) {
      const z = 2.3 - 0.135 * i;
      b.cyl(0.018, 0.021, 0.006, 10, steel, { at: [x + 0.34, -0.992, z] });
      b.cyl(0.012, 0.012, 0.007, 10, rubber, { at: [x + 0.34, -0.991, z] });
    }
  }
  for (const x of [-0.19, 0.49, 1.16]) for (const z of [1.56, 0.52, -0.52]) {
    b.cyl(0.065, 0.071, 0.012, 18, gunmetal, { at: [x, -0.988, z] });
    b.cyl(0.054, 0.054, 0.012, 18, rubber, { at: [x, -0.987, z] });
    b.solid(new THREE.TorusGeometry(0.038, 0.006, 6, 18), steel, { at: [x, -0.979, z], rot: forward });
    b.box(0.068, 0.016, 0.022, steel, { at: [x, -0.978, z + 0.032] });
  }
}

/** Stitched cushions and webbing over the utility model's seat pans. */
function jumpSeats(b: ModelBuilder): void {
  for (const z of [-0.3, 0.7, 1.7]) {
    pad(b, [-0.934, -0.429, z], [0.515, 0.109, 0.737], 0.05, '#555345');
    pad(b, [-1.121, -0.075, z], [0.107, 0.68, 0.7], 0.05, '#48493e');
    for (const s of [-1, 1]) {
      const p = z + s * 0.24;
      b.cyl(0.021, 0.021, 0.53, 10, gunmetal, { at: [-0.96, -0.749, p], rot: [0, 0, -0.77] });
      b.box(0.019, 0.6, 0.049, '#252521', { at: [-1.055, -0.05, p], rot: [-s * 0.2, 0, 0] });
      b.box(0.028, 0.064, 0.066, steel, { at: [-1.043, -0.18, p + s * 0.026] });
      b.box(0.032, 0.028, 0.047, dark, { at: [-1.034, -0.176, p + s * 0.026] });
      b.box(0.31, 0.003, 0.006, '#272923', { at: [-0.874, -0.375, z + s * 0.2] });
      b.cyl(0.018, 0.018, 1.27, 10, gunmetal, { at: [-1.205, 0.305, z + s * 0.361] });
    }
    b.cyl(0.017, 0.017, 0.75, 10, steel, { at: [-0.697, -0.497, z], rot: forward });
  }
}

/** A ribbed equipment case under the avionics, secured to the floor by two ratchet straps. */
function cargo(b: ModelBuilder): void {
  const x = -0.095, z = 2.064;
  pad(b, [x, -0.78, z], [0.91, 0.415, 0.56], 0.036, '#535c49');
  pad(b, [x, -0.526, z], [0.932, 0.082, 0.58], 0.024, '#666f59');
  b.box(0.908, 0.014, 0.565, rubber, { at: [x, -0.575, z] });
  for (const s of [-1, 1]) {
    for (const d of [0.416, 0.227, 0.138]) {
      b.box(0.038, 0.327, 0.034, '#69735a', { at: [x + d * s, -0.784, 1.78] });
    }
    const sx = x + s * 0.327;
    b.box(0.047, 0.499, 0.014, '#b67633', { at: [sx, -0.733, 1.765] });
    b.box(0.047, 0.01, 0.585, '#b67633', { at: [sx, -0.482, z] });
    b.box(0.069, 0.105, 0.035, dark, { at: [sx, -0.698, 1.747] });
    b.box(0.052, 0.079, 0.016, steel, { at: [sx, -0.69, 1.724], rot: [-0.19, 0, 0] });
    b.box(0.055, 0.113, 0.028, dark, { at: [x + 0.188 * s, -0.595, 1.767] });
    b.box(0.042, 0.062, 0.031, steel, { at: [x + 0.188 * s, -0.607, 1.762] });
  }
  b.box(0.212, 0.105, 0.019, dark, { at: [x, -0.72, 1.78] });
  b.box(0.173, 0.024, 0.036, steel, { at: [x, -0.72, 1.746] });
  // Small brass inventory plate.
  b.box(0.15, 0.055, 0.01, brass, { at: [x, -0.868, 1.778] });
  for (const s of [-1, 1]) {
    const end = x + s * 0.418;
    for (const y of [-0.533, -0.939]) {
      b.box(0.097, 0.056, 0.038, gunmetal, { at: [end, y, 1.762] });
      b.box(0.014, 0.056, 0.526, gunmetal, { at: [x + s * 0.463, y, z - 0.046] });
      for (const dx of [-0.026, 0.026]) b.cyl(0.007, 0.007, 0.007, 6, steel, { at: [end + dx, y, 1.742], rot: forward });
    }
    for (const y of [-0.607, -0.69]) {
      const sx = x + (y === -0.607 ? 0.188 : 0.327) * s;
      const sz = y === -0.607 ? 1.744 : 1.705;
      b.box(0.029, 0.044, 0.011, dark, { at: [sx, y, sz] });
      b.box(0.055, 0.013, 0.017, steel, { at: [sx, y, sz - 0.006] });
    }
    for (let i = 0; i < 5; i++) b.box(0.045, 0.005, 0.006, '#61492c', { at: [x + 0.327 * s, -0.798 - 0.02 * i, 1.756] });
  }
}

/** Removable bulkhead panels, exposed cable looms, and a red fire bottle beside the door. */
function bulkhead(b: ModelBuilder): void {
  for (const x of [-1.21, -0.835, 0.343, 0.755, 1.197]) {
    b.box(0.073, 1.955, 0.072, gunmetal, { at: [x, -0.006, 2.415] });
    b.box(0.03, 1.955, 0.02, '#68777c', { at: [x, -0.006, 2.374] });
    for (let i = 0; i < 11; i++) b.cyl(0.009, 0.009, 0.014, 6, steel, { at: [x, -0.9 + 0.18 * i, 2.363], rot: forward });
  }
  for (const y of [-0.68, -0.03, 0.568, 0.9]) {
    b.box(2.48, 0.047, 0.029, gunmetal, { at: [0, y, 2.435] });
    b.box(2.48, 0.009, 0.012, steel, { at: [0, y + 0.016, 2.416] });
  }
  for (const x of [0.55, 0.979, -1.02]) {
    for (const y of [-0.345, 0.269]) {
      pad(b, [x, y, 2.448], [0.323, 0.53, 0.036], 0.017, '#424e54');
      for (let j = 0; j < 6; j++) b.box(0.238, 0.016, 0.022, dark, { at: [x, y + 0.176 - j * 0.03, 2.423], rot: [-0.4, 0, 0] });
    }
  }
  for (let i = 0; i < 3; i++) {
    const x = 0.375 + i * 0.037;
    cable(b, 0.015, [[x, 1, 2.31], [x, 0.63, 2.31], [x, -0.048, 2.31], [x - 0.052, -0.184 - i * 0.04, 2.316],
      [0.19, -0.226 - i * 0.04, 2.32], [-0.41, -0.22 - i * 0.04, 2.3], [-0.53, -0.12, 2.3], [-0.53, 0.04, 2.4]], i === 1 ? '#8f4727' : rubber);
  }
  for (const y of [0.53, 0.147, -0.02]) b.box(0.154, 0.031, 0.048, steel, { at: [0.415, y, 2.305] });
  for (const x of [-0.36, 0.132]) b.box(0.03, 0.154, 0.049, steel, { at: [x, -0.265, 2.3] });
  const x = 0.63, z = 2.262;
  b.cyl(0.085, 0.085, 0.474, 24, '#b0321e', { at: [x, -0.25, z] });
  b.solid(new THREE.SphereGeometry(0.085, 20, 12), '#ce4321', { at: [x, -0.013, z], scale: [1, 0.76, 1] });
  b.cyl(0.034, 0.032, 0.083, 14, brass, { at: [x, 0.081, z] });
  b.box(0.137, 0.024, 0.044, dark, { at: [x + 0.04, 0.125, z], rot: [0, 0, 0.21] });
  cable(b, 0.013, [[x, 0.084, z], [x - 0.094, 0.071, z], [x - 0.117, -0.096, z], [x - 0.106, -0.376, z]]);
  for (const y of [-0.063, -0.393, -0.481]) {
    b.cyl(0.09, 0.09, 0.032, 24, gunmetal, { at: [x, y, z] });
    b.box(0.06, 0.04, 0.145, dark, { at: [x, y, z + 0.126] });
    b.box(0.042, 0.037, 0.027, steel, { at: [x, y, z - 0.09] });
  }
  b.cyl(0.025, 0.025, 0.047, 16, steel, { at: [x, 0.081, z - 0.04], rot: forward });
  b.cyl(0.021, 0.021, 0.006, 16, '#ece5c4', { at: [x, 0.081, z - 0.065], rot: forward });
  b.box(0.003, 0.022, 0.003, '#4e1009', { at: [x, 0.087, z - 0.07], rot: [0, 0, -0.33] });
  b.cyl(0.086, 0.086, 0.133, 24, '#dacdb2', { at: [x, -0.205, z] });
  for (let i = 0; i < 5; i++) b.box(0.065 - i * 0.004, 0.005, 0.006, dark, { at: [x, -0.19 - 0.013 * i, z - 0.085] });
  b.box(0.072, 0.022, 0.006, '#892516', { at: [x, -0.162, z - 0.085] });
}

/**
 * The parked gun exposes the full feed. The two rails follow the edges of the existing links,
 * including their bend into the receiver. The lower collar seats them in the ammunition can.
 */
export function parkedFeed(b: ModelBuilder): void {
  const path = doorGunFeedPath();
  for (const side of [-1, 1]) {
    const rail: XYZ[] = [];
    for (let i = 1; i <= 18; i++) {
      const p = path.getPointAt(i / 18);
      const t = path.getTangentAt(i / 18);
      // Normal to the feed path in the plane of the links.
      rail.push([p.x + t.y * side * 0.026, p.y - t.x * side * 0.026, p.z + 0.062]);
      if (side === 1) {
        b.cyl(0.012, 0.012, 0.008, 12, '#a07942', { at: [p.x, p.y, p.z + 0.067], rot: forward });
        b.cyl(0.005, 0.005, 0.01, 10, '#f2d699', { at: [p.x, p.y, p.z + 0.068], rot: forward });
      }
    }
    cable(b, 0.0055, rail, '#b0b7b8');
  }
  pad(b, [-0.44, -0.56, 0.16], [0.24, 0.22, 0.3], 0.012, '#4a574c');
  b.box(0.25, 0.012, 0.31, '#d9a21a', { at: [-0.44, -0.448, 0.16] });
  b.box(0.34, 0.04, 0.05, gunmetal, { at: [-0.2, -0.6, 0.06] });
  b.box(0.103, 0.031, 0.175, dark, { at: [-0.387, -0.429, 0.15] });
  b.box(0.08, 0.019, 0.157, steel, { at: [-0.385, -0.412, 0.15] });
  for (const side of [-1, 1]) {
    const x = -0.44 + side * 0.083;
    b.box(0.015, 0.2, 0.017, gunmetal, { at: [x, -0.56, 0.313] });
    b.box(0.028, 0.055, 0.012, steel, { at: [x, -0.478, 0.325] });
    b.box(0.018, 0.028, 0.014, dark, { at: [x, -0.479, 0.327] });
  }
  for (let i = 0; i < 3; i++) b.box(0.123, 0.012, 0.016, '#6b756a', { at: [-0.44, -0.575 - 0.027 * i, 0.31] });
  b.box(0.11, 0.036, 0.008, brass, { at: [-0.44, -0.512, 0.313] });
}

export function fitCabin(b: ModelBuilder): void {
  deck(b);
  jumpSeats(b);
  cargo(b);
  bulkhead(b);
}

/** Stencilled markings and dial legends share a small, locally painted atlas and one draw. */
export function cabinMarkings() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  function plate(row: number, x: number, y: number, z: number, w: number, h: number): void {
    const i = positions.length / 3;
    // The forward bulkhead faces -Z. The viewer's right is decreasing X.
    for (const [u, v] of [[0, 0], [0, 1], [1, 1], [1, 0]] as const) {
      positions.push(x + (0.5 - u) * w, y + (0.5 - v) * h, z);
      uv.push(u, 1 - (row + v) / 8);
    }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ceceb2';
  ctx.font = 'bold 54px monospace';
  ctx.fillText('P A C K M U L E', 256, 33);
  plate(0, -0.095, -0.525, 1.771, 0.43, 0.055);
  ctx.fillStyle = '#101619';
  ctx.fillRect(5, 67, 502, 58);
  ctx.fillStyle = '#ffc057';
  ctx.font = 'bold 46px monospace';
  ctx.fillText('CAUTION   28 VDC', 256, 98);
  plate(1, -0.25, 0.045, 2.378, 0.334, 0.043);
  ctx.fillStyle = '#131a1b';
  ctx.font = 'bold 51px monospace';
  ctx.fillText('OP2 • 0482', 256, 162);
  plate(2, -0.095, -0.863, 1.771, 0.19, 0.043);
  ctx.fillStyle = '#99c5bb';
  ctx.font = 'bold 44px monospace';
  for (const [i, title] of ['RPM', 'OIL', 'TEMP', 'HYD', 'FUEL'].entries()) {
    ctx.fillText(title, 256, 224 + i * 64);
    plate(3 + i, -0.62 + 0.18 * i, 0.272, 2.378, 0.197, 0.029);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.68, depthWrite: false });
  return { mesh: new THREE.Mesh(geometry, material), map };
}

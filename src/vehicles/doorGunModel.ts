/** Packmule. Most of the silhouette the gunner sees is the top, in steep perspective. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ModelBuilder, Placement } from '../progression/modelkit';

const BLACK = '#101112', RUBBER = '#1e1f20', GRAPHITE = '#373839', SLATE = '#515355';
const STEEL = '#6a6c6e', EDGE = '#939596';
const Z = [Math.PI / 2, 0, 0] as const;
type XYZ = [number, number, number];

function plate(b: ModelBuilder, color: string, size: XYZ, at: XYZ, radius: number, rot?: XYZ): void {
  b.solid(new RoundedBoxGeometry(...size, 1, radius), color, { at, rot });
}

function bolt(b: ModelBuilder, x: number, y: number, z: number): void {
  b.cyl(0.007, 0.008, 0.002, 12, BLACK, { at: [x, y, z] });
  b.cyl(0.005, 0.0057, 0.003, 6, EDGE, { at: [x, y + 0.002, z] });
  b.cyl(0.0026, 0.0026, 0.0006, 6, RUBBER, { at: [x, y + 0.0035, z] });
}

function cable(b: ModelBuilder, points: XYZ[], radius: number, color: string): void {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  b.solid(new THREE.TubeGeometry(curve, 16, radius, 8), color);
}

/** Shared by the articulated plates and the stowed gun's visible guide rails. */
export function doorGunFeedPath(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.112, 0.032, 0.07), new THREE.Vector3(-0.232, 0.012, 0.08),
    new THREE.Vector3(-0.315, -0.098, 0.1), new THREE.Vector3(-0.383, -0.44, 0.15),
  ]);
}

function feed(b: ModelBuilder): void {
  // Overlap the articulated plates along a constant-speed curve, including the bend under the door.
  const path = doorGunFeedPath();
  for (let i = 0; i <= 18; i++) {
    const p = path.getPointAt(i / 18);
    const v = path.getTangentAt(i / 18);
    const angle = Math.atan2(-v.y, -v.x);
    const at: XYZ = [p.x, p.y, p.z];
    const rot: XYZ = [0, 0, angle];
    b.box(0.035, 0.042, 0.113, RUBBER, { at, rot });
    b.box(0.026, 0.049, 0.12, i % 2 ? SLATE : GRAPHITE, { at, rot });
    b.box(0.019, 0.052, 0.079, SLATE, { at, rot });
    for (const side of [-1, 1]) b.cyl(0.009, 0.009, 0.008, 8, STEEL, { at: [p.x, p.y, p.z + side * 0.06], rot: Z });
  }
}

export function doorGunBody(b: ModelBuilder): void {
  b.cyl(0.05, 0.06, 0.42, 16, GRAPHITE, { at: [0, -0.3, 0] });
  b.cyl(0.083, 0.063, 0.06, 20, SLATE, { at: [0, -0.15, 0] });
  plate(b, GRAPHITE, [0.24, 0.066, 0.31], [0, -0.093, 0.02], 0.015);
  plate(b, BLACK, [0.186, 0.163, 0.35], [0, -0.012, 0.019], 0.037);
  // The cover sits low so the player sees straight over it to the spinning drum.
  plate(b, SLATE, [0.157, 0.074, 0.278], [0, 0.039, 0.003], 0.018);
  plate(b, RUBBER, [0.125, 0.018, 0.226], [0, 0.074, -0.002], 0.008);
  for (let i = 0; i < 9; i++) {
    const z = -0.095 + 0.0195 * i;
    b.box(0.097, 0.007, 0.011, GRAPHITE, { at: [0, 0.085, z], rot: [-0.24, 0, 0] });
    b.box(0.096, 0.002, 0.002, STEEL, { at: [0, 0.089, z + 0.004] });
  }
  for (const side of [-1, 1]) {
    const x = side * 0.069;
    plate(b, SLATE, [0.022, 0.023, 0.26], [x, 0.074, 0.003], 0.005);
    b.box(0.012, 0.002, 0.16, GRAPHITE, { at: [x, 0.086, -0.004] });
    for (const z of [-0.108, 0.101]) bolt(b, x, 0.086, z);
    plate(b, SLATE, [0.024, 0.17, 0.21], [side * 0.103, -0.032, 0.01], 0.01);
    const axle: Placement = { at: [side * 0.117, -0.054, -0.045], rot: [0, 0, Math.PI / 2] };
    b.cyl(0.043, 0.043, 0.019, 20, GRAPHITE, axle);
    b.cyl(0.023, 0.023, 0.025, 8, STEEL, axle);
  }

  // Ribbed side pod, bright end bell and a pair of insulated leads.
  for (const [r, z, d, color] of [
    [0.05, 0.013, 0.236, RUBBER], [0.052, -0.082, 0.026, STEEL], [0.055, 0.109, 0.038, SLATE],
    [0.051, 0.089, 0.008, GRAPHITE], [0.041, 0.132, 0.014, BLACK], [0.028, 0.142, 0.012, STEEL],
    [0.016, 0.15, 0.015, STEEL],
  ] as const) b.cyl(r, r, d, 24, color, { at: [0.125, 0.024, z], rot: Z });
  for (let i = 0; i < 10; i++) b.cyl(0.054, 0.054, 0.007, 20, SLATE, { at: [0.125, 0.024, -0.058 + i * 0.015], rot: Z });
  cable(b, [[0.125, 0.024, 0.15], [0.155, 0.045, 0.192], [0.18, 0.025, 0.24], [0.124, -0.029, 0.273]], 0.009, BLACK);
  cable(b, [[0.105, 0.042, 0.135], [0.106, 0.057, 0.16], [0.078, 0.067, 0.185], [0.064, 0.03, 0.19]], 0.004, RUBBER);
  feed(b);
  plate(b, GRAPHITE, [0.094, 0.092, 0.179], [-0.124, 0.03, 0.051], 0.016);
  plate(b, SLATE, [0.078, 0.016, 0.143], [-0.125, 0.076, 0.049], 0.006);
  b.box(0.058, 0.002, 0.084, BLACK, { at: [-0.125, 0.085, 0.046] });
  for (let i = 0; i < 6; i++) b.box(0.05, 0.004, 0.007, GRAPHITE, { at: [-0.125, 0.087, 0.012 + i * 0.013], rot: [-0.32, 0, 0] });
  for (const z of [-0.007, 0.103]) bolt(b, -0.125, 0.084, z);

  // Rear bridge and recessed instrument panel between the two handgrips.
  plate(b, GRAPHITE, [0.291, 0.042, 0.063], [0, -0.023, 0.261], 0.012);
  plate(b, SLATE, [0.166, 0.133, 0.089], [0, 0.004, 0.169], 0.018);
  for (const side of [-1, 1]) bolt(b, side * 0.068, 0.07, 0.164);
  plate(b, BLACK, [0.127, 0.103, 0.054], [0, 0.018, 0.203], 0.012);
  plate(b, GRAPHITE, [0.117, 0.065, 0.019], [0, 0.046, 0.226], 0.006, [-0.55, 0, 0]);
  b.box(0.102, 0.047, 0.004, BLACK, { at: [0, 0.052, 0.235], rot: [-0.55, 0, 0] });
  for (const side of [-1, 1]) {
    const x = side * 0.122;
    plate(b, SLATE, [0.044, 0.05, 0.14], [side * 0.093, -0.022, 0.193], 0.009, [0, side * 0.35, 0]);
    b.cyl(0.025, 0.023, 0.132, 16, RUBBER, { at: [x, 0.057, 0.269] });
    for (let i = 0; i < 9; i++) b.cyl(0.027, 0.027, 0.007, 16, BLACK, { at: [x, 0.013 + i * 0.011, 0.269] });
    b.cyl(0.031, 0.026, 0.007, 24, SLATE, { at: [x, 0.108, 0.269] });
    b.cyl(0.03, 0.031, 0.017, 24, GRAPHITE, { at: [x, 0.12, 0.269] });
    b.cyl(0.0308, 0.0308, 0.003, 24, BLACK, { at: [x, 0.119, 0.269] });
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      b.box(0.007, 0.016, 0.004, SLATE, { at: [x + Math.sin(a) * 0.03, 0.12, 0.269 + Math.cos(a) * 0.03], rot: [0, a, 0] });
    }
    b.cyl(0.026, 0.028, 0.004, 20, STEEL, { at: [x, 0.131, 0.269] });
    b.cyl(0.021, 0.022, 0.004, 20, BLACK, { at: [x, 0.135, 0.269] });
    b.cyl(0.013, 0.016, 0.003, 12, GRAPHITE, { at: [x, 0.138, 0.269] });
    bolt(b, x, 0.14, 0.269);
    plate(b, GRAPHITE, [0.051, 0.029, 0.064], [0.84 * x, 0.114, 0.235], 0.008);
    plate(b, RUBBER, [0.021, 0.014, 0.033], [0.76 * x, 0.128, 0.226], 0.004);
    for (let i = 0; i < 3; i++) b.box(0.017, 0.002, 0.003, GRAPHITE, { at: [0.76 * x, 0.135, 0.218 + 0.008 * i] });
  }
}

export function doorGunDrum(b: ModelBuilder): void {
  const band = (r: number, length: number, z: number, color: string) =>
    b.cyl(r, r, length, 32, color, { at: [0, 0, z], rot: Z });
  band(0.087, 0.083, -0.172, GRAPHITE);
  band(0.092, 0.014, -0.144, STEEL);
  band(0.09, 0.013, -0.196, BLACK);
  band(0.085, 0.009, -0.213, EDGE);
  for (let i = 0; i < 6; i++) {
    const angle = Math.PI * i / 3;
    const x = Math.cos(angle) * 0.052, y = Math.sin(angle) * 0.052;
    const tube = (r: number, d: number, z: number, color: string) =>
      b.cyl(r, r, d, 16, color, { at: [x, y, z], rot: Z });
    tube(0.02, 0.774, -0.6, i % 2 ? SLATE : STEEL);
    tube(0.024, 0.076, -0.246, GRAPHITE);
    tube(0.0245, 0.011, -0.28, STEEL);
    tube(0.023, 0.042, -0.979, GRAPHITE);
    tube(0.0235, 0.006, -0.996, EDGE);
    tube(0.016, 0.003, -1, BLACK);
  }
  for (const z of [-0.36, -0.67, -0.933]) {
    band(0.078, 0.05, z, BLACK);
    for (const offset of [-0.021, 0.021]) band(0.081, 0.007, z + offset, STEEL);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      b.box(0.027, 0.009, 0.025, i % 4 === 0 ? STEEL : GRAPHITE, {
        at: [-Math.sin(a) * 0.078, Math.cos(a) * 0.078, z], rot: [0, 0, a],
      });
    }
  }
}

/**
 * THE BRINE HAULER, drawn: an armoured salt tanker in two halves, a long-nosed tractor and the tank it drags.
 *
 * Everything is drawn nose along +Z, like the driveable fleet, inside a holder turned half round, so the two roots face -Z like the
 * rest of the convoy. The tractor's origin is on the ground midway between its axles; the trailer's is on the ground under its bogie,
 * with the kingpin `HITCH_LENGTH` ahead. Whatever can be shot off is its own group, so it can leave in one piece.
 */
import * as THREE from 'three';
import type { ModelMaterials } from '../../progression/modelkit';
import { shell, pipe } from '../../vehicles/aero';
import { hull } from '../../vehicles/loft';
import { buildRiderRig, setRiderAccent, type RiderRig } from '../../vehicles/drive/riders';
import { VehicleBuilder } from '../../vehicles/drive/textures';

const RUST = '#8c3324';
const RUST_DARK = '#5c241b';
const BONE = '#cdbf9a';
const SALT = '#ebe7dc';
const IRON = '#33373b';
const STEEL = '#5b646c';
const BLACK = '#17191b';
const BRASS = '#b0873e';
const HAZARD = '#d59a2c';
const TYRE = '#1b1c1e';

type V3 = readonly [number, number, number];
const ALONG_X: V3 = [0, 0, Math.PI / 2];
const ALONG_Z: V3 = [Math.PI / 2, 0, 0];

/** Bogie to kingpin. */
export const HITCH_LENGTH = 7.8;
/** The tractor's fifth wheel, behind its middle. */
export const HITCH_BACK = 2.7;
export const HAULER_WHEEL = 0.84;
/** Height the blade is carried at. It digs in about half a metre lower. */
export const PLOUGH_CARRY = 0.95;

/** A flat plate cut to a profile, with a rolled edge, and holes cut in it. The profile is in x and y, the thickness in z. */
function plate(points: readonly (readonly [number, number])[], depth: number, bevel = 0.03, holes: readonly (readonly (readonly [number, number])[])[] = []): THREE.BufferGeometry {
  const trace = (p: THREE.Path, pts: readonly (readonly [number, number])[]) => {
    pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    p.closePath();
  };
  const shape = new THREE.Shape();
  trace(shape, points);
  for (const h of holes) {
    const path = new THREE.Path();
    trace(path, h);
    shape.holes.push(path);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, bevel - depth / 2);
  return g;
}

const slot = (x: number, y: number, w: number, h: number): readonly (readonly [number, number])[] => [
  [x - w / 2 + h * 0.3, y - h / 2], [x - w / 2, y], [x - w / 2 + h * 0.3, y + h / 2],
  [x + w / 2 - h * 0.3, y + h / 2], [x + w / 2, y], [x + w / 2 - h * 0.3, y - h / 2],
];

/** A tyre with a real shoulder, chevron lugs, and a dished rim bolted into it. `wide` is a pair of them. */
function wheel(materials: ModelMaterials, wide: number): THREE.Group {
  const R = HAULER_WHEEL;
  const b = new VehicleBuilder();
  const w = wide / 2;
  const profile = [
    [0.5, -w * 0.82], [0.62, -w], [0.8, -w * 0.98], [0.93, -w * 0.84], [0.965, -w * 0.4], [0.965, w * 0.4], [0.93, w * 0.84], [0.8, w * 0.98], [0.62, w], [0.5, w * 0.82],
  ].map(([r, y]) => new THREE.Vector2(r! * R, y!));
  b.solid(new THREE.LatheGeometry(profile, 26), TYRE, { rot: ALONG_X }, 'tread');
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    for (const s of [-1, 1]) {
      b.box(w * 0.92, 0.075, 0.13, '#26282b', {
        at: [s * w * 0.47, Math.cos(a + s * 0.09) * R * 0.965, Math.sin(a + s * 0.09) * R * 0.965], rot: [a + s * 0.09, s * 0.42, 0],
      }, 'tread');
    }
  }
  // The rim is a drum with a cone pressed into each face, a painted lip and a ring of nuts.
  b.cyl(R * 0.53, R * 0.53, w * 1.66, 24, IRON, { rot: ALONG_X });
  for (const s of [-1, 1]) {
    b.solid(new THREE.TorusGeometry(R * 0.5, 0.036, 8, 26), s > 0 ? BONE : STEEL, { at: [s * w * 0.84, 0, 0], rot: [0, Math.PI / 2, 0] }, 'metal');
    b.cyl(R * 0.2, R * 0.38, 0.14, 18, RUST_DARK, { at: [s * (w * 0.84 + 0.05), 0, 0], rot: [0, 0, -s * Math.PI / 2] }, 'armor');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.cyl(0.032, 0.032, 0.07, 6, BRASS, { at: [s * (w * 0.84 + 0.03), Math.cos(a) * R * 0.43, Math.sin(a) * R * 0.43], rot: ALONG_X });
    }
    b.cyl(0.08, 0.1, 0.1, 12, BRASS, { at: [s * (w * 0.84 + 0.15), 0, 0], rot: [0, 0, -s * Math.PI / 2] });
  }
  return b.build(materials);
}

/** What is left on the axle once the tyre has gone: a bent rim and two rags of rubber. */
function bareRim(materials: ModelMaterials, wide: number): THREE.Group {
  const R = HAULER_WHEEL;
  const b = new VehicleBuilder();
  b.solid(new THREE.LatheGeometry([[0.3, -wide * 0.36], [0.58, -wide * 0.42], [0.5, -wide * 0.2], [0.48, wide * 0.2], [0.6, wide * 0.42], [0.3, wide * 0.36]].map(([r, y]) => new THREE.Vector2(r! * R, y!)), 16), STEEL, { rot: [0, 0.05, Math.PI / 2 + 0.06] }, 'metal');
  for (let i = 0; i < 5; i++) b.box(wide * 0.5, 0.05, 0.3, TYRE, { at: [0, Math.cos(i * 1.3) * R * 0.66, Math.sin(i * 1.3) * R * 0.66], rot: [i * 1.3 + 0.5, 0.3, 0] }, 'tread');
  return b.build(materials);
}

function bolts(b: VehicleBuilder, pts: readonly V3[], rot: V3, size = 0.035): void {
  for (const at of pts) b.cyl(size, size * 1.15, 0.05, 6, BRASS, { at, rot });
}

function buildFrameAndCab(b: VehicleBuilder): void {
  // Two pressed channel rails, cross-members, a belly pan.
  for (const s of [-1, 1]) {
    b.solid(plate([[-4.2, -0.17], [4.1, -0.17], [4.35, 0.02], [4.1, 0.17], [-4.05, 0.17], [-4.2, 0.05]], 0.13, 0.025, [slot(-3, 0, 0.6, 0.14), slot(-0.9, 0, 0.6, 0.14), slot(1.1, 0, 0.6, 0.14)]), IRON, { at: [s * 0.52, 1.02, 0], rot: [0, -Math.PI / 2, 0] }, 'metal');
  }
  for (const z of [-3.6, -1.6, 0.4, 2.2]) b.cyl(0.09, 0.09, 1.1, 10, STEEL, { at: [0, 1.02, z], rot: ALONG_X });
  // Fifth wheel.
  b.cyl(0.62, 0.66, 0.12, 20, IRON, { at: [0, 1.34, -HITCH_BACK] });
  b.solid(new THREE.TorusGeometry(0.5, 0.045, 8, 22), STEEL, { at: [0, 1.41, -HITCH_BACK], rot: ALONG_Z }, 'metal');

  // The long nose: bonnet, its spine, side louvres.
  b.solid(hull([
    { z: 0.7, w: 1.12, top: 2.42, bottom: 1.1 },
    { z: 2.2, w: 1.04, top: 2.3, bottom: 1.12 },
    { z: 3.55, w: 0.96, top: 2.12, bottom: 1.14 },
    { z: 3.72, w: 0.9, top: 2.04, bottom: 1.2 },
  ]), RUST, {}, 'armor', false);
  b.solid(shell([[0.7, 0.2, 2.52, 2.3], [2.3, 0.17, 2.43, 2.2], [3.6, 0.1, 2.2, 2.04]], 0.7, 14), BONE);
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    b.box(0.05, 0.42, 0.09, BLACK, { at: [s * (1.075 - i * 0.012), 1.78, 1.15 + i * 0.32], rot: [0.42, 0, 0] }, 'metal');
  }

  // Cab: lofted armour with a raked screen, a visor over it and a sleeper box behind.
  b.solid(hull([
    { z: -1.35, w: 1.34, top: 3.2, bottom: 1.15 },
    { z: -0.6, w: 1.42, top: 3.36, bottom: 1.05 },
    { z: 0.28, w: 1.42, top: 3.3, bottom: 1.05 },
    { z: 0.98, w: 1.3, top: 2.42, bottom: 1.05 },
  ]), RUST_DARK, {}, 'armor', false);
  b.solid(plate([[-1.18, 0], [1.18, 0], [0.98, 0.72], [-0.98, 0.72]], 0.05, 0.015), '#120d08', { at: [0, 2.47, 0.94], rot: [-0.67, 0, 0] }, 'canopy');
  b.solid(plate([[-1.44, 0], [1.44, 0], [1.28, 0.42], [-1.28, 0.42]], 0.07, 0.025), BONE, { at: [0, 3.22, 0.62], rot: [-1.25, 0, 0] });
  for (const s of [-1, 1]) {
    // Doors: a plate with a firing slit, a hinge, a step under it.
    b.solid(plate([[-0.62, -0.75], [0.62, -0.75], [0.62, 0.35], [0.42, 0.78], [-0.62, 0.78]], 0.08, 0.025, [slot(-0.06, 0.45, 0.62, 0.16)]), RUST, { at: [s * 1.45, 2.05, -0.12], rot: [0, s * Math.PI / 2, 0] });
    for (const y of [1.55, 2.5]) b.cyl(0.05, 0.05, 0.2, 8, STEEL, { at: [s * 1.5, y, 0.5] });
    b.solid(plate([[-0.75, -0.05], [0.75, -0.05], [0.7, 0.05], [-0.7, 0.05]], 0.34, 0.02), STEEL, { at: [s * 1.38, 0.86, -0.1] , rot: [0, Math.PI / 2, 0] }, 'metal');
    // Front mudguard, following the tyre.
    const arc = new THREE.Shape();
    arc.absarc(0, 0, 1.16, 0.16, Math.PI - 0.32, false);
    arc.absarc(0, 0, 1.07, Math.PI - 0.32, 0.16, true);
    arc.closePath();
    b.solid(new THREE.ExtrudeGeometry(arc, { depth: 0.62, curveSegments: 14, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }), RUST_DARK, { at: [s * 1.3 - 0.31, HAULER_WHEEL, 2.7], rot: [0, Math.PI / 2, 0] });
    // Stacks: a heat shield with slots, a flared mouth, a clamp.
    b.cyl(0.13, 0.13, 3.0, 14, STEEL, { at: [s * 1.24, 2.95, -1.62] });
    b.cyl(0.185, 0.15, 0.34, 14, BLACK, { at: [s * 1.24, 4.58, -1.64], rot: [-0.12, 0, 0] });
    for (let i = 0; i < 5; i++) b.solid(new THREE.TorusGeometry(0.19, 0.03, 6, 16), i % 2 ? BONE : IRON, { at: [s * 1.24, 2.1 + i * 0.42, -1.62], rot: ALONG_Z }, 'metal');
    b.solid(pipe([[s * 1.24, 1.5, -1.62], [s * 1.18, 1.18, -1.4], [s * 0.7, 1.12, -0.9]], 0.12), IRON, {}, 'metal');
    // Diesel tank, strapped.
    b.solid(new THREE.CapsuleGeometry(0.33, 0.8, 6, 16), STEEL, { at: [s * 1.1, 1.05, -1.1], rot: ALONG_Z }, 'metal');
    for (const z of [-1.4, -0.8]) b.solid(new THREE.TorusGeometry(0.345, 0.025, 6, 18), BRASS, { at: [s * 1.1, 1.05, z] }, 'metal');
    // Horns of welded pipe: the Saltbloods' own touch.
    b.solid(pipe([[s * 0.8, 2.06, 3.2], [s * 1.45, 2.42, 3.6], [s * 1.62, 3.0, 3.72], [s * 1.46, 3.42, 3.9]], 0.07), BONE, {}, 'armor');
  }
  // Air cleaner and a roof rail.
  b.cyl(0.24, 0.24, 0.62, 14, IRON, { at: [1.24, 2.62, 1.22] });
  b.solid(new THREE.SphereGeometry(0.25, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), STEEL, { at: [1.24, 2.92, 1.22] }, 'metal');
}

function buildTank(b: VehicleBuilder): void {
  const y = 2.78, r = 1.36;
  const tank = (z0: number, z1: number, rad: number): THREE.BufferGeometry => shell([
    [z0 - 0.42, rad * 0.3, y + rad * 0.3, y - rad * 0.3], [z0 - 0.3, rad * 0.68, y + rad * 0.68, y - rad * 0.68], [z0, rad * 0.95, y + rad * 0.95, y - rad * 0.95],
    [z0 + 0.22, rad, y + rad, y - rad], [z1 - 0.22, rad, y + rad, y - rad], [z1, rad * 0.95, y + rad * 0.95, y - rad * 0.95],
    [z1 + 0.3, rad * 0.68, y + rad * 0.68, y - rad * 0.68], [z1 + 0.42, rad * 0.3, y + rad * 0.3, y - rad * 0.3],
  ], 1, 28);
  b.solid(tank(-2.2, 8.4, r), BONE);
  // A crimson belt round its middle, hoops with bolts through them, a salt line where it leaks.
  b.solid(new THREE.CylinderGeometry(r + 0.018, r + 0.018, 1.5, 28, 1, true), RUST, { at: [0, y, 3.1], rot: ALONG_Z });
  for (const z of [-1.9, 0.2, 2.3, 3.9, 6, 8.1]) {
    b.solid(new THREE.TorusGeometry(r + 0.03, 0.055, 6, 30), IRON, { at: [0, y, z] }, 'metal');
    for (const s of [-1, 1]) bolts(b, [[s * (r + 0.09), y + 0.12, z], [s * (r + 0.09), y - 0.12, z]], ALONG_X, 0.04);
  }
  // The Salt King's mark on each flank: a cut hexagon round a crystal.
  const hex = (rad: number) => Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3) * rad, Math.sin(i * Math.PI / 3) * rad] as const);
  for (const s of [-1, 1]) {
    b.solid(plate(hex(0.56), 0.06, 0.015, [hex(0.42)]), SALT, { at: [s * (r + 0.05), y, 3.1], rot: [0, s * Math.PI / 2, 0] });
    b.solid(new THREE.OctahedronGeometry(0.27), SALT, { at: [s * (r + 0.05), y, 3.1], scale: [0.25, 1.15, 0.8] }, 'armor', false);
  }
  // Manways and the catwalk along the top.
  for (const z of [0.4, 5.2]) {
    b.cyl(0.36, 0.4, 0.22, 18, IRON, { at: [0, y + r + 0.08, z] });
    b.solid(new THREE.TorusGeometry(0.2, 0.03, 6, 14), HAZARD, { at: [0, y + r + 0.22, z], rot: ALONG_Z }, 'metal');
  }
  b.solid(plate([[-5.1, 0], [5.1, 0], [5.0, 0.05], [-5.0, 0.05]], 0.5, 0.012), STEEL, { at: [0.62, y + r - 0.16, 3], rot: [0, Math.PI / 2, 0] }, 'metal');
  b.solid(pipe([[0.86, y + r + 0.5, -2], [0.9, y + r + 0.62, 0.5], [0.9, y + r + 0.62, 5.5], [0.86, y + r + 0.5, 8]], 0.035), HAZARD, {}, 'metal');
  for (let i = 0; i < 6; i++) b.cyl(0.026, 0.026, 0.7, 8, HAZARD, { at: [0.88, y + r + 0.26, -1.5 + i * 1.8] });
  // Saddles, spine, landing legs, bogie beam.
  for (const z of [-1.2, 1.4, 4.6, 7.4]) {
    b.solid(plate([[-1.2, 0.55], [-0.7, 0], [0.7, 0], [1.2, 0.55], [1.02, 0.66], [0.55, 0.28], [-0.55, 0.28], [-1.02, 0.66]], 0.2, 0.025), IRON, { at: [0, 1.3, z] }, 'metal');
  }
  for (const s of [-1, 1]) {
    b.solid(plate([[-2.3, 0], [8.5, 0], [8.3, 0.24], [-2.1, 0.24]], 0.12, 0.02, [slot(0.8, 0.12, 0.7, 0.1), slot(3.1, 0.12, 0.7, 0.1), slot(5.4, 0.12, 0.7, 0.1)]), IRON, { at: [s * 0.5, 1.2, 0], rot: [0, -Math.PI / 2, 0] }, 'metal');
    b.cyl(0.08, 0.08, 0.7, 10, STEEL, { at: [s * 0.72, 0.95, 5.7] });
    b.cyl(0.18, 0.2, 0.06, 12, IRON, { at: [s * 0.72, 0.6, 5.7] });
    // Skirt armour, lightened with cut-outs, hung on brackets.
    b.solid(plate(
      [[-1.5, 0.1], [-1.2, -0.42], [3.4, -0.42], [3.7, 0.1], [3.7, 0.62], [-1.5, 0.62]], 0.07, 0.022,
      [slot(-0.4, 0.1, 0.9, 0.3), slot(1.1, 0.1, 0.9, 0.3), slot(2.6, 0.1, 0.9, 0.3)],
    ), RUST, { at: [s * 1.36, 1.24, 3.4], rot: [0, -Math.PI / 2, 0] });
    for (const z of [2.6, 4.6, 6.4]) b.box(0.4, 0.06, 0.08, STEEL, { at: [s * 1.2, 1.78, z], rot: [0, 0, s * 0.3] }, 'metal');
    for (const z of [-0.72, 0.72]) {
      const arc = new THREE.Shape();
      arc.absarc(0, 0, 1.04, 0.5, Math.PI - 0.5, false);
      arc.absarc(0, 0, 0.98, Math.PI - 0.5, 0.5, true);
      arc.closePath();
      b.solid(new THREE.ExtrudeGeometry(arc, { depth: 0.74, curveSegments: 10, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1 }), RUST_DARK, { at: [s * 1.18 - 0.37, HAULER_WHEEL, z], rot: [0, Math.PI / 2, 0] });
    }
  }
  // Tail: a ladder, a valve wheel, a hose, two lamps.
  for (const s of [-1, 1]) {
    b.cyl(0.03, 0.03, 2.5, 8, HAZARD, { at: [s * 0.24 - 0.5, 2.5, -2.72] });
    b.glow(new THREE.CapsuleGeometry(0.07, 0.16, 4, 8), '#ff2a18', 2.6, { at: [s * 1.02, 1.55, -2.5], rot: ALONG_X });
  }
  for (let i = 0; i < 7; i++) b.cyl(0.024, 0.024, 0.48, 6, HAZARD, { at: [-0.5, 1.45 + i * 0.34, -2.72], rot: ALONG_X });
  b.solid(new THREE.TorusGeometry(0.26, 0.035, 8, 18), RUST, { at: [0.55, 2.0, -2.8] }, 'metal');
  b.solid(pipe([[0.55, 1.95, -2.6], [0.75, 1.4, -2.85], [0.2, 1.05, -2.8], [-0.4, 1.3, -2.7]], 0.09), BLACK, {}, 'metal');
}

function buildGrille(b: VehicleBuilder): void {
  const ring = [[-0.92, -0.46], [0.92, -0.46], [0.84, 0.44], [0.55, 0.54], [-0.55, 0.54], [-0.84, 0.44]] as const;
  b.solid(plate(ring, 0.16, 0.035, [[[-0.76, -0.34], [0.76, -0.34], [0.7, 0.34], [0.48, 0.42], [-0.48, 0.42], [-0.7, 0.34]]]), STEEL, { at: [0, 1.62, 3.78] }, 'metal');
  for (let i = -5; i <= 5; i++) b.solid(new THREE.CapsuleGeometry(0.036, 0.62 - Math.abs(i) * 0.012, 4, 8), i % 2 ? BONE : STEEL, { at: [i * 0.128, 1.62, 3.82] }, 'metal');
  b.solid(new THREE.OctahedronGeometry(0.17), SALT, { at: [0, 2.2, 3.84], scale: [0.7, 1.3, 0.5] }, 'armor', false);
  bolts(b, [[-0.82, 1.24, 3.87], [0.82, 1.24, 3.87], [-0.76, 2.0, 3.87], [0.76, 2.0, 3.87]], ALONG_Z);
}

/** The slab over the windscreen: two slits, a hinge along the top, and somebody's idea of teeth. */
function buildCabPlate(b: VehicleBuilder): void {
  b.solid(plate(
    [[-1.3, -0.62], [1.3, -0.62], [1.36, -0.2], [1.1, 0.56], [-1.1, 0.56], [-1.36, -0.2]], 0.12, 0.035,
    [slot(-0.56, 0.12, 0.84, 0.15), slot(0.56, 0.12, 0.84, 0.15)],
  ), BONE);
  for (let i = 0; i < 7; i++) b.solid(plate([[-0.13, 0], [0.13, 0], [0, -0.26]], 0.09, 0.02), i % 2 ? RUST : SALT, { at: [-1.02 + i * 0.34, -0.6, 0.02] });
  b.cyl(0.06, 0.06, 2.1, 12, IRON, { at: [0, 0.58, -0.02], rot: ALONG_X });
  bolts(b, [[-1.18, -0.3, 0.07], [1.18, -0.3, 0.07], [-0.98, 0.42, 0.07], [0.98, 0.42, 0.07], [0, 0.42, 0.07], [0, -0.3, 0.07]], ALONG_Z, 0.045);
}

/** Two curved wings meeting at a prow, a toothed edge, rams to drop it. The pivot is on the frame, behind the blade. */
function buildPlough(b: VehicleBuilder): void {
  const H = 0.62;
  const section: (readonly [number, number])[] = [];
  for (const r of [H, H - 0.06]) for (let k = 0; k <= 8; k++) {
    const a = -0.62 + ((r === H ? k : 8 - k) / 8) * 1.75;
    section.push([H - Math.cos(a) * r, Math.sin(a) * r]);
  }
  const SWEEP = 0.4;
  for (const s of [-1, 1]) {
    b.solid(plate(section, 1.74, 0.018), RUST, { at: [s * 0.8, 0, 1.02], rot: [0, -Math.PI / 2 + s * SWEEP, 0] });
    // Stiffeners up the back, teeth along the edge, paint across the face.
    for (let i = 0; i < 6; i++) {
      const u = 0.1 + i * 0.3;
      const at = (y: number, out: number): V3 => [s * (u * Math.cos(SWEEP) + out * Math.sin(SWEEP)), y, 1.36 - u * Math.sin(SWEEP) + out * Math.cos(SWEEP)];
      b.solid(plate([[-0.11, 0.18], [0.11, 0.18], [0.045, -0.2], [-0.045, -0.2]], 0.09, 0.018), STEEL, { at: at(-0.42, -0.2), rot: [-0.4, s * SWEEP, 0] }, 'metal');
      if (i % 2 === 0) b.solid(plate([[-0.14, -0.22], [0.02, -0.22], [0.14, 0.22], [-0.02, 0.22]], 0.02, 0.005), HAZARD, { at: at(0.02, -0.33), rot: [0, s * SWEEP, 0] });
    }
    b.solid(pipe([[s * 0.52, 0.02, -0.4], [s * 0.6, 0.02, 0.2], [s * 0.66, 0.02, 0.74]], 0.09), IRON, {}, 'metal');
    b.cyl(0.05, 0.05, 0.8, 10, STEEL, { at: [s * 0.36, 0.3, 0.3], rot: [1.25, 0, 0] });
    b.cyl(0.085, 0.085, 0.44, 12, BRASS, { at: [s * 0.36, 0.38, 0.05], rot: [1.25, 0, 0] });
  }
  b.solid(plate([[-0.09, -0.5], [0.09, -0.5], [0.13, 0.5], [0, 0.72], [-0.13, 0.5]], 0.2, 0.04), BONE, { at: [0, 0.02, 1.4] });
}

/** Four launch tubes in a cradle, drawn for the left side (+X) with the tubes angled out and up. */
function buildLauncher(b: VehicleBuilder, s: number): void {
  b.solid(plate([[-1.02, -0.3], [1.02, -0.3], [1.1, 0.12], [0.86, 0.34], [-0.86, 0.34], [-1.1, 0.12]], 0.1, 0.025, [slot(-0.5, 0, 0.6, 0.18), slot(0.5, 0, 0.6, 0.18)]), IRON, { rot: [0, s * Math.PI / 2, 0] }, 'metal');
  for (let i = 0; i < 4; i++) {
    const z = -0.78 + i * 0.52;
    b.cyl(0.165, 0.165, 0.86, 16, i % 2 ? RUST : BONE, { at: [s * 0.36, 0.2, z], rot: [0, 0, -s * 0.95] });
    b.solid(new THREE.TorusGeometry(0.17, 0.03, 8, 18), BRASS, { at: [s * 0.71, 0.45, z], rot: [0, s * Math.PI / 2, -s * -0.62] }, 'metal');
    b.cyl(0.115, 0.115, 0.04, 14, BLACK, { at: [s * 0.7, 0.44, z], rot: [0, 0, -s * 0.95] });
  }
  b.solid(pipe([[0, -0.2, -0.9], [s * 0.3, -0.34, -0.3], [s * 0.3, -0.34, 0.3], [0, -0.2, 0.9]], 0.045), HAZARD, {}, 'metal');
}

function buildRoofGun(fixed: VehicleBuilder, barrels: VehicleBuilder): void {
  fixed.cyl(0.62, 0.68, 0.16, 22, IRON, { at: [0, 0.08, 0] });
  fixed.solid(new THREE.TorusGeometry(0.6, 0.05, 8, 24), STEEL, { at: [0, 0.17, 0], rot: ALONG_Z }, 'metal');
  for (const s of [-1, 1]) {
    fixed.solid(plate([[-0.2, 0], [0.24, 0], [0.12, 0.52], [-0.08, 0.52]], 0.08, 0.02), STEEL, { at: [s * 0.24, 0.16, 0.2], rot: [0, Math.PI / 2, 0] }, 'metal');
    fixed.solid(plate([[0.06, -0.24], [0.62, -0.34], [0.82, 0.1], [0.58, 0.52], [0.06, 0.42]].map(([x, y]) => [x! * s, y!] as const), 0.06, 0.02, [slot(s * 0.42, 0.18, 0.3, 0.11)]), RUST, { at: [0, 0.66, 0.5], rot: [-0.1, s * 0.22, 0] });
  }
  fixed.solid(hull([{ z: -0.42, w: 0.2, top: 0.82, bottom: 0.5 }, { z: 0.36, w: 0.2, top: 0.84, bottom: 0.52 }, { z: 0.6, w: 0.13, top: 0.78, bottom: 0.56 }]), IRON, {}, 'metal', false);
  fixed.box(0.3, 0.26, 0.4, '#4a5238', { at: [-0.42, 0.52, -0.08] });
  for (const s of [-1, 1]) {
    barrels.cyl(0.052, 0.06, 1.5, 12, IRON, { at: [s * 0.1, 0.67, 1.28], rot: ALONG_Z });
    for (let i = 0; i < 5; i++) barrels.solid(new THREE.TorusGeometry(0.075, 0.018, 6, 12), STEEL, { at: [s * 0.1, 0.67, 0.8 + i * 0.16] }, 'metal');
    barrels.cyl(0.085, 0.07, 0.2, 12, BLACK, { at: [s * 0.1, 0.67, 2.04], rot: ALONG_Z });
  }
}

/** A jagged hole punched outward through the tank, with the plate peeled back round it. */
function buildWound(b: VehicleBuilder, s: number): void {
  b.solid(new THREE.CircleGeometry(0.46, 9), '#0b1418', { at: [s * 1.385, 2.78, 0], rot: [0, s * Math.PI / 2, 0] }, 'canopy', false);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const long = 0.24 + (i % 3) * 0.1;
    b.solid(plate([[-0.15, 0], [0.15, 0], [0.03 + (i % 2) * 0.06, long]], 0.035, 0.008), i % 2 ? BONE : STEEL, {
      at: [s * 1.4, 2.78 + Math.sin(a) * 0.44, Math.cos(a) * 0.44], rot: [Math.PI / 2 - a, 0, -s * 0.9],
    }, 'metal');
  }
}

export interface HaulerModel {
  readonly tractor: THREE.Group;
  readonly trailer: THREE.Group;
  /** What rides on the springs, inside each root. */
  readonly tractorBody: THREE.Group;
  readonly trailerBody: THREE.Group;
  /** Front left, front right, drive left, drive right, bogie left, bogie right. Each is every tyre at that corner. */
  readonly tyres: readonly (readonly THREE.Group[])[];
  readonly rims: readonly (readonly THREE.Group[])[];
  readonly plough: THREE.Group;
  readonly grille: THREE.Group;
  readonly cabPlate: THREE.Group;
  readonly gun: THREE.Group;
  readonly gunBarrels: THREE.Group;
  readonly gunner: RiderRig;
  readonly driver: RiderRig;
  readonly launchers: readonly [THREE.Group, THREE.Group];
  readonly wounds: readonly [THREE.Group, THREE.Group];
  /** The fire behind the grille, and the mouths of the launchers and lamps: each brightens as a warning. */
  readonly furnace: THREE.MeshBasicMaterial;
  readonly mouths: readonly [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial];
  readonly lamps: THREE.MeshBasicMaterial;
  dispose(): void;
}

export function buildHaulerModel(materials: ModelMaterials): HaulerModel {
  const own: { dispose(): void }[] = [];
  const unit = (name: string) => {
    const root = new THREE.Group();
    root.name = name;
    root.rotation.order = 'YXZ';
    const body = new THREE.Group();
    const holder = new THREE.Group();
    holder.rotation.y = Math.PI;
    // Wheels hang on the root's holder and not on the body, so they stay on the sand while the body moves over them.
    const axles = new THREE.Group();
    axles.rotation.y = Math.PI;
    body.add(holder);
    root.add(body, axles);
    return { root, body, holder, axles };
  };
  const made = (into: THREE.Object3D, build: (b: VehicleBuilder) => void, at: V3 = [0, 0, 0]): THREE.Group => {
    const b = new VehicleBuilder();
    build(b);
    const g = b.build(materials);
    g.traverse(o => { if ((o as THREE.Mesh).isMesh) own.push((o as THREE.Mesh).geometry); });
    g.position.set(...at);
    into.add(g);
    return g;
  };
  const lit = (color: number): THREE.MeshBasicMaterial => {
    const m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    own.push(m);
    return m;
  };
  const lamp = (into: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, at: V3, rot: V3 = [0, 0, 0]): void => {
    const m = new THREE.Mesh(geo, mat);
    own.push(geo);
    m.position.set(...at);
    m.rotation.set(...rot);
    into.add(m);
  };

  const tr = unit('desert.hauler.tractor');
  const tl = unit('desert.hauler.trailer');

  made(tr.holder, buildFrameAndCab);
  const grille = made(tr.holder, buildGrille);
  const cabPlate = made(tr.holder, buildCabPlate, [0, 2.78, 1.0]);
  cabPlate.rotation.x = -0.6;
  const plough = made(tr.holder, buildPlough, [0, PLOUGH_CARRY, 4.0]);
  const furnace = lit(0xff5a18);
  lamp(tr.holder, new THREE.PlaneGeometry(1.42, 0.72), furnace, [0, 1.62, 3.73]);
  const lamps = lit(0xffe2a8);
  for (const s of [-1, 1]) {
    lamp(tr.holder, new THREE.CylinderGeometry(0.13, 0.13, 0.05, 18), lamps, [s * 1.18, 1.78, 3.66], ALONG_Z);
    lamp(tr.holder, new THREE.CylinderGeometry(0.09, 0.09, 0.05, 16), lamps, [s * 0.42, 3.5, 0.42], ALONG_Z);
  }
  made(tr.holder, b => {
    for (const s of [-1, 1]) {
      b.cyl(0.18, 0.12, 0.2, 18, IRON, { at: [s * 1.18, 1.78, 3.56], rot: ALONG_Z });
      b.solid(new THREE.TorusGeometry(0.155, 0.025, 6, 18), BRASS, { at: [s * 1.18, 1.78, 3.67] }, 'metal');
      b.cyl(0.115, 0.09, 0.12, 16, IRON, { at: [s * 0.42, 3.5, 0.36], rot: ALONG_Z });
    }
  });

  const gun = new THREE.Group();
  gun.position.set(0, 3.32, -0.62);
  tr.holder.add(gun);
  const fixed = new VehicleBuilder(), slide = new VehicleBuilder();
  buildRoofGun(fixed, slide);
  const gunFixed = fixed.build(materials), gunBarrels = slide.build(materials);
  for (const g of [gunFixed, gunBarrels]) g.traverse(o => { if ((o as THREE.Mesh).isMesh) own.push((o as THREE.Mesh).geometry); });
  gun.add(gunFixed, gunBarrels);
  const gunner = buildRiderRig(materials, { seatIndex: 1, parent: gun, at: [0, 0.42, -0.42], posture: 'gunner' });
  const driver = buildRiderRig(materials, { seatIndex: 0, parent: tr.holder, at: [0.5, 2.18, 0.1], posture: 'seated' });
  for (const r of [gunner, driver]) {
    setRiderAccent(r, '#ff2a18');
    r.root.visible = true;
  }

  made(tl.holder, buildTank);
  const sides = [1, -1] as const;
  const launchers = sides.map(s => made(tl.holder, b => buildLauncher(b, s), [s * 1.42, 2.02, 5.9])) as [THREE.Group, THREE.Group];
  const mouths = sides.map((s, i) => {
    const m = lit(0x3a0d06);
    for (let t = 0; t < 4; t++) lamp(launchers[i]!, new THREE.CircleGeometry(0.1, 14), m, [s * 0.725, 0.455, -0.78 + t * 0.52], [-Math.PI / 2, s * 0.95, 0]);
    return m;
  }) as [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial];
  const wounds = sides.map(s => {
    const g = made(tl.holder, b => buildWound(b, s), [0, 0, 1.25]);
    g.visible = false;
    return g;
  }) as [THREE.Group, THREE.Group];

  // One tyre and one rim drawn, every wheel a copy of them.
  const single = wheel(materials, 0.5), double = wheel(materials, 0.68), bare = bareRim(materials, 0.5);
  for (const g of [single, double, bare]) g.traverse(o => { if ((o as THREE.Mesh).isMesh) own.push((o as THREE.Mesh).geometry); });
  const tyres: THREE.Group[][] = [], rims: THREE.Group[][] = [];
  const corner = (axles: THREE.Group, x: number, zs: readonly number[], src: THREE.Group): void => {
    const on: THREE.Group[] = [], under: THREE.Group[] = [];
    for (const z of zs) {
      const hub = new THREE.Group();
      hub.position.set(x, HAULER_WHEEL, z);
      const t = src.clone(), r = bare.clone();
      if (x < 0) t.rotation.y = r.rotation.y = Math.PI;
      r.visible = false;
      hub.add(t, r);
      axles.add(hub);
      on.push(t);
      under.push(r);
    }
    tyres.push(on);
    rims.push(under);
  };
  corner(tr.axles, 1.3, [2.7], single);
  corner(tr.axles, -1.3, [2.7], single);
  corner(tr.axles, 1.24, [-1.95, -3.7], double);
  corner(tr.axles, -1.24, [-1.95, -3.7], double);
  corner(tl.axles, 1.18, [-0.9, 0.9], double);
  corner(tl.axles, -1.18, [-0.9, 0.9], double);
  made(tr.axles, b => { for (const z of [2.7, -1.95, -3.7]) b.cyl(0.1, 0.1, 2.3, 10, IRON, { at: [0, HAULER_WHEEL, z], rot: ALONG_X }); });
  made(tl.axles, b => { for (const z of [-0.9, 0.9]) b.cyl(0.1, 0.1, 2.2, 10, IRON, { at: [0, HAULER_WHEEL, z], rot: ALONG_X }); });

  return {
    tractor: tr.root, trailer: tl.root, tractorBody: tr.body, trailerBody: tl.body, tyres, rims, plough, grille, cabPlate, gun, gunBarrels,
    gunner, driver, launchers, wounds, furnace, mouths, lamps,
    dispose() {
      tr.root.removeFromParent();
      tl.root.removeFromParent();
      for (const o of own) o.dispose();
    },
  };
}

/**
 * The Outpost's machines, drawn from the same kit as the player's aircraft: flat-shaded metal, vertex paint, a merged mesh per moving
 * part. All original designs, in one drab paint with one hazard stripe, because these belong to one army and came out of one shed.
 *
 * Nose along +Z, up +Y, so the left side is +X. Sizes follow the part boxes in data.ts: what you can see is what you can hit.
 *
 *   root      turns with the road and stays flat on it, and carries the wheels and tracks
 *   body      rides on the springs
 *   turret    turns on its ring, and `barrel` lifts and recoils inside it
 *
 * `Fleet` builds each model once and hands out clones that share geometry, so a spawn is a few Object3Ds and no merging.
 */
import * as THREE from 'three';
import { plate } from '../../progression/callins/ac130Model';
import type { AirframeSpec, RotorSpec } from '../../progression/callins/airframe';
import { ModelBuilder, type ModelMaterials } from '../../progression/modelkit';
import type { GunSpec } from '../../vehicles/guns';
import { bubble, foil, pipe, shell } from '../../vehicles/aero';
import { hull } from '../../vehicles/loft';
import { UTILITY_AIRFRAME } from '../../vehicles/utilityModel';
import type { VehicleKind } from '../../campaign/types';

export type ChopperMount = 'chin' | 'podLeft' | 'podRight' | 'exhaust';

const DRAB = '#4b5140';
const DRAB_LIGHT = '#5e6450';
const DRAB_DARK = '#343a2e';
const CANVAS = '#54523e';
const CANVAS_DARK = '#3f3e30';
const STEEL = '#23272a';
const IRON = '#343a3e';
const TYRE = '#17191b';
const GLASS = '#0a1014';
const HAZARD = '#b08a24';
const BOLT = '#7e8285';

const ALONG_Z: readonly [number, number, number] = [Math.PI / 2, 0, 0];
const ALONG_X: readonly [number, number, number] = [0, 0, Math.PI / 2];

/** The tank's turret ring and the gun's trunnion above it, in model space. */
export const TURRET_RING = [0, 1.98, -0.15] as const;
export const TRUNNION = [0, 0.56, 1.5] as const;
export const CANNON_MUZZLE = [0, 0, 5.6] as const;
/** Where each machine's roof gun swings from. */
export const PINTLE: Readonly<Record<'humvee' | 'truck' | 'tank', readonly [number, number, number]>> = {
  humvee: [0, 2.42, -0.7],
  truck: [0, 3.18, 1.6],
  tank: [-0.62, 3.42, -0.8],
};
const WHEEL_RADIUS = { humvee: 0.52, truck: 0.62 } as const;

function wheel(b: ModelBuilder, radius: number, width: number, x: number): void {
  b.cyl(radius, radius, width, 24, TYRE, { at: [x, 0, 0], rot: ALONG_X });
  b.cyl(radius * 0.56, radius * 0.56, width + 0.05, 10, IRON, { at: [x, 0, 0], rot: ALONG_X });
  b.cyl(radius * 0.37, radius * 0.37, width + 0.064, 16, DRAB_DARK, { at: [x, 0, 0], rot: ALONG_X });
  b.cyl(radius * 0.19, radius * 0.19, width + 0.082, 12, BOLT, { at: [x, 0, 0], rot: ALONG_X });
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI) / 9;
    b.box(width * 0.76, radius * 0.086, radius * 0.14, STEEL, {
      at: [x + width * (i % 2 ? 0.13 : -0.13), Math.cos(a) * radius * 0.99, Math.sin(a) * radius * 0.99],
      rot: [a, 0, 0],
    });
  }
  // Lugs and bolts, or a turning wheel looks like a stopped one.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.box(width + 0.04, radius * 0.2, radius * 0.3, '#24272a', { at: [x, Math.cos(a) * radius * 0.92, Math.sin(a) * radius * 0.92], rot: [a, 0, 0] });
    b.box(width + 0.09, 0.05, 0.05, BOLT, { at: [x, Math.cos(a) * radius * 0.36, Math.sin(a) * radius * 0.36] });
  }
}

function roofGunRing(b: ModelBuilder, at: readonly [number, number, number], radius: number): void {
  b.solid(new THREE.TorusGeometry(radius, 0.07, 6, 18), IRON, { at, rot: [Math.PI / 2, 0, 0] });
}

function scoutBody(b: ModelBuilder): void {
  // The tub, with the arches cut by leaving them out.
  b.box(2.1, 0.46, 4.9, DRAB_DARK, { at: [0, 0.82, 0] });
  b.solid(hull([
    { z: 0.72, w: 1.08, top: 1.62, bottom: 0.98 },
    { z: 1.6, w: 1.06, top: 1.5, bottom: 0.98 },
    { z: 2.48, w: 0.98, top: 1.28, bottom: 0.98 },
  ]), DRAB);
  // A slatted grille and a brush guard: the one face everyone remembers.
  for (let i = 0; i < 5; i++) b.box(1.4, 0.03, 0.02, STEEL, { at: [0, 1.04 + i * 0.05, 2.5] });
  b.box(2.06, 0.1, 0.08, IRON, { at: [0, 0.68, 2.64] });
  for (const s of [1, -1]) {
    b.box(0.07, 0.72, 0.07, IRON, { at: [s * 0.86, 1.02, 2.6] });
    b.box(0.3, 0.14, 0.05, HAZARD, { at: [s * 0.74, 0.68, 2.67] });
  }
  b.box(1.82, 0.05, 0.05, IRON, { at: [0, 1.36, 2.6] });
  // Cab: doors, a raked screen, a flat roof with the ring in it.
  b.box(2.16, 0.62, 1.42, DRAB, { at: [0, 1.32, 0.02] });
  for (const s of [1, -1]) {
    b.box(0.03, 0.5, 0.6, DRAB_LIGHT, { at: [s * 1.09, 1.3, 0.34] });
    b.box(0.03, 0.5, 0.6, DRAB_LIGHT, { at: [s * 1.09, 1.3, -0.34] });
    b.box(0.05, 0.34, 0.52, GLASS, { at: [s * 1.08, 1.8, 0.1] });
    b.box(0.12, 0.05, 0.16, TYRE, { at: [s * 1.16, 1.78, 0.72] });
  }
  b.solid(hull([
    { z: -0.7, w: 1.06, top: 2.04, bottom: 1.6 },
    { z: 0.34, w: 1.06, top: 2.04, bottom: 1.6 },
    { z: 0.82, w: 1.03, top: 1.92, bottom: 1.6 },
  ]), DRAB_LIGHT);
  b.box(1.82, 0.36, 0.05, GLASS, { at: [0, 1.76, 0.84], rot: [-0.28, 0, 0] });
  b.solid(
    pipe(
      [
        [-0.92, 1.52, 0.94],
        [-0.94, 1.97, 0.8],
        [0, 2.02, 0.77],
        [0.94, 1.97, 0.8],
        [0.92, 1.52, 0.94],
      ],
      0.044,
    ),
    DRAB_DARK,
  );
  b.box(0.048, 0.39, 0.065, IRON, { at: [0, 1.76, 0.88], rot: [-0.28, 0, 0] });
  for (const s of [-1, 1]) {
    b.solid(
      pipe(
        [
          [s * 1.08, 0.9, 0.93],
          [s * 1.22, 1.18, 1.16],
          [s * 1.22, 1.22, 1.74],
          [s * 1.14, 1.09, 2.29],
        ],
        0.087,
      ),
      DRAB_DARK,
    );
    b.solid(
      pipe(
        [
          [s * 1.04, 0.9, -0.74],
          [s * 1.22, 0.68, -0.56],
          [s * 1.22, 0.68, 0.68],
          [s * 1.04, 0.92, 0.84],
        ],
        0.064,
      ),
      IRON,
    );
    b.box(0.1, 0.05, 0.22, STEEL, { at: [s * 1.11, 1.47, 0.18] });
    b.cyl(0.13, 0.13, 0.1, 18, IRON, { at: [s * 0.73, 1.19, 2.47], rot: ALONG_Z });
    b.glow(new THREE.CircleGeometry(0.092, 16), '#ffd9a0', 2.2, { at: [s * 0.73, 1.19, 2.53] });
    for (let i = 0; i < 5; i++) b.box(0.57, 0.047, 0.046, DRAB_DARK, { at: [s * 0.38, 1.59 - i * 0.017, 1.1 + i * 0.13], rot: [0.22, 0, 0] });
  }
  // The open bed the gunner stands in.
  for (const s of [1, -1]) b.box(0.1, 0.52, 1.86, DRAB, { at: [s * 1.05, 1.26, -1.62] });
  b.box(2.1, 0.5, 0.1, DRAB, { at: [0, 1.26, -2.5] });
  b.box(1.96, 0.05, 1.82, IRON, { at: [0, 1.06, -1.62] });
  for (const s of [1, -1]) b.box(0.62, 0.34, 0.5, STEEL, { at: [s * 0.62, 1.26, -2.2] });
  // Spare wheel and cans on the tail, because a thing like this is packed by the man who has to fix it.
  b.cyl(0.46, 0.46, 0.24, 12, TYRE, { at: [0.5, 1.28, -2.66], rot: ALONG_Z });
  for (const x of [-0.42, -0.74]) b.box(0.26, 0.36, 0.14, DRAB_DARK, { at: [x, 1.26, -2.62] });
  b.box(0.03, 2.1, 0.03, STEEL, { at: [-0.98, 2.2, -2.3], rot: [-0.08, 0, 0] });
  roofGunRing(b, [0, 2.06, -0.7], 0.5);
  b.box(2.2, 0.04, 0.3, HAZARD, { at: [0, 1.65, -0.72] });
}

function truckBody(b: ModelBuilder): void {
  // Ladder frame under everything, so from low down it stops being a box.
  for (const s of [1, -1]) b.box(0.16, 0.26, 7.6, STEEL, { at: [s * 0.62, 0.96, 0] });
  b.box(2.24, 0.26, 5.2, DRAB_DARK, { at: [0, 1.22, -1.5] });
  // Bonnet, cab and grille.
  b.solid(hull([
    { z: 2.46, w: 1.02, top: 1.98, bottom: 0.96 },
    { z: 3.3, w: 1, top: 1.92, bottom: 0.96 },
    { z: 4.02, w: 0.94, top: 1.7, bottom: 0.96 },
  ]), DRAB);
  for (let i = 0; i < 7; i++) b.box(1.36, 0.035, 0.02, STEEL, { at: [0, 1.06 + i * 0.08, 4.04] });
  b.box(2.3, 0.2, 0.14, IRON, { at: [0, 0.82, 4.02] });
  b.box(0.9, 0.1, 0.05, HAZARD, { at: [0, 0.82, 4.1] });
  for (const s of [1, -1]) {
    b.solid(hull([{ z: 2.56, w: 0.28, top: 1.62, bottom: 1.3 }, { z: 3.9, w: 0.26, top: 1.44, bottom: 1.3 }]), DRAB_DARK, { at: [s * 1.08, 0, 0] });
    b.glow(new THREE.CircleGeometry(0.11, 8), '#ffd9a0', 2.4, { at: [s * 0.8, 1.56, 4.0] });
    b.box(0.34, 0.3, 0.9, STEEL, { at: [s * 1.12, 1.06, 0.72] });
    b.box(0.03, 0.72, 0.8, DRAB_LIGHT, { at: [s * 1.25, 1.72, 1.85] });
    b.box(0.04, 0.42, 0.66, GLASS, { at: [s * 1.25, 2.28, 1.92] });
    b.box(0.16, 0.08, 0.2, TYRE, { at: [s * 1.36, 2.22, 2.46] });
  }
  b.box(2.5, 1.02, 1.36, DRAB, { at: [0, 1.86, 1.82] });
  b.solid(hull([
    { z: 1.12, w: 1.25, top: 2.74, bottom: 2.3 },
    { z: 2.24, w: 1.25, top: 2.74, bottom: 2.3 },
    { z: 2.56, w: 1.2, top: 2.56, bottom: 2.3 },
  ]), DRAB_LIGHT);
  b.box(2.2, 0.4, 0.05, GLASS, { at: [0, 2.44, 2.56], rot: [-0.24, 0, 0] });
  b.box(0.08, 0.48, 0.05, STEEL, { at: [0, 2.44, 2.58], rot: [-0.24, 0, 0] });
  roofGunRing(b, [0, 2.76, 1.6], 0.56);
  // Bed: sides, tilt hoops and the canvas over them, rolled up at the back so the men can be seen going.
  for (const s of [1, -1]) {
    b.box(0.08, 0.7, 5.05, DRAB, { at: [s * 1.26, 1.68, -1.5] });
    for (let i = 0; i < 6; i++) b.box(0.04, 0.68, 0.06, DRAB_DARK, { at: [s * 1.31, 1.68, -3.7 + i * 0.86] });
    b.box(0.34, 0.08, 4.8, IRON, { at: [s * 0.95, 1.8, -1.5] });
  }
  b.box(2.5, 0.7, 0.08, DRAB, { at: [0, 1.68, 0.98] });
  // Canvas sags between hoops. Open at the rear so the bed and benches remain visible.
  const ribs = Array.from({ length: 11 }, (_, i) => {
    const sag = i % 2 ? 0.093 : 0;
    return [-3.84 + i * 0.477, 1.31 - sag * 0.34, 3.28 - sag, 1.99] as const;
  });
  const canvas = shell(ribs, 0.45);
  const walls = canvas.index!.array.slice(0, 10*24*6);
  canvas.setIndex([...walls, ...walls.slice().reverse()]);
  b.solid(canvas,CANVAS);
  for (const [z] of ribs.filter((_, i) => i % 2 === 0)) {
    b.solid(
      pipe(
        [
          [-1.31, 2, z],
          [-1.33, 2.71, z],
          [-1.19, 3.14, z],
          [-0.82, 3.27, z],
          [0.82, 3.27, z],
          [1.19, 3.14, z],
          [1.33, 2.71, z],
          [1.31, 2, z],
        ],
        0.039,
        20,
      ),
      CANVAS_DARK,
    );
  }
  for (const s of [-1, 1]) {
    b.cyl(0.091, 0.1, 2.14, 14, IRON, { at: [s * 1.23, 2.37, 1.09] });
    b.cyl(0.124, 0.124, 0.56, 14, STEEL, { at: [s * 1.23, 2.82, 1.09] });
    b.solid(
      pipe(
        [
          [s * 1.18, 1.66, 1.44],
          [s * 1.42, 1.21, 1.61],
          [s * 1.42, 1.21, 2.11],
          [s * 1.2, 1.44, 2.34],
        ],
        0.058,
      ),
      IRON,
    );
    b.box(0.12, 0.058, 0.23, IRON, { at: [s * 1.26, 1.9, 1.72] });
  }
  b.cyl(0.14, 0.14, 2.6, 8, CANVAS_DARK, { at: [0, 3.26, -3.9], rot: ALONG_X });
  // Tailgate, dropped, with a step for the man who is not young any more.
  b.box(2.42, 0.08, 0.62, DRAB, { at: [0, 1.22, -4.34], rot: [-0.24, 0, 0] });
  b.box(1.4, 0.05, 0.22, IRON, { at: [0, 0.78, -4.2] });
  for (const s of [1, -1]) b.box(0.32, 0.14, 0.05, HAZARD, { at: [s * 1.02, 1.1, -4.06] });
}

/** A side of the tank's running gear: the belt, the wheels inside it, and the skirt over them. */
function trackGear(b: ModelBuilder, side: number): void {
  const x = side * 1.56;
  b.box(0.66, 0.1, 7.4, TYRE, { at: [x, 1.42, 0] });
  b.box(0.66, 0.1, 7.1, TYRE, { at: [x, 0.05, 0] });
  for (const end of [-1, 1]) {
    const z = end * 3.42;
    b.cyl(0.72, 0.72, 0.66, 22, TYRE, { at: [x, 0.73, z], rot: ALONG_X });
    b.cyl(0.47, 0.47, 0.71, 18, DRAB_DARK, { at: [x, 0.73, z], rot: ALONG_X });
    b.cyl(0.23, 0.23, 0.76, 14, IRON, { at: [x, 0.73, z], rot: ALONG_X });
    for (let i = -4; i <= 4; i++) {
      const a = i * 0.36;
      b.box(0.72, 0.154, 0.087, IRON, { at: [x, 0.73 + 0.714 * Math.sin(a), z + end * 0.714 * Math.cos(a)], rot: [-end * a, 0, 0] });
    }
  }
}

function roadWheels(b: ModelBuilder, side: number): void {
  const x = side * 1.56;
  for (let i = 0; i < 7; i++) {
    const z = -3.1 + i * 1.03;
    b.cyl(0.44, 0.44, 0.5, 12, IRON, { at: [x, 0.5, z], rot: ALONG_X });
    b.cyl(0.26, 0.26, 0.56, 8, STEEL, { at: [x, 0.5, z], rot: ALONG_X });
  }
  b.cyl(0.36, 0.36, 0.56, 10, IRON, { at: [x, 0.92, 3.72], rot: ALONG_X });
  b.cyl(0.4, 0.4, 0.56, 8, STEEL, { at: [x, 0.92, -3.72], rot: ALONG_X });
}

function treads(b: ModelBuilder, side: number, phase: number): void {
  const x = side * 1.56;
  for (let i = 0; i < 15; i++) {
    const z = -3.7 + phase + i * 0.5;
    b.box(0.72, 0.1, 0.14, '#2a2d2f', { at: [x, 1.49, z] });
    b.box(0.72, 0.1, 0.14, '#2a2d2f', { at: [x, -0.02, z] });
  }
}

function tankHull(b: ModelBuilder): void {
  b.solid(hull([
    { z: -4.02, w: 1.14, top: 1.92, bottom: 0.7 },
    { z: -2.4, w: 1.22, top: 2.0, bottom: 0.62 },
    { z: 1.6, w: 1.22, top: 2.0, bottom: 0.62 },
    { z: 2.5, w: 1.2, top: 1.92, bottom: 0.66 },
    { z: 3.95, w: 1.1, top: 1.18, bottom: 0.92 },
  ]), DRAB);
  // Fenders run the whole length, and the skirts hang off them in panels, so a shot-away panel could be missed from them.
  for (const s of [1, -1]) {
    b.box(0.92, 0.07, 8.1, DRAB_DARK, { at: [s * 1.5, 1.58, 0] });
    for (let i = 0; i < 6; i++) {
      b.box(0.06, 0.74, 1.24, i % 2 ? DRAB : DRAB_LIGHT, { at: [s * 1.92, 1.2, -3.1 + i * 1.26], rot: [0, 0, s * 0.03] });
      b.box(0.07, 0.03, 1.24, DRAB_DARK, { at: [s * 1.93, 1.52, -3.1 + i * 1.26] });
    }
    b.solid(
      pipe(
        [
          [s * 1.27, 1.69, -2.34],
          [s * 1.72, 1.68, -1.18],
          [s * 1.7, 1.67, 1.7],
          [s * 1.32, 1.63, 3.43],
        ],
        0.045,
      ),
      IRON,
    );
    for (let i = 0; i < 6; i++) {
      const z = -3.1 + i * 1.26;
      b.box(0.09, 0.11, 0.86, IRON, { at: [s * 1.96, 1.43, z] });
      for (const offset of [-0.38, 0.38]) b.cyl(0.04, 0.04, 0.12, 8, BOLT, { at: [s * 1.96, 1.43, z + offset], rot: ALONG_X });
    }
    b.box(0.08, 0.1, 0.5, HAZARD, { at: [s * 1.94, 1.24, 3.2] });
    b.box(0.14, 0.2, 0.05, '#ffd9a0', { at: [s * 0.98, 1.3, 3.54] });
    b.box(0.3, 0.2, 0.9, STEEL, { at: [s * 1.46, 1.74, -2.7] });
  }
  // Glacis detail: the driver's hatch and his three vision blocks, set where a rocket would like to go.
  b.solid(new THREE.CylinderGeometry(0.42, 0.46, 0.1, 10), IRON, { at: [0, 2.03, 2.0] });
  for (const x of [-0.26, 0, 0.26]) b.box(0.18, 0.08, 0.06, GLASS, { at: [x, 1.98, 2.42], rot: [0.5, 0, 0] });
  b.box(1.8, 0.05, 0.8, DRAB_DARK, { at: [0, 1.52, 3.24], rot: [0.55, 0, 0] });
  for (const s of [1, -1]) b.box(0.28, 0.22, 0.14, IRON, { at: [s * 0.82, 0.98, 3.96] });
  // Engine deck: louvres, an exhaust, a tow cable. The soft part of a tank says so.
  b.box(2, 0.05, 1.8, IRON, { at: [0, 2.0, -3.0] });
  for (let i = 0; i < 9; i++) b.box(1.86, 0.05, 0.08, STEEL, { at: [0, 2.04, -3.76 + i * 0.19], rot: [0.5, 0, 0] });
  b.box(1.5, 0.3, 0.1, STEEL, { at: [0, 1.5, -4.04] });
  b.glow(new THREE.PlaneGeometry(1.2, 0.08), '#ff7a2a', 1.3, { at: [0, 1.5, -4.1], rot: [0, Math.PI, 0] });
  b.cyl(0.05, 0.05, 2.7, 6, IRON, { at: [1.02, 2.07, -1.6], rot: ALONG_Z });
  for (const s of [1, -1]) b.cyl(0.24, 0.24, 0.9, 10, DRAB_DARK, { at: [s * 1.0, 2.06, -3.9], rot: ALONG_X });
}

function tankTurret(b: ModelBuilder): void {
  // Coordinates are about the ring.
  b.solid(hull([
    { z: -2.15, w: 0.72, top: 0.86, bottom: 0.14 },
    { z: -1.1, w: 1.26, top: 1.0, bottom: 0.08 },
    { z: 0.8, w: 1.32, top: 1.0, bottom: 0.06 },
    { z: 1.65, w: 0.92, top: 0.88, bottom: 0.1 },
    { z: 2.2, w: 0.5, top: 0.72, bottom: 0.24 },
  ]), DRAB_LIGHT);
  b.cyl(1.2, 1.26, 0.18, 16, DRAB_DARK, { at: [0, 0.05, 0] });
  for (const s of [1, -1]) {
    // Add-on blocks on the cheeks, which is what makes the turret read as a thing that has been up-armoured in a hurry.
    for (let i = 0; i < 4; i++) b.box(0.1, 0.36, 0.4, i % 2 ? DRAB : DRAB_DARK, { at: [s * (1.3 - i * 0.03), 0.56, 0.9 - i * 0.48], rot: [0, s * 0.1, 0] });
    for (let i = 0; i < 3; i++) b.cyl(0.05, 0.05, 0.3, 6, STEEL, { at: [s * 1.1, 0.92 - i * 0.1, 1.16], rot: [Math.PI / 2 + 0.3, 0, s * 0.5] });
    b.box(0.08, 0.05, 1.6, IRON, { at: [s * 1.26, 0.9, -1] });
  }
  // Bustle rack and stowage.
  b.box(1.5, 0.05, 0.5, IRON, { at: [0, 0.82, -2.28] });
  b.box(0.7, 0.3, 0.4, CANVAS, { at: [0.3, 0.98, -2.22] });
  b.box(0.5, 0.24, 0.4, CANVAS_DARK, { at: [-0.4, 0.95, -2.2] });
  // Cupola and loader's hatch, and the gun's own armour.
  b.cyl(0.42, 0.46, 0.28, 10, DRAB, { at: [-0.62, 1.12, -0.65] });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.box(0.12, 0.08, 0.04, GLASS, { at: [-0.62 + Math.sin(a) * 0.42, 1.18, -0.65 + Math.cos(a) * 0.42], rot: [0, a, 0] });
  }
  b.cyl(0.34, 0.34, 0.06, 10, IRON, { at: [0.6, 1.03, -0.6] });
  b.box(0.3, 0.26, 0.44, IRON, { at: [0.72, 1.14, 0.54] });
  b.box(0.04, 1.9, 0.04, STEEL, { at: [0.92, 1.9, -1.7] });
  b.box(1.1, 0.04, 0.8, HAZARD, { at: [0, 1.01, -1.6] });
}

function tankBarrel(b: ModelBuilder): void {
  // About the trunnion. The barrel lifts and slides here, so everything that moves with it is in this one mesh.
  b.box(1.2, 0.72, 0.8, DRAB, { at: [0, 0, 0.5] });
  b.cyl(0.2, 0.25, 1, 12, DRAB_DARK, { at: [0, 0, 1.2], rot: ALONG_Z });
  b.cyl(0.115, 0.13, 4.5, 12, IRON, { at: [0, 0, 3.2], rot: ALONG_Z });
  b.cyl(0.19, 0.19, 0.74, 12, IRON, { at: [0, 0, 3.15], rot: ALONG_Z });
  b.cyl(0.16, 0.16, 0.44, 12, STEEL, { at: [0, 0, 5.38], rot: ALONG_Z });
  for (const s of [1, -1]) b.box(0.1, 0.16, 0.3, STEEL, { at: [s * 0.2, 0, 5.4] });
}

export function parkedArmor(tank: boolean, turret: boolean): THREE.BufferGeometry {
  const b = new ModelBuilder();
  if (turret) {
    tankTurret(b);
    b.cyl(0.116, 0.16, 3.18, 14, IRON, { at: [0, 0.52, 3.12], rot: ALONG_Z });
    const scale = tank ? 0.94 : 0.59;
    return b.solidGeometry()!.scale(scale,.9,scale).translate(0,-.43,0);
  }
  if (tank) {
    tankHull(b);
    for (const s of [-1,1]) {
      trackGear(b,s);
      roadWheels(b,s);
      treads(b,s,0);
    }
    return b.solidGeometry()!.scale(.95,.95,.85).translate(0,-.95,0);
  }
  b.solid(
    shell(
      [
        [-3.2, 1.28, 1.89, 0.66],
        [-2.65, 1.46, 1.98, 0.42],
        [1.71, 1.45, 1.97, 0.42],
        [2.85, 1.38, 1.43, 0.61],
        [3.2, 1.24, 1.19, 0.92],
      ],
      0.46,
    ),
    DRAB,
  );
  b.box(2.12, 0.31, 0.11, GLASS, { at: [0, 1.75, 2.24], rot: [-1.11, 0, 0] });
  for (const s of [-1, 1]) {
    for (const z of [-2.28, -0.77, 0.77, 2.28]) {
      const w = new ModelBuilder();
      wheel(w, 0.61, 0.44, s * 1.46);
      b.solid(w.solidGeometry()!, TYRE, { at: [0, 0.61, z] });
      b.cyl(0.29, 0.29, 0.09, 12, IRON, { at: [s * 1.71, 0.61, z], rot: ALONG_X });
      b.box(0.13, 0.38, 1.4, DRAB_LIGHT, { at: [s * 1.44, 1.37, z] });
    }
  }
  return b.solidGeometry()!.translate(0,-.95,0);
}

export const PINTLE_GUN: GunSpec = {
  name: 'pintle',
  build: b => {
    b.cyl(0.05, 0.07, 0.5, 8, IRON, { at: [0, -0.34, 0.05] });
    b.box(0.2, 0.2, 0.5, IRON, { at: [0, 0, 0.1] });
    b.box(0.06, 0.1, 0.16, STEEL, { at: [0.14, 0, 0.3] });
    // A shield, because the man behind it has a family.
    b.solid(plate([[-0.46, -0.3], [0.46, -0.3], [0.5, 0.26], [0.16, 0.26], [0.16, 0.02], [-0.16, 0.02], [-0.16, 0.26], [-0.5, 0.26]], 0.04), DRAB, { at: [0, 0, -0.26], rot: [0, 0, 0] });
    b.box(0.26, 0.24, 0.3, DRAB_DARK, { at: [-0.2, -0.14, 0.12] });
  },
  moving: b => {
    b.cyl(0.03, 0.03, 1.26, 8, STEEL, { at: [0, 0.02, -0.72], rot: ALONG_Z });
    b.cyl(0.05, 0.05, 0.5, 8, IRON, { at: [0, 0.02, -0.34], rot: ALONG_Z });
    b.cyl(0.045, 0.03, 0.12, 8, IRON, { at: [0, 0.02, -1.38], rot: ALONG_Z });
  },
  muzzle: [0, 0.02, -1.46],
  follow: 9,
  return: 22,
};

const BARRELS = 3;

export const CHIN_GUN: GunSpec = {
  name: 'enemy-chin',
  build: b => {
    b.solid(new THREE.SphereGeometry(0.34, 10, 8), STEEL);
    b.box(0.3, 0.3, 0.7, IRON, { at: [0, 0, -0.32] });
  },
  moving: b => {
    for (let i = 0; i < BARRELS; i++) {
      const a = (i / BARRELS) * Math.PI * 2;
      b.cyl(0.03, 0.03, 1.5, 8, STEEL, { at: [Math.cos(a) * 0.07, Math.sin(a) * 0.07, -1.2], rot: ALONG_Z });
    }
    b.cyl(0.11, 0.11, 0.05, 10, IRON, { at: [0, 0, -1.6], rot: ALONG_Z });
  },
  muzzle: [0, 0, -1.98],
  follow: 12,
  return: 26,
};

const ROTOR_RADIUS = 6.6;

function gunshipHull(b: ModelBuilder): void {
  b.solid(hull([
    { z: -1.9, w: 0.5, top: 1.5, bottom: 0.2 },
    { z: -0.4, w: 1.04, top: 1.46, bottom: -0.92 },
    { z: 1.9, w: 1.08, top: 1.22, bottom: -1.04 },
    { z: 3.1, w: 0.94, top: 0.5, bottom: -1.02 },
    { z: 4.6, w: 0.66, top: 0.1, bottom: -0.96 },
    { z: 5.7, w: 0.3, top: -0.32, bottom: -0.74 },
  ]), DRAB);
  // Two men side by side behind a single wraparound of glass: heavier and blunter than the player's Harrow, on purpose.
  bubble(
    b,
    [
      [1.57, 0.7, 1.24, 0.24],
      [2.12, 0.92, 1.45, 0.07],
      [3.1, 0.9, 1.12, -0.17],
      [4.2, 0.68, 0.56, -0.32],
      [5.12, 0.28, 0, -0.54],
    ],
    '#182c37',
    [1, 2],
    0.046,
  );
  b.solid(
    pipe(
      [
        [0, 1.43, 2.12],
        [0, 1.13, 3.1],
        [0, 0.57, 4.2],
        [0, 0, 5.12],
      ],
      0.038,
    ),
    DRAB_DARK,
  );
  b.solid(new THREE.SphereGeometry(0.26, 10, 8), STEEL, { at: [0, -0.72, 5.36] });
  b.glow(new THREE.CircleGeometry(0.1, 8), '#ff4030', 2.6, { at: [0, -0.72, 5.63] });
  // Plated flanks with a side door nobody will ever use.
  for (const s of [1, -1]) {
    b.box(0.05, 1.1, 2, DRAB_LIGHT, { at: [s * 1.09, 0.02, 0.76] });
    b.box(0.06, 0.05, 2.1, DRAB_DARK, { at: [s * 1.1, 0.6, 0.76] });
    b.box(0.07, 0.14, 0.7, HAZARD, { at: [s * 1.1, -0.58, 1.2] });
  }
}

function gunshipEngines(b: ModelBuilder): void {
  for (const s of [1, -1]) {
    b.solid(hull([
      { z: -1.7, w: 0.38, top: 1.86, bottom: 1.18 },
      { z: 0.1, w: 0.5, top: 2, bottom: 1.1 },
      { z: 1.6, w: 0.42, top: 1.86, bottom: 1.2 },
    ]), DRAB_LIGHT, { at: [s * 0.82, 0, 0] });
    b.cyl(0.34, 0.34, 0.1, 12, STEEL, { at: [s * 0.82, 1.52, 1.64], rot: ALONG_Z });
    b.cyl(0.26, 0.2, 0.6, 10, STEEL, { at: [s * 0.94, 1.52, -1.9], rot: [Math.PI / 2 + 0.1, 0, s * 0.3] });
    b.glow(new THREE.CircleGeometry(0.13, 8), '#ff8a3a', 2, { at: [s * 1.03, 1.55, -2.2], rot: [0, Math.PI, 0] });
  }
  b.box(0.7, 0.4, 2, DRAB, { at: [0, 1.74, 0.1] });
  b.cyl(0.16, 0.2, 0.6, 8, STEEL, { at: [0, 2.08, 0.3] });
}

function gunshipWings(b: ModelBuilder): void {
  for (const s of [1, -1]) {
    // Stub wings drooping to a pair of pods each: the shape that says this thing came to shoot.
    foil(
      b,
      s,
      [
        [0.84, 1.72, -0.17, -0.1, 0.24],
        [3.16, 1.22, 0.14, -0.37, 0.14],
        [3.39, 1.13, 0.19, -0.4, 0.09],
      ],
      [DRAB_DARK, DRAB_LIGHT, DRAB, HAZARD],
    );
    b.box(0.09, 0.5, 1, DRAB, { at: [s * 3.34, -0.5, 0.76] });
    for (const x of [1.76, 2.92]) {
      b.box(0.1, 0.36, 0.56, IRON, { at: [s * x, -0.42 - (x - 1.76) * 0.14, 0.84] });
      b.cyl(0.26, 0.26, 1.7, 10, IRON, { at: [s * x, -0.74 - (x - 1.76) * 0.14, 1.08], rot: ALONG_Z });
      b.cyl(0.21, 0.21, 0.04, 10, '#0c0e11', { at: [s * x, -0.74 - (x - 1.76) * 0.14, 1.94], rot: ALONG_Z });
      b.box(0.1, 0.1, 0.3, HAZARD, { at: [s * x, -0.5 - (x - 1.76) * 0.14, 1.72] });
    }
  }
  for (const s of [1, -1]) {
    b.box(0.08, 0.7, 0.14, IRON, { at: [s * 0.94, -1.26, 2.5], rot: [0, 0, s * 0.3] });
    b.cyl(0.22, 0.22, 0.14, 10, TYRE, { at: [s * 1.1, -1.56, 2.5], rot: ALONG_X });
    b.box(0.08, 0.7, 0.14, IRON, { at: [s * 0.8, -1.24, -0.3], rot: [0, 0, s * 0.3] });
    b.cyl(0.22, 0.22, 0.14, 10, TYRE, { at: [s * 0.96, -1.54, -0.3], rot: ALONG_X });
  }
}

/** Boom, fin and tailplane, apart from the body so a shot tail can come off. */
export function gunshipTail(b: ModelBuilder): void {
  b.solid(hull([
    { z: -6.9, w: 0.14, top: 1.42, bottom: 1.1 },
    { z: -3.2, w: 0.3, top: 1.46, bottom: 0.76 },
    { z: -1.7, w: 0.46, top: 1.5, bottom: 0.3 },
  ]), DRAB);
  b.solid(plate([[-5.7, 1.3], [-7.1, 1.3], [-7.8, 3.2], [-6.9, 3.2]], 0.14), DRAB_LIGHT, { at: [0.07, 0, 0], rot: [0, -Math.PI / 2, 0] });
  b.box(2.8, 0.08, 0.7, DRAB_DARK, { at: [0, 1.26, -5.6] });
  b.cyl(0.11, 0.13, 0.42, 12, IRON, { at: [0.08, 2.5, -7.4], rot: ALONG_X });
  b.box(0.2, 0.3, 0.05, HAZARD, { at: [0.15, 2.5, -7.1] });
  b.box(0.06, 0.5, 0.1, IRON, { at: [0, 0.86, -6.4] });
}

function gunshipRotor(b: ModelBuilder): void {
  b.cyl(0.32, 0.4, 0.3, 10, STEEL);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const mid = (ROTOR_RADIUS + 0.3) / 2;
    b.box(0.34, 0.05, ROTOR_RADIUS - 0.3, TYRE, { at: [Math.sin(a) * mid, 0.03, Math.cos(a) * mid], rot: [0.05, a, 0] });
    b.box(0.35, 0.055, 0.3, HAZARD, { at: [Math.sin(a) * (ROTOR_RADIUS - 0.2), 0.03, Math.cos(a) * (ROTOR_RADIUS - 0.2)], rot: [0.05, a, 0] });
  }
}

function gunshipTailRotor(b: ModelBuilder): void {
  b.cyl(0.1, 0.1, 0.2, 8, STEEL, { rot: ALONG_X });
  for (let i = 0; i < 2; i++) b.box(0.03, 2.3, 0.16, STEEL, { rot: [(i * Math.PI) / 2, 0, 0] });
}

const GUNSHIP_ROTORS: readonly RotorSpec[] = [
  { at: [0, 2.42, 0.3], axis: 'y', rate: 27, build: gunshipRotor, disc: ROTOR_RADIUS },
  { at: [0.2, 2.5, -7.4], axis: 'x', rate: 58, build: gunshipTailRotor, disc: 1.2 },
];

export const MAIN_ROTOR = 0;
export const TAIL_ROTOR = 1;

export const GUNSHIP_AIRFRAME: AirframeSpec<ChopperMount> = {
  name: 'gunship',
  build: b => {
    gunshipHull(b);
    gunshipEngines(b);
    gunshipWings(b);
  },
  rotors: GUNSHIP_ROTORS,
  mounts: { chin: [0, -1.2, 4.4], podLeft: [2.3, -0.8, 2.1], podRight: [-2.3, -0.8, 2.1], exhaust: [0, 1.6, -2] },
  strobe: {
    build: b => {
      b.glow(new THREE.SphereGeometry(0.08, 6, 4), '#ff2a20', 6, { at: [0, 3.25, -7.2] });
      b.glow(new THREE.SphereGeometry(0.06, 6, 4), '#ff2a20', 6, { at: [3.4, -0.5, 0.76] });
      b.glow(new THREE.SphereGeometry(0.06, 6, 4), '#35ff8a', 6, { at: [-3.4, -0.5, 0.76] });
    },
    period: 1.6,
    lit: 0.11,
  },
};

export function gunshipTailGroup(materials: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  gunshipTail(b);
  return materials.group(b);
}

/** One built vehicle. Anything a kind does not have is null. */
export interface GroundModel {
  readonly root: THREE.Group;
  readonly body: THREE.Group;
  /** Wheels that turn with the road, each with its radius. */
  readonly wheels: readonly { part: THREE.Object3D; radius: number }[];
  /** Front wheels, which also steer. */
  readonly steered: readonly THREE.Object3D[];
  /** Per side, left then right: the belt and wheels left when a track is thrown, and the two sets of links that swap to show it moving. */
  readonly tracks: readonly { belt: THREE.Object3D; links: readonly [THREE.Object3D, THREE.Object3D] }[];
  readonly turret: THREE.Group | null;
  readonly barrel: THREE.Group | null;
}

interface Template {
  root: THREE.Group;
}

const NAMES = { wheelFront: 'front', turret: 'turret', barrel: 'barrel', body: 'body' } as const;

function axle(materials: ModelMaterials, radius: number, width: number, xs: readonly number[], at: readonly [number, number, number], name: string): THREE.Group {
  const b = new ModelBuilder();
  for (const x of xs) wheel(b, radius, width, x);
  const g = materials.group(b);
  g.position.set(at[0], at[1], at[2]);
  g.name = name;
  return g;
}

function wheeled(materials: ModelMaterials, kind: 'humvee' | 'truck'): Template {
  const root = new THREE.Group();
  const body = new ModelBuilder();
  if (kind === 'humvee') scoutBody(body);
  else truckBody(body);
  const b = materials.group(body);
  b.name = NAMES.body;
  root.add(b);
  const r = WHEEL_RADIUS[kind];
  if (kind === 'humvee') {
    for (const s of [1, -1]) root.add(axle(materials, r, 0.34, [0], [s * 1.0, r, 1.62], NAMES.wheelFront));
    root.add(axle(materials, r, 0.34, [1.0, -1.0], [0, r, -1.46], 'rear'));
  } else {
    for (const s of [1, -1]) root.add(axle(materials, r, 0.34, [0], [s * 1.08, r, 2.9], NAMES.wheelFront));
    for (const z of [-1.2, -2.7]) root.add(axle(materials, r, 0.5, [0.98, -0.98], [0, r, z], 'rear'));
  }
  return { root };
}

function tracked(materials: ModelMaterials): Template {
  const root = new THREE.Group();
  const hullBuilder = new ModelBuilder();
  tankHull(hullBuilder);
  const body = materials.group(hullBuilder);
  body.name = NAMES.body;
  root.add(body);
  for (const side of [1, -1]) {
    const gear = new ModelBuilder();
    roadWheels(gear, side);
    root.add(materials.group(gear));
    const belt = new ModelBuilder();
    trackGear(belt, side);
    const beltGroup = materials.group(belt);
    beltGroup.name = 'belt';
    root.add(beltGroup);
    for (const phase of [0, 0.25]) {
      const links = new ModelBuilder();
      treads(links, side, phase);
      const g = materials.group(links);
      g.name = 'links';
      root.add(g);
    }
  }
  const turretBuilder = new ModelBuilder();
  tankTurret(turretBuilder);
  const turret = materials.group(turretBuilder);
  turret.name = NAMES.turret;
  turret.position.set(TURRET_RING[0], TURRET_RING[1], TURRET_RING[2]);
  const barrelBuilder = new ModelBuilder();
  tankBarrel(barrelBuilder);
  const barrel = materials.group(barrelBuilder);
  barrel.name = NAMES.barrel;
  barrel.position.set(TRUNNION[0], TRUNNION[1], TRUNNION[2]);
  turret.add(barrel);
  body.add(turret);
  return { root };
}

function shadows(root: THREE.Object3D): void {
  root.traverse(o => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
}

export function groundHull(materials: ModelMaterials, kind: 'humvee' | 'truck' | 'tank'): THREE.Group {
  const { root } = kind === 'tank' ? tracked(materials) : wheeled(materials, kind);
  shadows(root);
  return root;
}

export function readGroundHull(root: THREE.Group): GroundModel {
  const wheels: { part: THREE.Object3D; radius: number }[] = [];
  const steered: THREE.Object3D[] = [];
  const belts: THREE.Object3D[] = [];
  const links: THREE.Object3D[] = [];
  for (const child of root.children) {
    if (child.name === NAMES.wheelFront || child.name === 'rear') {
      wheels.push({ part: child, radius: child.position.y });
      if (child.name === NAMES.wheelFront) steered.push(child);
    } else if (child.name === 'belt') belts.push(child);
    else if (child.name === 'links') links.push(child);
  }
  const tracks = belts.map((belt, i) => ({ belt, links: [links[i * 2]!, links[i * 2 + 1]!] as const }));
  return {
    root,
    body: root.getObjectByName(NAMES.body) as THREE.Group,
    wheels,
    steered,
    tracks,
    turret: (root.getObjectByName(NAMES.turret) as THREE.Group | undefined) ?? null,
    barrel: (root.getObjectByName(NAMES.barrel) as THREE.Group | undefined) ?? null,
  };
}

/** Builds each kind on first use and hands out clones. A clone shares geometry and material, so it costs a few Object3Ds. */
export class Fleet {
  private readonly templates = new Map<VehicleKind, Template>();
  /** Scorched paint: the wreck's whole look comes from multiplying the model's own colours down. */
  readonly burnt: THREE.MeshStandardMaterial;
  private readonly gunshipBody: THREE.Group;
  private readonly gunshipTail: THREE.Group;
  private fragments?: THREE.BufferGeometry[];
  private utilityRotor?: THREE.BufferGeometry;

  /** Replace the absent main rotor, torn tail, belly gear and cowling with loose parts.
   * The fleet owns these meshes just like its other shared wreck templates. */
  airborneFragments(kind: 'gunship' | 'utility' = 'gunship'): THREE.Mesh[] {
    if (!this.fragments) {
      const hub = new ModelBuilder(), tail = new ModelBuilder(), wheelSet = new ModelBuilder();
      const cowl = new ModelBuilder(), blade = new ModelBuilder();
      hub.cyl(0.34, 0.41, 0.32, 16, IRON).cyl(0.14, 0.19, 0.84, 12, STEEL);
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 0.4;
        hub.cyl(0.083, 0.11, 0.58, 8, BOLT, { at: [0.49 * Math.sin(a), 0, 0.49 * Math.cos(a)], rot: [Math.PI / 2, a, 0] });
      }
      gunshipTail(tail);
      for (const a of [0.36, 1.93]) tail.box(0.054, 1.91, 0.17, STEEL, { at: [0.22, 2.5, -7.4], rot: [a, 0, 0] });
      wheel(wheelSet, 0.33, 0.21, 0);
      wheelSet.cyl(0.06, 0.08, 0.85, 10, IRON, { at: [0.13, 0.34, -0.15], rot: [-0.42, 0, 0] });
      cowl.solid(
        shell([
          [-1, 0.19, 0.23, -0.21],
          [-0.7, 0.38, 0.38, -0.3],
          [0.58, 0.45, 0.41, -0.36],
          [0.82, 0.35, 0.35, -0.32],
        ]),
        DRAB_LIGHT,
      );
      cowl.cyl(0.28, 0.28, 0.09, 18, STEEL, { at: [0, 0, 0.84], rot: ALONG_Z });
      cowl.solid(new THREE.TorusGeometry(0.28, 0.04, 6, 18), IRON, { at: [0, 0, 0.89] });
      foil(
        blade,
        1,
        [
          [0, 0.19, -0.24, 0, 0.11],
          [2.45, 0.16, -0.25, 0.04, 0.078],
          [2.79, 0.06, -0.29, 0.11, 0.05],
        ],
        [IRON, BOLT, STEEL, HAZARD],
      );
      this.fragments = [hub,tail,wheelSet,cowl,blade].map(b => b.solidGeometry()!.center());
    }
    // The Packmule wreck keeps its boom. Only the tail rotor comes off.
    if (kind === 'utility' && !this.utilityRotor) {
      const rotor = new ModelBuilder();
      UTILITY_AIRFRAME.rotors[1].build(rotor);
      this.utilityRotor = rotor.solidGeometry()!.center();
    }
    return this.fragments.map((g, i) => new THREE.Mesh(i === 1 && kind === 'utility' ? this.utilityRotor! : g, this.burnt));
  }

  private utilityBody: THREE.Group | null = null;

  constructor(private readonly materials: ModelMaterials, private readonly scene: THREE.Scene) {
    const b = new ModelBuilder();
    GUNSHIP_AIRFRAME.build(b);
    this.gunshipBody = materials.group(b);
    this.gunshipTail = gunshipTailGroup(materials);
    this.burnt = materials.solid.clone();
    this.burnt.color.set('#7a726a');
    this.burnt.metalness = 0.25;
    this.burnt.roughness = 0.95;
  }

  /** Builds every kind now, so the first truck on the road costs a clone and not a merge of two hundred parts. */
  warm(): void {
    for (const kind of ['humvee', 'truck', 'tank'] as const) this.template(kind);
  }

  private template(kind: 'humvee' | 'truck' | 'tank'): Template {
    let t = this.templates.get(kind);
    if (!t) {
      t = { root: groundHull(this.materials, kind) };
      this.templates.set(kind, t);
    }
    return t;
  }

  /** A live vehicle. Parented to the scene, and hidden until it is first placed. */
  ground(kind: 'humvee' | 'truck' | 'tank'): GroundModel {
    const root = this.template(kind).root.clone();
    root.visible = false;
    this.scene.add(root);
    return readGroundHull(root);
  }

  /** The same machine, scorched, in a pose of its own. The glow goes out with the engine. */
  scorch(root: THREE.Object3D): void {
    root.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.material === this.materials.glow) mesh.visible = false;
      else mesh.material = this.burnt;
    });
  }

  /** The gunship's body as it lies on the ground: airframe parts and no rotors. */
  gunshipWreck(withTail: boolean): THREE.Group {
    const root = new THREE.Group();
    root.add(this.gunshipBody.clone());
    if (withTail) root.add(this.gunshipTail.clone());
    shadows(root);
    this.scorch(root);
    this.scene.add(root);
    return root;
  }

  /** Scorched Packmule utility hull for shot-down SWAT transport or enemy door gunner helicopters. */
  utilityWreck(): THREE.Group {
    if (!this.utilityBody) {
      const b = new ModelBuilder();
      UTILITY_AIRFRAME.build(b);
      this.utilityBody = this.materials.group(b);
    }
    const root = new THREE.Group();
    root.add(this.utilityBody.clone());
    shadows(root);
    this.scorch(root);
    this.scene.add(root);
    return root;
  }
}

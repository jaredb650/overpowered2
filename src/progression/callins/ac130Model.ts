/**
 * The gunship, built to the real aircraft's proportions: 30 m long, 40 m across, a high wing with four turboprops, the
 * tall swept fin and the upswept tail. It is then drawn nearly twice as large, and the guns are thicker than life, because
 * the left side is what the player sees from inside the circle and a true 25mm barrel is under a pixel from there.
 *
 * Gun line, nose to tail, as on the real ship: 25mm Gatling, 40mm Bofors, 105mm howitzer.
 */
import { foil, pipe, shell } from '../../vehicles/aero';
import * as THREE from 'three';
import type { ModelBuilder } from '../modelkit';
import type { AirframeSpec, Point, RotorSpec } from './airframe';

export type Ac130Mount = 'gun25' | 'gun40' | 'gun105' | 'railLeft' | 'railRight' | 'flareLeft' | 'flareRight' | 'ramp' | 'sensor';

const GREY = '#515a64';
const LIGHT = '#6c7682';
const DARK = '#2c323a';
const BELLY = '#3c434c';
const STEEL = '#20252b';
const GLASS = '#0d1216';

/**
 * Below the wing line, in the aircraft's own frame. The rest of the angle down to the target comes from the bank, so
 * the barrels look as if they are pointing where the rounds go.
 */
const DEPRESSION = 0.26;
const COS_D = Math.cos(DEPRESSION);
const SIN_D = Math.sin(DEPRESSION);

/** A point `d` along a barrel that leaves the side at `x`, `y`. */
const along = (x: number, y: number, d: number): readonly [number, number] => [x + COS_D * d, y - SIN_D * d];

export function plate(points: readonly (readonly [number, number])[], thickness: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i]![0], points[i]![1]);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
}

// Shared transport skin, with the cargo fleet's high visibility tips or the gunship's subdued paint.
export function transportSkin(b: ModelBuilder, base: string, light: string, dark: string, tip: string): void {
  const finish = [base, light, dark, tip] as const;
  b.solid(
    shell(
      [
        [-15, 0.2, 2.21, 1.82],
        [-13.2, 0.62, 2.22, 0.98],
        [-9.6, 1.36, 2.21, -0.56],
        [-5.1, 2.07, 2.22, -1.87],
        [-3.2, 2.2, 2.2, -2.2],
        [6.7, 2.2, 2.2, -2.2],
        [8.2, 2.2, 2.2, -2.2],
        [10.5, 1.96, 1.64, -2.01],
        [11.9, 1.59, 1.06, -1.86],
        [13, 0.97, 0.55, -1.43],
      ],
      0.94,
      32,
    ),
    base,
  );
  b.solid(
    shell(
      [
        [13, 0.97, 0.55, -1.43],
        [13.87, 0.86, 0.37, -1.29],
        [14.45, 0.44, -0.04, -0.92],
        [14.64, 0.09, -0.44, -0.59],
      ],
      1,
    ),
    dark,
  );
  b.solid(
    shell(
      [
        [8.43, 1.39, 2.09, 0.42],
        [10.3, 1.66, 2.03, 0.25],
        [11.64, 1.33, 1.47, 0.36],
        [12.38, 1.06, 0.93, 0.27],
      ],
      0.51,
    ),
    GLASS,
  );
  b.solid(
    shell(
      [
        [8.15, 1.14, 2.23, 1.5],
        [9.95, 1.47, 2.16, 1.87],
        [10.81, 1.32, 1.91, 1.78],
      ],
      0.48,
    ),
    light,
  );
  for (const s of [-1, 1]) {
    for (const x of s < 0 ? [0.94] : [0, 0.94])
      b.solid(
        pipe(
          [
            [s * x, 1.99, 10.38],
            [s * x, 1.52, 11.61],
            [s * x * 0.92, 0.87, 12.37],
          ],
          0.062,
        ),
        light,
      );
    for (const z of [-2.6, -0.3, 2.02, 4.33, 6.63, 8.87]) {
      b.cyl(0.24, 0.24, 0.1, 16, light, { at: [s * 2.16, 0.45, z], rot: [0, 0, Math.PI / 2] });
      b.cyl(0.17, 0.17, 0.11, 16, GLASS, { at: [s * 2.17, 0.45, z], rot: [0, 0, Math.PI / 2] });
    }
    foil(
      b,
      s,
      [
        [0, 3.8, -1.81, 2.41, 0.76],
        [6.5, 3.5, -1.64, 2.44, 0.64],
        [12.3, 3.31, -0.67, 2.45, 0.49],
        [19.35, 2.67, 0.26, 2.51, 0.29],
        [20.2, 2.45, 0.37, 2.54, 0.21],
      ],
      finish,
    );
    foil(
      b,
      s,
      [
        [0, -10.74, -16.08, 2.55, 0.46],
        [7.83, -13.79, -15.96, 2.62, 0.22],
        [8.34, -14.13, -15.8, 2.63, 0.14],
      ],
      finish,
    );
  }
  b.solid(
    shell([
      [-2.66, 1.06, 2.26, 1.73],
      [-0.49, 1.89, 2.84, 1.64],
      [2.7, 1.76, 2.78, 1.66],
      [4.7, 1.08, 2.21, 1.76],
    ]),
    base,
  );
  foil(
    b,
    1,
    [
      [1.81, -7.83, -14.39, 0, 0.62],
      [4.6, -10.51, -15.07, 0, 0.43],
      [8.73, -13.22, -15.87, 0, 0.24],
      [9.66, -13.82, -15.98, 0, 0.18],
    ],
    finish,
    Math.PI / 2,
  );
}

function fuselage(b: ModelBuilder): void {
  transportSkin(b,GREY,LIGHT,BELLY,DARK);
  // Satcom hump and the long equipment fairing along the spine.
  b.box(0.9, 0.4, 7, LIGHT, { at: [0, 2.32, -5.4] });
  b.solid(new THREE.SphereGeometry(0.7, 10, 6), LIGHT, { at: [0, 2.2, 7], scale: [1, 0.55, 1.5] });
  // Sensor balls under the nose: the crew's eyes, and the first thing anyone recognises as a gunship.
  b.solid(new THREE.SphereGeometry(0.62, 12, 8), DARK, { at: [0.5, -1.95, 10.6] });
  b.solid(new THREE.SphereGeometry(0.46, 10, 8), DARK, { at: [-0.7, -1.84, 9.1] });
  b.glow(new THREE.CircleGeometry(0.2, 10), '#7fd8ff', 2.4, { at: [0.68, -2.3, 10.82], rot: [Math.PI / 2 + 0.45, 0, 0] });
  for (const s of [1, -1]) {
    // Gear sponsons, the long blisters low on each side.
    b.box(1.1, 1.55, 6, BELLY, { at: [s * 2.25, -1.32, 1.1] });
    b.solid(new THREE.SphereGeometry(0.78, 10, 6), BELLY, { at: [s * 2.25, -1.32, 4.1], scale: [0.72, 1, 1.3] });
    b.solid(new THREE.SphereGeometry(0.78, 10, 6), BELLY, { at: [s * 2.25, -1.32, -1.9], scale: [0.72, 1, 1.5] });
  }
}

const ENGINES = [6.4, 12.2, -6.4, -12.2] as const;
const ENGINE_Y = 1.86;
const HUB_Z = 6.1;

function nacelle(b: ModelBuilder, x: number): void {
  const along = (frontR: number, backR: number, front: number, back: number, y: number, color: string) => {
    b.cyl(frontR, backR, front - back, 12, color, { at: [x, y, (front + back) / 2], rot: [Math.PI / 2, 0, 0] });
  };
  along(0.74, 0.8, 5.7, 1, ENGINE_Y, GREY);
  along(0.72, 0.28, 1, -2.8, 2.08, GREY);
  b.box(0.92, 0.5, 2.3, BELLY, { at: [x, ENGINE_Y - 0.72, 4.3] });
  b.box(0.3, 0.8, 2.6, GREY, { at: [x, 2.42, 2.3] });
  // Exhaust on the outboard side, the only warm thing on the ship.
  const out = Math.sign(x);
  b.cyl(0.16, 0.2, 0.7, 8, STEEL, { at: [x + out * 0.72, ENGINE_Y + 0.15, 1.4], rot: [0, 0, Math.PI / 2] });
  b.glow(new THREE.CircleGeometry(0.14, 8), '#ff8a3a', 2.2, { at: [x + out * 1.08, ENGINE_Y + 0.15, 1.4], rot: [0, out * Math.PI / 2, 0] });
}

function blades(b: ModelBuilder): void {
  b.solid(new THREE.ConeGeometry(0.42, 1.05, 10), DARK, { at: [0, 0, 0.3], rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.box(0.3, 2.05, 0.05, STEEL, { at: [Math.sin(a) * 1.1, Math.cos(a) * 1.1, 0], rot: [0.28, 0, -a] });
  }
}

/** Places a barrel leaving the side at `x`, `y`, `z`, and returns where its muzzle is. */
function barrel(b: ModelBuilder, x: number, y: number, z: number, length: number, radius: number, color: string, across = 0): Point {
  b.cyl(radius, radius, length, 8, color, {
    at: [x + (COS_D * length) / 2, y - (SIN_D * length) / 2, z + across],
    rot: [0, 0, -(Math.PI / 2 + DEPRESSION)],
  });
  return [x + COS_D * length, y - SIN_D * length, z + across];
}

function gunPort(b: ModelBuilder, x: number, y: number, z: number, h: number, w: number): void {
  b.box(0.5, h + 0.34, w + 0.34, LIGHT, { at: [x - 0.1, y, z] });
  b.box(0.54, h, w, GLASS, { at: [x - 0.08, y, z] });
}

const MUZZLE_25: Point = [...along(2.3, -0.38, 2.9), 6.9];
const MUZZLE_40: Point = [...along(2.2, -0.45, 3.6), -2.6];
const MUZZLE_105: Point = [...along(2.2, -0.63, 4.1), -6.5];

function gunLine(b: ModelBuilder): void {
  // 25mm: five barrels in a blister forward of the wing.
  gunPort(b, 2.2, -0.34, 6.9, 1.1, 1.5);
  b.cyl(0.33, 0.33, 0.9, 10, STEEL, { at: [2.5, -0.4, 6.9], rot: [0, 0, -(Math.PI / 2 + DEPRESSION)] });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    barrel(b, 2.3, -0.38 + Math.sin(a) * 0.17, 6.9, 2.9, 0.075, STEEL, Math.cos(a) * 0.17);
  }
  b.cyl(0.27, 0.27, 0.12, 10, DARK, { at: [...along(2.3, -0.38, 2.6), 6.9], rot: [0, 0, -(Math.PI / 2 + DEPRESSION)] });

  // 40mm: one long barrel behind the gear, with its flash hider.
  gunPort(b, 2.05, -0.42, -2.6, 1.2, 1.5);
  b.cyl(0.26, 0.3, 1, 10, STEEL, { at: [2.4, -0.52, -2.6], rot: [0, 0, -(Math.PI / 2 + DEPRESSION)] });
  barrel(b, 2.2, -0.45, -2.6, 3.6, 0.13, STEEL);
  barrel(b, ...along(2.2, -0.45, 2.9), -2.6, 0.75, 0.21, DARK);

  // 105mm: the reason the ship exists. Recoil sleeve, tube and muzzle brake.
  gunPort(b, 1.8, -0.5, -6.5, 1.6, 1.9);
  barrel(b, 1.8, -0.55, -6.5, 1.9, 0.34, STEEL);
  barrel(b, 2.2, -0.63, -6.5, 4.1, 0.2, STEEL);
  barrel(b, ...along(2.2, -0.63, 3.4), -6.5, 0.72, 0.33, DARK);
}

const RAIL_X = 15.6;

function stores(b: ModelBuilder): void {
  for (const s of [1, -1]) {
    b.box(0.26, 0.72, 2.2, DARK, { at: [s * RAIL_X, 1.95, 1.4] });
    b.box(1.1, 0.14, 2.3, BELLY, { at: [s * RAIL_X, 1.56, 1.4] });
    for (const dx of [-0.34, 0.34]) {
      b.cyl(0.13, 0.13, 2, 8, LIGHT, { at: [s * RAIL_X + dx, 1.32, 1.5], rot: [Math.PI / 2, 0, 0] });
      b.solid(new THREE.ConeGeometry(0.13, 0.34, 8), DARK, { at: [s * RAIL_X + dx, 1.32, 2.66], rot: [Math.PI / 2, 0, 0] });
    }
    // Flare buckets on the back of each sponson.
    b.box(0.5, 0.34, 0.9, STEEL, { at: [s * 2.55, -1.92, -2.4] });
  }
}

function lights(b: ModelBuilder): void {
  // Red on the left, green on the right, as on anything that flies. They keep the shape readable in a dark sky.
  b.glow(new THREE.SphereGeometry(0.22, 6, 4), '#ff2020', 7, { at: [20.3, 2.5, 1.2] });
  b.glow(new THREE.SphereGeometry(0.22, 6, 4), '#20ff60', 7, { at: [-20.3, 2.5, 1.2] });
  b.glow(new THREE.SphereGeometry(0.18, 6, 4), '#dfe8ff', 5, { at: [0, 2.05, -15.1] });
}

function strobes(b: ModelBuilder): void {
  b.glow(new THREE.SphereGeometry(0.34, 6, 4), '#ff3030', 12, { at: [0, 9.8, -15] });
  b.glow(new THREE.SphereGeometry(0.34, 6, 4), '#ff3030', 12, { at: [0, -2.4, -1] });
}

const ROTORS: readonly RotorSpec[] = ENGINES.map(x => ({ at: [x, ENGINE_Y, HUB_Z] as Point, axis: 'z', rate: 38, build: blades, disc: 2.1 }));

export const AC130_AIRFRAME: AirframeSpec<Ac130Mount> = {
  name: 'ac130',
  scale: 1.8,
  build(b) {
    fuselage(b);
    for (const x of ENGINES) nacelle(b, x);
    gunLine(b);
    stores(b);
    lights(b);
  },
  rotors: ROTORS,
  mounts: {
    gun25: MUZZLE_25,
    gun40: MUZZLE_40,
    gun105: MUZZLE_105,
    railLeft: [RAIL_X, 1.1, 1.5],
    railRight: [-RAIL_X, 1.1, 1.5],
    flareLeft: [2.55, -2.1, -2.8],
    flareRight: [-2.55, -2.1, -2.8],
    /** Under the upswept tail, where the glide bomb leaves by the ramp. */
    ramp: [0, -1.4, -9.8],
    /** The sensor ball under the left side of the nose: the seat's eye and the laser's source. */
    sensor: [2.1, -1.7, 9.4],
  },
  strobe: { build: strobes, period: 1.4, lit: 0.09 },
};

/**
 * Abattoir Bridge: the sump chamber, the catwalk over the boil, and the shutter lock beyond it.
 *
 * The chamber is 38 m by 42 m, floor at -8, the boil's surface at -6, roof at +9. The bridge is all grating at 0: a landing
 * inside each door, a 4 m walk between them, a 16 m by 12 m deck in the middle and a valve deck out either side on a 2 m
 * spur. Two doglegs link the valve decks back to opposite landings. Rails are for looking at and stop nobody, so a dash off the edge goes into the boil. Three tallow mains cross the
 * chamber with their undersides at 7.2, where the Pipe Lurkers hang. Cold light marks the high steel above the boil.
 */
import * as THREE from 'three';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { signPanel } from '../../kit/props';
import { signId } from '../../kit/signs';
import type { MapSpec } from '../spec';
import { BRIDGE, CEIL, CHAMBER, GATES, HANG, LV, SUMP_DEEP_ANCHORS, SUMP_DEEP_PLACES, TALLOW, type Anchor } from './plan';
import { cageLamp, ceiling, GLOW, holeOf, main, portal, saddle, solid, stain, TONE, trim, valve, wall } from './shell';
import { SUMP_ANCHORS } from '../../../campaign/sump/ids';

const Y = BRIDGE.y;
const C = CHAMBER;
/** The chamber's inner faces at its two gate walls, which stand half inside it. */
const FACE_S = C.z1 - 0.5;
const FACE_N = C.z0 + 0.5;
/** The landings inside the doors: wider than the walk, so the Butcher has room to stand and the squad to step out. */
const LAND_S = { x0: 21, x1: 29, z0: 15, z1: FACE_S } as const;
const LAND_N = { x0: 21, x1: 29, z0: FACE_N, z1: -14 } as const;
/** The overhead mains: radius, and the height of the centre line that puts their underside at `HANG.pipes`. */
const MAIN_R = 0.55;
const MAIN_Y = HANG.pipes + MAIN_R;
const MAIN_XS = [20, 25, 30] as const;
const CROSS_Y = 8.62;
const CROSS_ZS = [-14, 0, 14] as const;
/** The boil's surface: its middle at the liquid's level, and its size. */
export const SUMP_DEEP_BOIL = { center: [(C.x0 + C.x1) / 2, HANG.boilSurface, (C.z0 + C.z1) / 2], width: C.x1 - C.x0, depth: C.z1 - C.z0 } as const;
/** The shutter lock between the chamber and the Tallow Line. */
const LOCK = { x0: 20, x1: 30, z0: TALLOW.z0, z1: C.z0 } as const;

/** A grating: the mesh, an edge beam all round, joists under it and one thin collider. Light and shots from below pass it. */
function grating(k: Kit, spec: MapSpec, x0: number, z0: number, x1: number, z1: number): void {
  const g = k.geo;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  g.use('grate').tint(0.62, 0.6, 0.6).slab(cx, Y - 0.04, cz, hx, 0.04, hz, 2, FACE.py | FACE.ny);
  g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  g.bevel(cx, Y - 0.17, z0 + 0.07, hx, 0.17, 0.07, 0.02);
  g.bevel(cx, Y - 0.17, z1 - 0.07, hx, 0.17, 0.07, 0.02);
  g.bevel(x0 + 0.07, Y - 0.17, cz, 0.07, 0.17, hz, 0.02);
  g.bevel(x1 - 0.07, Y - 0.17, cz, 0.07, 0.17, hz, 0.02);
  // Joists run the short way.
  if (hx >= hz) {
    const n = Math.max(1, Math.round((x1 - x0) / 2));
    for (let i = 1; i < n; i++) g.box(x0 + ((x1 - x0) * i) / n, Y - 0.19, cz, 0.045, 0.11, hz - 0.1, FACE.sides | FACE.ny);
  } else {
    const n = Math.max(1, Math.round((z1 - z0) / 2));
    for (let i = 1; i < n; i++) g.box(cx, Y - 0.19, z0 + ((z1 - z0) * i) / n, hx - 0.1, 0.11, 0.045, FACE.sides | FACE.ny);
  }
  g.tint(1);
  k.collide(cx, Y - 0.15, cz, hx, 0.15, hz, 'grate', false);
  spec.plan?.decks.push({ x0, z0, x1, z1 });
}

/** A steel leg from the sump floor to the underside of the grating. */
function pier(k: Kit, x: number, z: number): void {
  solid(k, 'steelDark', x - 0.24, HANG.sumpFloor, z - 0.24, x + 0.24, Y - 0.34, z + 0.24, TONE.steelDark, 0.05);
  trim(k, 'steelDark', x - 0.42, Y - 0.5, z - 0.42, x + 0.42, Y - 0.34, z + 0.42, TONE.steelDark, 0.04);
  // A scum collar where it stands in the boil.
  trim(k, 'rust', x - 0.34, HANG.boilSurface - 0.3, z - 0.34, x + 0.34, HANG.boilSurface + 0.5, z + 0.34, TONE.tallowStain, 0.08);
}

/** Cross-bracing between two legs, above the boil. */
function brace(k: Kit, ax: number, az: number, bx: number, bz: number): void {
  const lo = HANG.boilSurface + 1, hi = Y - 0.7;
  k.geo.tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  k.beam(ax, lo, az, bx, hi, bz, 0.06, 0.06, 'steelDark');
  k.beam(ax, hi, az, bx, lo, bz, 0.06, 0.06, 'steelDark');
  k.geo.tint(1);
}

function shell(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const y0 = HANG.sumpFloor, y1 = C.ceil;
  g.tint(TONE.sootDark[0], TONE.sootDark[1], TONE.sootDark[2]);
  k.floor('concreteDark', C.x0 - 1, C.z0 - 1, C.x1 + 1, C.z1 + 1, y0, 1, 6);
  g.tint(1);
  const tall = { bay: 6, lift: 3.4 } as const;
  wall(k, C.x0 - 0.5, C.z1 + 1, C.x0 - 0.5, C.z0 - 1, y0, y1, [], tall);
  wall(k, C.x1 + 0.5, C.z0 - 1, C.x1 + 0.5, C.z1 + 1, y0, y1, [], tall);
  wall(k, C.x1 + 1, C.z1, C.x0 - 1, C.z1, y0, y1, [holeOf(GATES.bridgeDoor)], { ...tall, back: true });
  wall(k, C.x0 - 1, C.z0, C.x1 + 1, C.z0, y0, y1, [holeOf(GATES.tallowShutter)], { ...tall, back: true });
  ceiling(k, C.x0 - 1, C.z0 - 1, C.x1 + 1, C.z1 + 1, y1);
  // Roof girders east to west.
  for (const z of [-7, 7]) trim(k, 'steelDark', C.x0, y1 - 0.5, z - 0.25, C.x1, y1 + 0.05, z + 0.25, TONE.steelDark, 0.06);

  // The boil. It is the map's lava: anything in it dies. The surface itself moves, so `scenery.ts` lays it (`SUMP_DEEP_BOIL`).
  spec.lava.push(new THREE.Box3(new THREE.Vector3(C.x0, y0, C.z0), new THREE.Vector3(C.x1, HANG.boilSurface + 0.4, C.z1)));
  // The tide mark it leaves on the walls, and the outfalls that feed it.
  g.use('rust').tint(TONE.tallowStain[0], TONE.tallowStain[1], TONE.tallowStain[2]);
  g.box(C.x0 + 0.15, HANG.boilSurface + 0.9, (FACE_N + FACE_S) / 2, 0.01, 1.1, (FACE_S - FACE_N) / 2, FACE.px);
  g.box(C.x1 - 0.15, HANG.boilSurface + 0.9, (FACE_N + FACE_S) / 2, 0.01, 1.1, (FACE_S - FACE_N) / 2, FACE.nx);
  g.box((C.x0 + C.x1) / 2, HANG.boilSurface + 0.9, FACE_N + 0.15, (C.x1 - C.x0) / 2, 1.1, 0.01, FACE.pz);
  g.box((C.x0 + C.x1) / 2, HANG.boilSurface + 0.9, FACE_S - 0.15, (C.x1 - C.x0) / 2, 1.1, 0.01, FACE.nz);
  for (const z of [-15, -9, 9, 15]) {
    for (const [x, d] of [[C.x0, 1], [C.x1, -1]] as const) {
      g.use('rust').tint(TONE.tallowPipe[0], TONE.tallowPipe[1], TONE.tallowPipe[2]).cyl(x, -3.1, z, x + d * 1.1, -3.1, z, 0.4, 0.4, 12, false, true);
      g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]).cyl(x + d * 0.95, -3.1, z, x + d * 1.12, -3.1, z, 0.48, 0.48, 12, true, true);
      g.use('rust').tint(TONE.tallowStain[0], TONE.tallowStain[1], TONE.tallowStain[2]).box(x + d * 0.16, -4.6, z, 0.01, 1.3, 0.3, d > 0 ? FACE.px : FACE.nx);
    }
  }
  g.tint(1);

  portal(k, spec, GATES.tallowShutter, { jamb: 0.6, depth: 0.8 });
  signPanel(k, GATES.tallowShutter.at[0], GATES.tallowShutter.height + 0.95, FACE_N + 0.2, 0, 2.2, 0.55, signId('COOLANT'), false);
  spec.plan?.fills.push({ x0: C.x0, z0: C.z0, x1: C.x1, z1: C.z1, rgb: [0.56, 0.3, 0.1], label: 'ABATTOIR BRIDGE' });
}

function bridge(k: Kit, spec: MapSpec): void {
  const { walk, deck, valveWest: vw, valveEast: ve, spurZ0, spurZ1 } = BRIDGE;
  grating(k, spec, LAND_S.x0, LAND_S.z0, LAND_S.x1, LAND_S.z1);
  grating(k, spec, walk.x0, deck.z1, walk.x1, LAND_S.z0);
  grating(k, spec, deck.x0, deck.z0, deck.x1, deck.z1);
  grating(k, spec, walk.x0, LAND_N.z1, walk.x1, deck.z0);
  grating(k, spec, LAND_N.x0, LAND_N.z0, LAND_N.x1, LAND_N.z1);
  grating(k, spec, vw.x1, spurZ0, deck.x0, spurZ1);
  grating(k, spec, deck.x1, spurZ0, ve.x0, spurZ1);
  grating(k, spec, vw.x0, vw.z0, vw.x1, vw.z1);
  grating(k, spec, ve.x0, ve.z0, ve.x1, ve.z1);

  // Rails round every open edge. They have no collider.
  const r = (...p: number[]) => k.rail(p);
  // The near loop swings east to the Howler. The far loop goes west to flank the Butcher.
  // Leave a break in both sets of rails wherever a player can turn onto a loop.
  r(LAND_S.x0, Y, LAND_S.z1, LAND_S.x0, Y, LAND_S.z0, walk.x0, Y, LAND_S.z0);
  r(LAND_S.x1, Y, LAND_S.z1, LAND_S.x1, Y, 18.5);
  r(LAND_S.x1, Y, 15.5, LAND_S.x1, Y, LAND_S.z0, walk.x1, Y, LAND_S.z0);
  r(LAND_N.x1, Y, LAND_N.z0, LAND_N.x1, Y, LAND_N.z1, walk.x1, Y, LAND_N.z1);
  r(LAND_N.x0, Y, LAND_N.z0, LAND_N.x0, Y, -18.5);
  r(LAND_N.x0, Y, -15.5, LAND_N.x0, Y, LAND_N.z1, walk.x0, Y, LAND_N.z1);
  for (const side of [-1, 1]) {
    const x = 25 + side * 14, z = side * 17, end = 25 + side * 4;
    grating(k, spec, Math.min(end, x - 1.5), z - 1.5, Math.max(end, x + 1.5), z + 1.5);
    grating(k, spec, x - 1.5, side > 0 ? 3 : -15.5, x + 1.5, side > 0 ? 15.5 : -3);
    for (const s of [-1, 1]) {
      const px = x + s * 1.5, pz = z + s * 1.5;
      r(end, Y, pz, px, Y, pz, px, Y, side * 3, x + s * 3, Y, side * 3);
      pier(k, x + s * 1.2, z);
    }
    // The drum breaks the side lane at its elbow. The inner edge is left open to dash past it.
    const dx = x + side * 0.75;
    solid(k, 'steel', dx - 0.55, 0, z - 0.58, dx + 0.55, 1.18, z + 0.58, TONE.pressGreen, 0.12);
    valve(k, dx, 1.18, z, 'y', 0.33, 'paintRed');
    cageLamp(k, dx, 0.62, z - side * 0.58, 0, 0, -side, 'emissiveWhite', GLOW.cold, 15, 8);
  }
  r(walk.x0, Y, LAND_S.z0, walk.x0, Y, deck.z1);
  r(walk.x1, Y, LAND_S.z0, walk.x1, Y, deck.z1);
  r(walk.x0, Y, LAND_N.z1, walk.x0, Y, deck.z0);
  r(walk.x1, Y, LAND_N.z1, walk.x1, Y, deck.z0);
  for (const z of [deck.z0, deck.z1]) {
    const far = z === deck.z0 ? spurZ0 : spurZ1;
    r(walk.x0, Y, z, deck.x0, Y, z, deck.x0, Y, far);
    r(walk.x1, Y, z, deck.x1, Y, z, deck.x1, Y, far);
  }
  for (const z of [spurZ0, spurZ1]) {
    const far = z === spurZ0 ? vw.z0 : vw.z1;
    r(deck.x0, Y, z, vw.x1, Y, z, vw.x1, Y, far);
    r(deck.x1, Y, z, ve.x0, Y, z, ve.x0, Y, far);
    if (z > 0) r(vw.x1, Y, far, vw.x0, Y, far, vw.x0, Y, vw.z0);
    else r(ve.x0, Y, far, ve.x1, Y, far, ve.x1, Y, ve.z1);
  }

  // Legs, in pairs, braced.
  const pairs: readonly (readonly [number, number, number, number])[] = [
    [LAND_S.x0 + 0.4, 17.4, LAND_S.x1 - 0.4, 17.4], [walk.x0 + 0.3, 10.5, walk.x1 - 0.3, 10.5],
    [deck.x0 + 0.4, deck.z1 - 0.4, deck.x1 - 0.4, deck.z1 - 0.4], [deck.x0 + 0.4, deck.z0 + 0.4, deck.x1 - 0.4, deck.z0 + 0.4],
    [walk.x0 + 0.3, -10.5, walk.x1 - 0.3, -10.5], [LAND_N.x0 + 0.4, -17.6, LAND_N.x1 - 0.4, -17.6],
    [vw.x0 + 0.4, vw.z0 + 0.4, vw.x0 + 0.4, vw.z1 - 0.4], [ve.x1 - 0.4, ve.z0 + 0.4, ve.x1 - 0.4, ve.z1 - 0.4],
  ];
  for (const [ax, az, bx, bz] of pairs) {
    pier(k, ax, az);
    pier(k, bx, bz);
    brace(k, ax, az, bx, bz);
  }
  pier(k, 25, 0);

  // Valve manifolds on the deck: waist-high steel either side of the centre line, facing both ways.
  const g = k.geo;
  for (const x of [20, 30]) {
    for (const z of [2.1, -2.1]) {
      solid(k, 'steel', x - 1.4, Y, z - 0.36, x + 1.4, Y + 1.1, z + 0.36, TONE.pressGreen, 0.07);
      trim(k, 'steelDark', x - 1.5, Y, z - 0.46, x + 1.5, Y + 0.14, z + 0.46, TONE.steelDark, 0.03);
      g.use('rust').tint(TONE.tallowPipe[0], TONE.tallowPipe[1], TONE.tallowPipe[2]);
      for (const ox of [-0.85, 0, 0.85]) g.cyl(x + ox, Y + 1.1, z, x + ox, Y + 1.36, z, 0.13, 0.13, 10, false, true);
      g.tint(1);
      for (const ox of [-0.85, 0, 0.85]) valve(k, x + ox, Y + 1.3, z, 'y', 0.2, 'paintYellow');
      g.use('hazard').tint(0.65).box(x, Y + 0.6, z + Math.sign(z) * 0.365, 1.2, 0.06, 0.004, z > 0 ? FACE.pz : FACE.nz);
      g.tint(1);
    }
  }
  stain(k, 25, Y + 0.004, 0.6, 1.6, 1.1, [0.16, 0.05, 0.04]);

  // A riser at the back of each valve deck, up out of the boil to the cross main, with the valve that names the deck.
  for (const [x, d] of [[vw.x0 + 0.8, 1], [ve.x1 - 0.8, -1]] as const) {
    main(k, [x, HANG.boilSurface - 0.6, 0, x, CROSS_Y, 0], 0.32, 'rust', TONE.tallowPipe, true, 5);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]).cyl(x, Y + 0.95, 0, x, Y + 1.45, 0, 0.44, 0.44, 12, true, true);
    g.tint(1);
    valve(k, x + d * 0.4, Y + 1.2, 0, 'x', 0.42, 'paintRed', d);
  }
}

/** The marks a Pipe Lurker hangs from: two collars round the main and a grab bar slung under them. */
function perch(k: Kit, a: Anchor): void {
  const [x, y, z] = a.at;
  const g = k.geo.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  for (const oz of [-0.55, 0.55]) {
    g.cyl(x, MAIN_Y, z + oz - 0.07, x, MAIN_Y, z + oz + 0.07, MAIN_R * 1.16, MAIN_R * 1.16, 14, true, true);
    g.box(x, y - 0.1, z + oz, 0.03, 0.12, 0.03, FACE.sides);
  }
  g.tube([x, y - 0.2, z - 0.7, x, y - 0.2, z + 0.7], 0.035, 6);
  g.use('hazard').tint(0.7).box(x, MAIN_Y, z, MAIN_R * 1.02, MAIN_R * 1.02, 0.42, FACE.px | FACE.nx);
  g.tint(1);
}

function overhead(k: Kit): void {
  for (const x of MAIN_XS) {
    main(k, [x, MAIN_Y, C.z0 + 0.3, x, MAIN_Y, C.z1 - 0.3], MAIN_R, 'rust', TONE.tallowPipe, true, 6);
    for (let z = -17.5; z < 19; z += 7) saddle(k, x, MAIN_Y, z, MAIN_R, 'z', 0, C.ceil - MAIN_Y, 0);
  }
  for (const z of CROSS_ZS) {
    main(k, [C.x0 - 0.3, CROSS_Y, z, C.x1 + 0.3, CROSS_Y, z], 0.26, 'steel', TONE.steel, false, 6);
    for (const x of [12, 38]) saddle(k, x, CROSS_Y, z, 0.26, 'x', 0, C.ceil - CROSS_Y, 0);
  }
  // Feed legs down into the boil from the outer cross mains.
  for (const [x, z] of [[12, 14], [38, 14], [12, -14], [38, -14]] as const) {
    main(k, [x, CROSS_Y, z, x, HANG.boilSurface - 0.6, z], 0.24, 'rust', TONE.tallowPipe, true, 5);
  }
  const P = SUMP_ANCHORS.deep.lurkerPerches;
  perch(k, SUMP_DEEP_ANCHORS[P[0]]);
  perch(k, SUMP_DEEP_ANCHORS[P[1]]);
}

/** Two massive chain drums cantilevered over the open wells, seen against cold inspection lights. */
function winches(k: Kit): void {
  const g = k.geo;
  for (const side of [-1, 1]) {
    const x = 25 + side * 11.8, z = -side * 10.8;
    for (const s of [-1, 1]) {
      const pz = z + s * 1.65;
      k.ibeam(x - 3.2, C.ceil - 0.3, pz, x + 3.2, C.ceil - 0.3, pz, 0.55, 0.4);
      for (const d of [-1, 1]) k.beam(x + d * 3, C.ceil - 0.4, pz, x, 4.8, pz, 0.18, 0.24, 'steelDark');
      g.use('steelDark').tint(...TONE.steel).cyl(x, 4.8, pz - 0.16, x, 4.8, pz + 0.16, 2.32, 2.32, 24, true, true);
      const face = pz + side * 0.2;
      for (let j = 0; j < 12; j++) {
        const a = Math.PI * j / 6, dx = Math.cos(a), dy = Math.sin(a);
        k.beam(x + dx * 0.46, 4.8 + dy * 0.46, face, x + dx * 2.56, 4.8 + dy * 2.56, face, 0.14, 0.14, 'steel');
      }
    }
    g.use('rust').tint(...TONE.tallowPipe).cyl(x, 4.8, z - 2.2, x, 4.8, z + 2.2, 0.65, 0.65, 16, true, true);
    for (let j = -4; j <= 4; j++) {
      const pz = z + j * 0.32;
      g.use('steelDark').tint(...TONE.soot).cyl(x, 4.8, pz - 0.15, x, 4.8, pz + 0.15, 1.58, 1.58, 16, true, true);
      if (j % 2 === 0) g.cyl(x + side * 1.5, -6.3, pz, x + side * 1.5, 4.8, pz, 0.09, 0.09, 6, false, false);
    }
    k.collide(x, 4.8, z, 2.1, 2.1, 1.85, 'metal');
    cageLamp(k, x, 5.8, z - side * 4, 0, 0, side, 'emissiveCyan', 0x70baff, 120, 17);
    k.beam(x, 6, z - side * 4, x, C.ceil, z - side * 4, 0.09, 0.09);
  }
  g.tint(1);
  cageLamp(k, 25, 5.9, FACE_N + 0.25, 0, 0, 1, 'emissiveWhite', GLOW.cold, 80, 16);
}

function lights(k: Kit): void {
  const y = HANG.boilSurface + 1.3;
  for (const [x, z] of [[14, 12], [36, 12], [14, -12], [36, -12]] as const) k.light(x, y, z, GLOW.boil, 96, 15);
  k.light(25, y - 0.2, 0, GLOW.boil, 64, 14);
  // What comes up past the edges of the walk and the deck: on the rails, the grating and the legs of whoever stands there.
  for (const [x, z] of [[21.4, 13], [28.6, 13], [21.4, -13], [28.6, -13], [15.4, 4.5], [34.6, 4.5], [15.4, -4.5], [34.6, -4.5]] as const) k.light(x, -0.7, z, GLOW.boil, 54, 5.5);
  k.light(25, y - 0.2, 13, GLOW.boilDeep, 50, 15);
  k.light(25, y - 0.2, -13, GLOW.boilDeep, 50, 15);
}

/** The shutter lock: a bare room that turns the route west, with the cold coming in from the Tallow Line. */
function shutterLock(k: Kit, spec: MapSpec): void {
  const top = CEIL.gallery;
  k.geo.tint(TONE.soot[0], TONE.soot[1], TONE.soot[2]);
  k.floor('concrete', LOCK.x0 - 0.5, LOCK.z0 - 1, LOCK.x1 + 1, FACE_N, LV.floor, 1, 3);
  k.geo.tint(1);
  wall(k, LOCK.x1 + 0.5, LOCK.z0 - 1, LOCK.x1 + 0.5, LOCK.z1, LV.floor, top);
  wall(k, LOCK.x0 - 0.5, LOCK.z0 - 0.5, LOCK.x1 + 1, LOCK.z0 - 0.5, LV.floor, top);
  wall(k, LOCK.x0 - 0.5, LOCK.z1, LOCK.x0 - 0.5, TALLOW.z1, LV.floor, top, [], { pilasters: false });
  ceiling(k, LOCK.x0 - 0.5, LOCK.z0 - 1, LOCK.x1 + 1, LOCK.z1 - 0.5, top);
  // Crates against the east wall, and one lamp: cold, where the gallery's were warm.
  solid(k, 'panel', 28.4, LV.floor, -39.6, 29.9, 1.0, -37.4, [0.36, 0.4, 0.44], 0.05);
  solid(k, 'panel', 28.6, 1.0, -39.4, 29.8, 1.8, -38.0, [0.4, 0.44, 0.48], 0.05);
  solid(k, 'panel', 28.5, LV.floor, -29.4, 29.9, 0.9, -27.2, [0.36, 0.4, 0.44], 0.05);
  cageLamp(k, 25, top - 0.02, -31, 0, -1, 0, 'emissiveWhite', GLOW.cold, 18, 11);
  stain(k, SUMP_DEEP_PLACES.butcherPost.at[0], LV.floor, C.z0 - 1.6, 1.4, 0.7, [0.16, 0.05, 0.04]);
  spec.plan?.fills.push({ x0: LOCK.x0, z0: LOCK.z0, x1: LOCK.x1, z1: LOCK.z1, rgb: [0.3, 0.34, 0.4], label: 'SHUTTER LOCK' });
}

export function authorBridge(k: Kit, spec: MapSpec): void {
  shell(k, spec);
  bridge(k, spec);
  overhead(k);
  winches(k);
  lights(k);
  shutterLock(k, spec);
}

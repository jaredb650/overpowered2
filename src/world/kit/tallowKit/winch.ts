/**
 * The three crane winches that hold the Misprint up (`docs/notes/sump-models.md` 5.1): FEED, REPAIR, TETHER.
 *
 * One carriage, 2.6 m long, 1.6 m wide and 1.4 m tall, hung under the crane rail on four wheels. Its floor-facing
 * front is a canted bay behind a roll shutter 1.5 m by 0.75 m: shut, it is armour; open, the drum inside shows lit
 * amber between its cable wraps, and that is the weakspot (`shutter`). The three differ in what hangs under the
 * belly and in the name stencilled on both long sides and both ends of the belly.
 *
 * Origin: the middle of the rail's underside (the top of the carriage). X runs along the rail, the shutter faces +Z
 * and down. The carriage hangs toward -Y. The wheels stand above the origin, on the rail's lower flange.
 *
 * This file is the model and its switches. The moves (`winch_track`, `winch_reel_in`...) and the lines to the boss are
 * the Misprint lane's (`src/enemies/misprint/winch.ts`).
 */
import * as THREE from 'three';
import type { MisprintWinchKind } from '../../../campaign/sump/ids';
import {
  TALLOW, Parts, cached, mesh, lathe, tube, rod, chamferBox, prism, stud, tallowMaterials, glowMaterial, stencilDecal, layDecal,
} from './core';

export const MISPRINT_WINCH = {
  length: 2.6,
  width: 1.6,
  height: 1.4,
  shutterWidth: 1.5,
  shutterHeight: 0.75,
  /** Radius of the hit sphere at `weakspot`. */
  weakspotRadius: 0.6,
  /** The crane rail this is cut for: an I-beam whose lower flange is at most this wide. */
  railFlange: 0.4,
} as const;

export interface NeedleArm {
  /** Turns about Z to reach down, about Y to swing. Rotation 0 hangs the link straight down. */
  shoulder: THREE.Object3D;
  /** Turns about Z. */
  elbow: THREE.Object3D;
  /** The needle's point. */
  tip: THREE.Object3D;
}

export interface MisprintWinch {
  kind: MisprintWinchKind;
  group: THREE.Group;
  /** The carriage below its wheels: what sags when the winch is destroyed. */
  body: THREE.Group;
  /** The roll shutter curtain. Named `shutter`. */
  shutter: THREE.Mesh;
  /** The drum behind the shutter. Turn it about X to reel. */
  drum: THREE.Object3D;
  lamp: THREE.Mesh;
  /** Centre of the shutter: the hit sphere (`MISPRINT_WINCH.weakspotRadius`) and where a burst belongs. */
  weakspot: THREE.Object3D;
  /** Where this winch's line leaves the carriage. */
  lineSocket: THREE.Object3D;
  /** REPAIR only: the two jointed needle arms. */
  needleArms: NeedleArm[];
  /** TETHER only: the hook block under the drum. Lower it by moving it along -Y. */
  hookBlock: THREE.Object3D | null;
  /** 0 shut to 1 rolled up. */
  setShutterOpen(open: number): void;
  /** 0 dark to 1 the resting amber; above 1 for `winch_strain`. */
  setCoreGlow(level: number): void;
  /** The warning lamp, 0 to 1. */
  setLamp(level: number): void;
  /** Shutter blown out, drum dark, lamp dead, carriage sagging on one wheel. */
  setDestroyed(destroyed: boolean): void;
  dispose(): void;
}

// The carriage's cross-section, as z, y pairs. The slope from D down to G is the floor-facing front.
const DECK = -0.16;
const D: readonly [number, number] = [0.8, -0.52];
const G: readonly [number, number] = [0.15, -1.17];
const BAY = 0.38;
const K = Math.SQRT1_2;
/** Up the slope (z, y) and out of it. */
const UP: readonly [number, number] = [K, K];
const OUT: readonly [number, number] = [K, -K];
const BELLY = -1.25;
const BELLY_Z = -0.265;

const SIDE_OUTLINE = [-0.72, DECK, 0.72, DECK, 0.8, DECK - 0.08, D[0], D[1], G[0], G[1], 0.07, BELLY, -0.62, BELLY, -0.8, -1.07, -0.8, DECK - 0.08];
const MID_OUTLINE = [
  -0.72, DECK, 0.72, DECK, 0.8, DECK - 0.08, D[0], D[1],
  D[0] - OUT[0] * BAY, D[1] - OUT[1] * BAY, G[0] - OUT[0] * BAY, G[1] - OUT[1] * BAY,
  G[0], G[1], 0.07, BELLY, -0.62, BELLY, -0.8, -1.07, -0.8, DECK - 0.08,
];

const SHUT_H = MISPRINT_WINCH.shutterHeight;
const SHUT_HALF = MISPRINT_WINCH.shutterWidth / 2;
const SILL = 0.03;
const INSET = 0.03;
const ROLL_R = 0.055;
const SLATS = 9;

/** A point on the slope: `s` metres up from G, `out` metres proud of the plate. Returns [y, z]. */
function onSlope(s: number, out = 0): [number, number] {
  return [G[1] + UP[1] * s + OUT[1] * out, G[0] + UP[0] * s + OUT[0] * out];
}

const SLOPE_ROT: readonly [number, number, number] = [Math.PI / 4, 0, 0];
const PROFILE_ROT: readonly [number, number, number] = [0, -Math.PI / 2, 0];

function carriage(b: Parts): void {
  const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid, DK = TALLOW.steelDeep;
  // Three lengths of the same section; the middle one has the bay cut into its slope.
  b.steel(prism(MID_OUTLINE, 1.5, 0.02), S, { rot: PROFILE_ROT });
  for (const s of [-1, 1]) b.steel(prism(SIDE_OUTLINE, 0.47, 0.02), S, { rot: PROFILE_ROT, at: [s * 0.985, 0, 0] });
  // Buffers on both ends, with a rubber face.
  for (const s of [-1, 1]) {
    b.steel(chamferBox(0.07, 0.5, 1.1, 0.02), M, { at: [s * 1.255, -0.62, 0] });
    for (const z of [-0.36, 0.36]) b.matte(new THREE.BoxGeometry(0.035, 0.2, 0.2), TALLOW.rubber, { at: [s * 1.29, -0.62, z], smooth: false });
  }
  // Bolted armour: the back face, the band above the shutter, the belly ends.
  b.steel(chamferBox(2.1, 0.68, 0.03, 0.012), M, { at: [0, -0.66, -0.812] });
  for (let i = 0; i < 4; i++) for (const y of [-0.37, -0.95]) b.steel(stud(0.022, 0.016, 4), E, { at: [-0.96 + i * 0.64, y, -0.827], rot: [-Math.PI / 2, 0, 0] });
  b.steel(new THREE.BoxGeometry(2.1, 0.19, 0.025), M, { at: [0, -0.385, 0.81] });
  for (const s of [-1, 1]) b.steel(new THREE.BoxGeometry(0.42, 0.02, 0.62), M, { at: [s * 0.985, BELLY - 0.008, BELLY_Z] });
  // Shutter frame on the slope: guides either side, a sill, and the rounded lintel the curtain rolls up behind.
  const [my, mz] = onSlope(0.46, 0.012);
  for (const s of [-1, 1]) b.steel(chamferBox(0.06, 0.9, 0.06, 0.012), E, { at: [s * (SHUT_HALF + 0.03), my, mz], rot: SLOPE_ROT });
  const [sy, sz] = onSlope(SILL / 2, 0.01);
  b.steel(new THREE.BoxGeometry(1.62, 0.07, 0.06), E, { at: [0, sy, sz], rot: SLOPE_ROT });
  const [ly, lz] = onSlope(SILL + SHUT_H + 0.07, 0.0);
  b.round(new THREE.CylinderGeometry(0.075, 0.075, 1.62, 8), M, { at: [0, ly, lz], rot: [0, 0, Math.PI / 2] });
  // Stub shafts and bearing blocks that carry the drum between the bay's side walls.
  const [dy, dz] = onSlope(SILL + SHUT_H / 2, -0.21);
  for (const s of [-1, 1]) b.steel(new THREE.BoxGeometry(0.1, 0.16, 0.16), DK, { at: [s * 0.7, dy, dz], rot: SLOPE_ROT });
  // Wheels and yokes: fixed to the rail, so they are a pile of their own and do not sag with the body.
  for (const sx of [-1, 1]) {
    for (const sz2 of [-1, 1]) {
      b.add('truck', new THREE.CylinderGeometry(0.12, 0.12, 0.07, 8), E, { at: [sx * 0.85, 0.16, sz2 * 0.11], rot: [Math.PI / 2, 0, 0], smooth: true });
      b.add('truck', prism([-0.15, 0.3, 0.15, 0.3, 0.15, -0.14, 0.09, -0.2, -0.09, -0.2, -0.15, -0.14], 0.035), M, { at: [sx * 0.85, 0, sz2 * 0.245] });
      b.add('truck', stud(0.045, 0.02, 4), E, { at: [sx * 0.85, 0.16, sz2 * 0.262], rot: [sz2 * Math.PI / 2, 0, 0] });
    }
    b.add('truck', new THREE.BoxGeometry(0.22, 0.07, 0.52), S, { at: [sx * 0.85, -0.11, 0] });
  }
}

/** The drum behind the shutter. Its own mesh, because it turns. Built about the origin, axis on X. */
function drum(b: Parts): void {
  const E = TALLOW.steelEdge, DK = TALLOW.steelDeep;
  const turn: readonly [number, number, number] = [0, 0, Math.PI / 2];
  // Five wraps of cable with a gap between each, turned as one piece: the gaps are where the heat shows.
  const wraps: number[] = [0.118, -0.62];
  for (let i = 0; i < 5; i++) {
    const x = -0.48 + i * 0.24;
    wraps.push(0.118, x - 0.105, 0.146, x - 0.085, 0.146, x + 0.085, 0.118, x + 0.105);
  }
  wraps.push(0.118, 0.62);
  b.round(lathe(wraps, 9), E, { rot: turn, grade: (p, c) => { if (Math.hypot(p.y, p.z) < 0.13) c.set(DK); } });
  for (const s of [-1, 1]) {
    b.round(lathe([0.05, 0, 0.158, 0, 0.158, 0.03], 9), TALLOW.steelMid, { at: [s * 0.635, 0, 0], rot: [0, 0, -s * Math.PI / 2] });
    // Dogs on the flange rim, so a turning drum can be seen to turn.
    for (let k = 0; k < 2; k++) {
      const a = k * Math.PI + s;
      b.steel(new THREE.BoxGeometry(0.03, 0.05, 0.04), E, { at: [s * 0.62, Math.cos(a) * 0.15, Math.sin(a) * 0.15], rot: [a, 0, 0] });
    }
  }
}

/** The light in the bay: thin amber rings between the wraps, and its wash on the wall behind. */
function core(b: Parts): void {
  const [dy, dz] = onSlope(SILL + SHUT_H / 2, -0.21);
  for (let i = 0; i < 4; i++) {
    const x = -0.36 + i * 0.24;
    b.glow(new THREE.CylinderGeometry(0.124, 0.124, 0.026, 9, 1, true), TALLOW.weakspot, 3.2, { at: [x, dy, dz], rot: [0, 0, Math.PI / 2] }, 'core');
  }
  const [wy, wz] = onSlope(SILL + SHUT_H / 2, -BAY + 0.006);
  b.glow(new THREE.PlaneGeometry(1.46, 0.8, 6, 3), TALLOW.weakspot, 1, {
    at: [0, wy, wz], rot: SLOPE_ROT,
    grade: (p, c) => {
      const across = Math.abs(p.x) / 0.73;
      const along = Math.abs((p.y - wy) * K + (p.z - wz) * K) / 0.4;
      c.multiplyScalar(0.3 * Math.max(0, 1 - across * across * 0.7) * Math.max(0, 1 - along * along));
    },
  }, 'core');
}

function lampParts(b: Parts): void {
  // A caged beacon on the back lower chamfer, where it shows from the floor.
  const at: [number, number, number] = [-0.95, -1.16, -0.71];
  const rot: [number, number, number] = [-Math.PI * 0.75, 0, 0];
  b.round(lathe([0.07, 0, 0.07, 0.03, 0.05, 0.03], 6), TALLOW.steelEdge, { at, rot });
  b.glow(lathe([0.042, 0.03, 0.042, 0.085, 0.03, 0.105, 0, 0.11], 6, { soft: true }), TALLOW.beacon, 2.6, { at, rot }, 'lamp');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const c = Math.cos(a) * 0.052, s = Math.sin(a) * 0.052;
    b.round(tube([c, 0.03, s, c, 0.1, s, c * 0.5, 0.125, s * 0.5, 0, 0.13, 0], 0.005, 3, 1), TALLOW.steelEdge, { at, rot });
  }
}

function feedGear(b: Parts): void {
  const E = TALLOW.steelEdge, M = TALLOW.steelMid;
  const hang: readonly [number, number, number] = [Math.PI, 0, 0];
  const at: readonly [number, number, number] = [0, BELLY, BELLY_Z];
  b.round(lathe([0.27, 0, 0.27, 0.035, 0.21, 0.035, 0.21, 0.08], 12), E, { at, rot: hang });
  // The hose stub: fat, ribbed, slick.
  b.matte(lathe([0.2, 0.08, 0.165, 0.105, 0.205, 0.135, 0.165, 0.165, 0.205, 0.195, 0.165, 0.225, 0.19, 0.25], 12, { soft: true }), '#1c1f21', { at, rot: hang });
  b.round(lathe([0.195, 0.25, 0.195, 0.3, 0.15, 0.3, 0.15, 0.26], 12), M, { at, rot: hang });
  b.matte(lathe([0.15, 0.27, 0, 0.27], 12), '#070808', { at, rot: hang, smooth: false });
  for (const [a, len] of [[0.4, 0.13], [2.3, 0.08], [4.1, 0.17]] as const) {
    const x = Math.cos(a) * 0.172, z = BELLY_Z + Math.sin(a) * 0.172;
    b.wax(new THREE.ConeGeometry(0.02, len, 5), TALLOW.tallow, { at: [x, BELLY - 0.3 - len / 2, z], rot: [Math.PI, 0, 0] });
  }
  // The ring of clone hooks round it.
  const ringY = BELLY - 0.12;
  b.round(new THREE.TorusGeometry(0.5, 0.018, 3, 14), E, { at: [0, ringY, BELLY_Z], rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
    b.round(rod([Math.cos(a) * 0.3, BELLY, BELLY_Z + Math.sin(a) * 0.3], [Math.cos(a) * 0.5, ringY, BELLY_Z + Math.sin(a) * 0.5], 0.014, 3), M);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const c = Math.cos(a), s = Math.sin(a);
    const p = (r: number, y: number) => [c * r, ringY + y, BELLY_Z + s * r];
    b.round(tube([...p(0.5, -0.01), ...p(0.5, -0.1), ...p(0.515, -0.15), ...p(0.555, -0.165), ...p(0.585, -0.13), ...p(0.58, -0.09)], 0.009, 3, 1), E);
  }
}

function repairGear(b: Parts): void {
  const E = TALLOW.steelEdge, M = TALLOW.steelMid;
  const thread = '#7f8683';
  // The spool of filament, hung under the belly on two plates.
  const sx = -0.52, sy = BELLY - 0.2;
  const turn: readonly [number, number, number] = [0, 0, Math.PI / 2];
  b.matte(lathe([0.16, -0.16, 0.172, -0.08, 0.176, 0, 0.172, 0.08, 0.16, 0.16], 12, { soft: true }), thread, { at: [sx, sy, BELLY_Z], rot: turn });
  for (const s of [-1, 1]) {
    b.round(lathe([0.04, 0, 0.2, 0, 0.2, 0.02], 12), E, { at: [sx + s * 0.17, sy, BELLY_Z], rot: [0, 0, -s * Math.PI / 2] });
    b.steel(prism([-0.09, 0.2, 0.09, 0.2, 0.05, -0.05, -0.05, -0.05], 0.025, 0.006), M, { at: [sx + s * 0.215, sy, BELLY_Z], rot: PROFILE_ROT });
  }
  // The comb the filaments leave through, and the first hand of each.
  b.steel(chamferBox(0.34, 0.07, 0.1, 0.015), M, { at: [0, BELLY - 0.035, BELLY_Z] });
  for (let i = 0; i < 6; i++) {
    const x = -0.125 + i * 0.05;
    b.matte(rod([x, BELLY - 0.07, BELLY_Z], [x * 0.5, BELLY - 0.26, BELLY_Z], 0.007, 3), '#9aa19e');
  }
  b.matte(tube([sx + 0.05, sy - 0.17, BELLY_Z, -0.3, BELLY - 0.3, BELLY_Z, -0.12, BELLY - 0.13, BELLY_Z], 0.012, 3, 2), '#9aa19e');
  // Turrets the two needle arms swing on.
  for (const s of [-1, 1]) b.round(lathe([0.085, 0, 0.085, 0.05, 0.06, 0.07], 10), E, { at: [0.5, BELLY, BELLY_Z + s * 0.2], rot: [Math.PI, 0, 0] });
}

/** One needle arm's two links, each built hanging from its own joint along -Y. */
function needleLinks(): { upper: Parts; fore: Parts } {
  const E = TALLOW.steelEdge, M = TALLOW.steelMid;
  const upper = new Parts();
  const pin: readonly [number, number, number] = [Math.PI / 2, 0, 0];
  upper.steel(prism([-0.04, 0.03, 0.04, 0.03, 0.028, -0.4, -0.028, -0.4], 0.035, 0.008), M);
  upper.round(new THREE.CylinderGeometry(0.05, 0.05, 0.07, 6), E, { rot: pin });
  upper.round(new THREE.CylinderGeometry(0.04, 0.04, 0.075, 6), E, { at: [0, -0.4, 0], rot: pin });
  const fore = new Parts();
  fore.steel(prism([-0.026, 0.02, 0.026, 0.02, 0.016, -0.32, -0.016, -0.32], 0.028, 0.006), TALLOW.steel);
  fore.round(lathe([0.022, -0.36, 0.022, -0.31], 6), E);
  // The needle: long, bright, with an eye near the point for the filament.
  fore.round(rod([0, -0.36, 0], [0, -0.7, 0], 0.011, 5, 0.002), '#8d99a3');
  return { upper, fore };
}

function tetherGear(b: Parts): void {
  const E = TALLOW.steelEdge, M = TALLOW.steelMid, S = TALLOW.steel;
  const cy = BELLY - 0.2;
  const turn: readonly [number, number, number] = [0, 0, Math.PI / 2];
  // Cheek plates, the heavy drum between them, and the gearbox on one end.
  for (const s of [-1, 1]) b.steel(prism([-0.26, 0.2, 0.26, 0.2, 0.2, -0.16, 0.08, -0.26, -0.08, -0.26, -0.2, -0.16], 0.05), M, { at: [s * 0.5, cy, BELLY_Z], rot: PROFILE_ROT });
  b.round(lathe([0.17, -0.44, 0.188, -0.385, 0.17, -0.33, 0.188, -0.275, 0.17, -0.22, 0.188, -0.11, 0.17, 0, 0.188, 0.11, 0.17, 0.22, 0.188, 0.33, 0.17, 0.44], 10, { soft: true }), E, { at: [0, cy, BELLY_Z], rot: turn });
  for (const s of [-1, 1]) b.round(lathe([0.06, 0, 0.23, 0, 0.23, 0.03], 12), S, { at: [s * 0.445, cy, BELLY_Z], rot: [0, 0, -s * Math.PI / 2] });
  b.steel(chamferBox(0.22, 0.3, 0.34, 0.03), S, { at: [0.66, cy + 0.04, BELLY_Z] });
  for (let i = 0; i < 4; i++) b.steel(new THREE.BoxGeometry(0.24, 0.02, 0.36), M, { at: [0.66, cy - 0.06 + i * 0.065, BELLY_Z] });
  b.round(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 8), M, { at: [0.84, cy + 0.04, BELLY_Z], rot: turn });
  // Fairlead rollers the cable leaves between.
  for (const z of [-0.07, 0.07]) b.round(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), M, { at: [0, cy - 0.215, BELLY_Z + z], rot: turn });
}

/** The hook block, built about its sheave pin. */
function hookBlock(): Parts {
  const E = TALLOW.steelEdge, M = TALLOW.steelMid;
  const b = new Parts();
  for (const s of [-1, 1]) b.steel(prism([-0.13, 0.12, 0.13, 0.12, 0.15, 0, 0.07, -0.2, -0.07, -0.2, -0.15, 0], 0.03), M, { at: [s * 0.07, 0, 0], rot: PROFILE_ROT });
  b.round(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8), E, { rot: [0, 0, Math.PI / 2] });
  b.round(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 6), TALLOW.steel, { rot: [0, 0, Math.PI / 2] });
  b.round(lathe([0.05, -0.27, 0.05, -0.19], 8), E);
  b.round(tube([0, -0.27, 0, 0, -0.36, 0, 0, -0.45, 0.04, 0, -0.5, 0.12, 0, -0.46, 0.2, 0, -0.37, 0.215], 0.035, 5, 1), E);
  b.round(rod([0, -0.37, 0.215], [0, -0.27, 0.19], 0.035, 5, 0.006), E);
  return b;
}

/** What is left in the frame once the shutter is blown out: three slats hanging by an end. */
function wreck(b: Parts): void {
  const E = TALLOW.steelEdge;
  const [y0, z0] = onSlope(SILL + SHUT_H - 0.02, 0.01);
  b.add('wreck', new THREE.BoxGeometry(1.1, 0.08, 0.012), E, { at: [-0.18, y0 - 0.06, z0 - 0.02], rot: [Math.PI / 4, 0.1, 0.24] });
  b.add('wreck', new THREE.BoxGeometry(0.8, 0.08, 0.012), E, { at: [0.3, y0 - 0.2, z0 - 0.1], rot: [0.5, -0.2, -0.5] });
  b.add('wreck', new THREE.BoxGeometry(0.5, 0.08, 0.012), TALLOW.steelDeep, { at: [-0.45, y0 - 0.3, z0 - 0.2], rot: [1.0, 0.3, 1.1] });
}

interface SlatVert { x: number; s: number; w: number; nu: number; nw: number }

/** The curtain: nine slats that follow the slope and wind onto a roll under the lintel. */
function makeShutter(): { geometry: THREE.BufferGeometry; set: (open: number) => void } {
  const verts: SlatVert[] = [];
  const colors: number[] = [];
  const pitch = SHUT_H / SLATS;
  const c = new THREE.Color();
  // A slat's face in cross-section: a shallow crown. Each laps a little under the next, so a shut curtain shows no light.
  const us = [-0.56, -0.24, 0.24, 0.56].map(v => v * pitch), ws = [-0.004, 0.013, 0.013, -0.004];
  for (let i = 0; i < SLATS; i++) {
    const centre = (i + 0.5) * pitch;
    c.set(i === 0 ? TALLOW.steelEdge : TALLOW.steelMid).multiplyScalar(i === 0 ? 1 : 0.86 + 0.1 * ((i * 7) % 4));
    for (let k = 0; k < 3; k++) {
      const du = us[k + 1]! - us[k]!, dw = ws[k + 1]! - ws[k]!;
      const len = Math.hypot(du, dw);
      const corner = (x: number, j: number): SlatVert => ({ x, s: centre + us[j]!, w: ws[j]!, nu: -dw / len, nw: du / len });
      const a = corner(-SHUT_HALF, k), b2 = corner(SHUT_HALF, k), c2 = corner(SHUT_HALF, k + 1), d2 = corner(-SHUT_HALF, k + 1);
      verts.push(a, b2, c2, a, c2, d2);
      for (let v = 0; v < 6; v++) colors.push(c.r, c.g, c.b);
    }
  }
  const pos = new Float32Array(verts.length * 3), nor = new Float32Array(verts.length * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  /** Where the curtain meets the roll: the top of the opening, on the curtain's plane. */
  const [ty, tz] = onSlope(SILL + SHUT_H, -INSET);
  const cy = ty - OUT[1] * ROLL_R, cz = tz - OUT[0] * ROLL_R;
  const [by, bz] = onSlope(SILL, -INSET);
  const set = (open: number) => {
    const lift = Math.min(1, Math.max(0, open)) * SHUT_H;
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]!;
      const s = v.s + lift;
      let y: number, z: number, ny: number, nz: number;
      if (s <= SHUT_H) {
        y = by + UP[1] * s + OUT[1] * v.w;
        z = bz + UP[0] * s + OUT[0] * v.w;
        ny = UP[1] * v.nu + OUT[1] * v.nw;
        nz = UP[0] * v.nu + OUT[0] * v.nw;
      } else {
        const phi = (s - SHUT_H) / ROLL_R, cs = Math.cos(phi), sn = Math.sin(phi);
        const ry = OUT[1] * cs + UP[1] * sn, rz = OUT[0] * cs + UP[0] * sn;
        const tyy = -OUT[1] * sn + UP[1] * cs, tzz = -OUT[0] * sn + UP[0] * cs;
        y = cy + ry * (ROLL_R + v.w);
        z = cz + rz * (ROLL_R + v.w);
        ny = tyy * v.nu + ry * v.nw;
        nz = tzz * v.nu + rz * v.nw;
      }
      pos[i * 3] = v.x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      nor[i * 3] = 0; nor[i * 3 + 1] = ny; nor[i * 3 + 2] = nz;
    }
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('normal').needsUpdate = true;
  };
  set(0);
  // The roll stays inside the same space as the shut curtain, so one sphere bounds every state.
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += 0.1;
  return { geometry, set };
}

const NAMES: Record<MisprintWinchKind, string> = { feed: 'FEED', repair: 'REPAIR', tether: 'TETHER' };

export function createMisprintWinch(kind: MisprintWinchKind): MisprintWinch {
  const built = cached(`winch:${kind}`, () => {
    const b = new Parts();
    carriage(b);
    core(b);
    lampParts(b);
    wreck(b);
    if (kind === 'feed') feedGear(b);
    else if (kind === 'repair') repairGear(b);
    else tetherGear(b);
    return b;
  });
  const drumBuilt = cached('winch:drum', () => { const b = new Parts(); drum(b); return b; });
  const m = tallowMaterials();
  const group = new THREE.Group();
  group.name = `tallow:winch:${kind}`;
  const body = new THREE.Group();
  body.name = 'body';
  group.add(body);
  mesh(group, built, 'truck', m.steel);
  mesh(body, built, 'steel', m.steel);
  mesh(body, built, 'matte', m.matte);
  mesh(body, built, 'wax', m.wax);
  const coreMat = glowMaterial(), lampMat = glowMaterial();
  mesh(body, built, 'core', coreMat);
  const lamp = mesh(body, built, 'lamp', lampMat)!;
  const wreckMesh = mesh(body, built, 'wreck', m.steel)!;
  wreckMesh.visible = false;

  const [dy, dz] = onSlope(SILL + SHUT_H / 2, -0.21);
  const drumNode = new THREE.Group();
  drumNode.name = 'drum';
  drumNode.position.set(0, dy, dz);
  mesh(drumNode, drumBuilt, 'steel', m.steel);
  body.add(drumNode);

  const curtain = makeShutter();
  const shutter = new THREE.Mesh(curtain.geometry, m.steel);
  shutter.name = 'shutter';
  body.add(shutter);

  const [wy, wz] = onSlope(SILL + SHUT_H / 2, 0);
  const weakspot = new THREE.Object3D();
  weakspot.name = 'weakspot';
  weakspot.position.set(0, wy, wz);
  const lineSocket = new THREE.Object3D();
  lineSocket.name = 'line';
  lineSocket.position.set(0, kind === 'feed' ? BELLY - 0.3 : kind === 'repair' ? BELLY - 0.26 : BELLY - 0.42, BELLY_Z);
  body.add(weakspot, lineSocket);

  // The name: big on the back, on the band over the shutter, and across both ends of the belly for anyone under it.
  const name = NAMES[kind];
  body.add(layDecal(stencilDecal(name, 0.36, 1.7), [0, -0.66, -0.827], [0, 0, -1], [-1, 0, 0]));
  body.add(layDecal(stencilDecal(name, 0.15, 1.2), [0, -0.385, 0.8225], [0, 0, 1], [1, 0, 0]));
  for (const s of [-1, 1]) body.add(layDecal(stencilDecal(name, 0.26, 0.56), [s * 0.985, BELLY - 0.018, BELLY_Z], [0, -1, 0], [0, 0, -s]));

  const needleArms: NeedleArm[] = [];
  let hook: THREE.Object3D | null = null;
  if (kind === 'repair') {
    const upper = cached('winch:needleUpper', () => needleLinks().upper), fore = cached('winch:needleFore', () => needleLinks().fore);
    for (const s of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(0.5, BELLY - 0.075, BELLY_Z + s * 0.2);
      // Folded for travel: the upper link back along the belly, the needle tucked forward under it.
      shoulder.rotation.set(0, 0, -1.25);
      const elbow = new THREE.Group();
      elbow.position.set(0, -0.4, 0);
      elbow.rotation.set(0, 0, 2.65);
      const tip = new THREE.Object3D();
      tip.position.set(0, -0.7, 0);
      mesh(shoulder, upper, 'steel', m.steel);
      mesh(elbow, fore, 'steel', m.steel);
      elbow.add(tip);
      shoulder.add(elbow);
      body.add(shoulder);
      needleArms.push({ shoulder, elbow, tip });
    }
  } else if (kind === 'tether') {
    hook = new THREE.Group();
    hook.name = 'hookBlock';
    hook.position.set(0, BELLY - 0.62, BELLY_Z);
    mesh(hook, cached('winch:hookBlock', hookBlock), 'steel', m.steel);
    body.add(hook);
  }

  let destroyed = false, coreLevel = 1, lampLevel = 0;
  const apply = () => {
    coreMat.color.setScalar(destroyed ? 0 : coreLevel);
    lampMat.color.setScalar(destroyed ? 0 : 0.04 + 0.96 * lampLevel);
  };
  apply();
  return {
    kind, group, body, shutter, drum: drumNode, lamp, weakspot, lineSocket, needleArms, hookBlock: hook,
    setShutterOpen: open => curtain.set(open),
    setCoreGlow: level => { coreLevel = Math.max(0, level); apply(); },
    setLamp: level => { lampLevel = Math.min(1, Math.max(0, level)); apply(); },
    setDestroyed: on => {
      destroyed = on;
      shutter.visible = !on;
      wreckMesh.visible = on;
      // Sagging on one wheel: one end down, and rolled toward the shutter side.
      body.rotation.set(on ? 0.1 : 0, 0, on ? -0.075 : 0);
      body.position.set(0, on ? -0.05 : 0, 0);
      apply();
    },
    dispose: () => {
      curtain.geometry.dispose();
      coreMat.dispose();
      lampMat.dispose();
    },
  };
}

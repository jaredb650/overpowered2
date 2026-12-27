/**
 * The shop pod's model (`pods.ts`, supply mode): a six-sided armoured kiosk. Three of its sides are doors that fall outward as
 * ramps; behind each is a counter with a lit screen, a keypad, a card reader, a bell, a receipt nobody took and goods on a
 * pegboard below. Between them are three armoured piers, each with a landing leg and hardware of its own.
 * As the doors go down the nose rides up on its mast and uncovers a lit drum that turns: SHOP and a money bag, by turns.
 *
 * Three materials: the painted livery and the signs (both `shopPodArt.ts`), and the Frame's rolled steel for all the hardware.
 * The three screens show different pages and change every few seconds.
 */
import * as THREE from 'three';
import { smoothstep, TAU } from '../../core/math';
import { finishPlate, frameMaterials } from '../../frame/models/finish';
import { ModelBuilder, type ModelMaterials } from '../modelkit';
import { CARBINE, FACE_BAG, FACE_SHOP, LIVERY, liveryMaterial, page, PAGES, quads, setCell, signMaterial, STRIP, type Cell } from './shopPodArt';

const AMBER = '#ffb400';
const WARM = '#ffd98a';
const GREEN = '#5dff8a';
const STEEL = '#6d7882';
const PALE = '#a5afb7';
const DARK = '#2b3138';
const BLACK = '#14171a';
const SLATE = '#465360';
const BURNT = '#211c19';
const BRASS = '#b98a38';
const OCHRE = '#bd8412';

type Vec = readonly [number, number, number];

const BAYS = [0, TAU / 3, (2 * TAU) / 3] as const;
/** Where a door is hinged, and how far it falls: past flat, until its far edge is on the ground. */
const HINGE_Y = 0.32;
const HINGE_Z = 1.02;
const DOOR_H = 2.62;
export const SHOP_DOOR_OPEN = Math.PI / 2 + Math.asin((HINGE_Y - 0.05) / DOOR_H);

/** The drum's middle with the nose down, and how far the mast lifts it. */
const DRUM_Y = 3.36;
const DRUM_R = 0.96;
const DRUM_H = 0.8;
const LIFT = 0.94;
const SPIN = 0.55;
/** Middle of a hexagon's side, for its corner radius. */
const FLAT = Math.cos(Math.PI / 6);

const SCREEN_TILT = -0.16;
const PAGE_SECONDS = 2.6;

/** A plate with its corners cut and its edges bevelled, centred on the origin. */
function plate(w: number, h: number, d: number, cut = 0.05, bevel = 0.02): THREE.BufferGeometry {
  const x = w / 2 - bevel;
  const y = h / 2 - bevel;
  const c = Math.min(cut, x * 0.9, y * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-x + c, -y).lineTo(x - c, -y).lineTo(x, -y + c).lineTo(x, y - c).lineTo(x - c, y).lineTo(-x + c, y).lineTo(-x, y - c).lineTo(-x, -y + c);
  s.closePath();
  const depth = Math.max(0.002, d - bevel * 2);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1 })
    .translate(0, 0, -depth / 2);
}

function profile(points: readonly (readonly [number, number])[], depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(p => new THREE.Vector2(p[0], p[1])));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, steps: 1 })
    .translate(0, 0, -depth / 2);
}

const tube = (r: number, l: number, seg = 10, top = r): THREE.BufferGeometry => new THREE.CylinderGeometry(top, r, l, seg);

/** A rod from one point to another. */
function rod(a: Vec, b: Vec, r: number, seg = 8): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from), l = way.length();
  return tube(r, l, seg).translate(0, l / 2, 0)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(...a);
}

/** A hose or cable through some points. */
const hose = (points: readonly Vec[], r: number): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), points.length * 5, r, 6);

/** Puts a part on one side of the pod: tilted, moved to (x, y, z) as seen from in front of that side, then turned round to it. */
function onSide(geo: THREE.BufferGeometry, turn: number, x: number, y: number, z: number, tilt = 0): THREE.BufferGeometry {
  return geo.rotateX(tilt).translate(x, y, z).rotateY(turn);
}

/** Hardware on one side of the pod. */
class Side {
  constructor(private readonly b: ModelBuilder, private readonly turn: number) {}
  solid(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, tilt = 0): void {
    this.b.solid(onSide(g, this.turn, x, y, z, tilt), color);
  }
  glow(g: THREE.BufferGeometry, color: string, boost: number, x = 0, y = 0, z = 0, tilt = 0): void {
    this.b.glow(onSide(g, this.turn, x, y, z, tilt), color, boost);
  }
  /** A hex bolt head standing off the face. */
  bolt(x: number, y: number, z: number, r = 0.022): void {
    this.solid(tube(r, 0.022, 6).rotateX(Math.PI / 2), PALE, x, y, z);
  }
}

/** Painted plates, gathered for one mesh. */
class Paint {
  private readonly planes: THREE.BufferGeometry[] = [];
  private readonly cells: Cell[] = [];
  add(cell: Cell, w: number, h: number, turn: number, x: number, y: number, z: number, tilt = 0): void {
    this.planes.push(onSide(new THREE.PlaneGeometry(w, h), turn, x, y, z, tilt));
    this.cells.push(cell);
  }
  /** A side of a six-sided cone standing on `y`: corner radii below and above. */
  facet(cell: Cell, turn: number, below: number, above: number, y: number, h: number, trim = 0.98): void {
    const g = new THREE.PlaneGeometry(1, 1), p = g.getAttribute('position');
    for (let i = 0; i < 4; i++) {
      const r = i < 2 ? above : below;
      p.setXYZ(i, (i % 2 ? 0.5 : -0.5) * r * trim, i < 2 ? y + h : y, r * FLAT + 0.006);
    }
    this.planes.push(g.rotateY(turn));
    this.cells.push(cell);
  }
  mesh(material: THREE.Material): THREE.Mesh {
    return new THREE.Mesh(quads(this.planes, this.cells, true), material);
  }
}

/** A six-sided drum with its sides, not its corners, over the doors and the piers. */
const hex = (below: number, above: number, h: number, y: number): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(above, below, h, 6).rotateY(Math.PI / 6).translate(0, y, 0);

function body(b: ModelBuilder, paint: Paint): void {
  // The thruster skirt: a burnt ring of nozzles, a bolted flange, and the deck the counters stand on.
  b.cyl(1.3, 1.42, 0.16, 24, BURNT, { at: [0, 0.12, 0] });
  b.cyl(1.36, 1.36, 0.05, 24, STEEL, { at: [0, 0.22, 0] });
  b.cyl(1.2, 1.3, 0.1, 12, DARK, { at: [0, 0.28, 0] });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + 0.13;
    b.solid(onSide(tube(0.018, 0.03, 6), a, 0, 0.255, 1.33), PALE);
    if (i % 2) continue;
    b.solid(onSide(tube(0.085, 0.14, 10, 0.055), a, 0, 0.07, 1.4, -0.5), '#3a2a20');
    b.solid(onSide(tube(0.06, 0.02, 10), a, 0, 0.005, 1.435, -0.5), BLACK);
  }
  b.solid(hex(0.62, 0.62, 2.7, 1.65), BLACK);
  // The collar the drum sits down into: painted sides between corner posts, a brass lip and a ring of clamps.
  b.solid(hex(1.3, 1.24, 0.72, 3.36), DARK);
  b.solid(hex(1.34, 1.34, 0.07, 2.99), STEEL);
  b.solid(hex(1.28, 1.28, 0.07, 3.75), BRASS);
  b.solid(hex(1.18, 1.14, 0.05, 3.8), DARK);
  for (let i = 0; i < 6; i++) {
    const turn = (i * TAU) / 6, side = new Side(b, turn);
    paint.facet(LIVERY.collar[i % 2]!, turn, 1.3, 1.24, 3.03, 0.68, 0.97);
    for (const x of [-0.3, 0.3]) {
      side.solid(plate(0.09, 0.16, 0.05, 0.02, 0.01), PALE, x, 3.76, 1.13);
      side.solid(tube(0.02, 0.12, 8).rotateZ(Math.PI / 2), BLACK, x, 3.72, 1.165);
    }
    const post = new Side(b, turn + TAU / 12);
    post.solid(plate(0.11, 0.72, 0.09, 0.03, 0.012), SLATE, 0, 3.36, 1.27, -0.06);
    post.bolt(0, 3.6, 1.31);
    post.bolt(0, 3.12, 1.335);
  }
  b.solid(tube(0.17, 1.4, 16).translate(0, 3.5, 0), PALE);
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3;
    b.solid(rod([Math.sin(a) * 0.4, 3.3, Math.cos(a) * 0.4], [Math.sin(a) * 0.4, 4.0, Math.cos(a) * 0.4], 0.05, 10), PALE);
  }
  for (const [i, turn] of BAYS.entries()) {
    pier(b, paint, turn + Math.PI / 3, i);
    counter(b, paint, turn, i);
  }
}

/** Between two doors: armour, a landing leg, and something bolted on that the other two do not have. */
function pier(b: ModelBuilder, paint: Paint, turn: number, which: number): void {
  const s = new Side(b, turn);
  // Wedge-shaped, so its sides run straight back along the bays and hide none of a screen.
  s.solid(profile([[0, 0.68], [0.59, 1.01], [0.55, 1.03], [-0.55, 1.03], [-0.59, 1.01]], 2.72).rotateX(Math.PI / 2), DARK, 0, 1.66, 0);
  paint.add(LIVERY.piers[which]!, 1.08, 2.7, turn, 0, 1.665, 1.046);
  // A pipe up each corner, held by clamps.
  for (const x of [-0.575, 0.575]) {
    s.solid(tube(0.034, 2.62, 10), STEEL, x, 1.66, 1.03);
    for (const y of [0.5, 1.2, 2.0, 2.8]) s.solid(plate(0.1, 0.07, 0.1, 0.02, 0.01), BLACK, x, y, 1.03);
    s.glow(tube(0.036, 0.34, 10), AMBER, 2.2, x, 1.6, 1.03);
  }
  // The landing leg: a sleeve on a bracket, the bright ram out of it, two braces and a foot dug in.
  s.solid(plate(0.3, 0.24, 0.12, 0.05), STEEL, 0, 1.12, 1.09);
  for (const x of [-0.1, 0.1]) s.bolt(x, 1.12, 1.16);
  s.solid(rod([0, 1.12, 1.13], [0, 0.55, 1.36], 0.07, 12), SLATE);
  s.solid(rod([0, 0.6, 1.34], [0, 0.52, 1.373], 0.085, 12), BRASS);
  s.solid(rod([0, 0.55, 1.36], [0, 0.1, 1.54], 0.042, 12), '#d5dce1');
  for (const x of [-0.3, 0.3]) s.solid(rod([x, 0.5, 1.06], [x * 0.15, 0.17, 1.5], 0.026), STEEL);
  s.solid(tube(0.2, 0.05, 14, 0.15), STEEL, 0, 0.045, 1.54);
  s.solid(tube(0.075, 0.09, 10), DARK, 0, 0.1, 1.54);
  s.solid(hose([[0.12, 1.3, 1.07], [0.13, 1.05, 1.24], [0.1, 0.72, 1.37], [0.05, 0.6, 1.36]], 0.016), BLACK);

  // A grab rail over the lettering, on all three.
  for (const x of [-0.34, 0.34]) s.solid(rod([x, 2.98, 1.04], [x, 2.98, 1.13], 0.018), PALE);
  s.solid(rod([-0.36, 2.98, 1.13], [0.36, 2.98, 1.13], 0.02, 10), PALE);

  if (which === 0) {
    // An air vent, its slats down.
    s.solid(plate(0.78, 0.44, 0.06, 0.05), BLACK, 0, 2.63, 1.06);
    for (let i = 0; i < 7; i++) s.solid(plate(0.68, 0.045, 0.02, 0.005, 0.005), PALE, 0, 2.47 + i * 0.054, 1.1, 0.7);
    for (const x of [-0.355, 0.355]) for (const y of [2.46, 2.8]) s.bolt(x, y, 1.095, 0.016);
  } else if (which === 1) {
    // A fuse box with its lamps, and conduits up into the collar.
    s.solid(plate(0.42, 0.34, 0.14, 0.03), SLATE, -0.12, 2.62, 1.1);
    s.solid(plate(0.34, 0.26, 0.02, 0.03, 0.008), OCHRE, -0.12, 2.62, 1.175);
    s.solid(plate(0.03, 0.1, 0.03, 0.005, 0.008), BLACK, 0.02, 2.62, 1.195);
    for (const [i, x] of [-0.23, -0.17, -0.11].entries()) s.glow(new THREE.SphereGeometry(0.014, 8, 6), i === 1 ? '#ff5a3c' : GREEN, 2.4, x, 2.7, 1.187);
    for (const x of [-0.24, -0.16, -0.08]) s.solid(hose([[x, 2.78, 1.1], [x, 2.88, 1.1], [x * 1.2, 2.96, 1.08], [x * 1.3, 3.04, 1.1]], 0.02), BLACK);
    // A speaker behind a grille.
    s.solid(tube(0.13, 0.08, 18).rotateX(Math.PI / 2), BLACK, 0.3, 2.62, 1.08);
    s.solid(new THREE.TorusGeometry(0.13, 0.016, 6, 20), PALE, 0.3, 2.62, 1.12);
    for (const y of [-0.08, -0.04, 0, 0.04, 0.08]) s.solid(tube(0.007, 0.24, 5).rotateZ(Math.PI / 2), STEEL, 0.3, 2.62 + y, 1.125);
  } else {
    // Complaints: a slot, and the shredder's teeth just inside it. A basket below for what is left.
    s.solid(plate(0.62, 0.32, 0.12, 0.05), STEEL, 0, 2.62, 1.09);
    s.solid(plate(0.46, 0.1, 0.03, 0.02, 0.01), BLACK, 0, 2.66, 1.15);
    for (let i = 0; i < 11; i++) s.solid(new THREE.ConeGeometry(0.016, 0.05, 4), PALE, -0.2 + i * 0.04, 2.645, 1.168);
    s.solid(plate(0.2, 0.13, 0.004, 0.005, 0.001), '#e8e4d6', 0.03, 2.72, 1.18, -0.2);
    s.glow(new THREE.BoxGeometry(0.4, 0.014, 0.01), '#ff5a3c', 2.6, 0, 2.535, 1.155);
    for (let i = 0; i < 9; i++) s.solid(new THREE.BoxGeometry(0.012, 0.16 + (i % 3) * 0.05, 0.003), '#d8d4c6', -0.18 + i * 0.045, 2.39, 1.09, (i % 4) * 0.12);
  }
}

/** One side of the shop, behind its door. */
function counter(b: ModelBuilder, paint: Paint, turn: number, bay: number): void {
  const s = new Side(b, turn);
  s.solid(plate(1.12, 2.6, 0.06, 0.02, 0.01), DARK, 0, 1.64, 0.56);
  // The rubber seal the door shuts on, and its latches.
  for (const x of [-0.545, 0.545]) {
    s.solid(plate(0.03, 2.56, 0.05, 0.005, 0.008), BLACK, x, 1.64, 0.99);
    for (const y of [0.62, 2.12]) s.solid(plate(0.06, 0.11, 0.05, 0.015, 0.008), BRASS, x * 0.94, y, 0.98);
  }
  // The counter: brushed top, hazard edge, a drawer.
  s.solid(plate(1.12, 0.06, 0.44, 0.02), PALE, 0, 1.09, 0.78);
  s.solid(plate(1.12, 0.12, 0.05, 0.01, 0.008), DARK, 0, 1.03, 0.985);
  paint.add(LIVERY.tape, 1.08, 0.1, turn, 0, 1.03, 1.013);
  // Keypad, card reader with a card left in it, a bell, some change, and a receipt over the edge.
  s.solid(plate(0.3, 0.2, 0.05, 0.02, 0.01), BLACK, -0.34, 1.17, 0.88, -0.9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    s.glow(plate(0.052, 0.04, 0.014, 0.008, 0.004), r === 2 && c === 2 ? GREEN : r === 2 && c === 0 ? '#ff5a3c' : WARM, 0.9, -0.41 + c * 0.07, 1.225 - r * 0.033, 0.862 + r * 0.042, -0.9);
  }
  s.solid(plate(0.18, 0.15, 0.16, 0.02), BLACK, 0.4, 1.19, 0.82);
  s.solid(plate(0.12, 0.004, 0.1, 0.001, 0.001), '#2f8fb8', 0.4, 1.17, 0.93);
  s.glow(new THREE.BoxGeometry(0.13, 0.014, 0.01), GREEN, 2.6, 0.4, 1.225, 0.905);
  s.solid(tube(0.055, 0.015, 16), BLACK, -0.08, 1.128, 0.88);
  s.solid(new THREE.SphereGeometry(0.048, 14, 8, 0, TAU, 0, Math.PI / 2), BRASS, -0.08, 1.135, 0.88);
  s.solid(tube(0.008, 0.02, 6), PALE, -0.08, 1.19, 0.88);
  for (const [x, z, n] of [[0.06, 0.9, 5], [0.115, 0.87, 3], [0.09, 0.94, 1], [0.15, 0.93, 2]] as const) {
    for (let i = 0; i < n; i++) s.solid(tube(0.022, 0.007, 12), '#e0ab3c', x + (i % 2) * 0.003, 1.124 + i * 0.008, z);
  }
  for (const [y, z, tilt] of [[1.0, 1.022, 0], [0.88, 1.03, -0.16], [0.78, 1.06, -0.45], [0.71, 1.11, -0.9]] as const) {
    s.solid(new THREE.BoxGeometry(0.085, 0.125, 0.003), '#e8e6dc', 0.25, y, z, tilt);
  }
  // The screen in its housing: bolts, side vents, a status lamp, and the cables that feed it.
  s.solid(plate(1.12, 0.92, 0.12, 0.06, 0.03), BLACK, 0, 1.78, 0.67, SCREEN_TILT);
  for (const x of [-0.525, 0.525]) {
    s.bolt(x, 1.4, 0.8, 0.016);
    s.bolt(x, 2.17, 0.675, 0.016);
    for (let i = 0; i < 5; i++) s.solid(plate(0.035, 0.012, 0.02, 0.003, 0.003), STEEL, x, 1.7 + i * 0.04, 0.752 - i * 0.0065, SCREEN_TILT);
  }
  s.glow(new THREE.SphereGeometry(0.012, 8, 6), GREEN, 3, 0.525, 1.5, 0.79);
  for (const x of [-0.12, 0, 0.12]) s.solid(hose([[x, 1.36, 0.72], [x * 1.3, 1.26, 0.74], [x * 0.8, 1.18, 0.68], [x, 1.1, 0.66]], 0.016), x ? BLACK : '#8c2f1d');
  // The hood, corrugated, with three caged bulbs under it and a camera watching the till.
  s.solid(plate(1.12, 0.04, 0.4, 0.02, 0.012), SLATE, 0, 2.33, 0.8, 0.12);
  for (let i = 0; i < 9; i++) s.solid(tube(0.014, 0.38, 6).rotateX(Math.PI / 2), STEEL, -0.48 + i * 0.12, 2.355, 0.8, 0.12);
  for (const x of [-0.34, 0, 0.34]) {
    s.solid(tube(0.035, 0.04, 10), BRASS, x, 2.295, 0.9);
    s.glow(new THREE.SphereGeometry(0.028, 10, 8), WARM, 3.2, x, 2.262, 0.9);
  }
  s.solid(new THREE.SphereGeometry(0.05, 12, 8, 0, TAU, Math.PI / 2, Math.PI / 2), BLACK, 0.48, 2.3, 0.88);
  s.glow(new THREE.SphereGeometry(0.01, 6, 5), '#ff3b2a', 3, 0.48, 2.262, 0.918);
  // The marquee: bulbs all round the SHOP strip.
  s.solid(plate(1.12, 0.4, 0.12, 0.03), BLACK, 0, 2.6, 0.78);
  for (let i = 0; i < 13; i++) for (const y of [2.44, 2.76]) s.glow(new THREE.SphereGeometry(0.013, 6, 5), WARM, 2.6, -0.51 + i * 0.085, y, 0.85);
  for (const x of [-0.53, 0.53]) for (const y of [2.52, 2.6, 2.68]) s.glow(new THREE.SphereGeometry(0.013, 6, 5), WARM, 2.6, x, y, 0.85);

  // The pegboard and the shelf, with this side's goods and what is written on them.
  paint.add(LIVERY.back, 1.06, 0.54, turn, 0, 0.72, 0.602);
  s.solid(plate(1.12, 0.05, 0.4, 0.02, 0.012), STEEL, 0, 0.41, 0.8);
  s.solid(rod([-0.54, 0.5, 0.985], [0.54, 0.5, 0.985], 0.01), BRASS);
  s.glow(new THREE.BoxGeometry(0.96, 0.02, 0.03), WARM, 3, 0, 0.985, 0.93);
  paint.add(LIVERY.tags[bay]!, 0.17, 0.09, turn, -0.4, 0.44, 1.01);
  if (bay === 0) {
    for (const [y, z, k, wood] of [[0.84, 0.68, 1, '#4a525a'], [0.6, 0.76, 0.86, '#6a4a2a']] as const) {
      s.solid(profile(CARBINE, 0.045).scale(k, k, 1), wood, 0, y, z);
      s.solid(tube(0.013, 0.3 * k, 8).rotateZ(Math.PI / 2), STEEL, 0.4 * k, y + 0.033 * k, z);
      s.solid(plate(0.24 * k, 0.05 * k, 0.062, 0.01, 0.006), DARK, 0.17 * k, y + 0.03 * k, z);
      s.solid(tube(0.024 * k, 0.16 * k, 10).rotateZ(Math.PI / 2), PALE, 0.02, y + 0.145 * k, z);
      for (const x of [-0.26, 0.24]) s.solid(rod([x * k, y - 0.035, 0.6], [x * k, y - 0.035, z + 0.06], 0.012), BRASS);
    }
  } else if (bay === 1) {
    for (const [x, y] of [[-0.35, 0.54], [0, 0.54], [0.35, 0.54], [-0.18, 0.76], [0.17, 0.76]] as const) {
      s.solid(plate(0.29, 0.19, 0.3, 0.02), '#55633c', x, y, 0.78);
      s.solid(plate(0.3, 0.035, 0.31, 0.01, 0.008), '#46532f', x, y + 0.085, 0.78);
      s.solid(plate(0.05, 0.09, 0.02, 0.01, 0.006), STEEL, x, y + 0.05, 0.94);
      s.solid(rod([x - 0.06, y + 0.115, 0.78], [x + 0.06, y + 0.115, 0.78], 0.011), PALE);
      s.solid(plate(0.2, 0.035, 0.008, 0.004, 0.003), AMBER, x, y - 0.045, 0.932);
    }
    for (let i = 0; i < 9; i++) {
      s.solid(tube(0.013, 0.09, 8), BRASS, 0.4 + (i % 3) * 0.03, 0.7, 0.74 + Math.floor(i / 3) * 0.03);
      s.solid(new THREE.ConeGeometry(0.012, 0.035, 8), '#a5552a', 0.4 + (i % 3) * 0.03, 0.762, 0.74 + Math.floor(i / 3) * 0.03);
    }
  } else {
    // An armour vest with its pouches, a medical case, and stims in a rack.
    s.solid(profile([[-0.17, -0.2], [0.17, -0.2], [0.2, 0.05], [0.12, 0.2], [0.07, 0.2], [0.05, 0.12], [-0.05, 0.12], [-0.07, 0.2], [-0.12, 0.2], [-0.2, 0.05]], 0.07), '#335c78', -0.33, 0.68, 0.72, -0.12);
    for (const x of [-0.44, -0.33, -0.22]) s.solid(plate(0.09, 0.12, 0.05, 0.015, 0.01), '#27465c', x, 0.58, 0.79, -0.12);
    s.solid(plate(0.24, 0.02, 0.02, 0.004, 0.004), AMBER, -0.33, 0.72, 0.762);
    s.solid(plate(0.36, 0.27, 0.2, 0.04), '#d8dcdf', 0.08, 0.58, 0.8);
    s.solid(plate(0.37, 0.012, 0.21, 0.004, 0.004), DARK, 0.08, 0.62, 0.8);
    s.solid(rod([0.02, 0.74, 0.8], [0.14, 0.74, 0.8], 0.013), DARK);
    for (const x of [-0.05, 0.21]) s.solid(plate(0.035, 0.05, 0.02, 0.008, 0.005), BRASS, x, 0.62, 0.908);
    s.glow(plate(0.12, 0.04, 0.008, 0.005, 0.003), GREEN, 1.4, 0.08, 0.54, 0.905);
    s.glow(plate(0.04, 0.12, 0.008, 0.005, 0.003), GREEN, 1.4, 0.08, 0.54, 0.905);
    s.solid(plate(0.18, 0.05, 0.14, 0.01), BLACK, 0.42, 0.46, 0.84);
    for (const x of [0.37, 0.42, 0.47]) {
      s.solid(tube(0.019, 0.2, 10), PALE, x, 0.57, 0.84);
      s.glow(tube(0.02, 0.07, 10), GREEN, 1.6, x, 0.56, 0.84);
      s.solid(tube(0.012, 0.03, 8), BLACK, x, 0.685, 0.84);
    }
  }
}

/** Hinged at its foot. Its outer side (+z) is ribbed armour; the inner side ends up on top, as the way in. */
function door(b: ModelBuilder, paint: Paint): void {
  const mid = DOOR_H / 2, s = new Side(b, 0);
  s.solid(plate(1.12, DOOR_H, 0.08, 0.08), SLATE, 0, mid, 0);
  s.solid(plate(0.9, 1.0, 0.04, 0.12), OCHRE, 0, 1.86, 0.05);
  s.solid(plate(0.9, 0.9, 0.04, 0.12), DARK, 0, 0.78, 0.05);
  for (const x of [-0.5, 0.5]) s.solid(plate(0.07, DOOR_H - 0.16, 0.07, 0.02, 0.012), STEEL, x, mid, 0.05);
  for (const y of [0.24, 1.3, 2.46]) s.solid(plate(0.96, 0.07, 0.07, 0.02, 0.012), STEEL, 0, y, 0.055);
  for (const x of [-0.5, 0.5]) for (const y of [0.24, 0.77, 1.3, 1.88, 2.46]) s.bolt(x, y, 0.098);
  // Hinge knuckles on a brass pin, and a rubber lip at the far edge.
  s.solid(tube(0.035, 1.14, 10).rotateZ(Math.PI / 2), BRASS);
  for (const x of [-0.42, 0, 0.42]) s.solid(tube(0.06, 0.18, 12).rotateZ(Math.PI / 2), STEEL, x);
  s.solid(plate(1.06, 0.07, 0.1, 0.02, 0.01), BLACK, 0, DOOR_H - 0.01, 0);
  // The ramp: painted tread, a kerb each side with a lamp set in it, and cleats across.
  paint.add(LIVERY.ramp, 0.94, DOOR_H - 0.12, Math.PI, 0, mid, 0.046);
  for (const x of [-0.51, 0.51]) {
    s.solid(plate(0.075, DOOR_H - 0.12, 0.07, 0.02, 0.012), STEEL, x, mid, -0.06);
    for (let i = 0; i < 6; i++) s.glow(plate(0.022, 0.24, 0.012, 0.008, 0.004), AMBER, 2.4, x, 0.34 + i * 0.4, -0.097);
  }
  for (let i = 0; i < 6; i++) s.solid(plate(0.78, 0.03, 0.026, 0.008, 0.006), PALE, 0, 0.46 + i * 0.38, -0.055);
}

function nose(b: ModelBuilder, paint: Paint): void {
  const top = DRUM_H / 2;
  b.solid(hex(DRUM_R - 0.03, DRUM_R - 0.03, DRUM_H, 0), BLACK);
  b.solid(hex(DRUM_R + 0.05, DRUM_R + 0.05, 0.05, -top), BRASS);
  b.solid(hex(1.2, 1.24, 0.08, top + 0.03), BRASS);
  b.solid(hex(1.22, 1.16, 0.06, top + 0.1), DARK);
  // The cone in two steps of heat tiles, with ribs down the corners.
  b.solid(hex(1.14, 0.66, 0.46, top + 0.36), DARK);
  b.solid(hex(0.6, 0.24, 0.44, top + 0.86), DARK);
  b.solid(hex(0.7, 0.7, 0.05, top + 0.6), STEEL);
  b.glow(hex(0.64, 0.64, 0.05, top + 0.645), AMBER, 3);
  for (let i = 0; i < 6; i++) {
    const turn = (i * TAU) / 6;
    paint.facet(LIVERY.nose, turn, 1.14, 0.66, top + 0.13, 0.46, 0.97);
    paint.facet(LIVERY.nose, turn, 0.6, 0.24, top + 0.64, 0.44, 0.96);
    const s = new Side(b, turn + TAU / 12);
    // Drum corner posts, bulbs top and bottom, and the cone's ribs.
    s.solid(plate(0.07, DRUM_H, 0.06, 0.02, 0.01), BRASS, 0, 0, DRUM_R - 0.02);
    s.glow(new THREE.SphereGeometry(0.026, 8, 6), WARM, 3, 0, top - 0.06, DRUM_R + 0.025);
    s.glow(new THREE.SphereGeometry(0.026, 8, 6), WARM, 3, 0, -top + 0.08, DRUM_R + 0.025);
    s.solid(rod([0, top + 0.12, 1.15], [0, top + 0.6, 0.67], 0.028), STEEL);
    s.solid(rod([0, top + 0.64, 0.61], [0, top + 1.08, 0.25], 0.02), STEEL);
    s.solid(tube(0.03, 0.03, 6), PALE, 0, top + 0.145, 1.15);
  }
  // On the very top: a lifting eye, a whip aerial, a small dish and the lamp aircraft are meant to see.
  b.solid(tube(0.13, 0.08, 12, 0.1).translate(0, top + 1.11, 0), STEEL);
  b.solid(new THREE.TorusGeometry(0.075, 0.018, 8, 16).translate(0, top + 1.22, 0), PALE);
  b.solid(rod([0.1, top + 1.0, 0.1], [0.13, top + 1.75, 0.13], 0.008, 5), BLACK);
  b.solid(new THREE.SphereGeometry(0.13, 14, 6, 0, TAU, 0, 1.1).rotateX(-2.2).translate(-0.24, top + 1.12, 0.1), PALE);
  b.solid(rod([-0.2, top + 0.9, 0.06], [-0.24, top + 1.02, 0.1], 0.02), STEEL);
  b.glow(new THREE.SphereGeometry(0.045, 10, 8).translate(0, top + 1.34, 0), '#ff4a2a', 4);
}

/** What two pods can share: everything but the screens, whose pages turn. */
const built = new WeakMap<ModelMaterials, Record<'body' | 'door' | 'nose', THREE.Group>>();

function parts(materials: ModelMaterials): Record<'body' | 'door' | 'nose', THREE.Group> {
  const ready = built.get(materials);
  if (ready) return ready;
  const livery = liveryMaterial(m => materials.ctx.render.materials.patch(m));
  const steel = frameMaterials(materials);
  const make = (draw: (b: ModelBuilder, paint: Paint) => void): THREE.Group => {
    const b = new ModelBuilder(), paint = new Paint();
    draw(b, paint);
    const g = steel.group(b, steel.nearby);
    finishPlate((g.children[0] as THREE.Mesh).geometry);
    g.add(paint.mesh(livery));
    return g;
  };
  const made = { body: make(body), door: make(door), nose: make(nose) };
  built.set(materials, made);
  return made;
}

/** One pod: `group` goes into the scene, `doors` are turned by the pod, and `pose` runs the rest. */
export class ShopPodModel {
  readonly group: THREE.Group;
  readonly doors: THREE.Group[] = [];
  private readonly head: THREE.Group;
  private readonly screens: THREE.Mesh;
  private readonly drum: THREE.Mesh;
  private shown = -1;

  constructor(materials: ModelMaterials) {
    const made = parts(materials);
    this.group = made.body.clone();
    for (const turn of BAYS) {
      const pivot = new THREE.Group();
      pivot.rotation.y = turn;
      const hinge = new THREE.Group();
      hinge.position.set(0, HINGE_Y, HINGE_Z);
      hinge.add(made.door.clone());
      pivot.add(hinge);
      this.group.add(pivot);
      this.doors.push(hinge);
    }
    this.screens = new THREE.Mesh(quads([
      ...BAYS.map(turn => onSide(new THREE.PlaneGeometry(1.0, 0.75), turn, 0, 1.79, 0.74, SCREEN_TILT)),
      ...BAYS.map(turn => onSide(new THREE.PlaneGeometry(0.98, 0.24), turn, 0, 2.6, 0.846)),
    ], [page(0), page(1), page(2), STRIP, STRIP, STRIP]), signMaterial());
    this.group.add(this.screens);

    this.head = made.nose.clone();
    const sides = [0, 1, 2, 3, 4, 5];
    this.drum = new THREE.Mesh(quads(
      sides.map(i => new THREE.PlaneGeometry(DRUM_R * 0.92, DRUM_H * 0.88).translate(0, 0, DRUM_R * FLAT + 0.005).rotateY((i * TAU) / 6)),
      sides.map(i => i % 2 ? FACE_BAG : FACE_SHOP),
    ), signMaterial());
    this.head.add(this.drum);
    this.group.add(this.head);
    this.pose(0, 0);
  }

  /** `open` 0 shut to 1 trading; `clock` is seconds since its doors were down, for the pages and the turning sign. */
  pose(open: number, clock: number): void {
    this.screens.visible = open > 0.35;
    this.drum.visible = open > 0.05;
    this.head.position.y = DRUM_Y + LIFT * smoothstep(0.15, 1, open);
    this.head.rotation.y = clock * SPIN;
    const turn = Math.floor(clock / PAGE_SECONDS);
    if (turn === this.shown) return;
    this.shown = turn;
    const uv = this.screens.geometry.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < BAYS.length; i++) setCell(uv, i, page((turn + i) % PAGES));
    uv.needsUpdate = true;
  }
}

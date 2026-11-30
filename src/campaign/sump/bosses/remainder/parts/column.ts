/**
 * The render column itself, and everything buried on it.
 *
 * The steel is one static mesh: skirt, shaft with four ring flanges, service ladder, risers, the crown's lantern of
 * eight posts, roof and flue. It never changes: when the mass lets go it is what is left standing.
 *
 * The mass is three sheets, top to bottom (crown, shaft, skirt), each one mesh that can slide off by itself, with
 * bodies sunk in it. Limbs standing out of it are four instanced shapes (a bare arm, a Bureau sleeve, a booted leg,
 * a Holdfast coat sleeve) so each one can stir and, at the end, go slack.
 */
import * as THREE from 'three';
import {
  Parts, lathe, rod, tube, chamferBox, prism, stud, capsule, tallowMaterials, stencilDecal, layDecal, seeded,
} from '../../../../../world/kit/tallowKit/core';
import {
  C, DIM, RAD, TAU, Trash, cylinderUv, ease, easeIn, fbm, fromPositions, massColor, massThickness, mix, planarUv, polar,
  pushFace, ramp, sat, skinPatch, steelR, yawOut, plateSite,
} from './shared';

const _v = new THREE.Vector3();
const _c2 = new THREE.Color();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();

/** Turns a part built in a bearing's own frame (+Z outward, origin on the axis) to stand on that bearing. */
function on(geo: THREE.BufferGeometry, bearing: number): THREE.BufferGeometry {
  return geo.rotateY(yawOut(bearing));
}

export const LADDER_BEARING = 197 * RAD;
const POST_BEARINGS = [0, 1, 2, 3, 4, 5, 6, 7].map(i => i * 45 * RAD);
export const ARM_BEARING = { L: 270 * RAD, R: 90 * RAD } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Steel
// ---------------------------------------------------------------------------------------------------------------------

function buildSteel(): Parts {
  const b = new Parts();
  const S = C.steel, E = C.steelEdge, M = C.steelMid, DK = C.steelDeep;
  const D = DIM;
  const SEG = 48;

  // Skirt on its base ring, and the gussets that foot it between the hoppers.
  b.round(lathe([D.skirtR0 + 0.12, 0, D.skirtR0 + 0.12, 0.3, D.skirtR0, 0.42, D.skirtR1, D.skirtTop - 0.12, D.skirtR1, D.skirtTop], SEG), S);
  for (const deg of [35, 60, 85, 155, 180, 205, 275, 300, 325]) {
    b.steel(prism([5.42, 0.4, 5.8, 0.4, 5.8, 0.8, 3.9, 4.34, 3.7, 4.34], 0.14, 0.03), M, { rot: [0, Math.PI / 2 - deg * RAD, 0] });
  }
  // A band of plate laps half way up the skirt.
  b.round(lathe([4.62, 2.36, 4.68, 2.36, 4.58, 2.6, 4.52, 2.6], SEG), M);

  // Shaft, its four flanges with their bolts, and the straps over the plate seams.
  b.round(lathe([D.shaftR, D.skirtTop, D.shaftR, 16.2], SEG), S);
  for (const y of D.flanges) {
    b.round(lathe([3.5, y - 0.17, 3.88, y - 0.17, 3.94, y - 0.11, 3.94, y + 0.11, 3.88, y + 0.17, 3.5, y + 0.17], SEG), M);
    for (let i = 0; i < 20; i++) {
      const a = (i + 0.5) * (TAU / 20);
      b.steel(stud(0.075, 0.07, 5), E, { at: [Math.cos(a) * 3.72, y + 0.17, Math.sin(a) * 3.72] });
    }
  }
  for (let bay = 0; bay < 3; bay++) {
    const y0 = D.flanges[bay]! + 0.3, y1 = D.flanges[bay + 1]! - 0.3;
    for (let i = 0; i < 8; i++) {
      const bearing = (22.5 + i * 45) * RAD;
      b.steel(on(chamferBox(0.26, y1 - y0, 0.07, 0.02).translate(0, (y0 + y1) / 2, 3.53), bearing), M);
    }
    const ym = (y0 + y1) / 2;
    b.round(lathe([3.5, ym - 0.05, 3.545, ym - 0.05, 3.545, ym + 0.05, 3.5, ym + 0.05], SEG), DK);
  }

  // Two risers and a downcomer, on standoffs.
  for (const [deg, r, y0, y1, off] of [[158, 0.1, 1.2, 16.6, 0.34], [163, 0.1, 1.2, 16.6, 0.34], [22, 0.2, 5.2, 16.9, 0.46]] as const) {
    const bearing = deg * RAD;
    b.round(on(rod([0, y0, 3.5 + off], [0, y1, 3.5 + off], r, 7), bearing), E);
    for (let y = y0 + 1.6; y < y1; y += 3.8) {
      b.steel(on(chamferBox(r * 3.4, 0.1, off + r, 0.02).translate(0, y, 3.5 + off / 2), bearing), DK);
    }
  }
  // The riser pair runs down the skirt's slope to the floor.
  for (const deg of [158, 163]) {
    b.round(on(tube([0, 5.0, 3.84, 0, 4.4, 4.02, 0, 2.2, 4.98, 0, 0.5, 5.75], 0.1, 6, 3), deg * RAD), E);
  }

  // Manway, with its wheel, facing the door.
  {
    const door = lathe([0, 0, 0.66, 0, 0.66, 0.1, 0.52, 0.17, 0, 0.17], 16).rotateX(Math.PI / 2).translate(0, 6.6, 3.49);
    b.round(on(door, Math.PI), M);
    b.round(on(new THREE.TorusGeometry(0.24, 0.03, 5, 14).translate(0, 6.6, 3.74), Math.PI), E);
    b.steel(on(chamferBox(0.12, 0.5, 0.14, 0.02).translate(-0.72, 6.6, 3.56), Math.PI), E);
    // The plate that names it. The stencil goes on in `buildColumn`.
    b.steel(on(chamferBox(3.4, 1.0, 0.08, 0.04).translate(0, 10.3, 3.62), Math.PI), M);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      b.steel(on(stud(0.06, 0.05, 5).rotateX(Math.PI / 2).translate(sx * 1.5, 10.3 + sy * 0.36, 3.66), Math.PI), E);
    }
  }

  // Service ladder with its hoops, off the skirt's top to a landing under the flare.
  {
    const L = LADDER_BEARING, z = 4.02, y0 = 4.8, y1 = 15.7;
    for (const x of [-0.27, 0.27]) b.round(on(rod([x, y0, z], [x, y1 + 0.9, z], 0.035, 5), L), E);
    for (let y = y0 + 0.3; y < y1; y += 0.36) {
      b.round(on(rod([-0.27, y, z], [0.27, y, z], 0.02, 4), L), E);
    }
    for (let y = y0 + 0.5; y < y1; y += 2.5) {
      for (const x of [-0.27, 0.27]) b.steel(on(new THREE.BoxGeometry(0.05, 0.05, 0.5).translate(x, y, z - 0.25), L), DK);
    }
    const hoops: number[] = [];
    for (let y = 7.3; y < y1; y += 1.35) hoops.push(y);
    for (const y of hoops) {
      const pts: number[] = [];
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * Math.PI;
        pts.push(-Math.cos(a) * 0.4, y, z + Math.sin(a) * 0.62);
      }
      b.round(on(tube(pts, 0.022, 4, 2), L), DK);
    }
    for (const a of [0.5, 1.57, 2.64]) {
      const x = -Math.cos(a) * 0.4, dz = Math.sin(a) * 0.62;
      b.round(on(rod([x, hoops[0]!, z + dz], [x, hoops[hoops.length - 1]!, z + dz], 0.018, 4), L), DK);
    }
    // Landing: a grating bracket.
    b.steel(on(chamferBox(1.5, 0.08, 1.0, 0.02).translate(0, y1, z + 0.1), L), M);
    for (const x of [-0.7, 0.7]) b.steel(on(prism([3.5, y1 - 0.9, 4.6, y1 - 0.04, 3.5, y1 - 0.04], 0.07, 0.015).rotateY(-Math.PI / 2).translate(x, 0, 0), L), DK);
  }

  // The davits' fixed halves: hinge lugs up top, a seat for the fairlead, and the hawse the cable comes out of.
  for (const side of ['L', 'R'] as const) {
    const A = ARM_BEARING[side];
    for (const x of [-0.72, 0.72]) b.steel(on(chamferBox(0.16, 0.56, 0.5, 0.04).translate(x, D.armPivotY, 3.62), A), M);
    b.round(on(new THREE.CylinderGeometry(0.075, 0.075, 1.7, 8).rotateZ(Math.PI / 2).translate(0, D.armPivotY, D.armPivotR + 0.14), A), E);
    b.steel(on(chamferBox(2.2, 0.26, 0.2, 0.04).translate(0, 12.86, 3.58), A), M);
    b.round(on(lathe([0.9, 0, 0.9, 0.07, 0.74, 0.07], 14).rotateX(Math.PI / 2).translate(0, 14, 3.49), A), M);
    b.round(on(lathe([0.74, 0.03, 0, 0.03], 14).rotateX(Math.PI / 2).translate(0, 14, 3.49), A), '#07080a');
  }

  // Crown: flare, lantern deck, eight posts, top ring, roof and the flue.
  b.round(lathe([3.5, 16.17, D.crownR, D.flareTop, D.crownR + 0.14, D.flareTop, D.crownR + 0.14, D.flareTop + 0.22, 4.3, D.flareTop + 0.22], SEG), S);
  b.round(lathe([4.3, D.flareTop + 0.22, 0.9, D.flareTop + 0.22], SEG), DK);
  const deck = D.flareTop + 0.22;
  for (const bearing of POST_BEARINGS) {
    b.steel(on(chamferBox(0.44, D.crownTop - deck, 0.5, 0.06).translate(0, (deck + D.crownTop) / 2, 4.42), bearing), S);
    b.steel(on(chamferBox(0.16, D.crownTop - deck - 0.5, 0.06, 0.02).translate(0, (deck + D.crownTop) / 2, 4.69), bearing), E);
    for (const [y, s] of [[deck, 1], [D.crownTop, -1]] as const) {
      b.steel(on(prism([3.7, y, 4.2, y, 4.2, y + s * 0.7], 0.1, 0.02).rotateY(-Math.PI / 2), bearing), M);
    }
  }
  b.round(lathe([4.3, D.crownTop, D.crownR + 0.14, D.crownTop, D.crownR + 0.14, D.crownTop + 0.22, D.crownR + 0.02, D.crownTop + 0.3], SEG), M);
  b.round(lathe([D.crownR + 0.02, D.crownTop + 0.3, D.flueR + 0.12, D.roofTop], SEG), S);
  b.round(lathe([D.flueR + 0.12, D.roofTop - 0.06, 4.3, D.crownTop], SEG), DK);
  b.round(lathe([D.flueR + 0.12, D.roofTop, D.flueR, D.roofTop + 0.07, D.flueR, 24.5], 24), S);
  b.round(lathe([D.flueR, 24.16, D.flueR + 0.07, 24.16, D.flueR + 0.07, 24.3, D.flueR, 24.3], 24), E);
  b.round(lathe([D.flueR - 0.06, 24.5, D.flueR - 0.06, D.roofTop - 0.1], 24), '#07080a');
  // The flue's top is torn: no two plates end at the same height.
  {
    const out: number[] = [];
    const rag = seeded(7);
    const N = 24, tops: number[] = [];
    for (let i = 0; i < N; i++) tops.push(24.56 + rag.range(0, 0.46) * (i % 3 === 0 ? 1 : 0.55));
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU;
      for (const [r, inside] of [[D.flueR, 0], [D.flueR - 0.06, 9]] as const) {
        const p = (a: number, y: number): number[] => [Math.cos(a) * r, y, Math.sin(a) * r];
        pushFace(out, [p(a0, 24.5), p(a1, 24.5), p(a1, tops[(i + 1) % N]!), p(a0, tops[i]!)], [Math.cos(a0) * inside, 24.6, Math.sin(a0) * inside]);
      }
    }
    b.steel(fromPositions(out), M);
  }
  // What the core stands on, and the feed that goes up from it into the flue.
  b.round(lathe([1.05, deck, 1.05, deck + 0.16, 0.66, deck + 0.4, 0.52, 19.3, 0.8, 19.5, 0.8, 19.64], 16), M);
  b.round(lathe([0.44, 22.36, 0.44, 23.5, 0.62, 23.62, 0.62, D.roofTop], 12), M);
  return b;
}

// ---------------------------------------------------------------------------------------------------------------------
// Mass
// ---------------------------------------------------------------------------------------------------------------------

/** Rows of heights for each sheet, top sheet first. Neighbours share their boundary row. */
const SHEET_ROWS: readonly (readonly number[])[] = [
  [15.9, 16.3, 16.7, 17.1, 17.6, /* lantern */ 23.1, 23.3, 23.5, 23.7, 23.95, 24.25, 24.55, 24.85, 25.15, 25.4],
  [8.8, 9.15, 9.5, 9.85, 10.2, 10.55, 10.9, 11.25, 11.6, 11.95, 12.3, 12.65, 13, 13.35, 13.7, 14.05, 14.4, 14.75, 15.1, 15.5, 15.9],
  [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8, 3.2, 3.6, 4, 4.4, 4.8, 5.2, 5.6, 6, 6.4, 6.8, 7.2, 7.6, 8, 8.4, 8.8],
];
const N_THETA = 80;

/** The skin of one sheet: a ring of quads round the column wherever the mass has any thickness. */
function shell(rows: readonly number[]): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], thick: number[] = [];
  for (const y of rows) {
    for (let i = 0; i < N_THETA; i++) {
      const bearing = (i / N_THETA) * TAU;
      const t = massThickness(bearing, y);
      thick.push(t);
      // Where there is no mass the skin dives under the steel, so its edge is the line where the two meet.
      polar(_v, bearing, steelR(y) + Math.max(-0.3, t), y);
      pos.push(_v.x, _v.y, _v.z);
    }
  }
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let i = 0; i < N_THETA; i++) {
      const a = j * N_THETA + i, b = j * N_THETA + ((i + 1) % N_THETA), c = a + N_THETA, d = b + N_THETA;
      if (Math.max(thick[a]!, thick[b]!, thick[c]!, thick[d]!) <= 0) continue;
      // Skip across the lantern: the top sheet is the flare's collar and the cap, with nothing between.
      if (rows[j]! < DIM.crownTop && rows[j + 1]! > DIM.flareTop + 0.2) continue;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Colours a vertex of the mass from where it is. Anything that stands proud of the skin keeps `own`. */
function massGrade(own?: THREE.ColorRepresentation): (p: THREE.Vector3, c: THREE.Color) => void {
  return (p, c) => {
    const bearing = Math.atan2(p.x, -p.z);
    const r = Math.hypot(p.x, p.z);
    const t = r - steelR(p.y);
    massColor(_c2, bearing, p.y, own === undefined ? t : massThickness(bearing, p.y));
    if (own === undefined) c.copy(_c2);
    else c.set(own).lerp(_c2, 1 - ramp(-0.03, 0.09, t - massThickness(bearing, p.y)));
  };
}

export interface LimbSeed {
  sheet: number;
  kind: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  slack: THREE.Quaternion;
  scale: number;
  phase: number;
  rate: number;
  amp: number;
}

const TORSO_TONES = [C.flesh, C.flesh, C.fleshPale, '#7f8b88', C.carrier, C.sleeve, C.coat] as const;

/** Sinks bodies into a sheet and roots limbs on it. */
function populate(b: Parts, sheet: number, limbs: LimbSeed[]): void {
  const rows = SHEET_ROWS[sheet]!;
  const rng = seeded(101 + sheet * 13);
  const count = [9, 15, 20][sheet]!;
  const y0 = rows[0]!, y1 = rows[rows.length - 1]!;
  const addLimb = (bearing: number, y: number, r: number, scale: number, lift: number, armsOnly = false): void => {
    // Out of the surface, thrown wide, and reaching up more often than not.
    const q = new THREE.Quaternion().setFromEuler(_e.set(-lift, yawOut(bearing) + rng.range(-0.8, 0.8), rng.range(-1.2, 1.2), 'YXZ'));
    const slack = new THREE.Quaternion().setFromEuler(_e.set(1.25 + rng.range(-0.15, 0.2), yawOut(bearing) + rng.range(-0.3, 0.3), rng.range(-0.5, 0.5), 'YXZ'));
    const k = rng.next();
    limbs.push({
      sheet, kind: k < 0.4 ? 0 : k < 0.6 ? 1 : k < 0.85 ? (armsOnly ? 0 : 2) : 3,
      pos: polar(new THREE.Vector3(), bearing, r, y), quat: q, slack,
      scale, phase: rng.range(0, TAU), rate: rng.range(0.5, 1.5), amp: rng.range(0.12, 0.34),
    });
  };
  let placed = 0;
  for (let tries = 0; tries < count * 12 && placed < count; tries++) {
    const bearing = rng.range(0, TAU);
    let y = rng.range(y0 + 0.3, y1 - 0.4);
    if (sheet === 0 && y > DIM.flareTop && y < DIM.crownTop + 0.25) y = rng.range(DIM.crownTop + 0.3, 24.3);
    const t = massThickness(bearing, y);
    if (t < 0.3) continue;
    if (y < 4.6 && [0, 120, 240].some(d => Math.abs(Math.atan2(Math.sin(bearing - d * RAD), Math.cos(bearing - d * RAD))) * 5 < 2.9)) continue;
    let nearPlate = false;
    for (let i = 0; i < 12; i++) {
      const p = plateSite(i);
      if (Math.hypot(Math.atan2(Math.sin(bearing - p.bearing), Math.cos(bearing - p.bearing)) * p.r, y - p.y) < 1.5) nearPlate = true;
    }
    if (nearPlate) continue;
    placed++;
    const r = steelR(y) + t;
    // Bigger bodies higher up: what climbs is seen from further away.
    const s = rng.range(1.25, 1.7) * (1 + sat(y / 20) * 0.75);
    const slope = (steelR(y + 0.3) + massThickness(bearing, y + 0.3) - steelR(y - 0.3) - massThickness(bearing, y - 0.3)) / 0.6;
    const lean = Math.atan(Math.max(-1.2, Math.min(1.2, slope)));
    const roll = rng.next() < 0.3 ? Math.PI + rng.range(-0.8, 0.8) : rng.range(-1.1, 1.1);
    _q.setFromEuler(_e.set(lean, yawOut(bearing), roll, 'YXZ'));
    polar(_v, bearing, r - 0.07 * s, y);
    _m.compose(_v, _q, _s.set(s, s, s));
    const tone = TORSO_TONES[Math.floor(rng.next() * TORSO_TONES.length)]!;
    // A body lying in it: ribs, belly, head, and the stumps of what it reaches or kicks with going back into the mass.
    const part = (g: THREE.BufferGeometry, color: string): void => { b.add('mass', g.applyMatrix4(_m), color, { smooth: true, grade: massGrade(color) }); };
    const skin = rng.next() < 0.5 ? C.flesh : C.fleshPale;
    const twist = rng.range(-0.3, 0.3);
    part(new THREE.SphereGeometry(1, 7, 4).scale(0.23, 0.27, 0.15).rotateZ(twist).translate(0, 0.42, 0.02), tone);
    part(new THREE.SphereGeometry(1, 6, 3).scale(0.19, 0.2, 0.13).translate(twist * 0.1, 0.08, 0), tone);
    part(new THREE.SphereGeometry(1, 6, 4).scale(0.105, 0.13, 0.115).translate(twist * -0.25 + rng.range(-0.04, 0.04), 0.8, 0.06), skin);
    for (const sx of [-1, 1]) {
      part(capsule([sx * 0.22, 0.56, 0.02], [sx * (0.34 + rng.range(0, 0.1)), 0.3 + rng.range(-0.1, 0.25), -0.12], 0.065, 4, 1), tone);
      part(capsule([sx * 0.11, -0.04, 0.02], [sx * (0.2 + rng.range(0, 0.12)), -0.42, -0.1 + rng.range(-0.05, 0.1)], 0.085, 4, 1), rng.next() < 0.4 ? C.sleeve : skin);
    }
    // A limb or two off most bodies.
    const n = rng.next() < 0.3 ? 0 : rng.next() < 0.6 ? 1 : 2;
    for (let k = 0; k < n; k++) {
      const side = k === 0 ? 1 : -1;
      _v.set(side * 0.25, rng.next() < 0.6 ? 0.45 : -0.1, 0.06).applyMatrix4(_m);
      const lb = Math.atan2(_v.x, -_v.z);
      addLimb(lb, _v.y, Math.hypot(_v.x, _v.z), s * rng.range(1.0, 1.25), y < 1.4 ? rng.range(-0.1, 0.3) : rng.range(-0.2, 1.1), y > 23);
    }
  }
  // And some with no body to be seen: the rest of it is further in.
  const loose = [10, 8, 12][sheet]!;
  for (let i = 0, tries = 0; i < loose && tries < 400; tries++) {
    const bearing = rng.range(0, TAU);
    let y = rng.range(y0 + 0.2, y1 - 0.2);
    if (sheet === 0 && y > DIM.flareTop && y < DIM.crownTop + 0.3) y = rng.range(24.2, 25.1);
    const t = massThickness(bearing, y);
    if (t < 0.16) continue;
    if (y < 4.6 && [0, 120, 240].some(d => Math.abs(Math.atan2(Math.sin(bearing - d * RAD), Math.cos(bearing - d * RAD))) * 5 < 2.9)) continue;
    i++;
    const top = sheet === 0 && y > 24;
    addLimb(bearing, y, steelR(y) + t - 0.06, rng.range(1.5, 2.0) * (1 + sat(y / 20) * 0.7), top ? rng.range(1.0, 1.45) : y < 1.4 ? rng.range(-0.05, 0.3) : rng.range(0, 1.1), top);
  }
}

function buildSheet(sheet: number, limbs: LimbSeed[]): THREE.BufferGeometry {
  const b = new Parts();
  b.add('mass', shell(SHEET_ROWS[sheet]!), C.flesh, { smooth: true, grade: massGrade() });
  populate(b, sheet, limbs);
  return cylinderUv(b.build().geo.get('mass')!, 6, 5);
}

/** The four limbs, each from its root along +Z with the elbow or knee bent toward +Y. Tapered bone to bone. */
function limbShapes(): THREE.BufferGeometry[] {
  const raw = new THREE.Color(C.muscle);
  /** Wet where it comes out of the mass. */
  const root = (p: THREE.Vector3, c: THREE.Color): void => { c.lerp(raw, 1 - ramp(-0.04, 0.12, p.z)); };
  const joint = (b: Parts, at: readonly [number, number, number], r: number, color: string): void => {
    b.matte(new THREE.SphereGeometry(r, 5, 3), color, { at });
  };
  const hand = (b: Parts, at: readonly [number, number, number], dir: readonly [number, number], skin: string): void => {
    const [x, y, z] = at, [dy, dz] = dir;
    b.matte(new THREE.SphereGeometry(1, 5, 3).scale(0.05, 0.03, 0.06), skin, { at: [x, y + dy * 0.06, z + dz * 0.06], rot: [-Math.atan2(dy, dz), 0, 0] });
    for (const [fx, spread] of [[-0.03, -0.25], [0, 0], [0.03, 0.25]] as const) {
      b.matte(rod([x + fx, y + dy * 0.1, z + dz * 0.1], [x + fx + spread * 0.1, y + dy * 0.2 + 0.02, z + dz * 0.2], 0.013, 3, 0.008), skin);
    }
    b.matte(rod([x + 0.045, y + dy * 0.04, z + dz * 0.04], [x + 0.1, y + dy * 0.1, z + dz * 0.09], 0.014, 3, 0.009), skin);
  };
  const arm = (sleeve: string | null, cuff: string | null, wide: number): Parts => {
    const b = new Parts();
    const skin = C.flesh, k = wide;
    const sh: [number, number, number] = [0, 0, -0.06], el: [number, number, number] = [0, 0.03, 0.33], wr: [number, number, number] = [0, 0.21, 0.56];
    b.matte(rod(sh, el, 0.075 + k, 5, 0.052 + k), sleeve ?? skin, sleeve ? {} : { grade: root });
    joint(b, el, 0.054 + k, sleeve ?? skin);
    b.matte(rod(el, wr, 0.05 + k, 5, 0.034 + k * 0.8), sleeve ?? skin);
    if (cuff) b.matte(rod([0, 0.17, 0.51], [0, 0.215, 0.565], 0.041 + k, 5, 0.041 + k), cuff);
    hand(b, wr, [0.62, 0.78], sleeve ? C.fleshPale : skin);
    return b;
  };
  const bare = arm(null, null, 0);
  const bureau = arm(C.sleeve, C.carrier, 0.012);
  // Holdfast: a wide coat sleeve with its shoulder strap, and what is left of the skirt of the coat.
  const coat = arm(C.coat, C.coatDark, 0.02);
  coat.matte(new THREE.BoxGeometry(0.22, 0.04, 0.13), C.coatDark, { at: [0, 0.09, 0.02] });
  coat.matte(prism([-0.14, 0, 0.14, 0, 0.17, -0.36, 0.03, -0.44, -0.07, -0.32, -0.16, -0.4], 0.02, 0), C.coat, { at: [0, -0.05, 0.04], rot: [0.5, 0, 0] });
  const leg = new Parts();
  const hip: [number, number, number] = [0, 0, -0.06], knee: [number, number, number] = [0, -0.04, 0.44], ankle: [number, number, number] = [0, 0.1, 0.84];
  leg.matte(rod(hip, knee, 0.1, 5, 0.07), C.flesh, { grade: root });
  joint(leg, knee, 0.072, C.flesh);
  leg.matte(rod(knee, [0, 0.05, 0.68], 0.066, 5, 0.05), C.fleshPale);
  // A works boot: shaft, foot and a thick sole.
  leg.matte(rod([0, 0.04, 0.64], ankle, 0.064, 5, 0.06), C.rubber);
  leg.matte(new THREE.SphereGeometry(1, 5, 3).scale(0.06, 0.13, 0.06), C.rubber, { at: [0, 0.2, 0.87] });
  leg.matte(new THREE.BoxGeometry(0.12, 0.31, 0.03), '#0d0f12', { at: [0, 0.2, 0.925] });
  return [bare, bureau, leg, coat].map(p => p.build().geo.get('matte')!);
}

// ---------------------------------------------------------------------------------------------------------------------
// The column as a thing the model drives
// ---------------------------------------------------------------------------------------------------------------------

/** How each sheet ends when it has let go: squashed to this height and spread this wide, round the foot. */
const SLOUGH_END = [{ y: 0.03, r: 1.2 }, { y: 0.13, r: 1.62 }, { y: 0.2, r: 1.3 }] as const;

export interface Column {
  group: THREE.Group;
  /** The three sheets of mass, top first. The crown's flaps hang off the first. */
  sheets: [THREE.Group, THREE.Group, THREE.Group];
  /** Breath, -1 to 1, and how much of the steel shows through (0 none, 1 the most a phase asks for). */
  setBreath(breath: number, thin: number): void;
  /** How hard the limbs stir (0 still, 1 the idle, more for a roar), and how slack they hang (0 to 1). */
  setLimbs(stir: number, slack: number): void;
  /** How far each sheet has let go, 0 to 1. At 1 the top sheet is gone and the other two are a heap round the foot. */
  setSlough(top: number, mid: number, bottom: number): void;
  /** A davit's tear patch: 0 whole, 1 torn right back and gone. */
  setTear(side: 'L' | 'R', amount: number): void;
  /** A jolt of the mass against the steel, metres. */
  setShudder(x: number, y: number, z: number): void;
  update(time: number): void;
  dispose(): void;
}

export function buildColumn(biomass: THREE.Material): Column {
  const trash = new Trash();
  const mats = tallowMaterials();
  const group = new THREE.Group();
  group.name = 'remainder:column';

  const steelGeo = trash.add(buildSteel().build().geo.get('steel')!);
  const steel = new THREE.Mesh(steelGeo, mats.steel);
  steel.name = 'remainder:steel';
  group.add(steel);
  const plate = stencilDecal('DIGESTER 4 · BASIN 4', 0.52, 3.1);
  layDecal(plate, [0, 10.3, 3.665], [0, 0, 1], [1, 0, 0]);
  group.add(plate);

  const massRoot = new THREE.Group();
  massRoot.name = 'remainder:mass';
  group.add(massRoot);
  const limbSeeds: LimbSeed[] = [];
  const sheets = [0, 1, 2].map(i => {
    const g = new THREE.Group();
    g.name = `remainder:sheet${i}`;
    const mesh = new THREE.Mesh(trash.add(buildSheet(i, limbSeeds)), biomass);
    mesh.name = `remainder:sheet${i}:skin`;
    g.add(mesh);
    massRoot.add(g);
    return g;
  }) as [THREE.Group, THREE.Group, THREE.Group];

  // Tear patches over the two davits: two leaves each, hinged on their outer edges.
  const tears: Record<'L' | 'R', { leaves: THREE.Object3D[]; amount: number }> = { L: { leaves: [], amount: 0 }, R: { leaves: [], amount: 0 } };
  for (const side of ['L', 'R'] as const) {
    const holder = new THREE.Group();
    holder.rotation.y = yawOut(ARM_BEARING[side]);
    sheets[1].add(holder);
    for (const s of [-1, 1]) {
      const R = 3.53, W = 1.62;
      const x0 = s < 0 ? -W : 0, x1 = s < 0 ? 0 : W;
      const seed = side === 'L' ? 3 : 8;
      const geo = skinPatch(R, x0, x1, 12.4, 16.05, 5, 9, (x, y) => {
        const dome = (1 - Math.pow(Math.abs(x) / W, 2.4)) * (1 - Math.pow(Math.abs(y - 14.2) / 1.85, 2.4));
        return 0.16 + dome * 0.62 + fbm(x * 0.7, y, seed, 5, 0.6) * 0.1;
      }, 0.16);
      const b = new Parts();
      const tone = new THREE.Color(), raw = new THREE.Color(C.muscle);
      // The back of a leaf, and its torn edges, are wet muscle.
      b.add('mass', geo, C.flesh, {
        smooth: true,
        grade: (p, c) => {
          massColor(tone, ARM_BEARING[side] + p.x / R, p.y, 0.4);
          c.copy(Math.hypot(p.x, p.z) < R + 0.1 ? raw : tone);
        },
      });
      const built = planarUv(b.build().geo.get('mass')!, 5);
      const hx = R * Math.sin((s * W) / R), hz = R * Math.cos((s * W) / R);
      built.translate(-hx, 0, -hz);
      trash.add(built);
      const leaf = new THREE.Mesh(built, biomass);
      leaf.position.set(hx, 0, hz);
      leaf.userData.sign = s;
      holder.add(leaf);
      tears[side].leaves.push(leaf);
    }
  }

  // Limbs.
  const shapes = limbShapes().map(g => trash.add(g));
  const byKind: LimbSeed[][] = [[], [], [], []];
  for (const l of limbSeeds) byKind[l.kind]!.push(l);
  const limbMeshes = shapes.map((g, k) => {
    const m = new THREE.InstancedMesh(g, mats.matte, Math.max(1, byKind[k]!.length));
    m.name = `remainder:limbs${k}`;
    m.count = byKind[k]!.length;
    m.frustumCulled = false;
    massRoot.add(m);
    return m;
  });

  let stir = 0.15, slack = 0;
  const slough = [0, 0, 0];
  let breath = 0, thin = 0;
  const shudder = new THREE.Vector3();
  const sheetM = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()];
  const one = new THREE.Vector3();

  const column: Column = {
    group,
    sheets,
    setBreath(b, t) { breath = b; thin = t; },
    setLimbs(s, k) { stir = s; slack = sat(k); },
    setSlough(a, b, c) { slough[0] = sat(a); slough[1] = sat(b); slough[2] = sat(c); },
    setTear(side, amount) {
      const t = tears[side];
      if (t.amount === amount) return;
      t.amount = amount;
      for (const leaf of t.leaves) {
        const s = leaf.userData.sign as number;
        leaf.visible = amount < 0.999;
        leaf.rotation.y = s * ease(sat(amount * 1.6)) * 1.25;
        const drop = easeIn(sat((amount - 0.35) / 0.65));
        leaf.scale.set(1 - drop * 0.5, 1 - drop * 0.72, 1 - drop * 0.4);
        leaf.position.y = drop * 3.4;
      }
    },
    setShudder(x, y, z) { shudder.set(x, y, z); },
    update(time) {
      massRoot.position.copy(shudder);
      for (let i = 0; i < 3; i++) {
        const p = slough[i]!, end = SLOUGH_END[i]!;
        const fall = easeIn(p) * (0.82 + 0.18 * ease(p));
        const swell = 1 + breath * 0.012 - thin * 0.035;
        const r = mix(swell, end.r, ease(p));
        const y = mix(1 + breath * 0.006, end.y, fall);
        const g = sheets[i]!;
        g.scale.set(r, y, r);
        g.visible = !(i === 0 && p >= 0.999);
        g.updateMatrix();
        sheetM[i]!.copy(g.matrix);
      }
      for (let k = 0; k < 4; k++) {
        const list = byKind[k]!, mesh = limbMeshes[k]!;
        for (let i = 0; i < list.length; i++) {
          const l = list[i]!;
          const a = Math.sin(time * l.rate + l.phase) * l.amp * stir;
          const b = Math.cos(time * l.rate * 0.71 + l.phase * 1.7) * l.amp * stir;
          _q.copy(l.quat).multiply(_q2.setFromEuler(_e.set(a, b, a * 0.4, 'XYZ')));
          if (slack > 0) _q.slerp(l.slack, ease(sat(slack * 1.25 - (l.phase / TAU) * 0.25)));
          const gone = l.sheet === 0 && slough[0]! >= 0.999;
          _m.compose(l.pos, _q, gone ? one.set(0, 0, 0) : one.set(l.scale, l.scale, l.scale));
          // A limb rides its sheet down, but is not squashed with it.
          const sm = sheetM[l.sheet]!.elements;
          _m.elements[12] = sm[0]! * l.pos.x;
          _m.elements[13] = sm[5]! * l.pos.y;
          _m.elements[14] = sm[10]! * l.pos.z;
          mesh.setMatrixAt(i, _m);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      trash.dispose();
      for (const m of limbMeshes) m.dispose();
    },
  };
  column.update(0);
  return column;
}

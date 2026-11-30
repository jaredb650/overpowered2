/**
 * The Bore Lid and the two caliper brakes that hold it shut (`docs/notes/sump-models.md` 5.2).
 *
 * The Lid is two half-round steel leaves, 18 m across together and 1.1 m thick, ribbed underneath. Each hangs from a
 * trunnion shaft outside its rim and swings down and back on it, like a bomb-bay door.
 * Origin: the centre of the Lid, level with the bottom of its ribs (the height the model sheet calls the Lid's
 * underside). The seam runs along X. Leaf 0 is the +Z half, leaf 1 the -Z half.
 *
 * A brake is a caliper box 2.7 m long, 2.2 m wide and 2.0 m tall gripping a 2 m disc. The pad window in its +Z face
 * glows with the heat of holding the Lid: that is the `brake` weakspot.
 * Origin: on the floor at the centre of the housing. The disc's axle runs along Z: turn the brake so that axle lines
 * up with the leaf's trunnion.
 */
import * as THREE from 'three';
import {
  TALLOW, Parts, cached, mesh, lathe, tube, rod, chamferBox, prism, stud, tallowMaterials, glowMaterial, stencilDecal, layDecal,
} from './core';

export const BORE_LID = {
  diameter: 18,
  thickness: 1.1,
  /** The trunnion each leaf turns on, in the Lid's frame: at +hingeZ for leaf 0, -hingeZ for leaf 1. */
  hingeY: 0.55,
  hingeZ: 9.6,
  /** Radians a leaf swings through from shut to fully open (105 degrees: down, then back toward the wall). */
  openAngle: 1.83,
  /** How far below the origin a fully open leaf's seam edge hangs. */
  openDrop: 9.05,
} as const;

export const LID_BRAKE = {
  length: 2.7,
  width: 2.2,
  height: 2.0,
  discRadius: 1.0,
  /** The disc's axle: this far along X from the housing's centre and this high, running along Z. */
  axleX: -0.35,
  axleY: 1.05,
  /** Radius of the hit sphere at `weakspot`. */
  weakspotRadius: 0.7,
  window: [1.1, 0.6],
} as const;

export interface BoreLid {
  group: THREE.Group;
  /** The two leaves, each pivoted on its trunnion. */
  leaves: [THREE.Object3D, THREE.Object3D];
  /** 0 shut to 1 fully open, both leaves. */
  setOpen(open: number): void;
  /** One leaf alone: `lid_half` is `setLeafOpen(i, 1 / 3)`. */
  setLeafOpen(leaf: 0 | 1, open: number): void;
  /** A strain on the shut Lid, -1 to 1: both leaves kick a little against their brakes. */
  setShudder(amount: number): void;
  dispose(): void;
}

const PROFILE_ROT: readonly [number, number, number] = [0, -Math.PI / 2, 0];
const R = BORE_LID.diameter / 2;
const TOP = BORE_LID.thickness;
const DEEP = 0.85;

/** One leaf, the +Z half, in the Lid's frame. */
function leaf(b: Parts): void {
  const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid, DK = TALLOW.steelDeep;
  // Skin: a half-round plate. Its straight edge stops just short of the seam.
  const outline: number[] = [];
  const ARC = 26;
  for (let i = 0; i <= ARC; i++) {
    const a = (i / ARC) * Math.PI;
    outline.push(Math.cos(a) * R, Math.max(0.03, Math.sin(a) * R));
  }
  b.steel(prism(outline, TOP - DEEP, 0.04), S, { rot: [Math.PI / 2, 0, 0], at: [0, (TOP + DEEP) / 2, 0] });
  // Seam girder under the straight edge, and the teeth that close the gap to the other leaf's girder.
  b.steel(chamferBox(17.3, DEEP, 0.5, 0.05), M, { at: [0, DEEP / 2, 0.45] });
  for (const x of [-7, -3, 1, 5]) b.steel(chamferBox(1.8, 0.5, 0.38, 0.05), E, { at: [x, 0.5, 0.01] });
  // Rim girder: a deep ring under the round edge.
  b.round(lathe([R - 0.45, DEEP, R - 0.45, 0, R - 0.05, 0, R - 0.05, DEEP], 26, { from: 0.03, sweep: Math.PI - 0.06 }), M);
  // Ribs across the leaf, seam to rim: a web and a flange each.
  for (let i = -4; i <= 4; i++) {
    const x = i * 1.8;
    const end = Math.sqrt((R - 0.45) * (R - 0.45) - x * x);
    const len = end - 0.7, mid = 0.7 + len / 2;
    b.steel(new THREE.BoxGeometry(0.1, DEEP - 0.1, len), S, { at: [x, 0.1 + (DEEP - 0.1) / 2, mid] });
    b.steel(chamferBox(0.36, 0.1, len, 0.025), E, { at: [x, 0.05, mid] });
    // A foot plate where the rib lands on the rim girder.
    b.steel(chamferBox(0.7, 0.06, 0.5, 0.02), M, { at: [x, -0.02, end + 0.2] });
    for (const sx of [-1, 1]) b.steel(stud(0.05, 0.04, 5), E, { at: [x + sx * 0.25, -0.05, end + 0.2], rot: [Math.PI, 0, 0] });
  }
  // Two ring stiffeners and the short members between the ribs.
  for (const r of [3.1, 5.9]) {
    const a0 = Math.asin(0.72 / r);
    b.round(lathe([r - 0.07, DEEP, r - 0.07, 0.25, r + 0.07, 0.25, r + 0.07, DEEP], Math.round(r * 4), { from: a0, sweep: Math.PI - a0 * 2 }), DK);
  }
  for (let i = -4; i < 4; i++) for (const z of [1.9, 4.5]) {
    const x = i * 1.8 + 0.9;
    if (Math.hypot(x, z) > R - 1.3) continue;
    b.steel(new THREE.BoxGeometry(1.7, 0.36, 0.08), DK, { at: [x, DEEP - 0.18, z] });
  }
  // Two gooseneck arms reach over the rim to the trunnion, and the shaft itself.
  const { hingeY: HY, hingeZ: HZ } = BORE_LID;
  for (const x of [-3.2, 3.2]) {
    b.steel(prism([7.5, 0.02, 8.9, 0.02, HZ + 0.2, HY - 0.3, HZ + 0.4, HY, HZ + 0.2, HY + 0.3, 9.1, TOP - 0.1, 7.5, DEEP], 0.34, 0.05), M, { rot: PROFILE_ROT, at: [x, 0, 0] });
    b.round(new THREE.CylinderGeometry(0.36, 0.36, 0.56, 12), E, { at: [x, HY, HZ], rot: [0, 0, Math.PI / 2] });
  }
  b.round(new THREE.CylinderGeometry(0.17, 0.17, 10.4, 10), E, { at: [0, HY, HZ], rot: [0, 0, Math.PI / 2] });
  // Top side: lifting lugs and an inspection hatch. Seen only from the Bore.
  for (const x of [-4, 4]) b.steel(prism([-0.3, 0, 0.3, 0, 0.18, 0.35, -0.18, 0.35], 0.1, 0.02), E, { at: [x, TOP, 4.2] });
  b.round(lathe([0.62, TOP, 0.62, TOP + 0.06, 0.5, TOP + 0.06, 0.5, TOP + 0.03, 0, TOP + 0.03], 14), M, { at: [0, 0, 5.2] });
}

/** The bearings one leaf's trunnion turns in: bolted into the roof, so they do not swing. */
function bearings(b: Parts): void {
  const { hingeY: HY, hingeZ: HZ } = BORE_LID;
  for (const x of [-4.7, -1.7, 1.7, 4.7]) {
    b.steel(chamferBox(0.56, 0.7, 0.86, 0.07), TALLOW.steel, { at: [x, HY, HZ] });
    b.steel(prism([-0.6, 1.05, 0.6, 1.05, 0.38, 0.2, -0.38, 0.2], 0.2, 0.03), TALLOW.steelMid, { rot: PROFILE_ROT, at: [x, HY, HZ] });
    for (const z of [-0.3, 0.3]) b.steel(stud(0.05, 0.05, 6), TALLOW.steelEdge, { at: [x, HY - 0.35, HZ + z], rot: [Math.PI, 0, 0] });
  }
}

export function createBoreLid(): BoreLid {
  const built = cached('lid', () => {
    const b = new Parts();
    leaf(b);
    return b;
  });
  const frame = cached('lid:frame', () => {
    const b = new Parts();
    bearings(b);
    return b;
  });
  const m = tallowMaterials();
  const group = new THREE.Group();
  group.name = 'tallow:boreLid';
  const pivots: THREE.Group[] = [];
  for (const i of [0, 1] as const) {
    // Each half is the same leaf; the second is turned half a circle about the Bore's axis.
    const half = new THREE.Group();
    half.rotation.y = i * Math.PI;
    group.add(half);
    mesh(half, frame, 'steel', m.steel, 'bearings');
    const pivot = new THREE.Group();
    pivot.name = `leaf${i}`;
    pivot.position.set(0, BORE_LID.hingeY, BORE_LID.hingeZ);
    half.add(pivot);
    const body = new THREE.Group();
    body.position.set(0, -BORE_LID.hingeY, -BORE_LID.hingeZ);
    pivot.add(body);
    mesh(body, built, 'steel', m.steel, 'leaf');
    // Stencilled along the underside of the seam girder, to be read from the floor.
    body.add(layDecal(stencilDecal(i === 0 ? 'BORE 4 - LEAF A' : 'BORE 4 - LEAF B', 0.4, 6), [-4.2, 0, 0.45], [0, -1, 0], [1, 0, 0], 0.01));
    body.add(layDecal(stencilDecal('KEEP CLEAR OF SEAM', 0.4, 6), [4.2, 0, 0.45], [0, -1, 0], [1, 0, 0], 0.01));
    pivots.push(pivot);
  }
  const open: [number, number] = [0, 0];
  let shudder = 0;
  const apply = () => {
    for (const i of [0, 1] as const) {
      pivots[i]!.rotation.x = -open[i] * BORE_LID.openAngle - shudder * 0.006 * (i === 0 ? 1 : 0.7);
    }
  };
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return {
    group,
    leaves: [pivots[0]!, pivots[1]!],
    setOpen: v => { open[0] = open[1] = clamp(v); apply(); },
    setLeafOpen: (i, v) => { open[i] = clamp(v); apply(); },
    setShudder: v => { shudder = Math.min(1, Math.max(-1, v)); apply(); },
    dispose: () => {},
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The brake
// ---------------------------------------------------------------------------------------------------------------------

export interface LidBrakeOpts {
  /** Stencilled under the pad window. Default `BRAKE`. */
  label?: string;
}

export interface LidBrake {
  group: THREE.Group;
  /** The brake disc on its axle. Turn it about Z; once the brake is destroyed it is free to spin. */
  disc: THREE.Object3D;
  /** Centre of the pad window: the hit sphere (`LID_BRAKE.weakspotRadius`). */
  weakspot: THREE.Object3D;
  readonly destroyed: boolean;
  /** How hard it is holding, 0 to 1: the window brightens (`brake_strain`). */
  setStrain(level: number): void;
  /** Pads burst out through the window; the glow dies. */
  setDestroyed(destroyed: boolean): void;
  dispose(): void;
}

// The caliper: x from CAL_X0 to CAL_X1, y from CAL_Y0 to the top.
const CAL_X0 = -0.25, CAL_X1 = 1.35, CAL_Y0 = 0.4, CAL_Y1 = 1.7;
const WIN_X = 0.5, WIN_Y = 0.98;
const CHEEK_IN = 0.14, CHEEK_OUT = 0.6;

function brakeHousing(b: Parts): void {
  const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid, DK = TALLOW.steelDeep;
  const [ww, wh] = LID_BRAKE.window;
  // Skid: two beams with the disc turning in the gap between them, tied at both ends.
  for (const s of [-1, 1]) {
    b.steel(chamferBox(2.7, 0.34, 0.72, 0.05), DK, { at: [0, 0.17, s * 0.74] });
    for (const x of [-1.15, -0.4, 0.4, 1.15]) b.steel(stud(0.05, 0.05, 4), E, { at: [x, 0.34, s * 0.98] });
  }
  for (const x of [-1.25, 1.2]) b.steel(chamferBox(0.2, 0.26, 0.9, 0.04), DK, { at: [x, 0.13, 0] });
  // Front cheek, with the pad window cut through it.
  const cheek = [CAL_X0, CAL_Y0, CAL_X1, CAL_Y0, CAL_X1, CAL_Y1, CAL_X0 + 0.12, CAL_Y1, CAL_X0, CAL_Y1 - 0.12];
  const hole = [WIN_X - ww / 2, WIN_Y - wh / 2, WIN_X + ww / 2, WIN_Y - wh / 2, WIN_X + ww / 2, WIN_Y + wh / 2, WIN_X - ww / 2, WIN_Y + wh / 2];
  const depth = CHEEK_OUT - CHEEK_IN, zc = (CHEEK_OUT + CHEEK_IN) / 2;
  b.steel(prism(cheek, depth, 0.04, [hole]), S, { at: [0, 0, zc] });
  b.steel(prism(cheek, depth, 0.04), S, { at: [0, 0, -zc] });
  // The bridge that ties the cheeks: behind the disc's rim, and over the top only where the disc has already fallen away.
  b.steel(chamferBox(0.9, 0.24, 1.24, 0.06), M, { at: [0.9, CAL_Y1 + 0.08, 0] });
  b.steel(chamferBox(0.3, CAL_Y1 - CAL_Y0, 0.4, 0.04), M, { at: [CAL_X1 - 0.15, (CAL_Y0 + CAL_Y1) / 2, 0] });
  for (let i = 0; i < 5; i++) b.steel(new THREE.BoxGeometry(0.035, 0.1, 1.1), E, { at: [0.56 + i * 0.17, CAL_Y1 + 0.25, 0] });
  // Window frame: a raised bezel, bolted.
  const zf = CHEEK_OUT + 0.02;
  for (const s of [-1, 1]) {
    b.steel(chamferBox(ww + 0.22, 0.09, 0.07, 0.02), E, { at: [WIN_X, WIN_Y + s * (wh / 2 + 0.045), zf] });
    b.steel(chamferBox(0.09, wh, 0.07, 0.02), E, { at: [WIN_X + s * (ww / 2 + 0.045), WIN_Y, zf] });
    for (const sx of [-1, 1]) b.steel(stud(0.026, 0.02, 4), M, { at: [WIN_X + sx * (ww / 2 + 0.045), WIN_Y + s * (wh / 2 + 0.045), zf + 0.035], rot: [Math.PI / 2, 0, 0] });
  }
  // Hydraulic rams above the window on both cheeks, piped to a manifold on the bridge.
  for (const s of [-1, 1]) {
    for (const x of [0.16, 0.86]) {
      b.round(lathe([0.182, 0, 0.182, 0.05, 0.165, 0.05, 0.165, 0.3, 0.14, 0.33, 0.14, 0.42, 0, 0.45], 10), M, { at: [x, 1.53, s * CHEEK_OUT], rot: [s * Math.PI / 2, 0, 0] });
      b.matte(tube([x, 1.69, s * 0.8, x, 1.88, s * 0.8, x + (0.9 - x) * 0.5, 2.0, s * 0.56, 0.9, 1.99, s * 0.28], 0.028, 4, 1), TALLOW.rubber);
    }
  }
  b.steel(chamferBox(0.26, 0.1, 0.62, 0.03), DK, { at: [0.9, CAL_Y1 + 0.25, 0] });
  // Back cheek: a bolted cover where the front has its window.
  b.steel(chamferBox(ww + 0.1, wh + 0.1, 0.04, 0.015), M, { at: [WIN_X, WIN_Y, -CHEEK_OUT - 0.015] });
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.steel(stud(0.03, 0.02, 4), E, { at: [WIN_X + sx * 0.5, WIN_Y + sy * 0.28, -CHEEK_OUT - 0.035], rot: [-Math.PI / 2, 0, 0] });
  // Pillow blocks for the axle, on the skid.
  for (const s of [-1, 1]) {
    b.steel(prism([-0.36, 0, 0.36, 0, 0.24, 0.6, -0.24, 0.6], 0.22, 0.04), M, { at: [LID_BRAKE.axleX, 0.34, s * 0.74] });
    b.round(new THREE.CylinderGeometry(0.25, 0.25, 0.26, 10), E, { at: [LID_BRAKE.axleX, LID_BRAKE.axleY, s * 0.74], rot: [Math.PI / 2, 0, 0] });
  }
}

/** What shows in the window while the brake holds: the pad's backing plate, hot along its wear slots, behind two bars. */
function brakePads(b: Parts): void {
  const [ww, wh] = LID_BRAKE.window;
  b.add('pads', chamferBox(ww - 0.02, wh - 0.02, 0.08, 0.015), TALLOW.steelDeep, { at: [WIN_X, WIN_Y, CHEEK_IN + 0.1] });
  for (const y of [-0.1, 0.1]) b.add('pads', chamferBox(ww + 0.04, 0.05, 0.04, 0.012), TALLOW.steelEdge, { at: [WIN_X, WIN_Y + y, CHEEK_OUT - 0.02] });
  // Heat: thin slots in the plate, and the pad's edge where it meets the disc.
  for (let i = 0; i < 6; i++) {
    b.glow(new THREE.BoxGeometry(0.024, wh - 0.16, 0.012), TALLOW.brake, 3.0, { at: [WIN_X - 0.425 + i * 0.17, WIN_Y, CHEEK_IN + 0.142], smooth: false }, 'heat');
  }
  for (const s of [-1, 1]) b.glow(new THREE.BoxGeometry(ww - 0.06, 0.016, 0.012), TALLOW.brake, 2.2, { at: [WIN_X, WIN_Y + s * (wh / 2 - 0.035), CHEEK_IN + 0.142], smooth: false }, 'heat');
  b.glow(new THREE.PlaneGeometry(ww - 0.04, wh - 0.04, 6, 3), TALLOW.brake, 1, {
    at: [WIN_X, WIN_Y, CHEEK_IN + 0.143],
    grade: (p, c) => c.multiplyScalar(0.16 * (1 - Math.min(1, Math.abs(p.y - WIN_Y) / (wh / 2)) * 0.6)),
  }, 'heat');
}

/** What shows once it has let go: the plate split and thrown out through the bars. */
function brakeBurst(b: Parts): void {
  const E = TALLOW.steelEdge, DK = TALLOW.steelDeep;
  b.add('burst', new THREE.BoxGeometry(0.5, 0.46, 0.07), DK, { at: [WIN_X - 0.3, WIN_Y - 0.05, CHEEK_OUT + 0.1], rot: [0.5, -0.7, 0.2] });
  b.add('burst', new THREE.BoxGeometry(0.42, 0.4, 0.07), DK, { at: [WIN_X + 0.28, WIN_Y + 0.08, CHEEK_OUT - 0.04], rot: [-0.4, 0.5, -0.3] });
  b.add('burst', new THREE.BoxGeometry(0.7, 0.05, 0.04), E, { at: [WIN_X + 0.1, WIN_Y - 0.2, CHEEK_OUT + 0.16], rot: [0.2, 0.5, -0.6] });
  b.add('burst', new THREE.BoxGeometry(0.5, 0.05, 0.04), E, { at: [WIN_X - 0.2, WIN_Y + 0.22, CHEEK_OUT + 0.08], rot: [-0.3, -0.4, 0.35] });
  // A blown hose.
  b.add('burst', tube([0.16, 1.9, 0.9, 0.05, 2.12, 1.0, -0.1, 2.0, 1.12, -0.16, 1.7, 1.16], 0.028, 4, 1), TALLOW.rubber, { smooth: true });
}

/** The disc, built about its axle (which is Z). */
function brakeDisc(): Parts {
  const b = new Parts();
  const E = TALLOW.steelEdge, DK = TALLOW.steelDeep;
  const face: readonly [number, number, number] = [Math.PI / 2, 0, 0];
  const Rd = LID_BRAKE.discRadius;
  for (const s of [-1, 1]) {
    // Each plate: a dark hat, the bright band the pads sweep, a chamfered rim.
    // The band the pads sweep: polished, with the scoring of a disc that has held a long time.
    b.round(lathe([0.3, 0.03, Rd, 0.03, Rd, 0.05, Rd - 0.02, 0.07, 0.86, 0.07, 0.74, 0.07, 0.62, 0.07, 0.5, 0.07], 24), E, {
      rot: [s * Math.PI / 2, 0, 0],
      grade: (p, c) => { const r = Math.hypot(p.x, p.y); if (r > 0.55 && r < 0.9 && Math.abs(p.z) > 0.06) c.multiplyScalar(r > 0.7 && r < 0.8 ? 0.62 : 0.8); },
    });
    b.round(lathe([0.5, 0.07, 0.3, 0.07], 24), DK, { rot: [s * Math.PI / 2, 0, 0] });
  }
  // Vanes between the plates, and the hub with its bolt circle.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.steel(new THREE.BoxGeometry(0.46, 0.03, 0.06), DK, { at: [Math.cos(a) * 0.74, Math.sin(a) * 0.74, 0], rot: [0, 0, a] });
  }
  b.round(lathe([0.14, -0.16, 0.3, -0.16, 0.3, 0.16, 0.14, 0.16], 14), E, { rot: face });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.steel(stud(0.03, 0.03, 4), DK, { at: [Math.cos(a) * 0.22, Math.sin(a) * 0.22, s * 0.16], rot: [s * Math.PI / 2, 0, 0] });
  }
  // The axle, long enough to reach a trunnion on either side.
  b.round(new THREE.CylinderGeometry(0.14, 0.14, 2.6, 10), TALLOW.steelMid, { rot: face });
  return b;
}

export function createLidBrake(opts: LidBrakeOpts = {}): LidBrake {
  const built = cached('brake', () => {
    const b = new Parts();
    brakeHousing(b);
    brakePads(b);
    brakeBurst(b);
    return b;
  });
  const discBuilt = cached('brake:disc', brakeDisc);
  const m = tallowMaterials();
  const group = new THREE.Group();
  group.name = 'tallow:lidBrake';
  mesh(group, built, 'steel', m.steel);
  mesh(group, built, 'matte', m.matte);
  const pads = mesh(group, built, 'pads', m.steel)!;
  const heatMat = glowMaterial();
  const heat = mesh(group, built, 'heat', heatMat)!;
  const burst = mesh(group, built, 'burst', m.steel)!;
  burst.visible = false;
  const disc = new THREE.Group();
  disc.name = 'disc';
  disc.position.set(LID_BRAKE.axleX, LID_BRAKE.axleY, 0);
  mesh(disc, discBuilt, 'steel', m.steel);
  group.add(disc);
  const weakspot = new THREE.Object3D();
  weakspot.name = 'weakspot';
  weakspot.position.set(WIN_X, WIN_Y, CHEEK_OUT);
  group.add(weakspot);
  group.add(layDecal(stencilDecal(opts.label ?? 'BRAKE', 0.14, 1.3), [WIN_X + 0.1, CAL_Y0 + 0.1, CHEEK_OUT], [0, 0, 1], [1, 0, 0]));

  let destroyed = false, strain = 0;
  const apply = () => heatMat.color.setScalar(destroyed ? 0 : 0.75 + 1.5 * strain);
  apply();
  return {
    group, disc, weakspot,
    get destroyed() { return destroyed; },
    setStrain: level => { strain = Math.min(1, Math.max(0, level)); apply(); },
    setDestroyed: on => {
      destroyed = on;
      pads.visible = heat.visible = !on;
      burst.visible = on;
      apply();
    },
    dispose: () => heatMat.dispose(),
  };
}

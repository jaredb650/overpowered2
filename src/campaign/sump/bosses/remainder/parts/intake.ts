/**
 * An Intake: one of the column's three old feed hoppers, whose grinder rollers have become jaws.
 *
 * In its own frame the column's axis is the origin, the floor is y 0 and the mouth looks along +Z. The hopper is
 * 4.6 m wide and 4.3 m tall with its lip 8.3 m from the axis; the mouth is 3.6 by 3.3 m. Five parts move or stand, as
 * the sheet's rig asks: `hopper` (fixed), `lipUpper` and `lipLower` (the gape), `drumUpper` and `drumLower` (they turn
 * against each other). The weakspot socket `maw` is 1.9 m up and 7.6 m out, between the drums and the lips.
 *
 * The throat's light is at the very back, behind a louvre and behind the drums: amber lines while it gapes, nothing
 * while it is shut.
 */
import * as THREE from 'three';
import {
  Parts, type Built, chamferBox, prism, lathe, stud, capsule, mesh, tallowMaterials, glowMaterial, stencilDecal, layDecal,
} from '../../../../../world/kit/tallowKit/core';
import { C, Clip, DIM, type ClipSpec, Trash, barYZ, ease, easeIn, loft, mix, ramp, sat } from './shared';

export type IntakeLook = 'shut' | 'gaping' | 'chewing' | 'choked' | 'broken';
export type IntakeMoveName = 'intake_gape' | 'intake_draw' | 'intake_swallow' | 'intake_choke' | 'intake_break';

const Z0 = 4.5, Z1 = 7.82, FLARE = 0.5 / (Z1 - Z0);
const WALL_YAW = Math.atan(FLARE);
/** Half the hopper's width at `z`, and its roof's height there. */
const halfW = (z: number): number => 1.75 + (z - Z0) * FLARE;
const roofY = (z: number): number => 4.78 - (z - Z0) * (0.46 / (Z1 - Z0));
const DRUM_Z = 6.95, DRUM_Y = [2.72, 1.08] as const;
const HINGE_Z = 8.36, HINGE_Y = [3.84, 0.48] as const;
/** The window the choke blows out of the right wall. */
const WIN = { z0: 5.3, z1: 7.2, y0: 0.9, y1: 3.3 } as const;

/** A piece of side wall between two stations, 0.14 m thick. `s` is which side. */
function wall(s: number, z0: number, z1: number, yb: number, yt0: number, yt1: number): THREE.BufferGeometry {
  const x0 = s * halfW(z0), x1 = s * halfW(z1), k = s * 0.14;
  return loft(
    [[x0, yb, z0], [x1, yb, z1], [x1, yt1, z1], [x0, yt0, z0]],
    [[x0 - k, yb, z0], [x1 - k, yb, z1], [x1 - k, yt1, z1], [x0 - k, yt0, z0]],
  );
}

function hopper(): Parts {
  const b = new Parts();
  const S = C.steel, E = C.steelEdge, M = C.steelMid, DK = C.steelDeep, PIT = '#07080a';
  // The mouth's frame: a thick bevelled plate with the mouth cut through it.
  b.steel(prism(
    [-1.9, 0, 1.9, 0, 2.3, 0.4, 2.3, 3.9, 1.9, 4.3, -1.9, 4.3, -2.3, 3.9, -2.3, 0.4], 0.5, 0.07,
    [[-1.8, 0.7, -1.6, 0.5, 1.6, 0.5, 1.8, 0.7, 1.8, 3.6, 1.6, 3.8, -1.6, 3.8, -1.8, 3.6]],
  ), M, { at: [0, 0, 8.05] });
  for (const x of [-2.05, 2.05]) for (const y of [1.1, 2.2, 3.3]) b.steel(stud(0.075, 0.06, 5).rotateX(Math.PI / 2), E, { at: [x, y, 8.3] });
  for (const x of [-1.55, 1.55]) b.steel(stud(0.065, 0.06, 5).rotateX(Math.PI / 2), E, { at: [x, 4.1, 8.3] });
  // A brow over the mouth, and a buttress each side that foots the frame on the floor.
  b.steel(prism([7.7, 4.3, 8.8, 4.3, 8.8, 4.4, 8.34, 4.66, 7.7, 4.66], 4.36, 0.05).rotateY(-Math.PI / 2), S);
  b.steel(prism([8.36, 4.4, 8.82, 4.4, 8.82, 4.47, 8.36, 4.47], 4.0, 0.015).rotateY(-Math.PI / 2), E);
  for (const s of [-1, 1]) {
    b.steel(prism([8.3, 0, 9.05, 0, 9.05, 0.34, 8.5, 2.7, 8.3, 2.7], 0.18, 0.04, [[8.42, 0.45, 8.78, 0.45, 8.5, 1.6, 8.42, 1.6]]).rotateY(-Math.PI / 2).translate(s * 2.16, 0, 0), M);
    b.steel(chamferBox(0.34, 0.26, 4.9, 0.05), DK, { at: [s * 1.9, 0.13, 6.5] });
  }
  // Hazard teeth cut into the sill, one colour on the other: no paint to wear off.
  for (let i = -3; i <= 3; i++) b.steel(prism([-0.16, 0, 0.16, 0, 0, 0.26], 0.05, 0), E, { at: [i * 0.5, 0.1, 8.31] });

  // Walls. The left one is whole; the right one stands round the window the choke blows out.
  b.steel(wall(-1, Z0, Z1, 0, roofY(Z0), roofY(Z1)), S);
  b.steel(wall(1, Z0, WIN.z0, 0, roofY(Z0), roofY(WIN.z0)), S);
  b.steel(wall(1, WIN.z1, Z1, 0, roofY(WIN.z1), roofY(Z1)), S);
  b.steel(wall(1, WIN.z0, WIN.z1, 0, WIN.y0, WIN.y0), S);
  b.steel(wall(1, WIN.z0, WIN.z1, WIN.y1, roofY(WIN.z0), roofY(WIN.z1)), S);
  for (const [s, zs] of [[-1, [5.0, 6.2, 7.4]], [1, [4.9, 7.5]]] as const) {
    for (const z of zs) {
      b.steel(chamferBox(0.2, roofY(z) - 0.1, 0.2, 0.04).rotateY(s * WALL_YAW), M, { at: [s * (halfW(z) + 0.08), roofY(z) / 2, z] });
    }
  }
  // The left wall is panelled: a raised border and a rail across it.
  {
    const zc = 6.15, len = 2.9;
    const onWall = (g: THREE.BufferGeometry, out: number): THREE.BufferGeometry =>
      g.rotateY(-Math.PI / 2 - WALL_YAW).translate(-halfW(zc) - out, 0, zc);
    b.steel(onWall(prism(
      [-len / 2, 0.35, len / 2, 0.35, len / 2, 4.0, -len / 2, 4.12], 0.08, 0.02,
      [[-len / 2 + 0.24, 0.6, len / 2 - 0.24, 0.6, len / 2 - 0.24, 3.76, -len / 2 + 0.24, 3.86]],
    ), 0.03), M);
    b.steel(onWall(chamferBox(len - 0.4, 0.2, 0.12, 0.03).translate(0, 2.2, 0), 0.05), M);
  }
  // Roof, three ribs along it, a lifting lug and an inspection hatch.
  {
    const a = halfW(Z0), c = halfW(Z1);
    b.steel(loft(
      [[-a, roofY(Z0), Z0], [a, roofY(Z0), Z0], [c, roofY(Z1), Z1], [-c, roofY(Z1), Z1]],
      [[-a, roofY(Z0) - 0.14, Z0], [a, roofY(Z0) - 0.14, Z0], [c, roofY(Z1) - 0.14, Z1], [-c, roofY(Z1) - 0.14, Z1]],
    ), S);
    for (const x of [-1.25, 0, 1.25]) b.steel(barYZ([roofY(4.7) + 0.07, 4.7], [roofY(7.7) + 0.07, 7.7], 0.16, 0.16, x), M);
    b.steel(prism([-0.34, 0, 0.34, 0, 0.2, 0.34, -0.2, 0.34], 0.1, 0.02, [[-0.08, 0.12, 0.08, 0.12, 0.08, 0.26, -0.08, 0.26]]), E, { at: [0, roofY(7.1) + 0.14, 7.1] });
    b.round(lathe([0.5, 0, 0.5, 0.08, 0.38, 0.13, 0, 0.13], 14).rotateX(0.138).translate(-0.62, roofY(6.5), 6.5), M);
    b.round(new THREE.TorusGeometry(0.16, 0.025, 4, 10).rotateX(Math.PI / 2 + 0.138).translate(-0.62, roofY(6.5) + 0.19, 6.5), E);
  }
  // Inside: a chute down from the sill, and the back of the throat with its louvre.
  b.steel(loft(
    [[-1.78, 0.5, 8.05], [1.78, 0.5, 8.05], [1.7, 0.24, 5.3], [-1.7, 0.24, 5.3]],
    [[-1.78, 0.38, 8.05], [1.78, 0.38, 8.05], [1.7, 0.12, 5.3], [-1.7, 0.12, 5.3]],
  ), DK);
  b.steel(new THREE.BoxGeometry(4.0, 4.7, 0.1), PIT, { at: [0, 2.35, 5.16] });
  for (let i = 0; i < 9; i++) b.steel(new THREE.BoxGeometry(3.5, 0.27, 0.09).rotateX(0.55), DK, { at: [0, 0.62 + i * 0.4, 5.5] });
  for (const x of [-1.7, 1.7]) b.steel(chamferBox(0.14, 3.9, 0.3, 0.03), DK, { at: [x, 2.3, 5.5] });
  // Bearing blocks the drums turn in, either side of the throat.
  for (const y of DRUM_Y) for (const s of [-1, 1]) {
    b.steel(chamferBox(0.2, 0.62, 0.62, 0.06), M, { at: [s * (halfW(DRUM_Z) - 0.24), y, DRUM_Z] });
  }
  // Hinge knuckles for the two lips.
  for (const y of HINGE_Y) for (const x of [-1.3, 0, 1.3]) {
    b.round(new THREE.CylinderGeometry(0.115, 0.115, 0.5, 8).rotateZ(Math.PI / 2), E, { at: [x, y, HINGE_Z] });
  }
  // What has grown over it: ropes of tissue off the column, across the roof and down the walls, and tallow in the corners.
  const rope = (pts: readonly (readonly [number, number, number])[], r: number, tone: string): void => {
    for (let i = 0; i + 1 < pts.length; i++) b.matte(capsule(pts[i]!, pts[i + 1]!, r * (1 - i * 0.12), 6, 2), tone);
  };
  rope([[-1.5, 5.0, 4.4], [-1.2, 4.9, 5.5], [-1.7, 4.66, 6.6], [-2.2, 4.3, 7.2]], 0.26, C.muscle);
  rope([[0.5, 5.05, 4.4], [0.9, 4.88, 5.7], [0.4, 4.7, 6.7]], 0.22, C.fleshDark);
  rope([[1.9, 4.9, 4.5], [2.16, 4.2, 5.0], [2.2, 3.6, 5.1], [2.14, 2.2, 4.9]], 0.22, C.muscle);
  rope([[-0.4, 5.0, 4.4], [-0.2, 4.86, 5.3], [-0.7, 4.74, 6.1]], 0.18, C.fleshDark);
  for (const [x, y, z, r] of [[-2.0, 4.52, 7.4, 0.2], [1.3, 4.58, 6.6, 0.24], [2.2, 4.36, 7.6, 0.16], [-0.3, 4.6, 7.3, 0.18]] as const) {
    b.matte(new THREE.SphereGeometry(r, 6, 4).scale(1.3, 0.55, 1.2), C.tallow, { at: [x, y, z], boost: 0.56 });
    b.matte(capsule([x, y, z], [x, y - r * 2.6, z + 0.03], r * 0.26, 4, 1), C.tallow, { boost: 0.56 });
  }
  return b;
}

/** The panel that fills the right wall's window until a choke blows it out, and what is left when it has. */
function sidePanel(): { panel: Parts; blown: Parts } {
  const zc = (WIN.z0 + WIN.z1) / 2, yc = (WIN.y0 + WIN.y1) / 2;
  const w = WIN.z1 - WIN.z0, h = WIN.y1 - WIN.y0;
  const place = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.rotateY(WALL_YAW).translate(halfW(zc) - 0.05, yc, zc);
  const panel = new Parts();
  panel.steel(place(chamferBox(0.1, h + 0.04, w + 0.04, 0.03)), C.steelMid);
  for (const s of [-1, 1]) panel.steel(place(chamferBox(0.1, 0.16, Math.hypot(w, h) - 0.3, 0.02).rotateX(s * Math.atan2(h, w)).translate(0.07, 0, 0)), C.steel);
  for (const sz of [-1, 0, 1]) for (const sy of [-1, 1]) {
    panel.steel(place(stud(0.06, 0.05, 5).rotateZ(-Math.PI / 2).translate(0.05, sy * (h / 2 - 0.14), sz * (w / 2 - 0.14))), C.steelEdge);
  }

  // Blown: the plate has gone out in petals, hinged on the window's edges and bent back along the wall.
  const blown = new Parts();
  const petal = (base0: readonly [number, number], base1: readonly [number, number], reach: number, bend: number, skew: number): void => {
    // In the panel's frame: y up, z along the wall, x out of it.
    const my = (base0[0] + base1[0]) / 2, mz = (base0[1] + base1[1]) / 2;
    const len = Math.hypot(my, mz) || 1;
    const iy = -my / len, iz = -mz / len;
    const tip = [Math.sin(bend) * reach, my + iy * Math.cos(bend) * reach + skew, mz + iz * Math.cos(bend) * reach - skew * 0.6];
    const a = [0, base0[0], base0[1]], c = [0, base1[0], base1[1]];
    blown.steel(place(loft([a, c, tip], [[a[0]! - 0.05, a[1]!, a[2]!], [c[0]! - 0.05, c[1]!, c[2]!], [tip[0]! - 0.03, tip[1]! - 0.03, tip[2]!]])), C.steelMid);
  };
  const hy = h / 2, hz = w / 2;
  petal([hy, -hz], [hy, 0], 0.95, 1.9, 0.1);
  petal([hy, 0], [hy, hz], 0.8, 2.3, -0.12);
  petal([-hy, -hz], [-hy, hz], 1.0, 2.0, 0.05);
  petal([-hy, hz], [hy, hz], 0.85, 2.2, 0.1);
  petal([-hy, -hz], [0.1, -hz], 0.7, 1.7, -0.1);
  petal([0.1, -hz], [hy, -hz], 0.6, 2.4, 0.1);
  // What came out with it.
  for (const [y, z, r, tone] of [[0.5, -0.3, 0.26, C.muscle], [-0.4, 0.4, 0.3, C.muscle], [0.1, 0.1, 0.22, C.blood], [-0.8, -0.5, 0.2, C.flesh]] as const) {
    blown.matte(place(capsule([-0.3, y, z], [0.5, y - 0.5, z + 0.1], r, 5, 1)), tone);
  }
  return { panel, blown };
}

/** A grinder drum, built along X: teeth in staggered rings, with tissue wound between them. */
function drum(): Parts {
  const b = new Parts();
  const along = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.rotateZ(Math.PI / 2);
  b.round(along(new THREE.CylinderGeometry(0.58, 0.58, 3.24, 12)), C.steelDeep);
  for (const s of [-1, 1]) b.round(along(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 8)).translate(s * 1.72, 0, 0), C.steelEdge);
  for (let ring = 0; ring < 6; ring++) {
    const x = -1.35 + ring * 0.54;
    b.round(along(new THREE.CylinderGeometry(0.64, 0.64, 0.24, 12, 1, true)).translate(x, 0, 0), C.steelMid);
    for (let k = 0; k < 6; k++) {
      const a = (k + (ring % 2) * 0.5) * (Math.PI / 3);
      // A hooked tooth: a wedge leaning the way the drum bites.
      const tooth = loft(
        [[-0.1, 0.6, -0.17], [0.1, 0.6, -0.17], [0.1, 0.6, 0.15], [-0.1, 0.6, 0.15]],
        [[-0.03, 1.0, 0.1], [0.03, 1.0, 0.1], [0.03, 0.98, 0.19], [-0.03, 0.98, 0.19]],
      );
      b.steel(tooth.rotateX(a).translate(x, 0, 0), C.tooth);
    }
  }
  for (let ring = 0; ring < 5; ring++) {
    const x = -1.08 + ring * 0.54;
    b.matte(new THREE.TorusGeometry(0.6, 0.085, 4, 10).rotateY(Math.PI / 2).translate(x, 0, 0), ring % 2 ? C.muscle : C.blood);
  }
  return b;
}

/** A lip, in its hinge's frame: hung from y 0 down for the upper one (`s` -1), standing up from it for the lower (`s` 1). */
function lip(s: number): Parts {
  const b = new Parts();
  const L = s < 0 ? 1.6 : 1.55;
  // A slotted plate: the throat is the dark behind the slots.
  const slots = [-1.2, -0.4, 0.4, 1.2].map(x => [x - 0.08, s * 0.34, x + 0.08, s * 0.34, x + 0.08, s * 1.08, x - 0.08, s * 1.08]);
  b.steel(prism([-1.76, 0, 1.76, 0, 1.76, s * (L - 0.25), 1.5, s * L, -1.5, s * L, -1.76, s * (L - 0.25)], 0.16, 0.035, slots), C.steel);
  for (const x of [-1.6, -0.8, 0, 0.8, 1.6]) b.steel(new THREE.BoxGeometry(0.14, 1.0, 0.1), C.steelMid, { at: [x, s * 0.72, 0.1] });
  for (const x of [-1.3, 0, 1.3]) b.steel(new THREE.BoxGeometry(0.32, 0.5, 0.08), C.steelEdge, { at: [x, s * 0.16, 0.11] });
  // The biting edge: a heavy bar the teeth are set in. The upper row sits a little proud of the lower, so they shear.
  const dz = s < 0 ? 0.06 : -0.06;
  b.steel(chamferBox(3.4, 0.24, 0.26, 0.05), C.steelMid, { at: [0, s * (L - 0.1), dz * 0.5] });
  const n = s < 0 ? 6 : 5, x0 = s < 0 ? -1.375 : -1.1;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * 0.55, y = s * (L - 0.02), tip = s * (L + 0.56);
    b.steel(loft(
      [[x - 0.21, y, dz - 0.1], [x + 0.21, y, dz - 0.1], [x + 0.21, y, dz + 0.1], [x - 0.21, y, dz + 0.1]],
      [[x - 0.03, tip, dz - 0.03], [x + 0.03, tip, dz - 0.03], [x + 0.03, tip, dz + 0.03], [x - 0.03, tip, dz + 0.03]],
    ), C.tooth);
  }
  // Gum grown along the teeth on the throat's side, and tallow run down the face.
  b.matte(capsule([-1.5, s * (L - 0.04), -0.14], [1.5, s * (L - 0.04), -0.14], 0.13, 5, 1), C.muscle);
  b.matte(capsule([0.3, s * 0.2, -0.1], [1.2, s * 1.3, -0.12], 0.09, 5, 1), C.muscle);
  for (const x of [-1.05, 0.38, 1.02]) b.matte(capsule([x, s * 0.25, 0.14], [x + 0.03, s * 0.25 - 0.55, 0.15], 0.05, 4, 1), C.tallow, { boost: 0.56 });
  return b;
}

/** What runs out of a broken one, down the frame under the mouth. */
function gore(): Parts {
  const b = new Parts();
  for (const [x, w, d] of [[-1.2, 0.5, 0.5], [-0.3, 0.8, 0.5], [0.7, 0.42, 0.44], [1.4, 0.34, 0.5]] as const) {
    b.matte(prism([-w / 2, 0.5, w / 2, 0.5, w * 0.36, 0.5 - d * 0.6, w * 0.1, 0.5 - d, -w * 0.3, 0.5 - d * 0.75], 0.02, 0), C.blood, { at: [x, 0, 8.315] });
  }
  b.matte(capsule([-1.5, 0.52, 8.2], [1.5, 0.52, 8.2], 0.09, 5, 2), C.blood);
  return b;
}

/** A swelling under the skin: a ball in the mass's own colours, for the mass's own material. */
function bulgeShape(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 12, 9);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  const skin = new THREE.Color(C.flesh), raw = new THREE.Color(C.muscle), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    // Stretched thin and red where it stands highest.
    c.copy(skin).lerp(raw, 0.25 + 0.4 * Math.max(0, g.getAttribute('position').getZ(i))).toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

interface Shapes {
  hopper: Built; panel: Built; blown: Built; drum: Built; lipUpper: Built; lipLower: Built; gore: Built;
  slats: THREE.BufferGeometry; bulge: THREE.BufferGeometry;
}

/** The shapes all three intakes share. */
export function buildIntakeShapes(trash: Trash): Shapes {
  const side = sidePanel();
  const built = (p: Parts): Built => {
    const b = p.build();
    for (const g of b.geo.values()) trash.add(g);
    return b;
  };
  const glow = new Parts();
  glow.glow(new THREE.PlaneGeometry(3.4, 3.7), '#ffffff', 1, { at: [0, 2.3, 5.3] });
  // Two thin lines of the same light down the throat's corners, so the depth reads from the side.
  for (const x of [-1.72, 1.72]) glow.glow(new THREE.PlaneGeometry(0.05, 3.2), '#ffffff', 1, { at: [x, 2.3, 5.72] });
  return {
    hopper: built(hopper()), panel: built(side.panel), blown: built(side.blown), drum: built(drum()),
    lipUpper: built(lip(-1)), lipLower: built(lip(1)), gore: built(gore()),
    slats: trash.add(glow.build().geo.get('glow')!),
    bulge: trash.add(bulgeShape()),
  };
}

const AMBER = new THREE.Color(C.weakspot);

export class Intake {
  readonly group = new THREE.Group();
  /** The sheet's five-part rig. */
  readonly hopper = new THREE.Group();
  readonly lipUpper = new THREE.Group();
  readonly lipLower = new THREE.Group();
  readonly drumUpper = new THREE.Group();
  readonly drumLower = new THREE.Group();
  /** The weakspot socket. */
  readonly maw = new THREE.Object3D();
  readonly clip = new Clip<IntakeMoveName>();
  /** 0 dark to 1 gaping: how hot the throat shows. For whoever lights the floor in front of it. */
  glow = 0;

  private look: IntakeLook = 'shut';
  private gape = 0;
  private spin = 0;
  private blown = false;
  private readonly glowMat = glowMaterial();
  private readonly panel: THREE.Object3D;
  private readonly blownGroup = new THREE.Group();
  private readonly goreMesh: THREE.Object3D | null;
  private readonly chokeBulge: THREE.Mesh;
  private readonly swallowBulge: THREE.Mesh;
  private swallowT = -1;

  constructor(readonly index: number, bearing: number, shapes: Shapes, biomass: THREE.Material, trash: Trash) {
    const mats = tallowMaterials();
    trash.add(this.glowMat);
    this.group.name = `remainder:intake_${index + 1}`;
    this.group.rotation.y = Math.PI - bearing;
    this.hopper.name = 'hopper';
    this.group.add(this.hopper);
    mesh(this.hopper, shapes.hopper, 'steel', mats.steel);
    mesh(this.hopper, shapes.hopper, 'matte', mats.matte);
    const slats = new THREE.Mesh(shapes.slats, this.glowMat);
    slats.name = 'throatGlow';
    this.hopper.add(slats);
    this.panel = mesh(this.hopper, shapes.panel, 'steel', mats.steel, 'sidePanel')!;
    mesh(this.blownGroup, shapes.blown, 'steel', mats.steel);
    mesh(this.blownGroup, shapes.blown, 'matte', mats.matte);
    this.blownGroup.visible = false;
    this.hopper.add(this.blownGroup);
    this.goreMesh = mesh(this.hopper, shapes.gore, 'matte', mats.matte, 'gore');
    if (this.goreMesh) this.goreMesh.visible = false;
    const name = stencilDecal(`INTAKE ${index + 1}`, 0.27, 2.2);
    layDecal(name, [0, 4.12, 8.3], [0, 0, 1], [1, 0, 0], 0.006);
    this.hopper.add(name);
    this.maw.name = `maw${index + 1}`;
    this.maw.position.set(0, DIM.mawY, DIM.mawR);
    this.hopper.add(this.maw);

    for (const [g, built, y, id] of [
      [this.lipUpper, shapes.lipUpper, HINGE_Y[0], 'lipUpper'], [this.lipLower, shapes.lipLower, HINGE_Y[1], 'lipLower'],
    ] as const) {
      g.name = id;
      g.position.set(0, y, HINGE_Z);
      mesh(g, built, 'steel', mats.steel);
      mesh(g, built, 'matte', mats.matte);
      this.hopper.add(g);
    }
    for (const [g, y, id] of [[this.drumUpper, DRUM_Y[0], 'drumUpper'], [this.drumLower, DRUM_Y[1], 'drumLower']] as const) {
      g.name = id;
      g.position.set(0, y, DRUM_Z);
      mesh(g, shapes.drum, 'steel', mats.steel);
      mesh(g, shapes.drum, 'matte', mats.matte);
      this.hopper.add(g);
    }
    this.drumLower.rotation.x = Math.PI / 6;

    // The swelling a choke raises in the side, and the mouthful that travels up the skirt after a swallow.
    this.chokeBulge = new THREE.Mesh(shapes.bulge, biomass);
    this.chokeBulge.position.set(halfW(6.25) - 0.25, 2.1, 6.25);
    this.chokeBulge.visible = false;
    this.hopper.add(this.chokeBulge);
    this.swallowBulge = new THREE.Mesh(shapes.bulge, biomass);
    this.swallowBulge.visible = false;
    this.group.add(this.swallowBulge);
    this.apply(0, 0);
  }

  get playing(): IntakeMoveName | null { return this.clip.move; }

  setLook(look: IntakeLook): void {
    if (this.look === look) return;
    this.look = look;
    if (look !== 'broken' && this.goreMesh) this.goreMesh.visible = false;
  }

  play(move: IntakeMoveName, spec: ClipSpec): void {
    this.clip.start(move, spec);
    if (move === 'intake_swallow') this.swallowT = -1;
  }

  /** Puts it back as built: side panel on, lips shut, nothing bleeding. */
  reset(): void {
    this.blown = false;
    this.look = 'shut';
    this.gape = 0;
    this.clip.stop();
    this.swallowT = -1;
    this.panel.visible = true;
    this.blownGroup.visible = false;
    if (this.goreMesh) this.goreMesh.visible = false;
    this.apply(0, 0);
  }

  update(dt: number, time: number, onMark?: (move: IntakeMoveName, mark: string, at: number) => void): void {
    const move = this.clip.move, t = this.clip.t;
    // What the look alone asks for, then what a move says over it.
    let gape = this.look === 'gaping' ? 1 : this.look === 'chewing' ? 0.55 : this.look === 'choked' ? 0.45 : 0;
    let spin = this.look === 'gaping' ? 2.2 : this.look === 'chewing' ? 5 : 0;
    let glow = this.look === 'gaping' ? 1 : this.look === 'chewing' ? 0.5 : this.look === 'choked' ? 0.9 : 0;
    let shake = 0, choke = 0, wreck = this.look === 'broken' ? 1 : 0;
    if (move === 'intake_gape') {
      const u = t / 0.8;
      gape = u < 1 ? ease(u) * 1.06 : 1 + 0.06 * Math.max(0, 1 - (t - 0.8) / 0.2);
      spin = 2.2 * ramp(0.15, 0.8, t);
      glow = ramp(0.3, 0.8, t);
    } else if (move === 'intake_draw') {
      gape = 1 + 0.035 * Math.sin(time * 2.1 + this.index);
      spin = 2.2;
      glow = 0.92 + 0.08 * Math.sin(time * 7.3 + this.index * 2);
    } else if (move === 'intake_swallow') {
      gape = t < 0.5 ? mix(1, 0.1, easeIn(t / 0.5)) : t < 0.9 ? 0.1 + 0.3 * Math.abs(Math.sin(((t - 0.5) / 0.2) * Math.PI)) : 0.1 * (1 - ramp(0.9, 1.2, t));
      spin = t < 0.9 ? 6.5 : 6.5 * (1 - ramp(0.9, 1.2, t));
      glow = t < 0.5 ? 1 : 0.55 * (1 - ramp(0.7, 1.2, t));
      if (t >= 0.5 && this.swallowT < 0) this.swallowT = 0;
    } else if (move === 'intake_choke') {
      if (t < 2) {
        gape = 0.45 + 0.1 * Math.sin(t * 19) + 0.2 * (t / 2);
        spin = 1.6 * Math.sin(t * 7);
        glow = 0.8 + 0.6 * (t / 2) * (0.7 + 0.3 * Math.sin(t * 26));
        shake = 0.012 + 0.03 * (t / 2);
        choke = 0.2 + 1.2 * ease(t / 2) * (1 + 0.05 * Math.sin(t * 31));
      } else {
        if (!this.blown) {
          this.blown = true;
          this.panel.visible = false;
          this.blownGroup.visible = true;
        }
        gape = mix(1.2, this.look === 'broken' ? 1.2 : 0, ramp(2.15, 2.6, t));
        glow = 1.8 * (1 - ramp(2, 2.5, t));
        shake = 0.05 * (1 - ramp(2, 2.4, t));
      }
    } else if (move === 'intake_break') {
      wreck = ease(t / 1.0);
      gape = 1;
      spin = 3 * (1 - sat(t)) * Math.sin(t * 40);
      glow = 0.7 * (1 - ramp(0, 0.6, t));
      shake = 0.03 * (1 - sat(t / 1.0));
    }
    this.clip.step(dt, onMark);

    const k = 1 - Math.exp(-18 * dt);
    this.gape += (gape - this.gape) * k;
    this.spin += (spin - this.spin) * k;
    this.glow += (glow - this.glow) * (1 - Math.exp(-12 * dt));
    this.drumUpper.rotation.x += this.spin * dt;
    this.drumLower.rotation.x -= this.spin * dt;
    this.apply(wreck, shake === 0 ? 0 : shake * Math.sin(time * 61 + this.index));
    if (this.goreMesh) this.goreMesh.visible = wreck > 0.6;

    this.chokeBulge.visible = choke > 0;
    if (choke > 0) this.chokeBulge.scale.set(0.7 * choke, 1.05 * choke, 0.9 * choke);
    // The panel is pushed off its bolts before it goes.
    const push = Math.max(0, choke - 0.35);
    this.panel.position.set(push * 0.55, 0, push * 0.08);
    this.panel.rotation.set(0, 0, -push * 0.12);
    if (this.swallowT >= 0) {
      // Up over the hopper's root and on up the skirt, shrinking as it is taken in.
      this.swallowT += dt;
      const u = this.swallowT / 1.5;
      this.swallowBulge.visible = u < 1;
      if (u < 1) {
        const y = mix(3.9, 9.2, ease(u)), r = mix(5.15, 4.0, ease(u));
        this.swallowBulge.position.set(0, y, r);
        const s = Math.sin(Math.PI * Math.min(1, u * 1.15)) * 0.95 + 0.05;
        this.swallowBulge.scale.set(1.25 * s, 1.0 * s, 0.6 * s);
      } else this.swallowT = -1;
    }
  }

  private apply(wreck: number, shake: number): void {
    const g = this.gape;
    this.glowMat.color.copy(AMBER).multiplyScalar(Math.max(0, this.glow) * 2.6);
    // Whole: the upper lip lifts like an awning, the lower drops like a ramp. Broken: both torn off their line and hanging.
    this.lipUpper.rotation.set(mix(-g * 1.25, -0.42, wreck) + shake, 0, mix(0, 0.3, wreck));
    this.lipUpper.position.set(mix(0, 0.34, wreck), HINGE_Y[0] - 0.5 * wreck, HINGE_Z + 0.12 * wreck);
    this.lipLower.rotation.set(mix(g * 1.72, 1.86, wreck) - shake, mix(0, 0.13, wreck), mix(0, -0.07, wreck));
    this.lipLower.position.set(mix(0, -0.2, wreck), HINGE_Y[1] - 0.16 * wreck, HINGE_Z + 0.2 * wreck);
    this.drumUpper.rotation.z = 0.07 * wreck;
    this.drumLower.rotation.y = -0.06 * wreck;
  }
}

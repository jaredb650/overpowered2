/**
 * Props that break: monitors, chairs, plants, cubicle dividers, glass, and the things in an office that go off in a shootout (copiers,
 * server racks, water coolers, extinguishers, vending machines, microwaves, a generator, a gas line). A map places them as
 * `MapSpec.breakables`; `world/objects.ts` owns this, so a bullet (`hit`), a blast (`blast`) and a chain reach them as they reach a barrel.
 *
 * Each kind is one instanced mesh per material while whole and one for its wreck, so a floor of two hundred props is a few dozen draws.
 * Colliders go up after the nav sample (`attach`), as walls do: a prop that blocks a way (glass, a divider, a rack, a copier) marks its
 * nav nodes and clears them when it goes. Explosions raise 'world:explosion' like a barrel, so Combat hurts enemies and the player and
 * throws bodies; a beat later they hurt the world objects in reach, which is the chain.
 *
 * Co-op (`net`, set by net/world/props.ts): the host decides what breaks, by the prop's number (its place in `props`). A guest
 * tells the host what its own shots and blasts hit, breaks what its own hit breaks at once (a guess the host confirms), and
 * draws every other break when the host says so, with the same pieces. On a guest a prop that explodes is only drawn and felt
 * (`PropLink.feel`). Guests predict direct chair bumps. The host sends the final resting pose.
 *
 * Caps for an 8 GB machine: CHAIRS chairs tumbling at once (the oldest settles where it is), CHAIN queued blasts, one burning-wreck
 * spark every SPARK_EVERY seconds, and the flying pieces share a capped debris pool. Wrecks stay for the run.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type BakedLight, type Ctx, type Finish, type ImpactSurface, type RadialBand, type RadialListener, type SurfaceKind } from '../core/contracts';
import { wetFields } from '../gore/wetBindings';
import { propContacts } from '../gore/restProps';
import { groups } from '../physics/Physics';
import { Debris, type DebrisMat } from './debris';
import type { Carried } from './carriers';
import { Furniture, UNREST, type FurnitureSet, type Item, type Part } from './furniture';
import { Trees } from './trees';
import { Gates } from './gates';
import { fitsPane, PiercedGlass, punctureAt, type GlassMark, type GlassUpdate } from './glassPane';
import { FACE, isEmissive, Geo, type Mat } from './kit/geo';
import type { BreakableSpec, BreakKind } from './map/spec';
import type { NavGraph } from './nav';
import { Burning, PROP_FUELS } from './flammable';
import { classifyDamageSource } from './destructionMaterials';
import { WaterTuning, type WaterField } from './water';

type Rgb = readonly [number, number, number];

export const BreakTuning = {
  /** Chairs tumbling at once. */
  chairs: 24,
  /** Queued chain blasts. */
  chain: 64,
  /** Seconds between sparks off any burning wreck. */
  sparkEvery: 0.4,
  /** Seconds a burnt rack keeps sparking. */
  burn: 20,
  /** Seconds before a blast reaches the next prop: a row of racks ripples instead of popping at once. */
  chainDelay: 0.14,
  /** Share of a blast that reaches a prop behind a wall. */
  throughWall: 0.15,
  /** A water cooler: the height its bottle starts at, the hits a pistol round's hole may be followed by before the plastic goes, and the seconds a hole runs. */
  bottle: 0.95, holes: 3, runs: 5,
  /** A flame's damage on something that burns. */
  flame: 0.15,
};

/** What `broke` says of a prop besides that it broke, on the wire: alight, put out, the bottle gone off a cooler, and an extinguisher off its hook. */
const NEWS = { lit: 'lit', out: 'doused', bottle: 'bottle', taken: 'taken' } as const;
/** In `PropState.parts`, past every furniture code: a cooler whose bottle is gone. */
const BOTTLES = 900_000;

interface Boom { radius: number; damage: number; sound: string; flash: number; fire: boolean; scale: number }

interface KindDef {
  hp: number;
  /** Share of a blast's damage it takes. */
  blast: number;
  /** Collider half extents and centre height, in the prop's frame. Dividers and panes scale x by width and y by height. */
  half: readonly [number, number, number];
  cy: number;
  surface: SurfaceKind;
  /** Marks its nav nodes while it stands. */
  blocks: boolean;
  /** Keeps its collider (and its nav block) as a wreck. */
  keep: boolean;
  /** Light enough to be thrown, and to fall when what it stands on goes. */
  loose?: boolean;
  wreck: boolean;
  boom?: Boom;
  /** At this share of its health it starts sparking. */
  sparkAt?: number;
  sound: string;
  pitch?: number;
}

/** What a round meets on a prop, where its collider's surface does not say. */
const FINISHES: Partial<Record<BreakKind, Finish>> = {
  monitor: 'electronics', copier: 'electronics', rack: 'electronics', microwave: 'electronics', vending: 'sheet', extinguisher: 'sheet',
  chair: 'upholstery', divider: 'upholstery', carton: 'paper',
};

const GAS: KindDef = {
  hp: 40, blast: 1, half: [0.22, 0.6, 0.16], cy: 0.6, surface: 'metal', blocks: false, keep: false, wreck: true, sound: 'steam_burst',
  boom: { radius: 7, damage: 120, sound: 'explosion_barrel', flash: 80, fire: true, scale: 1.4 },
};

const KINDS: Record<BreakKind, KindDef> = {
  carton: { hp: 9, blast: 1.5, half: [0.33, 0.23, 0.24], cy: 0.23, surface: 'dirt', blocks: false, loose: true, keep: false, wreck: false, sound: 'body_thud', pitch: 1.6 },
  fieldCase: { hp: 36, blast: 1, half: [0.54, 0.29, 0.35], cy: 0.29, surface: 'metal', blocks: false, keep: false, wreck: false, sound: 'metal_clang' },
  meal: { hp: 4, blast: 2, half: [0.21, 0.08, 0.155], cy: 0.08, surface: 'metal', blocks: false, keep: false, wreck: false, sound: 'metal_clang', pitch: 1.7 },
  monitor: { hp: 12, blast: 1, half: [0.28, 0.22, 0.09], cy: 0.24, surface: 'metal', blocks: false, loose: true, keep: false, wreck: true, sound: 'electric_zap' },
  chair: { hp: 60, blast: 0.4, half: [0.3, 0.45, 0.3], cy: 0.45, surface: 'metal', blocks: false, loose: true, keep: false, wreck: false, sound: 'metal_clang', pitch: 1.4 },
  plant: { hp: 10, blast: 1, half: [0.24, 0.6, 0.24], cy: 0.6, surface: 'dirt', blocks: false, loose: true, keep: false, wreck: true, sound: 'frozen_shatter', pitch: 0.7 },
  divider: { hp: 30, blast: 1, half: [0.5, 0.5, 0.035], cy: 0.5, surface: 'concrete', blocks: true, keep: false, wreck: false, sound: 'body_thud', pitch: 1.2 },
  pane: { hp: 8, blast: 2, half: [0.5, 0.5, 0.02], cy: 0, surface: 'glass', blocks: true, keep: false, wreck: false, sound: 'glass_break' },
  microwave: {
    hp: 20, blast: 1, half: [0.26, 0.16, 0.19], cy: 0.16, surface: 'metal', blocks: false, loose: true, keep: true, wreck: true, sound: 'electric_zap',
    boom: { radius: 2, damage: 20, sound: 'explosion_small', flash: 18, fire: true, scale: 0.35 },
  },
  cooler: {
    // It stands where it is: the bottle bursts, then the cabinet comes apart (`strikeCooler`).
    hp: 34, blast: 1, half: [0.18, 0.65, 0.18], cy: 0.65, surface: 'metal', blocks: false, keep: false, wreck: true, sound: 'metal_clang', pitch: 1.25,
  },
  extinguisher: {
    hp: 15, blast: 1, half: [0.1, 0.3, 0.1], cy: 0, surface: 'metal', blocks: false, loose: true, keep: false, wreck: false, sound: 'steam_burst',
    boom: { radius: 3, damage: 35, sound: 'steam_burst', flash: 0, fire: false, scale: 0 },
  },
  copier: {
    hp: 60, blast: 1, half: [0.55, 0.6, 0.4], cy: 0.6, surface: 'metal', blocks: true, keep: true, wreck: true, sound: 'electric_zap', sparkAt: 0.5,
    boom: { radius: 4.5, damage: 70, sound: 'explosion_barrel', flash: 50, fire: true, scale: 1.1 },
  },
  rack: {
    hp: 70, blast: 1, half: [0.4, 1.05, 0.5], cy: 1.05, surface: 'metal', blocks: true, keep: true, wreck: true, sound: 'electric_zap', sparkAt: 0.5,
    boom: { radius: 5, damage: 100, sound: 'explosion_barrel', flash: 60, fire: true, scale: 1.2 },
  },
  vending: {
    hp: 90, blast: 1, half: [0.5, 0.95, 0.45], cy: 0.95, surface: 'metal', blocks: true, keep: true, wreck: true, sound: 'electric_zap', sparkAt: 0.5,
    boom: { radius: 5, damage: 110, sound: 'explosion_barrel', flash: 70, fire: true, scale: 1.4 },
  },
  generator: {
    hp: 100, blast: 1, half: [1.4, 0.8, 0.7], cy: 0.8, surface: 'metal', blocks: true, keep: true, wreck: true, sound: 'metal_groan', sparkAt: 0.5,
    boom: { radius: 9, damage: 160, sound: 'explosion_tank', flash: 100, fire: true, scale: 2.2 },
  },
  gasline: GAS,
  gaspost: GAS,
};

/** A cooler's cabinet in pieces: where each sits, its half size, its turn and its grey. */
const CABINET: readonly (readonly [number, number, number, number, number, number, number, number])[] = [
  [0, 0.3, 0.15, 0.15, 0.23, 0.012, 0, 0.8], [0, 0.69, 0.14, 0.13, 0.12, 0.014, 0, 0.17],
  [-0.16, 0.47, 0, 0.16, 0.44, 0.011, Math.PI / 2, 0.88], [0.16, 0.47, 0, 0.16, 0.44, 0.011, Math.PI / 2, 0.88],
  [0, 0.47, -0.16, 0.16, 0.44, 0.011, 0, 0.84], [0, 0.93, 0, 0.16, 0.014, 0.15, 0, 0.88],
  [0, 0.575, 0.18, 0.11, 0.01, 0.035, 0, 0.34], [0, 0.14, -0.03, 0.075, 0.07, 0.085, 0.3, 0.14],
];

// -------------------------------------------------------------------------------------------------
// Models. Front is local +z, the foot at the origin (a pane's and an extinguisher's middle). Built from a few materials so a
// kind is one or two draws; `wreck` is the same thing burnt, broken or knocked over.
// -------------------------------------------------------------------------------------------------

type Model = (g: Geo, wreck: boolean) => void;
/** Tints are written as picked by eye (sRGB); vertex colours are linear. */
const lin = (v: number): number => v ** 2.2;
const tint = (g: Geo, r: number, gr = r, b = r): Geo => g.tint(lin(r), lin(gr), lin(b));
const B = (g: Geo, mat: Mat, c: Rgb, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, bev = 0.015) => {
  tint(g.use(mat), c[0], c[1], c[2]);
  // Small parts are plain boxes: a bevel is 44 triangles, a box 12, and there are hundreds of each prop.
  if (bev <= 0.006) g.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2);
  else g.bevel((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, bev);
};
const burnt = (c: Rgb, w: boolean): Rgb => (w ? [c[0] * 0.22, c[1] * 0.2, c[2] * 0.2] : c);
const PLASTIC: Rgb = [0.12, 0.13, 0.15];
const BEIGE: Rgb = [0.78, 0.76, 0.7];
const CANS: readonly Rgb[] = [[0.8, 0.1, 0.1], [0.1, 0.4, 0.8], [0.9, 0.7, 0.1], [0.2, 0.7, 0.3]];

/** A leaf that rises, arches and droops, seen from both sides. */
function leaf(g: Geo, x: number, y: number, z: number, yaw: number, len: number, wide: number, rise: number): void {
  g.push(x, y, z, yaw);
  const at = [0, 0.4, 0.75, 1].map((t, i) => [wide * [0.25, 1, 0.7, 0][i]!, rise * (1.9 * t - 1.7 * t * t), len * t] as const);
  for (let i = 0; i < 3; i++) {
    const [w0, y0, z0] = at[i]!, [w1, y1, z1] = at[i + 1]!;
    // Folded along the middle rib.
    for (const s of [-1, 1]) {
      const a = [s * w0, y0 + w0 * 0.35, z0] as const, b = [s * w1, y1 + w1 * 0.35, z1] as const;
      const c = [0, y0, z0] as const, d = [0, y1, z1] as const;
      g.tri(...c, ...a, ...d); g.tri(...c, ...d, ...a);
      if (w1) { g.tri(...a, ...b, ...d); g.tri(...a, ...d, ...b); }
    }
  }
  g.pop();
}

/** Cracks from where the round went in: thin slivers fanned out over a face at `z`. */
function cracks(g: Geo, x: number, y: number, z: number, hx: number, hy: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + (i % 3) * 0.21, r = 0.55 + 0.45 * ((i * 7) % 5) / 4;
    const ex = Math.max(-hx, Math.min(hx, x + Math.cos(a) * r * hx * 1.5)), ey = Math.max(-hy, Math.min(hy, y + Math.sin(a) * r * hy * 1.6));
    const px = -Math.sin(a) * 0.007, py = Math.cos(a) * 0.007;
    g.tri(x + px * 2, y + py * 2, z, x - px * 2, y - py * 2, z, ex, ey, z);
  }
}

/** The pipe's middle, behind the box. */
const GAS_Z = -0.08;
/** What every gas line is made of below its bend: the pad it comes up through, the valve and its wheel, the meter, the regulator. */
function gasSet(g: Geo, w: boolean): void {
  const metal = burnt([0.5, 0.51, 0.53], w), cast = burnt([0.2, 0.21, 0.23], w), grey = burnt([0.66, 0.68, 0.69], w);
  const pipe = (): Geo => tint(g.use('paintYellow'), w ? 0.25 : 1), iron = (c: Rgb): Geo => tint(g.use('plaster'), ...c);
  B(g, 'plaster', burnt([0.55, 0.55, 0.53], w), -0.16, 0, GAS_Z - 0.15, 0.16, 0.06, GAS_Z + 0.16);
  iron(metal).cyl(0, 0.06, GAS_Z, 0, 0.09, GAS_Z, 0.12, 0.12, 12, false);
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) g.box(x * 0.068, 0.097, GAS_Z + z * 0.068, 0.013, 0.01, 0.013);
  pipe().cyl(0, 0, GAS_Z, 0, 0.78, GAS_Z, 0.06, 0.06, 10, false, false);
  // The gate valve: a flanged body, a bonnet and a spoked wheel on its stem.
  iron(cast).cyl(0, 0.44, GAS_Z, 0, 0.56, GAS_Z, 0.085, 0.085, 10);
  for (const y of [0.4, 0.57]) g.cyl(0, y, GAS_Z, 0, y + 0.03, GAS_Z, 0.1, 0.1, 12);
  g.cyl(0, 0.5, 0, 0, 0.5, 0.075, 0.055, 0.035, 10, false);
  iron(metal).cyl(0, 0.5, 0.07, 0, 0.5, 0.165, 0.014, 0.014, 6, false);
  g.push(0, 0.5, 0.14, w ? 0.5 : 0, w ? 0.6 : 0, 0.3);
  const ring: number[] = [];
  for (let i = 0; i <= 14; i++) ring.push(Math.cos((i / 14) * Math.PI * 2) * 0.12, Math.sin((i / 14) * Math.PI * 2) * 0.12, 0);
  tint(g.use('paintRed'), w ? 0.2 : 1).tube(ring, 0.015, 6);
  g.cyl(0, 0, -0.015, 0, 0, 0.02, 0.032, 0.026, 8);
  for (let i = 0; i < 3; i++) { g.push(0, 0, 0, 0, 0, (i * Math.PI) / 3); g.box(0, 0, 0, 0.115, 0.01, 0.006); g.pop(); }
  g.pop();
  // The meter in its cabinet: a dial, the reading under it, a hinged door with a lock.
  B(g, 'plaster', grey, -0.2, 0.78, -0.16, 0.2, 1.2, 0.09, 0.02);
  g.push(-0.18, 0, 0.09, w ? -1.1 : 0);
  B(g, 'plaster', burnt([0.74, 0.76, 0.76], w), 0, 0.805, 0, 0.36, 1.175, 0.022, 0.008);
  for (const y of [0.87, 1.11]) B(g, 'plaster', cast, -0.012, y - 0.03, 0, 0.012, y + 0.03, 0.03, 0);
  B(g, 'plaster', cast, 0.325, 0.95, 0.02, 0.345, 1.01, 0.036, 0);
  iron(cast).cyl(0.13, 1.06, 0.015, 0.13, 1.06, 0.036, 0.085, 0.078, 16, false);
  iron(burnt([0.93, 0.92, 0.86], w)).cyl(0.13, 1.06, 0.03, 0.13, 1.06, 0.038, 0.068, 0.068, 16, false);
  B(g, 'plaster', cast, 0.05, 0.9, 0.018, 0.21, 0.945, 0.03, 0);
  if (!w) {
    for (let i = 0; i < 7; i++) { const a = -2.2 + i * 0.733; iron(i > 4 ? [0.7, 0.08, 0.06] : [0.1, 0.1, 0.1]); g.push(0.13 + Math.sin(a) * 0.054, 1.06 + Math.cos(a) * 0.054, 0.0385, 0, 0, -a); g.box(0, 0, 0, 0.0025, 0.008, 0.0008, FACE.pz); g.pop(); }
    g.push(0.13, 1.06, 0.0395, 0, 0, -1.1);
    iron([0.7, 0.08, 0.06]).box(0, 0.02, 0, 0.0035, 0.033, 0.001, FACE.pz);
    g.pop();
    iron([0.9, 0.9, 0.86]);
    for (let i = 0; i < 5; i++) g.box(0.067 + i * 0.0315, 0.9225, 0.0305, 0.011, 0.015, 0.0006, FACE.pz);
    // A flame in a black triangle.
    iron([0.95, 0.72, 0.05]).tri(0.235, 0.84, 0.0235, 0.325, 0.84, 0.0235, 0.28, 0.918, 0.0235);
    iron([0.05, 0.05, 0.05]).tri(0.268, 0.85, 0.0245, 0.292, 0.85, 0.0245, 0.281, 0.893, 0.0245);
    tint(g.use('emissiveOrange'), 0.5).box(0.29, 1.12, 0.024, 0.02, 0.012, 0.003);
  }
  g.pop();
  for (const y of w ? [0.73] : [0.73, 1.2]) iron(metal).cyl(0, y, GAS_Z, 0, y + 0.05, GAS_Z, 0.088, 0.088, 6);
  if (w) {
    // What is left of the pipe: bent over, and split open like a peel.
    pipe().cyl(0, 1.18, GAS_Z, 0.06, 1.42, GAS_Z + 0.03, 0.06, 0.066, 8, false, false);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.257, c = Math.cos(a), n = Math.sin(a), t = 0.6;
      const p = [0.06 + c * 0.066, 1.42, GAS_Z + 0.03 + n * 0.066] as const, q = [0.06 + Math.cos(a + t) * 0.066, 1.42, GAS_Z + 0.03 + Math.sin(a + t) * 0.066] as const, tip = [0.07 + c * 0.15, 1.47 + (i % 2) * 0.05, GAS_Z + 0.03 + n * 0.15] as const;
      g.tri(...p, ...q, ...tip); g.tri(...p, ...tip, ...q);
    }
    return;
  }
  // The regulator: a flat drum on the pipe with its bolted rim and its vent.
  iron(cast).cyl(0, 1.38, GAS_Z, 0, 1.56, GAS_Z, 0.078, 0.078, 10);
  iron(metal).cyl(0, 1.47, GAS_Z + 0.03, 0, 1.47, 0.05, 0.1, 0.115, 16, false);
  g.cyl(0, 1.47, 0.05, 0, 1.47, 0.066, 0.135, 0.135, 16);
  g.cyl(0, 1.47, 0.066, 0, 1.47, 0.12, 0.115, 0.05, 16, false);
  iron(cast).cyl(0, 1.47, 0.12, 0, 1.47, 0.155, 0.034, 0.03, 8, false);
}

const MODELS: Record<BreakKind, Model> = {
  carton(g) {
    // Kraft board, parcel tape over the seam and a consignment label.
    tint(g.use('plaster'), 0.82, 0.63, 0.39).box(0, 0.23, 0, 0.33, 0.23, 0.24);
    tint(g, 0.61, 0.42, 0.24).box(0, 0.42, 0, 0.332, 0.042, 0.04);
    for (const side of [-1, 1]) {
      tint(g, 0.94, 0.91, 0.79).box(0.09, 0.25, side * 0.24, 0.16, 0.095, 0.002);
      tint(g, 0.2).box(0.07, 0.27, side * 0.243, 0.11, 0.018, 0.002);
      g.box(0.03, 0.22, side * 0.243, 0.07, 0.009, 0.002);
    }
  },
  fieldCase(g) {
    B(g, 'plaster', [0.36, 0.42, 0.34], -0.53, 0, -0.34, 0.53, 0.57, 0.34, 0.045);
    tint(g, 0.16, 0.18, 0.17).box(0, 0.42, 0, 0.535, 0.022, 0.345);
    for (const x of [-0.37, 0.37]) {
      tint(g, 0.22, 0.26, 0.23).box(x, 0.29, 0, 0.047, 0.29, 0.35);
      tint(g, 0.78, 0.73, 0.57).box(x, 0.4, 0, 0.036, 0.07, 0.356);
    }
    tint(g, 0.94, 0.61, 0.14).box(0, 0.24, 0, 0.19, 0.041, 0.345);
    tint(g, 0.13).box(0, 0.56, 0, 0.16, 0.018, 0.042);
  },
  meal(g) {
    tint(g.use('plaster'), 0.55, 0.59, 0.57).box(0, 0.012, 0, 0.21, 0.012, 0.155);
    tint(g, 0.93, 0.88, 0.78).cyl(-0.056, 0.024, 0, -0.056, 0.071, 0, 0.084, 0.12, 10);
    tint(g, 0.66, 0.32, 0.1).cyl(-0.056, 0.071, 0, -0.056, 0.075, 0, 0.1, 0.1, 10);
    tint(g, 0.78, 0.18, 0.1).cyl(0.13, 0.024, -0.06, 0.13, 0.16, -0.06, 0.04, 0.053, 8);
    tint(g, 0.14, 0.08, 0.05).cyl(0.13, 0.16, -0.06, 0.13, 0.162, -0.06, 0.046, 0.046, 8);
  },
  monitor(g, w) {
    if (w) g.push(0, 0.035, -0.12, 0, -1.32, 0.12);
    B(g, 'plaster', PLASTIC, -0.28, 0.13, -0.012, 0.28, 0.46, 0.022, 0.012);
    B(g, 'plaster', [0.09, 0.1, 0.11], -0.17, 0.19, -0.04, 0.17, 0.4, -0.01, 0.02);
    tint(g.use('plaster'), 0.42, 0.44, 0.47);
    g.push(0, 0.012, -0.05, 0, -0.1);
    g.box(0, 0.13, 0, 0.026, 0.14, 0.007);
    g.pop();
    B(g, 'plaster', [0.42, 0.44, 0.47], -0.12, 0, -0.13, 0.12, 0.012, 0.07, 0.005);
    if (w) {
      B(g, 'plaster', [0.035, 0.04, 0.05], -0.26, 0.15, 0.02, 0.26, 0.445, 0.0235, 0);
      tint(g.use('plaster'), 0.62, 0.68, 0.74);
      g.push(0, 0.3, 0);
      cracks(g, 0.05, 0.02, 0.0245, 0.26, 0.145, 11);
      g.pop();
      tint(g.use('plaster'), 0.01).box(0.05, 0.32, 0.0245, 0.022, 0.018, 0.001);
      g.pop();
      return;
    }
    g.use('display').tint(1).quadRect(-0.262, 0.153, 0.0245, 0.262, 0.447, 0, 0, 1, 1);
    tint(g.use('emissiveCyan'), 0.4).box(0.25, 0.142, 0.0225, 0.008, 0.003, 0.002);
  },
  chair(g) {
    const steel: Rgb = [0.3, 0.32, 0.36];
    // A waterfall seat, and a back in two pads that lean.
    B(g, 'plaster', PLASTIC, -0.25, 0.43, -0.22, 0.25, 0.51, 0.2, 0.035);
    g.push(0, 0.468, 0.2, 0, 0.42);
    B(g, 'plaster', PLASTIC, -0.24, -0.035, -0.02, 0.24, 0.035, 0.07, 0.03);
    g.pop();
    g.push(0, 0.59, -0.235, 0, -0.06);
    B(g, 'plaster', PLASTIC, -0.2, 0, -0.026, 0.2, 0.21, 0.034, 0.026);
    g.pop();
    g.push(0, 0.79, -0.25, 0, -0.17);
    B(g, 'plaster', PLASTIC, -0.23, 0, -0.026, 0.23, 0.26, 0.03, 0.026);
    g.pop();
    tint(g.use('plaster'), ...steel);
    g.push(0, 0.44, -0.24, 0, -0.06);
    g.box(0, 0.2, -0.03, 0.035, 0.2, 0.008);
    g.pop();
    for (const s of [-1, 1]) {
      g.box(s * 0.275, 0.56, -0.02, 0.009, 0.1, 0.022);
      tint(g, PLASTIC[0], PLASTIC[1], PLASTIC[2]).box(s * 0.275, 0.67, 0.0, 0.024, 0.013, 0.12);
      tint(g, ...steel);
    }
    g.cyl(0, 0.09, 0, 0, 0.43, 0, 0.034, 0.022, 7);
    for (let i = 0; i < 5; i++) {
      g.push(0, 0.075, 0, (i / 5) * Math.PI * 2, 0.09);
      tint(g, ...steel).box(0, 0, 0.14, 0.017, 0.014, 0.14);
      tint(g, 0.07).cyl(-0.018, -0.026, 0.27, 0.018, -0.026, 0.27, 0.026, 0.026, 6);
      g.pop();
    }
  },
  plant(g, w) {
    const greens: readonly Rgb[] = [[0.13, 0.36, 0.16], [0.18, 0.44, 0.2], [0.1, 0.3, 0.15]];
    if (w) {
      // The pot in sherds, the earth in a heap and the plant on its side.
      tint(g.use('plaster'), 0.24, 0.17, 0.11).lathe([0.34, 0, 0.27, 0.035, 0.12, 0.1, 0, 0.12], 0, 0, 0.02, 9, false);
      tint(g, 0.66, 0.34, 0.2).lathe([0.16, 0, 0.2, 0.16, 0.18, 0.16, 0.14, 0.01], 0, 0, 0, 10, false, 0.4, 3.4);
      for (const [x, z, yaw] of [[0.36, 0.12, 0.5], [-0.3, 0.26, 2], [0.12, 0.4, 3.6], [-0.38, -0.14, 5]] as const) {
        g.push(x, 0.012, z, yaw, 0.12);
        g.lathe([0.2, 0, 0.22, 0.15, 0.205, 0.15, 0.185, 0], 0, 0, -0.2, 10, false, 1.1, 1.9);
        g.pop();
      }
      greens.forEach((c, k) => { tint(g, ...c); for (let i = 0; i < 4; i++) leaf(g, 0.05, 0.09, 0.02, k * 0.45 + i * 0.62 + 0.2, 0.42 + (i % 3) * 0.09, 0.055, 0.05 + k * 0.03); });
      return;
    }
    tint(g.use('plaster'), 0.66, 0.34, 0.2).lathe([0.16, 0, 0.215, 0.36, 0.24, 0.37, 0.24, 0.43, 0.215, 0.43, 0.2, 0.4], 0, 0, 0, 12, false);
    tint(g, 0.2, 0.14, 0.09).lathe([0.205, 0.4, 0, 0.41], 0, 0, 0, 12, false);
    // Three whorls of leaves on canes.
    greens.forEach((c, k) => {
      const h = 0.42 + k * 0.2, x = [0.04, -0.05, 0.02][k]!, z = [-0.03, 0.02, 0.05][k]!;
      tint(g, 0.36, 0.3, 0.2).cyl(x, 0.4, z, x, h + 0.14, z, 0.014, 0.01, 5);
      tint(g, ...c);
      for (let i = 0; i < 8; i++) leaf(g, x, h + (i % 3) * 0.05, z, i * 0.785 + k * 0.5, 0.36 - k * 0.04 + (i % 2) * 0.07, 0.055, 0.3 + (i % 3) * 0.07);
    });
  },
  divider(g) {
    // A unit panel, scaled to the run: fabric over a frame, a rail on top.
    B(g, 'plaster', [0.36, 0.42, 0.5], -0.5, 0, -0.03, 0.5, 1, 0.03, 0.01);
    B(g, 'plaster', [0.62, 0.64, 0.68], -0.5, 0.97, -0.035, 0.5, 1, 0.035, 0.004);
  },
  pane(g) {
    tint(g.use('glass'), 1).box(0, 0, 0, 0.5, 0.5, 0.012);
  },
  microwave(g, w) {
    B(g, 'plaster', burnt([0.86, 0.86, 0.84], w), -0.26, 0.012, -0.19, 0.26, 0.31, 0.18, 0.02);
    // The door: shut, or hanging open on one hinge.
    g.push(-0.25, 0.02, 0.185, w ? -1.25 : 0, 0, w ? -0.12 : 0);
    B(g, 'plaster', burnt([0.7, 0.7, 0.69], w), 0, 0, 0, 0.37, 0.28, 0.018, 0.007);
    tint(g.use('plaster'), 0.05, 0.055, 0.06).box(0.17, 0.14, 0.0185, 0.13, 0.1, 0.002);
    tint(g, 0.3).box(0.345, 0.14, 0.032, 0.008, 0.09, 0.006);
    g.pop();
    tint(g, 0.03).box(-0.07, 0.16, 0.18, 0.17, 0.12, 0.004);
    tint(g, ...burnt([0.2, 0.21, 0.23], w)).box(0.19, 0.16, 0.181, 0.055, 0.125, 0.004);
    if (w) return;
    tint(g, 0.62);
    for (let i = 0; i < 9; i++) g.box(0.16 + (i % 3) * 0.03, 0.07 + Math.floor(i / 3) * 0.035, 0.186, 0.01, 0.012, 0.002);
    tint(g.use('emissiveOrange'), 0.4).box(0.19, 0.235, 0.186, 0.042, 0.018, 0.002);
  },
  cooler(g, w) {
    B(g, 'plaster', [0.88, 0.88, 0.9], -0.17, 0, -0.17, 0.17, 0.95, 0.15, 0.03);
    B(g, 'plaster', [0.8, 0.8, 0.83], -0.15, 0.06, 0.14, 0.15, 0.52, 0.165, 0.012);
    tint(g.use('plaster'), 0.16, 0.17, 0.19).box(0, 0.69, 0.151, 0.125, 0.12, 0.003);
    tint(g, 0.34).box(0, 0.575, 0.18, 0.11, 0.008, 0.035);
    for (const [x, r, b] of [[-0.05, 0.75, 0.12], [0.05, 0.12, 0.75]] as const) {
      tint(g, 0.86).cyl(x, 0.75, 0.15, x, 0.75, 0.19, 0.014, 0.014, 6);
      tint(g, r, 0.2, b).box(x, 0.772, 0.19, 0.012, 0.012, 0.018);
    }
    tint(g, 0.6).lathe([0.1, 0.94, 0.09, 0.97, 0.05, 0.97], 0, 0, -0.01, 10, false);
    // What water there is, then the bottle, or what is left of its neck.
    tint(g, 0.5, 0.7, 0.84).lathe(w ? [0.05, 0.965, 0.12, 0.985, 0, 0.985] : [0.05, 0.965, 0.13, 1.005, 0.14, 1.05, 0.14, 1.2, 0, 1.2], 0, 0, -0.01, 12, false);
    tint(g.use('glass'), 1);
    if (w) g.lathe([0.05, 0.96, 0.14, 1.0, 0.155, 1.07], 0, 0, -0.01, 9, false, 0.5, 5.2);
    else g.lathe([0.05, 0.96, 0.14, 1.0, 0.155, 1.04, 0.145, 1.1, 0.155, 1.12, 0.145, 1.18, 0.155, 1.2, 0.15, 1.31, 0.05, 1.335, 0, 1.335], 0, 0, -0.01, 12, true);
  },
  extinguisher(g) {
    tint(g.use('paintRed'), 1).lathe([0, -0.28, 0.085, -0.27, 0.09, -0.25, 0.09, 0.15, 0.07, 0.22, 0.03, 0.25, 0, 0.25], 0, 0, 0, 12, true);
    tint(g.use('plaster'), 0.9, 0.88, 0.8).lathe([0.0915, -0.1, 0.0915, 0.06], 0, 0, 0, 8, true, 0.7, 2.44);
    tint(g, 0.6, 0.55, 0.36).cyl(0, 0.24, 0, 0, 0.29, 0, 0.022, 0.022, 7);
    tint(g, 0.1).tube([0.01, 0.27, 0, 0.09, 0.25, 0.02, 0.115, 0.1, 0.02, 0.1, -0.12, 0.03], 0.011, 5);
    g.cyl(0.1, -0.12, 0.03, 0.095, -0.2, 0.035, 0.013, 0.02, 6);
    g.push(0, 0.3, 0, 0, 0, 0.22);
    g.box(0.05, 0.012, 0, 0.06, 0.005, 0.011);
    g.pop();
    g.box(0.045, 0.285, 0, 0.05, 0.005, 0.011);
  },
  copier(g, w) {
    B(g, 'plaster', burnt(BEIGE, w), -0.55, 0.05, -0.4, 0.55, 0.92, 0.38, 0.03);
    tint(g.use('plaster'), 0.08).box(0, 0.03, 0, 0.5, 0.03, 0.34);
    // Paper drawers: shut, or half out and askew.
    for (let i = 0; i < 3; i++) {
      g.push(0, 0.09 + i * 0.22, 0.38 + (w ? [0.13, 0.02, 0.24][i]! : 0), w ? [0.08, 0, -0.1][i]! : 0, w ? [0.06, 0, 0.12][i]! : 0);
      B(g, 'plaster', burnt([0.7, 0.7, 0.68], w), -0.48, 0, w ? -0.22 : 0, 0.48, 0.2, 0.022, 0.008);
      tint(g.use('plaster'), 0.2).box(0, 0.165, 0.022, 0.13, 0.014, 0.003);
      g.pop();
    }
    B(g, 'plaster', burnt([0.6, 0.6, 0.59], w), -0.53, 0.92, -0.38, 0.53, 1.03, 0.36, 0.02);
    tint(g.use('plaster'), 0.04, 0.05, 0.06).box(-0.1, 1.031, -0.02, 0.36, 0.003, 0.28);
    // The lid, thrown back once it has gone off.
    g.push(-0.1, 1.035, -0.32, w ? 0.12 : 0, w ? -1.15 : 0, w ? 0.1 : 0);
    B(g, 'plaster', burnt([0.88, 0.88, 0.86], w), -0.4, 0, 0, 0.4, 0.07, 0.62, 0.018);
    if (!w) B(g, 'plaster', [0.76, 0.76, 0.74], -0.36, 0.07, 0.08, 0.1, 0.15, 0.5, 0.02);
    g.pop();
    g.push(0.42, 1.03, 0.14, 0, 0.3);
    B(g, 'plaster', burnt([0.24, 0.25, 0.28], w), -0.1, 0, -0.16, 0.11, 0.03, 0.18, 0.008);
    if (!w) {
      tint(g.use('emissiveCyan'), 0.5).box(0, 0.031, -0.06, 0.075, 0.002, 0.06);
      tint(g.use('plaster'), 0.7);
      for (let i = 0; i < 6; i++) g.box(-0.05 + (i % 3) * 0.05, 0.031, 0.06 + Math.floor(i / 3) * 0.045, 0.015, 0.003, 0.013);
    }
    g.pop();
    g.push(0.55, 0.6, 0, 0, 0, w ? -0.9 : 0.16);
    B(g, 'plaster', burnt([0.84, 0.84, 0.81], w), 0, 0, -0.24, 0.32, 0.018, 0.24, 0.006);
    if (!w) tint(g.use('plaster'), 0.95, 0.95, 0.92).box(0.15, 0.03, 0, 0.12, 0.012, 0.17);
    g.pop();
  },
  rack(g, w) {
    const frame = burnt([0.12, 0.13, 0.15], w);
    // An open cabinet with its units in it. Burnt, they hang out of their rails with the cables after them.
    B(g, 'plaster', frame, -0.4, 0, -0.5, -0.36, 2.1, 0.5, 0.01);
    B(g, 'plaster', frame, 0.36, 0, -0.5, 0.4, 2.1, 0.5, 0.01);
    B(g, 'plaster', frame, -0.37, 0, -0.5, 0.37, 2.09, -0.46, 0.006);
    B(g, 'plaster', frame, -0.37, 2.04, -0.48, 0.37, 2.1, 0.48, 0.01);
    B(g, 'plaster', frame, -0.37, 0, -0.48, 0.37, 0.09, 0.48, 0.01);
    for (let i = 0; i < 12; i++) {
      const y = 0.11 + i * 0.16, k = (i * 7) % 5;
      g.push(0, y, w ? [0, 0.16, 0.02, 0.3, 0.06][k]! : 0, w ? [0, 0.09, 0, -0.07, 0.02][k]! : 0, w ? [0, 0.1, 0.02, 0.2, 0][k]! : 0);
      tint(g.use('plaster'), ...burnt([0.22, 0.24, 0.28], w)).box(0, 0.068, 0.02, 0.35, 0.066, 0.46);
      tint(g, ...burnt([0.09, 0.1, 0.12], w));
      if (!w) for (let j = 0; j < 4; j++) g.box(-0.06 + j * 0.085, 0.068, 0.481, 0.034, 0.045, 0.002);
      g.pop();
    }
    tint(g, ...burnt([0.1, 0.24, 0.42], w));
    if (w) for (const [x, y, r] of [[-0.24, 1.7, 0.2], [0.18, 1.2, -0.16], [-0.05, 0.8, 0.22]] as const) g.tube([x, y, 0.5, x + r * 0.4, y - 0.12, 0.66, x + r, y - 0.42, 0.63, x + r * 1.1, y - 0.62, 0.6], 0.011, 4);
    if (w) return;
    tint(g.use('emissiveCyan'), 0.6);
    for (let i = 0; i < 12; i++) g.box(-0.3, 0.18 + i * 0.16, 0.482, 0.02, 0.008, 0.002);
    tint(g.use('emissiveRed'), 0.6);
    for (let i = 0; i < 12; i += 3) g.box(0.31, 0.2 + i * 0.16, 0.482, 0.01, 0.008, 0.002);
  },
  vending(g, w) {
    const red = burnt([0.45, 0.035, 0.045], w);
    B(g, 'plaster', red, -0.5, 0.04, -0.45, 0.5, 1.9, 0.36, 0.03);
    // The door: a frame round the window, the coin panel beside it, the flap below.
    for (const [x0, y0, x1, y1] of [[-0.5, 0.04, 0.5, 0.52], [-0.5, 1.76, 0.5, 1.9], [-0.5, 0.52, -0.43, 1.76], [0.2, 0.52, 0.5, 1.76]] as const) B(g, 'plaster', red, x0, y0, 0.35, x1, y1, 0.45, 0.015);
    tint(g.use('plaster'), 0.03, 0.035, 0.04).box(-0.115, 1.14, 0.362, 0.315, 0.62, 0.002);
    tint(g, 0.05).box(-0.1, 0.29, 0.452, 0.27, 0.085, 0.003);
    tint(g, ...burnt([0.56, 0.58, 0.6], w)).box(0.35, 1.05, 0.453, 0.085, 0.16, 0.004);
    tint(g, 0.05).box(0.35, 1.12, 0.458, 0.012, 0.03, 0.002);
    if (w) {
      // Teeth of the window left in the frame, and what is left of the stock on the shelves.
      tint(g, 0.6, 0.7, 0.75);
      for (let i = 0; i < 9; i++) {
        const x = -0.42 + i * 0.066, h = 0.05 + ((i * 5) % 7) * 0.022;
        g.tri(x, 0.52, 0.42, x + 0.07, 0.52, 0.42, x + 0.03, 0.52 + h, 0.42);
        if (i % 2) g.tri(x, 1.76, 0.42, x + 0.03, 1.76 - h, 0.42, x + 0.08, 1.76, 0.42);
      }
      for (let i = 0; i < 6; i++) tint(g, ...burnt(CANS[i % 4]!, i > 3)).cyl(-0.36 + i * 0.09, 0.56 + (i % 3) * 0.22, 0.39, -0.28 + i * 0.09, 0.56 + (i % 3) * 0.22, 0.4 + (i % 2) * 0.02, 0.028, 0.028, 6);
      return;
    }
    g.use('screen').tint(0.5).box(-0.115, 1.15, 0.3655, 0.31, 0.6, 0.002);
    tint(g.use('emissiveCyan'), 0.25).box(0.35, 1.44, 0.453, 0.09, 0.14, 0.004);
    for (let r = 0; r < 5; r++) {
      tint(g.use('plaster'), 0.5).box(-0.115, 0.6 + r * 0.225, 0.39, 0.31, 0.006, 0.022);
      for (let c = 0; c < 4; c++) tint(g, ...CANS[(c + r) % 4]!).cyl(-0.35 + c * 0.155, 0.606 + r * 0.225, 0.395, -0.35 + c * 0.155, 0.74 + r * 0.225, 0.395, 0.034, 0.03, 7);
    }
  },
  generator(g, w) {
    B(g, 'plaster', burnt([0.66, 0.6, 0.12], w), -1.4, 0.12, -0.7, 1.4, 1.5, 0.7, 0.05);
    B(g, 'plaster', burnt([0.3, 0.3, 0.32], w), -1.45, 0, -0.75, 1.45, 0.14, 0.75, 0.02);
    for (let i = 0; i < 10; i++) B(g, 'plaster', burnt([0.2, 0.2, 0.2], w), -1.2 + i * 0.22, 0.4, 0.7, -1.12 + i * 0.22, 1.2, 0.72, 0);
    tint(g.use('plaster'), 0.2, 0.2, 0.22).cyl(1.0, 1.5, 0, 1.0, 2.2, 0, 0.1, 0.1, 8);
    if (!w) tint(g.use('emissiveRed'), 0.8).box(-1.1, 1.3, 0.715, 0.06, 0.04, 0.005);
  },
  gasline(g, w) {
    gasSet(g, w);
    const metal = burnt([0.5, 0.51, 0.53], w);
    // Clamps to the wall behind, which stands 0.24 to 0.30 m back, and the rosette the pipe goes in through.
    for (const y of w ? [0.3] : [0.3, 1.78]) {
      B(g, 'plaster', metal, -0.07, y - 0.07, -0.33, 0.07, y + 0.07, -0.225, 0);
      B(g, 'plaster', metal, -0.02, y - 0.025, -0.23, 0.02, y + 0.025, -0.08, 0);
      g.cyl(0, y - 0.03, GAS_Z, 0, y + 0.03, GAS_Z, 0.074, 0.074, 10);
    }
    tint(g.use('plaster'), ...metal).cyl(0, 2.35, -0.34, 0, 2.35, -0.222, 0.125, 0.11, 14, false);
    g.cyl(0, 2.35, -0.23, 0, 2.35, -0.19, 0.078, 0.078, 10, false);
    for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) g.box(x * 0.064, 2.35 + y * 0.064, -0.218, 0.013, 0.013, 0.008);
    tint(g.use('paintYellow'), w ? 0.25 : 1);
    if (w) { g.cyl(0, 2.35, -0.24, 0.02, 2.33, -0.12, 0.06, 0.066, 8); return; }
    g.tube([0, 1.2, GAS_Z, 0, 2.2, GAS_Z, 0, 2.275, GAS_Z - 0.02, 0, 2.33, GAS_Z - 0.075, 0, 2.35, GAS_Z - 0.15, 0, 2.35, -0.34], 0.06, 10);
    tint(g.use('plaster'), ...metal).cyl(0, 2.13, GAS_Z, 0, 2.19, GAS_Z, 0.074, 0.074, 10);
  },
  // The same set where there is no wall: the pipe turns over and goes back into the ground.
  gaspost(g, w) {
    gasSet(g, w);
    const x = 0.62, metal = burnt([0.5, 0.51, 0.53], w);
    B(g, 'plaster', burnt([0.55, 0.55, 0.53], w), x - 0.15, 0, GAS_Z - 0.15, x + 0.15, 0.06, GAS_Z + 0.15);
    tint(g.use('plaster'), ...metal).cyl(x, 0.06, GAS_Z, x, 0.09, GAS_Z, 0.11, 0.11, 12, false);
    tint(g.use('paintYellow'), w ? 0.25 : 1);
    if (w) { g.cyl(x, 0, GAS_Z, x - 0.05, 0.5, GAS_Z, 0.06, 0.07, 8); return; }
    g.tube([0, 1.2, GAS_Z, 0, 1.72, GAS_Z, 0.04, 1.83, GAS_Z, 0.15, 1.87, GAS_Z, x - 0.15, 1.87, GAS_Z, x - 0.04, 1.83, GAS_Z, x, 1.72, GAS_Z, x, 0, GAS_Z], 0.06, 10);
    tint(g.use('plaster'), ...metal);
    for (const u of [0, x]) g.cyl(u, 1.64, GAS_Z, u, 1.7, GAS_Z, 0.074, 0.074, 10);
  },
};

// -------------------------------------------------------------------------------------------------

interface Prop {
  readonly kind: BreakKind;
  readonly def: KindDef;
  readonly spec: BreakableSpec;
  readonly slot: number;
  pierced?: PiercedGlass;
  hp: number;
  alive: boolean;
  sparking: boolean;
  /** 0..1, how burnt. */
  char: number;
  /** A cooler: its bottle has burst (it stands on as its wreck), and the holes in it that run. */
  burst: boolean;
  holes: number;
  burnUntil: number;
  collider: RAPIER.Collider | null;
  blocked: boolean;
  readonly p: THREE.Vector3;
  readonly q: THREE.Quaternion;
  readonly s: THREE.Vector3;
  /** A chair tumbling: its body, how long it has been slow, and when it was thrown. */
  body: RAPIER.RigidBody | null;
  still: number;
  thrownAt: number;
  /** Its vertical speed last frame, so a landing shows. */
  drop: number;
  /** Gone with the floor it stood on: not even its wreck is left (`clearOut`). */
  swept?: boolean;
}

interface Pending { at: number; c: THREE.Vector3; radius: number; damage: number; source: string; owner: string | null }

/** What a guest's hit was on: explosive, breakable prop, part of the furniture, car, tree, window cleaners' cradle. */
export type PropSet = 'x' | 'b' | 'f' | 'c' | 't' | 'g';

/**
 * Co-op: the wire, as the props and the barrels (world/objects.ts) see it. `set` is 'x' for an explosive (a barrel, a tank) and
 * 'b' for a breakable prop; `id` is its place in the map's list, the same on every screen (the map is built from one seed).
 */
export interface PropLink {
  /** A guest: the host decides. This game guesses at its own hits and draws what the host says. */
  readonly guest: boolean;
  /** The other players, as this screen shows them. */
  readonly remotes?: ReadonlyMap<string, { char: { root: THREE.Object3D } }>;
  /** Guest: my round, blade or flame hit that one. */
  hit(set: PropSet, id: number, amount: number, source: string, at?: THREE.Vector3): void;
  /** Host: these cars have changed (world/cars.ts). */
  cars?(rows: number[][]): void;
  /** Host: these cradles have changed (world/cradles.ts). */
  cradles?(rows: number[][]): void;
  /** Host: these tables went over or were shot to bits (world/flipTables.ts). */
  tables?(rows: number[][]): void;
  pierced?(id: number | string, mark: GlassMark): void;
  /** Request a contact on a light prop. Predict only when the host can receive it. */
  requestBump(id: number, velocity: THREE.Vector3, rush: boolean): boolean;
  /** Guest: my blast reached the world here. */
  blast(center: THREE.Vector3, radius: number, amount: number, source: string): void;
  /** Guest: my own hit broke that one here, ahead of the host's word. */
  guessed(set: 'x' | 'b' | 'f' | 'chair', id: number): void;
  /** Guest: a world object's blast, drawn here: this player feels it (damage, push, shake), and loose bodies are thrown. */
  feel(center: THREE.Vector3, radius: number, damage: number, kind: 'barrel' | 'tank', source: string): void;
  /** Host: that one broke, or went off. */
  broke(set: 'x' | 'b', id: number, source: string): void;
  /** Host: a part of the furniture came away (world/furniture.ts). */
  parted?(code: number): void;
  /** Host: a street tree as it is now (world/trees.ts `row`). */
  tree?(row: number[]): void;
  /** Guest: something of the world's that fell here fell on this player too: `run` hurts them. */
  feelHere?(run: () => void): void;
  /** Host: that explosive is back. */
  restored(id: number): void;
  /** Host: that chair was thrown, and later came to rest. */
  knocked(id: number, velocity: THREE.Vector3): void;
  rested(id: number, p: THREE.Vector3, q: THREE.Quaternion): void;
  /** Host: whose doing the damage being applied now is (kill credit, net/world/credit.ts), and running later work as theirs. */
  owner(): string | null;
  as<T>(owner: string | null, run: () => T): T;
  /** Host: any player within `radius` of a point. */
  anyoneNear(at: THREE.Vector3, radius: number): boolean;
  /** Host: the waves set the reactor's state (world/objects.ts): guests have no waves of their own to set theirs. */
  reactor(state: string): void;
}

/** What a guest who arrives late is told of the props: the broken ones, and the chairs that are not where the map put them. */
export interface PropState { dead: number[]; chairs: [number, number[], number[]][]; moving?: number[]; parts?: number[] }

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _kick = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _e = new THREE.Euler();
const _h = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function meshParts(geo: Geo): { mat: Mat; geometry: THREE.BufferGeometry }[] {
  const out: { mat: Mat; geometry: THREE.BufferGeometry }[] = [];
  const byMat = new Map<Mat, { p: number[]; n: number[]; uv: number[]; c: number[]; idx: number[] }>();
  for (const b of geo.buckets.values()) {
    if (b.ni === 0) continue;
    let m = byMat.get(b.mat);
    if (!m) byMat.set(b.mat, (m = { p: [], n: [], uv: [], c: [], idx: [] }));
    const base = m.p.length / 3;
    m.p.push(...b.p.subarray(0, b.nv * 3)); m.n.push(...b.n.subarray(0, b.nv * 3)); m.uv.push(...b.uv.subarray(0, b.nv * 2)); m.c.push(...b.c.subarray(0, b.nv * 4));
    for (let i = 0; i < b.ni; i++) m.idx.push(b.idx[i]! + base);
  }
  for (const [mat, m] of byMat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(m.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(m.c), 4, true));
    const vCount = m.p.length / 3;
    g.setIndex(new THREE.BufferAttribute(vCount <= 65535 ? new Uint16Array(m.idx) : new Uint32Array(m.idx), 1));
    out.push({ mat, geometry: g });
  }
  return out;
}

const _pVel = new THREE.Vector3();
const _bt = { x: 0, y: 0, z: 0 };
const _br = { x: 0, y: 0, z: 0, w: 1 };
const _blv = { x: 0, y: 0, z: 0 };
const _bRayHit = {
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  distance: 0,
  surface: 'concrete' as const,
  collider: null as RAPIER.Collider | null,
};

class Look {
  readonly meshes: THREE.InstancedMesh[] = [];
  // Prop slots stay stable for co-op. Only the dense draw indices change when something breaks.
  private readonly index: Int32Array;
  private readonly slots: Int32Array;
  private activeCount = 0;
  private dirtyMin = Infinity;
  private dirtyMax = -1;
  /** One grey a slot for a kind that burns. Null for the rest. */
  private readonly tones: Float32Array | null;
  constructor(root: THREE.Group, model: Model, wreck: boolean, count: number, material: (m: Mat) => THREE.Material, name: string, shaded: boolean, burns = false) {
    this.tones = burns ? new Float32Array(count).fill(1) : null;
    this.index = new Int32Array(count).fill(-1);
    this.slots = new Int32Array(count);
    const geo = new Geo();
    model(geo, wreck);
    for (const p of meshParts(geo)) {
      const mesh = new THREE.InstancedMesh(p.geometry, material(p.mat), count);
      mesh.name = `breakable:${name}${wreck ? ':wreck' : ''}`;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.count = 0;
      mesh.visible = false;
      mesh.receiveShadow = shaded && !isEmissive(p.mat);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (burns) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      root.add(mesh);
      this.meshes.push(mesh);
    }
  }
  /** How black a slot is, 0 as made. Shown at its next `set`. */
  tone(slot: number, char: number): void {
    if (this.tones) this.tones[slot] = 1 - Math.min(1, char) * 0.93;
  }
  private paint(i: number): void {
    const k = this.tones![this.slots[i]!]!;
    for (const mesh of this.meshes) {
      const c = mesh.instanceColor!;
      if (c.getX(i) === Math.fround(k)) continue;
      c.setXYZ(i, k, k * (0.8 + 0.2 * k), k * (0.7 + 0.3 * k));
      c.needsUpdate = true;
    }
  }
  set(slot: number, m: THREE.Matrix4 | null): void {
    let i = this.index[slot]!;
    if (m) {
      if (i < 0) {
        i = this.activeCount++;
        this.index[slot] = i;
        this.slots[i] = slot;
      }
    } else {
      if (i < 0) return;
      const last = this.slots[--this.activeCount]!;
      this.slots[i] = last;
      this.index[last] = i;
      this.index[slot] = -1;
    }
    for (const mesh of this.meshes) {
      mesh.visible = this.activeCount > 0;
      mesh.count = this.activeCount;
      if (m) mesh.setMatrixAt(i, m);
      else if (i < mesh.count) mesh.instanceMatrix.array.copyWithin(i * 16, mesh.count * 16, mesh.count * 16 + 16);
    }
    if (i >= this.activeCount) return;
    if (this.tones) this.paint(i);
    if (i < this.dirtyMin) this.dirtyMin = i;
    if (i > this.dirtyMax) this.dirtyMax = i;
  }
  flush(): void {
    if (this.dirtyMax < 0) return;
    const offset = this.dirtyMin * 16;
    const count = (this.dirtyMax - this.dirtyMin + 1) * 16;
    for (const mesh of this.meshes) {
      // A culled batch may still have an upload pending from an earlier break.
      const attr = mesh.instanceMatrix;
      const pending = attr.updateRanges[0];
      if (pending) {
        const start = Math.min(offset, pending.start);
        pending.count = Math.max(offset + count, pending.start + pending.count) - start;
        pending.start = start;
      } else attr.addUpdateRange(offset, count);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.dirtyMin = Infinity;
    this.dirtyMax = -1;
  }
  /** Bounds over every slot, so a kind that does not move can be culled as a whole. */
  fit(moves: boolean): void {
    for (const mesh of this.meshes) {
      if (moves) mesh.frustumCulled = false;
      else mesh.computeBoundingSphere();
    }
  }
}

export class Breakables {
  readonly root = new THREE.Group();
  readonly props: Prop[] = [];
  private readonly looks = new Map<BreakKind, { whole: Look; wreck: Look | null }>();
  private readonly byCollider = new Map<number, Prop>();
  private readonly moving: Prop[] = [];
  private unsettled = -1;
  /** Every prop that has left its place this run. */
  private readonly thrown = new Set<Prop>();
  private nextLook = 0;
  private readonly light: Prop[] = [];
  private readonly hear: RadialListener = (c, r, s, band) => this.shove(c, r, s, band);
  private readonly pending: Pending[] = [];
  private readonly burning: Prop[] = [];
  readonly debris: Debris;
  /** Props alight (world/flammable.ts). */
  readonly fires: Burning<Prop>;
  /** Water running out of a cooler's bottle. */
  private readonly spurts: { p: Prop; at: THREE.Vector3; dir: THREE.Vector3; until: number; due: number }[] = [];
  /** The fixed furniture that comes apart. */
  readonly parts: Furniture;
  readonly trees: Trees;
  readonly gates: Gates;
  /** Props standing on a part of it: they go when it does. */
  private readonly resting = new Map<Part, Prop[]>();
  private nav: NavGraph | null = null;
  private attached = false;
  private looksDirty = false;
  private time = 0;
  private nextSpark = 0;
  /** Co-op: the wire (net/world/props.ts). Null solo. */
  net: PropLink | null = null;
  /** Counts for tests and the readout. */
  readonly stats = { broken: 0, booms: 0, chained: 0, dropped: 0 };

  constructor(
    private readonly ctx: Ctx,
    specs: readonly BreakableSpec[],
    private readonly material: (m: Mat) => THREE.Material,
    /** Hurts every world object in a radius: Objects.damageExplosivesInRadius. */
    private readonly onBlast: (center: THREE.Vector3, radius: number, damage: number, source: string) => void,
    furniture?: FurnitureSet,
    lights: readonly BakedLight[] = [],
  ) {
    this.fires = new Burning<Prop>(ctx, {
      box: (p, at, half) => {
        const { half: h, cy } = p.def;
        half.set(h[0] * p.s.x, h[1] * p.s.y, h[2]);
        at.set(0, cy * p.s.y, 0).applyQuaternion(p.q).add(p.p);
        return p.alive;
      },
      char: (p, k) => this.blacken(p, k),
      lit: (p, on) => { if (this.net && !this.net.guest) this.net.broke('b', this.props.indexOf(p), on ? NEWS.lit : NEWS.out); },
      spent: p => { this.blacken(p, 1); this.hurt(p, p.hp, 'burnt'); },
    });
    this.root.name = 'breakables';
    this.root.matrixAutoUpdate = false;
    this.root.updateMatrix();
    this.debris = new Debris(ctx, material, ['plaster', 'glass', 'dirt', 'steelDark', 'concrete', 'plywood']);
    this.parts = new Furniture(ctx, furniture, this.debris, material, lights);
    this.parts.onGone = part => this.unrest(part);
    this.trees = new Trees(ctx, furniture?.trees ?? [], this.parts, this.debris, this, material);
    this.gates = new Gates(ctx, furniture?.gates ?? [], this.parts);
    this.root.add(this.debris.root, this.parts.root, this.trees.root);
    const counts = new Map<BreakKind, number>();
    for (const s of specs) {
      const slot = counts.get(s.kind) ?? 0;
      counts.set(s.kind, slot + 1);
      const def = KINDS[s.kind];
      const q = new THREE.Quaternion().setFromEuler(_e.set(s.flat ? -Math.PI / 2 : 0, s.yaw, 0, 'YXZ'));
      const sc = new THREE.Vector3(s.w ?? 1, s.h ?? 1, 1);
      this.props.push({
        kind: s.kind, def, spec: s, slot, hp: def.hp, alive: true, sparking: false, char: 0, burst: false, holes: 0, burnUntil: 0, collider: null, blocked: false,
        p: new THREE.Vector3(s.x, s.y, s.z), q, s: sc, body: null, still: 0, thrownAt: 0, drop: 0,
      });
    }
    // shortcut: only a furnished map (the Office) shades its props, or its low sun lights them through the walls; the others were lit without.
    const shaded = !!furniture?.parts.length;
    for (const [kind, n] of counts) {
      const def = KINDS[kind];
      const whole = new Look(this.root, MODELS[kind], false, n, material, kind, shaded, !!PROP_FUELS[kind]);
      const wreck = def.wreck ? new Look(this.root, MODELS[kind], true, n, material, kind, shaded) : null;
      this.looks.set(kind, { whole, wreck });
    }
    for (const p of this.props) {
      if (p.def.loose) this.light.push(p);
      this.show(p);
    }
    this.flushLooks();
    // Wrecks start hidden, so their bounds are unknown: they are never culled. Nor is anything whole that can move.
    for (const [kind, l] of this.looks) { l.whole.fit(!!KINDS[kind].loose); l.wreck?.fit(true); }
    if (this.light.length) {
      ctx.physics.radialListeners?.add(this.hear);
      ctx.physics.bandListeners?.add(this.hear);
    }
  }

  private flushLooks(): void {
    if (!this.looksDirty) return;
    this.looksDirty = false;
    for (const l of this.looks.values()) {
      l.whole.flush();
      l.wreck?.flush();
    }
  }

  get count(): number {
    return this.props.length;
  }

  /** Colliders and nav blocks go up after the nav sample, so the floor under a prop stays on the graph. */
  attach(nav: NavGraph | null): void {
    if (this.attached) return;
    this.attached = true;
    this.nav = nav;
    this.parts.attach();
    this.trees.attach(nav);
    for (const p of this.props) {
      this.stand(p);
      const under = p.kind === 'pane' ? null : this.parts.under(p.p);
      if (under) this.resting.set(under, [...(this.resting.get(under) ?? []), p]);
    }
  }

  /** The desk went from under these. A screen slides off after it; a divider comes down in pieces. */
  private unrest(part: Part): void {
    // A table on its side: its keeper says when it is no cover any more, and nothing stands on it.
    if (part.item.oneBox) return;
    if (part.spec.solid && !part.item.thin) this.ctx.events?.emit('world:coverGone', { position: part.c });
    for (const p of this.resting.get(part) ?? []) {
      this.fall(p, _w.set((Math.random() - 0.5) * 1.6, 0.4, (Math.random() - 0.5) * 1.6));
    }
  }

  /** A table goes over: what stood on it flies off with `push`. */
  shed(item: Item, push: THREE.Vector3): void {
    this.parts.shed(item, push);
    for (const part of item.parts) for (const p of this.resting.get(part) ?? []) if (!this.thrown.has(p)) this.fall(p, push.clone());
  }

  /** Knocks the light props `there` says are in the way: chairs under a table that comes down. */
  sweep(there: (at: THREE.Vector3) => boolean, push: THREE.Vector3): void {
    if (this.net?.guest) return;
    for (const p of this.light) if (p.alive && !p.body && there(p.p)) this.knock(p, push);
  }

  /** A chair, a plant or a monitor: nothing that would hold anything up. */
  isLight(collider: RAPIER.Collider): boolean {
    return this.byCollider.get(collider.handle)?.def.loose === true;
  }

  /** Every prop, for what holds it up (world/carriers.ts): it falls and breaks when the floor or wall under it goes. */
  carried(): Carried[] {
    return [...this.props.map(p => ({ point: p.p.clone(), fall: () => this.fall(p) })), ...this.parts.carried()];
  }

  /** Everything in this box is gone without a trace or a sound: the floor it stood on is falling out of sight behind dust. */
  clearOut(box: THREE.Box3): void {
    if (this.net?.guest) return;
    for (const p of this.props) {
      if (p.swept || !box.containsPoint(p.p)) continue;
      p.swept = true;
      if (p.body) this.settle(p);
      this.unstand(p, true);
      p.alive = false;
      p.hp = 0;
      this.fires.forget(p);
      this.dryUp(p);
      p.pierced?.dispose();
      p.pierced = undefined;
      this.show(p);
    }
    this.parts.clearOut(box);
  }

  /** A piece of the building went in this box. */
  drop(box: THREE.Box3): void {
    this.unsettled = this.time + UNREST;
    this.parts.drop(box);
  }

  /** The same for thrown and fallen props as `Furniture.recheck`: nothing stays up on a floor that has gone since. */
  private recheck(): void {
    for (const p of this.props) {
      if (this.moving.length >= BreakTuning.chairs) return;
      if (p.body || (!p.alive && (!p.def.wreck || p.kind === 'cooler')) || !this.thrown.has(p)) continue;
      const { half, cy } = p.def;
      _v.set(0, cy, 0).applyQuaternion(p.q).add(p.p);
      let h = 0;
      for (let i = 0; i < 3; i++) h += Math.abs(_h.set(0, 0, 0).setComponent(i, half[i]!).applyQuaternion(p.q).y);
      if (!this.ctx.physics.raycast(_v, _w.set(0, -1, 0), h + 0.3, CG.World, c => c !== p.collider)) this.knock(p, _w.set(0, -0.4, 0));
    }
  }

  /** Nothing holds it: it drops as it is, standing or wrecked, and smashes where it lands. Glass and thin panels just go. */
  private fall(p: Prop, vel: THREE.Vector3 = _w.set(0, -0.4, 0)): void {
    if (p.body || this.net?.guest || (!p.alive && (!p.def.wreck || p.kind === 'cooler'))) return;
    if (p.kind === 'pane' || p.kind === 'divider') return this.hurt(p, p.hp, 'collapse');
    this.unstand(p, true);
    this.knock(p, vel);
  }

  private show(p: Prop): void {
    this.looksDirty = true;
    const l = this.looks.get(p.kind)!;
    _m.compose(p.p, p.q, p.s);
    l.whole.tone(p.slot, p.char);
    l.whole.set(p.slot, p.alive && !p.pierced && !p.burst ? _m : null);
    // A cooler stands on without its bottle, and once the cabinet has gone too there is nothing left standing.
    l.wreck?.set(p.slot, p.swept ? null : p.kind === 'cooler' ? (p.alive && p.burst ? _m : null) : p.alive ? null : _m);
  }

  /** The prop's collider where it stands now, and its nav block. */
  private stand(p: Prop): void {
    const d = p.def;
    _h.set(d.half[0] * p.s.x, d.half[1] * p.s.y, d.half[2]);
    _v.set(0, d.cy * p.s.y, 0).applyQuaternion(p.q).add(p.p);
    p.collider = this.ctx.physics.addStaticBox(_v, _h, p.q, d.surface);
    this.byCollider.set(p.collider.handle, p);
    if (d.blocks && !p.blocked && this.nav) {
      const ux = Math.cos(p.spec.yaw), uz = -Math.sin(p.spec.yaw);
      const flat = p.spec.flat === true;
      // A pane in a wall blocks the cells either side of its line; anything else its footprint and a margin.
      const depth = p.kind === 'pane' ? 0.75 : _h.z + 0.4;
      if (!flat) this.nav.setBlocked(_v.x, _v.z, p.p.y - (p.kind === 'pane' ? _h.y : 0), ux, uz, _h.x + 0.3, depth, true);
      p.blocked = !flat;
    }
  }

  private unstand(p: Prop, clearNav: boolean): void {
    if (p.collider) {
      this.byCollider.delete(p.collider.handle);
      this.ctx.physics.world.removeCollider(p.collider, false);
      p.collider = null;
    }
    if (clearNav && p.blocked && this.nav) {
      const d = p.def;
      _h.set(d.half[0] * p.s.x, d.half[1] * p.s.y, d.half[2]);
      _v.set(0, d.cy * p.s.y, 0).applyQuaternion(p.q).add(p.p);
      const depth = p.kind === 'pane' ? 0.75 : _h.z + 0.4;
      this.nav.setBlocked(_v.x, _v.z, p.p.y - (p.kind === 'pane' ? _h.y : 0), Math.cos(p.spec.yaw), -Math.sin(p.spec.yaw), _h.x + 0.3, depth, false);
      p.blocked = false;
    }
  }

  isProp(collider: RAPIER.Collider | null): boolean {
    return !!collider && (this.byCollider.has(collider.handle) || this.parts.owns(collider));
  }

  finishAt(collider: RAPIER.Collider, at: THREE.Vector3): ImpactSurface | null {
    const p = this.byCollider.get(collider.handle);
    return p ? FINISHES[p.spec.kind] ?? null : this.parts.impactAt(collider, at);
  }

  /** True when `collider` belongs to an intact glass breakable (window pane, skylight, glass partition). */
  isGlass(collider: RAPIER.Collider | null): boolean {
    if (!collider) return false;
    const p = this.byCollider.get(collider.handle);
    return !!p && p.alive && p.def.surface === 'glass';
  }

  /** Shatters every intact glass pane whose oriented box comes within `radius` of `center`. */
  shatterGlassInRadius(center: THREE.Vector3, radius: number, source: string): number {
    if (radius <= 0) return 0;
    const r2 = radius * radius;
    let broken = 0;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i]!;
      if (!p.alive || p.def.surface !== 'glass') continue;
      const hx = p.def.half[0] * p.s.x;
      const hy = p.def.half[1] * p.s.y;
      const hz = p.def.half[2];
      // Transform `center - p.p` into the pane's local frame (p.q^-1) and measure exact distance to the pane OBB.
      _v.subVectors(center, p.p);
      _w.set(0, p.def.cy * p.s.y, 0).applyQuaternion(p.q);
      _v.sub(_w);
      _v.applyQuaternion(_qInv.copy(p.q).invert());
      const dx = Math.max(0, Math.abs(_v.x) - hx);
      const dy = Math.max(0, Math.abs(_v.y) - hy);
      const dz = Math.max(0, Math.abs(_v.z) - hz);
      if (dx * dx + dy * dy + dz * dz <= r2) {
        if (this.net?.guest) this.net.hit('b', i, p.hp + 10, source);
        this.hurt(p, p.hp + 10, source, center);
        broken++;
      }
    }
    return broken;
  }

  /** A round, a blade or a flame on one prop. True if it was one. */
  hit(collider: RAPIER.Collider | null, amount: number, source: string, at?: THREE.Vector3): boolean {
    const p = collider ? this.byCollider.get(collider.handle) : undefined;
    if (!p) return this.trees.hit(collider, amount, source, at) || this.parts.hit(collider, amount, source, at);
    // Co-op guest: the host is told, and decides. What this hit breaks here is broken at once, as a guess.
    if (this.net?.guest) this.net.hit('b', this.props.indexOf(p), amount, source, p.kind === 'pane' || p.kind === 'cooler' ? at : undefined);
    this.strike(p, amount, source, this.ctx.player?.position, at);
    return true;
  }

  /** Co-op host: a guest's hit on prop `id`, from where that guest stands. */
  hitById(id: number, amount: number, source: string, from: THREE.Vector3, at?: THREE.Vector3): void {
    const p = this.props[id];
    if (p?.alive) this.strike(p, amount, source, from, at);
  }

  glassHoles(): GlassUpdate[] {
    const holes: GlassUpdate[] = [];
    this.props.forEach((p, id) => { if (p.pierced) holes.push([id, p.pierced.mark]); });
    return holes;
  }

  adoptHole(id: number, mark: GlassMark | undefined, live: boolean): void {
    const p = this.props[id];
    if (!p?.alive || p.kind !== 'pane' || !p.collider) return;
    const half = new THREE.Vector3(p.s.x / 2, p.s.y / 2, 0.02);
    if (mark && !fitsPane(half, mark)) return;
    if (p.pierced && mark?.every((value, i) => value === p.pierced!.mark[i])) return;
    p.pierced?.dispose();
    if (mark) {
      p.pierced = new PiercedGlass(this.ctx, p.collider, this.root, this.material('glass'), p.p, p.q, half, mark, live);
    } else {
      p.pierced = undefined;
      p.collider.setShape(new this.ctx.physics.R.Cuboid(half.x, half.y, half.z));
    }
    this.show(p);
  }

  /** A run sends a chair skidding. Only a committed slide or dash smashes fragile furnishings. */
  bump(collider: RAPIER.Collider | null, velocity: THREE.Vector3, rush: boolean): boolean {
    const p = collider && this.byCollider.get(collider.handle);
    if (!p?.alive || !p.collider) return false;
    if (p.kind !== 'chair' && !(rush && (p.kind === 'plant' || p.kind === 'monitor'))) return false;
    const speed = Math.hypot(velocity.x, velocity.z);
    if (!(speed >= 5)) return false;
    if (this.net?.guest) {
      const id = this.props.indexOf(p);
      if (!this.net.requestBump(id, velocity, rush)) return false;
      if (p.kind === 'chair') this.net.guessed('chair', id);
    }
    if (p.kind === 'chair') {
      const kick = Math.min(12, speed * (rush ? 0.82 : 0.52));
      _w.set(velocity.x, 0, velocity.z).multiplyScalar(kick / speed).setY(kick * (rush ? 0.38 : 0.18));
      this.knock(p, _w);
      return true;
    }
    this.hurt(p, p.hp, 'player_rush');
    return true;
  }

  private strike(p: Prop, amount: number, source: string, from: THREE.Vector3 | undefined, at?: THREE.Vector3): void {
    if (p.kind === 'pane' && p.collider && !p.pierced && at && p.hp === p.def.hp && amount >= p.hp) {
      const mark = punctureAt(p.p, p.q, _h.set(p.s.x / 2, p.s.y / 2, 0.02), at, amount, source);
      if (mark) {
        const id = this.props.indexOf(p);
        this.adoptHole(id, mark, true);
        if (this.net?.guest) this.net.guessed('b', id);
        else this.net?.pierced?.(id, mark);
        return;
      }
    }
    // Hits from a distance wait for the host's throw (`knockById`).
    if (p.kind === 'chair' && !this.net?.guest) {
      // Away from whoever is shooting: the player, near enough for anyone else.
      _w.subVectors(p.p, from ?? p.p).setY(0);
      if (_w.lengthSq() < 1e-4) _w.set(0, 0, 1);
      _w.normalize().multiplyScalar(Math.min(9, 2 + amount * 0.18)).setY(1.5 + Math.min(4, amount * 0.06));
      this.knock(p, _w);
    }
    const fuel = PROP_FUELS[p.kind];
    if (fuel && classifyDamageSource(source) === 'fire') {
      this.fires.heat(p, fuel, amount * 0.05);
      amount *= BreakTuning.flame;
    }
    if (p.kind === 'cooler') return this.strikeCooler(p, amount, source, from, at);
    this.hurt(p, amount, source, at);
  }

  /** Blacker, on every mesh it has. */
  private blacken(p: Prop, k: number): void {
    p.char = Math.max(p.char, k);
    this.show(p);
  }

  /**
   * A water cooler. Above the cabinet it is the bottle that is hit: a pistol or a rifle round holes it and it spurts from there, until
   * a few of them, or anything bigger, burst it. Below, the cabinet takes the hits until it comes apart, bottle and all.
   */
  private strikeCooler(p: Prop, amount: number, source: string, from: THREE.Vector3 | undefined, at?: THREE.Vector3): void {
    const high = at ? _w.copy(at).sub(p.p).applyQuaternion(_qInv.copy(p.q).invert()).y > BreakTuning.bottle : false;
    if (!high || p.burst) return this.hurt(p, amount, source, at);
    const small = classifyDamageSource(source) === 'small_arms' && amount < 90;
    _kick.subVectors(at!, from ?? at!).setY(0);
    if (_kick.lengthSq() < 1e-4) _kick.set(0, 0, 1);
    _kick.normalize();
    if (!small || ++p.holes > BreakTuning.holes) return this.burstBottle(p, _kick.multiplyScalar(small ? 1.4 : 3.2));
    // Out of the side it was hit on.
    this.spurts.push({ p, at: at!.clone().addScaledVector(_kick, -0.02), dir: _kick.clone().negate().setY(0.12).normalize(), until: this.time + BreakTuning.runs, due: 0 });
    this.ctx.audio.play('water_burst', { position: at!, volume: 0.35, pitch: 1.6, pitchJitter: 0.1 });
    if (this.net?.guest) return;
    // One that has run dry is empty: the next round only cracks it.
    if (p.holes === 1) this.ctx.world?.objects?.wet?.add('splash', at!, 0.9, BreakTuning.runs, at!.x - _kick.x * 0.6, at!.z - _kick.z * 0.6);
  }

  /** All of it at once. The cabinet stands there with the neck in it. */
  private burstBottle(p: Prop, push: THREE.Vector3): void {
    if (p.burst) return;
    p.burst = true;
    this.dryUp(p);
    const { fx, audio } = this.ctx, c = _v.set(0, 1.14, 0).applyQuaternion(p.q).add(p.p).clone(), way = push.clone();
    fx.splash?.(c, way, 19);
    audio.play('water_burst', { position: c, pitchJitter: 0.08 });
    this.ctx.world?.objects?.wet?.add('splash', c, 2.3, 1.4);
    // The bottle in curved blue shards, and its cap.
    this.pieces('glass', c, 7, 0.085, [0.62, 0.82, 1], 3.6 + way.length() * 0.6);
    this.pieces('plaster', c, 1, 0.04, [0.16, 0.32, 0.7], 3);
    this.show(p);
    if (this.net && !this.net.guest) this.net.broke('b', this.props.indexOf(p), NEWS.bottle);
  }

  private dryUp(p: Prop): void {
    for (let i = this.spurts.length - 1; i >= 0; i--) if (this.spurts[i]!.p === p) this.spurts.splice(i, 1);
  }

  /** What runs out of holed bottles: hard at first, then a dribble. */
  private spurt(dt: number): void {
    for (let i = this.spurts.length - 1; i >= 0; i--) {
      const s = this.spurts[i]!, left = (s.until - this.time) / BreakTuning.runs;
      if (left <= 0 || !s.p.alive || s.p.burst) { this.spurts.splice(i, 1); continue; }
      s.due += dt * (40 + 120 * left);
      const n = Math.floor(s.due);
      s.due -= n;
      this.ctx.fx.water?.(s.at, s.dir, n, 0.7 + 2.5 * left);
    }
  }

  /** The nearest extinguisher still on its hook within `reach` metres of a man on this floor, or -1. */
  extinguisherNear(at: THREE.Vector3, reach: number, taken?: (id: number) => boolean): number {
    let best = -1, least = reach * reach;
    this.props.forEach((p, id) => {
      if (p.kind !== 'extinguisher' || !p.alive || p.body || Math.abs(p.p.y - at.y - 1) > 1.2 || taken?.(id)) return;
      const d = (p.p.x - at.x) ** 2 + (p.p.z - at.z) ** 2;
      if (d < least) { least = d; best = id; }
    });
    return best;
  }

  /** A man takes an extinguisher off the wall. False if somebody shot it first. */
  take(id: number): boolean {
    const p = this.props[id];
    if (!p?.alive || p.kind !== 'extinguisher') return false;
    p.alive = false;
    p.hp = 0;
    if (p.body) this.settle(p);
    this.unstand(p, true);
    this.show(p);
    this.ctx.audio.play('metal_clang', { position: p.p, volume: 0.4, pitch: 1.6 });
    if (this.net && !this.net.guest) this.net.broke('b', id, NEWS.taken);
    return true;
  }

  /**
   * A blast: every prop in reach takes its share. A wall between them takes most of it, so a gas main outside does not set off the
   * server room through the wall.
   */
  blast(center: THREE.Vector3, radius: number, amount: number, source: string): void {
    for (const p of this.props) {
      if (!p.alive) continue;
      const d2 = p.p.distanceToSquared(center);
      if (d2 > (radius + 0.4) ** 2) continue;
      const d = Math.sqrt(d2) - 0.4;
      const share = this.behindWall(p, center) ? BreakTuning.throughWall : 1;
      this.hurt(p, amount * (1 - (Math.max(0, d) / radius) * 0.6) * p.def.blast * share, source, center);
    }
    const open = (at: THREE.Vector3): boolean => !this.walled(at, center);
    this.parts.blast(center, radius, amount, open, BreakTuning.throughWall);
    this.trees.blast(center, radius, amount, source, open, BreakTuning.throughWall);
  }

  /**
   * Radiant heat from world fire: cooks off gas lines, generators, server racks, copiers, vending machines,
   * and chars/shatters dividers, plants, and panes.
   */
  addThermalHeat(center: THREE.Vector3, radius: number, energy: number): void {
    if (this.net?.guest || energy <= 0 || radius <= 0) return;
    this.trees.heat(center, radius, energy);
    this.parts.heat(center, radius, energy);
    const r2 = (radius + 0.6) * (radius + 0.6);
    for (const p of this.props) {
      if (!p.alive) continue;
      const dx = p.p.x - center.x, dy = (p.p.y + p.def.cy * 0.5) - center.y, dz = p.p.z - center.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2) continue;
      const falloff = Math.max(0.15, 1 - Math.sqrt(d2) / (radius + 0.6));
      const fuel = PROP_FUELS[p.kind];
      if (fuel) { this.fires.heat(p, fuel, energy * falloff * falloff); continue; }
      let mul = 0;
      switch (p.kind) {
        case 'gasline':
        case 'gaspost':
        case 'generator':
          mul = 20;
          break;
        case 'copier':
        case 'rack':
        case 'vending':
        case 'microwave':
          mul = 13;
          break;
        case 'pane':
          mul = 7;
          break;
        case 'extinguisher':
        case 'cooler':
          mul = 4;
          break;
        default:
          continue;
      }
      this.hurt(p, energy * mul * falloff, 'world_fire');
    }
  }

  /** True if something solid that is not this prop stands between it and `from`. */
  private behindWall(p: Prop, from: THREE.Vector3): boolean {
    return this.walled(_v.set(0, p.def.cy * p.s.y, 0).applyQuaternion(p.q).add(p.p), from);
  }

  private walled(at: THREE.Vector3, from: THREE.Vector3): boolean {
    _w.subVectors(at, from);
    const lenSq = _w.lengthSq();
    if (lenSq < 0.25) return false;
    const len = Math.sqrt(lenSq);
    _w.multiplyScalar(1 / len);
    if (!this.ctx.physics.raycastInto(from, _w, len - 0.3, CG.World, _bRayHit) || !_bRayHit.collider) return false;
    // Another prop in the way still counts as open air: a row of racks goes off down the row.
    return !this.isProp(_bRayHit.collider) && !this.trees.owns(_bRayHit.collider);
  }

  /** Physics.radialImpulse's listener: light props at rest in a blast are thrown out of it. */
  private shove(center: THREE.Vector3, radius: number, strength: number, band?: RadialBand): void {
    if (strength <= 0 || radius <= 0 || this.net?.guest) return;
    const r2 = radius * radius;
    for (const p of this.light) {
      if (!p.alive || p.body) continue;
      const d2 = p.p.distanceToSquared(center);
      if (d2 > r2) continue;
      const d = Math.sqrt(d2);
      // A travelling wave (Physics.radialBand) knocks a chair over when its front gets there.
      if (band && (d < band.inner || d >= band.outer)) continue;
      const speed = Math.min(14 * (band?.top ?? 1), strength * 0.12 * (1 - d / radius));
      if (speed < 1) continue;
      _w.subVectors(p.p, center).setY(0).normalize().multiplyScalar(speed);
      _w.y = speed * 0.6;
      this.knock(p, _w);
    }
  }

  private hurt(p: Prop, amount: number, source: string, at?: THREE.Vector3): void {
    if (!p.alive || amount <= 0) return;
    p.hp -= amount;
    const d = p.def;
    if (p.hp > 0) {
      if (d.sparkAt && !p.sparking && p.hp < d.hp * d.sparkAt) {
        p.sparking = true;
        p.burnUntil = this.time + 30;
        this.burning.push(p);
        this.sparks(p, 14);
        this.ctx.audio.play('electric_zap', { position: _v.copy(p.p).setY(p.p.y + d.cy), volume: 0.7 });
      }
      return;
    }
    if (this.net?.guest) this.net.guessed('b', this.props.indexOf(p));
    this.breakProp(p, source, at);
  }

  private breakProp(p: Prop, source: string, at?: THREE.Vector3): void {
    const { ctx } = this;
    const d = p.def;
    p.alive = false;
    p.hp = 0;
    this.stats.broken++;
    if (p.body) this.settle(p);
    if (d.loose && d.wreck) this.ground(p);
    // One that fell leaves nothing in the way.
    const fell = source === 'collapse';
    if (!d.keep || fell) this.unstand(p, true);
    if (d.blocks && !d.keep && p.kind !== 'pane') this.ctx.events?.emit('world:coverGone', { position: p.p });
    this.fires.forget(p);
    this.dryUp(p);
    this.show(p);
    const c = _v.set(0, d.cy * p.s.y, 0).applyQuaternion(p.q).add(p.p).clone();
    ctx.audio.play(d.sound, { position: c, pitch: d.pitch, pitchJitter: 0.08 });
    if (p.kind === 'pane') ctx.events?.emit?.('world:glassBreak', { position: c });
    if (p.kind === 'cooler' && !p.burst) { p.alive = true; this.burstBottle(p, _w.set(0, 0, 0)); p.alive = false; this.show(p); }
    this.shatter(p, c, at);
    p.pierced?.dispose();
    p.pierced = undefined;
    if (d.boom && !fell) this.boom(p, c, d.boom, source);
    if (d.boom?.fire || p.kind === 'monitor') {
      p.burnUntil = this.time + (p.kind === 'rack' ? BreakTuning.burn : p.kind === 'monitor' ? 3 : 8);
      if (!this.burning.includes(p)) this.burning.push(p);
    }
    if (this.net && !this.net.guest) this.net.broke('b', this.props.indexOf(p), source);
  }

  /** A wreck lies on something, the right way up, wherever the thing was when it broke. */
  private ground(p: Prop, deep = 20): void {
    const yaw = _e.setFromQuaternion(p.q, 'YXZ').y;
    _v.copy(p.p).setY(p.p.y + 0.3);
    // A table on its side is no floor: what smashed against it lies at its foot.
    const under = this.ctx.physics.raycast?.(_v, _h.set(0, -1, 0), deep, CG.World, c => !this.parts.tipped(c));
    if (under) p.p.y = under.point.y;
    p.q.setFromEuler(_e.set(0, yaw, 0, 'YXZ'));
  }

  // ---- co-op: the host's word, applied on a guest (net/world/props.ts) ------------------------------------------

  /** Guest: the host says prop `id` broke. It breaks here with the same pieces, unless this game's own hit already broke it. */
  breakById(id: number, source: string): void {
    const p = this.props[id], fuel = p && PROP_FUELS[p.kind];
    if (!p?.alive) return;
    if (source === NEWS.lit) { if (fuel) this.fires.ignite(p, fuel, p.char); }
    else if (source === NEWS.out) this.fires.out(p, true);
    else if (source === NEWS.bottle) { if (p.kind === 'cooler') this.burstBottle(p, _w.set(0, 0, 0)); }
    else if (source === NEWS.taken) this.take(id);
    else this.breakProp(p, source);
  }

  /** Guest: the host threw prop `id`, or it fell. */
  knockById(id: number, velocity: THREE.Vector3): void {
    const p = this.props[id];
    if (p) this.knock(p, velocity);
  }

  /** Guest: the host's chair `id` came to rest here. */
  restById(id: number, at: THREE.Vector3, q: THREE.Quaternion): void {
    const p = this.props[id];
    if (!p) return;
    if (p.body) {
      this.ctx.physics.world.removeRigidBody(p.body);
      p.body = null;
      const i = this.moving.indexOf(p);
      if (i >= 0) this.moving.splice(i, 1);
    } else this.unstand(p, false);
    p.p.copy(at);
    p.q.copy(q);
    this.show(p);
    if (p.alive && this.attached) this.stand(p);
  }

  /** Host: what a guest arriving now must be told: which props are broken, and where the moved chairs lie. */
  state(): PropState {
    const out: PropState = { dead: [], chairs: [], moving: [], parts: this.parts.state() };
    this.props.forEach((p, id) => {
      if (p.alive && p.burst) out.parts!.push(BOTTLES + id);
      if (!p.alive) out.dead.push(id);
      else if (p.body) out.moving!.push(id);
      else if (p.def.loose && (Math.abs(p.p.x - p.spec.x) > 0.01 || Math.abs(p.p.y - p.spec.y) > 0.01 || Math.abs(p.p.z - p.spec.z) > 0.01)) {
        out.chairs.push([id, p.p.toArray().map(n => Math.round(n * 1000) / 1000), p.q.toArray().map(n => Math.round(n * 10000) / 10000)]);
      }
    });
    return out;
  }

  /**
   * Guest: the props as the host has them, without a sound: a late guest walks into a room already wrecked, and a guess the host
   * never confirmed is put right (a prop this game broke that still stands on the host stands again).
   */
  adopt(state: PropState, holes: ReadonlyMap<number | string, GlassMark> = new Map()): void {
    const parts = state.parts ?? [], dry = new Set(parts.filter(c => c >= BOTTLES).map(c => c - BOTTLES));
    this.parts.adopt(parts.filter(c => c < BOTTLES));
    this.props.forEach((p, id) => { if (p.kind === 'cooler' && p.burst !== dry.has(id)) { p.burst = dry.has(id); this.dryUp(p); this.show(p); } });
    const dead = new Set(state.dead);
    this.props.forEach((p, id) => {
      if (p.pierced && (dead.has(id) || !holes.has(id))) this.adoptHole(id, undefined, false);
      if (dead.has(id) === !p.alive) return;
      if (p.alive) {
        p.alive = false;
        p.hp = 0;
        if (p.body) this.settle(p);
        if (!p.def.keep) this.unstand(p, true);
      } else {
        p.alive = true; p.swept = false;
        p.hp = p.def.hp;
        p.sparking = false;
        p.burnUntil = 0;
        if (!p.collider && this.attached) this.stand(p);
      }
      this.show(p);
    });
    // A rejected chair prediction has no entry in the sparse list of moved chairs.
    // Restore its original collider unless the host is still simulating the throw.
    const moved = new Set(state.moving);
    for (const [id, at, q] of state.chairs) {
      moved.add(id);
      this.restById(id, _v.fromArray(at), _q.fromArray(q));
    }
    this.props.forEach((p, id) => {
      if (!p.def.loose || !p.alive || moved.has(id)) return;
      const { x, y, z, yaw } = p.spec;
      _v.set(x, y, z);
      if (p.body || p.p.distanceToSquared(_v) > 0.0001) {
        this.restById(id, _v, _q.setFromEuler(_e.set(0, yaw, 0, 'YXZ')));
      }
    });
    this.flushLooks();
  }

  /** What each kind throws when it goes. */
  private shatter(p: Prop, c: THREE.Vector3, at?: THREE.Vector3): void {
    const fx = this.ctx.fx;
    this.sooty = 1 - p.char * 0.93;
    if (p.char > 0.6) { fx.ashFlakes?.(c, 0.7, 0.8); fx.smokeWisp?.(c, 1.4, 0.8); }
    switch (p.kind) {
      case 'carton':
        fx.chips(c, 0xc6985f, 16);
        this.pieces('plaster', c, 6, 0.105, [0.8, 0.57, 0.35], 3);
        break;
      case 'fieldCase':
        this.piece('steelDark', c, p.q, _h.set(0.49, 0.045, 0.32), 4, [0.58, 0.64, 0.52]);
        this.pieces('steelDark', c, 6, 0.14, [0.5, 0.54, 0.44], 4);
        break;
      case 'meal':
        fx.chips(c, 0xc48042, 12);
        this.pieces('plaster', c, 4, 0.046, BEIGE, 3);
        this.piece('steelDark', c, p.q, _h.set(0.21, 0.012, 0.155), 3, [0.8, 0.83, 0.82]);
        break;
      case 'monitor':
        this.sparks(p, 16);
        this.pieces('glass', c, 4, 0.06, [1, 1, 1], 3);
        this.pieces('plaster', c, 3, 0.07, PLASTIC, 3);
        break;
      case 'chair':
        this.pieces('plaster', c, 4, 0.14, PLASTIC, 4);
        this.pieces('steelDark', c, 3, 0.1, [0.5, 0.5, 0.5], 4);
        break;
      case 'plant':
        fx.chips(c, 0x4a3424, 26);
        fx.impact(c, UP, 'dirt', 1.2);
        this.pieces('plaster', c, 5, 0.08, [0.66, 0.34, 0.2], 4);
        this.pieces('dirt', c, 4, 0.07, [0.5, 0.4, 0.3], 3);
        break;
      case 'divider': {
        const w = p.s.x, h = p.s.y;
        const along = _w.set(1, 0, 0).applyQuaternion(p.q);
        const parts = Math.max(1, Math.round(w / 0.8));
        for (let i = 0; i < parts; i++) {
          const at = c.clone().addScaledVector(along, ((i + 0.5) / parts - 0.5) * w);
          this.piece('plaster', at, p.q, _h.set(w / parts / 2 - 0.02, h / 2, 0.03), 3, [0.36, 0.42, 0.5]);
        }
        break;
      }
      case 'pane': {
        const area = p.s.x * p.s.y;
        _h.set(p.s.x * 0.5, p.s.y * 0.5, 0.012);
        if (p.pierced) fx.glassBreak?.(c, p.q, _h, at, p.pierced.remaining);
        else fx.glassBreak?.(c, p.q, _h, at);
        // The large shards tumble and can be kicked again. Start on the pane, even on skylights.
        const local = _kick.subVectors(at ?? c, c).applyQuaternion(_qInv.copy(p.q).invert());
        const through = local.z > 0 ? -1 : 1;
        const n = Math.min(7, Math.ceil(area * 2));
        const size = Math.min(0.17, 0.06 + area * 0.02);
        for (let i = 0; i < n; i++) {
          _w.set(((i + 0.5) / n - 0.5) * p.s.x * 0.85, (Math.random() - 0.5) * p.s.y * 0.84, 0);
          _pVel.subVectors(_w, local).setZ(0);
          const force = 1 / (1 + _pVel.length());
          _pVel.normalize().multiplyScalar(2.4 * force);
          _pVel.z = through * (i % 4 === 3 ? -1 : 1) * (1 + force * 4) * (0.5 + Math.random());
          _pVel.applyQuaternion(p.q);
          _pVel.y += Math.random() * 0.9;
          _w.applyQuaternion(p.q).add(c);
          _h.set(size * (0.42 + Math.random() * 0.52), size * (0.78 + Math.random() * 0.64), 0.012);
          _q.setFromEuler(_e.set(0, 0, Math.random() * 6.283)).premultiply(p.q);
          this.debris.throw('glass', _w, _q, _h, _pVel, 13, 1.65);
        }
        break;
      }
      case 'cooler':
        // The cabinet folds where it stood: front, sides, back and top, the tap block, the drip tray and its little pump.
        for (const [x, y, z, hx, hy, hz, yaw, tone] of CABINET) {
          _w.set(x, y, z).applyQuaternion(p.q).add(p.p);
          _q.setFromAxisAngle(UP, yaw).premultiply(p.q);
          _pVel.set(x, 0, z).applyQuaternion(p.q).normalize().multiplyScalar(1 + Math.random() * 1.1).setY(0.3 + Math.random() * 1.1);
          this.debris.throw(hy < 0.03 || tone < 0.3 ? 'steelDark' : 'plaster', _w, _q, _h.set(hx, hy, hz), _pVel, 12, [lin(tone), lin(tone), lin(tone * 1.02)]);
        }
        fx.splash?.(_w.copy(c).setY(p.p.y + 0.6), _kick.set(0, 0, 0), 4);
        break;
      case 'extinguisher':
        // A white cloud that hangs: cover for a few seconds, from whoever shot it, and snuffs nearby fire.
        for (let i = 0; i < 6; i++) {
          _w.set((Math.random() - 0.5) * 3, 0.2 + Math.random() * 1.2, (Math.random() - 0.5) * 3).add(c);
          fx.smoke(_w, 0xeef2f4, 2.6 + Math.random(), 6 + Math.random() * 2);
        }
        this.pieces('plaster', c, 3, 0.07, [0.7, 0.08, 0.08], 6);
        // What burns inside the cloud goes out now, and nothing catches in there while it hangs.
        this.ctx.audio.play('elite_extinguisher', { position: c, volume: 0.9, pitch: 0.85 });
        this.ctx.world?.objects?.wet?.add('foam', c, WaterTuning.cloud, WaterTuning.cloudFor);
        this.ctx.world?.objects?.fire?.extinguishRadius(c, WaterTuning.cloud);
        break;
      case 'copier':
        fx.chips(c, 0xf4f4ee, 50);
        fx.smoke(c, 0x4a4e54, 2.2, 3);
        this.pieces('plaster', c.clone().setY(c.y + 0.6), 10, 0.12, [0.95, 0.95, 0.92], 6, 0.3, 0.02);
        break;
      case 'vending':
        fx.chips(c, 0xc02020, 30);
        this.pieces('plaster', c, 10, 0.06, [0.8, 0.12, 0.1], 7);
        this.pieces('glass', c, 4, 0.1, [1, 1, 1], 5);
        break;
      case 'rack':
        this.sparks(p, 30);
        this.pieces('steelDark', c, 5, 0.12, [0.3, 0.3, 0.32], 6);
        break;
      case 'generator':
        this.pieces('steelDark', c, 8, 0.2, [0.5, 0.46, 0.1], 9);
        break;
      case 'gasline':
      case 'gaspost':
        this.pieces('steelDark', c, 4, 0.08, [0.8, 0.7, 0.1], 7);
        break;
      case 'microwave':
        this.sparks(p, 20);
        this.pieces('glass', c, 3, 0.06, [1, 1, 1], 4);
        break;
    }
  }

  private boom(p: Prop, c: THREE.Vector3, b: Boom, source: string): void {
    const { fx, render, audio, camera, events, player } = this.ctx;
    this.stats.booms++;
    if (b.fire) {
      fx.explosion(c, { radius: b.radius, kind: 'barrel', scale: b.scale });
      render.lights.flash(c, 0xff8a30, b.flash, b.radius * 2.4, 0.3 + b.scale * 0.15);
      if (!this.net?.guest) {
        this.ctx.world?.objects?.fire?.spillFuel(p.p, UP, Math.min(1.6, b.radius * 0.35), 'oil', 0.6);
      }
    } else {
      fx.ring(c, UP, 0xdfeeff, b.radius * 1.2);
    }
    audio.play(b.sound, { position: c });
    if (player?.position instanceof THREE.Vector3) {
      const d = player.position.distanceTo(c);
      camera.addTrauma(Math.max(0, 1 - d / (b.radius * 4)) * Math.min(0.9, 0.2 + b.scale * 0.4));
    }
    const kind = b.scale > 1.8 ? 'tank' : 'barrel';
    // Co-op guest: the host's copy of this prop hurt the enemies and sets off its neighbours. Here it is drawn, and felt.
    if (this.net?.guest) return this.net.feel(c, b.radius, b.damage, kind, source);
    // Combat hurts the enemies and the player and throws bodies, chairs and debris from this.
    events.emit('world:explosion', { position: c, radius: b.radius, damage: b.damage, kind, source });
    // The other world objects in reach go a beat later, so a row ripples.
    if (this.pending.length >= BreakTuning.chain) { this.pending.shift(); this.stats.dropped++; }
    this.pending.push({ at: this.time + BreakTuning.chainDelay, c, radius: b.radius, damage: b.damage, source, owner: this.net?.owner() ?? null });
  }

  private sparks(p: Prop, count: number): void {
    _v.set(0, p.def.cy * p.s.y * 1.4, 0).applyQuaternion(p.q).add(p.p);
    _w.set(0, 0.4, 1).applyQuaternion(p.q).normalize();
    this.ctx.fx.sparks(_v, _w, count, 0xbfe8ff);
  }

  private pieces(mat: DebrisMat, c: THREE.Vector3, n: number, size: number, tint: Rgb, speed: number, spreadX = 0.2, spreadY = 0.2): void {
    for (let i = 0; i < n; i++) {
      _w.set((Math.random() - 0.5) * spreadX * 2, (Math.random() - 0.5) * spreadY * 2, (Math.random() - 0.5) * 0.4).add(c);
      _q.setFromEuler(_e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3));
      _h.set(size * (0.6 + Math.random() * 0.8), size * (0.3 + Math.random() * 0.5), size * (0.6 + Math.random() * 0.8));
      this.piece(mat, _w, _q, _h, speed, tint);
    }
  }

  private piece(mat: DebrisMat, at: THREE.Vector3, q: THREE.Quaternion, half: THREE.Vector3, speed: number, tint: Rgb): void {
    _pVel.set((Math.random() - 0.5) * 2, 0.6 + Math.random(), (Math.random() - 0.5) * 2).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.7));
    this.debris.throw(mat, at, q, half, _pVel, 8, [lin(tint[0]) * this.sooty, lin(tint[1]) * this.sooty, lin(tint[2]) * this.sooty]);
  }
  /** What the pieces being thrown keep of their colour: a burnt thing's are black. */
  private sooty = 1;

  /** A chair takes a hit: it becomes a body, and tumbles until it settles. */
  private knock(p: Prop, vel: THREE.Vector3): void {
    const { R, world } = this.ctx.physics;
    // Settling another chair reuses the shared scratch vectors.
    _kick.copy(vel);
    if (!p.body) {
      if (this.moving.length >= BreakTuning.chairs) this.settle(this.moving[0]!, true);
      const previous = p.collider;
      this.unstand(p, false);
      _v.set(0, p.def.cy, 0).applyQuaternion(p.q).add(p.p);
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic().setTranslation(_v.x, _v.y, _v.z).setRotation(p.q).setLinearDamping(0.2).setAngularDamping(0.8),
      );
      const collider = world.createCollider(
        R.ColliderDesc.cuboid(p.def.half[0], p.def.half[1], p.def.half[2]).setDensity(220).setFriction(0.7).setRestitution(0.25)
          .setCollisionGroups(groups(CG.Debris, CG.World | CG.Debris)),
        body,
      );
      const wet = wetFields.get(this.ctx.physics);
      propContacts.get(this.ctx.physics)?.watch(collider, Math.hypot(...p.def.half));
      wet?.bind(collider, p.p, p.q, p.def.cy);
      if (previous) wet?.replace(previous, collider);
      p.body = body;
      p.still = 0;
      p.thrownAt = this.time;
      p.drop = 0;
      this.moving.push(p);
      this.thrown.add(p);
    }
    p.body.setLinvel(_kick, true);
    p.body.setAngvel({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 }, true);
    this.ctx.audio.play('body_thud', { position: p.p, pitch: 1.5, volume: 0.6, pitchJitter: 0.1 });
    if (this.net && !this.net.guest) this.net.knocked(this.props.indexOf(p), _kick);
  }

  /** A tumbling chair stops where it is: its body goes, a static collider stands in its place. One cut short in the air is put on the floor under it. */
  private settle(p: Prop, short = false): void {
    if (!p.body) return;
    const t = p.body.translation(_bt), r = p.body.rotation(_br);
    p.q.set(r.x, r.y, r.z, r.w);
    p.p.set(t.x, t.y, t.z).sub(_w.set(0, p.def.cy, 0).applyQuaternion(p.q));
    const wet = wetFields.get(this.ctx.physics);
    const previous = wet && p.body.collider(0);
    this.ctx.physics.world.removeRigidBody(p.body);
    p.body = null;
    if (short) this.ground(p, 90);
    const at = this.moving.indexOf(p);
    if (at >= 0) this.moving.splice(at, 1);
    this.show(p);
    if (p.alive) this.stand(p);
    if (previous && p.collider) wet.replace(previous, p.collider);
    if (p.alive && this.net && !this.net.guest) this.net.rested(this.props.indexOf(p), p.p, p.q);
  }

  update(dt: number): void {
    this.time += dt;
    this.debris.update(dt);
    this.fires.remote = !!this.net?.guest;
    this.fires.update(dt);
    this.spurt(dt);
    // First, since their bones go up with the furniture's.
    this.trees.update(dt);
    this.gates.update(dt);
    this.parts.update(dt);
    if (this.time < this.unsettled && this.time >= this.nextLook && !this.net?.guest) { this.nextLook = this.time + 0.4; this.recheck(); }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const b = this.pending[i]!;
      if (this.time < b.at) continue;
      this.pending.splice(i, 1);
      this.stats.chained++;
      // Co-op host: the chain is still the doing of whoever set off the first one.
      if (this.net) this.net.as(b.owner, () => this.onBlast(b.c, b.radius, b.damage, b.source));
      else this.onBlast(b.c, b.radius, b.damage, b.source);
    }
    for (let i = this.moving.length - 1; i >= 0; i--) {
      const p = this.moving[i]!;
      const body = p.body!;
      const t = body.translation(_bt), r = body.rotation(_br), v = body.linvel(_blv);
      p.q.set(r.x, r.y, r.z, r.w);
      p.p.set(t.x, t.y, t.z).sub(_w.set(0, p.def.cy, 0).applyQuaternion(p.q));
      this.show(p);
      p.still = v.x * v.x + v.y * v.y + v.z * v.z < 0.09 ? p.still + dt : 0;
      // Anything but a chair smashes when it comes down hard.
      if (p.drop < -3.4 && v.y > p.drop * 0.4 && p.alive && p.kind !== 'chair' && !this.net?.guest) { this.hurt(p, p.hp, 'collapse'); continue; }
      p.drop = v.y;
      if (t.y < -20) { p.alive = false; this.ctx.physics.world.removeRigidBody(body); p.body = null; this.moving.splice(i, 1); this.show(p); }
      else if (p.still > 0.5 || this.time - p.thrownAt > 6) this.settle(p);
    }
    if (this.time >= this.nextSpark && this.burning.length) {
      this.nextSpark = this.time + BreakTuning.sparkEvery;
      for (let i = this.burning.length - 1; i >= 0; i--) if (this.time > this.burning[i]!.burnUntil) this.burning.splice(i, 1);
      const p = this.burning[Math.floor(Math.random() * this.burning.length)];
      const wet = p && (this.ctx.world?.objects as { wet?: WaterField } | undefined)?.wet;
      // Water on it shorts it out for good.
      if (p && wet?.at(p.p)) { p.burnUntil = 0; wet.hiss(p.p, 0.7); }
      else if (p) {
        this.sparks(p, 6);
        if (Math.random() < 0.3) this.ctx.audio.play('electric_zap', { position: p.p, volume: 0.35, pitchJitter: 0.2 });
      }
    }
    this.flushLooks();
  }

  dispose(): void {
    for (const p of this.props) p.pierced?.dispose();
    this.ctx.physics.radialListeners?.delete(this.hear);
    this.ctx.physics.bandListeners?.delete(this.hear);
    this.debris.dispose();
    this.trees.dispose();
    this.parts.dispose();
  }

  reset(): void {
    this.pending.length = 0;
    this.fires.reset();
    this.spurts.length = 0;
    this.burning.length = 0;
    this.unsettled = -1;
    for (const p of [...this.moving]) this.settle(p);
    this.thrown.clear();
    for (const p of this.props) {
      p.pierced?.dispose();
      p.pierced = undefined;
      this.unstand(p, true);
      p.hp = p.def.hp;
      p.alive = true; p.swept = false;
      p.sparking = p.burst = false;
      p.char = p.holes = 0;
      p.p.set(p.spec.x, p.spec.y, p.spec.z);
      p.q.setFromEuler(_e.set(p.spec.flat ? -Math.PI / 2 : 0, p.spec.yaw, 0, 'YXZ'));
      this.show(p);
      if (this.attached) this.stand(p);
    }
    this.flushLooks();
    this.trees.reset();
    this.gates.reset();
    this.parts.reset();
    this.debris.clear();
  }
}

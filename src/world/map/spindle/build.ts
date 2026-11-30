/**
 * The Spindle's structure. Every piece is built in one of eight frames (plan.ts `side`), so a gallery is the same eight
 * boxes turned, and a deck's top is drawn as eight exact wedges that meet without overlapping.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { wallLamp } from '../../kit/props';
import type { MapSpec } from '../spec';
import {
  at, CARDINALS, DIAGONALS, E, halfAt, LV, N, PYLONS, RUN_WALLS, type RunWall, S, SHIELD, type Side, SIDES, SP, SPINDLE_BOUNDS,
  SPINDLE_PADS, SPOKE_POSTS, W, yawOf,
} from './plan';

type Rgb = readonly [number, number, number];
const STEEL: Rgb = [0.52, 0.58, 0.68];
const SLAB: Rgb = [0.78, 0.83, 0.92];
const UNDER: Rgb = [0.4, 0.44, 0.52];

const inFrame = (k: Kit, i: number, fn: () => void): void => {
  k.push(0, 0, 0, yawOf(i));
  fn();
  k.pop();
};

/**
 * The top (or underside) of a deck inside one wall's wedge, between two radii, cut to `step` so the bake has vertices.
 * `t0`/`t1` clip it along the wall, for the slot a ramp comes up through.
 */
function wedge(k: Kit, r0: number, r1: number, y: number, up: boolean, t0 = -1e9, t1 = 1e9, step = 2.5): void {
  const g = k.geo;
  const nr = Math.max(1, Math.ceil((r1 - r0) / step));
  for (let j = 0; j < nr; j++) {
    const ra = r0 + ((r1 - r0) * j) / nr, rb = r0 + ((r1 - r0) * (j + 1)) / nr;
    const a0 = Math.max(-halfAt(ra), t0), a1 = Math.min(halfAt(ra), t1);
    const b0 = Math.max(-halfAt(rb), t0), b1 = Math.min(halfAt(rb), t1);
    if (a1 - a0 < 0.01 && b1 - b0 < 0.01) continue;
    const nt = Math.max(1, Math.ceil(Math.max(a1 - a0, b1 - b0) / step));
    for (let i = 0; i < nt; i++) {
      const f0 = i / nt, f1 = (i + 1) / nt;
      const az0 = a0 + (a1 - a0) * f0, az1 = a0 + (a1 - a0) * f1, bz0 = b0 + (b1 - b0) * f0, bz1 = b0 + (b1 - b0) * f1;
      if (up) g.quad(ra, y, az1, rb, y, bz1, rb, y, bz0, ra, y, az0);
      else g.quad(ra, y, az0, rb, y, bz0, rb, y, bz1, ra, y, az1);
    }
  }
}

interface DeckLook { top: Mat; tint: Rgb; edge: 'emissiveCyan' | 'emissiveWhite' | 'emissiveOrange' }

/** One wall's share of a gallery: boxes to stand on, a wedge to look at, a fascia and a thin light on its inner edge. */
function gallery(k: Kit, i: Side, r0: number, y: number, look: DeckLook, slot: boolean): void {
  const g = k.geo;
  const th = SP.deckThick;
  inFrame(k, i, () => {
    const solid = (ra: number, rb: number, ta: number, tb: number) =>
      k.collide((ra + rb) / 2, y - th / 2, (ta + tb) / 2, (rb - ra) / 2, th / 2, (tb - ta) / 2, 'metal');
    const draw = (ra: number, rb: number, ta = -1e9, tb = 1e9) => {
      g.use(look.top).tint(look.tint[0], look.tint[1], look.tint[2]);
      wedge(k, ra, rb, y, true, ta, tb);
      g.use('steelDark').tint(UNDER[0], UNDER[1], UNDER[2]);
      wedge(k, ra, rb, y - th, false, ta, tb, 5);
    };
    if (slot) {
      solid(r0, SP.slotR, -SP.H, SP.H);
      solid(SP.slotR, SP.R, SP.rampT, SP.H);
      solid(SP.slotR, SP.R, -SP.H, -SP.slotT);
      draw(r0, SP.slotR);
      draw(SP.slotR, SP.R, SP.rampT);
      draw(SP.slotR, SP.R, -1e9, -SP.slotT);
      // The slot's own edges: a fascia down its long side and across its low end, and a rail a runner can see.
      g.use('steelDark').tint(STEEL[0] * 0.8, STEEL[1] * 0.8, STEEL[2] * 0.8);
      g.box(SP.slotR, y - th / 2, (SP.rampT - SP.slotT) / 2, 0.01, th / 2, (SP.rampT + SP.slotT) / 2, FACE.px);
      g.box((SP.slotR + SP.R) / 2, y - th / 2, -SP.slotT, (SP.R - SP.slotR) / 2, th / 2, 0.01, FACE.pz);
      g.use('hazard').tint(0.8).box(SP.slotR - 0.2, y + 0.012, (SP.rampT - SP.slotT) / 2, 0.16, 0.001, (SP.rampT + SP.slotT) / 2, FACE.py);
    } else {
      solid(r0, SP.R, -SP.H, SP.H);
      draw(r0, SP.R);
    }
    // Inner edge: a steel fascia a little deeper than the deck, a hazard line on top, a thin light under the lip.
    const h = halfAt(r0);
    g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).box(r0, y - th / 2 - 0.1, 0, 0.012, th / 2 + 0.1, h, FACE.nx);
    g.use('steel').tint(0.66, 0.72, 0.82).box(r0 + 0.06, y + 0.012, 0, 0.06, 0.012, h, FACE.py | FACE.nx);
    g.use('hazard').tint(0.8).box(r0 + 0.42, y + 0.012, 0, 0.26, 0.001, h, FACE.py);
    g.use(look.edge).box(r0 - 0.014, y - th - 0.1, 0, 0.004, 0.03, h - 0.4, FACE.nx);
    // Ribs under the deck, out to the wall.
    g.use('steelDark').tint(UNDER[0] * 0.8, UNDER[1] * 0.8, UNDER[2] * 0.8);
    for (const t of [-h * 0.6, 0, h * 0.6]) g.box((r0 + SP.R) / 2, y - th - 0.22, t, (SP.R - r0) / 2, 0.22, 0.14, FACE.ny | FACE.pz | FACE.nz | FACE.nx);
    g.tint(1);
  });
}

function decks(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  for (const i of SIDES) {
    const cardinal = i % 2 === 0;
    const ns = i === N || i === S, ew = i === E || i === W;
    gallery(k, i, SP.pit, LV.lower, { top: 'concrete', tint: SLAB, edge: 'emissiveOrange' }, false);
    gallery(k, i, SP.midIn, LV.mid, { top: 'concreteDark', tint: [0.86, 0.9, 1], edge: 'emissiveCyan' }, ns);
    gallery(k, i, SP.upperIn, LV.upper, { top: 'steel', tint: [0.5, 0.56, 0.66], edge: 'emissiveWhite' }, ew);
    // The pit's wall, down into the dark, and the kerb round its mouth.
    inFrame(k, i, () => {
      const h = halfAt(SP.pit) + 0.6;
      k.collide(SP.pit + 0.5, (SP.pitFloor - 1) / 2, 0, 0.5, (-1 - SP.pitFloor) / 2, h, 'concrete');
      g.use('concreteDark').tint(0.5, 0.52, 0.58).slab(SP.pit, SP.pitFloor / 2, 0, 0.01, -SP.pitFloor / 2, halfAt(SP.pit), 3, FACE.nx);
      g.use('emissiveOrange').tint(0.9);
      for (const y of [-3, -6.5, -10]) g.box(SP.pit - 0.012, y, 0, 0.004, 0.035, halfAt(SP.pit) - 0.5, FACE.nx);
      g.tint(1);
      // The reactor's glow at the bottom: one hot plate a wedge, darker toward the wall.
      g.use('lava');
      wedge(k, SP.core, 8, SP.pitFloor + 0.4, true, -1e9, 1e9, 4);
      g.use('emissiveOrange').tint(0.5, 0.3, 0.2);
      wedge(k, 8, SP.pit, SP.pitFloor + 0.4, true, -1e9, 1e9, 4);
      g.tint(1);
    });
    // Spokes on the upper deck: a narrow walk in from each wall.
    if (cardinal) {
      inFrame(k, i, () => {
        const r0 = SP.spokeIn, r1 = SP.upperIn + 0.2, hw = SP.spokeHalf;
        k.collide((r0 + r1) / 2, LV.upper - 0.25, 0, (r1 - r0) / 2, 0.25, hw, 'grate', false);
        g.use('grate').slab((r0 + r1) / 2, LV.upper - 0.04, 0, (r1 - r0) / 2, 0.04, hw, 2, FACE.py | FACE.ny);
        g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]);
        for (const s of [1, -1]) g.bevel((r0 + r1) / 2, LV.upper - 0.22, s * hw, (r1 - r0) / 2, 0.24, 0.09, 0.03);
        g.bevel(r0, LV.upper - 0.22, 0, 0.09, 0.24, hw, 0.03);
        g.use('hazard').tint(0.8).box(r0 + 0.5, LV.upper + 0.012, 0, 0.3, 0.001, hw - 0.1, FACE.py);
        g.tint(1);
      });
      const [ax, az] = at(i, SP.spokeIn, 0), [bx, bz] = at(i, SP.upperIn, 0);
      spec.plan?.decks.push({ x0: Math.min(ax, bx) - 2, z0: Math.min(az, bz) - 2, x1: Math.max(ax, bx) + 2, z1: Math.max(az, bz) + 2 });
    }
  }
}

/** The shell: eight walls, panelled inside, with a thin cyan line under the rafters. */
function shell(k: Kit): void {
  const r = SP.R + 0.5, h = SP.H + 0.25;
  for (const i of SIDES) {
    const [ax, az] = at(i, r, -h), [bx, bz] = at(i, r, h);
    k.wall(ax, az, bx, bz, -1, SP.wallTop, {
      thick: 1, mat: 'concrete', backing: 'concreteDark', bay: (h * 2) / 6, lift: 4, plinth: false,
      strip: { mat: i % 2 === 0 ? 'emissiveCyan' : 'emissiveWhite', y: 30.6, h: 0.08 },
    });
    // Containment over the wall top.
    k.push(0, 0, 0, yawOf(i));
    k.containment(r, (SP.wallTop + 50) / 2, 0, 0.5, (50 - SP.wallTop) / 2, h);
    k.pop();
  }
  const B = SPINDLE_BOUNDS;
  k.containment(0, 50, 0, (B.x1 - B.x0) / 2, 0.5, (B.z1 - B.z0) / 2);
}

/** The core: a column from the pit to above the upper deck, banded, with amber lines and a beacon on its head. */
function core(k: Kit): void {
  const g = k.geo;
  k.collidePrism(0, 0, SP.pitFloor, SP.coreTop, SP.core, 8, 'metal');
  g.use('steelDark').tint(0.42, 0.46, 0.54).cyl(0, SP.pitFloor, 0, 0, SP.coreTop, 0, SP.core, SP.core, 8, false, true);
  g.use('steel').tint(STEEL[0], STEEL[1], STEEL[2]);
  for (let y = -8; y <= SP.coreTop - 1; y += 4) g.cyl(0, y - 0.18, 0, 0, y + 0.18, 0, SP.core + 0.14, SP.core + 0.14, 8, true, true);
  g.use('emissiveOrange').tint(1);
  for (const i of SIDES) {
    k.push(0, 0, 0, yawOf(i) + Math.PI / 8);
    g.box(SP.core * Math.cos(Math.PI / 8) + 0.012, (SP.pitFloor + SP.coreTop) / 2, 0, 0.004, (SP.coreTop - SP.pitFloor) / 2 - 1, 0.035, FACE.px);
    k.pop();
  }
  g.tint(1);
  // Head: a stepped cap and the red beacon.
  g.use('steel').tint(STEEL[0], STEEL[1], STEEL[2]).cyl(0, SP.coreTop, 0, 0, SP.coreTop + 0.5, 0, SP.core + 0.3, SP.core - 0.4, 8, true, true);
  g.use('emissiveRed').cyl(0, SP.coreTop + 0.5, 0, 0, SP.coreTop + 0.9, 0, 0.3, 0.2, 8, false, true);
  g.tint(1);
  k.light(0, SP.coreTop + 1.4, 0, 'red', 26, 14);
  // Amber warning light where the core passes each deck, and the reactor's own glow in the pit.
  for (const i of CARDINALS) {
    const [x, z] = at(i, 5.2, 0);
    k.light(x, 1.6, z, 'orange', 26, 13);
    k.light(x, LV.mid + 2.4, z, 'orange', 22, 12);
  }
  k.light(0, -8, 6, 'orange', 130, 26);
  k.light(0, -8, -6, 'orange', 130, 26);
}

/** The drop platform on the core at mid height, and the two catwalks out to it. */
function platform(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const y = LV.mid, th = 0.6, h = halfAt(SP.platform);
  // An octagon is four strips turned an eighth each.
  for (const i of [0, 1, 2, 3]) inFrame(k, i, () => k.collide(0, y - th / 2, 0, SP.platform, th / 2, h, 'metal'));
  for (const i of SIDES) {
    inFrame(k, i, () => {
      g.use('steel').tint(0.56, 0.62, 0.72);
      wedge(k, SP.core, SP.platform, y, true, -1e9, 1e9, 2.2);
      g.use('steelDark').tint(UNDER[0], UNDER[1], UNDER[2]);
      wedge(k, SP.core, SP.platform, y - th, false, -1e9, 1e9, 4);
      g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).box(SP.platform, y - th / 2, 0, 0.012, th / 2 + 0.06, h, FACE.px);
      g.use('hazard').tint(0.82).box(SP.platform - 0.34, y + 0.012, 0, 0.22, 0.001, h, FACE.py);
      g.use('emissiveOrange').box(SP.platform + 0.014, y - th - 0.02, 0, 0.004, 0.03, h - 0.3, FACE.px);
      // Brackets back to the core under the deck.
      g.use('steelDark').tint(UNDER[0], UNDER[1], UNDER[2]);
      k.push(SP.core + 0.1, y - th - 3.3, 0, 0, 0.476);
      g.bevel(3.5, 0, 0, 3.5, 0.12, 0.12, 0.03);
      k.pop();
      g.tint(1);
    });
  }
  // Pod markings north and south of the core: a ring of chevrons the Tier 3 pod comes down inside.
  for (const i of [N, S]) {
    inFrame(k, i, () => {
      g.use('emissiveOrange').tint(1);
      for (const s of [1, -1]) {
        g.box(5.6, y + 0.014, s * 1.9, 1.5, 0.001, 0.05, FACE.py);
        g.box(5.6 + s * 1.9, y + 0.014, 0, 0.05, 0.001, 1.5, FACE.py);
      }
      g.tint(1);
    });
  }
  for (const i of [E, W]) {
    const [ax, az] = at(i, SP.platform - 0.1, 0), [bx, bz] = at(i, SP.midIn + 0.1, 0);
    k.catwalk(ax, az, bx, bz, y, 2.6, 'both');
    spec.plan?.decks.push({ x0: Math.min(ax, bx), z0: Math.min(az, bz) - 1.3, x1: Math.max(ax, bx), z1: Math.max(az, bz) + 1.3 });
  }
  spec.plan?.decks.push({ x0: -SP.platform, z0: -SP.platform, x1: SP.platform, z1: SP.platform });
}

/** A wall to run along: one collider, a hazard stripe at the height the feet run, and what holds it up. */
function runWall(k: Kit, w: RunWall): void {
  const g = k.geo;
  const cr = (w.r0 + w.r1) / 2, ct = (w.t0 + w.t1) / 2, cy = (w.y0 + w.y1) / 2;
  const hr = (w.r1 - w.r0) / 2, ht = (w.t1 - w.t0) / 2, hy = (w.y1 - w.y0) / 2;
  inFrame(k, w.side, () => {
    k.collide(cr, cy, ct, hr, hy, ht, w.kind === 'fin' ? 'concrete' : 'metal', w.kind === 'fin');
    const alongR = hr > ht;
    // The two faces someone runs on.
    const faces = alongR ? [FACE.pz, FACE.nz] as const : [FACE.px, FACE.nx] as const;
    const stripe = (y: number, half: number, mat: Mat, tint: number, off: number) => {
      g.use(mat).tint(tint);
      for (const f of faces) {
        if (alongR) g.box(cr, y, ct, hr - 0.15, half, ht + off, f);
        else g.box(cr, y, ct, hr + off, half, ht - 0.15, f);
      }
    };
    if (w.kind === 'fin') {
      g.use('concrete').tint(0.74, 0.8, 0.9).slab(cr, cy, ct, hr, hy, ht, 2.5, FACE.all);
      // Board marks every 2.5 m: the wall was poured in lifts.
      g.use('concreteDark').tint(0.44, 0.48, 0.56);
      for (let u = w.r0 + 2.5; u < w.r1 - 1; u += 2.5) for (const f of faces) g.box(u, cy, ct, 0.02, hy, ht + 0.004, f);
      g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).bevel(cr, w.y1 + 0.06, ct, hr, 0.07, ht + 0.06, 0.02);
      stripe(LV.mid + 0.45, 0.16, 'hazard', 0.72, 0.006);
      stripe(w.y1 - 0.5, 0.025, 'emissiveCyan', 1, 0.008);
    } else {
      g.use('steelDark').tint(0.3, 0.34, 0.42).bevel(cr, cy, ct, hr, hy, ht, 0.04);
      // Plate seams, a frame and the stripe.
      g.use('steel').tint(0.4, 0.45, 0.54);
      for (const f of faces) {
        for (let u = w.t0 + 3; u < w.t1 - 1; u += 3) g.box(cr, cy, u, hr + 0.006, hy - 0.2, 0.02, f);
        g.box(cr, w.y1 - 0.12, ct, hr + 0.01, 0.1, ht - 0.05, f);
        g.box(cr, w.y0 + 0.12, ct, hr + 0.01, 0.1, ht - 0.05, f);
      }
      const base = w.kind === 'pit' ? LV.lower : LV.upper;
      stripe(base + 0.5, 0.16, 'hazard', 0.72, 0.012);
      stripe(w.y1 - 0.5, 0.025, w.kind === 'pit' ? 'emissiveOrange' : 'emissiveCyan', 1, 0.014);
    }
    g.tint(1);
    if (w.kind === 'pit') {
      // Struts back to the deck's edge and hangers up to the platform's rim.
      for (const t of [w.t0 + 2, 0, w.t1 - 2]) {
        k.beam(w.r1, w.y0 + 0.4, t, SP.pit + 0.2, -0.5, t, 0.09, 0.12, 'steelDark');
        k.beam(w.r1, w.y1 - 0.5, t, SP.pit + 0.2, -0.3, t, 0.07, 0.07, 'steelDark');
      }
      for (const t of [-3, 3]) k.beam(cr, w.y1, t, SP.platform - 0.3, LV.mid - 0.6, t, 0.06, 0.06, 'steelDark');
    }
    if (w.kind === 'upper') {
      // Hung from the rafter catwalks that pass over both its ends.
      for (const t of [w.t0 + 0.2, w.t1 - 0.2]) {
        g.use('steelDark').tint(0.5);
        for (const s of [1, -1]) g.box(cr + s * 0.5, (w.y1 + LV.rafters) / 2, t, 0.035, (LV.rafters - w.y1) / 2, 0.035, FACE.sides);
        g.bevel(cr, w.y1 + 0.1, t, 0.6, 0.08, 0.08, 0.02);
        g.tint(1);
      }
    }
  });
}

function runWalls(k: Kit): void {
  for (const w of RUN_WALLS) runWall(k, w);
}

/** Shield walls: poured concrete with a plinth, buttresses on the wall side, a hazard band and a cap. */
function shields(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const cr = (SHIELD.r0 + SHIELD.r1) / 2, hr = (SHIELD.r1 - SHIELD.r0) / 2, h = SHIELD.top;
  for (const i of CARDINALS) {
    inFrame(k, i, () => {
      for (const s of [1, -1]) {
        const t0 = s * SHIELD.gap, t1 = s * SHIELD.end, ct = (t0 + t1) / 2, ht = Math.abs(t1 - t0) / 2;
        k.collide(cr, h / 2, ct, hr + 0.04, h / 2, ht, 'concrete');
        g.use('concrete').tint(0.72, 0.78, 0.88).slab(cr, h / 2, ct, hr, h / 2, ht, 2, FACE.all);
        g.use('concreteDark').tint(0.46, 0.5, 0.58).bevel(cr, 0.22, ct, hr + 0.1, 0.22, ht + 0.06, 0.05);
        g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).bevel(cr, h + 0.05, ct, hr + 0.06, 0.06, ht + 0.04, 0.02);
        g.use('hazard').tint(0.72).box(cr, 1.3, ct, hr + 0.008, 0.14, ht - 0.2, FACE.px | FACE.nx);
        // Buttresses on the side away from the pit.
        g.use('concrete').tint(0.62, 0.68, 0.78);
        for (const u of [t0 + s * 1.2, ct, t1 - s * 1.2]) {
          g.bevel(SHIELD.r1 + 0.5, 0.9, u, 0.5, 0.9, 0.22, 0.05);
          g.bevel(SHIELD.r1 + 0.22, 2.2, u, 0.22, 0.5, 0.2, 0.05);
        }
        g.tint(1);
      }
    });
    const [ax, az] = at(i, cr, SHIELD.gap), [bx, bz] = at(i, cr, SHIELD.end), [cx, cz] = at(i, cr, -SHIELD.gap), [dx, dz] = at(i, cr, -SHIELD.end);
    spec.plan?.walls.push({ ax, az, bx, bz, half: hr }, { ax: cx, az: cz, bx: dx, bz: dz, half: hr });
  }
}

/** A round steel column with collars, from `y0` to `y1`. */
function column(k: Kit, x: number, z: number, y0: number, y1: number, r: number): void {
  const g = k.geo;
  g.use('steelDark').tint(0.46, 0.5, 0.6).cyl(x, y0, z, x, y1, z, r, r, 10, false, true);
  g.use('steel').tint(STEEL[0], STEEL[1], STEEL[2]);
  for (let y = y0 + 0.2; y < y1; y += 6) g.cyl(x, y - 0.2, z, x, y + 0.2, z, r + 0.1, r + 0.1, 10, true, true);
  g.use('hazard').tint(0.75).cyl(x, y0 + 0.9, z, x, y0 + 1.3, z, r + 0.012, r + 0.012, 10, false, false);
  g.tint(1);
  k.collide(x, (y0 + y1) / 2, z, r * 0.8, (y1 - y0) / 2, r * 0.8, 'metal', false);
}

function columns(k: Kit): void {
  for (const [x, z] of PYLONS) {
    column(k, x, z, 0, SP.trussY - 1, 0.5);
    k.light(x, 14, z, 'cyan', 24, 14);
  }
  for (const [x, z] of SPOKE_POSTS) column(k, x, z, 0, LV.upper - 0.5, 0.24);
}

/** Ramps along the walls, and the stairs to the rafters. Each stands on trestles: nothing here floats. */
function climbs(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const rampR = (SP.rampR0 + SP.rampR1) / 2, rampW = SP.rampR1 - SP.rampR0;
  const ramp = (i: Side, y0: number, y1: number) => {
    const [ax, az] = at(i, rampR, -SP.rampT), [bx, bz] = at(i, rampR, SP.rampT);
    k.ramp(ax, az, y0, bx, bz, y1, rampW, 'concreteDark', 0.6, true);
    // A rail on the open side, a kerb the eye can follow, and three trestles under the span.
    const [cx, cz] = at(i, SP.rampR0, -SP.rampT), [dx, dz] = at(i, SP.rampR0, SP.rampT);
    k.rail([cx, y0, cz, dx, y1, dz]);
    k.along(cx, y0, cz, dx, y1, dz, len => {
      g.use('hazard').tint(0.78).box(len / 2, 0.012, -0.3, len / 2, 0.001, 0.14, FACE.py);
      g.tint(1);
    });
    for (const f of [0.35, 0.6, 0.85]) {
      const t = -SP.rampT + f * SP.rampT * 2, top = y0 + (y1 - y0) * f - 0.7;
      const [px, pz] = at(i, SP.rampR0 + 0.3, t), [qx, qz] = at(i, SP.rampR1 - 0.3, t);
      g.use('steelDark').tint(0.46, 0.5, 0.6);
      g.box(px, (y0 + top) / 2, pz, 0.1, (top - y0) / 2, 0.1, FACE.sides);
      g.box(qx, (y0 + top) / 2, qz, 0.1, (top - y0) / 2, 0.1, FACE.sides);
      g.tint(1);
      k.beam(px, top, pz, qx, top, qz, 0.1, 0.12, 'steelDark');
    }
    spec.plan?.decks.push({ x0: Math.min(ax, bx) - 2, z0: Math.min(az, bz) - 2, x1: Math.max(ax, bx) + 2, z1: Math.max(az, bz) + 2 });
  };
  ramp(N, LV.lower, LV.mid);
  ramp(S, LV.lower, LV.mid);
  ramp(E, LV.mid, LV.upper);
  ramp(W, LV.mid, LV.upper);
  for (const i of [N, S]) {
    const [ax, az] = at(i, SP.stairR, SP.stairT0), [bx, bz] = at(i, SP.stairR, SP.stairT1);
    k.stairs(ax, az, LV.upper, bx, bz, LV.rafters, SP.stairW, 'steel', true);
    // The landing at the stair's head, from the wall in to where the rafter catwalk starts.
    inFrame(k, i, () => {
      const r0 = SP.upperIn, r1 = SP.R, t0 = SP.stairT1, t1 = SP.H;
      k.collide((r0 + r1) / 2, LV.rafters - 0.15, (t0 + t1) / 2, (r1 - r0) / 2, 0.15, (t1 - t0) / 2, 'grate', false);
      g.use('grate').slab((r0 + r1) / 2, LV.rafters - 0.04, (t0 + t1) / 2, (r1 - r0) / 2, 0.04, (t1 - t0) / 2, 2, FACE.py | FACE.ny);
      g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).bevel(r0, LV.rafters - 0.14, (t0 + t1) / 2, 0.08, 0.16, (t1 - t0) / 2, 0.02);
      g.bevel((r0 + r1) / 2, LV.rafters - 0.14, t0, (r1 - r0) / 2, 0.16, 0.08, 0.02);
      // Brackets down to the wall.
      for (const t of [t0 + 0.6, t1 - 0.8]) {
        k.push(r1 - 0.2, LV.rafters - 4.2, t, 0, 2.44);
        g.bevel(3, 0, 0, 3, 0.1, 0.1, 0.02);
        k.pop();
      }
      g.tint(1);
    });
  }
}

/** Roof trusses in a #, and under them the rafters' four catwalks on hangers. */
function rafters(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const d = SP.truss, y = LV.rafters, ty = SP.trussY;
  const reach = SP.R - 0.2;
  for (const s of [1, -1]) {
    k.truss(s * d, ty, -reach, s * d, ty, reach, 2, 1.2, 'steelDark', 0.12);
    k.truss(-reach, ty, s * d, reach, ty, s * d, 2, 1.2, 'steelDark', 0.12);
  }
  // Catwalks. North-south ones start at the stair landings: east one from the north, west one from the south. Where two
  // cross, the north-south one carries the crossing and neither has a rail across the other.
  const hang = (x: number, z: number, ox: number, oz: number) => {
    g.use('steelDark').tint(0.5);
    for (const sgn of [1, -1]) g.box(x + sgn * ox, (y + ty - 1) / 2, z + sgn * oz, 0.03, (ty - 1 - y) / 2, 0.03, FACE.sides);
    g.tint(1);
  };
  const walk = (alongZ: boolean, c: number, from: number, to: number) => {
    const lo = Math.min(from, to), hi = Math.max(from, to);
    const cuts = [lo, -d - 1.5, -d + 1.5, d - 1.5, d + 1.5, hi];
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i]!, b = cuts[i + 1]!, crossing = i % 2 === 1;
      if (b - a < 0.1 || (crossing && !alongZ)) continue;
      if (alongZ) k.catwalk(c, a, c, b, y, 3, crossing ? 'none' : 'both');
      else k.catwalk(a, c, b, c, y, 3, 'both');
      if (crossing) continue;
      const n = Math.max(1, Math.round((b - a) / 6));
      for (let j = 0; j <= n; j++) {
        const u = a + ((b - a) * j) / n;
        if (alongZ) hang(c, u, 1.5, 0);
        else hang(u, c, 0, 1.5);
      }
    }
    spec.plan?.decks.push(alongZ ? { x0: c - 1.5, z0: lo, x1: c + 1.5, z1: hi } : { x0: lo, z0: c - 1.5, x1: hi, z1: c + 1.5 });
  };
  walk(true, d, -SP.upperIn - 0.1, 30);
  walk(true, -d, SP.upperIn + 0.1, -30);
  walk(false, -d, -30, 30);
  walk(false, d, -30, 30);
  for (const s of [1, -1]) k.lampBar(s * d, ty - 1.3, 0, Math.PI / 2, 3, 'white', 60, 20);
  for (const s of [1, -1]) k.lampBar(0, ty - 1.3, s * d, 0, 3, 'white', 60, 20);
}

/** The floor under each pad: a hazard square and chevrons pointing the way it throws. */
function padMarks(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  for (const p of SPINDLE_PADS) {
    spec.pad(p.from[0], p.from[1], p.from[2], p.to[0], p.to[1], p.to[2], p.arc);
    const dx = p.to[0] - p.from[0], dz = p.to[2] - p.from[2];
    k.push(p.from[0], p.from[1], p.from[2], Math.atan2(-dz, dx));
    g.use('hazard').tint(0.85);
    for (const s of [1, -1]) {
      g.box(0, 0.014, s * 2.3, 2.5, 0.001, 0.2, FACE.py);
      g.box(s * 2.3, 0.014, 0, 0.2, 0.001, 2.1, FACE.py);
    }
    g.use('emissiveCyan').tint(1);
    for (const u of [2.9, 3.5, 4.1]) {
      for (const s of [1, -1]) {
        k.push(u, 0.016, s * 0.42, s * 0.7);
        g.box(0, 0, 0, 0.55, 0.001, 0.06, FACE.py);
        k.pop();
      }
    }
    g.tint(1);
    k.pop();
  }
}

/** Cold light: strips under every gallery, a caged lamp on the wall of the upper deck. */
function lights(k: Kit): void {
  for (const i of SIDES) {
    const cardinal = i % 2 === 0;
    const [x1, z1] = at(i, 38, 0), [x2, z2] = at(i, 38.8, 0);
    k.lampBar(x1, LV.mid - SP.deckThick - 0.5, z1, yawOf(i) + Math.PI / 2, 3, cardinal ? 'white' : 'cyan', 80, 24);
    k.lampBar(x2, LV.upper - SP.deckThick - 0.5, z2, yawOf(i) + Math.PI / 2, 3, 'white', 70, 22);
    const [x3, z3] = at(i, SP.R - 0.14, cardinal ? 8 : 0);
    wallLamp(k, x3, LV.upper + 3.2, z3, yawOf(i) - Math.PI / 2, cardinal ? 'cyan' : 'white', 60, 20);
  }
  // The open floor inside the galleries has no ceiling to hang a lamp from: the pylons and the spoke posts carry it.
  for (const i of DIAGONALS) {
    const [x, z] = at(i, 22, 0);
    k.light(x, 5, z, 'white', 70, 22);
    k.light(x, LV.mid + 5, z, 'cyan', 46, 20);
  }
  for (const i of CARDINALS) {
    const [x, z] = at(i, 21, 0);
    k.light(x, 5, z, 'white', 60, 20);
    k.light(x, LV.upper + 4, z, 'white', 46, 18);
  }
}

export function authorAtrium(k: Kit, spec: MapSpec): void {
  shell(k);
  decks(k, spec);
  core(k);
  platform(k, spec);
}

export function authorParkour(k: Kit, spec: MapSpec): void {
  runWalls(k);
  shields(k, spec);
  columns(k);
  climbs(k, spec);
  rafters(k, spec);
  padMarks(k, spec);
  lights(k);
}

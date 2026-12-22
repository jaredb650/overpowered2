/**
 * Everything above the floor that a foot or a hand goes on: the Terrace Ring, the four ribs up to it, the corpse chutes,
 * the two wall-run panels with their perches, the brake gantries and the alcoves the Brake Housings hang in.
 *
 * The ribs: plan.ts puts a rib's foot on the floor under the terrace's edge and its head 4 m further out, on the terrace.
 * So each rib stands in a notch cut in the ledge and leans back into it: five lifts of 2.4 m, four holds a metre deep.
 * 2.4 m is a jump and a mantle for the player and more than anything on the route graph can vault.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { BRAKE_ROUTES, brakeStair, HANG, HOLOGRAM, LAUNCH_Z, LID, LV, RIB_BEARINGS, SUMP_KETTLE_ANCHORS, TERRACE } from './plan';
import { SUMP_ANCHORS } from '../../../campaign/sump/ids';
import { CHUTE_HOLE } from './cavern';
import { domeY, face, FACET, GLOW, onRay, type P3, patch, RAD, ring, SEG, Sheet, TINT, toWorld, use, WALL_R } from './shared';

const A = SUMP_ANCHORS.kettle;
const SLAB = 0.8;
/** A rib's notch: this many degrees either side of its bearing, from the ledge's edge this far back. */
const NOTCH = { half: 3.1, back: TERRACE.innerR + 4 } as const;
const RIBS: readonly number[] = Object.values(RIB_BEARINGS);
const RISE = LV.terrace / 5;

/** How far round the room `bearing` is from the nearest rib, in degrees. */
const fromRib = (bearing: number): number => Math.min(...RIBS.map(r => Math.abs(((bearing - r + 540) % 360) - 180)));
const inNotch = (bearing: number): boolean => fromRib(bearing) < NOTCH.half - 0.01;

// ------------------------------------------------------------------------------------------------
// The ledge
// ------------------------------------------------------------------------------------------------

/** Bearings the ledge is cut at: every wall joint, both sides of every notch, and a thin piece beside each so a box fits it. */
function cuts(): number[] {
  const at = new Set<number>();
  for (let i = 0; i < SEG; i++) at.add(i * FACET + FACET / 2);
  for (const r of RIBS) for (const d of [-NOTCH.half - 1.2, -NOTCH.half, NOTCH.half, NOTCH.half + 1.2]) at.add((r + d + 360) % 360);
  return [...at].sort((a, b) => a - b);
}

function ledge(k: Kit): void {
  const g = k.geo;
  const y = TERRACE.y, r0 = TERRACE.innerR, rm = NOTCH.back, r1 = WALL_R + 0.3;
  const all = cuts();
  all.forEach((b0, n) => {
    const b1 = n + 1 < all.length ? all[n + 1]! : all[0]! + 360;
    const mid = (b0 + b1) / 2, h = ((b1 - b0) / 2) * RAD;
    const notch = inNotch(mid % 360);
    const c = Math.cos(h), s = Math.sin(h);
    onRay(k, mid, () => {
      const band = (ra: number, rb: number, inner: boolean) => {
        k.collide((ra * c + rb) / 2, y - SLAB / 2, 0, (rb - ra * c) / 2, SLAB / 2, rb * s + 0.03, 'concrete');
        const shade = 0.92 + ((n * 7) % 5) * 0.03;
        use(k, 'concrete', TINT.floor, inner ? shade : shade * 0.86);
        patch(g, [ra * c, y, -ra * s], [ra * c, y, ra * s], [rb * c, y, rb * s], [rb * c, y, -rb * s], [0, y + 30, 0], 1, 2);
        use(k, 'concreteDark', TINT.dome, 0.8);
        face(g, [ra * c, y - SLAB, -ra * s], [ra * c, y - SLAB, ra * s], [rb * c, y - SLAB, rb * s], [rb * c, y - SLAB, -rb * s], [0, y - 30, 0]);
      };
      band(rm, r1, false);
      if (notch) return;
      band(r0, rm, true);
      // The edge: a steel fascia deeper than the slab, a hazard line on top of it, the gold line under its lip.
      const x = r0 * c, z = r0 * s;
      use(k, 'steelDark', TINT.steelDark, 0.95).box(x, y - 0.55, 0, 0.012, 0.55, z, FACE.nx);
      g.box(x + 0.25, y - 1.1, 0, 0.25, 0.012, z, FACE.ny);
      g.box(x + 0.5, y - SLAB - 0.15, 0, 0.012, 0.15, z, FACE.px);
      use(k, 'hazard', [1, 1, 1], 0.78).box(x + 0.32, y + 0.012, 0, 0.2, 0.001, z, FACE.py);
      g.use('lava').tint(1).box(x - 0.014, y - 0.98, 0, 0.004, 0.06, z - 0.03, FACE.nx);
    });
  });
  g.tint(1);

  // A haunch from the wall to the ledge at every other joint: too steep to stand on, and the ledge is seen to be held up.
  for (let i = 0; i < SEG; i += 2) {
    const joint = i * FACET + FACET / 2;
    // Not through the door's portal, and not through a rib.
    if ((joint > 166 && joint < 194) || fromRib(joint) < NOTCH.half + 1.5) continue;
    onRay(k, joint, () => {
      use(k, 'steelDark', TINT.steelDark, 0.85);
      k.beam(WALL_R + 0.1, 4, 0, 31.4, y - SLAB - 0.3, 0, 0.2, 0.3, 'steelDark', true);
      g.bevel(31.2, y - SLAB - 0.16, 0, 0.5, 0.16, 0.3, 0.04);
    });
  }
  // Over the door the haunches would stand in the portal: two short ones spring from its cap instead.
  for (const joint of [176.25, 183.75]) {
    onRay(k, joint, () => {
      use(k, 'steelDark', TINT.steelDark, 0.85);
      k.beam(WALL_R - 0.1, 7.6, 0, 32.6, y - SLAB - 0.3, 0, 0.2, 0.28, 'steelDark');
    });
  }

  // The hologram's emitters: one stud on the edge for each of the 48 cities.
  for (let i = 0; i < HOLOGRAM.cities; i++) {
    const b = (i * 360) / HOLOGRAM.cities;
    if (inNotch(b)) continue;
    onRay(k, b, () => {
      use(k, 'steelDark', TINT.steelDark, 1.1).bevel(HOLOGRAM.radius + 0.12, y + 0.05, 0, 0.1, 0.05, 0.16, 0.02);
      g.use('emissiveOrange').tint(1).box(HOLOGRAM.radius + 0.12, y + 0.102, 0, 0.03, 0.002, 0.09, FACE.py);
    });
  }
  g.tint(1);

  // Low gold along the ledge, and deeper amber in the walk under it.
  for (let i = 0; i < 12; i++) {
    const [x, , z] = ring(i * 30 + 7.5, 31, 0);
    k.light(x, y + 2.4, z, GLOW.gold, 26, 11);
    const [ux, , uz] = ring(i * 30 + 15, 32.3, 0);
    k.light(ux, 4.6, uz, GLOW.amber, 42, 13);
  }
}

// ------------------------------------------------------------------------------------------------
// Ribs
// ------------------------------------------------------------------------------------------------

function rib(k: Kit, bearing: number): void {
  const g = k.geo;
  const r0 = TERRACE.innerR, back = NOTCH.back;
  onRay(k, bearing, () => {
    // Four holds, each a block from its riser back to the notch's back wall.
    for (let n = 1; n <= 4; n++) {
      const x0 = r0 + n - 1, y0 = (n - 1) * RISE, y1 = n * RISE;
      const hw = (x0 + 0.5) * Math.tan(NOTCH.half * RAD);
      use(k, 'concrete', TINT.wall, 0.95 - n * 0.03);
      k.block('concrete', x0, y0, -hw, back, y1, hw, 0.05);
      use(k, 'hazard', [1, 1, 1], 0.85).box(x0 + 0.16, y1 + 0.012, 0, 0.16, 0.001, hw - 0.1, FACE.py);
      g.use('emissiveOrange').tint(1).box(x0 - 0.012, y1 - 0.2, 0, 0.004, 0.025, hw - 0.25, FACE.nx);
    }
    // The back of the notch: from the floor up to the ledge, and the last riser on its face.
    const bw = back * Math.tan(NOTCH.half * RAD) + 0.3;
    use(k, 'concrete', TINT.wall, 0.8);
    k.block('concrete', back, 0, -bw, back + 0.6, TERRACE.y, bw, 0.05);
    use(k, 'hazard', [1, 1, 1], 0.85).box(back + 0.2, TERRACE.y + 0.012, 0, 0.2, 0.001, bw - 0.1, FACE.py);
    // The notch's two sides, where the ledge was cut.
    for (const s of [-1, 1]) {
      const a = NOTCH.half * RAD * s;
      use(k, 'steelDark', TINT.steelDark, 0.9);
      face(
        g, [r0 * Math.cos(a), TERRACE.y - SLAB - 0.3, r0 * Math.sin(a)], [back * Math.cos(a), TERRACE.y - SLAB - 0.3, back * Math.sin(a)],
        [back * Math.cos(a), TERRACE.y, back * Math.sin(a)], [r0 * Math.cos(a), TERRACE.y, r0 * Math.sin(a)], [(r0 + back) / 2, TERRACE.y, 0],
      );
    }
    // Two raking steel cheeks beside the holds: what makes it a rib and not a stack of blocks. A gold line up each.
    for (const s of [-1, 1]) {
      const z = s * (bw + 0.05);
      use(k, 'steelDark', TINT.steelDark);
      k.along(r0 - 1.1, 0.2, z, r0 + 3.6, TERRACE.y - SLAB - 0.3, z, len => {
        g.bevel(len / 2, 0, 0, len / 2, 0.42, 0.2, 0.06);
        k.collide(len / 2, 0, 0, len / 2, 0.42, 0.2, 'metal', false);
        g.use('emissiveOrange').tint(1).box(len / 2, 0.432, 0, len / 2 - 0.5, 0.004, 0.035, FACE.py);
        use(k, 'steelDark', TINT.steelDark);
      });
      g.bevel(r0 - 1.1, 0.25, z, 0.45, 0.25, 0.34, 0.06);
    }
    // A pair of cold climbing marks on each riser, visible from the far side of the arena.
    for (let n = 1; n <= 5; n++) {
      const x = r0 + n - 1 - 0.07, y = n * RISE - 0.8;
      for (const side of [-1, 1]) k.beam(x, y - 0.43, side * 0.84, x, y, 0, 0.055, 0.055, 'emissiveCyan');
    }
    // Marks on the floor at the foot.
    use(k, 'hazard', [1, 1, 1], 0.8);
    for (const x of [r0 - 2.4, r0 - 1.6, r0 - 0.8]) g.box(x, 0.012, 0, 0.18, 0.001, 1.2, FACE.py);
    g.tint(1);
    k.light(r0 - 1.6, 2.2, 0, GLOW.moon, 36, 10);
    k.light(r0 + 1.4, TERRACE.y - 3.4, 0, GLOW.gold, 14, 8);
  });
}

// ------------------------------------------------------------------------------------------------
// Chutes
// ------------------------------------------------------------------------------------------------

/** A corpse chute: a dark shaft up into the rock, too steep to stand in, a steel hood on its mouth, a slick apron down to the ledge. */
function chute(k: Kit, bearing: number, sheet: Sheet): void {
  const g = k.geo;
  const C = CHUTE_HOLE, y = TERRACE.y;
  // Level through the wall's thickness, then up into the rock at 52 degrees.
  const x0 = WALL_R, xm = WALL_R + 2, x1 = WALL_R + 6.4, rise = 5.6;
  const air: P3 = [xm, (C.y0 + C.y1) / 2, 0];
  const quad = (a: P3, b: P3, c: P3, d: P3) => {
    patch(g, a, b, c, d, air, 1, 2);
    sheet.quad(toWorld(bearing, ...a), toWorld(bearing, ...b), toWorld(bearing, ...c), toWorld(bearing, ...d), toWorld(bearing, ...air));
  };
  onRay(k, bearing, () => {
    for (const [xa, ya, xb, yb] of [[x0, 0, xm, 0], [xm, 0, x1, rise]] as const) {
      use(k, 'rust', TINT.soot, 1.3);
      quad([xa, C.y0 + ya, -C.half], [xa, C.y0 + ya, C.half], [xb, C.y0 + yb, C.half], [xb, C.y0 + yb, -C.half]);
      use(k, 'concreteDark', TINT.soot);
      quad([xa, C.y1 + ya, -C.half], [xa, C.y1 + ya, C.half], [xb, C.y1 + yb, C.half], [xb, C.y1 + yb, -C.half]);
      for (const s of [-1, 1]) quad([xa, C.y0 + ya, s * C.half], [xa, C.y1 + ya, s * C.half], [xb, C.y1 + yb, s * C.half], [xb, C.y0 + yb, s * C.half]);
    }
    quad([x1, C.y0 + rise, -C.half], [x1, C.y0 + rise, C.half], [x1, C.y1 + rise, C.half], [x1, C.y1 + rise, -C.half]);

    // The sill, level with the hole, and the apron from it down onto the ledge.
    use(k, 'steelDark', TINT.steelDark, 0.9);
    k.block('steelDark', x0 - 1.2, y, -C.half, x0 + 0.05, C.y0, C.half, 0.05);
    use(k, 'rust', TINT.rust, 0.7);
    k.ramp(x0 - 4.4, 0, y, x0 - 1.2, 0, C.y0, C.half * 2, 'rust', 0.8, true);
    // The hood: jambs, a canopy, a hazard band, one thin red line.
    use(k, 'steelDark', TINT.steelDark);
    for (const s of [-1, 1]) k.block('steelDark', x0 - 1.3, y, s * (C.half + 0.3) - 0.26, x0 + 0.05, C.y1 + 0.4, s * (C.half + 0.3) + 0.26, 0.06);
    k.block('steelDark', x0 - 1.9, C.y1, -C.half - 0.56, x0 + 0.05, C.y1 + 0.5, C.half + 0.56, 0.06);
    use(k, 'hazard', [1, 1, 1], 0.8).box(x0 - 1.912, C.y1 + 0.25, 0, 0.004, 0.16, C.half + 0.3, FACE.nx);
    g.use('emissiveRed').tint(1).box(x0 - 1.914, C.y1 + 0.46, 0, 0.004, 0.02, C.half + 0.3, FACE.nx);
    g.tint(1);
    k.light(x0 - 2.4, C.y0 + 1.6, 0, GLOW.ember, 8, 6);
  });
}

// ------------------------------------------------------------------------------------------------
// The way up to a brake
// ------------------------------------------------------------------------------------------------

type Route = (typeof BRAKE_ROUTES)[keyof typeof BRAKE_ROUTES];

/** Three perches along a panel: where each starts along the run (0 to 1), and how far up it is. */
const PERCHES: readonly { readonly at: number; readonly y: number }[] = [
  { at: 0, y: 14 },
  { at: 0.333, y: 16 },
  { at: 0.666, y: 18 },
];
const PERCH = { span: 3.3, depth: 2.4 } as const;
const PANEL = { r: WALL_R - 0.6, step: 2 } as const;

function brakeRoute(k: Kit, route: Route): void {
  const g = k.geo;
  const dir = Math.sign(route.panelTo - route.panelFrom);
  const sweep = Math.abs(route.panelTo - route.panelFrom);
  const bearingAt = (f: number): number => route.panelFrom + dir * sweep * f;
  /** Bottom, running line and top of the panel `f` of the way along it. */
  const runY = (f: number): number => route.panelY0 + (route.panelY1 - route.panelY0) * f;
  const lowY = (f: number): number => runY(f) - 0.7 - 1.6 * f;
  const highY = (f: number): number => Math.min(runY(f) + 4.4, domeY(PANEL.r) - 0.35);
  const goldY = (f: number): number => Math.min(runY(f) + 0.62, highY(f) - 0.16);

  // The panel: steel plate standing off the wall, in pieces of two degrees so a run along it never meets a corner.
  const n = Math.round(sweep / PANEL.step);
  const t = Math.tan((PANEL.step / 2) * RAD);
  for (let i = 0; i < n; i++) {
    const f0 = i / n, f1 = (i + 1) / n, fm = (f0 + f1) / 2;
    const r = PANEL.r, w = r * t;
    // In the piece's own frame the run goes toward +Z on the east side and -Z on the west.
    const za = -dir * w, zb = dir * w;
    onRay(k, bearingAt(fm), () => {
      const toward: P3 = [0, runY(fm), 0];
      k.collide((r + WALL_R) / 2 + 0.03, (lowY(fm) + highY(fm)) / 2, 0, (WALL_R - r) / 2 + 0.03, (highY(fm) - lowY(fm)) / 2, w + 0.02, 'metal', false);
      use(k, 'steel', TINT.steel, i % 2 ? 0.92 : 1.02);
      patch(g, [r, lowY(f0), za], [r, lowY(f1), zb], [r, highY(f1), zb], [r, highY(f0), za], toward, 1, 2);
      // Top and bottom edges, back to the wall.
      use(k, 'steelDark', TINT.steelDark, 0.9);
      face(g, [r, lowY(f0), za], [r, lowY(f1), zb], [WALL_R, lowY(f1), zb], [WALL_R, lowY(f0), za], [r, lowY(fm) - 5, 0]);
      face(g, [r, highY(f0), za], [r, highY(f1), zb], [WALL_R, highY(f1), zb], [WALL_R, highY(f0), za], [r, highY(fm) + 5, 0]);
      // The running line: a broad hazard band where the feet go, a gold line over it.
      const e = r - 0.012;
      use(k, 'hazard', [1, 1, 1], 0.85);
      face(g, [e, runY(f0) - 0.28, za], [e, runY(f1) - 0.28, zb], [e, runY(f1) + 0.28, zb], [e, runY(f0) + 0.28, za], toward);
      g.use('emissiveOrange').tint(1);
      face(g, [e, goldY(f0), za], [e, goldY(f1), zb], [e, goldY(f1) + 0.07, zb], [e, goldY(f0) + 0.07, za], toward);
      if (i === 0 || i === n - 1) {
        const f = i === 0 ? f0 : f1, z = i === 0 ? za : zb;
        use(k, 'steelDark', TINT.steelDark, 0.9);
        face(g, [r, lowY(f), z], [WALL_R, lowY(f), z], [WALL_R, highY(f), z], [r, highY(f), z], [r, runY(f), z * 6]);
      }
    });
  }

  // Perches: steel shelves off the panel, each two metres over the last. The gantry is the fourth step.
  for (const p of PERCHES) {
    const b0 = bearingAt(p.at), mid = b0 + (dir * PERCH.span) / 2;
    const rIn = PANEL.r - PERCH.depth, hz = ((PANEL.r + rIn) / 2) * Math.tan((PERCH.span / 2) * RAD);
    onRay(k, mid, () => {
      use(k, 'steel', TINT.steel, 1.05);
      k.block('steel', rIn, p.y - 0.3, -hz, PANEL.r + 0.05, p.y, hz, 0.05);
      use(k, 'hazard', [1, 1, 1], 0.85).box(rIn + 0.2, p.y + 0.012, 0, 0.2, 0.001, hz - 0.08, FACE.py);
      g.use('emissiveOrange').tint(1).box(rIn - 0.012, p.y - 0.15, 0, 0.004, 0.025, hz - 0.15, FACE.nx);
      use(k, 'steelDark', TINT.steelDark, 0.9);
      for (const z of [-hz + 0.25, hz - 0.25]) k.beam(rIn + 0.3, p.y - 0.3, z, PANEL.r, p.y - 2, z, 0.08, 0.1, 'steelDark');
      g.tint(1);
      k.light(rIn + 0.6, p.y + 2.2, 0, GLOW.gold, 13, 8);
    });
  }

  // Chevrons on the ledge before the first perch, pointing along the run.
  for (let c = 0; c < 4; c++) {
    onRay(k, route.panelFrom - dir * (1.5 + c * 1.5), () => {
      use(k, 'hazard', [1, 1, 1], 0.8);
      for (const s of [-1, 1]) {
        k.push(30.4 + s * 0.42, TERRACE.y + 0.012, 0, s * dir * 0.6);
        g.box(0, 0, 0, 0.6, 0.001, 0.1, FACE.py);
        k.pop();
      }
    });
  }
  g.tint(1);

  // Approach from the entry ribs without doubling back past the chutes to start a wall run.
  const [lo, hi] = brakeStair(route);
  const width = 3.6;
  k.stairs(lo[0], lo[2], lo[1], hi[0], hi[2], hi[1], width);
  k.along(...lo, ...hi, len => {
    for (const side of [-1, 1]) {
      const z = side * (width / 2 + 0.14);
      g.use('emissiveCyan').tint(1).box(len / 2, -0.08, z, len / 2, 0.046, 0.024, FACE.all);
    }
    for (let j = 1; j < 6; j++) {
      use(k, 'paintWhite', TINT.cold).box(len * j / 6, 0.07, 0, 0.09, 0.015, width / 2 - 0.2, FACE.py);
    }
  });
  const b = route.gantryTo + dir * 14;
  onRay(k, b, () => {
    for (const s of [-1, 1]) k.ibeam(31.5 + s * 1.6, TERRACE.y, 0, 31.5 + s * 1.6, 15.9, 0, 0.21, 0.22, 'steelDark', true);
    k.light(30, 18, 0, GLOW.moon, 56, 14);
  });
  g.tint(1);
  gantry(k, route, dir);
  brakeAlcove(k, route.brakeBearing);
}

/** A brake gantry: a grate deck at 20 m under the springing of the roof, hung from it, with a step up beside the housing. */
function gantry(k: Kit, route: Route, dir: number): void {
  const g = k.geo;
  const y = route.gantryY, r0 = route.gantryInnerR, r1 = WALL_R + 0.1;
  const sweep = Math.abs(route.gantryTo - route.gantryFrom), n = Math.round(sweep / 4);
  for (let i = 0; i < n; i++) {
    const b0 = route.gantryFrom + (dir * sweep * i) / n, b1 = route.gantryFrom + (dir * sweep * (i + 1)) / n;
    const h = (Math.abs(b1 - b0) / 2) * RAD, c = Math.cos(h), s = Math.sin(h);
    onRay(k, (b0 + b1) / 2, () => {
      k.collide((r0 * c + r1) / 2, y - 0.15, 0, (r1 - r0 * c) / 2, 0.15, r1 * s + 0.02, 'grate', false);
      use(k, 'grate', TINT.steel, 0.95);
      patch(g, [r0 * c, y, -r0 * s], [r0 * c, y, r0 * s], [r1 * c, y, r1 * s], [r1 * c, y, -r1 * s], [0, y + 30, 0], 1, 2);
      face(g, [r0 * c, y - 0.08, -r0 * s], [r0 * c, y - 0.08, r0 * s], [r1 * c, y - 0.08, r1 * s], [r1 * c, y - 0.08, -r1 * s], [0, y - 30, 0]);
      use(k, 'steelDark', TINT.steelDark);
      g.bevel(r0 * c + 0.08, y - 0.2, 0, 0.1, 0.22, r0 * s, 0.03);
      g.use('emissiveOrange').tint(1).box(r0 * c - 0.03, y - 0.36, 0, 0.004, 0.025, r0 * s - 0.1, FACE.nx);
    });
  }
  // A joist under every joint, a hanger up to the roof at its inner end.
  for (let i = 0; i <= n; i++) {
    onRay(k, route.gantryFrom + (dir * sweep * i) / n, () => {
      use(k, 'steelDark', TINT.steelDark, 0.9);
      g.bevel((r0 + r1) / 2, y - 0.3, 0, (r1 - r0) / 2, 0.14, 0.09, 0.03);
      g.box(r0 + 0.25, (y + domeY(r0 + 0.25)) / 2, 0, 0.04, (domeY(r0 + 0.25) - y) / 2, 0.04, FACE.sides);
    });
  }
  // Ends: a hazard strip where the last perch lands on it and where the deck stops.
  for (const b of [route.gantryFrom, route.gantryTo]) {
    onRay(k, b, () => use(k, 'hazard', [1, 1, 1], 0.85).box((r0 + r1) / 2 - 0.6, y + 0.012, dir * (b === route.gantryFrom ? 0.25 : -0.25), (r1 - r0) / 2 - 0.9, 0.001, 0.2, FACE.py));
  }
  // A rail on the open edge, left out in front of the brake.
  const rail = (ba: number, bb: number) => {
    const pts: number[] = [];
    const steps = Math.max(1, Math.round(Math.abs(bb - ba) / 2));
    for (let i = 0; i <= steps; i++) pts.push(...ring(ba + ((bb - ba) * i) / steps, r0 + 0.12, y));
    k.rail(pts);
  };
  rail(route.gantryFrom + dir * 1.5, route.brakeBearing - dir * 4.4);
  rail(route.brakeBearing + dir * 4.4, route.gantryTo);

  // The step: two metres up off the deck's inner edge, level with the foot of the housing.
  onRay(k, route.brakeBearing, () => {
    use(k, 'steelDark', TINT.steelDark, 1.05);
    k.block('steelDark', r0, y, -2, r0 + 1.6, y + 2, 2, 0.06);
    use(k, 'hazard', [1, 1, 1], 0.85).box(r0 + 0.8, y + 2.012, 0, 0.8, 0.001, 1.9, FACE.py);
    g.box(r0 + 1.612, y + 1.75, 0, 0.004, 0.16, 1.9, FACE.px);
    g.tint(1);
    k.light(r0 + 3.4, y + 2.2, -3.4, GLOW.gold, 26, 10);
    k.light(r0 + 3.4, y + 2.2, 3.4, GLOW.gold, 26, 10);
  });
}

/**
 * Where a Lid Brake Housing hangs: a pylon down through the roof, a mounting flange over the housing's place, a hood, and
 * the drive rail from it up the roof to the Lid's collar. The housing itself is the mission's: nothing here is in its way.
 */
function brakeAlcove(k: Kit, bearing: number): void {
  const g = k.geo;
  const r = LID.brakeR, y = LID.brakeY;
  const roofY = domeY(r);
  onRay(k, bearing, () => {
    use(k, 'steelDark', TINT.steelDark);
    k.block('steelDark', r - 0.8, y + 2.5, -0.9, r + 0.8, roofY + 0.4, 0.9, 0.08);
    use(k, 'steel', TINT.steel, 0.95);
    k.block('steel', r - 1.25, y + 2.3, -1.4, r + 1.25, y + 2.5, 1.4, 0.05);
    // Hood: two fins beside the flange and a hazard band, so the place is found from the floor.
    use(k, 'steelDark', TINT.steelDark, 0.9);
    for (const s of [-1, 1]) g.bevel(r, (y + 1.5 + roofY) / 2, s * 1.75, 1.1, (roofY - y - 1.5) / 2, 0.12, 0.04);
    use(k, 'hazard', [1, 1, 1], 0.85);
    g.box(r - 1.262, y + 2.4, 0, 0.004, 0.09, 1.38, FACE.nx);
    g.box(r + 1.262, y + 2.4, 0, 0.004, 0.09, 1.38, FACE.px);
    g.use('emissiveRed').tint(1);
    for (const s of [-1, 1]) {
      g.box(r - 1.112, y + 2.9, s * 1.75, 0.004, 0.9, 0.03, FACE.nx);
      g.box(r + 1.112, y + 2.9, s * 1.75, 0.004, 0.9, 0.03, FACE.px);
    }
    // The drive rail up to the collar: what the brake is holding.
    use(k, 'steelDark', TINT.steelDark, 0.8);
    k.beam(r - 0.8, roofY - 0.5, 0, LID.radius + 0.9, HANG.lid - 0.45, 0, 0.3, 0.22, 'steelDark');
    for (const x of [24, 21, 18]) g.bevel(x, domeY(x) - 0.5, 0, 0.22, 0.34, 0.5, 0.04);
    g.tint(1);
    // Ember light either side of the housing's place: it is the one red thing under a gold roof.
    k.light(r - 2.4, y + 0.4, 0, GLOW.ember, 30, 10);
    k.light(r + 2.2, y + 1, 0, GLOW.ember, 18, 8);
  });
}

// ------------------------------------------------------------------------------------------------

/** Boarding spur directly above the sealed entrance. Keep the centre of the door-to-core sightline under the deck. */
function boardingSpur(k: Kit): void {
  const y = TERRACE.y, g = k.geo, back = TERRACE.innerR;
  k.catwalk(0, back, 0, LAUNCH_Z, y, 4.8, 'none');
  for (const s of [-1, 1]) {
    const x = 2.35 * s;
    k.beam(x, y - 0.3, LAUNCH_Z, x, y - 2.1, back + 2, 0.14, 0.17, 'steelDark', true);
    g.use('emissiveCyan').tint(1).box(x, y + 0.056, (back + LAUNCH_Z) / 2, 0.055, 0.01, (back - LAUNCH_Z) / 2, FACE.py);
    for (const z of [25.4, 26.65, 27.9, 29.15]) {
      k.beam(s * 1.15, y + 0.026, z + 0.55, 0, y + 0.026, z, 0.1, 0.01, 'paintWhite');
    }
    k.light(x, y + 1.4, back, GLOW.moon, 23, 9);
  }
  g.tint(1);
}

export function authorTerrace(k: Kit): void {
  ledge(k);
  boardingSpur(k);
  for (const b of RIBS) rib(k, b);
  const sheet = new Sheet();
  for (const id of [A.chute1, A.chute2, A.chute3, A.chute4]) {
    const at = SUMP_KETTLE_ANCHORS[id].at;
    chute(k, (Math.atan2(at[0], -at[2]) / RAD + 360) % 360, sheet);
  }
  sheet.build(k, 'metal');
  brakeRoute(k, BRAKE_ROUTES.east);
  brakeRoute(k, BRAKE_ROUTES.west);
}

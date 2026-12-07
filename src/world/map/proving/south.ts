/**
 * Southern half of "The Sandbox" (`proving_ground`):
 * - Hub Plaza (central Galactic Council plaza, spawn, Nomad Quad bay, 4-kiosk terminal canopy)
 * - Driving Course (oval track, S/M/L curved ramps, gap jump + recessed ditch, 42 m smooth bowl,
 *   5 car hulks, 3-row rolling hills, open skidpad lot, slalom cones, 5-bay motor pool garage)
 * - Parkour (Start gate, Vault line, Slide tunnel, Wall-run gaps, Climb tower, Bunny-hop strip,
 *   no-climb Jump-Jet tower, Finish gate — every piece sized from `src/player/tuning.ts` MOVE numbers)
 * - Mid Berm (between Hub row and Shooting Range, with road gap at x 470..500)
 * - Shooting Range (range house + blank hit-readout wall screen, 6 lanes, booths 1/3/5, hex gun pads 2/4/6,
 *   10..400 m distance lines & boards, 75/250 m moving-target rails, 2 emplacement pads, 18 m solid backstop)
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { placeKioskPlate } from '../../kit/neonSign';
import { bayMarks, groundPatch, LAYER, type Rgb } from '../faultline/parts';
import type { MapSpec } from '../spec';
import {
  carHulk,
  concretePad,
  curvedVehicleRamp,
  earthBerm,
  floodlightMast,
  groundRing,
  heightfield,
  hexGunPad,
  slalomCone,
} from './parts';
import {
  AREA_COLORS,
  DRIVING_COURSE_SPEC,
  HUB_SPEC,
  MID_BERM_SPEC,
  PARKOUR_SPEC,
  PROVING_PALETTE,
  PROVING_PLAYER_SPAWN,
  PROVING_QUAD_SPAWN,
  SHOOTING_RANGE_SPEC,
  wx,
  wz,
} from './plan';

// ---------------------------------------------------------------------------
// 5. Hub Plaza
// ---------------------------------------------------------------------------

export function buildHub(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const H = HUB_SPEC.area;
  const cx = (H.x0 + H.x1) / 2;
  const cz = (H.z0 + H.z1) / 2;

  // Main paved Galactic Council concrete plaza
  groundPatch(k, 'concrete', PROVING_PALETTE.concretePlaza, H.x0, H.z0, H.x1, H.z1, LAYER.apron, 24);
  // Subtle recessed dark-steel plaza promenade trim lines
  g.use('concreteDark').tint(0.32, 0.36, 0.42);
  g.box(cx, LAYER.road, H.z0 + 2, (H.x1 - H.x0) / 2, 0.004, 1.8, FACE.py);
  g.box(cx, LAYER.road, H.z1 - 2, (H.x1 - H.x0) / 2, 0.004, 1.8, FACE.py);
  g.box(H.x0 + 2, LAYER.road, cz, 1.8, 0.004, (H.z1 - H.z0) / 2, FACE.py);
  g.box(H.x1 - 2, LAYER.road, cz, 1.8, 0.004, (H.z1 - H.z0) / 2, FACE.py);

  // Central illuminated spawn ring at (520, 708)
  const [sx, , sz] = PROVING_PLAYER_SPAWN;
  groundRing(k, sx, sz, 9.2, 10.4, LAYER.paint, 'paintWhite', PROVING_PALETTE.paintCyan, 36);
  groundRing(k, sx, sz, 9.5, 10.2, LAYER.mark + 0.01, 'emissiveCyan', [0.30, 0.94, 1.0], 24);
  groundRing(k, sx, sz, 4.4, 4.9, LAYER.paint, 'paintWhite', PROVING_PALETTE.paintWhite, 28);
  // Flush cyan compass ticks around spawn plaza
  g.use('emissiveCyan').tint(0.35, 0.94, 1.0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.box(sx + Math.cos(a) * 11.4, 0.05, sz + Math.sin(a) * 11.4, 0.45, 0.05, 0.45);
  }
  g.tint(1);

  // Marked parking bay for the parked Nomad Quad at (544, 708) facing north
  bayMarks(k, PROVING_QUAD_SPAWN[0], 0, PROVING_QUAD_SPAWN[2], Math.PI / 2, 2.4, 3.4, PROVING_PALETTE.paintGreen, 'paintWhite');

  // Sleek cantilevered Galactic Council terminal canopy sheltering the 4 Hub kiosks at y = 750
  const A = HUB_SPEC.arcadeRect;
  const aCx = (A.x0 + A.x1) / 2;
  const aCz = (A.z0 + A.z1) / 2;
  const aW = A.x1 - A.x0;
  // Slightly darker raised promenade slab under the kiosk row
  groundPatch(k, 'concreteDark', [0.26, 0.30, 0.36], A.x0 - 4, A.z0 - 8, A.x1 + 4, A.z1 + 4, LAYER.road, 16);
  // 5 bevelled structural steel columns along the south edge of the arcade (behind the kiosks, leaving front wide open!)
  const colXs = [A.x0 + 2, wx(500), wx(567), wx(636), A.x1 - 2];
  for (const px of colXs) {
    g.use('steelDark').tint(0.24, 0.29, 0.36);
    g.bevel(px, 3.2, A.z1 - 1.5, 0.45, 3.2, 0.65, 0.08);
    // Angled cantilever roof support arm
    k.ibeam(px, 5.2, A.z1 - 1.5, px, 6.2, A.z0 - 1.5, 0.42, 0.32, 'steelDark', false);
    k.noClimb(() => k.collide(px, 3.2, A.z1 - 1.5, 0.48, 3.2, 0.68, 'metal'));
  }
  // Overhanging bevelled steel canopy deck (y = 6.2..6.8) + glowing cyan fascia strip facing north toward spawn
  g.use('steelDark').tint(0.28, 0.33, 0.40);
  g.bevel(aCx, 6.5, aCz - 0.8, aW / 2 + 2.5, 0.32, 6.8, 0.10);
  g.use('emissiveCyan').tint(0.35, 0.94, 1.0);
  g.box(aCx, 6.5, aCz - 7.64, aW / 2 + 1.5, 0.10, 0.05, FACE.nz);
  g.tint(1);
  k.noClimb(() => k.collide(aCx, 6.5, aCz - 0.8, aW / 2 + 2.5, 0.32, 6.8, 'metal'));
  // Canopy soffit downlights
  for (const lx of [wx(465), wx(532), wx(602), wx(670)]) {
    k.lampBar(lx, 6.12, wz(747), 0, 5.0, 'cyan', 46, 30);
  }

  // Low perimeter Hub decorative bollards along corners (leaving all 4 cardinal road approaches wide open)
  const cornerPosts: readonly [number, number][] = [
    [H.x0 + 8, H.z0 + 8],
    [H.x1 - 8, H.z0 + 8],
    [H.x0 + 8, H.z1 - 8],
    [H.x1 - 8, H.z1 - 8],
  ];
  for (const [bx, bz] of cornerPosts) {
    floodlightMast(k, bx, bz, 17, Math.atan2(cx - bx, cz - bz), 'cyan', 62, 58);
  }
  // Soft center ambient plaza bounce light
  k.light(sx, 14, sz, PROVING_PALETTE.floodCool, 58, 56);

  spec.plan?.decks.push({ x0: H.x0, z0: H.z0, x1: H.x1, z1: H.z1 });
}

// ---------------------------------------------------------------------------
// 6. Driving Course
// ---------------------------------------------------------------------------

/** Paints the rounded-rectangle oval track (`dx 52..332, dy 696..1152`, corner radius 96 m, width 18 m). */
function buildOvalTrack(k: Kit): void {
  const g = k.geo;
  const O = DRIVING_COURSE_SPEC.oval;
  const rOut = O.cornerRadius;
  const w = O.width;
  const rIn = rOut - w;
  const x0 = O.rect.x0;
  const x1 = O.rect.x1;
  const z0 = O.rect.z0;
  const z1 = O.rect.z1;
  const y = LAYER.road;
  const ym = LAYER.paint;

  const paintStrip = (ax0: number, az0: number, ax1: number, az1: number, horiz: boolean) => {
    const cx = (ax0 + ax1) / 2;
    const cz = (az0 + az1) / 2;
    const hx = (ax1 - ax0) / 2;
    const hz = (az1 - az0) / 2;
    g.use('asphalt').tint(PROVING_PALETTE.asphalt[0], PROVING_PALETTE.asphalt[1], PROVING_PALETTE.asphalt[2]);
    g.gridStep(ax0, y, az1, ax1 - ax0, 0, 0, 0, 0, az0 - az1, 16);
    g.use('paintWhite').tint(0.88, 0.91, 0.96);
    if (horiz) {
      g.box(cx, ym, az0 + 0.55, hx, 0.004, 0.22, FACE.py);
      g.box(cx, ym, az1 - 0.55, hx, 0.004, 0.22, FACE.py);
      g.use('paintYellow').tint(0.92, 0.78, 0.24);
      for (let u = ax0 + 6; u < ax1 - 6; u += 14) g.box(u, ym, cz, 3.2, 0.004, 0.16, FACE.py);
    } else {
      g.box(ax0 + 0.55, ym, cz, 0.22, 0.004, hz, FACE.py);
      g.box(ax1 - 0.55, ym, cz, 0.22, 0.004, hz, FACE.py);
      g.use('paintYellow').tint(0.92, 0.78, 0.24);
      for (let u = az0 + 6; u < az1 - 6; u += 14) g.box(cx, ym, u, 0.16, 0.004, 3.2, FACE.py);
    }
    g.tint(1);
  };

  // 4 straights
  paintStrip(x0 + rOut, z0, x1 - rOut, z0 + w, true); // North straight
  paintStrip(x0 + rOut, z1 - w, x1 - rOut, z1, true); // South straight
  paintStrip(x0, z0 + rOut, x0 + w, z1 - rOut, false); // West straight
  paintStrip(x1 - w, z0 + rOut, x1, z1 - rOut, false); // East straight

  // 4 rounded 90-degree corners (16 smooth segments each)
  const corners: readonly { cx: number; cz: number; a0: number; a1: number }[] = [
    { cx: x0 + rOut, cz: z0 + rOut, a0: Math.PI, a1: Math.PI * 1.5 }, // NW
    { cx: x1 - rOut, cz: z0 + rOut, a0: Math.PI * 1.5, a1: Math.PI * 2.0 }, // NE
    { cx: x1 - rOut, cz: z1 - rOut, a0: 0, a1: Math.PI * 0.5 }, // SE
    { cx: x0 + rOut, cz: z1 - rOut, a0: Math.PI * 0.5, a1: Math.PI }, // SW
  ];
  const segs = 16;
  for (const c of corners) {
    for (let i = 0; i < segs; i++) {
      const a0 = c.a0 + ((c.a1 - c.a0) * i) / segs;
      const a1 = c.a0 + ((c.a1 - c.a0) * (i + 1)) / segs;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      g.use('asphalt').tint(PROVING_PALETTE.asphalt[0], PROVING_PALETTE.asphalt[1], PROVING_PALETTE.asphalt[2]);
      g.quad(
        c.cx + c0 * rIn, y, c.cz + s0 * rIn,
        c.cx + c1 * rIn, y, c.cz + s1 * rIn,
        c.cx + c1 * rOut, y, c.cz + s1 * rOut,
        c.cx + c0 * rOut, y, c.cz + s0 * rOut,
      );
      // Outer & inner white edge lines + alternating red/white racing apex kerb on inner edge
      g.use('paintWhite').tint(0.88, 0.91, 0.96);
      g.quad(
        c.cx + c0 * (rOut - 0.7), ym, c.cz + s0 * (rOut - 0.7),
        c.cx + c1 * (rOut - 0.7), ym, c.cz + s1 * (rOut - 0.7),
        c.cx + c1 * (rOut - 0.3), ym, c.cz + s1 * (rOut - 0.3),
        c.cx + c0 * (rOut - 0.3), ym, c.cz + s0 * (rOut - 0.3),
      );
      g.use(i % 2 === 0 ? 'paintRed' : 'paintWhite').tint(i % 2 === 0 ? 0.90 : 0.92, i % 2 === 0 ? 0.24 : 0.94, i % 2 === 0 ? 0.22 : 0.98);
      g.quad(
        c.cx + c0 * (rIn - 0.3), ym, c.cz + s0 * (rIn - 0.3),
        c.cx + c1 * (rIn - 0.3), ym, c.cz + s1 * (rIn - 0.3),
        c.cx + c1 * (rIn + 0.65), ym, c.cz + s1 * (rIn + 0.65),
        c.cx + c0 * (rIn + 0.65), ym, c.cz + s0 * (rIn + 0.65),
      );
      if (i % 2 === 0) {
        const rm = (rIn + rOut) / 2;
        g.use('paintYellow').tint(0.92, 0.78, 0.24);
        g.quad(
          c.cx + c0 * (rm - 0.16), ym, c.cz + s0 * (rm - 0.16),
          c.cx + c1 * (rm - 0.16), ym, c.cz + s1 * (rm - 0.16),
          c.cx + c1 * (rm + 0.16), ym, c.cz + s1 * (rm + 0.16),
          c.cx + c0 * (rm + 0.16), ym, c.cz + s0 * (rm + 0.16),
        );
      }
    }
  }
  g.tint(1);
}

/** 5-bay open-west Motor Pool Garage (`dx 345..393, dy 630..724` -> 48 x 94 m). */
function buildMotorPoolGarage(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const M = DRIVING_COURSE_SPEC.motorPool;
  const wallT = 1.4;
  const wallH = 9.4;

  // Concrete workshop floor slab
  groundPatch(k, 'concrete', PROVING_PALETTE.concreteApron, M.x0 - 4, M.z0 - 4, M.x1 + 4, M.z1 + 4, LAYER.apron, 16);

  // North, South, and East perimeter walls (East wall has a wide 16 m drive-through bay facing the Hub link road!)
  k.block('concrete', M.x0, 0, M.z0, M.x1, wallH, M.z0 + wallT, 0.12);
  k.block('concrete', M.x0, 0, M.z1 - wallT, M.x1, wallH, M.z1, 0.12);
  k.wall(M.x1 - wallT / 2, M.z0 + wallT, M.x1 - wallT / 2, M.z1 - wallT, 0, wallH, {
    thick: wallT,
    mat: 'concrete',
    back: true,
    openings: [{ u0: 56, u1: 76, v0: 0, v1: 6.4, frame: true }],
  });

  // Open west facade: 6 sturdy bevelled steel piers forming 5 wide ~17 m vehicle bays
  const bayCount = 5;
  const baySpan = (M.z1 - M.z0 - wallT * 2) / bayCount;
  for (let i = 0; i <= bayCount; i++) {
    const pz = M.z0 + wallT + i * baySpan;
    if (i > 0 && i < bayCount) {
      g.use('steelDark').tint(0.26, 0.30, 0.36);
      g.bevel(M.x0 + 0.9, wallH / 2, pz, 0.9, wallH / 2, 0.65, 0.08);
      g.use('hazard').tint(0.92, 0.78, 0.24);
      g.box(M.x0 - 0.02, 1.4, pz, 0.04, 1.1, 0.55, FACE.nx);
      k.noClimb(() => k.collide(M.x0 + 0.9, wallH / 2, pz, 0.92, wallH / 2, 0.68, 'metal'));
    }
    // Roof steel cross-truss spanning E-W across each bay divider
    k.truss(M.x0 + 1.2, wallH - 0.8, pz, M.x1 - 1.2, wallH - 0.8, pz, 1.0, 0.9, 'steelDark', 0.09);
  }
  // Overhead yellow industrial gantry crane beam running N-S down the garage centerline
  g.use('paintYellow').tint(0.90, 0.72, 0.20);
  g.bevel((M.x0 + M.x1) / 2, wallH - 2.1, (M.z0 + M.z1) / 2, 0.45, 0.42, (M.z1 - M.z0) / 2 - 2, 0.05);

  // Sloped/bevelled dark-steel workshop roof slab + green accent fascia strip
  k.noClimb(() => {
    k.block('steelDark', M.x0 - 1.2, wallH, M.z0 - 1.0, M.x1 + 1.0, wallH + 0.9, M.z1 + 1.0, 0.14);
  });
  g.use('emissiveWhite').tint(0.28, 1.0, 0.56);
  g.box(M.x0 - 1.24, wallH + 0.45, (M.z0 + M.z1) / 2, 0.05, 0.14, (M.z1 - M.z0) / 2, FACE.nx);
  g.tint(1);

  // Painted yellow bay outlines & overhead workshop lamps inside each of the 5 bays
  for (let i = 0; i < bayCount; i++) {
    const bz = M.z0 + wallT + (i + 0.5) * baySpan;
    bayMarks(k, (M.x0 + M.x1) / 2, 0, bz, Math.PI, 6.2, 14.0, PROVING_PALETTE.paintYellow);
    k.lampBar((M.x0 + M.x1) / 2, wallH - 0.3, bz, Math.PI / 2, 6.0, i % 2 === 0 ? 'white' : 'orange', 48, 34);
  }

  spec.plan?.blocks.push({ x0: M.x0, z0: M.z0, x1: M.x1, z1: M.z1 });
}

export function buildDrivingCourse(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const D = DRIVING_COURSE_SPEC;

  // Compacted driving course tarmac/gravel apron (avoiding ditch & bowl cutouts, which have their own heightfields)
  groundPatch(k, 'dirt', [0.22, 0.26, 0.27], D.area.x0, D.area.z0, D.area.x1, wz(808), LAYER.crust, 36);
  groundPatch(k, 'dirt', [0.22, 0.26, 0.27], D.area.x0, wz(896), D.area.x1, D.area.z1, LAYER.crust, 36);

  // 1. Rounded-rectangle oval track
  buildOvalTrack(k);

  // 2. S, M, L curved north-facing launch ramps
  for (const r of D.ramps) {
    const x0 = r.cx - r.width / 2;
    const x1 = r.cx + r.width / 2;
    const z0 = r.cz - r.length / 2;
    const z1 = r.cz + r.length / 2;
    curvedVehicleRamp(k, x0, z0, x1, z1, r.height, 'N', 'concrete', PROVING_PALETTE.concreteApron);
    // Illuminated size tag beside south approach
    g.use('steelDark').tint(0.28, 0.32, 0.38);
    g.bevel(x1 + 1.4, 0.9, z1 + 1.2, 0.12, 0.9, 0.12, 0.03);
    g.tint(1);
    k.push(x1 + 1.4, 2.0, z1 + 1.2, 0);
    placeKioskPlate(k, `RAMP ${r.label}`, AREA_COLORS.driving, 0, 0, 0.14, 2.0, 0.62);
    k.pop();
    spec.plan?.decks.push({ x0, z0, x1, z1 });
  }

  // 3. Gap Jump: take-off ramp -> recessed smooth-exit ditch -> landing ramp
  const G = D.gapJump;
  curvedVehicleRamp(k, G.takeoff.x0, G.takeoff.z0, G.takeoff.x1, G.takeoff.z1, G.takeoffHeight, 'E', 'concrete', PROVING_PALETTE.concretePad);
  curvedVehicleRamp(k, G.landing.x0, G.landing.z0, G.landing.x1, G.landing.z1, G.landingHeight, 'W', 'concrete', PROVING_PALETTE.concretePad);

  // Recessed ditch heightfield filling DRIVING_DITCH_RECT (smooth 20-deg ramps on all 4 sides so vehicles drive right out)
  {
    const dRect = G.ditch;
    const depth = G.ditchDepth;
    const rim = 10.5; // 3.8 m drop over 10.5 m -> max slope ~24 deg (normal.y >= 0.91)
    const yFn = (x: number, z: number): number => {
      const dx = Math.min(x - dRect.x0, dRect.x1 - x);
      const dz = Math.min(z - dRect.z0, dRect.z1 - z);
      const tx = Math.max(0, Math.min(1, dx / rim));
      const tz = Math.max(0, Math.min(1, dz / rim));
      const sx = 0.5 * (1 - Math.cos(Math.PI * tx));
      const sz = 0.5 * (1 - Math.cos(Math.PI * tz));
      return -depth * sx * sz;
    };
    heightfield(k, dRect.x0, dRect.z0, dRect.x1, dRect.z1, 20, 14, yFn, 'dirt', [0.20, 0.23, 0.27], 'dirt', {
      vox: false,
      shadeByHeight: 0.04,
    });
    // Painted hazard stripes bordering the ditch lip
    g.use('hazard').tint(0.92, 0.78, 0.24);
    g.box((dRect.x0 + dRect.x1) / 2, LAYER.paint, dRect.z0 - 0.5, (dRect.x1 - dRect.x0) / 2, 0.004, 0.35, FACE.py);
    g.box((dRect.x0 + dRect.x1) / 2, LAYER.paint, dRect.z1 + 0.5, (dRect.x1 - dRect.x0) / 2, 0.004, 0.35, FACE.py);
    g.tint(1);
  }

  // 4. Smooth 42 m Radial Driving Bowl (filling DRIVING_BOWL_RECT cutout cleanly with zero edge seam!)
  {
    const B = D.bowl;
    const [bcx, bcz] = B.center;
    const R = B.radius;
    const rFlat = B.flatRadius;
    const depth = B.depth;
    const yFn = (x: number, z: number): number => {
      const r = Math.hypot(x - bcx, z - bcz);
      if (r >= R) return 0;
      if (r <= rFlat) return -depth;
      const t = (r - rFlat) / (R - rFlat);
      return -depth * 0.5 * (1 + Math.cos(Math.PI * t));
    };
    heightfield(
      k,
      bcx - R,
      bcz - R,
      bcx + R,
      bcz + R,
      28,
      28,
      yFn,
      'concrete',
      [0.36, 0.42, 0.48],
      'concrete',
      { vox: false, shadeByHeight: 0.032 },
    );
    // Crisp green rim ring at y = 0 + white inner floor ring at y = -depth + flush emerald glow ring so bowl reads from 200 m
    groundRing(k, bcx, bcz, R - 0.8, R + 0.6, LAYER.paint, 'paintWhite', PROVING_PALETTE.paintGreen, 48);
    groundRing(k, bcx, bcz, R - 0.1, R + 0.7, LAYER.mark + 0.01, 'emissiveWhite', [0.22, 1.0, 0.54], 32);
    groundRing(k, bcx, bcz, rFlat - 0.6, rFlat, -depth + 0.04, 'paintWhite', PROVING_PALETTE.paintWhite, 32);
    k.light(bcx, 12, bcz, PROVING_PALETTE.floodGreen, 52, 50);
  }

  // 5. Crush Row: 5 weathered bevelled car hulks along x 88..110, y 904..987
  const hulkColors: readonly Rgb[] = [
    [0.54, 0.28, 0.24],
    [0.28, 0.38, 0.48],
    [0.44, 0.46, 0.32],
    [0.56, 0.44, 0.28],
    [0.34, 0.38, 0.44],
  ];
  D.crushRow.hulks.forEach((h, idx) => {
    carHulk(k, h.at[0], h.at[2], h.yaw, hulkColors[idx % hulkColors.length]!);
  });

  // 5b. Destructible Driving Props (10 explosive fuel barrels + 5 timber barricades + 1 test shack = 16 objects)
  // Placed along Crush Row east flank (dx 126..134, dy 922..976) and Skidpad north rim (dx 172..248, dy 996..1002),
  // clear of all PROVING_ENEMY_VEHICLE_SPAWNS, hulks, rolling hills, bowl, and slalom.
  spec.barrels(wx(126), 0, wz(922), 3, 1.25);
  spec.barrels(wx(126), 0, wz(962), 3, 1.25);
  spec.stall(wx(134), wz(942), Math.PI / 2, 0, [0.85, 0.52, 0.22]);
  spec.stall(wx(134), wz(976), Math.PI / 2, 0, [0.24, 0.72, 0.44]);
  spec.barrels(wx(172), 0, wz(998), 2, 1.3);
  spec.barrels(wx(228), 0, wz(998), 2, 1.3);
  spec.stall(wx(186), wz(1002), 0, 0, [0.90, 0.72, 0.22]);
  spec.stall(wx(200), wz(1002), 0, 0, [0.24, 0.78, 0.46]);
  spec.stall(wx(214), wz(1002), 0, 0, [0.90, 0.72, 0.22]);
  spec.shack(wx(248), wz(996), -0.25, 'planks', 0, [0.36, 0.56, 0.42]);

  // 6. Rolling Hills: 3 smooth rows across x 150..310, y 900..960
  {
    const H = D.rollingHills.rect;
    const w = H.x1 - H.x0;
    const d = H.z1 - H.z0;
    const amp = D.rollingHills.amplitude;
    const yFn = (x: number, z: number): number => {
      const u = (x - H.x0) / w;
      const v = (z - H.z0) / d;
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      // Smooth boundary taper so hills blend seamlessly to y = 0 on all 4 sides
      const envU = Math.sin(Math.PI * u);
      const envV = Math.sin(Math.PI * v);
      const env = Math.pow(envU * envV, 0.65);
      // 3 rows along Z, 5 moguls along X (max slope ~19 deg, super smooth for all 6 vehicles)
      const waveZ = 0.5 - 0.5 * Math.cos(v * Math.PI * 2 * 3);
      const waveX = 0.55 + 0.45 * Math.sin(u * Math.PI * 2 * 4.5 + Math.floor(v * 3) * 1.1);
      return amp * env * waveZ * waveX;
    };
    heightfield(k, H.x0, H.z0, H.x1, H.z1, 40, 16, yFn, 'dirt', [0.30, 0.33, 0.35], 'dirt', {
      vox: false,
      shadeByHeight: 0.08,
    });
  }

  // 7. Open Lot skidpad around (200, 1046)
  {
    const L = D.openLot.rect;
    const [lcx, lcz] = D.openLot.center;
    groundPatch(k, 'concrete', PROVING_PALETTE.concreteApron, L.x0, L.z0, L.x1, L.z1, LAYER.apron, 24);
    groundRing(k, lcx, lcz, 21.5, 22.3, LAYER.paint, 'paintWhite', PROVING_PALETTE.paintWhite, 36);
    groundRing(k, lcx, lcz, 10.5, 11.2, LAYER.paint, 'paintWhite', PROVING_PALETTE.paintGreen, 28);
    groundRing(k, lcx, lcz, 21.9, 22.5, LAYER.mark + 0.01, 'emissiveWhite', [0.22, 1.0, 0.54], 24);
  }

  // 8. Slalom Cones at y 1086 / 1102, x 112..296
  {
    const S = D.slalom;
    for (let i = 0; i < S.count; i++) {
      const cx = S.x0 + ((S.x1 - S.x0) * i) / (S.count - 1);
      slalomCone(k, cx, S.zNorth);
      slalomCone(k, cx, S.zSouth);
    }
  }

  // 8b. Aerial night readability markers on Oval outer perimeter and S/M/L ramp launch lips (flush, zero colliders)
  {
    const O = D.oval.rect;
    g.use('emissiveWhite').tint(0.24, 1.0, 0.56);
    for (let ox = O.x0 + 36; ox <= O.x1 - 36; ox += 32) {
      g.box(ox, LAYER.mark + 0.015, O.z0 + 0.6, 4.2, 0.004, 0.45, FACE.py);
      g.box(ox, LAYER.mark + 0.015, O.z1 - 0.6, 4.2, 0.004, 0.45, FACE.py);
    }
    for (let oz = O.z0 + 44; oz <= O.z1 - 44; oz += 36) {
      g.box(O.x0 + 0.6, LAYER.mark + 0.015, oz, 0.45, 0.004, 4.2, FACE.py);
      g.box(O.x1 - 0.6, LAYER.mark + 0.015, oz, 0.45, 0.004, 4.2, FACE.py);
    }
    for (const r of D.ramps) {
      g.box(r.cx, r.height + 0.04, r.cz - r.length / 2 + 0.4, r.width / 2 - 0.4, 0.04, 0.42, FACE.py);
    }
    g.box(G.takeoff.x1 - 0.4, G.takeoffHeight + 0.04, (G.takeoff.z0 + G.takeoff.z1) / 2, 0.42, 0.04, (G.takeoff.z1 - G.takeoff.z0) / 2 - 0.4, FACE.py);
    g.box(G.landing.x0 + 0.4, G.landingHeight + 0.04, (G.landing.z0 + G.landing.z1) / 2, 0.42, 0.04, (G.landing.z1 - G.landing.z0) / 2 - 0.4, FACE.py);
    g.tint(1);
  }

  // 9. Motor Pool Garage
  buildMotorPoolGarage(k, spec);

  // Driving course night floodlights (placed off track and landing zones)
  floodlightMast(k, wx(42), wz(753), 16, Math.PI / 2, 'white', 58, 56);
  floodlightMast(k, wx(338), wz(842), 16, -Math.PI / 2, 'green', 56, 54);
  floodlightMast(k, wx(42), wz(980), 16, Math.PI / 2, 'white', 54, 54);
  floodlightMast(k, wx(342), wz(1080), 16, -Math.PI / 2, 'green', 54, 54);
}

// ---------------------------------------------------------------------------
// 7. Parkour Course (sized strictly from `src/player/tuning.ts` MOVE numbers)
// ---------------------------------------------------------------------------

/** Illuminated start/finish arch portal for Parkour. */
function parkourPortal(k: Kit, x: number, z: number, yaw: number, mat: 'emissivePurple' | 'emissiveCyan', label: string, color: string): void {
  const g = k.geo;
  const hw = 4.2;
  const h = 5.4;
  k.push(x, 0, z, yaw);
  for (const s of [-1, 1]) {
    g.use('steelDark').tint(0.24, 0.28, 0.35);
    g.bevel(s * hw, h / 2, 0, 0.45, h / 2, 0.55, 0.08);
    g.use(mat === 'emissivePurple' ? 'emissiveMagenta' : 'emissiveCyan').tint(1, 1, 1);
    g.box(s * (hw - 0.48), h / 2, 0, 0.06, h / 2 - 0.3, 0.22);
    k.noClimb(() => k.collide(s * hw, h / 2, 0, 0.48, h / 2, 0.58, 'metal'));
  }
  g.use('steelDark').tint(0.24, 0.28, 0.35);
  g.bevel(0, h + 0.35, 0, hw + 0.6, 0.38, 0.62, 0.08);
  // Floor stripe
  g.use('paintWhite').tint(0.92, 0.94, 0.98);
  g.box(0, LAYER.paint, 0, hw - 0.5, 0.004, 0.45, FACE.py);
  g.tint(1);
  k.pop();

  k.push(x, h + 1.25, z, yaw);
  placeKioskPlate(k, label, color, 0, 0, 0.32, 4.2, 1.0);
  k.pop();
  k.light(x, 4.8, z, mat === 'emissivePurple' ? PROVING_PALETTE.floodPurple : PROVING_PALETTE.floodCyan, 30, 22);
}

export function buildParkour(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const P = PARKOUR_SPEC;

  // Concrete parkour yard pad + crisp purple guide lane markings
  groundPatch(k, 'concreteDark', [0.28, 0.30, 0.36], P.area.x0, P.area.z0, P.area.x1, P.area.z1, LAYER.apron, 24);
  g.use('paintWhite').tint(PROVING_PALETTE.paintPurple[0], PROVING_PALETTE.paintPurple[1], PROVING_PALETTE.paintPurple[2]);
  // Outbound north lane (y = 714) & return south lane (y = 778) guide strips
  g.box(wx(908), LAYER.paint, wz(714), 130, 0.004, 0.24, FACE.py);
  g.box(wx(928), LAYER.paint, wz(778), 110, 0.004, 0.24, FACE.py);
  g.tint(1);

  // 0. Start Gate at (778, 714), facing west toward Hub (player runs east +X through it)
  parkourPortal(k, P.startGate[0], P.startGate[2], -Math.PI / 2, 'emissivePurple', 'START', AREA_COLORS.parkour);

  // 1. Vault Line around (838, 714): 4 sequential vault barriers sized to MOVE.vaultMinRise (0.5..1.35) & vaultMaxDepth (2.6)
  {
    const vz = P.vaultLine[2];
    const vaults: readonly { x: number; h: number; depth: number }[] = [
      { x: wx(818), h: 1.05, depth: 0.55 },
      { x: wx(830), h: 1.12, depth: 0.95 },
      { x: wx(843), h: 1.18, depth: 1.45 },
      { x: wx(858), h: 1.22, depth: 2.00 },
    ];
    for (const v of vaults) {
      k.block('panel', v.x - v.depth / 2, 0, vz - 4.0, v.x + v.depth / 2, v.h, vz + 4.0, 0.07);
      // Purple top vault-lip guide stripe
      g.use('paintWhite').tint(0.76, 0.44, 1.0);
      g.box(v.x, v.h + 0.01, vz, v.depth / 2 - 0.04, 0.008, 3.8, FACE.py);
      g.use('paintYellow').tint(0.94, 0.80, 0.22);
      g.box(v.x - v.depth / 2 - 2.2, LAYER.paint, vz, 0.14, 0.004, 3.8, FACE.py);
    }
    g.tint(1);
  }

  // 2. Slide Tunnel around (898, 714): 3 sequential low-clearance steel slide gates (bottom y = 1.18 m; crouchHeight = 1.0, standHeight = 1.8)
  {
    const sz = P.slideTunnel[2];
    const gates: readonly { x: number; len: number }[] = [
      { x: wx(882), len: 3.4 },
      { x: wx(898), len: 4.8 },
      { x: wx(915), len: 5.8 },
    ];
    for (const sg of gates) {
      const x0 = sg.x - sg.len / 2;
      const x1 = sg.x + sg.len / 2;
      // Overhead low tunnel slab (y = 1.18..2.10) on solid side jambs leaving a 7.2 m wide clear slide lane
      k.block('steelDark', x0, 1.18, sz - 4.2, x1, 2.15, sz + 4.2, 0.07);
      k.block('steelDark', x0, 0, sz - 4.2, x1, 1.18, sz - 3.6, 0.05);
      k.block('steelDark', x0, 0, sz + 3.6, x1, 1.18, sz + 4.2, 0.05);
      // High-visibility hazard clearance lip facing west (approach side)
      g.use('hazard').tint(0.95, 0.80, 0.24);
      g.box(x0 - 0.03, 1.32, sz, 0.04, 0.14, 3.6, FACE.nx);
      g.use('emissiveMagenta').tint(0.86, 0.42, 1.0);
      g.box(sg.x, 1.16, sz, sg.len / 2 - 0.2, 0.02, 0.12, FACE.ny);
    }
    g.tint(1);
  }

  // 3. Wall-Run Gaps around (958, 714): elevated y = 2.0 deck -> 3 staggered opposing wall-run panels (3.8 m corridor, 14 m panels)
  {
    const wz0 = P.wallRunGaps[2];
    // Approach ramp from y = 0 up to y = 2.0 launch deck
    k.ramp(wx(927), wz0, 0, wx(935), wz0, 2.0, 6.4, 'concrete', 0.4, false);
    k.floor('concrete', wx(935), wz0 - 3.4, wx(942), wz0 + 3.4, 2.0, 2.0, 4);
    // 3 alternating tall wall-run billboards spaced along x = 944..996 (single wall run = 21.6 m, chimney kick = 3.8 m)
    const panels: readonly { x0: number; x1: number; side: -1 | 1 }[] = [
      { x0: wx(944), x1: wx(960), side: -1 },
      { x0: wx(958), x1: wx(976), side: 1 },
      { x0: wx(974), x1: wx(992), side: -1 },
    ];
    for (const pn of panels) {
      const pz = wz0 + pn.side * 2.2; // 4.4 m center-to-center, 0.6 m thick -> 3.8 m clear corridor!
      k.block('panel', pn.x0, 1.4, pz - 0.3, pn.x1, 7.2, pz + 0.3, 0.06);
      // Support stilts down to ground
      k.block('steelDark', pn.x0 + 0.4, 0, pz - 0.3, pn.x0 + 1.2, 1.4, pz + 0.3, 0.04);
      k.block('steelDark', pn.x1 - 1.2, 0, pz - 0.3, pn.x1 - 0.4, 1.4, pz + 0.3, 0.04);
      // Glowing purple run-line painted horizontally at player chest height (y = 3.6)
      const faceZ = pz - pn.side * 0.32;
      g.use('emissiveMagenta').tint(0.84, 0.42, 1.0);
      g.box((pn.x0 + pn.x1) / 2, 3.6, faceZ, (pn.x1 - pn.x0) / 2 - 0.4, 0.12, 0.03);
    }
    // Exit landing deck at y = 2.0 with ramp down toward Climb Tower
    k.floor('concrete', wx(993), wz0 - 3.6, wx(1004), wz0 + 3.6, 2.0, 2.0, 4);
    k.ramp(wx(1004), wz0, 2.0, wx(1012), wz0, 0, 6.4, 'concrete', 0.4, false);
    g.tint(1);
  }

  // 4. Climb Tower at (1036, 738): 24 x 24 m stepped mantle & wall-climb tower up to y = 14.0 m (no implants needed!)
  {
    const [tx, , tz] = P.climbTower;
    // Central structural core rising to y = 14.0 m (walkable crown deck)
    k.block('concrete', tx - 5.5, 0, tz - 5.5, tx + 5.5, 14.0, tz + 5.5, 0.14);
    // Spiralling climbable mantle tiers wrapping around the core (every vertical step <= 2.6 m < jump+mantle 3.2 m!)
    const ledges: readonly [number, number, number, number, number][] = [
      // [x0, z0, x1, z1, topY]
      [tx - 11.5, tz - 6.0, tx - 5.5, tz - 0.5, 2.2], // West entry step (y = 2.2)
      [tx - 11.5, tz - 0.5, tx - 5.5, tz + 5.5, 4.8], // SW tier (y = 4.8)
      [tx - 5.5, tz + 5.5, tx + 0.5, tz + 11.5, 7.4], // South tier (y = 7.4)
      [tx + 0.5, tz + 5.5, tx + 6.0, tz + 11.5, 10.0], // SE tier (y = 10.0)
      [tx + 5.5, tz - 0.5, tx + 11.5, tz + 5.5, 12.6], // East tier (y = 12.6 -> step onto y = 14.0 crown!)
    ];
    for (const [lx0, lz0, lx1, lz1, ly] of ledges) {
      k.block('panel', lx0, 0, lz0, lx1, ly, lz1, 0.08);
      g.use('paintWhite').tint(0.80, 0.46, 1.0);
      g.box((lx0 + lx1) / 2, ly + 0.015, (lz0 + lz1) / 2, (lx1 - lx0) / 2 - 0.25, 0.008, (lz1 - lz0) / 2 - 0.25, FACE.py);
    }
    // Crown safety rail on north/east edges + south-west exit ramp/step deck toward Bunny-Hop strip
    k.rail([tx - 5.3, 14.0, tz - 5.3, tx + 5.3, 14.0, tz - 5.3, tx + 5.3, 14.0, tz + 5.3]);
    // Safe drop-down intermediate ledge on SW side (y = 7.0 -> 3.0 -> ground at bunny-hop entry)
    k.block('concreteDark', tx - 11.5, 0, tz + 5.5, tx - 5.5, 3.0, tz + 11.5, 0.08);
    g.use('emissiveMagenta').tint(0.84, 0.42, 1.0);
    g.box(tx, 14.1, tz - 5.55, 5.2, 0.14, 0.06, FACE.nz);
    g.tint(1);
    k.light(tx, 16.5, tz, PROVING_PALETTE.floodPurple, 44, 34);
    spec.plan?.blocks.push({ x0: tx - 11.5, z0: tz - 6.0, x1: tx + 11.5, z1: tz + 11.5 });
  }

  // 5. Bunny-Hop Strip around (958, 778): 7 stepping-stone pads running East->West (gaps 4.8..5.4 m < single jump 7.3 m)
  {
    const bz = P.bunnyHopStrip[2];
    const xs = [wx(1002), wx(991), wx(980), wx(969), wx(958), wx(947), wx(936)];
    const hs = [1.0, 1.4, 1.8, 1.3, 1.7, 1.2, 0.9];
    for (let i = 0; i < xs.length; i++) {
      const bx = xs[i]!;
      const bh = hs[i]!;
      k.block('concrete', bx - 2.6, 0, bz - 2.8, bx + 2.6, bh, bz + 2.8, 0.08);
      g.use('paintWhite').tint(0.32, 0.90, 1.0);
      g.box(bx, bh + 0.015, bz, 2.2, 0.008, 2.4, FACE.py);
    }
    g.tint(1);
  }

  // 6. Jump-Jet Tower at (898, 778): 4 cantilevered platforms at y = 6, 12, 18, 24 m; central spire is `noClimb`!
  {
    const [jx, , jz] = P.jumpJetTower;
    // Tall sleek octagonal no-climb central spire (y = 0..24 m) — cannot be wall-climbed without Jump-Jet!
    k.noClimb(() => {
      k.block('steelDark', jx - 2.4, 0, jz - 2.4, jx + 2.4, 24.0, jz + 2.4, 0.18);
    });
    // Vertical neon energy strips running up the spire
    g.use('emissiveCyan').tint(0.32, 0.92, 1.0);
    g.box(jx, 12.0, jz - 2.45, 0.16, 11.6, 0.05, FACE.nz);
    g.box(jx, 12.0, jz + 2.45, 0.16, 11.6, 0.05, FACE.pz);
    g.box(jx - 2.45, 12.0, jz, 0.05, 11.6, 0.16, FACE.nx);
    g.box(jx + 2.45, 12.0, jz, 0.05, 11.6, 0.16, FACE.px);

    // 4 cantilevered Jump-Jet landing pads alternating around the spire every 6.0 m (y = 6, 12, 18, 24 m)
    const tiers: readonly { dx: number; dz: number; y: number }[] = [
      { dx: 5.0, dz: 0, y: 6.0 },
      { dx: 0, dz: -5.0, y: 12.0 },
      { dx: -5.0, dz: 0, y: 18.0 },
      { dx: 0, dz: 0, y: 24.0 },
    ];
    for (const t of tiers) {
      const pw = t.y === 24 ? 5.6 : 3.4;
      k.noClimb(() => {
        k.floor('steel', jx + t.dx - pw, jz + t.dz - pw, jx + t.dx + pw, jz + t.dz + pw, t.y, 0.55, 3);
      });
      g.use('emissiveMagenta').tint(0.86, 0.44, 1.0);
      g.box(jx + t.dx, t.y - 0.15, jz + t.dz - pw - 0.03, pw - 0.2, 0.10, 0.04, FACE.nz);
      g.box(jx + t.dx, t.y - 0.15, jz + t.dz + pw + 0.03, pw - 0.2, 0.10, 0.04, FACE.pz);
    }
    // Crown aviation beacon
    g.use('emissiveCyan').tint(0.35, 0.95, 1.0);
    g.bevel(jx, 25.0, jz, 0.65, 0.65, 0.65, 0.12);
    g.tint(1);
    k.light(jx, 26.5, jz, PROVING_PALETTE.floodCyan, 48, 38);
    spec.plan?.blocks.push({ x0: jx - 6, z0: jz - 6, x1: jx + 6, z1: jz + 6 });
  }

  // 7. Finish Gate at (838, 778), facing east toward Jump-Jet tower
  parkourPortal(k, P.finishGate[0], P.finishGate[2], Math.PI / 2, 'emissiveCyan', 'FINISH', AREA_COLORS.hub);

  // Parkour perimeter floodlights
  floodlightMast(k, wx(748), wz(628), 15, Math.PI * 0.25, 'white', 52, 48);
  floodlightMast(k, wx(1064), wz(628), 15, -Math.PI * 0.25, 'white', 52, 48);
  floodlightMast(k, wx(912), wz(800), 15, Math.PI, 'white', 52, 48);

  spec.plan?.decks.push({ x0: P.area.x0, z0: P.area.z0, x1: P.area.x1, z1: P.area.z1 });
}

// ---------------------------------------------------------------------------
// 8. Mid Berm (between Hub row and Shooting Range, with road gap x 470..500)
// ---------------------------------------------------------------------------

export function buildMidBerm(k: Kit, spec: MapSpec): void {
  const B = MID_BERM_SPEC;
  // West segment (dx 430..470)
  earthBerm(k, B.x0, B.z0, B.gapX0, B.z1, B.height, 'x', {
    tint: PROVING_PALETTE.bermEarth,
    retainingSkirt: true,
    solidBackstop: true,
  });
  // East segment (dx 500..1075)
  earthBerm(k, B.gapX1, B.z0, B.x1, B.z1, B.height, 'x', {
    tint: PROVING_PALETTE.bermEarth,
    retainingSkirt: true,
    solidBackstop: true,
  });
  // Concrete flanking cheek piers framing the road gap at x 470..500
  const g = k.geo;
  for (const gx of [B.gapX0 - 0.8, B.gapX1 + 0.8]) {
    g.use('concreteDark').tint(0.36, 0.40, 0.46);
    g.bevel(gx, 2.2, (B.z0 + B.z1) / 2, 1.0, 2.2, (B.z1 - B.z0) / 2 + 0.2, 0.14);
    g.use('hazard').tint(0.94, 0.78, 0.24);
    g.box(gx, 1.6, B.z0 - 0.24, 0.8, 0.4, 0.04, FACE.nz);
    g.box(gx, 1.6, B.z1 + 0.24, 0.8, 0.4, 0.04, FACE.pz);
  }
  g.tint(1);
  spec.plan?.blocks.push({ x0: B.x0, z0: B.z0, x1: B.gapX0, z1: B.z1 });
  spec.plan?.blocks.push({ x0: B.gapX1, z0: B.z0, x1: B.x1, z1: B.z1 });
}

// ---------------------------------------------------------------------------
// 9. Shooting Range (Range House + Blank Screen, 6 Lanes, Booths 1/3/5, Hex Gun Pads 2/4/6,
//    10..400 m Distance Lines/Boards, 75/250 m Moving-Target Rails, 2 Emplacement Pads, 18 m Solid Backstop)
// ---------------------------------------------------------------------------

export function buildShootingRange(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const S = SHOOTING_RANGE_SPEC;
  const RH = S.rangeHouse;
  const fireX = S.firingLineX;

  // Firing apron concrete slab (behind and up to the firing line)
  groundPatch(k, 'concrete', PROVING_PALETTE.concreteApron, S.area.x0, S.area.z0, fireX + 8, S.area.z1, LAYER.apron, 24);
  // Downrange graded turf/gravel field up to backstop berm
  groundPatch(k, 'dirt', [0.22, 0.25, 0.28], fireX + 8, wz(896), S.backstopBerm.rect.x0, wz(1154), LAYER.crust, 36);

  // --- Range House (dx 440..496, dy 900..1152 -> 56 x 252 m, open east toward the firing line!) ---
  const rhH = 8.4;
  const wallT = 1.4;
  // West, North, and South walls (wide north entry portals from Range road & kiosk 5)
  k.block('concrete', RH.x0, 0, RH.z0, RH.x0 + wallT, rhH, RH.z1, 0.12);
  k.wall(RH.x0 + wallT, RH.z0 + wallT / 2, RH.x1, RH.z0 + wallT / 2, 0, rhH, {
    thick: wallT,
    mat: 'concrete',
    back: true,
    openings: [
      { u0: 10, u1: 22, v0: 0, v1: 4.5, frame: true },
      { u0: 34, u1: 48, v0: 0, v1: 4.5, frame: true },
    ],
  });
  k.block('concrete', RH.x0 + wallT, 0, RH.z1 - wallT, RH.x1, rhH, RH.z1, 0.12);
  // East colonnade columns spaced cleanly between the lanes so view east is wide open
  for (let i = 0; i <= 6; i++) {
    const cz = RH.z0 + ((RH.z1 - RH.z0) * i) / 6;
    k.column(RH.x1 - 0.8, cz, 0, rhH, 1.2, 'steelDark');
  }
  // Overhanging Range House roof canopy + red safety fascia strip
  k.noClimb(() => {
    k.block('concreteDark', RH.x0 - 0.8, rhH, RH.z0 - 1.0, RH.x1 + 4.0, rhH + 0.9, RH.z1 + 1.0, 0.14);
  });
  g.use('emissiveRed').tint(1.0, 0.26, 0.24);
  g.box(RH.x1 + 4.04, rhH + 0.45, (RH.z0 + RH.z1) / 2, 0.05, 0.14, (RH.z1 - RH.z0) / 2, FACE.px);
  g.tint(1);
  // Interior Range House ceiling lamps
  for (let lz = RH.z0 + 24; lz <= RH.z1 - 24; lz += 42) {
    k.lampBar((RH.x0 + RH.x1) / 2, rhH - 0.25, lz, Math.PI / 2, 7.0, 'white', 52, 42);
  }

  // --- Big Blank Wall Screen facing the lanes (Phase 3 hit-readout canvas mount) ---
  {
    const sc = S.screen;
    const [scx, scy, scz] = sc.center;
    const sw = sc.width;
    const sh = sc.height;
    // Heavy bevelled dark steel bezel mounted cleanly along the Range House east roof fascia / gantry frame
    g.use('steelDark').tint(0.18, 0.22, 0.28);
    g.bevel(scx + 3.6, scy + 5.2, scz, 0.48, sh / 2 + 0.45, sw / 2 + 0.65, 0.10);
    // Blank matte dark-slate readout screen face looking east (+X) toward the firing line & downrange
    g.use('panel').tint(0.06, 0.09, 0.14);
    g.box(scx + 4.10, scy + 5.2, scz, 0.04, sh / 2, sw / 2, FACE.px);
    // Subtle corner LED status brackets so the blank screen reads clearly as an active display awaiting telemetry
    g.use('emissiveRed').tint(1.0, 0.30, 0.26);
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        g.box(scx + 4.15, scy + 5.2 + sy * (sh / 2 + 0.22), scz + sz * (sw / 2 + 0.35), 0.04, 0.14, 0.9, FACE.px);
      }
    }
    g.tint(1);
  }

  // --- Firing Line (dx = 540) ---
  g.use('paintRed').tint(0.92, 0.24, 0.22);
  g.box(fireX, LAYER.paint, wz(1025), 0.55, 0.004, 126, FACE.py);
  g.use('paintWhite').tint(0.90, 0.93, 0.98);
  g.box(fireX - 1.2, LAYER.paint, wz(1025), 0.22, 0.004, 126, FACE.py);
  g.tint(1);

  // --- 6 Lanes (y 900..1150): Booths on lanes 1, 3, 5; Raised Hex Gun Pads on lanes 2, 4, 6 ---
  for (const lane of S.lanes) {
    // Subtle alternating lane striping downrange
    if (lane.lane % 2 === 0) {
      groundPatch(k, 'dirt', [0.19, 0.22, 0.26], fireX + 8, lane.z0, S.backstopBerm.rect.x0, lane.z1, LAYER.crust + 0.004, 36);
    }
    // White lane boundary line downrange
    g.use('paintWhite').tint(0.70, 0.75, 0.82);
    g.box((fireX + wx(950)) / 2, LAYER.paint, lane.z0, (wx(950) - fireX) / 2, 0.004, 0.16, FACE.py);
    if (lane.lane === 6) {
      g.box((fireX + wx(950)) / 2, LAYER.paint, lane.z1, (wx(950) - fireX) / 2, 0.004, 0.16, FACE.py);
    }

    if (lane.boothAt) {
      // Shooting booth at firing line (lanes 1, 3, 5): concrete shooting bench + side baffles + overhead steel canopy
      const [bx, , bz] = lane.boothAt;
      k.push(bx, 0, bz, 0);
      // Waist-high bevelled concrete/steel firing counter (y = 0..1.05 m)
      g.use('concreteDark').tint(0.32, 0.36, 0.42);
      g.bevel(0, 0.50, 0, 0.55, 0.50, 4.6, 0.06);
      g.use('steel').tint(0.42, 0.48, 0.56);
      g.bevel(0.08, 1.04, 0, 0.68, 0.06, 4.8, 0.03);
      k.collide(0, 0.54, 0, 0.65, 0.54, 4.7, 'concrete');
      // Acoustic side blast baffles
      for (const s of [-1, 1]) {
        g.use('panel').tint(0.34, 0.39, 0.46);
        g.bevel(-1.4, 1.45, s * 5.0, 2.2, 1.45, 0.18, 0.05);
        k.noClimb(() => k.collide(-1.4, 1.45, s * 5.0, 2.2, 1.45, 0.20, 'metal'));
      }
      // Canopy roof over booth
      g.use('steelDark').tint(0.24, 0.28, 0.35);
      g.bevel(-1.2, 3.35, 0, 2.6, 0.14, 5.4, 0.06);
      g.use('emissiveWhite').tint(0.90, 0.95, 1.0);
      g.box(-0.6, 3.18, 0, 0.16, 0.03, 3.6, FACE.ny);
      k.noClimb(() => k.collide(-1.2, 3.35, 0, 2.6, 0.14, 5.4, 'metal'));
      g.tint(1);
      k.pop();
      k.light(bx - 1.0, 2.9, bz, PROVING_PALETTE.floodCool, 22, 16);
    }

    if (lane.gunPadAt) {
      // Raised hexagonal gun pad at x = 520 (lanes 2, 4, 6; empty for phase 3 mounted guns)
      hexGunPad(k, lane.gunPadAt[0], lane.gunPadAt[2], 6.4, 0.55);
    }
  }
  g.tint(1);

  // --- Distance Lines & Standing Number Boards (10, 25, 50, 100, 150, 200, 300, 400 m) ---
  for (const d of S.distances) {
    // Painted white distance stripe spanning all 6 lanes
    g.use('paintWhite').tint(0.86, 0.90, 0.96);
    g.box(d.x, LAYER.paint, wz(1025), 0.28, 0.004, 125, FACE.py);
    // Flush crimson aerial distance beacons along north & south range flanks for major range lines
    if (d.metres >= 50) {
      g.use('emissiveRed').tint(1.0, 0.28, 0.24);
      g.box(d.x, LAYER.mark + 0.015, wz(900), 0.45, 0.004, 3.8, FACE.py);
      g.box(d.x, LAYER.mark + 0.015, wz(1150), 0.45, 0.004, 3.8, FACE.py);
      if (d.metres === 100 || d.metres === 200 || d.metres === 300 || d.metres === 400) {
        g.box(d.x, LAYER.mark + 0.015, wz(1025), 0.32, 0.004, 10.0, FACE.py);
      }
    }
    // Standing bevelled range marker board on the north lane margin facing west toward the firing line
    const bz = wz(894);
    g.use('steelDark').tint(0.26, 0.30, 0.36);
    g.bevel(d.x, 1.4, bz, 0.14, 1.4, 0.14, 0.03);
    g.tint(1);
    k.push(d.x, 2.75, bz, -Math.PI / 2);
    placeKioskPlate(k, `${d.metres}M`, AREA_COLORS.range, 0, 0, 0.16, 3.4, 1.0);
    k.pop();
  }

  // --- Two Moving-Target Rails across all 6 lanes at 75 m (dx 615) and 250 m (dx 790) ---
  for (const rail of S.targetRails) {
    const rLen = rail.z1 - rail.z0;
    const rCz = (rail.z0 + rail.z1) / 2;
    // Low concrete recessed track bed
    g.use('concreteDark').tint(0.26, 0.30, 0.36);
    g.bevel(rail.x, 0.10, rCz, 1.15, 0.10, rLen / 2, 0.05);
    // Twin brushed steel I-beam guide rails
    g.use('steel').tint(0.56, 0.62, 0.70);
    g.box(rail.x - 0.45, 0.24, rCz, 0.08, 0.08, rLen / 2);
    g.box(rail.x + 0.45, 0.24, rCz, 0.08, 0.08, rLen / 2);
    // Parked unwired motorized target carriage plinth at north end
    g.use('steelDark').tint(0.24, 0.28, 0.34);
    g.bevel(rail.x, 0.55, rail.z0 + 3.0, 0.85, 0.30, 1.8, 0.06);
    g.use('emissiveRed').tint(1.0, 0.28, 0.24);
    g.box(rail.x - 0.86, 0.55, rail.z0 + 3.0, 0.04, 0.12, 1.2, FACE.nx);
    g.tint(1);
  }

  // --- Two Empty Enemy Emplacement Pads at (690, 962) and (840, 1087) ---
  for (const pad of S.emplacementPads) {
    concretePad(k, pad.at[0], pad.at[2], pad.radius, 'red');
    spec.plan?.decks.push({
      x0: pad.at[0] - pad.radius,
      z0: pad.at[2] - pad.radius,
      x1: pad.at[0] + pad.radius,
      z1: pad.at[2] + pad.radius,
    });
  }

  // --- Tall, Solid Backstop Berm (dx 962..990, dy 880..1165, 18 m tall — stops bullets, rockets & grenades) ---
  const bs = S.backstopBerm;
  earthBerm(k, bs.rect.x0, bs.rect.z0, bs.rect.x1, bs.rect.z1, bs.height, 'z', {
    tint: PROVING_PALETTE.bermEarth,
    crestFraction: 0.24,
    solidBackstop: true,
    retainingSkirt: true,
  });
  // Warning red crest marker beacons along top of the 18 m backstop
  g.use('emissiveRed').tint(1.0, 0.22, 0.18);
  for (let bz = bs.rect.z0 + 25; bz <= bs.rect.z1 - 25; bz += 55) {
    g.bevel((bs.rect.x0 + bs.rect.x1) / 2, bs.height + 0.45, bz, 0.45, 0.45, 0.45, 0.08);
  }
  g.tint(1);

  // --- Safety Strip (dx 990..1075): graded gravel buffer + red/white safety bollards ---
  groundPatch(k, 'dirt', [0.18, 0.20, 0.24], S.safetyStrip.x0, S.safetyStrip.z0, S.safetyStrip.x1, S.safetyStrip.z1, LAYER.crust, 36);
  for (let bz = wz(880); bz <= wz(1150); bz += 30) {
    g.use('concreteDark').tint(0.32, 0.36, 0.42);
    g.bevel(wx(1030), 0.55, bz, 0.28, 0.55, 0.28, 0.05);
    g.use('paintRed').tint(0.92, 0.24, 0.22);
    g.box(wx(1030), 0.92, bz, 0.29, 0.14, 0.29, FACE.sides);
  }
  g.tint(1);

  // Downrange illumination floodlight masts along north & south range flanks
  for (const fx of [wx(545), wx(665), wx(815), wx(940)]) {
    floodlightMast(k, fx, wz(882), 18, 0, 'white', 62, 68);
    floodlightMast(k, fx, wz(1164), 18, Math.PI, 'white', 62, 68);
  }

  spec.plan?.blocks.push({ x0: RH.x0, z0: RH.z0, x1: RH.x1, z1: RH.z1 });
  spec.plan?.blocks.push({ x0: bs.rect.x0, z0: bs.rect.z0, x1: bs.rect.x1, z1: bs.rect.z1 });
}

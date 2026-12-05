/**
 * Northern half of "The Sandbox" (`proving_ground`):
 * - Bombing Range (target rings, Mock Town lot, curved convoy road, 4 air-defence pads, blast berm)
 * - Airfield (500 x 44 m east-west runway modelled on Airbase, taxiway, apron, open-north hangar, 3 jet spots)
 * - Helipad (4 x 22 m pads using faultline's `helipadMarks`)
 * - Observation Bunker (128 x 34 m concrete hall with north viewing slit + east operations wing)
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { placeKioskPlate } from '../../kit/neonSign';
import { bayMarks, groundPatch, helipadMarks, LAYER } from '../faultline/parts';
import type { MapSpec } from '../spec';
import { concretePad, curvedRoad, earthBerm, floodlightMast, groundRing } from './parts';
import {
  AIRFIELD_SPEC,
  AREA_COLORS,
  BOMBING_RANGE_SPEC,
  BUNKER_SPEC,
  HELIPAD_SPEC,
  PROVING_PALETTE,
  wx,
  wz,
} from './plan';

/** Angled reinforced concrete jet blast deflector wall (matches Airbase style). */
function jetBlastDeflector(k: Kit, x: number, z: number, yaw: number, width = 14): void {
  const g = k.geo;
  const hw = width / 2;
  k.push(x, 0, z, yaw);
  g.use('concrete').tint(0.50, 0.54, 0.60);
  g.quad(-hw, 0, 1.4, hw, 0, 1.4, hw, 3.4, -0.7, -hw, 3.4, -0.7);
  g.quad(hw, 0, -1.3, -hw, 0, -1.3, -hw, 3.4, -0.7, hw, 3.4, -0.7);
  g.tri(-hw, 0, -1.3, -hw, 0, 1.4, -hw, 3.4, -0.7);
  g.tri(hw, 0, 1.4, hw, 0, -1.3, hw, 3.4, -0.7);
  g.use('concreteDark').tint(0.36, 0.40, 0.46);
  for (const rx of [-hw * 0.68, 0, hw * 0.68]) {
    g.bevel(rx, 1.45, -1.0, 0.34, 1.45, 0.48, 0.06);
  }
  g.use('hazard').tint(0.92, 0.78, 0.24);
  g.box(0, 3.44, -0.7, hw, 0.12, 0.24);
  g.tint(1);
  k.noClimb(() => k.collide(0, 1.7, 0, hw, 1.7, 1.3, 'concrete'));
  k.pop();
}

// ---------------------------------------------------------------------------
// 1. Bombing Range
// ---------------------------------------------------------------------------

export function buildBombingRange(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const B = BOMBING_RANGE_SPEC;

  // Compacted testing range earth surface
  groundPatch(k, 'dirt', [0.27, 0.29, 0.31], B.area.x0, B.area.z0, B.area.x1, B.area.z1, LAYER.crust, 48);

  // Two painted bullseye target ring complexes (radii 20 / 48 / 78 m)
  for (const t of B.targetRings) {
    const [cx, cz] = t.center;
    groundRing(k, cx, cz, t.radii[2] - 2.2, t.radii[2], LAYER.paint, 'paintWhite', [0.84, 0.86, 0.90], 56);
    groundRing(k, cx, cz, t.radii[1] - 1.8, t.radii[1], LAYER.paint, 'paintYellow', PROVING_PALETTE.paintYellow, 48);
    groundRing(k, cx, cz, t.radii[0] - 1.4, t.radii[0], LAYER.paint, 'paintRed', PROVING_PALETTE.paintRed, 36);
    // Center bullseye crosshair
    g.use('paintWhite').tint(0.92, 0.94, 0.98);
    g.box(cx, LAYER.mark, cz, 14, 0.004, 0.75, FACE.py);
    g.box(cx, LAYER.mark, cz, 0.75, 0.004, 14, FACE.py);
    // Low flush amber navigation strobes at cardinal outer ring points + segmented emissive ring accents (read clearly from jet altitude!)
    g.use('emissiveOrange').tint(1.0, 0.68, 0.22);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      g.bevel(cx + Math.cos(a) * (t.radii[2] + 1.4), 0.22, cz + Math.sin(a) * (t.radii[2] + 1.4), 0.75, 0.22, 0.75, 0.08);
    }
    // 12 flush amber arc markers on the 78 m outer ring + 8 on the 48 m middle ring
    for (let i = 0; i < 12; i++) {
      const a0 = (i / 12) * Math.PI * 2;
      const a1 = ((i + 0.42) / 12) * Math.PI * 2;
      const r0 = t.radii[2] - 1.5;
      const r1 = t.radii[2] + 0.3;
      g.quad(
        cx + Math.cos(a0) * r0, LAYER.mark + 0.01, cz + Math.sin(a0) * r0,
        cx + Math.cos(a1) * r0, LAYER.mark + 0.01, cz + Math.sin(a1) * r0,
        cx + Math.cos(a1) * r1, LAYER.mark + 0.01, cz + Math.sin(a1) * r1,
        cx + Math.cos(a0) * r1, LAYER.mark + 0.01, cz + Math.sin(a0) * r1,
      );
    }
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 0.38) / 8) * Math.PI * 2;
      const r0 = t.radii[1] - 1.1;
      const r1 = t.radii[1] + 0.2;
      g.quad(
        cx + Math.cos(a0) * r0, LAYER.mark + 0.01, cz + Math.sin(a0) * r0,
        cx + Math.cos(a1) * r0, LAYER.mark + 0.01, cz + Math.sin(a1) * r0,
        cx + Math.cos(a1) * r1, LAYER.mark + 0.01, cz + Math.sin(a1) * r1,
        cx + Math.cos(a0) * r1, LAYER.mark + 0.01, cz + Math.sin(a0) * r1,
      );
    }
    // Crisp glowing red inner bullseye ring + center cross for 200 m CAS sight picture
    groundRing(k, cx, cz, t.radii[0] - 0.9, t.radii[0] + 0.1, LAYER.mark + 0.01, 'emissiveRed', [1.0, 0.28, 0.22], 24);
    g.use('emissiveRed').tint(1.0, 0.28, 0.22);
    g.box(cx, LAYER.mark + 0.015, cz, 8.0, 0.004, 0.45, FACE.py);
    g.box(cx, LAYER.mark + 0.015, cz, 0.45, 0.004, 8.0, FACE.py);
    g.tint(1);
    k.light(cx, 16, cz, PROVING_PALETTE.floodWarm, 62, 58);
    spec.plan?.decks.push({ x0: cx - t.radii[2], z0: cz - t.radii[2], x1: cx + t.radii[2], z1: cz + t.radii[2] });
  }

  // Mock Town lot (x 414..696, y 136..312): flat & empty concrete/gravel pad ready for phase 3 destructibles
  const mt = B.mockTownLot;
  groundPatch(k, 'concreteDark', [0.30, 0.33, 0.38], mt.x0, mt.z0, mt.x1, mt.z1, LAYER.apron, 32);
  // Crisp yellow survey boundary outline + cross-street reference stripes
  g.use('paintYellow').tint(0.88, 0.74, 0.24);
  g.box((mt.x0 + mt.x1) / 2, LAYER.paint, mt.z0 + 0.6, (mt.x1 - mt.x0) / 2, 0.004, 0.45, FACE.py);
  g.box((mt.x0 + mt.x1) / 2, LAYER.paint, mt.z1 - 0.6, (mt.x1 - mt.x0) / 2, 0.004, 0.45, FACE.py);
  g.box(mt.x0 + 0.6, LAYER.paint, (mt.z0 + mt.z1) / 2, 0.45, 0.004, (mt.z1 - mt.z0) / 2, FACE.py);
  g.box(mt.x1 - 0.6, LAYER.paint, (mt.z0 + mt.z1) / 2, 0.45, 0.004, (mt.z1 - mt.z0) / 2, FACE.py);
  // Corner survey beacon plinths + flush glowing amber L-brackets (low & clear of lot interior)
  for (const [sx, dx] of [[mt.x0 - 1.5, 1], [mt.x1 + 1.5, -1]] as const) {
    for (const [sz, dz] of [[mt.z0 - 1.5, 1], [mt.z1 + 1.5, -1]] as const) {
      g.use('concreteDark').tint(0.32, 0.36, 0.42);
      g.bevel(sx, 0.35, sz, 0.65, 0.35, 0.65, 0.08);
      g.use('emissiveOrange').tint(1.0, 0.68, 0.22);
      g.box(sx, 0.80, sz, 0.42, 0.18, 0.42);
      // Aerial corner L-bracket framing the Mock Town urban strike zone
      const cx0 = dx > 0 ? mt.x0 + 5.5 : mt.x1 - 5.5;
      const cz0 = dz > 0 ? mt.z0 + 0.9 : mt.z1 - 0.9;
      g.box(cx0, LAYER.mark + 0.01, cz0, 5.5, 0.004, 0.55, FACE.py);
      const cx1 = dx > 0 ? mt.x0 + 0.9 : mt.x1 - 0.9;
      const cz1 = dz > 0 ? mt.z0 + 5.5 : mt.z1 - 5.5;
      g.box(cx1, LAYER.mark + 0.01, cz1, 0.55, 0.004, 5.5, FACE.py);
    }
  }
  g.tint(1);
  spec.plan?.decks.push({ x0: mt.x0, z0: mt.z0, x1: mt.x1, z1: mt.z1 });

  // Curved convoy road across the south bombing range
  curvedRoad(k, B.convoyCurve.p0, B.convoyCurve.p1, B.convoyCurve.p2, B.convoyCurve.width, 32, LAYER.road);

  // 4 empty concrete air-defence pads (SAM, FLAK, MORTAR, RADAR)
  for (const pad of B.airDefensePads) {
    concretePad(k, pad.at[0], pad.at[2], pad.radius, 'amber');
    // Flush amber/red aerial perimeter ring so pilots can identify active air-defence pads from 200 m
    groundRing(k, pad.at[0], pad.at[2], pad.radius + 0.4, pad.radius + 1.15, LAYER.mark + 0.01, 'emissiveOrange', [1.0, 0.56, 0.18], 16);
    // Small lit stencil post just south of each pad
    g.use('steelDark').tint(0.28, 0.32, 0.38);
    g.bevel(pad.at[0], 0.9, pad.at[2] + pad.radius + 2.2, 0.14, 0.9, 0.14, 0.03);
    g.tint(1);
    k.push(pad.at[0], 2.0, pad.at[2] + pad.radius + 2.2, 0);
    placeKioskPlate(k, pad.label, AREA_COLORS.bombing, 0, 0, 0.16, 2.2, 0.65);
    k.pop();
    spec.plan?.decks.push({
      x0: pad.at[0] - pad.radius,
      z0: pad.at[2] - pad.radius,
      x1: pad.at[0] + pad.radius,
      z1: pad.at[2] + pad.radius,
    });
  }

  // Low earth blast berm along y 404..416 (full bombing range width, smooth walkable/drivable 20 deg slopes)
  const berm = B.blastBerm;
  earthBerm(k, berm.x0, berm.z0, berm.x1, berm.z1, berm.height, 'x', {
    tint: PROVING_PALETTE.bermSand,
    crestFraction: 0.22,
    walkable: true,
  });

  // Perimeter range floodlight masts (spaced widely so bombs/jets have total air clearance)
  floodlightMast(k, wx(48), wz(396), 16, 0.4, 'orange', 55, 58);
  floodlightMast(k, wx(1052), wz(396), 16, -0.4, 'orange', 55, 58);
  floodlightMast(k, wx(414), wz(332), 14, Math.PI, 'orange', 48, 52);
  floodlightMast(k, wx(696), wz(332), 14, Math.PI, 'orange', 48, 52);
}

// ---------------------------------------------------------------------------
// 2. Airfield (500 x 44 m E-W Runway, Taxiway, Apron, Open-North Hangar, 3 Jet Spots)
// ---------------------------------------------------------------------------

export function buildAirfield(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const A = AIRFIELD_SPEC;
  const R = A.runway.rect;

  // Concrete apron & taxiway connector
  groundPatch(k, 'concrete', PROVING_PALETTE.concreteApron, A.apron.x0, A.apron.z0, A.apron.x1, A.apron.z1, LAYER.apron, 24);
  groundPatch(k, 'concrete', PROVING_PALETTE.concreteApron, A.taxiway.x0, A.taxiway.z0, A.taxiway.x1, A.taxiway.z1, LAYER.apron, 12);

  // Main East-West Asphalt Runway (500 x 44 m) + concrete overrun blast pads (20 m each end)
  groundPatch(k, 'asphalt', PROVING_PALETTE.asphaltRunway, R.x0, R.z0, R.x1, R.z1, LAYER.road, 24);
  groundPatch(k, 'concreteDark', PROVING_PALETTE.concreteDark, R.x0 - 20, R.z0, R.x0, R.z1, LAYER.apron, 16);
  groundPatch(k, 'concreteDark', PROVING_PALETTE.concreteDark, R.x1, R.z0, R.x1 + 20, R.z1, LAYER.apron, 16);

  // Flush runway markings (NO colliders, modelled on Airbase)
  const mkY = LAYER.paint;
  const cz = A.runway.centerZ;
  const cx = A.runway.centerX;
  g.use('paintWhite').tint(0.92, 0.94, 0.98);
  // Solid north & south runway edge lines
  g.box(cx, mkY, R.z0 + 1.2, 248, 0.004, 0.40, FACE.py);
  g.box(cx, mkY, R.z1 - 1.2, 248, 0.004, 0.40, FACE.py);
  // Dashed east-west centerline
  for (let x = R.x0 + 34; x <= R.x1 - 34; x += 22) {
    g.box(x, mkY, cz, 6.2, 0.004, 0.44, FACE.py);
  }
  // White threshold piano-key bars at West (x0 + 11) and East (x1 - 11)
  for (const tx of [R.x0 + 11, R.x1 - 11]) {
    for (let i = -5; i <= 5; i++) {
      if (i === 0) continue;
      g.box(tx, mkY, cz + i * 3.5, 7.6, 0.004, 0.78, FACE.py);
    }
  }
  // Aiming-point touchdown blocks (80 m inset from each threshold)
  for (const ax of [R.x0 + 82, R.x1 - 82]) {
    g.box(ax, mkY, cz - 10.5, 11.0, 0.004, 2.4, FACE.py);
    g.box(ax, mkY, cz + 10.5, 11.0, 0.004, 2.4, FACE.py);
  }
  // Overrun yellow hazard bars on blast pads
  g.use('paintYellow').tint(0.95, 0.80, 0.22);
  g.box(R.x0 - 10, mkY, cz, 1.0, 0.004, 16.5, FACE.py);
  g.box(R.x1 + 10, mkY, cz, 1.0, 0.004, 16.5, FACE.py);

  // Yellow taxiway guidance centerline from apron & hangar through taxiway onto runway
  const taxiX = (A.taxiway.x0 + A.taxiway.x1) / 2;
  g.box(taxiX, mkY, (A.taxiway.z0 + A.apron.z0 + 14) / 2, 0.34, 0.004, 15, FACE.py);
  g.box((A.apron.x0 + A.apron.x1) / 2, mkY, A.apron.z0 + 4.5, (A.apron.x1 - A.apron.x0) / 2 - 12, 0.004, 0.34, FACE.py);

  // Low-profile glowing runway edge lights (NO colliders so wings never snag!)
  for (let x = R.x0; x <= R.x1; x += 25) {
    const distEnd = Math.min(x - R.x0, R.x1 - x);
    const mat: Mat = distEnd <= 5 ? (x < cx ? 'emissiveCyan' : 'emissiveRed')
      : distEnd <= 100 ? 'emissiveOrange'
      : 'emissiveWhite';
    g.use(mat).tint(1, 1, 1);
    g.box(x, 0.14, R.z0 - 1.3, 0.72, 0.14, 0.45);
    g.box(x, 0.14, R.z1 + 1.3, 0.72, 0.14, 0.45);
  }
  // Flush glowing runway centerline guide strips (y = LAYER.mark, zero colliders — unmistakable from 200 m!)
  g.use('emissiveWhite').tint(0.76, 0.90, 1.0);
  for (let x = R.x0 + 34; x <= R.x1 - 34; x += 22) {
    g.box(x, LAYER.mark + 0.01, cz, 4.4, 0.004, 0.52, FACE.py);
  }
  // West threshold glowing green approach bar & East stop-end glowing red threshold bar (flush on deck)
  g.use('emissiveWhite').tint(0.24, 1.0, 0.56);
  g.box(R.x0 + 2.0, LAYER.mark + 0.015, cz, 1.1, 0.004, 19.5, FACE.py);
  for (const ax of [R.x0 - 8, R.x0 - 16]) {
    g.box(ax, LAYER.mark + 0.015, cz, 0.75, 0.004, 8.5, FACE.py);
  }
  g.use('emissiveRed').tint(1.0, 0.24, 0.20);
  g.box(R.x1 - 2.0, LAYER.mark + 0.015, cz, 1.1, 0.004, 19.5, FACE.py);
  for (const ax of [R.x1 + 8, R.x1 + 16]) {
    g.box(ax, LAYER.mark + 0.015, cz, 0.75, 0.004, 8.5, FACE.py);
  }
  // Taxiway blue edge beacons
  g.use('emissiveCyan').tint(0.35, 0.88, 1.0);
  for (const tz of [A.taxiway.z0 + 3, A.taxiway.z0 + 8, A.taxiway.z0 + 13]) {
    g.box(A.taxiway.x0 - 0.8, 0.14, tz, 0.26, 0.14, 0.26);
    g.box(A.taxiway.x1 + 0.8, 0.14, tz, 0.26, 0.14, 0.26);
  }
  g.tint(1);

  // --- Hardened Open-North Aircraft Hangar (x 98..196, y 534..580 -> 98 x 46 m, open toward runway!) ---
  const H = A.hangar;
  const hCx = (H.x0 + H.x1) / 2;
  const hCz = (H.z0 + H.z1) / 2;
  const wallT = 2.2;
  const wallH = 14.2;

  // West, East, and South reinforced concrete hangar walls (South wall has 2 wide service doors)
  k.block('concrete', H.x0, 0, H.z0, H.x0 + wallT, wallH, H.z1, 0.14);
  k.block('concrete', H.x1 - wallT, 0, H.z0, H.x1, wallH, H.z1, 0.14);
  k.wall(H.x0 + wallT, H.z1 - wallT / 2, H.x1 - wallT, H.z1 - wallT / 2, 0, wallH, {
    thick: wallT,
    mat: 'concrete',
    back: true,
    openings: [
      { u0: 18, u1: 28, v0: 0, v1: 5.2, frame: true },
      { u0: 66, u1: 76, v0: 0, v1: 5.2, frame: true },
    ],
  });

  // Central steel mega-pier dividing the 98 m front into two 44 m clear-span jet bays (fits even B-1B Lancer!)
  k.block('steelDark', hCx - 1.4, 0, H.z0, hCx + 1.4, wallH + 1.2, H.z0 + 4.8, 0.10);
  // Exterior bevelled concrete buttresses along West, East, and South walls
  g.use('concreteDark').tint(0.36, 0.40, 0.46);
  for (let bz = H.z0 + 6; bz <= H.z1 - 6; bz += 10) {
    g.bevel(H.x0 - 1.0, 5.8, bz, 1.1, 5.8, 0.85, 0.12);
    g.bevel(H.x1 + 1.0, 5.8, bz, 1.1, 5.8, 0.85, 0.12);
  }
  for (let bx = H.x0 + 12; bx <= H.x1 - 12; bx += 16) {
    g.bevel(bx, 5.8, H.z1 + 1.0, 0.9, 5.8, 1.1, 0.12);
  }

  // Arched steel-ribbed roof spanning North->South (46 m deep) at y = 14.2..17.6 m
  const archZ: readonly [number, number][] = [
    [H.z0, 14.2],
    [H.z0 + 11.5, 16.8],
    [hCz, 17.8],
    [H.z1 - 11.5, 16.8],
    [H.z1, 14.2],
  ];
  const roofThick = 1.1;
  for (let i = 0; i < archZ.length - 1; i++) {
    const [za, ya] = archZ[i]!;
    const [zb, yb] = archZ[i + 1]!;
    const dz = zb - za;
    const dy = yb - ya;
    const segLen = Math.hypot(dz, dy);
    const roll = Math.atan2(dy, dz);
    const mz = (za + zb) / 2;
    const my = (ya + yb) / 2 + roofThick * 0.5;
    k.push(hCx, my, mz, 0, 0, -roll);
    g.use('concreteDark').tint(0.34, 0.38, 0.44);
    g.box(0, 0, 0, (H.x1 - H.x0) / 2 + 0.5, roofThick / 2, segLen / 2 + 0.35);
    g.use('steelDark').tint(0.24, 0.28, 0.34);
    g.box(0, -roofThick / 2 - 0.06, 0, (H.x1 - H.x0) / 2 - 1.8, 0.08, segLen / 2);
    k.noClimb(() => k.collide(0, 0, 0, (H.x1 - H.x0) / 2 + 0.3, roofThick / 2, segLen / 2 + 0.25, 'concrete'));
    k.pop();
  }

  // Heavy steel header truss across the open north portal (y = 14.0..15.6) + glowing cyan & hazard clearance strips
  k.truss(H.x0 + 1.5, 14.8, H.z0 + 0.8, H.x1 - 1.5, 14.8, H.z0 + 0.8, 1.3, 1.5, 'steelDark', 0.12);
  g.use('hazard').tint(0.95, 0.80, 0.22);
  g.box(hCx, 14.05, H.z0 - 0.05, (H.x1 - H.x0) / 2 - 2.4, 0.24, 0.08, FACE.nz);
  g.use('emissiveCyan').tint(0.35, 0.92, 1.0);
  g.box(H.x0 + wallT + 0.06, 7.0, H.z0 + 0.2, 0.12, 6.6, 0.12);
  g.box(H.x1 - wallT - 0.06, 7.0, H.z0 + 0.2, 0.12, 6.6, 0.12);
  g.box(hCx - 1.46, 7.0, H.z0 + 0.2, 0.12, 6.6, 0.12);
  g.box(hCx + 1.46, 7.0, H.z0 + 0.2, 0.12, 6.6, 0.12);
  // Red aviation obstruction beacons on hangar roof corners
  g.use('emissiveRed').tint(1.0, 0.20, 0.16);
  for (const rx of [H.x0 + 1, hCx, H.x1 - 1]) {
    g.box(rx, 15.6, H.z0 + 0.5, 0.38, 0.38, 0.38);
    g.box(rx, 15.6, H.z1 - 0.5, 0.38, 0.38, 0.38);
  }
  // Interior painted yellow bay guidelines
  g.use('paintYellow').tint(0.92, 0.78, 0.22);
  for (const bx of [H.x0 + 25, H.x1 - 25]) {
    g.box(bx, LAYER.paint, hCz, 0.35, 0.004, 19, FACE.py);
  }
  g.tint(1);

  // High-bay interior hangar lights
  for (const lx of [H.x0 + 24, H.x1 - 24]) {
    k.lampBar(lx, 14.5, hCz - 8, 0, 8.0, 'white', 64, 48);
    k.lampBar(lx, 14.5, hCz + 8, 0, 8.0, 'orange', 56, 44);
  }

  // --- 3 Jet Parking Spots (232,557), (272,557), (312,557) facing north toward runway ---
  for (const spot of A.jetSpots) {
    const [sx, , sz] = spot.at;
    // bayMarks uses local +X as nose direction -> yaw = Math.PI / 2 points local +X to world -Z (north)
    bayMarks(k, sx, 0, sz, Math.PI / 2, 11.5, 13.5, PROVING_PALETTE.paintYellow);
    // Low cyan guidance strobe posts at north exit
    g.use('emissiveCyan').tint(0.35, 0.92, 1.0);
    g.box(sx - 11.5, 0.24, sz - 14.2, 0.22, 0.24, 0.22);
    g.box(sx + 11.5, 0.24, sz - 14.2, 0.22, 0.24, 0.22);
    g.tint(1);
    // Angled concrete jet blast deflector behind each spot (south edge, north stays wide open)
    jetBlastDeflector(k, sx, sz + 22, 0, 15);
    k.light(sx, 11, sz, PROVING_PALETTE.floodCool, 40, 34);
  }

  // Apron & runway floodlight masts (safely clear of the 44 m runway wingspan corridor)
  floodlightMast(k, wx(84), wz(584), 16, Math.PI * 0.85, 'white', 60, 52);
  floodlightMast(k, wx(342), wz(584), 16, -Math.PI * 0.85, 'white', 60, 52);
  floodlightMast(k, wx(460), wz(528), 14, Math.PI, 'cyan', 52, 48);
  floodlightMast(k, wx(576), wz(528), 14, Math.PI, 'white', 52, 48);

  // Minimap plan features
  spec.plan?.decks.push({ x0: R.x0, z0: R.z0, x1: R.x1, z1: R.z1 });
  spec.plan?.decks.push({ x0: A.apron.x0, z0: A.apron.z0, x1: A.apron.x1, z1: A.apron.z1 });
  spec.plan?.blocks.push({ x0: H.x0, z0: H.z0, x1: H.x0 + wallT, z1: H.z1 });
  spec.plan?.blocks.push({ x0: H.x1 - wallT, z0: H.z0, x1: H.x1, z1: H.z1 });
  spec.plan?.blocks.push({ x0: H.x0, z0: H.z1 - wallT, x1: H.x1, z1: H.z1 });
}

// ---------------------------------------------------------------------------
// 3. Helipad Yard (4 pads, radius 22 m, painted via faultline `helipadMarks`)
// ---------------------------------------------------------------------------

export function buildHelipad(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const H = HELIPAD_SPEC;

  // Concrete helipad deck
  groundPatch(k, 'concrete', PROVING_PALETTE.concreteApron, H.area.x0, H.area.z0, H.area.x1, H.area.z1, LAYER.apron, 24);
  // Subtle dark border trim framing the helipad yard
  g.use('paintYellow').tint(0.88, 0.74, 0.22);
  g.box((H.area.x0 + H.area.x1) / 2, LAYER.paint, H.area.z0 + 0.5, (H.area.x1 - H.area.x0) / 2, 0.004, 0.32, FACE.py);
  g.box((H.area.x0 + H.area.x1) / 2, LAYER.paint, H.area.z1 - 0.5, (H.area.x1 - H.area.x0) / 2, 0.004, 0.32, FACE.py);
  g.tint(1);

  for (const pad of H.pads) {
    const [px, , pz] = pad.at;
    // Slight darker concrete circle slab inside each pad for contrast
    g.use('concreteDark').tint(0.32, 0.36, 0.42);
    g.cyl(px, LAYER.apron, pz, px, LAYER.road, pz, H.radius + 1.0, H.radius + 0.6, 28, false, true);
    g.tint(1);
    // Faultline's `helipadMarks` paints the crisp ring, centre H, and 8 perimeter lamps!
    helipadMarks(k, px, LAYER.road - LAYER.apron, pz, H.radius, PROVING_PALETTE.paintWhite, 'emissiveCyan', true);
    // High-visibility flush cyan perimeter ring + glowing H bar for 200 m aerial night orientation
    groundRing(k, px, pz, H.radius - 0.3, H.radius + 0.45, LAYER.mark + 0.015, 'emissiveCyan', [0.32, 0.86, 1.0], 24);
    g.use('emissiveCyan').tint(0.38, 0.90, 1.0);
    g.box(px - 3.6, LAYER.mark + 0.018, pz, 0.55, 0.004, 5.2, FACE.py);
    g.box(px + 3.6, LAYER.mark + 0.018, pz, 0.55, 0.004, 5.2, FACE.py);
    g.box(px, LAYER.mark + 0.018, pz, 3.6, 0.004, 0.55, FACE.py);
    g.tint(1);
    k.light(px, 12, pz, PROVING_PALETTE.floodCyan, 42, 36);
  }

  // Illuminated wind-cone mast on NW corner of helipad yard (clear of all 4 rotor discs)
  const wxm = H.area.x0 + 8;
  const wzm = H.area.z0 + 8;
  g.use('steelDark').tint(0.30, 0.35, 0.42);
  g.cyl(wxm, 0, wzm, wxm, 9.5, wzm, 0.18, 0.10, 8, false, true);
  g.use('paintRed').tint(0.95, 0.42, 0.16);
  g.cyl(wxm + 0.2, 8.8, wzm, wxm + 3.0, 8.4, wzm, 0.45, 0.18, 8, false, false);
  g.use('emissiveRed').tint(1, 0.22, 0.18);
  g.box(wxm, 9.75, wzm, 0.24, 0.24, 0.24);
  g.tint(1);
  k.noClimb(() => k.collide(wxm, 4.75, wzm, 0.3, 4.75, 0.3, 'metal'));

  // 4 corner floodlight masts safely outside the rotor circles
  floodlightMast(k, H.area.x0 + 6, H.area.z1 - 6, 15, -Math.PI * 0.75, 'cyan', 52, 48);
  floodlightMast(k, H.area.x1 - 6, H.area.z1 - 6, 15, Math.PI * 0.75, 'cyan', 52, 48);
  floodlightMast(k, H.area.x0 + 6, H.area.z0 + 18, 15, -Math.PI * 0.25, 'white', 48, 46);
  floodlightMast(k, H.area.x1 - 6, H.area.z0 + 18, 15, Math.PI * 0.25, 'white', 48, 46);

  spec.plan?.decks.push({ x0: H.area.x0, z0: H.area.z0, x1: H.area.x1, z1: H.area.z1 });
}

// ---------------------------------------------------------------------------
// 4. Observation Bunker (walkable inside + panoramic north viewing slit + east operations wing)
// ---------------------------------------------------------------------------

export function buildObservationBunker(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const B = BUNKER_SPEC;
  const M = B.main;
  const E = B.eastWing;

  // Concrete apron under the Observation Bunker compound
  groundPatch(k, 'concrete', PROVING_PALETTE.concreteApron, B.area.x0, B.area.z0, B.area.x1, B.area.z1, LAYER.apron, 24);

  const wallT = 1.6;
  const wallH = 5.4;
  const roofT = 1.1;

  // --- Main Bunker Hall (x 868..996, y 446..480 -> 128 x 34 m) ---
  // North panoramic armored viewing slit wall (sill y = 0..1.18, slit y = 1.18..3.0, heavy brow y = 3.0..5.4)
  k.block('concrete', M.x0, 0, M.z0, M.x1, 1.18, M.z0 + wallT, 0.12);
  k.block('concrete', M.x0, 3.0, M.z0 - 0.6, M.x1, wallH, M.z0 + wallT, 0.14);
  // Sloped armored concrete mullions dividing the 128 m viewing slit into 8 bays
  for (let i = 0; i <= 8; i++) {
    const mx = M.x0 + 0.8 + ((M.x1 - M.x0 - 1.6) * i) / 8;
    k.block('concreteDark', mx - 0.85, 1.18, M.z0, mx + 0.85, 3.0, M.z0 + wallT, 0.08);
  }
  // Angled steel ballistic sill lip inside & outside
  g.use('steelDark').tint(0.28, 0.33, 0.40);
  g.bevel((M.x0 + M.x1) / 2, 1.22, M.z0 + wallT / 2, (M.x1 - M.x0) / 2 - 0.4, 0.06, wallT / 2 + 0.08, 0.03);
  g.tint(1);

  // South entrance wall with 3 wide 10 m portals for seamless entry & nav connectivity
  k.wall(M.x0, M.z1 - wallT / 2, M.x1, M.z1 - wallT / 2, 0, wallH, {
    thick: wallT,
    mat: 'concrete',
    back: true,
    openings: [
      { u0: 18, u1: 28, v0: 0, v1: 3.6, frame: true },
      { u0: 59, u1: 69, v0: 0, v1: 3.6, frame: true },
      { u0: 100, u1: 110, v0: 0, v1: 3.6, frame: true },
    ],
  });

  // West solid hardened cheek wall with exterior blast buttresses
  k.block('concrete', M.x0, 0, M.z0, M.x0 + wallT, wallH, M.z1, 0.14);
  g.use('concreteDark').tint(0.36, 0.40, 0.46);
  for (const bz of [M.z0 + 8, (M.z0 + M.z1) / 2, M.z1 - 8]) {
    g.bevel(M.x0 - 1.1, 2.5, bz, 1.2, 2.5, 1.0, 0.12);
  }

  // East dividing wall with wide 16 m interior archway into the East Operations Wing (kiosk 9)
  k.wall(M.x1 - wallT / 2, M.z0 + wallT, M.x1 - wallT / 2, M.z1 - wallT, 0, wallH, {
    thick: wallT,
    mat: 'concrete',
    back: true,
    openings: [{ u0: 7, u1: 23, v0: 0, v1: 3.8, frame: true }],
  });

  // Heavy overhanging concrete bunker roof slab
  k.noClimb(() => {
    k.block('concreteDark', M.x0 - 1.4, wallH, M.z0 - 1.8, M.x1 + 0.6, wallH + roofT, M.z1 + 1.0, 0.18);
  });
  // Glowing cyan trim bar along south bunker roof fascia
  g.use('emissiveCyan').tint(0.35, 0.90, 1.0);
  g.box((M.x0 + M.x1) / 2, wallH + 0.55, M.z1 + 1.04, (M.x1 - M.x0) / 2 - 2, 0.12, 0.05, FACE.pz);
  g.tint(1);

  // Stepped rear interior observation deck (y = 0.8 m along the south interior, with wide ramps/stairs)
  const deckX0 = M.x0 + 32;
  const deckX1 = M.x1 - 32;
  const deckZ0 = M.z1 - 12;
  const deckZ1 = M.z1 - wallT - 0.5;
  k.floor('concreteDark', deckX0, deckZ0, deckX1, deckZ1, 0.8, 0.8, 6);
  k.ramp(deckX0 - 3.6, (deckZ0 + deckZ1) / 2, 0, deckX0, (deckZ0 + deckZ1) / 2, 0.8, 5.0, 'steel', 0.3, false);
  k.ramp(deckX1 + 3.6, (deckZ0 + deckZ1) / 2, 0, deckX1, (deckZ0 + deckZ1) / 2, 0.8, 5.0, 'steel', 0.3, false);

  // --- Sheltered East Operations Wing (houses kiosk 9 BOMBING RANGE at (1024, 463)) ---
  // North viewing slit continues cleanly across the east wing
  k.block('concrete', E.x0, 0, E.z0, E.x1, 1.18, E.z0 + 1.2, 0.10);
  k.block('concrete', E.x0, 3.0, E.z0 - 0.4, E.x1, wallH, E.z0 + 1.2, 0.12);
  k.block('concreteDark', E.x1 - 1.2, 0, E.z0, E.x1, wallH, E.z0 + 8, 0.10);
  // Open south & south-east walkway so players walk effortlessly between the teleport pad (1040, 502) and kiosk 9 (1024, 463)
  k.column(E.x1 - 1.2, E.z1 - 1.2, 0, wallH, 1.3, 'concreteDark');
  k.column((E.x0 + E.x1) / 2, E.z1 - 1.2, 0, wallH, 1.3, 'concreteDark');
  k.noClimb(() => {
    k.block('concreteDark', E.x0, wallH, E.z0 - 1.4, E.x1 + 1.2, wallH + roofT, E.z1 + 1.0, 0.16);
  });

  // Interior warm amber & cool cyan tactical lighting along the bunker hall and east wing
  for (let lx = M.x0 + 16; lx <= M.x1 - 16; lx += 28) {
    k.lampBar(lx, wallH - 0.22, (M.z0 + M.z1) / 2, 0, 5.5, 'orange', 44, 32);
    k.light(lx, 2.4, (M.z0 + M.z1) / 2, PROVING_PALETTE.floodWarm, 72, 34);
  }
  k.lampBar((E.x0 + E.x1) / 2, wallH - 0.22, (E.z0 + E.z1) / 2, 0, 5.5, 'cyan', 42, 30);
  k.light((E.x0 + E.x1) / 2, 2.4, (E.z0 + E.z1) / 2, PROVING_PALETTE.floodCyan, 64, 30);

  // Roof communications dish & radar array silhouette atop main bunker
  const rY = wallH + roofT;
  g.use('steelDark').tint(0.28, 0.33, 0.40);
  g.cyl(M.x0 + 22, rY, (M.z0 + M.z1) / 2, M.x0 + 22, rY + 8.5, (M.z0 + M.z1) / 2, 0.26, 0.10, 8, false, true);
  g.cyl(M.x1 - 22, rY, (M.z0 + M.z1) / 2, M.x1 - 22, rY + 7.2, (M.z0 + M.z1) / 2, 0.24, 0.10, 8, false, true);
  g.use('emissiveRed').tint(1.0, 0.22, 0.18);
  g.box(M.x0 + 22, rY + 8.8, (M.z0 + M.z1) / 2, 0.28, 0.28, 0.28);
  g.box(M.x1 - 22, rY + 7.5, (M.z0 + M.z1) / 2, 0.28, 0.28, 0.28);
  g.tint(1);

  spec.plan?.blocks.push({ x0: M.x0, z0: M.z0, x1: M.x1, z1: M.z1 });
  spec.plan?.decks.push({ x0: E.x0, z0: E.z0, x1: E.x1, z1: E.z1 });
}

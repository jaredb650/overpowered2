/**
 * The Press Hall: 64 m by 48 m and 20 m tall, its floor 4 m below the door. The player comes in on a balcony with a stair
 * down at each end. Two stamping presses stand along the south wall, four roof pillars round the middle, and a bridge
 * crane crosses overhead with its hook 18 m above the floor (`press_titan_hook`): the Titan hangs there.
 *
 * The work lights are dead. An inspection ring over the drop and the red heat between the dies pick out the arena.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { machine } from '../../kit/props';
import type { MapSpec } from '../spec';
import { GATES, LV, PRESS, PRESS_BLOCKS, SPAWN_ZONES, SUMP_DEEP_ANCHORS, SUMP_DEEP_PLACES, type Block } from './plan';
import { cageLamp, ceiling, chain, floorGrate, GLOW, holeOf, hook, portal, solid, TONE, trim, wall } from './shell';
import { HALL_WINDOW } from './tallowLine';
import { SUMP_ANCHORS } from '../../../campaign/sump/ids';

const P = PRESS;
const F = P.floorY;
const TOP = P.ceil;
/** The hall's inner faces at its two gate walls, which stand half inside it. */
const FACE_N = P.z0 + 0.5;
const FACE_W = P.x0 + 0.5;
/** The bulkhead tunnel behind the exit. */
const TUNNEL = { x0: -100, x1: P.x0, z0: 2, z1: 10, top: F + GATES.pressExit.height } as const;
/** The crane: runway rails on the pillars' inner faces, and the bridge over the hook. */
const RUNWAY = { northZ: -2.6, southZ: 14.6, y: 14.9 } as const;

function shell(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  g.tint(TONE.sootDark[0] * 1.2, TONE.sootDark[1] * 1.2, TONE.sootDark[2] * 1.2);
  k.floor('concrete', P.x0 - 0.5, P.z0 - 0.5, P.x1 + 1, P.z1 + 1, F, 1, 4);
  g.tint(1);
  const big = { bay: 8, lift: 4 } as const;
  wall(k, P.x0 - 1, P.z0, P.x1 + 1, P.z0, F, TOP, [holeOf(GATES.pressBlastDoor), HALL_WINDOW], big);
  wall(k, P.x1 + 1, P.z1 + 0.5, P.x0 - 1, P.z1 + 0.5, F, TOP, [], big);
  wall(k, P.x1 + 0.5, P.z0 - 0.5, P.x1 + 0.5, P.z1 + 1, F, TOP, [], big);
  wall(k, P.x0, P.z1 + 1, P.x0, P.z0 - 0.5, F, TOP, [holeOf(GATES.pressExit)], big);
  ceiling(k, P.x0 - 1, P.z0 - 1, P.x1 + 1, P.z1 + 1, TOP);
  // Roof beams north to south, above the crane's runway.
  g.tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  for (const x of [-88, -72, -56, -40]) k.ibeam(x, TOP - 0.28, FACE_N, x, TOP - 0.28, P.z1, 0.56, 0.4, 'steelDark');
  g.tint(1);
  // Plate tracks worn into the floor from the stairs to the presses, and the hazard box where loads come down.
  g.use('steel').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  g.slab(-64, F + 0.008, 6, 6, 0.008, 6, 3, FACE.py);
  g.use('hazard').tint(0.55);
  for (const s of [-1, 1]) {
    g.box(-64, F + 0.02, 6 + s * 6.1, 6.2, 0.004, 0.1, FACE.py);
    g.box(-64 + s * 6.1, F + 0.02, 6, 0.1, 0.004, 6, FACE.py);
  }
  g.tint(1);
  portal(k, spec, GATES.pressBlastDoor, { jamb: 0.6, depth: 0.8, lineSide: 1 });
  spec.plan?.fills.push({ x0: P.x0, z0: P.z0, x1: P.x1, z1: P.z1, rgb: [0.26, 0.28, 0.34], label: 'THE PRESS HALL' });
}

/** The balcony inside the blast door, and a stair down at each end. */
function balcony(k: Kit, spec: MapSpec): void {
  const G = P.gantry;
  const g = k.geo;
  const d = TONE.steelDark;
  g.tint(TONE.steel[0], TONE.steel[1], TONE.steel[2]);
  k.floor('steel', G.x0, FACE_N, G.x1, G.z1, G.y, 0.4, 2);
  g.tint(1);
  // Edge beam and toe board along the open side; joists under; legs at the front.
  trim(k, 'steelDark', G.x0, G.y - 0.62, G.z1 - 0.16, G.x1, G.y + 0.12, G.z1, d, 0.03);
  g.use('steelDark').tint(d[0], d[1], d[2]);
  for (let x = G.x0 + 1; x < G.x1; x += 2) g.box(x, G.y - 0.52, (FACE_N + G.z1) / 2, 0.05, 0.12, (G.z1 - FACE_N) / 2 - 0.1, FACE.sides | FACE.ny);
  g.tint(1);
  for (const x of [G.x0 + 0.4, -60.6, -53.4, G.x1 - 0.4]) {
    solid(k, 'steelDark', x - 0.18, F, G.z1 - 0.5, x + 0.18, G.y - 0.4, G.z1 - 0.14, d, 0.04);
    trim(k, 'steelDark', x - 0.3, F, G.z1 - 0.62, x + 0.3, F + 0.1, G.z1 - 0.02, d, 0.02);
    k.geo.tint(d[0], d[1], d[2]);
    k.beam(x, G.y - 1.6, G.z1 - 0.32, x, G.y - 0.5, G.z1 - 1.9, 0.05, 0.05, 'steelDark');
    k.geo.tint(1);
  }
  k.rail([G.x0, G.y, G.z1, G.x1, G.y, G.z1]);
  k.rail([G.x0, G.y, -14, G.x0, G.y, G.z1]);
  k.rail([G.x1, G.y, -14, G.x1, G.y, G.z1]);
  // The stairs climb toward the balcony, so their risers face whoever is coming up.
  for (const s of PRESS_BLOCKS.filter(b => b.kind === 'stair')) {
    const west = s.x1 <= G.x0 + 0.01;
    const zc = (FACE_N + s.z1) / 2;
    k.geo.tint(TONE.steel[0], TONE.steel[1], TONE.steel[2]);
    k.stairs(west ? s.x0 : s.x1, zc, s.y0, west ? s.x1 : s.x0, zc, s.y1, s.z1 - FACE_N, 'steel', true);
    k.geo.tint(1);
    spec.plan?.decks.push({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1 });
  }
  spec.plan?.decks.push({ x0: G.x0, z0: G.z0, x1: G.x1, z1: G.z1 });
}

/**
 * A stamping press: bed, four columns, crown, and the ram come down onto its die, with the cylinder and accumulators on
 * top. The roof pillar beside it stands through its north edge, so the north pair of columns is set back past it.
 */
function press(k: Kit, spec: MapSpec, b: Block): void {
  const g = k.geo;
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const bed = b.y0 + 1.8, crown = 4.6;
  const green = TONE.pressGreen, d = TONE.pressDark;
  solid(k, 'steel', b.x0, b.y0, b.z0, b.x1, bed, b.z1, green, 0.16);
  solid(k, 'steel', b.x0, crown, b.z0, b.x1, b.y1, b.z1, green, 0.2);
  g.use('hazard').tint(0.6).box(cx, bed - 0.16, cz, (b.x1 - b.x0) / 2 + 0.006, 0.1, (b.z1 - b.z0) / 2 + 0.006, FACE.sides);
  // Stiffening ribs down the crown's long faces.
  g.use('steelDark').tint(d[0], d[1], d[2]);
  for (let x = b.x0 + 1; x < b.x1; x += 2) {
    g.bevel(x, (crown + b.y1) / 2, b.z0 - 0.07, 0.09, (b.y1 - crown) / 2 - 0.25, 0.09, 0.03);
    g.bevel(x, (crown + b.y1) / 2, b.z1 + 0.07, 0.09, (b.y1 - crown) / 2 - 0.25, 0.09, 0.03);
  }
  // Columns: bright rod, a nut top and bottom.
  for (const px of [b.x0 + 1.5, b.x1 - 1.5]) {
    for (const pz of [b.z0 + 3.1, b.z1 - 1.5]) {
      g.use('steel').tint(0.66, 0.7, 0.74).cyl(px, bed, pz, px, crown, pz, 0.78, 0.78, 16, false, false);
      g.use('steelDark').tint(d[0], d[1], d[2]);
      g.cyl(px, bed, pz, px, bed + 0.5, pz, 1.05, 1.05, 8, false, true);
      g.cyl(px, crown - 0.5, pz, px, crown, pz, 1.05, 1.05, 8, true, false);
      k.collidePrism(px, pz, bed, crown, 0.8, 10, 'metal');
    }
  }
  // Die on the bed, platen on the ram, a hand's width apart.
  const ix = (b.x1 - b.x0) / 2 - 2.8, iz = (b.z1 - b.z0) / 2 - 2.8;
  g.use('steelDark').tint(d[0] * 0.9, d[1] * 0.9, d[2] * 0.9).bevel(cx, (bed - 0.15 + bed + 1.85) / 2 - 0.0, cz + 0.6, ix - 0.2, 1.0, iz - 0.8, 0.08);
  g.use('steel').tint(TONE.steel[0], TONE.steel[1], TONE.steel[2]).bevel(cx, bed + 2.5, cz + 0.6, ix, 0.4, iz - 0.6, 0.08);
  g.use('steel').tint(0.66, 0.7, 0.74).cyl(cx, bed + 2.9, cz + 0.6, cx, crown, cz + 0.6, 1.9, 1.9, 20, false, false);
  g.use('steelDark').tint(d[0], d[1], d[2]).cyl(cx, crown - 0.4, cz + 0.6, cx, crown, cz + 0.6, 2.3, 2.3, 20, true, false);
  k.collide(cx, (bed + crown) / 2, cz + 0.6, ix, (crown - bed) / 2, iz - 0.6, 'metal');
  // On top: the main cylinder, and an accumulator either side with its line down the back.
  g.use('steel').tint(green[0], green[1], green[2]).cyl(cx, b.y1, cz + 0.6, cx, b.y1 + 2.4, cz + 0.6, 2.4, 2.4, 20, false, true);
  g.use('steelDark').tint(d[0], d[1], d[2]).cyl(cx, b.y1 + 2.4, cz + 0.6, cx, b.y1 + 2.7, cz + 0.6, 1.5, 1.5, 16, false, true);
  k.collidePrism(cx, cz + 0.6, b.y1, b.y1 + 2.4, 2.4, 12, 'metal');
  for (const s of [-1, 1]) {
    const ax = cx + s * 4.9;
    g.use('paintYellow').tint(0.44, 0.38, 0.16).cyl(ax, b.y1, cz + 2.6, ax, b.y1 + 2.8, cz + 2.6, 0.7, 0.7, 14, false, false);
    g.cyl(ax, b.y1 + 2.8, cz + 2.6, ax, b.y1 + 3.1, cz + 2.6, 0.7, 0.3, 14, false, true);
    g.use('rubber').tint(0.07).tube([ax, b.y1 + 0.5, cz + 3.3, ax, b.y1 + 0.5, b.z1 + 0.22, ax, b.y0 + 0.4, b.z1 + 0.22], 0.09, 6);
  }
  // The operator's stand on the arena side, with the press's one standby line.
  const west = b.x0 < -70;
  const sx = cx + (west ? -3.4 : 3.4), sz = b.z0 - 0.75;
  solid(k, 'steel', sx - 0.7, b.y0, sz - 0.4, sx + 0.7, b.y0 + 1.25, sz + 0.4, green, 0.06);
  trim(k, 'steelDark', sx - 0.62, b.y0 + 1.25, sz - 0.34, sx + 0.62, b.y0 + 1.42, sz + 0.2, d, 0.04);
  g.use('emissiveRed').tint(1).box(sx, b.y0 + 1.0, sz - 0.405, 0.4, 0.012, 0.004, FACE.nz);
  g.tint(1);
  // A ladder up the outer end.
  const lx = west ? b.x0 - 0.16 : b.x1 + 0.16;
  g.use('steelDark').tint(d[0], d[1], d[2]);
  for (const oz of [-0.25, 0.25]) g.box(lx, (b.y0 + b.y1) / 2 + 0.4, b.z1 - 3 + oz, 0.03, (b.y1 - b.y0) / 2 + 0.4, 0.03, FACE.sides | FACE.py);
  for (let y = b.y0 + 0.35; y < b.y1 + 0.7; y += 0.32) g.box(lx, y, b.z1 - 3, 0.02, 0.02, 0.25, FACE.all);
  g.tint(1);
  spec.plan?.blocks.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
}

/** A roof pillar: concrete, armoured at the foot, with the corbel that carries the crane's runway. */
function pillar(k: Kit, spec: MapSpec, b: Block): void {
  const g = k.geo;
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  solid(k, 'concrete', b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, TONE.soot, 0.14);
  trim(k, 'steelDark', b.x0 - 0.07, b.y0, b.z0 - 0.07, b.x1 + 0.07, b.y0 + 1.5, b.z1 + 0.07, TONE.steelDark, 0.05);
  g.use('hazard').tint(0.6).box(cx, b.y0 + 1.32, cz, (b.x1 - b.x0) / 2 + 0.075, 0.1, (b.z1 - b.z0) / 2 + 0.075, FACE.sides);
  g.tint(1);
  // The capital under the roof, and the corbel on the side that faces the middle of the hall.
  trim(k, 'concreteDark', b.x0 - 0.3, b.y1 - 0.8, b.z0 - 0.3, b.x1 + 0.3, b.y1, b.z1 + 0.3, TONE.sootDark, 0.1);
  const inner = cz < P.centre[2] ? b.z1 : b.z0, s = cz < P.centre[2] ? 1 : -1;
  trim(k, 'concrete', b.x0 + 0.3, RUNWAY.y - 1.5, Math.min(inner, inner + s * 0.9), b.x1 - 0.3, RUNWAY.y - 0.42, Math.max(inner, inner + s * 0.9), TONE.soot, 0.1);
  spec.plan?.blocks.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
}

/** The bridge crane and the rendering hook. The hook's bowl is round `press_titan_hook`. */
function crane(k: Kit): void {
  const g = k.geo;
  const hookAt = SUMP_DEEP_ANCHORS[SUMP_ANCHORS.deep.pressTitanHook].at;
  const [hx, hy, hz] = hookAt;
  const d = TONE.steelDark;
  const top = RUNWAY.y + 0.4;
  g.tint(d[0], d[1], d[2]);
  for (const z of [RUNWAY.northZ, RUNWAY.southZ]) {
    k.ibeam(FACE_W, RUNWAY.y, z, P.x1, RUNWAY.y, z, 0.8, 0.4, 'steelDark');
    k.collide((FACE_W + P.x1) / 2, RUNWAY.y, z, (P.x1 - FACE_W) / 2, 0.4, 0.2, 'metal');
  }
  g.tint(1);
  // Two girders across, on end trucks; painted once, a long time ago.
  for (const ox of [-1, 1]) {
    solid(k, 'paintYellow', hx + ox - 0.26, top, RUNWAY.northZ - 0.5, hx + ox + 0.26, top + 0.55, RUNWAY.southZ + 0.5, [0.42, 0.36, 0.16], 0.05);
  }
  for (const z of [RUNWAY.northZ, RUNWAY.southZ]) trim(k, 'steelDark', hx - 1.9, top - 0.1, z - 0.3, hx + 1.9, top + 0.3, z + 0.3, d, 0.06);
  // Trolley between the girders, with the hook block run right up under it. The shank comes down beside the anchor, so
  // the bowl, 2.4 m across, closes round it.
  const size = 2.4, R = size / 2;
  const tz = hz - R;
  const shankTop = hy + 0.98;
  trim(k, 'steel', hx - 0.74, top - 0.2, tz - 1.0, hx + 0.74, top + 0.35, tz + 1.0, TONE.pressGreen, 0.07);
  g.use('steelDark').tint(d[0], d[1], d[2]).cyl(hx - 0.6, top + 0.05, tz, hx + 0.6, top + 0.05, tz, 0.34, 0.34, 12, true, true);
  g.tint(1);
  trim(k, 'paintYellow', hx - 0.45, shankTop, tz - 0.45, hx + 0.45, shankTop + 0.3, tz + 0.45, [0.44, 0.38, 0.16], 0.08);
  g.use('steelDark').tint(d[0], d[1], d[2]).cyl(hx - 0.5, shankTop + 0.12, tz, hx + 0.5, shankTop + 0.12, tz, 0.26, 0.26, 12, true, true);
  g.tint(1);
  hook(k, hx, shankTop, tz, size, 'z', 0.24);
}

/** A barred gate in the wall with dark behind it: where the things under the floor come up from. Local +Z is out of the wall. */
function kennel(k: Kit, x: number, z: number, yaw: number, w = 2.4, h = 2.4): void {
  const g = k.geo;
  const d = TONE.steelDark;
  k.push(x, F, z, yaw);
  g.use('rubber').tint(0.02).box(0, h / 2, 0.02, w / 2, h / 2, 0.01, FACE.pz);
  g.use('steelDark').tint(d[0], d[1], d[2]);
  for (const s of [-1, 1]) g.bevel(s * (w / 2 + 0.15), h / 2 + 0.15, 0.14, 0.15, h / 2 + 0.15, 0.16, 0.04);
  g.bevel(0, h + 0.15, 0.14, w / 2, 0.15, 0.16, 0.04);
  for (let u = -w / 2 + 0.16; u < w / 2 - 0.05; u += 0.2) g.cyl(u, 0, 0.16, u, h, 0.16, 0.03, 0.03, 6, false, false);
  for (const v of [0.5, 1.6]) g.box(0, v, 0.16, w / 2, 0.035, 0.02, FACE.all);
  g.use('hazard').tint(0.6).box(0, h + 0.15, 0.305, w / 2 - 0.1, 0.08, 0.004, FACE.pz);
  g.use('emissiveRed').tint(1).box(0, h + 0.36, 0.2, 0.3, 0.012, 0.004, FACE.pz);
  g.tint(1);
  k.pop();
}

function kennels(k: Kit): void {
  const n = SPAWN_ZONES.pressKennelNorth, s = SPAWN_ZONES.pressKennelSouth;
  floorGrate(k, n.min[0] + 0.5, n.min[2] + 0.5, n.max[0] - 0.5, n.max[2] - 0.5, F);
  floorGrate(k, s.min[0] + 0.5, s.min[2] + 0.5, (s.min[0] + s.max[0]) / 2 - 0.4, s.max[2] - 0.5, F);
  floorGrate(k, (s.min[0] + s.max[0]) / 2 + 0.4, s.min[2] + 0.5, s.max[0] - 0.5, s.max[2] - 0.5, F);
  for (const x of [-92.2, -86]) kennel(k, x, FACE_N + 0.14, 0);
  for (const x of [-67, -59]) kennel(k, x, P.z1 - 0.14, Math.PI);
}

/** The way out: a bulkhead frame built for something much bigger than a man, and the tunnel behind it with the gold in it. */
function exit(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const gate = GATES.pressExit;
  const d = TONE.steelDark;
  portal(k, spec, gate, { jamb: 0.9, depth: 1.0, lineSide: 1 });
  // Buttress fins either side of the frame, and the hazard apron in front of it.
  for (const s of [-1, 1]) {
    const z = gate.at[2] + s * (gate.width / 2 + 1.5);
    solid(k, 'steelDark', FACE_W, F, z - 0.2, FACE_W + 1.6, F + 2.2, z + 0.2, d, 0.06);
    trim(k, 'steelDark', FACE_W, F + 2.2, z - 0.2, FACE_W + 0.9, F + gate.height + 0.6, z + 0.2, d, 0.06);
  }
  g.use('hazard').tint(0.55).box(FACE_W + 2.2, F + 0.008, gate.at[2], 1.1, 0.004, gate.width / 2, FACE.py);
  g.tint(1);

  // The tunnel.
  const T = TUNNEL;
  k.geo.tint(TONE.soot[0], TONE.soot[1], TONE.soot[2]);
  k.floor('concrete', T.x0 - 1, T.z0 - 1, P.x0 - 0.5, T.z1 + 1, F, 1, 3);
  k.geo.tint(1);
  const low = { bay: 2.5, lift: 2.5, pilasters: false } as const;
  wall(k, T.x0 - 1, T.z0 - 0.5, P.x0 - 0.5, T.z0 - 0.5, F, T.top, [], low);
  wall(k, P.x0 - 0.5, T.z1 + 0.5, T.x0 - 1, T.z1 + 0.5, F, T.top, [], low);
  wall(k, T.x0 - 0.5, T.z1 + 1, T.x0 - 0.5, T.z0 - 1, F, T.top, [], low);
  ceiling(k, T.x0 - 1, T.z0 - 1, P.x0 - 0.5, T.z1 + 1, T.top);
  // The inner door, not quite shut: gold through the seam and over the top. The curtain to the Kettle is behind it.
  const mid = (T.z0 + T.z1) / 2;
  trim(k, 'steel', T.x0, F, T.z0 + 0.2, T.x0 + 0.16, T.top - 0.3, mid - 0.06, TONE.steel, 0.03);
  trim(k, 'steel', T.x0, F, mid + 0.06, T.x0 + 0.16, T.top - 0.3, T.z1 - 0.2, TONE.steel, 0.03);
  g.use('emissiveDim').tint(1);
  g.box(T.x0 + 0.2, (F + T.top - 0.3) / 2, mid, 0.004, (T.top - 0.3 - F) / 2, 0.035, FACE.px);
  g.box(T.x0 + 0.2, T.top - 0.2, mid, 0.004, 0.035, (T.z1 - T.z0) / 2 - 0.3, FACE.px);
  g.use('steelDark').tint(d[0], d[1], d[2]);
  for (const zz of [T.z0 + 1.4, mid - 1.3, mid + 1.3, T.z1 - 1.4]) g.bevel(T.x0 + 0.19, F + 2.2, zz, 0.03, 2.0, 0.09, 0.015);
  g.tint(1);
  const gold = SUMP_DEEP_PLACES.goldLight.at;
  k.light(gold[0] + 0.7, F + 2.1, gold[2], GLOW.gold, 34, 13);
  spec.plan?.fills.push({ x0: T.x0, z0: T.z0, x1: T.x1, z1: T.z1, rgb: [0.62, 0.5, 0.2], label: 'BULKHEAD TUNNEL' });
}

/** Die blocks left on the floor: cover that does not crowd the middle, where the Titan lands. */
function dies(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const stacks: readonly (readonly [number, number, number, number, number])[] = [
    [-89, -1.6, -86, 0.6, 1.3], [-39.2, 1.8, -36.2, 4, 1.3], [-72, -9.6, -68.6, -8, 1.2], [-58, -9.2, -55, -7.6, 1.2],
  ];
  for (const [x0, z0, x1, z1, h] of stacks) {
    solid(k, 'steelDark', x0, F, z0, x1, F + h, z1, TONE.pressDark, 0.09);
    trim(k, 'steel', x0 + 0.3, F + h, z0 + 0.25, x1 - 0.3, F + h + 0.22, z1 - 0.25, TONE.steel, 0.05);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
    for (const ex of [x0 + 0.5, x1 - 0.5]) g.cyl(ex, F + h, (z0 + z1) / 2, ex, F + h + 0.34, (z0 + z1) / 2, 0.09, 0.09, 8, false, true);
    g.use('paintYellow').tint(0.5, 0.42, 0.16).box((x0 + x1) / 2, F + h * 0.5, z0 - 0.004, 0.4, 0.12, 0.004, FACE.nz);
    g.tint(1);
    spec.plan?.blocks.push({ x0, z0, x1, z1 });
  }
  // A power pack beside each press.
  machine(k, -74.8, F, 19.4, Math.PI / 2, 3, 2.3, 1.5);
  machine(k, -53.3, F, 23.5, Math.PI / 2, 3, 2.3, 1.5);
}

/** The maintenance gallery continues the east stair round the flank. Walk below or shoot down from the rail. */
function maintenance(k: Kit, spec: MapSpec): void {
  const x = -42, w = 3.6, z0 = -6, z1 = 6;
  k.stairs(x, -13, F, x, z0, 0, w);
  k.catwalk(x, z0, x, z1, 0, w);
  k.stairs(x, 13, F, x, z1, 0, w);
  spec.plan?.decks.push({ x0: x - w / 2, x1: x + w / 2, z0: -13, z1: 13 });
  for (const z of [z0, 0, z1]) {
    for (const side of [-1, 1]) {
      const px = x + side * 1.7;
      k.ibeam(px, F, z, px, -0.15, z, 0.25, 0.23, 'steelDark', true);
      k.beam(px, -1.4, z, x, -0.2, z, 0.08, 0.08);
    }
    cageLamp(k, x, -0.28, z, 0, -1, 0, 'emissiveRed', 0xff3619, 16, 8);
  }
  cageLamp(k, P.x1 - 0.25, 4.2, 0, -1, 0, 0, 'emissiveCyan', 0x76baff, 105, 20);
}

/** A suspended inspection ring. Its centre is open all the way down from the crane to the landing plate. */
function inspectionRing(k: Kit): void {
  const [x, , z] = PRESS.centre, y = 9.7;
  const g = k.geo;
  for (let i = 0; i < 16; i++) {
    k.push(x, y, z, i * Math.PI / 8);
    const w = 8.2 * Math.tan(Math.PI / 16);
    g.use('steelDark').tint(...TONE.steel).bevel(8.2, 0, 0, 0.43, 0.45, w + 0.05, 0.09);
    g.use('hazard').tint(0.65).box(8.64, 0.16, 0, 0.01, 0.12, w - 0.1, FACE.px);
    k.collide(8.2, 0, 0, 0.43, 0.45, w, 'metal', false);
    if (i % 2 === 0) {
      chain(k, 8.2, 0.35, TOP - y, 0, 0.26);
      g.use('steel').tint(...TONE.steel).bevel(8.2, -0.56, 0, 0.49, 0.16, 1.12, 0.08);
      g.use('emissiveWhite').tint(1).box(8.2, -0.728, 0, 0.12, 0.01, 0.92, FACE.ny);
      g.box(8.7, -0.56, 0, 0.01, 0.05, 0.94, FACE.px);
      k.light(7.6, -1.3, 0, 0xa7dfff, i % 4 === 0 ? 80 : 38, 14);
    } else {
      const drop = i % 3 === 0 ? 5.4 : 2.9;
      chain(k, 8.2, -drop, -0.4, 0, 0.22);
      hook(k, 8.2, -drop, 0, 1.02, 'z');
    }
    k.pop();
  }
  // A cold pool on the drop plate. The load's own light is with the hook (`dressing.ts`).
  k.light(x, 1.6, z, 0x9dcfff, 70, 13);
  // And the arena round it: enough that a body thirty metres off is a shape on the floor, not a sound.
  for (const px of [-81, -47]) for (const pz of [0.5, 11.5]) k.light(px, 0, pz, 0x9dcfff, 48, 16);
  for (const px of [-83, -45]) {
    for (const dx of [-4.6, 4.6]) {
      k.beam(px + dx, 7.9, 20, px + dx, TOP, 20, 0.36, 0.34, 'steelDark');
    }
    for (let j = -3; j <= 3; j++) {
      const sx = px + j * 0.94;
      g.use('steelDark').tint(...TONE.steel).cyl(sx, 5, 15.94, sx, 2.3 + Math.abs(j) * 0.28, 15.94, 0.42, 0.05, 6, true, true);
    }
  }
  g.tint(1);
  for (const px of [-73, -41]) cageLamp(k, px, 2.8, FACE_N + 0.25, 0, 0, 1, 'emissiveWhite', GLOW.cold, 65, 16);
  for (const side of [-1, 1]) {
    cageLamp(k, FACE_W + 0.3, 1.2, 6 + 6.7 * side, 1, 0, 0, 'emissiveOrange', GLOW.gold, 63, 16);
  }
}

export function authorPressHall(k: Kit, spec: MapSpec): void {
  shell(k, spec);
  balcony(k, spec);
  for (const b of PRESS_BLOCKS) {
    if (b.kind === 'press') press(k, spec, b);
    else if (b.kind === 'pillar') pillar(k, spec, b);
  }
  crane(k);
  maintenance(k, spec);
  inspectionRing(k);
  kennels(k);
  exit(k, spec);
  dies(k, spec);
}

export const PRESS_HALL_FLOOR_Y = LV.pressFloor;

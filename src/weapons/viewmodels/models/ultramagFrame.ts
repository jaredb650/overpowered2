/**
 * The Ultramag's frame: one flowing piece from the muzzle to the beavertail, a deep flute rolled into each flank of the dust cover with a
 * counterweight rod riding in it, the trigger guard growing out of the belly and back into the front strap, and oxblood grips chequered in
 * lozenges that wrap round to the back. Its levers, hammer and trigger. Stations and finishes: ultramagParts.ts.
 */
import type { Mesher, V3 } from '../kit/mesher';
import { circle, poly, type V2 } from '../kit/shapes';
import { screwX } from '../kit/details';
import { sweep } from './bodkinParts';
import {
  BLACK, FEED_Z, FLUTE_D, FLUTE_END, FLUTE_H, FLUTE_Y, FRAME, FW, LEVER, MUZZLE, OXBLOOD, OXBLOOD_DARK, STEEL, STEEL_DARK, SY0, YB,
  along, flute, frameRing, soft, steps,
} from './ultramagParts';

/** The frame's underside, front to back: z, y, and how round the belly is there. */
const BELLY: readonly (readonly [z: number, y: number, r: number])[] = [
  [MUZZLE, YB, 0.0125], [-0.120, YB, 0.0125], [-0.090, YB, 0.0125], [-0.076, YB + 0.0007, 0.0122], [-0.066, YB + 0.0036, 0.011], [-0.058, -0.0262, 0.0092],
  [-0.050, -0.0232, 0.0076], [-0.040, -0.0220, 0.0066], [0.000, -0.0220, 0.006], [0.030, -0.0230, 0.006], [0.060, -0.0220, 0.007], [0.084, -0.0180, 0.008], [0.1010, -0.0120, 0.008],
];

/** How far the flank is cut in at (z, y) behind the dust cover: a scallop arched over the trigger, thumbed out, and the tail drawn in. */
function scallop(z: number, y: number): number {
  const arch = Math.hypot((z + 0.017) / 0.049, (y + 0.047) / 0.0385);
  const guard = 0.0066 * (1 - soft(arch, 0.80, 1.03));
  // The tail end draws in toward the beavertail and the hammer's slot.
  const tail = 0.0052 * soft(z, 0.074, 0.106) * (0.5 + 0.5 * soft(-y, -0.016, 0.006));
  // Behind the scallop the flank falls to the grip.
  const grip = 0.0035 * soft(-y, 0.004, 0.017) * soft(z, 0.018, 0.045);
  return Math.max(guard, grip) + tail;
}

function body(m: Mesher): void {
  const zs = [
    MUZZLE, MUZZLE + 0.0006, MUZZLE + 0.0018, -0.31, -0.25, -0.19, -0.14, ...steps(-0.118, -0.088, 13), ...steps(-0.084, 0.044, 27), ...steps(0.050, 0.100, 9), 0.1035, 0.1050,
  ];
  m.use(FRAME);
  m.loft(zs.map(z => {
    const yb = along(BELLY, z, 1), rb = along(BELLY, z, 2);
    const grow = z < MUZZLE + 0.0003 ? -0.0017 : z < MUZZLE + 0.001 ? -0.0005 : z > 0.1045 ? -0.0018 : z > 0.103 ? -0.0004 : 0;
    return frameRing(z, yb, rb, y => FW - flute(z, y) - scallop(z, y), SY0, grow);
  }), { capStart: true, capEnd: true });

  // The step the slide runs over: a dark seam the length of the frame, and the rails' ends in the front face.
  m.use(BLACK);
  m.mirror(() => m.at([FW - 0.0011, SY0 + 0.0002, -0.112], null, () => m.box(0.0014, 0.0007, 0.436, 0)));

  // Beavertail: swept back and up over the web of the hand, thinning to a blunt lip.
  m.use(FRAME);
  sweep(m, [
    [0.0790, 0.0020, 0.0166, 0.0170], [0.0930, 0.0010, 0.0154, 0.0126], [0.1050, -0.0005, 0.0132, 0.0080], [0.1160, -0.0008, 0.0108, 0.0048],
    [0.1260, 0.0012, 0.0088, 0.0031], [0.1345, 0.0052, 0.0072, 0.0023], [0.1385, 0.0082, 0.0060, 0.0017],
  ], 22, 22, 0.8);
  // The ears either side of the hammer.
  m.mirror(() => m.at([0.0098, 0, 0], null, () => m.side(poly([
    [0.094, SY0 - 0.0006, 0.001], [0.107, SY0 - 0.0012, 0.004], [0.1165, 0.0140, 0.006], [0.1170, 0.0040, 0.003], [0.094, -0.002, 0],
  ], 0.002, 4), 0.0074, { bevel: 0.0013 })));
}

/** The flute's floor and the counterweight rod that slides forward in it as the slide comes back. */
function weight(m: Mesher): void {
  const x = FW - FLUTE_D;
  // A thin red line at the root of the flute. A dead ember at rest; the shot lights it (the clip).
  m.glow('accent', () => m.mirror(() => m.at([x + 0.0011, FLUTE_Y - 0.0046, -0.219], null, () => m.box(0.0005, 0.0006, 0.200, 0))));
  m.part('weight', [0, FLUTE_Y + 0.0004, -0.2], () => m.mirror(() => m.at([x + 0.0029, 0, 0], null, () => {
    m.use(STEEL);
    m.lathe([
      [0, 0.0660, 0], [0.0022, 0.0660, 0.0006], [0.0030, 0.0630, 0.0004], [0.0030, 0.0340, 0.0003], [0.0024, 0.0332, 0.0002], [0.0024, 0.0318, 0.0002], [0.0030, 0.0310, 0.0003],
      [0.0030, -0.0310, 0.0003], [0.0024, -0.0318, 0.0002], [0.0024, -0.0332, 0.0002], [0.0030, -0.0340, 0.0003], [0.0030, -0.0630, 0.0004], [0.0022, -0.0660, 0.0006], [0, -0.0660, 0],
    ], 14);
    // Guides on the rod: black rings that keep it off the flute's wall.
    m.use(STEEL_DARK);
    for (const z of [-0.058, 0, 0.058]) m.at([0, 0, z], null, () => m.cyl(0.0036, 0.0052, 14, 0.0007));
  })));
  // The bush at the flute's blind end that the rod comes out of.
  m.use(STEEL_DARK);
  m.mirror(() => m.at([x + 0.0029, FLUTE_Y + 0.0004, FLUTE_END - 0.0015], null, () => m.cyl(0.0043, 0.0080, 16, 0.0009)));
}

/** The guard: a bow that leaves the belly wide, thins under the finger, throws a spur forward at its foot and runs into the front strap. */
function guard(m: Mesher): void {
  m.use(FRAME);
  sweep(m, [
    [-0.0790, -0.0205, 0.0160, 0.0140], [-0.0690, -0.0300, 0.0136, 0.0098], [-0.0615, -0.0395, 0.0098, 0.0058], [-0.0575, -0.0490, 0.0074, 0.0037], [-0.0545, -0.0590, 0.0064, 0.0030],
    [-0.0475, -0.0680, 0.0062, 0.0027], [-0.0355, -0.0735, 0.0062, 0.0026], [-0.0200, -0.0752, 0.0062, 0.0025], [-0.0040, -0.0732, 0.0062, 0.0025], [0.0110, -0.0680, 0.0064, 0.0027],
    [0.0235, -0.0605, 0.0074, 0.0033], [0.0340, -0.0530, 0.0098, 0.0048], [0.0440, -0.0480, 0.0125, 0.0080],
  ], 56, 18, 0.72);
  // The spur, flared like an anvil's horn.
  sweep(m, [
    [-0.0480, -0.0650, 0.0058, 0.0050], [-0.0530, -0.0705, 0.0060, 0.0036], [-0.0580, -0.0752, 0.0066, 0.0022], [-0.0622, -0.0785, 0.0070, 0.0011],
  ], 10, 18, 0.75);
}

// ---- The grip ----

/** The front and the back strap in side view, top to bottom: z, y. */
const FRONT: readonly (readonly number[])[] = [[0, 0.0330, -0.0150], [0.16, 0.0345, -0.0370], [0.4, 0.0405, -0.0700], [0.66, 0.0490, -0.1040], [0.88, 0.0565, -0.1320], [1, 0.0605, -0.1470]];
const BACK: readonly (readonly number[])[] = [[0, 0.1025, -0.0010], [0.10, 0.0995, -0.0150], [0.22, 0.1010, -0.0320], [0.42, 0.1135, -0.0600], [0.66, 0.1240, -0.0935], [0.88, 0.1300, -0.1235], [1, 0.1335, -0.1390]];
/** Half width of the steel under the panels. */
const WIDE: readonly (readonly number[])[] = [[0, 0.0148], [0.16, 0.0154], [0.42, 0.0178], [0.62, 0.0182], [0.85, 0.0172], [1, 0.0176]];

/** A point of the grip: `t` down it, `a` round it from the front strap (0) by the right flank (π/2) to the back (π), `out` off its skin. */
export function gripAt(t: number, a: number, out = 0): V3 {
  // Past the butt the grip's own lines run straight on: base pads, the extended magazine, the magwell's mouth.
  const on = Math.max(0, t - 1);
  const zf = along(FRONT, t, 1) + on * 0.0370, yf = along(FRONT, t, 2) - on * 0.1300, zb = along(BACK, t, 1) + on * 0.0370, yb = along(BACK, t, 2) - on * 0.1300;
  const l = Math.hypot(zb - zf, yb - yf) / 2, dz = (zb - zf) / (2 * l), dy = (yb - yf) / (2 * l);
  const c = Math.cos(a), s = Math.sin(a);
  const u = -Math.sign(c) * Math.abs(c) ** 0.62 * (l + out);
  const x = Math.sign(s) * Math.abs(s) ** 0.62 * (along(WIDE, t, 1) + out);
  return [x, (yf + yb) / 2 + dy * u, (zf + zb) / 2 + dz * u];
}

/** `a` for a share `s` (0 to 1) of the way round the right side by length, so what is laid on the grip is not stretched at its flat. */
const byLength: readonly number[] = (() => {
  const n = 200, at = [0];
  let last = gripAt(0.5, 0);
  for (let i = 1; i <= n; i++) {
    const p = gripAt(0.5, (i / n) * Math.PI);
    at.push(at[i - 1]! + Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]));
    last = p;
  }
  return at.map(v => v / at[n]!);
})();
function around(s: number): number {
  let i = 1;
  while (i < byLength.length - 1 && byLength[i]! < s) i++;
  const a = byLength[i - 1]!, b = byLength[i]!;
  return ((i - 1 + (s - a) / (b - a || 1)) / (byLength.length - 1)) * Math.PI;
}

const gripRing = (t: number, out = 0, n = 40): V3[] => Array.from({ length: n }, (_, i) => gripAt(t, i <= n / 2 ? around((i / n) * 2) : 2 * Math.PI - around(2 - (i / n) * 2), out));

/** Closed rings round the grip at (t, out) pairs: collars, base pads, the magwell. */
export function collar(m: Mesher, rows: readonly (readonly [t: number, out: number])[], cap = true, n = 40): void {
  m.loft(rows.map(([t, o]) => gripRing(t, o, n)), { capStart: cap, capEnd: cap });
}

/** The panel's edge toward the front strap at `t`: a rounded shoulder at the top, then straight down. */
const panelFront = (t: number): number => 0.205 + 0.36 * (1 - Math.sqrt(1 - Math.min(1, Math.max(0, (0.175 - t) / 0.155)) ** 2));
const PANEL_BACK = 0.90;
const PANEL_H = 0.0044;
const PANEL_T0 = 0.022;
const PANEL_T1 = 0.952;

/** The panel's skin on the right side: how proud of the steel it stands at (t, v), v 0 to 1 front to back. Swells under the palm. */
function panelAt(t: number, v: number, lift = 0): V3 {
  const a0 = panelFront(t);
  const swell = 0.0011 * Math.exp(-(((t - 0.44) / 0.24) ** 2)) * Math.sin(Math.PI * v);
  return gripAt(t, around(a0 + (PANEL_BACK - a0) * v), PANEL_H + swell + lift);
}

function panel(m: Mesher): void {
  m.use(OXBLOOD);
  const edge = (n: number, e: number): number[] => [0, 0, e * 0.35, e, ...steps(e, 1 - e, n).slice(1, -1), 1 - e, 1 - e * 0.35, 1, 1];
  const drop = (i: number, n: number): number => { const k = Math.min(i, n - 1 - i); return k === 0 ? -PANEL_H - 0.0012 : k === 1 ? -0.0016 : k === 2 ? -0.0004 : 0; };
  const ts = edge(26, 0.018), vs = edge(15, 0.040);
  m.loft(ts.map((s, i) => {
    const t = PANEL_T0 + (PANEL_T1 - PANEL_T0) * s;
    const out = vs.map((v, j) => panelAt(t, v, Math.min(drop(i, ts.length), drop(j, vs.length))));
    // Closed behind, inside the steel.
    return [...out, gripAt(t, 2.2, -0.004), gripAt(t, 1.4, -0.004)];
  }));

  // The chequered field: a tray cut into the panel, dark, with a lozenge standing on every crossing.
  const F0 = 0.085, F1 = 0.925, T0 = 0.205, T1 = 0.925;
  m.use(OXBLOOD_DARK);
  const at = (p: number, q: number, lift: number): V3 => panelAt(T0 + (T1 - T0) * q, F0 + (F1 - F0) * p, lift);
  m.surface(16, 26, (u, v, out) => { const p = at(1 - u, v, 0.0002); out.set(p[0], p[1], p[2]); }, { flip: false });
  m.use(OXBLOOD);
  const COLS = 8, ROWS = 14;
  const du = 0.5 / COLS, dv = 0.5 / ROWS;
  for (let r = 0; r <= ROWS * 2; r++) {
    for (let c = r % 2; c <= COLS * 2; c += 2) {
      const p = c * du, q = r * dv;
      const around = ([[-du, 0], [0, -dv], [du, 0], [0, dv]] as const).map(([a, b]): V2 => [Math.min(1, Math.max(0, p + a * 0.90)), Math.min(1, Math.max(0, q + b * 0.90))]);
      const foot = around.map(([a, b]) => at(a, b, 0.0001));
      const mid: V2 = [around.reduce((s, x) => s + x[0], 0) / 4, around.reduce((s, x) => s + x[1], 0) / 4];
      const top = around.map(([a, b]) => at(mid[0] + (a - mid[0]) * 0.60, mid[1] + (b - mid[1]) * 0.60, 0.0010));
      m.tris([top[0]!, top[1]!, top[2]!, top[0]!, top[2]!, top[3]!]);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        m.tris([foot[i]!, foot[j]!, top[j]!, foot[i]!, top[j]!, top[i]!]);
      }
    }
  }
  // A raised rim round the field, so the tray reads as cut.
  m.use(OXBLOOD);
  const rim: V3[] = [];
  for (const s of steps(0, 1, 10)) rim.push(at(s, 0, 0.0002));
  for (const s of steps(0, 1, 18).slice(1)) rim.push(at(1, s, 0.0002));
  for (const s of steps(1, 0, 10).slice(1)) rim.push(at(s, 1, 0.0002));
  for (const s of steps(1, 0, 18).slice(1, -1)) rim.push(at(0, s, 0.0002));
  m.tube(rim, 0.00075, { seg: 6, straight: true, closed: true });

  // The panel's screw, in a steel bush.
  const s = panelAt(0.775, 0.80, 0.0006);
  m.at(s, [0, Math.PI / 2 - 0.34, 0], () => {
    m.use(STEEL_DARK);
    m.cyl(0.0044, 0.0030, 18, 0.0006);
    m.use(STEEL);
    m.at([0, 0, 0.0012], null, () => m.cyl(0.0032, 0.0016, 16, 0.0006));
    m.use(BLACK);
    m.at([0, 0, 0.0021], null, () => m.cyl(0.0015, 0.0002, 6, 0));
  });
}

function grip(m: Mesher): void {
  m.use(FRAME);
  m.loft([-0.02, ...steps(0.02, 0.98, 26), 0.992, 1].map(t => gripRing(t, t === 1 ? -0.0012 : t > 0.99 ? -0.0003 : 0)), { capStart: true, capEnd: true });
  // Front strap: fine cross grooves from the guard down.
  m.use(STEEL_DARK);
  for (let i = 0; i < 25; i++) {
    const t = 0.36 + (i / 24) * 0.57;
    const arc = (lift: number, dt: number): V3[] => steps(-0.62, 0.62, 6).map(a => gripAt(t + dt, a, lift));
    const [a, b, c, d] = [arc(-0.0004, -0.0085), arc(0.0007, -0.0045), arc(0.0007, 0.0045), arc(-0.0004, 0.0085)];
    m.surface(6, 3, (u, v, out) => { const p = [a!, b!, c!, d!][Math.round(v * 3)]![Math.round(u * 6)]!; out.set(p[0], p[1], p[2]); });
  }
  m.mirror(() => panel(m));
  // The butt: a steel collar the magazine closes against.
  m.use(FRAME);
  collar(m, [[0.955, -0.0010], [0.962, 0.0044], [0.968, 0.0052], [1.000, 0.0056], [1.008, 0.0050], [1.010, 0.0030]]);
}

/** The slide stop and the safety on the left, the pins, the release behind the guard. */
function controls(m: Mesher): void {
  // The well under the slide, where the next round comes up.
  m.use(BLACK);
  m.at([0, SY0 + 0.0002, FEED_Z - 0.026], null, () => m.box(0.017, 0.0006, 0.056, 0.0002));

  // The slide stop: a long lever on its pivot, swept back to a ribbed pad over the thumb.
  m.part('slideStop', [0, 0, 0], () => m.reflected(() => {
    m.use(LEVER);
    m.at([FW + 0.0013, 0, 0], null, () => m.side(poly([
      [-0.0500, 0.0098, 0.005], [-0.0512, 0.0185, 0.007], [-0.0420, 0.0208, 0.007], [-0.0260, 0.0202, 0.012], [0.0040, 0.0200, 0.012], [0.0240, 0.0208, 0.008],
      [0.0400, 0.0172, 0.006], [0.0440, 0.0098, 0.0030], [0.0385, 0.0080, 0.0030], [0.0270, 0.0118, 0.010], [0.0060, 0.0138, 0.014], [-0.0220, 0.0132, 0.012], [-0.0400, 0.0092, 0.006],
    ], 0.002, 6), 0.0030, { bevel: 0.0011 }));
    m.at([FW + 0.0028, 0.0149, -0.0445], [0, Math.PI / 2, 0], () => m.cyl(0.0040, 0.0016, 22, 0.0006));
    m.use(STEEL_DARK);
    m.at([FW + 0.0038, 0.0149, -0.0445], [0, Math.PI / 2, 0], () => m.cyl(0.0022, 0.0008, 16, 0.0003));
    // The thumb pad: ribs raked with the slide's grooves.
    for (let i = 0; i < 6; i++) m.at([FW + 0.0029, 0.0162 - i * 0.0006, 0.0235 + i * 0.0027], [0.42, 0, 0], () => m.box(0.0010, 0.0056, 0.0012, 0.0004));
  }));

  // The safety: a wing lever with a scooped pad, on both sides.
  m.mirror(() => {
    m.use(LEVER);
    m.at([FW - 0.0010, 0.0128, 0.0800], [0, Math.PI / 2, 0], () => m.cyl(0.0050, 0.0050, 20, 0.0008));
    m.at([FW + 0.0014, 0, 0], null, () => m.side(poly([
      [0.0762, 0.0095, 0.003], [0.0765, 0.0168, 0.004], [0.0850, 0.0180, 0.004], [0.0980, 0.0212, 0.003], [0.1015, 0.0176, 0.003], [0.0930, 0.0120, 0.005], [0.0830, 0.0086, 0.004],
    ], 0.002, 4), 0.0028, { bevel: 0.0009 }));
    m.use(STEEL_DARK);
    for (let i = 0; i < 3; i++) m.at([FW + 0.0029, 0.0165 + i * 0.0004, 0.0900 + i * 0.0030], [-0.35, 0, 0], () => m.box(0.0009, 0.0042, 0.0012, 0.0003));
  });

  // Pins through the flank, each in its own countersink: the takedown pin's far end, the trigger's, the sear's.
  const pin = (z: number, y: number, r: number, x: number): void => {
    m.use(BLACK);
    m.at([x - 0.0001, y, z], [0, Math.PI / 2, 0], () => m.cyl(r * 1.22, 0.0010, 18, 0.0002));
    m.use(STEEL);
    m.at([x + 0.0001, y, z], [0, Math.PI / 2, 0], () => m.cyl(r, 0.0014, 18, 0.0005));
  };
  pin(-0.0445, 0.0151, 0.0040, FW);
  m.mirror(() => {
    pin(-0.0060, -0.0015, 0.0022, FW);
    pin(0.0560, 0.0040, 0.0020, FW);
    screwX(m, FW - 0.0002, -0.0200, MUZZLE + 0.0250, 1, 0.0026, STEEL_DARK);
    screwX(m, FW - 0.0002, -0.0200, -0.1050, 1, 0.0026, STEEL_DARK);
  });
  if (m.decals.serial) m.at([FW + 0.0002, -0.0172, -0.205], [0, Math.PI / 2, 0], () => m.decal('serial', 0.052, 0.0058, 0x8d949c));

  // The magazine release: an oval button, ribbed, in a boss behind the guard.
  const [, ry, rz] = gripAt(0.135, 0.75);
  for (const side of [-1, 1]) {
    m.at([side * 0.0125, ry - 0.001, rz], [0, side * Math.PI / 2, 0], () => {
      m.use(STEEL_DARK);
      m.cyl(0.0068, 0.0064, 22, 0.0012);
      m.use(side < 0 ? STEEL : FRAME);
      m.at([0, 0, side < 0 ? 0.0036 : 0.0028], null, () => m.cyl(0.0050, 0.0032, 20, 0.0009));
      if (side < 0) {
        m.use(STEEL_DARK);
        for (const y of [-0.0024, -0.0008, 0.0008, 0.0024]) m.at([0, y, 0.0053], null, () => m.box(0.0070, 0.0006, 0.0006, 0.0001));
      }
    });
  }
}

/** The hammer: a ring with a spur of a lip, on its pivot, cocked. The clip drops it on the shot and the slide rides it back. */
function hammer(m: Mesher): void {
  m.part('hammer', [0, 0.013, 0.111], () => {
    m.use(LEVER);
    const c: V2 = [0.0128, 0.0128];
    const ring: V2[] = [];
    for (let i = 0; i <= 22; i++) {
      const a = -2.05 + (i / 22) * 4.62;
      // Knurled on top, where a thumb would draw it.
      const r = 0.0076 + (i > 5 && i < 15 ? (i % 2 ? 0.0004 : -0.0002) : 0);
      ring.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]);
    }
    m.side([...ring, [0.0010, 0.0125], [-0.0045, 0.0060], [-0.0052, -0.0050], [0.0052, -0.0060], [0.0062, 0.0020]], 0.0092, {
      bevel: 0.0011, smooth: 50, holes: [circle(c[0], c[1], 0.0039, 20)],
    });
  });
}

function trigger(m: Mesher): void {
  m.part('trigger', [0, -0.022, -0.006], () => {
    m.part('triggerStd', [0, 0, 0], () => {
      m.use(STEEL);
      sweep(m, [[0.0010, 0.0050, 0.0036, 0.0034], [0.0014, -0.0030, 0.0036, 0.0030], [-0.0002, -0.0110, 0.0037, 0.0024], [-0.0006, -0.0190, 0.0037, 0.0020], [0.0022, -0.0262, 0.0035, 0.0016], [0.0062, -0.0312, 0.0030, 0.0010]], 18, 14, 0.7);
    });
    // The hair trigger (`ultramagTrigger`): a flat anodised shoe drilled for weight, a steel face on it.
    m.part('triggerRace', [0, 0, 0], () => {
      m.use({ ...OXBLOOD, color: 0xa32318, rough: 0.34, metal: 0.6 });
      m.side(poly([[-0.0032, 0.0040], [0.0046, 0.0040], [0.0040, -0.0298, 0.0012], [-0.0036, -0.0298, 0.0012]], 0.0008), 0.0070, {
        bevel: 0.0008, holes: [-0.0052, -0.0118, -0.0184, -0.0246].map((y, i) => circle(0.0003, y, 0.0021 - i * 0.0002, 14)),
      });
      m.use(STEEL);
      m.at([0, -0.0135, -0.0038], null, () => m.box(0.0078, 0.0305, 0.0012, 0.0004));
    });
  });
}

export function frame(m: Mesher): void {
  body(m);
  weight(m);
  guard(m);
  grip(m);
  controls(m);
  hammer(m);
  trigger(m);
}

export { FLUTE_H };

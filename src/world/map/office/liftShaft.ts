/**
 * Both lifts, neither of which has run in years. The car stands at the bottom with its light on; a hatch in its ceiling (doors.ts) opens
 * onto its roof, and over that is the shaft: guide rails, cables, a counterweight stopped half way, the sills of the doors above.
 *
 * It is a climb as well as a shaft. The two side walls are 3.6 m apart, a wall jump. What sticks out of the walls is there to be held:
 * the sill of every landing, and in the tower's a bracket beam half way between two of them, the top of the counterweight, and two
 * lengths of the fitters' ladder. Rails, cables and conduit are only to look at, or the climb would be one long pole.
 */
import * as THREE from 'three';
import { FACE } from '../../kit/geo';
import { stencil, type StencilName } from '../../kit/stencil';
import type { Builder } from './build';
import { LIFT, LV, SKIN, type Rect, type Rgb } from './plan';
import { STOREY, towerY } from './planKit';
import { CAR, LIFT2, LIFT2_OPEN, TOWER } from './towerPlan';
import { item, P, part } from './props';
import { notice, plate } from './signage';

const STEEL: Rgb = [0.62, 0.65, 0.68], DARK: Rgb = [0.16, 0.18, 0.2], RED: Rgb = [0.34, 0.09, 0.06], GREASE: Rgb = [0.3, 0.3, 0.3], YELLOW: Rgb = [0.72, 0.5, 0.07];
const WALL = 0.15 + SKIN;

interface Shaft { r: Rect; foot: number; top: number; landings: readonly number[]; label: (i: number) => string; tall: boolean }

/** The car: a floor, three walls of panels, a rail, a dead button board, and a ceiling with a way out through it. */
function car(b: Builder, s: Shaft): void {
  const { g, k } = b, { r, foot: y } = s, x0 = r.x0 + WALL + 0.14, x1 = r.x1 - WALL - 0.14, z0 = r.z0 + WALL + 0.3, z1 = r.z1 - 0.24, cx = (r.x0 + r.x1) / 2, cz = (z0 + z1) / 2;
  const ceil = y + CAR.h, t = 0.12, h = CAR.hatch / 2, hz = (r.z0 + r.z1) / 2 + 0.25, w = (x1 - x0) / 2, d = (z1 - z0) / 2;
  k.unit('liftcar', () => {
    // The floor first: it is what stands on the building. A finger proud, or it would be the same height as the slab.
    b.solid(x0, y, z0, x1, y + 0.03, z1, 'metal', false);
    g.use('rubber').tint(0.5, 0.42, 0.34).box(cx, y + 0.02, cz, w, 0.012, d, FACE.py);
    g.use('steel').tint(...STEEL).box(cx, y + 0.02, z1 - 0.05, w, 0.014, 0.05, FACE.py | FACE.pz);
    for (const [a, c, e, f] of [[x0 - 0.06, z0 - 0.06, x0, z1], [x1, z0 - 0.06, x1 + 0.06, z1], [x0, z0 - 0.06, x1, z0]] as const) b.solid(a, y, c, e, ceil + t, f, 'metal');
    // Panels: brushed steel over a walnut band, a kick strip, seams between.
    const wall = (px: number, pz: number, yaw: number, half: number) => {
      k.push(px, y, pz, yaw);
      g.use('steel').tint(0.5, 0.52, 0.54).box(0, 1.7, 0.004, half, 0.8, 0.004, FACE.pz);
      g.use('wood').tint(0.42, 0.24, 0.13).box(0, 0.56, 0.006, half, 0.36, 0.006, FACE.pz | FACE.py);
      g.use('steelDark').tint(...DARK).box(0, 0.1, 0.012, half, 0.1, 0.012, FACE.pz | FACE.py);
      for (let u = -half; u <= half + 0.01; u += (2 * half) / Math.max(1, Math.round((2 * half) / 0.8))) g.box(u, 1.25, 0.009, 0.008, 1.25, 0.004, FACE.pz | FACE.px | FACE.nx);
      g.use('brass').tint(1, 0.82, 0.55).cyl(-half + 0.12, 0.98, 0.075, half - 0.12, 0.98, 0.075, 0.019, 0.019, 8);
      for (const u of [-half + 0.2, 0, half - 0.2]) g.box(u, 0.98, 0.036, 0.012, 0.012, 0.036, FACE.sides | FACE.py | FACE.ny);
      // Its back, for whoever looks at it from the pit or through a hole.
      g.use('steelDark').tint(0.4).box(0, 1.3, -0.06, half + 0.06, 1.3, 0.004, FACE.nz);
      k.pop();
    };
    wall(cx, z0, 0, w); wall(x0, cz, Math.PI / 2, d); wall(x1, cz, -Math.PI / 2, d);
    // The ceiling round the hatch, four boxes and a rim, its roof plated the same.
    for (const [a, c, e, f] of [[x0, z0, x1, hz - h], [x0, hz + h, x1, z1], [x0, hz - h, cx - h, hz + h], [cx + h, hz - h, x1, hz + h]] as const) {
      b.solid(a, ceil, c, e, ceil + t, f, 'metal', false);
      g.use('paintWhite').tint(0.6, 0.6, 0.57).box((a + e) / 2, ceil + 0.006, (c + f) / 2, (e - a) / 2, 0.006, (f - c) / 2, FACE.ny);
      g.use('steelDark').tint(0.62).box((a + e) / 2, ceil + t - 0.01, (c + f) / 2, (e - a) / 2, 0.01, (f - c) / 2, FACE.py);
    }
    for (const u of [-1, 1]) {
      g.use('steelDark').tint(0.32).box(cx + u * (h + 0.03), ceil + t / 2, hz, 0.03, t / 2 + 0.012, h + 0.06, FACE.all);
      g.box(cx, ceil + t / 2, hz + u * (h + 0.03), h, t / 2 + 0.012, 0.03, FACE.all);
    }
    // Two strips of light either side of it, one of them long gone.
    for (const [u, lit] of [[-1, true], [1, false]] as const) {
      g.use('steelDark').tint(0.4).box(cx + u * (w - 0.36), ceil - 0.012, cz, 0.13, 0.012, d - 0.3, FACE.ny | FACE.sides);
      g.use(lit ? 'lampWarm' : 'plaster').tint(lit ? 0.7 : 0.4).box(cx + u * (w - 0.36), ceil - 0.026, cz, 0.095, 0.003, d - 0.36, FACE.ny);
    }
    // On the roof: the crosshead the cables pull on, a guard round the edge, a box of switches with a red button, and dust.
    g.use('paintYellow').tint(0.6, 0.5, 0.3);
    for (const u of [-1, 1]) g.box(cx, ceil + 0.62, z0 + 0.32 + u * 0.06, w, 0.1, 0.02);
    for (const u of [-1, 1]) g.box(cx + u * (w - 0.05), ceil + 0.36, z0 + 0.32, 0.05, 0.28, 0.06);
    g.use('steelDark').tint(0.5);
    for (let i = 0; i < 6; i++) g.cyl(cx - 0.25 + i * 0.1, ceil + 0.7, z0 + 0.32, cx - 0.25 + i * 0.1, ceil + 0.86, z0 + 0.32, 0.026, 0.02, 6);
    g.use('paintWhite').tint(...STEEL).bevel(x1 - 0.3, ceil + t + 0.16, z1 - 0.4, 0.13, 0.16, 0.09, 0.012);
    g.use('paintRed').tint(1).cyl(x1 - 0.3, ceil + t + 0.32, z1 - 0.4, x1 - 0.3, ceil + t + 0.36, z1 - 0.4, 0.035, 0.03, 10);
    // The front: jambs, a header, and the car's own doors pushed back into them.
    for (const u of [-1, 1]) {
      const inner = cx + u * 1.2, outer = u > 0 ? x1 : x0;
      b.solid(Math.min(inner, outer), y, z1 - 0.06, Math.max(inner, outer), ceil, z1, 'metal');
      g.use('steel').tint(0.5, 0.52, 0.54).box((inner + outer) / 2, y + CAR.h / 2, z1 - 0.03, Math.abs(outer - inner) / 2, CAR.h / 2, 0.03);
    }
    g.tint(1);
  });
  // The board of buttons, every floor there is, none of them lit. Shot, it comes off and sparks.
  item(b, x1 - 0.004, y + 1.35, z1 - 0.42, -Math.PI / 2, () => P(b, { stuff: 'electronics', hp: 24, solid: true }, () => {
    part(b, 'steel', [0.72, 0.74, 0.76], -0.13, -0.42, 0, 0.13, 0.42, 0.018, false, 0.006);
    s.landings.forEach((_, i) => {
      const u = i % 2 ? 0.05 : -0.05, v = 0.06 + Math.floor(i / 2) * 0.085 - 0.34;
      g.use('emissiveDim').tint(0.25).cyl(u, v, 0.018, u, v, 0.024, 0.022, 0.022, 10);
      g.use('steelDark').tint(0.3).cyl(u, v, 0.016, u, v, 0.02, 0.028, 0.028, 10);
    });
    g.use('emissiveRed').tint(0.8).box(0, 0.3, 0.02, 0.08, 0.03, 0.002, FACE.pz);
    g.tint(1);
  }), { thin: true, anchor: [0, 0, -0.03] });
  notice(b, cx - 0.9, y + 1.62, z0 + 0.012, 0, 'notice-lift');
  k.light(cx - w + 0.5, ceil - 0.4, cz, 0xffcf94, 13, 4.2);
}

/** Everything on the walls from the car's roof to the wheel at the top. */
function shaft(b: Builder, s: Shaft): void {
  const { g, k } = b, { r, foot, top } = s, x0 = r.x0 + WALL, x1 = r.x1 - WALL, z0 = r.z0 + (r === LIFT ? 0.3 : 0.3) + SKIN, z1 = r.z1 - WALL, cx = (r.x0 + r.x1) / 2, h = top - foot;
  // The rails the car ran on, a T each side, tied back every couple of metres.
  for (const u of [-1, 1]) {
    const x = u > 0 ? x1 : x0;
    g.use('steel').tint(0.5, 0.5, 0.48).box(x - u * 0.075, foot + h / 2, -16, 0.075, h / 2, 0.009, FACE.pz | FACE.nz | FACE.px | FACE.nx);
    g.box(x - u * 0.008, foot + h / 2, -16, 0.008, h / 2, 0.065, FACE.pz | FACE.nz | (u > 0 ? FACE.nx : FACE.px));
    for (let y = foot + 1.4; y < top - 0.5; y += 2.2) g.use('steelDark').tint(...GREASE).box(x - u * 0.03, y, -16, 0.03, 0.05, 0.16);
  }
  // Cables, from the wheel down to the car, and the loop that never hung straight.
  g.use('steelDark').tint(0.26);
  for (let i = 0; i < 6; i++) g.cyl(cx - 0.25 + i * 0.1, foot + CAR.h + 0.86, z0 + 0.41, cx - 0.25 + i * 0.1, top - 1.05, z0 + 0.41, 0.011, 0.011, 4, false, false);
  g.use('rubber').tint(0.14).tube([x0 + 0.5, top - 1.4, z0 + 0.05, x0 + 0.5, foot + CAR.h + 2.6, z0 + 0.05, x0 + 0.62, foot + CAR.h + 1.6, z0 + 0.2, x0 + 0.8, foot + CAR.h + 1.9, z0 + 0.3, x0 + 0.86, foot + CAR.h + 0.2, z0 + 0.34], 0.022, 5);
  // Conduit up the corner, with a box at every landing.
  g.use('steelDark').tint(0.42).cyl(x1 - 0.12, foot + CAR.h + 0.4, z1 - 0.05, x1 - 0.12, top - 0.6, z1 - 0.05, 0.022, 0.022, 6, false, false);
  s.landings.forEach((y, i) => {
    if (y > foot) landing(b, s, y, i, x0, x1, z1, cx);
    if (y > foot) g.use('steelDark').tint(0.36).bevel(x1 - 0.12, y + 2.2, z1 - 0.06, 0.09, 0.13, 0.055, 0.01);
  });
  // The machine at the top: two beams across, the wheel, the motor behind it.
  const m = top - 0.9;
  k.unit('post', () => {
    b.solid(x0, m - 0.12, z0 + 0.12, x1, m + 0.12, z0 + 0.24, 'metal', false);
    for (const z of [z0 + 0.18, z0 + 0.64]) {
      for (const v of [-0.11, 0.11]) g.use('steelDark').tint(...RED).box(cx, m + v, z, (x1 - x0) / 2, 0.012, 0.07);
      g.box(cx, m, z, (x1 - x0) / 2, 0.11, 0.008, FACE.pz | FACE.nz);
    }
    g.use('steelDark').tint(0.5).cyl(cx - 0.3, m + 0.38, z0 + 0.41, cx + 0.3, m + 0.38, z0 + 0.41, 0.34, 0.34, 18);
    for (const u of [-0.33, 0.33]) g.use('paintYellow').tint(0.6, 0.45, 0.2).cyl(cx + u, m + 0.38, z0 + 0.41, cx + u + 0.03 * Math.sign(u), m + 0.38, z0 + 0.41, 0.38, 0.38, 18);
    g.use('paintWhite').tint(0.2, 0.34, 0.36).cyl(cx + 0.5, m + 0.42, z0 + 0.41, cx + 1.1, m + 0.42, z0 + 0.41, 0.26, 0.26, 14);
    g.tint(1);
  });
  // Bulkhead lamps in the corner: every landing in the short one, every other in the tall.
  s.landings.forEach((y, i) => {
    if (y <= foot || (s.tall && i % 2)) return;
    const ly = y + 1.4;
    item(b, x0 + 0.02, ly, z1 - 0.35, Math.PI / 2, () => {
      const box = P(b, { stuff: 'metal', hp: 40 }, () => { g.use('steelDark').tint(0.4).bevel(0, 0, 0.03, 0.09, 0.13, 0.03, 0.01); g.tint(1); });
      P(b, { stuff: 'lamp', hp: 8, on: [box], solid: true }, () => { g.use('lampWarm').tint(1).bevel(0, 0, 0.085, 0.06, 0.1, 0.03, 0.015); });
      P(b, { stuff: 'metal', hp: 20, on: [box], light: true }, () => { g.use('steelDark').tint(0.3); for (const v of [-0.05, 0.05]) g.box(0, v, 0.122, 0.075, 0.005, 0.005); g.box(0, 0, 0.122, 0.005, 0.11, 0.005); g.tint(1); });
    }, { thin: true, anchor: [0, 0, -0.05] });
    k.light(x0 + 0.5, ly - 0.15, z1 - 0.6, s.tall ? 0xffdcae : 0xffc27a, s.tall ? 24 : 14, s.tall ? 9 : 6);
  });
}

/** One landing from inside: a sill to hang from and the plate under it, a number on the wall, and in the tower a beam half way up to the next. */
function landing(b: Builder, s: Shaft, y: number, i: number, x0: number, x1: number, z1: number, cx: number): void {
  const { g, k } = b, out = 0.26;
  k.unit('sill', () => {
    b.solid(cx - 1.32, y - 0.14, z1 - out, cx + 1.32, y, z1 + 0.06, 'metal', false);
    g.use('steel').tint(...STEEL).box(cx, y - 0.02, z1 - out / 2 + 0.03, 1.32, 0.02, out / 2 + 0.03);
    // Gold on its lip, as on every edge outside that is there to be held.
    g.use('paintWhite').tint(...YELLOW).box(cx, y - 0.07, z1 - out - 0.004, 1.32, 0.045, 0.008);
    g.use('steelDark').tint(...DARK).box(cx, y - 0.08, z1 - out / 2, 1.32, 0.05, out / 2 - 0.01);
    for (const u of [-1.1, 0, 1.1]) g.box(cx + u, y - 0.3, z1 - 0.08, 0.03, 0.22, 0.08);
    // The toe guard, a steel apron down the wall.
    g.use('steelDark').tint(0.34).box(cx, y - 0.42, z1 - 0.012, 1.3, 0.3, 0.012, FACE.nz | FACE.ny);
    g.tint(1);
  }, [new THREE.Vector3(cx - 1, y - 0.1, z1 + 0.2), new THREE.Vector3(cx + 1, y - 0.1, z1 + 0.2)]);
  // Which floor this is, on the wall beside the door, for whoever comes by without one.
  const word = s.label(i);
  k.push(x0 + 0.004, y + 1.1, -15.05, Math.PI / 2);
  [...word].forEach((c, n) => stencil(k, c as StencilName, (n - (word.length - 1) / 2) * 0.62, 0, 0.004, 0.95, [0.62, 0.6, 0.54]));
  k.pop();
  if (!s.tall || i + 1 >= s.landings.length) return;
  // A beam across the back wall that the rails are bolted to: the hold between this landing and the next.
  const by = y + 2.35, z0 = LIFT2.z0 + 0.3 + SKIN;
  if (i === 5) return; // the counterweight is in its place there
  k.unit('sill', () => {
    b.solid(x0, by - 0.16, z0, x1, by, z0 + 0.24, 'metal', false);
    g.use('steelDark').tint(...RED).box(cx, by - 0.012, z0 + 0.12, (x1 - x0) / 2, 0.012, 0.12);
    g.box(cx, by - 0.148, z0 + 0.12, (x1 - x0) / 2, 0.012, 0.12);
    g.box(cx, by - 0.08, z0 + 0.11, (x1 - x0) / 2, 0.06, 0.01, FACE.pz | FACE.nz);
    g.use('paintWhite').tint(...YELLOW).box(cx, by - 0.012, z0 + 0.242, (x1 - x0) / 2, 0.014, 0.004, FACE.pz);
    for (const u of [-1.2, 0, 1.2]) g.use('steelDark').tint(0.3).box(cx + u, by - 0.08, z0 + 0.12, 0.012, 0.07, 0.11);
    g.tint(1);
  }, [new THREE.Vector3(x0 - 0.1, by - 0.1, z0 + 0.1), new THREE.Vector3(x1 + 0.1, by - 0.1, z0 + 0.1)]);
}

/** Iron weights in a frame, stopped where they were the day the car was: half way up the back wall. */
function counterweight(b: Builder, y: number): void {
  const { g, k } = b, cx = (LIFT2.x0 + LIFT2.x1) / 2, z0 = LIFT2.z0 + 0.3 + SKIN, h = 2.6, w = 0.95, d = 0.3;
  k.unit('sill', () => {
    b.solid(cx - w, y, z0, cx + w, y + h, z0 + d, 'metal', false);
    for (let i = 0; i < 9; i++) g.use('steelDark').tint(0.3 + (i % 3) * 0.05).bevel(cx, y + 0.17 + i * 0.262, z0 + d / 2, w - 0.09, 0.122, d / 2 - 0.02, 0.012);
    for (const u of [-1, 1]) g.use('paintYellow').tint(0.62, 0.46, 0.2).box(cx + u * (w - 0.045), y + h / 2, z0 + d / 2, 0.045, h / 2, d / 2);
    g.box(cx, y + h - 0.05, z0 + d / 2, w, 0.05, d / 2); g.box(cx, y + 0.04, z0 + d / 2, w, 0.04, d / 2);
    g.use('steelDark').tint(0.26);
    for (let i = 0; i < 4; i++) g.cyl(cx - 0.15 + i * 0.1, y + h, z0 + 0.15, cx - 0.15 + i * 0.1, LIFT2.top - 1, z0 + 0.15, 0.011, 0.011, 4, false, false);
    g.tint(1);
  }, [new THREE.Vector3(cx - w, y + h / 2, z0 - 0.1), new THREE.Vector3(cx + w, y + h / 2, z0 - 0.1)]);
}

/** A length of the fitters' ladder, up the east wall. The one above and the one below came off. */
function ladder(b: Builder, y0: number, y1: number, z: number): void {
  const { g, k } = b, x = LIFT2.x1 - WALL - 0.14;
  k.unit('sill', () => {
    b.solid(x - 0.03, y0, z - 0.22, x + 0.03, y1, z + 0.22, 'metal', false);
    g.use('steelDark').tint(0.5, 0.46, 0.3);
    for (const s of [-1, 1]) g.box(x, (y0 + y1) / 2, z + s * 0.2, 0.03, (y1 - y0) / 2, 0.012);
    for (let y = y0 + 0.15; y < y1 - 0.05; y += 0.28) g.cyl(x, y, z - 0.2, x, y, z + 0.2, 0.013, 0.013, 6, false, false);
    for (const y of [y0 + 0.3, y1 - 0.3]) for (const s of [-1, 1]) g.box(x + 0.07, y, z + s * 0.2, 0.07, 0.02, 0.012);
    // The last rung of the one that came off, hanging by a bolt.
    g.cyl(x, y1 + 0.02, z - 0.2, x + 0.05, y1 + 0.34, z - 0.08, 0.014, 0.014, 5);
    g.tint(1);
  }, [new THREE.Vector3(x + 0.2, y0 + 0.3, z), new THREE.Vector3(x + 0.2, y1 - 0.3, z)]);
}

/** Tape across a doorway on its public side: a cross and a strand at the waist, from jamb to jamb. */
export function taped(b: Builder, x: number, y: number, z: number): void {
  const w = 1.32, f = z + 0.24;
  for (const [ya, yb] of [[2.05, 0.75], [0.62, 1.95], [1.28, 1.34]] as const) b.spec.tapes.push({ a: [x - w, y + ya, f], b: [x + w, y + yb, f + 0.015 * (ya > 1.9 ? 1 : 0)] });
}

export function authorLifts(b: Builder): void {
  const small: Shaft = { r: LIFT, foot: 0, top: LIFT.top, landings: [LV.g, LV.f2, LV.roof], label: i => String(i), tall: false };
  const floors = [STOREY, ...Array.from({ length: 11 }, (_, i) => towerY(i + 1)), TOWER.top];
  const tall: Shaft = { r: LIFT2, foot: STOREY, top: LIFT2.top, landings: floors, label: i => String(i), tall: true };
  for (const s of [small, tall]) { car(b, s); shaft(b, s); }
  counterweight(b, towerY(5) + 1.4);
  ladder(b, towerY(2) + 0.5, towerY(3) - 0.3, -15.1);
  ladder(b, towerY(8) + 0.5, towerY(9) - 0.3, -15.1);
  // Every pair that stands open is taped off, and the shut pair in front of each car.
  for (const y of small.landings) taped(b, 4, y, LIFT.z1);
  for (const [i, y] of floors.entries()) if (!i || LIFT2_OPEN.includes(i) || i > 11) taped(b, -16, y, LIFT2.z1);
  // The call plate and the number beside every pair in the tower.
  floors.forEach((y, i) => {
    b.deco('steel', [0.72, 0.74, 0.78], -14.42, y + 1.0, -13.84, -14.26, y + 1.44, -13.8, 0.01);
    for (const h of [1.14, 1.3]) b.g.use('emissiveDim').tint(0.5).cyl(-14.34, y + h, -13.8, -14.34, y + h, -13.785, 0.03, 0.03, 10);
    b.g.tint(1);
    if (i > 0 && i < 12) plate(b, -14.34, y + 1.85, -13.845, 0, `tower-${i}`);
  });
}

/** What is screwed to a door leaf, by its make: hinges, handles, bars, plates, a closer, a small window; and a glass leaf's frame. */
import type { DoorMake } from './plan';
import { FRAME } from './tempered';

/** A box on a leaf: its middle from the leaf's lower hinge corner, its size, its colour, and which cell under it holds it. */
export interface Part { x: number; y: number; z: number; w: number; h: number; d: number; color: number }

const BRASS = 0xe8bb76, BRONZE = 0x50382a, BLACK = 0x241e1b, STEEL = 0xb4bac0, DARK = 0x2b3036, RED = 0x6e1b14, LITE = 0x1b262b;

/** `alive` says whether the leaf is still there at a point, `out` how far it is bent from flat there. */
export function fittings(make: DoorMake, w: number, h: number, exterior: boolean, latched: boolean, whole: boolean, alive: (x: number, y: number) => boolean, out: (x: number, y: number) => number): Part[] {
  const parts: Part[] = [];
  const add = (x: number, y: number, pw: number, ph: number, d: number, color: number, z = 0) => parts.push({ x, y, z: z + out(x, y), w: pw, h: ph, d, color });
  if (make === 'wood') {
    for (const f of [0.1875, 0.8125]) if (alive(0.04, h * f)) {
      const y = h * f;
      add(0.06, y, 0.126, 0.15, 0.097, BRONZE);
      add(0.061, y, 0.113, 0.128, 0.103, BRASS);
      add(0.01, y, 0.04, 0.21, 0.125, BRONZE);
      for (const dy of [-0.04, 0.04]) add(0.09, y + dy, 0.012, 0.012, 0.11, BLACK);
    }
    if (latched && alive(w - 0.116, 1.29) && alive(w - 0.116, 1.01)) {
      add(w - 0.116, 1.15, 0.117, 0.435, 0.091, BLACK);
      add(w - 0.116, 1.15, 0.095, 0.41, 0.098, BRONZE);
      for (const y of [1.01, 1.29]) add(w - 0.116, y, 0.047, 0.045, 0.187, BRASS);
      add(w - 0.116, 1.15, 0.033, 0.324, 0.199, BRASS);
    }
    // The kick plate comes off if wood underneath it breaks away.
    if (whole) {
      add(w / 2, 0.155, w - 0.08, 0.21, 0.09, BRONZE);
      add(w / 2, 0.25, w - 0.08, 0.012, 0.096, BRASS);
    }
    return parts;
  }
  if (make === 'steel') {
    const T = 0.028;
    for (const f of [0.1, 0.5, 0.9]) if (alive(0.04, h * f)) {
      add(0.008, h * f, 0.036, 0.13, 0.082, STEEL);
      add(0.008, h * f, 0.04, 0.012, 0.088, DARK);
    }
    // A panic bar across the inside, a pull and its plate outside.
    if (latched && alive(w * 0.3, 1.05) && alive(w * 0.7, 1.05)) {
      for (const x of [0.13, w - 0.12]) add(x, 1.05, 0.1, 0.105, 0.07, DARK, T + 0.03);
      add(w / 2, 1.05, w - 0.2, 0.05, 0.036, exterior ? RED : STEEL, T + 0.055);
      add(w / 2, 1.05, w - 0.16, 0.1, 0.012, STEEL, T + 0.004);
      add(w - 0.13, 1.13, 0.11, 0.42, 0.008, STEEL, -T - 0.004);
      add(w - 0.13, 1.13, 0.026, 0.3, 0.024, STEEL, -T - 0.05);
      for (const y of [0.995, 1.265]) add(w - 0.13, y, 0.026, 0.026, 0.05, STEEL, -T - 0.026);
    }
    if (alive(w / 2, 0.16) && alive(w * 0.2, 0.16) && alive(w * 0.8, 0.16)) add(w / 2, 0.17, w - 0.1, 0.24, 2 * T + 0.008, STEEL);
    // The arm that shuts it, along the head.
    if (alive(0.3, h - 0.1)) { add(0.27, h - 0.075, 0.27, 0.06, 0.055, DARK, T + 0.028); add(0.2, h - 0.03, 0.34, 0.018, 0.022, STEEL, T + 0.07); }
    // Wired glass in a steel rim: inside doors only, so an outside one gives nothing away.
    if (!exterior && w > 0.7 && alive(w * 0.68, 1.75) && alive(w * 0.68, 1.5)) {
      add(w * 0.68, 1.68, 0.2, 0.62, 2 * T + 0.018, DARK);
      add(w * 0.68, 1.68, 0.15, 0.57, 2 * T + 0.022, LITE);
    }
    return parts;
  }
  if (make === 'lift') {
    // The edge the two halves close on, and a rail at the foot that runs in the sill.
    if (alive(w - 0.03, h / 2) && alive(w - 0.03, h * 0.2) && alive(w - 0.03, h * 0.8)) add(w - 0.014, h / 2, 0.028, h - 0.02, 0.066, DARK);
    if (whole) { add(w / 2, 0.03, w - 0.02, 0.05, 0.07, DARK); add(w / 2, h - 0.03, w - 0.02, 0.05, 0.07, DARK); }
    return parts;
  }
  if (make === 'hatch') {
    const T = 0.028;
    for (const f of [0.2, 0.8]) if (alive(0.04, h * f)) { add(0.01, h * f, 0.05, 0.16, 0.085, DARK); add(0.08, h * f, 0.13, 0.05, 0.075, STEEL); }
    // A stiffening rib each way on the back, and the bar that is the catch, with a red grip under it.
    if (alive(w / 2, h * 0.3) && alive(w / 2, h * 0.7)) add(w / 2, h / 2, 0.05, h - 0.16, 0.04, DARK, -T - 0.02);
    if (latched && alive(w * 0.75, h / 2)) {
      add(w - 0.16, h / 2, 0.2, 0.2, 0.012, STEEL, T + 0.006);
      add(w - 0.16, h / 2, 0.035, 0.17, 0.03, RED, T + 0.05);
      for (const s of [-1, 1]) add(w - 0.16, h / 2 + s * 0.07, 0.035, 0.03, 0.045, RED, T + 0.026);
      add(w - 0.05, h / 2, 0.1, 0.05, 0.05, STEEL, 0);
    }
    return parts;
  }
  return frame(w, h);
}

/** The frame of a glass leaf: stiles, head and foot, a patch on each hinge and a tall pull on both faces. */
export function frame(w: number, h: number): Part[] {
  const F = FRAME, parts: Part[] = [];
  const add = (x: number, y: number, pw: number, ph: number, d: number, color: number, z = 0) => parts.push({ x, y, z, w: pw, h: ph, d, color });
  for (const x of [F.side / 2, w - F.side / 2]) add(x, h / 2, F.side, h, F.depth, DARK);
  add(w / 2, h - F.top / 2, w - 2 * F.side, F.top, F.depth, DARK);
  add(w / 2, F.foot / 2, w - 2 * F.side, F.foot, F.depth, DARK);
  for (const y of [0.1, h - 0.1]) add(0.02, y, 0.05, 0.12, 0.075, STEEL);
  for (const z of [-1, 1]) {
    add(w - F.side - 0.045, 1.14, 0.032, 0.92, 0.032, STEEL, z * 0.075);
    for (const y of [0.8, 1.48]) add(w - F.side - 0.03, y, 0.05, 0.028, 0.03, STEEL, z * 0.045);
  }
  return parts;
}

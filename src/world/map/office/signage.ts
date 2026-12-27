/**
 * The Office's signs as objects: a plate on standoffs, a poster in a snap frame, a panel on rods, a lit box, letters cut from metal.
 * What is printed on them is `signs/art.ts`; the standard and the full list are in docs/notes/world.md, "The Office's signs".
 * All of it is furniture in thin items, so every sign is found by rounds, comes away in its own manner, falls with what it is fixed
 * to and is back on a reset. Frames: a sign faces local +z, with its middle at the origin and the wall at z = 0.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { ItemSpec, PartSpec } from '../../furniture';
import type { Builder } from './build';
import { CANOPY, LV, SKIN, type Rgb } from './plan';
import { at, item, loose, P, panel, rag } from './props';
import { ART, SHOPS, uvOf } from './signs/art';
import { strokes, type Face, type Path } from './signs/lettering';

const N = 0, S = Math.PI, E = Math.PI / 2, W = -Math.PI / 2;
const ALUMINIUM: Rgb = [0.62, 0.64, 0.66], INK: Rgb = [0.12, 0.14, 0.15], BRASS: Rgb = [1, 0.86, 0.6], WALNUT: Rgb = [0.5, 0.27, 0.15];

/** A picture flat at depth `z`, `k` times its true size. */
export function print(b: Builder, id: string, z: number, o: { x?: number; y?: number; k?: number; lit?: boolean } = {}): void {
  const a = ART[id]!, k = (o.k ?? 1) / 2, x = o.x ?? 0, y = o.y ?? 0, [u0, v0, u1, v1] = uvOf(id);
  b.g.use(o.lit ? 'printLit' : 'print').tint(1).quadRect(x - a.w * k, y - a.h * k, z, x + a.w * k, y + a.h * k, u0, v0, u1, v1);
}
const box = (b: Builder, mat: Mat, tint: Rgb, x: number, y: number, z: number, hx: number, hy: number, hz: number, faces: number = FACE.all): void => { b.g.use(mat).tint(...tint).box(x, y, z, hx, hy, hz, faces); b.g.tint(1); };
/** Shot, it swings down on one of its two upper fixings. */
const swing = (b: Builder, w: number, h: number): PartSpec['hang'] => {
  const m = b.g.m, s = rag(m[3]!, m[11]!) > 0.5 ? 1 : -1;
  return { at: [-s * w * 0.46, h * 0.44, 0.01], axis: [0, 0, 1], angle: -s * (0.95 + rag(m[11]!, m[3]!) * 0.35) };
};
const FIXED: ItemSpec = { thin: true, anchor: [0, 0, 0], skin: SKIN };
/** Paper on a wall: one light part. */
const stuck = (b: Builder, x: number, y: number, z: number, yaw: number, hp: number, fn: () => void, skin = SKIN): void => item(b, x, y, z, yaw, () => P(b, { stuff: 'paper', hp, light: true, solid: true }, fn), { ...FIXED, skin });

/** A rigid plate on two dark spacers, or tight to the wall with `stand` 0. */
export function plate(b: Builder, x: number, y: number, z: number, yaw: number, id: string, o: { stand?: number; k?: number; edge?: Rgb; more?: (z: number) => void } = {}): void {
  item(b, x, y, z, yaw, () => {
    const a = ART[id]!, k = o.k ?? 1, w = a.w * k, h = a.h * k, s = o.stand ?? 0.012, t = 0.005;
    P(b, { stuff: 'metal', hp: 20, solid: true, hang: swing(b, w, h) }, () => {
      if (s > 0) for (const e of [-1, 1]) box(b, 'steelDark', INK, e * w * 0.36, 0, s / 2, 0.012, h * 0.3, s / 2, FACE.sides);
      box(b, 'steel', o.edge ?? ALUMINIUM, 0, 0, s + t / 2, w / 2 + 0.002, h / 2 + 0.002, t / 2, FACE.sides | FACE.py | FACE.ny);
      print(b, id, s + t + 0.0005, { k });
      o.more?.(s + t);
    });
  }, FIXED);
}

/** Behind an aluminium snap frame. */
export function poster(b: Builder, x: number, y: number, z: number, yaw: number, id: string): void {
  item(b, x, y, z, yaw, () => {
    const a = ART[id]!, w = a.w / 2, h = a.h / 2;
    P(b, { stuff: 'metal', hp: 26, solid: true, paper: 1, hang: swing(b, a.w, a.h) }, () => {
      for (const s of [-1, 1]) {
        b.g.use('steel').tint(...ALUMINIUM).bevel(0, s * (h + 0.006), 0.011, w + 0.022, 0.016, 0.011, 0.006);
        b.g.bevel(s * (w + 0.006), 0, 0.011, 0.016, h - 0.01, 0.011, 0.006);
      }
      print(b, id, 0.009);
    });
  }, FIXED);
}

/** Paper in a pouch, taped at the corners, its middle off the wall and one corner tired. */
export function notice(b: Builder, x: number, y: number, z: number, yaw: number, id: string): void {
  stuck(b, x, y, z, yaw, 6, () => print(b, id, 0.006));
}

/** Hung across the way on two rods from the ceiling at `top`: `front` faces local +z, `back` the other way. */
function hanging(b: Builder, x: number, y: number, z: number, yaw: number, front: string, back: string, top: number): void {
  item(b, x, y, z, yaw, () => {
    const a = ART[front]!, k = 1.3, w = (a.w * k) / 2, h = (a.h * k) / 2, up = top - y;
    const rods = [-1, 1].map(s => P(b, { stuff: 'metal', hp: 60 }, () => {
      b.g.use('steelDark').tint(0.5).cyl(s * w * 0.8, h, 0, s * w * 0.8, up, 0, 0.007, 0.007, 6, false, false);
      b.g.cyl(s * w * 0.8, up - 0.02, 0, s * w * 0.8, up, 0, 0.035, 0.035, 8);
      b.g.tint(1);
    }));
    const s = rag(x, z) > 0.5 ? 1 : -1;
    P(b, { stuff: 'metal', hp: 34, on: rods, need: 2, solid: true, hang: { at: [-s * w * 0.8, h, 0], axis: [0, 0, 1], angle: -s * 1.1 } }, () => {
      box(b, 'steel', ALUMINIUM, 0, 0, 0, w + 0.012, h + 0.012, 0.014);
      print(b, front, 0.0155, { k });
      at(b, 0, 0, 0, S, () => print(b, back, 0.0155, { k }));
    });
  }, { thin: true, anchor: [0, up4(y, top), 0] });
}
/** Into the slab the rods are bolted to. */
const up4 = (y: number, top: number): number => top - y + 0.15;

/** Stands out from the wall on a bracket, printed both sides. (x, z) is on the wall. */
export function flag(b: Builder, x: number, y: number, z: number, yaw: number, id: string, o: { k?: number; mat?: Mat; tint?: Rgb } = {}): void {
  item(b, x, y, z, yaw, () => {
    const a = ART[id]!, k = o.k ?? 1, w = a.w * k, h = a.h * k, mid = 0.07 + w / 2;
    P(b, { stuff: 'metal', hp: 34, solid: true, hang: { at: [0, h / 2, 0.04], axis: [1, 0, 0], angle: 0.9 } }, () => {
      box(b, 'steelDark', INK, 0, 0, 0.006, 0.03, h * 0.42, 0.006);
      for (const s of [-1, 1]) box(b, 'steelDark', INK, 0, s * h * 0.34, 0.04, 0.008, 0.012, 0.035);
      box(b, o.mat ?? 'steel', o.tint ?? ALUMINIUM, 0, 0, mid, 0.013 * k, h / 2 + 0.008, w / 2 + 0.008);
      for (const s of [-1, 1]) at(b, 0, 0, mid, s * E, () => print(b, id, 0.013 * k + 0.0015, { k }));
    });
  }, FIXED);
}

/** A shallow steel box with a lit face, over a door. */
export function lightbox(b: Builder, x: number, y: number, z: number, yaw: number, id: string): void {
  item(b, x, y, z, yaw, () => {
    const a = ART[id]!;
    P(b, { stuff: 'electronics', hp: 18, solid: true, hang: swing(b, a.w, a.h) }, () => {
      b.g.use('paintWhite').tint(0.8, 0.8, 0.77).bevel(0, 0, 0.035, a.w / 2 + 0.014, a.h / 2 + 0.014, 0.035, 0.008);
      print(b, id, 0.0715, { lit: true });
      b.g.tint(1);
    });
  }, FIXED);
}

/** The centre line of a stroke cut from plate, `d` thick: face at z = d, its edges back to 0. */
function stroke(b: Builder, path: Path, half: number, h: number, d: number, cut: boolean, m: Metal): void {
  const all = path.filter((q, i) => !i || Math.hypot(q[0] - path[i - 1]![0], q[1] - path[i - 1]![1]) > 1e-4);
  // Every other point of a gentle curve is enough for metal this size.
  const bend = (i: number): number => { const a = all[i - 1]!, c = all[i]!, e = all[i + 1]!, t = Math.atan2(e[1] - c[1], e[0] - c[0]) - Math.atan2(c[1] - a[1], c[0] - a[0]); return Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); };
  let kept = true;
  const p = all.filter((_, i) => (kept = !kept || i === 0 || i === all.length - 1 || bend(i) > 0.4 || bend(i) < 0.01)), n = p.length, g = b.g;
  if (n < 2) return;
  const loop = n > 3 && Math.hypot(p[0]![0] - p[n - 1]![0], p[0]![1] - p[n - 1]![1]) < 1e-3;
  const dir = (i: number): [number, number] => { const a = p[i]!, c = p[i + 1]!, l = Math.hypot(c[0] - a[0], c[1] - a[1]); return [(c[0] - a[0]) / l, (c[1] - a[1]) / l]; };
  const side = (i: number): [number, number][] => {
    const before = i ? dir(i - 1) : loop ? dir(n - 2) : dir(0), after = i < n - 1 ? dir(i) : loop ? dir(0) : before;
    let nx = -(before[1] + after[1]), ny = before[0] + after[0];
    const l = Math.hypot(nx, ny) || 1, reach = half / Math.max(0.45, l / 2);
    nx = (nx / l) * reach; ny = (ny / l) * reach;
    const end = !loop && (i === 0 ? -1 : i === n - 1 ? 1 : 0), t = i ? before : after;
    return [1, -1].map(s => {
      let x = p[i]![0] + nx * s, y = p[i]![1] + ny * s;
      if (end) {
        // A square end runs half a stroke on; a slanting one is cut level with the line.
        const level = Math.abs(p[i]![1]) < 0.2 ? 0 : Math.abs(p[i]![1] - 1) < 0.2 ? 1 : null;
        const on = cut && level !== null && Math.abs(t[1]) > 0.3 ? (level - y) / t[1] : end * half;
        x += t[0] * on; y += t[1] * on;
      } else if (cut) y = Math.min(1, Math.max(y, Math.min(0, p[i]![1])));
      return [x * h, y * h] as [number, number];
    });
  };
  for (let i = 0; i < n - 1; i++) {
    const [[lx, ly], [rx, ry]] = side(i) as [[number, number], [number, number]], [[mx, my], [sx, sy]] = side(i + 1) as [[number, number], [number, number]];
    if (m.glow) g.use('panelLit').tint(m.glow);
    g.quad(rx, ry, d, sx, sy, d, mx, my, d, lx, ly, d);
    if (m.glow) g.use(m.mat).tint(...m.tint);
    // On letters a hand high nobody sees the edges.
    if (h < 0.16) continue;
    g.quad(lx, ly, d, mx, my, d, mx, my, 0, lx, ly, 0);
    g.quad(sx, sy, d, rx, ry, d, rx, ry, 0, sx, sy, 0);
    if (!loop && i === 0) g.quad(lx, ly, d, lx, ly, 0, rx, ry, 0, rx, ry, d);
    if (!loop && i === n - 2) g.quad(sx, sy, d, sx, sy, 0, mx, my, 0, mx, my, d);
  }
}

export interface Metal extends Face { h: number; /** Thickness, and how far off the wall it stands. */ d: number; off?: number; mat: Mat; tint: Rgb; hp?: number; /** An opal face with a lamp behind it, this bright. */ glow?: number }
/** Writes one line of cut letters centred on x = 0, its baseline at y = 0. `each` wraps every letter. */
function cutLine(b: Builder, words: string, m: Metal, each: (x: number, fn: () => void) => void): void {
  const line = strokes(words, m), half = (m.weight ?? 0.135) / 2;
  for (const l of line.letters) {
    const x = (l.x + l.w / 2 - line.width / 2) * m.h;
    each(x, () => {
      b.k.push(-l.w * m.h / 2, 0, m.off ?? 0);
      b.g.use(m.mat).tint(...m.tint);
      for (const p of l.paths) stroke(b, p, half, m.h, m.d, l.cut, m);
      b.k.pop();
      // The two pins it stands on.
      if ((m.off ?? 0) > 0.05) for (const y of [0.2, 0.8]) box(b, 'steelDark', INK, 0, y * m.h, m.off! / 2, 0.008, 0.008, m.off! / 2, FACE.sides);
      b.g.tint(1);
    });
  }
}
/** Letters that share a fixing: one item, each letter its own piece. */
export function letters(b: Builder, x: number, y: number, z: number, yaw: number, words: string, m: Metal): void {
  item(b, x, y, z, yaw, () => cutLine(b, words, m, (u, fn) => P(b, { stuff: 'metal', hp: m.hp ?? 16, hang: { at: [0, 0, 0], axis: [0, 0, 1], angle: 0.25 } }, () => { b.k.push(u, 0, 0); fn(); b.k.pop(); })), FIXED);
}

/** The crest, its print on a shield of metal: a part of the item being made. */
function crestPart(b: Builder, id: string, size: number, d: number, mat: Mat, tint: Rgb, on?: number[]): void {
  P(b, { stuff: 'metal', hp: 40, solid: true, hang: swing(b, size, size), ...(on ? { on } : {}) }, () => {
    const right: [number, number][] = [[0.4, 0.47], [0.4, -0.08]];
    for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; right.push([u * u * 0.4 + 2 * u * t * 0.4, -(u * u * 0.08 + 2 * u * t * 0.36 + t * t * 0.5)]); }
    const all = [...right, ...right.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number])];
    b.g.use(mat).tint(...tint);
    all.forEach(([ax, ay], i) => { const [cx, cy] = all[(i + 1) % all.length]!; b.g.quad(ax * size, ay * size, d, ax * size, ay * size, 0, cx * size, cy * size, 0, cx * size, cy * size, d); });
    print(b, id, d, { k: size / ART[id]!.w });
    b.g.tint(1);
  });
}
const shield = (b: Builder, x: number, y: number, z: number, yaw: number, ...crest: [id: string, size: number, d: number, mat: Mat, tint: Rgb]): void => item(b, x, y, z, yaw, () => crestPart(b, ...crest), FIXED);

/** The counter's number, in a steel case hung on two arms. */
function ledBox(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const a = ART['led-serving']!;
    P(b, { stuff: 'electronics', hp: 34, solid: true, hang: swing(b, a.w, a.h) }, () => {
      b.g.use('steelDark').tint(0.16).bevel(0, 0, 0.09, a.w / 2 + 0.045, a.h / 2 + 0.045, 0.06, 0.012);
      for (const s of [-1, 1]) box(b, 'steelDark', INK, s * a.w * 0.36, 0, 0.015, 0.03, 0.12, 0.015);
      print(b, 'led-serving', 0.151, { lit: true });
    });
  }, FIXED);
}

/** Red dispenser with a paper tongue, on a table top. */
function dispenser(b: Builder, x: number, y: number, z: number): void {
  loose(b, x, y, z, N, { stuff: 'plastic', hp: 12, paper: 8 }, () => {
    box(b, 'steelDark', INK, 0, 0.012, 0, 0.1, 0.012, 0.08);
    box(b, 'steel', ALUMINIUM, 0, 0.12, 0, 0.014, 0.1, 0.014);
    b.g.use('paintRed').tint(0.95, 0.3, 0.25).cyl(0, 0.28, -0.05, 0, 0.28, 0.05, 0.11, 0.11, 18);
    box(b, 'paintRed', [0.95, 0.3, 0.25], 0, 0.2, 0.055, 0.045, 0.035, 0.03);
    b.k.push(0, 0.165, 0.09, 0, 0, 0.3);
    box(b, 'paintWhite', [0.93, 0.92, 0.86], 0, 0, 0, 0.026, 0.04, 0.0008);
    b.k.pop();
  });
}

const extinguisherPlate = (b: Builder, x: number, y: number, z: number, yaw: number): void => plate(b, x, y + 1.78, z, yaw, 'extinguisher', { stand: 0 });
/** The small red box to press, and the plate that says so. */
function callPoint(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y + 1.35, z, yaw, () => P(b, { stuff: 'plastic', hp: 8 }, () => {
    b.g.use('paintRed').tint(0.9, 0.2, 0.16).bevel(0, 0, 0.025, 0.055, 0.055, 0.025, 0.01);
    box(b, 'paintWhite', [0.9, 0.9, 0.86], 0, -0.002, 0.0505, 0.033, 0.033, 0.001, FACE.pz);
    b.g.use('rubber').tint(0.4).cyl(0, -0.002, 0.0515, 0, -0.002, 0.053, 0.012, 0.012, 10);
    b.g.tint(1);
  }), FIXED);
  plate(b, x, y + 1.62, z, yaw, 'call-point', { stand: 0, k: 0.85 });
}

/** The folding stand in front of the lift. Nothing to trip on: it has no body. */
function hazardStand(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => P(b, { stuff: 'plastic', hp: 20, light: true }, () => {
    const a = ART['stand-lift']!, lean = 0.2;
    for (const s of [0, 1]) at(b, 0, 0, 0, s * S, () => {
      b.k.push(0, a.h / 2 + 0.03, 0.075, 0, 0, -lean);
      b.g.use('paintYellow').tint(0.9).bevel(0, 0, 0, a.w / 2 + 0.012, a.h / 2 + 0.03, 0.008, 0.005);
      print(b, 'stand-lift', 0.0095);
      b.k.pop();
    });
    b.g.tint(1);
  }), { thin: true });
}

// -------------------------------------------------------------------------------------------------
// Where they go
// -------------------------------------------------------------------------------------------------

/** Faces of the inside walls, a hair proud. */
const NORTH = -5.845, SOUTH = -2.155;

function corridorSigns(b: Builder, y: number): void {
  const up = y > 0, stairs = up ? 0.6 : -2.1;
  plate(b, -16.3, y + 1.55, NORTH, N, up ? 'room-101' : 'room-G05', up ? { edge: BRASS } : {});
  plate(b, -7.3, y + 1.55, NORTH, N, up ? 'room-102' : 'room-G06');
  plate(b, up ? -1 : -0.4, y + 1.55, NORTH, N, up ? 'room-100' : 'room-G07');
  plate(b, 11.7, y + 1.55, NORTH, N, up ? 'room-103' : 'room-G09');
  plate(b, -19.3, y + 1.55, SOUTH, S, up ? 'room-104' : 'room-G04');
  if (!up) plate(b, -7.3, 1.55, SOUTH, S, 'room-G03');
  flag(b, up ? -1 : -3.7, y + 2.75, NORTH, N, up ? 'flag-stairs-1' : 'flag-stairs-g');
  flag(b, 6.05, y + 2.75, NORTH, N, 'flag-lift');
  const dx = up ? -2.35 : 1.1;
  plate(b, dx, y + 1.7, NORTH, N, 'directory', { stand: 0.02, more: z => print(b, 'here', z + 0.002, { x: 0.27, y: up ? 0.203 : -0.099 }) });
  plate(b, 7.95, y + 1.6, NORTH, N, `evacuation-${up ? 1 : 0}`, { stand: 0.006 });
  for (const x of [-25, -12.5, 7]) extinguisherPlate(b, x, y, NORTH, N);
  for (const x of [-26.2, 12.6]) callPoint(b, x, y, NORTH, N);
  hanging(b, -6.2, y + 3.05, -4, E, up ? 'way-first-west' : 'way-west', up ? 'way-first-east' : 'way-east', y + 4);
  // The lift: a notice by the way in, the same one taped by its doors, and the stand.
  notice(b, 6.1, y + 1.55, NORTH, N, 'notice-lift');
  notice(b, 2.51, y + 1.6, -13.793, N, 'notice-lift');
  hazardStand(b, 2.75, y, -12.9, 0.5);
  poster(b, up ? -5.1 : -5.4, y + 1.75, up ? NORTH : SOUTH, up ? N : S, up ? 'poster-morale' : 'poster-compliance');
}

/** A felt board on a wall and what is pinned to it, five sheets. */
export function pinboard(b: Builder, x: number, y: number, z: number, yaw: number, sheets: readonly string[]): void {
  panel(b, x, y, z, yaw, 1.5, 0.95, [0.72, 0.5, 0.3], true, board => {
    // Felt over the board, a strip to each piece of it.
    board.forEach((on, i) => P(b, { stuff: 'cloth', hp: 26, on: [on] }, () => box(b, 'weave', [0.2, 0.34, 0.3], (i - 1) * 0.5, 0, 0.026, 0.25, 0.475, 0.001, FACE.pz)));
    sheets.forEach((id, i) => P(b, { stuff: 'paper', hp: 5, on: [board[Math.min(2, Math.floor(i * 0.6))]!], light: true, paper: 1 }, () => {
      b.k.push(-0.56 + i * 0.28, 0.16 * (i % 2 ? -1 : 0.9), 0.028, 0, (rag(i, 3) - 0.5) * 0.16);
      print(b, id, 0);
      b.k.pop();
    }));
  });
}

function groundSigns(b: Builder): void {
  // Break room: what the staff tell each other. The copy rooms and IT have a board each too.
  pinboard(b, -14.155, 1.75, 8, W, ['sheet-drill', 'sheet-mug', 'sheet-rota', 'sheet-leaving', 'sheet-suggest']);
  pinboard(b, -12.05, 1.85, -17.695, N, ['sheet-toner', 'sheet-drill', 'sheet-copies', 'sheet-jam', 'sheet-leaving']);
  pinboard(b, -4.155, LV.f2 + 1.8, -9.6, W, ['sheet-copies', 'sheet-jam', 'sheet-suggest', 'sheet-toner', 'sheet-rota']);
  pinboard(b, 13.845, LV.f2 + 1.75, -8.45, W, ['sheet-ticket', 'sheet-password', 'sheet-off', 'sheet-drill', 'sheet-ticket']);
  poster(b, -14.155, 1.75, 4.75, W, 'poster-breakages');
  extinguisherPlate(b, -14.155, 0, 1.4, W);
  lightbox(b, -27.695, 3.15, 8, E, 'exit');
  // The public side.
  plate(b, -3.845, 1.55, 4.65, E, 'room-G03');
  plate(b, -3.845, 1.55, 11.3, E, 'room-G02');
  plate(b, 13.845, 1.55, 8.1, W, 'room-G10');
  ledBox(b, -9, 2.95, 8.155, N);
  notice(b, -8.1, 1.6, 8.156, N, 'notice-number');
  dispenser(b, -9, 0.77, 8.62);
  receptionSign(b);
  poster(b, -3.845, 1.75, 16.5, E, 'poster-thanks');
  // The Bureau's name on the marble, on a board: pale stone and brass alone are one colour from the doors.
  item(b, 13.845, 2.72, 1.6, W, () => {
    const board = P(b, { stuff: 'wood', hp: 90, solid: true, hang: { at: [-1.7, 0.95, 0], axis: [0, 0, 1], angle: -0.25 } }, () => { b.g.use('wood').tint(...WALNUT).bevel(0, 0, 0.022, 1.98, 1.03, 0.022, 0.008); b.g.tint(1); });
    const line = (words: string, y: number, h: number): void => cutLine(b, words, { h, d: 0.018, off: 0.012, mat: 'signPaint', tint: [1, 1, 1], weight: 0.17 }, (x, fn) => P(b, { stuff: 'metal', hp: 14, on: [board] }, () => { b.k.push(x, y, 0.044); fn(); b.k.pop(); }));
    line('Office of', -0.36, 0.22);
    line('Societal Compliance', -0.78, 0.285);
    at(b, 0, 0.49, 0.044, N, () => crestPart(b, 'crest-brass', 0.86, 0.03, 'brass', BRASS, [board]));
  }, FIXED);
  hanging(b, 5, 3.05, -1.7, N, 'way-lobby-in', 'way-lobby-out', 4);
  plate(b, 13.845, 3.35, 6, W, 'way-lobby-east', { stand: 0.02 });
  for (const x of [-1.6, 5]) lightbox(b, x, 3.68, 17.695, S, 'exit');
  for (const x of [0, 10]) extinguisherPlate(b, x, 0, 12.535, N);
  // Cubicles.
  plate(b, 14.155, 1.55, -8.35, E, 'room-G09');
  lightbox(b, 21, 3.15, 17.695, S, 'exit');
  for (const z of [-10, 8]) { plate(b, 27.695, 3.05, z, W, 'over-park-g', { stand: 0.02 }); lightbox(b, 27.695, 3.42, z, W, 'exit'); }
  hanging(b, 21, 3.05, -3.2, N, 'way-cubicles-north', 'way-cubicles-south', 4);
  extinguisherPlate(b, 27.695, 0, -6.5, W);
  // The alley doors.
  for (const x of [-9, 10]) lightbox(b, x, 3.15, -17.695, N, 'fire-exit');
  for (const y of [0, LV.f2]) extinguisherPlate(b, -4.155, y, -7.4, W);
}

function receptionSign(b: Builder): void {
  // A walnut board on the two rods over the counter: brushed letters to the public, a hint to the staff.
  item(b, 5, 3.22, 6.15, N, () => {
    const board = P(b, { stuff: 'wood', hp: 60, solid: true, hang: { at: [-1, 0.21, 0], axis: [0, 0, 1], angle: -0.35 } }, () => {
      b.g.use('wood').tint(...WALNUT).bevel(0, 0, 0, 1.35, 0.225, 0.022, 0.006);
      at(b, 0, 0, 0, S, () => print(b, 'counter-back', 0.0235, { k: 0.98 }));
    });
    cutLine(b, 'Reception', { h: 0.27, d: 0.016, off: 0.012, mat: 'signPaint', tint: [1, 1, 1], weight: 0.17 }, (x, fn) => P(b, { stuff: 'metal', hp: 14, on: [board] }, () => { b.k.push(x, -0.115, 0.022); fn(); b.k.pop(); }));
  }, { thin: true, anchor: [0, 0.95, 0] });
  shield(b, 4.02, 0.63, 5.488, N, 'crest-brass', 0.5, 0.014, 'brass', BRASS);
  letters(b, 5.32, 0.66, 5.488, N, 'Regional Office 9', { h: 0.18, d: 0.012, off: 0.008, mat: 'signPaint', tint: [1, 1, 1] });
  letters(b, 5.32, 0.49, 5.488, N, 'Office of Societal Compliance', { h: 0.074, d: 0.008, off: 0.006, mat: 'signPaint', tint: [1, 1, 1], weight: 0.17 });
}

function firstFloorSigns(b: Builder): void {
  const y = LV.f2;
  // Slid into a rail on the glass wall's door posts.
  for (const [z, id] of [[3, 'room-106'], [13, 'room-107']] as const) plate(b, -3.915, y + 1.55, z + 1.2, E, id, { more: d => print(b, 'slider', d + 0.004, { x: -0.0645, y: -0.063 }) });
  plate(b, 14.155, y + 1.55, -10.4, E, 'room-103');
  poster(b, 14.155, y + 1.7, -9.3, E, 'poster-breakages');
  poster(b, 14.155, y + 1.7, -7.2, E, 'poster-triplicate');
  poster(b, -14.8, y + 1.75, NORTH, N, 'poster-triplicate');
  plate(b, 14.155, y + 3.05, -15.4, E, 'way-escape', { stand: 0.02 });
  lightbox(b, 12, y + 2.95, -17.695, N, 'fire-escape');
  hanging(b, 11, y + 3.05, 8, N, 'way-open-north', 'way-open-south', y + 4);
  plate(b, 27.695, y + 3.4, -10, W, 'over-park-1', { stand: 0.02 });
  sticker(b, 15.75, y + 1.5, 17.695, S);
  sticker(b, 27.695, y + 1.5, -7.6, W);
  extinguisherPlate(b, 13, y, NORTH, N);
  extinguisherPlate(b, -14.155, y, 10.2, W);
}
const sticker = (b: Builder, x: number, y: number, z: number, yaw: number): void => stuck(b, x, y, z, yaw, 5, () => print(b, 'sticker-smile', 0.003));

export function indoorSigns(b: Builder): void {
  corridorSigns(b, 0);
  corridorSigns(b, LV.f2);
  groundSigns(b);
  firstFloorSigns(b);
  // On the roof the lift has a door too, and the same review.
  notice(b, 5.52, LV.roof + 1.6, -13.845, N, 'notice-lift');
  flag(b, 2.5, LV.roof + 2.4, -13.845, N, 'flag-lift');
}

/** The building's own front: its name in steel along the parapet, washed from above, and the small plates by its doors. */
export function facadeSigns(b: Builder): void {
  // They stand on the light line round the building as on a rule.
  const steel: Metal = { h: 0.74, d: 0.07, off: 0.07, mat: 'plaster', tint: [0.86, 0.85, 0.8], hp: 60, weight: 0.15, ...(b.day ? {} : { glow: 0.34 }) }, z = 18.3, y = 8.85;
  at(b, 5.75, y, z, N, () => cutLine(b, 'Regional Office 9', steel, (x, fn) => item(b, x, 0, 0, N, () => P(b, { stuff: 'metal', hp: steel.hp, hang: { at: [0, 0.6, 0], axis: [0, 0, 1], angle: rag(x, 1) > 0.5 ? 0.3 : -0.3 } }, fn), { thin: true, anchor: [0, 0.4, -0.05] })));
  shield(b, 0.95, y + 0.38, z, N, 'crest-steel', 0.94, 0.08, 'steel', [0.9, 0.9, 0.88]);
  for (const x of [1.6, 5, 8.4]) item(b, x, 9.72, z, N, () => P(b, { stuff: 'lamp', hp: 14 }, () => {
    b.g.use('steelDark').tint(0.4).cyl(0, 0, 0, 0, 0.12, 0.8, 0.018, 0.018, 6);
    b.k.push(0, 0.1, 0.8, 0, 0, 0.5);
    b.g.bevel(0, 0, 0, 0.42, 0.035, 0.07, 0.012);
    b.g.use('lampWarm').tint(0.8).box(0, -0.037, 0, 0.39, 0.003, 0.05, FACE.ny);
    b.k.pop();
    b.g.tint(1);
  }), FIXED);
  if (!b.day) b.k.light(5, 9.7, z + 1.8, 0xffdcae, 30, 7);
  letters(b, 5, CANOPY.top - 0.235, CANOPY.z1 + 0.002, N, 'Office of Societal Compliance', { h: 0.19, d: 0.02, off: 0.012, mat: 'plaster', tint: [0.86, 0.85, 0.8], weight: 0.15 });
  plate(b, CANOPY.x1 - 0.405, 1.65, 20.3, W, 'hours', { stand: 0.02, edge: BRASS });
  if (!b.day) b.k.light(CANOPY.x1 - 1.6, 2.3, 20.3, 0xffe6c4, 8, 3);
  for (const [x, pz, yaw] of [[-28.3, 9.75, W], [28.3, -8.25, E], [28.3, 9.75, E], [-7.25, -18.3, S], [11.75, -18.3, S], [22.6, 18.3, N]] as const) plate(b, x, 1.6, pz, yaw, 'entrance', { stand: 0.006 });
}

/** On posts or pinned to steel in the rain: `k.fixedTo` at the call site carries what a wall does not. */
export const roadSign = (b: Builder, x: number, z: number, yaw: number, ids: readonly string[]): void => {
  item(b, x, 0, z, yaw, () => {
    const post = P(b, { stuff: 'metal', hp: 160 }, () => { b.g.use('steel').tint(0.6).cyl(0, 0, 0, 0, 3.05, 0, 0.034, 0.034, 10); b.g.tint(1); });
    let y = 2.98;
    for (const id of ids) {
      const a = ART[id]!, mid = y - a.h / 2;
      y -= a.h + 0.06;
      P(b, { stuff: 'metal', hp: 40, on: [post], solid: true, hang: { at: [0, mid + a.h * 0.4, 0.04], axis: [0, 0, 1], angle: 2.6 } }, () => {
        for (const s of [-1, 1]) box(b, 'steelDark', INK, 0, mid + s * a.h * 0.28, 0.02, 0.05, 0.016, 0.02);
        if (id.startsWith('road-park') || a.w !== a.h) box(b, 'steel', ALUMINIUM, 0, mid, 0.044, a.w / 2, a.h / 2, 0.003, FACE.nz | FACE.sides);
        else b.g.use('steel').tint(...ALUMINIUM).cyl(0, mid, 0.04, 0, mid, 0.047, a.w / 2, a.w / 2, 28, true, false);
        print(b, id, 0.0485, { y: mid });
        b.g.tint(1);
      });
    }
  }, { thin: true });
};

/** The car park's name on a fabricated tray: a P you can see from the plaza and letters that stand off it. */
export function parkSign(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const tray = P(b, { stuff: 'metal', hp: 180, solid: true, hang: { at: [-2.1, 0.5, 0], axis: [0, 0, 1], angle: -0.3 } }, () => {
      b.g.use('paintWhite').tint(0.05, 0.16, 0.36).bevel(0, 0, 0.09, 2.4, 0.56, 0.07, 0.02);
      for (const s of [-1.5, 1.5]) box(b, 'steelDark', INK, s, 0, 0.01, 0.05, 0.4, 0.01);
      b.g.use('paintWhite').tint(0.92, 0.92, 0.88).bevel(-1.83, 0, 0.17, 0.42, 0.42, 0.016, 0.01);
      b.g.tint(1);
    });
    const face = (words: string, u: number, m: Metal): void => at(b, u, -m.h / 2, 0, N, () => cutLine(b, words, m, (v, fn) => P(b, { stuff: 'metal', hp: 40, on: [tray] }, () => { b.k.push(v, 0, 0); fn(); b.k.pop(); })));
    face('P', -1.83, { h: 0.62, d: 0.02, off: 0.186, mat: 'paintWhite', tint: [0.05, 0.16, 0.36], weight: 0.2 });
    face('Car park', 0.5, { h: 0.52, d: 0.035, off: 0.17, mat: 'plaster', tint: [0.95, 0.95, 0.9], weight: 0.15 });
  }, FIXED);
  if (!b.day) at(b, x, y, z, yaw, () => b.k.light(0, 0.5, 1.9, 0xffe6c4, 16, 5));
}

/** Over a ramp on two chains: a bar to hit before the slab does, and what is up there. */
export function rampSign(b: Builder, x: number, y: number, z: number, yaw: number, id: string, bar: boolean, top: number): void {
  item(b, x, y, z, yaw, () => {
    const a = ART[id]!, up = top - y;
    const rods = [-1, 1].map(s => P(b, { stuff: 'metal', hp: 80 }, () => { b.g.use('steelDark').tint(0.5).cyl(s * 0.66, bar ? -0.42 : 0, 0, s * 0.66, up, 0, 0.011, 0.011, 6, false, false); b.g.tint(1); }));
    P(b, { stuff: 'metal', hp: 60, on: rods, need: 2, solid: true, hang: { at: [-0.66, 0.2, 0], axis: [0, 0, 1], angle: -0.9 } }, () => {
      box(b, 'steel', ALUMINIUM, 0, 0, 0.016, a.w / 2 + 0.01, a.h / 2 + 0.01, 0.012);
      print(b, id, 0.0295);
    });
    if (bar) P(b, { stuff: 'metal', hp: 60, on: rods, need: 2, solid: true, hang: { at: [0.66, -0.3, 0], axis: [0, 0, 1], angle: 0.8 } }, () => {
      b.g.use('paintYellow').tint(0.9).cyl(-1.36, -0.45, 0, 1.36, -0.45, 0, 0.05, 0.05, 12);
      box(b, 'steel', ALUMINIUM, 0, -0.45, 0.058, 1.3, 0.15, 0.006);
      print(b, 'height', 0.0655, { y: -0.45 });
      b.g.tint(1);
    });
  }, { thin: true, anchor: [0, up4(y, top), 0] });
}

/** Two rods from a roof over it. */
export function hungPlate(b: Builder, x: number, y: number, z: number, yaw: number, id: string, k: number, top: number): void {
  item(b, x, y, z, yaw, () => {
    const a = ART[id]!, w = (a.w * k) / 2, h = (a.h * k) / 2;
    P(b, { stuff: 'metal', hp: 60, solid: true, hang: { at: [-w * 0.8, h, 0], axis: [0, 0, 1], angle: -0.8 } }, () => {
      b.g.use('steelDark').tint(0.5);
      for (const s of [-1, 1]) b.g.cyl(s * w * 0.8, h, 0, s * w * 0.8, top - y, 0, 0.012, 0.012, 6, false, false);
      box(b, 'steel', ALUMINIUM, 0, 0, 0, w + 0.012, h + 0.012, 0.016);
      print(b, id, 0.0175, { k });
    });
  }, { thin: true, anchor: [0, top - y + 0.05, 0] });
}

/** What the machines outside say, in place of a blank glow. Faces +z at the origin of the current frame. */
export const face = (b: Builder, x: number, y: number, z: number, yaw: number, id: string, k = 1): void => at(b, x, y, z, yaw, () => { box(b, 'steelDark', INK, 0, 0, 0, (ART[id]!.w * k) / 2 + 0.012, (ART[id]!.h * k) / 2 + 0.012, 0.004); print(b, id, 0.0045, { k, lit: true }); });

/** The street's own: a pole with the stop's flag, its timetable on the shelter, and the street's name. */
export function streetSigns(b: Builder): void {
  item(b, -33.2, 0, 47.1, N, () => {
    const pole = P(b, { stuff: 'metal', hp: 170 }, () => { b.g.use('steelDark').tint(0.5).cyl(0, 0, 0, 0, 3.1, 0, 0.04, 0.04, 10); b.g.tint(1); });
    P(b, { stuff: 'metal', hp: 40, on: [pole], solid: true, hang: { at: [0, 2.95, 0], axis: [0, 0, 1], angle: -0.7 } }, () => {
      box(b, 'steel', ALUMINIUM, 0.33, 2.65, 0, 0.265, 0.355, 0.012);
      for (const s of [0, 1]) at(b, 0.33, 2.65, 0, s * S, () => print(b, 'stop-flag', 0.0135));
    });
  }, { thin: true });
  plate(b, -35.1, 1.5, 48.84, S, 'timetable', { stand: 0.03, edge: INK });
  plate(b, -37.6, 1.75, 48.84, S, 'loitering', { stand: 0.02 });
  for (const [x, z, yaw] of [[8.2, 45.1, N], [-36, 45.1, N], [54, 58.9, S]] as const) item(b, x, 0, z, yaw, () => {
    const posts = [-0.5, 0.5].map(u => P(b, { stuff: 'metal', hp: 80 }, () => { b.g.use('steelDark').tint(0.35).cyl(u, 0, -0.03, u, 1.12, -0.03, 0.028, 0.028, 8); b.g.tint(1); }));
    P(b, { stuff: 'metal', hp: 44, on: posts, need: 1, solid: true }, () => { box(b, 'steel', ALUMINIUM, 0, 0.93, 0, 0.655, 0.155, 0.006); for (const s of [0, 1]) at(b, 0, 0.93, 0, s * S, () => print(b, 'street-name', s ? 0.0075 : 0.0075)); });
  }, { thin: true });
}

/** One shop front's fascia, lamps and door, in the shop's own frame: the front of its dark box is at z = 0.43. */
export function shopFront(b: Builder, i: number): void {
  const s = SHOPS[i]!, y = 4.04, z = 0.43;
  item(b, 0, y, z, N, () => {
    const board = P(b, { stuff: s.kind === 'panel' ? 'metal' : 'wood', hp: 260, solid: true }, () => {
      const deep = s.kind === 'panel' ? 0.09 : 0.03;
      b.g.use(s.kind === 'panel' ? 'steel' : 'paintWhite').tint(...s.ground).bevel(0, 0, deep / 2, s.kind === 'panel' ? 4.28 : 5.56, 0.69, deep / 2, 0.012);
      if (s.fascia) print(b, s.fascia, deep + 0.002);
      if (s.kind !== 'panel') {
        // The joiner's mouldings over and under, and a console at each end.
        for (const [v, t] of [[0.74, 0.09], [-0.72, 0.05]] as const) { b.g.use('paintWhite').tint(...s.trim).bevel(0, v, t, 5.68, 0.045, t, 0.018); b.g.bevel(0, v - 0.05, t * 0.6, 5.6, 0.02, t * 0.6, 0.008); }
        for (const e of [-1, 1]) b.g.bevel(e * 5.52, 0, 0.07, 0.11, 0.68, 0.07, 0.025);
      }
      b.g.tint(1);
    });
    const line = (words: string, u: number, v: number, m: Metal): void => at(b, u, v, 0, N, () => cutLine(b, words, m, (w, fn) => P(b, { stuff: 'metal', hp: 40, on: [board] }, () => { b.k.push(w, 0, 0); fn(); b.k.pop(); })));
    if (i === 1) neon(b, board, 'Late Noodle', 0.5, -0.3, 0.66);
    if (i === 2) line('The Gallery', 0, -0.28, { h: 0.56, d: 0.03, off: 0.05, mat: 'steelDark', tint: [0.12, 0.12, 0.12], weight: 0.085, wide: 1.1, track: 0.06 });
    if (i === 8) { line('Lund Opticians', 0, -0.1, { h: 0.5, d: 0.025, off: 0.05, mat: 'steel', tint: [0.95, 0.94, 0.88], weight: 0.12 }); line('Eyes tested. Results shared.', 0, -0.5, { h: 0.17, d: 0.012, off: 0.036, mat: 'steel', tint: [0.95, 0.94, 0.88], weight: 0.13 }); }
    if (i === 9) line('The Adjourned', 0, -0.27, { h: 0.6, d: 0.03, off: 0.05, mat: 'brass', tint: BRASS, weight: 0.15, slant: 0 });
  }, FIXED);
  // Swan-neck lamps over it: this is how a street lights a painted board.
  if (s.kind !== 'neon' || i === 9) for (const u of [-3, 0, 3]) item(b, u, y + 0.85, z, N, () => P(b, { stuff: 'lamp', hp: 14 }, () => {
    b.g.use('steelDark').tint(0.3).tube([0, 0, 0, 0, 0.16, 0.12, 0, 0.2, 0.32, 0, 0.08, 0.46], 0.014, 4);
    b.k.push(0, 0.03, 0.47, 0, 0, 0.55);
    b.g.lathe([0.03, 0.06, 0.05, 0.04, 0.13, -0.05, 0.12, -0.05], 0, 0, 0, 9);
    b.g.use('lampWarm').tint(0.7).cyl(0, -0.035, 0, 0, -0.034, 0, 0.1, 0.1, 9, true, false);
    b.k.pop();
    b.g.tint(1);
  }), FIXED);
  // A shop's door stands back from the flat wall that rounds meet.
  const DEEP = 0.36;
  // The door says when; some say it again over the pavement.
  stuck(b, 0.74, 1.95, 0.164, N, 5, () => print(b, `door-${i}`, 0), DEEP);
  if (ART[`hang-${i}`]) flag(b, -5.62, 3.5, 0.445, N, `hang-${i}`, { mat: 'paintWhite', tint: s.ground });
  if (i === 9) item(b, 3.52, 2.15, 0.13, N, () => neon(b, null, 'Bar', 0, -0.15, 0.32), { ...FIXED, skin: DEEP });
}

/** Bent glass tube on clips: the one kind of sign on the map that makes the colour itself. */
function neon(b: Builder, on: number | null, words: string, x: number, y: number, h: number): void {
  const line = strokes(words, { weight: 0.1, wide: 1.05, track: 0.05 });
  P(b, { stuff: 'glass', hp: 14, ...(on === null ? {} : { on: [on] }) }, () => {
    const z = 0.09;
    for (const l of line.letters) for (const p of l.paths) {
      if (p.length < 2) continue;
      const u = x + (l.x - line.width / 2) * h;
      b.g.use('emissiveRed').tint(0.62).tube(p.flatMap(q => [u + q[0] * h, y + q[1] * h, z]), h * 0.021, 4);
      for (const q of [p[0]!, p[p.length - 1]!]) b.g.use('steelDark').tint(0.3).cyl(u + q[0] * h, y + q[1] * h, 0.03, u + q[0] * h, y + q[1] * h, z, h * 0.026, h * 0.026, 4, false, false);
    }
    b.g.tint(1);
  });
}

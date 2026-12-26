/** What stands about in the copy and print rooms: the recycling, cartons and reams of paper, the guillotine, a pedal bin. */
import { FACE, type Mat } from '../../kit/geo';
import type { Builder } from './build';
import type { Rgb } from './plan';
import { at, item, loose, P, part, rag } from './props';
import { print } from './signage';

const DARK: Rgb = [0.13, 0.14, 0.16], METAL: Rgb = [0.5, 0.53, 0.58], CREAM: Rgb = [0.74, 0.73, 0.67], KRAFT: Rgb = [0.6, 0.42, 0.25], PAPER: Rgb = [0.93, 0.92, 0.87];

/** Rounded rectangles one above another, each [half width, half depth, y], closed on top with `cap`. Corners of radius `r`. */
export function tub(b: Builder, mat: Mat, tint: Rgb, rings: readonly (readonly [number, number, number])[], r: number, cap = false): void {
  const g = b.g.use(mat).tint(...tint), seg = 2;
  const ring = ([hx, hz]: readonly [number, number, number]): [number, number][] => [0, 1, 2, 3].flatMap(q => Array.from({ length: seg + 1 }, (_, i): [number, number] => {
    const a = ((q + i / seg) * Math.PI) / 2, cx = (q === 0 || q === 3 ? 1 : -1) * (hx - r), cz = (q < 2 ? 1 : -1) * (hz - r);
    return [cx + r * Math.cos(a), cz + r * Math.sin(a)];
  }));
  const at = rings.map(ring), n = at[0]!.length;
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < n; i++) {
    const p = at[k]![i]!, q = at[k]![(i + 1) % n]!, u = at[k + 1]![i]!, v = at[k + 1]![(i + 1) % n]!, y0 = rings[k]![2], y1 = rings[k + 1]![2];
    g.quad(q[0], y0, q[1], p[0], y0, p[1], u[0], y1, u[1], v[0], y1, v[1]);
  }
  const top = at[at.length - 1]!, y = rings[rings.length - 1]![2];
  if (cap) for (let i = 1; i < n - 1; i++) g.tri(top[0]![0], y, top[0]![1], top[i + 1]![0], y, top[i + 1]![1], top[i]![0], y, top[i]![1]);
  g.tint(1);
}

type Kind = 'paper' | 'other' | 'secret';
const BINS: Record<Kind, { body: Rgb; lid: Rgb }> = {
  paper: { body: [0.07, 0.17, 0.34], lid: [0.05, 0.1, 0.2] },
  other: { body: [0.09, 0.26, 0.17], lid: [0.05, 0.14, 0.09] },
  secret: { body: [0.3, 0.31, 0.32], lid: [0.36, 0.05, 0.045] },
};

/** A moulded office bin, 0.4 wide and 0.87 high, its label on local +z: a slot in its lid, and a sheet that never quite went in. */
function bin(b: Builder, x: number, kind: Kind): void {
  const g = b.g, c = BINS[kind];
  b.k.push(x, 0, 0);
  const body = P(b, { stuff: 'plastic', hp: 46, solid: true, paper: kind === 'secret' ? 26 : 14 }, () => {
    tub(b, 'rubber', DARK, [[0.145, 0.155, 0], [0.145, 0.155, 0.04]], 0.03);
    tub(b, 'plaster', c.body, [[0.155, 0.165, 0.03], [0.19, 0.2, 0.68], [0.2, 0.21, 0.69], [0.2, 0.21, 0.715]], 0.04);
    // The label stands on the front's slope.
    b.k.push(0, 0.42, 0.187, 0, 0, -0.054);
    print(b, `bin-${kind}`, 0.0035);
    b.k.pop();
    // The bag's edge shows all round under the lid.
    tub(b, 'plaster', kind === 'secret' ? [0.06, 0.06, 0.065] : [0.75, 0.77, 0.78], [[0.196, 0.206, 0.712], [0.198, 0.208, 0.728]], 0.04);
  });
  P(b, { stuff: 'plastic', hp: 18, on: [body], solid: true }, () => {
    tub(b, 'plaster', c.lid, [[0.207, 0.217, 0.724], [0.207, 0.217, 0.765], [0.172, 0.182, 0.845]], 0.045);
    // Its flat top, in four pieces round the slot, which is deep and black.
    const hx = 0.172, hz = 0.182, sx = 0.125, sz = kind === 'secret' ? 0.013 : 0.036, y = 0.845;
    g.use('plaster').tint(...c.lid);
    for (const s of [-1, 1]) {
      g.box(0, y - 0.003, s * (sz + hz - 0.013) / 2, hx - 0.013, 0.003, (hz - 0.013 - sz) / 2, FACE.py | (s > 0 ? FACE.nz : FACE.pz));
      g.box(s * (sx + hx - 0.013) / 2, y - 0.003, 0, (hx - 0.013 - sx) / 2, 0.003, sz, FACE.py | (s > 0 ? FACE.nx : FACE.px));
      g.use('steelDark').tint(0.35).box(0, y + 0.004, s * (sz + 0.007), sx + 0.014, 0.004, 0.007, FACE.noBottom);
      g.box(s * (sx + 0.007), y + 0.004, 0, 0.007, 0.004, sz, FACE.noBottom);
      g.use('plaster').tint(...c.lid);
    }
    g.use('rubber').tint(0.03).box(0, y - 0.04, 0, sx + 0.01, 0.001, sz + 0.01, FACE.py);
    g.tint(1);
    if (kind === 'secret') {
      // A hasp and a padlock, for what never existed.
      g.use('steel').tint(0.8).box(0, 0.755, 0.221, 0.028, 0.045, 0.004, FACE.noBottom);
      g.tube([-0.016, 0.725, 0.235, -0.016, 0.75, 0.235, 0, 0.762, 0.235, 0.016, 0.75, 0.235, 0.016, 0.725, 0.235], 0.004, 4);
      part(b, 'brass', [0.9, 0.8, 0.55], -0.026, 0.68, 0.224, 0.026, 0.728, 0.247, false, 0.011);
    } else {
      b.k.push(0.04, y + 0.03, 0, 0.25, 0, 0.35);
      g.use('plaster').tint(...PAPER).box(0, 0.02, 0, 0.074, 0.07, 0.0012);
      g.tint(1);
      b.k.pop();
    }
  });
  b.k.pop();
}

/** The recycling, against a wall: two or three bins in a row. Solid, as the block that stood here was. */
export function recycling(b: Builder, x: number, y: number, z: number, yaw: number, kinds: readonly Kind[]): void {
  item(b, x, y, z, yaw, () => {
    kinds.forEach((k, i) => bin(b, (i - (kinds.length - 1) / 2) * 0.45, k));
    b.k.collide(0, 0.42, 0, kinds.length * 0.225 - 0.02, 0.42, 0.2, 'metal');
  });
}

/** Cartons of copier paper, one stack: `n` high, the top one opened. */
export function cartons(b: Builder, x: number, y: number, z: number, yaw: number, n: number): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, H = 0.27;
    let on: number | null = null;
    for (let i = 0; i < n; i++) {
      const w = 0.225, d = 0.16, o = i === n - 1;
      b.k.push((rag(x, i) - 0.5) * 0.05, i * H, (rag(i, z) - 0.5) * 0.04, (rag(x + i, z) - 0.5) * 0.24);
      on = P(b, { stuff: 'paper', hp: 60, solid: true, paper: 18, ...(on === null ? {} : { on: [on] }) }, () => {
        // Kraft board, and over it a lid a little wider, or none and the reams showing.
        g.use('plaster').tint(...KRAFT).box(0, H / 2, 0, w, H / 2, d, o ? FACE.sides : FACE.noBottom);
        if (o) {
          g.use('plaster').tint(0.5, 0.35, 0.2);
          for (const s of [-1, 1]) { b.k.push(0, H, s * d, 0, 0, s * 0.75); g.box(0, 0, s * 0.05, w - 0.01, 0.0015, 0.05); b.k.pop(); }
          for (const [u, h] of [[-0.108, 0.235], [0.108, 0.185]] as const) g.use('plaster').tint(...PAPER).box(u, h / 2, 0, 0.104, h / 2, 0.147, FACE.py | FACE.px | FACE.nx);
        } else g.tint(KRAFT[0] * 0.88, KRAFT[1] * 0.88, KRAFT[2] * 0.88).box(0, H - 0.045, 0, w + 0.004, 0.044, d + 0.004, FACE.noBottom);
        // The hole for a hand at each end, and the label.
        for (const s of [-1, 1]) g.use('rubber').tint(0.04).box(s * (w + 0.0052), H - 0.05, 0, 0.0005, 0.013, 0.042, s > 0 ? FACE.px : FACE.nx);
        g.tint(1);
        at(b, 0, 0.105, d + 0.0012, 0, () => print(b, 'carton', 0));
      });
      b.k.pop();
    }
    b.k.collide(0, (n * H) / 2, 0, 0.24, (n * H) / 2, 0.18, 'concrete');
  });
}

/** Reams in their wrappers, a pile of `n`. */
export function reams(b: Builder, x: number, y: number, z: number, yaw: number, n: number): void {
  for (let i = 0; i < n; i++) loose(b, x + (rag(i, x) - 0.5) * 0.02, y + i * 0.052, z + (rag(z, i) - 0.5) * 0.02, yaw + (rag(i, z) - 0.5) * 0.2, { stuff: 'paper', hp: 22, paper: 9 }, () => {
    b.g.use('plaster').tint(0.86, 0.87, 0.86).box(0, 0.026, 0, 0.149, 0.0255, 0.105, FACE.noBottom);
    at(b, 0, 0.026, 0.1055, 0, () => print(b, 'ream', 0));
    if (i === n - 1) { b.k.push(0, 0.052, 0, 0, 0, -Math.PI / 2); print(b, 'ream', 0.0004, { k: 2.2 }); b.k.pop(); }
  });
}

/** A guillotine: a ruled board, a fence and a long blade left up. Everyone has been told. */
export function guillotine(b: Builder, x: number, y: number, z: number, yaw: number): void {
  loose(b, x, y, z, yaw, { stuff: 'metal', hp: 40 }, () => {
    const g = b.g;
    part(b, 'plaster', [0.36, 0.42, 0.4], -0.23, 0.012, -0.17, 0.2, 0.04, 0.17, false, 0.011);
    g.use('plaster').tint(0.75);
    for (let i = 0; i < 5; i++) g.box(-0.16 + i * 0.07, 0.0405, 0, 0.0009, 0.0006, 0.15, FACE.py);
    for (const e of [-0.12, 0, 0.12]) g.box(-0.02, 0.0405, e, 0.19, 0.0006, 0.0009, FACE.py);
    g.use('steel').tint(0.8).box(-0.02, 0.05, -0.158, 0.2, 0.009, 0.008, FACE.noBottom);
    g.box(0.205, 0.03, 0, 0.005, 0.014, 0.17);
    // The arm turns on a boss at the far end.
    g.use('steelDark').tint(0.4).cyl(0.2, 0.045, -0.16, 0.235, 0.045, -0.16, 0.02, 0.02, 8);
    b.k.push(0.218, 0.045, -0.16, 0, 0, -0.62);
    g.use('steel').tint(0.95).box(0, 0.004, 0.17, 0.0025, 0.02, 0.17);
    g.use('steelDark').tint(0.35).box(0, 0.026, 0.17, 0.007, 0.007, 0.17);
    g.use('rubber').tint(0.5, 0.05, 0.04).cyl(0, 0.026, 0.34, 0, 0.026, 0.45, 0.014, 0.017, 8);
    b.k.pop();
    for (const e of [-0.15, 0.15]) g.use('rubber').tint(0.1).box(-0.2, 0.006, e, 0.015, 0.006, 0.015, FACE.sides);
    g.tint(1);
  });
}

/** A steel pedal bin with its bag turned over the rim, its pedal on local +z. */
export function pedalBin(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g;
    const body = P(b, { stuff: 'metal', hp: 44, solid: true, paper: 5 }, () => {
      g.use('rubber').tint(0.12).lathe([0.142, 0, 0.142, 0.045], 0, 0, 0, 14);
      g.use('plaster').tint(0.56, 0.58, 0.58).lathe([0.136, 0.045, 0.136, 0.53, 0.141, 0.536], 0, 0, 0, 14);
      g.use('plaster').tint(0.86, 0.88, 0.9).lathe([0.139, 0.49, 0.143, 0.5, 0.142, 0.54], 0, 0, 0, 14);
      g.use('steelDark').tint(0.3).box(0, 0.024, 0.165, 0.035, 0.005, 0.03);
      g.tint(1);
    });
    P(b, { stuff: 'metal', hp: 22, on: [body] }, () => {
      g.use('steelDark').tint(0.4).lathe([0.146, 0.54, 0.147, 0.562, 0.12, 0.592, 0.06, 0.608, 0, 0.612], 0, 0, 0, 14, true);
      g.box(0, 0.55, -0.15, 0.04, 0.02, 0.012);
      g.tint(1);
    });
  }, { thin: true, anchor: [0, 0.02, 0] });
}

/** What coloured paper there is: white, and what was ordered by mistake. */
const STOCK: readonly Rgb[] = [[0.86, 0.87, 0.86], [0.86, 0.87, 0.86], [0.78, 0.62, 0.6], [0.86, 0.87, 0.86], [0.6, 0.7, 0.78], [0.82, 0.76, 0.5]];

/** Open racking of copier paper, its back on local -z: cartons on the two low boards, reams on the two above. Solid. */
export function stock(b: Builder, x: number, y: number, z: number, yaw: number, w = 2.2): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, d = 0.46, at4 = [0.12, 0.56, 1, 1.4, 1.8], all = at4.map((_, i) => i + 2);
    for (const s of [-1, 1]) P(b, { stuff: 'metal', hp: 130, solid: true, on: all, need: 2 }, () => {
      const u = s * (w / 2 - 0.02);
      for (const v of [0.02, d - 0.02]) part(b, 'plaster', METAL, u - 0.02, 0, v - 0.02, u + 0.02, 1.9, v + 0.02, false, 0, FACE.noBottom);
      g.use('steel').tint(...METAL);
      for (const [y0, y1] of [[0.15, 0.95], [0.95, 1.78]] as const) g.cyl(u, y0, 0.03, u, y1, d - 0.03, 0.006, 0.006, 3, false, false);
      g.tint(1);
    });
    for (const y0 of at4) P(b, { stuff: 'metal', hp: 62, solid: true, on: [0, 1], need: 2 }, () => part(b, 'plaster', METAL, -w / 2 + 0.03, y0 - 0.03, 0.012, w / 2 - 0.03, y0, d - 0.006, false, 0, FACE.noBottom | FACE.ny));
    at4.slice(0, 2).forEach((y0, r) => {
      for (let u = -w / 2 + 0.3, i = 0; u < w / 2 - 0.25; u += 0.51, i++) {
        // One has gone, and nobody has filled in the slip.
        if (rag(x + i, z + r) > 0.86) continue;
        P(b, { stuff: 'paper', hp: 60, solid: true, paper: 16, on: [r + 2] }, () => {
          b.k.push(u, y0, 0.23, (rag(i, x + r) - 0.5) * 0.14);
          g.use('plaster').tint(...KRAFT).box(0, 0.11, 0, 0.225, 0.11, 0.16, FACE.sides);
          g.tint(KRAFT[0] * 0.88, KRAFT[1] * 0.88, KRAFT[2] * 0.88).box(0, 0.245, 0, 0.229, 0.03, 0.164, FACE.noBottom);
          g.tint(1);
          at(b, 0, 0.105, 0.1612, 0, () => print(b, 'carton', 0));
          b.k.pop();
        });
      }
    });
    at4.slice(2, 4).forEach((y0, r) => {
      for (let u = -w / 2 + 0.22, i = 0; u < w / 2 - 0.16; u += 0.325, i++) {
        const n = Math.floor(rag(i + x, z + r * 3) * 5);
        if (n) P(b, { stuff: 'paper', hp: 30, solid: true, paper: 9, on: [r + 4] }, () => {
          const c = STOCK[Math.floor(rag(z + i, r) * STOCK.length)]!;
          for (let j = 0; j < n; j++) {
            b.k.push(u + (rag(j, i) - 0.5) * 0.02, y0 + j * 0.052, 0.3 + (rag(i, j) - 0.5) * 0.03, (rag(i + j, r) - 0.5) * 0.12);
            g.use('plaster').tint(...c).box(0, 0.026, 0, 0.149, 0.0245, 0.105, j === n - 1 ? FACE.py | FACE.sides : FACE.sides);
            if ((i + j) % 2) print(b, 'ream', 0.1056);
            b.k.pop();
          }
        });
      }
    });
    g.tint(1);
    b.k.collide(0, 0.95, d / 2, w / 2, 0.95, d / 2, 'metal');
  });
}

/** A collating machine, its trays on local +z and its back on -z: a cabinet, ten sloping trays between two cheeks, and a head with a lamp that means nothing. Solid. */
export function sorter(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, w = 0.33, d = 0.58;
    const base = P(b, { stuff: 'electronics', hp: 120, solid: true, paper: 6 }, () => {
      part(b, 'rubber', DARK, -w + 0.04, 0, 0.05, w - 0.04, 0.06, d - 0.05, false, 0, FACE.sides);
      part(b, 'plaster', CREAM, -w, 0.06, 0, w, 0.5, d, false, 0.016);
      // Two paper drawers in its front, each with a pull.
      for (const v of [0.18, 0.375]) {
        part(b, 'plaster', [0.66, 0.65, 0.6], -w + 0.03, v - 0.085, d, w - 0.03, v + 0.085, d + 0.012, false, 0, FACE.noBottom);
        part(b, 'steelDark', DARK, -0.09, v + 0.035, d + 0.0121, 0.09, v + 0.06, d + 0.016, false, 0, FACE.pz);
      }
    });
    const cheeks = [-1, 1].map(s => P(b, { stuff: 'metal', hp: 60, solid: true, on: [base] }, () => {
      g.use('plaster').tint(...CREAM);
      // Cut back at the front, so a hand can reach the sheets.
      const u = s * (w - 0.012), t = 0.012, c: [number, number][] = [[0.02, 0.5], [d - 0.03, 0.5], [d - 0.12, 0.72], [d - 0.12, 1.02], [d - 0.03, 1.14], [0.02, 1.14]];
      for (const e of [-1, 1]) for (const [p, q, r, o] of [[0, 1, 2, 2], [0, 2, 3, 5], [5, 3, 4, 4]] as const) {
        const f = e > 0 ? [p, o, r, q] : [p, q, r, o], v = f.map(i => c[i]!);
        g.quad(u + e * t, v[0]![1], v[0]![0], u + e * t, v[1]![1], v[1]![0], u + e * t, v[2]![1], v[2]![0], u + e * t, v[3]![1], v[3]![0]);
      }
      for (const i of [1, 2, 3]) { const p = c[i]!, q = c[i + 1]!; g.quad(u - t, p[1], p[0], u + t, p[1], p[0], u + t, q[1], q[0], u - t, q[1], q[0]); }
      g.tint(1);
    }));
    P(b, { stuff: 'metal', hp: 40, on: [base] }, () => part(b, 'steelDark', DARK, -w + 0.024, 0.5, 0.03, w - 0.024, 1.14, 0.04, false, 0, FACE.pz | FACE.nz));
    for (let i = 0; i < 9; i++) P(b, { stuff: 'metal', hp: 16, on: cheeks, need: 1, paper: 3 }, () => {
      b.k.push(0, 0.565 + i * 0.063, 0.05, 0, 0, -0.13);
      part(b, 'plaster', [0.36, 0.38, 0.4], -w + 0.026, 0, 0, w - 0.026, 0.004, d - 0.13, false, 0, FACE.py | FACE.ny | FACE.pz);
      if (rag(i, x) > 0.35) { const h = 0.004 + rag(x, i) * 0.026; g.use('plaster').tint(...PAPER).box(0.03 * (rag(i, z) - 0.5), 0.004 + h / 2, 0.24, 0.15, h / 2, 0.21, FACE.py | FACE.sides); }
      g.tint(1);
      b.k.pop();
    });
    P(b, { stuff: 'electronics', hp: 60, solid: true, on: cheeks }, () => {
      part(b, 'plaster', CREAM, -w, 1.14, 0, w, 1.28, d - 0.01, false, 0.016);
      part(b, 'steelDark', DARK, -w + 0.05, 1.175, d - 0.01, 0.03, 1.245, d - 0.006, false, 0, FACE.pz);
      for (const [u, m] of [[0.1, 'emissiveRed'], [0.145, 'steelDark'], [0.19, 'steelDark']] as const) g.use(m).tint(m === 'steelDark' ? 0.3 : 0.8).box(u, 1.21, d - 0.007, 0.013, 0.013, 0.004, FACE.noBottom);
      g.tint(1);
      at(b, 0.02, 0, 0, 0, () => print(b, 'sorter-card', d - 0.0055, { x: -0.15, y: 1.21 }));
    });
    b.k.collide(0, 0.64, d / 2, w, 0.64, d / 2, 'metal');
  });
}

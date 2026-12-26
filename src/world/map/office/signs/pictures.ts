/** Small drawing tools for the Office's printed things: the crest, the pictograms, wear, and text that wraps. Units are the caller's. */
import { mulberry32 } from '../../../../core/math';
import { say, widthOf, type Say } from './lettering';

export type C2D = CanvasRenderingContext2D;

export const INK = '#1c2528', PAPER = '#efeadb', CARD = '#e4dcc6', WHITE = '#f6f3ea', GREY = '#667073';
/** One colour a floor, as on the corridor's door frames and floor lines. */
export const GROUND = '#0f6468', FIRST = '#b8481c', PLANT = '#4d585c';
export const SAFE = '#00783f', FIRE = '#ad1f1a', WARN = '#efb21a', ORDER = '#174a86';

export const box = (c: C2D, colour: string, x: number, y: number, w: number, h: number, r = 0): void => {
  c.fillStyle = colour;
  c.beginPath();
  if (r > 0) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
  c.fill();
};
export const line = (c: C2D, colour: string, width: number, ...p: number[]): void => {
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) if (i) c.lineTo(p[i]!, p[i + 1]!); else c.moveTo(p[i]!, p[i + 1]!);
  c.stroke();
};
const limb = (c: C2D, width: number, ...p: number[]): void => {
  c.lineWidth = width;
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) if (i) c.lineTo(p[i]!, p[i + 1]!); else c.moveTo(p[i]!, p[i + 1]!);
  c.stroke();
};
export const disc = (c: C2D, colour: string, x: number, y: number, r: number): void => {
  c.fillStyle = colour;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
};
export const poly = (c: C2D, colour: string, ...p: number[]): void => {
  c.fillStyle = colour;
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) if (i) c.lineTo(p[i]!, p[i + 1]!); else c.moveTo(p[i]!, p[i + 1]!);
  c.closePath();
  c.fill();
};

/** One line of Bureau Sans in a colour. */
export const text = (c: C2D, colour: string, s: string, x: number, y: number, h: number, o: Say = {}): number => {
  c.strokeStyle = colour;
  return say(c, s, x, y, h, o);
};
/** Wrapped to `w`. Returns the baseline the next line would have. */
export const para = (c: C2D, colour: string, s: string, x: number, y: number, h: number, w: number, o: Say & { lead?: number } = {}): number => {
  const lead = (o.lead ?? 1.75) * h;
  let row = '';
  const put = (): void => { text(c, colour, row, o.align === 'center' ? x + w / 2 : x, y, h, o); y += lead; };
  for (const word of s.split(' ')) {
    const next = row ? `${row} ${word}` : word;
    if (row && widthOf(next, o) * h > w) { put(); row = word; } else row = next;
  }
  if (row) put();
  return y;
};

/** Runs `fn` in a square of side `size` centred on (x, y): 0 to 1 across and down. */
const icon = (c: C2D, x: number, y: number, size: number, colour: string, fn: () => void): void => {
  c.save();
  c.translate(x - size / 2, y - size / 2);
  c.scale(size, size);
  c.fillStyle = c.strokeStyle = colour;
  fn();
  c.restore();
};

/** The Office's crest: a rubber stamp over three sheets, on a shield. `ground` shows through it. */
export function crest(c: C2D, x: number, y: number, size: number, colour: string, ground: string): void {
  icon(c, x, y, size, colour, () => {
    const shield = (k: number): void => {
      const l = 0.5 - 0.4 * k, r = 0.5 + 0.4 * k, t = 0.5 - 0.47 * k, d = 0.5 + 0.5 * k;
      c.beginPath();
      c.moveTo(l, t); c.lineTo(r, t); c.lineTo(r, 0.5 + 0.08 * k);
      c.quadraticCurveTo(r, 0.5 + 0.36 * k, 0.5, d);
      c.quadraticCurveTo(l, 0.5 + 0.36 * k, l, 0.5 + 0.08 * k);
      c.closePath();
      c.fill();
    };
    shield(1);
    c.fillStyle = ground;
    shield(0.9);
    c.fillStyle = colour;
    shield(0.83);
    c.fillStyle = ground;
    c.beginPath();
    c.arc(0.5, 0.235, 0.075, 0, Math.PI * 2);
    c.fill();
    poly(c, ground, 0.462, 0.28, 0.538, 0.28, 0.56, 0.41, 0.44, 0.41);
    c.fillRect(0.325, 0.41, 0.35, 0.075);
    c.fillRect(0.3, 0.535, 0.4, 0.045);
    c.fillRect(0.325, 0.625, 0.35, 0.045);
    c.fillRect(0.375, 0.715, 0.25, 0.045);
  });
}

/** 0 up, 1 right, 2 down, 3 left. */
export function arrow(c: C2D, x: number, y: number, size: number, colour: string, dir: number): void {
  c.save();
  c.translate(x, y);
  c.rotate((dir * Math.PI) / 2);
  c.scale(size, size);
  poly(c, colour, 0, -0.46, 0.4, -0.04, 0.4, 0.15, 0.09, -0.16, 0.09, 0.46, -0.09, 0.46, -0.09, -0.16, -0.4, 0.15, -0.4, -0.04);
  c.restore();
}

/** Someone leaving through a doorway at a run. Faces right; `flip` turns them round. */
export function leaving(c: C2D, x: number, y: number, size: number, colour: string, ground: string, flip = false): void {
  c.save();
  c.translate(x, y);
  c.scale(flip ? -1 : 1, 1);
  icon(c, 0, 0, size, colour, () => {
    // The door, standing open, and its lit gap.
    c.fillRect(0.56, 0.05, 0.4, 0.9);
    poly(c, ground, 0.63, 0.12, 0.89, 0.12, 0.89, 0.95, 0.63, 0.95);
    c.strokeStyle = ground;
    limb(c, 0.2, 0.42, 0.36, 0.36, 0.56);
    limb(c, 0.15, 0.36, 0.56, 0.55, 0.66, 0.5, 0.9);
    limb(c, 0.15, 0.36, 0.56, 0.25, 0.76, 0.06, 0.82);
    limb(c, 0.13, 0.42, 0.33, 0.6, 0.46, 0.75, 0.38);
    limb(c, 0.13, 0.42, 0.33, 0.24, 0.34, 0.15, 0.5);
    c.fillStyle = c.strokeStyle = colour;
    c.beginPath();
    c.arc(0.52, 0.155, 0.085, 0, Math.PI * 2);
    c.fill();
    limb(c, 0.15, 0.44, 0.34, 0.37, 0.55);
    limb(c, 0.095, 0.38, 0.56, 0.55, 0.66, 0.5, 0.89);
    limb(c, 0.095, 0.36, 0.56, 0.25, 0.76, 0.07, 0.82);
    limb(c, 0.075, 0.44, 0.31, 0.59, 0.45, 0.74, 0.38);
    limb(c, 0.075, 0.42, 0.31, 0.25, 0.34, 0.16, 0.49);
  });
  c.restore();
}

export const PICTOGRAMS = {
  stairs(c: C2D): void {
    c.beginPath();
    c.moveTo(0.04, 0.94);
    for (let i = 0; i < 4; i++) { c.lineTo(0.04 + i * 0.23, 0.76 - i * 0.2); c.lineTo(0.27 + i * 0.23, 0.76 - i * 0.2); }
    c.lineTo(0.96, 0.94);
    c.closePath();
    c.fill();
    limb(c, 0.075, 0.08, 0.46, 0.42, 0.14);
    limb(c, 0.075, 0.22, 0.11, 0.45, 0.11, 0.45, 0.34);
  },
  lift(c: C2D): void {
    c.lineWidth = 0.07;
    c.strokeRect(0.12, 0.3, 0.76, 0.64);
    c.fillRect(0.47, 0.3, 0.06, 0.64);
    c.beginPath(); c.moveTo(0.3, 0.02); c.lineTo(0.44, 0.2); c.lineTo(0.16, 0.2); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(0.7, 0.2); c.lineTo(0.84, 0.02); c.lineTo(0.56, 0.02); c.closePath(); c.fill();
  },
  extinguisher(c: C2D): void {
    c.beginPath(); c.roundRect(0.3, 0.3, 0.32, 0.64, 0.08); c.fill();
    c.fillRect(0.4, 0.16, 0.12, 0.16);
    limb(c, 0.06, 0.3, 0.1, 0.5, 0.16, 0.66, 0.1);
    limb(c, 0.055, 0.5, 0.2, 0.76, 0.24, 0.8, 0.6);
  },
  press(c: C2D): void {
    c.lineWidth = 0.06;
    c.strokeRect(0.16, 0.1, 0.68, 0.68);
    c.beginPath(); c.arc(0.5, 0.44, 0.13, 0, 7); c.fill();
    limb(c, 0.13, 0.5, 0.62, 0.5, 0.92);
  },
  car(c: C2D): void {
    c.beginPath(); c.roundRect(0.04, 0.46, 0.92, 0.28, 0.08); c.fill();
    poly(c, c.fillStyle as string, 0.24, 0.24, 0.72, 0.24, 0.84, 0.48, 0.14, 0.48);
    for (const x of [0.26, 0.74]) { c.beginPath(); c.arc(x, 0.76, 0.1, 0, 7); c.fill(); }
  },
  flash(c: C2D): void { poly(c, c.fillStyle as string, 0.58, 0.02, 0.24, 0.56, 0.45, 0.56, 0.36, 0.98, 0.78, 0.4, 0.55, 0.4, 0.7, 0.02); },
  bowl(c: C2D): void {
    c.beginPath(); c.arc(0.5, 0.48, 0.42, 0, Math.PI); c.closePath(); c.fill();
    c.fillRect(0.34, 0.86, 0.32, 0.08);
    limb(c, 0.045, 0.52, 0.4, 0.86, 0.06);
    limb(c, 0.045, 0.62, 0.4, 0.95, 0.12);
  },
  cup(c: C2D): void {
    c.beginPath(); c.roundRect(0.14, 0.36, 0.54, 0.5, [0, 0, 0.18, 0.18]); c.fill();
    c.lineWidth = 0.07; c.beginPath(); c.arc(0.68, 0.54, 0.14, -1.4, 1.4); c.stroke();
    c.fillRect(0.06, 0.9, 0.72, 0.06);
    limb(c, 0.045, 0.3, 0.27, 0.26, 0.18, 0.33, 0.08);
    limb(c, 0.045, 0.5, 0.27, 0.46, 0.18, 0.53, 0.08);
  },
  key(c: C2D): void {
    c.lineWidth = 0.1; c.beginPath(); c.arc(0.25, 0.5, 0.17, 0, 7); c.stroke();
    c.fillRect(0.4, 0.45, 0.56, 0.1); c.fillRect(0.82, 0.5, 0.08, 0.2); c.fillRect(0.67, 0.5, 0.08, 0.15);
  },
  gavel(c: C2D): void {
    c.save(); c.translate(0.42, 0.36); c.rotate(-0.7);
    c.fillRect(-0.24, -0.12, 0.48, 0.24); c.fillRect(-0.3, -0.15, 0.07, 0.3); c.fillRect(0.23, -0.15, 0.07, 0.3); c.fillRect(-0.045, 0.1, 0.09, 0.58);
    c.restore(); c.fillRect(0.08, 0.86, 0.5, 0.08);
  },
  glasses(c: C2D): void {
    c.lineWidth = 0.08;
    for (const x of [0.25, 0.75]) { c.beginPath(); c.arc(x, 0.54, 0.19, 0, 7); c.stroke(); }
    c.beginPath(); c.arc(0.5, 0.52, 0.08, Math.PI, 0); c.stroke();
  },
  wheelchair(c: C2D): void {
    c.beginPath(); c.arc(0.4, 0.1, 0.085, 0, 7); c.fill();
    limb(c, 0.1, 0.4, 0.27, 0.42, 0.55, 0.68, 0.55, 0.8, 0.85, 0.9, 0.82);
    limb(c, 0.07, 0.42, 0.39, 0.64, 0.39);
    c.lineWidth = 0.075; c.beginPath(); c.arc(0.42, 0.67, 0.25, -0.05, 4.1); c.stroke();
  },
  bus(c: C2D): void {
    c.beginPath(); c.roundRect(0.1, 0.08, 0.8, 0.76, 0.1); c.fill();
    for (const x of [0.24, 0.64]) c.fillRect(x, 0.82, 0.13, 0.12);
    c.globalCompositeOperation = 'destination-out'; c.fillRect(0.19, 0.2, 0.62, 0.3); c.globalCompositeOperation = 'source-over';
  },
} as const;
export type Pictogram = keyof typeof PICTOGRAMS;
export const pictogram = (c: C2D, name: Pictogram, x: number, y: number, size: number, colour: string): void => icon(c, x, y, size, colour, () => PICTOGRAMS[name](c));

/** What years do: rain streaks and dust from the edges, scratches, and rust bled from the fixings down. `amount` 0 to 1. */
export function wear(c: C2D, w: number, h: number, seed: number, amount: number, screws: readonly (readonly [number, number])[] = []): void {
  const rng = mulberry32(seed), size = Math.min(w, h);
  c.save();
  c.globalCompositeOperation = 'source-atop';
  for (let i = 1; i <= 8; i++) {
    const m = (size * 0.075 * i) / 8, a = `rgba(52,42,28,${0.022 * amount})`;
    box(c, a, 0, 0, w, m * 0.6); box(c, a, 0, h - m * 1.6, w, m * 1.6); box(c, a, 0, 0, m * 0.6, h); box(c, a, w - m * 0.6, 0, m * 0.6, h);
  }
  for (let i = 0; i < 70 * amount; i++) {
    const down = rng() < 0.6, l = size * (0.06 + rng() * rng() * 0.6), x = rng() * w, t = size * (0.002 + rng() * 0.007), a = 0.02 + rng() * 0.05;
    for (const k of [1, 0.6, 0.3]) box(c, `rgba(56,46,32,${a})`, x, down ? 0 : h - l * k, t, l * k);
  }
  for (let i = 0; i < 160 * amount; i++) { const d = size * (0.0015 + rng() * rng() * 0.007); box(c, `rgba(48,38,26,${0.1 + rng() * 0.25})`, rng() * w, rng() < 0.6 ? h - rng() * rng() * h * 0.4 : rng() * h, d, d * (0.6 + rng())); }
  for (let i = 0; i < 16 * amount; i++) {
    const x = rng() * w, y = rng() * h, l = size * (0.03 + rng() * 0.2), a = rng() * 0.8 - 0.4;
    line(c, `rgba(${rng() < 0.6 ? '240,238,228' : '40,38,34'},${0.06 + rng() * 0.14})`, size * 0.003, x, y, x + Math.cos(a) * l, y + Math.sin(a) * l);
  }
  for (const [x, y] of screws) {
    for (let i = 0; i < 60; i++) { const r = size * 0.06 * rng() * rng(), a = rng() * 6.283; disc(c, `rgba(118,54,20,${0.08 + rng() * 0.12})`, x + Math.cos(a) * r, y + Math.sin(a) * r, size * (0.004 + rng() * 0.012)); }
    for (let i = 0; i < 7; i++) { const l = size * (0.06 + rng() * 0.26) * (0.3 + amount), u = x + (rng() - 0.5) * size * 0.04, t = size * (0.003 + rng() * 0.006); for (const k of [1, 0.55, 0.25]) box(c, `rgba(122,58,20,${0.05 + rng() * 0.06})`, u, y, t, l * k); }
  }
  c.restore();
}

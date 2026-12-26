/**
 * Bureau Sans, the lettering on everything the Office of Societal Compliance puts up: one even stroke on a drawn skeleton, the way an
 * engraving machine or a road-sign plate makes letters. Drawn here as centre lines, so the same letter is painted on a canvas (`say`)
 * and cut out of metal (`strokes`), at any weight and width, and looks alike on every machine.
 */
type P = readonly [number, number];
export type Path = P[];

/** A glyph's frame: left, right, bottom, top, x-height, ascender line and descender of the centre lines, for one weight. */
interface Box { l: number; r: number; b: number; t: number; x: number; d: number; m: number }
interface Glyph { w: number; draw(g: Box): Path[]; /** Room either side, as a share of a straight stem's. */ side?: P; /** Ends to be cut level. */ cut?: boolean }

const X = 0.72, DROP = 0.24;
const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Path => {
  const n = Math.max(2, Math.ceil(Math.abs(to - from) / 15));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry] as const;
  });
};
const join = (...p: (Path | P)[]): Path => p.flatMap(q => (typeof q[0] === 'number' ? [q as P] : (q as Path)));

/** A bowl with straight sides: round at the top and bottom, as tall as it needs. */
const oval = (l: number, r: number, b: number, t: number): Path => {
  const c = (l + r) / 2, rx = (r - l) / 2, ry = Math.min((t - b) / 2, rx * 1.02);
  return join(arc(c, t - ry, rx, ry, 0, 180), arc(c, b + ry, rx, ry, 180, 360), [r, t - ry]);
};

const O: P = [0.86, 0.86], OPEN: P = [0.86, 0.6], V: P = [0.42, 0.42];
const G: Record<string, Glyph> = {
  A: { w: 0.68, side: V, cut: true, draw: g => { const c = (g.l + g.r) / 2, k = 0.26; return [[[g.l, g.b - 0.05], [c, g.t], [g.r, g.b - 0.05]], [[g.l + (c - g.l) * k + 0.02, g.b + (g.t - g.b) * k], [g.r - (c - g.l) * k - 0.02, g.b + (g.t - g.b) * k]]]; } },
  B: { w: 0.6, side: [1, 0.8], draw: g => { const h = (g.t - g.m) / 2, e = (g.m - g.b) / 2, c = g.r - h * 1.05; return [join([g.l, g.b], [g.l, g.t], [c - 0.03, g.t], arc(c - 0.03, g.m + h, h, h, 90, -90), [g.l, g.m]), join([c - 0.03, g.m], arc(g.r - e, g.b + e, e, e, 90, -90), [g.l, g.b])]; } },
  C: { w: 0.6, side: OPEN, draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2; return [join(arc(c, g.t - rx, rx, rx, 22, 180), arc(c, g.b + rx, rx, rx, 180, 338))]; } },
  D: { w: 0.62, side: [1, 0.86], draw: g => { const q = 0.27; return [join([g.l, g.b], [g.l, g.t], [g.r - q, g.t], arc(g.r - q, g.t - q, q, q, 90, 0), arc(g.r - q, g.b + q, q, q, 0, -90), [g.l, g.b])]; } },
  E: { w: 0.52, side: [1, 0.6], draw: g => [[[g.r, g.t], [g.l, g.t], [g.l, g.b], [g.r, g.b]], [[g.l, g.m], [g.r - 0.05, g.m]]] },
  F: { w: 0.5, side: [1, 0.4], draw: g => [[[g.r, g.t], [g.l, g.t], [g.l, g.b]], [[g.l, g.m - 0.02], [g.r - 0.06, g.m - 0.02]]] },
  G: { w: 0.63, side: [0.86, 0.95], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2; return [join(arc(c, g.t - rx, rx, rx, 24, 180), arc(c, g.b + rx, rx, rx, 180, 360), [g.r, g.m - 0.03], [c + 0.03, g.m - 0.03])]; } },
  H: { w: 0.63, draw: g => [[[g.l, g.b], [g.l, g.t]], [[g.r, g.b], [g.r, g.t]], [[g.l, g.m], [g.r, g.m]]] },
  I: { w: 0, draw: g => [[[g.l, g.b], [g.l, g.t]]] },
  J: { w: 0.45, side: [0.4, 1], draw: g => { const rx = (g.r - g.l) / 2; return [join([g.r, g.t], arc(g.l + rx, g.b + rx, rx, rx, 0, -165))]; } },
  K: { w: 0.62, side: [1, 0.35], cut: true, draw: g => [[[g.l, g.b], [g.l, g.t]], [[g.r, g.t + 0.05], [g.l, g.m - 0.12]], [[g.l + 0.15, g.m + 0.03], [g.r + 0.02, g.b - 0.05]]] },
  L: { w: 0.5, side: [1, 0.35], draw: g => [[[g.l, g.t], [g.l, g.b], [g.r, g.b]]] },
  M: { w: 0.76, cut: true, draw: g => [[[g.l, g.b], [g.l, g.t], [(g.l + g.r) / 2, g.b + 0.22], [g.r, g.t], [g.r, g.b]]] },
  N: { w: 0.65, cut: true, draw: g => [[[g.l, g.b], [g.l, g.t], [g.r, g.b], [g.r, g.t]]] },
  O: { w: 0.62, side: O, draw: g => [oval(g.l, g.r, g.b, g.t)] },
  P: { w: 0.58, side: [1, 0.6], draw: g => { const h = (g.t - g.m + 0.04) / 2; return [join([g.l, g.b], [g.l, g.t], [g.r - h, g.t], arc(g.r - h, g.t - h, h, h, 90, -90), [g.l, g.m - 0.04])]; } },
  Q: { w: 0.62, side: O, draw: g => [oval(g.l, g.r, g.b, g.t), [[g.m - 0.12, g.b + 0.2], [g.r + 0.03, g.b - 0.02]]] },
  R: { w: 0.6, side: [1, 0.6], cut: true, draw: g => { const h = (g.t - g.m + 0.02) / 2; return [join([g.l, g.b], [g.l, g.t], [g.r - h - 0.01, g.t], arc(g.r - h - 0.01, g.t - h, h, h, 90, -90), [g.l, g.m - 0.02]), [[g.r - h - 0.05, g.m - 0.02], [g.r + 0.01, g.b - 0.05]]]; } },
  S: { w: 0.56, side: [0.75, 0.75], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, h = (g.t - g.m) / 2, e = (g.m - g.b) / 2; return [join(arc(c, g.t - h, rx, h, 25, 180), arc(c, g.t - h, rx, h, 180, 262), arc(c, g.b + e, rx, e, 82, 0), arc(c, g.b + e, rx, e, 0, -155))]; } },
  T: { w: 0.54, side: [0.4, 0.4], draw: g => [[[g.l, g.t], [g.r, g.t]], [[(g.l + g.r) / 2, g.t], [(g.l + g.r) / 2, g.b]]] },
  U: { w: 0.62, draw: g => { const rx = (g.r - g.l) / 2; return [join([g.l, g.t], arc(g.l + rx, g.b + rx, rx, rx, 180, 360), [g.r, g.t])]; } },
  V: { w: 0.64, side: V, cut: true, draw: g => [[[g.l, g.t + 0.05], [(g.l + g.r) / 2, g.b], [g.r, g.t + 0.05]]] },
  W: { w: 0.96, side: V, cut: true, draw: g => { const q = (g.r - g.l) / 4; return [[[g.l, g.t + 0.05], [g.l + q, g.b], [g.l + 2 * q, g.t], [g.l + 3 * q, g.b], [g.r, g.t + 0.05]]]; } },
  X: { w: 0.62, side: V, cut: true, draw: g => [[[g.l, g.b - 0.05], [g.r, g.t + 0.05]], [[g.l, g.t + 0.05], [g.r, g.b - 0.05]]] },
  Y: { w: 0.62, side: [0.35, 0.35], cut: true, draw: g => { const c = (g.l + g.r) / 2; return [[[g.l, g.t + 0.05], [c, g.m - 0.05], [g.r, g.t + 0.05]], [[c, g.m - 0.05], [c, g.b]]]; } },
  Z: { w: 0.55, side: [0.6, 0.6], draw: g => [[[g.l, g.t], [g.r, g.t], [g.l, g.b], [g.r, g.b]]] },
  0: { w: 0.56, side: O, draw: g => [oval(g.l, g.r, g.b, g.t)] },
  1: { w: 0.36, side: [0.5, 1], cut: true, draw: g => [[[g.l - 0.03, g.t - 0.2], [g.r, g.t], [g.r, g.b]]] },
  2: { w: 0.55, side: [0.75, 0.7], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2; return [join(arc(c, g.t - rx, rx, rx, 168, -32), [g.l, g.b], [g.r, g.b])]; } },
  3: { w: 0.55, side: [0.7, 0.85], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, h = (g.t - g.m) / 2, e = (g.m - g.b) / 2; return [join(arc(c, g.t - h, rx * 0.94, h, 155, -90), [c - 0.06, g.m]), arc(c, g.b + e, rx, e, 90, -155)]; } },
  4: { w: 0.58, side: [0.6, 0.6], draw: g => [[[g.r - 0.15, g.b], [g.r - 0.15, g.t], [g.l, g.b + 0.24], [g.r, g.b + 0.24]]] },
  5: { w: 0.55, side: [0.8, 0.85], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, e = (g.m + 0.06 - g.b) / 2; return [join([g.r - 0.03, g.t], [g.l + 0.05, g.t], [g.l + 0.02, g.m - 0.02], arc(c, g.b + e, rx, e, 128, 0), arc(c, g.b + e, rx, e, 0, -155))]; } },
  6: { w: 0.56, side: O, draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, e = (g.m + 0.07 - g.b) / 2; return [join(arc(c, g.t - rx, rx, rx, 38, 180), arc(c, g.b + e, rx, e, 180, 540))]; } },
  7: { w: 0.52, side: [0.5, 0.45], cut: true, draw: g => [[[g.l, g.t], [g.r, g.t], [g.l + 0.12, g.b - 0.05]]] },
  8: { w: 0.56, side: O, draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, h = (g.t - g.m) / 2, e = (g.m - g.b) / 2; return [arc(c, g.t - h, rx * 0.9, h, -90, 270), arc(c, g.b + e, rx, e, 90, 450)]; } },
  9: { w: 0.56, side: O, draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, e = (g.t - g.m + 0.07) / 2; return [join(arc(c, g.b + rx, rx, rx, -142, 0), arc(c, g.t - e, rx, e, 0, 360))]; } },
  a: { w: 0.5, side: [0.8, 1], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, q = (g.x - g.b) * 0.29; return [join(arc(c, g.x - rx * 0.8, rx, rx * 0.8, 150, 0), [g.r, g.b]), join([g.r, g.b + 2 * q], [g.l + q, g.b + 2 * q], arc(g.l + q, g.b + q, q, q, 90, 270), [g.r, g.b])]; } },
  b: { w: 0.52, side: [1, 0.86], draw: g => [[[g.l, g.t], [g.l, g.b]], oval(g.l, g.r, g.b, g.x)] },
  c: { w: 0.47, side: OPEN, draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2; return [join(arc(c, g.x - rx, rx, rx, 35, 180), arc(c, g.b + rx, rx, rx, 180, 325))]; } },
  d: { w: 0.52, side: [0.86, 1], draw: g => [[[g.r, g.t], [g.r, g.b]], oval(g.l, g.r, g.b, g.x)] },
  e: { w: 0.52, side: [0.86, 0.75], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, m = (g.b + g.x) / 2; return [join([g.l, m], [g.r, m], [g.r, g.x - rx], arc(c, g.x - rx, rx, rx, 0, 180), arc(c, g.b + rx, rx, rx, 180, 318))]; } },
  f: { w: 0.34, side: [0.4, 0.3], draw: g => { const s = g.l + 0.1, q = g.r - s; return [join([g.r, g.t], arc(s + q, g.t - q, q, q, 90, 180), [s, g.b]), [[g.l - 0.01, g.x], [g.r - 0.01, g.x]]]; } },
  g: { w: 0.52, side: [0.86, 1], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2; return [oval(g.l, g.r, g.b, g.x), join([g.r, g.x], [g.r, g.d + rx * 0.8], arc(c, g.d + rx * 0.8, rx, rx * 0.8, 0, -140))]; } },
  h: { w: 0.5, draw: g => { const rx = (g.r - g.l) / 2; return [[[g.l, g.t], [g.l, g.b]], join(arc(g.l + rx, g.x - rx, rx, rx, 180, 0), [g.r, g.b])]; } },
  i: { w: 0, draw: g => [[[g.l, g.b], [g.l, g.x]], [[g.l, g.t - 0.005], [g.l, g.t + 0.005]]] },
  j: { w: 0.16, side: [0.1, 1], draw: g => [join([g.r, g.x], [g.r, g.d + 0.09], arc(g.r - 0.1, g.d + 0.09, 0.1, 0.09, 0, -90)), [[g.r, g.t - 0.005], [g.r, g.t + 0.005]]] },
  k: { w: 0.49, side: [1, 0.35], cut: true, draw: g => [[[g.l, g.b], [g.l, g.t]], [[g.r - 0.01, g.x + 0.04], [g.l, g.b + 0.19]], [[g.l + 0.13, g.b + 0.29], [g.r + 0.01, g.b - 0.05]]] },
  l: { w: 0.17, side: [1, 0.5], draw: g => { const q = g.r - g.l; return [join([g.l, g.t], [g.l, g.b + q], arc(g.l + q, g.b + q, q, q, 180, 270))]; } },
  m: { w: 0.82, draw: g => { const c = (g.l + g.r) / 2, rx = (c - g.l) / 2, y = g.x - rx; return [[[g.l, g.x], [g.l, g.b]], join(arc(g.l + rx, y, rx, rx, 180, 0), [c, g.b]), join(arc(c + rx, y, rx, rx, 180, 0), [g.r, g.b])]; } },
  n: { w: 0.5, draw: g => { const rx = (g.r - g.l) / 2; return [[[g.l, g.x], [g.l, g.b]], join(arc(g.l + rx, g.x - rx, rx, rx, 180, 0), [g.r, g.b])]; } },
  o: { w: 0.52, side: O, draw: g => [oval(g.l, g.r, g.b, g.x)] },
  p: { w: 0.52, side: [1, 0.86], draw: g => [[[g.l, g.x], [g.l, g.d]], oval(g.l, g.r, g.b, g.x)] },
  q: { w: 0.52, side: [0.86, 1], draw: g => [[[g.r, g.x], [g.r, g.d]], oval(g.l, g.r, g.b, g.x)] },
  r: { w: 0.33, side: [1, 0.2], draw: g => { const q = g.r - g.l; return [[[g.l, g.x], [g.l, g.b]], arc(g.l + q, g.x - q * 1.1, q, q * 1.1, 180, 78)]; } },
  s: { w: 0.45, side: [0.7, 0.7], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2, m = (g.b + g.x) / 2, h = (g.x - m) / 2; return [join(arc(c, g.x - h, rx, h, 32, 180), arc(c, g.x - h, rx, h, 180, 258), arc(c, g.b + h, rx, h, 78, 0), arc(c, g.b + h, rx, h, 0, -148))]; } },
  t: { w: 0.33, side: [0.4, 0.4], draw: g => { const s = g.l + 0.09, q = g.r - s; return [join([s, g.t - 0.1], [s, g.b + q], arc(s + q, g.b + q, q, q, 180, 270)), [[g.l - 0.01, g.x], [g.r - 0.01, g.x]]]; } },
  u: { w: 0.5, draw: g => { const rx = (g.r - g.l) / 2; return [join([g.l, g.x], arc(g.l + rx, g.b + rx, rx, rx, 180, 360)), [[g.r, g.x], [g.r, g.b]]]; } },
  v: { w: 0.5, side: V, cut: true, draw: g => [[[g.l, g.x + 0.04], [(g.l + g.r) / 2, g.b], [g.r, g.x + 0.04]]] },
  w: { w: 0.76, side: V, cut: true, draw: g => { const q = (g.r - g.l) / 4; return [[[g.l, g.x + 0.04], [g.l + q, g.b], [g.l + 2 * q, g.x], [g.l + 3 * q, g.b], [g.r, g.x + 0.04]]]; } },
  x: { w: 0.49, side: V, cut: true, draw: g => [[[g.l, g.b - 0.04], [g.r, g.x + 0.04]], [[g.l, g.x + 0.04], [g.r, g.b - 0.04]]] },
  y: { w: 0.5, side: V, cut: true, draw: g => { const c = (g.l + g.r) / 2, s = (g.r - c) / (g.x - g.b); return [[[g.l, g.x + 0.04], [c, g.b]], [[g.r, g.x + 0.04], [c - s * (g.b - g.d) - 0.01, g.d - 0.04]]]; } },
  z: { w: 0.45, side: [0.6, 0.6], draw: g => [[[g.l, g.x], [g.r, g.x], [g.l, g.b], [g.r, g.b]]] },
  '.': { w: 0, side: [0.75, 0.75], draw: g => [[[g.l, g.b - 0.005], [g.l, g.b + 0.005]]] },
  ',': { w: 0, side: [0.75, 0.75], draw: g => [[[g.l, g.b + 0.01], [g.l - 0.035, g.b - 0.1]]] },
  ':': { w: 0, side: [0.9, 0.9], draw: g => [[[g.l, g.b - 0.005], [g.l, g.b + 0.005]], [[g.l, g.x - 0.07], [g.l, g.x - 0.06]]] },
  ';': { w: 0, side: [0.9, 0.9], draw: g => [[[g.l, g.b + 0.01], [g.l - 0.035, g.b - 0.1]], [[g.l, g.x - 0.07], [g.l, g.x - 0.06]]] },
  "'": { w: 0, side: [0.5, 0.5], draw: g => [[[g.l, g.t], [g.l, g.t - 0.14]]] },
  '"': { w: 0.24, side: [0.5, 0.5], draw: g => [[[g.l, g.t], [g.l, g.t - 0.14]], [[g.r, g.t], [g.r, g.t - 0.14]]] },
  '-': { w: 0.34, side: [0.6, 0.6], draw: g => [[[g.l, g.b + 0.28], [g.r, g.b + 0.28]]] },
  '/': { w: 0.44, side: [0.3, 0.3], cut: true, draw: g => [[[g.l, g.b - 0.05], [g.r, g.t + 0.05]]] },
  '(': { w: 0.24, side: [0.6, 0.3], draw: g => [arc(g.r + 0.14, g.m, 0.14 + g.r - g.l, 0.56, 128, 232)] },
  ')': { w: 0.24, side: [0.3, 0.6], draw: g => [arc(g.l - 0.14, g.m, 0.14 + g.r - g.l, 0.56, 52, -52)] },
  '&': { w: 0.68, side: [0.8, 0.3], cut: true, draw: g => [join([g.r + 0.01, g.b - 0.03], [g.l + 0.13, g.t - 0.24], arc(g.l + 0.25, g.t - 0.15, 0.13, 0.15, 205, -40), [g.l + 0.09, g.b + 0.36], arc(g.l + 0.2, g.b + 0.2, 0.2, 0.2, 125, 300), [g.r - 0.01, g.b + 0.36])] },
  '%': { w: 0.84, side: [0.6, 0.6], draw: g => [arc(g.l + 0.12, g.t - 0.14, 0.12, 0.14, 0, 360), arc(g.r - 0.12, g.b + 0.14, 0.12, 0.14, 0, 360), [[g.l + 0.16, g.b], [g.r - 0.16, g.t]]] },
  '!': { w: 0, draw: g => [[[g.l, g.t], [g.l, g.b + 0.24]], [[g.l, g.b - 0.005], [g.l, g.b + 0.005]]] },
  '?': { w: 0.5, side: [0.6, 0.6], draw: g => { const c = (g.l + g.r) / 2, rx = (g.r - g.l) / 2; return [join(arc(c, g.t - rx, rx, rx, 170, -40), [c, g.m - 0.08], [c, g.b + 0.24]), [[c, g.b - 0.005], [c, g.b + 0.005]]]; } },
  '+': { w: 0.5, side: [0.6, 0.6], draw: g => [[[g.l, g.m], [g.r, g.m]], [[(g.l + g.r) / 2, g.m - (g.r - g.l) / 2], [(g.l + g.r) / 2, g.m + (g.r - g.l) / 2]]] },
  '=': { w: 0.5, side: [0.6, 0.6], draw: g => [[[g.l, g.m + 0.1], [g.r, g.m + 0.1]], [[g.l, g.m - 0.1], [g.r, g.m - 0.1]]] },
  '\u00b7': { w: 0, side: [1, 1], draw: g => [[[g.l, g.m - 0.005], [g.l, g.m + 0.005]]] },
};
G['\u2019'] = G["'"]!;
G['\u2013'] = { w: 0.5, side: [0.5, 0.5], draw: g => [[[g.l, g.b + 0.28], [g.r, g.b + 0.28]]] };

/** Pairs that would gape. */
const KERN: Record<string, number> = {
  AV: -0.1, VA: -0.1, AT: -0.1, TA: -0.1, AY: -0.1, YA: -0.1, LT: -0.13, LY: -0.13, LV: -0.1, AW: -0.06, WA: -0.06, PA: -0.08, FA: -0.07, To: -0.1, Te: -0.1, Ta: -0.1, Tr: -0.06,
  Yo: -0.07, Ye: -0.07, Wa: -0.04, 'r.': -0.05, 'r,': -0.05, 'y.': -0.05, 'y,': -0.05, ro: -0.01, RY: -0.03, OV: -0.03, VO: -0.03, '74': -0.05, ty: -0.01,
};

export interface Face { /** Stroke over cap height. */ weight?: number; /** Letter width, 1 as drawn. */ wide?: number; /** Extra room between letters, in cap heights. */ track?: number; slant?: number }

const boxOf = (w: number, weight: number, wide: number): Box => {
  const h = weight / 2, b = h, t = 1 - h;
  return { l: h, r: w === 0 ? h : Math.max(weight * 2, w * wide) - h, b, t, x: X - h, d: -DROP + h, m: 0.52 };
};

/** Lays out one line, cap height 1, baseline 0, y up. */
function set(text: string, f: Face): { glyphs: { g: Glyph; x: number; box: Box }[]; width: number } {
  const weight = f.weight ?? 0.135, wide = f.wide ?? 1, gap = Math.max(0.05, 0.125 - weight * 0.22) * (0.5 + wide * 0.5), glyphs = [];
  let x = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === ' ') { x += 0.3 * wide + (f.track ?? 0); continue; }
    const g = G[ch];
    if (!g) throw new Error(`Bureau Sans has no "${ch}" (${text})`);
    const box = boxOf(g.w, weight, wide), [a, c] = g.side ?? [1, 1];
    x += gap * a;
    glyphs.push({ g, x, box });
    x += box.r + weight / 2 + gap * c + (f.track ?? 0) + (KERN[ch + text[i + 1]] ?? 0) * wide;
  }
  return { glyphs, width: x - (f.track ?? 0) };
}

export const widthOf = (text: string, f: Face = {}): number => set(text, f).width;

export interface Say extends Face { align?: 'left' | 'center' | 'right'; /** Squeezed to this many pixels if it would be wider. */ fit?: number }

/** Paints one line in the context's `strokeStyle`: (x, y) is on the baseline, `h` the cap height, all in pixels. Returns its width. */
export function say(c: CanvasRenderingContext2D, text: string, x: number, y: number, h: number, o: Say = {}): number {
  const { glyphs, width } = set(text, o), w = width * h, sx = o.fit && w > o.fit ? o.fit / w : 1;
  c.save();
  c.translate(x - (o.align === 'center' ? w * sx / 2 : o.align === 'right' ? w * sx : 0), y);
  c.transform(h * sx, 0, (o.slant ?? 0) * h, -h, 0, 0);
  c.lineWidth = o.weight ?? 0.135;
  c.lineCap = 'square';
  c.lineJoin = 'miter';
  c.miterLimit = 3;
  const trace = (g: Glyph, gx: number, box: Box): void => {
    c.beginPath();
    for (const p of g.draw(box)) p.forEach(([px, py], i) => (i ? c.lineTo(gx + px, py) : c.moveTo(gx + px, py)));
    c.stroke();
  };
  for (const { g, x: gx, box } of glyphs) {
    if (!g.cut) { trace(g, gx, box); continue; }
    // Slanting ends are cut level with the line.
    c.save();
    c.beginPath();
    c.rect(gx - 0.4, g === G.y ? -DROP : 0, box.r + 0.9, 1 + (g === G.y ? DROP : 0));
    c.clip();
    trace(g, gx, box);
    c.restore();
  }
  c.restore();
  return w * sx;
}

/** One line for cutting out of plate: every letter's place and its centre lines, cap height 1. */
export function strokes(text: string, f: Face = {}): { width: number; letters: { x: number; w: number; paths: Path[]; cut: boolean }[] } {
  const { glyphs, width } = set(text, f);
  return { width, letters: glyphs.map(({ g, x, box }) => ({ x, w: box.r + (f.weight ?? 0.135) / 2, paths: g.draw(box), cut: !!g.cut })) };
}

/**
 * A door leaf in pieces: a tiling of irregular cells that a hit takes out one by one, with what no longer hangs on a hinge dropping
 * off as one. What the cells are made of is timber.ts (long, along the grain) and sheetmetal.ts (torn plate).
 */

export const HINGES = [0.1875, 0.8125];

// Seeded independently of game randomness. A late joiner reconstructs exactly the same torn edges.
export function noise(i: number): number {
  i = Math.imul(i ^ (i >>> 16), 0x7feb352d);
  i = Math.imul(i ^ (i >>> 15), 0x846ca68b);
  return ((i ^ (i >>> 16)) >>> 0) / 4294967296;
}

export interface Vertex { x: number; y: number; across: number } // neighbour on the incoming edge, -1 at the jamb
export interface Cell { x: number; y: number; corners: Vertex[] }
/** What is left of a leaf over the wire: -1 all of it, 0 nothing, else 32 cells a word. */
export type LeafState = -1 | 0 | number[];

/** Clip one convex polygon against the bisector to a neighbouring seed. */
function clip(poly: Vertex[], x: number, y: number, dx: number, dy: number, neighbour: number): Vertex[] {
  const out: Vertex[] = [];
  let a = poly[poly.length - 1]!;
  let da = (a.x - x) * dx + (a.y - y) * dy;
  for (const b of poly) {
    const db = (b.x - x) * dx + (b.y - y) * dy;
    if ((da > 0) !== (db > 0)) {
      const t = da / (da - db);
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), across: da > 0 ? neighbour : b.across });
    }
    if (db <= 0) out.push(b);
    a = b;
    da = db;
  }
  return out;
}

/** Voronoi cells on a jittered grid, stretched to the leaf. `cols * rows` is a multiple of 32: a word of state each. */
export class Cells {
  readonly fibres: Cell[] = [];
  readonly anchors: number[];

  constructor(readonly w: number, readonly h: number, seed: number, private readonly cols: number, private readonly rows: number, hinges: readonly number[] = HINGES) {
    for (let i = 0; i < cols * rows; i++) {
      this.fibres.push({ x: i % cols + 0.12 + noise(seed + i * 2) * 0.76,
        y: Math.floor(i / cols) + 0.12 + noise(seed + i * 2 + 1) * 0.76, corners: [] });
    }
    for (let i = 0; i < this.fibres.length; i++) {
      const f = this.fibres[i]!, x = i % cols, y = Math.floor(i / cols);
      let poly: Vertex[] = [{ x: 0, y: 0, across: -1 }, { x: cols, y: 0, across: -1 },
        { x: cols, y: rows, across: -1 }, { x: 0, y: rows, across: -1 }];
      for (let j = Math.max(y - 3, 0); j <= Math.min(y + 3, rows - 1); j++) {
        for (let k = Math.max(x - 3, 0); k <= Math.min(x + 3, cols - 1); k++) {
          const n = j * cols + k, b = this.fibres[n]!;
          if (n === i) continue;
          poly = clip(poly, (b.x + f.x) / 2, (b.y + f.y) / 2, b.x - f.x, b.y - f.y, n);
        }
      }
      f.corners = poly;
    }
    for (const f of this.fibres) {
      f.x *= w / cols;
      f.y *= h / rows;
      for (const p of f.corners) { p.x *= w / cols; p.y *= h / rows; }
    }
    this.anchors = hinges.map(y => this.at(0.04, h * y));
  }

  at(x: number, y: number): number {
    let best = Infinity, id = 0;
    for (let i = 0; i < this.fibres.length; i++) {
      const f = this.fibres[i]!;
      const dist = ((f.x - x) * this.cols / this.w) ** 2 + ((f.y - y) * this.rows / this.h) ** 2;
      if (dist < best) { best = dist; id = i; }
    }
    return id;
  }

  /** Flood through shared edges. Unsupported islands fall together instead of dissolving into chips. */
  connected(live: Uint8Array, roots: number[]): Uint8Array {
    const seen = new Uint8Array(live.length), stack: number[] = [];
    for (const i of roots) if (live[i]) { stack.push(i); seen[i] = 1; }
    while (stack.length) {
      for (const v of this.fibres[stack.pop()!]!.corners) {
        if (live[v.across] && !seen[v.across]) { seen[v.across] = 1; stack.push(v.across); }
      }
    }
    return seen;
  }
}

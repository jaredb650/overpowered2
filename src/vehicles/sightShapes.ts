/**
 * The Frame's sight as lines: a fixed set of strokes on springs, and the shape each state gives them. A change of state
 * only moves the targets, so one sight turns into the next and no picture is ever swapped. No canvas here, and no
 * allocation: `frameSight.ts` paints what this holds.
 *
 * Units are CSS pixels of a 900 pixel high window, from the aim point, y down. Nothing here can move the aim point: its
 * pip is painted on its own, and the middle 12 units are left to it.
 */
import type { ShoulderKind } from '../frame/loadout';
import type { ArmLine, PilotSight } from '../frame/pilotSight';

export const TAU = Math.PI * 2;
/** Colours a stroke can have. */
export const INK = 0, AMBER = 1, RED = 2, WHITE = 3;

/** Who owns which strokes: the first and the count of each group. */
export const RING = 0, RINGS = 16;
export const TICK = 16, TICKS = 16;
export const CORNER = 32, CORNERS = 8;
export const MARK = 40, MARKS = 24;
export const ARM = 64, ARM_SEGMENTS = 8;
export const LOCK = 80, LOCKS = 8;
export const STROKES = 88;

const STIFF = 460, DAMP = 33;

/** Strokes with a bulge (the tangent of a quarter of the arc's angle; 0 is straight), each easing to its target. */
export class Strokes {
  /** x1, y1, x2, y2, bulge, alpha: where each is, where it is going and how fast. */
  readonly at = new Float32Array(STROKES * 6);
  readonly to = new Float32Array(STROKES * 6);
  private readonly speed = new Float32Array(STROKES * 6);
  readonly tone = new Uint8Array(STROKES);

  line(i: number, x1: number, y1: number, x2: number, y2: number, alpha = 1, tone = INK, bulge = 0): void {
    const k = i * 6, t = this.to;
    t[k] = x1;
    t[k + 1] = y1;
    t[k + 2] = x2;
    t[k + 3] = y2;
    t[k + 4] = bulge;
    t[k + 5] = alpha;
    this.tone[i] = tone;
  }

  arc(i: number, r: number, a0: number, a1: number, alpha = 1, tone = INK, cx = 0, cy = 0): void {
    this.line(i, cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, alpha, tone, Math.tan((a1 - a0) / 4));
  }

  spoke(i: number, a: number, r0: number, r1: number, alpha = 1, tone = INK): void {
    const c = Math.cos(a), s = Math.sin(a);
    this.line(i, c * r0, s * r0, c * r1, s * r1, alpha, tone);
  }

  /** Out where it stands. */
  hide(from: number, count: number): void {
    for (let i = from; i < from + count; i++) this.to[i * 6 + 5] = 0;
  }

  /** Flung out from the middle of the group, and out. */
  scatter(from: number, count: number, cx: number, cy: number, by: number): void {
    for (let i = from; i < from + count; i++) {
      const k = i * 6, t = this.to;
      for (let e = 0; e < 4; e += 2) {
        t[k + e] = cx + (this.at[k + e]! - cx) * by;
        t[k + e + 1] = cy + (this.at[k + e + 1]! - cy) * by;
      }
      t[k + 5] = 0;
    }
  }

  /** Where it is going, at once: scaled about a point and unlit, for something that then flies in. */
  jump(from: number, count: number, cx: number, cy: number, scale: number): void {
    for (let i = from; i < from + count; i++) {
      const k = i * 6;
      for (let e = 0; e < 4; e += 2) {
        this.at[k + e] = cx + (this.to[k + e]! - cx) * scale;
        this.at[k + e + 1] = cy + (this.to[k + e + 1]! - cy) * scale;
      }
      this.at[k + 4] = this.to[k + 4]!;
      this.at[k + 5] = 0;
      this.speed.fill(0, k, k + 6);
    }
  }

  /** `calm` goes there without a spring's swing. */
  step(dt: number, calm = false): void {
    const { at, to, speed } = this;
    if (calm) {
      const k = 1 - Math.exp(-dt * 16);
      for (let i = 0; i < at.length; i++) at[i] = at[i]! + (to[i]! - at[i]!) * k;
      speed.fill(0);
      return;
    }
    // Steps short enough for the springs at any frame rate.
    const n = Math.min(6, Math.max(1, Math.ceil(dt * 90)));
    const h = Math.min(dt / n, 1 / 60);
    for (let s = 0; s < n; s++) {
      for (let i = 0; i < at.length; i++) {
        const v = speed[i]! + (STIFF * (to[i]! - at[i]!) - DAMP * speed[i]!) * h;
        speed[i] = v;
        at[i] = at[i]! + v * h;
      }
    }
  }
}

/** What the shapes read beside the guns. */
export interface SightClock {
  /** Seconds, for what turns or blinks. Stands still for a calm sight. */
  time: number;
  /** The ring's own turn, which runs ahead with a rotary's spin. */
  turn: number;
  /** 0..1 as the sight puts itself together on boarding. */
  boot: number;
  /** 0..1 left of a stagger. */
  stagger: number;
  /** 1 as a kill is made, falling to 0. */
  burst: number;
  /** The guided missile from the aim point, or NaN. */
  missileX: number;
  missileY: number;
}

const wave = (t: number, hz: number) => 0.5 + 0.5 * Math.sin(t * TAU * hz);

/** One arm's gauge: eight short arcs beside the ring, lit from the bottom, thrown out by its shots. */
function armGauge(s: Strokes, side: 0 | 1, a: ArmLine, radius: number, boot: number): void {
  const out = boot < 0.55 ? 60 : 0;
  const r = radius + a.kick * 8 + out;
  const loading = a.load >= 0;
  const lit = Math.ceil((loading ? a.load : a.level) * ARM_SEGMENTS - 1e-3);
  const low = !loading && a.level <= 0.26;
  for (let i = 0; i < ARM_SEGMENTS; i++) {
    // From the bottom of each side to the top.
    const turn = (i - (ARM_SEGMENTS - 1) / 2) * 0.125;
    const c = side ? -turn : Math.PI + turn;
    const on = i < lit;
    const tone = loading ? AMBER : low ? RED : a.kick > 0.2 && on ? WHITE : INK;
    s.arc(ARM + side * ARM_SEGMENTS + i, r, c - 0.047, c + 0.047, out ? 0 : on ? 0.95 : 0.28, tone);
  }
}

/** Corner brackets: four right angles of leg `leg` at (±x, ±y). `gap` turned inside out points them outward. */
function corners(s: Strokes, from: number, cx: number, cy: number, x: number, y: number, leg: number, alpha: number, tone = INK): void {
  for (let i = 0; i < 4; i++) {
    const sx = i & 1 ? 1 : -1, sy = i & 2 ? 1 : -1;
    const px = cx + sx * x, py = cy + sy * y;
    s.line(from + i * 2, px, py, px - sx * leg, py, alpha, tone);
    s.line(from + i * 2 + 1, px, py, px, py - sy * leg, alpha, tone);
  }
}

/** A closed or open row of `n` pips across, under or over the sight. */
function pips(s: Strokes, from: number, n: number, lit: number, y: number, gap: number, tone: number): void {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * gap;
    s.line(from + i, x - gap * 0.32, y, x + gap * 0.32, y, i < lit ? 1 : 0.3, tone);
  }
}

/** Nothing held: four hairs, a broken ring that turns slowly, and small ticks. */
function idle(s: Strokes, g: PilotSight | undefined, c: SightClock): void {
  const charge = g ? Math.max(g.arms[0].charge, g.arms[1].charge) : 0;
  const spin = g ? Math.max(g.arms[0].spin, g.arms[1].spin) : 0;
  const kick = g ? Math.max(g.arms[0].kick, g.arms[1].kick) : 0;
  const r = 44 - charge * 14 + kick * 3 + c.burst * 16;
  const tone = charge >= 0.999 ? AMBER : INK;
  // Three arcs of four pieces. A charge closes them into a whole ring.
  for (let i = 0; i < RINGS; i++) {
    const third = Math.floor(i / 5), piece = i % 5;
    if (i === 15) {
      s.arc(RING + i, r, c.turn, c.turn, 0);
      continue;
    }
    const span = (0.62 + charge * 0.38) * TAU / 3 / 5;
    const a = c.turn + third * TAU / 3 + piece * span;
    s.arc(RING + i, r, a, a + span * (1 - 0.18 * (1 - charge)), 0.8 + charge * 0.2 + spin * 0.2, tone);
  }
  for (let i = 0; i < TICKS; i++) {
    const a = i * TAU / TICKS;
    if (i % 4 === 0) s.spoke(TICK + i, a, 13 + kick * 5, 24 + kick * 7, 1, tone);
    else s.spoke(TICK + i, a, 52 + c.burst * 14, 52 + (i % 2 ? 3 : 6) + c.burst * 14, 0.62 + 0.2 * wave(c.time + i * 0.37, 0.16));
  }
  s.hide(CORNER, CORNERS);
  // Folded onto the ring, so whatever they turn into next grows out of it.
  for (let i = 0; i < MARKS; i++) {
    const a = i * TAU / MARKS;
    s.arc(MARK + i, 44, a, a + 0.1, 0);
  }
}

/** The pod's six tubes: a hexagon in six sides, each thrown out until its mark is made, then snapped home. */
function hexagon(s: Strokes, g: PilotSight, c: SightClock): void {
  const { count, good } = g.cue, n = 6;
  const turn = good ? Math.PI / 6 : -Math.PI / 6;
  for (let i = 0; i < RINGS; i++) s.arc(RING + i, 40, i * TAU / 16, (i + 1) * TAU / 16, 0);
  for (let i = 0; i < 6; i++) {
    const on = i < count, r = good ? 66 : on ? 74 : 92;
    const a = turn - Math.PI / 2 + i * TAU / n, half = TAU / n / 2;
    const x0 = Math.cos(a - half) * r, y0 = Math.sin(a - half) * r, x1 = Math.cos(a + half) * r, y1 = Math.sin(a + half) * r;
    const cut = good ? 0 : on ? 0.1 : 0.3;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const tone = good ? RED : on ? AMBER : INK, alpha = on ? 1 : 0.42;
    s.line(RING + i * 2, x0 + (mx - x0) * cut * 2, y0 + (my - y0) * cut * 2, mx, my, alpha, tone);
    s.line(RING + i * 2 + 1, mx, my, x1 + (mx - x1) * cut * 2, y1 + (my - y1) * cut * 2, alpha, tone);
    // The tooth that drops in from each side as its mark is made.
    const b = Math.cos(half) * r, tip = on ? b - 14 : b - 2, w = 0.07;
    s.line(MARK + i * 2, Math.cos(a - w) * b, Math.sin(a - w) * b, Math.cos(a) * tip, Math.sin(a) * tip, on ? 1 : 0, tone);
    s.line(MARK + i * 2 + 1, Math.cos(a) * tip, Math.sin(a) * tip, Math.cos(a + w) * b, Math.sin(a + w) * b, on ? 1 : 0, tone);
  }
  s.hide(MARK + 12, MARKS - 12);
  seeker(s, c, good, 36);
  corners(s, CORNER, 0, 0, good ? 27 : 98, good ? 27 : 76, good ? 9 : 14, good ? 1 : 0.5, good ? RED : INK);
}

/** Ticks of a painting sight: a sweep going round while it looks, four hairs closed in once it has everyone. */
function seeker(s: Strokes, c: SightClock, good: boolean, r: number): void {
  const head = c.time * 1.1 % 1 * TICKS;
  for (let i = 0; i < TICKS; i++) {
    const a = i * TAU / TICKS;
    if (i % 4 === 0) s.spoke(TICK + i, a, good ? 12 : 15, good ? 21 : 25, 1, good ? RED : INK);
    else {
      const behind = (head - i + TICKS) % TICKS;
      s.spoke(TICK + i, a, r, r + (behind < 4 ? 9 - behind * 1.5 : 3), good ? 0 : behind < 4 ? 0.95 - behind * 0.15 : 0.25);
    }
  }
}

/** The plasma cells: six launch bars in two banks, and over them the dome the missiles climb. */
function cells(s: Strokes, g: PilotSight, c: SightClock): void {
  const { count, good } = g.cue;
  for (let i = 0; i < RINGS; i++) {
    const a = Math.PI * (1.08 + 0.84 * i / RINGS);
    s.arc(RING + i, good ? 74 : 88, a, a + Math.PI * 0.84 / RINGS * 0.72, good ? 1 : 0.5, good ? RED : INK);
  }
  for (let i = 0; i < 6; i++) {
    // Filled from the inside out, left and right by turns.
    const side = i % 2 ? 1 : -1, row = i >> 1, on = i < count;
    const x = side * ((good ? 34 : 44) + row * 15), h = 25 - row * 5, tone = good ? RED : on ? AMBER : INK;
    s.line(MARK + i * 4, x - 4, h, x - 4, -h, on ? 1 : 0.4, tone);
    s.line(MARK + i * 4 + 1, x - 4, -h, x, -h - 6, on ? 1 : 0.4, tone);
    s.line(MARK + i * 4 + 2, x, -h - 6, x + 4, -h, on ? 1 : 0.4, tone);
    s.line(MARK + i * 4 + 3, x + 4, -h, x + 4, h, on ? 1 : 0.4, tone);
  }
  for (let i = 0; i < TICKS; i++) {
    if (i % 4 === 0) s.spoke(TICK + i, i * TAU / TICKS, 13, good ? 20 : 24, 1, good ? RED : INK);
    else {
      // Exhaust under the banks, running up while it seeks.
      const x = (i - 8) * 7.5, up = (c.time * 26 + i * 9) % 18;
      s.line(TICK + i, x, 60 - up, x, 55 - up, good ? 0 : 0.5 * (1 - up / 18));
    }
  }
  corners(s, CORNER, 0, 8, good ? 78 : 96, good ? 46 : 60, 12, 0.6, good ? RED : INK);
}

/** The storm: eight sectors round a capacitor. The charge runs round inside; charged, four blades close on the sight. */
function storm(s: Strokes, g: PilotSight, c: SightClock): void {
  const { count, level, good, live } = g.cue;
  const charge = live ? 1 : count ? level : 0;
  const spin = live ? c.time * 2.4 : 0;
  for (let i = 0; i < RINGS; i++) {
    const a = i * TAU / RINGS - Math.PI / 2, on = i < charge * RINGS;
    s.arc(RING + i, 58, a + 0.05, a + TAU / RINGS - 0.05, on ? 1 : 0.24, good ? RED : AMBER);
  }
  for (let i = 0; i < 8; i++) {
    const on = i < count, a = spin + i * TAU / 8 - Math.PI / 2 + TAU / 16, r = on ? 78 : 92, w = 0.27;
    const tone = good ? RED : on ? AMBER : INK;
    s.arc(MARK + i * 3, r, a - w, a + w, on ? 1 : 0.38, tone);
    s.spoke(MARK + i * 3 + 1, a - w, r, r - (on ? 8 : 4), on ? 1 : 0.38, tone);
    s.spoke(MARK + i * 3 + 2, a + w, r, r - (on ? 8 : 4), on ? 1 : 0.38, tone);
  }
  for (let i = 0; i < TICKS; i++) {
    const a = i * TAU / TICKS;
    if (i % 4 === 0) s.spoke(TICK + i, a, 13, 22, 1, good ? RED : INK);
    else s.spoke(TICK + i, a, 47, 47 + 5 * charge, 0.5 * charge, AMBER);
  }
  const in_ = good ? 24 : 46 - charge * 10;
  corners(s, CORNER, 0, 0, in_, in_, good ? 10 : 6, good ? 1 : 0.35 + charge * 0.4, good ? RED : AMBER);
}

/** The guided missile: a wide steering frame, the fuel along its foot, and the wire out to where the missile is. */
function steering(s: Strokes, g: PilotSight, c: SightClock): void {
  const { live, level } = g.cue;
  corners(s, CORNER, 0, 0, live ? 100 : 78, live ? 60 : 50, live ? 20 : 14, live ? 1 : 0.6, live ? AMBER : INK);
  // Graduations down both sides and along the top, as on a camera seeker.
  for (let i = 0; i < TICKS; i++) {
    if (i % 4 === 0) s.spoke(TICK + i, i * TAU / TICKS, 13, 30, 1);
    else if (i % 4 === 2) s.line(TICK + i, (i - 8) * 9, -60, (i - 8) * 9, -54, live ? 0.7 : 0);
    else {
      const side = i % 4 === 1 ? -1 : 1, y = ((i >> 2) - 1.5) * 20;
      s.line(TICK + i, side * 100, y, side * 92, y, live ? 0.7 : 0);
    }
  }
  for (let i = 0; i < RINGS; i++) {
    const x = (i - 7.5) * 11;
    s.line(RING + i, x - 4, 70, x + 4, 70, live ? i < level * RINGS ? 1 : 0.25 : 0, level < 0.25 ? RED : AMBER);
  }
  const seen = live && c.missileX === c.missileX;
  const x = seen ? c.missileX : 0, y = seen ? c.missileY : 0, d = Math.hypot(x, y);
  const far = seen && d > 16 ? 1 : 0;
  // A diamond on the missile, and the wire from it in dashes, ending short of the aim point.
  for (let i = 0; i < 4; i++) {
    const a = i * TAU / 4, b = a + TAU / 4;
    s.line(MARK + i, x + Math.cos(a) * 9, y + Math.sin(a) * 9, x + Math.cos(b) * 9, y + Math.sin(b) * 9, far, WHITE);
  }
  for (let i = 0; i < 8; i++) {
    const near = 14, span = Math.max(0, d - near - 11), t0 = near + span * i / 8, t1 = t0 + span / 8 * 0.55;
    const ux = d > 1 ? x / d : 0, uy = d > 1 ? y / d : 0;
    s.line(MARK + 4 + i, ux * t0, uy * t0, ux * t1, uy * t1, far * 0.9, AMBER);
  }
  s.hide(MARK + 12, MARKS - 12);
}

/** The mortar: a range quadrant hung under the sight, its needle at the metres, barrages left along the foot. */
function quadrant(s: Strokes, g: PilotSight, c: SightClock): void {
  const { count, max, level, good, range } = g.cue;
  const aiming = range >= 0, tone = aiming && !good ? AMBER : INK;
  const from = Math.PI * 0.86, sweep = -Math.PI * 0.72;
  for (let i = 0; i < RINGS; i++) {
    const a = from + sweep * i / RINGS, on = aiming && i < level * RINGS;
    s.arc(RING + i, 78, a, a + sweep / RINGS * 0.8, on ? 1 : 0.35, on ? AMBER : tone);
  }
  for (let i = 0; i < TICKS; i++) {
    const a = from + sweep * i / (TICKS - 1);
    s.spoke(TICK + i, a, 84, i % 5 ? 88 : 95, 0.7, tone);
  }
  // The needle, with a head.
  const a = from + sweep * level, alpha = aiming ? 1 : 0;
  s.spoke(MARK, a, 58, 73, alpha, WHITE);
  s.line(MARK + 1, Math.cos(a - 0.09) * 64, Math.sin(a - 0.09) * 64, Math.cos(a) * 73, Math.sin(a) * 73, alpha, WHITE);
  s.line(MARK + 2, Math.cos(a + 0.09) * 64, Math.sin(a + 0.09) * 64, Math.cos(a) * 73, Math.sin(a) * 73, alpha, WHITE);
  pips(s, MARK + 3, Math.min(max, 8), count, 48, 11, tone);
  // Shells coming down on the aim point.
  for (let i = 0; i < 3; i++) {
    const y = -20 - i * 14 - (aiming ? (1 - c.time * 1.4 % 1) * 14 : 0), w = 9 + i * 3;
    s.line(MARK + 12 + i * 2, -w, y - w * 0.6, 0, y, 0.95 - i * 0.28, tone);
    s.line(MARK + 13 + i * 2, 0, y, w, y - w * 0.6, 0.95 - i * 0.28, tone);
  }
  for (let i = MARK + 11; i < MARK + 12; i++) s.hide(i, 1);
  // The six shells' circle.
  for (let i = 18; i < MARKS; i++) {
    const b = (i - 18) * TAU / 6 + c.turn;
    s.arc(MARK + i, 20, b, b + 0.5, 0.8, tone);
  }
  corners(s, CORNER, 0, 0, 96, 40, 12, 0.45, tone);
}

/** The MIRV: three nested darts falling on the mark. Out of range they stand open, red and crossed out. */
function darts(s: Strokes, g: PilotSight, c: SightClock): void {
  const { good, range } = g.cue, armed = good || range >= 0, tone = good ? AMBER : RED;
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1, row = i >> 1;
    const fall = good ? (c.time * 0.9 + row / 3) % 1 : 0, open = good ? 0 : 18;
    const tip = -19 - open - row * 20 + fall * 8, w = 16 + row * 9 + open;
    s.line(MARK + i, side * w, tip - w * 1.05, side * (good ? 0 : 7), tip, 1 - row * 0.24, tone);
  }
  // The bus splits into its warheads: each a small arc on the circle they cover.
  for (let i = 0; i < RINGS; i++) {
    const a = i * TAU / 8 / 2 + (i % 2 ? 0.02 : 0) - c.turn, r = good ? 60 : 84;
    s.arc(RING + i, r, a, a + (i % 2 ? 0.12 : 0.24), good ? 0.95 : 0.5, armed ? tone : RED);
  }
  for (let i = 0; i < TICKS; i++) {
    const a = i * TAU / TICKS;
    if (i % 4 === 0) s.spoke(TICK + i, a, 13, 23, 1, tone);
    else s.spoke(TICK + i, a, good ? 66 : 90, good ? 74 : 94, 0.55, tone);
  }
  for (let i = 6; i < 8; i++) {
    const d = i === 6 ? 1 : -1;
    s.line(MARK + i, -30 * d, -30, -19 * d, -19, 0, tone);
  }
  s.hide(MARK + 8, MARKS - 8);
  corners(s, CORNER, 0, 0, good ? 44 : 100, good ? 44 : 70, 10, good ? 0.9 : 0.4, tone);
}

/** The hive: four drones as diamonds at the corners. Lit in the air, circling the aim; dim while they wait in the hive. */
function hive(s: Strokes, g: PilotSight, c: SightClock): void {
  const { count, max, level } = g.cue, stock = Math.round(level * max);
  const turn = count ? c.time * 0.55 : 0;
  for (let i = 0; i < 4; i++) {
    const out = i < count, there = out || i < count + stock;
    const a = turn + Math.PI / 4 + i * TAU / 4, r = out ? 58 : 86, x = Math.cos(a) * r, y = Math.sin(a) * r;
    for (let k = 0; k < 4; k++) {
      const p = k * TAU / 4, q = p + TAU / 4;
      s.line(MARK + i * 4 + k, x + Math.cos(p) * 10, y + Math.sin(p) * 10, x + Math.cos(q) * 10, y + Math.sin(q) * 10, there ? out ? 1 : 0.6 : 0.2, out ? AMBER : INK);
    }
    // Its line in to the aim point.
    s.spoke(MARK + 16 + i, a, out ? 30 : 60, r - 14, out ? 0.9 : 0, AMBER);
  }
  s.hide(MARK + 20, 4);
  for (let i = 0; i < RINGS; i++) {
    const a = Math.floor(i / 4) * TAU / 4 + turn + (i % 4) * 0.2 - 0.3;
    s.arc(RING + i, 30, a, a + 0.15, 0.6, count ? AMBER : INK);
  }
  for (let i = 0; i < TICKS; i++) {
    const a = i * TAU / TICKS;
    if (i % 4 === 0) s.spoke(TICK + i, a, 13, 21, 1);
    else s.spoke(TICK + i, a, 100, 104, 0.35);
  }
  corners(s, CORNER, 0, 0, 104, 82, 16, 0.5);
}

/** The orbiting guns: two stations going round, and the time they have left as the ring under them. */
function orbits(s: Strokes, g: PilotSight, c: SightClock): void {
  const { good, level } = g.cue, tone = good ? AMBER : INK;
  for (let i = 0; i < RINGS; i++) {
    const a = i * TAU / RINGS - Math.PI / 2;
    s.arc(RING + i, 64, a + 0.03, a + TAU / RINGS - 0.03, good ? i < level * RINGS ? 1 : 0.2 : 0.4, tone);
  }
  for (let d = 0; d < 2; d++) {
    const a = (good ? c.time * 1.5 : 0) + d * Math.PI, r = good ? 82 : 64, x = Math.cos(a) * r, y = Math.sin(a) * r, k = MARK + d * 8;
    for (let j = 0; j < 4; j++) {
      const p = a + j * TAU / 4, q = p + TAU / 4;
      s.line(k + j, x + Math.cos(p) * 9, y + Math.sin(p) * 9, x + Math.cos(q) * 9, y + Math.sin(q) * 9, 1, tone);
    }
    // The tail it draws behind it.
    for (let j = 0; j < 4; j++) s.arc(k + 4 + j, r, a - 0.2 - j * 0.16 - 0.12, a - 0.2 - j * 0.16, good ? 0.9 - j * 0.2 : 0, tone);
  }
  s.hide(MARK + 16, 8);
  for (let i = 0; i < TICKS; i++) {
    const a = i * TAU / TICKS;
    if (i % 4 === 0) s.spoke(TICK + i, a, 13, 26, 1, tone);
    else s.spoke(TICK + i, a, 52, 57, 0.4, tone);
  }
  corners(s, CORNER, 0, 0, 34, 34, 7, 0.6, tone);
}

/** The needle: three long points at the aim, one for each charge, with an arc jumping between them once one is set. */
function needles(s: Strokes, g: PilotSight, c: SightClock): void {
  const { count, good } = g.cue, tone = good ? AMBER : INK;
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + i * TAU / 3, on = i < count, r = on ? 20 : 44, w = 0.075;
    const alpha = on ? 1 : 0.3;
    s.line(MARK + i * 3, Math.cos(a) * r, Math.sin(a) * r, Math.cos(a - w) * 88, Math.sin(a - w) * 88, alpha, tone);
    s.line(MARK + i * 3 + 1, Math.cos(a) * r, Math.sin(a) * r, Math.cos(a + w) * 88, Math.sin(a + w) * 88, alpha, tone);
    s.arc(MARK + i * 3 + 2, 88, a - w, a + w, alpha, tone);
  }
  // Lightning round the ring: a zigzag that takes a new line several times a second.
  const roll = Math.floor(c.time * 9);
  for (let i = 0; i < RINGS; i++) {
    const at = (k: number) => 52 + (good ? ((k * 7 + roll * 5) % 11 - 5) * 1.5 : k % 2 ? 3 : -3);
    const a = i * TAU / RINGS, b = a + TAU / RINGS, r0 = at(i % RINGS), r1 = at((i + 1) % RINGS);
    s.line(RING + i, Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(b) * r1, Math.sin(b) * r1, good ? 0.95 : 0.4, tone);
  }
  for (let i = 0; i < TICKS; i++) s.spoke(TICK + i, i * TAU / TICKS, i % 4 ? 62 : 13, i % 4 ? 65 : 18, i % 4 ? 0.35 : 1, tone);
  s.hide(MARK + 9, MARKS - 9);
  s.hide(CORNER, CORNERS);
}

/** The twin 80 mm: a ring for each barrel, crossed on the aim point, over a drop ladder. */
function twins(s: Strokes, g: PilotSight, c: SightClock): void {
  const { count, max, good } = g.cue, tone = good ? INK : AMBER, apart = good ? 44 : 58;
  for (let i = 0; i < RINGS; i++) {
    const side = i < 8 ? -1 : 1, a = (i % 8) * TAU / 8 + side * c.turn;
    s.arc(RING + i, 29, a, a + TAU / 8 * 0.74, 0.9, tone, side * apart, 0);
  }
  for (let i = 0; i < TICKS; i++) {
    if (i < 4) {
      const y = 18 + i * 12, w = 13 - i * 2.4;
      s.line(TICK + i, -w, y, w, y, 1 - i * 0.17, tone);
    } else if (i < 6) s.line(TICK + i, (i === 4 ? -1 : 1) * 13, 0, (i === 4 ? -1 : 1) * 22, 0, 1, tone);
    else if (i === 6) s.line(TICK + i, 0, -13, 0, -24, 1, tone);
    else s.spoke(TICK + i, i * TAU / TICKS, 80, 84, 0.3, tone);
  }
  pips(s, MARK, Math.min(max, 8), count, 72, 17, tone);
  s.hide(MARK + 8, MARKS - 8);
  corners(s, CORNER, 0, 0, 82, 50, 12, 0.6, tone);
}

/** The rotary pod: six barrels in a ring that turns while it fires, inside a heat gauge. */
function barrels(s: Strokes, g: PilotSight, c: SightClock): void {
  const { level, good } = g.cue, hot = level > 0.72;
  const turn = good ? c.time * 7 : c.turn;
  for (let i = 0; i < 6; i++) {
    const a = turn + i * TAU / 6, x = Math.cos(a) * 46, y = Math.sin(a) * 46, r = good ? 13 : 11;
    for (let k = 0; k < 3; k++) {
      const p = a + k * TAU / 3;
      s.arc(MARK + i * 3 + k, r, p, p + TAU / 3 * 0.88, good ? 1 : 0.75, good ? AMBER : INK, x, y);
    }
  }
  s.hide(MARK + 18, 6);
  for (let i = 0; i < RINGS; i++) {
    const a = Math.PI * 0.75 + i * Math.PI * 1.5 / RINGS, on = i < level * RINGS;
    s.arc(RING + i, 76, a, a + Math.PI * 1.5 / RINGS * 0.76, on ? 1 : 0.3, on ? hot ? RED : AMBER : INK);
  }
  for (let i = 0; i < TICKS; i++) {
    const a = i * TAU / TICKS;
    if (i % 4 === 0) s.spoke(TICK + i, a, 13, 24, 1, good ? AMBER : INK);
    else s.spoke(TICK + i, a, 82, 85, 0.3);
  }
  s.hide(CORNER, CORNERS);
}

/** What fires itself: three shields over the sight for the point defence, a fan under it for the flares. */
function automatic(s: Strokes, g: PilotSight, c: SightClock, fan: boolean): void {
  const { count, max, good } = g.cue, tone = good ? INK : AMBER;
  for (let i = 0; i < RINGS; i++) {
    const row = i >> 2, piece = i & 3;
    const a = (fan ? Math.PI * 0.2 : -Math.PI * 0.8) + piece * Math.PI * 0.15, r = 46 + row * 13;
    s.arc(RING + i, r, a, a + Math.PI * 0.13, row < 3 ? 0.55 + 0.35 * wave(c.time - row * 0.18, 0.5) : 0, tone);
  }
  for (let i = 0; i < TICKS; i++) {
    const a = i * TAU / TICKS;
    if (i % 4 === 0) s.spoke(TICK + i, a, 13, 22, 1, tone);
    else s.spoke(TICK + i, a, 36, 39, 0.35, tone);
  }
  pips(s, MARK, Math.min(max, 6), count, fan ? -46 : 46, 15, tone);
  s.hide(MARK + 6, MARKS - 6);
  corners(s, CORNER, 0, 0, 92, 60, 12, 0.45, tone);
}

const SHAPES: Readonly<Record<ShoulderKind, (s: Strokes, g: PilotSight, c: SightClock) => void>> = {
  pod6: hexagon, plasmaMissiles: cells, storm, wire: steering, mortar: quadrant, mirv: darts, fpv: hive,
  laserOrbit: orbits, arcNeedle: needles, twinGrenade: twins, shoulderGatling: barrels,
  pointdef: (s, g, c) => automatic(s, g, c, false), flares: (s, g, c) => automatic(s, g, c, true),
};

/** When each group comes in as the sight builds itself, in the startup clock's fractions (`ignition.ts`, CIRCUITS). */
const BUILD: readonly (readonly [from: number, count: number, at: number])[] = [
  [RING, RINGS, 0.12], [TICK, TICKS, 0.26], [CORNER, CORNERS, 0.41], [MARK, MARKS, 0.41],
];

/** Sets every stroke but the lock's to where the pilot's state puts it. */
export function pose(s: Strokes, g: PilotSight | undefined, c: SightClock): void {
  if (g?.kind) SHAPES[g.kind](s, g, c);
  else idle(s, g, c);
  if (g) for (const side of [0, 1] as const) armGauge(s, side, g.arms[side], g.kind ? 122 : 64, c.boot);
  else s.hide(ARM, ARM_SEGMENTS * 2);
  // A mount that cannot fire keeps its shape in amber: the line under the sight says why.
  if (g?.kind && g.slot >= 0 && g.waits[2 + g.slot]!.state === 1 && !g.cue.live) {
    for (let i = 0; i < ARM; i++) {
      s.tone[i] = AMBER;
      s.to[i * 6 + 5]! *= 0.6;
    }
  }
  if (c.boot < 1) {
    for (const [from, count, at] of BUILD) {
      if (c.boot >= at) continue;
      for (let i = from; i < from + count; i++) {
        for (let e = 0; e < 4; e++) s.to[i * 6 + e]! *= 3.2;
        s.to[i * 6 + 5] = 0;
      }
    }
  }
  // Staggered: everything is knocked out of place and red, and creeps back as the stagger runs out.
  if (c.stagger > 0) {
    const hop = Math.floor(c.time * 7);
    for (let i = 0; i < LOCK; i++) {
      const k = i * 6, h = Math.sin(i * 12.9 + hop * 4.1) * 13 * c.stagger, v = Math.cos(i * 7.7 + hop * 2.3) * 13 * c.stagger;
      s.to[k]! += h;
      s.to[k + 2]! += h;
      s.to[k + 1]! += v;
      s.to[k + 3]! += v;
      s.tone[i] = RED;
    }
  }
}

/** The T lock's brackets, clamped round (x, y). */
export function clampOn(s: Strokes, x: number, y: number, half: number): void {
  corners(s, LOCK, x, y, half, half, Math.min(12, half * 0.55), 1, WHITE);
}

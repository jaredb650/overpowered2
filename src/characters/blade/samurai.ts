/**
 * The Retainer's armour: the shape of an old suit of laced boards, built the way this side builds things. Black composite
 * boards lapped down the body, oxblood panels where rank used to be, thin red light in the seams, two long blade aerials off
 * the brow, a mane of black cable, a steel half mask with its teeth showing. A thruster pack on the back does the running.
 *
 * Each piece hangs on one bone and comes off by itself (ids.ts). Bind pose at human scale; `kit.ts` seats and scales it.
 */
import { HumanoidBone as B, humanoidRig } from '../rig';
import { BLADE_BODY, type RetainerSlot } from './ids';
import {
  add, clamp01, cross, curve, dot, frame, lerp, mix, mul, norm, Piece, place, smooth, sub, track, type Frame, type Tone, type V2, type V3,
} from './mesher';

const SHELL: Tone = { c: 0x16181e, rough: 0.34, metal: 0.4, wear: 0.55 };
const EDGE: Tone = { c: 0x4d5562, rough: 0.34, metal: 0.66, wear: 1 };
const OXBLOOD: Tone = { c: 0x610c15, rough: 0.36, metal: 0.3, wear: 0.5 };
const OX_EDGE: Tone = { c: 0xa1202b, rough: 0.36, metal: 0.4, wear: 0.6 };
const STEEL: Tone = { c: 0x59626e, rough: 0.3, metal: 0.82, wear: 0.8 };
const BRIGHT: Tone = { c: 0x9aa5b2, rough: 0.24, metal: 0.9, wear: 0.3 };
const FRAME: Tone = { c: 0x2b3038, rough: 0.46, metal: 0.72, wear: 0.8 };
const KNIT: Tone = { c: 0x0f1013, rough: 0.88, metal: 0.1 };
const CABLE: Tone = { c: 0x0d0e11, rough: 0.52, metal: 0.2 };
const CABLE_RED: Tone = { c: 0x5a0b12, rough: 0.5, metal: 0.15 };
const VOID: Tone = { c: 0x040405, rough: 0.95, metal: 0 };

const RAD = Math.PI / 180;

const rig = humanoidRig('retainer', { ...BLADE_BODY.ot_retainer, scale: 1 });
const J: V3[] = [];
rig.bones.forEach((b, i) => { J[i] = b.parent < 0 ? b.offset : add(J[b.parent]!, b.offset); });
const HEAD = J[B.head]!;
const H = (x: number, y: number, z: number): V3 => add(HEAD, [x, y, z]);

/** A face to hang boards on: across, down, and how far off it. */
type Face = (u: number, v: number, lift: number) => V3;

interface Lames {
  rows: number;
  /** Couplers holding a board to the one above, and where across they start and stop. */
  clips?: number;
  from?: number;
  to?: number;
  /** How far each board's foot stands off the one below, and how much of a row it laps. */
  flare?: number;
  lap?: number;
  nu?: number;
  thick?: number;
  /** Boards painted oxblood, by row from the top. */
  red?: readonly number[];
  /** Boards with a line of light along the foot, and how much of its width. */
  lit?: readonly number[];
  span?: readonly [number, number];
}

/** Boards lapped like shingles, held to each other by square couplers, some with light in the seam under them. */
function lames(p: Piece, face: Face, out: V3, o: Lames): void {
  const n = o.rows, lap = (o.lap ?? 0.16) / n, flare = o.flare ?? 0.013, thick = o.thick ?? 0.0075;
  for (let k = n - 1; k >= 0; k--) {
    const v0 = k / n, v1 = Math.min(1, (k + 1) / n + (k < n - 1 ? lap : 0));
    // A fold along the lower third: the board turns out at its foot instead of curling.
    const board = (u: number, v: number): V3 => face(u, lerp(v0, v1, v), 0.002 + flare * (v < 0.62 ? v * 0.35 : 0.217 + (v - 0.62) * 2.06));
    const red = o.red?.includes(k);
    p.sheet(board, o.nu ?? 8, 3, red ? OXBLOOD : SHELL, out, { thick, edge: red ? OX_EDGE : EDGE, inner: KNIT, inset: 0.05, drop: thick * 0.7 });
    const facing = (u: number, v: number): V3 => {
      const a = board(Math.min(1, u + 0.01), v), b = board(Math.max(0, u - 0.01), v), c = board(u, Math.min(1, v + 0.02)), d = board(u, Math.max(0, v - 0.02));
      const m = norm(cross(sub(a, b), sub(c, d)));
      return dot(m, sub(out, board(u, v))) < 0 ? mul(m, -1) : m;
    };
    if (o.lit?.includes(k)) {
      const [a, z] = o.span ?? [0.12, 0.88], m = 14;
      p.line(Array.from({ length: m + 1 }, (_, i) => board(lerp(a, z, i / m), 0.83)), i => facing(lerp(a, z, i / m), 0.83), 0.0022);
    }
    const clips = o.clips ?? 0;
    if (!clips || k === 0) continue;
    for (let i = 0; i < clips; i++) {
      const u = lerp(o.from ?? 0.12, o.to ?? 0.88, clips > 1 ? i / (clips - 1) : 0.5);
      const c = board(u, 0.42), m = facing(u, 0.42), up = norm(sub(board(u, 0.3), board(u, 0.54)));
      const f = frame(add(c, mul(m, 0.0024)), m, up);
      p.box(f, [0.0072, 0.0115, 0.0036], 0.0024, FRAME, STEEL);
      p.box({ ...f, o: place(f, [0, 0.0012, 0.0036]) }, [0.0026, 0.0062, 0.0012], 0.001, CABLE_RED);
    }
  }
}

/** Round the trunk: `a` degrees from dead ahead toward his left. */
const RX: V2[] = [[1.0, 0.196], [1.08, 0.198], [1.16, 0.206], [1.26, 0.226], [1.36, 0.23], [1.43, 0.207], [1.49, 0.158]];
const RZ: V2[] = [[1.0, 0.152], [1.08, 0.156], [1.16, 0.166], [1.26, 0.182], [1.36, 0.184], [1.43, 0.17], [1.49, 0.14]];
/** Squared off a little at the corners, so the chest has planes to catch light and not a barrel's single shine. */
const trunk = (a: number, y: number, lift: number): V3 => {
  const s = Math.sin(a * RAD), c = Math.cos(a * RAD);
  const q = Math.pow(Math.pow(Math.abs(s), 2.7) + Math.pow(Math.abs(c), 2.7), -1 / 2.7);
  return [s * q * (track(RX, y) * 0.975 + lift), y, c * q * (track(RZ, y) * 0.955 + lift) - 0.004];
};

function doFront(p: Piece): void {
  const reach = (v: number) => lerp(44, 84, smooth(v / 0.42));
  const face: Face = (u, v, l) => trunk(lerp(-1, 1, u) * reach(v), lerp(1.478, 1.2, v), l);
  const out: V3 = [0, 1.33, 1.4];
  lames(p, face, out, { rows: 3, clips: 6, nu: 18, flare: 0.014, lit: [2], span: [0.2, 0.8] });
  // The breast plate: two slabs chined on a keel, a red panel let into each, a core between them.
  const slab = (s: 1 | -1, u: number, v: number, l: number): V3 => {
    const a = lerp(4, lerp(40, 56, v), u) * s, y = lerp(1.488 - 0.012 * u, 1.352 - 0.03 * (1 - u), v);
    return trunk(a, y, 0.017 + l + 0.018 * (1 - u) * Math.sin(Math.min(1, v * 1.3) * Math.PI));
  };
  for (const s of [1, -1] as const) {
    p.sheet((u, v) => slab(s, u, v, 0), 6, 5, SHELL, out, { thick: 0.012, edge: EDGE, inner: KNIT, inset: 0.055 });
    p.sheet((u, v) => slab(s, lerp(0.34, 0.9, u), lerp(0.16, 0.62, v), 0.0062), 5, 3, OXBLOOD, out, { thick: 0.007, edge: OX_EDGE, inset: 0.07 });
    for (const [u, v] of [[0.2, 0.14], [0.2, 0.86], [0.92, 0.84]] as const) p.bolt(slab(s, u, v, 0.001), sub(slab(s, u, v, 1), slab(s, u, v, 0)), 0.0074, STEEL);
    p.line(Array.from({ length: 7 }, (_, i) => slab(s, lerp(0.3, 0.94, i / 6), 0.76, 0)), () => trunk(24 * s, 1.4, 1), 0.0021);
  }
  // The core: a hexagonal port with its shutter half closed over the light.
  const f = frame(trunk(0, 1.413, 0.034), [0, 0.06, 1]);
  p.lathe(f, [[0.034, -0.012], [0.036, 0.004], [0.031, 0.011], [0.024, 0.011], [0.022, 0.003]], 6, k => (k > 2 ? VOID : FRAME));
  for (const y of [-0.0085, 0, 0.0085]) {
    p.line([place(f, [-0.0165, y, 0.0045]), place(f, [0.0165, y, 0.0045])], () => f.z, 0.0024, 0);
    p.box({ ...f, o: place(f, [0, y + 0.0043, 0.0072]) }, [0.0185, 0.0016, 0.0016], 0.0006, STEEL);
  }
  // Hoses from under the mask down into the breast.
  for (const s of [1, -1] as const) p.hose([[s * 0.062, 1.532, 0.108], [s * 0.086, 1.506, 0.152], [s * 0.092, 1.47, 0.166]], 0.0088, CABLE, 9);
}

function doBack(p: Piece): void {
  const reach = (v: number) => lerp(52, 86, smooth(v / 0.4));
  const out: V3 = [0, 1.33, -1.4];
  lames(p, (u, v, l) => trunk(180 + lerp(1, -1, u) * reach(v), lerp(1.49, 1.2, v), l), out, { rows: 3, clips: 6, nu: 18, flare: 0.012 });
  // Shoulder straps: a plate each over the top, hinged at the breast.
  for (const s of [1, -1] as const) {
    const path = curve([[s * 0.108, 1.46, -0.156], [s * 0.114, 1.532, -0.108], [s * 0.116, 1.568, -0.028], [s * 0.114, 1.552, 0.064], [s * 0.107, 1.492, 0.146]], 4);
    const last = path.length - 1;
    p.sheet((u, v) => {
      const t = v * last, i = Math.min(last - 1, Math.floor(t));
      const c = mix(path[i]!, path[i + 1]!, t - i);
      return [c[0] + (u - 0.5) * 0.072, c[1] + 0.012 - (Math.abs(u - 0.5) > 0.3 ? 0.008 : 0), c[2]];
    }, 4, 9, SHELL, [s * 0.11, 2, 0], { thick: 0.01, edge: EDGE, inner: KNIT, inset: 0.04 });
    p.box(frame([s * 0.107, 1.482, 0.166], [0, 0.35, 1]), [0.024, 0.014, 0.008], 0.005, FRAME, STEEL);
    p.bolt([s * 0.107, 1.484, 0.175], [0, 0.35, 1], 0.0066, BRIGHT);
  }
  // The thruster pack: a spine housing, two canted nozzles, and the light in them that a dash is made of.
  const g = frame([0, 1.386, -0.214], [0, 0.05, -1]);
  p.prism([[-0.05, -0.108], [0.05, -0.108], [0.078, -0.05], [0.082, 0.062], [0.052, 0.1], [-0.052, 0.1], [-0.082, 0.062], [-0.078, -0.05]], 0.066, 0.014, g, SHELL, EDGE);
  p.box({ ...g, o: place(g, [0, 0.012, 0.034]) }, [0.017, 0.082, 0.008], 0.006, FRAME, STEEL);
  for (let i = 0; i < 5; i++) p.line([place(g, [-0.0085, 0.066 - i * 0.026, 0.0425]), place(g, [0.0085, 0.066 - i * 0.026, 0.0425])], () => g.z, 0.0024, 0.0006);
  for (const s of [1, -1] as const) {
    const n = frame(place(g, [s * 0.071, -0.052, 0.006]), norm([-s * -0.42, -0.62, -0.66]));
    p.lathe(n, [[0.02, -0.05], [0.029, -0.02], [0.031, 0.018], [0.038, 0.05], [0.034, 0.052], [0.026, 0.02], [0.022, 0.006]], 12, k => (k > 4 ? VOID : k > 2 ? STEEL : FRAME));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, b = ((i + 0.72) / 6) * Math.PI * 2;
      p.line([place(n, [Math.cos(a) * 0.024, Math.sin(a) * 0.024, 0.0165]), place(n, [Math.cos(b) * 0.024, Math.sin(b) * 0.024, 0.0165])], () => n.z, 0.003, 0);
    }
    // A stabiliser fin off each side, raked back.
    p.prism([[0, -0.012], [0.036, 0.034], [0.024, 0.132], [0.011, 0.142], [-0.014, 0.05]], 0.009, 0.0032, { o: place(g, [s * 0.078, 0.036, 0.012]), x: norm([s * 0.72, 0.12, -0.7]), y: norm([s * 0.18, 0.98, -0.1]), z: norm(cross(norm([s * 0.72, 0.12, -0.7]), norm([s * 0.18, 0.98, -0.1]))) }, OXBLOOD, OX_EDGE);
    p.hose([place(g, [s * 0.04, 0.09, 0.012]), [s * 0.07, 1.52, -0.19], [s * 0.1, 1.54, -0.14]], 0.009, CABLE, 9);
  }
}

function waist(p: Piece): void {
  for (const half of [0, 180]) {
    const out: V3 = half ? [0, 1.1, -1.4] : [0, 1.1, 1.4];
    lames(p, (u, v, l) => trunk(half + lerp(-92, 92, u), lerp(1.222, 1.062, v), l), out, { rows: 3, clips: half ? 5 : 0, nu: 18, flare: 0.009, red: half ? [] : [1] });
  }
  // The hip ring everything below hangs from, and the lock at the front of it.
  p.tube(Array.from({ length: 41 }, (_, k) => trunk((k / 40) * 360, 1.048, 0.018)), 0.0155, FRAME, 4, 1.15, [0, 1, 0]);
  const f = frame(trunk(0, 1.05, 0.034), [0, 0, 1]);
  p.prism([[-0.046, 0.012], [-0.03, 0.027], [0.03, 0.027], [0.046, 0.012], [0.032, -0.024], [-0.032, -0.024]], 0.022, 0.007, f, SHELL, EDGE);
  p.line([place(f, [-0.024, 0.004, 0.0112]), place(f, [0.024, 0.004, 0.0112])], () => f.z, 0.0026);
  for (const a of [38, 66, -38, -66, 112, -112]) p.box(frame(trunk(a, 1.048, 0.031), sub(trunk(a, 1.048, 1), trunk(a, 1.048, 0))), [0.018, 0.0185, 0.008], 0.005, SHELL, EDGE);
}

/** Down his arm, out from it, and forward. */
function limb(a: V3, b: V3, s: number): { d: V3; n: V3; z: V3; at(t: number, ang: number, r: number): V3 } {
  const d = norm(sub(b, a));
  const n = norm(mul(cross([0, 0, 1], d), s));
  const z = norm(cross(d, n));
  const front = dot(z, [0, 0, 1]) < 0 ? mul(z, -1) : z;
  return { d, n, z: front, at: (t, ang, r) => add(mix(a, b, t), add(mul(n, Math.cos(ang * RAD) * r), mul(front, Math.sin(ang * RAD) * r))) };
}

function sode(p: Piece, s: 1 | -1): void {
  const U = J[s > 0 ? B.upperArmL : B.upperArmR]!, F = J[s > 0 ? B.foreArmL : B.foreArmR]!;
  const l = limb(U, F, s);
  // A great board standing off the arm in three planes, wider at the foot, leaning out so the arm swings under it.
  const face: Face = (u, v, lift) => {
    const wide = lerp(0.112, 0.152, v), a = lerp(-1, 1, u);
    const bow = 0.036 * Math.min(1, (1 - Math.abs(a)) * 1.9);
    const c = add(U, add(mul(l.d, lerp(-0.052, 0.262, v)), mul(l.n, 0.062 + v * 0.03 + bow + lift)));
    return add(c, mul(l.z, a * wide));
  };
  const out = add(U, mul(l.n, 2));
  lames(p, face, out, { rows: 5, clips: 4, nu: 8, flare: 0.013, red: [0, 3], lit: [4], span: [0.2, 0.8] });
  // The head of it: a clamp over the shoulder joint, and the arm it hangs from.
  p.sheet((u, v) => add(face(lerp(0.1, 0.9, u), v * 0.12, 0.013), mul(l.d, -0.034 * (1 - v))), 7, 2, FRAME, out, { thick: 0.011, edge: STEEL, inset: 0.05 });
  for (const u of [0.24, 0.76]) p.bolt(add(face(u, 0.03, 0.014), mul(l.d, -0.01)), l.n, 0.0095, BRIGHT);
  p.piston(add(U, add(mul(l.n, 0.01), mul(l.z, 0.066))), add(face(0.84, 0.36, -0.012), mul(l.z, 0)), 0.0088, FRAME, BRIGHT);
  p.piston(add(U, add(mul(l.n, 0.01), mul(l.z, -0.066))), add(face(0.16, 0.36, -0.012), mul(l.z, 0)), 0.0088, FRAME, BRIGHT);
  // A cap over the joint under it, so a raised arm still shows armour.
  p.sheet((u, v) => l.at(lerp(-0.12, 0.44, v), lerp(-96, 96, u), lerp(0.08, 0.071, v)), 9, 4, SHELL, out, { thick: 0.007, edge: EDGE, inner: KNIT });
}

function kote(p: Piece, s: 1 | -1): void {
  const F = J[s > 0 ? B.foreArmL : B.foreArmR]!, W = J[s > 0 ? B.handL : B.handR]!;
  const l = limb(F, W, s);
  const r = (t: number) => track([[0, 0.062], [0.25, 0.066], [0.7, 0.054], [1, 0.046]], t);
  const out = add(mix(F, W, 0.5), mul(l.n, 2));
  // A closed sleeve, a slab laid down the outside of it with a red panel, two rails beside.
  p.sheet((u, v) => l.at(lerp(0.1, 0.95, v), lerp(-160, 160, u), r(lerp(0.1, 0.95, v)) + 0.003), 16, 5, FRAME, out, { thick: 0.006, edge: EDGE, inner: KNIT });
  const slab = (u: number, v: number, k: number): V3 => {
    const t = lerp(0.08, 0.96, v), a = lerp(-62, 62, u);
    return l.at(t, a, (r(t) + 0.013 + k) / Math.max(0.86, Math.cos(Math.max(0, Math.abs(a) - 26) * RAD * 0.8)));
  };
  p.sheet((u, v) => slab(u, v, 0), 6, 6, SHELL, out, { thick: 0.011, edge: EDGE, inset: 0.06 });
  p.sheet((u, v) => slab(lerp(0.3, 0.7, u), lerp(0.1, 0.62, v), 0.0055), 3, 3, OXBLOOD, out, { thick: 0.007, edge: OX_EDGE, inset: 0.09 });
  p.line(Array.from({ length: 6 }, (_, i) => slab(0.5, lerp(0.69, 0.93, i / 5), 0)), () => l.n, 0.0024);
  for (const a of [92, -92]) p.piston(l.at(0.16, a, r(0.16) + 0.011), l.at(0.86, a, r(0.86) + 0.009), 0.0074, FRAME, BRIGHT);
  // The elbow: a rotor housing.
  const e = add(add(F, mul(l.n, 0.05)), [0, 0, -0.034]);
  p.lathe(frame(e, add(mul(l.n, 0.8), [0, 0, -0.6])), [[0.043, -0.006], [0.044, 0.008], [0.036, 0.016], [0.02, 0.016], [0.018, 0.008]], 8, k => (k > 2 ? VOID : k > 1 ? STEEL : FRAME));
}

function tekko(p: Piece, s: 1 | -1): void {
  const F = J[s > 0 ? B.foreArmL : B.foreArmR]!, W = J[s > 0 ? B.handL : B.handR]!;
  const l = limb(F, W, s);
  const back = (u: number, v: number, lift: number): V3 => {
    const x = (u - 0.5) * lerp(0.088, 0.104, v);
    return add(add(W, mul(l.d, lerp(-0.018, 0.094, v))), add(mul(l.z, x), mul(l.n, 0.034 + lift - (Math.abs(u - 0.5) > 0.28 ? 0.009 : 0) - (v > 0.7 ? (v - 0.7) * 0.03 : 0))));
  };
  const out = add(W, mul(l.n, 1));
  for (let k = 2; k >= 0; k--) p.sheet((u, v) => back(u, k * 0.3 + v * 0.42, v * 0.005), 5, 1, k === 1 ? FRAME : SHELL, out, { thick: 0.007, edge: EDGE, inset: 0.1 });
  for (let i = 0; i < 4; i++) p.box(frame(back(0.16 + i * 0.227, 0.92, 0.004), l.n, l.d), [0.0088, 0.0105, 0.0052], 0.003, STEEL, BRIGHT);
}

function skirt(p: Piece, from: number, to: number, panels: number): void {
  const gap = 3.6;
  const each = (to - from) / panels;
  for (let i = 0; i < panels; i++) {
    const a0 = from + i * each + gap / 2, a1 = from + (i + 1) * each - gap / 2;
    const mid = ((a0 + a1) / 2) * RAD;
    const face: Face = (u, v, l) => {
      const taper = 1 - 0.14 * Math.max(0, v - 0.7) / 0.3;
      const a = (lerp((a0 + a1) / 2, u < 0.5 ? a0 : a1, Math.abs(u - 0.5) * 2 * taper)) * RAD;
      const y = lerp(1.034, 0.7, v), k = Math.pow(v, 0.85);
      return [Math.sin(a) * (0.212 + 0.082 * k + l), y, Math.cos(a) * (0.17 + 0.094 * k + l) - 0.004];
    };
    const out: V3 = [Math.sin(mid) * 2, 0.86, Math.cos(mid) * 2];
    lames(p, face, out, { rows: 4, clips: 2, nu: 5, flare: 0.015, from: 0.24, to: 0.76, red: i % 2 === 0 && panels > 1 ? [3] : panels === 1 ? [3] : [], lit: panels === 1 ? [1] : [], span: [0.25, 0.75] });
  }
}

function thigh(p: Piece, s: 1 | -1): void {
  const x = J[B.thighL]![0] * s;
  const face: Face = (u, v, l) => {
    const a = (lerp(-88, 88, u) + s * 14) * RAD, q = lerp(0.11, 0.084, v) + l;
    return [x + Math.sin(a) * q, lerp(0.8, 0.53, v), Math.cos(a) * q + 0.006];
  };
  const out: V3 = [x + s * 0.1, 0.68, 1.2];
  p.sheet((u, v) => face(u, v, 0), 11, 3, FRAME, out, { thick: 0.006, edge: EDGE, inner: KNIT });
  // One long faceted plate and a red one let into it.
  const slab = (u: number, v: number, k: number): V3 => face(lerp(0.1, 0.9, u), lerp(0.05, 0.96, v), 0.013 + k + 0.008 * Math.min(1, (1 - Math.abs(u - 0.5) * 2) * 2.4));
  p.sheet((u, v) => slab(u, v, 0), 6, 4, SHELL, out, { thick: 0.011, edge: EDGE, inset: 0.06 });
  p.sheet((u, v) => slab(lerp(0.28, 0.72, u), lerp(0.12, 0.5, v), 0.006), 3, 2, OXBLOOD, out, { thick: 0.007, edge: OX_EDGE, inset: 0.09 });
  for (const u of [0.18, 0.82]) p.line(Array.from({ length: 5 }, (_, i) => slab(u, lerp(0.58, 0.9, i / 4), 0)), () => sub(slab(u, 0.7, 1), slab(u, 0.7, 0)), 0.0021);
}

function suneate(p: Piece, s: 1 | -1): void {
  const x = J[B.shinL]![0] * s;
  const r = (v: number) => track([[0, 0.082], [0.2, 0.08], [0.45, 0.079], [1, 0.06]], v);
  const out: V3 = [x, 0.3, 1.2];
  const face = (a: number, v: number, l: number): V3 => {
    const q = r(v) + l;
    return [x + Math.sin(a * RAD) * q, lerp(0.455, 0.1, v), Math.cos(a * RAD) * q + lerp(0.004, -0.004, v)];
  };
  p.sheet((u, v) => face(lerp(-116, 116, u), v, 0), 13, 5, FRAME, out, { thick: 0.006, edge: EDGE, inner: KNIT });
  // A prow down the front, two side blades.
  p.sheet((u, v) => { const a = lerp(-44, 44, u); return face(a, lerp(0.04, 0.98, v), 0.012 + 0.018 * Math.max(0, 1 - Math.abs(a) / 34)); }, 6, 5, SHELL, out, { thick: 0.011, edge: EDGE, inset: 0.06 });
  p.line(Array.from({ length: 7 }, (_, i) => face(0, lerp(0.3, 0.86, i / 6), 0.0305)), () => [0, 0, 1], 0.0022);
  for (const q of [1, -1]) p.sheet((u, v) => face(q * lerp(54, 100, u), lerp(0.12, 0.86, v), 0.011 + 0.005 * v), 3, 4, OXBLOOD, [x + q * 2, 0.3, 0.4], { thick: 0.008, edge: OX_EDGE, inset: 0.07 });
  // The knee: a wedge that stands up over the joint.
  p.sheet((u, v) => {
    const a = lerp(-72, 72, u), k = Math.max(0, 1 - Math.abs(2 * u - 1) * 1.15);
    const q = 0.092 + 0.024 * k + 0.01 * Math.sin(v * Math.PI);
    return [x + Math.sin(a * RAD) * q, lerp(0.505 + 0.055 * k, 0.43 - 0.02 * k, v), Math.cos(a * RAD) * q + 0.004];
  }, 8, 4, SHELL, out, { thick: 0.012, edge: STEEL, inset: 0.06 });
  p.bolt([x, 0.478, 0.127], [0, 0.05, 1], 0.0125, BRIGHT);
  for (const q of [1, -1]) p.lathe(frame([x + q * 0.09, 0.478, 0.004], [q, 0, 0]), [[0.03, -0.006], [0.031, 0.008], [0.023, 0.014], [0.012, 0.014], [0.01, 0.006]], 8, k => (k > 2 ? VOID : FRAME));
}

function foot(p: Piece, s: 1 | -1): void {
  const A = J[s > 0 ? B.footL : B.footR]!;
  const x = A[0];
  for (let k = 0; k < 4; k++) {
    const z0 = 0.03 + k * 0.036, z1 = z0 + 0.05;
    p.sheet((u, v) => {
      const a = lerp(-86, 86, u) * RAD, z = lerp(z0, z1, v), t = clamp01((z - 0.03) / 0.17);
      const w = 0.064 - t * 0.004, h = lerp(0.088, 0.05, t) + 0.005 * v;
      const q = Math.pow(Math.pow(Math.abs(Math.sin(a)), 2.8) + Math.pow(Math.abs(Math.cos(a)), 2.8), -1 / 2.8);
      return [x + s * 0.004 + Math.sin(a) * w * q, 0.024 + Math.cos(a) * h * q, z];
    }, 7, 1, k === 3 ? OXBLOOD : k % 2 ? FRAME : SHELL, [x, 1, 0.1], { thick: 0.007, edge: k === 3 ? OX_EDGE : EDGE, inset: 0.1 });
  }
}

/** A repeatable scatter: the same suit every time. */
const scatter = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

function kabuto(p: Piece): void {
  const C = H(0, 0.124, -0.012);
  // The bowl: a twelve-sided shell in three courses, each panel its own plane.
  const sides = 12;
  const ring = (k: number, y: number): V3[] => Array.from({ length: sides }, (_, i): V3 => {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    return add(C, [Math.sin(a) * 0.129 * k, y, Math.cos(a) * 0.145 * k]);
  });
  p.loft([ring(1, -0.006), ring(1.0, 0.03), ring(0.88, 0.082), ring(0.56, 0.122), ring(0.2, 0.134)], (k, i) => (k === 1 && (i === 0 || i === 10) ? OXBLOOD : k === 3 ? FRAME : SHELL), { caps: true, worn: () => 0.4 });
  // Seams between the panels.
  for (let i = 0; i < sides; i++) {
    const path = [ring(1.004, 0.0)[i]!, ring(1.006, 0.03)[i]!, ring(0.888, 0.083)[i]!, ring(0.57, 0.1235)[i]!];
    p.tube(path, 0.0034, EDGE, 5);
  }
  // A ridge from the brow over the crown to the nape, with light in it.
  const crown = curve([add(C, [0, 0.03, 0.143]), add(C, [0, 0.092, 0.118]), add(C, [0, 0.138, 0.05]), add(C, [0, 0.141, -0.04]), add(C, [0, 0.096, -0.12]), add(C, [0, 0.034, -0.146])], 4);
  p.tube(crown, 0.015, FRAME, 4, 0.8, [1, 0, 0]);
  p.line(crown.slice(3, -5).map(q => add(q, [0, 0.0118, 0])), () => [0, 1, 0], 0.0026);
  p.tube(Array.from({ length: 37 }, (_, k): V3 => { const a = (k / 36) * Math.PI * 2; return add(C, [Math.sin(a) * 0.1315, -0.006, Math.cos(a) * 0.1475]); }), 0.0085, FRAME, 5);
  // The brim: a visor plate cut square, shading the eyes.
  p.sheet((u, v) => {
    const a = lerp(-66, 66, u) * RAD, k = Math.cos(a);
    return add(C, [Math.sin(a) * (0.13 + v * 0.03), -0.002 - v * 0.005 + 0.005 * k * v, Math.cos(a) * (0.146 + v * (0.018 + 0.03 * k * k))]);
  }, 10, 2, SHELL, add(C, [0, 1, 0.6]), { thick: 0.01, edge: EDGE, inner: FRAME, inset: 0.08 });
  // The neck guard: four plates flaring wide over his shoulders.
  const skirtAt: Face = (u, v, l) => {
    const a = (180 + lerp(-122, 122, u)) * RAD, k = Math.pow(v, 0.8);
    return add(C, [Math.sin(a) * (0.135 + 0.108 * k + l), 0.0 - 0.146 * v, Math.cos(a) * (0.15 + 0.09 * k + l)]);
  };
  lames(p, skirtAt, add(C, [0, 0.2, -2]), { rows: 4, clips: 7, nu: 20, flare: 0.015, red: [3], lit: [1], span: [0.12, 0.88] });
  // At the temples, where the old ones turned their first board back: a pod each, with a lens in it.
  for (const s of [1, -1] as const) {
    const g = frame(add(C, [s * 0.144, -0.02, 0.07]), [s * 0.66, 0.02, 0.75]);
    p.prism([[-0.03, 0.03], [0.022, 0.04], [0.036, 0.016], [0.034, -0.03], [0.012, -0.046], [-0.03, -0.034]].map(([x, y]): V2 => [x! * s, y!]), 0.03, 0.0085, g, SHELL, EDGE);
    const e = { ...g, o: place(g, [s * 0.004, 0.0, 0.0145]) };
    p.lathe(e, [[0.0185, -0.002], [0.0195, 0.005], [0.0145, 0.008], [0.0125, 0.003]], 10, k => (k > 1 ? VOID : STEEL));
    p.line([place(e, [-0.0085, 0, 0.0038]), place(e, [0.0085, 0, 0.0038])], () => g.z, 0.0042, 0);
  }
  // The aerials: two long blades swept out and up off the brow in straight runs, a line of light up the inside of each.
  const crest = frame(H(0, 0.168, 0.146), [0, -0.12, 1]);
  const outline: V2[] = [[0.01, -0.016], [0.052, 0.004], [0.112, 0.082], [0.156, 0.214], [0.168, 0.392], [0.15, 0.27], [0.128, 0.208], [0.09, 0.112], [0.046, 0.05], [0.01, 0.032]];
  for (const s of [1, -1] as const) {
    const z = norm(add(crest.z, [s * 0.2, 0, 0]));
    const f: Frame = { o: crest.o, z, y: crest.y, x: norm(cross(crest.y, z)) };
    p.prism(outline.map(([x, y]): V2 => [x * s, y]), 0.0105, 0.0038, f, STEEL, BRIGHT);
    p.prism([[0.03, 0.004], [0.056, 0.016], [0.108, 0.094], [0.13, 0.164], [0.1, 0.11], [0.05, 0.04]].map(([x, y]): V2 => [x! * s, y!]), 0.0145, 0.003, f, OXBLOOD, OX_EDGE);
    const inner: V2[] = [[0.136, 0.206], [0.15, 0.25], [0.1595, 0.31], [0.164, 0.352]];
    p.line(inner.map(([x, y]) => place(f, [x * s, y, 0.0054])), () => f.z, 0.0017, 0.0004);
    p.line(inner.map(([x, y]) => place(f, [x * s, y, -0.0054])), () => mul(f.z, -1), 0.0017, 0.0004);
  }
  // The mount between them: a wedge with an eye that never quite shuts.
  p.prism([[-0.032, 0.012], [-0.02, 0.036], [0.02, 0.036], [0.032, 0.012], [0.014, -0.024], [-0.014, -0.024]], 0.026, 0.008, { ...crest, o: place(crest, [0, 0, 0.005]) }, SHELL, EDGE);
  p.line([place(crest, [-0.013, 0.012, 0.0182]), place(crest, [0.013, 0.012, 0.0182])], () => crest.z, 0.0036, 0);
  // The mane: cable from a collar at the crown, down his back and over both shoulders, some of it live to the tips.
  p.lathe(frame(add(C, [0, 0.122, -0.052]), [0, 0.86, -0.5], [0, 0, 1]), [[0.042, -0.01], [0.044, 0.008], [0.034, 0.02], [0.027, 0.02]], 10, k => (k > 1 ? STEEL : FRAME));
  const rnd = scatter(71);
  for (let i = 0; i < 40; i++) {
    const a = (180 + (rnd() - 0.5) * 210) * RAD, long = 0.8 + rnd() * 0.5;
    const sx = Math.sin(a), sz = Math.cos(a), out = 0.92 + rnd() * 0.24;
    const j = () => (rnd() - 0.5) * 0.022;
    const pts: V3[] = [
      add(C, [sx * 0.022, 0.134, -0.056 + sz * 0.018]),
      add(C, [sx * 0.094 * out, 0.14 + j(), -0.02 + sz * 0.094 * out]),
      add(C, [sx * 0.162 * out + j(), 0.055 + j(), sz * 0.184 * out]),
      add(C, [sx * 0.214 * out + j(), -0.07 * long, sz * 0.232 * out]),
      add(C, [sx * 0.246 * out + j(), -0.19 * long + j(), sz * 0.262 * out + j()]),
      add(C, [sx * 0.25 * out + j() * 2, -0.33 * long + j(), sz * 0.268 * out + j()]),
    ];
    const r = 0.0062 + rnd() * 0.0036, path = curve(pts, 4);
    p.tube(path, r, i % 7 === 3 ? CABLE_RED : CABLE, 6);
    const end = path[path.length - 1]!, d = norm(sub(end, path[path.length - 2]!));
    p.tube([sub(end, mul(d, 0.004)), add(end, mul(d, 0.017))], r * 1.35, STEEL, 6);
    if (i % 3 === 0) p.line([add(end, mul(d, 0.019)), add(end, mul(d, 0.026))], () => [sx, 0, sz], r * 0.8, 0);
  }
}

function menpo(p: Piece): void {
  // The lower face of something worse: cheek planes, a nose ridge, a jaw that has been machined to grin.
  const skin = (a: number, y: number): V3 => {
    const s = Math.sin(a * RAD), c = Math.cos(a * RAD), x = s * 0.09;
    const jaw = track([[-0.05, 0.78], [-0.02, 0.93], [0.02, 1.02], [0.06, 1.05], [0.09, 1.04]], y);
    let z = c * 0.107 * jaw + 0.014;
    const nose = Math.max(0, 1 - Math.abs(x) / 0.021) * track([[0.02, 0], [0.028, 0.03], [0.05, 0.034], [0.09, 0.013]], y);
    const cheek = Math.max(0, 1 - Math.abs(Math.abs(x) - 0.05) / 0.026) * Math.max(0, 1 - Math.abs(y - 0.046 - Math.abs(x) * 0.36) / 0.026) * 0.024;
    const groove = Math.abs(((y - Math.abs(x) * 0.55) * 62) % 1) < 0.2 && Math.abs(x) > 0.024 && Math.abs(x) < 0.074 && y > 0.026 ? -0.0036 : 0;
    const lip = (Math.max(0, 1 - Math.abs(y - 0.024 + Math.abs(x) * 0.12) / 0.0075) * 0.012 + Math.max(0, 1 - Math.abs(y + 0.018 + Math.abs(x) * 0.1) / 0.008) * 0.014) * (Math.abs(x) < 0.06 ? 1 : 0.25);
    const mouth = smooth((0.052 - Math.abs(x)) / 0.008) * smooth((0.0135 - Math.abs(y - 0.003 + Math.abs(x) * 0.12)) / 0.003) * 0.022;
    const chin = Math.max(0, 1 - Math.abs(x) / 0.034) * Math.max(0, 1 - Math.abs(y + 0.037) / 0.016) * 0.02;
    z += nose + cheek + groove + lip + chin - mouth;
    return H(x * jaw + s * (cheek * 0.4), y, z);
  };
  p.sheet((u, v) => skin(lerp(-100, 100, u), lerp(0.082, -0.052, v)), 44, 30, STEEL, H(0, 0.03, 1), {
    thick: 0.006, edge: BRIGHT, inner: VOID, inset: 0.02,
    tone: (u, v) => {
      const a = lerp(-100, 100, u), x = Math.sin(a * RAD) * 0.09, y = lerp(0.082, -0.052, v);
      if (Math.abs(x) < 0.046 && Math.abs(y - 0.003 + Math.abs(x) * 0.12) < 0.0125) return VOID;
      return Math.abs(x) > 0.066 ? SHELL : y < -0.022 ? FRAME : STEEL;
    },
  });
  // Teeth: steel, square, too many of them, and light somewhere behind.
  for (let i = -5; i <= 5; i++) {
    const x = i * 0.0078, fang = Math.abs(i) === 3;
    for (const up of [1, -1]) {
      const y0 = (up > 0 ? 0.0185 : -0.0125) - Math.abs(x) * 0.12;
      const z = skin(Math.asin(x / 0.09) / RAD, 0.003)[2] + 0.0175;
      const h = fang ? 0.0175 : 0.0092;
      const f = frame([x, HEAD[1] + y0, z], [x * 6, 0, 1]);
      p.prism([[-0.0034, 0], [0.0034, 0], [fang ? 0.0006 : 0.0029, -up * h], [fang ? -0.0006 : -0.0029, -up * h]], 0.006, 0.0014, f, BRIGHT);
    }
  }
  const back = (x: number): V3 => { const q = skin(Math.asin(x / 0.09) / RAD, 0.003); return [q[0], HEAD[1] + 0.003 - Math.abs(x) * 0.12, q[2] + 0.004]; };
  p.line(Array.from({ length: 9 }, (_, i) => back(lerp(-0.038, 0.038, i / 8))), () => [0, 0, 1], 0.0022, 0);
  // Breathers at the corners of the jaw, and the hoses that feed them.
  for (const s of [1, -1] as const) {
    const g = frame(H(s * 0.07, -0.008, 0.079), [s * 0.8, -0.12, 0.6]);
    p.lathe(g, [[0.021, -0.012], [0.0225, 0.008], [0.018, 0.018], [0.0125, 0.018], [0.0115, 0.01]], 8, k => (k > 2 ? VOID : k > 1 ? STEEL : FRAME));
    for (const r of [0.0045, -0.0045]) p.box({ ...g, o: place(g, [0, r, 0.0165]) }, [0.0112, 0.0014, 0.0016], 0.0006, STEEL);
    p.hose([H(s * 0.074, -0.022, 0.072), H(s * 0.09, -0.06, 0.07), H(s * 0.07, -0.1, 0.082)], 0.0085, CABLE, 9);
    p.bolt(skin(s * 62, 0.062), [s * 0.8, 0, 0.6], 0.0062, BRIGHT);
  }
  // The throat plates.
  lames(p, (u, v, l) => {
    const a = lerp(-74, 74, u) * RAD, k = Math.pow(v, 0.9);
    return H(Math.sin(a) * (0.094 + 0.046 * k + l), -0.044 - v * 0.096, Math.cos(a) * (0.1 + 0.05 * k + l) + 0.004);
  }, H(0, -0.09, 1), { rows: 3, nu: 10, flare: 0.011, red: [2] });
  // The eyes, two slanted coals in the dark over it.
  for (const s of [1, -1] as const) {
    const e = (x: number, y: number, z: number): V3 => H(s * x, y, z);
    const low = [e(0.0165, 0.0855, 0.1255), e(0.034, 0.0895, 0.1185), e(0.05, 0.0965, 0.1075), e(0.0635, 0.105, 0.0925)];
    const top = [e(0.0175, 0.0925, 0.1245), e(0.033, 0.1005, 0.1175), e(0.05, 0.106, 0.107), e(0.0635, 0.1058, 0.0925)];
    for (let i = 0; i < 3; i++) {
      p.glowQuad(low[i]!, low[i + 1]!, top[i + 1]!, top[i]!);
      p.glowQuad(top[i]!, top[i + 1]!, low[i + 1]!, low[i]!);
    }
  }
}

const BUILD: Record<RetainerSlot, (p: Piece) => void> = {
  kabuto, menpo, doFront, doBack, waist,
  sodeL: p => sode(p, 1), sodeR: p => sode(p, -1),
  koteL: p => kote(p, 1), koteR: p => kote(p, -1),
  handL: p => tekko(p, 1), handR: p => tekko(p, -1),
  skirtFront: p => skirt(p, -25, 25, 1),
  skirtL: p => skirt(p, 25, 123, 2),
  skirtR: p => skirt(p, -123, -25, 2),
  skirtBack: p => skirt(p, 123, 237, 2),
  thighL: p => thigh(p, 1), thighR: p => thigh(p, -1),
  shinL: p => suneate(p, 1), shinR: p => suneate(p, -1),
  footL: p => foot(p, 1), footR: p => foot(p, -1),
};

export function samuraiPiece(slot: RetainerSlot): Piece {
  const p = new Piece();
  BUILD[slot](p);
  return p;
}

/** The two sheaths clamped at his left hip: square-sectioned, powered, the long one empty while the sword is out. */
export function samuraiScabbards(): Piece {
  const p = new Piece();
  for (const [k, len, drop] of [[0, 1.02, 0], [1, 0.54, 0.036]] as const) {
    const mouth: V3 = [0.206 + k * 0.012, 1.03 + drop, 0.13 - k * 0.02];
    const dir = norm([0.2 - k * 0.08, -0.3, -1]);
    const path = Array.from({ length: 13 }, (_, i): V3 => add(add(mouth, mul(dir, (i / 12) * len)), [0, 0.075 * (i / 12) ** 2 * len, 0]));
    p.tube(path, t => 0.026 - t * 0.005, SHELL, 4, 0.62);
    const collar = (a: number, b: number, r: number, t: Tone) => p.tube([mix(path[Math.floor(a)]!, path[Math.floor(a) + 1]!, a % 1), mix(path[Math.floor(b)]!, path[Math.floor(b) + 1]!, b % 1)], r, t, 4, 0.66);
    collar(0, 0.7, 0.0305, FRAME);
    collar(2.2, 3.4, 0.0305, FRAME);
    collar(11.1, 11.95, 0.0265, STEEL);
    const side = norm(cross(dir, [0, 1, 0]));
    for (const s of [1, -1]) p.line(path.slice(4, 10).map(q => add(q, mul(side, s * 0.0135))), () => mul(side, s), 0.0018, 0.0012);
    p.box(frame(add(path[2]!, [-0.02, 0.006, 0]), [-1, 0, 0]), [0.034, 0.02, 0.014], 0.006, FRAME, STEEL);
    if (k === 1) {
      // The short sword stays in its own: guard, ribbed grip and cap.
      p.box(frame(mouth, mul(dir, -1)), [0.03, 0.022, 0.005], 0.004, STEEL, BRIGHT);
      for (let i = 0; i < 7; i++) p.tube([add(mouth, mul(dir, -0.01 - i * 0.019)), add(mouth, mul(dir, -0.0265 - i * 0.019))], 0.0165, i % 2 ? CABLE : FRAME, 6, 0.8);
      p.tube([add(mouth, mul(dir, -0.142)), add(mouth, mul(dir, -0.158))], 0.0175, STEEL, 6, 0.8);
    }
  }
  return p;
}

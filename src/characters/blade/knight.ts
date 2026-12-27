/**
 * The Incumbent's harness: a knight's silhouette with a machine's insides. Slate alloy slabs from crown to toe and nothing
 * left open, a barrel helm with one slit of cold light, a ring of cooling fins where a crown would be, a blast wall standing
 * beside his neck on the side he leads with, a power plant on his back. Twenty-six pieces, each on one bone, each coming off
 * by itself (ids.ts).
 *
 * Bind pose at human scale; `kit.ts` seats and scales it.
 */
import { HumanoidBone as B, humanoidRig } from '../rig';
import { BLADE_BODY, type IncumbentSlot } from './ids';
import {
  add, clamp01, cross, curve, dot, frame, lerp, mix, mul, norm, Piece, place, smooth, sub, track, type Frame, type Tone, type V2, type V3,
} from './mesher';

const SLATE: Tone = { c: 0x3b434e, rough: 0.36, metal: 0.7, wear: 0.9 };
const DARK: Tone = { c: 0x1d2127, rough: 0.42, metal: 0.62, wear: 0.9 };
const EDGE: Tone = { c: 0x7d8896, rough: 0.3, metal: 0.82, wear: 0.9 };
const BRIGHT: Tone = { c: 0xa9b4c1, rough: 0.24, metal: 0.9, wear: 0.3 };
const FRAME: Tone = { c: 0x2a2f37, rough: 0.48, metal: 0.76, wear: 0.8 };
const LINING: Tone = { c: 0x0d0e11, rough: 0.9, metal: 0.1 };
const CABLE: Tone = { c: 0x0f1114, rough: 0.55, metal: 0.2 };
const VOID: Tone = { c: 0x030405, rough: 1, metal: 0 };

const RAD = Math.PI / 180;
const rig = humanoidRig('incumbent', { ...BLADE_BODY.ot_incumbent, scale: 1 });
const J: V3[] = [];
rig.bones.forEach((b, i) => { J[i] = b.parent < 0 ? b.offset : add(J[b.parent]!, b.offset); });
const HEAD = J[B.head]!;
const H = (x: number, y: number, z: number): V3 => add(HEAD, [x, y, z]);

const plate = { thick: 0.014, edge: EDGE, inner: LINING, drop: 0.009 } as const;
type At = (a: number, v: number, l: number) => V3;

/** The way a surface faces at a place on it, by how it moves when it is lifted. */
const out1 = (at: At, a: number, v: number): V3 => sub(at(a, v, 1), at(a, v, 0));
/** A line of light along a surface. */
const seam = (p: Piece, at: At, from: V2, to: V2, l: number, half = 0.0026, n = 8): void => {
  p.line(Array.from({ length: n + 1 }, (_, i) => at(lerp(from[0], to[0], i / n), lerp(from[1], to[1], i / n), l)), i => out1(at, lerp(from[0], to[0], i / n), lerp(from[1], to[1], i / n)), half);
};
/** A second, smaller plate bolted on a first. */
const slabOn = (p: Piece, at: At, a: V2, v: V2, l: number, tone: Tone, out: V3, o: { thick?: number; bolts?: boolean; cut?: number; nu?: number; nv?: number } = {}): void => {
  const cut = o.cut ?? 0;
  p.sheet((u, w) => at(lerp(a[0], a[1], u) * (1 - cut * w), lerp(v[0], v[1], w), l), o.nu ?? 8, o.nv ?? 4, tone, out, { ...plate, thick: o.thick ?? 0.011, inset: 0.06 });
  if (!o.bolts) return;
  for (const [u, w] of [[0.1, 0.13], [0.9, 0.13], [0.1, 0.87], [0.9, 0.87]] as const) {
    const x = lerp(a[0], a[1], u) * (1 - cut * w), y = lerp(v[0], v[1], w);
    p.bolt(at(x, y, l + 0.0005), out1(at, x, y), 0.0082, BRIGHT);
  }
};

// A wedge: broad across the chest, drawn in hard to the belt, hardly wider again at the hip.
const RX: V2[] = [[0.98, 0.178], [1.05, 0.166], [1.12, 0.172], [1.2, 0.208], [1.29, 0.268], [1.37, 0.3], [1.44, 0.288], [1.52, 0.206]];
const RZ: V2[] = [[0.98, 0.152], [1.05, 0.142], [1.12, 0.147], [1.2, 0.176], [1.29, 0.212], [1.37, 0.22], [1.44, 0.2], [1.52, 0.158]];
/** Round the trunk, `a` degrees from ahead, squared at the corners; the front comes to a prow. */
const trunk = (a: number, y: number, lift: number, keel = 0): V3 => {
  const s = Math.sin(a * RAD), c = Math.cos(a * RAD);
  const q = Math.pow(Math.pow(Math.abs(s), 3) + Math.pow(Math.abs(c), 3), -1 / 3);
  const k = keel * Math.max(0, 1 - Math.abs(a) / 40) * track([[1.02, 0.6], [1.2, 1], [1.34, 0.9], [1.5, 0.3]], y);
  return [s * q * (track(RX, y) * 0.965 + lift), y, c * q * (track(RZ, y) * 0.94 + lift) + k];
};

function breast(p: Piece): void {
  const out: V3 = [0, 1.33, 2];
  const reach = (v: number) => lerp(46, 88, smooth(v / 0.45));
  const at: At = (a, y, l) => trunk(a, y, l, 0.04);
  // Its lower edge is an arrowhead: high under the arms, down to a point at the belly.
  const hem = (a: number) => 1.186 + 0.078 * smooth(Math.abs(a) / 84);
  p.sheet((u, v) => { const a = lerp(-1, 1, u) * reach(v); return at(a, lerp(1.522, hem(a), v), 0.012); }, 22, 12, SLATE, out, { ...plate, inset: 0.025 });
  // Two great pectoral slabs over it, chined at the prow, vents under each, a bolted yoke across the collar bones.
  for (const s of [1, -1]) {
    slabOn(p, (a, y, l) => at(a * s, y - 0.03 * (1 - a / 60), l), [5, 62], [1.462, 1.336], 0.029, SLATE, out, { thick: 0.018, bolts: true, cut: 0.1, nu: 8, nv: 4 });
    const c = at(s * 30, 1.262, 0.013), n = out1(at, s * 30, 1.262);
    p.vent(frame(c, n), 0.036, 0.017, 4, FRAME, VOID, EDGE, true);
    p.bolt(at(s * 74, 1.3, 0.013), out1(at, s * 74, 1.3), 0.012, BRIGHT);
    p.piston(at(s * 52, 1.236, 0.02), at(s * 68, 1.384, 0.02), 0.0105, FRAME, BRIGHT);
    // The taper drawn in light, from under the arm in to the belly.
    seam(p, at, [s * 68, 1.314], [s * 45, 1.272], 0.0145, 0.0026, 8);
    seam(p, at, [s * 17, 1.224], [s * 5, 1.206], 0.0145, 0.0026, 5);
  }
  slabOn(p, at, [-40, 40], [1.508, 1.462], 0.029, DARK, out, { thick: 0.014, nu: 14, nv: 2 });
  for (const a of [-31, -16, 16, 31]) p.bolt(at(a, 1.485, 0.0295), out1(at, a, 1.485), 0.009, BRIGHT);
  // The plant's window: a deep slot down the prow, lit from inside.
  const f = frame(at(0, 1.388, 0.034), [0, 0.02, 1]);
  p.prism([[-0.03, -0.062], [0.03, -0.062], [0.04, -0.03], [0.04, 0.05], [0.026, 0.066], [-0.026, 0.066], [-0.04, 0.05], [-0.04, -0.03]], 0.034, 0.01, f, FRAME, EDGE);
  p.box({ ...f, o: place(f, [0, 0, 0.0155]) }, [0.02, 0.05, 0.003], 0.004, VOID);
  for (let i = 0; i < 5; i++) {
    const y = 0.036 - i * 0.018;
    p.line([place(f, [-0.0165, y, 0.0192]), place(f, [0.0165, y, 0.0192])], () => f.z, 0.0036, 0);
    p.box({ ...f, o: place(f, [0, y - 0.0088, 0.0205]) }, [0.0195, 0.0024, 0.0024], 0.001, EDGE);
  }
}

function backplate(p: Piece): void {
  const out: V3 = [0, 1.33, -2];
  const reach = (v: number) => lerp(54, 90, smooth(v / 0.42));
  const at: At = (a, y, l) => trunk(180 + a, y, l);
  p.sheet((u, v) => { const a = lerp(1, -1, u) * reach(v); return at(a, lerp(1.53, 1.186 + 0.07 * smooth(Math.abs(a) / 86), v), 0.012); }, 20, 10, SLATE, out, { ...plate, inset: 0.025 });
  // The power plant: a finned block with a stack either side, breathing.
  const g = frame([0, 1.375, -0.268], [0, 0.04, -1]);
  p.prism([[-0.09, -0.12], [0.09, -0.12], [0.118, -0.08], [0.118, 0.082], [0.082, 0.116], [-0.082, 0.116], [-0.118, 0.082], [-0.118, -0.08]], 0.09, 0.018, g, DARK, EDGE);
  for (let i = 0; i < 8; i++) p.box({ ...g, o: place(g, [0, 0.078 - i * 0.0225, 0.05]) }, [0.062, 0.0052, 0.013], 0.003, FRAME, EDGE);
  for (let i = 0; i < 7; i++) p.line([place(g, [-0.05, 0.0668 - i * 0.0225, 0.0455]), place(g, [0.05, 0.0668 - i * 0.0225, 0.0455])], () => g.z, 0.0022, 0.0004);
  for (const s of [1, -1] as const) {
    const n = frame(place(g, [s * 0.112, 0.05, 0.014]), norm([s * 0.2, 0.9, -0.4]), [0, 0, 1]);
    p.lathe(n, [[0.027, -0.12], [0.032, -0.09], [0.032, 0.048], [0.039, 0.062], [0.039, 0.094], [0.03, 0.094], [0.027, 0.05]], 10, k => (k > 4 ? VOID : k > 2 ? EDGE : FRAME));
    for (let i = 0; i < 3; i++) p.tube(Array.from({ length: 13 }, (_, k) => place(n, [Math.cos((k / 12) * Math.PI * 2) * 0.034, Math.sin((k / 12) * Math.PI * 2) * 0.034, -0.07 + i * 0.036])), 0.0046, EDGE, 5);
    p.hose([place(g, [s * 0.09, -0.08, 0.02]), [s * 0.165, 1.25, -0.25], [s * 0.196, 1.21, -0.15]], 0.0155, CABLE, 12);
    // The bridge over each shoulder to the breastplate.
    const path = curve([[s * 0.138, 1.5, -0.162], [s * 0.144, 1.572, -0.09], [s * 0.144, 1.594, 0], [s * 0.142, 1.568, 0.092], [s * 0.135, 1.504, 0.17]], 3);
    const m = path.length - 1;
    p.sheet((u, v) => {
      const t = v * m, i = Math.min(m - 1, Math.floor(t));
      const c = mix(path[i]!, path[i + 1]!, t - i);
      return [c[0] + (u - 0.5) * 0.08, c[1] + 0.01 - (Math.abs(u - 0.5) > 0.3 ? 0.01 : 0), c[2]];
    }, 4, 8, DARK, [s * 0.14, 3, 0], { ...plate, thick: 0.012 });
    p.box(frame([s * 0.136, 1.506, 0.186], [0, 0.34, 1]), [0.03, 0.018, 0.011], 0.007, FRAME, EDGE);
    p.bolt([s * 0.136, 1.51, 0.198], [0, 0.34, 1], 0.0085, BRIGHT);
  }
}

function plackart(p: Piece): void {
  // The belly: four narrow lapped bands, each dipping to a point ahead, so every line on him runs in and down to the belt.
  const at: At = (a, y, l) => trunk(a, y, l, 0.03);
  const dip = (a: number) => 0.034 * Math.max(0, 1 - Math.abs(a) / 70);
  for (let k = 3; k >= 0; k--) {
    const y1 = 1.262 - k * 0.05, y0 = y1 - 0.07;
    p.sheet((u, v) => { const a = lerp(-94, 94, u); return at(a, lerp(y1, y0, v) - dip(a), 0.019 - k * 0.002 + v * 0.005); }, 24, 3, k % 2 ? DARK : SLATE, [0, 1.12, 2], { ...plate, inset: 0.05 });
    p.sheet((u, v) => trunk(180 + lerp(94, -94, u), lerp(y1, y0, v), 0.016 - k * 0.002 + v * 0.004), 16, 2, k % 2 ? DARK : SLATE, [0, 1.12, -2], { ...plate, inset: 0.06 });
  }
  for (const s of [1, -1]) {
    // The rams that carry his trunk, from the hip out to the ribs.
    p.piston(at(s * 54, 1.06, 0.032), at(s * 72, 1.232, 0.022), 0.0125, FRAME, BRIGHT);
    p.piston(trunk(180 - s * 48, 1.06, 0.03), trunk(180 - s * 62, 1.23, 0.022), 0.0125, FRAME, BRIGHT);
  }
  // The hip ring, and the lock on it.
  p.tube(Array.from({ length: 41 }, (_, i) => trunk((i / 40) * 360, 1.036, 0.026, 0.02)), 0.0175, FRAME, 4, 1.1, [0, 1, 0]);
  const b = frame(trunk(0, 1.036, 0.05, 0.02), [0, 0, 1]);
  p.prism([[-0.056, 0.022], [-0.036, 0.036], [0.036, 0.036], [0.056, 0.022], [0.026, -0.044], [-0.026, -0.044]], 0.03, 0.01, b, DARK, EDGE);
  p.line([place(b, [-0.026, 0.008, 0.0152]), place(b, [0.026, 0.008, 0.0152])], () => b.z, 0.0036);
}

function faulds(p: Piece): void {
  for (let k = 2; k >= 0; k--) {
    const y0 = 1.05 - k * 0.05, flare = k * 0.011;
    for (const half of [0, 180]) {
      p.sheet((u, v) => {
        const a = half + lerp(-95, 95, u);
        return add(trunk(a, 1.02, 0.018 + flare + v * 0.013, half ? 0 : 0.018), [0, lerp(y0, y0 - 0.066, v) - 1.02, 0]);
      }, 18, 2, k % 2 ? DARK : SLATE, half ? [0, 0.95, -2] : [0, 0.95, 2], { ...plate, thick: 0.012, inset: 0.07 });
    }
    for (const a of [-70, 70, 180]) p.bolt(add(trunk(a, 1.02, 0.026 + flare, 0.014), [0, y0 - 1.04, 0]), [Math.sin(a * RAD), 0, Math.cos(a * RAD)], 0.0082, EDGE);
  }
  // A long centre plate, narrowing: it carries the taper on down past the belt.
  const f = frame([0, 0.872, 0.214], [0, 0.12, 1]);
  p.prism([[-0.05, 0.085], [0.05, 0.085], [0.054, 0.03], [0.026, -0.12], [-0.026, -0.12], [-0.054, 0.03]], 0.028, 0.01, f, DARK, EDGE);
  for (const x of [-0.018, 0, 0.018]) p.line([place(f, [x, 0.044, 0.0142]), place(f, [x * 0.7, -0.08, 0.0142])], () => f.z, 0.0021);
}

function tasset(p: Piece, s: 1 | -1): void {
  const f = frame([s * 0.142, 0.9, 0.118], [s * 0.5, 0.06, 0.86]);
  const at: At = (x, v, l) => {
    const w = track([[0, 0.088], [0.4, 0.1], [1, 0.06]], v);
    return place(f, [x * w, 0.02 - v * 0.3, l + 0.042 * Math.min(1, (1 - Math.abs(x)) * 1.9) + v * 0.004]);
  };
  const out = place(f, [0, -0.1, 2]);
  p.sheet((u, v) => at(lerp(-1, 1, u), v, 0), 8, 7, SLATE, out, { ...plate, inset: 0.05 });
  slabOn(p, at, [-0.66, 0.66], [0.13, 0.64], 0.013, DARK, out, { thick: 0.013, bolts: true, nu: 6 });
  seam(p, at, [-0.42, 0.79], [0.42, 0.79], 0.001);
  for (const x of [-0.5, 0.5]) p.box(frame(at(x, -0.02, 0.004), f.z), [0.015, 0.026, 0.01], 0.005, FRAME, EDGE);
}

/** Down his arm, out from it, and forward. */
function limb(a: V3, b: V3, s: number): { d: V3; n: V3; z: V3; at: (t: number, ang: number, r: number) => V3 } {
  const d = norm(sub(b, a));
  const n = norm(mul(cross([0, 0, 1], d), s));
  const z0 = norm(cross(d, n));
  const z = dot(z0, [0, 0, 1]) < 0 ? mul(z0, -1) : z0;
  return { d, n, z, at: (t, ang, r) => add(mix(a, b, t), add(mul(n, Math.cos(ang * RAD) * r), mul(z, Math.sin(ang * RAD) * r))) };
}
/** A round section squared off: how much further out its corners are. */
const square = (ang: number, k = 3): number => Math.pow(Math.pow(Math.abs(Math.sin(ang * RAD)), k) + Math.pow(Math.abs(Math.cos(ang * RAD)), k), -1 / k) * 0.95;

/** A powered joint: an eight-sided housing with a ring of light round its axle. */
function rotor(p: Piece, c: V3, n: V3, r: number): void {
  const f = frame(c, n, Math.abs(norm(n)[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]);
  p.lathe(f, [[r * 0.94, -r * 0.3], [r, 0], [r * 0.9, r * 0.24], [r * 0.62, r * 0.24], [r * 0.58, r * 0.1], [r * 0.34, r * 0.1], [r * 0.32, r * 0.3], [r * 0.2, r * 0.34]], 8, k => (k === 3 || k === 4 ? VOID : k > 4 ? BRIGHT : k === 2 ? EDGE : SLATE));
  p.line(Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return place(f, [Math.cos(a) * r * 0.47, Math.sin(a) * r * 0.47, r * 0.11]); }), () => f.z, r * 0.052, 0);
}

function pauldron(p: Piece, s: 1 | -1): void {
  const U = J[s > 0 ? B.upperArmL : B.upperArmR]!;
  const big = s > 0;
  // The line of the shoulder seen from the front, in straight runs from beside the neck to the arm; the plate arches over it.
  const spine = ([[-0.104, 0.074], [-0.046, 0.142], [0.09, 0.156], [0.182, 0.08], [0.192, -0.05]] as V2[]).map(([x, y]): V3 => [s * x, y, 0]);
  const n = spine.length - 1;
  const at: At = (x, v, l) => {
    const t = clamp01(v) * n, i = Math.min(n - 1, Math.floor(t));
    const c = mix(spine[i]!, spine[i + 1]!, t - i);
    const d = norm(sub(spine[i + 1]!, spine[i]!));
    const nrm: V3 = [d[1] * -s, d[0] * s, 0];
    const deep = track([[0, 0.116], [0.3, 0.158], [0.7, 0.164], [1, 0.142]], v) * (big ? 1.08 : 1);
    const k = Math.abs(x), drop = Math.max(0, k - 0.56) / 0.44;
    return add(U, add(add(c, mul(nrm, l - deep * 0.52 * drop)), [0, 0, Math.sign(x) * Math.min(1, k * 1.16) * (deep + l * k)]));
  };
  const out = add(U, [s * 1.2, 1.6, 0]);
  for (let k = 2; k >= 0; k--) {
    const l = limb(U, J[s > 0 ? B.foreArmL : B.foreArmR]!, s);
    p.sheet((u, v) => { const a = lerp(-108, 108, u); return l.at(0.12 + k * 0.165 + v * 0.23, a, (0.154 - k * 0.013 + v * 0.009) * square(a)); }, 16, 2, k % 2 ? SLATE : DARK, add(U, mul(l.n, 2)), { ...plate, thick: 0.011, inset: 0.07 });
  }
  p.sheet((u, v) => at(lerp(-1, 1, u), v, 0.012), 14, 12, SLATE, out, { ...plate, thick: 0.017, inset: 0.04 });
  slabOn(p, at, [-0.62, 0.62], [0.27, 0.7], 0.03, big ? DARK : SLATE, out, { thick: 0.019, bolts: true, nu: 8, nv: 5 });
  slabOn(p, at, [-0.66, 0.66], [0.77, 0.985], 0.026, DARK, out, { thick: 0.014, nu: 8, nv: 2 });
  seam(p, at, [-0.5, 0.735], [0.5, 0.735], 0.013, 0.0032);
  if (big) {
    // The blast wall: it stands beside his neck on the side he leads with.
    const wall = (u: number, v: number): V3 => {
      const x = lerp(-1, 1, u), k = Math.abs(x), turn = Math.max(0, k - 0.45) / 0.55;
      return add(U, [-0.056 - turn * 0.034 + (1 - v) * 0.024, 0.098 + (1 - v) * (0.178 - 0.05 * turn), x * 0.158]);
    };
    p.sheet(wall, 10, 5, SLATE, add(U, [1, 0.2, 0]), { ...plate, thick: 0.016, inner: DARK, inset: 0.05 });
    p.sheet((u, v) => add(wall(lerp(0.2, 0.8, u), lerp(0.22, 0.86, v)), [0.013, 0, 0]), 6, 3, DARK, add(U, [1, 0.2, 0]), { ...plate, thick: 0.012, inset: 0.07 });
    p.line(Array.from({ length: 7 }, (_, i) => add(wall(lerp(0.26, 0.74, i / 6), 0.11), [0.001, 0, 0])), () => [1, 0.15, 0], 0.003);
  } else {
    // The other side carries a ram plate: that shoulder is for hitting things.
    const c = at(0, 0.62, 0.05), d = norm(sub(at(0, 0.62, 1), at(0, 0.62, 0)));
    p.box(frame(c, d, [0, 0, 1]), [0.074, 0.052, 0.018], 0.012, FRAME, BRIGHT);
    for (const z of [-0.044, 0, 0.044]) for (const y of [-0.022, 0.022]) { const f = frame(c, d, [0, 0, 1]); p.lathe({ ...f, o: place(f, [z, y, 0.016]) }, [[0.015, 0], [0.0155, 0.006], [0.0095, 0.021], [0.004, 0.022]], 6, BRIGHT); }
  }
}

function rerebrace(p: Piece, s: 1 | -1): void {
  const U = J[s > 0 ? B.upperArmL : B.upperArmR]!, F = J[s > 0 ? B.foreArmL : B.foreArmR]!;
  const l = limb(U, F, s);
  const out = add(mix(U, F, 0.6), mul(l.n, 2));
  p.sheet((u, v) => { const a = lerp(-168, 168, u); return l.at(lerp(0.34, 0.88, v), a, lerp(0.108, 0.098, v) * square(a)); }, 20, 3, FRAME, out, { ...plate, thick: 0.01 });
  for (const a of [78, -78]) p.piston(l.at(0.38, a, 0.108), l.at(0.98, a, 0.1), 0.0125, SLATE, BRIGHT);
  for (const a of [152, -152]) p.piston(l.at(0.38, a, 0.106), l.at(0.98, a, 0.096), 0.0105, SLATE, BRIGHT);
}

function couter(p: Piece, s: 1 | -1): void {
  const F = J[s > 0 ? B.foreArmL : B.foreArmR]!, W = J[s > 0 ? B.handL : B.handR]!;
  const l = limb(F, W, s);
  const c = add(F, [s * 0.004, 0.004, -0.012]);
  const back: V3 = norm(add(mul(l.n, 0.35), [0, 0, -1]));
  const side = norm(cross(l.d, back));
  p.sheet((u, v) => {
    const a = lerp(-118, 118, u), e = lerp(64, -64, v) * RAD, r = 0.092 * square(a, 2.6);
    return add(c, add(add(mul(back, Math.cos(e) * Math.cos(a * RAD) * r * 1.14), mul(side, Math.cos(e) * Math.sin(a * RAD) * r)), mul(l.d, -Math.sin(e) * 0.084)));
  }, 12, 6, DARK, add(c, mul(back, 1.8)), { ...plate, thick: 0.012 });
  rotor(p, add(c, mul(l.n, 0.098)), l.n, 0.066);
  rotor(p, add(c, mul(l.n, -0.09)), mul(l.n, -1), 0.05);
}

function vambrace(p: Piece, s: 1 | -1): void {
  const F = J[s > 0 ? B.foreArmL : B.foreArmR]!, W = J[s > 0 ? B.handL : B.handR]!;
  const l = limb(F, W, s);
  const out = add(mix(F, W, 0.5), mul(l.n, 2));
  const r = (t: number) => track([[0.2, 0.09], [0.42, 0.095], [0.9, 0.072]], t);
  const at: At = (a, t, k) => l.at(t, a, (r(t) + k) * square(a));
  p.sheet((u, v) => at(lerp(-172, 172, u), lerp(0.25, 0.9, v), 0), 24, 6, SLATE, out, { ...plate, thick: 0.012 });
  slabOn(p, at, [-46, 46], [0.3, 0.86], 0.016, DARK, out, { thick: 0.016, bolts: true, nu: 6, nv: 4 });
  seam(p, at, [0, 0.38], [0, 0.78], 0.0165, 0.0032, 4);
  p.piston(at(104, 0.32, 0.01), at(104, 0.84, 0.012), 0.0105, FRAME, BRIGHT);
}

function gauntlet(p: Piece, s: 1 | -1): void {
  const F = J[s > 0 ? B.foreArmL : B.foreArmR]!, W = J[s > 0 ? B.handL : B.handR]!;
  const l = limb(F, W, s);
  const long = Math.hypot(...sub(W, F));
  p.sheet((u, v) => { const a = lerp(-172, 172, u); return l.at(1 + lerp(-0.092, 0.024, v) / long, a, track([[0, 0.092], [0.6, 0.074], [1, 0.06]], v) * square(a)); }, 22, 4, SLATE, add(W, mul(l.n, 2)), { ...plate, thick: 0.011 });
  const back = (u: number, v: number, lift: number): V3 => add(add(W, mul(l.d, lerp(0.004, 0.116, v))), add(mul(l.z, (u - 0.5) * 0.12), mul(l.n, 0.047 + lift - (Math.abs(u - 0.5) > 0.3 ? 0.011 : 0) - Math.max(0, v - 0.75) * 0.05)));
  for (let k = 2; k >= 0; k--) p.sheet((u, v) => back(u, k * 0.3 + v * 0.42, 0.004 + v * 0.006), 6, 1, k % 2 ? DARK : SLATE, add(W, mul(l.n, 2)), { ...plate, thick: 0.01, inset: 0.1 });
  // The knuckles: four blocks to break a man's guard with.
  for (let i = 0; i < 4; i++) p.box(frame(back(0.13 + i * 0.247, 0.95, 0.012), add(mul(l.n, 0.85), mul(l.d, 0.4)), l.d), [0.0112, 0.0135, 0.0085], 0.004, EDGE, BRIGHT);
}

function cuisse(p: Piece, s: 1 | -1): void {
  const x = J[B.thighL]![0] * s;
  const at: At = (a, v, l) => {
    const r = (lerp(0.13, 0.11, smooth(v)) + l) * square(a);
    return [x + Math.sin((a + s * 12) * RAD) * r, lerp(0.868, 0.545, v), Math.cos((a + s * 12) * RAD) * r + 0.004];
  };
  const out: V3 = [x + s * 0.3, 0.7, 1.5];
  p.sheet((u, v) => at(lerp(-140, 140, u), v, 0), 24, 7, SLATE, out, plate);
  slabOn(p, at, [-44, 44], [0.08, 0.66], 0.016, DARK, out, { thick: 0.017, bolts: true, cut: 0.12, nu: 7, nv: 4 });
  slabOn(p, (a, v, l) => at(a * s, v, l), [62, 116], [0.12, 0.8], 0.012, SLATE, [x + s * 2, 0.7, 0.2], { thick: 0.013, bolts: true, nu: 5, nv: 4 });
  seam(p, at, [-26, 0.8], [26, 0.8], 0.001, 0.003);
}

function poleyn(p: Piece, s: 1 | -1): void {
  const x = J[B.shinL]![0] * s, y = J[B.shinL]![1];
  const out: V3 = [x, y, 1.5];
  for (const [y0, y1] of [[0.108, 0.056], [-0.056, -0.108]] as const) {
    p.sheet((u, v) => { const a = lerp(-104, 104, u), r = 0.112 * square(a); return [x + Math.sin(a * RAD) * r, y + 0.01 + lerp(y0, y1, v), Math.cos(a * RAD) * r + 0.004]; }, 14, 1, FRAME, out, { ...plate, thick: 0.01, inset: 0.09 });
  }
  // The cap: a chiselled block, not a cup.
  p.sheet((u, v) => {
    const a = lerp(-100, 100, u), e = lerp(1, -1, v), k = Math.max(0, 1 - Math.abs(a) / 62);
    const r = (0.115 + 0.026 * k * (1 - e * e * 0.7)) * square(a);
    return [x + Math.sin(a * RAD) * r * (1 - 0.1 * e * e), y + 0.014 + e * (0.082 + 0.024 * k), Math.cos(a * RAD) * r * (1 - 0.2 * e * e) + 0.008];
  }, 12, 5, SLATE, out, { ...plate, thick: 0.015, inset: 0.05 });
  const f = frame([x, y + 0.014, 0.157], [0, 0, 1]);
  p.prism([[-0.03, 0.034], [0.03, 0.034], [0.036, 0], [0.018, -0.038], [-0.018, -0.038], [-0.036, 0]], 0.016, 0.006, f, DARK, EDGE);
  p.line([place(f, [-0.016, 0.008, 0.0084]), place(f, [0.016, 0.008, 0.0084])], () => f.z, 0.003, 0);
  rotor(p, [x + s * 0.12, y + 0.012, 0.006], [s, 0, 0], 0.066);
  rotor(p, [x - s * 0.106, y + 0.012, 0.006], [-s, 0, 0], 0.04);
}

function greave(p: Piece, s: 1 | -1): void {
  const x = J[B.shinL]![0] * s;
  const at: At = (a, v, l) => {
    const calf = Math.max(0, -Math.cos(a * RAD)) * 0.018 * Math.sin(Math.min(1, v * 1.7) * Math.PI);
    const r = (track([[0, 0.106], [0.35, 0.106], [0.85, 0.08], [1, 0.09]], v) + calf + l) * square(a);
    return [x + Math.sin(a * RAD) * r, lerp(0.415, 0.075, v), Math.cos(a * RAD) * r - 0.004];
  };
  const out: V3 = [x, 0.25, 1.5];
  p.sheet((u, v) => at(lerp(-174, 174, u), v, 0), 26, 8, SLATE, out, plate);
  // A shin prow bolted over it, a side plate each way, a ram up the calf.
  p.sheet((u, v) => { const a = lerp(-46, 46, u); return at(a, lerp(0.05, 0.92, v), 0.014 + 0.02 * Math.max(0, 1 - Math.abs(a) / 34)); }, 7, 5, DARK, out, { ...plate, thick: 0.016, inset: 0.06 });
  seam(p, at, [0, 0.26], [0, 0.74], 0.0345, 0.0032, 5);
  for (const q of [1, -1]) {
    slabOn(p, (a, v, l) => at(a * q, v, l), [66, 118], [0.12, 0.6], 0.011, SLATE, [x + q * 2, 0.25, 0.1], { thick: 0.012, bolts: true, nu: 5, nv: 3 });
    p.piston(at(q * 152, 0.1, 0.012), at(q * 156, 0.88, 0.012), 0.0115, FRAME, BRIGHT);
  }
}

function sabaton(p: Piece, s: 1 | -1): void {
  const x = J[s > 0 ? B.footL : B.footR]![0] + s * 0.004;
  const n = 4;
  for (let k = n - 1; k >= 0; k--) {
    const z0 = 0.008 + k * 0.048, last = k === n - 1;
    p.sheet((u, v) => {
      const z = z0 + v * (last ? 0.07 : 0.066), t = clamp01((z - 0.01) / 0.22);
      const a = lerp(-90, 90, u), q = square(a, 3.2);
      const w = track([[0, 0.076], [0.45, 0.084], [0.85, 0.08], [1, 0.066]], t), h = track([[0, 0.12], [0.4, 0.092], [0.8, 0.07], [1, 0.048]], t) + v * 0.006;
      return [x + Math.sin(a * RAD) * w * q, 0.006 + Math.cos(a * RAD) * h * q, z];
    }, 9, last ? 3 : 1, k % 2 ? DARK : SLATE, [x, 1.5, 0.1], { ...plate, thick: 0.011, inset: 0.08 });
  }
  p.sheet((u, v) => { const a = lerp(-104, 104, u), q = square(a); return [x + Math.sin((180 + a) * RAD) * 0.074 * q, lerp(0.12, 0.006, v), Math.cos((180 + a) * RAD) * 0.088 * q - 0.006]; }, 12, 3, SLATE, [x, 0.05, -1.5], { ...plate, thick: 0.011 });
  p.box(frame([x, 0.012, 0.05], [0, -1, 0], [0, 0, 1]), [0.084, 0.168, 0.012], 0.014, LINING);
  rotor(p, [x + s * 0.078, 0.082, -0.012], [s, 0, 0], 0.03);
}

/** Round the helm: a blunt prow ahead, square at the temples. */
const helmAt = (a: number, y: number, l: number): V3 => {
  const s = Math.sin(a * RAD), c = Math.cos(a * RAD);
  const rx = track([[-0.075, 0.094], [-0.03, 0.115], [0.06, 0.123], [0.16, 0.119], [0.215, 0.102], [0.248, 0.07]], y);
  const rz = track([[-0.075, 0.12], [-0.03, 0.142], [0.06, 0.148], [0.16, 0.144], [0.215, 0.124], [0.248, 0.084]], y);
  const q = Math.pow(Math.pow(Math.abs(s), 3.4) + Math.pow(Math.abs(c), 3.4), -1 / 3.4);
  const prow = c > 0 ? Math.max(0, 1 - Math.abs(a) / 42) * track([[-0.075, 0.044], [0.0, 0.05], [0.1, 0.034], [0.2, 0.014], [0.248, 0]], y) : 0;
  return H(s * q * (rx * 0.97 + l), y, c * q * (rz * 0.96 + l) + prow - 0.008);
};

function helm(p: Piece): void {
  const n = 60;
  const ys = [-0.075, -0.05, -0.02, 0.02, 0.06, 0.079, 0.101, 0.13, 0.165, 0.2, 0.228, 0.248];
  const deg = (i: number) => (i / n) * 360 - 180;
  const inSlit = (k: number, a: number) => ys[k]! >= 0.078 && (ys[k + 1] ?? 9) <= 0.102 && Math.abs(a) < 72;
  p.loft(ys.map(y => Array.from({ length: n }, (_, i) => helmAt(deg(i), y, 0))), (k, i) => (inSlit(k, deg(i + 0.5)) ? VOID : ys[k]! >= 0.165 ? DARK : SLATE), { caps: true });
  const out = H(0, 0.05, 2);
  const at: At = (a, y, l) => helmAt(a, y, l);
  // The faceplate: jaw and brow in separate slabs that meet at the prow, with only the slit between them.
  for (const s of [1, -1]) {
    p.sheet((u, v) => helmAt(s * lerp(1.2, 80, u), lerp(0.076, -0.084 + 0.036 * u, v), 0.014), 12, 6, SLATE, out, { ...plate, thick: 0.016, inset: 0.045 });
    p.sheet((u, v) => helmAt(s * lerp(1.2, 86, u), lerp(0.178 - 0.012 * u, 0.1035, v), 0.016), 12, 4, SLATE, out, { ...plate, thick: 0.018, inset: 0.05 });
    // Cheek armour over the jaw, slotted.
    p.sheet((u, v) => helmAt(s * lerp(36, 88, u), lerp(0.058 - 0.008 * u, -0.05 + 0.02 * u, v), 0.026), 7, 3, DARK, out, { ...plate, thick: 0.013, inset: 0.07 });
    for (let i = 0; i < 4; i++) {
      const y = 0.036 - i * 0.021, c = helmAt(s * 19, y, 0.0146), d = out1(at, s * 19, y);
      const f = frame(c, d);
      p.box({ ...f, o: place(f, [0, 0, -0.0005]) }, [0.0195 - i * 0.0022, 0.0045, 0.0014], 0.0012, VOID);
    }
    p.bolt(helmAt(s * 78, 0.142, 0.017), out1(at, s * 78, 0.142), 0.0092, BRIGHT);
    p.bolt(helmAt(s * 44, 0.044, 0.0265), out1(at, s * 44, 0.044), 0.0062, BRIGHT);
    p.bolt(helmAt(s * 80, 0.03, 0.0265), out1(at, s * 80, 0.03), 0.0062, BRIGHT);
    // Ear housings, with the hose that keeps him cool.
    rotor(p, helmAt(s * 100, 0.062, 0.01), [s, 0, -0.12], 0.044);
    p.hose([helmAt(s * 120, 0.03, 0.012), H(s * 0.132, -0.05, -0.105), H(s * 0.115, -0.13, -0.125)], 0.0105, CABLE, 9);
  }
  p.sheet((u, v) => helmAt(lerp(-6, 6, u), lerp(0.182, 0.1035, v), 0.0225), 3, 4, DARK, out, { ...plate, thick: 0.014, inset: 0.09 });
  p.sheet((u, v) => helmAt(lerp(-6, 6, u), lerp(0.076, -0.09, v), 0.0205), 3, 6, DARK, out, { ...plate, thick: 0.014, inset: 0.06 });
  // The ring of fins where a crown would be: iron, blunt, hot at the roots.
  const base = 0.186;
  p.tube(Array.from({ length: 49 }, (_, k) => helmAt((k / 48) * 360 - 180, base, 0.008)), 0.0135, FRAME, 4, 1, [0, 1, 0]);
  for (let i = 0; i < 9; i++) {
    const a = (i - 4) * 38, tall = lerp(0.062, 0.122, Math.pow(Math.cos((a / 2) * RAD), 2)) * (i % 2 ? 0.8 : 1);
    const c = helmAt(a, base, 0.01), o = norm([Math.sin(a * RAD), 0, Math.cos(a * RAD)]);
    const up = norm(add([0, 1, 0], mul(o, 0.16))), x = norm(cross(up, o));
    const f: Frame = { o: c, x, y: up, z: cross(x, up) };
    p.prism([[-0.0185, -0.004], [0.0185, -0.004], [0.0165, tall * 0.6], [0.0045, tall], [-0.0045, tall], [-0.0165, tall * 0.6]], 0.0125, 0.0042, f, i % 2 ? DARK : SLATE, BRIGHT);
    p.line([place(f, [0, 0.014, 0.0063]), place(f, [0, tall * 0.5, 0.0063])], () => f.z, 0.0023, 0.0005);
  }
  // What looks out: one unbroken bar of cold light, brightest at the prow.
  for (let i = 0; i < 24; i++) {
    const a0 = lerp(-60, 60, i / 24), a1 = lerp(-60, 60, (i + 1) / 24);
    const h = (a: number) => 0.0018 + 0.0048 * Math.max(0, 1 - Math.abs(a) / 60);
    const q = [helmAt(a0, 0.0898 - h(a0), 0.003), helmAt(a1, 0.0898 - h(a1), 0.003), helmAt(a1, 0.0898 + h(a1), 0.003), helmAt(a0, 0.0898 + h(a0), 0.003)] as const;
    p.glowQuad(q[0], q[1], q[2], q[3]);
    p.glowQuad(q[3], q[2], q[1], q[0]);
  }
}

function bevor(p: Piece): void {
  const N = J[B.neck]!;
  const at: At = (a, v, l) => {
    const y = lerp(0.112 + 0.022 * Math.max(0, 1 - Math.abs(a) / 60), -0.062, v);
    const r = (track([[0, 0.134], [0.45, 0.134], [1, 0.168]], v) + l) * square(a);
    return add(N, [Math.sin(a * RAD) * r, y, Math.cos(a * RAD) * (r + 0.012) + 0.05 * Math.max(0, 1 - Math.abs(a) / 40) - 0.004]);
  };
  p.sheet((u, v) => at(180 + lerp(-62, 62, u), lerp(0.3, 1, v), 0), 10, 4, DARK, add(N, [0, 0, -2]), plate);
  for (const [k, v0, v1] of [[2, 0.62, 1], [1, 0.3, 0.72], [0, 0, 0.42]] as const) {
    p.sheet((u, v) => at(lerp(-122, 122, u), lerp(v0, v1, v), 0.004 + (2 - k) * 0.006 + v * 0.005), 24, 2, k === 1 ? DARK : SLATE, add(N, [0, 0, 2]), { ...plate, thick: 0.012, inset: 0.06 });
  }
  for (const s of [1, -1]) seam(p, at, [s * 26, 0.56], [s * 70, 0.56], 0.0155);
}

const BUILD: Record<IncumbentSlot, (p: Piece) => void> = {
  helm, bevor, breast, backplate, plackart, faulds,
  tassetL: p => tasset(p, 1), tassetR: p => tasset(p, -1),
  pauldronL: p => pauldron(p, 1), pauldronR: p => pauldron(p, -1),
  rerebraceL: p => rerebrace(p, 1), rerebraceR: p => rerebrace(p, -1),
  couterL: p => couter(p, 1), couterR: p => couter(p, -1),
  vambraceL: p => vambrace(p, 1), vambraceR: p => vambrace(p, -1),
  gauntletL: p => gauntlet(p, 1), gauntletR: p => gauntlet(p, -1),
  cuisseL: p => cuisse(p, 1), cuisseR: p => cuisse(p, -1),
  poleynL: p => poleyn(p, 1), poleynR: p => poleyn(p, -1),
  greaveL: p => greave(p, 1), greaveR: p => greave(p, -1),
  sabatonL: p => sabaton(p, 1), sabatonR: p => sabaton(p, -1),
};

export function knightPiece(slot: IncumbentSlot): Piece {
  const p = new Piece();
  BUILD[slot](p);
  return p;
}

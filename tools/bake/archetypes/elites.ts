/**
 * The Elite Troops: the eleven cybernetic bodies of Endless Humans Overtime (docs/notes/elite-looks.md).
 *
 * One kit, worn eleven ways. A ribbed black knit under angular black slab plate with gunmetal frames; red eyes, inset
 * lights and blocks of role paint; implants, tubes and hardware bolted through ruined skin. Each role is told apart by its
 * outline first (shoulders, back, head, legs, what it carries), and each head is its own ruin.
 *
 * The role sculpt goes into two fields. The inner body gets skin weights, wound surfaces and caps.
 * The outer field is split into closed rigid pieces by eliteShell.ts. Helmets remain separate props.
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import { cyborg } from './cyborg';
import { shells, markShell } from '../eliteShell';
import { type Mat, Model } from '../model';
import {
  add, at, blend, capsule, cone, cut, cyl, ellipsoid, frameE, frameY, frameZ, frustum, inter, mix, norm, rbox, scale, sphere,
  spline, sub, torus, tube, type Shape, type V3,
} from '../sdf';
import { humanHead } from '../parts/body';
import { groove, headP, hood, padOn } from '../parts/gear';
import { darkSteel, leather, rubber, steel } from '../parts/materials';
import { standardSockets } from '../parts/sockets';
import { B, type Side, type Sk } from '../parts/skeleton';
import {
  band, bared, clearance, ownSide, bloodLine, bloodOn, brass, buckle, cable, carbon, cbox, fluid, gunmetal, inset, knit, lensGlass, ngon, piston, plateBox,
  hitOn, port, prism, raw, redGlow, ruin, sides, slab, slabOn, stitches, strapMat, stud, tankPaint, thread, tooth, webbing,
} from '../parts/elite';
import { clothedBody } from './soldiers';

// ---------------------------------------------------------------------------------------------------------------------
// The shared base
// ---------------------------------------------------------------------------------------------------------------------

class ShellModel extends Model {
  constructor(readonly inner: Model) { super(); }
}

interface Base {
  inner: Model;
  body: Shape;
  under: Shape;
  sockets: Record<string, Socket>;
  /** Half the shoulder width over a standard man's, and the torso's depth factor. */
  W: number;
  /** Front and back of the clothed torso at a height (and sideways position). */
  front(y: number, x?: number): number;
  back(y: number, x?: number): number;
}

function base(m: ShellModel, sk: Sk, mass: number, o: { handsL?: 'grip' | 'open'; blood?: number } = {}): Base {
  const { inner } = m;
  const { body, sockets } = clothedBody(inner, sk, {
    suit: knit(o.blood ?? 0.14), mass, folds: 0.45, glove: leather(0x0e0e11), bootMat: leather(0x0b0b0e), handsL: o.handsL ?? 'grip',
  });
  // The stock boot has a steel toe. Here the toe cap belongs to the removable sabaton.
  for (const s of sides) inner.paint(ellipsoid(sk.p(sk.legBones(s).foot, 0, -0.015, 0.16), [0.08, 0.08, 0.07]), leather(0x16151a));
  const under = inner.snapshot();
  const W = sk.pos[B.upperArmL]![0] / 0.2;
  const b: Base = {
    inner, body, under, sockets, W,
    front: (y, x = 0) => hitOn(under, [x, y, 0.5], [0, 0, -1])[2],
    back: (y, x = 0) => hitOn(under, [x, y, -0.5], [0, 0, 1])[2],
  };
  cyborg(inner, sk, b, mass);
  underCarrier(inner, b);
  return b;
}

/** The belt, its buckle block and pouches round the hips, and the slab skirt: a groin plate and a tasset on each hip. */
function belt(m: Model, b: Base, o: { y?: number; pouches?: number; width?: number; tassets?: boolean } = {}): void {
  const y = o.y ?? 1.015;
  const W = b.W;
  const zf = b.front(y), zb = b.back(y);
  m.add(padOn(b.under, 0.026, rbox([0, y, 0], [0.255 * W, 0.04, 0.3], 0.002), 0.003), strapMat(), B.hips);
  m.add(plateBox([0, y, zf + 0.034], [0.06, 0.042, 0.016], [0, 0, 0], 0.012), gunmetal(0.2), B.hips, { rigid: true });
  inset(m, [0, y, zf + 0.051], [1, 0, 0], [0, 0, 1], 0.054, 0.007, 0.55);
  const n = o.pouches ?? 2;
  if (o.tassets !== false) {
    m.add(slab([0, y - 0.122, zf + 0.022], [[-0.078, 0.076], [0.078, 0.076], [0.056, -0.062], [0, -0.1], [-0.056, -0.062]], 0.046, [-0.12, 0, 0], 0.017), carbon(0.2), B.hips, { rigid: true });
    inset(m, [0, y - 0.112, zf + 0.051], [0, 1, 0], [0, 0, 1], 0.06, 0.0078, 0.6);
    for (const s of sides) {
      // Hung over the hip and down the outside of the thigh: what widens him below the belt.
      m.add(slab([s * (0.19 * W + 0.012), y - 0.13, zf * 0.16], [[-0.08, 0.098], [0.08, 0.098], [0.092, -0.07], [0.012, -0.124], [-0.08, -0.07]], 0.044, [0, s * 1.35, 0], 0.017), carbon(0.18), B.hips, { rigid: true });
      m.add(slab([s * (0.19 * W + 0.04), y - 0.09, zf * 0.16], [[-0.056, 0.05], [0.056, 0.05], [0.06, -0.034], [0, -0.058], [-0.056, -0.034]], 0.022, [0, s * 1.35, 0], 0.008), gunmetal(0.12), B.hips, { rigid: true });
    }
  }
  for (const s of sides) {
    for (let i = 0; i < n; i++) {
      const x = s * (0.082 + i * 0.082) * W;
      const z = b.front(y - 0.01, x);
      const pz = Number.isFinite(z) ? z : zf;
      m.add(plateBox([x, y - 0.018, pz + 0.042], [0.038, 0.056, 0.03], [0, s * (0.12 + i * 0.3), 0], 0.012), webbing(), B.hips, { rigid: true });
      m.add(plateBox([x, y + 0.034, pz + 0.048], [0.041, 0.017, 0.033], [0, s * (0.12 + i * 0.3), 0], 0.008), carbon(0.1), B.hips, { rigid: true });
    }
    // Hip block.
    m.add(plateBox([s * (0.185 * W + 0.02), y - 0.012, -0.012], [0.034, 0.054, 0.082], [0, 0, s * 0.1], 0.018), carbon(0.15), B.hips, { rigid: true });
    m.add(plateBox([s * 0.08 * W, y - 0.008, zb - 0.034], [0.058, 0.052, 0.032], [0, 0, 0], 0.014), webbing(), B.hips, { rigid: true });
  }
}

/**
 * The chest: two deep pectoral slabs chined on a keel with a raised plate on each, a V under them, three overlapping
 * belly slats and flank plates; the back a thick ridged slab with vents. `open` leaves the front centre for machinery (a
 * body whose carrier comes off shows it).
 */
function torsoArmour(m: Model, b: Base, o: { size?: number; open?: boolean; belly?: number; backless?: boolean; blood?: number } = {}): void {
  const start = m.edits.length;
  const q = o.size ?? 1;
  const W = b.W;
  const blood = o.blood ?? 0.22;
  const plate = carbon(blood);
  const frame = gunmetal(blood * 0.6);
  const z = b.front(1.385, 0.07 * W) + 0.012 * q;
  for (const s of sides) {
    const inner = o.open ? 0.056 : 0.01;
    const pts: [number, number][] = [
      [s * inner, -0.086], [s * 0.148 * W, -0.07], [s * 0.196 * W, 0.034], [s * 0.15 * W, 0.12 * q], [s * 0.062, 0.13 * q], [s * inner, 0.092],
    ];
    m.add(slab([0, 1.374, z + 0.012], pts, 0.07 * q, [0, s * 0.3, 0], 0.024), plate, B.chest, { rigid: true });
    // The raised plate on its upper half: a second layer with its own edges.
    const cap: [number, number][] = [
      [s * (inner + 0.018), 0.01], [s * 0.132 * W, -0.002], [s * 0.17 * W, 0.048], [s * 0.138 * W, 0.098 * q], [s * (inner + 0.022), 0.096 * q],
    ];
    m.add(slab([0, 1.378, z + 0.05 * q], cap, 0.03 * q, [0, s * 0.3, 0], 0.011), frame, B.chest, { rigid: true });
    stud(m, [s * 0.13 * W, 1.424, z + 0.07 - 0.13 * W * 0.3], B.chest, 0.008);
    // Flank plate under the arm.
    const flank = m.edits.length;
    m.add(plateBox([s * (0.162 * W + 0.012), 1.258, 0.012], [0.026, 0.088, 0.088 * q], [0, s * 0.25, s * 0.08], 0.017), plate, B.chest, { rigid: true });
    inset(m, [s * (0.162 * W + 0.039), 1.262, 0.03], [0, 1, 0], [s, 0, 0.25], 0.08, 0.0065, 0.5);
    markShell(m, flank, s > 0 ? 'flankL' : 'flankR');
  }
  if (o.open) {
    // Raised central strike face bridging the two halves of the carrier.
    const c = b.front(1.385) + 0.046;
    m.add(slab([0, 1.385, c], [[-0.092, 0.082], [0.092, 0.082], [0.115, 0.032], [0.07, -0.08], [0, -0.106], [-0.07, -0.08], [-0.115, 0.032]], 0.062, [-0.06, 0, 0], 0.019), plate, B.chest, { rigid: true });
    m.add(plateBox([0, 1.41, c + 0.033], [0.079, 0.026, 0.012], [-0.06, 0, 0], 0.009), frame, B.chest, { rigid: true });
    inset(m, [0, 1.41, c + 0.046], [1, 0, 0], [0, 0, 1], 0.1, 0.009, 1);
  } else {
    // The keel down the sternum, a red dash on it.
    m.add(plateBox([0, 1.385, z + 0.05], [0.028, 0.09, 0.024], [-0.06, 0, 0], 0.012), frame, B.chest, { rigid: true });
    inset(m, [0, 1.392, z + 0.076], [0, 1, 0], [0, 0, 1], 0.078, 0.009, 0.9);
  }
  // The V under the chest.
  const zl = b.front(1.27) + 0.022;
  m.add(slab([0, 1.266, zl], [[-0.142 * W, 0.046], [0.142 * W, 0.046], [0.092 * W, -0.036], [0, -0.068], [-0.092 * W, -0.036]], 0.052, [0, 0, 0], 0.018), plate, B.chest, { rigid: true });
  markShell(m, start, 'front');
  // Belly slats, each overlapping the one under it.
  const n = o.belly ?? 3;
  for (let i = 0; i < n; i++) {
    const y = 1.182 - i * 0.056;
    const zb = b.front(y, 0.04) + 0.02;
    for (const s of sides) {
      m.add(plateBox([s * (0.056 - i * 0.002) * W, y, zb - 0.006], [(0.066 - i * 0.004) * W, 0.028, 0.025], [0.14, s * 0.32, 0], 0.012), i % 2 ? frame : plate, i < 2 ? B.spine : B.hips, { rigid: true });
    }
  }
  if (o.backless) return;
  const zk = b.back(1.36, 0.06) - 0.022;
  m.add(slab([0, 1.35, zk], [
    [-0.18 * W, 0.11], [-0.09 * W, 0.152], [0.09 * W, 0.152], [0.18 * W, 0.11], [0.14 * W, -0.11], [0.06 * W, -0.145], [-0.06 * W, -0.145], [-0.14 * W, -0.11],
  ], 0.054 * q, [0, 0, 0], 0.019), plate, B.chest, { rigid: true });
  m.add(plateBox([0, 1.36, zk - 0.03], [0.03, 0.14, 0.022], [0, 0, 0], 0.011), frame, B.chest, { rigid: true });
  for (const s of sides) {
    for (let i = 0; i < 3; i++) m.cut(plateBox([s * 0.09 * W, 1.31 - i * 0.034, zk - 0.03], [0.042, 0.007, 0.016], [0, 0, s * 0.18], 0.002), { mat: rubber, detail: true });
    inset(m, [s * 0.1 * W, 1.44, zk - 0.029], [1, s * 0.25, 0], [0, 0, -1], 0.08, 0.0075, 0.6);
  }
  // Lower back: a lumbar block.
  m.add(plateBox([0, 1.14, b.back(1.14) - 0.022], [0.09 * W, 0.06, 0.036], [0, 0, 0], 0.018), plate, B.spine, { rigid: true });
}

/** What a shot-off carrier uncovers: a bolted steel sternum, ports sunk in raw flesh and lines running between them. */
function underCarrier(m: Model, b: Base, o: { y?: number } = {}): void {
  const y = o.y ?? 1.385;
  const z = b.front(y) - 0.002;
  m.add(plateBox([0, y, z + 0.004], [0.045, 0.082, 0.012], [-0.06, 0, 0], 0.01), gunmetal(0.7), B.chest, { rigid: true });
  for (const s of sides) {
    const c: V3 = [s * 0.074 * b.W, y + 0.022, b.front(y + 0.022, s * 0.074 * b.W) + 0.01];
    bared(m, ellipsoid([c[0], c[1] - 0.012, c[2] - 0.012], [0.038, 0.058, 0.016]), B.chest, torus([c[0], c[1] - 0.012, c[2] - 0.006], [0, 0, 1], 0.042, 0.006));
    port(m, [c[0], c[1], c[2] + 0.002], [s * 0.2, 0, 1], B.chest, 0.018, true);
  }
  bloodLine(m, [[-0.074 * b.W, y + 0.024, z + 0.03], [-0.03, y - 0.028, z + 0.042], [0.034, y - 0.02, z + 0.042], [0.074 * b.W, y + 0.026, z + 0.03]], B.chest, 0.011);
  inset(m, [0, y + 0.03, z + 0.02], [0, 1, 0], [0, 0, 1], 0.034, 0.008, 1);
  for (const [dx, dy] of [[-0.03, 0.064], [0.03, 0.064], [-0.03, -0.062], [0.03, -0.062]] as const) stud(m, [dx, y + dy, z + 0.017], B.chest);
}

/**
 * Shoulder: the concept's great faceted cap. A deep angular slab (flat top climbing outward, a blunt outer corner), a
 * raised second plate on it and lames stepping down the arm. `size` scales it; it widens him more than anything else.
 */
function pauldron(m: Model, sk: Sk, s: Side, o: { size?: number; tiers?: number; blood?: number; line?: boolean; paint?: number } = {}): void {
  const { upper } = sk.armBones(s);
  const U = sk.pos[upper]!;
  const q = o.size ?? 1;
  const plate = carbon(o.blood ?? 0.22, o.paint);
  const P = (x: number, y: number, z: number): V3 => [U[0] + s * x * q, U[1] + y * q, U[2] + z * q];
  const O = (pts: readonly [number, number][]): [number, number][] => pts.map(([x, y]) => [s * x * q, y * q]);
  m.add(slab(U, O([[-0.058, 0.046], [-0.004, 0.106], [0.092, 0.102], [0.172, 0.044], [0.174, -0.064], [0.104, -0.052], [0.026, -0.002]]), 0.216 * q, [0, 0, 0], 0.048 * q), plate, upper, { rigid: true });
  m.add(slab(P(0.006, 0.014, 0), O([[-0.008, 0.094], [0.088, 0.096], [0.162, 0.046], [0.148, 0.018], [0.082, 0.06], [-0.002, 0.062]]), 0.146 * q, [0, 0, 0], 0.017 * q), gunmetal(0.12), upper, { rigid: true });
  m.add(plateBox(P(0.172, -0.016, 0), [0.016 * q, 0.046 * q, 0.072 * q], [0, 0, -s * 0.06], 0.012 * q), plate, upper, { rigid: true });
  for (let t = 0; t < (o.tiers ?? 1); t++) {
    m.add(plateBox(P(0.134 + t * 0.006, -0.096 - t * 0.056, 0), [0.026 * q, 0.036 * q, (0.088 - t * 0.012) * q], [0, 0, -s * 0.18], 0.014 * q), t % 2 ? gunmetal(0.2) : plate, upper, { rigid: true });
  }
  if (o.line !== false) inset(m, P(0.19, -0.016, 0), [0, 0, 1], [s, 0.05, 0], 0.092 * q, 0.009, 0.9);
  for (const x of [0.04, 0.13]) stud(m, P(x, 0.036, 0.11), upper, 0.008 * q);
}

/** The arm below the shoulder: a bicep band, an elbow cup, a heavy layered vambrace and a plated gauntlet. */
function armArmour(m: Model, b: Base, sk: Sk, s: Side, o: { q?: number; piston?: boolean; bracer?: boolean; line?: boolean; blood?: number; bicep?: boolean | 'bandOnly'; cuff?: number } = {}): void {
  const { upper, fore, hand } = sk.armBones(s);
  const U = sk.pos[upper]!, F = sk.pos[fore]!, H = sk.pos[hand]!;
  const q = o.q ?? 1;
  const plate = carbon(o.blood ?? 0.2);
  if (o.bicep !== false) {
    const bicep = frameY(mix(U, F, 0.64), sub(U, F));
    m.add(at(bicep, cut(cbox([0, 0, 0], [0.07 * q, 0.044, 0.07 * q], 0.03), cyl([0, -0.1, 0], [0, 0.1, 0], 0.046 * q, 0.002))), plate, upper, { rigid: true });
  }
  // The SMG has no pauldrons. Its bands are the entire upper-arm guard.
  if (o.bicep !== false && o.bicep !== 'bandOnly') markShell(m, m.edits.length - 1, s > 0 ? 'bicepL' : 'bicepR');
  // Elbow.
  m.add(plateBox([F[0] + s * 0.018, F[1], F[2] - 0.062 * q], [0.046 * q, 0.058 * q, 0.03], [-0.1, 0, s * 0.25], 0.018), gunmetal(0.2), fore, { rigid: true });
  if (o.bracer !== false) {
    const mid = mix(F, H, 0.55);
    const fr = frameY(mid, sub(F, H));
    // The vambrace, a slab laid on its outer face, and a flared cuff at the wrist.
    m.add(at(fr, cut(cbox([0, 0.006, 0], [0.078 * q, 0.11, 0.078 * q], 0.038), cyl([0, -0.2, 0], [0, 0.2, 0], 0.038 * q, 0.002))), plate, fore, { rigid: true });
    m.add(at(fr, cbox([s * 0.076 * q, 0.024, 0.006], [0.02, 0.098, 0.056 * q], 0.016)), o.cuff ? carbon(0.16, o.cuff) : plate, fore, { rigid: true });
    m.add(at(fr, cbox([s * 0.096 * q, 0.036, 0.006], [0.01, 0.062, 0.032 * q], 0.007)), o.cuff ? carbon(0.16, o.cuff) : gunmetal(0.12), fore, { rigid: true });
    m.add(at(fr, cut(cbox([0, -0.102, 0], [0.068 * q, 0.022, 0.068 * q], 0.022), cyl([0, -0.2, 0], [0, 0.2, 0], 0.034 * q, 0.002))), gunmetal(0.2), fore, { rigid: true });
    if (o.line !== false) {
      const n = norm([s * 1, 0.1, 0.1]);
      inset(m, add(mid, scale(n, 0.108 * q)), sub(F, H), n, 0.085, 0.008, 0.85);
    }
  }
  if (o.piston) {
    // Each brace is two halves meeting on the elbow's hinge, each on its own bone: one rod bound to the forearm swung its
    // far end out behind the elbow as a spike whenever the arm bent.
    for (const [x, from, z0, to, z1, r] of [[0.084, 0.42, -0.034, 0.3, -0.05, 0.012], [0.094, 0.55, 0.02, 0.22, 0.016, 0.0095]] as const) {
      const hinge = add(F, [s * x * q, 0, 0]);
      piston(m, add(mix(U, F, from), [s * x * q, 0, z0]), hinge, upper, r);
      piston(m, hinge, add(mix(F, H, to), [s * x * q, 0, z1]), fore, r * 0.9);
    }
  }
  // The gauntlet: a plate over the back of the hand and a guard round the wrist.
  const dir = norm(sub(H, F));
  const k = add(add(H, scale(dir, 0.056)), [s * 0.028, 0, 0]);
  m.add(at(frameY(k, dir), cbox([0, 0, 0], [0.018, 0.052, 0.05], 0.011)), plate, hand, { rigid: true });
  m.add(at(frameY(add(H, scale(dir, 0.006)), dir), cbox([s * 0.026, 0, 0], [0.022, 0.026, 0.05], 0.011)), gunmetal(0.15), hand, { rigid: true });
}

/**
 * An upper arm with the suit cut away to the elbow: grey ruined muscle, stitched, a bolted port in it and a line of dark
 * blood running from the port up over the shoulder into the back. `q` the arm's thickness. Pair with `bicep: false`.
 */
function ruinedArm(m: Model, sk: Sk, s: Side, q: number, o: { tube?: boolean } = {}): void {
  const { upper, fore } = sk.armBones(s);
  const U = sk.pos[upper]!, F = sk.pos[fore]!;
  const axis = norm(sub(F, U));
  bared(m, cone(mix(U, F, 0.3), mix(U, F, 0.84), 0.061 * q, 0.047 * q), upper, torus(mix(U, F, 0.84), axis, 0.045 * q, 0.0085));
  m.add(torus(mix(U, F, 0.34), axis, 0.06 * q, 0.0095), gunmetal(0.5), upper, { rigid: true });
  const out: V3 = [s * 0.062 * q, 0, 0.012];
  const at0 = add(mix(U, F, 0.56), out);
  port(m, at0, [s, 0.2, 0.25], upper, 0.021 * q, true);
  stitches(m, add(mix(U, F, 0.4), [s * 0.026 * q, 0, 0.052 * q]), add(mix(U, F, 0.78), [s * 0.016 * q, 0, 0.042 * q]), [s * 0.35, 0.1, 0.93], upper, 6, 0.012);
  if (o.tube !== false) {
    // On the arm as far as the top of the shoulder, then on the chest down into the back.
    const over = add(U, [s * 0.07 * q, 0.075, -0.05]);
    bloodLine(m, [add(at0, [s * 0.012, 0, 0]), add(mix(U, F, 0.2), [s * 0.1 * q, 0.04, 0.03]), over], upper, 0.013 * q, [true, false]);
    bloodLine(m, [over, [s * 0.1, 1.53, -0.12]], B.chest, 0.013 * q, [false, true]);
  }
}

/** The outside of a thigh at a height. Probed from just outside the leg, so a hand hanging beside it is not found instead. */
const outerThigh = (b: Base, sk: Sk, s: Side, y: number): number => hitOn(b.under, [s * (Math.abs(sk.pos[B.thighL]![0]) + 0.17 * Math.sqrt(b.W)), y, 0], [-s, 0, 0])[0];

/** Thigh slabs, a great faceted knee, a thick ridged greave, an ankle cuff and a heavy boot with a slab sole. */
function legArmour(m: Model, b: Base, sk: Sk, s: Side, o: { q?: number; thigh?: boolean; shin?: boolean; blood?: number; line?: boolean; boot?: boolean; knee?: number } = {}): void {
  const { thigh, shin, foot } = sk.legBones(s);
  const T = sk.pos[thigh]!, K = sk.pos[shin]!, A = sk.pos[foot]!;
  const q = o.q ?? 1;
  const plate = carbon(o.blood ?? 0.2);
  const zAt = (p: V3) => hitOn(b.under, [p[0], p[1], 0.5], [0, 0, -1])[2];
  if (o.thigh !== false) {
    const c = mix(T, K, 0.46);
    const z = zAt(c) + 0.014;
    m.add(slab([c[0] + s * 0.012, c[1] - 0.012, z + 0.016], [[-0.083 * q, 0.14], [0.096 * q, 0.15], [0.09 * q, -0.107], [0.026, -0.15], [-0.074 * q, -0.12]], 0.05, [0.02, s * 0.2, 0], 0.019), plate, thigh, { rigid: true });
    m.add(slab([c[0] + s * 0.018, c[1] - 0.002, z + 0.046], [[-0.038 * q, 0.092], [0.05 * q, 0.102], [0.032, -0.086], [-0.03, -0.064]], 0.026, [0.02, s * 0.2, 0], 0.01), gunmetal(0.15), thigh, { rigid: true });
    const outer = m.edits.length;
    const ox = outerThigh(b, sk, s, c[1]);
    m.add(plateBox([ox + s * 0.018, c[1] + 0.006, -0.002], [0.03, 0.138, 0.072 * q], [0, 0, s * 0.06], 0.02), plate, thigh, { rigid: true });
    if (o.line !== false) inset(m, [ox + s * 0.049, c[1] - 0.004, 0.012], [0, 1, 0], [s, 0, 0], 0.12, 0.008, 0.7);
    markShell(m, outer, s > 0 ? 'outerL' : 'outerR');
    m.add(padOn(b.under, 0.012, rbox(mix(T, K, 0.66), [0.13, 0.011, 0.16], 0.002), 0.002), strapMat(), thigh);
  }
  const knee = m.edits.length;
  // Knee.
  const zk = zAt(K);
  m.add(slab([K[0] + s * 0.004, K[1] + 0.006, zk + 0.026], ngon(6, 0.08 * q, 0.098 * q), 0.064, [0, 0, 0], 0.024), o.knee ? carbon(0.18, o.knee) : plate, shin, { rigid: true });
  m.add(slab([K[0] + s * 0.004, K[1] + 0.006, zk + 0.064], ngon(6, 0.042 * q, 0.052 * q), 0.022, [0, 0, 0], 0.008), gunmetal(0.3), shin, { rigid: true });
  markShell(m, knee, s > 0 ? 'kneeL' : 'kneeR');
  if (o.shin !== false) {
    const c = mix(K, A, 0.47);
    const z = zAt(c);
    m.add(slab([c[0] + s * 0.006, c[1] - 0.006, z + 0.018], [[-0.084 * q, 0.126], [0.088 * q, 0.126], [0.104 * q, 0.03], [0.062, -0.17], [-0.06, -0.17], [-0.098 * q, 0.03]], 0.058, [-0.02, 0, 0], 0.022), plate, shin, { rigid: true });
    // Side flanges, so the greave has bulk from every side.
    for (const k of [1, -1]) m.add(plateBox([c[0] + s * 0.006 + k * 0.074 * q, c[1] - 0.018, z - 0.036], [0.024, 0.126, 0.05], [-0.02, k * 0.5, 0], 0.014), plate, shin, { rigid: true });
    m.add(plateBox([c[0] + s * 0.006, c[1] - 0.012, z + 0.05], [0.022, 0.128, 0.02], [-0.02, 0, 0], 0.009), gunmetal(0.18), shin, { rigid: true });
    if (o.line !== false) inset(m, [c[0] + s * 0.006, c[1] + 0.004, z + 0.071], [0, 1, 0], [0, 0, 1], 0.13, 0.0078, 0.8);
    // Calf wrap: a back plate and a strap.
    const zb = hitOn(b.under, [c[0], c[1] + 0.04, -0.5], [0, 0, 1])[2];
    m.add(plateBox([c[0], c[1] + 0.036, zb - 0.01], [0.052 * q, 0.088, 0.024], [0.05, 0, 0], 0.016), plate, shin, { rigid: true });
    markShell(m, m.edits.length - 1, s > 0 ? 'calfL' : 'calfR');
  }
  // Ankle cuff.
  m.add(cut(cbox([A[0], A[1] + 0.136, -0.004], [0.088 * q, 0.044, 0.096 * q], 0.034), cyl([A[0], A[1], -0.006], [A[0], A[1] + 0.3, -0.006], 0.05, 0.002)), plate, shin, { rigid: true });
  if (o.boot === false) return;
  // The boot: a thick slab sole, a blunt toe cap, an instep plate and a heel block.
  const w = Math.sqrt(q);
  m.add(plateBox([A[0] + s * 0.006, 0.022, 0.056], [0.078 * w, 0.022, 0.172], [0, 0, 0], 0.012), gunmetal(0.35), foot, { rigid: true });
  m.add(plateBox([A[0] + s * 0.006, 0.076, 0.17], [0.078 * w, 0.05, 0.068], [0.12, 0, 0], 0.028), plate, foot, { rigid: true });
  m.add(plateBox([A[0] + s * 0.004, 0.122, 0.078], [0.058 * w, 0.028, 0.064], [0.55, 0, 0], 0.014), plate, foot, { rigid: true });
  m.add(plateBox([A[0] + s * 0.004, 0.066, -0.076], [0.064 * w, 0.044, 0.038], [0, 0, 0], 0.018), plate, foot, { rigid: true });
}

/** An eight-sided collar round the neck, tipped so it sits lower at the front. `h` its half height, `r` inside radius. */
function collar(m: Model, sk: Sk, o: { r?: number; h?: number; flare?: number; y?: number; mat?: Mat; open?: number } = {}): void {
  const r = o.r ?? 0.098;
  const h = o.h ?? 0.044;
  const y = o.y ?? 1.52;
  const tilt = o.flare ?? 0.22;
  const mat = o.mat ?? carbon(0.28);
  const flat = (radius: number, depth: number, ch: number): Shape => at(frameZ([0, 0, 0], [0, 1, 0]), prism(ngon(8, radius, radius, Math.PI / 8), depth, ch));
  let ring = cut(flat(r + 0.04, h * 2, 0.016), flat(r, h * 2 + 0.05, 0.002));
  // The front is cut down for the chin; an open collar has the front face out altogether.
  ring = cut(ring, rbox([0, h, r + 0.02], [r * 0.7, h * ((o.open ?? 0) > 0 ? 1.7 : 0.9), 0.07], 0.012), 0.004);
  m.add(at(frameE([0, y, -0.008], tilt * 0.8, 0, 0), ring), mat, B.chest, { rigid: true });
  markShell(m, m.edits.length - 1, 'collar');
}

/** Shoulder straps with a buckle each, over everything under them. */
function harness(m: Model, b: Base, o: { x?: number } = {}): void {
  const W = b.W;
  const snap = blend(0.002, b.under, m.snapshot());
  const straps = m.edits.length;
  for (const s of sides) {
    const x = s * (o.x ?? 0.108) * W;
    const front = hitOn(snap, [x, 1.46, 0.5], [0, 0, -1]);
    const low = hitOn(snap, [x * 1.05, 1.31, 0.5], [0, 0, -1]);
    const back = hitOn(snap, [x, 1.43, -0.5], [0, 0, 1]);
    // Straight runs over the shoulder, each point found on the body: a curve through them overshot 10 cm over the top.
    const over = (z: number): V3 => add(hitOn(snap, [x, 1.9, z], [0, -1, 0]), [0, 0.008, 0]);
    m.add(band([
      add(low, [0, 0, 0.007]), add(front, [0, 0, 0.009]), over(front[2] * 0.5), over(-0.012), over(back[2] * 0.5), add(back, [0, 0, -0.008]),
    ], 0.04, 0.017, [0, 0, 1]), strapMat(), B.chest);
    buckle(m, add(front, [0, -0.006, 0.014]), [-0.25, 0, 0], B.chest);
  }
  markShell(m, straps, 'front');
}

/** A box of electronics for a back: vents, a status line, lugs. */
function relayPack(m: Model, c: V3, h: V3, o: { lines?: number; mat?: Mat } = {}): void {
  m.add(cbox(c, h, 0.018), o.mat ?? carbon(0.12), B.chest, { rigid: true });
  m.add(cbox([c[0], c[1], c[2] - h[2] - 0.004], [h[0] * 0.74, h[1] * 0.7, 0.01], 0.006), gunmetal(0.12), B.chest, { rigid: true });
  for (let i = 0; i < 3; i++) m.cut(cbox([c[0] - h[0] * 0.28, c[1] - h[1] * 0.35 + i * 0.024, c[2] - h[2] - 0.012], [h[0] * 0.3, 0.0055, 0.012], 0.002), { mat: rubber, detail: true });
  for (let i = 0; i < (o.lines ?? 1); i++) inset(m, [c[0] + h[0] * (0.36 - i * 0.22), c[1] + h[1] * 0.1, c[2] - h[2] - 0.015], [0, 1, 0], [0, 0, -1], h[1] * 0.9, 0.0075, 0.9);
  for (const s of sides) stud(m, [c[0] + s * h[0] * 0.8, c[1] + h[1] * 0.78, c[2] - h[2] - 0.002], B.chest, 0.006);
}

// ---------------------------------------------------------------------------------------------------------------------
// Heads: ruined, each its own way. All built where the head bone is; the helmets (props) sit over them.
// ---------------------------------------------------------------------------------------------------------------------

type P3 = (x: number, y: number, z: number) => V3;

/** The skull under everything: ruined skin, a knit hood over the back with the face left open. */
function skull(m: Model, sk: Sk, o: { hood?: boolean; gaunt?: number } = {}): P3 {
  const P = headP(sk);
  humanHead(m, sk, ruin(0.6), { gaunt: o.gaunt ?? 0.4 });
  if (o.hood !== false) {
    hood(m, sk, knit(0.2), { size: 1.04, folds: 0.4 });
    m.cut(ellipsoid(P(0, 0.07, 0.125), [0.078, 0.1, 0.07]), { k: 0.01 });
    // The skin shows again inside the opening.
    m.add(ellipsoid(P(0, 0.065, 0.03), [0.062, 0.08, 0.066]), ruin(0.6), B.head, { k: 0.01 });
    for (const s of sides) m.cut(ellipsoid(P(s * 0.034, 0.09, 0.101), [0.019, 0.013, 0.016]), { k: 0.008 });
    m.add(capsule(P(-0.048, 0.115, 0.082), P(0.048, 0.115, 0.082), 0.012), ruin(0.5), B.head, { k: 0.014 });
    m.add(cone(P(0, 0.104, 0.09), P(0, 0.062, 0.11), 0.008, 0.012), ruin(0.6), B.head, { k: 0.01 });
  }
  return P;
}

/** A slanted red eye slit set in a dark bezel. `s` its side, `tilt` how angry. */
function eyeSlit(m: Model, P: P3, s: number, z = 0.103, o: { w?: number; h?: number; y?: number; tilt?: number } = {}): void {
  const w = o.w ?? 0.021, h = o.h ?? 0.0075, y = o.y ?? 0.09, tilt = o.tilt ?? 0.18;
  m.add(plateBox(P(s * 0.035, y, z - 0.012), [w + 0.007, h + 0.006, 0.012], [0, s * 0.22, s * tilt], 0.004), darkSteel, B.head, { rigid: true });
  m.add(plateBox(P(s * 0.035, y, z - 0.001), [w * 0.94, h * 0.88, 0.006], [0, s * 0.22, s * tilt], 0.003), redGlow(0.74), B.head, { rigid: true });
}

/** A round red optic bolted into a socket. */
function lens(m: Model, c: V3, n: V3, r: number, o: { glow?: number; ring?: number } = {}): void {
  const d = norm(n);
  m.add(cyl(sub(c, scale(d, 0.014)), add(c, scale(d, 0.006)), r * 1.45, 0.003), gunmetal(0.5), B.head, { rigid: true });
  m.add(torus(add(c, scale(d, 0.008)), d, r * 1.12, r * 0.24), steel, B.head, { rigid: true });
  m.add(cyl(add(c, scale(d, 0.002)), add(c, scale(d, 0.009)), r, 0.003), lensGlass, B.head, { rigid: true });
  m.add(sphere(add(c, scale(d, 0.0075)), r * (o.glow ?? 0.66)), redGlow(1), B.head, { rigid: true });
}

/** Two rows of bared teeth in raw gums, the lips gone. `w` half width, `y` the bite line. */
function teeth(m: Model, P: P3, o: { y?: number; z?: number; w?: number; n?: number; gape?: number } = {}): void {
  const y = o.y ?? 0.024, z = o.z ?? 0.094, w = o.w ?? 0.042, n = o.n ?? 8, gape = o.gape ?? 0.004;
  m.cut(cbox(P(0, y, z + 0.022), [w + 0.008, 0.021, 0.026], 0.006), { k: 0.004 });
  m.add(ellipsoid(P(0, y, z - 0.034), [w + 0.006, 0.024, 0.032]), raw, B.head);
  for (const dir of [1, -1]) {
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 2 - 1;
      const a = t * 1.05;
      const x = Math.sin(a) * (w / Math.sin(1.05)), zz = z - 0.034 + Math.cos(a) * 0.036;
      const hh = 0.0078 - Math.abs(t) * 0.0012 + (i % 3 === 1 ? 0.0012 : 0);
      m.add(at(frameE(P(x, y + dir * (hh + gape / 2), zz), 0, a, 0), cbox([0, 0, 0], [w / n * 0.86, hh, 0.0055], 0.0022)), tooth, B.head, { rigid: true });
    }
    // Gum line.
    const pts: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = ((i / 8) * 2 - 1) * 1.1;
      pts.push(P(Math.sin(a) * (w / Math.sin(1.05)) * 1.02, y + dir * 0.019, z - 0.036 + Math.cos(a) * 0.036));
    }
    m.add(tube(spline(pts, 18), 0.0062), raw, B.head);
  }
}

/** Gas mask and goggles: the Rifleman. A cheek bared and stitched, a hose into the collar. */
function headRespirator(m: Model, inner: Model, sk: Sk): void {
  const P = skull(inner, sk);
  teeth(inner, P, { y: 0.021, z: 0.088, gape: 0.004 });
  for (const s of sides) lens(inner, P(s * 0.033, 0.09, 0.089), [s * 0.16, 0, 1], 0.013);
  const frame = carbon(0.2);
  // Goggle frame: one dark angular band.
  m.add(slab(P(0, 0.092, 0.092), [[-0.078, 0.014], [-0.03, 0.026], [0, 0.012], [0.03, 0.026], [0.078, 0.014], [0.062, -0.022], [0.018, -0.02], [0, -0.006], [-0.018, -0.02], [-0.062, -0.022]], 0.024, [0, 0, 0], 0.007), frame, B.head, { rigid: true });
  for (const s of sides) eyeSlit(m, P, s, 0.112, { w: 0.019, h: 0.0072, y: 0.09, tilt: 0.2 });
  // Snout.
  m.add(slab(P(0, 0.034, 0.11), [[-0.034, 0.034], [0.034, 0.034], [0.044, 0.004], [0.022, -0.036], [-0.022, -0.036], [-0.044, 0.004]], 0.052, [0.14, 0, 0], 0.014), gunmetal(0.25), B.head, { rigid: true });
  m.add(plateBox(P(0, 0.046, 0.138), [0.012, 0.022, 0.012], [0.35, 0, 0], 0.006), frame, B.head, { rigid: true });
  for (let i = 0; i < 4; i++) m.cut(cbox(P(0, 0.028 - i * 0.012, 0.142), [0.02, 0.0028, 0.012], 0.001), { mat: rubber, detail: true });
  for (const s of sides) {
    m.add(cyl(P(s * 0.036, 0.012, 0.1), P(s * 0.075, -0.004, 0.122), 0.023, 0.004), darkSteel, B.head, { rigid: true });
    m.add(torus(P(s * 0.07, -0.002, 0.119), norm([s * 0.8, -0.32, 0.45]), 0.018, 0.0038), steel, B.head, { rigid: true });
    m.add(cbox(P(s * 0.082, 0.075, 0.02), [0.014, 0.03, 0.026], 0.008), gunmetal(0.2), B.head, { rigid: true });
  }
  // The right cheek is bare, split and stitched.
  inner.paint(ellipsoid(P(-0.055, 0.045, 0.075), [0.03, 0.032, 0.03]), ruin(1), 0.006);
  stitches(inner, P(-0.066, 0.07, 0.066), P(-0.048, 0.018, 0.084), [-0.6, 0, 0.8], B.head, 5, 0.009);
  cable(m, [P(0.012, -0.012, 0.13), P(0.05, -0.058, 0.108), P(0.085, -0.095, 0.05), P(0.09, -0.12, -0.01)], B.neck, 0.014);
  bloodLine(m, [P(-0.07, 0.02, 0.04), P(-0.092, -0.035, 0.036), P(-0.088, -0.095, 0.03), P(-0.07, -0.13, 0.02)], B.neck, 0.0105);
}

/** Rebuilt steel jaw, both rows of teeth bared: the Breacher. */
function headJaw(m: Model, shell: Model, sk: Sk): void {
  const P = skull(m, sk, { gaunt: 0.8 });
  teeth(m, P, { y: 0.024, w: 0.043, n: 8, gape: 0.006 });
  const jaw = gunmetal(0.55);
  shell.add(tube(spline([P(-0.072, 0.058, 0.012), P(-0.062, 0.004, 0.058), P(-0.032, -0.02, 0.09), P(0, -0.027, 0.1), P(0.032, -0.02, 0.09), P(0.062, 0.004, 0.058), P(0.072, 0.058, 0.012)], 30), 0.0105), jaw, B.head);
  shell.add(plateBox(P(0, -0.024, 0.098), [0.026, 0.017, 0.016], [-0.2, 0, 0], 0.008), carbon(0.4), B.head, { rigid: true });
  for (const s of sides) {
    shell.add(cyl(P(s * 0.066, 0.052, 0.012), P(s * 0.09, 0.052, 0.012), 0.017, 0.004), steel, B.head, { rigid: true });
    stud(shell, P(s * 0.092, 0.052, 0.012), B.head, 0.006);
    piston(shell, P(s * 0.078, 0.046, 0.02), P(s * 0.04, -0.012, 0.086), B.head, 0.006);
  }
  // One eye a great bolted lens, the other a slit; a brow plate stapled over both.
  lens(m, P(0.036, 0.09, 0.098), [0.18, 0, 1], 0.019);
  eyeSlit(m, P, -1, 0.1, { w: 0.016, h: 0.0062, tilt: 0.28 });
  shell.add(slab(P(0, 0.122, 0.084), [[-0.07, -0.006], [-0.014, -0.016], [0.014, -0.016], [0.07, -0.006], [0.056, 0.02], [-0.056, 0.02]], 0.024, [-0.15, 0, 0], 0.006), carbon(0.35), B.head, { rigid: true });
  stitches(m, P(-0.062, 0.078, 0.07), P(-0.03, 0.045, 0.095), [-0.5, 0, 0.86], B.head, 4, 0.0085);
  bloodLine(m, [P(0.07, 0.03, 0.02), P(0.098, -0.03, 0.025), P(0.094, -0.09, 0.02), P(0.075, -0.13, 0.012)], B.neck, 0.0115);
  m.paint(sphere(P(0, -0.04, 0.07), 0.035), raw, 0.02);
}

/** Mouth sewn shut, both eyes replaced by bolted lenses, a plate screwed over half the scalp: the SMG trooper. */
function headSewn(m: Model, shell: Model, sk: Sk): void {
  const P = skull(m, sk, { hood: false, gaunt: 1.2 });
  for (const s of sides) lens(m, P(s * 0.034, 0.091, 0.092), [s * 0.2, 0, 1], 0.0145);
  // The mouth: a puckered line and crude cross-stitches through both lips.
  m.add(capsule(P(-0.033, 0.026, 0.086), P(0.033, 0.026, 0.086), 0.0092), ruin(0.9), B.head, { k: 0.006 });
  m.cut(capsule(P(-0.036, 0.026, 0.099), P(0.036, 0.026, 0.099), 0.0036), { k: 0.002, mat: raw });
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.0105;
    const z = 0.098 - Math.abs(i) * 0.0018;
    m.add(capsule(P(x - 0.004, 0.012, z), P(x + 0.004, 0.041, z - 0.001), 0.00235), thread, B.head);
    m.add(capsule(P(x + 0.004, 0.012, z), P(x - 0.004, 0.041, z - 0.001), 0.0019), thread, B.head, { detail: true });
  }
  stitches(m, P(0.046, 0.062, 0.08), P(0.062, 0.012, 0.052), [0.75, 0, 0.66], B.head, 5, 0.0085);
  stitches(m, P(-0.02, 0.17, 0.055), P(-0.056, 0.115, 0.07), [-0.35, 0.5, 0.8], B.head, 6, 0.009);
  // Scalp plate and ports.
  shell.add(inter(ellipsoid(P(0, 0.108, -0.008), [0.09, 0.102, 0.106]), cbox(P(0.052, 0.15, -0.015), [0.052, 0.055, 0.075], 0.016)), gunmetal(0.5), B.head, { rigid: true });
  port(m, P(0.078, 0.14, -0.015), [1, 0.4, 0], B.head, 0.017, true);
  port(m, P(-0.082, 0.1, -0.02), [-1, 0.1, -0.1], B.head, 0.015, true);
  port(m, P(0, 0.17, -0.07), [0, 0.6, -0.8], B.head, 0.016, true);
  m.add(capsule(P(0.02, 0.19, -0.04), P(0.02, 0.17, 0.06), 0.007), darkSteel, B.head, { rigid: true });
  bloodLine(m, [P(-0.092, 0.095, -0.02), P(-0.105, 0.03, -0.01), P(-0.088, -0.06, 0.01), P(-0.065, -0.125, 0.01)], B.neck, 0.01);
  cable(m, [P(0.088, 0.14, -0.02), P(0.1, 0.06, -0.07), P(0.075, -0.05, -0.085), P(0.05, -0.12, -0.1)], B.neck, 0.0095);
}

/** A faceted full mask with one half broken away over a ruined eye: the machine gunner. */
function headMask(m: Model, inner: Model, sk: Sk): void {
  const P = skull(inner, sk);
  teeth(inner, P, { y: 0.021, z: 0.088, gape: 0.004 });
  for (const s of sides) lens(inner, P(s * 0.033, 0.09, 0.089), [s * 0.16, 0, 1], 0.013);
  const mask = carbon(0.3);
  // The left half of the face plate (+x), whole.
  m.add(slab(P(0.034, 0.065, 0.098), [[-0.034, 0.062], [0.028, 0.066], [0.046, 0.018], [0.034, -0.044], [-0.034, -0.066]], 0.026, [0, 0.36, 0], 0.01), mask, B.head, { rigid: true });
  // The right half, broken off above the cheek: only its jaw part is left.
  m.add(slab(P(-0.034, 0.04, 0.098), [[0.034, 0.016], [0.014, 0.008], [-0.008, 0.022], [-0.022, -0.002], [-0.046, 0.002], [-0.034, -0.04], [0.034, -0.042]], 0.026, [0, -0.36, 0], 0.008), mask, B.head, { rigid: true });
  m.add(plateBox(P(0, 0.07, 0.112), [0.008, 0.07, 0.01], [-0.08, 0, 0], 0.004), gunmetal(0.2), B.head, { rigid: true });
  m.add(plateBox(P(0, 0.125, 0.092), [0.062, 0.014, 0.018], [-0.2, 0, 0], 0.006), mask, B.head, { rigid: true });
  eyeSlit(m, P, 1, 0.116, { w: 0.021, h: 0.0055, y: 0.092, tilt: 0.14 });
  // The ruined eye behind the break.
  bared(inner, ellipsoid(P(-0.038, 0.083, 0.08), [0.027, 0.028, 0.024]), B.head, torus(P(-0.038, 0.088, 0.09), [-0.2, 0, 1], 0.024, 0.0065));
  inner.add(sphere(P(-0.036, 0.09, 0.094), 0.0125), ruin(1), B.head);
  inner.add(sphere(P(-0.036, 0.09, 0.104), 0.0062), redGlow(1), B.head, { rigid: true });
  stitches(inner, P(-0.062, 0.12, 0.062), P(-0.05, 0.045, 0.09), [-0.55, 0, 0.84], B.head, 5, 0.0085);
  for (let i = 0; i < 4; i++) m.cut(cbox(P(0.008 - i * 0.016, 0.012, 0.114), [0.0035, 0.018, 0.012], 0.001), { mat: rubber, detail: true });
  for (const s of sides) m.add(cyl(P(s * 0.07, 0.07, 0.01), P(s * 0.098, 0.07, 0.01), 0.026, 0.006), gunmetal(0.2), B.head, { rigid: true });
  cable(m, [P(0.04, -0.01, 0.1), P(0.082, -0.05, 0.07), P(0.1, -0.11, 0.0), P(0.08, -0.14, -0.06)], B.neck, 0.0125);
  cable(m, [P(-0.04, -0.01, 0.1), P(-0.082, -0.05, 0.07), P(-0.1, -0.11, 0.0), P(-0.08, -0.14, -0.06)], B.neck, 0.0125);
}

/** A multi-lens optic grafted over the right eye, wired down the cheek; the mouth wrapped: the Marksman. */
function headOptic(m: Model, sk: Sk): void {
  const P = skull(m, sk, { gaunt: 1 });
  eyeSlit(m, P, 1, 0.098, { w: 0.014, h: 0.0052, tilt: 0.12 });
  m.add(plateBox(P(-0.042, 0.09, 0.088), [0.036, 0.034, 0.016], [0, -0.25, 0], 0.012), gunmetal(0.45), B.head, { rigid: true });
  m.paint(torus(P(-0.042, 0.09, 0.094), [0, 0, 1], 0.04, 0.006), raw, 0.006);
  lens(m, P(-0.036, 0.09, 0.114), [-0.1, 0, 1], 0.0165);
  m.add(cyl(P(-0.036, 0.09, 0.1), P(-0.036, 0.09, 0.15), 0.0195, 0.004), darkSteel, B.head, { rigid: true });
  m.add(sphere(P(-0.036, 0.09, 0.149), 0.0115), redGlow(1), B.head, { rigid: true });
  lens(m, P(-0.062, 0.116, 0.094), [-0.4, 0.2, 1], 0.0085);
  lens(m, P(-0.064, 0.066, 0.092), [-0.4, -0.2, 1], 0.0075);
  for (let i = 0; i < 3; i++) {
    m.add(tube(spline([P(-0.07, 0.085 - i * 0.012, 0.075), P(-0.082, 0.045 - i * 0.012, 0.055), P(-0.07, 0.005 - i * 0.01, 0.045), P(-0.05, -0.05, 0.03)], 16), 0.0034), i === 1 ? fluid : rubber, B.head);
  }
  // A black wrap over mouth and nose.
  m.add(blend(0.016, ellipsoid(P(0, 0.026, 0.062), [0.068, 0.036, 0.052]), ellipsoid(P(0, 0.002, 0.052), [0.06, 0.032, 0.048])), knit(0.4), B.head);
  stitches(m, P(0.05, 0.12, 0.075), P(0.06, 0.06, 0.072), [0.6, 0, 0.8], B.head, 4, 0.008);
  bloodLine(m, [P(0.074, 0.07, 0.01), P(0.098, 0.0, -0.01), P(0.09, -0.08, -0.04), P(0.06, -0.13, -0.08)], B.neck, 0.009);
}

/** Shaved, seamed skull bristling with ports, a surgical half-mask and a triage optic: the Corpsman. */
function headTriage(m: Model, shell: Model, sk: Sk): void {
  const P = skull(m, sk, { hood: false, gaunt: 0.7 });
  for (const s of sides) eyeSlit(m, P, s, 0.098, { w: 0.015, h: 0.006, tilt: 0.06 });
  shell.add(slab(P(0, 0.034, 0.096), [[-0.056, 0.03], [0, 0.042], [0.056, 0.03], [0.04, -0.034], [0, -0.048], [-0.04, -0.034]], 0.032, [0.06, 0, 0], 0.012), carbon(0.4), B.head, { rigid: true });
  inset(shell, P(0, 0.016, 0.114), [1, 0, 0], [0, 0, 1], 0.045, 0.006, 0.7);
  inset(shell, P(0, 0.016, 0.115), [0, 1, 0], [0, 0, 1], 0.036, 0.006, 0.7);
  stitches(m, P(0, 0.2, 0.01), P(0, 0.135, 0.09), [0, 0.6, 0.8], B.head, 7, 0.01);
  stitches(m, P(-0.03, 0.185, 0.03), P(-0.08, 0.12, 0.04), [-0.7, 0.5, 0.5], B.head, 5, 0.009);
  port(m, P(0.052, 0.175, -0.02), [0.55, 0.8, -0.15], B.head, 0.015, true);
  port(m, P(-0.048, 0.178, -0.04), [-0.5, 0.8, -0.3], B.head, 0.015, true);
  // Triage optic on an arm over the left temple.
  m.add(cbox(P(0.09, 0.11, 0.01), [0.014, 0.026, 0.036], 0.008), gunmetal(0.3), B.head, { rigid: true });
  m.add(capsule(P(0.098, 0.12, 0.02), P(0.062, 0.138, 0.09), 0.0065), darkSteel, B.head, { rigid: true });
  lens(m, P(0.048, 0.132, 0.106), [0, -0.1, 1], 0.015);
  for (const s of sides) bloodLine(m, [P(s * 0.054, 0.172, -0.026), P(s * 0.095, 0.13, -0.09), P(s * 0.085, 0.0, -0.11), P(s * 0.06, -0.12, -0.12)], B.neck, 0.0095);
}

/** A face held together with steel braces, for the man under a closed helm: the Bulwark, the Ordnance man, the Pyrotech. */
function headBraced(m: Model, shell: Model, sk: Sk, kind: 'brace' | 'ranger' | 'burnt'): void {
  const P = skull(m, sk, { gaunt: 0.6 });
  if (kind === 'ranger') {
    lens(m, P(-0.036, 0.09, 0.098), [-0.15, 0, 1], 0.0205);
    eyeSlit(m, P, 1, 0.098, { w: 0.014, h: 0.0055, tilt: 0.22 });
  } else {
    for (const s of sides) eyeSlit(m, P, s, 0.1, { w: 0.017, h: 0.0062, tilt: kind === 'burnt' ? 0.05 : 0.22 });
  }
  if (kind === 'burnt') {
    m.paint(sphere(P(0, 0.04, 0.07), 0.09), { albedo: [0.19, 0.09, 0.075], rough: 0.4, detail: 0, paint: (x, y, z, o) => bloodOn(o, x, y, z, 0.8) }, 0.02);
    shell.add(cyl(P(0, 0.016, 0.092), P(0, 0.006, 0.128), 0.026, 0.005), gunmetal(0.3), B.head, { rigid: true });
    teeth(m, P, { y: 0.045, z: 0.09, w: 0.03, n: 6, gape: 0.002 });
  } else {
    teeth(m, P, { y: 0.024, w: 0.034, n: 7, gape: 0.002 });
    for (const s of sides) {
      shell.add(band(spline([P(s * 0.072, 0.115, 0.03), P(s * 0.066, 0.06, 0.082), P(s * 0.03, -0.01, 0.098), P(0, -0.02, 0.098)], 16), 0.015, 0.007, [s, 0, 0.6]), gunmetal(0.35), B.head);
      stud(shell, P(s * 0.071, 0.07, 0.08), B.head, 0.0052);
    }
    stitches(m, P(0.026, 0.065, 0.1), P(0.055, 0.02, 0.082), [0.45, 0, 0.9], B.head, 4, 0.0085);
  }
  cable(m, [P(0.06, 0.0, 0.06), P(0.095, -0.05, 0.04), P(0.09, -0.11, -0.02), P(0.07, -0.14, -0.07)], B.neck, 0.012);
  bloodLine(m, [P(-0.065, 0.015, 0.05), P(-0.095, -0.045, 0.03), P(-0.09, -0.1, 0.0), P(-0.07, -0.135, -0.03)], B.neck, 0.0105);
}

/** A heavy toothed muzzle bolted over what was his lower face: the Heavy Gunner. */
function headMaw(m: Model, inner: Model, sk: Sk): void {
  const P = skull(inner, sk, { gaunt: 0.2 });
  teeth(inner, P, { y: 0.021, z: 0.088, gape: 0.004 });
  for (const s of sides) lens(inner, P(s * 0.033, 0.09, 0.089), [s * 0.16, 0, 1], 0.013);
  for (const s of sides) eyeSlit(m, P, s, 0.099, { w: 0.019, h: 0.0072, tilt: 0.3, y: 0.092 });
  m.add(slab(P(0, 0.126, 0.085), [[-0.082, -0.012], [-0.012, -0.022], [0.012, -0.022], [0.082, -0.012], [0.062, 0.022], [-0.062, 0.022]], 0.036, [-0.18, 0, 0], 0.008), carbon(0.4), B.head, { rigid: true });
  const maw = cut(
    slab(P(0, 0.02, 0.088), [[-0.075, 0.046], [0.075, 0.046], [0.078, -0.01], [0.042, -0.058], [-0.042, -0.058], [-0.078, -0.01]], 0.062, [0, 0, 0], 0.016),
    cbox(P(0, 0.014, 0.122), [0.052, 0.022, 0.03], 0.006),
  );
  m.add(maw, gunmetal(0.55), B.head, { rigid: true });
  m.add(cbox(P(0, 0.014, 0.088), [0.052, 0.022, 0.012], 0.004), raw, B.head, { rigid: true });
  for (const dir of [1, -1]) {
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 0.0148;
      const long = i === 1 || i === 5 ? 0.016 : 0.011;
      m.add(cone(P(x, 0.014 + dir * 0.022, 0.11), P(x, 0.014 + dir * (0.022 - long), 0.116), 0.0062, 0.0018), tooth, B.head, { rigid: true });
    }
  }
  for (const s of sides) {
    m.add(cyl(P(s * 0.065, 0.004, 0.07), P(s * 0.1, -0.012, 0.1), 0.026, 0.006), darkSteel, B.head, { rigid: true });
    inset(m, P(s * 0.062, 0.03, 0.12), [0, 1, 0], [0, 0, 1], 0.026, 0.0068, 0.8);
    cable(m, [P(s * 0.092, -0.01, 0.092), P(s * 0.125, -0.07, 0.06), P(s * 0.12, -0.12, -0.02), P(s * 0.1, -0.13, -0.09)], B.neck, 0.016);
  }
  bloodLine(m, [P(0.03, -0.04, 0.09), P(0.065, -0.085, 0.085), P(0.09, -0.12, 0.06)], B.neck, 0.0115);
  m.paint(sphere(P(0, -0.05, 0.08), 0.045), raw, 0.025);
}

/** The Advisor: a lens cluster where an eye and a cheek were, a wire cage on a bared jaw, tubes into the neck. */
function headAdvisor(m: Model, shell: Model, sk: Sk): void {
  const P = skull(m, sk, { hood: false, gaunt: 0.9 });
  // His right eye (-x) still his own, burning red.
  m.add(capsule(P(-0.05, 0.105, 0.088), P(-0.016, 0.099, 0.098), 0.0095), ruin(0.7), B.head, { k: 0.008 });
  m.add(sphere(P(-0.034, 0.09, 0.088), 0.0125), ruin(1), B.head);
  m.add(plateBox(P(-0.034, 0.09, 0.098), [0.012, 0.0048, 0.004], [0, -0.2, -0.16], 0.002), redGlow(1), B.head, { rigid: true });
  // The cluster.
  m.add(slab(P(0.045, 0.087, 0.086), [[-0.032, 0.028], [0.012, 0.04], [0.042, 0.016], [0.038, -0.028], [-0.002, -0.038], [-0.03, -0.016]], 0.028, [0, 0.35, 0], 0.01), gunmetal(0.5), B.head, { rigid: true });
  m.paint(torus(P(0.045, 0.088, 0.092), norm([0.35, 0, 1]), 0.044, 0.007), raw, 0.007);
  lens(m, P(0.034, 0.088, 0.112), [0.15, 0, 1], 0.0165);
  lens(m, P(0.068, 0.108, 0.093), [0.55, 0.15, 1], 0.0085);
  lens(m, P(0.07, 0.074, 0.09), [0.6, -0.1, 1], 0.0088);
  lens(m, P(0.058, 0.052, 0.088), [0.45, -0.3, 1], 0.0062);
  teeth(m, P, { y: 0.022, w: 0.036, n: 7, gape: 0.003 });
  // Cage: two steel wires from temple to chin each side, a chin block.
  for (const s of sides) {
    for (let i = 0; i < 2; i++) {
      shell.add(tube(spline([P(s * (0.078 - i * 0.002), 0.075 - i * 0.032, 0.025), P(s * 0.068, 0.038 - i * 0.034, 0.078), P(s * 0.03, 0.002 - i * 0.026, 0.105), P(0, -0.004 - i * 0.024, 0.108)], 18), 0.0036), steel, B.head);
    }
    shell.add(cbox(P(s * 0.074, 0.055, 0.032), [0.01, 0.034, 0.013], 0.005), gunmetal(0.4), B.head, { rigid: true });
    stud(shell, P(s * 0.084, 0.07, 0.032), B.head, 0.0046);
  }
  shell.add(cbox(P(0, -0.027, 0.098), [0.034, 0.011, 0.016], 0.006), gunmetal(0.5), B.head, { rigid: true });
  stitches(m, P(-0.03, 0.17, 0.062), P(-0.062, 0.1, 0.07), [-0.5, 0.35, 0.8], B.head, 6, 0.009);
  stitches(m, P(0.05, 0.045, 0.085), P(0.022, -0.012, 0.09), [0.4, 0, 0.9], B.head, 5, 0.0085);
  port(m, P(0.086, 0.12, -0.015), [1, 0.25, 0], B.head, 0.016, true);
  port(m, P(0.0, 0.172, -0.062), [0, 0.7, -0.72], B.head, 0.015, true);
  bloodLine(m, [P(0.092, 0.12, -0.02), P(0.12, 0.03, -0.004), P(0.092, -0.06, 0.026), P(0.062, -0.115, 0.028)], B.neck, 0.0115);
  bloodLine(m, [P(0.065, 0.03, 0.02), P(0.098, -0.04, 0.0), P(0.088, -0.12, -0.03)], B.neck, 0.0095);
  cable(m, [P(0, 0.17, -0.075), P(0.01, 0.09, -0.12), P(0, -0.03, -0.12), P(0, -0.12, -0.13)], B.neck, 0.012);
}

// ---------------------------------------------------------------------------------------------------------------------
// Helmets: props (eliteProps.ts bakes them), so they shoot off.
// ---------------------------------------------------------------------------------------------------------------------

/** A faceted shell: the planes of a many-sided dome tangent to an ellipsoid, open below `lip` and at the face. */
export function facetDome(c: V3, r: V3, o: { flat?: number } = {}): Shape {
  const planes: [number, number, number, number][] = [];
  const addPlane = (az: number, el: number) => {
    const n: V3 = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
    const d = Math.hypot(r[0] * n[0], r[1] * n[1], r[2] * n[2]);
    planes.push([n[0], n[1], n[2], d]);
  };
  for (let i = 0; i < 8; i++) {
    const az = (i / 8) * Math.PI * 2;
    addPlane(az, 0.02);
    addPlane(az + Math.PI / 8, 0.62);
    addPlane(az, -0.55);
  }
  for (let i = 0; i < 4; i++) addPlane((i / 4) * Math.PI * 2 + Math.PI / 4, 1.12);
  planes.push([0, 1, 0, r[1] * (o.flat ?? 0.96)]);
  planes.push([0, -1, 0, r[1]]);
  return {
    f: (x, y, z) => {
      const dx = x - c[0], dy = y - c[1], dz = z - c[2];
      let d = -1e9;
      for (let i = 0; i < planes.length; i++) {
        const p = planes[i]!;
        const v = dx * p[0] + dy * p[1] + dz * p[2] - p[3];
        if (v > d) d = v;
      }
      return d;
    },
    lo: [c[0] - r[0] * 1.15, c[1] - r[1] * 1.15, c[2] - r[2] * 1.15],
    hi: [c[0] + r[0] * 1.15, c[1] + r[1] * 1.15, c[2] + r[2] * 1.15],
  };
}

/** The shell cut to a helmet: nothing below the ears, nothing over the face. Returns the shell as added. */
function shellOn(m: Model, sk: Sk, o: { r?: V3; y?: number; z?: number; lip?: number; face?: [number, number]; mat?: Mat; flat?: number } = {}): Shape {
  const P = headP(sk);
  const r = o.r ?? [0.112, 0.108, 0.128];
  const y = o.y ?? 0.115;
  let shell = facetDome(P(0, y, o.z ?? -0.008), r, { flat: o.flat });
  shell = cut(shell, cbox(P(0, (o.lip ?? 0.075) - 0.2, 0), [0.3, 0.2, 0.3], 0.002));
  const [fw, fh] = o.face ?? [0.082, 0.036];
  shell = cut(shell, cbox(P(0, (o.lip ?? 0.075) + 0.004, 0.14), [fw, fh, 0.08], 0.016));
  // Hollow: the head and hood live inside.
  shell = cut(shell, ellipsoid(P(0, y - 0.014, -0.006), [r[0] - 0.017, r[1] - 0.018, r[2] - 0.019]));
  m.add(shell, o.mat ?? carbon(0.24), B.head, { rigid: true });
  return shell;
}

/** A radio whip with a knob: thick enough that the simplifier keeps it whole. */
function whip(m: Model, a: V3, b: V3, bone: number): void {
  m.add(capsule(a, b, 0.0085), darkSteel, bone, { rigid: true });
  m.add(cyl(a, mix(a, b, 0.2), 0.015, 0.004), gunmetal(0.1), bone, { rigid: true });
  m.add(sphere(b, 0.014), gunmetal(0.1), bone, { rigid: true });
}

/** Side ear cans with a red ring. */
function earCans(m: Model, sk: Sk, o: { x?: number; y?: number; r?: number } = {}): void {
  const P = headP(sk);
  const x = o.x ?? 0.108, y = o.y ?? 0.084, r = o.r ?? 0.037;
  for (const s of sides) {
    m.add(slabOn(frameZ(P(s * (x + 0.006), y, -0.004), [s, 0, 0]), ngon(8, r, r, Math.PI / 8), 0.032, 0.008), gunmetal(0.2), B.head, { rigid: true });
    m.add(cyl(P(s * (x + 0.014), y, -0.004), P(s * (x + 0.03), y, -0.004), r * 0.56, 0.004), darkSteel, B.head, { rigid: true });
    m.add(torus(P(s * (x + 0.027), y, -0.004), [1, 0, 0], r * 0.74, 0.0035), steel, B.head, { rigid: true });
  }
}

export function eliteHelmTrooper(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.24);
  shellOn(m, sk, { mat: plate });
  // The sensor block on the crown: the Rifleman's mark at range.
  m.add(slabOn(frameZ(P(0, 0.234, -0.012), [1, 0, 0]), [[-0.044, -0.022], [0.04, -0.022], [0.052, 0.02], [-0.03, 0.032]], 0.056, 0.008), plate, B.head, { rigid: true });
  m.add(plateBox(P(0, 0.214, -0.01), [0.018, 0.008, 0.09], [0, 0, 0], 0.004), gunmetal(0.15), B.head, { rigid: true });
  inset(m, P(0, 0.245, 0.033), [1, 0, 0], [0, 0.3, 1], 0.03, 0.0065, 0.8);
  m.add(plateBox(P(0, 0.158, 0.108), [0.066, 0.019, 0.022], [-0.26, 0, 0], 0.01), plate, B.head, { rigid: true });
  inset(m, P(0, 0.158, 0.133), [1, 0, 0], [0, 0.25, 1], 0.044, 0.008, 1);
  earCans(m, sk);
  whip(m, P(0.13, 0.1, -0.02), P(0.15, 0.3, -0.06), B.head);
  // The mast: a thick stalk off the left of the crown with a lit block on it, over any head at range.
  m.add(plateBox(P(0.07, 0.268, -0.03), [0.024, 0.078, 0.024], [0, 0, -0.14], 0.008), gunmetal(0.15), B.head, { rigid: true });
  m.add(plateBox(P(0.094, 0.372, -0.03), [0.088, 0.046, 0.05], [0, 0, -0.08], 0.016), plate, B.head, { rigid: true });
  inset(m, P(0.094, 0.372, 0.022), [1, -0.08, 0], [0, 0, 1], 0.1, 0.01, 1);
  // Neck lames.
  for (let i = 0; i < 2; i++) m.add(plateBox(P(0, 0.064 - i * 0.027, -0.11 - i * 0.006), [0.07 - i * 0.01, 0.013, 0.02], [0.2 + i * 0.2, 0, 0], 0.007), i ? gunmetal(0.2) : plate, B.head, { rigid: true });
  groove(m, facetDome(P(0, 0.115, -0.008), [0.112, 0.108, 0.128]), rbox(P(0.045, 0.17, 0), [0.0022, 0.1, 0.2], 0.0006));
}

export function eliteHelmGunner(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.34);
  shellOn(m, sk, { mat: plate, r: [0.118, 0.104, 0.13], face: [0.084, 0.04] });
  m.add(plateBox(P(0, 0.162, 0.108), [0.088, 0.022, 0.026], [-0.3, 0, 0], 0.012), plate, B.head, { rigid: true });
  // Two brow optics: twin red points above the face.
  for (const s of sides) {
    m.add(plateBox(P(s * 0.036, 0.163, 0.133), [0.02, 0.013, 0.008], [-0.3, 0, s * 0.2], 0.005), darkSteel, B.head, { rigid: true });
    m.add(plateBox(P(s * 0.036, 0.163, 0.141), [0.012, 0.0055, 0.004], [-0.3, 0, s * 0.2], 0.002), redGlow(1), B.head, { rigid: true });
    // Cheek flares.
    m.add(slabOn(frameZ(P(s * 0.108, 0.05, 0.034), [s, 0, 0.25]), [[-0.05, 0.05], [0.045, 0.05], [0.035, -0.012], [-0.01, -0.042], [-0.046, -0.005]], 0.022, 0.007), plate, B.head, { rigid: true });
    stud(m, P(s * 0.122, 0.082, 0.04), B.head, 0.0075);
  }
  m.add(plateBox(P(0, 0.224, -0.012), [0.03, 0.011, 0.085], [0, 0, 0], 0.007), gunmetal(0.2), B.head, { rigid: true });
}

export function eliteHelmLmg(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.14);
  shellOn(m, sk, { mat: plate, r: [0.12, 0.098, 0.134], flat: 0.74, face: [0.086, 0.038] });
  // A flat slab of a crown and flared skirts down the sides and nape: a broad low head at range.
  m.add(cbox(P(0, 0.19, -0.014), [0.086, 0.016, 0.092], 0.012), gunmetal(0.12), B.head, { rigid: true });
  for (const s of sides) {
    m.add(plateBox(P(s * 0.128, 0.083, -0.014), [0.018, 0.04, 0.09], [0, 0, s * 0.55], 0.012), plate, B.head, { rigid: true });
    inset(m, P(s * 0.147, 0.086, -0.014), [0, 0, 1], [s, 0.55, 0], 0.09, 0.007, 0.8);
  }
  m.add(plateBox(P(0, 0.065, -0.13), [0.082, 0.038, 0.018], [0.55, 0, 0], 0.012), plate, B.head, { rigid: true });
  // A thick brow with a lit bar the width of the face.
  m.add(plateBox(P(0, 0.152, 0.11), [0.096, 0.017, 0.024], [-0.2, 0, 0], 0.01), plate, B.head, { rigid: true });
  inset(m, P(0, 0.157, 0.1345), [1, 0, 0], [0, 0.199, 0.98], 0.11, 0.009, 0.9);
}

export function eliteHelmRocketeer(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.18);
  shellOn(m, sk, { mat: plate });
  // A ranging box over the right eye, a long lens in it.
  m.add(slabOn(frameZ(P(-0.13, 0.13, 0.02), [-1, 0, 0]), [[-0.07, -0.032], [0.052, -0.036], [0.07, 0.006], [0.04, 0.036], [-0.062, 0.03]], 0.042, 0.009), plate, B.head, { rigid: true });
  m.add(cyl(P(-0.13, 0.13, 0.05), P(-0.128, 0.128, 0.128), 0.025, 0.005), gunmetal(0.15), B.head, { rigid: true });
  m.add(torus(P(-0.128, 0.128, 0.128), [0, 0, 1], 0.019, 0.0045), steel, B.head, { rigid: true });
  m.add(sphere(P(-0.128, 0.128, 0.124), 0.0155), redGlow(1), B.head, { rigid: true });
  inset(m, P(-0.153, 0.13, -0.006), [0, 0, 1], [-1, 0, 0], 0.06, 0.007, 0.9);
  m.add(plateBox(P(0, 0.162, 0.107), [0.062, 0.016, 0.02], [-0.28, 0, 0], 0.008), plate, B.head, { rigid: true });
  m.add(cyl(P(0.108, 0.084, -0.004), P(0.136, 0.084, -0.004), 0.034, 0.008), gunmetal(0.2), B.head, { rigid: true });
  whip(m, P(0.128, 0.11, -0.03), P(0.158, 0.33, -0.1), B.head);
}

export function eliteHelmFlamer(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.16, 0x17181a);
  // A sealed hazard hood: the whole head in a faceted casing, three red slats across the face.
  let hoodShell = facetDome(P(0, 0.095, 0.006), [0.122, 0.136, 0.138]);
  hoodShell = cut(hoodShell, cbox(P(0, -0.1, 0), [0.3, 0.14, 0.3], 0.002));
  hoodShell = cut(hoodShell, ellipsoid(P(0, 0.092, 0.0), [0.1, 0.114, 0.112]));
  m.add(hoodShell, plate, B.head, { rigid: true });
  m.add(slab(P(0, 0.098, 0.128), [[-0.074, 0.042], [0.074, 0.042], [0.064, -0.034], [-0.064, -0.034]], 0.024, [0, 0, 0], 0.01), gunmetal(0.15), B.head, { rigid: true });
  for (let i = 0; i < 3; i++) m.add(cbox(P(0, 0.12 - i * 0.022, 0.141), [0.056 - i * 0.004, 0.0052, 0.006], 0.0025), redGlow(1), B.head, { rigid: true });
  // Intake snout and two canisters under the chin.
  m.add(plateBox(P(0, 0.026, 0.124), [0.034, 0.026, 0.026], [0.2, 0, 0], 0.012), plate, B.head, { rigid: true });
  for (const s of sides) {
    m.add(cyl(P(s * 0.048, 0.022, 0.108), P(s * 0.082, -0.012, 0.128), 0.026, 0.006), tankPaint(), B.head, { rigid: true });
    m.add(torus(P(s * 0.076, -0.006, 0.124), norm([s * 0.65, -0.65, 0.4]), 0.02, 0.0045), steel, B.head, { rigid: true });
  }
  m.add(plateBox(P(0, 0.224, -0.01), [0.024, 0.014, 0.096], [0, 0, 0], 0.008), gunmetal(0.15), B.head, { rigid: true });
}

export function eliteHelmRiot(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.3);
  // A closed siege helm: a wedge face with one recessed red slit.
  let shell = facetDome(P(0, 0.11, -0.004), [0.12, 0.12, 0.132]);
  shell = cut(shell, cbox(P(0, -0.08, 0), [0.3, 0.12, 0.3], 0.002));
  shell = cut(shell, ellipsoid(P(0, 0.1, -0.002), [0.098, 0.102, 0.11]));
  m.add(shell, plate, B.head, { rigid: true });
  for (const s of sides) {
    m.add(slab(P(s * 0.042, 0.062, 0.122), [[-s * 0.042, 0.016], [s * 0.04, 0.012], [s * 0.05, -0.026], [s * 0.016, -0.056], [-s * 0.042, -0.06]], 0.024, [0, s * 0.42, 0], 0.008), plate, B.head, { rigid: true });
    m.add(cyl(P(s * 0.1, 0.08, -0.004), P(s * 0.138, 0.08, -0.004), 0.032, 0.008), gunmetal(0.2), B.head, { rigid: true });
  }
  m.cut(cbox(P(0, 0.095, 0.13), [0.068, 0.012, 0.03], 0.003), { mat: rubber });
  m.add(cbox(P(0, 0.095, 0.11), [0.062, 0.0072, 0.016], 0.002), redGlow(1), B.head, { rigid: true });
  m.add(plateBox(P(0, 0.136, 0.115), [0.082, 0.016, 0.022], [-0.35, 0, 0], 0.009), plate, B.head, { rigid: true });
  m.add(slabOn(frameZ(P(0, 0.222, -0.012), [1, 0, 0]), [[-0.1, -0.012], [0.1, -0.012], [0.06, 0.028], [-0.07, 0.024]], 0.02, 0.005), gunmetal(0.2), B.head, { rigid: true });
}

export function eliteHelmBrute(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.34);
  shellOn(m, sk, { mat: plate, r: [0.122, 0.108, 0.134], lip: 0.07, face: [0.08, 0.044] });
  m.add(slabOn(frameZ(P(0, 0.238, -0.012), [1, 0, 0]), [[-0.05, -0.028], [0.046, -0.028], [0.062, 0.022], [-0.036, 0.036]], 0.062, 0.01), plate, B.head, { rigid: true });
  m.add(plateBox(P(0, 0.164, 0.11), [0.092, 0.024, 0.028], [-0.28, 0, 0], 0.012), plate, B.head, { rigid: true });
  inset(m, P(0, 0.166, 0.142), [1, 0, 0], [0, 0.28, 1], 0.04, 0.008, 1);
  for (const s of sides) m.add(slabOn(frameZ(P(s * 0.116, 0.06, 0.008), [s, 0, 0]), [[-0.062, 0.06], [0.056, 0.06], [0.05, -0.022], [0.012, -0.058], [-0.056, -0.012]], 0.026, 0.009), plate, B.head, { rigid: true });
  earCans(m, sk, { x: 0.126, r: 0.032 });
}

export function eliteVisorSmg(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.2);
  const skullIn = ellipsoid(P(0, 0.1, -0.006), [0.08, 0.092, 0.095]);
  // A thick angular visor band across the brow, over the lenses.
  m.add(cut(slab(P(0, 0.124, 0.092), [[-0.09, 0.016], [-0.026, 0.032], [0.026, 0.032], [0.09, 0.016], [0.078, -0.016], [0.014, -0.012], [0, -0.004], [-0.014, -0.012], [-0.078, -0.016]], 0.05, [-0.14, 0, 0], 0.012), skullIn), plate, B.head, { rigid: true });
  inset(m, P(0, 0.132, 0.121), [1, 0, 0], [0, 0.14, 1], 0.075, 0.0075, 0.9);
  // Temple blocks and a squared drum of a cap down over the crown: a flat-topped head at range.
  for (const s of sides) {
    m.add(cut(cbox(P(s * 0.094, 0.11, 0.012), [0.022, 0.034, 0.07], 0.012), skullIn), gunmetal(0.2), B.head, { rigid: true });
    inset(m, P(s * 0.117, 0.11, 0.012), [0, 0, 1], [s, 0, 0], 0.07, 0.006, 0.7);
  }
  m.add(cut(cbox(P(0, 0.2, -0.016), [0.074, 0.058, 0.082], 0.026), skullIn), plate, B.head, { rigid: true });
  // One swept, blunt dorsal ridge. Its red leading edge is still visible straight on.
  const fin = frameZ(P(0, 0.24, -0.01), [1, 0, 0]);
  m.add(slabOn(fin, [[-0.08, -0.035], [-0.052, 0.038], [0.052, 0.11], [0.19, 0.11], [0.126, 0.022], [0.052, -0.034]], 0.066, 0.013), plate, B.head, { rigid: true });
  m.add(slabOn(fin, [[-0.079, -0.01], [-0.056, 0.045], [0.05, 0.12], [0.19, 0.12], [0.174, 0.093], [0.056, 0.093]], 0.074, 0.008), carbon(0.08, 0xcb2428), B.head, { rigid: true });
  for (const s of sides) {
    inset(m, P(s * 0.033, 0.294, -0.09), [0, 0.24, -1], [s, 0, 0], 0.084, 0.009, 0.8);
    stud(m, P(s * 0.034, 0.267, -0.042), B.head, 0.008);
  }
  inset(m, P(0, 0.215, 0.066), [1, 0, 0], [0, 0, 1], 0.06, 0.0065, 0.8);
}

export function eliteHelmAdvisor(m: Model, sk: Sk): void {
  const P = headP(sk);
  const plate = carbon(0.1, 0x1c212a);
  const h = sk.pos[B.head]!;
  // A broad faceted wedge. Its lower edge is a W seen from the front: a point down between the eyes, up over the brows,
  // down again to guard the temples, and a swept tail behind.
  const dome = facetDome(P(0, 0.15, -0.012), [0.265, 0.1, 0.19], { flat: 0.78 });
  const shell: Shape = {
    f: (x, y, z) => {
      const ax = Math.abs(x - h[0]);
      const forward = z - h[2];
      const front = ax < 0.052 ? 0.118 + ax * 0.78 : 0.159 - Math.min(1, (ax - 0.052) / 0.18) * 0.05;
      const back = Math.max(0, Math.min(1, (0.02 - forward) / 0.12));
      const lip = h[1] + front + (0.13 - front) * back;
      return Math.max(dome.f(x, y, z), lip - y);
    },
    lo: dome.lo,
    hi: dome.hi,
  };
  m.add(cut(shell, ellipsoid(P(0, 0.095, -0.006), [0.092, 0.106, 0.108])), plate, B.head, { rigid: true });
  // The ridge from brow to nape, and its prow.
  m.add(slabOn(frameZ(P(0, 0.228, -0.012), [1, 0, 0]), [[-0.14, -0.004], [-0.06, -0.012], [0.12, -0.012], [0.09, 0.022], [-0.05, 0.034]], 0.022, 0.007), gunmetal(0.1), B.head, { rigid: true });
  // A flat sensor bar proud of the brow: painted straight onto the curved dome, across its ridge, the line came out torn.
  const brow = norm([0, 0.35, 0.94]);
  const bar = P(0, 0.168, 0.152);
  m.add(plateBox(bar, [0.044, 0.014, 0.014], [-0.36, 0, 0], 0.006), gunmetal(0.15), B.head, { rigid: true });
  inset(m, add(bar, scale(brow, 0.014)), [1, 0, 0], brow, 0.062, 0.009, 1);
  for (const s of sides) {
    inset(m, P(s * 0.252, 0.158, -0.012), [0, 0.15, 1], [s, 0.2, 0], 0.1, 0.0085, 0.8);
    stud(m, P(s * 0.22, 0.15, 0.08), B.head, 0.009);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The eleven
// ---------------------------------------------------------------------------------------------------------------------

/** Rifleman: the base soldier of the faction. Gas mask, sensor-block helmet, relay pack and antenna. */
function elite_trooper(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 1.04);
  torsoArmour(m, b, { open: true });
  belt(m, b, { pouches: 2 });
  harness(m, b);
  for (const s of sides) {
    pauldron(m, sk, s, { size: 0.8, tiers: 0, paint: s > 0 ? 0x812127 : undefined });
    armArmour(m, b, sk, s, { piston: s < 0, bicep: s < 0 });
    legArmour(m, b, sk, s);
  }
  ruinedArm(b.inner, sk, 1, 1.0);
  collar(m, sk, { r: 0.1, h: 0.032 });
  const zb = b.back(1.36) - 0.07;
  relayPack(m, [0, 1.36, zb], [0.092, 0.1, 0.046]);
  whip(m, [0.07, 1.45, zb - 0.01], [0.09, 1.84, zb - 0.07], B.chest);
  bloodLine(m, [[-0.075, 1.4, zb], [-0.11, 1.5, zb + 0.05], [-0.085, 1.56, -0.03], [-0.062, 1.565, 0.03]], B.chest, 0.012);
  cable(m, [[0.05, 1.28, zb], [0.12, 1.2, zb + 0.03], [0.17, 1.2, -0.03], [0.13, 1.27, 0.07]], B.chest, 0.012);
  headRespirator(m, b.inner, sk);
  return b.sockets;
}

/** SMG trooper: the lightest. Stripped legs with bare struts, one bare ruined arm, a squared visor cap. */
function elite_smg(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 0.86);
  torsoArmour(m, b, { size: 0.84, open: true, belly: 2, blood: 0.3 });
  belt(m, b, { pouches: 1, tassets: false });
  harness(m, b);
  // No shoulder plate on either side (his outline: narrow, bare). The right is ruined meat with a port in it and pistons down it.
  const { upper, fore } = sk.armBones(-1);
  const U = sk.pos[upper]!, F = sk.pos[fore]!;
  bared(b.inner, cone(add(U, [-0.005, -0.012, 0]), mix(U, F, 0.7), 0.062, 0.043), upper, torus(mix(U, F, 0.72), norm(sub(F, U)), 0.04, 0.008));
  bared(b.inner, sphere(add(U, [-0.012, 0.006, 0]), 0.064), upper);
  port(b.inner, add(U, [-0.066, 0.016, 0.008]), [-1, 0.45, 0.1], upper, 0.022, true);
  stitches(b.inner, add(U, [-0.052, -0.02, 0.046]), add(mix(U, F, 0.62), [-0.034, 0, 0.032]), [-0.6, 0.1, 0.8], upper, 7, 0.012);
  piston(b.inner, add(U, [-0.06, -0.03, -0.045]), add(mix(U, F, 0.92), [-0.05, 0, -0.04]), upper, 0.01);
  bloodLine(b.inner, [add(U, [-0.075, 0.025, 0.008]), add(U, [-0.06, 0.09, -0.04])], upper, 0.011, [true, false]);
  bloodLine(b.inner, [add(U, [-0.06, 0.09, -0.04]), [-0.08, 1.56, -0.08], [-0.04, 1.5, -0.13]], B.chest, 0.011, [false, true]);
  armArmour(m, b, sk, 1, { q: 0.74, bicep: 'bandOnly', cuff: 0xd12a29 });
  armArmour(m, b, sk, -1, { q: 0.7, bicep: 'bandOnly', piston: true, cuff: 0xd12a29 });
  for (const s of sides) {
    // No thigh plate and a short shin: knee pads, bare hydraulic struts down the calf, crimson cables behind the knee.
    legArmour(m, b, sk, s, { q: 0.66, thigh: false, shin: false });
    const { thigh, shin, foot } = sk.legBones(s);
    const T = sk.pos[thigh]!, K = sk.pos[shin]!, A = sk.pos[foot]!;
    piston(m, add(K, [s * 0.056, -0.025, -0.028]), add(A, [s * 0.05, 0.15, -0.03]), shin, 0.0135);
    piston(m, add(K, [s * 0.012, -0.04, -0.072]), add(A, [0, 0.14, -0.066]), shin, 0.0105);
    m.add(cyl(add(K, [s * 0.05, 0, 0]), add(K, [s * 0.082, 0, 0]), 0.03, 0.006), gunmetal(0.2), shin, { rigid: true });
    stud(m, add(K, [s * 0.085, 0, 0]), shin, 0.009);
    bloodLine(m, [add(mix(T, K, 0.82), [-s * 0.02, 0, -0.065]), add(K, [-s * 0.03, -0.01, -0.092]), add(K, [-s * 0.016, -0.12, -0.066])], shin, 0.0092);
    m.add(plateBox(add(mix(K, A, 0.5), [0, 0, 0.056]), [0.038, 0.12, 0.016], [-0.02, 0, 0], 0.01), carbon(0.12, 0xb21c26), shin, { rigid: true });
    inset(m, add(mix(K, A, 0.5), [0, 0.01, 0.074]), [0, 1, 0], [0, 0, 1], 0.18, 0.012, 0.9);
    m.add(padOn(b.under, 0.014, rbox(mix(T, K, 0.4), [0.12, 0.012, 0.16], 0.002), 0.002), strapMat(), thigh);
    const ox = outerThigh(b, sk, s, mix(T, K, 0.4)[1]);
    m.add(plateBox([ox + s * 0.008, mix(T, K, 0.4)[1] - 0.03, 0.006], [0.016, 0.062, 0.03], [0, 0, s * 0.06], 0.008), carbon(0.15), thigh, { rigid: true });
  }
  collar(m, sk, { r: 0.085, h: 0.02, y: 1.515 });
  // A small flat compute slate high on the back, wired up into the neck.
  const zb = b.back(1.38) - 0.045;
  relayPack(m, [0, 1.38, zb], [0.062, 0.07, 0.026], { lines: 2 });
  cable(m, [[-0.04, 1.42, zb], [-0.06, 1.52, zb + 0.02], [-0.035, 1.58, -0.07]], B.chest, 0.01);
  cable(m, [[0.04, 1.42, zb], [0.06, 1.52, zb + 0.02], [0.035, 1.58, -0.07]], B.chest, 0.01);
  headSewn(b.inner, m, sk);
  return b.sockets;
}

/** Light machine gunner: a wide flat helmet, a broken full mask, a feed brace over the right shoulder, a coolant line. */
function elite_lmg(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 1.14);
  torsoArmour(m, b, { size: 1.04, open: true });
  belt(m, b, { pouches: 2 });
  harness(m, b);
  // Counterweight to the low left box: one tall, canted shoulder with a ribbed brass face.
  // Leave the other shoulder bare so the step between them survives a head-on view.
  const shoulder = sk.pos[B.upperArmR]!;
  const guard = (x: number, y: number, z: number) => add(shoulder, [-x, y, z]);
  const bronze = carbon(0.12, 0x905d34);
  m.add(slab(shoulder, [[0.052, 0.048], [-0.046, 0.23], [-0.195, 0.206], [-0.263, 0.126], [-0.222, -0.116], [-0.118, -0.174], [0.01, -0.072]], 0.26, [0, 0, 0], 0.038), carbon(), B.upperArmR, { rigid: true });
  for (const f of sides) {
    m.add(slab(guard(0.133, 0.061, f * 0.13), [[0.092, 0.094], [-0.034, 0.116], [-0.09, 0.06], [-0.064, -0.105], [0.048, -0.132]], 0.032, [0, 0, 0], 0.012), bronze, B.upperArmR, { rigid: true });
    for (let i = 0; i < 3; i++) m.add(plateBox(guard(0.131, 0.105 - i * 0.044, f * 0.148), [0.06, 0.012, 0.01], [0, 0, 0.18], 0.006), carbon(), B.upperArmR, { rigid: true });
  }
  m.add(plateBox(guard(0.239, 0.01, 0), [0.026, 0.102, 0.089], [0, 0, 0.16], 0.014), bronze, B.upperArmR, { rigid: true });
  inset(m, guard(0.265, 0.01, 0), [0, 0, 1], [-1, -0.16, 0], 0.134, 0.016, 1);
  for (const s of sides) {
    armArmour(m, b, sk, s, { q: 1.08, bicep: s < 0 });
    legArmour(m, b, sk, s, { q: 1.08 });
  }
  ruinedArm(b.inner, sk, 1, 1.08);
  collar(m, sk, { r: 0.108, h: 0.034 });
  // The right-shoulder feed brace: a bolted rail from back box over the shoulder, red-lit.
  const U = sk.pos[B.upperArmR]!;
  m.add(band(spline([[-0.1, 1.38, -0.2], [-0.15, 1.56, -0.13], [U[0] - 0.01, U[1] + 0.12, -0.005], [-0.17, 1.55, 0.1], [-0.12, 1.45, 0.17]], 26), 0.05, 0.026, [0, 0, -1]), gunmetal(0.2), B.chest);
  inset(m, [U[0] - 0.012, U[1] + 0.138, -0.005], [0, 0, 1], [0, 1, 0], 0.07, 0.008, 0.9);
  for (const p of [[-0.14, 1.57, -0.12], [-0.17, 1.55, 0.1]] as V3[]) stud(m, p, B.chest, 0.009);
  const zb = b.back(1.3) - 0.075;
  m.add(cbox([-0.035, 1.28, zb], [0.12, 0.115, 0.062], 0.024), carbon(0.15), B.chest, { rigid: true });
  inset(m, [-0.105, 1.28, zb - 0.062], [0, 1, 0], [0, 0, -1], 0.13, 0.009, 1);
  for (let i = 0; i < 3; i++) m.add(cbox([0.025, 1.34 - i * 0.045, zb - 0.062], [0.045, 0.014, 0.012], 0.005), gunmetal(0.15), B.chest, { rigid: true });
  // The ammunition box slung out past his left hip, its belt coming up over it: his outline at range. Behind the hip: in
  // the rest pose his left hand hangs just ahead of it, and touching pieces are welded into one skin.
  m.add(cbox([0.4, 0.86, -0.215], [0.14, 0.185, 0.105], 0.042), carbon(0.15), B.hips, { rigid: true });
  m.add(cbox([0.4, 1.054, -0.215], [0.112, 0.022, 0.082], 0.011), gunmetal(0.12), B.hips, { rigid: true });
  m.add(cbox([0.4, 0.86, -0.104], [0.098, 0.128, 0.011], 0.008), bronze, B.hips, { rigid: true });
  for (const y of [0.73, 0.99]) m.paint(cbox([0.4, y, -0.215], [0.15, 0.026, 0.12], 0.005), bronze, 0.002);
  for (const x of [0.342, 0.458]) {
    m.add(plateBox([x, 0.86, -0.094], [0.015, 0.128, 0.012], [0, 0, 0], 0.008), carbon(), B.hips, { rigid: true });
    for (const y of [0.768, 0.952]) stud(m, [x, y, -0.082], B.hips, 0.009);
  }
  inset(m, [0.4, 0.86, -0.092], [0, 1, 0], [0, 0, 1], 0.2, 0.014, 1);
  m.add(cbox([0.23, 0.97, -0.17], [0.06, 0.036, 0.055], 0.013), gunmetal(0.2), B.hips, { rigid: true });
  // A continuous dark web under the brass, tied off on the lid and the back of the belt.
  const web = spline([[0.4, 1.062, -0.215], [0.35, 1.115, -0.202], [0.272, 1.126, -0.178], [0.19, 1.076, -0.155], [0.148, 1.015, -0.148]], 12);
  m.add(band(web, 0.055, 0.024, [0, 1, 0]), webbing(), B.hips, { rigid: true });
  for (let i = 0; i < 6; i++) {
    const c = web[1 + i * 2]!;
    m.add(cyl(add(c, [0, 0, -0.046]), add(c, [0, 0, 0.042]), 0.0155, 0.004), brass, B.hips, { rigid: true });
  }
  // Coolant from a rib port round to the front.
  port(m, [-0.185, 1.22, 0.04], [-1, 0, 0.35], B.chest, 0.022, true);
  bloodLine(m, [[-0.2, 1.22, 0.046], [-0.24, 1.16, 0.09], [-0.18, 1.12, 0.17], [-0.1, 1.16, 0.19]], B.chest, 0.014);
  cable(m, [[-0.1, 1.36, zb], [-0.2, 1.3, zb + 0.05], [-0.21, 1.23, 0.0], [-0.19, 1.22, 0.04]], B.chest, 0.014);
  headMask(m, b.inner, sk);
  return b.sockets;
}

/**
 * A bomb-suit collar: a thick wall flaring up round the neck to the ears, highest behind, open at the front for the face.
 * Narrow where it stands between the shoulder plates and wide only above them: through them, each carved the other and
 * the skin came out smeared. One solid block with the shoulders at range, never two things standing apart.
 */
function blastCollar(m: Model): void {
  const plate = carbon(0.24, 0xa2181e);
  const ring = (y: number, rx: number, rz: number, h: number, ch: number): Shape => at(frameZ([0, y, -0.012], [0, 1, 0]), prism(ngon(8, rx, rz, Math.PI / 8), h, ch));
  const inside = ring(1.64, 0.17, 0.158, 0.5, 0.004);
  const face = cbox([0, 1.72, 0.2], [0.112, 0.16, 0.12], 0.03);
  // The foot between the shoulders, and the flared wall above them: its top falls away toward the front.
  m.add(cut(cut(ring(1.565, 0.194, 0.19, 0.11, 0.016), inside), face), plate, B.chest, { rigid: true });
  let wall = cut(ring(1.678, 0.236, 0.21, 0.126, 0.026), inside);
  wall = cut(wall, at(frameE([0, 1.835, 0.13], 0.42, 0, 0), cbox([0, 0, 0], [0.4, 0.11, 0.2], 0.004)));
  m.add(cut(wall, face), plate, B.chest, { rigid: true });
  for (const s of sides) {
    // A bolted plate on each side and a lit line down each front edge.
    m.add(plateBox([s * 0.232, 1.672, -0.024], [0.018, 0.048, 0.088], [0, 0, 0], 0.012), gunmetal(0.2), B.chest, { rigid: true });
    for (const z of [-0.08, 0.032]) stud(m, [s * 0.252, 1.69, z], B.chest, 0.009);
    inset(m, [s * 0.152, 1.67, 0.178], [0, 1, 0], [s * 0.4, 0, 0.92], 0.07, 0.011, 1);
  }
  m.add(plateBox([0, 1.515, 0.176], [0.12, 0.024, 0.028], [-0.25, 0, 0], 0.012), plate, B.chest, { rigid: true });
}

/** Breacher: huge shoulders in a bomb-suit collar, a ram across his back, a rack of shells, the steel jaw. */
function elite_gunner(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 1.22, { blood: 0.3 });
  torsoArmour(m, b, { size: 1.12, open: true, blood: 0.42 });
  belt(m, b, { pouches: 2 });
  harness(m, b, { x: 0.12 });
  for (const s of sides) {
    // Low, squared-off shoulders, with a continuous red band wrapping the corner of each block.
    const { upper } = sk.armBones(s);
    const U = sk.pos[upper]!;
    const cap = (x: number, y: number, z: number) => add(U, [s * x, y, z]);
    m.add(plateBox(cap(0.092, -0.018, 0), [0.168, 0.145, 0.153], [0, 0, 0], 0.042), carbon(0.24, 0x98171c), upper, { rigid: true });
    m.add(plateBox(cap(0.126, -0.103, 0), [0.14, 0.076, 0.157], [0, 0, 0], 0.032), carbon(0.36), upper, { rigid: true });
    m.add(plateBox(cap(0.11, 0.124, 0), [0.111, 0.017, 0.102], [0, 0, 0], 0.012), gunmetal(), upper, { rigid: true });
    for (const y of [-0.08, -0.127]) inset(m, cap(0.267, y, 0), [0, 0, 1], [s, 0, 0], 0.18, 0.014, 1);
    // Two black slash marks on the red band, repeated on the outside of the arm.
    for (const i of [-1, 1]) {
      stud(m, cap(0.118 + i * 0.086, 0.03, 0.154), upper, 0.011);
      m.paint(plateBox(cap(0.118 + i * 0.022, 0.031, 0.151), [0.011, 0.06, 0.009], [0, 0, -s * 0.44], 0.002), carbon(), 0.002);
      m.paint(plateBox(cap(0.259, 0.031, i * 0.022), [0.009, 0.06, 0.011], [0.44, 0, 0], 0.002), carbon(), 0.002);
    }
    armArmour(m, b, sk, s, { q: 1.18, piston: true, blood: 0.4, bicep: s < 0 });
    legArmour(m, b, sk, s, { q: 1.16, knee: 0x9e171b });
  }
  ruinedArm(b.inner, sk, 1, 1.18, { tube: false });
  const blast = m.edits.length;
  blastCollar(m);
  markShell(m, blast, 'collar');
  // The shell rack: a red-lined rail of stubby shells slung across the belly.
  const y = 1.155, z = b.front(y) + 0.045;
  m.add(plateBox([0, y - 0.03, z - 0.016], [0.15 * b.W, 0.012, 0.016], [0, 0, 0.1], 0.005), gunmetal(0.3), B.spine, { rigid: true });
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.039;
    const yy = y + x * 0.1;
    const zz = z - Math.abs(i) * 0.0065;
    m.add(cyl([x, yy - 0.035, zz], [x, yy + 0.026, zz], 0.0138, 0.003), carbon(0.1, 0x2a0d0c), B.spine, { rigid: true });
    m.add(cyl([x, yy + 0.026, zz], [x, yy + 0.043, zz], 0.0144, 0.002), brass, B.spine, { rigid: true });
  }
  inset(m, [0, y - 0.062, z - 0.008], [1, 0.1, 0], [0, 0, 1], 0.14, 0.0075, 0.8);
  const zb = b.back(1.3) - 0.07;
  m.add(cbox([0, 1.27, zb], [0.12, 0.1, 0.05], 0.022), carbon(0.3), B.chest, { rigid: true });
  for (const s of sides) {
    m.add(cyl([s * 0.055, 1.16, zb - 0.03], [s * 0.055, 1.42, zb - 0.03], 0.038, 0.012), tankPaint(), B.chest, { rigid: true });
    inset(m, [s * 0.055, 1.31, zb - 0.07], [0, 1, 0], [0, 0, -1], 0.1, 0.007, 0.8);
    cable(m, [[s * 0.055, 1.43, zb - 0.03], [s * 0.1, 1.55, zb + 0.03], [s * 0.09, 1.58, -0.02], [s * 0.065, 1.56, 0.05]], B.chest, 0.016);
  }
  headJaw(b.inner, m, sk);
  return b.sockets;
}

/** Heavy gunner: a walking bunker. A gorget that swallows the neck, slat skirt, forearm slabs, spine cables. */
function elite_brute(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 1.5, { blood: 0.3 });
  const plate = carbon(0.36);
  torsoArmour(m, b, { size: 1.4, belly: 3, blood: 0.42 });
  const breast = m.edits.length;
  // A second, bigger breast slab over the first.
  const z = b.front(1.38) + 0.062;
  m.add(slab([0, 1.375, z], [[-0.17, 0.07], [-0.09, 0.115], [0.09, 0.115], [0.17, 0.07], [0.13, -0.04], [0.06, -0.085], [-0.06, -0.085], [-0.13, -0.04]], 0.05, [-0.08, 0, 0], 0.018), plate, B.chest, { rigid: true });
  inset(m, [-0.075, 1.4, z + 0.027], [1, -0.28, 0], [0, 0, 1], 0.07, 0.01, 1);
  inset(m, [0.075, 1.4, z + 0.027], [1, 0.28, 0], [0, 0, 1], 0.07, 0.01, 1);
  for (const [x, y] of [[-0.13, 1.45], [0.13, 1.45], [-0.09, 1.31], [0.09, 1.31]] as const) stud(m, [x, y, z + 0.027], B.chest, 0.011);
  markShell(m, breast, 'front');
  belt(m, b, { pouches: 2, y: 1.0, tassets: false });
  harness(m, b, { x: 0.15 });
  for (const s of sides) {
    // A sloped bunker roof reaching up to the jaw, over a bank of glowing cooling slots.
    const { upper } = sk.armBones(s);
    const U = sk.pos[upper]!;
    const roof = (x: number, y: number, z: number) => add(U, [s * x, y, z]);
    m.add(slab(U, [[-0.096 * s, 0.048], [-0.036 * s, 0.222], [0.084 * s, 0.22], [0.294 * s, 0.095], [0.276 * s, -0.124], [0.144 * s, -0.19], [0, -0.05]], 0.368, [0, 0, 0], 0.048), plate, upper, { rigid: true });
    m.add(plateBox(roof(0.17, 0.176, 0), [0.12, 0.022, 0.147], [0, 0, -s * 0.54], 0.016), carbon(0.15, 0x7c171c), upper, { rigid: true });
    for (const z of [-0.104, 0.104]) {
      m.add(plateBox(roof(0.17, 0.2, z), [0.11, 0.012, 0.016], [0, 0, -s * 0.54], 0.008), gunmetal(), upper, { rigid: true });
    }
    for (const f of sides) {
      m.add(plateBox(roof(0.142, 0.028, f * 0.185), [0.103, 0.084, 0.018], [0, 0, 0], 0.014), gunmetal(0.2), upper, { rigid: true });
      for (let i = -1; i <= 1; i++) inset(m, roof(0.142, 0.028 + i * 0.042, f * 0.204), [1, 0, 0], [0, 0, f], 0.132, 0.013, 0.72);
    }
    for (let i = -1; i <= 1; i++) inset(m, roof(0.286, i * 0.044 - 0.015, 0), [0, 0, 1], [s, -0.08, 0], 0.178, 0.013, 0.72);
    armArmour(m, b, sk, s, { q: 1.5, piston: true, blood: 0.4, bicep: s < 0 });
    if (s > 0) ruinedArm(b.inner, sk, s, 1.45);
    legArmour(m, b, sk, s, { q: 1.45 });
    // Slab forearms: the big gauntlet block of the concept.
    const { fore, hand } = sk.armBones(s);
    const mid = mix(sk.pos[fore]!, sk.pos[hand]!, 0.52);
    m.add(at(frameY(mid, sub(sk.pos[fore]!, sk.pos[hand]!)), cbox([s * 0.056, -0.012, 0], [0.026, 0.08, 0.06], 0.018)), plate, fore, { rigid: true });
    // Greave slabs.
    const { shin, foot } = sk.legBones(s);
    const g = mix(sk.pos[shin]!, sk.pos[foot]!, 0.5);
    m.add(slab([g[0] + s * 0.066, g[1], 0.02], [[-0.05, 0.14], [0.05, 0.14], [0.066, -0.14], [-0.066, -0.14]], 0.036, [0, s * Math.PI / 2, 0], 0.012), plate, shin, { rigid: true });
  }
  // The skirt of slats, front, sides and back, hung from the belt.
  const slat = (a: number, rx: number, rz: number, len: number) => {
    const x = Math.sin(a) * rx, zz = Math.cos(a) * rz - 0.005;
    m.add(at(frameE([x, 0.945 - len / 2, zz], -Math.cos(a) * 0.14, a, Math.sin(a) * 0.12), cbox([0, 0, 0], [0.04, len / 2, 0.011], 0.007)), plate, B.hips, { rigid: true });
    m.add(at(frameE([x * 1.04, 0.94, zz * 1.06], 0, a, 0), cbox([0, 0, 0], [0.042, 0.016, 0.016], 0.006)), gunmetal(0.2), B.hips, { rigid: true });
  };
  for (const a of [0, 0.44, -0.44]) slat(a, 0.2, 0.185, a === 0 ? 0.26 : 0.2);
  for (const a of [1.35, -1.35, 1.82, -1.82]) slat(a, 0.275, 0.19, 0.17);
  for (const a of [Math.PI, Math.PI - 0.45, -Math.PI + 0.45]) slat(a, 0.2, 0.19, 0.2);
  // The gorget: a high thick ring that swallows the neck.
  collar(m, sk, { r: 0.138, h: 0.07, flare: 0.16, y: 1.55, open: 1 });
  m.add(plateBox([0, 1.5, 0.15], [0.075, 0.032, 0.028], [-0.35, 0, 0], 0.014), plate, B.chest, { rigid: true });
  inset(m, [0, 1.5, 0.182], [1, 0, 0], [0, 0.35, 1], 0.06, 0.009, 1);
  markShell(m, m.edits.length - 2, 'collar');
  // Ruined flesh in the gap by the right collarbone, lines into it.
  bared(b.inner, ellipsoid([-0.17, 1.47, 0.09], [0.055, 0.055, 0.045]), B.chest, torus([-0.17, 1.47, 0.1], [-0.3, 0.3, 1], 0.055, 0.012));
  port(b.inner, [-0.172, 1.48, 0.134], [-0.2, 0.3, 1], B.chest, 0.024, true);
  bloodLine(b.inner, [[-0.172, 1.485, 0.145], [-0.2, 1.58, 0.11], [-0.15, 1.66, 0.02], [-0.07, 1.66, -0.02]], B.chest, 0.019);
  bloodLine(b.inner, [[-0.15, 1.45, 0.14], [-0.12, 1.34, 0.21], [-0.07, 1.25, 0.2]], B.chest, 0.014);
  // Spinal cables up the back into the skull, beside the drum the pack carries.
  const zk = b.back(1.4) - 0.03;
  for (const s of sides) cable(m, [[s * 0.09, 1.24, zk], [s * 0.14, 1.46, zk - 0.05], [s * 0.1, 1.64, -0.1], [s * 0.05, 1.67, -0.06]], B.chest, 0.022);
  m.add(cbox([0, 1.3, zk - 0.005], [0.15, 0.17, 0.045], 0.022), gunmetal(0.2), B.chest, { rigid: true });
  headMaw(m, b.inner, sk);
  b.sockets.back = { bone: B.chest, pos: [0, 0.07, zk - 0.12], rot: [0, 0, 0, 1] };
  return b.sockets;
}

/** Ordnance: a servo brace bolted through the left collarbone and a rear pack behind it; a rangefinder eye. */
function elite_rocketeer(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 1.12);
  torsoArmour(m, b, { size: 1.06, open: true });
  belt(m, b, { pouches: 2 });
  harness(m, b);
  pauldron(m, sk, -1, { size: 1.14, tiers: 1, paint: 0x656e79 });
  pauldron(m, sk, 1, { size: 0.84, tiers: 0, line: false });
  for (const s of sides) {
    armArmour(m, b, sk, s, { q: 1.06, piston: s > 0, bicep: s < 0 });
    legArmour(m, b, sk, s, { q: 1.1 });
    // Three short, angled steel bands echo the three uprights above his head.
    const { thigh, shin } = sk.legBones(s);
    const mid = sk.on(thigh, shin, 0.46, 0, 0, 0);
    const z = hitOn(b.under, [mid[0], mid[1], 0.5], [0, 0, -1])[2];
    for (let i = -1; i <= 1; i++) m.paint(plateBox(add(mid, [s * 0.013, i * 0.053, z + 0.014]), [0.096, 0.015, 0.05], [0, s * 0.2, s * 0.38], 0.002), carbon(0.15, i ? 0x85878a : 0xb01e22), 0.002);
  }
  ruinedArm(b.inner, sk, 1, 1.06, { tube: false });
  collar(m, sk, { r: 0.1, h: 0.03 });
  // The brace: a jointed strut from the back plate over the left shoulder, bolted into the collarbone.
  const U = sk.pos[B.upperArmL]!;
  const p0: V3 = [0.09, 1.34, -0.19], p1: V3 = [0.2, U[1] + 0.13, -0.08], p2: V3 = [0.17, U[1] + 0.1, 0.09], p3: V3 = [0.105, 1.47, 0.15];
  for (const [a, c] of [[p0, p1], [p1, p2], [p2, p3]] as const) m.add(capsule(a, c, 0.022), gunmetal(0.3), B.chest, { rigid: true });
  for (const j of [p1, p2]) {
    m.add(cyl(sub(j, [0.034, 0, 0]), add(j, [0.034, 0, 0]), 0.031, 0.008), carbon(0.2), B.chest, { rigid: true });
    inset(m, add(j, [0.035, 0, 0]), [0, 0, 1], [1, 0, 0], 0.03, 0.007, 0.9);
  }
  piston(m, [0.13, 1.4, -0.2], [0.21, U[1] + 0.11, -0.06], B.chest, 0.013);
  port(m, p3, [0.15, 0.3, 1], B.chest, 0.028, true);
  bloodLine(m, [add(p3, [-0.025, 0, 0.012]), [0.05, 1.54, 0.12], [0.065, 1.58, 0.05]], B.chest, 0.011);
  const zb = b.back(1.3) - 0.03;
  m.add(cbox([0, 1.28, zb], [0.13, 0.14, 0.03], 0.015), gunmetal(0.15), B.chest, { rigid: true });
  headBraced(b.inner, m, sk, 'ranger');
  b.sockets.back = { bone: B.chest, pos: [0, 0.06, zb - 0.072], rot: [0, 0, 0, 1] };
  return b.sockets;
}

/**
 * Marksman: tall and lean, a low crested hood with a bill, a short split cape and the long rifle case slung across his
 * back (`characters/elite/kit.ts`), the lens cluster for an eye.
 */
function elite_sniper(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);
  const b = base(m, sk, 0.88);
  torsoArmour(m, b, { size: 0.8, open: true, belly: 2, backless: true });
  belt(m, b, { pouches: 1 });
  harness(m, b);
  for (const s of sides) {
    armArmour(m, b, sk, s, { q: 0.9, line: s > 0 });
    legArmour(m, b, sk, s, { q: 0.8, thigh: false });
  }
  // Shingles cut like feathers. Hang them on each upper arm so the ragged edge rises with his aim.
  for (const s of sides) {
    const { upper } = sk.armBones(s);
    const U = sk.pos[upper]!;
    const mantle = carbon(0.09, 0x42576a);
    m.add(slab(U, [[-0.064 * s, 0.084], [0.048 * s, 0.06], [0.153 * s, -0.016], [0.1 * s, -0.094], [-0.046 * s, -0.043]], 0.2, [0, 0, 0], 0.025), mantle, upper, { rigid: true });
    for (let i = 0; i < 3; i++) {
      const start = add(U, [s * (0.037 + i * 0.024), 0.076 - i * 0.052, 0]);
      const tip = s * (i === 1 ? 0.171 : 0.144);
      m.add(slab(start, [[0, 0], [0.098 * s, -0.042], [tip, -0.131], [s * 0.052, -0.091], [0, -0.054]], 0.23 - i * 0.024, [0, 0, 0], 0.014), i === 1 ? carbon() : mantle, upper, { rigid: true });
    }
  }
  // A short cape, split up the middle, from the shoulders to the small of the back, and a flap over each shoulder.
  const cloak = knit(0.2);
  const zb = b.back(1.4) - 0.02;
  m.add(slab([0, 1.455, zb - 0.004], [[-0.2, 0.05], [0.2, 0.05], [0.18, -0.06], [-0.18, -0.06]], 0.022, [0.06, 0, 0], 0.008), cloak, B.chest, { rigid: true });
  for (const s of sides) {
    m.add(slab([s * 0.1, 1.31, zb - 0.016], [[-0.085, 0.12], [0.088, 0.12], [0.12, -0.14], [0.03, -0.2], [-0.07, -0.1]].map(([x, y]) => [x! * s, y!] as [number, number]), 0.022, [0.09, -s * 0.12, 0], 0.008), cloak, B.chest, { rigid: true });
    m.add(slab([s * 0.2, 1.47, -0.04], [[-0.1, 0.05], [0.075, 0.03], [0.06, -0.12], [-0.04, -0.17]].map(([x, y]) => [x! * s, y!] as [number, number]), 0.016, [0, s * 1.3, 0], 0.006), cloak, B.chest, { rigid: true });
    inset(m, [s * 0.12, 1.45, zb - 0.017], [1, -s * 0.4, 0], [0, 0, -1], 0.075, 0.007, 0.8);
  }
  // The hood: low and flat-topped, a crest along it from brow to nape and a bill jutting past the face.
  const hoodMat = carbon(0.12, 0x42576a);
  let cowl = facetDome(P(0, 0.11, -0.022), [0.132, 0.12, 0.148], { flat: 0.74 });
  cowl = cut(cowl, ellipsoid(P(0, 0.085, 0.004), [0.099, 0.106, 0.116]));
  cowl = cut(cowl, slab(P(0, 0.065, 0.14), [[-0.092, -0.1], [0.092, -0.1], [0.092, 0.045], [0.032, 0.09], [-0.032, 0.09], [-0.092, 0.045]], 0.16, [0, 0, 0], 0.004));
  cowl = cut(cowl, cbox(P(0, -0.12, 0.06), [0.2, 0.1, 0.12], 0.004));
  m.add(cowl, hoodMat, B.head, { rigid: true });
  m.add(slabOn(frameZ(P(0, 0.196, -0.03), [1, 0, 0]), [[-0.125, -0.016], [0.11, -0.016], [0.086, 0.028], [-0.075, 0.03]], 0.03, 0.01), gunmetal(0.15), B.head, { rigid: true });
  m.add(slabOn(frameZ(P(0, 0.19, 0.08), [0, 1, -0.2]), [[-0.098, 0.04], [0.098, 0.04], [0.074, -0.038], [0, -0.082], [-0.074, -0.038]].map(([x, y]) => [y!, x!] as [number, number]), 0.026, 0.009), hoodMat, B.head, { rigid: true });
  collar(m, sk, { r: 0.092, h: 0.026, y: 1.51, mat: cloak });
  relayPack(m, [0.05, 1.28, zb - 0.1], [0.052, 0.062, 0.028]);
  cable(m, [[0.05, 1.34, zb - 0.1], [0.09, 1.48, zb - 0.07], [0.06, 1.58, -0.12]], B.chest, 0.01);
  // Ammunition loops on the left thigh.
  const T = sk.pos[B.thighL]!, K = sk.pos[B.shinL]!;
  for (let i = 0; i < 4; i++) {
    const c = add(mix(T, K, 0.3 + i * 0.08), [0.1, 0, 0]);
    m.add(cyl(add(c, [0, 0, -0.03]), add(c, [0, 0, 0.032]), 0.0095, 0.002), brass, B.thighL, { rigid: true });
  }
  headOptic(b.inner, sk);
  return b.sockets;
}

/** Bulwark: a broad closed exo-torso, the left arm servo-locked, a thick tubed collar. His shield is his silhouette. */
function elite_riot(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 1.28, { blood: 0.24 });
  torsoArmour(m, b, { size: 1.24, belly: 3, blood: 0.34 });
  const z = b.front(1.38) + 0.05;
  m.add(slab([0, 1.34, z], [[-0.12, 0.09], [0.12, 0.09], [0.105, -0.075], [0, -0.11], [-0.105, -0.075]], 0.032, [-0.05, 0, 0], 0.012), carbon(0.34), B.chest, { rigid: true });
  inset(m, [0, 1.37, z + 0.018], [1, 0, 0], [0, 0, 1], 0.11, 0.01, 1);
  belt(m, b, { pouches: 2 });
  harness(m, b, { x: 0.125 });
  for (const s of sides) {
    pauldron(m, sk, s, { size: 1.2, tiers: s < 0 ? 0 : 1, blood: 0.36 });
    armArmour(m, b, sk, s, { q: 1.26, piston: s > 0, bicep: s > 0 });
    legArmour(m, b, sk, s, { q: 1.28 });
  }
  ruinedArm(b.inner, sk, -1, 1.24);
  // Servo lock on the left arm: a thick actuator housing and rods into the shield hand.
  const { upper, fore, hand } = sk.armBones(1);
  const U = sk.pos[upper]!, F = sk.pos[fore]!, H = sk.pos[hand]!;
  m.add(cyl(add(F, [0.06, 0, -0.02]), add(F, [0.105, 0, -0.02]), 0.05, 0.012), gunmetal(0.2), fore, { rigid: true });
  inset(m, add(F, [0.106, 0, -0.02]), [0, 1, 0], [1, 0, 0], 0.045, 0.009, 1);
  piston(m, add(mix(U, F, 0.3), [0.088, 0, -0.045]), add(F, [0.085, -0.01, -0.07]), upper, 0.018);
  piston(m, add(F, [0.08, 0.0, 0.03]), add(mix(F, H, 0.8), [0.062, 0, 0.026]), fore, 0.016);
  collar(m, sk, { r: 0.126, h: 0.055, flare: 0.2, y: 1.53, open: 1 });
  const zb = b.back(1.34) - 0.06;
  m.add(cbox([0, 1.33, zb], [0.15, 0.14, 0.055], 0.026), carbon(0.26), B.chest, { rigid: true });
  inset(m, [0, 1.38, zb - 0.056], [1, 0, 0], [0, 0, -1], 0.17, 0.01, 1);
  for (const s of sides) {
    bloodLine(m, [[s * 0.09, 1.45, zb - 0.02], [s * 0.17, 1.58, zb + 0.07], [s * 0.15, 1.62, 0.04], [s * 0.1, 1.55, 0.1]], B.chest, 0.018);
    cable(m, [[s * 0.06, 1.21, zb - 0.02], [s * 0.15, 1.16, zb + 0.04], [s * 0.2, 1.18, 0.0]], B.chest, 0.018);
  }
  headBraced(b.inner, m, sk, 'brace');
  return b.sockets;
}

/** Corpsman: lit crosses, injector bottles of blood and clear fluid standing over his shoulders, lines to nozzles. */
function elite_warden(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 0.98, { blood: 0.3 });
  torsoArmour(m, b, { size: 0.96, open: true, blood: 0.36 });
  belt(m, b, { pouches: 2 });
  harness(m, b);
  const cross = (c: V3, n: V3, h = 0.07, w = 0.018) => {
    inset(m, c, [0, 1, 0], n, h, w, 1);
    const side: V3 = Math.abs(n[0]) > 0.5 ? [0, 0, 1] : [1, 0, 0];
    inset(m, c, side, n, h, w, 1);
  };
  for (const s of sides) {
    pauldron(m, sk, s, { size: 1, tiers: 1, line: false, paint: 0xc2bcb0 });
    armArmour(m, b, sk, s, { q: 0.98 });
    legArmour(m, b, sk, s, { q: 0.98, knee: 0x98958e });
    const U = sk.pos[s > 0 ? B.upperArmL : B.upperArmR]!;
    cross([U[0] + s * 0.188, U[1] - 0.016, 0], [s, 0.05, 0], 0.076, 0.022);
    cross([U[0] + s * 0.066, U[1] + 0.042, 0.108], [0, 0, 1], 0.066, 0.019);
  }
  // A crimson cross on the belly plate.
  const zc = b.front(1.2) + 0.03;
  m.add(plateBox([0, 1.17, zc], [0.052, 0.052, 0.014], [0, 0, 0], 0.012), carbon(0.4), B.spine, { rigid: true });
  cross([0, 1.17, zc + 0.016], [0, 0, 1], 0.07, 0.018);
  collar(m, sk, { r: 0.096, h: 0.028 });
  // The injector rig: a frame on the back, four bottles in it, lines over to nozzles on the shoulders.
  const zb = b.back(1.32) - 0.055;
  m.add(cbox([0, 1.3, zb], [0.15, 0.13, 0.045], 0.02), carbon(0.24), B.chest, { rigid: true });
  cross([0, 1.27, zb - 0.047], [0, 0, -1], 0.1, 0.026);
  for (const [i, x] of [-0.15, -0.065, 0.065, 0.15].entries()) {
    const out = Math.abs(x) > 0.1;
    const y0 = out ? 1.34 : 1.42, y1 = out ? 1.66 : 1.72;
    const zz = zb - (out ? 0.01 : 0.025);
    const filled = i % 2 === 0;
    m.add(cyl([x, y0, zz], [x, y1, zz], 0.034, 0.012), filled ? fluid : { albedo: [0.3, 0.36, 0.38], rough: 0.08, metal: 0.55, detail: 2 }, B.chest, { rigid: true });
    for (const y of [y0 + 0.01, y1 - 0.01, mix([0, y0, 0], [0, y1, 0], 0.55)[1]]) m.add(torus([x, y, zz], [0, 1, 0], 0.035, 0.0065), gunmetal(0.3), B.chest, { rigid: true });
    m.add(cyl([x, y1, zz], [x, y1 + 0.035, zz], 0.017, 0.004), steel, B.chest, { rigid: true });
  }
  for (const s of sides) {
    const U = sk.pos[s > 0 ? B.upperArmL : B.upperArmR]!;
    const noz: V3 = [U[0] - s * 0.02, U[1] + 0.1, 0.05];
    bloodLine(m, [[s * 0.15, 1.69, zb - 0.01], [s * 0.21, 1.72, -0.1], [s * 0.22, 1.64, 0.0], noz], B.chest, 0.011);
    m.add(cyl(noz, add(noz, [0, -0.04, 0.03]), 0.017, 0.004), gunmetal(0.3), B.chest, { rigid: true });
    cable(m, [[s * 0.065, 1.74, zb - 0.025], [s * 0.05, 1.76, -0.13], [s * 0.04, 1.64, -0.07]], B.chest, 0.009);
  }
  // Instrument roll on the right thigh.
  const T = sk.pos[B.thighR]!, K = sk.pos[B.shinR]!;
  for (let i = 0; i < 3; i++) {
    const c = add(mix(T, K, 0.34), [-0.11, 0, -0.04 + i * 0.036]);
    m.add(capsule(add(c, [0, 0.06, 0]), add(c, [0, -0.05, 0]), 0.0115), i === 1 ? fluid : steel, B.thighR, { rigid: true });
  }
  headTriage(b.inner, m, sk);
  return b.sockets;
}

/** Pyrotech: a sealed ribbed hazard suit, umbilicals from the back tanks into his chest. */
function elite_flamer(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 1.18, { blood: 0.05 });
  // The suit: swollen ribs over the whole body, hands, head and feet left out.
  const suitMat = carbon(0.08, 0x1a1a1b);
  const suited: Base = { ...b, front: (y, x = 0) => b.front(y, x) + 0.018, back: (y, x = 0) => b.back(y, x) - 0.018 };
  torsoArmour(m, suited, { size: 1.06, open: true, backless: true, blood: 0.06 });
  belt(m, suited, { pouches: 1, y: 1.02 });
  harness(m, suited);
  for (const s of sides) {
    // Rounded, insulated sleeves repeat the tanks. A broad oxide band between two black seals.
    const { upper } = sk.armBones(s);
    const cap = sk.p(upper, s * 0.054, -0.014, 0);
    m.add(ellipsoid(cap, [0.139, 0.143, 0.138]), suitMat, upper, { rigid: true });
    m.add(cyl(add(cap, [0, -0.072, 0]), add(cap, [0, 0.027, 0]), 0.15, 0.012), carbon(0.08, 0xc64c17), upper, { rigid: true });
    for (const y of [-0.078, 0.034]) m.add(torus(add(cap, [0, y, 0]), [0, 1, 0], 0.14, 0.012), gunmetal(0.1), upper, { rigid: true });
    inset(m, add(cap, [s * 0.15, -0.024, 0]), [0, 0, 1], [s, 0, 0], 0.084, 0.014, 1);
    armArmour(m, suited, sk, s, { q: 1.2, bracer: true, blood: 0.05, cuff: 0xbc4416 });
    legArmour(m, suited, sk, s, { q: 1.18, blood: 0.05 });
    // Umbilicals: from the tanks round the ribs into ports on the chest.
    const zf = suited.front(1.29, s * 0.09);
    port(m, [s * 0.1, 1.29, zf + 0.012], [s * 0.2, 0, 1], B.chest, 0.026, false);
    cable(m, [[s * 0.1, 1.29, zf + 0.025], [s * 0.2, 1.2, zf], [s * 0.23, 1.18, 0.0], [s * 0.15, 1.22, suited.back(1.22) - 0.02]], B.chest, 0.019);
  }
  // A heavy seal collar the hood sits in.
  m.add(cut(frustum(sk.p(B.neck, 0, -0.07, -0.006), sk.p(B.neck, 0, 0.045, 0.0), 0.162, 0.13, 0.012), cyl(sk.p(B.neck, 0, -0.2, 0), sk.p(B.neck, 0, 0.2, 0), 0.098, 0.003)), suitMat, B.chest, { rigid: true });
  markShell(m, m.edits.length - 1, 'collar');
  const U = suited.back(1.32) - 0.02;
  m.add(cbox([0, 1.3, U], [0.14, 0.16, 0.03], 0.015), gunmetal(0.1), B.chest, { rigid: true });
  headBraced(b.inner, m, sk, 'burnt');
  b.sockets.back = { bone: B.chest, pos: [0, 0.07, U - 0.1], rot: [0, 0, 0, 1] };
  return b.sockets;
}

/**
 * Advisor: male, broad shoulders over straight narrow hips, lean. Tall flared collar, a spine of hardware, smoke
 * canisters on the hips, bare carbon pistons below the knee.
 */
function elite_advisor(m: ShellModel, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const b = base(m, sk, 0.96, { blood: 0.12 });
  const plate = carbon(0.16, 0x1e232c);
  // Broad shoulders: a wedge of upper back and lats over a narrow waist.
  for (const s of sides) {
    b.inner.add(at(frameE([s * 0.125, 1.405, -0.015], 0, 0, s * 0.5), ellipsoid([0, 0, 0], [0.085, 0.07, 0.092])), knit(0.1), B.chest, { k: 0.04 });
  }
  torsoArmour(m, b, { size: 0.98, open: true, belly: 3, backless: true, blood: 0.14 });
  // A narrow flat belt, no hip pouches: straight hips.
  m.add(padOn(b.under, 0.016, rbox([0, 1.0, 0], [0.22, 0.026, 0.3], 0.002), 0.003), strapMat(), B.hips);
  m.add(plateBox([0, 1.0, b.front(1.0) + 0.024], [0.05, 0.028, 0.012], [0, 0, 0], 0.008), gunmetal(0.15), B.hips, { rigid: true });
  for (const s of sides) {
    pauldron(m, sk, s, { size: 1.08, tiers: 2, blood: 0.18 });
    armArmour(m, b, sk, s, { q: 0.96, piston: s > 0, blood: 0.14 });
    // The upper arm between the shoulder lames and the bracer is bare ruined meat.
    const { upper, fore } = sk.armBones(s);
    const U = sk.pos[upper]!, F = sk.pos[fore]!;
    if (s < 0) {
      bared(b.inner, cone(mix(U, F, 0.42), mix(U, F, 0.82), 0.052, 0.042), upper, torus(mix(U, F, 0.82), norm(sub(F, U)), 0.039, 0.007));
      stitches(b.inner, add(mix(U, F, 0.42), [-0.042, 0, 0.032]), add(mix(U, F, 0.8), [-0.034, 0, 0.024]), [-0.7, 0, 0.7], upper, 6, 0.01);
    }
    // Legs: thigh plate and knee; below it, exposed carbon pistons beside a slim greave.
    legArmour(m, b, sk, s, { q: 0.94, shin: false, blood: 0.1 });
    const { shin, foot } = sk.legBones(s);
    const K = sk.pos[shin]!, A = sk.pos[foot]!;
    const g = mix(K, A, 0.44);
    m.add(slab([g[0], g[1], hitOn(b.under, [g[0], g[1], 0.5], [0, 0, -1])[2] + 0.014], [[-0.03, 0.13], [0.03, 0.13], [0.042, 0.05], [0.014, -0.15], [-0.014, -0.15], [-0.042, 0.05]], 0.028, [-0.02, 0, 0], 0.01), plate, shin, { rigid: true });
    inset(m, [g[0], g[1] + 0.02, hitOn(b.under, [g[0], g[1], 0.5], [0, 0, -1])[2] + 0.031], [0, 1, 0], [0, 0, 1], 0.12, 0.0075, 1);
    piston(m, add(K, [s * 0.062, -0.03, -0.01]), add(A, [s * 0.056, 0.14, -0.022]), shin, 0.0125);
    piston(m, add(K, [0, -0.05, -0.078]), add(A, [0, 0.13, -0.072]), shin, 0.0145);
    m.add(cyl(add(K, [s * 0.05, 0, -0.008]), add(K, [s * 0.084, 0, -0.008]), 0.028, 0.006), gunmetal(0.2), shin, { rigid: true });
    // Smoke canisters, two on each hip.
    for (let i = 0; i < 2; i++) {
      const c: V3 = [s * (0.178 + i * 0.012), 0.93, 0.062 - i * 0.09];
      m.add(cyl(add(c, [0, -0.08, 0]), add(c, [0, 0.062, 0]), 0.039, 0.01), gunmetal(0.15), B.hips, { rigid: true });
      for (const y of [-0.062, 0.042]) m.add(cyl(add(c, [0, y, 0]), add(c, [0, y + 0.018, 0]), 0.043, 0.004), plate, B.hips, { rigid: true });
      m.add(cyl(add(c, [0, 0.062, 0]), add(c, [0, 0.09, 0]), 0.022, 0.004), steel, B.hips, { rigid: true });
      m.paint(cyl(add(c, [0, -0.018, 0]), add(c, [0, 0.004, 0]), 0.06, 0.001), redGlow(0.5), 0.001);
    }
  }
  // The clasp his half cape hangs from (the cape itself moves: characters/elite/cape.ts).
  m.add(plateBox([-0.26, 1.5, -0.11], [0.09, 0.022, 0.026], [0, -0.2, 0.2], 0.01), gunmetal(0.12), B.chest, { rigid: true });
  const blades = m.edits.length;
  // The tall collar: two flared blades standing past the ears, and a back plate behind the head.
  for (const s of sides) {
    // Faces turned forward and out, so the blades stand either side of the jaw from the front.
    const n: V3 = norm([s * 0.55, 0.08, 0.84]);
    const c: V3 = [s * 0.135, 1.585, -0.006];
    m.add(slabOn(frameZ(c, n), [[-0.044 * s, -0.095], [0.056 * s, -0.085], [0.07 * s, 0.11], [0.004 * s, 0.07], [-0.034 * s, 0.01]], 0.028, 0.01), plate, B.chest, { rigid: true });
    inset(m, add(c, add(scale(n, 0.015), [s * 0.022, 0.012, 0])), [s * 0.18, 1, 0], n, 0.085, 0.0075, 1);
  }
  m.add(slab([0, 1.56, -0.122], [[-0.1, -0.08], [0.1, -0.08], [0.125, 0.07], [0.045, 0.1], [-0.045, 0.1], [-0.125, 0.07]], 0.028, [-0.12, 0, 0], 0.01), plate, B.chest, { rigid: true });
  markShell(m, blades, 'collar');
  // The spine: a stack of vertebra blocks down the back, each lit, cables looped between them.
  const zk = b.back(1.4) - 0.034;
  bared(b.inner, ellipsoid([0, 1.36, zk + 0.045], [0.1, 0.13, 0.024]), B.chest, torus([0, 1.36, zk + 0.034], [0, 0, 1], 0.108, 0.01));
  for (let i = 0; i < 7; i++) {
    const y = 1.5 - i * 0.07;
    const z = b.back(Math.min(1.46, y)) - 0.024;
    const bone = y > 1.2 ? B.chest : y > 1.06 ? B.spine : B.hips;
    m.add(cbox([0, y, z], [0.042 - i * 0.002, 0.025, 0.026], 0.012), gunmetal(0.45), bone, { rigid: true });
    m.add(cbox([0, y, z - 0.028], [0.02, 0.016, 0.008], 0.005), plate, bone, { rigid: true });
    inset(m, [0, y, z - 0.037], [0, 1, 0], [0, 0, -1], 0.022, 0.0085, 1);
    for (const s of sides) stud(m, [s * 0.032, y, z - 0.024], bone, 0.006);
  }
  for (const s of sides) {
    bloodLine(m, [[s * 0.045, 1.48, zk - 0.02], [s * 0.12, 1.4, zk + 0.01], [s * 0.1, 1.28, zk + 0.02], [s * 0.04, 1.22, zk - 0.01]], B.chest, 0.0125);
    cable(m, [[s * 0.03, 1.52, zk - 0.02], [s * 0.065, 1.6, -0.13], [s * 0.04, 1.66, -0.08]], B.chest, 0.011);
    // Back armour left and right of the spine.
    m.add(slab([s * 0.12, 1.37, zk + 0.012], [[-0.05, 0.12], [0.075, 0.09], [0.05, -0.08], [-0.03, -0.12]].map(([x, y]) => [x! * s, y!] as [number, number]), 0.026, [0, -s * 0.22, 0], 0.009), plate, B.chest, { rigid: true });
  }
  headAdvisor(b.inner, m, sk);
  return b.sockets;
}

/** A body with its collar, packs and plates cut clear of the shoulders, and its bracers of its upper arms. */
type BodyBuilder = (m: Model, sk: Sk, def: ArchetypeDef) => Record<string, Socket>;
function unwelded(build: typeof elite_trooper): BodyBuilder {
  return (m, sk, def) => {
    const shell = new ShellModel(m);
    const sockets = build(shell, sk, def);
    shells.set(m, shell);
    for (const s of sides) {
      const { upper, fore } = sk.armBones(s);
      clearance(m, B.chest, upper);
      clearance(m, upper, B.chest);
      clearance(m, fore, upper, true);
      const { thigh, shin, foot } = sk.legBones(s);
      const { hand } = sk.armBones(s);
      clearance(m, hand, fore, true);
      // Skirts, the ammunition box, a coat and a cape hang by the legs; the thigh plates under the belt.
      for (const trunk of [B.hips, B.chest]) {
        clearance(m, trunk, thigh);
        clearance(m, trunk, shin);
      }
      // And by the hands, which hang beside the hips in the rest pose.
      clearance(m, B.hips, fore);
      clearance(m, B.hips, hand);
      clearance(m, thigh, B.hips);
      clearance(m, shin, thigh, true);
      clearance(m, foot, shin, true);
      // And never across to the other leg.
      for (const bone of [thigh, shin, foot]) ownSide(m, bone, s);
    }
    return sockets;
  };
}

/** Every helmet and the SMG's visor, by the prop name each is baked under: [archetype, builder]. */
export const ELITE_HELMETS: Record<string, [string, (m: Model, sk: Sk) => void]> = {
  eliteHelmetTrooper: ['elite_trooper', eliteHelmTrooper],
  eliteHelmetSmg: ['elite_smg', eliteVisorSmg],
  eliteHelmetLmg: ['elite_lmg', eliteHelmLmg],
  eliteHelmetGunner: ['elite_gunner', eliteHelmGunner],
  eliteHelmetBrute: ['elite_brute', eliteHelmBrute],
  eliteHelmetRocketeer: ['elite_rocketeer', eliteHelmRocketeer],
  eliteHelmetRiot: ['elite_riot', eliteHelmRiot],
  eliteHelmetFlamer: ['elite_flamer', eliteHelmFlamer],
  eliteHelmetAdvisor: ['elite_advisor', eliteHelmAdvisor],
};

export const ELITE_BUILDERS = Object.fromEntries(
  Object.entries({
    elite_trooper, elite_gunner, elite_smg, elite_lmg, elite_brute, elite_rocketeer, elite_sniper, elite_riot, elite_warden, elite_flamer, elite_advisor,
  }).map(([id, build]) => [id, unwelded(build)]),
) as Record<string, BodyBuilder>;

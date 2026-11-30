/**
 * The overhead meat rail and what hangs from it.
 *
 * `createMeatRailSpan` is one length of I-beam conveyor with its trolleys, chains and hooks. Spans butt end to end.
 * `createHangingShroud` is a body on a hook: wrapped (the works' inventory) or flayed (a carcass). The wrapped one is
 * cut to a standing person's outline on purpose: in `tallow_blackout` a Stalker among a row of them is one more shroud
 * until it moves.
 *
 * Rail: runs along X, origin at the centre of the beam's top face; everything hangs toward -Y.
 * Shroud: origin where its loop sits in a hook; it hangs toward -Y and faces +Z.
 */
import * as THREE from 'three';
import { TALLOW, Parts, cached, mesh, lathe, tube, rod, capsule, chamferBox, prism, stud, seeded, tallowMaterials } from './core';

export const MEAT_RAIL = {
  beamHeight: 0.26,
  beamWidth: 0.18,
  /** Default distance from the beam's top to the bowl of a hook. */
  drop: 0.95,
  /**
   * Beam-top height that puts a shroud's feet 0.15 m off the floor: a row of them then stands at the height of the
   * people (and Stalkers) walking under it.
   */
  shroudRailHeight: 3.5,
} as const;

export const SHROUD = {
  /** Hook to the last drip under the toes. */
  drop: 2.4,
  /** Widest point, across the shoulders. */
  width: 0.5,
  carcassDrop: 1.53,
} as const;

export interface MeatRailOpts {
  /** Metres of beam. Default 6. */
  length?: number;
  /** Trolleys on the span. Default one every 1.5 m. */
  hooks?: number;
  /** Beam top to hook bowl. */
  drop?: number;
  /** Height of the drop rods to the ceiling above the beam. 0 leaves them off. */
  hangerHeight?: number;
}

export interface MeatRailSpan {
  group: THREE.Group;
  /** One per hook, at the bowl: parent a shroud here, or read its world position. */
  hookSockets: THREE.Object3D[];
  dispose(): void;
}

const HOOK_Z = 0.07;

function trolley(b: Parts, x: number, drop: number): void {
  const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid;
  // Two wheels on the lower flange, either side of the web.
  for (const s of [-1, 1]) {
    b.round(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 6), E, { at: [x, -0.188, s * 0.05], rot: [Math.PI / 2, 0, 0] });
    // Yoke plate: down past the flange edge, with a rounded foot.
    b.steel(prism([-0.04, 0.1, 0.04, 0.1, 0.04, -0.09, 0.022, -0.125, -0.022, -0.125, -0.04, -0.09], 0.012), S, { at: [x, -0.255, s * 0.105] });
    b.steel(stud(0.016, 0.012, 4), E, { at: [x, -0.188, s * 0.111], rot: [s * Math.PI / 2, 0, 0] });
  }
  b.round(rod([x, -0.35, -0.115], [x, -0.35, 0.115], 0.012, 3), E);
  // Chain: links turned a quarter each, down to the hook's eye.
  const hookTop = -drop + 0.25;
  const links = Math.max(1, Math.round((-0.35 - hookTop) / 0.062));
  const pitch = (-0.35 - hookTop) / links;
  for (let i = 0; i < links; i++) {
    b.round(new THREE.TorusGeometry(0.026, 0.0065, 3, 4), M, { at: [x, -0.35 - (i + 0.5) * pitch, 0], rot: [0, i % 2 ? Math.PI / 2 : 0, 0], scale: [1, pitch / 0.045, 1] });
  }
  // The hook: an eye, a shank, and a bowl that comes round to a point. It lies across the rail.
  b.round(new THREE.TorusGeometry(0.022, 0.008, 3, 5), E, { at: [x, hookTop - 0.02, 0], rot: [0, Math.PI / 2, 0] });
  const y = (v: number) => hookTop + v;
  b.round(tube([x, y(-0.04), 0, x, y(-0.13), 0, x, y(-0.2), 0.012, x, y(-0.245), HOOK_Z - 0.012, x, y(-0.238), HOOK_Z + 0.04, x, y(-0.19), HOOK_Z + 0.062, x, y(-0.14), HOOK_Z + 0.058], 0.0125, 4, 1), E);
  b.round(rod([x, y(-0.14), HOOK_Z + 0.058], [x, y(-0.075), HOOK_Z + 0.04], 0.0125, 4, 0.002), E);
}

export function createMeatRailSpan(opts: MeatRailOpts = {}): MeatRailSpan {
  const length = opts.length ?? 6;
  const hooks = opts.hooks ?? Math.max(1, Math.round(length / 1.5));
  const drop = opts.drop ?? MEAT_RAIL.drop;
  const hanger = opts.hangerHeight ?? 0.5;
  const xs: number[] = [];
  for (let i = 0; i < hooks; i++) xs.push(-length / 2 + ((i + 0.5) * length) / hooks);

  const built = cached(`rail:${length}:${hooks}:${drop}:${hanger}`, () => {
    const b = new Parts();
    const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid;
    const h = MEAT_RAIL.beamHeight, w = MEAT_RAIL.beamWidth / 2, tf = 0.022, tw = 0.008;
    b.steel(prism([-w, 0, w, 0, w, -tf, tw, -tf, tw, -h + tf, w, -h + tf, w, -h, -w, -h, -w, -h + tf, -tw, -h + tf, -tw, -tf, -w, -tf], length), S, { rot: [0, Math.PI / 2, 0] });
    // Splice plates on the web at both ends, so two spans read as bolted together.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.steel(new THREE.BoxGeometry(0.18, 0.15, 0.012), M, { at: [sx * (length / 2 - 0.09), -h / 2, sz * (tw + 0.006)] });
      for (const dy of [-0.04, 0.04]) b.steel(stud(0.014, 0.012, 4), E, { at: [sx * (length / 2 - 0.09), -h / 2 + dy, sz * (tw + 0.012)], rot: [sz * Math.PI / 2, 0, 0] });
    }
    // The drive chain that drags the trolleys, as a bar under the flange.
    b.steel(new THREE.BoxGeometry(length, 0.018, 0.026), M, { at: [0, -h - 0.02, 0] });
    if (hanger > 0) {
      const n = Math.max(2, Math.ceil(length / 3) + 1);
      for (let i = 0; i < n; i++) {
        const x = n === 1 ? 0 : -length / 2 + 0.35 + (i / (n - 1)) * (length - 0.7);
        b.steel(new THREE.BoxGeometry(0.2, 0.03, 0.28), M, { at: [x, 0.015, 0] });
        for (const s of [-1, 1]) {
          b.round(rod([x, 0.03, s * 0.11], [x, hanger - 0.03, s * 0.11], 0.012, 4), E);
          b.steel(stud(0.024, 0.02, 4), E, { at: [x, 0.03, s * 0.11] });
        }
        b.steel(chamferBox(0.26, 0.03, 0.34, 0.008), S, { at: [x, hanger - 0.015, 0] });
      }
    }
    for (const x of xs) trolley(b, x, drop);
    return b;
  });

  const group = new THREE.Group();
  group.name = 'tallow:meatRail';
  mesh(group, built, 'steel', tallowMaterials().steel);
  const hookSockets = xs.map(x => {
    const s = new THREE.Object3D();
    s.position.set(x, -drop, HOOK_Z);
    group.add(s);
    return s;
  });
  return { group, hookSockets, dispose: () => {} };
}

// ---------------------------------------------------------------------------------------------------------------------
// What hangs
// ---------------------------------------------------------------------------------------------------------------------

export type ShroudKind = 'shroud' | 'carcass';

export interface ShroudOpts {
  kind?: ShroudKind;
  /** Picks the build, the folds and the stains. Keep to a handful (0 to 5): each seed is its own geometry. */
  seed?: number;
}

export interface HangingShroud {
  group: THREE.Group;
  /** Everything below the hook. Rotate it to swing the body. */
  pivot: THREE.Group;
  /** Swing in radians: `along` the rail (about Z) and `across` it (about X). */
  setSway(along: number, across: number): void;
  dispose(): void;
}

/** Ring of a loft: height, half-width, half-depth, and how far forward its centre sits. */
type Ring = readonly [y: number, rx: number, rz: number, oz: number];

/** A closed skin through a stack of elliptical rings, with cloth folds pressed into it. */
function loft(rings: readonly Ring[], radial: number, fold: (y: number, a: number) => number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const first = rings[0]!, last = rings[rings.length - 1]!;
  pos.push(0, first[0] + first[1] * 0.4, first[3]);
  for (const [y, rx, rz, oz] of rings) {
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const k = 1 + fold(y, a);
      pos.push(Math.cos(a) * rx * k, y, oz + Math.sin(a) * rz * k);
    }
  }
  pos.push(0, last[0] - last[1] * 0.5, last[3]);
  const ring = (i: number, j: number) => 1 + i * radial + (j % radial);
  const end = 1 + rings.length * radial;
  for (let j = 0; j < radial; j++) {
    idx.push(0, ring(0, j + 1), ring(0, j));
    for (let i = 0; i + 1 < rings.length; i++) {
      idx.push(ring(i, j), ring(i, j + 1), ring(i + 1, j), ring(i, j + 1), ring(i + 1, j + 1), ring(i + 1, j));
    }
    idx.push(end, ring(rings.length - 1, j), ring(rings.length - 1, j + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Rings between the key rings, eased, so the outline has no corners. */
function refine(keys: readonly Ring[], per: number): Ring[] {
  const out: Ring[] = [];
  const at = (i: number) => keys[Math.max(0, Math.min(keys.length - 1, i))]!;
  for (let i = 0; i + 1 < keys.length; i++) {
    for (let s = 0; s < per; s++) {
      const t = s / per;
      const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      const cr = (k: 0 | 1 | 2 | 3) => {
        const a = p0[k], b = p1[k], c = p2[k], d = p3[k];
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      };
      out.push([p1[0] + (p2[0] - p1[0]) * t, Math.max(0.02, cr(1)), Math.max(0.02, cr(2)), cr(3)]);
    }
  }
  out.push(keys[keys.length - 1]!);
  return out;
}

function shroud(b: Parts, seed: number): void {
  const rng = seeded(seed + 11);
  const broad = rng.range(0.94, 1.08), deep = rng.range(0.94, 1.1), lean = rng.range(-0.02, 0.03);
  const p1 = rng.range(0, 6.28), p2 = rng.range(0, 6.28);
  const keys: Ring[] = [
    [-0.2, 0.034, 0.034, 0],
    [-0.27, 0.085, 0.09, 0.005],
    [-0.37, 0.112, 0.122, 0.012],
    [-0.5, 0.082, 0.084, 0.005],
    [-0.62, 0.245 * broad, 0.14 * deep, lean],
    [-0.86, 0.215 * broad, 0.158 * deep, lean * 1.4],
    [-1.15, 0.178 * broad, 0.138 * deep, lean],
    [-1.33, 0.2 * broad, 0.15 * deep, lean * 0.6],
    [-1.72, 0.15, 0.122, 0.012],
    [-2.08, 0.082, 0.082, 0.004],
    [-2.19, 0.098, 0.13, 0.034],
    [-2.275, 0.04, 0.05, 0.05],
  ];
  /** Bindings: the heights where the wrap is tied tight, so no fold crosses them. */
  const ties = [-0.5, -0.88, -1.15, -1.72, -2.08];
  const fold = (y: number, a: number) => {
    let slack = 1;
    for (const t of ties) slack = Math.min(slack, Math.abs(y - t) / 0.12);
    return 0.12 * Math.min(1, slack) * (0.55 * Math.sin(3 * a + p1 + y * 2.3) + 0.45 * Math.sin(5 * a + p2 - y * 3.4));
  };
  const stains = [0, 1, 2, 3].map(() => ({ y: rng.range(-1.9, -0.6), a: rng.range(0, 6.28), r: rng.range(0.1, 0.24) }));
  const soaked = new THREE.Color('#5f5a3e'), blood = new THREE.Color('#6e0710'), tide = new THREE.Color('#22241f');
  b.matte(loft(refine(keys, 2), 10, fold), TALLOW.cloth, {
    grade: (p, c) => {
      const t = Math.min(1, Math.max(0, (-p.y - 0.2) / 2.1));
      c.lerp(soaked, t * t * 0.85);
      // A dark line where the wet stops.
      c.lerp(tide, 0.5 * Math.max(0, 1 - Math.abs(p.y + 1.48 + 0.04 * Math.sin(Math.atan2(p.z, p.x) * 3 + p1)) / 0.05));
      const ang = Math.atan2(p.z, p.x);
      for (const s of stains) {
        let da = Math.abs(ang - s.a) % 6.283;
        if (da > Math.PI) da = 6.283 - da;
        const d = Math.hypot((p.y - s.y) * 0.8, da * 0.18);
        c.lerp(blood, 0.85 * Math.max(0, 1 - d / s.r));
      }
      c.multiplyScalar(0.82 + 0.18 * (1 - t));
    },
  });
  // The three ties, the loop and its knot.
  const band = (y: number, rx: number, rz: number, oz: number) =>
    b.matte(lathe([1, -0.5, 1.06, -0.5, 1.06, 0.5, 1, 0.5], 10), TALLOW.rubber, { at: [0, y, oz], scale: [rx + 0.004, 0.036, rz + 0.004], smooth: false });
  band(-0.5, 0.082, 0.084, 0.005);
  band(-0.88, 0.213 * broad, 0.157 * deep, lean * 1.4);
  band(-1.15, 0.178 * broad, 0.138 * deep, lean);
  band(-1.72, 0.15, 0.122, 0.012);
  band(-2.08, 0.082, 0.082, 0.004);
  b.matte(capsule([0, 0.02, 0], [0, -0.2, 0], 0.013, 5), '#2a2a24');
  b.matte(capsule([0.012, 0.0, 0.004], [0.006, -0.2, 0.004], 0.011, 5), '#2a2a24');
  b.matte(new THREE.SphereGeometry(0.04, 6, 4), '#33342c', { at: [0, -0.215, 0], scale: [1, 0.8, 1] });
  // A tag at the ankle and what has dripped out of the toes.
  b.matte(chamferBox(0.075, 0.048, 0.004, 0.001), '#77735f', { at: [0.06, -2.15, 0.1], rot: [0.1, 0.3, 0.25], smooth: false });
  for (const [x, z, len] of [[0.01, 0.06, 0.11], [-0.02, 0.035, 0.06], [0.03, 0.04, 0.04]] as const) {
    b.wax(new THREE.ConeGeometry(0.013, len, 5), TALLOW.tallow, { at: [x, -2.29 - len / 2, z], rot: [Math.PI, 0, 0] });
  }
}

function carcass(b: Parts, seed: number): void {
  const rng = seeded(seed + 31);
  const skin = new THREE.Color(TALLOW.flesh).multiplyScalar(0.5);
  const meat = new THREE.Color(TALLOW.muscle).multiplyScalar(0.42), fat = new THREE.Color(TALLOW.tallowDeep).multiplyScalar(0.45), bone = new THREE.Color(TALLOW.bone).multiplyScalar(0.5);
  const keys: Ring[] = [
    [-0.24, 0.06, 0.06, 0],
    [-0.36, 0.235, 0.13, 0],
    [-0.62, 0.205, 0.155, 0.01],
    [-0.94, 0.165, 0.125, 0.005],
    [-1.12, 0.195, 0.14, 0],
    [-1.2, 0.12, 0.1, 0],
  ];
  // Skin survives on the back; the front is opened to the muscle.
  b.matte(loft(refine(keys, 2), 10, (y, a) => 0.035 * Math.sin(a * 2 + y * 9)), meat, {
    grade: (p, c) => {
      if (p.z < -0.02) c.lerp(skin, Math.min(1, (-p.z - 0.02) / 0.05));
      // Fat lies over the muscle in streaks that run down the body.
      c.lerp(fat, 0.75 * Math.max(0, Math.sin(Math.atan2(p.z, p.x) * 5 + p.y * 3) - 0.55) / 0.45);
      c.multiplyScalar(0.75 + 0.4 * rng.next());
    },
  });
  // The open cavity and the ribs standing over it.
  b.matte(chamferBox(0.05, 0.6, 0.03, 0.012), '#1c0306', { at: [0, -0.68, 0.14], smooth: false });
  for (let i = 0; i < 5; i++) {
    const y = -0.45 - i * 0.085, w = 0.2 - i * 0.012;
    for (const s of [-1, 1]) {
      b.matte(tube([s * 0.05, y, 0.15, s * w * 0.62, y - 0.012, 0.145, s * w, y - 0.035, 0.07, s * (w + 0.012), y - 0.05, -0.01], 0.009, 4, 1), bone);
    }
  }
  // Neck and limb stumps: muscle with the bone end showing.
  const stump = (a: readonly number[], c: readonly number[], r: number) => {
    b.matte(capsule(a, c, r, 6), meat);
    const d = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const len = Math.hypot(d[0]!, d[1]!, d[2]!);
    const tip = [c[0]! + (d[0]! / len) * (r + 0.02), c[1]! + (d[1]! / len) * (r + 0.02), c[2]! + (d[2]! / len) * (r + 0.02)];
    b.matte(rod(c, tip, r * 0.36, 5), bone);
  };
  stump([0, -0.3, 0], [0, -0.2, 0.005], 0.05);
  for (const s of [-1, 1]) {
    stump([s * 0.235, -0.38, 0], [s * 0.3, -0.62, 0.02], 0.058);
    stump([s * 0.1, -1.12, 0], [s * 0.13, -1.42, 0.03], 0.086);
  }
  // The hook goes through the back of the neck: a short chain link and the loop.
  b.round(rod([0, 0.02, 0], [0, -0.22, -0.03], 0.012, 5), TALLOW.steelEdge);
}

export function createHangingShroud(opts: ShroudOpts = {}): HangingShroud {
  const kind = opts.kind ?? 'shroud';
  const seed = Math.floor(opts.seed ?? 0);
  const built = cached(`hang:${kind}:${seed}`, () => {
    const b = new Parts();
    if (kind === 'carcass') carcass(b, seed);
    else shroud(b, seed);
    return b;
  });
  const m = tallowMaterials();
  const group = new THREE.Group();
  group.name = `tallow:${kind}`;
  const pivot = new THREE.Group();
  group.add(pivot);
  mesh(pivot, built, 'matte', m.matte);
  mesh(pivot, built, 'wax', m.wax);
  mesh(pivot, built, 'steel', m.steel);
  return {
    group, pivot,
    setSway: (along, across) => pivot.rotation.set(across, 0, along),
    dispose: () => {},
  };
}

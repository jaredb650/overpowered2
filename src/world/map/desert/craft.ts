/**
 * What Surplus is made of: rolled tin, mud brick, driftwood planks and dyed cloth. Each function draws one part round its own middle, to
 * the half extents its collider has, so it can be a destructible node's shell (`shell`) or plain dressing (`Geo` in a pushed frame).
 */
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import type { StructuralNodeSpec } from '../../destruction';
import { FACE, Geo, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { bags, drum, skin } from '../holdfast/fittings';

export type Dye = readonly [number, number, number];
type Part = StructuralNodeSpec;
const { sin, cos, min, max, floor, round } = Math;

export const dye = (hex: number): Dye => {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
};

/** Tin, timber, mud and cloth as they break: hit points are for a panel about 3 m across. */
const STUFF = {
  tin: { mat: 'paintWhite', materialClass: 'metal', structuralMaterial: 'timber', tier: 0, hp: 150 },
  rust: { mat: 'rust', materialClass: 'metal', structuralMaterial: 'timber', tier: 0, hp: 150 },
  timber: { mat: 'plywood', materialClass: 'wood', structuralMaterial: 'timber', tier: 0, hp: 130 },
  mud: { mat: 'plaster', materialClass: 'stone', structuralMaterial: 'masonry', tier: 1, hp: 190 },
  cloth: { mat: 'plaster', materialClass: 'wood', structuralMaterial: 'drywall', tier: 0, hp: 40 },
  bags: { mat: 'sand', materialClass: 'stone', structuralMaterial: 'timber', tier: 0, hp: 150 },
} as const satisfies Record<string, Partial<Part>>;
export type Stuff = keyof typeof STUFF;

/** Fills in a part from what it is made of. `draw` is its unbroken look; it still breaks round the hit where the stuff can. */
export function part(
  id: string, kind: Part['kind'], pos: readonly [number, number, number], half: readonly [number, number, number], stuff: Stuff, color: Dye,
  opts: Partial<Part> = {}, draw?: (g: Geo) => void,
): Part {
  return {
    id, kind, pos, half, color, anchored: false, supportRole: 'load_bearing', ...STUFF[stuff],
    ...(draw ? { geometry: () => skin(draw), skinBreaks: true } : {}),
    ...opts,
  };
}

/** Rolled tin: a real corrugated section on both faces, sheets lapped at different heights, sun-bleached above and rusted at the foot. */
export function tin(g: Geo, w: number, h: number, t: number, c: Dye, seed = 1): void {
  const rand = mulberry32(seed), ribs = max(4, round(w / 0.115)), step = (2 * w) / ribs;
  const sheets = max(1, round(w / 0.85)), out = min(t, 0.075), rise = out * 0.62;
  const tones = Array.from({ length: sheets }, () => ({ v: 0.62 + rand() * 0.28, rust: rand() < 0.3, cut: rand() * 0.1 * min(1, h) }));
  for (const s of [1, -1]) for (let i = 0; i < ribs; i++) {
    const a = -w + i * step, b = a + step, za = s * (i % 2 ? out : out - rise), zb = s * (i % 2 ? out - rise : out);
    const { v, rust, cut } = tones[min(sheets - 1, floor((i / ribs) * sheets))]!, top = h - cut * (s > 0 ? 1 : 0.6);
    const shade = v * (i % 2 ? 1 : 0.9);
    const lines = [-h, -h + 0.22 * h + rand() * 0.2 * h, top] as const;
    for (let j = 0; j < 2; j++) {
      const low = j === 0;
      if (rust || low) g.tint(shade * (low ? 0.46 : 0.6), shade * (low ? 0.29 : 0.34), shade * (low ? 0.2 : 0.22));
      else g.tint(c[0] * shade, c[1] * shade, c[2] * shade);
      if (s > 0) g.quad(a, lines[j]!, za, b, lines[j]!, zb, b, lines[j + 1]!, zb, a, lines[j + 1]!, za);
      else g.quad(b, lines[j]!, zb, a, lines[j]!, za, a, lines[j + 1]!, za, b, lines[j + 1]!, zb);
    }
  }
  g.tint(c[0] * 0.5, c[1] * 0.45, c[2] * 0.4).box(0, 0, 0, w, h * 0.985, max(0.01, out - rise), FACE.px | FACE.nx | FACE.py);
}

/** Mud brick under old limewash: rounded edges, a face that is never quite flat, and corners where the wash has come off the bricks. */
export function mud(g: Geo, w: number, h: number, t: number, c: Dye, seed = 1, bare = 0.5): void {
  const rand = mulberry32(seed), nu = max(2, round(w / 0.42)), nv = max(2, round(h / 0.27)), soft = min(0.09, t * 0.5);
  for (const s of [1, -1]) {
    const depth = Array.from({ length: (nu + 1) * (nv + 1) }, (_, k) => {
      const i = k % (nu + 1), j = floor(k / (nu + 1));
      return i === 0 || i === nu || j === 0 || j === nv ? soft : rand() * soft * 0.5;
    });
    const at = (i: number, j: number) => [((i / nu) * 2 - 1) * (w - (j === nv ? soft * 0.4 : 0)), ((j / nv) * 2 - 1) * h, s * (t - depth[j * (nu + 1) + i]!)] as const;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const v = (0.93 + rand() * 0.07) * min(1, 0.76 + 0.09 * j);
      g.tint(c[0] * v, c[1] * v, c[2] * v);
      const [a, b, d, e] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      if (s > 0) { g.tri(...a, ...b, ...d); g.tri(...a, ...d, ...e); } else { g.tri(...b, ...a, ...d); g.tri(...a, ...e, ...d); }
    }
    // Bare brick: a stepped patch of courses that starts at a corner or the foot.
    const patches = rand() < bare ? 1 + floor(rand() * 2) : 0;
    for (let p = 0; p < patches; p++) {
      const px = (rand() * 2 - 1) * w * 0.7, py = rand() < 0.6 ? -h * (0.35 + rand() * 0.5) : h * (0.3 + rand() * 0.4), rows = 3 + floor(rand() * 4);
      for (let r = 0; r < rows; r++) {
        const y = py + r * 0.16, n = 1 + floor((1 - Math.abs(r - rows / 2) / rows) * 3 + rand());
        if (y > h - 0.1 || y < -h + 0.08) continue;
        for (let i = 0; i < n; i++) {
          const x = px + (i - n / 2) * 0.36 + (r % 2) * 0.18, v = 0.72 + rand() * 0.22;
          if (Math.abs(x) > w - 0.2) continue;
          g.tint(c[0] * v * 0.74, c[1] * v * 0.56, c[2] * v * 0.46).bevel(x, y, s * (t - 0.02), 0.165, 0.068, 0.04, 0.012);
        }
      }
    }
  }
  g.tint(c[0] * 0.92, c[1] * 0.88, c[2] * 0.82).bevel(0, 0, 0, w, h, t - soft * 1.05, soft * 0.6);
}

/** Upright boards, no two the same height or colour, on two battens. */
export function planks(g: Geo, w: number, h: number, t: number, c: Dye, seed = 1): void {
  const rand = mulberry32(seed), n = max(2, round(w / 0.13)), step = (2 * w) / n;
  for (let i = 0; i < n; i++) {
    const v = 0.68 + rand() * 0.42, drop = rand() * min(0.12, h * 0.12);
    g.tint(c[0] * v, c[1] * v, c[2] * v * (0.9 + rand() * 0.12));
    g.box(-w + (i + 0.5) * step, -drop / 2, (rand() - 0.5) * t * 0.3, step / 2 - 0.008, h - drop / 2, t * 0.55);
  }
  for (const y of [-0.62, 0.6]) g.tint(c[0] * 0.5, c[1] * 0.5, c[2] * 0.5).box(0, y * h, 0, w * 0.98, min(0.07, h * 0.1), t * 0.9);
}

/** A deck or a roof of loose boards laid across joists. `along` runs the boards the long way. */
export function decking(g: Geo, w: number, h: number, d: number, c: Dye, seed = 1): void {
  const rand = mulberry32(seed), n = max(3, round((2 * w) / 0.3)), step = (2 * w) / n;
  for (let i = 0; i < n; i++) {
    const v = 0.66 + rand() * 0.42, over = rand() * 0.14;
    g.tint(c[0] * v, c[1] * v, c[2] * v).box(-w + (i + 0.5) * step, h * 0.45, 0, step / 2 - 0.012, h * 0.55, d + over - 0.07);
  }
  for (const z of [-0.8, 0, 0.8]) g.tint(c[0] * 0.5, c[1] * 0.46, c[2] * 0.42).box(0, -h * 0.55, z * d, w * 0.99, h * 0.45, 0.07);
}

/** A barked pole with rope lashed round it top and bottom. */
export function pole(g: Geo, r: number, h: number, c: Dye, seed = 1): void {
  const rand = mulberry32(seed), lean = r * 0.18;
  g.tint(c[0], c[1], c[2]).cyl(0, -h, 0, (rand() - 0.5) * lean, h, (rand() - 0.5) * lean, r * 1.08, r * 0.9, 7);
  for (const y of [-0.55, 0.78]) for (let i = 0; i < 3; i++) g.tint(0.72, 0.6, 0.4).cyl(0, y * h + i * 0.05, 0, 0, y * h + i * 0.05 + 0.04, 0, r * 1.2, r * 1.2, 7, false, false);
}

/** Dyed cloth stretched over a frame: it bellies between its edges, is striped along its run, and is seen from both sides. */
export function cloth(g: Geo, w: number, d: number, sag: number, c: Dye, stripe: Dye | null, seed = 1, fringe = true): void {
  const rand = mulberry32(seed), nu = max(4, round(w / 0.32)), nv = 4;
  const ph = rand() * 6;
  const y = (i: number, j: number) => {
    const u = (i / nu) * 2 - 1, v = (j / nv) * 2 - 1;
    return -sag * (1 - u * u) * (1 - v * v * 0.7) + 0.03 * sin(i * 1.7 + ph) * (1 - Math.abs(v) * 0.6);
  };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const q = stripe && floor(i / 2) % 3 === 0 ? stripe : c, v = 0.88 + rand() * 0.14;
    const x0 = ((i / nu) * 2 - 1) * w, x1 = (((i + 1) / nu) * 2 - 1) * w, z0 = ((j / nv) * 2 - 1) * d, z1 = (((j + 1) / nv) * 2 - 1) * d;
    g.tint(q[0] * v, q[1] * v, q[2] * v);
    g.quad(x0, y(i, j + 1), z1, x1, y(i + 1, j + 1), z1, x1, y(i + 1, j), z0, x0, y(i, j), z0);
    g.tint(q[0] * v * 0.8, q[1] * v * 0.74, q[2] * v * 0.66);
    g.quad(x0, y(i, j) - 0.012, z0, x1, y(i + 1, j) - 0.012, z0, x1, y(i + 1, j + 1) - 0.012, z1, x0, y(i, j + 1) - 0.012, z1);
  }
  if (!fringe) return;
  for (let i = 0; i < nu; i++) {
    const q = i % 2 ? c : (stripe ?? c), x0 = ((i / nu) * 2 - 1) * w, x1 = (((i + 1) / nu) * 2 - 1) * w, l = 0.16 + rand() * 0.1;
    const a = y(i, nv), b = y(i + 1, nv);
    g.tint(q[0] * 0.95, q[1] * 0.95, q[2] * 0.95);
    g.quad(x0, a - l, d, x1, b - l, d, x1, b, d, x0, a, d);
    g.quad(x1, b - l, d - 0.008, x0, a - l, d - 0.008, x0, a, d - 0.008, x1, b, d - 0.008);
  }
}

/** A sheet hanging from its top edge, in folds. */
export function hanging(g: Geo, w: number, h: number, c: Dye, stripe: Dye | null, seed = 1): void {
  const rand = mulberry32(seed), n = max(4, round(w / 0.16)), ph = rand() * 6;
  const z = (i: number, low: boolean) => sin(i * 1.15 + ph) * (low ? 0.085 : 0.03);
  for (let i = 0; i < n; i++) {
    const x0 = ((i / n) * 2 - 1) * w, x1 = (((i + 1) / n) * 2 - 1) * w, l0 = -h + rand() * 0.06, v = 0.82 + 0.18 * cos(i * 1.15 + ph);
    const bands: readonly (readonly [number, number, Dye])[] = stripe ? [[l0, -h * 0.55, stripe], [-h * 0.55, -h * 0.4, c], [-h * 0.4, -h * 0.3, stripe], [-h * 0.3, h, c]] : [[l0, h, c]];
    for (const [a, b, q] of bands) {
      const k = (y: number) => (h - y) / (2 * h);
      const za = (y: number, at: number) => z(at, false) * (1 - k(y)) + z(at, true) * k(y);
      g.tint(q[0] * v, q[1] * v, q[2] * v);
      g.quad(x0, a, za(a, i), x1, a, za(a, i + 1), x1, b, za(b, i + 1), x0, b, za(b, i));
      g.tint(q[0] * v * 0.8, q[1] * v * 0.76, q[2] * v * 0.7);
      g.quad(x1, a, za(a, i + 1) - 0.01, x0, a, za(a, i) - 0.01, x0, b, za(b, i) - 0.01, x1, b, za(b, i + 1) - 0.01);
    }
  }
}

/** A crate with corner posts and a lid, stencilled in the Salt King's red. */
export function crate(g: Geo, w: number, h: number, d: number, c: Dye, seed = 1): void {
  const rand = mulberry32(seed);
  g.tint(c[0] * 0.8, c[1] * 0.8, c[2] * 0.8).box(0, 0, 0, w * 0.95, h * 0.97, d * 0.95);
  for (const s of [-1, 1]) for (const t of [-1, 1]) g.tint(c[0] * 0.55, c[1] * 0.5, c[2] * 0.45).box(s * w * 0.92, 0, t * d * 0.92, w * 0.08, h, d * 0.08);
  const n = max(2, round(h / 0.17));
  for (let j = 0; j < n; j++) {
    const y = ((j + 0.5) / n) * 2 * h - h, v = 0.82 + rand() * 0.3;
    g.tint(c[0] * v, c[1] * v, c[2] * v).box(0, y, 0, w * 0.965, h / n - 0.012, d * 0.965);
  }
  g.tint(0.62, 0.09, 0.06);
  for (const s of [-1, 1]) g.box(0, 0, s * d * 0.972, w * 0.3, h * 0.22, 0.004, s > 0 ? FACE.pz : FACE.nz);
}

export const sandbags = (g: Geo, w: number, h: number, d: number): void => bags(g, w, h, d);
export const fuelDrum = (g: Geo, r: number, h: number): void => drum(g, r, h);

/** Dressing drawn straight into the map rather than into a part. */
export function put(g: Geo, mat: Mat, x: number, y: number, z: number, yaw: number, draw: (g: Geo) => void, pitch = 0, roll = 0): void {
  g.push(x, y, z, yaw, pitch, roll);
  draw(g.use(mat));
  g.pop();
  g.tint(1);
}

/**
 * Everything `build` draws goes into the map's fragile group ('fragile-dressing') instead of the permanent one: solid for the whole
 * mission, gone in one frame when the strike at the end levels the town. Colliders, lights and shade are as usual.
 */
export function levellable(k: Kit, spec: MapSpec, build: () => void): void {
  const own = k.geo;
  if (!spec.fragile) {
    spec.fragile = new Geo();
    spec.fragile.setChunkBounds(-300, 740);
  }
  (k as { geo: Geo }).geo = spec.fragile;
  try {
    build();
  } finally {
    (k as { geo: Geo }).geo = own;
  }
}

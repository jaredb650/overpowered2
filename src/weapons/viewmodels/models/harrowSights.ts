/**
 * The irons of the 9 mm with the Flat Top, and of nothing else, after the roller-locked submachine gun's (the owner's picture,
 * 2026-12-27: "they don't have a big ring but a drum peep sight. Front sight is fully hooded"). The rear is a hollow drum leaning
 * forward between the two raised walls of its base, an open channel behind it to the eye, its rim checkered, peep holes of different
 * sizes through its wall, the largest turned to the eye. The front is a deep round tunnel with
 * two ribs round it, on a short neck off the cocking tube, the post inside.
 */
import type * as THREE from 'three';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { poly } from '../kit/shapes';
import { STEEL_BRIGHT, type Shell } from './harrowParts';

/** The drum: its radius, its wall, its lean forward, and its rim's height over the peep hole's middle. */
const DRUM_R = 0.0112;
const DRUM_WALL = 0.0017;
const DRUM_LEAN = 0.30;
const DRUM_TOP = 0.0078;
const DRUM_FOOT = -0.0135;
/** The peep hole the eye looks through. */
const PEEP_R = 0.0044;

/** The rim's height at `a` round the drum (0 toward the eye): level, dipping at the front so the line of sight runs out over it. */
const rim = (a: number): number => DRUM_TOP - 0.0072 * Math.max(0, -Math.cos(a)) ** 1.4;

/** A quarter of the drum's wall, middle at `mid` round it, a round hole of radius `hole` through it. */
function quarter(m: Mesher, mid: number, hole: number, skin: () => void, inside: () => void): void {
  const half = Math.PI / 4;
  const N = 48;
  /** The quarter's edge at `u`, walked counter-clockwise seen from outside: angle from `mid`, height. */
  const edge = (u: number): [number, number] => {
    const k = (u % 1) * 4;
    const t = k - Math.floor(k);
    switch (Math.floor(k)) {
      case 0: return [half, DRUM_FOOT + (rim(mid + half) - DRUM_FOOT) * t];
      case 1: { const a = half - 2 * half * t; return [a, rim(mid + a)]; }
      case 2: return [-half, rim(mid - half) + (DRUM_FOOT - rim(mid - half)) * t];
      default: return [-half + 2 * half * t, DRUM_FOOT];
    }
  };
  const point = (u: number, v: number, r: number, out: THREE.Vector3): void => {
    const [a, y] = edge(u);
    const dir = Math.atan2(y, a * DRUM_R);
    const s = hole * Math.cos(dir) / DRUM_R;
    const angle = mid + s + (a - s) * v;
    out.set(Math.sin(angle) * r, hole * Math.sin(dir) + (y - hole * Math.sin(dir)) * v, Math.cos(angle) * r);
  };
  skin();
  m.surface(N, 5, (u, v, out) => point(u, v, DRUM_R, out), { wrapU: true, flip: true });
  inside();
  m.surface(N, 5, (u, v, out) => point(u, v, DRUM_R - DRUM_WALL, out), { wrapU: true });
  m.surface(N, 1, (u, v, out) => point(u, 0, DRUM_R - DRUM_WALL * v, out), { wrapU: true });
}

/** The rear drum and its base. Its peep hole's middle lands on `[0, y, z]`; `foot` is the height its clamp reaches down to. */
export function drumRear(m: Mesher, f: Shell, y: number, z: number, foot: number): void {
  // The clamp over the rail, then the block, flat behind and low ahead of the drum.
  m.use(f.dark);
  m.side(poly([
    [z - 0.0160, foot], [z - 0.0160, foot + 0.0062, 0.0012], [z + 0.0292, foot + 0.0062, 0.0012], [z + 0.0292, foot],
  ], 0.0008), 0.0318, { bevel: 0.0012 });
  const FLOOR = y - 0.0125;
  m.use(f.body);
  m.side(poly([
    [z - 0.0140, foot + 0.0040], [z - 0.0140, y - 0.0172, 0.0014], [z - 0.0060, FLOOR, 0.0020], [z + 0.0276, FLOOR, 0.0026], [z + 0.0276, foot + 0.0040],
  ], 0.0012, 5), 0.0294, { bevel: 0.0012, smooth: 45 });
  m.mirror(() => {
    // The walls either side of the channel: up along the drum's side to a rounded top a hair under the line of sight.
    m.use(f.body);
    m.at([0.0114, 0, 0], null, () => m.side(poly([
      [z - 0.0125, y - 0.0180], [z - 0.0105, y - 0.0150, 0.0020], [z + 0.0060, y - 0.0022, 0.0030], [z + 0.0165, y - 0.0012, 0.0050],
      [z + 0.0262, y - 0.0068, 0.0070], [z + 0.0276, y - 0.0180],
    ], 0.0012, 7), 0.0066, { bevel: 0.0013, smooth: 45 }));
    // The base's cross pin, and the clamp's bolt.
    for (const [x, r, dy, dz] of [[0.0147, 0.0025, -0.0125, 0.0200], [0.0159, 0.0021, -0.0247, -0.0060]] as const) {
      m.at([x, y + dy, z + dz], [0, Math.PI / 2, 0], () => {
        m.use(F.black);
        m.cyl(r + 0.0008, 0.0008, 20, 0);
        m.use(STEEL_BRIGHT);
        m.at([0, 0, 0.0004], null, () => m.cyl(r, 0.0010, 18, 0.0004));
        m.use(F.black);
        m.at([0, 0, 0.0009], [0, 0, 0.6], () => m.box(r * 1.4, 0.0006, 0.0005, 0));
      });
    }
  });
  // The lock screw's domed head on the channel's floor, behind the drum.
  m.at([0, FLOOR + 0.0004, z + 0.0185], [Math.PI / 2, 0, 0], () => {
    m.use(F.black);
    m.cyl(0.0058, 0.0008, 28, 0);
    m.use(f.dark);
    m.at([0, 0, -0.0006], null, () => m.cyl(0.0048, 0.0018, 26, 0.0007));
    m.use(F.black);
    m.at([0, 0, -0.0016], null, () => m.box(0.0066, 0.0010, 0.0006, 0));
  });

  m.at([0, y - DRUM_R * Math.sin(DRUM_LEAN), z - DRUM_R * (Math.cos(DRUM_LEAN) - 1)], [-DRUM_LEAN, 0, 0], () => {
    const skin = (): void => { m.use(f.dark); };
    const inside = (): void => { m.use(F.black); };
    quarter(m, 0, PEEP_R, skin, inside);
    const SIDE = [0.0022, 0.0028] as const;
    quarter(m, Math.PI / 2, SIDE[0], skin, inside);
    quarter(m, -Math.PI / 2, SIDE[1], skin, inside);
    // The front: plain wall under the dip in the rim.
    const front = (r: number, u: number, v: number, out: THREE.Vector3): void => {
      const a = Math.PI + (u - 0.5) * Math.PI / 2;
      out.set(Math.sin(a) * r, DRUM_FOOT + (rim(a) - DRUM_FOOT) * v, Math.cos(a) * r);
    };
    skin();
    m.surface(14, 3, (u, v, out) => front(DRUM_R, u, v, out));
    inside();
    m.surface(14, 3, (u, v, out) => front(DRUM_R - DRUM_WALL, u, v, out), { flip: true });
    // The rim's edge, worn bright, and the drum's floor.
    m.use(f.body);
    m.surface(64, 1, (u, v, out) => {
      const a = u * Math.PI * 2;
      const r = DRUM_R - DRUM_WALL * v;
      out.set(Math.sin(a) * r, rim(a), Math.cos(a) * r);
    }, { wrapU: true });
    m.use(F.black);
    m.at([0, -0.0088, 0], [Math.PI / 2, 0, 0], () => m.cyl(DRUM_R - DRUM_WALL + 0.0002, 0.0010, 28, 0));
    // The checkering round the rim: small raised studs, every other row shifted half a step, none over a hole.
    m.use(f.body);
    const COUNT = 40;
    for (let row = 0; row < 4; row++) for (let i = 0; i < COUNT; i++) {
      const a = (i + (row % 2) / 2) / COUNT * Math.PI * 2;
      const at = rim(a) - 0.0012 - row * 0.0015;
      const clear = (mid: number, r: number): boolean => Math.hypot(Math.atan2(Math.sin(a - mid), Math.cos(a - mid)) * DRUM_R, at) > r + 0.0011;
      if (!clear(0, PEEP_R) || !clear(Math.PI / 2, SIDE[0]) || !clear(-Math.PI / 2, SIDE[1])) continue;
      m.at([Math.sin(a) * DRUM_R, at, Math.cos(a) * DRUM_R], [0, a, 0], () => m.at([0, 0, 0], [0, 0, Math.PI / 4], () => m.box(0.00095, 0.00095, 0.0008, 0)));
    }
    // The collar it turns by, low on the wall.
    m.use(f.body);
    m.at([0, -0.0098, 0], [Math.PI / 2, 0, 0], () => m.pipe(DRUM_R + 0.0007, DRUM_R - 0.0004, 0.0030, 36));
  });
}

/** The front tunnel (local to the sight's z): `y` the sight line, `tube` the cocking tube's middle. */
export function hoodedFront(m: Mesher, f: Shell, y: number, tube: number): void {
  // A saddle rounded over the tube's sleeve, and the neck up to the hood.
  m.use(f.dark);
  m.front(poly([
    [-0.0128, tube + 0.0040, 0.0020], [0.0128, tube + 0.0040, 0.0020], [0.0118, tube + 0.0128, 0.0050], [0.0070, tube + 0.0172, 0.0030],
    [-0.0070, tube + 0.0172, 0.0030], [-0.0118, tube + 0.0128, 0.0050],
  ], 0.0012, 5), 0.0200, { bevel: 0.0018, smooth: 45 });
  m.use(f.body);
  m.front(poly([
    [-0.0070, tube + 0.0150], [0.0070, tube + 0.0150], [0.0058, y - 0.0120, 0.0030], [0.0082, y - 0.0070], [-0.0082, y - 0.0070], [-0.0058, y - 0.0120, 0.0030],
  ], 0.0008, 5), 0.0136, { bevel: 0.0014, smooth: 45 });
  m.at([0, y, 0], null, () => {
    // The tunnel: rounded lips, two ribs round its middle.
    const R = 0.0112;
    const BORE = 0.0091;
    const half = 0.0088;
    m.use(f.body);
    m.lathe([
      [BORE, half, 0.0005], [R - 0.0004, half, 0.0009], [R, half - 0.0022, 0.0004],
      [R, 0.0034, 0.0002], [R + 0.0006, 0.0029, 0.0002], [R + 0.0006, 0.0013, 0.0002], [R, 0.0008, 0.0002],
      [R, -0.0008, 0.0002], [R + 0.0006, -0.0013, 0.0002], [R + 0.0006, -0.0029, 0.0002], [R, -0.0034, 0.0002],
      [R, -half + 0.0022, 0.0004], [R - 0.0004, -half, 0.0009], [BORE, -half, 0.0005], [BORE, half, 0],
    ], 40);
    // The post inside, its tip on the sight line, on a block at the tunnel's floor, and the tritium dot on its face.
    m.use(f.dark);
    m.at([0, -0.0083, 0], null, () => m.box(0.0060, 0.0022, 0.0080, 0.0006));
    m.front(poly([[-0.0016, -0.0084], [0.0016, -0.0084], [0.0009, 0], [-0.0009, 0]], 0.0003), 0.0034, { bevel: 0.0003 });
    m.glow('sight', () => m.at([0, -0.0012, 0.0018], null, () => m.cyl(0.00088, 0.0005, 10, 0)));
  });
}

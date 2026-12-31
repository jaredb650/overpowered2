/**
 * The Sabot's side clip: darts stacked in an open steel frame off its left flank, so every brass case, amber petal and black point is in
 * the open. It hangs straight down (owner, 2026-12-31: "just vertical, then feeding into the side"). Each shot the bolt takes the top dart
 * sideways into the receiver and the stack climbs one place.
 */
import type { Mesher, V3 } from '../kit/mesher';
import { circle, poly, rect, slot } from '../kit/shapes';
import { hexX, screwX } from '../kit/details';
import {
  AMBER, BLACK, CASE_R, COAT, COAT_DARK, DART, DECK, HALF, OXIDE, OXIDE_DEEP, POLY, STEEL_RAW, dart,
} from './sabotParts';
import { F } from '../kit/finishes';

/** The top dart's middle, the clip's lean off the vertical, and the step between two darts. */
export const CLIP: V3 = [-0.0465, 0.0545, -0.1000];
export const LEAN = 0;
export const STEP = 0.0242;
export const STD_ROUNDS = 5;
export const BIG_ROUNDS = 9;
/** The way down the clip, in the gun's frame. */
export const CLIP_OUT: V3 = [Math.sin(LEAN), -Math.cos(LEAN), 0];
/** The special loads, each a sleeve on the dart (mods `raufoss`, `sabotPyro`, `sabotFins`). */
export const LOADS = ['Raufoss', 'Pyro', 'Fins'] as const;
export const roundName = (big: boolean, i: number): string => `${big ? 'big' : 'std'}${i}`;
export const loadNames = (load: (typeof LOADS)[number]): string[] => [
  ...Array.from({ length: STD_ROUNDS }, (_, i) => `${roundName(false, i)}${load}`), ...Array.from({ length: BIG_ROUNDS }, (_, i) => `${roundName(true, i)}${load}`),
];

const leaned = (m: Mesher, fn: () => void): void => m.at([0, 0, 0], [0, 0, LEAN], fn);

/** What tells one load from another at a glance: the nose, and what is under the petals. */
function sleeve(m: Mesher, load: (typeof LOADS)[number]): void {
  if (load === 'Fins') {
    // Steering vanes folded back along the petals.
    m.use(STEEL_RAW);
    for (let i = 0; i < 3; i++) m.at([0, 0, 0], [0, 0, Math.PI / 6 + (i * Math.PI * 2) / 3], () => m.side([[-0.0340, 0.0050], [-0.0400, 0.0118], [-0.0530, 0.0132], [-0.0520, 0.0050]], 0.0010, { bevel: 0.0002 }));
    m.lathe([[0.0036, -0.0640, 0], [0.0046, -0.0650], [0.0046, -0.0700], [0.0030, -0.0720, 0]], 12, { chamfer: 0.0003 });
    return;
  }
  const pyro = load === 'Pyro';
  m.use(pyro ? { color: 0xc9c2b4, rough: 0.42, metal: 0.75, wear: 0 } : { color: 0x46573a, rough: 0.5, metal: 0.1, wear: 0 });
  m.lathe([[0.0036, -0.0600, 0], [0.0050, -0.0615], [0.0050, -0.0700], [0.0032, -0.0800], [0, -0.0890, 0]], 14, { chamfer: 0.0002 });
  m.use(pyro ? F.black : F.bureauRed);
  m.lathe([[0.0086, -0.0190, 0], [0.0089, -0.0194], [0.0089, -0.0232], [0.0086, -0.0236, 0]], 18, { chamfer: 0 });
}

/** The frame for `n` darts and the darts in it, hung from the top dart's middle. */
function clip(m: Mesher, big: boolean): void {
  const n = big ? BIG_ROUNDS : STD_ROUNDS;
  const L = (n - 1) * STEP + CASE_R + 0.0060, T = CASE_R + 0.0010, mid = (T - L) / 2, H = L + T;
  const back = DART.back + 0.0024;
  leaned(m, () => {
    // Behind the heads: a flat steel plate cut open down its middle, so the primers show.
    m.use(OXIDE);
    m.at([0.0006, 0, back], null, () => m.front(rect(-0.0136, -L, 0.0136, T, 0.0034, 4), 0.0032, { bevel: 0.0009, holes: [slot(-0.0006, -L + 0.0170, -0.0006, -0.0010, 0.0074, 8)] }));
    // The gun's side of it: a wall as long as the cases, drilled.
    m.at([0.0134, 0, 0], null, () => m.side(rect(-0.0200, -L, back, T - 0.0020, 0.0030, 3), 0.0024, {
      bevel: 0.0007, holes: Array.from({ length: n - 1 }, (_, i) => circle(0.0260, -(i + 0.5) * STEP, 0.0070, 14)),
    }));
    // The open side: two straps and a comb the necks click into. Nothing else.
    m.use(OXIDE_DEEP);
    for (const [z, w] of [[0.0500, 0.0070], [0.0000, 0.0060]] as const) m.at([-0.0124, mid - 0.0040, z], null, () => m.box(0.0018, H - 0.0080, w, 0.0006));
    m.mirror(() => m.at([0.0108, mid - 0.0040, -0.0190], null, () => m.box(0.0040, H - 0.0080, 0.0040, 0.0010)));
    for (const z of [0.0500, 0.0000]) m.at([0.0006, -L + 0.0010, z], null, () => m.box(0.0270, 0.0026, 0.0068, 0.0006));
    m.use(STEEL_RAW);
    for (let i = 0; i < n; i++) m.at([-0.0132, -i * STEP - STEP / 2, 0.0500], [0, Math.PI / 2, 0], () => m.cyl(0.0014, 0.0012, 8, 0.0003));
    // The foot: a block with a pull a gloved thumb goes through.
    m.use(COAT_DARK);
    m.at([0.0004, -L - 0.0036, 0.0280], null, () => m.box(0.0300, 0.0110, 0.0980, 0.0022, 0.0040));
    m.use(POLY);
    m.at([-0.0004, -L - 0.0088, 0.0280], null, () => m.side(poly([[-0.0360, 0.0020], [-0.0300, -0.0120, 0.005], [0.0300, -0.0120, 0.005], [0.0360, 0.0020]], 0.002, 4), 0.0160, { bevel: 0.0020, holes: [poly([[-0.0250, 0.0000], [-0.0220, -0.0072, 0.003], [0.0220, -0.0072, 0.003], [0.0250, 0.0000]], 0.002, 4)] }));
    m.mirror(() => screwX(m, 0.0154, -L - 0.0030, 0.0560, 1, 0.0022));
  });
  m.part(big ? 'followBig' : 'followStd', [0, 0, 0], () => leaned(m, () => {
    m.use(STEEL_RAW);
    m.at([0.0004, -n * STEP + 0.0050, 0.0260], null, () => m.box(0.0190, 0.0036, 0.0700, 0.0010));
    m.use(OXIDE_DEEP);
    m.at([0.0004, -n * STEP - 0.0030, 0.0260], null, () => m.box(0.0110, 0.0120, 0.0300, 0.0010));
  }));
  for (let i = 0; i < n; i++) {
    const name = roundName(big, i);
    m.part(name, [0, 0, 0], () => {
      leaned(m, () => m.at([0, -i * STEP, 0], null, () => dart(m, i < 5)));
      for (const load of LOADS) m.part(`${name}${load}`, [0, 0, 0], () => leaned(m, () => m.at([0, -i * STEP, 0], null, () => sleeve(m, load))));
    });
  }
}

export function clips(m: Mesher): void {
  m.part('clip', CLIP, () => {
    m.part('clipStd', [0, 0, 0], () => clip(m, false));
    m.part('clipBig', [0, 0, 0], () => clip(m, true));
  });
}

/** The tower the clip locks into, off the upper's flank, and the caged gate over the top dart. */
export function feed(m: Mesher): void {
  // The well: a wall down the flank, a lip round the clip's mouth, a ramp at its front.
  m.at([CLIP[0], CLIP[1], CLIP[2]], null, () => {
    m.use(OXIDE);
    m.at([0.0205, 0.0010, 0.0000], null, () => m.front(poly([[-0.0050, -0.0260, 0.002], [0.0060, -0.0260, 0.001], [0.0060, 0.0240, 0.001], [-0.0020, 0.0240, 0.003], [-0.0062, 0.0160, 0.002]], 0.001, 3), 0.1700, { bevel: 0.0014 }));
    leaned(m, () => {
      m.use(OXIDE_DEEP);
      // The mouth's collar: a frame the clip slides up through.
      m.at([0.0000, -0.0140, 0.0260], null, () => m.top(rect(-0.0186, -0.0560, 0.0190, 0.0560, 0.0040, 4), 0.0100, { bevel: 0.0014, holes: [rect(-0.0152, -0.0510, 0.0158, 0.0510, 0.0020, 3)] }));
      m.use(COAT);
      m.at([-0.0190, -0.0140, 0.0260], null, () => m.box(0.0018, 0.0064, 0.0700, 0.0007));
      hexX(m, -0.0190, -0.0140, 0.0680, -1, 0.0026);
      hexX(m, -0.0190, -0.0140, -0.0160, -1, 0.0026);
    });
    // The front guide the points ride up behind, a bare prong either side of them.
    m.use(OXIDE);
    m.at([0.0100, -0.0040, -0.0790], null, () => m.box(0.0180, 0.0300, 0.0060, 0.0014, 0.0030));
    // The release: a paddle at the back of the well.
    m.use(STEEL_RAW);
    m.at([0.0060, -0.0220, 0.0850], [0.3, 0, 0], () => m.box(0.0140, 0.0180, 0.0040, 0.0012));
  });
  m.part('gate', [-HALF - 0.0010, DECK - 0.0030, CLIP[2]], () => {
    // Three bent ribs and two bars: a cage, so the dart under it is never hidden.
    const rib = poly([[0.0010, -0.0024], [0.0010, 0.0028], [-0.0220, 0.0020, 0.006], [-0.0410, -0.0110, 0.008], [-0.0450, -0.0230, 0.002], [-0.0412, -0.0238, 0.001], [-0.0374, -0.0130, 0.006], [-0.0205, -0.0022, 0.005]], 0.0010, 5);
    m.use(OXIDE);
    for (const z of [-0.0290, 0.0200, 0.0660]) m.at([0, 0, z], null, () => m.front(rib, 0.0090, { bevel: 0.0010, smooth: 50 }));
    m.at([-0.0250, -0.0004, 0.0190], [0, 0, 0.62], () => m.box(0.0090, 0.0034, 0.1040, 0.0010));
    m.use(COAT);
    m.at([-0.0432, -0.0190, 0.0190], [0, 0, 1.2], () => m.box(0.0100, 0.0036, 0.1080, 0.0012));
    // The thumb tab the hand lifts it by, and the hinge pin.
    m.use(POLY);
    m.at([-0.0480, -0.0210, 0.0560], [0, 0, 0.5], () => m.box(0.0100, 0.0040, 0.0240, 0.0014, 0.0030));
    m.use(STEEL_RAW);
    m.cyl(0.0030, 0.1500, 12, 0.0006);
  });
  void BLACK; void AMBER;
}

type Parts = Record<string, { visible: boolean; position: { x: number; y: number } }>;

/** How far the bolt shoves the top dart, sideways into the receiver. */
const TAKE = 0.0440;

/**
 * Stands `n` darts against the top of a clip of `size`. `behind` is what is left of the last shot's climb, 1 to 0; until the climb is over
 * the dart the bolt is taking is still seen, `taken` of its way into the gun.
 */
export function stack(P: Parts, big: boolean, n: number, behind: number, taken: number): void {
  const size = big ? BIG_ROUNDS : STD_ROUNDS;
  const spent = size - n;
  const up = (spent - behind) * STEP;
  const move = (p: { position: { x: number; y: number } }): void => { p.position.x -= CLIP_OUT[0] * up; p.position.y -= CLIP_OUT[1] * up; };
  for (let i = 0; i < size; i++) {
    const r = P[roundName(big, i)]!;
    const going = i === spent - 1 && behind > 0 && taken < 1;
    r.visible = i >= spent || going;
    move(r);
    if (going) r.position.x += TAKE * taken;
  }
  move(P[big ? 'followBig' : 'followStd']!);
}

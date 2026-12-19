/**
 * The Quiver's numbers and hooks, with no model in them: the launcher's sizes, where each launcher mod puts its tubes, when
 * each push of a reload lands, and the Overcharge mod's charge. The weapon system may import this file; it pulls in nothing.
 * The geometry is models/quiver.ts (the launcher as issued) and models/quiverParts.ts (its mods).
 */

/** Height of the block's centre above the grip, the half spacing of the tubes, and a tube's bore. */
export const AXIS = 0.098;
export const SP = 0.029;
export const BORE = 0.024;
/** The housing: half its width and height, and where it starts and ends along Z. */
export const HALF = SP + BORE + 0.008;
export const REAR = 0.2;
export const FACE = -0.49;
/** The housing's top, which the deck mods stand on, and its underside. */
export const TOP = AXIS + HALF;
export const BELLY = AXIS - HALF;
/** A round's pivot along Z. */
export const ROUND_Z = -0.3;

export type Tube = readonly [number, number];
/** The launcher on the grip: the box as issued, the six-tube pod, the micro-missile pod or the SAM tube. */
export type Launcher = 'box' | 'six' | 'micro' | 'sam';
/** How the six-tube pod's tubes are arranged. The page's `?six=` picks one; the game builds `SIX_DEFAULT`. */
export type SixKind = 'twin' | 'comb' | 'ring';
export const SIX_KINDS: readonly SixKind[] = ['twin', 'comb', 'ring'];
export const SIX_DEFAULT: SixKind = 'twin';

/** The arrangement to build: `?six=twin|comb|ring` on the page, else the default. */
export function sixKind(): SixKind {
  const search = (globalThis as { location?: { search?: string } }).location?.search;
  const asked = search ? new URLSearchParams(search).get('six') : null;
  return SIX_KINDS.includes(asked as SixKind) ? asked as SixKind : SIX_DEFAULT;
}

/** The box's tubes in X and Y above the grip, in firing order: top left, top right, bottom left, bottom right, seen from behind. */
export const BOX_TUBES: readonly Tube[] = [[-SP, AXIS + SP], [SP, AXIS + SP], [-SP, AXIS - SP], [SP, AXIS - SP]];

/** Twin pods: the height of the pods' middle, the inner tube and the outer pair of each. */
const TWIN_Y = 0.076;
/** Ring: the drum's middle and the circle its six tubes stand on. */
export const RING_Y = 0.122;
export const RING_R = 0.056;
/** Comb: the two rows. */
const COMB_Y = [0.123, 0.072] as const;

/** The six-tube pod's tubes, in firing order, sides taking turns. */
export const SIX_TUBES: Readonly<Record<SixKind, readonly Tube[]>> = {
  // Two pods of three either side of the spine: the outer pair of each and the one inboard.
  twin: [[-0.076, TWIN_Y + 0.027], [0.076, TWIN_Y + 0.027], [-0.029, TWIN_Y], [0.029, TWIN_Y], [-0.076, TWIN_Y - 0.027], [0.076, TWIN_Y - 0.027]],
  // Two rows of three, the top row half a tube to the right of the bottom one.
  comb: [[-0.0435, COMB_Y[0]], [0.0725, COMB_Y[0]], [-0.0725, COMB_Y[1]], [0.0435, COMB_Y[1]], [0.0145, COMB_Y[0]], [-0.0145, COMB_Y[1]]],
  // Six round a hub.
  ring: [
    [-0.0485, RING_Y + 0.028], [0.0485, RING_Y + 0.028], [0, RING_Y + RING_R], [0, RING_Y - RING_R], [-0.0485, RING_Y - 0.028], [0.0485, RING_Y - 0.028],
  ],
};

/** The SAM tube: its middle above the grip, its radius, its mouth and its tail. */
export const SAM = { y: 0.102, r: 0.065, face: -0.6, rear: 0.36 } as const;

/** The micro pod's cells in the cassette's face, centre out so the stream leaves from the middle first: X and Y off the block's middle. */
export const MICRO_CELLS: readonly Tube[] = (() => {
  const out: [number, number][] = [];
  // Six across, four ranks. Keep a full lip around the outside cells of the cassette.
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 6; col++) out.push([(col - 2.5) * 0.0186, (row - 1.5) * 0.022]);
  }
  return out.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
})();
/** Groups the micro pod's rounds are drawn in: a group shows while one of its rounds is still loaded. */
export const MICRO_GROUPS = 6;

/**
 * How far each launcher lifts what stands on the deck (`top`), and where it moves the painter, metres from where the box has
 * them. The deck mods keep inside `DECK` either side of the middle, the width of the narrowest deck.
 */
export const DECK = 0.04;
export const MOUNT: Readonly<Record<SixKind | 'micro' | 'sam', { top: number; painterX: number; painterY: number }>> = {
  twin: { top: 0, painterX: 0.021, painterY: 0.042 },
  comb: { top: 0, painterX: -0.034, painterY: 0 },
  ring: { top: 0.05, painterX: -0.026, painterY: 0.004 },
  micro: { top: 0, painterX: 0, painterY: 0 },
  sam: { top: 0.013, painterX: 0, painterY: 0 },
};

/**
 * When each push of a reload lands, as a share of the reload: the box's four rounds, the pod's six, the micro pod's one
 * cassette and the SAM's one missile. The box and six-tube reload sounds use the same times.
 */
export const QUIVER_PUSH: Readonly<Record<Launcher, readonly number[]>> = {
  box: [0.24, 0.4, 0.56, 0.72],
  six: [0.2, 0.31, 0.42, 0.53, 0.64, 0.75],
  micro: [0.56],
  sam: [0.62],
};

let overcharge = 0;
/**
 * The Overcharge mod's charge, 0 to 1: the capacitor bank's strip lights a segment at a time as it builds, and the cans' bands
 * warm with it. The weapon system sets it while the trigger is held after the locks are full and back to 0 when the salvo
 * leaves, the gun is put away or the charge is dropped. The lock lamps keep `ViewmodelRig.setCharge`.
 */
export function setQuiverOvercharge(level: number): void {
  overcharge = level < 0 ? 0 : level > 1 ? 1 : level;
}
export function quiverOvercharge(): number {
  return overcharge;
}

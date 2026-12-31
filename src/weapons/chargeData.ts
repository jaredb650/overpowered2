/** The satchel's charge mods as numbers and names, with nothing that runs (weapons/charges.ts has that). */
import type { ChargeKind } from '../core/gameplay';

/** Every kind, in the order it is numbered on the wire (net/world/remoteFire.ts `ch`). Add at the end only. */
export const CHARGE_KINDS: readonly ChargeKind[] = ['demo', 'mine', 'claymore', 'shaped', 'tankmine', 'ied'];

/** What the HUD calls the charge in hand. */
export const CHARGE_LABEL: Readonly<Record<ChargeKind, string>> = {
  demo: 'DEMO', mine: 'AP MINE', claymore: 'CLAYMORE', shaped: 'SHAPED', tankmine: 'AT MINE', ied: 'HOLD TO PLANT',
};

export const CHARGES = {
  /** Seconds a mine, a claymore or a trip beam takes to arm once it lies still, and between two looks for someone to set it off. */
  arm: 0.75, look: 0.04,
  /** `step` metres from its middle to a man's feet and `rise` up or down; `click` frames from the click to the blast. */
  mine: {
    radius: 4.5, blast: 260, step: 0.85, rise: 0.9, click: 5,
    /** What the man on it takes to each leg, on top of the blast, and how readily that takes it off. */
    leg: 170, sever: 14, stood: 1.25,
  },
  claymore: {
    /** The small blast of the case itself, behind and beside it. */
    radius: 2.6, blast: 90,
    /** Half the fan across (30 degrees) and up and down (8), radians; how far a ball flies. */
    across: 0.524, tall: 0.14, reach: 48,
    /** Balls in the fan, and the frames they are thrown over. */
    frames: 6, balls: 110, damage: 46, pierce: 1, from: 9, floor: 0.35,
    /** Every body in the fan also gets `each` balls sent at it, and up to `close` more the nearer he is than `far`; `aimed` in all. */
    aimed: 44, each: 2, close: 6, far: 8,
    /** It goes off by itself on a man this near in front, within this share of the fan. */
    trip: 5.5, tripShare: 0.85,
    /** How high its face stands off the ground. */
    height: 0.17,
  },
  shaped: {
    /** What little blast there is, at the charge. */
    radius: 1.8, blast: 80,
    /** The trip beam, how near the middle of it a body has to come, and how far the jet goes. */
    beam: 16, trip: 0.45, reach: 45,
    /** Metres round its line the jet kills in, what it does to a man, a machine or a boss, and to a vehicle's armour. */
    width: 0.34, damage: 900, boss: 1100, vehicle: 1100, wall: 260,
    /** One wall no thicker than this does not stop it. */
    pierce: 0.35, bodies: 10,
  },
  tankmine: {
    radius: 5.5, blast: 300,
    /** Metres from it, or from a point `belly` over it, to the hull that sets it off; what they take, in `under` metres. */
    near: 0.45, belly: 0.6, under: 2.4, vehicle: 1300, heavy: 1500,
    click: 5,
    /** Thrown onto a hull it clamps there and goes off after this many frames. */
    clamp: 32,
  },
  /** Never thrown: held down onto a spot in `reach`, `plant` seconds of it. Two lie about at most, and one is worth `unit` satchels. */
  ied: {
    radius: 16, blast: 1400, most: 2, unit: 4,
    plant: 1.5, reach: 2.7, slow: 0.35,
    /** Everyone and everything within `kill` metres in sight of it is dead (a boss is only hurt). The dome is drawn `dome` metres out. */
    kill: 10, dome: 26,
    /** Seconds the phone takes to come up open, its antenna to be pulled out, and the call: three keys, then it rings `rings` in. */
    open: 0.4, antenna: 0.6, call: 1.75, keys: [0.08, 0.24, 0.4], rings: 0.7,
  },
} as const;

/** The kinds that end as a plain blast do so in Projectiles.explode; these end in `fireCharge`. */
export const special = (kind: ChargeKind | null | undefined): boolean => kind != null && kind !== 'demo';
/** The kinds that lie on the ground: off a man or a wall they fall to the floor. */
export const lies = (kind: ChargeKind | null | undefined): boolean => kind === 'mine' || kind === 'claymore' || kind === 'tankmine';

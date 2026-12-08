/**
 * Every number of the Advisors' behaviour, in one place (docs/notes/elite-advisors.md). Metres and seconds. Their health,
 * plates, speed and gun are the foundation's (../plan.ts).
 */

export const KICK = {
  /** Distance to the player a kick may start from. */
  min: 3,
  max: 6.4,
  /** Seconds the tell runs before his feet leave the floor, and when the landing spot is locked (a later dash is a miss). */
  tell: 0.55,
  lock: 0.3,
  /** Takeoff, strike and touchdown, seconds from the start; the whole move; the extra beat after a miss. */
  takeoff: 0.58,
  strike: 0.87,
  land: 1.1,
  end: 1.55,
  whiffExtra: 0.15,
  /** The furthest the flight carries him, and the height its root rises. */
  lunge: 4.2,
  apex: 0.45,
  /** How near the player his root is at the strike: his boot at full stretch is just in front of the eyes, not through them. */
  short: 1.45,
  /** Run-in speed during the tell, m/s. */
  run: 7.2,
  damage: 32,
  /** The strike's reach from his root, and the cosine of the arc in front of him that it covers. */
  reach: 2,
  arc: 0.2,
  /** Launch given to the player, m/s: about 4.5 m of knockback (measured in game: 12.6 threw him 4.1 m, 14 threw him 5). */
  push: 13.3,
  /** Seconds before he may kick again, and before anyone in his team may. */
  cooldown: 9,
  teamLock: 4.5,
  /** Damage taken during the tell that calls the kick off. */
  breakDamage: 90,
} as const;

export const DIVE = {
  min: 6,
  max: 19,
  /** Seconds: feet leave, touch the floor again, on his knee, and the whole move. */
  leave: 0.25,
  touch: 0.97,
  knee: 1.42,
  end: 1.65,
  /** How far he travels, and the share of it done in the air. */
  length: 4.1,
  shortest: 2.6,
  airShare: 0.72,
  /** The root's rise on top of the pose's own. */
  apex: 0.35,
  /** Shots: first at, apart, how many, damage each. */
  first: 0.32,
  gap: 0.09,
  shots: 8,
  damage: 6,
  /** Muzzle speed of the dive's rounds, m/s, and the share of the ordinary aim error. */
  speed: 105,
  error: 0.9,
  cooldown: 6.5,
  /** Seconds before another man of the team may dive. */
  teamLock: 1.1,
} as const;

export const VAULT = {
  seconds: 0.6,
  /** The cover's height he can take: over the floor. */
  lowest: 0.45,
  highest: 1.3,
  /** How far ahead he looks for it, how thick it may be, and how far past it he lands. */
  ahead: 1.8,
  depth: 1.7,
  past: 0.75,
  cooldown: 2.5,
} as const;

export const LEAP = {
  /** Widest gap and greatest rise or drop. */
  reach: 5.5,
  shortest: 2.2,
  rise: 1.2,
  drop: 2.8,
  /** Seconds in the air: `base + per * metres`. */
  base: 0.4,
  per: 0.06,
  apex: 0.7,
  land: 0.45,
  /** A leap is only worth it when walking there is this much further than the jump. */
  saves: 1.8,
  cooldown: 5,
  /** He does not jump back to where he last jumped from, for this long and within this far of it. */
  back: 12,
  backNear: 3,
} as const;

export const SMOKE = {
  release: 0.4,
  pop: 0.55,
  end: 0.8,
  /** How far in front of him the canister lands. */
  throwOut: 2.2,
  charges: 2,
  /** Seconds before anyone in the team drops another. */
  teamCooldown: 14,
  radius: 6,
} as const;

export const DODGE = {
  /** The crosshair held on him this long. */
  aimed: 0.14,
  cooldown: 3.2,
  /** Closer than this a slip step, further a combat roll. */
  rollFrom: 10,
  rollLength: 2.4,
  rollSeconds: 0.6,
  slipLength: 1.3,
  slipSeconds: 0.34,
  /** Not at arm's length: that is a fight, not a duel. */
  nearest: 3.5,
} as const;

export const PATCH = {
  seconds: 1.4,
  /** Teammate under this share of health (or down) is worth patching, and gets this share back. */
  below: 0.6,
  heal: 0.35,
  revive: 0.45,
  reach: 1.05,
  /** How far he will go to do it. */
  seek: 14,
  cooldown: 11,
  /** Not with the player this close. */
  danger: 6,
} as const;

export const MID_AIR = {
  /** A single hit this big, or this much within one flight, knocks him out of the air. */
  single: 55,
  total: 80,
  /** The speed he is knocked down at, m/s. */
  fall: 5,
} as const;

export const HUNT = {
  think: 0.2,
  /** Where each man wants to be around the player. */
  near: 5,
  far: 9,
  /** Seconds before a fresh bearing, and the player's move that forces one. */
  rebear: 5,
  moved: 6,
  replan: 0.9,
  sprint: 6,
  run: 5.2,
  stalk: 2.6,
  swagger: 1.7,
  /** Stalking: out of his sight and nearer than this. */
  stalkWithin: 18,
  /** Swagger: nothing has threatened him for this long, between these distances. */
  swaggerCalm: 2.2,
  swaggerMin: 9,
  swaggerMax: 34,
  /** Seconds a hunter may make no headway before he takes the plain way. */
  stuck: 1.4,
} as const;

/** Volume of an Advisor's footfall: stalking he can hardly be heard. */
export const STEPS = { stalk: 0.07, walk: 0.32, run: 0.45, near: 4, far: 24 } as const;

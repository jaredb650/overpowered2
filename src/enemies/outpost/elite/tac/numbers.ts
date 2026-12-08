/**
 * The tactics builder's numbers (docs/notes/elite-tactics.md): distances in metres, times in seconds. Data only.
 * Slots are given in the shield bearer's frame: x to his right, z forward (so a man sheltering behind has z < 0).
 */

export const FORM = {
  /** Behind a shield: the first two are the shotguns' (and SMG's) places, the third the medic's. Spaced so bodies do not jostle. */
  shelter: [{ x: -0.82, z: -1.45 }, { x: 0.82, z: -1.45 }, { x: 0, z: -2.1 }] as readonly { x: number; z: number }[],
  /** The same, spread out against explosives, and staggered against rounds that go through the shield. */
  shelterSpread: [{ x: -0.98, z: -1.78 }, { x: 0.98, z: -1.78 }, { x: 0, z: -3.1 }] as readonly { x: number; z: number }[],
  shelterStagger: [{ x: -1.2, z: -1.55 }, { x: 0.55, z: -2.2 }, { x: -0.35, z: -3.2 }] as readonly { x: number; z: number }[],
  /** Single file through a doorway: metres back along the way the bearer walked. */
  file: [1.45, 2.3, 3.3] as readonly number[],
  /** Closer than this to the bearer's target (and seen), the sheltered shotguns break out both sides; wider again, they fall back in. */
  fanAt: 10,
  fanClose: 12,
  /** A fanned man goes no further from the bearer than this: the shield stays part of the fight. */
  fanLeash: 7.5,
  /** How fast the formation turns about the bearer, rad/s: slower than the shield, so the men can keep their places. */
  turn: 1.8,
  /** Against a rusher they stay tight until he is this close. */
  fanAtMelee: 6.5,
  /** The flare out: metres to the side and forward of the bearer, then in on the player from this many degrees off his line. */
  fanSide: 3.1,
  fanForward: 1.1,
  fanAngle: 58,
  fanAngleThird: 105,
  fanRange: 4.6,
  /** Seconds without anyone seeing him before the fan folds back. */
  fanLost: 3.5,
  /** The shield bearer's own pace in a fight, m/s, and on the approach. */
  bearerPace: 2.45,
  bearerMarch: 3.0,
  /** He plants this far from the player. */
  plant: 4.6,
  /** He waits while a sheltered man is further back than this. */
  waitFor: 3.9,
  /** A fight beyond this is an approach: no pausing, no peeking. */
  approach: 22,
  /** Base of fire: metres behind the anchor and to a side, and how far to the other side when the lane is blocked. */
  gunBack: 7.2,
  gunSide: 2.5,
  gunSideWide: 3.8,
  /** No friend closer than this to a gun's line, and no line across the shield's face. */
  laneRadius: 0.7,
  shieldMargin: 0.2,
  /** Seconds a blocked lane is waited out before he moves to find another. */
  laneBlocked: 0.9,
  /** Riflemen swing this wide off the player's line, and no nearer or further than this from him. */
  flankAngle: 74,
  flankNear: 11,
  flankFar: 22,
  flankEvery: 3.2,
  /** Losing a flanker tightens the rest by this many degrees. */
  flankTighten: 20,
  /** Ordnance behind the anchor. */
  rearBack: 12,
  /** A marksman's band and how often he looks for a better perch. */
  perchNear: 22,
  perchFar: 46,
  perchEvery: 6,
  /** A medic with no shield stands this far behind the gun he follows. */
  medicBack: 3,
  /** How often a team thinks, and how often a man re-checks whether he can walk straight to his place. */
  think: 0.2,
  /** Most nav nodes one of their route searches may open (the soldiers' own is 7000): a hopeless search stays cheap. */
  routeBudget: 3500,
  /** Another floor is a long way round the grid; a search that still fails is not tried again for this long. */
  climbBudget: 11000,
  /** A way round the whole of a big building (the Office needs up to 70,000): tried when the short search finds none, at most one such search a second for all of them. */
  longBudget: 90000,
  longGap: 1,
  /** A long route is walked this long before it is planned again. */
  longKeep: 4,
  routeBackoff: 2.5,
  /** With no route, a man whose place is this near the player follows the way to him instead (it knows the stairs). */
  flowNear: 14,
  walkCheck: 0.25,
  reroute: 0.9,
} as const;

export const LOSS = {
  /** The shield is gone: seconds to dive for cover, then bounding with this turn, each bound this long. */
  scatter: 2.2,
  scatterRadius: 9,
  bound: 2.7,
  boundStep: 5,
  /** Bounding stops closing here. */
  boundNear: 7,
  /** A dead man's work is taken up after this long. */
  recalc: 0.4,
} as const;

export const ENTRY = {
  /** The player indoors and the team this close to a door of his room: it stacks, if it saw or heard of him this lately. */
  stackReach: 17,
  knownFor: 14,
  /** Metres outside the door the shield waits. */
  stackOut: 1.7,
  /** Give up gathering after this long and go anyway. */
  gather: 3.5,
  /** After the throw, this long before they go in (a flash has to go off first). */
  afterThrow: 1.35,
  /** The entry stays open this long after the player leaves or the team loses him. */
  keep: 5,
  /** At most this long outside waiting before the whole thing is given up and tried again. */
  patience: 10,
  /** A second door further than this walk is not worth splitting for. */
  secondReach: 28,
  /** Grenades are thrown only from outside blast reach. */
  grenadeMin: 5,
} as const;

export const HUNT = {
  /** Contact lost this long: they come after him. */
  lost: 2.2,
  /** Forgotten after this long. */
  memory: 24,
  /** Cut-off places: this far ahead of where he was going. */
  ahead: 13,
  spread: 55,
  every: 2.6,
  /** A perch at least this much higher than him is worth climbing to. */
  highEnough: 2.2,
} as const;

export const VIP = {
  /** A team will walk this far to wall up on someone who matters. */
  reach: 55,
  /** The shield stands this far in front of him, toward the player. */
  screen: 2.7,
  frameScreen: 4.2,
  /** Shotguns this far to each side of him. */
  ring: 2.6,
  /** A rusher this close to him is met. */
  intercept: 9,
  /** A shield team that is not the Escort steps in only while he is this close to the VIP, and goes back past the second. */
  borrowAt: 10,
  borrowUntil: 16,
  every: 1,
} as const;

export const ADAPT = {
  /** Explosives: this many kills by blast in a round, or this share with at least two. */
  blastKills: 3,
  blastShare: 0.25,
  /** Long or head shots. */
  longKills: 4,
  longShare: 0.3,
  longRange: 28,
  headRange: 14,
  /** Blade and boot. */
  meleeKills: 3,
  meleeShare: 0.25,
  /** Share of the fighting spent up high or off the floor, and the least seconds that counts. */
  highShare: 0.28,
  highSeconds: 9,
  highAbove: 2.2,
  /** Share of the fighting spent holding one spot. */
  campShare: 0.4,
  campSeconds: 20,
  campRadius: 5,
  campAfter: 6,
  /** Rounds through shields (or shields shot to pieces). */
  pierceHits: 3,
  /** A habit not seen for this many rounds is dropped. */
  forget: 2,
  /** Smoke over a long lane: how far off he must be, and no more often than this. */
  smokeFrom: 17,
  smokeEvery: 9,
  /** Zigzag amplitude and period when closing on a sniper. */
  zigzag: 1.35,
  zigzagPeriod: 2.1,
  /** Air support: indoors and apart for this long after a call. */
  airHide: 18,
  /** Shields angled this far off square, swapping side this often. */
  angle: 0.46,
  angleEvery: 2.2,
  /** Explosive: a facing shield between a blast and a man behind it lets this share through. */
  screened: 0.35,
  /** A grenade of his this close is answered; with more fuse than this left it can be thrown back. */
  grenadeNear: 5.5,
  throwBackFuse: 0.9,
  throwBackReach: 2.3,
  throwBackRest: 7,
} as const;

export const IDEAS = {
  /** Death lanes: a spot a friend died on is walked round for this long, this wide. */
  deathSeconds: 40,
  deathRadius: 2.8,
  deathSpots: 12,
  /** Reload rush: teams within this of him surge for this long when he starts a reload this long or longer. */
  rushReach: 24,
  rushSeconds: 1.9,
  rushEvery: 7,
  rushMinReload: 0.9,
} as const;

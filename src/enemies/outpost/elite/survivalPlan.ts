/**
 * OWNER: the SURVIVAL builder. Numbers and names for wounded rescue, fire, the mercy shot, deserters, the lift to the
 * garrison and the survival adaptations (docs/notes/elite-survival.md). Data only: no three.js, no game state.
 */
import type { EnemyId } from '../../../core/gameplay';
import type { EliteAdaptationId } from './plan';

/**
 * The damage source of an Elite executing a deserter. It starts `ally_`, so nothing pays, scores or confirms it, and the
 * Outpost's own kill handler passes it over (no Dread, no war-crime penalty).
 */
export const ELITE_DISCIPLINE = 'ally_elite_discipline';

export const FIRE_ELITE = {
  /** Share of the coating left at the start, and under which it is breached: put out below this, he never fights again. */
  full: 100,
  breach: 25,
  /** Stage 0 down to this, stage 1 below it. */
  intact: 60,
  /** Coating one burn costs: rolled out (or burnt itself out), and put out by a mate's foam. */
  rolled: 30,
  foamed: 15,
  /** Coating lost a second in the flamethrower's stream, and a second under white phosphorus or thermite (nothing puts those out). */
  hose: 12,
  hot: 35,
  /** White phosphorus or thermite with this much coating left or less is the end of him. */
  hotDoomed: 50,
  /** The stream counts as on him this long after its last touch. */
  hoseHold: 0.3,
  /** Share of the way to burnt through (`Enemy.burnCooked`) that is past saving. */
  doomedCooked: 0.75,
  /** The coated-suit adaptation: each burn costs this share. A fifth ordinary burn breaches instead of the third. */
  coated: 0.6,
  /** Seconds after he catches before he drops, by stage (0, 1, 2). */
  rollAfter: [[0.6, 1.1], [1.0, 1.5], [1.2, 1.8]] as readonly (readonly [number, number])[],
  /** Per stage 0..3: how fast the fire cooks him through, what each tick of it takes, and how much of a flame's own bite lands. */
  cook: [0.22, 0.4, 0.7, 0.4] as readonly number[],
  bite: [0.25, 0.5, 0.8, 0.8] as readonly number[],
  contact: [0.18, 0.35, 0.7, 1] as readonly number[],
  /** With coated suits, the flame's bite and the fire's are this share again. */
  coatedBite: 0.7,
  /** Burn survivor's life, seconds, and the health he is left with (as the garrison's, enemies/slowBurn.ts). */
  survivorHealth: 0.3,
  survivorLives: [60, 120] as readonly [number, number],
} as const;

/**
 * The roll's timeline in seconds (docs/notes/elite-survival.md, pose 1). The animator takes about 0.4 s to lay him flat, so
 * the turning starts only once he is down.
 */
export const ROLL = {
  /** He starts down. */
  kneel: 0.1,
  /** He hits the floor. */
  flat: 0.4,
  /** The turn onto his back starts, and is done. */
  roll: 0.52,
  turn: 0.86,
  smother: 1.08,
  back: 1.34,
  settle: 1.55,
  push: 1.85,
  end: 2.3,
  /** Metres he slides to the side as he turns over. */
  slide: 0.3,
} as const;

export const FOAM = {
  /** Charges in a canister, seconds between uses. */
  charges: 3,
  cooldown: 6,
  /** Furthest he will go to a burning mate, and how close he sprays from. */
  seek: 9,
  reach: 2.3,
  /** Timeline, seconds: nozzle up, jet on, fire out, jet off, stowed. */
  up: 0.2,
  jet: 0.35,
  out: 0.7,
  off: 1.4,
  end: 1.6,
  /** Longest a man stands waiting for foam before he drops and rolls after all. */
  wait: 2.2,
} as const;

export const MERCY = {
  /** Furthest shooter, and the player must be at least this far from him (not mid fist fight). */
  reach: 14,
  playerClear: 4,
  /** A mate screams this long before anyone calls it, so the screaming is heard and the shot reads as a decision. */
  after: 1.2,
  /** Seconds from the gun coming up to the shot: the aim and the line. */
  windup: 0.6,
  /** Elites and the garrison within this of the shooter. */
  garrisonReach: 10,
} as const;

export const RESCUE = {
  /** Seconds between looks at each casualty, and the wait when the cover for him never formed. */
  every: 0.5,
  again: 2,
  /** A player this close to him with a clear line: nobody comes, shield or not. */
  onTop: 6,
  /** A spine or pelvis casualty is left while the player is this near and can see him. */
  paralysedClear: 18,
  /** Furthest shield bearer who counts, and with this much slack on the clock they wait for him rather than use smoke. */
  shieldReach: 16,
  shieldWait: 5,
  /** Furthest man who will come to drag. */
  dragReach: 22,
  /** Where the shield plants, metres from the casualty toward the player, and how close it must be before the dragger moves. */
  screenAhead: 1.5,
  screenReady: 1.2,
  /** The shield still counts as with them this far off its place (the flank check). */
  screenNear: 4.5,
  /** Furthest hidden spot he hauls to, and how far from the player it must be. */
  haul: 14,
  haulClear: 10,
  /** With nothing hidden, straight back this far. */
  backOff: 7,
  corpsman: { speed: 2.4, treat: 2.0, health: 0.65 },
  other: { speed: 1.9, treat: 3.5, health: 0.5 },
  /** Hands on him from this near. */
  grab: 1.6,
  offset: 1.1,
  /** Margin on the bleed clock, seconds. */
  margin: 2,
  /** Seconds smoke needs to bloom before the dragger goes, and canisters a Corpsman carries. */
  bloom: 1.2,
  smokes: 2,
  /** The dragger lets go below this share of health. */
  breakHealth: 0.35,
  /** The player this far off the shield's face (cosine) is past it. */
  flankCos: 0.35,
  flankSeconds: 0.6,
  /** After a failed try: seconds before another, and the player must be this far or unseen this long. */
  lockout: 12,
  safeRange: 16,
  safeUnseen: 4,
  tries: 2,
  /** A spot where a rescuer was shot stays deadly this long, this wide. */
  laneSeconds: 12,
  laneRadius: 4.5,
  /** Seconds he takes over a tourniquet, and what it buys on his bleed clock (the survival builder's own idea). */
  tourniquet: 1.2,
  tourniquetBuys: 9,
  /** Seconds a squadmate takes over a dead Corpsman's kit, and how near he must be (his own idea too). */
  kit: 1.2,
  kitReach: 14,
} as const;

export const DISCIPLINE = {
  /** Furthest an Elite spots a man giving up (with a clear line). */
  spot: 40,
  /** Chases at once on the whole map. */
  chases: 2,
  /** An Elite this close to the player with a clear line is in the fight: he remembers and comes back. */
  tradeRange: 12,
  /** Contact is broken when the player is unseen this long, or this far. */
  unseen: 2,
  away: 16,
  /** Stand-off for the warning, and the furthest it is given from when he cannot get closer. */
  stand: 4.5,
  warnFrom: 7,
  /** Seconds of warning. */
  warn: 1.8,
  burst: 3,
  burstGap: 0.08,
  /** Chance he turns back: ordinarily, with a Morale Officer alive, and under heavy Dread. */
  comply: 0.6,
  complyOfficer: 0.75,
  complyDread: 0.35,
  heavyDread: 70,
  /** Morale he comes back with, and seconds nothing breaks him again. */
  morale: 38,
  immune: 6,
  /** Garrison this near an execution lose this much nerve and then do not dare run for this long. */
  shockRange: 10,
  shock: 8,
  cowed: 8,
  /** Seconds before another try on a man the player saved, and what saving him pays. */
  retry: 6,
  intervened: 150,
  /** Seconds a chase may take to get a line before he starts again. */
  chaseTimeout: 14,
} as const;

export const LIFT = {
  range: 16,
  /** Share of fear a lifted man takes, how much faster he recovers, and what is added to his ceiling. */
  fear: 0.65,
  recover: 0.5,
  ceiling: 15,
  /** One-off nerve he finds when an Elite comes up. */
  bump: 10,
  /** Seconds between the Elites' rallying shouts. */
  shout: 14,
  tick: 0.25,
} as const;

/** What must happen in one round for the Elites to answer it from the next. */
export const ADAPT = {
  /** Elites set alight, or anyone killed by fire. */
  ignitions: 3,
  fireKills: 4,
  /** Elites caught by the player's flash. */
  flashed: 2,
  /** Head hits on Elites (and their share of all the player's hits on them), or Elite head-shot kills. */
  headHits: 6,
  headShare: 0.4,
  headKills: 3,
  /** A shuttered visor leaves this share of a flash's daze. */
  shutter: 0.15,
  /** Strength of the bolt-on visor, in health points: one heavy round, or a few light ones. */
  visor: 55,
} as const;

/** The adaptations this builder decides and dresses; the others are the tactics builder's. */
export const SURVIVAL_ADAPTATIONS: readonly EliteAdaptationId[] = ['fire', 'flash', 'sniper'];

/** Elites who may be sent after a deserter first (the rest only when there is nobody else). */
export const ENFORCERS: ReadonlySet<EnemyId> = new Set<EnemyId>(['elite_trooper', 'elite_smg', 'elite_gunner']);

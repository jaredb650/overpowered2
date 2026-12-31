/**
 * Every number the progression system is tuned by. The ladder thresholds, durations and call-in timelines come from
 * docs/original (05 sections 12-15, 06 sections 7, 13, 14). Anything else is new for the sequel.
 */
import type { GradeName } from '../core/contracts';
import type { CallInId, PerkId, PickupKind, PowerupId, WeaponId } from '../core/gameplay';
import { inPlay } from '../weapons/families';
import { IMPLANTS, IMPLANTS_ON, type ImplantId, type StreakImplantId } from './implants';

export type EffectId = PerkId | PowerupId;

/** What a second trigger does while the effect already runs. */
export type Retrigger =
  /** Nothing. The counter keeps its kills, so the perk re-arms on the first kill after it ends. */
  | 'ignore'
  /** Back to full duration. */
  | 'refresh'
  /** One more stack, and back to full duration. All stacks fall together at expiry. */
  | 'stack';

export interface Moment {
  /** post.flash intensity, duration. */
  flash: readonly [number, number];
  /** post.chromatic amount, duration. */
  chromatic: readonly [number, number];
  /** post.radialBlur amount, duration. */
  blur: readonly [number, number];
  /** camera.fovPunch degrees, duration. */
  fov: readonly [number, number];
  trauma: number;
  hitStop?: number;
}

const MINOR: Moment = { flash: [0.28, 0.25], chromatic: [0.4, 0.3], blur: [0.12, 0.25], fov: [5, 0.3], trauma: 0.25 };
const MAJOR: Moment = { flash: [0.55, 0.35], chromatic: [0.8, 0.45], blur: [0.3, 0.4], fov: [9, 0.45], trauma: 0.45, hitStop: 0.05 };
const HUGE: Moment = { flash: [0.9, 0.5], chromatic: [1.2, 0.6], blur: [0.55, 0.55], fov: [14, 0.6], trauma: 0.7, hitStop: 0.08 };
const CAPSULE_MOMENT: Moment = { flash: [0.22, 0.2], chromatic: [0.3, 0.25], blur: [0.08, 0.2], fov: [3, 0.25], trauma: 0.12 };

export interface EffectDef {
  id: EffectId;
  /** Live countdown text on the HUD. */
  label: string;
  /** Screen label on activation. */
  banner: string;
  tagline: string;
  color: string;
  seconds: number;
  retrigger: Retrigger;
  maxStacks: number;
  grade: GradeName | null;
  /** Higher wins when several effects want the screen. See GRADE_RANK. */
  gradeRank: number;
  sound: string;
  moment: Moment;
}

/**
 * Which effect owns the screen, highest first. Only one grade ever shows.
 *
 * Berserk leads because it says the player cannot die. SLOWMO sits above Hellfire on purpose: Hellfire's warm gain on
 * this cold map lands as pale teal and tan, while the cold, drained SLOWMO grade leaves the world dark and lets the
 * fire of explosive rounds carry the warmth, which is the game's first pillar. Everything below is a passing tint.
 */
const GRADE_RANK: Readonly<Partial<Record<EffectId, number>>> = {
  berserk: 100, slowmo: 90, timeWarp: 85, hellfire: 80, overdrive: 70, chainStorm: 60, bloodthirst: 50, butcher: 45,
  chainReaction: 40, skyfall: 35, adrenaline: 30,
};

const perk = (
  id: PerkId, label: string, banner: string, tagline: string, color: string, seconds: number,
  retrigger: Retrigger, grade: GradeName | null, moment: Moment, maxStacks = 1,
): EffectDef => ({
  id, label, banner, tagline, color, seconds, retrigger, maxStacks, grade, gradeRank: GRADE_RANK[id] ?? 0, moment, sound: `perk_${id}`,
});

const implant = (
  id: StreakImplantId, tagline: string, grade: GradeName | null, moment: Moment,
  retrigger: Retrigger = 'refresh', sound = `perk_${id}`,
): EffectDef => {
  const d = IMPLANTS[id];
  return { ...perk(id, d.label, d.label, tagline, d.color, d.seconds, retrigger, grade, moment), sound };
};

const power = (
  id: PowerupId, label: string, tagline: string, color: string, seconds: number, grade: GradeName | null = null,
): EffectDef => ({
  id, label, banner: label, tagline, color, seconds, retrigger: 'refresh', maxStacks: 1, grade, gradeRank: GRADE_RANK[id] ?? 0,
  moment: CAPSULE_MOMENT, sound: `powerup_${id}`,
});

export const EFFECTS: Readonly<Record<EffectId, EffectDef>> = {
  bloodthirst: implant('bloodthirst', '2X DAMAGE // BOTTOMLESS', 'bloodthirst', MINOR, 'ignore'),
  hellfire: implant('hellfire', 'EVERYTHING EXPLODES', 'hellfire', MAJOR, 'ignore'),
  adrenaline: perk('adrenaline', 'ADRENALINE', 'ADRENALINE', 'FASTER', '#00ff00', 5, 'stack', 'adrenaline', MINOR, 3),
  berserk: implant('berserk', 'YOU CANNOT DIE', 'berserk', HUGE, 'ignore'),
  slowmo: implant('slowmo', 'THE WORLD CRAWLS', 'slowmo', MAJOR, 'ignore'),
  chainStorm: implant('chainStorm', 'EVERY KILL ARCS', 'slowmo', HUGE),
  butcher: implant('butcher', 'EVERY HIT SEVERS', 'bloodthirst', MINOR, 'ignore'),
  skyfall: implant('skyfall', 'UNLIMITED AIR DASH // SLAM DETONATES', 'overdrive', MINOR, 'ignore'),
  chainReaction: implant('chainReaction', 'THE DEAD DETONATE', 'hellfire', MINOR, 'ignore'),
  overdrive: implant('overdrive', 'SPEED IS DAMAGE', 'overdrive', MAJOR, 'ignore'),
  geneva: { ...perk('geneva', 'GENEVA SUGGESTION', 'GENEVA SUGGESTION', 'ADVISORY ONLY', '#e8e2c8', 6, 'stack', null, MINOR, 5), sound: 'style_bonus' },

  // Implants v2 streak effects
  interrogator: implant('interrogator', 'RESUPPLY EXTRACTED', null, MINOR, 'refresh', 'style_bonus'),
  diveBomber: implant('diveBomber', 'AIRBORNE REFUEL', null, MINOR, 'refresh', 'perk_skyfall'),
  frenzy: implant('frenzy', 'BLADE SURGE', 'bloodthirst', MAJOR, 'refresh', 'perk_butcher'),
  demolitions: implant('demolitions', 'GRENADE RECYCLE // BLAST BOOST', 'hellfire', MINOR, 'refresh', 'perk_chainReaction'),
  executioner: implant('executioner', 'TARGET HANDOFF // FASTER FIRE', null, MINOR, 'refresh', 'style_bonus'),
  deadeye: implant('deadeye', 'NEXT SHOT PIERCES ALL', null, MAJOR, 'refresh', 'perk_slowmo'),
  reputation: implant('reputation', 'PANIC AND DAZE', null, MINOR, 'refresh', 'style_bonus'),
  rampage: implant('rampage', 'MISSING HP IS DAMAGE', 'bloodthirst', MAJOR, 'refresh', 'perk_bloodthirst'),
  unseen: implant('unseen', 'AMBUSH // MAGAZINE REFILL', null, MINOR, 'refresh', 'style_bonus'),
  momentum: implant('momentum', 'ZERO FRICTION // DASH REFUND', 'overdrive', MINOR, 'refresh', 'perk_overdrive'),
  squadLeader: implant('squadLeader', 'TEAM BRAIN CHIP CHARGE', null, MINOR, 'refresh', 'style_bonus'),
  coldFront: implant('coldFront', 'DASH TO FREEZE', null, MINOR, 'ignore', 'freeze_crackle'),
  switchback: implant('switchback', 'SHOCK + RICOCHET // SWAP TO LOAD', null, MINOR, 'ignore', 'powerup_shock'),
  repoMan: implant('repoMan', 'KILLS REBUILD ARMOUR', null, MINOR, 'ignore', 'magnet_pull'),
  liveWire: implant('liveWire', 'DASH TO ARC', null, MINOR, 'ignore', 'perk_chainStorm'),

  quad: power('quad', 'QUAD DAMAGE', '4X DAMAGE', '#4a7dff', 15),
  haste: power('haste', 'HASTE', '1.5X SPEED AND FIRE RATE', '#ffd400', 15),
  vampire: power('vampire', 'VAMPIRE', 'KILLS HEAL', '#c4122f', 15),
  ricochet: power('ricochet', 'RICOCHET', 'BULLETS BOUNCE', '#37e0a0', 15),
  shock: power('shock', 'SHOCK ROUNDS', 'BULLETS ARC', '#6df2ff', 15),
  ghost: power('ghost', 'GHOST', 'THEY LOSE YOU PAST 15 M', '#c6d2dc', 15),
  magnet: power('magnet', 'MAGNET', 'PICKUPS COME TO YOU', '#ff7ad9', 15),
  regen: power('regen', 'REGEN', 'HEALTH AND AMMO FLOOD BACK', '#58ff7a', 15),
  frostNova: power('frostNova', 'FROST NOVA', 'THE FROZEN SHATTER', '#9fe8ff', 0),
  timeWarp: power('timeWarp', 'TIME WARP', 'THE WORLD CRAWLS', '#e0b3ff', 5, 'slowmo'),
};

/** An implant's display label and accent colour (works for both Streak Implants and Hardware). */
export const implantLabel = (id: ImplantId): string => IMPLANTS[id].label;
export const implantColor = (id: ImplantId): string => IMPLANTS[id].color;

/**
 * Stacking, in one place. Damage and speed multiply across effects, which is what lets a good run feel like cheating; the caps
 * (implants.ts `CAPS`) stop it at 6x. Berserk is toned for implants (proposal section 4): 2x damage, 1.5x fire rate, 1.4x speed and
 * no extra pellets, where it was 5x, 3x, 2x and 3x. `?implants=0` has the old numbers back.
 */
export const STACK = {
  damage: { bloodthirst: 2, berserk: IMPLANTS_ON ? 2 : 5, quad: 4 },
  fireRate: { berserk: IMPLANTS_ON ? 1.5 : 3, haste: 1.5 },
  /** 12 pellets with Blood Thirst. Berserk's 3x (36 with both, as in the first game) is only on `?implants=0`. */
  pellets: { bloodthirst: 2, berserk: IMPLANTS_ON ? 1 : 3 },
  /** Added per stack on top of 1. The first game aimed at 10% and landed on 3%. */
  adrenalinePerStack: 0.15,
  speed: { berserk: IMPLANTS_ON ? 1.4 : 2, haste: 1.5 },
  /** Beyond this the controller's ground acceleration outruns collision substeps. */
  maxSpeed: 3.5,
  /** Hellfire rockets: 8 x 2.5 = 20 m, instakill. */
  hellfireBlast: 2.5,
  ricochetBounces: 3,
  /** Geneva Suggestion, added per stack on top of 1. */
  genevaDamagePerStack: 0.2,
  genevaFireRatePerStack: 0.12,
  /** Overdrive damage climbs from 1x at run speed to this near the strafe ceiling. */
  overdriveMaxDamage: 3,
  overdriveFloorSpeed: 12.5,
  overdriveTopSpeed: 27,
} as const;

/** Tracer override priority while a perk runs. */
export const TRACER_ORDER = ['berserk', 'hellfire', 'bloodthirst'] as const;
/** Per-shot layers. Every active one plays on every trigger pull. */
export const SHOT_LAYERS: readonly (readonly [EffectId, string])[] = [
  ['bloodthirst', 'bloodthirsty_shot'],
  ['hellfire', 'hellfire_shot'],
  ['berserk', 'berserk_shot'],
];

// ---------------------------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------------------------

export const COMBO_WINDOW = 5;

/** Sliding-window triggers. `clears` empties the window on activation, as the first game did for sword and headshots. */
export const WINDOWS = {
  // These two never cleared, so in a swarm they re-armed on the first kill after they ended. Implants clear them.
  bloodthirst: { need: 4, span: 5, clears: IMPLANTS_ON },
  hellfire: { need: IMPLANTS_ON ? 7 : 10, span: 10, clears: IMPLANTS_ON },
  adrenaline: { need: 3, span: 3, clears: true },
  slowmo: { need: 3, span: 3, clears: true },
  butcher: { need: IMPLANTS_ON ? 4 : 5, span: IMPLANTS_ON ? 6 : 4, clears: true },
  skyfall: { need: IMPLANTS_ON ? 3 : 4, span: 6, clears: true },
  overdrive: { need: IMPLANTS_ON ? 3 : 5, span: 10, clears: true },
} as const;

/** Hits on one head inside this gap are one headshot to SLOWMO. At 10 rounds a second a burst is not three good shots. */
export const SLOWMO_SAME_HEAD_GAP = 0.35;

/** Kills needed from a single explosion. Rockets into a swarm reach 3 with no aiming to speak of. */
export const CHAIN_REACTION_KILLS = 4;

/** Horizontal speed on the HUD, including speed from other fitted gear. */
export const OVERDRIVE_MIN_SPEED = 18;

/**
 * The style perks reward how the player moves and fights, so they must not stack up behind the ladder. With a good aim
 * and no rules, five perks fired inside 15 s of wave 1 and the rewards at combo 20 and up stopped being a change.
 *
 * Each trigger also has to be the player's own work: Butcher counts direct hits on different enemies, because husk limbs
 * come off so easily that it fired before the first kill; Skyfall needs real hang time; Chain Reaction ignores
 * Hellfire's free explosions; Overdrive rewards sustained speed.
 */
export const STYLE_PERKS = ['butcher', 'skyfall', 'chainReaction', 'overdrive'] as const;
export type StylePerk = (typeof STYLE_PERKS)[number];
export const STYLE_GATE = {
  /** Seconds after one style perk starts before any other may. */
  spacing: IMPLANTS_ON ? 5 : 20,
  /** Seconds after a style perk ends before it may start again. */
  rearm: 30,
  /** Seconds off the ground before a kill counts for Skyfall. A plain hop lasts 0.57 s and peaks at 0.28. */
  hangTime: 0.35,
} as const;

/**
 * Kills the player ordered but did not make. They pay score and drops and keep the combo alive, but never
 * feed a perk window. Only kills the player aimed from a gunner seat climb the ladder, at the rate below:
 * a long siege used to carry someone who never fired to combo 70, and to the nuke.
 */
export const ASSIST_COMBO_EVERY = 2;
/** Assist sources where the player does the aiming. */
export const AIMED_ASSISTS = /^(chopper|door_gun)/;
export const ASSIST_SOURCES = /^(airstrike|warthog|chopper|door_gun|orbital|ac130|black_sun|nuke|sentry|chain_storm|chain_reaction|drop_pod|mortar|mine|tripwire|claymore|rigged|deadman)/;
/** The Commander's own ordnance. A man killed by it was a present from the other side. */
export const GIFT_SOURCES = /^(mortar|mine|tripwire|claymore|rigged|deadman)/;

/**
 * Combo perks. Berserk no longer resets the combo, so each rung climbs by `rearm` after firing.
 * That keeps the first game's cadence of one Berserk per 15 kills. With implants the rung climbs even while the perk runs,
 * so one Berserk can no longer chain into the next on the first kill after it ends.
 */
export const COMBO_PERKS: readonly { perk: PerkId; at: number; rearm: number }[] = [
  { perk: 'berserk', at: 15, rearm: 15 },
  // Combo 20 was the Sentinels' until 2026-11-13 (they blocked the view and stole kills); the anti-drone sentry, a call-in,
  // has it now (CALLINS.sentry).
  { perk: 'chainStorm', at: 30, rearm: 30 },
];

export interface CallInDef {
  id: CallInId;
  /** Combo needed. The combo is not consumed, as in the first game. */
  combo: number;
  cooldown: number;
  name: string;
  key: string;
  color: string;
  /** True blast radius, shown by the targeting preview. */
  radius: number;
  hint: string;
}

export const CALLINS: Readonly<Record<CallInId, CallInDef>> = {
  airstrike: {
    id: 'airstrike', combo: 8, cooldown: 30, name: 'AIRSTRIKE', key: 'X', color: '#ff6600', radius: 20,
    hint: 'CLICK TO CALL AIRSTRIKE // RMB CANCEL',
  },
  warthog: {
    id: 'warthog', combo: 12, cooldown: 45, name: 'WARTHOG', key: 'Z', color: '#00ff00', radius: 5,
    hint: 'CLICK FOR A GUN RUN, DRAG TO SET THE HEADING // RMB CANCEL',
  },
  // Past Berserk, so the first seat comes after the first perk that says the run has turned. A seat takes the player out
  // of the fight for up to a minute, which is why these two sit above the strikes that leave them on the ground, and the
  // chopper above the door because it has a second weapon and a pilot who goes to the fight. Cooldowns outlast the flight,
  // as there is one of each airframe.
  doorGunner: {
    id: 'doorGunner', combo: 18, cooldown: 120, name: 'DOOR GUNNER', key: 'J', color: '#ffc14a', radius: 0,
    hint: 'PACKMULE INBOUND',
  },
  // The Sentinels' old rung. It shoots only what flies, so it steals no kills on the ground; held until the drones come.
  sentry: {
    id: 'sentry', combo: 20, cooldown: 75, name: 'AA SENTRY', key: 'I', color: '#7fd4ff', radius: 4,
    hint: 'CLICK TO DROP THE SENTRY // RMB CANCEL',
  },
  attackChopper: {
    id: 'attackChopper', combo: 22, cooldown: 150, name: 'ATTACK CHOPPER', key: 'H', color: '#ff5a3c', radius: 0,
    hint: 'HARROW INBOUND',
  },
  orbital: {
    id: 'orbital', combo: 25, cooldown: 60, name: 'ORBITAL LANCE', key: 'V', color: '#ff2fb0', radius: 6,
    hint: 'CLICK TO FIRE, THEN STEER THE BEAM // RMB LETS GO',
  },
  // Above the Orbital Lance because it outlasts everything else on the ladder, and below Chain Storm because its
  // assist kills hold a combo up for two minutes, which is what puts Black Sun and the nuke in reach. The cooldown has
  // to outlast the flight, as there is one airframe.
  ac130: {
    id: 'ac130', combo: 28, cooldown: 180, name: 'AC-130', key: 'M', color: '#ffb52e', radius: 34,
    hint: 'CLICK TO MARK THE BOX // RMB CANCEL',
  },
  // The Distraint Frame (src/frame), dropped beside the player for `FRAME_DROP.seconds`. Past Chain Storm and the AC-130 because
  // nothing hurts it while it is crewed; under Black Sun because its kills are the player's own and climb at the full rate.
  frame: {
    id: 'frame', combo: 35, cooldown: 180, name: 'DISTRAINT FRAME', key: 'K', color: '#ff2a1a', radius: 0,
    hint: 'FRAME INBOUND',
  },
  blackSun: {
    id: 'blackSun', combo: 40, cooldown: 90, name: 'BLACK SUN', key: 'B', color: '#a56bff', radius: 36,
    hint: 'CLICK TO OPEN THE SINGULARITY // RMB CANCEL',
  },
  nuke: {
    id: 'nuke', combo: 50, cooldown: 180, name: 'TACTICAL NUKE', key: 'N', color: '#ffffff', radius: 90,
    hint: 'CLICK TO MARK GROUND ZERO // RMB CANCEL',
  },
};

/** Original check order on one kill, extended upward. */
export const CALLIN_ORDER: readonly CallInId[] = ['airstrike', 'warthog', 'doorGunner', 'sentry', 'attackChopper', 'orbital', 'ac130', 'frame', 'blackSun', 'nuke'];

// ---------------------------------------------------------------------------------------------
// Call-in timelines (seconds after the confirming click)
// ---------------------------------------------------------------------------------------------

/** Times are when things **land**, on the strike's clock. Each release is worked back from its own (callins/airstrike.ts). */
export const AIRSTRIKE = {
  activateAt: 3,
  bombs: 24,
  bombsLandAt: 5,
  bombGap: 0.048,
  /** Half the stick's length and the radius nothing is aimed outside of; with a bomb's own radius that is the ring. */
  scatter: 14,
  stickWidth: 8,
  jitter: 1.2,
  /** Seconds in the air, from any height. A bomb leaves at the aircraft's own speed, and its drag is whatever drops it on its mark. */
  bombFall: 3.2,
  bombSize: 1.5,
  bombDamage: 100,
  bombRadius: 6,
  bombBlast: 1.5,
  /** Player takes this share of a bomb's blast, about 25-50 HP as in the first game. */
  bombSelfDamage: 0.5,
  /**
   * A bomb meant for a floor with a roof over it breaks its way through the roof (weapons/bore.ts), with a blast this big at
   * each thing it goes through, `most` of them. `bigBore` is the last one's.
   */
  bore: { radius: 4, damage: 400, most: 3 },
  bigBore: { radius: 8, damage: 900, most: 12 },
  finaleAt: 7.7,
  /** The incoming cue this long before the big one lands. */
  warning: 0.6,
  /** The big one, on its drogue: m/s and m/s^2 from `bomber.altitude`. */
  bigBomb: { gravity: 28, terminal: 26 },
  finaleRadius: 20,
  /** Size of its fireball, 1 being the Guided Heavy Missile's. */
  finaleFire: 0.7,
  /** The first game's finale was lethal at 20 m while the ring showed 12. It only throws you now. */
  finalePlayerPush: 22,
  markerUntil: 7.8,
  /**
   * The aircraft's pass. `slant`: how far off the caller's line of sight it comes in, in radians. It is level and at `speed`
   * from `steadyFrom` to `awayAt`, which every release falls inside. It holds `altitude` over the mark, or `clear` over the
   * tallest roof `look` metres before and after it, up to `ceiling`.
   */
  bomber: {
    slant: 0.6, speed: 66, overheadAt: 4.1, steadyFrom: 1.7, awayAt: 4.4, goneAt: 9.5, doorsAt: 0.7,
    altitude: 110, clear: 40, ceiling: 240, look: [240, 96], brake: 60, burn: 22, climb: 5, bank: 0.35,
  },
} as const;

export const WARTHOG = {
  activateAt: 2,
  shellsAt: 4,
  shells: 50,
  shellGap: 0.05,
  /** The map is nine times the first game's area, so the 40 m corridor grows with it. 1.2 m spacing against a 5 m blast. */
  length: 60,
  scatter: 1.5,
  spawnHeight: 50,
  spawnBack: 20,
  shellSpeed: 200,
  shellDamage: 150,
  shellRadius: 5,
  flybyAt: 6.5,
  markerUntil: 8.5,
  jetAltitude: 46,
  jetSpeed: 118,
  /** Overhead a little before the roar, the jet outruns its own sound. */
  jetOverheadAt: 6.0,
} as const;

export const ORBITAL = {
  chargeTime: 0.9,
  /** Seconds of beam from ignition to detonation. */
  burnTime: 7.4,
  /** It burns wide until `focusFrom`, draws in to a needle by `focusBy`, and is white from there until it goes off. */
  focusFrom: 2.6,
  focusBy: 6.7,
  steerSpeed: 34,
  /** Wide open and fully focused. A boss takes no more than `bossDense` of the wide figure. */
  damagePerSecond: 420,
  denseDamage: 4200,
  bossDense: 2,
  /** Metres it burns out to when fully focused; wide open it is the call-in's own radius. */
  focusRadius: 2.2,
  /** From this much focus on, whoever it kills is vaporized and not set alight. */
  vaporizeFrom: 0.25,
  tick: 0.1,
  coreRadius: 2.6,
  focusCore: 0.42,
  /** Metres the rumble of it carries. */
  rumble: 75,
  /** The detonation: everyone inside is vaporized, through cover; a boss takes `blastDamage`. It breaks buildings as a bomb does. */
  blastRadius: 20,
  blastDamage: 900,
  /** Seconds the pillar of light stands after it. */
  flareTime: 1.4,
  burnSeconds: 3,
  scorchSpacing: 2.2,
  height: 260,
} as const;

export const BLACK_SUN = {
  height: 9,
  /** Radius of the hole once open. */
  size: 4.6,
  growTime: 1,
  pullTime: 5.2,
  collapseTime: 0.55,
  pullRadius: 36,
  /** m/s of drag on the living at the rim, rising to `pullMax` at the centre. They walk at 4, so the rim only slows them. */
  pullMin: 2.5,
  pullMax: 15,
  /** m/s^2 on corpses and limbs. */
  bodyAccel: 75,
  /** Corpses settle into a ring this far out, so they can be seen circling and not lost behind the hole. */
  orbitRadius: 10,
  /** Where bodies stop falling and start to circle. */
  captureRadius: 15,
  captureDrag: 2.5,
  crushRadius: 3.5,
  /** Nothing is crushed before this, so the walk in gets its time on screen. */
  crushFrom: 2.6,
  crushDamagePerSecond: 660,
  crushTick: 0.15,
  implodeRadius: 28,
  implodeImpulse: 260,
  /** m/s handed to everything that was circling, near the hole. */
  implodeSpeed: 34,
  wakeImpulse: 30,
  playerTug: 16,
} as const;

export const NUKE = {
  sirenTime: 6,
  /** Metres per second of the shock front. Slow enough to outlast the white, so it is seen coming across the map. */
  frontSpeed: 105,
  /** The Holdfast finale tracks the harbour front with the camera, structures and debris on world time. */
  holdfastFrontSpeed: 48,
  holdfastWhiteoutSeconds: 0.75,
  maxRadius: 420,
  whiteout: 6,
  whiteoutSeconds: 2.3,
  skyHold: 45,
  skyFade: 25,
  cloudLife: 70,
  /** m/s bodies leave at, from ground zero out to `throwFalloff` metres. */
  throwNear: 46,
  throwFar: 20,
  throwFalloff: 220,
  /** How far ahead of the front resting corpses are stirred, so they are simulated by the time it arrives. */
  wakeAhead: 12,
  /** Everything ragdolls, but the crater keeps its heart. Inside this radius bodies are gibbed. */
  gibRadius: 40,
} as const;

// ---------------------------------------------------------------------------------------------
// Perks with world effects
// ---------------------------------------------------------------------------------------------

/** The anti-drone sentry (callins/sentry.ts): a twin 20 mm on a drop pod that shoots only what flies. */
export const SENTRY = {
  /** Seconds of warning ring, then the fall from `height` at `speed`, as a supply pod falls. */
  warn: 1.2, height: 120, speed: 90,
  /** Seconds to unfold after landing, then on station, then to power down. */
  unfold: 1.4, life: 60,
  /** Metres it engages out to. */
  range: 85,
  /** Radians a second the mount slews, and how close the barrels must be (radians) before it opens up. */
  slew: 3.2, onTarget: 0.06,
  /** Rounds a second from the pair, damage each, and the spread (radians each way). */
  rate: 9, damage: 45, spread: 0.012,
  /** Seconds a missile must be held in the sight before a round reaches it and it bursts. */
  missileTrack: 0.45,
  scanEvery: 0.15,
  /** The landing: a pod's blow, smaller. */
  impactRadius: 4, impactDamage: 120,
} as const;

/** The Distraint Frame as a call-in (callins/frameDrop.ts). Stays on the map as a persistent vehicle until destroyed. */
export const FRAME_DROP = {
  /** Metres ahead of the player it aims to land, and the fall. */
  ahead: 9, height: 140, speed: 70, warn: 1.6,
  /** No timer: the Frame stays deployed until its hull fails. */
  wait: Infinity, seconds: Infinity,
  /** Metres from the hull at which E boards it. */
  reach: 5.2,
  impactRadius: 7, impactDamage: 220,
} as const;

export const CHAIN_STORM = {
  range: 16,
  arcs: 3,
  hops: 3,
  damage: 80,
  hopDelay: 0.07,
  maxPending: 24,
} as const;

export const CHAIN_REACTION = {
  radius: 7,
  damage: 150,
  delay: 0.09,
  maxPending: 12,
} as const;

export const SKYFALL = {
  baseRadius: 7,
  /** Extra radius per unit of slam impact, capped. */
  radiusPerImpact: 0.25,
  maxRadius: 16,
  damage: 220,
} as const;

// ---------------------------------------------------------------------------------------------
// Powerups and pickups
// ---------------------------------------------------------------------------------------------

export const POWERUPS: readonly PowerupId[] = [
  'quad', 'haste', 'vampire', 'ricochet', 'shock', 'ghost', 'magnet', 'regen', 'frostNova', 'timeWarp',
];

export const VAMPIRE_HEAL = 12;
export const REGEN = { healthPerSecond: 14, ammoPerSecond: 0.04, tick: 0.25 } as const;
export const FROST = { radius: 34, freezeSeconds: 7, frontSpeed: 60 } as const;
export const MEGA = { heal: 100, decayPerSecond: 2 } as const;

/** Stims, which replace health pickups (docs/proposals/outpost-defense.md, piece 1). A health pickup is one stim. */
export const STIM = {
  max: 5,
  /** Carried into every run, so the key is learnt before the first pickup. */
  start: 1,
  /** A health pack gave 25; a little more, for the second spent standing still. */
  heal: 30,
  /** The whole injection: no fire, aim, reload, melee or grenade, and slow feet. Damage does not cut it short. */
  seconds: 1,
  /** When the needle goes in and the health lands. */
  injectAt: 0.5,
  /** Ground speed cap through the injection, as a share of run speed. */
  moveCap: 0.45,
  /** After one ends the key waits this long, so a double press does not spend a second stim. */
  cooldown: 0.35,
} as const;

export const PICKUP = {
  dropChance: 0.3,
  /** Live drop cap. Oldest goes first. */
  maxDrops: 24,
  dropLife: 28,
  blinkAt: 5,
  collectRadius: 1.9,
  attractRadius: 5,
  salvageRadius: 15,
  attractSpeed: 15,
  magnetRadius: 45,
  magnetSpeed: 42,
  spinRate: 2,
  bobHeight: 0.3,
  bobRate: 3,
  hover: 1.1,
  armor: 25,
  /** Reserve fraction per ammo pickup. */
  ammo: 0.25,
  grenades: 1,
  heavyArmor: 100,
  megaRespawn: 45,
  armorRespawn: 35,
  megaSpots: 3,
  armorSpots: 3,
  /** Ambient supply drip, as in the first game: every 10 s, 70%, only while few are around. */
  supplyEvery: 10,
  supplyChance: 0.7,
  supplyMaxLive: 3,
  supplyRange: 70,
} as const;

export const CAPSULE = {
  firstAt: 25,
  every: [32, 48],
  life: 30,
  maxLive: 3,
  /** Far enough that fetching one is a decision. */
  minDistance: 35,
} as const;

export const DROP_POD = {
  everyWaves: 2,
  height: 150,
  speed: 90,
  warnSeconds: 3,
  impactRadius: 7,
  impactDamage: 160,
  life: 90,
} as const;

/**
 * Unlock order for caches, one every DROP_POD.everyWaves. The explosive autocannon is the Sabot's upgrade on key 4: it
 * was a starting weapon, so it comes early, in the second cache (wave 4), and pushes the rest back one cache. The Deuce
 * comes third (wave 6), the super shotgun once the pump has done its work; the Ultramag seventh (wave 14), after the Judge
 * has had its run; the Autoraffica ninth (wave 18), its smart aim late enough to be a reward.
 */
export const CACHE_ORDER: readonly WeaponId[] = (['judge', 'autocannon', 'deuce', 'lance', 'buzzsaw', 'kiln', 'ultramag', 'stakegun', 'autoraffica', 'rivet', 'piledriver', 'metalstorm', 'awl', 'flail'] as WeaponId[])
  .concat(['gimlet', 'harrow', 'shear', 'bodkin', 'smg', 'thresher', 'billhook', 'rocket', 'sabot', 'quiver', 'mgl', 'satchel', 'howitzer', 'autoclave', 'gaff', 'mattock', 'tacker', 'auger', 'sprig', 'greatsword', 'furrow'])
  .filter(inPlay);

export const PICKUP_LOOK: Readonly<Record<PickupKind, { label: string; color: string }>> = {
  health: { label: 'STIM', color: '#33ff66' },
  ammo: { label: 'AMMO', color: '#ffd400' },
  armor: { label: 'ARMOR', color: '#4aa8ff' },
  megaHealth: { label: 'MEGA HEALTH', color: '#00ff99' },
  heavyArmor: { label: 'HEAVY ARMOR', color: '#2f7dff' },
  weaponCache: { label: 'WEAPON CACHE', color: '#ffffff' },
  quad: { label: 'QUAD DAMAGE', color: EFFECTS.quad.color },
  haste: { label: 'HASTE', color: EFFECTS.haste.color },
  vampire: { label: 'VAMPIRE', color: EFFECTS.vampire.color },
  ricochet: { label: 'RICOCHET', color: EFFECTS.ricochet.color },
  shock: { label: 'SHOCK ROUNDS', color: EFFECTS.shock.color },
  ghost: { label: 'GHOST', color: EFFECTS.ghost.color },
  magnet: { label: 'MAGNET', color: EFFECTS.magnet.color },
  regen: { label: 'REGEN', color: EFFECTS.regen.color },
  frostNova: { label: 'FROST NOVA', color: EFFECTS.frostNova.color },
  timeWarp: { label: 'TIME WARP', color: EFFECTS.timeWarp.color },
};

// ---------------------------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------------------------

export const SCORE = {
  headshot: 50,
  finisherMultiplier: 2,
  /** Combo at which the score multiplier steps up. */
  comboTiers: [[0, 1], [5, 1.5], [10, 2], [15, 3], [25, 4], [40, 5]] as readonly (readonly [number, number])[],
  /** Horizontal m/s at which the speed multiplier steps up. A plain run at 12.5 earns nothing; strafing tops out near 27. */
  speedTiers: [[0, 1], [15, 1.25], [20, 1.5], [25, 2], [32, 3]] as readonly (readonly [number, number])[],
  multiKillGap: 1.2,
  pointBlank: 3,
  longShot: 35,
  blurSpeed: 20,
  closeCallHealth: 25,
} as const;

/** Index is the multi-kill count, capped at the last entry. */
export const MULTI_KILLS: readonly { label: string; bonus: number }[] = [
  { label: '', bonus: 0 },
  { label: '', bonus: 0 },
  { label: 'DOUBLE KILL', bonus: 100 },
  { label: 'TRIPLE KILL', bonus: 200 },
  { label: 'MULTI KILL', bonus: 300 },
  { label: 'MEGA KILL', bonus: 450 },
  { label: 'ULTRA KILL', bonus: 600 },
  { label: 'MONSTER KILL', bonus: 800 },
  { label: 'RAMPAGE', bonus: 1000 },
];

export const STYLE = {
  dismember: { label: 'LIMB SHOT', bonus: 25 },
  sliced: { label: 'SLICED', bonus: 75 },
  gibbed: { label: 'PASTED', bonus: 25 },
  airborne: { label: 'AIRBORNE', bonus: 50 },
  slide: { label: 'SLIDE KILL', bonus: 50 },
  wallRun: { label: 'WALL RUN', bonus: 75 },
  pointBlank: { label: 'POINT BLANK', bonus: 50 },
  longShot: { label: 'LONG SHOT', bonus: 75 },
  blur: { label: 'BLUR', bonus: 50 },
  environment: { label: 'ENVIRONMENTAL', bonus: 100 },
  shatter: { label: 'SHATTERED', bonus: 75 },
  closeCall: { label: 'CLOSE CALL', bonus: 100 },
  geneva: { label: 'GENEVA SUGGESTION', bonus: 400 },
  gift: { label: 'GIFT', bonus: 250 },
  /** A trap of the Commander's shot or blown up before it did its work, and his sonar jammer (enemies/commander). */
  defused: { label: 'DEFUSED', bonus: 200 },
  /** A kill by hand in an execution (enemies/outpost/executions): on top of the kill itself. */
  executed: { label: 'EXECUTED', bonus: 150 },
  /** A rear knife takedown (enemies/outpost/executions): on top of the kill itself. */
  takedown: { label: 'TAKEDOWN', bonus: 150 },
} as const;

export const STYLE_COLOR = '#ffd400';
export const HEADSHOT_COLOR = '#ffff00';

/** The floating hit text setting: today's `+points LABEL`, the points alone, or none. Set from src/ui/settings.ts. */
export const HIT_TEXT_LEVELS = ['Full', 'Points', 'Off'] as const;
export const HitText = { level: 0 };

/** The float for a hit, or null when the setting hides it. A label paid no points of its own passes none. */
export function hitText(label: string, points?: number): string | null {
  if (HitText.level === 2 || (points === undefined && HitText.level === 1)) return null;
  if (points === undefined) return label;
  return label && HitText.level === 0 ? `+${points} ${label}` : `+${points}`;
}

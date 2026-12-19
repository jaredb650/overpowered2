/**
 * Every number of key 5: how far each blade and club reaches, the swings it has, what it does to a body. Tune here;
 * `Melee.ts` reads this and nothing else. The row in WEAPONS holds what every weapon has (damage, force, draw), this
 * holds what only a swung one has. The katana's specials, its stab, its combo moves and its dashes, are `KATANA` below; its
 * guard is `SWORD.windup` in ../data.ts.
 *
 * Reach is meters from the eye to the nearest surface of a body, with the swing's own step in it, so a 2.2 m reach and a
 * 0.8 m step cut a body whose front is 3 m away. A body is an upright capsule; see sweep.ts for what a swing touches.
 */
import type { DamageType, DecalKind } from '../../core/contracts';
import type { SwordLoad, SwordMove, WeaponId } from '../../core/gameplay';
import { SWORD, type ShapedCharge } from '../data';
import type { KatanaMove } from './combo';

/** Katana LMB hold threshold (seconds): release under this taps a light slash/stab; holding at/above enters Heavy Load Stance. */
export const HOLD_THRESHOLD = 0.12;
/** Seconds to ramp katana Heavy Load charge from 0 to 1 (scaled faster by `ENERGY.speed` when the energy blade is fitted). */
export const HEAVY_CHARGE_SECONDS = 0.50;
/** A heavy released at FULL charge plays this many times faster (1.75 = katana sideways 0.56 -> 0.32 s, claymore 0.80 -> 0.457 s), so it reads as a much harder swing. Partial charges are unchanged. */
export const FULL_CHARGE_SWING_SPEED = 1.75;
/** Charge at or above this counts as full (float slack on the 0..1 ramp). */
export const FULL_CHARGE_EPS = 0.999;
/** Seconds after a perfect parry during which clicking and holding LMB grants an instant full heavy charge (consumed on the next move). */
export const PARRY_INSTANT_CHARGE_SECONDS = 4.0;
/** Normalized swing progress at which the end-of-heavy rhythm window opens during a heavy swing. */
export const HEAVY_RHYTHM_START = 0.68;
/** Post-swing grace seconds right after a heavy swing finishes naturally where clicking & holding LMB still hits the rhythm window for an instant full heavy charge. */
export const HEAVY_RHYTHM_GRACE = 0.18;
/** Forward lunge applied on every fully charged heavy attack (`charge >= FULL_CHARGE_EPS`), katana and Claymore. */
export const HEAVY_CHARGE_LUNGE = {
  /** Horizontal forward lunge speed (m/s) held across `seconds` (~2.0 m step). */
  speed: 18,
  /** Seconds the forward lunge velocity is maintained against ground friction. */
  seconds: 0.11,
  /** Exit speed floor kept along the lunge direction when the lunge finishes (never slows a player already moving faster). */
  keep: 8,
  /** Centre-to-centre clearance (m) plus target radius kept in front of a live enemy directly ahead so you never phase through them. */
  stopPad: 0.85,
  /** Subtle FOV punch (degrees) added on full-charge heavy release so the forward surge reads immediately. */
  fov: 2.0,
} as const;
/** Katana RMB hold threshold (seconds): release under this stays a Quick Perfect Parry; holding at/above enters Guard + Instinct. */
export const GUARD_HOLD_THRESHOLD = 0.14;
/** Duration (seconds) of the katana's quick-parry check viewmodel animation (`parryWhiff`). */
export const PARRY_WHIFF_SECONDS = 0.22;
/** Katana early-chain recovery cancel share for light slashes & light stabs (matches `SWORD.liveFraction = 0.65`). */
export const KATANA_CHAIN_CANCEL = 0.65;
/** Katana early-chain recovery cancel share for directional heavy swings after impact + stop shudder. */
export const KATANA_HEAVY_CANCEL = 0.62;
/** Katana early-chain recovery cancel share for combo specials (`cleave`, `tornado`, `wave`; never `flurry`). */
export const KATANA_SPECIAL_CANCEL = 0.72;
/** Katana post-hit recovery cancel share into instant RMB quick-parry or Guard. */
export const KATANA_PARRY_CANCEL = 0.45;
/** Head/neck (carotid) vital damage multiplier for katana thrusts (`stab1`..`stab3`, `heavyThrust`). */
export const KATANA_STAB_HEADSHOT_MULT = 2.4;

/**
 * `?blade=old` puts the katana back as it was before reach was measured: a 5 m cone of 120 degrees from the eye, a lunge
 * from 10 m on every swing whether the player is moving or not. Its slashes only: the stab and the combo moves keep their
 * own reach. The four new weapons do not change with it.
 */
export const BLADE_OLD = typeof location !== 'undefined' && new URLSearchParams(location.search).get('blade') === 'old';

export type MeleeId = 'fists' | 'sword' | 'greatsword' | 'knife' | 'crowbar' | 'shovel' | 'baton';

export interface MeleeSwing {
  /** The viewmodel clip this swing plays. Each model reads `light1`..`light3` and `heavy` as its own. */
  move: SwordMove;
  seconds: number;
  /**
   * Share of the swing before the blow lands, for the wind-up of a heavy one. Unset is 0: on the frame of the click, as
   * the katana's always have. The model's clip winds up over the same share (viewmodels/models/melee.ts).
   */
  impact?: number;
  /** Multiplies the row's damage. */
  mult: number;
  /** Full-charge damage multiplier for directional katana heavies (linearly interpolated from `mult` at charge 0..1). */
  chargeMaxMult?: number;
  /** Optional head/neck vital damage multiplier override for this swing. */
  headshotMult?: number;
  /** Which way the blade crosses the screen, x right and y up. The swing's plane holds it and the crosshair. */
  sweep: readonly [number, number];
  /** Meters from the eye to a body's surface, standing still. The step adds to it. */
  reach: number;
  /** Radians the blade covers in its plane, centred on the crosshair. A thrust's cone, full angle. */
  arc: number;
  /** Half thickness of the slab it sweeps, meters. */
  width: number;
  /** Straight out along the crosshair, not across it. */
  thrust?: boolean;
  /** Per-thrust blade burial shares/depths synced to `swordClip.ts` (`THRUSTS`). Unset falls back to `STAB_SINK`. */
  sinkHold?: number;
  sinkWithdraw?: number;
  sinkHit?: number;
  sinkKill?: number;
  /** What this swing does in place of the weapon's own: the spade's edge is a cut, its face a blow. */
  type?: DamageType;
  /** Newton-seconds, in place of the row's `force`. */
  force?: number;
  /** In place of the row's `severMult`. 0 takes no limb, whatever the row says. */
  sever?: number;
  /** Throws a body it kills along the swing as a blast would throw it: the strength of `Physics.radialImpulse`. */
  fling?: number;
  shake: number;
  /** Hit-stop on a hit, and on a kill. */
  hitStop: number;
  killStop: number;
  /** Camera kick, pitch, yaw, roll. */
  kick: readonly [number, number, number];
  /** Camera lean during the load (the wind-up before `impact`): pitch, yaw, roll, radians. Unset: none. */
  lean?: readonly [number, number, number];
  fov: number;
  /** The swing's own sound and pitch, on a hit or a miss. */
  sound: string;
  pitch?: number;
}

export interface MeleeDef {
  /** Left click. Held, it chains; a press during a swing waits for the next. */
  chain: readonly MeleeSwing[];
  /** Right click, for a weapon with no guard. */
  heavy?: MeleeSwing;
  /** Seconds after a swing starts that the next click still continues the chain. */
  comboWindow: number;
  /** Share of a swing during which anything crossing it is still struck. */
  liveFraction: number;
  /** Meters the body steps in, at `stepSpeed`, for a body just past reach. Part of the reach, not a dash. */
  step: number;
  stepSpeed: number;
  /** A body whose surface is this close and not behind the eye is struck by any swing. */
  pointBlank: number;
  type: DamageType;
  /** False: a hit on the head counts as the chest, as a sword cut always has. True: a head hit is a head hit. */
  heads: boolean;
  /** A kill is split on the swing's plane (the katana). */
  slices: boolean;
  /** A kill on the head with a cutting swing takes it off at the neck (the spade's edge). */
  beheads?: boolean;
  /** Against a body with a plate left: multiplies the hit and goes through the plates, as a shaped charge's direct hit. */
  armour?: ShapedCharge;
  /** Multiplies a hit on a body that cannot defend itself: struck from behind, staggering, falling, on the floor or getting up. */
  bonus?: {
    mult: number;
    /** Cos of how far round behind it the strike must come from. 0.3 is a back and both flanks behind the shoulders. */
    behind: number;
  };
  /** Sounds on contact: on flesh, on a machine, on a plate, on a wall. */
  flesh: string;
  machine: string;
  armourSound: string;
  wall: string;
  wallDecal: DecalKind;
  /** Sparks on a wall, a plate or a machine. */
  sparks: number;
}

/** The katana's dash: its own move, out of a run at a target ahead. Standing still, the sword only steps. */
export interface DashDef {
  /** Meters from the eye to the target's middle. */
  range: number;
  /** Speed along the crosshair the player must be moving at, m/s. A run is 12.5. */
  from: number;
  /** Cos of the cone a target must be in. */
  cone: number;
  speed: number;
  seconds: number;
  /** Degrees of FOV the dash punches, so it reads as a different move. */
  fov: number;
}

/**
 * The katana's own swing sounds (docs/proposals/katana-sound.md): its two light cuts a little apart in pitch, the third the
 * heavy sweep. The other four of key 5 keep theirs.
 */
const SWORD_FEEL = [
  { sound: 'katana_swing_light', pitch: 1.02 },
  { sound: 'katana_swing_light', pitch: 0.97 },
  { sound: 'katana_swing_heavy', pitch: 1 },
] as const;

/** The three swings of the katana keep their first-game timing and damage from SWORD.chain; only the reach is new. */
const katana: MeleeDef = {
  chain: SWORD.chain.map((s, i) => ({
    ...SWORD_FEEL[i]!,
    move: s.move, seconds: s.seconds, mult: s.mult, sweep: s.sweep, shake: s.shake, hitStop: s.hitStop, killStop: s.killStop,
    kick: s.kick, fov: s.fov, impact: s.impact, lean: s.lean,
    // A blade of 0.86 m on an arm's length, and a step: 2.8 to 3 m to the front of a body, the long flat third the most.
    reach: [2.0, 2.1, 2.2][i]!, arc: [2.0, 2.1, 2.5][i]!, width: 0.5,
  })),
  comboWindow: SWORD.comboWindow,
  liveFraction: SWORD.liveFraction,
  step: 0.8, stepSpeed: 9,
  pointBlank: 0.55,
  type: 'slash', heads: false, slices: true,
  flesh: 'katana_flesh_hit', machine: 'katana_hit_machine', armourSound: 'katana_hit_armor', wall: 'katana_hit_wall', wallDecal: 'slash', sparks: 12,
};

// Reuse the directional load channels. On fists the neutral channel is a cross and back is an uppercut.
const punch: MeleeSwing = {
  move: 'light1', seconds: 0.18, impact: 0.36, mult: 1, sweep: [1, 0], thrust: true,
  reach: 1.42, arc: 0.54, width: 0.17, shake: 0.06, hitStop: 0.012, killStop: 0.034,
  kick: [-0.012, -0.01, -0.004], fov: 0.8, sound: 'fist_swing', pitch: 1.25,
};
const quickRight: MeleeSwing = {
  ...punch, move: 'light2', sweep: [-1, 0], kick: [-0.014, 0.012, 0.005], pitch: 1.14,
};
const powerPunch: MeleeSwing = {
  ...punch, move: 'heavyUp', seconds: 0.29, impact: 0.34, mult: 2, reach: 1.66, force: 114,
  shake: 0.14, hitStop: 0.024, killStop: 0.054, pitch: 0.86, fov: 2, lean: [0.006, -0.011, -0.008], kick: [-0.022, 0.024, 0.014],
};
const hook: MeleeSwing = {
  ...powerPunch, thrust: false, reach: 1.32, seconds: 0.33, arc: 1.74, width: 0.32, force: 142, mult: 2.25,
};
export const PUNCHES: Record<SwordLoad, MeleeSwing> = {
  up: powerPunch,
  left: { ...hook, move: 'heavyLeft', sweep: [1, 0.12], lean: [0, 0.014, 0.009], kick: [-0.01, -0.033, -0.017] },
  right: { ...hook, move: 'heavyRight', sweep: [-1, 0.12], kick: [-0.01, 0.033, 0.017] },
  overhead: { ...powerPunch, move: 'heavyOverhead', seconds: 0.37, mult: 2.7, force: 165,
    sweep: [-0.34, -1], thrust: false, arc: 1.55, width: 0.3, lean: [0.016, -0.01, -0.01], kick: [-0.04, 0.014, 0.012] },
  thrust: { ...powerPunch, move: 'heavyThrust', seconds: 0.35, mult: 2.45, force: 155,
    sweep: [0, 1], thrust: false, reach: 1.34, arc: 1.6, width: 0.3, lean: [-0.016, -0.009, 0.006], kick: [0.04, 0, -0.012] },
};

export const MELEE: Record<MeleeId, MeleeDef> = {
  fists: {
    chain: [punch, quickRight], comboWindow: 0.44, liveFraction: 0.25, step: 0.42, stepSpeed: 6, pointBlank: 0.36,
    type: 'melee', heads: true, slices: false, flesh: 'fist_hit', machine: 'fist_plate',
    armourSound: 'fist_plate', wall: 'fist_wall', wallDecal: 'crack', sparks: 0,
  },
  sword: katana,

  // Giant two-handed Highland Claymore: slower, wider chopping arcs, heavy armour-cleaving blows, instant chop-apart on contact.
  greatsword: {
    chain: [
      {
        move: 'light1', seconds: 0.44, impact: 0.28, mult: 0.56, sweep: [-0.72, -0.78],
        reach: 2.95, arc: 2.25, width: 0.72, force: 195,
        shake: 0.024, hitStop: 0.055, killStop: 0.085,
        lean: [0.008, -0.006, 0.004], kick: [-0.022, 0.014, 0.012], fov: 1.2,
        sound: 'claymore_swing_light', pitch: 1.0,
      },
      {
        move: 'light2', seconds: 0.48, impact: 0.27, mult: 0.62, sweep: [0.95, 0.45],
        reach: 3.10, arc: 2.50, width: 0.74, force: 215,
        shake: 0.028, hitStop: 0.06, killStop: 0.095,
        lean: [0.005, 0.008, -0.005], kick: [0.012, -0.024, -0.014], fov: 1.6,
        sound: 'claymore_swing_light', pitch: 0.93,
      },
      {
        move: 'light3', seconds: 0.56, impact: 0.30, mult: 0.78, sweep: [-1, -0.12],
        reach: 3.25, arc: 2.85, width: 0.78, force: 260,
        shake: 0.036, hitStop: 0.075, killStop: 0.115,
        lean: [0.006, -0.01, 0.006], kick: [-0.01, 0.034, 0.02], fov: 2.4,
        sound: 'claymore_swing_heavy', pitch: 1.02,
      },
    ],
    comboWindow: 1.05,
    liveFraction: 0.68,
    step: 0.95, stepSpeed: 8.5,
    pointBlank: 0.55,
    type: 'slash', heads: false, slices: true,
    armour: { direct: 1.25, splash: 1, most: Infinity },
    flesh: 'claymore_flesh_hit', machine: 'claymore_hit_armor', armourSound: 'claymore_hit_armor', wall: 'claymore_hit_wall', wallDecal: 'slash', sparks: 20,
  },

  // Fast and short. Everything about it is the opening: a back turned, a man reeling or on the floor takes three times
  // the hit, and the thrust from behind ends nearly anything.
  knife: {
    chain: [
      { move: 'light1', seconds: 0.17, mult: 1, sweep: [-1, -0.25], reach: 1.6, arc: 1.7, width: 0.35, shake: 0.006, hitStop: 0.02, killStop: 0.035, kick: [-0.004, 0.006, 0.004], fov: 0, sound: 'knife_swing' },
      { move: 'light2', seconds: 0.18, mult: 1.1, sweep: [1, -0.15], reach: 1.6, arc: 1.7, width: 0.35, shake: 0.006, hitStop: 0.02, killStop: 0.035, kick: [-0.003, -0.006, -0.004], fov: 0, sound: 'knife_swing', pitch: 1.08 },
    ],
    heavy: {
      move: 'heavy', seconds: 0.3, impact: 0.12, mult: 2.4, sweep: [0, -1], reach: 1.8, arc: 0.5, width: 0.3, thrust: true,
      sinkHit: 0.135, sinkKill: 0.155, sinkHold: 0.70,
      shake: 0.012, hitStop: 0.04, killStop: 0.07, kick: [0.01, 0, 0], fov: -1.2, sound: 'knife_swing', pitch: 0.82,
    },
    comboWindow: 0.45, liveFraction: 0.6,
    step: 0.6, stepSpeed: 9,
    pointBlank: 0.5,
    type: 'slash', heads: false, slices: false,
    bonus: { mult: 3, behind: 0.3 },
    flesh: 'knife_flesh', machine: 'impact_metal', armourSound: 'impact_armor', wall: 'impact_metal', wallDecal: 'slash', sparks: 6,
  },

  // Slow enough to mean it. It breaks the arm or leg it lands on: its 60 a blow is gore's break point for a man-sized limb
  // (`WoundTuning.breakAt`), and a blunt hit takes no limb off. It puts a body on its heels or the floor, and goes through
  // plate as if it were not there, for half again the blow.
  crowbar: {
    chain: [
      { move: 'light1', seconds: 0.4, impact: 0.08, mult: 1, sweep: [-1, -0.35], reach: 1.9, arc: 1.9, width: 0.4, shake: 0.018, hitStop: 0.045, killStop: 0.07, kick: [-0.008, 0.016, 0.01], fov: 0.4, sound: 'club_swing' },
      { move: 'light2', seconds: 0.44, impact: 0.08, mult: 1.1, sweep: [1, -0.25], reach: 1.9, arc: 1.9, width: 0.4, shake: 0.02, hitStop: 0.05, killStop: 0.075, kick: [-0.008, -0.016, -0.01], fov: 0.4, sound: 'club_swing', pitch: 0.94 },
    ],
    heavy: {
      move: 'heavy', seconds: 0.62, impact: 0.38, mult: 1.75, sweep: [-0.15, -1], reach: 2.0, arc: 2.0, width: 0.35, force: 190,
      shake: 0.04, hitStop: 0.07, killStop: 0.1, kick: [-0.03, 0, 0.008], fov: 1.6, sound: 'club_swing', pitch: 0.8,
    },
    comboWindow: 0.75, liveFraction: 0.55,
    step: 0.7, stepSpeed: 8,
    pointBlank: 0.5,
    type: 'melee', heads: true, slices: false,
    armour: { direct: 1.5, splash: 1, most: Infinity },
    flesh: 'club_hit', machine: 'impact_metal', armourSound: 'club_plate', wall: 'impact_metal', wallDecal: 'crack', sparks: 14,
  },

  // Slow, wide and heavy. The face is a blow that throws what it kills; the edge, on right click, is a cut that takes a
  // head off at the neck.
  shovel: {
    chain: [
      { move: 'light1', seconds: 0.58, impact: 0.2, mult: 1, sweep: [-1, 0.05], reach: 2.3, arc: 2.6, width: 0.55, sever: 0, fling: 120, shake: 0.03, hitStop: 0.06, killStop: 0.09, kick: [-0.006, 0.03, 0.02], fov: 1.2, sound: 'spade_swing' },
      { move: 'light2', seconds: 0.62, impact: 0.2, mult: 1.1, sweep: [1, 0.05], reach: 2.3, arc: 2.6, width: 0.55, sever: 0, fling: 120, shake: 0.03, hitStop: 0.06, killStop: 0.09, kick: [-0.006, -0.03, -0.02], fov: 1.2, sound: 'spade_swing', pitch: 0.94 },
    ],
    heavy: {
      move: 'heavy', seconds: 0.72, impact: 0.4, mult: 1.6, sweep: [0.15, -1], reach: 2.3, arc: 1.8, width: 0.35, type: 'slash', force: 140,
      shake: 0.05, hitStop: 0.08, killStop: 0.12, kick: [-0.04, 0, 0.006], fov: 2, sound: 'spade_swing', pitch: 0.85,
    },
    comboWindow: 0.95, liveFraction: 0.5,
    step: 0.7, stepSpeed: 7,
    pointBlank: 0.55,
    type: 'melee', heads: true, slices: false, beheads: true,
    flesh: 'spade_flat', machine: 'spade_flat', armourSound: 'spade_flat', wall: 'spade_wall', wallDecal: 'crack', sparks: 18,
  },

  // Light and quick. It barely hurts: it knocks people down. Two body blows inside a second put a man on the floor, and
  // one to the head floors him on its own (src/enemies/reactions.ts, from the push, not the damage).
  baton: {
    chain: [
      { move: 'light1', seconds: 0.23, mult: 1, sweep: [-1, -0.45], reach: 1.8, arc: 1.8, width: 0.4, shake: 0.008, hitStop: 0.03, killStop: 0.05, kick: [-0.005, 0.01, 0.008], fov: 0, sound: 'club_swing', pitch: 1.25 },
      { move: 'light2', seconds: 0.23, mult: 1, sweep: [1, -0.35], reach: 1.8, arc: 1.8, width: 0.4, shake: 0.008, hitStop: 0.03, killStop: 0.05, kick: [-0.005, -0.01, -0.008], fov: 0, sound: 'club_swing', pitch: 1.32 },
      { move: 'light3', seconds: 0.3, mult: 1.3, sweep: [-0.2, -1], reach: 1.8, arc: 1.9, width: 0.35, force: 120, shake: 0.014, hitStop: 0.045, killStop: 0.06, kick: [-0.016, 0, 0.004], fov: 0.6, sound: 'club_swing', pitch: 1.15 },
    ],
    heavy: {
      move: 'heavy', seconds: 0.36, impact: 0.1, mult: 1.2, sweep: [0, -1], reach: 1.9, arc: 0.6, width: 0.3, thrust: true, force: 150,
      shake: 0.016, hitStop: 0.05, killStop: 0.06, kick: [0.012, 0, 0], fov: -1, sound: 'club_swing', pitch: 1.1,
    },
    comboWindow: 0.5, liveFraction: 0.6,
    step: 0.6, stepSpeed: 8,
    pointBlank: 0.5,
    type: 'melee', heads: true, slices: false,
    flesh: 'baton_hit', machine: 'impact_metal', armourSound: 'impact_armor', wall: 'impact_metal', wallDecal: 'crack', sparks: 6,
  },
};

/** A combo move: the name the HUD calls when it is done, and its swing. */
export interface KatanaMoveDef {
  name: string;
  swing: MeleeSwing;
}

/** The katana's specials: the stab on right click, its two dashes and the combo moves (inputs in combo.ts). */
export const KATANA = {
  dash: { range: 7, from: 7, cone: 0.93, speed: 30, seconds: 0.15, fov: 5 } as DashDef,
  /**
   * Legacy single stab definition kept for reference; active light stabs use `KATANA.stabs` (S + tap LMB) and heavy
   * long-reach thrusts use `KATANA.heavies.thrust` (S + hold/release LMB).
   */
  stab: {
    move: 'stab', seconds: 0.4, impact: 0.2, mult: 1.85, sweep: [0, 1], reach: 3.2, arc: 0.3, width: 0.3, thrust: true, force: 130, fling: 70,
    shake: 0.014, hitStop: 0.045, killStop: 0.08, lean: [0.0035, -0.0044, 0], kick: [-0.0105, 0.0044, 0], fov: -2, sound: 'katana_stab',
  } as MeleeSwing,
  /**
   * 3-hit light stab chain (S + tap LMB), synced to `swordClip.ts` (`THRUSTS.stab1..3`).
   * Armor-piercing impales with zero knockback (`force: 1e-3`, avoiding the 0 fallback) and 2.4x carotid/head multiplier:
   * Base body damage (WEAPONS.sword.damage = 75): 51 / 57 / 72 (122.4 / 136.8 / 172.8 neck/head).
   */
  stabs: [
    {
      move: 'stab1', seconds: 0.22, impact: 52 / 220, mult: 0.68, sweep: [0, 1], reach: 2.55, arc: 0.35, width: 0.3, thrust: true,
      force: 1e-3, shake: 0.008, hitStop: 0.028, killStop: 0.048, lean: [0.002, -0.002, 0], kick: [-0.006, 0.002, 0], fov: -0.8,
      sound: 'katana_stab', pitch: 1.08, sinkHold: 135 / 220, sinkWithdraw: 175 / 220, sinkHit: 0.54, sinkKill: 0.64,
    },
    {
      move: 'stab2', seconds: 0.24, impact: 56 / 240, mult: 0.76, sweep: [0, 1], reach: 2.65, arc: 0.35, width: 0.3, thrust: true,
      force: 1e-3, shake: 0.009, hitStop: 0.032, killStop: 0.055, lean: [0.002, 0.002, 0], kick: [-0.007, -0.002, 0], fov: -1.0,
      sound: 'katana_stab', pitch: 1.02, sinkHold: 148 / 240, sinkWithdraw: 190 / 240, sinkHit: 0.56, sinkKill: 0.66,
    },
    {
      move: 'stab3', seconds: 0.34, impact: 78 / 340, mult: 0.96, sweep: [0, 1], reach: 2.85, arc: 0.35, width: 0.3, thrust: true,
      force: 1e-3, shake: 0.012, hitStop: 0.04, killStop: 0.068, lean: [0.003, -0.003, 0], kick: [-0.01, 0.003, 0], fov: -1.4,
      sound: 'katana_stab', pitch: 0.94, sinkHold: 235 / 340, sinkWithdraw: 285 / 340, sinkHit: 0.60, sinkKill: 0.70,
    },
  ] as readonly MeleeSwing[],
  /**
   * Five directional charged heavy attacks (hold LMB >= HOLD_THRESHOLD to load, release to strike), synced to `swordClip.ts`.
   * Damage linearly scales from `mult` (uncharged) to `chargeMaxMult` (full charge):
   *  - heavyUp: 117 -> 168
   *  - heavyLeft / heavyRight: 120 -> 177
   *  - heavyThrust: 138.75 -> 210 (333 -> 504 neck/head; armor-piercing impale, zero fling/push)
   *  - heavyOverhead: 129 -> 198
   */
  heavies: {
    up: {
      move: 'heavyUp', seconds: 0.52, impact: 135 / 520, mult: 1.56, chargeMaxMult: 2.24, sweep: [0, 1], reach: 2.45, arc: 2.1, width: 0.5,
      force: 155, sever: 2.5, shake: 0.032, hitStop: 0.06, killStop: 0.095, lean: [0.006, 0, 0], kick: [0.024, 0, -0.008], fov: 2.0,
      sound: 'katana_swing_heavy', pitch: 1.02,
    },
    overhead: {
      move: 'heavyOverhead', seconds: 0.60, impact: 160 / 600, mult: 1.72, chargeMaxMult: 2.64, sweep: [0, -1], reach: 2.55, arc: 2.0, width: 0.45,
      force: 185, sever: 3.0, shake: 0.044, hitStop: 0.07, killStop: 0.11, lean: [0.01, 0, 0], kick: [-0.036, 0, 0.005], fov: -2.2,
      sound: 'katana_swing_heavy', pitch: 0.88,
    },
    left: {
      move: 'heavyLeft', seconds: 0.56, impact: 150 / 560, mult: 1.60, chargeMaxMult: 2.36, sweep: [1, 0], reach: 2.5, arc: 2.6, width: 0.52,
      force: 165, sever: 2.5, shake: 0.036, hitStop: 0.065, killStop: 0.10, lean: [0, 0.008, 0.006], kick: [-0.006, -0.032, -0.018], fov: 2.2,
      sound: 'katana_swing_heavy', pitch: 0.94,
    },
    right: {
      move: 'heavyRight', seconds: 0.56, impact: 150 / 560, mult: 1.60, chargeMaxMult: 2.36, sweep: [-1, 0], reach: 2.5, arc: 2.6, width: 0.52,
      force: 165, sever: 2.5, shake: 0.036, hitStop: 0.065, killStop: 0.10, lean: [0, -0.008, -0.006], kick: [-0.006, 0.032, 0.018], fov: 2.2,
      sound: 'katana_swing_heavy', pitch: 0.94,
    },
    thrust: {
      move: 'heavyThrust', seconds: 0.66, impact: 145 / 660, mult: 1.85, chargeMaxMult: 2.80, sweep: [0, 1], reach: 3.4, arc: 0.35, width: 0.32,
      thrust: true, force: 1e-3, shake: 0.038, hitStop: 0.068, killStop: 0.105, lean: [0.005, -0.004, 0], kick: [-0.018, 0.005, 0],
      fov: -2.6, sound: 'katana_stab', pitch: 0.84, sinkHold: 455 / 660, sinkWithdraw: 545 / 660, sinkHit: 0.62, sinkKill: 0.72,
    },
  } as Record<SwordLoad, MeleeSwing>,
  /**
   * A stab in a chain, at a body past the slashes' reach and inside `range` (eye to his front) in the cone: the player dashes
   * at him, the stab is aimed at him, and it lands on arrival, `stop` meters from his front. From idle the stab never dashes.
   */
  lock: { range: 6, cone: 0.9, speed: 28, seconds: 0.22, stop: 1.1, fov: 4 },
  moves: {
    // Two slashes, then a stab: overhead and straight down, through a man and into the floor.
    cleave: {
      name: 'CLEAVE',
      swing: {
        move: 'cleave', seconds: 0.5, impact: 0.36, mult: 2.6, sweep: [0, -1], reach: 2.8, arc: 1.7, width: 0.4, force: 170,
        shake: 0.06, hitStop: 0.08, killStop: 0.13, lean: [0.012, 0, 0], kick: [-0.05, 0, 0.004], fov: -3, sound: 'katana_cleave',
      },
    },
    // Three slashes, then a stab: a full turn, everything around.
    tornado: {
      name: 'TORNADO',
      swing: {
        move: 'spin', seconds: 0.5, impact: 0.12, mult: 1.5, sweep: [-1, 0], reach: 2.7, arc: Math.PI * 2, width: 0.75, fling: 130,
        shake: 0.04, hitStop: 0.05, killStop: 0.09, lean: [0, -0.0105, -0.0087], kick: [0, -0.06, 0.035], fov: 4, sound: 'katana_tornado',
      },
    },
    // Two stabs, then a slash: the cut leaves the blade and flies.
    wave: {
      name: 'FLYING SLASH',
      swing: {
        move: 'wave', seconds: 0.42, impact: 0.4, mult: 1.2, sweep: [-1, 0.06], reach: 2.2, arc: 2.5, width: 0.5,
        shake: 0.03, hitStop: 0.04, killStop: 0.07, kick: [-0.012, -0.035, 0.02], fov: 2.5, sound: 'katana_wave',
      },
    },
    // A slash, then two stabs: six stabs in half a second, the last throwing the body off the blade.
    flurry: {
      name: 'FLURRY',
      swing: {
        move: 'flurry', seconds: 0.55, mult: 0.55, sweep: [0, 1], reach: 3.0, arc: 0.45, width: 0.3, thrust: true, force: 45,
        shake: 0.012, hitStop: 0.022, killStop: 0.06, kick: [-0.004, 0, 0], fov: -1.5, sound: 'katana_stab',
      },
    },
  } as Record<KatanaMove, KatanaMoveDef>,
  /** The flurry's stabs, evenly through its swing. */
  flurryStabs: 6,
  /**
   * The blade meeting a body (owner, 2026-12-06: "a tiny bit of screen shake every time your blade hits someone"): every
   * contact, not only a swing's first, on the swinger's screen alone. `shake` is the first game's shake number (Feel.shake:
   * 0.004 is about 0.002 rad either way, a third of a pistol round's 0.0062 rad kick), `kick` a jolt against the swing's way
   * across the screen in radians (springs back). Each for a hit, a kill and the cleave. A wall, a deflected round and a
   * teammate's screen get none of it; the swing's own `shake` on its first contact is kept.
   */
  hitShake: { hit: 0.004, kill: 0.008, cleave: 0.02, kick: { hit: 0.002, kill: 0.0035, cleave: 0.006 } },
  /**
   * The flying slash: a crescent `half` meters either side of its line and `tall` thick, at `speed` out to `range`. It cuts
   * every body it crosses for `mult` of the row's damage, and bursts on the wall it meets.
   */
  wave: { speed: 34, range: 32, half: 1.7, tall: 0.6, mult: 1.6, force: 90, burst: { radius: 3.5, damage: 90 } },
};

/**
 * The katana guard's ricochet and explosive-deflection rules (beside `SWORD.windup` in ../data.ts).
 * Ordinary blocked bullets roll `ricochetChance` (50% ricochet, 50% sliced in half as before). A ricochet rolls
 * `ricochetAimChance` (35% aimed straight at an eligible live enemy in sight, preferring those in front of the player;
 * 65% random direction in the forward hemisphere away from the player and clear of allies). Explosive projectiles are
 * always deflected as live player-team projectiles using the same roll; tank shells always return straight at the tank
 * that fired them. Active parries (left click while guarding) are governed by `KATANA_PARRY` below.
 */
export const KATANA_RICOCHET = {
  /** Share of ordinary blocked bullets that ricochet instead of being sliced in half. */
  ricochetChance: 0.5,
  /** Share of ricochets (and blocked non-tank explosives) sent straight at an eligible enemy rather than a random direction. */
  ricochetAimChance: 0.35,
  /** Maximum metres from the cut point to select a live, visible enemy for an aimed ricochet. */
  aimRange: 40,
  /** Floor on ricochet ray damage (otherwise inherits the incoming shot's damage). */
  minDamage: 15,
  /** Knockback force (N·s) applied by a ricocheted bullet ray. */
  force: 25,
  /** Headshot multiplier on a ricocheted bullet ray. */
  headshotMult: 2,
  /** Minimum dot(dir, player.forward) for a random ricochet direction so it always leaves away from the player's face. */
  minForwardDot: 0.1,
  /** Lateral clearance (m) kept away from live squad allies and co-op teammates when picking a random ricochet direction. */
  allyClearance: 1.25,
  /** Maximum sampling attempts to find a random away direction clear of allies. */
  randomAttempts: 8,
  /** Minimum launch speed (m/s) for a deflected explosive (e.g. a lobbed grenade) so it flies well clear of the player. */
  minExplosiveSpeed: 18,
  /** Minimum fuse seconds left on a deflected timed grenade so it never detonates in the player's face. */
  minDeflectFuse: 0.85,
  /** Minimum lifetime seconds given to a deflected explosive so it has time to reach its target or return to a tank. */
  minDeflectLife: 3.5,
  /** Gentle steering rate (rad/s) for a returned tank shell locked on to its live shooter tank. */
  tankReturnTurnRate: 4,
  /** Existing audio catalog id played softly on a guard ricochet / deflection. */
  ricochetSound: 'ricochet',
  /** Volume of the ricochet accent sound. */
  ricochetVolume: 0.55,
} as const;

/**
 * The katana's click-in-guard parry: hold right click to raise the guard (ordinary block), then tap left click with the
 * right timing to snap-parry every shot about to hit you straight back at the enemy who fired it.
 */
export const KATANA_PARRY = {
  /** Seconds after a left click in guard during which every incoming shot reaching the guard is parried. */
  parryWindow: 0.2,
  /** Lookahead seconds at click time: every enemy projectile in flight that would hit the player within this time is parried immediately. */
  parryLookahead: 0.25,
  /** Anti-mash cooldown (seconds) applied when a parry click's window ends without parrying any shot. Parrying ≥ 1 shot has no cooldown. */
  whiffCooldown: 0.4,
  /** Probability a parried bullet aims at the shooter's head instead of their chest (falls back between head/chest if one is blocked). */
  parryHeadChance: 0.25,
  /** Maximum metres from the cut point to pick a fallback live enemy in front of the player when the original shooter is dead or gone. */
  fallbackRange: 40,
  /** Search radius (m) around a fire origin when matching an unknown shooter (e.g. co-op guest `hurtIn` with no direct enemy reference). */
  originMatchRadius: 3,
  /** Floor on incoming damage before multiplying by `SWORD.windup.parryDamage` (3x). */
  minDamage: 15,
  /** Knockback force (N·s) applied by a parried bullet ray. */
  force: 40,
  /** Headshot multiplier on a parried bullet ray. */
  headshotMult: 2,
  /** Homing steering rate (rad/s) for a parried explosive or tank shell returning straight to its shooter. */
  homingTurnRate: 8,
  /** Minimum random playback pitch for the perfect-parry sound so repeated parries stay distinct. */
  pitchMin: 0.6,
  /** Maximum random playback pitch for the perfect-parry sound. */
  pitchMax: 1.6,
  /** Audio catalog id for the owner-supplied katana perfect-parry sample. */
  sound: 'katana_perfect_parry',
} as const;

/**
 * The katana's energy blade (weapons/mods.ts `swordEnergy`): a blade of light on an emitter hilt, so nothing to swing but the
 * hilt. Every swing, stab and combo move, and the window that chains them, takes 1/`speed` of the time. The dash out of a run
 * and the stab's lock find a body `reach` times as far off, and pull the player `pull.speed` times as fast for `pull.seconds`
 * times as long: the swing is shorter, and the blow must still land inside it at the far end of the reach.
 * Thrusts (the stab, the flurry) reach `thrust` meters further. Its kills are vaporized: a slash still cuts the body in two and
 * the halves burn away (gore/sliced.ts SliceTuning.vapor), anything else burns away whole; the cut is cauterized, so its hits and kills spit
 * light and sparks, not blood. It goes through plates (`armour`, the prybar's rule), and its guard holds a wider cone (`cone`,
 * cos) and parries for `parry` times as long.
 */
export const ENERGY = {
  speed: 1.4,
  reach: 1.5,
  pull: { speed: 1.6, seconds: 1.15 },
  thrust: 1,
  armour: { direct: 1.25, splash: 1, most: Infinity } as ShapedCharge,
  cone: 0.1,
  parry: 2,
  /** The idle hum: a loop, its volume, and its pitch at rest and in a swing. */
  hum: { id: 'katana_energy_hum', volume: 0.1, rest: 1, swing: 1.12 },
} as const;

/** Seconds to the loudest part of the swing at normal pitch, shared by melee and finishers. */
export const CLAYMORE_SWING_PEAK = {
  claymore_swing_light: 0.225, claymore_swing_heavy: 0.15, claymore_thrust: 0.14,
} as const;

/**
 * The Claymore's own two-handed greatsword moveset (same input grammar as KATANA: light chain, S+tap lunges,
 * directional charged heavies, guard/parry, and 4 combo finishers — slower, wider arcs, heavier damage & force,
 * and instant chop-apart on contact).
 */
export const CLAYMORE = {
  chargeSeconds: 0.65,
  guardCone: 0.25,
  dash: { range: 6.5, from: 7, cone: 0.92, speed: 24, seconds: 0.18, fov: 4.5 } as DashDef,
  stabs: [
    {
      move: 'stab1', seconds: 0.36, impact: 0.28, mult: 0.62, sweep: [0, 1], reach: 3.2, arc: 0.42, width: 0.38, thrust: true,
      force: 165, shake: 0.016, hitStop: 0.04, killStop: 0.065, lean: [0.004, -0.003, 0], kick: [-0.012, 0.003, 0], fov: -1.2,
      sound: 'claymore_thrust', pitch: 1.04, sinkHold: 0.56, sinkWithdraw: 0.78, sinkHit: 0.66, sinkKill: 0.76,
    },
    {
      move: 'stab2', seconds: 0.40, impact: 0.28, mult: 0.70, sweep: [0, 1], reach: 3.4, arc: 0.42, width: 0.38, thrust: true,
      force: 185, shake: 0.018, hitStop: 0.045, killStop: 0.072, lean: [0.004, 0.003, 0], kick: [-0.014, -0.003, 0], fov: -1.4,
      sound: 'claymore_thrust', pitch: 0.96, sinkHold: 0.56, sinkWithdraw: 0.78, sinkHit: 0.68, sinkKill: 0.78,
    },
    {
      move: 'stab3', seconds: 0.48, impact: 0.30, mult: 0.88, sweep: [0, 1], reach: 3.6, arc: 0.45, width: 0.40, thrust: true,
      force: 225, shake: 0.024, hitStop: 0.055, killStop: 0.088, lean: [0.006, -0.004, 0], kick: [-0.018, 0.004, 0], fov: -1.8,
      sound: 'claymore_thrust', pitch: 0.88, sinkHold: 0.62, sinkWithdraw: 0.82, sinkHit: 0.72, sinkKill: 0.82,
    },
  ] as readonly MeleeSwing[],
  heavies: {
    up: {
      move: 'heavyUp', seconds: 0.76, impact: 0.32, mult: 1.45, chargeMaxMult: 2.15, sweep: [0, 1], reach: 3.35, arc: 2.6, width: 0.72,
      force: 310, sever: 4.5, shake: 0.048, hitStop: 0.08, killStop: 0.12, lean: [0.01, 0, 0], kick: [0.036, 0, -0.012], fov: 2.8,
      sound: 'claymore_swing_heavy', pitch: 1.0,
    },
    overhead: {
      move: 'heavyOverhead', seconds: 0.86, impact: 0.36, mult: 1.75, chargeMaxMult: 2.65, sweep: [0, -1], reach: 3.55, arc: 2.5, width: 0.68,
      force: 380, sever: 5.5, shake: 0.064, hitStop: 0.095, killStop: 0.135, lean: [0.016, 0, 0], kick: [-0.052, 0, 0.008], fov: -3.2,
      sound: 'claymore_swing_heavy', pitch: 0.84,
    },
    left: {
      move: 'heavyLeft', seconds: 0.80, impact: 0.34, mult: 1.55, chargeMaxMult: 2.30, sweep: [1, 0], reach: 3.45, arc: 3.3, width: 0.78,
      force: 340, sever: 5.0, shake: 0.054, hitStop: 0.085, killStop: 0.125, lean: [0, 0.012, 0.009], kick: [-0.01, -0.046, -0.024], fov: 3.0,
      sound: 'claymore_swing_heavy', pitch: 0.90,
    },
    right: {
      move: 'heavyRight', seconds: 0.80, impact: 0.34, mult: 1.55, chargeMaxMult: 2.30, sweep: [-1, 0], reach: 3.45, arc: 3.3, width: 0.78,
      force: 340, sever: 5.0, shake: 0.054, hitStop: 0.085, killStop: 0.125, lean: [0, -0.012, -0.009], kick: [-0.01, 0.046, 0.024], fov: 3.0,
      sound: 'claymore_swing_heavy', pitch: 0.90,
    },
    thrust: {
      move: 'heavyThrust', seconds: 0.84, impact: 0.28, mult: 1.65, chargeMaxMult: 2.45, sweep: [0, 1], reach: 4.1, arc: 0.42, width: 0.42,
      thrust: true, force: 240, shake: 0.052, hitStop: 0.085, killStop: 0.125, lean: [0.008, -0.006, 0], kick: [-0.028, 0.007, 0],
      fov: -3.4, sound: 'claymore_thrust', pitch: 0.78, sinkHold: 0.64, sinkWithdraw: 0.82, sinkHit: 0.78, sinkKill: 0.88,
    },
  } as Record<SwordLoad, MeleeSwing>,
  lock: { range: 6.0, cone: 0.9, speed: 24, seconds: 0.24, stop: 1.35, fov: 3.5 },
  moves: {
    cleave: {
      name: 'EXECUTIONER CLEAVE',
      swing: {
        move: 'cleave', seconds: 0.78, impact: 0.38, mult: 2.45, sweep: [0, -1], reach: 3.6, arc: 2.3, width: 0.68, force: 400,
        shake: 0.075, hitStop: 0.10, killStop: 0.145, lean: [0.018, 0, 0], kick: [-0.062, 0, 0.006], fov: -3.8, sound: 'claymore_swing_heavy', pitch: 0.82,
      },
    },
    tornado: {
      name: 'WHIRLWIND',
      swing: {
        move: 'spin', seconds: 0.76, impact: 0.16, mult: 1.55, sweep: [-1, 0], reach: 3.6, arc: Math.PI * 2, width: 0.9, fling: 240,
        shake: 0.056, hitStop: 0.07, killStop: 0.115, lean: [0, -0.015, -0.012], kick: [0, -0.075, 0.045], fov: 4.8, sound: 'claymore_swing_heavy', pitch: 0.86,
      },
    },
    wave: {
      name: 'CLEAVE WAVE',
      swing: {
        move: 'wave', seconds: 0.64, impact: 0.40, mult: 1.35, sweep: [-1, 0.06], reach: 3.2, arc: 3.1, width: 0.74,
        shake: 0.045, hitStop: 0.055, killStop: 0.095, kick: [-0.018, -0.046, 0.026], fov: 3.2, sound: 'claymore_swing_heavy', pitch: 0.92,
      },
    },
    flurry: {
      name: 'IMPALE RUSH',
      swing: {
        move: 'flurry', seconds: 0.72, mult: 0.65, sweep: [0, 1], reach: 3.8, arc: 0.5, width: 0.38, thrust: true, force: 110,
        shake: 0.022, hitStop: 0.032, killStop: 0.075, kick: [-0.008, 0, 0], fov: -2.0, sound: 'claymore_thrust', pitch: 0.90,
      },
    },
  } as Record<KatanaMove, KatanaMoveDef>,
  flurryStabs: 4,
  hitShake: { hit: 0.008, kill: 0.015, cleave: 0.032, kick: { hit: 0.004, kill: 0.0065, cleave: 0.01 } },
  wave: { speed: 28, range: 28, half: 2.4, tall: 0.85, mult: 1.85, force: 160, burst: { radius: 4.5, damage: 135 } },
} as const;

/** Which of the weapon ids are swung. */
export function isMelee(id: WeaponId | string): id is MeleeId {
  return id === 'fists' || id === 'sword' || id === 'greatsword' || id === 'knife' || id === 'crowbar' || id === 'shovel' || id === 'baton';
}

/**
 * Radians any swing reaches down below the crosshair for a body wholly under its slab: a Skitter at the feet, a man on the
 * floor. 0.8 meets a Skitter's back half a meter out at a level look. sweep.ts `dip`. Its reach does not grow with it.
 */
export const REACH_DOWN = 0.8;
/** A body on the floor is this tall to a swing, not its standing height. */
export const DOWNED_HEIGHT = 0.6;

/** A body's radius for the swing test, from its row when it has one: a nav radius is a little wider than the body. */
export const BODY_RADIUS = { fallback: 0.35, share: 0.85, least: 0.25, most: 0.9 } as const;

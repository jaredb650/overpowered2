/**
 * The damage model: the only code that takes health off an enemy, and the only code that kills one.
 *
 * Order of a hit: ward, riot shield, tank, region multiplier, armour plate, boss filter, health, wounds, limb pool.
 * Everything a kill should do happens in `kill`, once, so the first game's seven drifting kill paths cannot return.
 *
 * A body with anatomy (FACTIONS, src/contracts/data.ts) does not simply die when its health is gone. `WoundSystem.take` says
 * whether this hit is the end of him. Bodies without it never reach that line, which is what keeps the swarm as it was.
 */
import * as THREE from 'three';
import { DroneBone, HumanoidBone as B, isArmRegion, isLegRegion, type GoreRegion } from '../characters/rig';
import { CG, DEFAULT_FORCE, HEAD_VOLLEY, isDart, type AmmoLoad, type DamageInfo, type DamageType, type HeadOutcome, type RagdollOptions, type RayHit, type SlicePlate } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { countsAsHeadshot, type ArmourOutcome, type DamageResult, type KillEvent } from '../core/gameplay';
import { chance, clamp, lerp, pick, rand, smoothstep } from '../core/math';
import { FACTIONS, type FactionRules } from '../contracts/data';
import { ACTIVE } from '../contracts/select';
import { inBulletBurst, KNOCK_PASS, MASS_PASS, STAND_PASS, STRENGTH_PASS, WEIGHT_PASS, type KnockdownOptions, type LimbStrength } from '../gore/muscles';
import {
  fencingSideFromHit, rollHeadshotSeize, rollKoPosture, rollShockSeize, rollSpineSeize, SeizeTuning,
  type KoPosture, type SeizeOptions,
} from '../gore/seize';
import { standBudget, StandTuning } from '../gore/stand';
import { STRUGGLE_PASS } from '../gore/reflex';
import { throesOf } from '../gore/throes';
import { bursts, HEAVY_ROUND } from './wounds/rules';
import { resolveZone, type ZoneHit } from './wounds/zones';
import { blowsOut } from '../gore/torso';
import { isTrunkRound, mayOpenTorso, opensTorsoOnItsOwn, takesTorsoOpen } from '../gore/torsoImpact';
import { isLimbRound, limbCut } from '../gore/limbDamage';
import { STUMP_FITS } from '../gore/stumps';
import { newCutRoute, routeCut, routesCuts, type CutRoute } from '../gore/cutRoute';
import { ARMOUR_CUT, armourCut, armourCutLine, armourCutPlanes, armourStab, boxCrossed, matchPlates, type ArmourPiece } from '../gore/armourCut';
import { peelFrame } from '../gore/peelBuild';
import { isClaymoreSource, isBladeExecution, isKatanaSource, severSound } from '../audio/severSound';
import { BREAKAWAY_VISOR, kitMesh, markKitImpact, markPlateMesh } from '../gore/surface';
import { headImpact, localHeadOutcome, roundTrauma, type HeadImpact } from '../gore/headTrauma';
import { isSmallArm, shredOf, wearScaleOf } from '../gore/wounds';
import { isBladeThrust } from '../gore/stabHole';
import { bladeSoak } from '../gore/bladeGash';
import { HOSE, hoseOf, hoseShove } from '../weapons/hose';
import { SLUG, isBlunt, isSlugHit, slugThrow } from '../weapons/mattock';
import { AUGER, augerThrow, isAugerHit } from '../weapons/auger';
import { BLAST, OUTCOME_COUNT, OUTCOMES, rollBlast, tearsWaist, type BlastBody, type BlastOutcome, type BlastRoll, type OutcomeRule } from './blast';
import { CHECK_CARRY, CHECK_MIN, CHECK_TOPPLE_MAX, CHECK_TOPPLE_MIN, checkStrength, SLIDE_KICK, SLIDE_TOPPLE } from './contact';
import { ENEMIES, REGION_DAMAGE, type BlastSuit } from './data';
import { LIMB_SIZE, limbPoolSize, usesJointLimbPools } from './limbPools';
import { wearKindOf } from '../characters/anatomy/wear';
import { AMMO, BELLOWS, bellowsLifts, SLOT8_OLD, WEAPONS, type ArmourClass } from '../weapons/data';
import type { WeaponId } from '../core/gameplay';
import { say } from './attacks';
import { burnHuman, burnMuted } from './burnt';
import { seizureVoice } from './hitVoice';
import { finishAttack } from './brain';
import { chooseReaction, conditionOf, mustFall, onLegs, profileOf, reactionSeed, shakenBy, SPOIL, type ReactionLevel, type ReactionProfile } from './reactions';
import { dropOff } from './roles';
import type { Enemy } from './Enemy';
import { attachPinnedShield, bucklePlate, DEFAULT_SHATTER_CHANCE, deformPlateLocal, isHelmetPlate, piercePlate, plateContact, type Plate } from './armor';
import { resolveShieldHit, shieldBlocksAngleAndRegion, SHIELD_TUNING } from './shieldRules';
import { bodyTypeOf, ELITE_SHIELD, ELITE_SPOIL, isEliteId, isLightElite } from './outpost/elite/plan';
import { sharedHarpoonGeometry, sharedHarpoonMaterial } from '../weapons/harpoon';
import type { AiWorld } from './aiWorld';
import type { EnemyManager } from './EnemyManager';
import { FIRE_CONTACT, FLAME_SOURCES, slowBurns } from './slowBurn';
import { executingOn } from './outpost/executions/creatures';
import { soldierOf } from './outpost/soldier';
import { WallHolds } from './wallHold';
import { rigInfo } from '../gore/rigInfo';
import { inTheAir } from '../weapons/melee/kickFlight';
import { KICK_MAX_SPEED } from '../frame/kick';
import { isKickKill } from '../weapons/melee/kickKill';
import {
  kickGoreRoll, limbsOf, packKickGore, packKickWire, rollKickGore, rollSplatGore, splatSpeedOfForce, tearsOnKill,
  unpackKickGore, unpackSplatFromWire, type KickGore, type KickSplatGore,
} from '../weapons/melee/kickGore';
import { applyWallSplatDamage, KickKills, paintWallSplatter, readSplatBodyState } from './kickKills';
import { AXE_KICK, SPINNING_BACK_KICK, BOOST_KICK, DASH_KICK, FEET_OUT, FLYING_KNEE, FLYING_SIDE_KICK, GROUND_KNEE, GROUND_SIDE_KICK, HOP_OVER, CHAIN, KNEE_SOLO_SOURCE, LIFT_SOURCE, KICK_BASE_FORCE, KICK_RULES, KICK_SOURCE_OF, LEDGE_KICK, VAULT_KICK } from '../weapons/melee/kickData';
import type { KickMove } from '../core/gameplay';

/** Metres per second of knockback on the living, per newton-second per point of health, and the most one hit gives. */
const SHOVE_GAIN = 1.35;
const SHOVE_MAX = 6.5;
/** Seconds a stagger lasts, at no strength and at full. */
const STAGGER_MIN = 0.45;
const STAGGER_MAX = 1.05;
/** Seconds a Riot cop's shield stays kicked wide open after a front kick breaks his stance. */
const SHIELD_BREAK_SECONDS = 2.4;
/**
 * Every melee kick move source (standard Sparta, dive kick, flying side kick, flying knee, slide tackle, crouched leg sweep,
 * roundhouse, tornado, wall kick; and the kicks-and-parkour plan's dash, vault, ledge, boost kicks, ground knee and ground
 * side kick). The hop's plant (`kickHop`) is not one: it throws nobody and has its own branch (`hop`).
 */
const KICK_SOURCES: ReadonlySet<string> = new Set([
  'kick', 'diveKick', 'sideKick', 'flyingKnee', 'slideTackle', 'legSweep', 'roundhouse', 'tornado', 'wallKick',
  'kickDash', 'kickVault', 'kickLedge', 'kickBoost', 'kickKnee', 'kickSide', 'kickAxe', 'kickSpin', KNEE_SOLO_SOURCE, LIFT_SOURCE,
]);
/** The hop's plant (plan 3.8), a body meeting a wall (3.12) and a flying body meeting a man (3.11). */
export const HOP_SOURCE = 'kickHop';
const SPLAT_SOURCE = 'wallSplat';
const BOWL_SOURCE = 'bodyBowl';
/** True for every kick move's damage source. */
export const isKickSource = (source: string): boolean => KICK_SOURCES.has(source);
/** How much harder than a standing Sparta kick (1) each kick throws and staggers. */
const KICK_SCALE: Readonly<Record<string, number>> = {
  sideKick: 1.75, tornado: 1.52, diveKick: 1.48, flyingKnee: 1.4, [KNEE_SOLO_SOURCE]: 1.4, wallKick: 1.35, slideTackle: 1.25, roundhouse: 1.18,
  kickDash: DASH_KICK.kickScale, kickVault: VAULT_KICK.kickScale, kickBoost: BOOST_KICK.kickScale, kickKnee: GROUND_KNEE.kickScale,
  kickSide: GROUND_SIDE_KICK.kickScale,
};
const kickScale = (source: string): number => KICK_SCALE[source] ?? 1;
/**
 * How a kick throws a standing man, per unit of weight (`spartaKick`): metres per second away along the strike, up, and the
 * topple. The flying side kick throws flat and far; the flying knee blasts him backward, flat and furthest of all (owner,
 * 2026-12-05; the ground knee still pops him up); the slide tackle forward and up a little; the wall kick hard along the
 * kick off the wall.
 */
const KICK_THROW: Readonly<Record<string, { away: number; up: number; topple: number }>> = {
  sideKick: FLYING_SIDE_KICK.throw,
  flyingKnee: FLYING_KNEE.throw,
  [KNEE_SOLO_SOURCE]: FLYING_KNEE.solo.throw,
  // C24: the tackle no longer slows the slide on a hit, so he is thrown on ahead harder (was 9.4 away, 3.0 up).
  slideTackle: { away: 12.0, up: 3.6, topple: 1.6 },
  wallKick: { away: 8.2, up: 2.6, topple: 3.0 },
  kickDash: DASH_KICK.throw,
  kickVault: VAULT_KICK.throw,
  kickBoost: BOOST_KICK.throw,
  kickKnee: GROUND_KNEE.throw,
  kickSpin: SPINNING_BACK_KICK.throw,
  kickSide: GROUND_SIDE_KICK.throw,
  // Pushed off the ledge's top (1.4 to 2.6 m in): the Sparta throw, harder. Hooked at the lip: `LEDGE_HOOK`.
  kickLedge: { away: LEDGE_KICK.pushThrow.away * LEDGE_KICK.pushScale, up: LEDGE_KICK.pushThrow.up * LEDGE_KICK.pushScale, topple: 2.8 * LEDGE_KICK.pushScale },
};
const KICK_THROW_DEFAULT = { away: 7.6, up: 2.3, topple: 2.8 };
/**
 * The ledge kick on a man at the lip (plan 3.7, `kickLedge` struck at his shin): back over the edge past the player. `Kick`
 * puts the whole flat way in the hit's direction (against the mantle, and the side away from the player's centre); the
 * throw is along it at the flat length of `hook.back` and `hook.side`, and `hook.up` up.
 */
const LEDGE_HOOK = { away: Math.hypot(LEDGE_KICK.hook.back, LEDGE_KICK.hook.side), up: LEDGE_KICK.hook.up, topple: 2.2 };
/** How a kick throws a man off his feet: its own row, the ledge kick's hook at the lip, or the Sparta kick's. */
/** The kicks that sweep a man's feet out from under him (`FEET_OUT`): the leg sweep, and the ledge kick hooking him at the lip. */
function feetOutOf(d: Pick<DamageInfo, 'source' | 'region' | 'bone'>): (typeof FEET_OUT)[keyof typeof FEET_OUT] | null {
  if (d.source === 'legSweep') return FEET_OUT.sweep;
  if (d.source === 'kickLedge' && (d.region === 'shinL' || d.bone === B.shinL)) return FEET_OUT.hook;
  return null;
}
function standingThrow(d: Pick<DamageInfo, 'source' | 'region' | 'bone'>): { away: number; up: number; topple: number } {
  if (d.source === 'kickLedge' && (d.region === 'shinL' || d.bone === B.shinL)) return LEDGE_HOOK;
  return KICK_THROW[d.source] ?? KICK_THROW_DEFAULT;
}
/** The leg sweep's throw of a man on his feet (plan 3.13: up 3.4 to 7.0, so it pops him for a juggle). */
/** Kicks with a cap of their own (plan 3.9, 3.13 C24). */
const KICK_THROW_CAP: Readonly<Record<string, number>> = {
  kickBoost: BOOST_KICK.throwCap, slideTackle: KICK_RULES.juggle.cap, flyingKnee: FLYING_KNEE.throwCap, [KNEE_SOLO_SOURCE]: FLYING_KNEE.solo.throwCap, sideKick: FLYING_SIDE_KICK.throwCap,
  kickSpin: SPINNING_BACK_KICK.throwCap, kickDash: DASH_KICK.throwCap, kickVault: VAULT_KICK.throwCap,
};
/**
 * The throw follows the force (plan 3.1), so it is the same on every screen: the kick's force over its base force, 1 to 1.75.
 * `extra` is a multiplier the force carries on top of the speed scale (the juggle's x1.3, the launch's x1.5), taken off.
 */
function forceRatio(d: Pick<DamageInfo, 'source' | 'force'>, extra = 1): number {
  const base = KICK_BASE_FORCE[d.source];
  if (!base || !(d.force > 0)) return 1;
  return clamp(d.force / (base * extra), 1, KICK_RULES.speedScale.max);
}
/**
 * How fast a kick may throw a whole body at force ratio `k` (plan 3.1): 14 at a stand (above a blast's 10, at the Mattock
 * slug's point-blank 13.5 to 15), 18 at full speed. Every kick has it now; before, only the four with a throw of their own did
 * and the rest were held to a blast's 10.
 */
function throwCap(source: string, k: number): number {
  const own = KICK_THROW_CAP[source];
  if (own !== undefined) return own;
  const c = KICK_RULES.throwCap;
  return c.base + (c.add * (k - 1)) / (KICK_RULES.speedScale.max - 1);
}
/**
 * How fast a kick of this source and force throws a standing man of no extra weight (a trooper), m/s: the throw `spartaKick`
 * (or the leg sweep's) gives him, held to the kick's cap. The impact burst is sized by it (fx/recipes/kickBurst.ts), and a
 * kick that throws above 18 gets one whatever its move (weapons/melee/kickBurst.ts).
 */
export function kickThrowSpeed(source: string, force: number): number {
  const k = forceRatio({ source, force });
  // The sweep drifts him, no more: his feet go out from under him (`FEET_OUT`).
  const feet = feetOutOf({ source, region: 'chest', bone: B.chest });
  if (feet) return Math.hypot(feet.drift, feet.lift);
  const t = standingThrow({ source, region: 'chest', bone: B.chest });
  const w = kickScale(source);
  return Math.min(throwCap(source, k), Math.hypot(t.away * w * k, t.up * w));
}
/** A move for each kick source, for the dead-body table (`KICK_RULES.corpse.throws`): the first move with that source. */
const MOVE_OF_SOURCE = new Map<string, KickMove>();
for (const [move, source] of Object.entries(KICK_SOURCE_OF) as [KickMove, string][]) {
  if (source && !MOVE_OF_SOURCE.has(source)) MOVE_OF_SOURCE.set(source, move);
}
/** Speed (m/s) and lift a kick throws a body on the floor with (plan 3.10), or null for a kick that throws no body. */
function floorThrow(source: string): readonly [number, number] | null {
  const move = MOVE_OF_SOURCE.get(source);
  return (move && KICK_RULES.corpse.throws[move]) ?? null;
}
/** Kicks that send a man in the air across the room (plan 3.13). The ground knee pops him again instead. */
const JUGGLE_SOURCES: ReadonlySet<string> = new Set([
  'kick', 'roundhouse', 'tornado', 'diveKick', 'sideKick', 'wallKick', 'kickDash', 'kickVault', 'kickBoost', 'flyingKnee', KNEE_SOLO_SOURCE,
  'kickSide', 'kickSpin', 'kickAxe', LIFT_SOURCE,
]);
/** Grounded kicks whose hit on a man in the air is the launch of owner item 14 (plan 3.14), not a juggle. */
const LAUNCH_SOURCES: ReadonlySet<string> = new Set(['kick', 'roundhouse']);
/** The ground knee pops a man up (the combo set-up). The flying knee blasts him backward instead (owner, 2026-12-05). */
const POP_SOURCES: ReadonlySet<string> = new Set(['kickKnee']);
/** The juggle's cap (plan 3.13), or a kick's own when it throws harder: the flying knee's blast. */
const juggleCap = (source: string): number => (source === 'flyingKnee' ? FLYING_KNEE.throwCap : source === 'kickSpin' ? SPINNING_BACK_KICK.throwCap : KICK_RULES.juggle.cap);
/** A body thrown by a bowl hit (plan 3.11): its speed, from the hit's force, so every screen has the same. */
function bowlSpeedOf(force: number): number {
  const b = KICK_RULES.bowl;
  return b.minSpeed + Math.max(0, force - b.forceBase) / b.forcePer;
}
/**
 * The hop's plant (plan 3.8, C4) does nothing at all to a man out of the fight: surrendered, on his knees cowering, cuffed or
 * held by the collar, or not hostile.
 */
export function hopSpares(e: Enemy): boolean {
  if (e.nonHostile || e.carried) return true;
  const s = soldierOf(e);
  return s !== undefined && (s.surrendered || s.fate === 'surrender' || s.corner === 'cower' || s.cuffed || s.collared);
}
const _juggle = new THREE.Vector3();
const _liftAt = new THREE.Vector3();
/** How fast a thrown body falls, m/s² (physics/Physics.ts `GRAVITY`). */
const BODY_GRAVITY = 19;
/** The flying knee's chest impulse goes this much along the strike and the rest straight up. */
const KNEE_IMPULSE_AWAY = 0.3;
const _kneeDir = new THREE.Vector3();
/** Where a kicked man's dying grunt comes from (his head). */
const _gruntAt = new THREE.Vector3();
const _kickThrow = new THREE.Vector3();
/** Scratch for a flying kick's kill (`kickGoreDeath`). */
const _kgDir = new THREE.Vector3();
const _kgVel = new THREE.Vector3();
const FRAME_BLUNT: ReadonlySet<string> = new Set([
  'frame_kick', 'frame_backhand', 'frame_shield_bash', 'frame_stomp', 'frame_foot', 'frame_charge', 'frame_bunker_charged',
]);
const _bluntNormal = new THREE.Vector3();
const _bluntPoint = new THREE.Vector3();
const _kgLimbV = new THREE.Vector3();
const _kgLimbs: GoreRegion[] = [];
const _kgHit: DamageInfo = { amount: 0, type: 'melee', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: '', bone: 0, region: 'chest' };
/**
 * The Bellows' two hits (weapons/bellows.ts, numbers in `BELLOWS`): its shockwave, or a body it threw landing on another,
 * which throws a body whole; and its draw, which takes a living body off its feet limp, to be carried.
 */
export const isPunt = (d: Pick<DamageInfo, 'source' | 'type'>): boolean => d.source === BELLOWS.source && d.type === BELLOWS.puntType;
export const isSeize = (d: Pick<DamageInfo, 'source' | 'type'>): boolean => d.source === BELLOWS.source && d.type === BELLOWS.seizeType;
const _puntPush = new THREE.Vector3();
/** Seconds of failing to catch itself before a fall, least and most. */
const FALL_LEAD_MIN = 0.16;
const FALL_LEAD_MAX = 0.42;
/**
 * A fall the player can see goes down on its muscles from the hit (`KnockdownOptions.stumble`): it takes its catch steps
 * physically and goes over when its weight gets past its feet, at the latest the fall's lead plus this many seconds. Only
 * within `STUMBLE_RANGE` metres, in view and at full detail, where a fall reads; anything else keeps the timer. `?stand=0`
 * puts the timer back everywhere.
 */
const STUMBLE_EXTRA = 0.35;
const STUMBLE_RANGE = 35;
/**
 * A stagger at least this strong, where a fall would be seen, is taken on the body's muscles too, and it may catch itself
 * (`KnockdownOptions.stumble.budget`, `gore/stand.ts`): it is gore's for up to `StandTuning.maxSeconds`, unable to attack,
 * and comes back standing or goes over. Weaker, refused, or with `?stand=0`, the stagger is the animation's, as before.
 */
const STAND_FROM = 0.35;
/**
 * Non-lethal blade cuts (`type: 'slash'`) against a standing physical body (`AlwaysOn` / `standFrom` / `hitLed`) carry a
 * fraction of their nominal force and balance cost so light sword/knife slashes flinch and stagger on their feet instead of
 * draining `Stand.budget` to zero on the first cut. Falls, throws, kills, blunt melee, kicks and guns keep full force.
 */
export const SLASH_STAND_FORCE = 0.35;
export const SLASH_STAND_COST = 0.35;
/** What a head hit costs a body catching its balance, as a share of its health: at `StandTuning.hitCost`, any budget. */
const HEAD_COST = 2;
/**
 * Fastest, in m/s, a body may be going and still be taken on its muscles to catch itself. A Trooper's hardest stagger from a
 * standstill is 4.05, which it catches in five steps. Shot along its patrol at 2.5 m/s it reels at 6.5, and on its muscles
 * lost its feet to that six frames later without a step, every time: that is a trip, and the rule asked for a stagger, so
 * it staggers on its animation. Under the balancer (`?balancer=1`) the cap is 11, so heavy knockbacks enter it too.
 */
const STAND_MAX_SPEED = 5;
const STAND_MAX_SPEED_BALANCER = 11;
/**
 * The same for a body its AI goes on running (stage 4a): the animation it follows goes where the AI goes, at the AI's
 * speed, so its walk is not momentum to catch. A Trooper shot along a 5.5 m/s run, reeling at 3.3 on top (8.8 m/s), kept
 * its feet 11 times in 12 over six headings (`src/gore/led.test.ts`, "at a run"); past this it staggers on its animation.
 */
const STAND_MAX_SPEED_LED = 9;
/** What full strength adds to a catch step. */
const REEL_GAIN = 1.4;
/** Sideways push toward a weak leg added to a stagger's unit direction, times what its wounds took off it: up to 39°. */
const WEAK_TURN = 0.8;
/** Share of a limb's pool gone before it starts to weaken, as `reactions.ts` reads a leg giving way; and a broken limb. */
const POOL_WEAK_FROM = 0.45;
const FRACTURED = 0.15;
/** Metres per second tipping the upper body over the feet, at no strength and at full. Less is a body that folds up. */
const TOPPLE_MIN = 1.2;
const TOPPLE_MAX = 2.2;
/** Seconds a co-op guest's copy would lie if nothing ever told it to get up: the host's body getting up is what does. */
export const REPLICA_LIE = 20;
/** Share of a body's shock left after each kind of reaction, so one burst does not fell it twice. */
const SHOCK_AFTER_STAGGER = 0.5;
/** Knocked cold by a head hit, it lies this much longer, and gets up dazed for its whole `daze`. */
const KNOCKOUT_LIE = 1.5;
/**
 * Share of the get-up clip a body with all four limbs pushes itself through on the floor first (gore's struggle, `reflex.ts`),
 * which the clip then does not have to: the mean of the two frames it pushes for, 0.24 face down and 0.3 face up.
 */
const RISE_PUSHED = 0.27;
/** Keep the hit that started a stumble until the delayed fall, even through smaller follow-ups. */
const FALL_MEMORY = 0.8;

/** How a knockdown goes over, where the default from its direction and strength will not do. */
interface Knock {
  /** Fastest the launch may throw the whole body (m/s). Left out, `RagTuning.maxBlastSpeed`. */
  maxThrow?: number;
  /** m/s on the upper body. Left out, along the hit by its strength. Null, none: it drops from the pose it is in. */
  topple?: THREE.Vector3 | null;
  /** How hard the limbs are thrown, along the knockdown's direction. Left out, by its strength. */
  impact?: number;
  /** Knocked cold by a head hit (`KnockdownOptions.knockout`), at `point`. */
  knockout?: boolean;
  point?: THREE.Vector3;
  /** Seconds it may stumble on its muscles before it goes over (`KnockdownOptions.stumble`). Needs `topple: null`. */
  stumble?: number;
  /** With `stumble`: what it has to catch itself with, 0..1. Left out, it can only fall. */
  budget?: number;
  /** On fire: seconds it rolls once down (`KnockdownOptions.roll`). */
  roll?: number;
  /** Entry ballistic impulse magnitude (N*s) applied at `point` on Frame 0 so r x J torque and muscle shock fire. */
  force?: number;
  /** Extra rotational twist & high-velocity ragdoll fling multiplier (Hyper Mag Rebarrel). */
  torque?: number;
  /** Direct full-body launch velocity (m/s, including upward lift) for a Sparta kick ragdoll throw. */
  launch?: THREE.Vector3;
  /** Seconds it lies before it tries to get up, whatever its profile says: a body the Bellows holds. */
  lie?: number;
  /** With `stumble`: the hit's flinch and hand to the wound, for the animation the body follows once taken (`KnockdownOptions.react`). */
  react?: React;
  /** With `stumble` and `budget`: its AI goes on running while gore has it on its feet (stage 4a, `KnockdownOptions.stumble.led`). */
  led?: boolean;
  /** Living KO / concussion / spine / shock posture (`KnockdownOptions.posture`). */
  posture?: KoPosture;
}
type React = NonNullable<KnockdownOptions['react']>;
const _react: React = { bone: 0, dir: new THREE.Vector3(), point: new THREE.Vector3(), flinch: 0, hold: 0, guard: 0 };
const _stumble: NonNullable<KnockdownOptions['stumble']> = { seconds: 0 };
/**
 * Char a body takes for losing all of its health to fire, and the least a death by fire leaves (`DevFlags.fire`). Less than
 * all of it, so the corpse has something left to blacken as it burns on.
 */
const FIRE_CHAR = 0.7;
const FIRE_DEATH_CHAR = 0.85;
/** Weapons light enough that a body takes a moment to die of them, on its feet. Anything harder drops it. */
const DIES_ON_FEET: ReadonlySet<DamageType> = new Set<DamageType>(['bullet', 'fire', 'shock', 'true']);
const DIES_ON_FEET_FORCE = 30;
const COLLAPSE_MIN = 0.85;
const COLLAPSE_MAX = 1.4;
/** A man who bled out on his feet takes longer about it than one who was shot dead on them. */
const BLEED_COLLAPSE_MIN = 1.6;
const BLEED_COLLAPSE_MAX = 2.6;
/** How hard a body with anatomy twitches after a death that took it all at once, and one that came as a relief. */
const SUDDEN_TWITCH = 1;
const SLOW_TWITCH = 0.45;
/** A round over this many newton-seconds throws a man off his feet: he does not go over in his own time. */
const DYING_FORCE = 130;
/** A lethal headshot drops him like a sack, and he lies still. A sudden death's twitch with `?weight=0`. */
const HEADSHOT_TWITCH = WEIGHT_PASS ? 0 : SUDDEN_TWITCH;
/**
 * The living flinch, from the share of health a hit took: `base + share * gain`, at most `max`. The animator already sizes
 * it by build (`HumanoidAnimator.flinch`), so mass is not counted again here. As it was before, with `?mass=0`, an SMG round
 * rocked a Trooper's chest 0.26 rad and the springs under it rang past rest by a seventh of that. A machine (a drone, a
 * skitter) keeps the old size: its animator sizes nothing by build and its tilt spring was not made to settle, so the
 * smaller one would only be a smaller reaction.
 */
const FLINCH = MASS_PASS ? { base: 0.2, gain: 2.2, max: 1.4 } : { base: 0.35, gain: 3, max: 1.6 };
const MACHINE_FLINCH = { base: 0.35, gain: 3, max: 1.6 };
/**
 * The gore update's R1 (`DevFlags.flinch`, `?flinch=0`): a round's flinch is sized by its weapon as well, and has a floor, so
 * the share of health it took can no longer shrink it to nothing (an SMG round on a Brute was 0.41, a 3 degree nod). The floor
 * is by how hard the weapon pushes, in newton-seconds: under `lightUnder` a light pistol, from `heavyFrom` a hand cannon or
 * better, between them every SMG and rifle; a shell's pellets land together, so each has a small one. On top of the floor's
 * rule the push adds `perForce` per newton-second. Fire, shock, bleeding and being run into keep the old size: they are not
 * rounds, and the first two land thirty times a second.
 */
export const FLINCH_FLOOR = { light: 0.9, mid: 1.05, heavy: 1.3, pellet: 0.5, lightUnder: 10, heavyFrom: 30, perForce: 0.005, max: 1.7 };
const ROUNDS: ReadonlySet<DamageType> = new Set<DamageType>(['bullet', 'pellet', 'melee', 'slash', 'explosive']);
export const flinchSize = (share: number, machine = false, force = 0, type?: DamageType): number => {
  const f = machine ? MACHINE_FLINCH : FLINCH;
  const size = clamp(f.base + share * f.gain, f.base, f.max);
  if (machine || !DevFlags.flinch || type === undefined || !ROUNDS.has(type)) return size;
  const k = FLINCH_FLOOR;
  const floor = type === 'pellet' ? k.pellet : force < k.lightUnder ? k.light : force < k.heavyFrom ? k.mid : k.heavy;
  return Math.min(k.max, Math.max(floor, size + force * k.perForce));
};
/**
 * Most of its stagger and knockback a body keeps when it dies, in m/s. The living shed both within a second; a corpse
 * slides on with whatever it is given. Kept whole, a stagger from the round before made an SMG kill at 8 m land twice as
 * far, and the pellets of one shot added up to 10 m/s (that part is `unmoved` now). At 0.6, above
 * `MuscleTuning.stumbleOnward`, a body killed mid-stagger still stumbles on the way it was going, and an SMG kill at 8 m
 * lands about 0.3 m further than with none (`lab.md`).
 */
const DEATH_CARRY = 0.6;

/**
 * The gore update's R2 (`DevFlags.clutch`, `?clutch=0`). A plain flinch sends a hand to the wound too (arms up for a blast or
 * a head hit), where only a stagger did: for a hit that took at least `share` of the body's health, `delay` seconds after
 * it, held `seconds` plus `perShare` per share of health, and not again for `gap` seconds, or an SMG would restart it with
 * every round. And a body carries itself hurt: bent over and lower from `hurtFrom` of its health down to `hurtFull`, limping
 * on a leg by what its wounds have taken off it. Only for a body that feels (`ReactionProfile.pain`); the limp is for any.
 *
 * The limp follows pool damage even when rounds leave only local wounds. It starts at `limpFrom` and is full at
 * `limpFull`. Actual weakness (giving way, balance, ragdoll support) still starts at `POOL_WEAK_FROM` (0.45).
 * With `?wear=0` the limp is by weakness alone.
 */
export const CLUTCH = { share: 0.06, delay: 0.2, seconds: 1.1, perShare: 2, most: 2.2, gap: 1.1, guard: 0.45, hurtFrom: 0.5, hurtFull: 0.25, limpFrom: 0.1, limpFull: 0.9 };

/** How lame a leg looks, 0..1, by the most spent pool. The moving catch also
 * reads a separate foot wound on jointed rigs. The ordinary limp stays the same. */
export function legLooks(e: Pick<Enemy, 'limbHp' | 'maxHealth' | 'def'> & Partial<Pick<Enemy, 'char'>>, upper: GoreRegion, lower: GoreRegion, foot?: GoreRegion): number {
  if (!DevFlags.wear) return 0;
  let spent = 0;
  const upperLeft = e.limbHp.get(upper);
  if (upperLeft !== undefined && Number.isFinite(upperLeft)) spent = Math.max(spent, 1 - upperLeft / wholePool(e, upper));
  const lowerLeft = e.limbHp.get(lower);
  if (lowerLeft !== undefined && Number.isFinite(lowerLeft)) spent = Math.max(spent, 1 - lowerLeft / wholePool(e, lower));
  if (foot) {
    const sole = e.limbHp.get(foot);
    if (sole !== undefined && Number.isFinite(sole)) spent = Math.max(spent, 1 - sole / wholePool(e, foot));
  }
  return smoothstep(CLUTCH.limpFrom, CLUTCH.limpFull, spent);
}

/**
 * The gore update's R3 (`DevFlags.sway`, `?sway=0`): the struck part goes onto physics (`characters/animation/sway.ts`) for
 * the nearest bodies: at most `max` at once, within `range` metres, in view and at full detail. Everyone else keeps the
 * flinch on its springs. A leg hit loosens the upper body by `legShare` of its size: the knee gives, and what is above it sways.
 */
export const SWAY = { max: 8, range: 25, legShare: 0.5 };

/** How hard each damage type works a limb pool, on top of the weapon's severMult. */
const SEVER_FACTOR: Record<DamageType, number> = {
  bullet: 1, pellet: 1.2, explosive: 0.7, melee: 0.8, slash: 2.4, fire: 0, shock: 0, crush: 1, true: 0,
};

/**
 * Wear you can see (the gore update's W1, `characters/anatomy/wear.ts`): what the body is shown of its pools. None of it is
 * read back, so it changes nothing a hit does. One hit moves a region's wear by at most `step`, so a limb taken off whole
 * by one blow does not arrive flayed; the trunk, which has no pool, wears by `trunk` of the share of health a hit on it took,
 * to `trunkMost`, short of bare: it is the limbs and the head that come off.
 */
export const WearTuning = { step: 0.5, headStep: 0.22, headMost: 0.65, trunk: 0.55, trunkMost: 0.7 };

/** A region's pool when whole, as `EnemyManager` fills it. */
function wholePool(e: Pick<Enemy, 'maxHealth' | 'def'> & Partial<Pick<Enemy, 'char'>>, region: GoreRegion): number {
  if (region === 'head') return e.def.headPoolFixed ? e.def.headPool : e.maxHealth * e.def.headPool;
  return e.maxHealth * e.def.limbFrac * limbPoolSize(e, region);
}

/** Damage types that ignore where they land. */
const AREA_TYPES: ReadonlySet<DamageType> = new Set<DamageType>(['explosive', 'fire', 'shock', 'crush', 'true']);

/** Limbs that can come off, for blasts that have no struck region. */
const BLAST_LIMBS: readonly GoreRegion[] = ['armL', 'armR', 'legL', 'legR', 'forearmL', 'forearmR', 'shinL', 'shinR'];
const BLAST_ARMS: readonly GoreRegion[] = ['armL', 'armR', 'forearmL', 'forearmR'];
const BLAST_LEGS: readonly GoreRegion[] = ['legL', 'legR', 'shinL', 'shinR'];
/** How far round the body a second opening goes, for a blast that opened it up. */
const FLESH_TURN = 1.1;

const REGION_BONE: Record<GoreRegion, number> = {
  head: B.head, chest: B.chest, abdomen: B.spine,
  armL: B.upperArmL, forearmL: B.foreArmL, armR: B.upperArmR, forearmR: B.foreArmR,
  legL: B.thighL, shinL: B.shinL, legR: B.thighR, shinR: B.shinR,
  handL: B.handL, handR: B.handR, footL: B.footL, footR: B.footR,
};

const END_PARENT: Partial<Record<GoreRegion, GoreRegion>> = { handL: 'forearmL', handR: 'forearmR', footL: 'shinL', footR: 'shinR' };
const WHOLE_LIMB: Partial<Record<GoreRegion, GoreRegion>> = { forearmL: 'armL', forearmR: 'armR', shinL: 'legL', shinR: 'legR', handL: 'armL', handR: 'armR', footL: 'legL', footR: 'legR' };

/** Default severity threshold. Rifle and shotgun profiles also use the weapon and pellet count. */
const HEAD_BURST_DAMAGE = 40;
/** Sources that qualify for a severe head hit, regardless of falloff or AP scaling. */
const HEAD_BURSTERS: ReadonlySet<string> = new Set([
  'autocannon', 'sabot', 'awl', 'furrow', 'ultramag', 'stakegun', 'piledriver', 'lance', 'gaff', 'gimlet', 'flail', 'stomp', 'execute_stomp',
]);
const isStompSource = (source: string | undefined): boolean => source === 'stomp' || source === 'execute_stomp';
const JUDGE_BURST_RANGE = 8;

/** A severe projectile hit can still leave an attached, wounded head. Preserve scripted and melee outcomes. */
export function headOutcome(round: number, heavy: boolean, enemy: string, roll = Math.random(), type: DamageType = 'bullet',
  impact?: HeadImpact, pellets = 0): HeadOutcome {
  if (!heavy && round < HEAD_BURST_DAMAGE && !(impact && type === 'bullet')) return 'hole';
  const fitted = Object.hasOwn(STUMP_FITS, enemy);
  if (type === 'bullet' || type === 'pellet') return roundTrauma(type, heavy, round, fitted, roll, impact, pellets);
  return fitted && roll < 0.5 ? 'partial' : 'burst';
}
/**
 * Co-op kill prediction (`sureKill`). A guest drops a body for dead when its hit is over what the body has left by this
 * share of its whole health (and at least `SURE_MARGIN_MIN`), and plays the whole death itself when the hit is this many
 * times what is left with this share of its whole health to spare.
 */
export const SURE_MARGIN = 0.15, SURE_MARGIN_MIN = 6, SURE_KILL_TIMES = 3, SURE_KILL_OVER = 0.5;
/** The force of a round that drops a body for dead at full strength; a light one still drops it at `FELL_MIN`. */
const FELL_FORCE = 60, FELL_MIN = 0.35;
const RESULT_RING = 16;
/** Seconds between cries of pain. Under an SMG every hit would otherwise be one. */
const PAIN_GAP = 0.7;
const BOSS_PAIN_GAP = 6;
/** A tank the player did not set off, as a share of a full blast. */
export const STRAY_TANK_DAMAGE = 0.17;
/** The Piledriver shreds armour: a plate takes its rounds at this many times their worth. */
export const PILEDRIVER_SHRED = 2;
/** A light round wears a plate by this share of its own damage: an SMG round takes about half of a trooper's helmet. */
export const LIGHT_WEAR = 0.5;

/** A gun's own class, else light under HEAVY_ROUND damage and heavy at or over it (melee, call-in guns, the sentry). */
export function classOf(source: string, round: number): ArmourClass {
  const def = Object.hasOwn(WEAPONS, source) ? WEAPONS[source as WeaponId] : null;
  return def?.armour ?? (round >= HEAVY_ROUND ? 'heavy' : 'light');
}

const _armourResult = { wear: 0, through: 0 };
const _projected = { point: new THREE.Vector3(), normal: new THREE.Vector3() };

/** The round that reached the body, before region bonuses. The weapon and hit event retain the original round. */
export interface PlateTransfer {
  plate: number;
  broke: boolean;
  share: number;
}

function fleshHit(d: DamageInfo, transfer?: PlateTransfer): DamageInfo {
  return transfer && transfer.share < 1 ? { ...d, amount: d.amount * transfer.share } : d;
}

function cutsMetal(d: DamageInfo): boolean {
  return (d.type === 'bullet' || d.type === 'pellet') && !isBlunt(d.load) && !d.vaporize;
}

/**
 * One round on one plate. `round` is the round's own damage, `amount` what it would do where it struck. Light is stopped
 * and wears the plate by half the round; medium is stopped but wrecks the plate; heavy wears it by the round (twice for
 * a shredder) and half of what it would have done gets through either way. An ammo mod (`load`, AMMO) overrides the class:
 * AP wears it as heavy and gets `AMMO.ap.plate` through, HP is stopped and barely marks it.
 */
export function armourHit(
  cls: ArmourClass, plateHp: number, round: number, amount: number, shred = 1, load?: AmmoLoad,
  out: { wear: number; through: number } = { wear: 0, through: 0 },
): { wear: number; through: number } {
  if (load === 'ap' || load === 'api') {
    out.wear = round * shred;
    out.through = amount * AMMO.ap.plate;
  } else if (load === 'flechette') {
    out.wear = round * shred;
    out.through = amount * AMMO.flechette.plate;
  } else if (load === 'hp') {
    out.wear = round * AMMO.hp.wear;
    out.through = 0;
  } else if (cls === 'medium') {
    out.wear = plateHp;
    out.through = 0;
  } else if (cls === 'light') {
    out.wear = round * LIGHT_WEAR;
    out.through = 0;
  } else {
    out.wear = round * shred;
    out.through = amount * 0.5;
  }
  return out;
}

/** What of a hit gets through a bomb suit to the man in it. Blades, fire and boots are not what it is for. */
export const suitShare = (suit: BlastSuit, d: Pick<DamageInfo, 'type'>): number =>
  d.type === 'explosive' ? suit.blast : d.type === 'bullet' || d.type === 'pellet' ? suit.rounds : 1;
/** What is left of a blast's shove on a man whose suit is holding. */
const SUIT_SHOVE = 0.12;
/** The share of a blast's shove his body takes on live muscles: next to none while the suit would hold one more, all of it after. */
export const suitBrace = (e: Enemy, now: number): number => {
  const suit = e.def.suit;
  return suit && Math.max(0, e.rocked - (now - e.rockedAt) / suit.forgets) + 1 < suit.rocks ? SUIT_SHOVE : 1;
};
/** How hard it rocks him on his feet, of a stagger's 0 to 1. */
const SUIT_ROCK = 0.34;

/**
 * One round on a wall (`PlateSpec.tough`: the Gun-Shield Brute's). Light wears it by half the round as any plate; a medium
 * round only wears it, where it would wreck a breastplate; a heavy or armour-piercing one goes through with a third of its worth.
 */
export function wallHit(
  cls: ArmourClass, round: number, amount: number, shred = 1, load?: AmmoLoad,
  out: { wear: number; through: number } = { wear: 0, through: 0 },
): { wear: number; through: number } {
  const heavy = cls === 'heavy' || load === 'ap' || load === 'api';
  out.wear = round * (cls === 'light' && !heavy ? LIGHT_WEAR : 1) * shred;
  out.through = heavy ? amount * 0.35 : 0;
  return out;
}

/**
 * How likely a breaking hit is to explode a plate into flying shards instead of popping it off intact.
 * Light hits stay near `DEFAULT_SHATTER_CHANCE` (~0.45); heavy caliber, high damage, overkill, explosive,
 * and piercing hits scale up to 0.9–1.0 so big impacts reliably shatter armor apart.
 */
export function plateShatterChance(d: Pick<DamageInfo, 'amount' | 'type' | 'source' | 'armour' | 'load' | 'pierces' | 'armorPiercing'>, plateMaxHp: number, overkill = 0): number {
  if (d.type === 'explosive' || d.pierces || d.armorPiercing) return 0.95;
  const cls = d.armour ?? classOf(d.source, d.amount);
  let p = cls === 'heavy' ? 0.85 : cls === 'medium' ? 0.65 : DEFAULT_SHATTER_CHANCE;
  if (d.load === 'ap' || d.load === 'api') p += 0.18;
  if (d.amount >= HEAVY_ROUND) p += clamp((d.amount - HEAVY_ROUND) / 80, 0, 0.2);
  if (overkill > 0) p += clamp(overkill / Math.max(plateMaxHp, 1), 0, 1) * 0.25;
  return clamp(p, DEFAULT_SHATTER_CHANCE, 1);
}
/**
 * Blood a hit of `amount` leaves to bleed on: a shredder's share (gore/wounds.ts `SHREDS`: the Tacker, more with its needles),
 * else a dart's (flechette, AMMO.flechette), none for any other round.
 */
export function bleedShare(d: Pick<DamageInfo, 'load' | 'source'>): number {
  const shred = shredOf(d.source);
  if (shred) return d.load === 'needle' ? shred.needleBleed : shred.bleed;
  return isDart(d.load) ? AMMO.flechette.bleed : 0;
}
export const dartBleed = (d: Pick<DamageInfo, 'load' | 'source'>, amount: number): number => amount * bleedShare(d);
/** What of a flechette pool bleeds out over `dt`: 1 / AMMO.flechette.bleedSeconds of it a second, never under 1 hp a second, so it ends. */
export const drainDarts = (pool: number, dt: number): number => Math.min(pool, Math.max(pool / AMMO.flechette.bleedSeconds, 1) * dt);
/** Whether a round that reached flesh sets the man alight, for a roll in 0..1: API or Dragon's breath. */
export const ignites = (load: AmmoLoad | undefined, roll: number): boolean =>
  (load === 'api' && roll < AMMO.api.ignite) || (load === 'dragon' && roll < AMMO.dragon.ignite) || load === 'pyro';
export const STRAY_TANK_RADIUS = 0.8;
/** Share of a shot tank's blast that reaches the player who shot it. Too close is a mistake, not a death sentence. */
const TANK_SELF_DAMAGE = 0.35;
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
/** Which plate a hook meets: `plateFor` only asks a hit for its way. */
const _hookHit: DamageInfo = { amount: 0, type: 'melee', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: 'gaff' };
const _dying = new THREE.Vector3();
const _check = new THREE.Vector3();
const _checkTopple = new THREE.Vector3();
const _kickDir = new THREE.Vector3();
const _kickLaunch = new THREE.Vector3();
const _kickTopple = new THREE.Vector3();
const _fall = new THREE.Vector3();
const _ripVel = new THREE.Vector3();
const _splatFrom = new THREE.Vector3();
const _splatDir = new THREE.Vector3();
const _splatWall = new THREE.Vector3();
const _splatNorm = new THREE.Vector3();
const _splatRay: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _route = newCutRoute();
/** One scratch piece a plate for `armourCut`, filled from the plate's mesh as it sits (`DamageModel.cutArmour`). */
const _pieces: ({ bone: number; matrixWorld: THREE.Matrix4; box: THREE.Box3 } | null)[] = [];
const _piecesOn: (ArmourPiece | null)[] = [];
const _lineDir = new THREE.Vector3();
const _stabFrom = new THREE.Vector3();
const _stabTo = new THREE.Vector3();
const _plateRay = new THREE.Raycaster();
const _plateHits: THREE.Intersection[] = [];

/** A sloped plate or an open helmet leaves empty space inside its box. Check the drawn faces from both sides. */
function confirmPlateHits(plates: readonly Plate[], mask: number, from: THREE.Vector3, to: THREE.Vector3): number {
  if (!mask) return 0;
  _plateRay.far = from.distanceTo(to);
  if (_plateRay.far < 1e-6) return 0;
  let hits = 0;
  for (let i = 0; i < plates.length; i++) {
    if (!(mask & (1 << i))) continue;
    const mesh = plates[i]!.mesh;
    _plateRay.ray.origin.copy(from);
    _plateRay.ray.direction.subVectors(to, from).normalize();
    mesh.raycast(_plateRay, _plateHits);
    if (!_plateHits.length) {
      _plateRay.ray.origin.copy(to);
      _plateRay.ray.direction.negate();
      mesh.raycast(_plateRay, _plateHits);
    }
    if (_plateHits.length) hits |= 1 << i;
    _plateHits.length = 0;
  }
  return hits;
}
const _negDir = new THREE.Vector3();
const _guestBones: number[] = [];
const _cutBones: number[] = [];

/** A katana or claymore kill that carries a slice plane, on a man (cutRoute.ts): routed. The energy blade's cut still burns him in two. */
function routesKatana(e: Enemy, d: DamageInfo): boolean {
  return d.type === 'slash' && (isKatanaSource(d.source) || isClaymoreSource(d.source)) && !d.vaporize && !d.sliceOpts && !d.flurrySlice && !e.def.machine && !e.boss
    && routesCuts(e.char.rig);
}
/** Whether a katana cut's plane touches the plate where it sits (no rim trimmed off: any touch is a meeting). */
const _meet = new THREE.Vector3();
function bladeMeets(plate: Plate, d: DamageInfo): boolean {
  const mesh = plate.mesh;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  mesh.updateWorldMatrix(true, false);
  return boxCrossed(mesh.geometry.boundingBox!, mesh.matrixWorld, d.point, _meet.copy(d.slicePlaneNormal!).normalize(), 0);
}
const UP = new THREE.Vector3(0, 1, 0);
/**
 * Dedicated knockdown timing profile used ONLY when TIAMAT's horizontal minigun melee swipe (`ally_tiamat_melee`)
 * ragdolls a Juggernaut. Never returned from `profileOf()`, so player and all other damage sources remain 100%
 * unable to ragdoll Juggernauts.
 */
const TIAMAT_JUGG_RAGDOLL_PROFILE: ReactionProfile = {
  stagger: 1.0, fall: 2.0, thrown: 1.0, reel: 0.9, trip: 0, lie: [1.1, 1.55], rise: 1.35, pain: 0.75, daze: 0.5, cooldown: 0.45,
};

const _flatInfo = { point: new THREE.Vector3() } as DamageInfo;
const _knock: Knock = {};
/** The one `Knock` every caller fills, all of it each time. */
function knockAs(topple: THREE.Vector3 | null | undefined, impact: number | undefined, knockout: boolean, point: THREE.Vector3 | undefined, stumble?: number, budget?: number, roll?: number, force?: number, launch?: THREE.Vector3, torque?: number): Knock {
  _knock.topple = topple;
  _knock.impact = impact;
  _knock.knockout = knockout;
  _knock.point = point;
  _knock.stumble = stumble;
  _knock.budget = budget;
  _knock.roll = roll;
  _knock.force = force;
  _knock.launch = launch;
  _knock.torque = torque;
  _knock.lie = undefined;
  _knock.react = undefined;
  _knock.led = false;
  _knock.posture = undefined;
  _knock.maxThrow = undefined;
  return _knock;
}

const _seizeZone: ZoneHit = { zone: 'lung', side: 0, behind: false, glancing: false };

/** True when a direct torso/neck hit clips the spinal column (works outside Outpost mode too). */
function isSpineHit(e: Enemy, d: DamageInfo, region: GoreRegion): boolean {
  const bone = d.bone;
  if (bone === undefined) return false;
  if (bone !== B.neck && bone !== B.chest && bone !== B.spine && bone !== B.hips) return false;
  return resolveZone(e.char.bones[bone], bone, region, d.point, d.dir, e.char.rig.height / 1.85, _seizeZone).zone === 'spine';
}

/** Mix a uint32 co-op reaction seed with a salt into a uniform [0, 1) float. */
function seedUnit(seed: number, salt: number): number {
  let x = (seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** The one `React` (`KnockdownOptions.react`), filled for the hit being handled. */
function reactOf(bone: number, d: DamageInfo, blocked: boolean, flinch: number, hold: number, guard: number, burst: boolean, delay = 0): React {
  _react.burst = burst;
  _react.bone = bone;
  _react.dir.copy(d.dir);
  _react.point.copy(d.point);
  _react.kind = blocked ? 'plate' : d.type;
  _react.lateral = d.surface?.part === -1 ? d.surface.point.x : undefined;
  _react.flinch = flinch;
  _react.hold = hold;
  _react.delay = delay;
  _react.guard = guard;
  return _react;
}

const _strength: LimbStrength = { legL: 1, legR: 1, armL: 1, armR: 1, trunk: 1, neck: 1 };
const _turn = new THREE.Vector3();

/** What is left of a limb's pool, as strength: whole until `POOL_WEAK_FROM` of it is gone, nothing when all of it is. */
function poolStrength(e: Pick<Enemy, 'limbHp' | 'maxHealth' | 'def'> & Partial<Pick<Enemy, 'char'>>, region: GoreRegion): number {
  const left = e.limbHp.get(region);
  if (left === undefined) return 1;
  const whole = e.maxHealth * e.def.limbFrac * limbPoolSize(e, region);
  return 1 - smoothstep(POOL_WEAK_FROM, 1, 1 - left / whole);
}

/**
 * Stage 8, the Crucible's rule: what the limb pools leave each limb, the weaker of its two pools, and a broken one
 * `FRACTURED`. Trunk and neck have no pools of their own. Exported for its test.
 */
export function poolStrengths(e: Pick<Enemy, 'limbHp' | 'maxHealth' | 'def' | 'char'>, out: LimbStrength): LimbStrength {
  const c = e.char;
  const limb = (upper: GoreRegion, lower: GoreRegion, a: number, b: number) =>
    c.isFractured(a) || c.isFractured(b) ? FRACTURED : Math.min(poolStrength(e, upper), poolStrength(e, lower));
  out.legL = limb('legL', 'shinL', B.thighL, B.shinL);
  out.legR = limb('legR', 'shinR', B.thighR, B.shinR);
  out.armL = limb('armL', 'forearmL', B.upperArmL, B.foreArmL);
  out.armR = limb('armR', 'forearmR', B.upperArmR, B.foreArmR);
  out.trunk = out.neck = 1;
  return out;
}

/**
 * How fast a body was really going when it died: its stride, the reel it was in and the knockback it was taking, and in the
 * air, how fast it was falling. Movement steps by all three on the ground, so a body killed mid-stagger keeps going the way
 * it was, up to `DEATH_CARRY`. What hits at world time `now` added, it has not stepped with yet, and does not keep. In the
 * air only the stride moves it. With `?weight=0`, the stride alone, as before the weight pass.
 */
export function deathVelocity(e: Enemy, out: THREE.Vector3, now = Number.NaN): THREE.Vector3 {
  if (!WEIGHT_PASS) return out.copy(e.velocity);
  out.set(e.velocity.x, e.airborne ? e.verticalSpeed : e.velocity.y, e.velocity.z);
  if (e.airborne) return out;
  let x = e.reel.x + e.push.x;
  let z = e.reel.z + e.push.z;
  if (e.unmovedAt === now) {
    const ux = x - e.unmoved.x;
    const uz = z - e.unmoved.z;
    // A knockdown or a trip since may have cleared or turned it: then nothing it stepped with is left.
    if (ux * x + uz * z > 0) {
      x = ux;
      z = uz;
    } else x = z = 0;
  }
  const k = Math.min(1, DEATH_CARRY / Math.max(Math.hypot(x, z), 1e-6));
  out.x += x * k;
  out.z += z * k;
  return out;
}

/**
 * Both arms and both legs there to push itself up with, none of them broken at the shoulder, elbow, hip or knee: what gore's
 * struggle asks (`Reflex.canPush`), or a body that gathers for the whole clip would play it in the pushed one's time.
 */
function pushesUp(e: Enemy): boolean {
  const s = e.char.severed;
  if (s.has('armL') || s.has('armR') || s.has('forearmL') || s.has('forearmR') || s.has('legL') || s.has('legR') || s.has('shinL') || s.has('shinR') || s.has('handL') || s.has('handR') || s.has('footL') || s.has('footR')) return false;
  const c = e.char;
  return !c.isFractured(B.upperArmL) && !c.isFractured(B.foreArmL) && !c.isFractured(B.upperArmR) && !c.isFractured(B.foreArmR)
    && !c.isFractured(B.thighL) && !c.isFractured(B.shinL) && !c.isFractured(B.thighR) && !c.isFractured(B.shinR);
}

/** Reel or knockback a hit adds at world time `now`, which the body has not stepped with until its next frame. */
function unmoved(e: Enemy, now: number, x: number, z: number): void {
  if (e.unmovedAt !== now) {
    e.unmovedAt = now;
    e.unmoved.set(0, 0, 0);
  }
  e.unmoved.x += x;
  e.unmoved.z += z;
}

function newResult(): DamageResult {
  return { dealt: 0, killed: false, headshot: false, severed: [], blocked: false };
}

/** What stopped a hit short of the body, if anything did. */
export type HitStop = 'none' | 'plate' | 'shield' | 'ward' | 'entrance';

/**
 * What the model found a hit did, beyond its `DamageResult`. On the machine that decides (solo, or a co-op host) it is
 * written by every `apply` (`DamageModel.found`) and sent to the other screens; there it comes back in as what a hit they
 * did not decide is shown by (`DamageModel.show`). Everything a screen needs to draw the same hit and nothing it could work
 * out for itself.
 */
export interface HitFacts {
  transfer?: PlateTransfer;
  /** Guest only. The separate cut that arrived with this hit, made after its wound and before its reaction. */
  shownCut?: GoreRegion;
  /** Health the hit took, after every multiplier and whatever armour let through: the wound's severity and the reaction's size. For a stopped round, what it would have taken. */
  amount: number;
  stop: HitStop;
  armour: ArmourOutcome | undefined;
  /** The plate it met, as an index into the body's plates, or -1; and whether that broke it. */
  plate: number;
  broke: boolean;
  headshot: boolean;
  /** What the body did about it (reactions.ts), after wounds and blasts had their say. */
  level: ReactionLevel;
  strength: number;
  knockout: boolean;
  tripped: boolean;
  /** What a blast's ring rolled for this body, or null. */
  blast: BlastOutcome | null;
}

export function newFacts(): HitFacts {
  return { amount: 0, stop: 'none', armour: undefined, plate: -1, broke: false, headshot: false, level: 'flinch', strength: 0, knockout: false, tripped: false, blast: null };
}

function copyFacts(to: HitFacts, from: HitFacts): HitFacts {
  to.transfer = from.transfer;
  to.amount = from.amount;
  to.stop = from.stop;
  to.armour = from.armour;
  to.plate = from.plate;
  to.broke = from.broke;
  to.headshot = from.headshot;
  to.level = from.level;
  to.strength = from.strength;
  to.knockout = from.knockout;
  to.tripped = from.tripped;
  to.blast = from.blast;
  return to;
}

/** What the deciding machine found about a kill that the others cannot work out: see `DamageModel.killShown`. */
export interface KillFacts {
  /** A lethal hit is shown from the kill alone, ahead of its hit event. */
  transfer?: PlateTransfer;
  /** Guest only. The separate cut that arrived with this hit, made after its wound and before its death. */
  shownCut?: GoreRegion;
  /** Health the killing hit took, for the wound it leaves on the way (0: it left none). Left out, none. */
  wound?: number;
  blast: BlastOutcome | null;
  /** It was frozen: it shatters. */
  shatter: boolean;
  /** A severe head hit eligible for a burst. */
  heavyHead: boolean;
  /** The host's rolled headshot outcome ('hole' | 'partial' | 'burst' | 'off'), synced so guests never diverge. */
  headOutcome?: HeadOutcome;
  /** What a flying kick's kill tore off him (weapons/melee/kickGore.ts `packKickGore`): 0 or left out, none. */
  kickGore?: number;
  /**
   * This machine's own guess at a death it plays ahead of the host's word (`guessKill`), not the host's finding. A guess
   * routes a katana's killing cut itself (`routeKatana`); the host's word has its cuts already as `sever` events.
   */
  guess?: boolean;
}

/** A level that puts the body on the floor. */
export const floors = (level: ReactionLevel): boolean => level === 'fall' || level === 'felled' || level === 'thrown';

/** Whether a man still wears any plate (a guest's copy shows only the ones the host has not lost). */
function wearsPlate(e: Enemy): boolean {
  for (let i = 0; i < e.plates.length; i++) if (e.plates[i]!.mesh.visible) return true;
  return false;
}

export class DamageModel {
  private readonly results: DamageResult[] = Array.from({ length: RESULT_RING }, newResult);
  private head = 0;
  private readonly blastBody: BlastBody = { health: 0, maxHealth: 0, machine: false, fireproof: false };
  private readonly blastRoll: BlastRoll = { outcome: 'thrown', amount: 0, fatal: false };
  /** A guest is showing a death (`killShown`): nothing is cut on the way. */
  private dying = false;
  /** A guest is showing a cut its own player's shot made (`severShown`). */
  private mine = false;
  /** What has come up so far in the blast `seenIn`, so that one crowd does not all go the same way. */
  private readonly seen = new Uint8Array(OUTCOME_COUNT);
  private seenIn = -1;
  /** Pellets of the blast on this frame that have met each plate, so a blast's pellets are counted together. */
  private readonly volley = new Map<Plate, number>();
  private volleyAt = -1;
  /** Pellets of this frame's blast on the head the last hit struck, counting it. 0 for anything else. */
  private headVolley = 0;
  /** Head wear already added this frame per enemy, capped at `WearTuning.headStep`. */
  private readonly headWorn = new Map<Enemy, number>();
  private headWornAt = -1;
  /** Limbs the blast `seenIn` has taken so far. */
  private cuts = 0;
  private readonly seam: DamageInfo = { amount: 0, type: 'explosive', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: '' };
  /**
   * False while a hit is only being shown (a co-op guest: `predict`, `show`, `severShown`, `killShown`): nothing the host
   * owns is touched then, no health, armour, limb pool, status or death, and nothing is cut or killed that the host has not
   * said. Everything that is seen and heard runs the same lines either way, which is what keeps the screens from drifting.
   */
  private facts = true;
  /**
   * Co-op guest: start a death this machine is sure of on the frame of the shot (net/world/hits.ts sets it from the player's
   * setting). Off, the body waits for the host's word as before, and `DamageResult.sure` is never set.
   */
  predictKills = false;
  /** The deciding machine's findings about the hit being shown, or null when this machine works them out (`apply`, `predict`). */
  private told: HitFacts | null = null;
  /** As `told`, for a death being shown. */
  private toldKill: KillFacts | null = null;
  /** What the last `apply` or `predict` found: read at once, before the next hit. */
  readonly found: HitFacts = newFacts();
  /** `found` as it stood when a tank went up inside a hit, one per blast in progress (`blowTank`). */
  private readonly foundKept: HitFacts[] = [newFacts(), newFacts(), newFacts(), newFacts()];
  private blowing = 0;
  /** What the last kill decided here found (`KillFacts`). */
  readonly foundKill: KillFacts = { blast: null, shatter: false, heavyHead: false, wound: 0 };
  /**
   * Co-op: the eye of whoever fired, when that is not the local player (the host applying a guest's claim, a guest shown a
   * teammate's hit). Null for the local player's own. Gore's choices by range go by it (`DamageInfo.from`).
   */
  shooter: THREE.Vector3 | null = null;

  /** RNG used for host-authoritative shield pierce probability rolls (Bodkin). Injectable with mulberry32 in tests. */
  shieldRng: () => number = Math.random;

  /** Men kicked into a wall and stuck there (plan 3.12): ticked by `EnemyManager.update`, on every screen. */
  readonly walls: WallHolds;
  /** Bodies a flying kick killed, in flight: their blood trail, and the wall that gibs them (kickKills.ts). Every screen. */
  readonly kickKills: KickKills;

  constructor(private readonly w: AiWorld, private readonly m: EnemyManager) {
    this.walls = new WallHolds(w.ctx);
    this.kickKills = new KickKills(w.ctx);
  }

  /**
   * What this body's wounds leave each limb (`LimbStrength`), for gore: a man's from his wounds (`Injuries.strength`), anything
   * else's from its limb pools, and a broken limb `FRACTURED` either way. One shared object, filled each call.
   */
  strengthOf(e: Enemy): LimbStrength {
    if (!STRENGTH_PASS) {
      _strength.legL = _strength.legR = _strength.armL = _strength.armR = _strength.trunk = _strength.neck = 1;
      return _strength;
    }
    const body = this.m.outpost?.wounds.bodyOf(e);
    if (!body) return poolStrengths(e, _strength);
    body.strength(this.w.now, _strength);
    const c = e.char;
    if (c.isFractured(B.thighL) || c.isFractured(B.shinL)) _strength.legL = Math.min(_strength.legL, FRACTURED);
    if (c.isFractured(B.thighR) || c.isFractured(B.shinR)) _strength.legR = Math.min(_strength.legR, FRACTURED);
    if (c.isFractured(B.upperArmL) || c.isFractured(B.foreArmL)) _strength.armL = Math.min(_strength.armL, FRACTURED);
    if (c.isFractured(B.upperArmR) || c.isFractured(B.foreArmR)) _strength.armR = Math.min(_strength.armR, FRACTURED);
    return _strength;
  }

  /** What can break this body. A husk on the Outpost is still a husk. */
  private rules(e: Enemy): FactionRules {
    return this.m.outpost?.wounds.bodyOf(e) ? FACTIONS[ACTIVE.def.faction] : FACTIONS.swarm;
  }

  private result(): DamageResult {
    const r = this.results[this.head]!;
    this.head = (this.head + 1) % RESULT_RING;
    r.dealt = 0;
    r.killed = r.headshot = r.blocked = false;
    r.armour = undefined;
    r.helmet = r.headStun = undefined;
    r.killSoon = r.doomed = undefined;
    r.sure = undefined;
    r.cut = undefined;
    r.severed.length = 0;
    return r;
  }

  apply(e: Enemy, d: DamageInfo): DamageResult {
    return this.run(e, d);
  }

  /**
   * Co-op guest: the local player's own hit on a copy of the host's enemy, shown at once. The same lines as `apply` with the
   * facts left alone: the wound at its real size, blood, plate wear, the flinch, stagger or fall, the voice. No health,
   * armour or limb comes off and nothing dies: those are the host's, and its answer corrects what this guessed wrong.
   * `killSoon` on the result is the guess that the host will call it a kill.
   */
  predict(e: Enemy, d: DamageInfo): DamageResult {
    this.facts = false;
    try {
      return this.run(e, d);
    } finally {
      this.facts = true;
    }
  }

  /** Co-op guest: a hit the host decided (a teammate's, the host's own, the world's), shown from its findings. */
  show(e: Enemy, d: DamageInfo, told: HitFacts): DamageResult {
    this.facts = false;
    this.told = told;
    try {
      return this.run(e, d);
    } finally {
      this.facts = true;
      this.told = null;
    }
  }

  /**
   * Co-op guest: what the host's body did about a hit this machine has already drawn (its own, guessed otherwise): the
   * reaction alone, and what a blast's ring did that only the host could roll. No second wound.
   */
  reactShown(e: Enemy, d: DamageInfo, told: HitFacts, reaction = true): void {
    if (!e.alive) return;
    this.facts = false;
    this.told = told;
    try {
      let region: GoreRegion = d.region ?? 'chest';
      if (!isLimbRound(d) || !usesJointLimbPools(e)) region = END_PARENT[region] ?? region;
      if (e.def.wholeLimbs) region = WHOLE_LIMB[region] ?? region;
      const blast = this.blastTold(told);
      if (blast) this.blastShown(e, d, blast);
      if (reaction) this.react(e, d, region, told.amount, this.result(), blast !== null && !OUTCOMES[blast.outcome].stands);
    } finally {
      this.facts = true;
      this.told = null;
    }
  }

  private run(e: Enemy, d: DamageInfo): DamageResult {
    const res = this.result();
    if (!e.alive) return res;
    // The hop's plant on a man out of the fight: nothing at all, not his health, his fate or his cuffs (plan 3.8, C4).
    if (d.source === HOP_SOURCE && hopSpares(e)) return res;
    if (this.facts) this.w.ctx.bulletCam?.beforeHit(e, d);
    // A swordsman's blade is asked first: what it stops leaves no mark on him (enemies/bladework.ts).
    d.from = this.shooter ?? undefined;
    const met = this.facts && e.blade ? e.blade.meet(d) : null;
    if (!met || met === 'open') markKitImpact(this.w.ctx.render?.decals, e.char.bones, e.char.rig, d.bone, d.surface, d);
    if (e.damageFilter && !e.damageFilter(d)) return res;
    const facts = this.facts;
    const told = this.told;
    const found = this.found;
    found.amount = 0;
    found.stop = 'none';
    found.armour = undefined;
    found.plate = -1;
    found.transfer = told?.transfer;
    found.broke = found.headshot = found.knockout = found.tripped = false;
    found.level = 'flinch';
    found.strength = 0;
    found.blast = null;
    d.from = this.shooter ?? undefined;

    if (met && met !== 'open') {
      found.stop = 'plate';
      found.armour = res.armour = 'stopped';
      res.cut = met === 'cut';
      return this.blocked(e, d, res);
    }
    // Reeling or on his knees: the edge goes in between the plates, and takes one with it.
    const bare = met === 'open';
    const shears = bare && !e.blade!.kneeling;

    if (told ? told.stop === 'entrance' : e.entrance === 'boss') {
      found.stop = 'entrance';
      return this.blocked(e, d, res);
    }

    const area = AREA_TYPES.has(d.type);
    if (told ? told.stop === 'ward' : e.ward > 0 && d.type !== 'true' && d.type !== 'fire') {
      found.stop = 'ward';
      found.armour = 'stopped';
      this.hitWard(e, d, res);
      return res;
    }
    const bypassArmour = (DevFlags.fireRules && d.type === 'fire') || (!!d.nukeBand && !e.isBoss);
    const shieldRes = this.handleShield(e, d, res, told, bypassArmour);
    if (shieldRes === 'stopped') return res;
    const gaffShieldKill = shieldRes === 'gaffKill';
    this.m.debris.disturb(e, d);

    let region: GoreRegion = d.region ?? 'chest';
    if (!isLimbRound(d) || !usesJointLimbPools(e)) region = END_PARENT[region] ?? region;
    if (e.def.wholeLimbs) region = WHOLE_LIMB[region] ?? region;

    // rayKit keeps the underlying skin or plate for a real head hit. An isolated
    // visor bracket can fly off without turning a miss into a headshot.
    if (region === 'head' && (d.type === 'bullet' || d.type === 'pellet') && (told
      ? told.stop === 'plate' && told.plate < 0
      : d.surface?.part === -2 && kitMesh(e.char.bones[B.head], 'head', -2)?.name === BREAKAWAY_VISOR)) {
      if (facts || told) this.w.ctx.gore.strikeVisor?.(e.char, d);
      found.stop = 'plate';
      found.broke = true;
      found.armour = res.armour = 'broken';
      return this.blocked(e, d, res);
    }

    // A tank going up is the host's blast: a guest hears of it as the kill and the explosion.
    if (facts && e.def.tank && !e.tankBlown && this.tankStruck(e, d, region)) {
      this.blowTank(e, d);
      // The tank going up is the kill. Fall through with enough damage to finish it.
      return this.lethal(e, d, res, region, false);
    }

    const wounds = this.m.outpost?.wounds ?? null;
    const body = wounds?.bodyOf(e) ?? null;
    const placed = body ? wounds!.read(e, d, region) : null;
    const headMul = d.headshotMult ?? REGION_DAMAGE.head;
    let amount = d.amount * (area ? 1 : region === 'head' ? headMul : REGION_DAMAGE[region]);
    const kneeling = body !== null && wounds!.kneeling(e);
    if (body) amount = wounds!.priced(placed, d, amount, region, kneeling);
    // The slow burn (enemies/slowBurn.ts): the flame itself barely hurts a man; the fire it leaves on him does the work.
    if (d.type === 'fire' && FLAME_SOURCES.has(d.source) && slowBurns(e)) amount *= FIRE_CONTACT;
    // A fire coating sheds most of a flame until it gives (outpost/elite/survivalFire.ts).
    else if (d.type === 'fire' && e.burnRules && FLAME_SOURCES.has(d.source)) amount *= e.burnRules.contact;
    if (!told && !e.isBoss && bodyTypeOf(e.def.id) === 'brute' && (d.source === 'flyingKnee' || d.source === KNEE_SOLO_SOURCE) && e.maxHealth > 0) {
      // Relative to Brute's maxHealth across all rounds so full-health Brutes survive knee + first hard impact
      // with ~5–15% HP left (~9% standing, ~6.3% dashing), while Brutes already below ~85–90% HP die on impact.
      const scale = Math.min(1.06, Math.max(0.5, amount / FLYING_KNEE.damage));
      amount = e.maxHealth * FLYING_KNEE.bruteKneeShare * scale;
    }
    if (e.def.suit && d.amount < BLAST.certain) amount *= suitShare(e.def.suit, d);
    // Counted once a blast, and before his plates: whichever of them takes it, it is the suit that keeps him on his feet.
    this.suitHolds = facts && !!e.def.suit && d.type === 'explosive' && d.amount < BLAST.certain && !this.rock(e, d, amount);
    if (gaffShieldKill) amount = Math.max(amount, e.health + 1);
    res.headshot = region === 'head' && !area && (isStompSource(d.source) || placed === null || (placed.zone === 'head' && !placed.glancing));
    if (told) {
      amount = told.amount;
      res.headshot = told.headshot;
    }
    // Remember even the last plate before its debris leaves. A guest holds permanent wounds for confirmation.
    const holdOpen = !facts && !told && wearsPlate(e);

    // A plate does nothing about a fire, or about blood that is already leaving.
    const reaches = (!bypassArmour || told !== null) && (!body || d.type === 'explosive' || !area) && !kneeling;
    // A round that goes through armour takes the armour with it: the Sabot's dart deletes the piece it passes, a shaped
    // charge on the body strips every plate he wears (only the one it hit on a boss, so one rocket cannot skip his phases).
    if (reaches && (d.pierces || shears) && (told ? told.armour === 'broken' : e.armor > 0)) this.tearOff(e, region, d, res);
    let plate = !reaches || d.pierces || bare ? null : told ? e.plates[told.plate] ?? null : area ? this.blastPlate(e, d) : this.plateFor(e, region, d);
    // A katana's edge meets only a plate its cut's plane touches (gore/armourCut.ts): the neck cut goes in under the helmet.
    if (plate && !told && d.slicePlaneNormal && routesKatana(e, d) && !bladeMeets(plate, d)) plate = null;
    // A copy may lack the host's piece, or have already sent it flying on a prediction. Its stop still counts.
    if (told && plate && (plate.hp <= 0 || !plate.mesh.visible || plate.mesh.parent !== e.char.bones[plate.spec.bone])) plate = null;
    let stopped = told?.stop === 'plate';
    if (plate) {
      const plateIndex = e.plates.indexOf(plate);
      const { point: localPt, normal: localN } = this.dentPlate(e, plate, plateIndex, d);
      const shred = d.source === 'piledriver' ? PILEDRIVER_SHRED : 1;
      // What the plate loses, and what of the round gets past it.
      let wear: number;
      let through: number;
      if (told) {
        wear = told.broke ? plate.hp : 0;
        through = told.stop === 'plate' ? 0 : amount;
      } else if (e.isBoss || area) {
        // Bosses keep the soak their phases were tuned on, and a blast chips whatever plate is left. What breaks through
        // only half lands; the rest went into tearing the plate off.
        const absorbed = Math.min(plate.hp / shred, amount);
        wear = absorbed * shred;
        through = (amount - absorbed) * 0.5;
        // A blast shakes the man in the armour, whatever it does to the armour.
        if (area && e.blade) through = Math.max(through, amount * e.blade.blastThrough);
      } else if (d.source === 'flyingKnee') {
        // A 150 m/s flying knee shatters a regular trooper's chest plate on contact and drives full force into his body.
        wear = plate.hp;
        through = amount;
      } else {
        // One rule in every mode, by the class of the round (docs/proposals/armour-and-headshots-plan.md, section 2).
        const cls = this.armourClass(plate, d);
        ({ wear, through } = plate.spec.tough ? wallHit(cls, d.amount, amount, shred, d.load, _armourResult)
          : armourHit(cls, plate.hp, d.amount, amount, shred, d.load, _armourResult));
      }
      if (through > 0 && !area) {
        if (!told) found.transfer = { plate: plateIndex, broke: wear >= plate.hp, share: through / amount };
        // A guest can dent a plate immediately, but a permanent hole in metal that stays on the body waits for the ack.
        if (cutsMetal(d) && (facts || told || wear >= plate.hp)) piercePlate(plate, d.point, d.dir, d);
      }
      if (facts) e.armor = Math.max(0, e.armor - Math.min(wear, plate.hp));
      // A guest wears its own copy of the plate, as its best guess at the host's.
      plate.hp -= wear;
      const broken = told ? told.broke : plate.hp <= 0;
      if (broken) {
        this.shootOff(e, plate, d);
        // His ammunition was behind that hit (outpost/variants). The guests hear of it as the blast, and as the kill.
        if (facts && plate.spec.cookOff && this.cookOff(e, plate, d)) return this.lethal(e, d, res, region, false);
      } else {
        const full = plate.spec.hp * e.maxHealth;
        bucklePlate(plate, full, localPt);
        if (DevFlags.plateMotion && !isHelmetPlate(plate.spec) && d.type === 'bullet' && !d.source?.startsWith('execute_') && !e.scriptedNpc &&
            this.w.ctx.render?.camera?.position.distanceToSquared(d.point) <= 16 ** 2) {
          this.w.ctx.render.rockPlate?.(plate.mesh, localPt, localN, 1 - plate.hp / Math.max(1, full), !!plate.worn);
        }
      }
      if (body && facts) wounds!.onPlate(e, plate, d, region);
      res.armour = broken ? 'broken' : through <= 0 ? 'stopped' : 'through';
      // Chatter tells a helmet from a chest plate (squad chatter 2, part A): the same hit rings his bell.
      if (isHelmetPlate(plate.spec)) res.helmet = true;
      found.plate = plateIndex;
      found.broke = broken;
      found.armour = res.armour;
      stopped = through <= 0;
      if (!stopped) amount = through;
    }
    if (stopped) {
      if (region === 'head' && (facts || told)) this.w.ctx.gore.strikeVisor?.(e.char, d);
      res.blocked = true;
      res.armour ??= told?.armour;
      res.headshot = false;
      res.dealt = amount;
      found.stop = 'plate';
      found.amount = amount;
      this.react(e, d, region, amount, res);
      this.emitHit(e, d, res);
      return res;
    }
    if (res.armour) found.armour = res.armour;

    if (!told) {
      if (e.frozen > 0 && amount >= 4) amount *= 3;
      // A boss's phases are the host's to move: a guest shows the hit at its plain size.
      if (e.boss && facts) amount = e.boss.filter(e, this.w, amount, d, region);
    }

    // A blast's ring is rolled once, by whoever decides: a guest's own blast shows as a plain hit until the host says.
    const blast = told ? this.blastTold(told) : facts ? this.rolled(e, d, amount) : null;
    if (blast && !told) amount = blast.amount;

    if (facts) {
      e.health -= amount;
      // A dart's hole bleeds on (EnemyManager drains it); an incendiary round sometimes lights him. Not a boss or a machine.
      if (!e.isBoss && !e.def.machine) e.darts += dartBleed(d, amount);
      // A pyrophoric dart lights the man it kills too: he goes down alight and burns on where he lies.
      if ((e.health > 0 || d.load === 'pyro') && !e.def.fireproof && ignites(d.load, Math.random())) {
        this.ignite(e, d.load === 'dragon' ? AMMO.dragon.burn : d.load === 'pyro' ? AMMO.pyro.burn : AMMO.api.burn);
      }
    }
    // Fire chars by what it takes as well as by the clock (EnemyManager.burnLook), on every screen: a man the flamethrower
    // kills in a quarter of a second is as burnt as one who burned for four.
    if (d.type === 'fire' && DevFlags.fire && !e.def.fireproof) {
      // Where the flame touched him is where his burn starts and walks out from (the first such point is kept).
      if (d.bone !== undefined && d.source !== 'burn') e.char.setBurnOrigin?.(d.bone, d.point);
      this.char(e, e.charred + (amount / e.maxHealth) * FIRE_CHAR);
    }
    const willOutpostBleed = facts && body !== null && placed !== null && !placed.glancing && placed.zone !== 'head' && placed.zone !== 'heart';
    const willSwarmBleed = facts && !body && !e.def.machine && !e.isBoss && !isBlunt(d.load)
      && d.bone !== undefined && d.bone >= 0
      && (d.type === 'bullet' || d.type === 'pellet' || d.type === 'slash' || d.type === 'melee' || d.type === 'explosive')
      && (e.health / e.maxHealth < 0.35 || e.darts > 0 || e.bleed > 0)
      && (!isSmallArm(d) || d.bone === B.neck || e.darts > 0 || e.bleed > 0);
    // Only pellets that reached the head count towards a burst. Gore keeps the same volley across death.
    const flesh = fleshHit(d, found.transfer);
    this.headVolley = region === 'head' && !area ? this.w.ctx.gore.headPellets(e.char, flesh) : 0;
    // Before the death is picked, so a killing shot leaves its mark on the body too.
    if (this.w.ctx.gore.wound(
      e.char, flesh, blast?.outcome === 'flesh' ? 1 : amount / e.maxHealth,
      willOutpostBleed || willSwarmBleed || holdOpen ? { skipSurfaceBleed: willOutpostBleed || willSwarmBleed, holdOpen } : undefined,
    )) this.updateMaim(e);
    if (flesh.spill) d.spill = true;
    this.wearTrunk(e, region, d, amount, area);
    res.dealt = amount;
    found.amount = amount;
    found.headshot = res.headshot;
    found.blast = blast?.outcome ?? null;

    if (!facts) {
      // Health, the pools' cuts and the death are the host's. A guest keeps its own count of the pools, for how the body
      // carries itself, and guesses the kill for the shooter's ears and eyes alone.
      if (!told) {
        // Already reckoned dead by an earlier hit of this player's: this one met a corpse, as far as the shooter is told.
        if (!body && !e.isBoss && e.health - e.owed <= 0) res.doomed = true;
        else res.killSoon = body ? this.woundKills(placed, res) : this.wouldKill(e, false, region, amount);
        if (res.killSoon && this.predictKills) res.sure = this.sureKill(e, d, region, amount, res, body !== null, area);
      }
      if (blast) this.blastShown(e, d, blast);
      else if (!area && region !== 'head') this.spendLimb(e, region, d, res);
      // The head's pool is the host's to spend. What this screen shows of it is its own count, kept on the skin alone.
      else if (!area && DevFlags.wear) {
        const scale = wearScaleOf(d, 'head');
        const add = scale > 0 ? Math.min((amount / wholePool(e, 'head')) * scale, this.headWearAllowance(e)) : 0;
        if (add > 0) {
          const prev = e.char.wearOf?.('head') ?? 0;
          e.char.addWear?.('head', add, wearKindOf(d.type), WearTuning.headMost);
          this.recordHeadWear(e, Math.max(0, (e.char.wearOf?.('head') ?? prev + add) - prev));
        }
      }
      if (told?.shownCut) this.sever(e, told.shownCut, d, null);
      // Sure of the kill: it goes down limp now, in place of the flinch a living body would give (the whole death, when it is
      // beyond doubt, is the caller's to start: `predictKill`). With no room on the floor it reacts as it would have.
      if (res.sure === 'fall' && !this.fellForDead(e, d, region, amount)) res.sure = undefined;
      if (!res.sure) this.react(e, d, region, amount, res, blast !== null && !OUTCOMES[blast.outcome].stands);
      this.emitHit(e, d, res);
      return res;
    }

    const headPool = region === 'head' ? this.spendPool(e, 'head', amount, d) : Infinity;
    const spent = e.health <= 0 || headPool <= 0;
    const killed = blast?.fatal || (body ? wounds!.take(e, body, placed, d, amount, spent) : spent);
    const opensTrunk = DevFlags.torsoRules && DevFlags.gibbing && !e.def.machine && !e.isBoss && e.frozen <= 0
      && !e.shieldPinned && !gaffShieldKill
      && takesTorsoOpen(e.char, d, d.region, amount, this.w.now);
    if (killed) {
      if (opensTrunk && !(e.tankBlown || (DevFlags.explosiveDeaths && bursts(d)))) d.torso = 'blowout';
      return this.lethal(e, d, res, region, true, blast);
    }
    if (opensTrunk) this.w.ctx.gore.blowOut?.(e.char, d);

    if (
      !body && !e.def.machine && !e.isBoss && !isBlunt(d.load)
      && d.bone !== undefined && d.bone >= 0
      && (d.type === 'bullet' || d.type === 'pellet' || d.type === 'slash' || d.type === 'melee' || d.type === 'explosive')
      && (e.health / e.maxHealth < 0.35 || e.darts > 0 || e.bleed > 0)
    ) {
      const heavyWound = !isSmallArm(d) || e.char.lastWoundPromoted === true;
      const arterial = d.bone === B.neck
        || (heavyWound && e.health / e.maxHealth < 0.25 && (d.bone === B.chest || d.bone === B.thighL || d.bone === B.thighR));
      if (arterial || heavyWound || e.darts > 0 || e.bleed > 0) {
        const tight = bladeSoak(d.source);
        this.w.ctx.gore.bleedWound?.(e.char, d.bone, d.point, arterial ? 3 : 2, {
          normal: _v.copy(d.dir).negate(),
          spurtPower: arterial ? 0.68 : undefined,
          soak: tight?.soak,
          soakMost: tight?.soakMost,
        });
      }
    }

    if (blast) this.blastWound(e, d, res, blast);
    else if (area) this.blastLimb(e, d, res);
    else this.spendLimb(e, region, d, res);

    if (!e.alive) return res;
    this.react(e, d, region, amount, res, blast !== null && !OUTCOMES[blast.outcome].stands);
    this.emitHit(e, d, res);
    return res;
  }

  /** `enemy:hit`, for a hit decided or guessed here. A hit only shown (a teammate's) is not this player's news. */
  private emitHit(e: Enemy, d: DamageInfo, res: DamageResult): void {
    if (res.doomed) return;
    // At the contact on every screen, including a stopped blow. Kicks report the joint centre, punches the surface.
    if (d.type === 'melee' || (d.type === 'crush' && FRAME_BLUNT.has(d.source))) {
      _bluntNormal.copy(d.dir).negate().normalize();
      _bluntPoint.copy(d.point);
      if (isKickSource(d.source)) _bluntPoint.addScaledVector(_bluntNormal, d.region === 'head' ? 0.1 : 0.18);
      const dust = d.source === 'kickSpin' ? SPINNING_BACK_KICK.dustScale : clamp(d.force / 350, 0.26, 0.82);
      this.w.ctx.fx.dust?.(_bluntPoint, _bluntNormal, dust);
    }
    if (!this.told) this.m.emitHit(e, d, res);
  }

  /**
   * A guest's guess that the host will call this hit a kill: its health as last heard, less what the guest's own hits still
   * unanswered should take (`Enemy.owed`), will not outlast it. Never for a body with anatomy (his wounds decide that, on
   * the host), a boss, or a body the host may be about to blow up.
   */
  /**
   * A guest's guess for a man with anatomy, whose death is his wounds' to decide on the host (wounds/index.ts
   * `takePlaced`): a round that reached his brain or his heart kills him outright there, whatever his health, and nothing
   * else is known from here. The claim carries the hit in the struck bone's own axes (net/world/claims.ts), so the host
   * reads the same place on its own body that this machine read on its copy.
   */
  private woundKills(placed: ZoneHit | null, res: DamageResult): boolean {
    if (!placed || res.blocked) return false;
    return (placed.zone === 'head' && !placed.glancing) || placed.zone === 'heart';
  }

  private wouldKill(e: Enemy, anatomy: boolean, region: GoreRegion, amount: number): boolean {
    if (anatomy || e.isBoss || amount <= 0) return false;
    if (region === 'head' && (e.limbHp.get('head') ?? Infinity) - amount <= 0) return true;
    return e.health - e.owed - amount <= 0;
  }

  /**
   * A guest's own hit that it has just guessed is a kill: is this machine sure enough to start the death now? Only for a
   * body whose death is plain arithmetic on the host: no anatomy (a man's wounds decide his death), no boss, nothing that
   * dies its own way (a drone's crash, a tank that may blow, a machine), no armour, shield, ward or frost in the sum, and
   * not a blast (the host rolls its ring).
   * `fall`: what is left of it, by the host's own answers less this player's hits still in the air, is under the hit by
   * `SURE_MARGIN` of its whole health. `kill`: by three times and half its health to spare, and nothing in the death is
   * the host's to roll (a blast's ring is).
   */
  private sureKill(e: Enemy, d: DamageInfo, region: GoreRegion, amount: number, res: DamageResult, anatomy: boolean, area: boolean): DamageResult['sure'] {
    if (anatomy || e.isBoss || !profileOf(e) || e.def.tank || e.def.id === 'drone') return undefined;
    if (res.blocked || res.armour !== undefined || e.ward > 0 || e.entrance !== 'none' || e.shield || e.frozen > 0 || e.pinned) return undefined;
    // A blast's ring is the host's to roll, and the roll sets what the blast does to this body, its damage with it
    // (`rolled`): this machine's sum is not the host's. In the noisy proof every body that got up again had been dropped
    // by a rocket's blast.
    if (d.reach !== undefined && d.blastKind !== undefined) return undefined;
    const head = region === 'head' && !area;
    const rest = Math.min(e.health - e.owed, head ? e.limbHp.get('head') ?? Infinity : Infinity);
    if (!(rest > 0)) return undefined;
    const over = amount - rest;
    if (over < Math.max(SURE_MARGIN_MIN, e.maxHealth * SURE_MARGIN)) return undefined;
    // If an unopened trunk depends on earlier blows, only the host knows whether it opens with this death.
    if (DevFlags.torsoRules && DevFlags.gibbing && !e.char.torsoTrauma?.opened && isTrunkRound(d, d.region)
      && !opensTorsoOnItsOwn(d, amount) && mayOpenTorso(e.char, d, amount)) return 'fall';
    return !area && amount >= rest * SURE_KILL_TIMES && over >= e.maxHealth * SURE_KILL_OVER ? 'kill' : 'fall';
  }

  /**
   * A guest's copy drops for dead: off its feet at once and limp, by the hit that this machine is sure killed it. It is a
   * knockdown and not a corpse, because the death is still the host's word: `kill` turns it into the corpse where it lies,
   * and if the host says it lives it gets up from the floor (net/world/hits.ts, replicas.ts), as from any knockdown.
   * False when it could not go down (already down is true: it lies where it is).
   */
  private fellForDead(e: Enemy, d: DamageInfo, region: GoreRegion, amount: number): boolean {
    const profile = profileOf(e);
    if (!profile || !e.alive) return false;
    const char = e.char;
    const frac = clamp(amount / e.maxHealth, 0, 1);
    char.hitFlash(clamp(0.55 + frac * 2, 0.55, 1));
    if (d.type !== 'fire' && d.type !== 'shock') {
      e.blood = Math.min(1, e.blood + 0.08 + frac * 1.1);
      char.setBloodiness(e.blood);
    }
    if (e.downed) return true;
    const bone = d.bone ?? REGION_BONE[region] ?? 0;
    _fall.copy(d.dir).setY(0);
    if (_fall.lengthSq() < 1e-6) _fall.set(Math.sin(e.yaw), 0, Math.cos(e.yaw)).negate();
    const force = d.force || DEFAULT_FORCE[d.type];
    const strength = clamp(force / FELL_FORCE, FELL_MIN, 1);
    e.fallIn = 0;
    return this.knockDown(e, _fall.normalize(), strength, bone, profile, AREA_TYPES.has(d.type), knockAs(undefined, undefined, true, d.point));
  }

  /**
   * A guest's guess at what only the host finds about a death, for one this machine plays itself beyond doubt
   * (`sure: 'kill'`): no blast (never predicted), not frozen (never predicted), the head by the same rule the host uses.
   * Marks the round as the host would for a trunk it opens (`torso`).
   */
  guessKill(e: Enemy, d: DamageInfo, out: KillFacts): KillFacts {
    const region: GoreRegion = d.region ?? 'chest';
    out.blast = null;
    out.shatter = false;
    out.heavyHead = region === 'head' && !AREA_TYPES.has(d.type) && this.heavyHead(e, d);
    out.headOutcome = region === 'head' && !AREA_TYPES.has(d.type) && !e.def.machine
      ? this.rollHeadOutcome(e, d, out.heavyHead)
      : undefined;
    out.wound = 0;
    out.kickGore = this.kickGoreOf(e, d);
    out.guess = true;
    if (d.torso === undefined && !e.def.machine) {
      const opens = DevFlags.torsoRules
        ? !e.char.torsoTrauma?.opened && isTrunkRound(d, d.region) && opensTorsoOnItsOwn(d, d.amount)
        : blowsOut(d, e.position.distanceTo(this.w.player.position));
      if (opens) d.torso = 'blowout';
    }
    return out;
  }

  /** The ring's roll as the host made it, for a hit being shown. */
  private blastTold(told: HitFacts): BlastRoll | null {
    if (told.blast === null) return null;
    const roll = this.blastRoll;
    roll.outcome = told.blast;
    roll.amount = told.amount;
    roll.fatal = false;
    return roll;
  }

  /** What the ring did to a body that lives, as far as it shows: the limbs it took come as cuts of their own. */
  private blastShown(e: Enemy, d: DamageInfo, blast: BlastRoll): void {
    const rule = OUTCOMES[blast.outcome];
    if (blast.outcome === 'flesh') this.open(e, d);
    if (rule.stands) {
      e.char.anim.daze?.(BLAST.dazed);
      this.stagger(e, BLAST.dazed);
    }
  }

  /** This hit is a blast his bomb suit is holding: it rocks him and no more. Set per hit, read by the reaction. */
  private suitHolds = false;

  /** One more blast on a bomb suit. True when it is one too many: he goes over, and starts again from nothing. */
  private rock(e: Enemy, d: DamageInfo, amount: number): boolean {
    const suit = e.def.suit!;
    const { now } = this.w;
    e.rocked = Math.max(0, e.rocked - (now - e.rockedAt) / suit.forgets) + (d.reach !== undefined && d.reach > 0.55 ? 0.6 : 1);
    e.rockedAt = now;
    if (e.rocked < suit.rocks && amount < e.health + e.armor) return false;
    e.rocked = 0;
    return true;
  }

  /** The ring this body stood in has its say, or null for anything but a blast's splash. Bosses only take the damage. */
  private rolled(e: Enemy, d: DamageInfo, amount: number): BlastRoll | null {
    if (d.reach === undefined || d.blastKind === undefined || e.isBoss) return null;
    if (d.explosionId !== this.seenIn) {
      this.seenIn = d.explosionId ?? -1;
      this.seen.fill(0);
      this.cuts = 0;
    }
    if (e.def.suit && amount < BLAST.certain) {
      // The suit keeps him in one piece: he stands there dazed, or this was the one too many and over he goes.
      const roll = this.blastRoll;
      roll.amount = amount;
      roll.fatal = amount >= e.health;
      roll.outcome = roll.fatal || !this.suitHolds ? 'thrown' : 'dazed';
      return roll;
    }
    const body = this.blastBody;
    body.health = e.health;
    body.maxHealth = e.maxHealth;
    body.machine = e.def.machine === true;
    body.fireproof = e.def.fireproof === true;
    return rollBlast(body, d.blastKind, d.reach, amount, this.seen, this.blastRoll);
  }

  /** What the ring did to a body that lives. */
  private blastWound(e: Enemy, d: DamageInfo, res: DamageResult, blast: BlastRoll): void {
    const rule = OUTCOMES[blast.outcome];
    this.tear(e, d, res, rule);
    if (!e.alive) return;
    if (blast.outcome === 'flesh') this.open(e, d);
    if (rule.fire !== undefined) this.ignite(e, rule.fire);
    if (rule.stands) {
      e.char.anim.daze?.(BLAST.dazed);
      this.stagger(e, BLAST.dazed);
    }
  }

  /** Takes the limbs a roll asked for, skipping any already gone. */
  private tear(e: Enemy, d: DamageInfo, res: DamageResult | null, rule: OutcomeRule): void {
    if (!DevFlags.gibbing) return;
    if (rule.arms) this.takeLimbs(e, d, res, BLAST_ARMS, rule.arms);
    if (rule.legs) this.takeLimbs(e, d, res, BLAST_LEGS, rule.legs);
    if (rule.any) this.takeLimbs(e, d, res, BLAST_LIMBS, rule.any);
  }

  private takeLimbs(e: Enemy, d: DamageInfo, res: DamageResult | null, from: readonly GoreRegion[], count: number): void {
    const start = Math.floor(rand(0, from.length));
    for (let i = 0; i < from.length && count > 0 && this.cuts < BLAST.cuts; i++) {
      const region = from[(start + i) % from.length]!;
      if (!e.limbHp.has(region) || e.char.severed.has(region)) continue;
      this.sever(e, region, d, res);
      if (e.char.severed.has(region)) {
        count--;
        this.cuts++;
      }
    }
  }

  /** A second opening round the side of the first, so that it reads as a body laid open and not as one big hole. */
  private open(e: Enemy, d: DamageInfo): void {
    const seam = this.seam;
    seam.amount = d.amount;
    seam.source = d.source;
    seam.point.copy(d.point);
    seam.dir.copy(d.dir).applyAxisAngle(UP, chance(0.5) ? FLESH_TURN : -FLESH_TURN);
    this.w.ctx.gore.wound(e.char, seam, 1);
    e.blood = 1;
    e.char.setBloodiness(1);
  }

  ignite(e: Enemy, seconds: number): void {
    e.burning = Math.max(e.burning, seconds);
    this.m.outpost?.wounds.caughtFire(e);
  }

  private blocked(e: Enemy, d: DamageInfo, res: DamageResult): DamageResult {
    res.blocked = true;
    this.emitHit(e, d, res);
    return res;
  }

  private spendPool(e: Enemy, region: GoreRegion, amount: number, d: DamageInfo): number {
    const left = (e.limbHp.get(region) ?? Infinity) - amount;
    e.limbHp.set(region, left);
    this.showWear(e, region, left, d);
    return left;
  }

  private headWearAllowance(e: Enemy): number {
    const frame = this.w.ctx.time.frame ?? this.w.now;
    if (this.headWornAt !== frame) {
      this.headWornAt = frame;
      this.headWorn.clear();
    }
    return Math.max(0, WearTuning.headStep - (this.headWorn.get(e) ?? 0));
  }

  private recordHeadWear(e: Enemy, delta: number): void {
    if (delta <= 0) return;
    const frame = this.w.ctx.time.frame ?? this.w.now;
    if (this.headWornAt !== frame) {
      this.headWornAt = frame;
      this.headWorn.clear();
    }
    this.headWorn.set(e, (this.headWorn.get(e) ?? 0) + delta);
  }

  /** Wear you can see: proportional to weapon class, ramping up as a limb approaches severing (`WearTuning`). */
  private showWear(e: Enemy, region: GoreRegion, left: number, d: DamageInfo): void {
    const char = e.char;
    if (!DevFlags.wear || !char.setWear || !Number.isFinite(left)) return;
    const part = region === 'head' ? 'head' : 'limb';
    const scale = wearScaleOf(d, part);
    if (scale <= 0) return;
    const spent = clamp(1 - left / wholePool(e, region), 0, 1);
    const target = scale >= 0.99
      ? spent
      : part === 'head'
        ? spent * scale
        : Math.max(spent * scale, smoothstep(0.65, 1, spent));
    const prev = char.wearOf?.(region) ?? 0;
    if (part === 'head') {
      const next = Math.min(target, prev + this.headWearAllowance(e), WearTuning.headMost);
      if (next > prev) {
        char.setWear(region, next, wearKindOf(d.type));
        this.recordHeadWear(e, next - prev);
      }
      return;
    }
    char.setWear(region, Math.min(target, prev + WearTuning.step), wearKindOf(d.type));
  }

  /** The trunk has no pool of its own. */
  private wearTrunk(e: Enemy, region: GoreRegion, d: DamageInfo, amount: number, area: boolean): void {
    const char = e.char;
    if (!DevFlags.wear || !char.addWear || e.def.machine || !(amount > 0)) return;
    const scale = wearScaleOf(d, 'trunk');
    if (scale <= 0) return;
    const share = amount / e.maxHealth * WearTuning.trunk * scale;
    const kind = wearKindOf(d.type);
    if (area) {
      // A blast takes the whole front of him. Fire, shock and the rest of what lands everywhere are not wear.
      if (d.type !== 'explosive') return;
      char.addWear('chest', share * 0.6, kind, WearTuning.trunkMost);
      char.addWear('abdomen', share * 0.6, kind, WearTuning.trunkMost);
    } else if (region === 'chest' || region === 'abdomen') char.addWear(region, share, kind, WearTuning.trunkMost);
  }

  /** Keep the old blast and melee thresholds in units of the current pool. */
  private legacyLimbSpend(e: Enemy, region: GoreRegion, hit: number): number {
    return hit * limbPoolSize(e, region) / (LIMB_SIZE[region] ?? 1);
  }

  private spendLimb(e: Enemy, region: GoreRegion, d: DamageInfo, res: DamageResult, lethal = false): void {
    const current = e.limbHp.get(region);
    if (current === undefined || region === 'head' || e.char.severed.has(region)) return;
    const joints = usesJointLimbPools(e) && isLimbRound(d);
    const factionWear = this.rules(e).limbWear;
    const wear = joints ? Math.max(factionWear, 0.7) : factionWear;
    const raw = d.amount * (d.severMult ?? 1) * SEVER_FACTOR[d.type] * wear;
    const hit = joints ? raw : this.legacyLimbSpend(e, region, raw);
    if (hit <= 0) return;
    // A guest counts wear. The host decides what comes off or strips, including on the killing shot.
    const left = lethal && !joints ? current - hit : this.spendPool(e, region, hit, d);
    if (left > 0 || !this.facts) return;
    const char = e.char;
    const bone = d.bone;
    let cut = joints && bone !== undefined && char.rig.bones[bone]?.region === region && char.strippedLimbs
      ? limbCut(char, bone, d, hit, wholePool(e, region), this.w.ctx.time.frame ?? this.w.ctx.time.elapsed)
      : region;
    // The AUGER's round takes off the part it strikes whole, wherever on the bone it lands: never only strips it
    // (docs/proposals/auger.md 2.3). Its fragments ('pellet') keep the joint rules.
    if (cut === 'strip' && isAugerHit(d)) cut = region;
    if (cut === 'strip') {
      if (this.w.ctx.gore.stripLimb?.(char, d)) this.w.ctx.events.emit('enemy:stripped', { enemy: e, damage: d });
    } else if (cut) {
      this.sever(e, cut, d, res);
      // Choosing the joint at the far end leaves the struck segment on the body with its own pool.
      if (cut !== region && char.severed.has(cut)) e.limbHp.set(region, wholePool(e, region));
    }
  }

  /** An explosive hit with no ring to answer to, a rocket's own contact or a boss in a blast, works the limb pools. */
  private blastLimb(e: Enemy, d: DamageInfo, res: DamageResult): void {
    const rules = this.rules(e);
    if (d.type !== 'explosive' || e.def.machine || !chance(rules.blastLimb)) return;
    const region = pick(BLAST_LIMBS);
    if (e.limbHp.has(region) && !e.char.severed.has(region)) {
      const hit = d.amount * (d.severMult ?? 1) * SEVER_FACTOR.explosive * rules.limbWear;
      if (this.spendPool(e, region, this.legacyLimbSpend(e, region, hit), d) <= 0) this.sever(e, region, d, res);
    }
  }

  sever(e: Enemy, region: GoreRegion, d: DamageInfo, res: DamageResult | null): void {
    // Showing a death the host decided: the limbs it took with it came as cuts of their own, ahead of it.
    if (this.dying) return;
    const { ctx } = this.w;
    // The limb leaves at the speed the body was going, the same as the body it leaves when this is a death.
    const at = e.def.severAt?.[region] ?? region;
    const cut = ctx.gore.sever(e.char, at, d, deathVelocity(e, _dying, this.w.now));
    if (!cut) return;
    ctx.audio.play('limb_sever', { position: cut.stump, pitchJitter: 0.08 });
    if (!e.def.machine) say(e, this.w, 'vox_scream', 0.8);
    for (let i = 0; i < cut.regions.length; i++) {
      const r = cut.regions[i]!;
      e.limbHp.delete(r);
      res?.severed.push(r);
      if (i > 0 && END_PARENT[r]) continue;
      // Decided here, or the shooter's own cut on a guest. A cut a teammate made is not this player's news.
      if (this.facts || this.mine) ctx.events.emit('enemy:severed', i === 0 ? { enemy: e, region: r, damage: d, cut: at } : { enemy: e, region: r, damage: d });
    }
    this.updateMaim(e);
    if (!this.facts) return;
    this.m.outpost?.wounds.onSevered(e, region);
    e.def.onLimbLost?.(e, this.w, region);
    e.boss?.onLimbLost(e, this.w, region);
  }

  /**
   * A katana kill's cut, routed (`routeCut`): the head or limbs it takes come off by the normal cut, each told as its own
   * (`sever`: the sound, the co-op event). A guest playing its own guess of the death cuts here without telling anyone; the
   * host's own cuts reach it as `sever` events, too late for a body already dead on this screen. Returns the route.
   */
  private routeKatana(e: Enemy, d: DamageInfo, res: DamageResult | null): CutRoute {
    const route = routeCut(e.char.rig, e.char.bones, d.point, d.slicePlaneNormal!, e.char.severed, _route);
    // The armour the blade goes through bursts first, so a head or a limb leaves bare where the cut took its plate.
    this.cutArmour(e, d, route);
    if (route.decap) this.cutFor(e, 'head', d, res);
    for (const region of route.amputations) this.cutFor(e, region, d, res);
    return route;
  }

  /**
   * The plates a katana kill's cut goes through (`armourCut`) break by the plates' own break (`shootOff`): sparks, ring, the
   * plate-off sound, and the plate always bursts into its shards, thrown along the blade. Where the kill is decided the
   * mask is told (`enemy:armourCut`: the host sends it to the guests ahead of its cuts); a guest's own guess breaks its own.
   */
  private cutArmour(e: Enemy, d: DamageInfo, route: CutRoute): void {
    if (!this.collectLivePlates(e)) return;
    const mask = armourCut(e.char.rig, _piecesOn, d.point, d.slicePlaneNormal!, route);
    if (mask) this.breakCrossedPlates(e, mask, d);
  }

  private breakCrossedPlates(e: Enemy, mask: number, d: DamageInfo): void {
    const plates = e.plates;
    if (this.facts) {
      _cutBones.length = 0;
      for (let i = 0; i < plates.length; i++) if (mask & 1 << i) _cutBones.push(plates[i]!.spec.bone);
    }
    this.platesCut(e, mask, d);
    if (this.facts) this.w.ctx.events.emit('enemy:armourCut', { enemy: e, plates: mask, bones: _cutBones, damage: d });
  }

  /** Breaks the plates in `mask` that are still on him, as a cut through them does. */
  private platesCut(e: Enemy, mask: number, d: DamageInfo): void {
    for (let i = 0; i < e.plates.length; i++) {
      const p = e.plates[i]!;
      if ((mask & 1 << i) === 0 || p.hp <= 0 || !p.mesh.visible) continue;
      if (this.facts) e.armor = Math.max(0, e.armor - p.hp);
      this.shootOff(e, p, d, 1, d.dir);
    }
  }

  /** Long thrusts can cross more than one plate. The short execution prop uses burstPlatesAlong instead. */
  stabArmour(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, d: DamageInfo): number {
    if (!this.collectLivePlates(e)) return 0;
    const lead = 0.15, travel = 0.65;
    const candidates = armourStab(_piecesOn, point, dir, 0, -lead, travel);
    _lineDir.copy(dir).normalize();
    _stabFrom.copy(point).addScaledVector(_lineDir, -lead);
    _stabTo.copy(point).addScaledVector(_lineDir, travel);
    let mask = confirmPlateHits(e.plates, candidates, _stabFrom, _stabTo);
    // A precise hit on a visor can belong to the plate carrying it.
    const direct = d.surface?.part;
    if (direct !== undefined && direct >= 0 && _piecesOn[direct]) mask |= 1 << direct;
    if (mask) {
      if (isBladeThrust(d)) this.breakCrossedPlates(e, mask, d);
      else this.platesCut(e, mask, d);
    }
    return mask;
  }

  /**
   * Co-op guest: the plates the host's katana kill cut through (`enemy:armourCut`), broken here the same way ahead of the
   * host's cuts and death. Plates this machine already took off (its own guess at the kill) are left.
   */
  armourCutShown(e: Enemy, mask: number, bones: readonly number[], d: DamageInfo): void {
    // This copy's list may not be the host's (a soldier's copy wears only his helmet): matched by bone.
    _guestBones.length = 0;
    let on = 0;
    for (let i = 0; i < e.plates.length; i++) {
      const p = e.plates[i]!;
      _guestBones.push(p.spec.bone);
      if (p.hp > 0 && p.mesh.visible) on |= 1 << i;
    }
    const mine = matchPlates(mask, bones, _guestBones, on);
    if (mine === 0) return;
    this.facts = false;
    try {
      this.platesCut(e, mine, d);
    } finally {
      this.facts = true;
    }
  }

  /** Populates `_piecesOn` with each live plate/helmet currently mounted on its bone; returns true if any are on. */
  private collectLivePlates(e: Enemy): boolean {
    const plates = e.plates;
    _piecesOn.length = 0;
    let any = false;
    for (let i = 0; i < plates.length; i++) {
      const p = plates[i]!;
      const mesh = p.mesh;
      if (p.hp <= 0 || !mesh.visible || mesh.parent !== e.char.bones[p.spec.bone]) {
        _piecesOn.push(null);
        continue;
      }
      const piece = _pieces[i] ??= { bone: 0, matrixWorld: new THREE.Matrix4(), box: new THREE.Box3() };
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      mesh.updateWorldMatrix(true, false);
      piece.bone = p.spec.bone;
      piece.matrixWorld.copy(mesh.matrixWorld);
      piece.box.copy(mesh.geometry.boundingBox!);
      _piecesOn.push(piece);
      any = true;
    }
    return any;
  }

  /**
   * Katana execution slice kill: stages every live plate and worn helmet for `GoreSystem.slice` so crossed pieces stay
   * visibly seated through the hold and burst at parting (or peel rip), while uncrossed pieces stay on their owning half
   * instead of vanishing when `char.release()` runs. Single-player only; fight katana co-op (`cutArmour`) is untouched.
   */
  private stageExecutionPlates(e: Enemy, d: DamageInfo): void {
    const gore = this.w.ctx.gore;
    if (e.plates.length === 0 || !d.slicePlaneNormal || !gore.queueSlicePlates) return;
    if (!this.collectLivePlates(e)) return;

    const planes: { point: THREE.Vector3; normal: THREE.Vector3 }[] = [{ point: d.point, normal: d.slicePlaneNormal }];
    if (d.sliceOpts?.more) {
      for (let i = 0; i < d.sliceOpts.more.length; i++) planes.push(d.sliceOpts.more[i]!);
    }
    let above: { point: THREE.Vector3; normal: THREE.Vector3 } | undefined;
    if (d.sliceOpts?.hinge) {
      const at = typeof d.sliceOpts.hinge === 'object' ? (d.sliceOpts.hinge.at ?? null) : null;
      const pf = peelFrame(e.char, d.point, d.slicePlaneNormal, at);
      if (pf) above = { point: pf.centre, normal: pf.up };
    }

    const mask = armourCutPlanes(_piecesOn, planes, ARMOUR_CUT.inset, above);
    const burstDir = d.dir.clone();
    const vaporize = Boolean(d.vaporize);
    const staged: SlicePlate[] = [];
    for (let i = 0; i < e.plates.length; i++) {
      if (!_piecesOn[i]) continue;
      const p = e.plates[i]!;
      const burst = (mask & (1 << i)) !== 0;
      if (burst) {
        if (this.facts) e.armor = Math.max(0, e.armor - p.hp);
        p.hp = 0;
        const spec = p.spec;
        const worn = p.worn;
        staged.push({
          mesh: p.mesh,
          bone: p.spec.bone,
          burst: true,
          onBurst: clone => this.burstPlateClone(spec, worn, clone, burstDir, vaporize),
        });
      } else {
        staged.push({ mesh: p.mesh, bone: p.spec.bone, burst: false });
      }
    }
    if (staged.length > 0) gore.queueSlicePlates(e.char, staged);
  }

  /** Runs a plate/helmet shatter burst off `mesh` (either a live plate mesh or a slice clone). */
  private burstPlateClone(spec: Plate['spec'], worn: boolean | undefined, mesh: THREE.Mesh, dir: THREE.Vector3, vaporize: boolean): void {
    const { ctx } = this.w;
    mesh.updateWorldMatrix(true, false);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    if (bb && !bb.isEmpty()) bb.getCenter(_v).applyMatrix4(mesh.matrixWorld);
    else mesh.getWorldPosition(_v);

    _n.copy(dir);
    if (_n.lengthSq() < 1e-6) _n.set(0, 1, 0);
    else _n.normalize();

    this.m.debris.launch({ spec, hp: 0, mesh, worn }, _n, 1);
    if (vaporize) {
      ctx.fx.sparks(_v, _n, 24, 0x9fe0ff);
      ctx.fx.sparks(_v, _negDir.copy(_n).negate(), 14, 0xffa050);
      ctx.fx.embers(_v, 10, 0.35);
      ctx.fx.ring(_v, _n, 0x9fe0ff, 1.2);
      ctx.render.lights?.flash(_v, 0x9fe0ff, 3.5, 4.5, 0.18);
    } else {
      ctx.fx.sparks(_v, _n, 18, 0xffe0a0);
      ctx.fx.ring(_v, _n, 0xffd0a0, 1.1);
    }
    ctx.audio.play('armor_plate_off', { position: _v, pitchJitter: 0.08 });
  }

  /**
   * Immediately bursts every live armour plate or worn helmet on `e` crossed by the world-space blade segment `from -> to`
   * (for non-slice executions such as `katanaStab`). Returns the number of plates burst.
   */
  burstPlatesAlong(e: Enemy, from: THREE.Vector3, to: THREE.Vector3, dir?: THREE.Vector3, vaporize = false): number {
    if (e.plates.length === 0 || !this.collectLivePlates(e)) return 0;
    const mask = confirmPlateHits(e.plates, armourCutLine(_piecesOn, from, to, 0), from, to);
    if (mask === 0) return 0;
    if (dir && dir.lengthSq() >= 1e-6) _lineDir.copy(dir).normalize();
    else {
      _lineDir.subVectors(to, from);
      if (_lineDir.lengthSq() < 1e-6) _lineDir.set(0, 1, 0);
      else _lineDir.normalize();
    }
    let broken = 0;
    for (let i = 0; i < e.plates.length; i++) {
      if ((mask & (1 << i)) === 0) continue;
      const p = e.plates[i]!;
      if (p.hp <= 0 || !p.mesh.visible) continue;
      if (this.facts) e.armor = Math.max(0, e.armor - p.hp);
      p.hp = 0;
      this.burstPlateClone(p.spec, p.worn, p.mesh, _lineDir, vaporize);
      broken++;
    }
    return broken;
  }

  /** One routed cut: the normal sever where the kill is decided; on a guest's own guess the same cut, unannounced. */
  private cutFor(e: Enemy, region: GoreRegion, d: DamageInfo, res: DamageResult | null): void {
    if (e.char.severed.has(region)) return;
    if (!this.dying) {
      this.sever(e, region, d, res);
      return;
    }
    const { ctx } = this.w;
    const cut = ctx.gore.sever(e.char, e.def.severAt?.[region] ?? region, d, deathVelocity(e, _dying, this.w.now));
    if (!cut) return;
    ctx.audio.play('limb_sever', { position: cut.stump, pitchJitter: 0.08 });
    const id = severSound(region, d);
    if (id) ctx.audio.play(id, { position: d.point });
    for (const r of cut.regions) e.limbHp.delete(r);
    this.updateMaim(e);
  }

  /**
   * Co-op guest: a cut the host decided, made through the same path as the host's: the limb, its sound, the scream, and
   * what is left of the body read again (`updateMaim`: a body without legs crawls). `region` is where the cut was made.
   * `mine`: the local player's shot took it, so it is their `enemy:severed` (score, the run report, the sound).
   */
  severShown(e: Enemy, region: GoreRegion, d: DamageInfo, mine: boolean): void {
    if (e.char.severed.has(region)) return;
    this.facts = false;
    this.mine = mine;
    d.from = this.shooter ?? undefined;
    try {
      this.sever(e, region, d, null);
    } finally {
      this.facts = true;
      this.mine = false;
    }
  }

  /**
   * Co-op guest: the death the host decided, through the one kill flow, with what the host found that this machine cannot
   * (`KillFacts`): the ring's roll, so a body torn at the waist is torn here; that it was frozen, so it shatters; and
   * whether the round bursts a head. The ragdoll, the gibs and where they land are this machine's own.
   */
  killShown(e: Enemy, d: DamageInfo, told: KillFacts): void {
    this.facts = false;
    this.toldKill = told;
    d.from = this.shooter ?? undefined;
    const roll = told.blast === null ? null : this.blastRoll;
    if (roll) {
      roll.outcome = told.blast!;
      roll.amount = d.amount;
      roll.fatal = true;
    }
    try {
      // The killing round leaves its mark first. A shooter can have drawn the wound while awaiting the metal cut.
      if (e.alive && told.transfer) this.confirmPlate(e, d, told.transfer, !told.wound);
      if (told.wound && e.alive) {
        const flesh = fleshHit(d, told.transfer);
        if (d.region === 'head' && d.type === 'pellet') this.headVolley = this.w.ctx.gore.headPellets(e.char, flesh);
        if (this.w.ctx.gore.wound(e.char, flesh, told.blast === 'flesh' ? 1 : told.wound / e.maxHealth)) this.updateMaim(e);
      }
      if (told.shownCut) this.sever(e, told.shownCut, d, null);
      this.kill(e, d, d.region ?? 'chest', null, roll);
    } finally {
      this.facts = true;
      this.toldKill = null;
    }
  }

  /** Re-reads what is left of the body. The AI layers react through `requires` and scores; nothing else is needed. */
  updateMaim(e: Enemy): void {
    if (e.def.machine) return;
    const s = e.char.severed;
    const m = e.maim;
    const legL = s.has('legL') || s.has('shinL') || s.has('footL');
    const legR = s.has('legR') || s.has('shinR') || s.has('footR');
    const c = e.char;
    const body = this.m.outpost?.wounds.bodyOf(e) ?? null;
    const armL = s.has('armL') || s.has('forearmL') || s.has('handL') || c.isFractured(B.upperArmL) || c.isFractured(B.foreArmL) || (body?.armL ?? false) || (body?.handL ?? false);
    const armR = s.has('armR') || s.has('forearmR') || s.has('handR') || c.isFractured(B.upperArmR) || c.isFractured(B.foreArmR) || (body?.armR ?? false) || (body?.handR ?? false);
    m.legs = (legL ? 0 : 1) + (legR ? 0 : 1);
    // A broken leg still drags along. Crawling is for a body that has lost the legs, which the animator can see.
    if (m.legs > 1 && (c.isFractured(B.thighL) || c.isFractured(B.shinL) || c.isFractured(B.thighR) || c.isFractured(B.shinR))) m.legs = 1;
    // A wound takes the legs without taking them off. Everything that reads `legs` already knows what a man on the floor can do.
    if (body?.floored) m.legs = 0;
    else if (body && m.legs > 1 && body.limp !== 0) m.legs = 1;
    m.arms = (armL ? 0 : 1) + (armR ? 0 : 1);
    m.gunArm = !armR;
    m.offArm = !armL;
    m.head = !s.has('head');
    const open = 4 - m.legs - m.arms;
    // Wounds keep their own account of blood. See `WoundSystem.syncBody`.
    if (!body) e.bleed = e.isBoss ? 0 : open * e.maxHealth * 0.022;

    if (armL && e.shield) {
      // The shield went with the arm. It stops guarding and comes at you.
      e.shield = false;
      e.face = 'move';
      this.w.ctx.audio.play('riot_shield_break', { position: e.center });
    }
    if (e.attack?.requires && !e.attack.requires(e)) finishAttack(e, this.w, true);
    if (e.pinned && (m.legs < 2 || m.arms === 0)) dropOff(e);
    // Force a fresh choice now. Waiting for the next think would show a beat of the old behaviour on the new body.
    e.thinkAt = 0;
    e.behaviourUntil = 0;
  }

  private plateFor(e: Enemy, region: GoreRegion, d: DamageInfo): Plate | null {
    if (DevFlags.preciseHits && d.surface) {
      const plate = e.plates[d.surface.part];
      return plate && plate.hp > 0 && plate.spec.bone === d.bone ? plate : null;
    }
    let first: Plate | null = null;
    for (let i = 0; i < e.plates.length; i++) {
      const p = e.plates[i]!;
      if (p.hp <= 0 || !p.spec.regions.includes(region)) continue;
      if (p.spec.facing) {
        const behind = Math.sin(e.yaw) * d.dir.x + Math.cos(e.yaw) * d.dir.z > 0;
        if (behind !== (p.spec.facing === 'back')) continue;
      }
      // One worn over the others (a bolt-on visor, outpost/elite) is met first.
      if (p.spec.over) return p;
      first ??= p;
    }
    return first;
  }

  /** Use the same plate-local contact on a regular hit, a dart and a guest's replay. */
  private dentPlate(e: Enemy, plate: Plate, index: number, d: DamageInfo) {
    const contact = d.surface?.part === index ? d.surface : _projected;
    if (contact === _projected) {
      plateContact(plate, d.point, d.dir, contact.point, contact.normal);
      markPlateMesh(this.w.ctx.render?.decals, plate.mesh, e.char.bones[0] ?? plate.mesh, contact.point, contact.normal, d);
    }
    deformPlateLocal(plate.mesh, contact.point, contact.normal, d, this.m.debris);
    return contact;
  }

  /** Replay just the metal on a killing hit, or finish a guest's own predicted hit when the host confirms it. */
  confirmPlate(e: Enemy, d: DamageInfo, transfer: PlateTransfer, predicted: boolean): void {
    const p = e.plates[transfer.plate];
    if (!p || p.hp <= 0 || !p.mesh.visible || p.mesh.parent !== e.char.bones[p.spec.bone]) return;
    if (d.surface && d.bone !== undefined && p.spec.bone !== d.bone) return;
    if (!predicted) this.dentPlate(e, p, transfer.plate, d);
    if (cutsMetal(d)) piercePlate(p, d.point, d.dir, d);
    if (transfer.broke) this.shootOff(e, p, d, undefined, undefined, false);
  }

  /** An armour-piercing round or a shaped charge on the body: the armour in its way is gone, and the round lands in full. */
  private tearOff(e: Enemy, region: GoreRegion, d: DamageInfo, res: DamageResult): void {
    if (!e.isBoss && !e.machine && isBladeThrust(d)) {
      // Guests receive the host's plate mask separately, ahead of the hit.
      if (this.told || this.stabArmour(e, d.point, d.dir, d)) res.armour = 'broken';
      return;
    }
    const tandem = d.armorPiercing && d.type === 'explosive';
    const all = (!d.armorPiercing || tandem) && !e.isBoss;
    // A dart only takes what covers the spot it hit; a charge (or tandem precursor) on a boss takes the nearest plate it can find.
    const only = all ? null : this.plateFor(e, region, d) ?? (d.armorPiercing && !tandem ? null : this.blastPlate(e));
    if (!all && !only) return;
    // A dart can remove a plate without ever entering the regular wear/through branch.
    const struck = cutsMetal(d) && d.amount > 0 ? this.plateFor(e, region, d) : null;
    let torn = 0;
    for (let i = 0; i < e.plates.length; i++) {
      const p = e.plates[i]!;
      if (p.hp <= 0 || (only && p !== only)) continue;
      if (p === struck) {
        this.found.transfer = { plate: i, broke: true, share: 1 };
        this.dentPlate(e, p, i, d);
        piercePlate(p, d.point, d.dir, d);
      }
      if (this.facts) e.armor = Math.max(0, e.armor - p.hp);
      this.shootOff(e, p, d);
      torn++;
    }
    if (torn === 0) return;
    res.armour = 'broken';
    // Any armour a direct rocket or shell tears off crunches, one plate or six. A dart's deletion is the broken cue alone.
    if (all) this.w.ctx.audio.play('armour_crunch', { position: e.center, pitchJitter: 0.05 });
  }

  /**
   * The class a round meets this plate as. A shotgun's pellets are counted per blast: the first on a piece bounces off, the
   * second wrecks it (medium), and the rest find nothing in their way.
   */
  private armourClass(plate: Plate, d: DamageInfo): ArmourClass {
    if (d.type === 'pellet') {
      const frame = this.w.ctx.time.frame ?? this.w.now;
      if (this.volleyAt !== frame) {
        this.volleyAt = frame;
        this.volley.clear();
      }
      const hits = (this.volley.get(plate) ?? 0) + 1;
      this.volley.set(plate, hits);
      return hits >= 2 ? 'medium' : 'light';
    }
    return d.armour ?? classOf(d.source, d.amount);
  }

  private rollHeadOutcome(e: Enemy, d: DamageInfo, heavy: boolean, told?: HeadOutcome): HeadOutcome {
    if (isStompSource(d.source) || d.headBurst) return 'burst';
    return told ?? localHeadOutcome(e.char, d, headOutcome(d.amount, heavy, e.def.id, Math.random(), d.type, headImpact(d), this.headVolley));
  }

  /** A round eligible for a head burst: `HEAD_BURSTERS`, 7.62 mm Trommel, multi-pellet head blasts, or the Judge up close. */
  private heavyHead(e: Enemy, d: DamageInfo): boolean {
    if (d.type === 'pellet') return this.headVolley >= HEAD_VOLLEY || (this.headVolley >= 2 && d.amount * this.headVolley >= HEAD_BURST_DAMAGE);
    if (d.source === 'buzzsaw' && !SLOT8_OLD) return true;
    if (HEAD_BURSTERS.has(d.source)) return true;
    return d.source === 'judge' && e.position.distanceTo(this.w.player.position) < JUDGE_BURST_RANGE;
  }

  /** A burst head throws off or shatters the helmet still on it, so none is left over the neck. */
  private throwHelmet(e: Enemy, d: DamageInfo): void {
    for (const plate of e.plates) {
      if (plate.hp <= 0 || !plate.spec.regions.includes('head')) continue;
      plate.hp = 0;
      const shatterChance = Math.max(0.85, plateShatterChance(d, plate.spec.hp * e.maxHealth, d.amount));
      this.m.debris.launch(plate, d.dir, shatterChance);
    }
  }

  /** Every plate still on him flies off or shatters ahead of what is about to happen to the body under it. */
  private platesOff(e: Enemy, dir: THREE.Vector3, shatterChance = DEFAULT_SHATTER_CHANCE, speed?: number): void {
    for (const plate of e.plates) {
      if (plate.hp <= 0) continue;
      plate.hp = 0;
      this.m.debris.launch(plate, dir, shatterChance, undefined, speed);
    }
  }

  /** A blast chips whichever plate is left. */
  private blastPlate(e: Enemy, d?: DamageInfo): Plate | null {
    // A wall takes the blast in front of it, and none of one behind.
    const wall = d && Math.sin(e.yaw) * d.dir.x + Math.cos(e.yaw) * d.dir.z < -0.2 ? e.plates.find(p => p.spec.tough && p.hp > 0) : undefined;
    if (wall) return wall;
    for (let i = 0; i < e.plates.length; i++) {
      const p = e.plates[i]!;
      if (p.hp > 0 && !p.spec.tough) return p;
    }
    return null;
  }

  /** What was in the pouch, the belt or the rack that was just shot off. True if it killed him. */
  private cookOff(e: Enemy, plate: Plate, d: DamageInfo): boolean {
    const o = this.m.outpost;
    if (plate.spec.cookOff === 'smoke') {
      o?.commander?.smoke?.pop(e.position);
      return false;
    }
    if (plate.spec.cookOff === 'flash') {
      // Sent back, as far as anyone near him is concerned: it blinds his own side as well.
      this.w.ctx.events.emit('flashbang:bang', { position: _v.copy(e.center), by: e.uid, returned: true });
      return false;
    }
    if (!e.def.tank || e.tankBlown) return false;
    this.blowTank(e, d);
    return true;
  }

  /** The plate a hook in `region` along `dir` would get hold of: the one covering the place, else the nearest left on him. */
  hookPlate(e: Enemy, region: GoreRegion, dir: THREE.Vector3, point: THREE.Vector3): Plate | null {
    _hookHit.dir.copy(dir);
    const own = this.plateFor(e, region, _hookHit);
    if (own) return own;
    let best: Plate | null = null, near = Infinity;
    for (const p of e.plates) {
      if (p.hp <= 0 || !p.mesh.visible) continue;
      const d = p.mesh.getWorldPosition(_v).distanceToSquared(point);
      if (d < near) near = d, best = p;
    }
    return best;
  }

  /** The Gaff's hook tears a plate off him whole and it flies at `v` m/s. He is dragged after it a step (`yank`). */
  pullPlate(e: Enemy, plate: Plate, v: THREE.Vector3): void {
    const { ctx } = this.w;
    e.armor = Math.max(0, e.armor - plate.hp);
    plate.hp = 0;
    plate.mesh.getWorldPosition(_v);
    _n.copy(v).normalize();
    ctx.fx.sparks(_v, _n, 26, 0xffe0a0);
    ctx.fx.ring(_v, _n, 0xffd0a0, 1.2);
    ctx.audio.play('armor_plate_off', { position: _v, pitchJitter: 0.05 });
    ctx.audio.play('exec_elite_buckle', { position: _v, volume: 0.8, pitch: 1.15 });
    this.m.debris.pull(plate, v, e.position.y);
    e.boss?.onPlateLost?.(e, this.w);
  }

  /** The hook has his riot shield: out of his hand and away at `v` m/s. */
  pullShield(e: Enemy, v: THREE.Vector3): void {
    const { ctx } = this.w;
    const at = _v.copy(e.center);
    this.m.debris.pullShield(e.char, e.def.id === 'riot' && !this.m.outpost, v, e.position.y, at);
    e.shield = false;
    e.face = 'move';
    e.shieldBroken = e.shieldStrain = e.shieldFlailCount = 0;
    e.shieldSwordT0 = e.shieldSwordT1 = -99;
    e.thinkAt = e.behaviourUntil = 0;
    e.char.anim.breakShield?.(1.1);
    _n.copy(v).normalize();
    ctx.fx.sparks(at, _n, 20, 0xffe4a8);
    ctx.audio.play('riot_shield_hit', { position: at, volume: 1.2, pitch: 0.8 });
    ctx.audio.play('exec_elite_haul', { position: at, volume: 0.9, pitch: 1.1 });
    ctx.events.emit('enemy:shieldBroken', { enemy: e, dir: _n.clone(), point: at.clone() });
  }

  /** Pulled off balance along `dir` for `seconds`. */
  yank(e: Enemy, dir: THREE.Vector3, seconds: number, reel: number): void {
    if (e.isBoss) return;
    _kickDir.set(dir.x, 0, dir.z).normalize();
    this.stagger(e, seconds, _kickDir, 1, B.chest, reel);
    this.cryOut(e);
  }

  /** A plate broken off him. `shatter` the chance it bursts (else from the round), `dir` the way it goes (else back up the round). */
  private shootOff(e: Enemy, plate: Plate, d: DamageInfo, shatter?: number, dir?: THREE.Vector3, authoritative = this.facts): void {
    const { ctx } = this.w;
    const overkill = Math.max(0, -plate.hp);
    const shatterChance = shatter ?? plateShatterChance(d, plate.spec.hp * e.maxHealth, overkill);
    plate.hp = 0;
    plate.mesh.getWorldPosition(_v);
    if (dir) _n.copy(dir);
    else _n.copy(d.dir).negate();
    const ordinary = d.type === 'bullet' && !d.pierces && !d.armorPiercing && !d.source?.startsWith('execute_');
    this.m.debris.launch(plate, _n, shatterChance, ordinary ? e : undefined);
    ctx.fx.sparks(_v, _n, 18, 0xffe0a0);
    ctx.fx.ring(_v, _n, 0xffd0a0, 1.1);
    ctx.audio.play('armor_plate_off', { position: _v, pitchJitter: 0.08 });
    if (authoritative) e.boss?.onPlateLost?.(e, this.w);
  }

  private hitWard(e: Enemy, d: DamageInfo, res: DamageResult): void {
    const { ctx } = this.w;
    if (this.facts) e.ward -= d.amount;
    res.blocked = true;
    res.armour = 'stopped';
    this.w.telegraphs.flashWard(e.wardVisual);
    e.char.hitFlash(0.25);
    if (this.facts && e.ward <= 0) {
      this.m.dropWard(e);
      ctx.fx.ring(e.center, _n.set(0, 1, 0), 0xffe9a0, 1.8);
      ctx.fx.sparks(e.center, _n, 14, 0xffe9a0);
    }
    this.emitHit(e, d, res);
  }

  /**
   * Evaluates a hit against an active riot shield (or replays a host-told shield stop on a co-op guest).
   * Returns `'stopped'` when the shield absorbed/handled the hit, `'gaffKill'` when a Gaff harpoon impaled
   * the shield and must kill + pin it to the chest, or `'pass'` when the hit continues to the body.
   *
   * INVARIANT: stopped hits NEVER spend the left-arm limb pool, NEVER sever `armL`, and NEVER reduce HP.
   */
  private handleShield(
    e: Enemy,
    d: DamageInfo,
    res: DamageResult,
    told: HitFacts | null,
    bypassArmour: boolean,
  ): 'stopped' | 'pass' | 'gaffKill' {
    const facts = this.facts;
    const found = this.found;

    // 1. Co-op guest replaying a host-decided hit.
    if (told) {
      if (told.stop !== 'shield') return 'pass';
      found.stop = 'shield';
      found.armour = told.armour ?? 'stopped';
      if (KICK_SOURCES.has(d.source) || isPunt(d)) {
        const heavy = d.source === 'diveKick' || d.source === 'sideKick' || d.source === 'tornado' || d.source === 'wallKick'
          || d.source === 'kickDash' || d.source === 'kickVault' || d.source === 'kickBoost' || isPunt(d);
        this.shieldStanceBreak(e, d, res, heavy);
        return 'stopped';
      }
      if ((d.source === 'sword' || d.source.startsWith('sword_')) && told.armour === 'broken') {
        this.shieldStanceBreak(e, d, res, false);
        return 'stopped';
      }
      this.shieldClang(e, d, res, told.armour === 'broken' ? 'broken' : 'stopped');
      return 'stopped';
    }

    // 2. Same-volley stopped-shatter absorption: remaining pellets/rounds of the exact blast that shattered
    //    the shield (including co-op pellet claims straddling a network tick) are absorbed so the enemy survives
    //    the breaking blast at full health with both arms.
    if (
      !e.shield
      && facts
      && this.w.now - e.shieldShatteredAt <= 0.09
      && e.shieldShatterSource === d.source
      && (d.type === 'pellet' || d.source === 'metalstorm')
      && shieldBlocksAngleAndRegion(e.yaw, d.dir.x, d.dir.y, d.dir.z, d.region)
    ) {
      found.stop = 'shield';
      found.armour = 'stopped';
      res.blocked = true;
      res.armour = 'stopped';
      this.emitHit(e, d, res);
      return 'stopped';
    }

    if (!e.shield || e.shieldBroken > 0 || e.downed) return 'pass';

    // Tandem precursor charge shatters the riot shield from any angle before the main shaped charge lands.
    if (d.armorPiercing && d.type === 'explosive' && d.reach === undefined) {
      if (facts) this.shatterShield(e, d, false);
      res.armour = 'broken';
      return 'pass';
    }

    // Plain fire (Kiln flamethrower) bypasses the shield, EXCEPT full-charge Lance beam which vaporizes it first.
    if (bypassArmour && d.shieldMode !== 'lanceFull') return 'pass';

    // Check frontal shield arc and exposed gun arm / lower legs.
    if (!shieldBlocksAngleAndRegion(e.yaw, d.dir.x, d.dir.y, d.dir.z, d.region)) return 'pass';

    const outcome = resolveShieldHit(d, facts ? this.shieldRng : null);
    switch (outcome.kind) {
      case 'bypass':
        return 'pass';

      case 'pierce':
        this.w.ctx.audio.play('sabot_shield_pierce', { position: d.point, pitchJitter: 0.04 });
        this.w.ctx.fx.sparks?.(d.point, _n.copy(d.dir).negate(), 10, 0xffe4a8);
        res.armour = 'broken';
        return 'pass';

      case 'gaffPin':
        if (facts) this.pinShield(e, d);
        else this.predictKills = false;
        res.armour = 'broken';
        return facts && !e.isBoss ? 'gaffKill' : 'pass';

      case 'shatterThrough':
        if (facts) this.shatterShield(e, d, false);
        res.armour = 'broken';
        return 'pass';

      case 'shatter':
        found.stop = 'shield';
        found.armour = 'broken';
        if (facts) this.shatterShield(e, d, true);
        res.blocked = true;
        res.armour = 'broken';
        this.emitHit(e, d, res);
        return 'stopped';

      case 'stanceBreak':
        found.stop = 'shield';
        found.armour = 'broken';
        this.shieldStanceBreak(e, d, res, outcome.heavy);
        return 'stopped';

      case 'swordSwing': {
        found.stop = 'shield';
        const now = this.w.now;
        if (facts && now - e.shieldSwordT0 <= SHIELD_TUNING.swordStanceWindowSeconds) {
          e.shieldSwordT0 = -99;
          e.shieldSwordT1 = -99;
          found.armour = 'broken';
          this.shieldStanceBreak(e, d, res, false);
          return 'stopped';
        }
        if (facts) {
          e.shieldSwordT0 = e.shieldSwordT1;
          e.shieldSwordT1 = now;
        }
        found.armour = 'stopped';
        this.shieldClang(e, d, res, 'stopped', 1.15);
        return 'stopped';
      }

      case 'strain':
        found.stop = 'shield';
        if (facts) {
          e.shieldStrain += outcome.amount;
          if (e.shieldStrain >= (e.eliteBody ? ELITE_SHIELD.strain : SHIELD_TUNING.strainThreshold)) {
            this.shatterShield(e, d, true);
            found.armour = 'broken';
            res.blocked = true;
            res.armour = 'broken';
            this.emitHit(e, d, res);
            return 'stopped';
          }
        }
        found.armour = 'stopped';
        this.shieldClang(e, d, res, 'stopped');
        return 'stopped';

      case 'flail':
        found.stop = 'shield';
        if (facts) {
          const now = this.w.now;
          if (now - e.shieldFlailAt > SHIELD_TUNING.flailMaxGapSeconds) e.shieldFlailCount = 0;
          e.shieldFlailAt = now;
          e.shieldFlailCount++;
          if (e.shieldFlailCount >= SHIELD_TUNING.flailShatterHits) {
            this.shatterShield(e, d, true);
            found.armour = 'broken';
            res.blocked = true;
            res.armour = 'broken';
            this.emitHit(e, d, res);
            return 'stopped';
          }
        }
        found.armour = 'stopped';
        this.shieldClang(e, d, res, 'stopped');
        return 'stopped';

      case 'nothing':
        found.stop = 'shield';
        found.armour = 'stopped';
        this.shieldClang(e, d, res, 'stopped');
        return 'stopped';
    }
  }

  /** Stance-break (kick, Bellows punt, or 3 quick katana swings): slams shield wide open & staggers with ZERO arm damage. */
  private shieldStanceBreak(e: Enemy, d: DamageInfo, res: DamageResult, heavy: boolean): void {
    const { ctx } = this.w;
    res.blocked = true;
    res.armour = 'broken';
    this.found.armour = 'broken';
    const openFor = heavy ? SHIELD_BREAK_SECONDS + 0.45 : SHIELD_BREAK_SECONDS;
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    if (hLen > 1e-4) _kickDir.set(d.dir.x / hLen, 0, d.dir.z / hLen);
    else _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    _n.copy(_kickDir).negate();
    ctx.audio.play('riot_shield_hit', { position: d.point, volume: heavy ? 1.35 : 1.2, pitch: heavy ? 0.68 : 0.74, pitchJitter: 0.05 });
    ctx.fx.sparks?.(d.point, _n, heavy ? 22 : 16, 0xffe4a8);
    ctx.fx.impact?.(d.point, _n, 'metal', heavy ? 1.45 : 1.2);
    if (e.alive && !e.downed) {
      e.shieldBroken = openFor;
      if (e.attack) finishAttack(e, this.w, true);
      e.char.hitFlash(0.65);
      const anim = e.char.anim;
      anim.breakShield?.(openFor);
      anim.daze?.(openFor - 0.15);
      const shove = heavy ? 7.2 : 5.0;
      e.push.x += _kickDir.x * shove;
      e.push.z += _kickDir.z * shove;
      unmoved(e, this.w.now, _kickDir.x * shove, _kickDir.z * shove);
      this.stagger(e, openFor - 0.15, _kickDir, heavy ? 1.0 : 0.9, B.upperArmL, heavy ? 2.8 : 2.2);
      this.cryOut(e);
    }
    this.emitHit(e, d, res);
  }

  /** Stopped shield impact feedback: clang, sparks, arm jolt. ZERO arm pool spend, ZERO health damage. */
  private shieldClang(e: Enemy, d: DamageInfo, res: DamageResult, armour: ArmourOutcome, pitch = 1): void {
    const { ctx } = this.w;
    res.blocked = true;
    res.armour = armour;
    ctx.audio.play('riot_shield_hit', { position: d.point, pitch, pitchJitter: 0.1 });
    ctx.fx.sparks?.(d.point, _n.copy(d.dir).negate(), d.type === 'pellet' ? 4 : 8, 0xffe4a8);
    e.char.anim.flinch(B.upperArmL, d.dir, 0.28);
    if (d.type === 'explosive' || d.amount >= 40) e.char.anim.play('block', 1.4);
    this.emitHit(e, d, res);
  }

  /** Host/local shatter: removes shield, bursts shards, keeps enemy at full health with both arms, notifies co-op. */
  private shatterShield(e: Enemy, d: DamageInfo, absorbSameFrame: boolean): void {
    e.shield = false;
    e.face = 'move';
    e.shieldBroken = 0;
    e.shieldStrain = 0;
    e.shieldFlailCount = 0;
    e.shieldSwordT0 = -99;
    e.shieldSwordT1 = -99;
    if (absorbSameFrame) {
      e.shieldShatteredAt = this.w.now;
      e.shieldShatterSource = d.source;
    }
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    this.showShieldShatter(e, d.dir, d.point);
    this.w.ctx.events.emit('enemy:shieldBroken', { enemy: e, dir: d.dir, point: d.point });
  }

  /** Plays riot shield shatter visuals/audio/animation on both host and co-op guests. */
  showShieldShatter(e: Enemy, dir: THREE.Vector3, point?: THREE.Vector3): void {
    const { ctx } = this.w;
    e.shield = false;
    e.face = 'move';
    e.shieldStrain = 0;
    e.shieldFlailCount = 0;
    const militia = e.def.id === 'riot' && !this.m.outpost;
    const at = this.m.debris.shatterShield(e.char, militia, e.center, e.yaw, dir);
    const fxAt = point ?? at;
    _n.copy(dir).negate();
    if (_n.lengthSq() < 1e-4) _n.set(Math.sin(e.yaw), 0.2, Math.cos(e.yaw)).normalize();
    e.char.anim.breakShield?.(0.95);
    e.char.hitFlash(0.5);
    ctx.audio.play('riot_shield_break', { position: fxAt, pitchJitter: 0.05 });
    ctx.fx.sparks?.(fxAt, _n, 24, 0xffe4a8);
    ctx.fx.ring?.(fxAt, _n, 0xffd0a0, 1.35);
  }

  /** Host/local Gaff pin: pierces shield without shattering it, pins shield + harpoon spear to chest, notifies co-op. */
  private pinShield(e: Enemy, d: DamageInfo): void {
    e.shield = false;
    e.face = 'move';
    e.shieldBroken = 0;
    e.shieldStrain = 0;
    e.shieldFlailCount = 0;
    e.shieldPinned = true;
    this.showShieldPin(e, d.dir, d.point);
    this.w.ctx.events.emit('enemy:shieldPinned', { enemy: e, dir: d.dir, point: d.point });
  }

  /** Attaches the cloned riot shield + barbed harpoon spear onto `B.chest` on both host and co-op guests. */
  showShieldPin(e: Enemy, dir: THREE.Vector3, point?: THREE.Vector3): void {
    const { ctx } = this.w;
    e.shield = false;
    e.face = 'move';
    e.shieldPinned = true;
    const militia = e.def.id === 'riot' && !this.m.outpost;
    attachPinnedShield(e.char, sharedHarpoonGeometry(), sharedHarpoonMaterial(), militia);
    const fxAt = point ?? e.center;
    _n.copy(dir).negate();
    if (_n.lengthSq() < 1e-4) _n.set(Math.sin(e.yaw), 0.2, Math.cos(e.yaw)).normalize();
    ctx.audio.play('sabot_shield_pierce', { position: fxAt, pitchJitter: 0.04 });
    ctx.audio.play('metal_clang', { position: fxAt, volume: 0.9, pitch: 0.88, pitchJitter: 0.05 });
    ctx.fx.sparks?.(fxAt, _n, 16, 0xffe4a8);
  }

  private tankStruck(e: Enemy, d: DamageInfo, region: GoreRegion): boolean {
    const t = e.def.tank!;
    if (!t.regions.includes(region) || d.type === 'fire') return false;
    if (d.type === 'explosive') return true;
    return !t.rearOnly || Math.sin(e.yaw) * d.dir.x + Math.cos(e.yaw) * d.dir.z > 0.2;
  }

  /**
   * Credited to whoever hit it, so a player who bursts a bomber in a pack gets the whole pack. One enemy setting off
   * another is a smaller thing: a full tank at the player's feet for a kill they had no part in would be a free death.
   */
  blowTank(e: Enemy, d: DamageInfo): void {
    // A creature never bursts on the hands that are executing it (outpost/executions/creatures.ts).
    if (e.tankSafe || (!soldierOf(e) && executingOn(e))) return;
    const { ctx } = this.w;
    const t = e.def.tank!;
    e.tankBlown = true;
    const stray = d.source in ENEMIES || d.type === 'true' || d.type === 'crush';
    // The blast goes off inside this hit and runs every body it catches through this model before it returns, each one
    // writing `found`. This hit's own findings are put back after it: what a co-op host sends of the hit and the kill.
    const kept = this.blowing < this.foundKept.length ? copyFacts(this.foundKept[this.blowing]!, this.found) : null;
    this.blowing++;
    ctx.combat.explode(e.center, {
      radius: t.radius * (stray ? STRAY_TANK_RADIUS : 1), damage: t.damage * e.damageMul * (stray ? STRAY_TANK_DAMAGE : 1),
      kind: t.kind ?? (stray ? 'enemy' : 'barrel'), source: stray ? e.id : d.source, team: stray ? 'enemy' : 'player', selfDamage: TANK_SELF_DAMAGE,
      trick: 'fuelTank',
    });
    this.blowing--;
    if (kept) copyFacts(this.found, kept);
  }

  private lethal(e: Enemy, d: DamageInfo, res: DamageResult, region: GoreRegion, severNow: boolean, blast: BlastRoll | null = null): DamageResult {
    res.killed = true;
    // A vaporizing kill burns the whole of him: no limb is thrown off first, to lie there bleeding.
    if (severNow && !d.vaporize) this.spendLimb(e, region, d, res, true);
    this.kill(e, d, region, res, blast);
    this.emitHit(e, d, res);
    return res;
  }

  /** The single kill flow. Picks one death, tells everyone once. */
  kill(e: Enemy, d: DamageInfo, region: GoreRegion, res: DamageResult | null, blast: BlastRoll | null = null): void {
    if (!e.alive) return;
    const { ctx, player } = this.w;
    const facts = this.facts;
    const told = this.toldKill;
    // Sample a launched body before detaching it. Keep derived tags local to the event, off reusable damage records.
    const pinned = facts && e.shieldPinned && d.source === 'gaff';
    const airborneTarget = facts && e.downed && !d.trick && countsAsHeadshot(d) && inTheAir(ctx.gore, e.char);
    e.alive = false;
    e.health = 0;
    this.m.detach(e);
    this.burnsOn(e, d);
    // Shown on a guest: every limb this death took came ahead of it, as a cut of its own.
    this.dying = !facts;

    // The blast is the host's: a guest hears of it as an explosion.
    if (facts && e.def.tank && !e.tankBlown && chance(e.def.tank.onDeath)) this.blowTank(e, d);

    // The katana's killing cut (gore/cutRoute.ts): the neck beheads, a joint takes its limb off, and only what is left is
    // sliced. Decided where the kill is (alone, the host, or a guest's own guess); the host's word to a guest already has
    // its cuts as `sever` events ahead of it, and no plane if nothing was left to slice.
    if (d.slicePlaneNormal && (facts || told?.guess === true) && routesKatana(e, d)) {
      if (!this.routeKatana(e, d, res).slice) {
        d.slicePlaneNormal = undefined;
        // Taken at the neck, it dies as a body: never the head shot's death on a head that has gone.
        if (region === 'head') region = 'chest';
      }
    }

    const force = d.force || DEFAULT_FORCE[d.type];
    const wounds = this.m.outpost?.wounds ?? null;
    const body = wounds?.bodyOf(e) ?? null;
    const slowly = wounds?.isBleedOut(d) ?? false;
    const headshot = region === 'head' && !AREA_TYPES.has(d.type);
    const shatter = told ? told.shatter : e.frozen > 0;
    const found = this.foundKill;
    found.transfer = res ? this.found.transfer : told?.transfer;
    const headHit = headshot ? fleshHit(d, found.transfer) : d;
    const heavyHead = told ? told.heavyHead : headshot && this.heavyHead(e, headHit);
    found.blast = blast?.outcome ?? null;
    found.shatter = shatter;
    found.heavyHead = heavyHead;
    found.headOutcome = undefined;
    // A flying kick's kill tears him apart (kickGore.ts): the host's roll, or the same roll from his uid.
    const kickGore = told && told.guess !== true ? unpackKickGore(told.kickGore) : !d.slicePlaneNormal && !shatter ? this.kickGoreRolled(e, d) : null;
    // A lethal wall splat never full-gibs: it leaves a big speed-scaled wall splatter plus speed-scaled extra damage (kickGore.ts / kickKills.ts).
    let splatGore: KickSplatGore | null = null;
    let splatSpeed = 0;
    if (d.source === SPLAT_SOURCE && DevFlags.gibbing && !e.def.machine && !e.isBoss && !e.boss && !d.slicePlaneNormal && !shatter) {
      this.probeSplatWall(e, d, _splatWall, _splatNorm);
      splatSpeed = splatSpeedOfForce(d.force);
      splatGore = told && told.guess !== true
        ? (unpackSplatFromWire(told.kickGore) ?? { head: false, limbs: 0, split: false })
        : rollSplatGore(splatSpeed, readSplatBodyState(e.char, ctx.gore, _splatWall, _splatNorm, true, e.limbHp), kickGoreRoll(e.uid ^ 0x51a7));
    }
    found.kickGore = packKickWire(kickGore, splatGore);
    // The hit that is killing it, if a hit is (`run` wounds before the death is picked): the other screens wound for it too.
    found.wound = res ? this.found.amount : 0;
    const blownUp = e.tankBlown || blast?.outcome === 'gib' || (d.source !== SPLAT_SOURCE && bursts(d));
    let gibbed = false;
    let sliced = false;

    const nuclear = DevFlags.nukeBodies && d.source === 'nuke' && d.nukeBand && !e.isBoss && !e.boss && ctx.gore.nuclearDeath;
    const priorCuts = e.char.severed.size;
    const wouldGib = DevFlags.gibbing && !e.shieldPinned && (shatter || (blownUp && DevFlags.explosiveDeaths));
    if (nuclear) {
      // Style/streak credit follows the old damage roll. Cosmetic cuts are local to each screen.
      gibbed = e.def.id !== 'drone' && wouldGib;
      if (gibbed && !shatter && !e.machine) ctx.audio.play('gib_squelch', { position: e.center, pitchJitter: 0.1 });
      if (d.nukeBand !== 'E') this.platesOff(e, d.dir, 0, d.nukeSpeed);
      const detached = ctx.gore.nuclearDeath!(e.char, e.uid, d, e.machine);
      if (e.def.id === 'drone') this.m.startCrash(e);
      else if (!detached) {
        if (d.nukeSpeed !== undefined) e.velocity.copy(d.dir).normalize().multiplyScalar(d.nukeSpeed);
        this.ragdoll(e, d, force, undefined, true);
      }
    } else if (e.boss && e.def.id === 'juggernaut' && d.source === 'ally_tiamat_rip') {
      // TIAMAT overhead rip-in-half takedown: bisect the Juggernaut cleanly across the abdomen into two
      // violently separated ragdoll halves with ZERO boss_death stinger, ZERO slowmo, and ZERO delayed explosion.
      this.platesOff(e, d.dir, 1.0);
      _n.copy(d.dir);
      if (_n.lengthSq() < 1e-4) _n.set(1, 0, 0);
      else _n.normalize();
      const pull = d.ripPull ?? 1;
      _ripVel.set(_n.x * 16 * pull, 6.2, _n.z * 16 * pull);
      ctx.gore.sever(e.char, 'abdomen', d, _ripVel);
      ctx.audio.play('gib_squelch', { position: d.point, volume: 1.0, pitch: 0.78 });
      // Seed opposite velocity onto the remaining lower half (hips & legs) before ragdolling it away.
      e.velocity.set(-_n.x * 13 * pull, 0, -_n.z * 13 * pull);
      e.verticalSpeed = 4.6;
      e.airborne = true;
      this.ragdoll(e, d, force * pull, undefined, true);
    } else if (e.boss) {
      e.dyingKind = 'boss';
      e.dying = e.boss.deathSeconds;
      // On the dying list before any of the death runs. Its slow-mo starts in `onDeath`, and only its last act (`finish`, run
      // from that list) ends it and blows him apart: anything that threw after `onDeath` (the Titan's field dying with it, a
      // listener of the kill) used to leave him off the list, standing, with the world slowed for good.
      this.m.holdForDeath(e);
      e.boss.onDeath(e, this.w, d);
    } else if (e.def.id === 'drone') {
      this.m.startCrash(e);
    } else if (d.vaporize && !d.slicePlaneNormal && !shatter && ctx.gore.vaporize) {
      // A vaporizing cut (the energy blade) still cuts: its halves burn away (gore/sliced.ts), below.
      ctx.gore.vaporize(e.char, deathVelocity(e, _dying, this.w.now));
    } else if (wouldGib) {
      gibbed = true;
      if (shatter) ctx.fx.sparks(e.center, _n.set(0, 1, 0), 40, 0xa0e8ff);
      else if (!e.def.machine) ctx.audio.play('gib_squelch', { position: e.center, pitchJitter: 0.1 });
      this.platesOff(e, _n.copy(e.center).sub(d.point).setY(0.4).normalize(), 0.95);
      ctx.gore.gib(e.char, e.center, force, d);
    } else if (d.slicePlaneNormal) {
      sliced = true;
      if (isBladeExecution(d.source) || d.flurrySlice) this.stageExecutionPlates(e, d);
      ctx.gore.slice(e.char, d.point, d.slicePlaneNormal, d);
    } else if (kickGore && !e.def.machine) {
      this.kickGoreDeath(e, d, force, kickGore, body ? SUDDEN_TWITCH : undefined);
    } else if (splatGore && !e.def.machine) {
      this.wallSplatDeath(e, d, splatSpeed, _splatWall, _splatNorm, splatGore, body ? SUDDEN_TWITCH : undefined);
    } else if (headshot && !e.def.machine && ((d.type === 'melee' && !isStompSource(d.source)) || isBlunt(d.load))) {
      // A club kills a man and leaves him his head: key 5's blunt blows, the only hits on an enemy typed 'melee'. An edge
      // takes a head with a slice plane, above, and a head stomp explodes the skull below.
      const side = fencingSideFromHit(e.yaw, d.dir, Math.random());
      // A killer that bursts the head itself (`headBurst`: an execution's knee) says so: a burst head does not seize.
      const seize = rollHeadshotSeize(d.headBurst ? 'burst' : 'hole', true, Math.random, side) ?? undefined;
      this.ragdoll(e, d, force, body ? HEADSHOT_TWITCH : undefined, true, seize);
    } else if (headshot && !e.def.machine && !e.shieldPinned) {
      // A bullet never takes a head off whole. Gore bursts a 'partial' on an enemy whose partial wound is not built yet.
      // Head stomps and explicitly scripted bursts bypass the random wound roll.
      const outcome = this.rollHeadOutcome(e, headHit, heavyHead, told?.headOutcome);
      found.headOutcome = outcome;
      const burst = outcome !== 'hole';
      const down = e.rising > 0 || e.downed || body?.floored === true;
      if (burst) this.throwHelmet(e, d);
      else if ((d.type === 'bullet' || d.type === 'pellet') && !d.vaporize) {
        ctx.gore.shedShotGear?.(e.char, d.dir);
      }
      if (burst || (!down && !body)) {
        ctx.gore.headshot(e.char, headHit, down ? undefined : deathVelocity(e, _dying, this.w.now), outcome);
        if (!burst && !seizureVoice(ctx.gore, e)) ctx.audio.play('vox_choke', { position: e.center, pitch: e.def.voice.pitch });
      } else {
        // A man keeps the death a light round gives him; one half up or lying down falls where it lies.
        const side = fencingSideFromHit(e.yaw, d.dir, Math.random());
        const seize = rollHeadshotSeize('hole', false, Math.random, side) ?? undefined;
        this.ragdoll(e, d, force, body ? HEADSHOT_TWITCH : undefined, true, seize);
      }
    } else if (blast?.outcome === 'head' && DevFlags.gibbing && !e.shieldPinned) {
      this.throwHelmet(e, d);
      ctx.gore.headshot(e.char, d, deathVelocity(e, _dying, this.w.now));
    } else {
      if (blownUp && !DevFlags.explosiveDeaths) this.blastMaim(e, d);
      const opensTrunk = !e.shieldPinned && (d.torso === 'blowout'
        || (!DevFlags.torsoRules && facts && blowsOut(d, e.position.distanceTo(player.position))));
      if (!e.def.machine && !blast && DevFlags.gibbing && opensTrunk) {
        this.platesOff(e, d.dir, 0.9);
        ctx.gore.blowOut?.(e.char, d);
      }
      if (blast) this.blastDeath(e, d, res, blast);
      else if (DevFlags.gibbing && !e.def.machine && !e.shieldPinned && tearsWaist(d, region, force)) this.sever(e, 'abdomen', d, res);
      const twitch = body ? (slowly ? SLOW_TWITCH : SUDDEN_TWITCH) : undefined;
      let seize: SeizeOptions | undefined;
      if (d.deathSeize && !e.def.machine && !e.boss && !blownUp && !e.char.severed.has('abdomen')) {
        // Asked for by the killer (an execution's scripted death): down at once, seizing so.
        seize = d.deathSeize;
      } else if (!e.def.machine && !e.boss && !blownUp && !slowly && !e.char.severed.has('abdomen')) {
        if (d.type === 'shock') {
          seize = rollShockSeize(Math.random) ?? undefined;
        } else if (!AREA_TYPES.has(d.type) && (body?.paralysed || isSpineHit(e, d, region))) {
          seize = rollSpineSeize(Math.random) ?? undefined;
        }
      }
      // Section 14.1: what kills a man all at once drops him where he is. Only a clock gives him time to go.
      if (seize) this.ragdoll(e, d, force, twitch, true, seize);
      else if (!blownUp && !blast && this.takesTime(e, d, force, slowly)) this.ragdoll(e, d, force, twitch, false, undefined, this.lastSeconds(e, d, region, slowly));
      else if (!blownUp && !e.shieldPinned && this.diesOnFeet(e, d, force) && (!body || slowly)) this.collapse(e, d, region, force, slowly, twitch);
      else this.ragdoll(e, d, force, twitch);
      // The Mattock slug throws what it kills whole, further than buckshot (weapons/mattock.ts `slugThrow`), on every screen.
      if (isSlugHit(d) && !e.def.machine && !e.isBoss) {
        const speed = slugThrow(e.position.distanceTo(d.from ?? player.position));
        _v.set(d.dir.x, 0, d.dir.z);
        if (_v.lengthSq() > 1e-6) {
          _v.normalize();
          _v.y = SLUG.throwLift;
          ctx.gore.fling?.(e.char, _v.normalize().multiplyScalar(speed * SLUG.throwMass));
        }
      }
      // The AUGER's round throws what it kills whole down the shot, the same at any range (weapons/auger.ts `augerThrow`): read
      // off the hit's force, which is on the co-op wire, so every screen throws the same. Its fragments are pellets: no throw.
      if (isAugerHit(d) && !e.def.machine && !e.isBoss) {
        _v.set(d.dir.x, 0, d.dir.z);
        if (_v.lengthSq() > 1e-6) {
          _v.normalize();
          _v.y = AUGER.throwLift;
          ctx.gore.fling?.(e.char, _v.normalize().multiplyScalar(augerThrow(d.force) * AUGER.throwMass));
        }
      }
    }

    // The Frame kick and Bellows launch the whole ragdoll on each peer. A hit impulse alone only moves one part.
    if ((d.source === 'frame_kick' || isPunt(d)) && !gibbed && !sliced) {
      ctx.gore.fling?.(e.char, _puntPush.copy(d.dir).multiplyScalar(force), 0.1,
        d.source === 'frame_kick' ? KICK_MAX_SPEED : undefined);
    }

    if (res) res.headshot = headshot;

    const ev: KillEvent = {
      enemy: e,
      damage: pinned ? { ...d, trick: 'shieldPin' } : airborneTarget ? { ...d, trick: 'airborneTarget' } : d,
      headshot: headshot && countsAsHeadshot(d),
      gibbed,
      sliced,
      // A head swelling to burst is off as far as the kill is concerned (gore `headGoing`).
      severedCount: (nuclear ? priorCuts : e.char.severed.size) + (ctx.gore.headGoing?.(e.char) ? 1 : 0),
      playerAirborne: !ctx.player.grounded,
      playerSliding: ctx.player.sliding,
      playerWallRunning: ctx.player.wallRunning,
      playerSpeed: player.speed,
      distance: e.position.distanceTo(player.position),
      explosionId: d.explosionId ?? null,
    };
    // Audio needs his voice after the soldier has left the roster, including on a guest watching somebody else's kill.
    const humanVoice = (e.def.voice.die === 'vox_dying_human' || e.def.voice.die === 'sump_clone_die') && !e.machine && !e.isBoss;
    if (humanVoice) ctx.events.emit('enemy:deathVoice', e);
    // A kick's kill (weapons/melee/kickKill.ts): the owner's grunt from his head, in place of his dying line (one voice a man).
    if (isKickKill(d.source) && !headshot && !gibbed && kickGore?.kind !== 'head' && !splatGore?.head && humanVoice) this.kickGrunt(e);
    // A man who went mortal or down on an earlier frame has had his dying line (audio's `sayDying`): one voice per man.
    else if (!headshot && !splatGore?.head && !e.noLastBreath && !((body?.dyingFrom ?? Infinity) < this.w.now)
      && !seizureVoice(ctx.gore, e)) say(e, this.w, e.def.voice.die, 0.7);
    this.dying = false;
    // A guest's own kills are told to its own game by the co-op world, once it knows whose they were (net/world/hits.ts).
    if (facts) ctx.events.emit('enemy:killed', ev);
    if (e.dyingKind === 'none') this.m.retire(e);
    else this.m.holdForDeath(e);
  }

  /**
   * The dying grunt of a man a kick killed (`kick_kill_grunt`, one of the owner's two takes), from his head, at his kind's
   * pitch bent half as far as the pain grunts bend it. Only a man with a human voice who is not burning (a burning man's voice
   * is the burn voices'); every other kind keeps its own dying sound.
   */
  private kickGrunt(e: Enemy): void {
    if (burnMuted(e)) return;
    const head = e.char.bones[B.head];
    if (head) head.getWorldPosition(_gruntAt);
    else _gruntAt.copy(e.center);
    this.w.ctx.audio.play('kick_kill_grunt', { position: _gruntAt, volume: 1, pitch: 1 + (e.def.voice.pitch - 1) * 0.5 });
  }

  /** The roll of a flying kick's kill on this man (kickGore.ts), or null: drawn from his uid, so every screen rolls the same. */
  private kickGoreRolled(e: Enemy, d: DamageInfo): KickGore | null {
    if (!DevFlags.gibbing || !tearsOnKill(d.source) || e.def.machine || e.isBoss || e.boss) return null;
    return rollKickGore(d.source, kickGoreRoll(e.uid), DevFlags.kickGore);
  }

  /** The packed roll, for a guest's own guess at a death (`guessKill`). */
  private kickGoreOf(e: Enemy, d: DamageInfo): number {
    return packKickGore(this.kickGoreRolled(e, d));
  }

  /**
   * Finds the wall plane for a lethal `wallSplat` hit along `d.dir` from the body (same probe as `WallHolds.start`),
   * falling back to `d.point` and `-d.dir` when no wall collider is in reach (e.g. unit tests or a guest replica slightly offset).
   */
  private probeSplatWall(e: Enemy, d: DamageInfo, wallPoint: THREE.Vector3, wallNormal: THREE.Vector3): void {
    const { gore, physics } = this.w.ctx;
    if (!gore.centerOf?.(e.char, _splatFrom)) _splatFrom.copy(d.point);
    _splatDir.set(d.dir.x, 0, d.dir.z);
    if (physics?.raycastInto && _splatDir.lengthSq() > 1e-6) {
      _splatDir.normalize();
      _splatFrom.addScaledVector(_splatDir, -0.3);
      if (physics.raycastInto(_splatFrom, _splatDir, KICK_RULES.splat.probe + 0.3, CG.World, _splatRay)
        && Math.abs(_splatRay.normal.y) < KICK_RULES.splat.wallNormalY) {
        wallPoint.copy(_splatRay.point);
        wallNormal.copy(_splatRay.normal);
        return;
      }
    }
    wallPoint.copy(d.point);
    wallNormal.copy(d.dir).negate();
    if (wallNormal.lengthSq() > 1e-6) wallNormal.normalize();
    else wallNormal.set(0, 0, 1);
  }

  /**
   * A lethal wall splat (`wallSplat`): never full-gibs. Paints the big speed-scaled blood splatter and spray burst on the wall,
   * drops the body into a ragdoll at the wall (force 0 so it does not push through), and applies the rolled speed-scaled extra
   * damage (head burst, 1–2 limbs knocked off bouncing back off the wall, or a waist split at high speed).
   */
  private wallSplatDeath(
    e: Enemy,
    d: DamageInfo,
    speed: number,
    wallPoint: THREE.Vector3,
    wallNormal: THREE.Vector3,
    splat: KickSplatGore,
    twitch: number | undefined,
  ): void {
    const { ctx } = this.w;
    ctx.fx.kneeTrailStop?.(e.char);
    e.blood = 1;
    e.char.setBloodiness(1);
    paintWallSplatter(ctx, wallPoint, wallNormal, speed);
    this.ragdoll(e, d, 0, twitch);
    applyWallSplatDamage(ctx, e.char, wallPoint, wallNormal, speed, splat, {
      severAt: e.def.severAt,
      limbHp: e.limbHp,
      onHeadBurst: () => this.throwHelmet(e, d),
    });
    this.updateMaim(e);
  }

  /**
   * A flying kick's kill (kickGore.ts, owner 2026-12-06): a thick blood puff at the boot, then the outcome. The chest is
   * punched through before he is thrown (gore `blowOut`, as a big round's kill does); the throw is the kick's own
   * (`ragdoll`); the head bursts and the limbs come off after it, the limbs flung on along the throw so they fly with him.
   * Then his body is watched in flight for its blood trail and wall splat (`KickKills`). Every screen runs it
   * from the kill, with the host's roll.
   */
  private kickGoreDeath(e: Enemy, d: DamageInfo, force: number, gore: KickGore, twitch: number | undefined): void {
    const { ctx } = this.w;
    const g = ctx.gore;
    _kgDir.copy(d.dir);
    if (_kgDir.lengthSq() < 1e-6) _kgDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    _kgDir.normalize();
    // The puff at the boot: thicker than any kick's hit, out along the kick (the boot is a metre from the eye: a cloud on the
    // contact itself filled the view red for a second and hid the body).
    _v.copy(d.point).addScaledVector(_kgDir, 0.35);
    ctx.fx.bloodPuff?.(_v, _kgDir, 1, 1.1, 'blowout');
    ctx.fx.bloodHit(_v, _kgDir, 1.6);
    e.blood = 1;
    e.char.setBloodiness(1);
    ctx.audio.play('gib_squelch', { position: d.point, volume: 0.75, pitchJitter: 0.1 });

    const chest = gore.kind === 'chest' || gore.kind === 'mix';
    if (chest && g.blowOut && !e.char.severed.has('abdomen')) {
      // Through him along the kick, front to back: in at the front of his chest.
      const hit = _kgHit;
      hit.amount = d.amount;
      hit.type = d.type;
      hit.source = d.source;
      hit.force = force;
      hit.bone = B.chest;
      hit.region = 'chest';
      hit.torso = undefined;
      hit.dir.set(_kgDir.x, Math.min(0, _kgDir.y) * 0.3, _kgDir.z).normalize();
      const bone = e.char.bones[B.chest];
      if (bone) {
        bone.updateWorldMatrix(true, false);
        hit.point.setFromMatrixPosition(bone.matrixWorld).addScaledVector(hit.dir, -0.16 * (e.char.rig.height / 1.85));
      } else hit.point.copy(d.point);
      this.platesOff(e, hit.dir, 0.9);
      g.blowOut(e.char, hit);
    }

    // The speed he leaves at, which the pieces keep: the throw `ragdoll` gives him (read before gore has him), held to its cap.
    const cap = this.kickThrowOf(e, d, _kgVel, true);
    if (cap > 0 && _kgVel.lengthSq() > cap * cap) _kgVel.setLength(cap);
    else if (cap <= 0) _kgVel.copy(_kgDir).multiplyScalar(12);
    this.ragdoll(e, d, force, twitch);

    if (gore.kind === 'head' && !e.char.severed.has('head')) {
      this.throwHelmet(e, d);
      g.headshot(e.char, d, undefined, 'burst');
    }
    if (gore.limbs !== 0) {
      for (const region of limbsOf(gore.limbs, _kgLimbs)) {
        if (!e.limbHp.has(region) || e.char.severed.has(region)) continue;
        const cut = g.sever(e.char, e.def.severAt?.[region] ?? region, d, _kgVel);
        if (!cut) continue;
        for (const r of cut.regions) e.limbHp.delete(r);
        ctx.audio.play('limb_sever', { position: cut.stump, pitchJitter: 0.08 });
        ctx.fx.bloodJet(cut.stump, _kgDir, 1);
        // Flung on with him, a little faster and spread out, so it reads as torn off by the kick.
        if (cut.limb && g.holdPart) {
          _kgLimbV.copy(_kgVel).multiplyScalar(1.05 + Math.random() * 0.15);
          _kgLimbV.x += (Math.random() - 0.5) * 5;
          _kgLimbV.y += 1.5 + Math.random() * 2.5;
          _kgLimbV.z += (Math.random() - 0.5) * 5;
          g.holdPart(cut.limb, null, _kgLimbV);
        }
      }
    }
    this.updateMaim(e);
    this.kickKills.watch(e.char, e.uid, e.def.severAt);
  }

  /** What the ring left of a body it killed. The ragdoll takes whatever comes after this. */
  private blastDeath(e: Enemy, d: DamageInfo, res: DamageResult | null, blast: BlastRoll): void {
    const rule = OUTCOMES[blast.outcome];
    if (blast.outcome === 'waist' && DevFlags.gibbing && this.cuts < BLAST.cuts) {
      this.cuts++;
      this.sever(e, 'abdomen', d, res);
    }
    this.tear(e, d, res, rule);
    if (blast.outcome === 'flesh') this.open(e, d);
    if (rule.fire !== undefined) {
      this.char(e, 1);
      if (DevFlags.fire) this.w.ctx.gore.burnOn?.(e.char, e.def.fireproof);
    }
  }

  /** Its skin chars to `amount`, never back. */
  private char(e: Enemy, amount: number): void {
    e.charred = Math.min(1, Math.max(e.charred, e.char.burn ?? 0, amount));
    e.char.setBurn?.(e.charred);
  }

  /**
   * Dead by fire, or dead while burning: charred however fast it went, and the corpse burns on, then smoulders
   * (gore/fire.ts). Before the death is picked, so what that death throws off burns too. Not a boss, whose death is its own
   * show, nor a body the Lance is about to take apart.
   */
  private burnsOn(e: Enemy, d: DamageInfo): void {
    if (!DevFlags.fire || e.isBoss || d.vaporize) return;
    const byFire = d.type === 'fire';
    if (!byFire && e.burning <= 0 && d.load !== 'pyro') return;
    if (byFire && !e.def.fireproof) this.char(e, FIRE_DEATH_CHAR);
    this.w.ctx.gore.burnOn?.(e.char, e.def.fireproof);
  }

  /** With explosive deaths off, what would have been a gib leaves a thrown body short of a limb or two. */
  private blastMaim(e: Enemy, d: DamageInfo): void {
    if (e.def.machine) return;
    for (let i = 0; i < 2; i++) {
      const region = pick(BLAST_LIMBS);
      if (e.limbHp.has(region) && !e.char.severed.has(region)) this.sever(e, region, d, null);
    }
  }

  /**
   * It needs its legs under it and a hit too light to knock them away. A body gore has on its feet on its muscles (catching
   * its balance, or losing it) counts since the gore update's R4: its death carries on from the reaction it was in, where it
   * used to drop on the frame (`?carry=0`).
   */
  private diesOnFeet(e: Enemy, d: DamageInfo, force: number): boolean {
    const standing = (e.downed || e.physical) && DevFlags.carry && this.w.ctx.gore.downed(e.char)?.standing === true;
    return DIES_ON_FEET.has(d.type) && !d.ragdollTorque && force <= DIES_ON_FEET_FORCE && e.maim.legs === 2 && (!(e.downed || e.physical) || standing) && e.rising <= 0
      && (!e.airborne || standing) && !e.pinned && !e.def.machine;
  }

  /** Shot dead standing up: it takes a moment to go, and goes on taking rounds on the way. */
  private collapse(e: Enemy, d: DamageInfo, region: GoreRegion, force: number, slowly: boolean, twitch: number | undefined): void {
    const o = this.m.collapseOptions;
    o.burst = d.type === 'bullet' && inBulletBurst(this.w.now - e.lastBulletAt);
    o.duration = slowly ? rand(BLEED_COLLAPSE_MIN, BLEED_COLLAPSE_MAX) : rand(COLLAPSE_MIN, COLLAPSE_MAX);
    o.twitch = twitch;
    deathVelocity(e, o.velocity, this.w.now);
    o.strength = this.strengthOf(e);
    if (AREA_TYPES.has(d.type)) o.hit = undefined;
    else {
      const hit = this.m.collapseHit;
      hit.bone = d.bone ?? REGION_BONE[region] ?? 0;
      hit.point.copy(d.point);
      hit.dir.copy(d.dir);
      hit.force = force;
      // The death drive is also used by special scenes. Only pass a bias for
      // ordinary gameplay, and always erase the previous value in this slot.
      hit.across = undefined;
      if (DevFlags.directionalFalls && d.type === 'bullet' && !d.source?.startsWith('execute_') && !d.headBurst) {
        const x = d.surface?.part === -1 ? d.surface.point.x :
          (d.point.x - e.position.x) * Math.cos(e.yaw) - (d.point.z - e.position.z) * Math.sin(e.yaw);
        hit.across = x / Math.max(0.05, e.char.rig.height * 0.11);
      }
      o.hit = hit;
    }
    this.w.ctx.gore.collapse(e.char, o);
  }

  /** In between: a man killed by rounds or by bleeding goes over his own way and is not done the moment he is dead (`throes.ts`). */
  private takesTime(e: Enemy, d: DamageInfo, force: number, slowly: boolean): boolean {
    if (DevFlags.recovery !== 'between' || e.def.machine || e.boss || e.isBoss || e.shieldPinned || e.pinned || (profileOf(e)?.pain ?? 0) <= 0) return false;
    if (slowly && e.burning <= 0) return !e.airborne || this.w.ctx.gore.downed(e.char) !== null;
    if (AREA_TYPES.has(d.type) || d.type === 'melee' || d.type === 'slash' || d.vaporize || d.ragdollTorque || d.headBurst || d.source?.startsWith('execute_')) return false;
    const held = this.w.ctx.gore.downed(e.char) !== null;
    return force <= DYING_FORCE && e.maim.legs !== 1 && !e.char.severed.has('abdomen') && (held || !e.airborne);
  }

  private lastSeconds(e: Enemy, d: DamageInfo, region: GoreRegion, slowly: boolean): NonNullable<RagdollOptions['dying']> {
    const o = this.dyingOptions;
    o.dir.copy(d.dir);
    // Whatever his body still does, nobody may take it for a man in the fight: his gun goes the moment he does.
    const outpost = this.m.outpost, s = outpost ? soldierOf(e) : null;
    if (s && s.weapon !== 'none') outpost!.dropWeapon(s, false);
    if (slowly) {
      o.kind = 'faint';
      o.point = null;
      return o;
    }
    o.bone = d.bone ?? REGION_BONE[region] ?? 0;
    o.point = this.dyingAt.copy(d.point);
    const { zone } = resolveZone(e.char.bones[o.bone], o.bone, region, d.point, d.dir, e.char.rig.height / 1.85, _seizeZone);
    o.kind = throesOf(zone, this.m.outpost?.wounds.bodyOf(e)?.count ?? 1, Math.random);
    return o;
  }
  private readonly dyingAt = new THREE.Vector3();
  private readonly dyingOptions: NonNullable<RagdollOptions['dying']> = { kind: null, bone: 0, point: null, dir: new THREE.Vector3() };

  ragdoll(e: Enemy, d: DamageInfo | null, force: number, twitch?: number, limp = false, seize?: SeizeOptions, dying?: RagdollOptions['dying']): void {
    const { ctx } = this.w;
    if (d) {
      const bone = d.bone ?? REGION_BONE[d.region ?? 'chest'] ?? 0;
      _v.copy(d.dir).multiplyScalar(force);
      const lift = KICK_SOURCES.has(d.source)
        ? (d.source === 'diveKick' || d.source === 'tornado' ? 0.30 : d.source === 'legSweep' ? 0.34
          : d.source === 'sideKick' || d.source === 'kickBoost' ? 0.12 : d.source === 'kickDash' ? 0.15
            : d.source === 'kickSide' ? 0.18
              : d.source === 'kickKnee' ? 0.1 : d.source === 'flyingKnee' || d.source === KNEE_SOLO_SOURCE ? FLYING_KNEE.lift : 0.24)
        : d.ragdollTorque ? 0.28 : 0.15;
      _v.y += force * lift;
      this.m.ragdollOptions.impulses![0]!.bone = bone;
      this.m.ragdollOptions.impulses![0]!.point.copy(d.point);
      this.m.ragdollOptions.impulses![0]!.impulse.copy(_v);
      this.m.ragdollOptions.impulses![0]!.torque = d.ragdollTorque;
    } else {
      this.m.ragdollOptions.impulses![0]!.impulse.set(0, 0, 0);
      this.m.ragdollOptions.impulses![0]!.torque = undefined;
    }
    deathVelocity(e, this.m.ragdollOptions.velocity!, this.w.now);
    if (d?.nukeSpeed) this.m.ragdollOptions.velocity!.copy(d.dir).setLength(d.nukeSpeed);
    // Every kick throws what it kills whole, as it throws the living (`spartaKick`, `kickedDown`): the owner's "we should be
    // able to kick dead ragdolls", plan 3.10. A kill in the air is thrown as the juggle would have thrown him.
    const cap = d && KICK_SOURCES.has(d.source) && !e.def.machine && !e.isBoss ? this.kickThrowOf(e, d, _kickThrow, true) : 0;
    if (cap > 0) {
      this.m.ragdollOptions.throw = _kickThrow;
      this.m.ragdollOptions.maxThrow = cap;
    } else this.m.ragdollOptions.throw = this.m.ragdollOptions.maxThrow = undefined;
    this.m.ragdollOptions.twitch = twitch;
    this.m.ragdollOptions.limp = limp;
    this.m.ragdollOptions.seize = seize;
    this.m.ragdollOptions.dying = dying;
    ctx.gore.ragdoll(e.char, this.m.ragdollOptions);
    if (d?.source === 'kickAxe' && cap > 0 && _kickThrow.y < 0) ctx.gore.rebound?.(e.char, AXE_KICK.rebound);
    if (cap > 0 && d?.source === 'flyingKnee') ctx.fx.kneeTrail?.(e.char);
    // Killed by the sweep or the hook: his feet go out from under him as a living man's would (`feetOut`).
    const feet = cap > 0 && d ? feetOutOf(d) : null;
    if (feet && _kickThrow.lengthSq() > 0) {
      const w = clamp(1 - e.def.mass * 0.45, 0.5, 1);
      _kickDir.set(_kickThrow.x, 0, _kickThrow.z);
      if (_kickDir.lengthSq() > 1e-8) ctx.gore.sweepFeet?.(e.char, _kickDir.normalize(), feet.feet * w * forceRatio(d!), feet.counter * w, feet.thigh);
    }
  }

  /** Non-lethal hits always answer, on the same frame. This is the first game's biggest missing feel. */
  private react(e: Enemy, d: DamageInfo, region: GoreRegion, amount: number, res: DamageResult, throws = false): void {
    this.reactBody(e, d, region, amount, res, throws);
    if (!res.blocked && amount > 0 && d.type === 'bullet') e.lastBulletAt = this.w.now;
    // Wait for the actual stagger / KO choice. A guest showing somebody else's hit never emits enemy:hit.
    if (e.alive && (burnHuman(e) || isEliteId(e.id))) this.w.ctx.events.emit('enemy:pained', { enemy: e, damage: d, result: res });
  }

  private reactBody(e: Enemy, d: DamageInfo, region: GoreRegion, amount: number, res: DamageResult, throws: boolean): void {
    this.reconcileGore(e);
    const char = e.char;
    const frac = clamp(amount / e.maxHealth, 0, 1);
    const loss = res.blocked ? 0 : frac;
    if (loss >= e.fallDamage || this.w.now - e.fallDamageAt > FALL_MEMORY) {
      e.fallDamage = loss;
      e.fallDamageAt = this.w.now;
    }
    const bone = d.bone ?? (e.def.machine ? DroneBone.body : REGION_BONE[region] ?? 0);
    const armoured = res.blocked;
    const flinch = flinchSize(frac, e.def.machine === true, d.force || DEFAULT_FORCE[d.type], d.type);
    const profile = profileOf(e);

    // A body with a profile, on its feet, flinches in `respond`. A downed body is owned by ragdoll physics
    // (`hitWhileDown`), so never fire `anim.flinch` onto its inactive animator.
    if (!profile && !e.downed) char.anim.flinch(bone, d.dir, flinch, d.point);
    char.hitFlash(armoured ? 0.35 : clamp(0.55 + frac * 2, 0.55, 1));
    if (!armoured && d.type !== 'fire' && d.type !== 'shock' && !e.def.machine) {
      const hasMap = (char.bloodMapLayer ?? 0) > 0;
      const add = (hasMap
        ? (d.type === 'explosive' ? 0.32 : d.type === 'pellet' ? 0.1 : isSmallArm(d) ? 0 : 0.05 * frac)
        : (0.04 + frac * 0.45)) + (shredOf(d.source)?.wet ?? 0);
      if (add > 0) {
        e.blood = Math.min(1, e.blood + add);
        char.setBloodiness(e.blood);
      }
    }

    let pushForce = d.force || DEFAULT_FORCE[d.type];
    // Held by the suit: a shove, whatever it was. A guest goes by the host's word on it (`throws`).
    if (e.def.suit && d.type === 'explosive' && (this.facts ? this.suitHolds : !throws)) pushForce *= SUIT_SHOVE;
    // The firehose (weapons/hose.ts): a hosing gun's push builds on a body it keeps hitting, and its hits rock harder.
    const hose = armoured ? undefined : hoseOf(d.source);
    const hoseLevel = hose ? HOSE.hit(e.char, hose, this.w.now) : 0;
    if (hose) pushForce *= 1 + (e.downed ? hose.body : hose.react) * hoseLevel;
    e.pressure = Math.min(1, e.pressure + 0.22 + frac);
    if (d.source === BELLOWS.source && (isPunt(d) || isSeize(d))) {
      if (e.pinned) dropOff(e);
      if (isSeize(d)) this.seize(e, d, profile);
      else this.punt(e, d, profile, pushForce, amount);
      return;
    }
    if (d.source === HOP_SOURCE) {
      this.hop(e, d);
      return;
    }
    if (d.source === BOWL_SOURCE) {
      this.bowled(e, d, profile, amount);
      return;
    }
    if (d.source === SPLAT_SOURCE) {
      this.splatted(e, d, profile);
      return;
    }
    if (KICK_SOURCES.has(d.source)) {
      const scale = kickScale(d.source);
      if (d.source === 'kickAxe' && !e.downed) {
        // A standing opponent reels under the heel and stays available for the next strike.
        if (profile) {
          this.stagger(e, AXE_KICK.stagger, d.dir, 0.62, bone, profile.reel);
          this.found.level = 'stagger';
          this.found.strength = 0.62;
        }
        return;
      }
      if (e.downed) {
        // In the air: the juggle or the launch (plan 3.13, 3.14), the whole body thrown.
        if (this.juggled(e, d)) return;
        _kickDir.copy(d.dir);
        _kickDir.y = Math.max(_kickDir.y, 0.28);
        if (_kickDir.lengthSq() > 1e-6) _kickDir.normalize();
        this.hitWhileDown(e, d, bone, pushForce * 1.35 * Math.min(scale, 1.3), frac, _kickDir);
        // On the floor: he slides and rolls off along the kick (plan 3.10), where he used to take one weak push.
        this.kickedOnFloor(e, d);
        return;
      }
      if (profile) {
        if (e.pinned) dropOff(e);
        if (d.source === 'legSweep') this.legSweep(e, d, profile);
        else this.spartaKick(e, d, profile, scale);
        return;
      }
      const hLen = Math.hypot(d.dir.x, d.dir.z);
      const hx = hLen > 1e-4 ? d.dir.x / hLen : 0;
      const hz = hLen > 1e-4 ? d.dir.z / hLen : 0;
      const shove = (e.isBoss ? 1.2 : 7.5 * clamp(1 - e.def.mass * 0.5, 0.35, 1)) * scale;
      e.push.x += hx * shove;
      e.push.z += hz * shove;
      unmoved(e, this.w.now, hx * shove, hz * shove);
      if (e.pinned) dropOff(e);
      e.poise += amount * 1.5 * scale;
      if (e.poise >= e.def.poise * e.maxHealth) {
        e.poise = 0;
        this.stagger(e, 0.65);
      }
      return;
    }
    if (e.downed) {
      // Catching its balance, a round costs it what it took of its health, and one in the head more than it has: it goes over.
      this.hitWhileDown(e, d, bone, pushForce, region === 'head' && !armoured ? HEAD_COST : frac);
      return;
    }
    // Getting up runs on keys from the root. Moved under it, the feet would slide.
    // Normalize horizontal shot direction so elevated shots still knock back along the true shot heading.
    const slashScale = d.type === 'slash' ? SLASH_STAND_FORCE : 1;
    const shove = e.rising > 0 ? 0 : clamp((pushForce / e.def.hp) * SHOVE_GAIN, 0, SHOVE_MAX) * slashScale * (e.isBoss ? 0.1 : 1);
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    const hx = hLen > 1e-4 ? d.dir.x / hLen : 0;
    const hz = hLen > 1e-4 ? d.dir.z / hLen : 0;
    // The round's own shove, by its own force, and the hose's on top of it, which only builds while the spray keeps landing.
    const base = hose ? clamp((d.force / e.def.hp) * SHOVE_GAIN, 0, SHOVE_MAX) : shove;
    const extra = hose && e.rising <= 0 && !e.isBoss ? hoseShove(hose, hoseLevel, e.def.hp, e.push.x * hx + e.push.z * hz) : 0;
    const total = e.rising > 0 ? 0 : base + extra;
    e.push.x += hx * total;
    e.push.z += hz * total;
    unmoved(e, this.w.now, hx * total, hz * total);

    if (e.pinned) dropOff(e);

    // TIAMAT is the ONLY entity allowed to ragdoll a Juggernaut on regular melee (`ally_tiamat_melee`).
    // Player weapons, kicks, blasts, and all other sources still see `profileOf(juggernaut) === null`.
    if (e.def.id === 'juggernaut' && d.source === 'ally_tiamat_melee') {
      this.tiamatJuggernautRagdoll(e, d);
      return;
    }

    if (profile) {
      // A hit spoils his aim (R3b): decided here alone, by the machine that decides the hit.
      if (this.facts && DevFlags.aimspoil && profile.pain > 0 && ROUNDS.has(d.type)) this.spoilAim(e, region, flinch, frac, armoured);
      this.carryHurt(e, profile);
      this.respond(e, d, profile, region, amount, pushForce, bone, res, throws, flinch);
      // A stagger may have just handed the body to physics. Only now can the
      // new injury enter the gait without contaminating the velocity probe.
      if (Gore6.support && STAND_PASS && STRENGTH_PASS && DevFlags.catchBalance && DevFlags.clutch &&
          !armoured && amount > 0 && ROUNDS.has(d.type) && !d.source?.startsWith('execute_')) this.loadLegs(e);
      return;
    }
    e.poise += amount;
    if (e.poise >= e.def.poise * e.maxHealth) {
      e.poise = 0;
      this.stagger(e, d.type === 'explosive' ? 0.75 : 0.5);
    } else if (!armoured && amount > 0) this.cryOut(e);
  }

  private readonly adjusting: Enemy[] = [];

  /** Keep both legs' damage even when the signed limp cancels, including
   * campaign wounds. A limping soldier can have one usable leg but two feet. */
  private loadLegs(e: Enemy): void {
    const anim = e.char.anim;
    if (!anim.loadLegs || e.downed || e.rising > 0 || e.frozen > 0 || e.airborne || e.entrance !== 'none' ||
        e.scriptedNpc || e.eliteBody?.scripted || e.isBoss || e.def.footfall?.impulse || e.carried || e.pinned || !e.maim.legs) return;
    const seen = this.m.localView(e);
    if (!seen.inView || seen.lod !== 0 || seen.dist > SWAY.range) return;
    const list = this.adjusting;
    let kept = 0, held = false;
    for (let i = 0; i < list.length; i++) {
      const other = list[i]!;
      if (!other.alive || !other.char.anim.adjustingFooting) continue;
      list[kept++] = other;
      if (other === e) held = true;
    }
    list.length = kept;
    if (!held && list.length >= SWAY.max) return;
    const s = this.strengthOf(e);
    const left = Math.max(1 - s.legL, legLooks(e, 'legL', 'shinL', 'footL'));
    const right = Math.max(1 - s.legR, legLooks(e, 'legR', 'shinR', 'footR'));
    const hurt = 1 - Math.min(s.trunk, e.health / e.maxHealth);
    if (anim.loadLegs(left, right, hurt) && !held) list.push(e);
  }

  /** Bodies with a part on physics, for the budget. */
  private readonly swaying: Enemy[] = [];
  /** How many bodies have a struck part on physics right now. */
  get swayCount(): number {
    const list = this.swaying;
    for (let i = list.length - 1; i >= 0; i--) if (!list[i]!.alive || list[i]!.char.anim.swaying !== true) list.splice(i, 1);
    return list.length;
  }

  /** The struck part goes onto physics, for a body near enough to see it on and while there is room (`SWAY`). */
  private swayPart(e: Enemy, region: GoreRegion, d: DamageInfo, bone: number, size: number): void {
    const anim = e.char.anim;
    if (!DevFlags.sway || !anim.sway) return;
    // By this screen's own eye: on a co-op host `e.dist` and `e.inView` are from the player the enemy is after, and one
    // beside the host that hunts a far guest got only the animated flinch.
    const seen = this.m.localView(e);
    if (seen.lod !== 0 || !seen.inView || seen.dist > SWAY.range) return;
    if (this.swayCount >= SWAY.max && !this.swaying.includes(e)) return;
    if (!this.swaying.includes(e)) this.swaying.push(e);
    const arm = isArmRegion(region);
    const leg = isLegRegion(region);
    if (arm) anim.sway(region.endsWith('L') ? 'armL' : 'armR', d.dir, size, bone);
    else if (region === 'head') anim.sway('head', d.dir, size, bone);
    else anim.sway('trunk', d.dir, leg ? size * SWAY.legShare : size, leg ? B.spine : bone);
  }

  /** A round shakes his aim, and puts back the wind-up of an attack he is in the middle of (`SPOIL` in reactions.ts). */
  private spoilAim(e: Enemy, region: GoreRegion, size: number, share: number, stopped: boolean): void {
    const add = shakenBy((region === 'armR' || region === 'forearmR' || region === 'handR') && e.maim.gunArm, size, share, stopped);
    // An Elite's aim takes far less of it (outpost/elite).
    e.shaken = Math.min(1, e.shaken + add * (isEliteId(e.id) ? ELITE_SPOIL : 1));
    if (e.attackPhase !== 'windup' || e.attackLate >= SPOIL.late) return;
    const late = Math.min(SPOIL.late - e.attackLate, SPOIL.late * Math.min(1, add));
    e.attackLate += late;
    e.attackWindup += late;
  }

  /**
   * How the body carries itself after this hit (R2): hurt by what is left of its health, limping by its weaker leg. A man
   * with anatomy keeps his own (his wounds hunch him, hold his worst wound and beat his limp: wounds/index.ts).
   */
  private carryHurt(e: Enemy, profile: ReactionProfile): void {
    const anim = e.char.anim;
    if (!anim.setHurt || this.m.outpost?.wounds.bodyOf(e)) return;
    if (!DevFlags.clutch) {
      anim.setHurt(0, 0);
      return;
    }
    const left = e.health / e.maxHealth;
    const hurt = profile.pain > 0 ? clamp((CLUTCH.hurtFrom - left) / (CLUTCH.hurtFrom - CLUTCH.hurtFull)) * profile.pain : 0;
    const s = this.strengthOf(e);
    // By what each leg has lost, and by what it looks like it has lost, whichever is more: + is the left.
    const l = Math.max(1 - s.legL, legLooks(e, 'legL', 'shinL'));
    const r = Math.max(1 - s.legR, legLooks(e, 'legR', 'shinR'));
    anim.setHurt(hurt, e.maim.legs < 2 ? 0 : l > r ? l : r > l ? -r : 0);
  }

  private cryOut(e: Enemy): void {
    if (this.w.now < e.painAt) return;
    e.painAt = this.w.now + (e.isBoss ? BOSS_PAIN_GAP : rand(PAIN_GAP, PAIN_GAP * 2));
    // A soldier's cry is the owner's pain grunt, played from his `enemy:hit` (audio/hitGrunts.ts), not this synth bark.
    if (!burnHuman(e)) say(e, this.w, e.def.voice.pain, 0.6);
  }

  /** The rule in reactions.ts, carried out. */
  private respond(e: Enemy, d: DamageInfo, profile: ReactionProfile, region: GoreRegion, amount: number, force: number, bone: number, res: DamageResult, throws: boolean, flinch: number): void {
    const anim = e.char.anim;
    const armoured = res.blocked;
    // A co-op guest's own hit (drawn here now, or being decided on the host): both machines roll the same for it.
    const r = chooseReaction(e, d, profile, region, amount, force, this.w.now, d.claim ? reactionSeed(d.claim, e.uid) : 0);
    // Only a head hit goes to the floor through the cooldown or a get-up (`chooseReaction`), where anything else flinches.
    const early = r.level === 'felled' && (this.w.now < e.reactAt || e.rising > 0);
    const must = this.m.outpost?.wounds.mustFall(e) || (throws && e.maim.legs > 0);
    if (must) mustFall(r, d);
    else if (d.source === 'fists' && d.force <= WEAPONS.fists.force) {
      // A lead jab snaps the head back and leaves room for another punch. Heavy blows use the normal knockdown roll.
      r.level = 'flinch';
      r.knockout = r.tripped = false;
    } else if (this.suitHolds && d.type === 'explosive') {
      // A bomb suit that is holding: he rocks on his feet, however near it was. Never thrown, never on the floor.
      r.level = 'stagger';
      r.strength = Math.min(r.strength, SUIT_ROCK);
      r.knockout = r.tripped = false;
    }
    const told = this.told;
    if (told) {
      // The host's body did this, so this one does: its own dice above only kept its shock in step.
      r.level = told.level;
      r.strength = told.strength;
      r.knockout = told.knockout;
      r.tripped = told.tripped;
    }
    const found = this.found;
    found.level = r.level;
    found.strength = r.strength;
    found.knockout = r.knockout;
    found.tripped = r.tripped;
    // Ice cannot stumble, and a body still arriving is on somebody else's clock.
    const held = e.frozen > 0 || e.entrance !== 'none';
    const headDown = KNOCK_PASS && !held && r.level === 'felled' && region === 'head';
    const riseDown = STRUGGLE_PASS && !held && r.level === 'felled' && e.rising > 0;
    const floors = headDown || riseDown;
    if (held) {
      if (!floors) anim.flinch(bone, d.dir, flinch, d.point);
      return;
    }
    const felt = profile.pain > 0;
    // A helmet stop or grazing head wound can ring his bell even during the stagger cooldown.
    if (felt && region === 'head' && bone !== B.neck && !AREA_TYPES.has(d.type)
      && !res.killSoon && !res.doomed && (r.level !== 'flinch' || res.helmet || (this.m.outpost?.wounds.bodyOf(e)?.ringingUntil ?? 0) > this.w.now)) {
      res.headStun = true;
    }
    const blast = d.type === 'explosive';
    const slash = d.type === 'slash';
    const burst = !armoured && amount > 0 && d.type === 'bullet' && inBulletBurst(this.w.now - e.lastBulletAt);
    const hasWounds = Boolean(this.m.outpost?.wounds.bodyOf(e));
    if (r.level === 'flinch' && e.physical) {
      // On its muscles and still fighting (stage 4a): the round lands on the body, costs it what it took of its health, and
      // the animation it follows takes the flinch and the hand to the wound. No struck part on springs: the real body is it.
      let hold = 0;
      let guard = 0;
      if (felt && !armoured && DevFlags.clutch && this.w.now >= e.clutchAt && amount >= e.maxHealth * CLUTCH.share) {
        e.clutchAt = this.w.now + CLUTCH.gap;
        const share = clamp(amount / e.maxHealth);
        if (blast || region === 'head') guard = CLUTCH.guard + share;
        else if (!hasWounds) hold = Math.min(CLUTCH.most, CLUTCH.seconds + share * CLUTCH.perShare);
      }
      const ledForce = slash ? force * SLASH_STAND_FORCE : force;
      const ledCost = clamp(amount / e.maxHealth) * (slash ? SLASH_STAND_COST : 1);
      this.hitLed(e, d, bone, ledForce, ledCost, reactOf(bone, d, armoured, flinch, hold, guard, burst, CLUTCH.delay));
      if (!armoured) this.cryOut(e);
      return;
    }
    if (r.level === 'flinch') {
      anim.flinch(bone, d.dir, flinch, d.point);
      if (ROUNDS.has(d.type)) this.swayPart(e, region, d, bone, flinch);
      if (!armoured) this.cryOut(e);
      // Hurt enough to notice, a hand goes to it a moment after the flinch, even though he fights on.
      if (felt && !armoured && DevFlags.clutch && this.w.now >= e.clutchAt && amount >= e.maxHealth * CLUTCH.share) {
        e.clutchAt = this.w.now + CLUTCH.gap;
        const share = clamp(amount / e.maxHealth);
        if (blast || region === 'head') anim.guard?.(CLUTCH.guard + share);
        else if (!hasWounds) anim.holdWound?.(bone, d.point, Math.min(CLUTCH.most, CLUTCH.seconds + share * CLUTCH.perShare), CLUTCH.delay);
      }
      return;
    }
    if (felt && !armoured && !burnHuman(e) && !(res.headStun && isEliteId(e.id))) say(e, this.w, e.def.voice.pain, 0.7);
    const reactAt = e.reactAt;
    e.reactAt = this.w.now + profile.cooldown;
    if (r.level === 'thrown' || r.level === 'felled') {
      // Never fire `anim.flinch` / `swayPart` / `guard` before a knockdown attempt: `measureAnimVelocity` steps the
      // animator by 1/90 s and would bake those 1-frame animator kicks into the ragdoll's initial rigid-body velocities.
      const drops = riseDown && region !== 'head';
      const entryForce = AREA_TYPES.has(d.type) ? undefined : force;
      // Under the balancer (`?balancer=1`), heavy knockbacks (non-KO, non-rising, grounded, visible) enter active ragdoll
      // dynamically so the enemy reels on real physics instead of toppling. Without it there is no stagger animation here
      // for the body to follow, so it is knocked down, as before 22 November.
      let posture: KoPosture | undefined;
      if (DevFlags.seize && !e.def.machine && !e.boss) {
        const body = this.m.outpost?.wounds.bodyOf(e) ?? null;
        const seed = d.claim ? reactionSeed(d.claim, e.uid) : 0;
        const roll = seed ? seedUnit(seed, 1) : Math.random();
        const tie = seed ? seedUnit(seed, 2) : Math.random();
        const side = fencingSideFromHit(e.yaw, d.dir, tie);
        if (d.type === 'shock') {
          posture = { kind: 'shock', side };
        } else if (body?.paralysed || (!AREA_TYPES.has(d.type) && isSpineHit(e, d, region))) {
          posture = { kind: 'spine', side };
        } else if (
          felt
          && (r.knockout
            || (region === 'head' && !AREA_TYPES.has(d.type))
            || (blast && (body?.concussed(this.w.now) || amount / e.maxHealth >= 0.25)))
        ) {
          const heavy = d.type === 'melee' || r.knockout || (blast && r.strength >= 0.8);
          posture = rollKoPosture(roll, side, heavy ? 'heavy' : 'normal') ?? undefined;
        }
      }
      if (DevFlags.balancer && r.level === 'felled' && !r.knockout && !posture && !drops && this.seenStanding(e) && !AREA_TYPES.has(d.type)) {
        const activeStumble = knockAs(null, undefined, false, d.point, lerp(0.55, 0.9, r.strength), undefined, undefined, entryForce);
        if (this.knockDown(e, d.dir, r.strength, bone, profile, false, activeStumble)) {
          e.shock = 0;
          return;
        }
      }
      const how = knockAs(drops ? null : undefined, undefined, r.knockout, d.point, undefined, undefined, undefined, entryForce, undefined, d.ragdollTorque);
      how.posture = posture;
      if (this.knockDown(e, d.dir, r.strength, bone, profile, r.level === 'thrown', how)) {
        e.shock = 0;
        return;
      }
      // Gore had no room for a knockdown: fall back to the animated flinch/sway/stagger reaction cleanly.
      anim.flinch(bone, d.dir, flinch, d.point);
      if (floors && early && !must) {
        e.reactAt = reactAt;
        return;
      }
      if (ROUNDS.has(d.type)) this.swayPart(e, region, d, bone, flinch);
      if (felt) {
        if (blast || region === 'head') anim.guard?.(0.5 + r.strength * 0.5);
        else if (!armoured && !hasWounds) anim.holdWound?.(bone, d.point, 0.7 + r.strength);
      }
      // Past gore's budget. Staggering is what it would have done with one more foot under it.
      this.stagger(e, STAGGER_MAX, d.dir, r.strength, bone, profile.reel);
      e.shock = 0;
      return;
    }
    const seconds = lerp(STAGGER_MIN, STAGGER_MAX, r.strength);
    const entryForce = AREA_TYPES.has(d.type) ? undefined : force;
    const standForce = entryForce !== undefined && slash ? entryForce * SLASH_STAND_FORCE : entryForce;
    // A hard stagger, or a fall, where the player can see it: the body goes onto its muscles on this frame.
    const onFeet = this.seenStanding(e) && (r.level === 'fall' || r.strength >= STAND_FROM);
    const guard = felt && (blast || region === 'head') ? 0.5 + r.strength * 0.5 : 0;
    const hold = felt && !guard && !armoured && !hasWounds ? 0.7 + r.strength : 0;
    if (e.physical) {
      // Already on its muscles and still fighting (stage 4a): it staggers again where it stands, on the same body. The AI
      // reels as on any stagger, the animation the body follows is given the stumble and the flinch, and the round lands on
      // the body. A hard one leaves it no more to catch itself with than a fresh body would have; a fall it does not catch.
      if (r.tripped) {
        _v.copy(e.velocity);
        e.reel.copy(_v);
        e.velocity.set(0, 0, 0);
        this.stagger(e, seconds, _v.normalize(), r.strength, bone, 0);
      } else this.stagger(e, seconds, d.dir, r.strength, bone, profile.reel);
      e.shock *= SHOCK_AFTER_STAGGER;
      const react = reactOf(bone, d, armoured, flinch, hold, guard, burst);
      const share = clamp(amount / e.maxHealth);
      const ledForce = slash ? force * SLASH_STAND_FORCE : force;
      const ledCost = share * (slash ? SLASH_STAND_COST : 1);
      if (r.level === 'fall') {
        // Onto the floor from here: the stand becomes a stumble that can only end there, or the timer if nobody sees it.
        if (!this.fallFrom(e, r.tripped ? e.reel : this.towardWeakLeg(e, d.dir), r.strength, bone, profile, undefined, d.point, entryForce, react)) this.hitLed(e, d, bone, ledForce, ledCost, react);
      } else this.hitLed(e, d, bone, ledForce, ledCost, react, r.strength >= STAND_FROM ? standBudget(r.strength) : undefined);
      return;
    }
    // Under the balancer (`?balancer=1`), enter active ragdoll directly BEFORE firing animator flinch/sway/stumble so
    // `measureAnimVelocity` captures true pre-hit momentum instead of double-counting animator kicks on top of real r x J.
    const tryBalancer = DevFlags.balancer && onFeet;
    let fallLead = -1;
    if (tryBalancer) {
      const rx = e.reel.x, ry = e.reel.y, rz = e.reel.z;
      const vx = e.velocity.x, vy = e.velocity.y, vz = e.velocity.z;
      let stumbleDir: THREE.Vector3;
      if (r.tripped) {
        e.reel.copy(e.velocity);
        e.velocity.set(0, 0, 0);
        stumbleDir = e.reel;
      } else {
        const wDir = this.towardWeakLeg(e, d.dir);
        const speed = profile.reel * (1 + r.strength * REEL_GAIN);
        e.reel.x += wDir.x * speed;
        e.reel.z += wDir.z * speed;
        stumbleDir = wDir;
      }
      let took = false;
      if (r.level === 'fall') {
        fallLead = rand(FALL_LEAD_MIN, FALL_LEAD_MAX);
        _fall.copy(stumbleDir).setY(0);
        if (_fall.lengthSq() < 1e-6) _fall.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
        took = this.knockDown(e, _fall.normalize(), r.strength, bone, profile, false, knockAs(null, undefined, false, d.point, fallLead + STUMBLE_EXTRA, undefined, undefined, entryForce), d.dir);
      } else {
        took = this.standFrom(e, d.dir, r.strength, bone, profile, d.point, standForce);
      }
      if (took) {
        e.shock *= SHOCK_AFTER_STAGGER;
        return;
      }
      // Refused (budget full, speed over cap, or already due to fall): restore velocities and run animated stagger.
      e.reel.set(rx, ry, rz);
      e.velocity.set(vx, vy, vz);
    }
    // The animation-following body (the default): the stagger goes on the animator first, the body is taken in it, and only
    // then is the hit's flinch and hand to the wound given, to the animation it now follows (`KnockdownOptions.react`). A
    // flinch put on the animator first was read as the body's speed on the frame it was taken, and threw about half of the
    // hard staggers off their feet (gore.md, "On its feet: the animation under the body again"). Anywhere else it is all
    // the animation's, flinch first, as before.
    const follow = onFeet && !tryBalancer;
    if (!follow) this.reactOnAnimation(e, d, region, bone, flinch, guard, hold);
    if (r.tripped) {
      // Stopped short by its own leg, with the rest of the body still going.
      _v.copy(e.velocity);
      e.reel.copy(_v);
      e.velocity.set(0, 0, 0);
      this.stagger(e, seconds, _v.normalize(), r.strength, bone, 0);
    } else {
      this.stagger(e, seconds, d.dir, r.strength, bone, profile.reel);
    }
    e.shock *= SHOCK_AFTER_STAGGER;
    if (tryBalancer) {
      if (r.level === 'fall') {
        e.fallIn = fallLead >= 0 ? fallLead : rand(FALL_LEAD_MIN, FALL_LEAD_MAX);
        e.fallStrength = r.strength;
        e.fallBone = bone;
      }
      return;
    }
    // A trip goes the way it was running, which the stagger above left in `reel`.
    const stumbleDir = r.tripped ? e.reel : this.towardWeakLeg(e, d.dir);
    const react = follow ? reactOf(bone, d, armoured, flinch, hold, guard, burst) : undefined;
    let took = false;
    if (r.level === 'fall') took = this.fallFrom(e, stumbleDir, r.strength, bone, profile, undefined, d.point, entryForce, react);
    else if (r.strength >= STAND_FROM) took = this.standFrom(e, stumbleDir, r.strength, bone, profile, d.point, standForce, react);
    // Gore had no room: the reaction is the animation's after all.
    if (follow && !took) this.reactOnAnimation(e, d, region, bone, flinch, guard, hold);
  }

  /** A hit's reaction on the animation alone: the flinch, the struck part loose, and a hand to the wound or arms up. */
  private reactOnAnimation(e: Enemy, d: DamageInfo, region: GoreRegion, bone: number, flinch: number, guard: number, hold: number): void {
    const anim = e.char.anim;
    anim.flinch(bone, d.dir, flinch, d.point);
    if (ROUNDS.has(d.type)) this.swayPart(e, region, d, bone, flinch);
    if (guard > 0) anim.guard?.(guard);
    else if (hold > 0) anim.holdWound?.(bone, d.point, hold);
  }

  /** Where a body on its muscles and on its feet reads, and can be: near, in view, at full detail, on the ground on two legs. */
  private seenStanding(e: Enemy): boolean {
    return STAND_PASS && e.lod === 0 && e.inView && e.dist < STUMBLE_RANGE && !e.airborne && onLegs(e);
  }

  /**
   * A hard stagger it might recover from (`STAND_FROM`). Where the player can see it, the body goes onto its muscles now, in
   * the stagger it was just given, and catches itself or does not. Refused, going too fast to catch, or already due to
   * fall, the stagger stands.
   */
  private standFrom(e: Enemy, dir: THREE.Vector3, strength: number, bone: number, profile: ReactionProfile, point?: THREE.Vector3, force?: number, react?: React): boolean {
    if (!this.seenStanding(e) || e.fallIn > 0 || this.m.outpost?.wounds.bodyOf(e)?.floored) return false;
    const most = DevFlags.balancer ? STAND_MAX_SPEED_BALANCER : DevFlags.physAi ? STAND_MAX_SPEED_LED : STAND_MAX_SPEED;
    if (Math.hypot(e.velocity.x + e.reel.x + e.push.x, e.velocity.z + e.reel.z + e.push.z) > most) return false;
    _fall.copy(dir).setY(0);
    // A vertical hit has no horizontal heading. Use the body heading for balance only.
    if (_fall.lengthSq() < 1e-6) {
      if (!force || Math.abs(dir.y) < 1e-4) return false;
      _fall.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    }
    const how = knockAs(null, undefined, false, point, StandTuning.maxSeconds, standBudget(strength), undefined, force);
    how.react = react;
    // Its AI goes on running while gore has it on its feet (stage 4a). The balancer has no animation for it to lead.
    how.led = DevFlags.physAi && !DevFlags.balancer;
    return this.knockDown(e, _fall.normalize(), strength, bone, profile, false, how, react?.dir ?? dir);
  }

  /**
   * A stagger that turns into a fall. Where the player can see it, the body goes onto its muscles now, in the stagger it was
   * just given, and loses its balance physically (`STUMBLE_EXTRA`); anywhere else, or if gore has no room, it staggers on
   * its animation and is knocked down `FALL_LEAD_MIN` to `FALL_LEAD_MAX` seconds later (`fall`), as before. True if gore took it.
   */
  private fallFrom(e: Enemy, dir: THREE.Vector3, strength: number, bone: number, profile: ReactionProfile | null, roll?: number, point?: THREE.Vector3, force?: number, react?: React): boolean {
    const lead = rand(FALL_LEAD_MIN, FALL_LEAD_MAX);
    // In between, a wound that ends his standing (`maim.legs` 0) takes him from the body he is on, not from his animation.
    if (profile && (this.seenStanding(e) || (e.physical && DevFlags.recovery === 'between'))) {
      _fall.copy(dir).setY(0);
      if (_fall.lengthSq() < 1e-6) _fall.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
      const how = knockAs(null, undefined, false, point, lead + STUMBLE_EXTRA, undefined, roll, force);
      how.react = react;
      if (this.knockDown(e, _fall.normalize(), strength, bone, profile, false, how, react?.dir)) return true;
    }
    e.fallIn = lead;
    e.fallStrength = strength;
    e.fallBone = bone;
    return false;
  }

  /** Wounds: nothing hit him, he has simply stopped being able to stand. He goes over the way he was facing. */
  drop(e: Enemy, strength: number, bone: number, roll?: number): void {
    if (e.downed || e.fallIn > 0 || !e.alive) return;
    _n.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    this.stagger(e, STAGGER_MIN, _n, strength, bone, 0.5);
    this.fallFrom(e, _n, strength, bone, profileOf(e), roll);
  }

  /** Wounds: patched up and helped to his feet, from the crawl he was in. */
  standUp(e: Enemy): void {
    const profile = profileOf(e);
    if (!profile) return;
    e.char.anim.getUp?.('prone', profile.rise * 1.3, 0.9);
    e.rising = profile.rise * 1.3;
    e.stagger = e.rising + profile.daze;
    e.char.anim.daze?.(e.stagger);
  }

  /** Co-op guest: a copy's stagger turned into the fall it was heading for (`fall`), with the facts left alone. */
  fallShown(e: Enemy): void {
    this.facts = false;
    try {
      this.fall(e);
    } finally {
      this.facts = true;
    }
  }

  /** Staggering did not save it. */
  fall(e: Enemy): void {
    const profile = profileOf(e);
    if (!profile || !e.alive || e.downed) return;
    _v.copy(e.reel).setY(0);
    if (_v.lengthSq() < 1e-4) _v.set(Math.sin(e.yaw), 0, Math.cos(e.yaw)).negate();
    this.knockDown(e, _v.normalize(), e.fallStrength, e.fallBone, profile, false);
  }

  /**
   * High-impact player body collision (`contact.ts`): dashing into an enemy, landing on them from above (`fallSpeed`), or
   * sliding into their legs (`sliding`) knocks them off their feet on gore's ragdolls, and they get up again. Ordinary
   * walking/running stays below `CHECK_MIN` and never enters here. False when it did not go down: then contact staggers it
   * on its feet. Bosses and machines, which have no reaction profile, never go down here.
   */
  bodyCheck(e: Enemy, dir: THREE.Vector3, closing: number, sliding: boolean, fallSpeed = 0): boolean {
    const profile = profileOf(e);
    if (!KNOCK_PASS || !profile || e.downed || e.frozen > 0 || e.entrance !== 'none') return false;
    const s = checkStrength(closing, e.def.mass, sliding, fallSpeed);
    if (s < CHECK_MIN) return false;
    // The shove contact just gave it is most of the player's speed, which on a corpse-to-be would be a throw.
    const px = e.push.x;
    const pz = e.push.z;
    const carry = Math.hypot(px, pz);
    if (carry > CHECK_CARRY) {
      e.push.x *= CHECK_CARRY / carry;
      e.push.z *= CHECK_CARRY / carry;
    }
    // Swept: `dir` is where the legs go, and the knockdown's own direction is where it falls, back along the slide.
    const way = sliding ? _check.copy(dir).negate() : _check.copy(dir);
    const topple = _checkTopple.copy(way).multiplyScalar(sliding ? SLIDE_TOPPLE : lerp(CHECK_TOPPLE_MIN, CHECK_TOPPLE_MAX, s));
    const how = knockAs(topple, sliding ? SLIDE_KICK : undefined, false, undefined);
    // Refused, `knockDown` calls off a fall the body already had coming, which is not this run's to call off.
    const fallIn = e.fallIn;
    if (this.knockDown(e, way, s, sliding ? B.thighL : B.chest, profile, false, how)) return true;
    e.push.x = px;
    e.push.z = pz;
    e.fallIn = fallIn;
    return false;
  }

  /**
   * TIAMAT-exclusive Juggernaut ragdoll launch: sends a standing Juggernaut tumbling into an active
   * physics ragdoll (`gore.knockdown`) on TIAMAT's horizontal 30 mm minigun swipe (`ally_tiamat_melee`).
   * Player weapons, kicks, and all other non-TIAMAT sources never reach this path.
   */
  private tiamatJuggernautRagdoll(e: Enemy, d: DamageInfo): void {
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    if (hLen > 1e-4) {
      _kickDir.set(d.dir.x / hLen, 0, d.dir.z / hLen);
    } else {
      _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    }
    const held = e.frozen > 0 || e.entrance !== 'none';
    const launched = KNOCK_PASS && !held && (() => {
      _kickLaunch.set(_kickDir.x * 16.5, 6.4, _kickDir.z * 16.5);
      _kickTopple.copy(_kickDir).multiplyScalar(4.4);
      const how = knockAs(_kickTopple, 1.0, false, d.point, undefined, undefined, undefined, 320, _kickLaunch);
      return this.knockDown(e, _kickDir, 1.0, B.chest, TIAMAT_JUGG_RAGDOLL_PROFILE, false, how);
    })();
    if (launched) {
      const found = this.found;
      found.level = 'thrown';
      found.strength = 1.0;
      found.knockout = false;
      found.tripped = false;
      e.shock = 0;
      e.reactAt = this.w.now + TIAMAT_JUGG_RAGDOLL_PROFILE.cooldown;
      this.cryOut(e);
      return;
    }
    // Fallback if gore ragdoll slots are temporarily full or mid-entrance: heavy shove.
    e.push.x += _kickDir.x * 10;
    e.push.z += _kickDir.z * 10;
    unmoved(e, this.w.now, _kickDir.x * 10, _kickDir.z * 10);
    e.char.anim.flinch(B.chest, _kickDir, 1, d.point);
    this.cryOut(e);
  }

  /**
   * The Bellows' shockwave on a body it did not kill: a man is thrown whole, a real ragdoll at the speed the push gives his
   * weight (`gore.fling`), and gets up when he has landed; a body already on the floor (or held) is thrown as it lies. What
   * cannot fall (a boss, a machine, a body mid-entrance, or no room for another ragdoll) is shoved back and staggered.
   */
  private punt(e: Enemy, d: DamageInfo, profile: ReactionProfile | null, force: number, amount: number): void {
    const { gore } = this.w.ctx;
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    if (hLen > 1e-4) _kickDir.set(d.dir.x / hLen, 0, d.dir.z / hLen);
    else _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    const weight = clamp(1 - e.def.mass * 0.55, 0.42, 1);
    _puntPush.copy(d.dir).multiplyScalar(force * weight);
    if (e.downed) {
      gore.fling?.(e.char, _puntPush, 0.1);
      this.cryOut(e);
      return;
    }
    const held = e.frozen > 0 || e.entrance !== 'none';
    if (profile && KNOCK_PASS && !held && !e.isBoss) {
      const strength = clamp(0.9 * weight, 0.45, 1);
      _kickLaunch.copy(d.dir).multiplyScalar(Math.min(13, force / 110) * weight);
      _kickLaunch.y = Math.max(_kickLaunch.y, 2.4 * weight);
      _kickTopple.copy(_kickDir).multiplyScalar(3 * weight);
      const how = knockAs(_kickTopple, weight, false, d.point, undefined, undefined, undefined, 130 * weight, _kickLaunch);
      if (this.knockDown(e, _kickDir, strength, B.chest, profile, false, how)) {
        // `knockDown` used the shared vectors: the push is worked out again.
        gore.fling?.(e.char, _puntPush.copy(d.dir).multiplyScalar(force * weight), 0);
        const found = this.found;
        found.level = 'thrown';
        found.strength = strength;
        found.knockout = found.tripped = false;
        e.shock = 0;
        e.reactAt = this.w.now + profile.cooldown;
        if (profile.pain > 0) this.cryOut(e);
        return;
      }
    }
    const shove = (e.isBoss ? 1.6 : 9 * weight) * clamp(force / 1500, 0.3, 1.5);
    e.push.x += _kickDir.x * shove;
    e.push.z += _kickDir.z * shove;
    unmoved(e, this.w.now, _kickDir.x * shove, _kickDir.z * shove);
    if (e.isBoss) {
      e.poise += amount * 1.5;
      if (e.poise >= e.def.poise * e.maxHealth) {
        e.poise = 0;
        this.stagger(e, 0.65);
      }
      return;
    }
    if (!e.def.machine) e.char.anim.flinch(B.chest, _kickDir, 1, d.point);
    this.stagger(e, STAGGER_MAX, profile ? _kickDir : undefined, 1, B.chest, (profile?.reel ?? 1.5) * 2);
    if (profile && profile.pain > 0) this.cryOut(e);
  }

  /**
   * The Bellows' draw on a living body: it goes limp, a living ragdoll, and lies for `BELLOWS.heldLie` seconds unless the
   * one holding it lets it up sooner (`gore.rouse`). The holder carries it by its chest (`gore.carry`). Nothing for a body too
   * heavy to lift, one that cannot fall, or one already down, which is carried as it is.
   */
  private seize(e: Enemy, d: DamageInfo, profile: ReactionProfile | null): void {
    if (e.downed || !profile || !bellowsLifts(e) || !KNOCK_PASS || e.frozen > 0 || e.entrance !== 'none') return;
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    if (hLen > 1e-4) _kickDir.set(d.dir.x / hLen, 0, d.dir.z / hLen);
    else _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    // Taken off the floor: up, and a little toward whoever draws it (`d.dir` is the way the draw pulls).
    _kickLaunch.set(_kickDir.x * 1.5, 3.2, _kickDir.z * 1.5);
    const how = knockAs(null, 0.35, false, d.point, undefined, undefined, undefined, undefined, _kickLaunch);
    how.lie = BELLOWS.heldLie;
    if (!this.knockDown(e, _kickDir, 0.5, B.chest, profile, false, how)) return;
    const found = this.found;
    found.level = 'thrown';
    found.strength = 0.5;
    found.knockout = found.tripped = false;
    e.shock = 0;
    e.reactAt = this.w.now + profile.cooldown;
    if (profile.pain > 0) this.cryOut(e);
  }

  /**
   * Knocks a living man flat from outside a hit (Implants v2: Hydraulic Arm, Blast Boots, Second Heart, Kinetic Plating,
   * a hurled limb): thrown along `dir` (flat) at `speed` m/s with a little lift, he goes over as a real knockdown, lies, and
   * gets up as after a blast. A man already down takes the push on his body. Bosses, machines and the held are not knocked.
   */
  knockFlat(e: Enemy, dir: THREE.Vector3, speed: number): boolean {
    const profile = profileOf(e);
    if (!KNOCK_PASS || !profile || !e.alive || e.frozen > 0 || e.entrance !== 'none') return false;
    const hLen = Math.hypot(dir.x, dir.z);
    if (hLen > 1e-4) _kickDir.set(dir.x / hLen, 0, dir.z / hLen);
    else _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    this.reconcileGore(e);
    if (e.downed) {
      _flatInfo.point.copy(e.center);
      _kickDir.y = 0.3;
      _kickDir.normalize();
      this.hitWhileDown(e, _flatInfo, B.chest, speed * 40, 0, _kickDir);
      return true;
    }
    const weight = clamp(1 - e.def.mass * 0.3, 0.5, 1);
    _kickLaunch.set(_kickDir.x * speed * weight, Math.max(2.5, speed * 0.14) * weight, _kickDir.z * speed * weight);
    _kickTopple.copy(_kickDir).multiplyScalar(2.8 * weight);
    const how = knockAs(_kickTopple, 0.9 * weight, false, e.center, undefined, undefined, undefined, 115 * weight, _kickLaunch);
    const fallIn = e.fallIn;
    const strength = clamp(0.85 * weight, 0.45, 1);
    if (this.knockDown(e, _kickDir, strength, B.chest, profile, false, how)) {
      e.shock = 0;
      e.reactAt = this.w.now + profile.cooldown;
      return true;
    }
    e.fallIn = fallIn;
    return false;
  }

  /**
   * Sparta kick: launches a standing humanoid straight back into a flying physics ragdoll (`gore.knockdown`)
   * with upward lift, chest lever-arm torque, and zero stumble delay so kicking a crowd opens real space.
   */
  private spartaKick(e: Enemy, d: DamageInfo, profile: ReactionProfile, scale: number): void {
    // The ledge kick hooking him at the lip: his feet go out from under him over it (`FEET_OUT.hook`), no pop.
    const feet = feetOutOf(d);
    if (feet) {
      this.feetOut(e, d, profile, feet);
      return;
    }
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    if (hLen > 1e-4) {
      _kickDir.set(d.dir.x / hLen, 0, d.dir.z / hLen);
    } else {
      _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    }
    const weight = clamp(1 - e.def.mass * 0.55, 0.42, 1) * scale;
    const held = e.frozen > 0 || e.entrance !== 'none';
    const strength = clamp(0.85 * weight, 0.45, 1);
    const throwOf = standingThrow(d);
    // Speed = damage (plan 3.1): the throw away and the topple grow with the kick's force over its base, and so does the cap.
    const k = forceRatio(d);
    // A plated Elite in good order takes the first boot on his feet, reeling; hurt, or still reeling from the last, he goes over.
    const braced = isEliteId(e.id) && !isLightElite(e.id) && e.health > e.maxHealth * 0.55 && e.stagger <= 0 && e.reactAt <= this.w.now
      && !POP_SOURCES.has(d.source) && k < 1.3;
    const launched = KNOCK_PASS && !held && !braced && !this.toldStands() && (() => {
      const cap = throwCap(d.source, k);
      _kickLaunch.set(_kickDir.x * throwOf.away * weight * k, throwOf.up * weight, _kickDir.z * throwOf.away * weight * k);
      if (_kickLaunch.lengthSq() > cap * cap) _kickLaunch.setLength(cap);
      _kickTopple.copy(_kickDir).multiplyScalar(throwOf.topple * weight * k);
      const how = knockAs(_kickTopple, 0.9 * weight, false, d.point, undefined, undefined, undefined, 115 * weight, _kickLaunch);
      how.maxThrow = cap;
      // The knees' blow on the chest goes up with the body: `knockDown` takes only the flat part for the fall's way.
      const dir = POP_SOURCES.has(d.source)
        ? _kneeDir.copy(_kickDir).multiplyScalar(KNEE_IMPULSE_AWAY).setY(1).normalize()
        : _kickDir;
      return this.knockDown(e, dir, strength, B.chest, profile, false, how);
    })();
    if (launched) {
      if (d.source === 'flyingKnee') this.w.ctx.fx.kneeTrail?.(e.char);
      const found = this.found;
      found.level = 'thrown';
      found.strength = strength;
      found.knockout = false;
      found.tripped = false;
      e.shock = 0;
      e.reactAt = this.w.now + profile.cooldown;
      if (profile.pain > 0) this.cryOut(e);
      return;
    }
    // Fallback when gore ragdoll slots are full, frozen, or mid-entrance: heavy shove + full stagger.
    const shove = 7.8 * weight;
    e.push.x += _kickDir.x * shove;
    e.push.z += _kickDir.z * shove;
    unmoved(e, this.w.now, _kickDir.x * shove, _kickDir.z * shove);
    e.char.anim.flinch(B.chest, _kickDir, 1, d.point);
    this.stagger(e, STAGGER_MAX, _kickDir, 1, B.chest, profile.reel * 2);
    if (braced) e.reactAt = this.w.now + profile.cooldown;
    if (profile.pain > 0) this.cryOut(e);
  }

  /**
   * Slide-tackle leg sweep: blasts a standing humanoid's legs forward out from under them (`B.thighL`) while tipping
   * their upper body backward so they flip onto their back right at your feet (prime Head Stomp setup).
   */
  private legSweep(e: Enemy, d: DamageInfo, profile: ReactionProfile): void {
    this.feetOut(e, d, profile, FEET_OUT.sweep);
  }

  /**
   * His feet kicked out from under him (`FEET_OUT`; the leg sweep, the ledge kick's hook): knocked down with no pop, the
   * upper body tipped back against the kick, then gore drives both feet along it (`sweepFeet`). All of it from the hit's
   * source and way, so every screen's gore does the same with what the hit carries. A man gore has no room for, or one held,
   * staggers along the kick instead.
   */
  private feetOut(e: Enemy, d: DamageInfo, profile: ReactionProfile, F: (typeof FEET_OUT)[keyof typeof FEET_OUT]): void {
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    if (hLen > 1e-4) {
      _kickDir.set(d.dir.x / hLen, 0, d.dir.z / hLen);
    } else {
      _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    }
    const weight = clamp(1 - e.def.mass * 0.45, 0.5, 1);
    const held = e.frozen > 0 || e.entrance !== 'none';
    const strength = clamp(0.9 * weight, 0.55, 1);
    const k = forceRatio(d);
    const launched = KNOCK_PASS && !held && !this.toldStands() && (() => {
      _kickLaunch.set(_kickDir.x * F.drift, F.lift, _kickDir.z * F.drift);
      // The shoulders go back against the kick while the feet go out with it: he pivots over his feet.
      _kickTopple.copy(_kickDir).multiplyScalar(-F.topple * weight);
      const how = knockAs(_kickTopple, 0.6 * weight, false, d.point, undefined, undefined, undefined, 0, _kickLaunch);
      how.maxThrow = throwCap(d.source, k);
      return this.knockDown(e, _kickDir, strength, B.shinL, profile, false, how);
    })();
    if (launched) {
      this.w.ctx.gore.sweepFeet?.(e.char, _kickDir, F.feet * weight * k, F.counter * weight, F.thigh);
      const found = this.found;
      found.level = 'felled';
      found.strength = strength;
      found.knockout = false;
      found.tripped = true;
      e.shock = 0;
      e.reactAt = this.w.now + profile.cooldown;
      if (profile.pain > 0) this.cryOut(e);
      return;
    }
    const shove = 5.5 * weight;
    e.push.x += _kickDir.x * shove;
    e.push.z += _kickDir.z * shove;
    unmoved(e, this.w.now, _kickDir.x * shove, _kickDir.z * shove);
    e.char.anim.flinch(B.shinL, _kickDir, 1, d.point);
    this.stagger(e, STAGGER_MAX, _kickDir, 1, B.shinL, profile.reel * 1.8);
    if (profile.pain > 0) this.cryOut(e);
  }

  /**
   * The whole-body speed a kick throws this man at, written to `out` (plan 3.1, 3.10, 3.13, 3.14), and the cap on it; 0 for
   * none. In the air: the juggle, the launch, or a knee's pop. On the floor (gore has him down): the floor table, at
   * `corpse.downedShare` of it for a living man, all of it for one this kick kills. On his feet: the kick's own throw.
   */
  private kickThrowOf(e: Enemy, d: DamageInfo, out: THREE.Vector3, killing: boolean): number {
    const gore = this.w.ctx.gore;
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    const hx = hLen > 1e-4 ? d.dir.x / hLen : -Math.sin(e.yaw);
    const hz = hLen > 1e-4 ? d.dir.z / hLen : -Math.cos(e.yaw);
    // A man stumbling on his feet (gore has him, still standing) is thrown as a man on his feet, not by the floor table:
    // a vault kick's kill on a trooper caught mid-stumble slid 11 m/s instead of 22 (2026-12-05).
    const down = gore.downed(e.char);
    if (down && !down.standing) {
      if (d.source === 'kickSpin' || inTheAir(gore, e.char)) {
        const cap = this.airThrow(e, d, hx, hz, out);
        if (cap > 0) return cap;
      }
      const t = floorThrow(d.source);
      if (!t) return 0;
      const speed = t[0] * (killing ? 1 : KICK_RULES.corpse.downedShare) * forceRatio(d);
      out.set(hx, t[1], hz).normalize().multiplyScalar(speed);
      return speed + 0.01;
    }
    // The sweep and the hook: only the drift; his feet go out from under him on top (`sweepFeet`, in `die`).
    const feet = feetOutOf(d);
    if (feet) {
      out.set(hx * feet.drift, feet.lift, hz * feet.drift);
      return throwCap(d.source, forceRatio(d));
    }
    const throwOf = standingThrow(d);
    const w = clamp(1 - e.def.mass * 0.55, 0.42, 1) * kickScale(d.source);
    const k = forceRatio(d);
    out.set(hx * throwOf.away * w * k, throwOf.up * w, hz * throwOf.away * w * k);
    return throwCap(d.source, k);
  }

  /**
   * A kick on a man in the air (plan 3.13, 3.14), written to `out` as a whole-body speed; returns its cap, or 0 for a kick
   * that does not throw a man in the air. A knee pops him again; a grounded Sparta kick or roundhouse launches him (x the
   * force ratio with the launch's x1.5 taken off); any other throwing kick juggles him at `juggle.airFlat` or its own throw.
   */
  private airThrow(e: Enemy, d: DamageInfo, hx: number, hz: number, out: THREE.Vector3): number {
    const J = KICK_RULES.juggle;
    const src = d.source;
    if (src === 'kickAxe') {
      out.set(0, -AXE_KICK.spike, 0);
      return AXE_KICK.spike;
    }
    if (src === LIFT_SOURCE) {
      // Kept up (`CHAIN.lift`): whatever he was doing, his hips now go to `apex` over his floor, nearly in place.
      const L = CHAIN.lift;
      const gore = this.w.ctx.gore;
      const floor = gore.downed(e.char)?.groundY ?? e.position.y;
      const height = gore.centerOf?.(e.char, _liftAt) ? _liftAt.y - floor : 1;
      out.set(hx * L.away, Math.max(L.least, Math.sqrt(2 * BODY_GRAVITY * Math.max(0, L.apex - height))), hz * L.away);
      return J.cap;
    }
    if (POP_SOURCES.has(src)) {
      const t = KICK_THROW[src]!;
      const s = kickScale(src);
      out.set(hx * t.away * s, t.up * s, hz * t.away * s);
      return J.cap;
    }
    let flat: number;
    let up: number;
    if (src === 'kickSpin') {
      flat = SPINNING_BACK_KICK.throw.away * forceRatio(d);
      up = SPINNING_BACK_KICK.throw.up;
    } else if (LAUNCH_SOURCES.has(src)) {
      flat = (src === 'kick' ? J.spartaFlat : J.roundFlat) * forceRatio(d, J.launchForce);
      up = src === 'kick' ? J.spartaUp : J.roundUp;
    } else if (JUGGLE_SOURCES.has(src)) {
      flat = Math.max(J.airFlat, (KICK_THROW[src] ?? KICK_THROW_DEFAULT).away * kickScale(src)) * forceRatio(d, J.airForce);
      up = J.airUp;
    } else return 0;
    out.set(hx * flat, up, hz * flat);
    const cap = juggleCap(src);
    if (out.lengthSq() > cap * cap) out.setLength(cap);
    return cap;
  }

  /** A man gore has down and in the air, kicked: thrown whole across the room, or popped again (plan 3.13). */
  private juggled(e: Enemy, d: DamageInfo): boolean {
    const gore = this.w.ctx.gore;
    const src = d.source;
    if (!JUGGLE_SOURCES.has(src) && !POP_SOURCES.has(src)) return false;
    // The dash kick at the end of a chase meets a man thrown flat, too low to count as in the air: still in flight, he flies on.
    const flying = src === 'kickDash' && gore.downed(e.char)?.landed === false && !gore.downed(e.char)?.standing;
    if (!gore.fling || (src !== 'kickSpin' && !flying && !inTheAir(gore, e.char))) return false;
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    const hx = hLen > 1e-4 ? d.dir.x / hLen : -Math.sin(e.yaw);
    const hz = hLen > 1e-4 ? d.dir.z / hLen : -Math.cos(e.yaw);
    const cap = this.airThrow(e, d, hx, hz, _juggle);
    if (cap <= 0) return false;
    // The blow lands on the body as any hit on a man down does (its wound, its cost, its cry), then the whole of him goes.
    _kickDir.copy(d.dir);
    if (_kickDir.lengthSq() > 1e-6) _kickDir.normalize();
    this.hitWhileDown(e, d, d.bone ?? B.chest, 0, 0, _kickDir);
    // The spinning heel keeps its own limit even when the target survives the combo.
    const max = src === 'kickSpin' ? cap : Math.max(30, cap);
    const flung = gore.fling(e.char, _juggle.multiplyScalar(rigInfo(e.char.rig).mass), src === 'kickAxe' || src === LIFT_SOURCE ? 0 : 0.1, max);
    if (flung && src === 'kickAxe') gore.rebound?.(e.char, AXE_KICK.rebound);
    gore.aloft?.(e.char, KICK_RULES.juggle.aloft);
    if (src === 'flyingKnee') this.w.ctx.fx.kneeTrail?.(e.char);
    this.found.level = 'thrown';
    return true;
  }

  /** A man lying on the floor, kicked: he slides and rolls off along the kick, 2 to 4 m (plan 3.10). */
  private kickedOnFloor(e: Enemy, d: DamageInfo): void {
    const gore = this.w.ctx.gore;
    if (!gore.fling || gore.downed(e.char)?.landed !== true) return;
    if (this.kickThrowOf(e, d, _juggle, false) <= 0) return;
    gore.fling(e.char, _juggle.multiplyScalar(rigInfo(e.char.rig).mass), 0.2);
    if (d.source === 'flyingKnee') this.w.ctx.fx.kneeTrail?.(e.char);
  }

  /**
   * The hop's plant on a hostile man (plan 3.8): bent forward along the player's way over him, shoved back the way the player
   * came, and kept stunned. He stays on his feet or his knees. A man out of the fight never gets here (`hopSpares`).
   */
  private hop(e: Enemy, d: DamageInfo): void {
    if (e.downed) return;
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    if (hLen > 1e-4) _kickDir.set(d.dir.x / hLen, 0, d.dir.z / hLen);
    else _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    if (!e.def.machine) e.char.anim.flinch(B.chest, _kickDir, 1, d.point);
    if (e.rising > 0 || e.physical) e.stagger = Math.max(e.stagger, HOP_OVER.stagger);
    else {
      const shove = HOP_OVER.shove;
      e.push.x -= _kickDir.x * shove;
      e.push.z -= _kickDir.z * shove;
      unmoved(e, this.w.now, -_kickDir.x * shove, -_kickDir.z * shove);
      this.stagger(e, Math.max(e.stagger, HOP_OVER.stagger));
    }
    this.cryOut(e);
  }

  /**
   * A body a kick threw met this man (plan 3.11): a real knockdown along its flight, at `bowl.knock` of its speed, which the
   * hit's force carries so every screen throws him the same. Bosses and machines take the damage and stay up.
   */
  private bowled(e: Enemy, d: DamageInfo, profile: ReactionProfile | null, amount: number): void {
    if (e.pinned) dropOff(e);
    if (!profile) {
      e.poise += amount;
      if (e.poise >= e.def.poise * e.maxHealth) {
        e.poise = 0;
        this.stagger(e, 0.65);
      }
      return;
    }
    if (!this.toldStands() && this.knockFlat(e, d.dir, bowlSpeedOf(d.force) * KICK_RULES.bowl.knock)) {
      this.found.level = 'thrown';
      this.found.strength = 0.85;
      if (profile.pain > 0) this.cryOut(e);
      return;
    }
    // No room on the floor, held, or mid-entrance: a hard stagger along the flight.
    const hLen = Math.hypot(d.dir.x, d.dir.z);
    if (hLen > 1e-4) _kickDir.set(d.dir.x / hLen, 0, d.dir.z / hLen);
    else _kickDir.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    this.stagger(e, STAGGER_MAX, _kickDir, 1, B.chest, profile.reel * 2);
    if (profile.pain > 0) this.cryOut(e);
  }

  /**
   * A man kicked into a wall (plan 3.12): on every screen, from the hit alone, this screen's copy of him is stuck to the wall
   * it finds along the hit's direction (`WallHolds`), for `splat.hold` seconds. A copy still on its feet goes over first.
   * Bosses and machines take the damage only.
   */
  private splatted(e: Enemy, d: DamageInfo, profile: ReactionProfile | null): void {
    this.w.ctx.fx.kneeTrailStop?.(e.char);
    if (!profile) return;
    if (e.pinned) dropOff(e);
    if (!e.downed && !this.toldStands()) this.knockFlat(e, d.dir, 3);
    if (e.downed) {
      this.walls.start(e, d.dir);
      // Told to every screen: he is on the wall, off his feet (a guest's copy goes over only when the host's did).
      this.found.level = 'thrown';
      this.found.strength = 0.85;
    }
    if (profile.pain > 0) this.cryOut(e);
  }

  /**
   * A co-op guest showing the host's hit: the host's man stayed on his feet (its floor was full, or he was held), so this
   * copy does too, whatever room this screen has. False on the host and in single player.
   */
  private toldStands(): boolean {
    return this.told !== null && !floors(this.told.level);
  }

  /** Reconcile stale `e.downed` / `e.physical` against live gore ownership before reacting to a hit. */
  private reconcileGore(e: Enemy): void {
    if (!e.downed && !e.physical) return;
    const live = this.w.ctx.gore.downed(e.char);
    if (e.downed && !live) {
      const back = this.w.ctx.gore.handedBack?.(e.char);
      if (back) this.m.resumeFromGore(e, back);
    }
    if (e.physical && (!live || !live.led)) {
      if (live) this.offFeet(e);
      else {
        e.physical = false;
        e.bodyStrength = 1;
      }
    }
  }

  private recoveryPain(e: Enemy, profile: ReactionProfile, incapacitated = false): number {
    const share = this.w.now - e.fallDamageAt <= FALL_MEMORY ? e.fallDamage : 0;
    return profile.pain * (incapacitated ? 1 : smoothstep(0.1, 0.5, share));
  }

  private riseTime(e: Enemy, profile: ReactionProfile, hurt: number): number {
    // With all four limbs the physical push has already played part of the clip.
    const rest = STRUGGLE_PASS && pushesUp(e) ? 1 - RISE_PUSHED : 1;
    return lerp(Math.min(0.95, profile.rise), profile.rise * 1.15, hurt) * rest;
  }

  /** The same hit can topple a body already on physics. A follow-up mustn't shorten a painful recovery. */
  private updateRecovery(e: Enemy, led: boolean): void {
    const o = this.m.knockOptions;
    o.lie = o.rise = o.hurt = undefined;
    const profile = profileOf(e);
    o.painSensitivity = profile?.pain;
    if (!profile || (!led && e.riseSeconds === 0)) return;
    const hurt = this.recoveryPain(e, profile);
    const rise = this.riseTime(e, profile, hurt);
    if (!led && rise <= e.riseSeconds) return;
    o.hurt = hurt;
    o.rise = e.riseSeconds = rise;
    e.dazeSeconds = profile.daze * hurt;
    if (led) o.lie = this.facts ? lerp(0.15, profile.lie[1], hurt) : REPLICA_LIE;
  }

  /**
   * In between: a man on his way down gets up the way his shape lets him, however light the hit that did it was. Called once
   * gore has him, before anything reads how long he takes. A floored man (his wounds keep him down) and today's are left be.
   */
  feelFall(e: Enemy): void {
    if (DevFlags.recovery !== 'between') return;
    if (!e.def.machine && !e.boss && (profileOf(e)?.pain ?? 0) > 0) {
      // A man whose wounds are the end of him lies there the way they have him lie, alive as he still is.
      const wounds = this.m.outpost?.wounds.bodyOf(e);
      const badly = wounds && (wounds.floored || wounds.condition === 'mortal' || wounds.condition === 'downed');
      let worst = badly ? wounds.held?.zone : undefined;
      if (badly && !worst) {
        let most = 0;
        for (let i = 0; i < wounds.count; i++) if (wounds.wounds[i]!.severity > most) {
          most = wounds.wounds[i]!.severity;
          worst = wounds.wounds[i]!.zone;
        }
      }
      this.w.ctx.gore.goOver?.(e.char, worst ? throesOf(worst, wounds!.count, Math.random) : null);
    }
    if (e.maim.legs === 0 || this.m.outpost?.wounds.bodyOf(e)?.floored) return;
    const profile = profileOf(e);
    const c = profile && conditionOf(e);
    if (!c) return;
    const hurt = Math.max(this.recoveryPain(e, profile), 0.75 * c.hurt, 0.5 * c.woozy);
    // Even a fresh man needs a second to get from the seat of his trousers onto his feet.
    e.riseSeconds = Math.max(1, this.riseTime(e, profile, hurt) * (1 + 0.2 * Math.max(c.hurt, c.woozy)));
    this.w.ctx.gore.feel?.(e.char, c, hurt, e.riseSeconds);
  }

  /** False if gore has no room for another body on the floor. */
  private knockDown(e: Enemy, dir: THREE.Vector3, strength: number, bone: number, profile: ReactionProfile, thrown: boolean, how?: Knock, impulseDir = dir): boolean {
    const { ctx } = this.w;
    const m = this.m;
    const o = m.knockOptions;
    const cold = how?.knockout === true;
    if (how?.launch) {
      o.velocity = m.knockVelocity.set(
        e.velocity.x + how.launch.x,
        Math.max(e.airborne ? e.verticalSpeed : 0, how.launch.y),
        e.velocity.z + how.launch.z,
      );
    } else {
      let rx = e.reel.x + e.push.x;
      let rz = e.reel.z + e.push.z;
      if (e.unmovedAt === this.w.now) {
        const ux = rx - e.unmoved.x;
        const uz = rz - e.unmoved.z;
        if (ux * rx + uz * rz > 0) {
          rx = ux;
          rz = uz;
        } else rx = rz = 0;
      }
      o.velocity = m.knockVelocity.set(e.velocity.x + rx, e.airborne ? e.verticalSpeed : 0, e.velocity.z + rz);
    }
    m.knockImpact.dir.copy(dir);
    m.knockImpact.strength = how?.impact ?? strength * 0.4;
    o.impact = m.knockImpact;
    // A blast throws it by itself, once this returns and the blast reaches Physics. Knocked down on its way up, it goes over
    // from the clip's pose under its own weight, at the speed the clip had it moving (`measureAnimVelocity`).
    if (thrown || how?.topple === null) o.topple = undefined;
    else if (how?.topple) o.topple = m.knockTopple.copy(how.topple).setY(0);
    else {
      m.knockTopple.copy(dir).setY(0);
      if (m.knockTopple.lengthSq() > 1e-6) m.knockTopple.normalize().multiplyScalar(lerp(TOPPLE_MIN, TOPPLE_MAX, strength));
      o.topple = m.knockTopple;
    }
    const wound = m.knockWound;
    wound.bone = bone;
    // Knocked cold or struck at a point: preserve exact world hit location for r x J torque and wound clutching.
    if (how?.point) wound.point.copy(how.point);
    else wound.point.setFromMatrixPosition(e.char.bones[bone]!.matrixWorld);
    o.wound = wound;
    // Preserve Frame-0 ballistic impulse so knockdown & active ragdoll receive genuine r x J lever-arm torque and muscle shock.
    if (how?.force && how.force > 0 && (!thrown || (how.torque ?? 0) > 0)) {
      const imp = m.knockImpulses[0]!;
      imp.bone = bone;
      imp.point.copy(wound.point);
      // A runner trips along their stride. The hit still lands from its own direction, including elevation.
      imp.impulse.copy(impulseDir).multiplyScalar(how.force);
      if (how.torque) imp.impulse.y += how.force * 0.28;
      imp.torque = how.torque;
      o.impulses = m.knockImpulses;
    } else o.impulses = undefined;
    o.knockout = cold;
    // Losing its balance on its muscles, in the stagger it was given this frame. Refused, the caller has the timer.
    if (how?.stumble) {
      _stumble.seconds = how.stumble;
      _stumble.budget = how.budget;
      _stumble.led = how.led === true && how.budget !== undefined;
      // A co-op guest's copy stays on its feet until the host says its own has fallen.
      _stumble.told = _stumble.led && !this.facts;
      _stumble.keep = false;
      o.stumble = _stumble;
      o.react = how.react;
    } else o.stumble = o.react = undefined;
    o.cost = undefined;
    o.strength = this.strengthOf(e);
    o.roll = how?.roll;
    o.posture = how?.posture;
    o.maxThrow = how?.maxThrow;
    const wounds = m.outpost?.wounds ?? null;
    const floored = wounds?.bodyOf(e)?.floored ?? false;
    // Before gore has the body: what it hands back at the end depends on this.
    if (floored) wounds!.stayDown(e);
    // Impulse controls the fall, but a hard shove that barely grazed him shouldn't leave him in agony.
    const hurt = floored ? 1 : this.recoveryPain(e, profile, cold || !!o.posture);
    o.hurt = hurt;
    o.painSensitivity = profile.pain;
    o.lie = floored
      ? wounds!.lieSeconds(wounds!.bodyOf(e)!)
      : (how?.lie ?? rand(profile.lie[0], profile.lie[1]) * lerp(0.16, 1.15, hurt) * (cold ? KNOCKOUT_LIE : 1)) * (o.posture ? SeizeTuning.livingLieMult : 1);
    // A guest's copy lies until the host's own gets up (net/world/replicas.ts rouses it), not by a clock of its own.
    if (!this.facts) o.lie = REPLICA_LIE;
    e.riseSeconds = floored ? 0 : this.riseTime(e, profile, hurt);
    e.dazeSeconds = floored ? 0 : profile.daze * hurt;
    o.rise = e.riseSeconds;
    if (!ctx.gore.knockdown(e.char, o)) {
      e.fallIn = 0;
      return false;
    }
    this.feelFall(e);
    // Led (stage 4a): gore has the bones and the enemy is still in the fight. Its stagger, its reel and its place stay the
    // AI's, as on a stagger the animation plays, and gore's body follows them (`EnemyManager.syncPhysical`).
    const down = ctx.gore.downed(e.char);
    if (down?.led) {
      e.physical = true;
      e.bodyStrength = down.strength;
      e.fallIn = 0;
      return true;
    }
    this.offFeet(e);
    return true;
  }

  /**
   * Gore has the body and it is off its feet, or about to be: nothing here moves or poses it until it comes back. Also for a
   * led body that has lost its feet by itself (stage 4a, `EnemyManager.syncPhysical`): from there the body is the truth.
   */
  offFeet(e: Enemy): void {
    if (e.attack) finishAttack(e, this.w, true);
    if (e.pinned) dropOff(e);
    e.physical = false;
    e.bodyStrength = 1;
    e.downed = true;
    e.airborne = true;
    e.ballistic = false;
    e.rising = e.fallIn = e.stagger = e.shieldBroken = 0;
    e.verticalSpeed = e.flightLeft = 0;
    e.reel.set(0, 0, 0);
    e.push.set(0, 0, 0);
    e.velocity.set(0, 0, 0);
  }

  /**
   * A round, or a further stagger, on a body gore has on its feet with its AI still running (stage 4a). It lands on the
   * body itself, costs it `cost` of what it has left to stay up with (the share of its health the hit took), and the
   * animation it follows takes the flinch and the hand to the wound (`react`). With a `budget` it is a hard stagger: the
   * body has no more left than a fresh one would have to catch it with.
   */
  private hitLed(e: Enemy, d: DamageInfo, bone: number, force: number, cost: number, react: React, budget?: number): void {
    const down = this.w.ctx.gore.downed(e.char);
    if (!down || !down.led) return;
    const m = this.m;
    const o = m.knockOptions;
    o.velocity = undefined;
    o.maxThrow = undefined;
    this.updateRecovery(e, true);
    // A blast reaches the body by itself (`Physics.radialImpulse`), and fire and shock push nothing.
    if (AREA_TYPES.has(d.type)) o.impulses = undefined;
    else {
      const i = m.knockImpulses[0]!;
      i.bone = bone;
      i.point.copy(d.point);
      i.impulse.copy(d.dir).multiplyScalar(force);
      i.torque = d.ragdollTorque;
      o.impulses = m.knockImpulses;
    }
    o.impact = undefined;
    o.topple = undefined;
    o.knockout = false;
    if (budget !== undefined) {
      _stumble.seconds = StandTuning.maxSeconds;
      _stumble.budget = budget;
      _stumble.led = true;
      _stumble.told = !this.facts;
      _stumble.keep = false;
      o.stumble = _stumble;
    } else o.stumble = undefined;
    o.react = react;
    o.cost = cost;
    o.strength = this.strengthOf(e);
    o.roll = undefined;
    o.posture = undefined;
    const wound = m.knockWound;
    wound.bone = bone;
    wound.point.copy(d.point);
    o.wound = wound;
    this.w.ctx.gore.knockdown(e.char, o);
  }

  /** It keeps taking hits on the floor, and every one lands on the body as it lies. */
  private hitWhileDown(e: Enemy, d: DamageInfo, bone: number, force: number, cost: number, dir?: THREE.Vector3): void {
    // Both callers have reconciled the physics handoff before choosing this path.
    const m = this.m;
    const o = m.knockOptions;
    o.velocity = undefined;
    o.maxThrow = undefined;
    this.updateRecovery(e, false);
    const i = m.knockImpulses[0]!;
    i.bone = bone;
    i.point.copy(d.point);
    i.impulse.copy(dir ?? d.dir).multiplyScalar(force);
    i.torque = d.ragdollTorque;
    o.impulses = m.knockImpulses;
    o.impact = undefined;
    o.topple = undefined;
    o.knockout = false;
    o.stumble = o.react = undefined;
    o.cost = cost;
    o.strength = this.strengthOf(e);
    o.roll = undefined;
    o.posture = DevFlags.seize && d.type === 'shock' && !e.def.machine && !e.boss ? { kind: 'shock', side: 1 } : undefined;
    const wound = m.knockWound;
    wound.bone = bone;
    wound.point.copy(d.point);
    o.wound = wound;
    this.w.ctx.gore.knockdown(e.char, o);
    this.cryOut(e);
  }

  /**
   * A stagger goes over toward a weak leg (stage 8): turned toward that side by `WEAK_TURN` times what its wounds took off the
   * weaker leg. On its feet on its muscles that is the side its knee gives on. A shared vector; `dir` is left as it was.
   */
  private towardWeakLeg(e: Enemy, dir: THREE.Vector3): THREE.Vector3 {
    if (e.def.machine) return dir;
    const s = this.strengthOf(e);
    const weak = Math.min(s.legL, s.legR);
    if (weak >= 1) return dir;
    // The body's left is its local +X, turned by its yaw.
    const side = s.legL < s.legR ? 1 : -1;
    const k = WEAK_TURN * (1 - weak) * side;
    _turn.set(dir.x, 0, dir.z);
    const len = _turn.length();
    if (len < 1e-6) return dir;
    _turn.divideScalar(len);
    _turn.x += Math.cos(e.yaw) * k;
    _turn.z -= Math.sin(e.yaw) * k;
    return _turn.lengthSq() < 1e-6 ? dir : _turn.normalize();
  }

  /** A hit that took its balance. With `dir` it takes real steps that way, `reel` metres per second at the start. */
  stagger(e: Enemy, seconds: number, dir?: THREE.Vector3, strength = 0.5, bone = REGION_BONE.chest, reel = 1.5): void {
    if (e.isBoss) return;
    e.stagger = Math.max(e.stagger, seconds);
    const anim = e.char.anim;
    if (dir && anim.stumble) {
      dir = this.towardWeakLeg(e, dir);
      // On its muscles (stage 4a) the ragdoll has the root: the stumble reads its yaw, so it is put where the animation
      // stands for the call.
      const led = e.physical && this.w.ctx.gore.present?.(e.char) === true;
      anim.stumble(dir, strength, bone);
      if (led) this.w.ctx.gore.unpresent?.(e.char);
      const speed = reel * (1 + strength * REEL_GAIN);
      e.reel.x += dir.x * speed;
      e.reel.z += dir.z * speed;
      unmoved(e, this.w.now, dir.x * speed, dir.z * speed);
    } else {
      anim.play('stagger', 1);
    }
    if (e.attackPhase === 'windup') finishAttack(e, this.w, true);
  }
}


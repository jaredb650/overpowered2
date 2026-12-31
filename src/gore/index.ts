/**
 * GoreSystem: everything that happens to a body once the shot has landed.
 *
 * One death path, chosen once. A character enters here through ragdoll, gib, slice or headshot and from
 * then on is owned by this system until it is released. Repeat calls on an owned character are absorbed,
 * which is what stops the first game's ragdoll-and-dismember double solver from coming back.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { FacialTrauma, type FaceSnapshot } from './facialTrauma';
import { PeelField } from './peelField';
import { FlapField, type Flap, type FlapHost } from './flaps';
import { finishFlesh, flushFlesh, type FleshOwner } from '../characters/anatomy/flesh';

import { breakShape, headImpact, localHeadOutcome, roundTrauma, type HeadImpact } from './headTrauma';
import { supported } from './support';
import { placeRecovery } from '../characters/bodyCollision';
import { ARCHETYPES } from '../characters/archetypes';
import { ELITE_IDS } from '../characters/elite/ids';
import { HoundBone, HumanoidBone, isLegRegion, type GoreRegion } from '../characters/rig';
import { fallPose } from '../characters/animation/fall';
import { type GrappleGoal, type HeadBlow,
  CG, DEFAULT_FORCE, type CapsuleHit, type CharacterInstance, type CorpseHit, type CorpsePlate, type Ctx, type DamageInfo, type EmitterHandle,
  HEAD_VOLLEY, type GoreSystem, type HeadOutcome, type HeadSplit, type HeadSplitOptions, type HeldSliceTarget, type RagdollOptions, type RagdollSlide, type RayHit, type SeveredLimb, type SeverResult,
  type RadialBand, type SlicePlate, type SurfaceKind, type TornPiece,
} from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { isLimbRound, limbCut } from './limbDamage';
import { clamp, lerp, rand, randomInCone, randomUnit } from '../core/math';
import { WEAPONS } from '../weapons/data';
import { BloodField, BloodTuning, puffOf } from './blood';
import { CrowdContacts } from './crowd';
import { RoadDrag } from './roadDrag';
import { DragContact } from './dragContact';
import { TissueLandings } from './landing';
import { Tracks } from './tracks';
import { NukeBodies } from './nukeBodies';
import { sheltered } from './nukeRemains';
import { fateAt, Fallout } from '../progression/callins/nukeBands';
import { FireField, FireTuning, type ParkedFire } from './fire';
import { tickFlesh } from './cooked';
import { Gore4 } from '../core/gore4';
import { Gore14 } from '../core/gore14';
import { Spills } from './spill';
import { Gore13 } from '../core/gore13';
import { Gore6 } from '../core/gore6';
import { Recovery } from '../core/recovery';
import { dryContact, dryStep, LooseFilm, filmHasSet } from './aging';
import { ChunkField, scatter, type ChunkKind } from './chunks';
import { ImpactEvents, impactKind, ImpactTuning, type ImpactMeta, type RagdollMaterial } from './impacts';
import { CollapseDrive, impactStrength, MASS_PASS, MuscleTuning, STAND_PASS, STRENGTH_PASS, WEIGHT_PASS, type CollapseOptions, type DownedBody, type KnockdownOptions, type LimbStrength, type MuscleState } from './muscles';
import { BodyFilter, CCD_ON, fillVelocity, LimbFilter, measureAnimVelocity, Rag, RagTuning, type RagPart, SEED_STRIDE, throwShare } from './rag';
import { markKitImpact, markPlateMesh, rayKit, raySkin } from './surface';
import { crossPlates, onSkin, underPlate } from './plateTrack';
import { isBlunt } from '../weapons/mattock';
import { boneRay, boneRayContact, nextCapsuleHit, rayBones, rayNearSphere } from './raycast';
import { Reflex, ReflexTuning } from './reflex';
import { Throes, ThroesTuning, type ThroesKind } from './throes';
import { fencingSideFromHit, rollHeadshotSeize, SeizeTuning, type SeizeOptions } from './seize';
import { balanceTraits } from './balanceTraits';
import { Between, type Condition } from './between';
import { keepGunUp } from './gunFloor';
import { Legs } from './legs';
import { Stand, StandTuning, strengthBudget } from './stand';
import { DynamicBalancer } from './balancer';
import { Crawler } from './crawl';
import { HUMAN_HEIGHT, HUMAN_MASS, markSevered, markSubtree, MAX_BONES, rigInfo, type RigInfo } from './rigInfo';
import { humanChain } from './selfContact';
import { epochOf, SliceField, type Half, type SliceSpillEvent } from './sliced';
import type { CleaveHold } from './cleave';
import { revealCut } from './peel';
import { woundBloodTier, WoundPlanner, WoundTuning } from './wounds';
import { BOWEL_SCALE } from './bowel';
import { RopeField } from './rope';
import { PourField, type DeathBleedKind } from './pour';
import { SpurtField } from './spurt';
import { SurfaceBloodField } from './surfaceBlood';
import type { BloodTier } from '../characters/anatomy/bloodSurface';
import { GibTrail, TrailTuning, type Ribbon } from './trail';
import { blowsOut, buildKit, buildLimb, buildWreck, KIT_LIMBS, kitPieces, placeAt, placePiece, planGib, seedOf, spillsGuts, TorsoTuning, triangleSet, TRUNK_EXITS, type GibPlan, type TorsoKit, type TorsoPiece } from './torso';
import { coneThrow, gibConeOf, resetConeLog, type GibCone } from './gibCone';
import { SlabTuning } from './slabs';
import { takesTorsoOpen } from './torsoImpact';
import { alignStabFrame, isBladeThrust, isTrunkBone, snapStabToSkin, StabBook, stabConfigOf, stabHoles, stabScale } from './stabHole';
import { bladeGashes, bladeSoak, GASH } from './bladeGash';
import { addCavityWeight, boreOf, boresBone, CAVITY, cavityStep, frameCrosses, type HeadSample, HeldOpenings, hitWeight, STRIP, stripHalf, widensStrip } from './openings';
import { CavitationTuning, headBurstCavity, headBurstSwell, type HeadSwell } from './cavitation';
import { PasteField } from './paste';
import { rankInsides } from '../characters/insideCap';
import { OpenDepth } from '../characters/anatomy/open';
import { mulberry32 } from '../core/math';
import { WoundKind } from '../characters/anatomy/wounds';
import { Organ } from '../characters/anatomy/organId';
import { dressFragment, folded, fragmentSurface, missingAnatomy } from './fragmentSkin';
import type { OrganKind, RibKind } from './organs';
import { leavesCapsules, MESS, messBudget, MessField } from './mess';
import { releaseShardContact } from './restProps';
import { resetLoad, stepLoad } from './load';
import { FarBatch, FarTuning, type CorpseSnapshot, type FarBakeable, type FarSource } from './far';
import {
  buildFaceDent, buildKneeStump, buildStump, eyeballGibAsset, fitFor, leftEyeSocket, STUMP_KINDS,
  stumpFarGeometry, stumpGeometry, stumpMaterial, type PartialStumpKind, type StumpPatch,
} from './stumps';
import { buildSideCrush } from './stumps/sideCrush';
import { chinGuard, helmetShell } from './stumps/helmet';
import { dentedHelmet } from './stumps/helmetDamage';
import { NeckChain } from './stumps/neckChain';
import { buildLimbStump, chooseLimbTear, LIMB_JOINTS, limbFitFor, limbIsRight, limbJointOf, limbStumpAutoLod, placeLimbStump, warmLimbStumps, warmLimbStumpsForJoint, type LimbTear } from './stumps/limbs';
import { bonesFor, type BoneThrow } from './bonekit';
import { HangingParts, HangTuning } from './hang';
import { YSplit, YSplits } from './ysplit';
import { HOSE, hoseOf } from '../weapons/hose';
import { KatanaGore, KatanaGoreTuning, newTearPlan, tearPlan } from './katana';
import { BreakGore } from './breaks';
import { HeadCanyonField } from './headCanyon';
import { ChestHoleGore } from './chestHole';
import { WhipSnapGore } from './whipSnap';
import type { CutPlane } from './sliced';
import { isClaymoreSource, isBladeExecution, isKatanaSource } from '../audio/severSound';

/** `?headpartial=0` bursts every partial head wound, for comparison. */
const HEAD_PARTIAL_ENABLED = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('headpartial') === '0');
/** A round this far off the head's sideways axis, or nearer, shears one side off. */
const PARTIAL_SIDE = 0.55;
/** What a partial wound throws out, and each piece's size against the head's hit radius. */
const PARTIAL_PIECES: readonly (readonly [ChunkKind, number])[] = [['cranium', 0.55], ['cranium', 0.4], ['brain', 0.5], ['meat', 0.3], ['meat', 0.25]];

/**
 * Picks which of the five generic partial decapitation stumps (`docs/notes/stumps.md`) matches a hit in the head
 * bone's local frame (+Y up, +Z facing, +X his left). Purely deterministic from the hit so host and co-op guests agree.
 */
export function choosePartialStump(
  along: THREE.Vector3,
  localHitY: number,
  crownHeight: number,
  damage: Pick<DamageInfo, 'type' | 'amount' | 'force'>,
  alreadyPartial = false,
): { kind: PartialStumpKind; mirror: boolean } {
  if (alreadyPartial || damage.type === 'explosive' || damage.amount >= 140 || (damage.force ?? 0) >= 55) {
    return { kind: 'spike', mirror: false };
  }
  if (Math.abs(along.x) >= PARTIAL_SIDE) {
    // Modelled with his left (+X) gone: a round travelling toward +X takes his right, so mirror X.
    return { kind: 'shear', mirror: along.x > 0 };
  }
  if (along.z > 0.45) {
    return { kind: 'shell', mirror: false };
  }
  const heavyFace = damage.type === 'pellet' || damage.amount >= 85 || (damage.force ?? 0) >= 32;
  if (localHitY < crownHeight * 0.46 || (heavyFace && localHitY < crownHeight * 0.72)) {
    return { kind: 'jaw', mirror: false };
  }
  return { kind: 'brainpan', mirror: false };
}

/**
 * Vaporized bodies (`Gore.vaporize`): the Lance's beam and giant ball. A body sags for `sag` seconds on its own weight, then
 * rises on `lift` of world gravity turned upward, slowed by `drag`, turning at up to `spin` rad/s, and burns away over
 * `seconds`. `max` at once, each a live chain that never freezes; past it a body is ash on the spot.
 */
export const VaporTuning = {
  max: 10,
  seconds: [1.6, 2.3] as const,
  sag: 0.14,
  rise: 1.1,
  lift: 0.03,
  drag: 1.3,
  spin: 1.1,
  spinDrag: 0.4,
  /** Of the speed it died with, what it keeps along the floor. */
  keep: 0.25,
  /** Seconds between spits of sparks off a body. Embers come every frame. */
  ashEvery: 0.09,
};

export const GoreTuning = {
  /** Fastest a throw (`Gore.fling`, `Gore.punt`: the Bellows) puts a whole chain, in m/s at full gravity. A blast's top is `RagTuning.maxBlastSpeed`, 10. */
  flingMax: 30,
  /** Simulated ragdolls. Past this the oldest at rest freezes. */
  maxRagdolls: 14,
  /**
   * What the budget may freeze: a body dead (or awake, thrown or shot again) at least this many seconds and slower than
   * `freezeSpeed` m/s (`Rag.speed`, its fastest part). One still moving it leaves for `overSeconds` more, and then it may
   * freeze with a limb still moving, once the body as a whole is that slow (`Rag.massSpeed`). Freezing the oldest whatever
   * it was doing stopped a body killed this very frame on its feet, or one a grenade had thrown, in mid-air for good; a
   * grenade's throw is still 1.4 m up at 0.6 s. With nothing at rest to freeze, bodies run over the budget until they are,
   * or until their time is up. 0, no limit and 0 with `?mass=0`.
   */
  freezeMinAge: MASS_PASS ? 0.6 : 0,
  freezeSpeed: MASS_PASS ? 1 : Infinity,
  overSeconds: MASS_PASS ? 1 : 0,
  /**
   * Bodies still holding themselves up. Past this a collapse is just a ragdoll. 8 since the gore update's R4 (it was 4, and
   * is with `?carry=0`): a burst that kills six had the fifth and sixth drop as plain ragdolls beside four that died on their
   * feet. Each is a chain either way; what a collapse adds is its animator and its joint drives for about a second.
   */
  maxCollapses: 8,
  maxCollapsesBefore: 4,
  /**
   * Living bodies on physics at once. Past this a knockdown is refused and the caller staggers it instead.
   */
  maxKnockdowns: 14,
  /**
   * Living bodies losing their balance on their muscles at once (`KnockdownOptions.stumble`), counted inside `maxKnockdowns`.
   */
  maxStumbles: 8,
  /**
   * Living bodies catching their balance on their muscles at once (`KnockdownOptions.stumble.budget`), counted inside
   * `maxKnockdowns` and apart from `maxStumbles`.
   */
  maxStanding: 10,
  /** Seconds on the floor and seconds to rise, for a knockdown that does not say. */
  knockdownLie: 1.2,
  knockdownRise: 2.4,
  /**
   * Frozen and simulated bodies together. Past this the oldest out of sight goes, and one in sight only well past it
   * (`MessField.policy`). The "Mess" setting writes it (`applyMess`, 120 at Standard); a mission may lower it.
   */
  maxCorpses: MESS.standard.corpses,
  /** Loose limbs in the world, and how many of them may be simulating. */
  maxLimbs: 48,
  maxLiveLimbs: 22,
  /**
   * Limbs of one archetype. The character library pools 24 and takes the oldest back when asked for more,
   * which would leave us driving a part it has already given to someone else. Stay under it and evict first.
   */
  maxLimbsPerArchetype: 22,
  maxStumps: 32,
  /** Speed and spin below which a chain counts as still. */
  calmSpeed: 0.35,
  calmSpin: 1.1,
  /** Seconds still before freezing. */
  settleTime: 0.45,
  /** A body stops simulating after this long no matter what. Pinned bodies get longer to swing out. */
  maxSimTime: 7,
  maxPinnedSimTime: 14,
  sinkSeconds: 2.2,
  sinkDepth: 1.2,
  /** Heartbeat of a stump. A strong beat, a weaker echo, then a pause that stretches as pressure falls. */
  beatPeriod: 0.62,
  beatEcho: 0.2,
  stumpSeconds: 4.5,
  /** Damage at or above this bursts the head. Below it the head pops off whole. */
  headBurstDamage: 40,
  /**
   * Twitching after a lethal headshot, 0..1. A body dropped like a sack lies still: twitching kept one stirring for 3 to 4 s
   * after it landed. A head lost any other way, to a blade, still twitches. 1 with `?weight=0`.
   */
  headshotTwitch: WEIGHT_PASS ? 0 : 1,
  /** Even a clean cut sets a limb tumbling, whatever the strength of the hit. */
  limbImpactFloor: 0.3,
  /** Hit strength of losing a limb, to a body going down. */
  limbLossShock: 0.35,
  /** The first game's accidental frame drop, on purpose. */
  hitStopSeconds: 0.025,
  hitStopScale: 0.03,
  /**
   * Fraction of a hard hit that moves the whole body, not only the bone it struck. All of it on a bone just folds a
   * standing body at the knees, on the spot, however hard the hit was. A light hit keeps all of it on the bone, because
   * rocking a limb is what a bullet is for. The share grows between these two forces.
   */
  bodyShare: 0.85,
  bodyShareFrom: 20,
  bodyShareFull: 90,
  /**
   * Upward push on that share, as a fraction of it. Under doubled gravity a standing body's feet stop it within 0.3 m
   * of anything short of a rocket, so a hard hit has to take the weight off them before it can carry a body back.
   */
  bodyLift: 0.6,
  /** Fraction of DamageInfo.force that a severed limb takes. The rest went into the wound. */
  limbForceShare: 0.45,
  /**
   * A gib flies at its force over this, between these speeds in m/s. Lighter than a body, so it goes further than one. Its
   * limbs take `Rag.throwScale` of it, since they fall on the tempo dial. Chunks keep world gravity and all of it. With
   * `GibThrow.on` this only sizes a machine's scrap: flesh is thrown by `GibThrow`.
   */
  gibForcePerSpeed: 30,
  gibSpeedMin: 6,
  gibSpeedMax: 15,
  /** Metres to a body at which it drops to the next level of detail. These match the living. */
  bodyLodNear: 26,
  bodyLodFar: 60,
  /** Damage a corpse limb takes before it comes off. */
  corpseLimbHealth: 60,
  /** Damage a corpse's torso takes before tearing apart: intentionally huge so bullets punch holes instead of casually gibbing trunks. */
  corpseTrunkHealth: 2400,
  /** Damage a loose limb takes before it bursts into chunks. */
  limbBurstHealth: 90,
  /** How long a top half keeps dragging itself along. */
  crawlSeconds: 7,
};

/**
 * How a burst body's pieces leave it (the gore update's G2). The owner's rule: the fireball is not touched, and the pieces
 * are thrown with force out of it, at full weight, so the player sees the body come apart. A rocket's fireball is about
 * 3 m wide and 2.5 m tall for 0.2 s, with dark smoke in its place to 0.8 s: thrown at 3 to 7 m/s as before, everything
 * was on the floor inside it by 0.5 s. So each piece goes up hard and out along the blast: at 8 m/s up from chest height
 * it is over the fireball's top by 0.25 s, at the top of its arc (2.9 m) at 0.42 s and down at 0.95 s, 3 to 6 m off.
 *
 * Each class is `[out, up]`, m/s along the floor and upward at `power` 1, each a range a piece is drawn from; `along` is
 * how much of its heading is the blast's against straight out from the trunk's middle. `power` is the square root of the
 * kill's force over `force`, kept inside `power`: a rocket's fireball is 1, a boss's death the most.
 * `?gibthrow=0` (and the lab's switch) puts the old launch back, to compare.
 */
type ThrowClass = 'trunk' | 'half' | 'limb' | 'ribs' | 'organ' | 'slab' | 'meat' | 'gut';
type Range = readonly [number, number];
export const GibThrow: {
  on: boolean; force: number; power: Range; along: number; fan: number; spin: number; spinLight: number;
} & Record<ThrowClass, readonly [out: Range, up: Range]> = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('gibthrow') !== '0',
  force: 80,
  power: [0.85, 1.35],
  along: 0.3,
  /** Radians a heading is turned by, at most, either way. */
  fan: 1.1,
  trunk: [[2.5, 5.5], [7.5, 10.5]],
  /** A waist tear's two halves are a body's worth of weight each: they part, and the chest goes over. */
  half: [[2.5, 4], [5, 7.5]],
  limb: [[2.5, 6], [6.5, 10]],
  ribs: [[2.5, 6.5], [6, 10.5]],
  organ: [[2.5, 6], [6.5, 11]],
  slab: [[2.5, 7], [6.5, 11]],
  meat: [[1.5, 8], [3, 11]],
  gut: [[2.5, 6], [6, 9.5]],
  /** Turns a second, at most, about each axis: a trunk piece, and a lighter one. */
  spin: 10,
  spinLight: 16,
};

/** The gore update's launch is on: not switched off by the URL or by the lab's panel. */
const thrownOut = (): boolean => GibThrow.on && DevFlags.gibThrow;

const forceOf = (d: DamageInfo): number => (d.force > 0 ? d.force : DEFAULT_FORCE[d.type]);
/**
 * A round's push on a body on the floor: a hosing gun's (weapons/hose.ts) grows with how long it has kept hitting that body,
 * the same meter the living were shoved by, so a man hosed while he dies is pushed on along the floor.
 */
function corpseForce(char: object | null, d: DamageInfo, now: number): number {
  const hose = char ? hoseOf(d.source) : undefined;
  return hose ? forceOf(d) * (1 + hose.body * HOSE.hit(char!, hose, now)) : forceOf(d);
}
/**
 * A body's share of a jolt or a blast's spin, from its mass: 1 for anything man-sized, up to 1.3 for a small one, and on a
 * Juggernaut 0.30 of a jolt and 0.20 of a blast's spin.
 */
const massShare = (mass: number, exponent: number): number => Math.min(1.3, (HUMAN_MASS / mass) ** exponent);
/**
 * How hard a hit of this force jolts a body of this mass, 0..1.3. Bullets have to count, so this is not `impactStrength`.
 * A jolt is a spin per joint, which on its own is blind to mass, so the mass comes in here.
 */
const joltOf = (force: number, mass: number): number =>
  clamp((force * DevFlags.force) / MuscleTuning.joltFull) ** MuscleTuning.joltCurve * massShare(mass, MuscleTuning.joltMassExp);

const MAX_STAKES = 3;
/** Heads at most swelling to burst at once (`burstHead`); past it a head bursts at once, as it always did. */
const MAX_HEADS_GOING = 16;
/** Seconds a cut limb must have flown before a travelling blast wave's later bands may throw it again (`Gore.blast`). */
const WAVE_LIMB_AGE = 0.25;

/** Where a ray enters a box, in metres along it, or -1 if it misses. 0 from inside. */
function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, lo: THREE.Vector3, hi: THREE.Vector3): number {
  let t0 = 0;
  let t1 = Infinity;
  if (Math.abs(dx) < 1e-9) {
    if (ox < lo.x || ox > hi.x) return -1;
  } else {
    const n = (lo.x - ox) / dx, f = (hi.x - ox) / dx;
    t0 = Math.max(t0, Math.min(n, f));
    t1 = Math.min(t1, Math.max(n, f));
  }
  if (Math.abs(dy) < 1e-9) {
    if (oy < lo.y || oy > hi.y) return -1;
  } else {
    const n = (lo.y - oy) / dy, f = (hi.y - oy) / dy;
    t0 = Math.max(t0, Math.min(n, f));
    t1 = Math.min(t1, Math.max(n, f));
  }
  if (Math.abs(dz) < 1e-9) {
    if (oz < lo.z || oz > hi.z) return -1;
  } else {
    const n = (lo.z - oz) / dz, f = (hi.z - oz) / dz;
    t0 = Math.max(t0, Math.min(n, f));
    t1 = Math.min(t1, Math.max(n, f));
  }
  return t0 <= t1 ? t0 : -1;
}
/** What a dead body counts as having, for how big a wound one hit makes. */
const CORPSE_HEALTH = 100;
/** Real seconds between the knocks of rounds into the dead, a living hit's shortest gap, so a Buzzsaw sweep is a beat. */
const CORPSE_KNOCK_GAP = 0.07;

const machines = new Set(ARCHETYPES.filter(a => a.stumps === 'machine').map(a => a.id));
/** Drones and skitters spark where everything else bleeds. */
const isMachine = (char: CharacterInstance): boolean => machines.has(char.archetype);
/** Humanoids wearing helmets, vests, tanks, or power armor that rattle and clack when ragdolled. */
const armoredArchetypes = new Set([
  'trooper', 'gunner', 'brute', 'rocketeer', 'riot', 'bomber', 'burner',
  'warden', 'juggernaut', 'contractor', 'bailiff', 'bailiffHeavy', 'tiamat',
  'ot_linked', 'ot_rook', 'ot_provost_coat', 'ot_provost_tunic', 'ot_mp', 'ot_retainer', 'ot_incumbent',
  ...ELITE_IDS,
]);
const ragdollMaterialOf = (archetype: string): RagdollMaterial =>
  machines.has(archetype) ? 'machine' : armoredArchetypes.has(archetype) ? 'armored' : 'flesh';
const humanoidBones = Object.entries(HumanoidBone);
const isHumanoidRig = (info: RigInfo): boolean => humanoidBones.every(([name, bone]) => info.rig.bones[bone]?.name === name);
/** Regions are shared by every rig; only flesh humanoids have a torso that can crawl. */
const canCrawl = (char: CharacterInstance): boolean => !isMachine(char)
  && humanoidBones.every(([name, bone]) => char.rig.bones[bone]?.name === name);
/** Archetypes excluded from generic flesh head/neck stumps despite sharing the humanoid rig (mechanical/boss chassis). */
const STUMP_EXCLUDED: ReadonlySet<string> = new Set(['tiamat']);
/** Flesh humanoids eligible for generic partial-decapitation and neck-hole stumps (`src/gore/stumps`). */
const canStump = (char: CharacterInstance): boolean => canCrawl(char) && !STUMP_EXCLUDED.has(char.archetype);
/** Extracts heading yaw directly from a world quaternion, avoiding Euler XYZ gimbal wrap past +/-90 deg. */
const yawOf = (q: THREE.Quaternion): number => {
  _v.set(0, 0, 1).applyQuaternion(q);
  return _v.x * _v.x + _v.z * _v.z > 1e-6 ? Math.atan2(_v.x, _v.z) : 0;
};

/** Which limbs a gib throws as real parts, in order. */
const GIB_REGIONS: readonly GoreRegion[] = ['head', 'armL', 'armR', 'legL', 'legR'];
const GIB_LOWER: Partial<Record<GoreRegion, GoreRegion>> = {
  armL: 'forearmL', armR: 'forearmR', legL: 'shinL', legR: 'shinR',
};
/** An organ's size, metres across on a 1.85 m body, and where in the trunk it starts: 0 the hips, 1 the chest. */
/** Half as big again as they were (the gore update's O1): at 6 to 10 cm an organ was a dot at 8 m. */
const ORGAN_SIZE: Record<OrganKind, number> = { lung: 0.15, liver: 0.14, heart: 0.09, stomach: 0.117 };
const ORGAN_AT: Record<OrganKind, number> = { lung: 1.1, liver: 0.6, heart: 1, stomach: 0.55 };
/** Pieces of one shape of one archetype's limb in the world at once (`Gore.cutLimbs`): four destroyed limbs' worth. */
const PARTS_PER_SHAPE = 4;
/** Seconds between two steps of preparing a late arrival's kit (`warmLate`). */
const LATE_STEP = 0.12;
/** The two ribcage fragments a blow-out throws, by the side the round came out of (his left is +X). */
const BLOWN_RIBS: Record<string, readonly RibKind[]> = { L: ['ribsLL', 'ribsUL'], R: ['ribsLR', 'ribsUR'] };

/** A character that has died and is in our care. */
class DeadBody {
  /** How dry its blood is drawn, 0..1, in the steps gore has written to its skin (`Gore.dryTheDead`). */
  dry = 0;
  /** First rest survives a later wake, throw, hold or bake. */
  dryFrom = -1;
  looseFilm?: LooseFilm;
  rag: Rag | null = null;
  readonly stakes: Stake[] = [];
  sinking = -1;
  sinkFrom = 0;
  smearLeft = 7;
  readonly smearAt = new THREE.Vector3();
  /** Took up what he lay in while he was still moving (`startBodyDeathPool`). */
  soaked = false;
  pooled = false;
  nextPoolProbe = 0;
  sealedAtBake = false;
  bleedKind: DeathBleedKind = 'torso';
  /** World time it was vaporized, or -1. `vaporFor` is how long it takes to go. */
  vapor = -1;
  vaporFor = 0;
  lifted = false;
  bare = false;
  ashAt = 0;
  /** Bones gone from this body. */
  readonly skip = new Uint8Array(MAX_BONES);
  readonly damage = new Float32Array(MAX_BONES);
  /** Set while it is alive and only here for a while. Its character is still somebody else's. */
  down: Knockdown | null = null;
  /**
   * World time it died, woke, stopped holding itself up, or was last thrown or shot: the ragdoll budget leaves it alone for
   * `GoreTuning.freezeMinAge` after, and while it moves for `overSeconds` more.
   */
  freshAt = 0;
  /** A collapse was holding it up when last looked at. The end of one is where its fall starts. */
  holding = false;
  /** 0 drawn as in life, 1 settled: mess.ts decides, and holds the shadows it took (`shade`). */
  tier = 0;
  shade: THREE.Object3D[] | null = null;
  /** World time before which it stays a character, whatever the caps say: something is still happening on it (`Gore.hold`). */
  holdUntil = 0;
  /** World time a partial head wound was mounted on this body (-1 if none), so leftover pellets of the killing blast keep it. */
  partialHeadAt = -1;
  /** Which generic partial head stump is currently mounted on this body, if any. */
  partialHeadKind: PartialStumpKind | null = null;
  /** Per-frame hit tracking in damageCorpse to prevent multi-pellet impulse/jolt stacking. */
  lastHitFrame = -1;
  frameHitForce = 0;
  frameHitCount = 0;
  /** Live armour plates / worn helmets that remain damageable and shootable off after death. */
  plates: readonly CorpsePlate[] = EMPTY_PLATES;
  constructor(readonly char: CharacterInstance, readonly info: RigInfo) {}
}

/**
 * A body at rest that has been baked into the far batch (far.ts). Its character has gone back to the library; its chain,
 * with its fixed capsules, stays in the world, so it is still part of its heap. `was` is the body it was, for what a
 * round into it had worn down.
 */
class FarBody {
  face?: FaceSnapshot;
  sinking = -1;
  readonly stakes: readonly Stake[] = [];
  /** It was smouldering when it was baked: its fire, smoking on where it lies until the body is stood up again. */
  fire: ParkedFire | null = null;
  /** What hangs off his torn edges, lying as it lay (flaps.ts). */
  flaps?: readonly Flap[];
  constructor(
    readonly rag: Rag, readonly snap: CorpseSnapshot, readonly slot: number, readonly info: RigInfo,
    readonly parent: THREE.Object3D | null, readonly was: DeadBody,
  ) {}
}

/** What a character on the floor is waiting to do. */
/** The rig's chest bone (HumanoidBone.chest), where a line takes hold. */
const CHEST = 2;
/** Most whole bodies `punt` reports in its `out`. */
const PUNT_OUT_MAX = 8;
const EMPTY_PLATES: readonly CorpsePlate[] = [];
const _corpseLocalPt = new THREE.Vector3();
const _under = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _corpseLocalN = new THREE.Vector3();
const _tugAt = new THREE.Vector3();
const _flingPush = new THREE.Vector3();
const _flingV = new THREE.Vector3();
const _tugV = new THREE.Vector3();

/** In between: seconds after his get-up has played in which a man taken back onto his muscles is still finding his balance. */
const UP_SECONDS = 4;

class Knockdown implements DownedBody {
  readonly center = new THREE.Vector3();
  standing = false;
  led = false;
  strength = 0;
  gap = 0;
  landed = false;
  /** An explicit order to rise has priority over incidental crowd loads. */
  roused = false;
  groundY = 0;
  retryAt = 0;
  /** `holdDown`: no blast throws it. */
  held = false;
  constructor(public rise: number, public hurt: number) {}
}

/**
 * True when the character library has taken this instance back from under us, which it does when an archetype
 * runs out of instances. A ragdoll keeps the hips at the root's origin, and a reset puts them back at standing
 * height, so that tells a corpse from a recycled enemy without any cooperation from the library.
 */
/** One of the nearest few kept on its muscles for good (stage 4b's always-physical bodies), on its feet and led. */
function kept(b: DeadBody): boolean {
  return b.down?.led === true && b.rag?.muscle?.collapse?.stand?.keep === true;
}

function reclaimed(b: DeadBody): boolean {
  if (b.rag === null) return false;
  if (b.char.root.parent === null) return true;
  // `prePhysics` ran `sampleCollapse` which temporarily wrote `hipsLocal` into `bones[0].position` before `rag.drive()`.
  if (b.rag.muscle?.collapse?.sampledThisFrame) return false;
  return b.char.bones[0]!.position.lengthSq() > 1e-6;
}

/** A piece cut from a character. Lives on after the character is gone. */
class LooseLimb {
  /** The detached chest may burst long after its owner has returned to the pool. */
  injuries?: CharacterInstance['organInjuries'];
  looseFilm?: LooseFilm;
  sinking = -1;
  sinkFrom = 0;
  /** Distance since the last trail drop. */
  trail = 0;
  smear = 0;
  readonly smearAt = new THREE.Vector3();
  prevSpeed = 0;
  dripAt = 0;
  /** The ribbon of blood it trails while it flies (trail.ts). */
  ribbon: Ribbon | null = null;
  emitter: EmitterHandle | null = null;
  /** Short arterial spray from the cut end of the limb. */
  endSpray: EmitterHandle | null = null;
  /** Present on a top half that is still pulling itself along. */
  crawler: Crawler | null = null;
  machine = false;
  /** Cut off cauterized (the energy blade, a body burnt through): it leaves no blood where it lands or along its way. */
  sealed = false;
  pooled = false;
  material: RagdollMaterial = 'flesh';
  /**
   * Baked into the limbs' batch (far.ts): its slot there, and what its piece hung under, which it has left for as long
   * as it is baked. -1: it is drawn as the piece it is.
   */
  slot = -1;
  parent: THREE.Object3D | null = null;
  /** World time it last came to rest. */
  restedAt = 0;
  /** Independent of the last rest used by the bake budget. */
  dryFrom = -1;
  /** World time it was born or last woken, so enforceBudget prefers freezing older limbs first. */
  wokeAt = 0;
  nuclear = false;
  /** World time until which it is in somebody's hand, or has just left it: it may not be put to sleep. */
  heldUntil = -1;
  /** Per-frame hit tracking in damageCorpse to prevent multi-pellet impulse stacking. */
  lastHitFrame = -1;
  frameHitForce = 0;
  frameHitCount = 0;
  /** How dry its blood is drawn, as a body's. */
  dry = 0;
  readonly stakes: Stake[] = [];
  plates: readonly CorpsePlate[] = EMPTY_PLATES;
  health = GoreTuning.limbBurstHealth;
  readonly lastPos = new THREE.Vector3();
  readonly skip = new Uint8Array(MAX_BONES);
  constructor(
    readonly piece: SeveredLimb,
    readonly rag: Rag,
    readonly rootBone: number,
    readonly info: RigInfo,
    readonly born: number,
    readonly archetype: string,
  ) {
    this.wokeAt = born;
    for (let i = 0; i < info.count; i++) this.skip[i] = rag.mask[i] === 1 ? 0 : 1;
    this.lastPos.setFromMatrixPosition(piece.bones[rootBone]!.matrixWorld);
  }
}

/** The arterial end of a wound. Follows a bone and beats. */
class Stump {
  emitter: EmitterHandle | null = null;
  parentBone = -1;
  nextBeat = 0;
  beat = 0;
  ends = 0;
  started = 0;
  power = 1;
  readonly offset = new THREE.Vector3();
  readonly axis = new THREE.Vector3();
  target: THREE.Object3D | null = null;
  /** The character's root. Stumps die with it, whoever released it. */
  owner: THREE.Object3D | null = null;
  machine = false;
}

type PinTarget = DeadBody | LooseLimb;

/** A stake through a bone. Survives a freeze, so a pinned corpse that wakes stays on the wall. */
interface Stake {
  bone: number;
  anchor: THREE.Vector3;
  joint?: ReturnType<Ctx['physics']['world']['createImpulseJoint']>;
}

interface PendingPin {
  target: PinTarget;
  stake: Stake;
  until: number;
}

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
/** The katana methods' own (eviscerate and the rest use the _v ones). */
const _kDir = new THREE.Vector3();
/** A piece's box, its three sides added: which pieces of a cut are the big ones. */
function boxSize(h: Half): number {
  return h.side.max.x - h.side.min.x + h.side.max.y - h.side.min.y + h.side.max.z - h.side.min.z;
}
const _kOut = new THREE.Vector3();
const _kAt = new THREE.Vector3();
const _kSide = new THREE.Vector3();
const _kPt = new THREE.Vector3();
const _kDown = new THREE.Vector3();
const _tear = newTearPlan();
/** Stage 2b's openings (`openFromHit`, `tearStrip`, `worsenTrunk`): kept apart from the scratch above. */
const _ov = new THREE.Vector3();
const _ov2 = new THREE.Vector3();
const _stabEdge = new THREE.Vector3();
const _stabAt = new THREE.Vector3();
const _stabBack = new THREE.Vector3();
const _stabExit = new THREE.Vector3();
const _stabOut = new THREE.Vector3();
const _stabPt = new THREE.Vector3();
const _stabIn = new THREE.Vector3();
/** Scratch for the bone kit's throws (gore overhaul 2c). */
const _bv = new THREE.Vector3();
const _bv2 = new THREE.Vector3();
const _bq = new THREE.Quaternion();
/** A frame's hits on one body weighing this much together knock flecks of bone out of it: `openings.ts`' own scale. */
const FLECK_WEIGHT = 45;
/** Low-spin gear choices must not affect the next simulation draw. */
const RUSTLE_SEED = 0x666f6c65;
const SLAM_PAINT_SEED = 0x4c625d7e;
const _gibHips = new THREE.Vector3();
const _gibChest = new THREE.Vector3();
const _gibBlastDir = new THREE.Vector3();
const _gibDmgPoint = new THREE.Vector3();
const _gibDmgDir = new THREE.Vector3();
const _gibDamage: DamageInfo = {
  amount: 999, type: 'explosive', point: _gibDmgPoint, dir: _gibDmgDir, force: 1, source: 'gib',
};
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _seeds = new Float32Array(MAX_BONES * SEED_STRIDE);
const _mask = new Uint8Array(MAX_BONES);
const _skip = new Uint8Array(MAX_BONES);
const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);
const _ground: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _slamOrig = new THREE.Vector3();
const _slamDir = new THREE.Vector3();
const _slamHoriz = new THREE.Vector3();
const _slamTan = new THREE.Vector3();
const _slamAt = new THREE.Vector3();
const _slamOff = new THREE.Vector3();
const _slamVel = new THREE.Vector3();
const _slamHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _slamFloorHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const bleedRank = (k: DeathBleedKind): number => (k === 'sever' ? 2 : k === 'torso' ? 1 : 0);

/** Corpse hits, like capsule hits, come from a ring so a shot can hold one while testing the next. */
const corpseRing: CorpseHit[] = Array.from({ length: 16 }, () => ({
  distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: 0, region: 'chest' as GoreRegion,
}));
let corpseAt = 0;

/** A vaporized body's helmet and gear do not burn on the skin's dissolve, so they go first. A reset shows them again. */
const hideProp = (o: THREE.Object3D): void => {
  if ((o as THREE.Mesh).isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) o.visible = false;
};

export class Gore implements GoreSystem {
  nuclear?: NukeBodies;
  private readonly flashGround: FarBody[] = [];
  private readonly flashZero = new THREE.Vector3();
  private flashScale = 1;
  private bodies: DeadBody[] = [];
  private readonly crowd = new CrowdContacts();
  private readonly owned = new Map<CharacterInstance, DeadBody>();
  private charBleed = new WeakMap<CharacterInstance, DeathBleedKind>();
  /** A cauterized cut alone cannot start a pool. A subsequent open wound can. */
  private sealed = new WeakSet<CharacterInstance>();
  private limbs: LooseLimb[] = [];
  private readonly stumps: Stump[] = Array.from({ length: GoreTuning.maxStumps }, () => new Stump());
  private stumpAt = 0;
  private pins: PendingPin[] = [];
  /** Heads cut half off, still on by one side of the neck (hang.ts). */
  private readonly hanging: HangingParts<LooseLimb>;
  /** Heads split in a Y (ysplit.ts). */
  private readonly ysplits = new YSplits();
  readonly blood: BloodField;
  /** Blood carried on feet: prints and slide smears. */
  readonly tracks: Tracks;
  readonly chunks: ChunkField;
  readonly sliced: SliceField;
  /** Staggered cavity-origin slice spills scheduled in world simulation time (never `setTimeout`). */
  private pendingSliceSpills: { at: number; run: () => void }[] = [];
  /** Live plates/helmets staged for the next `slice(char, ...)` call so crossed plates burst at parting and uncrossed ones stay on. */
  private readonly pendingSlicePlates = new Map<CharacterInstance, readonly SlicePlate[]>();
  /** Live armour plates / helmets attached to characters so they stay damageable and shootable off on corpses. */
  private readonly charPlates = new Map<CharacterInstance, readonly CorpsePlate[]>();
  /** Guts: loose strands from a gib, and strands hanging from opened bellies (rope.ts). */
  readonly ropes: RopeField;
  /** Arterial jets out of necks and stumps (spurt.ts). */
  readonly spurts: SpurtField;
  /** Pour-off hanging beads, thin streams and cohesive growing pools (pour.ts). */
  readonly pours: PourField;
  /** The katana executions' cut lines, throat sprays and blood-shake lines (katana.ts). Single player only. */
  readonly katana: KatanaGore;
  /** Breaks dealt by hand in a scripted scene (breaks.ts): a limp arm, a bone end out of an elbow, a tunnel through a head. */
  readonly breaks: BreakGore;
  /** The head split down the middle (headCanyon.ts, the `headChop` execution). */
  readonly canyon: HeadCanyonField;
  readonly faces: FacialTrauma;
  private readonly headReplaced = (char: CharacterInstance): boolean =>
    this.headGoing(char) || this.fire.sooted(char) || WoundTuning.level === 0;
  /** See-through chest tunnel, rear spurts, and pouring front/back streams (chestHole.ts). */
  readonly chestHole: ChestHoleGore;
  /** The whip snap's leftover: a leg torn off with a bare pelvis and spine on it, and the flesh leaving one way (whipSnap.ts). */
  readonly whip: WhipSnapGore;
  /** Overgrowth-style dynamic character blood staining and gravity surface dripping (surfaceBlood.ts). */
  readonly surfaceBlood: SurfaceBloodField;
  /** Opened trunks and stumps slopping globs out (gore 14). */
  readonly spills: Spills;
  /** The blood a flying piece trails (trail.ts): one budget for trunk pieces, limbs and loose pieces. */
  readonly trail: GibTrail;
  /** Everything alight or smouldering: the living, corpses and limbs (fire.ts). */
  readonly fire: FireField;
  /** Each archetype's trunk, cut once into the pieces it breaks into (torso.ts). */
  private readonly kits = new Map<string, TorsoKit>();
  /** Each machine's hull in the pieces it breaks into (torso.ts `buildWreck`), cut at load or on its first burst. */
  private readonly wrecks = new Map<string, TorsoPiece[]>();
  /** Each archetype's skin material, for its kit's pieces thrown when no body of it is to hand. */
  private readonly kitSkin = new Map<string, THREE.Material>();
  private gibFrame = -1;
  private readonly pastes = new PasteField();
  private readonly finishPaste = this.gibNow.bind(this);
  private gibsThisFrame = 0;
  private readonly impacts: ImpactEvents;
  private rustle = mulberry32(RUSTLE_SEED);
  private readonly impactMeta: ImpactMeta = {};
  private readonly roadDrag = new RoadDrag();
  private readonly dragContact = new DragContact();
  private readonly landings = new TissueLandings();
  /** Pre-allocated sliding ragdoll descriptors exposed to audio each frame (zero per-frame heap allocation). */
  private readonly slidePool: RagdollSlide[] = Array.from({ length: 16 }, () => ({
    id: 0, position: new THREE.Vector3(), speed: 0, material: 'flesh', wet: false,
  }));
  private readonly activeSlides: RagdollSlide[] = [];
  private readonly wounds: WoundPlanner;
  private readonly fabric: PeelField;
  /** Heavy flaps of skin, muscle and cloth hanging from torn edges (gore 13). */
  readonly flaps: FlapField;
  /** Next body to look at for its level of detail. One a frame is plenty for things that lie still. */
  private lodAt = 0;
  private lastKnock = -1;
  private lastCorpseSpritz = -10;
  private lastHardCorpse = -10;
  private lastStumpSpray = -10;
  private lastStumpBeat = -1;
  private lastLongSpray = -15;
  /** Simulated bodies were over `maxRagdolls` with nothing yet fit to freeze, at the last look. */
  private over = false;
  private ready = false;
  /** How each character was last given back (`handedBack`). */
  private readonly back = new Map<CharacterInstance, 'clip' | 'stand' | 'crawl'>();
  /** In between: when a body last got up off the floor. */
  private readonly upAt = new WeakMap<CharacterInstance, number>();
  /** The dead at rest: heaps, pushing them aside, and the caps (mess.ts). */
  readonly mess: MessField;
  /** Old and distant bodies, baked into one mesh (far.ts), and what each needs to be stood up again. */
  readonly far: FarBatch;
  /** Loose limbs at rest, baked: their own batch of small slots, one draw for all of them. */
  readonly farLimbs: FarBatch;
  private farBodies: FarBody[] = [];
  /** World time the baked bodies began to sink with the rest of the floor (`sweep`), or -1. */
  private farSweep = -1;
  private farLimbSweep = -1;
  /** Baked bodies stood up on this frame for a round or a blast, and the frame. */
  private stoodFrame = -1;
  private stood = 0;
  private slamRng = 0x51a7c0de;
  private slamPaint = mulberry32(SLAM_PAINT_SEED);
  private readonly onPreStep = (dt: number, fraction = 1): void => this.preStep(dt, fraction);
  private readonly onRadial = (center: THREE.Vector3, radius: number, strength: number, band?: RadialBand): void =>
    this.blast(center, radius, strength, band);

  constructor(private readonly ctx: Ctx) {
    this.hanging = new HangingParts<LooseLimb>(ctx);
    this.blood = new BloodField(ctx);
    this.tracks = new Tracks(ctx, this.blood);
    this.impacts = new ImpactEvents(ctx);
    this.trail = new GibTrail(ctx);
    this.pours = new PourField(ctx);
    this.chunks = new ChunkField(ctx, this.blood, this.impacts, this.trail);
    this.chunks.ensure();
    this.fabric = new PeelField(ctx);
    this.flaps = new FlapField(ctx);
    this.wounds = new WoundPlanner(ctx, isMachine, (char, bone) => this.owned.get(char)?.rag?.breakJoint(bone),
      (who, hit, before) => { this.fabric.hit(who, hit, before); if (Gore13.flaps) this.flaps.hit(who, hit); });
    this.spurts = new SpurtField(ctx, this.blood, this.trail, this.pours);
    this.sliced = new SliceField(ctx, this.blood, this.impacts, this.trail, this.spurts);
    this.ropes = new RopeField(ctx, this.blood, this.chunks.organPieces);
    if (Gore4.viscera) this.tracks.onPlant = (x, y, z) => this.ropes.press(x, y, z);
    this.ropes.ensure();
    this.spills = new Spills(ctx, (at, r) => this.blood.addWetSpot(at.x, at.y, at.z, r));
    this.surfaceBlood = new SurfaceBloodField(ctx, this.blood, this.spurts, null, this.pours);
    this.pours.onWetSpot = (x, y, z, r) => this.blood.addWetSpot(x, y, z, r);
    this.pours.strings.release = (at, velocity) => this.blood.shed(at, velocity, 1.08);
    this.pours.parting.release = (at, velocity) => this.blood.shed(at, velocity, 1.65);
    this.blood.isPouring = owner => this.surfaceBlood.isRunningFor(owner) || this.pours.isPouringFor(owner);
    this.katana = new KatanaGore(ctx, this.blood, this.spurts, this.surfaceBlood);
    this.katana.onPulse = char => this.pour(char);
    this.breaks = new BreakGore(ctx, this.blood, this.chunks);
    this.faces = new FacialTrauma(ctx, this.chunks, () => this.stumpPatch(), this.sliced, {
      blood: this.blood, surface: this.surfaceBlood, spurts: this.spurts, pours: this.pours,
      heavy: char => this.noteBleed(char, 'sever'),
    });
    this.canyon = new HeadCanyonField(ctx, this.blood, this.chunks, this.spurts, this.surfaceBlood, () => this.stumpPatch());
    this.chestHole = new ChestHoleGore(ctx, this.breaks, this.blood, this.chunks, this.spurts, this.surfaceBlood);
    this.whip = new WhipSnapGore(ctx, {
      takeSnap: (char, bone) => this.takeSnap(char, bone),
      throwSnap: (rig, archetype, piece, bone) => this.throwSnap(rig, archetype, piece, bone),
      burstHeadOf: (char, dir) => this.burstHeadOf(char, dir),
      snapPatch: () => this.stumpPatch(),
    }, this.blood, this.chunks);
    const gore = this;
    this.far = new FarBatch(ctx);
    this.farLimbs = new FarBatch(ctx, FarTuning.limb.slots, FarTuning.limb, 'gore.farLimbs');
    this.mess = new MessField(ctx, {
      get bodies() { return gore.bodies; },
      get limbs() { return gore.limbs; },
      get far() { return gore.farBodies; },
      wake: target => {
        // A pre-step contact may arrive after the library reuses the old
        // character but before update retires that character's chain.
        if (Gore6.aging && target instanceof DeadBody && reclaimed(target)) return;
        // A baked body is stood up first, on a fresh character, and that is what wakes.
        const real = target instanceof FarBody ? this.standUp(target) : target as PinTarget;
        if (real) this.wake(real);
      },
      bake: body => this.bake(body as DeadBody),
      standUp: far => this.standUp(far as FarBody) !== null,
      removeFar: far => this.removeFar(far as FarBody),
      simulating: () => {
        let live = 0;
        for (const b of this.bodies) if (b.rag?.active && b.sinking < 0 && !kept(b)) live++;
        return live;
      },
      maxRagdolls: () => GoreTuning.maxRagdolls,
      maxCorpses: () => GoreTuning.maxCorpses,
      remove: body => this.removeBody(body as DeadBody),
      sink: body => this.sinkBody(body as DeadBody),
      pushed: target => {
        if (target instanceof DeadBody) target.freshAt = this.ctx.time.elapsed;
      },
      kick: (at, radius, vx, vz) => {
        this.chunks.shove(at, radius, vx, vz);
        this.sliced.shove(at, radius, vx, vz);
      },
      removeLimb: limb => this.removeLimb(limb as LooseLimb),
      sinkLimb: limb => this.sinkLimb(limb as LooseLimb),
      maxLimbs: () => GoreTuning.maxLimbs,
      // What lay on a body that has gone falls: loose pieces, trunk pieces and halves, strands of gut.
      bakeLimb: limb => this.bakeLimb(limb as LooseLimb),
      unbakeLimb: limb => this.unbakeLimb(limb as LooseLimb),
      unsettled: (lo, hi) => {
        this.chunks.unsettle(lo, hi);
        this.sliced.unsettle(lo, hi);
        this.ropes.unsettle(lo, hi);
      },
    });
    this.sliced.inView = (at, radius) => this.mess.sees(at, radius);
    this.sliced.onDrop = owner => {
      this.ropes.drop(owner);
      this.spurts.forget(owner);
      this.pours.parting.forget(owner);
    };
    this.sliced.onReanchor = (oldOwner, newTarget, newOwner) => {
      this.ropes.reanchor(oldOwner, newTarget, newOwner);
      this.pours.parting.reanchor(oldOwner, newTarget, newOwner);
    };
    this.sliced.onSpill = event => this.spillSlice(event);
    this.sliced.onRemove = half => this.surfaceBlood.forgetSliceHalf(half);
    this.fire = new FireField(ctx, char => {
      const b = this.owned.get(char);
      return b !== undefined && !b.down && b.vapor < 0;
    }, char => this.owned.get(char)?.rag ?? null);
  }

  alight(char: CharacterInstance, fireproof?: boolean, kind?: Parameters<FireField['feed']>[2], cooked?: number, seed?: number, rate?: number, through?: number): void {
    this.fire.feed(char, fireproof, kind, cooked, seed, rate, through);
  }

  burnOn(char: CharacterInstance, fireproof?: boolean): void {
    this.fire.burnOn(char, fireproof);
  }

  bleedWound(
    char: CharacterInstance,
    bone: number,
    point: THREE.Vector3,
    tier: BloodTier,
    opts?: { normal?: THREE.Vector3; zone?: string; duration?: number; spurtPower?: number; soak?: number; soakMost?: number },
  ): void {
    if (isMachine(char) || this.fire.sooted(char)) return;
    this.noteBleed(char, bone <= 4 ? 'torso' : 'limb');
    this.surfaceBlood.bleedWound(char, {
      bone,
      point,
      tier,
      normal: opts?.normal,
      zone: opts?.zone,
      duration: opts?.duration,
      spurtPower: opts?.spurtPower,
      soak: opts?.soak,
      soakMost: opts?.soakMost,
    });
  }

  private noteBleed(char: CharacterInstance, kind: DeathBleedKind): void {
    this.sealed.delete(char);
    const prev = this.charBleed.get(char);
    if (!prev || bleedRank(kind) > bleedRank(prev)) {
      this.charBleed.set(char, kind);
    }
    const body = this.owned.get(char);
    if (body && bleedRank(kind) > bleedRank(body.bleedKind)) {
      body.bleedKind = kind;
      this.pours.upgradeDeathPool(char.root, kind);
    }
  }

  markWallSplat(char: CharacterInstance): void {
    const rag = this.owned.get(char)?.rag;
    if (rag) rag.nextSlamSplatAt = this.ctx.time.elapsed + 0.35;
  }

  clutchWound(char: CharacterInstance, heldBone: number | null, handBone?: number, forearmBone?: number): void {
    if (isMachine(char)) return;
    this.surfaceBlood.setClutch(char, heldBone, handBone, forearmBone);
  }

  stopBleed(char: CharacterInstance, zone?: string): void {
    this.surfaceBlood.stopBleeding(char, zone);
  }

  soakPool(char: CharacterInstance, floorY: number, amount?: number): void {
    if (isMachine(char) || this.fire.sooted(char)) return;
    this.surfaceBlood.soakPool(char, floorY, amount);
  }

  wetAt(x: number, y: number, z: number, clearance?: number): boolean {
    return this.blood.wetAt(x, y, z, clearance);
  }

  sheetDeposit(point: THREE.Vector3, normal: THREE.Vector3, radius: number, ink: number,
    collider?: RAPIER.Collider | null, dose?: { remaining: number }): void {
    const contacts = this.blood.contacts;
    if (contacts) contacts.sheet(contacts.id(this), point, normal, radius, ink, collider, dose);
  }

  init(): void {
    if (this.ready) return;
    this.ready = true;
    this.ctx.physics.preStep.add(this.onPreStep);
    this.ctx.physics.radialListeners.add(this.onRadial);
    this.ctx.physics.bandListeners?.add(this.onRadial);
    // "Clear at wave break": the floor is swept when the wave ends. Each screen sweeps its own.
    this.ctx.events.on?.('wave:clear', () => {
      if (messBudget().clearAtBreak) this.sweep();
    });
  }

  /**
   * Clears the floor in plain sight without a pop: the dead and their limbs sink, pieces shrink, blood fades, all over a
   * couple of seconds. The living, down or up, are left alone.
   */
  sweep(): void {
    const now = this.ctx.time.elapsed;
    this.pastes.clear(char => this.retireEffects(char, true));
    for (const b of this.bodies) {
      if (b.sinking < 0 && !b.down && b.vapor < 0) {
        this.retireEffects(b.char, true);
        this.sinkBody(b);
      }
    }
    let hasBakedLimbs = false;
    for (const l of this.limbs) {
      if (l.sinking >= 0) continue;
      this.fire.forget(l.piece);
      if (l.slot >= 0) {
        // Baked limbs sink together as one batch mesh instead of popping back into individual SkinnedMeshes.
        l.rag.freeze();
        l.rag.dropRest();
        this.mess.woke(l.piece as never);
        this.mess.forgetLimb(l);
        this.stopLimbEmitters(l);
        l.sinking = now;
        hasBakedLimbs = true;
      } else {
        this.sinkLimb(l);
      }
    }
    if (hasBakedLimbs) this.farLimbSweep = now;
    this.sweepPieces();
    // The baked ones sink together, as one mesh.
    if (this.farBodies.length > 0) {
      this.farSweep = now;
      for (const f of this.farBodies) {
        f.sinking = this.farSweep;
        f.rag.dropRest();
        if (f.fire) {
          this.fire.forget(f.fire);
          f.fire = null;
        }
      }
    }
    (this.ctx.render.decals as { fadeOut?(seconds: number): void }).fadeOut?.(GoreTuning.sinkSeconds);
  }

  private sweepPieces(): void {
    this.pendingSliceSpills.length = 0;
    this.trail.clear();
    this.chunks.dismiss();
    this.fabric.clear();
    this.flaps.clear();
    this.sliced.dismiss();
    this.ropes.clear();
    this.pours.clear();
    // Clear active blood pools/wet spots/tracks/queued stains so the cleaned floor isn't re-stained or walked through.
    this.blood.sweep();
    this.tracks.clear();
    (this.ctx.fx as unknown as { core?: { stains?: { clear?(): void } } })?.core?.stains?.clear?.();
  }

  resettle(place: (at: THREE.Vector3) => THREE.Vector3 | null): void {
    this.pastes.clear(char => this.retireEffects(char, true));
    this.sweepPieces();
    for (const f of [...this.farBodies]) if (f.sinking < 0 && place(this.under(f.rag))) this.standUp(f);
    for (const b of [...this.bodies]) if (b.vapor < 0) this.layElsewhere(b, place);
    for (const l of [...this.limbs]) this.layElsewhere(l, place);
  }

  /** The point on the floor under a body. */
  private under(rag: Rag): THREE.Vector3 {
    return _under.set(rag.center.x, rag.resting ? rag.restMin.y : rag.center.y - 0.15, rag.center.z);
  }

  /** Moves a body or a limb as it lies, a hand above the spot, and lets it settle there. One nailed to a wall stays. */
  private layElsewhere(target: PinTarget, place: (at: THREE.Vector3) => THREE.Vector3 | null): void {
    const { rag } = target;
    if (!rag || target.sinking >= 0 || target.stakes.length > 0) return;
    const to = place(this.under(rag));
    if (!to) return;
    const by = to.clone().sub(_under);
    this.wake(target);
    for (const part of rag.parts) {
      const t = part.body.translation();
      part.body.setTranslation({ x: t.x + by.x, y: t.y + by.y + 0.1, z: t.z + by.z }, true);
    }
    rag.poseFresh = false;
    rag.drive();
  }

  // -------------------------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------------------------

  /** True once a character has died into this system. Its animation must no longer be updated. */
  owns(char: CharacterInstance): boolean {
    const body = this.owned.get(char);
    return (body !== undefined && body.down === null) || this.pastes.has(char);
  }

  raycastCharacter(char: CharacterInstance, origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, precise = false): CapsuleHit | null {
    const info = rigInfo(char.rig);
    const hips = char.bones[0]!.matrixWorld.elements;
    if (!rayNearSphere(
      origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, hips[12]!, hips[13]!, hips[14]!, info.reach[0]!, maxDist,
    )) return null;
    let skip: Uint8Array | null = null;
    if (char.severed.size > 0) {
      markSevered(info, char.severed, _skip);
      skip = _skip;
    }
    if (precise && DevFlags.preciseHits && char.mesh?.isSkinnedMesh) {
      const hit = nextCapsuleHit();
      const skin = raySkin(char.mesh, char.rig, skip, origin, dir, maxDist, hit);
      const kit = rayKit(char.bones, char.rig, skip, origin, dir, skin ? hit.distance : maxDist, hit, skin ? hit.bone : -1);
      return skin || kit ? hit : null;
    }
    if (!rayBones(info, char.bones, skip, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist)) return null;
    const hit = nextCapsuleHit();
    boneRayContact(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, hit.point, hit.normal);
    hit.surface = undefined;
    hit.distance = boneRay.distance;
    hit.bone = boneRay.bone;
    hit.region = char.rig.bones[boneRay.bone]!.region;
    return hit;
  }

  raycastCorpses(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, precise = false, pellet = false): CorpseHit | null {
    let best = maxDist;
    let bestHandle: DeadBody | LooseLimb | null = null;
    let bestBone = -1;
    let attached = false;
    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;
    const dx = dir.x;
    const dy = dir.y;
    const dz = dir.z;
    const out = corpseRing[corpseAt = (corpseAt + 1) % corpseRing.length]!;
    out.surface = undefined;
    out.body = undefined;
    if (this.farBodies.length > 0) this.standOnRay(ox, oy, oz, dx, dy, dz, maxDist);
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      // A body that is only down is still an enemy, and enemies have their own ray test.
      if (b.sinking >= 0 || b.down) continue;
      const hips = b.char.bones[0]!.matrixWorld.elements;
      if (!rayNearSphere(ox, oy, oz, dx, dy, dz, hips[12]!, hips[13]!, hips[14]!, b.info.reach[0]!, best)) continue;
      if (precise && DevFlags.preciseHits) {
        if (b.char.mesh?.isSkinnedMesh) {
          const hit = this.raycastCharacter(b.char, origin, dir, best, true);
          if (this.faces.raycastAttached(b.char, origin, dir, hit?.distance ?? best, out)) {
            best = out.distance;
            bestHandle = null;
            attached = true;
            continue;
          }
          if (!hit) continue;
          best = hit.distance;
          bestHandle = b;
          bestBone = hit.bone;
          out.point.copy(hit.point);
          out.normal.copy(hit.normal);
          out.surface = hit.surface;
          continue;
        }
        if (b.plates.length > 0) {
          const hit = nextCapsuleHit();
          if (rayKit(b.char.bones, b.info.rig, b.skip, origin, dir, best, hit)) {
            best = hit.distance;
            bestHandle = b;
            bestBone = hit.bone;
            out.point.copy(hit.point);
            out.normal.copy(hit.normal);
            out.surface = hit.surface;
            continue;
          }
        }
      }
      if (rayBones(b.info, b.char.bones, b.skip, ox, oy, oz, dx, dy, dz, best)) {
        out.surface = undefined;
        best = boneRay.distance;
        bestHandle = b;
        bestBone = boneRay.bone;
        boneRayContact(ox, oy, oz, dx, dy, dz, out.point, out.normal);
      }
    }
    for (let i = 0; i < this.limbs.length; i++) {
      const l = this.limbs[i]!;
      if (l.sinking >= 0) continue;
      const c = l.rag.center;
      if (!rayNearSphere(ox, oy, oz, dx, dy, dz, c.x, c.y, c.z, l.info.reach[l.rootBone]!, best)) continue;
      const mesh = l.piece.mesh;
      if (precise && DevFlags.preciseHits && mesh?.isSkinnedMesh) {
        const hit = nextCapsuleHit();
        const skin = raySkin(mesh, l.info.rig, l.skip, origin, dir, best, hit);
        const kit = rayKit(l.piece.bones, l.info.rig, l.skip, origin, dir, skin ? hit.distance : best, hit, skin ? hit.bone : -1);
        if (!skin && !kit) continue;
        best = hit.distance;
        bestHandle = l;
        bestBone = hit.bone;
        out.point.copy(hit.point);
        out.normal.copy(hit.normal);
        out.surface = hit.surface;
        continue;
      }
      if (rayBones(l.info, l.piece.bones, l.skip, ox, oy, oz, dx, dy, dz, best)) {
        out.surface = undefined;
        best = boneRay.distance;
        bestHandle = l;
        bestBone = boneRay.bone;
        boneRayContact(ox, oy, oz, dx, dy, dz, out.point, out.normal);
      }
    }
    // An organ on the floor is shot before what lies behind it: it bursts (`damageCorpse`).
    const organ = this.chunks.raycastOrgan(origin, dir, best, pellet ? this.ctx.time.elapsed : undefined);
    const slice = this.sliced.raycast(origin, dir, organ >= 0 ? organ : best, out.point, out.normal);
    if (slice) {
      out.surface = undefined;
      out.distance = this.sliced.lastDistance;
      out.handle = slice;
      out.bone = -1;
      out.region = 'chest';
      return out;
    }
    if (organ >= 0) {
      out.surface = undefined;
      out.distance = organ;
      out.point.copy(origin).addScaledVector(dir, organ);
      out.normal.copy(dir).negate();
      out.handle = this.chunks.organHit;
      out.bone = -1;
      out.region = 'chest';
      return out;
    }
    if (!bestHandle) return attached ? out : null;
    out.distance = best;
    out.handle = bestHandle;
    if (bestHandle instanceof DeadBody) out.body = bestHandle.char;
    out.bone = bestBone;
    out.region = bestHandle.info.rig.bones[bestBone]!.region;
    return out;
  }

  // -------------------------------------------------------------------------------------------
  // Ragdolls
  // -------------------------------------------------------------------------------------------

  ragdoll(char: CharacterInstance, options?: RagdollOptions): void {
    this.surfaceBlood.onDeath(char);
    const existing = this.owned.get(char);
    if (existing) {
      const wasDown = existing.down !== null;
      const standing = existing.down?.standing === true || (wasDown && existing.rag?.muscle?.reflex?.phase === 'fall');
      if (wasDown) this.endDown(existing);
      if (wasDown && options?.dying && existing.rag?.active && !options.limp && !options.throw) {
        existing.rag.muscle?.letGo();
        for (const i of options.impulses ?? []) this.push(existing.rag, i.bone, i.point, i.impulse, GoreTuning.bodyLift * 0.3, i.torque);
        if (this.lastSeconds(existing, options, standing)) return;
      }
      if (existing.rag?.active) {
        // Rapid further hits kill outright, and a repeat death call on a body going down is exactly that.
        if (existing.rag.muscle?.collapse && !existing.rag.muscle.collapse.alive) {
          existing.rag.muscle.giveUp();
          existing.holding = false;
        } else {
          existing.rag.muscle?.dropNow();
        }
        if (options?.limp) existing.rag.goLimp();
        if (wasDown && options?.seize && !isMachine(char)) {
          existing.freshAt = this.ctx.time.elapsed;
          if (existing.rag.muscle) {
            existing.rag.muscle.letGo();
            existing.rag.muscle.reflex = null;
            existing.rag.muscle.startSeize(options.seize);
          }
        }
        if (options?.impulses) {
          for (const i of options.impulses) this.push(existing.rag, i.bone, i.point, i.impulse, GoreTuning.bodyLift, i.torque);
        }
        this.strike(existing.rag, options, MuscleTuning.corpseImpact);
        if (options?.throw) existing.rag.shove(_v.copy(options.throw).multiplyScalar(existing.rag.info.mass), options.maxThrow ?? RagTuning.maxBlastSpeed);
      }
      return;
    }
    const body = this.adopt(char);
    this.startRag(body, options?.dying ? { ...options, twitch: 0 } : options);
    if (options?.dying && !options.throw && !options.limp) this.lastSeconds(body, options, true);
    if (options?.throw && body.rag) body.rag.shove(_v.copy(options.throw).multiplyScalar(body.rag.info.mass), options.maxThrow ?? RagTuning.maxBlastSpeed);
  }

  collapse(char: CharacterInstance, options?: CollapseOptions): void {
    this.surfaceBlood.onDeath(char);
    const existing = this.owned.get(char);
    if (existing) {
      // Killed while it was on its feet on its muscles (R4): the same ragdoll goes on, dying on its feet.
      if (existing.down && !(DevFlags.carry && this.dieStanding(existing, options))) {
        this.endDown(existing);
        if (options?.hit && existing.rag?.active) {
          const h = options.hit;
          this.push(existing.rag, h.bone, h.point, _v.copy(h.dir).multiplyScalar(h.force));
          existing.rag.muscle?.jolt(h.bone, h.point, h.dir, joltOf(h.force, existing.info.mass));
        }
      }
      return;
    }
    const body = this.adopt(char);
    this.beginCollapse(body, options);
  }

  /**
   * Dead to the game, and his body goes over and stops in its own way (in between; `falls.ts`, `throes.ts`): a `Reflex` that
   * never gets up. `standing` is false for a man killed where he lay. False if this body cannot.
   */
  private lastSeconds(body: DeadBody, options: RagdollOptions, standing: boolean): boolean {
    const rag = body.rag, muscle = rag?.muscle, dying = options.dying;
    if (!rag || !muscle || !dying || isMachine(body.char) || !isHumanoidRig(body.info) || !muscle.canStand()) return false;
    const hips = rag.parts[0]!;
    hips.body.translation(hips.p);
    // Where he stands, if he does: a corpse's root is at its hips.
    const floor = this.ctx.physics.raycastInto(_v2.copy(hips.p), _down, 2, CG.World, _ground) ? _ground.point.y : hips.p.y - body.info.bind[1]!;
    for (const part of rag.parts) if (part.parent) part.muscle!.pose.copy(part.parent.q).conjugate().multiply(part.q);
    const reflex = new Reflex(rag, muscle, body.char.anim, { lie: Infinity, hurt: 1, groundY: floor, dir: dying.dir, plank: false });
    reflex.shape = { hurt: 1, woozy: 0 };
    reflex.throes = new Throes(dying.kind ?? 'faint', () => muscle.random(), dying.kind ? (standing ? 1 : ThroesTuning.onFloor) : 0);
    muscle.startReflex(reflex);
    if (dying.point && body.skip[dying.bone] !== 1) reflex.wound(dying.bone, dying.point, dying.dir);
    reflex.offFeet(dying.dir, !standing);
    return true;
  }

  /** The nearest few men may take their time dying (`ThroesTuning.most`); the rest lie still. */
  private capThroes(): void {
    const player = this.ctx.player?.position;
    for (let over = 0; over < 4; over++) {
      let n = 0, far = -1;
      let worst: Reflex | null = null;
      for (const b of this.bodies) {
        const reflex = b.rag?.active && !b.down ? b.rag.muscle?.reflex : null;
        if (!reflex?.throes || reflex.phase === 'fall') continue;
        n++;
        const d = player?.isVector3 === true ? b.rag!.center.distanceToSquared(player) : b.rag!.age;
        if (d > far) {
          far = d;
          worst = reflex;
        }
      }
      if (n <= ThroesTuning.most || !worst) return;
      worst.die();
    }
  }

  /** How many bodies may die on their feet at once. */
  private collapseRoom(): number {
    return DevFlags.carry ? GoreTuning.maxCollapses : GoreTuning.maxCollapsesBefore;
  }

  /**
   * A kill on a living body that gore has on its feet (catching its balance, or losing it): the drive it was standing on
   * becomes a death's (`MuscleState.dieOnFeet`), on the same chain at the same speeds, so the reaction it was in the middle
   * of carries into the death with nothing rebuilt. The round that killed it lands as it does on any body dying on its feet.
   * False, and nothing done, when it was not on its feet or there is no room: the caller drops it where it is, as before.
   */
  private dieStanding(body: DeadBody, options?: CollapseOptions): boolean {
    const rag = body.rag;
    const muscle = rag?.muscle;
    const drive = muscle?.collapse;
    if (!rag?.active || !muscle || !drive?.alive || this.collapsing() >= this.collapseRoom()) return false;
    const { char, info } = body;
    const seconds = clamp(options?.duration ?? MuscleTuning.collapseSeconds, 0.3, 5);
    if (!muscle.dieOnFeet(seconds)) return false;
    body.down = null;
    rag.living(false);
    body.freshAt = this.ctx.time.elapsed;
    body.holding = true;
    // Time it spent alive does not count against time to settle.
    rag.age = Math.min(rag.age, 1);
    if (!drive.balancer) {
      const natural = char.anim.play('deathStumble');
      if (natural > 0) char.anim.play('deathStumble', natural / seconds);
    }
    if (options?.strength) muscle.strengthen(options.strength);
    const hit = options?.hit;
    if (hit) {
      const dv = (hit.force * DevFlags.force) / info.mass;
      if (drive.balancer) {
        // Transmit part of the strike through the rigid ribcage/spine into whole-body CoM momentum while keeping
        // strong local r x J recoil on the struck bone (100% of total linear impulse preserved in exact hit.dir).
        const local = 0.45;
        rag.applyImpulse(hit.bone, hit.point, _v.copy(hit.dir).multiplyScalar(hit.force * local));
        rag.shove(_v.copy(hit.dir).multiplyScalar(hit.force * (1 - local)));
        muscle.onBalancerHit(hit.bone, hit.point, hit.dir, dv);
        drive.balancer.update(drive, 0);
      } else {
        // Legacy ghost-pinned fallback: most of the round into where its feet are heading.
        rag.applyImpulse(hit.bone, hit.point, _v.copy(hit.dir).multiplyScalar(hit.force * (1 - MuscleTuning.carryShare)));
        drive.carry(hit.dir, dv);
        this.killingRound(muscle, hit, info.mass, options?.burst);
        char.anim.holdWound?.(hit.bone, hit.point, seconds);
      }
      drive.away.set(hit.dir.x, 0, hit.dir.z).normalize();
      const region = info.rig.bones[hit.bone]!.region;
      if (isLegRegion(region)) drive.shotLeg = drive.weakLeg = region.endsWith('L') ? 1 : -1;
      this.directFall(body, drive, hit, options?.strength);
    }
    if ((options?.twitch ?? 0) > 0 && !isMachine(char)) muscle.startTwitch(options!.twitch!);
    return true;
  }

  /** Both entry paths keep the same chain, contact impulse and release time.
   * Choose the failing side after the normal variation roll, never instead of it. */
  private directFall(body: DeadBody, drive: CollapseDrive, hit: NonNullable<CollapseOptions['hit']>, strength?: LimbStrength): void {
    if (hit.across === undefined || drive.balancer || !drive.anim.beginFall || !isHumanoidRig(body.info) || isMachine(body.char)) return;
    const region = body.info.rig.bones[hit.bone]!.region;
    const weak = strength && strength.legL !== strength.legR ? (strength.legL < strength.legR ? 1 : -1) : 0;
    const side = drive.shotLeg || weak || (Math.abs(hit.across) > 0.24 ? Math.sign(hit.across) : drive.weakLeg);
    const pose = fallPose(region, hit.across, hit.dir, drive.drift, yawOf(drive.facing), side);
    if (drive.anim.beginFall(pose)) {
      drive.fall = pose;
      drive.weakLeg = side;
    }
  }

  private killingRound(muscle: MuscleState, hit: NonNullable<CollapseOptions['hit']>, mass: number, continued = false): void {
    const drive = muscle.collapse;
    const burst = drive?.bullet(continued);
    muscle.jolt(hit.bone, hit.point, hit.dir, joltOf(hit.force, mass), burst);
    if (drive && burst) drive.flinch(hit.bone, hit.dir, MuscleTuning.burstFlinch * joltOf(hit.force, HUMAN_MASS), hit.point);
  }

  private beginCollapse(body: DeadBody, options?: CollapseOptions): void {
    const { duration = MuscleTuning.collapseSeconds, velocity, twitch, hit, strength } = options ?? {};
    const { char, info } = body;
    // Short of GoreTuning.maxSimTime, with time left over to land.
    const seconds = clamp(duration, 0.3, 5);
    const ground = char.root.position.y;
    const yaw = yawOf(char.root.quaternion);
    const useBalancer = DevFlags.balancer && isHumanoidRig(info);
    let drive: CollapseDrive | null = null;
    if (MuscleTuning.enabled && this.collapsing() < this.collapseRoom()) {
      (char.anim as { catchUp?(): void }).catchUp?.();
      drive = new CollapseDrive(char.anim, char.root, char.bones, seconds, velocity);
    }
    this.startRag(body, { velocity, twitch }, useBalancer && drive !== null);
    if (drive && !useBalancer) {
      // A first call only asks how long the action runs, so it can be stretched over the whole collapse.
      // Called AFTER startRag() so measureAnimVelocity measures pre-death motion without a deathStumble spike.
      const natural = char.anim.play('deathStumble');
      if (natural > 0) char.anim.play('deathStumble', natural / seconds);
    }
    const rag = body.rag!;
    if (hit) {
      if (useBalancer && drive) {
        const local = 0.45;
        rag.applyImpulse(hit.bone, hit.point, _v.copy(hit.dir).multiplyScalar(hit.force * local));
        rag.shove(_v.copy(hit.dir).multiplyScalar(hit.force * (1 - local)));
      } else {
        rag.applyImpulse(hit.bone, hit.point, _v.copy(hit.dir).multiplyScalar(hit.force));
      }
    }
    const muscle = rag.muscle;
    if (!muscle) return;
    if (strength) muscle.strengthen(strength, true);
    let hasBalancer = false;
    if (drive && muscle.canStand()) {
      if (useBalancer) {
        drive.balancer = new DynamicBalancer(rag, muscle, this.ctx.physics, ground, yaw);
        hasBalancer = true;
        if (velocity) drive.balancer.seedVelocity(velocity);
      }
      // Its weaker leg goes first, unless a leg was shot just now.
      if (strength && strength.legL !== strength.legR) drive.shotLeg = strength.legL < strength.legR ? 1 : -1;
      if (hit) {
        drive.away.set(hit.dir.x, 0, hit.dir.z).normalize();
        const region = info.rig.bones[hit.bone]!.region;
        if (isLegRegion(region)) drive.shotLeg = region.endsWith('L') ? 1 : -1;
        if (!hasBalancer) char.anim.holdWound?.(hit.bone, hit.point, seconds);
      }
      if (hit && drive.balancer) drive.balancer.onHit(hit.bone, hit.point, hit.dir, (hit.force * DevFlags.force) / info.mass);
      muscle.startCollapse(drive);
      if (hit) this.directFall(body, drive, hit, strength);
      body.holding = true;
    }
    // Under DynamicBalancer, real r x J + localized partShock own the impact whip; legacy random jolt() would fight it.
    if (hit && !hasBalancer) this.killingRound(muscle, hit, info.mass, options?.burst);
  }

  knockdown(char: CharacterInstance, options?: KnockdownOptions): boolean {
    const existing = this.owned.get(char);
    if (existing) {
      if (!existing.down || !existing.rag) return false;
      // A body its owner still runs (stage 4a) takes more than rounds: a further stagger, a fall, a real knockdown.
      if (options && existing.rag.muscle?.collapse?.stand?.led && this.strikeLed(existing, existing.rag, options)) return true;
      this.strikeDown(existing, existing.rag, options);
      if (options?.posture && !isMachine(char) && !existing.rag.muscle?.collapse) {
        existing.rag.muscle?.reflex?.applyPosture(options.posture);
      }
      return true;
    }
    if (!MuscleTuning.enabled || !char.anim.getUp || this.knockedDown() >= GoreTuning.maxKnockdowns) return false;
    this.back.delete(char);
    const t = GoreTuning;
    const stumble = options?.stumble;
    // Catching its balance is a two-legged body's. A dog goes straight over.
    if (stumble && char.rig.bones[HoundBone.jaw]?.name === 'jaw') return false;
    // Losing its balance takes two feet to lose it on, and one of the few places for it. Refused, the caller has the old way.
    // Catching it has places of its own, and takes level ground under both feet when running legacy ghost playback.
    const catching = stumble?.budget !== undefined;
    // Led with feet on the real floor (stage 4b), uneven ground is no reason to refuse it. A body kept on its muscles for
    // good is one of the nearest few (`keep`), whose count its owner keeps, and takes none of the stagger places.
    const floored = catching && stumble!.led === true && DevFlags.alwaysOn && !DevFlags.balancer;
    if (stumble && (!STAND_PASS || this.feetOf(char, catching && !floored) < 2)) return false;
    if (floored) {
      // Match floorFeet()'s rejection threshold so AlwaysOn.take() does not re-adopt a body on a ledge every frame.
      const step = StandTuning.floorStep;
      const y = char.root.position.y;
      _v2.set(char.root.position.x, y + 0.5, char.root.position.z);
      if (!this.ctx.physics.raycastInto(_v2, _down, 0.5 + step, CG.World, _ground) || Math.abs(_ground.point.y - y) > step) {
        return false;
      }
    }
    if (stumble && !(floored && stumble.keep) && (catching ? this.standing() >= t.maxStanding : this.stumbling() >= t.maxStumbles)) return false;
    const hurt = options?.hurt ?? 0.6;
    const ground = char.root.position.y;
    const yaw = yawOf(char.root.quaternion);
    // It reads the pose and the root, so catch up LOD animations and build before the ragdoll takes them over.
    if (stumble) (char.anim as { catchUp?(): void }).catchUp?.();
    const drive = stumble ? new CollapseDrive(char.anim, char.root, char.bones, clamp(stumble.seconds, 0.2, 3), options.velocity) : null;
    const strength = options?.strength;
    if (drive && catching) {
      const stand = drive.stand = new Stand(stumble!.budget! * (strength ? strengthBudget(strength, (options?.painSensitivity ?? hurt) >= ReflexTuning.painFrom) : 1));
      // Led (stage 4a): its owner goes on running it. The balancer has no animation for an owner to lead.
      if (stumble!.led && !DevFlags.balancer) {
        stand.led = true;
        stand.told = stumble!.told === true;
        stand.keep = stumble!.keep === true;
        if (!stand.told && DevFlags.alwaysOn && isHumanoidRig(rigInfo(char.rig)) && !isMachine(char)) drive.trackStance();
        drive.leadAt.copy(drive.ghost);
        drive.leadYaw = yaw;
        // Taken with no hit (stage 4b): at full strength, nothing loosened, where it looks as its animation does.
        if (stand.keep && stumble!.budget! >= 1 && !options?.impulses) stand.steady();
      }
    }
    const body = this.adopt(char);
    body.down = new Knockdown(options?.rise ?? t.knockdownRise, hurt);
    // On its feet nothing throws the limbs: the balancer/animator is handling balance, and a kick would take its feet off the floor.
    // Its feet are planted, so they start still, and its hips at the speed it was reeling.
    this.startRag(body, { velocity: options?.velocity, impact: drive ? undefined : options?.impact }, drive !== null);
    const rag = body.rag!;
    const muscle = rag.muscle!;
    // Its wounds are already on it, so they are there from the first frame.
    if (strength) muscle.strengthen(strength, true);
    const dir = options?.impact?.dir ?? options?.topple ?? null;
    const plank = !drive && options?.topple !== undefined;
    const posture = !drive && !isMachine(char) ? options?.posture : undefined;
    const reflex = new Reflex(rag, muscle, char.anim, { lie: options?.lie ?? t.knockdownLie, hurt, groundY: ground, dir, plank, knockout: !drive && options?.knockout, posture });
    muscle.startReflex(reflex);
    if (!drive && options?.maxThrow === undefined) reflex.loseFeet(options?.velocity);
    if (drive) {
      if (DevFlags.balancer && isHumanoidRig(body.info)) {
        drive.balancer = new DynamicBalancer(rag, muscle, this.ctx.physics, ground, yaw);
        if (options?.velocity) drive.balancer.seedVelocity(options.velocity);
      }
      // The Reflex waits (`MuscleState.sampleReflex`) while the same chain balances or stumbles.
      drive.alive = true;
      const wound = options?.wound;
      const struck = wound ? body.info.rig.bones[wound.bone]?.region : undefined;
      if (struck && isLegRegion(struck)) drive.shotLeg = struck.endsWith('L') ? 1 : -1;
      else if (strength && strength.legL !== strength.legR) drive.shotLeg = strength.legL < strength.legR ? 1 : -1;
      muscle.startCollapse(drive);
    }
    this.strikeDown(body, rag, options, true);
    if (drive?.balancer && options?.impulses && options.impulses.length > 0) drive.balancer.update(drive, 0);
    if (!drive && options?.topple) muscle.tip(options.topple);
    if (reflex.knockout && dir && options?.wound) this.knockOut(rag, options.wound.point, dir);
    if (options?.roll && STRENGTH_PASS) reflex.roll(options.roll);
    body.down.center.copy(rag.center);
    body.down.standing = drive !== null;
    body.down.led = drive?.stand?.led === true;
    body.down.landed = false;
    body.down.groundY = ground;
    if (body.down.led && DevFlags.alwaysOn) rag.living(true);
    body.down.strength = drive ? clamp(drive.stand ? drive.stand.support : drive.support) : 0;
    return true;
  }

  /**
   * A hit on a led body (stage 4a) that is more than a round. With a `stumble` and a `budget` it is a further stagger: it has
   * no more left to catch this one with than a body fresh on its feet would have, and the round lands as rounds do (false:
   * the caller strikes it). With a `stumble` and no `budget` it is a fall it will not catch: the stand becomes a stumble that
   * can only end on the floor. With neither, and no `cost`, it is knocked off its feet: the same ragdoll, with the fall a
   * fresh knockdown would have (a new `Reflex`, the trunk locked and tipped, knocked cold, the limbs thrown). A round
   * (`cost`) is the caller's. True when it was dealt with here.
   */
  private strikeLed(body: DeadBody, rag: Rag, options: KnockdownOptions): boolean {
    const muscle = rag.muscle!;
    const drive = muscle.collapse!;
    const stand = drive.stand!;
    const down = body.down!;
    const stumble = options.stumble;
    const strength = options.strength;
    if (stumble?.budget !== undefined) {
      stand.budget = Math.min(stand.budget, stumble.budget * (stand.between?.temper.grit ?? 1) * (strength ? strengthBudget(strength, (options.painSensitivity ?? down.hurt) >= ReflexTuning.painFrom) : 1));
      stand.reel(true);
      return false;
    }
    if (!stumble && options.cost !== undefined) return false;
    if (options.hurt !== undefined) down.hurt = options.hurt;
    if (options.rise !== undefined) down.rise = options.rise;
    if (stumble) {
      const reflex = muscle.reflex;
      if (reflex) {
        if (options.lie !== undefined) reflex.lie = options.lie;
        reflex.hurt = down.hurt;
        if (options.roll && STRENGTH_PASS) reflex.roll(options.roll);
      }
      muscle.failStand(clamp(stumble.seconds, 0.2, 3));
      this.strikeDown(body, rag, options);
      down.led = false;
      rag.living(false);
      return true;
    }
    // Off its feet: what was holding it goes on this frame, and the fall is a knockdown's from where the body is.
    const dir = options.impact?.dir ?? options.topple ?? null;
    const reflex = new Reflex(rag, muscle, body.char.anim, {
      lie: options.lie ?? GoreTuning.knockdownLie, hurt: down.hurt, groundY: drive.ghost.y, dir, plank: options.topple !== undefined, knockout: options.knockout,
      posture: !isMachine(body.char) ? options.posture : undefined,
    });
    // What the hit gave it on top of the walk it was on (a kick's launch): on the whole body, as the speed a fresh
    // knockdown starts at would be.
    if (options.velocity) {
      _v.copy(options.velocity).sub(drive.drift);
      if (_v.lengthSq() > 1) rag.shove(_v.multiplyScalar(rag.info.mass), options.maxThrow ?? RagTuning.maxBlastSpeed);
    }
    muscle.endStand(options.topple === undefined && !options.impulses ? 'thrown' : 'momentum');
    muscle.startReflex(reflex);
    if (options.maxThrow === undefined) reflex.loseFeet(options.velocity);
    if (strength) muscle.strengthen(strength);
    this.strikeDown(body, rag, options, true);
    this.strike(rag, options, 1);
    if (options.topple) muscle.tip(options.topple);
    if (reflex.knockout && dir && options.wound) this.knockOut(rag, options.wound.point, dir);
    if (options.roll && STRENGTH_PASS) reflex.roll(options.roll);
    down.standing = down.led = false;
    rag.living(false);
    down.landed = false;
    down.groundY = drive.ghost.y;
    down.strength = 0;
    return true;
  }

  /** How many shins a character has left to stand on. With `level` (legacy ghost only), none if ground is uneven. */
  private feetOf(char: CharacterInstance, level = false): number {
    const info = rigInfo(char.rig);
    markSevered(info, char.severed, _skip);
    let n = 0;
    for (let i = 0; i < info.count; i++) {
      const joint = info.rig.bones[i]!.joint;
      if (joint?.role !== 'leg' || joint.kind !== 'hinge' || _skip[i] === 1) continue;
      n++;
      if (!DevFlags.balancer && level && !this.levelUnder(_v.setFromMatrixPosition(char.bones[info.children[i]![0] ?? i]!.matrixWorld), char.root.position.y)) return 0;
    }
    return n;
  }

  /**
   * Feet on the real floor (stage 4b): the floor under each foot of a led body, from a raycast down through where its
   * animation had the foot last frame, as metres over the floor its owner walks it on (`CollapseDrive.floorTo`). A foot
   * that has hardly moved keeps what it found (about a ray a foot every few frames while it is planted). False when there
   * is no floor its owner could be standing on under the body itself: a ledge, not a stair.
   */
  private floorFeet(drive: CollapseDrive, muscle: MuscleState): boolean {
    const n = muscle.footCount;
    const y = drive.ghost.y;
    const step = StandTuning.floorStep;
    if (drive.pinned) {
      for (let i = 0; i < n; i++) {
        const at = drive.pinAt[i];
        if (!at) continue;
        // His own steps have found their floor.
        if (drive.legs && drive.legs.on > 0) {
          drive.floorTo[i] = 0;
          drive.floorRay[i * 3] = NaN;
          continue;
        }
        const k = i * 3;
        const was = drive.floorRay;
        if (Math.abs(was[k]! - at.x) < 0.03 && Math.abs(was[k + 1]! - at.z) < 0.03 && Math.abs(was[k + 2]! - y) < 0.02) continue;
        was[k] = at.x;
        was[k + 1] = at.z;
        was[k + 2] = y;
        _v2.set(at.x, y + step + 0.2, at.z);
        const hit = this.ctx.physics.raycastInto(_v2, _down, 2 * step + 0.2, CG.World, _ground);
        // Nothing under a foot within a stair's reach: the edge of a ledge. It stands where its animation has it.
        drive.floorTo[i] = hit ? clamp(_ground.point.y - y, -step, step) : 0;
      }
    }
    // Its owner's place over a drop or under a step no stair has: let go there, as before.
    _v2.set(drive.ghost.x, y + 0.5, drive.ghost.z);
    if (!this.ctx.physics.raycastInto(_v2, _down, 0.5 + step, CG.World, _ground)) return false;
    return Math.abs(_ground.point.y - y) <= step;
  }

  /** True if the ground under `at` is within `StandTuning.uneven` of `y`. */
  private levelUnder(at: THREE.Vector3, y: number): boolean {
    const reach = StandTuning.uneven;
    _v2.set(at.x, y + 0.5, at.z);
    return this.ctx.physics.raycastInto(_v2, _down, 0.5 + reach, CG.World, _ground) && Math.abs(_ground.point.y - y) <= reach;
  }

  /**
   * The round that knocked it cold snaps the head back on this frame, about the neck and away from the round, with nothing in
   * the neck to stop it (`ReflexTuning.koHead`). Torque across the one joint, so it moves the body as a whole no more than a
   * round does. As heavy as every other jolt (`MuscleTuning.joltMassExp`).
   */
  private knockOut(rag: Rag, point: THREE.Vector3, dir: THREE.Vector3): void {
    const head = rag.parts.find(p => p.muscle?.role === 'head');
    if (!head) return;
    head.body.translation(head.p);
    _v.copy(point).sub(head.p).cross(_v2.copy(dir).normalize());
    if (_v.lengthSq() < 1e-8) return;
    rag.muscle!.whip(head.bone, _v.normalize(), ReflexTuning.koWhip * massShare(rag.info.mass, MuscleTuning.joltMassExp));
  }

  /** A hit on a body that is down and alive. It is added to whatever the body was doing. */
  private strikeDown(body: DeadBody, rag: Rag, options: KnockdownOptions | undefined, fresh = false): void {
    const muscle = rag.muscle;
    if (options?.strength && !fresh) muscle?.strengthen(options.strength);
    if (!fresh && body.down && muscle?.reflex && options?.cost !== undefined) {
      if (options.rise !== undefined) body.down.rise = options.rise;
      if (options.hurt !== undefined) body.down.hurt = muscle.reflex.hurt = options.hurt;
      if (options.lie !== undefined) muscle.reflex.lie = options.lie;
    }
    const stumble = muscle?.collapse?.alive ? muscle.collapse : null;
    // Health loss belongs to the hit, even when its impulse is split over several parts or absent.
    let cost = options?.cost ?? 0;
    if (options?.impulses) {
      for (const i of options.impulses) {
        const force = i.impulse.length();
        const dv = (force * DevFlags.force) / rag.info.mass;
        if (stumble?.stand && force > 0) {
          stumble.stand.hit(dv, cost);
          cost = 0;
        }
        if (stumble?.balancer && force > 0) {
          // Closed-loop balancer: full ballistic impulse lands directly on the bone (lever-arm r x J + CoM momentum),
          // plus equal-and-opposite internal joint whip (`muscle.jolt`) scaled by mass.
          this.push(rag, i.bone, i.point, i.impulse, 0, i.torque);
          muscle?.onBalancerHit(i.bone, i.point, _v.copy(i.impulse).divideScalar(force), dv);
          muscle?.jolt(i.bone, i.point, _v.copy(i.impulse).divideScalar(force), joltOf(force, rag.info.mass) * 0.45);
        } else if (stumble?.stand && force > 0) {
          // Legacy ghost-pinned balance: all of it lands on the body, with no lift.
          this.push(rag, i.bone, i.point, i.impulse, 0, i.torque);
          // On its muscles and led (stage 4b), the part it struck goes loose for a moment.
          const st = StandTuning;
          if (stumble.stand.led && st.limbSlack > 0) muscle?.slacken(i.bone, Math.min(st.limbSlackMost, st.limbSlack + st.limbSlackPerDv * dv), dv);
          stumble.carry(_v.copy(i.impulse).divideScalar(force), dv);
          muscle?.jolt(i.bone, i.point, _v.copy(i.impulse).divideScalar(force), joltOf(force, rag.info.mass), options.react?.burst);
        } else if (stumble && force > 0) {
          this.push(rag, i.bone, i.point, _v.copy(i.impulse).multiplyScalar(1 - MuscleTuning.carryShare), GoreTuning.bodyLift, i.torque);
          stumble.carry(_v.copy(i.impulse).divideScalar(force), dv);
          muscle?.jolt(i.bone, i.point, _v.copy(i.impulse).divideScalar(force), joltOf(force, rag.info.mass), options.react?.burst);
        } else {
          this.push(rag, i.bone, i.point, i.impulse, GoreTuning.bodyLift, i.torque);
          if (force > 0) muscle?.jolt(i.bone, i.point, _v.copy(i.impulse).divideScalar(force), joltOf(force, rag.info.mass));
        }
        // How hard it was hit, for how long it stays down, not how far it moves: that is left as it was for every size.
        muscle?.reflex?.struck(joltOf(force, HUMAN_MASS));
      }
    }
    if (cost > 0) stumble?.stand?.hit(0, cost);
    // Never fire limb-throw `muscle.kick` on a standing active ragdoll: it would kick the feet off the floor.
    if (!stumble && !fresh) this.strike(rag, options, MuscleTuning.corpseImpact);
    const wound = options?.wound;
    if (wound && body.skip[wound.bone] !== 1) muscle?.reflex?.wound(wound.bone, wound.point, options?.impulses?.[0]?.impulse);
    // Once per hit, after taking the pose. Several hits may land before the first physics step (age still zero).
    if (options?.react && stumble && !stumble.balancer) stumble.react(options.react);
  }

  /** The drive of a body gore has on its feet with its owner still running it (stage 4a), or null. */
  private ledDrive(char: CharacterInstance): CollapseDrive | null {
    const b = this.owned.get(char);
    const drive = b?.down && b.rag?.active ? b.rag.muscle?.collapse : null;
    return drive?.alive && drive.stand?.led ? drive : null;
  }

  /** Where his owner would have him fall (`movement.ts`, `STEP_DOWN`): it reads the map's own floors, so this does. */
  private readonly edge = (x: number, y: number, z: number): boolean => y - (this.ctx.world?.nav?.groundHeight?.(x, y + 1.15, z) ?? y) > 0.85;

  stanceTravel(char: CharacterInstance, dt: number, pushedX: number, pushedZ: number, step: THREE.Vector3): void {
    const drive = this.ledDrive(char);
    if (!drive?.legs?.travel(dt, pushedX, pushedZ, step, this.edge)) drive?.stance?.travel(dt, pushedX, pushedZ, step);
  }

  feel(char: CharacterInstance, condition: Condition, hurt: number, rise: number): void {
    const b = this.owned.get(char);
    const reflex = b?.rag?.muscle?.reflex;
    if (!b?.down || !reflex) return;
    b.down.hurt = reflex.hurt = hurt;
    b.down.rise = rise;
    reflex.shape = { hurt: condition.hurt, woozy: condition.woozy };
  }

  goOver(char: CharacterInstance, agony: ThroesKind | null = null): void {
    const muscle = this.owned.get(char)?.rag?.muscle;
    if (!muscle?.reflex) return;
    muscle.reflex.ways = true;
    // As long as he is there, with most of his strength.
    muscle.reflex.agony = agony ? new Throes(agony, () => muscle.random(), 4) : null;
  }

  steer(char: CharacterInstance, at: THREE.Vector3, yaw: number, reeling: boolean): void {
    this.ledDrive(char)?.steer(at, yaw, reeling);
  }

  giveBack(char: CharacterInstance): boolean {
    const drive = this.ledDrive(char);
    if (!drive) return false;
    this.handStanding(this.owned.get(char)!, drive);
    return true;
  }

  dropStanding(char: CharacterInstance): boolean {
    if (!this.ledDrive(char)) return false;
    const b = this.owned.get(char)!;
    b.rag!.muscle!.loseFooting('momentum');
    b.rag!.living(false);
    b.down!.standing = b.down!.led = false;
    b.down!.strength = 0;
    return true;
  }

  keepStanding(char: CharacterInstance, keep: boolean): void {
    const stand = this.ledDrive(char)?.stand;
    if (stand) stand.keep = keep;
  }

  loosen(char: CharacterInstance, rest: number, shake: number, condition?: Condition | null): void {
    const drive = this.ledDrive(char);
    const stand = drive?.stand;
    if (!drive || !stand) return;
    stand.rest = clamp(rest);
    stand.shake = clamp(shake);
    if (condition && DevFlags.recovery === 'between') {
      let fresh = false;
      // Taken by the hit itself, a frame ago: what that did to it counts.
      if (!stand.between) {
        stand.between = new Between(balanceTraits(char.root).side);
        if (stand.since < StandTuning.rampSeconds) stand.between.hit(stand.loose, 0);
        fresh = true;
      }
      stand.between.feel(condition, balanceTraits(char.root).latency);
      const rag = this.owned.get(char)!.rag!;
      const reflex = rag.muscle!.reflex;
      if (reflex) reflex.lie = Math.max(reflex.lie, stand.between.temper.lie);
      if (!drive.legs && humanChain(char.rig) && rag.muscle!.footCount === 2) {
        // His hands are his legs' to see to now (`brace.ts`).
        drive.handSupport?.offFeet();
        drive.handSupport = undefined;
        drive.legs = new Legs(drive, rag, stand, Math.floor(Math.random() * 1e9), char.rig.height / HUMAN_HEIGHT);
      }
      // Just up off the floor, he has not got his balance yet: it comes back on steps of his own, not in one frame.
      if (fresh && this.ctx.time.elapsed - (this.upAt.get(char) ?? -Infinity) < UP_SECONDS) {
        this.upAt.delete(char);
        const bad = Math.max(condition.hurt, condition.woozy);
        stand.between.hit(lerp(0.1, 0.5, bad), 0);
        const push = lerp(0.14, 0.42, bad);
        const way = yawOf(char.root.quaternion) + (Math.random() - 0.5) * lerp(1, 4, condition.woozy);
        drive.legs?.hit(Math.sin(way) * push, Math.cos(way) * push);
      }
    } else {
      stand.between = null;
      drive.legs?.restore();
      drive.legs = null;
    }
  }

  /**
   * For an owner's calls on the animator of a body gore has led (`stumble`, `flinch`: they read the root's place and yaw):
   * puts the root where the animation stands until `unpresent`. False, and nothing done, for any other body.
   */
  present(char: CharacterInstance): boolean {
    const drive = this.ledDrive(char);
    drive?.present();
    return drive !== null;
  }

  unpresent(char: CharacterInstance): void {
    this.ledDrive(char)?.unpresent();
  }

  setStrength(char: CharacterInstance, strength: LimbStrength): void {
    const b = this.owned.get(char);
    if (b?.down) b.rag?.muscle?.strengthen(strength);
  }

  tug(char: CharacterInstance, pull: (position: THREE.Vector3, velocity: THREE.Vector3) => void): THREE.Vector3 | null {
    const b = this.owned.get(char);
    const rag = b?.down ? b.rag : null;
    if (!rag?.active) return null;
    const part = rag.parts.find(p => p.bone === CHEST) ?? rag.parts[Math.min(1, rag.parts.length - 1)];
    if (!part) return null;
    part.body.translation(_tugAt);
    part.body.linvel(_tugV);
    pull(_tugAt, _tugV);
    part.body.setLinvel(_tugV, true);
    return _tugAt;
  }

  // -------------------------------------------------------------------------------------------
  // Held and thrown: the Bellows (weapons/bellows.ts)
  // -------------------------------------------------------------------------------------------

  /** The dead body or loose limb a corpse hit named, if it is still there to be handled: not sunk, burnt away or given back. */
  private handled(handle: unknown): PinTarget | null {
    if (handle instanceof DeadBody) {
      return handle.rag && handle.sinking < 0 && handle.vapor < 0 && !handle.down && this.owned.get(handle.char) === handle ? handle : null;
    }
    if (handle instanceof LooseLimb) return handle.sinking < 0 && this.limbs.includes(handle) ? handle : null;
    return null;
  }

  rebound(char: CharacterInstance, speed: number): void {
    const rag = this.owned.get(char)?.rag;
    if (rag?.active) rag.rebound = speed;
  }

  /**
   * A body that is down, alive and held off the floor: it is in the air again as far as its reflexes know, so it does not
   * gather itself to get up in the hand, and once it lands it lies `lie` seconds before it starts up. Called every frame it
   * is held, and once, with a short `lie`, as it is let go. Nothing for a body gore does not have down.
   */
  aloft(char: CharacterInstance, lie: number): void {
    const body = this.owned.get(char);
    const reflex = body?.down ? body.rag?.muscle?.reflex : null;
    if (!reflex) return;
    reflex.lie = lie;
    if (reflex.phase !== 'fall') reflex.thrown();
  }

  /**
   * An execution has hold of a living body on the floor, or lets it go: no blast throws it, it does not get up, and whatever
   * slide it had stops, so it is still under the boot when the boot comes down. The floor can still go from under it.
   */
  holdDown(char: CharacterInstance, on: boolean): void {
    const body = this.owned.get(char);
    const down = body?.down;
    const rag = body?.rag;
    if (!down || !rag || down.held === on) return;
    down.held = on;
    rag.muscle?.reflex?.keepDown(on);
    if (!on || !rag.active) return;
    // The slide of the whole, not the limbs' own movement: it stops where it is without going stiff.
    let mass = 0;
    _v.set(0, 0, 0);
    for (const part of rag.parts) {
      const v = part.body.linvel();
      _v.addScaledVector(_v2.set(v.x, Math.max(v.y, 0), v.z), part.mass);
      mass += part.mass;
    }
    if (mass <= 0) return;
    _v.divideScalar(-mass);
    for (const part of rag.parts) part.body.applyImpulse(_v2.copy(_v).multiplyScalar(part.mass), true);
  }

  /** Where a body gore has is: its hips, written to `out`. A character (dead, or down and alive) or a corpse hit. False if gore has no such body. */
  /**
   * His feet kicked out from under him (owner, 2026-12-06: the leg sweep and the ledge kick's hook): on a body gore has just
   * knocked down, both shins and feet are driven along `dir` (flat) at `speed` m/s and the thighs at `thigh` of it, and his
   * chest, neck and head go `counter` m/s the other way and a little down, so he pivots over his feet and lands on his back
   * or side where he stood (a man the kick killed too, on the ragdoll his death made). Each part takes its mass times the
   * change, so a heavier man is moved the same. `out`, when given, receives each part's impulse by bone (the tests read both
   * feet). False when gore has no ragdoll of him.
   */
  sweepFeet(char: CharacterInstance, dir: THREE.Vector3, speed: number, counter = 0, thigh = 0.5, out?: Map<number, THREE.Vector3>): boolean {
    const body = this.owned.get(char);
    const rag = body?.rag;
    if (!body || !rag || rag.parts.length === 0) return false;
    _v.set(dir.x, 0, dir.z);
    if (_v.lengthSq() < 1e-8) return false;
    _v.normalize();
    const B = HumanoidBone;
    // Turn about the pelvis before the nearest palm can take the full load.
    // The extra rotation is a couple. Its impulses cancel, preserving the
    // horizontal drift, and the downward push no longer accelerates the fall.
    let pelvis = 0, upper = 0;
    if (Recovery.brace && counter) for (const part of rag.parts) {
      if (part.bone === B.hips) pelvis = part.mass;
      else if (part.bone === B.chest || part.bone === B.neck || part.bone === B.head) upper += part.mass;
    }
    const pivot = pelvis > 0 ? upper / pelvis : 0;
    const turn = pivot > 0 ? counter * 0.75 : 0;
    for (const part of rag.parts) {
      const b = part.bone;
      let k = 0;
      let down = 0;
      if (b === B.shinL || b === B.shinR || b === B.footL || b === B.footR) k = speed;
      else if (b === B.thighL || b === B.thighR) k = speed * thigh;
      else if (b === B.chest || b === B.neck || b === B.head) { k = -counter - turn; down = counter * 0.5; }
      else if (b === B.hips) { k = turn * pivot; down = -counter * 0.5 * pivot; }
      if (k === 0 && down === 0) continue;
      _v2.copy(_v).multiplyScalar(k * part.mass);
      _v2.y -= down * part.mass;
      part.body.applyImpulse(_v2, true);
      out?.set(b, _v2.clone());
    }
    return true;
  }

  /**
   * A scripted body handed to its ragdoll mid-move (the face dent's man leaving the knee): each part takes the speed and
   * the spin its bone had in the script (`motion`: 6 numbers a bone, world m/s then rad/s), in place of what the ragdoll
   * was seeded with. The seed is read by stepping his animator on (`measureAnimVelocity`), which knows nothing of what a
   * scene's hook laid over his bones: it reads the hook's whole offset as one frame's movement (up to the seed's limits,
   * 14 m/s and 18 rad/s), not the speed the hook had him going. The speeds are his own (he is already moving so), so
   * nothing is scaled by the fall's tempo. False when gore has no ragdoll of him.
   */
  handOver(char: CharacterInstance, motion: Float32Array): boolean {
    const body = this.owned.get(char);
    const rag = body?.rag;
    if (!body || !rag || !rag.active || rag.parts.length === 0) return false;
    for (const part of rag.parts) {
      const o = part.bone * 6;
      if (o + 5 >= motion.length) continue;
      const vx = motion[o]!, vy = motion[o + 1]!, vz = motion[o + 2]!;
      const wx = motion[o + 3]!, wy = motion[o + 4]!, wz = motion[o + 5]!;
      if (!Number.isFinite(vx + vy + vz + wx + wy + wz)) continue;
      // The numbers are the bone's own origin; the body is set by its centre of mass, which swings with the spin (as the
      // ragdoll's own seeds are laid in, rag.ts `create`).
      const com = part.body.worldCom();
      const at = part.body.translation();
      _v.set(wx, wy, wz);
      _v2.set(com.x - at.x, com.y - at.y, com.z - at.z);
      _v3.crossVectors(_v, _v2);
      part.body.setLinvel(part.v.set(vx + _v3.x, vy + _v3.y, vz + _v3.z), true);
      part.body.setAngvel(_v, true);
    }
    // In the air and on its own: no stumble to catch, nothing to brace with.
    rag.muscle?.loseFooting('thrown');
    rag.muscle?.dropNow();
    rag.pushed = true;
    rag.invalidateVelocity();
    body.freshAt = this.ctx.time.elapsed;
    return true;
  }

  seizure(char: CharacterInstance) {
    const rag = this.owned.get(char)?.rag;
    if (!rag?.active) return null;
    return rag.muscle?.seize ?? rag.muscle?.reflex?.seize ?? null;
  }

  /** Starts a seizure on a dead man's ragdoll on purpose (an execution's man convulsing once he is down on his back). */
  seizeBody(char: CharacterInstance, options: SeizeOptions): boolean {
    if (isMachine(char)) return false;
    const body = this.owned.get(char);
    const rag = body?.rag;
    if (!body || !rag || !rag.active || !rag.muscle) return false;
    return rag.muscle.startSeize(options);
  }

  centerOf(target: CharacterInstance | CorpseHit, out: THREE.Vector3): boolean {
    const body = 'handle' in target ? this.handled(target.handle) : this.owned.get(target) ?? null;
    const rag = body?.rag;
    if (!rag) return false;
    out.copy(rag.center);
    return true;
  }

  velocityOf(target: CharacterInstance | CorpseHit, out: THREE.Vector3): boolean {
    const body = 'handle' in target ? this.handled(target.handle) : this.owned.get(target) ?? null;
    const rag = body?.rag;
    if (!rag || !rag.active || rag.parts.length === 0) return false;
    let vx = 0, vy = 0, vz = 0, total = 0;
    for (let i = 0; i < rag.parts.length; i++) {
      const p = rag.parts[i]!;
      const m = p.body.mass() || 1;
      p.body.linvel(_tugV);
      vx += _tugV.x * m;
      vy += _tugV.y * m;
      vz += _tugV.z * m;
      total += m;
    }
    if (total <= 0) return false;
    out.set(vx / total, vy / total, vz / total);
    return true;
  }

  /**
   * One frame of carrying a body by one bone (the Bellows): a corpse or a loose limb by the bone the hit named, a character
   * gore has (dead, or down and alive) by its chest. `pull` gets that bone's position and velocity and changes the velocity,
   * as `tug`; every other part of the chain takes `share` of that change, so the whole body comes along and not only as fast
   * as one forearm can drag eighty kilos through its joints; and `float` of gravity is taken off the chain for the frame, so
   * what hangs from the bone hangs lightly. The joints do the rest: the limbs trail and swing. A frozen body is woken, and
   * stays a moving ragdoll for as long as it is carried. Returns where the bone is, or null once there is nothing to carry
   * (sunk, burnt away, got up, or an organ or a sliced half, which have nothing to hold them by).
   */
  carry(
    target: CorpseHit | CharacterInstance, pull: (position: THREE.Vector3, velocity: THREE.Vector3) => void, share = 0, float = 0,
  ): THREE.Vector3 | null {
    const hit = 'handle' in target ? target : null;
    const body = hit ? this.handled(hit.handle) : this.owned.get(target as CharacterInstance) ?? null;
    const rag = body?.rag;
    if (!body || !rag) return null;
    const whole = body instanceof DeadBody;
    if (whole && (body.sinking >= 0 || body.vapor >= 0)) return null;
    if (!rag.active) {
      this.wake(body);
      if (!rag.active) return null;
      if (whole && !filmHasSet(body.dry)) body.pooled = false;
    }
    if (Gore6.aging) releaseShardContact(rag);
    const now = this.ctx.time.elapsed;
    if (whole) {
      body.freshAt = now;
      body.holdUntil = Math.max(body.holdUntil, now + 0.5);
      // Dying on its feet, it stops trying in the hand. A living body's reflexes are its own (`aloft`).
      if (!body.down && rag.muscle?.collapse) rag.goLimp();
    } else body.crawler?.kill();
    const bone = hit && hit.bone >= 0 ? hit.bone : CHEST;
    const held = rag.partFor(bone);
    held.body.translation(_tugAt);
    held.body.linvel(_tugV);
    _flingV.copy(_tugV);
    pull(_tugAt, _tugV);
    // What the pull added, and what gravity will add this frame that the carry takes back.
    _flingV.subVectors(_tugV, _flingV);
    const up = float > 0 ? -this.ctx.physics.world.gravity.y * rag.gravity * float * this.ctx.time.dt : 0;
    _tugV.y += up;
    held.body.setLinvel(_tugV, true);
    if (share > 0 || up > 0) {
      for (const part of rag.parts) {
        if (part === held) continue;
        part.body.linvel(part.v);
        part.v.addScaledVector(_flingV, share);
        part.v.y += up;
        part.body.setLinvel(part.v, true);
      }
    }
    if (_tugV.lengthSq() >= CCD_ON * CCD_ON) rag.sweep(true);
    rag.pushed = true;
    rag.invalidateVelocity();
    return _tugAt;
  }

  /** `holdPart`'s target and release speed for this call: read by its one pull function, so a hold allocates nothing. */
  private readonly holdAt = new THREE.Vector3();
  private readonly holdV = new THREE.Vector3();
  private holdOn = false;
  private readonly holdPull = (p: THREE.Vector3, v: THREE.Vector3): void => {
    if (!this.holdOn) {
      v.copy(this.holdV);
      return;
    }
    const dt = Math.max(1e-3, this.ctx.time.dt);
    // Straight there on the next step, no faster than a thrown arm: the joints bring the rest of the piece along.
    v.subVectors(this.holdAt, p).divideScalar(dt).clampLength(0, 40);
  };

  spillBrain(at: THREE.Vector3, dir: THREE.Vector3, scale: number): void {
    for (const [kind, size] of [['brain', 0.062], ['brain', 0.05], ['brain', 0.04], ['brain', 0.03], ['cranium', 0.07], ['cranium', 0.05], ['meat', 0.03], ['meat', 0.026]] as const) {
      scatter(dir, 1.4, 1.1, 1, _v);
      randomUnit(_v2);
      _q.setFromUnitVectors(_up, _v2);
      this.chunks.spawn(kind, at.x, at.y, at.z, _v.x, _v.y, _v.z, size * scale, _q, 10);
    }
  }

  maulHead(char: CharacterInstance, blow: HeadBlow): boolean {
    if (isMachine(char) || this.fire.sooted(char)) return false;
    const body = this.owned.get(char);
    return this.faces.maul(char, blow, body !== undefined && body.down === null);
  }

  /**
   * One frame of a whole body in somebody's hands (the ground executions): each named bone is driven toward a place, and a
   * turn if it is given one, with its own strength, and everything else hangs off those and follows by its joints. The
   * bodies stay real: they weigh what they weigh, hit the floor and drag what they are joined to. Living or dead, as long as
   * gore has him as a ragdoll. False when it does not.
   */
  grapple(char: CharacterInstance, goals: readonly GrappleGoal[], dt: number): boolean {
    const body = this.owned.get(char);
    const rag = body?.rag;
    if (!body || !rag || dt <= 0) return false;
    if (!rag.active) {
      this.wake(body);
      if (!rag.active) return false;
    }
    const now = this.ctx.time.elapsed;
    body.freshAt = now;
    body.holdUntil = Math.max(body.holdUntil, now + 0.5);
    const top = 0.9 / Math.max(dt, 1 / 240);
    let fast = 0;
    for (const g of goals) {
      const part = g.hold > 0 || g.add || g.put ? rag.partFor(g.bone) : null;
      if (!part) continue;
      if (g.put && g.at && g.turn && part.bone === g.bone) {
        part.body.translation(part.p);
        part.body.rotation(part.q);
        // Carried, not stopped: with a `max` it goes on at the speed it was moved, and what hangs off it swings after it.
        _tugV.subVectors(g.at, part.p).multiplyScalar(g.put / dt).clampLength(0, g.max);
        part.body.setTranslation(part.p.lerp(g.at, g.put), true);
        part.body.setRotation(part.q.slerp(g.turn, g.put), true);
        part.body.setLinvel(_tugV, true);
        part.body.setAngvel(_tugV.setScalar(0), true);
        rag.poseFresh = false;
        continue;
      }
      part.body.linvel(_tugV);
      if (g.hold > 0 && g.at) {
        part.body.translation(_tugAt);
        _flingV.subVectors(g.at, _tugAt);
        // A hand has no body of its own: the forearm goes where it has to for the hand to be there.
        if (part.bone !== g.bone) _flingV.sub(_v.setFromMatrixPosition(char.bones[g.bone]!.matrixWorld)).add(_v2.setFromMatrixPosition(char.bones[part.bone]!.matrixWorld));
        _flingV.multiplyScalar(Math.min(g.rate, top)).clampLength(0, g.max);
        _flingV.y -= this.ctx.physics.world.gravity.y * rag.gravity * dt;
        _tugV.lerp(_flingV, Math.min(1, g.hold));
      }
      if (g.add) _tugV.add(g.add);
      fast = Math.max(fast, _tugV.lengthSq());
      part.body.setLinvel(_tugV, true);
      if (g.turn && g.hold > 0 && part.bone === g.bone) {
        part.body.rotation(part.q);
        _q.copy(part.q).invert().premultiply(g.turn);
        if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
        const half = Math.acos(Math.min(1, _q.w));
        const sin = Math.sin(half);
        _flingV.set(0, 0, 0);
        if (sin > 1e-4) _flingV.set(_q.x, _q.y, _q.z).multiplyScalar(((2 * half) / sin) * Math.min(g.rate, top)).clampLength(0, 32);
        part.body.angvel(_tugV);
        part.body.setAngvel(_tugV.lerp(_flingV, Math.min(1, g.hold)), true);
      }
    }
    if (fast >= CCD_ON * CCD_ON) rag.sweep(true);
    rag.pushed = true;
    rag.invalidateVelocity();
    return true;
  }

  /**
   * A piece held still in a hand has come to rest as far as physics can tell. Put to sleep there it was laid away in the air
   * (`freezeLimb`: nothing under it) and the throw that followed never moved it: the head left hanging where it was let go.
   */
  private inHand(hit: CorpseHit, seconds: number): void {
    if (hit.handle instanceof LooseLimb) hit.handle.heldUntil = Math.max(hit.handle.heldUntil, this.ctx.time.elapsed + seconds);
  }

  poseHeldPart(hit: CorpseHit, at: THREE.Vector3, rotation: THREE.Quaternion): void {
    const limb = this.handled(hit.handle);
    if (!(limb instanceof LooseLimb) || !limb.rag.active || limb.rag.parts.length !== 1) return;
    this.inHand(hit, 0.3);
    const body = limb.rag.partFor(hit.bone).body;
    body.setTranslation(at, true);
    body.setRotation(rotation, true);
    body.setLinvel(_tugV.setScalar(0), true);
    body.setAngvel(_tugV, true);
    limb.rag.poseFresh = false;
    limb.rag.drive();
  }

  holdPart(hit: CorpseHit, at: THREE.Vector3 | null, velocity?: THREE.Vector3): boolean {
    this.holdOn = at !== null;
    if (at) this.holdAt.copy(at);
    if (velocity) this.holdV.copy(velocity);
    else this.holdV.set(0, 0, 0);
    this.inHand(hit, at ? 0.3 : 1.5);
    // The whole piece takes the held bone's change of speed (share 1), and while held it floats.
    return this.carry(hit, this.holdPull, 1, at ? 1 : 0) !== null;
  }

  /**
   * Throws a whole chain as one: every part is put at the speed `impulse` (newton-seconds) gives the body's mass, at most
   * `GoreTuning.flingMax` m/s, with `keep` of what it was already doing. Unlike a round's push (`Rag.shove`, a few m/s at
   * most) this is a launch: a body flies, lands and is heard landing. For a character gore has (dead, or down and alive) or
   * a corpse hit. False if there is nothing to throw.
   */
  fling(target: CharacterInstance | CorpseHit, impulse: THREE.Vector3, keep = 0, max: number = GoreTuning.flingMax): boolean {
    const body = 'handle' in target ? this.handled(target.handle) : this.owned.get(target) ?? null;
    if (body instanceof DeadBody && (body.sinking >= 0 || body.vapor >= 0)) return false;
    return body !== null && this.throwChain(body, impulse, keep, max);
  }

  private throwChain(target: PinTarget, push: THREE.Vector3, keep: number, max: number = GoreTuning.flingMax): boolean {
    const rag = target.rag;
    const force = push.length();
    if (!rag || force < 1e-3 || !Number.isFinite(force)) return false;
    // Its own copy: waking a chain runs the budget, which has the shared scratch vectors.
    const impulse = _flingPush.copy(push);
    if (!rag.active) {
      if (!this.hasRoom(target)) return false;
      this.wake(target);
      if (!rag.active) return false;
    }
    const whole = target instanceof DeadBody;
    // A loose limb's `info` is the whole body's: it is as heavy as its own chain.
    const mass = Math.max(1, whole ? Math.max(target.info.mass, rag.mass) : rag.mass);
    const speed = Math.min((force * DevFlags.force) / mass, max) * rag.throwScale;
    rag.rebound = 0;
    const velocity = _flingV.copy(impulse).multiplyScalar(speed / force);
    // On its feet (stumbling, or dying there) it leaves them with the throw.
    if (rag.muscle?.collapse && !rag.muscle.collapse.alive) {
      rag.muscle.giveUp();
      if (target instanceof DeadBody) target.holding = false;
    } else {
      rag.muscle?.loseFooting('thrown');
      rag.muscle?.dropNow();
    }
    rag.muscle?.reflex?.thrown();
    if (target instanceof DeadBody && target.down) {
      if (target.down.standing || target.down.led) {
        target.down.standing = false;
        target.down.led = false;
        rag.living(false);
      }
      target.down.landed = false;
    }
    for (const part of rag.parts) {
      part.body.linvel(part.v);
      part.v.multiplyScalar(keep).add(velocity);
      part.body.setLinvel(part.v, true);
    }
    // Fast enough to pass through a wall in one physics step: swept collision until it slows (rag.ts `CCD_ON`).
    if (speed >= CCD_ON) rag.sweep(true);
    // The limbs trail the trunk, as a blast's throw has them.
    rag.muscle?.kick(impulse.divideScalar(force), clamp(speed / GoreTuning.flingMax) * (whole ? massShare(rag.info.mass, MuscleTuning.blastMassExp) : 1));
    rag.pushed = true;
    rag.invalidateVelocity();
    if (whole) {
      target.freshAt = this.ctx.time.elapsed;
      if (!filmHasSet(target.dry)) target.pooled = false;
      target.smearLeft = Math.max(target.smearLeft, 3);
    } else target.crawler?.kill();
    return true;
  }

  /**
   * A directed blast: every dead body and loose limb inside the cone (`cosHalf` about `dir` from `origin`, out to `range`,
   * and anything within `near` metres whichever way it lies) is woken and thrown away from `origin`, with the most at the
   * muzzle and `edge` of it at the far end. The living are not touched: they are thrown by the hit that reaches them
   * (enemies/damage.ts). Returns how many chains it threw. `out`, when given, receives the whole bodies it threw, at most
   * `PUNT_OUT_MAX`, from its start; the entries after the last have `handle` null (a kick's flight tracker watches them,
   * weapons/melee/kickFlight.ts). Its entries are reused and it is never shrunk, so a caller that keeps one array allocates
   * nothing once it has grown. `spare` leaves alone each whole body it answers true for (a friend's kick on the host spares
   * the bodies the host's own kick tracker is following).
   */
  punt(
    origin: THREE.Vector3, dir: THREE.Vector3, range: number, cosHalf: number, impulse: number, near = 0, edge = 0.4, lift = 0.28,
    out?: CorpseHit[], spare?: (char: CharacterInstance, handle: unknown) => boolean,
  ): number {
    let whole = 0;
    // The baked bodies it reaches are stood up to be thrown with the rest, the nearest few, as a blast has them.
    for (let n = 0; n < 4 && this.farBodies.length > 0; n++) {
      let close: FarBody | null = null;
      let best = range;
      for (const f of this.farBodies) {
        if (f.sinking >= 0) continue;
        const d = this.inCone(f.rag.center, origin, dir, range, cosHalf, near);
        if (d >= 0 && d < best) {
          best = d;
          close = f;
        }
      }
      if (!close || !this.mayStand() || !this.standUp(close)) break;
    }
    let thrown = 0;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      if (b.sinking >= 0 || b.down || b.vapor >= 0 || !b.rag) continue;
      if (spare?.(b.char, b)) continue;
      const d = this.inCone(b.rag.center, origin, dir, range, cosHalf, near);
      if (d >= 0 && this.throwChain(b, this.puntImpulse(b.rag.center, origin, dir, d, range, impulse, edge, lift), 0.15)) {
        thrown++;
        if (out && whole < PUNT_OUT_MAX) {
          const hit = out[whole] ?? (out[whole] = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: CHEST, region: 'chest' });
          hit.distance = d;
          hit.point.copy(b.rag.center);
          hit.normal.copy(dir).negate();
          hit.handle = b;
          hit.bone = CHEST;
          hit.region = 'chest';
          whole++;
        }
      }
    }
    // Past the last body thrown this time, the entries say so (`handle` null): the array is never shrunk, so it stays allocated.
    if (out) for (let i = whole; i < out.length; i++) out[i]!.handle = null;
    for (let i = 0; i < this.limbs.length; i++) {
      const l = this.limbs[i]!;
      if (l.sinking >= 0) continue;
      const d = this.inCone(l.rag.center, origin, dir, range, cosHalf, near);
      // A limb is a few kilos: it takes the speed a body would, not the speed that push would give it.
      if (d >= 0 && this.throwChain(l, this.puntImpulse(l.rag.center, origin, dir, d, range, impulse * (l.rag.mass / HUMAN_MASS), edge, lift), 0.15)) thrown++;
    }
    if (thrown > 0) this.enforceBudget();
    return thrown;
  }

  /** Copies the world position of the nearest non-sinking corpse/ragdoll within `maxDist` of `origin` into `out`. */
  nearestCorpse(origin: THREE.Vector3, maxDist: number, out: THREE.Vector3): boolean {
    let bestD2 = maxDist * maxDist;
    let found = false;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      if (b.sinking >= 0 || b.down || b.vapor >= 0 || !b.rag) continue;
      const d2 = b.rag.center.distanceToSquared(origin);
      if (d2 < bestD2) {
        bestD2 = d2;
        out.copy(b.rag.center);
        found = true;
      }
    }
    for (let i = 0; i < this.farBodies.length; i++) {
      const f = this.farBodies[i]!;
      if (f.sinking >= 0) continue;
      const d2 = f.rag.center.distanceToSquared(origin);
      if (d2 < bestD2) {
        bestD2 = d2;
        out.copy(f.rag.center);
        found = true;
      }
    }
    return found;
  }

  /** Metres from `origin` to `at` if it lies in the cone (or within `near`), else -1. */
  private inCone(at: THREE.Vector3, origin: THREE.Vector3, dir: THREE.Vector3, range: number, cosHalf: number, near: number): number {
    const x = at.x - origin.x;
    const y = at.y - origin.y;
    const z = at.z - origin.z;
    const d = Math.hypot(x, y, z);
    if (d > range) return -1;
    if (d <= near) return d;
    return (x * dir.x + y * dir.y + z * dir.z) / d >= cosHalf ? d : -1;
  }

  /** The push on a body `d` metres out: away from `origin`, leaning to the cone's axis, and up enough to leave the floor. */
  private puntImpulse(at: THREE.Vector3, origin: THREE.Vector3, dir: THREE.Vector3, d: number, range: number, impulse: number, edge: number, lift: number): THREE.Vector3 {
    _v3.copy(at).sub(origin);
    if (d > 1e-4) _v3.divideScalar(d);
    else _v3.copy(dir);
    _v3.lerp(dir, 0.5);
    _v3.y = Math.max(_v3.y, 0) + lift;
    return _v3.normalize().multiplyScalar(impulse * lerp(1, edge, clamp(d / range)));
  }

  /**
   * Continuous thrust on a ragdoll bone at `point` (Quiver Delayed Fuse): wakes the body and whips + flings it, the whole
   * body up to `maxSpeed` m/s. `Rag.shove` takes that cap as its second argument once the ragdoll work that adds it is in;
   * before then it is ignored and the shove keeps its own cap (`RagTuning.maxShoveSpeed`).
   */
  thrustBone(char: CharacterInstance, bone: number, point: THREE.Vector3, impulse: THREE.Vector3, maxSpeed = 10): boolean {
    const b = this.owned.get(char);
    const rag = b?.rag;
    if (!b || !rag) return false;
    if (!rag.active) this.wake(b);
    if (!rag.active) return false;
    b.freshAt = this.ctx.time.elapsed;
    rag.applyImpulse(bone, point, _v.copy(impulse).multiplyScalar(0.65));
    (rag as { shove(impulse: THREE.Vector3, maxSpeed?: number): void }).shove(_v2.copy(impulse).multiplyScalar(0.35), maxSpeed);
    return true;
  }

  downed(char: CharacterInstance): DownedBody | null {
    return this.owned.get(char)?.down ?? null;
  }

  /** See net/world/moves.ts: a body that is down gets up as soon as it has come to rest, whatever time it had left to lie. */
  rouse(char: CharacterInstance): void {
    const body = this.owned.get(char);
    const reflex = body?.down ? body.rag?.muscle?.reflex : null;
    if (reflex && body?.down) {
      reflex.lie = 0;
      body.down.roused = true;
    }
  }

  /**
   * True once a body that is down has begun to get itself up (pushing up off the floor, or gathering for the clip), and until
   * it is handed back. Co-op: the host tells the others at this moment, so their copies start up with it (net/world/moves.ts).
   */
  rising(char: CharacterInstance): boolean {
    const body = this.owned.get(char);
    const phase = body?.down ? body.rag?.muscle?.reflex?.phase : undefined;
    return phase === 'struggle' || phase === 'gather';
  }

  handedBack(char: CharacterInstance): 'clip' | 'stand' | 'crawl' | null {
    return this.back.get(char) ?? null;
  }

  private knockedDown(): number {
    let n = 0;
    for (const b of this.bodies) if (b.down && !kept(b)) n++;
    return n;
  }

  /** It died down there. The fall goes on from where it had got to, and this is a corpse from now on. */
  private endDown(b: DeadBody): void {
    b.down = null;
    b.freshAt = this.ctx.time.elapsed;
    const rag = b.rag;
    if (!rag) return;
    rag.living(false);
    // Still stumbling, the death carries on from where the body is: the hold goes, and what the muscles had fades.
    rag.muscle?.loseFooting('dead');
    rag.muscle?.reflex?.die();
    // Time it spent alive does not count against time to settle.
    rag.age = Math.min(rag.age, 1);
  }

  /** Limbs are gathered. The animation takes over from exactly this pose, and the ragdoll goes. */
  private handBack(b: DeadBody): void {
    const { char } = b;
    const rag = b.rag!;
    const reflex = rag.muscle!.reflex!;
    const hips = rag.parts[0]!;
    const chestPart = rag.partFor(CHEST);
    const chest = chestPart !== hips ? chestPart : rag.parts[Math.min(1, rag.parts.length - 1)]!;
    // Lying on its back the feet lie toward +Z, on its front the head does. See getUp.ts.
    _v.copy(chest.p).sub(hips.p).setY(0);
    if (_v.lengthSq() < 1e-3) _v.set(0, 1, 0).applyQuaternion(hips.q).setY(0);
    const away = reflex.kind === 'supine' ? -1 : 1;
    let yaw = Math.atan2(_v.x * away, _v.z * away);
    if (reflex.startU > 0) {
      // Pushed part of the way up, a body sat up has its chest over its hips. The turn that puts that frame's hips where the
      // real ones are says it instead: the part of `hips × frame⁻¹` about the vertical.
      _q2.copy(reflex.startHipsTurn).invert().premultiply(hips.q);
      yaw = yawOf(_q2);
    }
    _v2.copy(hips.p);
    _q.copy(hips.q);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const start = reflex.startHips;
    const root = char.root;
    _v.set(_v2.x - (start.x * c + start.z * s), reflex.groundY, _v2.z - (-start.x * s + start.z * c));
    const height = char.rig.height * (reflex.kind === 'crawl' ? 0.36 : 1);
    if (!placeRecovery(this.ctx.physics, _v2, height, _v)) {
      reflex.blocked();
      b.down!.retryAt = this.ctx.time.elapsed + 0.25;
      return;
    }
    rag.destroy();
    this.release(b);
    root.position.copy(_v);
    root.rotation.set(0, yaw, 0);
    _v3.copy(_v2).sub(root.position).applyAxisAngle(_up, -yaw);
    char.bones[0]!.position.copy(_v3);
    char.bones[0]!.quaternion.copy(_q).premultiply(_q2.setFromAxisAngle(_up, -yaw));
    root.updateMatrixWorld(true);
    char.anim.getUp?.(reflex.kind, b.down!.rise, b.down!.hurt, reflex.startU);
    this.back.set(char, reflex.kind === 'crawl' ? 'crawl' : 'clip');
    if (reflex.shape) this.upAt.set(char, this.ctx.time.elapsed + b.down!.rise);
  }

  /**
   * It caught its balance (`Stand.caught`). The animation has been running under it all along, against the ghost root, so it
   * takes over mid-stride: the root goes where the ghost is, the bones stay as physics left them, and the animator blends
   * out of that pose. Nothing gets up, because nothing went down.
   */
  private handStanding(b: DeadBody, drive: CollapseDrive): void {
    const { char } = b;
    const hips = b.rag!.parts[0]!;
    _v2.copy(hips.p);
    _q.copy(hips.q);
    const snapped = drive.teleported || _v2.distanceToSquared(drive.ghost) > 1.5 * 1.5;
    b.rag!.destroy();
    this.release(b);
    const root = char.root;
    const yaw = yawOf(drive.facing);
    root.position.copy(drive.ghost);
    root.rotation.set(0, yaw, 0);
    if (snapped) {
      char.bones[0]!.position.copy(drive.hipsLocal);
      for (let i = 0; i < drive.local.length; i++) char.bones[i]!.quaternion.copy(drive.local[i]!);
      root.updateMatrixWorld(true);
      this.back.set(char, 'stand');
      return;
    }
    char.bones[0]!.position.copy(_v2).sub(root.position).applyAxisAngle(_up, -yaw);
    char.bones[0]!.quaternion.copy(_q).premultiply(_q2.setFromAxisAngle(_up, -yaw));
    root.updateMatrixWorld(true);
    // Led, its animation never stopped: its stride, its aim and what it was doing carry on, and only the pose blends out.
    if (drive.stand?.led && char.anim.resume) char.anim.resume(StandTuning.ledBlend, drive.local, drive.hipsLocal, drive.off, drive.offHips, drive.offDt);
    else char.anim.blendFrom?.(StandTuning.standBlend);
    this.back.set(char, 'stand');
  }

  /** Out of this system, with the instance left as it is. */
  private release(b: DeadBody): void {
    this.mess.forget(b);
    this.owned.delete(b.char);
    const at = this.bodies.indexOf(b);
    if (at >= 0) this.bodies.splice(at, 1);
  }

  /** Bodies dying on their feet. A living body's stumble runs on the same drive and is not one of them. */
  private collapsing(): number {
    let n = 0;
    for (const b of this.bodies) {
      const drive = b.rag?.muscle?.collapse;
      if (drive && !drive.alive) n++;
    }
    return n;
  }

  /** Living bodies losing their balance, still on their feet, that can only fall. */
  private stumbling(): number {
    let n = 0;
    for (const b of this.bodies) {
      const drive = b.rag?.muscle?.collapse;
      if (drive?.alive && !drive.stand) n++;
    }
    return n;
  }

  /** Living bodies catching their balance. */
  private standing(): number {
    let n = 0;
    for (const b of this.bodies) if (b.rag?.muscle?.collapse?.stand && !kept(b)) n++;
    return n;
  }

  /** A hit on a body: some of it at the bone it struck, which is what turns it, and the rest on the whole body. */
  private push(rag: Rag, bone: number, point: THREE.Vector3, impulse: THREE.Vector3, lift = GoreTuning.bodyLift, torque = 0): void {
    const t = GoreTuning;
    const baseShare = t.bodyShare * clamp((impulse.length() - t.bodyShareFrom) / (t.bodyShareFull - t.bodyShareFrom));
    const share = torque > 0 ? Math.max(baseShare, 0.76) : baseShare;
    rag.applyImpulse(bone, point, _v5.copy(impulse).multiplyScalar(1 - share));
    if (share > 0) {
      const effLift = torque > 0 ? Math.max(lift, 0.3) : lift;
      _v5.copy(impulse).multiplyScalar(share);
      _v5.y += _v5.length() * effLift;
      const maxSpeed = torque > 0
        ? RagTuning.maxShoveSpeed + (RagTuning.maxBlastSpeed - RagTuning.maxShoveSpeed) * throwShare(torque)
        : RagTuning.maxShoveSpeed;
      rag.shove(_v5, maxSpeed);
    }
    if (torque > 0) rag.applySpin(bone, point, impulse, torque);
  }

  /** The limbs' share of a hit, from what the caller said or else from the impulses themselves. */
  private strike(rag: Rag, options: RagdollOptions | undefined, scale: number): void {
    const muscle = rag.muscle;
    if (!muscle) return;
    if (options?.impact) {
      muscle.kick(options.impact.dir, options.impact.strength * scale);
      return;
    }
    if (!options?.impulses) return;
    _v.set(0, 0, 0);
    for (const i of options.impulses) _v.add(i.impulse);
    const force = _v.length();
    if (force > 1) muscle.kick(_v.divideScalar(force), impactStrength(force, rag.info.mass) * scale);
  }

  private adopt(char: CharacterInstance): DeadBody {
    char.setShadowActive?.(true);
    char.setBonesFrozen?.(false);
    const body = new DeadBody(char, rigInfo(char.rig));
    body.freshAt = this.ctx.time.elapsed;
    body.bleedKind = this.charBleed.get(char) ?? (char.severed.size > 0 ? 'sever' : 'torso');
    body.plates = this.charPlates.get(char) ?? EMPTY_PLATES;
    markSevered(body.info, char.severed, body.skip);
    this.owned.set(char, body);
    this.bodies.push(body);
    return body;
  }

  /** `walk`: on its feet, so the speed it has is the root's and not every bone's (`measureAnimVelocity`). */
  private startRag(body: DeadBody, options?: RagdollOptions, walk = false): void {
    const { char, info } = body;
    measureAnimVelocity(char, char.anim, options?.velocity, _seeds, walk);
    // A struck part that was on physics in the animator (`sway.ts`) has just been read, pose and speed, like the rest of the
    // body. From here the whole body is this ragdoll's, so what the animator still adds to its targets goes quickly.
    char.anim.easeSway?.(0.2);
    for (let i = 0; i < info.count; i++) _mask[i] = body.skip[i] === 1 ? 0 : 1;
    body.rag = new Rag(this.ctx.physics, char, {
      chainRoot: 0,
      mask: _mask,
      seeds: _seeds,
      membership: BodyFilter.membership,
      collidesWith: BodyFilter.collidesWith,
      restitution: 0.02,
      // The same at every tempo: grip comes down with the weight, so a throw slowed to the dial slides as far. Raised to hold
      // grip (1.2 at 0.6) it did nothing for a collapse's feet, kept Judge kills on their heels longer and stopped a thrown
      // body short (gore.md, Forces).
      friction: 0.72,
      muscles: options?.muscles ?? MuscleTuning.enabled,
    });
    if (options?.limp) body.rag.goLimp();
    body.smearAt.copy(body.rag.center);
    if (options?.impulses) {
      for (const i of options.impulses) {
        this.push(body.rag, i.bone, i.point, i.impulse, GoreTuning.bodyLift, i.torque);
        // The wall behind the shot takes what came through.
        const force = i.impulse.length();
        if (force < 1 || !Number.isFinite(force)) continue;
        _v.copy(i.impulse).divideScalar(force);
        this.bleed(char, i.point, _v, 5, 6, 0.42);
      }
    }
    this.strike(body.rag, options, 1);
    if (options?.seize && !isMachine(char)) {
      body.rag.muscle?.startSeize(options.seize);
    } else {
      const twitch = options?.twitch ?? (char.severed.has('head') ? (options?.limp ? GoreTuning.headshotTwitch : 1) : 0);
      if (twitch > 0 && !isMachine(char)) body.rag.muscle?.startTwitch(twitch);
    }
    this.enforceBudget();
  }

  /** Blood down a line, unless this is a machine, which sparks instead. */
  private bleed(char: CharacterInstance, at: THREE.Vector3, dir: THREE.Vector3, count: number, reach: number, size: number): void {
    if (isMachine(char)) {
      this.ctx.fx.sparks(at, dir, count * 3);
      return;
    }
    this.blood.splatterAlong(at, dir, count, reach, size);
    this.blood.spray(at, dir, count, 8, 0.5, size * 0.26);
    this.blood.sheetBehind(at, dir, 0.55 + size);
  }

  /** `keep` has just been woken and is about to be used, so it is the one chain that may not freeze here. */
  private enforceBudget(keep?: PinTarget): void {
    this.budgetRagdolls(keep);
    // How many bodies stay, and which go first, is the mess's (`MessField.policy`): the oldest out of sight.
    let liveLimbs = 0;
    for (const l of this.limbs) {
      if (l.sinking >= 0) continue;
      if (l.rag.active) liveLimbs++;
    }
    if (liveLimbs <= GoreTuning.maxLiveLimbs) return;
    const now = this.ctx.time.elapsed;
    // How many limbs stay is the mess's as well: here only how many may simulate.
    // Pass 1: freeze older limbs first so freshly-woken limbs during a single blast pass aren't re-frozen immediately.
    for (let i = 0; i < this.limbs.length && liveLimbs > GoreTuning.maxLiveLimbs; i++) {
      const l = this.limbs[i]!;
      if (l.sinking >= 0 || !l.rag.active || l === keep || now < l.heldUntil) continue;
      if (l.nuclear && l.rag.massSpeed > GoreTuning.freezeSpeed) continue;
      if (l.rag.age < 0.05 || now - l.wokeAt < 0.05) continue;
      this.freezeLimb(l);
      liveLimbs--;
    }
    // Pass 2: if still over budget after older limbs are frozen, freeze remaining oldest (except `keep`).
    for (let i = 0; i < this.limbs.length && liveLimbs > GoreTuning.maxLiveLimbs; i++) {
      const l = this.limbs[i]!;
      if (l.sinking >= 0 || !l.rag.active || l === keep || now < l.heldUntil) continue;
      if (l.nuclear && (l.rag.age < 0.05 || l.rag.massSpeed > GoreTuning.freezeSpeed)) continue;
      this.freezeLimb(l);
      liveLimbs--;
    }
  }

  /**
   * Holds simulated bodies to `maxRagdolls`, oldest first. It freezes a body at rest: one dead, awake, thrown or shot
   * `freezeMinAge` ago and slower than `freezeSpeed`. Then one that is down but has kept a limb moving for `overSeconds`
   * past that. Nothing younger freezes here, nor anything in the air, so a burst that kills more than the budget, or throws
   * what it has, runs over it for a moment. There is no ceiling on that: one that froze what was down whatever its limbs
   * did, past 22 chains, cut a grenade into 30 by a tenth and froze arms mid-swing. Those times are the body's own: on the
   * tempo dial it falls slower, and has longer. `update` looks again every frame until it is back inside.
   */
  private budgetRagdolls(keep?: PinTarget): void {
    const t = GoreTuning;
    let live = 0;
    // The nearest few kept on their muscles for good (stage 4b) are a count of their own (`AlwaysOnTuning.count`).
    for (const b of this.bodies) if (b.rag?.active && b.sinking < 0 && !kept(b)) live++;
    this.over = false;
    if (live <= t.maxRagdolls) return;
    const now = this.ctx.time.elapsed;
    const bodies = this.bodies;
    // At rest. A chain pushed since it was last measured is on its way somewhere, whatever it read then.
    for (let i = 0; i < bodies.length && live > t.maxRagdolls; i++) {
      const b = bodies[i]!;
      if (!this.freezable(b, keep) || this.fallen(b, now) < t.freezeMinAge) continue;
      if ((b.rag!.pushed ? Infinity : b.rag!.speed) > t.freezeSpeed) continue;
      this.freezeBody(b);
      live--;
    }
    // Out of time: down, though a limb may still be moving. Not one still going somewhere as a whole, which is a body in
    // the air, falling off a ledge, or sliding.
    for (let i = 0; i < bodies.length && live > t.maxRagdolls; i++) {
      const b = bodies[i]!;
      if (!this.freezable(b, keep) || this.fallen(b, now) < t.freezeMinAge + t.overSeconds) continue;
      if ((b.rag!.pushed ? Infinity : b.rag!.massSpeed) > t.freezeSpeed) continue;
      this.freezeBody(b);
      live--;
    }
    this.over = live > t.maxRagdolls;
  }

  private readonly seizeCap: { body: DeadBody; dist2: number }[] = [];

  /** Keep at most `SeizeTuning.maxActive` dead corpses actively seizing simultaneously, favouring nearest to player. */
  private capActiveSeizes(): void {
    const cap = SeizeTuning.maxActive;
    const list = this.seizeCap;
    let count = 0;
    const player = this.ctx.player?.position;
    const hasPlayer = player?.isVector3 === true;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      if (b.down || b.sinking >= 0 || !b.rag?.active) continue;
      const seize = b.rag.muscle?.seize;
      if (!seize || !seize.active || seize.phase === 'fade') continue;
      const d2 = hasPlayer ? b.rag.center.distanceToSquared(player) : b.rag.age;
      if (count < list.length) {
        list[count]!.body = b;
        list[count]!.dist2 = d2;
      } else {
        list.push({ body: b, dist2: d2 });
      }
      count++;
    }
    if (count <= cap) return;
    list.length = count;
    list.sort((a, b) => a.dist2 - b.dist2);
    for (let i = cap; i < count; i++) {
      list[i]!.body.rag?.muscle?.seize?.cancel(0.25);
    }
  }

  /** Frozen mid-collapse, a body would stand there for good. Frozen alive, it would never get up. A staked one hangs. */
  private freezable(b: DeadBody, keep?: PinTarget): boolean {
    return b !== keep && b.vapor < 0 && b.rag !== null && b.rag.active && b.stakes.length === 0 && !b.rag.muscle?.collapse && !b.down
      // The heat is still drawing a burning corpse up (fire.ts): frozen now, it would stop half way.
      && !this.fire.curling(b.char)
      // Give a freshly seizing corpse a brief grace window before an over-budget pile freezes it.
      && !(b.rag.muscle?.seizing && this.fallen(b, this.ctx.time.elapsed) < SeizeTuning.budgetGrace)
      // Nor cut a man off on his way down.
      && !(b.rag.muscle?.reflex?.throes && b.rag.muscle.reflex.phase === 'fall');
  }

  /**
   * Seconds this body has been falling, in its own time: since it died, woke, was thrown or shot, or a collapse let go of
   * it, which is a body that has just started to fall, however long it took to die. Slowed by the tempo dial's pace.
   */
  private fallen(b: DeadBody, now: number): number {
    if (b.holding && !b.rag?.muscle?.collapse) {
      b.holding = false;
      b.freshAt = now;
    }
    return (now - b.freshAt) * (b.rag?.throwScale ?? 1);
  }

  /**
   * Starts ONE smooth, irregular, body-aligned glossy death pool on the floor under a lying dead body.
   * Aligns its long axis with hips -> chest so it pools naturally along the torso.
   */
  private startBodyDeathPool(b: DeadBody): boolean {
    if (filmHasSet(b.dry)) return false;
    if (b.pooled || isMachine(b.char) || this.sealed.has(b.char) || this.fire.sooted(b.char)) return false;
    const hipsBone = b.char.bones[0];
    const chestBone = b.skip[CHEST] ? undefined : b.char.bones[CHEST];
    let alongX = 0;
    let alongZ = 0;
    if (hipsBone && chestBone) {
      _v2.setFromMatrixPosition(hipsBone.matrixWorld);
      _v3.setFromMatrixPosition(chestBone.matrixWorld);
      _v.set(
        _v2.x * 0.45 + _v3.x * 0.55,
        Math.min(_v2.y, _v3.y),
        _v2.z * 0.45 + _v3.z * 0.55,
      );
      alongX = _v3.x - _v2.x;
      alongZ = _v3.z - _v2.z;
    } else if (b.rag) {
      _v.copy(b.rag.center);
    } else if (hipsBone) {
      _v.setFromMatrixPosition(hipsBone.matrixWorld);
    } else {
      return false;
    }
    // The floor may be a catwalk, a staircase or a basement. Probe relative to the
    // body and avoid repeated casts while a pinned body is still above the floor.
    b.nextPoolProbe = this.ctx.time.elapsed + 0.25;
    // Lying in blood that was there before it, it soaks it up.
    // Through wounds already paint both ends. Keep pool transfer on the
    // floor-facing fabric instead of tinting the entire character at death.
    const holes = this.stabBooks.get(b.char);
    // Still moving in it he turns every side of him to it: once, and a little, or he ends up red from head to foot.
    if (b.rag?.muscle?.reflex?.throes) {
      if (!b.soaked && this.blood.wetAt(_v.x, _v.y, _v.z)) this.surfaceBlood.soakPool(b.char, _v.y - 0.12, 0.4, 0.1);
      b.soaked = true;
    } else if (holes && holes.epoch === epochOf(b.char) && holes.count > 0) {
      if (this.blood.wetAt(_v.x, _v.y, _v.z)) this.surfaceBlood.soakPool(b.char, _v.y - 0.12, 0.48, 0.10);
    } else if (this.blood.soakBody(b.char, _v)) this.surfaceBlood.soakPool(b.char, _v.y - 0.12, 0.85, 0.28);
    if (!this.pours.startDeathPool(b.char.root, _v, alongX, alongZ, b.bleedKind, b.rag?.active ? 0.58 : 1.45)) return false;
    b.pooled = true;
    return true;
  }

  private freezeBody(b: DeadBody): void {
    if (b.dryFrom < 0) b.dryFrom = this.ctx.time.elapsed;
    b.rag?.freeze(leavesCapsules() && b.stakes.length === 0);
    // His half-cut head sleeps with him, as it lies.
    const hung = this.hanging.limbOn(b.char);
    if (hung) {
      this.hanging.slept(b.char);
      if (hung.rag.active) this.freezeLimb(hung);
    }
    this.mess.rested(b, b.char as never);
    if (!b.pooled && !isMachine(b.char)) {
      const at = b.rag ? b.rag.center : _v.setFromMatrixPosition(b.char.bones[0]!.matrixWorld);
      // A burnt body has nothing left to run out of it: soot and a scorch where it lies, not a red pool. Nor has one that
      // is alight and will be burnt by the time a pool would have spread (the charred look).
      if (this.fire.sooted(b.char) || (DevFlags.burnLook && this.fire.flaming(b.char))) {
        b.pooled = true;
        this.fire.rest(b.char, at, rand(1.2, 1.6) * b.char.rig.height / 1.85);
      } else {
        this.startBodyDeathPool(b);
        b.pooled = true;
      }
    }
  }

  private sinkBody(b: DeadBody): void {
    b.rag?.freeze();
    b.rag?.dropRest();
    // It moves again, if only down: a still skeleton would leave it drawn where it lay.
    this.mess.woke(b.char as never);
    b.sinking = this.ctx.time.elapsed;
    b.sinkFrom = b.char.root.position.y;
  }

  /** Out of sight and over the cap: gone at once, with nothing to watch. */
  private removeBody(b: DeadBody): void {
    const at = this.bodies.indexOf(b);
    if (at < 0) return;
    b.rag?.destroy();
    this.mess.forget(b);
    this.retireEffects(b.char);
    this.owned.delete(b.char);
    this.bodies.splice(at, 1);
    b.char.release();
  }

  /**
   * Bakes a body at rest into the far batch and gives its character back. False if it cannot be: it is moving, staked,
   * held, not a library character, too big for a slot, or the batch is full.
   */
  private bake(b: DeadBody): boolean {
    const rag = b.rag;
    if (!rag || rag.active || b.sinking >= 0 || b.down || b.vapor >= 0 || b.stakes.length > 0) return false;
    if (this.farSweep >= 0 || this.ctx.time.elapsed < b.holdUntil) return false;
    // A body with flames on it stays a character until they are out: a baked copy cannot burn.
    if (this.fire.flaming(b.char)) return false;
    const source = b.char as unknown as Partial<FarSource>;
    if (typeof source.bakeFar !== 'function' || typeof source.snapshot !== 'function') return false;
    const slot = this.far.add(source as FarSource);
    if (slot < 0) return false;
    const snap = source.snapshot();
    const face = this.faces.snapshot(b.char);
    const parent = b.char.root.parent;
    const at = this.bodies.indexOf(b);
    this.mess.forget(b);
    // A body still smouldering goes on smoking where it lies, and takes its fire back when it is stood up.
    const smoke = this.far.object && rag.restPoints.length >= 3 ? this.fire.park(b.char, this.far.object, Float32Array.from(rag.restPoints)) : null;
    b.sealedAtBake = this.sealed.has(b.char);
    const hung = this.flaps.park(b.char);
    this.retireEffects(b.char);
    this.owned.delete(b.char);
    if (at >= 0) this.bodies.splice(at, 1);
    b.char.release();
    const far = new FarBody(rag, snap, slot, b.info, parent, b);
    far.fire = smoke;
    far.face = face;
    far.flaps = hung;
    this.farBodies.push(far);
    return true;
  }

  /**
   * Stands a baked body up again as a character, exactly as it lay: a fresh instance from the library, posed, cut and
   * wounded from the snapshot, on the same chain and the same fixed capsules. At rest still; whoever asked wakes it.
   */
  private standUp(f: FarBody): DeadBody | null {
    const at = this.farBodies.indexOf(f);
    if (at < 0 || f.sinking >= 0) return null;
    let char: CharacterInstance;
    try {
      char = this.ctx.characters.spawn(f.snap.archetype);
    } catch {
      return null;
    }
    const source = char as unknown as Partial<FarSource> | undefined;
    if (typeof source?.restore !== 'function') {
      char?.release?.();
      return null;
    }
    (f.parent ?? this.ctx.render.scene).add(char.root);
    source.restore(f.snap);
    this.faces.restore(char, f.face);
    if (f.flaps) this.flaps.unpark(f.flaps, char as unknown as FlapHost);
    this.farBodies.splice(at, 1);
    this.far.remove(f.slot);
    const body = new DeadBody(char, f.info);
    body.skip.set(f.was.skip);
    body.damage.set(f.was.damage);
    body.pooled = f.was.pooled;
    body.bleedKind = f.was.bleedKind;
    if (f.was.sealedAtBake) this.sealed.add(char);
    body.bare = f.was.bare;
    body.dryFrom = f.was.dryFrom;
    body.looseFilm = f.was.looseFilm;
    body.dry = f.was.dry;
    if (Gore4.aging && DevFlags.dryFlesh && body.dryFrom >= 0) {
      // A ray can restore this body between two turns of the far batch.
      body.dry = Math.max(body.dry, dryStep(this.ctx.time.elapsed, body.dryFrom));
      char.setDry?.(body.dry);
    }
    body.partialHeadAt = f.was.partialHeadAt;
    body.partialHeadKind = f.was.partialHeadKind;
    body.smearLeft = 0;
    body.freshAt = this.ctx.time.elapsed;
    body.rag = f.rag;
    f.rag.adopt(char);
    this.owned.set(char, body);
    // It is as old as it ever was: at the front, where the caps look for the oldest.
    this.bodies.unshift(body);
    // Its fire is its own again where it had got to; gone cold meanwhile, the glow it was baked with is put out.
    this.fire.resume(f.fire, char);
    f.fire = null;
    this.mess.stoodUp(body, char as never);
    const d = _v.setFromMatrixPosition(char.bones[0]!.matrixWorld).distanceTo(this.ctx.player?.position?.isVector3 === true ? this.ctx.player.position : _v);
    (char as { setLod?(level: number, force?: boolean): void }).setLod?.(this.mess.lodFor(body, d, GoreTuning.bodyLodNear, GoreTuning.bodyLodFar), true);
    return body;
  }

  /**
   * Pouches, radios and rigs hang on the front of him by what is behind them. Where most of what one lies on has gone it
   * comes away, or it would hang there in the air. A plate that still protects him has its own rules and stays.
   */
  private loseGear(o: FleshOwner): void {
    const char = o as unknown as CharacterInstance & { props?: readonly { bone: number; object: THREE.Object3D }[] }, field = o.flesh.field;
    if (!char.props || !field.any) return;
    const plates = this.owned.get(char)?.plates ?? this.charPlates.get(char) ?? EMPTY_PLATES, inverses = char.mesh?.skeleton.boneInverses;
    if (!inverses) return;
    const off: THREE.Object3D[] = [];
    for (const p of char.props) {
      const mesh = p.object as THREE.Mesh, bone = char.bones[p.bone];
      if (p.bone > CHEST || !mesh.isMesh || !mesh.visible || mesh.parent !== bone || plates.some(q => q.mesh === mesh && q.hp > 0)) continue;
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const box = g.boundingBox!;
      mesh.updateMatrix();
      let gone = 0;
      for (let i = 0; i < 5; i++) {
        _v.set(i === 1 ? 0.2 : i === 2 ? 0.8 : 0.5, i === 3 ? 0.2 : i === 4 ? 0.8 : 0.5, 0.5);
        _v.set(box.min.x + (box.max.x - box.min.x) * _v.x, box.min.y + (box.max.y - box.min.y) * _v.y, box.min.z + (box.max.z - box.min.z) * _v.z)
          .applyMatrix4(mesh.matrix).applyMatrix4(_m.copy(inverses[p.bone]!).invert());
        if (field.edge(_v.x, _v.y, _v.z, 1, 1) < 0) gone++;
      }
      if (gone >= 3) off.push(mesh);
    }
    if (!off.length) return;
    // Out the way the opening faces.
    const s = field.sites[field.sites.length - 1]!;
    _v.set(-s.ax, -s.ay, -s.az).transformDirection(char.bones[CHEST]!.matrixWorld).multiplyScalar(0.6);
    _v.y += 0.3;
    this.breaks.knockGear(_v.normalize(), off);
  }

  /** A baked body leaves the world: over the cap and out of sight, or swept. */
  private removeFar(f: FarBody): void {
    const at = this.farBodies.indexOf(f);
    if (at < 0) return;
    this.farBodies.splice(at, 1);
    this.far.remove(f.slot);
    if (f.flaps) this.flaps.drop(f.flaps);
    if (f.fire) this.fire.forget(f.fire);
    f.rag.destroy();
  }

  /** May one more baked body be stood up this frame for a round or a blast? Six a frame: a stand-up is 0.1 ms. */
  private mayStand(): boolean {
    const frame = this.ctx.time.frame ?? 0;
    if (frame !== this.stoodFrame) {
      this.stoodFrame = frame;
      this.stood = 0;
    }
    return this.stood++ < 6;
  }

  /** A baked body the ray would meet is stood up, so that a round into a heap finds a body there to hit. */
  private standOnRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): void {
    let best = maxDist;
    let found: FarBody | null = null;
    for (let i = 0; i < this.farBodies.length; i++) {
      const f = this.farBodies[i]!;
      if (f.sinking >= 0) continue;
      const c = f.rag.center;
      if (!rayNearSphere(ox, oy, oz, dx, dy, dz, c.x, c.y, c.z, f.info.reach[0]!, best)) continue;
      const boxT = rayBox(ox, oy, oz, dx, dy, dz, f.rag.restMin, f.rag.restMax);
      if (boxT < 0 || boxT >= best) continue;
      // The box is loose. The round has to pass through the body itself: within a limb's width of where a capsule lies.
      const p = f.rag.restPoints;
      if (p.length === 0) {
        best = boxT;
        found = f;
        continue;
      }
      const r = Math.max(0.14, 0.14 * (f.info.rig.height / 1.85) * 1.35);
      const r2 = r * r;
      for (let k = 0; k < p.length; k += 3) {
        const px = p[k]! - ox, py = p[k + 1]! - oy, pz = p[k + 2]! - oz;
        const t = px * dx + py * dy + pz * dz;
        if (t < 0 || t >= best) continue;
        const ex = px - dx * t, ey = py - dy * t, ez = pz - dz * t;
        if (ex * ex + ey * ey + ez * ez > r2) continue;
        best = t;
        found = f;
      }
    }
    if (found && this.mayStand()) this.standUp(found);
  }

  /**
   * Keeps a body a character for `seconds` more, whatever the caps say: something is still happening on it that a baked
   * copy could not show (it is burning, a line is on it). Nothing if gore does not have it.
   */
  hold(char: CharacterInstance, seconds: number): void {
    const body = this.owned.get(char);
    if (body) body.holdUntil = Math.max(body.holdUntil, this.ctx.time.elapsed + seconds);
  }

  /**
   * Bakes a loose limb at rest into the limbs' batch: its triangles as it lies, at the coarsest level of detail, in one
   * shared mesh, and its own piece taken out of the scene. The piece is kept, with its chain and its fixed capsules: a
   * round, a boot or a blast finds it exactly as before, and `unbakeLimb` is all it takes to have it back. False if it
   * cannot be: it moves, burns or smokes, trails guts, is staked, or what it carries does not fit a slot.
   */
  private bakeLimb(l: LooseLimb): boolean {
    if (l.slot >= 0 || l.rag.active || l.sinking >= 0 || l.stakes.length > 0 || this.farSweep >= 0 || this.farLimbSweep >= 0) return false;
    if (l.crawler?.alive || this.fire.has(l.piece) || this.ropes.hangingFrom(l.piece.root) > 0) return false;
    const source = l.piece as unknown as Partial<FarBakeable>;
    if (typeof source.bakeFar !== 'function' || !source.farMaterial) return false;
    const slot = this.farLimbs.add(source as FarBakeable);
    if (slot < 0) return false;
    l.slot = slot;
    l.parent = l.piece.root.parent;
    (l.piece as { restSurface?(near: boolean): void }).restSurface?.(false);
    l.piece.root.removeFromParent();
    return true;
  }

  /** A baked limb is the piece it was again, where it lay. Nothing if it is not baked. */
  private unbakeLimb(l: LooseLimb): boolean {
    if (l.slot < 0) return false;
    this.farLimbs.remove(l.slot);
    l.slot = -1;
    (l.parent ?? this.ctx.render.scene).add(l.piece.root);
    (l.piece as { restSurface?(near: boolean): void }).restSurface?.(true);
    l.parent = null;
    return true;
  }

  private freezeLimb(l: LooseLimb): void {
    // A busy frame can reclaim the physics budget even while a limb is flying.
    if (!l.stakes.length && !this.hanging.charOf(l) && !l.rag.parts.some(p => supported(this.ctx.physics, p.p, 0.55))) {
      this.sinkLimb(l);
      return;
    }
    this.hanging.slept(l);
    l.restedAt = this.ctx.time.elapsed;
    if (l.dryFrom < 0) l.dryFrom = l.restedAt;
    l.rag.freeze(leavesCapsules() && l.stakes.length === 0);
    this.mess.rested(l, l.piece as never);
    this.stopLimbEmitters(l);
    if (l.machine) return;
    if (this.fire.sooted(l.piece)) this.fire.rest(l.piece, l.rag.center, rand(0.45, 0.7));
    else if (!l.sealed && !l.pooled) {
      l.pooled = true;
      const cut = l.piece.bones[l.rootBone]!.getWorldPosition(_v);
      const radius = l.info.rig.bones[l.rootBone]!.hit?.radius ?? 0.07;
      this.blood.pool(cut, clamp(radius * 5.2, 0.22, 0.85) * rand(0.9, 1.15), 2.5);
    }
  }

  private stopLimbEmitters(l: LooseLimb): void {
    l.emitter?.stop();
    l.endSpray?.stop();
    this.spurts.forget(l.piece.root);
    l.emitter = null;
    l.endSpray = null;
    l.crawler?.kill();
  }

  private sinkLimb(l: LooseLimb): void {
    this.unbakeLimb(l);
    l.rag.freeze();
    l.rag.dropRest();
    this.mess.woke(l.piece as never);
    this.mess.forgetLimb(l);
    this.stopLimbEmitters(l);
    l.sinking = this.ctx.time.elapsed;
    l.sinkFrom = l.piece.root.position.y;
  }

  private preStep(dt: number, fraction: number): void {
    this.mess.doorsBeforeStep(fraction);
    const { bodies, limbs } = this;
    for (let i = 0; i < bodies.length; i++) {
      const rag = bodies[i]!.rag;
      if (rag?.active) rag.preStep(dt);
    }
    for (let i = 0; i < limbs.length; i++) {
        const limb = limbs[i]!;
      if (!limb.rag.active) continue;
      limb.rag.preStep(dt);
      limb.crawler?.step(dt);
    }
    this.sliced.preStep(dt);
    this.nuclear?.preStep(dt);
  }

  // -------------------------------------------------------------------------------------------
  // Severing
  // -------------------------------------------------------------------------------------------

  stripLimb(char: CharacterInstance, damage: DamageInfo): boolean {
    const bone = damage.bone;
    const strips = char.strippedLimbs;
    if (bone === undefined || !strips || char.rig.bones[bone]?.distalJoint === undefined
      || char.severed.has(char.rig.bones[bone]!.region)) return false;
    if (strips.has(bone)) {
      // Stripped already: a second strip tears the band wider. Not news (each screen does it from the hit itself).
      if (DevFlags.openWounds && WoundTuning.level > 0) this.tearStrip(char, bone, damage.point, damage, STRIP.widenHalf);
      return false;
    }
    strips.set(bone, this.ctx.time.frame ?? this.ctx.time.elapsed);
    if (WoundTuning.level > 0) {
      // A band of skin and muscle torn off down to the bone (gore overhaul 2b); `?openwounds=0`, lane 2a's deep crater.
      const torn = DevFlags.openWounds && this.tearStrip(char, bone, damage.point, damage, 1);
      if (!torn && !this.fire.sooted(char)) {
        char.wound({ kind: WoundKind.crater, bone, point: damage.point, dir: damage.dir, radius: 0.075, depth: 0.06, ragged: 1 });
        if (!damage.vaporize && !isMachine(char)) {
          this.surfaceBlood.bleedWound(char, {
            bone, point: damage.point, normal: _ov.copy(damage.dir).negate(),
            tier: 2, duration: 14, withSpurt: false, zone: `strip:${bone}`,
          });
        }
      }
    }
    return true;
  }

  /**
   * Takes a band of skin and muscle off limb segment `bone` down to the bone, centred as near `point` as the segment allows,
   * as long as the hit is heavy (`stripHalf`; `share` of it for a band torn wider), charred if the body is. Throws meat out
   * of it. False if the body cannot be opened (`?underskin=0`, a machine).
   */
  private tearStrip(char: CharacterInstance, bone: number, point: THREE.Vector3, damage: DamageInfo, share: number): boolean {
    const scale = char.rig.height / 1.85;
    const burn = this.burnOf(char);
    if (!char.stripLimb?.(bone, point, stripHalf(damage) * share * scale, OpenDepth.toBone, burn)) return false;
    const dry = this.fire.sooted(char);
    this.chunks.char = burn;
    for (let i = 0; i < (share < 1 ? 2 : 4); i++) {
      randomInCone(damage.dir, 0.7, _ov).multiplyScalar(rand(1.5, 4.5));
      _ov.y += rand(0.4, 1.8);
      this.chunks.spawn('meat', point.x, point.y, point.z, _ov.x, _ov.y, _ov.z, rand(0.018, 0.04) * scale);
    }
    // And a splinter or two of the bone it was stripped to (gore overhaul 2c).
    if (DevFlags.boneShards && canStump(char)) {
      this.throwBone(bonesFor('strip', seedOf(damage) + (share < 1 ? 1 : 0)), point, damage.dir, scale, 0.8);
      if (!dry) this.ctx.fx.boneFlecks?.(point, damage.dir, share < 1 ? 3 : 6);
    }
    this.chunks.char = 0;
    if (dry) this.ashPuff(point, 1, this.fire.heatOf(char));
    else if (!damage.vaporize) {
      this.ctx.fx.bloodHit(point, damage.dir, share < 1 ? 0.9 : 1.3);
      this.blood.spray(point, damage.dir, share < 1 ? 4 : 7, 7, 0.4, 0.1);
      this.gush(point, _ov.copy(damage.dir).negate(), scale, share < 1 ? 3 : 5, 3.4, 0.024, 0.8, 0.8, 0.04);
      this.spills.open(char.bones[bone], char.root, point, _ov, 0.045 * scale, share < 1 ? 0.35 : 0.5, 2.6);
      this.surfaceBlood.bleedWound(char, {
        bone, point, normal: _ov.copy(damage.dir).negate(),
        tier: 2, duration: share < 1 ? 14 : 18, withSpurt: false, zone: `strip:${bone}`,
      });
    }
    return true;
  }

  /**
   * Gore overhaul 2b (gore/openings.ts): what a hit opens on the layer under the skin besides its wound. A piercing round
   * bores a hole you can see through; a heavy hit on a stripped segment tears the band wider; a heavy hit into a trunk
   * already blown open makes it worse, to a cavity right through. Every screen does this from the same hit. `hold`: a co-op
   * guest's own hit on a body wearing plates, kept until the host says the round got in (`openTold`), so a plate the host
   * says stopped it never shows a hole.
   */
  private openFromHit(char: CharacterInstance, damage: DamageInfo, bone: number, point: THREE.Vector3, hold = false, entry?: number, sample: HeadSample = this.wounds): void {
    if (!DevFlags.openWounds || !DevFlags.underSkin || WoundTuning.level === 0 || bone < 0 || isMachine(char)) return;
    if ((damage.type !== 'bullet' && damage.type !== 'pellet') || damage.vaporize) return;
    if (damage.surface && damage.surface.part !== -1) return;
    if (hold && damage.claim) {
      this.held.hold(char, damage, bone, point, this.ctx.time.elapsed, sample, entry);
      return;
    }
    const scale = char.rig.height / 1.85;
    const frame = this.ctx.time.frame ?? this.ctx.time.elapsed;
    const stripped = char.strippedLimbs?.get(bone);
    // The frame it was stripped is the strip's own blast; after that, once a frame (a blast's pellets are one hit).
    if (stripped !== undefined && stripped !== frame && widensStrip(damage)) {
      let acc = this.widenWeight.get(char);
      if (!acc) this.widenWeight.set(char, acc = { wf: -1, we: 0 });
      if (frameCrosses(acc, frame, hitWeight(damage), STRIP.widenWeight)) this.tearStrip(char, bone, point, damage, STRIP.widenHalf);
    }
    const bore = boreOf(damage);
    // A measured shot which stops before the far wall cannot open a second mouth there.
    if (bore > 0 && boresBone(bone) && (sample.exitPlaced || damage.trackLimit === undefined)) {
      const bored = char.boreThrough?.(bone, point, damage.dir, bore * scale, this.burnOf(char));
      if (bored !== false && !this.fire.sooted(char)) {
        _ov.copy(damage.dir).negate();
        this.surfaceBlood.bleedWound(char, { bone, point, normal: _ov, tier: 2, duration: 18, withSpurt: false });
        let exitBone = sample.exitBone;
        if (sample.exitPlaced) _ov2.copy(sample.exitPoint);
        else {
          const reach = 0.8 * scale;
          _ov2.copy(point).addScaledVector(damage.dir, reach);
          const exit = this.raycastCharacter(char, _ov2, _ov, reach - 0.02);
          exitBone = exit && exit.bone >= 0 ? exit.bone : bone;
          if (exit) _ov2.copy(exit.point);
          else _ov2.copy(point).addScaledVector(damage.dir, 0.26 * scale);
        }
        this.surfaceBlood.bleedWound(char, { bone: exitBone, point: _ov2, normal: damage.dir, tier: 2, duration: 18, withSpurt: false });
      }
    }
    if (bone <= CHEST) this.worsenTrunk(char, damage, point, frame, scale);
  }

  /** What a body's stripped bands have taken this frame, toward tearing one wider (`frameCrosses`). */
  private readonly widenWeight = new WeakMap<CharacterInstance, { wf: number; we: number }>();

  /**
   * A trunk blown open (`blowOut`) takes a heavy hit into that opening: the lungs and organs along the shot go, thrown out
   * as organ pieces, and the third such hit punches a cavity clean through (`cavityStep`).
   */
  private worsenTrunk(char: CharacterInstance, damage: DamageInfo, point: THREE.Vector3, frame: number, scale: number): void {
    const t = char.torsoTrauma;
    if (!t || t.hb === undefined || t.hb < 0 || !canCrawl(char) || char.severed.has('abdomen')) return;
    const bone = char.bones[t.hb];
    if (!bone) return;
    bone.updateWorldMatrix(true, false);
    const local = bone.worldToLocal(_ov.copy(point));
    const reach = CAVITY.reach * scale;
    const into = Math.hypot(local.x - t.hx!, local.y - t.hy!, local.z - t.hz!) <= reach
      || Math.hypot(local.x - t.ex!, local.y - t.ey!, local.z - t.ez!) <= reach;
    if (!into) return;
    const n = addCavityWeight(t, frame, hitWeight(damage));
    const step = cavityStep(n, t.hb !== CHEST);
    if (!step) return;
    const burn = this.burnOf(char);
    const dry = this.fire.sooted(char);
    // Gore 13: a second heavy hit breaks ribs and lays the lungs open, a third takes more of the cage; only then does it go through.
    if (step.bite > 0) char.openPatch?.(t.hb, point, step.bite * scale * (Gore13.chest ? 0.92 : 1), Gore13.chest ? 0.97 : OpenDepth.toBone, burn);
    if (step.bore > 0) char.boreThrough?.(t.hb, point, damage.dir, step.bore * scale * (Gore13.chest ? 0.72 : 1), burn);
    // Out the far side, along the round.
    const out = _ov2.copy(point).addScaledVector(damage.dir, (step.bore > 0 ? 0.32 : 0.12) * scale);
    const left = local.x > 0;
    this.chunks.char = burn;
    for (const organ of step.organs) {
      const kind: OrganKind = organ === 'near' || organ === 'far' ? 'lung' : organ;
      const side = organ === 'far' ? !left : left;
      const id = kind === 'lung' ? (side ? Organ.lungL : Organ.lungR) : Organ[kind];
      if ((char.organsGone ?? 0) & (1 << id)) continue;
      const injuries = char.organInjuries;
      char.takeOrgan?.(kind, side);
      // What came out of it: a piece of it, a bit smaller than the whole one a blow-out throws.
      if (step.bore > 0 && organ !== 'near') continue;
      randomInCone(damage.dir, 0.4, _v4).multiplyScalar(rand(2.5, 4.5));
      _v4.y += rand(0.8, 1.8);
      const piece = this.chunks.spawn(kind, out.x, out.y, out.z, _v4.x, _v4.y, _v4.z, ORGAN_SIZE[kind] * scale * rand(0.55, 0.8), undefined, 9);
      piece?.inertia?.inherit(injuries, side);
    }
    for (let i = 0; i < (step.bore > 0 ? 6 : 3); i++) {
      randomInCone(damage.dir, 0.5, _v4).multiplyScalar(rand(3, 6.5));
      _v4.y += rand(0.5, 2);
      this.chunks.spawn('meat', out.x, out.y, out.z, _v4.x, _v4.y, _v4.z, rand(0.025, 0.05) * scale);
    }
    if (step.bite > 0 && canStump(char)) {
      const kind = BLOWN_RIBS[left ? 'L' : 'R']![n % 2]!;
      randomInCone(damage.dir, 0.35, _v4).multiplyScalar(rand(3.5, 6));
      _v4.y += rand(1, 2.5);
      this.chunks.spawn(kind, out.x, out.y, out.z, _v4.x, _v4.y, _v4.z, scale, undefined, 12);
    }
    this.chunks.char = 0;
    if (dry) {
      this.ashPuff(out, 2, this.fire.heatOf(char));
      return;
    }
    const { fx } = this.ctx;
    fx.bloodHit(out, damage.dir, step.bore > 0 ? 1.6 : 1.2);
    fx.bloodPuff?.(out, damage.dir, 1, step.bore > 0 ? 1.5 : 1.1, 'blowout');
    if (!damage.vaporize) {
      _ov.copy(damage.dir).negate();
      this.gush(point, _ov, scale, step.bore > 0 ? 8 : 5, 4.1, 0.029, 0.95, 1.1);
      this.slop(point, _ov, scale, step.bore > 0 ? 8 : 5);
      this.gush(out, damage.dir, scale, step.bore > 0 ? 9 : 5, 6, 0.031, 0.5, 0.7);
      this.spills.open(char.bones[t.hb], char.root, point, _ov, 0.09 * scale, 0.9, 3.5);
    }
    this.blood.splatterAlong(out, damage.dir, step.bore > 0 ? 6 : 3, 8, 0.6);
    this.blood.spray(out, damage.dir, step.bore > 0 ? 10 : 6, 8, 0.35, 0.12);
    if (!damage.vaporize) {
      this.surfaceBlood.bleedWound(char, { bone: t.hb, point, normal: _ov.copy(damage.dir).negate(), tier: 2, duration: 18, withSpurt: false });
      if (step.bore > 0) {
        this.surfaceBlood.bleedWound(char, { bone: t.hb, point: out, normal: damage.dir, tier: 3, duration: 20, withSpurt: false });
      }
    }
    char.setBloodiness(Math.max(char.bloodiness ?? 0, Math.min(1, 0.6 + n * 0.1)));
    this.ctx.audio.play(step.bore > 0 ? 'torso_gib' : 'blood_splash', { position: out, volume: step.bore > 0 ? 0.95 : 0.8, pitchJitter: 0.08 });
  }

  /** Co-op guest: openings held back from this player's own hits on plated bodies, until the host's answer (`openTold`). */
  private readonly held = new HeldOpenings<CharacterInstance>();

  openTold(claim: number): void {
    const h = this.held.take(claim, this.ctx.time.elapsed);
    if (!h) return;
    if (h.bone === HumanoidBone.head) this.dislodgeVisor(h.char, h.d);
    if (h.sample?.exitPlaced) crossPlates(h.char, this.charPlates.get(h.char), h.entry, h.d, h.sample);
    if (h.bone === HumanoidBone.head && h.sample && canStump(h.char) && !this.headReplaced(h.char)) {
      const corpse = this.owned.has(h.char);
      if (this.faces.hit(h.char, h.d, h.d.point, h.sample, corpse)) this.shedShotGear(h.char, h.d.dir, corpse);
    }
    this.openFromHit(h.char, h.d, h.bone, h.d.point, false, h.entry, h.sample);
  }

  sever(char: CharacterInstance, region: GoreRegion, damage: DamageInfo, velocity?: THREE.Vector3): SeverResult | null {
    // A head swelling to burst is not cut off whole meanwhile: it bursts.
    if (region === 'head' && this.headGoing(char)) return null;
    // A waist split detaches the upper torso: burst any swelling head now before its chain leaves `char`.
    if (region === 'abdomen') this.burstHeadEarly(char);
    const info = rigInfo(char.rig);
    const bone = info.severBone.get(region);
    if (bone === undefined) return null;
    const body = this.owned.get(char);
    if (body) {
      if (body.skip[bone] === 1) return null;
    } else {
      markSevered(info, char.severed, _skip);
      if (_skip[bone] === 1) return null;
    }

    if (body?.rag?.active) {
      body.rag.writeSeeds(_seeds);
    } else if (body?.rag) {
      fillVelocity(info.count, null, _seeds);
    } else {
      measureAnimVelocity(char, char.anim, velocity, _seeds);
    }

    char.root.updateMatrixWorld(true);
    const stump = new THREE.Vector3().setFromMatrixPosition(char.bones[bone]!.matrixWorld);
    const piece = this.takePiece(char, bone);
    // A neck twisted at the moment of separation pinches the skinned join down
    // to a point. Fold it *inside* a fitted column, carried by the loose piece.
    if (damage.source === 'execute_headRip' && bone === HumanoidBone.neck && piece.mountEnd && canStump(char)) {
      const fit = this.fitForChar(char);
      const end = buildStump('neckhole', { ...fit, rise: 0 }, this.stumpPatch());
      const length = piece.bones[HumanoidBone.head]!.position.length();
      end.rotation.z = Math.PI;
      end.scale.y = length / 0.085;
      end.position.set(0, length * 0.45, 0);
      piece.mountEnd(bone, end, new THREE.Vector3(0, length * 0.65, 0));
    }
    if (damage.source === 'execute_deadWeight' && char.archetype === 'juggernaut' && bone === HumanoidBone.neck && piece.mountEnd) {
      const chain = piece.mesh.geometry;
      // Carry the exact vertices of the crushed face onto the loose piece.
      const shell = helmetShell(char.mesh.geometry);
      // The skin and its optional wound backing share an index. Leave the pooled
      // source intact for regular severing and for the other Juggernauts.
      for (const mesh of piece.root.children) {
        if (mesh instanceof THREE.SkinnedMesh && mesh.geometry === chain) mesh.geometry = shell;
      }
      const end = buildStump('neckhole', this.fitForChar(char), this.stumpPatch());
      end.rotation.z = Math.PI;
      end.position.set(0, 0.112, -0.005);
      end.scale.set(1.64, 1.01, 1.64);
      const guard = chinGuard();
      guard.add(end);
      const spine = char.bones[HumanoidBone.head]!.children.find(child => child instanceof NeckChain);
      if (spine) guard.add(spine);
      piece.mountEnd(HumanoidBone.head, guard);
    }
    markSubtree(info, bone, _mask);
    const absent = body?.skip ?? _skip;
    for (let i = bone + 1; i < info.count; i++) if (absent[i] === 1) _mask[i] = 0;
    if (body?.rag) {
      this.wake(body);
      this.clearBodyStakes(body, _mask);
      // A limb gone mid-stumble or dying-on-feet collapse: abort balance/collapse BEFORE removing Rapier bodies in cut()
      // so DynamicBalancer can never touch freed rigidbody handles, while letting dying collapses keep staggering on arm loss.
      const fatalSever = region === 'head' || region === 'abdomen' || isLegRegion(region);
      if (body.rag.muscle?.loseFooting('limb')) {
        if (body.down) {
          body.down.standing = false;
          body.down.led = false;
          body.rag.living(false);
        }
      } else if (body.rag.muscle?.collapse && (fatalSever || body.rag.muscle.collapse.balancer)) {
        body.rag.goLimp();
        body.holding = false;
      }
      body.rag.cut(_mask);
    }
    // Cut from a chain in flight, the limb falls as that chain does: its seed is that chain's speed, already on the dial.
    // A body burnt past the soot line is cooked through: what is cut from it is dry, and nothing sprays from either end. A
    // vaporizing cut (the energy blade) cauterizes as it goes: dry too, with sparks and embers where the blood would be.
    const cauterized = damage.vaporize === true;
    const dry = this.fire.sooted(char) || cauterized;
    if (!dry && !isMachine(char)) this.noteBleed(char, 'sever');
    else if (cauterized && !this.charBleed.has(char)) this.sealed.add(char);
    // Move wet film off the old joints before forgetting them. Finish both
    // operations before listeners can reuse the shared cut mask.
    const carry = !!this.blood.contacts && !dry && !isMachine(char);
    if (!carry) this.stopCutSources(char, _mask);
    const chop = region === 'head' && damage.source === 'execute_backhand';
    const limb = this.addLimb(char, piece, bone, _mask, _seeds, body?.rag?.active ? body.rag.killedInAir : undefined, dry,
      { carry, ribbon: !chop });
    if (limb && damage.nukeSpeed) limb.nuclear = true;
    if (body?.rag?.active && limb?.rag?.active) {
      const parentBone = char.rig.bones[bone]!.parent >= 0 ? char.rig.bones[bone]!.parent : 0;
      body.rag.suppressContact(limb.rag, parentBone, bone, 0.22);
    }
    // A limb shot off is torn off (gore overhaul 2c): a torn stump on the body and a torn end on the limb, not the cap.
    const torn = region === 'head' ? null : this.tearLimb(char, piece, bone, damage);
    if (Gore4.liquid && torn && !dry && !damage.flurrySlice && !damage.source.startsWith('execute_')) {
      // The joint location belongs to the moving parent once its child is hidden.
      const parent = char.bones[char.rig.bones[bone]!.parent], loose = piece.bones[bone];
      if (parent && loose) {
        const axis = _v4.setFromMatrixPosition(parent.matrixWorld).sub(stump);
        this.pours.parting.join(parent, loose, stump, axis, Math.min(0.057, char.rig.bones[bone]!.hit?.radius ?? 0.038));
      }
    }
    if (region === 'head') this.hideNeck(char, bone);
    else if (!torn) char.hideLimb(bone);
    this.fire.split(char, piece, _mask);
    const living = !body || body.down !== null;
    const torso = region === 'abdomen' && living && canCrawl(char) ? this.startCrawl(limb) : undefined;
    if (region === 'abdomen' && canCrawl(char) && !dry) {
      // Guts out of both halves: the top half drags its own behind it as it crawls.
      const scale = char.rig.height / 1.85;
      this.ropes.hang(piece.bones[bone]!, _v5.set(0, -0.02 * scale, 0.04 * scale), piece.root, scale);
      this.ropes.hang(char.bones[0]!, _v5.set(0, 0.1 * scale, 0.05 * scale), char.root, scale * 0.8, undefined, { colon: true });
    }

    const regions: GoreRegion[] = [];
    for (let i = 0; i < info.count; i++) {
      if (_mask[i] !== 1) continue;
      const r = char.rig.bones[i]!.region;
      if (!regions.includes(r)) regions.push(r);
      if (body) body.skip[i] = 1;
    }

    // The limb takes the shot at the point it was struck, which is what starts it spinning.
    const force = forceOf(damage) * GoreTuning.limbForceShare;
    _v.copy(damage.dir).multiplyScalar(force);
    _v.y += force * 0.35;
    limb.rag.applyImpulse(damage.bone !== undefined && _mask[damage.bone] === 1 ? damage.bone : bone, damage.point, _v);
    const impact = impactStrength(forceOf(damage), info.mass);
    limb.rag.muscle?.kick(damage.dir, Math.max(impact, GoreTuning.limbImpactFloor));
    // A body that is losing limbs to gunfire is being shot, and that is no reason to stop showing it. Losing its head is:
    // one still on its feet drops on this frame.
    if (WEIGHT_PASS && region === 'head' && body?.rag?.muscle?.collapse) body.rag.goLimp();
    else body?.rag?.muscle?.struck(Math.max(impact, GoreTuning.limbLossShock));
    body?.rag?.muscle?.kick(damage.dir, impact * MuscleTuning.corpseImpact);

    if (!dry) {
      const power = region === 'head' ? 1.3 : region === 'abdomen' ? 1.2
        : region.startsWith('leg') ? 1.1 : region.startsWith('forearm') || region.startsWith('shin') ? 0.82
        : region.startsWith('hand') || region.startsWith('foot') ? 0.6 : 1;
      this.startStump(char, bone, power);
      if (!isMachine(char) && damage.type !== 'melee' && (damage.force >= 25 || damage.amount >= 75)) {
        this.ctx.audio.play('head_burst', {
          position: stump,
          volume: 0.72,
          pitch: region === 'head' ? 1 : 1.1,
          pitchJitter: 0.08,
        });
      }
    }
    this.woundEffects(char, bone, stump, damage, dry);
    if (cauterized && !isMachine(char)) {
      this.ctx.fx.sparks(stump, damage.dir, 8, 0xffb060);
      this.ctx.fx.embers(stump, 3, 0.15);
    }
    if (chop) this.backhandChop(char, limb, stump);
    if (region !== 'head' && region !== 'abdomen') this.cutBones(char, bone, stump, damage, torn, dry);
    this.enforceBudget();
    // The loose piece itself, for whoever wants to hold it (an execution's torn-off arm: `holdPart`).
    const handle: CorpseHit = { distance: 0, point: stump.clone(), normal: new THREE.Vector3(0, 1, 0), handle: limb, bone, region };
    return torso ? { regions, stump, torso, limb: handle } : { regions, stump, limb: handle };
  }

  /** The knife hand catches the neck below the centre of mass. The cut leads the throw, the crown rolls back. */
  private backhandChop(char: CharacterInstance, limb: LooseLimb, at: THREE.Vector3): void {
    char.root.getWorldQuaternion(_q);
    const across = _v.set(1, 0, -0.32).applyQuaternion(_q).normalize();
    if (limb.rag.active) {
      const spin = _v2.crossVectors(_down, across).multiplyScalar(24);
      limb.rag.partFor(limb.rootBone).body.setAngvel(spin, true);
      limb.rag.invalidateVelocity();
    }
    if (limb.sealed || limb.machine) return;

    this.ctx.fx.bloodChop?.(at, across);
    // Keep the nozzle on the spinning cut. A wider bore gives the stream weight without tearing the arc apart.
    const neck = limb.piece.bones[limb.rootBone]!;
    this.spurts.start(neck, _v2.set(0, -0.018, 0), _down, limb.piece.root, 0.78, 0.76, 0, 2.15, 'tumble');
  }

  /**
   * A head cut half off (hang.ts): severed as `sever` does it, then held on by the side of the neck toward `intact` (world;
   * its flat part is used), so the cut opens on the other side as the head swings over. Single player (an execution).
   */
  severHanging(char: CharacterInstance, damage: DamageInfo, intact: THREE.Vector3): SeverResult | null {
    const info = rigInfo(char.rig);
    const neck = info.severBone.get('head');
    const chest = neck === undefined ? -1 : char.rig.bones[neck]!.parent;
    if (neck === undefined || chest < 0 || isMachine(char)) return this.sever(char, 'head', damage);
    const neckBone = char.bones[neck]!;
    const chestBone = char.bones[chest]!;
    neckBone.updateWorldMatrix(true, false);
    const scale = char.rig.height / 1.85;
    const at = new THREE.Vector3().setFromMatrixPosition(neckBone.matrixWorld);
    const side = new THREE.Vector3(intact.x, 0, intact.z);
    if (side.lengthSq() > 1e-8) at.addScaledVector(side.normalize(), HangTuning.side * scale);
    at.y += HangTuning.up * scale;
    const onChest = chestBone.worldToLocal(at.clone());
    const onNeck = neckBone.worldToLocal(at.clone());
    // The line it tips about, in the chest's frame: up crossed with the held side, so a turn takes the crown that way.
    const axis = new THREE.Vector3(0, 1, 0).cross(side).normalize().applyQuaternion(chestBone.getWorldQuaternion(new THREE.Quaternion()).invert());
    const result = this.sever(char, 'head', damage);
    const limb = result?.limb?.handle;
    if (limb instanceof LooseLimb && side.lengthSq() > 0.5) {
      const body = this.owned.get(char);
      this.hanging.add(char, limb, chest, neck, onChest, onNeck, axis, body?.rag?.active ? body.rag : null);
    }
    return result;
  }

  /** Metres between the two sides of a hanging head's neck where it still holds; NaN when none hangs off him. */
  hangGap(char: CharacterInstance): number {
    return this.hanging.gap(char);
  }

  /** His head built to split in a Y (ysplit.ts); the caller mounts and opens it. Null for a machine or a head gone. */
  prepareHeadSplit(char: CharacterInstance, opts?: HeadSplitOptions): HeadSplit | null {
    if (isMachine(char) || char.severed.has('head')) return null;
    const split = YSplit.build(char, { flesh: this.sliced.flesh, time: this.ctx.time.elapsed }, opts);
    if (!split) return null;
    this.ysplits.add(split);
    split.onMount = () => {
      // The neck it pumped from is opening: the throat's spray and the stab's artery stop, and the blood runs down
      // his front instead.
      this.katana.quiet(char);
      for (const bone of [HumanoidBone.neck, HumanoidBone.head]) this.spurts.stopOn(char.bones[bone]!);
      if (opts?.seared || this.fire.sooted(char)) return;
      this.noteBleed(char, 'sever');
      this.pour(char);
      char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.3));
      const at = split.base(new THREE.Vector3());
      this.blood.stainBelow(at, 0.6);
    };
    return split;
  }

  /**
   * Gore overhaul 2, stage 2c (stumps/limbs.ts): the limb at `bone` leaves torn, not capped. Hides it without the baked
   * cap, mounts the torn stump on the bone above it and the matching torn end on the loose limb. Which tear is read from
   * the hit alone (`chooseLimbTear`), so every co-op screen mounts the same one. Null where the baked cap stays: a machine,
   * a rig that is not a man's, a waist, or `?tornstumps=0`; the caller then hides the limb as before.
   */
  private tearLimb(char: CharacterInstance, piece: SeveredLimb, bone: number, damage: DamageInfo): LimbTear | null {
    const joint = limbJointOf(bone);
    const def = char.rig.bones[bone];
    if (!DevFlags.tornStumps || !joint || !def || def.parent < 0 || !canStump(char)) return null;
    const tear = chooseLimbTear(damage);
    const fit = limbFitFor(char.archetype, char.rig, bone);
    // As burnt as the body: a stump made on a charred body is charred from the start; the energy blade sears what it cuts.
    const o = { patch: this.stumpPatch(), look: this.fitForChar(char).look, charred: this.fire.sooted(char) || damage.vaporize === true, mirror: limbIsRight(bone) };
    char.hideLimb(bone, false);
    const stump = buildLimbStump(joint, tear, 'body', fit, o);
    placeLimbStump(stump, char.rig, bone, 'body');
    char.attachProp(def.parent, stump, true);
    const end = buildLimbStump(joint, tear, 'limb', fit, o);
    placeLimbStump(end, char.rig, bone, 'limb');
    // A loose limb has no level of detail of its own: its torn end picks one by how far off it is drawn from.
    limbStumpAutoLod(end);
    const part = piece as SeveredLimb & { mountEnd?(bone: number, prop: THREE.Object3D, tuck?: THREE.Vector3): void };
    // The body's skin on the limb folds to a point inside it, a limb's width down from the cut, not out of the cut.
    if (part.mountEnd) part.mountEnd(bone, end, _bv.set(0, -(fit.r[0] + fit.r[1]) * 0.5, 0).applyQuaternion(end.quaternion));
    else piece.bones[bone]?.add(end);
    return tear;
  }

  /**
   * Bone out of a limb cut (gore overhaul 2c, bonekit.ts): two or three pieces of the bones that broke with lumps of the
   * meat round them, pale flecks, and the crack of it. As burnt as the body.
   */
  private cutBones(char: CharacterInstance, bone: number, at: THREE.Vector3, damage: DamageInfo, tear: LimbTear | null, dry: boolean): void {
    const joint = limbJointOf(bone);
    if (!DevFlags.boneShards || !joint || !canStump(char)) return;
    const scale = char.rig.height / 1.85;
    // A cut that cauterizes (the energy blade) throws seared pieces: dry, no blood where they land.
    this.chunks.char = dry ? Math.max(this.burnOf(char), FireTuning.sootFrom) : this.burnOf(char);
    this.throwBone(bonesFor('cut', seedOf(damage), joint, tear ?? chooseLimbTear(damage)), at, damage.dir, scale, 1);
    for (let i = 0; i < (Math.random() < 0.5 ? 2 : 3); i++) {
      randomInCone(damage.dir, 0.8, _bv).multiplyScalar(rand(2, 5));
      _bv.y += rand(0.6, 2.2);
      this.chunks.spawn('meat', at.x, at.y, at.z, _bv.x, _bv.y, _bv.z, rand(0.02, 0.042) * scale);
    }
    this.chunks.char = 0;
    if (!dry) this.ctx.fx.boneFlecks?.(at, damage.dir, 9);
    // A blade execution plays its own cut: no crack over it (as `woundEffects`).
    if (isBladeExecution(damage.source)) return;
    this.ctx.audio.play('bone_snap', { position: at, volume: 0.95, pitchJitter: 0.1 });
    if (damage.type === 'pellet' || damage.type === 'explosive' || damage.amount >= 150) {
      this.ctx.audio.play('skull_fragments', { position: at, volume: 0.5, pitch: 1.18, pitchJitter: 0.1, delay: 0.05 });
    }
  }

  /** Throws pieces of the bone kit out of `at`, on along `dir` and up, each turned its own way. */
  private throwBone(list: readonly BoneThrow[], at: THREE.Vector3, dir: THREE.Vector3, scale: number, push: number): void {
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      // Wide of the shot and well up: bone that only went on behind the body would never be seen from where it was fired.
      randomInCone(dir, 1.15, _bv).multiplyScalar(rand(2.2, 5.5) * push);
      _bv.y += rand(1.4, 3.4);
      _bq.setFromUnitVectors(_up, randomUnit(_bv2));
      this.chunks.spawn(b.kind, at.x, at.y, at.z, _bv.x, _bv.y, _bv.z, b.size * scale, _bq, 22);
    }
  }

  /** What a body's hits have weighed this frame, toward knocking flecks of bone out of it (`frameCrosses`). */
  private readonly fleckWeight = new WeakMap<CharacterInstance, { wf: number; we: number }>();

  /**
   * Bone out of a hit that did not cut (gore overhaul 2c): a joint it broke gives a splinter, and a heavy hit (an Ultra
   * Mag round, a shotgun's blast taken together; never one SMG round) knocks pale flecks out with the blood.
   */
  private boneFromHit(char: CharacterInstance, damage: DamageInfo, broke: boolean): void {
    if (!DevFlags.boneShards || !canStump(char) || this.fire.sooted(char)) return;
    if (damage.type !== 'bullet' && damage.type !== 'pellet' && damage.type !== 'explosive' && damage.type !== 'melee') return;
    if (broke) {
      this.chunks.char = this.burnOf(char);
      this.throwBone(bonesFor('break', seedOf(damage)), damage.point, damage.dir, char.rig.height / 1.85, 0.7);
      this.chunks.char = 0;
    }
    let acc = this.fleckWeight.get(char);
    if (!acc) this.fleckWeight.set(char, acc = { wf: -1, we: 0 });
    const weight = hitWeight(damage);
    if (frameCrosses(acc, this.ctx.time.frame ?? this.ctx.time.elapsed, weight, FLECK_WEIGHT)) {
      this.ctx.fx.boneFlecks?.(damage.point, damage.dir, weight >= 250 ? 8 : 5);
    }
  }

  /** A severed part from the pool, after making room for it among limbs of the same archetype. */
  private takePiece(char: CharacterInstance, bone: number): SeveredLimb {
    let count = 0;
    let oldest: LooseLimb | null = null;
    for (const l of this.limbs) {
      if (l.archetype !== char.archetype) continue;
      count++;
      oldest ??= l;
    }
    if (oldest && count >= GoreTuning.maxLimbsPerArchetype) this.removeLimb(oldest);
    const piece = char.spawnSevered(bone);
    piece.root.userData.detachedFrame = this.ctx.time.frame;
    this.fabric.follow(char, piece, bone);
    if (!piece.root.parent) this.ctx.render.scene.add(piece.root);
    return piece;
  }

  private startCrawl(limb: LooseLimb): Crawler {
    const player = this.ctx.player?.position;
    const target = player?.isVector3 === true ? player : null;
    const crawler = new Crawler(limb.rag, target, this.ctx.time.elapsed + rand(GoreTuning.crawlSeconds * 0.7, GoreTuning.crawlSeconds * 1.2));
    limb.crawler = crawler;
    return crawler;
  }

  /** The `gore:limb` event's one object, filled again for each limb. */
  private readonly limbOff = { char: null as unknown as CharacterInstance, limb: null as unknown as SeveredLimb, mask: null as unknown as Uint8Array };

  /**
   * The whip snap's leg (whipSnap.ts): it leaves him posed as he is, torn at the top as a limb shot off is, but nothing moves
   * it yet: the scene has it in the hand until `throwSnap`.
   */
  private takeSnap(char: CharacterInstance, bone: number): SeveredLimb {
    const info = rigInfo(char.rig);
    const at = new THREE.Vector3().setFromMatrixPosition(char.bones[bone]!.matrixWorld);
    const piece = this.takePiece(char, bone);
    markSubtree(info, bone, _mask);
    const damage: DamageInfo = { amount: 0, type: 'melee', point: at, dir: new THREE.Vector3(1, 0, 0), force: 40, source: 'execute_whipSnap', bone, region: char.rig.bones[bone]!.region };
    if (!this.tearLimb(char, piece, bone, damage)) char.hideLimb(bone);
    this.fire.split(char, piece, _mask);
    this.noteBleed(char, 'sever');
    const told = this.limbOff;
    told.char = char;
    told.limb = piece;
    told.mask = _mask;
    this.ctx.events?.emit?.('gore:limb', told);
    return piece;
  }

  /** The held leg becomes a loose limb like any other, from where it was held. The man it came off may be long gone. */
  private throwSnap(rig: CharacterInstance['rig'], archetype: string, piece: SeveredLimb, bone: number): readonly { bone: number; body: RagPart['body'] }[] {
    const stand = { rig, archetype } as unknown as CharacterInstance;
    const info = rigInfo(rig);
    markSubtree(info, bone, _mask);
    fillVelocity(info.count, null, _seeds);
    const limb = this.addLimb(stand, piece, bone, _mask, _seeds, false, false, { quiet: true });
    this.enforceBudget();
    return limb.rag.parts;
  }

  /** His head goes to pieces along `dir`: skull, brain and meat thrown that way, with no standing cloud (whipSnap.ts). */
  private burstHeadOf(char: CharacterInstance, dir: THREE.Vector3): void {
    const info = rigInfo(char.rig);
    const neck = info.severBone.get('head');
    if (neck === undefined || isMachine(char) || char.severed.has('head')) return;
    this.dropHeadGoing(char);
    char.root.updateMatrixWorld(true);
    const at = this.headAt(char, neck);
    const r = char.rig.bones[info.children[neck]![0] ?? neck]!.hit?.radius ?? 0.1;
    char.root.getWorldQuaternion(_q);
    this.chunks.burstHead(at, _q, r * 1.15, dir, undefined, char.organsGone);
    for (let i = 0; i < 4; i++) {
      scatter(dir, 3, 7, 11, _v);
      this.chunks.spawn(i < 2 && !((char.organsGone ?? 0) & (1 << Organ.brain)) ? 'brain' : 'meat', at.x, at.y, at.z, _v.x, _v.y, _v.z, rand(0.035, 0.06));
    }
    this.hideNeck(char, neck);
    this.blood.spray(at, dir, 10, 10, 0.2, 0.09);
    this.blood.splatterAlong(at, dir, 5, 8, 0.55);
  }

  private addLimb(
    char: CharacterInstance, piece: SeveredLimb, bone: number, mask: Uint8Array, seeds: Float32Array, lofted?: boolean, dry = false,
    opts?: { quiet?: boolean; carry?: boolean; ribbon?: boolean },
  ): LooseLimb {
    const info = rigInfo(char.rig);
    const rag = new Rag(this.ctx.physics, { rig: char.rig, root: piece.root, bones: piece.bones, isFractured: b => piece.isFractured(b) }, {
      chainRoot: bone,
      mask,
      seeds,
      lofted,
      membership: LimbFilter.membership,
      collidesWith: LimbFilter.collidesWith,
      restitution: 0.28,
      friction: 0.62,
      muscles: MuscleTuning.enabled,
    });
    const limb = new LooseLimb(piece, rag, bone, info, this.ctx.time.elapsed, char.archetype);
    if (mask[CHEST] && canCrawl(char)) limb.injuries = char.organInjuries;
    const donor = Gore4.aging && this.owned.get(char);
    if (donor && (donor.dry > 0 || (Gore6.aging && donor.dryFrom >= 0))) {
      // copySurfaceTo already copied the skin's dry texel. Its first drying
      // step as a loose piece must not brighten it again.
      limb.dry = donor.dry;
      limb.dryFrom = donor.dryFrom;
      if (Gore6.aging && donor.looseFilm?.follows(mask)) {
        if (!dry) limb.looseFilm = donor.looseFilm;
        donor.looseFilm = undefined;
      }
    }
    const plates = this.charPlates.get(char);
    if (plates && plates.length > 0) {
      const carried = plates.filter(p => mask[p.bone] === 1 && p.hp > 0 && p.mesh.parent === piece.bones[p.bone]);
      if (carried.length > 0) limb.plates = carried;
    }
    limb.machine = isMachine(char);
    limb.material = ragdollMaterialOf(char.archetype);
    limb.sealed = dry;
    if (!limb.machine && !dry) this.blood.contacts?.split(char, piece, rag, !filmHasSet(limb.dry));
    if (opts?.carry) this.stopCutSources(char, mask);
    if (!dry) limb.emitter = this.ctx.fx.attachEmitter(piece.bones[bone]!, limb.machine ? 'sparkTrail' : 'bloodTrail', undefined, 3) ?? null;
    if (!limb.machine && !dry) {
      // The limb's own cut end spits back the way it came, for a moment.
      const a = info.axis;
      _v4.set(-a[bone * 3]!, -a[bone * 3 + 1]!, -a[bone * 3 + 2]!).multiplyScalar(0.02);
      limb.endSpray = this.ctx.fx.attachEmitter(piece.bones[bone]!, 'stumpSpray', _v4, 1.3) ?? null;
      // Thrown hard, it draws its arc in blood from its cut end (trail.ts): a limb off a living man as much as a gib's.
      if (opts?.ribbon !== false) limb.ribbon = this.trail.open(limb);
    }
    this.limbs.push(limb);
    // Whatever was stuck to those bones goes with the limb (a planted charge, weapons/hold.ts). `quiet`: the leg of a whip
    // snap was told of when it left him, and there may be no him by now.
    if (!opts?.quiet) {
      const told = this.limbOff;
      told.char = char;
      told.limb = piece;
      told.mask = mask;
      this.ctx.events?.emit?.('gore:limb', told);
    }
    return limb;
  }

  wound(char: CharacterInstance, damage: DamageInfo, severity: number, opts?: { skipSurfaceBleed?: boolean; holdOpen?: boolean }): boolean {
    const impact = damage;
    if (damage.bone === HumanoidBone.head && !(opts?.holdOpen && damage.claim)) this.dislodgeVisor(char, damage);
    if (damage.surface && damage.surface.part !== -1) {
      // A penetrating hit still carries plate-local coordinates. Find the skin behind it without changing the hit event.
      const transfer = damage.surface.part >= 0 && (damage.type === 'bullet' || damage.type === 'pellet'
        || damage.type === 'melee' || damage.type === 'slash');
      const helmetHit = damage.region === 'head' && (damage.type === 'bullet' || damage.type === 'pellet');
      if (!transfer && !isBladeThrust(damage) && !helmetHit) return false;
      if (damage.region === 'head' && damage.surface.part === -2 && !opts?.holdOpen && !isBlunt(damage.load) && !damage.vaporize) {
        this.shedShotGear(char, damage.dir, false);
      }
      const skip = char.severed.size ? _skip : null;
      if (skip) markSevered(rigInfo(char.rig), char.severed, skip);
      const skin = underPlate(char.mesh, char.rig, skip, damage);
      if (!skin || (helmetHit && skin.region !== 'head')) return false;
      damage = onSkin(damage, skin);
    }
    // A rubber round or a flash shell: a bruise under the skin, nothing that shows (weapons/mattock.ts `isBlunt`).
    if (isBlunt(damage.load)) return false;
    if (Gore4.viscera) {
      const p = damage.point;
      this.ropes.disturb(p.x, p.y, p.z, Math.min(1, 0.38 + severity));
    }
    if (!damage.vaporize) this.gutShot(char, damage, severity);
    if (damage.spill) impact.spill = true;
    this.wounds.onBody(char, damage, severity);
    if (damage.type === 'pellet' || damage.type === 'bullet') {
      this.pastes.record(char, damage, impact.point, this.ctx.time.frame, this.wounds);
    }
    if (!opts?.holdOpen && this.wounds.exitPlaced) {
      crossPlates(char, this.charPlates.get(char), impact.surface?.part, damage, this.wounds);
    }
    if (!(opts?.holdOpen && damage.claim) && damage.bone === HumanoidBone.head && canStump(char) && !this.headReplaced(char)) {
      // As with blade gashes, an exposed rim has its own sources. The swarm can
      // skip the generic entry stain even on a hit that turns out to be lethal.
      if (!DevFlags.underSkin || WoundTuning.level === 0) this.strikeVisor(char, damage);
      else if (this.faces.hit(char, damage, damage.point, this.wounds)) this.shedShotGear(char, damage.dir, false);
    }
    const broke = this.wounds.broke;
    if (damage.bone !== undefined && damage.bone >= 0) this.boneFromHit(char, damage, broke);
    if (damage.bone !== undefined) this.openFromHit(char, damage, damage.bone, damage.point, opts?.holdOpen === true, impact.surface?.part);
    // Burnt past the soot line, a body gives ash where it is struck: fire seals what it burns.
    if (isMachine(char)) return broke;
    if (this.fire.sooted(char)) {
      this.surfaceBlood.stopBleeding(char);
      if (damage.type !== 'fire' && damage.type !== 'shock' && damage.type !== 'true') this.ashPuff(damage.point, 1, this.fire.heatOf(char));
    } else {
      this.emitWoundBleed(char, damage, damage.bone ?? -1, damage.point, true, opts);
      if (!damage.vaporize) this.blood.onHit(char, damage, severity);
    }
    return broke;
  }

  /**
   * Attaches Overgrowth-style pouring surface blood emitters for every wound kind on both living and dead bodies:
   * stab holes (both ends), katana gashes, bullet entry & exit wounds, pellets, blast craters, and short grazes.
   * Energy-blade (`damage.vaporize`) wounds stay dry.
   */
  private emitWoundBleed(
    char: CharacterInstance,
    damage: DamageInfo,
    bone: number,
    point: THREE.Vector3,
    alive: boolean,
    opts?: { skipSurfaceBleed?: boolean; holdOpen?: boolean },
  ): void {
    // A blade stab (katana thrust or execution stab) bores/cuts a real stab hole and bleeds from its ends (dry for energy blade).
    const stab = stabHoles(damage) && this.stabHole(char, damage, opts?.holdOpen === true, alive);
    // A katana's gash bleeds from its lower lip, along it (bladeGash.ts); the energy blade's is a glowing seam that bleeds
    // nothing (`cutLine`, as an execution's glowing cut line).
    const gash = !stab && bladeGashes(damage) && this.gashBleed(char, damage, alive);
    if (stab || gash || damage.vaporize || opts?.skipSurfaceBleed) return;
    if (
      damage.type !== 'bullet' && damage.type !== 'pellet' && damage.type !== 'slash'
      && damage.type !== 'melee' && damage.type !== 'crush' && damage.type !== 'explosive'
    ) return;
    const effBone = bone >= 0 ? bone : (this.wounds.blastPlaced ? this.wounds.blastBone : -1);
    const effPoint = bone >= 0 ? point : (this.wounds.blastPlaced ? this.wounds.blastPoint : point);
    if (effBone >= 0) {
      this.noteBleed(char, effBone <= 4 ? 'torso' : 'limb');
      const graze = damage.type === 'melee' || damage.type === 'crush';
      const tier: BloodTier = graze
        ? 1
        : (effBone === HumanoidBone.neck ? 3 : woundBloodTier(damage, this.wounds.openedHeavy || char.lastWoundPromoted === true));
      // A katana hit that drew no gash (none found on the skin) still stains only tightly round where it struck.
      const tight = graze ? undefined : bladeSoak(damage.source);
      const duration = graze ? 4.5 : (alive ? undefined : (tier >= 2 ? 12 : 7));
      this.surfaceBlood.bleedWound(char, {
        bone: effBone,
        point: effPoint,
        normal: _v.copy(damage.dir).negate(),
        tier,
        duration,
        withSpurt: (graze || !alive) ? false : undefined,
        soak: graze ? 0.55 : tight?.soak,
        soakMost: tight?.soakMost,
      });
    }
    // Bullet exit wound on the far side pours too, heavier for large exits.
    if (this.wounds.exitPlaced && this.wounds.exitBone >= 0) {
      const exitTier: BloodTier = this.wounds.exitRadius >= 0.025 ? 2 : 1;
      this.surfaceBlood.bleedWound(char, {
        bone: this.wounds.exitBone,
        point: this.wounds.exitPoint,
        normal: damage.dir,
        tier: exitTier,
        duration: alive ? undefined : (exitTier >= 2 ? 12 : 7),
        withSpurt: false,
      });
    }
  }

  /**
   * The katana's gash, bleeding (bladeGash.ts): a bleed on its lower lip every `GASH.lipEvery` along it, each soaking only a
   * little round itself so what shows is the streaks running down from the cut; the middle one heavier on a long or deep cut.
   * The energy blade's cut: the glowing seam along the plane, sparks, no blood. True when it took the hit's bleeding.
   */
  private gashBleed(char: CharacterInstance, damage: DamageInfo, alive = true): boolean {
    if (damage.vaporize) {
      if (damage.slicePlaneNormal) this.katana.cutLine(char, damage.point, damage.slicePlaneNormal, true, true);
      return true;
    }
    const w = this.wounds;
    if (!w.gashed) return false;
    const line = w.gashLine;
    const scale = char.rig.height / 1.85;
    const heavy = line.half * 2 > 0.22 * scale || damage.amount >= 55;
    const mid = line.lipCount >> 1;
    _v.copy(damage.dir).negate();
    for (let i = 0; i < line.lipCount; i++) {
      const distMid = Math.abs(i - mid);
      const tier: BloodTier = heavy ? (distMid <= 1 ? 2 : 1) : (distMid === 0 ? 2 : 1);
      _ov.set(line.lips[i * 3]!, line.lips[i * 3 + 1]!, line.lips[i * 3 + 2]!);
      this.surfaceBlood.bleedWound(char, {
        bone: line.lipBones[i]!,
        point: _ov,
        normal: _v,
        tier,
        duration: alive ? undefined : 12,
        withSpurt: alive ? undefined : false,
        soak: GASH.soak,
        soakMost: GASH.soakMost,
      });
    }
    return true;
  }

  /** The stab holes each body has (stabHole.ts `StabBook`), so a flurry's stabs into one spot are one hole. */
  private readonly stabBooks = new WeakMap<CharacterInstance, StabBook>();

  /**
   * A blade stab hole (stabHole.ts): katana thrusts or explicit execution stabs (trunk, neck or head,
   * through or entry-only). When `through`, bores two side-by-side tunnels along the blade's edge all the way through front to
   * back; steel blades then pour blood from the entry (and exit if through), while the energy blade sears a dry glowing hole.
   */
  stabHole(char: CharacterInstance, damage: DamageInfo, hold = false, alive = true): boolean {
    const cfg = stabConfigOf(damage);
    if (!cfg) return false;
    const bone = damage.bone!;
    const b = char.bones[bone];
    if (!b || isMachine(char) || this.fire.sooted(char)) return false;
    const spec = cfg.spec;
    const limb = !cfg.explicit && !isTrunkBone(bone);
    // A limb's hole is the limb's size (stabScale): a forearm's about half the trunk's.
    const scale = (char.rig.height / 1.85) * (limb ? stabScale(bone, char.rig.bones[bone]?.hit?.radius) : 1);
    b.updateWorldMatrix(true, false);
    if (cfg.snap) snapStabToSkin(char, bone, damage.point, damage.dir, 0.025 * scale, _stabPt, _stabOut);
    else { _stabPt.copy(damage.point); _stabOut.copy(damage.dir); }
    alignStabFrame(_stabOut, cfg.edge, _stabIn, _stabEdge);
    const local = b.worldToLocal(_stabAt.copy(_stabPt));
    let book = this.stabBooks.get(char);
    if (!book) this.stabBooks.set(char, book = new StabBook());
    const epoch = epochOf(char);
    if (book.epoch !== epoch) book.reset(epoch);
    _stabBack.copy(_stabIn).negate();
    let exitBone = bone;
    if (cfg.through) {
      // Where it came out: the body's far side along the blade, found from behind him; a limb's, that limb's far side (the
      // trunk behind a forearm across his chest is not where it came out).
      const reach = limb ? 0.3 : 0.8 * scale;
      const from = _stabOut.copy(_stabPt).addScaledVector(_stabIn, reach);
      const exit = limb ? this.limbExit(char, bone, from, _stabBack, reach) : this.raycastCharacter(char, from, _stabBack, reach - 0.02);
      exitBone = exit && exit.bone >= 0 ? exit.bone : bone;
      if (exit) _stabExit.copy(exit.point);
      else _stabExit.copy(_stabPt).addScaledVector(_stabIn, 0.28 * scale);
    }
    // A co-op guest's own guess on a man in plate (`hold`) bleeds but bores nothing: a plate may have stopped it.
    if (!hold && book.near(bone, local.x, local.y, local.z, scale, cfg.through) < 0) {
      // Each its own hole, its two bores tagged with its number; a body full of them closes its oldest first.
      const tag = book.add(bone, local.x, local.y, local.z, cfg.through);
      if (book.evicted) char.closeOpenings?.(book.evicted);
      if (DevFlags.openWounds && DevFlags.underSkin && WoundTuning.level > 0) {
        const burn = cfg.energy ? 1 : this.burnOf(char);
        // Entry-only stabs open the clothing and the layers underneath without cutting an exit.
        const travel = cfg.through ? undefined : Math.min(spec.slot.depth * scale, char.rig.bones[bone]!.hit?.radius ?? spec.slot.depth);
        for (const side of [-1, 1]) {
          _stabAt.copy(_stabPt).addScaledVector(_stabEdge, side * spec.offset * scale);
          char.boreThrough?.(bone, _stabAt, _stabIn, spec.radius * scale, burn, cfg.through ? undefined : 2, spec.ragged, tag, travel);
        }
      }
    }
    // Energy blade: cauterized glowing hole with embers/sparks and zero blood.
    if (cfg.energy) {
      this.ctx.fx.embers(_stabPt, 6, 0.35);
      if (cfg.through) this.ctx.fx.embers(_stabExit, 5, 0.3);
      return true;
    }
    // Steel blade: blood wells from the lower lip of the entry (and exit if through) and runs down body and clothes.
    // For a horizontal slot (e.g. neck stab), keep the emitter centered so blood pours down from the middle of the cut.
    const lowShift = Math.abs(_stabEdge.y) > 0.3 ? -Math.sign(_stabEdge.y) * spec.slot.half * scale : 0;
    const tier: BloodTier = bone === HumanoidBone.neck ? 3 : 2;
    this.surfaceBlood.bleedWound(char, {
      bone,
      point: _stabAt.copy(_stabPt).addScaledVector(_stabEdge, lowShift),
      normal: _stabBack,
      tier,
      duration: spec.bleed,
      withSpurt: alive ? undefined : false,
      soak: spec.soak,
      soakMost: spec.soakMost,
    });
    if (cfg.through) {
      this.surfaceBlood.bleedWound(char, {
        bone: exitBone,
        point: _stabExit.addScaledVector(_stabEdge, lowShift),
        normal: _stabIn,
        tier: 2,
        duration: spec.bleed,
        withSpurt: false,
        soak: spec.soak,
        soakMost: spec.soakMost,
      });
    }
    return true;
  }

  /** The far side of limb `bone` along a stab's line, shot back at it from `from` (`dir` back toward the blade): that bone only. */
  private limbExit(char: CharacterInstance, bone: number, from: THREE.Vector3, dir: THREE.Vector3, reach: number): CapsuleHit | null {
    for (let i = 0; i < 3; i++) {
      const hit = this.raycastCharacter(char, from, dir, reach);
      if (!hit) return null;
      if (hit.bone === bone) return hit;
      // Something else first along the line back (the trunk behind him): on past it.
      from.addScaledVector(dir, hit.distance + 0.01);
      reach -= hit.distance + 0.01;
      if (reach <= 0) return null;
    }
    return null;
  }

  /**
   * A belly opened wide enough (`spillsGuts`) leaves a strand of gut hanging out of it, for as long as the body lasts: off a
   * man on his feet, and dragged behind one crawling. One a body. Tells the damage (`spill`), so a co-op guest hangs it too.
   */
  private gutShot(char: CharacterInstance, damage: DamageInfo, severity: number): void {
    // Cooked guts do not spill.
    if (WoundTuning.level === 0 || isMachine(char) || !canCrawl(char) || char.severed.has('abdomen') || this.fire.sooted(char)) return;
    char.root.updateMatrixWorld(true);
    const hips = char.bones[HumanoidBone.hips]!;
    const chest = char.bones[CHEST]!;
    const low = _v.setFromMatrixPosition(hips.matrixWorld).y - 0.08;
    const high = _v2.setFromMatrixPosition(chest.matrixWorld).y;
    // A blast has no bone of its own: it counts as the belly when it arrives at belly height.
    const belly = damage.bone === HumanoidBone.spine || damage.bone === HumanoidBone.hips
      || (damage.type === 'explosive' && damage.point.y > low && damage.point.y < high);
    // By how far off the shooter stood: in co-op that is not always the local player (`DamageInfo.from`).
    const eye = damage.from ?? this.ctx.player?.eye;
    const dist = eye?.isVector3 === true ? damage.point.distanceTo(eye) : Infinity;
    if (!spillsGuts(damage, belly, severity, dist) || this.ropes.hangingFrom(char.root) > 0) return;
    damage.spill = true;
    this.eviscerate(char, damage.point, damage.dir);
  }

  /** A strand of gut out of the front of the belly, where `at` opened it, hanging from the spine. */
  private eviscerate(char: CharacterInstance, at: THREE.Vector3, dir: THREE.Vector3): void {
    const spine = char.bones[HumanoidBone.spine]!;
    spine.updateWorldMatrix(true, false);
    const scale = char.rig.height / 1.85;
    _v4.copy(at).addScaledVector(dir, 0.02);
    spine.worldToLocal(_v4);
    // Seat both ends across the opening, including side hits. Save the direction before reusing scratch.
    _v5.copy(dir).negate();
    _v2.set(_v4.z, 0, -_v4.x);
    if (_v2.lengthSq() < 1e-6) _v2.set(1, 0, 0);
    _v2.normalize();
    const half = 0.05 * scale * BOWEL_SCALE;
    _v3.copy(_v4).addScaledVector(_v2, half);
    _v3.y -= 0.02 * scale * BOWEL_SCALE;
    _v4.addScaledVector(_v2, -half);
    this.ropes.hang(spine, _v4, char.root, scale, _v3, { character: char, coiled: true, spillDir: _v5, payOut: 0.22 });
    // `dir` may be one of the scratch vectors just used: the spray goes out and down whatever it was.
    this.blood.spray(at, _down, 6, 2, 0.6, 0.08);
    // Intestines spilling out of an opened belly: wet squish and splash right from the gut.
    this.ctx.audio.play('blood_squish', { position: at, volume: 1, pitch: 0.92, pitchJitter: 0.08 });
    this.ctx.audio.play('blood_splash', { position: at, volume: 0.85, pitchJitter: 0.1, delay: 0.08 });
  }

  private woundEffects(char: CharacterInstance, bone: number, at: THREE.Vector3, damage: DamageInfo, dry = false): void {
    const { fx, audio } = this.ctx;
    const def = char.rig.bones[bone]!;
    if (isMachine(char)) {
      fx.sparks(at, damage.dir, 24);
      audio.play('impact_armor', { position: at, volume: 0.6, pitchJitter: 0.1 });
      return;
    }
    _v.copy(damage.dir);
    if (dry) this.ashPuff(at, 1, this.fire.heatOf(char));
    else {
      fx.bloodHit(at, _v, 1.4);
      this.bleed(char, at, damage.dir, 6, 6, 0.42);
    }
    const parent = char.bones[def.parent];
    if (parent) char.addWound(def.parent, at, (def.hit?.radius ?? 0.06) * 1.8);
    if (!dry) char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.14));
    char.hitFlash(1);
    // A blade execution plays its own cut (its scene's sounds): gore's hit sounds would bury its swing and its cut. A head
    // keeps them (the beheading scenes are mixed with them).
    if (isBladeExecution(damage.source) && damage.region !== 'head') return;
    audio.play('enemy_hit', { position: at, volume: 0.6, pitchJitter: 0.08 });
    audio.playOneOf(['bullet_hit1', 'bullet_hit2'], { position: at, volume: 0.35, pitch: 0.7 });
  }

  /**
   * What a burnt thing gives off where it is struck, cut or broken, in place of blood: soft flakes of ash and soot that
   * drift up and go, a few of them glowing while it is still hot (`heat`, `FireField.heatOf`), and a thread of smoke.
   * `size` 1 is a round's worth; a body bursting is 4 or so. With `?burnlook=0`, the old orange embers.
   */
  private ashPuff(at: THREE.Vector3, size: number, heat = 0): void {
    const { fx } = this.ctx;
    if (DevFlags.burnLook && fx.ashFlakes) fx.ashFlakes(at, size, heat);
    else fx.embers(at, Math.round(2 + size * 2), 0.25 + size * 0.08);
    fx.smokeWisp?.(at, 0.12 + size * 0.07, 0.7);
  }

  /**
   * The char on a body about to be cut or burst, 0..1, for the pieces it leaves (`burnTint`): they are as burnt as it was.
   * A body with flames on it and no char yet counts as a little burnt, so that its pieces can go on burning. With
   * `?fire=0` pieces are as they were before the gore update: never burnt.
   */
  private burnOf(char: CharacterInstance): number {
    if (!DevFlags.fire) return 0;
    return Math.max(clamp(char.burn ?? 0), this.fire.has(char) ? 0.03 : 0);
  }

  /** Starts an arterial stump on the parent side of a cut. `power` scales the whole show. */
  private startStump(char: CharacterInstance, bone: number, power: number): void {
    const def = char.rig.bones[bone]!;
    if (def.parent < 0) return;
    const s = this.stumps[this.stumpAt = (this.stumpAt + 1) % this.stumps.length]!;
    s.emitter?.stop();
    const parent = char.bones[def.parent]!;
    s.target = parent;
    s.parentBone = def.parent;
    s.owner = char.root;
    s.offset.set(def.offset[0], def.offset[1], def.offset[2]);
    s.axis.copy(s.offset).normalize();
    // The shoulder sits high above the chest pivot. Its cut faces out along the
    // arm, not up at the face. At the hip the flow follows the thigh down.
    if (def.hit && (def.region.startsWith('arm') || def.region.startsWith('leg'))) {
      const { from, to } = def.hit;
      _v2.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
      s.axis.lerp(_v2, def.region.startsWith('arm') ? 0.42 : 0.58).normalize();
    }
    s.started = this.ctx.time.elapsed;
    s.ends = s.started + GoreTuning.stumpSeconds * (0.8 + power * 0.2);
    s.nextBeat = s.started;
    s.beat = 0;
    s.power = power;
    s.machine = isMachine(char);
    s.emitter = this.ctx.fx.attachEmitter(parent, s.machine ? 'sparkTrail' : 'stumpSpray', s.offset, s.ends - s.started, s.axis) ?? null;
    // The jet itself: a rope of blood out of the stump that beats and dies away.
    if (!s.machine) {
      this.spurts.start(parent, s.offset, s.axis, char.root, (s.ends - s.started) * 0.75, Math.min(1.35, power), def.region === 'head' ? 0.72 : 0.32);
      parent.updateWorldMatrix(true, false);
      _v.copy(s.offset).applyMatrix4(parent.matrixWorld);
      // Round the jet, what the stump loses all at once and what runs out of it after.
      _v2.copy(s.axis).transformDirection(parent.matrixWorld);
      this.gush(_v, _v2, 1, 5 * Math.min(1.2, power), 3.2, 0.024, 0.6, 0.6, 0.03);
      this.spills.open(parent, char.root, _v, _v2, 0.04, 0.55, 3);
      if (s.started - this.lastStumpSpray >= 2.2) {
        this.lastStumpSpray = s.started;
        const canLong = s.started - this.lastLongSpray >= 12;
        const roll = Math.random();
        if (canLong && roll < 0.15) {
          this.lastLongSpray = s.started;
          this.ctx.audio.play('blood_spray_long', {
            position: _v,
            volume: clamp(0.38 + power * 0.14, 0.38, 0.56),
            pitchJitter: 0.08,
          });
        } else if (roll < 0.8) {
          this.ctx.audio.play('blood_spray_jet', {
            position: _v,
            volume: clamp(0.55 + power * 0.2, 0.55, 0.82),
            pitchJitter: 0.09,
          });
        } else {
          this.ctx.audio.play('blood_spray_short', {
            position: _v,
            volume: clamp(0.5 + power * 0.2, 0.5, 0.75),
            pitchJitter: 0.1,
          });
        }
      }
      if (!this.fire.sooted(char)) {
        this.surfaceBlood.bleedWound(char, {
          bone: def.parent,
          point: _v,
          tier: 3,
          zone: `stump:${bone}`,
          duration: s.ends - s.started,
          withSpurt: false,
        });
      }
    }
  }

  private updateStumps(): void {
    const now = this.ctx.time.elapsed;
    const { fx, audio } = this.ctx;
    for (let i = 0; i < this.stumps.length; i++) {
      const s = this.stumps[i]!;
      if (!s.target) continue;
      if (now >= s.ends || s.owner?.parent === null) {
        s.owner = null;
        s.target = null;
        s.emitter?.stop();
        s.emitter = null;
        continue;
      }
      if (now < s.nextBeat || s.machine) continue;
      const life = (now - s.started) / (s.ends - s.started);
      const pressure = (1 - life) ** 1.4;
      const strong = s.beat % 2 === 0;
      s.beat++;
      s.nextBeat = now + (strong
        ? GoreTuning.beatEcho
        : GoreTuning.beatPeriod * (1 + life * 0.9) - GoreTuning.beatEcho);
      s.target.updateWorldMatrix(true, false);
      _v.copy(s.offset).applyMatrix4(s.target.matrixWorld);
      s.target.matrixWorld.decompose(_v2, _q, _v3);
      _v2.copy(s.axis).applyQuaternion(_q);
      // The cut end whips about a little. A real jet never holds still.
      _v3.set(rand(-0.22, 0.22), rand(-0.22, 0.22), rand(-0.22, 0.22));
      _v2.add(_v3).normalize();
      // The first beat is the artery letting go at full pressure. After that the emitter carries the rhythm.
      if (s.beat === 1) fx.bloodJet(_v, _v2, 0.5 * s.power);
      if (strong) {
        this.blood.spray(_v, _v2, 3, 7 * (0.5 + pressure) * s.power, 0.16, 0.1);
        if ((s.beat === 3 || s.beat === 7) && now - this.lastStumpBeat >= 0.12) {
          this.lastStumpBeat = now;
          audio.play('blood_spray_jet', { position: _v, volume: clamp((0.22 + pressure * 0.5) * s.power, 0.16, 0.72), pitchJitter: 0.1 });
        }
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Headshots
  // -------------------------------------------------------------------------------------------

  headshot(char: CharacterInstance, damage: DamageInfo, velocity?: THREE.Vector3, outcome?: HeadOutcome): void {
    // A head already swelling to burst (`burstHead`) is gone as far as any later round is concerned: it bursts once.
    if (this.headGoing(char)) return;
    const wet = !damage.vaporize && !isMachine(char) && !this.fire.sooted(char);
    this.surfaceBlood.onDeath(char);
    const info = rigInfo(char.rig);
    const neck = info.severBone.get('head');
    if (neck !== undefined && !char.severed.has('head')) {
      if (wet) this.noteBleed(char, outcome === 'hole' ? 'torso' : 'sever');
      else if (damage.vaporize && !this.charBleed.has(char)) this.sealed.add(char);
    }
    const what = !wet && outcome !== 'hole' ? 'off' : outcome ?? (damage.amount >= GoreTuning.headBurstDamage ? 'burst' : 'off');
    const partial = what === 'partial' && HEAD_PARTIAL_ENABLED && canStump(char);
    const burst = what === 'burst' || (what === 'partial' && !partial);
    if ((burst || partial) && neck !== undefined && !char.severed.has('head')) this.clearHeadgear(char, damage.dir, true);
    const down = this.owned.get(char);
    const isStomp = damage.source === 'stomp' || damage.source === 'execute_stomp';
    // A body standing in a collapse keeps its head to a blast, as it always has; told what to do, it does it.
    if (down && neck !== undefined && !char.severed.has('head') && (down.down || outcome !== undefined)) {
      const wasDown = down.down !== null;
      const at = this.headAt(char, neck);
      // Down, rising or dying on feet: abort balance/collapse BEFORE cutting head bodies out of Rapier.
      if (down.down) this.endDown(down);
      if (down.rag) {
        down.rag.goLimp();
        down.holding = false;
      }
      if (wasDown) {
        const { audio, time } = this.ctx;
        if (!isStomp) {
          audio.play('enemy_headshot', { position: at, volume: 0.75 });
          audio.play('enemy_headshot2', { position: at, volume: 0.5625 });
          audio.play('enemy_headshot3', { position: at, volume: 0.75 });
        }
        time.hitStop(GoreTuning.hitStopSeconds, GoreTuning.hitStopScale);
      }
      if (burst) this.burstHead(char, neck, damage);
      else if (partial) {
        down.partialHeadKind = this.partialHead(char, neck, damage);
        down.partialHeadAt = this.ctx.time.elapsed;
      } else if (what === 'off') this.sever(char, 'head', damage);
      else if (wet) this.ctx.fx.bloodHit(damage.point, damage.dir, 1.2);
      if ((what === 'hole' || (what === 'partial' && partial)) && down.rag?.active) {
        const headBone = info.children[neck]![0] ?? neck;
        const snapForce = clamp((damage.force || 12) * 0.45, 3, 14);
        down.rag.applyImpulse(headBone, damage.point, _v.copy(damage.dir).normalize().multiplyScalar(snapForce));
        if (wasDown && !isMachine(char) && down.rag.muscle) {
          const m = down.rag.muscle;
          const facingBone = char.bones[CHEST] ?? char.bones[0];
          facingBone?.updateWorldMatrix(true, false);
          const facingYaw = facingBone ? yawOf(facingBone.getWorldQuaternion(_q)) : yawOf(char.root.quaternion);
          const side = fencingSideFromHit(facingYaw, damage.dir, m.random());
          const seize = rollHeadshotSeize(partial ? 'partial' : 'hole', damage.type === 'melee', () => m.random(), side);
          if (seize) {
            down.freshAt = this.ctx.time.elapsed;
            m.startSeize(seize);
          }
        }
      }
      if (wasDown && !isStomp) this.ctx.audio.play('enemy_die', { position: at, volume: 0.5 });
      return;
    }
    if (neck === undefined || down || char.severed.has('head')) {
      if (!down || down.down) this.ragdoll(char, { velocity, limp: true });
      return;
    }
    const { fx, audio, time } = this.ctx;
    const at = this.headAt(char, neck);

    // Same frame, in this order: chips, sound, stutter. Nothing here waits on anything.
    if (!isStomp) {
      audio.play('enemy_headshot', { position: at, volume: 0.75 });
      audio.play('enemy_headshot2', { position: at, volume: 0.5625 });
      audio.play('enemy_headshot3', { position: at, volume: 0.75 });
    }
    time.hitStop(GoreTuning.hitStopSeconds, GoreTuning.hitStopScale);

    let partialKind: PartialStumpKind | null = null;
    if (burst) {
      this.burstHead(char, neck, damage);
    } else if (partial) {
      partialKind = this.partialHead(char, neck, damage);
    } else if (what === 'off') {
      this.sever(char, 'head', damage, velocity);
    } else if (wet) {
      fx.bloodHit(damage.point, damage.dir, 1.2);
    }

    // Nothing is left to sell it with. The body goes limp on this frame, with a realistic head-only snap if the head stayed on.
    const preRagYaw = yawOf(char.root.quaternion);
    const body = this.adopt(char);
    if (partial) {
      body.partialHeadAt = this.ctx.time.elapsed;
      body.partialHeadKind = partialKind;
    }
    // A head swelling to burst is still on: the twitch a headless body gets is asked for by name.
    this.startRag(body, { velocity, limp: true, twitch: burst && this.headGoing(char) ? GoreTuning.headshotTwitch : undefined });
    if (damage.ragdollTorque && body.rag) {
      const headBone = info.children[neck]![0] ?? neck;
      const force = forceOf(damage);
      _v.copy(damage.dir).normalize().multiplyScalar(force);
      _v.y += force * 0.24;
      this.push(body.rag, headBone, damage.point, _v, 0.24, damage.ragdollTorque);
    } else if ((what === 'hole' || (what === 'partial' && partial)) && body.rag) {
      const headBone = info.children[neck]![0] ?? neck;
      const snapForce = clamp((damage.force || 12) * 0.45, 3, 14);
      body.rag.applyImpulse(headBone, damage.point, _v.copy(damage.dir).normalize().multiplyScalar(snapForce));
    }
    if (!isMachine(char) && (what === 'hole' || partial) && body.rag?.muscle) {
      const m = body.rag.muscle;
      const side = fencingSideFromHit(preRagYaw, damage.dir, m.random());
      const seize = rollHeadshotSeize(partial ? 'partial' : 'hole', damage.type === 'melee', () => m.random(), side);
      if (seize) m.startSeize(seize);
    }
    if (!isStomp) audio.play('enemy_die', { position: at, volume: 0.5 });
  }

  private dislodgeVisor(char: CharacterInstance, damage: DamageInfo): void {
    if (damage.type === 'bullet' || damage.type === 'pellet') this.breaks.knockVisor(char, damage.dir);
  }

  strikeVisor(char: CharacterInstance, damage: DamageInfo): void {
    this.dislodgeVisor(char, damage);
    if (canStump(char)) this.faces.strikeVisor(char, damage);
  }

  knockPack(char: CharacterInstance, dir: THREE.Vector3): boolean {
    return this.breaks.knockPack(char, dir);
  }

  shedShotGear(char: CharacterInstance, dir: THREE.Vector3, lethal = true): void {
    if (WoundTuning.level > 0 && canStump(char)) this.clearHeadgear(char, dir, lethal && this.faces.hasSection(char));
  }

  /** Only a dead head that lost its support can throw a still-functional plate.
   * Let the registered plate own the debris, then remove the remaining props. */
  private clearHeadgear(char: CharacterInstance, dir: THREE.Vector3, lostSupport: boolean): void {
    const plates = this.owned.get(char)?.plates ?? this.charPlates.get(char) ?? EMPTY_PLATES;
    for (const p of plates) {
      if (p.bone !== HumanoidBone.head || p.hp <= 0 || !p.mesh.visible || p.mesh.parent !== char.bones[p.bone]) continue;
      if (!lostSupport) return;
      if (!p.blast?.(1.2, dir)) p.mesh.visible = false;
    }
    this.breaks.knockHeadgear(char, dir);
  }

  private readonly headVolley = new Map<CharacterInstance, number>();
  private headVolleyAt = -1;

  headPellets(char: CharacterInstance, damage: DamageInfo): number {
    if (damage.type !== 'pellet') return 0;
    const frame = this.ctx.time.frame ?? this.ctx.time.elapsed;
    if (this.headVolleyAt !== frame) {
      this.headVolleyAt = frame;
      this.headVolley.clear();
    }
    const n = (this.headVolley.get(char) ?? 0) + 1;
    this.headVolley.set(char, n);
    return n;
  }

  /** The middle of the head, a little above the head bone. */
  /**
   * Whether a cut along this plane takes the head off: across the neck (within 60 degrees of square to the line from the base
   * of the neck to the head), the head on one side, the base of the neck and the hips on the other. A cut lower down leaves
   * the head with the neck (a body cut in two), and one along a body lying flat runs down the neck, not across it.
   */
  private cutsHeadOff(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3): boolean {
    const info = rigInfo(char.rig);
    const neck = info.severBone.get('head');
    if (neck === undefined || char.severed.has('head')) return false;
    char.root.updateMatrixWorld(true);
    // The middle of the head, out along the neck (not straight up: the body may be lying down).
    const headBone = info.children[neck]![0] ?? neck;
    const base = _v5.setFromMatrixPosition(char.bones[neck]!.matrixWorld).clone();
    const skull = _v4.setFromMatrixPosition(char.bones[headBone]!.matrixWorld);
    const along = skull.clone().sub(base);
    if (along.lengthSq() < 1e-6) return false;
    along.normalize();
    const head = skull.addScaledVector(along, (char.rig.bones[headBone]!.hit?.radius ?? 0.1) * 0.8).clone();
    if (Math.abs(along.dot(normal)) < 0.5 * normal.length()) return false;
    const side = (p: THREE.Vector3) => _v4.copy(p).sub(point).dot(normal) > 0;
    const neckSide = side(base);
    return side(head) !== neckSide && side(_v5.setFromMatrixPosition(char.bones[0]!.matrixWorld)) === neckSide;
  }

  private headAt(char: CharacterInstance, neck: number): THREE.Vector3 {
    const info = rigInfo(char.rig);
    char.root.updateMatrixWorld(true);
    const headBone = info.children[neck]![0] ?? neck;
    const head = _v4.setFromMatrixPosition(char.bones[headBone]!.matrixWorld);
    head.y += (char.rig.bones[headBone]!.hit?.radius ?? 0.1) * 0.8;
    return head.clone();
  }

  /** Bound `ctx.render.materials.patch` for procedural stumps, cached once per GoreSystem. */
  private stumpPatchFn: StumpPatch | null = null;
  private stumpPatch(): StumpPatch | undefined {
    if (this.stumpPatchFn) return this.stumpPatchFn;
    const mats = this.ctx.render?.materials;
    if (!mats?.patch) return undefined;
    return (this.stumpPatchFn = <T extends THREE.MeshStandardMaterial>(m: T): T => mats.patch(m) ?? m);
  }

  private fitForChar(char: CharacterInstance) {
    return fitFor(char.archetype, char.rig.height / 1.85);
  }

  /**
   * Hides the neck and head on a full decapitation or head burst, replacing the baked neck cap with the generic
   * anatomical `neckhole` stump on flesh humanoids (`docs/notes/stumps.md`).
   */
  private hideNeck(char: CharacterInstance, neck: number): void {
    const def = char.rig.bones[neck]!;
    if (!canStump(char) || def.parent < 0) {
      char.hideLimb(neck);
      return;
    }
    char.hideLimb(neck, false);
    const mesh = buildStump('neckhole', this.fitForChar(char), this.stumpPatch());
    mesh.position.set(def.offset[0], def.offset[1], def.offset[2]);
    mesh.quaternion.identity();
    char.attachProp(def.parent, mesh, true);
  }

  /**
   * The Fallout burst: the head comes apart into the pieces it is made of, sized to it, and the neck is left a stump.
   * Works on a body gore already has, which loses the head's part of its ragdoll as a cut limb would. A round that
   * cavitates (gore/cavitation.ts) first balloons the head for `CavitationTuning.headBeat` of world time, its skin torn
   * open on the shooter's side (`tearHead`), and the burst comes at the swell's peak (`burstHeadNow` from `update`); the burst's sounds are on the hit frame either way.
   */
  private burstHead(char: CharacterInstance, neck: number, damage: DamageInfo): void {
    if (this.headGoing(char)) return;
    const at = this.headAt(char, neck);
    if (damage.source !== 'stomp' && damage.source !== 'execute_stomp') {
      this.ctx.audio.play('head_burst', { position: at, volume: 1, pitchJitter: 0.08 });
      if (Math.random() < 0.7) {
        this.ctx.audio.play('skull_fragments', { position: at, volume: 0.85, pitchJitter: 0.1, delay: 0.04 });
      }
    }
    if (this.swellHead(char, neck, damage, at)) return;
    this.burstHeadNow(char, neck, damage.dir, headImpact(damage));
  }

  /** Heads swelling to burst: each bursts at `at` on the world clock (`update`). */
  private readonly headsGoing: { char: CharacterInstance; neck: number; at: number; dir: THREE.Vector3; impact?: HeadImpact }[] = [];
  private readonly headSwellOut: HeadSwell = { height: 0, width: 0, girth: 0, reach: 0 };

  /** Whether this body's head is swelling to burst: it counts as gone to any later round, and bursts once. */
  headGoing(char: CharacterInstance): boolean {
    for (const h of this.headsGoing) if (h.char === char) return true;
    return false;
  }

  /**
   * Starts a head's cavity swell ahead of its burst, whatever burst it (a round, a pellet volley, melee, a blast, a stomp),
   * if the head can show it (a near flesh body that takes pulses, no fitted plate struck). False: burst it now.
   */
  private swellHead(char: CharacterInstance, neck: number, damage: DamageInfo, at: THREE.Vector3): boolean {
    if (!char.cavitate || isMachine(char) || this.headsGoing.length >= MAX_HEADS_GOING) return false;
    // Not under a fitted plate, which stays on and rigid. A worn helmet is thrown off on the hit frame (enemies/damage.ts
    // `throwHelmet`, before the kill reaches here), so the head swells bare.
    if (damage.surface && damage.surface.part >= 0) {
      const plate = this.charPlates.get(char)?.[damage.surface.part];
      if (!plate || (plate.hp > 0 && plate.mesh.visible && plate.mesh.parent === char.bones[plate.bone])) return false;
    }
    const info = rigInfo(char.rig);
    const headBone = info.children[neck]![0] ?? neck;
    const r = char.rig.bones[headBone]!.hit?.radius ?? 0.1;
    const swell = headBurstSwell(headBurstCavity(damage.type, damage.source, damage.load), (char.rig.height / 1.85) ** 0.7, r, this.headSwellOut);
    if (!swell) return false;
    // In through the near side of the skull along the hit's line, so the balloon is round the head's middle.
    const dir = this.headBurstDir(damage, at, _v2);
    _v3.copy(at).addScaledVector(dir, -r);
    if (!char.cavitate(headBone, _v3, dir, undefined, swell.height, swell.width, swell.reach, swell.girth, 'body', CavitationTuning.headSlow)) return false;
    // The skin tears open on the side the hit came from, its rim racing out as the head swells (the owner, 2026-12-03).
    char.tearHead?.(headBone, _v3, r);
    this.headsGoing.push({ char, neck, at: this.ctx.time.elapsed + CavitationTuning.headBeat, dir: dir.clone(), impact: headImpact(damage) });
    return true;
  }

  /**
   * Which way a head burst's hit went through the head (`swellHead`): the hit's own direction (a blast's is from its
   * centre to the body); with none, from where it came (`from`) to the head; else the local view's forward.
   */
  private headBurstDir(damage: DamageInfo, head: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const d = damage.dir;
    if (d && Number.isFinite(d.x + d.y + d.z) && d.lengthSq() > 1e-6) return out.copy(d).normalize();
    if (damage.from) {
      out.subVectors(head, damage.from);
      if (out.lengthSq() > 1e-6) return out.normalize();
    }
    const cam = this.ctx.render?.camera;
    if (cam) {
      cam.getWorldDirection(out);
      if (out.lengthSq() > 1e-6) return out;
    }
    return out.set(0, 0, -1);
  }

  /** Heads whose beat is over burst; one whose body went away meanwhile (gibbed, cleared, given back) is dropped. */
  private burstHeadsDue(now: number): void {
    for (let i = this.headsGoing.length - 1; i >= 0; i--) {
      const h = this.headsGoing[i]!;
      if (now < h.at) continue;
      this.headsGoing.splice(i, 1);
      const body = this.owned.get(h.char);
      if (body && reclaimed(body)) continue;
      if (!h.char.root.parent || h.char.severed.has('head')) continue;
      this.burstHeadNow(h.char, h.neck, h.dir, h.impact);
    }
  }

  /** Bursts a head swelling to burst at once (its body is about to be cut up): the burst still comes, only early. */
  private burstHeadEarly(char: CharacterInstance): void {
    for (let i = this.headsGoing.length - 1; i >= 0; i--) {
      const h = this.headsGoing[i]!;
      if (h.char !== char) continue;
      this.headsGoing.splice(i, 1);
      if (!char.severed.has('head')) this.burstHeadNow(char, h.neck, h.dir, h.impact);
    }
  }

  /** Forgets a head swelling to burst: its body is going another way (gibbed, vaporized, given back). */
  private dropHeadGoing(char: CharacterInstance): void {
    for (let i = this.headsGoing.length - 1; i >= 0; i--) if (this.headsGoing[i]!.char === char) this.headsGoing.splice(i, 1);
  }

  /** The burst itself: pieces, blood, the stump, and the head's part of the ragdoll cut away. */
  private burstHeadNow(char: CharacterInstance, neck: number, dir: THREE.Vector3, impact?: HeadImpact): void {
    const { fx } = this.ctx;
    const info = rigInfo(char.rig);
    const headBone = info.children[neck]![0] ?? neck;
    const at = this.headAt(char, neck);
    const r = char.rig.bones[headBone]!.hit?.radius ?? 0.1;
    const body = this.owned.get(char);
    markSubtree(info, neck, _mask);
    this.stopCutSources(char, _mask);
    if (body?.rag) {
      this.wake(body);
      this.clearBodyStakes(body, _mask);
      body.rag.cut(_mask);
      for (let i = 0; i < info.count; i++) if (_mask[i] === 1) body.skip[i] = 1;
    }
    fx.headBurst(at, dir);
    this.gush(at, _v.copy(dir).multiplyScalar(0.9).addScaledVector(_up, 0.6).normalize(), 1, 10, 5.2, 0.027, 0.75, 1.1, 0.05);
    // Follow the moving skull through the swell, even during a tumble.
    (impact ? char.bones[headBone]! : char.root).getWorldQuaternion(_q);
    // The hit radius sits inside the skin, and a helmet bigger still: the pieces are a little over it.
    this.chunks.burstHead(at, _q, r * 1.15, dir, impact, char.organsGone);
    for (let i = 0; i < 3; i++) {
      if (impact && impact !== 'buck') scatter(dir, 8, 2.6, 3.5, _v);
      else scatter(dir, 4, 4, 7, _v);
      this.chunks.spawn('meat', at.x, at.y, at.z, _v.x, _v.y, _v.z, rand(0.03, 0.05));
    }
    this.hideNeck(char, neck);
    this.startStump(char, neck, 1.7);
    fx.bloodMist(at, 0.3, 'headburst');
    // One fan past the body and a sheet on the wall behind stand for most of what was nine separate stains.
    this.blood.fan(at, dir, 1.5);
    this.blood.splatterAlong(at, dir, 5, 8, 0.6);
    if (impact) this.blood.spray(at, dir, 10, 11, impact === 'buck' ? 0.78 : 0.25, 0.12);
    else this.blood.spray(at, _up, 10, 11, 0.32, 0.12);
  }

  /** Keep fitted ballistic breaks on the original head (null kind).
   * Other partials fold away the head and neck skin and mount a generic
   * stump on the head bone until severing or pool reset. */
  private partialHead(char: CharacterInstance, neck: number, damage: DamageInfo): PartialStumpKind | null {
    // Through a helmet: the break is where the round met his head, not where it met the steel.
    if (damage.surface && damage.surface.part >= 0 && (damage.type === 'bullet' || damage.type === 'pellet')) {
      const skin = underPlate(char.mesh, char.rig, null, damage);
      if (skin?.region === 'head') damage = onSkin(damage, skin);
    }
    const { fx } = this.ctx;
    const info = rigInfo(char.rig);
    const headBone = info.children[neck]![0] ?? neck;
    const r = char.rig.bones[headBone]!.hit?.radius ?? 0.1;
    const at = damage.point;
    const head = char.bones[headBone]!;
    head.updateWorldMatrix(true, false);
    head.getWorldQuaternion(_q).invert();
    const along = _v.copy(damage.dir).applyQuaternion(_q);
    const localY = head.worldToLocal(_v2.copy(at)).y;
    const impact = breakShape(damage);
    if (!damage.source.startsWith('execute_')) {
      // What was in the broken half: some with the shot, some back out of the hole, and the rest runs down the face.
      this.gush(at, _v3.copy(damage.dir).addScaledVector(_up, 0.35).normalize(), 1, impact === 'buck' ? 9 : 7, 5.4, 0.022, 0.7, 0.9, 0.04);
      this.gush(at, _v3.copy(damage.dir).multiplyScalar(-0.7).addScaledVector(_up, 0.5).normalize(), 1, 4, 2.6, 0.022, 0.8, 0.6, 0.03);
      this.spills.open(head, char.root, at, _v3.copy(damage.dir).negate(), 0.045, 0.6, 3);
    }
    if (impact && this.faces.breakOnKill(char, damage, impact, this.owned.get(char)?.down === null)) {
      // The fitted section throws its own shell and tissue on the next
      // update. A second stock burst would obscure the surviving face.
      if (DevFlags.boneShards) fx.boneFlecks?.(at, damage.dir, impact === 'buck' ? 13 : 8);
      this.blood.splatterAlong(at, damage.dir, 4, 8, impact === 'buck' ? 0.68 : 0.26);
      this.ctx.audio.play('skull_fragments', { position: at, volume: 0.87, pitchJitter: 0.1 });
      this.ctx.audio.play('blood_squish', { position: at, volume: 0.76, pitchJitter: 0.1, delay: 0.04 });
      char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.3));
      return null;
    }
    const fit = this.fitForChar(char);
    const already = char.hasStandIn?.(headBone) === true;
    const { kind, mirror } = choosePartialStump(along, localY, fit.head[1] * fit.scale, damage, already);
    const mesh = buildStump(kind, fit, this.stumpPatch());
    if (mirror) mesh.scale.x = -mesh.scale.x;
    // Fold the body's own neck away so it cannot poke through low partial cuts (jaw, shell, spike).
    char.fold?.(neck);
    const stood = char.standIn?.(headBone, mesh, already) ?? false;
    if (stood || char.hasStandIn?.(headBone)) {
      const owned = this.owned.get(char);
      if (owned?.rag?.active) owned.rag.lockStandIn(headBone);
    }
    // Drive fragments through the far side. Pellets fan the same five pieces
    // apart. Keep the smaller backspurt on the entry side of the wound.
    const buck = impact === 'buck';
    _v3.copy(damage.dir).multiplyScalar(impact ? 1 : -0.6).addScaledVector(_up, impact ? 0.24 : 1).normalize();
    for (const [pieceKind, size] of PARTIAL_PIECES) {
      if (impact) scatter(_v3, buck ? 4.6 : 6.8, buck ? 4.1 : 1.8, buck ? 4.2 : 2.4, _v);
      else scatter(_v3, 2.5, 2, 3, _v);
      randomUnit(_v2);
      _q.setFromUnitVectors(_up, _v2);
      this.chunks.spawn(pieceKind, at.x, at.y, at.z, _v.x, _v.y, _v.z, r * size, _q, 14);
    }
    if (impact) {
      if (DevFlags.boneShards) fx.boneFlecks?.(at, _v3, buck ? 13 : 8);
      this.blood.splatterAlong(at, _v3, buck ? 5 : 3, 8, buck ? 0.68 : 0.26);
      _v3.copy(damage.dir).multiplyScalar(-0.6).add(_up).normalize();
    }
    fx.bloodHit(at, _v3, 1.4);
    fx.bloodPuff?.(at, damage.dir, 0.9, 1.55, 'headburst');
    fx.bloodMist(at, 0.38, 'headburst');
    this.ctx.audio.play('head_burst', { position: at, volume: 0.82, pitch: 1.06, pitchJitter: 0.08 });
    if (Math.random() < 0.55) {
      this.ctx.audio.play('skull_fragments', { position: at, volume: 0.72, pitchJitter: 0.1, delay: 0.04 });
    }
    this.ctx.audio.play('blood_spray_short', { position: at, volume: 0.9, pitchJitter: 0.08 });
    this.ctx.audio.play('blood_squish', { position: at, volume: 0.8, pitchJitter: 0.1, delay: 0.04 });
    // What is left of the head pumps out of the wound, up and back the way the round came.
    head.updateWorldMatrix(true, false);
    head.getWorldQuaternion(_q2).invert();
    this.spurts.start(head, head.worldToLocal(_v4.copy(at)), _v5.copy(_v3).applyQuaternion(_q2), char.root, 3, 0.85);
    if (!this.fire.sooted(char) && !damage.vaporize) {
      this.surfaceBlood.bleedWound(char, { bone: headBone, point: at, normal: _v3, tier: 3, zone: 'partialHead', duration: 16, withSpurt: false });
    }
    this.bleed(char, at, damage.dir, 7, 6, 0.5);
    this.blood.spray(at, _v3, 8, 6, 0.4, 0.1);
    char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.3));
    return kind;
  }

  /** Registers the `stumps/head.ts` eyeball gib once on ChunkField so popped eyes fly and bounce under Rapier. */
  private ensureEyeballGib(): void {
    const asset = eyeballGibAsset();
    this.chunks.register('part:eyeball', asset.geometry, asset.material, asset.half, 24);
  }

  /**
   * Execution `faceDent` punch: knocks off headgear/visors, swaps in the prebuilt caved-in face head with its
   * separate swinging right eye, pops the left eye out whole as a physics gib toward the player, bursts sprays/mist
   * toward the camera, and starts continuous surface bleeding down his face, chin, and front.
   */
  dentFace(
    char: CharacterInstance, dir: THREE.Vector3, also?: readonly THREE.Object3D[],
  ): { head: THREE.Mesh; danglingEye: THREE.Mesh; eyeGibs: number } | null {
    if (isMachine(char) || char.severed.has('head')) return null;
    const info = rigInfo(char.rig);
    const neck = HumanoidBone.neck;
    const headBone = info.children[neck]?.[0] ?? neck;
    const head = char.bones[headBone];
    if (!head) return null;
    const { fx } = this.ctx;
    char.root.updateMatrixWorld(true);
    this.breaks.knockHeadgear(char, dir, also);

    const fit = this.fitForChar(char);
    const already = char.hasStandIn?.(headBone) === true;
    const { head: mesh, danglingEye } = buildFaceDent(fit, this.stumpPatch(), char);
    char.fold?.(neck);
    char.standIn?.(headBone, mesh, already);
    const owned = this.owned.get(char);
    if (owned?.rag?.active) owned.rag.lockStandIn(headBone);

    // Popped left eye (+X): free physics gib using the `eyeball` model from `stumps/head.ts`, thrown toward the player to bounce on the floor.
    this.ensureEyeballGib();
    head.updateWorldMatrix(true, false);
    const eyeWorld = leftEyeSocket(fit, _v).multiplyScalar(fit.scale).applyMatrix4(head.matrixWorld);
    const toward = _v2.copy(dir).negate().normalize();
    // Forward toward the player, angled slightly down and across so it visibly clears the fist and bounces on the floor.
    _v3.copy(toward).multiplyScalar(2.35);
    _v3.y -= 0.55;
    _v3.x += (toward.z >= 0 ? 1 : -1) * 0.25;
    head.getWorldQuaternion(_q);
    this.chunks.spawn('part:eyeball', eyeWorld.x, eyeWorld.y, eyeWorld.z, _v3.x, _v3.y, _v3.z, fit.scale, _q, 18);

    // Three sprays toward the camera and a short puff past the glove.
    const faceAt = _v4.set(0, 0.09 * fit.scale, 0.08 * fit.scale).applyMatrix4(head.matrixWorld);
    fx.bloodHit(faceAt, toward, 1.55);
    fx.bloodSpray?.(faceAt, toward, 1.25);
    _v5.copy(toward).addScaledVector(_up, 0.28).normalize();
    fx.bloodSpray?.(faceAt, _v5, 0.95);
    _v5.copy(toward).addScaledVector(_up, -0.22).normalize();
    fx.bloodSpray?.(faceAt, _v5, 0.9);
    fx.bloodPunch?.(faceAt, toward, true);
    fx.boneFlecks?.(faceAt, toward, 9);
    this.blood.spray(faceAt, toward, 10, 4.2, 0.5, 0.12);
    this.blood.stainBelow(faceAt, 0.75);

    // Continuous Overgrowth-style pouring down his face, chin, and front without stopping.
    if (!this.fire.sooted(char)) {
      this.surfaceBlood.bleedWound(char, {
        bone: headBone, point: faceAt, normal: toward, tier: 2, zone: 'faceDent', duration: 24, soak: 0.92, soakMost: 1, withSpurt: false,
      });
      const chest = char.bones[HumanoidBone.chest];
      if (chest) {
        const frontAt = _v5.set(0, 0.08 * fit.scale, 0.12 * fit.scale).applyMatrix4(chest.matrixWorld);
        this.surfaceBlood.bleedWound(char, {
          bone: HumanoidBone.chest, point: frontAt, normal: toward, tier: 2, zone: 'faceDentFront', duration: 24, soak: 0.88, soakMost: 1, withSpurt: false,
        });
      }
    }
    this.bleed(char, faceAt, toward, 8, 5, 0.45);
    char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.55));
    return { head: mesh, danglingEye, eyeGibs: 1 };
  }

  /**
   * Execution `faceDent` knee impact: explodes the head into the custom `kneeStump` (lower jaw + back/base of skull +
   * brain + tongue), launches skull/brain chunks and both eye pieces up and back away from the knee, and pours blood
   * continuously from the stump.
   */
  kneeBurstHead(char: CharacterInstance, dir: THREE.Vector3, danglingEye?: THREE.Object3D | null): boolean {
    if (isMachine(char) || char.severed.has('head')) return false;
    const info = rigInfo(char.rig);
    const neck = HumanoidBone.neck;
    const headBone = info.children[neck]?.[0] ?? neck;
    const head = char.bones[headBone];
    if (!head) return false;
    const { fx } = this.ctx;
    char.root.updateMatrixWorld(true);
    head.updateWorldMatrix(true, false);

    const fit = this.fitForChar(char);
    const r = char.rig.bones[headBone]?.hit?.radius ?? 0.1;
    const at = _v4.set(0, 0.1 * fit.scale, 0.02 * fit.scale).applyMatrix4(head.matrixWorld);
    const eyePos = _v5.copy(at);
    if (danglingEye) {
      danglingEye.updateWorldMatrix(true, false);
      eyePos.setFromMatrixPosition(danglingEye.matrixWorld);
      danglingEye.removeFromParent();
    }

    // Mount the custom kneeStump on the head bone and lock it to the ragdoll if active.
    const stump = buildKneeStump(fit, this.stumpPatch());
    char.fold?.(neck);
    char.standIn?.(headBone, stump, true);
    const owned = this.owned.get(char);
    if (owned?.rag?.active) owned.rag.lockStandIn(headBone);

    // Direction away from the knee: up and back over the victim's shoulders.
    const upBack = _v3.copy(dir).normalize();
    if (upBack.y < 0.45) {
      upBack.y = 0.62;
      upBack.normalize();
    }

    // Launch both eye pieces + skull and brain chunks up and back away from the knee.
    this.ensureEyeballGib();
    for (let i = 0; i < 2; i++) {
      const origin = i === 0 ? eyePos : at;
      scatter(upBack, 3.6, 2.2, 4.2, _v);
      randomUnit(_v2);
      _q.setFromUnitVectors(_up, _v2);
      this.chunks.spawn('part:eyeball', origin.x, origin.y, origin.z, _v.x, _v.y, _v.z, fit.scale, _q, 20);
    }
    const burstPieces: readonly (readonly ['cranium' | 'brain' | 'meat', number])[] = [
      ['cranium', 1.05], ['cranium', 0.92], ['cranium', 0.85], ['cranium', 0.78],
      ['brain', 1.0], ['brain', 0.88], ['brain', 0.76],
      ['meat', 0.44], ['meat', 0.38], ['meat', 0.34], ['meat', 0.3],
    ];
    for (const [kind, size] of burstPieces) {
      scatter(upBack, 4.2, 2.6, 5.4, _v);
      randomUnit(_v2);
      _q.setFromUnitVectors(_up, _v2);
      this.chunks.spawn(kind, at.x, at.y, at.z, _v.x, _v.y, _v.z, r * size, _q, 16);
    }

    // The burst goes outward, not up in a cloud: strands of blood thrown in every direction (leaning up and away from the
    // knee), one hit's small puff, a little mist that is gone at once, bone flecks, and the floor and wall behind him
    // painted. So the pieces are seen flying off and the middle clears: the stump is there to be seen the moment after.
    // (It was `fx.headBurst` under a second mist, a spray fan and a hit two and a half times the size: a red cloud half a
    // metre across that hung where his head had been, between the eye and the stump, for a third of a second.)
    fx.bloodSpray?.(at, upBack, 1, true);
    fx.bloodHit(at, upBack, 1.0);
    fx.bloodMist(at, 0.2, 'headburst');
    fx.boneFlecks?.(at, upBack, 16);
    this.blood.fan(at, upBack, 1.8);
    this.blood.splatterAlong(at, upBack, 6, 8, 0.65);
    this.blood.spray(at, upBack, 14, 7.5, 0.55, 0.13);

    // Arterial stump spurt + continuous surfaceBlood pour from the open cranial stump.
    head.getWorldQuaternion(_q2).invert();
    this.spurts.start(head, head.worldToLocal(_v.copy(at)), _v2.copy(upBack).applyQuaternion(_q2), char.root, 3.2, 0.95);
    if (!this.fire.sooted(char)) {
      this.surfaceBlood.bleedWound(char, {
        bone: headBone, point: at, normal: upBack, tier: 3, zone: 'kneeStump', duration: 22, soak: 1, soakMost: 1, withSpurt: false,
      });
    }
    this.bleed(char, at, upBack, 10, 6.5, 0.55);
    char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.85));
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Gibs
  // -------------------------------------------------------------------------------------------

  gib(char: CharacterInstance, center: THREE.Vector3, force: number, damage?: DamageInfo): void {
    if (this.pastes.has(char)) return;
    // A head swelling to burst goes with the rest of him.
    this.dropHeadGoing(char);
    if (!DevFlags.gibbing) {
      this.ragdoll(char);
      return;
    }
    const body = this.owned.get(char);
    if (body?.sinking !== undefined && body.sinking >= 0) return;
    if ((damage?.type === 'bullet' || damage?.type === 'pellet') && WoundTuning.level > 0 && !isMachine(char) && !this.fire.sooted(char)) {
      const paste = this.pastes.start(char, center, force, damage, this.ctx.time);
      if (paste) {
        // The host sends the kill this frame. Reserve its seeded variant now,
        // but charge the debris budget on the frame the pieces actually leave.
        damage.torso = paste.damage.torso = planGib(damage, force, false).mode;
        this.wounds.forgetPellets(char);
        if (body) this.dropBody(body);
        return;
      }
    }
    this.gibNow(char, center, force, damage);
  }

  private gibNow(char: CharacterInstance, center: THREE.Vector3, force: number, damage?: DamageInfo): void {
    const body = this.owned.get(char);
    const info = rigInfo(char.rig);
    const { fx, audio } = this.ctx;
    const push = force > 0 ? force : DEFAULT_FORCE.explosive;
    const machine = isMachine(char);
    char.root.updateMatrixWorld(true);
    const hips = _gibHips.setFromMatrixPosition(char.bones[0]!.matrixWorld);
    const chestBone = info.children[0]!.length > 0 ? this.firstBody(info) : 0;
    const chest = _gibChest.setFromMatrixPosition(char.bones[chestBone]!.matrixWorld);
    const away = _v.copy(chest).sub(center);
    if (away.lengthSq() < 1e-4) randomUnit(away);
    away.normalize();
    away.y = Math.max(away.y, 0.25);
    away.normalize();
    this.flaps.part(char, center, 5.5);
    const blastDir = _gibBlastDir.copy(away);
    // The way the blast went, along the floor: the kill's own direction (a blast's runs from its centre through the
    // body, a round's along its shot). `center` is the body's own middle on most calls, and says nothing of it.
    const flat = this.gibFlat.copy(damage ? damage.dir : away).setY(0);
    if (flat.lengthSq() < 0.01) randomUnit(flat).setY(0);
    flat.normalize();
    this.gibMid.copy(hips).lerp(chest, 0.5);
    this.gibPower = clamp(Math.sqrt(push / GibThrow.force), GibThrow.power[0], GibThrow.power[1]) * DevFlags.force;
    // A kill that throws its burst one way (gibCone.ts): the knife-hand execution's kick.
    const cone = this.gibCone = thrownOut() && !machine ? gibConeOf(damage?.source) : null;
    if (cone) resetConeLog();
    if (thrownOut()) blastDir.set(flat.x, cone ? cone.rise : 0.6, flat.z).normalize();

    // Speed comes from impulse over a body's mass, with a floor so a gib never looks like a stumble.
    const t = GoreTuning;
    const launch = clamp(push / t.gibForcePerSpeed, t.gibSpeedMin, t.gibSpeedMax) * DevFlags.force;
    const killing = damage;
    _gibDmgPoint.copy(chest);
    _gibDmgDir.copy(blastDir);
    damage = _gibDamage;
    if (body?.rag?.active) body.rag.writeSeeds(_seeds);
    else if (body?.rag) fillVelocity(info.count, null, _seeds);
    else measureAnimVelocity(char, char.anim, null, _seeds);
    const seeds = _seeds.slice();

    // Every limb leaves whole, or in two at its lower joint when there is room for the extra piece. It used to be the lower
    // part alone a third of the time, and the upper arm or the thigh it left behind was nowhere: on a Trooper up to 40 of
    // his 83 litres of limb (the volume audit, docs/notes/gore.md).
    // A burnt body bursts into burnt pieces, and one burnt past the soot line into dry ones: no red comes out of it.
    const burn = this.burnOf(char);
    const dry = burn >= FireTuning.sootFrom;
    let liveLimbs = 0;
    for (const l of this.limbs) if (l.rag.active) liveLimbs++;
    let spare = clamp(t.maxLiveLimbs - liveLimbs - GIB_REGIONS.length, 0, 2);
    // A machine's limbs are not a man's: a skitter's middle legs hang on what a man would call his forearms, and were
    // thrown only when the dice split an "arm" in two (a third of the time), and deleted with the body otherwise: 12 of
    // its 44 litres of leg (the volume audit, every archetype). Every limb a machine has leaves it.
    const throwLimb = (bone: number): void => {
      markSevered(info, char.severed, _skip);
      if (_skip[bone] === 1 || body?.skip[bone] === 1) return;
      const piece = this.takePiece(char, bone);
      markSubtree(info, bone, _mask);
      // What has already gone from under it (its own lower part, a moment ago) is not in this piece.
      for (let i = 0; i < info.count; i++) if (_skip[i] === 1 || body?.skip[i] === 1) _mask[i] = 0;
      // Thrown by the gib, not killed in the air, whatever its seed: it takes the dial, and `fling` holds the throw.
      const limb = this.addLimb(char, piece, bone, _mask, seeds, false, dry);
      char.hideLimb(bone);
      this.fire.split(char, piece, _mask);
      const p = limb.rag.center;
      // A limb falls on the tempo dial and lands as far as it would at full gravity. Chunks keep world gravity and `launch`.
      const fling = launch * limb.rag.throwScale;
      if (thrownOut()) this.throwOf('limb', p, _v2).multiplyScalar(limb.rag.throwScale);
      else {
        _v2.copy(p).sub(center);
        if (_v2.lengthSq() < 1e-4) randomUnit(_v2);
        _v2.normalize().multiplyScalar(fling * rand(0.65, 1.15));
        _v2.y += fling * rand(0.25, 0.6);
      }
      for (const part of limb.rag.parts) {
        part.body.setLinvel(_v2, true);
        randomUnit(_v3).multiplyScalar(cone ? rand(cone.spin[0], cone.spin[1]) : rand(8, 18));
        part.body.setAngvel(_v3, true);
      }
      limb.rag.muscle?.kick(_v2, 1);
    };
    if (machine) {
      // By bone, not by region: two of a machine's limbs may hang on what the rig calls one region.
      for (let bone = 1; bone < info.count; bone++) if (char.rig.bones[bone]!.severable) throwLimb(bone);
    } else {
      for (const region of GIB_REGIONS) {
        const lower = GIB_LOWER[region];
        const inTwo = !cone && lower !== undefined && spare > 0 && Math.random() < 0.35;
        if (inTwo) spare--;
        for (const use of inTwo ? [lower, region] : [region]) {
          const bone = info.severBone.get(use);
          if (bone !== undefined) throwLimb(bone);
        }
      }
    }
    if (machine) {
      // Its limbs have left it: what is left is the hull, and that breaks into its own pieces.
      const thrown = this.breakHull(char, hips, blastDir, launch);
      this.scrapBurst(chest, blastDir, launch, thrown > 0 ? 7 : 12);
    } else {
      // Past `fullPerFrame` gibs this frame, the smallest version: the trunk's pieces are still there, little else is.
      const frame = this.ctx.time.frame ?? this.ctx.time.elapsed;
      if (this.gibFrame !== frame) {
        this.gibFrame = frame;
        this.gibsThisFrame = 0;
      }
      const full = this.gibsThisFrame++ < TorsoTuning.fullPerFrame;
      // Thrown one way, the trunk always cracks: a waist tear would leave two halves, not a burst.
      if (cone && killing && killing.torso === undefined) killing.torso = 'crack';
      const plan = planGib(killing ?? damage, push, full);
      // Told, so a co-op guest replaying this kill breaks the trunk the same way.
      if (killing) killing.torso = plan.mode;
      // A pair of legs has no chest to throw a ribcage or a lung out of.
      if (char.severed.has('abdomen')) {
        plan.ribs = [];
        plan.organs = plan.organs.filter(o => o === 'liver' || o === 'stomach').slice(0, 1);
      }
      // Nothing out of this trunk starts under the floor it stood or lay on.
      const floor = this.floorUnder(hips);
      this.chunks.floor = floor;
      // A burnt body breaks into burnt pieces.
      this.chunks.char = burn;
      // Cooked guts do not string out: a burnt body throws none.
      if (dry) plan.ropes = 0;
      const broke = this.breakTrunk(char, plan, chest, blastDir, launch, floor, burn);
      this.spill(char, plan, chest, hips, blastDir, launch, floor);
      this.fleshBurst(chest, hips, blastDir, launch, push, broke ? (full ? 6 : 3) : 13, dry);
      this.chunks.floor = -Infinity;
      this.chunks.char = 0;
    }

    // Guts already out of him (a belly opened before this) are thrown clear with the rest, not taken with the body.
    if (!machine) this.ropes.drop(char.root, _v2.copy(blastDir).multiplyScalar(5 * this.gibPower).setY(6));
    // Its limbs and the pieces of its trunk have its fire now.
    this.retireEffects(char);
    if (body) this.dropBody(body);
    char.release();
    this.enforceBudget();
    this.gibCone = null;
  }

  /** The gib being thrown: the blast's heading along the floor, the trunk's middle, and how hard (`GibThrow`). */
  private readonly gibFlat = new THREE.Vector3(1, 0, 0);
  private readonly gibMid = new THREE.Vector3();
  private gibPower = 1;
  /** Set while a kill that throws one way is being burst (gibCone.ts); null for every other gib. */
  private gibCone: GibCone | null = null;

  /**
   * The velocity one piece of the body being burst leaves at (`GibThrow`), into `out`: along the floor it heads out from
   * the trunk's middle and on with the blast, turned by up to `fan` either way, and it goes up hard.
   */
  private throwOf(kind: ThrowClass, at: THREE.Vector3, out: THREE.Vector3, rnd: () => number = Math.random, fan = GibThrow.fan): THREE.Vector3 {
    if (this.gibCone) return coneThrow(this.gibCone, kind, at, this.gibMid, this.gibFlat, rnd, out);
    const t = GibThrow;
    const [across, up] = t[kind];
    const flat = this.gibFlat;
    // Straight out from the trunk's middle. A piece at the middle has no such way and takes the blast's.
    let rx = at.x - this.gibMid.x;
    let rz = at.z - this.gibMid.z;
    const reach = Math.hypot(rx, rz);
    if (reach > 0.02) {
      rx /= reach;
      rz /= reach;
    } else {
      rx = flat.x;
      rz = flat.z;
    }
    const x = flat.x * t.along + rx * (1 - t.along);
    const z = flat.z * t.along + rz * (1 - t.along);
    const l = Math.hypot(x, z) || 1;
    const turn = (rnd() * 2 - 1) * fan;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const speed = (across[0] + (across[1] - across[0]) * rnd()) * this.gibPower;
    return out.set(((x * c - z * s) / l) * speed, (up[0] + (up[1] - up[0]) * rnd()) * Math.sqrt(this.gibPower), ((x * s + z * c) / l) * speed);
  }

  warmNuke(): void {
    if (DevFlags.nukeBodies && this.ctx.render?.scene?.isScene === true) this.nuclear ??= new NukeBodies(this.ctx);
  }

  /** Prepare the cast before play. Even a single limb or body kit can take longer than a frame. */
  async warm(paint?: () => Promise<void>): Promise<void> {
    this.warmNuke();
    this.spurts.warm();
    if (this.ctx.game?.state === 'boot') this.chunks.warmSection();
    const cast = this.ctx.campaign?.warmup?.characters;
    if (cast) this.surfaceBlood.gear.warm();
    if (DevFlags.tornStumps) {
      if (paint) {
        for (const joint of LIMB_JOINTS) {
          warmLimbStumpsForJoint(joint);
          await paint();
        }
      } else warmLimbStumps();
    }
    this.whip.warm();
    const library = this.ctx.characters;
    if (!library?.archetypes) return;
    let warmed = false;
    let warmedMachine = false;
    for (const id of cast ?? library.archetypes()) {
      if (this.kits.has(id)) continue;
      const kind = this.warmArchetype(id, !warmed, !warmedMachine);
      if (kind === 'flesh') warmed = true;
      else if (kind === 'machine') warmedMachine = true;
      await paint?.();
    }
  }

  /**
   * One man shot open under the floor for a single frame at load. Everything an open body is drawn with (the cut skin, what
   * is under it, its solid edges, what hangs from them, and the shadow of it all) is compiled then and not on the first hit.
   */
  private warmWound(library: NonNullable<Ctx['characters']>, id: string): void {
    const scene = this.ctx.render?.scene;
    if (!scene || !this.ctx.render.camera || this.ctx.game?.state !== 'boot') return;
    const hurt = library.spawn(id), host = hurt as unknown as FlapHost;
    hurt.root.position.set(0, -500, 0);
    scene.add(hurt.root);
    hurt.root.updateMatrixWorld(true);
    const bone = hurt.bones[CHEST]!, at = new THREE.Vector3(0.03, 0.1, 0.13).applyMatrix4(bone.matrixWorld);
    hurt.wound({ kind: WoundKind.crater, bone: CHEST, point: at, dir: new THREE.Vector3(0, 0, -1), radius: 0.1, depth: 0.09, ragged: 1 });
    if (host.flesh) finishFlesh(host as FleshOwner);
    this.flaps.warm(host);
    hurt.root.traverse(o => { o.frustumCulled = false; });
    const mesh = host.flesh?.mesh, last = mesh ?? hurt.mesh;
    if (!last) { hurt.release(); return; }
    last.onAfterRender = () => {
      last.onAfterRender = () => {};
      queueMicrotask(() => {
        this.flaps.clear();
        hurt.root.traverse(o => { o.frustumCulled = true; });
        hurt.release();
      });
    };
  }

  private warmArchetype(id: string, warmFleshShader: boolean, warmMachineShader: boolean): 'flesh' | 'machine' | 'other' {
    if (this.kits.has(id)) return 'other';
    const library = this.ctx.characters;
    if (!library) return 'other';
    let char: CharacterInstance;
    try {
      char = library.spawn(id);
    } catch {
      return 'other';
    }
    const flesh = canCrawl(char);
    let kind: 'flesh' | 'machine' | 'other' = 'other';
    let kit: TorsoKit | null = null;
    if (flesh) {
      kind = 'flesh';
      if (this.ctx.game?.state === 'boot') this.sliced.warmCut(char, warmFleshShader);
      kit = this.kitFor(char);
      if (canStump(char)) {
        const fit = this.fitForChar(char);
        const patch = this.stumpPatch();
        for (const stumpKind of STUMP_KINDS) {
          stumpGeometry(stumpKind, fit);
          stumpFarGeometry(stumpKind, fit);
        }
        stumpMaterial({ neck: fit.neckColor, head: fit.headColor, look: fit.look }, patch);
        // The head chop's insides move, with their own shader (headCanyon.ts): linked here, not as the first head splits.
        if (warmFleshShader) this.canyon.warm(fit);
        // 30 ms of sculpting that the handshake execution would otherwise pay as it starts.
        if (warmFleshShader) buildSideCrush(fit, patch);
        if (warmFleshShader && this.ctx.render?.scene) {
          // Compile the stump shader program at load so the first headshot never stalls on shader compilation.
          const dummy = buildStump('neckhole', fit, patch);
          dummy.position.y = -500;
          dummy.frustumCulled = false;
          dummy.onAfterRender = () => {
            dummy.onAfterRender = () => {};
            queueMicrotask(() => dummy.removeFromParent());
          };
          this.ctx.render.scene.add(dummy);
        }
      }
      if (warmFleshShader) {
        this.sliced.warm(kit.waist[0]!.side, char.skinMaterial);
        if (Gore13.solid) this.warmWound(library, id);
        // The far batch too: its arrays are made and its program is linked here, not on the first body baked in a fight.
        const source = char as unknown as Partial<FarSource>;
        if (source.farMaterial && typeof source.bakeFar === 'function') this.far.warm(source as FarSource);
      }
    } else if (isMachine(char)) {
      kind = 'machine';
      // A machine's hull is cut here too, with its limbs folded away, so its first burst pays for no cut.
      char.rig.bones.forEach((def, bone) => { if (bone > 0 && def.severable) char.hideLimb(bone); });
      const wreck = this.wreckFor(char);
      if (warmMachineShader && wreck.length > 0) {
        this.sliced.warmWreck(wreck[0]!.side, char.skinMaterial);
      }
    }
    char.release();
    if (kit) this.cutLimbs(id, kit);
    return kind;
  }

  /** What cutting every archetype's limbs took at load, ms, for the notes. */
  limbMs = 0;

  /**
   * Cuts each limb of an archetype into the pieces it breaks into when it is destroyed outright (`buildLimb`), and
   * registers them to be drawn as instances. One borrowed body a limb: its bind copy has to be the trunk and that limb.
   */
  private cutLimbs(id: string, kit: TorsoKit): void {
    for (const step of this.limbCuts(id, kit)) void step;
  }

  /** `cutLimbs` a limb at a time: the bare trunk first, then each of the four. */
  private *limbCuts(id: string, kit: TorsoKit): Generator<void> {
    if (kit.limbs.length > 0) return;
    const library = this.ctx.characters;
    const started = performance.now();
    let trunk: Set<number> | null = null;
    try {
      const bare = library.spawn(id);
      for (const b of TRUNK_EXITS) bare.hideLimb(b);
      const g = bare.bakePose(true);
      trunk = triangleSet(g);
      g.dispose();
      bare.release();
    } catch {
      // A stub library: no limbs are cut, and one destroyed bursts into meat, as before.
    }
    for (const [li, bones] of KIT_LIMBS.entries()) {
      yield;
      let parts: TorsoKit['limbs'][number] = [];
      try {
        if (!trunk) throw new Error('no trunk');
        const char = library.spawn(id);
        for (const b of TRUNK_EXITS) if (b !== bones[0]) char.hideLimb(b);
        parts = buildLimb(char, bones, trunk);
        parts.forEach((part, k) => this.chunks.register(
          `part:${id}:${li}:${k}`, part.side.geometry, [char.skinMaterial, this.sliced.flesh],
          _v.copy(part.side.max).sub(part.side.min).multiplyScalar(0.5), PARTS_PER_SHAPE, part.side.origin,
        ));
        char.release();
      } catch {
        // A stub library, or a body it cannot lend: that limb bursts into meat, as before.
      }
      kit.limbs.push(parts);
    }
    this.limbMs += performance.now() - started;
  }

  /** The archetype being prepared between fights (`warmLate`), a step at a time. */
  private late: Generator<void> | null = null;
  private lateAt = 0;

  private *prepare(id: string): Generator<void> {
    const char = this.ctx.characters.spawn(id);
    const kit = canCrawl(char) ? this.kitFor(char) : null;
    if (isMachine(char)) {
      char.rig.bones.forEach((def, bone) => { if (bone > 0 && def.severable) char.hideLimb(bone); });
      this.wreckFor(char);
    }
    char.release();
    if (!kit) return;
    yield;
    yield* this.limbCuts(id, kit);
  }

  /**
   * Men whose models came after the start (the Elites, the later rounds' variants) had no kit yet, and the first of each to be burst
   * was cut up on the spot: 40 to 60 ms in the middle of the kill. They are prepared while nobody is fighting, one short step at a time.
   */
  private warmLate(): void {
    const { time, enemies, characters, game } = this.ctx;
    if (game?.state !== 'playing' || time.realElapsed < this.lateAt || (enemies?.alive?.length ?? 1) > 0) return;
    this.lateAt = time.realElapsed + LATE_STEP;
    try {
      if (this.late && !this.late.next().done) return;
      this.late = null;
      for (const id of characters.loaded?.() ?? []) {
        if (this.kits.has(id) || this.lateDone.has(id)) continue;
        this.lateDone.add(id);
        this.late = this.prepare(id);
        return;
      }
      // Everyone here is ready. Look again when more may have come.
      this.lateAt = time.realElapsed + 2;
    } catch {
      this.late = null;
    }
  }

  private readonly lateDone = new Set<string>();

  /** The kit for this archetype, cut on its first gib if `warm` did not (torso.ts). Hides the trunk's exits. */
  kitFor(char: CharacterInstance): TorsoKit {
    let kit = this.kits.get(char.archetype);
    if (!kit) {
      for (const b of TRUNK_EXITS) char.hideLimb(b);
      kit = buildKit(char);
      this.kits.set(char.archetype, kit);
      this.kitSkin.set(char.archetype, char.skinMaterial);
      // Its slabs are drawn as instances, in his skin on one face and the cut face's meat on the other.
      kit.slabs.forEach((slab, i) => this.chunks.register(`slab:${char.archetype}:${i}`, slab.geometry, [char.skinMaterial, this.sliced.flesh], slab.half, SlabTuning.perShape, slab.at));
    }
    return kit;
  }

  /**
   * The mid-size pieces of a burst trunk (slabs.ts): `plan.slabs` of the kit's, each from where it sits on his body at
   * this moment, thrown as the rest are. They fill the gap between the trunk's few big pieces and the small meat.
   */
  private throwSlabs(char: CharacterInstance, kit: TorsoKit, plan: GibPlan, blastDir: THREE.Vector3, launch: number): void {
    const n = kit.slabs.length;
    if (n === 0 || plan.slabs === 0) return;
    const surface = fragmentSurface(char);
    const rnd = mulberry32(plan.seed ^ 0x51ab51ab);
    const first = Math.floor(rnd() * n);
    for (let k = 0; k < Math.min(plan.slabs, n); k++) {
      // Every other one round the trunk, so a few of them still come from all sides of it.
      const i = (first + k * 2 + (k * 2 >= n ? 1 : 0)) % n;
      const slab = kit.slabs[i]!;
      placeAt(char, slab.bone, slab.at, _v3, _q);
      // Just clear of the skin it is a copy of, the way it faces.
      _v4.copy(slab.normal).applyQuaternion(_q);
      _v3.addScaledVector(_v4, 0.03);
      if (thrownOut()) this.throwOf('slab', _v3, _v2, rnd, 1.6);
      else _v2.copy(_v4).multiplyScalar(launch * (0.3 + rnd() * 0.3)).addScaledVector(blastDir, launch * 0.3).setY(_v2.y + 2 + rnd() * 3);
      this.chunks.spawn(`slab:${char.archetype}:${i}`, _v3.x, _v3.y, _v3.z, _v2.x, _v2.y, _v2.z, 1, _q, GibThrow.spinLight, 0, surface);
    }
  }

  /**
   * The trunk breaks into its kit's pieces where it stands, and they fly. False when it cannot: no flesh humanoid trunk
   * left to break (a machine, a skitter, legs whose top half has already gone).
   */
  /** Height of the world under `at`, looking from a little above it; minus infinity over nothing. */
  private floorUnder(at: THREE.Vector3): number {
    _v4.copy(at);
    _v4.y += 0.6;
    return this.ctx.physics.raycastInto(_v4, _down, 4, CG.World, _ground) ? _ground.point.y : -Infinity;
  }

  private breakTrunk(char: CharacterInstance, plan: GibPlan, chest: THREE.Vector3, blastDir: THREE.Vector3, launch: number, floor: number, burn = 0): boolean {
    if (!canCrawl(char) || char.severed.has('chest')) return false;
    // Cut at the waist already, what is left of the trunk is the pelvis: it goes as the kit's pelvis, not as nothing.
    const legsOnly = char.severed.has('abdomen');
    for (const b of TRUNK_EXITS) char.hideLimb(b);
    const kit = this.kitFor(char);
    const rnd = mulberry32(plan.seed);
    const scale = char.rig.height / 1.85;
    const waist = plan.mode === 'waist';
    let hung = false;
    const surface = fragmentSurface(char);
    const pieces = legsOnly ? kit.waist.filter(p => p.bone === HumanoidBone.hips) : kitPieces(kit, plan);
    // A body lying down has its pieces half in the floor: compute a single uniform lift across the whole cluster so
    // lower pieces aren't shoved up into upper pieces, then nudge sibling hulls slightly apart so jagged faces don't explode.
    let minWorldY = Infinity;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i]!;
      placePiece(char, piece, _v3, _q);
      cx += _v3.x;
      cy += _v3.y;
      cz += _v3.z;
      for (let k = 0; k < 8; k++) {
        _v5.set(k & 1 ? piece.side.max.x : piece.side.min.x, k & 2 ? piece.side.max.y : piece.side.min.y, k & 4 ? piece.side.max.z : piece.side.min.z);
        minWorldY = Math.min(minWorldY, _v3.y + _v5.applyQuaternion(_q).y);
      }
    }
    const lift = Number.isFinite(floor) && minWorldY < floor + 0.02 ? floor + 0.02 - minWorldY : 0;
    const invN = pieces.length > 0 ? 1 / pieces.length : 0;
    cx *= invN;
    cy = cy * invN + lift;
    cz *= invN;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i]!;
      placePiece(char, piece, _v3, _q);
      _v3.y += lift;
      if (pieces.length > 1) {
        _v5.set(_v3.x - cx, _v3.y - cy, _v3.z - cz);
        if (_v5.lengthSq() > 1e-6) _v3.addScaledVector(_v5.normalize(), 0.015);
      }
      // Out from the middle of the trunk and on with the blast: a waist tear parts, a crack flies.
      _v2.copy(_v3).sub(chest);
      _v2.y *= 0.5;
      if (_v2.lengthSq() < 1e-4) _v2.copy(blastDir);
      // The heavy pieces land within a few metres, where the gib was: thrown at full launch they scattered 8 to 12 m
      // and lay out of sight across the floor, small and far.
      const near = Math.min(launch, TorsoTuning.pieceSpeed);
      _v2.normalize().multiplyScalar(near * (waist ? 0.25 : 0.55) * (0.7 + rnd() * 0.5)).addScaledVector(blastDir, near * (waist ? 0.35 : 0.45));
      _v2.y += (waist ? 1 : 2) + rnd() * 2.5;
      // Thrown up and out of the fireball, tumbling (`GibThrow`).
      if (thrownOut()) this.throwOf(waist ? 'half' : 'trunk', _v3, _v2, rnd);
      const half = this.sliced.throwPiece(piece.side, char.skinMaterial, _v3, _q, _v2, thrownOut() ? (waist ? 4 : GibThrow.spin) : waist ? 3 : 7, burn);
      dressFragment(half.mesh, piece.side.origin, surface);
      // Burst while it burned, each piece of the trunk flies on alight, with its share of the fire.
      if (burn > 0) this.fire.pieceOf(char, half, 0.35);
      // The guts hang out of the pelvis's broken face.
      if (plan.hang && !hung && !half.dry && piece.bone === HumanoidBone.hips) {
        hung = true;
        this.ropes.hang(half.mesh, piece.side.capCenter, half.mesh, scale);
      }
    }
    if (!legsOnly) this.throwSlabs(char, kit, plan, blastDir, launch);
    return !legsOnly;
  }

  /** What was inside: the ribcage bursting where it was, organs, and loose strands of gut, as the plan says. */
  private spill(char: CharacterInstance, plan: GibPlan, chest: THREE.Vector3, hips: THREE.Vector3, blastDir: THREE.Vector3, launch: number, floor: number): void {
    const rnd = mulberry32(plan.seed ^ 0x9e3779b9);
    const scale = char.rig.height / 1.85;
    if (plan.ribs.length > 0 && canCrawl(char)) {
      const bone = char.bones[CHEST]!;
      bone.updateWorldMatrix(true, false);
      bone.getWorldQuaternion(_q);
      // As wide as his chest: a broad archetype's ribcage is broader, so it fills the trunk it bursts out of.
      const cage = scale * clamp((char.rig.bones[CHEST]!.hit?.radius ?? 0.16) / 0.16, 1, 1.4);
      this.chunks.burstRibs(
        _v.setFromMatrixPosition(bone.matrixWorld), _q, cage, blastDir, plan.ribs, Math.min(launch, TorsoTuning.pieceSpeed) * 0.45, 1,
        thrownOut() ? (at, out) => this.throwOf('ribs', at, out, rnd) : undefined,
      );
    }
    let gone = char.organsGone ?? 0;
    const injuries = char.organInjuries;
    for (const organ of plan.organs) {
      _v3.copy(hips).lerp(chest, ORGAN_AT[organ]);
      _v3.x += (rnd() - 0.5) * 0.12 * scale;
      _v3.z += (rnd() - 0.5) * 0.08 * scale;
      _v2.set(rnd() - 0.5, rnd() * 0.5, rnd() - 0.5).addScaledVector(blastDir, 1.2).normalize().multiplyScalar(Math.min(launch, TorsoTuning.pieceSpeed) * (0.3 + rnd() * 0.35));
      _v2.y += 1 + rnd() * 3;
      if (thrownOut()) this.throwOf('organ', _v3, _v2, rnd, 1.6);
      _q.setFromAxisAngle(_v4.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), rnd() * 6.28);
      // Consume the same seeded throws even for an organ lost before the burst.
      const id = organ === 'lung' ? (gone & (1 << Organ.lungL) ? Organ.lungR : Organ.lungL) : Organ[organ];
      if (gone & (1 << id)) continue;
      gone |= 1 << id;
      const piece = this.chunks.spawn(organ, _v3.x, _v3.y, _v3.z, _v2.x, _v2.y, _v2.z, ORGAN_SIZE[organ] * scale, _q, 9);
      piece?.inertia?.inherit(injuries, id === Organ.lungL);
    }
    for (let i = 0; i < plan.ropes; i++) {
      _v3.copy(hips).lerp(chest, 0.3);
      _v3.y = Math.max(_v3.y, floor + 0.25);
      _v2.set(rnd() - 0.5, 0.3, rnd() - 0.5).addScaledVector(blastDir, 1).normalize().multiplyScalar(launch * (0.2 + rnd() * 0.2));
      _v2.y += 1.5;
      if (thrownOut()) this.throwOf('gut', _v3, _v2, rnd, 1.6);
      this.ropes.spill(_v3, _v2, scale, plan.seed + i, { colon: i === 0 });
    }
  }

  /** A character's foot came down: if it is wet with blood it leaves a print. Enemies face +Z turned by their root. */
  footfall(char: CharacterInstance, x: number, y: number, z: number, strength: number): void {
    // Boots only: not a machine's feet, not a creature's many legs, not a crawling man's hands (the animator's lightest plants).
    if (strength <= 0.25 || !canCrawl(char)) return;
    const q = char.root.quaternion;
    // The root's +Z in the world, flat.
    this.tracks.footfall(char, x, y, z, 2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  }

  /**
   * A big hit through the trunk: the body stays, and the wound opens on the ribs and the spine, with
   * pieces, two of the ribcage's fragments, an organ and blood thrown out of it. An opened belly is left with its guts out.
   */
  blowOut(char: CharacterInstance, damage: DamageInfo): void {
    if (isMachine(char) || !canCrawl(char) || char.severed.has('abdomen')) return;
    if (DevFlags.torsoRules && char.torsoTrauma?.opened) return;
    char.root.updateMatrixWorld(true);
    const original = damage;
    if (damage.surface && damage.surface.part >= 0 && (damage.type === 'bullet' || damage.type === 'pellet')) {
      const skin = underPlate(char.mesh, char.rig, null, damage);
      if (!skin || skin.bone > CHEST) return;
      damage = onSkin(damage, skin);
    }
    const { fx } = this.ctx;
    const belly = damage.bone === HumanoidBone.spine || damage.bone === HumanoidBone.hips || damage.region === 'abdomen';
    const bone = belly ? HumanoidBone.spine : CHEST;
    const scale = char.rig.height / 1.85;
    const rnd = mulberry32(seedOf(damage));
    const dir = _v5.copy(damage.dir).normalize();
    // Use the actual far wall on a posed hit. Capsule-only contacts keep the chord estimate.
    const middle = _v.setFromMatrixPosition(char.bones[bone]!.matrixWorld);
    if (bone === CHEST) middle.y += 0.1 * scale;
    const exit = _v2.copy(damage.point).addScaledVector(dir, Math.max(0.12 * scale, 2 * _v3.copy(middle).sub(damage.point).dot(dir))).clone();
    const far = nextCapsuleHit();
    const precise = damage.surface?.part === -1 && char.mesh?.isSkinnedMesh &&
      raySkin(char.mesh, char.rig, null, damage.point, dir, 0.8 * scale, far, true, damage.surface.mask)
      && far.distance > 0.025 * scale && far.bone <= CHEST;
    if (precise) exit.copy(far.point);
    // The entry wound already carries the finite track. Leave the back intact at a world stop.
    if (damage.trackLimit !== undefined && damage.point.distanceTo(exit) >= damage.trackLimit) return;
    if (DevFlags.torsoRules && char.torsoTrauma) char.torsoTrauma.opened = true;
    // How much of him gives way: what went into that place, or all of it when the opening was asked for by name.
    const load = char.torsoTrauma?.load ?? 1;
    if (char.torsoTrauma) char.torsoTrauma.load = undefined;
    original.torso = 'blowout';
    // Where it opened, in the bone it opened, so a later hit can tell it went into it (stage 2b, `worsenTrunk`).
    const trauma = char.torsoTrauma;
    if (trauma) {
      const b = char.bones[bone]!;
      b.updateWorldMatrix(true, false);
      b.worldToLocal(_ov.copy(damage.point));
      trauma.hb = bone;
      trauma.hx = _ov.x; trauma.hy = _ov.y; trauma.hz = _ov.z;
      b.worldToLocal(_ov.copy(exit));
      trauma.ex = _ov.x; trauma.ey = _ov.y; trauma.ez = _ov.z;
      // The rest of the blast that opened it (a shotgun's other pellets) is the opening, not a hit into it.
      trauma.worse = 0;
      trauma.wf = this.ctx.time.frame ?? this.ctx.time.elapsed;
      trauma.we = Infinity;
    }
    if (WoundTuning.level > 0) {
      const into = _v3.copy(dir).negate();
      // Two craters over each other: a wide ragged mouth and a deep middle, so the inside shows to the spine.
      const surface = precise ? far.surface : undefined;
      if (Gore13.chest) {
        // The front opens wide on ribs, meat and what is behind them. The round itself makes a narrow way through and a small
        // way out, so there is a back to the chest to see (docs/notes/gore13/SPEC.md, 8.2). Later hits take the rest.
        char.wound({ kind: WoundKind.exit, bone, surface, point: exit, dir: into, radius: 0.047 * scale, depth: 0.045 * scale, ragged: 1 });
        char.wound({ kind: WoundKind.crater, bone, point: damage.point, dir, radius: lerp(0.06, 0.1, load) * scale,
          surface: damage.surface?.part === -1 ? damage.surface : undefined,
          boreDepth: Math.min(damage.point.distanceTo(exit), damage.trackLimit ?? Infinity), boreRadius: 0.024 * scale, depth: lerp(0.066, 0.092, load) * scale, ragged: 1 });
      } else {
      char.wound({ kind: WoundKind.crater, bone, surface, point: exit, dir: into, radius: 0.105 * scale, depth: 0.2 * scale, ragged: 1 });
      char.wound({ kind: WoundKind.exit, bone, surface, point: exit, dir: into, radius: 0.15 * scale, depth: 0.08 * scale, ragged: 1 });
      char.wound({ kind: WoundKind.crater, bone, point: damage.point, dir, radius: (DevFlags.torsoRules ? 0.105 : 0.04) * scale,
        surface: damage.surface?.part === -1 ? damage.surface : undefined,
        boreDepth: Math.min(damage.point.distanceTo(exit), damage.trackLimit ?? Infinity), boreRadius: 0.068 * scale,
        depth: (DevFlags.torsoRules ? 0.2 : 0.1) * scale, ragged: DevFlags.torsoRules ? 1 : 0.8 });
      }
    }
    // What came out with it, along the round: as burnt as he is, and dry if he is burnt through.
    const dry = this.fire.sooted(char);
    this.chunks.char = this.burnOf(char);
    for (let i = 0; i < 2 + Math.round(3 * load); i++) {
      randomInCone(dir, 0.45, _v4).multiplyScalar(rand(4, 8));
      _v4.y += rand(0.5, 2.5);
      this.chunks.spawn('meat', exit.x, exit.y, exit.z, _v4.x, _v4.y, _v4.z, rand(0.03, 0.06) * scale);
    }
    char.root.getWorldQuaternion(_q);
    const side = char.bones[bone]!.worldToLocal(_v4.copy(exit)).x >= 0 ? 'L' : 'R';
    // A hole the size of a fist is not a man coming apart: his cage and what is in it leave him only when most of it has gone.
    const broken = load > 0.35;
    if (broken) for (const kind of BLOWN_RIBS[side]!.slice(0, 2)) {
      randomInCone(dir, 0.35, _v4).multiplyScalar(4 + rnd() * 3);
      _v4.y += 1 + rnd() * 2;
      _q2.setFromAxisAngle(_v3.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), rnd() * 6.28);
      this.chunks.spawn(kind, exit.x, exit.y, exit.z, _v4.x, _v4.y, _v4.z, scale, _q2, 12);
    }
    const organ: OrganKind = belly ? (rnd() < 0.5 ? 'liver' : 'stomach') : rnd() < 0.7 ? 'lung' : 'heart';
    randomInCone(dir, 0.3, _v4).multiplyScalar(3 + rnd() * 2);
    _v4.y += 1.2;
    const id = organ === 'lung' ? (side === 'L' ? Organ.lungL : Organ.lungR) : Organ[organ];
    const loose = !broken || ((char.organsGone ?? 0) & (1 << id)) ? undefined : this.chunks.spawn(organ, exit.x, exit.y, exit.z, _v4.x, _v4.y, _v4.z, ORGAN_SIZE[organ] * scale, undefined, 9);
    loose?.inertia?.inherit(char.organInjuries, side === 'L');
    if (Gore4.liquid && loose && !damage.vaporize && !damage.source.startsWith('execute_') && !this.fire.sooted(char))
      this.pours.parting.join(char.bones[bone]!, loose, exit, dir, 0.035 * scale);
    // And it is gone from the chest it came out of: the lung on the side the round left by.
    if (broken) char.takeOrgan?.(organ, side === 'L');
    // More of his cage goes with it than two of its fragments (gore overhaul 2c, bonekit.ts): another rib piece or the
    // breastbone from a chest, and a flat shard and splinters either way.
    if (DevFlags.boneShards && canStump(char)) {
      if (!belly && broken) {
        randomInCone(dir, 0.4, _bv).multiplyScalar(rand(3.5, 6.5));
        _bv.y += rand(1, 2.6);
        _bq.setFromUnitVectors(_up, randomUnit(_bv2));
        this.chunks.spawn(Math.random() < 0.5 ? 'sternum' : BLOWN_RIBS[side === 'L' ? 'R' : 'L']![1]!, exit.x, exit.y, exit.z, _bv.x, _bv.y, _bv.z, scale, _bq, 12);
      }
      this.throwBone(bonesFor('blowout', seedOf(damage) + 7), exit, dir, scale, 1.2);
      if (!dry) this.ctx.fx.boneFlecks?.(exit, dir, 8);
    }
    this.chunks.char = 0;
    if (dry) {
      this.ashPuff(exit, 3);
      this.ctx.audio.play('torso_gib', { position: exit, volume: 0.85, pitchJitter: 0.07 });
      return;
    }
    if (belly && this.ropes.hangingFrom(char.root) === 0) this.eviscerate(char, exit, _v3.copy(dir).negate());
    const much = lerp(0.5, 1, load);
    fx.bloodHit(exit, dir, 1.8 * much);
    fx.bloodPuff?.(exit, dir, 1, 1.85 * much, 'blowout');
    fx.bloodMist(exit, 0.65 * much, 'blowout');
    fx.bloodSpray?.(exit, dir, 1);
    if (!damage.vaporize) {
      // The blood itself: a gush back out of the front, the bulk of it out of the far side with the round, and then what was
      // held in there falling out of both holes (gore 14).
      const back = _v3.copy(dir).negate();
      this.gush(damage.point, back, scale, Math.round(10 * much), 4.6, 0.03, 1.1, 1.2);
      this.slop(damage.point, back, scale, Math.round(5 * much));
      this.gush(exit, dir, scale, Math.round(13 * much), 6.4, 0.033, 0.5, 0.7);
      this.spills.open(char.bones[bone], char.root, _v4.copy(damage.point).addScaledVector(dir, 0.03 * scale), back, 0.09 * scale, 1, 4.5);
      this.spills.open(char.bones[bone], char.root, exit, dir, 0.045 * scale, 0.6, 3);
    }
    this.blood.fan(exit, dir, 2.1 * much);
    this.blood.splatterAlong(exit, dir, 7, 9, 0.75);
    this.blood.spray(exit, dir, 12, 9, 0.35, 0.14);
    if (!damage.vaporize) {
      this.surfaceBlood.bleedWound(char, {
        bone, point: damage.point, normal: _v3.copy(dir).negate(),
        tier: 2, duration: 20, withSpurt: false, zone: 'blowout:in',
      });
      this.surfaceBlood.bleedWound(char, {
        bone, point: exit, normal: dir,
        tier: 3, duration: 24, withSpurt: false, zone: 'blowout:out',
      });
    }
    char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.6));
    // Loud visceral torso blowout crunch + blood fan directly from the body.
    this.ctx.audio.play('torso_gib', { position: exit, volume: 1.05 * much, pitchJitter: 0.07 });
    this.ctx.audio.play('blood_spray_short', { position: exit, volume: 0.95, pitchJitter: 0.08, delay: 0.03 });
    this.ctx.audio.play('blood_splash', { position: exit, volume: 0.85, pitchJitter: 0.1, delay: 0.08 });
  }

  /** Globs out of a wound (`fx.globBurst`), as many as the gore setting asks for. */
  private gush(at: THREE.Vector3, dir: THREE.Vector3, scale: number, count: number, speed: number, size: number, spread: number, up: number, width = 0.05): void {
    if (!Gore14.globs) return;
    this.ctx.fx.globBurst?.(at, dir, { count: Spills.amount(count), speed, size: size * scale, spread, up, width: width * scale, seconds: 0.09, slow: 0.45 });
  }

  /** What was lying in an opened trunk falls out of the front of it: heavy, slow, in long ropes. `Spills` carries on from there. */
  private slop(at: THREE.Vector3, dir: THREE.Vector3, scale: number, count: number): void {
    if (!Gore14.globs) return;
    this.ctx.fx.globBurst?.(at, dir, {
      count: Spills.amount(count), speed: 1.9, slow: 0.5, size: 0.036 * scale, spread: 1.0, up: 0.15, width: 0.07 * scale, seconds: 0.12, stretch: 0.45, leave: 0.09, lobes: 5, tone: 0.3,
    });
  }

  /** Torn meat, gut and bone off a trunk, `meat` lumps of it, with the blood. The trunk's own pieces are `breakTrunk`'s. */
  private fleshBurst(chest: THREE.Vector3, hips: THREE.Vector3, blastDir: THREE.Vector3, launch: number, push: number, meat: number, dry = false): void {
    const { fx, audio } = this.ctx;
    const few = meat < 13;
    for (let i = 0; i < meat; i++) {
      randomUnit(_v2);
      _v3.copy(chest).addScaledVector(_v2, 0.18);
      _v2.addScaledVector(blastDir, 1.1).normalize().multiplyScalar(launch * rand(0.5, 1.1));
      _v2.y += rand(1, 7);
      // All round, not only on with the blast: the small pieces are the cloud the big ones come out of.
      if (thrownOut()) this.throwOf('meat', _v3, _v2, Math.random, Math.PI);
      // Mostly small: a few big lumps would steal the eye from the trunk's pieces, the ribs and the organs.
      this.chunks.spawn('meat', _v3.x, _v3.y, _v3.z, _v2.x, _v2.y, _v2.z, 0.03 + 0.07 * Math.random() ** 2.2);
    }
    for (let i = 0; i < (few ? 1 : 5); i++) {
      randomUnit(_v2);
      _v3.copy(hips).addScaledVector(_v2, 0.12);
      _v3.y += 0.12;
      _v2.addScaledVector(blastDir, 1).normalize().multiplyScalar(launch * rand(0.3, 0.8));
      _v2.y += rand(1, 5);
      if (thrownOut()) this.throwOf('meat', _v3, _v2, Math.random, 2);
      this.chunks.spawn('viscera', _v3.x, _v3.y, _v3.z, _v2.x, _v2.y, _v2.z, rand(0.05, 0.08));
    }
    for (let i = 0; i < (few ? 2 : 5); i++) {
      randomUnit(_v2);
      _v3.copy(chest).addScaledVector(_v2, 0.15);
      _v2.addScaledVector(blastDir, 1.2).normalize().multiplyScalar(launch * rand(0.6, 1.2));
      _v2.y += rand(1, 6);
      if (thrownOut()) this.throwOf('meat', _v3, _v2, Math.random, 2);
      this.chunks.spawn('bone', _v3.x, _v3.y, _v3.z, _v2.x, _v2.y, _v2.z, rand(0.03, 0.055));
    }
    if (dry) {
      // Burnt through, there is no blood in it to throw: ash and embers where it burst, and soot on the floor under it.
      this.ashPuff(chest, 4);
      this.ashPuff(hips, 3);
      this.fire.sootAt(hips, rand(1.5, 2));
    } else {
      // A whole body's blood, all ways.
      this.gush(chest, _v2.copy(blastDir).multiplyScalar(0.6).addScaledVector(_up, 0.5).normalize(), 1, few ? 18 : 26, clamp(launch * 0.85, 5, 9.5), 0.041, 1.35, 1.6, 0.16);
      this.gush(hips, _up, 1, few ? 6 : 10, 3.4, 0.045, 1.25, 0.8, 0.14);
      if (this.gibCone?.cloud !== false) fx.gibBurst(chest, blastDir, clamp(push / 40, 6, 20));
      // Three spurts away from the blast, each slightly off the others, as the first game fired them.
      for (let i = 0; i < 3; i++) {
        randomInCone(blastDir, 0.32, _v2);
        fx.bloodJet(chest, _v2, 2);
      }
      // The burst is the coverage; the rays are what lands past its edge.
      this.blood.burst(chest, blastDir, clamp(1.5 + push / 400, 1.7, 3));
      this.blood.splatterAround(chest, blastDir, 10, 7, 1.15);
      this.blood.spray(chest, blastDir, 14, 12, 0.7, 0.14);
      this.blood.pool(hips, rand(1.4, 2.1), 1.6);
      audio.play('blood_spray_short', { position: chest, volume: 0.65, pitchJitter: 0.08, delay: 0.04 });
      audio.play('blood_splash', { position: chest, volume: 1, pitchJitter: 0.1, delay: 0.07 });
    }
    // Loud visceral ribcage/torso gib crunch directly from the pasted body.
    audio.play('torso_gib', { position: chest, volume: 1.15, pitchJitter: 0.06 });
    if (Math.random() < 0.5) {
      audio.play('head_burst', { position: chest, volume: 0.72, pitchJitter: 0.09, delay: 0.025 });
    }
    if (Math.random() < 0.4) {
      audio.play('skull_fragments', { position: chest, volume: 0.7, pitchJitter: 0.1, delay: 0.06 });
    }
    audio.play('enemy_explode', { position: chest, volume: 0.45, pitchJitter: 0.06 });
  }

  /** The wreck kit for this machine: `char` with every limb that leaves on its own folded away. Empty if it cannot be cut. */
  private wreckFor(char: CharacterInstance): TorsoPiece[] {
    let wreck = this.wrecks.get(char.archetype);
    if (!wreck) {
      try {
        wreck = buildWreck(char);
      } catch {
        // A stub's body, or a mesh the cut cannot close: it goes as scrap alone, as before.
        wreck = [];
      }
      this.wrecks.set(char.archetype, wreck);
    }
    return wreck;
  }

  /**
   * A machine's hull breaks into its kit's pieces where it is, and they fly: a drone or a skitter burst used to be its
   * limbs and a dozen scraps, with the body itself nowhere (the volume audit). Returns how many pieces.
   */
  private breakHull(char: CharacterInstance, hips: THREE.Vector3, blastDir: THREE.Vector3, launch: number): number {
    const info = rigInfo(char.rig);
    for (let bone = 1; bone < info.count; bone++) if (char.rig.bones[bone]!.severable) char.hideLimb(bone);
    const wreck = this.wreckFor(char);
    const floor = this.floorUnder(hips);
    let minWorldY = Infinity;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < wreck.length; i++) {
      const piece = wreck[i]!;
      placePiece(char, piece, _v3, _q);
      cx += _v3.x;
      cy += _v3.y;
      cz += _v3.z;
      for (let k = 0; k < 8; k++) {
        _v5.set(k & 1 ? piece.side.max.x : piece.side.min.x, k & 2 ? piece.side.max.y : piece.side.min.y, k & 4 ? piece.side.max.z : piece.side.min.z);
        minWorldY = Math.min(minWorldY, _v3.y + _v5.applyQuaternion(_q).y);
      }
    }
    const lift = Number.isFinite(floor) && minWorldY < floor + 0.02 ? floor + 0.02 - minWorldY : 0;
    const invN = wreck.length > 0 ? 1 / wreck.length : 0;
    cx *= invN;
    cy = cy * invN + lift;
    cz *= invN;
    for (let i = 0; i < wreck.length; i++) {
      const piece = wreck[i]!;
      placePiece(char, piece, _v3, _q);
      _v3.y += lift;
      if (wreck.length > 1) {
        _v5.set(_v3.x - cx, _v3.y - cy, _v3.z - cz);
        if (_v5.lengthSq() > 1e-6) _v3.addScaledVector(_v5.normalize(), 0.015);
      }
      _v2.copy(_v3).sub(hips);
      if (_v2.lengthSq() < 1e-4) _v2.copy(blastDir);
      _v2.normalize().multiplyScalar(Math.min(launch, TorsoTuning.pieceSpeed) * rand(0.4, 0.7)).addScaledVector(blastDir, launch * 0.3);
      _v2.y += rand(2, 4.5);
      if (thrownOut()) this.throwOf('trunk', _v3, _v2);
      this.sliced.throwWreck(piece.side, char.skinMaterial, _v3, _q, _v2, GibThrow.spin);
    }
    return wreck.length;
  }

  private scrapBurst(at: THREE.Vector3, blastDir: THREE.Vector3, launch: number, scraps = 12): void {
    const { fx, audio } = this.ctx;
    for (let i = 0; i < scraps; i++) {
      randomUnit(_v2);
      _v3.copy(at).addScaledVector(_v2, 0.12);
      _v2.addScaledVector(blastDir, 1).normalize().multiplyScalar(launch * rand(0.4, 1));
      _v2.y += rand(1, 6);
      this.chunks.spawn('scrap', _v3.x, _v3.y, _v3.z, _v2.x, _v2.y, _v2.z, rand(0.03, 0.08));
    }
    fx.sparks(at, blastDir, 40);
    audio.play('impact_armor', { position: at, volume: 0.9, pitch: 0.8 });
  }

  /** First body bone below the root: the chest on a humanoid, where a blast does its work. */
  private firstBody(info: RigInfo): number {
    for (let i = 1; i < info.count; i++) if (info.rig.bones[i]!.ragdoll === 'body') return i;
    return 0;
  }

  /** Remove joints before Rapier frees their bones. Pending pins may also refer to a cut chain. */
  private clearBodyStakes(b: DeadBody, mask?: Uint8Array): void {
    for (let i = b.stakes.length - 1; i >= 0; i--) {
      const stake = b.stakes[i]!;
      if (mask && !mask[stake.bone]) continue;
      if (stake.joint) {
        try { this.ctx.physics.world.removeImpulseJoint(stake.joint, true); } catch { /* body already gone */ }
        stake.joint = undefined;
      }
      b.stakes.splice(i, 1);
    }
    for (let i = this.pins.length - 1; i >= 0; i--) {
      const pin = this.pins[i]!;
      if (pin.target === b && (!mask || mask[pin.stake.bone])) this.pins.splice(i, 1);
    }
  }

  /** No drops, jets or stump beats from bones left invisible on the old skeleton. */
  private stopCutSources(char: CharacterInstance, mask: Uint8Array): void {
    this.wounds.forgetPellets(char, mask);
    this.held.forget(char, mask);
    this.blood.forget(char, mask);
    this.pours.forget(char, mask);
    for (let i = 0; i < char.bones.length; i++) if (mask[i]) this.spurts.stopOn(char.bones[i]!);
    this.stopStumpsFor(char.root, mask);
  }

  private stopStumpsFor(root: THREE.Object3D, mask?: Uint8Array): void {
    for (const s of this.stumps) {
      if (s.owner !== root || (mask && !mask[s.parentBone])) continue;
      s.owner = null;
      s.target = null;
      s.emitter?.stop();
      s.emitter = null;
    }
  }

  private dropBody(b: DeadBody): void {
    this.clearBodyStakes(b);
    b.rag?.destroy();
    this.mess.forget(b);
    this.owned.delete(b.char);
    this.back.delete(b.char);
    const at = this.bodies.indexOf(b);
    if (at >= 0) this.bodies.splice(at, 1);
  }

  /** Detach before the library can respawn the same bones, even within this frame. */
  private retireEffects(char: CharacterInstance, sweep = false): void {
    this.pastes.forget(char);
    // The katana's: his cut lines, throat spray and precut go with him, never to the next man the pool spawns in him.
    this.katana.forget(char);
    this.breaks.forget(char);
    this.canyon.forget(char);
    this.faces.forget(char);
    this.sliced.dropJob(char);
    this.dropHeadGoing(char);
    this.stopStumpsFor(char.root);
    this.fire.forget(char);
    this.surfaceBlood.forget(char);
    this.spills.close(char.root);
    this.spurts.forget(char.root, sweep);
    this.blood.forget(char);
    this.charBleed.delete(char);
    this.wounds.forgetPellets(char);
    this.held.forget(char);
    this.widenWeight.delete(char);
    this.fleckWeight.delete(char);
    this.stabBooks.delete(char);
    this.sealed.delete(char);
    this.charPlates.delete(char);
    this.pendingSlicePlates.delete(char);
    this.headVolley.delete(char);
    this.hanging.drop(char);
    this.ropes.drop(char.root);
  }

  /** Return ownership without returning the character to the library ourselves. */
  releaseChar(char: CharacterInstance): void {
    this.retireEffects(char);
    this.back.delete(char);
    const body = this.owned.get(char);
    if (body) this.dropBody(body);
  }

  /** Replace a chain only when the detached pose has actually been accepted. */
  nuclearDeath(char: CharacterInstance, uid: number, damage: DamageInfo, machine: boolean): boolean {
    const b = this.owned.get(char);
    const band = damage.nukeBand;
    if (!band || !this.nuclear) return false;
    // A living character can already use a driven physics chain. Keep its
    // standing pose and give it the same launch as a newly created chain.
    const detached = this.nuclear.death(char, uid, band, damage.dir, machine, b?.down === null, damage.nukeSpeed, damage.nukeStand);
    if (!detached && b?.rag?.active && damage.nukeSpeed) {
      _v.copy(damage.dir).setLength(damage.nukeSpeed);
      for (const part of b.rag.parts) part.body.setLinvel(_v, true);
      b.rag.sweep(true);
      b.rag.velFresh = false;
    }
    if (!machine && band === 'D') this.burnOn(char);
    if (!machine && band === 'C') {
      _v.copy(damage.dir).applyQuaternion(_q.copy(char.root.quaternion).invert());
      const right = _v.x > 0;
      this.sever(char, right ? 'armR' : 'armL', damage, _v.copy(damage.dir).setLength(damage.nukeSpeed ?? 0));
      if (uid % 3 === 0) this.sever(char, right ? 'shinR' : 'shinL', damage, _v.copy(damage.dir).setLength(damage.nukeSpeed ?? 0));
    }
    if (!machine && band === 'E' && char.bones[HumanoidBone.head] && char.rig.bones[HumanoidBone.head]?.region === 'head') {
      const head = char.bones[HumanoidBone.head]!;
      head.updateWorldMatrix(true, false);
      for (let i = 0; i < 4; i++) {
        const x = i < 2 ? (i ? 0.095 : -0.095) : 0;
        _v.set(x, i === 3 ? 0.015 : 0.067, i < 2 ? 0 : 0.115).applyMatrix4(head.matrixWorld);
        _v2.set(x * 9, -0.5, i < 2 ? 0 : 1).transformDirection(head.matrixWorld);
        this.bleedWound(char, HumanoidBone.head, _v, 1, { normal: _v2, duration: 2.6, zone: 'pressure' + i });
        if (i !== 2) this.ctx.fx.bloodPuff?.(_v, _v2, 0.45, 0.42);
        this.ctx.fx.bloodDrip?.(_v, _v2.multiplyScalar(2.6), 0.025);
      }
    }
    if (!detached) return false;
    this.retireEffects(char);
    if (b) this.dropBody(b);
    return true;
  }

  nuclearGround(zero: THREE.Vector3, scale: number): void {
    if (!this.nuclear) return;
    this.flashZero.copy(zero);
    this.flashScale = scale;
    this.flashGround.length = 0;
    for (const f of this.farBodies) {
      if (this.flashGround.length >= Fallout.slots) break;
      if (f.sinking < 0 && f.rag.center.distanceTo(zero) < Fallout.half * scale &&
          !sheltered(this.ctx, f.rag.center, zero)) this.flashGround.push(f);
    }
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i]!;
      if (b.down || b.sinking >= 0 || b.vapor >= 0 || reclaimed(b)) continue;
      const at = _v4.setFromMatrixPosition(b.char.bones[0]!.matrixWorld);
      if (at.distanceTo(zero) < Fallout.half * scale && !sheltered(this.ctx, at, zero)) this.flashCorpse(b, -i-1);
    }
  }

  private flashCorpse(b: DeadBody, uid: number): void {
    const char = b.char, id = char.archetype;
    if (!this.nuclear || isMachine(char) || id === 'bailiff' || id === 'bailiffHeavy' || id === 'tiamat' || id === 'contractor') return;
    const at = _v4.setFromMatrixPosition(char.bones[0]!.matrixWorld);
    const band = fateAt(at.distanceTo(this.flashZero), this.flashScale, false);
    const dir = _v3.subVectors(at, this.flashZero).normalize();
    if (!this.nuclear.light(char, uid, band, dir, false, false, true)) return;
    if (this.nuclear.death(char, uid, band, dir, false, true, undefined, false, at.distanceTo(this.flashZero))) {
      this.retireEffects(char);
      this.dropBody(b);
    }
  }

  /** Places a blood pool on the ground and registers its wet spot in `BloodField` for footprints, splashes, and soaking. */
  poolBlood(x: number, y: number, z: number, radius = 0.6): void {
    this.blood.placePool(x, y, z, radius);
  }

  // -------------------------------------------------------------------------------------------
  // Vaporized
  // -------------------------------------------------------------------------------------------

  vaporize(char: CharacterInstance, velocity?: THREE.Vector3): void {
    this.dropHeadGoing(char);
    const v = VaporTuning;
    let body = this.owned.get(char) ?? null;
    if (body && (body.vapor >= 0 || body.sinking >= 0)) return;
    let burning = 0;
    for (const b of this.bodies) if (b.vapor >= 0) burning++;
    if (burning >= v.max) {
      this.ashNow(char, body);
      return;
    }
    if (velocity) velocity.set(velocity.x * v.keep, Math.max(velocity.y, 0), velocity.z * v.keep);
    if (!body) {
      body = this.adopt(char);
      this.startRag(body, { limp: true, muscles: false, velocity });
    } else {
      if (body.down) this.endDown(body);
      this.clearBodyStakes(body);
      if (!body.rag) this.startRag(body, { limp: true, muscles: false, velocity });
      else {
        this.wake(body);
        body.rag.goLimp();
      }
    }
    const rag = body.rag;
    if (!rag?.active || rag.parts.length === 0) {
      this.ashNow(char, body);
      return;
    }
    // Its skin is the dissolve's from here: an ordinary fire on it would fight that for the same number.
    this.retireEffects(char);
    body.vapor = this.ctx.time.elapsed;
    body.vaporFor = rand(v.seconds[0], v.seconds[1]);
    body.lifted = false;
    body.bare = false;
    body.ashAt = 0;
    this.clearBodyStakes(body);
    const { fx, render, audio } = this.ctx;
    fx.sparks(rag.center, _up, 18, 0xbfeeff);
    render.lights.flash(rag.center, 0x9fe0ff, 6, 6, 0.35);
    audio.play('lance_vaporize', { position: rag.center, pitchJitter: 0.08 });
  }

  /** A vaporized body's frame: up off the floor once it has sagged, glowing and burning away, and gone at the end. */
  private burnAway(b: DeadBody, now: number): void {
    const v = VaporTuning;
    const age = now - b.vapor;
    const k = age / b.vaporFor;
    const rag = b.rag;
    const at = rag?.active ? rag.center : _v.setFromMatrixPosition(b.char.bones[0]!.matrixWorld);
    if (k >= 1) {
      this.ashNow(b.char, b, 0.5);
      return;
    }
    if (!b.lifted && age >= v.sag && rag?.active) {
      b.lifted = true;
      randomUnit(_v2).multiplyScalar(v.spin);
      for (const part of rag.parts) {
        part.body.setGravityScale(-v.lift, true);
        part.body.setLinearDamping(v.drag);
        part.body.setAngularDamping(v.spinDrag);
        part.body.linvel(part.v);
        part.v.y = Math.max(part.v.y, 0) + v.rise * rand(0.85, 1.15);
        part.body.setLinvel(part.v, true);
        part.body.angvel(part.w);
        part.body.setAngvel(part.w.multiplyScalar(0.3).add(_v2), true);
      }
    }
    // 1 to 2 on the skin is the dissolve (characters/material.ts): a glow, then holes that eat in from the edges.
    (b.char as unknown as { setBurn?(amount: number): void }).setBurn?.(1 + k * k * (3 - 2 * k));
    const { fx } = this.ctx;
    const part = rag?.active ? rag.parts[Math.floor(Math.random() * rag.parts.length)] : undefined;
    if (part) part.body.translation(part.p);
    _v3.copy(part ? part.p : at);
    fx.embers(_v3, k < 0.85 ? 3 : 1, 0.5);
    if (now >= b.ashAt) {
      b.ashAt = now + v.ashEvery;
      // Smoke is the first game's cubes, which read as boxes round a body: the ash is embers and sparks.
      fx.sparks(_v3, _up, k < 0.6 ? 3 : 1, k < 0.5 ? 0x9fe0ff : 0xffa050);
    }
    if (k > 0.65 && !b.bare) {
      b.bare = true;
      b.char.root.traverse(hideProp);
    }
  }

  /** Gone in a breath of ash: the end of a vaporized body, or one past the cap. */
  private ashNow(char: CharacterInstance, body: DeadBody | null, scale = 1): void {
    const { fx } = this.ctx;
    const at = body?.rag?.active ? _v4.copy(body.rag.center) : _v4.setFromMatrixPosition(char.bones[0]!.matrixWorld);
    fx.embers(at, Math.round(26 * scale), 1.2);
    fx.sparks(at, _up, Math.round(12 * scale), 0xffb060);
    this.retireEffects(char);
    this.back.delete(char);
    if (body) this.dropBody(body);
    char.release();
  }

  // -------------------------------------------------------------------------------------------
  // Slicing
  // -------------------------------------------------------------------------------------------

  queueSlicePlates(char: CharacterInstance, plates: readonly SlicePlate[]): void {
    if (plates.length > 0) this.pendingSlicePlates.set(char, plates);
    else this.pendingSlicePlates.delete(char);
  }

  attachPlates(char: CharacterInstance, plates: readonly CorpsePlate[]): void {
    if (plates.length > 0) this.charPlates.set(char, plates);
    else this.charPlates.delete(char);
    const body = this.owned.get(char);
    if (body) body.plates = plates.length > 0 ? plates : EMPTY_PLATES;
  }

  get tornFlesh(): THREE.Material {
    return this.sliced.flesh;
  }

  dropTorn(piece: TornPiece, motion: Float32Array): void {
    this.sliced.adoptTorn(piece, motion);
  }

  slice(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo): void {
    if (damage.sliceOpts?.torn) {
      this.pendingSlicePlates.delete(char);
      this.releaseChar(char);
      char.release();
      return;
    }
    const queuedPlates = this.pendingSlicePlates.get(char);
    if (queuedPlates) this.pendingSlicePlates.delete(char);
    const body = this.owned.get(char);
    const machine = isMachine(char);
    // A body with char on it is cut into halves as burnt, and one cut while it burns is two burning halves: the fire
    // was on the skin, and the skin is on both of them.
    const burn = damage.vaporize ? 0 : this.burnOf(char);
    // A head swelling to burst bursts now, before the body it is on is cut up and given back.
    this.burstHeadEarly(char);
    // Read before the cut gives the body back: does this cut take the head off at the neck?
    const beheads = !machine && isKatanaSource(damage.source) && !damage.vaporize && this.cutsHeadOff(char, point, normal);
    const halves = this.sliced.cut(char, point, normal, damage, burn, machine);
    // Attach staged armour plates / worn helmets BEFORE `char.release()` recycles the enemy's meshes.
    if (queuedPlates && halves.length > 0) {
      // A cleave splits the plates its plane crosses instead of bursting them off him.
      if (damage.sliceOpts?.cleave) this.sliced.attachCleavePlates(halves, queuedPlates);
      else this.sliced.attachPlates(halves, queuedPlates);
    }
    if (damage.sliceOpts?.cleave && halves.length === 2) this.cleaved = { char, halves, point: point.clone(), normal: normal.clone(), damage, burn, machine };
    if (burn > 0 && !machine) for (const half of halves) this.fire.pieceOf(char, half, 0.6);
    if (!machine && !damage.vaporize && burn < FireTuning.sootFrom && halves.length > 0) {
      this.surfaceBlood.handoffToSlice(char, halves);
    }
    this.retireEffects(char);
    // A katana cut torn open (gore/peel.ts): what spills out of it, from the pieces it left.
    if (damage.sliceOpts?.reveal && halves.length >= 2) this.reveal(char, halves, point, normal, damage, burn, machine);
    if (!machine) {
      // The katana's own cut through (Melee leaves a slicing kill's sound to this, so every screen hears it as the body
      // parts); its energy blade's is the hiss below. Anything else that slices keeps the old blade sound.
      const katana = isKatanaSource(damage.source);
      const claymore = isClaymoreSource(damage.source);
      const exempt = damage.flurrySlice ? true : undefined;
      const jitter = damage.flurrySlice ? 0 : 0.04;
      // Blade executions supply their own cut sound.
      if (claymore) {
        this.ctx.audio.play('claymore_chop_bisect', { position: point, pitchJitter: jitter, unaffectedByTime: exempt });
      } else if (!katana) {
        if (!isBladeExecution(damage.source)) this.ctx.audio.play('sword_flesh', { position: point, pitchJitter: jitter, unaffectedByTime: exempt });
      }
      // A cut through the neck is a beheading, and is heard as one (the owner's sound, `katana_behead`), not as a body in two.
      else if (!damage.vaporize) this.ctx.audio.play(beheads ? 'katana_behead' : 'katana_slice_half', { position: point, pitchJitter: jitter, unaffectedByTime: exempt });
      // A cauterized cut does not spill: its halves hiss as they burn away. Nor does a body burnt through.
      if (damage.vaporize) this.ctx.audio.play('lance_vaporize', { position: point, pitchJitter: damage.flurrySlice ? 0 : 0.08, unaffectedByTime: exempt });
      else if (burn < FireTuning.sootFrom) this.ctx.audio.play('blood_spill', { position: point, volume: claymore ? 1.0 : 0.8, pitchJitter: damage.flurrySlice ? 0 : undefined, unaffectedByTime: exempt });
    }
    if (body) this.dropBody(body);
    this.flaps.part(char);
    char.release();
  }

  /** The cleave's kill (`sliceOpts.cleave`), kept for the burst out of him when he is let go. */
  private cleaved: {
    char: CharacterInstance; halves: readonly Half[]; point: THREE.Vector3; normal: THREE.Vector3; damage: DamageInfo; burn: number; machine: boolean;
  } | null = null;

  /** The halves a cleave left hanging (gore/cleave.ts), for its scene to open; null when there is none. */
  cleaveHold(): CleaveHold | null {
    return this.sliced.cleave && !this.sliced.cleave.parted ? this.sliced.cleave : null;
  }

  /**
   * Lets a hanging cleave go (`scale` of its tip outward), and bursts its middle open: the fountain, organs and gut out of
   * the opening (`revealCut`), the spray along the line. The energy blade's: sparks, and the halves burn away.
   */
  partCleave(scale = 1): void {
    const hold = this.cleaveHold();
    const c = this.cleaved;
    if (!hold) return;
    hold.part(scale);
    this.cleaved = null;
    if (c) this.reveal(c.char, c.halves, c.point, c.normal, c.damage, c.burn, c.machine);
  }

  /** Extends nearby pre-spray held slices while the player is actively swinging or queuing a katana follow-up. */
  extendHeldSlices(origin: THREE.Vector3, radius: number): void {
    this.sliced.extendHeldSlices(origin, radius);
  }

  /** Returns held, pre-spray sliced bodies within `[origin, range]` and inside the attack cone (`dot >= minDot`). */
  queryHeldSlices(origin: THREE.Vector3, dir: THREE.Vector3, range: number, minDot?: number): HeldSliceTarget[] {
    return this.sliced.queryHeldSlices(origin, dir, range, minDot);
  }

  /** Stacks an additional katana cut onto a held, pre-spray sliced body (local visual split, zero co-op traffic). */
  addSliceCut(handle: unknown, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo): boolean {
    return this.sliced.addSliceCut(handle, point, normal, damage);
  }

  /** Immediately releases an externally held sliced body (Knee Flurry beat end or abort). */
  releaseHeldSlice(handle: unknown): boolean {
    return this.sliced.releaseHeld(handle);
  }

  /** Returns the handle of the most recently created unreleased held slice, if any. */
  lastHeldSlice(): unknown | null {
    return this.sliced.lastHeldSlice();
  }

  /** Returns the number of stacked cut planes currently on a held slice handle (0 if invalid). */
  heldSliceCuts(handle: unknown): number {
    return this.sliced.heldSliceCuts(handle);
  }

  /**
   * Fires once when a sliced body finishes its 0.14 s pause and begins to slide apart: coils hanging gut ropes inside
   * the open cavity halves so they smoothly pay out as the halves separate, and schedules staggered cavity-origin
   * spills (loose gut strands, anatomically positioned abdominal/thoracic organs, and brain halves) in world time.
   */
  private spillSlice(e: SliceSpillEvent): void {
    const { plan, upper, lower, scale, headRadius, burn, seed } = e;
    const rnd = mulberry32((seed * 97 + 13) | 0);
    const now = this.ctx.time.elapsed;

    const slideDir = e.slide.clone();
    if (slideDir.lengthSq() < 1e-6) slideDir.set(1, 0, 0);
    else slideDir.normalize();
    const charRight = e.charRight.clone();
    if (charRight.lengthSq() < 1e-6) charRight.set(1, 0, 0);
    else charRight.normalize();
    const charForward = e.charForward.clone();
    if (charForward.lengthSq() < 1e-6) charForward.set(0, 0, 1);
    else charForward.normalize();
    const cutNorm = e.normal.clone();
    if (cutNorm.lengthSq() < 1e-6) cutNorm.set(0, 1, 0);
    else cutNorm.normalize();
    const t2 = new THREE.Vector3().crossVectors(cutNorm, slideDir);
    if (t2.lengthSq() < 1e-6) t2.copy(charForward);
    else t2.normalize();

    const cavityOf = (half: SliceSpillEvent['upper'], outPos: THREE.Vector3, outNorm: THREE.Vector3): boolean => {
      if (half.ragRoot && half.ragRoot.parent && half.ragBones && half.anchorBone >= 0) {
        const bone = half.ragBones[half.anchorBone];
        if (!bone) return false;
        bone.updateWorldMatrix(true, false);
        outPos.setFromMatrixPosition(bone.matrixWorld);
        outNorm.copy(half.side.capNormal).applyQuaternion(bone.getWorldQuaternion(_q)).normalize();
        return true;
      }
      if (!half.mesh.parent) return false;
      outPos.copy(half.side.capCenter).applyQuaternion(half.mesh.quaternion).add(half.mesh.position);
      outNorm.copy(half.side.capNormal).applyQuaternion(half.mesh.quaternion).normalize();
      return true;
    };

    const pulls = Gore4.liquid && upper.pullsFilm && lower.pullsFilm;
    if (pulls) {
      // Resolve both faces in their current poses. A held group may have moved.
      const a = upper.mesh, b = lower.mesh;
      const centre = _v.copy(upper.side.capCenter).applyQuaternion(a.quaternion).add(a.position);
      const other = _v2.copy(lower.side.capCenter).applyQuaternion(b.quaternion).add(b.position);
      if (centre.distanceToSquared(other) < 0.24 ** 2)
        this.pours.parting.join(a, b, centre.lerp(other, 0.5), cutNorm, (plan.region === 'head' ? 0.053 : 0.116) * scale);
    }

    // 1. Coiled hanging gut ropes anchored recessed inside the open cavity halves (+0.00 s, paying out over 0.26 s).
    for (let i = 0; i < plan.hangRopes; i++) {
      // Alternate upper & lower halves (for 3 ropes: upper, lower, upper; for 2: upper, lower).
      const isUpperHalf = i % 2 === 0;
      const half = isUpperHalf ? upper : lower;
      if (!half.mesh.parent) continue;
      half.mesh.updateWorldMatrix(true, false);
      const sideSign = i === 0 ? -0.85 : i === 1 ? 0.2 : 0.85;
      const lat = sideSign * 0.038 * scale;
      const fwd = (0.008 + (rnd() - 0.5) * 0.018) * scale;
      // Anchor recessed inside the open belly cavity (-capNormal points deeper into the cavity).
      _q.copy(half.mesh.quaternion).conjugate();
      _v5.copy(charRight).multiplyScalar(lat).addScaledVector(charForward, fwd).applyQuaternion(_q);
      _v5.add(half.side.capCenter).addScaledVector(half.side.capNormal, -0.025 * scale);
      // Inward direction points deeper into the cavity; spillDir eases out & slightly downward across the parting gap.
      const inwardDir = _v3.copy(half.side.capNormal).applyQuaternion(half.mesh.quaternion).negate().normalize();
      const spillDir = _v4.copy(slideDir).multiplyScalar(isUpperHalf ? 0.55 : -0.35)
        .addScaledVector(charForward, 0.55)
        .addScaledVector(charRight, sideSign * 0.22)
        .addScaledVector(_up, -0.35);
      if (spillDir.lengthSq() < 1e-6) spillDir.copy(charForward);
      else spillDir.normalize();
      this.ropes.hang(half.mesh, _v5, half.mesh, scale * (0.58 + rnd() * 0.18), undefined, {
        coiled: true,
        colon: i === 1,
        // Borrow the first fold for the pull across both moving seats.
        // pullsFilm excludes scripted executions and dry / seared pieces.
        opposite: i === 0 && upper.pullsFilm && lower.pullsFilm ? lower : undefined,
        spillDir,
        spillSpeed: 0.35 + rnd() * 0.2,
        payOut: 0.26,
        inwardDir,
      });
    }

    // 2. Staggered loose gut strands paying out from recessed inside the opening (+0.02..0.07 s).
    for (let i = 0; i < plan.spillRopes; i++) {
      const sign = i % 2 === 0 ? 1 : -1;
      const delay = 0.02 + i * 0.045;
      const lat = sign * (0.018 + rnd() * 0.022) * scale;
      const fwd = (0.005 + rnd() * 0.015) * scale;
      const speed = 0.34 + rnd() * 0.42;
      const vy = -0.08 + rnd() * 0.14;
      const ropeScale = scale * (0.82 + rnd() * 0.18);
      const ropeSeed = seed * 31 + i * 11 + 3;
      const host = i % 2 === 0 ? lower : upper;
      this.pendingSliceSpills.push({
        at: now + delay,
        run: () => {
          if (!cavityOf(host, _v, _v2)) return;
          // Recessed inside the open gut cavity behind the cut plane.
          const p = _v4.copy(_v)
            .addScaledVector(_v2, -0.018 * scale)
            .addScaledVector(charRight, lat)
            .addScaledVector(charForward, fwd);
          const vel = _v5.copy(slideDir).multiplyScalar(0.55)
            .addScaledVector(charForward, 0.55)
            .addScaledVector(charRight, sign * 0.28);
          if (vel.lengthSq() < 1e-6) vel.copy(t2);
          vel.normalize().multiplyScalar(speed);
          vel.y = vy;
          this.ropes.spill(p, vel, ropeScale, ropeSeed, {
            coilRadius: 0.022 * scale,
            payOut: 0.24,
          });
        },
      });
    }

    // 3. Staggered abdominal & thoracic organs emerging from their anatomical cavity seats (+0.03..0.12 s).
    let lungIdx = 0;
    for (let i = 0; i < plan.organs.length; i++) {
      const organ = plan.organs[i]!;
      const left = lungIdx === 0 && !!(plan.skipOrgans & (1 << Organ.lungL));
      const delay = 0.03 + i * 0.045;
      let anatRight = 0;
      let anatFwd = 0.015 * scale;
      let host: SliceSpillEvent['upper'] = lower;
      if (organ === 'liver') {
        anatRight = -0.055 * scale;
        anatFwd = 0.02 * scale;
        host = plan.region === 'waist' ? lower : upper;
      } else if (organ === 'stomach') {
        anatRight = 0.05 * scale;
        anatFwd = 0.015 * scale;
        host = lower;
      } else if (organ === 'heart') {
        anatRight = 0.025 * scale;
        anatFwd = 0.045 * scale;
        host = upper;
      } else {
        // lung
        const side = lungIdx++ % 2 === 0 ? -1 : 1;
        anatRight = side * 0.06 * scale;
        anatFwd = 0.01 * scale;
        host = upper;
      }
      const lateralSign = anatRight >= 0 ? 1 : -1;
      const speed = 0.30 + rnd() * 0.48;
      const vy = -0.08 + rnd() * 0.18;
      const spin = 2.2 + rnd() * 1.8;
      const rx = rnd() * 6.28, ry = rnd() * 6.28, rz = rnd() * 6.28;
      this.pendingSliceSpills.push({
        at: now + delay,
        run: () => {
          if (!cavityOf(host, _v, _v2)) return;
          // Start recessed inside the anatomical cavity seat, not floating in front of the skin.
          const p = _v4.copy(_v)
            .addScaledVector(_v2, -0.018 * scale)
            .addScaledVector(charRight, anatRight)
            .addScaledVector(charForward, anatFwd);
          const vel = _v5.copy(slideDir).multiplyScalar(0.55)
            .addScaledVector(charForward, 0.5)
            .addScaledVector(charRight, lateralSign * 0.35);
          if (vel.lengthSq() < 1e-6) vel.copy(t2);
          vel.normalize().multiplyScalar(speed);
          vel.y = vy;
          _q.setFromEuler(new THREE.Euler(rx, ry, rz));
          this.chunks.char = burn;
          const piece = this.chunks.spawn(organ, p.x, p.y, p.z, vel.x, vel.y, vel.z, ORGAN_SIZE[organ] * scale, _q, spin);
          piece?.inertia?.inherit(e.injuries, left);
          if (pulls && piece) {
            const anchor = host.ragBones?.[host.anchorBone] ?? host.mesh;
            this.pours.parting.join(anchor, piece, p, _v2, 0.037 * scale);
          }
          this.chunks.char = 0;
        },
      });
    }

    // 4. Staggered brain halves + small meat scraps spilling over the open cranium rim (+0.03..0.11 s).
    for (let i = 0; i < plan.brains; i++) {
      const sign = i % 2 === 0 ? -1 : 1;
      const delay = 0.03 + i * 0.055;
      const speed = 0.36 + rnd() * 0.36;
      const vy = 0.04 + rnd() * 0.09;
      const spin = 2.2 + rnd() * 1.8;
      const yaw = i === 0 ? 0.2 : Math.PI + 0.2;
      this.pendingSliceSpills.push({
        at: now + delay,
        run: () => {
          if (!cavityOf(lower, _v, _v2)) return;
          // Recessed inside the lower skull bowl so the brain tumbles over the bloody cranium rim.
          const p = _v4.copy(_v)
            .addScaledVector(_v2, -0.014 * scale)
            .addScaledVector(charRight, sign * 0.024 * scale)
            .addScaledVector(charForward, 0.008 * scale);
          const vel = _v5.copy(slideDir).multiplyScalar(0.62)
            .addScaledVector(charRight, sign * 0.38)
            .addScaledVector(charForward, 0.28);
          if (vel.lengthSq() < 1e-6) vel.copy(t2);
          vel.normalize().multiplyScalar(speed);
          vel.y = vy;
          _q.setFromAxisAngle(_up, yaw);
          this.chunks.char = burn;
          this.chunks.spawn('brain', p.x, p.y, p.z, vel.x, vel.y, vel.z, headRadius * 0.56, _q, spin);
          this.chunks.char = 0;
        },
      });
    }
    for (let i = 0; i < plan.meatScraps; i++) {
      const sign = i % 2 === 0 ? 1 : -1;
      const delay = 0.04 + i * 0.04;
      const speed = 0.4 + rnd() * 0.38;
      const vy = 0.02 + rnd() * 0.12;
      const sz = (0.018 + rnd() * 0.014) * scale;
      const spin = 3 + rnd() * 3;
      this.pendingSliceSpills.push({
        at: now + delay,
        run: () => {
          if (!cavityOf(lower, _v, _v2)) return;
          const p = _v4.copy(_v)
            .addScaledVector(_v2, -0.008 * scale)
            .addScaledVector(charRight, sign * 0.026 * scale);
          const vel = _v5.copy(slideDir).multiplyScalar(0.6)
            .addScaledVector(charRight, sign * 0.35)
            .addScaledVector(charForward, 0.25);
          if (vel.lengthSq() < 1e-6) vel.copy(t2);
          vel.normalize().multiplyScalar(speed);
          vel.y = vy;
          this.chunks.char = burn;
          this.chunks.spawn('meat', p.x, p.y, p.z, vel.x, vel.y, vel.z, sz, undefined, spin);
          this.chunks.char = 0;
        },
      });
    }
  }

  private tickPendingSliceSpills(): void {
    const q = this.pendingSliceSpills;
    if (q.length === 0) return;
    const now = this.ctx.time.elapsed;
    let w = 0;
    for (let i = 0; i < q.length; i++) {
      const item = q[i]!;
      if (now >= item.at) item.run();
      else q[w++] = item;
    }
    q.length = w;
  }

  // -------------------------------------------------------------------------------------------
  // Katana executions (katana.ts, sliced.ts). Single player only: nothing here is sent.
  // -------------------------------------------------------------------------------------------

  /**
   * The cut burst open (`sliceOpts.reveal`): a peel's base and tops, or the lowest piece of any other cut and the two
   * biggest off it, handed to `revealCut` with the cut's low end, the way out of it and up along it. The top that keeps his
   * head goes first.
   */
  private reveal(char: CharacterInstance, halves: readonly Half[], point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo, burn: number, machine: boolean): void {
    const peel = this.sliced.lastPeel;
    const n = _kOut.copy(normal).normalize();
    let base: Half;
    let tops: Half[];
    const up = new THREE.Vector3();
    const low = new THREE.Vector3();
    if (peel && halves.includes(peel.base)) {
      base = peel.base;
      tops = [...peel.tops];
      up.copy(peel.up);
      low.copy(peel.centre);
    } else {
      base = halves.reduce((a, b) => (b.side.origin.y < a.side.origin.y ? b : a));
      tops = halves.filter(h => h !== base).sort((a, b) => boxSize(b) - boxSize(a)).slice(0, 2);
      up.set(0, 1, 0);
      low.copy(point);
    }
    // Up along the cut, and level across it.
    up.addScaledVector(n, -up.dot(n));
    if (up.lengthSq() < 1e-4) up.set(0, 1, 0);
    up.normalize();
    const out = new THREE.Vector3().copy(n).setY(0);
    if (out.lengthSq() < 1e-4) out.copy(damage.dir).setY(0);
    out.normalize();
    const head = _kAt.setFromMatrixPosition(char.bones[HumanoidBone.head]?.matrixWorld ?? char.bones[0]!.matrixWorld);
    tops.sort((a, b) => _v.copy(a.side.origin).distanceToSquared(head) - _v.copy(b.side.origin).distanceToSquared(head));
    revealCut(
      { ctx: this.ctx, blood: this.blood, chunks: this.chunks, ropes: this.ropes, spurts: this.spurts }, char,
      { base, tops, low, out, up }, damage, burn >= FireTuning.sootFrom, machine,
    );
  }

  /**
   * Works his slice out ahead on these planes, one a frame, from his pose now (`SliceField.precut`). With `opts.hinge`, a
   * peel on the first plane (`PeelBuild`), as the kill with the same options will cut it; `vaporize` the energy blade's.
   */
  precut(char: CharacterInstance, planes: readonly CutPlane[], opts?: DamageInfo['sliceOpts'], vaporize = false): void {
    this.sliced.precut(char, planes, isMachine(char), opts, vaporize);
  }

  /** A thin cut line on a living man, three slow drips; `glow` the energy blade's orange seam. He is not hurt. */
  cutLine(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, glow = false, plates?: readonly THREE.Mesh[]): void {
    this.katana.cutLine(char, point, normal, glow, glow || isMachine(char) || this.fire.sooted(char), plates);
  }

  /**
   * One long opening in his belly from `from` to `to`, built as `blowOut` builds its own on the layer under the skin: three
   * craters along the line (apart enough that the wound list keeps them three) joined by a gash, the guts hanging out of it,
   * and meat and blood thrown the way the blade went (`damage.dir`). The body stays in one piece: nothing is cut off and the
   * waist is never torn. `damage.vaporize`: the edges burnt and glowing, sparks and embers, no blood and no guts.
   */
  tearOpen(char: CharacterInstance, from: THREE.Vector3, to: THREE.Vector3, damage: DamageInfo): void {
    if (isMachine(char) || !canCrawl(char) || char.severed.has('abdomen')) return;
    if (DevFlags.torsoRules && char.torsoTrauma) char.torsoTrauma.opened = true;
    char.root.updateMatrixWorld(true);
    const scale = char.rig.height / 1.85;
    const bone = HumanoidBone.spine;
    const plan = tearPlan(from, to, _v.setFromMatrixPosition(char.bones[bone]!.matrixWorld), scale, _tear);
    const dry = this.fire.sooted(char);
    if (WoundTuning.level > 0) {
      for (const c of plan.centres) {
        char.wound({ kind: WoundKind.crater, bone, point: c, dir: plan.inward, radius: plan.radius, depth: plan.depth, ragged: 1 });
      }
      char.wound({ kind: WoundKind.gash, bone, point: plan.mid, dir: plan.inward, radius: plan.gashRadius, depth: plan.depth * 0.6, ragged: 0.7, along: plan.along, length: plan.half });
    }
    const dir = _kDir.copy(damage.dir).normalize();
    const out = _kOut.copy(plan.inward).negate();
    if (damage.vaporize || dry) {
      // Cauterized, or cooked through: the lips of it burnt, embers and sparks where the blade went, nothing that bleeds.
      for (const c of plan.centres) {
        char.wound({ kind: WoundKind.burn, bone, point: c, dir: plan.inward, radius: plan.radius * 1.25, depth: 0.02, ragged: 0.5 });
        if (damage.vaporize) this.ctx.fx.sparks(c, dir, 8, 0xffb060);
        this.ctx.fx.embers(c, 3, 0.15);
      }
      if (damage.vaporize) this.ctx.render.lights?.flash(plan.mid, 0xffa860, 3, 3, 0.2);
      else this.ashPuff(plan.mid, 2);
      return;
    }
    // His guts out of it, as an opened belly's.
    if (this.ropes.hangingFrom(char.root) === 0) this.eviscerate(char, plan.mid, plan.inward);
    // What the blade carried out of him, along its way and a little out of the wound.
    this.chunks.char = this.burnOf(char);
    for (let i = 0; i < 6; i++) {
      const c = plan.centres[i % 3]!;
      randomInCone(_v4.copy(dir).addScaledVector(out, 0.5).normalize(), 0.4, _v5).multiplyScalar(rand(2.5, 5));
      _v5.y += rand(0.4, 1.6);
      this.chunks.spawn(i === 5 ? 'viscera' : 'meat', c.x, c.y, c.z, _v5.x, _v5.y, _v5.z, (i === 5 ? rand(0.05, 0.07) : rand(0.025, 0.05)) * scale);
    }
    this.chunks.char = 0;
    const { fx } = this.ctx;
    fx.bloodHit(plan.mid, dir, 1.4);
    fx.bloodSpray?.(plan.mid, dir, 0.8);
    this.blood.fan(plan.mid, dir, 1.4);
    this.blood.splatterAlong(plan.mid, dir, 5, 6, 0.55);
    this.blood.spray(plan.mid, dir, 10, 6, 0.4, 0.12);
    char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.45));
    this.surfaceBlood.bleedWound(char, { bone, point: plan.mid, tier: 2, normal: out, duration: 12, withSpurt: false, zone: 'belly' });
    if (plan.half >= 0.08) {
      this.surfaceBlood.bleedWound(char, { bone, point: plan.centres[0]!, tier: 2, normal: out, duration: 12, soak: 0.5, withSpurt: false, zone: 'belly:a' });
      this.surfaceBlood.bleedWound(char, { bone, point: plan.centres[2]!, tier: 2, normal: out, duration: 12, soak: 0.5, withSpurt: false, zone: 'belly:b' });
    }
  }

  /** A cut throat's spray along `dir` (katana.ts), and the wound soaking his front. A body burnt through puffs ash. */
  throatSpray(char: CharacterInstance, dir: THREE.Vector3, opts?: { beats?: number; reach?: number; vaporize?: boolean; pulse?: boolean }): void {
    if (isMachine(char)) return;
    const t = KatanaGoreTuning.throat;
    const vaporize = opts?.vaporize === true;
    const at = this.katana.throatOf(char, _kAt);
    if (!vaporize && this.fire.sooted(char)) {
      this.ashPuff(at, 2);
      return;
    }
    const pulse = opts?.pulse === true && !vaporize;
    this.katana.throatSpray(char, dir, opts?.beats ?? t.beats, opts?.reach ?? t.reach, vaporize, pulse);
    if (vaporize) {
      char.wound({ kind: WoundKind.burn, bone: HumanoidBone.neck, point: at, dir: _kOut.copy(dir).negate(), radius: 0.035, depth: 0.02, ragged: 0.5 });
      return;
    }
    // The wound soaks down his front and runs; the rope is the spray's own (katana.ts), so none here.
    if (pulse) this.pour(char);
    else this.surfaceBlood.bleedWound(char, { bone: HumanoidBone.neck, point: at, tier: 3, normal: dir, duration: 8, withSpurt: false, zone: 'throat' });
    char.setBloodiness(Math.max(char.bloodiness ?? 0, 0.3));
  }

  /**
   * A man left bleeding out on his knees (the katana disarm's pulse): the blood pours down his front. The cut throat bleeds,
   * and two more streams start just under it, either side, on his chest (own emitters: a wound within 6.5 cm on one bone is
   * one). Again on each heartbeat (`KatanaGore.onPulse`): each call on a bleeding wound starts fresh runs down him.
   */
  private pour(char: CharacterInstance): void {
    if (!char.root.parent) return;
    const g = KatanaGoreTuning.pour;
    const at = this.katana.throatOf(char, _kAt);
    const chest = char.bones[HumanoidBone.chest]!;
    chest.updateWorldMatrix(true, false);
    _kOut.set(0, 0, 1).transformDirection(chest.matrixWorld);
    this.surfaceBlood.bleedWound(char, { bone: HumanoidBone.neck, point: at.clone(), tier: 3, normal: _kOut, duration: 8, withSpurt: false, zone: 'throat' });
    const side = _kSide.set(1, 0, 0).transformDirection(chest.matrixWorld);
    for (const k of [-1, 1]) {
      _kPt.copy(at).addScaledVector(side, k * g.apart).addScaledVector(_kDown.set(0, -1, 0), g.below).addScaledVector(_kOut, g.out);
      this.surfaceBlood.bleedWound(char, {
        bone: HumanoidBone.chest, point: _kPt.clone(), tier: 3, normal: _kOut, duration: 8, withSpurt: false,
        zone: k < 0 ? 'throatR' : 'throatL', soak: g.soak, soakMost: g.soakMost,
      });
    }
  }

  /** The blood shake's line on the floor (katana.ts); `scorch` for the energy blade. */
  flickLine(from: THREE.Vector3, dir: THREE.Vector3, length: number, kind: 'blood' | 'scorch' = 'blood'): void {
    this.katana.flickLine(from, dir, length, kind);
  }

  // -------------------------------------------------------------------------------------------
  // Bodies stay shootable
  // -------------------------------------------------------------------------------------------

  damageCorpse(hit: CorpseHit, damage: DamageInfo): void {
    const target = hit.handle;
    const entry = hit.surface?.part;
    const { fx } = this.ctx;
    if (this.faces.detachAttached(target, damage)) return;
    // A fitted loose organ can take a further contact in its own material frame.
    if (this.chunks.burstHit(target, damage.dir, damage, hit.point)) return;
    damage.surface = hit.surface;
    if (target instanceof DeadBody || target instanceof LooseLimb) {
      // Several contacts can be collected before the first one cuts a limb or removes the body.
      if (target.sinking >= 0 || target.skip[hit.bone] !== 0) return;
      if (target instanceof DeadBody ? target.vapor >= 0 || this.owned.get(target.char) !== target : !this.limbs.includes(target)) return;
      if (damage.source === 'execute_deadWeight' && target instanceof LooseLimb &&
          target.archetype === 'juggernaut' && hit.bone === HumanoidBone.head) {
        // The player's hand still owns the rebound. Crumple the crown without
        // applying a second impulse or bursting the piece out of the grip.
        const { mesh, root } = target.piece;
        const src = mesh.geometry;
        const dent = dentedHelmet(src, mesh, 'slammed', 1);
        for (const layer of root.children) {
          if (layer instanceof THREE.SkinnedMesh && layer.geometry === src) layer.geometry = dent;
        }
        return;
      }
      const bones = target instanceof DeadBody ? target.char.bones : target.piece.bones;
      if (target instanceof DeadBody && hit.bone === HumanoidBone.head) this.dislodgeVisor(target.char, damage);
      let plate: CorpsePlate | undefined;
      let localPt: THREE.Vector3 | undefined;
      let localN: THREE.Vector3 | undefined;
      if (hit.surface && hit.surface.part !== -1) {
        const part = hit.surface.part;
        for (let i = 0; i < target.plates.length; i++) {
          const p = target.plates[i]!;
          if (p.hp <= 0 || !p.mesh.visible) continue;
          if (p.part === part || (part === -2 && p.helmet && p.bone === hit.bone)) {
            plate = p;
            localPt = hit.surface.point;
            localN = hit.surface.normal;
            break;
          }
        }
      } else if (!hit.surface && target.plates.length > 0) {
        for (let i = 0; i < target.plates.length; i++) {
          const p = target.plates[i]!;
          if (p.hp <= 0 || !p.mesh.visible || p.bone !== hit.bone) continue;
          if (p.contact?.(hit.point, damage.dir, _corpseLocalPt, _corpseLocalN)) {
            plate = p;
            localPt = _corpseLocalPt;
            localN = _corpseLocalN;
            break;
          }
        }
      }
      if (plate && localPt && localN) {
        if (hit.surface && hit.surface.part !== -1) {
          markKitImpact(this.ctx.render.decals, bones, target.info.rig, hit.bone, hit.surface, damage);
        } else {
          markPlateMesh(this.ctx.render.decals, plate.mesh, bones[0] ?? plate.mesh, localPt, localN, damage);
        }
        const res = plate.hit(damage, localPt, localN);
        if (target instanceof DeadBody && hit.bone === HumanoidBone.head) this.strikeVisor(target.char, damage);
        fx.impact(hit.point, hit.normal, 'armor');
        if (damage.type === 'slash') fx.sparks(hit.point, hit.normal, 12, 0xfff2cc);
        if (!res.broken) this.ctx.audio.play('impact_armor', { position: hit.point });
        if (!res.broken && res.through <= 0 && !damage.pierces) {
          this.wake(target);
          if (target.rag) this.push(target.rag, hit.bone, hit.point, _v.copy(damage.dir).multiplyScalar(forceOf(damage)));
          return;
        }
        // Plate broke or round penetrated: let remaining punch wound the flesh underneath.
        damage = { ...damage, amount: res.through > 0 ? res.through : damage.amount * 0.35, surface: undefined };
        if (hit.surface && (damage.type === 'bullet' || damage.type === 'pellet' || damage.type === 'slash')) {
          const mesh = target instanceof DeadBody ? target.char.mesh : target.piece.mesh;
          const skin = underPlate(mesh, target.info.rig, target.skip, damage);
          if (!skin) return;
          damage = onSkin(damage, skin);
          hit = { ...hit, ...skin, distance: hit.distance + skin.distance };
        }
      } else if (hit.surface && hit.surface.part !== -1) {
        markKitImpact(this.ctx.render.decals, bones, target.info.rig, hit.bone, hit.surface, damage);
        if (target instanceof DeadBody && hit.bone === HumanoidBone.head && hit.surface.part === -2) {
          this.shedShotGear(target.char, damage.dir);
        }
        if (target.rag && !target.rag.active) this.wake(target);
        if (target.rag) this.push(target.rag, hit.bone, hit.point, _v.copy(damage.dir).multiplyScalar(forceOf(damage)));
        fx.impact(hit.point, hit.normal, 'armor');
        this.ctx.audio.play('impact_armor', { position: hit.point });
        return;
      }
    } else if (hit.surface && hit.surface.part !== -1) {
      fx.impact(hit.point, hit.normal, 'armor');
      this.ctx.audio.play('impact_armor', { position: hit.point });
      return;
    }
    const machine = (target instanceof DeadBody && isMachine(target.char)) || (target instanceof LooseLimb && target.machine) || (target as { scrap?: boolean } | null)?.scrap === true;
    // Burnt past the soot line, the dead have no blood to give: a round knocks ash out of them.
    const dry = target instanceof DeadBody ? this.fire.sooted(target.char) : target instanceof LooseLimb ? this.fire.sooted(target.piece) : (target as { dry?: boolean } | null)?.dry === true;
    if (!machine && !dry && !damage.vaporize && (target instanceof DeadBody || target instanceof LooseLimb))
      this.pours.parting.strike(target instanceof DeadBody ? target.char.root : target.piece.root, hit.point, damage);
    if (machine) {
      fx.sparks(hit.point, damage.dir, 8);
    } else if (dry) {
      this.ashPuff(hit.point, 1, target instanceof DeadBody ? this.fire.heatOf(target.char) : target instanceof LooseLimb ? this.fire.heatOf(target.piece) : 0);
    } else if (damage.vaporize) {
      fx.sparks(hit.point, damage.dir, 6, 0xffb060);
    } else if (!isBlunt(damage.load)) {
      // Read the old film before the new contact refreshes it. Keep the
      // same drop counts and random draws. Set material sheds short flecks.
      const set = Gore6.aging && DevFlags.dryFlesh && WoundTuning.level > 0 &&
        (target instanceof DeadBody || target instanceof LooseLimb) && target.dry > 0 && !damage.source.startsWith('execute_')
        ? dryContact(target instanceof DeadBody ? target.char : target.piece, hit, target.dry) : 0;
      fx.bloodHit(hit.point, damage.dir, 0.8 - 0.55 * set);
      this.blood.spray(hit.point, damage.dir, 3, 7 - 4.6 * set, 0.4, 0.09 - 0.056 * set);
    }
    if (target instanceof DeadBody) {
      const { char } = target;
      if (damage.gib && damage.type === 'explosive') {
        this.gib(char, hit.point, forceOf(damage), damage);
        return;
      }
      // Legacy behaviour refreshed the whole body. New cuts carry their own clocks.
      if (!Gore4.aging && target.dry > 0 && !dry && !damage.vaporize && !isBlunt(damage.load)) {
        target.dry = 0;
        char.setDry?.(0);
      }
      if (target.rag && !target.rag.active) {
        this.wake(target);
        if (!filmHasSet(target.dry)) target.pooled = false;
        target.smearLeft = 3;
        target.smearAt.copy(target.rag.center);
      }
      // A round is motion the budget cannot see once the frame has been measured: dated from its waking alone, a corpse
      // under fire froze and woke every 0.6 s, leaving a pool each time. Capture whether it just started this frame so
      // same-frame shotgun pellets do not immediately cancel a headshot seize.
      const wasFreshThisFrame = target.freshAt === this.ctx.time.elapsed;
      target.freshAt = this.ctx.time.elapsed;
      const muscle = target.rag?.muscle;
      let drive = muscle?.collapse ?? null;
      // A round in the head of a body still on its feet drops it on this frame, and all of the round lands on the head:
      // nothing is left to carry it or flinch at it. Not with `?weight=0`, where it staggers on.
      if (WEIGHT_PASS && drive && hit.region === 'head') {
        target.rag!.goLimp();
        drive = null;
      } else if (!wasFreshThisFrame && hit.region === 'head' && !machine && (muscle?.seize || (muscle?.twitch ?? 0) > 0)) {
        // Mercy double-tap to the head silences an active post-mortem seize or decap twitch immediately.
        target.rag!.goLimp();
      }
      const frame = this.ctx.time.frame ?? this.ctx.time.elapsed;
      if (target.lastHitFrame !== frame) {
        target.lastHitFrame = frame;
        target.frameHitForce = 0;
        target.frameHitCount = 0;
      }
      target.frameHitCount++;
      const rawForce = corpseForce(char, damage, this.ctx.time.elapsed);
      const bodyCap = Math.max(rawForce, target.info.mass * 5.2);
      const force = Math.max(0, Math.min(rawForce, bodyCap - target.frameHitForce));
      target.frameHitForce += force;
      if (force > 0) {
        const dv = (force * DevFlags.force) / target.info.mass;
        if (drive?.balancer && target.rag) {
          // Dying on feet under DynamicBalancer: deliver 100% of impulse (45% local r x J + 55% whole-body momentum, no lift),
          // notify balancer for localized neuromuscular shock/buckle/clutch, matching beginCollapse without extra joint whip.
          // Skip legacy `muscle.struck()` pace-rushing so the balancer's own decay & shock drive the fall.
          const local = 0.45;
          target.rag.applyImpulse(hit.bone, hit.point, _v.copy(damage.dir).multiplyScalar(force * local));
          const maxSpeed = damage.ragdollTorque
            ? RagTuning.maxShoveSpeed + (RagTuning.maxBlastSpeed - RagTuning.maxShoveSpeed) * throwShare(damage.ragdollTorque)
            : RagTuning.maxShoveSpeed;
          target.rag.shove(_v.copy(damage.dir).multiplyScalar(force * (1 - local)), maxSpeed);
          if (damage.ragdollTorque) target.rag.applySpin(hit.bone, hit.point, damage.dir, damage.ragdollTorque);
          muscle?.onBalancerHit(hit.bone, hit.point, damage.dir, dv, hit.region);
        } else {
          // Legacy ghost-pinned collapse or limp ragdoll.
          const onBone = drive ? 1 - MuscleTuning.carryShare : 1;
          if (target.rag) this.push(target.rag, hit.bone, hit.point, _v.copy(damage.dir).multiplyScalar(force * onBone), GoreTuning.bodyLift, damage.ragdollTorque);
          if (drive) drive.carry(damage.dir, dv);
          if (target.frameHitCount <= 2) {
            const jolt = joltOf(force, target.info.mass);
            muscle?.struck(impactStrength(force, target.info.mass));
            muscle?.kick(damage.dir, impactStrength(force, target.info.mass) * MuscleTuning.corpseImpact);
            const burst = !!drive && !drive.alive && damage.type === 'bullet' && target.frameHitCount === 1 && drive.bullet();
            muscle?.jolt(hit.bone, hit.point, damage.dir, jolt, burst);
            const flinch = burst ? MuscleTuning.burstFlinch : MuscleTuning.collapseFlinch;
            drive?.flinch(hit.bone, damage.dir, flinch * joltOf(force, HUMAN_MASS), hit.point);
          }
        }
      }
      damage.bone = hit.bone;
      if (isBlunt(damage.load)) return;
      this.wounds.onBody(char, damage, damage.amount / CORPSE_HEALTH, hit.bone, hit.point);
      if (this.wounds.exitPlaced) crossPlates(char, target.plates, entry, damage, this.wounds);
      if (hit.bone === HumanoidBone.head && canStump(char) && !this.headReplaced(char)) {
        if (!DevFlags.underSkin || WoundTuning.level === 0) this.strikeVisor(char, damage);
        else if (this.faces.hit(char, damage, hit.point, this.wounds, true)) this.shedShotGear(char, damage.dir);
      }
      this.openFromHit(char, damage, hit.bone, hit.point);
      if (!machine && !dry) {
        // Handles stab holes (e.g. katana flurry into a dead trunk/limb) plus pouring wound blood without double-boring.
        this.emitWoundBleed(char, damage, hit.bone, hit.point, false);
        if (!damage.vaporize) {
          if (Gore4.aging && target.dry > 0) {
            // The local emitters above still paint the entry and exit. Skip
            // the general bloodiness boost, floor fan and long-lived bleeder.
            if (WoundTuning.level > 0 && damage.amount > 0 && !this.sealed.has(char) &&
                (damage.type === 'bullet' || damage.type === 'pellet' || damage.type === 'slash' || damage.type === 'explosive')) {
              (target.looseFilm ??= new LooseFilm()).open(char, hit, this.ctx.time.elapsed);
            }
          } else this.blood.onHit(char, damage, damage.amount / CORPSE_HEALTH, hit.bone, hit.point);
        }
      }
      this.corpseSound(hit.point, damage, machine, false, dry);
      // Damage on a bone counts toward the nearest severable joint at or above it.
      const defs = char.rig.bones;
      let b = hit.bone;
      while (b >= 0 && (!defs[b]!.severable || (!isLimbRound(damage) && /^(hand|foot)[LR]$/.test(defs[b]!.region)))) {
        b = defs[b]!.parent;
      }
      const dmgSlot = b >= 0 ? b : hit.bone;
      const head = b >= 0 && defs[b]!.region === 'head';
      // A partial head wound mounted this frame, or a head swelling to burst (`burstHead`): later rounds leave it be.
      const sameFramePartial = head && (target.partialHeadAt === this.ctx.time.elapsed || this.headGoing(char));
      if (!sameFramePartial) {
        target.damage[dmgSlot] = target.damage[dmgSlot]! + damage.amount * (damage.severMult ?? 1);
      }
      const lasts = b >= 0 && defs[b]!.region === 'abdomen' ? GoreTuning.corpseTrunkHealth : GoreTuning.corpseLimbHealth;
      // Count the pellets that hit before death too. Roll only when the volley first crosses
      // the threshold, even if the remaining pellets hit this body after the killing shot.
      const volley = head ? this.headPellets(char, damage) : 0;
      if (sameFramePartial) {
        // Keep the partial head wound mounted on this frame.
      } else if (head && !machine && (volley || damage.type === 'bullet')) {
        const threshold = Math.min(HEAD_VOLLEY, Math.max(2, Math.ceil(GoreTuning.headBurstDamage / damage.amount)));
        if (volley ? volley === threshold : target.damage[dmgSlot]! >= lasts) {
          target.damage[dmgSlot] = 0;
          const fitted = HEAD_PARTIAL_ENABLED && canStump(char) && target.partialHeadKind !== 'spike';
          const roll = target.partialHeadKind !== null
            ? (fitted && Math.random() < 0.35 ? 'partial' : 'burst')
            : roundTrauma(damage.type, true, damage.amount, fitted, Math.random(), headImpact(damage), volley);
          const result = localHeadOutcome(char, damage, roll, hit.point);
          if (result !== 'hole') this.headshot(char, damage, undefined, result);
        }
      } else if (b >= 0 && target.damage[dmgSlot]! >= lasts) {
        target.damage[dmgSlot] = 0;
        const jointRules = DevFlags.limbRules && !machine && canCrawl(char) && isLimbRound(damage);
        const cut = jointRules
          ? limbCut(char, b, damage, damage.amount * (damage.severMult ?? 1), lasts, this.ctx.time.frame ?? this.ctx.time.elapsed)
          : defs[b]!.region;
        if (cut) {
          if (jointRules) damage.bone = hit.bone;
          if (cut === 'strip') this.stripLimb(char, damage);
          else this.sever(char, cut, damage);
        }
      }
      // A downed living enemy is still the damage model's to open. Dead bodies keep the same accumulated trunk impacts.
      if (!target.down && !machine && DevFlags.torsoRules && DevFlags.gibbing
        && takesTorsoOpen(char, damage, hit.region, damage.amount, this.ctx.time.elapsed)) {
        damage.region = hit.region;
        damage.bone = hit.bone;
        this.blowOut(char, damage);
      }
    } else if (target instanceof LooseLimb) {
      if (target.sinking < 0) this.wake(target);
      const frame = this.ctx.time.frame ?? this.ctx.time.elapsed;
      if (target.lastHitFrame !== frame) {
        target.lastHitFrame = frame;
        target.frameHitForce = 0;
        target.frameHitCount = 0;
      }
      target.frameHitCount++;
      const rawLimbForce = forceOf(damage) * 0.4;
      const limbCap = Math.max(18, target.rag.mass * 9);
      const limbForce = Math.max(0, Math.min(rawLimbForce, limbCap - target.frameHitForce));
      target.frameHitForce += limbForce;
      if (limbForce > 0) {
        target.rag.applyImpulse(hit.bone, hit.point, _v.copy(damage.dir).multiplyScalar(limbForce));
        if (target.frameHitCount <= 2) {
          target.rag.muscle?.kick(damage.dir, impactStrength(limbForce / 0.4, target.info.mass) * MuscleTuning.corpseImpact);
        }
      }
      if (isBlunt(damage.load)) return;
      target.crawler?.kill();
      const open = !machine && !dry && !damage.vaporize;
      if (open) target.sealed = false;
      this.wounds.onLimb(target.piece, target.info, damage, hit.bone, hit.point, target.machine);
      // A piercing round bores through a loose limb too (stage 2b).
      const bore = DevFlags.openWounds && WoundTuning.level > 0 && !target.machine && !damage.vaporize ? boreOf(damage) : 0;
      if (bore > 0) target.piece.boreThrough?.(hit.bone, hit.point, damage.dir, bore * target.info.rig.height / 1.85, clamp((target.piece as { burn?: number }).burn ?? 0));
      if (open) {
        if (Gore6.aging && target.dry > 0 && damage.amount > 0 && WoundTuning.level > 0 && !damage.source.startsWith('execute_')) {
          (target.looseFilm ??= new LooseFilm()).open(target.piece, hit, this.ctx.time.elapsed);
        }
        const puff = puffOf(damage);
        if (puff >= 0) fx.bloodPuff?.(hit.point, damage.dir, puff, 0.85, damage.type === 'pellet' ? 'shotgun' : 'bullet');
      }
      target.health -= damage.amount * (damage.severMult ?? 1);
      this.corpseSound(hit.point, damage, machine, true, dry);
      if (target.health <= 0 && DevFlags.gibbing) this.burstLimb(target, damage);
    } else {
      this.sliced.damage(target, hit.point, _v.copy(damage.dir).multiplyScalar(forceOf(damage)));
      if (!machine && !dry && !damage.vaporize && !isBlunt(damage.load)) {
        const puff = puffOf(damage);
        if (puff >= 0) fx.bloodPuff?.(hit.point, damage.dir, puff, 0.9, damage.type === 'pellet' ? 'shotgun' : 'bullet');
      }
      this.corpseSound(hit.point, damage, machine, true, dry);
    }
  }

  /**
   * A round into the dead (corpse, loose limb, or sliced torso piece): always played strictly in 3D from the body itself,
   * never globally in 2D. Uses the new flesh bullet impacts (outside the crowded `flesh` landing family) so shooting dead
   * bodies stays crisp and meaty at any distance, with heavy impacts and wet spritz/squish when not burnt dry.
   */
  private corpseSound(at: THREE.Vector3, damage: DamageInfo, machine: boolean, limb: boolean, dry = false): void {
    const { audio, time } = this.ctx;
    const now = time.realElapsed;
    const heavy = damage.type === 'pellet' || damage.amount >= 55 || damage.force >= 25;
    if (!machine) {
      if (heavy && now - this.lastHardCorpse >= 1.1) {
        this.lastHardCorpse = now;
        audio.play('flesh_bullet_hard', {
          position: at,
          volume: limb ? 0.8 : 0.92,
          pitch: limb ? 1.06 : 0.96,
          pitchJitter: limb ? 0.1 : 0.08,
        });
        audio.play('flesh_bullet_impact', {
          position: at,
          volume: limb ? 0.55 : 0.65,
          pitch: limb ? 1.02 : 0.9,
          pitchJitter: limb ? 0.1 : 0.08,
        });
      } else {
        audio.play('flesh_bullet_impact', {
          position: at,
          volume: limb ? 0.85 : 1,
          pitch: limb ? 1.08 : heavy ? 0.9 : 0.96,
          pitchJitter: limb ? 0.1 : 0.08,
        });
      }
      if (!dry && now - this.lastCorpseSpritz >= 1.8) {
        this.lastCorpseSpritz = now;
        audio.play(limb || Math.random() < 0.35 ? 'blood_squish' : 'blood_spritz', {
          position: at,
          volume: limb ? 0.45 : 0.5,
          pitchJitter: 0.13,
        });
      }
      audio.play('corpse_body', { position: at, volume: limb ? 0.25 : 0.35, pitchJitter: limb ? 0.12 : 0.1 });
    }
    if (now - this.lastKnock < CORPSE_KNOCK_GAP || (!machine && !Object.hasOwn(WEAPONS, damage.source))) return;
    this.lastKnock = now;
    // A wreck is metal in the world: the plate under the world's voices, cut where a living machine's is.
    if (machine) audio.play('metal_clang', { position: at, volume: limb ? 0.36 : 0.45, pitch: limb ? 1.2 : 1, pitchJitter: 0.1, duration: 0.22 });
    // Less mass in a limb than a body, so higher and shorter.
    else audio.play('corpse_punch', { position: at, volume: limb ? 0.4 : 0.5, pitch: limb ? 1.5 : 1.3, pitchJitter: 0.08 });
  }

  /**
   * A loose limb destroyed outright: it comes apart into the pieces it is cut into at load (`cutLimbs`: two of the arm or
   * thigh, the forearm, the hand with its wrist or the boot with a shin in it), each from where that part of it lies, so
   * what flies adds up to the limb that was there. A top half goes as its chest's two pieces, its ribs, its head's kit and
   * its arms. Before, any of them became six lumps: a leg's 21 litres left 4.5 (the volume audit, docs/notes/gore.md).
   */
  private burstLimb(limb: LooseLimb, damage: DamageInfo): void {
    const c = limb.rag.center;
    // A burnt limb comes apart into burnt pieces, dry.
    const burn = limb.machine || !DevFlags.fire ? 0 : clamp(limb.piece.burn ?? 0);
    const dry = damage.vaporize || burn >= FireTuning.sootFrom;
    if (limb.machine) {
      this.ctx.audio.play('impact_armor', { position: c, volume: 0.85, pitch: 0.9, pitchJitter: 0.08 });
      this.ctx.fx.sparks(c, damage.dir, 14);
    } else {
      const isHead = limb.info.rig.bones[limb.rootBone]?.region === 'head';
      if (isHead || Math.random() < 0.65) {
        this.ctx.audio.play('head_burst', { position: c, volume: 0.95, pitch: isHead ? 1 : 1.08, pitchJitter: 0.09 });
      } else {
        this.ctx.audio.play('torso_gib', { position: c, volume: 0.95, pitch: 1.08, pitchJitter: 0.08 });
      }
      if (Math.random() < (isHead ? 0.7 : 0.4)) {
        this.ctx.audio.play('skull_fragments', { position: c, volume: 0.72, pitch: isHead ? 1 : 1.08, pitchJitter: 0.1, delay: 0.03 });
      }
      if (!dry) this.ctx.audio.play('blood_splash', { position: c, volume: 0.85, pitchJitter: 0.1, delay: 0.04 });
    }
    if (dry) this.ashPuff(c, 2, this.fire.heatOf(limb.piece));
    else if (!limb.machine && limb.rag.mask[CHEST] === 1 && limb.skip[CHEST] !== 1) {
      // A severed crawling torso totally gibbed: full billowing blood detonation like a pasted body.
      this.ctx.fx.bloodPuff?.(c, damage.dir, 1, 1.15, 'gib');
      this.ctx.fx.bloodHit(c, damage.dir, 1.8);
      this.gush(c, damage.dir, 1, 18, 7, 0.04, 1.2, 1.6, 0.14);
    } else if (!limb.machine) {
      const isHead = limb.info.rig.bones[limb.rootBone]?.region === 'head';
      this.ctx.fx.bloodPuff?.(c, damage.dir, 0.75, 1.05, isHead ? 'headburst' : 'limb');
      this.ctx.fx.bloodHit(c, damage.dir, 1.4);
      this.gush(c, damage.dir, 1, 8, 5.4, 0.029, 0.95, 1.1, 0.06);
    }
    this.chunks.char = burn;
    const parts = limb.machine ? 0 : this.throwParts(limb, damage, burn);
    for (let i = 0; i < (parts > 0 ? 4 : 6); i++) {
      scatter(damage.dir, 5, 4, 6, _v);
      // A limb coming apart throws its bones as the kit's pieces (gore overhaul 2c), not as the one plain splinter.
      const kind = limb.machine ? 'scrap' : i >= 2 ? 'meat' : !DevFlags.boneShards ? 'bone' : i === 0 ? 'boneShaft' : 'boneSliver';
      this.chunks.spawn(kind, c.x, c.y, c.z, _v.x, _v.y, _v.z, parts > 0 ? rand(0.03, 0.05) : rand(0.04, 0.08));
    }
    this.chunks.char = 0;
    if (!limb.machine && !dry) this.blood.stainBelow(c, 0.8);
    // A top half's guts stay in the world when it goes: they drop where they hang, free.
    this.ropes.drop(limb.piece.root, _v.copy(damage.dir).multiplyScalar(2.5).setY(3));
    this.removeLimb(limb);
  }

  /** Throws the kit's pieces of whatever `limb` still has, from where each lies. Returns how many. */
  private throwParts(limb: LooseLimb, damage: DamageInfo, burn = 0): number {
    let kit = this.kits.get(limb.archetype);
    if (!kit) {
      this.warmArchetype(limb.archetype, false, false);
      kit = this.kits.get(limb.archetype);
    } else if (kit.limbs.length === 0) {
      this.cutLimbs(limb.archetype, kit);
    }
    if (!kit) return 0;
    const has = (b: number): boolean => limb.rag.mask[b] === 1 && limb.skip[b] !== 1;
    const src = { bones: limb.piece.bones, rig: limb.info.rig };
    let missing = 0;
    for (const [, lower, end] of KIT_LIMBS) {
      if (has(lower) && !has(end)) missing |= 1 << end;
    }
    const surface = fragmentSurface(limb.piece, missing);
    const gone = missingAnatomy(limb.piece);
    limb.piece.root.updateMatrixWorld(true);
    let n = 0;
    kit.limbs.forEach((parts, li) => parts.forEach((part, k) => {
      if (!has(part.bone)) return;
      placeAt(src, part.bone, part.side.origin, _v3, _q);
      scatter(damage.dir, 3, 2.5, 5, _v);
      const fragment = this.chunks.spawn(`part:${limb.archetype}:${li}:${k}`, _v3.x, _v3.y, _v3.z, _v.x, _v.y + 1.5, _v.z, 1, _q, 12, 0, surface);
      if (fragment && part.bone === limb.rootBone && !damage.vaporize)
        this.pours.parting.fragment(limb.piece.bones[part.bone]!, fragment);
      n++;
    }));
    // A top half: the chest in its two pieces, the ribcage, two organs, and the head in the pieces a burst head is.
    const skin = this.kitSkin.get(limb.archetype);
    if (has(CHEST) && skin) {
      for (const piece of kit.crack3) {
        if (piece.bone !== HumanoidBone.chest) continue;
        placeAt(src, piece.bone, piece.side.origin, _v3, _q);
        scatter(damage.dir, 2.5, 2, 4, _v);
        const half = this.sliced.throwPiece(piece.side, skin, _v3, _q, _v.setY(_v.y + 2), 6, burn);
        dressFragment(half.mesh, piece.side.origin, surface);
        n++;
      }
      const chest = limb.piece.bones[CHEST]!;
      chest.getWorldQuaternion(_q);
      _v3.setFromMatrixPosition(chest.matrixWorld);
      const scale = limb.info.rig.height / 1.85;
      this.chunks.burstRibs(_v3, _q, scale, damage.dir, ['ribsUL', 'ribsUR', 'sternum', 'spine'], 2);
      for (const organ of ['lung', 'heart'] as const) {
        scatter(damage.dir, 3, 2.5, 5, _v);
        const id = organ === 'lung' ? (gone & (1 << Organ.lungL) ? Organ.lungR : Organ.lungL) : Organ.heart;
        if (gone & (1 << id)) continue;
        const loose = this.chunks.spawn(organ, _v3.x, _v3.y + 0.05, _v3.z, _v.x, _v.y + 1.5, _v.z, ORGAN_SIZE[organ] * scale, undefined, 9);
        loose?.inertia?.inherit(limb.injuries, id === Organ.lungL);
      }
      const neck = limb.info.severBone.get('head');
      const head = neck === undefined ? undefined : limb.info.children[neck]![0] ?? neck;
      if (head !== undefined && has(head) && !folded(limb.piece, head)) {
        _v4.setFromMatrixPosition(limb.piece.bones[head]!.matrixWorld);
        limb.piece.root.getWorldQuaternion(_q2);
        this.chunks.burstHead(_v4, _q2, (limb.info.rig.bones[head]!.hit?.radius ?? 0.1) * 1.15, damage.dir, undefined, gone);
      }
    }
    return n;
  }

  private removeLimb(limb: LooseLimb): void {
    this.hanging.drop(limb);
    this.unbakeLimb(limb);
    limb.rag.destroy();
    this.stopLimbEmitters(limb);
    this.fire.forget(limb.piece);
    this.mess.woke(limb.piece as never);
    this.mess.forgetLimb(limb);
    this.pours.parting.forget(limb.piece.root);
    limb.piece.release();
    const at = this.limbs.indexOf(limb);
    if (at >= 0) this.limbs.splice(at, 1);
  }

  pin(hit: CorpseHit, anchor: THREE.Vector3): void {
    const target = hit.handle;
    if (!(target instanceof DeadBody) && !(target instanceof LooseLimb)) {
      this.sliced.pin(target, hit.point, anchor);
      return;
    }
    const rag = target.rag;
    if (!rag || target.stakes.length >= MAX_STAKES) return;
    this.wake(target);
    if (rag.muscle?.collapse && !rag.muscle.collapse.alive) {
      rag.muscle.giveUp();
      if (target instanceof DeadBody) target.holding = false;
    } else {
      rag.muscle?.dropNow();
    }
    const stake = { bone: hit.bone, anchor: anchor.clone() };
    target.stakes.push(stake);
    this.pins.push({ target, stake, until: this.ctx.time.elapsed + 0.3 });
  }

  /** Whether a frozen chain can wake without another having to freeze for it. */
  private hasRoom(target: PinTarget): boolean {
    let live = 0;
    if (target instanceof DeadBody) {
      for (const b of this.bodies) if (b.rag?.active && b.sinking < 0 && !kept(b)) live++;
      return live < GoreTuning.maxRagdolls;
    }
    for (const l of this.limbs) if (l.rag.active && l.sinking < 0) live++;
    return live < GoreTuning.maxLiveLimbs;
  }

  /** Thaws a frozen chain, stakes and all. */
  private wake(target: PinTarget): void {
    const rag = target.rag;
    if (!rag || rag.active) return;
    if (target instanceof LooseLimb) {
      this.unbakeLimb(target);
      target.wokeAt = this.ctx.time.elapsed;
    }
    rag.wake();
    this.mess.woke((target instanceof DeadBody ? target.char : target.piece) as never);
    if (target instanceof DeadBody) target.freshAt = this.ctx.time.elapsed;
    const mat = target instanceof DeadBody ? ragdollMaterialOf(target.char.archetype) : target.material;
    if (mat !== 'machine') {
      rag.nextRustleAt = this.impacts.rustle(
        mat === 'armored' ? 'gear' : 'rustle', 0.48, rag.center, mat, rag.nextRustleAt, 0.35,
      );
    }
    for (const stake of target.stakes) this.nail(rag, stake);
    // A hanging head and the body it hangs from wake together (`wake` returns at once for one already awake).
    if (target instanceof DeadBody) {
      const hung = this.hanging.limbOn(target.char);
      if (hung) this.wake(hung);
    } else {
      const char = this.hanging.charOf(target);
      const trunk = char ? this.owned.get(char) : undefined;
      if (trunk) this.wake(trunk);
    }
    this.enforceBudget(target);
  }

  /** Ties the struck bone to the wall. The point it hangs from is wherever the bone is right now. */
  private nail(rag: Rag, stake: Stake): void {
    const { physics } = this.ctx;
    const part = rag.partFor(stake.bone);
    part.body.translation(part.p);
    part.body.rotation(part.q);
    _v2.copy(stake.anchor).sub(part.p).applyQuaternion(_q.copy(part.q).conjugate());
    const joint = physics.world.createImpulseJoint(
      physics.R.JointData.spherical(_v2, stake.anchor), part.body, physics.anchorBody, true,
    );
    joint.setContactsEnabled(false);
    stake.joint = joint;
  }

  /** The stake is on its way: drag the struck bone to the anchor, then lock it there. */
  private updatePins(): void {
    const now = this.ctx.time.elapsed;
    for (let i = this.pins.length - 1; i >= 0; i--) {
      const pin = this.pins[i]!;
      const rag = pin.target.rag;
      if (!rag?.active) {
        this.pins.splice(i, 1);
        continue;
      }
      const part = rag.partFor(pin.stake.bone);
      part.body.translation(part.p);
      _v.copy(pin.stake.anchor).sub(part.p);
      const dist = _v.length();
      if (dist < 0.12) {
        this.nail(rag, pin.stake);
        this.pins.splice(i, 1);
        continue;
      }
      if (now >= pin.until) {
        // Only nail on timeout when the part actually reached the anchor; otherwise cancel so no multi-meter rigid lever forms.
        if (dist <= 0.45) {
          this.nail(rag, pin.stake);
        } else {
          const si = pin.target.stakes.indexOf(pin.stake);
          if (si >= 0) pin.target.stakes.splice(si, 1);
        }
        this.pins.splice(i, 1);
        continue;
      }
      _v.multiplyScalar(Math.min(26, dist / 0.05) / dist);
      part.body.setLinvel(_v, true);
      rag.pushed = true;
    }
  }

  /**
   * Wakes corpses caught in a blast and throws them. Physics.radialImpulse cannot do the throwing here: its
   * shape query only sees colliders from the last step, so anything woken just now is invisible to it. The
   * same goes for an enemy the blast killed a moment ago in this very frame.
   */
  blast(center: THREE.Vector3, radius: number, strength: number, band?: RadialBand): void {
    this.fabric.blast(center, radius, strength, band);
    this.flaps.blast(center, radius, strength);
    // The baked bodies it reaches are stood up to be thrown with the rest, the nearest few: the fireball covers the change.
    const inner = band ? band.inner : 0;
    for (let n = 0; n < 6 && this.farBodies.length > 0; n++) {
      let near: FarBody | null = null;
      let best = band ? Math.min(radius, band.outer) : radius;
      for (const f of this.farBodies) {
        const d = f.rag.center.distanceTo(center);
        if (f.sinking < 0 && d < best && d >= inner) {
          best = d;
          near = f;
        }
      }
      if (!near || !this.mayStand() || !this.standUp(near)) break;
    }
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      if (b.sinking < 0 && b.vapor < 0 && b.rag) this.throwFromBlast(b, b.rag, center, radius, strength, band);
    }
    // A limb cut off by this same blast already left with its own speed. Thrown again it crossed the map. A travelling
    // wave (`band`) cut it off a step or two ago, when its front got there, so there the limb must be older than that.
    const limbAge = band ? WAVE_LIMB_AGE : 0;
    for (let i = 0; i < this.limbs.length; i++) {
      const l = this.limbs[i]!;
      if (l.sinking < 0 && l.rag.age > limbAge) this.throwFromBlast(l, l.rag, center, radius, strength, band);
    }
    this.enforceBudget();
  }

  private throwFromBlast(target: PinTarget, rag: Rag, center: THREE.Vector3, radius: number, strength: number, band?: RadialBand): void {
    const distance = rag.center.distanceTo(center);
    if (distance > radius || (target instanceof DeadBody && target.down?.held)) return;
    // A bomb suit that is holding: a push, and he keeps his feet.
    if (target instanceof DeadBody && target.down) strength *= target.char.brace?.() ?? 1;
    // A travelling wave (Physics.radialBand) throws a body when its front gets there, and once: thrown, it flies on into
    // the wave's next band.
    if (band) {
      if (distance < band.inner || distance >= band.outer || rag.waveId === band.id) return;
      rag.waveId = band.id;
    }
    // Physics.radialImpulse throws a chain with no muscles itself, after this.
    rag.pushed = true;
    // With no room a wake only swaps places with a chain already moving, and that one comes back at rest.
    if (!rag.active && !this.hasRoom(target)) return;
    // On its feet on its muscles for good (stage 4b), the edge of a blast only loosens it and pushes it: it costs it what
    // the blast reaches it with, as a share of a full throw (`StandTuning.blastCost`), and only one it cannot stand
    // (nothing left to stand with) takes it off its feet. Anything heavier is the damage model's knockdown.
    const stand = target instanceof DeadBody && target.down?.led ? rag.muscle?.collapse?.stand : null;
    if (stand && DevFlags.alwaysOn) {
      const share = clamp((strength * (1 - distance / radius)) / MuscleTuning.blastFull);
      stand.hit(share * StandTuning.blastDv, 0);
      stand.budget -= share * StandTuning.blastCost;
      if (stand.budget > StandTuning.spent) {
        rag.muscle?.collapse?.stance?.hit(_v.copy(rag.center).sub(center).normalize(), share * StandTuning.blastDv);
        rag.radialImpulse(center, radius, strength * StandTuning.blastPush);
        return;
      }
    }
    // A chain that has already stepped is in the query structures, so Physics finds it, but what it applies from
    // inside that query is lost (see `docs/notes/gore.md`). The muscle layer throws its own, along one line.
    // A wave's band throws every chain itself, whole: Physics leaves ragdolls alone then.
    if (band || !rag.active || rag.age <= 0 || rag.muscle) {
      this.wake(target);
      rag.radialImpulse(center, radius, strength, band?.top);
    }
    // Thrown again, it starts its fall again: on the time from its death the ragdoll budget froze a body a second grenade
    // had thrown 2 m up.
    if (target instanceof DeadBody) target.freshAt = this.ctx.time.elapsed;
    // A living body it catches stumbling leaves its feet with the blast; a dead collapsing body drops immediately.
    if (rag.muscle?.collapse && !rag.muscle.collapse.alive) {
      rag.muscle.giveUp();
      if (target instanceof DeadBody) target.holding = false;
    } else {
      rag.muscle?.loseFooting('thrown');
      rag.muscle?.dropNow();
    }
    rag.muscle?.reflex?.thrown();
    if (target instanceof DeadBody && target.down) {
      if (target.down.standing || target.down.led) {
        target.down.standing = false;
        target.down.led = false;
        rag.living(false);
      }
      target.down.landed = false;
    }
    const reach = strength * (1 - distance / radius);
    // The throw is shared out by mass already, but the limbs' spin was not: a Juggernaut's hands went five times as fast as
    // its hips. A loose limb has no trunk to go with, and its `info` is the whole body's, so it spins as it did.
    const spin = target instanceof DeadBody ? massShare(rag.info.mass, MuscleTuning.blastMassExp) : 1;
    _v.copy(rag.center).sub(center);
    rag.muscle?.kick(_v, clamp(reach / MuscleTuning.blastFull) * spin);
    // Nearby blasts also scorch, dent, and tear surviving armor plates off dead bodies.
    if (target instanceof DeadBody && !target.down && target.plates.length > 0) {
      const plateStrength = clamp(reach / 180, 0, 2);
      if (plateStrength >= 0.15) {
        if (_v.lengthSq() > 1e-6) _v.normalize();
        else _v.set(0, 1, 0);
        for (let i = 0; i < target.plates.length; i++) {
          target.plates[i]!.blast?.(plateStrength, _v);
        }
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  /**
   * The blood and the bared flesh on the dead dry where they lie, as the blood on the floor round them does
   * (`DryTuning`, shared with the loose pieces' own drying in cooked.ts): from 14 s at rest, over 75 s more, in six steps,
   * each one write to the body's skin. Movement and new openings leave this clock running.
   */
  private dryTheDead(now: number): void {
    if (Gore4.aging && DevFlags.dryFlesh) {
      // Avoid uploading a whole heap on the same frame. The saved body may
      // refer to a character now in use by someone else. Only touch its slot.
      for (let n = Math.min(3, this.farBodies.length); n > 0; n--) {
        if (this.dryCursor >= this.farBodies.length) this.dryCursor = 0;
        const f = this.farBodies[this.dryCursor++]!;
        if (f.sinking >= 0 || f.was.dryFrom < 0 || f.was.dry >= 1) continue;
        const dry = dryStep(now, f.was.dryFrom);
        if (dry <= f.was.dry) continue;
        this.far.dry(f.slot, f.was.dry, dry);
        f.was.dry = dry;
      }
    }
    if (now < this.dryAt) return;
    this.dryAt = now + 0.5;
    if (!DevFlags.dryFlesh) return;
    for (const b of this.bodies) {
      if (b.down || b.sinking >= 0 || b.vapor >= 0 || b.dry >= 1 || reclaimed(b)) continue;
      if (b.rag?.active && (!Gore4.aging || b.dryFrom < 0)) continue;
      const dry = dryStep(now, Gore4.aging && b.dryFrom >= 0 ? b.dryFrom : b.freshAt);
      if (dry <= b.dry) continue;
      b.dry = dry;
      b.char.setDry?.(dry);
    }
    let farLimbs = 4;
    for (const l of this.limbs) {
      if (l.sinking >= 0 || (l.rag.active && (!Gore6.aging || l.dryFrom < 0)) || l.machine || l.dry >= 1 || (l.slot >= 0 && !Gore4.aging)) continue;
      const dry = dryStep(now, Gore4.aging && l.dryFrom >= 0 ? l.dryFrom : l.restedAt);
      if (dry <= l.dry) continue;
      if (l.slot >= 0) {
        if (farLimbs-- <= 0) continue;
        this.farLimbs.dry(l.slot, l.dry, dry);
      }
      l.dry = dry;
      l.piece.setDry?.(dry);
    }
  }
  private dryAt = 0;
  private dryCursor = 0;

  /** Active sliding ragdolls this frame, for continuous scrape loops in audio. Reused objects. */
  slidingRagdolls(): readonly RagdollSlide[] {
    return this.activeSlides;
  }

  /** Checks ground under a non-balancer CollapseDrive, updating `floorTo` or handing back / tripping on drops. */
  private checkCollapseFloor(walked: CollapseDrive, muscle: MuscleState): void {
    if (walked.stand?.led && !walked.balancer && DevFlags.alwaysOn) {
      // Led with feet on the real floor (stage 4b): a raycast under each foot, and the animation's foot stands on what
      // it finds. Only a drop no stair has (`StandTuning.floorStep`) under where its owner has it hands it back.
      if (!this.floorFeet(walked, muscle)) {
        if (walked.stand.support >= StandTuning.aimFrom) walked.stand.caught = true;
        else muscle.loseFooting('sunk');
      }
      const reflex = muscle.reflex;
      if (reflex) reflex.groundY = walked.ghost.y;
    } else if (walked.stand && !walked.balancer) {
      const stand = walked.stand;
      const reflex = muscle.reflex;
      // Led (stage 4a), its floor is where its owner walks it. Onto stairs or a ledge with its strength still good, it is
      // handed back to its animation there; weak, it trips, as before. (Feet on the real floor are stage 4b's.)
      if (stand.led && reflex) reflex.groundY = walked.ghost.y;
      if (!this.levelUnder(walked.ghost, stand.led ? walked.ghost.y : reflex?.groundY ?? walked.ghost.y)) {
        if (stand.led && stand.support >= StandTuning.aimFrom) stand.caught = true;
        else muscle.loseFooting('sunk');
      }
    }
  }

  /**
   * Runs right before `physics.step(dt)`:
   * Samples steered `led` bodies so `physics.step(dt)` tracks this frame's `steer()` target with zero 1-frame lag.
   */
  prePhysics(dt: number): void {
    if (dt <= 0 || this.bodies.length === 0) return;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      const rag = b.rag;
      if (!rag?.active || b.sinking >= 0 || b.vapor >= 0) continue;
      const walked = rag.muscle?.collapse;
      if (walked?.stand?.led && walked.steered && !walked.balancer && !reclaimed(b)) {
        this.checkCollapseFloor(walked, rag.muscle!);
        rag.muscle!.sampleCollapse(dt);
        walked.sampledThisFrame = true;
      }
    }
  }

  update(): void {
    const { time } = this.ctx;
    const dt = time.dt;
    const now = time.elapsed;
    const stepped = this.ctx.physics.stepped !== false;
    while (this.flashGround.length && this.mayStand()) {
      const f = this.flashGround.pop()!;
      const body = this.standUp(f);
      if (body) this.flashCorpse(body, -Fallout.slots-f.slot);
    }
    this.blood.resetBudget();
    this.warmLate();
    if (this.headsGoing.length > 0) this.burstHeadsDue(now);
    this.pastes.update(now, this.ctx.fx, this.finishPaste);
    // Last frame's shotgun blasts, a body at a time, as one or two swells each.
    this.wounds.flushPellets();
    tickFlesh(now);
    this.dryTheDead(now);
    this.impacts.frame();
    this.activeSlides.length = 0;
    this.updatePins();
    if (this.ysplits.count > 0) this.ysplits.update();
    const t = GoreTuning;

    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i]!;
      if (reclaimed(b)) {
        // Never release it: the instance may already be somebody else's enemy. It must not keep a corpse's still skeleton.
        b.rag?.destroy();
        this.retireEffects(b.char);
        this.mess.forget(b);
        this.owned.delete(b.char);
        this.bodies.splice(i, 1);
        continue;
      }
      if (b.sinking >= 0) {
        const k = (now - b.sinking) / t.sinkSeconds;
        if (k >= 1) {
          this.retireEffects(b.char);
          this.mess.forget(b);
          this.owned.delete(b.char);
          this.bodies.splice(i, 1);
          b.char.release();
          continue;
        }
        b.char.root.position.y = b.sinkFrom - t.sinkDepth * k * k;
        continue;
      }
      const rag = b.rag;
      if (b.vapor >= 0) {
        if (rag?.active) {
          rag.drive();
          if (dt > 0 && stepped) rag.measure(dt, t.calmSpeed, t.calmSpin);
        }
        this.burnAway(b, now);
        continue;
      }
      if (!rag?.active) continue;
      // Off its feet or dead, its legs meet the other bodies again (stage 4b, `Rag.living`).
      if (rag.livingLegs && !b.down?.led) rag.living(false);
      // Catching its balance, the ground has to go on being there, where its animation is walking it.
      // DynamicBalancer tracks per-foot ground height directly, so only the legacy kinematic ghost needs levelUnder.
      const walked = rag.muscle?.collapse;
      if (walked?.sampledThisFrame) {
        walked.sampledThisFrame = false;
      } else if (dt > 0 && walked) {
        // Fallback when `prePhysics` did not sample this collapse: run BEFORE `rag.drive()` so `readOff()` compares
        // last frame's ragdoll bones against last frame's animation pose (`t - dt` vs `t - dt`), and `rag.drive()`
        // immediately restores the fresh physics pose after `sampleCollapse` uses `char.bones` as scratch.
        this.checkCollapseFloor(walked, rag.muscle!);
        rag.muscle?.sampleCollapse(dt);
        walked.sampledThisFrame = false;
      }
      rag.drive();
      rag.muscle?.collapse?.legs?.draw();
      if (DevFlags.recovery === 'between' && b.down && (rag.muscle?.collapse?.legs || rag.muscle?.reflex?.shape)) {
        keepGunUp(b.char.bones, (b.char as { muzzle?: THREE.Object3D | null }).muzzle, rag.muscle.collapse?.stand?.led ? rag.muscle.collapse.ghost.y : rag.muscle.reflex!.groundY);
      }
      b.char.anim.settleGun?.();
      if (b.holding) this.fallen(b, now);
      if (dt > 0 && stepped) {
        rag.measure(dt, t.calmSpeed, t.calmSpin);
        if (b.char.roadContact && WoundTuning.level > 0) this.roadDrag.update(b.char, rag, this.ctx);
        rag.muscle?.sampleReflex(dt);
        rag.muscle?.sampleSeize(dt);
      }
      const bodyMat = ragdollMaterialOf(b.char.archetype);
      const canTransfer = bodyMat !== 'machine' && !this.sealed.has(b.char) && !this.fire.sooted(b.char);
      const bodyWet = canTransfer && !filmHasSet(b.dry);
      if (canTransfer && dt > 0 && stepped) {
        if (Gore6.landing && WoundTuning.level > 0) this.landings.update(b.char, rag, this.ctx, b.dry);
        // Even a dry glove can still pick up a *new* wet deposit.
        this.blood.contacts?.body(b.char, rag, this.surfaceBlood);
        if (b.looseFilm && !b.looseFilm.move(b.char, b.skip, this.blood, now, dt)) b.looseFilm = undefined;
      }
      // Head wounds get the groan on the lock itself. A clonic-only fall waits for the floor.
      const seizure = rag.muscle?.seize ?? rag.muscle?.reflex?.seize;
      if (seizure && !seizure.voiceCued && seizure.driving && seizure.phase !== 'fade'
        && seizure.age >= (seizure.kind === 'spine' || seizure.kind === 'shock' ? 0.65 : 0.14)) {
        seizure.voiceCued = true;
        if (bodyWet && !this.fire.flaming(b.char) && !this.headGoing(b.char) && !b.char.severed.has('head')) {
          this.ctx.events.emit('gore:seize', { char: b.char, position: rag.center, state: seizure });
        }
      }
      if (rag.muscle?.seize?.foleyPending) {
        rag.muscle.seize.foleyPending = false;
        if (bodyMat !== 'machine' && now >= rag.nextRustleAt) {
          const rustleKind = bodyMat === 'armored' ? 'gear' : 'rustle';
          rag.nextRustleAt = this.impacts.rustle(rustleKind, 0.32, rag.center, bodyMat, rag.nextRustleAt, 0.34);
        }
      }
      if (dt > 0 && stepped) this.hear(rag, bodyMat, bodyWet);
      if (Gore6.drag) {
        if (bodyWet && b.smearLeft > 0 && dt > 0 && stepped) this.dragContact.update(b, rag, this.ctx, this.blood);
      } else if (bodyWet && rag.speed > 1.2 && b.smearLeft > 0) {
        const moved = _v.copy(rag.center).sub(b.smearAt);
        moved.y = 0;
        if (moved.lengthSq() > BloodTuning.smearSpacing * BloodTuning.smearSpacing) {
          b.smearAt.copy(rag.center);
          b.smearLeft--;
          // Thrown hard, it leaves one long drag ahead of it in place of the next few marks.
          if (rag.speed > 3.2 && b.smearLeft > 3) {
            b.smearLeft -= 3;
            this.blood.drag(rag.center, moved.x, moved.z, clamp(rag.speed * 0.45, 1.4, 3.2), b.char);
          } else this.blood.bodySmear(rag.center, moved.x, moved.z, b.char);
        }
      }
      if (b.down) {
        b.down.center.copy(rag.center);
        const drive = rag.muscle?.collapse;
        const reflex = rag.muscle?.reflex;
        b.down.standing = drive?.alive === true;
        b.down.led = b.down.standing && drive!.stand?.led === true;
        b.down.strength = b.down.standing ? clamp(drive!.support) : 0;
        b.down.gap = rag.muscle?.balance.gap ?? 0;
        b.down.landed = reflex ? reflex.phase !== 'fall' : !b.down.standing && rag.calm > 0;
        b.down.groundY = reflex ? reflex.groundY : b.down.center.y;
        if (drive?.stand?.caught) this.handStanding(b, drive);
        else if (rag.muscle?.reflex?.ready && now >= b.down.retryAt) this.handBack(b);
        continue;
      }
      if (
        !b.pooled && !isMachine(b.char)
        && !this.fire.sooted(b.char) && !(DevFlags.burnLook && this.fire.flaming(b.char))
        && now >= b.nextPoolProbe && rag.speed <= 0.75 && rag.age >= 0.25 && !b.holding
      ) {
        this.startBodyDeathPool(b);
      }
      if (((rag.calm > t.settleTime && !rag.muscle?.seizing) || rag.age > (b.stakes.length > 0 ? t.maxPinnedSimTime : rag.muscle?.reflex?.throes ? ThroesTuning.maxSimTime : t.maxSimTime)) && !this.fire.curling(b.char)) this.freezeBody(b);
    }
    if (Gore4.balance && dt > 0 && stepped && this.bodies.length > 1) this.crowd.update(this.bodies, now, dt);
    // After every body's `rag.drive()` has updated `chest.matrixWorld` for the current frame.
    if (this.hanging.count > 0) this.hanging.update(char => this.owned.get(char), limb => this.limbs.includes(limb));
    this.capActiveSeizes();
    this.capThroes();
    // Over the ragdoll budget, what was too fresh or too fast to freeze is looked at again now it has been measured. With
    // `?mass=0` the budget was only ever kept when something died or woke, as before.
    if (MASS_PASS && this.over) this.budgetRagdolls();

    for (let i = this.limbs.length - 1; i >= 0; i--) {
      const l = this.limbs[i]!;
      if (l.sinking >= 0) {
        if (l.slot >= 0) continue; // Baked limbs sink together in `farLimbSweep` below.
        const k = (now - l.sinking) / t.sinkSeconds;
        if (k >= 1) {
          this.fire.forget(l.piece);
          this.mess.woke(l.piece as never);
          this.mess.forgetLimb(l);
          this.pours.parting.forget(l.piece.root);
          l.piece.release();
          this.limbs.splice(i, 1);
          continue;
        }
        l.piece.root.position.y = l.sinkFrom - 0.6 * k * k;
        continue;
      }
      if (!l.rag.active) continue;
      this.updateLimb(l, dt, stepped);
    }

    // Both sides have their final pose, including any freeze or release
    // this frame. Only live detail hosts can accept a compression.
    if (dt > 0 && stepped && WoundTuning.level > 0) this.landings.weigh(this.ctx);
    if (this.landings.pending) {
      for (const b of this.bodies) {
        if (!b.rag || b.sinking >= 0 || b.vapor >= 0 || isMachine(b.char) ||
            this.sealed.has(b.char) || this.fire.sooted(b.char)) continue;
        this.landings.receive(b.char, b.rag, b.dry);
      }
      for (const l of this.limbs) {
        if (l.sinking >= 0 || l.machine || l.sealed || this.fire.sooted(l.piece)) continue;
        this.landings.receive(l.piece, l.rag, l.dry);
      }
    }
    this.landings.end();

    if (this.farSweep >= 0) {
      const k = (now - this.farSweep) / t.sinkSeconds;
      if (k >= 1) {
        for (let i = this.farBodies.length - 1; i >= 0; i--) if (this.farBodies[i]!.sinking >= 0) this.removeFar(this.farBodies[i]!);
        this.farSweep = -1;
        this.far.lower(0);
      } else this.far.lower(t.sinkDepth * k * k);
    }
    if (this.farLimbSweep >= 0) {
      const k = (now - this.farLimbSweep) / t.sinkSeconds;
      if (k >= 1) {
        for (let i = this.limbs.length - 1; i >= 0; i--) {
          const l = this.limbs[i]!;
          if (l.slot >= 0 && l.sinking >= 0) {
            this.farLimbs.remove(l.slot);
            l.slot = -1;
            l.parent = null;
            this.fire.forget(l.piece);
            l.rag.destroy();
            this.pours.parting.forget(l.piece.root);
            l.piece.release();
            this.limbs.splice(i, 1);
          }
        }
        this.farLimbSweep = -1;
        this.farLimbs.lower(0);
      } else this.farLimbs.lower(0.6 * k * k);
    }
    this.mess.update();
    stepLoad(this.ctx, this.mess);
    // Apply the shielding pose after a living chain has written its physics pose.
    this.nuclear?.update(dt);
    this.updateBodyLod();
    // Prioritize visible recent contact within the existing detail caps.
    const eye = this.ctx.player?.position;
    if (eye) rankInsides(eye, DevFlags.insideCap, undefined, this.ctx.render?.camera);
    this.updateStumps();
    this.fire.update(dt);
    this.ropes.update(dt);
    this.surfaceBlood.update(dt);
    this.spills.update(dt);
    this.pours.update(dt);
    this.blood.update(dt);
    this.tracks.update(dt);
    this.chunks.update(dt);
    this.fabric.update(dt);
    // This frame's hits are all in: the edges they made, then what hangs from them.
    if (Gore13.solid && this.ctx.render?.camera) flushFlesh(this.ctx.render.camera.position, now, 2, o => { this.flaps.opened(o as unknown as FlapHost); this.loseGear(o); });
    this.flaps.update(dt);
    this.sliced.update(dt);
    this.katana.update();
    // After the ragdolls have posed their bodies: an arm kept in a tunnel through a head is laid there again.
    this.breaks.update(dt);
    this.canyon.update(dt);
    this.faces.update(dt, this.headReplaced);
    this.whip.update(dt);
    this.tickPendingSliceSpills();
    // After everything that flies has said where it is: the ribbons move on, and the spurts' layer draws them with its own.
    this.trail.update(dt);
    this.spurts.update(dt);
  }

  /** Nobody else sets a body's detail once it is dead, and one that died at a distance can be walked up to. */
  private updateBodyLod(): void {
    const n = this.bodies.length;
    if (n === 0) return;
    const playerPos = this.ctx.player?.position;
    if (!playerPos) return;
    this.lodAt = (this.lodAt + 1) % n;
    const body = this.bodies[this.lodAt]!;
    const { char } = body;
    const d = _v.setFromMatrixPosition(char.bones[0]!.matrixWorld).distanceTo(playerPos);
    // A settled body steps down sooner (mess.ts).
    char.setLod?.(this.mess.lodFor(body, d, GoreTuning.bodyLodNear, GoreTuning.bodyLodFar));
  }

  private updateLimb(l: LooseLimb, dt: number, stepped = true): void {
    const rag = l.rag;
    const t = GoreTuning;
    rag.drive();
    if (dt <= 0 || !stepped) return;
    rag.measure(dt, t.calmSpeed, t.calmSpin);
    // As fast as it would be going at full gravity, so a landing under the tempo dial splats and sounds as it did.
    const speed = rag.speed / rag.throwScale;
    const now = this.ctx.time.elapsed;
    const canCarry = !l.machine && !l.sealed && !this.fire.sooted(l.piece);
    const wetFlesh = canCarry && !filmHasSet(l.dry);
    if (Gore6.landing && canCarry && WoundTuning.level > 0) this.landings.update(l.piece, rag, this.ctx, l.dry);
    if (canCarry) this.blood.contacts?.body(l.piece, rag, this.surfaceBlood);
    if (canCarry && l.looseFilm && !l.looseFilm.move(l.piece, l.skip, this.blood, now, dt)) l.looseFilm = undefined;

    // A hard stop against anything means it just hit something: leave a splat there.
    if (l.prevSpeed - speed > 2.2) {
      // A burnt or machine limb is dry: it thuds and leaves no blood.
      if (wetFlesh) this.blood.stainBelow(rag.center, clamp(0.2 + l.prevSpeed * 0.04, 0.2, 0.55), 'blood', 1.4);
      if (!l.machine) this.ctx.audio.play('enemy_hit', { position: rag.center, volume: clamp(l.prevSpeed * 0.03, 0.05, 0.3), pitch: 0.6, pitchJitter: 0.1 });
    }
    l.prevSpeed = speed;

    if (wetFlesh && rag.age < 5) {
      // Follow the cut even while the limb spins. Interpolate by distance, retaining
      // the remainder across frames, and never bridge a teleport.
      const cut = _v.setFromMatrixPosition(l.piece.bones[l.rootBone]!.matrixWorld);
      const velocity = rag.parts[0]!.v;
      if (rag.age < 3.5) {
        const distance = cut.distanceTo(l.lastPos);
        const spacing = 0.45;
        if (distance < spacing * 4) {
          for (let d = spacing - l.trail; d <= distance && distance > 0; d += spacing) {
            _v2.lerpVectors(l.lastPos, cut, d / distance);
            this.blood.droplet(_v2.x, _v2.y, _v2.z, velocity.x * 0.15, velocity.y * 0.15, velocity.z * 0.15, rand(0.05, 0.11));
          }
          l.trail = (l.trail + distance) % spacing;
        } else l.trail = 0;
        l.lastPos.copy(cut);
      }
      if (l.ribbon && speed > TrailTuning.minSpeed && rag.age < TrailTuning.seconds) {
        this.trail.feed(l.ribbon, l, cut, velocity);
      }
      if (speed < 1.5 && now >= l.dripAt) {
        l.dripAt = now + rand(0.18, 0.4);
        this.blood.droplet(cut.x, cut.y, cut.z, 0, -0.5, 0, rand(0.03, 0.06));
      }
    }
    const crawler = l.crawler;
    if (crawler?.alive) {
      const player = this.ctx.player?.position;
      if (player?.isVector3 === true) crawler.setTarget(player);
      if (now >= crawler.ends) crawler.kill();
      // The drag marks the floor all the way along.
      l.smear += _v.copy(rag.center).sub(l.smearAt).length();
      l.smearAt.copy(rag.center);
      if (wetFlesh && l.smear > BloodTuning.smearSpacing) {
        l.smear = 0;
        this.blood.bodySmear(rag.center, crawler.target.x - rag.center.x, crawler.target.z - rag.center.z, l.piece, true);
      }
      return;
    }
    this.hear(rag, l.material, wetFlesh);
    // A head still hanging by its neck sleeps when he does (`freezeBody`), never by itself.
    if (this.hanging.charOf(l) || now < l.heldUntil) return;
    if (rag.calm > t.settleTime || rag.age > (l.stakes.length > 0 ? t.maxPinnedSimTime : t.maxSimTime)) this.freezeLimb(l);
  }

  /** Fast check for whether an impact point sits on or against another corpse (corpse-pile flesh thud). */
  private onCorpseHeap(rag: Rag, at: THREE.Vector3): SurfaceKind | undefined {
    const px = at.x, py = at.y, pz = at.z;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      const o = b.rag;
      if (!o || o === rag || b.sinking >= 0 || isMachine(b.char)) continue;
      if (o.resting) {
        const lo = o.restMin, hi = o.restMax;
        if (px >= lo.x - 0.18 && px <= hi.x + 0.18 && pz >= lo.z - 0.18 && pz <= hi.z + 0.18 && py >= lo.y - 0.12 && py <= hi.y + 0.28) {
          return 'flesh';
        }
      } else if (o.active) {
        const dx = px - o.center.x, dz = pz - o.center.z, dy = py - o.center.y;
        if (dx * dx + dz * dz < 0.52 && dy > -0.25 && dy < 0.48) return 'flesh';
      }
    }
    for (let i = 0; i < this.farBodies.length; i++) {
      const f = this.farBodies[i]!;
      const o = f.rag;
      if (o === rag || f.sinking >= 0 || !o.resting || isMachine(f.was.char)) continue;
      const lo = o.restMin, hi = o.restMax;
      if (px >= lo.x - 0.18 && px <= hi.x + 0.18 && pz >= lo.z - 0.18 && pz <= hi.z + 0.18 && py >= lo.y - 0.12 && py <= hi.y + 0.28) {
        return 'flesh';
      }
    }
    return undefined;
  }

  /** Spatial stutter guard: dampens and backs off repeated micro-hits at the same wall/corner spot. */
  private stutterScale(part: RagPart, now: number): number {
    if (now - part.lastImpactAt < 0.25 && part.p.distanceToSquared(part.lastImpactPos) < 0.08 * 0.08) {
      part.stutterCount++;
      if (part.stutterCount >= 3) return 0;
      return 0.5 ** part.stutterCount;
    }
    part.stutterCount = 0;
    return 1;
  }

  /** Reports a chain's impacts, loose motion foley, and sliding telemetry for this frame. */
  private hear(rag: Rag, material: RagdollMaterial, wet: boolean): void {
    // Track continuous horizontal skidding for the 3-slot scrape loop pool.
    if (rag.slideSpeed > 0.65 && this.activeSlides.length < this.slidePool.length) {
      const slot = this.slidePool[this.activeSlides.length]!;
      slot.id = rag.uid;
      slot.position.copy(rag.center);
      slot.speed = rag.slideSpeed;
      slot.material = material;
      slot.wet = wet;
      this.activeSlides.push(slot);
    }
    if (rag.muscle?.standing) return;
    const now = this.ctx.time.elapsed;
    const k = rag.throwScale;
    const massScale = clamp(rag.mass / HUMAN_MASS, 0.45, 2.2);

    // Loose movement foley: joint-limit snaps and cloth/gear rustles (never for machines).
    if (material !== 'machine') {
      if (rag.jointSnapPart && rag.jointSnapSpin > 8 && now >= rag.nextJointCrackAt) {
        rag.nextJointCrackAt = this.impacts.rustle(
          'joint', clamp((rag.jointSnapSpin - 7) / 14), rag.jointSnapPart.p, material, rag.nextJointCrackAt, 0.48,
        );
      } else if (rag.flopSpin > 3.2 && now >= rag.nextRustleAt) {
        const gear = material === 'armored' && (rag.flopSpin > 4.2 || (Gore6.foley ? this.rustle() : Math.random()) < 0.55);
        rag.nextRustleAt = this.impacts.rustle(
          gear ? 'gear' : 'rustle', clamp((rag.flopSpin - 3) / 10), rag.center, material, rag.nextRustleAt, 0.34,
        );
      }
    }

    const part = rag.thudPart;
    if (!part) return;
    const own = impactKind(rag.source.rig.bones[part.bone]!);
    // Combine scalar speed loss and gravity-compensated vector ΔP so wall slams and deflections register cleanly.
    const wholeImpulse = Math.max(rag.thud, rag.thudVector);
    const whole = wholeImpulse / rag.mass / k;
    const loose = rag.build.chainRoot !== 0;
    const meta = this.impactMeta;
    meta.material = material;
    meta.wet = wet;
    meta.massScale = massScale;
    meta.dir = rag.thudDir.lengthSq() > 1e-4 ? rag.thudDir : (part.dvDir.lengthSq() > 1e-4 ? part.dvDir : undefined);

    const stutter = this.stutterScale(part, now);
    if (stutter > 0) {
      meta.surface = this.onCorpseHeap(rag, part.p);
      let emitted = false;
      if (loose) {
        const next = this.impacts.land(own, whole, rag.thudSpeed / k, part.p, rag.nextThud, stutter, meta);
        emitted = next !== rag.nextThud;
        if (emitted) rag.nextThud = next + part.stutterCount * 0.12;
      } else if (own === 'body' || whole >= ImpactTuning.body.min) {
        const next = this.impacts.land('body', whole, rag.thudSpeed / k, part.p, rag.nextThud, stutter, meta);
        emitted = next !== rag.nextThud;
        if (emitted) rag.nextThud = next + part.stutterCount * 0.12;
      } else {
        const partLost = Math.max(rag.thud / part.mass, part.dv) / k;
        // Gate pure vector limb slaps on external chain ΔP so mid-air internal joint jitter never fires.
        if (rag.thud > 0 || rag.thudVector >= part.mass * part.dv * 0.25) {
          const next = this.impacts.land(own, partLost, rag.thudPartSpeed / k, part.p, rag.nextPartThud, stutter, meta);
          emitted = next !== rag.nextPartThud;
          if (emitted) rag.nextPartThud = next + part.stutterCount * 0.12;
        }
      }
      if (emitted) {
        part.lastImpactPos.copy(part.p);
        part.lastImpactAt = now;
      }
      if (wet && material !== 'machine' && !meta.surface && rag.slamSplatsLeft > 0 && now >= rag.nextSlamSplatAt) {
        const impact = Math.max(whole, part.dv / k);
        if (impact >= (loose ? 3.0 : 3.4)) {
          this.splatImpact(rag, part, impact, loose, meta.dir, now);
        }
      }
    }

    // Secondary distinct part impact on the same frame (e.g. chest + head or hand slapping a wall/floor together).
    const part2 = rag.thudPart2;
    if (!loose && part2 && part2 !== part && now >= part2.nextImpactAt && rag.thudPart2Dv / k >= 1.8) {
      const own2 = impactKind(rag.source.rig.bones[part2.bone]!);
      if ((own2 !== own || part2.p.distanceToSquared(part.p) > 0.32 * 0.32) && rag.thudVector >= part2.mass * rag.thudPart2Dv * 0.25) {
        const stutter2 = this.stutterScale(part2, now);
        if (stutter2 > 0) {
          meta.dir = rag.thudPart2Dir.lengthSq() > 1e-4 ? rag.thudPart2Dir : undefined;
          meta.surface = this.onCorpseHeap(rag, part2.p);
          const next2 = this.impacts.land(own2, rag.thudPart2Dv / k, rag.thudPart2Speed / k, part2.p, part2.nextImpactAt, stutter2 * 0.85, meta);
          if (next2 !== part2.nextImpactAt) {
            part2.nextImpactAt = next2 + part2.stutterCount * 0.12;
            part2.lastImpactPos.copy(part2.p);
            part2.lastImpactAt = now;
          }
        }
      }
    }
  }

  /** Self-contained xorshift PRNG for impact splatter jitter so global `Math.random()` stays unperturbed. */
  private slamRand(lo: number, hi: number): number {
    let x = this.slamRng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.slamRng = x;
    return lo + ((x >>> 0) / 4294967296) * (hi - lo);
  }

  /**
   * Paints spiky, directional blood splatter on walls (with vertical runs + floor splash below) and hard floor slams
   * whenever a wet ragdoll body or loose limb strikes world geometry violently. Zero hot-path allocations.
   */
  private splatImpact(
    rag: Rag,
    part: RagPart,
    impact: number,
    loose: boolean,
    awayDir: THREE.Vector3 | undefined,
    now: number,
  ): void {
    const decals = this.ctx.render?.decals;
    if (!decals || (!decals.big && !decals.splat)) return;

    // Reconstruct incoming velocity right before the physics step: v_before = v_after - Δv.
    _slamVel.copy(part.v);
    if (part.dv > 0.25 && part.dvDir.lengthSq() > 0.25) {
      _slamVel.addScaledVector(part.dvDir, -part.dv);
    }
    const inSpeed = _slamVel.length();
    if (awayDir && awayDir.lengthSq() > 0.25) {
      _slamDir.copy(awayDir).negate().normalize();
    } else if (inSpeed > 1) {
      _slamDir.copy(_slamVel).divideScalar(inSpeed);
    } else {
      return;
    }

    const phys = this.ctx.physics;
    _slamOrig.copy(part.p).addScaledVector(_slamDir, -0.25);
    let hit = phys.raycastInto(_slamOrig, _slamDir, 1.35, CG.World, _slamHit);
    if (!hit && inSpeed > 1) {
      _slamDir.copy(_slamVel).divideScalar(inSpeed);
      _slamOrig.copy(part.p).addScaledVector(_slamDir, -0.25);
      hit = phys.raycastInto(_slamOrig, _slamDir, 1.35, CG.World, _slamHit);
    }
    if (!hit) return;

    const pt = _slamHit.point;
    const n = _slamHit.normal;
    const isWall = Math.abs(n.y) < 0.65;
    if (!isWall && (n.y < 0.55 || impact < (loose ? 3.8 : 4.8))) return;

    rag.slamSplatsLeft--;
    rag.nextSlamSplatAt = now + (loose ? 0.14 : 0.18);

    if (isWall) {
      const t = clamp((impact - 3.4) / 10, 0, 1);
      const size = loose ? lerp(0.28, 0.52, t) : lerp(0.45, 0.82, t);
      const tl = Math.hypot(n.z, n.x);
      if (tl > 1e-4) _slamTan.set(-n.z / tl, 0, n.x / tl);
      else _slamTan.set(1, 0, 0);

      decals.big?.('sheet', _slamAt.set(pt.x, pt.y - size * 0.12, pt.z), n, size, _slamDir);
      decals.big?.('burst', pt, n, size * 0.78, _slamDir);

      // Spiky directional satellite streaks radiating out from the impact core along the wall.
      const sats = loose ? 3 : 4 + (t > 0.45 ? 1 : 0);
      for (let i = 0; i < sats; i++) {
        const ang = (i / sats) * Math.PI * 2 + this.slamRand(-0.4, 0.4);
        const rad = size * this.slamRand(0.26, 0.58);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        _slamAt.copy(pt).addScaledVector(_slamTan, ca * rad);
        _slamAt.y += sa * rad * 0.85;
        _slamVel.set(
          -n.x * 2.2 + _slamTan.x * ca * this.slamRand(4.5, 8.5),
          -n.y * 2.2 + sa * this.slamRand(4.0, 7.5),
          -n.z * 2.2 + _slamTan.z * ca * this.slamRand(4.5, 8.5),
        );
        decals.splat?.(_slamAt, n, this.slamRand(0.08, 0.18) * (loose ? 0.75 : 1), _slamVel, 'drop');
      }

      // Gravity runs dripping down the wall from the core.
      const runs = loose ? 2 : (t > 0.4 ? 4 : 3);
      for (let i = 0; i < runs; i++) {
        const frac = runs > 1 ? (i / (runs - 1) - 0.5) * 2 : 0;
        _slamAt.copy(pt).addScaledVector(_slamTan, frac * size * this.slamRand(0.18, 0.34));
        _slamAt.y += this.slamRand(-0.08, 0.10) * size;
        decals.run?.(_slamAt, n, size * this.slamRand(0.30, 0.48));
      }

      // Floor splash directly beneath the wall slam.
      _slamOrig.copy(pt).addScaledVector(n, 0.18);
      if (phys.raycastInto(_slamOrig, _down, 2.8, CG.World, _slamFloorHit) && _slamFloorHit.normal.y > 0.55) {
        const fp = _slamFloorHit.point;
        const fn = _slamFloorHit.normal;
        decals.big?.('burst', fp, fn, size * 0.56, n);
        const floorSats = loose ? 2 : 3;
        for (let i = 0; i < floorSats; i++) {
          const out = this.slamRand(0.12, size * 0.65);
          const lat = this.slamRand(-size * 0.45, size * 0.45);
          _slamAt.copy(fp).addScaledVector(n, out).addScaledVector(_slamTan, lat);
          _slamVel.set(
            n.x * this.slamRand(3.5, 6.5) + _slamTan.x * this.slamRand(-2, 2),
            -2.5,
            n.z * this.slamRand(3.5, 6.5) + _slamTan.z * this.slamRand(-2, 2),
          );
          decals.splat?.(_slamAt, fn, this.slamRand(0.07, 0.16), _slamVel, 'drop');
        }
        this.blood.addWetSpot(fp.x, fp.y, fp.z, Math.max(0.18, size * 0.35));
      }

      _slamOff.copy(pt).addScaledVector(n, 0.05);
      this.ctx.fx.bloodSpray?.(_slamOff, n, 0.45 + t * 0.45, false);
      this.ctx.fx.bloodHit?.(_slamOff, n, 0.9 + t * 0.8);
      return;
    }

    // Hard floor slam: spiky burst + directional fan along travel + radiating satellite streaks.
    const t = clamp((impact - 4.8) / 10, 0, 1);
    const size = loose ? lerp(0.28, 0.50, t) : lerp(0.48, 0.86, t);
    const horizSpeed = Math.hypot(_slamVel.x, _slamVel.z);
    if (horizSpeed > 0.6) {
      _slamHoriz.set(_slamVel.x / horizSpeed, 0, _slamVel.z / horizSpeed);
    } else {
      const a = this.slamRand(0, Math.PI * 2);
      _slamHoriz.set(Math.cos(a), 0, Math.sin(a));
    }
    _slamTan.set(-_slamHoriz.z, 0, _slamHoriz.x);

    // A late floor hit can arrive between two attacks. Keep its ink, spray and
    // sound off the game sequence and separate from the placement jitter above.
    const paint = Gore6.continuity ? this.slamPaint : undefined;
    decals.big?.('burst', pt, n, size * 0.85, _slamHoriz, false, paint);
    if (horizSpeed > 1.5) decals.big?.('fan', pt, n, size * 0.96, _slamHoriz, false, paint);

    const sats = loose ? 3 : 5 + (t > 0.4 ? 1 : 0);
    for (let i = 0; i < sats; i++) {
      const spread = horizSpeed > 1.5 ? this.slamRand(-0.95, 0.95) : (i / sats) * Math.PI * 2 + this.slamRand(-0.35, 0.35);
      const fwd = Math.cos(spread);
      const side = Math.sin(spread);
      const dist = size * this.slamRand(0.28, 0.72);
      const dx = _slamHoriz.x * fwd + _slamTan.x * side;
      const dz = _slamHoriz.z * fwd + _slamTan.z * side;
      _slamAt.set(pt.x + dx * dist, pt.y, pt.z + dz * dist);
      const spd = this.slamRand(4.5, 9.0) + Math.min(horizSpeed * 0.4, 4.0);
      _slamVel.set(dx * spd, -2.2, dz * spd);
      decals.splat?.(_slamAt, n, this.slamRand(0.08, 0.19) * (loose ? 0.75 : 1), _slamVel, 'drop', undefined, paint);
    }

    this.blood.addWetSpot(pt.x, pt.y, pt.z, Math.max(0.22, size * 0.45));
    _slamOff.copy(pt).addScaledVector(n, 0.04);
    this.ctx.fx.bloodSpray?.(_slamOff, n, 0.38 + t * 0.45, false, paint);
  }

  // -------------------------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------------------------

  clear(): void {
    this.flashGround.length = 0;
    this.nuclear?.clear();
    this.activeSlides.length = 0;
    this.pastes.clear(char => this.retireEffects(char));
    this.headsGoing.length = 0;
    this.held.forget();
    this.wounds.clearPellets();
    for (const b of this.bodies) {
      const ground = b.rag?.muscle?.reflex?.groundY ?? 0;
      b.rag?.destroy();
      this.mess.forget(b);
      if (!b.down) b.char.release();
      else if (b.char.root.parent) {
        // The living are not ours to release. Whoever owns it finds it upright on the ground and getting up.
        const hipOff = b.char.rig.bones[0]?.offset;
        b.char.root.position.y = ground;
        b.char.root.rotation.set(0, 0, 0);
        if (b.char.bones[0]) {
          b.char.bones[0].position.set(hipOff ? hipOff[0] : 0, hipOff ? hipOff[1] : 0, hipOff ? hipOff[2] : 0);
          b.char.bones[0].quaternion.identity();
        }
        b.char.root.updateMatrixWorld(true);
        b.char.anim.getUp?.('prone', 0, 0);
      }
    }
    this.bodies = [];
    this.owned.clear();
    this.charBleed = new WeakMap();
    this.sealed = new WeakSet();
    this.back.clear();
    this.pendingSlicePlates.clear();
    this.charPlates.clear();
    this.over = false;
    this.fire.clear();
    this.farLimbs.clear();
    for (const l of this.limbs) {
      l.slot = -1;
      l.rag.destroy();
      this.stopLimbEmitters(l);
      this.mess.woke(l.piece as never);
      this.mess.forgetLimb(l);
      this.pours.parting.forget(l.piece.root);
      l.piece.release();
    }
    this.limbs = [];
    for (const f of this.farBodies) f.rag.destroy();
    this.farBodies = [];
    this.far.clear();
    this.farSweep = -1;
    this.farLimbSweep = -1;
    this.dryAt = 0;
    this.dryCursor = 0;
    this.gibFrame = -1;
    this.gibsThisFrame = 0;
    this.headVolleyAt = -1;
    this.headVolley.clear();
    this.stoodFrame = -1;
    this.stood = 0;
    this.slamRng = 0x51a7c0de;
    this.slamPaint = mulberry32(SLAM_PAINT_SEED);
    this.rustle = mulberry32(RUSTLE_SEED);
    this.lastKnock = -1;
    this.lastCorpseSpritz = -10;
    this.lastHardCorpse = -10;
    this.lastStumpSpray = -10;
    this.lastStumpBeat = -1;
    this.lastLongSpray = -15;
    this.mess.clear();
    this.pins = [];
    this.hanging.clear();
    this.ysplits.clear();
    for (const s of this.stumps) {
      s.owner = null;
      s.target = null;
      s.emitter?.stop();
      s.emitter = null;
    }
    this.landings.clear();
    this.surfaceBlood.clear();
    this.spills.clear();
    this.pours.clear();
    this.blood.clear();
    this.tracks.clear();
    this.pendingSliceSpills.length = 0;
    this.chunks.clear();
    this.fabric.clear();
    this.flaps.clear();
    this.sliced.clear();
    this.katana.clear();
    this.breaks.clear();
    this.canyon.clear();
    this.faces.clear();
    this.whip.clear();
    this.ropes.clear();
    this.trail.clear();
    this.spurts.clear();
  }

  reset(): void {
    this.clear();
    resetLoad();
  }

  /** Centre of the i-th loose limb, oldest first. */
  limbCenter(i: number, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.limbs[i]!.rag.center);
  }

  /** Counts for the debug overlay and budget checks. */
  stats(): { ragdolls: number; corpses: number; far: number; farLimbs: number; limbs: number; liveLimbs: number; limbSpeed: number; chunkBodies: number; rays: number; halves: number; jointGap: number; collapses: number; knockdowns: number; stumbles: number; standing: number; guts: number; spurts: number } {
    let ragdolls = 0;
    let corpses = 0;
    let jointGap = 0;
    for (const b of this.bodies) {
      if (b.sinking >= 0) continue;
      corpses++;
      if (b.rag?.active) {
        ragdolls++;
        jointGap = Math.max(jointGap, b.rag.jointGap());
      }
    }
    let liveLimbs = 0;
    let limbSpeed = 0;
    for (const l of this.limbs) {
      if (!l.rag.active) continue;
      liveLimbs++;
      limbSpeed = Math.max(limbSpeed, l.rag.speed);
    }
    return {
      ragdolls, corpses, far: this.farBodies.length, farLimbs: this.farLimbs.count, limbs: this.limbs.length, liveLimbs, limbSpeed, chunkBodies: this.chunks.bodies,
      rays: this.blood.raysUsed, halves: this.sliced.count, jointGap, collapses: this.collapsing(), knockdowns: this.knockedDown(), stumbles: this.stumbling(), standing: this.standing(),
      guts: this.ropes.live, spurts: this.spurts.live,
    };
  }
}

export function createGoreSystem(ctx: Ctx): Gore {
  return new Gore(ctx);
}


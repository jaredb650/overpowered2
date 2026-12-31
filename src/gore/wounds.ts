/**
 * What a hit leaves on a body: which wounds, how big and where. The weapon decides the character of the wound, and the
 * damage decides the size, as `docs/DESIGN.md` 14.6 lays out: small arms make small channels, shotguns tear, cannons
 * remove parts, swords cut clean, fire chars. All sizes here are metres on a 1.85 m body.
 */
import { woundSource } from './calibre';
import * as THREE from 'three';
import { WoundKind } from '../characters/anatomy/wounds';
import { headImpact } from './headTrauma';
import { fittedStrips, type FittedStrips } from '../characters/anatomy/fractureStrip';
import { HumanoidBone as B } from '../characters/rig';
import { isDart, type CharacterInstance, type Ctx, type DamageInfo, type SurfaceImpact, type WoundHit } from '../core/contracts';
import { clamp, lerp, rand } from '../core/math';
import { kitIndex, rayKit, raySkin } from './surface';
import { alignStabFrame, snapStabToSkin, stabConfigOf, stabScale, type StabConfig } from './stabHole';
import { bladeGashes, bladeLine, GASH, newGashLine } from './bladeGash';
import { isClaymoreSource, isKatanaSource } from '../audio/severSound';
import { CAVITY, CavitationTuning, cavityGirth, cavityOf, cavitySize, mergePellets, PELLET_CAVITY, PELLET_SWELLS, pelletWeight, type CavityHold, type PelletHit, type PelletSwell } from './cavitation';
import { boneRay, boneRayContact, nextCapsuleHit, rayBones, rayCapsule } from './raycast';
import { CAP_STRIDE, markSevered, MAX_BONES, rigInfo, type RigInfo } from './rigInfo';
import { SLOT8_OLD } from '../weapons/data';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { damageFamily, Family, type DamageFamily } from './damageFamily';

export const WoundTuning = {
  /** The Gore setting. 0 paints blood and leaves bodies whole, 1 is the game as tuned, 2 opens them sooner and wider. */
  level: 1,
  /** Damage a limb takes, after each weapon's `breaks`, before its joint goes. Grows with the square of a body's size. */
  breakAt: 60,
  /** A limb hit by anything that breaks it twice as fast on the Excessive setting. */
  excessiveScale: 1.25,
  /** Pellets take a real bite under this range and are plain holes past that one. */
  pelletNear: 1.5,
  pelletFar: 10,
  /** Metres apart that pellets still make one crater, at point blank. It falls to nothing halfway out. */
  pelletMerge: 0.11,
};

/** One weapon's bite. */
interface Bite {
  /** Entry radius, and exit radius. No exit means the round stayed in. */
  entry: number;
  exit: number;
  /** An exit through a limb only, for rounds that stop in a trunk. */
  limbExit: number;
  depth: number;
  ragged: number;
  /** How hard a hit works a limb toward breaking, per point of damage. */
  breaks: number;
}

const SMALL: Bite = { entry: 0.0125, exit: 0, limbExit: 0.018, depth: 0.05, ragged: 0.35, breaks: 0.35 };
const RIFLE: Bite = { entry: 0.014, exit: 0.036, limbExit: 0.032, depth: 0.075, ragged: 0.65, breaks: 0.9 };
const REVOLVER: Bite = { entry: 0.0145, exit: 0.055, limbExit: 0.05, depth: 0.09, ragged: 0.95, breaks: 1.6 };
const STAKE: Bite = { entry: 0.022, exit: 0.04, limbExit: 0.04, depth: 0.1, ragged: 0.7, breaks: 1 };
const CANNON: Bite = { entry: 0.045, exit: 0.115, limbExit: 0.09, depth: 0.13, ragged: 1, breaks: 3 };
const LANCE: Bite = { entry: 0.03, exit: 0.07, limbExit: 0.06, depth: 0.1, ragged: 0.8, breaks: 2 };
/**
 * A shredder's round (`SHREDS`): a hole a touch past a 9 mm's, torn at the edges, shallow, staying in. Being over the small-arm
 * line (`isSmallArm`) it scuffs the skin round every hole, wets the body and bleeds like the bigger rounds.
 */
const SHRED: Bite = { entry: 0.0138, exit: 0, limbExit: 0.02, depth: 0.045, ragged: 0.95, breaks: 0.35 };

const BITES: Record<string, Bite> = {
  // `buzzsaw` is the 7.62 mm rotary cannon now (the Trommel): two thirds of the autocannon's bite. `?slot8=old` is the old gun and its old hole.
  smg: SMALL, buzzsaw: SLOT8_OLD ? { ...SMALL, ragged: 0.75 } : { ...CANNON, entry: 0.03, exit: 0.085, limbExit: 0.07, depth: 0.11, breaks: 2 },
  judge: REVOLVER, stakegun: STAKE, autocannon: CANNON, lance: LANCE,
  // Family members (src/weapons/families.ts). The Harrow's rifle round tears like the Judge's; the Sabot's dart goes through like the Lance.
  harrow: REVOLVER, rivet: SMALL, sprig: SMALL, sabot: LANCE,
  gimlet: RIFLE, shear: RIFLE, flail: RIFLE,
  autoraffica: { ...SMALL, ragged: 0.45, breaks: 0.45 },
  tacker: SHRED,
  metalstorm: { entry: 0.0135, exit: 0.028, limbExit: 0.024, depth: 0.065, ragged: 0.6, breaks: 0.7 },
  awl: { entry: 0.032, exit: 0.068, limbExit: 0.048, depth: 0.14, ragged: 0.85, breaks: 0.9 },
  furrow: { entry: 0.034, exit: 0.085, limbExit: 0.06, depth: 0.15, ragged: 0.9, breaks: 1.1 },
  // The Mattock's slug (its pellets take the pellet path): a cannonball's crater in and a wide exit out of every body it skewers.
  mattock: { entry: 0.04, exit: 0.1, limbExit: 0.085, depth: 0.16, ragged: 0.9, breaks: 2.6 },
  // The AUGER's 20 mm solid shot: a modest hole going in, the biggest ragged exit of any rifle (docs/proposals/auger.md 2.3).
  auger: { entry: 0.03, exit: 0.13, limbExit: 0.1, depth: 0.16, ragged: 1, breaks: 3.2 },
  howitzer: { entry: 0.065, exit: 0.15, limbExit: 0.12, depth: 0.16, ragged: 1, breaks: 4 },
  mgl: { entry: 0.036, exit: 0, limbExit: 0.045, depth: 0.1, ragged: 0.9, breaks: 2.2 },
  // The shaped charge's jet: molten copper as thick as a wrist, in one side and a ragged ruin out of the other.
  satchel_shaped: { entry: 0.055, exit: 0.14, limbExit: 0.11, depth: 0.16, ragged: 1, breaks: 4 },
  satchel: { entry: 0.04, exit: 0, limbExit: 0.05, depth: 0.1, ragged: 0.85, breaks: 2.4 },
  // Key 8's second gun: a heavy machine gun round goes in bigger than the Judge's and comes out bigger still.
  piledriver: { ...REVOLVER, entry: 0.018, exit: 0.075, limbExit: 0.065, breaks: 2.2 },
  // The heaviest pistol round: the Judge's hole, a bigger way out, and it breaks what it hits.
  ultramag: { ...REVOLVER, entry: 0.016, exit: 0.068, limbExit: 0.06, breaks: 2 },
  // Wishlist weapons: Bodkin flechette dart (small pinhole, clean exit, no limb breaks), Gaff heavy harpoon.
  bodkin: { entry: 0.008, exit: 0.016, limbExit: 0.014, depth: 0.08, ragged: 0.25, breaks: 0 },
  gaff: { entry: 0.036, exit: 0.072, limbExit: 0.068, depth: 0.14, ragged: 0.9, breaks: 2.4 },
};

/** The pellets one frame's blasts put on one body (`WoundPlanner.pelletCavity`), each in its bone's own frame. */
interface Blast {
  on: Flesh | null;
  info: RigInfo | null;
  size: number;
  count: number;
  hits: PelletHit[];
}
const newPelletHit = (): PelletHit => ({ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, w: 0, bone: 0 });
const _world: PelletHit[] = Array.from({ length: 32 }, newPelletHit);
const _swells: PelletSwell[] = Array.from({ length: PELLET_SWELLS }, () => ({ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, k: 0, spread: 0, bone: 0, n: 0, top: 0 }));
const _m = new THREE.Matrix4();
const _dir = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _n = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _along = new THREE.Vector3();
const _from = new THREE.Vector3();
const _jitter = new THREE.Vector3();
const _skip = new Uint8Array(MAX_BONES);
const _channel = new THREE.Vector3();
const _end = new THREE.Vector3();
const _exitStart = new THREE.Vector3();
const _track = new THREE.Vector3();
const _cav = { height: 0, radius: 0 };

const _hit: WoundHit = { kind: WoundKind.hole, bone: 0, point: _p, dir: _dir, radius: 0.02, depth: 0.05, ragged: 0 };

/**
 * Guns that shred rather than punch (owner, 2026-12-03: "a swarm of angry bees"): no single round does much, but every one
 * tears the skin, throws blood and leaves the body bleeding, so a spray piles wounds up across it. By the damage's source.
 * - `puff`: the least a hit's blood puff and spray weigh (`hitWeight`, 0..1); an 18-damage round alone weighs 0.14.
 * - `wet`: bloodiness a hit adds to the body, on top of its own (both the gore's and the enemy's count).
 * - `bleed`: share of what a round did that it leaves to bleed out (enemies/damage.ts `bleedShare`); the needle load more.
 */
export interface Shred { puff: number; wet: number; bleed: number; needleBleed: number }
export const SHREDS: Readonly<Record<string, Shred>> = {
  tacker: { puff: 0.36, wet: 0.035, bleed: 0.22, needleBleed: 0.45 },
};
export const shredOf = (source: string): Shred | undefined => (Object.hasOwn(SHREDS, source) ? SHREDS[source] : undefined);

/** True for small-caliber bullets (9mm pistol, SMG, autoraffica, flechette darts) that punch clean holes rather than flaying skin. */
export function isSmallArm(d: Pick<DamageInfo, 'type' | 'source' | 'shieldMode'>): boolean {
  if (d.type !== 'bullet') return false;
  const bite = BITES[woundSource(d)] ?? SMALL;
  return bite.entry <= 0.013 && bite.exit <= 0.018;
}

/** Region-wide skin wear. Bullets and pellets damage only the surfaces their rays touch. */
export function wearScaleOf(d: Pick<DamageInfo, 'type' | 'source'> & { load?: DamageInfo['load'] }, part: 'trunk' | 'head' | 'limb'): number {
  // A rubber round or a flash shell wears nothing (weapons/mattock.ts `isBlunt`).
  if (d.load === 'rubber' || d.load === 'flash') return 0;
  // The katana wears nothing (owner, 2026-12-06): its marks are the carved gashes, the stab holes and the cuts through, and an
  // all-over torn-skin pattern only hid them. Other blades (the Shiv, a buzzsaw) still wear.
  if (isKatanaSource(d.source) || isClaymoreSource(d.source)) return 0;
  switch (d.type) {
    case 'bullet':
    case 'pellet':
    case 'fire':
    case 'shock':
    case 'true':
      return 0;
    case 'explosive':
      return 1;
    case 'slash':
      return part === 'trunk' ? 0.75 : 1;
    case 'melee':
    case 'crush':
      return part === 'trunk' ? 0.25 : 0.45;
  }
}

/**
 * Dynamic surface blood emitter tier (1 = tight pinhole trickle, 2 = wide heavy ooze, 3 = arterial spurt),
 * driven by actual wound trauma and anatomy rather than raw `% of max HP`.
 */
export function woundBloodTier(d: Pick<DamageInfo, 'type' | 'source' | 'load' | 'bone'>, openedHeavy: boolean): 1 | 2 | 3 {
  if (d.bone === B.neck) return 3;
  if (d.type === 'slash' || d.type === 'explosive' || isDart(d.load) || shredOf(d.source) || openedHeavy) return 2;
  if (d.type === 'bullet') {
    const bite = BITES[woundSource(d)] ?? SMALL;
    if (bite.entry >= 0.02 || bite.exit >= 0.04) return 2;
  }
  return 1;
}

/** What can take a wound: a body, or a limb that has left one. */
export interface Flesh {
  wound(hit: WoundHit): void;
  batchOrganTracks?(collecting: boolean): void;
  cavitate?: CharacterInstance['cavitate'];
  readonly faceFit?: CharacterInstance['faceFit'];
  readonly bones: readonly THREE.Object3D[];
  readonly mesh?: THREE.SkinnedMesh;
  readonly skinMaterial?: THREE.Material;
  readonly woundCells?: CharacterInstance['woundCells'];
  readonly epoch?: number;
  readonly burn?: number;
  readonly dryAt?: (surface: SurfaceImpact) => number;
  readonly lastWoundPromoted?: boolean;
}

/** The fitted skull holds the sockets still. Limit transient stretch around them,
 * even at maximum cavitation. The scripted pre-burst swell has its own driver. */
function pulseHeight(on: Flesh, bone: number, height: number): number {
  const fit = bone === B.head && on.faceFit;
  if (!fit) return height;
  const limit = 0.018 * fit.scale;
  return limit * height / (limit + height);
}

const isArmBone = (b: number): boolean => b >= B.upperArmL && b <= B.handR;
const isLegBone = (b: number): boolean => b >= B.thighL && b <= B.footR;
const isHumanoidRig = (rig: RigInfo['rig']): boolean =>
  rig.bones.length > B.footR && rig.bones[B.upperArmL]?.name === 'upperArmL' && rig.bones[B.footR]?.name === 'footR';

/** Keep the mask inside a rigid shell without hiding the wound underneath.
 * Check the mount when drawing the pulse, since an earlier pellet may have shed it. */
function cavityHold(on: Flesh, info: RigInfo, bone: number): CavityHold {
  if (!isHumanoidRig(info.rig)) return 'none';
  if (bone !== B.head && bone !== B.neck) return 'head';
  for (const child of on.bones[B.head]!.children) {
    if (child.visible && kitIndex(child, 'head') !== undefined) return 'head';
  }
  return 'none';
}

function piercing(d: DamageInfo): boolean {
  return !!(d.pierces || d.armorPiercing || d.load === 'ap' || d.load === 'api');
}

const isShotgunSource = (source: string): boolean => source === 'shotgun' || source === 'deuce' || source === 'thresher';

/** The widest hit capsule on `bone` (metres, the rig's own size), 0 if it has none: how thick the part struck is. */
function capRadius(info: RigInfo, bone: number): number {
  let r = 0;
  for (let c = 0; c < info.capCount; c++) if (info.capBone[c] === bone) r = Math.max(r, info.caps[c * CAP_STRIDE + 6]!);
  return r;
}

/** The hinge that goes when a hit lands on this bone, or the ball joint above a long bone. */
function jointFor(bone: number): number {
  if (bone === B.handL) return B.foreArmL;
  if (bone === B.handR) return B.foreArmR;
  if (bone === B.footL) return B.shinL;
  if (bone === B.footR) return B.shinR;
  return bone;
}

export class WoundPlanner {
  private family: DamageFamily = Family.none;
  private readonly travel = new THREE.Vector3();
  private cast = false;
  private scripted = false;

  private beginContact(d: DamageInfo, machine: boolean): void {
    this.scripted = d.source?.startsWith('execute_') === true;
    this.family = Gore4.identity && WoundTuning.level > 0 && !machine && d.amount > 0
      && !d.stab && !d.sliceOpts && !d.headBurst && !d.deathSeize && (!d.surface || d.surface.part === -1)
      ? damageFamily(d) : Family.none;
    if (this.family) this.travel.copy(d.dir);
    this.cast = false;
  }

  /** Whether the last hit on a body broke a limb. */
  broke = false;
  /** The katana's gash this hit drew along the blade's line (bladeGash.ts), for gore to bleed from its lips; `gashed` if it did. */
  readonly gashLine = newGashLine();
  gashed = false;
  /** Whether the last hit opened a heavy wound (crater, large exit, gash, fracture, or merged small-arms crater). */
  openedHeavy = false;
  /** Exit wound placed by the last bullet hit, so Gore can attach a pouring emitter to the far side too. */
  exitPlaced = false;
  exitBone = -1;
  readonly exitPoint = new THREE.Vector3();
  exitRadius = 0;
  entryRadius = 0;
  /** Bind-space normal at a precise exit, zero for a capsule hit. */
  readonly exitNormal = new THREE.Vector3();
  /** Bone and contact point struck by the last explosive blast (which has no bone on DamageInfo). */
  blastPlaced = false;
  blastBone = -1;
  readonly blastPoint = new THREE.Vector3();

  constructor(
    private readonly ctx: Ctx,
    /** Machines take dents, and their joints do not snap. */
    private readonly isMachine: (char: CharacterInstance) => boolean,
    /** Told about each joint that goes, so a ragdoll already running can open it. */
    private readonly onBreak: (char: CharacterInstance, bone: number) => void,
    private readonly onLoss?: (who: Flesh, hit: WoundHit, before?: FittedStrips) => void,
  ) {}

  private cut(
    on: Flesh, kind: number, bone: number, point: THREE.Vector3, dir: THREE.Vector3,
    radius: number, depth: number, ragged: number, length = 0, maxRadius?: number, surface?: SurfaceImpact, trackDepth?: number,
  ): void {
    if (WoundTuning.level === 0 && kind !== WoundKind.burn) {
      kind = WoundKind.graze;
      radius = Math.max(radius * 1.8, 0.03);
    } else if (WoundTuning.level === 2) {
      radius *= WoundTuning.excessiveScale;
      depth *= WoundTuning.excessiveScale;
      if (maxRadius !== undefined) maxRadius *= WoundTuning.excessiveScale;
    }
    if ((kind === WoundKind.hole || kind === WoundKind.crater) && !trackDepth) this.entryRadius = radius;
    _hit.kind = kind;
    _hit.trackDepth = trackDepth;
    _hit.surface = surface;
    _hit.bone = bone;
    _hit.point = point;
    _hit.dir = dir;
    _hit.radius = radius;
    _hit.depth = depth;
    _hit.ragged = ragged;
    // A gash that level 0 turned into paint is only a mark.
    // A stab's puncture, exit, and energy-blade sear are drawn long too (stabSlot).
    _hit.along = length > 0 && (kind === WoundKind.gash || kind === WoundKind.hole || kind === WoundKind.exit || kind === WoundKind.sear) ? _along : undefined;
    _hit.length = length;
    _hit.maxRadius = maxRadius;
    _hit.family = this.family || undefined;
    _hit.travel = this.family ? this.travel : undefined;
    _hit.traverse = Gore6.traverse && this.family === Family.edge && !this.scripted &&
      kind === WoundKind.gash && length >= 0.045;
    const returning = this.cast && kind === WoundKind.exit && surface?.part === -1;
    const before = Gore6.splinters && this.family && (!this.cast || returning) && !this.scripted && this.onLoss
      ? fittedStrips(on.woundCells) : undefined;
    on.wound(_hit);
    // A round can take a previously exposed bridge with it on the way
    // out. It still gets only one burst and one chance to lift a patch.
    if (this.family && !this.cast) {
      this.cast = true;
      if (!this.scripted) this.onLoss?.(on, _hit, before);
      this.ctx.fx?.castFlecks?.(_hit, this.scripted ? undefined : on);
    } else if (before && returning) this.onLoss?.(on, _hit, before);
    _hit.family = undefined;
    _hit.traverse = undefined;
    _hit.travel = undefined;
    _hit.maxRadius = undefined;
    _hit.surface = undefined;
    _hit.trackDepth = undefined;
    _hit.boreDepth = _hit.boreRadius = undefined;
    if (
      kind === WoundKind.crater
      || kind === WoundKind.gash
      || kind === WoundKind.sear
      || (kind === WoundKind.exit && radius >= 0.025)
      || on.lastWoundPromoted === true
    ) {
      this.openedHeavy = true;
    }
  }

  /** Writes where a line through `point` leaves the capsule of `bone`. False if that bone has no capsule. */
  private exitOf(info: RigInfo, bones: readonly THREE.Object3D[], bone: number, point: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3): boolean {
    for (let c = 0; c < info.capCount; c++) {
      if (info.capBone[c] !== bone) continue;
      const o = c * CAP_STRIDE;
      const m = bones[bone]!.matrixWorld;
      _a.set(info.caps[o]!, info.caps[o + 1]!, info.caps[o + 2]!).applyMatrix4(m);
      _b.set(info.caps[o + 3]!, info.caps[o + 4]!, info.caps[o + 5]!).applyMatrix4(m);
      const r = info.caps[o + 6]!;
      // Shot back at it from well beyond, so the nearest surface found is the far side.
      const reach = _a.distanceTo(_b) + r * 2 + 0.5;
      out.copy(point).addScaledVector(dir, reach);
      const t = rayCapsule(out.x, out.y, out.z, -dir.x, -dir.y, -dir.z, _a.x, _a.y, _a.z, _b.x, _b.y, _b.z, r);
      if (t <= 0) return false;
      out.addScaledVector(dir, -t);
      return true;
    }
    return false;
  }

  /** Into the bone from a point on it: the way a wound with no line of its own goes in. */
  private inward(info: RigInfo, bones: readonly THREE.Object3D[], bone: number, point: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    for (let c = 0; c < info.capCount; c++) {
      if (info.capBone[c] !== bone) continue;
      const o = c * CAP_STRIDE;
      const m = bones[bone]!.matrixWorld;
      _a.set(info.caps[o]!, info.caps[o + 1]!, info.caps[o + 2]!).applyMatrix4(m);
      _b.set(info.caps[o + 3]!, info.caps[o + 4]!, info.caps[o + 5]!).applyMatrix4(m);
      _b.sub(_a);
      const len2 = _b.lengthSq();
      const t = len2 > 1e-8 ? clamp(_q.copy(point).sub(_a).dot(_b) / len2, 0, 1) : 0;
      out.copy(_a).addScaledVector(_b, t).sub(point);
      if (out.lengthSq() > 1e-8) return out.normalize();
      break;
    }
    return out.set(0, 0, -1);
  }

  private bore(d: DamageInfo, depth: number, radius: number): void {
    if (!(depth > 0 && d.amount > 0 && WoundTuning.level > 0) || d.vaporize || d.load === 'rubber' || d.load === 'flash'
      || (d.surface && d.surface.part !== -1)) return;
    _hit.boreDepth = depth;
    _hit.boreRadius = radius * (WoundTuning.level === 2 ? WoundTuning.excessiveScale : 1);
  }

  private bullet(
    on: Flesh, info: RigInfo, d: DamageInfo, bite: Bite, bone: number, point: THREE.Vector3, size: number,
    machine: boolean, surface = d.surface, cavity = 0, skip: Uint8Array | null = null, trackDepth = 0, trauma = 0,
  ): void {
    const dir = d.dir;
    const limb = isArmBone(bone) || isLegBone(bone);
    const smallCap = bite.entry <= 0.013 && bite.exit <= 0.018 ? 0.052 * size : undefined;
    if (surface && surface.part !== -1) return;
    // Preserve the small entry on a surface hit. A severe crossing has to be
    // able to reach the fitted fracture range even with the common wound sizes.
    const entry = trauma ? Math.min(0.029, bite.entry * 0.66 + (bite.exit >= 0.028 ? 0.016 : 0.011) * trauma) : bite.entry;
    const depth = trauma ? Math.max(bite.depth, 0.048 + trauma * 0.059) : bite.depth;
    const crater = trauma ? entry >= 0.017 : entry >= 0.03;
    // Resolve the far wall once. The entry carries the actual finite path so
    // the inside never has to pair two independently recycled skin marks.
    const exit = limb ? bite.limbExit : bite.exit || (piercing(d) ? bite.limbExit : 0);
    const remaining = (d.trackLimit ?? Infinity) - trackDepth;
    let exitSurface: SurfaceImpact | undefined, exitBone = bone, span = Infinity;
    if (exit > 0 && d.load !== 'hp') {
      if (surface && on.mesh?.isSkinnedMesh) {
        const hit = nextCapsuleHit();
        _exitStart.copy(point).addScaledVector(dir, 0.002);
        if (raySkin(on.mesh, info.rig, skip, _exitStart, dir, 0.65 * size, hit, true, surface.mask)) {
          exitBone = hit.bone;
          exitSurface = hit.surface;
          _end.copy(hit.point);
          span = hit.distance + 0.002;
        }
      } else if (this.exitOf(info, on.bones, bone, point, dir, _end)) {
        span = _track.subVectors(_end, point).dot(dir);
      }
    }
    const exits = span < remaining && span > 0 && (!exitSurface || span >= 0.002 + Math.min(0.05, 2 * exit) * size);
    if (!machine && isHumanoidRig(info.rig) && bone <= B.chest && d.type === 'bullet') {
      const stopped = d.load === 'hp' ? 0.115 : 0.155;
      this.bore(d, Math.min(remaining, Number.isFinite(span) ? span : stopped * size),
        Math.min(0.056, Math.max(0.011, entry * 0.84 + (exits ? exit * 0.13 : 0))) * size);
    }
    this.cut(on, crater ? WoundKind.crater : WoundKind.hole, bone, point, dir, entry * size, depth,
      trauma ? 0.48 : Math.max(0.35, bite.ragged * 0.6), 0, trauma ? undefined : smallCap, surface, trackDepth);
    // The temporary cavity: flesh only, and not on the Gore setting that leaves bodies whole.
    if (cavity > 0 && !machine && WoundTuning.level > 0 && CavitationTuning.strength > 0 && on.cavitate) {
      cavitySize(cavity, size, _cav);
      const hold = cavityHold(on, info, bone);
      on.cavitate(bone, point, dir, surface, pulseHeight(on, bone, _cav.height), _cav.radius, CavitationTuning.reach * size, cavityGirth(_cav.radius, capRadius(info, bone)), hold);
    }
    if (!exits) return;
    _q.copy(_end);
    bone = exitBone;
    const exitDepth = trackDepth + span;
    // Inward from the far side, so the slot starts at the skin it comes out of.
    _n.copy(dir).negate();
    const torn = trauma > 0 && bone === B.head;
    let exitR = exit * size;
    if (torn) {
      if (surface && exitSurface) _channel.subVectors(surface.point, exitSurface.point);
      else _channel.subVectors(point, _q);
      // A short crossing near the outline leaves a smaller tear. Never open the whole back of the head.
      const span = _channel.length() / size;
      if (span < 0.04) return;
      const spread = clamp((span - 0.04) / 0.15, 0, 1);
      // A long rifle or slug channel carries away a broader section of the
      // far wall. Keep grazing hits small and leave the entrance unchanged.
      const blowout = !!headImpact(d);
      const flare = blowout ? 0.021 * spread * trauma : 0;
      exitR = size * Math.min(blowout ? 0.078 : 0.061, entry + (0.009 + exit * 0.36) * (0.5 + 0.5 * trauma) * (0.42 + 0.58 * spread) + flare);
      _hit.channel = _channel;
    }
    this.cut(on, WoundKind.exit, bone, _q, _n, exitR, torn ? depth : bite.depth * 0.7, torn ? 0.91 : bite.ragged, 0, undefined, exitSurface, exitDepth);
    _hit.channel = undefined;
    this.exitPlaced = true;
    this.exitBone = bone;
    this.exitPoint.copy(_q);
    this.exitRadius = WoundTuning.level === 2 ? exitR * WoundTuning.excessiveScale : exitR;
    if (exitSurface) this.exitNormal.copy(exitSurface.normal);
    if (!machine) this.ctx.fx.bloodHit(_q, dir, exit > 0.05 ? 1.2 : 0.7);
  }

  /** Only the first contact deals damage. Follow the same ray across gaps to other parts of this posed body.
   * Returns true when a spent round needs to stay at its last exit to keep it out of untouched skin or armour. */
  private followBullet(
    char: CharacterInstance, info: RigInfo, d: DamageInfo, first: THREE.Vector3, bite: Bite, size: number,
    cavity: number, skip: Uint8Array | null,
  ): boolean {
    if (!d.surface || d.surface.part !== -1 || !char.mesh?.isSkinnedMesh || !isHumanoidRig(info.rig)) return false;
    const limit = Math.min(info.rig.height, d.trackLimit ?? Infinity);
    const through = d.throughBody && (bite.exit > 0 || piercing(d));
    const passesPlate = piercing(d) || d.load === 'flechette' || d.armour === 'heavy';
    // One crossing per material region (trunk and four limbs). Ignore folds of skin already crossed.
    let remaining = 31 & ~d.surface.mask;
    const hit = nextCapsuleHit();
    while (remaining) {
      const start = _track.subVectors(this.exitPoint, first).dot(d.dir) + 0.002;
      if (start >= limit) break;
      _exitStart.copy(first).addScaledVector(d.dir, start);
      const skin = raySkin(char.mesh, info.rig, skip, _exitStart, d.dir, limit - start, hit, false, remaining);
      if (!passesPlate && rayKit(char.bones, info.rig, skip, _exitStart, d.dir,
        skin ? hit.distance : limit - start, hit, skin ? hit.bone : -1)) return true;
      if (!skin) break;
      if (!through) return true;
      const depth = _track.subVectors(hit.point, first).dot(d.dir);
      remaining &= ~hit.surface!.mask;
      this.bullet(char, info, d, bite, hit.bone, hit.point, size, false, hit.surface, cavity, skip, depth);
      // A grazing entry or the world can leave no new exit. Keep the last real exit for replay.
      if (_track.subVectors(this.exitPoint, first).dot(d.dir) <= depth) break;
    }
    return false;
  }

  /** `from`: the shooter's eye when that is not the local player (co-op, `DamageInfo.from`). */
  private pellet(on: Flesh, bone: number, point: THREE.Vector3, dir: THREE.Vector3, size: number,
      from?: THREE.Vector3, surface?: SurfaceImpact, shot?: DamageInfo): number {
    const t = WoundTuning;
    const range = clamp((point.distanceTo(from ?? this.ctx.player.eye) - t.pelletNear) / (t.pelletFar - t.pelletNear), 0, 1);
    const radius = lerp(0.047, 0.0115, Math.sqrt(range)) * size;
    // A pellet's permanent track is narrower than the close-range skin
    // crater. Preserve every direction before the blast swell is merged.
    if (shot && bone <= B.chest) this.bore(shot, Math.min(shot.trackLimit ?? Infinity, lerp(0.19, 0.105, range) * size),
      lerp(0.018, 0.011, range) * size);
    if (_hit.boreDepth && on.batchOrganTracks) {
      on.batchOrganTracks(true);
      this.volleys.add(on);
    }
    _hit.reach = lerp(t.pelletMerge, 0, Math.min(1, range * 2));
    this.cut(on, radius > 0.024 ? WoundKind.crater : WoundKind.hole, bone, point, dir, radius, lerp(0.09, 0.04, range), lerp(1, 0.35, range), 0, undefined, surface);
    _hit.reach = 0;
    return lerp(1.3, 0.3, range);
  }

  /**
   * A blade stab (gore/stabHole.ts): open a slot along the blade's edge where it went in, sized to the blade,
   * and where its point came out of the far side when `cfg.through` is set.
   * For energy-blade stabs (`cfg.energy`), cuts a dry burnt glowing `WoundKind.sear` slot instead of a bleeding hole.
   */
  private stabSlot(
    char: CharacterInstance, info: RigInfo, bone: number, point: THREE.Vector3, dir: THREE.Vector3, size: number, cfg: StabConfig,
  ): void {
    const spec = cfg.spec;
    const S = spec.slot;
    if (cfg.snap) snapStabToSkin(char, bone, point, dir, 0.025 * size, _p, _n);
    else { _p.copy(point); _n.copy(dir); }
    alignStabFrame(_n, cfg.edge, _dir, _along);
    const entryKind = cfg.energy ? WoundKind.sear : WoundKind.hole;
    this.cut(char, entryKind, bone, _p, _dir, S.radius * size, S.depth, S.ragged ?? 0.08, S.half * size);
    if (!cfg.through) return;
    if (!this.exitOf(info, char.bones, bone, _p, _dir, _q)) return;
    _n.copy(_dir).negate();
    alignStabFrame(_dir, cfg.edge, _a, _along);
    const exitKind = cfg.energy ? WoundKind.sear : WoundKind.exit;
    this.cut(char, exitKind, bone, _q, _n, spec.exit.radius * size, S.depth, 0.15, spec.exit.half * size);
  }

  /**
   * The katana's gash (bladeGash.ts): the line its cut plane takes across the skin facing the blade, found on the hit capsules,
   * opened as one gash the whole way along it, 2.2 to 2.5 cm open in the middle, narrowing to a point at each end. Falls back
   * to the plain cut where no line is found (the plane along the view).
   */
  private katanaGash(char: CharacterInstance, info: RigInfo, d: DamageInfo, point: THREE.Vector3, severity: number, size: number): void {
    const eye = d.from ?? this.ctx.player?.eye;
    const line = this.gashLine;
    markSevered(info, char.severed, _skip);
    if (!eye || !d.slicePlaneNormal
      || !bladeLine(info, char.bones, _skip, point, d.slicePlaneNormal, _jitter.copy(point).sub(eye), isHumanoidRig(char.rig), line, size)) {
      this.gash(char, info, d, d.bone ?? 0, point, severity, size);
      return;
    }
    const s = clamp(severity, 0, 1);
    _along.copy(line.along);
    this.cut(char, WoundKind.gash, line.bone, line.centre, line.into, lerp(GASH.radius.light, GASH.radius.heavy, s) * size,
      lerp(GASH.depth.light, GASH.depth.heavy, s), GASH.ragged, line.half);
    this.gashed = true;
  }

  private gash(on: Flesh, info: RigInfo, d: DamageInfo, bone: number, point: THREE.Vector3, severity: number, size: number): void {
    this.inward(info, on.bones, bone, point, _n);
    // A blade's plane meets the skin along a line, and that is the cut. A swing with no plane left goes the way it was going.
    if (d.slicePlaneNormal) _along.crossVectors(d.slicePlaneNormal, _n);
    else _along.copy(d.dir).addScaledVector(_n, -d.dir.dot(_n));
    if (_along.lengthSq() < 1e-4) _along.set(1, 0, 0).addScaledVector(_n, -_n.x);
    _along.normalize();
    const s = clamp(severity * 2, 0, 1);
    const limb = isArmBone(bone) || isLegBone(bone);
    const length = lerp(0.105, limb ? 0.15 : 0.22, s) * size;
    this.cut(on, WoundKind.gash, bone, point, _n, lerp(0.015, 0.024, s) * size, lerp(0.06, 0.11, s), 0.1, length);
  }

  /**
   * Blasts arrive at the middle of the body, from the blast. Finds what faces it: the wound goes on the near side,
   * with shrapnel holes scattered round it. The worst of it opens the chest or the belly.
   */
  private blast(char: CharacterInstance, info: RigInfo, d: DamageInfo, severity: number, size: number, machine: boolean): void {
    const o = _from.copy(d.point).addScaledVector(d.dir, -3);
    markSevered(info, char.severed, _skip);
    // A blast is as wide as the body, so an arm held across the chest does not take it all for the chest.
    if (!machine && isHumanoidRig(char.rig)) _skip.fill(1, B.upperArmL, B.footR + 1);
    if (!rayBones(info, char.bones, _skip, o.x, o.y, o.z, d.dir.x, d.dir.y, d.dir.z, 6)) return;
    const bone = boneRay.bone;
    boneRayContact(o.x, o.y, o.z, d.dir.x, d.dir.y, d.dir.z, _p, _n);
    markSevered(info, char.severed, _skip);
    const s = clamp(severity, 0, 1);
    const radius = lerp(0.045, 0.185, s) * size;
    _along.copy(d.dir);
    if (s > 0.16) {
      this.cut(char, WoundKind.crater, bone, _p, _along, radius, lerp(0.045, 0.15, s), 1);
      this.blastPlaced = true;
      this.blastBone = bone;
      this.blastPoint.copy(_p);
    }
    if (!machine) this.cut(char, WoundKind.burn, bone, _p, _along, radius * 1.8 + 0.04, 0.05, 1);
    const pieces = Math.round(lerp(3, 9, s));
    for (let i = 0; i < pieces; i++) {
      _jitter.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(0.12).add(d.dir).normalize();
      if (!rayBones(info, char.bones, _skip, o.x, o.y, o.z, _jitter.x, _jitter.y, _jitter.z, 6)) continue;
      const struck = boneRay.bone;
      boneRayContact(o.x, o.y, o.z, _jitter.x, _jitter.y, _jitter.z, _a, _n);
      this.cut(char, WoundKind.hole, struck, _a, _jitter, rand(0.009, 0.02) * size, 0.05, 0.8);
      if (!machine) this.strain(char, info, struck, d.amount * 0.4, size);
    }
    if (!machine) this.strain(char, info, bone, d.amount * 2, size);
  }

  /** Flame arrives at a point near the body with no bone of its own, so it finds what it was licking at. */
  private burn(char: CharacterInstance, info: RigInfo, d: DamageInfo, bone: number, point: THREE.Vector3, size: number): void {
    if (bone < 0) {
      if (d.dir.lengthSq() < 0.5) return;
      const o = _from.copy(point).addScaledVector(d.dir, -2);
      markSevered(info, char.severed, _skip);
      if (!rayBones(info, char.bones, _skip, o.x, o.y, o.z, d.dir.x, d.dir.y, d.dir.z, 4)) return;
      bone = boneRay.bone;
      boneRayContact(o.x, o.y, o.z, d.dir.x, d.dir.y, d.dir.z, _p, _n);
      point = _p;
    }
    this.cut(char, WoundKind.burn, bone, point, this.inward(info, char.bones, bone, point, _n), rand(0.05, 0.09) * size, 0.04, 1);
  }

  /** Roadkill, treads and shock often supply the actor's centre. Find the
   * facing capsule without giving the damage event a bone or adding strain,
   * entry/exit, blood sources or a new reaction. A miss leaves nothing. */
  private surfaceOnly(char: CharacterInstance, info: RigInfo, d: DamageInfo, bone: number, point: THREE.Vector3,
                      size: number, severity: number): void {
    if (!this.family || d.dir.lengthSq() < 0.5) return;
    if (bone < 0) {
      _dir.copy(d.dir).normalize();
      const o = _from.copy(point).addScaledVector(_dir, -3);
      markSevered(info, char.severed, _skip);
      if (this.family === Family.vehicle && isHumanoidRig(info.rig)) _skip.fill(1, B.upperArmL, B.handR + 1);
      if (!rayBones(info, char.bones, _skip, o.x, o.y, o.z, _dir.x, _dir.y, _dir.z, 6)) return;
      bone = boneRay.bone;
      boneRayContact(o.x, o.y, o.z, _dir.x, _dir.y, _dir.z, _p, _n);
      point = _p;
    }
    if (!char.bones[bone]) return;
    char.bones[bone]!.updateWorldMatrix(true, false);
    const arc = this.family === Family.energy;
    const scale = 0.74 + 0.4 * clamp(severity, 0, 1);
    const radius = arc ? 0.043 : this.family === Family.vehicle ? 0.134 : 0.085;
    this.cut(char, arc ? WoundKind.burn : WoundKind.graze, bone, point, this.inward(info, char.bones, bone, point, _n),
      radius * size * scale, 0.026, 0.52, 0, undefined, d.surface);
  }

  /** Works a limb toward breaking, and breaks it. */
  private strain(char: CharacterInstance, info: RigInfo, bone: number, load: number, size: number, preciseRound = false): void {
    if (WoundTuning.level === 0 || !isHumanoidRig(char.rig) || !(isArmBone(bone) || isLegBone(bone))) return;
    const joint = jointFor(bone);
    if (char.isFractured(joint)) return;
    char.stress[joint] = char.stress[joint]! + load;
    const limit = WoundTuning.breakAt * size * size / (WoundTuning.level === 2 ? 1.5 : 1);
    if (char.stress[joint]! < limit) return;
    const hinge = char.rig.bones[joint]!.joint?.kind === 'hinge';
    if (!char.fracture(joint, hinge ? 'hyper' : 'limp', rand(-0.3, 0.3))) return;
    this.broke = true;
    this.onBreak(char, joint);
    // The joint still fails, but a precise round only opens skin where it actually crossed it.
    if (!preciseRound) this.boneOut(char, info, joint);
    this.ctx.audio.play('bone_snap', { position: char.bones[joint]!.getWorldPosition(_q), pitchJitter: 0.1 });
  }

  /** The hole a bone end comes out through, on the side the end points. */
  private boneOut(char: CharacterInstance, info: RigInfo, joint: number): void {
    const bones = char.bones;
    const def = char.rig.bones[joint]!;
    const hinge = def.joint?.kind === 'hinge';
    const elbow = hinge && isArmBone(joint);
    const parent = bones[def.parent]!;
    parent.updateWorldMatrix(true, true);
    const radius = (def.hit?.radius ?? 0.06) * 0.85;
    const hingeAt = _p.setFromMatrixPosition(bones[joint]!.matrixWorld);
    if (hinge) {
      // Out through the back of an elbow or the front of a knee, in the upper bone's frame.
      _n.set(0, 0, elbow ? 1 : -1).transformDirection(parent.matrixWorld);
      _q.copy(hingeAt).addScaledVector(_n, -radius);
      this.cut(char, WoundKind.crater, def.parent, _q, _n, radius * 0.72, 0.05, 1);
      return;
    }
    // A shoulder or hip has gone by way of the shaft below it, so the hole is in the side of the limb.
    const child = info.children[joint]![0]!;
    const side = joint === B.upperArmL || joint === B.thighL ? 1 : -1;
    _a.setFromMatrixPosition(bones[child]!.matrixWorld);
    _q.copy(hingeAt).lerp(_a, 0.55);
    _n.set(-side, 0, 0).transformDirection(bones[joint]!.matrixWorld);
    _b.copy(_q).addScaledVector(_n, -radius);
    this.cut(char, WoundKind.crater, joint, _b, _n, radius * 0.72, 0.05, 1);
  }

  /** A hit on a body, alive or dead. `bone` and `point` default to the ones in the damage. */
  onBody(char: CharacterInstance, d: DamageInfo, severity: number, bone = d.bone ?? -1, point = d.point): void {
    this.broke = false;
    this.openedHeavy = false;
    this.gashed = false;
    this.exitPlaced = false;
    this.exitBone = -1;
    this.exitRadius = 0;
    this.exitNormal.setScalar(0);
    this.entryRadius = 0;
    this.blastPlaced = false;
    this.blastBone = -1;
    const info = rigInfo(char.rig);
    const size = (char.rig.height / 1.85) ** 0.7;
    const machine = this.isMachine(char);
    this.beginContact(d, machine);
    switch (d.type) {
      case 'shock':
        this.surfaceOnly(char, info, d, bone, point, size, severity);
        return;
      case 'true':
        return;
      case 'explosive':
        this.blast(char, info, d, severity, size, machine);
        return;
      case 'fire':
        this.burn(char, info, d, bone, point, size);
        return;
      default:
        break;
    }
    if (bone < 0) {
      if (d.type === 'melee' || d.type === 'crush') this.surfaceOnly(char, info, d, bone, point, size, severity);
      return;
    }
    char.bones[bone]!.updateWorldMatrix(true, false);
    if (d.type === 'slash') {
      // A stab wound (gore/stabHole.ts): katana thrusts in the trunk or limbs (scaled to limb size), or explicit execution
      // stabs (knife, katana or claymore, trunk/neck/head, steel or energy). Cuts entry (and exit if `through`) slots sized to the blade.
      const stabCfg = !machine ? stabConfigOf({ type: d.type, source: d.source, vaporize: d.vaporize, bone, stab: d.stab }) : null;
      if (stabCfg) {
        const stabSize = stabCfg.explicit ? size : size * stabScale(bone, char.rig.bones[bone]?.hit?.radius);
        this.stabSlot(char, info, bone, point, d.dir, stabSize, stabCfg);
      }
      // The katana's cut along its blade's line, the whole way across what it met (bladeGash.ts); the energy blade's is its
      // glowing seam (gore's `wound`), no cut.
      else if (!machine && bladeGashes(d)) {
        if (!d.vaporize) this.katanaGash(char, info, d, point, severity, size);
      } else this.gash(char, info, d, bone, point, severity, size);
      if (!machine) this.strain(char, info, bone, d.amount * 0.3, size);
    } else if (d.type === 'melee' || d.type === 'crush') {
      this.cut(char, WoundKind.graze, bone, point, this.inward(info, char.bones, bone, point, _n), lerp(0.05, 0.12, clamp(severity, 0, 1)) * size, 0.03, 0.4);
      if (!machine) this.strain(char, info, bone, d.amount * (d.type === 'crush' ? 2 : 1), size);
    } else if (d.type === 'pellet' || isShotgunSource(d.source)) {
      const load = this.pellet(char, bone, point, d.dir, size, d.from, d.surface, !machine && isHumanoidRig(info.rig) ? d : undefined);
      if (!machine) this.strain(char, info, bone, d.amount * load, size, !!d.surface);
      if (!machine) this.pelletCavity(char, info, d, bone, point, size);
    } else {
      const bite = BITES[woundSource(d)] ?? SMALL;
      // A pellet gun whose pellets arrive one round each (an ally's shotgun): its swell is the blast's, merged.
      const pelletRound = d.type === 'bullet' && CAVITY[d.source] === undefined && PELLET_CAVITY[d.source] !== undefined;
      const trauma = d.type === 'bullet' && bone === B.head && !machine && !d.vaporize && !isDart(d.load)
        && WoundTuning.level > 0 && isHumanoidRig(info.rig) ? clamp(severity, 0.15, 1) : 0;
      const cavity = pelletRound ? 0 : cavityOf(d.type, d.source, d.load);
      const skip = d.surface && char.severed.size ? _skip : null;
      if (skip) markSevered(info, char.severed, skip);
      this.bullet(char, info, d, bite, bone, point, size, machine, d.surface, cavity, skip, 0, trauma);
      if (this.exitPlaced) {
        const stopped = !machine && d.type === 'bullet' && !pelletRound &&
          this.followBullet(char, info, d, point, bite, size, cavity, skip);
        if (stopped) this.ctx.bulletCam?.pelletExit(d.source, point, this.exitPoint, char.bones[this.exitBone]);
        else this.ctx.bulletCam?.pelletExit(d.source, point, this.exitPoint);
      }
      if (pelletRound && !machine) this.pelletCavity(char, info, d, bone, point, size);
      if (!machine) this.strain(char, info, bone, d.amount * bite.breaks, size, !!d.surface);
    }
  }

  /**
   * A pellet that pierced the skin, kept for its blast's swell (gore/cavitation.ts `mergePellets`): the pellets one blast
   * puts on one body land in one frame, and `flushPellets` turns them into one or two swells sized by how many landed and
   * how close, where they landed. Kept in the struck bone's own frame, so a body that moves before the flush keeps them.
   */
  private pelletCavity(on: Flesh, info: RigInfo, d: DamageInfo, bone: number, point: THREE.Vector3, size: number): void {
    if (!on.cavitate || WoundTuning.level <= 0 || CavitationTuning.strength <= 0) return;
    if (d.surface && d.surface.part !== -1) return;
    const k = cavityOf('pellet', d.source, d.load);
    if (k <= 0) return;
    const t = WoundTuning;
    const range = clamp((point.distanceTo(d.from ?? this.ctx.player.eye) - t.pelletNear) / (t.pelletFar - t.pelletNear), 0, 1);
    let blast: Blast | undefined;
    for (let i = 0; i < this.blastCount; i++) if (this.blasts[i]!.on === on) { blast = this.blasts[i]; break; }
    if (!blast) {
      if (this.blastCount >= this.blasts.length) return;
      blast = this.blasts[this.blastCount++]!;
      blast.on = on;
      blast.info = info;
      blast.size = size;
      blast.count = 0;
    }
    if (blast.count >= blast.hits.length) return;
    const h = blast.hits[blast.count++]!;
    const m = _m.copy(on.bones[bone]!.matrixWorld).invert();
    _p.copy(point).applyMatrix4(m);
    _dir.copy(d.dir).transformDirection(m);
    h.x = _p.x; h.y = _p.y; h.z = _p.z;
    h.dx = _dir.x; h.dy = _dir.y; h.dz = _dir.z;
    h.w = pelletWeight(k, range);
    h.bone = bone;
  }

  // Independent of temporary cavitation, its body budget and the swell centres.
  private readonly volleys = new Set<Flesh>();

  private finishVolleys(): void {
    for (const body of this.volleys) body.batchOrganTracks!(false);
    this.volleys.clear();
  }

  /** The pellets kept since the last call, as their blasts' swells (`pelletCavity`). Gore runs it once a frame. */
  flushPellets(): void {
    this.finishVolleys();
    for (let b = 0; b < this.blastCount; b++) {
      const blast = this.blasts[b]!;
      const on = blast.on!;
      for (let i = 0; i < blast.count; i++) {
        const h = blast.hits[i]!;
        const w = _world[i]!;
        const bone = on.bones[h.bone]!;
        bone.updateWorldMatrix(true, false);
        _p.set(h.x, h.y, h.z).applyMatrix4(bone.matrixWorld);
        _dir.set(h.dx, h.dy, h.dz).transformDirection(bone.matrixWorld);
        w.x = _p.x; w.y = _p.y; w.z = _p.z;
        w.dx = _dir.x; w.dy = _dir.y; w.dz = _dir.z;
        w.w = h.w;
        w.bone = h.bone;
      }
      const n = mergePellets(_world, blast.count, CavitationTuning.pelletReach * blast.size, _swells);
      for (let i = 0; i < n; i++) {
        const s = _swells[i]!;
        cavitySize(s.k, blast.size, _cav);
        // As wide as the pellets landed, at least as a round of its weight.
        const width = Math.max(_cav.radius, s.spread * CavitationTuning.pelletSpread);
        const hold = cavityHold(on, blast.info!, s.bone);
        // As thick as the widest part its pellets struck: a blast across the chest and neck balloons the chest.
        let thick = capRadius(blast.info!, s.bone);
        const reach2 = (CavitationTuning.pelletReach * blast.size) ** 2;
        for (let j = 0; j < blast.count; j++) {
          const w = _world[j]!;
          if ((w.x - s.x) ** 2 + (w.y - s.y) ** 2 + (w.z - s.z) ** 2 <= reach2) thick = Math.max(thick, capRadius(blast.info!, w.bone));
        }
        // The cluster centre spans several surfaces. Use it for a single contact without claiming a precise skin hit.
        on.cavitate!(s.bone, _p.set(s.x, s.y, s.z), _dir.set(s.dx, s.dy, s.dz), undefined, pulseHeight(on, s.bone, _cav.height), width,
          CavitationTuning.reach * blast.size, cavityGirth(width, thick), hold, 1, true);
      }
      blast.on = null;
      blast.info = null;
    }
    this.blastCount = 0;
  }

  /** Pending pellets belong to the original skeleton until the end of this frame. */
  forgetPellets(on: Flesh, mask?: Uint8Array): void {
    if (this.volleys.delete(on)) on.batchOrganTracks!(false);
    for (let b = 0; b < this.blastCount; b++) {
      const blast = this.blasts[b]!;
      if (blast.on !== on) continue;
      if (mask) {
        for (let i = blast.count - 1; i >= 0; i--) {
          const h = blast.hits[i]!;
          if (!mask[h.bone]) continue;
          blast.hits[i] = blast.hits[--blast.count]!;
          blast.hits[blast.count] = h;
        }
        if (blast.count) return;
      }
      blast.on = null;
      blast.info = null;
      this.blasts[b] = this.blasts[--this.blastCount]!;
      this.blasts[this.blastCount] = blast;
      return;
    }
  }

  /** Pellets kept for a swell are dropped (gore's `clear`). */
  clearPellets(): void {
    this.finishVolleys();
    for (let b = 0; b < this.blastCount; b++) { this.blasts[b]!.on = null; this.blasts[b]!.info = null; }
    this.blastCount = 0;
  }

  /** Bodies a frame's blasts may swell, each with room for a Deuce's two barrels of pellets. */
  private readonly blasts: Blast[] = Array.from({ length: 8 }, () => ({
    on: null, info: null, size: 1, count: 0, hits: Array.from({ length: 32 }, newPelletHit),
  }));
  private blastCount = 0;

  /** A hit on a loose limb: holes, but nothing left to break. */
  onLimb(limb: Flesh, info: RigInfo, d: DamageInfo, bone: number, point: THREE.Vector3, machine = false): void {
    if (d.type === 'fire' || d.type === 'shock' || d.type === 'true' || d.type === 'explosive') return;
    this.beginContact(d, machine);
    const size = (info.rig.height / 1.85) ** 0.7;
    limb.bones[bone]!.updateWorldMatrix(true, false);
    if (d.type === 'slash') this.gash(limb, info, d, bone, point, 0.4, size);
    else if (d.type === 'melee' || d.type === 'crush') return;
    else if (d.type === 'pellet' || isShotgunSource(d.source)) this.pellet(limb, bone, point, d.dir, size, d.from, d.surface);
    else this.bullet(limb, info, d, BITES[woundSource(d)] ?? SMALL, bone, point, size, machine);
  }
}

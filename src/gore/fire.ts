/**
 * Fire on bodies. One list of everything alight or smouldering: the living (fed each frame by whoever keeps them
 * burning), corpses, and limbs cut from either. It is what makes fire finish the job: flames come off the whole body
 * and not one point on the chest, a corpse burns on for seconds and blackens the rest of the way, then smoulders for
 * half a minute with a fading glow in its cracks, and it leaves soot under it and not a red pool.
 *
 * Nothing here hurts anything: it is the look. Each screen runs its own from the same facts (burning is a synced status,
 * a death by fire arrives as its damage type), so nothing of it goes on the wire.
 *
 * Cost is held by caps: `max` things at once, the nearest `near` at the full rate, a budget of licks a second over all
 * of them, and a light and a shimmer for the nearest few only.
 */
import * as THREE from 'three';
import { CG, type BurnKind, type CharacterInstance, type Ctx, type RayHit, type SeveredLimb } from '../core/contracts';
import { clamp, rand } from '../core/math';
import { DevFlags } from '../core/devflags';
import { ARCHETYPES } from '../characters/archetypes';
import type { RigDef } from '../characters/rig';
import type { Rag } from './rag';
import { CAP_STRIDE, MAX_BONES, rigInfo, type RigInfo } from './rigInfo';
import { BurnAway, BurnAwayField } from './burnBody';
import { keepSpecks, makeSpecks, MAX_SPECKS, phosRate, phosSparks, phosSpecksDrawn, PhosTuning, specksFor, type Specks } from './phosphorus';

export const FireTuning = {
  /** Bodies and limbs alight or smouldering at once. A new fire past it takes the place of the coldest. */
  max: 40,
  /** Seconds a corpse burns on after death, and a limb. */
  corpseBurn: [5, 8] as readonly [number, number],
  limbBurn: [3, 5] as readonly [number, number],
  /** The last share of that in which the flames die down. */
  dieDown: 0.4,
  /** Seconds it smoulders once the flames are out. A man whose fire went out while he lived smokes for `putOut`. */
  smoulder: 30,
  putOut: 3,
  /** Licks of flame a second off a whole man at full heat. */
  rate: 26,
  /** The nearest this many burn at the full rate, the rest at `farRate` of it. */
  near: 6,
  farRate: 0.45,
  /** Licks a second over everything. Past it every fire thins alike. */
  budget: 300,
  /** The nearest this many throw a flickering light on what is round them, and a heat shimmer. */
  lights: 3,
  shimmers: 3,
  /** Candela and metres of that light at full heat on a man-sized body. */
  light: [2.6, 4.6] as readonly [number, number],
  lightRadius: 6.5,
  /** Char past which a body leaves soot and not blood where it comes to rest. */
  sootFrom: 0.5,
  /** Seconds without being fed before a living body's fire is taken to be out. */
  hold: 0.2,
  /**
   * A burning corpse draws up as it chars: elbows and knees bend, the thighs come up, the back rounds (the heat shortens
   * the muscles). `curl` is how far, 0..1; it happens over the first `curlBy` of the corpse's burning and is held `curlHold`
   * of it more so the limbs arrive, by joint drives of `curlDrive`; the nearest `curls` burning corpses do it, the rest lie
   * as they fell. Radians: elbow, knee, hip, spine.
   */
  curl: 1,
  curlBy: 0.55,
  curlDrive: 0.9,
  curlHold: 0.2,
  curls: DevFlags.boxer ? 8 : 4,
  curlPose: DevFlags.boxer ? { elbow: 2.5, knee: 2.2, hip: 1.5, spine: 0.7 } : { elbow: 2, knee: 1.25, hip: 0.75, spine: 0.3 },
  /**
   * The boxer's curl (gore overhaul 2, stage 3b; `DevFlags.boxer`, `?boxer=0` for the curl above alone). On top of
   * `curlPose`: the shoulders brought forward and in so the fists come up near the chin (`shoulder`, a rotation vector from
   * bind for the left arm, mirrored for the right), the thighs a little apart (`thighOut`), the head drawn back against
   * the rounded back (`neck`), the wrists bent in (`wrist`, a rotation vector, left hand) and the toes pointed (`ankle`).
   *
   * How far and how fast go with the heat (`curlPlan`): `dose` 0..1 is how cooked the body was when it died (the fire
   * rules' share burnt through, `cooked`, or this screen's own seconds alight against the rules' times), and at full a body
   * draws all the way up in `fastest` seconds; at none it goes `least` of the way in `slowest`. One killed outright by fire,
   * with no time alight, counts as `unfed`. It is kept awake `settle` seconds after it gets there, then frozen as it lies.
   */
  boxer: {
    shoulder: [-0.85, -0.95, -0.5] as readonly [number, number, number],
    thighOut: 0.14,
    neck: 0.35,
    wrist: [-0.25, 0, -1.0] as readonly [number, number, number],
    ankle: 0.5,
    drive: 1,
    fastest: 1.2,
    slowest: 4.5,
    least: 0.35,
    unfed: 0.7,
    settle: 1.2,
    /** Seconds alight that the fire rules count as burnt through (EnemyManager: 1 s for a direct or sticky flame, 2.5 else). */
    through: [1, 2.5] as readonly [number, number],
  },
  /**
   * The fire burns through the skin (F2; `setBurnThrough`, drawn by the skin shader). Alive, once the char is past
   * `eatFrom`, by `eatAlive` a second up to `eatAliveMax`: patches of bared muscle on a man who has burned for some seconds.
   * A corpse goes on to `eatMax` over its burning: charred meat in the splits of its crust, slivers of bone at the face,
   * shins and hands. It was 1.0 from 23 Nov 2026 (`?burnlook=0` still is), which turned the clothed body into a cream
   * skeleton; at 0.75 it stays black (gore overhaul audit b, 2026-12-02).
   */
  eatFrom: 0.45,
  eatAlive: 0.16,
  eatAliveMax: 0.65,
  eatMax: DevFlags.burnLook ? 0.75 : 1.0,
  /**
   * What a burnt body leaves on the floor round where it lay, past the soot (`scorch`, the charred look): a wide singe of
   * soot, `singe` times the mark's size across, under the rest. A limb leaves its one soot mark only.
   */
  singe: 2,
};

const enum Phase { Alive, Corpse, Smoulder }

/** The boxer's curl for a body that died this cooked (0..1): how far it draws up, 0..1, and in how many seconds. */
export function curlPlan(dose: number, out: { amount: number; seconds: number } = { amount: 0, seconds: 0 }): { amount: number; seconds: number } {
  const b = FireTuning.boxer;
  const d = clamp(dose);
  out.amount = FireTuning.curl * (b.least + (1 - b.least) * d);
  out.seconds = b.slowest + (b.fastest - b.slowest) * d;
  return out;
}

/**
 * How cooked a body was when it died, 0..1, for its curl: the fire rules' share burnt through if its owner said
 * (`cooked`, the host's and single player's `burnCooked`), else its seconds alight against the rules' times for what it
 * burned with (`sticky`: napalm, a flamethrower, white phosphorus). Killed outright by fire, never alight: `unfed`.
 */
export function doseOf(cooked: number, aliveSeconds: number, sticky: boolean, through = 0): number {
  const b = FireTuning.boxer;
  if (cooked <= 0 && aliveSeconds <= 0) return b.unfed;
  return clamp(Math.max(cooked, aliveSeconds / throughOf(through, sticky)));
}

/** Seconds alight that burn a body through: what its owner said (a slow burn, enemies/slowBurn.ts), else the rules' by kind. */
export function throughOf(through: number, sticky: boolean): number {
  return through > 0 ? through : FireTuning.boxer.through[sticky ? 0 : 1];
}

/** Rigs that are built, not grown: they do not draw up in the heat. */
const MACHINES = new Set(ARCHETYPES.filter(a => a.stumps === 'machine').map(a => a.id));

/**
 * The instance colour that says how burnt a rigid piece of a body is, 0..1: red 1 is not at all. The wet materials of
 * loose meat and cut faces cook by it (cooked.ts); the skin's own material reads the char back out of it and burns the
 * piece as it burns a body (characters/material.ts, "a rigid piece of a burnt body"). `vary` breaks a heap of them up.
 * `born` is the world time the piece was made.
 */
export function burnTint(out: THREE.Color, burn: number, vary = 0, born = 0, bloodLayer = 0): THREE.Color {
  const k = clamp(burn) * (vary > 0 ? 1 - vary * Math.random() : 1);
  // Only the red is a colour. Green is world time (`born`/`splitAt`, cooked.ts & cutBleed.ts), and blue is an optional
  // 1-based `tBloodMap` layer for sliced halves (0 = clean, characters/material.ts).
  return out.setRGB(1 - k * 0.94, born, bloodLayer);
}

/**
 * A rigid piece of a body that burns: a blade's half, a piece of a burst trunk (sliced.ts). It has no bones, so its flames
 * come off its own box, and its char is its own to draw (`setBurn`).
 */
export interface BurningPiece {
  /** The mesh. Out of the scene, its fire is over. */
  readonly root: THREE.Object3D;
  /** 0..1 char, as a body's. */
  readonly burn: number;
  setBurn(amount: number): void;
  /** Its box, in the mesh's own frame. */
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
}

/**
 * What is left of a fire while its body is baked into the far batch (far.ts): a baked body has no skin to char or glow, so
 * its entry only smokes, from the points it lies at, and is handed back to the body when it is stood up again.
 */
export class ParkedFire {
  readonly root: THREE.Object3D;
  burn = 1;
  readonly hips = new THREE.Vector3();
  yaw = 0;
  constructor(root: THREE.Object3D, readonly points: Float32Array) {
    this.root = root;
  }
}

/** What can burn: a body, a limb cut from one, a rigid piece of one, or a baked body's parked fire. */
type Burnable = CharacterInstance | SeveredLimb | BurningPiece | ParkedFire;
type Skinned = CharacterInstance | SeveredLimb;
const isPiece = (s: Burnable): s is BurningPiece => (s as BurningPiece).min !== undefined;

class Fire {
  live = false;
  source: Burnable | null = null;
  /** The body, when it is one: a corpse is only ours while gore has it. */
  body: CharacterInstance | null = null;
  info: RigInfo | null = null;
  scale = 1;
  phase: Phase = Phase.Alive;
  fedAt = 0;
  since = 0;
  /** Seconds this phase lasts: the corpse's burning, then its smouldering. */
  lasts = 0;
  charFrom = 0;
  fireproof = false;
  /** It is dead: a corpse or a limb. Only those burn on by themselves. */
  dead = false;
  /** 0..1, the flames now. */
  heat = 1;
  /** Among the nearest, so at the full rate. */
  near = true;
  acc = 0;
  smokeAcc = 0;
  nextLight = 0;
  nextShimmer = 0;
  nextGlow = 0;
  nextSpit = 0;
  scorched = false;
  /** Seconds water has been on it. */
  soaked = 0;
  scorchTries = 0;
  nextScorch = 0;
  dist2 = 0;
  readonly at = new THREE.Vector3();
  /** Capsules of the rig still on it, and the running total of their weights. */
  readonly caps = new Uint8Array(MAX_BONES);
  readonly weights = new Float32Array(MAX_BONES);
  capCount = 0;
  /** Its share of a whole body of its rig, by skin, times the square of that body's size: 1 is a whole man. */
  amount = 1;
  /** 0..1, how far the fire has burnt through its skin, and where that stood when it died. */
  eaten = 0;
  eatenFrom = 0;
  /** 0..1, how far the heat has drawn this corpse up, and whether it is one of the few still doing so. */
  curl = 0;
  curling = false;
  /**
   * The boxer's curl: the fire rules' share burnt through, as its owner last said (0 if never); when it died (world
   * seconds; 0 not yet); how far and how fast it draws up from there (`curlPlan`), and how far along that it is, 0..1.
   */
  cooked = 0;
  curlAt = 0;
  curlAmount = 0;
  curlSeconds = 1;
  curlU = 0;
  /** Its curl is planned (it died as a flesh humanoid) but has not begun: it starts once its fall is over. */
  curlPlanned = false;
  /** Its skin burning away (stage 3a, burnBody.ts). */
  readonly away = new BurnAway();
  /** Its uid (where its melting helmet's drips hang) and its fire's rate (thermite's), as the living body last said. */
  seed = 0;
  rate = 1;
  /** Seconds alight that burn it through, as the living body last said (a slow burn), or 0 for the rules' time by kind. */
  through = 0;
  /** A flesh humanoid: the only kind that draws up. */
  flesh = false;
  /** Each joint's pose, relative to its parent, when its curl began (four floats a bone): the curl starts from there. */
  readonly curlFrom = new Float32Array(MAX_BONES * 4);
  /** A rigid piece: flames come off its box, not off capsules. */
  piece: BurningPiece | null = null;
  /** A baked body: smoke comes off the points it lies at. */
  parked: ParkedFire | null = null;
  /** Last ember glow value pushed to skin.setEmber, or -1 if unsynced. */
  ember = -1;
  /** What it burns with, for its sound: the living body's, handed on to its corpse and its pieces. */
  kind: BurnKind = 'fire';
  /**
   * White phosphorus (stage 3c; phosphorus.ts): it burns as specks stuck to it, not as flames. Its specks (none on a
   * rigid piece, which spits from anywhere on itself), the world time it caught, what each speck owes of dots and sparks,
   * its place among the bodies burning with it (nearest 0), and the floor its sparks bounce on.
   */
  phos = false;
  readonly specks: Specks = makeSpecks();
  phosAt = 0;
  readonly dotAcc = new Float32Array(MAX_SPECKS);
  readonly spitAcc = new Float32Array(MAX_SPECKS);
  phosSmokeAcc = 0;
  phosRank = 0;
  floorY = -1e6;
  nextFloor = 0;
}

const _p = new THREE.Vector3();
const _o = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _up = new THREE.Vector3(0, 1, 0);
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const LIGHT = 0xff7a30;
const _n = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const _plan = { amount: 0, seconds: 1 };
const _rv = new THREE.Vector3();
const _rq = new THREE.Quaternion();
const _cq = new THREE.Quaternion();
const _tq = new THREE.Quaternion();
/** A rotation vector, scaled by `k`, as a quaternion. */
function fromRotation(x: number, y: number, z: number, k: number, out: THREE.Quaternion): THREE.Quaternion {
  _rv.set(x * k, y * k, z * k);
  const angle = _rv.length();
  return angle < 1e-6 ? out.identity() : out.setFromAxisAngle(_rv.multiplyScalar(1 / angle), angle);
}

/** The skin of a whole body of this rig, in the measure `FireField.measure` weighs capsules by. */
const skins = new WeakMap<RigInfo, number>();
function wholeSkin(info: RigInfo): number {
  let total = skins.get(info);
  if (total === undefined) {
    total = 0;
    for (let c = 0; c < info.capCount; c++) total += capSkin(info, c);
    skins.set(info, total);
  }
  return total || 1;
}

function capSkin(info: RigInfo, c: number): number {
  const o = c * CAP_STRIDE;
  const caps = info.caps;
  const r = caps[o + 6]!;
  return (Math.hypot(caps[o + 3]! - caps[o]!, caps[o + 4]! - caps[o + 1]!, caps[o + 5]! - caps[o + 2]!) + 2 * r) * r;
}

/**
 * The way a body or a limb lies along the floor, as the turn about up that a decal's long axis takes (render/Decals.ts
 * `lay`): from its first bone to its last. Anything with no bones lies no particular way.
 */
function lieOf(source: Burnable): number {
  if (source instanceof ParkedFire) return source.yaw;
  const bones = (source as Skinned).bones;
  if (!bones || bones.length < 2) return rand(0, Math.PI * 2);
  const a = bones[0]!.matrixWorld.elements;
  // The head end of a body, the far end of a limb: bone 1 onward are its chain, and the first far enough off will do.
  for (let i = bones.length - 1; i > 0; i--) {
    const b = bones[i]!.matrixWorld.elements;
    const dx = b[12]! - a[12]!, dz = b[14]! - a[14]!;
    if (dx * dx + dz * dz > 0.04) return Math.atan2(dx, dz);
  }
  return rand(0, Math.PI * 2);
}

export class FireField {
  private readonly fires: Fire[] = Array.from({ length: FireTuning.max }, () => new Fire());
  private readonly by = new Map<Burnable, Fire>();
  /** Licks drawn in the last frame, for the checks. */
  licks = 0;
  /** White phosphorus sparks thrown in the last frame, for the checks. */
  sparks = 0;
  /** Which of an entry's capsules `pointOn` last chose. */
  private lastCap = 0;
  /** Reusable scratch array for sorting active flaming fires by distance without allocation. */
  private readonly flamingScratch: Fire[] = [];
  /** The same, for the corpses that may curl. */
  private readonly curlScratch: Fire[] = [];

  /**
   * @param isCorpse True while gore has this body as a corpse: dead, not being vaporized, not handed back.
   * @param ragOf That corpse's ragdoll while it is still simulated, for the heat's curl.
   */
  constructor(
    private readonly ctx: Ctx,
    private readonly isCorpse: (char: CharacterInstance) => boolean,
    private readonly ragOf: (char: CharacterInstance) => Rag | null = () => null,
  ) {
    this.awayField = new BurnAwayField(ctx);
  }

  /** Burnt away (stage 3a): the skin's burn-open, its burn points and the melting headgear (burnBody.ts). */
  private readonly awayField: BurnAwayField;

  /**
   * One frame of a body's skin burning away (stage 3a): how cooked it is alive (the fire rules' share, or its own seconds
   * alight on a co-op guest's copy), or how far through its corpse's burning; and now and then another place it catches.
   */
  private burnAway(f: Fire, skin: Skinned, now: number, dt: number): void {
    const alive = f.phase === Phase.Alive && !f.dead;
    // Its own seconds alight run at its fire's rate, as the host's `burnCooked` does: a guest's copy under thermite keeps up.
    const secs = Math.max(0, f.fedAt - f.since) * f.rate;
    const through = throughOf(f.through, f.kind !== 'fire');
    const dose = alive ? clamp(Math.max(f.cooked, secs / through)) : 1;
    const k = f.phase === Phase.Corpse ? (now - f.since) / f.lasts : 1;
    this.awayField.step(f.away, skin, alive, dose, alive ? Math.max(0, secs - through) : 0, k, f.dead, dt, f.rate, f.seed);
    const body = f.body!;
    if (f.heat > 0.3 && f.capCount > 0 && body.setBurnOrigin && f.away.wantsPoint(now, skin)) {
      this.pointOn(f, _p);
      body.setBurnOrigin(f.info!.capBone[f.caps[this.lastCap]!]!, _p);
    }
    // White phosphorus (stage 3c): the biggest few of its specks eat holes round themselves.
    if (f.phos) this.awayField.specks(skin, this.specks(f.body!), now - f.phosAt);
  }

  /**
   * The heat is still drawing this corpse up: gore keeps its ragdoll awake until it is done, and then freezes it as it
   * lies, which is what holds the pose.
   */
  curling(char: CharacterInstance): boolean {
    return this.by.get(char)?.curling === true;
  }

  /**
   * Draws a burning corpse's limbs up by `f.curl`, through its own joint muscles: each named joint is given a flexed
   * target and a share of drive. Flesh humanoids only: the names are the humanoid rig's, and anything else has none of them.
   */
  private drawUp(f: Fire): void {
    const rag = f.body ? this.ragOf(f.body) : null;
    if (!rag?.active) {
      f.curling = false;
      return;
    }
    const t = FireTuning;
    const pose = t.curlPose;
    const bones = f.info!.rig.bones;
    const drive = f.curl * t.curlDrive;
    for (const c of rag.parts) {
      const m = c.muscle;
      if (!c.parent || !m || m.broken) continue;
      const name = bones[c.bone]!.name;
      if (name.startsWith('foreArm')) m.pose.setFromAxisAngle(m.hingeAxis, clamp(-pose.elbow * f.curl, m.lo, m.hi));
      else if (name.startsWith('shin')) m.pose.setFromAxisAngle(m.hingeAxis, clamp(pose.knee * f.curl, m.lo, m.hi));
      else if (name.startsWith('thigh')) m.pose.setFromAxisAngle(X_AXIS, -pose.hip * f.curl);
      else if (name === 'spine' || name === 'chest') m.pose.setFromAxisAngle(X_AXIS, pose.spine * f.curl);
      else if (name.startsWith('upperArm') && m.hasRelax) m.pose.copy(m.relax);
      else continue;
      m.drive = Math.max(m.drive, drive);
    }
    // A body at rest is asleep, and a sleeping chain's muscles are not stepped.
    for (const c of rag.parts) if (c.body.isSleeping()) c.body.wakeUp();
  }

  /**
   * The boxer's curl, for the nearest `curls` corpses whose ragdolls are awake (a frozen one holds what it froze in, and
   * takes no place). One still drawing up keeps its chain awake and unfrozen; one done holds its pose through its muscles
   * while it is awake (shot, kicked) and is otherwise left to settle and freeze as any body does.
   */
  private chooseCurls(now: number, dt: number): void {
    const list = this.curlScratch;
    list.length = 0;
    for (const f of this.fires) {
      if (!f.live) continue;
      f.curling = false;
      if (!f.curlPlanned || !f.body) continue;
      if (!this.ragOf(f.body)?.active) continue;
      list.push(f);
    }
    if (list.length > 1) list.sort((a, b) => a.dist2 - b.dist2);
    const n = Math.min(list.length, FireTuning.curls);
    for (let i = 0; i < n; i++) {
      const f = list[i]!;
      const drawing = f.curlAt === 0 || now - f.curlAt < f.curlSeconds + FireTuning.boxer.settle;
      f.curling = this.drawUpBoxer(f, now, dt) && drawing;
    }
  }

  /**
   * One frame of the boxer's curl on a corpse: each joint's target goes from where it lay when the curl began to the
   * boxer's pose by the curl's progress, with a firm drive, so nothing is yanked straight first. Not while its fall is
   * still being played out (`collapse`): the curl's clock starts when that is over, from the pose it fell into. False if
   * it has no ragdoll awake.
   */
  private drawUpBoxer(f: Fire, now: number, dt: number): boolean {
    const rag = this.ragOf(f.body!);
    if (!rag?.active) return false;
    if (rag.muscle?.collapse || rag.muscle?.seizing) return true;
    const t = FireTuning;
    const pose = t.curlPose;
    const b = t.boxer;
    const bones = f.info!.rig.bones;
    const from = f.curlFrom;
    if (f.curlAt === 0) {
      f.curlAt = now;
      f.curlU = 0;
      f.curl = 0;
      for (const c of rag.parts) {
        if (!c.parent) continue;
        const pr = c.parent.body.rotation();
        const cr = c.body.rotation();
        _rq.set(-pr.x, -pr.y, -pr.z, pr.w).multiply(_cq.set(cr.x, cr.y, cr.z, cr.w));
        _rq.toArray(from, c.bone * 4);
      }
    }
    const a = f.curlAmount;
    const u = f.curlU;
    const s = u * u * (3 - 2 * u);
    // Firm from the start: the target starts where the joint is.
    const drive = b.drive * Math.min(1, 0.35 + u * 2);
    for (const c of rag.parts) {
      const m = c.muscle;
      if (!c.parent || !m || m.broken) continue;
      const name = bones[c.bone]!.name;
      const side = name.endsWith('R') ? -1 : 1;
      const target = _tq;
      if (name.startsWith('foreArm')) target.setFromAxisAngle(m.hingeAxis, clamp(-pose.elbow * a, m.lo, m.hi));
      else if (name.startsWith('shin')) target.setFromAxisAngle(m.hingeAxis, clamp(pose.knee * a, m.lo, m.hi));
      else if (name.startsWith('thigh')) fromRotation(-pose.hip, 0, side * b.thighOut, a, target);
      else if (name === 'chest' || name === 'spine') fromRotation(pose.spine, 0, 0, a, target);
      else if (name === 'head') fromRotation(-b.neck, 0, 0, a, target);
      else if (name.startsWith('upperArm')) fromRotation(b.shoulder[0], side * b.shoulder[1], side * b.shoulder[2], a, target);
      else continue;
      _cq.fromArray(from, c.bone * 4);
      m.pose.slerpQuaternions(_cq, target, s);
      m.drive = Math.max(m.drive, drive);
    }
    // The hands and feet have no bodies of their own: their bones are turned straight, easing in with the curl.
    const k = 1 - Math.exp(-6 * dt * Math.max(s, 0.15));
    const src = f.body!.bones;
    for (let i = 0; i < bones.length; i++) {
      const name = bones[i]!.name;
      const side = name.endsWith('R') ? -1 : 1;
      if (name.startsWith('hand')) fromRotation(b.wrist[0], side * b.wrist[1], side * b.wrist[2], a, _tq);
      else if (name.startsWith('foot')) fromRotation(b.ankle, 0, 0, a, _tq);
      else continue;
      src[i]?.quaternion.slerp(_tq, k);
    }
    // A body at rest is asleep, and a sleeping chain's muscles are not stepped. Done, it is let sleep.
    if (u < 1 || now - f.curlAt < f.curlSeconds + b.settle) for (const c of rag.parts) if (c.body.isSleeping()) c.body.wakeUp();
    return true;
  }

  /**
   * A living body is alight this frame. Call it every frame it burns. `kind` is what it burns with, for its sound.
   * `cooked` is the fire rules' share of it burnt through (EnemyManager `burnCooked`), which sets how hard it curls if it
   * dies; leave it out and its own seconds alight stand for it. `seed` (the enemy's uid) places a white phosphorus burn's
   * specks, so every screen puts them in the same places (phosphorus.ts); without one they fall anywhere. It also hangs its
   * melting helmet's drips (headgearMelt.ts). `rate` is its fire's speed (thermite's `burnRate`; 1 ordinary fire).
   * `through` is the seconds alight that burn it through when the owner's rules say (a man's slow burn,
   * enemies/slowBurn.ts); leave it out for the rules' time by what it burns with.
   */
  feed(char: CharacterInstance, fireproof = false, kind?: BurnKind, cooked?: number, seed?: number, rate?: number, through?: number): void {
    if (!DevFlags.fire) return;
    let f = this.by.get(char) ?? null;
    if (!f) {
      f = this.take(char, char, char.rig, fireproof);
      if (!f) return;
      if (kind === 'wp') this.phosphorus(f, seed);
      // Lit by something with no point of its own (a patch he stood in, the man beside him): it catches somewhere on him,
      // and white phosphorus where its biggest speck is. A flame that struck him has already said where (`setBurnOrigin`
      // keeps the first).
      if (f.capCount > 0 && char.setBurnOrigin) {
        if (f.phos && f.specks.count > 0) char.setBurnOrigin(f.specks.bone[0]!, this.speckAt(f, 0, _p, null));
        else {
          this.pointOn(f, _p);
          char.setBurnOrigin(f.info!.capBone[f.caps[this.lastCap]!]!, _p);
        }
      }
    } else if (f.phase !== Phase.Alive) {
      // Lit again while it smoked.
      f.phase = Phase.Alive;
      f.heat = 1;
    }
    f.fedAt = this.ctx.time.elapsed;
    if (kind) f.kind = kind;
    if (seed !== undefined) f.seed = seed;
    if (rate !== undefined) f.rate = Math.max(1, rate);
    f.through = through ?? 0;
    if (kind === 'wp') {
      if (!f.phos) this.phosphorus(f, seed);
    } else if (kind) f.phos = false;
    if (cooked !== undefined && cooked > f.cooked) f.cooked = cooked;
  }

  /**
   * It died burning or by fire: the corpse burns on, blackens the rest of the way, then smoulders. Call it before the
   * body is handed over (`ragdoll`, `collapse`, `gib`...), so a limb or a piece thrown off by that death burns too.
   */
  burnOn(char: CharacterInstance, fireproof = false): void {
    if (!DevFlags.fire) return;
    const f = this.by.get(char) ?? this.take(char, char, char.rig, fireproof);
    if (!f) return;
    this.toCorpse(f, FireTuning.corpseBurn);
  }

  /**
   * A limb has just come off `char`, with its skin as the body's was. If the body is burning or smoking the limb goes on
   * doing so; and the body's own flames stop coming from what it lost.
   */
  split(char: CharacterInstance, piece: SeveredLimb, onPiece: Uint8Array): void {
    const from = this.by.get(char);
    if (!from) return;
    this.measure(from, null);
    const f = this.take(piece, null, char.rig, from.fireproof, onPiece);
    if (from.phos) {
      // Its specks go with what they were stuck to: the limb's are off the body, and the body's are what is left on it.
      if (f) {
        keepSpecks(from.specks, f.specks, bone => onPiece[bone] === 1);
        f.phos = true;
        f.phosAt = from.phosAt;
      }
      const body = char as CharacterInstance & { isHidden?(bone: number): boolean };
      keepSpecks(from.specks, from.specks, bone => body.isHidden?.(bone) !== true && onPiece[bone] !== 1);
    }
    if (!f) return;
    f.heat = from.heat;
    f.kind = from.kind;
    if (from.phase === Phase.Smoulder) {
      f.phase = Phase.Smoulder;
      f.dead = true;
      f.since = from.since;
      f.lasts = from.lasts;
      f.charFrom = piece.burn ?? 0;
    } else {
      this.toCorpse(f, FireTuning.limbBurn);
    }
  }

  /**
   * A rigid piece has just been cut or broken from `char` (a blade's half, a piece of a burst trunk), drawn with the
   * body's char. If the body is burning or smoking, the piece goes on doing so: a body cut in two while it burns is two
   * burning halves. `share` is how much of the body's fire it takes, 0..1.
   */
  pieceOf(char: CharacterInstance, piece: BurningPiece, share = 1): void {
    const from = this.by.get(char);
    if (!from || !DevFlags.fire) return;
    const f = this.take(piece, null, null, from.fireproof);
    if (!f) return;
    f.heat = from.heat;
    f.kind = from.kind;
    // White phosphorus on a piece spits from anywhere on it: it has no bones for specks.
    f.phos = from.phos;
    f.phosAt = from.phosAt;
    f.amount *= share;
    if (from.phase === Phase.Smoulder) {
      f.phase = Phase.Smoulder;
      f.dead = true;
      f.since = from.since;
      f.lasts = from.lasts;
      f.charFrom = piece.burn;
    } else {
      this.toCorpse(f, FireTuning.limbBurn);
    }
  }

  /**
   * `char` is about to be baked into the far batch (gore/far.ts) while it smoulders: its fire is parked on the points it
   * lies at (`points`, world, three floats each) and goes on smoking there. Null if it has no fire, or flames still on it
   * (a baked copy cannot burn: gore does not bake those). Hand the result to `resume` when the body is stood up again.
   */
  park(char: CharacterInstance, root: THREE.Object3D, points: Float32Array): ParkedFire | null {
    const f = this.by.get(char);
    if (!f || f.phase !== Phase.Smoulder || points.length < 3) return null;
    const parked = new ParkedFire(root, points);
    parked.burn = char.burn ?? 1;
    const hip = char.bones?.[0];
    if (hip) {
      const e = hip.matrixWorld.elements;
      parked.hips.set(e[12]!, e[13]!, e[14]!);
    } else {
      parked.hips.set(points[0]!, points[1]!, points[2]!);
    }
    parked.yaw = lieOf(char);
    this.by.delete(char);
    this.by.set(parked, f);
    f.source = parked;
    f.parked = parked;
    f.body = null;
    f.info = null;
    f.capCount = 1;
    return parked;
  }

  /**
   * A baked body has been stood up again as `char`: its parked fire is its own again, where it had got to. With none left
   * (it went cold while it was baked) the glow its skin was baked with is put out.
   */
  resume(parked: ParkedFire | null, char: CharacterInstance): void {
    const f = parked ? this.by.get(parked) : undefined;
    if (!f || !parked) {
      char.setEmber?.(0);
      return;
    }
    this.by.delete(parked);
    this.by.set(char, f);
    f.source = char;
    f.parked = null;
    f.body = char;
    f.info = rigInfo(char.rig);
    f.scale = char.rig.height / 1.85;
    f.flesh = char.rig.bones[6]?.name === 'foreArmL' && !MACHINES.has(char.archetype);
    f.ember = -1;
    this.measure(f, null);
  }

  /**
   * The white phosphorus specks burning on a body or a limb cut from one, or null if it is not burning with it (stage 3c;
   * phosphorus.ts `Specks`): for each, the rig bone it is stuck to and the point in that bone's space, biggest first. The
   * same on every screen. The skin's burn holes (stage 3a) read these; see docs/notes/gore.md, "White phosphorus".
   */
  specks(source: CharacterInstance | SeveredLimb): Specks | null {
    const f = this.by.get(source);
    return f?.phos && f.specks.count > 0 ? f.specks : null;
  }

  /** It burns with white phosphorus from now: its specks are placed from `seed`, on what is left of it. */
  private phosphorus(f: Fire, seed: number | undefined): void {
    if (!DevFlags.phosphorus || f.fireproof) return;
    f.phos = true;
    f.phosAt = this.ctx.time.elapsed;
    f.specks.count = 0;
    if (!f.info || !f.body) return;
    const body = f.body as CharacterInstance & { isHidden?(bone: number): boolean };
    specksFor(seed ?? Math.floor(Math.random() * 0x7fffffff), f.info, f.specks, bone => body.isHidden?.(bone) !== true);
  }

  /** Speck `i` of a fire, in the world, and the way out of the skin there into `out` if given. */
  private speckAt(f: Fire, i: number, at: THREE.Vector3, out: THREE.Vector3 | null): THREE.Vector3 {
    const m = (f.source as Skinned).bones[f.specks.bone[i]!]!.matrixWorld;
    at.fromArray(f.specks.at, i * 3).applyMatrix4(m);
    if (out) out.fromArray(f.specks.out, i * 3).transformDirection(m);
    return at;
  }

  /** The body, limb or piece is gone from the world, or is somebody else's now. */
  forget(source: Burnable): void {
    const f = this.by.get(source);
    if (f) this.drop(f);
  }

  /** Whether anything is still burning or smoking on this. */
  has(source: Burnable): boolean {
    return this.by.has(source);
  }

  /** Burnt enough that what it leaves where it lies is soot. */
  sooted(source: Burnable): boolean {
    return DevFlags.fire && (source.burn ?? 0) >= FireTuning.sootFrom;
  }

  /**
   * How hot it still is, 0..1: 1 with flames on it, then the glow in its cracks as it smoulders (0.6 at most, cooling to
   * nothing), 0 once its fire has left it. What a round knocks out of it glows by this (`ashFlakes`).
   */
  heatOf(source: Burnable): number {
    const f = this.by.get(source);
    if (!f) return 0;
    if (f.phase !== Phase.Smoulder) return 1;
    return f.ember > 0 ? f.ember : 0;
  }

  /** Whether this thing has flames on it now. */
  flaming(source: Burnable): boolean {
    const f = this.by.get(source);
    return !!f && f.phase !== Phase.Smoulder;
  }

  /**
   * A burnt body or limb has come to rest at `at`: the soot under it, if its fire has not left it already. `size`
   * is the mark's, metres.
   */
  rest(source: Burnable, at: THREE.Vector3, size: number): void {
    const f = this.by.get(source);
    if (f?.scorched) return;
    if (this.scorch(at, size, lieOf(source)) && f) f.scorched = true;
  }

  /** Soot on the floor under `at` with no body to lie in it: where a burnt body burst. */
  sootAt(at: THREE.Vector3, size: number): void {
    if (DevFlags.fire) this.scorch(at, size);
  }

  private take(source: Burnable, body: CharacterInstance | null, rig: RigDef | null, fireproof: boolean, only: Uint8Array | null = null): Fire | null {
    let f: Fire | null = null;
    let coldest: Fire | null = null;
    for (const c of this.fires) {
      if (!c.live) {
        f = c;
        break;
      }
      // The one to give up is smouldering and nearest its end; failing that, the corpse that has burnt longest.
      if (c.phase === Phase.Alive) continue;
      if (!coldest || c.phase > coldest.phase || (c.phase === coldest.phase && c.since < coldest.since)) coldest = c;
    }
    if (!f) {
      if (!coldest) return null;
      this.drop(coldest, true);
      f = coldest;
    }
    const now = this.ctx.time.elapsed;
    f.live = true;
    f.source = source;
    f.body = body;
    f.info = rig ? rigInfo(rig) : null;
    f.scale = rig ? rig.height / 1.85 : 1;
    f.piece = isPiece(source) ? source : null;
    f.parked = null;
    f.phase = Phase.Alive;
    f.dead = false;
    f.near = true;
    f.fedAt = now;
    f.since = now;
    f.lasts = 0;
    f.charFrom = source.burn ?? 0;
    f.fireproof = fireproof;
    f.heat = 1;
    f.acc = Math.random();
    f.smokeAcc = 0;
    f.nextLight = f.nextShimmer = f.nextGlow = 0;
    f.nextSpit = now + rand(0.1, 0.5);
    f.eaten = f.eatenFrom = (source as Skinned).burnThrough ?? 0;
    f.curl = 0;
    f.curling = false;
    f.cooked = 0;
    f.through = 0;
    f.curlAt = 0;
    f.curlAmount = 0;
    f.curlU = 0;
    f.curlPlanned = false;
    f.flesh = !!body && !!rig && rig.bones[6]?.name === 'foreArmL' && !MACHINES.has(body.archetype);
    f.scorched = false;
    f.scorchTries = 0;
    f.soaked = 0;
    f.nextScorch = now + 0.7;
    f.ember = -1;
    f.kind = 'fire';
    f.away.reset(now, (source as Skinned & { burnOpen?: number }).burnOpen ?? 0);
    f.seed = 0;
    f.rate = 1;
    f.phos = false;
    f.specks.count = 0;
    f.phosAt = now;
    f.phosSmokeAcc = Math.random();
    f.phosRank = 0;
    f.floorY = -1e6;
    f.nextFloor = 0;
    for (let i = 0; i < MAX_SPECKS; i++) {
      f.dotAcc[i] = Math.random();
      f.spitAcc[i] = Math.random();
    }
    this.measure(f, only);
    this.by.set(source, f);
    return f;
  }

  /** Which capsules of the rig are still on it, weighted by their skin: a trunk burns more than a hand. */
  private measure(f: Fire, only: Uint8Array | null): void {
    if (f.piece) {
      // By the skin of its box against a man's (about two square metres), and never much: it is a piece.
      const p = f.piece;
      const x = p.max.x - p.min.x, y = p.max.y - p.min.y, z = p.max.z - p.min.z;
      f.capCount = 1;
      f.amount = clamp((x * y + y * z + z * x) / 1.3, 0.08, 1);
      return;
    }
    if (!f.info) return;
    const info = f.info;
    const body = f.body as (CharacterInstance & { isHidden?(bone: number): boolean }) | null;
    let n = 0;
    let total = 0;
    for (let c = 0; c < info.capCount; c++) {
      const bone = info.capBone[c]!;
      if (only ? only[bone] !== 1 : body?.isHidden?.(bone)) continue;
      total += capSkin(info, c);
      f.caps[n] = c;
      f.weights[n] = total;
      n++;
    }
    f.capCount = n;
    f.amount = n > 0 ? clamp((total / wholeSkin(info)) * f.scale * f.scale, 0.06, 3) : 0;
  }

  private toCorpse(f: Fire, seconds: readonly [number, number]): void {
    const now = this.ctx.time.elapsed;
    // The boxer's curl is set by how cooked it died. A body only: a limb or a piece has no joints left to draw up.
    if (f.body && !f.curlPlanned) {
      const alight = f.phase === Phase.Alive && !f.dead ? Math.max(0, f.fedAt - f.since) : 0;
      curlPlan(doseOf(f.cooked, alight, f.kind !== 'fire', f.through), _plan);
      f.curlPlanned = f.flesh && !f.fireproof;
      f.curlAmount = _plan.amount;
      f.curlSeconds = _plan.seconds;
      f.curlU = 0;
    }
    // Its skin burns on away to where a body this cooked ends (stage 3a).
    if (f.body && !f.away.corpse) f.away.toCorpse(doseOf(f.cooked, f.phase === Phase.Alive && !f.dead ? Math.max(0, f.fedAt - f.since) : 0, f.kind !== 'fire', f.through));
    f.phase = Phase.Corpse;
    f.dead = true;
    f.since = now;
    f.charFrom = f.source!.burn ?? 0;
    f.eatenFrom = f.eaten;
    // What has hardly burnt has more left to burn.
    f.lasts = seconds[0] + (seconds[1] - seconds[0]) * (1 - clamp(f.charFrom)) * rand(0.7, 1) + rand(0, 0.8);
    f.heat = 1;
  }

  private setEmber(f: Fire, skin: Skinned | null, value: number): void {
    if (!skin?.setEmber || f.ember === value) return;
    f.ember = value;
    skin.setEmber(value);
  }

  private drop(f: Fire, keepLook = false): void {
    // Taken for another fire while it smoked: its glow goes out with it, or it would sit lit for good.
    if (keepLook && f.source && f.ember !== 0) (f.source as Skinned).setEmber?.(0);
    if (f.source) this.by.delete(f.source);
    f.live = false;
    f.source = null;
    f.body = null;
    f.info = null;
    f.piece = null;
    f.parked = null;
    f.ember = -1;
  }

  /** A point on its skin, in the world: somewhere along one of its capsules, pushed out toward the surface. */
  private pointOn(f: Fire, out: THREE.Vector3): number {
    if (f.piece) {
      const p = f.piece;
      out.set(rand(p.min.x, p.max.x) * 0.8, rand(p.min.y, p.max.y) * 0.8, rand(p.min.z, p.max.z) * 0.8).applyMatrix4(p.root.matrixWorld);
      return 0.11;
    }
    if (f.parked) {
      const pts = f.parked.points;
      const i = Math.floor(Math.random() * (pts.length / 3)) * 3;
      out.set(pts[i]! + rand(-0.08, 0.08), pts[i + 1]! + rand(0, 0.08), pts[i + 2]! + rand(-0.08, 0.08));
      return 0.1;
    }
    const total = f.weights[f.capCount - 1]!;
    const pick = Math.random() * total;
    let i = 0;
    while (i < f.capCount - 1 && f.weights[i]! < pick) i++;
    const info = f.info!;
    const c = f.caps[i]!;
    this.lastCap = i;
    const o = c * CAP_STRIDE;
    const caps = info.caps;
    const t = Math.random();
    const r = caps[o + 6]!;
    out.set(
      caps[o]! + (caps[o + 3]! - caps[o]!) * t + rand(-r, r) * 0.7,
      caps[o + 1]! + (caps[o + 4]! - caps[o + 1]!) * t + rand(-r, r) * 0.7,
      caps[o + 2]! + (caps[o + 5]! - caps[o + 2]!) * t + rand(-r, r) * 0.7,
    );
    out.applyMatrix4((f.source as Skinned).bones[info.capBone[c]!]!.matrixWorld);
    return r * f.scale;
  }

  /**
   * What a fire leaves on the floor under what burned, at `at`: soot (the decal sheet's own shape for it: a soft-edged
   * black stain with no blast in it), drawn out the way the body lies (`along`, radians about up), a small burnt middle
   * where it lay longest and a smear of soot off to one side. A limb or a piece (under 0.9 m) leaves the soot alone.
   * False if there is no floor close under it.
   */
  private scorch(at: THREE.Vector3, size: number, along = rand(0, Math.PI * 2)): boolean {
    const { physics, render } = this.ctx;
    if (!physics.raycastInto(_o.set(at.x, at.y + 0.3, at.z), _down, 1.5, CG.World, _hit)) return false;
    if (_hit.normal.y < 0.5) return false;
    const decals = render.decals;
    // The floor round a body that burned there is singed, wider than the soot under it (the charred look), laid first so
    // the darker marks sit on it.
    if (DevFlags.burnLook && size >= 0.9) decals.add('soot', _hit.point, _hit.normal, size * FireTuning.singe, along + rand(-0.4, 0.4));
    decals.add('soot', _hit.point, _hit.normal, size * 1.3, along + rand(-0.25, 0.25));
    // Burnt away (stage 3a): the floor itself charred under it (render/ScorchMap.ts), and over the soot the greasy residue
    // of what burned there, shining where the fat pooled.
    if (DevFlags.burnAway) {
      decals.stampScorchFloor?.(_hit.point.x, _hit.point.y, _hit.point.z, size * 0.75, 0.95, false);
      decals.add('grease', _hit.point, _hit.normal, size * (size < 0.9 ? 0.9 : 0.8), along + rand(-0.2, 0.2));
    }
    if (size < 0.9) return true;
    decals.add('scorch', _hit.point, _hit.normal, size * 0.55);
    const a = rand(0, Math.PI * 2);
    const d = size * rand(0.3, 0.5);
    _p.set(_hit.point.x + Math.cos(a) * d, _hit.point.y, _hit.point.z + Math.sin(a) * d);
    decals.add('soot', _p, _hit.normal, size * rand(0.55, 0.8), a);
    return true;
  }

  /**
   * What it sounds like (gore overhaul 2, stage 3e; audio/fireBeds.ts keeps the nearest few): alight, the loop of what it
   * burns with (white phosphorus, napalm, ordinary fire) and the burning flesh; smouldering, the flesh alone, going with its
   * glow. A limb or a piece is quieter by its share of a whole man. What is built to burn has no flesh to cook.
   */
  private sound(f: Fire, key: Burnable): void {
    const audio = this.ctx.audio;
    if (f.fireproof || !audio.fireBed) return;
    const size = clamp(Math.sqrt(f.amount), 0.35, 1);
    if (f.phase !== Phase.Smoulder) {
      const heat = Math.max(0.2, f.heat) * size;
      audio.fireBed(f.kind, key, f.at, 0.55 * heat);
      audio.fireBed('flesh', key, f.at, heat);
    } else if (f.ember > 0.02) {
      audio.fireBed('flesh', key, f.at, Math.min(1, f.ember / 0.6) * 0.6 * size);
    }
  }

  update(dt: number): void {
    const t = FireTuning;
    const { time, fx, render } = this.ctx;
    const now = time.elapsed;
    this.licks = 0;
    // Headgear that melted off a head falls on whether or not anything still burns.
    this.awayField.update(dt);
    // Nothing alight is nearly every frame of the game.
    if (this.by.size === 0) return;
    const cam = render.camera.matrixWorld.elements;

    for (const f of this.fires) {
      if (!f.live) continue;
      const source = f.source!;
      // Gone from the world, or taken back by the library and somebody else's body now.
      if (!source.root.parent || (f.dead && f.body && !this.isCorpse(f.body))) {
        this.drop(f);
        continue;
      }
      const skin = f.piece || f.parked ? null : source as Skinned;
      if (f.phase === Phase.Alive && now - f.fedAt > t.hold) {
        if (f.fireproof || (source.burn ?? 0) < 0.05 || f.body === null) {
          this.drop(f);
          continue;
        }
        // His fire is out and he lives: he smokes for a moment.
        f.phase = Phase.Smoulder;
        f.since = now;
        f.lasts = t.putOut;
        f.charFrom = source.burn ?? 0;
      }
      if (f.phase === Phase.Alive && !f.fireproof && dt > 0 && f.eaten < t.eatAliveMax && (source.burn ?? 0) >= t.eatFrom) {
        f.eaten = Math.min(t.eatAliveMax, f.eaten + dt * t.eatAlive);
        skin?.setBurnThrough?.(f.eaten);
      }
      if (f.phase === Phase.Corpse) {
        const k = (now - f.since) / f.lasts;
        if (k >= 1) {
          f.phase = Phase.Smoulder;
          f.since = now;
          f.lasts = t.smoulder;
          f.heat = 0;
          f.curling = false;
          if (!f.fireproof && !f.parked) (source as Skinned | BurningPiece).setBurn?.(1);
        } else {
          f.heat = k < 1 - t.dieDown ? 1 : 1 - 0.8 * (k - (1 - t.dieDown)) / t.dieDown;
          if (!f.fireproof && !f.parked) (source as Skinned | BurningPiece).setBurn?.(f.charFrom + (1 - f.charFrom) * k * (2 - k));
          // And burns through it, most of the way by the time the flames die down.
          if (!f.fireproof) {
            const e = clamp((k - 0.1) / 0.75);
            f.eaten = Math.max(f.eaten, f.eatenFrom + (t.eatMax - f.eatenFrom) * e * e * (3 - 2 * e));
            skin?.setBurnThrough?.(f.eaten);
          }
          // The heat draws it up as it blackens. Flesh only: what is built to burn does not shrink in it.
          if (!DevFlags.boxer) {
            const u = clamp(k / t.curlBy);
            f.curl = f.body && !f.fireproof ? t.curl * u * u * (3 - 2 * u) : 0;
          }
        }
      }
      // The boxer's curl runs on its own clock from the end of its fall, whatever the flames are doing (`chooseCurls`).
      if (f.curlPlanned && f.curlAt > 0) {
        const u = clamp((now - f.curlAt) / f.curlSeconds);
        f.curlU = u;
        f.curl = f.curlAmount * u * u * (3 - 2 * u);
      }
      if (f.phase === Phase.Smoulder) {
        const k = (now - f.since) / f.lasts;
        // A reset body has no char: the library took it back and gave it to someone new.
        if (k >= 1 || (!f.fireproof && (source.burn ?? 0) < 0.05)) {
          this.setEmber(f, skin, 0);
          this.drop(f);
          continue;
        }
        // The glow in the cracks: bright as the flames leave, most of it gone in the first quarter.
        this.setEmber(f, skin, 0.6 * (1 - k) ** 3);
        f.heat = 0;
      } else {
        // White phosphorus burns in points, not in every crack: the char glows dull between the specks.
        this.setEmber(f, skin, f.phos ? PhosTuning.ember : 1);
      }
      if (DevFlags.burnAway && f.body && skin && !f.fireproof) this.burnAway(f, skin, now, dt);
      if (f.capCount === 0) continue;
      if (f.piece) {
        f.at.addVectors(f.piece.min, f.piece.max).multiplyScalar(0.5).applyMatrix4(f.piece.root.matrixWorld);
      } else if (f.parked) {
        f.at.copy(f.parked.hips);
      } else {
        const first = skin!.bones[f.info!.capBone[f.caps[0]!]!]!.matrixWorld.elements;
        f.at.set(first[12]!, first[13]!, first[14]!);
      }
      // A burning body or limb under water goes out, black as it is, and smokes. The living are their owner's (EnemyManager `douse`).
      if (f.phase === Phase.Corpse && !f.phos && f.rate <= 1 && dt > 0) {
        const wet = this.ctx.world?.objects?.wet;
        f.soaked = wet?.at(f.at) ? f.soaked + dt : 0;
        if (f.soaked > 0.6) {
          f.soaked = 0;
          wet!.hiss(f.at, Math.min(1.2, 0.4 + f.amount));
          f.phase = Phase.Smoulder;
          f.since = now;
          f.lasts = t.putOut;
          f.heat = 0;
          f.curling = false;
        }
      }
      const dx = f.at.x - cam[12]!, dy = f.at.y - cam[13]!, dz = f.at.z - cam[14]!;
      f.dist2 = dx * dx + dy * dy + dz * dz;
      this.sound(f, source);
    }
    if (dt <= 0) return;

    // How much of its fire each gets: the budget, shared by how near each is.
    let all = 0;
    const flamingList = this.flamingScratch;
    flamingList.length = 0;
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i]!;
      if (!f.live || f.capCount === 0) continue;
      if (f.heat > 0) {
        flamingList.push(f);
      } else {
        f.near = false;
        f.curling = false;
      }
    }
    if (flamingList.length > 1) flamingList.sort((a, b) => a.dist2 - b.dist2);
    let rank = 0;
    // White phosphorus has its own ranking and its own budget, of sparks (phosphorus.ts): the nearest few at the full rate.
    let phosRank = 0;
    let sparksAsked = 0;
    const P = PhosTuning;
    for (let i = 0; i < flamingList.length; i++) {
      const f = flamingList[i]!;
      if (i > 0 && f.dist2 > flamingList[i - 1]!.dist2) rank = i;
      f.near = rank < t.near;
      all += t.rate * f.heat * f.amount * (f.near ? 1 : t.farRate) * (f.phos ? P.flames : 1);
      if (f.phos) {
        f.phosRank = phosRank++;
        sparksAsked += phosSparks(f.phosRank, Math.max(f.specks.count, 3), f.heat);
      }
      // The nearest few burning corpses draw up; one further off, or done, is left to lie and freeze as any body does.
      if (!DevFlags.boxer) {
        const draws = f.phase === Phase.Corpse && f.curl > 0 && (now - f.since) / f.lasts < t.curlBy + t.curlHold && rank < t.curls && DevFlags.fire;
        f.curling = draws;
        if (draws) this.drawUp(f);
      }
      if (rank < t.lights && now >= f.nextLight) {
        const size = Math.sqrt(f.amount);
        _p.copy(f.at).addScaledVector(_up, 0.35 * f.scale);
        if (f.phos) {
          // White phosphorus: a cold white light that flickers fast, the specks' and not a fire's.
          const gap = rand(P.flicker[0], P.flicker[1]);
          f.nextLight = now + gap;
          render.lights.flash(_p, P.lightColor, rand(P.light[0], P.light[1]) * f.heat * size, P.lightRadius * (0.6 + 0.4 * size), gap);
        } else {
          const gap = rand(0.11, 0.2);
          f.nextLight = now + gap;
          render.lights.flash(_p, LIGHT, rand(t.light[0], t.light[1]) * f.heat * size, t.lightRadius * (0.6 + 0.4 * size), gap);
        }
      }
      if (rank < t.shimmers && f.heat > 0.4 && now >= f.nextShimmer) {
        f.nextShimmer = now + 0.45;
        _p.copy(f.at).addScaledVector(_up, 0.5 * f.scale);
        fx.heatShimmer(_p, 0.85 * Math.sqrt(f.amount), 0.8);
      }
    }
    const thin = all > t.budget ? t.budget / all : 1;
    const sparkThin = sparksAsked > P.budget ? P.budget / sparksAsked : 1;
    this.sparks = 0;
    if (DevFlags.boxer && DevFlags.fire) this.chooseCurls(now, dt);

    for (const f of this.fires) {
      if (!f.live || f.capCount === 0) continue;
      const near = f.near;
      const share = f.amount;
      if (f.heat > 0 && f.phos) this.burnPhos(f, dt, now, thin, sparkThin);
      else if (f.heat > 0) {
        f.acc += dt * t.rate * f.heat * share * (near ? 1 : t.farRate) * thin;
        while (f.acc >= 1) {
          f.acc -= 1;
          const r = this.pointOn(f, _p);
          fx.flameLick?.(_p, (0.2 + r * 1.55) * (0.75 + 0.25 * f.heat), f.heat);
          this.licks++;
        }
        if (now >= f.nextSpit) {
          f.nextSpit = now + rand(0.12, 0.3) / Math.max(share, 0.25);
          this.pointOn(f, _p);
          if (Math.random() < 0.5) {
            // A glowing flake that rides the heat up and goes out; the old ember was a hard orange triangle that hung.
            if (DevFlags.burnLook && fx.ashFlakes) fx.ashFlakes(_p, 0.5, 1);
            else fx.embers(_p, 1, 0.35);
          } else fx.fireSpit?.(_p);
        }
        // The pool of light on the floor under a body that is down and burning.
        if (f.phase === Phase.Corpse && near && now >= f.nextGlow) {
          f.nextGlow = now + 0.28;
          fx.fireGlow?.(_p.copy(f.at).addScaledVector(_up, 0.15), 0.8 * Math.sqrt(share), 0.55 * f.heat);
        }
      }
      // Smoke: thick off the dying flames, then a thread that thins as it goes cold.
      const smoke = f.phase === Phase.Smoulder ? 2.2 * (1 - (now - f.since) / f.lasts) + 0.25 : f.phase === Phase.Corpse ? 1.2 * (1.2 - f.heat) : 0;
      if (smoke > 0) {
        f.smokeAcc += dt * smoke * Math.max(share, 0.3) * (near ? 1 : 0.5);
        while (f.smokeAcc >= 1) {
          f.smokeAcc -= 1;
          const r = this.pointOn(f, _p);
          fx.smokeWisp?.(_p, 0.16 + r * 1.2, f.phase === Phase.Smoulder ? 1 - (now - f.since) / f.lasts : 1);
        }
      }
      // Lying and burning, it marks the floor. Tried a few times: it may still be in the air.
      if (f.phase !== Phase.Alive && !f.scorched && f.scorchTries < 8 && now >= f.nextScorch && f.source!.burn !== undefined && this.sooted(f.source!)) {
        f.nextScorch = now + 0.6;
        f.scorchTries++;
        if (f.at.y - this.floorUnder(f.at) < 0.45 * f.scale) f.scorched = this.scorch(f.at, rand(1.2, 1.6) * Math.sqrt(share), lieOf(f.source!));
      }
    }
  }

  /**
   * One frame of white phosphorus burning on `f` (phosphorus.ts): a white-hot dot at each speck that has caught, the short
   * white sparks it spits out of the skin, thick white smoke rolling up off it, and a few small flames where the clothes
   * catch. The nearest `full` at the full rate, the rest thinner and only their biggest specks; `sparkThin` holds every
   * body's sparks to the budget, `thin` its flames to the fire's.
   */
  private burnPhos(f: Fire, dt: number, now: number, thin: number, sparkThin: number): void {
    const P = PhosTuning;
    const fx = this.ctx.fx;
    const heat = f.heat;
    const rate = phosRate(f.phosRank);
    f.acc += dt * FireTuning.rate * P.flames * heat * f.amount * rate * thin;
    while (f.acc >= 1) {
      f.acc -= 1;
      const r = this.pointOn(f, _p);
      fx.flameLick?.(_p, (0.2 + r * 1.55) * P.flameSize * (0.75 + 0.25 * heat), heat);
      this.licks++;
    }
    // What its sparks bounce on, looked for now and then.
    if (now >= f.nextFloor) {
      f.nextFloor = now + 0.5;
      const y = this.floorUnder(f.at);
      f.floorY = Number.isFinite(y) ? y : -1e6;
    }
    const s = f.specks;
    const n = phosSpecksDrawn(f.phosRank, s.count);
    const since = now - f.phosAt;
    let lit = 0;
    if (s.count === 0) {
      // A piece: it spits from anywhere on itself.
      f.spitAcc[0] = f.spitAcc[0]! + dt * P.spit * 3 * heat * rate * sparkThin;
      while (f.spitAcc[0]! >= 1) {
        f.spitAcc[0] = f.spitAcc[0]! - 1;
        this.pointOn(f, _p);
        fx.phosSpit?.(_p, _up, 2, f.floorY);
        this.sparks += 2;
      }
    } else {
      for (let i = 0; i < n; i++) {
        if (since < s.delay[i]!) continue;
        lit++;
        this.speckAt(f, i, _p, _n);
        const size = s.size[i]! * f.scale;
        // Stood just off the skin, or the skin hides it.
        _p.addScaledVector(_n, P.lift * f.scale);
        f.dotAcc[i] = f.dotAcc[i]! + dt * P.dot;
        while (f.dotAcc[i]! >= 1) {
          f.dotAcc[i] = f.dotAcc[i]! - 1;
          fx.phosSpeck?.(_p, size, heat, rand(P.dotLife[0], P.dotLife[1]));
        }
        f.spitAcc[i] = f.spitAcc[i]! + dt * P.spit * heat * rate * sparkThin;
        while (f.spitAcc[i]! >= 1) {
          f.spitAcc[i] = f.spitAcc[i]! - 1;
          const count = P.sparks[0] + Math.floor(Math.random() * (P.sparks[1] - P.sparks[0] + 1));
          fx.phosSpit?.(_p, _n, count, f.floorY);
          this.sparks += count;
        }
      }
    }
    // Thick white smoke, off the specks that burn (or anywhere on a piece).
    f.phosSmokeAcc += dt * P.smoke * heat * Math.max(f.amount, 0.3) * rate;
    while (f.phosSmokeAcc >= 1) {
      f.phosSmokeAcc -= 1;
      if (lit > 0) {
        // A speck that has caught: the biggest always has.
        let i = Math.floor(Math.random() * n);
        if (since < s.delay[i]!) i = 0;
        this.speckAt(f, i, _p, null);
        _p.y += 0.05;
      } else this.pointOn(f, _p);
      fx.phosSmoke?.(_p, rand(0.09, 0.16) * f.scale);
    }
  }

  private floorUnder(at: THREE.Vector3): number {
    return this.ctx.physics.raycastInto(_o.set(at.x, at.y + 0.3, at.z), _down, 2, CG.World, _hit) ? _hit.point.y : -Infinity;
  }

  /** Drops all fires parked on baked far-batch corpses. */
  forgetParked(): void {
    for (const f of this.fires) if (f.live && f.parked) this.drop(f);
  }

  /** Extinguishes dead fires (and optionally living ones too), clearing ember glow on skinned sources. */
  extinguishAll(includeLiving = true): void {
    for (const f of this.fires) {
      if (!f.live) continue;
      if (!includeLiving && !f.dead && f.phase === Phase.Alive) continue;
      if (!f.piece && !f.parked) (f.source as Skinned | null)?.setEmber?.(0);
      this.drop(f);
    }
  }

  clear(): void {
    this.awayField.clear();
    for (const f of this.fires) if (f.live) this.drop(f);
  }

  stats(): { alight: number; smouldering: number; licks: number; phos: number; sparks: number } {
    let alight = 0;
    let smouldering = 0;
    let phos = 0;
    for (const f of this.fires) {
      if (!f.live) continue;
      if (f.phase === Phase.Smoulder) smouldering++;
      else {
        alight++;
        if (f.phos) phos++;
      }
    }
    return { alight, smouldering, licks: this.licks, phos, sparks: this.sparks };
  }
}

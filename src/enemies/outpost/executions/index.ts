/**
 * Executions: hold F on a broken or helpless Outpost soldier and kill him by hand in a short first-person scene.
 * docs/notes/executions.md; docs/proposals/executions-build.md (the plan and the scene contract); executions.md (the spec).
 *
 * Owned by `Outpost` beside `Prisoners`, updated right after it, before the men are animated. Each frame:
 *
 *   no scene   the focused man (every 0.1 s: who is in reach, in the state the spec names, with a place to stand) and the
 *              prompt; `meleeHold` answers the weapon system's hold of the key (hold.ts)
 *   a scene    on `playerDt`: the player glides to the spot and turns to the framing (the parked body, `carry`, yaw, pitch,
 *              forward and a lowered eye written here), his root, posture and cues from the scene's tracks, the one kill;
 *              then, late (render `beforeDraw`), both cameras' field of view, the hands on him (viewmodels/execution.ts), the
 *              scene's frame hook and the arm solve, after he is posed in the same frame
 *
 * Single player only: no co-op world, no PvP match, and nothing sent. No slow motion and no hit-stop. Clocks: `ctx.time`.
 */
import * as THREE from 'three';
import { CG, type CharacterInstance, type CorpseHit, type DamageInfo, type RayHit } from '../../../core/contracts';
import type { GoreRegion } from '../../../characters/rig';
import type { EnemyInstance, KillEvent } from '../../../core/gameplay';
import { DevFlags } from '../../../core/devflags';
import { clamp, smoothstep, wrapAngle } from '../../../core/math';
import { HumanoidBone as HB } from '../../../characters/rig';
import { postureShape, type PostureShape } from '../../../characters/animation/postures';
import { rigInfo } from '../../../gore/rigInfo';
import { isCrawlingProne } from '../../../weapons/melee/Kick';
import { inView, palmOf, type ExecHands } from '../../../weapons/viewmodels/execution';
import { lookup } from '../../../audio/catalog';
import type { AiWorld } from '../../aiWorld';
import { finishAttack } from '../../brain';
import type { Enemy } from '../../Enemy';
import type { Outpost } from '../index';
import { soldierOf, type Soldier } from '../soldier';
import { allowedScenes, bodyOffered, pickScene } from './pick';
import { findSpot, kickLane, type Placement } from './place';
import { SCENES } from './registry';
import { reward } from './reward';
import {
  GLIDE, ROOT_STILL, SCENE_FOV, bodyDir, sampleCamera, span, victimPoint,
  type Body, type Cue, type ExecId, type ExecScene, type ExecState, type HandKey, type KillSpec, type PickFacts, type PropId,
  type SceneApi, type Span, type V3, type VictimPoint,
} from './scene';
import { BODY_OF, execState, inReach, playerMay, type ManFacts, type PlayerFacts } from './targets';
import { cut, victimLine, witnessLine } from './voice';

/** The F part of a prompt, in the red-orange of the spec. */
export const PROMPT_COLOR = '#ff6a3a';
/** Seconds between looks for the focused man. */
const LOOK_EVERY = 0.1;
/** The furthest any man's feet/hips are checked (allows downed ragdolls whose head is closer than their hips). */
const LOOK_RANGE = 4.0;
/** Seconds of untouchable after the scene, because the fight is standing round the player. */
const GRACE = 0.5;
/** The gun's holster takes this long: the arms' camera follows the world's from here (no arm of the gun is left on screen). */
const HOLSTERED = 0.18;
/** The world camera eases back to its own field of view over this long from `drawAt`. */
const FOV_BACK = 0.2;
/**
 * Seconds after the kill the look stays where it was (the shot, his head): from then to the scene's end it eases level, so
 * the player is handed the game back looking ahead, not at the body at their feet.
 */
const LOOK_HOLD = 0.15;
/** How far from where the scene put the player counts as someone else moving them (a teleport): the scene gives way. */
const MOVED_AWAY = 0.25;
/** Bones whose jumps the metrics watch: head, chest, hips, both hands, both feet. */
const WATCH: readonly number[] = [HB.head, HB.chest, HB.hips, HB.handL, HB.handR, HB.footL, HB.footR];
/** Seconds he blends out of the pose he was in when a scene takes him. */
const START_BLEND = 0.15;
/** Metrics: frames watched after the kill for the worst bone speed. */
const AFTER_FRAMES = 5;

export interface ExecMetrics {
  id: ExecId | null;
  body: Body | null;
  length: number;
  killAt: number;
  /** Metres from the stand spot at 0.2 s, and degrees between the look and the framing's aim. */
  standError: number;
  framingError: number;
  contactErrL: number;
  contactErrR: number;
  wristL: number;
  wristR: number;
  /** Least metres from the camera to any of his watched bones, from the start to the end. */
  camNearest: number;
  beginJump: number;
  handoffJump: number;
  speedAfter: number;
  landed: number;
  fovRatio: number;
  armEndSeen: boolean;
  playerDamage: number;
  gunRoll: number;
  muzzleGap: number;
  victimThroughWall: boolean;
  playerThroughWall: boolean;
  kills: number;
  /** Diagnostics: the bone that jumped most at the start, and whether he was on his physics body when it began. */
  beginJumpBone?: number;
  wasPhysical?: boolean;
  /** Seconds measured into the scene, and frames. */
  frames: number;
}

const blankMetrics = (): ExecMetrics => ({
  id: null, body: null, length: 0, killAt: 0, standError: NaN, framingError: NaN, contactErrL: 0, contactErrR: 0, wristL: 0, wristR: 0,
  camNearest: Infinity, beginJump: NaN, handoffJump: NaN, speedAfter: 0, landed: NaN, fovRatio: 1, armEndSeen: false, playerDamage: 0,
  gunRoll: 0, muzzleGap: NaN, victimThroughWall: false, playerThroughWall: false, kills: 0, frames: 0,
});

/** One scene under way. */
interface Run {
  scene: ExecScene;
  s: Soldier;
  e: Enemy;
  char: CharacterInstance;
  state: ExecState;
  body: Body;
  /** True when the victim is a live physics ragdoll (`goreDown` / `downed`): never snapped upright or overwritten. */
  ragdoll: boolean;
  /** Seconds since the start, on player time; and the frame before's. */
  t: number;
  prev: number;
  /** Player feet at the start and the spot; the look at the start. */
  readonly from: THREE.Vector3;
  readonly spot: THREE.Vector3;
  yaw0: number;
  pitch0: number;
  /** His feet at the start, where he is put (`victim`), and his yaw at the start. */
  readonly vFrom: THREE.Vector3;
  readonly vAt: THREE.Vector3;
  vYaw0: number;
  /** Facing the player from his spot. */
  vYaw: number;
  /** Where the scene last carried the player: anything else moving them ends the scene. */
  readonly carried: THREE.Vector3;
  /** The look at the framing's point on him, as it last was while he lived: after the kill the look no longer follows him. */
  aimYaw: number;
  aimPitch: number;
  killed: boolean;
  drawn: boolean;
  freed: boolean;
  /** The posture key last laid on him. */
  postureKey: number;
  /** The grenade's kick direction, if there is one. */
  readonly lane: THREE.Vector3;
  hasLane: boolean;
  /** Field of view the world camera had and the arms' camera had at the start. */
  viewFov0: number;
  /** His last cut piece, for the arm. */
  limb: CorpseHit | null;
  holding: boolean;
  /** Health and armour given at the kill. */
  gaveHealth: number;
  gaveArmour: number;
  sinceKill: number;
  /** Ragdoll handoff (kill or live knockdown) already captured for handoffJump/speedAfter metrics. */
  handedOff: boolean;
  /** He was a prisoner when it started (the counts are the damage model's, through `Outpost.onKilled`). */
  wasPrisoner: boolean;
  /** This scene's own hook context: a tail's hooks never reach a newer scene's man. */
  api: Api;
  /** The reward was given (at the kill, or earlier by the scene: `api.reward`). */
  rewarded: boolean;
  /** Let go for good (its end hook run, its man his own again): once, whatever ends it. */
  retired: boolean;
}

const _h = new THREE.Vector3();
const _anchor = new THREE.Vector3();
const _aimPt = new THREE.Vector3();

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _palm = new THREE.Vector3();
const _fing = new THREE.Vector3();
const _pa = new THREE.Vector3();
const _pb = new THREE.Vector3();
const _span: Span = { a: -1, b: -1, u: 0 };
/** The one ray result the checks write into. */
const _ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
/** Fuses that may burn at once; past it the oldest goes off early. */
const MAX_TAILS = 4;
const _cam = new THREE.Vector3();
const _shape: PostureShape = { ...postureShape('stand') };
const _placement: Placement = { spot: new THREE.Vector3(), victim: new THREE.Vector3(), yaw: 0 };
const _down = new THREE.Vector3(0, -1, 0);
const _floorOrigin = new THREE.Vector3();

/** The lab's row (src/lab/panel.ts): the next executions forced to one kind when it is allowed; null picks as usual. */
export const EXEC_LAB: { force: ExecId | null } = { force: null };

const PROP_IDS_ALL: readonly PropId[] = ['pistol', 'knife', 'grenade'];
const _q2 = new THREE.Quaternion();

/** Is `id` a sound the catalog can play? Scenes are checked against it (A18, S16). */
export const isSound = (id: string): boolean => lookup(id) !== undefined;

export class Executions {
  /** Lab: the next execution is this kind when it is allowed. */
  force: ExecId | null = null;
  /** Lab: the registry the system picks from (tests swap in their own scenes). */
  scenes: readonly ExecScene[] = SCENES;
  private focus: Soldier | null = null;
  private focusState: ExecState | null = null;
  private readonly spot: Placement = { spot: new THREE.Vector3(), victim: new THREE.Vector3(), yaw: 0 };
  private readonly laneDir = new THREE.Vector3();
  private hasLane = false;
  private lookAt = 0;
  private run: Run | null = null;
  /**
   * Scenes in their tail after the player is free (the grenade's fuse): hooks still run. More than one at once when a new
   * execution starts while an earlier fuse burns; each is retired once (`retire`).
   */
  private readonly tails: Run[] = [];
  /** Enemy uids that were the actual target of an execution in this run (distinguishing victim from grenade splash deaths). */
  private readonly victimUids = new Set<number>();
  private readonly recent: ExecId[] = [];
  private unprompt: (() => void) | null = null;
  private prompted = '';
  readonly metrics: ExecMetrics = blankMetrics();
  /** Watched bone positions on the frame before (metrics). */
  private readonly lastBones = WATCH.map(() => new THREE.Vector3());
  private lastBonesOk = false;
  private lastBonesChar: CharacterInstance | null = null;
  private afterLeft = 0;
  /** Per prop: last frame's turn and the twist about its barrel added up since it was first shown (metrics `gunRoll`). */
  private readonly roll = PROP_IDS_ALL.map(() => ({ q: new THREE.Quaternion(), sum: 0, on: false }));
  private readonly allowedBuf: ExecScene[] = [];
  private readonly placeableBuf: ExecScene[] = [];
  private readonly friends: THREE.Vector3[] = [];
  private readonly unsub: (() => void)[] = [];
  /** The man an F hold is for, from its press to its end: the hold never moves to another. */
  private holdOn: Soldier | null = null;
  private holdState: ExecState | null = null;
  /** This frame's answer for the man in focus or held, so many asks in one frame cost one check. */
  private checkedFrame = -1;
  private checkedFor: Soldier | null = null;
  private checkedFull = false;
  private checkedOk = false;
  /** The man the prompt marker is on now. */
  private promptedFor: Soldier | null = null;
  /** The last scene run, for `readMetrics`. */
  private last: Run | null = null;

  /** For the hold on the melee key: set on `ctx.weapons.meleeHold` at init. */
  readonly hold = {
    offer: (): boolean => this.offer(),
    begin: (): boolean => this.begin(),
    press: (): void => this.press(),
    locked: (): boolean => this.locked(),
  };

  constructor(readonly w: AiWorld, readonly o: Outpost) {}

  init(): void {
    const { ctx } = this.w;
    (ctx.weapons as { meleeHold?: unknown }).meleeHold = this.hold;
    ctx.render?.beforeDraw?.add(this.late);
    const on = ctx.events.on.bind(ctx.events);
    this.unsub.push(
      on('player:damaged', e => { if (this.run || this.tails.length > 0 || this.w.ctx.time.playerElapsed < this.graceUntil) this.metrics.playerDamage += e.amount; }),
      // A player dead (whatever got through) ends a scene at once: nothing of it may outlive him.
      on('player:died', () => this.abort('death')),
      on('execution:abort', e => this.abort(e.reason)),
      on('game:state', e => { if (e.to === 'gameover' || e.to === 'menu') this.abort('state'); }),
      // A shop or a loadout screen takes the player (a supply pod's E at a wave break, Outpost Defense's terminals).
      on('shop:open', () => this.abort('shop')),
      on('defense:open', () => this.abort('shop')),
      // His death by anything (a scene's own kill, a tail's blast): counted once, rewarded once.
      on('enemy:killed', k => this.onKilled(k.enemy)),
      on('run:start', () => this.reset()),
    );
  }

  /** The game allows executions here and now: single player, the dev switch on. */
  allowed(): boolean {
    const { ctx } = this.w;
    return DevFlags.executions && !ctx.coop?.world && !ctx.pvp?.active && !!ctx.viewmodel?.execHands;
  }

  get active(): boolean {
    return this.run !== null;
  }

  /** True when `enemy` is (or was in this run) the actual execution victim, not a splash casualty. */
  isVictim(enemy: EnemyInstance): boolean {
    if (this.run?.e === enemy) return true;
    for (let i = 0; i < this.tails.length; i++) if (this.tails[i]!.e === enemy) return true;
    return this.victimUids.has(enemy.uid);
  }

  /** True when a non-surrendered execution victim is still alive in the active scene or a burning tail. */
  hasPendingExecWitness(): boolean {
    if (this.run && !this.run.killed && !this.run.s.surrendered) return true;
    for (let i = 0; i < this.tails.length; i++) {
      const t = this.tails[i]!;
      if (!t.killed && !t.s.surrendered) return true;
    }
    return false;
  }

  /** The man a scene is playing on, if one is. */
  get victim(): Soldier | null {
    return this.run?.s ?? null;
  }

  /** Who would be executed now, for the prisoners' prompt (`Prisoners.prompt` joins its part on one line). */
  get focused(): Soldier | null {
    return this.run ? null : this.focus;
  }

  reset(): void {
    if (this.run) this.finish(this.run, true, false);
    // Every burning tail too, with no kill: a reset drops everything.
    for (let i = this.tails.length - 1; i >= 0; i--) this.retire(this.tails[i]!, true);
    this.victimUids.clear();
    this.run = null;
    this.focus = null;
    this.focusState = null;
    this.holdOn = null;
    this.holdState = null;
    this.recent.length = 0;
    this.graceUntil = -1;
    this.clearPrompt();
  }

  // -------------------------------------------------------------------------------------------
  // Who is in focus
  // -------------------------------------------------------------------------------------------

  /** Safely reads the live head bone world position, or null on minimal test stubs without bones. */
  private headWorldOf(e: EnemyInstance, out: THREE.Vector3): THREE.Vector3 | null {
    if (!e.char?.bones?.[HB.head] || !e.char.rig) return null;
    return victimPoint(e.char, 'head', undefined, out);
  }

  /** Floor-projected live skull anchor for head stomps (falls back to `e.position`). */
  private headAnchor(e: EnemyInstance, out: THREE.Vector3): THREE.Vector3 {
    const head = this.headWorldOf(e, _h);
    if (head) return out.set(head.x, e.position.y, head.z);
    return out.copy(e.position);
  }

  /** True when `at` has solid world floor support within `maxDrop` metres directly below it. */
  private hasFloorSupport(at: THREE.Vector3, maxDrop = 1.3): boolean {
    const physics = this.w.ctx.physics;
    if (!physics?.raycastInto) return true;
    _floorOrigin.set(at.x, at.y + 0.15, at.z);
    if (!physics.raycastInto(_floorOrigin, _down, maxDrop + 0.15, CG.World, _ray)) return false;
    return at.y - _ray.point.y <= maxDrop;
  }

  /**
   * Evaluates strict 3D look-at cone + reach against both `e.center` and live `HB.head`, writing the better-aligned
   * aim point into `outPt`. For grounded targets (`floor`/`downed`), flat reach uses the closer of body and head so
   * standing beside their skull works reliably, and low grounded targets require looking downward (`forward.y <= -0.10`).
   */
  private aimCheck(s: Soldier, state: ExecState, outPt: THREE.Vector3): { ok: boolean; dist: number; cos: number; flat: number } {
    const p = this.w.ctx.player;
    const e = s.e;
    // Check 3D cone to torso/center
    _a.subVectors(e.center, p.eye);
    let dist = _a.length();
    let cos = dist > 1e-4 ? _a.dot(p.forward) / dist : 1;
    outPt.copy(e.center);

    // Also check 3D cone to live head bone (crucial for lying/ragdolled bodies whose skull is offset from hips).
    const head = this.headWorldOf(e, _h);
    if (head) {
      _b.subVectors(head, p.eye);
      const hDist = _b.length();
      const hCos = hDist > 1e-4 ? _b.dot(p.forward) / hDist : 1;
      if (hCos > cos) {
        cos = hCos;
        dist = hDist;
        outPt.copy(head);
      }
    }

    let dx = e.position.x - p.position.x;
    let dz = e.position.z - p.position.z;
    let flat = Math.hypot(dx, dz);
    if ((state === 'floor' || state === 'downed') && head) {
      const hdx = head.x - p.position.x;
      const hdz = head.z - p.position.z;
      const hFlat = Math.hypot(hdx, hdz);
      if (hFlat < flat) {
        dx = hdx;
        dz = hdz;
        flat = hFlat;
      }
    }

    const ok = inReach(state, dx, e.position.y - p.position.y, dz, cos, p.forward.y, outPt.y - p.eye.y);
    return { ok, dist, cos, flat };
  }

  /** The facts about one man that decide whether he is a target (targets.ts). */
  manFacts(s: Soldier, out: ManFacts = {} as ManFacts): ManFacts {
    const e = s.e as Enemy;
    const gore = this.w.ctx.gore;
    out.alive = e.alive;
    out.id = e.id;
    out.isBoss = e.isBoss;
    out.machine = e.machine;
    out.scriptedNpc = e.scriptedNpc === true;
    out.pinned = e.pinned;
    out.carried = e.carried;
    out.burning = e.burning > 0;
    out.nonHostile = e.nonHostile;
    out.headOn = !e.char.severed.has('head');
    const down = gore.downed?.(e.char) ?? null;
    const head = this.headWorldOf(e, _h);
    const headPt = head ?? e.center;
    const isGoreDown = (down !== null && !down.led && !down.standing) || (e.downed === true && down?.standing !== true);
    // A body gore has on its feet on its muscles (`led`) is standing; a knockdown ragdoll must have actually landed
    // (not still falling/thrown off a ledge) and have floor support beneath its own body to qualify as `downed`.
    let groundedRagdoll = false;
    if (isGoreDown) {
      const landed = down !== null
        ? down.landed !== false && (down.groundY === undefined || headPt.y - down.groundY <= 1.25)
        : e.airborne !== true;
      groundedRagdoll = landed && this.hasFloorSupport(headPt, 1.3);
    }
    const isRising = ((e.rising ?? 0) > 0 || gore.rising?.(e.char) === true)
      && (down !== null ? down.landed !== false && (down.groundY === undefined || headPt.y - down.groundY <= 1.25) : e.airborne !== true)
      && this.hasFloorSupport(headPt, 1.35);
    out.goreDown = isGoreDown && groundedRagdoll;
    out.rising = isRising;
    // Outside a landed ragdoll, `e.airborne` always rejects the target (never allow airborne `hurt`/`floor`/etc.).
    out.airborne = isGoreDown ? !groundedRagdoll : e.airborne === true;
    out.healthFrac = e.maxHealth > 0 ? e.health / e.maxHealth : 1;
    const now = this.w.now;
    const concussed = typeof s.injuries.concussed === 'function'
      ? s.injuries.concussed(now)
      : (now < (s.injuries.concussedUntil ?? 0) || now < (s.injuries.ringingUntil ?? 0));
    const animDazed = ((e.char.anim as { dazed?: number } | undefined)?.dazed ?? 0) > 0;
    const directDazed = ((e as unknown as { dazed?: number }).dazed ?? 0) > 0;
    out.dazed = concussed || animDazed || directDazed;
    const risingSec = e.rising ?? 0;
    out.stagger = Math.max(0, (e.stagger ?? 0) - risingSec);
    out.injured = (s.injuries.condition !== undefined && s.injuries.condition !== 'healthy') || (s.injuries.count ?? 0) > 0;
    out.limbLost = (e.char.severed?.size ?? 0) > 0;
    out.surrendered = s.surrendered;
    out.fate = s.fate;
    out.released = s.released;
    out.cuffed = s.cuffed;
    out.collared = s.collared;
    out.corner = s.corner;
    out.fake = s.fake;
    out.mortal = s.injuries.condition === 'mortal';
    // Never let an airborne gore-owned ragdoll fall through to scripted `floor`.
    out.floored = !isGoreDown && s.injuries.floored;
    out.crawlingProne = !isGoreDown && isCrawlingProne(e);
    out.morale = s.state;
    out.attacking = e.attack !== null;
    out.executing = s.executing !== null;
    return out;
  }

  private readonly facts = {} as ManFacts;

  /** The player may start one now (targets.ts `playerMay`). */
  private playerFree(): boolean {
    const p = this.w.ctx.player;
    const f = this.pfacts;
    f.alive = p.alive;
    f.state = p.state;
    f.parked = p.parked;
    // A grenade cooking in the hand: no execution is offered or started (the hand is not free).
    f.blocked = !this.allowed() || this.w.ctx.weapons.grenadeCooking === true;
    return playerMay(f);
  }
  private readonly pfacts: PlayerFacts = { alive: true, state: 'ground', parked: false, blocked: false };

  /**
   * Is `s` a target for the player in the state `state` right now: the player free, he still in that state and offered, in
   * reach and in the 3D look-at cone, his body/head in clear sight; and with `full` a place to stand found again too. One answer a frame.
   */
  check(s: Soldier, state: ExecState, full: boolean): boolean {
    const frame = this.w.ctx.time.frame;
    if (this.checkedFrame === frame && this.checkedFor === s && (this.checkedFull || !full)) return this.checkedOk;
    let ok = this.playerFree() && execState(this.manFacts(s, this.facts)) === state && bodyOffered(this.scenes, BODY_OF[state]);
    if (ok) {
      const { ctx } = this.w;
      const p = ctx.player;
      const aim = this.aimCheck(s, state, _aimPt);
      ok = aim.ok && !(aim.dist > 1e-3 && ctx.physics.raycastInto(p.eye, _b.subVectors(_aimPt, p.eye).divideScalar(aim.dist), aim.dist - 0.05, CG.World, _ray));
      if (ok && full) ok = this.place(s, state, false);
    }
    this.checkedFrame = frame;
    this.checkedFor = s;
    this.checkedFull = full;
    this.checkedOk = ok;
    return ok;
  }

  private look(): void {
    const { ctx } = this.w;
    const p = ctx.player;
    this.focus = null;
    this.focusState = null;
    if (!this.playerFree()) return;
    let best: Soldier | null = null;
    let bestState: ExecState | null = null;
    let bestScore = -Infinity;
    for (const s of this.o.soldiers) {
      const e = s.e;
      const dx = e.position.x - p.position.x;
      const dz = e.position.z - p.position.z;
      if (dx * dx + dz * dz > LOOK_RANGE * LOOK_RANGE) continue;
      const state = execState(this.manFacts(s, this.facts));
      if (!state) continue;
      if (!bodyOffered(this.scenes, BODY_OF[state])) continue;
      const aim = this.aimCheck(s, state, _aimPt);
      if (!aim.ok) continue;
      // The best lined-up, then the nearest.
      const score = aim.cos * 4 - aim.flat;
      if (score <= bestScore) continue;
      // A clear line from the eye to his body/head.
      if (aim.dist > 1e-3 && ctx.physics.raycastInto(p.eye, _b.subVectors(_aimPt, p.eye).divideScalar(aim.dist), aim.dist - 0.05, CG.World, _ray)) continue;
      if (!this.place(s, state)) continue;
      best = s;
      bestState = state;
      bestScore = score;
    }
    if (best && bestState) {
      // `place` wrote the last tried man's spot: write the winner's again.
      this.place(best, bestState);
      this.focus = best;
      this.focusState = bestState;
    }
  }

  /** Placement for one specific scene on `s` in `state` (its exact framing distance and body-vs-head anchor). */
  private placeFor(s: Soldier, state: ExecState, sc: ExecScene, out: Placement): boolean {
    const body = BODY_OF[state];
    const f = sc.framing[body];
    if (!f) return false;
    const { ctx } = this.w;
    if (sc.id === 'stomp' || state === 'downed') {
      // Physics ragdolls and head stomps anchor to the live skull without sliding the victim.
      return findSpot(ctx.physics, this.headAnchor(s.e, _anchor), ctx.player.position, f.dist, out, false);
    }
    return findSpot(ctx.physics, s.e.position, ctx.player.position, f.dist, out, true);
  }

  /**
   * Verifies that at least one actually allowed scene passes its own real placement (`placeFor`), writing the first
   * fitting spot to `this.spot`, and computes the kick lane when `lane` is true.
   */
  private place(s: Soldier, state: ExecState, lane = true): boolean {
    const { ctx } = this.w;
    const savedLane = this.hasLane;
    // Optimistically allow lane-gated scenes (grenade) before measuring the real kick lane when `lane` is true.
    if (lane) this.hasLane = true;
    const facts = this.pickFacts(s, state);
    if (lane) this.hasLane = savedLane;
    const allowed = allowedScenes(this.scenes, facts, this.allowedBuf);
    const placeable = this.placeableBuf;
    placeable.length = 0;
    let first = true;
    for (const sc of allowed) {
      if (!this.placeFor(s, state, sc, _placement)) continue;
      if (first) {
        this.spot.spot.copy(_placement.spot);
        this.spot.victim.copy(_placement.victim);
        this.spot.yaw = _placement.yaw;
        first = false;
      }
      placeable.push(sc);
    }
    if (placeable.length === 0) return false;
    // The kick lane (a sweep) only where a scene is about to be picked: the look and the start, not every frame's check.
    if (!lane) return true;
    const friends = this.friends;
    friends.length = 0;
    for (const o of this.o.soldiers) if (o !== s && o.fighting && o.e.alive) friends.push(o.e.center);
    this.hasLane = kickLane(ctx.physics, this.spot.victim, this.spot.spot, s.e.def.chest, friends, this.laneDir);
    if (this.hasLane) return true;
    // Re-check against the real `hasLane` (e.g. if only `grenade` fit placement, a blocked lane leaves no playable scene).
    const realFacts = this.pickFacts(s, state);
    return placeable.some(sc => !sc.allowed || sc.allowed(realFacts));
  }

  /** A hold under way on the weapon system's side (from its press to its end). */
  private get holding(): boolean {
    return this.holdOn !== null && (this.w.ctx.weapons.meleeHeld ?? -1) >= 0;
  }

  private offer(): boolean {
    if (this.run) return false;
    // A hold is for the man it started on, checked whole every frame: reach, the cone, sight of him, a place to stand.
    if (this.holding) return this.check(this.holdOn!, this.holdState!, true);
    // Before a hold: the man in focus, checked whole this frame (the same answer the prompt is shown on).
    if (!this.focus || !this.focusState) return false;
    return this.check(this.focus, this.focusState, true);
  }

  /** The press that starts a hold: it is for the man in focus now. */
  private press(): void {
    this.holdOn = this.focus;
    this.holdState = this.focusState;
  }

  /** The weapon takes no input while a scene runs. Normal input comes back at release; the grace after is damage only. */
  private locked(): boolean {
    return this.run !== null;
  }

  /** The F part of a prompt, or null. Prisoners join it onto theirs. */
  promptPart(s: Soldier): string | null {
    if (this.run || this.focus !== s) return null;
    const key = this.w.ctx.input.labelFor?.('melee') ?? 'F';
    if (key !== this.promptKey) {
      this.promptKey = key;
      this.promptText = `[${key}] Execute`;
    }
    return this.promptText;
  }
  private promptKey = '';
  private promptText = '';

  private prompt(): void {
    const s = this.focus;
    // Suppress our standalone prompt only when Prisoners' own `E` prompt is on THIS exact surrendered soldier.
    if (!s || (s.surrendered && s.fate === 'surrender' && this.o.captives?.promptTarget?.() === s)) {
      this.clearPrompt();
      return;
    }
    const text = this.promptPart(s);
    if (!text) {
      this.clearPrompt();
      return;
    }
    if (text === this.prompted && this.promptedFor === s && this.unprompt) return;
    this.clearPrompt();
    this.prompted = text;
    this.promptedFor = s;
    this.unprompt = this.w.ctx.hud.follow(s.e.center, text, PROMPT_COLOR);
  }

  private clearPrompt(): void {
    this.unprompt?.();
    this.unprompt = null;
    this.prompted = '';
    this.promptedFor = null;
  }

  // -------------------------------------------------------------------------------------------
  // The frame
  // -------------------------------------------------------------------------------------------

  update(): void {
    const { ctx, now } = this.w;
    const dt = ctx.time.playerDt;
    for (let i = this.tails.length - 1; i >= 0; i--) this.stepTail(this.tails[i]!, dt);
    const run = this.run;
    if (run) {
      this.step(run, dt);
      return;
    }
    if (!this.allowed()) {
      this.focus = null;
      this.holdOn = null;
      this.clearPrompt();
      return;
    }
    if (this.holding) {
      // The hold's own man, checked whole each frame; gone, the hold ends with no kick (the weapon reads `offer`).
      this.focus = this.check(this.holdOn!, this.holdState!, true) ? this.holdOn : null;
      this.focusState = this.focus ? this.holdState : null;
    } else {
      this.holdOn = null;
      if (now >= this.lookAt) {
        this.lookAt = now + LOOK_EVERY;
        this.look();
      }
      // Between looks: turned away, out of reach, out of sight, no place to stand or a grenade cooking drops him at once,
      // prompt and all.
      if (this.focus && this.focusState && !this.check(this.focus, this.focusState, true)) {
        this.focus = null;
        this.focusState = null;
      }
    }
    this.prompt();
  }

  /** Starts the scene on the focused man (instant tap-F finisher). */
  begin(force: ExecId | null = this.force ?? EXEC_LAB.force): boolean {
    const s = this.holdOn ?? this.focus;
    const state = this.holdOn ? this.holdState : this.focusState;
    this.holdOn = null;
    this.holdState = null;
    if (!s || !state || this.run || !this.check(s, state, true)) return false;
    // The spot again, with the grenade's kick lane, for the pick.
    if (!this.place(s, state, true)) return false;
    const facts = this.pickFacts(s, state);
    const allowed = allowedScenes(this.scenes, facts, this.allowedBuf);
    const placeable = this.placeableBuf;
    placeable.length = 0;
    for (const sc of allowed) {
      if (this.placeFor(s, state, sc, _placement)) placeable.push(sc);
    }
    // If a specific scene was forced and is allowed on this body, do not silently fall back when its placement is blocked.
    if (force && allowed.some(sc => sc.id === force) && !placeable.some(sc => sc.id === force)) return false;
    const scene = pickScene(placeable, facts, this.recent, force);
    if (!scene || !this.placeFor(s, state, scene, _placement)) return false;
    this.start(s, state, scene, _placement);
    return true;
  }

  private pickFacts(s: Soldier, state: ExecState): PickFacts {
    const sev = s.e.char.severed;
    return {
      body: BODY_OF[state], state, headWhole: !sev.has('head'),
      // His left arm is at the player's right hand.
      armR: !sev.has('armL') && !sev.has('forearmL'), armL: !sev.has('armR') && !sev.has('forearmR'),
      lane: this.hasLane, weapon: this.w.ctx.weapons.current, type: s.e.id,
    };
  }

  private start(s: Soldier, state: ExecState, scene: ExecScene, at: Placement): void {
    const { ctx } = this.w;
    const e = s.e as Enemy;
    const p = ctx.player;
    const body = BODY_OF[state];
    const down = ctx.gore.downed?.(e.char) ?? null;
    // A downed physics ragdoll (`goreDown` / `e.downed` / `body === 'downed'`) stays lying naturally on the floor where
    // he fell — NEVER call `giveBack()`, NEVER snap upright or overwrite ragdoll pose/root.
    const ragdoll = body === 'downed' || (down !== null && !down.led) || e.downed === true;
    this.clearPrompt();
    this.focus = null;
    this.recent.push(scene.id);
    if (this.recent.length > 2) this.recent.shift();
    // His bones as last drawn (he is not animated yet this frame, nor handed back): what the start's jump is measured from.
    this.trackBones(e.char);
    // Off his physics body first for standing/scripted executions; keep downed ragdolls untouched.
    this.startPhysical = e.physical;
    if (!ragdoll && down?.led && ctx.gore.giveBack?.(e.char)) {
      // Handed back where his body stood, not where his AI had him: the scene starts from what was drawn.
      e.position.copy(e.char.root.position);
      e.physical = false;
    }
    if (e.attack) finishAttack(e, this.w, true);
    // His gun goes to the floor: it is no use to him now, and it would sweep across the player's view.
    if (s.weapon !== 'none') this.o.dropWeapon(s, false);
    e.scriptedNpc = e.carried = e.pinned = true;
    e.mode = 'hold';
    e.velocity.set(0, 0, 0);
    e.push.set(0, 0, 0);
    e.reel.set(0, 0, 0);
    e.stagger = 0;
    if (ragdoll && e.rising > 0) e.rising = 0;
    e.damageFilter = d => d.source.startsWith('execute_');
    this.victimUids.add(e.uid);
    s.executing = scene.id;
    // Fumbling for a pin, he is taken before it is out: that ends his plot.
    if (s.fake === 'fumbling' || s.fake === 'waiting') s.fake = null;
    const keepBodyInPlace = ragdoll || scene.id === 'stomp';
    const run: Run = {
      scene, s, e, char: e.char, state, body, ragdoll, t: 0, prev: -1,
      from: p.position.clone(), spot: at.spot.clone(), yaw0: p.yaw, pitch0: p.pitch,
      vFrom: e.position.clone(), vAt: keepBodyInPlace ? e.position.clone() : at.victim.clone(), vYaw0: e.yaw,
      vYaw: keepBodyInPlace ? e.yaw : Math.atan2(at.spot.x - at.victim.x, at.spot.z - at.victim.z),
      carried: p.position.clone(), aimYaw: p.yaw, aimPitch: p.pitch, killed: false, drawn: false, freed: false, postureKey: -2,
      lane: this.laneDir.clone(), hasLane: this.hasLane,
      viewFov0: ctx.render.viewCamera.fov, limb: null, holding: false, gaveHealth: 0, gaveArmour: 0, sinceKill: -1, handedOff: false,
      wasPrisoner: s.surrendered, api: null as unknown as Api, rewarded: false, retired: false,
    };
    run.api = new Api(this, run);
    this.run = run;
    this.last = run;
    // The metrics of this scene.
    Object.assign(this.metrics, blankMetrics(), { id: scene.id, body, length: scene.length, killAt: scene.killAt });
    this.afterLeft = 0;
    for (const r of this.roll) r.on = false;

    // The player: parked (untouchable), the gun down, both arms to the scene.
    p.park(p.position);
    ctx.weapons.setHolstered(true);
    ctx.viewmodel.execHands?.own(true);
    ctx.events.emit('execution:start', { enemy: e, kind: scene.id });
    if (!ragdoll) {
      this.setPosture(run, -1);
      // Whatever his animation was doing (a gun up, a stride, a stumble, a pose gore handed back), he blends out of the pose
      // on his bones over START_BLEND rather than snapping to the scene's (S10).
      e.char.anim.blendFrom?.(START_BLEND);
    }
    scene.hooks?.begin?.(run.api);
  }

  /** One frame of a scene, before the men are animated. */
  private step(run: Run, dt: number): void {
    const { ctx } = this.w;
    const p = ctx.player;
    const sc = run.scene;
    // Someone else moved the player (a teleport, a script): the scene gives way, the kill still counted.
    if (p.position.distanceTo(run.carried) > MOVED_AWAY || !p.parked) {
      this.abort('moved');
      return;
    }
    run.prev = run.t;
    run.t += dt;
    const t = run.t;
    const k = smoothstep(0, GLIDE, t);

    // His root: slid to his spot and turned to face the player over the glide, then the scene's pull, lift and turn,
    // held still for the last ROOT_STILL before the kill. Physics downed ragdolls stay untouched where they fell.
    if (!run.killed && run.e.alive) {
      const e = run.e;
      if (run.ragdoll) {
        e.velocity.set(0, 0, 0);
        e.mode = 'hold';
        if (e.rising > 0) e.rising = 0;
      } else {
        const tv = sc.killAt - ROOT_STILL <= t && t <= sc.killAt ? sc.killAt - ROOT_STILL : t;
        span(sc.victim, tv, _span);
        let pull = 0, lift = 0, yaw = 0;
        if (_span.a >= 0) {
          const a = sc.victim[_span.a]!, b = sc.victim[_span.b]!;
          const before = tv < sc.victim[0]!.t;
          const u = _span.u;
          pull = before ? 0 : (a.pull ?? 0) + ((b.pull ?? 0) - (a.pull ?? 0)) * u;
          lift = before ? 0 : (a.lift ?? 0) + ((b.lift ?? 0) - (a.lift ?? 0)) * u;
          yaw = before ? 0 : (a.yaw ?? 0) + ((b.yaw ?? 0) - (a.yaw ?? 0)) * u;
          if (before) {
            // Eased in from nothing to the first key.
            const f = sc.victim[0]!;
            const w0 = smoothstep(0, f.t, tv);
            pull = (f.pull ?? 0) * w0;
            lift = (f.lift ?? 0) * w0;
            yaw = (f.yaw ?? 0) * w0;
          }
        }
        e.position.lerpVectors(run.vFrom, run.vAt, k);
        _a.set(Math.sin(run.vYaw), 0, Math.cos(run.vYaw));
        e.position.addScaledVector(_a, pull);
        e.position.y += lift;
        e.yaw = run.vYaw0 + wrapAngle(run.vYaw - run.vYaw0) * k + yaw;
        e.velocity.set(0, 0, 0);
        e.mode = 'hold';
        this.setPosture(run, t);
      }
    }

    // The player: along the glide, the eye lowered by the framing and the camera keys, turned to aim at the point on him.
    const fr = sc.framing[run.body]!;
    sampleCamera(sc.camera, t, _cam);
    _a.lerpVectors(run.from, run.spot, k);
    p.carry(_a);
    run.carried.copy(_a);
    const eye = p.eye as THREE.Vector3;
    eye.y -= (fr.drop + _cam.z) * k;
    let aimYaw: number, aimPitch: number;
    if (run.killed) {
      // He is a body now, and a body falls: the look does not follow it to the floor. It stays where it was at the kill
      // for LOOK_HOLD, then eases level by the time the player is free. The turn stays as it was.
      const from = Math.min(sc.killAt + LOOK_HOLD, sc.length - 1e-3);
      aimYaw = run.aimYaw;
      aimPitch = run.aimPitch * (1 - smoothstep(from, sc.length, t));
    } else {
      victimPoint(run.char, fr.aim, undefined, _b);
      _b.sub(eye);
      aimYaw = run.aimYaw = Math.atan2(-_b.x, -_b.z);
      aimPitch = run.aimPitch = Math.atan2(_b.y, Math.hypot(_b.x, _b.z));
    }
    p.yaw = run.yaw0 + wrapAngle(aimYaw - run.yaw0) * k + _cam.x;
    p.pitch = run.pitch0 + (aimPitch - run.pitch0) * k + _cam.y;
    const cp = Math.cos(p.pitch);
    (p.forward as THREE.Vector3).set(-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp);
    if (this.metrics.standError !== this.metrics.standError && t >= GLIDE) {
      this.metrics.standError = p.position.distanceTo(run.spot);
      _d.set(-Math.sin(aimYaw) * Math.cos(aimPitch), Math.sin(aimPitch), -Math.cos(aimYaw) * Math.cos(aimPitch));
      this.metrics.framingError = THREE.MathUtils.radToDeg(Math.acos(clamp(_d.dot(p.forward), -1, 1)));
    }

    // On a live physics ragdoll (e.g. stomp), a blast can throw the body out from under the boot before impact.
    // Revalidate ground contact, distance from the boot spot, and line of sight before firing impact cues or the kill:
    // if moved out of reach, cancel cleanly without killing or rewarding the victim.
    if (!run.killed && run.ragdoll && run.e.alive && !this.stompContactValid(run)) {
      this.victimUids.delete(run.e.uid);
      this.finish(run, true, false);
      return;
    }

    // Props and cues of this frame; the kill.
    this.fireCues(run);
    if (!run.killed && run.prev < sc.killAt && t >= sc.killAt && sc.kill) this.kill(run, sc.kill);

    // The gun back up, then the player free.
    if (!run.drawn && t >= sc.drawAt) {
      run.drawn = true;
      ctx.weapons.setHolstered(false);
    }
    if (t >= sc.length) {
      if (!run.killed && !sc.kill && run.e.alive) {
        // A hook-driven kill due at the very end gets its frame: the late callback would not run once the scene is over.
        sc.hooks?.frame?.(run.api, t, dt);
        // Still alive with no fuse to die in: the scene never dealt its kill. The system deals one, so no execution ever
        // leaves a live man behind (the contract check refuses such scenes; this is the floor under it).
        if (!run.killed && run.e.alive && !(sc.tail && sc.tail > 0)) this.kill(run, DEFAULT_KILL);
      }
      this.finish(run, false, true);
    }
  }

  /**
   * Revalidates that a live ragdoll stomp victim is still grounded, within reach of the player's boot spot, and in clear
   * line of sight (prevents blast-launched ragdolls from being killed mid-air or across the yard).
   */
  private stompContactValid(run: Run): boolean {
    const { ctx } = this.w;
    const head = this.headWorldOf(run.e, _h) ?? run.e.center;
    const down = ctx.gore.downed?.(run.char) ?? null;
    if (down) {
      if (down.landed === false) return false;
      if (down.groundY !== undefined && head.y - down.groundY > 1.25) return false;
    }
    if (!this.hasFloorSupport(head, 1.35)) return false;
    const flat = Math.hypot(head.x - run.spot.x, head.z - run.spot.z);
    if (flat > 1.15 || Math.abs(head.y - run.spot.y) > 1.25) return false;
    _b.subVectors(head, ctx.player.eye);
    const dist = _b.length();
    if (dist > 0.12 && ctx.physics.raycastInto(ctx.player.eye, _b.divideScalar(dist), dist - 0.08, CG.World, _ray)) return false;
    return true;
  }

  /** The tail after the player is free (the grenade's fuse): only the scene's hooks run, and his root is his own (ragdoll). */
  private stepTail(run: Run, dt: number): void {
    run.prev = run.t;
    run.t += dt;
    this.fireCues(run);
    run.scene.hooks?.frame?.(run.api, run.t, dt);
    if (!run.killed && run.prev < run.scene.killAt && run.t >= run.scene.killAt && run.scene.kill) this.kill(run, run.scene.kill);
    if (run.t >= run.scene.length + (run.scene.tail ?? 0)) {
      // Never left alive: the tail ends with the one kill if the scene's own has not happened.
      if (!run.killed && run.e.alive) this.kill(run, run.scene.kill ?? DEFAULT_KILL);
      this.retire(run, false);
    }
  }

  /** His posture at `t`: his body's base shape with the key in force laid over it. */
  private setPosture(run: Run, t: number): void {
    const keys = run.scene.victim;
    let i = -1;
    for (let j = 0; j < keys.length; j++) if (keys[j]!.t <= t) i = j;
    if (i === run.postureKey) return;
    run.postureKey = i;
    Object.assign(_shape, postureShape(run.body === 'kneel' ? 'kneel' : run.body === 'floor' ? 'downed' : 'stand'));
    if (run.state === 'cower') {
      // A cowering man is pulled up straight on his knees: the kneel row, not his crouch.
      Object.assign(_shape, postureShape('kneel'));
    }
    let rate: number | undefined;
    if (i >= 0) {
      Object.assign(_shape, keys[i]!.shape);
      rate = keys[i]!.rate;
    }
    (run.char.anim as unknown as { scriptPosture?(s: PostureShape, r?: number, prone?: boolean): void }).scriptPosture?.(_shape, rate, run.body === 'floor');
  }

  private fireCues(run: Run): void {
    const { ctx } = this.w;
    const sc = run.scene;
    const t = run.t;
    const lo = run.prev;
    for (const k of sc.props) if (k.t > lo && k.t <= t) ctx.viewmodel.execHands?.setProp(k.prop, k.hand, k.show);
    for (const c of sc.cues) {
      if (!(c.t > lo && c.t <= t)) continue;
      this.cue(run, c);
    }
  }

  private cue(run: Run, c: Cue): void {
    const { ctx } = this.w;
    if ('sound' in c) {
      victimPoint(run.char, c.at ?? 'sternum', undefined, _c);
      ctx.audio.play(c.sound, { position: _c, volume: c.volume, pitch: c.pitch });
    } else if ('shake' in c) ctx.camera.addTrauma(c.shake);
    else if ('kick' in c) ctx.camera.kick(c.kick[0], c.kick[1]);
    else if ('fov' in c) ctx.camera.fovPunch(c.fov[0], c.fov[1]);
    else if ('blood' in c) {
      victimPoint(run.char, c.blood, undefined, _c);
      if (c.dir) bodyDir(run.e.yaw, c.dir, _d);
      else _d.subVectors(_c, ctx.player.eye).normalize();
      ctx.fx.bloodHit(_c, _d, c.amount);
    } else if ('mark' in c) {
      if (!run.e.alive) return;
      victimPoint(run.char, c.mark, undefined, _c);
      _d.subVectors(_c, ctx.player.eye).normalize();
      ctx.gore.wound(run.char, this.damage(run, c.type, regionOf(c.mark), _c, _d, 0, 0), c.severity);
    } else if ('say' in c) {
      if (c.say === 'victim') { if (run.e.alive) victimLine(this.o, run.s, run.state); }
      else witnessLine(this.o, run.s, run.scene.id);
    } else run.scene.hooks?.cue?.(run.api, c.call);
  }

  private readonly dmg: DamageInfo = { amount: 0, type: 'melee', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: 'execute_' };

  private damage(run: Run, type: DamageInfo['type'], region: GoreRegion, at: THREE.Vector3, dir: THREE.Vector3, amount: number, force: number): DamageInfo {
    // A fresh object each time: gore and the event listeners may keep it.
    const d: DamageInfo = { ...this.dmg, point: at.clone(), dir: dir.clone(), type, region, amount, force, source: `execute_${run.scene.id}` };
    const bone = run.char.rig.bones.findIndex(b => b.region === region);
    if (bone >= 0) d.bone = bone;
    return d;
  }

  /** The one kill, through the damage model, no hit-stop: score, morale, Dread, chatter and stats all see an ordinary death. */
  kill(run: Run, spec: KillSpec): void {
    if (run.killed || !run.e.alive) return;
    const { ctx } = this.w;
    const e = run.e;
    victimPoint(run.char, spec.at, undefined, _c);
    bodyDir(e.yaw, spec.dir, _d).normalize();
    const d = this.damage(run, spec.type, spec.region, _c, _d, e.health + e.armor + spec.over, spec.force);
    if (spec.gib) d.gib = true;
    // The reward before the damage model's listeners, so the kill feed's line is the right one. The death itself is
    // counted by `settle`, from `enemy:killed`, as any other death of his is.
    if (!run.rewarded) this.give(run);
    // Whatever the kill sets off in the same breath (a perk it grants, a blast's freeze-frame) brings no hit-stop and no slow
    // motion: the clock is held only while it is dealt (`held`), so nothing else in the game loses its own.
    this.held(() => this.o.killOutright(e, d));
    if (spec.fling && ctx.gore.fling && run.char) {
      const mass = rigInfo(run.char.rig).mass;
      bodyDir(e.yaw, spec.fling.dir, _a).setY(0);
      if (_a.lengthSq() > 1e-6) _a.normalize();
      _a.multiplyScalar(spec.fling.speed);
      _a.y += spec.fling.up;
      if (this.flingOn) ctx.gore.fling(run.char, _a.multiplyScalar(mass));
    }
  }

  /**
   * Runs `deal` with the clock held (time.ts `scaleLock`): no freeze-frame and no new time scale is taken from anything it
   * sets off. Scoped to the call, so an unrelated request (the death beat, another fight's hit-stop) is never lost.
   */
  held(deal: () => void): void {
    const time = this.w.ctx.time;
    const was = time.scaleLock;
    time.scaleLock = true;
    try {
      deal();
    } finally {
      time.scaleLock = was;
    }
  }

  /** A death of a man a scene (or a tail) holds, by whatever killed him: counted, rewarded and announced once. */
  private onKilled(enemy: EnemyInstance): void {
    let run = this.run?.e === enemy ? this.run : null;
    if (!run) for (const t of this.tails) if (t.e === enemy) run = t;
    if (run && !run.killed) this.settle(run);
  }

  private settle(run: Run): void {
    run.killed = true;
    run.sinceKill = 0;
    this.metrics.kills++;
    cut(this.o, run.s);
    if (!run.rewarded) this.give(run);
    run.scene.hooks?.killed?.(run.api);
    this.w.ctx.events.emit('execution:kill', { enemy: run.e, kind: run.scene.id, health: run.gaveHealth, armour: run.gaveArmour });
  }

  /** World time the untouchable grace after the last scene ends: hurt until then still counts against it (metrics). */
  private graceUntil = -1;

  /**
   * The sandbox's and the proofs' way in: on this man, exactly as a completed hold does, without the key. False if he is no
   * target from where the player stands (no state, out of reach or no place to stand).
   */
  startOn(s: Soldier, kind: ExecId | null = null): boolean {
    if (this.run || !this.playerFree()) return false;
    const state = execState(this.manFacts(s, this.facts));
    // The same checks as a hold: in reach, in the cone, in sight, a place to stand.
    if (!state || !this.check(s, state, true)) return false;
    this.focus = s;
    this.focusState = state;
    this.holdOn = null;
    return this.begin(kind ?? this.force ?? EXEC_LAB.force);
  }

  /** Lab and sandbox (`fling=0`): the kill's throw left out, to see the handoff alone. */
  flingOn = true;

  /** The reward, once a scene (at the kill, or when the scene says: `api.reward`, the grenade's kick). */
  give(run: Run): void {
    if (run.rewarded) return;
    run.rewarded = true;
    const p = this.w.ctx.player;
    const r = reward(p.health, p.maxHealth, p.armor);
    if (r.health > 0) p.heal(r.health);
    p.addArmor(r.armour);
    run.gaveHealth = r.health;
    run.gaveArmour = r.armour;
    this.w.ctx.hud.feed(`EXECUTED  +${r.health} HEALTH  +${r.armour} ARMOUR`, PROMPT_COLOR);
  }

  /** The player is free: hands out, the gun up, the camera its own, untouchable for `GRACE` more (none when aborted). */
  private finish(run: Run, aborted: boolean, grace: boolean): void {
    const { ctx } = this.w;
    if (run.freed) return;
    run.freed = true;
    ctx.viewmodel.execHands?.own(false);
    if (!run.drawn) {
      run.drawn = true;
      ctx.weapons.setHolstered(false);
    }
    this.restoreFov(run);
    if (ctx.player.parked) ctx.player.unpark(grace ? GRACE : 0);
    this.graceUntil = ctx.time.playerElapsed + (grace ? GRACE : 0);
    if (this.run === run) this.run = null;
    if (!aborted && run.scene.tail && run.scene.tail > 0 && !run.killed) {
      // A full list of fuses: the oldest goes off now (its kill, then retired), so none is ever dropped with a man in it.
      if (this.tails.length >= MAX_TAILS) {
        const old = this.tails[0]!;
        if (!old.killed && old.e.alive) this.kill(old, old.scene.kill ?? DEFAULT_KILL);
        this.retire(old, true);
      }
      this.tails.push(run);
    } else {
      this.retire(run, aborted);
    }
    ctx.events.emit('execution:end', { enemy: run.e, kind: run.scene.id, aborted });
  }

  /** A run is over for good: off the tail list, its end hook run, its man his own again. Once, whatever calls it. */
  private retire(run: Run, aborted: boolean): void {
    if (run.retired) return;
    run.retired = true;
    const i = this.tails.indexOf(run);
    if (i >= 0) this.tails.splice(i, 1);
    run.scene.hooks?.end?.(run.api, aborted);
    this.release(run);
  }

  /** He is no longer the scene's: alive (the tail's man, or a reset), his own body again. */
  private release(run: Run): void {
    const e = run.e;
    if (run.holding && run.limb) this.w.ctx.gore.holdPart?.(run.limb, null);
    run.holding = false;
    run.s.executing = null;
    if (!e.alive) return;
    e.scriptedNpc = e.carried = e.pinned = false;
    e.damageFilter = null;
    e.mode = 'flow';
  }

  /**
   * A level script, a teleport or the game state takes over mid-scene: the kill happens now if it has not (so the counts stay
   * right), and the player is free with no grace. The camera is left where the script wants it.
   */
  abort(_reason: string): void {
    // The scene, and every fuse still burning: each man killed now if he is not dead, each run retired once.
    const run = this.run;
    if (run) {
      run.scene.hooks?.abort?.(run.api);
      if (!run.killed && run.e.alive) this.kill(run, run.scene.kill ?? DEFAULT_KILL);
      this.finish(run, true, false);
    }
    for (let i = this.tails.length - 1; i >= 0; i--) {
      const t = this.tails[i]!;
      t.scene.hooks?.abort?.(t.api);
      if (!t.killed && t.e.alive) this.kill(t, t.scene.kill ?? DEFAULT_KILL);
      this.retire(t, true);
    }
  }

  private restoreFov(run: Run): void {
    const { render } = this.w.ctx;
    if (render.viewCamera.fov !== run.viewFov0) {
      render.viewCamera.fov = run.viewFov0;
      render.viewCamera.updateProjectionMatrix();
    }
  }

  // -------------------------------------------------------------------------------------------
  // Late: as the frame is drawn
  // -------------------------------------------------------------------------------------------

  private readonly late = (): void => {
    const run = this.run;
    const hands = this.w.ctx.viewmodel?.execHands;
    if (!run || !hands) {
      this.trackBones(this.focus?.e.char ?? null);
      return;
    }
    const { render } = this.w.ctx;
    const sc = run.scene;
    const t = run.t;
    const cam = render.camera;
    const view = render.viewCamera;
    // One field of view for both cameras: the world eased to the scene's over the glide and back from drawAt, the arms'
    // the same once the gun is down.
    const target = sc.fov ?? SCENE_FOV;
    const wIn = smoothstep(0, GLIDE, t);
    // Back by the end of the scene, exactly: at release the camera's own takes over with nothing left to snap (a sudden
    // change of view there smeared one frame black through the renderer's history).
    const wOut = 1 - smoothstep(sc.drawAt, Math.min(sc.drawAt + FOV_BACK, sc.length), t);
    const wf = Math.min(wIn, wOut);
    const fov = cam.fov + (target - cam.fov) * wf;
    if (Math.abs(fov - cam.fov) > 1e-4) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const armsFov = t >= HOLSTERED && t < sc.drawAt ? cam.fov : run.viewFov0;
    if (Math.abs(view.fov - armsFov) > 1e-4) {
      view.fov = armsFov;
      view.updateProjectionMatrix();
    }
    this.handTargets(run, hands);
    sc.hooks?.frame?.(run.api, t, this.w.ctx.time.playerDt);
    hands.solve();
    this.measure(run, hands);
  };

  /** Each hand's target from its keys: a spot on the screen, or a point on him found again now. */
  private handTargets(run: Run, hands: ExecHands): void {
    this.handSide(run, run.scene.right, hands, 'R');
    this.handSide(run, run.scene.left, hands, 'L');
  }

  private handSide(run: Run, keys: readonly HandKey[], hands: ExecHands, side: 'L' | 'R'): void {
    const h = side === 'R' ? hands.R : hands.L;
    if (keys.length === 0 || run.t > run.scene.length) {
      h.shown = false;
      return;
    }
    span(keys, run.t, _span);
    const a = keys[_span.a]!, b = keys[_span.b]!;
    const u = _span.u;
    this.anchor(run, a, _pa, _palm, _fing);
    _c.copy(_palm);
    _d.copy(_fing);
    this.anchor(run, b, _pb, _palm, _fing);
    _pa.lerp(_pb, u);
    _c.lerp(_palm, u).normalize();
    _d.lerp(_fing, u).normalize();
    hands.setHand(side, _pa, _c, _d);
    const pose = h.pose;
    for (let i = 0; i < pose.length; i++) pose[i] = a.pose[i]! + (b.pose[i]! - a.pose[i]!) * u;
    h.trigger = (a.trigger ?? 0) + ((b.trigger ?? 0) - (a.trigger ?? 0)) * u;
    h.shown = true;
  }

  /** A key's palm centre (view space) and its palm and finger directions (view space) into the three outs. */
  private anchor(run: Run, k: HandKey, at: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3): void {
    const rig = this.w.ctx.viewmodel;
    if ('view' in k.at) {
      at.set(k.at.view[0], k.at.view[1], k.at.view[2]);
      palm.set(k.palm[0], k.palm[1], k.palm[2]);
      fingers.set(k.fingers[0], k.fingers[1], k.fingers[2]);
      return;
    }
    victimPoint(run.char, k.at.on, k.at.off, _a);
    rig.toView?.(_a, at);
    this.dirToView(bodyDir(run.e.yaw, k.palm, palm), palm);
    this.dirToView(bodyDir(run.e.yaw, k.fingers, fingers), fingers);
  }

  /** A world direction to view space: into the world camera's frame, then out of the arms' camera's. */
  private dirToView(d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const { camera, viewCamera } = this.w.ctx.render;
    out.copy(d).transformDirection(camera.matrixWorldInverse);
    return out.transformDirection(viewCamera.matrixWorld);
  }

  // -------------------------------------------------------------------------------------------
  // Metrics (build plan section 5): measured every drawn frame of a scene
  // -------------------------------------------------------------------------------------------

  private trackBones(char: CharacterInstance | null): void {
    if (!char) {
      this.lastBonesOk = false;
      this.lastBonesChar = null;
      return;
    }
    for (let i = 0; i < WATCH.length; i++) this.lastBones[i]!.setFromMatrixPosition(char.bones[WATCH[i]!]!.matrixWorld);
    this.lastBonesOk = true;
    this.lastBonesChar = char;
  }

  /** Worst metres any watched bone moved since the frame before (`jumpBone`: which). */
  private boneJump(char: CharacterInstance): number {
    let worst = 0;
    for (let i = 0; i < WATCH.length; i++) {
      _a.setFromMatrixPosition(char.bones[WATCH[i]!]!.matrixWorld);
      const d = _a.distanceTo(this.lastBones[i]!);
      if (d > worst) {
        worst = d;
        this.jumpBone = WATCH[i]!;
      }
    }
    return worst;
  }
  private jumpBone = -1;
  private startPhysical = false;

  private measure(run: Run, hands: ExecHands): void {
    const m = this.metrics;
    const { ctx } = this.w;
    const t = run.t;
    const char = run.char;
    m.frames++;
    // Every watched bone: it is redrawn from here anyway (the scene's own matrices).
    char.root.updateMatrixWorld(true);
    const down = ctx.gore.downed?.(char);
    const liveRagdoll = run.e.downed || (down != null && !down.led);
    const handedOffNow = !run.handedOff && ((run.killed && run.sinceKill === 0) || (!run.ragdoll && liveRagdoll));
    if (this.lastBonesOk && this.lastBonesChar === char) {
      const jump = this.boneJump(char);
      if (m.frames === 1) {
        m.beginJump = jump * 100;
        m.beginJumpBone = this.jumpBone;
        m.wasPhysical = this.startPhysical;
      }
      if (handedOffNow) {
        m.handoffJump = jump * 100;
        this.afterLeft = AFTER_FRAMES;
      } else if (this.afterLeft > 0) {
        const dt = Math.max(1e-4, ctx.time.playerDt);
        m.speedAfter = Math.max(m.speedAfter, jump / dt);
        this.afterLeft--;
      }
    }
    if (handedOffNow) run.handedOff = true;
    if (run.killed) run.sinceKill++;
    this.trackBones(char);
    // The camera and him.
    const camPos = ctx.render.camera.position;
    for (let i = 0; i < WATCH.length; i++) m.camNearest = Math.min(m.camNearest, this.lastBones[i]!.distanceTo(camPos));
    _a.setFromMatrixPosition(char.bones[HB.neck]!.matrixWorld);
    m.camNearest = Math.min(m.camNearest, _a.distanceTo(camPos));
    // The two cameras.
    const cam = ctx.render.camera;
    const view = ctx.render.viewCamera;
    const tanW = Math.tan((cam.fov * Math.PI) / 360);
    const tanV = Math.tan((view.fov * Math.PI) / 360);
    if (t >= GLIDE && t < run.scene.drawAt) {
      const r = tanW / tanV;
      if (Math.abs(r - 1) > Math.abs(m.fovRatio - 1)) m.fovRatio = r;
    }
    // The hands: on their anchors, the wrist bends, and the sleeve's cut end out of shot.
    for (const side of SIDES) {
      const h = side === 'L' ? hands.L : hands.R;
      if (!h.shown) continue;
      const end = side === 'L' ? hands.endL : hands.endR;
      _b.copy(end).sub(view.position);
      if (inView(_b, tanV, view.aspect)) m.armEndSeen = true;
      const keys = side === 'L' ? run.scene.left : run.scene.right;
      span(keys, t, _span);
      const a = keys[_span.a]!, b = keys[_span.b]!;
      if (t >= GLIDE && 'on' in a.at && 'on' in b.at && (_span.a === _span.b || (a.at.on === b.at.on))) {
        // Where the palm is now (from the solved hand) against where the anchor says it should be.
        palmOf(h.position, h.quaternion, _c);
        this.anchor(run, b, _pb, _palm, _fing);
        if (_span.a !== _span.b) {
          this.anchor(run, a, _pa, _palm, _fing);
          _pb.lerp(_pa, 1 - _span.u);
        }
        const err = _c.distanceTo(_pb) * 100;
        if (side === 'L') m.contactErrL = Math.max(m.contactErrL, err);
        else m.contactErrR = Math.max(m.contactErrR, err);
      }
      const bend = wristBend(hands, side);
      if (side === 'L') m.wristL = Math.max(m.wristL, bend);
      else m.wristR = Math.max(m.wristR, bend);
    }
    // A held gun or knife about its barrel (its -Z): each frame's turn split into a swing and a twist about the barrel, and
    // the twists added up from the frame it was first shown. Rising and tipping up are swing; only a roll or a twist counts.
    for (let i = 0; i < PROP_IDS.length; i++) {
      const id = PROP_IDS[i]!;
      const roll = this.roll[i]!;
      if (!hands.propShown(id)) {
        roll.on = false;
        continue;
      }
      const model = hands.prop(id);
      model.root.updateMatrixWorld(true);
      _m.copy(model.root.matrixWorld).decompose(_p, _q, _s);
      if (roll.on) {
        _q2.copy(roll.q).invert().premultiply(_q);
        _a.set(0, 0, -1).applyQuaternion(_q);
        const twist = 2 * Math.atan2(_q2.x * _a.x + _q2.y * _a.y + _q2.z * _a.z, _q2.w);
        roll.sum += wrapAngle(twist);
        m.gunRoll = Math.max(m.gunRoll, Math.abs(THREE.MathUtils.radToDeg(roll.sum)));
      } else {
        roll.on = true;
        roll.sum = 0;
      }
      roll.q.copy(_q);
    }
    // The contact the scene names (`contact`): how far its prop's socket is from the point on him, at that moment.
    const ct = run.scene.contact;
    if (ct && run.prev < ct.t && t >= ct.t) {
      const model = ct.prop && hands.propShown(ct.prop) ? hands.prop(ct.prop) : null;
      const socket = model?.sockets[ct.socket ?? 'muzzle'];
      if (socket) {
        socket.updateWorldMatrix(true, false);
        viewToWorld(ctx, _b.setFromMatrixPosition(socket.matrixWorld), _c);
        victimPoint(char, ct.at, ct.off, _d);
        m.muzzleGap = _c.distanceTo(_d) * 100;
      }
    }
    // Walls: the player's capsule at the spot; his trunk's bones inside the world.
    if (ctx.physics.overlapCapsule(_a.set(ctx.player.position.x, ctx.player.position.y + 0.9, ctx.player.position.z), 0.3, 0.45, CG.World)) m.playerThroughWall = true;
    for (const bone of TRUNK) {
      _a.setFromMatrixPosition(char.bones[bone]!.matrixWorld);
      if (ctx.physics.overlapCapsule(_a, 0.08, 0, CG.World)) m.victimThroughWall = true;
    }
  }

  /** The numbers of the last scene, with where he lies now (`landed`). */
  readMetrics(): ExecMetrics {
    const m = this.metrics;
    const run = this.lastRun;
    if (run) {
      _a.setFromMatrixPosition(run.char.bones[HB.hips]!.matrixWorld);
      m.landed = Math.hypot(_a.x - run.vAt.x, _a.z - run.vAt.z);
    }
    return { ...m };
  }

  /** The last scene run (for `readMetrics`). */
  get lastRun(): Run | null {
    return this.run ?? this.tails[this.tails.length - 1] ?? this.last;
  }

  // For the Api.
  limbOf(run: Run): CorpseHit | null {
    return run.limb;
  }
}

const PROP_IDS: readonly PropId[] = PROP_IDS_ALL;
const SIDES: readonly ('L' | 'R')[] = ['L', 'R'];
const TRUNK: readonly number[] = [HB.head, HB.chest, HB.hips];

/** The kill when a scene has none of its own and must still end with one (an abort, a tail that ran out). */
const DEFAULT_KILL: KillSpec = { type: 'melee', region: 'chest', at: 'sternum', dir: [0, 0, -1], force: 40, over: 20 };

/** The damage region a point on him is in. */
function regionOf(p: VictimPoint): GoreRegion {
  switch (p) {
    case 'crown': case 'head': case 'chin': return 'head';
    case 'belly': case 'hips': return 'abdomen';
    case 'shoulderL': return 'armL';
    case 'shoulderR': return 'armR';
    case 'forearmL': case 'wristL': return 'forearmL';
    case 'forearmR': case 'wristR': return 'forearmR';
    default: return 'chest';
  }
}

const _fw = new THREE.Vector3();
/**
 * The wrist's bend, degrees: the angle between the forearm's line and the hand's own line (its -Z), as
 * tools/scripts/hands-grips.mjs measures it. Read from the arm's bones after the solve.
 */
function wristBend(hands: ExecHands, side: 'L' | 'R'): number {
  const arm = hands.arm(side);
  const fore = arm.bones[1]!;
  const hand = arm.bones[3]!;
  // The forearm's line seen in the hand's frame: extension (back of the hand toward the forearm) and deviation, the worse.
  _fw.subVectors(hand.position, fore.position).normalize().applyQuaternion(_hq.copy(hand.quaternion).invert());
  const ext = Math.atan2(-_fw.y, -_fw.z);
  const dev = Math.atan2(-_fw.x, -_fw.z);
  return THREE.MathUtils.radToDeg(Math.max(Math.abs(ext), Math.abs(dev)));
}
const _hq = new THREE.Quaternion();

/** What a scene's hooks reach: one object, rebound to each run, so nothing is made per frame. */
class Api implements SceneApi {
  /** Each scene its own: a grenade's tail runs its hooks on its own man, whatever scene is running now. */
  constructor(private readonly x: Executions, private readonly run: Run) {}
  private get r(): Run {
    return this.run;
  }
  get ctx() { return this.x.w.ctx; }
  get enemy(): EnemyInstance { return this.r.e; }
  get char(): CharacterInstance { return this.r.char; }
  get body(): Body { return this.r.body; }
  get lane(): THREE.Vector3 | null { return this.r.hasLane ? this.r.lane : null; }
  get limb(): CorpseHit | null { return this.r.limb; }
  point(p: VictimPoint, out: THREE.Vector3): THREE.Vector3 {
    return victimPoint(this.r.char, p, undefined, out);
  }
  toView(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return this.x.w.ctx.viewmodel.toView?.(world, out) ?? out.copy(world);
  }
  hand(side: 'L' | 'R'): { position: THREE.Vector3; quaternion: THREE.Quaternion } {
    const h = this.x.w.ctx.viewmodel.execHands!;
    return side === 'L' ? h.L : h.R;
  }
  prop(id: PropId) {
    return this.x.w.ctx.viewmodel.execHands!.prop(id);
  }
  killNow(spec?: KillSpec): void {
    const run = this.r;
    this.x.kill(run, spec ?? run.scene.kill ?? DEFAULT_KILL);
  }
  reward(): void {
    this.x.give(this.r);
  }
  explode(at: THREE.Vector3, radius: number, damage: number): void {
    const run = this.r;
    // His death in it, if it kills him, is counted, rewarded and announced as any (`Executions.settle`, from `enemy:killed`).
    if (!run.rewarded && run.e.alive) this.x.give(run);
    // Its freeze-frame and anything its kills set off are the execution's: held off the clock.
    this.x.held(() => this.x.w.ctx.combat.explode(at, {
      radius, damage, kind: 'grenade', source: `execute_${run.scene.id}`, team: 'player', selfDamage: 0, playerPush: 0,
    }));
  }
  sever(region: GoreRegion): void {
    const run = this.r;
    const ctx = this.x.w.ctx;
    victimPoint(run.char, region === 'armR' ? 'shoulderR' : region === 'armL' ? 'shoulderL' : region === 'head' ? 'head' : 'sternum', undefined, _a);
    _b.subVectors(_a, ctx.player.eye).normalize();
    const d: DamageInfo = { amount: 0, type: 'melee', point: _a.clone(), dir: _b.clone(), force: 30, source: `execute_${run.scene.id}`, region };
    const res = ctx.gore.sever(run.char, region, d);
    run.limb = res?.limb ?? null;
  }
  silence(): void {
    cut(this.x.o, this.r.s);
  }
  holdLimb(viewPoint: THREE.Vector3 | null, velocity?: THREE.Vector3): void {
    const run = this.r;
    const ctx = this.x.w.ctx;
    if (!run.limb) return;
    if (viewPoint) {
      viewToWorld(ctx, viewPoint, _c);
      run.holding = ctx.gore.holdPart?.(run.limb, _c) ?? false;
    } else {
      ctx.gore.holdPart?.(run.limb, null, velocity);
      run.holding = false;
    }
  }
}

/** A view-space point to the world point drawn on the same pixel (the rig's `toWorld`, from the cameras as they stand). */
function viewToWorld(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = ctx.render;
  out.copy(p).applyMatrix4(viewCamera.matrixWorldInverse);
  const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
  out.x *= k;
  out.y *= k;
  return out.applyMatrix4(camera.matrixWorld);
}

/** For tests: a kill event's man, if he was executed. */
export const executedBy = (k: KillEvent): ExecId | null => {
  const m = /^execute_(\w+)$/.exec(k.damage.source);
  return m ? (m[1] as ExecId) : null;
};

export { soldierOf };
export type { V3 };

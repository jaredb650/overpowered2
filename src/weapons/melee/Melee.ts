/**
 * Everything on key 5: the katana and the four that sit beside it. One class swings all of them, reading the row in
 * MELEE for the weapon in hand. What a swing touches is sweep.ts: the slab the blade passes through, out to its reach,
 * with a world ray from the eye to every body it finds, so nothing behind cover is struck.
 *
 * A swing's blow lands `impact` of the way into it (the katana's when its blade arrives, the first game's on the frame of
 * the click with 0), and stays live for `liveFraction` of the swing, so a body the player runs onto is still struck. A body just past reach is stepped into, a short pull of `step` meters. Only
 * the katana dashes: out of a run at someone ahead (KATANA.dash), and on a stab in a chain at someone just past its slashes
 * (KATANA.lock). Its right click is a stab, held it is the guard, and chains of slashes and stabs spell its combo moves
 * (combo.ts): the cleave, the tornado, the flying slash and the flurry.
 *
 *  - Blood Thirst and every other damage modifier applies to every attack.
 *  - Everything runs on player time, so swings stay full speed in SLOWMO.
 */
import * as THREE from 'three';
import { CG, type CapsuleHit, type CharacterInstance, type CorpseHit, type Ctx, type DamageInfo, type DamageType, type LoopHandle, type SlashKind } from '../../core/contracts';
import { toldKill, type EnemyInstance, type FireNote, type KatanaSlashIndicator, type SwordLoad, type WeaponId, type WeaponModifiers } from '../../core/gameplay';
import { HumanoidBone as HB, type GoreRegion } from '../../characters/rig';
import { clamp, rand } from '../../core/math';
import { rigInfo } from '../../gore/rigInfo';
import { FLURRY_SPREAD, STAB_THROUGH_REACH, isArmStabBone, stabArmCrossing, stabTrunkBehind } from '../../gore/stabHole';
import { MOVE } from '../../player/tuning';
import type { Combat, GuardResult, StrikeOptions } from '../Combat';
import { SWORD, WEAPONS } from '../data';
import { closestOnSegment } from '../geometry';
import { readCombo, type KatanaMove } from './combo';
import {
  BLADE_OLD, BODY_RADIUS, CLAYMORE, CLAYMORE_SWING_PEAK, DOWNED_HEIGHT, ENERGY, GUARD_HOLD_THRESHOLD, FULL_CHARGE_EPS, FULL_CHARGE_SWING_SPEED,
  HEAVY_CHARGE_LUNGE, HEAVY_CHARGE_SECONDS, HEAVY_RHYTHM_GRACE, HEAVY_RHYTHM_START, HOLD_THRESHOLD, KATANA,
  KATANA_CHAIN_CANCEL, KATANA_HEAVY_CANCEL, KATANA_PARRY_CANCEL, KATANA_SPECIAL_CANCEL, KATANA_STAB_HEADSHOT_MULT,
  MELEE, PUNCHES, KATANA_PARRY, PARRY_INSTANT_CHARGE_SECONDS, PARRY_WHIFF_SECONDS, REACH_DOWN, isMelee, type MeleeDef, type MeleeId, type MeleeSwing,
} from './data';
import { CLAYMORE_FLIP } from './claymoreFlip';
import { MeleeShow } from './show';
import { FLURRY_STABS } from '../viewmodels/models/swordClip';
import { guardCovers } from './deflect';
import { KatanaParry } from './parry';
import { BladeGuard, type BlowMet } from './bladeGuard';
import { GUARD, type Blow } from '../../enemies/outpost/overtime/bosses/duel/numbers';
import { FLURRY_SINK, STAB_SINK, StabHold, flurrySinkDepth, nextShare, pullFx, stabCorpse, stabLivingAt, stabPullAt, stabSinkDepth } from './stabSink';
import { swingTouches, sweepDirection, type BodyShape, type SwingFrame, type SwingShape } from './sweep';
import { isGuest } from '../../core/coop';
import { extraDamage, severPower } from '../../progression/implants';
import { DASH_SLASH_WINDOW, KatanaSheath, type SheathEvent } from './katanaSheath';
import {
  BOOST_SLASH_EXIT, BOOST_SLASH_RADIUS, BOOST_SLASH_SPEED, BOOST_SLASH_TIME,
  DASH_SLASH_EXIT, DASH_SLASH_RADIUS, DASH_SLASH_SPEED, DASH_SLASH_TIME, IAI_SWEEP_X, IAI_SWEEP_Y,
  dashSlashDamage, dashSlashHoldDelay, findBoostSlashTargets, findDashSlashTargets, type DashSlashCandidate,
} from './katanaDashSlash';
import type { KatanaIaidoView } from '../viewmodels/katanaIaido';
import { KneeFlurryTuning, type KneeFlurry } from './kneeFlurry';

type State = 'idle' | 'swing' | 'load' | 'guard';
/** A blow is met from anywhere in the front of him: a sword arrives from beside, not down a line like a bullet. */
const BLOW_CONE = 0.2;
const BLOW_STOP = { parry: 0.13, broken: 0.09 } as const;
/** What the katana's swing in progress is, past a plain slash. */
type Special = 'stab' | 'heavy' | KatanaMove | null;

const UP = new THREE.Vector3(0, 1, 0);
const MAX_LIST = 48;
/** Each extra target on one swing adds less stop, or a big cleave would hang the game. */
const STOP_PER_EXTRA = 0.012;
const STOP_MAX = 0.13;
/** Crescent sweep in radians. */
const LIGHT_ARC = 2.1;
/** Radians the crescent is opened toward the camera. The sweep's radius is big enough that more would bury its tips in the floor. */
const LIGHT_TILT = 0.5;
/** A stab in a chain locks on to a body past this: the longest of the katana's slashes. */
const SLASH_REACH = Math.max(...MELEE.sword.chain.map(s => s.reach));
/** Meters of flight between two drawings of the flying slash. */
const WAVE_DRAW = 0.55;
/** Meters out before the flying slash is drawn at all: any nearer, it fills the view. */
const WAVE_SHOWN = 2;
/** The flying slash drawn: radians of its crescent, its radius, and how far it is opened toward the camera. */
const WAVE_ARC = 2.0;
const WAVE_RADIUS = 2.4;
const WAVE_TILT = 0.95;
/** The energy blade's light: what a cauterized cut spits instead of blood. */
const ENERGY_GLOW = 0x8fe6ff;
const WAVE_GLOW = 0x66e0ff;
/** A slice costs about 5 ms. Past this many on one frame the rest fall as ragdolls, so a big cleave cannot blow the frame. */
const MAX_SLICES_PER_FRAME = 3;
/** Meters inside its reach a step or a dash leaves a body, so the swing still live on arrival lands. */
const ARRIVE_INSIDE = 0.3;
/** Co-op guest: seconds after the blow the host's word of the kill may still throw the body. */
const LATE_FLING = 1.5;
/** Where a fling's push comes from, behind the struck body along the swing, and how far it reaches. */
const FLING_BACK = 0.8;
const FLING_RADIUS = 1.8;
/**
 * A club's flat swing lands on the side it comes from: rays at these shares of the body's radius out from the middle, the
 * first that meets the body, then the middle. The shoulder and the arm, not the throat: a ray at the middle of a Trooper
 * at a walking look meets the neck, which counts as the head. At 0.75 the ray went past a Trooper holding his rifle.
 */
const SIDE_BLOW = [0.55, 0.3] as const;

/**
 * Seconds to the peak of each swing sound in public/audio/sfx/{katana,claymore}, so the sound is
 * started early enough to peak as the blow lands. A sound loudest later than the blow starts on the click: its start is never cut.
 */
const SOUND_PEAK: Readonly<Record<string, number>> = {
  ...CLAYMORE_SWING_PEAK,
  katana_swing_light: 0.09, katana_swing_heavy: 0.095, katana_stab: 0.03, katana_cleave: 0.05, katana_tornado: 0.09, katana_wave: 0.08,
};

/**
 * The blade hidden inside what it went into (docs/proposals/katana-animation.md, section 2), on the slow moves only: metres
 * of blade in a body the flurry's last stab hit (`hit`), killed (`kill`), or in the floor under a cleave (`floor`); seconds it
 * takes to go in (`rise`); and the share of each move where the pull-out begins, the blade coming back out by the move's end
 * (`pull`). The stab's own deep thrust is STAB_SINK (stabSink.ts).
 */
export const SINK = { hit: 0.3, kill: 0.45, floor: 0.12, rise: 0.03, pull: { flurry: 0.9, cleave: 0.8 } } as const;

/**
 * Metres of blade hidden `t` seconds into a move that went in `depth` metres at `at`: in over SINK.rise, held, then out from
 * `pull` to `end`. 0 before it went in.
 */
export function sinkDepth(depth: number, at: number, t: number, pull: number, end: number): number {
  if (depth <= 0 || t < at) return 0;
  const going = Math.min(1, (t - at) / SINK.rise);
  const out = t <= pull ? 1 : end > pull ? Math.max(0, 1 - (t - pull) / (end - pull)) : 0;
  return depth * going * out;
}

/** `?blade=old`: the katana's reach before it was measured. A cone from the eye, and anything this close is in the arc. */
const OLD_POINT_BLANK = 1.7;
const OLD_BODY_RADIUS = 0.35;

/** The parts of the real enemy a weapon may read and nothing else: whether it is in a state to defend itself. */
interface Balance {
  stagger?: number;
  downed?: boolean;
  rising?: number;
  fallIn?: number;
  def?: { radius?: number };
}

/** Geometry of an active world-space sword crescent so fleshy hits can stain it bloody starting at the entry angle. */
export interface ActiveSlash {
  handle: number;
  center: THREE.Vector3;
  reach: THREE.Vector3;
  sweep: THREE.Vector3;
  start: THREE.Vector3;
  perp: THREE.Vector3;
  arc: number;
  radius: number;
}

/**
 * Normalized arc fraction (0..1) along crescent `s` where the blade enters a body struck at world `point`.
 * Shifts slightly back along the sweep (~0.18 m body half-width) so the pre-entry trail stays clean white
 * and turns bloody right as the edge cuts into flesh.
 */
export function computeSlashBloodAt(s: ActiveSlash, point: THREE.Vector3): number {
  const rx = point.x - s.center.x;
  const ry = point.y - s.center.y;
  const rz = point.z - s.center.z;
  let t: number;
  if (s.arc > Math.PI + 1e-4) {
    const u = rx * s.start.x + ry * s.start.y + rz * s.start.z;
    const v = rx * s.perp.x + ry * s.perp.y + rz * s.perp.z;
    let theta = Math.atan2(v, u);
    if (theta < 0) theta += Math.PI * 2;
    t = theta / Math.max(s.arc, 1e-4);
  } else {
    const u = Math.max(rx * s.reach.x + ry * s.reach.y + rz * s.reach.z, 0.15);
    const v = rx * s.sweep.x + ry * s.sweep.y + rz * s.sweep.z;
    const alpha = Math.atan2(v, u);
    t = (s.arc * 0.5 + alpha) / Math.max(s.arc, 1e-4);
  }
  const entryBias = 0.18 / Math.max(s.radius * s.arc, 0.5);
  return clamp(t - entryBias, 0, 0.82);
}

export class Melee {
  private id: MeleeId = 'sword';
  private def: MeleeDef = MELEE.sword;
  private state: State = 'idle';
  private fistParry = 0;
  private queuedPunch: SwordLoad | 'tap' | null = null;
  private timer = 0;
  private length = 0;
  private clock = 0;
  private lastAttackAt = -10;
  /** Index of the next swing in the chain. */
  private next = 0;
  /** Index of the next light stab in the katana's 3-hit stab chain (`KATANA.stabs`). */
  private stabNext = 0;
  private swing: MeleeSwing = MELEE.sword.chain[0]!;
  private swingIndex = 0;
  private fireBuffer = 0;
  private aimBuffer = 0;
  /** Katana LMB explicit tap vs heavy load tracking (never auto-chains light slashes on hold). */
  private fireHeld = false;
  private fireHoldTime = 0;
  private fireHoldBack = false;
  private fireHoldDir: SwordLoad = 'up';
  /** True when the current LMB hold was pressed while primed for an instant full heavy charge (post-parry or heavy rhythm window). */
  private fireHoldInstant = false;
  /** True while frame-0 anticipation load pose is previewing on the viewmodel before `HOLD_THRESHOLD` commits Heavy Load. */
  private fireHoldPreview = false;
  /** Katana explicit light tap buffered while a previous swing or Knee Flurry draw is finishing. */
  private bufferedTap: 'slash' | 'stab' | null = null;
  /** Active katana Heavy Load Stance direction & 0..1 charge ramp. */
  private loadDir: SwordLoad = 'up';
  private loadCharge = 0;
  private loadReadyCued = false;
  /** Seconds left after a perfect parry where the next click-and-hold grants an instant full heavy charge. */
  private parryChargeLeft = 0;
  /** Post-swing grace seconds right after a heavy swing ends where clicking & holding LMB still hits the rhythm window. */
  private heavyRhythmGrace = 0;
  /** Katana RMB quick-parry tap vs Guard + Instinct hold tracking. */
  private aimHeld = false;
  private aimHoldTime = 0;
  /** The katana's chain of inputs toward a combo move, and the special in progress. */
  private combo = '';
  private special: Special = null;
  /** The body a stab in a chain locked on to: the swing is aimed at him, wherever the crosshair is. */
  private aimAt: EnemyInstance | null = null;
  /** The flurry's stab last struck, 0 up. */
  private jab = 0;

  /** The flying slash in flight: where its leading edge is, its line, the way it lies across it, its plane, who it has cut. */
  private readonly wave = {
    on: false, claymore: false, travelled: 0, drawn: 0,
    pos: new THREE.Vector3(), dir: new THREE.Vector3(), across: new THREE.Vector3(), normal: new THREE.Vector3(),
    struck: [] as EnemyInstance[],
    /** Its first sound on a body has been told to the teammates (one a flight, as a swing's is). */
    told: false,
  };
  private readonly tip = new THREE.Vector3();

  /** A step or the katana's dash: who it pulls toward, for how long, how fast, and how close to their middle it stops. */
  private lungeTarget: EnemyInstance | null = null;
  private lungeLeft = 0;
  private lungeSpeed = 0;
  private lungeStop = 0;
  private lungeSeconds = 0;
  /** Speed along the pull the player keeps on arrival: the energy blade's long fast pull ends at a run, not past the body. */
  private lungeKeep = Infinity;
  /** Free forward lunge on fully charged directional heavies (`HEAVY_CHARGE_LUNGE`). */
  private heavyLungeLeft = 0;
  private heavyLungeSpeed = 0;
  private heavyLungeKeep = 0;
  private heavyLungeEntry = 0;
  private readonly heavyLungeDir = new THREE.Vector3();
  /** Seconds into the swing its blow lands, and whether it has. */
  private impactAt = 0;
  private landed = false;
  /** This swing stepped or dashed: it stays live for all of its length, so the body it carried the player to is struck. */
  private pulled = false;
  /** The blade has met something in this swing: the viewmodel was told once (Rig.contact). */
  private touched = false;
  /** The blade has cut flesh in this swing (used so a prior hard clip cannot suppress bloody trail feedback). */
  private touchedBlood = false;
  /** R after contact waits for the current swing to finish. Another combat input wins. */
  private flipQueued = false;
  /** Active world-space crescents spawned by the current swing so fleshy hits can stain them from the entry angle onward. */
  private readonly activeSlashes: readonly ActiveSlash[] = [
    { handle: 0, center: new THREE.Vector3(), reach: new THREE.Vector3(), sweep: new THREE.Vector3(), start: new THREE.Vector3(), perp: new THREE.Vector3(), arc: 0, radius: 0 },
    { handle: 0, center: new THREE.Vector3(), reach: new THREE.Vector3(), sweep: new THREE.Vector3(), start: new THREE.Vector3(), perp: new THREE.Vector3(), arc: 0, radius: 0 },
  ];
  private activeSlashCount = 0;
  /** The flurry's stab whose sound the teammates were last told (each stab's first contact is). */
  private toldJab = -1;
  /**
   * The blade inside a body or the floor in this move (SINK): how deep, since when, from when it comes out. A stab's runs by
   * STAB_SINK (`stab`), with the body it went into, the wound (`point`, and `offset` from the body's feet while it lives),
   * how it went in, and whether it has been pulled out yet.
   */
  private readonly sunk = {
    depth: 0, at: 0, pull: 0, stab: false, out: false, killed: false, vaporize: false,
    enemy: null as EnemyInstance | null, point: new THREE.Vector3(), offset: new THREE.Vector3(),
  };
  /** One thrust can pass through several targets. Keep each entry until the hands draw back. */
  private readonly stabWounds: {
    enemy: EnemyInstance | null; uid: number; bone: number; point: THREE.Vector3; into: THREE.Vector3;
  }[] = [];
  private woundCount = 0;
  private withdrawAt = Infinity;
  /** What the viewmodel was last told of it (Rig.setSink). */
  private sinkShown = 0;
  /**
   * The share of the move the hands are at on screen this frame (`share`): the viewmodel's own progress, drag after a contact
   * included, so the stab's blade goes in and comes out with the hands and not with the clock. Its last value and step.
   */
  private p = 0;
  private lastP = 0;
  private lastDt = 0;
  /** A stab's kill held on the blade until the pull-out (STAB_SINK.held), and which stab it is (a guest's late word). */
  private readonly hold: StabHold;
  private stabs = 0;
  /**
   * The flurry's blade in a man (FLURRY_SINK): it went into him (`stuck`), the stab whose short sink is drawn now (`jab`, -1
   * none) and how deep, the man or the body it holds, the wound (`point`, and `offset` from his feet while he lives) and how far
   * from the eye, whether it killed him, and whether the last stab has pulled it out. `heard`: the last stab's pull-out was heard.
   * `seen`: the crosshair's line met him, so the blade may be drawn sunk in him.
   */
  private readonly fl = {
    stuck: false, jab: -1, depth: 0, killed: false, vaporize: false, out: false, heard: false, seen: false, dist: 0,
    enemy: null as EnemyInstance | null, point: new THREE.Vector3(), offset: new THREE.Vector3(),
  };

  private readonly struck: EnemyInstance[] = [];
  private readonly struckHeld: unknown[] = [];
  private readonly struckCorpses: unknown[] = [];
  private readonly list: EnemyInstance[] = [];
  private hitCount = 0;
  private killCount = 0;
  private armorHitCount = 0;
  private slicesLeft = 0;
  private readonly corpseDmg: DamageInfo = {
    amount: 0, type: 'slash', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: 'sword',
  };

  /** Swing plane for the current attack, in world space. */
  private readonly planeNormal = new THREE.Vector3();
  private readonly sweepDir = new THREE.Vector3();
  private readonly frame: SwingFrame = { eye: new THREE.Vector3(), forward: new THREE.Vector3(), sweep: new THREE.Vector3() };
  private readonly shape: SwingShape = { reach: 0, arc: 0, width: 0, pointBlank: 0, thrust: false };
  private readonly body: BodyShape = { base: new THREE.Vector3(), height: 1.8, radius: 0.35 };
  private readonly contact = new THREE.Vector3();
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly vD = new THREE.Vector3();
  private readonly push = new THREE.Vector3();
  /** The flurry's aim at each stab's own place on him (FLURRY_SPREAD). */
  private readonly flA = new THREE.Vector3();
  private readonly flB = new THREE.Vector3();
  private readonly flC = new THREE.Vector3();
  private readonly flD = new THREE.Vector3();
  private readonly flE = new THREE.Vector3();
  private readonly flHit: CapsuleHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: -1, region: 'chest' };
  private readonly flPair: CapsuleHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: -1, region: 'chest' };
  private readonly flCorpse: CorpseHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: -1, region: 'chest' };
  private readonly flArmCorpse: CorpseHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: -1, region: 'chest' };
  private readonly neck = new THREE.Vector3();
  private readonly neckNormal = new THREE.Vector3();
  /** The energy blade's hum while it is out, and whether it is pitched up for a swing. */
  private hum: LoopHandle | null = null;
  private humUp = false;

  /** The swing's crescents, rings and streaks, drawn here and told to the other players in co-op (show.ts). */
  private readonly show: MeleeShow;
  /** Click-in-guard parry window & anti-mash cooldown state (parry.ts). */
  private readonly parry = new KatanaParry();
  /** What enemy blades have done to the guard (bladeGuard.ts). */
  private readonly edge = new BladeGuard();
  /** Seconds the arms are not his own: his blade was turned, or knocked aside. He may still raise a guard after a turned one. */
  private thrown = 0;
  /** Co-op: what each swing's `weapon:fired` adds for the other players' screens. */
  private readonly note: FireNote = {
    kind: 'swing', left: false, barrel: 0, rays: 0, cone: 0, seed: 0, alt: false, aimed: false, to: new THREE.Vector3(),
    swing: { sound: '', pitch: 1, heavy: false, energy: false },
  };

  /** Katana Iaido sheath state machine (sheathed / draw / dash-slash / drawn / flick / noto). */
  readonly sheath = new KatanaSheath();
  /** Knee Flurry controller attached by Weapons (single-player flying-knee katana follow-up). */
  kneeFlurry: KneeFlurry | null = null;
  private readonly cutPtScratch = new THREE.Vector3();
  private readonly sheathEvents: SheathEvent[] = [];
  private readonly iaidoView: KatanaIaidoView = {
    state: 'sheathed', timer: 0, energy: false, bloody: false, sheathFromFlick: false, bobTime: 0, bloodAmount: 0, boost: false,
  };
  private dashActive = false;
  private dashBoost = false;
  private dashLeft = 0;
  private dashElapsed = 0;
  private dashJetAccum = 0;
  private dashMidCrescentDone = false;
  private dashStartedThisFrame = false;
  private dashShiftAt = -Infinity;
  private readonly dashShiftPos = new THREE.Vector3();
  private readonly playerPrevPos = new THREE.Vector3();
  private hasPlayerPrevPos = false;
  private readonly dashPrev = new THREE.Vector3();
  private readonly dashDir = new THREE.Vector3();
  private readonly dashNormal = new THREE.Vector3();
  private readonly dashStruck = new Set<EnemyInstance>();
  private readonly dashCandidates: DashSlashCandidate<EnemyInstance>[] = [];
  /** Charge (0..1) of the currently executing katana directional heavy swing; 0 for all other attacks. */
  private heavyReleaseCharge = 0;
  /** True while `executeDrawSlashCut` is scanning hits so draw slashes layer the heavy slash accent. */
  private drawingSlash = false;
  /** Reusable directional slash crosshair state (zero per-frame heap allocations). */
  private readonly slashIndicator: KatanaSlashIndicator = {
    active: false, mode: 'slash', angleDeg: 0, tier: 'light', charge: 0, instantReady: false,
  };

  constructor(private readonly ctx: Ctx, private readonly combat: Combat, private readonly modifiers: WeaponModifiers) {
    this.show = new MeleeShow(ctx);
    this.hold = new StabHold(ctx);
  }

  private get flurryOn(): boolean {
    return this.id === 'sword' && this.kneeFlurry?.active === true;
  }

  /** Immediately equips the katana and fires its sheath draw slash for Knee Flurry (zero holster/draw delay). */
  startKneeFlurryDraw(): void {
    this.cancel();
    this.id = 'sword';
    this.def = MELEE.sword;
    this.next = 0;
    this.dashActive = false;
    this.dashBoost = false;
    this.dashLeft = 0;
    this.dashStruck.clear();
    const events = this.sheath.forceDrawSlash(this.sheathEvents);
    for (let i = 0; i < events.length; i++) this.handleSheathEvent(events[i]!);
    this.syncIaidoView();
  }

  /** The weapon whose swings these are. */
  get weapon(): MeleeId {
    return this.id;
  }

  /** True while a katana Dash Slash is underway. */
  get dashSlashing(): boolean {
    return this.dashActive || (this.katana && this.sheath.state === 'dashSlashing');
  }

  /** True while holding a katana directional Heavy Load Stance. */
  get loading(): boolean {
    return this.state === 'load';
  }

  /** True while previewing frame-0 load anticipation before `HOLD_THRESHOLD` commits Heavy Load. */
  get holdingLoadPreview(): boolean {
    return this.fireHoldPreview;
  }

  /** True when the katana is drawn out of its sheath (or holding another melee weapon). */
  get isKatanaDrawn(): boolean {
    return !this.katana || this.sheath.isDrawn;
  }

  /** True while executing any of the five directional heavy attacks (`heavyUp`/`Overhead`/`Left`/`Right`/`Thrust`). */
  private get isHeavySwing(): boolean {
    return this.state === 'swing' && (this.special === 'heavy' || this.swing.move === 'heavyThrust');
  }

  /** True while a perfect parry has primed the next click-and-hold heavy for instant full charge. */
  get parryChargeReady(): boolean {
    return this.isBladeReady && this.parryChargeLeft > 0;
  }

  /** True while inside the end-of-heavy rhythm window (late heavy swing or post-swing grace) where clicking & holding grants instant full charge. */
  get heavyRhythmReady(): boolean {
    return this.isBladeReady && (this.heavyRhythmGrace > 0 || (this.isHeavySwing && this.p >= HEAVY_RHYTHM_START));
  }

  /** Directional slash/thrust indicator for the crosshair while loading or swinging the drawn katana or Claymore. */
  get slashAim(): KatanaSlashIndicator {
    const ind = this.slashIndicator;
    if (!this.isBladeReady) {
      ind.active = false;
      ind.charge = 0;
      ind.instantReady = false;
      return ind;
    }
    const instantReady = this.state !== 'load' && (
      this.parryChargeLeft > 0
      || this.heavyRhythmGrace > 0
      || (this.isHeavySwing && this.p >= HEAVY_RHYTHM_START)
      || (this.fireHeld && this.fireHoldInstant)
    );
    ind.instantReady = instantReady;
    if (this.state === 'load' || (this.state === 'idle' && this.fireHoldPreview)) {
      const dir = this.state === 'load' ? this.loadDir : this.fireHoldDir;
      const charge = this.state === 'load' ? this.loadCharge : 0;
      ind.active = true;
      ind.charge = charge;
      ind.tier = charge >= 0.85 ? 'charged' : 'heavy';
      switch (dir) {
        case 'left': ind.mode = 'slash'; ind.angleDeg = 0; break;
        case 'right': ind.mode = 'slash'; ind.angleDeg = 180; break;
        case 'overhead': ind.mode = 'slash'; ind.angleDeg = 90; break;
        case 'up': ind.mode = 'slash'; ind.angleDeg = -90; break;
        case 'thrust': ind.mode = 'thrust'; ind.angleDeg = 0; break;
      }
      return ind;
    }
    if (this.state === 'swing') {
      ind.active = true;
      ind.charge = 0;
      ind.tier = (this.special === 'heavy' || this.swing.move === 'heavyThrust')
        ? (this.heavyReleaseCharge >= 0.85 ? 'charged' : 'heavy')
        : (this.special === 'cleave' || this.special === 'tornado' || this.special === 'wave')
          ? 'heavy'
          : 'light';
      if (this.swing.thrust) {
        ind.mode = 'thrust';
        ind.angleDeg = 0;
      } else {
        ind.mode = 'slash';
        const sy = this.swing.sweep[1] === 0 ? 0 : -this.swing.sweep[1];
        ind.angleDeg = Math.atan2(sy, this.swing.sweep[0]) * (180 / Math.PI);
      }
      return ind;
    }
    ind.active = false;
    ind.charge = 0;
    return ind;
  }

  /** Called when switching onto the katana: starts sheathed at the left hip. */
  onKatanaEquipped(): void {
    this.id = 'sword';
    this.def = MELEE.sword;
    this.next = 0;
    this.dashActive = false;
    this.dashBoost = false;
    this.dashLeft = 0;
    this.dashElapsed = 0;
    this.dashStartedThisFrame = false;
    this.dashShiftAt = -Infinity;
    this.hasPlayerPrevPos = false;
    this.dashStruck.clear();
    this.sheath.onEquip();
    if (!this.energy && (this.ctx.viewmodel.weaponBlood?.('sword') ?? 0) > 0.08) {
      this.sheath.bloody = true;
    }
    this.syncIaidoView();
  }

  /** Called when switching away from the katana: releases Iaido viewmodel ownership. */
  onKatanaUnequipped(): void {
    this.dashActive = false;
    this.dashBoost = false;
    this.dashLeft = 0;
    this.dashElapsed = 0;
    this.dashStartedThisFrame = false;
    this.dashShiftAt = -Infinity;
    this.hasPlayerPrevPos = false;
    this.dashStruck.clear();
    this.ctx.viewmodel.setKatanaIaido?.(null);
  }

  /** Takes up a weapon of key 5. Anything else is ignored, so a caller can pass whatever was drawn. */
  equip(id: WeaponId): void {
    if (!isMelee(id) || id === this.id) return;
    this.cancel();
    if (this.id === 'sword') this.onKatanaUnequipped();
    this.id = id;
    this.def = MELEE[id];
    this.next = 0;
    if (id === 'sword') this.onKatanaEquipped();
  }

  /** The cleave has been swung and not landed. Switching now would drop it. */
  get committed(): boolean {
    return this.state === 'swing' && this.special === 'cleave' && !this.landed;
  }

  get step(): number {
    return this.clock - this.lastAttackAt > this.comboWindow ? 0 : this.next;
  }

  /** The katana with the energy blade fitted (ENERGY). */
  get energy(): boolean {
    return this.id === 'sword' && this.ctx.weapons?.fitted?.has('swordEnergy') === true;
  }

  /** The energy blade's swings take 1/ENERGY.speed of the time, so its chain window shrinks with them. */
  private get comboWindow(): number {
    return this.def.comboWindow / (this.energy ? ENERGY.speed : 1);
  }

  /** Player damage for a blow: the damage modifier times Frenzy's melee bonus, under the 6x cap. */
  private meleeMult(): number {
    return extraDamage(this.modifiers.damage, this.modifiers.meleeDamage ?? 1);
  }

  /** Swing time shrinks with fire rate, but only by the square root: Berserk's 3x would blur the animation. */
  private seconds(base: number): number {
    return base / Math.sqrt(Math.max(this.modifiers.fireRate, 0.1)) / Math.max(this.modifiers.meleeSpeed ?? 1, 0.1) / (this.energy ? ENERGY.speed : 1);
  }

  cancel(): void {
    this.flipQueued = false;
    this.fistParry = 0;
    this.queuedPunch = null;
    if (this.state === 'load') {
      this.ctx.viewmodel.load?.(null);
      this.ctx.viewmodel.setCharge(0);
    } else if (this.state === 'guard') {
      this.ctx.viewmodel.setCharge(0);
    }
    this.clearFireHold(true);
    this.parry.dropGuard();
    this.hold.drop();
    this.unsink();
    this.state = 'idle';
    this.timer = 0;
    this.fireBuffer = this.aimBuffer = 0;
    this.next = 0;
    this.stabNext = 0;
    this.bufferedTap = null;
    this.loadCharge = 0;
    this.loadReadyCued = false;
    this.parryChargeLeft = 0;
    this.heavyRhythmGrace = 0;
    this.heavyReleaseCharge = 0;
    this.aimHeld = false;
    this.aimHoldTime = 0;
    this.combo = '';
    this.special = null;
    this.lungeTarget = null;
    this.heavyLungeLeft = 0;
    this.aimAt = null;
    this.dashActive = false;
    this.dashBoost = false;
    this.dashLeft = 0;
    this.dashElapsed = 0;
    this.dashStartedThisFrame = false;
    this.dashShiftAt = -Infinity;
    this.hasPlayerPrevPos = false;
    this.dashStruck.clear();
    // Settle transient Iaido transitions without re-sheathing a drawn blade (so execution chaining stays drawn).
    if (this.sheath.state === 'drawing' || this.sheath.state === 'dashSlashing' || this.sheath.state === 'flicking') {
      this.sheath.state = 'drawn';
      this.sheath.timer = 0;
      this.sheath.dashIsBoost = false;
    } else if (this.sheath.state === 'sheathing') {
      this.sheath.state = 'sheathed';
      this.sheath.timer = 0.2;
    }
    this.ctx.viewmodel.setKatanaIaido?.(null);
  }

  reset(): void {
    this.cancel();
    this.heavyReleaseCharge = 0;
    this.sheath.reset();
    this.parry.reset();
    this.edge.reset();
    this.thrown = 0;
    this.hum?.stop(0.1);
    this.hum = null;
    this.wave.on = false;
    this.clock = 0;
    this.lastAttackAt = -10;
  }

  /** Runs every frame for the clock and the pull, whether or not a blade is out. */
  tick(dt: number): void {
    this.clock += dt;
    if (this.fistParry > 0) this.fistParry = Math.max(0, this.fistParry - dt);
    const holdingAim = this.greatBlade && this.aimHeld && this.ctx.input.isDown('aim');
    this.parry.update(dt, holdingAim);
    this.edge.tick(dt);
    if (this.thrown > 0) this.thrown = Math.max(0, this.thrown - dt);
    if (this.parryChargeLeft > 0) this.parryChargeLeft = Math.max(0, this.parryChargeLeft - dt);
    if (this.heavyRhythmGrace > 0) this.heavyRhythmGrace = Math.max(0, this.heavyRhythmGrace - dt);
    this.holdLunge(dt);
    this.tickHeavyLunge(dt);
    this.tickHold(dt);
    if (this.wave.on) this.flyWave(dt);
    this.humTick();
  }

  /** The energy blade hums while it is in hand and drawn, a little higher through a swing or heavy load. */
  private humTick(): void {
    const H = ENERGY.hum;
    const out = this.energy && this.ctx.weapons.current === 'sword' && this.sheath.state !== 'sheathed';
    if (!out) {
      if (this.hum) this.hum.stop(0.15);
      this.hum = null;
      return;
    }
    if (!this.hum?.alive) {
      this.hum = this.ctx.audio.startLoop?.(H.id, { volume: H.volume, pitch: H.rest, fadeIn: 0.25 }) ?? null;
      this.humUp = false;
    }
    const up = this.state === 'swing' || this.state === 'load' || this.dashActive;
    if (up === this.humUp || !this.hum) return;
    this.humUp = up;
    this.hum.setPitch(up ? H.swing : H.rest, up ? 0.04 : 0.25);
  }

  /** The swing still cuts: inside its live share, or for as long as a step or a dash is carrying the player in. */
  private live(): boolean {
    if (this.timer < this.impactAt) return false;
    const t = this.timer - this.impactAt;
    return t < this.length * this.def.liveFraction || this.lungeTarget !== null || (this.pulled && (this.timer < this.length || this.hitCount === 0));
  }

  /** Fists cover immediately. The katana and Claymore raise guard after GUARD_HOLD_THRESHOLD. */
  get guarding(): boolean {
    return this.state === 'guard' && (this.id === 'fists' || this.isBladeReady);
  }

  /** A parry window is open: either quick-tap RMB parry or click-in-guard LMB parry. */
  get parrying(): boolean {
    return this.id === 'fists' ? this.fistParry > 0 : this.isBladeReady && this.parry.active;
  }

  /** Returns true on the first shot parried by the current click so parry feel/sound fire once per click. */
  consumeParryFeedback(): boolean {
    const first = this.parry.consumeFeedback();
    if (this.greatBlade) this.parryChargeLeft = PARRY_INSTANT_CHARGE_SECONDS;
    return first;
  }

  /** Left click while guarding: runs lookahead parry -> Instinct execution -> open parry window. */
  private tryParryClick(): boolean {
    this.edge.press();
    return this.parry.tryClick(this.ctx, this.combat, this.energy);
  }

  /** Fresh RMB press outside guard: opens quick-parry window and snaps into CHECK immediately when lookahead finds no hit. */
  private startQuickParry(): void {
    if (this.edge.broken > 0) return;
    this.heavyRhythmGrace = 0;
    const opened = this.parry.tryQuickParry(this.ctx, this.combat, this.energy);
    if (opened && this.parry.parriedCount === 0) {
      this.ctx.viewmodel.swing('parryWhiff', PARRY_WHIFF_SECONDS, 0);
    }
  }

  /** The blow lands at `impact` into the swing (the frame of the click for most), and cuts for as long as it is live. */
  private landSwing(): void {
    if (this.timer < this.impactAt) return;
    const first = !this.landed;
    this.landed = true;
    if (first) {
      if (this.ctx.pvp?.active) {
        const move = this.swing.move;
        const heavy = move.startsWith('heavy') || move === 'cleave' || move === 'spin';
        this.ctx.events.emit('melee:contact', { weapon: this.id, kind: heavy ? 'heavy' : 'light' });
      }
      // A punch carries its release lean through air. Save the jolt for actual contact.
      if (this.id !== 'fists') this.swingKick();
      this.landFx();
    }
    // The flurry strikes once a stab, at each stab (jabs), not for as long as it is live.
    if (this.special === 'flurry' ? first : this.live()) this.swingScan();
    if (first) {
      if (this.swing.thrust && (this.greatBlade || this.id === 'knife')) this.thrustFx();
      this.wallHit();
    }
    // The cleave that cut nobody met the floor (cleaveFx): through a man, it met him first.
    if (first && this.special === 'cleave' && this.sunk.depth > 0) this.meet('hard');
  }

  private get katana(): boolean {
    return this.id === 'sword';
  }

  private get claymore(): boolean {
    return this.id === 'greatsword';
  }

  private get greatBlade(): boolean {
    return this.id === 'sword' || this.id === 'greatsword';
  }

  private get isBladeReady(): boolean {
    return this.claymore || (this.katana && this.isKatanaDrawn);
  }

  private get kit() {
    return this.claymore ? CLAYMORE : KATANA;
  }

  update(dt: number): void {
    const input = this.ctx.input;
    // Against another sword the press itself is the parry, whatever these hands are in the middle of (bladeGuard.ts).
    if (input.pressed('aim') && (this.greatBlade || this.id === 'fists')) this.edge.press();
    // Arms still ringing off another blade: no swing yet. A press is kept for when they are his again.
    if (this.thrown > 0 && this.state !== 'guard') {
      if (input.pressed('fire')) this.lateFire = true;
      if (this.edge.broken > 0 || !input.pressed('aim')) return;
    }
    const firePressed = input.pressed('fire') || (this.lateFire && input.isDown('fire'));
    this.lateFire = false;
    const aimPressed = input.pressed('aim');

    if (this.id === 'fists') return this.updateFists(dt, firePressed, aimPressed);
    if (this.greatBlade) {
      this.updateKatana(dt, firePressed, aimPressed);
      if (this.claymore) {
        const vm = this.ctx.viewmodel;
        if (firePressed || aimPressed || this.fireHeld || this.aimHeld || this.bufferedTap || this.parrying
            || this.state === 'guard' || this.state === 'load') {
          this.flipQueued = false;
        } else if (input.pressed('reload') && (this.state === 'idle' || this.landed)) {
          this.flipQueued = true;
        }
        // Never enter the attack state, consume a combo, or change any combat timers.
        if (this.flipQueued && this.state === 'idle') {
          this.flipQueued = false;
          if (vm.a?.swing !== 'claymoreFlip' && vm.a?.swing !== 'groundSlam') {
            vm.swing('claymoreFlip', CLAYMORE_FLIP.seconds);
          }
        }
      }
      return;
    }

    // Non-katana melee weapons (knife, crowbar, shovel, baton): keep existing behavior completely untouched.
    // A press during a swing is held until the swing ends: a queued attack never expires, as in the first game. Outside
    // a swing it has a short life, so a stray click does not fire a second later.
    const decay = this.state === 'swing' ? 0 : dt;
    this.fireBuffer = firePressed ? SWORD.buffer : Math.max(0, this.fireBuffer - decay);
    this.aimBuffer = aimPressed ? SWORD.buffer : Math.max(0, this.aimBuffer - decay);
    const fireDown = input.isDown('fire');
    const aimDown = input.isDown('aim');
    const heavy = this.def.heavy;

    switch (this.state) {
      case 'idle':
        if (this.fireBuffer > 0) this.startLight();
        else if (heavy && (this.aimBuffer > 0 || aimDown)) this.startHeavy(heavy);
        else if (fireDown) this.startLight();
        break;

      case 'swing':
        this.timer += dt;
        this.p = this.share(dt);
        this.landSwing();
        this.driveSink();
        if (this.timer >= this.length) {
          this.withdrawSprays();
          this.special = null;
          this.hold.drop();
          this.unsink();
          if (this.fireBuffer > 0 || fireDown) this.startLight();
          else if (heavy && (this.aimBuffer > 0 || aimDown)) this.startHeavy(heavy);
          else this.state = 'idle';
        }
        break;

      default:
        this.state = 'idle';
        break;
    }
  }

  /** A tap always jabs. Hold direction is sampled on the press, even when buffering through recovery. */
  private updateFists(dt: number, firePressed: boolean, aimPressed: boolean): void {
    const { input, viewmodel } = this.ctx;
    const guarding = input.isDown('aim');
    const down = input.isDown('fire');
    if (this.state === 'swing') {
      this.timer += dt;
      this.landSwing();
      if (this.timer >= this.length) {
        this.finishSwingState();
        this.state = 'idle';
      }
    }

    if (this.state === 'guard' && !guarding) {
      viewmodel.setCharge(0);
      viewmodel.swing('parryWhiff', 0.12);
      this.state = 'idle';
    }
    if ((aimPressed || guarding) && (this.state !== 'swing' || this.landed)) {
      if (this.state !== 'guard') {
        this.clearFireHold();
        this.queuedPunch = null;
        this.beginAttack('guard', 0);
        viewmodel.swing('windup', 0.14);
        viewmodel.setCharge(1);
        this.ctx.audio.play('gear_rustle', { volume: 0.55 });
      }
      if (aimPressed || firePressed) this.fistParry = KATANA_PARRY.parryWindow;
      if (firePressed) this.edge.press();
      return;
    }

    if (firePressed) {
      this.fireHeld = true;
      this.fireHoldTime = 0;
      this.fireHoldDir = this.readLoadDir();
    }
    if (this.fireHeld) {
      if (down) {
        this.fireHoldTime += dt;
        if (this.state === 'idle') {
          if (!this.fireHoldPreview && this.fireHoldTime >= 0.05) {
            this.fireHoldPreview = true;
            viewmodel.load?.(this.fireHoldDir);
          }
          if (this.fireHoldTime >= HOLD_THRESHOLD) this.state = 'load';
        }
      } else {
        this.queuedPunch = this.fireHoldTime >= HOLD_THRESHOLD ? this.fireHoldDir : 'tap';
        this.clearFireHold();
      }
    }
    if (this.queuedPunch && this.state !== 'swing') {
      const blow = this.queuedPunch;
      this.queuedPunch = null;
      this.fistParry = 0;
      if (blow === 'tap') this.startLight();
      else this.startHeavy(PUNCHES[blow]);
    }
  }

  get guardState(): { readonly strain: number; readonly broken: number } {
    this.told.strain = this.edge.strain / GUARD.most;
    this.told.broken = this.edge.broken;
    return this.told;
  }

  private readonly told = { strain: 0, broken: 0 };
  private lateFire = false;

  /** Another sword landing on this one now is turned. */
  get turning(): boolean {
    return this.edge.turning;
  }

  /** ...and a press a moment late still would (bladeGuard.ts). */
  get composed(): boolean {
    return this.edge.composed;
  }

  /**
   * Another sword on this one (docs/notes/duelists.md). The guard and the parry are the ones bullets meet; what is new is the
   * weight: each blow held strains the guard, and a guard with no more in it is knocked aside.
   */
  meetBlow(from: THREE.Vector3, blow: Blow): BlowMet | null {
    const c = this.ctx;
    const fists = this.id === 'fists';
    if (!fists && !this.greatBlade) return null;
    // A fresh press turns it even with the sword still in the sheath: it comes out into his.
    const parrying = this.edge.turning;
    if (!parrying && !fists && !this.isBladeReady) return null;
    if (this.edge.broken > 0 || (this.state !== 'guard' && !parrying)) return null;
    // Bare arms turn a blade by the flat of it, at the right moment, or not at all.
    if (fists && !parrying) return null;
    const incoming = this.vA.subVectors(c.player.position, from).setY(0);
    if (incoming.lengthSq() < 1e-6) incoming.copy(c.player.forward).setY(0).negate();
    incoming.normalize();
    const flat = this.vB.copy(c.player.forward).setY(0).normalize();
    if (-incoming.dot(flat) < BLOW_CONE) return null;
    const met = this.edge.take(blow, parrying, this.claymore ? 0.7 : 1);
    const at = this.vC.copy(c.player.eye).addScaledVector(c.player.forward, 0.6);
    if (met === 'parry') {
      if (fists) {
        this.fistParry = 0;
        c.audio.play('fist_crack', { pitch: 1.34 });
      } else this.readyToTurn();
      this.combat.bladeTurned(at, incoming, this.vD);
      c.hud.callout?.('PARRY', 'gold');
      this.combat.feel.stop(BLOW_STOP.parry, true);
      this.combat.feel.shake(0.08);
      c.camera.kick(0.035, 0, 0);
      c.camera.fovPunch?.(7, 0.26);
      return met;
    }
    this.combat.bladeHeld(at, incoming, this.vD);
    if (met === 'block') c.hud.callout?.('BLOCKED');
    const weight = Math.min(1, blow.guard / 60);
    c.player.push(this.vD.copy(incoming).multiplyScalar(blow.guard * GUARD.shove).setY(0));
    c.camera.kick(0.02 + 0.05 * weight, (Math.random() - 0.5) * 0.05 * weight, 0);
    this.combat.feel.shake(0.03 + 0.07 * weight);
    c.audio.play('claymore_hit_armor', { volume: 0.55 + 0.4 * weight, pitch: 1.15 - 0.3 * weight, pitchJitter: 0.05 });
    if (met === 'broken') {
      this.finishSwingState();
      this.parry.dropGuard();
      this.clearFireHold(true);
      this.aimHeld = false;
      this.aimHoldTime = 0;
      this.bufferedTap = null;
      this.state = 'idle';
      this.thrown = 0.5;
      c.viewmodel.setCharge(0);
      c.viewmodel.swing('parryWhiff', 0.45);
      c.camera.kick(0.09, 0.05, 0.06);
      c.hud.callout?.('GUARD BROKEN', 'bad');
      c.audio.play('claymore_hit_wall', { volume: 0.9, pitch: 1.2 });
      this.combat.feel.stop(BLOW_STOP.broken, true);
    }
    return met;
  }

  /** Whatever the sword was doing, it is out, up and free for the answer: a draw, a swing or a loaded stance ends in the parry. */
  private readyToTurn(): void {
    const c = this.ctx;
    this.consumeParryFeedback();
    if (this.katana && !this.sheath.isDrawn) {
      this.sheath.state = 'drawn';
      this.sheath.timer = this.sheath.idleCleanTime = 0;
      this.dashActive = false;
      this.syncIaidoView();
    }
    this.thrown = 0;
    if (this.state !== 'swing' && this.state !== 'load') return;
    this.finishSwingState();
    this.clearFireHold(true);
    this.bufferedTap = null;
    this.state = 'idle';
    c.viewmodel.load?.(null);
    c.viewmodel.setCharge(0);
  }

  /** His swing was met: held on another blade, or beaten off it, which leaves him open for what comes back. */
  thrownOff(how: 'block' | 'parry'): void {
    const c = this.ctx;
    const hard = how === 'parry';
    this.thrown = hard ? 0.36 : 0.1;
    this.combat.feel.stop(hard ? 0.06 : 0.03, true);
    this.combat.feel.shake(hard ? 0.09 : 0.035);
    c.camera.kick(hard ? 0.05 : 0.018, hard ? -0.05 : 0, hard ? 0.04 : 0);
    if (!hard) return;
    this.finishSwingState();
    this.clearFireHold(true);
    this.bufferedTap = null;
    this.state = 'idle';
    c.viewmodel.setCharge(0);
    c.viewmodel.swing('parryWhiff', 0.3);
    c.hud.callout?.('TURNED ASIDE', 'bad');
  }

  /** Melee damage only. Never open the blades' projectile lookahead or bullet guard. */
  blockPunch(from: THREE.Vector3): boolean {
    if (this.id !== 'fists' || (!this.guarding && !this.parrying)) return false;
    const { player, enemies, viewmodel, audio, hud } = this.ctx;
    if (!guardCovers(this.vA.subVectors(player.position, from).normalize(), player.forward, false)) return false;
    const perfect = this.parrying;
    this.fistParry = 0;
    viewmodel.swing('block', 0.16);
    audio.play('fist_crack', { pitch: perfect ? 1.34 : 0.81, volume: perfect ? 1 : 0.8 });
    this.combat.feel.stop(perfect ? 0.06 : 0.018, true);
    if (perfect) {
      hud.callout?.('PARRY');
      // Enemy melee supplies the attacker's feet. Never stun an unrelated target on the far side of the player.
      const n = enemies.query(from, 1.5, this.list);
      let attacker: EnemyInstance | undefined;
      let best = 0.65 ** 2;
      for (let i = 0; i < n; i++) {
        const e = this.list[i]!;
        const dist = e.position.distanceToSquared(from);
        if (e.alive && !e.machine && !e.isBoss && dist < best) {
          best = dist;
          attacker = e;
        }
      }
      if (attacker) enemies.afflict(attacker, 'daze', 0.65);
    }
    return true;
  }

  /**
   * Katana combat input & state machine:
   * - Explicit-tap LMB (< HOLD_THRESHOLD): 3-hit light slash chain (neutral/W/A/D) or 3-hit light stab chain (S held).
   *   Holding LMB NEVER auto-chains light slashes.
   * - Held LMB (>= HOLD_THRESHOLD): enters directional Heavy Load Stance (direction locked at press/charge start, charge 0..1),
   *   releasing into heavyUp / heavyOverhead / heavyLeft / heavyRight / heavyThrust.
   * - Quick-tap RMB (< GUARD_HOLD_THRESHOLD): zero-lag quick perfect parry (no Instinct, no passive guard, immediate `parryWhiff` check pose when lookahead finds no hit).
   * - Held RMB (>= GUARD_HOLD_THRESHOLD): Guard + Instinct mode (ordinary block + ricochet, LMB click-in-guard parry / Instinct).
   */
  private updateKatana(dt: number, firePressed: boolean, aimPressed: boolean): void {
    const input = this.ctx.input;
    const aimDown = input.isDown('aim');
    if (this.katana) {
      const dashPressed = input.pressed('dash');
      if (dashPressed && (this.sheath.state === 'sheathed' || this.sheath.state === 'sheathing' || this.sheath.state === 'drawing')) {
        this.dashShiftAt = this.clock;
        // Player.update() already stepped a normal dash frame on this tick; anchor at last frame's position when close.
        if (this.hasPlayerPrevPos && this.playerPrevPos.distanceToSquared(this.ctx.player.position) <= 4) {
          this.dashShiftPos.copy(this.playerPrevPos);
        } else {
          this.dashShiftPos.copy(this.ctx.player.position);
        }
      }
      if (this.sheath.state !== 'flicking' && !this.energy && (this.ctx.viewmodel.weaponBlood?.('sword') ?? 0) > 0.08) {
        this.sheath.bloody = true;
      }
      this.dashStartedThisFrame = false;
      const events = this.sheath.step(
        {
          dt,
          clickPressed: firePressed || aimPressed,
          dashPressed,
          reloadPressed: input.pressed('reload'),
          busy: this.state !== 'idle' || this.fireHeld || this.aimHeld,
          energy: this.energy,
          committed: this.committed,
          boost: this.ctx.player.jumpJet === true,
        },
        this.sheathEvents,
      );
      for (let i = 0; i < events.length; i++) {
        this.handleSheathEvent(events[i]!);
      }
      if (this.dashActive && !this.dashStartedThisFrame) this.tickDashSlash(dt);
      this.playerPrevPos.copy(this.ctx.player.position);
      this.hasPlayerPrevPos = true;
      this.syncIaidoView();
      if (this.sheath.ownsViewmodel) {
        if (this.state === 'load') this.cancelLoad();
        this.clearFireHold(true);
        if (this.flurryOn && firePressed) this.bufferedTap = 'slash';
        // Track RMB held continuously across a draw so holding RMB from sheathed raises guard cleanly once drawn.
        if (aimDown) {
          this.aimHeld = true;
          this.aimHoldTime += dt;
        } else {
          this.aimHeld = false;
          this.aimHoldTime = 0;
        }
        return;
      }
    }

    const fireDown = input.isDown('fire');
    const backDown = input.isDown('back');

    switch (this.state) {
      case 'idle':
        if (this.bufferedTap !== null) {
          const tap = this.bufferedTap;
          this.bufferedTap = null;
          if (tap === 'stab') this.startLightStab();
          else this.startLight();
          break;
        }
        // RMB: quick-tap perfect parry (zero lag, immediate CHECK pose) vs held Guard + Instinct (never stabs).
        if (aimPressed) {
          this.clearFireHold(true);
          this.startQuickParry();
          this.aimHeld = aimDown;
          this.aimHoldTime = 0;
          break;
        }
        if (aimDown) {
          if (!this.aimHeld) {
            this.aimHeld = true;
            this.aimHoldTime = 0;
          } else {
            this.aimHoldTime += dt;
          }
          if (this.aimHoldTime >= GUARD_HOLD_THRESHOLD) {
            this.aimHeld = false;
            this.aimHoldTime = 0;
            this.clearFireHold(true);
            this.startGuard();
            break;
          }
        } else {
          this.aimHeld = false;
          this.aimHoldTime = 0;
        }

        // LMB: explicit tap (< HOLD_THRESHOLD) vs Heavy Load Stance (>= HOLD_THRESHOLD). Never auto-chains on hold.
        if (firePressed) {
          if (!fireDown) {
            // Single-frame synthetic tap (pressed && !isDown).
            this.clearFireHold(false);
            if (backDown) this.startLightStab();
            else this.startLight();
          } else {
            this.fireHeld = true;
            this.fireHoldTime = 0;
            this.fireHoldBack = backDown;
            this.fireHoldDir = this.readLoadDir();
            this.fireHoldInstant = this.parryChargeLeft > 0 || this.heavyRhythmGrace > 0;
            this.heavyRhythmGrace = 0;
            // Frame-0 anticipation: start moving the blade immediately without committing Heavy Load or charge yet.
            this.fireHoldPreview = true;
            this.ctx.viewmodel.load?.(this.fireHoldDir);
          }
        } else if (this.fireHeld) {
          if (!fireDown) {
            const useStab = backDown || (this.fireHoldTime <= 0.04 && this.fireHoldBack);
            this.clearFireHold(false);
            if (useStab) this.startLightStab();
            else this.startLight();
          } else {
            this.fireHoldTime += dt;
            if (this.fireHoldTime >= HOLD_THRESHOLD) {
              const dir = this.fireHoldDir;
              const previewed = this.fireHoldPreview;
              const instant = this.fireHoldInstant;
              this.clearFireHold(false);
              this.startLoad(dir, previewed, instant);
            }
          }
        }
        break;

      case 'load':
        if (!this.ctx.player.alive) {
          this.cancelLoad();
          break;
        }
        // RMB cancels Heavy Load cleanly and opens quick-parry / starts guard hold.
        if (aimPressed) {
          this.cancelLoad();
          this.startQuickParry();
          this.aimHeld = aimDown;
          this.aimHoldTime = 0;
          break;
        }
        if (!fireDown) {
          this.releaseHeavy(this.loadDir, this.loadCharge);
          break;
        }
        this.timer += dt;
        {
          const chargeSecs = this.claymore ? CLAYMORE.chargeSeconds : HEAVY_CHARGE_SECONDS;
          const rate = (this.energy ? ENERGY.speed : 1) / chargeSecs;
          this.loadCharge = Math.min(1, this.loadCharge + dt * rate);
          if (!this.loadReadyCued && this.loadCharge >= 1) {
            this.loadReadyCued = true;
            this.ctx.audio.play('katana_heavy_ready', { pitchJitter: 0.02 });
          }
          this.ctx.viewmodel.setCharge(this.loadCharge);
        }
        break;

      case 'swing':
        // Buffer explicit taps pressed during a swing; never auto-chain a held button.
        if (firePressed) {
          if (!fireDown) {
            this.bufferedTap = backDown ? 'stab' : 'slash';
          } else {
            const nextP = this.length > 0 ? Math.min(1, (this.timer + dt) / this.length) : 1;
            const rhythmNow = this.isHeavySwing && Math.max(this.p, nextP) >= HEAVY_RHYTHM_START;
            this.fireHeld = true;
            this.fireHoldTime = 0;
            this.fireHoldBack = backDown;
            this.fireHoldDir = this.readLoadDir();
            this.fireHoldInstant = rhythmNow || this.parryChargeLeft > 0;
            this.fireHoldPreview = false;
          }
        } else if (this.fireHeld) {
          if (!fireDown) {
            if (this.fireHoldTime < HOLD_THRESHOLD) {
              const useStab = backDown || (this.fireHoldTime <= 0.04 && this.fireHoldBack);
              this.bufferedTap = useStab ? 'stab' : 'slash';
            }
            this.clearFireHold(false);
          } else {
            this.fireHoldTime += dt;
          }
        }
        if (aimPressed || (aimDown && !this.aimHeld)) {
          this.aimHeld = aimDown;
          this.aimHoldTime = 0;
        } else if (aimDown) {
          this.aimHoldTime += dt;
        } else {
          this.aimHeld = false;
          this.aimHoldTime = 0;
        }

        this.timer += dt;
        this.p = this.share(dt);
        if (this.special === 'flurry') this.jabs();
        this.landSwing();
        this.driveSink();

        if (this.timer < this.length || (this.lungeTarget !== null && this.hitCount === 0)) {
          // Two-handed blade post-hit recovery cancels: never early-cancel flurry, and never skip a buried stab's pull-out read.
          const buriedStab = this.sunk.stab && !this.sunk.out;
          const recoveryOk = this.greatBlade && this.landed && this.special !== 'flurry' && !buriedStab && this.timer < this.length;
          if (recoveryOk) {
            const parryAt = Math.max((this.swing.impact ?? 0) + 0.14, KATANA_PARRY_CANCEL);
            if (this.p >= parryAt) {
              if (aimPressed) {
                this.finishSwingState();
                this.bufferedTap = null;
                this.clearFireHold(true);
                this.state = 'idle';
                this.aimHeld = aimDown;
                this.aimHoldTime = 0;
                this.startQuickParry();
                break;
              }
              if (this.aimHeld && aimDown) {
                this.finishSwingState();
                this.bufferedTap = null;
                this.clearFireHold(true);
                if (this.aimHoldTime >= GUARD_HOLD_THRESHOLD) {
                  this.aimHeld = false;
                  this.aimHoldTime = 0;
                  this.startGuard();
                } else {
                  this.state = 'idle';
                  this.startQuickParry();
                }
                break;
              }
            }
            const chainAt = this.special === 'heavy' || this.swing.move === 'heavyThrust'
              ? KATANA_HEAVY_CANCEL
              : this.special === 'cleave' || this.special === 'tornado' || this.special === 'wave'
                ? KATANA_SPECIAL_CANCEL
                : KATANA_CHAIN_CANCEL;
            if (this.p >= chainAt) {
              if (this.bufferedTap !== null) {
                this.finishSwingState();
                const tap = this.bufferedTap;
                this.bufferedTap = null;
                if (tap === 'stab') this.startLightStab();
                else this.startLight();
                break;
              }
              if (this.fireHeld && fireDown && this.fireHoldTime >= HOLD_THRESHOLD) {
                this.finishSwingState();
                const dir = this.fireHoldDir;
                const instant = this.fireHoldInstant;
                this.clearFireHold(false);
                this.startLoad(dir, false, instant);
                break;
              }
            }
          }
          break;
        }

        const wasHeavy = this.isHeavySwing;
        this.finishSwingState();
        if (aimPressed) {
          this.bufferedTap = null;
          this.clearFireHold(true);
          this.state = 'idle';
          this.aimHeld = aimDown;
          this.aimHoldTime = 0;
          this.startQuickParry();
        } else if (this.aimHeld && aimDown && this.aimHoldTime >= GUARD_HOLD_THRESHOLD) {
          this.bufferedTap = null;
          this.clearFireHold(true);
          this.aimHeld = false;
          this.aimHoldTime = 0;
          this.startGuard();
        } else if (this.aimHeld && aimDown) {
          this.bufferedTap = null;
          this.clearFireHold(true);
          this.state = 'idle';
          this.startQuickParry();
        } else if (this.bufferedTap !== null) {
          const tap = this.bufferedTap;
          this.bufferedTap = null;
          if (tap === 'stab') this.startLightStab();
          else this.startLight();
        } else if (this.fireHeld && fireDown && this.fireHoldTime >= HOLD_THRESHOLD) {
          const dir = this.fireHoldDir;
          const instant = this.fireHoldInstant;
          this.clearFireHold(false);
          this.startLoad(dir, false, instant);
        } else {
          if (wasHeavy && !this.fireHeld) this.heavyRhythmGrace = HEAVY_RHYTHM_GRACE;
          this.state = 'idle';
          if (this.fireHeld && fireDown && !this.fireHoldPreview) {
            this.fireHoldPreview = true;
            this.ctx.viewmodel.load?.(this.fireHoldDir);
          }
        }
        break;

      case 'guard':
        this.timer += dt;
        if (!aimDown) {
          this.parry.dropGuard();
          this.ctx.viewmodel.setCharge(0);
          this.state = 'idle';
          if (firePressed) {
            if (!fireDown) {
              if (backDown) this.startLightStab();
              else this.startLight();
            } else {
              this.fireHeld = true;
              this.fireHoldTime = 0;
              this.fireHoldBack = backDown;
              this.fireHoldDir = this.readLoadDir();
              this.fireHoldInstant = this.parryChargeLeft > 0 || this.heavyRhythmGrace > 0;
              this.heavyRhythmGrace = 0;
              this.fireHoldPreview = true;
              this.ctx.viewmodel.load?.(this.fireHoldDir);
            }
          }
        } else if (firePressed) {
          this.tryParryClick();
        }
        break;
    }

    // Active katana combo/queueing extends nearby freshly killed held slices so follow-up slashes connect cleanly.
    if (this.bufferedTap !== null || this.state === 'load' || (this.state === 'swing' && !this.swing.thrust && !this.landed)) {
      this.ctx.gore.extendHeldSlices?.(this.ctx.player.eye, this.swing.reach + 1.4);
    }
  }

  /** Clears LMB hold tracking; optionally drops any pre-threshold load anticipation pose on the viewmodel. */
  private clearFireHold(clearPreview = true): void {
    this.fireHeld = false;
    this.fireHoldTime = 0;
    this.fireHoldBack = false;
    this.fireHoldDir = 'up';
    this.fireHoldInstant = false;
    if (clearPreview && this.state !== 'load' && this.fireHoldPreview) {
      this.ctx.viewmodel.load?.(null);
    }
    this.fireHoldPreview = false;
  }

  /** End-of-swing cleanup shared by natural completion, early recovery chaining, and post-hit RMB parry/guard cancel. */
  private finishSwingState(): void {
    this.special = null;
    // The hands are back however the drag went: a stab still in a body comes out now.
    if (this.sunk.stab && !this.sunk.out) this.pullOut();
    if (this.fl.stuck && !this.fl.out) this.flurryPull();
    this.withdrawSprays();
    this.hold.drop();
    this.unsink();
  }

  // -------------------------------------------------------------------------------------------
  // Attacks
  // -------------------------------------------------------------------------------------------

  private beginAttack(state: State, seconds: number): void {
    if (state !== 'guard') this.parry.dropGuard();
    this.hold.drop();
    this.state = state;
    this.timer = 0;
    this.p = this.lastP = this.lastDt = 0;
    this.length = seconds;
    this.struck.length = 0;
    this.struckHeld.length = 0;
    this.struckCorpses.length = 0;
    this.hitCount = this.killCount = this.armorHitCount = 0;
    this.fireBuffer = this.aimBuffer = 0;
    this.pulled = false;
    this.heavyLungeLeft = 0;
    this.aimAt = null;
    this.touched = false;
    this.touchedBlood = false;
    this.activeSlashCount = 0;
    this.toldJab = -1;
    this.unsink();
  }

  private swingKick(): void {
    const { kick, fov } = this.swing;
    const camera = this.ctx.camera;
    if (fov) camera.fovPunch(fov, 0.14);
    camera.kick(kick[0], kick[1], kick[2]);
  }

  /** The blade met something: the viewmodel drags it, once a swing (Rig.contact). */
  private meet(kind: 'flesh' | 'kill' | 'hard'): void {
    const fleshy = kind === 'flesh' || kind === 'kill';
    if (this.touched) {
      if (fleshy && !this.touchedBlood) {
        this.touchedBlood = true;
        this.ctx.viewmodel.contact?.(kind);
      }
      return;
    }
    this.touched = true;
    if (this.id === 'fists') this.swingKick();
    if (fleshy) this.touchedBlood = true;
    this.ctx.viewmodel.contact?.(kind);
  }

  private recordSlash(
    handle: number, center: THREE.Vector3, normal: THREE.Vector3, start: THREE.Vector3,
    reach: THREE.Vector3, sweep: THREE.Vector3, arc: number, radius: number,
  ): void {
    if (handle === 0 || this.activeSlashCount >= this.activeSlashes.length) return;
    const s = this.activeSlashes[this.activeSlashCount++]!;
    s.handle = handle;
    s.center.copy(center);
    s.reach.copy(reach);
    s.sweep.copy(sweep);
    s.start.copy(start);
    s.perp.crossVectors(normal, start).normalize();
    s.arc = arc;
    s.radius = radius;
  }

  /** Stains the current swing's active world-space crescents bloody from the entry angle of world `point` onward. */
  private stainActiveSlashes(point: THREE.Vector3): void {
    if (this.activeSlashCount === 0 || !this.ctx.fx.stainSlash) return;
    for (let i = 0; i < this.activeSlashCount; i++) {
      const s = this.activeSlashes[i]!;
      this.ctx.fx.stainSlash(s.handle, computeSlashBloodAt(s, point));
    }
  }

  /** The blade went `depth` metres into something now; it comes out from `pull` of the move on. */
  private sink(depth: number, pull: number): void {
    const s = this.sunk;
    if (depth <= s.depth && s.depth > 0) return;
    s.depth = depth;
    s.at = this.timer;
    s.pull = this.length * pull;
    s.stab = false;
    this.driveSink();
  }

  /**
   * The share of the move the viewmodel will draw this frame: its own progress (Anim.swingP, which a contact's drag holds
   * back), stepped on by its last step since the rig runs after the weapons. The clock's share when the rig is not playing
   * this move (a stand-in rig, or none).
   */
  private share(dt: number): number {
    const a = this.ctx.viewmodel.a;
    const clock = this.timer / Math.max(this.length, 1e-6);
    if (!a || a.swing !== this.swing.move) {
      this.lastDt = 0;
      return clock;
    }
    const next = nextShare(a.swingP, this.lastP, dt, this.lastDt);
    this.lastP = a.swingP;
    this.lastDt = dt;
    return clamp(next, 0, 1);
  }

  /** The stab went into `e` at `point`: most of the blade in it, then pulled out (STAB_SINK). */
  private sinkStab(e: EnemyInstance, point: THREE.Vector3, killed: boolean, vaporize: boolean): void {
    const s = this.sunk;
    const depth = killed ? (this.swing.sinkKill ?? STAB_SINK.kill) : (this.swing.sinkHit ?? STAB_SINK.hit);
    if (s.stab && depth <= s.depth) return;
    s.depth = depth;
    s.at = this.p;
    s.stab = true;
    s.out = false;
    s.killed = killed;
    s.vaporize = vaporize;
    s.enemy = e;
    s.point.copy(point);
    s.offset.subVectors(point, e.position);
    this.holdOn(e, killed, vaporize);
    this.driveSink();
  }

  /**
   * A stab that killed keeps the body on the blade until the pull-out (STAB_SINK.held). The host's word is the kill: alone or
   * hosting, the strike's answer; a guest's body is held when the host's kill comes, if the blade is still in it then. The
   * energy blade's kill leaves no body.
   */
  private holdOn(e: EnemyInstance, killed: boolean, vaporize: boolean): void {
    if (vaporize || !this.ctx.gore.carry) return;
    const c = this.ctx;
    const stab = ++this.stabs;
    const flurry = this.special === 'flurry';
    if (isGuest(c)) {
      c.coop!.world.whenKilled(e, body => {
        if (stab !== this.stabs || !this.bladeIn(e, flurry)) return;
        this.holdStart(body);
      });
      return;
    }
    if (killed && !e.alive) this.holdStart(e);
  }

  /** The blade is still in `e`: the stab's, or the flurry's (which holds him through all six stabs). */
  private bladeIn(e: EnemyInstance, flurry: boolean): boolean {
    if (flurry) {
      const f = this.fl;
      return this.special === 'flurry' && f.enemy === e && !f.out && !f.vaporize;
    }
    const s = this.sunk;
    return !s.out && s.enemy === e && !s.vaporize;
  }

  private holdStart(e: EnemyInstance): void {
    const flurry = this.special === 'flurry';
    // The flurry holds him for the rest of the move, to its last stab's pull-out; the stab STAB_SINK.held.cap.
    const cap = flurry ? clamp(this.length - this.timer + 0.15, 0.2, FLURRY_SINK.cap) : STAB_SINK.held.cap;
    this.hold.start(e.char, cap);
    if (flurry) this.fl.killed = true;
    else this.sunk.killed = true;
    // The teammates hold the same body on this blade: where the wound is, the line it went in along, and for how long. The
    // flurry's may strike him off the crosshair, its wound then at the edge of the swing and not on him: its teammates look
    // for the body along the line from the eye through his chest instead, which always meets it.
    if (flurry) this.show.held(e.center, this.vC.subVectors(e.center, this.ctx.player.eye).normalize(), cap);
    else this.show.held(this.sunk.point, this.ctx.player.forward, cap);
  }

  /** The held body keeps its place on the blade, and is let go when the player can no longer hold it. */
  private tickHold(dt: number): void {
    if (!this.hold.on) return;
    const c = this.ctx;
    if (c.player.alive === false || this.state !== 'swing' || (this.special !== 'stab' && this.special !== 'flurry')) {
      this.hold.drop();
      return;
    }
    this.hold.tick(dt, c.player.eye, c.player.forward);
  }

  private stabSpray(e: EnemyInstance, point: THREE.Vector3, into: THREE.Vector3, bone?: number): void {
    this.ctx.fx.bloodStab?.(point, into);
    const p = this.stabWounds[this.woundCount++] ??= {
      enemy: null, uid: -1, bone: -1, point: new THREE.Vector3(), into: new THREE.Vector3(),
    };
    p.enemy = e;
    p.uid = e.uid;
    p.into.copy(into);
    p.point.copy(point);
    p.bone = bone ?? -1;
    const b = e.char.bones[p.bone];
    if (b) b.worldToLocal(p.point);
    else p.point.sub(e.position);

    // Buried thrusts and the last jab already have a pull event. Short jabs clear just before the next drive.
    if (this.special === 'flurry') {
      const next = FLURRY_STABS.out[this.jab + 1];
      this.withdrawAt = next === undefined ? Infinity : next - FLURRY_STABS.thrust;
    } else this.withdrawAt = this.sunk.stab ? Infinity : this.swing.sinkHold ?? 1;
  }

  /** Resolve each moving wound once. The held target gets its spray from pullFx at the same updated point. */
  private withdrawSprays(held?: EnemyInstance | null, at?: THREE.Vector3): void {
    for (let i = 0; i < this.woundCount; i++) {
      const p = this.stabWounds[i]!;
      const e = p.enemy;
      p.enemy = null;
      if (!e || e.uid !== p.uid) continue;
      const b = e.char.bones[p.bone];
      if (b) b.localToWorld(p.point);
      else p.point.add(e.position);
      if (e === held && at) at.copy(p.point);
      else this.ctx.fx.bloodStab?.(p.point, p.into);
    }
    this.woundCount = 0;
  }

  private driveSink(): void {
    if (this.woundCount && this.p >= this.withdrawAt) this.withdrawSprays();
    const s = this.sunk;
    const f = this.fl;
    const flurry = this.special === 'flurry';
    // The flurry's last stab pulls the blade out of the man it holds at its SINK.pull share.
    if (flurry && f.stuck && !f.out && this.jab === this.kit.flurryStabs - 1 && this.timer >= this.length * SINK.pull.flurry) this.flurryPull();
    if (s.depth <= 0 && !(flurry && f.jab >= 0)) return;
    const holdShare = this.swing.sinkHold ?? STAB_SINK.hold;
    const withdrawShare = this.swing.sinkWithdraw ?? STAB_SINK.withdraw;
    if (s.stab && !s.out && this.p >= stabPullAt(s.at, holdShare)) this.pullOut();
    let m = s.depth <= 0 ? 0 : s.stab
      ? stabSinkDepth(s.depth, s.at, this.p, holdShare, withdrawShare)
      : sinkDepth(s.depth, s.at, this.timer, s.pull, this.length);
    // The extrapolated hand clock can step backwards when contact drag and hit-stop begin.
    // Show the initial bite on the hit frame and keep it through the freeze, then follow the hands.
    if ((s.stab && !s.out) || (this.id === 'knife' && this.timer < s.pull)) m = Math.max(m, s.depth * 0.5);
    // Stabs 1 to 5 of the flurry: each its own short sink, in and out with the hands.
    if (flurry && f.jab >= 0) m = Math.max(m, flurrySinkDepth(f.depth, f.jab, this.p));
    if (m === this.sinkShown || (m > 0 && Math.abs(m - this.sinkShown) < 1e-4)) return;
    this.sinkShown = m;
    this.ctx.viewmodel.setSink?.(m);
  }

  /**
   * The stab's blade starts out of the body: blood out of the wound back along the blade (seen by the teammates there too),
   * and the blade comes out bloodier. Its tear was heard at the contact, right after the chop (`katana_stab_in_out`). The energy blade's wound is cauterized: nothing.
   */
  private pullOut(): void {
    const s = this.sunk;
    s.out = true;
    const c = this.ctx;
    const back = this.vB.copy(c.player.forward).negate();
    // The body comes off the blade with it, toward the player (STAB_SINK.held).
    this.hold.release(back);
    if (s.vaporize) return;
    const S = STAB_SINK;
    const e = s.enemy;
    // A living man's wound moves with him; a body is where the blade left it.
    const at = e && e.alive ? this.vA.copy(e.position).add(s.offset) : this.vA.copy(s.point);
    this.withdrawSprays(e, at);
    pullFx(c, at, back, s.killed);
    // The teammates see the same jet (watch.ts `pull`).
    this.show.pull(at, back, s.killed);
    c.viewmodel.spatter?.(at, s.killed ? S.blade.kill : S.blade.hit, true);
  }

  /**
   * The flurry's last stab comes out of the man it held (FLURRY_SINK): a body it killed comes off the blade with the pull, as
   * the stab's does (StabHold.release), blood out of the wound back along the blade on every screen, the blade bloodier. Its
   * sound was the last stab's (`katana_stab_in_out`: the chop, then the pull-out after it).
   */
  private flurryPull(): void {
    const f = this.fl;
    f.out = true;
    const c = this.ctx;
    const back = this.vB.copy(c.player.forward).negate();
    this.hold.release(back);
    if (f.vaporize) return;
    const e = f.enemy;
    const at = e && e.alive ? this.vA.copy(e.position).add(f.offset) : this.vA.copy(f.point);
    this.withdrawSprays(e, at);
    pullFx(c, at, back, f.killed);
    this.show.pull(at, back, f.killed);
    c.viewmodel.spatter?.(at, f.killed ? STAB_SINK.blade.kill : STAB_SINK.blade.hit, true);
  }

  private unsink(): void {
    for (let i = 0; i < this.woundCount; i++) this.stabWounds[i]!.enemy = null;
    this.woundCount = 0;
    const s = this.sunk;
    s.stab = false;
    s.enemy = null;
    const f = this.fl;
    f.stuck = f.killed = f.vaporize = f.out = f.heard = f.seen = false;
    f.jab = -1;
    f.depth = 0;
    f.enemy = null;
    this.sunk.depth = 0;
    this.ctx.viewmodel.setStabBody?.(null);
    if (this.sinkShown === 0) return;
    this.sinkShown = 0;
    this.ctx.viewmodel.setSink?.(0);
  }

  /** Builds the swing plane from the view. `sx`, `sy` is the blade's direction across the screen. */
  private setPlane(sx: number, sy: number, fwd = this.ctx.player.forward): void {
    sweepDirection(fwd, sx, sy, this.sweepDir);
    this.planeNormal.crossVectors(fwd, this.sweepDir).normalize();
  }

  private emitFired(): void {
    const { player, events } = this.ctx;
    const swing = this.swing;
    const told = this.note.swing!;
    told.sound = swing.sound;
    told.pitch = (swing.pitch ?? 1) * (this.energy ? 1.12 : 1);
    told.heavy = swing.move === 'heavy' || swing.move === 'cleave' || swing.move === 'spin'
      || swing.move === 'heavyUp' || swing.move === 'heavyOverhead' || swing.move === 'heavyLeft'
      || swing.move === 'heavyRight' || swing.move === 'heavyThrust';
    told.energy = this.energy;
    told.move = this.dashActive ? 'light1' : swing.move;
    told.duration = this.dashActive ? this.dashLeft : this.state === 'swing' ? this.length : this.seconds(swing.seconds);
    events.emit('weapon:fired', { weapon: this.id, origin: player.eye, dir: player.forward, note: this.note });
  }

  /**
   * The cut happens on the true swing plane, but that plane contains the eye, so a crescent drawn on it is a hairline
   * from first person. This one is turned about the blade's direction by `tilt`, which opens it to the camera, and is
   * placed so its apex crosses the view `apex` meters ahead with both tips trailing off the edges of the screen.
   */
  private crescent(arc: number, apex: number, radius: number, tilt: number, kind: SlashKind, bloodAt?: number): void {
    const { player } = this.ctx;
    // Led by the player's velocity, or a fast mover outruns their own swing.
    this.tip.copy(player.eye).addScaledVector(player.forward, apex).addScaledVector(player.velocity, 0.08);
    this.drawCrescent(this.tip, player.forward, this.planeNormal, this.sweepDir, arc, radius, tilt, kind, true, bloodAt);
  }

  /** A crescent whose apex is at `tip`, ahead along `fwd`, sweeping along `sweep`, opened by `tilt` toward `side`. */
  private drawCrescent(
    tip: THREE.Vector3, fwd: THREE.Vector3, side: THREE.Vector3, sweep: THREE.Vector3, arc: number, radius: number, tilt: number,
    kind: SlashKind, record = false, bloodAt?: number,
  ): void {
    const reach = this.vC.copy(fwd).multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt));
    const normal = this.vD.crossVectors(reach, sweep);
    const center = this.vA.copy(tip).addScaledVector(reach, -radius);
    const half = arc / 2;
    const start = this.vB.copy(reach).multiplyScalar(Math.cos(half)).addScaledVector(sweep, -Math.sin(half));
    const handle = this.show.slash(center, normal, start, arc, radius, kind, bloodAt);
    if (record) this.recordSlash(handle, center, normal, start, reach, sweep, arc, radius);
  }

  /** A new attack outside the combo window starts the chain and the combo again. Answers whether it was chained. */
  private chainOn(): boolean {
    const chained = this.clock - this.lastAttackAt <= this.comboWindow;
    if (!chained) {
      this.next = 0;
      this.stabNext = 0;
      this.combo = '';
    }
    this.lastAttackAt = this.clock;
    return chained;
  }

  private startLight(): void {
    this.parryChargeLeft = 0;
    this.heavyRhythmGrace = 0;
    const d = this.def;
    this.chainOn();
    if (this.greatBlade) {
      const read = readCombo(this.combo, 's');
      this.combo = read.chain;
      if (read.move) return this.startMove(read.move, null);
    }
    this.swingIndex = this.next % d.chain.length;
    this.next = (this.swingIndex + 1) % d.chain.length;
    this.special = null;
    this.heavyReleaseCharge = 0;
    this.beginSwing(d.chain[this.swingIndex]!);
  }

  /**
   * 3-hit light stab/lunge chain (`S` + tap `LMB`): cycles `stab1 -> stab2 -> stab3` cleanly while feeding `'t'`
   * into `readCombo()` so mixing light slashes (`'s'`) and light stabs (`'t'`) completes all 4 combos.
   * In a chain it still locks on to an enemy just past slash reach and dashes at him.
   */
  private startLightStab(): void {
    this.parryChargeLeft = 0;
    this.heavyRhythmGrace = 0;
    const chained = this.chainOn();
    const read = readCombo(this.combo, 't');
    this.combo = read.chain;
    const lock = chained && read.move !== 'tornado' ? this.lockOn() : null;
    if (read.move) return this.startMove(read.move, lock);
    const stabs = this.kit.stabs;
    const idx = this.stabNext % stabs.length;
    this.stabNext = (idx + 1) % stabs.length;
    this.special = 'stab';
    this.heavyReleaseCharge = 0;
    this.beginSwing(stabs[idx]!, lock);
  }

  /** A combo move: it ends the chain, so the next slash/stab is the first again. */
  private startMove(move: KatanaMove, lock: EnemyInstance | null): void {
    this.parryChargeLeft = 0;
    this.heavyRhythmGrace = 0;
    const m = this.kit.moves[move];
    this.next = 0;
    this.stabNext = 0;
    this.special = move;
    this.jab = 0;
    this.heavyReleaseCharge = 0;
    this.beginSwing(m.swing, lock);
    this.ctx.hud.callout?.(m.name);
    if (this.katana) {
      const flurry = this.flurryOn;
      this.ctx.audio.play('katana_shing', {
        pitch: flurry ? 1 : undefined,
        pitchJitter: flurry ? 0 : 0.03,
        unaffectedByTime: flurry || undefined,
      });
      this.show.sound('katana_shing');
    }
  }

  /** Maps movement keys to the directional Heavy Load Stance (`neutral -> up`, `W -> overhead`, `A -> left`, `D -> right`, `S -> thrust`). */
  private readLoadDir(): SwordLoad {
    const input = this.ctx.input;
    const fwd = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
    const side = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
    if (side < 0) return 'left';
    if (side > 0) return 'right';
    if (fwd > 0) return 'overhead';
    if (fwd < 0) return 'thrust';
    return 'up';
  }

  /** Enters Heavy Load Stance once LMB is held past `HOLD_THRESHOLD`; locks `loadDir` to `dir`, clears any light combo/buffer and begins charge ramp (or snaps to full charge when `instant` / parry-primed). */
  private startLoad(dir: SwordLoad, previewed = false, instant = false): void {
    const instantCharge = instant || this.parryChargeLeft > 0;
    this.parryChargeLeft = 0;
    this.heavyRhythmGrace = 0;
    this.next = 0;
    this.stabNext = 0;
    this.combo = '';
    this.bufferedTap = null;
    this.special = null;
    this.loadDir = dir;
    this.loadCharge = instantCharge ? 1 : 0;
    this.loadReadyCued = instantCharge;
    this.beginAttack('load', 0);
    const a = this.ctx.viewmodel.a;
    if (!previewed || (a && a.swing !== 'load')) {
      this.ctx.viewmodel.load?.(this.loadDir);
    }
    this.ctx.viewmodel.setCharge(this.loadCharge);
    if (instantCharge) {
      this.ctx.audio.play('katana_heavy_ready', { pitch: 1.06, pitchJitter: 0.02 });
    } else {
      this.ctx.audio.play('katana_heavy_charge', { pitch: this.energy ? ENERGY.speed : 1, pitchJitter: 0.05 });
    }
  }

  /** Cancels Heavy Load Stance cleanly without firing an attack (RMB, kick, holster, sheath, etc.). */
  private cancelLoad(): void {
    if (this.state !== 'load') return;
    this.ctx.viewmodel.load?.(null);
    this.ctx.viewmodel.setCharge(0);
    this.loadCharge = 0;
    this.loadReadyCued = false;
    this.state = 'idle';
    this.timer = 0;
  }

  /** Releases the loaded directional heavy attack with linear charge scaling (`mult -> chargeMaxMult`). */
  private releaseHeavy(dir: SwordLoad, charge: number): void {
    const c = clamp(charge, 0, 1);
    const base = this.kit.heavies[dir];
    const maxMult = base.chargeMaxMult ?? base.mult;
    const mult = base.mult + (maxMult - base.mult) * c;
    const force = base.force !== undefined
      ? (base.thrust ? base.force : Math.round(base.force * (1 + 0.35 * c)))
      : undefined;
    const swing: MeleeSwing = c > 0 ? { ...base, mult, force } : base;
    this.ctx.viewmodel.load?.(null);
    this.ctx.viewmodel.setCharge(0);
    this.loadCharge = 0;
    this.loadReadyCued = false;
    this.heavyReleaseCharge = c;
    this.next = 0;
    this.stabNext = 0;
    this.combo = '';
    this.lastAttackAt = this.clock;
    this.special = swing.thrust ? 'stab' : 'heavy';
    this.beginSwing(swing, null, c);
  }

  private startHeavy(swing: MeleeSwing): void {
    // The heavy ends the chain: the next click starts it again.
    this.next = 0;
    this.lastAttackAt = this.clock;
    this.special = null;
    this.heavyReleaseCharge = 0;
    this.beginSwing(swing);
  }

  private beginSwing(swing: MeleeSwing, lock: EnemyInstance | null = null, charge = 0): void {
    const c = this.ctx;
    const energy = this.energy;
    // The energy blade's thrusts reach further: a copy a click, as a thrust is a click.
    if (energy && swing.thrust) swing = { ...swing, reach: swing.reach + ENERGY.thrust };
    this.swing = swing;
    // A fully charged heavy plays quicker as a whole, so the hit, sounds, trail and recovery all stay on the visible blade.
    const seconds = this.seconds(swing.seconds) / (charge >= FULL_CHARGE_EPS ? FULL_CHARGE_SWING_SPEED : 1);
    this.beginAttack('swing', seconds);
    this.aimAt = lock;
    if (swing.move === 'spin') {
      // A full turn on the level, whatever the look: the plane is flat, and a kill is cut across the waist.
      const f = this.vA.set(c.player.forward.x, 0, c.player.forward.z);
      if (f.lengthSq() < 1e-6) f.set(-Math.sin(c.player.yaw), 0, -Math.cos(c.player.yaw));
      this.setPlane(swing.sweep[0], swing.sweep[1], f.normalize());
      this.planeNormal.copy(UP);
    } else this.setPlane(swing.sweep[0], swing.sweep[1]);
    const impact = swing.impact ?? 0;
    const flurry = this.flurryOn;
    c.viewmodel.swing(swing.move, seconds, impact, charge);
    // A nearby body can overlap the steel before the damage frame and after the authored pull-out.
    if ((this.special === 'stab' || this.special === 'flurry') && c.viewmodel.setStabBody) {
      const target = c.enemies.raycast(c.player.eye, c.player.forward, swing.reach);
      if (target?.enemy.char.root) c.viewmodel.setStabBody(target.enemy.char.root);
    }
    // Line up the whoosh with the impact, accounting for the Claymore takes’ different playback rates.
    const impactReal = flurry ? (seconds * impact) / Math.max(KneeFlurryTuning.speed, 0.1) : seconds * impact;
    const pitch = flurry ? 1 : (swing.pitch ?? 1);
    const peak = (SOUND_PEAK[swing.sound] ?? 0) / (this.claymore ? pitch : 1);
    const delay = this.greatBlade ? Math.max(0, impactReal - peak) : 0;
    const jitter = flurry ? 0 : 0.05;
    if (energy) {
      // Light has no edge to whistle: the energy blade's swing is its own sound, the steel's cut of the air low under it.
      c.audio.play('katana_energy_swing', { pitch: flurry ? 1 : undefined, pitchJitter: flurry ? 0 : 0.06, delay, unaffectedByTime: flurry || undefined });
      c.audio.play(swing.sound, { pitch: flurry ? 1 : pitch * 0.85, volume: 0.3, pitchJitter: jitter, delay, unaffectedByTime: flurry || undefined });
    } else c.audio.play(swing.sound, { pitch, pitchJitter: jitter, delay, unaffectedByTime: flurry || undefined });
    if (this.katana && charge >= 0.85) {
      c.audio.play('katana_heavy_release_charged', {
        pitch: flurry ? 1 : undefined,
        pitchJitter: flurry ? 0 : 0.04,
        delay,
        unaffectedByTime: flurry || undefined,
      });
    }
    // A lean against the cut while it loads; the kick and the punch come as the blow lands (landSwing).
    if (swing.lean && impact > 0) c.camera.kick(swing.lean[0], swing.lean[1], swing.lean[2]);

    if (!flurry) this.approach(swing, lock, charge);
    this.impactAt = seconds * impact;
    this.landed = false;
    this.landSwing();
    this.emitFired();
  }

  /** Right click held past `GUARD_HOLD_THRESHOLD`: full defensive guard + Instinct mode (closes any pending quick parry without whiff). */
  private startGuard(): void {
    if (this.edge.broken > 0) {
      this.state = 'idle';
      return;
    }
    this.heavyRhythmGrace = 0;
    this.parry.endQuickParryToGuard();
    this.beginAttack('guard', 0);
    this.ctx.viewmodel.swing('windup', this.claymore ? 0.42 : 0.3);
    this.ctx.viewmodel.setCharge(1);
    this.ctx.audio.play(this.claymore ? 'claymore_guard_raise' : 'katana_guard_raise', { pitchJitter: 0.04 });
  }

  /** Cuts draw their own trails. A thrust waits for the scan to locate its point. */
  private landFx(): void {
    const c = this.ctx;
    if (!this.greatBlade) {
      // A short blade leaves a short, low trail. Clubs leave none: a crescent says edge.
      if (this.def.type === 'slash' && !this.swing.thrust) this.crescent(1.6, 1.3, 1.5, LIGHT_TILT, 'light');
      return;
    }
    const big = this.claymore ? 1.38 : 1;
    const arcBoost = this.claymore ? 0.42 : 0;
    switch (this.special) {
      case null:
        this.crescent(
          LIGHT_ARC + arcBoost,
          2.2 * big,
          (this.swingIndex === 2 ? 2.95 : 2.5 + this.swingIndex * 0.25) * big,
          LIGHT_TILT,
          this.claymore && this.swingIndex === 2 ? 'heavy' : 'light',
        );
        break;
      case 'heavy': {
        const charged = this.heavyReleaseCharge >= 0.85;
        this.crescent(
          (charged ? 2.65 : 2.4) + arcBoost,
          2.35 * big,
          (charged ? 3.15 : 2.9) * big,
          LIGHT_TILT,
          charged ? 'heavyCharged' : 'heavy',
        );
        if (charged) c.fx.sparks(this.tip, this.sweepDir, this.claymore ? 10 : 6, 0xffd28a);
        break;
      }
      case 'cleave':
        this.cleaveFx();
        break;
      case 'tornado': {
        const p = c.player.position;
        const flat = this.vB.set(c.player.forward.x, 0, c.player.forward.z).normalize();
        // Well under the eye, so the rings read as rings and not as a line across the view.
        const at = this.vA.set(p.x, p.y + 0.55, p.z).addScaledVector(c.player.velocity, 0.08);
        const h1 = this.show.slash(at, UP, flat, Math.PI * 2, 2.7 * big, 'sweep');
        this.recordSlash(h1, at, UP, flat, flat, this.sweepDir, Math.PI * 2, 2.7 * big);
        at.y += 0.4;
        const h2 = this.show.slash(at, UP, flat, Math.PI * 2, 2.2 * big, 'light');
        this.recordSlash(h2, at, UP, flat, flat, this.sweepDir, Math.PI * 2, 2.2 * big);
        at.y = p.y + 0.08;
        this.show.ring(at, UP, 0x88ccff, 3 * big);
        c.fx.dust(at, UP, this.claymore ? 3.5 : 2);
        this.combat.feel.shake(this.claymore ? 0.04 : 0.025);
        break;
      }
      case 'wave':
        this.crescent(2.4 + arcBoost, 2.3 * big, 2.8 * big, LIGHT_TILT, this.claymore ? 'heavy' : 'light');
        this.launchWave();
        break;
    }
  }

  /** The cleave's blow: a tall crescent straight down, and the floor ahead split where the blade goes in. */
  private cleaveFx(): void {
    const c = this.ctx;
    const { player } = c;
    this.crescent(this.claymore ? 2.8 : 2.4, this.claymore ? 3.2 : 2.4, this.claymore ? 4.2 : 3.2, 0.35, 'finisher');
    const flat = this.vB.set(player.forward.x, 0, player.forward.z);
    if (flat.lengthSq() < 1e-6) return;
    flat.normalize();
    const from = this.tip.copy(player.eye).addScaledVector(flat, this.claymore ? 2.7 : 2.2);
    const floor = c.physics.raycast(from, this.vC.set(0, -1, 0), 4, CG.World);
    if (!floor) return;
    this.show.slam(floor.point, this.claymore ? 0.95 : 0.65, flat);
    // The blade stands in the floor: its end hidden in it until the pull-out.
    this.sink(SINK.floor, SINK.pull.cleave);
    c.render.decals.add('slash', floor.point, floor.normal, this.claymore ? 3.1 : 2.2, Math.atan2(flat.x, flat.z));
    c.fx.sparks(floor.point, floor.normal, this.claymore ? 32 : 22, 0xfff2cc);
    c.audio.play(this.claymore ? 'claymore_cleave_land' : 'katana_cleave_land', { position: floor.point, pitchJitter: 0.05 });
    this.combat.feel.shake(this.claymore ? 0.075 : 0.05);
    c.camera.kick(this.claymore ? -0.036 : -0.025, 0, 0);
  }

  /** One pulse per thrust. Scale it down at close range so the wound stays visible. */
  private thrustFx(held = false): void {
    const { player, physics } = this.ctx;
    const eye = player.eye;
    if (held) this.tip.copy(this.fl.point);
    else if (!this.struck.length && !this.struckCorpses.length) {
      const reach = Math.min(this.swing.reach, this.claymore ? 2.7 : 2.2);
      const wall = physics.raycast(eye, player.forward, reach, CG.World);
      this.tip.copy(eye).addScaledVector(player.forward, wall?.distance ?? reach);
    }
    const dir = this.vA.subVectors(this.tip, eye);
    const distance = dir.length();
    if (distance < 0.2) return;
    const radius = this.id === 'knife' ? 0.13 : this.special === 'flurry' ? 0.18 : this.isHeavySwing ? 0.28 : 0.23;
    this.show.thrust(this.tip, dir.normalize(), Math.min(distance * 0.125, radius * (this.claymore ? 1.15 : 1)));
  }

  /** The flurry's stabs past the first: each one strikes anew, a little off the line, rising in pitch. */
  private jabs(): void {
    const n = this.kit.flurryStabs;
    const j = Math.min(n - 1, Math.floor(this.timer / (this.length / n)));
    if (j <= this.jab) return;
    this.withdrawSprays();
    this.jab = j;
    this.struck.length = 0;
    const c = this.ctx;
    c.audio.play(this.claymore ? 'claymore_thrust' : 'katana_stab', { pitch: 1 + j * 0.06, pitchJitter: 0.04, volume: this.claymore ? 0.95 : 0.8 });
    c.camera.kick(-0.004, rand(-0.006, 0.006), rand(-0.006, 0.006));
    // A body an earlier stab killed is on the blade still: this stab goes into it (it cannot be struck, it is dead).
    const f = this.fl;
    const holding = this.hold.on && f.enemy !== null && !f.enemy.alive;
    this.swingScan();
    if (holding) this.heldStab(j);
    this.thrustFx(holding);
    // The last stab met nothing, but the blade was in him: its pull-out is heard all the same.
    if (this.katana && j === n - 1 && f.stuck && !f.heard && !f.vaporize) {
      f.heard = true;
      c.audio.play('katana_stab_out', { pitchJitter: 0.04 });
      this.show.sound('katana_stab_out');
    }
  }

  /**
   * One of the flurry's stabs into the body it holds: the chop (on the last, with the pull-out after it), a little blood at
   * the wound, the blade's short sink. Heard by the teammates as the stabs into the living are.
   */
  private heldStab(j: number): void {
    const c = this.ctx;
    const f = this.fl;
    const last = j === this.kit.flurryStabs - 1;
    const at = this.vA.copy(c.player.eye).addScaledVector(c.player.forward, f.dist);
    // Into the body at this stab's own place on it (FLURRY_SPREAD): its own hole, on every screen (`melee:fx` `stab`).
    const hit = f.vaporize ? null : this.heldAim(j, f.dist);
    if (hit) {
      at.copy(hit.point);
      const amount = WEAPONS[this.id].damage * this.kit.moves.flurry.swing.mult * this.meleeMult();
      if (f.enemy && stabArmCrossing(f.enemy.char, c.player.eye, this.flD, hit.distance, this.flPair)) {
        const arm = this.flArmCorpse;
        arm.handle = hit.handle;
        arm.distance = this.flPair.distance;
        arm.point.copy(this.flPair.point);
        arm.normal.copy(this.flPair.normal);
        arm.bone = this.flPair.bone;
        arm.region = this.flPair.region;
        arm.surface = undefined;
        this.show.stab(arm.point, this.flD, amount, arm.bone);
        stabCorpse(c, arm, this.flD, amount, c.player.eye);
      }
      this.show.stab(hit.point, this.flD, amount, hit.bone);
      stabCorpse(c, hit, this.flD, amount, c.player.eye);
    }
    const id = f.vaporize ? null : this.claymore ? 'claymore_flesh_hit' : last ? 'katana_stab_in_out_kill' : 'katana_flurry_hit_kill';
    if (id) {
      c.audio.play(id, { position: at, pitchJitter: 0.04 });
      this.show.sound(id);
      if (last) f.heard = true;
    }
    if (hit && f.enemy) {
      f.point.copy(at);
      if (f.seen && f.enemy.char.root) c.viewmodel.setStabBody?.(f.enemy.char.root, 1, at, f.enemy.char.bones[hit.bone]);
      this.stabSpray(f.enemy, at, this.flD, hit.bone);
    }
    if (!f.seen) return;
    if (last) this.sink(SINK.kill, SINK.pull.flurry);
    else {
      f.jab = j;
      f.depth = FLURRY_SINK.kill;
      this.driveSink();
    }
  }

  /**
   * The flurry's stab `j` at the body it holds, `dist` metres down the crosshair: its place on the front of the dead man's
   * trunk (trunkAim), on the body gore has for him (met down the crosshair or down the line to that place), its line left
   * in `flD`. Null when neither line meets a dead body.
   */
  private heldAim(j: number, dist: number): CorpseHit | null {
    const c = this.ctx;
    const e = this.fl.enemy;
    if (!e || !this.trunkAim(e.char, j, this.flHit)) return null;
    const body = c.gore.raycastCorpses?.(c.player.eye, this.flD, dist + 0.8) ?? c.gore.raycastCorpses?.(c.player.eye, c.player.forward, dist + 0.8);
    if (!body) return null;
    const h = this.flCorpse;
    h.handle = body.handle;
    h.point.copy(this.flHit.point);
    h.normal.copy(this.flHit.normal);
    h.distance = this.flHit.distance;
    h.bone = this.flHit.bone;
    h.region = this.flHit.region;
    h.surface = undefined;
    return h;
  }

  // -------------------------------------------------------------------------------------------
  // The flying slash
  // -------------------------------------------------------------------------------------------

  private launchWave(): void {
    const { player } = this.ctx;
    const w = this.wave;
    w.on = true;
    w.claymore = this.claymore;
    w.travelled = 0;
    w.drawn = WAVE_DRAW;
    w.struck.length = 0;
    w.told = false;
    // It lies on the plane of the cut that threw it, so it slices on that plane too.
    w.dir.copy(player.forward);
    w.across.copy(this.sweepDir);
    w.normal.copy(this.planeNormal);
    w.pos.copy(player.eye).addScaledVector(w.dir, 1.2).addScaledVector(UP, -0.15);
  }

  /** One frame of flight: cut what it crossed, draw it, and burst on a wall or fade at the end of its range. */
  private flyWave(dt: number): void {
    const c = this.ctx;
    const w = this.wave;
    const W = w.claymore ? CLAYMORE.wave : KATANA.wave;
    let step = Math.min(W.speed * dt, W.range - w.travelled);
    const wall = c.physics.raycast(w.pos, w.dir, step, CG.World);
    if (wall) step = wall.distance;
    this.waveScan(step);
    w.drawn += step;
    if (w.travelled >= WAVE_SHOWN && w.drawn >= WAVE_DRAW) {
      w.drawn = 0;
      this.drawCrescent(w.pos, w.dir, w.normal, w.across, WAVE_ARC, w.claymore ? WAVE_RADIUS * 1.4 : WAVE_RADIUS, WAVE_TILT, 'wave');
    }
    w.pos.addScaledVector(w.dir, step);
    w.travelled += step;
    if (wall) this.waveBurst(wall.point, wall.normal);
    else if (w.travelled >= W.range - 1e-3) {
      w.on = false;
      this.show.ring(w.pos, w.dir, WAVE_GLOW, w.claymore ? 1.9 : 1.4);
    }
  }

  /** Every body the flying slash crossed this frame: inside its width and its thickness, between here and `step` on. */
  private waveScan(step: number): void {
    const c = this.ctx;
    const w = this.wave;
    const W = w.claymore ? CLAYMORE.wave : KATANA.wave;
    const mid = this.vA.copy(w.pos).addScaledVector(w.dir, step / 2);
    const n = Math.min(c.enemies.query(mid, W.half + step / 2 + 2, this.list) || 0, MAX_LIST);
    let slices = MAX_SLICES_PER_FRAME;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || w.struck.includes(e)) continue;
      const r = this.radiusOf(e);
      const rel = this.vB.subVectors(e.position, w.pos);
      const along = rel.dot(w.dir);
      if (along < -r || along > step + r) continue;
      if (Math.abs(rel.dot(w.across)) > W.half + r) continue;
      // The height of the slash where it crosses him, against his feet and his head.
      const y = w.pos.y + w.dir.y * along;
      const height = e.char.rig.height;
      if (y < e.position.y - W.tall || y > e.position.y + height + W.tall) continue;
      w.struck.push(e);
      const at = this.contact.set(e.position.x, clamp(y, e.position.y + 0.3, e.position.y + height - 0.15), e.position.z);
      this.waveCut(e, at, slices-- > 0);
    }
  }

  private waveCut(e: EnemyInstance, at: THREE.Vector3, slice: boolean): void {
    const c = this.ctx;
    const claymore = this.wave.claymore;
    const W = claymore ? CLAYMORE.wave : KATANA.wave;
    const row = claymore ? WEAPONS.greatsword : WEAPONS.sword;
    const dir = this.wave.dir;
    const o = this.combat.strikeOptions('slash', claymore ? 'greatsword_wave' : 'sword_wave');
    o.force = W.force;
    o.headshotMult = row.headshotMult;
    o.severMult = severPower(this.modifiers, row.canSever ? row.severMult : 0);
    o.quiet = true;
    this.burn(o);
    if (slice) o.slicePlaneNormal = this.wave.normal;
    const res = this.combat.strike(e, at, this.vD.copy(dir).negate(), dir, undefined, undefined, row.damage * W.mult * this.meleeMult(), o);
    const d = claymore ? MELEE.greatsword : MELEE.sword;
    if (res.blocked || e.machine) {
      c.fx.sparks(at, this.vD, d.sparks + 8, 0xfff2cc);
      const id = res.blocked ? d.armourSound : d.machine;
      c.audio.play(id, { position: at, pitchJitter: 0.08 });
      this.tellWave(id, at);
    } else {
      // A kill that parts the body is heard from gore on every screen; anything else is heard here, and by the teammates
      // where it struck (the flight's first, as a swing's first is in strikeOne), however far past melee reach that is.
      if (!(toldKill(res) && slice && !o.vaporize)) {
        const id = claymore ? 'claymore_flesh_hit' : this.contactSound(o.vaporize === true, toldKill(res));
        c.audio.play(id, { position: at, pitchJitter: 0.04 });
        this.tellWave(id, at);
      }
      const layerId = claymore ? null : this.slashLayerSound(o.vaporize === true, false, 'heavy');
      if (layerId) {
        c.audio.play(layerId, { position: at, pitchJitter: 0.04 });
      }
      if (o.vaporize) this.sear(at, dir);
      else {
        c.fx.bloodHit(at, dir, toldKill(res) ? 1.6 : 1.1);
        if (toldKill(res)) c.fx.bloodJet(at, dir, 1);
      }
    }
    c.hud.hitMarker(toldKill(res) ? 'kill' : 'body');
    this.combat.feel.stop(toldKill(res) ? 0.045 : 0.025, true);
  }

  /** The flying slash's first sound on a body, told to the teammates, who hear it at `at`. */
  private tellWave(id: string, at: THREE.Vector3): void {
    if (this.wave.told) return;
    this.wave.told = true;
    this.show.sound(id, 1, at);
  }

  /** The flying slash meets a wall: it goes off there, and cuts the wall. */
  private waveBurst(point: THREE.Vector3, normal: THREE.Vector3): void {
    const c = this.ctx;
    const w = this.wave;
    const B = (w.claymore ? CLAYMORE.wave : KATANA.wave).burst;
    w.on = false;
    const at = this.vA.copy(point).addScaledVector(normal, 0.25);
    c.render.decals.add('slash', point, normal, w.claymore ? 3.4 : 2.6, 0);
    this.show.ring(at, normal, WAVE_GLOW, w.claymore ? 4 : 3);
    this.combat.explode(at, {
      radius: B.radius, damage: B.damage * this.modifiers.damage, kind: 'finisher', source: w.claymore ? 'greatsword_wave' : 'sword_wave', team: 'player',
      selfDamage: 0, playerPush: 0, normal, scale: w.claymore ? 1.15 : 0.9, shake: w.claymore ? 0.08 : 0.06,
    });
  }

  // -------------------------------------------------------------------------------------------
  // Closing the gap
  // -------------------------------------------------------------------------------------------

  /** A step for a body just out of reach, or, with the katana/claymore, the charge out of a run, the lock of a stab in a chain, or a full-charge heavy lunge. */
  private approach(swing: MeleeSwing, lock: EnemyInstance | null, charge = 0): void {
    if (lock) {
      const L = this.kit.lock;
      const e = this.energy;
      this.pull(lock, L.speed * (e ? ENERGY.pull.speed : 1), L.seconds * (e ? ENERGY.pull.seconds : 1), L.stop + this.radiusOf(lock), e ? MOVE.runSpeed : Infinity);
      const c = this.ctx;
      c.camera.fovPunch(L.fov, 0.18);
      if (this.katana) {
        c.audio.play('katana_dash', { pitchJitter: 0.04 });
        this.show.sound('katana_dash');
      }
      if (!swing.thrust) this.show.dashStreaks(c.player.eye, c.player.forward);
      return;
    }
    // The tornado turns where it stands and the flying slash leaves the blade: neither steps in.
    if (this.special === 'tornado' || this.special === 'wave') return;
    if (this.greatBlade && (this.special === 'heavy' || swing.move === 'heavyThrust') && charge >= FULL_CHARGE_EPS) {
      this.startHeavyLunge();
      return;
    }
    if (this.katana && BLADE_OLD) {
      this.lungeOld();
      return;
    }
    if (this.greatBlade && this.special === null && this.dash(swing)) return;
    this.stepIn(swing);
  }

  /** The body a stab in a chain locks on to: past every slash's reach, inside the lock's range and cone, in sight. */
  private lockOn(): EnemyInstance | null {
    const L = this.kit.lock;
    const range = L.range * this.reachMult;
    const c = this.ctx;
    const eye = c.player.eye;
    const fwd = c.player.forward;
    const n = Math.min(c.enemies.query(eye, range + 2, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestScore = 0;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const to = this.vA.subVectors(e.center, eye);
      const dist = to.length();
      const radius = this.radiusOf(e);
      const surface = dist - radius;
      if (surface <= SLASH_REACH || surface > range) continue;
      const dot = to.dot(fwd) / dist;
      const score = dot / dist;
      if (dot < L.cone || score <= bestScore) continue;
      if (c.physics.raycast(eye, to.divideScalar(dist), surface, CG.World)) continue;
      best = e;
      bestScore = score;
    }
    return best;
  }

  /** The nearest body the swing would reach with the step taken, and not without it, pulled toward. */
  private stepIn(swing: MeleeSwing): void {
    const d = this.def;
    if (d.step <= 0) return;
    this.fillShape(swing, swing.reach + d.step);
    const c = this.ctx;
    const eye = c.player.eye;
    const n = Math.min(c.enemies.query(eye, swing.reach + d.step + 3, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestSurface = Infinity;
    let bestRadius = 0;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const surface = this.touch(e);
      if (surface < 0 || surface <= swing.reach || surface >= bestSurface) continue;
      if (this.blocked(eye, this.contact, this.body.radius)) continue;
      best = e;
      bestSurface = surface;
      bestRadius = this.body.radius;
    }
    if (!best) return;
    this.pull(best, d.stepSpeed, d.step / d.stepSpeed + 0.06, swing.reach - ARRIVE_INSIDE + bestRadius);
  }

  /**
   * The katana/claymore's running close-in: running at someone ahead, the swing carries the player to them. Standing still
   * it never fires, so a swing never reaches further than a step.
   */
  /** The energy blade's dash and lock find a body ENERGY.reach times as far. */
  private get reachMult(): number {
    return this.energy ? ENERGY.reach : 1;
  }

  private dash(swing: MeleeSwing): boolean {
    const D = this.kit.dash;
    const range = D.range * this.reachMult;
    const c = this.ctx;
    const player = c.player;
    const fwd = player.forward;
    const flat = this.vB.set(fwd.x, 0, fwd.z);
    if (flat.lengthSq() < 1e-6) return false;
    flat.normalize();
    if (player.velocity.dot(flat) < D.from) return false;
    const eye = player.eye;
    const n = c.enemies.query(eye, range, this.list) || 0;
    let best: EnemyInstance | null = null;
    let bestScore = 0;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const to = this.vA.subVectors(e.center, eye);
      const dist = to.length();
      if (dist < 1e-3 || dist > range) continue;
      const dot = to.dot(fwd) / dist;
      if (dot < D.cone) continue;
      const score = dot / dist;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (!best) return false;
    const radius = this.radiusOf(best);
    const to = this.vA.subVectors(best.center, eye);
    to.y = 0;
    const dist = to.length();
    const stop = swing.reach - ARRIVE_INSIDE + radius;
    if (dist <= stop + swing.reach * 0.25) return false;
    if (c.physics.raycast(eye, to.divideScalar(dist), dist - radius, CG.World)) return false;
    const e = this.energy;
    this.pull(best, D.speed * (e ? ENERGY.pull.speed : 1), D.seconds * (e ? ENERGY.pull.seconds : 1), stop, e ? MOVE.runSpeed : Infinity);
    c.camera.fovPunch(D.fov, 0.18);
    if (this.katana) {
      c.audio.play('katana_dash', { pitchJitter: 0.04 });
      this.show.sound('katana_dash');
    }
    return true;
  }

  /** The first game's lunge, for `?blade=old`: any swing, standing or not, pulls toward a target out to 10 m. */
  private lungeOld(): void {
    const c = this.ctx;
    const L = SWORD.lunge;
    const player = c.player;
    const eye = player.eye;
    const fwd = player.forward;
    const n = c.enemies.query(eye, L.range, this.list) || 0;
    let best: EnemyInstance | null = null;
    let bestScore = 0;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const to = this.vA.subVectors(e.center, eye);
      const d = to.length();
      if (d < 1e-3) continue;
      const dot = to.dot(fwd) / d;
      if (dot < L.cone) continue;
      const score = dot / d;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (!best) return;
    const to = this.vA.subVectors(best.center, eye);
    to.y = 0;
    const dist = to.length();
    if (dist <= L.stopShort) return;
    if (c.physics.raycast(eye, to.divideScalar(dist), dist, CG.World)) return;
    this.pull(best, L.speed, L.seconds, L.stopShort);
  }

  private pull(target: EnemyInstance, speed: number, seconds: number, stop: number, keep = Infinity): void {
    this.lungeTarget = target;
    this.lungeKeep = keep;
    this.lungeSpeed = speed;
    this.lungeSeconds = seconds;
    this.lungeLeft = seconds;
    this.lungeStop = stop;
    this.pulled = true;
    this.holdLunge(0);
  }

  /**
   * Ground friction takes a one-off shove back within a few ticks, about a meter of travel, so the pull is renewed every
   * frame and follows the target. Written to velocity because launch() would throw the player off the floor and end a slide.
   */
  private holdLunge(dt: number): void {
    const target = this.lungeTarget;
    if (!target) return;
    this.lungeLeft -= dt;
    const { player } = this.ctx;
    const to = this.vA.subVectors(target.center, player.eye);
    to.y = 0;
    const dist = to.length();
    if (!target.alive || this.lungeLeft <= 0 || dist <= this.lungeStop) {
      this.lungeTarget = null;
      const along = dist > 1e-4 ? player.velocity.dot(to.divideScalar(dist)) : 0;
      if (along > this.lungeKeep) player.velocity.addScaledVector(to, this.lungeKeep - along);
      return;
    }
    to.divideScalar(dist);
    // What is left over the time left, so a step arrives as its time runs out. The first game's lunge spread it over the
    // whole dash and never quite arrived; `?blade=old` keeps that.
    const over = BLADE_OLD && this.id === 'sword' ? this.lungeSeconds : Math.max(this.lungeLeft, 1 / 60);
    const want = Math.min(this.lungeSpeed, (dist - this.lungeStop) / over);
    const need = want - player.velocity.dot(to);
    if (need > 0) player.velocity.addScaledVector(to, need);
  }

  /** Forward surge applied on every fully charged heavy attack (`charge >= FULL_CHARGE_EPS`), katana and Claymore. */
  private startHeavyLunge(): void {
    const c = this.ctx;
    const player = c.player;
    const dir = this.heavyLungeDir.set(player.forward.x, 0, player.forward.z);
    if (dir.lengthSq() < 1e-6) dir.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    dir.normalize();
    const L = HEAVY_CHARGE_LUNGE;
    this.heavyLungeSpeed = L.speed;
    this.heavyLungeKeep = L.keep;
    this.heavyLungeEntry = Math.max(0, player.velocity.dot(dir));
    this.heavyLungeLeft = L.seconds;
    c.camera.fovPunch(L.fov, 0.14);
    this.tickHeavyLunge(0);
  }

  /**
   * Maintains the full-charge heavy's forward lunge velocity across `HEAVY_CHARGE_LUNGE.seconds` without
   * canceling slides/momentum, and brakes cleanly if a live enemy is directly ahead so you never phase through them.
   */
  private tickHeavyLunge(dt: number): void {
    if (this.heavyLungeLeft <= 0) return;
    this.heavyLungeLeft -= dt;
    const c = this.ctx;
    const player = c.player;
    const dir = this.heavyLungeDir;
    const along = player.velocity.dot(dir);

    const eye = player.eye;
    const checkRange = HEAVY_CHARGE_LUNGE.stopPad + 2.2;
    const n = Math.min(c.enemies.query(eye, checkRange, this.list) || 0, MAX_LIST);
    let blocked = false;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const to = this.vA.subVectors(e.center, eye);
      to.y = 0;
      const ahead = to.dot(dir);
      if (ahead <= 0) continue;
      const radius = this.radiusOf(e);
      const stop = HEAVY_CHARGE_LUNGE.stopPad + radius;
      if (ahead > stop) continue;
      const latSq = to.lengthSq() - ahead * ahead;
      if (latSq <= (radius + 0.45) * (radius + 0.45)) {
        blocked = true;
        break;
      }
    }

    if (blocked) {
      this.heavyLungeLeft = 0;
      const cap = Math.max(this.heavyLungeEntry, 2);
      if (along > cap) player.velocity.addScaledVector(dir, cap - along);
      return;
    }

    if (this.heavyLungeLeft <= 0) {
      this.heavyLungeLeft = 0;
      const cap = Math.max(this.heavyLungeEntry, this.heavyLungeKeep);
      if (along > cap) player.velocity.addScaledVector(dir, cap - along);
      return;
    }

    const need = this.heavyLungeSpeed - along;
    if (need > 0) player.velocity.addScaledVector(dir, need);
  }

  // -------------------------------------------------------------------------------------------
  // What a swing touches
  // -------------------------------------------------------------------------------------------

  private radiusOf(e: EnemyInstance): number {
    const r = (e as unknown as Balance).def?.radius;
    if (r === undefined) return BODY_RADIUS.fallback;
    return clamp(r * BODY_RADIUS.share, BODY_RADIUS.least, BODY_RADIUS.most);
  }

  private fillShape(swing: MeleeSwing, reach: number): void {
    const s = this.shape;
    s.reach = reach;
    s.arc = swing.arc;
    s.width = swing.width;
    s.thrust = swing.thrust === true;
    s.pointBlank = this.def.pointBlank;
    s.dip = REACH_DOWN;
    const f = this.frame;
    f.eye.copy(this.ctx.player.eye);
    f.forward.copy(this.ctx.player.forward);
    f.sweep.copy(this.sweepDir);
    if (this.aimAt?.alive) {
      // Locked on: the swing goes at him, wherever the crosshair has drifted.
      f.forward.subVectors(this.aimAt.center, f.eye).normalize();
      sweepDirection(f.forward, swing.sweep[0], swing.sweep[1], f.sweep);
    } else if (swing.move === 'spin') {
      f.forward.y = 0;
      if (f.forward.lengthSq() < 1e-6) f.forward.crossVectors(this.sweepDir, UP);
      f.forward.normalize();
    }
  }

  /** Meters from the eye to where the current shape meets `e`, or -1. Leaves the struck point in `contact`. */
  private touch(e: EnemyInstance): number {
    const b = this.body;
    b.base.copy(e.position);
    // `downed` also means gore holds a body still on its feet (stumbling or catching its balance): that one is full height.
    const low = (e as unknown as Balance).downed === true && this.ctx.gore.downed?.(e.char)?.standing !== true;
    b.height = low ? Math.min(DOWNED_HEIGHT, e.char.rig.height) : e.char.rig.height;
    b.radius = this.radiusOf(e);
    return swingTouches(this.shape, this.frame, b, this.contact);
  }

  /** A wall between the eye and the near side of the body. */
  private blocked(eye: THREE.Vector3, at: THREE.Vector3, radius: number): boolean {
    const dir = this.vC.subVectors(at, eye);
    const dist = dir.length();
    if (dist < 1e-3) return false;
    dir.divideScalar(dist);
    return this.ctx.physics.raycast(eye, dir, Math.max(0.05, dist - radius), CG.World) !== null;
  }

  private swingScan(): void {
    const swing = this.swing;
    const row = WEAPONS[this.id];
    const n = this.hitCount;
    const k = this.killCount;
    const a = this.armorHitCount;
    const source = this.special ? `${this.id}_${this.special}` : this.id;
    const damage = row.damage * swing.mult * this.meleeMult();
    const canMultiSlash = this.katana && !swing.thrust && this.special !== 'flurry' && this.special !== 'stab';
    const heldHits = canMultiSlash ? this.scanHeldSlices(damage, source) : 0;
    if (this.id === 'sword' && BLADE_OLD) this.scanCone(SWORD.reach, SWORD.halfArc, damage, source, row.force);
    else {
      this.fillShape(swing, swing.reach);
      this.scan(damage, source);
    }
    if (this.special !== 'flurry' && this.killCount === k) this.scanCorpses(damage, source);
    // Prevent the same killing swing from immediately re-cutting a body it just killed on remaining live frames.
    if (canMultiSlash && this.killCount > k && this.ctx.gore.queryHeldSlices) {
      const fresh = this.ctx.gore.queryHeldSlices(this.ctx.player.eye, this.ctx.player.forward, swing.reach + 2, -1) ?? [];
      for (let i = 0; i < fresh.length; i++) {
        const h = fresh[i]!;
        if (h.cuts === 1 && !this.struckHeld.includes(h.handle)) this.struckHeld.push(h.handle);
      }
    }
    // Baseball-bat any live grenade in the swing arc back down the crosshair.
    const batted = this.combat.batGrenade?.(this.ctx.player.eye, this.ctx.player.forward, Math.max(3.6, swing.reach + 1.4));
    if (batted) {
      this.ctx.audio.play('metal_clang', { position: batted, pitch: 1.28, volume: 0.95 });
      this.ctx.fx.sparks(batted, this.ctx.player.forward, 18);
      this.ctx.camera.kick(-0.028, 0.015, -0.02);
      this.combat.feel.stop(0.045, true);
      this.ctx.hud.hitMarker('armor');
      this.ctx.hud.callout?.('GRENADE DEFLECTED');
    }
    const flurry = this.flurryOn;
    if (this.hitCount === n) {
      if (heldHits > 0 && !flurry) this.combat.feel.stop(0.028, true);
      return;
    }
    const kills = this.killCount - k;
    const armorHits = this.armorHitCount - a;
    const hitsNow = this.hitCount - n;
    const extra = hitsNow - 1;
    const stop = (kills > 0 ? swing.killStop : swing.hitStop) + extra * STOP_PER_EXTRA;
    if (!flurry) this.combat.feel.stop(Math.min(stop, STOP_MAX), true);
    // Only on contact, and only once per swing: this restraint is what makes the heavy attacks land.
    if (n === 0) this.combat.feel.shake(swing.shake);
    this.ctx.hud.hitMarker(kills > 0 ? 'kill' : armorHits >= hitsNow ? 'armor' : 'body');
  }

  /** Lets melee swings slash, scrape, dent, and tear armor plates off dead bodies on the ground. */
  private scanCorpses(damage: number, source: string): void {
    const c = this.ctx;
    if (!c.gore.raycastCorpses || !c.gore.damageCorpse) return;
    const swing = this.swing;
    const row = WEAPONS[this.id];
    const type: DamageType = swing.type ?? this.def.type;
    const blunt = type === 'melee';
    const eye = c.player.eye;
    const fwd = c.player.forward;
    const reach = swing.reach + 0.55;
    const offsets = swing.thrust ? [0] : [0, 0.28, -0.28];
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i]!;
      const ray = this.vB.copy(fwd);
      if (off !== 0) ray.addScaledVector(this.sweepDir, off).normalize();
      const hit = c.gore.raycastCorpses(eye, ray, reach, true);
      if (!hit || this.struckCorpses.includes(hit.handle)) continue;
      if (this.blocked(eye, hit.point, 0.15)) continue;
      if (swing.thrust && !this.struck.length) this.tip.copy(hit.point);
      this.struckCorpses.push(hit.handle);
      const dmg = this.corpseDmg;
      dmg.amount = damage;
      dmg.type = type;
      dmg.point.copy(hit.point);
      dmg.dir.copy(this.sweepDir).multiplyScalar(0.7).add(ray).normalize();
      dmg.force = swing.force ?? row.force;
      dmg.source = source;
      dmg.region = hit.region;
      dmg.bone = hit.bone;
      dmg.surface = hit.surface;
      dmg.severMult = blunt ? 0 : severPower(this.modifiers, row.canSever ? (swing.sever ?? row.severMult) : 0);
      dmg.vaporize = this.energy || undefined;
      dmg.slicePlaneNormal = type === 'slash' && !swing.thrust ? this.planeNormal : undefined;
      dmg.armour = row.armour;
      dmg.pierces = swing.thrust && this.greatBlade ? true : undefined;
      dmg.armorPiercing = dmg.pierces;
      dmg.from = eye;
      const hitArmor = hit.surface !== undefined && hit.surface.part !== -1;
      c.gore.damageCorpse(hit, dmg);
      // A direct thrust into a downed body uses the same blade plane, without taking a second hold.
      if (!hitArmor && swing.thrust && type === 'slash' && !this.hitCount && !this.sunk.depth) {
        this.sink(swing.sinkHit ?? STAB_SINK.hit, swing.sinkHold ?? STAB_SINK.hold);
      }
      if (this.id === 'fists' && !this.touched) this.punchSound(hit.point, hitArmor ? this.def.armourSound : undefined);
      this.meet(hitArmor ? 'hard' : 'flesh');
      if (type === 'slash' && !this.energy && !hitArmor) {
        this.stainActiveSlashes(hit.point);
        if (this.katana) this.sheath.markBloody(false);
      }
      if (hitArmor) {
        c.fx.sparks(hit.point, this.sweepDir, this.def.sparks + 6, 0xfff2cc);
        if (this.id !== 'fists') c.audio.play(this.def.armourSound, { position: hit.point, pitchJitter: 0.08 });
      }
    }
  }

  /** Local follow-up katana slashes against held pre-spray sliced bodies (no combat.strike, zero co-op wire traffic). */
  private scanHeldSlices(damage: number, source: string): number {
    const c = this.ctx;
    if (!c.gore.queryHeldSlices || !c.gore.addSliceCut) return 0;
    const flurry = this.flurryOn;
    const eye = c.player.eye;
    const fwd = c.player.forward;
    const minDot = this.special === 'tornado' ? -1 : Math.max(-0.2, Math.cos(Math.min(Math.PI, this.swing.arc * 0.65)));
    const reach = flurry ? Math.max(this.swing.reach + 0.35, 3.8) : this.swing.reach + 0.35;
    const targets = c.gore.queryHeldSlices(eye, fwd, reach, minDot) ?? [];
    let hits = 0;
    const energy = this.energy;
    const force = this.swing.force ?? WEAPONS[this.id].force;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]!;
      if (this.struckHeld.includes(t.handle)) continue;
      if (this.blocked(eye, t.center, t.radius * 0.6)) continue;
      const dist = eye.distanceTo(t.center);
      const cutPt = this.cutPtScratch;
      if (flurry) {
        cutPt.copy(eye).addScaledVector(fwd, dist).sub(t.center);
        const maxOff = t.radius * 0.72;
        if (cutPt.lengthSq() > maxOff * maxOff) cutPt.setLength(maxOff);
        cutPt.add(t.center);
      } else {
        const aimY = clamp(eye.y + fwd.y * dist, t.center.y - t.radius * 0.72, t.center.y + t.radius * 0.72);
        cutPt.set(t.center.x, aimY, t.center.z);
      }
      const info: DamageInfo = {
        amount: damage,
        type: 'slash',
        point: cutPt.clone(),
        dir: this.sweepDir.clone(),
        force,
        source,
        vaporize: energy || undefined,
        slicePlaneNormal: this.planeNormal.clone(),
      };
      let added = c.gore.addSliceCut(t.handle, cutPt, this.planeNormal, info);
      if (!added && flurry && t.cuts < t.maxCuts) {
        // Repeated swings in the 3-hit chain share sweep angles; tilt the plane around the view ray and shift
        // slightly across the torso so every swing that crosses him carves a fresh cut line (caps still enforced inside).
        const angle = (((t.cuts * 41) % 130) - 65) * (Math.PI / 180);
        const altNormal = this.vD.copy(this.planeNormal).applyAxisAngle(fwd, angle).normalize();
        const shift = ((t.cuts % 2 === 0 ? 1 : -1) * (0.06 + (t.cuts % 3) * 0.045));
        cutPt.copy(t.center).addScaledVector(altNormal, clamp(shift, -t.radius * 0.6, t.radius * 0.6));
        info.point.copy(cutPt);
        info.slicePlaneNormal?.copy(altNormal);
        added = c.gore.addSliceCut(t.handle, cutPt, altNormal, info);
      }
      if (!added) continue;
      this.struckHeld.push(t.handle);
      hits++;
      c.audio.play(this.contactSound(energy, true), {
        position: cutPt,
        pitch: flurry ? 1 : undefined,
        pitchJitter: flurry ? 0 : 0.05,
        unaffectedByTime: flurry || undefined,
      });
      const layerId = this.slashLayerSound(energy, false);
      if (layerId) {
        c.audio.play(layerId, {
          position: cutPt,
          pitch: flurry ? 1 : undefined,
          pitchJitter: flurry ? 0 : 0.05,
          unaffectedByTime: flurry || undefined,
        });
      }
      this.contactShake(false);
      this.meet('kill');
      if (!energy) {
        this.stainActiveSlashes(cutPt);
        c.viewmodel.spatter?.(cutPt, 0.5, false);
      }
    }
    return hits;
  }

  /** Every body the current shape touches and the eye can see, struck once a swing. */
  private scan(damage: number, source: string, force?: number): void {
    const c = this.ctx;
    const eye = c.player.eye;
    const n = Math.min(c.enemies.query(eye, this.shape.reach + 3, this.list) || 0, MAX_LIST);
    this.slicesLeft = MAX_SLICES_PER_FRAME;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || this.struck.includes(e)) continue;
      if (this.touch(e) < 0) continue;
      const radius = this.body.radius;
      if (this.blocked(eye, this.contact, radius)) continue;
      const dir = this.vB.subVectors(this.contact, eye);
      const dist = dir.length();
      if (dist > 1e-3) dir.divideScalar(dist);
      else dir.copy(c.player.forward);
      this.struck.push(e);
      this.strike(e, this.contact, dir, damage, source, force);
    }
  }

  /** The first game's test, for `?blade=old`: the nearest point of the body inside a cone from the eye. */
  private scanCone(reach: number, halfArc: number, damage: number, source: string, force: number): void {
    const c = this.ctx;
    const eye = c.player.eye;
    const fwd = c.player.forward;
    const cos = Math.cos(halfArc);
    const n = Math.min(c.enemies.query(eye, reach + 2.5, this.list) || 0, MAX_LIST);
    const near = this.vA;
    const top = this.vD;
    const dir = this.vB;
    this.slicesLeft = MAX_SLICES_PER_FRAME;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || this.struck.includes(e)) continue;
      top.copy(e.position);
      top.y += e.char.rig.height;
      closestOnSegment(eye, e.position, top, near);
      const dist = eye.distanceTo(near);
      if (dist > reach + OLD_BODY_RADIUS) continue;
      dir.subVectors(near, eye);
      if (dist > 1e-3) dir.divideScalar(dist);
      else dir.copy(fwd);
      if (dist > OLD_POINT_BLANK && clamp(dir.dot(fwd), -1, 1) < cos) continue;
      if (c.physics.raycast(eye, dir, dist, CG.World)) continue;
      this.struck.push(e);
      this.contact.copy(near);
      this.strike(e, this.contact, dir, damage, source, force);
    }
  }

  /** Cannot defend itself: struck from behind, reeling, falling, down or getting up. Read off the real enemy when there is one. */
  private openTo(e: EnemyInstance, dir: THREE.Vector3, behind: number): boolean {
    const b = e as unknown as Balance;
    if ((b.stagger ?? 0) > 0 || b.downed === true || (b.rising ?? 0) > 0 || (b.fallIn ?? 0) > 0) return true;
    // Its facing is +Z turned by yaw. The strike going the way it faces is a strike in the back.
    const fx = Math.sin(e.yaw);
    const fz = Math.cos(e.yaw);
    const flat = Math.hypot(dir.x, dir.z);
    if (flat < 1e-4) return false;
    return (dir.x * fx + dir.z * fz) / flat >= behind;
  }

  /**
   * One body struck. Which part: a ray from the eye at the point the swing met it. A blade counts a head as the chest, as a
   * sword cut always has; a club lands where it lands, and the reactions and wounds take it from there.
   */
  private strike(e: EnemyInstance, near: THREE.Vector3, dir: THREE.Vector3, damage: number, source: string, force?: number): void {
    const c = this.ctx;
    const d = this.def;
    const swing = this.swing;
    const row = WEAPONS[this.id];
    const eye = c.player.eye;
    const type: DamageType = swing.type ?? d.type;
    const blunt = type === 'melee';
    const ray = this.vD.copy(dir);
    let hit: ReturnType<Ctx['gore']['raycastCharacter']> = null;
    if (blunt && !swing.thrust) {
      // A club's flat swing comes in from the side: at the arm on that side, then the middle if the ray passes the body.
      const right = this.vC.set(-dir.z, 0, dir.x);
      if (right.lengthSq() > 1e-8) {
        right.normalize();
        const across = -this.sweepDir.dot(right) * this.radiusOf(e);
        for (let i = 0; i < SIDE_BLOW.length && !hit; i++) {
          const side = this.vA.copy(near).addScaledVector(right, across * SIDE_BLOW[i]!).sub(eye);
          const reach = side.length();
          if (reach > 1e-3) hit = c.gore.raycastCharacter(e.char, eye, side.divideScalar(reach), reach + 1.5, true);
        }
      }
    }
    // The flurry's stabs each go in at their own place on him (FLURRY_SPREAD), so each pokes its own hole.
    let flurryHit = false;
    let crosshairHit = false;
    if (!hit && this.special === 'flurry' && this.greatBlade) {
      hit = this.flurryAim(e);
      flurryHit = hit !== null;
    }
    hit ??= c.gore.raycastCharacter(e.char, eye, ray, eye.distanceTo(near) + 1.5, true);
    // The katana/claymore thrust goes down the crosshair: where the ray to the swing's contact missed him (it can pass beside a
    // narrow waist), the crosshair's own line finds what the blade went into (the stab's hole needs its bone, gore/stabHole.ts).
    if (!hit && swing.thrust && this.greatBlade) {
      hit = c.gore.raycastCharacter(e.char, eye, c.player.forward, eye.distanceTo(near) + 1.5, true);
      crosshairHit = hit !== null;
    }
    let region: GoreRegion | undefined = hit?.region;
    let bone = hit?.bone;
    const bladeThrust = swing.thrust === true && this.greatBlade;
    const hitHelmetPlate = hit?.surface !== undefined && hit.surface.part >= 0 && region === 'head';
    // The cleave goes through the man, not the arm in its way. Blade thrusts preserve head/neck vitals for carotid impales,
    // and direct strikes on a helmet plate stay on the head so the helmet scrapes, dents, and pops off.
    if (!hit || (region === 'head' && !d.heads && !bladeThrust && !hitHelmetPlate) || this.special === 'cleave') {
      region = 'chest';
      bone = undefined;
    }
    let amount = damage;
    if (d.bonus && this.openTo(e, dir, d.bonus.behind)) amount *= d.bonus.mult;

    const point = hit ? hit.point : near;
    const o = this.combat.strikeOptions(type, source);
    if (this.drawingSlash) o.trick = 'draw';
    else if (this.greatBlade && this.swing.move === 'heavyThrust') o.trick = this.claymore ? 'claymoreThrust' : 'thrust';
    o.force = force ?? swing.force ?? row.force;
    // The flurry holds him on the blade (FLURRY_SINK): stabs 1 to N-1 push nothing, and the last lets a man it does not kill go
    // toward the player, the way the blade comes out. A kill is held and thrown off by the pull-out (flurryPull).
    const flurry = this.special === 'flurry' && this.greatBlade;
    const lastJab = flurry && this.jab === this.kit.flurryStabs - 1;
    const release = lastJab && e.health > amount;
    if (flurry) o.force = release ? FLURRY_SINK.release : FLURRY_SINK.force;
    if (bladeThrust) {
      o.pierces = true;
      o.headshotMult = swing.headshotMult ?? KATANA_STAB_HEADSHOT_MULT;
    } else {
      o.headshotMult = row.headshotMult;
    }
    const sever = swing.sever ?? row.severMult;
    // A blow takes nothing off, Butcher or not: a club breaks what it lands on. A blade under Butcher takes everything.
    o.severMult = blunt ? 0 : severPower(this.modifiers, row.canSever ? sever : 0);
    o.charge = d.armour;
    o.quiet = true;
    this.burn(o);
    // A stab goes in, it does not split: the body comes off the blade whole.
    if (d.slices && this.slicesLeft > 0 && !swing.thrust) o.slicePlaneNormal = this.planeNormal;
    else if (d.beheads && type === 'slash' && region === 'head' && this.neckOf(e)) {
      // An edge on the head takes it at the neck: the cut goes across the neck, whichever way the swing went.
      o.slicePlaneNormal = this.neckNormal;
      point.copy(this.neck);
    }
    // The push goes along the blade, so a sideways cut throws the body sideways. For blade thrusts it follows the blade's
    // own line (`flD` for a flurry aim, `forward` for a crosshair fallback, else `ray`), so when a stab crosses an arm into
    // the torso both holes are bored along the exact same line.
    const push = swing.thrust && (this.greatBlade || this.id === 'fists')
      ? this.push.copy(flurryHit && this.flD.dot(dir) > 0.5 ? this.flD : crosshairHit ? c.player.forward : ray)
      : this.push.copy(this.sweepDir).multiplyScalar(0.7).add(dir).normalize();
    // Through both: a flurry stab whose line crosses an arm before reaching the torso bores the arm too; a single stab that
    // meets an arm with the torso behind it along its line bores the torso too. Tested on the pre-hit pose.
    let pairHit = false;
    if (this.greatBlade && swing.thrust && !o.vaporize && !e.machine) {
      if (flurryHit) pairHit = stabArmCrossing(e.char, eye, this.flD, this.flHit.distance, this.flPair);
      else if (this.special === 'stab' && isArmStabBone(bone)) pairHit = stabTrunkBehind(e.char, point, push, STAB_THROUGH_REACH, this.flPair);
    }
    // Test the visible line before damage can move or dismember the victim. A wide melee sweep alone
    // must not cut the blade short in empty air.
    const onBlade = swing.thrust === true && (this.greatBlade || this.id === 'knife') &&
      (crosshairHit || !!c.gore.raycastCharacter(e.char, eye, c.player.forward, eye.distanceTo(near) + 1.5));
    if (swing.thrust && this.struck.length === 1) this.tip.copy(point);
    const res = this.combat.strike(e, point, this.vD.copy(dir).negate(), push, bone, region, amount, o, hit?.surface);
    this.hitCount++;
    if (this.greatBlade) this.contactShake(toldKill(res));

    if (res.blocked) {
      this.armorHitCount++;
      c.fx.sparks(point, this.vD, d.sparks + 10, 0xfff2cc);
      c.fx.sparks(point, this.sweepDir, d.sparks + 6, 0xffd27d);
      this.hardImpact(point, d.armourSound, 0.08);
      return;
    }
    if (res.killed) {
      this.killCount++;
      if (o.slicePlaneNormal) this.slicesLeft--;
      // The flurry has no fling: its kill is held on the blade and comes off with the last stab's pull-out (flurryPull).
      if (swing.fling) this.fling(e, push, swing.fling);
    } else if (res.killSoon) this.killCount++;
    if (!res.killed && swing.fling && isGuest(c)) {
      // A co-op guest's enemy dies on the host's word: the body is thrown when that comes, if it comes soon.
      const way = push.clone();
      const strength = swing.fling;
      const until = c.time.realElapsed + LATE_FLING;
      c.coop.world.whenKilled(e, body => { if (c.time.realElapsed < until) this.fling(body, way, strength); });
    }
    if (e.machine) {
      c.fx.sparks(point, this.vD, d.sparks, 0xfff2cc);
      this.hardImpact(point, d.machine, 0.06);
      return;
    }
    const killed = toldKill(res);
    const first = !this.touched;
    this.meet(killed ? 'kill' : 'flesh');
    if (onBlade && e.char.root) c.viewmodel.setStabBody?.(e.char.root, 1, point, e.char.bones[hit?.bone ?? -1]);
    if (type === 'slash' && !o.vaporize) this.stainActiveSlashes(point);
    if (this.katana) {
      this.sheath.markBloody(o.vaporize === true);
      // The katana: a steel bite on a hit, a cut through on a kill, a dry sear for the energy blade. Its teammates hear the
      // first of a swing from it (the hit sounds are this screen's own). A kill that cuts the body in two is heard from gore
      // as it parts (gore/index.ts `slice`), on every screen.
      // A stab is the owner's chop and the pull-out after it (catalog `katana_stab_in_out`): the blade no longer stays in the
      // body, so its coming out is heard here. The flurry's stabs 1 to 5 are the chop alone (`katana_flurry_hit`), and its last
      // the chop and the one pull-out (owner, 2026-12-06): six pairs 0.09 s apart ran together into one smear. Each of the
      // flurry's stabs is told to the teammates, not only the swing's first.
      const stab = swing.thrust === true;
      const chopOnly = flurry && !lastJab;
      const sliced = killed && o.slicePlaneNormal && !o.vaporize;
      const id = sliced ? (stab && !chopOnly ? 'katana_stab_out' : null) : this.contactSound(o.vaporize === true, killed, stab, chopOnly);
      if (id) {
        c.audio.play(id, { position: point, pitchJitter: 0.04 });
        if (first || (flurry && this.toldJab !== this.jab)) this.show.sound(id);
        this.toldJab = this.jab;
        if (lastJab && stab) this.fl.heard = true;
      }
      const layerId = this.slashLayerSound(o.vaporize === true, stab);
      if (layerId) {
        c.audio.play(layerId, { position: point, pitchJitter: 0.04 });
      }
      this.sinkInto(e, onBlade, point, killed, o.vaporize === true);
      if (pairHit) {
        const pairDir = flurryHit ? this.flD : push;
        stabLivingAt(c, e.char, this.flPair.point, pairDir, amount, this.flPair.bone, flurry ? 'sword_flurry' : 'sword_stab', eye);
        this.show.stab(this.flPair.point, pairDir, amount, this.flPair.bone, e.uid);
      }
    } else if (this.claymore) {
      // The Claymore: a deep chopping bite on non-bisecting hits and thrusts; instant bisections play `claymore_chop_bisect`
      // + `blood_spill` from GoreSystem.slice() on every screen so we never double-trigger on top of a chop-apart.
      const stab = swing.thrust === true;
      const sliced = killed && !!o.slicePlaneNormal && !o.vaporize;
      if (!sliced) {
        const id = d.flesh;
        c.audio.play(id, { position: point, pitchJitter: 0.04 });
        if (first || (flurry && this.toldJab !== this.jab)) this.show.sound(id);
        this.toldJab = this.jab;
        if (lastJab && stab) this.fl.heard = true;
      }
      this.sinkInto(e, onBlade, point, killed, false);
      if (pairHit) {
        const pairDir = flurryHit ? this.flD : push;
        stabLivingAt(c, e.char, this.flPair.point, pairDir, amount, this.flPair.bone, flurry ? 'greatsword_flurry' : 'greatsword_stab', eye);
        this.show.stab(this.flPair.point, pairDir, amount, this.flPair.bone, e.uid);
      }
    } else if (this.id === 'fists') {
      if (first) this.punchSound(point);
    } else {
      if (this.id === 'knife' && onBlade) this.sink(killed ? swing.sinkKill! : swing.sinkHit!, swing.sinkHold!);
      // The first game's stack for a blade: a blade, a blade and a body, every one of them on every enemy touched.
      c.audio.play(d.flesh, { position: point, pitchJitter: 0.04 });
      if (type === 'slash' && res.killed) c.audio.play('flesh_slice', { position: point });
    }
    if (type === 'slash') {
      if (o.vaporize) this.sear(point, push);
      else {
        // One entry burst per thrust, even when the blade crosses an arm on the way in.
        if (swing.thrust) this.stabSpray(e, point, this.greatBlade ? push : dir, bone);
        if (bladeThrust) {
          c.fx.bloodSpray?.(this.vA.copy(point).addScaledVector(dir, 0.3), dir, res.killed ? (this.claymore ? 1.35 : 1.1) : 0.75);
          if (region === 'head') {
            c.fx.bloodJet(point, this.vD.copy(dir).negate(), res.killed ? 1.3 : 0.85);
          }
        } else {
          c.fx.bloodHit(point, push, res.killed ? (this.claymore ? 2.1 : 1.65) : (this.claymore ? 1.65 : 1.45));
          if (res.killed && d.slices) c.fx.bloodJet(point, push, this.claymore ? 1.35 : 1);
          // Immediate crimson puff + directional arc spray on frame 0 so non-killing katana light slashes feel responsive.
          c.fx.bloodPuff?.(point, this.sweepDir, res.killed ? 0.75 : 0.55, this.claymore ? 1.15 : 0.95, 'bullet');
          c.fx.bloodSpray?.(point, swing.thrust ? dir : this.sweepDir, res.killed ? (this.claymore ? 1.55 : 1.25) : (this.claymore ? 1.25 : 1.1));
        }
      }
    } else {
      // A blow: little blood, a lot of weight. The bone, if one goes, is gore's sound.
      c.fx.bloodHit(point, push, res.killed ? 0.8 : 0.45);
      if (region === 'head') c.audio.play('head_thud', { position: point, pitchJitter: 0.06 });
    }
  }

  /** The blade met a body (hitShake): a little shake and a jolt against the swing, more on a kill and the cleave. */
  private contactShake(killed: boolean): void {
    const H = this.kit.hitShake;
    const cleave = this.special === 'cleave';
    this.combat.feel.shake(cleave ? H.cleave : killed ? H.kill : H.hit);
    const k = cleave ? H.kick.cleave : killed ? H.kick.kill : H.kick.hit;
    const [sx, sy] = this.swing.sweep;
    this.ctx.camera.kick(-k * (0.5 + 0.5 * Math.abs(sy)), -k * sx, 0);
  }

  /**
   * The flurry's stab at living `e`: this stab's place on the front of his trunk (FLURRY_SPREAD, trunkAim), the blade going
   * in there through whatever is in front of it (his rifle arm across his chest took two of six, and a line to the place
   * meets his curved front higher or lower than the place, two places ran to 5 cm apart). Null for a body with no humanoid
   * trunk (a machine, a hound): its line is the swing's.
   */
  private flurryAim(e: EnemyInstance): ReturnType<Ctx['gore']['raycastCharacter']> {
    return this.trunkAim(e.char, this.jab, this.flHit) ? this.flHit : null;
  }

  /**
   * Stab `j`'s place on the front of `char`'s trunk (FLURRY_SPREAD round his chest bone, square to the line from the eye):
   * its point, bone (chest, spine or hips by its height), region and normal in `out`, the line from the eye to it in `flD`.
   * False for a body with no humanoid trunk.
   */
  private trunkAim(char: CharacterInstance, j: number, out: CapsuleHit): boolean {
    const rig = char.rig.bones;
    if (rig[HB.chest]?.name !== 'chest' || rig[HB.spine]?.name !== 'spine') return false;
    const eye = this.ctx.player.eye;
    const centre = this.flE.setFromMatrixPosition(char.bones[HB.chest]!.matrixWorld);
    const chestY = centre.y;
    const spineY = this.flA.setFromMatrixPosition(char.bones[HB.spine]!.matrixWorld).y;
    const [x, y] = FLURRY_SPREAD[Math.min(Math.max(j, 0), FLURRY_SPREAD.length - 1)]!;
    const fwd = this.flA.subVectors(centre, eye).normalize();
    const right = this.flB.crossVectors(fwd, UP);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = this.flC.crossVectors(right, fwd).normalize();
    centre.addScaledVector(right, x).addScaledVector(up, y);
    const bone = centre.y >= chestY ? HB.chest : centre.y >= spineY ? HB.spine : HB.hips;
    const line = this.flD.subVectors(centre, eye);
    out.distance = line.length() - (rig[bone]!.hit?.radius ?? 0.15) * 0.95;
    line.normalize();
    out.point.copy(eye).addScaledVector(line, out.distance);
    out.normal.copy(line).negate();
    out.bone = bone;
    out.region = rig[bone]!.region;
    out.surface = undefined;
    return true;
  }

  /** The katana's sound on a body: a dry sear for the energy blade, the cut through on a kill, the steel's bite on a hit. */
  private contactSound(vaporize: boolean, killed: boolean, stab = false, chopOnly = false): string {
    if (!this.katana) return this.def.flesh;
    if (vaporize) return 'katana_energy_sear';
    if (stab && chopOnly) return killed ? 'katana_flurry_hit_kill' : 'katana_flurry_hit';
    if (stab) return killed ? 'katana_stab_in_out_kill' : 'katana_stab_in_out';
    return killed ? 'katana_slice_kill' : this.def.flesh;
  }

  /**
   * Additional landed-slash SFX layered ON TOP of existing contact/kill/slice sounds (never replaces them).
   * Returns null for non-katana melee, energy-blade cauterization, or thrusts/stabs.
   */
  private slashLayerSound(vaporize: boolean, stab: boolean, tier?: 'light' | 'heavy' | 'charged'): string | null {
    if (!this.katana || vaporize || stab) return null;
    const t = tier ?? (
      (this.special === 'heavy' && this.heavyReleaseCharge >= 0.65) || this.special === 'cleave'
        ? 'charged'
        : this.special === 'heavy' || this.special === 'tornado' || this.special === 'wave' || this.drawingSlash
          ? 'heavy'
          : 'light'
    );
    return t === 'charged'
      ? 'katana_slash_charged_hit'
      : t === 'heavy'
        ? 'katana_slash_heavy_hit'
        : 'katana_slash_light_hit';
  }

  /**
   * A stab, or one of the flurry's, gone into a body: the end of the blade is hidden in it (SINK). Only when the blade's line
   * on screen, the crosshair, meets that body: a stab locked on to a man off to the side would look cut off in mid-air.
   */
  private sinkInto(e: EnemyInstance, seen: boolean, point: THREE.Vector3, killed: boolean, vaporize: boolean): void {
    if (this.special !== 'stab' && this.special !== 'flurry') return;
    // The stab runs most of the blade in and pulls it out (stabSink.ts); the flurry's stabs each a short way (flurryIn). The
    // flurry holds him and pulls out of him whether or not the crosshair meets him: only its sink needs that.
    if (this.special === 'flurry') this.flurryIn(e, point, killed, vaporize, seen);
    else if (seen) this.sinkStab(e, point, killed, vaporize);
  }

  /**
   * One of the flurry's stabs went into `e` (FLURRY_SINK): he is the man on the blade now, a body it kills is held on it
   * (holdOn) to the last stab's pull-out, and when the crosshair's line meets him (`seen`) stabs 1 to N-1 sink the blade a short
   * way and the last keeps SINK's.
   */
  private flurryIn(e: EnemyInstance, point: THREE.Vector3, killed: boolean, vaporize: boolean, seen: boolean): void {
    const f = this.fl;
    if (f.enemy !== e) f.killed = false;
    f.stuck = true;
    f.enemy = e;
    f.vaporize = vaporize;
    f.point.copy(point);
    f.offset.subVectors(point, e.position);
    f.dist = Math.max(0.4, point.distanceTo(this.ctx.player.eye));
    if (!this.hold.on) this.holdOn(e, killed, vaporize);
    const dead = killed || f.killed;
    f.seen = seen;
    if (!seen) f.jab = -1;
    else if (this.jab === this.kit.flurryStabs - 1) this.sink(dead ? SINK.kill : SINK.hit, SINK.pull.flurry);
    else {
      f.jab = this.jab;
      f.depth = dead ? FLURRY_SINK.kill : FLURRY_SINK.hit;
      this.driveSink();
    }
  }

  /**
   * The energy blade's strike (ENERGY): its kills are vaporized, a slice's halves too, and it goes through plates.
   */
  private burn(o: StrikeOptions): void {
    if (!this.energy) return;
    o.vaporize = true;
    o.charge = ENERGY.armour;
  }

  /** A cauterized cut: a spit of light and embers where the blood would be. */
  private sear(at: THREE.Vector3, dir: THREE.Vector3): void {
    this.ctx.fx.sparks(at, dir, 8, ENERGY_GLOW);
    this.ctx.fx.embers(at, 4, 0.25);
  }

  /** The neck of a body, and the line from it to the head: where a beheading cut goes. False for a body with no head left. */
  private neckOf(e: EnemyInstance): boolean {
    const info = rigInfo(e.char.rig);
    const neck = info.severBone.get('head');
    if (neck === undefined || e.char.severed.has('head')) return false;
    const headBone = info.children[neck]?.[0] ?? neck;
    const bones = e.char.bones;
    this.neck.setFromMatrixPosition(bones[neck]!.matrixWorld);
    this.neckNormal.setFromMatrixPosition(bones[headBone]!.matrixWorld).sub(this.neck);
    if (this.neckNormal.lengthSq() < 1e-6) this.neckNormal.copy(UP);
    this.neckNormal.normalize();
    this.neck.addScaledVector(this.neckNormal, 0.03);
    return true;
  }

  /** Throws a body the face of the spade killed, the way a blast throws one, from just behind it along the swing. */
  private fling(e: EnemyInstance, push: THREE.Vector3, strength: number): void {
    const at = this.vC.copy(e.center).addScaledVector(push, -FLING_BACK);
    at.y -= 0.3;
    this.ctx.physics.radialImpulse(at, FLING_RADIUS, strength);
  }

  private hardImpact(point: THREE.Vector3, id: string, pitchJitter: number): void {
    if (this.id === 'fists') {
      if (!this.touched) this.punchSound(point, id);
    } else {
      this.ctx.audio.play(id, { position: point, pitchJitter });
      if (this.greatBlade) this.show.sound(id);
    }
    this.meet('hard');
  }

  /** Keep the local crack centered even when the victim is already passing the camera. */
  private punchSound(point: THREE.Vector3, id = this.def.chain.includes(this.swing) ? this.def.flesh : 'fist_heavy'): void {
    this.ctx.audio.play(id, { pitchJitter: 0.05 });
    this.show.sound(id, 1, point);
  }

  /** A swing that finds no body but does find a wall within its reach leaves a mark and bites back. */
  private wallHit(): void {
    if (this.hitCount > 0 || this.struckHeld.length > 0) return;
    const c = this.ctx;
    const eye = c.player.eye;
    const d = this.def;
    const reach = this.id === 'sword' && BLADE_OLD ? 3.2 : this.swing.reach + 0.2;
    const wall = c.physics.raycast(eye, c.player.forward, reach, CG.World);
    if (!wall) return;
    const row = WEAPONS[this.id];
    c.world.objects?.damageExplosive(wall.collider, row.damage * this.swing.mult * this.meleeMult(), this.id, wall.point);
    if (this.id === 'fists') {
      c.fx.dust?.(wall.point, wall.normal, 0.4);
      if (this.touched) return;
      this.punchSound(wall.point, d.wall);
      this.combat.feel.stop(this.swing.hitStop, true);
      this.combat.feel.shake(this.swing.shake * 0.75);
      this.meet('hard');
      return;
    }
    const decalScale = this.id === 'knife' ? 0.5 : this.claymore ? 1.35 : 1;
    const size = d.wallDecal === 'slash' ? rand(0.9, 1.3) * decalScale : rand(0.35, 0.5);
    c.render.decals.add(d.wallDecal, wall.point, wall.normal, size, Math.atan2(this.sweepDir.y, this.sweepDir.x));
    c.fx.sparks(wall.point, wall.normal, d.sparks, 0xfff2cc);
    // The katana/claymore wall bite is levelled in the catalogue to land over its swing; the other blades' borrowed impacts keep 0.7.
    const flurry = this.flurryOn;
    c.audio.play(d.wall, {
      position: wall.point,
      volume: this.greatBlade ? 1 : 0.7,
      pitch: flurry ? 1 : undefined,
      pitchJitter: flurry ? 0 : 0.08,
      unaffectedByTime: flurry || undefined,
    });
    this.meet('hard');
    if (this.greatBlade) this.show.sound(d.wall, 1);
    c.camera.kick(0.006 * (row.damage / 75 + 0.5), 0, 0);
  }

  /**
   * Blocks or parries a shot arriving from the front when the katana or claymore is ready:
   * - Quick-tap RMB opens `this.parry.active` outside `guard` state -> returns `'parry'` (no passive block once expired).
   * - Held RMB (`state === 'guard'`) -> ordinary `'block'` + ricochet, or `'parry'` while click-in-guard LMB parry is active.
   */
  guard(incoming: THREE.Vector3): GuardResult {
    if (!this.isBladeReady) return 'none';
    const quickParry = this.state !== 'guard' && this.parry.active;
    if (this.state !== 'guard' && !quickParry) return 'none';
    if (!guardCovers(incoming, this.ctx.player.forward, this.energy, this.claymore)) return 'none';
    // The blade's snap cut, its sparks, the halves and the sound are Combat.deflected's, at the cut point.
    return this.parry.active ? 'parry' : 'block';
  }

  // -------------------------------------------------------------------------------------------
  // Katana Iaido: sheath, draw slash, blood flick, auto-sheath & Dash Slash
  // -------------------------------------------------------------------------------------------

  syncIaidoView(): void {
    if (!this.katana || !this.sheath.ownsViewmodel) {
      this.ctx.viewmodel.setKatanaIaido?.(null);
      return;
    }
    const v = this.iaidoView;
    v.state = this.sheath.state;
    v.timer = this.sheath.timer;
    v.energy = this.energy;
    v.bloody = this.sheath.bloody;
    v.sheathFromFlick = this.sheath.sheathFromFlick;
    v.bobTime = this.clock;
    v.bloodAmount = this.ctx.viewmodel.weaponBlood?.('sword') ?? 0;
    v.boost = this.sheath.dashIsBoost;
    this.ctx.viewmodel.setKatanaIaido?.(v);
  }

  private handleSheathEvent(ev: SheathEvent): void {
    const c = this.ctx;
    const energy = this.energy;
    switch (ev) {
      case 'startDrawSlash': {
        const flurry = this.flurryOn;
        c.audio.play('katana_thumb', { pitch: flurry ? 1 : undefined, pitchJitter: flurry ? 0 : 0.03, unaffectedByTime: flurry || undefined });
        c.audio.play(energy ? 'katana_energy_ignite' : 'katana_exec_draw_quiet', {
          pitch: flurry ? 1 : undefined,
          pitchJitter: flurry ? 0 : 0.04,
          unaffectedByTime: flurry || undefined,
        });
        if (!energy) {
          c.audio.play('katana_shing', {
            delay: flurry ? 0.04 / Math.max(KneeFlurryTuning.speed, 0.1) : 0.04,
            pitch: flurry ? 1 : undefined,
            pitchJitter: flurry ? 0 : 0.03,
            unaffectedByTime: flurry || undefined,
          });
        }
        break;
      }

      case 'drawSlashImpact':
        this.executeDrawSlashCut();
        break;

      case 'startDashSlash':
        this.beginDashSlash();
        break;

      case 'startFlick':
        if (this.state === 'load') this.cancelLoad();
        else if (this.state === 'guard') c.viewmodel.setCharge(0);
        this.clearFireHold(true);
        this.parry.dropGuard();
        this.state = 'idle';
        this.timer = 0;
        this.fireBuffer = this.aimBuffer = 0;
        this.bufferedTap = null;
        this.parryChargeLeft = 0;
        this.heavyRhythmGrace = 0;
        this.heavyLungeLeft = 0;
        this.aimHeld = false;
        this.aimHoldTime = 0;
        c.audio.play('gear_rustle', { pitchJitter: 0.04 });
        break;

      case 'flickWhoosh':
        c.audio.play(energy ? 'katana_energy_swing' : 'katana_exec_blood_shake', { pitchJitter: 0.04 });
        break;

      case 'flickClean':
        c.viewmodel.clearWeaponBlood?.('sword');
        c.camera.kick(0.014, -0.012, 0.015);
        this.castFlickDrops();
        break;

      case 'flickDrip':
        if (!energy) c.audio.play('blood_drip', { pitchJitter: 0.06 });
        break;

      case 'startSheath':
        if (this.state === 'load') this.cancelLoad();
        else if (this.state === 'guard') c.viewmodel.setCharge(0);
        this.clearFireHold(true);
        this.parry.dropGuard();
        this.state = 'idle';
        this.timer = 0;
        this.fireBuffer = this.aimBuffer = 0;
        this.bufferedTap = null;
        this.parryChargeLeft = 0;
        this.heavyRhythmGrace = 0;
        this.heavyLungeLeft = 0;
        this.aimHeld = false;
        this.aimHoldTime = 0;
        break;

      case 'sheathSlide':
        c.audio.play(energy ? 'katana_energy_off' : 'katana_sheath', { pitchJitter: 0.03 });
        break;

      case 'sheathClick':
        if (!energy) c.audio.play('katana_click', { pitchJitter: 0.02 });
        break;

      case 'interruptToAttack':
        c.viewmodel.setKatanaIaido?.(null);
        break;
    }
  }

  /** Real in-place draw cut: hits whoever is in front like a normal slash, slanted on katanaDraw's rising cut plane. */
  private executeDrawSlashCut(): void {
    this.parryChargeLeft = 0;
    this.heavyRhythmGrace = 0;
    const c = this.ctx;
    const swing = MELEE.sword.chain[0]!;
    if (c.pvp?.active) c.events.emit('melee:contact', { weapon: 'sword', kind: 'light' });
    this.swing = swing;
    this.swingIndex = 0;
    this.special = null;
    this.struck.length = 0;
    this.struckHeld.length = 0;
    this.struckCorpses.length = 0;
    this.hitCount = this.killCount = this.armorHitCount = 0;
    this.touched = false;
    this.touchedBlood = false;
    this.activeSlashCount = 0;
    this.toldJab = -1;
    this.lastAttackAt = this.clock;
    this.next = 1;
    this.combo = 'L';
    // Rising slanted draw cut on katanaDraw's 36 deg slant, low left to high right like the blade (and the Dash Slash).
    this.setPlane(IAI_SWEEP_X, IAI_SWEEP_Y);
    if (this.flurryOn && this.kneeFlurry?.onDrawSlashImpact(this.combat, this.energy, this.planeNormal, this.sweepDir)) {
      c.audio.play(this.energy ? 'katana_energy_swing' : 'katana_swing_light', {
        pitch: 1,
        pitchJitter: 0,
        unaffectedByTime: true,
      });
      c.camera.kick(swing.kick[0], swing.kick[1], swing.kick[2]);
      this.crescent(LIGHT_ARC, 2.2, 2.6, LIGHT_TILT, 'light', this.energy ? 2 : 0.42);
      this.emitFired();
      return;
    }
    if (this.energy) {
      c.audio.play('katana_energy_swing', { pitchJitter: 0.05 });
    } else {
      c.audio.play('katana_swing_light', { pitch: 1.06, pitchJitter: 0.04 });
    }
    c.camera.kick(swing.kick[0], swing.kick[1], swing.kick[2]);
    this.crescent(LIGHT_ARC, 2.2, 2.6, LIGHT_TILT, 'light');
    this.drawingSlash = true;
    try {
      this.swingScan();
    } finally {
      this.drawingSlash = false;
    }
    this.wallHit();
    this.emitFired();
  }

  /**
   * Starts the sheath-only Dash Slash, or upgrades it to the Jump-Jet Boost Slash when `player.jumpJet` is equipped:
   * - Dash Slash: horizontal 72 m/s for 0.18 s (12.96 m), 1.6 m cut radius, `katana_dash_slash` SFX.
   * - Boost Slash (Jump Jet): full 3D cursor-aimed 104 m/s for 0.25 s (26.0 m), 2.6 m 3D cut radius,
   *   bigger supersonic crescent/shockwave/jet-exhaust VFX, and `katana_boost_slash` SFX.
   */
  private beginDashSlash(): void {
    this.parryChargeLeft = 0;
    this.heavyRhythmGrace = 0;
    this.heavyLungeLeft = 0;
    const c = this.ctx;
    const p = c.player;
    const boost = p.jumpJet === true;
    const dir = this.dashDir;
    if (boost) {
      dir.copy(p.forward);
      if (dir.lengthSq() < 1e-6) dir.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
      dir.normalize();
    } else {
      dir.set(p.forward.x, 0, p.forward.z);
      if (dir.lengthSq() < 1e-6) dir.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
      dir.normalize();
    }

    this.dashActive = true;
    this.dashBoost = boost;
    this.dashLeft = boost ? BOOST_SLASH_TIME : DASH_SLASH_TIME;
    this.dashElapsed = 0;
    this.dashJetAccum = 0;
    this.dashMidCrescentDone = false;
    this.dashStartedThisFrame = true;
    this.dashStruck.clear();
    this.touched = false;
    this.touchedBlood = false;
    this.activeSlashCount = 0;
    this.lastAttackAt = this.clock;
    this.next = 1;
    this.combo = 'L';

    // Slanted 36 deg rising slice plane in world space (matching katanaDraw).
    // Boost Slash builds the plane orthogonal to the full 3D aim direction without gimbal lock at steep pitches.
    if (boost) {
      const right = this.vA.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
      const camUp = this.vB.crossVectors(right, dir);
      if (camUp.lengthSq() < 1e-6) camUp.copy(UP);
      else camUp.normalize();
      this.dashNormal.copy(right).multiplyScalar(IAI_SWEEP_Y).addScaledVector(camUp, -IAI_SWEEP_X).normalize();
      this.sweepDir.copy(right).multiplyScalar(IAI_SWEEP_X).addScaledVector(camUp, IAI_SWEEP_Y).normalize();
    } else {
      const right = this.vA.set(-dir.z, 0, dir.x);
      this.dashNormal.copy(right).multiplyScalar(IAI_SWEEP_Y).addScaledVector(UP, -IAI_SWEEP_X).normalize();
      this.sweepDir.copy(right).multiplyScalar(IAI_SWEEP_X).addScaledVector(UP, IAI_SWEEP_Y).normalize();
    }
    this.planeNormal.copy(this.dashNormal);

    // If Shift was pressed slightly before Click (or on this same frame, since Player updates before Weapons),
    // sweep from where the player stood when Shift began so enemies already passed in that gap are cut too.
    if (this.clock - this.dashShiftAt <= DASH_SLASH_WINDOW + 0.02 && this.dashShiftPos.distanceToSquared(p.position) <= 4.5 * 4.5) {
      this.dashPrev.copy(this.dashShiftPos);
    } else if (this.hasPlayerPrevPos && this.playerPrevPos.distanceToSquared(p.position) <= 2.5 * 2.5) {
      this.dashPrev.copy(this.playerPrevPos);
    } else {
      this.dashPrev.copy(p.position);
    }
    this.dashShiftAt = -Infinity;

    const energy = this.energy;
    if (boost) {
      if (p.boostLunge) {
        p.boostLunge(dir.x, dir.y, dir.z, BOOST_SLASH_SPEED, BOOST_SLASH_TIME, BOOST_SLASH_EXIT);
      } else {
        const fl = Math.hypot(dir.x, dir.z);
        const fx = fl > 1e-4 ? dir.x / fl : -Math.sin(p.yaw);
        const fz = fl > 1e-4 ? dir.z / fl : -Math.cos(p.yaw);
        p.kickLunge?.(fx, fz, BOOST_SLASH_SPEED, BOOST_SLASH_TIME, BOOST_SLASH_EXIT);
      }
      c.camera.fovPunch(16, 0.32);
      c.camera.kick(-0.024, 0.032, -0.038);
      c.camera.addTrauma?.(0.22);

      c.audio.play(energy ? 'katana_energy_ignite' : 'katana_exec_draw_quiet', { pitchJitter: 0.03 });
      if (!energy) c.audio.play('katana_shing', { pitchJitter: 0.03 });
      c.audio.play('katana_boost_slash', { pitchJitter: 0.03 });
      if (energy) c.audio.play('katana_energy_swing', { pitch: 1.18, delay: 0.03 });
      this.show.sound('katana_boost_slash');
      this.show.dashStreaks(p.eye, dir);
      this.show.ring(this.vA.copy(p.eye).addScaledVector(dir, 1.8), dir, 0x7ef3ff, 2.8);
      this.vA.copy(p.position);
      this.vA.y += 1.0;
      this.vB.copy(dir).negate();
      c.fx.jet?.(this.vA, this.vB, 4);
      this.crescent(2.75, 2.7, 4.2, LIGHT_TILT, 'boost');
    } else {
      p.kickLunge?.(dir.x, dir.z, DASH_SLASH_SPEED, DASH_SLASH_TIME, DASH_SLASH_EXIT);
      c.camera.fovPunch(9, 0.22);
      c.camera.kick(-0.015, 0.02, -0.025);

      c.audio.play(energy ? 'katana_energy_ignite' : 'katana_exec_draw_quiet', { pitchJitter: 0.03 });
      if (!energy) c.audio.play('katana_shing', { pitchJitter: 0.03 });
      c.audio.play('katana_dash_slash', { pitchJitter: 0.03 });
      if (energy) c.audio.play('katana_energy_swing', { pitch: 1.12, delay: 0.03 });
      this.show.sound('katana_dash_slash');
      this.show.dashStreaks(p.eye, dir);
      this.crescent(2.3, 2.3, 2.8, LIGHT_TILT, 'heavy');
    }
    this.emitFired();

    if (c.pvp?.active) c.events.emit('melee:contact', { weapon: 'sword', kind: 'lunge' });
    // Immediately sweep point-blank / Shift-gap segment without consuming `dashLeft`.
    this.sweepDashSegment(this.dashPrev, p.position);
    this.dashPrev.copy(p.position);
  }

  /** Sweeps the segment travelled this frame during Dash Slash / Boost Slash and cuts everyone touched along the path. */
  private tickDashSlash(dt: number): void {
    const c = this.ctx;
    const p = c.player;
    this.dashElapsed += dt;
    this.dashLeft = Math.max(0, this.dashLeft - dt);

    if (this.dashBoost) {
      this.dashJetAccum += dt;
      if (this.dashJetAccum >= 0.025) {
        this.dashJetAccum = 0;
        this.vA.copy(p.position);
        this.vA.y += 1.0;
        this.vB.copy(this.dashDir).negate();
        c.fx.jet?.(this.vA, this.vB, 3);
      }
      if (!this.dashMidCrescentDone && this.dashElapsed >= BOOST_SLASH_TIME * 0.42) {
        this.dashMidCrescentDone = true;
        this.show.ring(this.vA.copy(p.eye).addScaledVector(this.dashDir, 1.4), this.dashDir, 0x7ef3ff, 3.2);
        this.crescent(2.85, 2.8, 4.5, LIGHT_TILT, 'boost');
      }
    }

    this.sweepDashSegment(this.dashPrev, p.position);
    this.dashPrev.copy(p.position);
    const nominalTime = this.dashBoost ? BOOST_SLASH_TIME : DASH_SLASH_TIME;
    // Keep sweeping until both the nominal dash timer AND the player's fixed-step lunge finish (or safety cap).
    if ((this.dashLeft <= 0 && !p.dashing) || this.dashElapsed >= nominalTime + 0.08) {
      this.dashActive = false;
      this.dashBoost = false;
    }
  }

  /** Queries and cuts every unstruck alive enemy whose body touches segment `segA -> segB`. */
  private sweepDashSegment(segA: THREE.Vector3, segB: THREE.Vector3): void {
    const c = this.ctx;
    const boost = this.dashBoost;
    const radius = boost ? BOOST_SLASH_RADIUS : DASH_SLASH_RADIUS;
    const segLen = segA.distanceTo(segB);
    const mid = this.vA.copy(segA).lerp(segB, 0.5);
    if (boost) mid.y += 0.9;
    const n = Math.min(c.enemies.query(mid, segLen * 0.5 + radius + 3.5, this.list) || 0, MAX_LIST);
    this.dashCandidates.length = 0;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      this.dashCandidates.push({ item: e, position: e.position, alive: e.alive, radius: this.radiusOf(e) });
    }
    const hits = boost
      ? findBoostSlashTargets(segA, segB, this.dashCandidates, this.dashStruck, radius)
      : findDashSlashTargets(segA, segB, this.dashCandidates, this.dashStruck, radius);
    for (let i = 0; i < hits.length; i++) {
      const e = hits[i]!.item;
      this.dashStruck.add(e);
      this.dashCutEnemy(e);
    }
  }

  /** Applies one Dash Slash / Boost Slash cut through Combat.strike (co-op safe, bossHit rules, synchronized delayed split). */
  private dashCutEnemy(e: EnemyInstance): void {
    const c = this.ctx;
    const row = WEAPONS.sword;
    const d = this.def;
    const boost = this.dashBoost;
    const at = this.contact.copy(e.center);
    const dir = this.dashDir;
    const push = this.push.copy(this.sweepDir).multiplyScalar(0.55).addScaledVector(dir, 0.45).normalize();
    const normal = this.vD.copy(dir).negate();

    const dmg = dashSlashDamage(e.isBoss, e.armor, row.damage, this.meleeMult());
    const o = this.combat.strikeOptions('slash', boost ? 'sword_boost_slash' : 'sword_dash_slash');
    o.force = row.force * (boost ? 0.85 : 0.5);
    o.headshotMult = row.headshotMult;
    o.severMult = severPower(this.modifiers, row.canSever ? row.severMult : 0);
    o.charge = d.armour;
    // Every soldier (armored or riot-shielded) touched by Dash Slash / Boost Slash dies; bosses keep the normal bossHit (900) rule.
    o.pierces = !e.isBoss;
    o.bossDamage = dmg.bossDamage;
    o.killStop = 0; // Delayed split: no slow-mo, no hit-stop.
    o.quiet = true;
    this.burn(o);
    o.slicePlaneNormal = this.dashNormal;
    o.sliceOpts = {
      hold: dashSlashHoldDelay(this.dashLeft),
      part: boost ? 1.0 : 0.7,
      slide: boost ? 2.4 : 1.8,
    };

    const res = this.combat.strike(e, at, normal, push, undefined, 'chest', dmg.amount, o);

    if (res.blocked || e.machine) {
      c.fx.sparks(at, normal, d.sparks + 8, 0xfff2cc);
      const id = res.blocked ? d.armourSound : d.machine;
      c.audio.play(id, { position: at, pitchJitter: 0.08 });
      this.show.sound(id, 1, at);
      c.hud.hitMarker('armor');
      return;
    }

    const killed = toldKill(res);
    this.meet(killed ? 'kill' : 'flesh');
    this.sheath.markBloody(o.vaporize === true);
    if (!o.vaporize) {
      this.stainActiveSlashes(at);
      c.viewmodel.spatter?.(at, 0.75, true);
      c.fx.bloodHit(at, push, killed ? 1.4 : 1.0);
    } else {
      this.sear(at, push);
    }
    const id = this.contactSound(o.vaporize === true, killed);
    c.audio.play(id, { position: at, pitchJitter: 0.04 });
    this.show.sound(id, 1, at);
    const layerId = this.slashLayerSound(o.vaporize === true, false, 'charged');
    if (layerId) {
      c.audio.play(layerId, { position: at, pitchJitter: 0.04 });
    }
    c.hud.hitMarker(killed ? 'kill' : 'body');
  }

  /** Casts a line of blood drops on the floor/wall ahead when flicking the bloody blade clean (matching katanaShake.ts). */
  private castFlickDrops(): void {
    if (this.energy) return;
    const c = this.ctx;
    const p = c.player;
    const flat = this.vA.set(p.forward.x, 0, p.forward.z);
    if (flat.lengthSq() < 1e-6) flat.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    flat.normalize();
    const right = this.vB.set(-flat.z, 0, flat.x);
    // Short line of 4 blood drops cast forward-right along the flick snap.
    for (let i = 0; i < 4; i++) {
      const dist = 0.8 + i * 0.35;
      const side = -0.15 + i * 0.14;
      const from = this.vC.copy(p.eye).addScaledVector(flat, dist).addScaledVector(right, side);
      const hit = c.physics.raycast(from, this.vD.set(0, -1, 0), 4, CG.World);
      if (hit) {
        c.render.decals.add('blood', hit.point, hit.normal, rand(0.12, 0.24), rand(0, Math.PI * 2));
      }
    }
    const sprayAt = this.vC.copy(p.eye).addScaledVector(flat, 0.75).addScaledVector(right, 0.15).addScaledVector(UP, -0.2);
    c.fx.bloodHit(sprayAt, this.vD.copy(flat).addScaledVector(right, 0.5).normalize(), 0.45);
  }
}

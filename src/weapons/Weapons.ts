/**
 * The player's arsenal. Input in, shots out. All timing runs on ctx.time.playerDt, so SLOWMO leaves the
 * player at full cadence and a hit-stop pauses the gun with the world.
 *
 * Fire rate is a time accumulator: a shot's cooldown carries its remainder into the next one, so 20
 * rps is 20 rps at any frame rate rather than rounding up to whole frames.
 */
import { CUFF_HOLD, holdFill } from '../enemies/outpost/capture';
import type { Blow } from '../enemies/outpost/overtime/bosses/duel/numbers';
import type { BlowMet } from './melee/bladeGuard';
import * as THREE from 'three';
import { ACTIVE } from '../contracts/select';
import { survivalLoadout } from '../contracts/loadouts';
import { CG, type CharacterInstance, type Ctx, type ExplosionKind, type LoopHandle, type RayHit, type SurfaceKind } from '../core/contracts';
import type {
  AmmoState, ChargeKind, EnemyInstance, FireKind, FireNote, InstinctExec, KataResult, KatanaSlashIndicator, LoadoutOptions, MissileTarget, ModId, OicwView, PaintView, ProjectileSpec, ProjectileTrail, RocketAirburstView, ShotResult, ShotSpec, SmartAimView,
  WeaponId, WeaponModifiers, WeaponSystem,
} from '../core/gameplay';
import type { MeleeHold } from '../core/gameplay';
import { SeededRandom, clamp, damp, invLerp, lerp, randomInCone, randomInConeExact, randomInSpread, smoothstep, wrapAngle, type Ellipse } from '../core/math';
import { MOVE } from '../player/tuning';
import type { Combat, CombatShotResult, Guard, GuardOptions, GuardResult } from './Combat';
import { AdsZoom } from './adsZoom';
import { ISSUED, MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { streamOf } from './kilnMods';
import { HIT_STOP, LAUNCHER, OICW_LAUNCHER, SLOT8_OLD, SWORD, TUNING, WEAPONS, WEAPON_ORDER, shellReloadPlan, type FireSelect, type ReloadCue, type SoundLayer, type WeaponDef } from './data';
import { Fan, type FanHooks, type FanLock } from './fan';
import { familyOf, familyOfSlot, membersOf, pressSlot, wheelSlot } from './families';
import { Handling, holdSpeed, inMove } from './handling';
import { MattockFire } from './mattockFire';
import { FuzeDirector, augerPush, augerWave, sweepMen, type DirectorView } from './augerFire';
import { AUGER, braceStep, standsStill } from './auger';
import { Analyser, SeekPreview, WallReader, type AnalyserView, type ReaderView } from './sabotFire';
import type { Route } from './seeker';
import { backblast, fillShot } from './shot';
import { extraDamage, severPower } from '../progression/implants';
import { Raufoss } from './raufoss';
import { CHARGES, CHARGE_LABEL } from './chargeData';
import { FLAK } from './flak';
import { Painter, angleOff, type PaintCandidate } from './swarm';
import { isMelee } from './melee/data';
import { TrommelRounds, TWIN_PITCH } from './trommelSound';
import { spindownOffset, spinupOffset } from '../audio/minigun';
import { Kick } from './melee/Kick';
import { KneeFlurry } from './melee/kneeFlurry';
import { Bayonet, bladeHit } from './bayonet';
import { BAYONET } from './bayonetData';
import { Melee } from './melee/Melee';
import { LANCE_ON, Lance } from './lance';
import { QUIVER_WIRE, ROCKET_LASER } from './laser';
import { helixOffset, type HelixSpec } from './helix';
import { SmartAim, type SmartHooks, type SmartLock } from './smartaim';
import { KATA, bearing, kataTargets } from './kata';
import { soldierOf } from '../enemies/outpost/soldier';
import { DroppedGuns } from './dropped';
import { keepsAGun, type GunKit } from './handover';
import { Bellows } from './bellows';
import { Harpoon } from './harpoon';
import { RiotShield, type RiotShieldState } from './shield';
import { HELIX_END, QUIVER_MODS, type QuiverFit, emptyRound, helixShare, quiverRound, quiverSpecial, quiverTubes, type QuiverRound } from './quiverMods';
import { airburstPointOver } from './quiverRounds';
import { ventFlame } from './quiverEndings';
import { spotterMark } from './quiverSpotter';
import { rumbleDecay, rumbleShot } from './rumble';
import { SPRIG, bloomDecay, bloomShot, searConeOf, searLevelOf } from './sprig';
import { setQuiverOvercharge } from './viewmodels/models/quiverSpec';
/** The AUGER's bolt action and ejected 20 mm brass shell: one options object each for every shot. */
const AUGER_CLANK = { delay: AUGER.clank.delay, pitch: AUGER.clank.pitch };
const AUGER_SHELL_EJECT = { delay: AUGER.shellEject.delay, pitch: AUGER.shellEject.pitch };

interface Slot {
  def: WeaponDef;
  /** Seconds until the next shot. Goes negative within a frame so the remainder carries. */
  cooldown: number;
  ammo: AmmoState;
  /** Plain rounds left over when `WeaponDef.ammoUnit` does not divide what was held: given back when the mod comes off. */
  odd?: number;
}

/** The selector's click, a step higher for each mode further from full auto. */
const SELECT_PITCH: Readonly<Record<FireSelect, number>> = { auto: 0.92, burst: 1.12, semi: 1.25 };

const SLOT_ACTIONS = [
  'weapon0', 'weapon1', 'weapon2', 'weapon3', 'weapon4', 'weapon5', 'weapon6', 'weapon7', 'weapon8', 'weapon9',
] as const;

const UP = new THREE.Vector3(0, 1, 0);
/** Seconds a rate boost cuts off a reload. Capped so Berserk does not turn reloads into a blink. */
const MAX_RELOAD_BOOST = 1.5;
/** `?climb=0` takes the real climb out of every gun that has one (the Thresher): its aim stays where it was put. */
const CLIMB_ON = typeof location === 'undefined' || new URLSearchParams(location.search).get('climb') !== '0';
/** Targets one paint look considers at most. */
const MAX_IN_VIEW = 32;
/** The spin loop's pitch with the barrels barely turning, as a share of its pitch at full spin. */
const SPIN_PITCH = 0.45;
/** The Judge's fanning: its key on the world clock's slow motion, and the share of a shot's kick each fanned round gives. */
const FAN_SLOWMO = 'judgeFan';
const FAN_KICK = 0.6;
/** Seconds between two reports in `minigun_fire_loop`: a gun firing faster than that (`?slot8=old`) plays it faster. */
const FIRE_LOOP_STEP = 0.04;
/** The Trommel is heard a round at a time (weapons/trommelSound.ts); the old Buzzsaw (`?slot8=old`) keeps its barrage loop. */
const TROMMEL_ROUNDS = !SLOT8_OLD;
/** Reused: what the others' screens are told when the Kiln's stream stops (co-op). */
const BARRAGE_OFF = { weapon: 'buzzsaw' as WeaponId, kind: 'spin' as const, on: false, at: new THREE.Vector3(), normal: null as THREE.Vector3 | null };
/** Co-op: the rotary cannon's barrels begin to turn, or run down: the others hear its whine from the gun (weapons/watch.ts). */
const WHINE = { weapon: 'buzzsaw' as WeaponId, kind: 'whine' as const, on: false, at: new THREE.Vector3(), normal: null as THREE.Vector3 | null };
const HOSE_OFF = { weapon: 'kiln' as WeaponId, kind: 'hose' as const, on: false, at: new THREE.Vector3(), normal: null as THREE.Vector3 | null };

const STARTING_LOADOUT = survivalLoadout(ACTIVE.def.id);

export class Weapons implements WeaponSystem, Guard {
  current: WeaponId = STARTING_LOADOUT[0]!;
  readonly owned = new Set<WeaponId>();
  /** Weapon mods held (bought at the Crucible's shop, or the lab's), and the ones fitted now. A run starts with none. */
  readonly mods = new Set<ModId>();
  readonly fitted = new Set<ModId>();
  fittedVersion = 0;
  grenades: number = TUNING.grenade.start;
  modifiers: WeaponModifiers = {
    damage: 1, fireRate: 1, bottomlessMag: false, pellets: 1, explosiveRounds: false, blastRadius: 1, instakillBlast: false,
    akimbo: false, ricochet: 0, shockRounds: false, alwaysSever: false, tracer: null, shotLayers: [],
  };

  private readonly slots: Record<WeaponId, Slot>;
  /** Every weapon on key 5, the katana and its family: src/weapons/melee. */
  private readonly sword: Melee;
  /** First-person Sparta kick and crawling-enemy head stomp (F / melee key). */
  private readonly kicker: Kick;
  /** Single-player katana Knee Flurry follow-up during the flying-knee slow-mo beat (kneeFlurry.ts). */
  readonly kneeFlurry: KneeFlurry;
  private bayonetMode = false;
  get bayonetUp(): boolean { return this.bayonetMode && this.bayonet.fitted; }
  private readonly bayonet: Bayonet;
  /** Slot 7's gun: tap for a plasma ball, hold for a beam. `?lance=old` leaves it idle and `updateCharge` fires instead. */
  readonly lance: Lance;
  /** Guns dropped on the ground for anyone to take (dropped.ts). */
  readonly dropped: DroppedGuns;
  private lastWeapon: WeaponId = 'shotgun';
  /** The gun a sword kill feeds: whatever was in hand before the blade came out. */
  private lastGun: WeaponId = STARTING_LOADOUT[0]!;
  private pendingSwitch: WeaponId | null = null;
  /** The member last held on each number key, which is the one the key draws. */
  private readonly slotLast = new Map<number, WeaponId>();
  private readonly recall = (slot: number): WeaponId | undefined => this.slotLast.get(slot);
  private drawLeft = 0;
  private holstered = false;
  /** Optional single-slot weapon restriction (e.g. slot 6 pistols while driving a Quad/Moto in 1P). */
  private _allowedSlot: number | null = null;
  /** Weapon held before `setAllowedSlot` switched into the restricted slot, restored if lifted while holstered. */
  private preRestrictWeapon: WeaponId | null = null;
  /** Executions' hold on the melee key (enemies/outpost/executions): set by that system. Null: F kicks on the press. */
  meleeHold: MeleeHold | null = null;
  /** Set by the soldiers' executions: every grounded finisher is a scene, so F never falls back to the plain stomp. */
  execOwnsStomp = false;
  /** Executions' katana Instinct trigger (enemies/outpost/executions): set by that system in single-player. */
  instinctExec: InstinctExec | null = null;
  /** Seconds the melee key has been held on an execution target, or -1 when no such hold is under way. */
  private meleeHeldT = -1;
  get kickingIn(): boolean {
    return this.kicker.kickingIn;
  }

  get kneeFlurryDt(): number | undefined {
    return this.kneeFlurry.swordDt();
  }

  kickWatches(char: CharacterInstance | null, handle: unknown): boolean {
    return this.kicker.flight.watches(char, handle);
  }

  get meleeHeld(): number {
    return this.meleeHeldT;
  }
  /** A grenade is cooking in the hand (executions read it: no execution is offered then). */
  get grenadeCooking(): boolean {
    return this.cooking;
  }
  /**
   * The weapon takes no input: an F hold on an execution target is under way, or a scene is running (`meleeHold.locked`).
   * Fire, reload, switch, grenades, the sticky charges' detonation and aiming down the sights all wait. Normal input comes
   * back at the scene's release.
   */
  private inputLocked(): boolean {
    return this.meleeHeldT >= 0 || this.meleeHold?.locked?.() === true;
  }

  private reloadLeft = 0;
  private reloadTotal = 0;
  private reloadCue = 0;
  /** Active foley cues for the reload in progress (static or generated per missing shell). */
  private reloadFoley: readonly ReloadCue[] = [];
  /** True while running a shell-by-shell tube reload that credits one shell per shell-insert cue. */
  private reloadPerShell = false;
  /** True when the current reload began from an empty magazine/chamber. */
  private reloadFromEmpty = false;
  /** True while winding down an interrupted shell-by-shell reload before firing. */
  private reloadInterrupting = false;
  private reloadShellSound = 'reload_shell_in';
  private reloadShellsLeft = 0;
  /** Seconds since the last shot of a hand-cycled gun, and its next `cycleFoley` cue. Negative when nothing is due. */
  private cycleAt = -1;
  private cycleCue = 0;
  /** Seconds until the action of the gun that last fired is heard coming to rest (`def.action`); every shot starts it over. 0: nothing due. */
  private settleIn = 0;
  private settleGun: WeaponId | null = null;
  private cycleGun: WeaponId | null = null;
  /** A scoped/aimed bolt-action shot holds the bolt closed for follow-through until the player unscopes. */
  private boltPending: WeaponId | null = null;
  private autoReload = -1;
  /** Counts down to handing a dry gun over to the next loaded one. Negative when idle. */
  private drySwap = -1;

  private pressBuffer = 0;
  private fired = false;
  /** Akimbo: the next shot comes from the left gun. */
  private leftNext = false;

  private chargeLevel = 0;
  private chargeFull = false;
  private spin = 0;
  private spinning = false;
  /** The Trommel's rounds on the audio clock, and whether one left last frame (a burst that goes on). */
  private readonly trommel = new TrommelRounds();
  private rattled = false;
  /** A held gun's rumble level, 0 to 1, for a row with `rumble` (rumble.ts): rounds build it, time lets it fall. */
  private rumble = 0;
  /**
   * The SPRIG's Auto Sear in full auto (sprig.ts): the cone's half-angle now, radians, and the seconds since its last round. One
   * bloom for both akimbo guns. Reset on a draw and by `stopEverything` (death, pause, holster).
   */
  private bloom: number = SPRIG.sear.cone.start;
  private bloomSince = 0;
  /** How much of a heavy gun's firing slowdown is on, and the cap it puts on the player's speed. See handling.ts. */
  private readonly handling = new Handling();
  /** The Mattock's momentum bleed, distance fling, rubber round and flash shell (mattockFire.ts). */
  private mattockFire: MattockFire | null = null;
  /** The men the AUGER's crack looks through (augerFire.ts `augerWave`). */
  private readonly augerFound: EnemyInstance[] = [];
  /** The bipod's brace on the gun in hand, 0 to 1 (`WeaponDef.brace`, auger.ts `braceStep`); braced at 1. The model's legs follow it. */
  private braceLevel = 0;
  private streamOn = false;
  private loop: LoopHandle | null = null;
  private fireLoop: LoopHandle | null = null;
  private loopKind = '';

  private zoomed = false;
  private zoom = 0;
  private scopeShown = false;
  /** The Sabot's wall reader (sabotFire.ts), and the dart its two-way trigger owes for letting go: seconds since the pull's, -1 for none. */
  private readonly wallReader: WallReader;
  private readonly directorEye: FuzeDirector;
  /** Its analyser (`sabotLong`) with the wheel's power step, and where its seeking dart would go. */
  private readonly analyserEye: Analyser;
  private readonly seekPreview: SeekPreview;
  private zoomStep = 0;
  private releaseT = -1;

  /** Aim down sights. Settings write the first two: right click toggles it unless `aimHold`, and the mouse share while aimed. */
  aimHold = false;
  aimSensitivity: number = TUNING.ads.sensitivity;
  /** The toggle's state. A reload, a kick or a draw suspends it; a dash, a slide or a switch drops it. */
  private aimOn = false;
  /** 0 to 1, linear over the gun's `ads.time`. `aim` is it eased. */
  private aimT = 0;
  /** Keep the outgoing sight and zoom until the gun has left the eye on a mode switch. */
  private aimingLauncher = false;
  /** Hold the dash key while aimed: a further zoom on one breath (adsZoom.ts). Read by the crosshair. */
  readonly adsZoom = new AdsZoom();
  /** Aim held on a gun that aims, or its scope up: the dash key is the zoom's then, and the player does not dash. */
  aimHeld = false;
  /** Suppresses ADS zoom on the RMB press that detonates MGL sticky bombs, until RMB is released. */
  private aimSuppress = false;
  /** Riot shield state machine for shielded pistols (rivet/ultramag/judge/autoraffica). */
  readonly riotShield = new RiotShield();

  private cooking = false;
  private cookLeft = 0;
  private cookCue = 0;

  private akimboOn = false;
  /** Gun Kata (kata.ts): the men still to be shot in this burst, the next one's index, and seconds to his shot. */
  private readonly kataQueue: EnemyInstance[] = [];
  private kataAt = 0;
  private kataClock = 0;
  private readonly kataFrom = new THREE.Vector3();
  private readonly kataDir = new THREE.Vector3();
  /** Rounds left in a burst under way (`pullBurst`, or a `select` gun's). */
  private burstLeft = 0;
  /** Rounds left in an AN-94-style zero-climb hyperburst (`def.hyperBurst`), plus trigger-release re-arm state. */
  private hyperLeft = 0;
  private hyperArmed = true;
  private hyperReleaseT = 0;
  /** The guns with their `altAmmo` loaded. A new run starts on the standard rounds. */
  private readonly altLoaded = new Set<WeaponId>();
  private raufossRounds: Raufoss | null = null;
  /** The Gimlet's under-barrel launcher: its own magazine of one, and whether it is up (hold R). */
  private readonly glSlot: Slot = {
    def: LAUNCHER, cooldown: 0, ammo: { mag: 1, magSize: 1, reserve: LAUNCHER.reserve, maxReserve: LAUNCHER.maxReserve },
  };
  /** The Bodkin's over-barrel 20 mm OICW smart airburst launcher: 5-round semi-auto magazine, raised via Hold R. */
  private readonly oicwSlot: Slot = {
    def: { ...OICW_LAUNCHER },
    cooldown: 0,
    ammo: { mag: OICW_LAUNCHER.magSize, magSize: OICW_LAUNCHER.magSize, reserve: OICW_LAUNCHER.reserve, maxReserve: OICW_LAUNCHER.maxReserve },
  };
  private glUp = false;
  /** Live laser rangefinder reading (metres) while ADS on the Bodkin 20 mm launcher, and locked airburst distance (null = impact). */
  private oicwRange: number | null = null;
  private oicwLocked: number | null = null;
  private readonly oicwView = { active: false, aiming: false, range: null as number | null, locked: null as number | null };
  /** Rocket airburst fuze (`rocketAirburst`) hold-to-dial state: hold fire to sweep burst range, release to fire. */
  private rocketAirburstHolding = false;
  private rocketAirburstHoldT = 0;
  private rocketAirburstRange: number = TUNING.rocketAirburst.minRange;
  private rocketAirburstLase: number | null = null;
  private rocketAirburstLastTick = 0;
  private pendingAirburstDist = 0;
  private readonly rocketAirburstView = {
    active: false,
    dialing: false,
    range: TUNING.rocketAirburst.minRange as number,
    lase: null as number | null,
    min: TUNING.rocketAirburst.minRange as number,
    max: TUNING.rocketAirburst.maxRange as number,
  };
  /** Alternates twin-tube rocket barrels when bottomlessMag keeps mag constant. */
  private twinBarrel = 0;
  /** Rounds since the tracer belt's last burning one (`WeaponDef.tracerEvery`). */
  private beltAt = 0;
  /** What each `select` gun's selector is on (hold R), unset for its first mode. Kept across a switch, cleared by a reset. */
  private readonly selector = new Map<WeaponId, FireSelect>();
  /** What each `rateSelect` gun's electronic RPM index is on (hold R), default 0. Kept across switches, cleared by reset. */
  private readonly rateMode = new Map<WeaponId, number>();
  /** Cycles through the 4 muzzle quadrant sockets on Metal Storm's 36-barrel matrix. */
  private msBarrel = 0;
  /** Seconds R has been held on a `select`, `smart`, `altAmmo` or `rateSelect` gun, or -1: a shorter press reloads on release. */
  private rHeld = -1;
  /** Whether the player was alive last frame: a respawn is the frame it turns true. */
  private wasAlive = true;
  /** The Autoraffica's smart aim (hold R): switched on, kept across a switch, off at a reset; paint-then-snap state. See smartaim.ts. */
  private smartOn = false;
  private readonly smart = new SmartAim();
  private readonly smartHooks: SmartHooks = {
    lookUnpainted: (cone, range, painted) => this.headUnpainted(cone, range, painted),
    holds: (e, cone, range) => this.headSeen(e, range, Math.cos(cone)) >= 0,
    head: (e, out) => this.combat.headOf(e, out),
    marked: (_e, count) => this.ctx.audio.play('quiver_lock', { pitch: 1.15 + (count - 1) * 0.12, volume: 0.65 }),
    cancelled: () => this.ctx.audio.play('quiver_cancel', { pitch: 1.1, volume: 0.45 }),
  };
  /** Seconds left of `occupy`. */
  private occupied = 0;

  /** The Quiver: marks laid while the trigger is held, and the salvo that leaves when it lets go. */
  private readonly painter = new Painter(TUNING.quiver.paintEvery);
  private readonly salvoTargets: (MissileTarget | null)[] = [];
  private salvoLeft = 0;
  private salvoShot = 0;
  private salvoClock = 0;
  private salvoDumb = false;
  private salvoCharge = 0;
  private salvoOverchargedSound = false;
  private microShot = 0;
  private microCharge = 0;
  /** The last helix salvo's number (`QuiverRound.salvoId`), starting somewhere random so two players' rarely meet. */
  private helixSalvo = Math.floor(Math.random() * 0xfffff);
  private readonly projQuiver: QuiverRound = emptyRound();
  /** Overcharge on a right click: seconds the salvo has been held back, or -1. */
  private helixHold = -1;
  /** Salvo link: the right click's second half, how many and when, at the charge the first half had. */
  private helixLeft = 0;
  private helixClock = 0;
  private helixCharge = 0;
  /** Where this right click is pointed: the crosshair, or the man a wide seeker or the ground radar took for it. */
  private readonly helixAim = new THREE.Vector3();
  private helixMark: MissileTarget | null = null;
  private readonly airburstAt = new THREE.Vector3();
  private readonly inView: PaintCandidate[] = [];
  private readonly candidatePool: PaintCandidate[] = [];
  private readonly paintables: MissileTarget[] = [];
  private readonly look = (): readonly PaintCandidate[] => this.gatherInView();

  /** The Judge's fanning: bars charged on right click, heads painted while it is held, a shot a bar on release. See fan.ts. */
  private readonly fan = new Fan();
  private fanSlot: Slot | null = null;
  /** A round has left in this fan, so the gun recovers when it ends. */
  private fanFired = false;
  /** Seconds the off hand stays up on the hammer after the last fanned shot. */
  private fanHand = 0;
  private readonly fanHooks: FanHooks = {
    look: () => this.fanLook(),
    head: (e, out) => this.combat.headOf(e, out),
    bar: n => this.fanBar(n),
    lock: (_n, onHim) => this.ctx.audio.play('judge_fan_lock', { pitch: 1 + (onHim - 1) * 0.18 }),
    release: () => this.fanRelease(),
    shoot: lock => this.fanShot(lock),
    end: () => this.fanEnd(),
  };

  /** The player's pose as the rig sampled it, one system after this one, last frame. See flashPoint. */
  private readonly rigEye = new THREE.Vector3();
  private rigYaw = 0;
  private rigPitch = 0;

  private readonly muzzleAt = new THREE.Vector3();
  private readonly flashAt = new THREE.Vector3();
  private readonly flashDir = new THREE.Vector3();
  private readonly flashEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly flashTurn = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly shot: ShotSpec = { damage: 0, source: '', team: 'player' };
  /** Co-op: what each shot adds for the other players' screens (FireNote). Filled before a shot's feedback, cleared after it. */
  private readonly note: FireNote = { kind: 'gun', left: false, barrel: 0, rays: 0, cone: 0, seed: 0, alt: false, aimed: false, to: new THREE.Vector3() };
  private readonly firedEvent = { weapon: 'smg' as WeaponId, origin: new THREE.Vector3(), dir: new THREE.Vector3(), note: this.note, suppressed: false };
  private readonly impactHit: RayHit = {
    point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null,
  };
  private readonly impactEvent = {
    position: new THREE.Vector3(), surface: 'concrete' as SurfaceKind, weapon: 'smg' as WeaponId, suppressed: false,
  };
  /** Co-op: a scatter gun's spread is drawn from a seed the others are sent, so they see the same pellets land. */
  private readonly spreadRng = new SeededRandom();
  private readonly playOptions = { position: undefined as THREE.Vector3 | undefined, volume: 1, pitch: 1, pitchJitter: 0 };
  private readonly projBlast: NonNullable<ProjectileSpec['explosion']> = {
    radius: 0, damage: 0, kind: 'rocket', instakill: undefined, selfDamage: undefined, playerPush: undefined, scale: undefined, shake: undefined,
  };
  private readonly projHelix: HelixSpec = { phase: 0, reach: 0, radius: 0, pitch: 0, startRadius: 0, convergence: 0 };

  /** The Bellows' shockwave and draw (weapon id `autoclave`), and the tethered harpoon skewer/grapple controller (Gaff). */
  readonly bellows: Bellows;
  readonly harpoon: Harpoon;
  private bellowsTicked = false;
  /** Seconds until the others are next told the Bellows still carries something (co-op). */
  private bellowsTold = 0;

  constructor(private readonly ctx: Ctx) {
    const slots = {} as Record<WeaponId, Slot>;
    for (const id of WEAPON_ORDER) {
      const def = WEAPONS[id];
      slots[id] = {
        def, cooldown: 0, ammo: { mag: def.magSize, magSize: def.magSize, reserve: def.reserve, maxReserve: def.maxReserve },
      };
    }
    this.slots = slots;
    this.sword = new Melee(ctx, this.combat, this.modifiers);
    this.kicker = new Kick(ctx, this.combat, this.modifiers);
    this.kneeFlurry = new KneeFlurry(ctx);
    this.sword.kneeFlurry = this.kneeFlurry;
    this.kicker.bladeInHand = () => this.current === 'sword' && !this.holstered;
    this.kicker.onFlyingKneeContact = (enemy, dir, spd, tag) => this.kneeFlurry.onKneeContact(enemy, dir, spd, this.kicker.bladeInHand!(), tag);
    this.kicker.setKneeBeatHooks(
      () => this.kneeFlurry.onBeatRelease(),
      () => this.abortKneeFlurry(),
    );
    this.bayonet = new Bayonet(ctx, this.combat, this.modifiers, {
      fitted: () => this.current === 'furrow' && this.fitted.has('furrowBayonet'),
      longBarrel: () => this.fitted.has('furrowLong'),
      muzzle: () => this.muzzle(false),
      cooking: () => this.cooking,
    });
    this.bellows = new Bellows(ctx);
    this.wallReader = new WallReader(ctx);
    this.directorEye = new FuzeDirector(ctx, this.combat.shells);
    this.analyserEye = new Analyser(ctx);
    this.seekPreview = new SeekPreview(ctx, (e, out) => this.combat.headOf(e, out));
    this.harpoon = new Harpoon(ctx);
    // The Lance's trigger, its beams and its bursts are lance.ts. This is all it needs of the arsenal.
    this.lance = new Lance(ctx, {
      modifiers: this.modifiers,
      muzzleAt: this.muzzleAt,
      canShoot: s => this.canShoot(s),
      consume: (s, rounds) => this.consume(s, rounds),
      takePress: () => {
        if (this.pressBuffer <= 0) return false;
        this.pressBuffer = 0;
        return true;
      },
      dry: () => this.dryFire(),
      feedback: (def, strength, kind) => this.shotFeedback(def, false, strength, 0, undefined, kind),
      shot: (def, damage) => this.fillShot(def, damage),
      projectile: (kind, def, speed, damage, trail) => this.fillProjectile(kind, def, speed, damage, trail),
      interval: def => this.interval(def),
    });
    this.issueWeapons(STARTING_LOADOUT);
    this.issueMods();
    this.dropped = new DroppedGuns(ctx, this);
  }

  /** The mods every run starts with held and fitted (mods.ts `ISSUED`). */
  private issueMods(): void {
    for (const id of ISSUED) {
      this.grantMod(id);
      this.fitMod(id, true);
    }
  }

  private issueWeapons(weapons: readonly WeaponId[]): void {
    for (const id of weapons) this.own(id);
    // PvP only accepts the katana on key 5. Keep its loadout and first draw in sync with the server.
    if (!this.ctx.pvp?.active) this.own('fists');
  }

  /** Adds a weapon, and only that one: a family member is its own unlock. Returns true when the weapon is new. */
  private own(id: WeaponId): boolean {
    const fresh = !this.owned.has(id);
    this.owned.add(id);
    return fresh;
  }

  slotMember(slot: number): WeaponId {
    const family = familyOfSlot(slot);
    const last = this.slotLast.get(slot);
    if (last !== undefined && this.owned.has(last)) return last;
    for (let i = 0; i < family.length; i++) if (this.owned.has(family[i]!)) return family[i]!;
    return family[0] ?? this.current;
  }

  private get combat(): Combat {
    return this.ctx.combat as Combat;
  }

  init(): void {
    const { events } = this.ctx;
    events.on('player:died', () => {
      // A cooked grenade goes down with you, which is both fair and funny.
      if (this.cooking) this.throwGrenade(this.cookLeft, 0);
      this.detonateStickies('mgl', true);
      this.detonateStickies('satchel', true);
      this.kicker.abortKneeBeat();
      this.abortKneeFlurry();
      this.stopEverything();
    });
    events.on('game:state', e => {
      // A pause drops the scope and silences the loops, but it must not cost a reload or a grenade already in the hand.
      if (e.to === 'paused') {
        this.endContinuous();
        this.clearScope(false);
      } else if (e.to !== 'playing') {
        this.kicker.abortKneeBeat();
        this.abortKneeFlurry();
        this.stopEverything();
      }
    });
    events.on('enemy:killed', e => {
      if ((e.damage.source.startsWith('sword') || isMelee(e.damage.source) || bladeHit(e.damage.source, e.damage.type)) && !this.ctx.coop?.world?.notMine(e.enemy)) this.feedGun();
    });
    // Outpost Defense sells ammunition, so a wave's end gives none.
    events.on('wave:clear', () => { if (!ACTIVE.def.economy) this.liftReserves(); });
    this.ctx.viewmodel.equip?.(this.current, 0.01);
  }

  /** Detonates all live sticky charges for `source` (planted only on RMB, or including in-flight on weapon drop/death). */
  private detonateStickies(source: 'mgl' | 'satchel' = 'mgl', includeInFlight = false): number {
    const count = this.combat.projectiles.detonateStickies(source, includeInFlight);
    if (count > 0) this.ctx.audio.play('mgl_detonate');
    return count;
  }

  reset(): void {
    this.kneeFlurry.reset();
    this.combat.projectiles.clearStickies();
    this.aimSuppress = false;
    this.riotShield.reset();
    this.stopEverything();
    this.owned.clear();
    this.slotLast.clear();
    this.issueWeapons(STARTING_LOADOUT);
    for (const id of WEAPON_ORDER) {
      const s = this.slots[id];
      s.cooldown = 0;
      s.ammo.mag = s.def.magSize;
      s.ammo.reserve = s.def.reserve;
      s.odd = 0;
    }
    this.grenades = TUNING.grenade.start;
    const m = this.modifiers;
    m.damage = m.fireRate = m.pellets = m.blastRadius = 1;
    m.bottomlessMag = m.explosiveRounds = m.instakillBlast = m.akimbo = m.shockRounds = m.alwaysSever = false;
    m.ricochet = 0;
    m.tracer = null;
    m.shotLayers.length = 0;
    m.nextShotMult = undefined;
    m.deadeyePierce = false;
    m.severScale = m.bulletBlastScale = m.meleeSpeed = m.meleeDamage = m.blastDamage = 1;
    this.current = STARTING_LOADOUT[0]!;
    this.lastWeapon = 'shotgun';
    this.lastGun = STARTING_LOADOUT[0]!;
    this.pendingSwitch = null;
    this.holstered = false;
    this._allowedSlot = null;
    this.preRestrictWeapon = null;
    this.occupied = 0;
    this.meleeHeldT = -1;
    this.sword.reset();
    this.kicker.reset();
    this.kneeFlurry.reset();
    this.bayonet.reset();
    this.bayonetMode = false;
    this.lance.reset();
    this.bellows.reset();
    this.harpoon.reset();
    this.altLoaded.clear();
    this.mods.clear();
    for (const id of MOD_ORDER) this.fitMod(id, false);
    this.issueMods();
    this.glUp = this.smartOn = false;
    this.selector.clear();
    this.rateMode.clear();
    this.msBarrel = 0;
    this.smart.drop();
    this.rHeld = -1;
    this.glSlot.cooldown = 0;
    this.glSlot.ammo.mag = LAUNCHER.magSize;
    this.glSlot.ammo.reserve = LAUNCHER.reserve;
    this.oicwSlot.def = { ...OICW_LAUNCHER, ads: this.slots.bodkin.def.ads ?? OICW_LAUNCHER.ads };
    this.oicwSlot.cooldown = 0;
    this.oicwSlot.ammo.mag = OICW_LAUNCHER.magSize;
    this.oicwSlot.ammo.reserve = OICW_LAUNCHER.reserve;
    this.oicwRange = null;
    this.oicwLocked = null;
    this.resetRocketAirburst();
    this.twinBarrel = 0;
    this.beltAt = 0;
    this.resetHyper();
    ROCKET_LASER.sight = ROCKET_LASER.on = false;
    this.drawLeft = 0;
    this.dropped.reset();
    this.ctx.viewmodel.equip?.(this.current, 0.01);
    if (this.current === 'sword') this.sword.onKatanaEquipped();
  }

  // -------------------------------------------------------------------------------------------
  // Public state
  // -------------------------------------------------------------------------------------------

  /** The gun in hand is fed straight from reserve (backpack tank / ammo backpack): no reloading, empties when reserve is 0. */
  get packFed(): boolean {
    return !!this.held.def.packFed;
  }

  get reloading(): boolean {
    return this.reloadLeft > 0;
  }

  get reloadProgress(): number {
    return this.reloadLeft > 0 ? 1 - this.reloadLeft / this.reloadTotal : 0;
  }

  /** Whom the next shell would take, while the fuze director's glass is up. */
  get director(): DirectorView {
    return this.directorEye.view;
  }

  /** The plate on the gun in hand: what of a shot from the front gets past it (`WeaponDef.guard`). */
  guardShare(damage: { readonly from?: THREE.Vector3; readonly type: string }): number {
    const guard = this.held.def.guard;
    if (!guard || !damage.from || this.holstered || (damage.type !== 'bullet' && damage.type !== 'pellet' && damage.type !== 'explosive')) return 1;
    const { eye, forward } = this.ctx.player;
    const x = damage.from.x - eye.x, z = damage.from.z - eye.z;
    const d = Math.hypot(x, z), f = Math.hypot(forward.x, forward.z);
    if (d < 0.05 || f < 1e-3 || (x * forward.x + z * forward.z) / (d * f) < guard.cos) return 1;
    this.ctx.audio.play('ricochet', { volume: 0.5, pitch: 0.8, pitchJitter: 0.12 });
    return guard.share;
  }

  /** What the wall reader says about the crosshair, while its glass is up. */
  get reader(): ReaderView {
    return this.wallReader.view;
  }

  /** What the analyser reads down the line of the shot, while its glass is up. */
  get analysis(): AnalyserView {
    return this.analyserEye.view;
  }

  /** Where a seeking dart would go from here, `count` 0 when there is nothing to show. */
  get seekLine(): Route {
    return this.seekPreview.route;
  }

  /** 0 as a shot leaves, 1 when the gun can fire again: a reticle that closes as the bolt goes home. */
  get readiness(): number {
    const s = this.held;
    return this.reloading || s.ammo.mag <= 0 ? 0 : clamp(1 - s.cooldown / Math.max(this.interval(s.def), 1e-3));
  }

  get scoped(): boolean {
    return this.scopeShown;
  }

  /** 0..1 how far the gun is up at the eye, eased. */
  get aim(): number {
    return smoothstep(0, 1, this.aimT);
  }

  get charge(): number {
    const def = WEAPONS[this.current];
    if (def.altFan) return this.fan.bar;
    if (this.current === 'rocket' && this.rocketAirburstHolding && this.rocketAirburstHoldT >= TUNING.rocketAirburst.holdDelay) {
      return invLerp(TUNING.rocketAirburst.minRange, TUNING.rocketAirburst.maxRange, this.rocketAirburstRange);
    }
    if (this.iedPlant > 0) return this.iedPlant;
    const mode = def.mode;
    return mode === 'spin' ? this.spin : mode === 'charge' && LANCE_ON ? this.lance.level : this.chargeLevel;
  }

  /** The blade is out: the weapon in hand is swung, not fired. */
  private get bladeOut(): boolean {
    return WEAPONS[this.current].mode === 'melee';
  }

  /** Crosshair openness. Guns here are accurate, so only the pellet cone and the minigun's wobble show. */
  get spread(): number {
    const def = WEAPONS[this.current];
    return clamp(this.coneOf(def) / 0.06);
  }

  /** The fitted gun's pattern stretch across and up (the duckbill's flat fan), or undefined for a round cone. */
  get spreadShape(): Ellipse | undefined {
    return this.slots[this.current]?.def.ellipse;
  }

  /** The fitted gun's cone half-angle as its mods leave it (a barrel's, the Pound of Flesh choke's), radians. */
  get spreadAngle(): number {
    return this.slots[this.current]?.def.spread ?? 0;
  }

  /** The gun's cone, tightened by aiming down its sights. */
  private coneOf(def: WeaponDef): number {
    return def.spread * lerp(1, TUNING.ads.spread, this.aim);
  }

  private readonly blowIn = new THREE.Vector3();

  get swordStep(): number {
    return this.sword.step;
  }

  get guarding(): boolean {
    return this.bladeOut && this.sword.guarding;
  }

  get parrying(): boolean {
    return this.bladeOut && this.sword.parrying;
  }

  get loading(): boolean {
    return this.bladeOut && this.sword.loading;
  }

  get dashSlashing(): boolean {
    return this.current === 'sword' && this.sword.dashSlashing;
  }

  get instinctHoming(): boolean {
    return this.instinctExec?.homing === true;
  }

  get katanaDrawn(): boolean {
    return this.current === 'sword' && this.sword.isKatanaDrawn;
  }

  get katanaSlashIndicator(): KatanaSlashIndicator | null {
    if (this.bayonetUp && !this.kicker.active && !this.holstered && !this.occupied) return this.bayonet.indicator;
    return this.current === 'sword' || this.current === 'greatsword' ? this.sword.slashAim : null;
  }

  /** Katana Iaido sheath state machine (read by window.__op2.katanaIai for dev/test inspection). */
  get katanaSheath() {
    return this.sword.sheath;
  }

  /** The Autoraffica's smart aim: on, its circle and its lock. The HUD and the viewmodel read it. */
  get smartAim(): SmartAimView {
    return this.smart;
  }

  /** The left gun's smart aim, on only with the Autoraffica akimbo: the HUD's second crosshair and the left gun's turn. */
  get smartAimLeft(): SmartAimView {
    return this.smart.left;
  }

  /** Two guns in hand: the akimbo mod, or Berserk's SMGs. */
  get akimbo(): boolean {
    return this.akimboOn;
  }

  /** The cone the next round from the gun in hand will use, radians: 0 unless the SPRIG's Auto Sear is in full auto. */
  get searCone(): number {
    const def = this.slots[this.current].def;
    return this.searAuto(def) ? this.searConeFor(def) : 0;
  }

  /** How open full auto's cone is, 0 at rest to 1 at full; 0 unless the Auto Sear is in full auto. The viewmodel's frenzy. */
  get searLevel(): number {
    const def = this.slots[this.current].def;
    return this.searAuto(def) ? searLevelOf(this.bloom, def.sear!.cone) : 0;
  }

  /**
   * The Auto Sear: every draw of the SPRIG starts in full auto with its cone at rest (owner's order), whatever draws it: a
   * switch, the unholster after a call-in, a respawn. Says so if it had been on semi. Only its own selector is cleared.
   */
  private searRedraw(id: WeaponId): void {
    const sear = this.slots[id].def.sear;
    if (!sear) return;
    const was = this.selector.get(id);
    this.selector.delete(id);
    this.bloom = sear.cone.start;
    this.bloomSince = 0;
    if (was !== undefined && was !== 'auto') this.ctx.hud.callout?.(sear.labels.auto);
  }

  /** The SPRIG with its Auto Sear, on full auto: the one gun whose rounds scatter (sprig.ts). */
  private searAuto(def: WeaponDef): boolean {
    return def.sear !== undefined && this.selectOf(def) === 'auto';
  }

  private searConeFor(def: WeaponDef): number {
    return searConeOf(this.bloom, def.sear!.cone, this.aim, this.ctx.player.grounded === false, def.akimbo === true);
  }

  /** Akimbo fires the two guns in turn, so a trigger's rate is twice one gun's. */
  private get ak(): number {
    return this.akimboOn ? 2 : 1;
  }

  /** The Gimlet or Bodkin launcher is up: its shots, its reload and its count on the HUD. */
  get launcherUp(): boolean {
    return this.glUp;
  }

  /** Bodkin OICW 20 mm smart launcher state for the HUD rangefinder and airburst readout. */
  get oicw(): OicwView {
    const v = this.oicwView;
    v.active = this.glUp && this.current === 'bodkin';
    v.aiming = v.active && this.aimT > 0.25;
    v.range = v.aiming ? this.oicwRange : null;
    v.locked = v.active ? this.oicwLocked : null;
    return v;
  }

  /** Rocket Launcher airburst fuze (`rocketAirburst`) hold-to-dial state for the HUD and optic readout. */
  get rocketAirburst(): RocketAirburstView {
    const v = this.rocketAirburstView;
    const active = this.current === 'rocket' && this.slots.rocket.def.airburstFuze === true;
    v.active = active;
    v.dialing = active && this.rocketAirburstHolding && this.rocketAirburstHoldT >= TUNING.rocketAirburst.holdDelay;
    v.range = this.rocketAirburstRange;
    v.lase = active ? this.rocketAirburstLase : null;
    return v;
  }

  private resetRocketAirburst(): void {
    this.releaseT = -1;
    this.rocketAirburstHolding = false;
    this.rocketAirburstHoldT = 0;
    this.rocketAirburstRange = TUNING.rocketAirburst.minRange;
    this.rocketAirburstLase = null;
    this.rocketAirburstLastTick = 0;
    this.pendingAirburstDist = 0;
  }

  private launcherSlotOf(id: WeaponId): Slot {
    return id === 'bodkin' ? this.oicwSlot : this.glSlot;
  }

  private isLauncherSlot(s: Slot): boolean {
    return s === this.glSlot || s === this.oicwSlot;
  }

  private resetHyper(): void {
    this.hyperLeft = 0;
    this.hyperArmed = true;
    this.hyperReleaseT = 0;
  }

  /** What the trigger and R work now: the gun in hand, or its launcher while that is up. */
  private get held(): Slot {
    return this.glUp ? this.launcherSlotOf(this.current) : this.slots[this.current];
  }

  /** A gun's selector: its first mode until hold R steps it on; its primary mode with a launcher fitted, whose hold R raises it. */
  private selectOf(def: WeaponDef): FireSelect {
    if (!def.select) return 'auto';
    if (def.launcher) return def.select.modes[0]!;
    const saved = this.selector.get(def.id);
    return saved !== undefined && def.select.modes.includes(saved) ? saved : def.select.modes[0]!;
  }

  /** Electronic RPM selector index for a `rateSelect` gun (Metal Storm), defaulting to 0 (lowest RPM). */
  private rateIndex(def: WeaponDef): number {
    return this.rateMode.get(def.id) ?? 0;
  }

  /** Active electronic RPM mode for a `rateSelect` gun, or undefined. */
  private rateOf(def: WeaponDef) {
    const r = def.rateSelect;
    return r ? r.modes[this.rateIndex(def)] ?? r.modes[0]! : undefined;
  }

  /** Pushes a `rateSelect` weapon's RPM tier (0..1) into the viewmodel charge channel to drive its LED strip & readout. */
  private syncRateCharge(): void {
    const def = this.slots[this.current].def;
    if (!def.rateSelect) return;
    const modes = def.rateSelect.modes;
    const tier = modes.length > 1 ? this.rateIndex(def) / (modes.length - 1) : 0;
    this.ctx.viewmodel.setCharge(tier);
  }

  /**
   * The `altAmmo` label of the gun in hand while it is loaded, else '': the HUD wears it on the gun's name. The Gimlet's is
   * its launcher or its bursts; an ammo mod's is AP or HP; Metal Storm's is its active electronic RPM setting.
   */
  get ammoMode(): string {
    if (this.bayonetUp) return this.bayonet.counterReady ? 'COUNTER' : 'BAYONET';
    const def = this.slots[this.current].def;
    const alt = def.altAmmo;
    if (this.glUp) {
      if (this.current === 'bodkin') {
        return this.oicwLocked !== null ? `20MM AB ${this.oicwLocked.toFixed(1)}M` : '20MM IMPACT';
      }
      return 'LAUNCHER';
    }
    if (def.rateSelect) {
      const label = this.rateOf(def)!.label;
      return def.round === 'grenade' ? `40MM · ${label}` : label;
    }
    if (this.current === 'mgl') {
      const planted = this.combat.projectiles.stickyCount('mgl');
      if (alt && this.altLoaded.has('mgl')) return planted > 0 ? `${alt.label} · ${planted}` : alt.label;
      if (planted > 0) return `HE · ${planted}`;
      return alt ? 'HE' : '';
    }
    if (this.current === 'satchel') {
      const planted = this.combat.projectiles.stickyCount('satchel');
      if (def.charge === 'ied' && planted > 0 && this.iedPlant <= 0) return this.iedPhone > 2 ? 'RINGING' : this.iedPhone >= 2 ? `RMB RING IT · ${planted}` : `RMB ANTENNA · ${planted}`;
      return planted > 0 && def.charge !== 'ied' ? `RMB DETONATE · ${planted}` : def.charge ? CHARGE_LABEL[def.charge] : 'TOSS';
    }
    if (this.current === 'gaff') {
      const r = this.ctx.input.labelFor?.('reload') || 'R';
      if (!this.harpoon.ropeOut) return this.gaffHook ? 'GRAPPLE HOOK' : `SPEAR · HOLD ${r} HOOK`;
      const fire = this.ctx.input.labelFor?.('fire') || 'LMB';
      return `${this.harpoon.reeling ? 'REELING' : `HOLD ${fire} REEL`} · ${r} CUT`;
    }
    if (this.current === 'rocket') {
      let label = def.wp ? 'WP'
        : def.thermo ? 'THERMOBARIC'
        : def.tandem ? 'TANDEM'
        : def.bunker ? 'BUNKER'
        : def.tripwire ? 'TRIPWIRE'
        : '';
      if (def.siege) label = label ? `SIEGE · ${label}` : 'SIEGE';
      const planted = this.combat.projectiles.tripwireCount?.() ?? 0;
      if (planted > 0) {
        const tw = `${planted}/${TUNING.rocketTripwire.maxActive}`;
        label = label ? `${label} · ${tw}` : `TW ${tw}`;
      }
      if (def.airburstFuze) {
        const ab = this.rocketAirburstHolding && this.rocketAirburstHoldT >= TUNING.rocketAirburst.holdDelay
          ? `AB ${Math.round(this.rocketAirburstRange)}M`
          : 'AB FUZE';
        label = label ? `${label} · ${ab}` : ab;
      }
      return label;
    }
    if (def.bellows) return this.bellows.status;
    if (this.current === 'lance' && LANCE_ON) {
      if (this.lance.ventRemaining > 0) return 'VENTING';
      const base = this.lance.mode === 'ball' ? 'BALL' : 'BEAM';
      const st = this.lance.stored;
      if (st) {
        const storedIsBall = st === 'giant' || st === 'overgiant';
        const inMatch = storedIsBall === (this.lance.mode === 'ball');
        if (inMatch) return st === 'overbeam' || st === 'overgiant' ? 'OVERCHARGE · STORED' : `${base} · STORED`;
        return storedIsBall ? 'BEAM · BALL STORED' : 'BALL · BEAM STORED';
      }
      if (this.lance.overchargeReady) return 'OVERCHARGE';
      return base;
    }
    // An ammo mod (AP or HP) comes first, beside the Gimlet's bursts or Shear's hyperburst.
    const load = def.load === 'plusP' ? '+P' : def.load ? def.load.toUpperCase() : '';
    const sel = this.selectOf(def);
    if (def.hyperBurst && sel === 'auto') return load ? `${load} · HYPER` : 'HYPER';
    if (sel !== 'auto') return load ? `${load} · ${sel.toUpperCase()}` : sel.toUpperCase();
    // The Autoraffica: its bursts, or smart paint-then-snap mode and current lock/mark state.
    if (def.smart) {
      const mode = !this.smart.on
        ? 'BURST'
        : this.smart.phase === 'firing'
          ? 'SMART · LOCK'
          : this.smart.phase === 'painting'
            ? (this.smart.markCount > 0 ? `SMART · MARK ${this.smart.markCount}` : 'SMART · MARK')
            : 'SMART';
      return load ? `${load} · ${mode}` : mode;
    }
    if (def.raufoss) return 'RAUFOSS';
    return load || (alt && this.altLoaded.has(this.current) ? alt.label : '');
  }

  /** Hands over a mod, unfitted. */
  grantMod(id: ModId): void {
    this.mods.add(id);
  }

  /**
   * Fits a mod held (`on`) or takes it off, and the gun fires its patched row (mods.ts) from the next shot. Returns whether it is
   * fitted now. The rule that it never changes in a fight is the shop's: the lab fits one anywhere.
   */
  fitMod(id: ModId, on = true): boolean {
    const weapon = MODS[id].weapon;
    if (on && this.mods.has(id)) {
      // One optic and one kind of round to a gun: fitting one takes the other of its slot off, and anything it shuts out (the
      // Harrow's SD barrel and a muzzle device: `modsClash`).
      for (const m of MOD_ORDER) if (modsClash(id, m)) this.fitted.delete(m);
      this.fitted.add(id);
    } else this.fitted.delete(id);
    this.fittedVersion++;
    const wasTank = !!this.slots[weapon].def.packFed;
    const wasUnit = this.slots[weapon].def.ammoUnit ?? 1;
    const nextDef = moddedDef(weapon, this.fitted);
    this.slots[weapon].def = nextDef;
    if (weapon === 'furrow' && this.current === weapon && !this.bayonet.fitted) {
      this.bayonet.cancel();
      this.bayonetMode = false;
      this.rHeld = -1;
    }
    if (weapon === 'gimlet') {
      // The shield carries the launcher leaf. Rifle optics and their zoom stay on the rifle.
      this.glSlot.def = nextDef.launcher && this.fitted.has('gimletHeatShield')
        ? { ...LAUNCHER, ads: { zoom: 0.22, time: 0.21 } } : LAUNCHER;
      if (this.current === weapon && this.glUp && !this.glSlot.def.ads) this.aimOn = false;
    }
    if (weapon === 'bodkin') {
      // Keep the 20 mm launcher's TA/FCS ADS magnification synced with the Bodkin's fitted optic (e.g. 4x ACOG).
      this.oicwSlot.def = { ...OICW_LAUNCHER, ads: nextDef.ads ?? OICW_LAUNCHER.ads };
      if (!nextDef.launcher) {
        this.oicwLocked = null;
        this.oicwRange = null;
      }
    }
    if (weapon === 'rocket' && !nextDef.airburstFuze) this.resetRocketAirburst();
    // A magazine or caliber conversion mod changes what the gun holds: overflow goes back to reserve, clamped to maxReserve.
    const a = this.slots[weapon].ammo;
    if (wasUnit !== (nextDef.ammoUnit ?? 1)) this.recount(this.slots[weapon], wasUnit);
    if (a.magSize !== nextDef.magSize) {
      a.magSize = nextDef.magSize;
      if (a.mag > a.magSize) {
        a.reserve += a.mag - a.magSize;
        a.mag = a.magSize;
      }
    }
    const isTank = !!nextDef.packFed;
    if (!wasTank && isTank) {
      // Fitting a pack-fed mod folds the magazine into one direct-fed reserve pool and cancels any active reload.
      a.maxReserve = nextDef.maxReserve;
      a.reserve = Math.min(a.maxReserve, a.reserve + a.mag);
      a.mag = 0;
      if (weapon === this.current && this.reloading) this.endReload(false);
    } else if (wasTank && !isTank) {
      // Unfitting a pack-fed mod pours a fresh magazine back out of the reserve pool.
      const load = Math.min(a.magSize, a.reserve);
      a.mag = load;
      a.maxReserve = nextDef.maxReserve;
      a.reserve = Math.min(a.maxReserve, a.reserve - load);
    } else if (a.maxReserve !== nextDef.maxReserve) {
      a.maxReserve = nextDef.maxReserve;
      if (a.reserve > a.maxReserve) a.reserve = a.maxReserve;
    }
    // Fitting or taking off the launcher or a trigger mod that changes fire modes resets stale selector state.
    const savedSelect = this.selector.get(weapon);
    if (MODS[id].patch.launcher || (savedSelect !== undefined && !nextDef.select?.modes.includes(savedSelect))) {
      this.selector.delete(weapon);
    }
    if (!nextDef.altAmmo) this.altLoaded.delete(weapon);
    if (weapon === this.current) {
      if (!nextDef.ads) this.aimOn = false;
      this.clearScope(false);
      this.resetHyper();
    }
    if (!this.slots[this.current].def.launcher) this.glUp = false;
    return this.fitted.has(id);
  }

  /** Counts the slot's ammo in its new row's rounds (`ammoUnit`): three plain rockets are one siege rocket, and back again. */
  private recount(s: Slot, wasUnit: number): void {
    const a = s.ammo;
    const unit = s.def.ammoUnit ?? 1;
    const plain = (a.mag + a.reserve) * wasUnit + (s.odd ?? 0);
    const whole = Math.floor(plain / unit);
    s.odd = plain % unit;
    a.magSize = s.def.magSize;
    a.maxReserve = s.def.maxReserve;
    a.mag = a.mag > 0 ? Math.min(a.magSize, whole) : 0;
    a.reserve = Math.min(a.maxReserve, whole - a.mag);
  }

  /** Right click on a gun with two kinds of round: the other kind, a click, and its name under the crosshair. */
  private toggleAmmo(id: WeaponId, label: string): void {
    const c = this.ctx;
    const on = !this.altLoaded.has(id);
    if (on) this.altLoaded.add(id);
    else this.altLoaded.delete(id);
    const o = this.playOptions;
    o.position = undefined;
    o.volume = 1;
    o.pitch = on ? 1.25 : 0.9;
    o.pitchJitter = 0;
    c.audio.play('reload_bolt', o);
    c.hud.callout?.(on ? label : id === 'mgl' ? 'HE' : id === 'gaff' ? 'SPEAR GUN' : 'STANDARD');
  }

  /** The Gaff's grapple hook is loaded, not its spear. */
  get gaffHook(): boolean {
    return this.altLoaded.has('gaff');
  }

  /** Missions that hand out the Gaff to climb with start it on the hook. */
  setGaffHook(on: boolean): void {
    if (on) this.altLoaded.add('gaff');
    else this.altLoaded.delete('gaff');
  }

  /** The Quiver's marks while it is in hand, the Judge's locks, or the Autoraffica's painted heads. */
  get paint(): PaintView | undefined {
    const def = WEAPONS[this.current];
    if (def.smart && this.smart.on) return this.smart;
    return def.mode === 'paint' ? this.painter : def.altFan ? this.fan : undefined;
  }

  /** The gun's rounds; with no id, what the trigger works now, which is the launcher's while it is up. */
  ammo(id?: WeaponId): AmmoState {
    return id === undefined ? this.held.ammo : this.slots[id].ammo;
  }

  give(id: WeaponId): void {
    if (this.owned.has(id)) {
      this.addReserve(this.slots[id], 0.5);
      return;
    }
    this.own(id);
    const s = this.slots[id];
    s.ammo.mag = s.def.packFed ? 0 : s.def.magSize;
    s.ammo.reserve = s.def.reserve;
    s.odd = 0;
    this.ctx.events.emit('weapon:unlocked', { weapon: id });
    // A weapon that lands on a key already in use (the autocannon beside the Sabot) says how to reach it.
    const family = familyOfSlot(s.def.slot);
    if (family.some(other => other !== id && this.owned.has(other))) {
      this.ctx.hud.feed(`${s.def.name}: PRESS ${s.def.slot} AGAIN`, '#39e0ff');
    }
  }

  setLoadout(weapons: readonly WeaponId[], grenades?: number | LoadoutOptions, opts?: LoadoutOptions): void {
    const options = typeof grenades === 'object' && grenades !== null ? grenades : opts;
    const grenadeCount = typeof grenades === 'number' ? grenades : undefined;
    this.combat.projectiles.clearStickies();
    this.aimSuppress = false;
    this.stopEverything();
    this.owned.clear();
    this.slotLast.clear();
    this.issueWeapons(weapons);
    if (grenadeCount !== undefined) this.grenades = grenadeCount;
    const first = weapons[0] ?? 'fists';
    const gun = weapons.find(id => WEAPONS[id].mode !== 'melee') ?? first;
    this.current = first;
    this.lastWeapon = weapons[1] ?? first;
    this.lastGun = gun;
    if (options?.exclusiveMods) {
      this.mods.clear();
      for (const id of [...this.fitted]) this.fitMod(id, false);
    }
    if (options?.mods) {
      for (const id of options.mods) {
        this.grantMod(id);
        this.fitMod(id, true);
      }
    }
    if (options?.exclusiveMods || (options?.mods && options.mods.length > 0)) {
      for (const id of weapons) {
        const s = this.slots[id];
        s.ammo.magSize = s.def.magSize;
        s.ammo.mag = s.def.packFed ? 0 : s.def.magSize;
        s.ammo.reserve = s.def.reserve;
        s.odd = 0;
        s.ammo.maxReserve = s.def.maxReserve;
      }
    }
    // Start key 5 on bare hands. Other keys draw the first weapon the loadout names on each.
    if (this.owned.has('fists')) this.slotLast.set(WEAPONS.fists.slot, 'fists');
    for (const id of weapons) if (!this.slotLast.has(WEAPONS[id].slot)) this.slotLast.set(WEAPONS[id].slot, id);
    this.preRestrictWeapon = null;
    if (this._allowedSlot !== null) {
      const allowed = this.ownedInSlot(this._allowedSlot);
      if (allowed.length > 0) {
        this.current = allowed[0]!;
        this.slotLast.set(this._allowedSlot, this.current);
      } else {
        this._allowedSlot = null;
      }
    }
    if (this.holstered) {
      this.ctx.viewmodel.holster?.(0.01);
    } else {
      this.ctx.viewmodel.equip?.(this.current, 0.01);
      if (this.current === 'sword') this.sword.onKatanaEquipped();
    }
  }

  /**
   * Takes a gun out of the arsenal (sold back, or dropped) with every mod held for it, and returns it as a kit; null when it is
   * the last gun (unless `allowLast` is true for boss confiscation, where it switches to melee while the gun lies nearby).
   */
  part(id: WeaponId, allowLast = false): GunKit | null {
    if (id === 'fists') return null;
    if (!allowLast && !keepsAGun(this.owned, id)) return null;
    const fallback = [this.lastGun, this.lastWeapon, ...this.owned].find(o => o !== id && this.owned.has(o) && WEAPONS[o].mode !== 'melee')
      ?? (allowLast ? [...this.owned].find(o => o !== id && this.owned.has(o)) : undefined);
    if (this.current === id && !fallback) return null;
    if (id === 'mgl' || id === 'satchel') this.detonateStickies(id, true);
    const a = this.slots[id].ammo;
    const mods = MOD_ORDER.filter(m => MODS[m].weapon === id && this.mods.has(m));
    const kit: GunKit = { weapon: id, mods, fitted: mods.filter(m => this.fitted.has(m)), mag: a.mag, reserve: a.reserve };
    if (this.current === id && fallback) {
      this.switchTo(fallback);
    }
    this.owned.delete(id);
    for (const m of mods) {
      this.fitMod(m, false);
      this.mods.delete(m);
    }
    if (this.slotLast.get(WEAPONS[id].slot) === id) this.slotLast.delete(WEAPONS[id].slot);
    if (this.lastWeapon === id) this.lastWeapon = this.current;
    if (this.lastGun === id) this.lastGun = this.current;
    this.selector.delete(id);
    this.rateMode.delete(id);
    this.altLoaded.delete(id);
    return kit;
  }

  /** The drop key's part: the gun in hand, unless the hands are busy with it (a reload, a draw, a swing, a grenade, a Gun Kata). */
  dropHeld(): GunKit | null {
    const busy = this.reloading || this.drawLeft > 0 || this.holstered || this.occupied > 0 || this.cooking || this.glUp || this.pendingSwitch !== null
      || this.sword.committed || this.kicker.active || this.bayonet.ownsHands || this.salvoLeft > 0 || this.kataQueue.length > 0 || this._allowedSlot !== null;
    return busy ? null : this.part(this.current);
  }

  /** Boss confiscation: forcibly parts ONLY the currently held firearm (never holstered weapons), switching to another weapon or melee. */
  confiscateHeld(): GunKit | null {
    const id = this.current;
    if (WEAPONS[id].mode === 'melee') return null;
    return this.part(id, true);
  }

  /** A kit taken: the gun with its mods and rounds, drawn. One already owned takes the mods, and the rounds into its reserve. */
  receive(kit: GunKit): void {
    const id = kit.weapon;
    const fresh = this.own(id);
    for (const m of kit.mods) this.grantMod(m);
    for (const m of kit.fitted) this.fitMod(m, true);
    const a = this.slots[id].ammo;
    if (fresh) {
      this.slots[id].odd = 0;
      if (this.slots[id].def.packFed) {
        a.mag = 0;
        a.reserve = Math.min(a.maxReserve, kit.reserve + kit.mag);
      } else {
        a.mag = Math.min(kit.mag, a.magSize);
        a.reserve = Math.min(a.maxReserve, kit.reserve + kit.mag - a.mag);
      }
      this.ctx.events.emit('weapon:unlocked', { weapon: id });
      this.switchTo(id);
    } else {
      // The kit counts in its own fit's rounds, and this gun in its own.
      const plain = (kit.mag + kit.reserve) * (moddedDef(id, new Set(kit.fitted)).ammoUnit ?? 1);
      a.reserve = Math.min(a.maxReserve, a.reserve + Math.floor(plain / (this.slots[id].def.ammoUnit ?? 1)));
    }
  }

  private addReserve(s: Slot, fraction: number): void {
    s.ammo.reserve = Math.min(s.ammo.maxReserve, s.ammo.reserve + Math.ceil(s.ammo.maxReserve * fraction));
  }

  addAmmo(fraction: number): void {
    for (const id of WEAPON_ORDER) this.addReserve(this.slots[id], fraction);
    this.addReserve(this.glSlot, fraction);
    this.addReserve(this.oicwSlot, fraction);
  }

  addGrenades(count: number): void {
    this.grenades = Math.min(TUNING.grenade.max, this.grenades + count);
  }

  loadMagazine(fraction: number, fromReserve: boolean): number {
    const s = this.held;
    const a = s.ammo;
    if (s.def.mode === 'melee' || s.def.bottomless || a.magSize <= 0 || !(fraction > 0)) return 0;
    const rounds = Math.ceil(a.magSize * fraction);
    if (s.def.packFed) {
      if (fromReserve) return 0;
      const gained = Math.min(rounds, a.maxReserve - a.reserve);
      if (gained <= 0) return 0;
      a.reserve += gained;
      this.drySwap = -1;
      return gained;
    }
    const gained = Math.min(rounds, a.magSize - a.mag, fromReserve ? a.reserve : Infinity);
    if (gained <= 0) return 0;
    a.mag += gained;
    if (fromReserve) a.reserve -= gained;
    this.autoReload = this.drySwap = -1;
    if (this.reloading) {
      this.ctx.viewmodel.cancelReload?.();
      this.endReload(false);
    }
    return gained;
  }

  private feedGun(): void {
    const id = this.bladeOut ? this.lastGun : this.current;
    const a = this.slots[id].ammo;
    a.reserve = Math.min(a.maxReserve, a.reserve + Math.ceil(a.magSize * TUNING.ammo.swordKillMags));
  }

  /** A floor, not a gift: it only reaches a gun that came out of the wave nearly empty. */
  private liftReserves(): void {
    for (const id of this.owned) {
      const a = this.slots[id].ammo;
      a.reserve = Math.max(a.reserve, Math.ceil(a.maxReserve * TUNING.ammo.waveFloor));
    }
    const g = this.glSlot.ammo;
    if (this.fitted.has('gimletGl')) g.reserve = Math.max(g.reserve, Math.ceil(g.maxReserve * TUNING.ammo.waveFloor));
    const o = this.oicwSlot.ammo;
    if (this.fitted.has('bodkinOicw')) o.reserve = Math.max(o.reserve, Math.ceil(o.maxReserve * TUNING.ammo.waveFloor));
  }

  refillMagazines(): void {
    for (const id of WEAPON_ORDER) {
      const s = this.slots[id];
      if (s.def.packFed) {
        s.ammo.mag = 0;
        s.ammo.reserve = Math.min(s.ammo.maxReserve, s.ammo.reserve + s.def.magSize);
      } else {
        s.ammo.mag = s.def.magSize;
      }
    }
    this.glSlot.ammo.mag = LAUNCHER.magSize;
    this.oicwSlot.ammo.mag = OICW_LAUNCHER.magSize;
    if (this.reloading) this.endReload(false);
  }

  setHolstered(holstered: boolean, maxDraw = Infinity): void {
    if (this.holstered === holstered) return;
    this.holstered = holstered;
    if (holstered) {
      if (this.current === 'mgl') this.detonateStickies('mgl', true);
      if (this.cooking) this.throwGrenade(this.cookLeft, 1);
      this.kicker.abortKneeBeat();
      this.stopEverything(true);
      this.ctx.viewmodel.holster(0.18);
    } else {
      this.beginDraw(this.current, false, maxDraw);
      if (this.ammoEmpty(this.current)) this.autoReload = TUNING.autoReloadDelay;
    }
  }

  get allowedSlot(): number | null {
    return this._allowedSlot;
  }

  private ownedInSlot(slot: number): WeaponId[] {
    const family = familyOfSlot(slot);
    const out: WeaponId[] = [];
    for (let i = 0; i < family.length; i++) {
      const id = family[i]!;
      if (this.owned.has(id)) out.push(id);
    }
    for (let i = 0; i < WEAPON_ORDER.length; i++) {
      const id = WEAPON_ORDER[i]!;
      if (WEAPONS[id].slot === slot && this.owned.has(id) && !out.includes(id)) out.push(id);
    }
    return out;
  }

  setAllowedSlot(slot: number | null): boolean {
    if (slot === null) {
      if (this._allowedSlot === null) return true;
      this._allowedSlot = null;
      const restore = this.preRestrictWeapon;
      this.preRestrictWeapon = null;
      // Restore the pre-vehicle weapon silently when holstered; if unholstered
      // (bailing out or switching straight to passenger while shooting), keep the held pistol in hand.
      if (this.holstered && restore && restore !== this.current && this.owned.has(restore)) {
        this.current = restore;
      }
      return true;
    }

    const candidates = this.ownedInSlot(slot);
    if (candidates.length === 0) return false;

    const alreadyInSlot = WEAPONS[this.current].slot === slot && this.owned.has(this.current);
    if (!alreadyInSlot && this._allowedSlot === null) {
      this.preRestrictWeapon = this.current;
    }
    this._allowedSlot = slot;

    if (!alreadyInSlot) {
      const remembered = this.slotLast.get(slot);
      const pick = remembered !== undefined && candidates.includes(remembered) ? remembered : candidates[0]!;
      if (this.holstered) {
        this.pendingSwitch = null;
        this.glUp = false;
        this.current = pick;
        this.slotLast.set(slot, pick);
      } else {
        this.switchTo(pick);
      }
    }
    return true;
  }

  /**
   * The Sandbox's terminals (src/proving) open over a live run and take every key: nothing in the hands may go off because a
   * button was let go. A cooked grenade gets its pin back and returns to the belt, a charge is dropped, nothing is fired or thrown.
   */
  standDown(): void {
    if (this.cooking) {
      this.cooking = false;
      this.grenades = Math.min(TUNING.grenade.max, this.grenades + 1);
      this.ctx.viewmodel?.cancelGrenade?.();
    }
    this.lance.cancel();
    this.kicker.abortKneeBeat();
    this.abortKneeFlurry();
    this.stopEverything();
  }

  occupy(seconds: number): void {
    // Hands given back while a kick runs: only the wall kick off a climb does that (the climb lets go as the kick starts).
    // Releasing the hands stops nothing, least of all that kick.
    if (seconds <= 0 && this.kicker.active) {
      this.occupied = 0;
      return;
    }
    if (this.cooking) this.throwGrenade(this.cookLeft, 1);
    this.stopEverything(true);
    this.occupied = seconds;
    // A climb takes the hands (and cuts the line) before the weapon frame. Feed the empty
    // Gaff when parkour gives them back, even if the player never presses fire again.
    if (seconds <= 0 && this.current === 'gaff' && this.held.ammo.mag === 0) this.autoReload = 0;
    if (this.current === 'sword' && !this.holstered) this.sword.syncIaidoView();
  }

  /** Riot shield state snapshot for HUD arm-fatigue meter and co-op sync. */
  get shield(): Readonly<RiotShieldState> {
    return this.riotShield.getState();
  }

  parryMelee(from: THREE.Vector3): boolean {
    if (this.current === 'fists') return this.sword.blockPunch(from);
    return this.bayonetUp && this.bayonet.checkMelee(from);
  }

  /** A swordsman's blow (overtime/bosses/duel): on the blade, the fists, the bayonet's check or the riot shield. */
  meetBlow(from: THREE.Vector3, blow: Blow): BlowMet | null {
    if (this.current === 'fists' || this.bladeOut || this.turning) return this.sword.meetBlow(from, blow);
    if (this.bayonetUp) return this.bayonet.checkMelee(from) ? 'parry' : null;
    if (!this.riotShield.active) return null;
    // The shield stands anything; what a blade does to it is tire the arm behind it.
    const incoming = this.blowIn.subVectors(this.ctx.player.position, from).setY(0).normalize();
    const res = this.riotShield.tryBlock(incoming, this.ctx.player.forward, blow.damage * (blow.crush ? 3 : 1.5));
    if (!res.blocked) return null;
    this.ctx.viewmodel.swing('block', 0.16);
    this.ctx.audio.play('riot_shield_hit', { volume: 0.9, pitch: 0.85 });
    if (res.exhaustedNow) this.ctx.hud.callout?.('SHIELD FATIGUED');
    return 'block';
  }

  bladeMet(how: 'block' | 'parry'): void {
    if (this.current === 'fists' || this.bladeOut) this.sword.thrownOff(how);
  }

  /** A right click has just gone down: another sword landing now is turned, whatever the blade is doing. */
  get turning(): boolean {
    return this.turnsBlades && this.sword.turning;
  }

  /** ...and nobody has been hammering the button, so that a press a moment late still would be. */
  get turnsLate(): boolean {
    return this.turnsBlades && this.sword.composed;
  }

  private get turnsBlades(): boolean {
    return this.current === 'fists' || this.current === 'sword' || this.current === 'greatsword';
  }

  get bladeGuard(): { readonly strain: number; readonly broken: number } {
    return this.sword.guardState;
  }

  guard(incoming: THREE.Vector3, damage = 20, opts?: GuardOptions): GuardResult {
    if (this.bayonetUp && !opts?.explosive && this.bayonet.check(incoming)) return 'block';
    if (this.bladeOut) return this.sword.guard(incoming);
    if (this.riotShield.active) {
      const res = this.riotShield.tryBlock(incoming, this.ctx.player.forward, damage, opts);
      if (res.blocked) {
        // Straight-back metallic impact jolt on the shield viewmodel (zero roll/yaw).
        this.ctx.viewmodel.swing('block', 0.16);
        if (res.exhaustedNow) {
          this.ctx.audio.play('weapon_draw_heavy', { pitch: 0.72, volume: 0.85 });
          this.ctx.hud.callout?.('SHIELD FATIGUED');
        }
        return 'block';
      }
    }
    return 'none';
  }

  consumeParryFeedback(): boolean {
    return this.bladeOut && this.sword.consumeParryFeedback();
  }

  /** Stops every continuous thing. Called on death, pause and holster, so nothing keeps roaring in a menu. */
  private stopEverything(keepStance = false): void {
    this.flushBoltPending();
    this.aimOn = false;
    this.kataQueue.length = 0;
    this.stopPaint();
    this.endContinuous();
    this.clearScope(false);
    this.cancelReload();
    this.sword.cancel();
    this.kicker.cancel();
    this.bayonet.cancel();
    if (!keepStance) this.bayonetMode = false;
    this.meleeHeldT = -1;
    this.cooking = false;
    this.chargeLevel = 0;
    this.chargeFull = false;
    this.spin = 0;
    this.spinning = false;
    this.rumble = 0;
    this.bloom = SPRIG.sear.cone.start;
    this.bloomSince = 0;
    this.handling.reset();
    this.mattockFire?.reset();
    this.pressBuffer = 0;
    this.autoReload = -1;
    this.drySwap = -1;
    this.burstLeft = 0;
    this.resetHyper();
    this.resetRocketAirburst();
    this.rHeld = -1;
    if (this.harpoon.ropeOut) this.harpoon.cut();
    this.ctx.viewmodel.setCharge(0);
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  update(): void {
    // The bursts a Lance beam booked go off whatever is in hand now, dead or holstered included.
    this.lance.tick();
    this.bellowsTicked = false;
    this.frame();
    const p = this.ctx.player;
    const dt = this.ctx.time.playerDt;
    if (!this.bellowsTicked) this.idleBellows(dt);
    this.updateHarpoon(dt);
    this.dropped.update(this.ctx.time.realDt);
    this.rigEye.copy(p.eye);
    this.rigYaw = p.yaw;
    this.rigPitch = p.pitch;
  }

  private updateHarpoon(dt: number): void {
    const h = this.harpoon;
    if (!h.active && !h.reloading && h.embeddedCount === 0 && this.current !== 'gaff') return;
    const c = this.ctx;
    const wasRopeOut = h.ropeOut;
    const active = this.current === 'gaff' && c.player.alive !== false && !this.holstered && !this.reloading
      && this.drawLeft <= 0 && this.occupied <= 0;
    const cutTapped = wasRopeOut && (!active || c.input.pressed('reload'));
    const reelHeld = active && c.input.isDown('fire');
    // That press was the cut: held on, it does not also switch to the spear.
    if (cutTapped) this.rHeld = -1;
    const muzzle = this.current === 'gaff' ? this.muzzle(false) : this.muzzleAt;
    h.update(dt, reelHeld, cutTapped, muzzle, c.player.eye, c.player.forward);
    if (this.current === 'gaff') {
      c.viewmodel.setCharge(h.reeling ? 1 : 0);
      if (wasRopeOut && !h.ropeOut) {
        const s = this.slots.gaff;
        // The hook came home on its cable: it is not spent.
        if (h.recovered) s.ammo.reserve = Math.min(s.ammo.maxReserve, s.ammo.reserve + 1);
        // An execution took the hands: the reload waits for the draw (`setHolstered`).
        if (s.ammo.mag === 0 && !this.holstered) {
          if (s.ammo.reserve > 0) this.startReload();
          else if (!this.modifiers.bottomlessMag) this.wentDry();
        }
      }
    }
  }

  private frame(): void {
    const c = this.ctx;
    const dt = c.time.playerDt;
    // Guidance is on only on a frame the launcher is up with its sight on, so a holster, a death or a switch lets go.
    ROCKET_LASER.on = false;
    QUIVER_WIRE.on = false;
    const smartSpec = WEAPONS[this.current].smart;
    this.smart.on = this.smartOn && smartSpec !== undefined && !this.holstered && c.player.alive !== false;
    this.smart.akimbo = this.smart.on && this.slots[this.current].def.akimbo === true;
    if (smartSpec) this.smart.cone = smartSpec.cone;
    if (!this.smart.on) this.smart.drop();
    this.kicker.tick(dt);
    if (c.player.parked === true && (this.kneeFlurry.active || this.kneeFlurry.prompting)) {
      this.kicker.abortKneeBeat();
    }
    this.kneeFlurry.update(c.time.realDt, id => this.returnFromKneeFlurry(id));
    this.sword.tick(this.kneeFlurry.swordDt() ?? dt);
    // Executions park the player until the draw. Holstering already cancelled the swing.
    if (this.bayonetMode && ((c.player.parked && !this.meleeHold?.locked?.()) || this._allowedSlot !== null || !this.bayonet.fitted)) {
      this.bayonet.cancel();
      this.bayonetMode = false;
      this.rHeld = -1;
    }
    this.bayonet.tick(dt);
    const heldDef = this.slots[this.current].def;
    const rumbleSpec = this.searAuto(heldDef) ? heldDef.sear!.rumble : heldDef.rumble;
    this.rumble = rumbleSpec ? rumbleDecay(this.rumble, rumbleSpec, dt) : 0;
    if (heldDef.sear) {
      this.bloom = bloomDecay(this.bloom, heldDef.sear.cone, this.bloomSince, dt);
      this.bloomSince += dt;
    }
    // RMB while holding MGL or Satchel Charge with planted charges immediately detonates all of them and suppresses ADS on that click.
    if (c.player.alive !== false && !this.holstered && this.occupied <= 0 && !this.inputLocked()
      && (this.current === 'mgl' || (this.current === 'satchel' && this.held.def.charge !== 'ied'))
      && c.input.pressed('aim') && this.combat.projectiles.stickyCount(this.current) > 0) {
      this.detonateStickies(this.current);
      if (this.current === 'satchel') {
        c.viewmodel.fire(0.35, false);
        const s = this.slots.satchel;
        if (s.ammo.mag === 0 && s.ammo.reserve === 0 && !this.modifiers.bottomlessMag) {
          this.drySwap = TUNING.ammo.swapDelay;
        }
      }
      this.aimOn = false;
      this.aimSuppress = true;
    } else if (!c.input.isDown('aim')) {
      this.aimSuppress = false;
    }
    this.updatePhone(dt);
    if (this.current === 'satchel') {
      c.viewmodel.setCharge(this.combat.projectiles.stickyCount('satchel') > 0 ? 1 : 0);
    }
    this.updateBrace(dt);
    this.updateAim(dt);
    // Back from the dead (a co-op respawn brings the body back with no draw): the gun in hand counts as drawn again.
    const alive = c.player.alive !== false;
    if (alive && !this.wasAlive) this.searRedraw(this.current);
    this.wasAlive = alive;
    if (!alive) {
      this.pressBuffer = 0;
      if (this.sword.loading || this.sword.holdingLoadPreview) this.sword.cancel();
      return;
    }

    for (const id of WEAPON_ORDER) {
      const s = this.slots[id];
      if (s.cooldown > 0) s.cooldown -= dt;
    }
    if (this.glSlot.cooldown > 0) this.glSlot.cooldown -= dt;
    if (this.oicwSlot.cooldown > 0) this.oicwSlot.cooldown -= dt;
    this.syncAkimbo();

    if (this.holstered) return;
    // Climbing a wall, both hands are on it and the gun is away, but the feet are free: F kicks off the wall (Kick.ts).
    if (this.occupied > 0 && c.player.state === 'climb' && this._allowedSlot === null && c.input.pressed('melee')
      && this.kicker.canStart && this.meleeHold?.locked?.() !== true) {
      this.occupied = 0;
      this.startKick();
      return;
    }
    if (this.occupied > 0) {
      this.occupied -= dt;
      if (this.current === 'sword' && !this.holstered) this.sword.syncIaidoView();
      return;
    }
    // Executions (enemies/outpost/executions): while a scene runs, the weapon takes no input at all: no switch, grenade,
    // fire or reload (detonation and ADS are gated above). A draw goes on.
    if (this.meleeHold?.locked?.() === true) {
      this.pressBuffer = 0;
      if (this.sword.loading || this.sword.holdingLoadPreview) this.sword.cancel();
      if (this.kneeFlurry.active || this.kneeFlurry.prompting) this.kicker.abortKneeBeat();
      if (this.drawLeft > 0) this.drawLeft = Math.max(0, this.drawLeft - dt);
      return;
    }

    if (this.meleeHeldT >= 0) {
      this.updateMeleeHold(dt);
      return;
    }

    // Pressing F during the flying-knee slow-mo prompt window triggers Knee Flurry before Kick consumes the key.
    let flurryTriggered = false;
    if (this._allowedSlot === null && c.input.pressed('melee') && this.kneeFlurry.prompting) {
      flurryTriggered = this.triggerKneeFlurry();
    }

    if (!this.kneeFlurry.active) this.readSwitch();
    if (this._allowedSlot === null && !this.kneeFlurry.active) this.updateGrenade(dt);
    this.updateZoom();
    this.wallReader.update(this.scopeShown && this.held.def.reader === true, this.held.def, c.time.realDt);
    this.directorEye.update(this.scopeShown && this.held.def.director === true, this.held.def, c.time.realDt);
    this.analyserEye.update(this.scopeShown && this.held.def.zooms !== undefined, this.held.def, this.modifiers.damage, c.time.realDt);
    this.seekPreview.update(this.held.def.fins !== undefined && !this.reloading && (this.scopeShown || this.aim > 0.6), this.held.def, c.time.realDt);
    this.updateLaser();
    this.updateDrySwap(dt);

    if (this.kicker.active) {
      // Read the next press during recovery if the previous strike opened a follow-up.
      const press = this._allowedSlot === null && c.input.pressed('melee');
      if (press) this.kicker.queue();
      if ((press && this.kicker.canStart) || (this._allowedSlot === null && this.kicker.wanted)) {
        this.startKick();
        if (this.current === 'sword' && !this.holstered) this.sword.syncIaidoView();
        return;
      }
      this.kicker.update(dt);
      this.endContinuous();
      if (this.current === 'sword' && !this.holstered) this.sword.syncIaidoView();
      return;
    }

    if (this.drawLeft > 0) {
      this.drawLeft -= dt;
      if (this.drawLeft > 0) {
        // Let a late tap finish the draw. Charge, stream and melee inputs have their own hold/release rules.
        const mode = this.held.def.mode;
        if (!this.bayonetUp && (mode === 'auto' || mode === 'semi')) this.bufferPress(dt);
        return;
      }
    }

    // An F pressed just before the last kick was over.
    if (!flurryTriggered && !this.kneeFlurry.active && this._allowedSlot === null && this.kicker.wanted && !this.bayonet.committed) {
      this.startKick();
      return;
    }
    if (!flurryTriggered && !this.kneeFlurry.active && this._allowedSlot === null && c.input.pressed('melee')
      && this.kicker.canStart && !this.bayonet.committed && !this.sword.committed) {
      this.meleePress();
      return;
    }

    if (this.bladeOut) {
      const swordDt = this.kneeFlurry.swordDt() ?? dt;
      // A loadout or a reset can put a blade in hand without a draw: the swings are always the ones of the weapon held.
      this.sword.equip(this.current);
      this.sword.update(swordDt);
      return;
    }
    const alt = this.slots[this.current].def.altAmmo;
    if (alt && !alt.hold && c.input.pressed('aim')) this.toggleAmmo(this.current, alt.label);
    if (this.kataQueue.length > 0) {
      this.updateKata(dt);
      return;
    }
    const wasBlade = this.bayonetUp;
    this.updateReload(dt);
    if (this.bayonetUp) {
      this.bayonet.update(dt);
      return;
    }
    if (wasBlade) return; // No shot on the switch back, even with a held trigger.
    this.updateGun(dt);
    this.applyHandling(dt);
  }

  private abortKneeFlurry(): void {
    this.kneeFlurry.abort(id => {
      if (this.ctx.player.alive === false || !this.owned.has(id)) return;
      if (this.holstered) {
        this.current = id;
        this.ctx.viewmodel.equip(id, 0);
      } else {
        this.switchTo(id);
      }
    });
  }

  private returnFromKneeFlurry(id: WeaponId): void {
    if (this.holstered || this.ctx.player.alive === false || !this.owned.has(id)) return;
    this.switchTo(id);
  }

  private triggerKneeFlurry(): boolean {
    if (!this.kneeFlurry.tryTrigger(this.current, this.owned.has('sword'))) return false;
    this.kicker.restartKneeBeat();
    const from = this.current;
    this.flushBoltPending();
    if (from === 'mgl') this.detonateStickies('mgl', true);
    if (from === 'gaff' && this.harpoon.ropeOut) this.harpoon.cut();
    if (from === 'sword') this.sword.onKatanaUnequipped();
    this.aimOn = false;
    this.aimSuppress = false;
    this.aimT = 0;
    this.kataQueue.length = 0;
    this.stopPaint();
    this.endContinuous();
    this.clearScope(false);
    this.cancelReload();
    this.kicker.cancel();
    this.ctx.viewmodel.cancelKick?.();
    this.bayonet.cancel();
    this.bayonetMode = false;
    this.chargeLevel = 0;
    this.chargeFull = false;
    this.spin = 0;
    this.spinning = false;
    this.rumble = 0;
    this.bloom = SPRIG.sear.cone.start;
    this.bloomSince = 0;
    this.handling.reset();
    this.mattockFire?.reset();
    this.pressBuffer = 0;
    this.autoReload = -1;
    this.drySwap = -1;
    this.burstLeft = 0;
    this.resetHyper();
    this.resetRocketAirburst();
    this.rHeld = -1;
    this.glUp = false;
    this.drawLeft = 0;
    this.pendingSwitch = null;
    this.current = 'sword';
    this.slotLast.set(WEAPONS.sword.slot, 'sword');
    if (from !== 'sword') {
      this.lastWeapon = from;
      if (WEAPONS[from].mode !== 'melee') this.lastGun = from;
    }
    this.ctx.viewmodel.setCharge(0);
    this.ctx.viewmodel.equip('sword', 0);
    this.sword.startKneeFlurryDraw();
    if (from !== 'sword') this.ctx.events.emit('weapon:switched', { from, to: 'sword' });
    return true;
  }

  private syncAkimbo(): void {
    const on = (this.modifiers.akimbo && this.current === 'smg') || this.slots[this.current].def.akimbo === true;
    if (on === this.akimboOn) return;
    this.akimboOn = on;
    this.ctx.viewmodel.setAkimbo(on);
  }

  /**
   * The Gun Kata brain chip (kata.ts): with two guns in hand, every man in `KATA.radius` and in sight, all the way round, gets a
   * round in the head, a gun at a time, `KATA.step` apart, from the magazine. Spends nothing and returns why when it cannot go.
   */
  kata(): KataResult {
    if (!this.akimboOn) return 'noAkimbo';
    const c = this.ctx;
    const s = this.slots[this.current];
    if (this.kataQueue.length > 0 || this.holstered || this.occupied > 0 || this.drawLeft > 0 || this.reloading || !this.canShoot(s)
      || c.player.alive === false) return 'busy';
    this.kataTargets(this.kataQueue);
    if (this.kataQueue.length === 0) return 'noTargets';
    this.kataAt = 0;
    this.kataClock = 0;
    this.pressBuffer = 0;
    this.burstLeft = 0;
    this.aimOn = false;
    return 'go';
  }

  /**
   * Who a Gun Kata would shoot now, in its order, into `out`: every man in reach and in sight all the way round, but a man with his
   * hands up, who is a bounty and not a target. The brain chip lights these red while it charges, and the burst is these.
   */
  kataTargets(out: EnemyInstance[]): EnemyInstance[] {
    const c = this.ctx;
    out.length = 0;
    const found = kataTargets(c.player.eye, c.player.forward, c.enemies.alive, e => e.center, (from, to) => {
      const d = this.kataDir.subVectors(to, from);
      const dist = d.length();
      return dist < 0.1 || !c.physics.raycast(from, d.divideScalar(dist), dist, CG.World);
    });
    for (const e of found) if (e.alive && !soldierOf(e)?.surrendered) out.push(e);
    return out;
  }

  private updateKata(dt: number): void {
    const s = this.slots[this.current];
    this.kataClock -= dt;
    while (this.kataClock <= 0 && this.kataAt < this.kataQueue.length) {
      const e = this.kataQueue[this.kataAt++]!;
      if (!e.alive) continue;
      // Dry: the kata ends there and the reload follows.
      if (!this.canShoot(s)) break;
      this.kataShot(s, e);
      this.kataClock += KATA.step;
    }
    if (this.kataAt >= this.kataQueue.length || !this.canShoot(s)) this.kataQueue.length = 0;
  }

  /** One round of a kata into `e`'s head, from the next hand, that gun snapped toward him and its tracer from his side. */
  private kataShot(s: Slot, e: EnemyInstance): void {
    const c = this.ctx;
    const left = this.leftNext;
    this.leftNext = !left;
    const eye = c.player.eye;
    const head = this.combat.headOf(e, this.kataFrom);
    const dir = this.kataDir.subVectors(head, eye).normalize();
    const turn = bearing(eye, c.player.forward, head);
    const yaw = turn > Math.PI ? turn - Math.PI * 2 : turn;
    c.viewmodel.kataSnap?.(left, -yaw);
    this.consume(s);
    this.note.rays = 1;
    this.note.aimed = true;
    this.note.to.copy(head);
    this.shotFeedback(s.def, left, 0.6, 0, dir);
    const shot = this.fillShot(s.def, s.def.damage * this.shotDamageMult());
    // Off to the side or behind, a tracer from the muzzle would cross the screen: it leaves from his side of the player instead.
    if (Math.abs(yaw) > 0.6) shot.tracerFrom = this.kataFrom.copy(eye).addScaledVector(dir, 0.8).setY(eye.y - 0.3);
    this.combat.fireAtHead(eye, e, shot);
  }

  private readSwitch(): void {
    const { input } = this.ctx;
    for (let i = 0; i < SLOT_ACTIONS.length; i++) {
      if (this._allowedSlot !== null && i !== this._allowedSlot) continue;
      if (!input.pressed(SLOT_ACTIONS[i]!)) continue;
      // The key of the slot in hand steps through its family. Any other key draws what was last held there.
      const id = pressSlot(i, this.pendingSwitch ?? this.current, this.owned, this.slotLast.get(i));
      if (id) this.switchTo(id);
    }
    if (input.pressed('weaponLast')) {
      if (this._allowedSlot === null || WEAPONS[this.lastWeapon].slot === this._allowedSlot) {
        this.switchTo(this.lastWeapon);
      }
    }
    // While the Bellows carries something the wheel is its reach, not the next gun.
    const powers = this.zoomed ? this.held.def.zooms : undefined;
    if (powers) {
      // Up at the eye, the wheel is the scope's power: away from you is closer.
      const step = (input.pressed('weaponPrev') ? 1 : 0) - (input.pressed('weaponNext') ? 1 : 0);
      if (step !== 0) this.stepZoom(powers, step);
    } else if (!this.bellows.holding) {
      if (input.pressed('weaponNext')) this.cycle(1);
      if (input.pressed('weaponPrev')) this.cycle(-1);
    }
    if (this.pendingSwitch && !this.sword.committed) {
      const id = this.pendingSwitch;
      this.pendingSwitch = null;
      this.switchTo(id);
    }
  }

  /** The wheel walks number keys, not weapons: each notch lands on the member last held on the next key along. */
  private cycle(step: number): void {
    if (this._allowedSlot !== null) {
      const candidates = this.ownedInSlot(this._allowedSlot);
      if (candidates.length > 1) {
        const at = candidates.indexOf(this.current);
        const next = candidates[((at < 0 ? 0 : at) + step + candidates.length) % candidates.length];
        if (next) this.switchTo(next);
      }
      return;
    }
    const id = wheelSlot(this.current, step, this.owned, this.recall);
    if (id) this.switchTo(id);
  }

  switchTo(id: WeaponId): void {
    if (id === this.current || !this.owned.has(id)) return;
    if (this._allowedSlot !== null && WEAPONS[id].slot !== this._allowedSlot) return;
    if (this.kneeFlurry.phase === 'returning') this.kneeFlurry.reset();
    // The blast is already swung. Taking it away now is the first game's slam sound with no slam.
    if (this.sword.committed) {
      this.pendingSwitch = id;
      return;
    }
    const from = this.current;
    this.flushBoltPending();
    if (from === 'mgl') this.detonateStickies('mgl', true);
    if (from === 'gaff' && this.harpoon.ropeOut) this.harpoon.cut();
    if (from === 'sword') this.sword.onKatanaUnequipped();
    this.aimOn = false;
    this.aimSuppress = false;
    this.aimT = 0;
    this.kataQueue.length = 0;
    this.stopPaint();
    this.endContinuous();
    this.clearScope(false);
    this.cancelReload();
    this.sword.cancel();
    this.kicker.cancel();
    this.bayonet.cancel();
    this.bayonetMode = false;
    this.chargeLevel = 0;
    this.chargeFull = false;
    this.spin = 0;
    this.spinning = false;
    this.rumble = 0;
    this.bloom = SPRIG.sear.cone.start;
    this.bloomSince = 0;
    this.handling.reset();
    this.mattockFire?.reset();
    this.pressBuffer = 0;
    this.autoReload = -1;
    this.drySwap = -1;
    this.burstLeft = 0;
    this.resetHyper();
    this.resetRocketAirburst();
    this.rHeld = -1;
    this.glUp = false;
    this.current = id;
    this.slotLast.set(WEAPONS[id].slot, id);
    this.lastWeapon = from;
    if (WEAPONS[from].mode !== 'melee') this.lastGun = from;
    this.ctx.viewmodel.setCharge(0);
    this.beginDraw(id, true);
    this.ctx.events.emit('weapon:switched', { from, to: id });
    if (this.ammoEmpty(id)) this.autoReload = TUNING.autoReloadDelay;
  }

  private beginDraw(id: WeaponId, fromSwitch = false, maxDraw = Infinity): void {
    const def = this.slots[id].def;
    this.searRedraw(id);
    if (id === 'sword') {
      if (fromSwitch) {
        this.drawLeft = 0.04;
        this.ctx.viewmodel.equip(id, 0.04);
        this.sword.onKatanaEquipped();
        this.ctx.audio.play('gear_rustle');
        return;
      }
      this.sword.equip(id);
      if (!this.sword.isKatanaDrawn) {
        this.drawLeft = 0.04;
        this.ctx.viewmodel.equip(id, 0.04);
        this.sword.syncIaidoView();
        this.ctx.audio.play('gear_rustle');
        return;
      }
      // Returning from an execution with the blade already drawn: snap straight back into guard + Instinct if RMB is held.
      const heldAim = this.ctx.input.isDown('aim');
      const drawDur = heldAim ? 0.02 : def.drawTime * 0.5;
      this.drawLeft = drawDur;
      this.ctx.viewmodel.equip(id, heldAim ? 0.08 : drawDur);
      return;
    }
    this.drawLeft = Math.min(maxDraw, def.drawTime);
    if (def.mode === 'melee') this.sword.equip(id);
    this.ctx.viewmodel.equip(id, this.drawLeft);
    this.syncRateCharge();
    this.ctx.audio.play(def.drawSound);
  }

  private ammoEmpty(id: WeaponId): boolean {
    if (this.slots[id].def.packFed) return false;
    const a = this.slots[id].ammo;
    return a.magSize > 0 && a.mag === 0;
  }

  // -------------------------------------------------------------------------------------------
  // Reload
  // -------------------------------------------------------------------------------------------

  private startReload(): boolean {
    const s = this.held;
    const a = s.ammo;
    if (this.bayonetUp || s.def.mode === 'melee' || this.reloading || a.mag >= a.magSize || a.reserve <= 0) return false;
    if (s.def.cycleTime && s.cooldown > 0) return false;
    if (this.modifiers.bottomlessMag) return false;
    if (s.def.packFed) return false;
    // A salvo in the air finishes before the tubes are opened.
    if (this.salvoLeft > 0 || this.fan.phase === 'fire') return false;
    if (this.boltPending === s.def.id) this.boltPending = null;
    this.resetHyper();
    this.resetRocketAirburst();
    this.stopPaint();
    this.endContinuous();
    this.chargeLevel = 0;
    this.chargeFull = false;
    // A bipod stays down through a reload while the shooter stands still: the model's legs keep the brace's level.
    this.ctx.viewmodel.setCharge(s.def.brace ? this.braceLevel : 0);
    this.clearScope(true);
    const boost = clamp(this.modifiers.fireRate, 1, MAX_RELOAD_BOOST);
    this.reloadCue = 0;
    this.autoReload = -1;
    const fromEmpty = a.mag === 0;
    // A gun loaded from a strip when shot dry (the Furrow): empty with a full magazine in reserve runs the timed reload.
    const strip = fromEmpty && s.def.shellReload?.clipWhenEmpty === true && a.reserve >= a.magSize;
    const sr = strip ? undefined : s.def.shellReload;
    this.reloadFromEmpty = fromEmpty;
    this.reloadInterrupting = false;
    const shells = sr ? Math.min(a.magSize - a.mag, a.reserve) : 0;
    if (sr) {
      const { duration, startFrac, stepFrac, shellSound, cues } = shellReloadPlan(sr, shells, fromEmpty);
      this.reloadTotal = this.reloadLeft = duration / boost;
      this.reloadFoley = cues;
      this.reloadPerShell = true;
      this.reloadShellSound = shellSound;
      this.reloadShellsLeft = shells;
      this.ctx.viewmodel.reload(this.reloadTotal, { shells, fromEmpty, startFrac, stepFrac });
    } else {
      const tac = !fromEmpty ? s.def.tacticalReload : undefined;
      this.reloadTotal = this.reloadLeft = (tac ? s.def.reloadTime * tac.scale : s.def.reloadTime) / boost;
      this.reloadFoley = tac ? tac.foley : s.def.reloadFoley;
      this.reloadPerShell = false;
      this.reloadShellSound = 'reload_shell_in';
      this.reloadShellsLeft = 0;
      this.ctx.viewmodel.reload(this.reloadTotal, { fromEmpty });
    }
    this.ctx.events.emit('weapon:reload', {
      weapon: this.current, phase: 'start', duration: this.reloadTotal, fromEmpty, shells, launcher: this.isLauncherSlot(s),
    });
    return true;
  }

  private updateCycle(dt: number): void {
    if (this.cycleAt < 0) return;
    // The fitted row's cues: the Awl's greased bolt runs them sooner.
    const def = this.held.def;
    const cues = this.cycleGun === this.current ? def.cycleFoley : undefined;
    // Put away mid-cycle: the hand never finished the pump, so neither does the sound.
    if (!cues || this.cycleCue >= cues.length) {
      this.cycleAt = -1;
      return;
    }
    this.cycleAt += dt;
    while (this.cycleCue < cues.length && this.cycleAt >= cues[this.cycleCue]![0]) {
      // The pull-back cue ejects: the first rack cue by default, or the bolt gun's chosen cue.
      if (this.cycleCue === (def.cycleEject ?? 0) && def.casing) this.eject(def);
      const id = cues[this.cycleCue++]![1];
      if (id) this.ctx.audio.play(id);
    }
  }

  private updateReload(dt: number): void {
    this.updateCycle(dt);
    this.updateSettle(dt);
    const { input } = this.ctx;
    const def = this.slots[this.current].def;
    // A `select`, `smart`, `rateSelect`, held `altAmmo` or Lance gun reads R on its release: held past `hold` it switches
    // (`select`), let go sooner it reloads.
    const fitted = this.bayonet.fitted && this.ctx.player.parked !== true && this._allowedSlot === null;
    const hold = fitted ? BAYONET.switchHold : (def.select ?? def.smart ?? def.altAmmo ?? def.rateSelect)?.hold
      ?? (def.mode === 'charge' && LANCE_ON ? TUNING.lance.modeHold : undefined);
    let tap = false;
    if (hold !== undefined) {
      if (input.pressed('reload') && (!this.reloading || fitted)) this.rHeld = 0;
      // The Auto Sear: a hold the reload caught (begun as the last round left, the auto reload after it) is dropped, so the
      // selector never steps mid-reload. Other guns keep their hold through it.
      if (this.rHeld >= 0 && this.reloading && def.sear) this.rHeld = -1;
      if (this.rHeld >= 0) {
        if (!input.isDown('reload')) {
          this.rHeld = -1;
          tap = true;
        } else if ((this.rHeld += dt) >= (fitted ? hold - 1e-6 : hold)) {
          this.rHeld = -1;
          if (fitted) {
            if (!this.cooking) this.toggleBayonet();
            return;
          }
          this.select();
        }
      }
    } else tap = input.pressed('reload');
    if (this.bayonetUp) return;
    if (this.reloading) {
      // A bottomless mag makes the wait pointless. The first game made you sit through it.
      if (this.modifiers.bottomlessMag) {
        this.endReload(true);
        return;
      }
      // If the player interrupts a shell-by-shell reload with fire on this frame, let updateGun start the recovery delay cleanly.
      if (this.reloadPerShell && !this.reloadInterrupting && input.pressed('fire') && this.held.ammo.mag > 0) return;
      this.reloadLeft -= dt;
      const progress = this.reloadProgress;
      while (this.reloadCue < this.reloadFoley.length && progress >= this.reloadFoley[this.reloadCue]![0]) {
        const sound = this.reloadFoley[this.reloadCue++]![1];
        this.ctx.audio.play(sound);
        if (this.reloadPerShell && sound === this.reloadShellSound && this.reloadShellsLeft > 0) {
          const a = this.held.ammo;
          if (a.mag < a.magSize && a.reserve > 0) {
            a.mag++;
            a.reserve--;
            this.reloadShellsLeft--;
          }
        }
      }
      if (this.reloadLeft <= 0) this.endReload(!this.reloadInterrupting);
      return;
    }
    if (tap) {
      this.startReload();
      return;
    }
    if (this.autoReload >= 0 && !(fitted && this.rHeld >= 0)) {
      this.autoReload -= dt;
      if (this.autoReload <= 0) {
        this.autoReload = -1;
        this.startReload();
      }
    }
  }

  /** Interrupts a shell-by-shell tube reload with a brief recovery delay (or bolt rack if started empty) before firing. */
  private interruptShellReload(sr: NonNullable<WeaponDef['shellReload']>): void {
    const boost = clamp(this.modifiers.fireRate, 1, MAX_RELOAD_BOOST);
    this.reloadInterrupting = true;
    this.reloadPerShell = false;
    this.reloadShellsLeft = 0;
    const rackWindow = sr.emptyRack / boost;
    if (this.reloadFromEmpty) {
      if (this.reloadLeft > rackWindow) {
        this.reloadTotal = this.reloadLeft = rackWindow;
        this.reloadCue = 0;
        this.reloadFoley = sr.rackCues;
        this.ctx.viewmodel.cancelReload?.(rackWindow);
      }
      return;
    }
    const delay = Math.min(this.reloadLeft, (sr.interrupt ?? sr.end) / boost);
    this.reloadTotal = this.reloadLeft = delay;
    this.reloadCue = 0;
    this.reloadFoley = sr.interruptCues ?? [];
    this.ctx.viewmodel.cancelReload?.(delay);
  }

  private endReload(fill: boolean): void {
    const s = this.held;
    this.reloadLeft = 0;
    this.reloadFoley = [];
    this.reloadPerShell = false;
    this.reloadFromEmpty = false;
    this.reloadInterrupting = false;
    this.reloadShellsLeft = 0;
    if (fill) {
      const a = s.ammo;
      const take = Math.min(a.magSize - a.mag, a.reserve);
      a.mag += take;
      a.reserve -= take;
      if (s.def.harpoon) this.harpoon.finishReload();
    }
    this.syncRateCharge();
    this.ctx.events.emit('weapon:reload', { weapon: this.current, phase: 'end' });
  }

  private cancelReload(): void {
    if (this.reloading) {
      this.reloadLeft = 0;
      this.reloadFoley = [];
      this.reloadPerShell = false;
      this.reloadFromEmpty = false;
      this.reloadInterrupting = false;
      this.reloadShellsLeft = 0;
      this.ctx.viewmodel.cancelReload?.();
    }
  }

  // -------------------------------------------------------------------------------------------
  // Firing
  // -------------------------------------------------------------------------------------------

  private interval(def: WeaponDef): number {
    // The Auto Sear's full auto and a braced bipod each have their own rate.
    const base = def.sear !== undefined && this.selectOf(def) === 'auto'
      ? def.sear.interval
      : this.braced(def) ? def.brace!.interval : def.interval;
    return Math.max(def.cycleTime ?? 0, base / Math.max(this.modifiers.fireRate, 0.01));
  }

  /** Whether `def` is the gun in hand with its bipod braced (`WeaponDef.brace`). */
  private braced(def: WeaponDef): boolean {
    return def.brace !== undefined && this.braceLevel >= 1 && this.slots[this.current].def === def;
  }

  /**
   * The bipod's brace (the AUGER's `augerBipod`): standing still on the ground for `settle` s swings the legs down and braces
   * the gun; any move lifts them at once. The level goes to the model as its charge (the legs' swing).
   */
  private updateBrace(dt: number): void {
    const c = this.ctx;
    const brace = this.slots[this.current].def.brace;
    if (!brace) {
      if (this.braceLevel !== 0) {
        this.braceLevel = 0;
        c.viewmodel.setCharge(0);
      }
      return;
    }
    const p = c.player;
    const still = !this.holstered && standsStill(p.grounded, inMove(p), Math.hypot(p.velocity.x, p.velocity.z), brace.speed);
    // Sent every frame, not only on a change: whatever else set the charge this frame (a reload, a draw), the legs the model
    // shows are the brace the shots go by.
    this.braceLevel = braceStep(this.braceLevel, dt, still, brace.settle);
    c.viewmodel.setCharge(this.braceLevel);
  }

  /**
   * R held on a `select`, `smart`, `altAmmo` or `rateSelect` gun: cycles mode, plays a tactile click, and announces
   * the active setting under the crosshair.
   */
  private select(): void {
    const def = this.slots[this.current].def;
    if (def.mode === 'charge' && LANCE_ON) {
      this.lance.switchMode();
      return;
    }
    const alt = def.altAmmo;
    if (alt) {
      this.toggleAmmo(this.current, alt.label);
      return;
    }
    if (WEAPONS[this.current].smart) {
      this.smartOn = !this.smartOn;
      this.smart.on = this.smartOn;
      this.smart.akimbo = this.smartOn && this.slots[this.current].def.akimbo === true;
      if (!this.smartOn) this.smart.drop();
      this.burstLeft = 0;
      this.ctx.audio.play('fire_select', { pitch: this.smartOn ? 1.3 : 0.92 });
      this.ctx.hud.callout?.(this.smartOn ? 'SMART' : 'BURST');
      return;
    }
    if (def.rateSelect) {
      const modes = def.rateSelect.modes;
      const next = (this.rateIndex(def) + 1) % modes.length;
      this.rateMode.set(def.id, next);
      const mode = modes[next]!;
      this.ctx.audio.play('fire_select', { pitch: 0.85 + next * 0.22 });
      this.ctx.hud.callout?.(mode.label);
      this.syncRateCharge();
      return;
    }
    if (def.launcher) {
      this.raiseLauncher(!this.glUp);
      return;
    }
    const modes = def.select!.modes;
    const next = modes[(modes.indexOf(this.selectOf(def)) + 1) % modes.length]!;
    this.selector.set(def.id, next);
    this.burstLeft = 0;
    this.resetHyper();
    this.ctx.audio.play('fire_select', { pitch: SELECT_PITCH[next] });
    const sear = def.sear;
    this.ctx.hud.callout?.(sear ? (next === 'auto' ? sear.labels.auto : sear.labels.semi)
      : next === 'auto' && def.hyperBurst ? 'HYPER' : next.toUpperCase());
  }

  /** Brings the launcher to bear, or back to the rifle: a moment's handling (`slot.def.drawTime`), never during a reload. */
  private raiseLauncher(up: boolean): void {
    if (this.glUp === up) return;
    const slot = this.launcherSlotOf(this.current);
    const g = slot.ammo;
    if (up && g.mag === 0 && g.reserve === 0 && !this.modifiers.bottomlessMag) {
      this.ctx.audio.play('weapon_dry');
      this.ctx.hud.callout?.('NO GRENADES');
      return;
    }
    this.glUp = up;
    this.burstLeft = 0;
    this.pressBuffer = 0;
    this.aimOn = false;
    const drawTime = slot.def.drawTime;
    this.drawLeft = Math.max(this.drawLeft, drawTime);
    this.autoReload = this.held.ammo.mag === 0 && this.held.ammo.reserve > 0 ? drawTime + TUNING.autoReloadDelay : -1;
    this.ctx.audio.play('fire_select', { pitch: up ? 0.8 : 1 });
    this.ctx.hud.callout?.(up ? (this.current === 'bodkin' ? '20MM LAUNCHER' : 'LAUNCHER') : 'RIFLE');
  }

  private bufferPress(dt: number): void {
    const { input } = this.ctx;
    // A press stays live for as long as the button is held, so a click during a reload fires on its first legal frame.
    if (this.ctx.bulletCam?.takePress() || input.pressed('fire')) this.pressBuffer = TUNING.pressBuffer;
    else if (this.pressBuffer > 0 && !input.isDown('fire') && !this.reloadInterrupting) this.pressBuffer -= dt;
  }

  private updateGun(dt: number): void {
    const { input } = this.ctx;
    const s = this.held;
    const def = s.def;
    const held = input.isDown('fire');
    this.bufferPress(dt);

    if (this.reloading) {
      // Shell-by-shell shotguns can interrupt reload once at least one shell is in the tube, with a brief recovery delay.
      if (def.shellReload && !this.reloadInterrupting && (input.pressed('fire') || this.pressBuffer > 0) && s.ammo.mag > 0) {
        this.interruptShellReload(def.shellReload);
      }
      // Keep the barrels turning down through a reload, so the Buzzsaw does not feel like it hit a wall.
      if (def.mode === 'spin') this.spinDown(dt);
      return;
    }

    // Akimbo: the off hand has its own gun, not the hammer, and right click is the zoom.
    if (def.altFan && !def.akimbo && this.updateFan(s, dt)) return;
    if (def.bellows) {
      this.updateBellows(s, dt);
      return;
    }
    switch (def.mode) {
      case 'auto': this.updateAuto(s, dt, held); break;
      case 'semi': this.updateSemi(s, held); break;
      case 'charge':
        if (LANCE_ON) this.lance.update(s, dt, held);
        else this.updateCharge(s, dt, held);
        break;
      case 'spin': this.updateSpin(s, dt, held); break;
      case 'stream': this.updateStream(s, dt, held); break;
      case 'paint': this.updatePaint(s, dt, held); break;
    }
    if (def.mode === 'auto' || def.mode === 'spin') {
      if (!held && this.hyperLeft === 0 && s.cooldown < 0) s.cooldown = 0;
    }
  }

  private canShoot(s: Slot): boolean {
    if (s.def.packFed) return s.ammo.reserve > 0 || s.ammo.mag > 0 || this.modifiers.bottomlessMag;
    // However many are left in the bag, only so many satchels lie about at once.
    if (s.def.id === 'satchel' && this.combat.projectiles.chargesOut('satchel') >= (s.def.charge === 'ied' ? CHARGES.ied.most : TUNING.satchel.maxOut)) return false;
    return s.ammo.mag > 0 || s.def.magSize === 0 || this.modifiers.bottomlessMag || s.def.bottomless === true;
  }

  /** Trigger on an empty gun: reload if possible, otherwise tell the player and find them something that shoots. */
  private dryFire(): void {
    const { input } = this.ctx;
    if (!input.pressed('fire')) return;
    if (this.startReload()) return;
    if (this.current === 'satchel') {
      const out = this.combat.projectiles.chargesOut('satchel');
      if (out > 0) {
        // The last one is thrown, or as many as may lie about do: the clacker stays in hand for them.
        this.ctx.audio.play('weapon_dry');
        this.ctx.hud.callout?.(this.held.def.charge === 'ied' ? `${out} PLANTED · RING ${out > 1 ? 'THEM' : 'IT'}` : out >= TUNING.satchel.maxOut ? `${out} CHARGES OUT · RMB DETONATE` : 'NO CHARGES LEFT · RMB DETONATE');
        return;
      }
    }
    this.wentDry();
  }

  private wentDry(): void {
    const { audio, events, hud } = this.ctx;
    audio.play('weapon_dry');
    events.emit('weapon:empty', { weapon: this.current });
    hud.feed(`${WEAPONS[this.current].name} DRY`, '#ffd400');
    this.drySwap = TUNING.ammo.swapDelay;
  }

  private consume(s: Slot, rounds = 1, holdReload = false): void {
    // A gun with no magazine to count (`bottomless`) spends nothing, so it never reloads and never runs dry.
    if (this.modifiers.bottomlessMag || s.def.bottomless) return;
    // Fed from the pack (backpack tank / ammo backpack): depletes reserve directly with no reloading; runs dry at 0.
    if (s.def.packFed) {
      // A refill that wrote the gun's own magazine (a rack, the tutorial's refill) pours it into the pack, which is all the feed reads.
      if (s.ammo.mag > 0) {
        s.ammo.reserve = Math.min(s.ammo.maxReserve, s.ammo.reserve + s.ammo.mag);
        s.ammo.mag = 0;
      }
      s.ammo.reserve = Math.max(0, s.ammo.reserve - rounds);
      if (s.ammo.reserve === 0) this.wentDry();
      return;
    }
    s.ammo.mag = Math.max(0, s.ammo.mag - rounds);
    if (s.ammo.mag > 0) return;
    // Keep the Gaff in hand until the tether is cut or the player reaches the anchor.
    if (holdReload) return;
    if (s.ammo.reserve > 0) {
      if (!this.shouldHoldBolt(s.def)) this.autoReload = Math.max(TUNING.autoReloadDelay, s.def.cycleTime ?? 0);
    }
    // The last grenade gone: back on the rifle, which still has rounds.
    else if (this.isLauncherSlot(s)) this.raiseLauncher(false);
    // Keep the clacker in hand after tossing the final satchel so RMB can still detonate planted charges.
    else if (s.def.id !== 'satchel') this.wentDry();
  }

  private updateDrySwap(dt: number): void {
    if (this.drySwap < 0) return;
    this.drySwap -= dt;
    if (this.drySwap > 0) return;
    // A dry rifle still has a usable blade. Give the selector time to engage it.
    if (this.bayonetUp || (this.bayonet.fitted && (this.rHeld >= 0 || this.ctx.input.pressed('reload')))) {
      this.drySwap = 0;
      return;
    }
    this.drySwap = -1;
    // A pickup or a perk may have saved the gun during the delay.
    if (this.canShoot(this.slots[this.current]) || this.slots[this.current].ammo.reserve > 0) return;
    this.switchTo(this.nextLoaded());
    // The finger never left the trigger, so a semi-auto takes over firing instead of waiting for a fresh click.
    if (this.ctx.input.isDown('fire')) this.pressBuffer = TUNING.pressBuffer;
  }

  /**
   * The gun on the same key first, so a dry Harrow hands over to the SMG beside it and not to whatever heads the list. Then
   * the list, which is base weapons, each one's family members taking their turn straight after it.
   */
  private nextLoaded(): WeaponId {
    if (this._allowedSlot !== null) {
      const candidates = this.ownedInSlot(this._allowedSlot);
      for (let k = 0; k < candidates.length; k++) {
        const id = candidates[k]!;
        if (id !== this.current && this.hasRounds(id)) return id;
      }
      return this.current;
    }
    const own = familyOf(this.current);
    for (let k = 0; k < own.length; k++) if (own[k] !== this.current && this.hasRounds(own[k]!)) return own[k]!;
    const order = TUNING.ammo.fallback;
    for (let i = 0; i < order.length; i++) {
      const base = order[i]!;
      if (this.hasRounds(base)) return base;
      const members = membersOf(base);
      for (let k = 0; k < members.length; k++) if (this.hasRounds(members[k]!)) return members[k]!;
    }
    return 'sword';
  }

  private hasRounds(id: WeaponId): boolean {
    if (!this.owned.has(id)) return false;
    const a = this.slots[id].ammo;
    return a.magSize === 0 || a.mag > 0 || a.reserve > 0;
  }

  private updateAuto(s: Slot, dt: number, held: boolean): void {
    const rate = this.rateOf(s.def);
    if (rate) {
      if (rate.volley) {
        // 1,000,000 RPM electronic hyper-volley: fires a stacked salvo instantaneously in one pull.
        if ((this.pressBuffer <= 0 && !held) || s.cooldown > 0) return;
        this.pressBuffer = 0;
        if (!this.canShoot(s)) {
          this.dryFire();
          return;
        }
        const maxVolley = s.def.round === 'grenade'
          ? Math.min(rate.volley, rate.maxProjectiles ?? 14)
          : rate.volley;
        const available = this.modifiers.bottomlessMag ? Math.min(maxVolley, s.def.magSize) : s.ammo.mag;
        const count = Math.min(maxVolley, available);
        if (count <= 0) return;
        this.shootRateSalvo(s, count, rate.spread ?? 0, true, rate.sound);
        s.cooldown = 0.42 / Math.max(this.modifiers.fireRate, 0.01);
        return;
      }
      if (!held && this.pressBuffer <= 0) return;
      if (!this.canShoot(s)) {
        this.pressBuffer = 0;
        this.dryFire();
        return;
      }
      const interval = (60 / rate.rpm) / Math.max(this.modifiers.fireRate, 0.01);
      const maxPerFrame = !held ? 1 : s.def.round === 'grenade' ? 6 : 24;
      const available = this.modifiers.bottomlessMag ? maxPerFrame : s.ammo.mag;
      let count = 0;
      while (s.cooldown <= 0 && count < available && count < maxPerFrame) {
        count++;
        s.cooldown += interval;
      }
      if (count === 0) return;
      this.pressBuffer = 0;
      if (s.cooldown < 0) s.cooldown = 0;
      if (count === 1 && !rate.spread) this.shootGun(s, false);
      else this.shootRateSalvo(s, count, rate.spread ?? 0, false);
      return;
    }
    const sel = this.selectOf(s.def);
    if (sel === 'burst') {
      this.updateBurst(s, s.def.select!.burst!);
      return;
    }
    if (sel === 'semi') {
      this.updateSemi(s, held);
      return;
    }
    const hb = s.def.hyperBurst;
    if (hb) {
      if (!held && this.hyperLeft === 0 && this.pressBuffer <= 0) {
        if (!this.hyperArmed) {
          this.hyperReleaseT += dt;
          if (this.hyperReleaseT >= hb.reset) this.hyperArmed = true;
        }
        return;
      }
      if (this.hyperLeft === 0 && this.hyperArmed && (held || this.pressBuffer > 0)) {
        if (s.cooldown > 0) return;
        if (!this.canShoot(s)) {
          this.dryFire();
          this.pressBuffer = 0;
          return;
        }
        this.pressBuffer = 0;
        this.hyperLeft = hb.rounds;
        this.hyperArmed = false;
        this.hyperReleaseT = 0;
        s.cooldown = Math.min(s.cooldown, 0);
      }
      if (this.hyperLeft > 0) {
        const akimbo = this.akimboOn;
        const hbInterval = hb.interval / Math.max(this.modifiers.fireRate, 0.01) / this.ak;
        const autoInterval = this.interval(s.def) / this.ak;
        while (this.hyperLeft > 0 && s.cooldown <= 0 && this.canShoot(s)) {
          this.shootGun(s, akimbo && this.leftNext, false, false, true);
          if (akimbo) this.leftNext = !this.leftNext;
          this.hyperLeft--;
          s.cooldown += this.hyperLeft > 0 ? hbInterval : autoInterval;
        }
        if (!this.canShoot(s)) this.hyperLeft = 0;
        if (this.hyperLeft > 0 || !held) return;
      }
    }
    if (!held && this.pressBuffer <= 0) return;
    if (!this.canShoot(s)) {
      this.pressBuffer = 0;
      this.dryFire();
      return;
    }
    const akimbo = this.akimboOn;
    const interval = this.interval(s.def) / this.ak;
    while (s.cooldown <= 0 && this.canShoot(s)) {
      this.pressBuffer = 0;
      this.shootGun(s, akimbo && this.leftNext);
      if (akimbo) this.leftNext = !this.leftNext;
      s.cooldown += interval;
      if (!held) break;
    }
  }

  /** A pull fires `rounds` at the row's rate (or `hyperBurst.interval` with zero climb), then waits `recover`. */
  private updateBurst(s: Slot, burst: { readonly rounds: number; readonly recover: number }): void {
    if (this.burstLeft === 0) {
      if (this.pressBuffer <= 0 || s.cooldown > 0) return;
      if (!this.canShoot(s)) {
        this.dryFire();
        this.pressBuffer = 0;
        return;
      }
      this.pressBuffer = 0;
      this.burstLeft = burst.rounds;
      s.cooldown = Math.min(s.cooldown, 0);
    }
    const hb = s.def.hyperBurst;
    const stepInterval = hb ? hb.interval / Math.max(this.modifiers.fireRate, 0.01) : this.interval(s.def);
    // Akimbo: a pull's burst from one gun, the next pull's from the other, and half the wait between them.
    while (this.burstLeft > 0 && s.cooldown <= 0 && this.canShoot(s)) {
      this.shootGun(s, this.akimboOn && this.leftNext, false, false, hb !== undefined);
      this.burstLeft--;
      s.cooldown += this.burstLeft > 0 ? stepInterval : burst.recover / Math.max(this.modifiers.fireRate, 0.01) / this.ak;
      if (this.burstLeft === 0 && this.akimboOn) this.leftNext = !this.leftNext;
    }
    if (!this.canShoot(s)) this.burstLeft = 0;
  }

  /** 0 to 1 while an IED is being pressed into place, and the spot it is going on. */
  iedPlant = 0;
  private readonly iedAt = new THREE.Vector3();
  private readonly iedNormal = new THREE.Vector3();
  /** The phone: 0 shut, to 1 open, to 2 with its antenna out, to 3 when the call goes through. `iedCall`: how far it has been told to go. */
  iedPhone = 0;
  private iedCall = 0;

  /** The IED is not thrown: the trigger held presses it down on the floor or wall in reach, and let go before it is seated it comes back up. */
  private updateIed(s: Slot, dt: number, held: boolean): void {
    const c = this.ctx;
    const I = CHARGES.ied;
    const { player } = c;
    if (!held || s.cooldown > 0) {
      this.iedPlant = 0;
      this.pressBuffer = 0;
      return;
    }
    if (this.iedPlant <= 0) {
      if (this.pressBuffer <= 0) return;
      this.pressBuffer = 0;
      if (!this.canShoot(s)) return this.dryFire();
      // What it is pointed at, or the floor at the feet if that is too far off.
      const hit = c.physics.raycast(player.eye, player.forward, I.reach, CG.World)
        ?? c.physics.raycast(this.v.copy(player.eye).addScaledVector(this.w.copy(player.forward).setY(0).normalize(), 0.9), this.dir.set(0, -1, 0), I.reach, CG.World);
      if (!hit) {
        c.audio.play('weapon_dry');
        c.hud.callout?.('NOTHING TO PLANT IT ON');
        return;
      }
      this.iedAt.copy(hit.point);
      this.iedNormal.copy(hit.normal);
      c.audio.play('ragdoll_rustle', { volume: 0.8 });
    }
    if (player.eye.distanceTo(this.iedAt) > I.reach + 0.5) {
      this.iedPlant = 0;
      return;
    }
    this.handling.shot();
    const was = this.iedPlant;
    this.iedPlant = Math.min(1, was + dt / I.plant);
    if (was < 0.45 && this.iedPlant >= 0.45) c.audio.play('mgl_stick', { volume: 0.6, pitch: 0.7 });
    if (was < 0.8 && this.iedPlant >= 0.8) c.audio.play('fire_select', { volume: 0.8, pitch: 0.8 });
    if (this.iedPlant < 1) return;
    this.iedPlant = 0;
    // Set down, a hand's breadth from where it goes: from here on it is a charge like any other (Projectiles.stickCharge).
    const def = s.def;
    const p = this.fillProjectile('shell', def, 1, 15 * this.modifiers.damage, 'none');
    p.origin.copy(this.iedAt).addScaledVector(this.iedNormal, 0.2);
    p.velocity.copy(this.iedNormal).multiplyScalar(-9);
    p.visualFrom = undefined;
    p.gravity = 0;
    p.lifetime = def.grenade!.life;
    p.sticky = true;
    p.charge = 'ied';
    p.explosion = this.fillCharge('ied', def.grenade!.radius * this.modifiers.blastRadius, def.grenade!.blast * this.modifiers.damage);
    this.combat.spawnProjectile(p);
    s.cooldown = this.interval(def);
    c.viewmodel.fire(1, false);
    this.consume(s);
  }

  /** The IED's phone, in the other hand: it opens by itself once one is planted. Right click pulls the antenna, right click again makes the call. */
  private updatePhone(dt: number): void {
    const c = this.ctx;
    const I = CHARGES.ied;
    const planted = this.current === 'satchel' && this.held.def.charge === 'ied' && !this.holstered && this.combat.projectiles.stickyCount('satchel') > 0;
    const was = this.iedPhone;
    if (!planted) {
      this.iedCall = 0;
      if (was > 0) this.iedPhone = this.current === 'satchel' ? Math.max(0, Math.min(1, was) - dt / I.open) : 0;
      return;
    }
    if (this.iedCall < 1) {
      this.iedCall = 1;
      c.audio.play('phone_flip');
    }
    if (c.player.alive !== false && this.occupied <= 0 && !this.inputLocked() && this.iedPlant <= 0 && c.input.pressed('aim') && this.iedCall < 3) {
      // One press a step: the second waits for the antenna if it comes early.
      this.iedCall++;
      if (this.iedCall === 2) c.audio.play('phone_antenna', { delay: 0.18 });
    }
    const step = Math.floor(was + 1e-6);
    if (step >= this.iedCall) return;
    const seconds = step === 0 ? I.open : step === 1 ? I.antenna : I.call;
    this.iedPhone = was + dt / seconds > step + 1 - 1e-6 ? step + 1 : was + dt / seconds;
    if (step !== 2) return;
    const before = (was - 2) * I.call, now = (this.iedPhone - 2) * I.call;
    for (let i = 0; i < I.keys.length; i++) if (before <= I.keys[i]! && now > I.keys[i]!) c.audio.play('phone_key', { pitch: [1, 1.19, 0.84][i]! });
    if (before <= I.rings && now > I.rings) this.combat.projectiles.ring();
    if (this.iedPhone < 3) return;
    this.iedCall = 1;
    this.iedPhone = 1;
    this.detonateStickies('satchel');
    if (this.held.ammo.mag === 0 && this.held.ammo.reserve === 0 && !this.modifiers.bottomlessMag) this.drySwap = TUNING.ammo.swapDelay;
  }

  private updateSemi(s: Slot, held: boolean): void {
    if (s.def.charge === 'ied') {
      this.updateIed(s, this.ctx.time.playerDt, held);
      return;
    }
    if (s.def.airburstFuze) {
      this.updateRocketAirburst(s, this.ctx.time.playerDt, held);
      return;
    }
    if (s.def.smart && this.smart.on) {
      if (this.updateSmartFire(s, held)) return;
    } else if (s.def.pullBurst) {
      this.updateBurst(s, s.def.pullBurst);
      return;
    }
    if (s.def.harpoon && this.harpoon.ropeOut) {
      this.pressBuffer = 0;
      return;
    }
    // Right click on a double gun pulls both triggers. The Gaff's hook goes out on its cable, and holding fire reels it.
    const both = s.def.altBoth !== undefined && this.ctx.input.pressed('aim');
    const grapple = s.def.harpoon === true && this.gaffHook;
    if (this.boltPending === s.def.id) {
      this.pressBuffer = 0;
      return;
    }
    // The two-way trigger: let go, and the second dart leaves, whatever the wait after the first still is.
    if (s.def.release !== undefined && this.releaseT >= 0) {
      this.releaseT += this.ctx.time.playerDt;
      if (!held && this.releaseT >= s.def.release) {
        this.releaseT = -1;
        if (this.canShoot(s)) {
          this.pressBuffer = 0;
          this.shootGun(s, false);
          s.cooldown = this.interval(s.def);
        }
        return;
      }
    }
    if ((this.pressBuffer <= 0 && !both) || s.cooldown > 0) return;
    if (!this.canShoot(s)) {
      if (both || grapple) {
        if (!this.startReload()) this.wentDry();
      } else this.dryFire();
      this.pressBuffer = 0;
      return;
    }
    this.pressBuffer = 0;
    this.shootGun(s, this.akimboOn && this.leftNext, both, grapple);
    if (this.akimboOn) this.leftNext = !this.leftNext;
    if (s.def.release !== undefined) this.releaseT = 0;
    s.cooldown = this.boltPending === s.def.id ? 0 : this.interval(s.def) / this.ak;
  }

  /**
   * Rocket airburst fuze (`rocketAirburst`): quick tap fires an impact rocket; holding fire past `holdDelay` dials the
   * detonation range upward (shown on the HUD/crosshair and optic screen) and fires on release so it bursts overhead.
   */
  private updateRocketAirburst(s: Slot, dt: number, held: boolean): void {
    const c = this.ctx;
    const t = TUNING.rocketAirburst;
    const p = c.player;
    // Live rangefinder under the crosshair so the shooter can dial right past cover edges.
    const wall = c.physics.raycast(p.eye, p.forward, t.maxRange, CG.World);
    let hitDist = wall ? wall.distance : Infinity;
    const body = c.enemies.raycast(p.eye, p.forward, Math.min(hitDist, t.maxRange));
    if (body && body.distance < hitDist) hitDist = body.distance;
    this.rocketAirburstLase = Number.isFinite(hitDist) ? hitDist : null;

    if (!this.rocketAirburstHolding) {
      if (this.pressBuffer <= 0 || s.cooldown > 0) return;
      if (!this.canShoot(s)) {
        this.dryFire();
        this.pressBuffer = 0;
        return;
      }
      this.pressBuffer = 0;
      this.rocketAirburstHolding = true;
      this.rocketAirburstHoldT = 0;
      this.rocketAirburstRange = t.minRange;
      this.rocketAirburstLastTick = 0;
      if (!held) {
        // Single-frame tap: fire immediately as an impact rocket.
        this.rocketAirburstHolding = false;
        this.pendingAirburstDist = 0;
        this.shootGun(s, false);
        s.cooldown = this.interval(s.def) / this.ak;
      }
      return;
    }

    if (held) {
      this.rocketAirburstHoldT += dt;
      if (this.rocketAirburstHoldT >= t.holdDelay) {
        this.rocketAirburstRange = clamp(this.rocketAirburstRange + t.dialRate * dt, t.minRange, t.maxRange);
        const frac = invLerp(t.minRange, t.maxRange, this.rocketAirburstRange);
        const tick = Math.floor((this.rocketAirburstRange - t.minRange) / t.tickStep);
        if (tick !== this.rocketAirburstLastTick) {
          this.rocketAirburstLastTick = tick;
          c.audio.play('fire_select', { pitch: 0.9 + frac * 0.6, volume: 0.45 });
        }
        c.viewmodel.setCharge(frac);
      }
      return;
    }

    // Trigger released: fire with the dialled airburst distance (or 0 for a brief tap).
    const dialed = this.rocketAirburstHoldT >= t.holdDelay ? Math.round(this.rocketAirburstRange * 10) / 10 : 0;
    this.rocketAirburstHolding = false;
    this.rocketAirburstHoldT = 0;
    c.viewmodel.setCharge(0);
    if (!this.canShoot(s)) {
      this.dryFire();
      return;
    }
    this.pendingAirburstDist = dialed;
    this.shootGun(s, false);
    this.pendingAirburstDist = 0;
    s.cooldown = this.interval(s.def) / this.ak;
  }

  /**
   * Paint-then-snap smart aim: hold left click to paint visible heads inside the 8° circle one at a time (0.25 s each);
   * releasing while painting cancels all marks; once every visible head in the circle is marked, drills them full-auto
   * (800 RPM) in order with a short snap delay between kills; releasing while firing stops immediately. With no heads
   * in the circle on click, returns false so `updateSemi` fires one plain shot on pull.
   */
  private updateSmartFire(s: Slot, held: boolean): boolean {
    const spec = s.def.smart!;
    const dt = this.ctx.time.playerDt;
    const pressed = this.ctx.input.pressed('fire') || (this.pressBuffer > 0 && held);
    const wasFiring = this.smart.phase === 'firing';
    const status = this.smart.update(dt, spec, pressed, held, this.canShoot(s), this.smartHooks);
    if (status === 'plain') return false;
    if (status === 'idle') {
      if (!held && s.cooldown < 0) s.cooldown = 0;
      return true;
    }
    this.pressBuffer = 0;
    if (status === 'painting') {
      if (s.cooldown < 0) s.cooldown = 0;
      return true;
    }
    // status === 'firing'
    if (!this.canShoot(s)) {
      this.smart.finish();
      this.dryFire();
      return true;
    }
    if (!wasFiring && s.cooldown < 0) s.cooldown = 0;
    if (s.cooldown > 0) return true;
    // Akimbo: the guns in turn, each into its own lock, at twice the rate.
    const interval = spec.interval / Math.max(this.modifiers.fireRate, 0.01) / this.ak;
    while (s.cooldown <= 0 && this.canShoot(s) && this.smart.phase === 'firing') {
      let left = this.akimboOn && this.leftNext;
      let target = this.smart.readyTarget(left);
      if (!target && this.akimboOn) {
        const alt = this.smart.readyTarget(!left);
        if (alt) {
          left = !left;
          target = alt;
        }
      }
      if (!target) {
        if (s.cooldown < 0) s.cooldown = 0;
        break;
      }
      this.shootGun(s, left);
      if (this.akimboOn) this.leftNext = !left;
      s.cooldown += interval;
      this.smart.afterShot(spec, this.smartHooks);
    }
    if (!this.canShoot(s) && this.smart.phase === 'firing') this.smart.finish();
    return true;
  }

  /** The head a smart round from this hand goes into while drilling painted marks; null when idle or off. */
  private smartLock(left: boolean): EnemyInstance | null {
    if (!this.smart.on || this.smart.phase !== 'firing') return null;
    return this.smart.readyTarget(left);
  }

  private updateCharge(s: Slot, dt: number, held: boolean): void {
    const { audio, input, viewmodel } = this.ctx;
    const t = TUNING.lance;
    if (held && this.chargeLevel === 0 && !input.pressed('fire')) return;
    if (held && (s.cooldown > 0 || !this.canShoot(s))) {
      if (input.pressed('fire') && !this.canShoot(s)) this.dryFire();
      return;
    }
    if (held) {
      if (input.pressed('aim') && this.chargeLevel > 0) {
        this.cancelCharge();
        audio.play('railgun_fizzle');
        return;
      }
      if (this.chargeLevel === 0) audio.play('railgun_charge');
      this.chargeLevel = Math.min(1, this.chargeLevel + dt / t.chargeTime);
      if (this.chargeLevel >= 1) {
        if (!this.chargeFull) audio.play('railgun_ready');
        this.chargeFull = true;
        this.setLoop('railgun_charge_loop');
      }
      viewmodel.setCharge(this.chargeLevel);
      return;
    }
    if (this.chargeLevel <= 0) return;
    const level = this.chargeLevel;
    this.cancelCharge();
    if (level < t.minCharge) {
      audio.play('railgun_fizzle');
      return;
    }
    this.shootLance(s, level);
    s.cooldown = this.interval(s.def);
  }

  private cancelCharge(): void {
    this.chargeLevel = 0;
    this.chargeFull = false;
    this.endContinuous();
    this.ctx.viewmodel.setCharge(0);
  }

  private spinDown(dt: number): void {
    if (this.spin <= 0) return;
    const def = this.slots[this.current].def;
    const spinDown = def.spin?.spinDown ?? TUNING.buzzsaw.spinDown;
    this.spin = Math.max(0, this.spin - dt / spinDown);
    this.ctx.viewmodel.setCharge(this.spin);
    if (this.spinning) {
      this.spinning = false;
      this.ceaseFire();
      this.endContinuous();
      const spinPitch = def.spin?.pitch ?? 1;
      // The run-down is recorded from full spin. A gun let go part way up starts it part way down.
      this.ctx.audio.play('minigun_spindown', {
        volume: lerp(0.5, 1, this.spin),
        offset: spindownOffset(this.spin),
        ...(spinPitch !== 1 ? { pitch: spinPitch } : {}),
      });
      WHINE.weapon = this.current;
      WHINE.on = false;
      this.ctx.events.emit('weapon:loop', WHINE);
    }
  }

  /**
   * The barrage stops and the last round rolls off, so a burst ends on a report and not on a fade: the Trommel's wet round
   * in the slot of the round that would have come next, or the old Buzzsaw's loop cut and `minigun_fire`.
   */
  private ceaseFire(): void {
    if (!this.barrage) return;
    this.setFireLoop(null);
    this.rattled = false;
    const s = this.slots[this.current];
    const pitch = s.def.loopPitch ?? 1;
    if (TROMMEL_ROUNDS) this.trommel.last(this.ctx.audio, Math.min(s.cooldown, this.interval(s.def)), pitch);
    else this.ctx.audio.play('minigun_fire', { pitch });
  }

  private updateSpin(s: Slot, dt: number, held: boolean): void {
    const { audio, input, viewmodel } = this.ctx;
    const t = TUNING.buzzsaw;
    const spinUp = s.def.spin?.spinUp ?? t.spinUp;
    const spinPitch = s.def.spin?.pitch ?? 1;
    const wants = held || input.isDown('aim') || (!!s.def.ads && this.aimHeld);
    if (!wants || (!this.canShoot(s) && !held)) {
      this.spinDown(dt);
      return;
    }
    if (!this.spinning) {
      this.spinning = true;
      const offset = spinupOffset(spinUp, t.spinUp, spinPitch);
      if (spinPitch !== 1 || offset > 0) audio.play('minigun_spinup', { pitch: spinPitch, offset });
      else audio.play('minigun_spinup');
      WHINE.weapon = this.current;
      WHINE.on = true;
      // Heard from where the shooter stands (squad chatter: "Hear that spin? Heavy gun spinning up!").
      WHINE.at.copy(this.ctx.player.position);
      this.ctx.events.emit('weapon:loop', WHINE);
    }
    this.setLoop('minigun_spin_loop');
    this.spin = Math.min(1, this.spin + dt / spinUp);
    viewmodel.setCharge(this.spin);
    // The drive is heard coming up with the barrels: the loop is written at full speed and turned with them.
    this.loop?.setPitch(lerp(SPIN_PITCH, 1, this.spin) * (s.def.loopPitch ?? 1) * spinPitch, 0.04);
    this.loop?.setVolume(lerp(0.45, 1, this.spin), 0.04);
    if (!held || this.spin < t.fireAt) {
      this.ceaseFire();
      return;
    }
    if (!this.canShoot(s)) {
      this.ceaseFire();
      this.dryFire();
      return;
    }
    const rate = lerp(t.minRate, 1, invLerp(t.fireAt, 1, this.spin));
    const interval = this.interval(s.def) / rate;
    if (TROMMEL_ROUNDS) {
      // A round at a time, each where it was due in the frame (weapons/trommelSound.ts), at whatever rate the gun runs.
      this.setFireLoop('');
      this.trommel.frame(this.ctx.audio, dt, !this.rattled);
      this.rattled = true;
      while (s.cooldown <= 0 && this.canShoot(s)) {
        this.trommel.round(this.ctx.audio, s.cooldown, (s.def.loopPitch ?? 1) * (s.def.twinCluster && (this.twinBarrel & 1) ? TWIN_PITCH : 1));
        this.shootGun(s, false);
        s.cooldown += interval;
      }
      return;
    }
    this.setFireLoop('minigun_fire_loop');
    // The loop is cut to the full rate. Turned with the rate, the barrage is heard winding up into it, and a perk that
    // speeds the gun speeds its sound.
    this.fireLoop?.setPitch(clamp(((s.def.loopPitch ?? 1) * rate * this.modifiers.fireRate * FIRE_LOOP_STEP) / s.def.interval, 0.4, 2), 0.05);
    while (s.cooldown <= 0 && this.canShoot(s)) {
      this.shootGun(s, false);
      s.cooldown += interval;
    }
  }

  private updateStream(s: Slot, dt: number, held: boolean): void {
    const c = this.ctx;
    if (!held || !this.canShoot(s)) {
      if (this.streamOn) {
        this.streamOn = false;
        this.endContinuous();
        c.audio.play('flame_stop');
      }
      if (held) this.dryFire();
      if (s.cooldown < 0) s.cooldown = 0;
      return;
    }
    if (!this.streamOn) {
      this.streamOn = true;
      c.audio.play('flame_ignite');
      this.setLoop('flame_hose_loop');
    }
    // The stream itself is the napalm's hose, drawn by Flames from the globs.
    this.muzzle(false);
    const interval = this.interval(s.def);
    while (s.cooldown <= 0 && this.canShoot(s)) {
      this.shootFlame(s);
      s.cooldown += interval;
    }
  }

  /**
   * The Bellows in hand (weapons/bellows.ts): the trigger is its shockwave, or the throw of what it carries; the right
   * button held is its draw, and the wheel the reach it carries at. Co-op: the others are told of each pulse (`punt`, with
   * `alt` for a throw), a few times a second that it still carries and what (`grab`), and when it lets go (the hose's `loop`).
   */
  private updateBellows(s: Slot, dt: number): void {
    const c = this.ctx;
    const b = this.bellows;
    const def = s.def;
    this.bellowsTicked = true;
    const fire = this.pressBuffer > 0;
    const wheel = c.input.consumeWheel?.() ?? 0;
    const at = this.muzzle(false);
    b.update(dt, fire, c.input.isDown('aim'), wheel, c.player.eye, c.player.forward, at, this.modifiers.damage);
    c.viewmodel.setCharge(b.holding ? 1 : 0);
    if (b.did.punt || b.did.launch) {
      const strength = b.did.launch ? 1.2 : 1;
      this.pressBuffer = 0;
      s.cooldown = def.interval;
      c.viewmodel.fire(def.recoil * strength, false);
      c.camera.kick(def.kick * strength, (Math.random() - 0.5) * def.kick * 0.4, 0);
      this.combat.feel.shake(def.shake * strength);
      c.camera.fovPunch(def.fovPunch * strength, 0.14);
      this.tellBellows('punt', b.did.launch, 0);
    }
    if (b.did.grabbed) this.bellowsTold = 0;
    if (b.holding) {
      this.bellowsTold -= dt;
      if (this.bellowsTold <= 0) {
        this.bellowsTold = 0.12;
        this.tellBellows('grab', false, b.heldUid);
      }
    } else if (b.did.dropped && !b.did.launch) {
      HOSE_OFF.weapon = def.id;
      c.events.emit('weapon:loop', HOSE_OFF);
    }
  }

  /** The Bellows is not in hand this frame: what it carried is let go (and the others told), and what it drew fades. */
  private idleBellows(dt: number): void {
    const b = this.bellows;
    const was = b.holding;
    b.idle(dt);
    if (was) {
      HOSE_OFF.weapon = 'autoclave';
      this.ctx.events.emit('weapon:loop', HOSE_OFF);
    }
  }

  private tellBellows(kind: 'punt' | 'grab', thrown: boolean, uid: number): void {
    const c = this.ctx;
    const e = this.firedEvent;
    e.weapon = 'autoclave';
    e.origin.copy(c.player.eye);
    e.dir.copy(c.player.forward);
    e.suppressed = false;
    const note = this.note;
    note.kind = kind;
    note.left = false;
    note.barrel = 0;
    note.alt = thrown;
    note.uid = uid;
    note.dist = this.bellows.dist;
    c.events.emit('weapon:fired', e);
    note.kind = 'gun';
    note.alt = false;
    note.uid = 0;
    note.dist = 0;
  }

  private setLoop(id: string): void {
    if (this.loopKind === id) return;
    this.loop?.stop(0.08);
    this.loopKind = id;
    this.loop = this.ctx.audio.startLoop?.(id) ?? null;
  }

  /** The rotary cannon's barrage on (`id` its loop, '' for the Trommel's rounds, which have none) or off (null). */
  private setFireLoop(id: string | null): void {
    if (id === null) {
      this.rattled = false;
      this.fireLoop?.stop(0.06);
      this.fireLoop = null;
      // Co-op: the others' copy of the barrage stops with it.
      if (this.barrage) {
        this.barrage = false;
        BARRAGE_OFF.weapon = this.current;
        this.ctx.events.emit('weapon:loop', BARRAGE_OFF);
      }
      return;
    }
    this.barrage = true;
    if (id && !this.fireLoop) this.fireLoop = this.ctx.audio.startLoop?.(id) ?? null;
  }
  /** True while the rotary cannon's barrage is on. */
  private barrage = false;

  private endContinuous(): void {
    // Co-op: the others' copy of the Kiln's stream ends with it.
    if (this.loopKind === 'flame_hose_loop') {
      HOSE_OFF.weapon = this.current;
      this.ctx.events.emit('weapon:loop', HOSE_OFF);
    }
    // Whatever the Bellows carries is let go, and the others' copy of its beam with it.
    if (this.bellows.holding) {
      this.bellows.release();
      this.ctx.viewmodel.setCharge(0);
      HOSE_OFF.weapon = 'autoclave';
      this.ctx.events.emit('weapon:loop', HOSE_OFF);
    }
    // Everything that ends a loop ends a Lance charge too: a switch, a reload, a melee, a pause, a death.
    this.lance.cancel();
    this.loop?.stop(0.1);
    this.loop = null;
    this.loopKind = '';
    this.setFireLoop(null);
    this.streamOn = false;
  }

  /** Writes the muzzle to `muzzleAt`, starting from a sane guess so a missing viewmodel still draws tracers. */
  private muzzle(left: boolean, barrel = 0): THREE.Vector3 {
    const { player, viewmodel } = this.ctx;
    this.muzzleAt.copy(player.eye).addScaledVector(player.forward, 0.6);
    this.muzzleAt.y -= 0.18;
    const bike = player.parked && this.ctx.progression?.driveables?.active;
    if (bike && bike.thirdPersonPistol) {
      bike.riderMuzzle?.getWorldPosition(this.muzzleAt);
    } else viewmodel.muzzle(this.muzzleAt, left, barrel);
    return this.muzzleAt;
  }

  /**
   * Where to hand fx a player muzzle flash. fx lifts anything near the camera into the view scene through render.camera,
   * but CameraRig has not run yet this frame, while the rig's muzzle is already placed for the player's new pose. That
   * mismatch is a whole frame of motion: at 17 m/s, or mid-flick, the flash lands far from the gun. So this takes the
   * muzzle back to its offset from the eye, then re-applies it to the camera as it stands, which is the one point fx's
   * lift returns to the gun exactly. The world parts of the flash (light, wisp, sparks) land a frame behind, unseen.
   *
   * fx.muzzleFlash's `view` flag cannot do this job: it would also spawn those world parts at view-scene coordinates.
   */
  private flashPoint(at: THREE.Vector3): THREE.Vector3 {
    if (this.ctx.player.parked && this.ctx.progression?.driveables?.active?.thirdPersonPistol) return at;
    const { render, player } = this.ctx;
    const cam = render.camera;
    this.flashEuler.set(
      player.pitch + cam.rotation.x - this.rigPitch,
      player.yaw + wrapAngle(cam.rotation.y - this.rigYaw),
      cam.rotation.z,
    );
    this.flashTurn.setFromEuler(this.flashEuler).invert();
    return this.flashAt.copy(at).sub(player.eye).sub(cam.position).add(this.rigEye)
      .applyQuaternion(this.flashTurn).applyMatrix4(cam.matrixWorld);
  }

  /**
   * The Auto Sear's report: the row's layers at the sear's volume and pitch jitter, the first one swapped for its full-auto cut
   * (`sear.sound.id`) unless the suppressor's report is fitted. Perk layers as any shot.
   */
  private searSound(def: WeaponDef, sear: NonNullable<WeaponDef['sear']>): void {
    const p = this.playOptions;
    const layers = def.sounds;
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i]!;
      p.volume = (l.volume ?? 1) * sear.sound.volume;
      p.pitch = l.pitch ?? 1;
      p.pitchJitter = sear.sound.pitchJitter;
      this.ctx.audio.play(i === 0 && sear.sound.id && def.muzzle !== 'suppressed' ? sear.sound.id : l.id, p);
    }
    p.volume = p.pitch = 1;
    p.pitchJitter = 0;
    const extra = this.modifiers.shotLayers;
    for (let i = 0; i < extra.length; i++) this.ctx.audio.play(extra[i]!);
  }

  private layerSounds(layers: readonly SoundLayer[]): void {
    const p = this.playOptions;
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i]!;
      p.volume = l.volume ?? 1;
      p.pitch = l.pitch ?? 1;
      p.pitchJitter = l.pitchJitter ?? 0;
      this.ctx.audio.play(l.id, p);
    }
    p.volume = p.pitch = 1;
    p.pitchJitter = 0;
    // One layer per perk per trigger pull, however many pellets left the barrel.
    const extra = this.modifiers.shotLayers;
    for (let i = 0; i < extra.length; i++) this.ctx.audio.play(extra[i]!);
  }

  /**
   * The gun's working under its report (`def.action`): not on a round another follows within the hyperburst, so the pair is one
   * stroke. Then the settle, unless a further shot starts the wait over.
   */
  private actionSound(def: WeaponDef, action: NonNullable<WeaponDef['action']>): void {
    const interval = this.interval(def) / this.ak;
    const more = def.hyperBurst !== undefined && (this.hyperLeft > 1 || this.burstLeft > 1) && this.canShoot(this.held);
    if (!more) {
      const p = this.playOptions;
      p.pitch = clamp(action.interval / interval, 1, 1.3);
      p.pitchJitter = 0.02;
      this.ctx.audio.play(action.cycle, p);
      p.pitch = 1;
      p.pitchJitter = 0;
    }
    // Past the next round of held fire even when a slow frame brings that late.
    this.settleIn = Math.max(action.after, interval * 1.3);
    this.settleGun = def.id;
  }

  private updateSettle(dt: number): void {
    if (this.settleIn <= 0) return;
    this.settleIn -= dt;
    if (this.settleIn > 0) return;
    const action = this.settleGun === this.current ? this.held.def.action : undefined;
    if (action) this.ctx.audio.play(action.settle);
  }

  private flashAtMuzzle(def: WeaponDef, at: THREE.Vector3, left: boolean, barrel: number, kind = def.muzzle): void {
    const { fx, render, viewmodel } = this.ctx;
    const dir = this.flashDir.set(0, 0, -1).applyQuaternion(render.camera.quaternion);
    fx.muzzleFlash(this.flashPoint(at), dir, kind, { pattern: def.muzzlePattern, source: viewmodel, left, barrel, sight: this.scopeShown && (def.id === 'sabot' || def.id === 'auger'), size: def.aimFlash === undefined ? undefined : lerp(1, def.aimFlash, this.aim) });
  }

  /** The shared frame-of-the-shot beats: flash, light, sound, recoil, shake, brass, event. */
  private shotFeedback(def: WeaponDef, left: boolean, shot = 1, barrel = 0, dir?: THREE.Vector3, kind: FireKind = 'gun'): void {
    const c = this.ctx;
    // Aimed, the gun is in the shoulder: less kick, climb and shake. The flash and the sound are the same gun.
    const steady = lerp(1, TUNING.ads.recoil, this.aim);
    // The Auto Sear's full auto (sprig.ts): harder recoil, kick, shake and punch, its own rumble, flash and report.
    const sear = kind === 'gun' && this.searAuto(def) ? def.sear! : undefined;
    // The bipod braced: the gun is on its legs, so less kick, shake and punch (auger.ts `AUGER_BRACE`).
    const brace = this.braced(def) ? def.brace! : null;
    const strength = shot * steady;
    // A held gun that builds a rumble: this round's shake, kick and punch grow with it (rumble.ts).
    const rs = sear ? sear.rumble : def.rumble;
    if (rs) this.rumble = rumbleShot(this.rumble, rs);
    const level = rs ? this.rumble : 0;
    const { player } = c;
    const fwd = player.forward;
    const at = this.muzzle(left, barrel);
    if (def.id !== 'satchel') {
      // Aimed, the muzzle is a hand from the eye: full auto's big flash there would blind the sights, so it is the row's own.
      const flash = sear && def.muzzle !== 'suppressed' && this.aim < 0.5 ? sear.muzzle : def.muzzle;
      this.flashAtMuzzle(def, at, left, barrel, flash);
      if (def.load === 'dragon') c.fx.dragonBreath?.(at, dir ?? fwd);
    }
    if (sear) this.searSound(def, sear);
    else this.layerSounds(def.sounds);
    if (def.action) this.actionSound(def, def.action);
    if (def.lastSound && this.held.def === def && this.held.ammo.mag === 0 && !this.modifiers.bottomlessMag) c.audio.play(def.lastSound.id, def.lastSound);
    if (def.cycleFoley) {
      if (this.shouldHoldBolt(def)) {
        // Stay scoped/aimed so the shooter can follow through; rack the bolt once they unscope.
        this.boltPending = def.id;
      } else {
        this.cycleAt = 0;
        this.cycleCue = 0;
        this.cycleGun = def.id;
        c.viewmodel.cycle?.();
      }
    }
    c.viewmodel.fire(def.recoil * strength * (sear ? sear.feel.recoil : 1), left);
    if (def.kick > 0) {
      const side = left ? -1 : 1;
      const rowKick = def.kick * (sear ? sear.feel.kick : 1);
      const kick = rowKick * (rs ? 1 + rs.kick * level : 1);
      const braceKick = brace ? brace.kick : 1;
      c.camera.kick(kick * strength * braceKick, (Math.random() - 0.5) * rowKick * 0.6 * side * steady * braceKick, 0);
    }
    this.combat.feel.shake(def.shake * (sear ? sear.feel.shake : 1) * strength * (rs ? 1 + rs.shake * level : 1) * (brace ? brace.shake : 1));
    if (def.fovPunch > 0) {
      c.camera.fovPunch(def.fovPunch * (sear ? sear.feel.fovPunch : 1) * strength * (rs ? 1 + rs.fov * level : 1) * (brace ? brace.fovPunch : 1), 0.12);
    }
    // A hand-cycled gun's shell stays in the chamber until the pump comes back (updateCycle).
    if (def.casing && !def.cycleFoley) this.eject(def);

    const e = this.firedEvent;
    e.weapon = def.id;
    e.origin.copy(player.eye);
    e.dir.copy(dir ?? fwd);
    e.suppressed = def.muzzle === 'suppressed';
    const note = this.note;
    note.kind = kind;
    note.left = left;
    note.barrel = barrel;
    c.events.emit('weapon:fired', e);
    note.rays = note.cone = note.seed = 0;
    note.alt = note.aimed = false;
    note.tracer = null;
  }

  /** Emits `weapon:impact` when a hitscan ray strikes world geometry (non-enemy), using pooled scratch structs. */
  private emitWorldImpact(origin: THREE.Vector3, dir: THREE.Vector3, def: WeaponDef, res: ShotResult, maxDist = 800): void {
    if (res.hitEnemy) return;
    const ev = this.impactEvent;
    const cr = res as Partial<CombatShotResult>;
    if (cr.hitWorld !== undefined) {
      if (!cr.hitWorld) return;
      ev.position.copy(cr.worldPoint ?? res.end);
      ev.surface = cr.worldSurface ?? 'concrete';
    } else {
      if (!this.ctx.physics.raycastInto?.(origin, dir, maxDist, CG.World, this.impactHit)) return;
      ev.position.copy(this.impactHit.point);
      ev.surface = this.impactHit.surface;
    }
    ev.weapon = def.id;
    ev.suppressed = def.muzzle === 'suppressed';
    this.ctx.events.emit('weapon:impact', ev);
  }

  /** Populates the shared scratch explosion spec, clearing optional fields from previous projectiles. */
  private fillBlast(
    radius: number, damage: number, kind: ExplosionKind,
    instakill?: boolean, selfDamage?: number, playerPush?: number, scale?: number, shake?: number,
  ): NonNullable<ProjectileSpec['explosion']> {
    const b = this.projBlast;
    b.radius = radius;
    b.damage = damage;
    b.kind = kind;
    b.instakill = instakill;
    b.selfDamage = selfDamage;
    b.playerPush = playerPush;
    b.scale = scale;
    b.shake = shake;
    b.wreck = undefined;
    return b;
  }

  /** A satchel's blast: the plain one is little to a wall, the demolition charge everything, and the mines have small ones (charges.ts). */
  private fillCharge(kind: ChargeKind | undefined, radius: number, damage: number): NonNullable<ProjectileSpec['explosion']> {
    const t = TUNING.satchel;
    if (!kind || kind === 'demo') {
      const b = this.fillBlast(radius, damage, 'barrel', undefined, t.selfDamage, t.playerPush, t.scale, t.shake);
      if (!kind) b.wreck = t.wreck;
      return b;
    }
    if (kind === 'ied') return this.fillBlast(radius, damage, 'siege', undefined, undefined, 38, 1.1, 0.7);
    if (kind === 'tankmine') return this.fillBlast(radius, damage, 'barrel', undefined, t.selfDamage, t.playerPush, 1.05, 0.12);
    if (kind === 'mine') return this.fillBlast(radius, damage, 'grenade', undefined, t.selfDamage, 14, 0.85, 0.08);
    return this.fillBlast(radius, damage, 'shell', undefined, 0.2, 6, kind === 'claymore' ? 0.9 : 0.55, 0.09);
  }

  private eject(def: WeaponDef): void {
    const c = this.ctx;
    const { player } = c;
    const port = this.v.copy(this.muzzleAt);
    c.viewmodel.ejectPort(port);
    this.right.crossVectors(player.forward, UP).normalize();
    // The handheld 105 animates its own brass through the open door. Keep
    // the landing sound on that side without spawning another case.
    const sideEject = def.id === 'howitzer';
    // A rotary gun up at the eye drops its brass out and down: thrown up, twenty-five a second go through the sight picture.
    const low = def.mode === 'spin' ? this.aim : 0;
    const out = this.w.copy(player.velocity).addScaledVector(this.right, sideEject ? -5 : 2.6).addScaledVector(UP, sideEject ? 1.3 : lerp(2.4, -1.2, low));
    if (low > 0) port.addScaledVector(this.right, (def.twinCluster ? 0.22 : 0.1) * low).addScaledVector(UP, -0.1 * low);
    c.fx.shellCasing(port, out, def.casing!, sideEject);
  }

  private fillShot(def: WeaponDef, damage: number): ShotSpec {
    const shot = fillShot(this.shot, def, damage, this.modifiers, this.muzzleAt);
    this.modifiers.deadeyePierce = false;
    if (def.id === 'awl' && this.fitted.has('awl50')) shot.shieldMode = 'awl50';
    else if (def.id === 'billhook' && this.fitted.has('billhookSlug')) shot.shieldMode = 'slug';
    else if (def.id === 'mattock' && this.fitted.has('mattockSlug')) shot.shieldMode = 'slug';
    else if (def.id === 'mattock' && this.fitted.has('mattockFlechette') && this.fitted.has('mattockPound')) shot.shieldMode = 'poundFlechette';
    else if (def.id === 'metalstorm' && (this.rateOf(def)?.rpm ?? 600) > 600) shot.shieldMode = 'msFast';
    return shot;
  }

  /**
   * What the player's damage modifier is worth to the shot now leaving the gun: `modifiers.damage`, times the armed
   * next-shot multiplier (Deadeye 1.6x, Phase 3x) if there is one. The multiplier is spent here, once, and the product
   * stays under the 6x cap (`extraDamage`).
   */
  private shotDamageMult(): number {
    const m = this.modifiers;
    const k = m.nextShotMult;
    if (k === undefined) return m.damage;
    m.nextShotMult = undefined;
    return extraDamage(m.damage, k);
  }

  private shootGun(s: Slot, left: boolean, both = false, grapple = false, noClimb = false): void {
    const def = s.def;
    // A break-open gun fires its barrels in turn, from the next one loaded; `both` fires every loaded one together (the
    // Deuce's two, the quad's four). An attached launcher (`glSlot` or `oicwSlot`) forces `muzzle1`.
    const barrel = def.altBoth
      ? Math.max(0, def.magSize - s.ammo.mag)
      : def.twinTube
        ? (this.modifiers.bottomlessMag ? (this.twinBarrel++ & 1) : Math.max(0, def.magSize - s.ammo.mag))
        : def.twinCluster
          ? (this.twinBarrel++ & 1)
        : this.isLauncherSlot(s)
          ? 1
          : def.rateSelect && def.round !== 'grenade'
            ? (this.msBarrel++ & 3)
            : 0;
    const loaded = both && def.altBoth ? (this.modifiers.bottomlessMag ? def.magSize : s.ammo.mag) : 1;
    const two = loaded >= 2 ? def.altBoth : undefined;
    const barrels = two ? loaded : 1;
    this.consume(s, barrels, grapple);
    const scatter = def.pellets > 1;
    const pellets = Math.round(def.pellets * barrels * (scatter ? this.modifiers.pellets : 1));
    // The Auto Sear's full auto is the one bullet gun with a cone (sprig.ts); it grows by a round after this one leaves.
    const searOn = this.searAuto(def);
    const cone = def.spread > 0 ? this.coneOf(def) : searOn ? this.searConeFor(def) : 0;
    const note = this.note;
    const lock = def.round ? null : this.smartLock(left);
    // Co-op: the others draw the same rounds from the shooter's body. A cone's spread comes from a seed they are sent. The
    // Auto Sear's round is drawn from its seed in solo and co-op alike (remoteFire.ts draws it again from that seed).
    let random = Math.random;
    // The AUGER's fragments: drawn from a seed the others are sent, so every screen throws the same cones (solo: Math.random).
    let spallSeed = 0;
    if (!def.round) {
      note.rays = pellets;
      note.cone = cone;
      note.alt = def.raufoss === true || this.altLoaded.has(def.id);
      if (lock) {
        note.aimed = true;
        this.combat.headOf(lock, note.to);
      } else if (cone > 0 && (this.ctx.coop || searOn)) {
        note.seed = (Math.random() * 0xffffffff) >>> 0 || 1;
        random = this.spreadRng.seed(note.seed);
      }
      if (def.spall && this.ctx.coop) {
        if (note.seed === 0) note.seed = (Math.random() * 0xffffffff) >>> 0 || 1;
        spallSeed = note.seed;
      }
    } else note.alt = grapple || this.altLoaded.has(def.id);
    // The tracer belt's fifth round burns, over a perk's tracer too: seeing it is what it is for. The others are told which.
    const burning = def.tracerEvery !== undefined && ++this.beltAt >= def.tracerEvery;
    if (burning) this.beltAt = 0;
    note.tracer = burning ? 'trommelTracer' : null;
    this.shotFeedback(def, left, two ? 1 + (two.kick - 1) * (barrels - 1) : 1, barrel);
    if (def.slow !== undefined) this.handling.shot();
    if (def.climb && CLIMB_ON && !noClimb) this.climb(def.climb, lerp(1, TUNING.ads.climb, this.aim));
    if (searOn) {
      if (CLIMB_ON) this.climb(def.sear!.climb, lerp(1, TUNING.ads.climb, this.aim));
      this.bloom = bloomShot(this.bloom, def.sear!.cone);
      this.bloomSince = 0;
    }
    // By what the row says leaves the barrel, never by which gun it is: a family member picks its own.
    switch (def.round) {
      case 'rocket': this.shootRocket(def); return;
      case 'shell': this.shootShell(def); return;
      case 'stake': this.shootStake(def, grapple); return;
      case 'grenade': this.shootGrenade(def, cone); return;
    }
    const c = this.ctx;
    const eye = c.player.eye;
    const fwd = c.player.forward;
    const shot = this.fillShot(def, def.damage * this.shotDamageMult());
    if (def.id === 'deuce' && barrels >= 4) shot.shieldMode = 'quadBlast';
    if (burning) shot.tracer = 'trommelTracer';
    shot.spallSeed = spallSeed;
    // The Mattock bleeds the player's momentum at the shot and plans each pellet's distance (mattockFire.ts).
    const mattock = def.fling || def.bleed ? (this.mattockFire ??= new MattockFire(c)) : null;
    if (mattock && def.bleed) mattock.bleed(c.player);
    // The slug alone shoves its shooter a little (mattock.ts SLUG.push).
    if (mattock && def.slug) mattock.push(c.player);
    if (mattock) mattock.rumble(def);
    // The AUGER (a round with fragments) shoves its shooter back (augerFire.ts `augerPush`), followed by its heavy steel bolt
    // ka-chunk (`auger_action`) and ringing 20 mm brass shell ejection (`auger_shell_eject`).
    if (def.spall) {
      augerPush(c.player, this.braced(def), def.shove);
      if (def.sweep && (!c.coop?.world || c.coop.hosting)) sweepMen(c, eye, fwd, def.sweep, this.augerFound);
      c.audio.play(AUGER.clank.id, AUGER_CLANK);
      c.audio.play(AUGER.shellEject.id, AUGER_SHELL_EJECT);
    }
    if (scatter || def.fling) {
      shot.killStop = HIT_STOP.shotgunKill;
      const t = TUNING.shotgun;
      // One probe per trigger pull: a point-blank blast is a different event from a pellet at range.
      const near = c.enemies.raycast(eye, fwd, t.pointBlank);
      if (near) {
        shot.severMult = (shot.severMult ?? 1) * t.pointBlankSever;
        // A distance-fling gun pushes each pellet by its own distance instead (`MattockFire.aim`).
        if (!def.fling) shot.force = def.force * t.pointBlankForce;
        shot.killStop = HIT_STOP.shotgunPointBlank;
      }
    }
    const planned = mattock && def.fling && !lock && !def.raufoss && !this.altLoaded.has(def.id) ? mattock.plan(eye, fwd, cone, random, pellets, def.ellipse) : 0;
    const gib = shot.gib ?? false;
    let next = 1;
    c.bulletCam?.beginVolley(def, eye, def.raufoss || this.altLoaded.has(def.id));
    for (let i = 0; i < pellets; i++) {
      // Barrels together: each one's share of the pellets leaves it, with its own flash, report and shove.
      if (two && next < barrels && i >= (pellets * next) / barrels) this.secondBarrel(def, two, barrel + next, next++);
      // The Auto Sear's round never leaves its circle on the crosshair: an exact draw inside the cone, not the shotguns' one.
      const dir = i < planned ? mattock!.dir(i)
        : cone > 0 ? (searOn ? randomInConeExact(fwd, cone, this.dir, random) : randomInSpread(fwd, cone, def.ellipse, this.dir, random))
          : fwd;
      c.bulletCam?.ray(dir);
      if (planned > 0) mattock!.aim(i, shot, def, gib);
      if (def.raufoss || this.altLoaded.has(def.id)) (this.raufossRounds ??= new Raufoss(c, this.combat)).fire(eye, dir, shot);
      // The smart aim's lock: the round into his head, as the Judge's fanned shot (cover in the line takes it).
      else if (lock) this.combat.fireAtHead(eye, lock, shot);
      // A seeking dart with a clear field: the bullet camera takes it from here, head by head.
      else if (def.fins && this.combat.seek(eye, dir, shot)) continue;
      else {
        const res = this.combat.fireRay(eye, dir, shot);
        this.emitWorldImpact(eye, dir, def, res, shot.maxDistance);
        if (planned > 0) mattock!.after(i, res, def);
        // The AUGER's crack beside its path is the host's (a guest's round is waved by the host's watcher, watch.ts).
        if (def.spall && (!c.coop?.world || c.coop.hosting)) augerWave(c, eye, res.end, this.augerFound);
      }
    }
    c.bulletCam?.endVolley();
  }

  /**
   * Batched electronic salvo for high-RPM streams (60K RPM) and instantaneous 1M RPM hyper-volleys (Metal Storm & 40mm
   * FireStorm): fires `count` stacked rounds in one frame with consolidated feedback, audio roar, and fanned spread.
   */
  private shootRateSalvo(s: Slot, count: number, extraSpread: number, volley: boolean, volleySound?: string): void {
    const c = this.ctx;
    const def = s.def;
    const barrel = def.round === 'grenade' ? 0 : (this.msBarrel++ & 3);
    this.consume(s, count);
    const cone = Math.max(def.spread > 0 ? this.coneOf(def) : 0, extraSpread * lerp(1, TUNING.ads.spread, this.aim));
    const strength = volley
      ? clamp(1.3 + count * 0.06, 1.3, 3.2)
      : clamp(0.85 + count * 0.05, 0.85, 1.8);
    const note = this.note;
    let random = Math.random;
    if (!def.round) {
      note.rays = count;
      note.cone = cone;
      note.alt = false;
      if (cone > 0 && c.coop) {
        note.seed = (Math.random() * 0xffffffff) >>> 0 || 1;
        random = this.spreadRng.seed(note.seed);
      }
    } else note.alt = false;
    this.shotFeedback(def, false, strength, barrel);
    if (volley && volleySound) c.audio.play(volleySound, { pitchJitter: 0.03 });
    if (volley && def.round !== 'grenade') {
      // Flash an opposite quadrant barrel as well so the whole 6×6 matrix lights up on a 1M RPM hyper-volley.
      const opposite = (barrel + 2) & 3;
      this.flashAtMuzzle(def, this.muzzle(false, opposite), false, opposite);
    }
    if (volley) this.shoveBack(def.round === 'grenade' ? 4.2 : 3.4, 0.55);
    if (def.slow !== undefined) this.handling.shot();
    if (def.climb && CLIMB_ON) {
      this.climb(def.climb, lerp(1, TUNING.ads.climb, this.aim) * (volley ? Math.min(count * 0.25, 4) : Math.min(count * 0.15, 1.8)));
    }
    if (def.round === 'grenade') {
      const fanSpread = volley ? Math.max(cone, 0.065) : cone;
      for (let i = 0; i < count; i++) {
        const speedScale = volley
          ? 0.9 + (count > 1 ? (i / (count - 1)) * 0.2 : 0.1)
          : 0.96 + Math.random() * 0.08;
        this.shootGrenade(def, fanSpread, speedScale);
      }
      return;
    }
    const eye = c.player.eye;
    const fwd = c.player.forward;
    const shot = this.fillShot(def, def.damage * this.modifiers.damage);
    c.bulletCam?.beginVolley(def, eye);
    for (let i = 0; i < count; i++) {
      const dir = cone > 0 ? randomInSpread(fwd, cone, def.ellipse, this.dir, random) : fwd;
      c.bulletCam?.ray(dir);
      const res = this.combat.fireRay(eye, dir, shot);
      this.emitWorldImpact(eye, dir, def, res, shot.maxDistance);
    }
    c.bulletCam?.endVolley();
  }

  /** The `k`th barrel after the first of a barrels-together shot: its flash, the shot heard again `k` echoes late, the shove. */
  private secondBarrel(def: WeaponDef, two: NonNullable<WeaponDef['altBoth']>, barrel: number, k: number): void {
    const c = this.ctx;
    const at = this.muzzle(false, barrel);
    this.flashAtMuzzle(def, at, false, barrel);
    c.audio.play(def.sounds[0]!.id, { delay: two.echo * k, pitch: two.echoPitch, pitchJitter: 0.02 });
    this.shoveBack(two.push, two.ground);
  }

  /**
   * Shoves the player back along the aim at `push` m/s: all of it in the air, where it steers a jump; on the ground
   * `ground` of it along the floor, so a shot at your feet does not lift you.
   */
  private shoveBack(push: number, ground: number): void {
    const { player } = this.ctx;
    const f = player.forward;
    if (player.grounded) {
      player.velocity.x -= f.x * push * ground;
      player.velocity.z -= f.z * push * ground;
    } else {
      player.velocity.addScaledVector(f, -push);
    }
  }

  private readonly projectile: ProjectileSpec = {
    origin: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'rocket', team: 'player', damage: 0, source: '',
  };

  /** A projectile that truly starts on the eye line, so it lands under the crosshair, but is drawn from the muzzle. */
  private fillProjectile(kind: ProjectileSpec['kind'], def: WeaponDef, speed: number, damage: number, trail: ProjectileTrail): ProjectileSpec {
    const { player } = this.ctx;
    const p = this.projectile;
    p.origin.copy(player.eye).addScaledVector(player.forward, 0.25);
    p.velocity.copy(player.forward).multiplyScalar(speed);
    p.kind = kind;
    p.damage = damage;
    p.source = def.id;
    clearProjectileSpec(p);
    p.trail = trail;
    p.gib = false;
    p.severMult = severPower(this.modifiers, def.canSever ? def.severMult : 0);
    p.penetrate = 0;
    p.bodyCost = undefined;
    p.armorPiercing = false;
    p.force = def.force;
    p.headshotMult = def.headshotMult;
    p.killStop = 0;
    p.silent = false;
    p.bossDamage = undefined;
    p.visualFrom = this.muzzleAt;
    unguided(p);
    return p;
  }

  private shootRocket(def: WeaponDef): void {
    const S = def.siege ? TUNING.rocketSiege : null;
    const m = this.modifiers;
    const hell = m.instakillBlast;
    const kind: ExplosionKind = hell ? 'hellfire' : 'rocket';
    const damage = def.damage * m.damage;
    const speed = def.rocket?.speed ?? TUNING.rocket.speed;
    const p = this.fillProjectile('rocket', def, speed, damage, hell ? 'hellfire' : 'smoke');
    p.wired = def.laser === true;
    if (def.rocket?.laserTurn) p.turnRate = def.rocket.laserTurn;
    const isThermo = def.thermo === true;
    const isTandem = def.tandem === true;
    const isBunker = def.bunker === true;
    const isTripwire = def.tripwire === true;
    p.wp = def.wp === true;
    p.gib = true;
    p.killStop = HIT_STOP.heavyKill;

    if (S) this.fillSiege(p, def, damage, kind);
    else if (isThermo) {
      // The thermobaric round: less at the centre, far wider, and a wall of air that throws what it reaches. Under
      // Hellfire it is a Hellfire rocket like any other.
      const t = TUNING.rocketThermo;
      p.thermo = true;
      p.damage = damage * t.damage;
      p.explosion = this.fillBlast(
        (hell ? TUNING.rocket.radius : t.radius) * m.blastRadius, p.damage, hell ? kind : 'thermoRocket', hell, undefined, t.playerPush,
      );
    } else if (isTandem) {
      // Tandem warhead: precursor charge strips riot shields and armour plates, then the shaped main charge lands in full.
      const t = TUNING.rocketTandem;
      p.tandem = true;
      p.damage = damage * t.directMult;
      p.bossDamage = damage * t.bossMult;
      p.explosion = this.fillBlast(
        t.radius * m.blastRadius, damage * t.splashMult, kind, hell, undefined, TUNING.rocket.playerPush,
      );
    } else if (isBunker) {
      // Bunker buster: pierces one wall/obstacle and detonates on the far side with a tighter, harder blast.
      const t = TUNING.rocketBunker;
      p.bunker = true;
      p.damage = damage * t.directMult;
      p.explosion = this.fillBlast(
        t.radius * m.blastRadius, damage * t.damageMult, kind, hell, undefined, TUNING.rocket.playerPush * 0.75, 0.85,
      );
    } else if (isTripwire) {
      // Tripwire rocket: sticks where it lands, projects an armed laser beam, and detonates when an enemy crosses.
      const t = TUNING.rocketTripwire;
      p.tripwire = true;
      p.lifetime = t.lifetime;
      p.explosion = this.fillBlast(
        t.radius * m.blastRadius, damage * t.damageMult, kind, hell, undefined, TUNING.rocket.playerPush,
      );
    } else {
      const airRadius = this.pendingAirburstDist > 0 && !p.wp ? TUNING.rocketAirburst.radius : TUNING.rocket.radius;
      p.explosion = this.fillBlast(
        airRadius * m.blastRadius, damage, kind, hell, undefined, TUNING.rocket.playerPush,
      );
    }

    if (this.pendingAirburstDist > 0) {
      p.airburstDist = this.pendingAirburstDist;
    }

    this.combat.spawnProjectile(p);

    if (def.booster) {
      // Recoilless counter-vent: vents backblast behind the shoulder and cancels launch knockback.
      this.backblast(true);
    } else {
      this.shoveBack(S ? S.push : TUNING.rocket.push, S ? S.groundPush : TUNING.rocket.groundPush);
      if (S) this.backblast();
    }
  }

  /** The siege rocket: the fitted warhead at its siege size (TUNING.rocketSiege). Under Hellfire it is a bigger Hellfire rocket. */
  private fillSiege(p: ProjectileSpec, def: WeaponDef, damage: number, kind: ExplosionKind): void {
    const S = TUNING.rocketSiege;
    const hell = kind === 'hellfire';
    const thermo = def.thermo === true;
    p.siege = true;
    p.size = S.size;
    p.thermo = thermo;
    p.tandem = def.tandem === true;
    p.bunker = def.bunker === true;
    p.tripwire = def.tripwire === true;
    if (p.tripwire) p.lifetime = TUNING.rocketTripwire.lifetime;
    const T = TUNING.rocketTandem, B = TUNING.rocketBunker, W = TUNING.rocketTripwire;
    p.damage = damage * S.direct * (p.tandem ? T.directMult : p.bunker ? B.directMult : 1);
    if (p.tandem) p.bossDamage = damage * S.direct * T.bossMult;
    const blast = damage * S.blast * (thermo ? TUNING.rocketThermo.damage : p.bunker ? B.damageMult : p.tripwire ? W.damageMult : 1);
    const reach = hell ? TUNING.rocket.radius * S.hellfireRadius
      : thermo ? S.thermoRadius : p.tandem ? S.tandemRadius : p.bunker ? S.bunkerRadius : p.tripwire ? S.tripwireRadius : S.radius;
    p.explosion = this.fillBlast(
      reach * this.modifiers.blastRadius, blast, hell ? kind : thermo ? 'thermoRocket' : 'siege', hell, undefined,
      thermo ? S.thermoPush : S.playerPush, S.scale, hell ? undefined : S.shake,
    );
  }

  private shootShell(def: WeaponDef): void {
    if (def.id === 'howitzer') {
      this.shootHowitzer(def);
      return;
    }
    const t = TUNING.autocannon;
    const speed = def.shell?.speed ?? t.speed;
    const p = this.fillProjectile('shell', def, speed, def.damage, 'rings');
    p.killStop = HIT_STOP.heavyKill;
    p.gib = true;
    p.bossDamage = def.shell?.bossDamage;
    p.explosion = this.fillBlast(t.radius, def.damage, 'shell', true, 0);
    if (def.flak) {
      // Not the instakill shell: what it does is its burst's shrapnel (flak.ts), and a square hit is a hard knock, no more.
      p.flak = true;
      p.damage = FLAK.direct;
      p.bossDamage = undefined;
      p.explosion = this.fillBlast(FLAK.radius, FLAK.blast, 'shell', undefined, 0, 0);
    }
    this.combat.spawnProjectile(p);
    this.shoveBack(t.push, t.groundPush);
  }

  /** Shoulder-fired 105mm recoilless howitzer: supersonic artillery shell, shockwave ring, backblast, and heavy shove. */
  private shootHowitzer(def: WeaponDef): void {
    const c = this.ctx;
    const t = TUNING.howitzer;
    c.audio.play('howitzer_eject', { delay: 0.052 });
    const m = this.modifiers;
    const p = this.fillProjectile('shell', def, t.speed, def.damage * m.damage, 'howitzer');
    p.gravity = t.gravity;
    p.size = t.size;
    p.gib = true;
    p.severMult = severPower(this.modifiers, def.severMult);
    p.force = def.force;
    p.killStop = def.killStop ?? HIT_STOP.heavyKill;
    p.cluster = !!def.altAmmo && this.altLoaded.has('howitzer');
    p.explosion = this.fillBlast(
      t.radius * m.blastRadius, t.blast * m.damage, t.kind, undefined, t.selfDamage, t.playerPush, t.blastScale, t.blastShake,
    );
    this.combat.spawnProjectile(p);
    const fwd = c.player.forward;
    c.fx.ring(this.muzzleAt, fwd, 0xffc864, 1.8, 'pressure');
    c.fx.vaporRing?.(this.muzzleAt, fwd, 1.35);
    c.fx.sparks(this.muzzleAt, fwd, 8, 0xffbf72);
    c.render.lights.flash(this.muzzleAt, 0xffb84d, 48, 22, 0.14);
    this.backblast();
    this.shoveBack(t.push, t.groundPush);
  }

  /** A 40 mm grenade, Bodkin 20 mm smart grenade, or lobbed demolition satchel charge, using `def.grenade` or `TUNING.launcher`. */
  private shootGrenade(def: WeaponDef, spread = 0, speedScale = 1): void {
    const t = def.grenade ?? TUNING.launcher;
    const m = this.modifiers;
    const speed = t.speed * speedScale;
    const isSatchel = def.id === 'satchel';
    const sticky = isSatchel || (def.id === 'mgl' && !!def.altAmmo && this.altLoaded.has('mgl'));
    const p = this.fillProjectile('shell', def, speed, (sticky ? 15 : def.damage) * m.damage, isSatchel ? 'none' : 'smoke');
    if (spread > 0) {
      randomInCone(this.ctx.player.forward, spread, this.dir, Math.random);
      p.velocity.copy(this.dir).multiplyScalar(speed);
    }
    if (isSatchel) {
      p.velocity.y += TUNING.satchel.lobUp;
    }
    p.gravity = t.gravity;
    p.lifetime = t.life;
    p.sticky = sticky;
    p.charge = isSatchel ? def.charge : undefined;
    if (def.id === 'bodkin' && this.oicwLocked !== null) {
      p.airburstDist = this.oicwLocked;
    }
    p.gib = true;
    p.killStop = HIT_STOP.heavyKill;
    p.explosion = isSatchel
      ? this.fillCharge(def.charge, t.radius * m.blastRadius, t.blast * m.damage)
      : this.fillBlast(t.radius * m.blastRadius, t.blast * m.damage, 'grenade');
    this.combat.spawnProjectile(p);
  }

  private shootStake(def: WeaponDef, tethered = false): void {
    if (def.harpoon) {
      if (tethered) this.harpoon.finishReload();
      this.harpoon.fire(this.ctx.player.eye, this.ctx.player.forward, this.muzzleAt, def.id, false, tethered);
      return;
    }
    const t = TUNING.stake;
    const damage = def.damage * this.modifiers.damage;
    const p = this.fillProjectile('stake', def, t.speed, damage, 'none');
    p.gravity = t.gravity;
    p.killStop = HIT_STOP.stakeKill;
    if (this.altLoaded.has(def.id)) {
      // The exploding bolt: a fuse makes it stick where it lands and go off, as a grenade, `fuse` s later.
      const b = t.bomb;
      p.damage = b.direct * this.modifiers.damage;
      p.force = b.force;
      p.fuse = b.fuse;
      p.explosion = this.fillBlast(b.radius * this.modifiers.blastRadius, b.damage * this.modifiers.damage, 'grenade');
    } else if (this.modifiers.explosiveRounds) p.explosion = this.fillBlast(TUNING.hellfireRounds.radius, damage, 'hellfireBullet');
    this.combat.spawnProjectile(p);
  }

  private shootFlame(s: Slot): void {
    const c = this.ctx;
    const def = s.def;
    // The stream as fitted (kilnMods.ts): the nozzle's speed, the fuel's weight, and which of them it looks like.
    const k = streamOf(def.kiln);
    this.consume(s);
    const p = this.fillProjectile('flame', def, k.speed, def.damage * this.modifiers.damage, 'none');
    p.kiln = k.look;
    p.velocity.addScaledVector(c.player.velocity, 0.6);
    p.lifetime = k.life;
    p.gravity = k.gravity;
    p.silent = true;
    c.viewmodel.fire(def.recoil, false);
    this.combat.feel.shake(def.shake);
    this.combat.spawnProjectile(p);
    const e = this.firedEvent;
    e.weapon = def.id;
    e.origin.copy(c.player.eye);
    e.dir.copy(c.player.forward);
    e.suppressed = def.muzzle === 'suppressed';
    this.note.kind = 'hose';
    c.events.emit('weapon:fired', e);
    this.note.kind = 'gun';
  }

  private shootLance(s: Slot, level: number): void {
    const c = this.ctx;
    const def = s.def;
    const t = TUNING.lance;
    const m = this.modifiers;
    this.consume(s);
    // The kick follows the square of the charge, so a full shot is worth the wait in the hands, not only in damage.
    const weight = lerp(0.35, 1, level * level);
    this.shotFeedback(def, false, weight, 0, undefined, 'rail');
    const shot = this.fillShot(def, lerp(t.minDamage, def.damage, level * level) * this.shotDamageMult());
    shot.shieldMode = level >= 1 ? 'lanceFull' : 'lanceTap';
    shot.pierce = t.maxTargets;
    shot.tracer = undefined;
    shot.force = def.force * weight;
    shot.killStop = HIT_STOP.lanceKill;
    // The per-wall rule it always had: two walls, each up to `penetration` thick, of anything, at no cost in damage.
    // Bodies are the `pierce` above. `?pierce=0` does not reach here, as it never did.
    shot.penetrate = level >= 1 ? t.penetration : 0;
    shot.penetrateWalls = t.walls;
    shot.bodyCost = Infinity;
    shot.penetrateKeep = 1;
    shot.cleave = level >= 1 ? t.cleave : 0;
    shot.impactScale = 1.4;
    const end = this.combat.fireRay(c.player.eye, c.player.forward, shot);
    this.emitWorldImpact(c.player.eye, c.player.forward, def, end, shot.maxDistance);
    if (end.kills > 1) {
      this.combat.feel.stop(Math.min(HIT_STOP.lanceKill + (end.kills - 1) * HIT_STOP.lancePerExtraKill, HIT_STOP.lanceMax), true);
    }
    c.fx.beam(this.muzzleAt, end.end, 'rail', 0.05 + 0.08 * level, 0.3 + 0.35 * level);
    c.render.post.chromatic(0.3 * weight, 0.14);
    if (level >= 1) c.render.post.radialBlur(0.16, 0.14);
  }

  /**
   * A heavy gun slows the player: a little while the rotary cannon's barrels turn, a lot while it or the heavy machine gun
   * fires (`slow` in the row). The rules, and what a dash, a slide and the other moves keep, are handling.ts.
   */
  private applyHandling(dt: number): void {
    const def = this.slots[this.current].def;
    const cap = this.handling.cap(dt, def, def.mode === 'spin' ? this.spin : 0);
    // Aimed or holding the riot shield up, the player walks. The same clamp, so dashes/slides/wall-runs are never cut.
    holdSpeed(this.ctx.player, Math.min(cap, lerp(1, TUNING.ads.speed, this.aim) * (def.carrySpeed ?? 1), this.riotShield.moveSpeedMult), dt, this.handling);
    // The Mattock's moment of slowed forward movement after a shot on the ground (mattockFire.ts `hold`).
    this.mattockFire?.hold(dt, this.ctx.player);
    this.mattockFire?.tickRumble(dt);
  }

  /**
   * Real climb, on a gun whose row has it: the aim itself moves, up and to a random side, and stays there until the player
   * pulls it back. The camera's kick is on top and springs back as usual.
   */
  private climb(c: { readonly pitch: number; readonly yaw: number }, k: number): void {
    const p = this.ctx.player;
    p.pitch = clamp(p.pitch + c.pitch * k * (0.85 + Math.random() * 0.3), -1.55, 1.55);
    p.yaw += (Math.random() - 0.5) * 2 * c.yaw * k;
  }

  // -------------------------------------------------------------------------------------------
  // The Quiver: hold to paint, let go to fire
  // -------------------------------------------------------------------------------------------

  /** Rounds the next salvo can carry. */
  private salvoRounds(s: Slot): number {
    const tubes = quiverTubes(s.def.quiver);
    return this.modifiers.bottomlessMag ? tubes : Math.min(tubes, s.ammo.mag);
  }

  private updatePaint(s: Slot, dt: number, held: boolean): void {
    const { audio, input, viewmodel } = this.ctx;
    const fit = s.def.quiver;
    const p = this.painter;
    if (fit?.seeker === 'wire') this.updateWire();
    if (this.helixLeft > 0) {
      this.helixClock -= dt;
      if (this.helixClock <= 0) this.secondHalf(s);
      return;
    }
    if (this.salvoLeft > 0) {
      this.stepSalvo(s, dt);
      return;
    }
    // Overcharge holds the right click back too: it leaves on the release, with what it has gathered.
    if (this.helixHold >= 0) {
      if (input.isDown('aim') && !held) {
        this.helixHold += dt;
        p.overcharge = clamp(this.helixHold / QUIVER_MODS.overcharge.seconds, 0, 1);
        setQuiverOvercharge(p.overcharge);
        if (p.overcharge >= 1 && !this.salvoOverchargedSound) {
          this.salvoOverchargedSound = true;
          audio.play('quiver_full', { pitch: 1.38 });
        }
        return;
      }
      const charge = p.overcharge;
      this.helixHold = -1;
      p.overcharge = 0;
      this.salvoOverchargedSound = false;
      setQuiverOvercharge(0);
      this.squareSalvo(s, charge);
      return;
    }
    // Micro-missile pod: full-auto stream on hold, no lock painting; right click fires an 8-round helix salvo.
    // With Overcharge fitted, holding fire ramps thermal charge (0..1 over 1.2 s) for hotter missiles, faster cadence, and bigger warheads/nanos.
    if (fit?.pod === 'micro') {
      if (fit.overcharge && held && this.canShoot(s)) {
        this.microCharge = clamp(this.microCharge + dt / QUIVER_MODS.overcharge.seconds, 0, 1);
        p.overcharge = this.microCharge;
        setQuiverOvercharge(this.microCharge);
        if (this.microCharge >= 1 && !this.salvoOverchargedSound) {
          this.salvoOverchargedSound = true;
          audio.play('quiver_full', { pitch: 1.38 });
        }
      } else if (!held && (this.microCharge > 0 || p.overcharge > 0)) {
        this.microCharge = 0;
        p.overcharge = 0;
        this.salvoOverchargedSound = false;
        setQuiverOvercharge(0);
      }
      if (input.pressed('aim') && s.cooldown <= 0) {
        this.pressHelix(s);
        return;
      }
      if ((held || this.pressBuffer > 0) && s.cooldown <= 0) {
        if (!this.canShoot(s)) {
          this.dryFire();
          this.pressBuffer = 0;
          return;
        }
        this.pressBuffer = 0;
        const cands = this.gatherInView();
        let best: PaintCandidate | null = null;
        for (let i = 0; i < cands.length; i++) {
          const c = cands[i]!;
          if (c.target.alive && (!best || c.angle < best.angle)) best = c;
        }
        const target = best ? best.target : null;
        if (target && fit.seeker === 'spotter') spotterMark(target, this.ctx.time.elapsed, this.ctx);
        this.salvoDumb = target === null;
        this.salvoCharge = fit.overcharge ? this.microCharge : 0;
        this.fireMissile(s, this.microShot++, false, 0, target);
        // Salvo link: two at a time, the second for the next man along.
        for (let k = 1; fit.volley && k < QUIVER_MODS.volley.pair && this.canShoot(s); k++) {
          let next: PaintCandidate | null = null;
          for (let i = 0; i < cands.length; i++) {
            const c = cands[i]!;
            if (c.target.alive && c.target !== target && (!next || c.angle < next.angle)) next = c;
          }
          this.fireMissile(s, this.microShot++, false, 0, next?.target ?? target);
        }
        const rateBoost = (1 + QUIVER_MODS.micro.overchargeRateBoost * this.salvoCharge) / (fit.volley ? QUIVER_MODS.volley.rate : 1);
        s.cooldown = QUIVER_MODS.micro.interval / Math.max(0.25, this.modifiers.fireRate * rateBoost);
      }
      return;
    }

    if (!p.painting) {
      if (input.pressed('aim') && s.cooldown <= 0) {
        this.pressHelix(s);
        return;
      }
      if (this.pressBuffer <= 0 || s.cooldown > 0) return;
      if (!this.canShoot(s)) {
        this.dryFire();
        this.pressBuffer = 0;
        return;
      }
      this.pressBuffer = 0;
      const every = fit?.seeker === 'wide'
        ? QUIVER_MODS.wide.paintEvery
        : fit?.pod === 'sam'
          ? QUIVER_MODS.sam.paintEvery
          : TUNING.quiver.paintEvery;
      const samGroundY = fit?.pod === 'sam' ? this.ctx.player.position.y : undefined;
      p.begin(this.salvoRounds(s), every, samGroundY);
      this.salvoOverchargedSound = false;
      setQuiverOvercharge(0);
      audio.play('quiver_arm');
    }
    if (held) {
      // Right click lets go of the marks and keeps the missiles, as it lets go of a Lance charge.
      if (input.pressed('aim')) {
        this.stopPaint();
        audio.play('quiver_cancel');
        return;
      }
      const marked = p.update(dt, this.look);
      if (marked) {
        if (fit?.seeker === 'spotter') spotterMark(marked, this.ctx.time.elapsed, this.ctx);
        const n = p.marks.length;
        audio.play('quiver_lock', { pitch: 1 + (n - 1) * 0.16 });
        if (p.full) audio.play('quiver_full');
      }
      if (fit?.overcharge && p.full && p.max > 0) {
        p.overcharge = clamp(p.overcharge + dt / QUIVER_MODS.overcharge.seconds, 0, 1);
        setQuiverOvercharge(p.overcharge);
        if (p.overcharge >= 1 && !this.salvoOverchargedSound) {
          this.salvoOverchargedSound = true;
          audio.play('quiver_full', { pitch: 1.38 });
        }
      } else if (p.overcharge > 0) {
        p.overcharge = 0;
        setQuiverOvercharge(0);
      }
      viewmodel.setCharge(p.max > 0 ? p.marks.length / p.max : 0);
      return;
    }
    this.launch(s);
  }

  /** The trigger let go: every mark becomes a missile, spares on the best of them, or a dumb salvo with none. */
  private launch(s: Slot): void {
    const fit = s.def.quiver;
    const n = this.salvoRounds(s);
    const charge = fit?.overcharge ? this.painter.overcharge : 0;
    const aimed = this.painter.release(this.salvoTargets, n, this.gatherInView());
    this.painter.overcharge = 0;
    this.salvoOverchargedSound = false;
    setQuiverOvercharge(0);
    this.ctx.viewmodel.setCharge(0);
    if (n <= 0) return;
    if (fit?.seeker === 'spotter') {
      const now = this.ctx.time.elapsed;
      for (let i = 0; i < n; i++) {
        const m = this.salvoTargets[i];
        if (m && m.alive) spotterMark(m, now, this.ctx);
      }
    }
    this.salvoCharge = charge;
    this.salvoLeft = n;
    this.salvoShot = 0;
    this.salvoClock = 0;
    this.salvoDumb = aimed === 0;
    this.stepSalvo(s, 0);
  }

  /** A right click: the salvo goes at once, or, with Overcharge, when the button comes up. */
  private pressHelix(s: Slot): void {
    if (s.def.quiver?.overcharge && this.canShoot(s)) {
      this.helixHold = 0;
      this.salvoOverchargedSound = false;
      this.ctx.audio.play('quiver_arm');
      return;
    }
    this.squareSalvo(s, 0);
  }

  private squareSalvo(s: Slot, charge = 0): void {
    if (!this.canShoot(s)) {
      if (!this.startReload()) this.wentDry();
      return;
    }
    const fit = s.def.quiver;
    this.salvoCharge = charge;
    this.aimHelix(fit);
    // SAM is one large missile: right click fires straight unlocked, or as the one jumbo of whatever helix charge is fitted.
    if (fit?.pod === 'sam') {
      this.salvoDumb = true;
      if (fit.helix) {
        this.helixSalvo = this.helixSalvo % 0xfffff + 1;
        this.fireMissile(s, 0, true, 1);
        this.vent(fit, 1);
      } else {
        this.fireMissile(s, 0, false);
      }
      this.salvoCharge = 0;
      s.cooldown = TUNING.quiver.recover;
      return;
    }
    const n = fit?.pod === 'micro'
      ? Math.min(QUIVER_MODS.micro.helix, this.salvoRounds(s))
      : this.salvoRounds(s);
    // Salvo link: half now, and the other half on its heels.
    const now = fit?.volley && n > 1 ? Math.ceil(n / 2) : n;
    this.helixVolley(s, now);
    if (n > now) {
      this.helixLeft = n - now;
      this.helixClock = QUIVER_MODS.volley.gap;
      this.helixCharge = charge;
    }
    this.salvoCharge = 0;
    s.cooldown = TUNING.quiver.recover;
  }

  private secondHalf(s: Slot): void {
    const n = Math.min(this.helixLeft, this.salvoRounds(s));
    this.helixLeft = 0;
    if (n <= 0 || !this.canShoot(s)) return;
    this.salvoCharge = this.helixCharge;
    this.aimHelix(s.def.quiver);
    this.helixVolley(s, n);
    this.salvoCharge = 0;
    s.cooldown = TUNING.quiver.recover;
  }

  /** `n` tubes in one braid, under one number: a Braid's missiles set off its one blast once between them (quiverRounds.ts). */
  private helixVolley(s: Slot, n: number): void {
    const fit = s.def.quiver;
    this.helixSalvo = this.helixSalvo % 0xfffff + 1;
    // A MIRV bus lets its second stage go in the tube: two strands from each, the second a smaller one.
    const strands = fit?.mirv ? 2 : 1;
    for (let i = 0; i < n; i++) this.fireMissile(s, i, true, n * strands);
    for (let i = 0; strands > 1 && i < n; i++) this.fireMissile(s, i, true, n * strands, null, true);
    this.vent(fit, n);
  }

  /** Points a right click: down the crosshair, or at the man nearest it with a seeker that can find him (Wide, Ground radar). */
  private aimHelix(fit: QuiverFit | undefined): void {
    this.helixAim.copy(this.ctx.player.forward);
    this.helixMark = null;
    if (fit?.seeker !== 'wide' && fit?.seeker !== 'radar') return;
    const cands = this.gatherInView();
    let best: PaintCandidate | null = null;
    for (let i = 0; i < cands.length; i++) if (!best || cands[i]!.angle < best.angle) best = cands[i]!;
    if (!best || best.angle > QUIVER_MODS[fit.seeker].snap) return;
    this.helixMark = best.target;
    this.helixAim.copy(best.target.center);
    this.helixAim.y += best.target.aimLift ?? 0;
    this.helixAim.sub(this.ctx.player.eye).normalize();
    this.ctx.audio.play('quiver_lock', { pitch: 1.3 });
  }

  /** The wire seeker's point: the first wall or body under the crosshair, or a long way off. */
  private updateWire(): void {
    const c = this.ctx;
    const { eye, forward } = c.player;
    let reach: number = QUIVER_MODS.wire.range;
    const wall = c.physics.raycast(eye, forward, reach, CG.World | CG.Air);
    if (wall) reach = wall.distance;
    const body = c.enemies.raycast(eye, forward, reach);
    if (body) reach = body.distance;
    QUIVER_WIRE.at.copy(eye).addScaledVector(forward, Math.max(0, reach - 0.04));
    QUIVER_WIRE.on = true;
  }

  /** What the rear vent does with `missiles` leaving at once: burns whoever is behind, or throws the player the other way. */
  private vent(fit: QuiverFit | undefined, missiles: number): void {
    if (!fit?.vent) return;
    const V = QUIVER_MODS.vent;
    const { player } = this.ctx;
    if (fit.vent === 'scorch') {
      const each = fit.pod === 'micro' ? V.scorch.micro : fit.pod === 'sam' ? V.scorch.sam : V.scorch.damage;
      ventFlame(this.ctx, this.combat, player.eye, player.forward, each * missiles * this.modifiers.damage);
      return;
    }
    const K = V.kicker;
    const push = Math.min(K.most, (fit.pod === 'micro' ? K.micro : fit.pod === 'sam' ? K.sam : K.push) * missiles);
    const f = player.forward;
    // Pointed at the floor it is a jump, from standing too.
    if (player.grounded && f.y < -0.45) {
      this.kick.copy(f).multiplyScalar(-push * 1.15);
      player.launch(this.kick);
      return;
    }
    // Falling, the fall is stopped first: a shot at the floor always lifts.
    if (!player.grounded && f.y < -0.3 && player.velocity.y < 0) player.velocity.y *= 0.35;
    this.shoveBack(push, K.ground);
    const speed = player.velocity.length();
    if (speed > K.most * 1.6) player.velocity.multiplyScalar((K.most * 1.6) / speed);
  }
  private readonly kick = new THREE.Vector3();

  /** One tube after another, `interval` apart, on the player's clock. */
  private stepSalvo(s: Slot, dt: number): void {
    this.salvoClock -= dt;
    // Salvo link: no gap, every tube on this frame.
    const gap = s.def.quiver?.volley ? 0 : this.interval(s.def);
    while (this.salvoLeft > 0 && this.salvoClock <= 0) {
      if (!this.canShoot(s)) {
        this.salvoLeft = 0;
        break;
      }
      this.fireMissile(s, this.salvoShot);
      this.salvoShot++;
      this.salvoLeft--;
      this.salvoClock += gap;
    }
    if (this.salvoLeft > 0) return;
    s.cooldown = TUNING.quiver.recover;
    this.salvoCharge = 0;
    for (let i = 0; i < this.salvoTargets.length; i++) this.salvoTargets[i] = null;
  }

  private stopPaint(): void {
    if (this.painter.painting || this.salvoLeft > 0 || this.helixHold >= 0 || this.fan.busy) this.ctx.viewmodel.setCharge(0);
    setQuiverOvercharge(0);
    this.salvoCharge = 0;
    this.microCharge = 0;
    this.salvoOverchargedSound = false;
    this.helixHold = -1;
    this.helixLeft = 0;
    this.smart.drop();
    this.fan.cancel();
    this.ctx.time.popScale(FAN_SLOWMO);
    this.fanFired = false;
    this.fanHand = 0;
    this.painter.cancel();
    this.salvoLeft = 0;
    for (let i = 0; i < this.salvoTargets.length; i++) this.salvoTargets[i] = null;
  }

  /** Everyone near the crosshair with a clear line to them, enemies and then vehicles. A ray each, only for those in the cone. */
  private gatherInView(): readonly PaintCandidate[] {
    const c = this.ctx;
    const out = this.inView;
    out.length = 0;
    const alive = c.enemies.alive;
    for (let i = 0; i < alive.length && out.length < MAX_IN_VIEW; i++) this.consider(alive[i]!);
    const v = c.enemies.vehicles;
    if (v && typeof v.paintable === 'function') {
      const n = v.paintable(this.paintables);
      for (let i = 0; i < n && out.length < MAX_IN_VIEW; i++) this.consider(this.paintables[i]!);
      this.paintables.length = 0;
    }
    return out;
  }

  private consider(target: MissileTarget): void {
    if (!target.alive) return;
    const c = this.ctx;
    const t = TUNING.quiver;
    const fit = this.slots[this.current]?.def.quiver;
    const range = fit?.pod === 'sam'
      ? QUIVER_MODS.sam.range
      : fit?.pod === 'micro'
        ? QUIVER_MODS.micro.range
        : t.range;
    const cone = fit?.pod === 'sam'
      ? (fit.seeker === 'wide' ? QUIVER_MODS.wide.samCone : QUIVER_MODS.sam.cone)
      : fit?.seeker === 'wide' || fit?.seeker === 'radar'
        ? (fit.seeker === 'wide' ? QUIVER_MODS.wide.cone : t.cone * 1.35)
        : fit?.pod === 'micro'
          ? QUIVER_MODS.micro.cone
          : t.cone;
    const eye = c.player.eye;
    const at = this.v.copy(target.center);
    at.y += target.aimLift ?? 0;
    const angle = angleOff(eye, c.player.forward, at, range, Math.cos(cone));
    if (angle < 0) return;
    const dir = this.w.subVectors(at, eye);
    const dist = dir.length();
    dir.divideScalar(dist);
    // The ground radar needs no line of sight, close enough.
    const seen = fit?.seeker === 'radar' && dist < QUIVER_MODS.radar.range;
    // A painted mark is a line of sight: a wall in the way hides the target, its own hull and invisible containment do not.
    const wall = seen ? null : c.physics.raycast(eye, dir, dist, CG.World | CG.Air);
    if (wall && wall.distance < dist - (target.paintRadius ?? 0.6)) return;
    const k = this.inView.length;
    const slot = this.candidatePool[k] ?? (this.candidatePool[k] = { target, angle });
    slot.target = target;
    slot.angle = angle;
    this.inView.push(slot);
  }

  private fireMissile(
    s: Slot,
    index: number,
    square = false,
    helixCount = 0,
    directTarget: MissileTarget | null = null,
    /** The second, smaller strand a MIRV bus gives a right click: no round, no recoil and no report of its own. */
    strand = false,
  ): void {
    const c = this.ctx;
    const def = s.def;
    const fit = def.quiver;
    const t = TUNING.quiver;
    const m = this.modifiers;
    const tubes = quiverTubes(fit);
    // Tubes empty in order, up to 6 barrels on the Six-tube pod, 0 on the single-tube SAM.
    const barrel = fit?.pod === 'sam'
      ? 0
      : fit?.pod === 'micro'
        ? index % 4
        : m.bottomlessMag
          ? index % tubes
          : clamp(def.magSize - s.ammo.mag, 0, Math.min(5, tubes - 1));
    if (!strand) {
      this.consume(s);
      this.shotFeedback(def, false, 1, barrel);
      this.backblast(fit?.vent === 'kicker');
      if (!square) this.vent(fit, 1);
    }

    const q = quiverRound(this.projQuiver, fit, this.salvoCharge);
    // A helix salvo's missiles never split: they fly the braid to its point, bus or none.
    if (square) {
      q.mirv = 0;
      q.slot = strand ? index + (helixCount >> 1) : index;
      q.salvo = Math.max(1, helixCount);
      // With no helix charge to share the salvo out, each of the bus's strands is a MIRV child's worth.
      if (fit?.mirv && !fit.helix) q.child = true;
    }
    if (square && fit?.helix) {
      q.helix = HELIX_END[fit.helix];
      // Every missile knows the salvo, so whichever ends first can set off the braid for all of it.
      q.salvo = Math.max(1, helixCount);
      q.salvoId = this.helixSalvo;
      q.share = helixShare(fit) * (fit.mirv ? QUIVER_MODS.double.share : 1);
    } else if (!square && q.sam && fit?.helix === 'airburst') {
      // Guided SAM + Air burst arms a flak-style proximity shrapnel burst against aircraft (without overriding ground warheads).
      q.helix = HELIX_END.airburst;
    }

    let launchSpeed: number = t.launchSpeed;
    let accel: number = t.accel;
    let topSpeed: number = t.topSpeed;
    let turnRate: number = t.turnRate;
    let steerDelay: number = t.steerDelay;
    let weaveAmt: number = t.weave;
    let size: number = t.size;
    let blastRadius: number = t.radius;
    let blastDamage: number = t.blastDamage;
    let blastScale: number = t.blastScale;
    let blastShake: number = t.blastShake;
    let life: number | undefined;
    let trail: ProjectileTrail = m.instakillBlast ? 'hellfire' : 'swarm';

    if (q.sam) {
      const S = QUIVER_MODS.sam;
      launchSpeed = S.launchSpeed;
      accel = S.accel;
      topSpeed = S.topSpeed;
      turnRate = S.turnRate;
      steerDelay = S.steerDelay;
      weaveAmt = 0;
      size = S.size;
      blastRadius = S.radius;
      blastDamage = S.blast;
      blastScale = S.scale;
      blastShake = S.shake;
      life = S.life;
      trail = 'missile';
    } else if (q.micro) {
      const M = QUIVER_MODS.micro;
      launchSpeed = M.launchSpeed;
      topSpeed = M.topSpeed;
      turnRate = M.turnRate;
      weaveAmt = M.weave;
      size = M.size;
      blastRadius = M.radius;
      blastDamage = M.blast;
      blastScale = M.scale;
      blastShake = 0.012;
    }

    if (fit?.motor === 'sprint') {
      const SP = QUIVER_MODS.sprint;
      launchSpeed *= SP.launch;
      accel *= SP.accel;
      topSpeed *= SP.top;
      turnRate *= SP.turn;
      weaveAmt *= SP.weave;
    } else if (fit?.motor === 'skim' || fit?.motor === 'ram') {
      const k = QUIVER_MODS[fit.motor].speed;
      accel *= k;
      topSpeed *= k;
    }

    if (q.charge > 0) {
      const OC = QUIVER_MODS.overcharge;
      if (q.warhead === 0) {
        // (A thermobaric, an arc and the rest grow with the charge where they go off: quiverEndings.ts.)
        blastRadius *= lerp(1, OC.radius, q.charge);
        blastDamage *= lerp(1, OC.damage, q.charge);
        blastScale *= lerp(1, OC.scale, q.charge);
      }
      if (q.charge > 0.45) trail = 'hellfire';
    }

    const hell = m.instakillBlast;
    const strands = square && fit?.mirv ? QUIVER_MODS.double.share : 1;
    blastDamage *= strands;
    const damage = (q.micro ? QUIVER_MODS.micro.damage : def.damage) * m.damage * strands;
    const p = this.fillProjectile('rocket', def, launchSpeed, damage, trail);
    if (life !== undefined) p.lifetime = life;

    const fwd = square ? this.helixAim : c.player.forward;
    const right = this.right.crossVectors(fwd, UP).normalize();
    const up = this.w.crossVectors(right, fwd).normalize();
    const sx = barrel % 2 === 0 ? -1 : 1;
    const sy = barrel < 2 ? 1 : -1;
    const dir = this.dir.copy(fwd);

    if (square) {
      const wall = c.physics.raycast(p.origin, fwd, t.range, CG.World);
      const body = c.enemies.raycast(p.origin, fwd, wall?.distance ?? t.range);
      let hitDist = Math.max(0.1, body?.distance ?? wall?.distance ?? t.range);
      const mark = this.helixMark?.alive ? this.helixMark : null;
      const h = this.projHelix;
      const total = Math.max(1, helixCount || tubes);
      // The four-tube block: each missile from its own corner, whatever is left loaded (as before the mods). A pod spaces
      // its salvo evenly round the line.
      h.phase = tubes === 4 && !q.micro ? Math.atan2(sy, sx) : (index / total) * Math.PI * 2 + Math.PI / 4;
      if (fit?.mirv) h.phase += strand ? Math.PI / Math.max(1, total >> 1) : 0;
      h.radius = q.sam ? 0 : (q.micro ? t.helixRadius * 0.72 : t.helixRadius) * (strand ? 0.55 : 1);
      h.pitch = t.helixPitch;
      h.startRadius = q.sam ? 0 : t.square / Math.SQRT2;
      h.convergence = t.helixConvergence;
      // The point: what the crosshair is on, or under a mark's feet when a seeker took one (behind a wall too, with the radar).
      const groundPt = this.v.copy(p.origin).addScaledVector(fwd, hitDist);
      if (mark) groundPt.copy(mark.center);
      else if (wall && !body) groundPt.addScaledVector(wall.normal, 0.35);
      // How high over it this salvo is to be had: an Air burst's height, a Loiter's, or the top of a Top attack's climb.
      const low = fit?.motor === 'skim';
      let over = q.helix === HELIX_END.airburst ? (low ? QUIVER_MODS.skim.burst : QUIVER_MODS.airburst.height)
        : fit?.motor === 'loiter' ? QUIVER_MODS.hover.over : 0;
      if (fit?.motor === 'top') {
        const top = airburstPointOver(c, groundPt, this.airburstAt, QUIVER_MODS.plunge.height);
        dir.subVectors(top, p.origin);
        const climb = dir.length();
        // Only with room over it, and a clear way up there.
        if (top.y - groundPt.y >= QUIVER_MODS.plunge.least && !c.physics.raycast(p.origin, dir.divideScalar(climb), climb, CG.World)) {
          q.plunge = true;
          over = QUIVER_MODS.plunge.height;
        }
      }
      if (over > 0) {
        // Aim above the target point so the braided salvo ends overhead, over cover.
        const airPt = airburstPointOver(c, groundPt, this.airburstAt, over);
        dir.subVectors(airPt, p.origin);
        h.reach = Math.max(1.5, dir.length());
        dir.divideScalar(h.reach);
        right.crossVectors(dir, UP).normalize();
        up.crossVectors(right, dir).normalize();
      } else {
        // A Cordon and a Procession begin a step short of what they were aimed at, not inside it.
        if (q.helix === HELIX_END.ring || q.helix === HELIX_END.line) hitDist = Math.max(1, hitDist - 1.6);
        h.reach = hitDist;
        dir.copy(fwd);
      }
      p.helix = h;
      p.origin.add(helixOffset(this.v, right, up, h, 0));
    } else if (q.sam) {
      // SAM leaves straight out of the single central shoulder tube.
      dir.copy(fwd);
    } else if (this.salvoDumb) {
      // Centred a touch above the crosshair, so the low pair does not go into the floor a few metres out.
      dir.addScaledVector(right, sx * t.fan * 0.5).addScaledVector(up, (sy + 1) * t.fan * 0.4).normalize();
      randomInCone(dir, q.micro ? t.dumbSpread * 0.6 : t.dumbSpread, dir);
    } else {
      // Aimed missiles climb a touch as they leave, so the swarm arcs onto its marks rather than skimming the floor.
      const fanScale = q.micro ? 0.45 : 1;
      dir.addScaledVector(right, sx * t.fan * fanScale).addScaledVector(up, (sy * t.fan * 0.7 + t.fan * 0.6) * fanScale).normalize();
    }

    p.velocity.copy(dir).multiplyScalar(launchSpeed);
    p.target = square || this.salvoDumb ? null : (directTarget ?? this.salvoTargets[index] ?? null);
    p.turnRate = turnRate;
    p.steerDelay = steerDelay;
    p.weave = square ? 0 : weaveAmt;
    if (!square) p.helix = undefined;
    p.accel = accel;
    p.topSpeed = topSpeed;
    p.size = strand ? size * QUIVER_MODS.double.size : size;
    p.laser = q.wire ? QUIVER_WIRE : undefined;
    p.gib = q.warhead !== 3; // Delayed fuse knocks chunks off & ragdolls intact before the big boom.
    p.killStop = q.micro ? 0 : HIT_STOP.heavyKill;
    p.quiver = quiverSpecial(q) ? q : undefined;
    p.explosion = this.fillBlast(
      blastRadius * m.blastRadius, blastDamage * m.damage, hell ? 'hellfire' : 'rocket',
      hell, undefined, TUNING.rocket.playerPush, blastScale, blastShake,
    );
    this.combat.spawnProjectile(p);
  }

  /** Each tube vents out of the back of the block: smoke over the shoulder and a spit of sparks, where anyone behind sees it. */
  private backblast(boosted = false): void {
    backblast(this.ctx, this.ctx.player.eye, this.ctx.player.forward, boosted);
  }

  // -------------------------------------------------------------------------------------------
  // The Judge: hold right click to charge, paint a head a bar, fan the hammer
  // -------------------------------------------------------------------------------------------

  /** True while the fan has the gun (charging, painting, firing): a left click does nothing then. */
  private updateFan(s: Slot, dt: number): boolean {
    const { input, viewmodel } = this.ctx;
    const t = s.def.altFan!;
    this.fanSlot = s;
    const loaded = this.modifiers.bottomlessMag ? t.bars : s.ammo.mag;
    this.fan.update(dt, t, input.pressed('aim'), input.isDown('aim'), loaded, s.cooldown <= 0, this.fanHooks);
    if (this.fanHand > 0) this.fanHand -= dt;
    // The off hand comes up over the hammer at the press and stays there through the last slap.
    viewmodel.setCharge(this.fan.busy || this.fanHand > 0 ? 1 : 0);
    return this.fan.busy;
  }

  /** The head nearest the crosshair inside the fan's cone, with nothing solid between it and the eye. */
  private fanLook(): FanLock['enemy'] | null {
    const t = WEAPONS[this.current].altFan!;
    return this.headNear(t.cone, t.range, null);
  }

  /**
   * The head nearest the crosshair inside `cone` and `range` with nothing solid between it and the eye, but `skip`'s; `avoid`'s
   * only when it is the one head there (the akimbo smart aim: the other gun's lock).
   */
  private headNear(cone: number, range: number, skip: EnemyInstance | null, avoid: EnemyInstance | null = null): EnemyInstance | null {
    const cos = Math.cos(cone);
    const alive = this.ctx.enemies.alive;
    let best: EnemyInstance | null = null;
    let bestAngle = Infinity;
    let avoided = false;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (e === skip) continue;
      const angle = this.headSeen(e, range, cos);
      if (angle < 0) continue;
      if (e === avoid) {
        avoided = true;
        continue;
      }
      if (angle >= bestAngle) continue;
      best = e;
      bestAngle = angle;
    }
    return best ?? (avoided ? avoid : null);
  }

  /** The head nearest the crosshair inside `cone` and `range` with clear line of sight and not yet in `painted`. */
  private headUnpainted(cone: number, range: number, painted: readonly SmartLock[]): EnemyInstance | null {
    const cos = Math.cos(cone);
    const alive = this.ctx.enemies.alive;
    let best: EnemyInstance | null = null;
    let bestAngle = Infinity;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      let seen = false;
      for (let k = 0; k < painted.length; k++) {
        if (painted[k]!.enemy === e) {
          seen = true;
          break;
        }
      }
      if (seen) continue;
      const angle = this.headSeen(e, range, cos);
      if (angle < 0 || angle >= bestAngle) continue;
      best = e;
      bestAngle = angle;
    }
    return best;
  }

  /** His head's angle off the crosshair while he lives, is inside the cone (`cos`) and `range` and in plain sight; else -1. */
  private headSeen(e: EnemyInstance, range: number, cos: number): number {
    if (!e.alive) return -1;
    const c = this.ctx;
    const eye = c.player.eye;
    const head = this.combat.headOf(e, this.v);
    const angle = angleOff(eye, c.player.forward, head, range, cos);
    if (angle < 0) return -1;
    const dir = this.w.subVectors(head, eye);
    const dist = dir.length();
    return c.physics.raycast(eye, dir.divideScalar(dist), dist, CG.World) ? -1 : angle;
  }

  /** A bar charged: a tick, and the tension under the hold, a step higher each bar. */
  private fanBar(n: number): void {
    this.ctx.audio.play('judge_fan_tick', { pitch: 1 + (n - 1) * 0.14 });
    this.setLoop('judge_fan_tension');
    this.loop?.setPitch(1 + (n - 1) * 0.35, 0.08);
  }

  /** Let go: the world slows for the dump, but only for a fan with someone painted. A blind dump runs at normal speed. */
  private fanRelease(): void {
    if (this.fan.marks.length > 0) this.ctx.time.pushScale(FAN_SLOWMO, this.fanSlot!.def.altFan!.slow, 0.05, 0.15);
  }

  /** One slap of the hammer: a round into the lock's head from the eye, or down the crosshair with the gun's own cone. */
  private fanShot(lock: FanLock | null): void {
    const c = this.ctx;
    const s = this.fanSlot!;
    const def = s.def;
    // The tension breaks on the first shot.
    if (this.loopKind === 'judge_fan_tension') this.endContinuous();
    this.fanFired = true;
    this.consume(s);
    const note = this.note;
    const cone = def.spread > 0 ? this.coneOf(def) : 0;
    let random = Math.random;
    note.rays = 1;
    if (lock) {
      note.aimed = true;
      this.combat.headOf(lock.enemy, note.to);
    } else if (cone > 0 && c.coop) {
      note.cone = cone;
      note.seed = (Math.random() * 0xffffffff) >>> 0 || 1;
      random = this.spreadRng.seed(note.seed);
    }
    this.shotFeedback(def, false, FAN_KICK);
    const shot = this.fillShot(def, def.damage * this.shotDamageMult());
    const eye = c.player.eye;
    c.bulletCam?.beginVolley(def, eye);
    if (lock) this.combat.fireAtHead(eye, lock.enemy, shot);
    else {
      const dir = cone > 0 ? randomInSpread(c.player.forward, cone, def.ellipse, this.dir, random) : c.player.forward;
      c.bulletCam?.ray(dir);
      const res = this.combat.fireRay(eye, dir, shot);
      this.emitWorldImpact(eye, dir, def, res, shot.maxDistance);
    }
    c.bulletCam?.endVolley();
  }

  /** The fan is over, fired or let go of: the slow motion and the tension end here, whatever ended it. */
  private fanEnd(): void {
    this.ctx.time.popScale(FAN_SLOWMO);
    if (this.loopKind === 'judge_fan_tension') this.endContinuous();
    if (!this.fanFired) return;
    this.fanFired = false;
    const t = this.fanSlot!.def.altFan!;
    this.fanSlot!.cooldown = t.recover / Math.max(this.modifiers.fireRate, 0.01);
    this.fanHand = t.recover;
  }

  // -------------------------------------------------------------------------------------------
  // Aim down sights
  // -------------------------------------------------------------------------------------------

  /**
   * Right click on a gun with `ads` in its row: toggled, or held with `aimHold`. A gun that uses the button for something
   * else (a scope, the Lance's charge, the Quiver's marks, the cannon's spin, a blade's block) has no `ads` and never reads
   * it here. Runs every frame, dead or holstered too, so the weight always falls back and hands the camera back its view.
   */
  private updateAim(dt: number): void {
    const c = this.ctx;
    // The row as fitted: an optic changes the zoom.
    const def = this.slots[this.current].def;
    const p = c.player;
    const busy = this.holstered || this.occupied > 0 || p.alive === false || this.inputLocked() || this.bayonetUp;
    const moving = p.dashing === true || p.sliding === true;
    // Riot shield (owner Q6): held down at rest, raised while holding right click behind the narrow armoured viewing slit.
    if (def.shield) {
      const wantRaise = !this.aimSuppress && c.input.isDown('aim');
      const shieldBusy = busy || moving || this.reloading || this.drawLeft > 0
        || this.kicker.active || this.bayonet.busy;
      const st = this.riotShield.update(dt, true, wantRaise, shieldBusy);
      this.aimOn = false;
      this.aimT = 0;
      this.aimHeld = st.active;
      this.adsZoom.update(c.time.realDt, false, false, undefined);
      c.camera.setAim?.(1, 1, 1);
      c.viewmodel.setAim?.(st.raise);
      c.viewmodel.setCharge(st.exhausted ? 1 : st.fatigue);
      return;
    }
    if (this.riotShield.fitted) {
      this.riotShield.update(dt, false, false, false);
      c.viewmodel.setCharge(0);
    }
    const aimDef = this.glUp ? this.held.def : def;
    const oicwUp = this.glUp && this.current === 'bodkin';
    // A press while holstered is a call-in's cancel, not ours; a press that detonated MGL stickies suppresses ADS.
    if (aimDef.ads && !busy && !this.aimHold && !this.aimSuppress && c.input.pressed('aim')) this.aimOn = !this.aimOn;
    if (moving) this.aimOn = false;
    const wants = !this.aimSuppress && (this.aimHold ? c.input.isDown('aim') : this.aimOn);
    const blocked = busy || moving || !aimDef.ads || this.reloading || this.drawLeft > 0
      || this.kicker.active || this.bayonet.busy || (!!aimDef.cycleTime && this.held.cooldown > 0);
    const up = wants && !blocked;
    if (this.boltPending === def.id && !def.scope && !up) this.beginDeferredCycle(def);
    if (up || this.aimT === 0) this.aimingLauncher = this.glUp;
    const sight = this.aimingLauncher ? this.launcherSlotOf(this.current).def : def;
    this.aimT = clamp(this.aimT + (up ? dt : -dt) / (sight.ads?.time ?? 0.2));
    const w = this.aim;
    // While the bayonet has the hands a held right button is no aim, so the dash key stays the dash's.
    this.aimHeld = (!!aimDef.ads && wants && !busy && !this.bayonet.busy) || this.zoomed;
    if (oicwUp && up) {
      const oicwT = TUNING.oicw;
      const wall = c.physics.raycast(p.eye, p.forward, oicwT.maxRange, CG.World);
      let hitDist = wall ? wall.distance : Infinity;
      const body = c.enemies.raycast(p.eye, p.forward, Math.min(hitDist, oicwT.maxRange));
      if (body && body.distance < hitDist) hitDist = body.distance;
      this.oicwRange = Number.isFinite(hitDist) ? hitDist : null;
      if (c.input.pressed('dash')) {
        if (this.oicwRange !== null && this.oicwRange >= oicwT.minRange && this.oicwRange <= oicwT.maxRange) {
          const programmed = clamp(this.oicwRange + oicwT.offset, oicwT.minRange, oicwT.maxRange);
          if (this.oicwLocked !== null && Math.abs(this.oicwLocked - programmed) <= oicwT.clearTolerance) {
            this.oicwLocked = null;
            c.audio.play('fire_select', { pitch: 0.72, volume: 0.8 });
            c.hud.callout?.('IMPACT MODE');
          } else {
            this.oicwLocked = Math.round(programmed * 10) / 10;
            c.audio.play('stake_beep', { pitch: 1.65, volume: 0.85 });
            c.hud.callout?.(`AIRBURST ${this.oicwLocked.toFixed(1)}M`);
          }
        } else {
          if (this.oicwLocked !== null) {
            this.oicwLocked = null;
            c.audio.play('fire_select', { pitch: 0.72, volume: 0.8 });
            c.hud.callout?.('IMPACT MODE');
          } else {
            c.audio.play('fire_select', { pitch: 0.72, volume: 0.65 });
          }
        }
      }
    } else {
      this.oicwRange = null;
    }
    this.adsZoom.update(c.time.realDt, up || this.scopeShown, oicwUp ? false : c.input.isDown('dash'), aimDef.breath);
    c.camera.setAim?.(1 - (sight.ads?.zoom ?? 0) * w, lerp(1, this.aimSensitivity, w), this.adsZoom.mag);
    // Akimbo and hip-zoom weapons (the Kiln) have no sights to look down: the view zooms and the gun stays at the hip.
    c.viewmodel.setAim?.(this.akimboOn || sight.ads?.hipZoom ? 0 : w, this.aimingLauncher);
  }

  // -------------------------------------------------------------------------------------------
  // Laser sight
  // -------------------------------------------------------------------------------------------

  /**
   * The Rocket's right click toggles its laser. While it is up, the dot sits where the crosshair points (the first wall or
   * body on the eye line) and every rocket it fired steers for it; it is drawn as a thin red line from the muzzle. The dot is
   * the crosshair's (ui/hud/crosshair.ts), so it holds one size at any range.
   */
  private updateLaser(): void {
    const c = this.ctx;
    if (!WEAPONS[this.current].laser) return;
    const L = ROCKET_LASER;
    if (c.input.pressed('aim')) {
      L.sight = !L.sight;
      c.audio.play('rocket_laser', { pitch: L.sight ? 1.15 : 0.85 });
    }
    if (!L.sight) return;
    const { eye, forward } = c.player;
    let reach: number = TUNING.rocket.laserRange;
    const wall = c.physics.raycast(eye, forward, reach, CG.World);
    if (wall) reach = wall.distance;
    const body = c.enemies.raycast(eye, forward, reach);
    if (body) reach = body.distance;
    // A hair short of the surface, so the dot is not inside it. The thin 400 m beam is drawn by ViewmodelRig's LAM.
    L.at.copy(eye).addScaledVector(forward, Math.max(0, reach - 0.04));
    L.on = true;
  }

  // -------------------------------------------------------------------------------------------
  // Scope & deferred bolt follow-through
  // -------------------------------------------------------------------------------------------

  private shouldHoldBolt(def: WeaponDef): boolean {
    return !!def.cycleTime && (this.zoomed || (!!def.ads && this.aimT > 0.5));
  }

  private beginDeferredCycle(def: WeaponDef): void {
    this.boltPending = null;
    this.cycleAt = 0;
    this.cycleCue = 0;
    this.cycleGun = def.id;
    this.held.cooldown = this.interval(def) / this.ak;
    this.ctx.viewmodel.cycle?.();
    if (this.held.ammo.mag === 0 && this.held.ammo.reserve > 0 && !this.modifiers.bottomlessMag) {
      this.autoReload = Math.max(TUNING.autoReloadDelay, def.cycleTime ?? 0);
    }
  }

  private flushBoltPending(): void {
    if (!this.boltPending) return;
    const slot = this.slots[this.boltPending];
    slot.cooldown = Math.max(slot.cooldown, this.interval(slot.def));
    this.boltPending = null;
  }

  private scopeFovOf(def: WeaponDef): number {
    const power = def.zooms?.[Math.min(this.zoomStep, def.zooms.length - 1)];
    return power ? 2 * Math.atan(1 / power) * 180 / Math.PI : def.scopeFov ?? TUNING.autocannon.scopeFov;
  }

  private stepZoom(powers: readonly number[], step: number): void {
    const next = clamp(this.zoomStep + step, 0, powers.length - 1);
    if (next === this.zoomStep) return;
    this.zoomStep = next;
    this.ctx.audio.play('fire_select', { pitch: 1.3 + next * 0.12, volume: 0.6 });
    this.ctx.camera.setZoom(this.scopeFovOf(this.held.def));
  }

  private updateZoom(): void {
    const c = this.ctx;
    const t = TUNING.autocannon;
    const def = this.held.def;
    if (def.scope && (this.aimHold || c.input.pressed('aim')) && !this.reloading && this.drawLeft <= 0 && !(def.cycleTime && this.held.cooldown > 0)) {
      const zoomed = this.aimHold ? c.input.isDown('aim') : !this.zoomed;
      if (zoomed !== this.zoomed) {
        this.zoomed = zoomed;
        c.audio.play('autocannon_zoom');
        c.camera.setZoom(this.zoomed ? this.scopeFovOf(def) : null);
        if (!zoomed && this.boltPending === def.id) this.beginDeferredCycle(def);
      }
    }
    if (def.scope && !this.zoomed && this.boltPending === def.id) this.beginDeferredCycle(def);
    this.zoom = damp(this.zoom, this.zoomed ? 1 : 0, t.zoomRate, c.time.realDt);
    const shown = this.zoomed && this.zoom > t.scopeShowAt;
    if (shown !== this.scopeShown) {
      this.scopeShown = shown;
      c.viewmodel.setScoped(shown);
    }
  }

  private clearScope(audible: boolean): void {
    this.wallReader.clear();
    this.directorEye.clear();
    if (this.zoomed && audible) this.ctx.audio.play('autocannon_zoom');
    this.zoomed = false;
    this.zoom = 0;
    if (this.scopeShown) this.ctx.viewmodel.setScoped(false);
    this.scopeShown = false;
    this.ctx.camera.setZoom(null);
  }

  // -------------------------------------------------------------------------------------------
  // Kick / Head stomp
  // -------------------------------------------------------------------------------------------

  /** F keeps the same execution / kick priority in either stance. */
  private meleePress(): void {
    if (this.bayonetUp) this.bayonet.cancel();
    // An execution target in focus: tapping F immediately starts the finisher (Doom-style).
    if (this.meleeHold && !this.cooking && this.meleeHold.offer()) {
      // A grounded Elite takes a held key: `updateMeleeHold` starts it, or gives a tap back as a kick.
      if (this.meleeHold.slow?.()) {
        this.meleeHold.press?.();
        this.meleeHeldT = 0;
        return;
      }
      if (this.meleeHold.begin() !== false) return;
    }
    this.startKick();
  }

  /** F held on a grounded Elite, with the capture's ring and the capture's time. */
  private updateMeleeHold(dt: number): void {
    const { input, hud } = this.ctx;
    const hold = this.meleeHold;
    if (!hold || this.cooking || !hold.offer()) {
      this.meleeHeldT = -1;
      return;
    }
    if (!input.isDown('melee')) {
      this.meleeHeldT = -1;
      this.startKick();
      return;
    }
    this.meleeHeldT += dt;
    hud.hold?.(holdFill(this.meleeHeldT));
    if (this.meleeHeldT < CUFF_HOLD) return;
    hold.begin();
    this.meleeHeldT = -1;
  }

  quickMelee(): void {
    this.startKick();
  }

  private toggleBayonet(): void {
    this.bayonet.cancel();
    this.bayonetMode = !this.bayonetMode;
    this.cycleAt = -1;
    this.clearForMelee();
    this.aimOn = false;
    this.aimHeld = false;
    this.aimSuppress = this.ctx.input.isDown('aim');
    this.ctx.audio.play(this.bayonetMode ? 'furrow_bayonet_ready' : 'furrow_draw');
    this.ctx.hud.callout?.(this.bayonetMode ? 'BAYONET' : 'RIFLE');
  }

  private clearForMelee(): void {
    if (this.bayonet.fitted) this.rHeld = -1;
    this.pressBuffer = 0;
    this.flushBoltPending();
    this.kataQueue.length = 0;
    this.stopPaint();
    this.endContinuous();
    this.cancelReload();
    this.clearScope(false);
    this.sword.cancel();
    if (this.chargeLevel > 0 || this.chargeFull) {
      this.chargeLevel = 0;
      this.chargeFull = false;
      this.ctx.viewmodel.setCharge(0);
    }
  }

  private startKick(): void {
    if (this.bayonet.busy) this.bayonet.cancel();
    this.clearForMelee();
    if (this.current === 'sword' && !this.holstered) this.sword.syncIaidoView();
    this.kicker.start();
  }

  // -------------------------------------------------------------------------------------------
  // Grenades
  // -------------------------------------------------------------------------------------------

  private updateGrenade(dt: number): void {
    const { audio, camera, hud, input, player } = this.ctx;
    const t = TUNING.grenade;
    if (!this.cooking) {
      if (input.pressed('grenade')) {
        // A grenade ends a bayonet hold with nothing (bayonet.ts).
        if (this.bayonet.holding) this.bayonet.cancel();
        // Priority 1: snatch & hurl back any live enemy grenade within arm's reach (works even at 0 grenades!).
        const caught = this.combat.throwBackGrenade?.(player.eye, player.forward, player.velocity, this.modifiers.damage);
        if (caught) {
          audio.play('grenade_pin', { pitch: 1.32, volume: 0.75 });
          audio.play('grenade_throw', { pitch: 1.14, volume: 0.95 });
          camera.kick(-0.045, 0, -0.025);
          hud.callout?.(caught.flash ? 'FLASH RETURNED' : 'THROW BACK');
          return;
        }
        if (this.grenades > 0) {
          this.cooking = true;
          this.cookLeft = t.fuse;
          this.cookCue = 0;
          this.grenades--;
          audio.play('grenade_pin');
        }
      }
      return;
    }
    this.cookLeft -= dt;
    this.cookCue += dt;
    if (this.cookCue >= t.cookSound) {
      this.cookCue = 0;
      audio.play('bomber_beep', { volume: 0.5 });
    }
    if (this.cookLeft <= 0) {
      // Held too long. It goes off in the hand, and the blast rules decide what that costs.
      this.cooking = false;
      this.throwGrenade(0.02, 0);
      return;
    }
    if (!input.isDown('grenade')) {
      this.cooking = false;
      this.throwGrenade(this.cookLeft, 1);
    }
  }

  private throwGrenade(fuse: number, strength: number): void {
    const c = this.ctx;
    const t = TUNING.grenade;
    const { player } = c;
    const p = this.projectile;
    // The hand reaches past the capsule, so against a wall it must stop short or the frag starts on the far side.
    const wall = c.physics.raycast(player.eye, player.forward, 0.65, CG.World);
    p.origin.copy(player.eye).addScaledVector(player.forward, wall ? Math.max(wall.distance - 0.15, 0) : 0.5);
    p.origin.y -= 0.15;
    p.velocity.copy(player.forward).multiplyScalar(t.throwSpeed * strength);
    p.velocity.y += t.throwUp * strength;
    p.velocity.addScaledVector(player.velocity, t.inherit);
    clearProjectileSpec(p);
    p.kind = 'grenade';
    p.damage = t.damage;
    p.source = 'grenade';
    p.gravity = t.gravity;
    p.fuse = fuse;
    p.lifetime = fuse + 1;
    p.trail = 'none';
    p.explosion = this.fillBlast(t.radius, t.damage * this.modifiers.damage, 'grenade');
    p.visualFrom = undefined;
    p.sticky = false;
    p.wired = false;
    p.gib = false;
    p.severMult = 1;
    p.force = undefined;
    p.headshotMult = undefined;
    p.killStop = 0;
    p.penetrate = 0;
    p.bodyCost = undefined;
    p.armorPiercing = false;
    p.silent = false;
    unguided(p);
    this.combat.spawnProjectile(p);
    if (strength > 0) c.audio.play('grenade_throw');
  }
}

/**
 * Resets every weapon- and mod-specific field on the shared `Weapons.projectile` spec so a thrown grenade or another
 * weapon's round can never inherit a previous shot's mod flags (e.g. Lance `lanceMod`, Howitzer `cluster`, Quiver).
 */
function clearProjectileSpec(p: ProjectileSpec): void {
  p.explosion = undefined;
  p.gravity = undefined;
  p.lifetime = undefined;
  p.tracer = undefined;
  p.homing = undefined;
  p.fuse = undefined;
  p.wired = undefined;
  p.sticky = undefined;
  p.charge = undefined;
  p.lanceMod = undefined;
  p.noCombo = undefined;
  p.wp = undefined;
  p.thermo = undefined;
  p.tandem = undefined;
  p.bunker = undefined;
  p.tripwire = undefined;
  p.siege = undefined;
  p.cluster = undefined;
  p.airburstDist = undefined;
  p.quiver = undefined;
  p.laser = undefined;
  p.bossDamage = undefined;
  p.kiln = undefined;
  p.bomb = undefined;
  p.napalm = undefined;
  p.chute = undefined;
}

/** Clears what only a guided missile sets, on the one spec every projectile of the player's is filled into. */
function unguided(p: ProjectileSpec): void {
  p.helix = undefined;
  p.target = undefined;
  p.turnRate = undefined;
  p.steerDelay = undefined;
  p.weave = undefined;
  p.accel = undefined;
  p.topSpeed = undefined;
  p.size = undefined;
  p.flak = undefined;
}

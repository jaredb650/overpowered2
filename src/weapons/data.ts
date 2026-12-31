/**
 * Every number that makes a weapon feel like itself. Tune here; the code reads this and nothing else.
 *
 * Shake values are the first game's `addScreenShake` intensities (docs/original/03 section 10), kept in those
 * units because the 60x spread between an SMG shot and a Hellfire rocket is the feel worth protecting.
 * Feel.shake converts them to camera trauma.
 */
import { PILEDRIVER_RELOAD as PD } from './piledriver';
import { THERMOBARIC_SPEED, type AmmoLoad, type ExplosionKind, type Finish, type ImpactSurface, type MuzzleKind, type MuzzlePattern, type SurfaceKind, type TracerKind } from '../core/contracts';
import type { BurstSpec, ChargeKind, SwordMove, WeaponId } from '../core/gameplay';
import type { Ellipse } from '../core/math';
import type { FanSpec } from './fan';
import type { SmartSpec } from './smartaim';
import type { KilnFit } from './kilnMods';
import type { QuiverFit } from './quiverMods';
import { QUIVER_PUSH } from './viewmodels/models/quiverSpec';
import type { LanceFit } from './lanceMods';
import type { RumbleSpec } from './rumble';
import type { SearSpec } from './sprig';
import { RELOAD, SOUND_PEAK, emptyRackCues, pumpCues } from './mattock';
import { AUGER, AUGER_HE, type BraceSpec, type GuardSpec, type HeSpec, type SpallSpec, type SweepSpec } from './auger';
import type { FinsSpec } from './sabot';

/** `paint` is the Quiver's: hold to mark targets, let go to fire the salvo at them. Its numbers are `TUNING.quiver`. */
/** Light: stopped, wears the plate a little. Medium: stopped, breaks the plate. Heavy: wears it hard, and half gets through. */
export type ArmourClass = 'light' | 'medium' | 'heavy';

/**
 * The ammo mods (mods.ts, docs/proposals/weapons-update.md section 12), over any class. `flesh` is the round against ball.
 * AP: a plate lets `plate` of it through and is worn by the whole round, as a heavy round wears one; it goes through one more
 * body (`penetration` m more budget). HP: any plate stops it and is worn by only `wear` of it, so it never wrecks one; it
 * stays in the first body it meets (no penetration). Shields and bosses take both as they take ball.
 */
export const AMMO = {
  ap: { flesh: 0.8, plate: 0.75, penetration: 0.4 },
  hp: { flesh: 1.5, wear: 0.15 },
  // +P: 20% more on every hit, below HP's 50% flesh gain; ball penetration and plate rules, with no specialist bonus.
  plusP: { flesh: 1.2 },
  // Flechettes, the shotguns' AP: `pellets` times the pellets in the same cone, each `flesh` of one, so a blast is 0.875 of
  // buckshot on a bare man. A plate lets `plate` of a dart through and is worn by the whole dart. A dart in flesh bleeds on
  // `bleed` of what it did, drained over about `bleedSeconds` (EnemyManager.updateStatus), and opens its own dripping wound.
  flechette: { pellets: 3.5, flesh: 0.25, plate: 0.9, bleed: 0.25, bleedSeconds: 2.5 },
  // Shredder needles, the Tacker's (mods.ts `tackerNeedle`): `flesh` of a ball round each, `rpm` more rounds a minute, and every
  // needle a dart (core/contracts.ts `isDart`: the flechette's bleed and wounds). No plate bonus: a plate stops them as it
  // stops the gun's ball, and the lighter needle wears it less.
  needle: { flesh: 0.72, rpm: 500, falloff: { from: 30, to: 60, floor: 0.4 } },
  // API, armour-piercing incendiary: AP's round, and one that reaches flesh sets the man alight `ignite` of the time, `burn` s.
  api: { ignite: 0.12, burn: 4 },
  // Dragon's breath: incendiary magnesium shotgun shell; nearly every pellet reaching flesh sets the man alight for `burn` s.
  dragon: { ignite: 0.9, burn: 4.5 },
  // The Sabot's pyrophoric darts: the core burns as it scrapes, so everyone it goes through is alight.
  pyro: { ignite: 1, burn: 6 },
} as const;

export type FireMode = 'auto' | 'semi' | 'charge' | 'spin' | 'stream' | 'melee' | 'paint';
/** What a `select` gun's selector is on (hold R): full auto, bursts, or one round a pull. */
export type FireSelect = 'auto' | 'burst' | 'semi';
export type CasingKind = 'pistol' | 'rifle' | 'shotgun' | 'cannon' | 'necked';

/** Ids come from docs/notes/audio.md. Levels are balanced there, so `volume` is only for gameplay scaling. */
export interface SoundLayer {
  id: string;
  volume?: number;
  pitch?: number;
  pitchJitter?: number;
}

/** A foley sample at a fraction of the reload. */
export type ReloadCue = readonly [at: number, id: string];

/** Separate the slide from the hard stop so contact stays on the animation cue even with a reload speed boost. */
export function quiverFoley(pod: 'box' | 'six'): ReloadCue[] {
  const cues: ReloadCue[] = [[0.06, 'quiver_release']];
  for (const [i, at] of QUIVER_PUSH[pod].entries()) {
    cues.push([at - 0.05, 'quiver_guide'], [at, `quiver_seat_${i % 4 + 1}`]);
  }
  cues.push([0.86, 'quiver_latch']);
  return cues;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  /**
   * The number key. Sits in `weapon<slot>` of the input actions. Weapons that share a slot are one family: pressing the key
   * again steps to the next member, in the order of the rows below. See families.ts.
   */
  slot: number;
  /**
   * The weapon on its key this one is a variant of: it hands over to it first when dry. It is still its own unlock: owning
   * the base never brings it (docs/proposals/weapons-update.md section 3).
   */
  base?: WeaponId;
  /** How the trigger works, and with it which code fires the gun. A second member of a family is whatever its row says here. */
  mode: FireMode;
  /** What leaves the barrel, for a gun that does not fire a hitscan round. Unset is hitscan. */
  round?: 'rocket' | 'shell' | 'stake' | 'grenade';
  magSize: number;
  /**
   * No magazine to count: a shot spends nothing, so the gun never reloads, never runs dry, and the HUD shows no count
   * (no gun has it now; the satchel pack did). The Blood Thirst perk's `modifiers.bottomlessMag` does the same to every gun for a while.
   */
  bottomless?: boolean;
  /** Rounds in reserve at the start of a run or when unlocked. */
  reserve: number;
  maxReserve: number;
  reloadTime: number;
  drawTime: number;
  /** Seconds between shots. On a `paint` gun, between the missiles of a salvo. */
  interval: number;
  damage: number;
  pellets: number;
  /** Half-angle of the cone, radians. */
  spread: number;
  /**
   * The cone stretched into an ellipse (core/math.ts `randomInSpread`): `x` times the half-angle across, `y` times up and down,
   * about the aim's level right and up. Left out, the cone is round. The Mattock's duckbill choke (mods.ts `MATTOCK_DUCKBILL`).
   */
  ellipse?: Ellipse;
  /** Multiplier on limb damage. */
  severMult: number;
  /** Can its rounds take a limb off? False wears no limb at all, whatever `severMult` says. The Always Sever perk overrides it. */
  canSever: boolean;
  /**
   * Penetration budget in meters of concrete, 0 for a round that stops at the first thing it meets. Walls cost their
   * thickness times PENETRATION.surface, bodies cost `bodyCost`. Hitscan rounds only: a projectile sets its own on the spec.
   */
  penetration: number;
  /** Budget one body costs this round. Unset takes PENETRATION.body. */
  bodyCost?: number;
  /** Goes through armour plates as if they were not there. */
  armorPiercing?: boolean;
  /**
   * How a plate or helmet takes this gun's round (enemies/damage.ts). Unset: light under HEAVY_ROUND damage, heavy at or
   * over it. Medium is a rifle-class round: the plate stops it but is wrecked doing so. Pellets are counted per blast.
   */
  armour?: ArmourClass;
  /** An ammo mod is loaded (mods.ts): AP/HP override `armour`; +P keeps ball rules. See AMMO. Unset is ball. */
  load?: AmmoLoad;
  /** Damage holds to `from` meters, then falls in a line to `floor` of itself at `to`. Unset: full damage at any range. */
  falloff?: { readonly from: number; readonly to: number; readonly floor: number };
  /** After a headshot the round jumps to this many more heads, as the Judge's does. */
  headHops?: number;
  /** Right click raises the scope, as on the autocannon. */
  scope?: boolean;
  scopeFov?: number;
  /** Right click toggles a laser sight, and its rockets in flight steer for the crosshair while it is on. See laser.ts. */
  laser?: boolean;
  /**
   * Aim down sights on right click, for a gun whose right button does nothing else. `zoom` is the share the view narrows by,
   * `time` the seconds the gun takes to come up to the eye. What ADS does to spread, recoil and speed is `TUNING.ads`.
   */
  ads?: { readonly zoom: number; readonly time: number; readonly hipZoom?: true };
  /** The held-breath zoom's hold and cooldown, seconds, where they differ from ADS_ZOOM's (adsZoom.ts): the SMG's stock. */
  breath?: { readonly hold: number; readonly cooldown: number };
  /**
   * A pull of the trigger fires `rounds` at the row's `interval`, then waits `recover` before the next pull: the Autoraffica's
   * burst. Letting go does not cut it short.
   */
  pullBurst?: { readonly rounds: number; readonly recover: number };
  /** Hold R (`hold` s) to switch the smart aim on or off; a shorter press reloads. The Autoraffica's. See smartaim.ts. */
  smart?: SmartSpec;
  /** Hold right click to charge rounds and paint heads, let go to fan them off: the Judge's. See fan.ts. Instead of ADS. */
  altFan?: FanSpec;
  /**
   * Two of it, one a hand (the akimbo mod, weapons/mods.ts): a left click fires them in turn, so twice the rate, from two magazines
   * at twice the reload. Right click is a zoom with no sights; it takes the Judge's fan away. The Autoraffica's smart aim locks a head a gun.
   */
  akimbo?: boolean;
  /**
   * Right click fires every loaded barrel at once, the Deuce's: their pellets together, and for two `kick` times the recoil and
   * shake, the shot heard a second time `echo` s later at `echoPitch`, and the player shoved back at `push` m/s (`ground` of it
   * along the floor when standing). Each barrel past the second adds `kick` - 1 again, another echo and another push: the quad
   * barrels (mods.ts). Instead of ADS.
   */
  altBoth?: { readonly kick: number; readonly push: number; readonly ground: number; readonly echo: number; readonly echoPitch: number };
  /**
   * Right click loads the other ammo, and back: the Stakegun's exploding bolts (TUNING.stake.bomb), the Piledriver's
   * Raufoss rounds (TUNING.raufoss). It never fires. `label` is what the HUD calls it while it is loaded. Instead of ADS, unless
   * `hold` is set: then R held that long switches it, as a `select` gun's selector, a tap still reloads, and right click aims.
   */
  altAmmo?: { readonly label: string; readonly hold?: number };
  /** Every round is a Raufoss round, with no switch: the Sabot with its shop mod (mods.ts). */
  raufoss?: boolean;
  /** Every shell is a flak shell: a proximity fuze and an air burst of shrapnel (flak.ts). The autocannon with its shop mod. */
  flak?: boolean;
  /**
   * Hold R for `hold` seconds to step the selector through `modes`, the first the default: full auto, bursts of `burst.rounds`
   * at the row's `interval` then `burst.recover` before the next, or one round a pull. A shorter press is a reload, on its
   * release. With `launcher` fitted, the hold raises or lowers the launcher instead and the rifle is full auto. The Gimlet's
   * and the Harrow's.
   */
  select?: {
    readonly hold: number; readonly modes: readonly FireSelect[]; readonly burst?: { readonly rounds: number; readonly recover: number };
  };
  /**
   * AN-94-style hyperburst opener (the Shear's): fires `rounds` at `interval` with zero `climb` on each trigger pull
   * before seamlessly continuing into normal `interval` auto with `climb` (in `'auto'` mode), or stopping for `recover`
   * (in `'burst'` mode). Releasing the trigger for `reset` seconds re-arms the hyperburst.
   */
  hyperBurst?: {
    readonly rounds: number; readonly interval: number; readonly reset: number; readonly recover: number;
  };
  /**
   * Electronic multi-rate fire selector (hold R to cycle): steps through RPM settings, up to a hyper-volley mode
   * that dumps up to `volley` stacked rounds instantaneously in a single trigger pull (Metal Storm).
   */
  rateSelect?: {
    readonly hold: number;
    readonly modes: readonly {
      readonly label: string;
      readonly rpm: number;
      /** Instantaneous stacked hyper-volley count per pull. */
      readonly volley?: number;
      /** Cap on simultaneous projectile entities spawned in one hyper-volley burst (e.g. 40mm grenades). */
      readonly maxProjectiles?: number;
      /** Extra spread cone (radians) for high-RPM streams or hyper-volley fans. */
      readonly spread?: number;
      /** Optional roar sound id played on a hyper-volley pull. */
      readonly sound?: string;
    }[];
  };
  /** Optional grenade ballistics override when `round === 'grenade'` (e.g. 40mm FireStorm). */
  grenade?: {
    readonly speed: number; readonly gravity: number; readonly life: number; readonly radius: number; readonly blast: number;
  };
  /** Optional per-gun rocket ballistics override (Rocket longer tube: 56 m/s, proportional laserTurn). */
  rocket?: { readonly speed: number; readonly laserTurn: number };
  /** Optional per-gun shell ballistics override (Autocannon longer barrel: 280 m/s, 1150 boss damage). */
  shell?: { readonly speed: number; readonly bossDamage?: number };
  /** Optional damage override on bosses and vehicles (e.g. Bodkin tungsten darts). */
  bossDamage?: number;
  /**
   * A gun rechambered by a calibre conversion (the Harrow's, mods.ts `HARROW_9MM`, `HARROW_556`): its round wounds, breaks and
   * sounds as that calibre's gun, not as the gun it left the factory as.
   */
  chamber?: '9mm' | '556';
  /** Rechambered to 12 mm or more, so its rounds break walls like a .50's (world/destructionMaterials.ts). */
  bigBore?: boolean;
  /** White phosphorus rockets fitted: every rocket is a WP cloud round while it is (`rocketWp`). */
  wp?: boolean;
  /** Thermobaric rockets fitted: every rocket is one while it is (TUNING.rocketThermo, EXPLOSIONS.thermoRocket). */
  thermo?: boolean;
  /** Tandem warhead fitted: every rocket is one while it is (precursor strips shields & armour before main charge). */
  tandem?: boolean;
  /** Bunker buster warhead fitted: every rocket breaches one wall and bursts, smaller, on the far side. */
  bunker?: boolean;
  /** The satchel's charge mod: what the pack is while it is fitted (charges.ts). Unset: the plain satchel. */
  charge?: ChargeKind;
  /** Tripwire rockets fitted: every rocket sticks where it lands and arms a laser-beam tripwire. */
  tripwire?: boolean;
  /** Airburst fuze fitted (hold fire to dial range on HUD, release to fire overhead airburst). */
  airburstFuze?: boolean;
  /** Siege cradle fitted: every shot is one oversize rocket, whatever its warhead (`rocketSiege`, TUNING.rocketSiege). */
  siege?: boolean;
  /** Rounds of the gun's plain ammo one round of this row is made of. Ammo is counted in this row's rounds, and fitting converts it. */
  ammoUnit?: number;
  /** Twin-tube rack fitted (2 rockets loaded, rapid alternating barrels, longer reload). */
  twinTube?: boolean;
  /** Recoilless booster fitted (backblast throws player backwards with zero self-damage). */
  booster?: boolean;
  /** Howitzer cluster shell fitted (hold R toggles standoff bomblet carpet). */
  cluster?: boolean;
  /** The Quiver's fitted parts: warhead, pod, bus, seeker, motor, trigger, helix charge (quiverMods.ts). Unset is the plain launcher. */
  quiver?: QuiverFit;
  /** The Lance's fitted mods (lanceMods.ts): scope, capacitor, prism, storage, rapid cycler, and ball payload. */
  lance?: LanceFit;
  /** Riot shield fitted on a pistol (blocks frontal fire, replaces ADS with bash, excludes akimbo). */
  shield?: boolean;
  /** The Bellows: no rounds, a shockwave on the trigger and a draw that carries a body on right click (`BELLOWS`, weapons/bellows.ts). */
  bellows?: boolean;
  /** Harpoon cannon (Gaff: multi-body skewer, wall pin, reel-in grapple rope). */
  harpoon?: boolean;
  /** The Kiln's fitted parts: nozzle, fuel, backpack tank (kilnMods.ts). Unset is the gun as issued. */
  kiln?: KilnFit;
  /** An under-barrel launcher is fitted (the Gimlet's mod): hold R raises it, and then it fires `LAUNCHER`'s round. */
  launcher?: boolean;
  /** Hit-stop on a kill, seconds. */
  killStop?: number;
  /**
   * Real climb: radians each shot moves the aim itself, up and at random to either side, for the player to pull back down.
   * Unlike `kick`, it does not spring back. `?climb=0` takes it out.
   */
  climb?: { readonly pitch: number; readonly yaw: number };
  /**
   * A held trigger that shakes harder the longer it is held: each round's shake, kick and FOV punch grow with a level that the
   * rounds build and time lets fall (src/weapons/rumble.ts). A faster rate settles higher. Unset: every round feels the same.
   */
  rumble?: RumbleSpec;
  /**
   * The SPRIG's Auto Sear (mods.ts `sprigSear`, src/weapons/sprig.ts): full auto's rate, feel, climb, rumble, flash, sound and
   * the cone. Only that mod sets it; the row itself stays the semi gun, so semi with the sear is the gun as issued.
   */
  sear?: SearSpec;
  /**
   * Each round goes off where it lands: a flash, a crack and fragments inside `radius`. Not an explosion, and nothing like
   * the autocannon's: see src/weapons/burst.ts. `?burst=0` takes it out.
   */
  burst?: BurstSpec;
  /** Chance that a kill by one of its rounds bursts the body, 0 to 1. Unset, a kill leaves a body as any bullet's does. */
  gib?: number;
  /**
   * Ground speed while it fires, as a share of run speed: a gun too heavy to run with. Unset does not slow the player.
   * How it comes on and what it leaves alone is src/weapons/handling.ts. `?slow=0` takes it out.
   */
  slow?: number;
  /** Ground speed multiplier whenever this gun is in hand (e.g. Trommel's ammo backpack), stacked on spin/firing/ADS caps. */
  carrySpeed?: number;
  /** Feeds straight from the reserve pool with no magazine and no reloading (the Kiln's backpack tank, the Trommel's ammo backpack). */
  packFed?: boolean;
  /** Every this many rounds is a burning tracer (`trommelTracer`), over whatever the round would have drawn: the Trommel's tracer belt. */
  tracerEvery?: number;
  /** Share of its muzzle flash that is drawn while aimed: a gun whose muzzles lie right under its sight picture. Unset: all of it. */
  aimFlash?: number;
  /** Two barrel clusters on one gun, firing in turn (the Trommel's twin): the round's barrel is 0 or 1, and socket `muzzle1` is the second's. */
  twinCluster?: boolean;
  /** Per-gun barrel spin-up / spin-down times and drive-motor pitch multiplier (overrides `TUNING.buzzsaw` for a modded rotary). */
  spin?: { readonly spinUp?: number; readonly spinDown?: number; readonly pitch?: number };
  /** Multiplies impact effects and decals on the world. */
  impactScale?: number;
  /** Push on ragdolls and severed parts, in newton-seconds per hit. 0 takes the default for bullets. A body is about 85 kg. */
  force: number;
  /** Extra rotational twist & high-velocity ragdoll fling multiplier (Hyper Mag Rebarrel). */
  ragdollTorque?: number;
  /**
   * The distance fling (the Mattock's, weapons/mattock.ts FLING): each pellet's push and spin go by how far it flew, full up
   * close and none at range, the spin once a body a pull and only on a body enough pellets reach. `ragdollTorque` is unused.
   */
  fling?: boolean;
  /**
   * The most one pull puts into one body, for a distance-fling gun (weapons/mattock.ts `pullCapOf`): left out, `PULL_CAP`
   * (the wall's 520); the Pound of Flesh choke lifts it (mods.ts `MATTOCK_POUND`), a boss still capped at `BOSS_PULL_CAP`.
   */
  pullCap?: number;
  /** Bodies the round passes through at full damage before the next stops it (ShotSpec `pierce`). Never a wall. */
  pierce?: number;
  /** Share of its damage the round keeps past each body it pierces (ShotSpec `pierceKeep`). */
  pierceKeep?: number;
  /** The round's own world impact where the world stops it, in place of the ordinary one (fx/recipes/slugImpact.ts, augerImpact.ts). */
  impactFx?: 'slug' | 'auger';
  /** A cone of fragments out of every body and wall the round leaves (the AUGER's, weapons/auger.ts `SpallSpec`). */
  spall?: SpallSpec;
  /**
   * The bipod's brace (the AUGER's `augerBipod`, weapons/auger.ts `BraceSpec`): standing still `settle` s braces the gun, and
   * braced it fires at `interval` with its kick, shake and FOV punch scaled and no shove. Moving unbraces it at once.
   */
  brace?: BraceSpec;
  /** The charge in the round and what sets it off (the AUGER's shells). */
  he?: HeSpec;
  /** Times the round's shove on its shooter (the AUGER's cut-down barrel). */
  shove?: number;
  /** A brake whose side blast puts men near the muzzle on the floor (`augerBrake`). */
  sweep?: SweepSpec;
  /** A plate on the gun that takes most of what comes from the front while it is in hand (`augerShield`). */
  guard?: GuardSpec;
  /** Its glass lights whoever the next shell's blast would take (`augerDirector`). */
  director?: boolean;
  /** The dart steers for the next man out of the back of the last (the Sabot's `sabotFins`, weapons/sabot.ts). */
  fins?: FinsSpec;
  /** A semi gun that fires again when the trigger is let go, this many seconds after the pull's round at the soonest (`sabotBinary`). */
  release?: number;
  /** Its scope lights the men a round would reach through cover (`sabotReader`, weapons/sabotFire.ts `WallReader`). */
  reader?: boolean;
  /** The powers its scope steps through on the wheel, the one it comes up at first (`sabotLong`). */
  zooms?: readonly number[];
  /** The Mattock's slug rules (weapons/mattock.ts `SLUG`): the pressure wave, the bowling, the push back. */
  slug?: boolean;
  /**
   * The momentum bleed (the Mattock's, weapons/mattock.ts BLEED): the shot never shoves the player; it holds forward speed down a
   * moment on the ground and takes some of the speed along the aim in the air, and what it took goes into the fling.
   */
  bleed?: boolean;
  headshotMult: number;
  muzzle: MuzzleKind;
  muzzlePattern?: MuzzlePattern;
  tracer: TracerKind;
  casing: CasingKind | null;
  sounds: readonly SoundLayer[];
  /** A spun gun's barrage and drive loops are heard at this pitch, under what its rate sets: the Trommel's 12 mm rechamber. */
  loopPitch?: number;
  reloadFoley: readonly ReloadCue[];
  /** Reload with rounds remaining. Most guns skip the bolt or slide. The Flail gathers the old belt at full duration. */
  tacticalReload?: {
    readonly scale: number;
    readonly foley: readonly ReloadCue[];
  };
  /** Shell-by-shell tubular magazine reload timings (shotgun / billhook): inserts only the missing shells. */
  shellReload?: {
    readonly start: number;
    readonly perShell: number;
    readonly end: number;
    readonly emptyRack: number;
    /** Minimum recovery delay (seconds) when fire interrupts a shell-by-shell reload mid-load. */
    readonly interrupt?: number;
    readonly shellSound?: string;
    /** Seconds the shell sound starts before the shell seats (at 0.72 of its step), for a sound whose peak is not its start. */
    readonly shellLead?: number;
    readonly rackCues: readonly ReloadCue[];
    /**
     * With the magazine empty and a full magazine in reserve, skip the shells and run the row's own timed reload
     * (`reloadTime`, `reloadFoley`): the Furrow's five-round strip. Weapons.startReload reads it.
     */
    readonly clipWhenEmpty?: boolean;
    /** Sounds over the opening `start` (fractions of it): the action opened. */
    readonly startCues?: readonly ReloadCue[];
    /** Sounds over the closing `end` (fractions of it), played only when the reload did not begin empty. */
    readonly endCues?: readonly ReloadCue[];
    /** Sounds over the `interrupt` delay (fractions of it) when fire cuts a reload short that did not begin empty. */
    readonly interruptCues?: readonly ReloadCue[];
  };
  /**
   * The working of the gun, heard under its report (and still there through a suppressor): `cycle` starts with the shot, once for a
   * hyperburst (on its last round), and was made for `interval` seconds a round: a faster fit plays it a little faster. `settle` is
   * the parts coming to rest, `after` seconds past the last round when no other has followed. The Shear's.
   */
  action?: { readonly cycle: string; readonly interval: number; readonly settle: string; readonly after: number };
  /** Sounds after each shot, at seconds after it, for a gun that is cycled by hand between shots. */
  cycleFoley?: readonly ReloadCue[];
  cycleTime?: number;
  cycleEject?: number;
  /** Under the shot that empties the magazine, `delay` s after it: the action caught open. */
  lastSound?: { readonly id: string; readonly delay: number };
  drawSound: string;
  /** Viewmodel recoil strength passed to viewmodel.fire. */
  recoil: number;
  /** Camera kick in radians. Springs back, so aim stays true. */
  kick: number;
  /** First-game shake intensity. */
  shake: number;
  fovPunch: number;
}

/** Same number as HIT_STOP.heavyKill, which is declared after the table that needs it. */
const HEAVY_KILL_STOP = 0.05;

/**
 * The Deuce's break-open reload in seconds: open and the empties thrown by `open`, a hand to the belt and back every `insert`
 * (a shell, or two on the speed loader), and `close` from the last one home to the end. viewmodels/models/deuce.ts times its
 * clip by these.
 */
export const BREAK = { lever: 0.075, open: 0.39, insert: 0.24, close: 0.63 } as const;

/** The unboosted duration and normalized cues for the shells the shooter can load. */
export function shellReloadPlan(sr: NonNullable<WeaponDef['shellReload']>, shells: number, fromEmpty: boolean) {
  const rackBase = sr.start + shells * sr.perShell;
  const duration = rackBase + (fromEmpty ? sr.emptyRack : sr.end);
  const startFrac = sr.start / duration;
  const stepFrac = sr.perShell / duration;
  const shellSound = sr.shellSound ?? 'reload_shell_in';
  const cues: ReloadCue[] = [];
  // A shell's sound starts early so its loudest moment lands when the shell seats.
  const lead = (sr.shellLead ?? 0) / duration;
  if (sr.startCues) for (const [frac, sound] of sr.startCues) cues.push([(sr.start * frac) / duration, sound]);
  for (let i = 0; i < shells; i++) cues.push([Math.max(0, startFrac + (i + 0.72) * stepFrac - lead), shellSound]);
  if (fromEmpty) {
    for (const [frac, sound] of sr.rackCues) cues.push([(rackBase + sr.emptyRack * frac) / duration, sound]);
  } else if (sr.endCues) {
    for (const [frac, sound] of sr.endCues) cues.push([(rackBase + sr.end * frac) / duration, sound]);
  }
  return { duration, startFrac, stepFrac, shellSound, cues };
}

/** The reload of a break-open gun loaded in `inserts` goes: 1.5 s for the plain Deuce's two shells. */
export function breakLoad(inserts: number): Pick<WeaponDef, 'reloadTime' | 'reloadFoley'> {
  const t = BREAK.open + BREAK.insert * inserts + BREAK.close;
  const cues: ReloadCue[] = [[BREAK.lever / t, 'deuce_open']];
  for (let i = 1; i <= inserts; i++) cues.push([(BREAK.open + BREAK.insert * i) / t, 'deuce_shell_in']);
  cues.push([(t - 0.3) / t, 'deuce_close']);
  return { reloadTime: t, reloadFoley: cues };
}

// The charging samples take 129 and 121 ms to hit the rear and front stops at 0.842 and 0.897 in flailMotion.ts.
function flailReload(partial: boolean): ReloadCue[] {
  const cues: ReloadCue[] = [[0.054, 'flail_cover_open']];
  if (partial) cues.push([0.122, 'flail_belt_out']);
  cues.push(
    [0.165, 'flail_box_out'], [0.335, 'flail_box_lift'], [0.478, 'flail_box_in'],
    [0.522, 'flail_belt_in'], [0.679, 'flail_cover_close'],
    [0.798, 'flail_charge_back'], [0.856, 'flail_charge_forward'],
  );
  return cues;
}

// Lead each contact by the measured transient in its recording.
function piledriverReload(partial: boolean): ReloadCue[] {
  const cues: ReloadCue[] = [[PD.latch - 0.026 / PD.seconds, 'piledriver_cover_open']];
  if (partial) cues.push([0.116, 'piledriver_belt_out']);
  cues.push(
    [PD.detach - 0.04 / PD.seconds, 'piledriver_box_out'], [0.334, 'piledriver_box_lift'],
    [PD.seat - 0.03 / PD.seconds, 'piledriver_box_in'], [PD.lay - 0.215 / PD.seconds, 'piledriver_belt_in'],
    [PD.slam - 0.04 / PD.seconds, 'piledriver_cover_close'],
    [PD.rear - 0.13 / PD.seconds, 'piledriver_charge_back'], [PD.home - 0.12 / PD.seconds, 'piledriver_charge_forward'],
  );
  return cues;
}

const MAG_RELOAD: readonly ReloadCue[] = [[0.05, 'reload_mag_out'], [0.55, 'reload_mag_in'], [0.82, 'reload_bolt']];

const BASE = {
  pellets: 1, spread: 0, severMult: 1, canSever: true, penetration: 0, force: 0, headshotMult: 2, casing: null, fovPunch: 0,
  reloadFoley: MAG_RELOAD, drawSound: 'weapon_draw',
} as const;

/**
 * `?slot4=old` puts the explosive autocannon first on key 4, with the Sabot beside it. Neither is issued at spawn.
 * `?families=0` implies it: key 4 is the explosive autocannon alone, still bought or found in a cache.
 */
export const SLOT4_OLD = typeof location !== 'undefined' && (() => {
  const q = new URLSearchParams(location.search);
  return q.get('slot4') === 'old' || q.get('families') === '0';
})();

/**
 * `?lance=old` puts the Lance back as it was: one charge with a fizzle on a tap, four cells, 420 damage, no plasma ball and
 * no bursts. The code that fires it is src/weapons/lance.ts when this is off, and `Weapons.updateCharge` when it is on.
 */
export const LANCE_OLD = typeof location !== 'undefined' && new URLSearchParams(location.search).get('lance') === 'old';

/**
 * `?slot8=old` puts key 8 back as it was: the BUZZSAW by name and by its numbers (50 light rounds a second, no bursts, the
 * old spin and slowdown), in its old model, and no PILEDRIVER beside it. The sounds stay the new ones.
 */
export const SLOT8_OLD = typeof location !== 'undefined' && new URLSearchParams(location.search).get('slot8') === 'old';

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  smg: {
    ...BASE, id: 'smg', name: 'SMG', slot: 1, mode: 'auto',
    magSize: 30, reserve: 360, maxReserve: 720, reloadTime: 1.0, drawTime: 0.16,
    // 800 rounds a minute.
    interval: 0.075, damage: 25,
    // A short barrel: past this it is the Harrow's work. `?reach=0` takes range out of every gun.
    falloff: { from: 35, to: 80, floor: 0.5 },
    muzzle: 'smg', tracer: 'bullet', casing: 'pistol',
    sounds: [{ id: 'smg_shot', pitchJitter: 0.03 }],
    reloadFoley: [[0.02, 'smg_reload']],
    tacticalReload: { scale: 0.78, foley: [[0.06, 'reload_mag_out'], [0.62, 'reload_mag_in']] },
    recoil: 1, kick: 0.0016, shake: 0.004,
    ads: { zoom: 0.35, time: 0.16 },
  },
  // The carbine between them: the SMG's rate and magazine with a heavier round, short of the Harrow's 60, that keeps most of
  // itself out to the far side of the Outpost (`falloff` 60 to 140 m, to 0.75 of itself where the SMG halves past 35). It comes
  // with an ACOG and a suppressor fitted (mods.ts `ISSUED`). Hold R for bursts of three, or, with the launcher fitted, the launcher.
  gimlet: {
    ...BASE, id: 'gimlet', name: 'GIMLET', slot: 1, base: 'smg', mode: 'auto',
    // A reload 15% quicker than its first 1.2 s (owner, 2026-11-16); the clip and its foley are fractions of it, so they keep up.
    magSize: 30, reserve: 210, maxReserve: 420, reloadTime: 1.02, drawTime: 0.2,
    // 800 rounds a minute, the SMG's.
    interval: 0.075, damage: 40, severMult: 1.4, force: 17,
    falloff: { from: 60, to: 140, floor: 0.75 },
    muzzle: 'rifle', tracer: 'carbine', casing: 'rifle',
    sounds: [{ id: 'gimlet_shot', pitchJitter: 0.03 }],
    reloadFoley: [[0.05, 'gimlet_mag_out'], [0.5, 'gimlet_mag_in'], [0.76, 'gimlet_bolt_release']],
    tacticalReload: { scale: 0.78, foley: [[0.06, 'gimlet_mag_out'], [0.62, 'gimlet_mag_in']] },
    recoil: 0.9, kick: 0.0034, shake: 0.007, fovPunch: 0.3, impactScale: 1.1,
    // A climb the SMG does not have: a held magazine walks up about 4 degrees, a burst a third of one.
    climb: { pitch: 0.0022, yaw: 0.0012 },
    ads: { zoom: 0.35, time: 0.2 },
    select: { hold: 0.3, modes: ['auto', 'burst', 'semi'], burst: { rounds: 3, recover: 0.22 } },
  },
  // The SMG's big brother: 600 rounds a minute to its 800, 60 damage, and all of it at any range. It goes through one body, or a
  // sheet of cover, and takes limbs.
  harrow: {
    ...BASE, id: 'harrow', name: 'HARROW', slot: 1, base: 'smg', mode: 'auto',
    magSize: 24, reserve: 144, maxReserve: 288, reloadTime: 1.35, drawTime: 0.22,
    interval: 0.1, damage: 60, severMult: 1.8, canSever: true, force: 20, headshotMult: 2, armour: 'medium',
    penetration: 0.5,
    muzzle: 'carbine', tracer: 'carbine', casing: 'rifle',
    sounds: [{ id: 'harrow2_shot', pitchJitter: 0.03 }],
    // Each cue puts the sound's loudest part on its motion in the clip (viewmodels/models/harrow.ts): from empty (1.35 s) the
    // handle hits the back at 0.14 and the notch at 0.18, the mag starts out at 0.25 and seats at 0.638, the slap lands at 0.818.
    reloadFoley: [[0.066, 'harrow2_bolt_open'], [0.136, 'harrow2_bolt_lock'], [0.224, 'harrow2_mag_out'], [0.586, 'harrow2_mag_in'], [0.774, 'harrow2_bolt_slap']],
    // Tactical (1.053 s): the mag starts out at 0.08 and seats at 0.595.
    tacticalReload: { scale: 0.78, foley: [[0.047, 'harrow2_mag_out'], [0.529, 'harrow2_mag_in']] },
    recoil: 1, kick: 0.0058, shake: 0.01, fovPunch: 0.5, impactScale: 1.25,
    ads: { zoom: 0.4, time: 0.2 },
    // Hold R: full auto or one round a pull.
    select: { hold: 0.3, modes: ['auto', 'semi'] },
  },
  // The AN-94-inspired hyperburst assault rifle, after the Harrow on key 1: every pull opens with two 1,800 RPM rounds
  // at zero climb before settling into 600 RPM auto (or pure 2-round hyperburst / semi via Hold R). Round 1 breaks a plate
  // and round 2 lands 33 ms later on the exact same pixel.
  shear: {
    ...BASE, id: 'shear', name: 'SHEAR', slot: 1, base: 'smg', mode: 'auto',
    magSize: 30, reserve: 180, maxReserve: 360, reloadTime: 1.15, drawTime: 0.2,
    interval: 0.1, damage: 44, severMult: 1.5, canSever: true, force: 18, headshotMult: 2, armour: 'medium',
    penetration: 0.25,
    falloff: { from: 75, to: 160, floor: 0.8 },
    muzzle: 'rifle', muzzlePattern: 'brake', tracer: 'carbine', casing: 'rifle',
    sounds: [{ id: 'shear_shot', pitchJitter: 0.03 }],
    action: { cycle: 'shear_action', interval: 0.1, settle: 'shear_settle', after: 0.13 },
    reloadFoley: [[0.05, 'harrow_mag_out'], [0.5, 'harrow_mag_in'], [0.76, 'harrow_rack_bolt']],
    tacticalReload: { scale: 0.78, foley: [[0.06, 'harrow_mag_out'], [0.62, 'harrow_mag_in']] },
    recoil: 0.85, kick: 0.003, shake: 0.007, fovPunch: 0.28, impactScale: 1.15,
    climb: { pitch: 0.002, yaw: 0.001 },
    ads: { zoom: 0.36, time: 0.2 },
    select: { hold: 0.3, modes: ['auto', 'burst', 'semi'], burst: { rounds: 2, recover: 0.16 } },
    hyperBurst: { rounds: 2, interval: 1 / 30, reset: 0.14, recover: 0.16 },
  },
  // The flechette rifle (Steyr ACR inspired), after the Shear on key 1: three-round 1200 RPM bursts or semi-auto (hold R),
  // steel darts that pass straight through plates, riot shields and four men in a line, bleed in flesh, and never lose damage at range.
  bodkin: {
    ...BASE, id: 'bodkin', name: 'BODKIN', slot: 1, base: 'smg', mode: 'auto',
    magSize: 24, reserve: 144, maxReserve: 288, reloadTime: 1.2, drawTime: 0.2,
    interval: 0.05, damage: 38, severMult: 0, canSever: false, force: 15, headshotMult: 2,
    penetration: 1.6, bodyCost: 0.35, armorPiercing: true, load: 'flechette',
    muzzle: 'carbine', tracer: 'flechette', casing: 'rifle',
    sounds: [{ id: 'bodkin_dart_shot', pitchJitter: 0.03 }],
    tacticalReload: { scale: 0.78, foley: [[0.06, 'reload_mag_out'], [0.62, 'reload_mag_in']] },
    recoil: 0.55, kick: 0.0022, shake: 0.0045, fovPunch: 0.15, impactScale: 0.5,
    ads: { zoom: 0.45, time: 0.18 },
    select: { hold: 0.3, modes: ['burst', 'semi'], burst: { rounds: 3, recover: 0.25 } },
  },
  // The light machine gun, last on key 1: the SMG's 800 a minute with a round between the SMG's and the Harrow's, from a box of a
  // hundred on a belt. It goes through a sheet of cover, climbs a little, and is slow to draw, to aim and above all to reload: the
  // feed cover up, the box off, a new one on, the belt laid, the cover down, the handle racked. The shop sells a box of 200.
  flail: {
    ...BASE, id: 'flail', name: 'FLAIL', slot: 1, base: 'smg', mode: 'auto',
    magSize: 100, reserve: 300, maxReserve: 600, reloadTime: 2.8, drawTime: 0.34,
    interval: 0.075, damage: 36, severMult: 1.4, force: 16, penetration: 0.2,
    falloff: { from: 50, to: 120, floor: 0.7 },
    muzzle: 'rifle', tracer: 'carbine', casing: 'rifle',
    sounds: [{ id: 'flail_shot', pitchJitter: 0.03 }],
    reloadFoley: flailReload(false),
    tacticalReload: { scale: 1, foley: flailReload(true) },
    drawSound: 'weapon_draw_heavy',
    // A heavy gun in the hands (owner, 2026-12-03: "a bullet emitter with no recoil"). Each round shoves and kicks about as hard
    // as a Harrow round (was recoil 0.85, kick 0.003, shake 0.008, fovPunch 0.3), and a held burst builds a rumble
    // (`rumble`, rumble.ts) to about three times the first round's shake: settled at 800 a minute about 2x the row's shake,
    // with the Lightened bolt (1200) the full 2.5x, the Trommel's 0.03. The aim is not moved by any of it: kick springs back,
    // the climb is the row's own, and no round leaves the crosshair (no spread).
    recoil: 1.15, kick: 0.0055, shake: 0.012, fovPunch: 0.6, impactScale: 1.1,
    climb: { pitch: 0.0018, yaw: 0.0014 },
    rumble: { perShot: 0.0625, decay: 1.25, shake: 1.5, kick: 0.3, fov: 0.5 },
    ads: { zoom: 0.3, time: 0.3 },
  },
  shotgun: {
    ...BASE, id: 'shotgun', name: 'SHOTGUN', slot: 2, mode: 'semi',
    magSize: 6, reserve: 36, maxReserve: 72, reloadTime: 1.25, drawTime: 0.2,
    // A deliberate pump: 0.55 s a shell (owner, 2026-11-15: 0.3 was near semi-auto, 0.85 too slow).
    interval: 0.55, damage: 26, pellets: 6, spread: 0.05, severMult: 2.4, force: 20,
    muzzle: 'shotgun', tracer: 'bullet', casing: 'shotgun',
    sounds: [{ id: 'pump_shotgun_shot', pitchJitter: 0.04 }],
    // On the viewmodel's pump (shotgun.ts clip): back by 0.27 s after the shot, home again by 0.47 s.
    cycleFoley: [[0.26, 'pump_rack_back'], [0.45, 'pump_rack_forward']],
    reloadFoley: [[0.1, 'shotgun_shell_in'], [0.32, 'shotgun_shell_in'], [0.54, 'shotgun_shell_in'], [0.82, 'pump_rack_back'], [0.94, 'pump_rack_forward']],
    shellReload: {
      start: 0.16, perShell: 0.28, end: 0.16, emptyRack: 0.36, interrupt: 0.26,
      shellSound: 'shotgun_shell_in',
      rackCues: [[0.12, 'pump_rack_back'], [0.64, 'pump_rack_forward']],
    },
    recoil: 1, kick: 0.014, shake: 0.02, fovPunch: 1.6,
    ads: { zoom: 0.34, time: 0.2 },
  },
  // The shotgun that does not stop: a drum of twenty, five a second. Fewer pellets a shell than the pump, so the pump stays
  // the one hard hit, and a climb that walks the barrel up a burst for the player to hold down. `force` 18 (16 is the least that
  // clears BLAST.pointBlankForce (100) at point blank), so a trunk kill up close can tear a body in two as the pump's does.
  thresher: {
    ...BASE, id: 'thresher', name: 'THRESHER', slot: 2, base: 'shotgun', mode: 'auto',
    magSize: 20, reserve: 60, maxReserve: 120, reloadTime: 2.7, drawTime: 0.28,
    interval: 0.2, damage: 22, pellets: 4, spread: 0.056, severMult: 2.4, force: 18,
    muzzle: 'shotgun', tracer: 'bullet', casing: 'shotgun',
    sounds: [{ id: 'auto_shotgun_shot', pitchJitter: 0.04 }],
    reloadFoley: [[0.04, 'drum_out'], [0.52, 'drum_in'], [0.84, 'reload_bolt']],
    tacticalReload: { scale: 0.8, foley: [[0.05, 'drum_out'], [0.64, 'drum_in']] },
    drawSound: 'weapon_draw_heavy',
    recoil: 0.85, kick: 0.011, shake: 0.016, fovPunch: 1.1,
    climb: { pitch: 0.011, yaw: 0.0035 },
    ads: { zoom: 0.35, time: 0.25 },
  },
  // The Deuce: a sawn-down double-barrel, the super shotgun. Two shells, each a harder and wider blast than the pump's, and
  // gone past a room's length. Left click fires a barrel, right click both: sixteen pellets and a shove back. It breaks open
  // to reload, so its spent shells come out by hand (`casing` null).
  deuce: {
    ...BASE, id: 'deuce', name: 'DEUCE', slot: 2, base: 'shotgun', mode: 'semi',
    magSize: 2, reserve: 24, maxReserve: 48, ...breakLoad(2), drawTime: 0.24,
    interval: 0.3, damage: 30, pellets: 8, spread: 0.075, severMult: 2.6, force: 25,
    falloff: { from: 9, to: 26, floor: 0.3 },
    muzzle: 'shotgun', tracer: 'bullet',
    sounds: [{ id: 'dbshotgun_shot', pitchJitter: 0.03 }],
    drawSound: 'weapon_draw_heavy',
    recoil: 1.15, kick: 0.022, shake: 0.03, fovPunch: 2.2,
    altBoth: { kick: 1.8, push: 4.5, ground: 0.6, echo: 0.022, echoPitch: 0.95 },
  },
  // The semi-auto combat shotgun (SPAS-12 inspired), after the Deuce on key 2: the pump's shell (6x26, 0.05 cone) in an
  // 8-shell tube fired semi-auto at 0.26 s between shots. Strict upgrade to the pump.
  billhook: {
    ...BASE, id: 'billhook', name: 'BILLHOOK', slot: 2, base: 'shotgun', mode: 'semi',
    magSize: 8, reserve: 48, maxReserve: 96, reloadTime: 1.5, drawTime: 0.22,
    interval: 0.26, damage: 26, pellets: 6, spread: 0.05, severMult: 2.4, force: 20,
    muzzle: 'shotgun', tracer: 'bullet', casing: 'shotgun',
    sounds: [{ id: 'billhook_shot', pitchJitter: 0.03 }],
    reloadFoley: [
      [0.08, 'shotgun_shell_in'], [0.24, 'shotgun_shell_in'], [0.4, 'shotgun_shell_in'],
      [0.56, 'shotgun_shell_in'], [0.72, 'shotgun_shell_in'], [0.88, 'billhook_bolt_release'],
    ],
    shellReload: {
      start: 0.14, perShell: 0.22, end: 0.14, emptyRack: 0.3, interrupt: 0.24,
      shellSound: 'shotgun_shell_in',
      rackCues: [[0.45, 'billhook_bolt_release']],
    },
    recoil: 0.95, kick: 0.013, shake: 0.019, fovPunch: 1.4,
    ads: { zoom: 0.34, time: 0.2 },
  },
  // The giga pump shotgun (KS-23 inspired), after the Billhook on key 2: four fat 23 mm shells, a slow heavy pump, the
  // crowd-clearer (a wall of shot that takes a third of a packed horde at once), and bodies thrown and spun up close, falling off
  // to a pump's push at range (`fling`, weapons/mattock.ts). Firing never shoves the player: it bleeds their momentum instead
  // (`bleed`). docs/proposals/mattock.md.
  mattock: {
    ...BASE, id: 'mattock', name: 'MATTOCK', slot: 2, base: 'shotgun', mode: 'semi',
    magSize: 4, reserve: 20, maxReserve: 40, reloadTime: 2.65, drawTime: 0.34,
    // The crowd-clearer (owner, 2026-12-03: every shotgun already kills a man, so this one kills a crowd): 40 pellets of 34 in a
    // 0.14 cone (the pump's 6 in 0.05, the Deuce's 8 in 0.075), 2.8 m across at 10 m, so a packed horde takes two or three a man
    // and one blast drops 7 to 9 of 28 husks where 13 x 32 in 0.06 dropped 3 or 4. One body takes at most 520 of a pull
    // (mattock.ts PULL_CAP): point blank on one man or a boss it is the slug's blow, not 1,360. Push stays 42 a pellet: a body
    // is launched by the one pellet that kills him (16 halved the point-blank throw), and gore/rag.ts caps the throw's speed.
    interval: 0.95, damage: 34, pellets: 40, spread: 0.14, severMult: 3, force: 42,
    falloff: { from: 14, to: 34, floor: 0.4 },
    fling: true, bleed: true,
    // Its empty hull is brass and 7 cm long: the fx's big brass case ('cannon'), not the 12-gauge's red one.
    // Impact 0.7 a pellet: 40 of them are a wall of hits across a crowd, and the bodies still read through the puffs.
    muzzle: 'mattock', tracer: 'mattockBuck', casing: 'cannon', impactScale: 0.7,
    sounds: [{ id: 'mattock_shot', pitchJitter: 0.03 }],
    // On the viewmodel's forend (weapons/mattock.ts `PUMP`): back at 0.42 s after the shot, home at 0.62 s. Each sound is cued
    // so its loudest moment lands on the forend's stop (`SOUND_PEAK`). The greased pump scales the times about those peaks.
    cycleFoley: pumpCues(1),
    reloadFoley: [
      [0.12, 'mattock_shell_in'], [0.31, 'mattock_shell_in'], [0.5, 'mattock_shell_in'], [0.69, 'mattock_shell_in'],
      [0.84, 'mattock_rack_back'], [0.93, 'mattock_rack_forward'],
    ],
    // Empty to full: 0.25 + 4 x 0.45 + 0.6 = 2.65 s. The shell's sound starts 0.11 s early so its clunk is the seat.
    shellReload: {
      start: RELOAD.start, perShell: RELOAD.perShell, end: RELOAD.end, emptyRack: RELOAD.emptyRack, interrupt: 0.3,
      shellSound: 'mattock_shell_in', shellLead: SOUND_PEAK.shell,
      rackCues: emptyRackCues(),
    },
    drawSound: 'weapon_draw_heavy',
    // Owner, 2026-12-02: more shake. Kick 0.046 to 0.064, shake 0.06 to 0.095, FOV punch 4 to 5.6, and a low rumble
    // (weapons/mattock.ts RUMBLE). All of it settles inside 0.4 s, well before the next shell (0.95 s, 0.7 greased).
    recoil: 1.9, kick: 0.064, shake: 0.095, fovPunch: 5.6,
    ads: { zoom: 0.32, time: 0.28 },
  },
  rocket: {
    ...BASE, id: 'rocket', name: 'ROCKET', slot: 3, mode: 'semi', round: 'rocket',
    magSize: 1, reserve: 10, maxReserve: 20, reloadTime: 1.5, drawTime: 0.26,
    interval: 0.5, damage: 100, force: 90,
    muzzle: 'rocket', tracer: 'heavy',
    sounds: [{ id: 'mule_launch', pitchJitter: 0.035 }],
    reloadFoley: [[0.06, 'rocket_open'], [0.47, 'rocket_slide'], [0.78, 'rocket_lock']], drawSound: 'weapon_draw_heavy',
    recoil: 1, kick: 0.022, shake: 0.04, fovPunch: 2.2,
    laser: true,
  },
  // Four tubes in a block. Hold to paint up to four marks, let go and they leave one tube after another and home on them.
  // Each is a small ROCKET: the same blast rules for the player, a third of the reach. How it flies is TUNING.quiver.
  quiver: {
    ...BASE, id: 'quiver', name: 'QUIVER', slot: 3, base: 'rocket', mode: 'paint', round: 'rocket',
    magSize: 4, reserve: 16, maxReserve: 32, reloadTime: 2.8, drawTime: 0.32,
    interval: 0.1, damage: 110, force: 70,
    muzzle: 'quiver', tracer: 'heavy',
    sounds: [{ id: 'quiver_launch', pitchJitter: 0.055 }],
    reloadFoley: quiverFoley('box'),
    drawSound: 'weapon_draw_heavy',
    recoil: 0.6, kick: 0.012, shake: 0.022, fovPunch: 1,
  },
  // Milkor MGL: 6-shot revolving 40 mm grenade launcher on key 3. Rapid semi-auto drum thoomps; fits the Sticky Bomb shop mod.
  mgl: {
    ...BASE, id: 'mgl', name: 'RGL', slot: 3, base: 'rocket', mode: 'semi', round: 'grenade',
    magSize: 6, reserve: 18, maxReserve: 30, reloadTime: 2.35, drawTime: 0.28,
    interval: 0.36, damage: 70, severMult: 2.5, force: 80, headshotMult: 1.5,
    grenade: { speed: 52, gravity: 11.2, life: 8, radius: 5.5, blast: 175 },
    muzzle: 'rocket', tracer: 'heavy', casing: null,
    sounds: [{ id: 'mgl_shot', pitchJitter: 0.03 }],
    reloadFoley: [
      [0.06, 'revolver_open'], [0.24, 'reload_shell_in'], [0.42, 'reload_shell_in'],
      [0.6, 'reload_shell_in'], [0.8, 'revolver_close'], [0.92, 'revolver_cock'],
    ],
    drawSound: 'weapon_draw_heavy',
    recoil: 1.15, kick: 0.026, shake: 0.032, fovPunch: 2.1,
    ads: { zoom: 0.28, time: 0.22 },
  },
  // Satchel Charge: heavy canvas-wrapped demolition pack on key 3. Always sticks to surfaces, structures, vehicles,
  // or enemies; right-click squeezes the remote clacker to detonate all planted charges with massive structural blast.
  satchel: {
    ...BASE, id: 'satchel', name: 'SATCHEL CHARGE', slot: 3, base: 'rocket', mode: 'semi', round: 'grenade',
    // Four in the pack, then a reload from the bag. It was bottomless from 2026-12-02 to 12-31; the owner wanted a count back.
    magSize: 4, reserve: 8, maxReserve: 16, reloadTime: 2.0, drawTime: 0.28,
    interval: 0.9, damage: 35, severMult: 2.2, force: 60, headshotMult: 1.5,
    grenade: { speed: 19, gravity: 22, life: 14, radius: 10.5, blast: 420 },
    muzzle: 'rocket', tracer: 'heavy', casing: null,
    sounds: [{ id: 'grenade_throw', pitch: 0.78, pitchJitter: 0.04 }],
    reloadFoley: [[0.14, 'reload_mag_out'], [0.58, 'reload_mag_in'], [0.85, 'fire_select']],
    drawSound: 'weapon_draw_heavy',
    recoil: 1.0, kick: 0.012, shake: 0.014, fovPunch: 0.8,
  },
  // Shoulder-Fired 105mm Howitzer: recoilless single-shot portable artillery on key 3. Fires massive high-velocity 105mm
  // HE shells with supersonic vapor rings, rear venturi backblast, shoulder-shoving recoil, and Tier-3 structural obliteration.
  howitzer: {
    ...BASE, id: 'howitzer', name: '105MM HOWITZER', slot: 3, base: 'rocket', mode: 'semi', round: 'shell',
    magSize: 1, reserve: 8, maxReserve: 16, reloadTime: 2.35, drawTime: 0.36,
    interval: 0.45, damage: 580, spread: 0, severMult: 3.5, force: 180,
    muzzle: 'autocannon', muzzlePattern: 'howitzer', tracer: 'heavy', casing: 'cannon',
    sounds: [{ id: 'howitzer_shot', volume: 1.25 }],
    reloadFoley: [
      [0.12, 'howitzer_open'], [0.461, 'howitzer_insert'], [0.673, 'howitzer_pivot'],
      [0.709, 'howitzer_ram'], [0.84, 'howitzer_lock'],
    ],
    drawSound: 'weapon_draw_heavy',
    recoil: 1.5, kick: 0.085, shake: 0.55, fovPunch: 4.5, killStop: HEAVY_KILL_STOP, slow: 0.72,
    ads: { zoom: 0.42, time: 0.22 },
  },
  // First on the key: a slim anti-armour sniper rifle firing darts. No blast, so the round goes on through walls and
  // everyone in line.
  sabot: {
    ...BASE, id: 'sabot', name: 'SABOT', slot: 4, mode: 'semi',
    magSize: 5, reserve: 30, maxReserve: 60, reloadTime: 1.45, drawTime: 0.3,
    interval: 0.45, damage: 600, severMult: 2.5, force: 60, headshotMult: 2.5,
    penetration: 5, bodyCost: 0.12, armorPiercing: true,
    muzzle: 'dart', muzzlePattern: 'sabotStd', tracer: 'dart', casing: 'necked',
    sounds: [{ id: 'sabot_shot', pitchJitter: 0.02 }],
    // The gate, the clip out and in, the gate shut, and after a dry one the bolt let fly: the marks are the model's (sabot.ts
    // `SABOT_EMPTY`, `SABOT_PARTIAL`), each less its sound's own lead.
    reloadFoley: [[0.084, 'sabot_gate_open'], [0.115, 'sabot_clip_out'], [0.5, 'sabot_clip_in'], [0.671, 'sabot_gate_close'], [0.7, 'sabot_bolt_back'], [0.779, 'sabot_bolt_forward']],
    lastSound: { id: 'sabot_bolt_lock', delay: 0.045 },
    tacticalReload: { scale: 0.72, foley: [[0.098, 'sabot_gate_open'], [0.13, 'sabot_clip_out'], [0.638, 'sabot_clip_in'], [0.848, 'sabot_gate_close']] },
    // A sharpshooter's needle, not a cannon (owner, 2026-12-31): the barrel takes the blow, so the sights are back before the bolt is home,
    // and what it leaves is a hole. Eight power: tan(90 / 2) / tan(scopeFov / 2).
    action: { cycle: 'sabot_action', interval: 0.45, settle: 'sabot_settle', after: 0.2 },
    drawSound: 'weapon_draw_heavy', scope: true, scopeFov: 2 * Math.atan(1 / 8) * 180 / Math.PI,
    recoil: 0.9, kick: 0.017, shake: 0.012, fovPunch: 1.4, killStop: HEAVY_KILL_STOP, impactScale: 1,
  },
  awl: {
    ...BASE, id: 'awl', name: 'AWL', slot: 4, base: 'sabot', mode: 'semi',
    magSize: 5, reserve: 50, maxReserve: 100, reloadTime: 1.65, drawTime: 0.22,
    interval: 0.65, damage: 180, severMult: 2, force: 36, headshotMult: 3, armour: 'medium',
    penetration: 0.8, muzzle: 'rifle', tracer: 'scout', casing: 'rifle',
    // Eight times the 90-degree hip view: tan(90 / 2) / tan(scopeFov / 2) = 8.
    scope: true, scopeFov: 2 * Math.atan(1 / 8) * 180 / Math.PI,
    sounds: [{ id: 'awl_shot', pitchJitter: 0.02 }],
    // The bolt at 0.65 s: lift & pull back (`awl_bolt_open`), case out mid-pull (0.205 s), push & lock (`awl_bolt_close`).
    cycleTime: 0.65, cycleEject: 1,
    cycleFoley: [[0.068, 'awl_bolt_open'], [0.205, ''], [0.355, 'awl_bolt_close']],
    reloadFoley: [[0.06, 'awl_mag_out'], [0.5, 'awl_mag_in'], [0.66, 'awl_bolt_open'], [0.84, 'awl_bolt_close']],
    tacticalReload: { scale: 0.72, foley: [[0.08, 'awl_mag_out'], [0.65, 'awl_mag_in']] },
    recoil: 1, kick: 0.014, shake: 0.014, fovPunch: 1.1, impactScale: 1.3,
  },
  // The heavy bolt gun on key 4 after the Awl (docs/proposals/furrow-rifle.md section 2): an old wooden service rifle over
  // iron sights. A body shot kills where the Awl wants the head; the round goes through three men in line and puts a man
  // down. Five rounds from a strip when it is shot dry, single rounds through the open action otherwise.
  furrow: {
    ...BASE, id: 'furrow', name: 'FURROW', slot: 4, base: 'sabot', mode: 'semi',
    magSize: 5, reserve: 40, maxReserve: 80, reloadTime: 1.9, drawTime: 0.30,
    interval: 0.8, damage: 260, severMult: 2.6, force: 95, headshotMult: 2, armour: 'heavy',
    penetration: 1.2, muzzle: 'rifle', tracer: 'scout', casing: 'rifle',
    ads: { zoom: 0.3, time: 0.24 },
    sounds: [{ id: 'furrow_shot', pitchJitter: 0.02 }],
    cycleTime: 0.8, cycleEject: 1,
    cycleFoley: [[0.085, 'furrow_bolt_open'], [0.255, ''], [0.44, 'furrow_bolt_close']],
    // The strip, from empty: bolt open, strip seated, five thumbed down, bolt shut and the strip thrown clear.
    reloadFoley: [[0.05, 'furrow_bolt_open'], [0.39, 'furrow_clip_seat'], [0.5, 'furrow_clip_strip'], [0.79, 'furrow_bolt_close'], [0.8, 'furrow_clip_ping']],
    shellReload: {
      start: 0.4, perShell: 0.36, end: 0.4, emptyRack: 0.4, interrupt: 0.3, shellSound: 'furrow_round_in',
      rackCues: [[0.45, 'furrow_bolt_close']],
      clipWhenEmpty: true, startCues: [[0.25, 'furrow_bolt_open']], endCues: [[0.45, 'furrow_bolt_close']],
      interruptCues: [[0.4, 'furrow_bolt_close']],
    },
    drawSound: 'furrow_draw',
    recoil: 1.35, kick: 0.024, shake: 0.022, fovPunch: 1.9, impactScale: 1.5,
  },
  // The 20 mm anti-tank rifle after the Awl (docs/proposals/auger.md), between a sniper and the autocannon (owner, 2026-12-31): a heavy
  // semi-automatic shell that goes in and goes off, passes two bodies or 1.2 m of concrete, takes off the part it strikes and throws the man whole. Bought in the shop; `base` only hands
  // over to the Sabot when dry. No spread, ever: iron sights by default, the telescope is a mod.
  auger: {
    ...BASE, id: 'auger', name: 'AUGER', slot: 4, base: 'sabot', mode: 'semi',
    magSize: 10, reserve: 30, maxReserve: 60, reloadTime: 2.6, drawTime: 0.4,
    interval: 0.7, damage: 800, severMult: 8, force: 300, headshotMult: 2,
    penetration: 1.2, bodyCost: 0.5, armorPiercing: true, bossDamage: 1000,
    he: AUGER_HE.std, spall: AUGER.spall, impactFx: 'auger', killStop: HEAVY_KILL_STOP, impactScale: 2.6,
    muzzle: 'auger', tracer: 'auger', casing: 'cannon',
    // Owner's Preview 3 combo (2026-12-05; audio/catalog.ts `auger_shot`, `auger_action`, `auger_shell_eject`).
    sounds: [{ id: 'auger_shot', pitchJitter: 0.02 }],
    reloadFoley: [[0.14, 'harrow2_mag_out'], [0.52, 'harrow2_mag_in'], [0.66, 'fire_select'], [0.74, 'fire_select'],
      [0.82, 'fire_select'], [0.9, 'harrow2_bolt_slap']],
    tacticalReload: { scale: 0.72, foley: [[0.19, 'harrow2_mag_out'], [0.72, 'harrow2_mag_in']] },
    drawSound: 'weapon_draw_heavy',
    ads: { zoom: 0.36, time: 0.36 },
    recoil: 1.5, kick: 0.055, shake: 0.07, fovPunch: 4.6,
  },
  // The upgrade on key 4: a shoulder-fired 20 mm-class cannon fed by a clip of three shells from the top. Not owned with
  // the Sabot: a weapon cache brings it (CACHE_ORDER in progression), so it has no `base`. Reserve is in whole clips,
  // doubled after the owner's play (2026-11-15). Each shell shoves the player back along the shot: TUNING.autocannon.push.
  autocannon: {
    ...BASE, id: 'autocannon', name: 'AUTOCANNON', slot: 4, mode: 'semi', round: 'shell',
    magSize: 3, reserve: 42, maxReserve: 84, reloadTime: 1.0, drawTime: 0.28,
    interval: 0.45, damage: 99999, force: 90,
    muzzle: 'autocannon', tracer: 'heavy', casing: 'cannon',
    sounds: [{ id: 'autocannon_boom' }],
    reloadFoley: [[0.12, 'autocannon_out'], [0.54, 'autocannon_seat'], [0.72, 'autocannon_rack']],
    drawSound: 'weapon_draw_heavy', scope: true,
    // A cannon at the shoulder (owner, 2026-12-03): kick 0.045, shake 0.06 and punch 4 until then.
    recoil: 1, kick: 0.065, shake: 0.085, fovPunch: 5.5,
  },
  fists: {
    ...BASE, id: 'fists', name: 'FISTS', slot: 5, mode: 'melee',
    magSize: 0, reserve: 0, maxReserve: 0, reloadTime: 0, drawTime: 0.14,
    interval: 0.18, damage: 18, canSever: false, force: 46, headshotMult: 1.4,
    muzzle: 'smg', tracer: 'bullet',
    sounds: [], reloadFoley: [], drawSound: 'gear_rustle',
    recoil: 0, kick: 0, shake: 0.012,
  },
  sword: {
    ...BASE, id: 'sword', name: 'SWORD', slot: 5, mode: 'melee',
    magSize: 0, reserve: 0, maxReserve: 0, reloadTime: 0, drawTime: 0.14,
    interval: 0.25, damage: 75, severMult: 3.5, force: 60,
    muzzle: 'smg', tracer: 'bullet',
    sounds: [], reloadFoley: [], drawSound: 'katana_draw',
    recoil: 0, kick: 0, shake: 0.01,
  },
  // Giant two-handed Highland Claymore on key 5 beside the katana: slower, heavier, wider chopping arcs, instant chop-apart on contact.
  // Internal id is `greatsword` (never `claymore`, which matches enemy mine damage-source regexes in progression/data.ts).
  greatsword: {
    ...BASE, id: 'greatsword', name: 'CLAYMORE', slot: 5, base: 'sword', mode: 'melee',
    magSize: 0, reserve: 0, maxReserve: 0, reloadTime: 0, drawTime: 0.34,
    interval: 0.48, damage: 135, severMult: 5.0, force: 180,
    muzzle: 'smg', tracer: 'bullet',
    sounds: [], reloadFoley: [], drawSound: 'claymore_draw',
    recoil: 0, kick: 0, shake: 0.024,
  },
  // Key 5's family. Swings, reach and what each does to a body are MELEE in melee/data.ts; these rows are what every weapon
  // has. `force` is the blow's push in N·s, which is what src/enemies/reactions.ts staggers and floors a body by.
  knife: {
    ...BASE, id: 'knife', name: 'SHIV', slot: 5, base: 'sword', mode: 'melee',
    magSize: 0, reserve: 0, maxReserve: 0, reloadTime: 0, drawTime: 0.08,
    interval: 0.17, damage: 32, canSever: false, force: 25,
    muzzle: 'smg', tracer: 'bullet',
    sounds: [], reloadFoley: [], drawSound: 'weapon_draw_blade',
    recoil: 0, kick: 0, shake: 0.006,
  },
  crowbar: {
    ...BASE, id: 'crowbar', name: 'PRYBAR', slot: 5, base: 'sword', mode: 'melee',
    magSize: 0, reserve: 0, maxReserve: 0, reloadTime: 0, drawTime: 0.2,
    interval: 0.4, damage: 60, canSever: false, force: 110, headshotMult: 1.5,
    muzzle: 'smg', tracer: 'bullet',
    sounds: [], reloadFoley: [], drawSound: 'weapon_draw_heavy',
    recoil: 0, kick: 0, shake: 0.018,
  },
  shovel: {
    ...BASE, id: 'shovel', name: 'SPADE', slot: 5, base: 'sword', mode: 'melee',
    magSize: 0, reserve: 0, maxReserve: 0, reloadTime: 0, drawTime: 0.3,
    interval: 0.58, damage: 60, severMult: 1.2, canSever: true, force: 300, headshotMult: 1.5,
    muzzle: 'smg', tracer: 'bullet',
    sounds: [], reloadFoley: [], drawSound: 'weapon_draw_heavy',
    recoil: 0, kick: 0, shake: 0.03,
  },
  baton: {
    ...BASE, id: 'baton', name: 'COSH', slot: 5, base: 'sword', mode: 'melee',
    magSize: 0, reserve: 0, maxReserve: 0, reloadTime: 0, drawTime: 0.12,
    interval: 0.23, damage: 10, canSever: false, force: 95, headshotMult: 1.5,
    muzzle: 'smg', tracer: 'bullet',
    sounds: [], reloadFoley: [], drawSound: 'weapon_draw',
    recoil: 0, kick: 0, shake: 0.008,
  },
  judge: {
    ...BASE, id: 'judge', name: 'JUDGE', slot: 6, mode: 'semi',
    magSize: 6, reserve: 30, maxReserve: 60, reloadTime: 1.5, drawTime: 0.22,
    interval: 0.42, damage: 120, severMult: 1.6, force: 40, headshotMult: 2.5, armour: 'medium',
    // No `headHops`: the headshot ricochet is off. The fanning took its place (docs/proposals/weapons-update.md section 5).
    killStop: HEAVY_KILL_STOP, impactScale: 1.6,
    muzzle: 'revolver', tracer: 'heavy', casing: null,
    sounds: [{ id: 'revolver_shot', pitchJitter: 0.02 }],
    reloadFoley: [
      [0.03, 'judge_open'], [0.18, 'judge_brass'], [0.3, 'judge_load'], [0.74, 'judge_shut'], [0.89, 'judge_cock'],
    ],
    recoil: 1, kick: 0.03, shake: 0.03, fovPunch: 2.4,
    // Right click fans the hammer, so no ADS: up to three bars of 0.4 s, heads painted while held (0.35 s more on a man for
    // another lock on him), a shot a bar every 0.1 s on release with the world at half speed.
    altFan: { bars: 3, perBar: 0.4, stack: 0.35, gap: 0.1, cone: 0.07, range: 90, recover: 0.35, slow: 0.5 },
  },
  // The Judge is six slow verdicts. This is fifteen quick ones: out first, as fast as the finger, and nothing at long range.
  rivet: {
    ...BASE, id: 'rivet', name: 'RIVET', slot: 6, base: 'judge', mode: 'semi',
    magSize: 15, reserve: 90, maxReserve: 180, reloadTime: 0.8, drawTime: 0.1,
    interval: 0.105, damage: 30, canSever: false, force: 5, headshotMult: 3,
    falloff: { from: 25, to: 55, floor: 0.5 },
    muzzle: 'pistol', tracer: 'pistol', casing: 'pistol',
    sounds: [{ id: 'pistol_shot', pitchJitter: 0.04 }],
    reloadFoley: [[0.05, 'reload_mag_out'], [0.5, 'reload_mag_in'], [0.8, 'reload_bolt']],
    tacticalReload: { scale: 0.78, foley: [[0.06, 'reload_mag_out'], [0.64, 'reload_mag_in']] },
    recoil: 1, kick: 0.0062, shake: 0.006, fovPunch: 0.3,
    // A plain pistol: right click aims. Its three-round burst went to the Autoraffica (2026-11-15).
    ads: { zoom: 0.34, time: 0.15 },
  },
  // The hardest-hitting pistol in the game: seven heavy rounds on a long slide. Each one shoves what it hits (`force` 120,
  // near the Sabot's, so a hit staggers and a kill is thrown), and the gun kicks hard enough to want a moment between them.
  ultramag: {
    ...BASE, id: 'ultramag', name: 'ULTRAMAG', slot: 6, base: 'judge', mode: 'semi',
    magSize: 7, reserve: 42, maxReserve: 84, reloadTime: 1.3, drawTime: 0.2,
    interval: 0.36, damage: 150, severMult: 2, force: 120, headshotMult: 2.5, armour: 'medium',
    killStop: HEAVY_KILL_STOP, impactScale: 1.8,
    muzzle: 'revolver', tracer: 'heavy', casing: 'pistol',
    sounds: [{ id: 'ultramag_shot', pitchJitter: 0.02 }],
    // The owner's recordings on its clip (viewmodels/models/ultramag.ts): the release button, the mag out as it starts to fall,
    // the new one going in so its clicks land as it seats (0.505 empty, 0.64 tactical), and from empty the slide dropping
    // off the slide stop at 0.80. A tactical reload keeps the slide closed, so no slide drop.
    reloadFoley: [
      [0.02, 'ultramag_mag_release'], [0.05, 'ultramag_mag_out'], [0.34, 'ultramag_mag_insert'], [0.45, 'ultramag_mag_in'],
      [0.8, 'ultramag_slide_drop'],
    ],
    tacticalReload: {
      scale: 0.78,
      foley: [[0.025, 'ultramag_mag_release'], [0.06, 'ultramag_mag_out'], [0.43, 'ultramag_mag_insert'], [0.57, 'ultramag_mag_in']],
    },
    recoil: 1.2, kick: 0.04, shake: 0.036, fovPunch: 2.8,
    ads: { zoom: 0.38, time: 0.2 },
  },
  // A machine pistol with its suppressor built in: every pull is three rounds in a fifth of a second (1200 a minute), always
  // quiet. Hold R for the smart aim: a circle on the HUD, and a head inside it takes the crosshair and every round after it.
  autoraffica: {
    ...BASE, id: 'autoraffica', name: 'AUTORAFFICA', slot: 6, base: 'judge', mode: 'semi',
    magSize: 21, reserve: 126, maxReserve: 252, reloadTime: 1.1, drawTime: 0.16,
    interval: 0.05, damage: 24, canSever: false, force: 6, headshotMult: 3,
    falloff: { from: 30, to: 65, floor: 0.5 },
    muzzle: 'suppressed', tracer: 'pistol', casing: 'pistol',
    sounds: [{ id: 'autoraffica_shot', pitchJitter: 0.03 }],
    reloadFoley: [[0.05, 'reload_mag_out'], [0.5, 'reload_mag_in'], [0.8, 'reload_bolt']],
    tacticalReload: { scale: 0.78, foley: [[0.06, 'reload_mag_out'], [0.64, 'reload_mag_in']] },
    recoil: 0.7, kick: 0.0045, shake: 0.004, fovPunch: 0.2,
    // A burst walks up about a third of a degree, for the player to pull down; a locked burst goes to the head regardless.
    climb: { pitch: 0.002, yaw: 0.0008 },
    ads: { zoom: 0.34, time: 0.16 },
    pullBurst: { rounds: 3, recover: 0.3 },
    // A circle of 0.14 rad (8 degrees) out to 70 m; a lock lasts 2 s on a man, then he is passed over for 0.6 s. Locked, a held
    // trigger is full auto at 800 a minute, each round to a head; unlocked, one round a pull.
    smart: { hold: 0.3, cone: 0.14, keep: 1.25, range: 70, track: 2, rest: 0.6, grace: 0.2, interval: 0.075 },
  },
  // Compact cyberpunk machine pistol on key 6: 1,250 rounds a minute full auto (faster than the SMG's 800), 30 rounds in the
  // grip, sharp short-range falloff so it hoses rooms without beating the SMG across a yard, and real one-handed climb to fight.
  tacker: {
    ...BASE, id: 'tacker', name: 'TACKER', slot: 6, base: 'judge', mode: 'auto',
    magSize: 30, reserve: 180, maxReserve: 360, reloadTime: 1.0, drawTime: 0.12,
    interval: 0.048, damage: 18, canSever: false, force: 4.5, headshotMult: 2.75, impactScale: 1.5,
    falloff: { from: 18, to: 42, floor: 0.38 },
    muzzle: 'pistol', tracer: 'pistol', casing: 'pistol',
    sounds: [{ id: 'tacker_shot' }],
    // The owner's mag sounds, on the clip (viewmodels/models/tacker.ts): out as the mag starts down; the slide-in's first knock
    // (52 ms in) as the mag enters the grip (0.34, tactical 0.42); the seat clunk (5 ms in) on the seat (0.48, tactical 0.60).
    reloadFoley: [[0.05, 'tacker_mag_out'], [0.288, 'tacker_mag_insert'], [0.475, 'tacker_mag_in'], [0.76, 'gimlet_rack_bolt']],
    tacticalReload: { scale: 0.78, foley: [[0.06, 'tacker_mag_out'], [0.353, 'tacker_mag_insert'], [0.594, 'tacker_mag_in']] },
    recoil: 0.85, kick: 0.0052, shake: 0.005, fovPunch: 0.22,
    climb: { pitch: 0.0034, yaw: 0.0014 },
    ads: { zoom: 0.34, time: 0.15 },
  },
  // A faithful copy of a plain polymer service pistol: 17 rounds, a pull each, dead accurate, a reload you can watch. The Auto
  // Sear mod (sprigSear) makes it full auto at 1,200 a minute inside a cone: src/weapons/sprig.ts, docs/proposals/sprig.md.
  sprig: {
    ...BASE, id: 'sprig', name: 'SPRIG', slot: 6, base: 'judge', mode: 'semi',
    magSize: 17, reserve: 102, maxReserve: 204, reloadTime: 1.15, drawTime: 0.14,
    interval: 0.1, damage: 34, canSever: false, force: 6, headshotMult: 3,
    falloff: { from: 28, to: 60, floor: 0.5 },
    muzzle: 'pistol', tracer: 'pistol', casing: 'pistol',
    sounds: [{ id: 'sprig_shot', pitchJitter: 0.03 }],
    // The owner's recordings (audio/catalog.ts), each cued so its own moment lands on the clip's (docs/proposals/sprig.md 2.6):
    // the mag-out's release click (15 ms in) on the thumb's press at 0.03; the insert's click (20 ms in) as the magazine meets
    // the well at 0.40; the mag-in's seat (157 ms in) at 0.50; the rack's pull (84 ms in) at 0.74 and its slam home (154 ms in)
    // at 0.80. Tactical (0.78 of the time): release 0.035, meets the well 0.50, seats 0.63, no rack.
    reloadFoley: [[0.017, 'sprig_mag_out'], [0.3635, 'sprig_mag_in'], [0.3826, 'sprig_mag_insert'], [0.667, 'sprig_slide_rack']],
    tacticalReload: {
      scale: 0.78,
      foley: [[0.0183, 'sprig_mag_out'], [0.455, 'sprig_mag_in'], [0.4777, 'sprig_mag_insert']],
    },
    recoil: 1, kick: 0.007, shake: 0.007, fovPunch: 0.35,
    ads: { zoom: 0.34, time: 0.14 },
  },
  // Hold R toggles beam and ball (tap R reloads). A tap is a rail shot or a plasma ball, a full charge a sustained beam or
  // a giant ball: TUNING.lance. The cell holds twelve: a ball takes one, a rail shot three, a giant ball four, a beam six.
  // `interval` is between balls, and `damage`, `kick`, `shake` and `fovPunch` are the rail shot's.
  lance: {
    ...BASE, id: 'lance', name: 'LANCE', slot: 7, mode: 'charge',
    magSize: 12, reserve: 48, maxReserve: 96, reloadTime: 1.7, drawTime: 0.3,
    interval: 0.24, damage: 1000, severMult: 1000, force: 120, headshotMult: 2,
    muzzle: 'railgun', tracer: 'rail',
    sounds: [{ id: 'railgun_fire' }, { id: 'railgun_beam' }],
    reloadFoley: [[0.12, 'reload_cell'], [0.78, 'reload_bolt']], drawSound: 'weapon_draw_heavy',
    recoil: 1.3, kick: 0.075, shake: 0.14, fovPunch: 7,
  },
  // The Bellows, under the Lance on key 7 (the id is the old microwave gun's: saves, caches and the Commander know it by it).
  // A pressure instrument with no ammunition: left click is a shockwave that throws whatever stands in its cone, right click
  // held is a draw that lifts one body and carries it on the crosshair, and left click while holding throws it. All of its
  // numbers are `BELLOWS` below; `interval` is the pause between two shockwaves, `damage` and `force` the shockwave's at the
  // muzzle. src/weapons/bellows.ts.
  autoclave: {
    ...BASE, id: 'autoclave', name: 'BELLOWS', slot: 7, base: 'lance', mode: 'semi', bellows: true,
    magSize: 0, reserve: 0, maxReserve: 0, reloadTime: 0, drawTime: 0.28,
    interval: 0.55, damage: 110, severMult: 0, canSever: false, force: 1500, headshotMult: 1,
    muzzle: 'plasma', tracer: 'bullet',
    sounds: [],
    reloadFoley: [], drawSound: 'weapon_draw_heavy',
    recoil: 1.5, kick: 0.045, shake: 0.2, fovPunch: 5,
  },
  // The 7.62 mm rotary cannon. Big rounds, twenty-five a second once the barrels are turning, each one going off where it
  // lands (`burst`: a flash, a crack and fragments inside half a metre, never a blast). It goes through nothing. `force` 34
  // is over the 30 a body can die on its feet under, so what it kills is knocked down. Spin-up, the climb of its rate and
  // the slowdown while spun are TUNING.buzzsaw; `slow` is while it fires. The id is the old name's: saves, caches and the
  // Commander know the gun by it.
  buzzsaw: {
    ...BASE, id: 'buzzsaw', name: 'TROMMEL', slot: 8, mode: 'spin',
    magSize: 120, reserve: 240, maxReserve: 360, reloadTime: 2.4, drawTime: 0.38,
    interval: 0.04, damage: 32, spread: 0.012, severMult: 2.6, force: 34,
    burst: { radius: 0.45, damage: 10 }, slow: 0.5, impactScale: 1.5,
    muzzle: 'rotary', tracer: 'heavy', casing: 'cannon',
    sounds: [],
    drawSound: 'weapon_draw_heavy',
    recoil: 1, kick: 0.0042, shake: 0.03, fovPunch: 0.35,
  },
  // The heavy machine gun beside it: a third of the rate and three times the round. It goes through walls and everyone in
  // line on the penetration budget (2.4 m: an inner wall and the men behind it), takes off any limb it touches, and a kill
  // can burst the body (`gib`). It kicks, it climbs, and it slows the player less than the cannon. Owned with the cannon.
  // 90 at `severMult` 5 is 450 a round on a corpse, over the 420 a waist lasts (GoreTuning.corpseTrunkHealth): one round
  // cuts a dead body in two and the next bursts a half. `force` is 48 and not more: measured at 38, 48 and 85, what a round
  // throws is the pieces it cut, as far at 38 as at 85, so the number is set by what it does to the living, which is to
  // stagger a Brute with its second round and not with every one. Its own unlock, as every weapon is.
  piledriver: {
    ...BASE, id: 'piledriver', name: 'PILEDRIVER', slot: 8, base: 'buzzsaw', mode: 'auto',
    magSize: 50, reserve: 100, maxReserve: 150, reloadTime: PD.seconds, drawTime: 0.4,
    interval: 0.12, damage: 90, spread: 0.004, severMult: 5, force: 48, headshotMult: 2,
    penetration: 2.4, bodyCost: 0.3, gib: 0.04, slow: 0.72, killStop: 0.03, impactScale: 1.8,
    muzzle: 'hmg', muzzlePattern: 'piledriver', tracer: 'piledriver', casing: 'cannon',
    sounds: [{ id: 'hmg_shot', pitchJitter: 0.03 }],
    reloadFoley: piledriverReload(false), tacticalReload: { scale: 1, foley: piledriverReload(true) },
    drawSound: 'weapon_draw_heavy',
    recoil: 1, kick: 0.016, shake: 0.045, fovPunch: 1.3,
    climb: { pitch: 0.0028, yaw: 0.0016 },
    // Hold R for Raufoss and back (owner, 2026-11-16), so right click aims down the ladder again.
    altAmmo: { label: 'RAUFOSS', hold: 0.3 },
    ads: { zoom: 0.3, time: 0.3 },
  },
  // Metal Storm: 36-barrel electronically-fired stacked-projectile weapon (5 stacked rounds per barrel = 180 rounds).
  // No moving bolt, no brass, pure solid-state ignition. Hold R cycles 4 electronic rates up to a 1,000,000 RPM hyper-volley.
  metalstorm: {
    ...BASE, id: 'metalstorm', name: 'IRON STORM', slot: 8, base: 'buzzsaw', mode: 'auto',
    magSize: 180, reserve: 360, maxReserve: 540, reloadTime: 2.6, drawTime: 0.38,
    interval: 0.1, damage: 24, spread: 0.012, severMult: 2.2, force: 16, headshotMult: 1.7,
    penetration: 0.8, bodyCost: 0.4, slow: 0.65, impactScale: 1.1,
    muzzle: 'hmg', tracer: 'heavy', casing: null,
    sounds: [{ id: 'metalstorm_shot', pitchJitter: 0.04 }],
    reloadFoley: [[0.06, 'reload_mag_out'], [0.52, 'reload_mag_in'], [0.82, 'reload_cell']],
    drawSound: 'weapon_draw_heavy',
    recoil: 0.65, kick: 0.0055, shake: 0.016, fovPunch: 0.3,
    climb: { pitch: 0.0011, yaw: 0.0009 },
    ads: { zoom: 0.22, time: 0.28 },
    rateSelect: {
      hold: 0.3,
      modes: [
        { label: '600 RPM', rpm: 600 },
        { label: '3.6K RPM', rpm: 3600 },
        { label: '60K RPM', rpm: 60000, spread: 0.022 },
        { label: '1M RPM', rpm: 1000000, volley: 36, maxProjectiles: 14, spread: 0.045, sound: 'metalstorm_volley' },
      ],
    },
  },
  kiln: {
    ...BASE, id: 'kiln', name: 'KILN', slot: 9, mode: 'stream',
    magSize: 150, reserve: 300, maxReserve: 600, reloadTime: 1.8, drawTime: 0.26,
    interval: 1 / 30, damage: 9, severMult: 0, canSever: false, force: 1, headshotMult: 1,
    muzzle: 'flame', tracer: 'bullet',
    sounds: [],
    reloadFoley: [[0.025, 'kiln_vent'], [0.59, 'kiln_tank'], [0.74, 'kiln_valve']], drawSound: 'weapon_draw_heavy',
    recoil: 0.14, kick: 0, shake: 0.0015,
    // Zooms like akimbo on right click: modest FOV narrow, no sight picture, gun stays at the hip.
    ads: { zoom: 0.3, time: 0.15, hipZoom: true },
  },
  stakegun: {
    ...BASE, id: 'stakegun', name: 'STAKEGUN', slot: 0, mode: 'semi', round: 'stake',
    magSize: 5, reserve: 20, maxReserve: 40, reloadTime: 1.6, drawTime: 0.24,
    interval: 0.55, damage: 140, severMult: 2.6, force: 110,
    muzzle: 'rifle', tracer: 'heavy',
    sounds: [{ id: 'stakegun_shot', pitchJitter: 0.03 }],
    // The string drawn back: after a shot it ends on the ram coming home (stakegun.ts clip, 0.46 s), on a reload on the
    // lever's rack (0.86 of it).
    cycleFoley: [[0.04, 'stakegun_string']],
    reloadFoley: [[0.1, 'stake_reload'], [0.6, 'stakegun_string']],
    recoil: 1, kick: 0.024, shake: 0.024, fovPunch: 1.4,
    altAmmo: { label: 'EXPLODING BOLTS' },
  },
  // The harpoon cannon, beside the Stakegun on key 0: shoulder-fired, 550 damage, no explosion, skewers a line of men
  // onto the wall behind them. Hold R for the grapple hook (`altAmmo`): then fire throws it on its cable and holding reels.
  gaff: {
    ...BASE, id: 'gaff', name: 'GAFF', slot: 0, base: 'stakegun', mode: 'semi', round: 'stake', harpoon: true,
    magSize: 1, reserve: 12, maxReserve: 24, reloadTime: 1.9, drawTime: 0.3,
    interval: 0.5, damage: 550, severMult: 3.2, force: 160, headshotMult: 2,
    penetration: 2.4, bodyCost: 0.3, armorPiercing: true,
    muzzle: 'rifle', tracer: 'heavy',
    ads: { zoom: 0.3, time: 0.24 }, altAmmo: { label: 'GRAPPLE HOOK', hold: 0.3 },
    sounds: [{ id: 'gaff_shot', pitchJitter: 0.03 }],
    reloadFoley: [[0.14, 'stake_reload'], [0.68, 'stakegun_string'], [0.88, 'reload_bolt']], drawSound: 'weapon_draw_heavy',
    recoil: 1.3, kick: 0.042, shake: 0.04, fovPunch: 2.8, killStop: HEAVY_KILL_STOP,
  },
};

/**
 * The Gimlet's under-barrel launcher (its `gimletGl` mod): a 40 mm grenade a pull, single shot, loaded by hand. Not a row of
 * WEAPONS (no key, no unlock): `Weapons` keeps it as a second magazine on the Gimlet and fires it while it is up. Its round is
 * `TUNING.launcher`; `damage` is a direct hit, before the blast.
 */
export const LAUNCHER: WeaponDef = {
  ...BASE, id: 'gimlet', name: 'GIMLET', slot: 1, mode: 'semi', round: 'grenade',
  magSize: 1, reserve: 6, maxReserve: 12, reloadTime: 1.6, drawTime: 0.25,
  interval: 0.4, damage: 60, force: 60,
  muzzle: 'rifle', tracer: 'heavy',
  sounds: [{ id: 'm203_launch', pitchJitter: 0.04 }],
  reloadFoley: [[0.055, 'm203_open'], [0.45, 'm203_seat'], [0.745, 'm203_lock']],
  recoil: 1.4, kick: 0.03, shake: 0.03, fovPunch: 1.4,
};

/**
 * The Bodkin's over-barrel 20 mm smart airburst launcher (its `bodkinOicw` mod): semi-auto 5-round box mag firing
 * high-velocity, flat-arc 20 mm rounds. Explodes on impact by default, or mid-air at a Shift-lased airburst distance
 * (`distance + 1.5 m`) programmed while aiming down the TA/FCS optic.
 */
export const OICW_LAUNCHER: WeaponDef = {
  ...BASE, id: 'bodkin', name: 'BODKIN', slot: 1, mode: 'semi', round: 'grenade',
  magSize: 5, reserve: 15, maxReserve: 30, reloadTime: 1.9, drawTime: 0.25,
  interval: 0.45, damage: 45, severMult: 2.2, force: 50,
  grenade: { speed: 95, gravity: 4.0, life: 6, radius: 4.0, blast: 120 },
  muzzle: 'rifle', tracer: 'heavy',
  sounds: [{ id: 'bodkin_oicw_shot', pitchJitter: 0.03 }],
  reloadFoley: [[0.08, 'reload_mag_out'], [0.55, 'reload_mag_in'], [0.84, 'reload_bolt']],
  // With a round still up there is no handle to draw: the same time, no bolt (viewmodels/models/bodkin.ts `PART20`).
  tacticalReload: { scale: 1, foley: [[0.08, 'reload_mag_out'], [0.62, 'reload_mag_in']] },
  recoil: 1.0, kick: 0.018, shake: 0.02, fovPunch: 1.0,
  ads: { zoom: 0.45, time: 0.18 },
};

if (SLOT4_OLD) WEAPONS.sabot.base = 'autocannon';
if (SLOT8_OLD) {
  // The BUZZSAW's row as it was. With no base and no cache, the PILEDRIVER is never handed out, and families.ts leaves it
  // off key 8, so one the lab's arsenal hands over anyway is never drawn.
  Object.assign(WEAPONS.buzzsaw, {
    name: 'BUZZSAW', magSize: 200, reserve: 400, maxReserve: 800, reloadTime: 2.2, drawTime: 0.34, interval: 0.02, damage: 13,
    spread: 0.008, severMult: 2.2, force: 6, burst: undefined, slow: undefined, impactScale: undefined, muzzle: 'minigun',
    tracer: 'bullet', casing: 'rifle', recoil: 0.5, kick: 0.0009, shake: 0.0035, fovPunch: 0,
  });
  WEAPONS.piledriver.base = undefined;
  WEAPONS.metalstorm.base = undefined;
}
if (LANCE_OLD) {
  Object.assign(WEAPONS.lance, {
    magSize: 4, reserve: 16, maxReserve: 32, interval: 0.35, damage: 420, recoil: 1, kick: 0.05, shake: 0.06, fovPunch: 5,
  });
}

/**
 * Slot order, and inside a slot the order its key steps through: the order of the rows above, so a new family member is
 * placed by where its row goes, after its base.
 */
export const WEAPON_ORDER: readonly WeaponId[] = (Object.keys(WEAPONS) as WeaponId[]).map(id =>
  SLOT4_OLD && id === 'sabot' ? 'autocannon' : SLOT4_OLD && id === 'autocannon' ? 'sabot' : id);
/**
 * The default survival kit: one weapon per key. contracts/loadouts.ts picks the contract's primary; the rest are bought or cached.
 */
export const STARTING_WEAPONS: readonly WeaponId[] = [
  'smg', 'shotgun', 'rivet', 'sword',
];

/**
 * The Bellows (id `autoclave`, weapons/bellows.ts): a shockwave that throws and a draw that carries. Read by the weapon, by
 * the damage model (enemies/damage.ts: its two kinds of hit, told apart by their damage type) and by the host's check.
 */
export const BELLOWS = {
  /** What its hits say made them: the weapon's id, so a kill is the gun's and a co-op claim is checked as a gun's. */
  source: 'autoclave',
  /** The shockwave's hit is a blow, and the draw's (it takes a living body off its feet, limp) a shock that leaves no mark. */
  puntType: 'melee',
  seizeType: 'shock',

  /** The shockwave: a cone this many degrees either side of the aim, this many metres deep, and everything within `near` of the muzzle. */
  coneDeg: 26,
  coneCos: Math.cos((26 * Math.PI) / 180),
  range: 12,
  near: 2.4,
  /** Damage at the muzzle (the row's `damage`), falling to this share of it at the end of the cone. */
  edgeDamage: 0.45,
  /** Newton-seconds on a body at the muzzle (the row's `force`: 19 m/s on an 80 kg man), falling to this share at the end. */
  edgeForce: 0.5,
  /** How far up a thrown body's direction leans, as a share of its speed. */
  lift: 0.42,
  /** Metres per second loose pieces (gibs, organs, debris) leave at. */
  debrisSpeed: 17,
  /**
   * What the shockwave does to the world: five lines (the aim, and four at 60 % of the cone's angle) each knock the first thing
   * they meet within `breakReach` metres as a round of `breakDamage` would: furniture and glass break, a barrel goes off.
   */
  breakDamage: 70,
  breakReach: 7,
  /** The draw: how far it reaches, and how far off the crosshair (degrees) a body can lie and still be taken. */
  grabRange: 16,
  grabConeDeg: 4.5,
  /** Metres from the eye a held body is carried at: where it starts, its least and most, and what one wheel notch moves it. */
  holdDist: 4.2,
  holdMin: 2.3,
  holdMax: 11,
  holdStep: 0.7,
  /**
   * The carry is a spring on the bone it was taken by (`GoreSystem.carry`): this stiffness (1/s², per metre off the hold
   * point) and damping (1/s) give a pull that overshoots a little and settles, and `holdSpeed` is the fastest it moves.
   */
  spring: 95,
  damping: 11,
  holdSpeed: 26,
  /** The rest of the body takes this share of what the spring does to the held bone, and this share of gravity is taken off it. */
  carryShare: 0.6,
  carryFloat: 0.7,
  /** Metres a second a freshly taken body is brought in (or let out) to `holdDist`, until the wheel says otherwise. */
  reel: 7,
  /** Further than this from its hold point for `strainSeconds` (caught behind a wall), a body is let go. */
  strain: 6,
  strainSeconds: 0.6,
  /** A living body may be drawn if its `mass` (enemies/data.ts) is at most this, and it is no boss or machine. Brutes and up are too heavy. */
  liftMass: 0.5,
  /** The damage the draw's hit carries (it is a hit so that co-op's host checks it like any other), and seconds a held living body lies limp. */
  seizeDamage: 1,
  heldLie: 30,
  /** Seconds a living body dropped from the draw lies before it starts up. */
  dropLie: 0.9,

  /** Throwing what is held: newton-seconds along the aim (27 m/s on an 80 kg man), the damage a living body takes, and the kick. */
  launchForce: 2200,
  launchDamage: 60,
  /**
   * A thrown body is a projectile for `bowlSeconds`: a living enemy within `bowlRadius` of it is hit once for `bowlDamage`
   * and knocked off its feet by `bowlForce`.
   */
  bowlSeconds: 1.6,
  bowlRadius: 1.15,
  bowlDamage: 55,
  bowlForce: 750,
  bowlSpeed: 7,
  /** Seconds after a shockwave or a throw before the draw takes hold again. */
  regrab: 0.3,
} as const;

/** True for a living body the Bellows' draw can lift: no boss, no machine, and no heavier than `BELLOWS.liftMass`. */
export function bellowsLifts(e: { isBoss: boolean; machine?: boolean; def?: { mass?: number; machine?: boolean } }): boolean {
  return !e.isBoss && !e.machine && !e.def?.machine && (e.def?.mass ?? 0) <= BELLOWS.liftMass;
}

/** Per-weapon behaviour that does not fit every row of the table. */
export const TUNING = {
  /** Newton-seconds on the struck bone per point of a blast's radial strength. Most of the throw is the radial itself. */
  blastForce: 0.875,
  /** A press stays live this long, so semi-auto weapons fire on the first legal frame. */
  pressBuffer: 0.14,
  /** Delay before an empty magazine starts reloading by itself. */
  autoReloadDelay: 0.14,

  /**
   * The guns can run dry, the player cannot. A gun that empties hands over to the next loaded one, sword kills feed the
   * gun you last held, and every wave break lifts each reserve to a floor. Drops stay the main income.
   */
  ammo: {
    /** Long enough to hear the dry click before the hands move. */
    swapDelay: 0.2,
    /**
     * Which gun takes over, first with ammo wins. Rockets come last: a dry player is usually in close. Weapons that are
     * unlocked by themselves: a family member with a `base` takes its turn straight after it, so it needs no entry here.
     * The autocannon is earned on its own, so it has one.
     */
    fallback: ['buzzsaw', 'smg', 'shotgun', 'judge', 'stakegun', 'kiln', 'sabot', 'autocannon', 'lance', 'rocket', 'sword'] as readonly WeaponId[],
    /** Magazines paid into the last-held gun per sword kill. */
    swordKillMags: 0.5,
    /** Fraction of max reserve every owned gun is lifted to when a wave clears. */
    waveFloor: 0.2,
  },
  rocket: {
    speed: 40, radius: 8, selfDamage: 0.14, playerPush: 27,
    /** Subtle recoil shove opposite the aim (`shoveBack`): gentler grounded than airborne; cancelled by `rocketBooster`. */
    push: 2.2, groundPush: 0.72,
    /** Laser guidance: radians a second the nose turns toward the dot (a 17 m circle at `speed`, so it arcs), and the dot's reach. */
    laserTurn: 2.4, laserRange: 400,
  },
  /**
   * The Rocket's thermobaric warhead (`rocketThermo`): a wide, fast blast. `damage` is its share
   * of the rocket's own at the centre, `radius` its reach (the rocket's is 8), `playerPush` the rocket jump it gives. How
   * its wall travels and throws is EXPLOSIONS.thermoRocket.wave.
   */
  rocketThermo: { damage: 0.9, radius: 13, playerPush: 34 },
  /** Tandem warhead (`rocketTandem`): precursor strips riot shields and all non-boss armour plates inside `precursorRadius` before main shaped charge lands. */
  rocketTandem: {
    precursorDamage: 35,
    precursorRadius: 4.5,
    directMult: 1.35,
    splashMult: 1.0,
    radius: 7.2,
    bossMult: 1.35,
  },
  /** Airburst fuze (`rocketAirburst`): hold fire >= `holdDelay` to dial range (`minRange`..`maxRange` at `dialRate` m/s), release to fire; overhead burst rains shrapnel downward into cover. */
  rocketAirburst: {
    holdDelay: 0.1,
    minRange: 6,
    maxRange: 80,
    dialRate: 28,
    tickStep: 5,
    radius: 9.5,
    shrapnelCount: 16,
    shrapnelDamage: 48,
    shrapnelRange: 14,
  },
  /** Twin-tube rack (`rocketTwin`): dual-tube salvo timings. */
  rocketTwin: {
    magSize: 2,
    interval: 0.22,
    reloadTime: 2.35,
  },
  /**
   * Siege rocket (`rocketSiege`): one oversize rocket made of `ammo` plain ones, muzzle-loaded. `direct` and `blast` are
   * times the row's damage, so the longer tube still counts; `speed` and `turn` are times the row's. `radius` is the plain
   * (and white phosphorus and airburst) warhead's reach; the others have their own.
   */
  rocketSiege: {
    ammo: 3, reserve: 3, maxReserve: 6, reloadTime: 3.3, interval: 0.8,
    speed: 0.55, turn: 0.75, direct: 5, blast: 7,
    radius: 18, thermoRadius: 23, thermoPush: 34, tandemRadius: 14, bunkerRadius: 13, tripwireRadius: 16, hellfireRadius: 1.4,
    /** Bunker buster: how much wall it goes through, and how far past it goes off. */
    maxWallThickness: 6, exitDepth: 1.4,
    /** Tandem: how far its first charge strips plates and shields. */
    precursorRadius: 8,
    /** Airburst: its shrapnel. */
    shrapnelCount: 32, shrapnelDamage: 80, shrapnelRange: 24,
    /** White phosphorus: the cloud's radius, times the plain one's. */
    cloud: 2,
    size: 2.2, scale: 1.25, shake: 0.42, selfDamage: 0.14, playerPush: 38, push: 9, groundPush: 0.5,
  },
  /** Bunker buster (`rocketBunker`): pierces 1 wall up to `maxWallThickness` m, detonates `exitDepth` m on the far side with a tighter, harder shaped blast. */
  rocketBunker: {
    maxWallThickness: 2.8,
    exitDepth: 0.55,
    radius: 5.2,
    damageMult: 1.15,
    directMult: 1.15,
    breachDelay: 0.04,
  },
  /** Recoilless booster (`rocketBooster`): counter-vents launch exhaust behind the shoulder, cancelling `TUNING.rocket.push` completely. */
  rocketBooster: {
    cancelsPush: true,
  },
  /** Tripwire rockets (`rocketTripwire`): sticks to surface, arms after `armTime` s, casts `beamLength` m thin laser tripwire, hard-capped at `maxActive` planted mines. */
  rocketTripwire: {
    armTime: 0.35,
    beamLength: 14,
    triggerRadius: 0.85,
    maxActive: 6,
    lifetime: 90,
    radius: 7.5,
    damageMult: 1.15,
  },
  /**
   * The Quiver. Hold to paint, let go to fire. A mark lands every `paintEvery` on the enemy nearest the crosshair inside
   * `cone` that is in sight and not yet marked; with nobody new in view it stacks on one already marked, a boss or a
   * vehicle first, then the one nearest the crosshair. A press shorter than `paintEvery` leaves no mark and dumb-fires.
   */
  quiver: {
    marks: 4,
    paintEvery: 0.2,
    /** Half-angle around the crosshair, radians, and how far a mark reaches. */
    cone: 0.16,
    range: 150,
    /** After a salvo, before the next press counts. The reload is usually what waits. */
    recover: 0.25,
    /** A missile leaves the tube slow, lights and climbs to `topSpeed`. */
    launchSpeed: 24,
    accel: 80,
    topSpeed: 58,
    /** Radians a second the nose can turn: about a 15 m circle at top speed. */
    turnRate: 3.6,
    /** Seconds of straight flight before it steers, so the four leave in a fan. */
    steerDelay: 0.14,
    /** Radians each tube's missile leaves off the line of the crosshair, outward from the block's centre. */
    fan: 0.05,
    /** Cone of a dumb salvo, fired with no marks, around each tube's own line. */
    dumbSpread: 0.04,
    square: 0.6,
    helixRadius: 0.7,
    helixPitch: 15,
    helixConvergence: 12,
    /**
     * Radians the line a missile steers for swings either side of its mark, side to side and half that up and down. It is
     * the heading's offset, so it is also about how far the heading swings: at 0.22 a low missile dived into the floor.
     */
    weave: 0.1,
    /** Its blast: a third of the ROCKET's reach and most of its punch. Self-damage and push are the ROCKET's. */
    radius: 3.5,
    blastDamage: 90,
    blastScale: 0.6,
    blastShake: 0.022,
    /** How far a missile whose target died looks for another, ahead of it. */
    retargetRange: 45,
    size: 0.6,
  },
  autocannon: {
    speed: 200, radius: 5, bossDamage: 900,
    /** The Sabot's and the autocannon's scope: 20 degrees, half again the 30 it was (owner, 2026-11-15). */
    scopeFov: 20, zoomRate: 16,
    /**
     * Metres a second each shell shoves the player back along the shot: all of it in the air, where it can steer a fall
     * or a jump, `groundPush` of it on the ground and along the ground only.
     */
    push: 7, groundPush: 0.6,
    /** Zoom past which the viewmodel is hidden and the scope overlay reads as up. */
    scopeShowAt: 0.6,
  },
  hellfireRounds: { radius: 2, damageMult: 1.25 },
  shotgun: {
    /** Under this range pellets count as point-blank: more sever, more push. */
    pointBlank: 6, pointBlankSever: 3, pointBlankForce: 6.6,
  },
  /** How many heads it hops to is `headHops` in its row. */
  judge: { ricochetRange: 28, ricochetDamage: 0.8 },
  /**
   * The Lance. Hold R toggles the mode: the beam (blue) or the ball (green). In both a press let go short of a full
   * charge is the tap and a full charge is the big shot. Beam mode taps `rail`, the old gun's full beam, with a plasma burst
   * at every body it strikes (a ball when the cell cannot pay for it), and a full charge is `beam`, two seconds of sustained
   * beam that vaporizes what it touches. Ball mode taps `ball` and a full charge is `giant`. A beam hitting a flying plasma
   * ball triggers `combo`, a massive emerald-cyan plasma detonation. The rules are src/weapons/lance.ts. `minCharge`,
   * `minDamage`, `maxTargets` and `cleave` are the old gun's, which `?lance=old` brings back.
   */
  lance: {
    /** Seconds R must be held to switch between beam and ball modes; releasing sooner reloads. */
    modeHold: 0.3,
    /** Seconds from the start of the charge to full. 1 before the beam and the giant ball. */
    chargeTime: LANCE_OLD ? 0.85 : 1.3,
    /** Below this the trigger release is a fizzle, not a shot. */
    minCharge: 0.22,
    minDamage: 90,
    /** A fully charged shot punches through walls up to this thick, whatever they are made of. Bodies are `maxTargets`. */
    penetration: 1.6,
    /** And through this many of them. */
    walls: 2,
    maxTargets: 24,
    /** A full charge splits this many bodies along the beam. Each costs about 5 ms, so a long line ends in ragdolls. */
    cleave: 3,
    /** A press this short shows and sounds no charge at all, so a tap is clean. The charge starts after it. */
    tapTime: 0.1,
    /** Seconds after a rail shot before the next press counts. A ball waits `interval`. */
    recover: 0.5,
    /** Degrees the view narrows by at full charge. */
    fovPull: 7,
    /**
     * Seconds a beam's FOV punch (the row's `fovPunch` by the stage's `weight`) takes to fall back, on the real clock. It is
     * thrown from the charge's narrowed view, so a full beam opens the view from 83 to 97 degrees in a frame.
     */
    punchTime: 0.2,
    /** Metres a second a rail shot shoves the player back along the shot. */
    push: 2.5,
    /** Shares of the charge it ticks at on the way to full, a capacitor filling for each. */
    marks: [0.3, 0.65],
    /**
     * The charge-up: energy pulled in from `reach` metres round the muzzle, `rate` slivers a second at full (by the charge
     * squared), and the camera's trauma a second at full (`trauma`, cubed in the charge).
     */
    inhale: { reach: 1.4, rate: 420, arcs: 14, trauma: 0.5 },
    /**
     * The tap: a concussion shot. `force` on the body it hits and the blast rings on those beside it floor light bodies
     * and stagger heavy ones (src/enemies/reactions.ts, blast.ts). `radius` and `splash` are its burst, `size` how big it is
     * drawn against the 0.2 m plasma body.
     */
    ball: {
      cost: 1, speed: 80, life: 2, damage: 60, force: 95, severMult: 1, killStop: 0.03,
      radius: 2.2, splash: 40, scale: 0.6, size: 1.3,
      recoil: 0.4, kick: 0.008, shake: 0.008, fovPunch: 0.7,
    },
    /**
     * The beam mode's tap. `cost` is what it takes from the cell, `damage` a share of the row's. `pierce` is how many bodies
     * it goes on through after the first, `walls` how many walls of `penetration` thickness, `cleave` how many kills it
     * splits. `burst` is the radius of the plasma burst at each body it strikes and `burstDamage` its centre. `weight` scales
     * kick, shake, recoil and the wait after; `width` and `linger` are the line. `pierces` is armour: plates and a carried
     * shield do not stop it, as they do not stop the Sabot's dart.
     */
    rail: { cost: 3, damage: 1, pierce: 31, walls: 2, cleave: 3, pierces: true, burst: 2.8, burstDamage: 160, weight: 1, width: 0.13, linger: 0.95 },
    /**
     * The beam mode's full charge, an Orbital Lance from the hip: `seconds` of beam down the aim, wherever it is turned.
     * It stops at walls. Every body within `radius` of the line takes `dps` (on the perks' damage) in ticks of `tick`, dies
     * vaporized, or burns for `burn` seconds if it lives. The cell pays `cost` over the beam, so it is never empty mid-beam.
     * The player is shoved back at `push` m/s², the camera takes `trauma` a second, and the next press waits `recover`.
     * `width` and `sheath` are the metres across of its drawn core and the glow round it, times `thick` as it leaves the
     * gun, narrowing to `thin` at its end as it runs out (`beamGirth`). Drawn twice as wide on 2026-11-16 (was 0.4 and 0.6,
     * owner: a massive beam); `radius`, what it strikes, is as it was, and already about the width of the core as it leaves.
     */
    beam: {
      // `trauma` is the shake held all the duration at full power (a level: trauma is a max, not a sum). `width` and `sheath` are the
      // core's and the glow's widths, drawn only: `radius` is what it strikes. Doubled from 1 s to 2 s so the charge pays off.
      cost: 6, seconds: 2, dps: 3000, tick: 0.05, radius: 0.45, range: 400, burn: 6, push: 4.5, trauma: 0.62, recover: 0.35,
      width: 1.15, sheath: 2.4, thick: 2.2, thin: 0.12,
    },
    /**
     * The ball mode's full charge: a slow ball of `size` metres across that bursts on whatever it touches, or at the end
     * of `life`, in a plasma blast of `blast` metres and `damage` at its centre. Its kills are vaporized.
     */
    giant: {
      cost: 4, speed: 15, life: 6, size: 1.4, blast: 10, damage: 900, scale: 2.2, shake: 0.4, playerPush: 16, selfDamage: 0.2,
      recoil: 1.6, kick: 0.09, shakeFire: 0.12, fovPunch: 6, recover: 0.7,
    },
    /**
     * Beam + flying plasma ball combo detonation: far larger than either shot alone, vaporizing everything caught in the
     * core. `hitRadius` is the catch distance around a rail line (sustained beams add their own beam radius on top).
     */
    combo: {
      radius: 16, damage: 1400, hitRadius: 2.2, scale: 2.8, shake: 0.75, playerPush: 20, selfDamage: 0.15,
    },
    /** A full beam's first flash is this many times its width, for a tenth of a second. */
    sheath: 3.5,
    /**
     * A full beam strikes this many bodies a frame and carries on from the last of them the next, and splits `cleave` of
     * its kills a frame, so a line of twenty dies over seven frames inside the hit-stop and not in one long frame.
     */
    sweep: { perFrame: 3, cleave: 1 },
    /**
     * The bursts go off `first` after the shot and `gap` apart, nearest first, on the world clock, and no more than
     * `perFrame` in one frame, so a long line is a ripple and never one frame's work. `max` is the pool.
     */
    chain: { first: 0.04, gap: 0.035, perFrame: 2, max: 32, scale: 0.8, shake: 0.014 },
  },
  /** The rotary cannon's barrels. `?slot8=old` puts the spin times and `moveSpeed` back as the BUZZSAW had them. */
  buzzsaw: {
    spinUp: SLOT8_OLD ? 0.55 : 0.7, spinDown: SLOT8_OLD ? 0.85 : 1.1,
    /** Below this spin the barrels turn but nothing leaves them. */
    fireAt: 0.8,
    /** The fire rate climbs from this fraction of full over the rest of the spin. */
    minRate: 0.45,
    /** Ground speed cap while the barrels turn and nothing leaves them, as a fraction of MOVE.runSpeed. Firing is the row's `slow`. */
    moveSpeed: SLOT8_OLD ? 0.62 : 0.8,
  },
  /**
   * How a gun's `slow` comes on and goes, for every gun that has one: see src/weapons/handling.ts. The cap eases in at
   * `rise` a second from the first round and out at `fall` once `hold` has passed with none.
   */
  handling: {
    rise: 9, fall: 4, hold: 0.16,
    /** Past this many times run speed the player was thrown or earned it: a pad, a blast, a slide hop. The gun leaves that alone. */
    leave: 1.5,
    /**
     * Speed a move left under `leave` (a dash ends at 13 m/s, a dash-jump at 18) bleeds down to the cap this many m/s a
     * second, net of what the legs give back, rather than being cut the frame the move ends: 13 to the cannon's cap in a
     * fifth of a second, 18 in four tenths.
     */
    carry: 30,
  },
  /**
   * Aim down sights, on every gun with an `ads` in its row: shares of the hip-fire value while fully aimed. `speed` is of run
   * speed, a walk, held by the same clamp as a heavy gun's slowdown (handling.ts). `sensitivity` is the setting's default.
   */
  ads: { spread: 0.35, recoil: 0.55, climb: 0.6, speed: 0.45, sensitivity: 0.8 },
  /** What every cannon round's burst shares. Its radius, fragments and size are on the round: `WeaponDef.burst`. */
  burst: {
    /** Push of a fragment, newton-seconds. */
    force: 8,
    /** First-game shake at the burst, fading to nothing `shakeRange` metres from the eye. */
    shake: 0.008, shakeRange: 7,
  },
  kiln: {
    speed: 26, life: 0.5, drag: 1.6, startRadius: 0.16, endRadius: 1.05,
    burnSeconds: 4,
  },
  /**
   * The Kiln's own stream: burning liquid, not the Burner's rising fire (which keeps `kiln` above). A glob leaves at `speed`,
   * slows by `drag` and falls by `gravity`, so a flat shot from the eye lands about 11 m out and a lob reaches about 20.
   * `life` is long enough for any lob to come down. It touches bodies as a ball growing from `radius[0]` to `radius[1]`. Where it lands it feeds a patch.
   */
  napalm: {
    speed: 24, drag: 0.9, gravity: -10, life: 2.2, radius: [0.2, 0.55],
    /** A man the stream itself hits is coated, and burns this long. One who walks through a patch burns `burnSeconds`. */
    coatSeconds: 8,
    /** Side to side and up and down, metres a second, so the hose sways a little even held still. */
    wobble: 0.45,
    patch: {
      /** Seconds a patch burns after the last glob that fed it, the last `fade` of them dying down. */
      life: 7, fade: 2,
      /** Pooled. A full pool puts out the oldest. */
      max: 64,
      /** A glob landing this close to a patch on the same surface feeds it, growing it by `grow` up to `maxRadius`. */
      merge: 0.9, radius: 0.55, grow: 0.06, maxRadius: 1.5,
      /** Seconds between checks for men standing in it. */
      tick: 0.25,
    },
  },
  stake: {
    speed: 120, gravity: 7, stuckSeconds: 24, maxStuck: 40,
    /** Gore drags a pinned bone at 26 m/s for 0.3 s. Past that it would hang off the wall on nothing. */
    pinReach: 7.5,
    /**
     * The exploding bolt (right click). It sticks in what it hits, a wall, the floor or a man, and goes with him, alive or
     * dead, for `fuse` seconds, beeping at each of `beeps` (seconds after it stuck) and blinking, then goes off as a
     * grenade does. `direct` is what the bolt itself does to the man it sticks in, little, so he lives to run to his friends.
     */
    bomb: { fuse: 1.1, beeps: [0, 0.45, 0.75, 0.95], radius: 5.5, damage: 170, direct: 25, force: 20 },
  },
  /**
   * A Raufoss round: it stops on the first thing it strikes and bursts there (`burst`, fragments to anyone else close), the
   * body it struck taking `direct` times the round, then `pellets` fragments go on out of the far side in a cone of `cone`
   * radians: through the cover it struck, up to `wall` metres of it, or out of the back of the man. Each pellet is `share`
   * of the round, up to `range` metres. The Piledriver's, on R held; the Crucible sells it for the Sabot.
   */
  raufoss: {
    direct: 1.25, burst: { radius: 1.3, damage: 22, sound: 'raufoss_detonation' },
    pellets: 4, share: 0.4, cone: 0.09, range: 30, wall: 1.2, force: 14,
  },
  /**
   * The Gimlet's launcher grenade: it leaves at `speed` and falls at `gravity`, so a flat shot from the eye lands about 30 m out
   * and one aimed 10 degrees up about 100, and goes off on whatever it touches: `blast` inside `radius`, as a hand grenade's
   * (EXPLOSIONS.grenade), smaller.
   */
  launcher: { speed: 55, gravity: 9.8, life: 8, radius: 5.5, blast: 170 },
  /**
   * Bodkin 20 mm OICW smart airburst launcher (`bodkinOicw`): tapping Shift while ADS lases the surface under the
   * crosshair and locks `distance + offset` metres so the round clears cover and bursts right behind it.
   */
  oicw: {
    offset: 1.5, minRange: 4, maxRange: 160, clearTolerance: 0.8,
    shrapnelRadius: 5.5, shrapnelDamage: 48, shrapnelMaxTargets: 10,
  },
  grenade: {
    fuse: 2.6, throwSpeed: 25, throwUp: 6.5, inherit: 0.75, gravity: -22, restitution: 0.42, friction: 0.72,
    radius: 7, damage: 190, start: 3, max: 6, cookSound: 0.8,
  },
  /**
   * Satchel Charges: heavy canvas-wrapped demolition charges lobbed in a weighty arc (`speed`, `gravity`, `lobUp`).
   * Always stick to walls, structures, vehicles, or enemies and await RMB remote clacker detonation for a massive
   * structural demolition blast (`radius` 10.5 m, `blast` 420, `source: 'satchel'`). A planted charge goes with what it is
   * on (hold.ts). `maxOut` is the most charges out at once, flying or planted: one more is not thrown until some are set off.
   * `wreck`: what walls take the plain satchel for (world/destructionMaterials.ts). The demolition charge is 'satchel' to them.
   */
  satchel: {
    speed: 19, gravity: 22, lobUp: 3.5, life: 14, radius: 10.5, blast: 420,
    scale: 1.55, shake: 0.14, selfDamage: 0.35, playerPush: 24, beepInterval: 1.1, maxOut: 16, wreck: 'satchel_light',
  },
  /**
   * Shoulder-Fired 105mm Howitzer: massive high-velocity recoilless artillery shell with gentle long-range ballistic arc,
   * supersonic vapor rings (`trail: 'howitzer'`), finisher-class detonation (`radius` 13.5 m, `blast` 680), and heavy shove.
   */
  howitzer: {
    speed: 195, gravity: 6.5, damage: 580, blast: 680, radius: 13.5,
    kind: 'howitzer' as ExplosionKind, blastScale: 1.65, blastShake: 0.85,
    selfDamage: 0.25, playerPush: 18, size: 2.2, push: 6.5, groundPush: 0.55,
  },
} as const;

/** Instakill values are for grunts. A boss takes a heavy hit, never the end of the fight: the host applies this to every hit, its own and a guest's. */
export const bossHit = (boss: boolean, amount: number, bossDamage?: number): number =>
  boss ? (bossDamage !== undefined ? bossDamage : amount >= 9999 ? TUNING.autocannon.bossDamage : amount) : amount;

// ---------------------------------------------------------------------------------------------
// Sword
// ---------------------------------------------------------------------------------------------

export interface SwingDef {
  move: SwordMove;
  seconds: number;
  /** Damage multiplier on the base 75. */
  mult: number;
  /** Direction the blade travels across the screen, in camera axes (x right, y up). The cut plane contains it. */
  sweep: readonly [number, number];
  shake: number;
  /** Hit-stop for connecting and for killing. */
  hitStop: number;
  killStop: number;
  kick: readonly [number, number, number];
  /** Share of the swing before the blow lands (MeleeSwing.impact). Unset: on the click. */
  impact?: number;
  /** Camera lean during the load, pitch, yaw, roll, radians (MeleeSwing.lean). Unset: none. */
  lean?: readonly [number, number, number];
  /** Extra layered sound on the swing itself, on a hit or not. */
  extra: string | null;
  /** Extra forward reach bought by the longer swings. */
  fov: number;
}

export const SWORD = {
  reach: 5,
  /** Half-arc in radians. 120 degrees total as in the first game. */
  halfArc: Math.PI / 3,
  /** Start-to-start, as in the first game. */
  comboWindow: 0.7,
  /** Clicks and RMB presses stay live this long while a swing plays. */
  buffer: 0.22,
  /** Fraction of the swing during which anything crossing the arc still gets cut. */
  liveFraction: 0.65,
  chain: [
    { move: 'light1', seconds: 0.19, impact: 0.14, mult: 0.36, sweep: [-0.3, -1], shake: 0.01, hitStop: 0.03, killStop: 0.05, lean: [0.0052, -0.0052, -0.0052], kick: [-0.0157, 0.0087, 0.0087], extra: null, fov: 0 },
    { move: 'light2', seconds: 0.22, impact: 0.14, mult: 0.40, sweep: [0.8, 0.6], shake: 0.012, hitStop: 0.035, killStop: 0.06, lean: [-0.0052, 0.0052, 0.0052], kick: [0.0122, -0.014, -0.0105], extra: null, fov: 0.6 },
    { move: 'light3', seconds: 0.26, impact: 0.18, mult: 0.48, sweep: [-1, 0.06], shake: 0.016, hitStop: 0.05, killStop: 0.085, lean: [0, -0.0105, -0.0087], kick: [-0.0035, 0.0314, 0.0209], extra: 'sword_hit2', fov: 1.6 },
  ] as readonly SwingDef[],
  lunge: {
    /** Targets out to here pull the player in. */
    range: 10,
    /** Cos of the lock-on cone. */
    cone: 0.9,
    /** A short dash: the player's own is 34 m/s for 0.14 s. This covers the gap from the edge of `range` to sword reach. */
    speed: 30,
    seconds: 0.16,
    /** Leaves this much gap in front of the target. */
    stopShort: 1.5,
  },
  /** The guard: right click held past the stab. The stab, the dashes and the combo moves are KATANA in melee/data.ts. */
  windup: {
    /** The guard parries for this long after it comes up. */
    parryWindow: 0.24,
    /** Cos of the block cone. */
    cone: 0.35,
    parryDamage: 3,
  },
  quickMelee: { recover: 0.1 },
} as const;

// ---------------------------------------------------------------------------------------------
// Explosions
// ---------------------------------------------------------------------------------------------

export interface ExplosionDef {
  /** First-game shake intensity at the blast. */
  shake: number;
  /** Shake fades to nothing this far outside the blast radius. */
  shakeRange: number;
  sounds: readonly SoundLayer[];
  /** Damage at the edge as a fraction of the centre. The first game's 0.5. */
  edgeDamage: number;
  /** Fraction of damage reaching the player from their own blast. */
  selfDamage: number;
  /** Absolute cap on self-damage, so a huge strike cannot one-shot its caller. */
  selfCap: number;
  /** Player launch speed at the centre, when the spec does not set one. */
  playerPush: number;
  /** Radial strength per metre of radius. Newton-seconds on each body of a chain: about 0.13 m/s on a whole body per point. */
  impulse: number;
  /** Damage dealt to enemies by an enemy-team blast of this kind. */
  friendlyFire: number;
  /** Skips line-of-sight checks. */
  ignoresCover: boolean;
  /** Near-player post effects. */
  flash: number;
  fovPunch: number;
  /** How much of `playerPush` is gone at the edge of the radius, 0 to 1. Unset: 0.65. A wide blast needs more, or it throws a bystander. */
  pushFall?: number;
  /** Skip both near-blast and kill hit-stop so chains and fast pressure fronts run uninterrupted. */
  noKillStop?: boolean;
  /** Its pressure wave travels: bodies are struck and thrown as the wall reaches them (weapons/pressure.ts). */
  wave?: WaveDef;
}

/**
 * A blast wave that travels, for the blasts that are mostly air: a thermobaric rocket, a fuel-air bomb. The drawn wall
 * (fx/layers/shockwall.ts, `SHOCK_WALLS` in fx/recipes/explosions.ts) leaves at the same `speed`.
 */
export interface WaveDef {
  /** Metres a second the wall travels. */
  speed: number;
  /** How far the wall still throws what lies loose, in blast radii. Damage stops at the radius. */
  reach: number;
  /** The throw falls off as a blast this many radii wide would, so a body at the edge still leaves the ground. */
  flat: number;
  /** Multiplies the ceilings on how fast a blast may throw a body (10 m/s for a ragdoll, 16 for debris). */
  top: number;
  /** Heard, unplaced, when the wall reaches the player. */
  arrive?: readonly SoundLayer[];
}

const BLAST: ExplosionDef = {
  shake: 0.06, shakeRange: 34, sounds: [{ id: 'rocket_explosion', pitchJitter: 0.05 }],
  edgeDamage: 0.5, selfDamage: 0.5, selfCap: 60, playerPush: 12, impulse: 12, friendlyFire: 0.5, ignoresCover: false, flash: 0.16, fovPunch: 2.4,
};

/** How a shaped charge treats armour. Only a body with a plate left is armoured, and anything else takes the blast as written. */
export interface ShapedCharge {
  /** Multiplies a direct hit on armour, which also goes through the plates as if they were not there. */
  direct: number;
  /** Multiplies its splash on armour. A jet punches through what it strikes, and has little left for what stands beside it. */
  splash: number;
  /** Most its splash can count for on armour before that, so the autocannon's instakill is a number there. */
  most: number;
}

export const SHAPED_CHARGE: Partial<Record<ExplosionKind, ShapedCharge>> = {
  rocket: { direct: 2, splash: 0.4, most: 300 },
  // Big enough that what stands beside it feels it through the plate as well.
  siege: { direct: 2, splash: 0.6, most: 910 },
  shell: { direct: 2, splash: 0.35, most: 300 },
};

export const EXPLOSIONS: Record<ExplosionKind, ExplosionDef> = {
  rocket: { ...BLAST, selfDamage: TUNING.rocket.selfDamage, selfCap: 16, playerPush: TUNING.rocket.playerPush },
  // The siege rocket: heard as one long low blow, and it hurts the hand that fires it at its own feet.
  siege: {
    ...BLAST, shake: 0.42, shakeRange: 95, edgeDamage: 0.4, selfDamage: TUNING.rocketSiege.selfDamage, selfCap: 45,
    playerPush: TUNING.rocketSiege.playerPush, pushFall: 1, impulse: 15, flash: 0.4, fovPunch: 7,
    sounds: [
      { id: 'hellfire_rocket_blast', volume: 1, pitch: 0.7 },
      { id: 'tank_cannon', volume: 0.9, pitch: 0.6 },
      { id: 'explosion_debris', volume: 0.9, pitch: 0.8 },
    ],
  },
  grenade: {
    ...BLAST, shake: 0.07, selfDamage: 0.45, selfCap: 70, playerPush: 18,
    sounds: [{ id: 'grenade_explode', pitchJitter: 0.05 }],
  },
  hellfire: {
    ...BLAST, shake: 0.24, shakeRange: 70, selfDamage: 0.14, selfCap: 20, playerPush: 34, impulse: 15,
    sounds: [{ id: 'hellfire_rocket_blast' }], flash: 0.4, fovPunch: 7,
  },
  hellfireBullet: {
    ...BLAST, shake: 0.012, shakeRange: 16, selfDamage: 0, selfCap: 0, playerPush: 0, impulse: 5,
    sounds: [{ id: 'hellfirebullet_explode', volume: 0.6, pitchJitter: 0.08 }], flash: 0, fovPunch: 0,
  },
  shell: {
    ...BLAST, shake: 0.03, shakeRange: 30, selfDamage: 0, selfCap: 0, playerPush: 8, impulse: 9,
    sounds: [{ id: '30mmshell_explode', pitchJitter: 0.04 }], flash: 0.1, fovPunch: 1.2,
  },
  plasma: {
    ...BLAST, shake: 0.03, shakeRange: 22, selfDamage: 0.3, selfCap: 30, playerPush: 10, impulse: 9,
    sounds: [{ id: 'explosion_small', pitch: 1.2 }], flash: 0.08, fovPunch: 1,
  },
  // Drawn only (callins/orbital.ts): the damage and the feel of the Orbital Lance going off are that file's.
  orbital: { ...BLAST, shake: 0, selfDamage: 0, selfCap: 0, playerPush: 0, sounds: [], flash: 0, fovPunch: 0, noKillStop: true },
  // The Lance's: a plasma ball's splash, and the burst a beam leaves at every body it strikes. Twenty can go off inside a
  // second, so it is quiet on the camera: no flash, no FOV punch, no hit-stop of its own. Its size is on the spec. A ball
  // let off at arm's length stings and does not throw the player; a beam's bursts set their own share to nothing.
  plasmaBurst: {
    ...BLAST, shake: 0.02, shakeRange: 18, selfDamage: 0.15, selfCap: 6, playerPush: 0, impulse: 10,
    sounds: [{ id: 'plasma_burst', pitchJitter: 0.1 }], flash: 0, fovPunch: 0, noKillStop: true,
  },
  // Lance beam hitting a plasma ball in flight: massive emerald-cyan combo detonation.
  lanceCombo: {
    ...BLAST, shake: 0.75, shakeRange: 90, edgeDamage: 0.45, selfDamage: 0.15, selfCap: 35, playerPush: 20, impulse: 24,
    sounds: [{ id: 'lance_combo' }], flash: 0.48, fovPunch: 7.5,
  },
  lanceComboSticky: {
    ...BLAST, shake: 0.68, shakeRange: 85, edgeDamage: 0.48, selfDamage: 0.15, selfCap: 30, playerPush: 18, impulse: 22,
    sounds: [{ id: 'lance_combo', pitch: 1.14 }, { id: 'lance_plasma', pitch: 1.45, volume: 0.8 }], flash: 0.42, fovPunch: 6.5,
  },
  lanceComboArc: {
    ...BLAST, shake: 0.65, shakeRange: 85, edgeDamage: 0.45, selfDamage: 0.15, selfCap: 28, playerPush: 16, impulse: 20,
    sounds: [{ id: 'lance_combo', pitch: 1.24 }, { id: 'lance_arc', pitch: 0.9 }], flash: 0.46, fovPunch: 6.5,
  },
  lanceComboImplosion: {
    ...BLAST, shake: 0.85, shakeRange: 95, edgeDamage: 0.5, selfDamage: 0.15, selfCap: 35, playerPush: 24, impulse: 28,
    sounds: [{ id: 'lance_combo', pitch: 0.78 }, { id: 'lance_implode_pop', pitch: 0.7 }], flash: 0.54, fovPunch: 8.5,
  },
  enemy: { ...BLAST, selfDamage: 1, selfCap: 999, playerPush: 16, flash: 0.2 },
  barrel: {
    ...BLAST, shake: 0.09, shakeRange: 40, selfDamage: 0.6, selfCap: 80, playerPush: 22,
    sounds: [{ id: 'explosion_barrel', pitchJitter: 0.06 }, { id: 'explosion_debris' }],
  },
  finisher: {
    ...BLAST, shake: 0.15, shakeRange: 30, selfDamage: 0, selfCap: 0, playerPush: 0, impulse: 14,
    sounds: [{ id: 'rocket_explosion' }], flash: 0, fovPunch: 3.5,
  },
  howitzer: {
    ...BLAST, shake: 0.15, shakeRange: 30, selfDamage: 0, selfCap: 0, playerPush: 0, impulse: 14,
    sounds: [{ id: 'rocket_explosion' }], flash: 0, fovPunch: 3.5,
  },
  thermobaric: {
    ...BLAST, shake: 2.4, shakeRange: 140, edgeDamage: 0.55, selfDamage: 0, selfCap: 0, playerPush: 28, impulse: 24,
    sounds: [
      { id: 'hellfire_rocket_blast', volume: 1.0, pitch: 0.72 },
      { id: 'rocket_explosion', volume: 0.95, pitch: 0.62 },
      { id: 'tank_cannon', volume: 0.9, pitch: 0.7 },
    ],
    flash: 0.55, fovPunch: 8.5, noKillStop: true,
    // The 48 m bomb reaches the edge in 140 ms and throws loose objects out to 72 m.
    wave: {
      speed: THERMOBARIC_SPEED, reach: 1.5, flat: 1.6, top: 1.8,
      arrive: [{ id: 'explosion_distant', volume: 0.9, pitch: 0.8 }, { id: 'stomp_impact', volume: 0.9, pitch: 0.45 }],
    },
  },
  // The pressure front crosses 13 m in 38 ms. Bodies fly at up to 17 m/s, loose objects out to 1.45 radii.
  // The crack at ignition is followed by a thump as the wall passes the player.
  thermoRocket: {
    ...BLAST, shake: 0.1, shakeRange: 44, edgeDamage: 0.45, selfDamage: TUNING.rocket.selfDamage, selfCap: 16,
    playerPush: TUNING.rocketThermo.playerPush, impulse: 14, flash: 0.12, fovPunch: 3.4, noKillStop: true,
    sounds: [
      { id: 'autocannon_blast', volume: 1, pitch: 0.72, pitchJitter: 0.03 },
      { id: 'tank_cannon', volume: 0.7, pitch: 1.05 },
      { id: 'stomp_impact', volume: 0.9, pitch: 0.55 },
    ],
    wave: {
      speed: THERMOBARIC_SPEED, reach: 1.45, flat: 1.4, top: 1.7,
      arrive: [{ id: 'stomp_impact', volume: 0.8, pitch: 0.48 }, { id: 'launcher_thump', volume: 0.6, pitch: 0.55 }],
    },
  },
  nuke: {
    ...BLAST, shake: 0.5, shakeRange: 400, edgeDamage: 1, selfDamage: 0, selfCap: 0, playerPush: 0,
    impulse: 20, sounds: [{ id: 'nuke_blast' }], ignoresCover: true, flash: 1, fovPunch: 12,
  },
  acid: {
    ...BLAST, shake: 0.025, shakeRange: 18, edgeDamage: 0.4, selfDamage: 0.85, selfCap: 24, playerPush: 2,
    impulse: 4, friendlyFire: 0.75,
    sounds: [{ id: 'gore_splat', volume: 0.9, pitch: 0.82 }, { id: 'organ_splat', volume: 0.7, pitch: 1.1 }],
    flash: 0.06, fovPunch: 0.6,
  },
};

/**
 * Penetration, for every round that has a budget: hitscan through Combat.playerRay, projectiles through Projectiles.step.
 * A budget is meters of concrete. A wall costs its measured thickness times its surface's factor, a body costs `body`
 * (or the round's own `bodyCost`), and the round's damage falls with the budget it has left.
 *
 * The Lance does not pay by the meter. It is on the older per-wall rule (`TUNING.lance.walls`), where none of the costs
 * below apply: see `Budget.walls` in penetration.ts.
 */
export const PENETRATION = {
  /** Budget one body costs, unless the round says otherwise. */
  body: 0.4,
  /** A body whose armour or shield blocked the round costs this many times more. */
  blocked: 2,
  /** Cost per meter by surface. Infinity never lets a round through. */
  surface: {
    concrete: 1, metal: 1.5, grate: 0.3, dirt: 1.2, glass: 0.2, flesh: 0.5, armor: 2, energy: Infinity, lava: Infinity,
  } as Record<SurfaceKind, number>,
  /** Spacing of the probes that look for the far side of a wall. Two walls closer together than this count as one. */
  step: 0.15,
  /** No single wall thicker than this is ever passed, whatever the budget. Also the cap on probes per wall. */
  maxWall: 3,
  /** Share of its damage a round keeps when its budget is all but spent. With the budget untouched it keeps all of it. */
  keep: 0.55,
  /** How far past a body the exit spray starts. */
  bodyDepth: 0.35,
} as const;

/** Spelled out so a hit never builds a string. */
export const SURFACE_SOUND: Record<SurfaceKind, string> = {
  concrete: 'impact_concrete', metal: 'impact_metal', grate: 'impact_grate', dirt: 'impact_dirt', glass: 'impact_glass',
  flesh: 'impact_flesh', armor: 'impact_armor', energy: 'impact_energy', lava: 'impact_lava',
};

/**
 * How a finish sounds: the nearest recorded material (`as`, the `impact_<round>_<material>` packs and SURFACE_SOUND), pitched, with a
 * second sound over it where one gives it away. `as` is also what its dust and its far side count as.
 */
export const FINISH: Record<Finish, { as: 'concrete' | 'metal' | 'dirt'; pack?: 'wood'; pitch: number; volume: number; also?: string; alsoPitch?: number }> = {
  wood: { as: 'dirt', pack: 'wood', pitch: 1, volume: 1 },
  drywall: { as: 'concrete', pitch: 1, volume: 1 },
  stone: { as: 'concrete', pitch: 1.12, volume: 1 },
  plaster: { as: 'concrete', pitch: 0.86, volume: 0.9 },
  carpet: { as: 'dirt', pitch: 0.8, volume: 0.7 },
  sheet: { as: 'metal', pitch: 0.8, volume: 0.95 },
  electronics: { as: 'metal', pitch: 1.45, volume: 0.7, also: 'electric_zap', alsoPitch: 1.6 },
  paper: { as: 'dirt', pitch: 1.5, volume: 0.75 },
  upholstery: { as: 'dirt', pitch: 0.66, volume: 0.8 },
  car: { as: 'metal', pitch: 0.66, volume: 1.05 },
};

/** The plain surface under a finish. */
export const under = (s: ImpactSurface): SurfaceKind => (s in FINISH ? FINISH[s as Finish].as : (s as SurfaceKind));

/** Hit-stop by event, seconds of frozen world. Tiny on purpose: 30 ms reads as a punch, 100 ms as a stumble. */
export const HIT_STOP = {
  /** The accidental one-frame freeze from the first game's non-lethal headshot, now on every headshot. */
  headshot: 0,
  headshotKill: 0.025,
  /** A limb coming off a target that lives. Buzzsaw shredding leans on minGap to stay a rhythm. */
  sever: 0,
  shotgunKill: 0.03,
  shotgunPointBlank: 0.045,
  heavyKill: 0.05,
  judgeHeadshot: 0.075,
  stakeKill: 0.05,
  lanceKill: 0.05,
  lancePerExtraKill: 0.018,
  lanceMax: 0.14,
  /** A full beam that struck any body at all. Each kill adds `lancePerExtraKill`, up to `lanceMax`. */
  lanceShot: 0.06,
  explosionNear: 0.04,
  explosionKills: 0.012,
  explosionMax: 0.09,
  parry: 0.09,
  /** Shortest gap between two stops, so an SMG burst does not turn into a stutter. */
  minGap: 0.09,
} as const;

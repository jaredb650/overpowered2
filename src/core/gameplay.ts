/**
 * Gameplay contracts: weapons, combat, enemies, waves, progression, HUD.
 * Extends Ctx and GameEvents from contracts.ts by module augmentation.
 *
 * As in contracts.ts, a system owner may add to its own interface. Changing an existing signature
 * means updating every caller.
 */
import type { Blow } from '../enemies/outpost/overtime/bosses/duel/numbers';
import type { BlowMet } from '../weapons/melee/bladeGuard';
import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GoreRegion } from '../characters/rig';
import type { ContractDef } from '../contracts/data';
import type { Flight } from '../vehicles/flight';
import type { HelixSpec } from '../weapons/helix';
import type { HeSpec, SpallSpec } from '../weapons/auger';
import type { IncomingGrenade, ThrowbackResult } from '../weapons/throwback';
import type { ExecHands } from '../weapons/viewmodels/execution';
import type { AmmoLoad, BurnKind, CharacterInstance, DamageInfo, DamageType, ExplosionKind, GameSystem, MuzzleKind, SurfaceKind, TracerKind } from './contracts';

// ---------------------------------------------------------------------------------------------
// Weapons and combat
// ---------------------------------------------------------------------------------------------

export type WeaponId =
  | 'smg' | 'shotgun' | 'rocket' | 'autocannon' | 'sword'
  | 'judge' | 'lance' | 'buzzsaw' | 'kiln' | 'stakegun'
  // Family members: they share a slot key with a base weapon. See src/weapons/families.ts.
  | 'harrow' | 'rivet' | 'sabot' | 'quiver' | 'thresher'
  // Key 5 beside the sword: knife, crowbar, shovel, baton. Swung by the same code, src/weapons/melee.
  | 'fists' | 'knife' | 'crowbar' | 'shovel' | 'baton'
  // The heavy machine gun and stacked-barrel volley gun beside the rotary cannon on key 8.
  | 'piledriver' | 'metalstorm'
  // The double-barrel on key 2 and the heavy pistol on key 6 (docs/proposals/weapons-update.md section 8), and the machine
  // pistol with the smart aim beside it (section 14).
  | 'deuce' | 'ultramag' | 'autoraffica' | 'tacker' | 'sprig'
  // The carbine on key 1, between the SMG and the Harrow (docs/proposals/weapons-update.md section 11).
  | 'gimlet' | 'awl'
  // The light machine gun on key 1, after the Harrow: a belt-fed box of 100.
  | 'flail'
  // The Milkor MGL 6-shot 40mm revolving grenade launcher on key 3, beside the Rocket and Quiver.
  | 'mgl'
  // Throw-and-stick demolition satchel charges with remote RMB clacker on key 3.
  | 'satchel'
  // Shoulder-fired 105mm recoilless artillery howitzer on key 3.
  | 'howitzer'
  // Weapons wishlist (docs/proposals/weapons-wishlist.md): semi-auto combat shotgun (key 2), flechette bullpup (key 1),
  // the Bellows (key 7; its id is the old microwave gun's), and harpoon cannon (key 0).
  | 'billhook' | 'bodkin' | 'autoclave' | 'gaff'
  // AN-94-inspired hyperburst assault rifle on key 1 (2-round 1,800 RPM zero-climb opener -> 600 RPM auto).
  | 'shear'
  // The giga pump shotgun (KS-23 inspired) on key 2, after the Billhook: four fat shells, a slow pump, bodies thrown hard up close.
  | 'mattock'
  // The second bolt-action rifle on key 4, after the Awl: iron sights, five rounds from a strip, a bayonet mod
  // (docs/proposals/furrow-rifle.md).
  | 'furrow'
  // The 20 mm anti-tank rifle on key 4 after the Furrow (docs/proposals/auger.md): a solid shot that throws a cone of fragments
  // out of every body and wall it leaves.
  | 'auger'
  // Giant two-handed Highland Claymore greatsword on key 5 beside the katana: slower, wider arcs, heavier damage, instant chop apart.
  | 'greatsword';

/**
 * A weapon mod (src/weapons/mods.ts): the SMG's suppressor, the Harrow's red dot and ACOG, the Sabot's Raufoss rounds, the
 * Gimlet's ACOG, red dot, suppressor and under-barrel launcher, and AP and HP rounds for the SMG, the rifles and the pistols.
 */
export type ModId = 'awlAcog' | 'awlCan' | 'awlAp' | 'awlHp' | 'suppressor' | 'reddot' | 'raufoss' | 'harrowAcog' | 'gimletAcog' | 'gimletDot' | 'gimletCan' | 'gimletGl'
  // The heavy guns' mods: the Trommel's 12 mm rechamber, ammo backpack, overdrive motor and spiderweb sight, and the Sabot's muzzle brake.
  | 'trommel12' | 'trommelPack' | 'trommelMotor' | 'trommelSight' | 'trommelGear' | 'trommelTracer' | 'trommelTwin' | 'trommelHolo' | 'trommelAp' | 'sabotBrake'
  // The Ultramag's suppressor, reflex sight, laser module, extended magazine, compensator, lightened slide, hair trigger and Hyper Mag rebarrel.
  | 'ultramagCan' | 'ultramagDot' | 'ultramagLam' | 'ultramagMag' | 'ultramagComp' | 'ultramagSlide' | 'ultramagTrigger' | 'ultramagHyper'
  // The Deuce's quad barrels and speed loader, the pump's choke, the Judge's extended hammer and comfort grip.
  | 'deuceQuad' | 'deuceLoader' | 'shotgunChoke' | 'judgeHammer' | 'judgeGrip'
  | 'smgAp' | 'smgHp' | 'gimletAp' | 'gimletHp' | 'harrowAp' | 'harrowHp'
  | 'rivetAp' | 'rivetHp' | 'ultramagAp' | 'ultramagHp' | 'judgeAp' | 'judgeHp' | 'autorafficaAp' | 'autorafficaHp'
  | 'smgPlusP' | 'gimletPlusP' | 'harrowPlusP' | 'rivetPlusP' | 'ultramagPlusP' | 'judgePlusP' | 'autorafficaPlusP' | 'awlPlusP'
  | 'autorafficaMag'
  // The Awl's extended barrel, greased bolt, and .50 Cal conversion.
  | 'awlBarrel' | 'awlBolt' | 'awl50'
  // Extended magazines for the SMG, the Rivet and the Piledriver (a box), and the Gimlet's short barrel.
  | 'smgMag' | 'rivetMag' | 'piledriverBox' | 'gimletShort'
  // The SMG's mag tape and stock.
  | 'smgTape' | 'smgStock'
  // The autocannon's flak shells, and the Piledriver's red dot and ACOG.
  | 'autocannonFlak' | 'piledriverDot' | 'piledriverAcog'
  // The katana's energy blade (weapons/melee/data.ts ENERGY).
  | 'swordEnergy'
  // The weapon light, one a gun: every rifle, shotgun and pistol (weapons/mods.ts LIGHT_GUNS).
  | 'smgLight' | 'gimletLight' | 'harrowLight' | 'shearLight' | 'awlLight' | 'shotgunLight' | 'thresherLight' | 'deuceLight'
  | 'judgeLight' | 'rivetLight' | 'ultramagLight' | 'autorafficaLight' | 'tackerLight' | 'billhookLight' | 'bodkinLight'
  // Flechettes for every shotgun and API rounds for the Harrow (weapons/mods.ts FLECHETTE_GUNS, API_GUNS).
  | 'shotgunFlechette' | 'thresherFlechette' | 'deuceFlechette' | 'billhookFlechette' | 'harrowApi' | 'flailApi'
  // Akimbo: a second gun of the same in the left hand (weapons/mods.ts AKIMBO_GUNS).
  | 'smgAkimbo' | 'rivetAkimbo' | 'ultramagAkimbo' | 'judgeAkimbo' | 'autorafficaAkimbo' | 'tackerAkimbo'
  // The Flail's red dot and ACOG, its 200-round box, and AP, HP and +P rounds.
  | 'flailDot' | 'flailAcog' | 'flailBox' | 'flailAp' | 'flailHp' | 'flailPlusP'
  // Metal Storm's 40mm FireStorm grenade matrix conversion.
  | 'metalstorm40mm'
  // Milkor MGL's Sticky Bomb 40mm conversion.
  | 'mglSticky'
  // The Kiln's mods (weapons/kilnMods.ts): high-pressure nozzle, gel thickener, thermite additive, backpack tank.
  | 'kilnNozzle' | 'kilnGel' | 'kilnThermite' | 'kilnTank'
  // Rifles wishlist: Gimlet long barrel, Harrow short barrel/brake/40-rd mag, Flail heavy barrel/stock.
  | 'gimletLong' | 'gimletCarry' | 'gimletHeatShield' | 'gimletStock' | 'harrowShort' | 'harrowSd' | 'harrowLong' | 'harrowCan' | 'harrowBrake' | 'harrowMag' | 'harrowStock' | 'harrowPoly' | 'harrowGreen' | 'harrowBlack' | 'harrowIsight' | 'harrowFlatTop' | 'harrow9mm' | 'harrow556' | 'harrowForend' | 'harrowSkeleton' | 'harrowBolt' | 'flailHeavy' | 'flailStock'
  // Flared magwells (weapons/mods.ts MAGWELL_GUNS): 15% faster reload.
  | 'harrowMagwell' | 'gimletMagwell' | 'shearMagwell' | 'ultramagMagwell' | 'rivetMagwell' | 'tackerMagwell' | 'bodkinMagwell'
  // Shotguns wishlist: pump sawed-off & greased bolt, Thresher & Billhook dragon's breath, Deuce long barrel, shotgun reflex sights.
  | 'shotgunSawedOff' | 'shotgunBolt' | 'shotgunCan' | 'shotgunDot' | 'thresherDragon' | 'thresherDot' | 'billhookDragon' | 'deuceLong' | 'deuceDot'
  // Launchers & key 4 wishlist: Rocket tube, WP, thermobaric, tandem, airburst, twin-tube, bunker buster, booster, tripwire; MGL long barrel & trigger; Howitzer cluster; Autocannon barrel.
  | 'satchelDemo' | 'satchelMine' | 'satchelClaymore' | 'satchelShaped' | 'satchelTankMine' | 'satchelIed'
  | 'rocketTube' | 'rocketWp' | 'rocketThermo' | 'rocketTandem' | 'rocketAirburst' | 'rocketTwin' | 'rocketBunker' | 'rocketBooster' | 'rocketTripwire' | 'rocketSiege'
  | 'mglLong' | 'mglTrigger' | 'howitzerCluster' | 'autocannonBarrel'
  // Pistols wishlist: Judge extended barrel & compensator; Rivet comp, suppressor, reflex, laser; Riot shield (SHIELD_GUNS).
  | 'judgeLong' | 'judgeComp' | 'rivetComp' | 'rivetCan' | 'rivetDot' | 'rivetLam'
  | 'rivetShield' | 'ultramagShield' | 'judgeShield' | 'autorafficaShield' | 'tackerShield'
  // Tacker machine pistol mods: 45-rd mag, custom suppressor, compensator, reflex sight, laser module, retracting stock, ammo.
  | 'tackerMag' | 'tackerCan' | 'tackerComp' | 'tackerDot' | 'tackerLam' | 'tackerStock' | 'tackerAp' | 'tackerHp' | 'tackerPlusP' | 'tackerNeedle'
  // SPRIG service pistol mods (docs/proposals/sprig.md): rounds, 33-rd mag, suppressor, compensator, reflex, laser module, the
  // Auto Sear (full auto in a cone, hold R for semi); the light, akimbo, shield and magwell come from the shared lists.
  | 'sprigAp' | 'sprigHp' | 'sprigPlusP' | 'sprigMag' | 'sprigCan' | 'sprigComp' | 'sprigDot' | 'sprigLam' | 'sprigSear'
  | 'sprigLight' | 'sprigAkimbo' | 'sprigShield' | 'sprigMagwell'
  // Billhook mods: reflex, laser, extended tube, slugs (light, flechette, dragon above).
  | 'billhookDot' | 'billhookLam' | 'billhookTube' | 'billhookSlug'
  // Mattock mods (docs/proposals/mattock.md): slugs, rubber bullets, dragon's breath, flechettes, flash shell,
  // sawn-off and choked long barrels, extended tube, muzzle brake, duckbill or Pound of Flesh choke, greased pump, walnut stock, ribbed and slick forends, and
  // the shared light, laser sight and reflex sight.
  | 'mattockSlug' | 'mattockRubber' | 'mattockDragon' | 'mattockFlechette' | 'mattockFlash' | 'mattockSawn' | 'mattockLong'
  | 'mattockTube' | 'mattockBrake' | 'mattockDuckbill' | 'mattockPound' | 'mattockGrease' | 'mattockWalnut' | 'mattockRibbed' | 'mattockSlick'
  | 'mattockLight' | 'mattockLam' | 'mattockDot'
  // Bodkin mods: 4x optic, extended mag, 5-round burst, full-auto conversion, tungsten darts, 20mm OICW airburst launcher.
  | 'bodkinAcog' | 'bodkinMag' | 'bodkinBurst5' | 'bodkinAuto' | 'bodkinTungsten' | 'bodkinOicw'
  // Shear mods: 3-round hyperburst, overdrive sear, 60-rd casket mag, long/short barrel, suppressor, figure-8 brake, optics, ammo.
  | 'shearBurst3' | 'shearFast' | 'shearMag' | 'shearLong' | 'shearShort' | 'shearCan' | 'shearBrake'
  | 'shearDot' | 'shearAcog' | 'shearAp' | 'shearHp' | 'shearPlusP'
  // Tactical rail laser sights for every rifle and shotgun (weapons/mods.ts LAM_GUNS; billhookLam above).
  | 'gimletLam' | 'harrowLam' | 'shearLam' | 'bodkinLam' | 'flailLam' | 'awlLam' | 'sabotLam' | 'shotgunLam' | 'thresherLam' | 'deuceLam'
  // Flail lightened bolt (1200 rpm MG42-class rate) and EOTech-style holographic sights.
  | 'flailBolt' | 'flailHolo' | 'gimletHolo' | 'harrowHolo' | 'piledriverHolo'
  // The Quiver's mods (weapons/quiverMods.ts). The second batch (2026-12-22): six warheads, two motors, two seekers, two helix
  // charges, the chain bus, the salvo link, the loader's assistant and two rear vents. The first: four warheads, three pods, the MIRV bus, two seekers, three motors, the
  // overcharge trigger and two helix charges.
  | 'quiverCluster' | 'quiverTandem' | 'quiverFuse' | 'quiverFlechette' | 'quiverSix' | 'quiverMicro' | 'quiverSam' | 'quiverMirv'
  | 'quiverWide' | 'quiverSpotter' | 'quiverSprint' | 'quiverLoiter' | 'quiverTop' | 'quiverOvercharge' | 'quiverBraid' | 'quiverAirburst'
  | 'quiverThermo' | 'quiverNapalm' | 'quiverArc' | 'quiverCryo' | 'quiverGravity' | 'quiverAcid' | 'quiverSkim' | 'quiverRam'
  | 'quiverWire' | 'quiverRadar' | 'quiverRing' | 'quiverLine' | 'quiverChain' | 'quiverVolley' | 'quiverFeed' | 'quiverScorch' | 'quiverKicker'
  // The Lance's nine mods (weapons/lanceMods.ts): scope, overcharge/quick capacitors, prism splitter, storage cell, rapid cycler, and sticky/arc/implosion balls.
  | 'lanceScope' | 'lanceOvercharge' | 'lanceQuickCap' | 'lancePrism' | 'lanceStorage' | 'lanceRapid' | 'lanceSticky' | 'lanceArc' | 'lanceImplosion'
  // The Furrow's mods (docs/proposals/furrow-rifle.md section 3): bayonet, trench scope, cut-down, long barrel, rounds.
  | 'furrowBayonet' | 'furrowScope' | 'furrowSawn' | 'furrowLong' | 'furrowAp' | 'furrowHp' | 'furrowPlusP'
  // The AUGER's mods (docs/proposals/auger.md section 3): telescope, bipod spades, tungsten core, scab rounds, geared crank.
  | 'augerScope' | 'augerBipod' | 'augerTungsten' | 'augerScab' | 'augerCrank'
  // Its second lot (owner, 2026-12-31): the fuze director, four more shells, the tank brake, two barrels, the two-deck tray, the motor, the shield.
  | 'augerDirector' | 'augerHeavy' | 'augerNear' | 'augerFire' | 'augerLate' | 'augerBrake' | 'augerLong' | 'augerShort' | 'augerTray' | 'augerMotor' | 'augerShield'
  // The Gaff's.
  | 'gaffScope'
  // The Sabot's (weapons/sabot.ts): three sights, two loads beside the Raufoss, the accelerator, a suppressor, the nine-dart clip,
  // the two-way trigger, the bipod.
  | 'sabotHolo' | 'sabotLong' | 'sabotReader' | 'sabotPyro' | 'sabotFins' | 'sabotCoil' | 'sabotCan' | 'sabotMag' | 'sabotBinary' | 'sabotBipod';

export type Team = 'player' | 'enemy';

/** Which of a gun's shots a `weapon:fired` was, when it is not its row's one ordinary round. */
export type FireKind = 'gun' | 'rail' | 'beam' | 'overbeam' | 'ball' | 'giant' | 'overgiant' | 'hose' | 'swing' | 'punt' | 'grab';

/**
 * What a shot adds for the other players' screens in co-op, where weapons/watch.ts draws it from the shooter's body: which
 * hand and barrel fired, the rounds and the seed their spread was drawn from, and what left the gun when that is not the
 * row's ordinary round. Whoever fires fills it just before the shot's `weapon:fired`; it is cleared after.
 */
export interface FireNote {
  kind: FireKind;
  /** The left hand's gun (akimbo), and the barrel it left (a break-open gun's, a tube of the Quiver, the launcher's own). */
  left: boolean;
  barrel: number;
  /**
   * The hitscan rounds this pull fired, the half-angle of their cone in radians, and the seed their directions were drawn
   * from down the aim (`SeededRandom`, one `randomInCone` a round). 0 rounds: what left the gun flies (a projectile) or is not
   * a round. A cone of 0: every round went straight down the aim.
   */
  rays: number;
  cone: number;
  seed: number;
  /** The gun's second kind of round was loaded: Raufoss, an exploding bolt. */
  alt: boolean;
  /** The round went at `to` and not down the aim: a locked head (the smart aim, a fanned shot, Gun Kata). */
  aimed: boolean;
  readonly to: THREE.Vector3;
  /**
   * A melee swing (`kind` 'swing'): the sound it makes and at what pitch, whether it is a heavy one (the body's clip), and
   * whether the blade is the energy blade. Unset on a gun's note.
   */
  swing?: { sound: string; pitch: number; heavy: boolean; energy: boolean; move?: string; duration?: number };
  /**
   * The tracer this round has in place of the gun's own: the Trommel's tracer belt says it on every fifth round
   * (`WeaponDef.tracerEvery`). On a watcher's screen also the one a perk of the shooter's gives their rounds (Hellfire,
   * Bloodthirst, Berserk), as the shooter said it. Unset or null: the gun's own tracer.
   */
  tracer?: TracerKind | null;
  /**
   * The Bellows (`kind` 'grab', sent a few times a second while it carries something): the living enemy it carries by its
   * number (0: something dead, on the aim), and how far from the eye it holds it, metres. A `punt` with `alt` is the throw.
   */
  uid?: number;
  dist?: number;
}

/**
 * Something a melee swing drew in the air, for the other players' screens in co-op (weapons/melee/show.ts): a slash (`a`
 * centre, `b` normal, `c` start direction, `x` arc, `y` radius, `look` its SlashKind), a ring (`a` at, `b` facing, `x`
 * colour, `y` size), dash streaks (`a` at, `b` along), a cleave's slam (`a` at, `b` the blade's line, `x` impact), a sound heard from the swinger
 * (`look` its id, `x` its pitch), the katana's guard cutting a shot (`a` the cut point, `b` the way the shot came, `x` 1 for a
 * parry, `look` the sound), or a kick that threw the dead (`kick`: `a` origin, `b` direction, `x` impulse, `y` range,
 * `look` the KickMove; kicks-and-parkour plan, K3).
 */
export interface MeleeFx {
  /**
   * `thrust`: air around the blade (`a` the point, `b` the direction, `x` the radius in metres).
   * `hold`: a stab killed a body and holds it on the blade (`a` the wound, `b` the blade's line); `pull`: the blade came out
   * of a body (`a` the wound, `b` back along the blade, `y` 1 on a kill): blood, the tear, and a held body let go. `stab`:
   * a flurry stab into the dead body it holds, or a secondary arm/torso crossing hole on a living enemy when `uid` is set
   * (`a` where it went in, `b` the blade's line, `x` its damage, `y` the bone, `uid` enemy uid for living).
   */
  kind: 'slash' | 'ring' | 'thrust' | 'streaks' | 'slam' | 'sound' | 'kick' | 'kickBurst' | 'deflect' | 'ricochet' | 'hold' | 'pull' | 'stab';
  readonly a: THREE.Vector3;
  readonly b: THREE.Vector3;
  readonly c: THREE.Vector3;
  x: number;
  y: number;
  look: string;
  uid?: number;
}

/**
 * A small cannon round going off where it lands: a flash, dust, a crack and a few fragments. It is not a blast: nothing is
 * thrown, nothing rolls on the blast table, and it costs a handful of particles. See src/weapons/burst.ts.
 */
export interface BurstSpec {
  /** Metres. A body this close to the burst, other than the one the round struck, takes fragments. */
  readonly radius: number;
  /** Fragment damage at the burst, falling to half at the edge. */
  readonly damage: number;
  /** Scales the flash, the dust and the sparks. Unset is 1, the round fired on foot. */
  readonly scale?: number;
  /** Its own sound id. Unset is `cannon_burst`. */
  readonly sound?: string;
}

/** Written by perks and powerups. WeaponSystem reads it every shot. Defaults are all neutral. */
export interface WeaponModifiers {
  damage: number;
  fireRate: number;
  bottomlessMag: boolean;
  /** Multiplies shotgun pellet count. */
  pellets: number;
  /** Bullets explode on impact. */
  explosiveRounds: boolean;
  /** Multiplies rocket blast radius. */
  blastRadius: number;
  /** Rockets kill everything in the blast. */
  instakillBlast: boolean;
  akimbo: boolean;
  /** Bounces left on each bullet. */
  ricochet: number;
  /** Bullets arc to nearby enemies. */
  shockRounds: boolean;
  /** Every hit severs a limb. */
  alwaysSever: boolean;
  /** Abattoir boosts limb damage on attacks that can already sever. */
  severScale?: number;
  /** Hellfire bullet radius is separate from the much larger rocket bonus. */
  bulletBlastScale?: number;
  /** Tracer override while a perk is active. */
  tracer: TracerKind | null;
  /** Extra sample layered on each shot, e.g. 'hellfire_shot'. */
  shotLayers: string[];
  /** Deadeye's first hit penetrates armour. The streak handles additional targets. */
  deadeyePierce?: boolean;
  /** Multiplier on player explosion damage (Demolitions, etc.). */
  blastDamage?: number;
  /** Multiplier on melee swing speed (Frenzy, Abattoir 2pc). */
  meleeSpeed?: number;
  /** Multiplier on melee damage (Frenzy). */
  meleeDamage?: number;
  /** Multiplier on player weapon recoil (Recoil Thrusters, Stabilized Fire). */
  recoilScale?: number;
  /** Next-shot damage multiplier (Phase 3x, etc.); consumed on next weapon fire. */
  nextShotMult?: number;
}

export interface AmmoState {
  mag: number;
  magSize: number;
  reserve: number;
  maxReserve: number;
}

export interface LoadoutOptions {
  mods?: readonly ModId[];
  exclusiveMods?: boolean;
}

/**
 * A hold of the melee key that is not a kick (enemies/outpost/executions): set by the executions system at init. With no
 * target in focus `offer` is false and F kicks on the press as always.
 */
export interface MeleeHold {
  /** A target is in focus and an execution would start now. Read on the press and each frame of the hold. */
  offer(): boolean;
  /** The hold completed: take over. Returns false if no scene could start (caller falls through to normal melee). */
  begin(): boolean | void;
  /** The press that starts a hold: the target in focus now is the one the hold is for, until it ends. */
  press?(): void;
  /** The target in focus takes a held key (a grounded Elite): `CUFF_HOLD` seconds, the time the cuffs take. */
  slow?(): boolean;
  /** True while the weapon must take no input: a scene running (fire, reload, switch, grenades, detonation, ADS). */
  locked?(): boolean;
}

/** Katana Instinct execution hook set by Executions (single-player only). */
export interface InstinctExec {
  readonly active: boolean;
  readonly hasTarget: boolean;
  readonly homing: boolean;
  trigger(): boolean;
}

export interface KatanaSlashIndicator {
  active: boolean;
  /** 'slash' shows a rotated directional cut arrow; 'thrust' shows tight converging piercing chevrons around the center dot. */
  mode: 'slash' | 'thrust';
  /** Screen-space clockwise degrees (0 = right, 90 = down, -90 = up, 180 = left). */
  angleDeg: number;
  /** Visual tier matching slash weight/charge. */
  tier: 'light' | 'heavy' | 'charged';
  /** 0..1 heavy charge while loading (0 during active swings). */
  charge: number;
  /** True while clicking & holding LMB grants an instant full heavy charge (post-parry prime or end-of-heavy rhythm window). */
  instantReady?: boolean;
}

export interface WeaponSystem extends GameSystem {
  /** The body solves a latched cable on its fixed movement clock. */
  readonly harpoon?: Pick<import('../weapons/harpoon').Harpoon, 'grapple' | 'ropeOut' | 'state'>;
  /** The Gaff has its grapple hook loaded, not its spear (hold R switches). */
  readonly gaffHook?: boolean;
  setGaffHook?(on: boolean): void;
  readonly katanaSheath?: { bloody: boolean };
  /**
   * The kick flight tracker (weapons/melee/kickFlight.ts) is following this body now: a man this screen's kick threw (`char`)
   * or a corpse it punted (`handle`, gore's own). A friend's kick replayed on the host leaves such bodies alone, so the host's
   * own throw (its wall splats and bowling) stays the only one. Unset on a stand-in weapon system.
   */
  kickWatches?(char: CharacterInstance | null, handle: unknown): boolean;
  /**
   * A kick is flying in and its boot has not landed yet (weapons/melee/Kick.ts `kickingIn`): the player's body-check leaves the
   * men alone meanwhile, so the boot, not the body, throws the man it meets. Unset on a stand-in weapon system.
   */
  readonly kickingIn?: boolean;
  /** Executions' hold on the melee key (enemies/outpost/executions). Null or unset: F is a kick, as always. */
  meleeHold?: MeleeHold | null;
  /** Set where every grounded finisher is a scene (soldiers' executions): F with nobody prompted always kicks, never stomps. */
  execOwnsStomp?: boolean;
  /** The F hold under way, in seconds, or -1 (executions read it to keep their prompt and ring honest). */
  readonly meleeHeld?: number;
  /** A grenade is cooking in the hand. Unset on a stand-in weapon system. */
  readonly grenadeCooking?: boolean;
  /** 0..1 Lance charge or Buzzsaw spin, for the HUD. */
  readonly charge: number;
  /** 0..1 how open the crosshair should sit. */
  readonly spread: number;
  /** Which of the three chain swings comes next. */
  readonly swordStep: number;
  /** The katana's guard is up (right click held past the stab). Optional so stand-in weapon systems need not carry it. */
  readonly guarding?: boolean;
  /** A click-in-guard katana parry window is currently open. Optional so stand-in weapon systems need not carry it. */
  readonly parrying?: boolean;
  /** True while a katana Dash Slash lunge is underway (contact body-check skips player bumps). */
  readonly dashSlashing?: boolean;
  /** True while katana Instinct homing lunge is underway (contact body-check skips bystander slowdowns). */
  readonly instinctHoming?: boolean;
  /** True when the katana is drawn out of its sheath (normal katana controls and Instinct active). */
  readonly katanaDrawn?: boolean;
  /** Directional slash/thrust crosshair indicator state while loading or swinging the katana. */
  readonly katanaSlashIndicator?: KatanaSlashIndicator | null;
  /** Active Knee Flurry sword/viewmodel timestep (realDt * FLURRY_SPEED), or undefined when not in Knee Flurry. */
  readonly kneeFlurryDt?: number;
  /** Katana Instinct execution hook set by Executions (single-player only). */
  instinctExec?: InstinctExec | null;
  readonly current: WeaponId;
  readonly owned: ReadonlySet<WeaponId>;
  readonly reloading: boolean;
  /** 0..1 progress for the current reload. */
  readonly reloadProgress: number;
  readonly scoped: boolean;
  /** 0..1 aim down sights, eased. Optional so stand-in weapon systems need not carry it. */
  readonly aim?: number;
  readonly grenades: number;
  modifiers: WeaponModifiers;
  ammo(id?: WeaponId): AmmoState;
  give(id: WeaponId): void;
  /** Fraction of max reserve for all weapons. */
  addAmmo(fraction: number): void;
  addGrenades(count: number): void;
  /** Fills every magazine. */
  refillMagazines(): void;
  /** Top up just the held magazine. Returns rounds loaded, including any delivered to a backpack. */
  loadMagazine?(fraction: number, fromReserve: boolean): number;
  switchTo(id: WeaponId): void;
  /** Hides the gun and blocks firing, for call-in targeting. */
  setHolstered(holstered: boolean, maxDraw?: number): void;
  /** Active single-slot restriction (e.g. slot 6 pistols while driving a Quad/Moto in 1P), or null when unrestricted. */
  readonly allowedSlot?: number | null;
  /**
   * Restricts weapon selection to a single slot (switching into it if owned) or clears the restriction with `null`.
   * Returns false if the player owns no weapon in the requested slot.
   */
  setAllowedSlot?(slot: number | null): boolean;
  /**
   * The off hand is busy for `seconds` (a stim injection): no fire, aim, reload, melee, grenade or switch, and any of
   * those under way stops. The gun stays out. Optional so stand-in weapon systems need not carry it.
   */
  occupy?(seconds: number): void;
  /** A mission's kit: these guns and no others, with the first drawn. */
  setLoadout(weapons: readonly WeaponId[], grenades?: number | LoadoutOptions, opts?: LoadoutOptions): void;
  /** Hands over a weapon mod, unfitted. Optional so stand-in weapon systems need not carry it. */
  grantMod?(id: ModId): void;
  /** Fits or removes a held weapon mod. Optional so stand-in weapon systems need not carry it. */
  fitMod?(id: ModId, on?: boolean): boolean;
  /** The member of a slot's family that its number key draws: the one last held there. */
  slotMember?(slot: number): WeaponId;
  /** What a painting launcher has marked so far, for the HUD. Unset on a weapon system that has none. */
  readonly paint?: PaintView;
  /** Weapon mods fitted now (src/weapons/mods.ts), for the viewmodels. Unset on a weapon system that has none. */
  readonly fitted?: ReadonlySet<ModId>;
  /** Changes when the fitted kit is edited. */
  readonly fittedVersion?: number;
  /** The Gimlet's or Bodkin's attached launcher is up (hold R): the shots and the reload are its. Unset on a weapon system that has none. */
  readonly launcherUp?: boolean;
  /** Furrow in its melee stance. The underlying rifle retains its ammunition. */
  readonly bayonetUp?: boolean;
  /** Timed melee interception for an attack arriving from a world position. */
  parryMelee?(from: THREE.Vector3): boolean;
  /** The share of a hit on the player that gets past the plate on the gun in hand (the AUGER's shield). 1: all of it. */
  guardShare?(damage: { readonly from?: THREE.Vector3; readonly type: string }): number;
  /**
   * A swordsman's blow (overtime/bosses/duel) coming in from `from`: turned, held on the guard, or through it with the guard
   * broken. Null when nothing was in its way.
   */
  meetBlow?(from: THREE.Vector3, blow: Blow): BlowMet | null;
  /** The player's own swing was met by another blade: held, or thrown aside with his arms after it. */
  bladeMet?(how: 'block' | 'parry'): void;
  /** Strain on the blade's guard, 0..1, and whether it has been knocked aside, for the HUD. */
  readonly bladeGuard?: { readonly strain: number; readonly broken: number };
  /** A parry against another sword is open, and one pressed a moment late would still count (melee/bladeGuard.ts). */
  readonly turning?: boolean;
  readonly turnsLate?: boolean;
  /**
   * The SPRIG's Auto Sear (weapons/sprig.ts): `searCone` is the cone the next round uses, radians (0 unless the sear is in full
   * auto); `searLevel` is how open it is, 0 at rest to 1 at full (the viewmodel's `Anim.frenzy`).
   */
  readonly searCone?: number;
  readonly searLevel?: number;
  /** The satchel's IED: how far down one is being planted (0 to 1), and its phone: 0 shut, 1 open, 2 antenna out, 3 it has rung. */
  readonly iedPlant?: number;
  readonly iedPhone?: number;
  /** The Bodkin's 20mm OICW smart airburst launcher rangefinder & locked distance, for the HUD. */
  readonly oicw?: OicwView;
  /** The Rocket Launcher's airburst fuze (rocketAirburst) hold-to-dial range state, for the HUD and optic. */
  readonly rocketAirburst?: RocketAirburstView;
  /** The Autoraffica's smart aim, for the HUD's circle and the gun turning to the head. Unset on a weapon system that has none. */
  readonly smartAim?: SmartAimView;
  /** Riot shield state (src/weapons/shield.ts), for the HUD arm-fatigue meter and co-op sync. */
  readonly shield?: Readonly<{
    raise: number;
    fatigue: number;
    exhausted: boolean;
    cooldown: number;
    active: boolean;
    fitted: boolean;
  }>;
  /** The left gun's smart aim with the Autoraffica akimbo (a lock a gun): the HUD's second crosshair. Unset on a system that has none. */
  readonly smartAimLeft?: SmartAimView;
  /** Two guns in hand now: the akimbo mod or Berserk's SMGs. Unset on a weapon system that has none. */
  readonly akimbo?: boolean;
  /** The Gun Kata brain chip: a burst into every man in reach, or why not. Unset on a weapon system that has none. */
  kata?(): KataResult;
  /** Who a Gun Kata would shoot now, in order, written into `out`: the brain chip's red highlight while it charges. */
  kataTargets?(out: EnemyInstance[]): EnemyInstance[];
}

/** Live rangefinder & programmed airburst state of the Bodkin's 20mm OICW launcher, read by the HUD. */
export interface OicwView {
  /** True while holding the Bodkin with the 20mm launcher active (Hold R). */
  readonly active: boolean;
  /** True while actively aiming down the OICW TA/FCS optic. */
  readonly aiming: boolean;
  /** Live rangefinder distance (metres) under the crosshair while aiming, or null on open sky. */
  readonly range: number | null;
  /** Programmed airburst detonation distance (metres), or null when in dumb impact mode. */
  readonly locked: number | null;
}

/** Hold-to-dial airburst fuze state of the Rocket Launcher (`rocketAirburst`), read by the HUD and optic. */
export interface RocketAirburstView {
  /** True while holding the Rocket Launcher with `rocketAirburst` fitted. */
  readonly active: boolean;
  /** True while holding fire past the dial threshold to set the burst range. */
  readonly dialing: boolean;
  /** Currently dialled burst range in metres. */
  readonly range: number;
  /** Live rangefinder distance to cover under the crosshair, or null on open sky. */
  readonly lase: number | null;
  /** Minimum and maximum dialled ranges in metres. */
  readonly min: number;
  readonly max: number;
}

/** What the Gun Kata brain chip got when it asked the guns: it went, or why it did not (and spent nothing). */
export type KataResult = 'go' | 'noAkimbo' | 'noTargets' | 'busy';

/** The Autoraffica smart aim's paint-then-snap phase. */
export type SmartAimPhase = 'idle' | 'painting' | 'firing';

/** The Autoraffica's smart aim (src/weapons/smartaim.ts), as the HUD and the viewmodel read it. */
export interface SmartAimView {
  /** Switched on (hold R) with the gun in hand. */
  readonly on: boolean;
  /** Radians off the crosshair a head may be and take the lock: the circle the HUD draws. */
  readonly cone: number;
  /** The middle of the locked or charging man's head, kept up to date, or null with no lock. */
  readonly lock: THREE.Vector3 | null;
  /** Paint-then-snap phase: idle at rest, painting while charging marks, firing while drilling locked heads. */
  readonly phase?: SmartAimPhase;
  /** 0..1 charge progress toward locking the head currently being painted. */
  readonly charge?: number;
  /** Live world-space position of the head currently charging up to lock, or null when not charging. */
  readonly chargingAt?: THREE.Vector3 | null;
  /** Number of painted heads currently held. */
  readonly markCount?: number;
}

/**
 * Anything a missile can be painted on and steered at: an enemy, a vehicle, an aircraft. An EnemyInstance is one as it
 * stands. `center` must be a live vector that follows the target.
 */
export interface MissileTarget {
  /** Optional fire-control telemetry on an enemy walker. */
  duel?(): import('../frame/duel').DuelReadout;
  /** An articulated weapon or canopy may project beyond the nominal paint radius. */
  ownsCollider?(collider: RAPIER.Collider): boolean;
  readonly center: THREE.Vector3;
  readonly alive: boolean;
  readonly isBoss?: boolean;
  /** Metres above `center` to aim at, for a target whose centre is its footprint. */
  readonly aimLift?: number;
  /** Its half size. A line of sight is clear when the first thing in the way is this close to the centre, its own hull. */
  readonly paintRadius?: number;
  /** Distance to the closest solid part for proximity fuses on irregular targets. */
  hullDistance?(point: THREE.Vector3): number;
}

/** The marks of a launcher that paints its targets, as the HUD draws them. */
export interface PaintView {
  /** True while the trigger is held and marks are being laid. */
  readonly painting: boolean;
  /** In the order painted. A target painted twice is in here twice. */
  readonly marks: readonly MissileTarget[];
  /** How many marks the salvo can carry. */
  readonly max: number;
  /** 0..1 Quiver Overcharge progress while holding past full lock. */
  readonly overcharge?: number;
}

/**
 * `heavy` is the right click of a melee weapon with no guard. Each model reads the moves as its own swings. `windup` is the
 * katana's guard, held; `stab` its right click; `cleave`, `spin`, `wave` and `flurry` its combo moves.
 */
export type SwordMove = 'light1' | 'light2' | 'light3' | 'windup' | 'block' | 'heavy' | 'stab' | 'cleave' | 'spin' | 'wave' | 'flurry'
  | 'stab1' | 'stab2' | 'stab3'
  | 'load' | 'heavyUp' | 'heavyOverhead' | 'heavyLeft' | 'heavyRight' | 'heavyThrust'
  | 'parryWhiff' | 'groundSlam' | 'claymoreFlip';

/** Which heavy a held left click is loading. */
export type SwordLoad = 'up' | 'overhead' | 'left' | 'right' | 'thrust';

/** First-person leg strikes triggered on F, selected dynamically from movement state and directional input. */
export type KickMove =
  | 'kick'
  | 'stomp'
  | 'diveKick'
  | 'flyingSideKick'
  | 'flyingKnee'
  | 'slideTackle'
  | 'legSweepL'
  | 'legSweepR'
  | 'roundhouseL'
  | 'roundhouseR'
  | 'tornadoL'
  | 'tornadoR'
  | 'wallKickL'
  | 'wallKickR'
  | 'backKick'
  /** Kicks-and-parkour plan (docs/proposals/kick-parkour.md 4.1): a lunge kick out of a forward dash. */
  | 'dashKick'
  /** A kick over the cover being vaulted. */
  | 'vaultKick'
  /** A kick at a man on the ledge being mantled. */
  | 'ledgeKick'
  /** In the air on the Jump Jet with Space held: a side kick driven down the look. */
  | 'boostKick'
  /** Over a stunned or kneeling man (a step, not a strike). */
  | 'hopOver'
  /** On the ground with S: a knee that pops him up. */
  | 'groundKnee' | 'axeKick' | 'spinningBackKick'
  /** On the ground with W: a chambered standing side kick. */
  | 'groundSideKick'
  /** Animation only: the spring off a body after a landed kick. */
  | 'springOff';

/** Reload metadata passed to the viewmodel (empty vs tactical reload, plus tubular-magazine shell timings). */
export interface ReloadMeta {
  /** True when reloading from an empty magazine (ends with slide release / bolt drop / rack). */
  readonly fromEmpty: boolean;
  /** Exact number of shells being inserted during a tubular-magazine shell-by-shell reload. */
  readonly shells?: number;
  /** Reload fraction (0..1) where the first shell begins fetching. */
  readonly startFrac?: number;
  /** Reload fraction (0..1) allocated to each shell insertion. */
  readonly stepFrac?: number;
}

/** First-person arms and weapons. WeaponSystem drives it; it never changes game state. */
export interface ViewmodelRig extends GameSystem {
  /** Builds and caches a weapon without equipping it. */
  warm?(id: WeaponId): void;
  cleanBlood?(mode?: 'wash'): void;
  /** Raises this weapon with a draw animation lasting `seconds`. */
  equip(id: WeaponId, seconds: number): void;
  /** Lowers the arms out of view. */
  holster(seconds: number): void;
  /** Fires one shot of recoil. `strength` 1 is the weapon's normal kick. */
  fire(strength?: number, left?: boolean): void;
  /** Starts a deferred manual action cycle (e.g. racking a bolt-action rifle after unscoping). Optional for stand-in rigs. */
  cycle?(): void;
  /** Plays the reload animation over `seconds`. */
  reload(seconds: number, meta?: ReloadMeta): void;
  /** Cancels any active reload animation immediately (or smoothly over `fadeSeconds` on a shotgun interrupt). */
  cancelReload?(fadeSeconds?: number): void;
  /** Puts a cooked grenade back without playing the throw animation (Weapons.standDown). Optional for stand-in rigs. */
  cancelGrenade?(): void;
  /** Plays a sword move over `seconds`. `impact`: the share of the move before its blow lands, 0 on the click. `charge`: 0..1 heavy release charge. */
  swing(move: SwordMove, seconds: number, impact?: number, charge?: number): void;
  /** Holds the katana in the load stance of a heavy (`dir`), or lets go of it (`null`: back to rest). Optional for stand-in rigs. */
  load?(dir: SwordLoad | null): void;
  /** The blade met a body, a body it killed, or something hard, once a swing: the move drags. Optional for stand-in rigs. */
  contact?(kind: 'flesh' | 'kill' | 'hard'): void;
  /** The guard cut a shot at (`x`, `y`, `z`), view space metres (x right, y up, -z ahead). Optional for stand-in rigs. */
  deflect?(x: number, y: number, z: number, parry: boolean): void;
  /** Metres of blade hidden from the tip, for both the hand animation and the weapon material. */
  setSink?(metres: number): void;
  /** Mask the hands against a body. On contact the blade can follow a world-space entry on a moving bone. */
  setStabBody?(body: THREE.Object3D | null, depthScale?: number, entry?: THREE.Vector3, bone?: THREE.Object3D): void;
  /**
   * The animation state the clips read: the sword move playing and how far through it the hands are (`swingP`, held back by
   * a contact's drag), so a blade's sink follows the hands (melee/stabSink.ts). Read only. Optional for stand-in rigs.
   */
  readonly a?: { readonly swing: SwordMove | null; readonly swingP: number };
  /**
   * Blood thrown at the player from `from` (world): `amount` 0..1 of it on the weapon in the hands and a share on the gloves.
   * `blade`: the weapon was in the body, so it is wet along its length. Optional for stand-in rigs.
   */
  spatter?(from: THREE.Vector3, amount: number, blade?: boolean): void;
  /**
   * Plays a first-person kick or head stomp animation with the player's leg over `seconds`. `variant` picks the shape of a
   * move that has more than one (viewmodels/kicks/types.ts `KickFrame.variant`). Optional for stand-in rigs.
   */
  kick?(move: KickMove, seconds: number, variant?: number): void;
  /** The kick in progress has landed, `strength` 1 a normal hit: the leg takes the load. Optional for stand-in rigs. */
  kickHit?(strength: number): void;
  /** How far above (+) or below (-) the usual line the kick's target is at full reach, metres. Optional for stand-in rigs. */
  kickAim?(metres: number): void;
  /** 0..1 charge or spin level, for the Lance and Buzzsaw. */
  setCharge(amount: number): void;
  setAkimbo(on: boolean): void;
  /** Gun Kata: snaps one gun `yaw` radians toward its man (+ left), then lets it spring back. Optional for stand-in rigs. */
  kataSnap?(left: boolean, yaw: number): void;
  /** Hides the model while the scope overlay is up. */
  setScoped(on: boolean): void;
  /** 0..1 how far the gun is up at the eye, eased: aim down sights. Optional so stand-in rigs need not carry it. */
  setAim?(weight: number, launcher?: boolean): void;
  /**
   * Writes the muzzle in WORLD space, corrected for the separate viewmodel FOV. Tracers start here. `barrel` picks a
   * barrel on a gun with more than one (sockets `muzzle`, `muzzle1`, ...); a gun with one answers its muzzle for any.
   */
  muzzle(out: THREE.Vector3, left?: boolean, barrel?: number): THREE.Vector3;
  /** Posed tip in the view scene, for flash sheets following recoil after firing. */
  viewMuzzle?(out: THREE.Vector3, left?: boolean, barrel?: number): THREE.Vector3;
  /** Writes the ejection port in world space. */
  ejectPort(out: THREE.Vector3): THREE.Vector3;
  /** Executions' two-hand layer (viewmodels/execution.ts). Unset on a stand-in rig, which then plays no scene. */
  readonly execHands?: ExecHands;
  /** A world point to the view-space point drawn on the same pixel (the inverse of the rig's `toWorld`). Call it late. */
  toView?(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;
  /** An execution poses one first-person leg itself (viewmodels/legs.ts `poseExecLeg`): view space, the sole's middle on `sole`. */
  poseExecLeg?(side: 'L' | 'R', hip: THREE.Vector3, sole: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3, out?: { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; sole: THREE.Vector3 }, soleUp?: THREE.Vector3, squash?: number): void;
  /** Poses the first-person right leg as a knee strike landing its kneecap at `kneecapView` (view space); `drive` 0..1 is
   *  how far through the strike it is (viewmodels/legs.ts). */
  poseExecKnee?(kneecapView: THREE.Vector3, outKneecapView?: THREE.Vector3, drive?: number, straight?: boolean): void;
  /** Releases any execution leg override and hides the first-person leg rig. */
  clearExecLeg?(): void;
  /** Current blood coverage (0..1) on a weapon's BloodCoat. Optional for stand-in rigs. */
  weaponBlood?(id: WeaponId): number;
  /** Clears a weapon's BloodCoat (e.g. katana blood flick). Optional for stand-in rigs. */
  clearWeaponBlood?(id: WeaponId): void;
  /** Drives katana Iaido (sheathed / draw / dash-slash / flick / noto) on ExecHands; null returns control to the normal sword rig. */
  setKatanaIaido?(view: import('../weapons/viewmodels/katanaIaido').KatanaIaidoView | null): void;
  /** Immediately drops any active first-person leg kick animation (e.g. Knee Flurry transition). Optional for stand-in rigs. */
  cancelKick?(): void;
}

export interface ShotSpec {
  damage: number;
  source: string;
  team: Team;
  maxDistance?: number;
  tracer?: TracerKind;
  /** Passes through this many targets. */
  pierce?: number;
  /** What the round counts as against walls and floors, where its gun's own name would say too little (world/destructionMaterials.ts). */
  wallSource?: string;
  /** Mark and report on hard cover, taken from the fitted weapon before perks can replace its tracer. */
  impactCaliber?: 'light' | 'rifle' | 'heavy' | 'buck';
  /** The round's own world impact where a wall or the floor stops it, in place of the ordinary one (fx/recipes/slugImpact.ts, augerImpact.ts). */
  impactFx?: 'slug' | 'auger';
  /**
   * A cone of fragments out of every body and wall the round leaves (the AUGER's, weapons/auger.ts). Noted during the ray and
   * thrown by `Combat.fireRay` once it is done (weapons/augerFire.ts `Spall`).
   */
  spall?: SpallSpec;
  /** The charge in the round and its fuze (the AUGER's shells, weapons/auger.ts). Set off by `Combat.fireRay` when the round is traced. */
  he?: HeSpec;
  /** The seed the fragments' directions are drawn from, so every screen draws the same cones (co-op's `note.seed`). 0: Math.random. */
  spallSeed?: number;
  /** Share of its damage the round keeps past each body it pierces (1 or unset: all of it). The Mattock slug's. */
  pierceKeep?: number;
  force?: number;
  /** Extra rotational twist & high-velocity ragdoll fling multiplier (Hyper Mag Rebarrel). */
  ragdollTorque?: number;
  severMult?: number;
  /** Bullet explodes on impact with this radius. */
  blastRadius?: number;
  ricochet?: number;
  shock?: boolean;
  headshotMult?: number;
  /** Where the tracer starts. Defaults to the ray origin. Player guns pass the viewmodel muzzle. */
  tracerFrom?: THREE.Vector3;
  /** Damage type. Defaults to 'bullet'. */
  type?: DamageType;
  /** Forces a gib on a lethal hit. */
  gib?: boolean;
  /** Hit-stop seconds on a kill. */
  killStop?: number;
  /** Multiplies impact effects and decal size on the world. */
  impactScale?: number;
  /** After a headshot the round jumps to this many more heads, as the Judge does. */
  headHops?: number;
  /**
   * Penetration budget, in meters of concrete. Each wall passed costs its measured thickness times its surface's
   * factor, and each body costs `bodyCost`. See PENETRATION in src/weapons/data.ts. 0 or unset costs nothing.
   */
  penetrate?: number;
  /** Budget one body costs. Defaults to PENETRATION.body. 0 passes every body in line for free. */
  bodyCost?: number;
  /** Share of its damage the round keeps once its budget is spent. Defaults to PENETRATION.keep. 1 loses nothing. */
  penetrateKeep?: number;
  /**
   * Set, `penetrate` is not a total: the round passes up to this many walls, each no thicker than `penetrate` whatever it
   * is made of, and a vehicle is no exception. The Lance's rule from before budgets.
   */
  penetrateWalls?: number;
  /** Goes through armour plates as if they were not there. */
  armorPiercing?: boolean;
  /** Mod/fire-mode tag for riot shield resolution, carried onto every hit's DamageInfo.shieldMode. */
  shieldMode?: import('../enemies/shieldRules').ShieldMode;
  /** Past the first man it goes through, the round turns for the next (the Sabot's steering fins, weapons/sabot.ts). */
  fins?: import('../weapons/sabot').FinsSpec;
  /** The gun's ammo mod, carried onto every body it strikes (DamageInfo.load). */
  load?: AmmoLoad;
  /** The modded row's armour class, carried onto every body it strikes (DamageInfo.armour). */
  armour?: 'light' | 'medium' | 'heavy';
  /** An enemy ray's near-miss sound past the player. Defaults to `bullet_whizz`. */
  whizz?: string;
  /** Damage holds to `from` meters of flight, then falls in a line to `floor` of itself at `to`. */
  falloff?: { readonly from: number; readonly to: number; readonly floor: number };
  /** This many kills are split in two along the line of the shot. Head kills keep their own death. */
  cleave?: number;
  /**
   * The caller's own list. The ray adds each body it struck to it, nearest first, and passes over any body already in it:
   * for a weapon that does something at every body (the Lance's plasma bursts), and for a round resolved in more than one
   * ray, each starting where the last stopped (the Lance's beam, a few bodies a frame). Unset costs nothing.
   */
  struck?: StruckList;
  /**
   * The ray passes over corpses. For the later rays of a round resolved in more than one (the Lance's beam): the corpses
   * ahead of them are mostly its own kills of a frame before, and must not be struck again at full damage.
   */
  skipCorpses?: boolean;
  /**
   * The round bursts where it first strikes anything and where it stops: see BurstSpec. Not the same as `blastRadius`, which
   * is a real explosion, and which takes its place while both are set.
   */
  burst?: BurstSpec;
  /** True when this ray already emerged from the far side of a wall (e.g. wall-exit spall fragments). */
  throughWall?: boolean;
  /** Damage override on bosses and vehicles (e.g. Bodkin tungsten darts). */
  bossDamage?: number;
  /** Live shooter that fired this enemy ray, so a katana parry sends the bullet straight back at them. */
  shooter?: MissileTarget | null;
}

/**
 * The bodies a round has struck, in the order it met them, and the walls it has gone through. The caller makes it, as long
 * as it likes, clears it between rounds, and may hand the same one to several rays of one round: bodies past its length
 * are struck and not listed.
 */
export interface StruckList {
  count: number;
  /** Walls passed, by the penetration rule in force. */
  walls: number;
  readonly points: THREE.Vector3[];
  readonly enemies: (EnemyInstance | null)[];
  /** Given, whether armour (a plate, a helmet, a shield) took the round on each body, beside `enemies`. A Raufoss round reads it. */
  readonly armoured?: boolean[];
}

export interface ShotResult {
  hitEnemy: boolean;
  headshot: boolean;
  killed: boolean;
  /** Enemies this shot killed, for weapons that pass through a line of them. */
  kills: number;
  /** Where the ray ended. */
  end: THREE.Vector3;
}

/** An aircraft's hull striking the map: what it does to a building that stands on a frame, before its fuel goes up. */
export interface CrashHit {
  /** What it struck, and the m/s it did so with. */
  point: THREE.Vector3;
  velocity: THREE.Vector3;
  /** A helicopter goes through a roof and the floor under it. A plane goes on through a stretch of the building. */
  size: 'chopper' | 'plane';
  /** Share of the full blow: 1 the first time, less when the same hull falls on through and lands again. */
  force: number;
}

export interface ExplosionSpec {
  /** Carried to each victim, including when the blast is queued. */
  trick?: DamageInfo['trick'];
  radius: number;
  damage: number;
  kind: ExplosionKind;
  source: string;
  /** What walls and buildings take it for, when not `source` (world/destructionMaterials.ts): the plain satchel is far less to a wall than to a man. */
  wreck?: string;
  team: Team;
  /** Everything in the radius dies. */
  instakill?: boolean;
  /** Fraction of damage the player takes if caught. Defaults by source. */
  selfDamage?: number;
  /** Launches the player when inside. Enables rocket jumping. */
  playerPush?: number;
  /** Host-resolved shot by a guest. Apply the blast's self damage and push to its owner. */
  remoteSelf?: string;
  /** Surface normal at the blast, for the scorch mark. Without it the floor below is used. */
  normal?: THREE.Vector3;
  /** Drawn as this kind of blast. Its damage, sound, shake and push stay `kind`'s (an airstrike's iron bombs). */
  look?: ExplosionKind;
  /** Multiplies particle counts and sizes. */
  scale?: number;
  /** Overrides the shake from the explosion table, in first-game intensity units. */
  shake?: number;
  /** A map explosive went off. The world drew it, sounded it and chains its own neighbours, so combat only resolves it. */
  worldObject?: boolean;
  /**
   * Co-op guest: a blast the host has already counted against the enemies and the world (a barrel the host set off). Here it is
   * only felt by this player: the damage, the push, the shake, and the bodies and debris it throws.
   */
  playerOnly?: boolean;
  /** Its kills are vaporized (DamageInfo.vaporize). */
  vaporize?: boolean;
  /**
   * An enemy soldier's own grenade: the throw's tag in squad chatter's ledger (outpost/chatter/conversations.ts `thrown`), carried
   * to every hit it makes (DamageInfo.throwTag), so a death is put down to the right thrower however many frags are in the air.
   */
  throwTag?: number;
  /** Original thrower's uid, retained after a return to recognize his own grenade killing him. */
  thrower?: number;
  /**
   * Co-op: another player's blast, played here by this screen's copy of what made it (a call-in flown on every screen). Drawn,
   * heard and felt, and nothing more: it hurts nobody, breaks nothing and is never sent on.
   */
  cosmetic?: boolean;
  /** Co-op: every other screen flies its own copy of what made this blast and draws it there, so it is not sent as a `boom`. */
  mirrored?: boolean;
  /** High explosive, not a jet: its splash on men in armour is what it is on anyone (`SHAPED_CHARGE` does not apply). The AUGER's shells. */
  highExplosive?: boolean;
  /** Reaches through cover (Quiver Braid charge breaching blast). */
  ignoresCover?: boolean;
  /**
   * It hurts enemies and shoves the player, and wrecks nothing: no wall, prop, barrel, parked vehicle or allied machine
   * (the shop pod's landing, progression/pickups/pods.ts).
   */
  sparesWorld?: boolean;
  /** It is an aircraft coming down (world/framedBuilding.ts `crash`). With `radius` 0 the hull strikes and nothing blows up. */
  crash?: CrashHit;
}

/**
 * Dotted smoke, Hellfire smoke, the heavy strike smoke, prominent aircraft missile contrail smoke, 30mm rings, a plasma
 * spark line, a missile's thin quick smoke, or the wake of the Lance's plasma ball: sparks with a ring pulse every few metres.
 */
export type ProjectileTrail = 'none' | 'smoke' | 'big' | 'hellfire' | 'rings' | 'howitzer' | 'sparks' | 'swarm' | 'plasma' | 'missile' | 'acid' | 'marker';

/** How a falling bomb breaks through roofs: down to height `floor`, with a blast of this size at each thing it goes through. */
export interface Bore {
  readonly floor: number;
  readonly radius: number;
  readonly damage: number;
  /** Things it can go through before it goes off on the next. */
  readonly most: number;
}

/** What the satchel pack is while a charge mod is fitted (weapons/charges.ts). Unset: the plain satchel. */
export type ChargeKind = 'demo' | 'mine' | 'claymore' | 'shaped' | 'tankmine' | 'ied';

export interface ProjectileSpec {
  origin: THREE.Vector3;
  velocity: THREE.Vector3;
  /** An enemy's thrown grenade: the uid of the man who threw it (`grenade:returned`, `flashbang:bang`). */
  thrower?: number;
  kind: 'rocket' | 'shell' | 'grenade' | 'bullet' | 'plasma' | 'stake' | 'flame' | 'acid';
  team: Team;
  damage: number;
  /** Damage override on bosses, vehicles and the mech (e.g. Autocannon longer barrel: 1150 vs 900). */
  bossDamage?: number;
  source: string;
  /** Set for projectiles that explode. */
  explosion?: Omit<ExplosionSpec, 'team' | 'source'>;
  gravity?: number;
  lifetime?: number;
  tracer?: TracerKind;
  /** Homing strength toward the player or target. 0 disables it. */
  homing?: number;
  /** Fuse in seconds for grenades. */
  fuse?: number;
  /** Draw from here at first and slide onto the real path, so shots leave the muzzle but fly true. */
  visualFrom?: THREE.Vector3;
  /** Trail look. Defaults by kind. */
  trail?: ProjectileTrail;
  /** Forces a gib on a lethal direct hit. */
  gib?: boolean;
  severMult?: number;
  force?: number;
  headshotMult?: number;
  /** Hit-stop seconds on a direct kill. */
  killStop?: number;
  /** Flames only: the caller draws the fire with fx.flame itself. */
  silent?: boolean;
  /** The Kiln's napalm only: which stream it is, fuel and nozzle (weapons/kilnMods.ts `STREAMS`). Unset is the plain one. */
  kiln?: number;
  /** Co-op: a copy of a projectile another browser owns. It flies and draws; it hurts nothing and never explodes. */
  cosmetic?: boolean;
  /** Penetration budget, as on ShotSpec. A round with any goes through walls and bodies until it is spent. */
  penetrate?: number;
  /** Budget one body costs, as on ShotSpec. */
  bodyCost?: number;
  armorPiercing?: boolean;
  /**
   * Co-op: a round of another player's call-in, fired here by this screen's copy of that call-in (progression/callins/
   * ghost.ts). It bursts on the first body or wall in its way, as its caller's does, and hurts nothing: its blast is `cosmetic`.
   * Not `cosmetic` above, which is a copy that waits for its owner's word and never bursts by itself.
   */
  ghost?: boolean;
  /**
   * A guided missile: steered at this target at `turnRate`, and onto the nearest live enemy, vehicle or aircraft ahead if
   * it dies. Null with a
   * `turnRate` flies straight until something dies near its line, which it never looks for: it stays dumb.
   */
  target?: MissileTarget | null;
  /** Radians a second the nose can turn. Set, the missile steers by this and not by `homing`. */
  turnRate?: number;
  /** Seconds after launch before it starts to steer, so a salvo leaves the tubes in a fan. */
  steerDelay?: number;
  /** Radians the path weaves either side of the line to its target, fading as it closes. */
  weave?: number;
  helix?: HelixSpec;
  /** Metres a second added each second, up to `topSpeed`. */
  accel?: number;
  topSpeed?: number;
  /** Scales the drawn body. */
  size?: number;
  /** The Rocket's: steers for the laser dot while the sight is on, flies straight while it is off (weapons/laser.ts). */
  wired?: boolean;
  /** The autocannon's flak shell: a proximity fuze and an air burst of shrapnel (weapons/flak.ts). */
  flak?: boolean;
  /** White phosphorus warhead (rocketWp): spawns a 6 m burning WP cloud for 12 s on detonation (weapons/wp.ts). */
  wp?: boolean;
  /** Howitzer standoff cluster shell (howitzerCluster): bursts ~7 m short into an 18-bomblet carpet (weapons/cluster.ts). */
  cluster?: boolean;
  /** The Rocket's thermobaric round (rocketThermo): drawn with its blunt banded warhead. Its blast is `explosion.kind` 'thermoRocket'. */
  thermo?: boolean;
  /** The Rocket's tandem warhead (rocketTandem): precursor strips riot shields and armour plates before main charge detonates. */
  tandem?: boolean;
  /** The Rocket's bunker buster warhead (rocketBunker): penetrates one wall/obstacle and detonates on the far side. */
  bunker?: boolean;
  /** The Rocket's tripwire warhead (rocketTripwire): sticks to surface, projects an armed beam, and detonates when an enemy crosses. */
  tripwire?: boolean;
  /** The Rocket's siege round (rocketSiege): the oversize rocket, whichever warhead it carries (TUNING.rocketSiege). */
  siege?: boolean;
  /** The laser a `wired` rocket steers for, when it is not the player's own: the friend's whose rocket it is. */
  laser?: { on: boolean; at: THREE.Vector3 };
  /**
   * Co-op: the number this round goes by between screens, 0 or unset for none. `Combat.spawnProjectile` sets it on the
   * shooter's own; a copy carries its shooter's, so it can be ended where and when the shooter's really went off.
   */
  tag?: number;
  /** Milkor MGL sticky bomb: adheres to world geometry or struck enemies and awaits manual/swap detonation. */
  sticky?: boolean;
  /** The satchel's: which charge it is (weapons/charges.ts). */
  charge?: ChargeKind;
  /** Lance plasma ball mod: 'arc' zaps nearby enemies in flight; 'implosion' opens a gravity vortex on impact. */
  lanceMod?: 'arc' | 'implosion';
  /** Internal: Sticky combo scatter sub-charges do not recursively re-trigger Beam × Ball combos. */
  noCombo?: boolean;
  /** Modeled aerial gravity bomb (Mk-82 / Mk-84 HE or BLU-27 napalm canister) with positional falling whistle. */
  bomb?: boolean;
  /** Incendiary BLU-27 napalm warhead: spreads a wide carpet of persistent burning napalm patches on impact. */
  napalm?: boolean;
  /** High-drag Snake-Eye retarded parachute bomb: deploys cruciform drag chute after release for low-level supersonic bombing. */
  chute?: boolean;
  /** Share of its sideways speed a falling bomb loses to the air each second, so it drops back behind the aircraft and noses over. */
  drag?: number;
  /** A falling bomb meant for a floor under a roof: it breaks its way down to this height through whatever gives (weapons/bore.ts). */
  bore?: Bore;
  /** Bodkin OICW 20mm smart grenade: programmed mid-air detonation distance in metres (0/unset = explode on impact). */
  airburstDist?: number;
  /** Quiver mod payload carried by the missile (weapons/quiverMods.ts). */
  quiver?: import('../weapons/quiverMods').QuiverRound;
  /** Live shooter that fired this projectile (e.g. a tank), so a katana guard can deflect tank shells straight back at it. */
  shooter?: MissileTarget | null;
  /** Co-op host only: peer id to credit when a host-spawned deflected projectile lands hits or kills. */
  creditOwner?: string | null;
}

export interface CombatSystem extends GameSystem {
  /** Instant hit. Resolves enemies, corpses, world, FX, sound and damage. */
  fireRay(origin: THREE.Vector3, dir: THREE.Vector3, spec: ShotSpec): ShotResult;
  spawnProjectile(spec: ProjectileSpec): void;
  /** Whose blast is being worked out this moment, for whoever hears it through `physics.radialListeners`. */
  readonly blasting?: 'player' | 'enemy' | null;
  /** Data-driven explosion: damage, impulses, FX, sound and shake, scaled by distance to the player. */
  explode(position: THREE.Vector3, spec: ExplosionSpec): void;
  /**
   * One body struck by a blast that is no sphere (the Mattock slug's wave beside its path, weapons/mattockFire.ts `slugWave`):
   * an explosive hit of `amount` on its middle, pushed down `dir` with `force` N s, rolled on `kind`'s rings at `reach`
   * (enemies/blast.ts) as blast `id` (`blastId`). Blood or sparks where it lands; the shooter's own, as any hit (a co-op guest's
   * goes to the host as a claim).
   */
  waveStrike?(enemy: EnemyInstance, dir: THREE.Vector3, amount: number, force: number, kind: ExplosionKind, reach: number, id: number, source: string): DamageResult;
  /** A new blast's number (DamageInfo.explosionId), so its strikes roll as one blast. */
  blastId?(): number;
  /** Muzzle helper for enemy guns. */
  enemyMuzzle(position: THREE.Vector3, dir: THREE.Vector3, kind: MuzzleKind, source?: THREE.Object3D): void;
  /**
   * Co-op: another player's blast of a kind whose wall of air travels (weapons/pressure.ts). What lies loose here is thrown
   * as the wall passes and nothing is hurt. False when the kind has no wave, and the caller throws it all at once.
   */
  pressureWave?(center: THREE.Vector3, kind: ExplosionKind, radius: number): boolean;
  /**
   * Co-op: a round somebody else's gun landed on `enemy`, as the world shows it: blood or sparks where it struck and the
   * sound of it there. Nothing for the shooter alone (no marker, no 2D sound, no hit-stop).
   */
  remoteHit?(enemy: EnemyInstance, damage: DamageInfo, result: DamageResult): void;
  /** Co-op guest: the host says the local player's hit killed, and the gun did not announce it when it fired. */
  killConfirm?(point: THREE.Vector3, headshot: boolean): void;
  /** Co-op guest: the host says the local player's hit took a limb. */
  severConfirm?(point: THREE.Vector3): void;
  /**
   * Active protection hook (Frame Point Defence): intercepts up to `max` live enemy rockets, grenades, or shells
   * within `radius` m of `center` (or on a course entering `radius`), retiring them quietly without detonating.
   * `onIntercept` receives a scratch vector valid only during the callback. Returns the number intercepted.
   */
  interceptEnemyProjectiles?(
    center: THREE.Vector3,
    radius: number,
    max: number,
    onIntercept?: (at: THREE.Vector3) => void,
  ): number;
  /** True when any live enemy rocket is within `radius` m of `center` (Frame Countermeasure Rack auto-flares). */
  hasIncomingEnemyMissile?(center: THREE.Vector3, radius: number): boolean;
  /** Fills `out` with up to `out.length` live enemy grenades within `maxDist` m of `center`. Returns count. */
  listIncomingGrenades?(center: THREE.Vector3, maxDist: number, out: IncomingGrenade[]): number;
  /** Grabs the best live enemy grenade within reach and hurls it down `forward` as a player grenade. */
  throwBackGrenade?(eye: THREE.Vector3, forward: THREE.Vector3, playerVel: THREE.Vector3, damageMult?: number): ThrowbackResult | null;
  /** Bats a live grenade within a melee swing cone straight down `forward`; returns hit world point or null. */
  batGrenade?(eye: THREE.Vector3, forward: THREE.Vector3, reach?: number, speed?: number, includeOwn?: boolean, how?: GrenadeReturn): THREE.Vector3 | null;
  /** Punts all live enemy grenades within `radius` m of `center` away from `awayFrom` (Distraint Frame melee/stomp). */
  puntEnemyGrenades?(center: THREE.Vector3, radius: number, awayFrom: THREE.Vector3, speed?: number): number;
  /** The player's own thrown frags, in flight or lying, into `out` (Elite Troops answer them). Returns the count. */
  listPlayerGrenades?(out: readonly { position: THREE.Vector3; fuse: number; speed: number }[]): number;
  /** Takes the player's frag nearest `at` (within `reach`) out of the world: someone has it in his hand. Its fuse, or -1. */
  takePlayerGrenade?(at: THREE.Vector3, reach: number): number;
}

// ---------------------------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------------------------

export type EnemyId =
  | 'husk' | 'trooper' | 'gunner' | 'brute' | 'stalker' | 'rocketeer' | 'sniper' | 'riot'
  | 'leaper' | 'bomber' | 'burner' | 'warden' | 'skitter' | 'drone' | 'juggernaut' | 'titan'
  | 'spitter' | 'hound' | 'butcher' | 'bloater' | 'clone_haywire' | 'howler' | 'lurker'
  | 'turned_bailiff' | 'damaged_titan' | 'misprint' | 'remainder'
  | EliteEnemyId;

/** Elite Troops, Endless Humans Overtime's second faction (enemies/outpost/elite). */
export type EliteEnemyId =
  | 'elite_trooper' | 'elite_gunner' | 'elite_smg' | 'elite_lmg' | 'elite_brute' | 'elite_rocketeer' | 'elite_sniper'
  | 'elite_riot' | 'elite_warden' | 'elite_flamer' | 'elite_advisor';

export type BurnMode = 'sticky' | 'direct';
export type { BurnKind } from './contracts';

export interface EnemyInstance {
  /** Avoid counting the transport's killing hit a second time on the troops it just launched. */
  bailout?: { source: string; until: number };
  readonly uid: number;
  readonly id: EnemyId;
  readonly char: CharacterInstance;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  yaw: number;
  health: number;
  maxHealth: number;
  /** Absorbs damage first, like armour plates. */
  armor: number;
  alive: boolean;
  /** Base kill score. */
  score: number;
  /** Chest position, for lock-on and arcs. */
  readonly center: THREE.Vector3;
  isBoss: boolean;
  /** Seconds left of being frozen by frost. */
  frozen: number;
  /** Seconds left of burning. */
  burning: number;
  /**
   * Times as fast his fire runs while he burns: 1, or thermite's (weapons/kilnMods.ts `KILN_MODS.thermite.burnRate`). The
   * char, the burn damage and the burning through all go by it; back to 1 when the fire is out. Unset is 1.
   */
  burnRate?: number;
  /**
   * What he burns with, for its sound: napalm (sticky or direct fire), white phosphorus, or ordinary fire. Unset is ordinary.
   * Kept for the rest of a burn, so the corpse sounds as the man did.
   */
  burnKind?: BurnKind;
  /**
   * A human badly burnt (src/enemies/burnt.ts): he never talks normally again, on the radio or off it. Set for good once he
   * has burnt past `BURNT_COOKED`; while he is on fire he is silent anyway.
   */
  burnt?: boolean;
  /** Sparks where anything else would bleed. */
  readonly machine: boolean;
  /** World time an exploding bolt stuck in him goes off, while it is in him. He runs to his friends. */
  bolted?: number;
  /** Optional HUD display name overriding the default archetype label (e.g. scripted boss NPCs). */
  displayName?: string;
  /** True for scripted story NPCs that manage their own HUD markers and skip normal AI ticks. */
  scriptedNpc?: boolean;
  /** Alive, and out of the fight for good (enemies/outpost/medic.ts): the HUD does not point at him. */
  outOfIt?: boolean;
  /** Optional named health segments for multi-segment bosses (e.g. Provost Marshal: CAUTION / ARREST / SENTENCE). */
  bossSegments?: readonly BossSegmentState[];
}

export interface BossSegmentState {
  /** Not a wound but his nerve: drawn pale, so it is never mistaken for his health. */
  pale?: boolean;
  readonly label: string;
  /** 0..1 remaining fraction inside this segment. */
  readonly fill: number;
  /** True for the segment currently taking damage. */
  readonly active: boolean;
  /** True once this segment has been broken through. */
  readonly broken: boolean;
}

export interface EnemyRayHit {
  surface?: import('./contracts').SurfaceImpact;
  enemy: EnemyInstance;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  bone: number;
  region: GoreRegion;
}

export interface DamageResult {
  dealt: number;
  killed: boolean;
  headshot: boolean;
  severed: GoreRegion[];
  /** Hit armour, a shield or an immune spot; suppresses blood. */
  blocked: boolean;
  /** A round parted in the air by a swordsman's blade: it never reached him, and goes no further. */
  cut?: boolean;
  /** What a plate, helmet, shield or ward made of the round. Unset when no armour was in the way. */
  armour?: ArmourOutcome;
  /** The armour in the way was a helmet (only with `armour` from a plate). Chatter says helmet lines for it, not plate lines. */
  helmet?: boolean;
  /** A surviving head hit actually dazed or felled him, including a round his helmet stopped. */
  headStun?: boolean;
  /**
   * Co-op guest only: this hit should kill by the guest's own reckoning. The body dies on the host's word, so `killed` stays
   * false; what tells the shooter of a kill (the marker, the headshot's sound, hit-stop) goes by this, at once.
   */
  killSoon?: boolean;
  /**
   * Co-op guest only: the body was already reckoned dead by an earlier hit of this player's (the rest of a blast's pellets,
   * a rocket's splash after its own contact). In single player this round met a corpse: it marks the body and tells the
   * shooter nothing.
   */
  doomed?: boolean;
  /**
   * Co-op guest only, with kill prediction on: this machine is sure enough of the kill to start the death now, on the frame
   * of the shot. `fall`: the body drops limp, as a knockdown the host's `kill` turns into the corpse (and a wrong guess into a
   * get-up). `kill`: beyond doubt, so the whole death is played here at once (a head burst, a cut in two, a gib).
   */
  sure?: 'fall' | 'kill';
}

/** A kill as the shooter is told of one: decided here, or a co-op guest's own guess that the host will decide it. */
export const toldKill = (result: DamageResult): boolean => result.killed || result.killSoon === true;

/** Stopped: the armour took it all. Through: some reached the body. Broken: the piece was destroyed (with or without the rest getting in). */
export type ArmourOutcome = 'stopped' | 'through' | 'broken';

/** The player's aircraft, as an enemy chopper sees it. */
export interface FriendlyAircraft {
  readonly position: THREE.Vector3;
  /** Rounds landed: it loses this many seconds on station. */
  hit(seconds: number): void;
}

export interface HijackableVehicle {
  readonly id: number;
  readonly kind: 'humvee' | 'truck' | 'tank' | 'chopper' | 'transport' | 'doorGunner';
  readonly label: string;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly health: number;
  readonly maxHealth: number;
  /** True for armored vehicles (tanks) that require a quick hatch-rip hold instead of instant board. */
  readonly armored: boolean;
  /** True for airborne rotorcraft (hijacked mid-air via Gaff grapple or jet-jump). */
  readonly airborne: boolean;
  /** Distance from the query point in meters. */
  readonly distance: number;
}

export interface HijackClaim {
  /** Local ownership transfer only. Peers reconstruct the same hull from kind. */
  readonly groundRoot?: THREE.Group;
  readonly airframe?: import('../progression/callins/airframe').CapturedAirframe;
  readonly kind: 'humvee' | 'truck' | 'tank' | 'chopper' | 'transport' | 'doorGunner';
  readonly position: THREE.Vector3;
  readonly yaw: number;
  readonly velocity: THREE.Vector3;
  readonly healthFraction: number;
}

export interface VehicleGrappleHit {
  readonly vehicleId: number;
  readonly kind: 'humvee' | 'truck' | 'tank' | 'chopper' | 'transport' | 'doorGunner';
  readonly point: THREE.Vector3;
  readonly localOffset: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly distance: number;
}

export interface VehicleRadarTarget {
  readonly id: number;
  readonly kind: 'humvee' | 'truck' | 'tank' | 'chopper' | 'transport' | 'doorGunner';
  readonly label: string;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly airborne: boolean;
}

/** Enemy vehicles, for whatever resolves a hit. A collider that is not a live vehicle's answers false, and the caller carries on as for any wall. */
/** One weak spot of an armoured machine, for the Sabot's analyser scope. */
export interface WeakPoint {
  readonly position: THREE.Vector3;
  /** Sabot darts there to finish the machine as it is now. */
  darts: number;
  label: string;
}

/** What the analyser reads off a machine under the crosshair. */
export interface VehicleReading {
  name: string;
  health: number;
  maxHealth: number;
  armoured: boolean;
}

export interface VehicleTargets {
  /** Fills `out` with the weak points of every live armoured machine, and returns how many. */
  weakPoints?(out: WeakPoint[]): number;
  /** The live machine `collider` belongs to, or null. */
  reading?(collider: RAPIER.Collider | null): VehicleReading | null;
  /** Anything with no blast behind it. */
  shot(collider: RAPIER.Collider | null, point: THREE.Vector3, amount: number, source: string, quiet?: boolean): boolean;
  /** A rocket or a shell landing on it. Its blast then comes through `blast` like anyone else's. */
  direct(collider: RAPIER.Collider | null, point: THREE.Vector3, amount: number, kind: ExplosionKind, source: string): boolean;
  /** Returns how many were caught. */
  blast(center: THREE.Vector3, spec: ExplosionSpec): number;
  /** Writes where the enemy chopper is. False when none is up. */
  chopperAt(out: THREE.Vector3): boolean;
  /** Writes every live vehicle and aircraft a launcher could paint into `out`, and returns how many. */
  paintable?(out: MissileTarget[]): number;
  /** The player's aircraft has come on station, or with null, left. */
  setFriendly(aircraft: FriendlyAircraft | null): void;
  /** Distraint Frame boost kick, tested once per target in front of the pilot. */
  frameKick?(feet: THREE.Vector3, forward: THREE.Vector3): number;
  /** Distraint Frame charge against vehicles: destroys & tosses soft vehicles, staggers tanks. */
  frameCharge?(at: THREE.Vector3, dir: THREE.Vector3): 'soft' | 'tank' | null;
  /** One stake, one collider. A wall in front of a machine stops the stroke. */
  frameStake?(collider: RAPIER.Collider, point: THREE.Vector3, dir: THREE.Vector3, amount: number, charged: boolean): boolean;
  /** Distraint Frame stomp or backhand against nearby vehicles & wrecks. */
  frameBlow?(at: THREE.Vector3, radius: number, damage: number, dir: THREE.Vector3 | null, source: string, struck?: Set<number>): number;
  /** Finds the nearest live enemy vehicle within `maxDist` m that the player can hijack right now. */
  findHijackable?(point: THREE.Vector3, maxDist: number): HijackableVehicle | null;
  /** Looks up a live enemy vehicle by id and writes its current world anchor given a local hull offset (for Gaff rope). */
  grappleAnchor?(vehicleId: number, localOffset: THREE.Vector3, outPos: THREE.Vector3): boolean;
  /** Tests whether a collider belongs to a live hijackable enemy vehicle (for Gaff harpoon latching). */
  resolveGrapple?(collider: RAPIER.Collider | null, point: THREE.Vector3, normal: THREE.Vector3, distance: number): VehicleGrappleHit | null;
  /** Ejects enemy crew cleanly (updating wave queues safely), retires the enemy vehicle, and returns its transform for takeover. */
  hijack?(vehicleId: number, localDriver?: boolean): HijackClaim | null;
  /** Crush lighter vehicles and wrecks under a moving tank. */
  crushUnderTracks?(center: THREE.Vector3, yaw: number, tank: import('../vehicles/drive/impact').Footprint): boolean;
  pushWrecks?(center: THREE.Vector3, radius: number, velocity: THREE.Vector3, mass: number): number;
  /** Resolves a high-speed ram or kamikaze collision between a player vehicle and live enemy vehicles. */
  vehicleRam?(center: THREE.Vector3, radius: number, velocity: THREE.Vector3, mass: number, source: string): { hit: boolean; armored: boolean; killed: boolean; point: THREE.Vector3 } | null;
  /** Writes live enemy vehicle radar tracks (position + velocity + airborne flag) for AA lead pips & jet missile lock-on. */
  listTargets?(out: VehicleRadarTarget[]): number;
}

/**
 * What the Gaff's hook has hold of: a man to be reeled in (`haul`), one plate of his armour (`plate`), his shield (`shield`),
 * or somebody too heavy to reel, who meets the player half way (`tow`, the harpoon's own).
 */
export type HookBite = 'haul' | 'plate' | 'shield' | 'tow';
/** Still on the line, torn off him, handed to an execution, or lost (he died, or got loose). */
export type HookStep = 'on' | 'torn' | 'executed' | 'lost';

export interface HookSystem {
  /** The hook meets a body. Null: nothing special, it lands as a harpoon does (co-op, PvP, machines, mission people). */
  bite(enemy: EnemyInstance, point: THREE.Vector3, dir: THREE.Vector3, region: GoreRegion, bone: number): HookBite | null;
  /** One frame of the line. `at` gets where the hook is, `along` the way its point faces. */
  step(dt: number, reel: boolean, eye: THREE.Vector3, at: THREE.Vector3, along: THREE.Vector3): HookStep;
  /** The line is cut or put away: whoever is on it is let go. */
  drop(): void;
}

export interface EnemySystem extends GameSystem {
  /** Builds routes and cover once the world's navigation grid exists. */
  prepareMap?(): void;
  readonly alive: readonly EnemyInstance[];
  /** Refresh the damageable gear after a late change to a soldier's plates. */
  attachCorpsePlates?(enemy: EnemyInstance): void;
  /** Null on any page with no vehicles, which is every page of the swarm. */
  readonly vehicles?: VehicleTargets | null;
  /** Spawned enemies not yet killed in this wave, including those queued. */
  readonly remaining: number;
  spawn(id: EnemyId, position: THREE.Vector3): EnemyInstance | null;
  /** `throughShields`: this round pierces a shield, so a wide shield's face does not stop it (elite/shield.ts). */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, precise?: boolean, throughShields?: boolean): EnemyRayHit | null;
  /** All enemies along a ray, nearest first, up to `limit`. */
  raycastAll(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, limit: number, precise?: boolean, throughShields?: boolean): EnemyRayHit[];
  /** The one place damage reaches an enemy. */
  applyDamage(enemy: EnemyInstance, damage: DamageInfo): DamageResult;
  /** What the Gaff's grapple hook does to a body it bites (enemies/hook.ts). Absent on a stand-in. */
  readonly hooks?: HookSystem;
  /** Knocks a living man flat along `dir` at `speed` m/s; he lies and gets up as after a blast. False for a boss, machine or held body. */
  knockdown?(enemy: EnemyInstance, dir: THREE.Vector3, speed: number): boolean;
  /**
   * The one place a weapon, call-in or perk sets an enemy alight (`burn`: at least `seconds` more), freezes it (`freeze`: for
   * `seconds`), leaves a live bolt in it (`bolt`: its fuse) or concusses it (`daze`: the Mattock's rubber round and flash shell). A co-op guest's goes to the host as a claim.
   */
  afflict(enemy: EnemyInstance, kind: 'burn' | 'freeze' | 'bolt' | 'daze', seconds: number, burnMode?: BurnMode): void;
  /** Writes enemies within `radius` into `out` and returns its length. */
  query(center: THREE.Vector3, radius: number, out: EnemyInstance[]): number;
  killAll(source: string): void;
  /** A stunned or kneeling man the player can hop over (kicks-and-parkour plan 3.8). Optional so a stand-in need not have it. */
  hoppable?(e: EnemyInstance): boolean;
}

export type WavePhase = 'intermission' | 'spawning' | 'clearing' | 'boss';

export interface WaveSystem extends GameSystem {
  readonly wave: number;
  readonly phase: WavePhase;
  /** Seconds until the next wave during intermission. */
  readonly nextWaveIn: number;
  start(): void;
}

// ---------------------------------------------------------------------------------------------
// Progression
// ---------------------------------------------------------------------------------------------

export type PerkId =
  | 'bloodthirst' | 'hellfire' | 'berserk' | 'adrenaline' | 'slowmo'
  | 'chainStorm' | 'butcher' | 'skyfall' | 'chainReaction' | 'overdrive' | 'geneva'
  // Implants v2 streak implants (docs/proposals/implants-v2.md)
  | 'interrogator' | 'diveBomber' | 'frenzy' | 'demolitions' | 'executioner'
  | 'deadeye' | 'reputation' | 'rampage' | 'unseen' | 'momentum' | 'squadLeader'
  | 'coldFront' | 'switchback' | 'repoMan' | 'liveWire';

export type CallInId = 'airstrike' | 'warthog' | 'doorGunner' | 'sentry' | 'attackChopper' | 'orbital' | 'ac130' | 'frame' | 'blackSun' | 'nuke';

export type PowerupId =
  | 'quad' | 'haste' | 'vampire' | 'ricochet' | 'shock' | 'ghost' | 'magnet' | 'regen' | 'frostNova' | 'timeWarp';

/** `health` is the stim pickup: it puts one stim in the player's kit (progression/stims.ts) and heals nothing itself. */
/** The shape a thing has on the minimap and the compass (ui/hud/mapIcons.ts). */
export type MapIcon =
  | 'objective' | 'health' | 'ammo' | 'armor' | 'powerup' | 'cache' | 'shop' | 'upgrade' | 'gun' | 'gold' | 'person'
  | 'sentry' | 'turret' | 'mech' | 'tiamat' | 'car' | 'tank' | 'heli' | 'jet' | 'ping' | 'repair';

export type PickupKind = 'health' | 'ammo' | 'armor' | 'megaHealth' | 'heavyArmor' | 'weaponCache' | PowerupId;

export interface ActiveEffect {
  id: PerkId | PowerupId;
  label: string;
  color: string;
  remaining: number;
  duration: number;
  stacks: number;
}

/** Live trigger progress for a fitted Streak Implant, shown on the HUD (e.g. "BUTCHER 3/4"). */
export interface StreakProgress {
  id: PerkId;
  label: string;
  color: string;
  /** Current count toward activation. */
  current: number;
  /** Target count required to trigger. */
  need: number;
  /** Seconds left on rearm cooldown, or 0 when ready. */
  rearming: number;
}

export interface ProgressionSystem extends GameSystem {
  /** No lazy model creation when a gunner checks whether the target is piloting. */
  readonly pilotedWalker?: Pick<import('../frame/controller').Walker, 'feet' | 'velocity'>;
  readonly driveables?: import('../vehicles/drive/manager').DriveableManager;
  readonly score: number;
  readonly kills: number;
  readonly headshots: number;
  readonly highScore: number;
  /** Consecutive kills within the combo window. */
  readonly combo: number;
  /** 0..1 of the combo window left. */
  readonly comboTimer: number;
  /** Current score multiplier. */
  readonly multiplier: number;
  readonly effects: readonly ActiveEffect[];
  /** Live trigger progress pills for fitted streak implants (non-zero progress or rearming). */
  readonly streakProgress?: readonly StreakProgress[];
  readonly callIns: ReadonlySet<CallInId>;
  /** Set while the player is choosing a strike position. */
  readonly targeting: CallInId | null;
  isActive(id: PerkId | PowerupId): boolean;
  /** How long a perk runs for this player, seconds, at the Mk tier of its implant. */
  perkSeconds?(id: PerkId | PowerupId): number;
  /** Forces a perk on, for tests and debug. */
  grant(id: PerkId | PowerupId): void;
  grantCallIn(id: CallInId): void;
  /** Straight into a gunner's seat, with no key and nothing earned. */
  boardCallIn(id: CallInId, over?: THREE.Vector3): void;
  /** Into the Packmule's door on a fixed flight, with no way out and no clock. A mission's insertion. */
  boardFlight(flight: Flight): void;
  /** Points for something that is not a kill: a vehicle, say. */
  award(points: number, reason: string, position?: THREE.Vector3): void;
  /** Carries a mission's tally across a restart, which a new run would otherwise zero. */
  resume(score: number, kills: number, headshots: number): void;
  /** Puts the combo here with a fresh window, for tests and debug. What it would have paid on the way up waits for the next kill. */
  setCombo(combo: number): void;
  /** Drops a pickup in the world. */
  spawnPickup(kind: PickupKind, position: THREE.Vector3): void;
  /** One that stays where it is put, for a mission to leave lying about. */
  placePickup(kind: Exclude<PickupKind, 'weaponCache'>, position: THREE.Vector3): void;
  /** Seconds until a call-in can be earned again. */
  callInCooldown(id: CallInId): number;
  /** True while the aim would put the player inside the blast. */
  readonly dangerClose: boolean;
  /** Everything worth a dot on the minimap, including weapon caches. */
  readonly pickups: readonly { kind: PickupKind; position: THREE.Vector3; active: boolean }[];
  /** The player's stims: carried, injected on the stim key. */
  readonly stims: StimKit;
}

/** The stims the player carries. Health pickups put stims in here; the stim key spends one on the player. */
export interface StimKit {
  readonly count: number;
  readonly max: number;
  /** 0..1 through an injection, or -1 when none is going. While one goes the player cannot fire, aim or reload. */
  readonly injecting: number;
  /** Adds up to `n`, capped at `max`. Returns how many went in. */
  give(n: number): number;
  /**
   * Takes one stim for something other than the player's own injection, such as reviving a wounded ally. No animation, no
   * heal, no sound: the caller does those. False when there is none to take. Nothing calls this yet (Outpost Defense piece 2).
   */
  spend(): boolean;
}

// ---------------------------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------------------------

export interface SonarState {
  /** Seconds until the next ping. */
  readonly wait: number;
  /** The whole cooldown as it stands. It shortens when few enemies are left. */
  readonly limit: number;
  /** Seconds the enemies stay lit. */
  readonly live: number;
  /** A co-op teammate pinged from `origin`: everyone sees what it lights. */
  share?(origin: THREE.Vector3): void;
}

/** The page's contract. Code that runs before systems exist reads `ACTIVE` from contracts/select.ts instead. */
export interface ContractSystem extends GameSystem {
  readonly def: ContractDef;
  readonly sonar: SonarState;
}

// ---------------------------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------------------------

/** A full-screen panel that replaces the on-foot widgets. `update` runs after the camera, once a frame. */
export interface SeatPanel {
  readonly el: HTMLElement;
  update(): void;
  /** A hit marker due. True if the panel shows it in its own sight, and the crosshair's is not wanted. */
  hit?(kind: import('../ui/hud/crosshair').HitKind): boolean;
}

export interface InstinctHudMarker {
  /** World-space position above the executable soldier's head. */
  readonly position: THREE.Vector3;
  /** True when this soldier is the currently locked crosshair-nearest target inside 8 m with LOS. */
  readonly targeted: boolean;
}

export interface InstinctHudState {
  /** True while holding RMB with katana drawn in single-player. */
  readonly active: boolean;
  /** Highlighted executable soldiers within 12 m. */
  readonly markers: readonly InstinctHudMarker[];
  /** Number of active entries in `markers` (reused buffer). */
  readonly count: number;
  /** True when a target is picked (within 8 m, clear LOS, nearest crosshair). */
  readonly hasTarget: boolean;
}

export interface HudSystem extends GameSystem {
  performanceSample?(sample: import('./frameHealth').FrameSample): void;
  /** Top-centre banner, e.g. 'WAVE 5'. */
  banner(text: string, subtext?: string, color?: string): void;
  /** Kill feed line. */
  feed(text: string, color?: string): void;
  /** Crosshair hit marker. */
  hitMarker(kind: 'body' | 'head' | 'kill' | 'armor' | 'armorThrough' | 'armorBroken'): void;
  /** The name of a move just done, called out small under the crosshair, as a fighting game does. Optional for stand-ins. */
  /** `gold`: a parry, big and unmistakable. `bad`: something was done to the player. */
  callout?(text: string, tone?: 'gold' | 'bad'): void;
  /** A hold under way (a capture, a revive): the ring round the crosshair at `fill`, 0 to 1, this frame; 1 is done. Optional for stand-ins. */
  hold?(fill: number): void;
  /** Score text that floats up from a world position. */
  floatText(position: THREE.Vector3, text: string, color?: string): void;
  /** A world position marker, e.g. a weapon cache or powerup. Returns a remover. `icon`: its shape on the maps, the objective's unless said. */
  marker(position: THREE.Vector3, label: string, color?: string, persistent?: boolean, icon?: MapIcon): () => void;
  /** The same, on something that moves. `target` must stay valid until the remover is called. */
  /** `tag`: a co-op friend's name tag. Tags that would be printed over each other are stacked, one line under the other. */
  /** `icon`: also puts it on the minimap, as that shape. Without one the minimap leaves it out, as most of these are drawn there already. */
  follow(target: THREE.Vector3, label: string, color?: string, tag?: boolean, persistent?: boolean, icon?: MapIcon): () => void;
  /** Start backdrop downloads and return the draw to run after world warm-up, if this menu has one. */
  prefetchMenu?(): (() => Promise<void>) | undefined;
  /** Loading screen progress. */
  loading(fraction: number, label: string): void;
  showScreen(screen: 'splash' | 'menu' | 'pause' | 'gameover' | 'guide' | 'settings' | 'none'): void;
  /** Puts up a seat's panel. Null brings the on-foot HUD back. */
  seat(panel: SeatPanel | null): void;
  /** 0 clear to 1 gone: the eyes have stopped working, and a readable minimap would say otherwise. */
  dazzle?(amount: number): void;
  /** Katana Instinct overlay state (skull markers and bottom-center `[LMB] Execute` prompt). */
  setInstinct?(state: InstinctHudState | null): void;
}

// ---------------------------------------------------------------------------------------------
// Events and context
// ---------------------------------------------------------------------------------------------

// Physical head hits still drive hit reactions. Only shots count toward accuracy, score and headshot streaks.
export function countsAsHeadshot(d: DamageInfo): boolean {
  return (d.type === 'bullet' || d.type === 'pellet') && d.trick !== 'selfPistol'
    && d.source !== 'scramble_pistol' && !d.source.startsWith('execute_');
}

/** The crash of the player's own called-in aircraft (progression/callins/crash.ts): it never hurts the player and sets off no barrel, nor does what it breaks. */
export const spares = (source: string): boolean => source.endsWith('_crash');

/** Scripted finishers name their scene. Older kill events use the generic source. */
export function isExecutionSource(source: string): boolean {
  return source === 'execution' || source.startsWith('execute_');
}

export interface KillEvent {
  enemy: EnemyInstance;
  damage: DamageInfo;
  /** Snapshot before the chip listeners retire their marks and spend the ambush. */
  tagged?: boolean;
  phaseAmbush?: boolean;
  headshot: boolean;
  gibbed: boolean;
  sliced: boolean;
  /** Regions the enemy had lost by the time it died. */
  severedCount: number;
  /** Player state at the moment of the kill, for style scoring. */
  playerAirborne: boolean;
  playerSliding: boolean;
  playerWallRunning: boolean;
  playerSpeed: number;
  distance: number;
  /** Same value for every kill from one explosion. */
  explosionId: number | null;
}

/** A real dive reached a soldier. A scene can take the rest of the fall and fire the landing once. */
export interface AirLanding {
  enemy: EnemyInstance;
  kind: 'blade' | 'slam';
  fall: number;
  onKill: () => void;
}

declare module './contracts' {
  interface PlayerSystem {
    bufferDash?(): void;
    airAssassinateExec?: (landing: AirLanding) => boolean;
  }

  interface DamageInfo {
    /** Same value for every hit from one explosion. KillEvent.explosionId reads it. */
    explosionId?: number;
    /** Damage multiplier on the head. Unset means the default of 2. */
    headshotMult?: number;
  }

  interface Ctx {
    weapons: WeaponSystem;
    viewmodel: ViewmodelRig;
    combat: CombatSystem;
    enemies: EnemySystem;
    waves: WaveSystem;
    progression: ProgressionSystem;
    contracts: ContractSystem;
    hud: HudSystem;
  }

  interface GameEvents {
    'run:start': Record<string, never>;
    'run:end': { score: number; wave: number; kills: number };

    /** `note`: what the shot adds for the other players' screens in co-op (FireNote). The object is reused: read it at once. */
    'weapon:fired': { weapon: WeaponId; origin: THREE.Vector3; dir: THREE.Vector3; note?: FireNote; suppressed?: boolean };
    /** Hitscan world geometry impact (non-enemy), for stealth bullet-impact acoustics. `position` is reused: copy it to keep it. */
    'weapon:impact': { position: THREE.Vector3; surface: SurfaceKind; weapon: WeaponId; suppressed: boolean };
    /** First active frame of an actual PvP swing or kick, even if it meets only air. */
    'melee:contact': { weapon: WeaponId; kind: 'light' | 'heavy' | 'lunge' | 'kick' };
    /** A melee swing drew this (MeleeFx), for the other players' screens in co-op. The object is reused: read it at once. */
    'melee:fx': MeleeFx;
    /**
     * A weapon effect that lasts ended, for the other players' screens in co-op: the Lance's sustained beam, its giant ball
     * (`at` and `normal`: where it went off), the Kiln's stream, the rotary cannon's barrage (`spin`). Each begins with a `weapon:fired` of that kind.
     * `whine` is the rotary cannon's barrels alone: `on` as they begin to turn (its spin-up), off as they run down.
     */
    'weapon:loop': { weapon: WeaponId; kind: 'beam' | 'giant' | 'hose' | 'spin' | 'whine'; on: boolean; at: THREE.Vector3; normal: THREE.Vector3 | null };
    'weapon:switched': { from: WeaponId; to: WeaponId };
    'weapon:reload':
      | { weapon: WeaponId; phase: 'start'; duration: number; fromEmpty: boolean; shells: number; launcher: boolean }
      | { weapon: WeaponId; phase: 'end' };
    'weapon:empty': { weapon: WeaponId };
    'weapon:unlocked': { weapon: WeaponId };

    'enemy:spawned': { enemy: EnemyInstance };
    'enemy:hit': { enemy: EnemyInstance; damage: DamageInfo; result: DamageResult };
    /**
     * A living man's body took a hit and reacts to it, on every screen: the host's, a guest's own guess and a hit the host decided
     * that a guest only shows (which emits no `enemy:hit`). Audio's soldier pain grunts (audio/hitGrunts.ts) follow it. Local, never sent.
     */
    'enemy:pained': { enemy: EnemyInstance; damage: DamageInfo; result: DamageResult };
    /** Local death on every screen, before recycling the soldier, even when a guest gets no kill credit. */
    'enemy:deathVoice': EnemyInstance;
    'enemy:killed': KillEvent;
    'enemy:stripped': { enemy: EnemyInstance; damage: DamageInfo };
    /** One event a region lost. `cut` is on the first of a cut's events only: the region the cut was made at (co-op sends that one). */
    'enemy:severed': { enemy: EnemyInstance; region: GoreRegion; damage: DamageInfo; cut?: GoreRegion };
    /**
     * A katana kill's cut went through these plates (bit i: `Enemy.plates[i]`) and broke them (gore/armourCut.ts), where the
     * kill was decided; `bones` the bone of each, lowest bit first. Emitted ahead of the cut's own `enemy:severed`; co-op sends
     * it so every screen bursts the same plates.
     */
    'enemy:armourCut': { enemy: EnemyInstance; plates: number; bones: readonly number[]; damage: DamageInfo };
    /** A riot shield shattered (strain, direct blast, heavy slug/choke, or full Lance): host-authoritative event synced to co-op guests. */
    'enemy:shieldBroken': { enemy: EnemyInstance; dir: THREE.Vector3; point: THREE.Vector3 };
    /** A Gaff harpoon impaled a riot shield and pinned shield + spear to the enemy's chest: synced to co-op guests. */
    'enemy:shieldPinned': { enemy: EnemyInstance; dir: THREE.Vector3; point: THREE.Vector3 };
    /** A kick-killed corpse splatted on a wall (enemies/kickKills.ts): host-authoritative splatter + packed splat outcome. */
    'kick:splat': { uid: number; point: THREE.Vector3; normal: THREE.Vector3; speed: number; splat: number };

    'wave:start': { wave: number; total: number; boss: boolean };
    'wave:clear': { wave: number; bonus: number };

    'perk:start': { id: PerkId | PowerupId; seconds: number; label: string; color: string };
    'perk:end': { id: PerkId | PowerupId };
    'callin:ready': { id: CallInId };
    'callin:used': { id: CallInId; position: THREE.Vector3 };
    'nuke:detonated': { position: THREE.Vector3 };
    /** Co-op, on the host: another player called one in. Not `callin:used`, which is this player's own hand, score and report. */
    'callin:teammate': { id: CallInId; slot: number; position: THREE.Vector3 };
    'combo:changed': { combo: number };
    'score:gain': { points: number; reason: string; position?: THREE.Vector3 };
    'pickup:collected': { kind: PickupKind; position: THREE.Vector3 };

    /** The left hand has started for the helmet. */
    'sonar:tap': Record<string, never>;
    /** The left hand taps the visor to toggle the Thermal brain chip on or off. */
    'thermal:tap': { on: boolean };
    /** The ring went out. `origin` is reused, so copy it to keep it. */
    'sonar:ping': { origin: THREE.Vector3 };
    /** The player started a stim injection. The heal lands `STIM.injectAt` seconds later. */
    'stim:inject': Record<string, never>;
    /** The Gun Kata brain chip went (contracts/chips.ts): co-op tells the host to expect a burst (net/world.ts). */
    'chip:kata': Record<string, never>;
    /**
     * A flashbang went off at `position`, wherever it had got to (Projectiles.explode): an enemy's own, or one the player
     * kicked, threw back, batted or shot. `by` is the enemy uid that threw it (0 unknown); `returned` once a player sent it back.
     * The payload's vector is scratch: copy it. Never on a co-op guest's copy of the host's grenade (the host's word is `bang`).
     */
    'flashbang:bang': { position: THREE.Vector3; by: number; returned: boolean };
    /**
     * A player sent a live enemy grenade back (weapons/throwback.ts). Fired on the host (and alone), a guest's through the host.
     * `how`: 'throw' grabbed and thrown ([G]), 'kick' a kick or the Distraint Frame's punt, 'slice' a sword or other melee
     * swing batting it, 'shot' shot in mid-air (it goes off where it is). `thrower`: the enemy uid that threw it, or null.
     * `kind`: 'frag' or 'flash'. `pos`: where it was when it was sent back (a fresh vector, safe to keep).
     */
    'grenade:returned': { how: GrenadeReturn; thrower: number | null; kind: 'frag' | 'flash'; pos: THREE.Vector3 };

    /** Executions (enemies/outpost/executions): a scene began on `enemy`. Single player only. */
    'execution:start': { enemy: EnemyInstance; kind: string };
    /** The scene's one kill: what the reward gave. */
    'execution:kill': { enemy: EnemyInstance; kind: string; health: number; armour: number; takedown?: boolean };
    /** The player is free again. `aborted`: a level script, a reset or the map took it away. */
    'execution:end': { enemy: EnemyInstance; kind: string; aborted: boolean };
    /** A level script is about to take the player (a cutscene, a section change): a scene under way ends now, its kill counted. */
    'execution:abort': { reason: string };
  }
}

/** How a player sent an enemy grenade back (`grenade:returned`). */
export type GrenadeReturn = 'throw' | 'kick' | 'slice' | 'shot';

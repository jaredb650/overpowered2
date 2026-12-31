/**
 * Another player's weapons, as this screen shows them in co-op: the remote FX table, and the `Watcher` that draws from it.
 *
 * The rule (owner, 2026-11-18): everything that happens on one player's screen happens on the others'. So a friend's shot is
 * not a look-alike drawn by co-op code. It is the shooter's own code run again here from the friend's body: the same
 * `Combat.fireRay` (tracers, wall impacts, decals, needles, sparks, bursts, exits through cover), the same `Raufoss`, the same
 * `Lance` class, the same projectile pool. Two switches make that harmless: `Combat.watching` (a strike and a blast do
 * nothing, no corpse, map object or vehicle is touched, no blood is drawn) and `ProjectileSpec.cosmetic`. The damage is the
 * shooter's own game's, checked by the host; the blast, the blood and the kill reach this screen by their own events.
 *
 * `REMOTE_FX` says, weapon by weapon, what leaves the gun for a watcher, and `REMOTE_MODS` what each mod changes of it. A new
 * weapon or mod has to be added to both (they are `Record`s over every id, so `tsc` asks), and watch.test.ts holds each row
 * to what the weapon's own row fires.
 *
 * The wire is src/net/world/remoteFire.ts; the friend's body is src/net/remote.ts (`Shooter`).
 */
import * as THREE from 'three';
import { CG, type CharacterInstance, type Ctx, type LoopHandle, type PlayOptions, type SlashKind } from '../core/contracts';
import type { EnemyInstance, FireKind, FireNote, MeleeFx, ModId, ProjectileSpec, ShotSpec, WeaponId, WeaponModifiers } from '../core/gameplay';
import { lookup } from '../audio/catalog';
import { SeededRandom, clamp, randomInConeExact, randomInSpread } from '../core/math';
import type { Combat } from './Combat';
import { BELLOWS, LAUNCHER, OICW_LAUNCHER, SLOT8_OLD, TUNING, WEAPONS, shellReloadPlan, type SoundLayer, type WeaponDef } from './data';
import { FRIEND_EVERY } from './Flames';
import { streamOf } from './kilnMods';
import { Lance, type LanceHolder, type LanceHost, type LanceShot } from './lance';
import { MODS, moddedDef } from './mods';
import { ENERGY, KATANA_RICOCHET } from './melee/data';
import { KICK_RULES } from './melee/kickData';
import { deflectFx, kickBurstFx } from './melee/show';
import { FLURRY_SINK, StabHold, pullFx, stabCorpseAt, stabLivingAt } from './melee/stabSink';
import { Raufoss } from './raufoss';
import { Bellows } from './bellows';
import { Harpoon } from './harpoon';
import { backblast, fillShot } from './shot';
import { ventFlame } from './quiverEndings';
import { flashBurst, slugWave } from './mattockFire';
import { AUGER } from './auger';
import { AUGER_WATCHED, augerWave, sweepMen } from './augerFire';
import { THROWBACK } from './throwback';
import { RoundPacer, TWIN_SPACING } from './trommelSound';
import { spinupOffset } from '../audio/minigun';

// ---------------------------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------------------------

/**
 * How a weapon is drawn from outside.
 * - `rounds`: hitscan. Every round is the shooter's own ray run again here: tracer from the friend's muzzle, the impact and
 *   decal where it stops, through what it goes through.
 * - `pellets`: `rounds`, many a pull, each down the direction the shooter's own seed gave it.
 * - `projectile`: the flash and report here; the round itself flies as a cosmetic copy of the shooter's projectile.
 * - `lance`: a `Lance` of the friend's own (rail, beam, ball, giant ball).
 * - `hose`: the Kiln's stream, napalm and all, from the friend's nozzle.
 * - `melee`: the swing on the friend's body and its slash at their blade.
 * - `bellows`: a `Bellows` of the friend's own (weapons/bellows.ts): its pulse and its beam, and what it carries carried here.
 */
export type RemoteKind = 'rounds' | 'pellets' | 'projectile' | 'lance' | 'hose' | 'melee' | 'bellows';

export interface RemoteRow {
  kind: RemoteKind;
  /** What a watcher sees and hears, in plain words (docs/notes/coop.md lists these). */
  sees: string;
}

const BULLET = 'tracer from their muzzle to where the round stops, wall impact and bullet hole, flash, report, casing';

export const REMOTE_FX: Readonly<Record<WeaponId, RemoteRow>> = {
  smg: { kind: 'rounds', sees: BULLET },
  gimlet: { kind: 'rounds', sees: `${BULLET}; its launcher's grenade flies as a projectile` },
  harrow: { kind: 'rounds', sees: `${BULLET}, on through a body or a sheet of cover with the exit mark` },
  shear: { kind: 'rounds', sees: `${BULLET}; opening hyperburst fires two or three rounds in one tight cluster` },
  flail: { kind: 'rounds', sees: `${BULLET}, through thin cover` },
  shotgun: { kind: 'pellets', sees: 'every pellet the shooter fired, from the same seed: its tracer, impact and hole' },
  thresher: { kind: 'pellets', sees: 'every pellet of every shell, from the same seed' },
  deuce: { kind: 'pellets', sees: 'every pellet of each barrel, from the same seed; both barrels echo as the shooter hears them' },
  rocket: { kind: 'projectile', sees: 'the rocket in flight with its smoke, steering for their laser dot when the sight is on; the laser line itself' },
  quiver: { kind: 'projectile', sees: 'each missile leaving, turning onto the same mark or braiding in the helix salvo' },
  mgl: { kind: 'projectile', sees: 'each 40 mm grenade arcing from the revolving drum; sticky bombs clamp onto surfaces or targets with a pulsing beacon until detonation' },
  satchel: { kind: 'projectile', sees: 'each lobbed demolition satchel charge clamping onto surfaces or targets with a pulsing red beacon until remote detonation' },
  howitzer: { kind: 'projectile', sees: 'the 105 mm shell tearing through the air with supersonic vapor rings, rear venturi backblast, and a massive finisher detonation' },
  sabot: { kind: 'rounds', sees: 'the dart and its vapour wake, through walls and bodies with exit marks; Raufoss bursts and pellets when fitted' },
  awl: { kind: 'rounds', sees: 'the round and its wake, through cover' },
  furrow: { kind: 'rounds', sees: 'the round and its wake, through bodies and cover; a bayonet stab or charge as a swing on their body with its sound, and the charge\'s dash streaks' },
  auger: { kind: 'rounds', sees: 'the fat amber tracer through up to two bodies or 1.2 m of cover, the side-blast flash, the heavy impact where it stops, and a cone of fragment tracers out of every body and wall it leaves; the cannon case; men beside its line stagger (the host\'s)' },
  autocannon: { kind: 'projectile', sees: 'the shell in flight with its rings; a flak shell bursts in the air with its ring, sparks and fragment tracers' },
  sword: {
    kind: 'melee',
    sees: 'the swing on their body and the slash at their blade, heard as they hear it; the guard held up before their face; each '
      + 'shot it cuts: sparks, the two halves and the ring of steel at the cut; the energy blade glows and hums',
  },
  greatsword: {
    kind: 'melee',
    sees: 'the wide two-handed claymore swing and heavy slash arc on their body, heard as they hear it; the heavy guard held up; deflected shots spark and clang; bisecting kills chop targets apart immediately on contact',
  },
  knife: { kind: 'melee', sees: 'the swing on their body and the slash at their blade' },
  crowbar: { kind: 'melee', sees: 'the swing on their body and the slash at their blade' },
  shovel: { kind: 'melee', sees: 'the swing on their body and the slash at their blade' },
  fists: { kind: 'melee', sees: 'empty hands, punch gesture and swing sound' },
  baton: { kind: 'melee', sees: 'the swing on their body and the slash at their blade' },
  judge: { kind: 'rounds', sees: `${BULLET}; a fanned shot goes to the head it locked` },
  rivet: { kind: 'rounds', sees: BULLET },
  ultramag: { kind: 'rounds', sees: BULLET },
  autoraffica: { kind: 'rounds', sees: `${BULLET}; a smart round goes to the head it locked` },
  tacker: { kind: 'rounds', sees: `${BULLET}; its own report (tacker_shot, tacker_suppressed_shot through the can)` },
  sprig: { kind: 'rounds', sees: `${BULLET}; with the Auto Sear in full auto, the big star flash and every round scattered inside the shooter's cone, from the same seed` },
  lance: { kind: 'lance', sees: 'the rail with its bolt and a plasma burst at each body; the charged beam (column, sheath, shell, end sparks, scorch, light, its loop heard from the gun); the ball and the giant ball in flight and going off' },
  buzzsaw: { kind: 'rounds', sees: 'every 7.62 mm round and its burst where it lands, the barrage heard from their gun' },
  piledriver: { kind: 'rounds', sees: `${BULLET}, through walls with exit craters; Raufoss bursts when loaded` },
  metalstorm: { kind: 'rounds', sees: 'electronic stacked-barrel tracers from the 36-barrel matrix, up to a 1M RPM hyper-volley; 40mm FireStorm grenades arc as projectiles' },
  kiln: { kind: 'hose', sees: 'the napalm stream from their nozzle, its splashes, burning pools and scorches' },
  autoclave: { kind: 'bellows', sees: 'the shockwave\'s rings running out from their muzzle with its thump, the dead and loose pieces on this screen thrown by it; the warm beam curving from their muzzle to the body they carry, which is carried here too, and thrown when they throw it' },
  stakegun: { kind: 'projectile', sees: 'the stake in flight and standing in the wall; an exploding bolt sticks, beeps and blinks' },
  gaff: { kind: 'projectile', sees: 'the heavy harpoon in flight, skewering bodies to the wall; or the grapple hook out on its steel cable (`alt`)' },
  bodkin: { kind: 'rounds', sees: 'three-round bursts of thin flechette tracers through plates and cover, leaving needles in the wall; its 20 mm OICW launcher fires flat-arc smart grenades' },
  mattock: { kind: 'pellets', sees: 'every pellet of the fat 23 mm shell from the same seed, the big flash and report, the pump heard racking and the hull thrown; one round for the slug, rubber and flash loads, and the flash shell\'s white burst where it lands' },
  billhook: { kind: 'pellets', sees: 'every pellet of the semi-auto twelve-gauge shell from the same seed, or a single heavy slug when loaded' },
};

/** What a mod changes of its gun for a watcher. */
export type ModLook = 'none' | 'report' | 'round' | 'pellets' | 'second gun' | 'light' | 'blade' | 'shell' | 'beam' | 'rate';

const SIGHT = 'a sight: nothing a watcher sees';
const MAG = 'more rounds: nothing a watcher sees';
const AP = 'the round\'s own tracer colour';
const LIGHT = 'a light cone from their gun, on while it is in hand';
const AKIMBO = 'a second gun in the left hand; shots alternate muzzles';
const MAGWELL = 'a flared magwell: the reload gesture is shorter';
const SHIELD = 'a ballistic riot shield carried on the left arm, stopping frontal fire until fatigued';

export const REMOTE_MODS: Readonly<Record<ModId, { look: ModLook; sees: string }>> = {
  awlAcog: { look: 'none', sees: SIGHT }, harrowAcog: { look: 'none', sees: SIGHT }, gimletAcog: { look: 'none', sees: SIGHT },
  gimletDot: { look: 'none', sees: SIGHT }, gimletHolo: { look: 'none', sees: SIGHT }, reddot: { look: 'none', sees: SIGHT },
  harrowHolo: { look: 'none', sees: SIGHT }, piledriverDot: { look: 'none', sees: SIGHT }, piledriverHolo: { look: 'none', sees: SIGHT },
  piledriverAcog: { look: 'none', sees: SIGHT }, ultramagDot: { look: 'none', sees: SIGHT }, flailDot: { look: 'none', sees: SIGHT },
  flailHolo: { look: 'none', sees: SIGHT }, flailAcog: { look: 'none', sees: SIGHT }, rivetDot: { look: 'none', sees: SIGHT }, tackerDot: { look: 'none', sees: SIGHT }, billhookDot: { look: 'none', sees: SIGHT },
  shotgunDot: { look: 'none', sees: SIGHT }, thresherDot: { look: 'none', sees: SIGHT }, deuceDot: { look: 'pellets', sees: 'the tighter pattern (the cone the shooter used is sent)' },
  bodkinAcog: { look: 'none', sees: SIGHT },
  awlCan: { look: 'report', sees: 'the suppressed report and the small dim flash' },
  awl50: { look: 'report', sees: 'the thunderous .50 Cal anti-materiel report (or suppressed .50 Cal report with a can), heavy sabot flash, and oversized cannon casing' },
  suppressor: { look: 'report', sees: 'the suppressed report and the small dim flash, at the faster rate' },
  gimletCan: { look: 'report', sees: 'the suppressed report and the small dim flash' },
  ultramagCan: { look: 'report', sees: 'the suppressed report and the small dim flash; on the Hyper Mag Rebarrel, the ghost Heat Slug wake with no light on the round' },
  rivetCan: { look: 'report', sees: 'the suppressed Rivet report and the small dim flash' },
  tackerCan: { look: 'report', sees: 'the suppressed Tacker report and the small dim flash' },
  shotgunCan: { look: 'report', sees: 'the heavy suppressed shotgun thump and the small dim flash' },
  awlAp: { look: 'round', sees: AP }, awlHp: { look: 'round', sees: AP }, awlPlusP: { look: 'round', sees: AP },
  smgAp: { look: 'round', sees: AP }, smgHp: { look: 'round', sees: AP }, smgPlusP: { look: 'round', sees: AP },
  gimletAp: { look: 'round', sees: AP }, gimletHp: { look: 'round', sees: AP }, gimletPlusP: { look: 'round', sees: AP },
  harrowAp: { look: 'round', sees: AP }, harrowHp: { look: 'round', sees: AP }, harrowPlusP: { look: 'round', sees: AP },
  rivetAp: { look: 'round', sees: AP }, rivetHp: { look: 'round', sees: AP }, rivetPlusP: { look: 'round', sees: AP },
  ultramagAp: { look: 'round', sees: AP }, ultramagHp: { look: 'round', sees: AP }, ultramagPlusP: { look: 'round', sees: AP },
  judgeAp: { look: 'round', sees: AP }, judgeHp: { look: 'round', sees: AP }, judgePlusP: { look: 'round', sees: AP },
  autorafficaAp: { look: 'round', sees: AP }, autorafficaHp: { look: 'round', sees: AP }, autorafficaPlusP: { look: 'round', sees: AP },
  tackerAp: { look: 'round', sees: AP }, tackerHp: { look: 'round', sees: AP }, tackerPlusP: { look: 'round', sees: AP },
  tackerNeedle: { look: 'round', sees: 'the hair-thin white needle tracer at 1,750 a minute, the sharper report, steel needles left standing in the wall' },
  flailAp: { look: 'round', sees: AP }, flailHp: { look: 'round', sees: AP }, flailPlusP: { look: 'round', sees: AP },
  harrowApi: { look: 'round', sees: 'the red API tracer and orange sparks where it lands' },
  flailApi: { look: 'round', sees: 'the red API tracer and orange sparks where it lands' },
  awlBarrel: { look: 'round', sees: 'the longer, brighter vapour wake, through more cover' },
  gimletLong: { look: 'round', sees: 'the longer bright scout tracer through more cover at a slightly slower cadence' },
  flailHeavy: { look: 'rate', sees: 'the faster heavy-barrel rate through cover' },
  flailBolt: { look: 'rate', sees: 'the lightened bolt hammering at twelve hundred rounds a minute' },
  billhookSlug: { look: 'round', sees: 'a single heavy slug tracer and larger wall impact in place of buckshot' },
  bodkinTungsten: { look: 'round', sees: 'the heavy sabot-grade dart wake punching through twice the cover' },
  raufoss: { look: 'round', sees: 'the Raufoss tracer, its burst, sparkle and scorch where it strikes, and the pellets out of the far side' },
  shotgunFlechette: { look: 'pellets', sees: 'a needle of a tracer a dart, from the same seed, and the needles standing in the wall' },
  thresherFlechette: { look: 'pellets', sees: 'a needle of a tracer a dart, from the same seed, and the needles standing in the wall' },
  deuceFlechette: { look: 'pellets', sees: 'a needle of a tracer a dart, from the same seed, and the needles standing in the wall' },
  billhookFlechette: { look: 'pellets', sees: 'a needle of a tracer a dart, from the same seed, and the needles standing in the wall' },
  thresherDragon: { look: 'pellets', sees: 'a tongue of flame, wide shower of glowing sparks, orange tracers and scorches' },
  billhookDragon: { look: 'pellets', sees: 'a tongue of flame, wide shower of glowing sparks, orange tracers and scorches' },
  shotgunChoke: { look: 'pellets', sees: 'the tighter pattern (the cone the shooter used is sent)' },
  shotgunSawedOff: { look: 'pellets', sees: 'the wider sawed-off cone (the cone the shooter used is sent)' },
  deuceLong: { look: 'pellets', sees: 'the tighter long-barrel pattern (the cone the shooter used is sent)' },
  deuceQuad: { look: 'pellets', sees: 'four barrels\' worth of pellets and echoes on a right click' },
  trommel12: { look: 'round', sees: 'the heavy round through walls in place of the 7.62 mm burst, the barrage a step lower' },
  trommelPack: { look: 'none', sees: 'a belt to the pack in place of the drum: draws straight from reserve so they never pause to reload' },
  trommelMotor: { look: 'rate', sees: 'the faster spin-up and thirty-two rounds a second' },
  trommelSight: { look: 'none', sees: SIGHT },
  trommelHolo: { look: 'none', sees: SIGHT },
  trommelGear: { look: 'rate', sees: 'a quarter more rounds a second, scattered as the shooter\'s went (each round\'s own direction is sent)' },
  trommelTracer: { look: 'round', sees: 'the same fifth round burning as on the shooter\'s screen, its afterglow and its embers' },
  trommelAp: { look: 'round', sees: AP },
  trommelTwin: { look: 'rate', sees: 'the second barrel cluster on the gun, twice the rounds, flashes and tracers out of each cluster in turn' },
  autocannonFlak: { look: 'shell', sees: 'the flak shell\'s air burst: ring, sparks, light and fragment tracers' },
  autocannonBarrel: { look: 'shell', sees: 'the faster 20 mm shell in flight' },
  rocketTube: { look: 'shell', sees: 'the faster rocket in flight' },
  rocketWp: { look: 'shell', sees: 'the white phosphorus rocket bursting into a burning white-smoke cloud' },
  rocketThermo: { look: 'shell', sees: 'the blunt banded thermobaric rocket in flight, then its wall of air travelling out and the bodies it throws as it passes' },
  rocketTandem: { look: 'shell', sees: 'the two-stage tandem rocket in flight, its precursor flash stripping armour and shields before the main blast' },
  rocketAirburst: { look: 'shell', sees: 'the airburst rocket bursting mid-air at its dialled range with a shock ring and downward shrapnel tracers' },
  rocketTwin: { look: 'rate', sees: 'two rapid rockets fired back-to-back from alternating twin launch tubes' },
  rocketSiege: { look: 'shell', sees: 'one oversize rocket flying slowly with a motor roar, steering for their dot, then its huge blast; the backblast at their shoulder' },
  rocketBunker: { look: 'shell', sees: 'the hardened bunker-buster rocket punching through a wall with entry and exit breaches before detonating on the far side' },
  rocketBooster: { look: 'report', sees: 'the heavy flared recoilless venturi backblast throwing sparks, flash and smoke behind the shoulder as it cancels launch knockback' },
  satchelDemo: { look: 'shell', sees: 'the banded demolition pack in place of the plain one' },
  satchelMine: { look: 'shell', sees: 'the round mine lying where it fell, its slow light, and the blast when someone steps on it' },
  satchelClaymore: { look: 'shell', sees: 'the claymore standing with its two short beams, then the fan of tracers out of its face' },
  satchelShaped: { look: 'shell', sees: 'the copper dish on the wall with its trip beam, then the bright jet down it' },
  satchelIed: { look: 'shell', sees: 'the taped shells lying where they were planted, the ring from them, and the dome when it goes' },
  satchelTankMine: { look: 'shell', sees: 'the wide steel mine on the ground, and the jet up out of it under a hull' },
  rocketTripwire: { look: 'shell', sees: 'the tripwire rocket sticking to the surface and projecting a glowing thin trip-beam until an enemy crosses it' },
  mglLong: { look: 'shell', sees: 'the flatter, faster 40 mm grenade arc' },
  howitzerCluster: { look: 'shell', sees: 'the standoff burst throwing a carpet of bomblets across the target zone' },
  // The Quiver's: what a missile carries crosses with it (`round` `qv`), and the copy runs the shooter's own code (quiverRounds.ts).
  quiverCluster: { look: 'shell', sees: 'the missile popping open short of its mark and its bomblets landing and going off in a ripple' },
  quiverTandem: { look: 'shell', sees: 'the precursor pop, the copper-white jet through the target and the sparks out of its far side' },
  quiverFuse: { look: 'shell', sees: 'the missile lodged in the body with its motor burning, the body thrown about by it, then the blast' },
  quiverFlechette: { look: 'shell', sees: 'the small pop and the cone of dart tracers at its mark, or down the missile\'s line without one' },
  quiverSix: { look: 'shell', sees: 'six missiles a salvo' },
  quiverMicro: { look: 'shell', sees: 'the stream of small missiles, each turning for its own target' },
  quiverSam: { look: 'shell', sees: 'one large fast missile with a heavy smoke trail leading its aircraft (or lofting into top attack on ground armour), and its proximity or flak burst' },
  quiverMirv: { look: 'shell', sees: 'each missile splitting into children (tiny sparkling nano rockets on the Micro pod, multi-target mini-SAMs on the SAM) that fan out and converge, each ending as the fitted warhead does' },
  quiverWide: { look: 'none', sees: SIGHT },
  quiverSpotter: { look: 'none', sees: 'the painted enemy outlined through walls for five seconds; their hits on it get the bonus too' },
  quiverSprint: { look: 'shell', sees: 'the faster, straighter missile' },
  quiverLoiter: { look: 'shell', sees: 'the missile climbing, circling overhead with its smoke ring, and diving' },
  quiverTop: { look: 'shell', sees: 'the missile climbing over its mark and coming straight down' },
  quiverOvercharge: { look: 'shell', sees: 'the brighter, hotter missile (and heated-up Micro stream) and its bigger end: more bomblets, darts, children, a longer jet or ride' },
  quiverBraid: { look: 'shell', sees: 'the helix salvo ending as one large blast and its second blast beyond the wall' },
  quiverAirburst: { look: 'shell', sees: 'the helix salvo bursting in the air and what its warhead sends down: shrapnel, copper jets, nails, fire, a storm' },
  quiverThermo: { look: 'shell', sees: 'a flash and a wall of air on impact, followed on a SAM by falling fire and an inward pull' },
  quiverNapalm: { look: 'shell', sees: 'the burst, the burning pools it leaves and the men it sets alight' },
  quiverArc: { look: 'shell', sees: 'the blue burst and the lightning going from man to man' },
  quiverCryo: { look: 'shell', sees: 'the ice burst, the cold rolling out and the men frozen in it' },
  quiverGravity: { look: 'shell', sees: 'the white-hot point in its burning ring, everyone dragged into it, and the pop' },
  quiverAcid: { look: 'shell', sees: 'the green splash and the pool it leaves' },
  quiverRing: { look: 'shell', sees: 'the helix salvo opening into a ring round its point and going off inward, each warhead in its own way' },
  quiverLine: { look: 'shell', sees: 'the helix salvo walking on past its point and going off a step at a time, each warhead in its own way' },
  quiverSkim: { look: 'shell', sees: 'the missile running along the floor and coming up under its mark, throwing it upward' },
  quiverRam: { look: 'shell', sees: 'the missile going clean through men on the way to its mark' },
  quiverWire: { look: 'shell', sees: 'the unmarked missiles turning after their crosshair' },
  quiverRadar: { look: 'none', sees: SIGHT },
  quiverChain: { look: 'shell', sees: 'the smaller missile jumping out of each blast to the next man' },
  quiverVolley: { look: 'shell', sees: 'every missile of a salvo leaving together' },
  quiverFeed: { look: 'none', sees: 'a quicker reload: the same gesture, sooner over' },
  quiverScorch: { look: 'shell', sees: 'six metres of flame out of the back of the launcher' },
  quiverKicker: { look: 'shell', sees: 'the big backblast as it throws them' },
  metalstorm40mm: { look: 'shell', sees: 'stacked 40 mm HE grenades arcing from the FireStorm barrel matrix, with a heavy launcher thump' },
  mglSticky: { look: 'shell', sees: '40 mm sticky bombs clamping onto surfaces or targets with a pulsing red-amber LED until remote detonation' },
  kilnNozzle: { look: 'round', sees: 'the stream leaving faster and flatter and landing half as far again' },
  kilnGel: { look: 'round', sees: 'a thicker, darker rope that drops sooner, heavy drips off it, fat splashes and wider pools that burn longer' },
  kilnThermite: { look: 'round', sees: 'a white-hot stream throwing sparks on hulls and flesh, splashes that spit, and pools that sear vehicles and fountain sparks' },
  kilnTank: { look: 'none', sees: 'a hose to the pack in place of the tank: draws straight from reserve so they never pause to reload' },
  smgAkimbo: { look: 'second gun', sees: AKIMBO }, rivetAkimbo: { look: 'second gun', sees: AKIMBO },
  ultramagAkimbo: { look: 'second gun', sees: AKIMBO }, judgeAkimbo: { look: 'second gun', sees: AKIMBO },
  autorafficaAkimbo: { look: 'second gun', sees: AKIMBO }, tackerAkimbo: { look: 'second gun', sees: AKIMBO },
  rivetShield: { look: 'second gun', sees: SHIELD }, ultramagShield: { look: 'second gun', sees: SHIELD },
  judgeShield: { look: 'second gun', sees: SHIELD }, autorafficaShield: { look: 'second gun', sees: SHIELD }, tackerShield: { look: 'second gun', sees: SHIELD },
  smgLight: { look: 'light', sees: LIGHT }, gimletLight: { look: 'light', sees: LIGHT }, harrowLight: { look: 'light', sees: LIGHT },
  awlLight: { look: 'light', sees: LIGHT }, shotgunLight: { look: 'light', sees: LIGHT }, thresherLight: { look: 'light', sees: LIGHT },
  deuceLight: { look: 'light', sees: LIGHT }, judgeLight: { look: 'light', sees: LIGHT }, rivetLight: { look: 'light', sees: LIGHT },
  ultramagLight: { look: 'light', sees: LIGHT }, autorafficaLight: { look: 'light', sees: LIGHT }, tackerLight: { look: 'light', sees: LIGHT },
  billhookLight: { look: 'light', sees: LIGHT }, bodkinLight: { look: 'light', sees: LIGHT },
  swordEnergy: { look: 'blade', sees: 'the blade of light: its glow, its zap on a swing, its cauterizing sparks' },
  // The Lance's nine mods (weapons/lanceMods.ts).
  lanceScope: { look: 'none', sees: SIGHT },
  lanceOvercharge: { look: 'beam', sees: 'the wider magenta-white stage-3 overcharge beam, its heavier thunder, and its longer burn' },
  lanceQuickCap: { look: 'rate', sees: 'the faster full-charge cadence and one fewer wall pierced on a rail tap' },
  lancePrism: { look: 'beam', sees: 'three sustained beams leaving the muzzle in a fixed narrow horizontal fan' },
  lanceStorage: { look: 'none', sees: 'the banked full-charge shot firing immediately on the next press' },
  lanceRapid: { look: 'rate', sees: 'the faster plasma ball cadence only' },
  lanceSticky: { look: 'shell', sees: 'the emerald plasma ball sticking to a target, vehicle or wall and popping a second later' },
  lanceArc: { look: 'shell', sees: 'the electric cyan plasma ball firing lightning arcs at nearby enemies in flight' },
  lanceImplosion: { look: 'shell', sees: 'the violet-cyan plasma ball opening a gravity vortex on impact that pulls bodies in and pops them back out' },
  gimletGl: { look: 'shell', sees: 'the 40 mm grenade arcing out of the launcher, with its thump' },
  sabotBrake: { look: 'rate', sees: 'the faster rate only' },
  sabotHolo: { look: 'none', sees: SIGHT }, sabotLong: { look: 'none', sees: SIGHT }, sabotReader: { look: 'none', sees: SIGHT },
  sabotPyro: { look: 'round', sees: 'the white-hot dart, its spray of burning metal on both sides of what it goes through, and the men it lights' },
  sabotFins: { look: 'round', sees: 'the dart bending from one man to the next' },
  sabotCoil: { look: 'round', sees: 'the coils\' zip over the report and the faster dart' },
  sabotCan: { look: 'report', sees: 'the suppressed report and the small dim flash' },
  sabotMag: { look: 'none', sees: MAG }, sabotBinary: { look: 'rate', sees: 'the second dart as the trigger is let go' },
  sabotBipod: { look: 'rate', sees: 'the faster braced rate only' }, ultramagLam: { look: 'rate', sees: 'the faster rate only' },
  ultramagComp: { look: 'rate', sees: 'the faster rate; on the Hyper Mag Rebarrel, the fire and V-shaped Heat Slug wake out of the ports' },
  ultramagSlide: { look: 'rate', sees: 'the faster rate only' },
  ultramagTrigger: { look: 'rate', sees: 'the faster rate only' },
  ultramagHyper: { look: 'round', sees: 'the thunderous Hyper Mag report, a small fire ring off the muzzle, the cannon casing, and the Heat Slug with its wavy heat-haze wake and faint pressure rings' },
  gimletShort: { look: 'rate', sees: 'the faster rate only' },
  harrowShort: { look: 'report', sees: 'the faster rate and, without a suppressor, the larger concussive muzzle blast with side flash' },
  harrowLong: { look: 'round', sees: 'the longer bright scout tracer through more cover at a slightly slower cadence' },
  harrowSd: { look: 'report', sees: 'the short barrel\'s faster rate with the deep suppressed report and the small dim flash' },
  harrowCan: { look: 'report', sees: 'the deep suppressed report and the small dim flash' },
  harrowStock: { look: 'none', sees: 'faster draw and aim for the shooter: nothing a watcher sees' },
  harrowGreen: { look: 'none', sees: 'Furniture finish is local to the owner.' },
  harrowBlack: { look: 'none', sees: 'Furniture finish is local to the owner.' },
  harrowPoly: { look: 'none', sees: 'a stock: nothing a watcher sees' },
  harrowIsight: { look: 'none', sees: SIGHT },
  harrowFlatTop: { look: 'none', sees: SIGHT },
  harrow9mm: { look: 'report', sees: 'the 9 mm\'s own report, small flash and thin tracer at 800 a minute, and its small holes' },
  harrow556: { look: 'report', sees: 'the 5.56\'s own report and flash at 750 a minute' },
  harrowSkeleton: { look: 'none', sees: 'a stock: nothing a watcher sees' },
  harrowForend: { look: 'none', sees: 'a handguard: nothing a watcher sees' },
  harrowBolt: { look: 'rate', sees: 'the faster tuned-bolt cyclic rate, stacking with the short barrel and brake' },
  harrowBrake: { look: 'rate', sees: 'the faster rate only' },
  rivetLam: { look: 'rate', sees: 'the faster rate only' }, rivetComp: { look: 'rate', sees: 'the faster rate only' },
  mglTrigger: { look: 'rate', sees: 'the faster rate only' },
  awlBolt: { look: 'rate', sees: 'the faster bolt only' },
  furrowBayonet: { look: 'blade', sees: 'their chain and charge, with swing gestures, sound, sweep arc and dash streaks' },
  furrowScope: { look: 'none', sees: SIGHT },
  furrowSawn: { look: 'report', sees: 'the short barrel\'s bigger flash and louder report' },
  furrowLong: { look: 'round', sees: 'the fast round\'s wake' },
  furrowAp: { look: 'round', sees: AP }, furrowHp: { look: 'round', sees: AP }, furrowPlusP: { look: 'round', sees: AP },
  shotgunBolt: { look: 'rate', sees: 'the faster pump cycle only' },
  bodkinBurst5: { look: 'rate', sees: 'five darts per burst instead of three' },
  bodkinAuto: { look: 'rate', sees: 'continuous full-auto dart streams instead of bursts' },
  smgMag: { look: 'none', sees: MAG }, rivetMag: { look: 'none', sees: MAG }, tackerMag: { look: 'none', sees: MAG }, piledriverBox: { look: 'none', sees: MAG },
  ultramagMag: { look: 'none', sees: MAG }, autorafficaMag: { look: 'none', sees: MAG }, flailBox: { look: 'none', sees: MAG },
  harrowMag: { look: 'none', sees: MAG }, billhookTube: { look: 'none', sees: MAG }, bodkinMag: { look: 'none', sees: MAG },
  smgTape: { look: 'none', sees: 'a faster reload: the reload gesture is shorter' },
  harrowMagwell: { look: 'none', sees: MAGWELL }, gimletMagwell: { look: 'none', sees: MAGWELL },
  ultramagMagwell: { look: 'none', sees: MAGWELL }, rivetMagwell: { look: 'none', sees: MAGWELL }, tackerMagwell: { look: 'none', sees: MAGWELL },
  bodkinMagwell: { look: 'none', sees: MAGWELL },
  smgStock: { look: 'none', sees: 'a longer held-breath zoom: nothing a watcher sees' },
  tackerStock: { look: 'none', sees: 'less climb, a longer held-breath zoom and a steadier hold: nothing a watcher sees' },
  tackerComp: { look: 'none', sees: 'less climb and kick: nothing a watcher sees' },
  sprigSear: { look: 'rate', sees: 'full auto at 1,200 a minute, the big flash, and rounds scattered in the cone the shooter used (angle and seed are on the fire note)' },
  sprigCan: { look: 'report', sees: 'the suppressed Sprig report and the small dim flash' },
  sprigDot: { look: 'none', sees: SIGHT }, sprigMag: { look: 'none', sees: MAG }, sprigMagwell: { look: 'none', sees: MAGWELL },
  sprigAp: { look: 'round', sees: AP }, sprigHp: { look: 'round', sees: AP }, sprigPlusP: { look: 'round', sees: AP },
  sprigLight: { look: 'light', sees: LIGHT }, sprigAkimbo: { look: 'second gun', sees: AKIMBO }, sprigShield: { look: 'second gun', sees: SHIELD },
  sprigComp: { look: 'none', sees: 'less climb, kick and cone growth: nothing a watcher sees' },
  sprigLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  tackerLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  flailStock: { look: 'none', sees: 'a longer held-breath zoom: nothing a watcher sees' },
  gimletCarry: { look: 'none', sees: 'a carry handle, front sight post and faster aim: nothing a watcher sees' },
  gimletHeatShield: { look: 'none', sees: 'a perforated heat shield and steadier recoil: nothing a watcher sees' },
  gimletStock: { look: 'none', sees: 'a fixed polymer stock with steadier recoil and longer held-breath zoom: nothing a watcher sees' },
  billhookLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  gimletLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  harrowLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  bodkinLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  flailLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  awlLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  sabotLam: { look: 'none', sees: 'a laser sight: nothing a watcher sees' },
  shotgunLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  thresherLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  deuceLam: { look: 'none', sees: 'a laser sight: nothing a watcher sees' },
  judgeLong: { look: 'none', sees: 'higher damage per round: nothing a watcher sees' },
  deuceLoader: { look: 'none', sees: 'a faster reload: the reload gesture is shorter' },
  judgeHammer: { look: 'rate', sees: 'the faster fan only' }, judgeComp: { look: 'rate', sees: 'the faster fan charge only' },
  judgeGrip: { look: 'none', sees: 'more fanned rounds: each is drawn as it is fired' },
  bodkinOicw: { look: 'shell', sees: 'the flat-arc 20 mm grenade firing from the over-barrel launcher, airbursting mid-air with an amber ring when lased' },
  shearDot: { look: 'none', sees: SIGHT }, shearAcog: { look: 'none', sees: SIGHT },
  shearBurst3: { look: 'rate', sees: 'a three-round hyperburst opening instead of two' },
  shearFast: { look: 'rate', sees: 'the faster sustained auto rate only' },
  shearMag: { look: 'none', sees: MAG },
  shearLong: { look: 'round', sees: 'the longer barrel\'s rifle tracer through light cover' },
  shearShort: { look: 'rate', sees: 'the faster carbine rate only' },
  shearCan: { look: 'report', sees: 'the suppressed report and the small dim flash' },
  shearBrake: { look: 'rate', sees: 'the flatter compensator cycle only' },
  shearAp: { look: 'round', sees: AP }, shearHp: { look: 'round', sees: AP }, shearPlusP: { look: 'round', sees: AP },
  shearMagwell: { look: 'none', sees: MAGWELL },
  shearLight: { look: 'light', sees: LIGHT },
  shearLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  mattockSlug: { look: 'round', sees: 'one round through a file of men, a hole through each and the biggest swell, the men beside its line knocked flat (the host\'s knockdowns), the dead thrown down the line' },
  mattockRubber: { look: 'round', sees: 'one round, no blood where it lands, the report a little higher' },
  mattockFlash: { look: 'round', sees: 'one round and a white flash burst with a crack where it lands' },
  mattockDragon: { look: 'pellets', sees: 'a tongue of flame, wide shower of glowing sparks, orange tracers and scorches' },
  mattockFlechette: { look: 'pellets', sees: 'a needle of a tracer a dart, from the same seed, and the needles standing in the wall' },
  mattockSawn: { look: 'pellets', sees: 'the wider sawn-off cone, from the same seed' },
  mattockLong: { look: 'pellets', sees: 'the tighter choked cone, from the same seed' },
  mattockTube: { look: 'none', sees: MAG },
  mattockBrake: { look: 'report', sees: 'the flash thrown sideways out of the brake\'s ports and a sharper crack on the report' },
  mattockDuckbill: { look: 'pellets', sees: 'the flat fan of pellets, wide across and squeezed up and down (the row\'s ellipse, from the same seed), and the flash fanned flat' },
  mattockPound: { look: 'pellets', sees: 'the beam: every pellet in a tight cone (the row\'s, from the same seed) into one man, and the long narrow jet of a flash' },
  mattockGrease: { look: 'rate', sees: 'the faster pump: the rack heard sooner' },
  mattockWalnut: { look: 'none', sees: 'less kick for the shooter: nothing a watcher sees' },
  mattockRibbed: { look: 'none', sees: 'less shake for the shooter: nothing a watcher sees' },
  mattockSlick: { look: 'none', sees: 'a faster draw and aim: nothing a watcher sees' },
  mattockDot: { look: 'none', sees: SIGHT },
  mattockLight: { look: 'light', sees: LIGHT },
  mattockLam: { look: 'none', sees: 'a laser sight and faster aim: nothing a watcher sees' },
  augerScope: { look: 'none', sees: SIGHT }, gaffScope: { look: 'none', sees: SIGHT },
  augerBipod: { look: 'rate', sees: 'the faster rate while they stand still' },
  augerTungsten: { look: 'round', sees: 'the blue-white tracer, further through cover, fewer fragments at each exit, and no blast' },
  augerScab: { look: 'round', sees: 'the round stopping on cover, its blast on the face and the wide fragment spray off the far one' },
  augerDirector: { look: 'none', sees: SIGHT },
  augerHeavy: { look: 'round', sees: 'the round stopping in the first thing it meets and the bigger blast there' },
  augerNear: { look: 'round', sees: 'the round going off in the air beside a man it would have missed' },
  augerFire: { look: 'round', sees: 'the blast, the shower of white sparks and the burning metal it leaves' },
  augerLate: { look: 'round', sees: 'the round, then a second later the bigger blast wherever the man it struck has got to' },
  augerBrake: { look: 'rate', sees: 'the faster rate, and the men near the muzzle put on the floor' },
  augerLong: { look: 'rate', sees: 'the slower rate; the shot is deeper through cover' },
  augerShort: { look: 'none', sees: 'a lighter, handier gun: nothing a watcher sees but the leap it gives its shooter' },
  augerTray: { look: 'none', sees: MAG },
  augerMotor: { look: 'rate', sees: 'full auto' },
  augerShield: { look: 'none', sees: 'a plate for the shooter: nothing a watcher sees' },
  augerCrank: { look: 'none', sees: 'a geared crank: the reload gesture is shorter' },
};

// ---------------------------------------------------------------------------------------------
// The watcher
// ---------------------------------------------------------------------------------------------

/** A one-shot move on a friend's body. */
export type Gesture = 'shoot' | 'reload' | 'stim' | 'throw' | 'swing' | 'heavy' | 'kick';
export interface GestureDetails {
  move?: string;
  duration?: number;
  left?: boolean;
  shells?: number;
}

/** A friend's body, as their weapons need it: where they look from and where their gun is. src/net/remote.ts is the one. */
export interface Shooter extends LanceHolder {
  readonly velocity: THREE.Vector3;
  /** Their muzzle in the world: the gun in the right hand, or the one in the left (akimbo). */
  muzzle(out: THREE.Vector3, left?: boolean): THREE.Vector3;
  gesture(kind: Gesture, details?: GestureDetails): void;
  /** Their katana's guard is up: the blade held before the face for `seconds` more. Optional for stand-in bodies. */
  guard?(seconds: number): void;
  /** Which of the friends they are, 1 to 3: their own strand of the napalm hose, their own light. */
  readonly seat: number;
}

/**
 * What a friend is doing with their gun besides firing it, as their pose says 20 times a second (net/pose.ts `flags`):
 * injecting a stim, the rocket's laser sight up, a Lance charge under way and in which mode.
 */
export interface Doing {
  stim: boolean;
  laser: boolean;
  charge: boolean;
  ball: boolean;
  shield?: boolean;
  /** The katana's guard is up (pose.ts DOING.guard). */
  guard?: boolean;
}

/** A friend's perks are not known here, and their look is the shooter's own to send: every round is filled plain. */
const PLAIN: WeaponModifiers = {
  damage: 1, fireRate: 1, bottomlessMag: false, pellets: 1, explosiveRounds: false, blastRadius: 1, instakillBlast: false, akimbo: false,
  ricochet: 0, shockRounds: false, alwaysSever: false, tracer: null, shotLayers: [],
};
/** A friend's gun is heard at this share of its own report: it is theirs, beside yours, not yours. */
export const REPORT = 0.65;
/**
 * Seconds without a round before a friend's rotary cannon is heard to stop if they never said it had: their own word ends it
 * at once (`loop`, kind `spin`), and this only covers a word that never came.
 */
const BARRAGE_GAP = 1;
const UP = new THREE.Vector3(0, 1, 0);
/**
 * Seconds a friend's Kiln pours on after their last word that it is on (one comes every 120 ms): long enough to ride out a
 * resend stall on a lossy link. Their own word that it stopped ends it at once.
 */
const HOSE_HOLD = 0.75;
const SLASHES: readonly SlashKind[] = ['light', 'heavy', 'heavyCharged', 'sweep', 'finisher', 'wave', 'boost'];
/** The weapon light of a friend's gun: the viewmodel's own beam (viewmodels/rig.ts TORCH_BEAM). */
export const FRIEND_TORCH = { color: 0xfff1dc, candela: 140, decay: 1, range: 30, cone: 0.4, soft: 0.6 } as const;
/** A friend's Headlamp brain chip: wide head-mounted headlight flood regardless of weapon in hand. */
export const FRIEND_HEADLAMP = { color: 0xfff6e6, candela: 185, decay: 1, range: 48, cone: 0.9, soft: 0.8 } as const;

/** What a watcher counted, by kind, since the page loaded: for the browser proofs (tools/scripts/coop-fx-matrix.mjs). */
export const WATCHED = {
  shots: 0, rays: 0, slugWaves: 0, flashes: 0, casings: 0, sounds: 0, projectiles: 0, rails: 0, beams: 0, balls: 0, giants: 0, beamStops: 0, giantLands: 0,
  /** The AUGER's: cones of fragments drawn for a friend's round (augerFire.ts counts them), and the host's crack for a guest's round. */
  get spall(): number { return AUGER_WATCHED.spall; },
  augerWaves: 0,
  raufoss: 0, flashBursts: 0, hose: 0, globs: 0, punts: 0, grabs: 0, swings: 0, slashes: 0, meleeFx: 0, deflects: 0, stabHolds: 0, pulls: 0, stabHeld: 0, corpseStabs: 0, guards: 0,
  /** Friends' kicks heard (`melee:fx` kind `kick`), and the dead bodies and limbs those kicks threw on this screen. */
  kicks: 0, kickPunts: 0, kickBursts: 0, reloads: 0, stims: 0, lasers: 0, lights: 0, whines: 0, perkTracers: 0, last: '' as string,
};

export class Watcher {
  /** The row their gun in hand fires by, mods fitted, when the kit they sent names it. */
  private def: WeaponDef = WEAPONS.smg;
  private weapon: WeaponId = 'smg';
  private readonly mods = new Set<ModId>();
  /** The bodies near a teammate's slug, for its wave (host only). */
  private readonly found: EnemyInstance[] = [];
  private puppet: Lance | null = null;
  private raufoss: Raufoss | null = null;
  private readonly shot: ShotSpec = { damage: 0, source: '', team: 'player' };
  private readonly muzzleAt = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly rng = new SeededRandom();
  private readonly heard: PlayOptions = {};
  /** The rotary cannon's barrage, heard from their gun while rounds keep coming. */
  private barrage: LoopHandle | null = null;
  private barrageLeft = 0;
  private barragePitch = 1;
  /** Their Trommel, heard a round at a time (weapons/trommelSound.ts): its rounds spread back out, and whether a burst is on. */
  private readonly pacer = new RoundPacer();
  private pacing = false;
  /** Their rocket's laser sight: on while it is up, and where its dot lies. A wired rocket of theirs steers for it. */
  readonly laser = { on: false, at: new THREE.Vector3() };
  /** True once they have said what they hold (`hold`). */
  held = false;
  /** Their Kiln: seconds it still streams without another word, its sound, and napalm glob cadence. */
  private hoseLeft = 0;
  private hoseLoop: LoopHandle | null = null;
  private hoseOwed = 0;
  private hoseWeapon: WeaponId = 'kiln';
  /** Their Bellows: its pulses, its beam, and this screen's copy of what it carries. */
  private bellows: Bellows | null = null;
  private harpoon: Harpoon | null = null;
  /** Their stab's kill held on their blade until their pull-out (melee/stabSink.ts). */
  private stabHold: StabHold | null = null;
  /** Their flurry's stabs into the body they hold that came before this screen's hold found it (`stab`), at most twelve. */
  private readonly stabsWaiting = Array.from({ length: 12 }, () => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), x: 0, y: 0 }));
  private stabsWaitingN = 0;

  /** The stabs that waited go into the held body (or, `any`, wherever their line finds a body). */
  private stabsIn(any: boolean): void {
    const body = this.stabHold?.heldBody ?? null;
    if (!body && !any) return;
    for (let i = 0; i < this.stabsWaitingN; i++) {
      const s = this.stabsWaiting[i]!;
      if (stabCorpseAt(this.ctx, s.a, s.b, s.x, Math.round(s.y), body ?? undefined)) WATCHED.corpseStabs++;
    }
    this.stabsWaitingN = 0;
  }
  /** What their pose last said they were doing, to tell a start from more of the same. */
  private readonly was: Doing = { stim: false, laser: false, charge: false, ball: false, guard: false };
  /** Their weapon light: one of the session's spotlights (net/remote.ts hands it over), dark unless their gun has one fitted. */
  torch: THREE.SpotLight | null = null;
  /** True while this teammate has their Headlamp brain chip switched on (overrides/widens `torch` from the brow). */
  headlamp = false;
  /** A hand-cycled gun's shell, still in the chamber: seconds until the pump throws it, and its kind. */
  /** When their gun's action was last heard (`def.action`). */
  private actionAt = -1;
  private casingIn = 0;
  private casingKind: NonNullable<WeaponDef['casing']> = 'shotgun';
  /** The energy blade's hum while it is in their hand, and seconds to its next glint of light. */
  private bladeHum: LoopHandle | null = null;
  private glintIn = 0;
  private readonly glob = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();

  constructor(private readonly ctx: Ctx, private readonly shooter: Shooter) {}

  /** On the host: the bodies its own kick tracker follows, which a friend's kick leaves alone (see `kick`). */
  private readonly spareKicked = (char: CharacterInstance, handle: unknown): boolean =>
    this.ctx.weapons?.kickWatches?.(char, handle) === true;

  private get combat(): Combat {
    return this.ctx.combat as Combat;
  }

  /** What they hold now, and what is fitted to it: their own word (the `held` event). Unknown ids are dropped. */
  hold(weapon: string, mods: readonly string[]): void {
    if (!Object.hasOwn(WEAPONS, weapon)) return;
    this.held = true;
    this.weapon = weapon as WeaponId;
    this.mods.clear();
    for (const id of mods) if (Object.hasOwn(MODS, id) && MODS[id as ModId].weapon === weapon) this.mods.add(id as ModId);
    this.def = moddedDef(this.weapon, this.mods);
    if (this.weapon === 'lance') this.lance().prime();
  }

  /** True when their gun in hand has `mod` fitted. */
  has(mod: ModId): boolean {
    return this.mods.has(mod);
  }

  get holding(): WeaponId {
    return this.weapon;
  }

  private rowOf(weapon: WeaponId): WeaponDef {
    return weapon === this.weapon ? this.def : WEAPONS[weapon];
  }

  /**
   * One shot of theirs: `origin` and `dir` are their eye and the way the round went when they fired, `note` what else the
   * shot was (FireNote). Drawn from their body as it stands on this screen.
   */
  fire(weapon: WeaponId, origin: THREE.Vector3, dir: THREE.Vector3, note: FireNote): void {
    const s = this.shooter;
    // A rifle with an attached launcher that fired no hitscan rays fired its launcher tube, not the rifle.
    const row = this.rowOf(weapon);
    const def = note.rays === 0 && note.kind === 'gun' && (weapon === 'gimlet' || weapon === 'bodkin' || row.launcher)
      ? (weapon === 'bodkin' ? OICW_LAUNCHER : LAUNCHER)
      : row;
    // Traced from where they stood and looked as they fired. Their body's own aim takes these back next frame.
    s.eye.copy(origin);
    s.forward.copy(dir);
    WATCHED.shots++;
    WATCHED.last = `${weapon}:${note.kind}`;
    switch (note.kind) {
      case 'rail': case 'beam': case 'overbeam': case 'ball': case 'giant': case 'overgiant':
        this.lanceShot(note.kind, note.aimed);
        return;
      case 'hose':
        this.pour(weapon);
        return;
      case 'punt':
        // Their Bellows' shockwave, or (`alt`) its throw of what it carried.
        WATCHED.punts++;
        s.gesture('shoot');
        (this.bellows ??= new Bellows(this.ctx, true)).shown(origin, dir, s.muzzle(this.muzzleAt), note.alt);
        return;
      case 'grab':
        // Their Bellows carries something: this screen carries it with them until they say it let go (`loop`, kind `hose`).
        WATCHED.grabs++;
        (this.bellows ??= new Bellows(this.ctx, true)).watch(note.uid ?? 0, note.dist || BELLOWS.holdDist);
        return;
      case 'swing':
        this.swing(note);
        return;
    }
    const kind = REMOTE_FX[weapon].kind;
    if (kind === 'melee' || kind === 'hose' || kind === 'lance' || kind === 'bellows') return;
    // The SPRIG's Auto Sear in full auto: the only cone on a row with `sear` is full auto's (it never rests at 0), so the
    // note's cone says which mode they fired in.
    this.feedback(def, note.left, note.barrel, def.sear !== undefined && note.cone > 0);
    if (weapon === 'gaff') {
      const at = s.muzzle(this.muzzleAt, note.left);
      const h = (this.harpoon ??= new Harpoon(this.ctx));
      if (note.alt) {
        if (h.ropeOut) h.cut();
        h.finishReload();
      }
      h.fire(origin, dir, at, 'gaff', true, note.alt);
      WATCHED.projectiles++;
      return;
    }
    if (note.rays <= 0) return;
    this.rounds(def, origin, dir, note);
  }

  /** Their hitscan rounds: the shooter's own rays run again here, under `Combat.watching`. */
  private rounds(def: WeaponDef, origin: THREE.Vector3, dir: THREE.Vector3, note: FireNote): void {
    const combat = this.combat;
    const shot = fillShot(this.shot, def, def.damage, PLAIN, this.muzzleAt);
    shot.gib = false;
    // The AUGER's fragment cones, from the shooter's seed (Combat.fireRay throws them; drawn here, they strike nobody).
    shot.spallSeed = note.seed;
    // A perk's tracer is the shooter's to say (their perks are not known here): Hellfire, Bloodthirst, Berserk.
    if (note.tracer) { shot.tracer = note.tracer; WATCHED.perkTracers++; }
    // A scatter of barrels together (the Deuce): each barrel past the first is heard an echo late, as the shooter hears it.
    const two = def.altBoth;
    if (two && def.pellets > 0) {
      const barrels = Math.round(note.rays / def.pellets);
      for (let k = 1; k < barrels; k++) {
        this.ctx.fx.muzzleFlash(this.muzzleAt, this.shooter.forward, def.muzzle, { pattern: def.muzzlePattern, source: this.shooter, left: note.left, barrel: note.barrel + k, world: true });
        this.say(def.sounds[0]!.id, REPORT, two.echoPitch, two.echo * k);
      }
    }
    const random = note.seed !== 0 ? this.rng.seed(note.seed) : Math.random;
    const raufoss = note.alt || def.raufoss === true;
    combat.watching++;
    try {
      for (let i = 0; i < note.rays; i++) {
        // The pattern's shape is the shooter's row's (the duckbill's flat fan), from the mods their kit sent.
        // One round with a cone and no seed came off the wire already drawn (the SPRIG's full auto): it goes where it was told.
        const drawn = note.rays === 1 && note.seed === 0;
        // A seeded Auto Sear round is drawn as the shooter drew it: exactly inside its cone (Weapons.ts, core/math.ts).
        const d = note.cone > 0 && !drawn
          ? (def.sear ? randomInConeExact(dir, note.cone, this.dir, random) : randomInSpread(dir, note.cone, def.ellipse, this.dir, random))
          : dir;
        if (raufoss) {
          (this.raufoss ??= new Raufoss(this.ctx, combat)).fire(origin, d, shot);
          WATCHED.raufoss++;
        } else {
          const res = combat.fireRay(origin, d, shot);
          // The Mattock's flash shell bursts where it stopped, on every screen (its daze is the shooter's, told to the host).
          if (def.load === 'flash') {
            flashBurst(this.ctx, res.end);
            WATCHED.flashBursts++;
          }
          // A teammate's slug: its wave is the host's to throw (mattockFire.ts `slugWave`), which every screen then shows.
          if (def.slug && this.ctx.coop?.hosting) {
            WATCHED.slugWaves++;
            slugWave(this.ctx, origin, res.end, d, this.found, 'watcher');
          }
          // A teammate's AUGER: the crack beside its path is the host's to give (augerFire.ts `augerWave`).
          if (def.spall && this.ctx.coop?.hosting) {
            WATCHED.augerWaves++;
            augerWave(this.ctx, origin, res.end, this.found);
            if (def.sweep) sweepMen(this.ctx, origin, d, def.sweep, this.found);
          }
        }
        WATCHED.rays++;
      }
    } finally {
      combat.watching--;
    }
  }

  /** The frame-of-the-shot beats a watcher gets: the flash at their muzzle, the report from it, brass, and the body's kick. */
  private feedback(def: WeaponDef, left: boolean, barrel: number, searAuto = false): void {
    const { fx } = this.ctx;
    const s = this.shooter;
    const at = s.muzzle(this.muzzleAt, left);
    if (def.twinTube && barrel === 1) {
      const right = this.v.crossVectors(s.forward, UP).normalize();
      at.addScaledVector(right, 0.11).addScaledVector(UP, 0.05);
    } else if (def.twinCluster && barrel === 1) {
      at.addScaledVector(this.v.crossVectors(s.forward, UP).normalize(), TWIN_SPACING);
    }
    const sear = searAuto ? def.sear : undefined;
    fx.muzzleFlash(at, s.forward, sear && def.muzzle !== 'suppressed' ? sear.muzzle : def.muzzle, { pattern: def.muzzlePattern, source: s, left, barrel, world: true });
    if (def.load === 'dragon') fx.dragonBreath?.(at, s.forward);
    WATCHED.flashes++;
    if (sear) this.searLayers(def, sear);
    else this.layers(def.sounds);
    if (def.action) {
      // The gun's working, one stroke for a hyperburst: near enough to hear it, that is (catalog.ts, the foley mix's reach).
      const now = this.ctx.time.realElapsed;
      if (now - this.actionAt > 0.05) {
        this.actionAt = now;
        this.say(def.action.cycle, REPORT, clamp(def.action.interval / def.interval, 1, 1.3), 0, 0.02);
      }
    }
    if (def.spall) {
      this.say(AUGER.clank.id, REPORT, AUGER.clank.pitch, AUGER.clank.delay, 0.03);
      this.say(AUGER.shellEject.id, REPORT, AUGER.shellEject.pitch, AUGER.shellEject.delay, 0.04);
    }
    if (def.mode === 'spin') this.rattle(def);
    if (def.cycleFoley) {
      // A hand-cycled gun: the pump or the bolt is heard from them, and its shell leaves when the hand pulls it back.
      for (const [when, id] of def.cycleFoley) if (id) this.say(id, REPORT, 1, Math.max(0.001, when));
      if (def.casing) {
        this.casingIn = Math.max(0.01, def.cycleFoley[def.cycleEject ?? 0]?.[0] ?? 0.1);
        this.casingKind = def.casing;
      }
    } else if (def.casing) this.eject(def.casing, at);
    // The Quiver's tubes, the 105mm Howitzer's recoilless venturi, and the Mule's booster vent behind the shoulder.
    if (def.booster) backblast(this.ctx, s.eye, s.forward, true);
    else if (def.mode === 'paint' || def.id === 'howitzer' || def.siege) {
      backblast(this.ctx, s.eye, s.forward, def.quiver?.vent === 'kicker');
      if (def.quiver?.vent === 'scorch') ventFlame(this.ctx, this.combat, s.eye, s.forward, 0);
    }
    s.gesture('shoot', { left });
  }

  /** Brass out of the port of their gun: a hand back from the muzzle, thrown to their right. */
  private eject(kind: NonNullable<WeaponDef['casing']>, at = this.shooter.muzzle(this.muzzleAt)): void {
    // Keep the firing barrel's position for rounds(), including a left-hand shot.
    const s = this.shooter;
    const right = this.v.crossVectors(s.forward, UP).normalize();
    const port = this.w.copy(at).addScaledVector(s.forward, -0.35);
    this.ctx.fx.shellCasing(port, right.multiplyScalar(2.6).addScaledVector(UP, 2.4).add(s.velocity), kind);
    WATCHED.casings++;
  }

  /** Their Auto Sear's report, as Weapons.ts plays it: the full-auto cut (unless suppressed) at the sear's volume and jitter. */
  private searLayers(def: WeaponDef, sear: NonNullable<WeaponDef['sear']>): void {
    const layers = def.sounds;
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i]!;
      const id = i === 0 && sear.sound.id && def.muzzle !== 'suppressed' ? sear.sound.id : l.id;
      this.say(id, (l.volume ?? 1) * sear.sound.volume * REPORT, l.pitch ?? 1, 0, sear.sound.pitchJitter);
    }
  }

  private layers(layers: readonly SoundLayer[]): void {
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i]!;
      this.say(l.id, (l.volume ?? 1) * REPORT, l.pitch ?? 1, 0, l.pitchJitter ?? 0);
    }
  }

  /** A sound of theirs, from their muzzle: placed and faded by distance as any sound in the world. */
  /**
   * A friend's kick at its hit (kicks-and-parkour 3.10, `melee:fx` kind `kick`): this screen's own dead bodies and loose
   * limbs in front of their boot are punted with the kicker's numbers (`a` where from, `b` which way, `x` the impulse, `y`
   * the reach, `look` the move, whose row gives the lift). The swing is heard from their body, and the thud when something
   * here was thrown. Dead things only: nothing alive is touched, and no flight is watched (a dead body's wall hold and
   * the bowling are the kicker's screen's). On the host, a body its own kick tracker is following is left alone: that
   * tracker bowls men with what it watches, and only the host's own throw may move it (a guest's punt replayed here would
   * bowl men with no claim of the guest's).
   */
  private kick(e: MeleeFx): void {
    const R = KICK_RULES.corpse;
    const row = R.throws[e.look as keyof typeof R.throws];
    if (!row) return;
    this.shooter.gesture('kick', { move: e.look });
    WATCHED.kicks++;
    const spare = this.ctx.coop?.hosting ? this.spareKicked : undefined;
    const cone = e.look === 'spinningBackKick' ? R.spinCosHalf : R.cosHalf;
    const thrown = this.ctx.gore.punt?.(e.a, e.b, e.y, cone, e.x, R.near, R.edge, row[1], undefined, spare) ?? 0;
    WATCHED.kickPunts += thrown;
    this.shooter.muzzle(this.muzzleAt);
    this.say('kick_swing', 1, 1, 0, 0.05);
    if (thrown > 0) {
      this.say('kick_hit', R.soundVolume, 1, 0, 0.04);
      this.say('impact_flesh', R.soundVolume, 1, 0, 0.06);
    }
  }

  /**
   * A friend's hard kick draws the same effect as the kicker sees. Both shockwave variants
   * also play the positional impact sound here, without flashing this player's screen.
   */
  private kickBurst(e: MeleeFx): void {
    WATCHED.kickBursts++;
    kickBurstFx(this.ctx, e.a, e.b, e.x, e.y);
    if (e.y >= 1) {
      const o = this.heard;
      o.position = e.a;
      o.volume = 1;
      o.pitch = 1;
      o.pitchJitter = 0.03;
      o.delay = undefined;
      o.offset = undefined;
      this.ctx.audio.play('knee_land', o);
      WATCHED.sounds++;
    }
  }

  private say(id: string, volume = 1, pitch = 1, delay = 0, pitchJitter = 0, offset = 0): void {
    const o = this.heard;
    o.position = this.muzzleAt;
    o.volume = volume;
    o.pitch = pitch;
    o.pitchJitter = pitchJitter;
    o.delay = delay > 0 ? delay : undefined;
    o.offset = offset > 0 ? offset : undefined;
    this.ctx.audio.play(id, o);
    WATCHED.sounds++;
  }

  /**
   * The rotary cannon's rounds. The Trommel's are heard one by one from their gun, as they hear them, spread back out to the
   * rate they arrive at; the old Buzzsaw's (`?slot8=old`) barrage is a loop, heard while the rounds keep coming.
   */
  private rattle(def: WeaponDef): void {
    this.barragePitch = def.loopPitch ?? 1;
    this.barrageLeft = BARRAGE_GAP;
    if (!SLOT8_OLD) {
      this.pacing = true;
      const t = this.ctx.time;
      this.pacer.round(this.ctx.audio, t.frame, t.realDt, t.realElapsed, def.interval, this.barragePitch, REPORT, this.muzzleAt);
      WATCHED.sounds++;
      return;
    }
    if (this.barrage) return;
    this.barrage = this.ctx.audio.startLoop?.('minigun_fire_loop', { position: this.muzzleAt, volume: REPORT, pitch: this.barragePitch }) ?? null;
  }

  // -------------------------------------------------------------------------------------------
  // The Lance
  // -------------------------------------------------------------------------------------------

  private lance(): Lance {
    return this.puppet ??= new Lance(this.ctx, this.lanceHost(), this.shooter);
  }

  /** What a friend's Lance needs of an arsenal: nothing of a cell or a trigger, and a shot's beats as a watcher gets them. */
  private lanceHost(): LanceHost {
    const projectile: ProjectileSpec = { origin: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'plasma', team: 'player', damage: 0, source: 'lance', cosmetic: true };
    return {
      modifiers: PLAIN,
      muzzleAt: this.muzzleAt,
      canShoot: () => true,
      consume: () => {},
      takePress: () => false,
      dry: () => {},
      feedback: def => this.feedback(def, false, 0),
      shot: (def, damage) => fillShot(this.shot, def, damage, PLAIN, this.muzzleAt),
      projectile: () => projectile,
      interval: def => def.interval,
    };
  }

  private lanceShot(shot: LanceShot, aimed = false): void {
    const w = WATCHED;
    if (shot === 'rail') w.rails++;
    else if (shot === 'beam' || shot === 'overbeam') w.beams++;
    else if (shot === 'ball') w.balls++;
    else w.giants++;
    this.lance().replay(shot, this.rowOf('lance'), aimed);
  }

  // -------------------------------------------------------------------------------------------
  // Projectiles
  // -------------------------------------------------------------------------------------------

  /**
   * A round of theirs in flight: this screen's own copy, from their gun, flying, trailing, sticking and bursting as theirs
   * does and hurting nothing. `spec` is the caller's scratch, filled from the wire.
   */
  launch(spec: ProjectileSpec): void {
    const s = this.shooter;
    const thrown = spec.source === 'grenade';
    const deflected = spec.source === 'sword_ricochet' || spec.source === 'sword_deflect' || spec.source === 'sword_parry';
    // Their own number for it, under their seat, so no two friends' rounds share one.
    spec.tag = spec.tag ? (s.seat << 16) | spec.tag : 0;
    spec.cosmetic = true;
    spec.team = 'player';
    // It leaves their gun and slides onto its true line, as the shooter's own does. A grenade leaves the hand; a deflected explosive leaves the cut.
    spec.visualFrom = thrown || deflected || spec.source === THROWBACK.flashSource ? undefined : s.muzzle(this.muzzleAt);
    spec.laser = spec.wired || spec.quiver?.wire ? this.laser : undefined;
    if (thrown) {
      s.muzzle(this.muzzleAt);
      this.say('grenade_throw');
      s.gesture('throw');
    }
    this.combat.spawnProjectile(spec);
    WATCHED.projectiles++;
  }

  // -------------------------------------------------------------------------------------------
  // The Kiln
  // -------------------------------------------------------------------------------------------

  /** Their Kiln is on: it starts if it was not, and streams from their nozzle down their aim until they say it stopped. */
  private pour(weapon: WeaponId): void {
    WATCHED.hose++;
    if (this.hoseLeft <= 0 || this.hoseWeapon !== weapon) {
      this.hoseLoop?.stop(0.08);
      this.hoseWeapon = weapon;
      this.shooter.gesture('shoot');
      this.shooter.muzzle(this.muzzleAt);
      this.say('flame_ignite');
      this.hoseLoop = this.ctx.audio.startLoop?.('flame_hose_loop', { position: this.muzzleAt, volume: REPORT }) ?? null;
      this.hoseOwed = FRIEND_EVERY;
    }
    this.hoseLeft = HOSE_HOLD;
  }

  private stopPour(): void {
    if (this.hoseLeft <= 0 && !this.hoseLoop) return;
    this.hoseLeft = 0;
    this.hoseLoop?.stop(0.1);
    this.hoseLoop = null;
    this.shooter.muzzle(this.muzzleAt);
    this.say('flame_stop');
  }

  /** A frame of their stream: the Kiln's napalm globs (Flames.friendGlob), which burn nobody. */
  private stream(dt: number): void {
    const s = this.shooter;
    this.hoseLeft -= dt;
    if (this.hoseLeft <= 0) {
      this.stopPour();
      return;
    }
    const nozzle = s.muzzle(this.muzzleAt);
    this.hoseLoop?.setPosition(nozzle);
    // Their own fit's stream: the nozzle's speed, the fuel's weight and look.
    const k = streamOf(this.rowOf('kiln').kiln);
    this.hoseOwed += dt;
    while (this.hoseOwed >= FRIEND_EVERY) {
      this.hoseOwed -= FRIEND_EVERY;
      // As the shooter's own glob leaves: from the eye line, at the stream's speed, with most of their own motion.
      this.glob.copy(s.eye).addScaledVector(s.forward, 0.25);
      this.speed.copy(s.forward).multiplyScalar(k.speed).addScaledVector(s.velocity, 0.6);
      this.combat.flames.friendGlob(s.seat, this.glob, this.speed, nozzle, k.look);
      WATCHED.globs++;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Melee
  // -------------------------------------------------------------------------------------------

  /** Their swing begins: the clip on their body and the swing's own sound from them; the energy blade's zap over it. */
  private swing(note: FireNote): void {
    const s = this.shooter;
    const told = note.swing;
    WATCHED.swings++;
    s.muzzle(this.muzzleAt);
    s.gesture(told?.heavy ? 'heavy' : 'swing', told);
    if (!told) return;
    // The energy blade's swing is its own sound, with the steel's cut of the air low under it (Melee.beginSwing).
    if (told.energy) {
      this.say('katana_energy_swing', 1, 1, 0, 0.06);
      if (told.sound && lookup(told.sound)) this.say(told.sound, 0.3, told.pitch * 0.85, 0, 0.05);
    } else if (told.sound && lookup(told.sound)) this.say(told.sound, 1, told.pitch, 0, 0.05);
  }

  /** Something their swing drew in the air (MeleeFx): the same crescent, ring, streaks or slam, where their game drew it. */
  meleeFx(e: MeleeFx): void {
    const { fx } = this.ctx;
    WATCHED.meleeFx++;
    switch (e.kind) {
      case 'slash':
        if (!SLASHES.includes(e.look as SlashKind)) return;
        WATCHED.slashes++;
        fx.slash(e.a, e.b, e.c, e.x, e.y, e.look as SlashKind);
        break;
      case 'thrust':
        fx.thrust?.(e.a, e.b, e.x);
        break;
      case 'ring':
        fx.ring(e.a, e.b, e.x, e.y);
        break;
      case 'streaks':
        fx.dashStreaks(e.a, e.b);
        break;
      case 'slam':
        fx.slam(e.a, e.x);
        fx.sparks(e.a, UP, 22, 0xfff2cc);
        this.ctx.render.decals.add('slash', e.a, UP, 2.2, Math.atan2(e.b.x, e.b.z));
        this.muzzleAt.copy(e.a);
        this.say('katana_cleave_land', 1, 1, 0, 0.05);
        break;
      case 'sound':
        if (!lookup(e.look)) return;
        // From the swinger, or from where it struck when they say so (the flying slash, melee/show.ts `sound`).
        if (e.y > 0) this.muzzleAt.copy(e.a);
        else this.shooter.muzzle(this.muzzleAt);
        this.say(e.look, 1, e.x || 1, 0, 0.04);
        break;
      case 'kick':
        this.kick(e);
        break;
      case 'kickBurst':
        this.kickBurst(e);
        break;
      case 'deflect':
        // Their guard cut a shot: sparks, optional halves (omitted on ricochet/explosive deflection), and the ring of steel.
        WATCHED.deflects++;
        deflectFx(this.ctx, e.a, e.b, e.x > 0, e.y === 0);
        this.muzzleAt.copy(e.a);
        if (lookup(e.look)) this.say(e.look, 1, 1, 0, 0.05);
        if (e.y > 0 && e.x >= 0) this.say(KATANA_RICOCHET.ricochetSound, KATANA_RICOCHET.ricochetVolume, 1, 0, 0.12);
        break;
      case 'ricochet':
        // Their katana guard bounced or parried a round: draw the heavy tracer from the cut point to its impact point.
        fx.tracer(e.a, e.b, 'heavy');
        break;
      case 'hold':
        // Their stab killed a man: the body on this screen stays on their blade until the pull-out (melee/stabSink.ts).
        WATCHED.stabHolds++;
        // `x`: seconds it may last (the flurry holds a body longer than the stab), 0 from an older build: the stab's.
        (this.stabHold ??= new StabHold(this.ctx)).watch(e.a, e.b, e.x > 0 ? Math.min(e.x, FLURRY_SINK.cap) : undefined);
        break;
      case 'pull':
        // Their blade came out of a body: the blood out of the wound back along it, the tear, and the body off the blade.
        WATCHED.pulls++;
        pullFx(this.ctx, e.a, e.b, e.y > 0);
        // Stabs still waiting for the body go in now, wherever it is found.
        this.stabsIn(true);
        this.stabHold?.release(e.b);
        break;
      case 'stab': {
        const bone = Math.round(e.y);
        // A stab that crossed an arm on its way into the torso (or went on from an arm into the torso) on a living enemy:
        // bore that secondary hole on the same living body here. If it already died on this screen, fall through to the corpse.
        if (e.uid && e.uid > 0) {
          const alive = this.ctx.enemies.alive;
          for (let i = 0; i < alive.length; i++) {
            const en = alive[i]!;
            if (en.uid === e.uid && en.alive) {
              if (stabLivingAt(this.ctx, en.char, e.a, e.b, e.x, bone)) WATCHED.corpseStabs++;
              return;
            }
          }
        }
        // Their flurry stabbed the body on their blade again: the same hit on this screen's copy, the same hole. Before this
        // screen's hold has found the body (their word of the kill can come after the stab's, two hops away), it waits.
        const s = this.stabsWaiting[this.stabsWaitingN];
        if (this.stabHold?.seeking && s) {
          s.a.copy(e.a);
          s.b.copy(e.b);
          s.x = e.x;
          s.y = e.y;
          this.stabsWaitingN++;
        } else if (stabCorpseAt(this.ctx, e.a, e.b, e.x, bone, this.stabHold?.heldBody)) WATCHED.corpseStabs++;
        break;
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // What their pose says they are doing
  // -------------------------------------------------------------------------------------------

  /** A reload from the shooter, using the fitted row and the actual duration of their animation. */
  reload(weapon: WeaponId, duration: number, fromEmpty: boolean, shells: number, launcher: boolean): void {
    const row = this.rowOf(weapon);
    const def = launcher ? (weapon === 'bodkin' ? OICW_LAUNCHER : LAUNCHER) : row;
    const tactical = !fromEmpty ? def.tacticalReload : undefined;
    const cues = def.shellReload && shells > 0
      ? shellReloadPlan(def.shellReload, Math.min(shells, def.magSize), fromEmpty).cues
      : tactical?.foley ?? def.reloadFoley;
    WATCHED.reloads++;
    this.shooter.muzzle(this.muzzleAt);
    this.shooter.gesture('reload', { duration, shells });
    for (const [at, id] of cues) this.say(id, REPORT, 1, at * duration);
  }

  /**
   * A stim that has just begun is a gesture and its sound; the rocket's laser is drawn while it is up (and their wired
   * rockets steer for its dot); a Lance charge pulls its slivers and arcs into their muzzle.
   */
  doing(now: Doing, dt: number): void {
    const { fx, physics, enemies } = this.ctx;
    const s = this.shooter;
    const was = this.was;
    if (now.stim && !was.stim) {
      WATCHED.stims++;
      s.muzzle(this.muzzleAt);
      s.gesture('stim');
      this.say('stim_click', REPORT);
      this.say('stim_hiss', REPORT, 1, 0.45);
    }
    const laser = this.laser;
    const wire = this.def.quiver?.seeker === 'wire';
    laser.on = now.laser && (this.def.laser === true || wire);
    if (laser.on) {
      if (!was.laser && !wire) {
        WATCHED.lasers++;
        s.muzzle(this.muzzleAt);
        this.say('rocket_laser', REPORT, 1.15);
      }
      let reach: number = TUNING.rocket.laserRange;
      const wall = physics.raycast(s.eye, s.forward, reach, CG.World);
      if (wall) reach = wall.distance;
      const body = enemies.raycast(s.eye, s.forward, reach);
      if (body) reach = body.distance;
      laser.at.copy(s.eye).addScaledVector(s.forward, Math.max(0, reach - 0.04));
      if (!wire) fx.beam(s.muzzle(this.muzzleAt), laser.at, 'laser');
    }
    if (now.charge) {
      // As the shooter's own charge draws it (lance.ts `charge`), at a middling level: how full it is is not sent.
      const k = TUNING.lance.inhale;
      const color = now.ball ? 0x5dff8a : 0xa8ecff;
      const muzzle = s.muzzle(this.muzzleAt);
      this.inhaleOwed += k.rate * 0.5 * dt;
      const n = Math.floor(this.inhaleOwed);
      if (n > 0) {
        this.inhaleOwed -= n;
        fx.inhale?.(muzzle, k.reach * 0.75, n, color);
      }
      if (!was.charge) {
        this.lance().prime();
        this.hum = this.ctx.audio.startLoop?.('railgun_charge_loop', { position: muzzle, volume: 0.5, pitch: 0.7 }) ?? null;
      }
      this.hum?.setPosition(muzzle);
    } else if (was.charge) {
      this.hum?.stop(0.06);
      this.hum = null;
    }
    if (now.guard) {
      // Held a little past the next pose, so one late pose does not drop the blade.
      s.guard?.(0.2);
      if (!was.guard) {
        WATCHED.guards++;
        s.muzzle(this.muzzleAt);
        this.say(this.weapon === 'greatsword' ? 'claymore_guard_raise' : 'katana_guard_raise', REPORT, 1, 0, 0.04);
      }
    }
    was.stim = now.stim;
    was.laser = now.laser;
    was.charge = now.charge;
    was.ball = now.ball;
    was.guard = now.guard === true;
    this.light();
    this.blade(dt);
  }

  /** The energy blade in their hand: its hum from them, and its light on what is near. */
  private blade(dt: number): void {
    const out = this.weapon === 'sword' && this.mods.has('swordEnergy');
    if (!out) {
      this.bladeHum?.stop(0.15);
      this.bladeHum = null;
      return;
    }
    const at = this.shooter.muzzle(this.muzzleAt);
    const H = ENERGY.hum;
    if (!this.bladeHum?.alive) this.bladeHum = this.ctx.audio.startLoop?.(H.id, { position: at, volume: H.volume * 2.5, pitch: H.rest, fadeIn: 0.25 }) ?? null;
    this.bladeHum?.setPosition(at);
    this.glintIn -= dt;
    if (this.glintIn > 0) return;
    this.glintIn = 0.12;
    this.ctx.render.lights.flash(at, 0x8fe6ff, 2.2, 4.5, 0.16);
  }

  private inhaleOwed = 0;
  private hum: LoopHandle | null = null;

  /** Their weapon light or Headlamp: Headlamp casts a wide flood from their brow regardless of weapon in hand. */
  private light(): void {
    const t = this.torch;
    if (!t) return;
    const lamp = this.headlamp;
    const on = lamp || this.mods.has(`${this.weapon}Light` as ModId);
    if (on && t.intensity === 0) WATCHED.lights++;
    if (!on) {
      t.intensity = 0;
      return;
    }
    const spec = lamp ? FRIEND_HEADLAMP : FRIEND_TORCH;
    t.color.setHex(spec.color);
    t.distance = spec.range;
    t.angle = spec.cone;
    t.penumbra = spec.soft;
    t.intensity = spec.candela;
    const s = this.shooter;
    if (lamp) {
      t.position.copy(s.eye);
      t.position.y += 0.06;
    } else {
      s.muzzle(t.position);
    }
    t.target.position.copy(s.eye).addScaledVector(s.forward, 20);
    t.updateMatrixWorld();
    t.target.updateMatrixWorld();
  }

  /** Their body is not on this screen (no word from them lately): what follows the body goes dark and quiet. */
  away(): void {
    this.laser.on = false;
    if (this.torch) this.torch.intensity = 0;
    this.hum?.stop(0.06);
    this.hum = null;
    this.bladeHum?.stop(0.15);
    this.bladeHum = null;
    const was = this.was;
    was.stim = was.laser = was.charge = was.ball = was.guard = false;
  }

  /** True while their weapon light is lit, their Kiln pours, and their laser is up: for tests and the proofs. */
  get lit(): boolean {
    return (this.torch?.intensity ?? 0) > 0;
  }

  get pouring(): boolean {
    return this.hoseLeft > 0;
  }

  /** True while this screen carries something for their Bellows, and the living enemy it is (0: something dead): for tests and the proofs. */
  get carrying(): boolean {
    return this.bellows?.holding ?? false;
  }

  get carriedUid(): number {
    return this.bellows?.heldUid ?? 0;
  }

  /** True while their Bellows' beam is drawn, carrying or not. */
  get drawing(): boolean {
    return this.bellows?.watching ?? false;
  }

  /** Their own round `id` went off at `at` on their screen: this screen's copy of it ends there. */
  landed(id: number, at: THREE.Vector3): void {
    this.combat.projectiles.land((this.shooter.seat << 16) | id, at);
  }

  /**
   * Their own planted charge `id` took hold on their screen: this screen's copy goes to the same place and rides the same
   * thing. `uid` above 0: on bone `bone` of that enemy, `at` and `axis` in the bone's own space. Else in the world.
   */
  stuck(id: number, at: THREE.Vector3, axis: THREE.Vector3, uid: number, bone: number): void {
    this.combat.projectiles.hold((this.shooter.seat << 16) | id, at, axis, uid, bone);
  }

  /** They have called their own IED `id`: this screen's copy rings. */
  rang(id: number): void {
    this.combat.projectiles.ring((this.shooter.seat << 16) | id);
  }

  /** Something of theirs that lasts ended: the beam, the giant ball (where it went off), the Kiln's stream. */
  loop(kind: 'beam' | 'giant' | 'hose' | 'spin' | 'whine', at: THREE.Vector3 | null, normal: THREE.Vector3 | null, on = false): void {
    if (kind === 'whine') {
      // The rotary cannon's barrels: their spin-up as they begin to turn, their run-down as they stop, from the gun.
      WATCHED.whines++;
      this.shooter.muzzle(this.muzzleAt);
      const spinPitch = this.def.spin?.pitch ?? 1;
      const offset = on ? spinupOffset(this.def.spin?.spinUp ?? TUNING.buzzsaw.spinUp, TUNING.buzzsaw.spinUp, spinPitch) : 0;
      this.say(on ? 'minigun_spinup' : 'minigun_spindown', REPORT, spinPitch, 0, 0, offset);
      return;
    }
    if (kind === 'hose') {
      this.stopPour();
      this.bellows?.unwatch();
    }
    else if (kind === 'spin') this.barrageLeft = Math.min(this.barrageLeft, 0.001);
    else if (kind === 'beam') {
      WATCHED.beamStops++;
      this.puppet?.stop();
    } else if (kind === 'giant' && at) {
      WATCHED.giantLands++;
      this.puppet?.land(at, normal);
    }
  }

  /** True while their beam pours, and their giant ball if one is flying: for tests and the proofs. */
  get beaming(): boolean {
    return this.puppet?.beaming ?? false;
  }

  get giantAt(): THREE.Vector3 | null {
    return this.puppet?.giantAt ?? null;
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  /** Every frame their body is drawn, after it has been placed: what of theirs is still going goes on. */
  update(dt: number): void {
    this.puppet?.tick();
    if (this.hoseLeft > 0) this.stream(this.ctx.time.dt);
    if (this.bellows) {
      const s = this.shooter;
      this.bellows.follow(this.ctx.time.dt, s.eye, s.forward, s.muzzle(this.muzzleAt));
    }
    if (this.stabHold?.on) {
      const s = this.shooter;
      this.stabHold.tick(this.ctx.time.dt, s.eye, s.forward);
      if (this.stabHold.held) WATCHED.stabHeld++;
      if (this.stabHold.heldBody && !this.stabHold.seeking) this.stabsIn(false);
    }
    // The hold ended without finding the body: what waited goes in where it can be found.
    if (this.stabsWaitingN > 0 && !this.stabHold?.on) this.stabsIn(true);
    if (this.harpoon && (this.harpoon.active || this.harpoon.embeddedCount > 0)) {
      const s = this.shooter;
      this.harpoon.update(this.ctx.time.dt, false, false, s.muzzle(this.muzzleAt), s.eye, s.forward);
    }
    if (this.casingIn > 0 && (this.casingIn -= this.ctx.time.dt) <= 0) this.eject(this.casingKind);
    if (this.barrage) {
      this.barrageLeft -= dt;
      this.barrage.setPosition(this.shooter.muzzle(this.muzzleAt));
      if (this.barrageLeft <= 0) {
        this.barrage.stop(0.06);
        this.barrage = null;
        this.say('minigun_fire', REPORT, this.barragePitch);
      }
    }
    if (this.pacing && (this.barrageLeft -= dt) <= 0) {
      // Their burst is over (their word, or a second without a round): the wet last round, in the slot after the last.
      this.pacing = false;
      const t = this.ctx.time;
      this.pacer.last(this.ctx.audio, t.frame, t.realDt, t.realElapsed, this.barragePitch, REPORT, this.shooter.muzzle(this.muzzleAt));
      WATCHED.sounds++;
    }
  }

  dispose(): void {
    this.puppet?.dispose();
    this.puppet = null;
    this.harpoon?.dispose();
    this.stabHold?.drop();
    this.stabsWaitingN = 0;
    this.harpoon = null;
    this.bellows?.dispose();
    this.bellows = null;
    this.barrage?.stop(0.05);
    this.barrage = null;
    this.hoseLoop?.stop(0.05);
    this.hoseLoop = null;
    this.hum?.stop(0.05);
    this.hum = null;
    this.bladeHum?.stop(0.05);
    this.bladeHum = null;
    if (this.torch) this.torch.intensity = 0;
    this.torch = null;
    this.headlamp = false;
  }
}

/** The note of a shot that says nothing more than "one round down the aim": what an old or bare `fire` event means. */
export function plainNote(note: FireNote, kind: FireKind = 'gun'): FireNote {
  note.kind = kind;
  note.left = false;
  note.barrel = 0;
  note.rays = 0;
  note.cone = note.seed = 0;
  note.alt = note.aimed = false;
  return note;
}


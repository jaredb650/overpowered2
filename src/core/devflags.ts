/**
 * Dev switches. The defaults are the real game and only the lab writes them, so a normal run pays one read at each
 * gate. They live in core because the gates are spread across gore, enemies and progression.
 */
const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);

const dev = query?.get('dev') ?? null;

/** Booted on the Test Range: no menus, no waves. */
export const ON_RANGE = query?.get('map') === 'range';
/** The page asked for the lab: the Test Range, or ?dev=1 in any build, the public site included. */
export const DEV_ASKED = ON_RANGE || dev === '1';
/**
 * The lab's panel and keys exist: wherever it was asked for, and on every page of the dev server unless `?dev=0`. A
 * production build keeps ?dev=1 only. Under the tests there is no location, so it is off. On a page that did not ask, the
 * panel stays quiet until it is first opened (lab/index.ts) and starts every page with the cheats off (lab/settings.ts).
 * The location check comes first: a script run by tsx has no `import.meta.env`, and physics and gore import this file.
 */
export const DEV_TOOLS = DEV_ASKED || (typeof location !== 'undefined' && import.meta.env?.DEV && dev !== '0');

/** A switch that a URL parameter turns off (`?name=0`), for comparing the game with and without one change. */
const on = (name: string): boolean => query?.get(name) !== '0';

// Each presentation change can be compared in isolation. The master always wins.
const gore3 = (name: string) => on('gore3') && on(name);
const next = (name: string) => gore3(name) && on('gore3Next');
const presentation = {
  liquidSheets: gore3('liquidSheets'),
  fluidDrops: gore3('fluidDrops'),
  wetLandings: gore3('wetLandings'),
  splashback: next('splashback'),
  poolFlow: next('poolFlow'),
  tireTransfer: next('tireTransfer'),
  woundGrowth: gore3('woundGrowth'),
  layeredWounds: gore3('layeredWounds'),
  distanceMarks: gore3('distanceMarks'),
  recessLight: gore3('recessLight'),
  punctureLining: gore3('punctureLining'),
  tornSurfaces: next('tornSurfaces'),
  rivulets: gore3('rivulets'),
  plateWear: gore3('plateWear'),
  plateMotion: next('plateMotion'),
  wallBrace: gore3('wallBrace'),
  wetTransfer: gore3('wetTransfer'),
  handTransfer: gore3('handTransfer'),
  wetStrings: gore3('wetStrings'),
  shedDrops: next('shedDrops'),
  closeSpatter: gore3('closeSpatter'),
  returnSpray: gore3('returnSpray'),
  warmContacts: gore3('warmContacts'),
  impactMix: gore3('impactMix'),
  impactLayers: gore3('impactLayers'),
  landingSound: next('landingSound'),
  compression: gore3('compression'),
  impactTiming: gore3('impactTiming'),
  followThrough: gore3('followThrough'),
  contactWave: next('contactWave'),
  catchBalance: next('catchBalance'),
  directionalFalls: next('directionalFalls'),
};
/**
 * How a body on its feet gets over a hit (docs/notes/gore.md, "The in-between"). `today`: held to its animation and back on it
 * in under half a second. `between`: it lets go and takes its animation up again slowly, by its condition (gore/between.ts).
 * `old`: the self-balancing ragdoll of November (gore/balancer.ts).
 */
export const RECOVERIES = ['today', 'between', 'old'] as const;
export type Recovery = (typeof RECOVERIES)[number];
const asked = query?.get('recovery') as Recovery | null | undefined;
let chosen: Recovery = query?.get('balancer') === '1' ? 'old' : asked && RECOVERIES.includes(asked) ? asked : 'between';

/** Keep scene regression checks in sync when new presentation options are added. */
export const GORE3_KEYS = Object.keys(presentation) as (keyof typeof presentation)[];
export const DevFlags = {
  ...presentation,
  /** Off (`?executions=0`, or the lab): F near a broken or helpless soldier is only ever a kick (enemies/outpost/executions). */
  executions: on('executions'),
  /** Off: nothing bursts into limbs and chunks, whatever killed it. */
  gibbing: true,
  /** Off: blasts and heavy shells throw and maim, and leave a body behind. */
  explosiveDeaths: true,
  /** Off: hits, kills and severed limbs earn no combo, perk, call-in or drop. */
  progression: true,
  /** Off: new ragdolls run on hard limits with no muscle layer. */
  muscles: true,
  /** Off: a burst body's pieces leave it as before the gore update (slower, lower, no ribbons of blood). `?gibthrow=0` too. */
  gibThrow: true,
  /** Master multiplier on every push a body takes. */
  force: 1,
  /**
   * A flying kick's kill always does this (weapons/melee/kickGore.ts): `limbs`, `head`, `chest` or `mix` (`?kickgore=head`, or
   * the lab's `flags.kickGore`), to look at each. Empty: the roll.
   */
  kickGore: query?.get('kickgore') ?? '',
  /**
   * The gore update's hit reactions (docs/notes/gore-update.md, lane "react"), each with its URL switch, so the game can be
   * played with and without one. `flinch` (`?flinch=0`): every hit shows, in the shape and at the size of the update; off,
   * the small nod from before it. `clutch` (`?clutch=0`): a hand to the wound and a hurt posture on a plain flinch too.
   * `carry` (`?carry=0`): more bodies die on their feet at once, and a kill on a body on its muscles keeps that motion.
   * `aimspoil` (`?aimspoil=0`): a hit spoils an enemy's aim. `sway` (`?sway=0`): the struck part goes onto physics.
   */
  flinch: on('flinch'),
  /**
   * The closed-loop balancer (gore/balancer.ts, 22 Nov) drives a body on its feet, staggering or dying, with formula poses
   * instead of the animation. OFF by default (2026-12-02): the body follows its stagger and death animations, as it did from
   * 14 to 19 November. `?balancer=1` turns it on, to compare: it is `recovery` set to `old`.
   */
  get balancer(): boolean {
    return this.recovery === 'old';
  },
  set balancer(on: boolean) {
    if (on) chosen = 'old';
    else if (chosen === 'old') chosen = 'between';
  },
  /** `?squads=alone`: the squads' new ways not in co-op, to look for a fault (core/coop.ts `livelySquads`). */
  squadsInCoop: query?.get('squads') !== 'alone',
  /** In a session with other players (`Game` says so every frame): the in-between is off there, by the owner's order. */
  shared: false,
  /**
   * `?recovery=today|between|old`, and the lab's "After a hit" row, live. In-between since the owner turned it on (2026-12-27),
   * alone; with others every screen has today's, whatever was asked for.
   */
  get recovery(): Recovery {
    return this.shared && chosen === 'between' ? 'today' : chosen;
  },
  set recovery(way: Recovery) {
    chosen = way;
  },
  clutch: on('clutch'),
  carry: on('carry'),
  aimspoil: on('aimspoil'),
  sway: on('sway'),
  /** Off: no blood lands on the weapon in the hands or on the gloves (weapons/viewmodels/blood.ts). `?vmblood=0` starts it off. */
  vmBlood: on('vmblood'),
  /** Off: a body's skin does not show how far its limbs' pools are spent (characters/anatomy/wear.ts). `?wear=0` starts it off. */
  wear: on('wear'),
  /**
   * Off: flesh never dries: torn faces, loose meat, and the blood and bared flesh on a body stay as wet and bright as the
   * moment they were made, while the blood on the floor round them dries (gore/cooked.ts, characters/material.ts).
   * `?dryflesh=0` starts it off.
   */
  dryFlesh: on('dryflesh'),
  /**
   * A frame up to 6% over 1/60 s is one physics step, where every frame a hair over it was two (physics/Physics.ts,
   * `STEP_SLACK`). OFF by default, and `?onestep=1` starts it on: it changes how the whole game's physics is stepped on a
   * 60 Hz screen (bigger steps, about a third less physics time in a heavy fight), and the owner has said the physics as it
   * is "seems fundamental to the current feel", so it waits for him to compare the two by playing.
   */
  oneStep: query?.get('onestep') === '1',
  /**
   * The gore update's stains (lane "decals"). `bigBlood` (`?bigblood=0`): a kill lays its big stains (the burst under a
   * gib, the fan past a shot, the sheet on the wall, the soaked patch under a body); off, only the small traced drops
   * land, as before the update. `hitBlood` (`?hitblood=0`): every round leaves its own mark on the floor past the body.
   */
  bigBlood: on('bigblood'),
  hitBlood: on('hitblood'),
  /**
   * The charred look (gore overhaul stage 0, docs/notes/gore.md "Fire on bodies"): a burnt body stays matt black with a
   * cooling glow in its cracks and shrinks, a round knocks soft ash out of it, and it leaves a scorched floor. Off
   * (`?burnlook=0`) is the look of 23 Nov to 2 Dec 2026: burnt through to a cream skeleton, orange ember triangles.
   */
  burnLook: on('burnlook'),
  nukeBodies: on('nukebodies'),
  /**
   * The layer under the skin (gore overhaul 2, stage 1; characters/anatomy): the rebuilt inner body (bones that read,
   * shaped muscle, a skull with jaw and teeth, hands, feet), drawn at the next level of detail too, in a raw and a charred
   * look, and skin that really opens on to it (`Character.stripLimb`, `boreThrough`, `openPatch`, `setBurnOpen`). Off
   * (`?underskin=0`) is the inner body of before 2 Dec 2026, and those four calls do nothing.
   */
  underSkin: on('underskin'),
  /**
   * Burnt away (gore overhaul 2, stage 3a; docs/notes/gore.md "Burnt away"): fire burns the skin and clothes off a body in
   * holes from several places it caught, down to the skinny charred body under them; the burnt face shows as the helmet
   * melts and drops off; a seared, blistered skin rather than a pink one mid-burn; charred chunks and a charred wound when
   * a charred body is shot or blown open; a greasy, charred floor under it. Off (`?burnaway=0`) is the burn of stage 3b.
   */
  burnAway: on('burnaway'),
  /**
   * The gore update's fire (gore/fire.ts): char by fire damage, corpses that burn on and smoulder, flames off the whole
   * body, soot for blood. Off (`?fire=0`) is fire as it was: a timer, one emitter on the chest, out at death.
   */
  fire: on('fire'),
  /**
   * The burn sounds of gore overhaul 2, stages 3d/3e (docs/notes/audio.md, "Burning"): the owner's recorded fire loops
   * round white phosphorus, napalm, ordinary fires and burning bodies, burning men screaming and sobbing, and a badly burnt
   * man's normal lines switched off. `?burnaudio=0` is the game before them: the synth fire roar and body flame loop, and
   * burning men talking as any other.
   */
  burnAudio: on('burnaudio'),
  /**
   * The boxer's curl (gore overhaul 2, stage 3b; docs/notes/gore.md "Fire on bodies"): a burning corpse draws up hard
   * (elbows, knees, hips, back, shoulders forward so the fists come up to the chin, wrists bent, head back), as fast as
   * its burn was fierce, on the nearest 8, and holds it; a burning man hunches with his arms drawn in and his hands
   * shaking. Off (`?boxer=0`) is the weak curl of before (4 bodies, small angles) and no burning posture.
   */
  boxer: on('boxer'),
  /**
   * Neurological posturing and seizing on ragdolls (gore/seize.ts): living KOs/concussions can lock into fencing,
   * decorticate or decerebrate postures instead of dropping pure limp; fatal non-decapitating and partial headshots,
   * spinal hits and shock deaths run a tonic -> clonic -> limp seize curve with merged wrist/ankle curl and grounded
   * distal twitching. Off (`?seize=0`) restores plain limp KOs and silent headshots.
   */
  seize: on('seize'),
  /**
   * White phosphorus burns as its own kind (gore overhaul 2, stage 3c; gore/phosphorus.ts, docs/notes/gore.md "White
   * phosphorus"): burning specks stuck to the body spitting white sparks, thick white smoke and a cold white light, few
   * flames; it cooks a body through in 1.5 s and cannot be put out; a man caught by it stops dead, claws at himself,
   * staggers, goes to his knees and down. Off (`?wpburn=0`) is white phosphorus as napalm on a body, as before.
   */
  phosphorus: on('wpburn'),
  /**
   * Gore overhaul 2, stage 4a (docs/notes/gore.md, "Still fighting on its muscles"): an enemy whose body gore has on its
   * feet on its muscles goes on thinking, moving, aiming and shooting, its body's strength says what it may do, and it stays
   * on its muscles for as long as it is loosened. Off (`?physai=0`) is before: on its muscles means out of the fight (the AI
   * waits) and the body is handed back or falls within 2.5 s.
   */
  physAi: on('physai'),
  /**
   * Gore overhaul 2, stage 4b (docs/notes/gore.md, "Always on its muscles"): the nearest enemies in view within 15 m are
   * always on their physical body at full strength (the count is a setting, "Physical bodies"), hits, wounds, fire and
   * daze only lower its strength, feet stand on the real floor so stairs and slopes keep them on it, and living bodies'
   * legs pass through each other so a crowd does not trip itself. Off (`?alwayson=0`) is stage 4a: only a hard stagger
   * puts a body on its muscles, and stairs hand it back.
   */
  alwaysOn: on('alwayson'),
  fireRules: on('fireRules'),
  /**
   * The slow burn (enemies/slowBurn.ts, docs/notes/gore.md "The slow burn"): a man on ordinary fire burns for about 30 s
   * before it kills him, the flame itself barely hurts him, a third of them drop and roll it out and live on as burnt,
   * crawling or shambling survivors out of the fight. Off (`?slowburn=0`) is the fire rules as they were: 2.5 s to burn a
   * Trooper through, 1 s for a direct flame, and every man who could roll did.
   */
  slowBurn: on('slowburn'),
  torsoRules: on('torsoRules'),
  limbRules: on('limbRules'),
  preciseHits: on('preciseHits'),
  /**
   * Gore overhaul 2, armour hit marks (gore/surface.ts armourMarkOf; docs/notes/wounds.md "Armour hit marks"): a round on
   * a plate or a helmet leaves its own mark (a dent with chipped paint and bare scratched steel, a cracked crater for a big
   * round, a lead splash for a pistol or SMG round, a scorch for splinters). Off (`?armourMarks=0`) is the one metal mark.
   */
  armourMarks: on('armourMarks'),
  /**
   * Gore overhaul 2, stage 2b (gore/openings.ts): a mid-limb strip takes a band of skin and muscle off to the bone, piercing
   * rounds bore holes you can see through, and a blown-open chest gets worse into a cavity. Off (`?openwounds=0`) is lane
   * 2a's placeholder crater for a strip, no bores and no worsening.
   */
  openWounds: on('openwounds'),
  /**
   * The katana's stab hole (gore/stabHole.ts, 2026-12-06): a stab into a trunk carves a slot through him along the blade and
   * bleeds from both ends. `?stabhole=0` puts back the plain cut and the blood of before.
   */
  stabHole: on('stabhole'),
  /**
   * The katana's gash along the blade's line (gore/bladeGash.ts, 2026-12-06). `?bladegash=0` puts back the short fixed cut.
   */
  bladeGash: on('bladegash'),
  /**
   * Gore overhaul 2, stage 2c (gore/stumps/limbs.ts; docs/notes/stumps.md, "Limb stumps"): a limb shot off leaves a torn
   * stump on the body and a torn end on the limb (ragged skin, muscle in shreds and strings, a bare or splintered bone),
   * picked from the hit. Off (`?tornstumps=0`) is the baked cap of before: one smooth lump a joint.
   */
  tornStumps: on('tornstumps'),
  /**
   * Gore overhaul 2, stage 2c (gore/bonekit.ts; docs/notes/gore.md, "Bone out of limbs"): a limb cut throws pieces of its
   * bones with meat, a strip and a broken joint a splinter, a chest blown open more of its cage, and a heavy hit knocks
   * pale flecks of bone out. Off (`?boneshards=0`): none of that.
   */
  boneShards: on('boneshards'),
  /**
   * Gore overhaul 2, the blood rethink (gore/surfaceBlood.ts; docs/notes/gore.md "Blood from the wounds"): blood gets onto
   * a body from its wounds, a soak growing out from each over seconds and thin streaks running down with gravity off the
   * nearest bodies, darker, with no body-wide splotches. Off (`?bloodflow=0`) is the blood of before 2 Dec 2026.
   */
  bloodFlow: on('bloodflow'),
  /**
   * How many opened bodies, nearest first, draw the full inner body (about 28,000 triangles); the rest draw its lighter
   * level (about 11,000). `?insides=<n>` sets it (0 to 48); 6 by default, for the owner's M1 laptop.
   */
  insideCap: (() => {
    const n = Number(query?.get('insides') ?? NaN);
    return Number.isFinite(n) ? Math.max(0, Math.min(48, Math.round(n))) : 6;
  })(),
  /**
   * Temporary cavitation (gore/cavitation.ts; docs/notes/wounds.md "Temporary cavitation"): a fast rifle round swells the
   * skin round its hole for a moment and lets it fall back with a small wobble. The Cavitation slider's value
   * (`CavitationTuning.strength`, the height going as its 0.82 power): `?cavitation=0` turns it off, up to 10. 10 by default
   * (owner, 2026-12-03). When it is in the address it wins over the Settings slider for that session (`cavitationInUrl`).
   */
  cavitation: (() => {
    const raw = query?.get('cavitation');
    const n = raw === null || raw === undefined ? 10 : Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(10, n)) : 10;
  })(),
  /** `?cavitation=` is in the address: the Settings slider does not override it this session. */
  cavitationInUrl: query?.get('cavitation') != null && Number.isFinite(Number(query.get('cavitation'))),
  /** Off (`?bloodmap=0`): dried blood on a floor is not kept in the floor tiles, and goes when its decal is overwritten. */
  bloodMap: on('bloodmap'),
};

/** The hit-reaction switches as the page's URL left them: the lab starts from these, not from what it last remembered. */
export const REACT_SWITCHES = ['flinch', 'clutch', 'carry', 'aimspoil', 'sway'] as const;
export type ReactSwitch = (typeof REACT_SWITCHES)[number];

/** The page's address turned a switch off (`?<name>=0`): the lab's stored tick does not turn it back on. */
export const switchedOff = (name: string): boolean => !on(name);

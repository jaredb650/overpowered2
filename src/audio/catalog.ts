/**
 * Every sound id in the game. docs/notes/audio.md publishes this list, and a test keeps the two equal.
 *
 * Sample volumes come from the first game: its configured value times its 0.5 master. They are kept
 * as ratios, because "the loudest things are the rewards" was that mix's main idea.
 */
import type { SoundLayer } from '../core/contracts';
import { MIX, type MixClass, type MixProfile } from './mix';
import type { Recipe } from './synth/recipe';
import { weapons } from './synth/recipes/weapons';
import { bodies, impacts } from './synth/recipes/impacts';
import { bulletImpacts } from './bulletImpacts';
import { player } from './synth/recipes/player';
import { enemyGear, voices } from './synth/recipes/enemies';
import { callIns, perks, pickups, powerups, progress, proving, ui } from './synth/recipes/rewards';
import { vehicles } from './synth/recipes/vehicles';
import { actionSamples } from './action';
import { sumpSounds } from './sump';
import { frameSounds } from './frame';
import { world } from './synth/recipes/world';
import { desertAir } from './synth/recipes/desertAir';
import { sumpAir } from './synth/recipes/sumpAir';
import { stealth } from './synth/recipes/stealth';
import { trimFor } from './synth/render';

export type SoundKind = 'sample' | 'synth' | 'group' | 'stack' | 'distance';

export interface DistanceBlend {
  readonly close: string;
  readonly far: string;
  /** Meters inside which only `close` plays. */
  readonly from: number;
  /** Meters beyond which only `far` plays. Equal-power crossfade between `from` and `to`. */
  readonly to: number;
}

export interface SoundDef extends MixProfile {
  id: string;
  kind: SoundKind;
  loop: boolean;
  /** Sample file, relative to public/audio/sfx. */
  file?: string;
  /** Sample variants behind one id, measured and matched to the mix at load as synth variants are. */
  files?: readonly string[];
  /** Keep the start of the decoded sample untouched (no load-time silence trim, e.g. timed sweep-ins). */
  keepStart?: boolean;
  /** Played instead if the samples are missing or have not landed. */
  fallback?: string;
  recipe?: Recipe;
  /** Group: one of these at random, or in order when `rotate` is true. */
  members?: readonly string[];
  /** Group: cycle through `members` in order instead of picking at random. */
  rotate?: boolean;
  /** Stack: all of these on the same audio frame. */
  layers?: readonly SoundLayer[];
  /** Distance: crossfades between a close and a far sound based on distance to the listener. */
  distance?: DistanceBlend;
}

/** Lifts the first game's levels to use the headroom a 1.0 master gives. */
const SAMPLE_TRIM = 1.5;

function sample(file: string, mix: MixClass, effective: number, over: Partial<MixProfile> = {}): SoundDef {
  return {
    ...MIX[mix],
    ...over,
    volume: effective * SAMPLE_TRIM,
    id: file.replace(/\.[a-z0-9]+$/, ''),
    kind: 'sample',
    loop: false,
    file,
  };
}

/** Combat and gore both react to a head kill, so `perFrame` is what keeps one kill from stacking twice. */
const HEADSHOT_LAYER: Partial<MixProfile> = { priority: 8, critical: true, maxVoices: 3, perFrame: 1, family: undefined, pitchJitter: 0.03, near: 12, far: 160 };

// Each take is one floor contact. Fx schedules the quieter rebounds at their own positions.
function casingPack(id: string, fallback: string, volume: number, maxVoices: number, near: number, far: number): SoundDef {
  return {
    ...MIX.foley, id, kind: 'sample', loop: false, fallback, volume, maxVoices, near, far, pitchJitter: 0.045,
    files: [1, 2, 3, 4].map(i => `casings/${id}_${i}.mp3`),
  };
}

/** The first game's sounds never varied in pitch. A little jitter is the cheapest fix for machine-gun repetition. */
const samples: SoundDef[] = [
  // Doc 07: four voices cut at 20 Hz is where the SMG's stutter comes from. Keep it.
  sample('smg_fire.mp3', 'gun', 0.15, { maxVoices: 4 }),
  sample('shotgun_fire.mp3', 'gun', 0.16, { send: 0.2 }),
  sample('rocket_fire.mp3', 'gun', 0.34, { near: 10, far: 160, send: 0.2 }),
  sample('autocannon_fire.mp3', 'gun', 0.525, { send: 0.22 }),
  sample('autocannon_fire2.wav', 'gun', 0.395, { send: 0.22 }),
  sample('autocannon_zoom.wav', 'foley', 0.35),
  sample('smg_reload.mp3', 'foley', 0.2),
  sample('sword_swing.mp3', 'player', 0.25, { priority: 7, critical: true, maxVoices: 4 }),
  sample('sword_hit1.mp3', 'gore', 0.3, { perFrame: 3, family: undefined, near: 6 }),
  sample('sword_hit2.mp3', 'gore', 0.3, { perFrame: 3, family: undefined, near: 6 }),
  sample('sword_slam.mp3', 'gun', 0.35),

  // Load with the starting guns so even the first drops can use the samples.
  casingPack('casing_drop_pistol', 'casing_brass', 0.24, 5, 2, 18),
  casingPack('casing_drop_rifle', 'casing_brass', 0.24, 5, 2, 18),
  casingPack('casing_drop_shotgun', 'casing_shotgun', 0.26, 3, 2, 18),
  casingPack('casing_drop_cannon', 'casing_heavy', 0.42, 3, 3, 26),

  // Get the surface reports into the bank early, alongside the starting gun and brass.
  ...bulletImpacts,

  // Buff layers. Over a third of the SMG's level again, so a buffed gun is a different gun.
  sample('bloodthirsty_shot.mp3', 'gun', 0.5, { maxVoices: 3 }),
  sample('berserk_shot.mp3', 'gun', 0.35, { maxVoices: 3 }),
  sample('hellfire_shot.mp3', 'gun', 0.3, { maxVoices: 3 }),

  sample('rocket_explosion.mp3', 'blast', 0.25, { pitchJitter: 0.05 }),
  // Owner-supplied close & distant grenade explosions (2026-11-29): close hits punchy above rocket (0.34 vs 0.277);
  // far opens up beyond 18 m with wider near knee (28 m) so distant blasts carry across courtyards and streets.
  { ...shot('grenade_explode_close', 'grenade_explode_close.mp3', 'blast', 0.34, 0.2581, { pitchJitter: 0.05 }), fallback: 'grenade_explode_synth' },
  { ...shot('grenade_explode_far', 'grenade_explode_far.mp3', 'blast', 0.32, 0.1020, { near: 28, far: 340, pitchJitter: 0.05 }), fallback: 'grenade_explode_synth' },
  // Owner-supplied grenade bounce clinks (group `grenade_clink`) and deflect/punt impact (2026-12-10): mono 44.1 kHz
  // 160 kbit/s MP3s normalized to ~-1 dBFS peak with only pure dead-air lead cuts (none / 0.120 s / 0.115 s) and
  // `keepStart: true` so the loader trims nothing further. Each clink take carries its own measured loudness
  // (0.3357 vs 0.1211 at 48 kHz) targeting equal 0.24 level in game; shared `grenadeClink` family caps piles of grenades.
  {
    ...shot('grenade_clink_1', 'grenade_clink_1.mp3', 'enemyFx', 0.24, 0.3357, {
      priority: 6, maxVoices: 3, perFrame: 1, family: 'grenadeClink', familyMax: 4,
      near: 7, far: 50, send: 0.14, hrtf: true, pitchJitter: 0.2,
    }),
    keepStart: true,
    fallback: 'grenade_bounce',
  },
  {
    ...shot('grenade_clink_2', 'grenade_clink_2.mp3', 'enemyFx', 0.24, 0.1211, {
      priority: 6, maxVoices: 3, perFrame: 1, family: 'grenadeClink', familyMax: 4,
      near: 7, far: 50, send: 0.14, hrtf: true, pitchJitter: 0.2,
    }),
    keepStart: true,
    fallback: 'grenade_bounce',
  },
  {
    ...shot('grenade_punt', 'grenade_punt.mp3', 'impact', 0.44, 0.3828, {
      priority: 8, maxVoices: 3, perFrame: 1, family: undefined, familyMax: undefined,
      near: 10, far: 90, send: 0.16, hrtf: true, pitchJitter: 0.04,
    }),
    keepStart: true,
    fallback: 'metal_clang',
  },
  sample('hellfirebullet_explode.mp3', 'blastSmall', 0.25, { maxVoices: 4, perFrame: 2 }),
  sample('hellfirerocket_explode.mp3', 'blast', 0.7, { priority: 10, maxVoices: 3, duck: [0.55, 1.5] }),
  // Doc 05: the shell cascade's BRRRT is voices being cut at 20 Hz. Four voices, oldest out.
  sample('30mmshell_explode.mp3', 'blast', 0.8, { maxVoices: 4, perFrame: 1, pitchJitter: 0.04, duck: [0.25, 0.3] }),
  sample('enemy_explode.mp3', 'blastSmall', 0.25, { maxVoices: 3 }),

  sample('bullet_hit1.mp3', 'impact', 0.15),
  sample('bullet_hit2.mp3', 'impact', 0.15),
  sample('bulltet_hit3.mp3', 'impact', 0.15),
  sample('bullet_hit4.mp3', 'impact', 0.15),
  sample('bullet_whizz.mp3', 'enemyFx', 0.2, { maxVoices: 3, near: 6, far: 18, send: 0.02, pitchJitter: 0.1 }),
  // An enemy sniper's round past your head (group `sniper_crack`), the owner's own. Set by loudness like `shot()` below.
  // Combat plays near misses at 0.7, so 0.214 lands at 0.15, about 9 dB over the whizz, close and dry.
  shot('bullet_snap', 'bullet_snap.mp3', 'enemyFx', 0.214, 0.208, { priority: 7, maxVoices: 2, near: 6, far: 40, send: 0.03 }),
  shot('bullet_crack', 'bullet_crack.mp3', 'enemyFx', 0.214, 0.275, { priority: 7, maxVoices: 2, near: 6, far: 40, send: 0.03 }),
  sample('30mmShell_flyBy.mp3', 'enemyFx', 0.25, { maxVoices: 4, near: 20, far: 200, send: 0.1 }),

  sample('enemy_hit.mp3', 'gore', 0.2, { maxVoices: 4, perFrame: 2 }),
  sample('enemy_grunt.mp3', 'voice', 0.2),
  sample('enemy_die.mp3', 'voice', 0.25, { priority: 4, maxVoices: 4, perFrame: 2 }),
  sample('enemy_deathgrunt.mp3', 'voice', 0.25, { priority: 4 }),
  sample('enemy_headshot.mp3', 'gore', 0.375, HEADSHOT_LAYER),
  sample('enemy_headshot2.mp3', 'gore', 0.281, HEADSHOT_LAYER),
  // Opens with dead silence, which the first game skipped with a hard 1.0 s start offset. The load-time trim does
  // that job here, for every caller. The sound really begins at 0.80 s, so the old skip also lost the attack
  // (0.71 peak, cut down to 0.46). Do not pass `offset` to this id: the trimmed buffer starts on the attack.
  sample('enemy_headshot3.mp3', 'gore', 0.375, { ...HEADSHOT_LAYER, maxVoices: 2 }),
  shot('enemy_shoot_close', 'enemy_shoot.mp3', 'enemyGun', 0.235, 0.786),

  sample('walkietalkie_fire.mp3', 'stinger', 0.35, { duck: undefined }),
  sample('airstrike_activate.mp3', 'stinger', 0.5, { duck: [0.3, 2] }),
  sample('warthog_flyby.wav', 'blast', 0.8, { near: 80, far: 900, airDelay: false, duck: [0.5, 5], maxVoices: 2, pitchJitter: 0, exempt: false }),

  sample('perk_bloodthirsty.mp3', 'stinger', 0.35),
  sample('perk_hellfire.mp3', 'stinger', 0.4),
  sample('perk_berserk1.mp3', 'stinger', 0.4),
  sample('perk_berserk2.mp3', 'stinger', 0.6),
  sample('perk_berserk3.mp3', 'stinger', 0.4),
  sample('perk_adrenaline.mp3', 'stinger', 0.35),
  // The first game meant this to stay at full rate and overwrote its own exemption one line later.
  sample('perk_slowmo.mp3', 'stinger', 0.4, { exempt: true }),
  sample('perk_airstrike.mp3', 'stinger', 0.4),

  sample('player_footstep1.mp3', 'step', 0.1),
  sample('player_footstep2.mp3', 'step', 0.1),
  sample('player_footstep3.mp3', 'step', 0.1),
  sample('player_jump.mp3', 'player', 0.15),
  sample('player_land.mp3', 'player', 0.15),
  sample('slide_ground.mp3', 'player', 0.25),
  sample('menu_select.wav', 'ui', 0.35),

  // Owner-supplied TIAMAT sound effects (bootup, heavy footsteps, siege claw grab, meatbowling throw, horizontal minigun melee impact).
  shot('tiamat_bootup', 'tiamat_bootup.mp3', 'blast', 0.42, 0.3444, { priority: 9, maxVoices: 2, near: 20, far: 180, send: 0.25, pitchJitter: 0.02 }),
  shot('tiamat_footstep', 'tiamat_footstep.mp3', 'blastSmall', 0.64, 0.7828, { priority: 8, maxVoices: 4, family: undefined, near: 22, far: 145, send: 0.22, pitchJitter: 0.05 }),
  shot('tiamat_grab', 'tiamat_grab.mp3', 'impact', 0.34, 0.3838, { priority: 7, maxVoices: 2, near: 12, far: 95, send: 0.14, pitchJitter: 0.05 }),
  shot('tiamat_melee', 'tiamat_melee.mp3', 'blast', 0.44, 0.5184, { priority: 8, maxVoices: 3, near: 16, far: 150, send: 0.22, pitchJitter: 0.05 }),
  shot('tiamat_throw', 'tiamat_throw.mp3', 'impact', 0.38, 0.1519, { priority: 7, maxVoices: 2, near: 14, far: 120, send: 0.18, pitchJitter: 0.05 }),

  // In the assets but never referenced by the first game. Kept so nothing is lost.
  sample('222.mp3', 'enemyFx', 0.3),
  sample('3333.mp3', 'enemyFx', 0.3),
  sample('asdf.mp3', 'enemyFx', 0.3),
  sample('frfff.mp3', 'enemyFx', 0.3),
];

/**
 * The armour update's sounds, set by how loud they land (see `shot` below: level over the file's measured loudness), on a
 * ladder by how much each means. Raised once by ear (2026-11-13): these carry their weight in the low mids, which the
 * loudness measure discounts and laptop speakers lose, so at hit-marker level only their hiss came through. The 2D
 * confirmations now sit over the hit markers (0.066 to 0.114), a stopped round the quietest of them; the world sounds sit
 * with the guns, and the crunch of armour torn off by a rocket is the loudest, and carries.
 */
const CONFIRM: Partial<MixProfile> = { perFrame: 1, maxVoices: 2 };
const armourSamples: SoundDef[] = [
  // Three takes, one at random each time. Matched at load like a pack, so 0.4 lands at 0.12.
  {
    ...MIX.reward, ...CONFIRM, critical: false, volume: 0.4, id: 'armour_stopped', kind: 'sample', loop: false, fallback: 'hit_marker_armor_synth',
    files: ['armour/armour_stopped_1.mp3', 'armour/armour_stopped_2.mp3', 'armour/armour_stopped_3.mp3'],
  },
  shot('armour_through', 'armour/armour_through.mp3', 'reward', 0.17, 0.362, CONFIRM),
  shot('headshot_crack', 'armour/headshot_crack.mp3', 'reward', 0.17, 0.207, CONFIRM),
  shot('headshot_puff', 'armour/headshot_puff.mp3', 'reward', 0.18, 0.287, CONFIRM),
  // Any plate but a helmet coming off, three takes so stripping one enemy never repeats back to back. 0.17 / 0.3 lands at 0.17.
  {
    ...MIX.reward, perFrame: 1, maxVoices: 3, critical: false, volume: 0.17 / 0.3, id: 'plate_destroyed', kind: 'sample', loop: false,
    fallback: 'hit_marker_armor_synth', files: ['armour/plate_destroyed_1.mp3', 'armour/plate_destroyed_2.mp3', 'armour/plate_destroyed_3.mp3'],
  },
  // A helmet coming off: the signature, like a headshot.
  shot('armour_broken', 'armour/armour_broken.mp3', 'reward', 0.2, 0.299, { perFrame: 1, maxVoices: 3 }),
  shot('vehicle_weak_point', 'armour/vehicle_weak_point.mp3', 'reward', 0.26, 0.349, CONFIRM),
  shot('sabot_on_vehicle', 'armour/sabot_on_vehicle.mp3', 'impact', 0.26, 0.416, { priority: 6 }),
  shot('sabot_shield_pierce', 'armour/sabot_shield_pierce.mp3', 'impact', 0.24, 0.52, { priority: 6 }),
  shot('armour_crunch', 'armour/armour_crunch.mp3', 'impact', 0.36, 0.426, { priority: 7, near: 12, far: 120 }),
];

/**
 * Takes of one sound in sfx/gore2, one at random each time, matched at load like a pack so `level` is where the mean
 * take lands. `count` takes are `<id>_1.mp3` on; a group of two lists its first take again to make the three the
 * catalogue asks for.
 */
function takes(id: string, count: number, mix: MixClass, level: number, fallback: string, over: Partial<MixProfile> = {}): SoundDef {
  const files = Array.from({ length: Math.max(3, count) }, (_, i) => `gore2/${id}_${(i % count) + 1}.mp3`);
  return { ...MIX[mix], ...over, critical: false, volume: level / 0.3, id, kind: 'sample', loop: false, fallback, files };
}

/**
 * The wound and gore update (sfx/gore2, the owner's own generated sounds). See docs/proposals/gore-sounds.md. The 2D
 * confirmations sit on the armour ladder, a little loud for the same reason the armour cues were raised: their weight is
 * in the low mids. The world sounds sit with the guns for the big events, and the ragdoll's knocks well under them.
 */
const VOICE_LINE: Partial<MixProfile> = { priority: 4, maxVoices: 3, perFrame: 2 };
/** The kinds of a soldier's pain grunt (audio/hitGrunts.ts): a light hit, a blast or blow, a big hit, a hit that cut his line. */
export const PAIN_KINDS = ['grunt', 'oof', 'yelp', 'cut'] as const;
/** The four ground soldier voices (chatter/voices.ts `VOICES` 0..3, the same order); each has a pack of every kind. */
export const PAIN_VOICES = ['t2', 't3', 't4', 't5'] as const;
export const GROAN_VOICES = [...PAIN_VOICES, 'el1', 'el2', 'el3', 'el4'] as const;
/** Takes in each pack. */
export const PAIN_TAKES = 5;
/**
 * Catalogue level of each kind: a yelp is a shout. Level with the player's own SMG shot (0.28) and a little over, because a
 * grunt is heard over that gunfire or not at all (2026-12-05: at 0.19, played at 0.7 and gone by 6 m, it sat 11 dB under the SMG at
 * 10 m and 17 dB under at 20 m, and the owner could not hear it; docs/notes/audio.md, "Soldier pain grunts").
 */
export const PAIN_LEVEL = { grunt: 0.3, oof: 0.3, yelp: 0.34, cut: 0.32 } as const;
/**
 * Full level to 15 m (a fight's near half), then falling to 0.47 at 30 m and gone at 80 m, past the grunt's own 55 m cut
 * (hitGrunts.ts `GRUNT_RANGE`). Priority 6, the big voices' band, so the impacts, gore and enemy guns of the same burst (4 to 5)
 * cannot take its voice in a full mix.
 */
export const PAIN_NEAR = 15;
/**
 * The owner's kick kill sounds (weapons/melee/kickKill.ts), levelled by the game's own meter (analyze.ts `loudness`, the loudest
 * 50 ms) against the kick's foley as the game plays it: `kick_impact` reads 0.71 at play volume 1 (`impact_flesh` under it). The
 * kicker's kill confirm sits at 0.85, about 1.5 dB over the impact it lands on, so it is heard through it; the dying man's grunt
 * at 0.40, over a pain yelp (0.23) and under the impact's crack, which it follows by its own 0.1 s lead-in. `KICK_KILL_LOUD` is
 * each file's own reading (the grunt's the mean of its two takes, 0.261 and 0.285). The files keep their start as the owner made it.
 */
export const KICK_KILL_LEVEL = { confirm: 0.85, grunt: 0.4 } as const;
export const KICK_KILL_LOUD = { confirm: 0.1977, grunt: 0.2728 } as const;
export const PAIN_FAR = 80;
export const PAIN_PRIORITY = 6;
/**
 * One voice's pack of one kind: `pain_<kind>_<voice>`, files `sfx/pain/pain_<kind>_<voice>_<n>.mp3`. If they fail to load, the synth
 * `vox_pain` the men had before stands in.
 */
function painPack(kind: (typeof PAIN_KINDS)[number], voice: (typeof PAIN_VOICES)[number]): SoundDef {
  const files = Array.from({ length: PAIN_TAKES }, (_, i) => `pain/pain_${kind}_${voice}_${i + 1}.mp3`);
  return {
    ...MIX.voice, ...VOICE_LINE, priority: PAIN_PRIORITY, maxVoices: 3, family: 'hitGrunt', familyMax: 4, near: PAIN_NEAR, far: PAIN_FAR,
    pitchJitter: 0.03,
    critical: false, volume: PAIN_LEVEL[kind] / 0.3, id: `pain_${kind}_${voice}`, kind: 'sample', loop: false, fallback: 'vox_pain', files,
  };
}
/**
 * A ragdoll landing (docs/notes/audio.md, "Loose ragdoll sound system"). Its own family, so gunfire and the gore of a
 * fight can neither thin it out nor take its voices, and long enough ranges that a body slammed down 50 m away is still
 * heard: a body flung by a blast or by TIAMAT lands well away from where it was hit. `familyMax` 8 with the token
 * budgets in ragdollAudio.ts is what keeps a pile of bodies from becoming a wall of thuds.
 */
const RAGDOLL_LAND: Partial<MixProfile> = { family: 'ragdollLand', familyMax: 8, perFrame: 2, priority: 4, near: 10, far: 115 };
/** The heaviest landings: they steal before lighter ones and carry furthest. */
const RAGDOLL_SLAM: Partial<MixProfile> = { ...RAGDOLL_LAND, priority: 5, near: 12, far: 140 };
/**
 * A body flung into the floor (`ragdoll_slam_heavy`, `ragdoll_bone_break`): a family of its own again, so the ordinary landings of
 * the same pile cannot thin the payoff away; its 4 voices, one start a frame and ragdollAudio.ts's budgets cap a pile of them.
 */
const RAGDOLL_HEAVY: Partial<MixProfile> = { ...RAGDOLL_SLAM, family: 'ragdollHeavy', familyMax: 4, perFrame: 1, priority: 6 };
/** Knocks and settling: their own small family, short range, the first to go. */
const RAGDOLL_KNOCK: Partial<MixProfile> = { family: 'ragdollKnock', familyMax: 4, perFrame: 2, priority: 2, near: 5, far: 55 };
const woundSamples: SoundDef[] = [
  takes('wound_minor', 3, 'reward', 0.16, 'hit_marker_synth', CONFIRM),
  takes('wound_crippling', 4, 'reward', 0.21, 'hit_marker_synth', CONFIRM),
  shot('kill_body', 'gore2/kill_body.mp3', 'reward', 0.19, 0.2, CONFIRM),
  // Death and dying, from the body. The men's are cut through a radio, the swarm's are not.
  takes('vox_dying_human', 4, 'voice', 0.22, 'vox_death', VOICE_LINE),
  takes('vox_dying_zombie', 3, 'voice', 0.22, 'vox_death', VOICE_LINE),
  // The soldiers' pain grunts (audio/hitGrunts.ts): the owner's male_shout_pain 1, 3, 4, grunt_pain 2, 3, 4 and grunt_from_hit 4,
  // trimmed and levelled alike by the bank's own measure (docs/notes/audio.md, "Soldier pain grunts"). Under the dying line (0.22).
  takes('vox_hit_human', 7, 'voice', 0.2, 'vox_pain', { ...VOICE_LINE, maxVoices: 4, family: 'hitGrunt', familyMax: 4, near: 6, far: 60, pitchJitter: 0.04 }),
  // Each soldier voice's own pain grunts (audio/hitGrunts.ts), made with Breeze TTS 2 in his chatter voice (docs/notes/voices.md,
  // "Pain grunts"), levelled by the game's meter to the owner's takes. One family with them.
  ...PAIN_KINDS.flatMap(kind => PAIN_VOICES.map(v => painPack(kind, v))),
  // Longer, quieter than the impact grunts. Only two nearby bodies can hold this layer at once.
  ...GROAN_VOICES.map((voice): SoundDef => ({
    ...MIX.voice, id: `agonal_${voice}`, kind: 'sample', loop: false, critical: false,
    files: [1, 2, 3].map(i => `pain/agonal_${voice}_${i}.mp3`), fallback: 'vox_choke',
    family: 'agonal', familyMax: 2, maxVoices: 2, perFrame: 1, priority: 5, near: 7, far: 36,
    pitchJitter: 0.025, volume: 0.21 / 0.3,
  })),
  takes('limb_rip', 2, 'gore', 0.2, 'limb_sever', { priority: 5, maxVoices: 3 }),
  takes('blood_spray', 2, 'gore', 0.12, 'blood_spurt', { priority: 4, maxVoices: 2, perFrame: 1, near: 4, far: 40 }),
  shot('gib_rain', 'gore2/gib_rain.mp3', 'gore', 0.16, 0.075, { priority: 4, maxVoices: 2, perFrame: 1, near: 8, far: 80, pitchJitter: 0.06 }),
  takes('gore_splat', 3, 'flesh', 0.14, 'gib_squelch'),
  takes('ragdoll_bump', 7, 'flesh', 0.13, 'body_thud', { ...RAGDOLL_KNOCK, maxVoices: 3, pitchJitter: 0.12 }),
];

/**
 * Positional 3D body-gore, flesh bullet impact, bleeding, and torso-gib sounds (sfx/gore3, the owner's own recordings).
 * Always played in 3D from the body/wound itself, never globally in 2D.
 */
function gore3Pack(
  id: string, files: readonly string[], mix: MixClass, level: number, fallback: string, over: Partial<MixProfile> = {},
): SoundDef {
  return { ...MIX[mix], ...over, critical: false, volume: level / 0.3, id, kind: 'sample', loop: false, fallback, files };
}

// Keep the recorded pitch across sizes. The bank avoids repeating the last take in each pack.
function dropletPack(size: 'small' | 'medium' | 'large', count: number): SoundDef {
  return gore3Pack(
    `impact_decal_drop_${size}`,
    Array.from({ length: count }, (_, i) => `gore3/drop_${size}_${i + 1}.mp3`),
    'impact', 0.014, 'impact_decal_drop_synth',
    { family: 'decalWet', familyMax: 8, maxVoices: 4, perFrame: 3, priority: 3, near: 2, far: 11, pitchJitter: 0.02, send: 0.025, exempt: true },
  );
}

// The slow-motion attack, break and release are one recorded performance per hit.
// The camera draws takes from separate shuffle bags for each pack.
const cameraImpacts: SoundDef[] = ['cam_wound', 'cam_fracture'].map(id => ({
  ...MIX.gore, id, kind: 'sample', loop: false, critical: false, priority: 8, perFrame: 1, maxVoices: 1,
  family: undefined, familyMax: undefined, send: 0, pitchJitter: 0, volume: id === 'cam_wound' ? 1 : 1.1,
  files: Array.from({ length: 6 }, (_, i) => `bulletcam/${id}_${i + 1}.mp3`),
  fallback: id === 'cam_wound' ? 'blood_splat' : 'bone_crack',
}));

const bodyGoreSamples: SoundDef[] = [
  ...cameraImpacts,
  dropletPack('small', 7),
  dropletPack('medium', 7),
  dropletPack('large', 6),
  // 7 active wet flesh bullet impacts (takes 1 and 5 disabled) for living and dead bodies, outside the `flesh` family so corpses stay audible.
  gore3Pack(
    'flesh_bullet_impact',
    [
      'gore3/bullet_impact_2.mp3',
      'gore3/bullet_impact_3.mp3',
      'gore3/bullet_impact_4.mp3',
      'gore3/bullet_impact_6.mp3',
      'gore3/bullet_impact_7.mp3',
      'gore3/bullet_impact_8.mp3',
      'gore3/bullet_impact_9.mp3',
    ],
    'gore', 0.22, 'blood_splat',
    { priority: 6, maxVoices: 4, perFrame: 1, family: undefined, familyMax: undefined, near: 10, far: 95, send: 0.08, pitchJitter: 0.08 },
  ),
  // Heavy / shotgun / high-caliber flesh impact from the body.
  shot('flesh_bullet_hard', 'gore3/bullet_impact_hard.mp3', 'gore', 0.28, 0.290, {
    priority: 6, maxVoices: 3, perFrame: 1, family: undefined, familyMax: undefined, near: 14, far: 120, send: 0.1, pitchJitter: 0.06,
  }),
  // Loud, visceral ribcage/torso explosion and total gib crunch, played 3D from the body.
  gore3Pack(
    'torso_gib',
    ['gore3/torso_gib_1.mp3', 'gore3/torso_gib_2.mp3', 'gore3/torso_gib_3.mp3'],
    'gore', 0.42, 'gib_squelch',
    { priority: 8, maxVoices: 3, perFrame: 1, family: undefined, familyMax: undefined, near: 16, far: 160, send: 0.2, pitchJitter: 0.06 },
  ),
  // Crisp wet blood spritz bursting off a wound on hit (blood_spritz_2 disabled).
  shot('blood_spritz', 'gore3/blood_spritz_1.mp3', 'gore', 0.13, 0.1819, {
    priority: 4, maxVoices: 3, perFrame: 1, near: 5, far: 45, send: 0.06, pitchJitter: 0.1,
  }),
  // Intimate 3D blood trickling/dribbling from actively bleeding bodies and fresh corpses (6 takes).
  gore3Pack(
    'blood_dribble',
    [
      'gore3/blood_dribble_1.mp3',
      'gore3/blood_dribble_2.mp3',
      'gore3/blood_dribble_3.mp3',
      'gore3/blood_dribble_4.mp3',
      'gore3/blood_dribble_5.mp3',
      'gore3/blood_dribble_6.mp3',
    ],
    'flesh', 0.14, 'blood_spurt',
    { priority: 3, maxVoices: 3, perFrame: 1, near: 3.5, far: 22, send: 0.04, pitchJitter: 0.08 },
  ),
  // Primary severed-stump & arterial jet blood spray pack (4 takes), used in lieu of repeating blood_spray_long.
  gore3Pack(
    'blood_spray_jet',
    [
      'gore3/blood_spray_1.mp3',
      'gore3/blood_spray_2.mp3',
      'gore3/blood_spray_3.mp3',
      'gore3/blood_spray_4.mp3',
    ],
    'gore', 0.085, 'blood_spurt',
    { priority: 4, maxVoices: 2, perFrame: 1, near: 4, far: 30, send: 0.05, pitchJitter: 0.09 },
  ),
  // Rare sustained arterial jet (kept subtle/quiet and played sparingly alongside blood_spray_jet).
  shot('blood_spray_long', 'gore3/blood_spray_long.mp3', 'gore', 0.06, 0.199, {
    priority: 4, maxVoices: 1, perFrame: 1, near: 3.5, far: 24, send: 0.05, pitchJitter: 0.08,
  }),
  // Short pressurized blood spray burst (heavy wound opening, blowout fan, arterial beat).
  shot('blood_spray_short', 'gore3/blood_spray_short.mp3', 'gore', 0.16, 0.163, {
    priority: 4, maxVoices: 3, perFrame: 1, near: 5, far: 45, send: 0.06, pitchJitter: 0.1,
  }),
  // Visceral wet head bursting & limb gibbing crunch (5 takes), played 3D from the head/limb.
  gore3Pack(
    'head_burst',
    [
      'gore3/head_burst_1.mp3',
      'gore3/head_burst_2.mp3',
      'gore3/head_burst_3.mp3',
      'gore3/head_burst_4.mp3',
      'gore3/head_burst_5.mp3',
    ],
    'gore', 0.34, 'head_pop',
    { priority: 7, maxVoices: 3, perFrame: 1, family: undefined, familyMax: undefined, near: 14, far: 130, send: 0.14, pitchJitter: 0.08 },
  ),
  // Scattering skull/bone fragments layered onto head bursts and limb gibs.
  shot('skull_fragments', 'gore3/skull_fragments.mp3', 'gore', 0.22, 0.1385, {
    priority: 6, maxVoices: 2, perFrame: 1, near: 10, far: 90, send: 0.1, pitchJitter: 0.09,
  }),
  // Wet blood splash (floor pool / evisceration spill / gib splash / heavy drips).
  shot('blood_splash', 'gore3/blood_splash_short.mp3', 'flesh', 0.17, 0.201, {
    priority: 4, maxVoices: 3, perFrame: 1, near: 5, far: 40, send: 0.06, pitchJitter: 0.12,
  }),
  // Soft wet squish (intestines spilling out, organ burst, wet flesh/viscera hits).
  shot('blood_squish', 'gore3/blood_squish_short.mp3', 'flesh', 0.18, 0.152, {
    priority: 4, maxVoices: 3, perFrame: 1, near: 5, far: 40, send: 0.05, pitchJitter: 0.12,
  }),
];

/**
 * HL2/GMod-style loose ragdoll sound pack (sfx/ragdoll, 62 locally generated & earshot-verified mono samples):
 * surface- and velocity-specific impacts, continuous sliding scrape loops, loose movement foley (cloth rustle,
 * tactical gear rattle, armor thud, joint cracks), and machine ragdoll physics.
 */
function ragdollPack(
  id: string, files: readonly string[], mix: MixClass, level: number, fallback: string, over: Partial<MixProfile> = {}, loop = false,
): SoundDef {
  // Packs with 2 takes repeat take 1 to satisfy the 3-entry pack invariant (same as `takes`).
  const list = files.length < 3 ? Array.from({ length: 3 }, (_, i) => `ragdoll/${files[i % files.length]!}`) : files.map(f => `ragdoll/${f}`);
  return { ...MIX[mix], ...over, critical: false, volume: level / 0.3, id, kind: 'sample', loop, fallback, files: list };
}

function ragdollLoop(
  id: string, file: string, mix: MixClass, level: number, loud: number, fallback: string, over: Partial<MixProfile> = {},
): SoundDef {
  return { ...MIX[mix], ...over, critical: false, volume: level / loud, id, kind: 'sample', loop: true, fallback, file: `ragdoll/${file}` };
}

const RAGDOLL_SCRAPE: Partial<MixProfile> = {
  priority: 2, maxVoices: 3, perFrame: 1, family: 'ragdollScrape', familyMax: 3,
  near: 3.5, far: 28, send: 0.06, pitchJitter: 0, fadeIn: 0.08, fadeOut: 0.14,
};
const RAGDOLL_FOLEY: Partial<MixProfile> = {
  priority: 2, maxVoices: 3, perFrame: 1, family: 'ragdollFoley', familyMax: 4,
  near: 3.5, far: 25, send: 0.05, pitchJitter: 0.11,
};

const ragdollSamples: SoundDef[] = [
  // Continuous sliding / scraping loops (5 IDs, 7 files, equal-power crossfaded seamless loops).
  ragdollPack(
    'ragdoll_scrape_concrete_loop',
    ['ragdoll_scrape_concrete_loop_1.mp3', 'ragdoll_scrape_concrete_loop_2.mp3'],
    'flesh', 0.13, 'slide_loop_synth', RAGDOLL_SCRAPE, true,
  ),
  ragdollPack(
    'ragdoll_scrape_metal_loop',
    ['ragdoll_scrape_metal_loop_1.mp3', 'ragdoll_scrape_metal_loop_2.mp3'],
    'flesh', 0.14, 'wallrun_loop', { ...RAGDOLL_SCRAPE, send: 0.09 }, true,
  ),
  ragdollLoop('ragdoll_scrape_dirt_loop', 'ragdoll_scrape_dirt_loop.mp3', 'flesh', 0.12, 0.152, 'slide_loop', RAGDOLL_SCRAPE),
  ragdollLoop('ragdoll_scrape_wet_loop', 'ragdoll_scrape_wet_loop.mp3', 'flesh', 0.12, 0.0546, 'slide_loop', RAGDOLL_SCRAPE),
  ragdollLoop('mech_ragdoll_scrape_loop', 'mech_ragdoll_scrape_loop.mp3', 'machine', 0.15, 0.1878, 'wallrun_loop', { ...RAGDOLL_SCRAPE, send: 0.1 }),

  // Surface- and velocity-tiered body / limb / head impacts (7 IDs, 27 files).
  ragdollPack(
    'ragdoll_impact_soft',
    ['ragdoll_impact_soft_1.mp3', 'ragdoll_impact_soft_2.mp3', 'ragdoll_impact_soft_3.mp3', 'ragdoll_impact_soft_4.mp3', 'ragdoll_impact_soft_5.mp3'],
    'flesh', 0.22, 'body_thud', { ...RAGDOLL_LAND, priority: 3, maxVoices: 3, near: 6, far: 75, pitchJitter: 0.11 },
  ),
  ragdollPack(
    'ragdoll_impact_hard',
    ['ragdoll_impact_hard_1.mp3', 'ragdoll_impact_hard_2.mp3', 'ragdoll_impact_hard_3.mp3', 'ragdoll_impact_hard_4.mp3'],
    'flesh', 0.34, 'body_thud', { ...RAGDOLL_SLAM, maxVoices: 4, send: 0.1, pitchJitter: 0.08 },
  ),
  // The owner's recordings (2026-12-02) for a body flung into the floor or a wall at speed (strength 0.85 and up: TIAMAT's
  // smack and throw, blasts). Five slams and seven bone breaks, each levelled to loudness 0.205, played on top of the floor's own
  // landing. The slam is the payoff and the loudest thing a body does; the break crunches over half of them.
  ragdollPack(
    'ragdoll_slam_heavy',
    ['ragdoll_slam_heavy_1.mp3', 'ragdoll_slam_heavy_2.mp3', 'ragdoll_slam_heavy_3.mp3', 'ragdoll_slam_heavy_4.mp3', 'ragdoll_slam_heavy_5.mp3'],
    'flesh', 0.42, 'body_thud', { ...RAGDOLL_HEAVY, maxVoices: 3, send: 0.12, pitchJitter: 0.06 },
  ),
  ragdollPack(
    'ragdoll_bone_break',
    [
      'ragdoll_bone_break_1.mp3', 'ragdoll_bone_break_2.mp3', 'ragdoll_bone_break_3.mp3', 'ragdoll_bone_break_4.mp3',
      'ragdoll_bone_break_5.mp3', 'ragdoll_bone_break_6.mp3', 'ragdoll_bone_break_7.mp3',
    ],
    'flesh', 0.30, 'bone_crack', { ...RAGDOLL_HEAVY, priority: 5, maxVoices: 2, near: 8, far: 95, send: 0.08, pitchJitter: 0.07 },
  ),
  ragdollPack(
    'ragdoll_impact_dirt',
    ['ragdoll_impact_dirt_1.mp3', 'ragdoll_impact_dirt_2.mp3', 'ragdoll_impact_dirt_3.mp3', 'ragdoll_impact_dirt_4.mp3'],
    'flesh', 0.30, 'body_thud', { ...RAGDOLL_LAND, maxVoices: 3, pitchJitter: 0.1 },
  ),
  ragdollPack(
    'ragdoll_impact_flesh',
    ['ragdoll_impact_flesh_1.mp3', 'ragdoll_impact_flesh_2.mp3', 'ragdoll_impact_flesh_3.mp3', 'ragdoll_impact_flesh_4.mp3'],
    'flesh', 0.28, 'gib_land', { ...RAGDOLL_LAND, maxVoices: 3, pitchJitter: 0.1 },
  ),
  ragdollPack(
    'ragdoll_impact_glass',
    ['ragdoll_impact_glass_1.mp3', 'ragdoll_impact_glass_2.mp3', 'ragdoll_impact_glass_3.mp3'],
    'flesh', 0.32, 'impact_glass', { ...RAGDOLL_LAND, maxVoices: 2, send: 0.12, pitchJitter: 0.09 },
  ),
  ragdollPack(
    'limb_thud_metal',
    ['limb_thud_metal_1.mp3', 'limb_thud_metal_2.mp3', 'limb_thud_metal_3.mp3', 'limb_thud_metal_4.mp3'],
    'flesh', 0.26, 'metal_clang', { ...RAGDOLL_LAND, maxVoices: 3, near: 8, far: 95, send: 0.1, pitchJitter: 0.11 },
  ),
  ragdollPack(
    'head_thud_metal',
    ['head_thud_metal_1.mp3', 'head_thud_metal_2.mp3', 'head_thud_metal_3.mp3'],
    'flesh', 0.30, 'metal_clang', { ...RAGDOLL_LAND, maxVoices: 2, near: 8, far: 95, send: 0.1, pitchJitter: 0.1 },
  ),

  // Loose movement foley: cloth rustle, tactical gear rattle, armor plate thud, joint snap (4 IDs, 18 files).
  ragdollPack(
    'ragdoll_rustle',
    ['ragdoll_rustle_1.mp3', 'ragdoll_rustle_2.mp3', 'ragdoll_rustle_3.mp3', 'ragdoll_rustle_4.mp3', 'ragdoll_rustle_5.mp3'],
    'flesh', 0.08, 'gear_rustle_synth', { ...RAGDOLL_FOLEY, near: 3, far: 22 },
  ),
  ragdollPack(
    'ragdoll_gear_rattle',
    ['ragdoll_gear_rattle_1.mp3', 'ragdoll_gear_rattle_2.mp3', 'ragdoll_gear_rattle_3.mp3', 'ragdoll_gear_rattle_4.mp3', 'ragdoll_gear_rattle_5.mp3'],
    'flesh', 0.10, 'gear_rustle_synth', { ...RAGDOLL_FOLEY, near: 3.5, far: 28, send: 0.06 },
  ),
  ragdollPack(
    'ragdoll_armor_thud',
    ['ragdoll_armor_thud_1.mp3', 'ragdoll_armor_thud_2.mp3', 'ragdoll_armor_thud_3.mp3', 'ragdoll_armor_thud_4.mp3'],
    'flesh', 0.24, 'impact_armor', { ...RAGDOLL_LAND, priority: 3, maxVoices: 3, perFrame: 1, near: 8, far: 95, send: 0.09, pitchJitter: 0.09 },
  ),
  ragdollPack(
    'ragdoll_joint_crack',
    ['ragdoll_joint_crack_1.mp3', 'ragdoll_joint_crack_2.mp3', 'ragdoll_joint_crack_3.mp3', 'ragdoll_joint_crack_4.mp3'],
    'flesh', 0.11, 'bone_crack', { ...RAGDOLL_FOLEY, maxVoices: 2, near: 3, far: 24 },
  ),

  // Machine ragdoll impacts and settling rattles (2 IDs, 10 files).
  ragdollPack(
    'mech_ragdoll_impact',
    ['mech_ragdoll_impact_1.mp3', 'mech_ragdoll_impact_2.mp3', 'mech_ragdoll_impact_3.mp3', 'mech_ragdoll_impact_4.mp3', 'mech_ragdoll_impact_5.mp3'],
    'machine', 0.36, 'metal_clang', { ...RAGDOLL_SLAM, maxVoices: 3, perFrame: 1, send: 0.14, pitchJitter: 0.09 },
  ),
  ragdollPack(
    'mech_ragdoll_bump',
    ['mech_ragdoll_bump_1.mp3', 'mech_ragdoll_bump_2.mp3', 'mech_ragdoll_bump_3.mp3', 'mech_ragdoll_bump_4.mp3', 'mech_ragdoll_bump_5.mp3'],
    'machine', 0.18, 'metal_clang', { ...RAGDOLL_KNOCK, maxVoices: 3, perFrame: 1, send: 0.1, pitchJitter: 0.11 },
  ),
];

// Keep the generated layer and its procedural fallback on the same mix profile.
// The WAVs contain the finished blend, so each loop still takes just one voice.
function vehicleLoop(id: string, loud: number): SoundDef {
  const recipe = vehicles.find(r => r.id === `${id}_synth`)!;
  const mix = { ...MIX[recipe.mix], ...recipe.over };
  return {
    ...mix, id, kind: 'sample', loop: true, file: `vehicles/${id}.wav`,
    volume: mix.volume * trimFor(loud), fallback: recipe.id,
  };
}

/**
 * Recorded vehicle impact & aircraft missile launch audio (sfx/vehicles, the owner's own recordings).
 * `veh_hit_light` (10 takes) and `veh_hit_heavy` (3 takes) sit on `playerHurt` at priority 8–9 so incoming hits and
 * crashes cut cleanly through engines, gunfire, and dogfight chaos when you're inside a vehicle.
 */
const vehicleSamples: SoundDef[] = [
  vehicleLoop('warthog_burst_loop', 0.27452),
  vehicleLoop('warthog_engine_loop', 0.23378),
  vehicleLoop('jackal_engine_loop', 0.24536),
  {
    ...MIX.playerHurt,
    priority: 8,
    critical: false,
    maxVoices: 4,
    perFrame: 1,
    near: 12,
    far: 120,
    send: 0.06,
    pitchJitter: 0.06,
    volume: 0.30 / 0.3,
    id: 'veh_hit_light',
    kind: 'sample',
    loop: false,
    fallback: 'metal_clang',
    files: [
      'vehicles/veh_hit_light_1.mp3',
      'vehicles/veh_hit_light_2.mp3',
      'vehicles/veh_hit_light_3.mp3',
      'vehicles/veh_hit_light_4.mp3',
      'vehicles/veh_hit_light_5.mp3',
      'vehicles/veh_hit_light_6.mp3',
      'vehicles/veh_hit_light_7.mp3',
      'vehicles/veh_hit_light_8.mp3',
      'vehicles/veh_hit_light_9.mp3',
      'vehicles/veh_hit_light_10.mp3',
    ],
  },
  {
    ...MIX.playerHurt,
    priority: 9,
    critical: false,
    maxVoices: 3,
    perFrame: 1,
    near: 18,
    far: 220,
    send: 0.16,
    pitchJitter: 0.05,
    duck: [0.22, 0.35],
    volume: 0.42 / 0.3,
    id: 'veh_hit_heavy',
    kind: 'sample',
    loop: false,
    fallback: 'veh_crash_heavy',
    files: [
      'vehicles/veh_hit_heavy_1.mp3',
      'vehicles/veh_hit_heavy_2.mp3',
      'vehicles/veh_hit_heavy_3.mp3',
    ],
  },
  {
    ...MIX.blast,
    priority: 9,
    critical: false,
    maxVoices: 3,
    perFrame: 1,
    near: 32,
    far: 520,
    send: 0.45,
    pitchJitter: 0.06,
    airDelay: false,
    duck: [0.38, 0.7],
    volume: 0.45 / 0.3,
    id: 'veh_destroyed',
    kind: 'sample',
    loop: false,
    fallback: 'vehicle_explode',
    files: [
      'vehicles/veh_destroyed_1.mp3',
      'vehicles/veh_destroyed_2.mp3',
      'vehicles/veh_destroyed_3.mp3',
      'vehicles/veh_destroyed_4.mp3',
    ],
  },
  shot('aircraft_missile_fire', 'vehicles/aircraft_missile_fire.mp3', 'gunHeavy', 0.27, 0.2493, {
    maxVoices: 4, perFrame: 1, near: 18, far: 260, send: 0.24, pitchJitter: 0.04,
  }),
  // Tank main gun (owner, 2026-11-27, tank_cannon__4_.mp3): replaces the synth tank_cannon recipe with a real 120 mm blast.
  shot('tank_cannon', 'vehicles/tank_cannon.mp3', 'blast', 0.44, 0.2807, {
    near: 22, far: 420, send: 0.5, maxVoices: 3, duck: [0.35, 0.6], pitchJitter: 0.04,
  }),
];

// Office door foley. Singles were mastered to 0.215 on the 50 ms meter. The bank matches each pack to 0.3.
function doorSound(id: string, level: number, fallback: string, over: Partial<MixProfile>, variants = false): SoundDef {
  const path = `office/${id}`;
  return {
    ...MIX.impact, family: 'officeDoor', familyMax: 6, maxVoices: 2, perFrame: 1, near: 4, far: 28, send: 0.08,
    ...over, id, kind: 'sample', loop: false, fallback, volume: level / (variants ? 0.3 : 0.215),
    ...(variants ? { files: [1, 2, 3].map(i => `${path}_${i}.mp3`) } : { file: path + '.mp3' }),
  };
}

const doorSamples: SoundDef[] = [
  doorSound('door_open', 0.13, 'cuff_click', { pitchJitter: 0.04 }),
  doorSound('door_close', 0.18, 'hand_plant', { pitchJitter: 0.05 }),
  doorSound('door_hinge', 0.064, 'hand_plant', { near: 3, far: 17, priority: 2, pitchJitter: 0.12 }),
  doorSound('door_stop', 0.21, 'body_thud', { far: 35 }),
  doorSound('door_kick', 0.36, 'body_thud', { near: 7, far: 55, priority: 7, pitchJitter: 0.05 }),
  doorSound('door_latch', 0.28, 'bone_crack', { near: 6, far: 42, priority: 6 }),
  doorSound('door_hit', 0.22, 'bone_crack', { near: 6, far: 42, priority: 5, maxVoices: 3 }, true),
  doorSound('door_split', 0.34, 'bone_crack', { near: 8, far: 58, priority: 6, send: 0.14 }, true),
  doorSound('door_land', 0.115, 'hand_plant_synth', { near: 3, far: 21, priority: 2, send: 0.045 }, true),
];

/**
 * Building & destructible environment SFX (sfx/destruction, owner-supplied 2026-11-27).
 * Multi-take packs are level-matched per pack and auto-normalized by bank.ts (`trimFor` targets 0.3 RMS),
 * so `volume = targetLevel / 0.3`. Shared `destruction` family cap keeps heavy ordnance chain-collapses punchy
 * without saturating the limiter.
 */
const destructionSamples: SoundDef[] = [
  {
    ...MIX.blastSmall,
    priority: 7,
    maxVoices: 4,
    perFrame: 1,
    family: 'destruction',
    familyMax: 6,
    near: 20,
    far: 300,
    send: 0.36,
    pitchJitter: 0.06,
    airDelay: true,
    duck: [0.22, 0.45],
    volume: 0.42 / 0.3,
    id: 'concrete_destroyed',
    kind: 'sample',
    loop: false,
    fallback: 'concrete_crumble',
    files: [
      'destruction/concrete_destroyed_1.mp3',
      'destruction/concrete_destroyed_2.mp3',
      'destruction/concrete_destroyed_3.mp3',
      'destruction/concrete_destroyed_4.mp3',
    ],
  },
  {
    ...MIX.blastSmall,
    priority: 6,
    maxVoices: 4,
    perFrame: 1,
    family: 'destruction',
    familyMax: 6,
    near: 16,
    far: 220,
    send: 0.28,
    pitchJitter: 0.07,
    airDelay: true,
    volume: 0.36 / 0.3,
    id: 'wood_destroyed',
    kind: 'sample',
    loop: false,
    fallback: 'concrete_crumble',
    files: [
      'destruction/wood_destroyed_1.mp3',
      'destruction/wood_destroyed_2.mp3',
      'destruction/wood_destroyed_3.mp3',
    ],
  },
  shot('wood_crunch', 'destruction/wood_crunch.mp3', 'impact', 0.26, 0.1612, {
    priority: 5,
    maxVoices: 4,
    perFrame: 1,
    family: 'destruction',
    familyMax: 6,
    near: 12,
    far: 140,
    send: 0.16,
    pitchJitter: 0.09,
  }),
  {
    ...MIX.blastSmall,
    priority: 6,
    maxVoices: 4,
    perFrame: 1,
    family: 'destruction',
    familyMax: 6,
    near: 16,
    far: 220,
    send: 0.28,
    pitchJitter: 0.07,
    airDelay: true,
    volume: 0.36 / 0.3,
    id: 'sheet_metal_destroyed',
    kind: 'sample',
    loop: false,
    fallback: 'metal_clang',
    files: [
      'destruction/sheet_metal_destroyed_1.mp3',
      'destruction/sheet_metal_destroyed_2.mp3',
      'destruction/sheet_metal_destroyed_3.mp3',
    ],
  },
  {
    ...MIX.blastSmall,
    priority: 7,
    maxVoices: 4,
    perFrame: 1,
    family: 'destruction',
    familyMax: 6,
    near: 20,
    far: 280,
    send: 0.34,
    pitchJitter: 0.06,
    airDelay: true,
    duck: [0.18, 0.35],
    volume: 0.40 / 0.2467,
    id: 'metal_plate_destroyed1',
    kind: 'sample',
    loop: false,
    fallback: 'metal_clang',
    file: 'destruction/metal_plate_destroyed_1.mp3',
  },
  {
    ...MIX.blastSmall,
    priority: 7,
    maxVoices: 4,
    perFrame: 1,
    family: 'destruction',
    familyMax: 6,
    near: 20,
    far: 280,
    send: 0.34,
    pitchJitter: 0.06,
    airDelay: true,
    duck: [0.18, 0.35],
    volume: 0.40 / 0.247,
    id: 'metal_plate_destroyed2',
    kind: 'sample',
    loop: false,
    fallback: 'metal_clang',
    file: 'destruction/metal_plate_destroyed_2.mp3',
  },
];



/**
 * A gun shot set by how loud it lands rather than by its file's level: `level` is its place on the gun ladder and `loud`
 * is the file's own loudness (analyze.ts `loudness`, the loudest 50 ms), measured when it was added. Remeasure if a file
 * is replaced.
 */
function shot(id: string, file: string, mix: MixClass, level: number, loud: number, over: Partial<MixProfile> = {}): SoundDef {
  return { ...MIX[mix], ...over, volume: level / loud, id, kind: 'sample', loop: false, file };
}

/**
 * The Trommel's dry round: its place on the ladder, and its file's loudness (`analyze.ts` `loudness`) and peak as the game
 * decodes it (48 kHz, the audio report).
 */
const TROMMEL = { level: 0.26, loud: 0.312, peak: 0.893 } as const;
/** The spin-up's peak, decoded the same way. */
const SPIN_UP_PEAK = 0.755;
/** One gain for the three spin files: the spin-up's peak 7 dB under one dry round's (0.744 played, so 0.332): 0.439. */
export const SPIN_GAIN = ((TROMMEL.level / TROMMEL.loud) * TROMMEL.peak * 10 ** (-7 / 20)) / SPIN_UP_PEAK;

function spin(id: string, loop: boolean): SoundDef {
  return { ...MIX.loop2d, volume: SPIN_GAIN, id, kind: 'sample', loop, file: `guns/${id}.mp3`, fallback: `${id}_synth` };
}

/**
 * The same three spin recordings out in the world, for the Elite Heavy Gunner (enemies/outpost/elite): his spin-up is the
 * warning, so it carries as far as the gun's roar and sits well over the player's own spin.
 */
const ENEMY_SPIN_GAIN = 1.15;
function enemySpin(id: 'minigun_spinup' | 'minigun_spin_loop' | 'minigun_spindown', loop: boolean): SoundDef {
  return {
    ...MIX.loop3d, priority: 8, maxVoices: 3, near: 10, far: 130, send: 0.2,
    volume: ENEMY_SPIN_GAIN, id: `elite_${id}`, kind: 'sample', loop, file: `guns/${id}.mp3`, fallback: `${id}_synth`,
  };
}

const STOMP_IMPACT_MIX: Partial<MixProfile> = {
  critical: true, family: undefined, familyMax: undefined, maxVoices: 2, perFrame: 1, priority: 9,
  pitchJitter: 0.03, near: 10, far: 85, send: 0.14, duck: [0.25, 0.35],
};

/**
 * The gun sound update (sfx/guns, the owner's own generated recordings), the Sabot and autocannon shots among them.
 * One ladder, about 6 dB from bottom to top: light guns at the old SMG's level (0.14), shotguns at the old shotgun's
 * (0.23), the heavy single shots on top. A gun that fires fast sits a little under one that fires once.
 */
const gunShots: SoundDef[] = [
  // The first game's pump, cut out of its shotgun shot into its two strokes, so they land on the viewmodel's pump.
  { ...sample('guns/pump_rack_back.mp3', 'foley', 0.16), id: 'pump_rack_back' },
  { ...sample('guns/pump_rack_forward.mp3', 'foley', 0.16), id: 'pump_rack_forward' },
  // Launcher mixes from tools/audio/launcher_sounds.py. One voice per missile, even in a six-tube volley.
  shot('mule_launch', 'guns/mule_launch.mp3', 'gunHeavy', 0.322, 0.4055, { near: 10, far: 160 }),
  shot('sam_launch', 'guns/sam_launch.mp3', 'gunHeavy', 0.335, 0.3855, { near: 12, far: 190 }),
  shot('quiver_launch', 'guns/quiver_launch.mp3', 'gun', 0.207, 0.4399, { near: 8, far: 160, maxVoices: 5 }),
  shot('quiver_release', 'guns/quiver_release.mp3', 'foley', 0.114, 0.4074),
  shot('quiver_guide', 'guns/quiver_guide.mp3', 'foley', 0.072, 0.3446),
  shot('quiver_seat_1', 'guns/quiver_seat_1.mp3', 'foley', 0.133, 0.3130),
  shot('quiver_seat_2', 'guns/quiver_seat_2.mp3', 'foley', 0.133, 0.3025),
  shot('quiver_seat_3', 'guns/quiver_seat_3.mp3', 'foley', 0.133, 0.3640),
  shot('quiver_seat_4', 'guns/quiver_seat_4.mp3', 'foley', 0.142, 0.4295),
  shot('quiver_latch', 'guns/quiver_latch.mp3', 'foley', 0.151, 0.3621),
  // ElevenLabs reload foley, layered and trimmed per action. Levels use the loudest 50 ms of each finished clip.
  shot('rocket_open', 'guns/rocket_open.mp3', 'foley', 0.116, 0.2885),
  shot('rocket_slide', 'guns/rocket_slide.mp3', 'foley', 0.095, 0.2819),
  shot('rocket_lock', 'guns/rocket_lock.mp3', 'foley', 0.135, 0.2641),
  shot('autocannon_out', 'guns/autocannon_out.mp3', 'foley', 0.116, 0.2659),
  shot('autocannon_seat', 'guns/autocannon_seat.mp3', 'foley', 0.135, 0.2705),
  shot('autocannon_rack', 'guns/autocannon_rack.mp3', 'foley', 0.127, 0.3110),
  shot('judge_open', 'guns/judge_open.mp3', 'foley', 0.106, 0.2454),
  shot('judge_brass', 'guns/judge_brass.mp3', 'foley', 0.084, 0.3058),
  shot('judge_load', 'guns/judge_load.mp3', 'foley', 0.119, 0.2862),
  shot('judge_shut', 'guns/judge_shut.mp3', 'foley', 0.127, 0.2661),
  shot('judge_cock', 'guns/judge_cock.mp3', 'foley', 0.098, 0.2110),
  shot('kiln_vent', 'guns/kiln_vent.mp3', 'foley', 0.105, 0.2905),
  shot('kiln_tank', 'guns/kiln_tank.mp3', 'foley', 0.127, 0.2724),
  shot('kiln_valve', 'guns/kiln_valve.mp3', 'foley', 0.099, 0.3318),
  shot('flail_cover_open', 'guns/flail_cover_open.mp3', 'foley', 0.112, 0.3233),
  shot('flail_belt_out', 'guns/flail_belt_out.mp3', 'foley', 0.079, 0.3557),
  shot('flail_box_out', 'guns/flail_box_out.mp3', 'foley', 0.112, 0.2586),
  shot('flail_box_lift', 'guns/flail_box_lift.mp3', 'foley', 0.075, 0.2513),
  shot('flail_box_in', 'guns/flail_box_in.mp3', 'foley', 0.133, 0.3586),
  shot('flail_belt_in', 'guns/flail_belt_in.mp3', 'foley', 0.098, 0.4215),
  shot('flail_cover_close', 'guns/flail_cover_close.mp3', 'foley', 0.142, 0.4369),
  shot('flail_charge_back', 'guns/flail_charge_back.mp3', 'foley', 0.228, 0.2126),
  shot('flail_charge_forward', 'guns/flail_charge_forward.mp3', 'foley', 0.302, 0.2785),
  // Recorded reload & bolt foley (owner, 2026-11-23): Gimlet, Harrow, Awl, and 12-gauge shell insertion, levelled on the foley mix
  // to match synth reload foley (~0.125).
  shot('shotgun_shell_in', 'guns/shotgun_shell_in.mp3', 'foley', 0.115, 0.172, { pitchJitter: 0.05 }),
  shot('gimlet_mag_out', 'guns/gimlet_mag_out.mp3', 'foley', 0.125, 0.177),
  shot('gimlet_mag_in', 'guns/gimlet_mag_in.mp3', 'foley', 0.125, 0.24),
  shot('piledriver_cover_open', 'guns/piledriver_cover_open.mp3', 'foley', 0.126, 0.3219),
  shot('piledriver_belt_out', 'guns/piledriver_belt_out.mp3', 'foley', 0.088, 0.3558),
  shot('piledriver_box_out', 'guns/piledriver_box_out.mp3', 'foley', 0.123, 0.3003),
  shot('piledriver_box_lift', 'guns/piledriver_box_lift.mp3', 'foley', 0.082, 0.2604),
  shot('piledriver_box_in', 'guns/piledriver_box_in.mp3', 'foley', 0.158, 0.3406),
  shot('piledriver_belt_in', 'guns/piledriver_belt_in.mp3', 'foley', 0.114, 0.3925),
  shot('piledriver_cover_close', 'guns/piledriver_cover_close.mp3', 'foley', 0.181, 0.3943),
  shot('piledriver_charge_back', 'guns/piledriver_charge_back.mp3', 'foley', 0.231, 0.2815),
  shot('piledriver_charge_forward', 'guns/piledriver_charge_forward.mp3', 'foley', 0.296, 0.3291),
  shot('gimlet_rack_bolt', 'guns/gimlet_rack_bolt.mp3', 'foley', 0.125, 0.366),
  shot('harrow_mag_out', 'guns/harrow_mag_out.mp3', 'foley', 0.125, 0.225),
  shot('harrow_mag_in', 'guns/harrow_mag_in.mp3', 'foley', 0.125, 0.21),
  shot('harrow_rack_bolt', 'guns/harrow_rack_bolt.mp3', 'foley', 0.125, 0.251),
  // Harrow 2.0's own reload (the owner's, 2026-12-03); the three above stay on the Shear.
  shot('harrow2_bolt_open', 'guns/harrow2_bolt_open.mp3', 'foley', 0.125, 0.248),
  shot('harrow2_bolt_lock', 'guns/harrow2_bolt_lock.mp3', 'foley', 0.125, 0.175),
  shot('harrow2_mag_out', 'guns/harrow2_mag_out.mp3', 'foley', 0.125, 0.242),
  shot('harrow2_mag_in', 'guns/harrow2_mag_in.mp3', 'foley', 0.125, 0.209),
  shot('harrow2_bolt_slap', 'guns/harrow2_bolt_slap.mp3', 'foley', 0.13, 0.228),
  shot('awl_mag_out', 'guns/awl_mag_out.mp3', 'foley', 0.125, 0.237),
  shot('awl_mag_in', 'guns/awl_mag_in.mp3', 'foley', 0.125, 0.195),
  shot('awl_bolt_open', 'guns/awl_bolt_open.mp3', 'foley', 0.125, 0.288),
  shot('awl_bolt_close', 'guns/awl_bolt_close.mp3', 'foley', 0.125, 0.263),
  shot('billhook_bolt_release', 'guns/billhook_bolt_release.mp3', 'foley', 0.13, 0.19),
  shot('gimlet_bolt_release', 'guns/gimlet_bolt_release.mp3', 'foley', 0.13, 0.163),
  shot('deuce_open', 'guns/deuce_open.mp3', 'foley', 0.13, 0.172),
  shot('deuce_shell_in', 'guns/deuce_shell_in.mp3', 'foley', 0.125, 0.144, { pitchJitter: 0.05 }),
  shot('deuce_close', 'guns/deuce_close.mp3', 'foley', 0.13, 0.192),
  // The Ultramag's reload (owner's recordings, 2026-12-01): magazine release button, mag out, mag going in, mag clicking home,
  // and the slide dropping off the slide stop on a reload from empty. Levelled with the foley above.
  shot('ultramag_mag_release', 'guns/ultramag_mag_release.mp3', 'foley', 0.125, 0.254),
  shot('ultramag_mag_out', 'guns/ultramag_mag_out.mp3', 'foley', 0.125, 0.207),
  shot('ultramag_mag_insert', 'guns/ultramag_mag_insert.mp3', 'foley', 0.125, 0.181),
  shot('ultramag_mag_in', 'guns/ultramag_mag_in.mp3', 'foley', 0.125, 0.225),
  shot('ultramag_slide_drop', 'guns/ultramag_slide_drop.mp3', 'foley', 0.13, 0.435),
  shot('smg_shot', 'guns/smg_shot.mp3', 'gun', 0.28, 0.105),
  // The SMG with its suppressor (the owner's, 2026-11-15): ~3.4 dB under the bare SMG, and less of it in the room.
  shot('smg_suppressed_shot', 'guns/smg_suppressed_shot.mp3', 'gun', 0.19, 0.17, { send: 0.08 }),
  // The Tacker's own (the owner's, 2026-12-03, tackerShot.mp3 / tackerSuppressed.mp3; replaced 2026-12-04 by tackerShotNew.mp3 /
  // tackerSuppressedNew.mp3, loudness remeasured so the played level is unchanged), played as recorded: on the ladder at what it
  // had as the SMG's shot at pitch 1.28 and volume 0.92 (0.26), and through its can at the SMG can's 0.19 (2.7 dB under). Four
  // voices and one start a frame like the SMG: at 1,250 rpm each shot rings 0.19 s before the next-but-three retriggers it.
  shot('tacker_shot', 'guns/tacker_shot.mp3', 'gun', 0.26, 0.2276),
  shot('tacker_suppressed_shot', 'guns/tacker_suppressed_shot.mp3', 'gun', 0.19, 0.2384, { send: 0.08 }),
  // The Tacker's magazine (the owner's, 2026-12-04, tackerRemoveMag.mp3 / tackerInsertMag.mp3): played where the shared synth
  // `reload_mag_out` / `reload_mag_in` they replace played (0.126 as heard), so 6.3 dB under the shot and level with its charging
  // handle. The insert is cut in two at 190 ms, the slide into the grip and the seat clunk, so each lands on its own moment of the
  // clip at any reload speed; the slide-in keeps the gain it shares with the clunk in the recording.
  shot('tacker_mag_out', 'guns/tacker_mag_out.mp3', 'foley', 0.126, 0.1355),
  shot('tacker_mag_insert', 'guns/tacker_mag_insert.mp3', 'foley', 0.126 * (0.198 / 0.2597), 0.198),
  shot('tacker_mag_in', 'guns/tacker_mag_in.mp3', 'foley', 0.126, 0.2597),
  shot('pistol_shot', 'guns/pistol_shot.mp3', 'gun', 0.27, 0.145),
  // The SPRIG's 0.18 s auto cut uses a lower trim to leave room for overlapping shots at 20 rounds/s.
  // The Auto Sear also applies its own 0.8 playback volume. See docs/notes/audio.md.
  shot('sprig_shot', 'guns/sprig_shot.mp3', 'gun', 0.405, 0.3293, { send: 0.19 }),
  shot('sprig_shot_auto', 'guns/sprig_shot_auto.mp3', 'gun', 0.34, 0.3293, { send: 0.145 }),
  shot('sprig_suppressed_shot', 'guns/sprig_suppressed_shot.mp3', 'gun', 0.14, 0.3641, { send: 0.08 }),
  // Its reload (the owner's glockMagOut / glockMagIn / glockRackingSlide): where the Ultramag's foley it replaces plays (0.125, the
  // rack at its slide drop's 0.13). The mag in is cut in two at its gap, the click at the well and the slide and seat, which keep the
  // recording's balance (one gain).
  shot('sprig_mag_out', 'guns/sprig_mag_out.mp3', 'foley', 0.125, 0.1065),
  shot('sprig_mag_insert', 'guns/sprig_mag_insert.mp3', 'foley', 0.125 * (0.1342 / 0.1644), 0.1342),
  shot('sprig_mag_in', 'guns/sprig_mag_in.mp3', 'foley', 0.125, 0.1644),
  shot('sprig_slide_rack', 'guns/sprig_slide_rack.mp3', 'foley', 0.13, 0.2725),
  shot('harrow_shot', 'guns/harrow_shot.mp3', 'gun', 0.33, 0.381, { send: 0.2 }),
  // Harrow 2.0 (the owner's, 2026-12-03): the new shot at the old one's place on the ladder; through its can 4.6 dB under
  // it (the Ultramag's can, the widest gap of the other guns, is 3.9 dB), with less room.
  shot('harrow2_shot', 'guns/harrow2_shot.mp3', 'gun', 0.33, 0.233, { send: 0.2 }),
  shot('harrow2_suppressed_shot', 'guns/harrow2_suppressed_shot.mp3', 'gun', 0.245, 0.271, { send: 0.08 }),
  // The Gimlet (the owner's, 2026-11-15): punchy carbine report; through its can ~3.7 dB under bare, with less room.
  shot('gimlet_shot', 'guns/gimlet_shot.mp3', 'gun', 0.32, 0.164, { send: 0.2 }),
  shot('gimlet_suppressed_shot', 'guns/gimlet_suppressed_shot.mp3', 'gun', 0.21, 0.204, { send: 0.08 }),
  // The Shear (the owner's pick, 2026-12-27): B Strike with a crack laid on top, up a semitone. Between the Gimlet and the Harrow,
  // where the shot it replaces (his ShearShot.wav) sat; only the file's own loudness changed.
  shot('shear_shot', 'guns/shear_shot.mp3', 'gun', 0.325, 0.2242, { send: 0.2, perFrame: 2 }),
  // Its action, under every shot (2026-12-27): the sliding barrel hits its buffer at 49 ms and is home at 88. Three takes, matched at
  // load, each starting on the shot's first sample, so its lead is timing and stays. 12 dB under the shot's first 100 ms:
  // at 15 it was lost in held fire, at 9 it sat on top.
  {
    ...MIX.foley, id: 'shear_action', kind: 'sample', loop: false, keepStart: true, volume: 0.1035 / 0.3, priority: 6, maxVoices: 3, send: 0.05, pitchJitter: 0.02,
    fallback: 'casing_brass', files: [1, 2, 3].map(i => `guns/shear_action_${i}.mp3`),
  },
  // The same parts coming to rest once the last round is gone, 8 dB under that.
  { ...shot('shear_settle', 'guns/shear_settle.mp3', 'foley', 0.0305, 0.1185, { priority: 5, maxVoices: 2, pitchJitter: 0.04 }), keepStart: true },
  // The Bodkin's dart shot (2026-12-28, Astra's layers built toward the Gimlet: "A", up a semitone), at the old shot's place on the ladder.
  shot('bodkin_dart_shot', 'guns/bodkin_dart_shot.mp3', 'gun', 0.36, 0.2158, { send: 0.2 }),
  // The Bodkin's first shot (2026-11-27): now only the crack under the Tacker's shredder needles (weapons/mods.ts `tackerNeedle`).
  shot('bodkin_shot', 'guns/bodkin_shot.mp3', 'gun', 0.36, 0.310, { send: 0.2 }),
  // The Bodkin OICW 20 mm smart launcher (owner, 2026-11-27, bodkinGrenadeLaunc.mp3): snappy high-velocity 20 mm launch report over
  // Gimlet's 40 mm tube. Raised with every other gun shot from 0.2 (2026-12-02), still between launcher_thump and mgl_shot.
  shot('bodkin_oicw_shot', 'guns/bodkin_oicw_shot.mp3', 'gun', 0.37, 0.2789, { send: 0.22 }),
  // The Autoraffica (the owner's, 2026-11-16): a suppressed pistol fired three at a time, so under the suppressed SMG.
  shot('autoraffica_shot', 'guns/autoraffica_shot.mp3', 'gun', 0.18, 0.243, { send: 0.08 }),
  // The Rivet through its suppressor mod (2026-11-22): reuses the suppressed 9 mm pistol sample at single-shot level.
  shot('rivet_suppressed_shot', 'guns/autoraffica_shot.mp3', 'gun', 0.19, 0.243, { send: 0.08 }),
  // Gimlet M203. The slide, shell and latch follow the moving barrel in gimletLauncher.ts.
  shot('m203_launch', 'guns/m203_launch.mp3', 'gun', 0.36, 0.167, { send: 0.2 }),
  shot('m203_open', 'guns/m203_open.mp3', 'foley', 0.13, 0.2527),
  // The soft slide starts at 45% of the reload. Its one contact lands 221 ms later as the round seats at 59%.
  shot('m203_seat', 'guns/m203_seat.mp3', 'foley', 0.10, 0.1977, { pitchJitter: 0.015 }),
  shot('m203_lock', 'guns/m203_lock.mp3', 'foley', 0.135, 0.3207),
  // Original launcher sample, still used by other weapons and impacts.
  shot('launcher_thump', 'guns/launcher_thump.mp3', 'gun', 0.35, 0.27, { send: 0.2 }),
  // The Milkor MGL (the owner's, 2026-11-22): revolving 40 mm grenade-launcher thoomp, fuller than the under-barrel tube.
  shot('mgl_shot', 'guns/mgl_shot.mp3', 'gunHeavy', 0.38, 0.342, { send: 0.22, maxVoices: 4 }),
  // The Awl (the owner's, 2026-11-16): a scout rifle's crack over the Harrow and under the Sabot, with more of
  // the room; through its can ~3.6 dB under.
  shot('awl_shot', 'guns/awl_shot.mp3', 'gun', 0.38, 0.24, { send: 0.26 }),
  shot('awl_suppressed_shot', 'guns/awl_suppressed_shot.mp3', 'gun', 0.25, 0.461, { send: 0.08 }),
  // The .50 Cal Awl bare (the owner's brighter take `Awl50MoreHi.mp3`, 2026-12-03): anti-materiel .50 BMG report, the loudest small
  // arm. Mono 160 kbit/s from its right channel (no cancelled highs). Loudness 0.351. 0.75 is set by what comes out of the master
  // limiter, which this shot drives to its ceiling: it matches the previous take as heard; more level only adds limiting.
  shot('awl50_shot', 'guns/awl50_shot.mp3', 'gunHeavy', 0.75, 0.351, { send: 0.36, duck: [0.22, 0.35] }),
  // The .50 Cal Awl through its can (the owner's, re-recorded 2026-12-03): deep suppressed .50 BMG thump. Mono 160 kbit/s from its
  // right channel (a mid mix cancels 2-3 dB of its highs). Loudness 0.275; 0.6 plays it as before, 2-3 dB under the bare .50.
  shot('awl50_suppressed_shot', 'guns/awl50_suppressed_shot.mp3', 'gun', 0.6, 0.275, { send: 0.1 }),
  // The Furrow (2026-12-04): shot from the owner's `furrowShot.wav` (right channel -> mono 160 kbit/s, trimmed at 2.35 s,
  // loudness 0.277), plus nine ElevenLabs Sound Generation handling/reload/bayonet foley samples vetted via Earshot.
  shot('furrow_shot', 'guns/furrow_shot.mp3', 'gun', 0.42, 0.277, { send: 0.28 }),
  shot('furrow_bolt_open', 'guns/furrow_bolt_open.mp3', 'foley', 0.13, 0.222),
  shot('furrow_bolt_close', 'guns/furrow_bolt_close.mp3', 'foley', 0.13, 0.2335),
  shot('furrow_clip_seat', 'guns/furrow_clip_seat.mp3', 'foley', 0.125, 0.1827),
  shot('furrow_clip_strip', 'guns/furrow_clip_strip.mp3', 'foley', 0.13, 0.2007),
  shot('furrow_clip_ping', 'guns/furrow_clip_ping.mp3', 'foley', 0.105, 0.1145),
  shot('furrow_round_in', 'guns/furrow_round_in.mp3', 'foley', 0.12, 0.1582, { pitchJitter: 0.05 }),
  shot('furrow_draw', 'guns/furrow_draw.mp3', 'foley', 0.125, 0.2148),
  shot('furrow_bayonet_ready', 'guns/furrow_bayonet_ready.mp3', 'foley', 0.12, 0.1809),
  shot('furrow_bayonet_stab', 'guns/furrow_bayonet_stab.mp3', 'player', 0.16, 0.226),
  shot('auto_shotgun_shot', 'guns/auto_shotgun_shot.mp3', 'gun', 0.37, 0.259, { send: 0.18 }),
  shot('pump_shotgun_shot', 'guns/pump_shotgun_shot.mp3', 'gun', 0.41, 0.3, { send: 0.2 }),
  // The Breacher pump shotgun through its oversized 12-gauge suppressor (owner, 2026-11-23): beefy low-end thump under bare pump.
  shot('pump_shotgun_suppressed_shot', 'guns/pump_shotgun_suppressed_shot.mp3', 'gun', 0.31, 0.259, { send: 0.1 }),
  // The Billhook SPAS-12 (owner, 2026-11-23): heavy semi-auto 12-gauge boom right beside the pump shotgun.
  shot('billhook_shot', 'guns/billhook_shot.mp3', 'gun', 0.41, 0.376, { send: 0.2 }),
  // The Mattock (owner, 2026-12-02; docs/proposals/mattock.md): the owner's KS-23 recordings. The shot (`ks23ImprovedShot.wav`)
  // is saturated a little so its body is as dense as the pump's; at 0.42 it is heard level with the pump through the mixer
  // (owner: 0.72 was "almost too loud"; the crunch carries it). It ducks the music harder. The rack strokes sit a fifth over
  // the pump's as heard (its `pump_rack_*` play at 0.24, SAMPLE_TRIM included, on files of 0.337 and 0.326: 0.081 and 0.078
  // heard), and the shell a step over the pump's shell (0.115). `loud` is each file's measured loudness (analyze.ts `loudness`).
  shot('mattock_shot', 'guns/mattock_shot.mp3', 'gunHeavy', 0.42, 0.4755, { send: 0.3, duck: [0.3, 0.45] }),
  shot('mattock_rack_back', 'guns/mattock_rack_back.mp3', 'foley', 0.097, 0.2428),
  shot('mattock_rack_forward', 'guns/mattock_rack_forward.mp3', 'foley', 0.094, 0.2486),
  shot('mattock_shell_in', 'guns/mattock_shell_in.mp3', 'foley', 0.125, 0.1768, { pitchJitter: 0.04 }),
  shot('hmg_shot', 'guns/hmg_shot.mp3', 'gun', 0.39, 0.25, { send: 0.3 }),
  shot('revolver_shot', 'guns/revolver_shot.mp3', 'gunHeavy', 0.41, 0.254),
  // The Deuce's barrel (the owner's newer shot, 2026-11-17). Both barrels at once is this played twice, a hair apart.
  shot('dbshotgun_shot', 'guns/dbshotgun_shot.mp3', 'gun', 0.41, 0.342, { send: 0.22, perFrame: 2 }),
  // The Ultramag (the owner's newer shot, 2026-11-16): heavy magnum pistol report with real authority.
  shot('ultramag_shot', 'guns/ultramag_shot.mp3', 'gunHeavy', 0.39, 0.34),
  // Through its suppressor (the owner's, 2026-11-16): ~3.9 dB under the bare shot, with less of it in the room.
  shot('ultramag_suppressed_shot', 'guns/ultramag_suppressed_shot.mp3', 'gun', 0.25, 0.198, { send: 0.08 }),
  // The Hyper Mag Rebarrel (owner's hyperMag_shotImproved.mp3, 2026-12-02): colossal .50-class hand cannon blast on top of the ladder.
  shot('ultramag_hyper_shot', 'guns/ultramag_hyper_shot.mp3', 'gunHeavy', 0.46, 0.3695, { send: 0.36, duck: [0.28, 0.4] }),
  // The Sabot (Astra's takes, second round, 2026-12-31; docs/notes/audio.md). Owner: the first ones were "too deep", "thumpy", "lacking a lot
  // of transient". Under 1% of these is below 100 Hz (the last had half its sound there) and the peak is in the first millisecond: a
  // sharpshooter's crack, with a short knock behind it. Three takes in turn. Peaks this sharp measure quiet, so `level` is the meter's word
  // for a shot that sits beside the Awl's.
  {
    ...MIX.gunHeavy, send: 0.2, duck: [0.2, 0.26], volume: 0.34 / 0.127, id: 'sabot_shot', kind: 'sample', loop: false, fallback: 'sabot_fire',
    files: [1, 2, 3].map(i => `guns/sabot_shot_${i}.mp3`),
  },
  shot('sabot_quiet', 'guns/sabot_quiet.mp3', 'gun', 0.25, 0.0964, { send: 0.08 }),
  // The accelerator: a rising electric zip fused onto the crack.
  shot('sabot_coil', 'guns/sabot_coil.mp3', 'gun', 0.27, 0.3364, { send: 0.1 }),
  // Its action, under every shot: the bolt hits the back at 55 ms and is home with the next dart at 130 (viewmodels/models/sabot.ts `boltBack`).
  // Each take starts on the shot's first sample, so the silence before its first click is timing and stays.
  {
    ...MIX.foley, id: 'sabot_action', kind: 'sample', loop: false, keepStart: true, volume: 0.145 / 0.0935, priority: 6, maxVoices: 3, send: 0.05, pitchJitter: 0.02,
    fallback: 'casing_brass', files: [1, 2, 3].map(i => `guns/sabot_action_${i}.mp3`),
  },
  { ...shot('sabot_settle', 'guns/sabot_settle.mp3', 'foley', 0.04, 0.0893, { priority: 5, maxVoices: 2, pitchJitter: 0.04 }), keepStart: true },
  shot('sabot_gate_open', 'guns/sabot_gate_open.mp3', 'foley', 0.12, 0.1622),
  shot('sabot_clip_out', 'guns/sabot_clip_out.mp3', 'foley', 0.12, 0.1533),
  shot('sabot_clip_in', 'guns/sabot_clip_in.mp3', 'foley', 0.145, 0.24),
  shot('sabot_gate_close', 'guns/sabot_gate_close.mp3', 'foley', 0.125, 0.1663),
  shot('sabot_bolt_back', 'guns/sabot_bolt_back.mp3', 'foley', 0.13, 0.2215),
  shot('sabot_bolt_forward', 'guns/sabot_bolt_forward.mp3', 'foley', 0.175, 0.2889),
  // Under the last shot: the bolt caught open.
  shot('sabot_bolt_lock', 'guns/sabot_bolt_lock.mp3', 'foley', 0.16, 0.2242),
  // The wall reader finding a man a dart would reach, and the three petals coming down.
  shot('sabot_reader', 'guns/sabot_reader.mp3', 'ui', 0.05, 0.04),
  shot('sabot_petal', 'guns/sabot_petal.mp3', 'foley', 0.05, 0.0259, { pitchJitter: 0.08, near: 3, far: 26 }),
  // The AUGER, the 20 mm anti-tank rifle (owner + ElevenLabs, mono 44.1 kHz 160 kbit/s MP3s):
  // Shot (`auger_shot`, 2026-12-11, 2.65 s — Awl .50 at 73% speed with a 76 ms full-speed attack layer), followed by the
  // heavy industrial steel bolt ka-chunk (`auger_action`, 170 ms, dur 0.352 s, loud 0.3244) and the ringing 20 mm hollow brass
  // shell ejection (`auger_shell_eject`, 250 ms, dur 1.200 s, loud 0.2872).
  shot('auger_shot', 'guns/auger_shot.mp3', 'gunHeavy', 0.87, 0.4196, { send: 0.26, duck: [0.28, 0.4] }),
  shot('auger_action', 'guns/auger_action.mp3', 'foley', 0.25, 0.3244, { priority: 6, near: 6, far: 50, send: 0.12, pitchJitter: 0.03 }),
  shot('auger_shell_eject', 'guns/auger_shell_eject.mp3', 'foley', 0.175, 0.2872, { priority: 5, near: 5, far: 40, send: 0.14, pitchJitter: 0.04 }),
  // AUGER 20 mm small-explosion surface impacts (6 surfaces x 3 takes in public/audio/sfx/auger/, ElevenLabs Sound Generation,
  // owner-approved 2026-12-10). Matched at load to 0.3 loudness; 0.38 / 0.3 sits right beside armour_crunch and close grenade blasts.
  ...(['concrete', 'metal', 'armor', 'dirt', 'flesh', 'glass'] as const).map(
    (surf): SoundDef => ({
      ...MIX.blastSmall,
      id: `auger_impact_${surf}`,
      kind: 'sample',
      loop: false,
      volume: 0.38 / 0.3,
      near: 12,
      far: 220,
      send: 0.24,
      pitchJitter: 0.05,
      fallback: `impact_${surf}`,
      files: [`auger/auger_impact_${surf}_1.mp3`, `auger/auger_impact_${surf}_2.mp3`, `auger/auger_impact_${surf}_3.mp3`],
    }),
  ),
  shot('autocannon_blast', 'guns/autocannon_blast.mp3', 'gun', 0.43, 0.26, { send: 0.22 }),
  // The autocannon's own shot since 2026-12-03 (the owner's autocannonNewShot.wav): a long, clipped cannon blast. Same place on the
  // ladder as autocannon_blast (0.43), so its loudest moment lands as loud. autocannon_blast stays for the thermobaric rocket.
  shot('autocannon_boom', 'guns/autocannon_boom.mp3', 'gun', 0.43, 0.568, { send: 0.22 }),
  // The 105 mm Howitzer (mech, AC-130, and shoulder-fired): heavy artillery report on top of the gun ladder.
  shot('howitzer_shot', 'guns/howitzer_shot.mp3', 'gunHeavy', 0.48, 0.378, { send: 0.32, near: 20, far: 260, pitchJitter: 0.03 }),
  // Handheld 105 mechanical cues, measured after the final mono mix.
  shot('howitzer_eject', 'guns/howitzer_eject.mp3', 'foley', 0.19, 0.162),
  shot('howitzer_open', 'guns/howitzer_open.mp3', 'foley', 0.135, 0.1754),
  shot('howitzer_insert', 'guns/howitzer_insert.mp3', 'foley', 0.13, 0.276),
  shot('howitzer_pivot', 'guns/howitzer_pivot.mp3', 'foley', 0.115, 0.2145),
  shot('howitzer_ram', 'guns/howitzer_ram.mp3', 'foley', 0.155, 0.2099),
  shot('howitzer_lock', 'guns/howitzer_lock.mp3', 'foley', 0.165, 0.2337),
  // The Stakegun (2026-11-15): its shot, the string drawn back after each shot and on a reload (foley, at the pump's
  // level), and an exploding bolt's countdown beep, 3D.
  shot('stakegun_shot', 'guns/stakegun_shot.mp3', 'gun', 0.39, 0.191, { send: 0.22 }),
  // The Gaff harpoon cannon (owner, 2026-11-23): heavy pneumatic launch + barbed spear zing over the Stakegun.
  shot('gaff_shot', 'guns/gaff_shot.mp3', 'gunHeavy', 0.4, 0.375, { send: 0.26 }),
  shot('stakegun_string', 'guns/stakegun_string.mp3', 'foley', 0.054, 0.072),
  shot('stake_beep', 'guns/stake_beep.mp3', 'enemyFx', 0.08, 0.373, { priority: 7, maxVoices: 4, perFrame: 2, near: 6, far: 60, pitchJitter: 0 }),
  // The Flail LMG (owner, 2026-11-27, flailShot.mp3): punchy 800 RPM light machine gun report.
  shot('flail_shot', 'guns/flail_shot.mp3', 'gun', 0.34, 0.4, { send: 0.22 }),
  // Thermal brain chip visor toggle (owner, 2026-11-27, thermalActivate.mp3): crisp electronic optic hum/engage on the reward mix.
  shot('thermal_activate', 'thermal_activate.mp3', 'reward', 0.22, 0.1682, { maxVoices: 2, pitchJitter: 0.02 }),
  // Sparta kick & head stomp (owner, 2026-11-27/29): front_kick__1_.mp3, kick_to_the_chest_impact_punch__2_.mp3, head_stomp_exploding_head__3_.mp3.
  shot('kick_swing', 'kick_swing.mp3', 'player', 0.16, 0.1517, { maxVoices: 2, pitchJitter: 0.05 }),
  shot('kick_impact', 'kick_impact.mp3', 'gore', 0.52, 0.3061, { critical: true, family: undefined, familyMax: undefined, maxVoices: 3, perFrame: 1, priority: 8, pitchJitter: 0.04, near: 8, far: 70, send: 0.12, duck: [0.18, 0.2] }),
  // Kick kills (owner, 2026-12-06: kickKill.mp3, kickKill Grunt.mp3, kickKill Grunt2.mp3; docs/notes/audio.md, "Kick kills").
  { ...shot('kick_kill', 'kick_kill.mp3', 'reward', KICK_KILL_LEVEL.confirm, KICK_KILL_LOUD.confirm, { critical: true, maxVoices: 2, perFrame: 1, priority: 9, pitchJitter: 0 }), fallback: 'hit_marker_kill' },
  {
    ...MIX.voice, ...VOICE_LINE, priority: PAIN_PRIORITY, maxVoices: 3, family: 'hitGrunt', familyMax: 4, near: PAIN_NEAR, far: PAIN_FAR,
    pitchJitter: 0.03, critical: false, volume: KICK_KILL_LEVEL.grunt / KICK_KILL_LOUD.grunt, id: 'kick_kill_grunt', kind: 'sample', loop: false,
    // Two takes, each listed twice: a pack has at least three entries, and this keeps the two at even odds.
    fallback: 'vox_pain', files: ['kick_kill_grunt_1.mp3', 'kick_kill_grunt_2.mp3', 'kick_kill_grunt_1.mp3', 'kick_kill_grunt_2.mp3'],
  },
  // Head stomp main impact takes (owner, 2026-12-10; rotated in order by the `stomp_impact` group):
  // punch_with_bones_cracking_in_slowmo__4_.mp3, powerful_bone_cracking_punch_followed_by_____1_.mp3,
  // powerful_hard_bone_cracking_flesh_rippin_____4_.mp3, powerful_bone_cracking_punch_followed_by_____4_.mp3.
  shot('stomp_impact_1', 'stomp_impact_1.mp3', 'gore', 0.56, 0.4921, STOMP_IMPACT_MIX),
  shot('stomp_impact_2', 'stomp_impact_2.mp3', 'gore', 0.56, 0.4296, STOMP_IMPACT_MIX),
  shot('stomp_impact_3', 'stomp_impact_3.mp3', 'gore', 0.56, 0.4173, STOMP_IMPACT_MIX),
  shot('stomp_impact_4', 'stomp_impact_4.mp3', 'gore', 0.56, 0.4732, STOMP_IMPACT_MIX),
  // A Raufoss round bursting, up to eight a second from the Piledriver: three voices, one start a frame, oldest out.
  shot('raufoss_detonation', 'guns/raufoss_detonation.mp3', 'blastSmall', 0.1, 0.133, { maxVoices: 3, perFrame: 1 }),
  // The Trommel (the owner's minigun recordings, 2026-12-04; weapons/trommelSound.ts). One dry round a round fired, at the
  // gun's real rate, and the wet round with its tail as the last of a burst. Mono, 160 kbit/s, peaks at -1 dB; the dry round
  // is faded out from 90 to 130 ms after its onset (half cosine) and cut there. 0.26 on the ladder, the Tacker's: a barrage
  // measures 0.39 at 25 rounds a second (3.6 dB over one round), level with the Piledriver's single shot (0.39), over the
  // Flail's (0.34) and the old barrage loop (0.345), and 6.4 dB over reload foley (0.125). The wet round plays at the dry
  // one's gain, as recorded. Nine voices, oldest out: at 66 a second nine rounds ring at once. The jitter is the caller's.
  { ...shot('trommel_shot', 'guns/trommel_shot.mp3', 'gun', TROMMEL.level, TROMMEL.loud, { send: 0.2, maxVoices: 9, perFrame: 8, pitchJitter: 0 }), fallback: 'minigun_fire' },
  { ...shot('trommel_shot_last', 'guns/trommel_shot_last.mp3', 'gun', TROMMEL.level, 0.3121, { send: 0.12, maxVoices: 2, pitchJitter: 0 }), fallback: 'minigun_fire' },
  // The Bastion fires a single spatial round per muzzle flash, with room for the previous tails.
  shot('bastion_rotary_close', 'guns/trommel_shot.mp3', 'enemyGun', 0.29, TROMMEL.loud, {
    near: 23, far: 500, maxVoices: 5, perFrame: 1, priority: 7, pitchJitter: 0.04,
  }),
  // Every rotary gun's spin (audio/minigun.ts), the owner's recordings, mono and on one gain so they keep their recorded
  // balance: the spin-up's peak plays 7 dB under one dry round's (the owner: the spin was "way louder than the shots").
  // The loop is cut from its onset and crossfaded into itself over 60 ms; the run-down fades over its last 40 ms.
  spin('minigun_spinup', false),
  spin('minigun_spin_loop', true),
  spin('minigun_spindown', false),
  enemySpin('minigun_spinup', false),
  enemySpin('minigun_spin_loop', true),
  enemySpin('minigun_spindown', false),
  // The Elite Machine Gunner's: the Flail's own report, out in the world.
  { ...shot('elite_flail_shot_close', 'guns/flail_shot.mp3', 'enemyGun', 0.36, 0.4, { maxVoices: 5, near: 22 }), fallback: 'enemy_smg_synth' },  // The regular troops' subtypes (outpost/variants): the player's own recordings, out in the world and below his.
  { ...shot('enemy_heavy_rifle_close', 'guns/harrow2_shot.mp3', 'enemyGun', 0.33, 0.233, { maxVoices: 4, near: 24 }), fallback: 'enemy_smg_synth' },
  { ...shot('enemy_slug_close', 'guns/mattock_shot.mp3', 'enemyGun', 0.36, 0.4755, { maxVoices: 3, near: 24 }), fallback: 'enemy_shotgun_synth' },
  { ...shot('enemy_double_barrel_close', 'guns/billhook_shot.mp3', 'enemyGun', 0.38, 0.376, { maxVoices: 4, near: 20 }), fallback: 'enemy_shotgun_synth' },
  { ...shot('enemy_drum_gun_close', 'guns/billhook_shot.mp3', 'enemyGun', 0.3, 0.376, { maxVoices: 4, near: 20 }), fallback: 'enemy_shotgun_synth' },
  // The thump is the player's warning: it carries, and little is allowed to cut it.
  { ...shot('enemy_launcher', 'guns/mgl_shot.mp3', 'enemyGun', 0.34, 0.342, { maxVoices: 4, near: 26, far: 190, priority: 7 }), fallback: 'enemy_rocket_fire_synth' },
  { ...shot('enemy_cannon', 'vehicles/tank_cannon.mp3', 'enemyGun', 0.36, 0.2807, { maxVoices: 3, near: 30, far: 260, priority: 7 }), fallback: 'enemy_rocket_fire_synth' },
];

/**
 * The owner's burn sounds (sfx/burn, gore overhaul 2 stages 3d and 3e; docs/notes/audio.md, "Burning"). His WAV-in-MP3
 * recordings, trimmed, the takes of one id levelled alike, the loops cut from their steady part and crossfaded into
 * themselves. `loud` is the bank's own measure (the loudest 50 ms, `analyze.ts`), meaned over the takes, which the bank
 * matches a pack of takes by (`trimFor`); a loop is set by `sustained`, the median of its 400 ms windows, because a fire is
 * heard by how it sounds most of the time and not by its loudest crackle. `level` is where it lands by that measure.
 */
function burnLoop(
  id: string, files: readonly string[], loud: number, sustained: number, level: number, fallback: string, over: Partial<MixProfile>,
): SoundDef {
  const matched = files.length > 1 ? trimFor(loud) : 1;
  const one = files.length === 1;
  return {
    ...MIX.loop3d, ...over, critical: false, volume: level / (sustained * matched), id, kind: 'sample', loop: true, fallback,
    ...(one ? { file: `burn/${files[0]!}` } : { files: files.map(f => `burn/${f}`) }),
  };
}

/** A burning man's voice: takes of one id, one picked by the caller (audio/burnVoices.ts) so a man never repeats himself. */
function burnVoice(id: string, count: number, loud: number, level: number, fallback: string, over: Partial<MixProfile>): SoundDef {
  const files = Array.from({ length: count }, (_, i) => `burn/${id}_${i + 1}.mp3`);
  return { ...MIX.voice, ...BURN_VOICE, ...over, critical: false, volume: level / (loud * trimFor(loud)), id, kind: 'sample', loop: false, fallback, files };
}

/**
 * The nearest three burn voices can overlap. Keep a single scream close to a spoken line at squad distances.
 */
const BURN_VOICE: Partial<MixProfile> = {
  priority: 5, maxVoices: 3, perFrame: 1, family: 'burnVoice', familyMax: 4, near: 20, far: 90, send: 0.13, pitchJitter: 0.03,
};
/**
 * What a soldier's spoken line measures (the loudest 50 ms, `analyze.ts loudness`): the median of 135 of the garrison's
 * chatter takes, 0.238 (0.208 to 0.289 from the tenth to the ninetieth), times the chatter voices' own lift (`VOICE_GAIN`
 * 1.35 in ui/hud/voices.ts), on the same master and sfx levels. A burn scream's level sits `BURN_OVER_CHATTER` dB over it.
 */
export const CHATTER_LEVEL = 0.238 * 1.35;
export const BURN_OVER_CHATTER = 0.75;
/** Where each burn voice lands by that measure (the loudest 50 ms; `vox_dying_human` is 0.22). */
export const BURN_LEVEL = { burn_scream: 0.35, burn_moan: 0.32, burn_death: 0.38, burn_sob: 0.3 } as const;
const BURN_LOOP: Partial<MixProfile> = { priority: 4, maxVoices: 3, perFrame: 2, send: 0.16, fadeIn: 0.6, fadeOut: 0.8 };

export const burnSamples: SoundDef[] = [
  // White phosphorus: thermite_sizzling_1, _2 and _4 (5.1, 6.2 and 3.9 s loops). Round every cloud and its burning men.
  burnLoop('wp_sizzle_loop', ['wp_sizzle_loop_1.mp3', 'wp_sizzle_loop_2.mp3', 'wp_sizzle_loop_3.mp3'], 0.0536, 0.0304, 0.055, 'fire_roar_loop', { ...BURN_LOOP, near: 6, far: 60 }),
  // Napalm: napalm_burning_1 (3.9 s). Round napalm ground fires and napalm-coated men.
  burnLoop('napalm_burning_loop', ['napalm_burning_loop.mp3'], 0.1905, 0.0507, 0.065, 'fire_roar_loop', { ...BURN_LOOP, near: 5, far: 60 }),
  // Ordinary fire: fire_burning_3 (3.1 s). Burning ground, shacks and buildings, and men alight from ordinary fire. Replaces
  // the synth `fire_roar_loop` over world fires.
  burnLoop('fire_burning_loop', ['fire_burning_loop.mp3'], 0.1337, 0.0322, 0.06, 'fire_roar_loop', { ...BURN_LOOP, near: 5, far: 55 }),
  // Burning flesh: burning_flesh_3 and _4 (2.6 and 2.5 s), the first listed twice for the three a pack lists. Round every body
  // alight or smouldering. Replaces the synth `flame_burn_loop` on burning men.
  burnLoop('flesh_burning_loop', ['flesh_burning_loop_1.mp3', 'flesh_burning_loop_2.mp3', 'flesh_burning_loop_1.mp3'], 0.1019, 0.058, 0.035, 'flame_burn_loop', { ...BURN_LOOP, near: 3, far: 30 }),
  // On fire: screaming_on_fire_1-3 (6.4 to 6.8 s) and sad_screams_moaning_1-4 (2.8 s).
  burnVoice('burn_scream', 3, 0.2713, BURN_LEVEL.burn_scream, 'vox_scream', {}),
  burnVoice('burn_moan', 4, 0.2792, BURN_LEVEL.burn_moan, 'vox_scream', {}),
  // Burnt through and dying, and a burning man's death: screaming_gurgling_dying_2-4 (4.4 to 4.8 s).
  burnVoice('burn_death', 3, 0.2653, BURN_LEVEL.burn_death, 'vox_scream', {}),
  // Burnt, alive and out of the fight: sobbing_dying_1, 1b, 2, 3, 3b, 4 and gurgling_dying_1, 3 (3.7 to 4.8 s). Was 0.14
  // from 4 m to 45: a burn survivor's sobbing is about as loud as the men's talk close up (enemies/slowBurn.ts).
  burnVoice('burn_sob', 8, 0.2521, BURN_LEVEL.burn_sob, 'vox_choke', { near: 10, far: 60 }),
];

/**
 * Sample packs from docs/CREDITS.md. Each id is `count` numbered files in sfx/gore, named after the id or after `source`
 * when one pack's recordings serve a second id with its own level and voices.
 */
function pack(id: string, count: number, fallback: string, volume: number, over: Partial<MixProfile> = {}, source = id): SoundDef {
  return {
    ...MIX.flesh, ...over, volume, id, kind: 'sample', loop: false, fallback,
    files: Array.from({ length: count }, (_, i) => `gore/${source}_${i + 1}.mp3`),
  };
}

/**
 * The player's rounds landing on a body are the point of the fight, not texture, so they leave the `flesh` family
 * landings share: a pile of bodies can no longer thin them out or take their voices. One start a frame is one hit,
 * however many pellets landed in it. See "Body hits" in docs/notes/audio.md for the levels.
 */
const BODY_HIT: Partial<MixProfile> = { family: undefined, familyMax: undefined, perFrame: 1 };

// Loose pieces have their own voices, separate from bodies, weapon hits and the opening gore burst.
const GIBLETS: Partial<MixProfile> = { family: 'giblets', familyMax: 5, priority: 4, near: 7, far: 55, pitchJitter: 0.13 };

/** Volumes sit these against the synth gore around them: 0.42 is `body_thud`, 0.72 is `limb_sever`. */
const packs: SoundDef[] = [
  // A ragdoll's landings (ragdollAudio.ts). A pack is matched to loudness 0.3, so 0.9 is 0.27 on the gun ladder (it was
  // 0.15): a body hitting concrete a little over a bullet into flesh (0.22), with `ragdoll_impact_hard` on a hard one.
  pack('body_fall_concrete', 5, 'body_thud', 0.9, RAGDOLL_SLAM),
  pack('body_fall_metal', 5, 'body_thud', 0.9, { ...RAGDOLL_SLAM, send: 0.1 }),
  pack('limb_thud', 5, 'gib_land', 0.7, { ...RAGDOLL_LAND, near: 8, far: 95 }),
  pack('head_thud', 4, 'body_thud', 0.8, { ...RAGDOLL_LAND, near: 8, far: 95 }),
  pack('wet_slap', 5, 'gib_land', 0.38),
  pack('organ_splat', 5, 'gib_squelch', 0.46),
  pack('gib_flop', 4, 'gib_land', 0.62, GIBLETS),
  pack('gib_pat', 3, 'gib_land', 0.39, { ...GIBLETS, maxVoices: 2 }),
  pack('gib_slosh', 3, 'gib_squelch', 0.49, { ...GIBLETS, maxVoices: 2, perFrame: 1, far: 22 }),
  pack('flesh_slosh', 4, 'gib_squelch', 0.3, { maxVoices: 2 }),
  pack('wet_squelch', 4, 'gib_squelch', 0.34),
  pack('bone_snap', 4, 'bone_crack', 0.52, { priority: 5, family: 'gore', familyMax: 10, near: 6, far: 70 }),
  pack('flesh_tear', 4, 'limb_sever', 0.6, { priority: 5, family: 'gore', familyMax: 10, near: 6, far: 70 }),
  pack('blood_drip', 4, 'blood_spurt', 0.2, { near: 3, far: 25 }),
  pack('blood_splatter', 4, 'blood_splat', 0.36, { priority: 4 }),
  pack('body_drag', 3, 'body_scrape', 0.24, { maxVoices: 2, near: 3, far: 30 }),
  // The wet of a body hit. One a frame: a second wet layer under the same blast added only level, and at point blank
  // that was enough to push the limiter. The curve keeps a hit at 30 m at 0.25 of point blank, where 5 to 55 m left it at 0.12.
  // Raised 3 dB up close and 4 to 5 dB at 10 to 30 m on 2026-11-16 (0.38, near 8), at the owner's word that hits went unheard.
  pack('bullet_body', 6, 'blood_splat', 0.54, { ...BODY_HIT, maxVoices: 3, priority: 5, near: 12, far: 110 }),
  // Its weight: the limb_thud recordings pitched up 1.05 to 1.55 by the round, a short 120-400 Hz punch with a 5 ms attack,
  // which is the band the SMG leaves open. Wide, because this is what says a hit landed 30 m away.
  pack('hit_punch', 5, 'body_thud', 0.54, { ...BODY_HIT, maxVoices: 3, priority: 6, near: 16, far: 160, send: 0.08, pitchJitter: 0.05 }, 'limb_thud'),
  // A corpse or a loose limb being shot: the same recordings under texture's rules, in the family landings fill, so a
  // pile of bodies under fire thins itself and never takes a living hit's start or its voices. `corpse_body` is what
  // `bullet_body` was on corpses before hits had layers.
  pack('corpse_body', 6, 'blood_splat', 0.52, { maxVoices: 4, priority: 4 }, 'bullet_body'),
  pack('corpse_punch', 5, 'body_thud', 0.48, { maxVoices: 2, priority: 3, perFrame: 1, near: 8, far: 110, send: 0.08, pitchJitter: 0.05 }, 'limb_thud'),
  // The confirmation, played 2D: wet_slap's 1-4 kHz crunch, 7 to 11 dB under the SMG shot at any range. The fifth
  // recording is 6 dB quieter and half sub, so it is left to the landings.
  pack('hit_confirm', 4, 'gib_land', 0.15, { ...BODY_HIT, maxVoices: 2, priority: 7, send: 0.04, pitchJitter: 0.04 }, 'wet_slap'),
  pack('sword_flesh', 3, 'limb_sever', 0.6, { priority: 6, family: 'gore', familyMax: 10, near: 6, far: 70 }),
  // These run up to 2 s, so a pile of bodies must not stack them.
  pack('blood_spill', 3, 'blood_spurt', 0.4, { maxVoices: 2, priority: 4 }),
];

/**
 * Execution close-up foley (sfx/exec, 2026-12-05, owner's ElevenLabs Sound Generation v2 account, mono 44.1 kHz 160 kbit/s,
 * onset-trimmed <= 8 ms). 2-take packs repeat take 1 to satisfy the 3-entry sample-pack invariant (like `takes` and `ragdollPack`).
 * `critical: false` is required on packs by audio.test.ts; high priority (8..9) and no shared `family` keep execution cues clear.
 */
function execPack(
  id: string, files: readonly string[], level: number, fallback: string, over: Partial<MixProfile> = {}, volumeOverride?: number,
): SoundDef {
  const list = files.length < 3
    ? Array.from({ length: 3 }, (_, i) => `exec/${files[i % files.length]!}`)
    : files.map(f => `exec/${f}`);
  return {
    ...MIX.gore,
    priority: 8,
    maxVoices: 2,
    perFrame: 1,
    family: undefined,
    familyMax: undefined,
    near: 10,
    far: 85,
    send: 0.1,
    pitchJitter: 0.04,
    ...over,
    critical: false,
    volume: volumeOverride ?? level / 0.3,
    id,
    kind: 'sample',
    loop: false,
    fallback,
    files: list,
  };
}

/** One of the owner's bone spear layers: `exec/<id>.mp3`, a gore close-up at `level` as played, `loud` the file's own. */
function spear(id: string, level: number, loud: number, over: Partial<MixProfile> = {}): SoundDef {
  return shot(id, `exec/${id}.mp3`, 'gore', level, loud, {
    priority: 9, maxVoices: 2, perFrame: 1, family: undefined, familyMax: undefined, near: 10, far: 85, send: 0.1, pitchJitter: 0, ...over, critical: false,
  });
}

const execSamples: SoundDef[] = [
  // Knife executions (knife.ts under-chin + floorKnife.ts base-of-skull). `knife_flesh` stays untouched for normal melee swings.
  // loud48: stab 0.3167/0.3444 (rms 0.1504/0.1877), twist 0.3393/0.3367 (rms 0.1210/0.1344), rip 0.3857/0.3671 (rms 0.1627/0.1190).
  execPack('exec_knife_stab', ['exec_knife_stab_1.mp3', 'exec_knife_stab_2.mp3'], 0.48, 'limb_sever', { priority: 9, duck: [0.18, 0.22] }),
  execPack('exec_knife_twist', ['exec_knife_twist_1.mp3', 'exec_knife_twist_2.mp3'], 0.34, 'gib_squelch', { priority: 8 }),
  execPack('exec_knife_rip', ['exec_knife_rip_1.mp3', 'exec_knife_rip_2.mp3'], 0.46, 'limb_sever', { priority: 9, duck: [0.14, 0.18] }),

  // Head stomp layers stacked onto `stomp_hit` alongside the owner's `stomp_impact.mp3` anchor (loud 0.2800, level 0.56, net 2.0).
  // `stomp_sub` carries 97-99% energy below 120 Hz, which analyze.ts `loudness()` high-passes at 90 Hz (loud48 0.0952/0.0954 ->
  // trimFor clamped at 2.5); volumeOverride 0.52 sets net sample gain to 1.30 (0.65x `stomp_impact`) without sub blow-up.
  // loud48: crunch 0.2340/0.2127 (rms 0.1086/0.0673), sub 0.0952/0.0954 (rms 0.1341/0.2017), splat 0.2370/0.3068 (rms 0.0846/0.1400).
  execPack('stomp_crunch', ['stomp_crunch_1.mp3', 'stomp_crunch_2.mp3'], 0.42, 'bone_crack', { priority: 9, pitchJitter: 0.03, send: 0.12 }),
  execPack('stomp_sub', ['stomp_sub_1.mp3', 'stomp_sub_2.mp3'], 0.40, 'body_thud', { priority: 9, pitchJitter: 0.02, send: 0.08 }, 0.52),
  execPack('stomp_splat', ['stomp_splat_1.mp3', 'stomp_splat_2.mp3'], 0.40, 'head_pop', { priority: 9, pitchJitter: 0.04, send: 0.12 }),
  // `stomp_snap` (owner, 2026-12-05): the pass-1 `exec_neck_snap` takes, byte for byte, played by `stomp.ts` beside `stomp_hit` as a
  // bright crack on top (centroid 2497/4656 Hz). loud48 0.1106/0.2579 (rms 0.0448/0.0928); pack mean (0.1106*2 + 0.2579)/3 = 0.1597
  // -> trimFor 1.878. Level 0.16 (vol 0.533): loud take 2 plays at 0.258 and take 1 at 0.111, under the crunch's 0.30-0.33 in the
  // stack (level 0.42 x 0.76), so the snap adds top end without outgrowing the crunch.
  execPack('stomp_snap', ['stomp_snap_1.mp3', 'stomp_snap_2.mp3'], 0.16, 'bone_crack', { priority: 9, pitchJitter: 0.03, send: 0.1 }),

  // Head rip execution (pass 2 replaced `exec_neck_snap` with deeper muffled-through-flesh breaks; 71.7/57.8% energy < 120 Hz,
  // centroid 499/949 Hz vs pass-1 2497/4656 Hz). Pack mean loud48 (0.1764*2 + 0.1450)/3 = 0.1659 -> trimFor = 1.808;
  // volumeOverride 1.05 sets net sample gain to 1.90 (beside `stomp_impact`'s 2.0) for heavy low-end weight without sub clipping.
  // loud48: neck_snap 0.1764/0.1450 (rms 0.1078/0.0529), strain 0.2471 (rms 0.1166), rip 0.4581/0.4163 (rms 0.1389/0.1087),
  // head_pop 0.1875/0.2395 (rms 0.0760/0.1142).
  // The grounded Elites' slow executions (scenes/elite.ts): made by gpt-6.3-astra with OpenAI Sound, 2026-12-27.
  execPack('exec_elite_dent', ['exec_elite_dent.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.3),
  execPack('exec_elite_split', ['exec_elite_split.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.3),
  execPack('exec_elite_buckle', ['exec_elite_buckle.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.3),
  execPack('exec_elite_wreck', ['exec_elite_wreck.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.3),
  execPack('exec_elite_clasp', ['exec_elite_clasp.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 0.85),
  execPack('exec_elite_haul', ['exec_elite_haul.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 0.85),
  execPack('exec_elite_shift', ['exec_elite_shift.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 0.85),
  execPack('exec_elite_strain', ['exec_elite_strain.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 0.85),
  execPack('exec_elite_splat', ['exec_elite_splat.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.3),
  execPack('exec_elite_grind', ['exec_elite_grind.mp3'], 0.3, 'gib_squelch', { priority: 8, pitchJitter: 0.03 }, 0.8),
  execPack('exec_elite_drag', ['exec_elite_drag.mp3'], 0.3, 'body_thud', { priority: 8, pitchJitter: 0.01 }, 0.6),
  execPack('exec_elite_tear', ['exec_elite_tear.mp3'], 0.3, 'limb_sever', { priority: 9, pitchJitter: 0.01 }, 0.95),
  execPack('exec_elite_drop', ['exec_elite_drop.mp3'], 0.3, 'body_thud', { priority: 8, pitchJitter: 0.01 }, 0.6),
  // Third pass, after the owner's "way too metallic": a body thump and flesh first, plate that crunches under it and never rings.
  execPack('exec_elite_smash_1', ['exec_elite_smash_1.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.3),
  execPack('exec_elite_smash_2', ['exec_elite_smash_2.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.3),
  execPack('exec_elite_smash_3', ['exec_elite_smash_3.mp3'], 0.3, 'bone_crack', { priority: 9, pitchJitter: 0.01 }, 1.45),
  execPack('exec_elite_skull', ['exec_elite_skull.mp3'], 0.3, 'bone_crack', { priority: 9, pitchJitter: 0.01 }, 1.45),
  execPack('exec_elite_smash_4', ['exec_elite_smash_4.mp3'], 0.3, 'head_pop', { priority: 9, pitchJitter: 0.01 }, 1.5),
  execPack('exec_elite_stomp_1', ['exec_elite_stomp_1.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.35),
  execPack('exec_elite_stomp_2', ['exec_elite_stomp_2.mp3'], 0.3, 'bone_crack', { priority: 9, pitchJitter: 0.01 }, 1.45),
  execPack('exec_elite_chest', ['exec_elite_chest.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.25),
  execPack('exec_elite_winded', ['exec_elite_winded.mp3'], 0.3, 'body_thud', { priority: 8, pitchJitter: 0.01 }, 0.8),
  execPack('exec_elite_stretch', ['exec_elite_stretch.mp3'], 0.3, 'gib_squelch', { priority: 8, pitchJitter: 0.01 }, 0.95),
  execPack('exec_elite_spine', ['exec_elite_spine.mp3'], 0.3, 'bone_crack', { priority: 9, pitchJitter: 0.01 }, 1.2),
  execPack('exec_elite_effort', ['exec_elite_effort.mp3'], 0.3, 'body_thud', { priority: 8, pitchJitter: 0.01 }, 0.6),
  execPack('exec_elite_crush', ['exec_elite_crush.mp3'], 0.3, 'bone_crack', { priority: 9, pitchJitter: 0.01 }, 1.15),
  execPack('exec_elite_ground', ['exec_elite_ground.mp3'], 0.3, 'body_thud', { priority: 9, pitchJitter: 0.01 }, 1.5),
  execPack('exec_elite_whoosh', ['exec_elite_whoosh.mp3'], 0.3, 'body_thud', { priority: 8, pitchJitter: 0.01 }, 0.7),
  execPack('exec_neck_snap', ['exec_neck_snap_1.mp3', 'exec_neck_snap_2.mp3'], 0.36, 'bone_crack', { priority: 9, pitchJitter: 0.03 }, 1.05),
  {
    ...shot('exec_corkscrew_crack', 'exec/exec_corkscrew_crack.wav', 'gore', 0.26, 0.0493, {
      priority: 9, maxVoices: 1, perFrame: 1, family: undefined, familyMax: undefined, near: 10, far: 85, send: 0, pitchJitter: 0,
    }),
    fallback: 'bone_crack',
  },
  {
    ...shot('exec_head_strain', 'exec/exec_head_strain_1.mp3', 'gore', 0.28, 0.2471, {
      priority: 8, maxVoices: 2, perFrame: 1, family: undefined, familyMax: undefined, near: 8, far: 65, send: 0.08, pitchJitter: 0.04,
    }),
    fallback: 'gib_squelch',
  },
  execPack('exec_head_pop', ['exec_head_pop_1.mp3', 'exec_head_pop_2.mp3'], 0.40, 'head_pop', { priority: 9, pitchJitter: 0.04 }),
  execPack('exec_head_rip', ['exec_head_rip_1.mp3', 'exec_head_rip_2.mp3'], 0.52, 'limb_sever', { priority: 9, duck: [0.22, 0.3] }),

  // Pass-2 shared execution layers (2026-12-05): arterial bleeding, hollow skull/watermelon puncture, and close-up stab grunts.
  // loud48: bleed_gush 0.3295/0.3590 (rms 0.0601/0.0823), skull_puncture 0.1575/0.1803 (rms 0.0642/0.0628),
  // stab_grunt 0.3057/0.3709/0.3521 (rms 0.1832/0.2339/0.1544).
  execPack('exec_bleed_gush', ['exec_bleed_gush_1.mp3', 'exec_bleed_gush_2.mp3'], 0.42, 'blood_spurt', { priority: 8, pitchJitter: 0.04, send: 0.12 }),
  execPack('exec_skull_puncture', ['exec_skull_puncture_1.mp3', 'exec_skull_puncture_2.mp3'], 0.40, 'bone_crack', { priority: 9, pitchJitter: 0.03 }),
  execPack('exec_stab_grunt', ['exec_stab_grunt_1.mp3', 'exec_stab_grunt_2.mp3', 'exec_stab_grunt_3.mp3'], 0.44, 'vox_choke', { priority: 8, pitchJitter: 0.05, send: 0.08 }),
  // The bone spear execution (scenes/boneSpear.ts, 2026-12-05; tools/audio/bone-spear-sfx.py: five candidates each, two kept,
  // the start of each take untouched). Mean / peak dBFS: chop_break -18.1/-1.4 and -18.3/0.0 (0.84 and 0.29 s: a low body
  // thud; a short crack), elbow_snap -17.7/0.0 and -19.7/0.0 (0.71 and 0.52 s), skull_through -15.4/0.0 and -20.9/0.0 (1.23 s).
  // Levels beside the knife stab's 0.48 and the head rip's 0.52: the two breaks a step under the ram, which is the kill.
  execPack('exec_chop_break', ['exec_chop_break_1.mp3', 'exec_chop_break_2.mp3'], 0.46, 'bone_crack', { priority: 9, pitchJitter: 0.03 }),
  execPack('exec_elbow_snap', ['exec_elbow_snap_1.mp3', 'exec_elbow_snap_2.mp3'], 0.46, 'bone_crack', { priority: 9, pitchJitter: 0.03 }),
  execPack('exec_skull_through', ['exec_skull_through_1.mp3', 'exec_skull_through_2.mp3'], 0.54, 'head_pop', { priority: 9, pitchJitter: 0.03, duck: [0.2, 0.26] }),
  // The owner's own layers for the bone spear (2026-12-06, exported from Ableton: `armSpearSFX`, `wooshBeforeFaceStab`), on
  // top of the sounds above. Mono 44.1 kHz 160 kbit/s, the start of each file untouched (the elbow scream alone is faded out
  // at 0.55-0.64 s of its 3 s, so it stops as the ram goes through his face). Set like `shot`: `level` is its loudness as
  // played (analyze.ts `loudness`, the encoded file at 48 kHz), `loud` the file's own. The grab is lifted 15 dB.
  spear('exec_spear_grab', 0.11, 0.0188),
  spear('exec_spear_pull', 0.2, 0.2117),
  spear('exec_spear_chop1_woosh', 0.24, 0.0462),
  spear('exec_spear_chop1_impact', 0.24, 0.0871),
  spear('exec_spear_upper_break', 0.55, 0.0849),
  spear('exec_spear_upper_scream', 0.4, 0.3262),
  spear('exec_spear_chop2_woosh', 0.22, 0.1194),
  spear('exec_spear_elbow_break', 0.4, 0.0658),
  spear('exec_spear_elbow_scream', 0.36, 0.1161),
  spear('exec_spear_face_woosh', 0.26, 0.0777),
  spear('exec_spear_ram_impact', 0.42, 0.2042, { duck: [0.2, 0.26] }),
  spear('exec_spear_face_burst', 0.4, 0.4294),
  spear('exec_spear_gurgle', 0.26, 0.283),

  // Behind-the-back knife takedown layers (2026-12-05, ElevenLabs v2, mono 44.1 kHz 160 kbit/s, original starts preserved untouched):
  // muffled struggle grunt behind hand, sharp startled gasp, wet throat slit, heavy shoulder stab + collarbone tick, wet blade pull-out, dying throat gurgle.
  // loud48: grunt 0.3047/0.3047 (rms 0.1350/0.1170), gasp 0.2566/0.2566 (rms 0.0976/0.1091), slit 0.2859/0.2858 (rms 0.0802/0.0707),
  // stab 0.2709/0.2674 (rms 0.0618/0.1419), pull 0.2720/0.2665 (rms 0.0588/0.0839), gurgle 0.2858/0.2854 (rms 0.1038/0.1338).
  execPack('exec_takedown_grunt', ['exec_takedown_grunt_1.mp3', 'exec_takedown_grunt_2.mp3'], 0.42, 'vox_choke', { priority: 8, pitchJitter: 0.05, send: 0.08 }),
  execPack('exec_takedown_gasp', ['exec_takedown_gasp_1.mp3', 'exec_takedown_gasp_2.mp3'], 0.38, 'vox_choke', { priority: 8, pitchJitter: 0.05, send: 0.08 }),
  execPack('exec_takedown_slit', ['exec_takedown_slit_1.mp3', 'exec_takedown_slit_2.mp3'], 0.46, 'limb_sever', { priority: 9, pitchJitter: 0.04, duck: [0.16, 0.22] }),
  execPack('exec_takedown_stab', ['exec_takedown_stab_1.mp3', 'exec_takedown_stab_2.mp3'], 0.48, 'limb_sever', { priority: 9, pitchJitter: 0.04, duck: [0.18, 0.22] }),
  execPack('exec_takedown_pull', ['exec_takedown_pull_1.mp3', 'exec_takedown_pull_2.mp3'], 0.42, 'gib_squelch', { priority: 8, pitchJitter: 0.04, send: 0.1 }),
  execPack('exec_takedown_gurgle', ['exec_takedown_gurgle_1.mp3', 'exec_takedown_gurgle_2.mp3'], 0.38, 'vox_choke', { priority: 8, pitchJitter: 0.04, send: 0.08 }),
];

/**
 * The katana's own sounds (sfx/katana, 2026-12-05: ElevenLabs Sound Generation; Pass 2 swings + `katana_whoosh_low` kept;
 * Pass 3 replaced every katana moment — hits, kills, slice-in-two, severs, beheads, deflects, parries, armor/machine/wall/cleave
 * impacts, draw, guard raise, stab pull-out, energy sear/ignite, combo shing, and execution cues — with self-contained layered
 * mixes carrying their own chest thump and weight, dropping the Pass-2 `katana_body_thump` and `katana_steel_mass` stacks; mono
 * 44.1 kHz 160 kbit/s, nothing cut from the start). Each id is a pack the bank measures and matches to the mix at load (`files`),
 * so `level` is how loud it lands on the game's meter (`mixLoud`), with kills (0.28) and slice-in-two (0.31) sitting above plain
 * hits (0.23) and parry (0.27) above block (0.20). Fewer than three takes repeat to three. The katana's swings are timed in Melee
 * (SOUND_PEAK) to peak as its blow lands. The Shiv, Prybar, Spade and Cosh keep the `sword_*` sounds they borrow; `blade_dash`
 * stays the Furrow bayonet's.
 */
function katana(
  id: string,
  files: readonly string[],
  level: number,
  fallback: string,
  mix: MixClass,
  over: Partial<MixProfile> = {},
  volumeOverride?: number,
): SoundDef {
  const list = files.length < 3 ? Array.from({ length: 3 }, (_, i) => files[i % files.length]!) : files;
  return {
    ...MIX[mix], ...over, critical: false, volume: volumeOverride ?? level / 0.3, id, kind: 'sample', loop: false, fallback,
    files: list.map(f => `katana/${f}.mp3`),
  };
}
/** Seconds from the start of a katana stab's chop (`katana_stab_hit`) to its pull-out (`katana_stab_rip`): past the chop's main hit. */
export const STAB_RIP_GAP = 0.18;
/** Seconds of the owner's chop each of the flurry's stabs 1 to 5 plays (`katana_flurry_hit`): up to where the next one lands. */
export const FLURRY_CHOP = 0.11;
const takesOf = (name: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${name}_${i + 1}`);

/** A swing heard in the swinger's head: never thinned by a crowd of hits. */
const KATANA_SWING: Partial<MixProfile> = { priority: 7, maxVoices: 4, perFrame: 2, pitchJitter: 0.05 };
/** The blade on a body, heard by everyone near: 6 to 10 m full, gone by 80. A tornado or a cleave strikes several at once. */
const KATANA_BODY: Partial<MixProfile> = { priority: 6, maxVoices: 4, perFrame: 3, family: 'gore', familyMax: 10, near: 8, far: 80, pitchJitter: 0.04 };
/** The blade on something hard. */
const KATANA_HARD: Partial<MixProfile> = { priority: 5, maxVoices: 4, perFrame: 2, near: 8, far: 80, pitchJitter: 0.07 };
/** A shot cut by the guard: up to ten a second in a stream, so out of the impact family that thins a crowd of hits. */
const KATANA_DEFLECT: Partial<MixProfile> = { priority: 7, maxVoices: 4, perFrame: 2, family: undefined, familyMax: undefined, near: 8, far: 90, pitchJitter: 0.05 };
/** Handling: quiet and close. */
const KATANA_HANDS: Partial<MixProfile> = { priority: 4, near: 2, far: 15 };

/** The energy blade's hum, a loop: the take's last 150 ms crossfaded into its head (1.75 s). Its loudness on the meter is 0.137. */
const KATANA_HUM = { level: 0.15, loud: 0.137 } as const;

const katanaSamples: SoundDef[] = [
  // Pass-2 low-end air-displacement layer stacked under the public swing ids in `stacks` (untouched in Pass 3).
  // `katana_whoosh_low`: mean loud48 0.1609 -> trimFor 1.865; volumeOverride 0.25 -> net 0.47 (chesty 80-350 Hz air displacement).
  katana('katana_whoosh_low', takesOf('katana_whoosh_low', 3), 0.075, 'sword_sweep', 'player', { ...KATANA_SWING, pitchJitter: 0.04 }, 0.25),

  // Primary swing air cuts (stacked with `katana_whoosh_low` under the public swing ids in `stacks`, untouched in Pass 3).
  // `katana_swing_light_1..4` level-matched to 0.04 dB spread (mean loud48 0.1749; was 5.9 dB spread in Pass 1).
  katana('katana_swing_light_air', takesOf('katana_swing_light', 4), 0.092, 'sword_sweep', 'player', KATANA_SWING),
  katana('katana_swing_heavy_air', takesOf('katana_swing_heavy', 3), 0.125, 'sword_sweep', 'player', KATANA_SWING),
  // The owner's own stab (2026-12-06, `stab1..3.mp3`: mono, 160 kbit/s, nothing cut), heard alone in `katana_stab` (no
  // `katana_whoosh_low` under it). 0.115: -24.1 to -26.2 LUFS in the game against the old stab's -23.6 and a swing's -22.0.
  katana('katana_stab_air', takesOf('katana_stab_owner', 3), 0.115, 'sword_sweep', 'player', KATANA_SWING),
  katana('katana_cleave_air', ['katana_cleave_swing_1'], 0.115, 'sword_sweep', 'player', KATANA_SWING),
  katana('katana_tornado_air', ['katana_tornado_1'], 0.125, 'sword_sweep', 'player', KATANA_SWING),
  katana('katana_wave_air', ['katana_wave_1'], 0.115, 'sword_sweep', 'player', KATANA_SWING),
  katana('katana_shing', ['katana_shing_1'], 0.09, 'sword_deflect', 'player', { priority: 6, pitchJitter: 0.03 }),
  katana('katana_dash_air', ['katana_dash_1'], 0.095, 'sword_sweep', 'player', KATANA_SWING),
  // The owner's dash-slash sound (2026-12-07, `ninja_dash_raw.mp3`: mono 44.1 kHz 160 kbit/s, +4.5 dB, start untouched).
  // Played alone when the sheathed katana dash slash triggers (`keepStart: true` preserves the lead-in; level 0.19, raised
  // +3 dB from 0.135; `katana_dash` stays for normal katana dash & Instinct homing).
  {
    ...katana('katana_dash_slash', ['katana_dash_slash_1'], 0.19, 'sword_sweep', 'player', { ...KATANA_SWING, pitchJitter: 0.04 }),
    keepStart: true,
  },
  // The owner's Jump-Jet Boost Slash sound (2026-12-10, `supersonic_speed_blast__3_.mp3`: mono 44.1 kHz 160 kbit/s,
  // 95 ms leading dead silence trimmed, trailing silence faded at 2.50 s, `keepStart: true` preserves the sharp blast onset;
  // level 0.36 sits +5.5 dB above regular `katana_dash_slash` 0.19 so the supersonic boom and tail read cleanly over kills).
  {
    ...katana('katana_boost_slash', ['katana_boost_slash_1'], 0.36, 'sword_sweep', 'player', { ...KATANA_SWING, priority: 8, pitchJitter: 0.03 }),
    keepStart: true,
  },
  // Directional heavy charge cues: glove grip on load start, keen steel glint at 100% charge, and explosive air-whip layered ON TOP of fully charged release swings.
  katana('katana_heavy_charge', takesOf('katana_heavy_charge', 3), 0.13, 'sword_block', 'foley', { ...KATANA_HANDS, priority: 6, maxVoices: 2, perFrame: 1, pitchJitter: 0.06 }),
  katana('katana_heavy_ready', takesOf('katana_heavy_ready', 3), 0.16, 'sword_deflect', 'player', { ...KATANA_SWING, priority: 8, maxVoices: 2, perFrame: 1, pitchJitter: 0.02 }),
  katana('katana_heavy_release_charged', takesOf('katana_heavy_release_charged', 3), 0.16, 'sword_sweep', 'player', { ...KATANA_SWING, priority: 8, maxVoices: 3, perFrame: 2, pitchJitter: 0.05 }),
  // The cleave split into the floor (Pass 3: concrete fracture + seismic bass baked into the mix).
  katana('katana_cleave_land', takesOf('katana_cleave_land', 2), 0.29, 'impact_concrete', 'impact', { ...KATANA_HARD, priority: 7, near: 10, far: 95 }),
  // On a body (Pass 3: chest thump + meaty bite/tear + wet tail baked into each mix; kills sit above plain hits).
  katana('katana_flesh_hit', takesOf('katana_flesh_hit', 4), 0.23, 'flesh_slice', 'gore', KATANA_BODY),
  katana('katana_slice_kill', takesOf('katana_slice_kill', 3), 0.28, 'limb_sever', 'gore', { ...KATANA_BODY, priority: 7, perFrame: 2 }),
  katana('katana_slice_half', takesOf('katana_slice_half', 3), 0.31, 'limb_sever', 'gore', { ...KATANA_BODY, priority: 8, perFrame: 2 }),
  // Layered landed-slash texture accents (played ON TOP of existing flesh/kill/slice sounds per attack weight; never replace them).
  katana('katana_slash_light_hit', takesOf('katana_slash_light_hit', 4), 0.18, 'flesh_slice', 'gore', { ...KATANA_BODY, priority: 7 }),
  katana('katana_slash_heavy_hit', takesOf('katana_slash_heavy_hit', 4), 0.26, 'flesh_slice', 'gore', { ...KATANA_BODY, priority: 7 }),
  katana('katana_slash_charged_hit', takesOf('katana_slash_charged_hit', 4), 0.30, 'limb_sever', 'gore', { ...KATANA_BODY, priority: 8 }),
  // The owner's arterial blood-spray hiss (2026-12-06, supplied file converted to mono 44.1 kHz 96 kbit/s MP3,
  // leading/trailing dead silence trimmed): fired as a pre-separation telegraph right before held slice pieces slide apart.
  katana('katana_slice_spray', ['katana_slice_spray_1'], 0.30, 'blood_spurt', 'gore', { ...KATANA_BODY, priority: 8, perFrame: 2, pitchJitter: 0.07 }),
  katana('katana_sever', takesOf('katana_sever', 3), 0.27, 'limb_sever', 'gore', { ...KATANA_BODY, perFrame: 2 }),
  // The owner's own beheading (2026-12-06, their second pick `beheadKatana.mp3`: mono, 4 dB down so the mono mix stays under
  // full scale, 160 kbit/s, nothing cut or filtered), one take with pitch variety. 0.41 puts it where their first pick sat at
  // 0.45 (-12.1 LUFS in the game beside a kill's -12.0): it measures -12.1 to -12.3, 2.5 LU over `katana_slice_half`.
  katana('katana_behead', ['katana_behead_owner_2'], 0.41, 'limb_sever', 'gore', { ...KATANA_BODY, priority: 7, perFrame: 2, pitchJitter: 0.04 }),
  katana('katana_stab_rip', takesOf('katana_stab_rip', 2), 0.36, 'limb_sever', 'gore', { ...KATANA_BODY, priority: 7, perFrame: 2 }),
  // The owner's stab landing (2026-12-06, `heavy_beefy_chop_through_flesh` 1 to 4 and `chop_flesh` 1: mono, 160 kbit/s, nothing
  // cut), played by `katana_stab_in_out` with the pull-out after it. 0.23, `katana_flesh_hit`'s level: the bank matches each pack to
  // its level on the game's meter, so the chop lands where a slash's bite does.
  katana('katana_stab_hit', takesOf('katana_stab_hit_owner', 5), 0.23, 'flesh_slice', 'gore', KATANA_BODY),
  katana('katana_energy_sear', takesOf('katana_energy_sear', 2), 0.25, 'flesh_slice', 'gore', KATANA_BODY),
  // On something hard: plate, machine hull, concrete wall (Pass 3: mass + grit baked in; Melee plays wall at 0.7).
  katana('katana_hit_armor', takesOf('katana_hit_armor', 3), 0.24, 'impact_armor', 'impact', KATANA_HARD),
  katana('katana_hit_machine', takesOf('katana_hit_machine', 3), 0.21, 'impact_metal', 'impact', KATANA_HARD),
  // 0.28 played at 1 (was 0.16 at 0.7, measured 2.6 LU under its own swing in the game, 2026-12-05): +8 dB, now over the swing.
  katana('katana_hit_wall', takesOf('katana_hit_wall', 3), 0.28, 'impact_concrete', 'impact', KATANA_HARD),
  // The guard: raised (2 takes), shot blocked (4 short takes <= 0.55 s), shot parried (2 resonant takes).
  katana('katana_guard_raise', takesOf('katana_guard_raise', 2), 0.08, 'sword_block', 'foley', KATANA_HANDS),
  katana('katana_deflect_block', takesOf('katana_deflect_block', 4), 0.2, 'sword_deflect', 'impact', KATANA_DEFLECT),
  katana('katana_deflect_parry', takesOf('katana_deflect_parry', 2), 0.27, 'sword_deflect', 'impact', { ...KATANA_DEFLECT, priority: 8 }),
  // The owner's own perfect parry (2026-12-06, `perfectParry.wav`, 3.26 s: mono, +5.0 dB to peak 0.853 / meter loud 0.268,
  // 44.1 kHz 160 kbit/s, nothing trimmed; `keepStart: true` skips load-time lead-in trim). Played once per successful parry
  // click with wide random pitch (`KATANA_PARRY.pitchMin..pitchMax`, 0.6..1.6); 0.34 sits +2.0 dB over `katana_deflect_parry` (0.27).
  { ...katana('katana_perfect_parry', ['katana_perfect_parry'], 0.34, 'sword_deflect', 'impact', { ...KATANA_DEFLECT, priority: 9, pitchJitter: 0 }), keepStart: true },
  // Drawn: steel from the scabbard (2 takes), or the energy blade lighting (1 take).
  katana('katana_draw', takesOf('katana_draw', 2), 0.14, 'weapon_draw_blade', 'foley', { near: 2, far: 25 }),
  katana('katana_energy_ignite', ['katana_energy_ignite_1'], 0.16, 'weapon_draw_blade', 'foley', { near: 2, far: 25 }),
  // The energy blade's swing, the steel's cut of the air low under it (Melee.beginSwing; untouched in Pass 3).
  katana('katana_energy_swing', takesOf('katana_energy_swing', 2), 0.09, 'lance_plasma', 'player', KATANA_SWING),
  {
    ...MIX.loop3d, near: 2, far: 12, volume: KATANA_HUM.level / KATANA_HUM.loud, id: 'katana_energy_hum', kind: 'sample', loop: true,
    file: 'katana/katana_energy_hum.mp3', fallback: 'railgun_charge_loop',
  },
  // For the katana executions: a slow quiet draw and the sheath (not played yet), the chest stab's twist and the blood flicked off
  // (scenes/katanaStab.ts, katanaSkewer.ts, katanaShake.ts).
  katana('katana_exec_draw_quiet', takesOf('katana_exec_draw_quiet', 2), 0.12, 'weapon_draw_blade', 'foley', KATANA_HANDS),
  katana('katana_exec_stab_twist', takesOf('katana_exec_stab_twist', 2), 0.24, 'limb_sever', 'gore', { ...KATANA_BODY, priority: 9, near: 10, far: 85 }),
  katana('katana_exec_blood_shake', takesOf('katana_exec_blood_shake', 2), 0.14, 'sword_sweep', 'foley', KATANA_HANDS),
  katana('katana_sheath', takesOf('katana_sheath', 2), 0.13, 'weapon_holster_synth', 'foley', KATANA_HANDS),
];

/**
 * The Scottish Highland Claymore greatsword's sound set (`public/audio/sfx/claymore/`, 2026-12-10). Levelled by each file's
 * measured `loud` (loudest 50 ms on the game's meter) so swings carry heavier low-end air displacement than the katana and
 * instant chop-apart bisections hit right beside `katana_behead`.
 */
function claymore(
  id: string,
  level: number,
  loud: number,
  fallback: string,
  mix: MixClass,
  over: Partial<MixProfile> = {},
): SoundDef {
  return {
    ...MIX[mix], ...over, critical: false, volume: level / loud, id, kind: 'sample', loop: false, fallback,
    file: `claymore/${id}.mp3`,
  };
}

const claymoreSamples: SoundDef[] = [
  claymore('claymore_draw', 0.17, 0.2038, 'weapon_draw_blade', 'foley', { near: 2, far: 25 }),
  claymore('claymore_swing_light', 0.16, 0.4650, 'sword_sweep', 'player', KATANA_SWING),
  // R twirl. Keep the liquid sweep clear of the crowd limit on world gore sounds.
  claymore('claymore_blood_slide', 0.17, 0.3125, 'blood_spurt', 'player', { priority: 7, perFrame: 1, pitchJitter: 0.03 }),
  claymore('claymore_swing_heavy', 0.22, 0.2906, 'sword_sweep', 'player', KATANA_SWING),
  claymore('claymore_thrust', 0.17, 0.4246, 'sword_sweep', 'player', KATANA_SWING),
  // Owner-supplied heavy flesh impact (`heavy_sword_chop_impact_on_flesh__3_`) & bisect cleave (`heavy_sword_chop_through_flesh__4_`), leading swoosh trimmed off the attack.
  claymore('claymore_flesh_hit', 0.30, 0.3682, 'flesh_slice', 'gore', KATANA_BODY),
  claymore('claymore_chop_bisect', 0.40, 0.2696, 'limb_sever', 'gore', { ...KATANA_BODY, priority: 8, perFrame: 2 }),
  claymore('claymore_cleave_land', 0.34, 0.3669, 'impact_concrete', 'impact', { ...KATANA_HARD, priority: 7, near: 10, far: 105 }),
  claymore('claymore_hit_armor', 0.30, 0.3577, 'impact_armor', 'impact', KATANA_HARD),
  claymore('claymore_hit_wall', 0.31, 0.2167, 'impact_concrete', 'impact', KATANA_HARD),
  claymore('claymore_guard_raise', 0.12, 0.2407, 'sword_block', 'foley', KATANA_HANDS),
  claymore('claymore_parry', 0.30, 0.1577, 'sword_deflect', 'impact', { ...KATANA_DEFLECT, priority: 8 }),
];

/**
 * Parkour expansion foley (`public/audio/sfx/parkour/`, 2026-12-10, ElevenLabs Sound Generation).
 * One-shots are calibrated by `level / loud` (loudest 50 ms on `analyze.ts` `loudness()`); seamless loops
 * (`wall_cling_loop`, `pipe_slide_loop`) are calibrated by sustained median 400 ms RMS so continuous drag sits
 * right beside `wallrun_loop` and `slide_loop` (~0.09–0.10), while air-assassination finishers sit loud beside
 * `katana_behead` / `exec_knife_stab`.
 */
function parkour(
  id: string,
  file: string,
  level: number,
  loud: number,
  fallback: string,
  mix: MixClass,
  over: Partial<MixProfile> = {},
  loop = false,
): SoundDef {
  return {
    ...MIX[mix], ...over, volume: level / loud, id, kind: 'sample', loop, fallback,
    file: `parkour/${file}`,
  };
}

const parkourSamples: SoundDef[] = [
  // Wall climb (3 rotating variants, played via MovementFeedback.body at 0.8 -> 0.100 effective).
  parkour('parkour_wall_climb_1', 'wall_climb_1.mp3', 0.125, 0.1135, 'boot_scuff', 'foley', { priority: 5, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_wall_climb_2', 'wall_climb_2.mp3', 0.125, 0.1334, 'boot_scuff', 'foley', { priority: 5, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_wall_climb_3', 'wall_climb_3.mp3', 0.125, 0.2456, 'boot_scuff', 'foley', { priority: 5, maxVoices: 2, perFrame: 1 }),
  // Wall cling slide (seamless friction loop, levelled by sustained 400 ms RMS 0.0868).
  parkour('parkour_wall_cling_loop', 'wall_cling_loop.mp3', 0.090, 0.0868, 'wallrun_loop', 'loop2d', { priority: 5, maxVoices: 1 }, true),
  // Ledge hang: grab, 3 rotating shimmy steps, quiet peek/duck cloth shift, plain release, and leaps off the ledge.
  parkour('parkour_ledge_grab', 'ledge_grab.mp3', 0.150, 0.1495, 'hand_plant', 'foley', { priority: 6, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_ledge_shimmy_1', 'ledge_shimmy_1.mp3', 0.105, 0.0932, 'boot_scuff', 'foley', { priority: 4, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_ledge_shimmy_2', 'ledge_shimmy_2.mp3', 0.105, 0.0843, 'boot_scuff', 'foley', { priority: 4, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_ledge_shimmy_3', 'ledge_shimmy_3.mp3', 0.105, 0.1106, 'boot_scuff', 'foley', { priority: 4, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_ledge_peek', 'ledge_peek.mp3', 0.075, 0.2428, 'gear_rustle', 'foley', { priority: 4, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_ledge_release', 'ledge_release.mp3', 0.095, 0.2724, 'gear_rustle', 'foley', { priority: 5, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_ledge_leap', 'ledge_leap.mp3', 0.140, 0.1160, 'wall_kick', 'player', { priority: 6, maxVoices: 2, perFrame: 1 }),
  // Pipe / column: dry non-ringing grab, 3 rotating climb/orbit pulls, seamless slide loop (sustained RMS 0.1845), slide stop, kick-off.
  parkour('parkour_pipe_grab', 'pipe_grab.mp3', 0.135, 0.1197, 'hand_plant', 'foley', { priority: 6, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_pipe_climb_1', 'pipe_climb_1.mp3', 0.115, 0.2031, 'boot_scuff', 'foley', { priority: 5, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_pipe_climb_2', 'pipe_climb_2.mp3', 0.115, 0.2401, 'boot_scuff', 'foley', { priority: 5, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_pipe_climb_3', 'pipe_climb_3.mp3', 0.115, 0.2385, 'boot_scuff', 'foley', { priority: 5, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_pipe_slide_loop', 'pipe_slide_loop.mp3', 0.100, 0.1845, 'slide_loop', 'loop2d', { priority: 5, maxVoices: 1 }, true),
  parkour('parkour_pipe_slide_stop', 'pipe_slide_stop.mp3', 0.130, 0.1534, 'player_land', 'player', { priority: 6, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_pipe_kickoff', 'pipe_kickoff.mp3', 0.140, 0.1609, 'wall_kick', 'player', { priority: 6, maxVoices: 2, perFrame: 1 }),
  // Enemy springboard off shoulders.
  parkour('parkour_springboard', 'springboard.mp3', 0.165, 0.1439, 'player_jump', 'player', { priority: 6, maxVoices: 2, perFrame: 1 }),
  // Air assassination: dive tip-in, loud blade plunge finisher, loud grab-and-slam finisher.
  parkour('parkour_drop_dive', 'drop_dive.mp3', 0.150, 0.3238, 'slam_start', 'player', { priority: 6, maxVoices: 2, perFrame: 1 }),
  parkour('parkour_drop_blade', 'drop_blade.mp3', 0.42, 0.2341, 'limb_sever', 'gore', {
    critical: true, priority: 8, maxVoices: 2, perFrame: 1, family: undefined, near: 8, far: 75, send: 0.12, duck: [0.2, 0.25],
  }),
  parkour('parkour_drop_slam', 'drop_slam.mp3', 0.46, 0.2505, 'slam_impact', 'blastSmall', {
    critical: true, priority: 8, maxVoices: 2, perFrame: 1, airDelay: false, near: 10, far: 90, send: 0.16, duck: [0.25, 0.35],
  }),
];

function group(id: string, members: readonly string[], over: Partial<Pick<SoundDef, 'rotate'>> = {}): SoundDef {
  return { ...MIX.impact, ...over, id, kind: 'group', loop: false, members };
}

const groups: SoundDef[] = [
  group('bullet_hit', ['bullet_hit1', 'bullet_hit2', 'bulltet_hit3', 'bullet_hit4']),
  group('sword_hit', ['sword_hit1', 'sword_hit2']),
  group('player_footstep', ['player_footstep1', 'player_footstep2', 'player_footstep3']),
  group('sniper_crack', ['bullet_snap', 'bullet_crack']),
  group('metal_plate_destroyed', ['metal_plate_destroyed1', 'metal_plate_destroyed2']),
  group('stomp_impact', ['stomp_impact_1', 'stomp_impact_2', 'stomp_impact_3', 'stomp_impact_4'], { rotate: true }),
  group('grenade_clink', ['grenade_clink_1', 'grenade_clink_2']),
  group('parkour_wall_climb', ['parkour_wall_climb_1', 'parkour_wall_climb_2', 'parkour_wall_climb_3'], { rotate: true }),
  group('parkour_ledge_shimmy', ['parkour_ledge_shimmy_1', 'parkour_ledge_shimmy_2', 'parkour_ledge_shimmy_3'], { rotate: true }),
  group('parkour_pipe_climb', ['parkour_pipe_climb_1', 'parkour_pipe_climb_2', 'parkour_pipe_climb_3'], { rotate: true }),
];

/**
 * The beheading v3's layers under the owner's `katana_behead` (katana_behead_layers / katana_behead_full), at v3's own
 * balance (1.6 to 2.6 over their levels) times BEHEAD_LAYER_SCALE. Measured as the bank plays them (lead silence cut, pack
 * loudness matched by `trimFor`, loudest 50 ms on the game's meter): at v3's levels the layers were 7.0 dB over the owner's
 * file (meter 1.007 against 0.450) and peaked 7.6 dB over it. At 0.25 (-12 dB) they sit 5.0 dB under it (0.252), the two
 * together read 0.471 (+0.4 dB on the owner's file alone) and peak 0.6 dB over it: one hit, the owner's on top.
 */
const BEHEAD_LAYER_SCALE = 0.25;
const BEHEAD_LAYERS: readonly SoundLayer[] = [
  { id: 'sword_flesh', pitch: 0.74, volume: 2.6 * BEHEAD_LAYER_SCALE },
  { id: 'exec_neck_snap', delay: 0.012, volume: 2.4 * BEHEAD_LAYER_SCALE },
  { id: 'exec_head_pop', delay: 0.035, volume: 2.2 * BEHEAD_LAYER_SCALE },
  { id: 'exec_bleed_gush', delay: 0.08, volume: 1.8 * BEHEAD_LAYER_SCALE },
  { id: 'blood_spray_jet', delay: 0.17, volume: 1.6 * BEHEAD_LAYER_SCALE },
];

function stack(id: string, layers: readonly SoundLayer[]): SoundDef {
  return { ...MIX.impact, id, kind: 'stack', loop: false, layers };
}

const stacks: SoundDef[] = [
  // The Office's steel doors, hatches and lift doors, its toughened glass, and tape across a doorway (world/map/office/doors.ts):
  // sheet metal and clangs under the doors' own latches and hinges.
  stack('steel_door_open', [{ id: 'door_open', pitch: 0.84 }, { id: 'metal_clang', pitch: 1.75, duration: 0.09, volume: 0.2 }]),
  stack('steel_door_close', [{ id: 'door_close', pitch: 0.72 }, { id: 'metal_clang', pitch: 0.6, duration: 0.4, volume: 0.42 }]),
  stack('steel_door_hinge', [{ id: 'door_hinge', pitch: 0.74 }, { id: 'metal_groan', pitch: 2.1, duration: 0.35, volume: 0.09 }]),
  stack('steel_door_stop', [{ id: 'metal_clang', pitch: 0.68, duration: 0.35, volume: 0.55 }, { id: 'door_stop', pitch: 0.8 }]),
  stack('steel_door_kick', [{ id: 'door_kick', pitch: 0.86 }, { id: 'metal_clang', pitch: 0.48, duration: 0.7, volume: 0.95 }, { id: 'sheet_metal_destroyed', pitch: 1.4, duration: 0.22, volume: 0.25 }]),
  stack('steel_door_latch', [{ id: 'metal_clang', pitch: 1.35, duration: 0.16, volume: 0.6 }, { id: 'door_latch', pitch: 0.82 }]),
  stack('steel_door_hit', [{ id: 'impact_metal', pitch: 0.94, volume: 0.85 }, { id: 'metal_clang', pitch: 0.82, duration: 0.14, volume: 0.22 }]),
  stack('steel_door_split', [{ id: 'sheet_metal_destroyed', pitch: 0.95, volume: 0.85 }, { id: 'metal_clang', pitch: 0.56, duration: 0.6, volume: 0.6 }]),
  stack('steel_door_land', [{ id: 'metal_clang', pitch: 0.86, duration: 0.45, volume: 0.5 }, { id: 'sheet_metal_destroyed', pitch: 1.25, duration: 0.2, volume: 0.2 }]),
  stack('tempered_door_open', [{ id: 'door_open', pitch: 1.2 }]),
  stack('tempered_door_close', [{ id: 'door_close', pitch: 1.2 }, { id: 'impact_glass', pitch: 0.6, duration: 0.08, volume: 0.12 }]),
  stack('tempered_door_hinge', [{ id: 'door_hinge', pitch: 1.15, volume: 0.7 }]),
  stack('tempered_door_stop', [{ id: 'door_stop', pitch: 1.1 }, { id: 'impact_glass', pitch: 0.5, duration: 0.12, volume: 0.3 }]),
  stack('tempered_door_kick', [{ id: 'door_kick', pitch: 1.05, volume: 0.8 }, { id: 'impact_glass', pitch: 0.62, volume: 0.7 }]),
  stack('tempered_door_latch', [{ id: 'door_latch', pitch: 1.2, volume: 0.6 }]),
  stack('tempered_door_hit', [{ id: 'impact_glass', pitch: 0.9, volume: 0.9 }, { id: 'glass_break', pitch: 1.9, duration: 0.14, volume: 0.28 }]),
  stack('tempered_door_split', [{ id: 'glass_break', pitch: 0.8 }, { id: 'glass_break', pitch: 1.35, delay: 0.05, volume: 0.7 }]),
  stack('lift_open', [{ id: 'metal_clang', pitch: 0.5, duration: 0.12, volume: 0.3 }, { id: 'door_hinge', pitch: 0.5, delay: 0.06 }, { id: 'metal_groan', pitch: 1.6, duration: 0.8, volume: 0.22, delay: 0.05 }]),
  stack('lift_close', [{ id: 'metal_groan', pitch: 1.75, duration: 0.75, volume: 0.18 }, { id: 'door_close', pitch: 0.62, delay: 0.8, volume: 0.8 }]),
  stack('tape_snap', [{ id: 'gear_rustle', pitch: 1.9, duration: 0.12, volume: 0.9 }, { id: 'bullet_snap', pitch: 1.5, duration: 0.05, volume: 0.12 }]),
  // Levels are in the sample table: 0.75 / 0.5625 / 0.75. See enemy_headshot3 there for its silence.
  stack('bastion_crash', [
    { id: 'mech_ragdoll_impact', pitch: 0.67, volume: 1.35 },
    { id: 'bastion_step', pitch: 0.61, volume: 1.4 },
    { id: 'sheet_metal_destroyed', pitch: 0.84, volume: 0.65 },
  ]),
  stack('headshot', [
    { id: 'enemy_headshot' },
    { id: 'enemy_headshot2' },
    { id: 'enemy_headshot3' },
  ]),
  stack('autocannon_shot', [
    { id: 'autocannon_fire', duration: 0.5 },
    { id: 'autocannon_fire2' },
  ]),
  stack('hellfire_rocket_blast', [{ id: 'rocket_explosion' }, { id: 'hellfirerocket_explode' }]),
  // The two guns beside the shotgun and the rocket wear their sibling's recording, re-pitched and cut short enough for their
  // rate, over a synth layer of their own (synth/recipes/weapons.ts).
  stack('thresher_fire', [{ id: 'shotgun_fire', pitch: 0.86, duration: 0.42, volume: 0.9 }, { id: 'thresher_punch' }]),
  stack('quiver_fire', [{ id: 'rocket_fire', pitch: 1.3, duration: 0.45, volume: 0.7 }, { id: 'quiver_tube' }]),
  stack('sword_contact', [{ id: 'sword_flesh' }]),
  // Key 5 beside the sword: the sword's own recordings and the body hits, re-pitched to each weapon's weight.
  stack('blade_dash', [{ id: 'sword_sweep', pitch: 1.35, duration: 0.3, volume: 0.8 }]),
  stack('knife_swing', [{ id: 'sword_swing', pitch: 1.5, duration: 0.16, volume: 0.55 }]),
  stack('club_swing', [{ id: 'sword_swing', pitch: 0.7, duration: 0.3, volume: 0.75 }]),
  stack('spade_swing', [{ id: 'sword_sweep', pitch: 0.62, duration: 0.5, volume: 0.85 }]),
  stack('knife_flesh', [{ id: 'sword_flesh', pitch: 1.4, duration: 0.28, volume: 0.7 }, { id: 'hit_punch', pitch: 1.3, volume: 0.5 }]),
  stack('fist_hit', [
    { id: 'fist_crack', pitch: 1.08 }, { id: 'hit_punch', duration: 0.16, volume: 0.88 },
  ]),
  stack('fist_heavy', [
    { id: 'fist_crack', pitch: 0.86 }, { id: 'kick_impact', pitch: 1.17, duration: 0.27, volume: 0.78 },
  ]),
  stack('fist_plate', [
    { id: 'fist_crack' }, { id: 'impact_armor', pitch: 0.78, duration: 0.19, volume: 0.78 },
  ]),
  stack('fist_wall', [
    { id: 'fist_crack', pitch: 0.92 }, { id: 'impact_concrete', pitch: 0.81, duration: 0.21 },
  ]),
  stack('club_hit', [{ id: 'hit_punch', pitch: 0.82 }, { id: 'impact_metal', pitch: 0.62, duration: 0.18, volume: 0.32 }]),
  stack('club_plate', [{ id: 'metal_clang', pitch: 0.9, duration: 0.3, volume: 0.7 }, { id: 'hit_punch', pitch: 0.7, volume: 0.6 }]),
  stack('spade_flat', [{ id: 'hit_punch', pitch: 0.66 }, { id: 'metal_clang', pitch: 0.72, duration: 0.42, volume: 0.6 }]),
  stack('spade_wall', [{ id: 'metal_clang', pitch: 0.8, duration: 0.5, volume: 0.8 }, { id: 'impact_concrete', pitch: 0.8, volume: 0.6 }]),
  stack('baton_hit', [{ id: 'hit_punch', pitch: 1.12 }, { id: 'wet_slap', pitch: 0.85, volume: 0.35 }]),
  // Sparta kick chest impact and head stomp execution: keep the owner's `stomp_impact` recording as the core anchor,
  // widened by sub concrete boot slam, hollow helmet/skull shatter (+10 ms), and wet pressurized splatter (+20 ms).
  stack('kick_hit', [{ id: 'kick_impact', volume: 1 }]),
  stack('stomp_hit', [
    { id: 'stomp_impact', volume: 1 },
    { id: 'stomp_sub', volume: 1 },
    { id: 'stomp_crunch', volume: 0.76, delay: 0.01 },
    { id: 'stomp_splat', volume: 0.75, delay: 0.02 },
  ]),
  // The katana executions (docs/proposals/katana-executions.md, E4): stand-ins stacked from sounds already here until real
  // recordings come. A layer must be one sound, never a stack or group, so `katana_shing` is written out as `sword_deflect`.
  stack('katana_tap', [{ id: 'gear_rustle', pitch: 1.6, duration: 0.13, volume: 0.92 }, { id: 'sword_deflect', pitch: 1.05, duration: 0.084, volume: 0.124 }]),
  stack('katana_thumb', [{ id: 'sword_deflect', pitch: 1.35, duration: 0.081, volume: 0.5 }]),
  stack('katana_clang', [{ id: 'impact_metal', volume: 0.43 }, { id: 'sword_hit1', pitch: 1.15, volume: 0.43 }]),
  stack('katana_flick', [{ id: 'sword_swing', pitch: 1.8, duration: 0.216, volume: 0.7 }, { id: 'blood_splatter', delay: 0.1, volume: 0.2 }]),
  stack('katana_click', [{ id: 'sword_deflect', pitch: 1.65, duration: 0.083, volume: 0.32 }, { id: 'gear_rustle', pitch: 2, duration: 0.1, volume: 0.6 }]),
  stack('katana_throat', [
    { id: 'blood_spray_long', volume: 0.28 },
    { id: 'blood_spray_jet', volume: 0.28 },
    { id: 'exec_bleed_gush', volume: 0.17 },
    { id: 'vox_choke', pitch: 0.9, delay: 0.12, volume: 0.28 },
  ]),
  stack('katana_energy_off', [{ id: 'lance_plasma', pitch: 0.6, duration: 0.072, volume: 0.2 }]),
  // The katana beheading (scenes/katanaBehead.ts; owner, 2026-12-06: stack both, the owner's file the louder layer).
  // `katana_behead` is the owner's own recording (katanaSamples) and plays on every beheading. `katana_behead_layers` is
  // the beheading v3's built stack under it: a heavy wet chop (the sword in flesh, pitched down), the neck's crunch, the
  // head coming off, then the gush and, a beat later, the jet. `katana_behead_full` plays the two as one hit, the owner's
  // file 5 dB over the layers on the game's meter (see BEHEAD_LAYERS).
  stack('katana_behead_layers', BEHEAD_LAYERS),
  stack('katana_behead_full', [{ id: 'katana_behead' }, ...BEHEAD_LAYERS]),
  // The big killing blows of the other katana executions (owner, 2026-12-06: "a big dismemberment type sound, kind of like
  // the beheading"). `katana_split_full`: a man cut in two by an execution (rising split, spin cut, quiet draw). The owner's
  // beheading recording carries the weight as it does on the beheading, with the slice-in-two's own cut, the heavy wet chop
  // and the gush under it (no neck crunch or head pop: no neck is cut). `katana_twist_full`: the stab-and-twist's twist,
  // the twist's grind over the edge taking flesh (`katana_sever`), a deep crack of ribs, and the owner's beheading under them
  // as the weight. Each is the loudest sound on its frame, as the beheading is on its own. Both sit 3.5 dB over the beheading's
  // balance (the owner's file at 1.5, not 1): the kill frame's other sounds (his dying cry, the kill marker, the gore's spill)
  // already ride the limiter there, and at the beheading's level the split lifted its moment only 1.3 to 3 dB over the old
  // slice-in-two (measured in docs/notes/audio.md).
  stack('katana_split_full', [
    { id: 'katana_behead', volume: 1.5 },
    { id: 'katana_slice_half', volume: 1.1 },
    { id: 'sword_flesh', pitch: 0.74, volume: 0.9 },
    { id: 'exec_bleed_gush', delay: 0.08, volume: 0.65 },
  ]),
  stack('katana_twist_full', [
    { id: 'katana_exec_stab_twist', volume: 2.4 },
    { id: 'katana_sever', volume: 1.6 },
    { id: 'exec_neck_snap', delay: 0.03, volume: 1.2 },
    { id: 'katana_behead', volume: 1.05 },
  ]),
  // The quiet draw's cut (`scenes/katanaDraw.ts` `CHOP_SOUND`; owner, 2026-12-06: "a meteor chop sound" on the first slice
  // through him): a heavy, deep, impact-like chop on the hit frame, distinct from `katana_split_full` when he splits apart
  // later. `stomp_sub` and pitched-down `kick_impact` anchor an immediate deep low-end thump on frame 0, `impact_metal`
  // pitched down adds heavy steel-chop impact, `katana_sever` brings the blade bite, and pitched-down `sword_flesh` (the
  // beheading's heavy wet chop layer) carries the meaty follow-through.
  stack('katana_meteor_chop', [
    { id: 'katana_sever', volume: 1.2 },
    { id: 'sword_flesh', pitch: 0.74, volume: 0.75 },
    { id: 'kick_impact', pitch: 0.78, duration: 0.32, volume: 0.85 },
    { id: 'stomp_sub', volume: 1.55 },
    { id: 'impact_metal', pitch: 0.55, duration: 0.22, volume: 0.65 },
  ]),
  // The Lance's giant ball leaving and going off: stand-ins stacked from its own sounds and the Hellfire's blast.
  stack('lance_giant', [{ id: 'lance_thunder', pitch: 0.7, volume: 0.8 }, { id: 'lance_plasma', pitch: 0.45 }, { id: 'railgun_fire', pitch: 0.55, volume: 0.5 }]),
  stack('lance_nova', [{ id: 'hellfirerocket_explode' }, { id: 'lance_thunder', pitch: 0.6, volume: 0.9 }, { id: 'plasma_burst', pitch: 0.55 }]),
  // A living drone or skitter struck: the plate clank and its 120 Hz thump, cut before the ring so ten a second stay ten
  // hits. `machine_clang` is `metal_clang`'s sound under a hit's voices, so doors and shutters keep theirs.
  stack('machine_hit', [{ id: 'machine_clang', duration: 0.22 }]),
  stack('perk_berserk', [{ id: 'perk_berserk1' }, { id: 'perk_berserk2' }, { id: 'perk_berserk3' }]),
  // Katana swings (Pass 2, kept untouched in Pass 3): pair every swing with low air-displacement whoomp (`katana_whoosh_low`).
  // Moment hits, kills, deflects, and impacts carry their own baked thump/mass directly in `katanaSamples` above.
  stack('katana_swing_light', [
    { id: 'katana_swing_light_air', volume: 1 },
    { id: 'katana_whoosh_low', volume: 0.65, pitch: 1.08, duration: 0.34 },
  ]),
  stack('katana_swing_heavy', [
    { id: 'katana_swing_heavy_air', volume: 1 },
    { id: 'katana_whoosh_low', volume: 1.15, pitch: 0.86 },
  ]),
  // A katana stab landing on a body (owner, 2026-12-06: "play one of these sounds, and then immediately afterwards the pulling the
  // sword out of someone sound"): the owner's chop, then the blade's pull-out `STAB_RIP_GAP` s after it starts, once the chop's
  // main hit is over (the five takes peak 70 to 185 ms in and fall under a quarter of their peak 165 to 230 ms in). One id, so a
  // teammate hears the same pair. On a kill the chop is 1.2 louder (a kill's 0.28 over a hit's 0.23) and the rip 0.75, not 0.55,
  // as the pull-out was before. A stab that beheads is heard from gore (the beheading), with only the rip after it.
  stack('katana_stab_in_out', [
    { id: 'katana_stab_hit', volume: 1 },
    { id: 'katana_stab_rip', volume: 0.55, delay: STAB_RIP_GAP },
  ]),
  stack('katana_stab_in_out_kill', [
    { id: 'katana_stab_hit', volume: 1.2 },
    { id: 'katana_stab_rip', volume: 0.75, delay: STAB_RIP_GAP },
  ]),
  stack('katana_stab_out', [
    { id: 'katana_stab_rip', volume: 0.75, delay: STAB_RIP_GAP },
  ]),
  // The flurry's stabs 1 to 5 (owner, 2026-12-06): the owner's chop alone, no pull-out, so six stabs 0.09 s apart are heard as
  // six (their six chop-and-rip pairs ran into one flat 0.9 s smear). Each is cut `FLURRY_CHOP` s in (the engine's 20 ms fade),
  // as the next lands 0.115 to 0.135 s later in the game: the five takes ring 0.27 to 0.62 s, and whole, each stab after the
  // first rose only 3 to 10 dB over the one before. The start is untouched. The last stab is `katana_stab_in_out`, whole: its
  // chop, then the one pull-out. On a kill (or into the body held on the blade) the chop is 1.2 louder, as the stab's.
  stack('katana_flurry_hit', [
    { id: 'katana_stab_hit', volume: 1, duration: FLURRY_CHOP },
  ]),
  stack('katana_flurry_hit_kill', [
    { id: 'katana_stab_hit', volume: 1.2, duration: FLURRY_CHOP },
  ]),
  // The owner's stab alone, as they asked (2026-12-06): the whoosh layer the other swings keep is not under it.
  stack('katana_stab', [
    { id: 'katana_stab_air', volume: 1 },
  ]),
  stack('katana_cleave', [
    { id: 'katana_cleave_air', volume: 1 },
    { id: 'katana_whoosh_low', volume: 1.2, pitch: 0.8 },
  ]),
  stack('katana_tornado', [
    { id: 'katana_tornado_air', volume: 1 },
    { id: 'katana_whoosh_low', volume: 1.05, pitch: 0.88 },
  ]),
  stack('katana_wave', [
    { id: 'katana_wave_air', volume: 1 },
    { id: 'katana_whoosh_low', volume: 1.05, pitch: 0.9 },
  ]),
  stack('katana_dash', [
    { id: 'katana_dash_air', volume: 1 },
    { id: 'katana_whoosh_low', volume: 1.0, pitch: 0.92 },
  ]),
];

function distance(id: string, close: string, far: string, from: number, to: number, mix: MixClass = 'blast'): SoundDef {
  return { ...MIX[mix], id, kind: 'distance', loop: false, distance: { close, far, from, to } };
}

// Baked outdoor reflections keep even a long burst to one voice per round outside the blend.
// Only isolated shots get propagation delay. A fast gun could steal its own pending shots before they start.
function gunfirePack(id: string, level: number, fallback: string, over: Partial<MixProfile>): SoundDef {
  return {
    ...MIX.enemyGun, ...over, id, kind: 'sample', loop: false, volume: level / 0.3, keepStart: true, fallback,
    files: [1, 2, 3].map(i => `gunfire/${id}_${i}.mp3`),
  };
}

const farGun = { near: 46, far: 420, send: 0.14, priority: 4 };
const gunfire: SoundDef[] = [
  gunfirePack('enemy_rifle_close', 0.30, 'enemy_smg_synth', {}),
  gunfirePack('enemy_rifle_far', 0.14, 'enemy_smg_synth', farGun),
  gunfirePack('enemy_smg_far', 0.11, 'enemy_smg_synth', farGun),
  gunfirePack('enemy_pistol_far', 0.125, 'enemy_pistol_synth', farGun),
  gunfirePack('enemy_shotgun_far', 0.19, 'enemy_shotgun_synth', farGun),
  gunfirePack('elite_flail_shot_far', 0.18, 'enemy_smg_synth', { ...farGun, near: 55, far: 500, maxVoices: 5 }),
  gunfirePack('enemy_rocket_fire_far', 0.17, 'enemy_rocket_fire_synth', {
    near: 55, far: 500, send: 0.2, priority: 7, family: undefined, airDelay: true,
  }),
  gunfirePack('sniper_fire_far', 0.2, 'sniper_fire_synth', {
    near: 65, far: 600, send: 0.24, priority: 8, family: undefined, airDelay: true,
  }),
];

const distances: SoundDef[] = [
  ...['enemy_pistol', 'enemy_smg', 'enemy_rifle', 'enemy_shotgun'].map(id =>
    distance(id, id + '_close', id + '_far', 22, 50, 'enemyGun')),
  distance('enemy_shoot', 'enemy_shoot_close', 'enemy_rifle_far', 22, 50, 'enemyGun'),
  ...['elite_flail_shot', 'bastion_rotary', 'mounted_gun', 'gunship_gun'].map(id =>
    distance(id, id + '_close', 'elite_flail_shot_far', 26, 60, 'enemyGun')),
  distance('enemy_heavy_rifle', 'enemy_heavy_rifle_close', 'enemy_rifle_far', 26, 60, 'enemyGun'),
  ...['enemy_slug', 'enemy_double_barrel', 'enemy_drum_gun'].map(id => distance(id, id + '_close', 'enemy_shotgun_far', 24, 55, 'enemyGun')),
  distance('enemy_rocket_fire', 'enemy_rocket_fire_close', 'enemy_rocket_fire_far', 26, 60, 'enemyGun'),
  distance('sniper_fire', 'sniper_fire_close', 'sniper_fire_far', 32, 72, 'enemyGun'),
  // Close crack inside 18 m, equal-power crossfade across 18..45 m, pure distant boom beyond 45 m.
  distance('grenade_explode', 'grenade_explode_close', 'grenade_explode_far', 18, 45),
];

const recipes: Recipe[] = [
  ...weapons, ...impacts, ...bodies, ...player, ...voices, ...enemyGear, ...perks, ...callIns, ...powerups,
  ...pickups, ...progress, ...ui, ...proving, ...world, ...sumpAir, ...desertAir, ...vehicles, ...stealth,
];

function synth(recipe: Recipe): SoundDef {
  // Keep the recipe id (and therefore its render seed) stable behind the sample.
  const id = actionFallbacks.has(recipe.id + '_synth') ? recipe.id + '_synth' : recipe.id;
  return { ...MIX[recipe.mix], ...recipe.over, id, kind: 'synth', loop: recipe.loop, recipe };
}

/**
 * Flying-knee slow-mo beat sounds (owner, 2026-12-06: `firstHit.wav`, `slowmoUndo.wav`; docs/notes/audio.md, "Flying knee beat").
 * Mono 44.1 kHz 160 kbit/s MP3s, starts untouched (`keepStart: true`) so the sweep-in and attack onset stay exact.
 * `UNDO_TRANSIENT_S` is the sample-resolution onset of the hard attack in `slowmoUndo.wav` / `knee_slowmo_undo.mp3`
 * (sample 15483 at 44.1 kHz = 0.351088 s; peak at 0.40–0.50 s). Both are levelled by `analyze.ts` `loudness` against
 * `kick_kill` (0.85) so they sit loud and on top at 0.90 without clipping (file peaks -1.69 / -1.64 dBFS).
 */
export const UNDO_TRANSIENT_S = 15483 / 44100;
export const KNEE_BEAT_LEVEL = { hit: 0.9, undo: 0.9, blink: 0.85 } as const;
export const KNEE_BEAT_LOUD = { hit: 0.4622, undo: 0.3093, blink: 0.0877 } as const;

const kneeBeatSamples: SoundDef[] = [
  {
    ...shot('knee_first_hit', 'knee_first_hit.mp3', 'reward', KNEE_BEAT_LEVEL.hit, KNEE_BEAT_LOUD.hit, {
      critical: true, exempt: true, maxVoices: 2, perFrame: 1, priority: 10, pitchJitter: 0, near: 14, far: 110, send: 0.03, duck: [0.35, 1.5],
    }),
    keepStart: true,
  },
  {
    ...shot('knee_slowmo_undo', 'knee_slowmo_undo.mp3', 'reward', KNEE_BEAT_LEVEL.undo, KNEE_BEAT_LOUD.undo, {
      critical: true, exempt: true, maxVoices: 2, perFrame: 1, priority: 10, pitchJitter: 0, near: 14, far: 110, send: 0.03, duck: [0.3, 0.8],
    }),
    keepStart: true,
  },
  // Knee Flurry blink sound (owner, 2026-12-07: `ninja_teleport.mp3`; trimmed 0.66 s from the original with 5 ms fade-in,
  // 2.38 s, mono 44.1 kHz 160 kbit/s, peak -12.3 dBFS at 0.10 s, loudness 0.0877). `keepStart: true` preserves the already-
  // trimmed start; level 0.85 sits right beside `knee_first_hit` (0.90) without sitting louder than the hits.
  {
    ...shot('ninja_teleport', 'ninja_teleport.mp3', 'reward', KNEE_BEAT_LEVEL.blink, KNEE_BEAT_LOUD.blink, {
      critical: true, exempt: true, maxVoices: 2, perFrame: 1, priority: 10, pitchJitter: 0, near: 14, far: 110, send: 0.03,
    }),
    keepStart: true,
  },
];

/** The first game's keys and the string-built forms, so `impact_${surface}` style calls just work. */
const aliases: Record<string, string> = {
  shoot: 'smg_fire', shotgun: 'shotgun_fire', rocket: 'rocket_fire', reload: 'smg_reload',
  swordSwing: 'sword_swing', swordHit1: 'sword_hit1', swordHit2: 'sword_hit2', swordSlam: 'sword_slam',
  bloodthirstyShot: 'bloodthirsty_shot', berserkShot: 'berserk_shot', hellfireShot: 'hellfire_shot',
  rocketExplosion: 'rocket_explosion', hellfireBulletExplode: 'hellfirebullet_explode', hellfireRocketExplode: 'hellfirerocket_explode',
  enemyExplode: 'enemy_explode', bullet_hit3: 'bulltet_hit3', bulletHit: 'bullet_hit',
  bulletHit1: 'bullet_hit1', bulletHit2: 'bullet_hit2', bulletHit3: 'bulltet_hit3', bulletHit4: 'bullet_hit4',
  '30mmshell_flyby': '30mmShell_flyBy', bulletWhizz: 'bullet_whizz',
  enemyHit: 'enemy_hit', playerHit: 'enemy_hit', enemyGrunt: 'enemy_grunt', enemyDie: 'enemy_die', enemyDeathGrunt: 'enemy_deathgrunt',
  enemyHeadshot: 'enemy_headshot', enemyHeadshot2: 'enemy_headshot2', enemyHeadshot3: 'enemy_headshot3', enemyShoot: 'enemy_shoot',
  walkieTalkieFire: 'walkietalkie_fire', airstrikeActivate: 'airstrike_activate',
  perkBloodthirsty: 'perk_bloodthirsty', perkHellfire: 'perk_hellfire', perkAdrenaline: 'perk_adrenaline',
  perkBerserk1: 'perk_berserk1', perkBerserk2: 'perk_berserk2', perkBerserk3: 'perk_berserk3',
  perkSlowmo: 'perk_slowmo', perkAirstrike: 'perk_airstrike',
  perk_bloodthirst: 'perk_bloodthirsty', pickup: 'pickup_generic', footstep: 'player_footstep',
  // Every SurfaceKind can be underfoot. These three have no step of their own.
  footstep_armor: 'footstep_metal', footstep_energy: 'footstep_metal', footstep_lava: 'footstep_dirt',
  pickup_quad: 'powerup_quad', pickup_haste: 'powerup_haste', pickup_vampire: 'powerup_vampire',
  pickup_ricochet: 'powerup_ricochet', pickup_shock: 'powerup_shock', pickup_ghost: 'powerup_ghost',
  pickup_magnet: 'powerup_magnet', pickup_regen: 'powerup_regen', pickup_frostNova: 'powerup_frostNova',
  pickup_timeWarp: 'powerup_timeWarp',
  knife_hit: 'stealth_takedown',
  knee_land: 'knee_first_hit',
};

const action = actionSamples(recipes);
const actionFallbacks = new Set(action.map(d => d.fallback));
const sampleOverrideIds = new Set([...vehicleSamples, ...gunShots, ...groups].map(d => d.id));

export const CATALOG: ReadonlyMap<string, SoundDef> = new Map(
  [
    ...samples, ...action, ...gunfire, ...doorSamples, ...armourSamples, ...woundSamples, ...bodyGoreSamples, ...ragdollSamples, ...vehicleSamples, ...frameSounds, ...sumpSounds, ...destructionSamples, ...gunShots, ...kneeBeatSamples, ...burnSamples, ...packs, ...execSamples, ...katanaSamples, ...claymoreSamples, ...parkourSamples, ...groups, ...stacks, ...distances,
    ...recipes.filter(rec => !sampleOverrideIds.has(rec.id)).map(synth),
  ].map(def => [def.id, def]),
);

export const ALIASES: Readonly<Record<string, string>> = aliases;

export function lookup(id: string): SoundDef | undefined {
  return CATALOG.get(ALIASES[id] ?? id);
}

/** Render order, by what a run reaches first. Whatever matches none of these can wait for the rest. */
const RENDER_TIERS: readonly RegExp[] = [
  // Menu, the first fight, and moving around in it.
  /^(menu_cabin_loop$|ui_|proving_|hit_marker|wave_|footstep_|impact_|ricochet|casing_|weapon_|reload_|dash|double_jump|wall_kick|kick_|fist_|knee_|stomp_|exec_|slide_|wallrun_|slam_|mantle|hand_plant|boot_scuff|vault_over|gear_rustle|land_hard|jump_pad$|speed_wind|parkour_|amb_)/,
  // The first kills: gore, enemy voices, and what a player feels getting hurt or picking something up. `machine_clang` is
  // a drone or skitter being shot, and `metal_clang` its wreck.
  /^(limb_|bone_|gib_|torso_|blood_|head_pop|head_burst|head_thud|skull_fragments|body_|flesh_|ragdoll_|mech_ragdoll_|vox_(grunt|pain|death|husk|radio|hit)|enemy_|player_|heartbeat|low_health|armor_|heal_|pickup_|combo_|multikill|style_|grenade_|bullet_|machine_clang|metal_clang|stealth_|breaker_|camera_|shutter_|bunker_)/,
  // The first streaks, the first weapon cache, and player-driveable vehicles / ordnance.
  /^(perk_|powerup_|callin_|cache_|missile_|explosion_|vox_|revolver_|stake_|flame_|minigun_|cannon_|piledriver_|metalstorm_|mgl_|awl50_|railgun_|lance_|plasma_|sword_|lightning_|moto_|quad_|hover_|jet_|truck_|tank_|heli_|gunship_|veh_|bomb_)/,
];

/** Lower renders sooner. Every id's first variant comes before any id's spares in the same tier. */
export function renderRank(def: SoundDef, variant: number): number {
  let tier = RENDER_TIERS.findIndex(pattern => pattern.test(def.id));
  if (tier < 0) tier = RENDER_TIERS.length;
  return tier * 2 + (variant > 0 ? 1 : 0);
}

export function synthCount(): number {
  return [...CATALOG.values()].reduce((n, d) => n + (d.kind === 'synth' ? 1 : 0), 0);
}

/** `sump`: this page is a Sump map, whose creatures are in its opening fight. */
export function sampleDefs(sump = false): SoundDef[] {
  // Make the opening fight audible even if the boot wait expires on a slow connection.
  const first = /^(menu_select|player_|slide_ground|smg_|pistol_|rivet_|shotgun_|pump_|kick_|katana_|claymore_|sword_|enemy_|bullet_|bulltet_|blood_|armour_|headshot_|parkour_)/;
  const rank = (d: SoundDef) => first.test(d.id) || d.family === 'bulletImpact' ? 0
    : sump && d.id.startsWith('sump_') ? 0.5 : d.fallback ? 2 : 1;
  return [...CATALOG.values()].filter(d => d.kind === 'sample').sort((a, b) => rank(a) - rank(b));
}

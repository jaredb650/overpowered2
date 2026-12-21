/** Each warning gets a separate pool from incidental vocals, so a crowd of
 * injured enemies can't take the last slot away from an incoming attack. */
import type { SoundDef } from './catalog';
import { MIX } from './mix';

type Role = 'hunt' | 'reaction' | 'step' | 'tell' | 'action' | 'boss';
const profiles = {
  hunt:     { priority: 3, near: 7,  far: 38,  family: 'sumpCall', familyMax: 2 },
  reaction: { priority: 4, near: 6,  far: 40,  family: 'sumpCall', familyMax: 2 },
  step:     { priority: 3, near: 5,  far: 34,  family: 'sumpStep', familyMax: 3 },
  tell:     { priority: 7, near: 12, far: 88,  family: 'sumpTell', familyMax: 6 },
  action:   { priority: 5, near: 9,  far: 74,  family: 'sumpMove', familyMax: 4 },
  boss:     { priority: 7, near: 18, far: 116, family: 'misprint', familyMax: 4 },
};

function cue(name: string, role: Role, level: number, fallback: string): SoundDef {
  return {
    ...MIX.enemyFx, ...profiles[role], id: 'sump_' + name, kind: 'sample', loop: false,
    files: [1, 2, 3].map(i => `sump/${name}_${i}.mp3`), fallback,
    volume: level / 0.3, maxVoices: 2, pitchJitter: 0.025,
    send: role === 'hunt' ? 0.23 : role === 'tell' ? 0.08 : 0.14,
    duck: name === 'misprint_die' ? [0.48, 3] : undefined,
  };
}

export const sumpSounds: SoundDef[] = [
  ...['spitter', 'hound', 'butcher', 'bloater', 'clone', 'howler', 'lurker'].flatMap(kind => [
    cue(kind + '_hunt', 'hunt', 0.15, kind === 'clone' ? 'vox_radio' : 'vox_husk_growl'),
    cue(kind + '_sight', 'hunt', 0.185, kind === 'clone' ? 'vox_alert' : 'vox_husk_snarl'),
    cue(kind + '_hurt', 'reaction', 0.135, 'vox_pain'),
    cue(kind + '_die', 'reaction', 0.21, 'vox_death'),
  ]),
  cue('spitter_swipe', 'tell', 0.3, 'vox_stalker_hiss'),
  cue('spitter_fill', 'tell', 0.32, 'vox_stalker_hiss'),
  cue('spitter_spit', 'action', 0.26, 'gib_squelch'),
  cue('hound_maul', 'tell', 0.29, 'vox_husk_snarl'),
  cue('hound_leap', 'tell', 0.31, 'vox_husk_snarl'),
  cue('hound_push', 'action', 0.19, 'enemy_lunge'),
  cue('hound_bite', 'action', 0.21, 'enemy_swing'),
  cue('butcher_blade', 'action', 0.22, 'enemy_swing'),
  cue('butcher_step', 'step', 0.14, 'juggernaut_step'),
  cue('butcher_cleave', 'tell', 0.37, 'vox_brute_grunt'),
  cue('butcher_hook', 'tell', 0.33, 'enemy_lunge'),
  cue('butcher_drag', 'action', 0.24, 'enemy_lunge'),
  cue('bloater_step', 'step', 0.12, 'juggernaut_step'),
  cue('bloater_slam', 'tell', 0.36, 'vox_brute_grunt'),
  cue('bloater_thump', 'action', 0.28, 'enemy_swing'),
  cue('clone_lock', 'tell', 0.42, 'vox_alert'),
  cue('clone_dodge', 'action', 0.23, 'vox_radio'),
  cue('howler_claw', 'tell', 0.29, 'vox_stalker_hiss'),
  cue('howler_rake', 'action', 0.16, 'enemy_swing'),
  cue('howler_ward', 'action', 0.25, 'warden_shield_up'),
  cue('lurker_slash', 'tell', 0.29, 'vox_stalker_hiss'),
  cue('lurker_rake', 'action', 0.16, 'enemy_swing'),
  cue('lurker_drop', 'action', 0.19, 'leaper_pounce'),
  cue('lurker_cling', 'action', 0.21, 'leaper_cling'),
  cue('lurker_leap', 'tell', 0.31, 'vox_leaper_shriek'),
  cue('misprint_wake', 'boss', 0.34, 'vox_juggernaut_roar'),
  cue('misprint_sweep', 'boss', 0.32, 'enemy_swing'),
  cue('misprint_double', 'boss', 0.35, 'juggernaut_charge'),
  cue('misprint_grab', 'boss', 0.33, 'enemy_swing'),
  cue('misprint_sling', 'boss', 0.35, 'juggernaut_charge'),
  cue('misprint_fly', 'boss', 0.27, 'enemy_swing'),
  cue('misprint_flare', 'boss', 0.28, 'juggernaut_charge'),
  cue('misprint_feed', 'boss', 0.32, 'vox_juggernaut_roar'),
  cue('misprint_repair', 'boss', 0.29, 'gib_squelch'),
  cue('misprint_hurt', 'reaction', 0.21, 'vox_pain'),
  cue('misprint_die', 'boss', 0.39, 'vox_death'),
  cue('misprint_split', 'boss', 0.4, 'limb_sever'),
  cue('misprint_slam', 'boss', 0.35, 'juggernaut_slam'),
];

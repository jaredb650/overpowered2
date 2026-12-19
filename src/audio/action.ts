/** ElevenLabs movement and combat foley. Each entry inherits its original cue's
 * voice limits, spatial mix, ducking and time behaviour from the recipe. */
import type { SoundDef } from './catalog';
import { MIX } from './mix';
import type { Recipe } from './synth/recipe';

// The bank normalizes packs to 0.30. Single takes use their decoded 50 ms loudness.
function take(id: string, level: number, loud: number) {
  return { id, volume: level / loud, file: `action/${id}.${id.endsWith('_loop') ? 'wav' : 'mp3'}` };
}

function pack(id: string, level: number, count: number) {
  return { id, volume: level / 0.3, files: Array.from({ length: count }, (_, i) => `action/${id}_${i + 1}.mp3`) };
}

const cues = [
  // Fast fall and launch
  pack('slam_start', 0.132, 3),
  take('slam_fall_loop', 0.073, 0.2846),
  pack('slam_impact', 0.260, 3),
  take('slam_bounce', 0.125, 0.2747),
  pack('dash', 0.148, 3),
  take('double_jump', 0.113, 0.2781),
  take('jump_pad', 0.165, 0.2977),
  take('land_hard', 0.143, 0.2657),
  take('speed_wind_loop', 0.093, 0.2886),

  // Slides and wall runs
  take('slide_start', 0.102, 0.3280),
  take('slide_loop', 0.062, 0.2312),
  take('slide_stop', 0.084, 0.3528),
  take('slide_jump', 0.100, 0.3548),
  take('wallrun_start', 0.106, 0.2436),
  take('wallrun_loop', 0.069, 0.1241),
  take('wallrun_slip', 0.084, 0.2665),
  take('wall_kick', 0.115, 0.2805),

  // Body and surfaces
  take('mantle', 0.082, 0.2908),
  take('vault_over', 0.078, 0.3800),
  pack('gear_rustle', 0.048, 3),
  pack('hand_plant', 0.054, 3),
  pack('boot_scuff', 0.046, 3),
  pack('footstep_metal', 0.047, 4),
  pack('footstep_grate', 0.049, 4),
  pack('footstep_dirt', 0.042, 4),
  pack('footstep_glass', 0.041, 4),

  // Incoming fire
  pack('enemy_smg', 0.121, 3),
  pack('enemy_pistol', 0.125, 3),
  pack('enemy_shotgun', 0.170, 3),
  take('enemy_rocket_fire', 0.180, 0.2905),
  take('sniper_fire', 0.245, 0.2717),
  pack('ricochet', 0.092, 3),
  take('revolver_ricochet', 0.144, 0.2716),
  pack('bullet_flyby', 0.110, 3),

  // Hit feedback
  take('hit_marker', 0.065, 0.2307),
  take('hit_marker_head', 0.102, 0.2449),
  take('hit_marker_kill', 0.112, 0.2478),
  take('hit_marker_armor', 0.066, 0.1906),
  take('player_hurt', 0.150, 0.3156),
  take('player_hurt_heavy', 0.195, 0.2918),

  // Weapon handling
  take('weapon_draw', 0.110, 0.3421),
  take('weapon_draw_heavy', 0.130, 0.3614),
  take('weapon_holster', 0.085, 0.3575),
  take('weapon_dry', 0.120, 0.2498),
  take('fire_select', 0.092, 0.2610),
  take('reload_mag_out', 0.118, 0.2359),
  take('reload_mag_in', 0.125, 0.3241),
  take('reload_bolt', 0.130, 0.3301),
  take('reload_shell_in', 0.115, 0.2270),
  take('revolver_cock', 0.107, 0.2157),
  take('grenade_pin', 0.108, 0.2997),
  take('grenade_throw', 0.109, 0.3198),
];

export function actionSamples(recipes: readonly Recipe[]): SoundDef[] {
  const byId = new Map(recipes.map(recipe => [recipe.id, recipe]));
  return cues.map(cue => {
    const recipe = byId.get(cue.id)!;
    return {
      ...MIX[recipe.mix], ...recipe.over, ...cue, kind: 'sample', loop: recipe.loop,
      keepStart: true, fallback: cue.id + '_synth',
    };
  });
}

import type { WeaponId } from '../../../../core/gameplay';
import { FOURS_IDS, type Cue, type ExecScene } from '../scene';
import { falls, type Take } from './actor';
import { face, ribs } from './kicks';
import { stock, pistol } from './guns';
import { sword, claymore, furrow } from './blades';
import type { Clip } from './clip';

export const clips: Record<Take, Clip> = { face, ribs, stock, pistol, sword, claymore, furrow };

// The weapon pool wins over the two kicks when the player's equipment has a matching take.
const equipment: Partial<Record<Take, WeaponId[]>> = {
  stock: ['smg', 'gimlet', 'shear', 'harrow', 'bodkin', 'flail', 'shotgun', 'mattock', 'billhook', 'thresher', 'deuce',
    'awl', 'furrow', 'sabot', 'auger', 'piledriver', 'mgl', 'gaff', 'lance', 'tacker'],
  pistol: ['judge', 'ultramag', 'rivet', 'autoraffica', 'sprig', 'tacker'],
  sword: ['sword'], claymore: ['greatsword'], furrow: ['furrow'],
};

type Sound = [string, number, number, number?];
const foley: Record<Take, Sound[]> = {
  face: [['kick_swing', -.192, 1], ['kick_impact', 0, 1], ['armour_crunch', .007, .75], ['player_footstep', .395, .7]],
  ribs: [['kick_swing', -.211, 1, .88], ['ragdoll_slam_heavy', -.008, .85], ['kick_impact', 0, .9, .84], ['player_footstep', .403, .7]],
  stock: [['ragdoll_gear_rattle', -.34, .6], ['exec_spear_face_woosh', -.207, 1, 1.08], ['armour_crunch', 0, 1, .87], ['ragdoll_armor_thud', -.01, .84], ['gimlet_mag_in', .54, .45]],
  pistol: [['exec_spear_chop2_woosh', -.095, 1, 1.18], ['ragdoll_armor_thud', -.01, .9], ['kick_impact', 0, .9, 1.27], ['ragdoll_gear_rattle', .04, .75]],
  sword: [['katana_stab_air', -.15, .9], ['katana_stab_hit', -.045, 1], ['katana_hit_armor', 0, .72], ['katana_stab_rip', .414, .95]],
  furrow: [['furrow_bayonet_ready', -.41, 1], ['furrow_bayonet_stab', -.118, 1.2, .91], ['exec_knife_stab', 0, 1.4, .84],
    ['ragdoll_armor_thud', .074, .86], ['katana_stab_rip', .415, 1.06, .89]],
  claymore: [['claymore_guard_raise', -.485, .85], ['claymore_thrust', -.175, 1], ['claymore_hit_armor', 0, 1], ['claymore_flesh_hit', .01, .85], ['katana_stab_rip', .475, .95, .8], ['claymore_blood_slide', .61, .8]],
};

function scene(fours: Take, id: typeof FOURS_IDS[number]): ExecScene {
  const { impact, duration, exit, clear } = clips[fours];
  const blade = clear !== undefined;
  const head = !blade && fours !== 'ribs';
  const aim = head ? 'head' : 'core';
  const land = falls[fours][6];
  const sounds: Sound[] = [
    ['ragdoll_rustle', .043 - impact, .48], ['stomp_sub', 0, .95],
    ['body_fall_concrete', land - .01, .49], ['ragdoll_gear_rattle', land + .037, .65], ...foley[fours],
  ];
  if (head) sounds.push(['head_burst', .008, .8], ['ragdoll_armor_thud', .52, .45]);
  if (blade) sounds.push(['blood_spray_jet', .004, .75], ['blood_spray_short', clips[fours].clear! - impact, .85]);
  const cues: Cue[] = sounds.map(([sound, delay, volume, pitch]) =>
    ({ t: impact + delay, sound, at: delay < -.06 ? 'player' : aim, volume, pitch }));
  cues.push({ t: impact + .08, say: 'witness' });
  return {
    id, fours, bodies: ['fours'], weapons: equipment[fours], blade, smooth: true,
    allowed(f) {
      if (fours === 'furrow') return !!f.bayonet;
      if (fours === 'stock' && f.weapon === 'furrow') return !f.bayonet;
      return f.weapon !== 'tacker' || (fours !== 'stock' && fours !== 'pistol') || (fours === 'stock') === !!f.tackerStock;
    },
    length: duration, killAt: impact, drawAt: duration - .15, fov: 66,
    // Hold the paired collapse through the last wrist plant and, for blades, the pull-out.
    ragdollAt: impact + (blade ? (fours === 'claymore' ? .76 : .62) : .53),
    framing: { fours: { dist: Math.hypot(exit.x, exit.z), aim, drop: 0 } },
    left: [], right: [], props: [], victim: [], camera: [], cues: cues.sort((a, b) => a.t - b.t),
    kill: {
      at: aim, region: head ? 'head' : 'chest', type: blade ? 'slash' : 'melee', headBurst: head || undefined,
      dir: fours === 'ribs' ? [-1, 0, 0] : fours === 'face' ? [0, .2, -1] : [0, -1, 0],
      force: 3, over: 100,
    },
  };
}

export const foursScenes = [
  scene('face', FOURS_IDS[0]), scene('ribs', FOURS_IDS[1]), scene('stock', FOURS_IDS[2]),
  scene('pistol', FOURS_IDS[3]), scene('sword', FOURS_IDS[4]), scene('claymore', FOURS_IDS[5]), scene('furrow', FOURS_IDS[6]),
];

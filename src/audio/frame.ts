/** Heavy machinery foley. The offline mixes in tools/audio/frame_sounds.py
 * already include the metal, pressure and debris tails of each movement. */
import type { SoundDef } from './catalog';
import { MIX } from './mix';

// Single takes use their measured 50 ms loudness. SoundBank matches multi-take
// packs to 0.30 on decode. Keep random tuning small across both kinds.
function take(name: string, level: number, loud: number, impact = false): SoundDef {
  return {
    ...(impact ? MIX.blastSmall : MIX.machine), id: 'frame_' + name, kind: 'sample',
    file: 'frame/' + name + '.mp3', loop: false, keepStart: true, volume: level / loud,
    pitchJitter: 0.018, near: 11, far: impact ? 160 : 84, send: impact ? 0.18 : 0.08,
  };
}

function pack(name: string, count: number, level: number, fallback: string): SoundDef {
  return {
    ...MIX.machine, id: 'frame_' + name, kind: 'sample', loop: false, keepStart: true,
    files: Array.from({ length: count }, (_, i) => 'frame/' + name + '_' + (i + 1) + '.mp3'),
    fallback, volume: level / 0.3, pitchJitter: 0.023, near: 12, far: 110, priority: 6,
  };
}

/** Pilot feedback. Keep the attack transient at full speed through hit stop and out of the motor voice pool. */
function contact(name: string, level: number, loud: number, fallback: string): SoundDef {
  return {
    ...MIX.player, id: 'frame_' + name, kind: 'sample', file: 'frame/' + name + '.mp3',
    loop: false, keepStart: true, fallback, volume: level / loud, pitchJitter: 0.024,
    priority: 8, critical: true, exempt: true, maxVoices: 2, perFrame: 1, send: 0.12,
  };
}

function motor(name: string, level: number, loud: number): SoundDef {
  return {
    ...MIX.loop3d, id: 'frame_' + name + '_loop', kind: 'sample', loop: true,
    file: 'frame/' + name + '_loop.wav', volume: level / loud, near: 10, far: 115,
    pitchJitter: 0, send: 0.06,
  };
}

export const frameSounds: SoundDef[] = [
  contact('roundhouse', 0.38, 0.211, 'impact_concrete'),
  contact('knuckle', 0.30, 0.240, 'impact_concrete'),
  contact('breaker', 0.34, 0.217, 'impact_metal'),
  contact('shear', 0.32, 0.342, 'metal_clang'),
  take('boot', 0.137, 0.250),
  take('monitor', 0.088, 0.242),
  take('spool', 0.089, 0.224),
  take('link', 0.096, 0.488),
  take('eject', 0.15, 0.318),
  take('latch', 0.088, 0.258),
  take('lock', 0.103, 0.266),
  motor('core', 0.11, 0.198),
  motor('servo', 0.087, 0.305),
  pack('step', 5, 0.153, 'impact_concrete'),
  pack('land', 3, 0.198, 'concrete_crumble'),
  take('boost', 0.184, 0.189, true),
  motor('thrust', 0.112, 0.286),
  take('coast', 0.094, 0.278),
  take('dive', 0.139, 0.258),
  take('stomp', 0.232, 0.277, true),
  take('crush', 0.193, 0.284, true),
  pack('armor', 3, 0.165, 'impact_metal'),
  pack('punch', 3, 0.205, 'impact_concrete'),
  take('vent', 0.098, 0.345),
  motor('blade', 0.105, 0.246),
  take('ready', 0.122, 0.321),
  pack('blade', 3, 0.147, 'gear_rustle_synth'),
  pack('slice', 3, 0.213, 'impact_metal'),
  take('cleave', 0.186, 0.267, true),
  take('impale', 0.212, 0.273, true),
];

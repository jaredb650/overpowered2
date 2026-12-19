/**
 * The Outpost's machines. Every loop's rhythm is a whole number of beats per loop, so a firing cycle or a blade pulse wraps with no seam.
 * Engines are heard through `EngineSound`, which holds the loop beside the listener and sets its level itself, so distance lives there.
 */
import { perc, swell } from '../dsl';
import { blast, boom, clank, click, gunshot, laser, modal, MODES, snap, thump } from '../instruments';
import { r } from '../recipe';

const ENGINE = { mix: 'loop3d', loop: true, over: { volume: 0.5, maxVoices: 8, family: 'engine', familyMax: 10, near: 6, far: 120, send: 0.1 } } as const;

export const vehicles = [
  // A single continuous, phase-locked rasp. Short irregular pulses excite the
  // low chest note and two brighter bands, independent of the game frame rate.
  r('warthog_burst_loop_synth', { dur: 1, seam: 0.08, loop: true, mix: 'loop3d',
    over: { volume: 0.95, priority: 9, maxVoices: 2, near: 26, far: 400, send: 0.23 } }, s => {
    const train = new Float32Array(Math.ceil(s.sr * 1.08));
    for (let i = 0; i < 60; i++) {
      const at = Math.round(s.sr * (i / 54 + s.r(0, 0.00085)));
      const gain = s.r(0.72, 1) * (i % 3 ? 0.85 : 1);
      for (let j = 0; j < s.sr * 0.016 && at + j < train.length; j++) {
        const t = j / s.sr;
        train[at + j] = gain * Math.exp(-t * 246) * (0.45 + s.r(-1, 1));
      }
    }
    s.samples(train).bp(105, 1.6).drive(5).out(0.92);
    s.samples(train).bp(490, 1.1).drive(4).out(0.64);
    s.samples(train).bp(1880, 0.85).drive(2.8).out(0.42);
    s.osc('sawtooth', 54).lp(780).drive(1.6).out(0.22);
    s.noise('brown').lp(360).gain(1.4).am(s.lfo(54, 0.76)).out(0.54);
    s.noise('pink').bp(1450, 0.7).am(s.lfo(54, 0.82)).out(0.36);
  }),
  r('warthog_attack', { dur: 0.42, mix: 'blastSmall',
    over: { volume: 0.94, priority: 9, near: 30, far: 410, maxVoices: 3, airDelay: false, duck: undefined } }, s => {
    thump(s, 65, 0.23, 1, 3.1);
    s.noise('pink', 0.32).bp([[0, 2300], [0.09, 520], [0.3, 195]], 0.72).drive(3.2).env(perc(0.28, 1, 0.001)).out(0.86);
    s.osc('sawtooth', [[0, 39], [0.074, 54]], 0.24).lp(850).env(perc(0.2, 0.48, 0.004)).out();
  }),
  r('warthog_runout', { dur: 0.94, mix: 'machine', over: { volume: 0.78, priority: 8, near: 24, far: 330, send: 0.35 } }, s => {
    s.noise('pink', 0.87).bp([[0, 660], [0.5, 260]], 0.86).drive(2.1).env(perc(0.8, 1, 0.002)).out();
    s.osc('sawtooth', [[0, 54], [0.19, 41], [0.55, 16]], 0.55).lp(700).env(perc(0.48, 0.54, 0.002)).out();
    s.osc('sine', [[0, 1240], [0.58, 230]], 0.62).env(perc(0.54, 0.086, 0.01)).out();
    s.at(0.09, () => thump(s, 66, 0.46, 0.44, 1.8));
  }),
  r('veh_roll_loop', { dur: 1.2, loop: true, mix: 'loop3d', over: { volume: 0.62, priority: 5, maxVoices: 2 } }, s => {
    s.noise('brown').bp(116, 1.3).am(s.wander(6, 0.36)).drive(2.4).out(0.82);
    s.noise('pink').bp(530, 0.78).am(s.wander(15, 0.4)).out(0.65);
    s.grains(1.5, () => 55, 0.003).bp(970, 1.45).out(0.21);
  }),
  r('veh_airflow_loop', { dur: 1.5, loop: true, mix: 'loop3d', over: { volume: 0.68, priority: 5, maxVoices: 2 } }, s => {
    s.noise('brown').bp(127, 1.1).am(s.wander(3, 0.52)).drive(2).out(0.86);
    s.noise('pink').bp(780, 0.9).am(s.wander(7, 0.26)).out(0.84);
    s.noise('white').bp(2440, 4).am(s.wander(4, 0.4)).out(0.09);
  }),
  r('veh_landing', { dur: 0.52, n: 2, mix: 'machine', over: { volume: 0.86, priority: 7, near: 9, far: 95 } }, s => {
    thump(s, 67, 0.19, 0.95, 2.8);
    s.noise('brown', 0.38).lp(680).drive(3).env(perc(0.34, 0.84, 0.003)).out();
    s.at(0.038, () => clank(s, 390, 0.45, 0.08));
    s.at(0.146, () => thump(s, 92, 0.15, 0.43, 2));
  }),
  r('veh_brake', { dur: 0.48, n: 2, mix: 'machine', over: { volume: 0.64, priority: 6, near: 7, far: 58 } }, s => {
    s.noise('pink', 0.4).bp([[0, 2120], [0.38, 540]], 1.3).env(perc(0.38, 1, 0.012)).out();
    s.noise('white', 0.31).bp(3260, 2).env(perc(0.25, 0.36, 0.01)).out();
    s.at(0.02, () => clank(s, 280, 0.26, 0.075));
  }),
  r('veh_overrun', { dur: 0.44, n: 3, mix: 'machine', over: { volume: 0.69, priority: 6, near: 10, far: 95 } }, s => {
    for (const time of [0, s.r(0.055, 0.085), s.r(0.14, 0.21)]) s.at(time, () => {
      const gain = 1 - time * 3;
      thump(s, s.r(84, 117), 0.115, gain, 2.8);
      s.noise('pink', 0.11).bp(590, 0.9).drive(3).env(perc(0.095, gain, 0.002)).out(0.7);
    });
  }),
  r('veh_boost_release', { dur: 0.64, mix: 'machine', over: { volume: 0.74, priority: 6, near: 12, far: 120 } }, s => {
    s.noise('pink', 0.58).bp([[0, 2090], [0.12, 1300], [0.54, 320]], 1.4).am(s.lfo([[0, 22], [0.52, 7]], 0.69)).env(perc(0.54, 1, 0.008)).out();
    s.osc('triangle', [[0, 470], [0.45, 135]], 0.5).env(perc(0.44, 0.13, 0.005)).out();
  }),
  // Distant passes have a finite tail and occupy just one spatial voice.
  r('warthog_pass', { dur: 1.22, mix: 'blastSmall', over: { volume: 0.86, priority: 8, near: 36, far: 430,
    maxVoices: 3, send: 0.38, duck: undefined } }, s => {
    const rate = [[0, 59], [0.36, 53], [0.68, 48], [1.17, 31]] as const;
    const envelope = swell(0.012, 0.88, 0.36, 0.89);
    s.osc('sawtooth', rate, 0.94).lp(700).drive(2.2).env(envelope).out(0.46);
    s.noise('pink', 0.98).bp(885, 0.92).am(s.lfo(rate, 0.93)).drive(2.3).env(envelope).out(0.7);
    s.noise('brown', 1.18).lp(320).drive(2.2).env(swell(0.11, 1.18, 0.67, 0.86)).out();
    thump(s, 63, 0.32, 0.86, 2.4);
  }),
  r('jackal_engine_loop_synth', { ...ENGINE, dur: 1.5, seam: 0.18 }, s => {
    s.osc('sawtooth', 64).lp(490).am(s.lfo(16, 0.51)).drive(2.3).out(0.48);
    s.osc('triangle', 96).am(s.lfo(32, 0.35)).out(0.37);
    s.osc('sine', 48).am(s.wander(9, 0.23)).out(0.53);
    s.noise('brown').lp(355).am(s.lfo(32, 0.72)).drive(2.1).out(0.6);
    s.noise('pink').bp(870, 1.34).am(s.lfo(64, 0.67)).out(0.49);
  }),
  r('warthog_engine_loop_synth', { ...ENGINE, dur: 1.5, seam: 0.22,
    over: { ...ENGINE.over, volume: 0.65, priority: 7, far: 320 } }, s => {
    // Two slightly detuned fans, with a low shudder under the air noise.
    for (const hz of [314, 318]) {
      s.osc('sine', hz).am(s.wander(4, 0.12)).out(0.09);
      s.noise('pink').bp(hz * 2, 4.2).am(s.wander(8, 0.24)).out(0.36);
    }
    s.noise('brown').lp(355).am(s.lfo(13, 0.17)).drive(2.4).out(0.89);
    s.noise('pink').bp(1780, 1.6).am(s.wander(20, 0.15)).out(0.3);
  }),
  // A big diesel at a fast idle: a firing cycle you can count, a rattle on top of it, and a low note under it.
  r('truck_engine_loop', { ...ENGINE, dur: 1 }, s => {
    s.osc('sawtooth', 45).lp(360).am(s.lfo(15, 0.46)).drive(1.6).out(0.5);
    s.osc('sine', 30).am(s.lfo(15, 0.3)).out(0.4);
    s.noise('pink').bp(260, 1.3).am(s.lfo(30, 0.74)).out(0.6);
    s.noise('white').bp(2100, 2.2).am(s.lfo(15, 0.5, 'square')).out(0.05);
  }),
  // Tanks are all weight and a turbine's whistle over the top.
  r('tank_engine_loop', { ...ENGINE, dur: 1, over: { ...ENGINE.over, volume: 0.62, maxVoices: 6 } }, s => {
    s.osc('sawtooth', 28).lp(170).am(s.lfo(7, 0.3)).drive(1.8).out(0.8);
    s.osc('sine', 42).am(s.lfo(14, 0.24)).out(0.5);
    s.noise('brown').lp(240).gain(2).am(s.lfo(14, 0.4)).out(0.7);
    s.osc('sine', 1260).am(s.wander(1, 0.18)).out(0.035);
    s.noise('pink').bp(1500, 5).out(0.1);
  }),
  // Steel links on steel teeth. Regular, and never quite the same twice.
  r('tank_tracks_loop', { ...ENGINE, dur: 2, seam: 0.2, over: { ...ENGINE.over, volume: 0.5, maxVoices: 6 } }, s => {
    s.grains(2.2, () => 11, 0.006, () => s.r(0.4, 1)).bp(760, 2.4).drive(2).out(1);
    s.grains(2.2, () => 5.5, 0.012, () => s.r(0.5, 1)).bp(240, 1.6).out(1.1);
    s.noise('brown').lp(320).gain(1.6).out(0.5);
    s.noise('pink').bp(2600, 1.4).am(s.lfo(11, 0.5)).out(0.04);
  }),
  // Hydraulics and a geared ring: the sound of being looked at.
  r('tank_turret_loop', { dur: 1, mix: 'loop3d', loop: true, over: { volume: 0.5, maxVoices: 4, near: 10, far: 90 } }, s => {
    s.osc('sawtooth', 220).lp(1100).am(s.lfo(9, 0.16)).out(0.28);
    s.osc('square', 441).lp(900).out(0.1);
    s.noise('pink').bp(1600, 4).am(s.lfo(18, 0.5)).out(0.3);
    s.noise('brown').lp(140).gain(1.4).out(0.3);
  }),
  r('tank_turret_stop', { dur: 0.5, mix: 'machine', over: { volume: 0.5, near: 10, far: 90 } }, s => {
    clank(s, 320, 0.8, 0.14);
    thump(s, 70, 0.12, 0.7);
  }),
  // The gunner's on the mark. A rising servo and a hard stop, so a player who cannot see the laser still knows to move.
  r('tank_lay', { dur: 1, mix: 'enemyFx', over: { volume: 0.66, priority: 7, near: 18, far: 150, exempt: true }, expect: { trend: 1 } }, s => {
    s.osc('sawtooth', [[0, 300], [0.8, 900]], 0.85).lp(2800).env(swell(0.12, 0.7, 0.05, 0.34)).out();
    s.osc('square', [[0, 600], [0.8, 1800]], 0.85).lp(3600).env(swell(0.3, 0.5, 0.05, 0.1)).out();
    s.at(0.84, () => click(s, 2400, 1, 0.02));
  }),
  r('tank_cannon', { dur: 3.2, n: 2, mix: 'blast', over: { volume: 1, near: 22, far: 420, send: 0.5, maxVoices: 3, duck: [0.35, 0.6] }, expect: { attackMs: [0, 10], minSub: 0.1 } }, s => {
    gunshot(s, { crack: 1.3, crackHp: 1100, body: 520, bodyDecay: 0.2, sub: 1, subFreq: 46, subDecay: 0.5, drive: 4.5 });
    boom(s, 1.5, 0.8);
    s.noise('pink', 2.4).lp([[0, 2600], [2, 180]]).env(perc(1.1, 0.34, 0.01)).out();
  }),
  r('track_snap', { dur: 1.4, mix: 'blastSmall', over: { volume: 0.8, near: 12, far: 160, airDelay: false }, expect: { attackMs: [0, 10] } }, s => {
    clank(s, 620, 1, 0.16);
    thump(s, 90, 0.2, 0.9);
    for (let i = 0; i < 9; i++) s.at(0.05 + i * 0.09 + s.r(0, 0.03), () => clank(s, s.r(480, 1200), 0.4 - i * 0.03, 0.05));
  }),
  // Heavy machine gun: slower and lower than anything a man carries, so a mount is known by ear.
  r('mounted_gun', { dur: 0.42, n: 3, mix: 'enemyGun', over: { volume: 0.56, maxVoices: 4, near: 12, far: 190, send: 0.26, family: undefined }, expect: { attackMs: [0, 6] } }, s => {
    gunshot(s, { crack: 0.9, crackHp: 1800, body: 700, bodyDecay: 0.075, sub: 0.6, subFreq: 92, subDecay: 0.09, drive: 3.4 });
  }),
  r('gunship_gun', { dur: 0.36, n: 3, mix: 'enemyGun', over: { volume: 0.6, maxVoices: 5, near: 20, far: 320, send: 0.3, family: undefined, airDelay: true }, expect: { attackMs: [0, 6] } }, s => {
    gunshot(s, { crack: 1, crackHp: 1400, body: 480, bodyDecay: 0.06, sub: 0.7, subFreq: 74, subDecay: 0.08, drive: 4 });
  }),
  // Five heavy blades at eighteen slaps a second. The thump carries a long way, and the slap is what tells you which way it is turning.
  r('gunship_rotor_loop', { dur: 1, mix: 'loop3d', loop: true, over: { volume: 0.66, maxVoices: 3, near: 6, far: 120, send: 0.18 } }, s => {
    s.osc('sine', 36).am(s.lfo(18, 0.86)).drive(1.5).out(0.9);
    s.noise('brown').lp(320).gain(2).am(s.lfo(18, 0.9)).out(0.9);
    s.noise('pink').bp(520, 1.1).am(s.lfo(18, 0.92, 'sawtooth')).out(0.5);
    s.noise('white').hp(2600).am(s.lfo(18, 0.9, 'sawtooth')).out(0.03);
  }),
  // Inside the Packmule. One stereo voice under the music, with the open door on the left.
  // Two blades at 5.3 revolutions per second. Both the blade beat and gearbox harmonics wrap in ten seconds.
  r('menu_cabin_loop', { dur: 10, rate: 24000, mix: 'loop2d', loop: true, stereo: true, seam: 0.8,
    over: { volume: 0.7, send: 0, exempt: true, maxVoices: 1, pitchJitter: 0 } }, s => {
    const blades = s.lfo(10.6, 0.92);
    const slap = s.lfo(10.6, 0.95, 'sawtooth');
    // Low pressure pulses through the floor and a sharper slap through the open door.
    s.osc('sine', 53).am(blades).drive(1.35).out(0.33);
    s.noise('brown').bp(115, 1.2).am(blades).gain(2).out(0.95);
    s.noise('pink').bp(390, 1.1).am(slap).am(s.wander(1.2, 0.16)).out(1.15, -0.28);
    s.noise('pink').bp(1270, 1.2).am(slap).out(0.42, -0.42);
    // The transmission above the seats, and a loose fastener chattering in short bursts.
    s.osc('sawtooth', 159).lp(800).am(s.lfo(5.3, 0.15)).out(0.074, 0.24);
    s.noise('pink').bp(1820, 6).sweep(s.wander(0.35, 45)).out(0.44, 0.32);
    s.osc('sine', 1378).am(s.wander(0.75, 0.23)).out(0.012, 0.23);
    s.grains(s.dur + 0.8, () => 42, 0.004).bp(810, 4).am(s.lfo(0.7, 0.85)).am(blades).out(0.25, 0.56);
    // Gusts build and fall away independently of the engine.
    s.noise('pink').bp(480, 0.64).sweep(s.wander(0.5, 170)).am(s.wander(0.85, 0.54)).out(0.66, -0.72);
    s.noise('pink').bp(1040, 0.82).am(s.wander(0.55, 0.32)).out(0.3, 0.45);
  }),
  // The player's own helicopters. Two wide blades at eleven slaps a second: each slap is a shock off the tip, so it is low and hard-edged, and the tail rotor buzzes across it at seven to one.
  r('heli_rotor_loop', { dur: 1, mix: 'loop3d', loop: true, over: { volume: 0.72, maxVoices: 4, near: 6, far: 120, send: 0.16 } }, s => {
    s.osc('sine', 44).am(s.lfo(11, 0.9)).drive(1.6).out(0.6);
    s.noise('brown').lp(320).gain(2).am(s.lfo(11, 0.95)).out(0.55);
    // Laptop speakers stop near 150 Hz, and the slap has to survive them.
    s.noise('pink').bp(520, 1).am(s.lfo(11, 0.96, 'sawtooth')).out(1);
    s.noise('pink').bp(1500, 1.4).am(s.lfo(11, 0.94, 'sawtooth')).out(0.3);
    s.osc('sawtooth', 77).lp(600).am(s.lfo(11, 0.3)).out(0.16);
    s.noise('white').hp(3000).am(s.lfo(11, 0.9, 'sawtooth')).out(0.02);
  }),
  r('heli_turbine_loop', { dur: 1, mix: 'loop3d', loop: true, over: { volume: 0.4, maxVoices: 4, near: 6, far: 120 } }, s => {
    s.osc('sine', 3300).am(s.wander(2, 0.08)).out(0.07);
    s.osc('sine', 1650).out(0.04);
    s.noise('pink').bp(2200, 2.4).out(0.28);
    s.noise('brown').lp(180).gain(1.2).out(0.3);
  }),
  // Four turboprops seen from the ground: a blade note you can hum, two of them never quite in step, and a whine a long way above it.
  r('ac130_prop_loop', { dur: 2, mix: 'loop3d', loop: true, over: { volume: 0.6, maxVoices: 3, near: 6, far: 120, send: 0.12 } }, s => {
    s.osc('sawtooth', 68).lp(420).drive(1.3).out(0.5);
    s.osc('sawtooth', 70.5).lp(420).out(0.4);
    s.osc('sine', 136).am(s.lfo(2.5, 0.3)).out(0.24);
    s.noise('brown').lp(300).gain(1.6).am(s.lfo(4, 0.2)).out(0.6);
    s.noise('pink').bp(1100, 2).out(0.08);
    s.osc('sine', 2480).am(s.wander(1.5, 0.12)).out(0.03);
  }),
  // The sound every soldier learns first. It starts high and thin and falls the whole way, on a fin not quite true, and the last of it is the part you hear coming at you.
  r('mortar_whistle', { dur: 2.1, n: 3, mix: 'blastSmall', over: { volume: 0.62, near: 14, far: 220, airDelay: false, send: 0.24, duck: undefined, maxVoices: 5 }, expect: { trend: -1 } }, s => {
    const f = s.r(1650, 2150);
    const rise = [[0, 0.0001], [1.7, 0.5], [2, 0.8], [2.1, 0.0001]] as const;
    s.osc('sine', [[0, f], [2, f * 0.3]], 2.1).am(s.lfo(9, 0.1)).env(rise).out();
    s.osc('sine', [[0, f * 2.01], [2, f * 0.6]], 2.1).env([[0, 0.0001], [1.2, 0.08], [2, 0.14], [2.1, 0.0001]]).out();
    s.noise('pink', 2.1).bp([[0, f * 1.2], [2, 420]], 1.8).env([[0, 0.0001], [1.9, 0.9], [2.1, 0.0001]]).out();
  }),
  // A shell leaving a tube: a hollow knock and the breath behind it, heard from a long way off.
  r('mortar_tube', { dur: 0.9, n: 2, mix: 'blastSmall', over: { volume: 0.8, near: 20, far: 300, send: 0.4, duck: undefined, maxVoices: 3 }, expect: { attackMs: [0, 10] } }, s => {
    thump(s, 120, 0.18, 1, 2);
    clank(s, 500, 0.5, 0.1);
    s.noise('pink', 0.5).lp(900).env(perc(0.25, 0.6, 0.005)).out();
  }),
  // The mains going. A contactor drops out, and everything that was humming runs down.
  r('lights_out', { dur: 1.6, mix: 'enemyFx', over: { volume: 0.8, priority: 8, exempt: true }, expect: { trend: -1 } }, s => {
    clank(s, 240, 1, 0.2);
    thump(s, 58, 0.3, 0.9);
    s.osc('sawtooth', [[0, 120], [1.3, 30]], 1.5).lp(700).env(perc(0.9, 1.4, 0.01)).out();
    s.at(0.2, () => clank(s, 400, 0.4, 0.1));
  }),
  // The Bureau's prisoner drone (enemies/outpost/airlift.ts): four small props at a high buzz, never quite in step, a motor whine over
  // them and the air they push. Doppler is on in the airlift, so it bends as it dives past.
  r('liftdrone_rotor_loop', { dur: 2, mix: 'loop3d', loop: true, over: { volume: 0.6, maxVoices: 3, near: 8, far: 130, send: 0.14 } }, s => {
    s.osc('sawtooth', 118).lp(900).am(s.lfo(4, 0.18)).out(0.34);
    s.osc('sawtooth', 121.5).lp(900).out(0.28);
    s.osc('sawtooth', 236).lp(1400).am(s.lfo(2.5, 0.2)).out(0.14);
    s.osc('sine', 1880).am(s.wander(1.5, 0.15)).out(0.03);
    s.noise('pink').bp(700, 0.9).am(s.lfo(59, 0.35)).out(0.6);
    s.noise('brown').lp(260).gain(1.6).am(s.lfo(4, 0.2)).out(0.5);
  }),
  // The snatch: the line snapping taut with a man on the end of it, a whip crack, a twang and the jolt through the hook.
  r('liftdrone_snatch', { dur: 0.9, n: 2, mix: 'machine', over: { volume: 0.8, near: 6, far: 90, family: undefined }, expect: { attackMs: [0, 10] } }, s => {
    snap(s, 1, 0.02, 1, 2600);
    s.osc('sawtooth', [[0, 180], [0.5, 120]], 0.6).lp(1400).env(perc(0.45, 0.5, 0.002)).out();
    clank(s, 520, 0.7, 0.12);
    thump(s, 80, 0.18, 0.8);
  }),
  // Cuffs closing: a ratchet of three teeth and a bright ring off the steel. The hook latching plays it lower.
  r('cuff_click', { dur: 0.35, n: 2, mix: 'foley', over: { volume: 0.7, near: 3, far: 30 }, expect: { attackMs: [0, 8] } }, s => {
    for (let i = 0; i < 3; i++) s.at(i * 0.035, () => click(s, s.r(3200, 3800), 1 - i * 0.18, 0.008));
    // After the last tooth (0.07), not on it: stacked, the two outweighed the first tooth and moved the attack.
    s.at(0.08, () => modal(s, { f0: s.r(2400, 2700), modes: MODES.bar, decay: 0.08, level: 0.3, strike: 0.2 }));
  }),
  r('gunship_turbine_loop', { dur: 1, mix: 'loop3d', loop: true, over: { volume: 0.42, maxVoices: 3, near: 6, far: 120 } }, s => {
    s.osc('sine', 2100).am(s.wander(2, 0.1)).out(0.09);
    s.osc('sine', 3150).out(0.05);
    s.noise('pink').bp(1800, 3).out(0.34);
    s.noise('white').hp(5000).out(0.012);
  }),
  // Everything that was holding it up stops at once.
  r('gunship_stricken', { dur: 2.6, mix: 'enemyFx', over: { volume: 0.86, priority: 8, near: 40, far: 380, send: 0.4, exempt: true, airDelay: true }, expect: { trend: -1 } }, s => {
    laser(s, 2300, 240, 2.3, 0.5);
    clank(s, 300, 1, 0.3);
    s.noise('pink', 2.4).bp([[0, 1500], [2.2, 220]], 1.1).env(swell(0.05, 2.2, 0.1, 0.7)).out();
    for (let i = 0; i < 6; i++) s.at(0.4 + i * 0.28, () => s.osc('square', 900, 0.12).lp(2400).env(perc(0.1, 0.14)).out());
  }),
  // The driver's head on the wheel.
  r('vehicle_horn', { dur: 2.6, mix: 'enemyFx', over: { volume: 0.5, near: 14, far: 140, send: 0.34 } }, s => {
    s.osc('sawtooth', 415, 2.5).lp(2400).env(swell(0.04, 1.9, 0.55, 0.32)).out();
    s.osc('sawtooth', 523, 2.5).lp(2400).env(swell(0.04, 1.9, 0.55, 0.26)).out();
  }),
  r('vehicle_fuel_leak', { dur: 1.3, mix: 'enemyFx', over: { volume: 0.56, near: 10, far: 90 } }, s => {
    s.noise('white', 0.9).hp(2600).env(swell(0.05, 0.8, 0.2, 0.3)).out();
    s.at(0.1, () => s.noise('pink', 0.9).lp([[0, 240], [0.3, 1800], [0.8, 400]]).env(perc(0.5, 0.9, 0.02)).out());
    s.at(0.1, () => thump(s, 62, 0.3, 0.7));
  }),
  r('vehicle_explode', { dur: 4.6, n: 2, mix: 'blast', over: { volume: 1, near: 26, far: 480, send: 0.5, maxVoices: 3, duck: [0.45, 1.1] }, expect: { attackMs: [0, 12], minSub: 0.1 } }, s => {
    blast(s, { size: 1.5, crack: 1.25, crackle: 0.9, tail: 0.85 });
    boom(s, 2.2, 0.8);
    // What came up comes back down.
    for (let i = 0; i < 10; i++) s.at(s.r(0.7, 3.2), () => modal(s, { f0: s.r(240, 1100), modes: MODES.barrel, decay: s.r(0.06, 0.2), level: s.r(0.05, 0.16), strike: 0.4 }));
    s.at(0.4, () => snap(s, 12, 1.2, 0.2, 1700));
  }),
  r('wreck_land', { dur: 1.6, n: 2, mix: 'blastSmall', over: { volume: 0.86, near: 16, far: 220 }, expect: { attackMs: [0, 10], minSub: 0.08 } }, s => {
    thump(s, 46, 0.5, 1, 3);
    clank(s, 210, 1, 0.3);
    s.noise('white', 0.08).hp(1400).env(perc(0.03, 0.6)).drive(3).out();
    for (let i = 0; i < 5; i++) s.at(s.r(0.06, 0.9), () => clank(s, s.r(500, 1600), s.r(0.1, 0.3), 0.06));
  }),

  // Player-driveable vehicle engines & foley (src/vehicles/drive).
  // Snarly high-revving V-twin dirtbike / sportbike engine with crisp midrange harmonic bite.
  r('moto_engine_loop', { ...ENGINE, dur: 1, over: { ...ENGINE.over, volume: 0.72, priority: 7 } }, s => {
    s.osc('sawtooth', 72).lp(960).am(s.lfo(24, 0.52)).drive(2.6).out(0.58);
    s.osc('sawtooth', 144).lp(1650).am(s.lfo(24, 0.42)).drive(1.9).out(0.34);
    s.osc('triangle', 216).lp(2200).am(s.lfo(48, 0.35)).out(0.18);
    s.osc('sine', 48).am(s.lfo(24, 0.35)).out(0.36);
    s.noise('pink').bp(720, 1.5).am(s.lfo(48, 0.65)).out(0.44);
    s.noise('white').bp(2900, 2.2).am(s.lfo(24, 0.45, 'square')).out(0.05);
  }),
  // Throaty single-cylinder 4WD combat quad ATV thumper.
  r('quad_engine_loop', { ...ENGINE, dur: 1, over: { ...ENGINE.over, volume: 0.7, priority: 7 } }, s => {
    s.osc('sawtooth', 54).lp(680).am(s.lfo(18, 0.56)).drive(2.3).out(0.64);
    s.osc('sawtooth', 108).lp(1250).am(s.lfo(18, 0.45)).drive(1.7).out(0.32);
    s.osc('sine', 36).am(s.lfo(18, 0.4)).out(0.45);
    s.noise('pink').bp(440, 1.3).am(s.lfo(36, 0.7)).out(0.54);
    s.noise('white').bp(1950, 1.9).am(s.lfo(18, 0.45, 'square')).out(0.05);
  }),
  // Repulsor grav-coil hum & twin micro-turbine whine for the Viper Jet-Skiff.
  r('hover_engine_loop', { ...ENGINE, dur: 1, over: { ...ENGINE.over, volume: 0.72, priority: 7 } }, s => {
    s.osc('sine', 84).am(s.lfo(8, 0.22)).drive(1.5).out(0.52);
    s.osc('sawtooth', 168).lp(1150, 2.4).am(s.lfo(16, 0.28)).out(0.34);
    s.osc('sine', 336).am(s.wander(3, 0.16)).out(0.24);
    s.osc('sine', 1340).am(s.wander(4, 0.14)).out(0.11);
    s.noise('pink').bp(1280, 2.2).am(s.lfo(16, 0.2)).out(0.36);
    s.noise('brown').lp(220).gain(1.5).out(0.4);
  }),
  // Fighter / A-10 twin-turbofan jet exhaust roar.
  r('jet_engine_loop', { ...ENGINE, dur: 1, over: { ...ENGINE.over, volume: 0.78, priority: 7, maxVoices: 6, far: 300, send: 0.18 } }, s => {
    s.noise('brown').lp(360).gain(2.3).drive(1.6).out(0.76);
    s.noise('pink').bp(960, 0.9).am(s.wander(6, 0.18)).out(0.68);
    s.osc('sawtooth', 122).lp(540).drive(1.5).out(0.28);
    s.osc('sine', 1850).am(s.wander(2, 0.1)).out(0.08);
    s.noise('white').hp(4000).out(0.03);
  }),
  // Pure turbofan compressor spool whine tone that bends dramatically up/down with throttle, VTOL thrust & speed.
  r('jet_turbine_whine_loop', { ...ENGINE, dur: 1, over: { ...ENGINE.over, volume: 0.56, priority: 7, maxVoices: 6, far: 320, send: 0.14 } }, s => {
    s.osc('sine', 640).am(s.wander(2.5, 0.08)).out(0.48);
    s.osc('triangle', 960).lp(2800).am(s.wander(3, 0.1)).out(0.26);
    s.osc('sine', 1920).am(s.wander(4, 0.09)).out(0.16);
    s.noise('pink').bp(1600, 3.6).out(0.26);
  }),
  // Thunderous supersonic afterburner crackle layered over jet_engine_loop on Mach flight / Shift boost.
  r('jet_afterburner_loop', { ...ENGINE, dur: 1, over: { ...ENGINE.over, volume: 0.84, priority: 7, maxVoices: 4, far: 360, send: 0.24 } }, s => {
    s.noise('brown').lp(260).gain(2.7).drive(2.4).out(0.9);
    s.noise('pink').bp(740, 0.7).am(s.wander(14, 0.35)).drive(2.2).out(0.76);
    s.grains(1.2, () => 52, 0.004, () => s.r(0.4, 1)).bp(1850, 1.4).drive(2.5).out(0.38);
    s.osc('sine', 46).am(s.lfo(12, 0.25)).drive(1.8).out(0.52);
  }),
  // Tire squeal & desert gravel spray while powersliding / drifting.
  r('veh_drift_loop', { dur: 1, mix: 'loop3d', loop: true, over: { volume: 0.54, priority: 6, maxVoices: 4, near: 6, far: 95 } }, s => {
    s.noise('pink').bp(1350, 4.2).am(s.wander(9, 0.35)).drive(1.8).out(0.55);
    s.noise('white').bp(2600, 2.6).am(s.wander(14, 0.45)).out(0.22);
    s.noise('brown').lp(420).gain(1.5).out(0.45);
  }),
  // Nitro / turbine boost ignition punch.
  r('veh_boost_whoosh', { dur: 0.75, n: 2, mix: 'machine', over: { volume: 0.84, priority: 7, near: 12, far: 160, send: 0.18 }, expect: { attackMs: [0, 12] } }, s => {
    thump(s, 74, 0.22, 0.9, 2.4);
    s.noise('pink', 0.68).bp([[0, 320], [0.22, 1650], [0.68, 520]], 1.1).env(perc(0.58, 0.9, 0.01)).drive(2.2).out(0.85);
    s.osc('sawtooth', [[0, 120], [0.3, 420], [0.68, 180]], 0.65).lp(1800).env(perc(0.55, 0.45, 0.01)).out(0.45);
  }),
  // Heavy jet afterburner ignition boom + turbine surge when kicking into Mach / Shift burner.
  r('veh_afterburner_ignite', { dur: 0.95, n: 2, mix: 'blastSmall', over: { volume: 0.9, priority: 8, near: 20, far: 260, send: 0.26, duck: undefined }, expect: { attackMs: [0, 14] } }, s => {
    thump(s, 54, 0.3, 1.0, 3.0);
    s.noise('brown', 0.85).lp([[0, 180], [0.16, 1100], [0.85, 340]]).env(perc(0.7, 0.95, 0.008)).drive(2.6).out(0.9);
    s.noise('pink', 0.82).bp([[0, 480], [0.2, 2200], [0.8, 720]], 0.9).env(perc(0.68, 0.85, 0.01)).out(0.75);
    s.osc('sawtooth', [[0, 140], [0.25, 520], [0.82, 340]], 0.85).lp(2200).env(perc(0.7, 0.45, 0.01)).out(0.38);
  }),
  // Pneumatic thrust-vectoring nozzle swivel hiss + lock clunk on VTOL <-> Mach Jet toggle.
  r('veh_vtol_shift', { dur: 0.52, mix: 'machine', over: { volume: 0.8, priority: 7, near: 12, far: 120 }, expect: { attackMs: [0, 12] } }, s => {
    clank(s, 480, 0.78, 0.09);
    s.noise('pink', 0.44).bp([[0, 1900], [0.22, 920], [0.44, 1650]], 1.8).env(swell(0.03, 0.3, 0.1, 0.65)).out(0.7);
    s.osc('sawtooth', [[0, 260], [0.36, 520]], 0.4).lp(1500).env(swell(0.04, 0.28, 0.08, 0.32)).out();
    s.at(0.34, () => clank(s, 680, 0.85, 0.07));
  }),
  // Crisp sequential gearbox upshift bark & turbo wastegate flutter for wheeled/moto acceleration.
  r('veh_gear_shift', { dur: 0.24, n: 2, mix: 'machine', over: { volume: 0.58, priority: 6, near: 8, far: 75 }, expect: { attackMs: [0, 10] } }, s => {
    click(s, 1450, 0.65, 0.012);
    thump(s, 118, 0.08, 0.7, 2.2);
    s.at(0.035, () => {
      s.noise('pink', 0.16).bp([[0, 1600], [0.14, 640]], 2.1).env(perc(0.11, 0.55, 0.004)).out(0.6);
    });
  }),
  // IR Flare countermeasure salvo pops.
  r('veh_flare_pop', { dur: 0.95, n: 2, mix: 'machine', over: { volume: 0.82, near: 12, far: 220, send: 0.22 }, expect: { attackMs: [0, 8] } }, s => {
    for (let i = 0; i < 4; i++) {
      const jitter = s.r(0, 0.015);
      s.at(i === 0 ? 0 : i * 0.11 + jitter, () => {
        thump(s, s.r(120, 160), 0.08, 0.75, 2.4);
        s.noise('white', 0.18).bp([[0, 3400], [0.16, 1100]], 1.2).env(perc(0.14, 0.85, 0.002)).drive(2.4).out(0.65);
      });
    }
  }),
  // Heavy chassis crunching impact on high-speed wall or vehicle ramming.
  r('veh_crash_heavy', { dur: 1.1, n: 2, mix: 'blastSmall', over: { volume: 0.9, near: 14, far: 180, send: 0.24 }, expect: { attackMs: [0, 10], minSub: 0.06 } }, s => {
    thump(s, 52, 0.32, 1, 3.2);
    clank(s, 280, 1, 0.22);
    s.noise('white', 0.12).hp(1500).env(perc(0.06, 0.75)).drive(3.4).out(0.75);
    s.noise('brown', 0.55).lp(480).env(perc(0.45, 0.8, 0.004)).gain(1.8).out(0.65);
    for (let i = 0; i < 4; i++) s.at(0.05 + i * 0.07, () => clank(s, s.r(620, 1550), 0.34 - i * 0.05, 0.05));
  }),
  // Boarding hatch / door slam + starter motor ignition turn-over.
  r('veh_board', { dur: 0.65, mix: 'machine', over: { volume: 0.78, priority: 7, near: 8, far: 65 }, expect: { attackMs: [0, 10] } }, s => {
    thump(s, 84, 0.14, 0.85, 2.2);
    clank(s, 420, 0.8, 0.1);
    s.at(0.09, () => {
      s.osc('sawtooth', [[0, 68], [0.45, 165]], 0.48).lp(680).am(s.lfo(18, 0.45)).env(swell(0.04, 0.34, 0.08, 0.45)).drive(1.8).out();
      s.noise('pink', 0.42).bp(840, 1.5).env(swell(0.04, 0.28, 0.1, 0.28)).out();
    });
  }),
  // Crisp mechanical latch & servo click when switching vehicle seats.
  r('veh_seat_click', { dur: 0.24, mix: 'foley', over: { volume: 0.7, priority: 7, near: 6, far: 40 }, expect: { attackMs: [0, 8] } }, s => {
    s.accentAttack(1.15);
    click(s, 2200, 0.85, 0.008);
    s.at(0.04, () => clank(s, 960, 0.55, 0.045));
    s.at(0.09, () => click(s, 3100, 0.7, 0.007));
  }),
  // Heavy mechanical pylon shackle & ejector-rack "KA-CHUNK" when releasing an aerial bomb.
  r('bomb_release', { dur: 0.46, n: 2, mix: 'machine', over: { volume: 0.92, priority: 7, near: 14, far: 165, send: 0.16, maxVoices: 6 }, expect: { attackMs: [0, 10] } }, s => {
    s.accentAttack(1.9);
    // "KA-" — solenoid unlatch snap + sharp shackle hook release
    click(s, 2950, 0.95, 0.009);
    clank(s, 1240, 0.68, 0.045);
    // "-CHUNK" — forged-steel sway-brace slam + pneumatic ejector piston punch
    s.at(0.052, () => {
      thump(s, 78, 0.16, 1.0, 2.8);
      clank(s, 355, 1.0, 0.14);
      modal(s, { f0: 520, modes: MODES.bar, decay: 0.14, level: 0.42, strike: 0.85 });
      s.noise('pink', 0.13).bp(1420, 1.4).env(perc(0.085, 0.52, 0.003)).out(0.55);
    });
    // Brief damped pylon spring settle
    s.at(0.125, () => {
      click(s, 1880, 0.34, 0.011);
      clank(s, 790, 0.24, 0.045);
    });
  }),
  // Seamless 3D positional falling aerial bomb aerodynamic whistle (pitch swept downward in Projectiles.ts + Doppler).
  r('bomb_whistle_loop', { dur: 2, mix: 'loop3d', loop: true, over: { volume: 0.66, priority: 7, maxVoices: 6, near: 22, far: 320, send: 0.22 } }, s => {
    s.osc('sine', 960).am(s.lfo(7, 0.09)).out(0.42);
    s.osc('sine', 1924).am(s.lfo(11, 0.12)).out(0.09);
    s.noise('pink').bp(1160, 4.4).am(s.wander(3, 0.14)).out(0.52);
    s.noise('pink').bp(480, 1.4).out(0.28);
  }),
];

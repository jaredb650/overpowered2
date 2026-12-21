/** The Sump's environment is made entirely from filtered noise, vibrating surfaces and pressure pulses.
 * Stereo air and mono machinery run on different periods. Distinct events live outside both loops. */
import { perc, type Synth } from '../dsl';
import { modal, MODES } from '../instruments';
import { r } from '../recipe';

const air = { mix: 'ambience', stereo: true, loop: true, rate: 16000, seam: 1.9,
  over: { volume: 0.185, exempt: true } } as const;
const machine = { ...air, stereo: false, seam: 1.25,
  over: { volume: 0.145, priority: 3, critical: false, exempt: true } } as const;
const detail = { mix: 'foley', rate: 16000, n: 2, over: {
  family: 'pitDetail', familyMax: 2, priority: 2, near: 12, far: 55, send: 0.42,
  volume: 0.32, pitchJitter: 0.055, exempt: true,
} } as const;

// Turbulence excites different lengths of pipe on the two sides. Move the filter centres
// independently so neither a short repeating hiss nor a single held note dominates the space.
function draft(s: Synth, bottom: number, mid: number, top: number): void {
  s.noise('brown').bp(bottom, 1.1).hp(32).am(s.lfo(0.11, 0.16)).out(0.58);
  for (const side of [-1, 1]) {
    s.noise('pink').bp(mid * (1 + 0.09 * side), 2.6).sweep(s.wander(0.27, mid * 0.38))
      .am(s.wander(0.65, 0.48)).out(0.83, side * 0.62);
    s.noise('pink').bp(top, 1.2).sweep(s.lfo(side < 0 ? 0.14 : 0.19, top * 0.25))
      .am(s.wander(0.42, 0.68)).out(0.24, side * 0.81);
  }
}

function pressure(s: Synth, at: number, length: number, strength: number): void {
  s.at(at, () => {
    const env = [[0, 0], [length * 0.21, 0.62], [length * 0.54, 1], [length, 0]] as const;
    s.noise('brown', length).bp(75, 2.6).env(env).out(strength);
    s.noise('pink', length).bp([[0, 175], [length * 0.63, 390], [length, 210]], 3.5)
      .am(s.wander(6, 0.25)).env(env).out(strength * 0.58);
  });
}

export const sumpAir = [
  r('pit_wind', { ...air, dur: 12.7 }, s => {
    draft(s, 88, 340, 1640);
    s.noise('pink').bp(515, 19).sweep(s.wander(0.29, 112)).am(s.lfo(0.16, 0.87))
      .out(0.55, [[0, -0.8], [7, 0.73], [14, -0.6]]);
  }),
  r('pit_works', { ...air, dur: 11.1 }, s => {
    draft(s, 67, 175, 710);
    // Two unsynchronised distant drives bleed through the walls.
    for (const f of [48.7, 49.32]) s.wave([1, 0.38, 0.13, 0, 0.06], f)
      .detune(s.wander(0.7, 7)).am(s.wander(0.32, 0.32)).out(0.027, f < 49 ? -0.38 : 0.38);
  }),
  r('pit_depth', { ...air, dur: 13.3 }, s => {
    draft(s, 55, 119, 485);
    s.noise('brown').bp(92, 12).sweep(s.lfo(0.081, 9)).am(s.wander(0.36, 0.42)).out(0.71);
    s.noise('pink').bp(815, 26).sweep(s.wander(0.19, 48)).am(s.lfo(0.1, 0.98)).out(0.3, -0.38);
  }),
  r('pit_column', { ...air, dur: 14.6 }, s => {
    draft(s, 48, 151, 390);
    pressure(s, 1.98, 4.3, 1);
    pressure(s, 7.68, 2.1, 0.7);
    pressure(s, 10.27, 3.9, 0.81);
    s.noise('brown').bp(71, 5).am(s.lfo(1.16, 0.26)).out(0.55, 0.23);
  }),
  r('pit_carrier', { ...air, dur: 10.9 }, s => {
    // Almost voiced. No syllables, just clusters of narrow resonances going out of focus.
    draft(s, 75, 310, 1450);
    for (const f of [205, 306, 413, 612, 834, 1221]) {
      s.noise('pink').bp(f, 65).sweep(s.wander(0.41, f * 0.028))
        .am(s.lfo(s.r(0.08, 0.21), 0.91)).out(1.6, s.r(-0.7, 0.7));
    }
  }),

  r('pit_cable', { ...machine, dur: 7.9 }, s => {
    s.noise('brown').bp(136, 8).sweep(s.wander(0.62, 22)).out(0.83);
    s.noise('pink').bp(272, 25).sweep(s.wander(0.43, 32)).am(s.lfo(0.21, 0.71)).out(0.52);
    s.grains(9.2, () => 13, 0.014).bp(930, 5).am(s.wander(1.6, 0.8)).out(0.17);
  }),
  r('pit_conveyor', { ...machine, dur: 8.35 }, s => {
    s.noise('brown').bp(118, 2.3).am(s.lfo(2.17, 0.24)).out();
    s.noise('pink').bp(630, 3).am(s.lfo(4.34, 0.38)).out(0.42);
    // A damaged roller has a short scrape each turn.
    for (let i = 0; i < 8; i++) s.at(i * 1.39, () =>
      s.noise('pink', 0.53).bp(s.r(345, 380), 6).env(perc(0.46, 1.3, 0.065)).out());
  }),
  r('pit_fluid', { ...machine, dur: 8.8 }, s => {
    s.noise('brown').bp(128, 3).am(s.wander(1.6, 0.5)).out(0.7);
    for (const f of [240, 430, 950]) s.grains(10.1, () => 93, 0.021).bp(f, 5)
      .sweep(s.wander(4.5, f * 0.23)).am(s.wander(1.9, 0.58)).out(0.9);
    s.noise('pink').bp(1900, 1.3).am(s.wander(2.2, 0.48)).out(0.17);
  }),
  r('pit_draft', { ...machine, dur: 9.65 }, s => {
    s.noise('brown').bp(75, 1.3).am(s.wander(0.37, 0.58)).out();
    s.noise('pink').bp(361, 5).sweep(s.lfo(0.103, 128)).am(s.lfo(0.19, 0.62)).out(0.68);
    s.noise('pink').bp(1390, 1.3).am(s.wander(0.5, 0.67)).out(0.24);
  }),
  r('pit_furnace', { ...machine, dur: 7.35 }, s => {
    s.noise('brown').bp(110, 1).am(s.wander(3, 0.27)).out(1.2);
    s.noise('pink').bp(648, 1.9).sweep(s.wander(2.6, 157)).am(s.wander(4, 0.41)).out(0.88);
    s.grains(8.7, () => 23, 0.006).bp(2150, 1.1).out(0.34);
  }),
  r('pit_ballast', { ...machine, dur: 6.85 }, s => {
    s.wave([0.45, 1, 0.14, 0.29, 0.05, 0.095], 59.96).am(s.wander(5, 0.12)).out(0.045);
    s.noise('pink').bp(358, 4.3).am(s.lfo(60, 0.5)).out(0.85);
    s.grains(8.2, () => 57, 0.004).bp(2270, 2.4).am(s.wander(6.1, 0.88)).out(0.14);
  }),
  r('pit_pump', { ...machine, dur: 9.15 }, s => {
    s.noise('brown').bp(91, 1.7).out(0.53);
    for (const at of [0.14, 2.07, 4.11, 6.22, 8.06, 9.29]) {
      pressure(s, at, 0.84, 1.44);
      pressure(s, at + 0.7, 0.36, 0.68);
    }
  }),

  // Short, irregular gestures. The first two knocks are close, the last comes after a hesitation.
  r('pit_knocks', { ...detail, dur: 2.7 }, s => {
    const pitch = s.r(145, 177);
    for (const [at, level] of [[0, 0.78], [s.r(0.2, 0.29), 0.5], [s.r(0.97, 1.23), 0.92]] as const) {
      s.at(at, () => {
        modal(s, { f0: pitch, modes: MODES.barrel, level: level * 0.39, decay: 0.41, strike: 0.09 });
        s.noise('brown', 0.19).bp(175, 1.2).env(perc(0.19, 2.5, 0.003)).echo(0.14, 0.28).out(level);
        s.noise('pink', 0.07).bp(860, 1.3).env(perc(0.07, 1.8, 0.002)).out(level);
      });
    }
  }),
  r('pit_strain', { ...detail, dur: 4.1 }, s => {
    const f = s.r(89, 112);
    const bend = [[0, 0], [0.64, 0.74], [1.25, 0.35], [1.77, 1], [2.6, 0.41], [3.72, 0]] as const;
    for (const ratio of MODES.plate) {
      s.noise('brown', 3.8).bp(f * ratio, 24).sweep(s.wander(1.1, ratio * 5))
        .am(s.wander(11, 0.3)).env(bend).out();
    }
    s.grains(2.6, () => 27, 0.015).bp(580, 4).env(bend).out(0.47);
  }),
  r('pit_fall', { ...detail, dur: 3.8 }, s => {
    s.grains(2.4, t => 155 * Math.exp(-1.55 * t), 0.009).bp(834, 1.4).echo(0.18, 0.27).out(0.53);
    s.noise('brown', 2.3).bp(161, 1.8).env(perc(2.1, 0.93, 0.17)).out();
    s.at(2.09, () => s.noise('brown', 1.4).bp(74, 2).env(perc(1.3, 1.4, 0.03)).out());
  }),
  r('pit_seep', { ...detail, dur: 2.8 }, s => {
    for (const at of [0, s.r(0.35, 0.63), s.r(1.35, 1.7)]) s.at(at, () => {
      s.noise('pink', 0.2).bp(s.r(950, 1480), 1.2).env(perc(0.19, 0.72)).out();
      s.grains(0.21, () => 142, 0.006).bp(530, 3.2).env(perc(0.21, 1, 0.018)).out();
      s.noise('brown', 0.69).bp(269, 6).env(perc(0.67, 0.9)).echo(0.107, 0.33).out();
    });
  }),
  r('pit_rail', { ...detail, dur: 3.2 }, s => {
    const drag = [[0, 0], [0.36, 0.7], [0.7, 0.5], [1.19, 1], [1.43, 0]] as const;
    s.grains(1.5, () => 130, 0.018).bp(790, 3).env(drag).out();
    s.noise('pink', 1.5).bp(465, 21).sweep(s.wander(2, 39)).env(drag).out(1.35);
    s.at(1.47, () => modal(s, { f0: 176, decay: 1.47, level: 0.18, strike: 0.25 }));
    s.at(1.69, () => modal(s, { f0: 283, decay: 0.6, level: 0.06 }));
  }),
  r('pit_vent', { ...detail, dur: 3.5 }, s => {
    pressure(s, 0, 2.7, 1);
    s.noise('pink', 3.2).bp([[0, 2680], [0.4, 1600], [3, 451]], 1.1)
      .env(perc(3.2, 1.4, 0.037)).am(s.wander(8, 0.21)).out();
  }),
  r('pit_murmur', { ...detail, dur: 3.9 }, s => {
    // One shared air stream passes through three cavities and catches halfway through.
    const breath = s.noise('pink', 3.4).am(s.wander(10, 0.38))
      .env([[0, 0], [0.56, 0.59], [0.89, 0.1], [1.35, 0.96], [1.86, 0.7], [3.33, 0]]);
    for (const f of [319, 865, 1650]) {
      breath.fork().bp(f, 6).sweep(s.wander(0.53, f * 0.23)).echo(0.083, 0.38, 0.23).out(530 / f);
    }
  }),
  r('pit_buckle', { ...detail, dur: 3.7 }, s => {
    s.noise('brown', 3.6).bp(65, 1.6).env(perc(3.5, 1, 0.062)).out();
    s.at(0.079, () => modal(s, { f0: 71, decay: 2.9, level: 0.19, strike: 0.08 }));
    s.grains(1.71, t => 74 / (1 + t), 0.02).bp(370, 1.1).env(perc(1.72, 0.95, 0.09)).out();
  }),
];

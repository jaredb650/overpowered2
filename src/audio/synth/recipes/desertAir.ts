/** Surplus's air: wind with sand in it, cloth and tin moving in it, water where there is some, and a dead aircraft ticking in the sun.
 * All synthesis. Loops are heard only on the desert map (audio/desertAmbience.ts). */
import { perc, type Synth } from '../dsl';
import { modal, MODES } from '../instruments';
import { r } from '../recipe';

const air = { mix: 'ambience', stereo: true, loop: true, rate: 16000, seam: 1.8, over: { volume: 0.17, exempt: true } } as const;
const works = { ...air, stereo: false, seam: 1.2, over: { volume: 0.13, priority: 3, critical: false, exempt: true } } as const;
const detail = { mix: 'foley', rate: 16000, n: 2, over: {
  family: 'duneDetail', familyMax: 2, priority: 2, near: 12, far: 60, send: 0.3, volume: 0.3, pitchJitter: 0.06, exempt: true,
} } as const;

/** Wind across open ground: a low push, a wandering middle on each side, and the hiss of sand on top that comes and goes with it. */
function wind(s: Synth, low: number, mid: number, hiss: number, sand: number): void {
  s.noise('brown').bp(low, 1).hp(34).am(s.wander(0.21, 0.4)).out(0.62);
  for (const side of [-1, 1]) {
    s.noise('pink').bp(mid * (1 + 0.11 * side), 1.9).sweep(s.wander(0.23, mid * 0.42)).am(s.wander(0.37, 0.62)).out(0.72, side * 0.66);
    s.noise('pink').bp(hiss, 1.1).sweep(s.wander(0.3, hiss * 0.3)).am(s.wander(0.29, 0.82)).out(sand, side * 0.8);
  }
}

/** One slap of heavy cloth: the crack of the hem and the belly filling after it. */
function flap(s: Synth, at: number, weight: number): void {
  s.at(at, () => {
    s.noise('pink', 0.11).bp(s.r(900, 1500), 1.1).env(perc(0.1, 1.5, 0.004)).out(0.5 * weight);
    s.noise('brown', 0.34).bp(s.r(150, 230), 1.6).env(perc(0.32, 1.1, 0.03)).out(1.1 * weight);
  });
}

export const desertAir = [
  r('dune_open', { ...air, dur: 13.9 }, s => wind(s, 82, 390, 3600, 0.34)),
  r('dune_town', { ...air, dur: 12.3 }, s => {
    wind(s, 95, 310, 2500, 0.16);
    // It whistles thinly round the corners of things.
    s.noise('pink').bp(870, 24).sweep(s.wander(0.27, 150)).am(s.lfo(0.13, 0.92)).out(0.5, 0.4);
  }),
  r('dune_hollow', { ...air, dur: 14.3 }, s => {
    s.noise('brown').bp(58, 1.4).am(s.wander(0.18, 0.4)).out(0.8);
    for (const f of [128, 194, 293]) s.noise('pink').bp(f, 18).sweep(s.wander(0.21, f * 0.05)).am(s.lfo(s.r(0.06, 0.13), 0.85)).out(0.72, s.r(-0.6, 0.6));
  }),
  r('dune_hull', { ...air, dur: 11.7 }, s => {
    wind(s, 70, 205, 1250, 0.09);
    s.noise('brown').bp(112, 9).sweep(s.lfo(0.09, 11)).am(s.wander(0.4, 0.5)).out(0.6);
  }),

  r('dune_cloth', { ...works, dur: 9.7 }, s => {
    s.noise('brown').bp(170, 1.4).am(s.wander(1.4, 0.7)).out(0.4);
    let at = 0.2;
    while (at < 10.6) { flap(s, at, s.r(0.3, 0.85)); at += s.r(0.22, 0.95); }
  }),
  r('dune_windpump', { ...works, dur: 8.9 }, s => {
    // The rod's stroke: a dry squeal up, a knock at the top, a sigh down.
    for (let i = 0; i < 6; i++) s.at(i * 1.7 + 0.1, () => {
      s.noise('pink', 0.62).bp([[0, 540], [0.6, 790]], 30).env([[0, 0], [0.12, 0.8], [0.5, 0.5], [0.62, 0]]).out(1.5);
      s.at(0.66, () => modal(s, { f0: s.r(196, 208), modes: MODES.plate, decay: 0.3, level: 0.07, strike: 0.2 }));
      s.at(0.84, () => s.noise('brown', 0.7).bp(210, 2.2).env(perc(0.66, 1, 0.12)).out(0.8));
    });
  }),
  r('dune_drain', { ...works, dur: 9.1 }, s => {
    s.noise('brown').bp(140, 2.2).am(s.wander(1.2, 0.4)).out(0.5);
    for (const f of [310, 620, 1180]) s.grains(10.4, () => 58, 0.019).bp(f, 6).sweep(s.wander(4, f * 0.2)).am(s.wander(1.6, 0.6)).out(0.62);
  }),

  r('dune_gust', { ...detail, dur: 4.4 }, s => {
    const rise = [[0, 0], [1.5, 1], [2.3, 0.7], [4.3, 0]] as const;
    s.noise('pink', 4.4).bp([[0, 380], [1.6, 860], [4.3, 420]], 1.4).env(rise).out();
    s.noise('pink', 4.4).bp(4100, 1).env(rise).am(s.wander(5, 0.5)).out(0.5);
  }),
  r('dune_tin', { ...detail, dur: 2.2 }, s => {
    // A sheet that has come loose at one corner.
    for (const [at, level] of [[0, 0.8], [s.r(0.16, 0.24), 0.42], [s.r(0.7, 1), 0.6]] as const) s.at(at, () => {
      modal(s, { f0: s.r(118, 150), modes: MODES.plate, level: level * 0.24, decay: 0.42, strike: 0.3 });
      s.noise('pink', 0.12).bp(1700, 1.2).env(perc(0.11, 1.6, 0.002)).out(level * 0.5);
    });
  }),
  r('dune_creak', { ...detail, dur: 2.8 }, s => {
    const drag = [[0, 0], [0.4, 0.7], [0.9, 0.3], [1.5, 1], [2.5, 0]] as const;
    s.grains(2.5, t => 34 + 22 * t, 0.012).bp(s.r(420, 560), 7).env(drag).out(1.3);
    s.noise('brown', 2.6).bp(150, 6).env(drag).out(0.6);
  }),
  r('dune_chime', { ...detail, over: { ...detail.over, volume: 0.13 }, dur: 3.6 }, s => {
    // Shell and spoon on strings over a door.
    let at = 0;
    for (let i = 0; i < 7; i++) {
      const f = [1244, 1397, 1661, 1865, 2217][Math.floor(s.r(0, 4.99))]! * s.r(0.99, 1.01);
      s.at(at, () => s.wave([1, 0.1, 0.32, 0.05], f, 0.9).env(perc(0.85, 1.6, 0.002)).out(s.r(0.04, 0.11)));
      at += s.r(0.09, 0.5);
    }
  }),
  r('dune_sandfall', { ...detail, dur: 3.4 }, s => {
    s.grains(2.9, t => 260 * Math.exp(-0.9 * t), 0.005).bp(2600, 1).env(perc(3, 0.8, 0.2)).out(0.6);
    s.noise('brown', 1.4).bp(120, 1.6).env(perc(1.3, 1, 0.1)).out(0.5);
  }),
  r('dune_drip', { ...detail, dur: 2.9 }, s => {
    for (const at of [0, s.r(0.6, 1), s.r(1.5, 2)]) s.at(at, () => {
      const f = s.r(900, 1500);
      s.wave([1, 0.2], [[0, f], [0.05, f * 1.5]], 0.1).env(perc(0.09, 1.4, 0.002)).echo(0.19, 0.42).out(0.24);
    });
  }),
  r('dune_hullgroan', { ...detail, dur: 4.2 }, s => {
    const f = s.r(74, 92), bend = [[0, 0], [0.7, 0.8], [1.6, 0.4], [2.2, 1], [4, 0]] as const;
    for (const k of [1, 1.51, 2.3, 3.4]) s.noise('brown', 4).bp(f * k, 26).sweep(s.wander(0.9, k * 4)).env(bend).out();
    s.at(2.3, () => modal(s, { f0: f * 2.1, modes: MODES.plate, decay: 1.2, level: 0.09, strike: 0.12 }));
  }),
];

/**
 * Every move of the two swordsmen as keys (characters/animation/moveClip.ts), at human scale: x to his left, y up, z ahead,
 * from his own feet. `hilt` is the middle of his right hand's grip and `tip` the way the blade points; the edge finds the cut
 * for itself. Data only: what each move does to the player is `numbers.ts`, and the times here and there are the same names.
 *
 * The Retainer cuts from the hips with small feet: weight back, a slide of the front foot, the cut, the blade already on its
 * way to the next guard. The Incumbent throws the whole of himself behind a heavy bar of steel and has to get it back.
 */
import type { MoveClip, MoveKey, Spot } from '../../../../../characters/animation/moveClip';
import { postureShape, type PostureShape } from '../../../../../characters/animation/postures';
import type { SwordHold } from '../../../../../characters/animation/swordPose';
import type { BladeId } from '../../../../../characters/blade/ids';
import type { BladeLook } from '../../../../../characters/blade/kit';
import { SWORDS } from '../../../../../characters/blade/swords';
import { MOVES, type MoveName } from './numbers';

type V3 = readonly [number, number, number];

const plant = (x: number, z: number, pitch = 0): Spot => ({ p: [x, 0.07 + Math.max(0, pitch) * 0.05, z], plant: true, pitch });
const step = (x: number, y: number, z: number, pitch = 0): Spot => ({ p: [x, y, z], pitch });
const arm = (x: number, y: number, z: number): Spot => ({ p: [x, y, z], s: 'chest' });
const at = (x: number, y: number, z: number): Spot => ({ p: [x, y, z], s: 'root' });

type Pose = Omit<MoveKey, 't' | 'rot' | 'spine' | 'fl' | 'fr' | 'hips'> & Partial<Pick<MoveKey, 'rot' | 'spine' | 'fl' | 'fr' | 'hips'>>;

/** A key with everything unsaid taken from `base`. */
const keys = (base: MoveKey) => (t: number, p: Pose = {}): MoveKey => ({ ...base, stop: undefined, ...p, t });

// ---------------------------------------------------------------------------------------------------------------------------
// The Retainer
// ---------------------------------------------------------------------------------------------------------------------------

/** Middle guard: right foot leading, hips low, the point at the player's throat. */
const CHUDAN: MoveKey = {
  t: 0, hips: [0, 0.84, 0], rot: [0.02, -0.22, 0], spine: [0.1, 0.12, 0], fl: plant(0.13, -0.24, 0.35), fr: plant(-0.09, 0.24),
  hilt: [-0.03, 1.0, 0.39], tip: [0.03, 0.42, 0.9], look: 1, off: 1,
};
const R = keys(CHUDAN);
/** The guard laid over his ordinary walk: only his trunk and arms are the clip's. */
const upper = (k: MoveKey): MoveKey => ({ ...k, legs: 0, body: 0 });
const breathing = (name: string, k: MoveKey, seconds: number, swing: number): MoveClip => ({
  name, loop: true, fadeIn: 0.12, fadeOut: 0.2,
  keys: [
    upper({ ...k, t: 0 }),
    upper({ ...k, t: seconds * 0.5, hilt: [k.hilt![0] + swing * 0.4, k.hilt![1] - 0.014, k.hilt![2] + 0.006], tip: [k.tip![0] + swing, k.tip![1] - 0.03, k.tip![2]], spine: [k.spine[0] + 0.025, k.spine[1], k.spine[2]] }),
    upper({ ...k, t: seconds }),
  ],
});

/** High at the right shoulder, edge forward: he means it. */
const HASSO = R(0, { hips: [0, 0.83, 0], rot: [0, -0.5, 0], spine: [0.06, -0.1, 0], hilt: [-0.22, 1.33, 0.14], tip: [-0.12, 0.96, -0.24], edge: [0.1, 0.2, 0.97] });
/** The blade behind his hip where its length cannot be judged. */
const WAKI = R(0, { hips: [0, 0.8, 0.02], rot: [0.04, -0.75, 0], spine: [0.22, -0.2, 0], hilt: [-0.27, 0.94, -0.02], tip: [-0.2, -0.36, -0.91] });

const KESA_WIND = { hips: [-0.03, 0.82, -0.07] as V3, rot: [-0.02, -0.55, 0.03] as V3, spine: [-0.02, -0.42, 0.02] as V3, hilt: [-0.24, 1.47, -0.02] as V3, tip: [-0.28, 0.74, -0.61] as V3 };
const LOW_LEFT = { hips: [0.03, 0.75, 0.12] as V3, rot: [0.1, 0.42, 0] as V3, spine: [0.34, 0.42, 0.04] as V3, hilt: [0.27, 0.83, 0.22] as V3, tip: [0.8, -0.5, 0.33] as V3 };
const lead = plant(-0.1, 0.46), trail = plant(0.13, -0.3, 0.6);

const RETAINER: Record<string, MoveClip> = {
  chudan: breathing('chudan', CHUDAN, 2.6, 0.035),
  hasso: breathing('hasso', HASSO, 2.4, 0.03),
  waki: breathing('waki', WAKI, 2.2, 0.03),

  // Right shoulder to left hip.
  kesa: {
    name: 'kesa', fadeIn: 0.05, fadeOut: 0.25,
    keys: [
      R(0),
      R(0.24, { ...KESA_WIND, fr: step(-0.1, 0.1, 0.18) }),
      R(0.4, { ...KESA_WIND, stop: true, hips: [-0.03, 0.8, -0.09], hilt: [-0.25, 1.5, -0.05], tip: [-0.3, 0.68, -0.67], fr: step(-0.1, 0.13, 0.22, -0.2) }),
      R(0.46, { hips: [0, 0.79, 0.04], rot: [0.05, -0.05, 0], spine: [0.12, 0.02, 0], hilt: [-0.12, 1.36, 0.36], tip: [-0.1, 0.86, 0.5], fr: step(-0.1, 0.09, 0.42) }),
      R(0.5, { hips: [0.01, 0.77, 0.1], rot: [0.08, 0.22, 0], spine: [0.24, 0.26, 0.02], hilt: [0.03, 1.08, 0.5], tip: [0.22, 0.18, 0.96], fr: lead }),
      R(0.55, { ...LOW_LEFT, hilt: [0.2, 0.88, 0.36], tip: [0.66, -0.36, 0.66], fr: lead, fl: trail }),
      R(0.64, { ...LOW_LEFT, stop: true, fr: lead, fl: trail }),
      R(0.8, { ...LOW_LEFT, hips: [0.02, 0.77, 0.1], hilt: [0.24, 0.86, 0.26], tip: [0.7, -0.34, 0.5], fr: lead, fl: step(0.13, 0.09, -0.22) }),
      R(1.0),
    ],
  },
  // Back up the same line, from the left hip to the right shoulder.
  gyaku: {
    name: 'gyaku', fadeIn: 0.04, fadeOut: 0.25,
    keys: [
      R(0, { ...LOW_LEFT, fr: lead, fl: trail }),
      R(0.2, { ...LOW_LEFT, stop: true, hips: [0.05, 0.71, 0.04], rot: [0.12, 0.62, 0], spine: [0.42, 0.5, 0.05], hilt: [0.31, 0.8, 0.12], tip: [0.72, -0.62, -0.1], fr: lead, fl: trail }),
      R(0.31, { ...LOW_LEFT, stop: true, hips: [0.05, 0.71, 0.04], rot: [0.12, 0.62, 0], spine: [0.42, 0.5, 0.05], hilt: [0.31, 0.8, 0.12], tip: [0.72, -0.62, -0.1], fr: lead, fl: trail }),
      R(0.38, { hips: [0.02, 0.76, 0.12], rot: [0.04, 0.1, 0], spine: [0.2, 0.15, 0], hilt: [0.14, 0.94, 0.46], tip: [0.42, -0.26, 0.87], fr: lead, fl: trail }),
      R(0.42, { hips: [0, 0.8, 0.14], rot: [0, -0.15, 0], spine: [0.08, -0.08, 0], hilt: [-0.04, 1.16, 0.5], tip: [0.02, 0.4, 0.92], fr: lead, fl: trail }),
      R(0.47, { hips: [-0.01, 0.83, 0.12], rot: [-0.04, -0.42, 0], spine: [-0.04, -0.3, -0.03], hilt: [-0.2, 1.42, 0.3], tip: [-0.44, 0.88, 0.16], fr: lead, fl: trail }),
      R(0.56, { stop: true, hips: [-0.02, 0.83, 0.1], rot: [-0.04, -0.55, 0], spine: [-0.06, -0.42, -0.04], hilt: [-0.27, 1.46, 0.12], tip: [-0.5, 0.8, -0.34], fr: lead, fl: step(0.13, 0.08, -0.2) }),
      R(0.89),
    ],
  },
  // Flat across the waist, right to left, the back foot swinging through.
  yoko: {
    name: 'yoko', fadeIn: 0.04, fadeOut: 0.25,
    keys: [
      R(0, { hilt: [-0.22, 1.3, 0.14], tip: [-0.5, 0.7, -0.3], rot: [0, -0.5, 0], spine: [0, -0.3, 0], fr: lead }),
      R(0.24, { stop: true, hips: [-0.05, 0.74, -0.02], rot: [0.03, -0.95, 0], spine: [0.1, -0.7, 0], hilt: [-0.36, 1.12, -0.04], tip: [-0.52, 0.1, -0.85], fr: plant(-0.12, 0.3), fl: plant(0.14, -0.26, 0.3) }),
      R(0.31, { stop: true, hips: [-0.05, 0.74, -0.02], rot: [0.03, -0.95, 0], spine: [0.1, -0.7, 0], hilt: [-0.36, 1.12, -0.04], tip: [-0.52, 0.1, -0.85], fr: plant(-0.12, 0.3), fl: plant(0.14, -0.26, 0.3) }),
      R(0.38, { hips: [0, 0.73, 0.08], rot: [0.05, -0.2, 0], spine: [0.14, -0.2, 0], hilt: [-0.22, 1.06, 0.4], tip: [-0.72, 0.05, 0.69], fr: plant(-0.12, 0.3), fl: plant(0.14, -0.26, 0.5) }),
      R(0.42, { hips: [0.02, 0.73, 0.12], rot: [0.06, 0.25, 0], spine: [0.16, 0.24, 0], hilt: [0.03, 1.03, 0.52], tip: [0.1, 0.0, 0.99], fr: plant(-0.12, 0.3), fl: step(0.12, 0.09, 0.05) }),
      R(0.47, { hips: [0.04, 0.74, 0.12], rot: [0.06, 0.7, 0], spine: [0.14, 0.6, 0], hilt: [0.28, 1.04, 0.36], tip: [0.92, 0.06, 0.36], fr: plant(-0.12, 0.3, 0.2), fl: step(0.16, 0.09, 0.3) }),
      R(0.57, { stop: true, hips: [0.04, 0.76, 0.1], rot: [0.05, 0.98, 0], spine: [0.12, 0.72, 0], hilt: [0.34, 1.08, 0.12], tip: [0.8, 0.12, -0.6], fr: plant(-0.12, 0.3, 0.5), fl: plant(0.17, 0.42) }),
      R(0.79, { hips: [0.01, 0.82, 0.04], rot: [0, 0.2, 0], spine: [0.08, 0.2, 0], hilt: [0.12, 1.05, 0.36], tip: [0.4, 0.4, 0.8], fr: step(-0.1, 0.1, 0.3), fl: step(0.14, 0.09, 0.0) }),
      R(0.99),
    ],
  },
  // From over his head, straight down: the one that goes through a guard.
  jodan: {
    name: 'jodan', fadeIn: 0.05, fadeOut: 0.25,
    keys: [
      R(0),
      R(0.3, { hips: [0, 0.88, -0.05], rot: [-0.05, -0.12, 0], spine: [-0.18, -0.06, 0], head: [0.1, 0, 0], hilt: [-0.03, 1.72, 0.06], tip: [0.02, 0.62, -0.78], fr: step(-0.09, 0.14, 0.24, -0.1) }),
      R(0.6, { stop: true, hips: [0, 0.9, -0.1], rot: [-0.08, -0.12, 0], spine: [-0.26, -0.06, 0], head: [0.16, 0, 0], hilt: [-0.03, 1.77, 0.0], tip: [0.02, 0.4, -0.92], fr: step(-0.09, 0.26, 0.3, -0.25) }),
      R(0.67, { hips: [0, 0.84, 0.08], rot: [0.04, -0.04, 0], spine: [0.06, 0, 0], hilt: [-0.02, 1.62, 0.36], tip: [0, 0.93, 0.36], fr: step(-0.09, 0.12, 0.5) }),
      R(0.72, { hips: [0, 0.74, 0.18], rot: [0.12, 0, 0], spine: [0.36, 0.02, 0], hilt: [0, 1.12, 0.56], tip: [0, 0.1, 0.99], fr: plant(-0.09, 0.56), fl: trail }),
      R(0.77, { hips: [0, 0.68, 0.2], rot: [0.16, 0, 0], spine: [0.5, 0.02, 0], hilt: [0.01, 0.76, 0.5], tip: [0, -0.6, 0.8], fr: plant(-0.09, 0.56), fl: trail }),
      R(0.96, { stop: true, hips: [0, 0.68, 0.18], rot: [0.16, 0, 0], spine: [0.5, 0.02, 0], hilt: [0.01, 0.75, 0.48], tip: [0, -0.62, 0.78], fr: plant(-0.09, 0.56), fl: trail }),
      R(1.2, { hips: [0, 0.8, 0.1], hilt: [-0.02, 0.94, 0.42], tip: [0.02, 0.1, 0.99], fr: plant(-0.09, 0.5), fl: step(0.13, 0.1, -0.16) }),
      R(1.38),
    ],
  },
  // A straight thrust off the back foot.
  tsuki: {
    name: 'tsuki', fadeIn: 0.05, fadeOut: 0.25,
    keys: [
      R(0),
      R(0.22, { hips: [-0.02, 0.76, -0.12], rot: [0.02, -0.6, 0], spine: [0.1, -0.3, 0], hilt: [-0.27, 1.12, 0.02], tip: [0.1, 0.12, 0.98], fr: step(-0.1, 0.09, 0.16) }),
      R(0.42, { stop: true, hips: [-0.03, 0.72, -0.17], rot: [0.02, -0.72, 0], spine: [0.12, -0.36, 0], hilt: [-0.3, 1.12, -0.08], tip: [0.13, 0.1, 0.98], fr: step(-0.1, 0.11, 0.18, -0.15) }),
      R(0.51, { hips: [0, 0.7, 0.26], rot: [0.14, 0.14, 0], spine: [0.28, 0.3, 0], hilt: [0.0, 1.2, 0.72], tip: [0.0, 0.1, 0.99], fr: plant(-0.09, 0.64), fl: plant(0.13, -0.34, 0.8) }),
      R(0.62, { stop: true, hips: [0, 0.7, 0.28], rot: [0.14, 0.14, 0], spine: [0.28, 0.3, 0], hilt: [0.0, 1.2, 0.74], tip: [0.0, 0.1, 0.99], fr: plant(-0.09, 0.64), fl: plant(0.13, -0.34, 0.8) }),
      R(0.76, { hips: [0, 0.78, 0.1], rot: [0.04, -0.3, 0], spine: [0.14, -0.1, 0], hilt: [-0.12, 1.08, 0.3], tip: [0.04, 0.26, 0.96], fr: plant(-0.09, 0.5), fl: step(0.13, 0.09, -0.24) }),
      R(0.94),
    ],
  },
  // The sheathed draw: down over the scabbard, still, then gone.
  iaiSet: {
    name: 'iaiSet', fadeIn: 0.05, fadeOut: 0.2,
    keys: [
      R(0),
      // The point finds the mouth of the scabbard and the blade goes home.
      R(0.2, { hips: [0, 0.78, 0], rot: [0.04, -0.1, 0], spine: [0.12, 0.35, 0], hilt: [0.1, 1.08, 0.46], tip: [0.62, 0.28, -0.72], off: 0, hl: at(0.24, 0.98, 0.2) }),
      R(0.4, { hips: [0, 0.68, -0.04], rot: [0.14, 0.1, 0], spine: [0.32, 0.5, 0], hilt: [0.17, 0.95, 0.27], tip: [0.24, -0.22, -0.94], off: 0, hl: at(0.24, 0.95, 0.12), fr: step(-0.12, 0.09, 0.42) }),
      R(0.52, { stop: true, hips: [0.02, 0.6, -0.06], rot: [0.2, 0.2, 0], spine: [0.42, 0.56, 0], head: [-0.2, 0, 0], hilt: [0.19, 0.86, 0.2], tip: [0.22, -0.24, -0.95], off: 0, hl: at(0.24, 0.87, 0.08), fr: plant(-0.13, 0.46), fl: plant(0.15, -0.38, 0.8) }),
      R(4, { stop: true, hips: [0.02, 0.57, -0.07], rot: [0.2, 0.22, 0], spine: [0.45, 0.58, 0], head: [-0.24, 0, 0], hilt: [0.19, 0.83, 0.19], tip: [0.22, -0.24, -0.95], off: 0, hl: at(0.24, 0.84, 0.07), fr: plant(-0.13, 0.46), fl: plant(0.15, -0.38, 0.8) }),
    ],
  },
  iai: {
    name: 'iai', fadeIn: 0.02, fadeOut: 0.3,
    keys: [
      R(0, { hips: [0.02, 0.57, -0.06], rot: [0.2, 0.2, 0], spine: [0.42, 0.56, 0], hilt: [0.19, 0.84, 0.2], tip: [0.22, -0.24, -0.95], off: 0, hl: at(0.24, 0.85, 0.08), fr: plant(-0.13, 0.46), fl: plant(0.15, -0.38, 0.8) }),
      R(0.05, { hips: [0, 0.6, 0.2], rot: [0.24, 0, 0], spine: [0.3, 0.2, 0], hilt: [0.06, 1.0, 0.56], tip: [0.86, -0.1, -0.2], off: 0, hl: at(0.28, 0.86, -0.06), fr: step(-0.12, 0.1, 0.5), fl: step(0.14, 0.14, -0.5, 1) }),
      R(0.09, { hips: [0, 0.62, 0.24], rot: [0.2, -0.2, 0], spine: [0.2, -0.2, 0], hilt: [-0.12, 1.12, 0.66], tip: [0.45, 0.12, 0.88], off: 0, hl: at(0.3, 0.86, -0.16), fr: step(-0.12, 0.09, 0.6), fl: step(0.14, 0.2, -0.6, 1.2) }),
      R(0.14, { hips: [0, 0.62, 0.22], rot: [0.14, -0.6, 0], spine: [0.12, -0.5, -0.05], hilt: [-0.46, 1.2, 0.42], tip: [-0.7, 0.22, 0.66], off: 0, hl: at(0.34, 0.9, -0.22), fr: step(-0.12, 0.08, 0.62), fl: step(0.14, 0.2, -0.6, 1.2) }),
      R(0.2, { hips: [0, 0.6, 0.18], rot: [0.12, -0.85, 0], spine: [0.1, -0.6, -0.08], hilt: [-0.58, 1.22, 0.1], tip: [-0.86, 0.2, -0.46], off: 0, hl: at(0.36, 0.92, -0.2), fr: plant(-0.12, 0.6), fl: plant(0.16, -0.62, 1) }),
      // Past him, sliding to a stop with his back turned and the blade held out.
      R(0.5, { stop: true, hips: [0, 0.57, 0.12], rot: [0.12, -0.9, 0], spine: [0.14, -0.62, -0.08], head: [0, -0.4, 0], hilt: [-0.6, 1.16, 0.0], tip: [-0.88, 0.1, -0.46], look: 0, off: 0, hl: at(0.34, 0.92, -0.1), fr: plant(-0.12, 0.6), fl: plant(0.16, -0.5, 0.9) }),
      R(0.82, { stop: true, hips: [0, 0.6, 0.1], rot: [0.08, -0.8, 0], spine: [0.1, -0.5, -0.04], hilt: [-0.55, 1.1, 0.12], tip: [-0.7, -0.5, 0.1], look: 0.4, off: 0, hl: at(0.3, 0.95, 0), fr: plant(-0.12, 0.6), fl: plant(0.16, -0.5, 0.8) }),
      R(1.2),
    ],
  },
  // After he has turned the player's blade: one short cut back down the same line.
  riposte: {
    name: 'riposte', fadeIn: 0.03, fadeOut: 0.25,
    keys: [
      R(0, { hips: [-0.02, 0.8, -0.02], rot: [0, -0.4, 0], spine: [0, -0.2, 0], hilt: [-0.12, 1.36, 0.24], tip: [0.52, 0.8, 0.2] }),
      R(0.2, { stop: true, hips: [-0.03, 0.78, -0.05], rot: [0, -0.6, 0], spine: [-0.02, -0.4, 0], hilt: [-0.24, 1.44, 0.08], tip: [-0.2, 0.86, -0.46], fr: step(-0.1, 0.1, 0.3) }),
      R(0.34, { stop: true, hips: [-0.03, 0.78, -0.05], rot: [0, -0.6, 0], spine: [-0.02, -0.4, 0], hilt: [-0.24, 1.44, 0.08], tip: [-0.2, 0.86, -0.46], fr: step(-0.1, 0.1, 0.3) }),
      R(0.41, { hips: [0.01, 0.76, 0.12], rot: [0.08, 0.1, 0], spine: [0.2, 0.2, 0], hilt: [-0.02, 1.16, 0.5], tip: [0.12, 0.32, 0.94], fr: plant(-0.1, 0.5), fl: trail }),
      R(0.46, { ...LOW_LEFT, hilt: [0.18, 0.92, 0.4], tip: [0.56, -0.3, 0.76], fr: plant(-0.1, 0.5), fl: trail }),
      R(0.56, { ...LOW_LEFT, stop: true, fr: plant(-0.1, 0.5), fl: trail }),
      R(0.88),
    ],
  },
  // Meeting the player's edge: a hard square block, and the beat that throws it away.
  block: {
    name: 'block', fadeIn: 0.02, fadeOut: 0.15,
    keys: [
      upper(R(0, { hips: [0, 0.8, -0.04], spine: [0.04, -0.1, 0], hilt: [-0.17, 1.2, 0.38], tip: [0.8, 0.56, 0.2] })),
      upper(R(0.05, { hips: [0, 0.79, -0.08], spine: [-0.06, -0.06, 0], hilt: [-0.16, 1.24, 0.3], tip: [0.84, 0.52, 0.1] })),
      upper(R(0.16, { hips: [0, 0.8, -0.04], spine: [0.04, -0.04, 0], hilt: [-0.12, 1.16, 0.36], tip: [0.66, 0.6, 0.44] })),
      upper(R(0.3)),
    ],
  },
  parry: {
    name: 'parry', fadeIn: 0.02, fadeOut: 0.15,
    keys: [
      upper(R(0, { spine: [0.06, 0.3, 0], hilt: [0.06, 1.06, 0.4], tip: [0.42, 0.62, 0.66] })),
      upper(R(0.06, { spine: [0.02, 0.0, 0], hilt: [-0.06, 1.2, 0.46], tip: [0.1, 0.86, 0.5] })),
      upper(R(0.13, { spine: [-0.04, -0.4, 0], hilt: [-0.24, 1.34, 0.34], tip: [-0.56, 0.8, 0.2] })),
      upper(R(0.22, { stop: true, spine: [-0.02, -0.4, 0], hilt: [-0.24, 1.36, 0.24], tip: [-0.4, 0.88, -0.1] })),
      upper(R(0.4)),
    ],
  },
  // Two flicks that split a bullet, high to low either way, and the whirl he walks through a burst behind.
  flickR: {
    name: 'flickR', fadeIn: 0.02, fadeOut: 0.14,
    keys: [
      upper(R(0, { spine: [0.06, -0.24, 0], hilt: [-0.2, 1.28, 0.34], tip: [-0.42, 0.86, 0.28] })),
      upper(R(0.06, { spine: [0.1, 0.1, 0], hilt: [0.0, 1.18, 0.48], tip: [0.18, 0.3, 0.93] })),
      upper(R(0.12, { spine: [0.14, 0.3, 0], hilt: [0.16, 1.04, 0.38], tip: [0.76, -0.24, 0.6] })),
      upper(R(0.28)),
    ],
  },
  flickL: {
    name: 'flickL', fadeIn: 0.02, fadeOut: 0.14,
    keys: [
      upper(R(0, { spine: [0.06, 0.3, 0], hilt: [0.16, 1.26, 0.34], tip: [0.56, 0.78, 0.28] })),
      upper(R(0.06, { spine: [0.1, 0.0, 0], hilt: [0.0, 1.2, 0.48], tip: [-0.08, 0.34, 0.93] })),
      upper(R(0.12, { spine: [0.1, -0.26, 0], hilt: [-0.2, 1.04, 0.36], tip: [-0.72, -0.24, 0.64] })),
      upper(R(0.28)),
    ],
  },
  weave: {
    name: 'weave', loop: true, fadeIn: 0.05, fadeOut: 0.15,
    keys: [
      upper(R(0, { spine: [0.1, -0.22, 0], hilt: [-0.16, 1.24, 0.36], tip: [-0.36, 0.88, 0.3] })),
      upper(R(0.07, { spine: [0.12, 0.06, 0], hilt: [0.0, 1.16, 0.47], tip: [0.2, 0.2, 0.96] })),
      upper(R(0.14, { spine: [0.13, 0.26, 0], hilt: [0.13, 1.08, 0.38], tip: [0.78, -0.4, 0.48] })),
      upper(R(0.21, { spine: [0.1, 0.3, 0], hilt: [0.16, 1.18, 0.33], tip: [0.72, 0.58, 0.38] })),
      upper(R(0.28, { spine: [0.1, 0.04, 0], hilt: [0.0, 1.18, 0.47], tip: [-0.1, 0.24, 0.96] })),
      upper(R(0.35, { spine: [0.12, -0.2, 0], hilt: [-0.15, 1.08, 0.38], tip: [-0.76, -0.36, 0.54] })),
      upper(R(0.42, { spine: [0.1, -0.22, 0], hilt: [-0.16, 1.24, 0.36], tip: [-0.36, 0.88, 0.3] })),
    ],
  },
  // A long low slide to his left (mirrored for the right), and one straight back.
  slip: {
    name: 'slip', fadeIn: 0.03, fadeOut: 0.2,
    keys: [
      R(0),
      R(0.07, { hips: [0.1, 0.68, 0], rot: [0.06, -0.1, -0.22], spine: [0.2, 0, 0.12], hilt: [-0.12, 0.98, 0.34], tip: [-0.1, 0.5, 0.86], fl: step(0.46, 0.1, -0.06), fr: plant(-0.12, 0.2, 0.5) }),
      R(0.2, { hips: [0.02, 0.62, 0], rot: [0.05, -0.2, 0.14], spine: [0.24, -0.1, -0.1], hilt: [-0.16, 0.94, 0.32], tip: [-0.06, 0.46, 0.88], fl: step(0.34, 0.08, -0.12), fr: step(-0.44, 0.1, 0.12, 0.4) }),
      R(0.32, { hips: [0, 0.72, 0], rot: [0.02, -0.25, 0], fl: plant(0.18, -0.26, 0.3), fr: plant(-0.14, 0.26) }),
      R(0.5),
    ],
  },
  back: {
    name: 'back', fadeIn: 0.03, fadeOut: 0.2,
    keys: [
      R(0),
      R(0.08, { hips: [0, 0.72, -0.08], rot: [-0.1, -0.2, 0], spine: [0.2, 0.05, 0], hilt: [-0.04, 1.04, 0.36], tip: [0.03, 0.5, 0.86], fl: step(0.13, 0.12, -0.56), fr: plant(-0.09, 0.3, 0.4) }),
      R(0.2, { hips: [0, 0.66, -0.02], rot: [0.02, -0.25, 0], spine: [0.22, 0.05, 0], hilt: [-0.05, 0.98, 0.38], tip: [0.03, 0.4, 0.9], fl: plant(0.14, -0.44, 0.5), fr: step(-0.09, 0.12, 0.4, -0.3) }),
      R(0.36, { hips: [0, 0.76, 0], fl: plant(0.14, -0.34, 0.4), fr: plant(-0.09, 0.26) }),
      R(0.5),
    ],
  },
  // A leaping cut down out of the air, and the landing in it.
  leap: {
    name: 'leap', fadeIn: 0.04, fadeOut: 0.25,
    keys: [
      R(0, { hips: [0, 0.62, -0.04], rot: [0.1, -0.2, 0], spine: [0.4, -0.1, 0], hilt: [-0.2, 0.9, 0.2], tip: [-0.3, 0.3, -0.9] }),
      R(0.16, { hips: [0, 1.0, 0], rot: [-0.12, -0.2, 0], spine: [-0.2, -0.1, 0], hilt: [-0.05, 1.8, 0.02], tip: [0.02, 0.34, -0.94], fl: step(0.12, 0.5, -0.3, 0.9), fr: step(-0.11, 0.62, 0.3, 0.2) }),
      R(0.44, { hips: [0, 1.02, 0], rot: [-0.1, -0.1, 0], spine: [-0.28, 0, 0], hilt: [-0.03, 1.84, -0.02], tip: [0.02, 0.2, -0.98], fl: step(0.12, 0.46, -0.36, 1), fr: step(-0.11, 0.56, 0.34, 0.1) }),
      R(0.52, { hips: [0, 0.8, 0.08], rot: [0.1, 0, 0], spine: [0.2, 0, 0], hilt: [-0.01, 1.42, 0.5], tip: [0, 0.62, 0.78], fl: step(0.13, 0.2, -0.3, 0.8), fr: step(-0.1, 0.14, 0.42) }),
      R(0.56, { hips: [0, 0.6, 0.12], rot: [0.18, 0, 0], spine: [0.46, 0, 0], hilt: [0, 0.84, 0.56], tip: [0, -0.34, 0.94], fl: plant(0.14, -0.36, 0.8), fr: plant(-0.1, 0.48) }),
      R(0.78, { stop: true, hips: [0, 0.56, 0.1], rot: [0.18, 0, 0], spine: [0.48, 0, 0], hilt: [0, 0.7, 0.5], tip: [0, -0.48, 0.88], fl: plant(0.14, -0.36, 0.8), fr: plant(-0.1, 0.48) }),
      R(1.14),
    ],
  },
  // The cut that leaves the blade.
  wave: {
    name: 'wave', fadeIn: 0.06, fadeOut: 0.25,
    keys: [
      R(0),
      R(0.4, { hips: [-0.04, 0.74, -0.08], rot: [0.02, -0.95, 0], spine: [0.1, -0.7, 0], hilt: [-0.36, 0.96, -0.1], tip: [-0.3, -0.2, -0.93], fr: plant(-0.12, 0.28), fl: plant(0.14, -0.3, 0.4) }),
      R(0.62, { stop: true, hips: [-0.05, 0.71, -0.1], rot: [0.02, -1.05, 0], spine: [0.12, -0.78, 0], hilt: [-0.37, 0.95, -0.16], tip: [-0.2, -0.24, -0.95], fr: plant(-0.12, 0.28), fl: plant(0.14, -0.3, 0.4) }),
      R(0.7, { hips: [0, 0.74, 0.08], rot: [0.04, -0.1, 0], spine: [0.12, -0.1, 0], hilt: [-0.2, 1.08, 0.48], tip: [-0.6, 0.1, 0.8], fr: plant(-0.12, 0.28), fl: plant(0.14, -0.3, 0.6) }),
      R(0.74, { hips: [0.02, 0.76, 0.12], rot: [0.04, 0.35, 0], spine: [0.08, 0.34, 0], hilt: [0.08, 1.2, 0.52], tip: [0.3, 0.26, 0.9], fr: plant(-0.12, 0.28), fl: plant(0.14, -0.3, 0.6) }),
      R(0.8, { hips: [0.03, 0.8, 0.12], rot: [0.02, 0.75, 0], spine: [0.0, 0.62, 0], hilt: [0.36, 1.36, 0.28], tip: [0.84, 0.5, -0.1], fr: plant(-0.12, 0.28), fl: plant(0.14, -0.3, 0.7) }),
      R(1.0, { stop: true, hips: [0.03, 0.8, 0.1], rot: [0.02, 0.8, 0], spine: [0.0, 0.66, 0], hilt: [0.36, 1.38, 0.18], tip: [0.72, 0.56, -0.4], fr: plant(-0.12, 0.28), fl: plant(0.14, -0.3, 0.7) }),
      R(1.34),
    ],
  },
  // His blade thrown up and back, and him after it.
  reel: {
    name: 'reel', fadeIn: 0.02, fadeOut: 0.25,
    keys: [
      R(0, { hips: [0, 0.84, -0.02], rot: [-0.05, -0.2, 0], spine: [-0.1, -0.1, 0], hilt: [-0.12, 1.3, 0.36], tip: [-0.1, 0.94, 0.3] }),
      // Both arms thrown wide, the chest bared, one foot off the floor.
      R(0.1, { hips: [0, 0.87, -0.2], rot: [-0.24, -0.46, 0.08], spine: [-0.4, -0.38, 0.1], head: [-0.32, 0, 0], hilt: [-0.44, 1.6, -0.02], tip: [-0.62, 0.34, -0.7], off: 0, hl: arm(0.56, 0.2, 0.06), look: 0.1, fl: plant(0.14, -0.26, 0.5), fr: step(-0.13, 0.26, 0.24, -0.5) }),
      R(0.26, { hips: [0.03, 0.82, -0.28], rot: [-0.16, -0.6, 0.09], spine: [-0.22, -0.48, 0.14], head: [-0.12, 0, 0.06], hilt: [-0.54, 1.36, -0.12], tip: [-0.76, -0.1, -0.64], off: 0, hl: arm(0.52, 0.02, 0.1), look: 0.1, fl: step(0.18, 0.16, -0.62), fr: plant(-0.15, 0.02) }),
      // A second catch step, and it goes out of him: bent over, the point on the floor behind him, one hand on the knee.
      R(0.44, { hips: [0.04, 0.73, -0.3], rot: [0.02, -0.58, 0.07], spine: [0.12, -0.44, 0.14], head: [0.14, 0, 0], hilt: [-0.52, 1.04, -0.06], tip: [-0.64, -0.6, -0.48], off: 0, hl: arm(0.44, -0.12, 0.2), look: 0, fl: plant(0.19, -0.66, 0.6), fr: step(-0.16, 0.12, -0.1) }),
      R(0.64, { stop: true, hips: [0.03, 0.64, -0.3], rot: [0.16, -0.5, 0.05], spine: [0.44, -0.34, 0.13], head: [0.36, 0, 0], hilt: [-0.46, 0.84, 0.02], tip: [-0.54, -0.74, -0.4], off: 0, hl: at(0.24, 0.62, -0.1), look: 0, fl: plant(0.19, -0.66, 0.6), fr: plant(-0.16, -0.14) }),
      R(0.94, { hips: [0.05, 0.67, -0.28], rot: [0.13, -0.46, 0.07], spine: [0.36, -0.3, 0.17], head: [0.26, 0, -0.06], hilt: [-0.47, 0.87, 0.01], tip: [-0.56, -0.71, -0.42], off: 0, hl: at(0.25, 0.63, -0.09), look: 0.1, fl: plant(0.19, -0.66, 0.6), fr: plant(-0.16, -0.14) }),
      R(1.18, { stop: true, hips: [0.02, 0.66, -0.28], rot: [0.14, -0.44, 0.05], spine: [0.4, -0.26, 0.1], head: [0.14, 0, 0], hilt: [-0.45, 0.86, 0.03], tip: [-0.52, -0.74, -0.42], off: 0, hl: at(0.24, 0.63, -0.09), look: 0.4, fl: plant(0.19, -0.66, 0.6), fr: plant(-0.16, -0.14) }),
      R(1.36, { hips: [0.01, 0.76, -0.14], rot: [0.08, -0.34, 0], spine: [0.24, -0.1, 0.04], hilt: [-0.28, 0.98, 0.22], tip: [-0.24, 0.02, 0.97], off: 0.4, fl: step(0.17, 0.1, -0.46), fr: step(-0.12, 0.1, 0.06) }),
      R(1.55),
    ],
  },
  // Beaten: down on one knee over his own sword, breathing.
  broken: {
    name: 'broken', fadeIn: 0.08, fadeOut: 0.3,
    keys: [
      R(0, { hips: [0, 0.8, -0.08], rot: [0.04, -0.2, 0], spine: [0.1, -0.2, 0], hilt: [-0.3, 1.2, 0.1], tip: [-0.3, 0.3, -0.9], off: 0, hl: arm(0.4, -0.1, 0.2), look: 0.2 }),
      R(0.26, { hips: [0, 0.6, -0.04], rot: [0.12, -0.1, 0], spine: [0.4, -0.1, 0.04], head: [0.4, 0, 0], hilt: [-0.2, 1.04, 0.42], tip: [0.02, -0.98, 0.16], off: 0.2, hl: arm(0.2, -0.3, 0.3), look: 0, fr: plant(-0.14, 0.3), fl: plant(0.14, -0.36, 1) }),
      R(0.42, { stop: true, hips: [0, 0.44, -0.04], rot: [0.16, 0, 0], spine: [0.56, 0, 0.03], head: [0.5, 0, 0], hilt: [-0.05, 0.92, 0.42], tip: [0.02, -0.99, 0.1], look: 0, fr: plant(-0.15, 0.32), fl: plant(0.13, -0.38, 1.15) }),
      R(1.1, { hips: [0, 0.45, -0.03], rot: [0.14, 0, 0], spine: [0.48, 0, 0.02], head: [0.42, 0, 0], hilt: [-0.05, 0.93, 0.42], tip: [0.02, -0.99, 0.1], look: 0, fr: plant(-0.15, 0.32), fl: plant(0.13, -0.38, 1.15) }),
      R(1.8, { hips: [0, 0.43, -0.04], rot: [0.16, 0, 0], spine: [0.58, 0, 0.03], head: [0.5, 0, 0], hilt: [-0.05, 0.91, 0.42], tip: [0.02, -0.99, 0.1], look: 0, fr: plant(-0.15, 0.32), fl: plant(0.13, -0.38, 1.15) }),
      R(2.6, { hips: [0, 0.45, -0.03], rot: [0.14, 0, 0], spine: [0.46, 0, 0.02], head: [0.36, 0, 0], hilt: [-0.05, 0.93, 0.42], tip: [0.02, -0.99, 0.1], look: 0, fr: plant(-0.15, 0.32), fl: plant(0.13, -0.38, 1.15) }),
      R(6, { stop: true, hips: [0, 0.46, -0.02], rot: [0.12, 0, 0], spine: [0.38, 0, 0], head: [0.1, 0, 0], hilt: [-0.05, 0.94, 0.42], tip: [0.02, -0.99, 0.1], look: 0.4, fr: plant(-0.15, 0.32), fl: plant(0.13, -0.38, 1.15) }),
    ],
  },
  rise: {
    name: 'rise', fadeIn: 0.04, fadeOut: 0.25,
    keys: [
      R(0, { hips: [0, 0.46, -0.02], rot: [0.12, 0, 0], spine: [0.38, 0, 0], hilt: [-0.05, 0.94, 0.42], tip: [0.02, -0.99, 0.1], fr: plant(-0.15, 0.32), fl: plant(0.13, -0.38, 1.15) }),
      R(0.3, { hips: [0, 0.7, 0.02], rot: [0.08, -0.4, 0], spine: [0.2, -0.3, 0], hilt: [-0.28, 1.0, 0.2], tip: [-0.6, -0.4, 0.3], fr: plant(-0.15, 0.32), fl: plant(0.13, -0.34, 0.7) }),
      R(0.46, { hips: [0, 0.8, 0.04], rot: [0, 0.3, 0], spine: [-0.02, 0.4, 0], hilt: [0.2, 1.24, 0.4], tip: [0.86, 0.3, 0.3], fr: plant(-0.15, 0.32), fl: plant(0.13, -0.3, 0.5) }),
      R(0.62, { stop: true, hips: [0, 0.82, 0.02], rot: [0, 0.4, 0], spine: [-0.04, 0.44, 0], hilt: [0.26, 1.2, 0.26], tip: [0.76, 0.2, -0.5], fr: plant(-0.12, 0.3), fl: plant(0.13, -0.28, 0.4) }),
      R(0.9),
    ],
  },
  // He draws the blade across his forearm guard and it takes light.
  kindle: {
    name: 'kindle', fadeIn: 0.08, fadeOut: 0.25,
    keys: [
      R(0),
      R(0.34, { hips: [0, 0.84, 0], rot: [0, -0.5, 0], spine: [0.08, 0.1, 0], head: [0.2, 0, 0], hilt: [-0.3, 1.24, 0.24], tip: [0.94, 0.12, 0.28], edge: [0, 1, 0.1], off: 0, hl: at(0.06, 1.24, 0.38), look: 0 }),
      R(0.9, { hips: [0, 0.82, 0], rot: [0, -0.62, 0], spine: [0.06, -0.2, 0], head: [0.1, 0, 0], hilt: [-0.72, 1.36, 0.16], tip: [0.95, 0.08, 0.26], edge: [0, 1, 0.1], off: 0, hl: at(-0.02, 1.26, 0.36), look: 0.4 }),
      R(1.06, { stop: true, hips: [0, 0.8, 0.02], rot: [0, -0.2, 0], spine: [0.02, -0.1, 0], hilt: [-0.42, 1.52, 0.34], tip: [-0.3, 0.92, 0.2], off: 0, hl: at(0.34, 1.1, 0.16), look: 1 }),
      R(1.3, { hips: [0, 0.8, 0.02], rot: [0, -0.2, 0], spine: [0.06, 0.02, 0], hilt: [-0.2, 1.3, 0.42], tip: [0, 0.6, 0.8] }),
      R(1.5),
    ],
  },
  // He walks on, stops, and lets the player look at him.
  salute: {
    name: 'salute', fadeIn: 0.1, fadeOut: 0.3,
    keys: [
      R(0, { hips: [0, 0.94, 0], rot: [0, 0, 0], spine: [0.02, 0, 0], hilt: [-0.32, 0.82, 0.1], tip: [-0.2, -0.86, 0.46], off: 0, hl: at(0.28, 0.9, 0.06), fr: plant(-0.1, 0.03), fl: plant(0.1, -0.02) }),
      R(0.5, { hips: [0, 0.92, -0.05], rot: [0.12, 0, 0], spine: [0.3, 0, 0], head: [0.25, 0, 0], hilt: [-0.32, 0.8, 0.12], tip: [-0.2, -0.86, 0.46], off: 0, hl: at(0.24, 0.88, 0.1), look: 0, fr: plant(-0.1, 0.03), fl: plant(0.1, -0.02) }),
      R(0.95, { hips: [0, 0.94, 0], rot: [0, 0, 0], spine: [0, 0, 0], hilt: [-0.3, 0.9, 0.2], tip: [-0.3, -0.6, 0.7], off: 0, hl: at(0.26, 0.92, 0.1), fr: plant(-0.1, 0.03), fl: plant(0.1, -0.02) }),
      R(1.2, { hips: [0, 0.88, 0], rot: [0, -0.2, 0], spine: [0.02, -0.1, 0], hilt: [-0.3, 1.36, 0.3], tip: [-0.3, 0.9, 0.3], off: 0.2, hl: at(0.1, 1.1, 0.3), fr: step(-0.09, 0.1, 0.16), fl: plant(0.12, -0.12) }),
      R(1.6),
    ],
  },
};

// ---------------------------------------------------------------------------------------------------------------------------
// The Incumbent
// ---------------------------------------------------------------------------------------------------------------------------

/** Left foot leading, the sword up beside his right ear, the point back: everything he does comes from here. */
const TAG: MoveKey = {
  t: 0, hips: [0, 0.89, 0], rot: [0.02, -0.4, 0], spine: [0.06, -0.12, 0], fl: plant(0.14, 0.24), fr: plant(-0.16, -0.24, 0.2),
  hilt: [-0.23, 1.36, 0.16], tip: [-0.2, 0.84, -0.5], look: 1, off: 1,
};
const K = keys(TAG);
/** On the shoulder, when there is still ground between them. */
const CARRY = K(0, { rot: [0, -0.1, 0], spine: [0.04, 0, 0], hilt: [-0.2, 1.16, 0.3], tip: [-0.12, 0.6, -0.79] });
/** The blade upright before him like a gatepost, the left palm flat on it: rounds ring off it. */
const WALL = K(0, { hips: [0, 0.82, 0], rot: [0.04, -0.3, 0], spine: [0.2, 0.05, 0], head: [0.12, 0, 0], hilt: [-0.12, 0.92, 0.42], tip: [0.16, 0.98, 0.08], edge: [-1, 0.16, 0], left: SWORDS.ot_incumbent.half * 0.72 });
const kf = plant(0.15, 0.4), kb = plant(-0.17, -0.3, 0.6);

const INCUMBENT: Record<string, MoveClip> = {
  tag: breathing('tag', TAG, 3.0, 0.03),
  carry: breathing('carry', CARRY, 3.2, 0.02),
  wall: breathing('wall', WALL, 2.8, 0.012),

  // A flat reaping sweep right to left that takes in everything within three metres.
  sweepR: {
    name: 'sweepR', fadeIn: 0.06, fadeOut: 0.3,
    keys: [
      K(0),
      K(0.36, { hips: [-0.05, 0.82, -0.06], rot: [0.02, -0.95, 0], spine: [0.04, -0.62, 0], hilt: [-0.38, 1.26, -0.06], tip: [-0.42, 0.34, -0.84], fl: step(0.14, 0.12, 0.26) }),
      K(0.62, { stop: true, hips: [-0.06, 0.78, -0.1], rot: [0.03, -1.15, 0], spine: [0.06, -0.8, 0], hilt: [-0.38, 1.2, -0.16], tip: [-0.14, 0.16, -0.98], fl: step(0.14, 0.14, 0.3) }),
      K(0.73, { hips: [0, 0.78, 0.08], rot: [0.06, -0.45, 0], spine: [0.14, -0.4, 0], hilt: [-0.4, 1.12, 0.36], tip: [-0.92, 0.04, 0.38], fl: kf, fr: kb }),
      K(0.79, { hips: [0.03, 0.77, 0.14], rot: [0.08, 0.1, 0], spine: [0.18, 0.1, 0], hilt: [-0.08, 1.06, 0.58], tip: [-0.12, -0.02, 0.99], fl: kf, fr: kb }),
      K(0.86, { hips: [0.05, 0.78, 0.12], rot: [0.06, 0.65, 0], spine: [0.14, 0.6, 0], hilt: [0.36, 1.1, 0.42], tip: [0.93, 0.02, 0.36], fl: kf, fr: plant(-0.17, -0.3, 0.9) }),
      K(1.0, { stop: true, hips: [0.05, 0.8, 0.08], rot: [0.02, 1.0, 0], spine: [0.08, 0.85, 0], hilt: [0.42, 1.2, 0.06], tip: [0.66, 0.2, -0.72], fl: plant(0.15, 0.4, 0.1), fr: plant(-0.17, -0.3, 1) }),
      K(1.24, { hips: [0.03, 0.83, 0.06], rot: [0, 0.7, 0], spine: [0.06, 0.6, 0], hilt: [0.34, 1.26, 0.18], tip: [0.44, 0.7, -0.5], fl: plant(0.15, 0.4), fr: step(-0.16, 0.12, -0.2) }),
      K(1.6),
    ],
  },
  // Back the other way before the first has stopped swinging.
  sweepL: {
    name: 'sweepL', fadeIn: 0.05, fadeOut: 0.3,
    keys: [
      K(0, { hips: [0.05, 0.8, 0.08], rot: [0.02, 1.0, 0], spine: [0.08, 0.85, 0], hilt: [0.42, 1.2, 0.06], tip: [0.66, 0.2, -0.72], fl: kf, fr: kb }),
      K(0.4, { stop: true, hips: [0.07, 0.76, 0.0], rot: [0.02, 1.12, 0], spine: [0.1, 0.92, 0], hilt: [0.4, 1.26, -0.06], tip: [0.4, 0.3, -0.87], fl: plant(0.18, 0.34), fr: step(-0.1, 0.12, 0.05) }),
      K(0.51, { hips: [0.02, 0.77, 0.1], rot: [0.06, 0.5, 0], spine: [0.16, 0.4, 0], hilt: [0.38, 1.14, 0.38], tip: [0.93, 0.1, 0.34], fl: plant(0.18, 0.34), fr: step(-0.14, 0.12, 0.34) }),
      K(0.57, { hips: [-0.02, 0.76, 0.16], rot: [0.08, -0.05, 0], spine: [0.18, -0.08, 0], hilt: [0.06, 1.06, 0.58], tip: [0.14, 0.0, 0.99], fl: plant(0.18, 0.34, 0.2), fr: plant(-0.16, 0.5) }),
      K(0.64, { hips: [-0.04, 0.78, 0.12], rot: [0.06, -0.6, 0], spine: [0.12, -0.55, 0], hilt: [-0.36, 1.12, 0.4], tip: [-0.93, 0.08, 0.34], fl: plant(0.18, 0.1, 0.7), fr: plant(-0.16, 0.5) }),
      K(0.8, { stop: true, hips: [-0.04, 0.8, 0.06], rot: [0.02, -0.9, 0], spine: [0.06, -0.75, 0], hilt: [-0.44, 1.24, 0.02], tip: [-0.66, 0.4, -0.64], fl: plant(0.18, 0.0, 0.8), fr: plant(-0.16, 0.5) }),
      K(1.06, { hips: [-0.02, 0.84, 0.02], rot: [0.02, -0.6, 0], spine: [0.06, -0.3, 0], hilt: [-0.3, 1.34, 0.12], tip: [-0.3, 0.76, -0.56], fl: step(0.14, 0.12, 0.2), fr: plant(-0.16, 0.3) }),
      K(1.4),
    ],
  },
  // Both hands over the crown and the whole of him behind it, into the floor.
  overhead: {
    name: 'overhead', fadeIn: 0.06, fadeOut: 0.3,
    keys: [
      K(0),
      K(0.4, { hips: [0, 0.94, -0.06], rot: [-0.06, -0.15, 0], spine: [-0.2, -0.05, 0], hilt: [-0.05, 1.82, 0.04], tip: [0.0, 0.56, -0.83], fl: step(0.14, 0.18, 0.3, -0.1) }),
      K(0.84, { stop: true, hips: [0, 0.95, -0.14], rot: [-0.12, -0.12, 0], spine: [-0.34, -0.02, 0], head: [0.2, 0, 0], hilt: [-0.04, 1.86, -0.06], tip: [0.0, 0.24, -0.97], fl: step(0.14, 0.34, 0.36, -0.25) }),
      K(0.93, { hips: [0, 0.86, 0.1], rot: [0.06, -0.04, 0], spine: [0.04, 0, 0], hilt: [-0.02, 1.7, 0.42], tip: [0, 0.92, 0.4], fl: step(0.14, 0.12, 0.54) }),
      K(0.99, { hips: [0, 0.72, 0.22], rot: [0.16, 0, 0], spine: [0.42, 0, 0], hilt: [0, 1.1, 0.64], tip: [0, 0.0, 1], fl: plant(0.15, 0.6), fr: plant(-0.17, -0.34, 0.8) }),
      K(1.04, { hips: [0, 0.62, 0.26], rot: [0.22, 0, 0], spine: [0.62, 0, 0], hilt: [0, 0.6, 0.62], tip: [0, -0.32, 0.95], fl: plant(0.15, 0.6), fr: plant(-0.17, -0.34, 0.9) }),
      K(1.42, { stop: true, hips: [0, 0.62, 0.24], rot: [0.22, 0, 0], spine: [0.64, 0, 0], hilt: [0, 0.58, 0.6], tip: [0, -0.33, 0.94], fl: plant(0.15, 0.6), fr: plant(-0.17, -0.34, 0.9) }),
      K(1.76, { hips: [0, 0.76, 0.14], rot: [0.1, -0.2, 0], spine: [0.34, -0.2, 0], hilt: [-0.22, 0.9, 0.4], tip: [-0.3, 0.1, 0.94], fl: plant(0.15, 0.6), fr: step(-0.16, 0.12, -0.1) }),
      K(2.1),
    ],
  },
  // Half sword: the left hand up the blade, and it goes in like a pike.
  halfsword: {
    name: 'halfsword', fadeIn: 0.06, fadeOut: 0.3,
    keys: [
      K(0),
      K(0.3, { hips: [-0.03, 0.82, -0.08], rot: [0.02, -0.7, 0], spine: [0.1, -0.35, 0], hilt: [-0.34, 1.14, -0.02], tip: [0.32, 0.12, 0.94], left: 0.5, fl: step(0.15, 0.1, 0.26) }),
      K(0.54, { stop: true, hips: [-0.04, 0.78, -0.16], rot: [0.02, -0.82, 0], spine: [0.12, -0.42, 0], hilt: [-0.36, 1.1, -0.12], tip: [0.32, 0.12, 0.94], left: 0.5, fl: step(0.15, 0.13, 0.32) }),
      K(0.65, { hips: [0, 0.74, 0.26], rot: [0.14, -0.1, 0], spine: [0.3, 0.1, 0], hilt: [-0.12, 1.12, 0.46], tip: [0.12, 0.06, 0.99], left: 0.34, fl: plant(0.15, 0.64), fr: plant(-0.17, -0.34, 0.9) }),
      K(0.84, { stop: true, hips: [0, 0.74, 0.27], rot: [0.14, -0.1, 0], spine: [0.3, 0.1, 0], hilt: [-0.12, 1.12, 0.48], tip: [0.12, 0.06, 0.99], left: 0.34, fl: plant(0.15, 0.64), fr: plant(-0.17, -0.34, 0.9) }),
      K(1.08, { hips: [-0.01, 0.82, 0.08], rot: [0.04, -0.4, 0], spine: [0.12, -0.2, 0], hilt: [-0.26, 1.2, 0.16], tip: [0.0, 0.5, 0.86], left: 0.1, fl: plant(0.15, 0.5), fr: step(-0.16, 0.12, -0.2) }),
      K(1.36),
    ],
  },
  // Shoulder down, sword trailing, and he does not steer.
  chargeSet: {
    name: 'chargeSet', fadeIn: 0.08, fadeOut: 0.2,
    keys: [
      K(0),
      K(0.36, { hips: [0, 0.74, -0.12], rot: [0.14, -0.7, 0], spine: [0.3, -0.35, 0], head: [-0.1, 0, 0], hilt: [-0.36, 0.9, -0.1], tip: [-0.3, -0.2, -0.93], fr: plant(-0.17, -0.36, 0.5), fl: plant(0.15, 0.22) }),
      K(0.6, { stop: true, hips: [0, 0.68, -0.18], rot: [0.18, -0.8, 0], spine: [0.36, -0.4, 0], head: [-0.14, 0, 0], hilt: [-0.36, 0.88, -0.16], tip: [-0.28, -0.2, -0.94], fr: plant(-0.17, -0.36, 0.6), fl: plant(0.15, 0.22) }),
      K(2, { stop: true, hips: [0, 0.68, -0.18], rot: [0.18, -0.8, 0], spine: [0.36, -0.4, 0], head: [-0.14, 0, 0], hilt: [-0.36, 0.88, -0.16], tip: [-0.28, -0.2, -0.94], fr: plant(-0.17, -0.36, 0.6), fl: plant(0.15, 0.22) }),
    ],
  },
  charge: {
    name: 'charge', loop: true, fadeIn: 0.08, fadeOut: 0.2,
    keys: [
      upper(K(0, { spine: [0.46, -0.5, 0.04], head: [-0.2, 0, 0], hilt: [-0.4, 0.96, -0.06], tip: [-0.3, -0.1, -0.95] })),
      upper(K(0.3, { spine: [0.5, -0.44, -0.04], head: [-0.2, 0, 0], hilt: [-0.42, 0.98, -0.02], tip: [-0.34, -0.04, -0.94] })),
      upper(K(0.6, { spine: [0.46, -0.5, 0.04], head: [-0.2, 0, 0], hilt: [-0.4, 0.96, -0.06], tip: [-0.3, -0.1, -0.95] })),
    ],
  },
  // What the charge ends in: the shoulder driven up through whoever is there.
  bash: {
    name: 'bash', fadeIn: 0.03, fadeOut: 0.25,
    keys: [
      K(0, { hips: [0, 0.76, 0.04], rot: [0.16, -0.7, 0], spine: [0.42, -0.4, 0], hilt: [-0.38, 0.92, -0.08], tip: [-0.3, -0.1, -0.95], fl: step(0.15, 0.12, 0.4) }),
      K(0.09, { hips: [0, 0.86, 0.26], rot: [-0.04, -0.4, -0.06], spine: [0.0, -0.3, -0.06], hilt: [-0.42, 1.06, 0.02], tip: [-0.4, 0, -0.92], fl: plant(0.15, 0.62), fr: plant(-0.17, -0.2, 0.9) }),
      K(0.26, { stop: true, hips: [0, 0.84, 0.24], rot: [0.0, -0.5, 0], spine: [0.1, -0.3, 0], hilt: [-0.4, 1.04, 0.0], tip: [-0.4, 0, -0.92], fl: plant(0.15, 0.62), fr: plant(-0.17, -0.2, 0.9) }),
      K(0.7),
    ],
  },
  // He met the wall instead.
  crash: {
    name: 'crash', fadeIn: 0.02, fadeOut: 0.3,
    keys: [
      K(0, { hips: [0, 0.84, 0.1], rot: [0.0, -0.6, 0], spine: [0.1, -0.3, 0], hilt: [-0.4, 1.0, 0.0], tip: [-0.4, 0, -0.92] }),
      K(0.14, { hips: [0, 0.82, -0.2], rot: [-0.24, -0.3, 0.1], spine: [-0.3, -0.1, 0.1], head: [-0.3, 0, 0], hilt: [-0.5, 1.2, -0.1], tip: [-0.7, 0.3, -0.6], off: 0, hl: arm(0.5, 0.1, 0.1), look: 0, fl: step(0.18, 0.2, 0.2, -0.3) }),
      K(0.42, { hips: [0.02, 0.66, -0.2], rot: [0.0, -0.3, 0.06], spine: [0.2, -0.1, 0.12], head: [0.3, 0, 0], hilt: [-0.46, 0.96, 0.06], tip: [-0.5, -0.8, 0.1], off: 0, hl: arm(0.4, -0.2, 0.2), look: 0, fl: plant(0.2, 0.1), fr: plant(-0.2, -0.5, 0.3) }),
      K(0.9, { stop: true, hips: [0, 0.64, -0.16], rot: [0.1, -0.2, 0.04], spine: [0.44, 0, 0.08], head: [0.4, 0, 0], hilt: [-0.32, 0.86, 0.3], tip: [-0.1, -0.96, 0.2], off: 0, hl: arm(0.3, -0.3, 0.26), look: 0, fl: plant(0.2, 0.1), fr: plant(-0.2, -0.5, 0.3) }),
      K(1.4, { hips: [0, 0.8, -0.06], rot: [0.04, -0.3, 0], spine: [0.2, -0.1, 0], hilt: [-0.32, 1.04, 0.24], tip: [-0.4, 0.3, 0.5], off: 0.3, fl: plant(0.18, 0.16), fr: step(-0.18, 0.12, -0.34) }),
      K(1.7),
    ],
  },
  // A sole to the breastbone, for a man hiding behind his own blade.
  boot: {
    name: 'boot', fadeIn: 0.05, fadeOut: 0.25,
    keys: [
      K(0),
      K(0.22, { stop: true, hips: [0.02, 0.88, -0.06], rot: [-0.05, -0.1, 0.05], spine: [0.1, -0.1, -0.03], hilt: [-0.3, 1.3, 0.1], tip: [-0.3, 0.8, -0.5], fr: step(-0.12, 0.62, 0.24, 0.1) }),
      K(0.31, { stop: true, hips: [0.02, 0.88, -0.06], rot: [-0.05, -0.1, 0.05], spine: [0.1, -0.1, -0.03], hilt: [-0.3, 1.3, 0.1], tip: [-0.3, 0.8, -0.5], fr: step(-0.12, 0.62, 0.24, 0.1) }),
      K(0.41, { hips: [0.02, 0.92, 0.14], rot: [-0.26, 0.05, 0.05], spine: [0.02, 0.02, 0], hilt: [-0.34, 1.2, 0.06], tip: [-0.4, 0.7, -0.6], fr: step(-0.05, 0.98, 0.88, -0.75) }),
      K(0.49, { stop: true, hips: [0.02, 0.92, 0.16], rot: [-0.26, 0.05, 0.05], spine: [0.02, 0.02, 0], hilt: [-0.34, 1.2, 0.06], tip: [-0.4, 0.7, -0.6], fr: step(-0.05, 0.96, 0.86, -0.7) }),
      K(0.69, { hips: [0, 0.88, 0.1], rot: [0, -0.2, 0], spine: [0.1, -0.1, 0], fl: plant(0.14, 0.1, 0.2), fr: step(-0.14, 0.2, 0.3) }),
      K(0.93),
    ],
  },
  // The pommel in the teeth, when they are chest to chest.
  pommel: {
    name: 'pommel', fadeIn: 0.05, fadeOut: 0.25,
    keys: [
      K(0),
      K(0.2, { stop: true, hips: [-0.03, 0.86, -0.06], rot: [0.02, -0.7, 0], spine: [0.02, -0.4, 0], hilt: [-0.32, 1.42, 0.0], tip: [-0.2, 0.3, -0.93], fl: step(0.14, 0.1, 0.3) }),
      K(0.32, { stop: true, hips: [-0.03, 0.86, -0.06], rot: [0.02, -0.7, 0], spine: [0.02, -0.4, 0], hilt: [-0.32, 1.42, 0.0], tip: [-0.2, 0.3, -0.93], fl: step(0.14, 0.1, 0.3) }),
      K(0.41, { hips: [0, 0.84, 0.14], rot: [0.08, 0.1, 0], spine: [0.16, 0.2, 0], hilt: [-0.08, 1.4, 0.52], tip: [-0.2, 0.2, -0.95], fl: kf, fr: kb }),
      K(0.5, { stop: true, hips: [0, 0.84, 0.15], rot: [0.08, 0.14, 0], spine: [0.18, 0.24, 0], hilt: [-0.06, 1.38, 0.54], tip: [-0.2, 0.24, -0.94], fl: kf, fr: kb }),
      K(0.82),
    ],
  },
  // The point dragged through the floor, and the floor thrown at the player.
  drag: {
    name: 'drag', fadeIn: 0.08, fadeOut: 0.3,
    keys: [
      K(0),
      K(0.44, { hips: [-0.04, 0.76, -0.08], rot: [0.08, -0.9, 0], spine: [0.24, -0.6, 0], hilt: [-0.42, 0.86, -0.06], tip: [-0.42, -0.46, -0.78], fl: plant(0.15, 0.26) }),
      K(0.72, { stop: true, hips: [-0.05, 0.72, -0.12], rot: [0.1, -1.0, 0], spine: [0.28, -0.68, 0], hilt: [-0.42, 0.82, -0.14], tip: [-0.34, -0.44, -0.83], fl: plant(0.15, 0.26) }),
      K(0.84, { hips: [0, 0.72, 0.1], rot: [0.1, -0.3, 0], spine: [0.3, -0.2, 0], hilt: [-0.32, 0.74, 0.42], tip: [-0.3, -0.42, 0.86], fl: kf, fr: kb }),
      K(0.92, { hips: [0.02, 0.8, 0.16], rot: [-0.02, 0.1, 0], spine: [0.04, 0.16, 0], hilt: [-0.06, 1.3, 0.56], tip: [0.0, 0.62, 0.78], fl: kf, fr: kb }),
      K(1.02, { stop: true, hips: [0.02, 0.88, 0.12], rot: [-0.08, 0.3, 0], spine: [-0.16, 0.3, 0], hilt: [0.08, 1.7, 0.2], tip: [0.2, 0.86, -0.46], fl: kf, fr: plant(-0.17, -0.3, 0.9) }),
      K(1.5),
    ],
  },
  // Flat of the blade across the line of a rocket.
  swat: {
    name: 'swat', fadeIn: 0.02, fadeOut: 0.2,
    keys: [
      upper(K(0, { spine: [0.02, -0.4, 0], hilt: [-0.3, 1.3, 0.2], tip: [-0.7, 0.6, 0.2] })),
      upper(K(0.07, { spine: [0.08, 0.1, 0], hilt: [0.0, 1.24, 0.52], tip: [0.1, 0.4, 0.91] })),
      upper(K(0.16, { spine: [0.06, 0.5, 0], hilt: [0.28, 1.3, 0.34], tip: [0.86, 0.46, 0.1] })),
      upper(K(0.28, { spine: [0.04, 0.4, 0], hilt: [0.26, 1.34, 0.26], tip: [0.7, 0.6, -0.2] })),
      upper(K(0.6)),
    ],
  },
  block: {
    name: 'block', fadeIn: 0.02, fadeOut: 0.18,
    keys: [
      upper(K(0, { spine: [0.06, -0.1, 0], hilt: [-0.2, 1.16, 0.42], tip: [0.74, 0.66, 0.1] })),
      upper(K(0.06, { spine: [-0.02, -0.1, 0], hilt: [-0.2, 1.2, 0.35], tip: [0.76, 0.64, 0.04] })),
      upper(K(0.2, { spine: [0.06, -0.1, 0], hilt: [-0.18, 1.18, 0.38], tip: [0.5, 0.8, 0.2] })),
      upper(K(0.42)),
    ],
  },
  parry: {
    name: 'parry', fadeIn: 0.02, fadeOut: 0.18,
    keys: [
      upper(K(0, { spine: [0.06, -0.3, 0], hilt: [-0.24, 1.2, 0.36], tip: [-0.3, 0.8, 0.5] })),
      upper(K(0.09, { spine: [0.06, 0.1, 0], hilt: [-0.02, 1.2, 0.5], tip: [0.2, 0.7, 0.66] })),
      upper(K(0.18, { spine: [0.0, 0.44, 0], hilt: [0.24, 1.26, 0.36], tip: [0.8, 0.56, 0.1] })),
      upper(K(0.3, { stop: true, spine: [0.0, 0.4, 0], hilt: [0.24, 1.3, 0.28], tip: [0.66, 0.7, -0.2] })),
      upper(K(0.6)),
    ],
  },
  reel: {
    name: 'reel', fadeIn: 0.03, fadeOut: 0.3,
    keys: [
      K(0, { hilt: [-0.16, 1.3, 0.4], tip: [-0.1, 0.94, 0.3] }),
      // All that steel goes back over his shoulder and takes him with it.
      K(0.13, { hips: [0, 0.91, -0.18], rot: [-0.2, -0.54, 0.06], spine: [-0.34, -0.42, 0.08], head: [-0.24, 0, 0], hilt: [-0.4, 1.64, -0.06], tip: [-0.5, 0.5, -0.7], look: 0.1, off: 0.1, hl: arm(0.5, 0.18, 0.1), fl: step(0.16, 0.24, 0.16, -0.4) }),
      K(0.34, { hips: [0.02, 0.86, -0.28], rot: [-0.12, -0.68, 0.08], spine: [-0.16, -0.5, 0.12], head: [-0.06, 0, 0.05], hilt: [-0.52, 1.34, -0.18], tip: [-0.7, -0.06, -0.71], off: 0, hl: arm(0.54, 0.08, 0.08), look: 0.1, fl: plant(0.18, 0.02), fr: step(-0.2, 0.16, -0.6) }),
      K(0.58, { hips: [0.03, 0.76, -0.3], rot: [0.04, -0.6, 0.06], spine: [0.14, -0.42, 0.12], head: [0.16, 0, 0], hilt: [-0.5, 1.04, -0.06], tip: [-0.6, -0.62, -0.5], off: 0, hl: arm(0.44, -0.1, 0.18), look: 0, fl: step(0.18, 0.12, -0.04), fr: plant(-0.2, -0.66, 0.5) }),
      // Doubled up over it, the point in the floor beside him.
      K(0.82, { stop: true, hips: [0.02, 0.66, -0.3], rot: [0.18, -0.5, 0.05], spine: [0.44, -0.32, 0.1], head: [0.38, 0, 0], hilt: [-0.45, 0.9, 0.04], tip: [-0.5, -0.8, -0.34], off: 0, hl: at(0.25, 0.66, -0.06), look: 0, fl: plant(0.18, -0.1), fr: plant(-0.2, -0.66, 0.5) }),
      K(1.16, { hips: [0.04, 0.69, -0.28], rot: [0.14, -0.46, 0.07], spine: [0.36, -0.28, 0.14], head: [0.26, 0, -0.05], hilt: [-0.46, 0.93, 0.03], tip: [-0.52, -0.78, -0.36], off: 0, hl: at(0.26, 0.67, -0.05), look: 0.1, fl: plant(0.18, -0.1), fr: plant(-0.2, -0.66, 0.5) }),
      K(1.44, { stop: true, hips: [0.02, 0.68, -0.28], rot: [0.16, -0.44, 0.05], spine: [0.4, -0.24, 0.08], head: [0.14, 0, 0], hilt: [-0.45, 0.92, 0.04], tip: [-0.5, -0.8, -0.34], off: 0, hl: at(0.25, 0.67, -0.05), look: 0.4, fl: plant(0.18, -0.1), fr: plant(-0.2, -0.66, 0.5) }),
      K(1.68, { hips: [0, 0.8, -0.1], rot: [0.06, -0.45, 0], spine: [0.2, -0.2, 0], hilt: [-0.34, 1.12, 0.12], tip: [-0.5, 0.3, -0.6], off: 0.5, fl: plant(0.16, 0.06), fr: step(-0.18, 0.1, -0.4) }),
      K(1.9),
    ],
  },
  broken: {
    name: 'broken', fadeIn: 0.08, fadeOut: 0.3,
    keys: [
      K(0, { hips: [0, 0.84, -0.08], spine: [0.1, -0.2, 0], hilt: [-0.34, 1.2, 0.1], tip: [-0.5, 0.2, -0.8], off: 0, hl: arm(0.4, -0.1, 0.2), look: 0.2 }),
      K(0.34, { hips: [0, 0.64, -0.04], rot: [0.12, -0.1, 0], spine: [0.4, -0.05, 0.04], head: [0.4, 0, 0], hilt: [-0.16, 1.2, 0.46], tip: [0.0, -0.99, 0.1], off: 0.3, hl: arm(0.2, -0.3, 0.3), look: 0, fl: plant(0.17, 0.34), fr: plant(-0.16, -0.36, 1) }),
      K(0.54, { stop: true, hips: [0, 0.45, -0.06], rot: [0.18, 0, 0], spine: [0.56, 0, 0.02], head: [0.5, 0, 0], hilt: [-0.03, 1.13, 0.44], tip: [0.0, -0.99, 0.06], look: 0, fl: plant(0.18, 0.34), fr: plant(-0.16, -0.4, 1.15) }),
      K(1.3, { hips: [0, 0.46, -0.05], rot: [0.16, 0, 0], spine: [0.46, 0, 0.02], head: [0.42, 0, 0], hilt: [-0.03, 1.14, 0.44], tip: [0.0, -0.99, 0.06], look: 0, fl: plant(0.18, 0.34), fr: plant(-0.16, -0.4, 1.15) }),
      K(2.1, { hips: [0, 0.44, -0.06], rot: [0.18, 0, 0], spine: [0.58, 0, 0.02], head: [0.5, 0, 0], hilt: [-0.03, 1.12, 0.44], tip: [0.0, -0.99, 0.06], look: 0, fl: plant(0.18, 0.34), fr: plant(-0.16, -0.4, 1.15) }),
      K(6, { stop: true, hips: [0, 0.47, -0.04], rot: [0.12, 0, 0], spine: [0.36, 0, 0], head: [0.1, 0, 0], hilt: [-0.03, 1.15, 0.44], tip: [0.0, -0.99, 0.06], look: 0.4, fl: plant(0.18, 0.34), fr: plant(-0.16, -0.4, 1.15) }),
    ],
  },
  rise: {
    name: 'rise', fadeIn: 0.05, fadeOut: 0.3,
    keys: [
      K(0, { hips: [0, 0.47, -0.04], rot: [0.12, 0, 0], spine: [0.36, 0, 0], hilt: [-0.03, 1.15, 0.44], tip: [0.0, -0.99, 0.06], fl: plant(0.18, 0.34), fr: plant(-0.16, -0.4, 1.15) }),
      K(0.44, { hips: [0, 0.8, 0.02], rot: [0.04, 0, 0], spine: [0.14, 0, 0], hilt: [-0.05, 1.22, 0.42], tip: [-0.1, -0.9, 0.3], fl: plant(0.18, 0.34), fr: plant(-0.16, -0.36, 0.6) }),
      K(0.72, { stop: true, hips: [0, 0.94, 0], rot: [-0.06, 0, 0], spine: [-0.18, 0, 0], head: [-0.2, 0, 0], hilt: [-0.42, 1.3, 0.2], tip: [-0.6, 0.76, 0.2], off: 0, hl: arm(0.5, 0.06, 0.1), fl: plant(0.18, 0.24), fr: plant(-0.16, -0.2, 0.2) }),
      K(1.1),
    ],
  },
  // The blade upright before the helm, and down.
  salute: {
    name: 'salute', fadeIn: 0.1, fadeOut: 0.3,
    keys: [
      K(0, { ...CARRY, fl: plant(0.13, 0.03), fr: plant(-0.13, -0.02), rot: [0, 0, 0], hips: [0, 0.95, 0] }),
      K(0.55, { stop: true, hips: [0, 0.96, 0], rot: [0, 0, 0], spine: [-0.02, 0, 0], hilt: [-0.02, 1.3, 0.34], tip: [0, 1, 0.02], edge: [1, 0, 0], fl: plant(0.13, 0.03), fr: plant(-0.13, -0.02) }),
      K(1.15, { stop: true, hips: [0, 0.96, 0], rot: [0, 0, 0], spine: [0.02, 0, 0], head: [0.12, 0, 0], hilt: [-0.02, 1.32, 0.33], tip: [0, 1, 0.02], edge: [1, 0, 0], fl: plant(0.13, 0.03), fr: plant(-0.13, -0.02) }),
      K(1.4, { hips: [0, 0.92, 0], rot: [0, -0.3, 0], spine: [0.04, -0.2, 0], hilt: [-0.4, 1.06, 0.36], tip: [-0.76, -0.34, 0.5], fl: step(0.14, 0.1, 0.14), fr: plant(-0.15, -0.12) }),
      K(1.85),
    ],
  },
};

export const CLIPS: Readonly<Record<BladeId, Readonly<Record<string, MoveClip>>>> = { ot_retainer: RETAINER, ot_incumbent: INCUMBENT };
export const clipFor = (id: BladeId, name: string): MoveClip | null => CLIPS[id][name] ?? null;

/** How his legs carry him between moves: low and one foot ahead, under whatever his arms are doing. */
export const FOOTING: Readonly<Record<BladeId, PostureShape>> = {
  ot_retainer: { ...postureShape('stand'), drop: 0.045, stagger: 0.12 },
  ot_incumbent: { ...postureShape('stand'), drop: 0.02, stagger: 0.13 },
};

/** What the animator needs to know of the sword in his hands. */
export const swordOpts = (look: BladeLook): SwordHold => (HOLDS.get(look) ?? HOLDS.set(look, { object: look.sword, left: SWORDS[look.id].left }).get(look)!);
const HOLDS = new WeakMap<BladeLook, SwordHold>();

export { MOVES, type MoveName };

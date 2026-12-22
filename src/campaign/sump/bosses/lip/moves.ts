import type { MoveClip, MoveKey } from '../../../../characters/animation/moveClip';

export const DRILL_TIME = 0.96;
export const RAM_TIME = 1.12;

type V = MoveKey['hips'];
function brace(t: number, hips: V, spine: V, hand: V): MoveKey {
  return {
    t, hips, spine, rot: [0, spine[1] * 0.25, 0], head: [-spine[0] * 0.55, 0, 0],
    fl: { p: [0.3, 0.06, 0.12], plant: true }, fr: { p: [-0.28, 0.06, -0.14], plant: true },
    hl: { p: hand }, hr: { p: [-hand[0], hand[1], hand[2]] },
  };
}
const ready = (t: number) => brace(t, [0, 0.88, 0], [0.2, 0, 0], [0.56, -0.33, 0.26]);

// Hoist the cutters overhead, pile both into the road and lean into the handles while the seam runs.
export const DRILL: MoveClip = {
  name: 'lipDrill', fadeIn: 0.12, fadeOut: 0.18, keys: [
    ready(0),
    brace(0.32, [-0.05, 0.8, -0.07], [0.12, -0.24, 0.04], [0.72, 0.05, 0.38]),
    { ...brace(0.69, [0, 0.95, -0.1], [-0.22, 0.06, 0], [0.51, 0.65, 0.28]), stop: true },
    { ...brace(DRILL_TIME, [0, 0.62, 0.08], [0.72, 0, 0], [0.48, -0.19, 0.74]), stop: true },
    brace(1.13, [0, 0.69, 0.05], [0.63, -0.07, 0], [0.49, -0.24, 0.65]),
    brace(1.47, [0, 0.65, 0.07], [0.71, 0.09, 0], [0.48, -0.2, 0.71]),
    ready(1.94),
  ],
};

// Leave the real running gait under his shoulders once the brake comes off.
export const RAM: MoveClip = {
  name: 'lipRam', fadeIn: 0.12, fadeOut: 0.15, keys: [
    ready(0),
    brace(0.48, [0.08, 0.78, -0.09], [0.34, 0.21, -0.11], [0.69, -0.1, 0.28]),
    { ...brace(0.92, [0, 0.72, -0.14], [0.49, 0, 0], [0.49, 0.21, 0.53]), stop: true },
    ...[RAM_TIME, RAM_TIME + 1.7].map(t => ({
      ...brace(t, [0, 0.81, 0], [0.41, 0, 0], [0.42, 0.23, 0.7]), legs: 0, body: 0,
    })),
  ],
};

export const JAM: MoveClip = {
  name: 'lipJam', fadeIn: 0.09, fadeOut: 0.18, keys: [
    brace(0, [0, 0.78, 0.08], [0.5, 0, 0], [0.48, 0.19, 0.51]),
    brace(0.19, [-0.08, 0.9, -0.15], [-0.21, 0.21, -0.1], [0.75, 0.16, 0.36]),
    { ...brace(0.51, [0.1, 0.63, 0], [0.59, -0.22, -0.16], [0.68, -0.31, 0.36]), stop: true },
    brace(1.53, [0.08, 0.66, 0], [0.53, -0.15, -0.12], [0.61, -0.37, 0.37]),
  ],
};

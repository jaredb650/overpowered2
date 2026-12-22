import type { HoundExecution } from './rules';

/** Seconds on the player's clock, from the moment the hands meet the dog. The body, the eye, the hands and the sounds share them. */
export const JAW = { crack: 0.80, tear: 0.86, split: 1.20, throwUpper: 1.50, throwLower: 1.80, end: 2.12 } as const;
/** `held`: driven into the floor and kept there a moment before the body is let go of. */
export const SLAM = { hoist: 0.30, hit: 0.72, held: 0.86, letGo: 0.92, end: 1.28 } as const;
export const STOMP = { up: 0.36, hit: 0.56, end: 1.00 } as const;
export const WRENCH = { plant: 0.36, grip: 0.50, first: 0.82, snap: 1.18, letGo: 1.34, end: 1.66 } as const;

export const KILL_AT: Record<HoundExecution, number> = {
  houndJawRip: JAW.split, houndSlam: SLAM.held, houndStomp: STOMP.hit, houndWrench: WRENCH.snap,
};
export const END_AT: Record<HoundExecution, number> = {
  houndJawRip: JAW.end, houndSlam: SLAM.end, houndStomp: STOMP.end, houndWrench: WRENCH.end,
};

/** The eye over the player's own feet, metres and degrees: x right, z back, `down` below level. */
export interface EyeKey { t: number; x: number; h: number; z: number; yaw: number; down: number; fov: number }
const eye = (t: number, x: number, h: number, z: number, yaw: number, down: number, fov: number): EyeKey => ({ t, x, h, z, yaw, down, fov });

/**
 * Where the dog is, by its head (the hands are on it, and the body follows): x right, y above the floor, z back toward
 * the player. `pitch` and `roll` are the whole animal's, nose up negative; `neck`, `head` and `jaw` the joints', radians.
 */
export interface DogKey { t: number; x: number; y: number; z: number; pitch: number; yaw: number; roll: number; neck: number; head: number; jaw: number }
const dog = (t: number, x: number, y: number, z: number, pitch: number, yaw: number, roll: number, neck: number, head: number, jaw: number): DogKey =>
  ({ t, x, y, z, pitch, yaw, roll, neck, head, jaw });

export const EYES: Record<HoundExecution, readonly EyeKey[]> = {
  houndJawRip: [
    eye(-0.3, 0, 1.63, 0, 0, 6, 74),
    eye(0, 0, 1.60, 0.02, 0, 5, 73),
    // Rocked back by the weight of it, then every lunge gives another inch.
    eye(0.09, 0.01, 1.56, 0.13, 0, 1, 71),
    eye(0.24, 0, 1.60, 0.08, 0, 4, 70),
    eye(0.34, -0.02, 1.58, 0.13, -1, 2, 69),
    eye(0.46, 0, 1.61, 0.07, 1, 5, 69),
    eye(0.57, 0.02, 1.58, 0.13, 1, 2, 68),
    eye(0.72, 0, 1.56, 0.10, 0, 5, 66),
    eye(JAW.crack, 0, 1.60, 0.12, 0, 6, 68),
    eye(1.0, 0, 1.63, 0.19, 0, 6, 73),
    eye(JAW.split, 0, 1.66, 0.22, 0, 9, 77),
    eye(1.34, -0.02, 1.64, 0.18, -4, 15, 75),
    eye(JAW.throwUpper, -0.05, 1.62, 0.10, -13, 11, 75),
    eye(1.66, 0, 1.62, 0.10, 2, 14, 74),
    eye(JAW.throwLower, 0.05, 1.62, 0.06, 13, 13, 75),
    eye(JAW.end, 0, 1.63, 0, 0, 6, 74),
  ],
  houndSlam: [
    eye(-0.3, 0, 1.63, 0, 0, 5, 74),
    eye(0, 0, 1.61, 0.03, 0, 5, 73),
    eye(0.09, 0.02, 1.57, 0.13, 1, 3, 71),
    eye(SLAM.hoist, 0, 1.60, 0.10, 2, 4, 70),
    eye(0.50, 0.03, 1.67, 0.08, 4, 0, 74),
    eye(0.62, 0, 1.40, -0.02, 1, 28, 74),
    eye(SLAM.hit, -0.02, 1.08, -0.08, 0, 50, 70),
    eye(0.79, -0.02, 1.03, -0.08, 0, 53, 69),
    eye(SLAM.letGo, 0, 1.11, -0.06, 0, 48, 71),
    eye(SLAM.end, 0, 1.63, 0, 0, 16, 74),
  ],
  houndStomp: [
    eye(0, 0, 1.63, 0, 0, 40, 74),
    eye(STOMP.up, 0, 1.68, 0.03, 0, 54, 71),
    eye(STOMP.hit, 0, 1.50, -0.03, 0, 60, 69),
    eye(0.66, 0, 1.47, -0.03, 0, 60, 69),
    eye(STOMP.end, 0, 1.63, 0, 0, 34, 74),
  ],
  houndWrench: [
    eye(0, 0, 1.63, 0, 0, 40, 74),
    eye(WRENCH.plant, 0, 1.34, -0.06, 0, 50, 72),
    eye(WRENCH.grip, 0, 1.22, -0.06, 0, 55, 70),
    eye(0.72, 0, 1.28, 0, 2, 53, 69),
    eye(WRENCH.first, 0, 1.33, 0.03, 4, 50, 68),
    eye(0.98, 0, 1.27, -0.02, -2, 53, 68),
    eye(WRENCH.snap, 0, 1.38, 0.05, 5, 49, 70),
    eye(WRENCH.letGo, 0, 1.43, 0.05, 2, 48, 72),
    eye(WRENCH.end, 0, 1.63, 0, 0, 28, 74),
  ],
};

export const DOGS: Partial<Record<HoundExecution, readonly DogKey[]>> = {
  houndJawRip: [
    dog(0,    0,     1.53, -0.70, -0.70, 0,     0,     0.16, 0.10, 0.80),
    dog(0.08, 0.01,  1.53, -0.45, -0.78, 0.03,  0.03,  0.22, 0.08, 0.72),
    dog(0.20, -0.02, 1.54, -0.57, -0.80, -0.05, -0.04, 0.18, 0.10, 0.46),
    dog(0.33, 0.03,  1.54, -0.41, -0.76, 0.07,  0.06,  0.20, 0.06, 0.90),
    dog(0.45, -0.03, 1.55, -0.57, -0.82, -0.08, -0.07, 0.20, 0.10, 0.40),
    dog(0.56, 0.01,  1.54, -0.40, -0.76, 0.06,  0.05,  0.18, 0.04, 0.92),
    dog(0.70, 0,     1.53, -0.50, -0.80, 0,     0.02,  0.18, 0.06, 0.80),
    dog(JAW.crack, 0, 1.53, -0.52, -0.80, 0, 0.12, 0.18, 0.02, 1.16),
    dog(1.0,  0,     1.42, -0.68, -0.84, 0,     0.34,  0.10, 0.02, 1.0),
    dog(JAW.split, 0, 1.34, -0.84, -0.92, 0,    0.50,  0.02, 0,    0.7),
  ],
  houndSlam: [
    dog(0,    0,     1.55, -0.72, -0.74, 0,     0,    0,     0.04,  0.80),
    dog(0.08, 0.02,  1.57, -0.52, -0.82, 0.04,  0.04, -0.16, 0,     0.66),
    dog(0.19, -0.02, 1.58, -0.60, -0.84, -0.10, -0.08, -0.20, 0.10, 0.30),
    dog(SLAM.hoist, 0.02, 1.57, -0.55, -0.82, 0.08, 0.05, -0.18, 0, 0.80),
    dog(0.50, 0.10,  1.88, -0.62, -1.06, 0.10,  0.40, -0.20, -0.16, 0.60),
    dog(0.62, 0.06,  1.10, -0.72, -0.44, 0.05,  1.75, -0.10, -0.06, 0.72),
    dog(SLAM.hit, 0, 0.17, -0.74, 0.06, 0,      2.75, -0.32, -0.30, 0.90),
    dog(0.80, 0,     0.20, -0.75, 0.02, 0,      2.80, -0.22, -0.18, 0.80),
  ],
};

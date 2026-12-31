/**
 * Right-leg poses in view space. The other side mirrors the whole hinge. Knee positions are percent across,
 * percent down and depth in metres. Thigh yaw, elevation, roll, knee bend and ankle angles are in degrees.
 */
import { AXE_KICK, DIVE_KICK, FLYING_SIDE_KICK, GROUND_SIDE_KICK, KICK, ROUNDHOUSE, SPINNING_BACK_KICK, TORNADO } from '../../melee/kickData';
import type { Key, Keyed } from './keyed';
import type { CamKey } from './types';

/** Let the shin trail outside the knee until the hip turns it across the target. */
export const ROUNDHOUSE_KEYS: Keyed = {
  keys: [
    { t: 0, knee: [85, 128, 0.58], thigh: [-12, 21, 13], bend: 80, point: 12 },
    { t: 0.037, knee: [73, 89, 0.67], thigh: [-4, 35, 36], bend: 103, point: 19 },
    { t: 0.069, knee: [64, 63, 0.75], thigh: [3, 51, 68], bend: 110, point: 26 },
    { t: 0.094, knee: [62, 53, 0.83], thigh: [7, 55, 88], bend: 106, point: 34 },
    { t: 0.113, knee: [64, 48, 0.9], thigh: [14, 53, 98], bend: 96, point: 43 },
    { t: 0.133, knee: [67, 45, 0.95], thigh: [28, 47, 98], bend: 78, point: 48 },
    { t: 0.151, knee: [70, 43, 0.98], thigh: [45, 38, 88], bend: 52, point: 51 },
    { t: ROUNDHOUSE.impactAt, knee: [70.5, 44, 1], thigh: [62, 21, 51], bend: 27, point: 52 },
    { t: 0.189, knee: [58, 52, 0.98], thigh: [80, 33, 41], bend: 21, point: 51 },
    { t: 0.213, knee: [43, 59, 0.93], thigh: [93, 39, 39], bend: 24, point: 48 },
    { t: 0.235, knee: [38, 60, 0.88], thigh: [92, 40, 42], bend: 39, point: 43 },
    { t: 0.27, knee: [40, 66, 0.81], thigh: [71, 44, 40], bend: 73, point: 36 },
    { t: 0.31, knee: [50, 80, 0.74], thigh: [35, 42, 27], bend: 104, point: 28 },
    { t: 0.38, knee: [62, 116, 0.64], thigh: [6, 30, 9], bend: 98, point: 17 },
    { t: ROUNDHOUSE.duration, knee: [66, 141, 0.59], thigh: [0, 20, 0], bend: 75, point: 10 },
  ],
  dip: [0.048, 0.318, ROUNDHOUSE.duration - 0.01], impact: ROUNDHOUSE.impactAt, give: 0, giveFor: 0.004, stick: 0.004, aim: 0.55,
};
export const ROUNDHOUSE_CAM: readonly CamKey[] = [
  [0, 0, 0, 0, 0], [0.080, -0.9, -4.5, -1.8, -2], [0.130, -0.3, -1.4, 1.2, 0], [0.172, -0.2, 0.8, 3, 1], [0.208, -0.8, 6, 3.9, 0],
  [0.255, -1.2, 4.8, 2.8, -1.5], [0.325, 0, 0, 0, 0],
];

/** The left knee thrown up first: the jump comes off it, and it drops away as the right leg goes past. */
export const TORNADO_LEAD: Keyed = {
  keys: [
    { t: 0, knee: [20, 124, 0.6], thigh: [-6, 28, 4], bend: 94, point: 16 },
    { t: 0.028, knee: [23, 79, 0.65], thigh: [-5, 43, 11], bend: 116, point: 23 },
    { t: 0.052, knee: [27, 47, 0.74], thigh: [-2, 55, 19], bend: 129, point: 32 },
    { t: 0.069, knee: [31, 36, 0.8], thigh: [2, 62, 24], bend: 132, point: 36 },
    { t: 0.09, knee: [37, 44, 0.78], thigh: [7, 57, 27], bend: 126, point: 39 },
    { t: 0.117, knee: [42, 77, 0.71], thigh: [12, 42, 22], bend: 110, point: 33 },
    { t: 0.15, knee: [48, 137, 0.61], thigh: [12, 23, 10], bend: 80, point: 21 },
  ],
  dip: [1, 2, 3], impact: 9, give: 0, giveFor: 0.01, stick: 0, aim: 0,
};
export const TORNADO_KEYS: Keyed = {
  keys: [
    { t: 0, knee: [89, 139, 0.59], thigh: [-18, 20, 6], bend: 75, point: 10 },
    { t: 0.04, knee: [85, 115, 0.65], thigh: [-14, 27, 24], bend: 89, point: 18 },
    { t: 0.075, knee: [73, 79, 0.75], thigh: [-4, 42, 53], bend: 110, point: 28 },
    { t: 0.105, knee: [65, 56, 0.82], thigh: [5, 55, 82], bend: 115, point: 36 },
    { t: 0.124, knee: [63, 47, 0.89], thigh: [13, 57, 102], bend: 105, point: 43 },
    { t: 0.142, knee: [64, 41, 0.95], thigh: [32, 49, 103], bend: 78, point: 49 },
    { t: 0.159, knee: [66, 39, 0.98], thigh: [52, 37, 88], bend: 48, point: 52 },
    { t: TORNADO.impactAt, knee: [65.5, 42, 1], thigh: [69, 29, 63], bend: 24, point: 53 },
    { t: 0.199, knee: [48, 54, 0.95], thigh: [88, 41, 48], bend: 21, point: 52 },
    { t: 0.224, knee: [34, 62, 0.89], thigh: [97, 45, 40], bend: 27, point: 47 },
    { t: 0.253, knee: [31, 66, 0.85], thigh: [94, 46, 41], bend: 52, point: 44 },
    { t: 0.291, knee: [39, 73, 0.8], thigh: [66, 45, 36], bend: 87, point: 36 },
    { t: 0.335, knee: [50, 87, 0.74], thigh: [31, 39, 22], bend: 105, point: 26 },
    { t: 0.397, knee: [57, 120, 0.65], thigh: [6, 27, 9], bend: 88, point: 15 },
    { t: TORNADO.duration, knee: [60, 142, 0.6], thigh: [0, 18, 0], bend: 64, point: 8 },
  ],
  dip: [0.045, 0.365, 0.520], impact: TORNADO.impactAt, give: 0, giveFor: 0.004, stick: 0.005, aim: 1.32, aimRight: 0.17, aimKnee: 0.80, aimOut: [0, 0.105],
};
export const TORNADO_CAM: readonly CamKey[] = [
  [0, 0, 0, 0, 0], [0.025, -2, -3.5, -1, -4.5], [0.068, -0.6, -10, -0.6, 3], [0.112, 0.2, -7, 2.6, 10], [0.140, 0, -3, 4.6, 13.5],
  [0.178, -0.2, 0.8, 7, 15], [0.222, -0.7, 10, 8, 13], [0.280, -0.6, 6.4, 5, 6], [0.355, 0, 0, 0, 0],
];

export const AXE_KEYS: Keyed = {
  keys: [
    { t: 0, knee: [82, 124, 0.58], thigh: [4.1, 46.1, 16.9], bend: 117.3, point: 7.3, twist: 5.7 },
    { t: 0.070, knee: [83, 58, 0.68], thigh: [3.8, 53.1, 15.0], bend: 118.7, point: 17.4, twist: 11.1 },
    { t: 0.100, knee: [82, 45, 0.75], thigh: [5.0, 55.1, 16.9], bend: 91.8, point: 19.8, twist: 0.9 },
    { t: 0.119, knee: [80, 40, 0.79], thigh: [6.3, 57.1, 10.3], bend: 63.8, point: 21.5, twist: -10.3 },
    { t: 0.137, knee: [76, 31.5, 0.84], thigh: [7.8, 59.1, -1.4], bend: 46.7, point: 17.1, twist: -12.4 },
    { t: 0.157, knee: [72, 25, 0.87], thigh: [9.7, 61.6, -17.3], bend: 42.7, point: 5.7, twist: -3.4 },
    { t: 0.176, knee: [68.8, 22.3, 0.89], thigh: [11.3, 62.7, -25.3], bend: 45.7, point: 0.9, twist: 2.2 },
    { t: 0.198, knee: [66.4, 25.3, 0.9], thigh: [11.8, 60.6, -29.7], bend: 46.4, point: -2.7, twist: 6.8 },
    { t: 0.215, knee: [65, 30, 0.91], thigh: [11.9, 58.0, -28.9], bend: 48.6, point: -8.4, twist: 8.6 },
    { t: 0.228, knee: [64.1, 34.4, 0.92], thigh: [12.1, 55.1, -25.5], bend: 56.2, point: -19.9, twist: 9.2 },
    { t: AXE_KICK.impactAt, knee: [63.4, 38.8, 0.93], thigh: [12.4, 52.9, -22.7], bend: 65.2, point: -25, twist: 9.2 },
    { t: 0.256, knee: [63.2, 44.5, 0.93], thigh: [11.7, 50.1, -21.5], bend: 69.9, point: -25, twist: 7.8 },
    { t: 0.276, knee: [63.4, 55.5, 0.91], thigh: [10.8, 46.1, -18.5], bend: 82.4, point: -43.7, twist: 5.4 },
    { t: 0.294, knee: [65, 68, 0.87], thigh: [10.5, 44.5, -17.6], bend: 96.3, point: -43.1, twist: -0.5 },
    { t: 0.314, knee: [67, 82, 0.8], thigh: [10.0, 46.2, -11.5], bend: 105.9, point: -22.0, twist: -12.1 },
    { t: 0.365, knee: [68, 104, 0.69], thigh: [6.8, 47.6, -1.5], bend: 111.3, point: 14.7, twist: -7.8 },
    { t: 0.415, knee: [73, 130, 0.62], thigh: [4.3, 47.8, 8.6], bend: 117.9, point: 31.1, twist: 3.8 },
    { t: AXE_KICK.duration, knee: [76, 142, 0.6], thigh: [4.3, 47.8, 11.3], bend: 119.0, point: 29.9, twist: 6.4 },
  ],
  dip: [0.070, 0.350, AXE_KICK.duration - 0.01], impact: AXE_KICK.impactAt, give: 0, giveFor: 0.004, stick: 0.006, aim: 0.5,
};
export const AXE_CAM: readonly CamKey[] = [
  [0, 0, 0, 0, 0], [0.060, 0.4, -0.6, -1, -1.5], [0.158, 6.6, -0.4, -1.6, 5], [0.188, 7.4, -0.3, -1.6, 5], [0.216, 6, -0.2, -0.9, 3.8], [0.243, 1.8, 0, 0, 1], [0.264, -1.4, 0.2, 0.8, -3],
  [0.292, -4.2, 0.5, 1.4, -6.5], [0.336, -2.6, 0.4, 0.8, -4], [0.405, 0, 0, 0, 0],
];

/** Heel rises through the turn. Finish turning the toes down as the knee opens. */
export const SPIN_KEYS: Keyed = {
  keys: [
    { t: 0, knee: [90, 132, 0.64], thigh: [-8, 21, 8], bend: 76, point: 10 },
    { t: 0.065, knee: [76, 111, 0.67], thigh: [-3, 30, 26], bend: 95, point: 14 },
    { t: 0.12, knee: [56, 83, 0.7], thigh: [7, 41, 53], bend: 112, point: 16 },
    { t: 0.168, knee: [44, 65, 0.73], thigh: [16, 47, 72], bend: 123, point: 12 },
    { t: 0.207, knee: [42, 56, 0.75], thigh: [24, 49, 87], bend: 126, point: 6 },
    { t: 0.241, knee: [45, 54, 0.76], thigh: [32, 45, 94], bend: 117, point: -1 },
    { t: 0.27, knee: [49, 57, 0.79], thigh: [40, 38, 96], bend: 98, point: -6 },
    { t: 0.295, knee: [54, 61, 0.82], thigh: [46, 25, 100], bend: 77, point: -9 },
    { t: 0.315, knee: [59, 62, 0.92], thigh: [51, 14, 118], bend: 50, point: -11 },
    { t: SPINNING_BACK_KICK.impactAt, knee: [63, 57, 1.13], thigh: [55, 17, 145], bend: 21, point: -13 },
    { t: 0.36, knee: [63, 57, 1.16], thigh: [56, 17, 145], bend: 20, point: -13 },
    { t: 0.38, knee: [62, 58, 1.09], thigh: [54, 18, 143], bend: 29, point: -12 },
    { t: 0.414, knee: [56, 69, 0.89], thigh: [47, 20, 102], bend: 67, point: -8 },
    { t: 0.45, knee: [52, 74, 0.78], thigh: [32, 33, 95], bend: 100, point: 0 },
    { t: 0.495, knee: [56, 95, 0.69], thigh: [16, 34, 54], bend: 106, point: 9 },
    { t: 0.55, knee: [63, 123, 0.64], thigh: [7, 27, 22], bend: 89, point: 14 },
    { t: SPINNING_BACK_KICK.duration, knee: [68, 143, 0.6], thigh: [3, 21, 9], bend: 75, point: 10 },
  ],
  dip: [0.070, 0.460, 0.600], impact: SPINNING_BACK_KICK.impactAt, give: 0, giveFor: 0.004, stick: 0.004, aim: 0.5,
};
/** One whole turn to the left, quick at first and braked into the target, which then stays still under the heel. */
export const SPIN_CAM: readonly CamKey[] = [
  [0, 0, 0, 0, 0], [0.060, -1.6, 40, 2.4, -3.5], [0.100, -2.2, 105, 4, -5], [0.140, -2.6, 180, 4.6, -6], [0.180, -2.4, 253, 4, -6], [0.220, -1.8, 312, 3, -5],
  [0.265, -1, 350, 1.8, -2.5], [0.300, -0.8, 360, 0.9, -1], [SPINNING_BACK_KICK.impactAt, -1.6, 360, 0, 0], [0.368, 0.4, 360, -1, 1],
  [0.450, 0, 360, 0, 0], [SPINNING_BACK_KICK.duration, 0, 360, 0, 0],
];

/** The same path for the left leg. */
export const mirrored = (cam: readonly CamKey[]): readonly CamKey[] => cam.map(([t, p, y, r, h]) => [t, p, -y, -r, h] as const);

export type { Key };

// ---------------------------------------------------------------------------------------------------------------------
// The straight kicks (Astra's review of the other six, 2026-12-31): the boot into his chest and not his belt, both feet of the dive
// together, and a side kick's chamber that shows a folded leg. They stay out (`live`) until they meet him.
// ---------------------------------------------------------------------------------------------------------------------

export const SPARTA_KEYS: Keyed = {
  keys: [
    { t: 0, knee: [79, 122, 0.6], thigh: [4.4, 49.4, 24.2], bend: 116.4, point: 10.4, twist: 10.7 },
    { t: 0.045, knee: [75, 80, 0.67], thigh: [5.7, 53.0, -5.7], bend: 111.8, point: 12.9, twist: -8.9 },
    { t: 0.078, knee: [69.5, 56, 0.77], thigh: [9.8, 58.2, -16.7], bend: 115.8, point: -1.3, twist: -17.1 },
    { t: 0.108, knee: [62.8, 52.3, 0.83], thigh: [18.4, 55.2, -4.7], bend: 92.2, point: -11.0, twist: -11.2 },
    { t: 0.127, knee: [57.6, 58, 0.93], thigh: [25.1, 46.8, 12.9], bend: 58.5, point: -23.0, twist: -11.9 },
    { t: KICK.impactAt, knee: [55.2, 61, 1.02], thigh: [29.0, 42.0, 29.8], bend: 33.9, point: -16.8, twist: -20 },
    { t: 0.158, knee: [54.4, 60.6, 1.06], thigh: [30.3, 41.2, 35.6], bend: 32.9, point: -15.4, twist: -20 },
    { t: 0.177, knee: [53, 59.4, 1.13], thigh: [31.2, 39.7, 45.5], bend: 31.8, point: -13.1, twist: -20 },
    { t: 0.197, knee: [54.6, 57.5, 1.05], thigh: [28.7, 43.4, 23.5], bend: 42.8, point: -19.4, twist: -17.3 },
    { t: 0.222, knee: [60, 54.5, 0.92], thigh: [22.0, 52.1, -2.5], bend: 86.6, point: -17.1, twist: -11.2 },
    { t: 0.250, knee: [64.8, 60.5, 0.83], thigh: [15.5, 56.0, -11.5], bend: 113.4, point: -8.5, twist: -18.0 },
    { t: 0.279, knee: [68.3, 70, 0.76], thigh: [11.3, 56.0, -8.7], bend: 120.5, point: -1.6, twist: -15.7 },
    { t: 0.316, knee: [72.5, 82, 0.71], thigh: [7.9, 54.1, 5.3], bend: 122.0, point: 4.9, twist: -4.3 },
    { t: 0.366, knee: [76, 99, 0.66], thigh: [4.6, 51.4, 1.8], bend: 120.2, point: 9.9, twist: -3.4 },
    { t: 0.430, knee: [79, 121, 0.61], thigh: [4.4, 49.4, 10.8], bend: 120.3, point: 13.5, twist: 3.2 },
    { t: KICK.duration, knee: [80, 136, 0.6], thigh: [4.4, 49.4, 12.7], bend: 121.2, point: 12.4, twist: 4.5 },
  ],
  dip: [0.050, 0.310, KICK.duration - 0.03], impact: KICK.impactAt, live: KICK.liveEnd, give: 0, giveFor: 0.004, stick: 0, aim: 0.75,
};

export const SPARTA_CAM: readonly CamKey[] = [
  [0, 0, 0, 0, 0], [0.070, -0.6, 0, 0.2, -1.5], [0.112, -0.3, 0, 1.2, 0], [0.157, 0.7, 0, 2.5, 1.5], [0.190, 0.6, 0, 2.2, 1], [0.255, 0.2, 0, 0.7, 0], [0.340, 0, 0, 0, 0],
];

/** The right leg of the dive kick; the left is its mirror, folding `DIVE_LAG` later. */
export const DIVE_KEYS: Keyed = {
  keys: [
    { t: 0, knee: [70, 116, 0.62], thigh: [4.4, 49.4, -5.5], bend: 114.9, point: 12.5, twist: -7.9 },
    { t: 0.018, knee: [69.6, 99, 0.64], thigh: [4.6, 51.4, -7.2], bend: 116.0, point: 10.1, twist: -8.9 },
    { t: 0.044, knee: [68.2, 74, 0.7], thigh: [4.9, 54.3, -11.3], bend: 116.3, point: 6.1, twist: -10.9 },
    { t: 0.085, knee: [66, 56, 0.79], thigh: [5.5, 58.4, -15.2], bend: 117.8, point: -5.5, twist: -13.0 },
    { t: 0.108, knee: [65, 56, 0.82], thigh: [5.4, 57.9, -14.0], bend: 108.5, point: -7.8, twist: -9.6 },
    { t: 0.126, knee: [63.6, 60, 0.87], thigh: [5.0, 55.1, -11.6], bend: 83.2, point: -10.3, twist: -3.4 },
    { t: 0.143, knee: [60.6, 61.5, 0.96], thigh: [5.4, 50.1, -9.4], bend: 48.5, point: -8.3, twist: 2.0 },
    { t: DIVE_KICK.impactAt, knee: [58.8, 60.8, 1.05], thigh: [6.5, 45.2, -21.7], bend: 20, point: 2.7, twist: 13.8 },
    { t: 0.184, knee: [60.2, 63.4, 1.0], thigh: [5.7, 45.3, -22.9], bend: 24.3, point: -3.3, twist: 14.5 },
    { t: 0.210, knee: [59.9, 62.6, 1.03], thigh: [6.5, 45.2, -23.7], bend: 22.2, point: -1.3, twist: 15.6 },
    { t: 0.242, knee: [61.4, 63.6, 0.97], thigh: [6.0, 47.7, -15.2], bend: 37.1, point: -7.5, twist: 9.3 },
    { t: 0.280, knee: [65, 64, 0.86], thigh: [4.9, 54.3, -10.7], bend: 85.2, point: -10.0, twist: -4.3 },
    { t: 0.318, knee: [67, 70, 0.78], thigh: [5.2, 56.4, -11.7], bend: 112.2, point: -1.2, twist: -11.0 },
    { t: 0.375, knee: [69, 86, 0.71], thigh: [4.8, 53.0, -11.4], bend: 117.3, point: 3.9, twist: -10.5 },
    { t: 0.440, knee: [70, 105, 0.66], thigh: [4.6, 51.4, -9.1], bend: 117.8, point: 8.0, twist: -10.0 },
    { t: 0.505, knee: [70, 121, 0.63], thigh: [4.4, 49.4, -6.5], bend: 116.9, point: 10.5, twist: -8.4 },
    { t: DIVE_KICK.duration, knee: [70, 132, 0.62], thigh: [4.4, 49.4, -6.5], bend: 117.5, point: 9.8, twist: -8.4 },
  ],
  dip: [0.044, 0.350, 0.530], impact: DIVE_KICK.impactAt, live: DIVE_KICK.liveEnd, give: 0, giveFor: 0.004, stick: 0, aim: 0.75,
};
export const DIVE_LAG = 0.025;
/** How far ahead the left leg is while both are drawn up. Level again before they go out. */
export const DIVE_LEAD = 0.010;
export const DIVE_CAM: readonly CamKey[] = [
  [0, 0, 0, 0, 0], [0.060, -1.0, 0, 0.5, -2], [0.088, -0.6, 0, 0.7, -1], [0.125, 0.4, 0, 0.3, 1], [0.160, 1.4, 0, 0, 2], [0.300, 0.4, 0, -0.5, 0], [0.430, 0, 0, 0, 0],
];

export const SIDE_KEYS: Keyed = {
  keys: [
    { t: 0, knee: [63, 129, 0.6], thigh: [5, 27, 18], bend: 90, point: 12 },
    { t: 0.04, knee: [55, 93, 0.66], thigh: [10, 38, 41], bend: 105, point: 10 },
    { t: 0.085, knee: [46, 64, 0.72], thigh: [17, 49, 68], bend: 118, point: 6 },
    { t: 0.124, knee: [42, 50, 0.76], thigh: [23, 55, 83], bend: 124, point: 2 },
    { t: 0.152, knee: [42, 46, 0.78], thigh: [29, 57, 88], bend: 120, point: -3 },
    { t: 0.18, knee: [45, 45, 0.8], thigh: [37, 52, 92], bend: 104, point: -6 },
    { t: 0.205, knee: [51, 49, 0.84], thigh: [45, 41, 94], bend: 74, point: -8 },
    { t: 0.223, knee: [56, 53, 0.93], thigh: [50, 30, 94], bend: 42, point: -9 },
    { t: GROUND_SIDE_KICK.impactAt, knee: [58.6, 55, 1.12], thigh: [51, 25, 89], bend: 21, point: -10 },
    { t: 0.265, knee: [59, 56, 1.1], thigh: [51, 25, 88], bend: 23, point: -10 },
    { t: 0.285, knee: [57, 56, 1.02], thigh: [48, 30, 88], bend: 39, point: -8 },
    { t: 0.31, knee: [50, 57, 0.87], thigh: [39, 44, 86], bend: 87, point: -5 },
    { t: 0.352, knee: [47, 66, 0.77], thigh: [26, 50, 72], bend: 115, point: 3 },
    { t: 0.408, knee: [52, 86, 0.69], thigh: [14, 42, 47], bend: 111, point: 10 },
    { t: 0.482, knee: [60, 118, 0.63], thigh: [6, 32, 21], bend: 94, point: 14 },
    { t: GROUND_SIDE_KICK.duration, knee: [64, 138, 0.59], thigh: [2, 23, 8], bend: 78, point: 10 },
  ],
  dip: [0.070, 0.410, 0.580], impact: GROUND_SIDE_KICK.impactAt, live: GROUND_SIDE_KICK.liveEnd, give: 0, giveFor: 0.004, stick: 0, aim: 0.65,
};
export const SIDE_CAM: readonly CamKey[] = [
  [0, 0, 0, 0, 0], [0.110, -1, -1.4, 2.4, -2.5], [0.150, -0.9, -1.4, 3.2, -2.8], [0.210, -0.1, -0.5, 2.6, -1], [0.246, 0.9, 0, 0.7, 0.8], [0.290, 0.4, 0.2, -1, 0.2], [0.440, 0, 0, 0, 0],
];

export const FLY_SIDE_KEYS: Keyed = {
  keys: [
    { t: 0, knee: [63, 129, 0.6], thigh: [5, 27, 18], bend: 90, point: 12 },
    { t: 0.04, knee: [55, 93, 0.66], thigh: [10, 38, 41], bend: 105, point: 10 },
    { t: 0.085, knee: [46, 60, 0.72], thigh: [17, 49, 68], bend: 118, point: 6 },
    { t: 0.124, knee: [42, 45, 0.76], thigh: [23, 55, 83], bend: 124, point: 2 },
    { t: 0.152, knee: [42, 42, 0.78], thigh: [29, 57, 88], bend: 120, point: -3 },
    { t: 0.18, knee: [45, 42, 0.8], thigh: [37, 52, 92], bend: 104, point: -6 },
    { t: 0.205, knee: [51, 47, 0.84], thigh: [45, 41, 94], bend: 74, point: -8 },
    { t: 0.223, knee: [56, 53, 0.93], thigh: [50, 30, 94], bend: 42, point: -9 },
    { t: FLYING_SIDE_KICK.impactAt, knee: [58.6, 55, 1.12], thigh: [51, 25, 89], bend: 21, point: -10 },
    { t: 0.265, knee: [59, 56, 1.1], thigh: [51, 25, 88], bend: 23, point: -10 },
    { t: 0.293, knee: [57, 56, 1.02], thigh: [48, 30, 88], bend: 39, point: -8 },
    { t: 0.328, knee: [50, 57, 0.87], thigh: [39, 44, 86], bend: 87, point: -5 },
    { t: 0.365, knee: [47, 66, 0.77], thigh: [26, 50, 72], bend: 115, point: 3 },
    { t: 0.408, knee: [52, 86, 0.69], thigh: [14, 42, 47], bend: 111, point: 10 },
    { t: 0.482, knee: [60, 118, 0.63], thigh: [6, 32, 21], bend: 94, point: 14 },
    { t: FLYING_SIDE_KICK.duration, knee: [64, 138, 0.59], thigh: [2, 23, 8], bend: 78, point: 10 },
  ],
  dip: [0.065, 0.430, 0.590], impact: FLYING_SIDE_KICK.impactAt, live: FLYING_SIDE_KICK.liveEnd, give: 0, giveFor: 0.004, stick: 0, aim: 0.92,
};
/** The left leg tucked under him in the air, dropping away as the right goes out. */
export const FLY_SIDE_TUCK: Keyed = {
  keys: [
    { t: 0, knee: [15, 126, 0.6], thigh: [-10, 27, -8], bend: 89, point: 14 },
    { t: 0.06, knee: [18, 91, 0.66], thigh: [-7, 42, -16], bend: 112, point: 20 },
    { t: 0.115, knee: [23, 66, 0.74], thigh: [-4, 53, -22], bend: 125, point: 29 },
    { t: 0.165, knee: [26, 60, 0.78], thigh: [0, 56, -25], bend: 130, point: 33 },
    { t: 0.21, knee: [29, 66, 0.76], thigh: [3, 51, -22], bend: 125, point: 32 },
    { t: FLYING_SIDE_KICK.impactAt, knee: [31, 76, 0.73], thigh: [6, 45, -18], bend: 118, point: 30 },
    { t: 0.285, knee: [32, 98, 0.67], thigh: [6, 33, -11], bend: 103, point: 21 },
    { t: 0.322, knee: [30, 128, 0.62], thigh: [4, 22, -4], bend: 85, point: 14 },
  ],
  dip: [1, 2, 3], impact: 9, give: 0, giveFor: 0.01, stick: 0, aim: 0,
};
export const FLY_SIDE_CAM: readonly CamKey[] = [
  [0, 0, 0, 0, 0], [0.080, -1.4, -1, 2.6, -3], [0.150, -1.2, -1.2, 4.6, -3.5], [0.200, -0.8, -0.4, 3, 0], [0.225, -0.8, -0.1, 1.9, 1.5], [0.250, -0.7, 0, 0.3, 2], [0.272, -0.4, 0, -1, 1.5], [0.330, 0, 0, 0, 0.6], [0.420, 0, 0, 0, 0],
];

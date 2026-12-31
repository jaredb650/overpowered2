/** The Office's light and air, after its concept paintings: a wet cobalt night and a low golden afternoon. */
import type { SceneLook } from '../../../render/look';

export const officeLook = (day: boolean): SceneLook => day ? {
  // Low in the south-west: across the fountain, along the front of the tower and deep into its windows.
  // Stronger than 20 and the paving and pale walls that face it burn out to one flat white.
  sun: { dir: [-0.75, 0.42, 0.52], color: [1, 0.68, 0.36], intensity: 20 },
  // All the light the shaded sides get: the alley lies in the building's shadow all day, and at a third of this it looked like night.
  sky: { zenith: [0.72, 0.87, 1.1], horizon: [0.95, 0.93, 0.9] },
  skyTint: [1, 0.88, 0.76],
  fog: { density: 0.0052, bakedGain: 0.16, moonGain: 1.2, anisotropy: 0.6 },
  sunAir: 0.3,
  surfaceFloor: [1.05, 1.05, 1.08],
  wet: 5,
  roomShadow: 1,
  rain: 0.35,
} : {
  sky: { zenith: [0.13, 0.17, 0.24], horizon: [0.25, 0.3, 0.38] },
  skyTint: [2.2, 3.4, 4.3],
  fog: { density: 0.0045, bakedGain: 0.5, moonGain: 1.8 },
  surfaceFloor: [0.95, 1, 1.02],
  wet: 7,
  roomShadow: 1,
  rain: 1,
};

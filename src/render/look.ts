/**
 * One map's own light and air, laid over its atmosphere preset (`MapDef.look`). A field left out keeps the preset's value, so a
 * map without a look draws exactly as before.
 */
export interface SceneLook {
  /** Direction towards the sun or moon, its linear colour and its strength. */
  sun?: { dir: readonly [number, number, number]; color: readonly [number, number, number]; intensity: number };
  /** Sky irradiance the light volume is baked from. */
  sky?: { zenith: readonly [number, number, number]; horizon: readonly [number, number, number] };
  /** Multiplies the drawn sky dome. */
  skyTint?: readonly [number, number, number];
  fog?: Partial<Record<'density' | 'heightFalloff' | 'baseHeight' | 'noise' | 'bakedGain' | 'moonGain' | 'anisotropy', number>>;
  /** Share of the sun's light that the open air scatters (0.22 without a look): haze and glow towards a low sun. */
  sunAir?: number;
  exposure?: number;
  /** Strength of screen-space reflections, smeared as on wet ground. High and Ultra only, as they are the only levels that trace. */
  wet?: number;
  /** How dark the shadows are that things throw by the room's own lamps, 0 to 1 (post/Gtao.ts). High and Ultra only. */
  roomShadow?: number;
  /** How much it has rained on the rain materials (`paver`, `blacktop`, `wetConcrete`): 1 leaves pools, 0 a damp grain. */
  rain?: number;
  /**
   * Least light on world surfaces, below the map's `ambientFloor`. Characters and the gun keep the higher floor, so a dark room
   * does not hide who is in it.
   */
  surfaceFloor?: readonly [number, number, number];
}

/** Meridian is a high-altitude Bureau port. The contractor moves north, with one excursion onto the east flight line. */
export const BOUNDS = { x0: -54, x1: 134, z0: -410, z1: 26 } as const;
export const RUNWAY = { x0: 50, x1: 126, z0: -332, z1: 12 } as const;
export const YARD = { x0: -24, x1: 24, z0: -334, z1: -275 } as const;
export const STAND = { x0: -10, x1: 10, z0: -342, z1: -334 } as const;
export const TOWN = { x0: -46, x1: 46, z0: -404, z1: -346, cx: 0, cz: -372 } as const;

/** Destructible shacks in the town: [x, z, yaw]. Ordered around the main avenue, central square, and side alleys. */
export const SHACKS: readonly (readonly [number, number, number])[] = [
  [-23, -355, 0.14], [-11, -357, -0.06], [11, -357, 0.08], [23, -355, -0.15],
  [-33, -365, 0.2], [-18, -366, -0.05], [18, -366, 0.06], [33, -365, -0.18],
  [-31, -384, 0.12], [-12, -389, -0.08], [12, -389, 0.1], [31, -384, -0.14],
];

/** Multi-piece physics-destructible shanty houses in the town: [x, z, w, d, h, yaw]. */
export const TOWN_HOUSES: readonly (readonly [number, number, number, number, number, number])[] = [
  [-24, -376, 6.2, 4.8, 3.3, 0.08],
  [24, -376, 6.2, 4.8, 3.4, -0.08],
  [-16, -396, 6.8, 5.0, 3.8, 0.05],
  [16, -396, 6.8, 5.0, 3.6, -0.06],
  [0, -396, 7.6, 5.4, 4.1, 0],
  [-37, -375, 5.4, 4.4, 3.1, Math.PI / 2],
  [37, -375, 5.4, 4.4, 3.1, -Math.PI / 2],
];

/** Destructible market stalls lining the central plaza and avenue: [x, z, yaw]. */
export const TOWN_STALLS: readonly (readonly [number, number, number])[] = [
  [-7.5, -366, Math.PI / 2],
  [7.5, -366, -Math.PI / 2],
  [-8.5, -373, Math.PI / 2],
  [8.5, -373, -Math.PI / 2],
  [-7.5, -380, Math.PI / 2],
  [7.5, -380, -Math.PI / 2],
  [-4.2, -384.5, 0],
  [4.2, -384.5, 0],
  [-16.5, -373, 0],
  [16.5, -373, 0],
];

/** Twenty clear town spots where begging subjects stand — in the central square, avenue, and doorways, never inside geometry. */
export const TOWN_SUBJECTS: readonly (readonly [number, number])[] = [
  [-3.2, -368.5], [3.2, -368.5], [-4.5, -372.5], [4.5, -372.5],
  [-2.8, -376.5], [2.8, -376.5], [0, -365.5], [0, -379.5],
  [-12.5, -363.5], [12.5, -363.5], [-19.5, -360.5], [19.5, -360.5],
  [-14.0, -378.0], [14.0, -378.0], [-25.5, -369.5], [25.5, -369.5],
  [-6.5, -354.0], [6.5, -354.0], [-8.0, -388.0], [8.0, -388.0],
];

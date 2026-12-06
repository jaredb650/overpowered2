/**
 * The parkour strip on the Test Range: every move in a row, down the west wall from the spawn end to the deck. It runs
 * along -Z at x = -29.5, with the room's own west wall on the left to run on.
 *
 * In order: vault thin cover, slide under a bar, vault a deep crate, wall run and kick across a 3.8 m corridor, mantle a
 * 2 m block, walk off its far edge, then jump and mantle the 3 m deck, and slam back down.
 */
import { FACE } from '../world/kit/geo';
import type { Kit } from '../world/kit/kit';

/** The lane's two edges. The room's west wall is at x = -32. */
const X0 = -31.9;
const X1 = -27;

export const PARKOUR = {
  /** Where the panel's button stands the player, looking down the strip. */
  start: [-29.5, 24.5] as const,
  /** Front face of each station along Z, for the live check and for anyone reading the floor. */
  cover: 18,
  bar: 12,
  crate: 7,
  /** The second wall, from and to along Z, and the X of its face. The room's own wall is the other side: 3.8 m apart. */
  corridor: [3.5, -10.5] as const,
  corridorX: -28.2,
  block: -13,
  deck: -20,
} as const;

function line(k: Kit, z: number): void {
  k.geo.use('paintYellow').box((X0 + X1) / 2, 0.006, z, (X1 - X0) / 2, 0.002, 0.06, FACE.py);
}

export function parkour(k: Kit): void {
  const P = PARKOUR;
  // A yellow line one stride before each station.
  for (const z of [P.cover + 2, P.bar + 2.5, P.crate + 2, P.corridor[0] + 0.6, P.block + 2, P.deck + 3]) line(k, z);

  // Waist-high and thin: the plain vault.
  k.block('panel', X0, 0, P.cover - 0.5, X1, 1.1, P.cover, 0.04);
  // A bar to slide under, 1.15 m off the floor, on two posts.
  k.block('steel', X0, 1.15, P.bar - 0.4, X1, 1.6, P.bar, 0.03);
  k.block('steel', X1 - 0.3, 0, P.bar - 0.4, X1, 1.15, P.bar, 0.03);
  // 1.2 m high and 1.5 m deep: a vault with a hand's worth of travel over the top.
  k.block('panel', X0, 0, P.crate - 1.5, X1, 1.2, P.crate, 0.05);
  // A second wall facing the room's, for running the west wall and kicking between the two.
  k.block('concrete', P.corridorX, 0, P.corridor[1], P.corridorX + 0.5, 5, P.corridor[0], 0.04);
  for (const z of CORRIDOR_LAMPS) corridorLamp(k, z);
  // 2 m to climb, 2.5 m deep, and an edge to walk off.
  k.block('panel', X0, 0, P.block - 2.5, X1, 2, P.block, 0.05);
}

/** Along Z: four lamps over the wall-run corridor, about 3.7 m apart, so a fight in it is not in the dark. */
export const CORRIDOR_LAMPS = [1.6, -2.1, -5.8, -9.5] as const;
/** Cold white, baked: no cost a frame. Strong enough for the corridor floor, short enough not to brighten the room. */
const LAMP_LIGHT = { intensity: 38, radius: 9 } as const;

/**
 * A strip lamp clamped on top of the corridor's second wall, reaching out over the run on an arm with a brace, its tube
 * along Z on the underside of the head. Drawn only: nothing collides, so the parkour is unchanged.
 */
function corridorLamp(k: Kit, z: number): void {
  const g = k.geo;
  const wx = PARKOUR.corridorX + 0.25, top = 5;
  const head = -30.15, headY = top - 0.12;
  // The clamp: a saddle over the wall top and two cheeks down its faces.
  g.use('steelDark').bevel(wx, top + 0.06, z, 0.33, 0.06, 0.13, 0.025);
  g.bevel(wx - 0.3, top - 0.16, z, 0.035, 0.2, 0.11, 0.012);
  g.bevel(wx + 0.3, top - 0.16, z, 0.035, 0.2, 0.11, 0.012);
  // The arm out over the corridor, and a brace from the cheek up under it.
  const armX0 = wx - 0.3, armX1 = head + 0.1;
  g.bevel((armX0 + armX1) / 2, top + 0.03, z, (armX0 - armX1) / 2, 0.045, 0.045, 0.015);
  g.use('steel').cyl(wx - 0.33, top - 0.32, z, wx - 1.15, top - 0.01, z, 0.025, 0.025, 8, false, false);
  // The head: a housing with a lighter lip and the tube set into its underside.
  g.use('steelDark').bevel(head, headY, z, 0.2, 0.09, 0.6, 0.035);
  g.use('steel').bevel(head, headY - 0.085, z, 0.17, 0.02, 0.56, 0.012);
  g.use('emissiveWhite').box(head, headY - 0.108, z, 0.1, 0.012, 0.5, FACE.ny | FACE.px | FACE.nx);
  k.light(head + 0.1, headY - 1.0, z, 'white', LAMP_LIGHT.intensity, LAMP_LIGHT.radius);
}

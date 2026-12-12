/** Local directions use the player's floor and side of a doorway. Recompute on
 * backtracking, missed jumps and redeploys, independently on each co-op screen. */
import type { Mark } from '../types';

export interface Turn { label: string; at: readonly [number, number, number] }
const turn = (label: string, x: number, y: number, z: number): Turn => ({ label, at: [x, y, z] });
const rim = turn('CLIMB', -29, 0, 73);
const gate = turn('VAULT', 0, 2, 12);
const shutter = turn('SLIDE', 0, 0, -12);
const west = turn('WEST SHUTTER', -13, 0, -17.5);
const bunks = [-19, -26, -41, -48].map(x => ({
  approach: turn('BUNKS', x, 0, -17.5), door: turn('BUNKS', x, 0, -20),
}));
const exits = [-15, -30, -37, -53].map(x => turn('NORTH EXIT', x, 0, -42.5));
const coolantTurn = turn('COOLANT', -34, 0, -42.5);
const coolant = turn('COOLANT', -34, 0, -46);
const pit = turn('RETURN STAIRS', -51, -6, -48);
const platform = turn('RUN-UP', -37, 0, -48);
const farPlatform = turn('DASH', -34, 0, -72);
const farDeck = turn('WALL RUN', 18, -5, -74.5);
const descent = turn('DOWNSTAIRS', -13, -5, -69.5);
const gallery = turn('GALLERY', -13, -5, -74);
const trench = turn('RETURN STAIRS', 3, -12, -72.5);
const trenchTop = turn('RETURN STAIRS', -12, -5, -72.5);
const runUp = turn('RUN-UP', -19, -5, -77);
const kitchen = turn('KITCHEN', 24, -5, -74.5);
const counter = turn('KITCHEN', 35, 0, -74.5);
const kitchenCorner = turn('MESS HALL', 35, 0, -71.6);
const kitchenEast = turn('MESS HALL', 50, 0, -71.6);
const kitchenWest = turn('MESS HALL', 22, 0, -71.6);
const mess = turn('MESS HALL', 50, 0, -69);
const messWest = turn('MESS HALL', 22, 0, -69);
const hallExit = turn('SOUTH EXIT', 46, 0, -42.5);
const westExit = turn('SOUTH EXIT', 24, 0, -42.5);
const armouryTurn = turn('ARMOURY', 44, 0, -42.5);
const armoury = turn('ARMOURY', 44, 0, -40);
const plates = turn('PLATE HALL', 44, 0, -32);
const stack = turn('STACK', 10, 0, -30);
const guard = turn('STACK', 10, 0, -36);
const well = turn('STAIRS', 0, 0, -34);
const northWell = turn('STAIRS', 0, 0, -58);
const stairs = turn('LEVEL 2', -8.75, 0, -36);
const second = turn('LEVEL 3', -8.75, 5, -48);
const east = turn('LEVEL 2', 8.75, 0, -56);
const eastSecond = turn('LEVEL 3', 8.75, 5, -44);
const westTop = turn('WAR ROOM LANDING', -8.75, 10, -59);
const eastTop = turn('LEVEL 3', 8.75, 10, -33);
const westCorner = turn('WEST BALCONY', -5.9, 10, -32);
const eastCorner = turn('EAST BALCONY', 5.9, 10, -32);
const westBalcony = turn('NORTH BALCONY', -5.9, 10, -59);
const eastBalcony = turn('NORTH BALCONY', 5.9, 10, -58.5);
const crossing = turn('WAR ROOM LANDING', 4.5, 10, -58.5);
const glass = turn('WAR ROOM', 0, 10, -66);
const bay = turn('LEFT BAY', -3.5, 10, -76);
const roof = turn('ROOF ACCESS', -12, 10, -76.4);
const climb = turn('COMMS ROOF', -13.7, 14, -65);

export function nextTurn(id: string, target: Mark, { x, y, z }: { x: number; y: number; z: number }): Turn | null {
  // The checkpoint stays earned when someone backs off a landing, but
  // the way out still depends on which of the two pits they fell into.
  if ((id === 'gallery' || id === 'mess' || id === 'arm') && x < -12 && z >= -68 && z < -46) {
    if (y < -1) return z >= -50 && x <= -39 ? platform : pit;
    return farPlatform;
  }
  if ((id === 'mess' || id === 'arm') && x < 11 && z < -68 && y < -1) {
    return nextTurn('gallery', target, { x, y, z }) ?? farDeck;
  }
  switch (id) {
    case 'gate': return y < -0.5 ? rim : null;
    case 'citadel': return z > 13 ? gate : z > -12 ? shutter : null;
    case 'way':
    case 'across':
      if (y < -1 && z < -46) return z >= -50 && x <= -39 ? platform : pit;
      if (x >= -12 && z > -26) return west;
      if (z > -19) {
        const bunk = bunks[x > -22.5 ? 0 : x > -33.5 ? 1 : x > -44.5 ? 2 : 3]!;
        return Math.abs(x - bunk.door.at[0]) > 1.1 ? bunk.approach : bunk.door;
      }
      if (z > -41.4) return exits[x > -22.5 ? 0 : x > -33.5 ? 1 : x > -44.5 ? 2 : 3]!;
      if (z > -44 && Math.abs(x + 34) > 1.6) return coolantTurn;
      return z > -44 ? coolant : null;
    case 'gallery':
      // The stairs descend behind a cabinet bank. Turn north only at its end.
      // Lead straight up the narrow flight before turning towards the lit wall.
      if (y < -5.1) {
        const onStairs = z >= -74 && x <= 3.5 && (y > -11.8 || x > 2);
        return onStairs ? trenchTop : trench;
      }
      if (x <= -11 && z >= -74 && z < -71 && y < -4.5) return runUp;
      if (z > -71 && x >= -24 && z < -68 && y <= 0.2) return x < -14 ? descent : gallery;
      return null;
    case 'mess':
    case 'arm':
      if (y < -0.5) return x < 23 ? kitchen : counter;
      if (z < -69) {
        // The stairwell railing and the serving hatch block the diagonal to either exit.
        if (x >= 24 && x < 36 && z < -72.3) return x < 34.4 ? counter : kitchenCorner;
        if (x < 36) return Math.abs(x - 22) > 1.1 ? kitchenWest : messWest;
        return Math.abs(x - 50) > 1.1 ? kitchenEast : mess;
      }
      if (id !== 'arm') return null;
      if (z < -43.6) return x < 35 ? westExit : hallExit;
      if (z < -41 && Math.abs(x - 44) > 1.1) return armouryTurn;
      return z < -40 ? armoury : null;
    case 'plates': return z < -33 && x >= 30 ? plates : null;
    case 'climb':
      if (x > 10) {
        if (z < -33 && x > 29) return plates;
        return z < -33 ? guard : stack;
      }
      if (y < -0.5) return z < -46 ? northWell : well;
      if (y >= 9.7) {
        if (z <= -58) return x > 5 && z >= -59 ? crossing : glass;
        if (Math.abs(x) < 4.6 && z >= -34) return x > 0 ? eastCorner : westCorner;
        return x > 0 ? eastBalcony : westBalcony;
      }
      if (x > 5 && z <= -59) return glass; // optional kick shaft
      if (x > 4 && (z < -36 || y >= 4.7)) {
        if (y > 5.2 && z > -44) return eastTop;
        return y >= 4.7 || y > 0.2 && z > -56 ? eastSecond : east;
      }
      if (y > 5.2 && z < -48) return westTop;
      return y >= 4.7 || y > 0.2 && z < -36 ? second : stairs;
    case 'boss':
      if (z > -58 && y < 13) return nextTurn('climb', target, { x, y, z });
      if (target.at[1] < 14) return null;
      if (z > -66 && y < 13) return glass;
      if (x < -11.5 || y >= 13) return climb;
      return z > -74 && x > -5 ? bay : roof;
    default: return null;
  }
}

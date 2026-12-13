import { FRAME } from '../../frame/data';
import type { Turn } from '../outpost/route';

// Stable objects let the HUD change pins only at a turn, including on a retreat.
const pin = (label: string, x: number, y: number, z: number): Turn => ({ label, at: [x, y, z] });
const shacks = pin('SHANTIES', 96, 0, 67);
const gate = pin('BREACH', 70, 1, 50);
const square = pin('MARKET', 70, 0, 28);
const mouth = pin('CRANE AISLE', 56.5, 0, 10);
const east = pin('QUAY STREET', 117.5, 0, 12);
const road = pin('QUAY ROAD', 117.5, 0, -50);
const stairs = pin('QUAY STAIRS', 54, 0, -58.6);
const landing = pin('CLIMB', 66, 6, -58.6);
const casePin = pin('THRESHER', 75.5, 6, -61);
const frame = pin('DISTRAINT 4', 112, -4, -82);
const ramp = pin('SOUTH RAMP', 118, 0, -54);
const harbour = pin('HARBOUR', 44, 0, -50);
const pod = pin('UPGRADE POD', 35, 0, -96);
const tower = pin('TOWER PIERS', 20, 5, -100);
const west = pin('WEST ROAD', -2.5, 0, -93);
const exit = pin('WEST GATE', -10, 0, -20);
const salt = pin('SALT FLATS', -30, 0, -20);
const port = pin('HOLDFAST', 65, 7, -10);
export const SLIP_BOOT_REACH = 7.2;
type Feet = { x: number; y: number; z: number };

/** A null result leaves the screen to the live targets or the interaction prompt. */
export function portTurn(id: string, { x, y, z }: Feet, seated = false): Turn | null {
  switch (id) {
    case 'shanties': return x < 71 && z > 53 ? shacks : null;
    case 'wall': return gate;
    case 'square': return z > 39 ? square : null;
    case 'smoke':
      if (x > 108 && z < 12 && z > -42) return road;
      return z > 12 || z > 7 && (x < 50 || x > 63) ? mouth : null;
    case 'thresher':
      if (z > 8 && (x < 110 || z > 16)) return x > 95 ? east : mouth;
      if (z > -44 && x > 108) return road;
      if (y >= 5.6 && x >= 65 && z < -55 && z > -66) return casePin;
      if (Math.abs(z + 58.6) < 1.65 && x >= 53 && x <= 66 && y >= (x - 54) / 2 - 0.9) return landing;
      return stairs;
    case 'initBoot': return Math.hypot(x - 112, z + 82) <= SLIP_BOOT_REACH && Math.abs(y + 6) <= 5.5 ? null : frame;
    case 'board': return Math.hypot(x - 112, z + 82) < FRAME.hull.boardReach && Math.abs(y + 6) < 4 ? null : frame;
    case 'back': return y < -0.6 && z < -56 ? ramp : null;
    case 'howitzer':
      if (y < -0.6 && z < -56) return ramp;
      if (z > 9 && (x < 110 || z > 16)) return x > 95 ? east : mouth;
      if (z > -43 && x > 80) return road;
      if (x > 61 && z > -65) return harbour;
      return Math.hypot(x - 35, z + 96) <= (seated ? 9.5 : 5) && Math.abs(y) <= (seated ? 8.5 : 4) ? null : pod;
    case 'flak': return tower;
    case 'salt':
      if (x < -8) return salt;
      if (x > 5 && z < -90) return west;
      return exit;
    case 'nuke': return port;
    default: return null;
  }
}

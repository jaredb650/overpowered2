/**
 * What the Commander's exosuit stands on. The mission's roof is one flat floor with a rail round it and boxes to go round (`RoofGround`,
 * exactly the numbers the fight was built with). On the Kill House and the Office he walks the map itself (`MapGround`): the soldiers'
 * own graph says what is floor, how far a wall is and the way to somebody he cannot see, up stairs and through doors.
 */
import * as THREE from 'three';
import { clamp } from '../../core/math';
import { Route, type RouteFinder } from '../../enemies/outpost/routes';
import { COMMS, LEVEL, ROOF_PLANT, ROOF_STAIR } from '../../world/map/outpost/plan';

export interface BossGround {
  /** Is the fight on, with the player there? Not while they are still under the roof he waits on. */
  joined(player: THREE.Vector3): boolean;
  /** He moved from `from` to `at`: puts `at` where he can really be. */
  settle(at: THREE.Vector3, from: THREE.Vector3): void;
  /** Where a shell aimed at x, z comes down, near the floor at `y`. */
  mark(x: number, z: number, y: number, out: THREE.Vector3): THREE.Vector3;
  /** Can a shell come down on somebody standing here? */
  open(at: THREE.Vector3): boolean;
  /** Room for a man to land here? `out` is the floor under it. */
  lands(x: number, z: number, y: number, out: THREE.Vector3): boolean;
  /** Where he lands if there is nowhere. */
  readonly home: THREE.Vector3;
  /** The next place to walk to on the way to somebody he cannot get at in a straight line, or null to go straight. */
  way(from: THREE.Vector3, to: THREE.Vector3, sees: boolean, now: number): THREE.Vector3 | null;
  /** He fires only at somebody he can see. The roof has always let him chew the plant they hide behind. */
  readonly needsSight: boolean;
}

const ROOF_Y = LEVEL.roof;
const MIN_X = COMMS.x0 + 2.4;
const MAX_X = COMMS.x1 - 2.4;
const MIN_Z = COMMS.z0 + 2.8;
const MAX_Z = COMMS.z1 - 2.6;
/** Rooftop HVAC blocks, Comms Mast plinth, and stairwell hole to keep the suit cleanly outside of. */
const OBSTACLES: readonly { cx: number; cz: number; hx: number; hz: number }[] = [
  ...ROOF_PLANT,
  { cx: 18, cz: -74, hx: 1.5, hz: 1.1 },
  { cx: -18, cz: -74, hx: 1.2, hz: 1.2 },
  { cx: 19, cz: -30, hx: 1.2, hz: 1.2 },
  // Comms Mast plinth
  { cx: 0, cz: -74, hx: 1.5, hz: 1.5 },
  // Stairwell opening + rail
  { cx: ROOF_STAIR.x, cz: (ROOF_STAIR.foot + ROOF_STAIR.top) * 0.5, hx: ROOF_STAIR.w * 0.5 + 0.35, hz: 4.3 },
];
const SUIT_RADIUS = 1.25;

export class RoofGround implements BossGround {
  readonly home = new THREE.Vector3(0, ROOF_Y, -67.6);
  readonly needsSight = false;

  joined(player: THREE.Vector3): boolean {
    return player.y >= ROOF_Y - 0.1;
  }

  settle(at: THREE.Vector3): void {
    at.y = ROOF_Y;
    at.x = clamp(at.x, MIN_X, MAX_X);
    at.z = clamp(at.z, MIN_Z, MAX_Z);
    // Push cleanly outside every HVAC cover block, Comms Mast plinth, and the stairwell hole
    for (const ob of OBSTACLES) {
      const rx = ob.hx + SUIT_RADIUS;
      const rz = ob.hz + SUIT_RADIUS;
      const ox = at.x - ob.cx;
      const oz = at.z - ob.cz;
      if (Math.abs(ox) >= rx || Math.abs(oz) >= rz) continue;
      if (rx - Math.abs(ox) < rz - Math.abs(oz)) at.x = ob.cx + (ox >= 0 ? rx : -rx);
      else at.z = ob.cz + (oz >= 0 ? rz : -rz);
    }
  }

  mark(x: number, z: number, _y: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(clamp(x, MIN_X, MAX_X), ROOF_Y, clamp(z, MIN_Z, MAX_Z));
  }

  open(): boolean {
    return true;
  }

  lands(x: number, z: number, _y: number, out: THREE.Vector3): boolean {
    if (x < MIN_X || x > MAX_X || z < MIN_Z || z > MAX_Z) return false;
    if (OBSTACLES.some(o => Math.abs(x - o.cx) < o.hx + 1 && Math.abs(z - o.cz) < o.hz + 1)) return false;
    out.set(x, ROOF_Y, z);
    return true;
  }

  way(): null {
    return null;
  }
}

/** The part of the world's nav a mover reads. */
export interface MapNav {
  nearest(p: THREE.Vector3, maxDist: number, out: THREE.Vector3): boolean;
  groundHeight(x: number, y: number, z: number): number;
  locate?(p: THREE.Vector3, reach?: number): number;
  readonly clearance?: Uint8Array;
}

/** Metres he steps up or down without a stair. */
const STEP = 0.75;
/** Seconds between looks for a way, and metres at which a point of it counts as reached. */
const REPLAN = 0.7;
const REACHED = 0.7;

export class MapGround implements BossGround {
  readonly needsSight = true;
  readonly home = new THREE.Vector3();
  private readonly route = new Route();
  private at = 0;
  private lookAt = 0;
  private readonly next = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private readonly near = new THREE.Vector3();

  constructor(private readonly nav: MapNav, private readonly routes: Pick<RouteFinder, 'find'>, private readonly sky: (at: THREE.Vector3) => boolean) {}

  joined(): boolean {
    return true;
  }

  /** Floor under x, z reached from `y` by a step, with `room` cells clear of a wall. NaN if he cannot stand there. */
  private floor(x: number, y: number, z: number, room: number): number {
    const { nav } = this;
    this.want.set(x, y, z);
    if (!nav.nearest(this.want, 0.95, this.near) || Math.abs(this.near.y - y) > STEP) return NaN;
    if (room > 0 && nav.locate && nav.clearance) {
      const n = nav.locate(this.want, 1);
      if (n >= 0 && nav.clearance[n]! < room) return NaN;
    }
    const h = nav.groundHeight(x, y, z);
    return Number.isFinite(h) && Math.abs(h - y) <= STEP ? h : this.near.y;
  }

  settle(at: THREE.Vector3, from: THREE.Vector3): void {
    // Where he is may be a doorway, with no more room than that: he is never asked for more than he has.
    const has = Number.isNaN(this.floor(from.x, from.y, from.z, 1)) ? 0 : 1;
    let y = this.floor(at.x, from.y, at.z, has);
    if (Number.isNaN(y)) {
      // Along the wall, one way or the other.
      y = this.floor(at.x, from.y, from.z, has);
      if (!Number.isNaN(y)) at.z = from.z;
      else {
        y = this.floor(from.x, from.y, at.z, has);
        if (Number.isNaN(y)) {
          at.copy(from);
          return;
        }
        at.x = from.x;
      }
    }
    at.y = y;
  }

  mark(x: number, z: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(x, y, z);
    if (this.nav.nearest(out, 5, this.near) && Math.abs(this.near.y - y) < 2.5) out.copy(this.near);
    return out;
  }

  open(at: THREE.Vector3): boolean {
    return this.sky(at);
  }

  lands(x: number, z: number, y: number, out: THREE.Vector3): boolean {
    const h = this.floor(x, y, z, 1);
    if (Number.isNaN(h)) return false;
    out.set(x, h, z);
    return true;
  }

  way(from: THREE.Vector3, to: THREE.Vector3, sees: boolean, now: number): THREE.Vector3 | null {
    if (sees && Math.abs(to.y - from.y) < 1.5) {
      this.route.clear();
      return null;
    }
    const { route } = this;
    if (now >= this.lookAt) {
      this.lookAt = now + REPLAN;
      if (!this.routes.find(from, to, route)) route.clear();
      this.at = 0;
      // The first point is the middle of the square he is already in.
      if (route.count > 1) this.at = 1;
    }
    while (this.at < route.count && Math.hypot(route.x[this.at]! - from.x, route.z[this.at]! - from.z) < REACHED) this.at++;
    if (this.at >= route.count) return null;
    return this.next.set(route.x[this.at]!, route.y[this.at]!, route.z[this.at]!);
  }
}

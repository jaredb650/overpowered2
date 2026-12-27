/**
 * Between floors, for the loners of Overtime: Item 9, the swordsmen and the Provost Marshal.
 *
 * They walk by the common flow (nav.ts), which looks four cells ahead. That is right for a crowd on a floor and wrong on a stair: it
 * turns for the next flight before the top of this one, so whoever follows it at a run goes over the open side, and the wall probe of a
 * point move takes the steps ahead for a wall and sends him back to the flow. In the Office, with its thirteen storeys, Item 9 never got
 * past the first landing. Here he is led along the soldiers' own route (outpost/routes.ts) on the line it was planned on, at a pace a
 * stair can be taken at, and does not jump until he is on the player's floor.
 *
 * The Office only. The Kill House's decks are one short flight up and all three were tuned on them.
 */
import * as THREE from 'three';
import { ACTIVE } from '../../../contracts/select';
import type { AiWorld } from '../../aiWorld';
import type { Enemy } from '../../Enemy';
import { wedged } from '../../movement';
import { Route, type NavGrid, type RouteFinder } from '../routes';

export const CLIMB = {
  /** Metres above or below him before the player is on another floor, and before he is on the same one again. */
  otherFloor: 1.7,
  sameFloor: 0.7,
  /** Metres a second on a stair. */
  stairPace: 4.2,
  /** Metres ahead on his line that he walks to: on a stair or near a turn, and across a floor. */
  near: 0.9,
  far: 1.7,
  /** Close enough to a turn to take it. A point move stands still inside 0.4. */
  turn: 0.45,
  /** Metres off the line before he asks for another way, and metres the player goes. */
  strayed: 1.4,
  moved: 3,
  /** Seconds between routes, and with no ground made. */
  replan: 1,
  stalled: 1.6,
  /** Seconds he is let go when three routes running got him nowhere. */
  rest: 2.5,
  /** Metres from the last step before he is his own man again. */
  past: 3.2,
  /** Metres he may be put back onto his line. */
  back: 1.6,
  /** Nodes a search may open. A soldier's few thousand reach the next building, not the tenth floor of this one. */
  budget: 60000,
} as const;

const _at = new THREE.Vector3();

export class Climb {
  readonly way = new Route();
  /** Being led just now. */
  on = false;
  private readonly planned = new THREE.Vector3();
  private readonly start = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private lastAt = 0;
  private planAt = 0;
  private stalls = 0;
  private ledAt = -99;
  private restUntil = 0;
  /** Where he was last on a stair. */
  private readonly stair = new THREE.Vector3(1e6, 0, 0);
  private footbound = false;

  constructor(private readonly finder: (w: AiWorld) => RouteFinder | null, readonly here = ACTIVE.map === 'office') {}

  /**
   * Points him along the way to the player's floor, or with `round` to the player wherever he is. False when there is nothing to climb,
   * or no way up: he moves as he always did.
   */
  lead(e: Enemy, w: AiWorld, speed: number, p: THREE.Vector3 = w.player.position, round = false): boolean {
    if (!this.here) return false;
    const apart = Math.abs(p.y - e.position.y);
    const { now } = w;
    if (now < this.restUntil) return this.stop(e);
    // Level with him is not there yet: off the line on the last steps, or beside the stairwell, is over the side.
    if (this.steep()) this.stair.copy(e.position);
    const clear = Math.hypot(e.position.x - this.stair.x, e.position.z - this.stair.z) > CLIMB.past;
    if (!round && (this.on ? apart < CLIMB.sameFloor && clear : apart < CLIMB.otherFloor && !(apart > CLIMB.sameFloor && this.onStair(e, w)))) return this.stop(e);
    if (e.airborne) return this.on;
    // Back from a blow or a throw: standing still for it was no stall.
    if (now - this.ledAt > 0.5) this.lastAt = now;
    this.ledAt = now;
    const { way } = this;
    if (this.last.distanceToSquared(e.position) > 0.36) {
      this.last.copy(e.position);
      this.lastAt = now;
      this.stalls = 0;
    }
    const again = way.done || this.planned.distanceToSquared(p) > CLIMB.moved * CLIMB.moved || (this.on && now - this.lastAt > CLIMB.stalled);
    if ((again || this.off(e.position)) && now >= this.planAt) {
      if (this.on && now - this.lastAt > CLIMB.stalled && ++this.stalls >= 3) {
        // Wedged somewhere the floor plan does not know about: a step back onto his line, or the flow, which shakes men loose its own way.
        this.stalls = 0;
        if (this.ontoLine(e, w)) return true;
        this.restUntil = now + CLIMB.rest;
        return this.stop(e);
      }
      this.planAt = now + CLIMB.replan;
      this.lastAt = now;
      this.planned.copy(p);
      this.start.copy(e.position);
      if (!this.finder(w)?.find(e.position, p, way, null, CLIMB.budget)) {
        way.clear();
        return this.stop(e);
      }
    }
    if (!this.aim(e.position, _at)) return this.stop(e);
    if (!this.on) {
      this.on = true;
      this.footbound = e.footbound;
    }
    const stair = this.steep();
    e.mode = 'point';
    e.moveTarget.copy(_at);
    e.pace = (stair ? Math.min(CLIMB.stairPace, speed) : speed) / e.def.speed;
    // No jumping at what is a step, no wall where there is a stair, and no flow.
    e.footbound = true;
    e.flowUntil = 0;
    e.probeAt = now + 0.5;
    e.weave = 0;
    return true;
  }

  stop(e: Enemy): false {
    if (this.on) {
      this.on = false;
      e.footbound = this.footbound;
      this.way.clear();
    }
    return false;
  }

  /** The point on his line a little ahead of him. False at the end of it. */
  private aim(at: THREE.Vector3, out: THREE.Vector3): boolean {
    const { way } = this;
    while (!way.done) {
      const i = way.next;
      const ax = i > 0 ? way.x[i - 1]! : this.start.x, az = i > 0 ? way.z[i - 1]! : this.start.z;
      const bx = way.x[i]!, bz = way.z[i]!;
      const len = Math.hypot(bx - ax, bz - az);
      const along = len > 0.01 ? ((at.x - ax) * (bx - ax) + (at.z - az) * (bz - az)) / len : len;
      const level = Math.abs(way.y[i]! - at.y) < 1.4;
      if (level && (Math.hypot(bx - at.x, bz - at.z) < CLIMB.turn || along >= len)) {
        way.next++;
        continue;
      }
      const t = Math.min(len, Math.max(0, along) + (this.steep() ? CLIMB.near : CLIMB.far)) / Math.max(len, 0.01);
      out.set(ax + (bx - ax) * t, way.y[i]!, az + (bz - az) * t);
      return true;
    }
    return false;
  }

  /** Out of whatever he is wedged in, to the nearest place on his line that he fits. False when there is none a step away. */
  private ontoLine(e: Enemy, w: AiWorld): boolean {
    const { way } = this;
    if (way.done) return false;
    const i = way.next, at = e.position;
    const ax = i > 0 ? way.x[i - 1]! : this.start.x, az = i > 0 ? way.z[i - 1]! : this.start.z;
    const dx = way.x[i]! - ax, dz = way.z[i]! - az, len = Math.hypot(dx, dz);
    if (len < 0.01) return false;
    const along = Math.min(len, Math.max(0, ((at.x - ax) * dx + (at.z - az) * dz) / len));
    for (const more of [0.3, 0.8, -0.4]) {
      const t = Math.min(len, Math.max(0, along + more)) / len;
      _at.set(ax + dx * t, at.y, az + dz * t);
      const floor = w.ctx.world.nav.groundHeight(_at.x, at.y + 0.9, _at.z);
      if (Number.isNaN(floor) || Math.abs(floor - at.y) > 1 || Math.hypot(_at.x - at.x, _at.z - at.z) > CLIMB.back) continue;
      _at.y = floor;
      if (wedged(e, w, _at)) continue;
      at.copy(_at);
      e.groundY = floor;
      e.groundSampleAt.set(at.x, at.z);
      e.velocity.set(0, 0, 0);
      return true;
    }
    return false;
  }

  private onStair(e: Enemy, w: AiWorld): boolean {
    const nav = w.ctx.world.nav as unknown as NavGrid;
    const n = nav.locate?.(e.position, 1) ?? -1;
    return n >= 0 && Math.abs(nav.slopeX[n]!) + Math.abs(nav.slopeZ[n]!) > 0.3;
  }

  /** Is this leg of it a stair? */
  private steep(): boolean {
    const { way } = this;
    if (way.done) return false;
    const i = way.next;
    return Math.abs(way.y[i]! - (i > 0 ? way.y[i - 1]! : this.start.y)) > 0.3;
  }

  /** Knocked or shoved off his line. */
  private off(at: THREE.Vector3): boolean {
    const { way } = this;
    const i = way.next;
    if (way.done || i === 0) return false;
    const ax = way.x[i - 1]!, az = way.z[i - 1]!, dx = way.x[i]! - ax, dz = way.z[i]! - az;
    const len = Math.hypot(dx, dz) || 1;
    return Math.abs((at.x - ax) * dz - (at.z - az) * dx) / len > CLIMB.strayed || Math.abs(at.y - (way.y[i - 1]! + way.y[i]!) / 2) > Math.abs(way.y[i]! - way.y[i - 1]!) / 2 + 1.6;
  }
}

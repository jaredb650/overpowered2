/**
 * Honest radio order queue for Overtime platoon tactics (section 2.4).
 *
 * Guarantees two hard invariants:
 *   1. Lead time: every `overtime:order` is announced at least `TACTICS.orderLead` (1.0 s)
 *      before the squad acts on it (`movesAt >= now + 1.05`).
 *   2. Zero phantom orders: an order only names a `place` when the squad's verified target
 *      anchor genuinely lies inside/near that zone AND either the squad is already within
 *      7.5 m of the zone center OR moving to the anchor brings the squad >= 3.5 m closer.
 *      During the 20 s leaderless window after leader death, ZERO orders are emitted.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import { TACTICS, type OrderBy, type SchemeId, type SquadTask } from '../overtime/plan';
import type { OutpostSquad } from '../squad';
import type { RoomGraph } from './exits';

/** Small safety margin above `TACTICS.orderLead` (1.0 s) to avoid float rounding slips. */
export const ORDER_LEAD_S = TACTICS.orderLead + 0.05;

/** Seconds an order stands. */
export const HOLD_S = 14;

/** Orders about a room's ways out, about ground round him, and lying in wait: one of a kind does not replace another in a hurry. */
const kindOf = (task: SquadTask): 'doors' | 'field' => (isZoneAnchoredTask(task) ? 'doors' : 'field');

const _centroid = new THREE.Vector3();

export interface PlatoonOrder {
  squadId: number;
  squadName: string;
  task: SquadTask;
  scheme: SchemeId;
  place: string | null;
  target: string | null;
  by: OrderBy;
  issuedAt: number;
  movesAt: number;
  activated: boolean;
  /** Verified world destination the squad will actually move toward once `now >= movesAt`. */
  readonly anchor: THREE.Vector3;
  /** Exit door plan index if exit-bound (`block`, `ambushLong`, `ambushShort`, `clear`, `holdAngle`), else -1. */
  exitIndex: number;
  /** Optional second exit door plan index when one blocking squad splits fire teams across multiple exits, else -1. */
  exitIndex2: number;
  /** Optional third exit door plan index when a room has 4+ exits and few squads are alive, else -1. */
  exitIndex3: number;
  /** Open exit door plan index when herding/flushing, else -1. */
  openExitIndex: number;
  /** Bearing from threat for `fix` / `hammer` / `overwatch` sectors, or NaN. */
  sector: number;
  /** Synchronized door-entry timestamp for two-door `clearRoom`, or 0. */
  goAt: number;
  /** Room id being cleared or flushed, or null. */
  roomId: string | null;
  /** True when the squad is expected to stay outside the player's room unless clearing. */
  stayOutside: boolean;
  /** True when an `ambushLong` squad should hold the deep (18–23 m) L-ambush lane to keep the open exit inviting. */
  deepAmbush: boolean;
}

export interface OrderRequest {
  squad: OutpostSquad;
  task: SquadTask;
  scheme: SchemeId;
  anchor: THREE.Vector3;
  place?: string | null;
  target?: string | null;
  exitIndex?: number;
  exitIndex2?: number;
  exitIndex3?: number;
  openExitIndex?: number;
  sector?: number;
  goAt?: number;
  roomId?: string | null;
  stayOutside?: boolean;
  deepAmbush?: boolean;
}

function squadCentroidInto(squad: OutpostSquad, out: THREE.Vector3): boolean {
  let x = 0;
  let y = 0;
  let z = 0;
  let n = 0;
  for (let i = 0; i < squad.members.length; i++) {
    const m = squad.members[i]!;
    if (!m.fighting) continue;
    x += m.e.position.x;
    y += m.e.position.y;
    z += m.e.position.z;
    n++;
  }
  if (n === 0) return false;
  out.set(x / n, y / n, z / n);
  return true;
}

function isHonestZone(centroid: THREE.Vector3, anchor: THREE.Vector3, center: THREE.Vector3): boolean {
  // Multi-story safety: never claim a zone on a different floor than either the squad or its anchor.
  if (Math.abs(centroid.y - center.y) > 1.0 || Math.abs(anchor.y - center.y) > 1.0) return false;
  const startDist = centroid.distanceTo(center);
  const endDist = anchor.distanceTo(center);
  if (startDist < 7.0) return true;
  // Only name a distant zone when the anchor sits squarely inside it and the squad is within single-bound/2-bound reach.
  return startDist <= 22.0 && endDist <= startDist - 8.5 && endDist < 5.5;
}

function isZoneAnchoredTask(task: SquadTask): boolean {
  return task === 'block' || task === 'push' || task === 'clear' || task === 'ambushLong' || task === 'ambushShort';
}

export class OrderBook {
  private readonly orders = new Map<number, PlatoonOrder>();
  private readonly pool: PlatoonOrder[] = [];

  reset(): void {
    for (const o of this.orders.values()) this.pool.push(o);
    this.orders.clear();
  }

  private alloc(): PlatoonOrder {
    return (
      this.pool.pop() ?? {
        squadId: 0,
        squadName: '',
        task: 'fix',
        scheme: 'fixAndFlank',
        place: null,
        target: null,
        by: 'leader',
        issuedAt: 0,
        movesAt: 0,
        activated: false,
        anchor: new THREE.Vector3(),
        exitIndex: -1,
        exitIndex2: -1,
        exitIndex3: -1,
        openExitIndex: -1,
        sector: NaN,
        goAt: 0,
        roomId: null,
        stayOutside: true,
        deepAmbush: false,
      }
    );
  }

  /** Gets the current (pending or active) platoon order for a squad, or null. */
  get(squadId: number): PlatoonOrder | null {
    return this.orders.get(squadId) ?? null;
  }

  /** Gets the active order for a squad ONLY once `now >= order.movesAt`. */
  activeFor(squadId: number, now: number): PlatoonOrder | null {
    const o = this.orders.get(squadId);
    if (!o || now < o.movesAt) return null;
    o.activated = true;
    return o;
  }

  /** Removes orders for wiped squads. */
  prune(liveSquadIds: ReadonlySet<number>): void {
    for (const [id, o] of this.orders) {
      if (!liveSquadIds.has(id)) {
        this.orders.delete(id);
        this.pool.push(o);
      }
    }
  }

  /**
   * True when the squad already holds an equivalent fresh order, or has only just been given another one. An order stands for `HOLD_S`
   * unless what it was about has changed: he is in another room, or he has picked up something that calls for another kind of fight.
   * (Until 2026-12-27 the plan was drawn up afresh every two seconds and nine orders in ten were replaced before anyone could carry
   * them out.)
   */
  isRedundant(req: OrderRequest, now: number): boolean {
    const prev = this.orders.get(req.squad.id);
    if (!prev) return false;
    if (now - prev.issuedAt < HOLD_S && prev.roomId === (req.roomId ?? null) && req.task !== 'clear' && prev.task !== 'clear' && kindOf(prev.task) === kindOf(req.task)) return true;
    if (prev.task !== req.task || prev.scheme !== req.scheme) return false;
    if (prev.exitIndex !== (req.exitIndex ?? -1)) return false;
    if (prev.exitIndex2 !== (req.exitIndex2 ?? -1)) return false;
    if (prev.exitIndex3 !== (req.exitIndex3 ?? -1)) return false;
    if (prev.deepAmbush !== (req.deepAmbush ?? false)) return false;
    if (now - prev.issuedAt > 14) return false;
    if (prev.anchor.distanceToSquared(req.anchor) > 64) return false; // > 8 m shift warrants refresh
    return true;
  }

  /**
   * Validates, queues, and announces a platoon order on `overtime:order`.
   * Returns true if emitted, false if skipped/redundant or squad has no fighters.
   */
  issue(
    req: OrderRequest,
    by: OrderBy,
    now: number,
    graph: RoomGraph,
    ctx: Ctx,
    force = false,
  ): boolean {
    const { squad } = req;
    if (squad.directed || !squadCentroidInto(squad, _centroid)) return false;
    if (!force && this.isRedundant(req, now)) {
      // Keep live anchor/openExit updated subtly without breaking honesty or re-spamming the radio
      const prev = this.orders.get(squad.id)!;
      // The same job against a man who has moved on: the place moves with him, and nothing is said about it.
      if (kindOf(prev.task) === 'field' && prev.task === req.task) prev.anchor.copy(req.anchor);
      prev.openExitIndex = req.openExitIndex ?? prev.openExitIndex;
      if (req.goAt && req.goAt > prev.goAt) prev.goAt = req.goAt;
      return false;
    }

    // Honest place resolution: only name a zone on doorway/zone-anchored tasks where the squad
    // will genuinely converge on its center on the same floor (or is already inside 7 m).
    let place: string | null = isZoneAnchoredTask(req.task) ? (req.place ?? graph.zoneNameAt(req.anchor)) : null;
    if (place !== null) {
      const center = graph.zoneCenterByName(place);
      if (!center || !isHonestZone(_centroid, req.anchor, center)) {
        const alt = graph.zoneNameAt(req.anchor);
        const altCenter = alt ? graph.zoneCenterByName(alt) : null;
        place = alt && altCenter && isHonestZone(_centroid, req.anchor, altCenter) ? alt : null;
      }
    }

    const movesAt = now + ORDER_LEAD_S;
    let order = this.orders.get(squad.id);
    if (!order) {
      order = this.alloc();
      this.orders.set(squad.id, order);
    }
    order.squadId = squad.id;
    order.squadName = squad.name;
    order.task = req.task;
    order.scheme = req.scheme;
    order.place = place;
    order.target = req.target ?? null;
    order.by = by;
    order.issuedAt = now;
    order.movesAt = movesAt;
    order.activated = false;
    order.anchor.copy(req.anchor);
    order.exitIndex = req.exitIndex ?? -1;
    order.exitIndex2 = req.exitIndex2 ?? -1;
    order.exitIndex3 = req.exitIndex3 ?? -1;
    order.openExitIndex = req.openExitIndex ?? -1;
    order.sector = req.sector ?? NaN;
    order.goAt = req.goAt ?? 0;
    order.roomId = req.roomId ?? null;
    order.stayOutside = req.stayOutside ?? (req.task !== 'clear');
    order.deepAmbush = req.deepAmbush ?? false;

    // Tell the squad about the pending order so it waits until `movesAt` before moving on it.
    squad.schedulePlatoonOrder(order);

    ctx.events.emit('overtime:order', {
      squad: squad.name,
      task: order.task,
      scheme: order.scheme,
      place: order.place,
      target: order.target,
      by: order.by,
      movesAt: order.movesAt,
    });
    return true;
  }
}

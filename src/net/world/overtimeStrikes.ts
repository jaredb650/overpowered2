/**
 * Stage 5N — Co-op Replication for Overtime Strikes (`otstrike`).
 *
 * Host decides every strike (`kind`, `at`, `yaw`, `seed`, `warn`, `accurate`, `alt`) and sends one compact order
 * over the wire. Guests run `OvertimeStrikes.receiveRemoteOrder` from the exact same `seed` so ground marks,
 * smoke, Strafe Jet flight, incoming tracers, cosmetic explosions, and HUD warning chips match the host within
 * `< 0.2 s` — while NEVER self-applying strike damage locally (host-authoritative `hurt` only, respecting roof
 * safety on both host and guest!).
 *
 * Strafe Jet shoot-down cancellation (`overtime:strikeCancelled`) syncs immediately to guests; guest hits on the
 * Strafe Jet forward to the host via `op: 'jethit'` so either player can shoot the jet down and cancel the run.
 */
import type { EnemyManager } from '../../enemies/EnemyManager';
import {
  STRIKE_KINDS, STRIKES, type StrikeKind, type StrikeOrder,
} from '../../enemies/outpost/overtime/plan';
import type { OvertimeStrikes } from '../../enemies/outpost/overtime/strikes';
import type { WorldContext, WorldModule } from './context';
import { finite, uint } from './overtime';

export type OvertimeStrikesEvent =
  | {
    t: 'otstrike';
    op: 'order';
    id: number;
    kind: StrikeKind;
    at: readonly [number, number, number];
    yaw: number;
    seed: number;
    warn: number;
    /** Seconds already elapsed since host `markAt` (0 on live send, > 0 on catch-up). */
    age: number;
    accurate: boolean;
    alt: number;
  }
  | { t: 'otstrike'; op: 'cancel'; id: number; jetDown?: boolean }
  | { t: 'otstrike'; op: 'jethit'; id: number; amount: number; source: string };

export const OVERTIME_STRIKES_WIRE: import('../pressure').WireClasses<OvertimeStrikesEvent> = {
  otstrike: 'fact',
};

const r2 = (n: number): number => Math.round(n * 100) / 100;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Validates an incoming `otstrike` packet from the wire. */
export function cleanOvertimeStrike(raw: unknown): OvertimeStrikesEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as OvertimeStrikesEvent;
  if (!uint(v.id, 0xffffffff) || v.id === 0) return null;
  switch (v.op) {
    case 'order': {
      if (!STRIKE_KINDS.includes(v.kind)) return null;
      if (!Array.isArray(v.at) || v.at.length !== 3 || !v.at.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 10_000)) {
        return null;
      }
      if (typeof v.yaw !== 'number' || !Number.isFinite(v.yaw) || Math.abs(v.yaw) > 20) return null;
      if (!uint(v.seed)) return null;
      if (!finite(v.warn, 30) || v.warn < 0.5) return null;
      if (!finite(v.age, 30)) return null;
      if (typeof v.accurate !== 'boolean') return null;
      if (!finite(v.alt, 200)) return null;
      return {
        t: 'otstrike',
        op: 'order',
        id: v.id,
        kind: v.kind,
        at: [v.at[0], v.at[1], v.at[2]],
        yaw: v.yaw,
        seed: v.seed,
        warn: v.warn,
        age: v.age,
        accurate: v.accurate,
        alt: v.alt,
      };
    }
    case 'cancel':
      return { t: 'otstrike', op: 'cancel', id: v.id, ...(v.jetDown === true ? { jetDown: true } : {}) };
    case 'jethit':
      if (!finite(v.amount, 500) || v.amount <= 0) return null;
      if (typeof v.source !== 'string' || v.source.length > 32) return null;
      return { t: 'otstrike', op: 'jethit', id: v.id, amount: v.amount, source: v.source };
    default: return null;
  }
}

export class OvertimeStrikesNet implements WorldModule {
  /** Diagnostic records for unit tests and browser co-op proofs. */
  readonly stats = {
    ordersSent: 0,
    ordersReceived: 0,
    cancelsSent: 0,
    cancelsReceived: 0,
    jetHitsSent: 0,
    jetHitsApplied: 0,
  };
  /** Guest: most recently received strike orders with arrival timestamp (for `< 0.2 s` sync proofs). */
  readonly receivedOrders: { order: StrikeOrder; receivedAtMs: number; altitude: number }[] = [];
  /** Guest: cancelled strike ids received from host. */
  readonly receivedCancels: { id: number; jetDown: boolean; receivedAtMs: number }[] = [];

  /** Host: remember active jet-down ids so `overtime:strikeCancelled` sets `jetDown: true` when appropriate. */
  private readonly sentIds = new Set<number>();
  /** Guest: becomes true on first received strike so non-Overtime Outpost runs stay zero-cost. */
  private guestActive = false;

  constructor(private readonly w: WorldContext) {
    if (w.hosting) {
      w.listen('overtime:strike', order => {
        const strikes = this.getStrikes();
        const alt = strikes ? strikes.altitudeOf(order.id) : 28;
        const warn = Math.max(STRIKES[order.kind].warn, order.hitsAt - order.markAt);
        this.sentIds.add(order.id);
        this.stats.ordersSent++;
        w.send({
          t: 'otstrike',
          op: 'order',
          id: order.id,
          kind: order.kind,
          at: [r2(order.at.x), r2(order.at.y), r2(order.at.z)],
          yaw: r3(order.yaw),
          seed: order.seed >>> 0,
          warn: r2(warn),
          age: 0,
          accurate: order.accurate,
          alt: r2(alt),
        });
      });

      w.listen('overtime:strikeCancelled', ev => {
        if (!this.sentIds.has(ev.id)) return;
        this.sentIds.delete(ev.id);
        const strikes = this.getStrikes();
        const jet = strikes?.jetOf(ev.id);
        const jetDown = jet !== null && jet !== undefined && !jet.alive;
        this.stats.cancelsSent++;
        w.send({ t: 'otstrike', op: 'cancel', id: ev.id, ...(jetDown ? { jetDown: true } : {}) });
      });

      w.router.host('otstrike', (raw, from) => {
        const ev = cleanOvertimeStrike(raw);
        if (!ev || ev.op !== 'jethit') return;
        const life = w.life(from);
        if (!life || life.down) return;
        const strikes = this.getStrikes();
        if (!strikes) return;
        this.stats.jetHitsApplied++;
        strikes.applyRemoteJetHit(ev.id, ev.amount, ev.source);
      });
    } else {
      w.router.guest('otstrike', raw => {
        const ev = cleanOvertimeStrike(raw);
        if (!ev || ev.op === 'jethit') return;
        if (ev.op === 'order') this.guestHandleOrder(ev);
        else this.guestHandleCancel(ev);
      });
    }
  }

  /** Host: send all currently active strikes to an arriving/reconnecting guest. */
  catchUp(peerId: string): void {
    if (!this.w.hosting || this.sentIds.size === 0) return;
    const strikes = this.getStrikes();
    if (!strikes) return;
    const now = this.w.ctx.time?.elapsed ?? 0;
    for (const { order, altitude } of strikes.activeOrders()) {
      const warn = Math.max(STRIKES[order.kind].warn, order.hitsAt - order.markAt);
      const age = Math.max(0, Math.min(29, now - order.markAt));
      this.w.send({
        t: 'otstrike',
        op: 'order',
        id: order.id,
        kind: order.kind,
        at: [r2(order.at.x), r2(order.at.y), r2(order.at.z)],
        yaw: r3(order.yaw),
        seed: order.seed >>> 0,
        warn: r2(warn),
        age: r3(age),
        accurate: order.accurate,
        alt: r2(altitude),
      }, peerId);
    }
  }

  /** Guest: advance cosmetic remote strike visuals every frame (called from `CoopWorld.updateGuests`). */
  animate(dt: number): void {
    if (this.w.hosting || !this.guestActive) return;
    this.getStrikes()?.tickRemote(dt);
  }

  dispose(): void {
    this.sentIds.clear();
    this.receivedOrders.length = 0;
    this.receivedCancels.length = 0;
    if (!this.w.hosting && this.guestActive) {
      this.getStrikes()?.clearActive();
      this.guestActive = false;
    }
  }

  private guestHandleOrder(ev: Extract<OvertimeStrikesEvent, { op: 'order' }>): void {
    this.guestActive = true;
    const now = this.w.ctx.time?.elapsed ?? 0;
    const markAt = now - ev.age;
    const hitsAt = markAt + ev.warn;
    const order: StrikeOrder = {
      id: ev.id,
      kind: ev.kind,
      target: null,
      at: { x: ev.at[0], y: ev.at[1], z: ev.at[2] },
      yaw: ev.yaw,
      markAt,
      hitsAt,
      seed: ev.seed,
      accurate: ev.accurate,
    };

    this.stats.ordersReceived++;
    this.receivedOrders.push({ order, receivedAtMs: performance.now(), altitude: ev.alt });
    if (this.receivedOrders.length > 32) this.receivedOrders.shift();

    const strikes = this.getStrikes();
    if (strikes) {
      strikes.receiveRemoteOrder(order, ev.alt, (strikeId, amount, source) => {
        this.stats.jetHitsSent++;
        this.w.send({ t: 'otstrike', op: 'jethit', id: strikeId, amount: Math.round(amount), source: source.slice(0, 32) });
      });
    } else {
      // Fallback for headless/minimal unit tests without full Outpost: still emit HUD warning chip event.
      this.w.ctx.events.emit('overtime:strike', order);
    }
  }

  private guestHandleCancel(ev: Extract<OvertimeStrikesEvent, { op: 'cancel' }>): void {
    this.stats.cancelsReceived++;
    this.receivedCancels.push({ id: ev.id, jetDown: ev.jetDown === true, receivedAtMs: performance.now() });
    if (this.receivedCancels.length > 32) this.receivedCancels.shift();

    const strikes = this.getStrikes();
    if (strikes) {
      strikes.receiveRemoteCancel(ev.id, ev.jetDown === true);
    } else {
      this.w.ctx.events.emit('overtime:strikeCancelled', { id: ev.id });
    }
  }

  private getStrikes(): OvertimeStrikes | null {
    const manager = this.w.ctx.enemies as EnemyManager | undefined;
    return manager?.outpost?.waves?.overtimeLoop?.strikes ?? null;
  }
}

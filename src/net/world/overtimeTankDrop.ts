/**
 * Stage 7N — Co-op Replication for Tank Drop by Parachute (`ottankdrop`, `otcanopyhit`).
 *
 * Host runs the authoritative `TankDropSystem` (cargo plane entry, 9.0 s descent, canopy severing,
 * 220 dmg touchdown blast on `hostPlayers()`, and stationary tank / wreck spawn via `VehicleSystem`
 * which replicates via `world/vehicles.ts`).
 *
 * Host broadcasts:
 *  - `ottankdrop` `op: 'sync'` immediately on drop start, pallet release, canopy sever, touchdown,
 *    cut-free, and late-join `catchUp`.
 *  - `ottankdrop` `op: 'pos'` (~65 bytes) at 10 Hz during active descent so every guest keeps the
 *    `4.2 x 8.8 m` pallet and 3 `9.0 m` canopies within `<= 1 m` of the host throughout descent.
 *
 * Guests draw the unarmed 4-turboprop cargo plane, ground landing mark, descending pallet + tank visual,
 * 3 shootable 9.0 m canopies on 12.0 m lines, cosmetic-only touchdown blast (`0` local guest damage),
 * and draped cloth cut-away; guest canopy hits forward via `otcanopyhit` to the host.
 */
import * as THREE from 'three';
import type { EnemyManager } from '../../enemies/EnemyManager';
import {
  DROP_OUTCOMES,
  TANK_DROP,
  type CanopyState,
  type DropOutcome,
  type TankDropPhase,
} from '../../enemies/outpost/overtime/plan';
import {
  unpackCanopyMask,
  type TankDropSystem,
  type TankDropWireRecord,
} from '../../enemies/outpost/overtime/tankDrop';
import type { WorldContext, WorldModule } from './context';
import { finite, uint } from './overtime';

export type OvertimeTankDropEvent =
  | {
    t: 'ottankdrop';
    op: 'sync';
    id: number;
    padId: string;
    label: string;
    pad: readonly [number, number, number];
    padYaw: number;
    apYaw: number;
    apAlt: number;
    seed: number;
    phase: TankDropPhase;
    el: number;
    del: number;
    lel: number;
    py: number;
    vy: number;
    /** 2 bits per canopy: 0=open, 1=shot, 2=collapsed, 3=cut. */
    cm: number;
    shot: number;
    out?: DropOutcome;
  }
  | {
    t: 'ottankdrop';
    op: 'pos';
    id: number;
    py: number;
    vy: number;
    del: number;
    cm: number;
    shot: number;
  }
  | {
    t: 'otcanopyhit';
    id: number;
    c: number;
    amt: number;
    p: readonly [number, number, number];
  };

export const OVERTIME_TANK_DROP_WIRE: import('../pressure').WireClasses<OvertimeTankDropEvent> = {
  ottankdrop: 'fact',
  otcanopyhit: 'fact',
};

const VALID_PHASES: readonly TankDropPhase[] = ['planeInbound', 'palletOut', 'falling', 'landed', 'cutFree', 'fighting', 'wrecked'];
const POS_INTERVAL_MS = 100;
const r2 = (n: number): number => Math.round(n * 100) / 100;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const _pt = new THREE.Vector3();

function cleanVec3(v: unknown, max = 10_000): [number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 3) return null;
  const x = v[0], y = v[1], z = v[2];
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  if (Math.abs(x) > max || Math.abs(y) > max || Math.abs(z) > max) return null;
  return [x, y, z];
}

/** Validates an incoming `ottankdrop` packet from the wire. */
export function cleanOvertimeTankDrop(raw: unknown): Extract<OvertimeTankDropEvent, { t: 'ottankdrop' }> | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Extract<OvertimeTankDropEvent, { t: 'ottankdrop' }>;
  if (!uint(v.id, 0xffffffff) || v.id === 0) return null;
  if (v.op === 'sync') {
    if (typeof v.padId !== 'string' || v.padId.length > 40) return null;
    if (typeof v.label !== 'string' || v.label.length > 64) return null;
    const pad = cleanVec3(v.pad);
    if (!pad) return null;
    if (typeof v.padYaw !== 'number' || !Number.isFinite(v.padYaw) || Math.abs(v.padYaw) > 20) return null;
    if (typeof v.apYaw !== 'number' || !Number.isFinite(v.apYaw) || Math.abs(v.apYaw) > 20) return null;
    if (!finite(v.apAlt, 400)) return null;
    if (!uint(v.seed)) return null;
    if (!VALID_PHASES.includes(v.phase)) return null;
    if (!finite(v.el, 600) || !finite(v.del, 120) || !finite(v.lel, 600)) return null;
    if (typeof v.py !== 'number' || !Number.isFinite(v.py) || Math.abs(v.py) > 2000) return null;
    if (!finite(v.vy, 300)) return null;
    if (!uint(v.cm, 0x3f)) return null;
    if (!uint(v.shot, 3)) return null;
    if (v.out !== undefined && !DROP_OUTCOMES.includes(v.out)) return null;
    return {
      t: 'ottankdrop',
      op: 'sync',
      id: v.id,
      padId: v.padId,
      label: v.label,
      pad,
      padYaw: v.padYaw,
      apYaw: v.apYaw,
      apAlt: v.apAlt,
      seed: v.seed,
      phase: v.phase,
      el: v.el,
      del: v.del,
      lel: v.lel,
      py: v.py,
      vy: v.vy,
      cm: v.cm,
      shot: v.shot,
      ...(v.out !== undefined ? { out: v.out } : {}),
    };
  }
  if (v.op === 'pos') {
    if (typeof v.py !== 'number' || !Number.isFinite(v.py) || Math.abs(v.py) > 2000) return null;
    if (!finite(v.vy, 300)) return null;
    if (!finite(v.del, 120)) return null;
    if (!uint(v.cm, 0x3f)) return null;
    if (!uint(v.shot, 3)) return null;
    return {
      t: 'ottankdrop',
      op: 'pos',
      id: v.id,
      py: v.py,
      vy: v.vy,
      del: v.del,
      cm: v.cm,
      shot: v.shot,
    };
  }
  return null;
}

/** Validates an incoming `otcanopyhit` packet from the wire. */
export function cleanOvertimeCanopyHit(raw: unknown): Extract<OvertimeTankDropEvent, { t: 'otcanopyhit' }> | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Extract<OvertimeTankDropEvent, { t: 'otcanopyhit' }>;
  if (!uint(v.id, 0xffffffff) || v.id === 0) return null;
  if (!uint(v.c, 2)) return null;
  if (!finite(v.amt, 5000) || v.amt <= 0) return null;
  const p = cleanVec3(v.p);
  if (!p) return null;
  return { t: 'otcanopyhit', id: v.id, c: v.c, amt: v.amt, p };
}

export interface GuestTankDropState {
  id: number;
  padId: string;
  label: string;
  pad: [number, number, number];
  phase: TankDropPhase;
  palletY: number;
  fallVelocity: number;
  canopies: [CanopyState, CanopyState, CanopyState];
  canopiesShot: number;
  outcome: DropOutcome | null;
  planeActive: boolean;
  groundMarkVisible: boolean;
}

export class OvertimeTankDropNet implements WorldModule {
  readonly stats = {
    syncsSent: 0,
    syncsReceived: 0,
    posSent: 0,
    posReceived: 0,
    canopyHitsSent: 0,
    canopyHitsApplied: 0,
  };

  /** Guest: live replicated tank drops keyed by host drop id (for tests & browser proofs). */
  readonly guestDrops = new Map<number, GuestTankDropState>();

  private boundHost: TankDropSystem | null = null;
  private lastPosSentMs = 0;
  private guestActive = false;

  constructor(private readonly w: WorldContext) {
    if (w.hosting) {
      w.router.host('otcanopyhit', (raw, from) => {
        const ev = cleanOvertimeCanopyHit(raw);
        if (!ev) return;
        const life = w.life(from);
        if (!life || life.down) return;
        const drops = this.getTankDrops();
        if (!drops) return;
        _pt.set(ev.p[0], ev.p[1], ev.p[2]);
        if (drops.applyRemoteCanopyHit(ev.id, ev.c, ev.amt, _pt)) {
          this.stats.canopyHitsApplied++;
        }
      });
    } else {
      w.router.guest('ottankdrop', raw => {
        const ev = cleanOvertimeTankDrop(raw);
        if (!ev) return;
        this.guestActive = true;
        if (ev.op === 'sync') this.guestHandleSync(ev);
        else this.guestHandlePos(ev);
      });
    }
  }

  /** Host: bind lazily onto `overtimeLoop.tankDrops` and stream 10 Hz `pos` updates during descent. */
  update(now: number): void {
    if (!this.w.hosting) return;
    const drops = this.getTankDrops();
    if (drops !== this.boundHost) {
      if (this.boundHost) this.boundHost.onDropSync = null;
      this.boundHost = drops;
      if (drops) {
        drops.onDropSync = rec => {
          this.stats.syncsSent++;
          this.w.send(this.packSync(rec));
        };
      }
    }
    if (!drops) return;

    if (now - this.lastPosSentMs < POS_INTERVAL_MS) return;
    const records = drops.getNetDropRecords();
    let anySent = false;
    for (const rec of records) {
      if (rec.phase !== 'falling') continue;
      this.stats.posSent++;
      anySent = true;
      this.w.send({
        t: 'ottankdrop',
        op: 'pos',
        id: rec.id,
        py: r2(rec.palletY),
        vy: r2(rec.fallVelocity),
        del: r2(rec.descentElapsed),
        cm: rec.canopyMask,
        shot: rec.canopiesShot,
      });
    }
    if (anySent) this.lastPosSentMs = now;
  }

  /** Host: send all active tank drops to an arriving/reconnecting guest. */
  catchUp(peerId: string): void {
    if (!this.w.hosting) return;
    const drops = this.getTankDrops();
    if (!drops) return;
    for (const rec of drops.getNetDropRecords()) {
      this.w.send(this.packSync(rec), peerId);
    }
  }

  /** Guest: advance remote tank drop visuals & canopy colliders every frame. */
  animate(dt: number): void {
    if (this.w.hosting || !this.guestActive || dt <= 0) return;
    const drops = this.getTankDrops();
    if (drops) {
      drops.tickRemote(dt);
      for (const snap of drops.getSnapshots()) {
        const g = this.guestDrops.get(snap.id);
        if (!g) continue;
        g.palletY = snap.at.y;
        g.phase = snap.phase;
        g.planeActive = snap.planeActive;
        g.groundMarkVisible = snap.groundMarkVisible;
        g.canopies = [
          snap.canopies[0] ?? 'open',
          snap.canopies[1] ?? 'open',
          snap.canopies[2] ?? 'open',
        ];
        g.canopiesShot = snap.canopiesShot;
        g.outcome = snap.outcome;
      }
    } else {
      for (const g of this.guestDrops.values()) {
        if (g.phase === 'falling') {
          g.palletY = Math.max(g.pad[1], g.palletY - g.fallVelocity * dt);
        }
      }
    }
  }

  /** Guest: forwards a canopy hit to the host (used by remote canopy colliders and tests/proofs). */
  sendCanopyHit(dropId: number, canopyIndex: number, amount: number, point: THREE.Vector3): void {
    if (this.w.hosting || !(amount > 0)) return;
    const c = Math.max(0, Math.min(2, Math.floor(canopyIndex)));
    this.stats.canopyHitsSent++;
    this.w.send({
      t: 'otcanopyhit',
      id: dropId,
      c,
      amt: Math.round(amount),
      p: [r2(point.x), r2(point.y), r2(point.z)],
    });
  }

  dispose(): void {
    if (this.boundHost) {
      this.boundHost.onDropSync = null;
      this.boundHost = null;
    }
    if (!this.w.hosting && this.guestActive) {
      this.getTankDrops()?.clearRemoteDrops();
    }
    this.guestDrops.clear();
    this.guestActive = false;
  }

  private packSync(rec: TankDropWireRecord): Extract<OvertimeTankDropEvent, { op: 'sync' }> {
    return {
      t: 'ottankdrop',
      op: 'sync',
      id: rec.id,
      padId: rec.padId.slice(0, 40),
      label: rec.label.slice(0, 64),
      pad: [r2(rec.padPos[0]), r2(rec.padPos[1]), r2(rec.padPos[2])],
      padYaw: r3(rec.padYaw),
      apYaw: r3(rec.approachYaw),
      apAlt: r2(rec.approachAlt),
      seed: rec.seed >>> 0,
      phase: rec.phase,
      el: r2(rec.elapsed),
      del: r2(rec.descentElapsed),
      lel: r2(rec.landedElapsed),
      py: r2(rec.palletY),
      vy: r2(rec.fallVelocity),
      cm: rec.canopyMask & 0x3f,
      shot: Math.min(3, Math.max(0, rec.canopiesShot | 0)),
      ...(rec.outcome ? { out: rec.outcome } : {}),
    };
  }

  private guestHandleSync(ev: Extract<OvertimeTankDropEvent, { op: 'sync' }>): void {
    this.stats.syncsReceived++;
    const rec: TankDropWireRecord = {
      id: ev.id,
      padId: ev.padId,
      label: ev.label,
      padPos: [ev.pad[0], ev.pad[1], ev.pad[2]],
      padYaw: ev.padYaw,
      approachYaw: ev.apYaw,
      approachAlt: ev.apAlt,
      seed: ev.seed,
      phase: ev.phase,
      elapsed: ev.el,
      descentElapsed: ev.del,
      landedElapsed: ev.lel,
      palletY: ev.py,
      fallVelocity: ev.vy,
      canopyMask: ev.cm,
      canopiesShot: ev.shot,
      outcome: ev.out ?? null,
    };

    const canopies = unpackCanopyMask(ev.cm);
    this.guestDrops.set(ev.id, {
      id: ev.id,
      padId: ev.padId,
      label: ev.label,
      pad: [ev.pad[0], ev.pad[1], ev.pad[2]],
      phase: ev.phase,
      palletY: ev.py,
      fallVelocity: ev.vy,
      canopies,
      canopiesShot: ev.shot,
      outcome: ev.out ?? null,
      planeActive: ev.el < TANK_DROP.planeHeardBefore + 4.5,
      groundMarkVisible: ev.phase === 'palletOut' || ev.phase === 'falling',
    });

    const drops = this.getTankDrops();
    if (drops) {
      drops.receiveRemoteDrop(rec, (dropId, canopyIndex, amount, pt) => {
        this.sendCanopyHit(dropId, canopyIndex, amount, pt);
      });
    } else if (ev.out === 'wreck' || ev.phase === 'wrecked') {
      this.w.ctx.hud?.feed?.('DELIVERY REFUSED', '#ffba58');
    }
  }

  private guestHandlePos(ev: Extract<OvertimeTankDropEvent, { op: 'pos' }>): void {
    this.stats.posReceived++;
    const g = this.guestDrops.get(ev.id);
    if (g) {
      g.palletY = ev.py;
      g.fallVelocity = ev.vy;
      g.canopies = unpackCanopyMask(ev.cm);
      g.canopiesShot = ev.shot;
    }
    this.getTankDrops()?.updateRemoteDropPos(ev.id, ev.py, ev.vy, ev.del, ev.cm, ev.shot);
  }

  private getTankDrops(): TankDropSystem | null {
    const waves = this.w.ctx.waves as { overtimeLoop?: { tankDrops?: TankDropSystem } } | undefined;
    if (waves?.overtimeLoop?.tankDrops) return waves.overtimeLoop.tankDrops;
    const manager = this.w.ctx.enemies as EnemyManager | undefined;
    return manager?.outpost?.waves?.overtimeLoop?.tankDrops ?? null;
  }
}

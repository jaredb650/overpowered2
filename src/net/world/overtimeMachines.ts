/**
 * Stage 6N — Co-op Replication for Overtime Machine Rounds (`otmachine`).
 *
 * Attack helicopters (`EnemyChopper`) and ground vehicles already replicate continuously via `world/vehicles.ts`
 * (including multi-chopper support for Round 23, tail rotor loss, stricken fire/smoke, wrecks, and guest hit claims).
 *
 * This module replicates:
 *  - `OvertimeStrikeJet` passes (`jetPass`, `jetHp`, `jetDown`, `jetGone`): one compact pass order per pass
 *    (plus `catchUp` with live `age` for arriving guests) so guests render the exact same Warthog/Harrier PBR rig,
 *    flight curve, airburst, and safe wreck debris, and can shoot down strike jets authoritatively via `jethit`.
 *  - Overtime helicopter lifecycle / tail-loss / RTB egress notices (`heli`) so guests see matching feeds & telemetry.
 */
import * as THREE from 'three';
import type { AiJetKind } from '../../enemies/dogfight/aiJet';
import type { EnemyManager } from '../../enemies/EnemyManager';
import {
  OvertimeStrikeJet,
  type HeliNetState,
  type JetPassPlan,
  type OvertimeMachines,
} from '../../enemies/outpost/overtime/machines';
import type { VehicleSystem } from '../../enemies/vehicles';
import { ModelMaterials } from '../../progression/modelkit';
import type { WorldContext, WorldModule } from './context';
import type { Credit } from './credit';
import { finite, uint } from './overtime';

export type OvertimeHeliState = HeliNetState['state'];

export type OvertimeMachinesEvent =
  | {
    t: 'otmachine';
    op: 'jetPass';
    id: number;
    kind: AiJetKind;
    start: readonly [number, number, number];
    end: readonly [number, number, number];
    alt: number;
    yaw: number;
    speed: number;
    dur: number;
    /** Seconds already elapsed in this pass (0 on live send, > 0 on catch-up). */
    age: number;
    hp: number;
    maxHp: number;
    pass: number;
    maxPass: number;
  }
  | { t: 'otmachine'; op: 'jetHp'; id: number; hp: number }
  | {
    t: 'otmachine';
    op: 'jetDown';
    id: number;
    air: readonly [number, number, number];
    safe: readonly [number, number, number];
  }
  | { t: 'otmachine'; op: 'jetGone'; id: number; rtb?: boolean }
  | { t: 'otmachine'; op: 'heli'; id: number; state: OvertimeHeliState; support?: boolean }
  | {
    t: 'otmachine';
    op: 'jethit';
    id: number;
    amount: number;
    p: readonly [number, number, number];
    src: string;
    direct?: true;
  };

export const OVERTIME_MACHINES_WIRE: import('../pressure').WireClasses<OvertimeMachinesEvent> = {
  otmachine: 'fact',
};

const VALID_JET_KINDS: readonly AiJetKind[] = ['warthog', 'harrier'];
const VALID_HELI_STATES: readonly OvertimeHeliState[] = ['inbound', 'engaged', 'leaving', 'gone', 'downed', 'tailLost'];
const r2 = (n: number): number => Math.round(n * 100) / 100;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const _pt = new THREE.Vector3();
const _zero = new THREE.Vector3();

function cleanVec3(v: unknown, max = 10_000): [number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 3) return null;
  const x = v[0], y = v[1], z = v[2];
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  if (Math.abs(x) > max || Math.abs(y) > max || Math.abs(z) > max) return null;
  return [x, y, z];
}

/** Validates an incoming `otmachine` packet from the wire. */
export function cleanOvertimeMachine(raw: unknown): OvertimeMachinesEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as OvertimeMachinesEvent;
  if (!uint(v.id, 0xffffffff) || v.id === 0) return null;
  switch (v.op) {
    case 'jetPass': {
      if (!VALID_JET_KINDS.includes(v.kind)) return null;
      const start = cleanVec3(v.start);
      const end = cleanVec3(v.end);
      if (!start || !end) return null;
      if (!finite(v.alt, 400)) return null;
      if (typeof v.yaw !== 'number' || !Number.isFinite(v.yaw) || Math.abs(v.yaw) > 20) return null;
      if (!finite(v.speed, 300) || v.speed <= 0) return null;
      if (!finite(v.dur, 60) || v.dur <= 0.1) return null;
      if (!finite(v.age, 60)) return null;
      if (!finite(v.hp, 5000)) return null;
      if (!finite(v.maxHp, 5000) || v.maxHp <= 0) return null;
      if (!uint(v.pass, 32) || !uint(v.maxPass, 32) || v.maxPass === 0) return null;
      return {
        t: 'otmachine',
        op: 'jetPass',
        id: v.id,
        kind: v.kind,
        start,
        end,
        alt: v.alt,
        yaw: v.yaw,
        speed: v.speed,
        dur: v.dur,
        age: v.age,
        hp: v.hp,
        maxHp: v.maxHp,
        pass: v.pass,
        maxPass: v.maxPass,
      };
    }
    case 'jetHp': {
      if (!finite(v.hp, 5000)) return null;
      return { t: 'otmachine', op: 'jetHp', id: v.id, hp: v.hp };
    }
    case 'jetDown': {
      const air = cleanVec3(v.air);
      const safe = cleanVec3(v.safe);
      if (!air || !safe) return null;
      return { t: 'otmachine', op: 'jetDown', id: v.id, air, safe };
    }
    case 'jetGone': {
      return { t: 'otmachine', op: 'jetGone', id: v.id, ...(v.rtb === true ? { rtb: true } : {}) };
    }
    case 'heli': {
      if (!VALID_HELI_STATES.includes(v.state)) return null;
      return {
        t: 'otmachine',
        op: 'heli',
        id: v.id,
        state: v.state,
        ...(v.support === true ? { support: true } : {}),
      };
    }
    case 'jethit': {
      if (!finite(v.amount, 5000) || v.amount <= 0) return null;
      const p = cleanVec3(v.p);
      if (!p) return null;
      if (typeof v.src !== 'string' || v.src.length > 32) return null;
      return {
        t: 'otmachine',
        op: 'jethit',
        id: v.id,
        amount: v.amount,
        p,
        src: v.src,
        ...(v.direct === true ? { direct: true } : {}),
      };
    }
    default:
      return null;
  }
}

export interface GuestJetRecord {
  id: number;
  kind: AiJetKind;
  alive: boolean;
  phase: 'holding' | 'pass' | 'downed' | 'departed';
  hp: number;
  maxHp: number;
  pass: number;
  maxPass: number;
  position: THREE.Vector3;
  plan: JetPassPlan | null;
  elapsed: number;
  crashSpot: THREE.Vector3 | null;
  jet: OvertimeStrikeJet | null;
}

export class OvertimeMachinesNet implements WorldModule {
  readonly stats = {
    jetPassesSent: 0,
    jetPassesReceived: 0,
    jetDownsSent: 0,
    jetDownsReceived: 0,
    jetGonesSent: 0,
    jetGonesReceived: 0,
    jetHitsSent: 0,
    jetHitsApplied: 0,
    heliEventsSent: 0,
    heliEventsReceived: 0,
  };

  /** Guest: live/recent replicated Overtime strike jets keyed by host uid (for tests & browser proofs). */
  readonly guestJets = new Map<number, GuestJetRecord>();
  /** Guest: latest Overtime helicopter lifecycle events keyed by host scheduled heli id. */
  readonly guestHelis = new Map<number, { id: number; state: OvertimeHeliState; tailLost: boolean; support: boolean }>();

  private boundHost: OvertimeMachines | null = null;
  private guestMaterials: ModelMaterials | null = null;
  private guestActive = false;

  constructor(private readonly w: WorldContext, private readonly credit: Credit) {
    if (w.hosting) {
      w.router.host('otmachine', (raw, from) => {
        const ev = cleanOvertimeMachine(raw);
        if (!ev || ev.op !== 'jethit') return;
        const life = w.life(from);
        if (!life || life.down) return;
        const machines = this.getHostMachines();
        if (!machines) return;
        const prevOwner = this.credit.as(from);
        try {
          _pt.set(ev.p[0], ev.p[1], ev.p[2]);
          const res = machines.applyRemoteJetHit(ev.id, _pt, ev.amount, ev.src, ev.direct === true);
          if (res.hit) {
            this.stats.jetHitsApplied++;
            if (res.alive) {
              w.send({ t: 'otmachine', op: 'jetHp', id: ev.id, hp: res.hp });
            }
          }
        } finally {
          this.credit.as(prevOwner);
        }
      });
    } else {
      w.router.guest('otmachine', raw => {
        const ev = cleanOvertimeMachine(raw);
        if (!ev || ev.op === 'jethit') return;
        this.guestActive = true;
        switch (ev.op) {
          case 'jetPass': this.guestHandleJetPass(ev); break;
          case 'jetHp': this.guestHandleJetHp(ev); break;
          case 'jetDown': this.guestHandleJetDown(ev); break;
          case 'jetGone': this.guestHandleJetGone(ev); break;
          case 'heli': this.guestHandleHeli(ev); break;
        }
      });
    }
  }

  /** Host: bind lazily onto `overtimeLoop.machines` whenever an Overtime run creates or replaces it. */
  update(): void {
    if (!this.w.hosting) return;
    const machines = this.getHostMachines();
    if (machines === this.boundHost) return;
    this.unbindHost();
    if (!machines) return;
    this.boundHost = machines;

    machines.onJetPass = (jet, plan) => {
      this.stats.jetPassesSent++;
      this.w.send(this.packJetPass(jet, plan, 0));
    };
    machines.onJetDown = (jet, airPos, safeSpot) => {
      this.stats.jetDownsSent++;
      this.w.send({
        t: 'otmachine',
        op: 'jetDown',
        id: jet.uid,
        air: [r2(airPos.x), r2(airPos.y), r2(airPos.z)],
        safe: [r2(safeSpot.x), r2(safeSpot.y), r2(safeSpot.z)],
      });
    };
    machines.onJetDepart = (jet, rtb) => {
      this.stats.jetGonesSent++;
      this.w.send({ t: 'otmachine', op: 'jetGone', id: jet.uid, ...(rtb ? { rtb: true } : {}) });
    };
    machines.onHeliEvent = ev => {
      this.stats.heliEventsSent++;
      this.w.send({
        t: 'otmachine',
        op: 'heli',
        id: ev.id,
        state: ev.state,
        ...(ev.support ? { support: true } : {}),
      });
    };
  }

  /** Host: send active jet passes and helicopter lifecycle states to an arriving/reconnecting guest. */
  catchUp(peerId: string): void {
    if (!this.w.hosting) return;
    const machines = this.getHostMachines();
    if (!machines) return;
    for (const { jet, plan, age } of machines.getActiveJetPasses()) {
      this.w.send(this.packJetPass(jet, plan, age), peerId);
    }
    for (const h of machines.getHeliStates()) {
      this.w.send({
        t: 'otmachine',
        op: 'heli',
        id: h.id,
        state: h.state,
        ...(h.support ? { support: true } : {}),
      }, peerId);
    }
  }

  /** Guest: advance replicated Overtime strike jet rigs and crash debris every frame. */
  animate(dt: number): void {
    if (this.w.hosting || !this.guestActive || dt <= 0) return;
    const playerPos = this.w.ctx.player?.position ?? _zero;
    for (const rec of this.guestJets.values()) {
      if (rec.jet) {
        rec.jet.update(dt, playerPos);
        rec.position.copy(rec.jet.position);
        rec.phase = rec.jet.phase;
        rec.alive = rec.jet.alive;
      } else if (rec.alive && rec.phase === 'pass' && rec.plan) {
        rec.elapsed += dt;
        const frac = rec.elapsed / Math.max(0.01, rec.plan.duration);
        if (frac >= 1) {
          rec.phase = 'holding';
          rec.plan = null;
        } else {
          rec.position.lerpVectors(rec.plan.start, rec.plan.end, frac);
          const climbOffset = frac < 0.2 ? (0.2 - frac) * 18 : frac > 0.72 ? (frac - 0.72) * 26 : 0;
          rec.position.y = rec.plan.altitude + climbOffset;
        }
      }
    }
  }

  /** Guest: directly send a strike jet hit claim to host (also used by browser proofs / tests). */
  sendJetHit(id: number, point: THREE.Vector3, amount: number, source: string, direct = false): void {
    if (this.w.hosting || !(amount > 0)) return;
    this.stats.jetHitsSent++;
    this.w.send({
      t: 'otmachine',
      op: 'jethit',
      id,
      amount: Math.round(amount),
      p: [r2(point.x), r2(point.y), r2(point.z)],
      src: source.slice(0, 32),
      ...(direct ? { direct: true } : {}),
    });
  }

  dispose(): void {
    this.unbindHost();
    for (const rec of this.guestJets.values()) {
      rec.jet?.dispose();
    }
    this.guestJets.clear();
    this.guestHelis.clear();
    this.guestActive = false;
  }

  private packJetPass(jet: OvertimeStrikeJet, plan: JetPassPlan, age: number): Extract<OvertimeMachinesEvent, { op: 'jetPass' }> {
    return {
      t: 'otmachine',
      op: 'jetPass',
      id: jet.uid,
      kind: jet.kind,
      start: [r2(plan.start.x), r2(plan.start.y), r2(plan.start.z)],
      end: [r2(plan.end.x), r2(plan.end.y), r2(plan.end.z)],
      alt: r2(plan.altitude),
      yaw: r3(plan.yaw),
      speed: r2(plan.speed),
      dur: r2(plan.duration),
      age: r3(Math.max(0, age)),
      hp: Math.max(0, Math.round(jet.health)),
      maxHp: Math.round(jet.maxHealth),
      pass: jet.passesCompleted,
      maxPass: jet.maxPasses,
    };
  }

  private guestHandleJetPass(ev: Extract<OvertimeMachinesEvent, { op: 'jetPass' }>): void {
    this.stats.jetPassesReceived++;
    const start = new THREE.Vector3(ev.start[0], ev.start[1], ev.start[2]);
    const end = new THREE.Vector3(ev.end[0], ev.end[1], ev.end[2]);
    const anchor = start.clone().lerp(end, 0.5);
    anchor.y = ev.alt;
    const dir = end.clone().sub(start).normalize();
    const plan: JetPassPlan = {
      approachId: 'net',
      start,
      anchor,
      end,
      dir,
      yaw: ev.yaw,
      altitude: ev.alt,
      speed: ev.speed,
      duration: ev.dur,
    };

    let rec = this.guestJets.get(ev.id);
    if (!rec) {
      const vehicles = (this.w.ctx.enemies as EnemyManager | undefined)?.vehicles as VehicleSystem | null | undefined;
      let jet: OvertimeStrikeJet | null = null;
      if (vehicles) {
        if (!this.guestMaterials && this.w.ctx.render?.scene) {
          this.guestMaterials = new ModelMaterials(this.w.ctx);
        }
        jet = new OvertimeStrikeJet(
          this.w.ctx,
          vehicles,
          this.guestMaterials,
          ev.kind,
          ev.maxPass,
          () => {},
          () => {},
          (at, out) => out.copy(at),
          {
            uidOverride: ev.id,
            remoteMode: true,
            onRemoteHit: (j, point, amount, source, direct) => {
              this.sendJetHit(j.uid, point, amount, source, direct);
            },
          },
        );
      }
      rec = {
        id: ev.id,
        kind: ev.kind,
        alive: true,
        phase: 'pass',
        hp: ev.hp,
        maxHp: ev.maxHp,
        pass: ev.pass,
        maxPass: ev.maxPass,
        position: start.clone(),
        plan,
        elapsed: ev.age,
        crashSpot: null,
        jet,
      };
      this.guestJets.set(ev.id, rec);
    }

    rec.alive = true;
    rec.phase = 'pass';
    rec.hp = ev.hp;
    rec.maxHp = ev.maxHp;
    rec.pass = ev.pass;
    rec.plan = plan;
    rec.elapsed = ev.age;

    if (rec.jet) {
      rec.jet.alive = true;
      rec.jet.health = ev.hp;
      rec.jet.passesCompleted = ev.pass;
      rec.jet.startPass(plan, anchor);
      if (ev.age > 0) rec.jet.setPassTime(ev.age);
      rec.position.copy(rec.jet.position);
    } else {
      const frac = Math.min(1, Math.max(0, ev.age / Math.max(0.01, ev.dur)));
      rec.position.lerpVectors(start, end, frac);
      const climbOffset = frac < 0.2 ? (0.2 - frac) * 18 : frac > 0.72 ? (frac - 0.72) * 26 : 0;
      rec.position.y = ev.alt + climbOffset;
    }

    this.w.ctx.events.emit('overtime:machine', { kind: 'jet', id: ev.id, state: 'engaged' });
  }

  private guestHandleJetHp(ev: Extract<OvertimeMachinesEvent, { op: 'jetHp' }>): void {
    const rec = this.guestJets.get(ev.id);
    if (!rec) return;
    rec.hp = ev.hp;
    if (rec.jet) rec.jet.health = ev.hp;
  }

  private guestHandleJetDown(ev: Extract<OvertimeMachinesEvent, { op: 'jetDown' }>): void {
    this.stats.jetDownsReceived++;
    const airPos = new THREE.Vector3(ev.air[0], ev.air[1], ev.air[2]);
    const safeSpot = new THREE.Vector3(ev.safe[0], ev.safe[1], ev.safe[2]);
    const rec = this.guestJets.get(ev.id);
    if (rec) {
      rec.alive = false;
      rec.hp = 0;
      rec.phase = 'downed';
      rec.plan = null;
      rec.crashSpot = safeSpot.clone();
      if (rec.jet) {
        rec.jet.remoteDown(airPos, safeSpot);
      } else {
        this.w.ctx.hud?.feed?.(`${rec.kind === 'warthog' ? 'WARTHOG' : 'HARRIER'} SHOT DOWN`, '#ff7a30');
      }
    }
    this.w.ctx.events.emit('overtime:machine', { kind: 'jet', id: ev.id, state: 'downed' });
  }

  private guestHandleJetGone(ev: Extract<OvertimeMachinesEvent, { op: 'jetGone' }>): void {
    this.stats.jetGonesReceived++;
    const rec = this.guestJets.get(ev.id);
    if (rec) {
      rec.alive = false;
      rec.phase = 'departed';
      rec.plan = null;
      rec.jet?.depart();
    }
    if (ev.rtb) this.w.ctx.hud?.feed?.('STRIKE JET RTB', '#7ac7ff');
    this.w.ctx.events.emit('overtime:machine', { kind: 'jet', id: ev.id, state: 'gone' });
  }

  private guestHandleHeli(ev: Extract<OvertimeMachinesEvent, { op: 'heli' }>): void {
    this.stats.heliEventsReceived++;
    const prev = this.guestHelis.get(ev.id);
    const tailLost = (prev?.tailLost ?? false) || ev.state === 'tailLost';
    const nextState = ev.state === 'tailLost' ? (prev?.state ?? 'engaged') : ev.state;
    const support = ev.support === true || (prev?.support ?? false);
    this.guestHelis.set(ev.id, { id: ev.id, state: nextState, tailLost, support });

    if (ev.state === 'inbound') {
      this.w.ctx.hud?.feed?.(support ? 'SUPPORT HELICOPTER INBOUND' : 'ATTACK HELICOPTER INBOUND', '#ff7a30');
    } else if (ev.state === 'leaving') {
      this.w.ctx.hud?.feed?.('ATTACK HELICOPTER RTB', '#7ac7ff');
    }

    if (ev.state !== 'tailLost') {
      this.w.ctx.events.emit('overtime:machine', { kind: 'helicopter', id: ev.id, state: ev.state });
    }
  }

  private unbindHost(): void {
    if (!this.boundHost) return;
    this.boundHost.onJetPass = null;
    this.boundHost.onJetDown = null;
    this.boundHost.onJetDepart = null;
    this.boundHost.onHeliEvent = null;
    this.boundHost = null;
  }

  private getHostMachines(): OvertimeMachines | null {
    const waves = this.w.ctx.waves as { overtimeLoop?: { machines?: OvertimeMachines } } | undefined;
    if (waves?.overtimeLoop?.machines) return waves.overtimeLoop.machines;
    const manager = this.w.ctx.enemies as EnemyManager | undefined;
    return manager?.outpost?.waves?.overtimeLoop?.machines ?? null;
  }
}

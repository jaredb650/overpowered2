/** Host-simulated player vehicles between rides. Occupied hulls keep their existing driver pose stream. */
import * as THREE from 'three';
import { CG } from '../../core/contracts';
import { damp, dampAngle, wrapAngle } from '../../core/math';
import { DRIVE_VEHICLES } from '../../vehicles/drive/data';
import type { DriveableManager } from '../../vehicles/drive/manager';
import { capturedKind, type DriveVehicleId } from '../../vehicles/drive/types';
import type { DriveableVehicle } from '../../vehicles/drive/vehicle';
import { carrierLinks, type Carrier } from '../../weapons/hold';
import type { WorldContext } from './context';
import { ListParts, SIDE, sendList } from './sideList';
import type { Vec } from './wire';

const IDS = Object.keys(DRIVE_VEHICLES);
const SEAT_STRIDE = 0x1000000;
const SEND_MOVING = 1 / 15;
const SEND_IDLE = 0.5;
const STAGE_RETRY = 1;
const MAX_STAGED_PER_SEAT = 8;
const _at = new THREE.Vector3();
const _probe = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const _impulse = new THREE.Vector3();

type ParkedRow = [key: number, kind: DriveVehicleId, pose: number[], pool: string | null];

interface Replica {
  vehicle: DriveableVehicle;
  pose: number[];
  target: number[];
  stamp: number;
  missingSince: number;
}

export function driveablesOf(w: WorldContext): DriveableManager | null {
  return w.ctx.progression?.driveables ?? null;
}

export function isDriveId(id: unknown): id is DriveVehicleId {
  return typeof id === 'string' && Object.hasOwn(DRIVE_VEHICLES, id);
}

export function validHullKey(key: unknown): key is number {
  return typeof key === 'number' && Number.isInteger(key) && key > 0 && key < 5 * SEAT_STRIDE;
}

export function validHullPose(p: unknown): p is number[] {
  if (!Array.isArray(p) || p.length !== 13 || !Number.isInteger(p[12]) || p[12] < 0 || p[12] > (1000 << 11) + 0x6ff || ((p[12] >> 8) & 7) > 6) return false;
  for (let i = 0; i < 12; i++) {
    if (typeof p[i] !== 'number' || !Number.isFinite(p[i]) || Math.abs(p[i]) > (i < 3 ? 10000 : 1e7)) return false;
  }
  return true;
}

/** Damp the last pose toward the newest sample and converge exactly to its quantized resting pose. */
export function smoothParkedPose(p: number[], target: number[], dt: number): void {
  const snap = (target[0]! - p[0]!) ** 2 + (target[1]! - p[1]!) ** 2 + (target[2]! - p[2]!) ** 2 > 64 ** 2;
  for (let i = 0; i < 12; i++) {
    const to = target[i]!;
    const angle = i === 3 || i === 5 || i === 6;
    const next = angle ? dampAngle(p[i]!, to, 18, dt) : damp(p[i]!, to, 18, dt);
    p[i] = snap || Math.abs(angle ? wrapAngle(to - next) : to - next) < 0.001 ? to : next;
  }
  p[12] = target[12]!;
}

export class DriveBodies {
  private parts = new ListParts();
  private readonly replicas = new Map<number, Replica>();
  private readonly rows: ParkedRow[] = [];
  private readonly hullRows = new WeakMap<DriveableVehicle, ParkedRow>();
  private readonly stageAgain = new WeakMap<DriveableVehicle, number>();
  /** Driver claims excluded from the parked stream until the host takes the wheel back. */
  private readonly driven = new Map<number, number>();
  private readonly links;
  private next = 0;
  private sentEmpty = 0;

  constructor(private readonly w: WorldContext) {
    this.links = carrierLinks(w.ctx);
    w.side?.(SIDE.driveables, value => this.receive(value));
    if (w.hosting) w.ctx.physics?.radialListeners?.add(this.push);
  }

  private vehicles(): readonly DriveableVehicle[] | undefined {
    return driveablesOf(this.w)?.vehicles;
  }

  private link(key: number, kind: DriveVehicleId, carrier: Carrier): void {
    let link = this.links.get(key);
    if (!link) this.links.set(key, link = { id: key, current: null });
    const def = DRIVE_VEHICLES[kind];
    link.reach = Math.hypot(def.halfLength, 2 * def.halfHeight, def.halfWidth) + 0.75;
    carrier.link = link;
    link.current = carrier;
  }

  identify(vehicle: DriveableVehicle, slot: number): number | undefined {
    const carrier = vehicle.stickyCarrier;
    if (!carrier) return undefined;
    if (carrier.link) return carrier.link.id;
    const pool = vehicle.poolSlot?.startsWith('pool.') || vehicle.poolSlot?.startsWith('range.');
    const key = pool ? IDS.indexOf(vehicle.def.id) + 1 : (slot + 1) * SEAT_STRIDE + vehicle.uid;
    if (!this.driven.has(key)) this.link(key, vehicle.def.id, carrier);
    return key;
  }

  private find(key: number): DriveableVehicle | undefined {
    const vehicles = this.vehicles();
    if (!vehicles) return undefined;
    for (const v of vehicles) if (v.alive && !v.isRemoteDriven && v.stickyCarrier.link?.id === key) return v;
    return undefined;
  }

  canDrive(key: number, slot: number, kind: DriveVehicleId, p: number[], peer: THREE.Vector3 | undefined): boolean {
    const driver = this.driven.get(key);
    if (driver !== undefined) {
      if (driver !== slot) return false;
      const previous = this.links.get(key)?.current;
      return !previous || previous.root.position.distanceToSquared(_at.set(p[0]!, p[1]!, p[2]!)) < 250 ** 2;
    }
    const existing = this.find(key);
    _at.set(p[0]!, p[1]!, p[2]!);
    if (existing) return existing.def.id === kind && !existing.occupied && existing.position.distanceToSquared(_at) < 45 ** 2;
    return Math.floor(key / SEAT_STRIDE) === slot + 1 && !!peer && peer.distanceToSquared(_at) < 100 ** 2;
  }

  ride(key: number, slot: number, kind: DriveVehicleId, carrier: Carrier): void {
    this.driven.set(key, slot);
    this.find(key)?.setRemoteHidden(true);
    this.link(key, kind, carrier);
  }

  /** Move the vehicle's identity with a promoted passenger before the old driver's puppet disappears. */
  promote(key: number, slot: number, vehicle?: DriveableVehicle): void {
    this.driven.set(key, slot);
    if (vehicle) {
      const old = this.find(key);
      if (old && old !== vehicle) old.dispose();
      this.link(key, vehicle.def.id, vehicle.stickyCarrier);
    }
  }

  /** The last occupied pose supplies the starting state. Only the host steps physics after this. */
  park(key: number, kind: DriveVehicleId, pool: string | null, p: number[], v: Vec, dead: boolean): void {
    this.driven.delete(key);
    const existing = this.find(key);
    if (dead) {
      existing?.dispose();
      this.replicas.delete(key);
      const link = this.links.get(key);
      if (link) link.current = null;
      this.links.delete(key);
      return;
    }

    const vehicle = existing ?? driveablesOf(this.w)?.spawn(kind, _at.set(p[0]!, p[1]!, p[2]!), p[3]!, { poolSlot: pool, captured: capturedKind(kind, p[12]!) });
    if (!vehicle) return;
    this.link(key, kind, vehicle.stickyCarrier);
    vehicle.setRemoteHidden(false);
    vehicle.coopParkedReplica = !this.w.hosting;
    vehicle.applyParkedPose(p, 0);
    vehicle.velocity.set(v[0], v[1], v[2]);
    vehicle.phys.speed = Math.hypot(v[0], v[2]);
    if (!this.w.hosting) this.replicas.set(key, { vehicle, pose: p.slice(), target: p, stamp: -1, missingSince: -1 });
    else this.next = 0;
  }

  localExit(vehicle: DriveableVehicle, pose: number[]): void {
    if (!this.w.hosting) {
      vehicle.coopParkedReplica = true;
      const key = vehicle.stickyCarrier.link?.id;
      if (key && vehicle.alive) this.replicas.set(key, { vehicle, pose: pose.slice(), target: pose, stamp: -1, missingSince: -1 });
    }
    this.next = 0;
  }

  /** A guest placed an empty hull before anyone drove it. Start its simulation on the host. */
  stage(key: number, slot: number, kind: DriveVehicleId, pool: string | null, pose: number[], peer: THREE.Vector3 | undefined): void {
    if (Math.floor(key / SEAT_STRIDE) !== slot + 1 || this.driven.has(key) || this.find(key)) return;
    const def = DRIVE_VEHICLES[kind];
    if (pool && (def.category !== 'jet' || pool !== `carrier.catapult.${slot}`)) return;
    _at.set(pose[0]!, pose[1]!, pose[2]!);
    if (!peer || peer.distanceToSquared(_at) > 100 ** 2) return;
    _probe.copy(_at).y += 2;
    if (!this.w.ctx.physics.raycast(_probe, DOWN, 5, CG.World)) return;

    let count = 0;
    let replaced: DriveableVehicle | undefined;
    const clearRadius = def.category === 'jet' ? 22 : 12;
    const manager = driveablesOf(this.w);
    if (!manager) return;
    for (const v of manager.vehicles) {
      const oldKey = v.stickyCarrier.link?.id;
      if (!v.alive || oldKey === undefined || Math.floor(oldKey / SEAT_STRIDE) !== slot + 1) continue;
      if (!replaced && !v.occupied && !this.driven.has(oldKey) && v.poolSlot === pool
        && (pool || v.position.distanceToSquared(_at) < clearRadius ** 2)) {
        replaced = v;
      } else count++;
    }
    if (count >= MAX_STAGED_PER_SEAT) return;
    replaced?.dispose();
    const vehicle = manager.spawn(kind, _at, pose[3]!, { poolSlot: pool });
    this.link(key, kind, vehicle.stickyCarrier);
    this.next = 0;
  }

  update(dt: number): void {
    const vehicles = this.vehicles();
    const slot = this.w.session.lobby.me?.slot;
    if (!vehicles || slot === undefined) return;
    const now = this.w.ctx.time.realElapsed;
    let moving = false;
    for (const v of vehicles) {
      if (!v.alive || v.isRemoteDriven || v.remoteHidden) continue;
      const key = this.identify(v, slot);
      if (v.occupied) continue;
      if (v.velocity.lengthSq() > 0.001) moving = true;
      if (!this.w.hosting && this.w.ready && !v.coopParkedReplica && key !== undefined
        && Math.floor(key / SEAT_STRIDE) === slot + 1 && now >= (this.stageAgain.get(v) ?? 0)) {
        this.stageAgain.set(v, now + STAGE_RETRY);
        this.w.send({ t: 'drvstage', id: v.def.id, v: key, p: v.wirePose([]), ...(v.poolSlot ? { pool: v.poolSlot } : {}) });
      }
    }
    for (const [key, link] of this.links) {
      if (link.current && !link.current.root.parent && !this.driven.has(key)) {
        link.current = null;
        this.links.delete(key);
      }
    }
    if (this.w.hosting) {
      this.next -= dt;
      if (this.w.ready && this.next <= 0) {
        this.next = moving ? SEND_MOVING : SEND_IDLE;
        this.send();
      } else if (moving && this.next > SEND_MOVING) {
        this.next = SEND_MOVING;
      }
      return;
    }
    for (const [key, r] of this.replicas) {
      if (r.vehicle.occupied || this.driven.has(key)) continue;
      if (!r.vehicle.alive) {
        this.replicas.delete(key);
        continue;
      }
      smoothParkedPose(r.pose, r.target, dt);
      r.vehicle.applyParkedPose(r.pose, dt);
      // Empty or changed lists retire old chassis, but a stalled connection keeps its last-known view.
      if (r.missingSince >= 0 && now - r.missingSince > 1) {
        r.vehicle.dispose();
        this.replicas.delete(key);
      }
    }
  }

  send(to?: string): void {
    const vehicles = this.vehicles();
    if (!vehicles) return;
    const rows = this.rows;
    rows.length = 0;
    for (const v of vehicles) {
      const key = v.stickyCarrier.link?.id;
      if (key && v.alive && !v.occupied && !v.remoteHidden && !this.driven.has(key)) {
        let row = this.hullRows.get(v);
        if (!row) this.hullRows.set(v, row = [key, v.def.id, [], v.poolSlot]);
        row[0] = key;
        v.wirePose(row[2]);
        rows.push(row);
      }
    }
    if (rows.length) this.sentEmpty = 0;
    else if (!to && this.sentEmpty++ >= 3) return;
    sendList(this.w, SIDE.driveables, this.w.ctx.time.realElapsed * 1000, rows, to);
  }

  private receive(value: unknown): void {
    const list = this.parts.take(value);
    const vehicles = this.vehicles();
    if (!list || !vehicles) return;
    const now = this.w.ctx.time.realElapsed;
    const slot = this.w.session.lobby.me?.slot;
    if (slot === undefined) return;
    for (const v of vehicles) if (!v.isRemoteDriven && !v.remoteHidden) this.identify(v, slot);
    for (const row of list.list) {
      if (!Array.isArray(row) || row.length !== 4) continue;
      const [key, kind, p, pool] = row as ParkedRow;
      if (!validHullKey(key) || !isDriveId(kind) || !validHullPose(p) || this.driven.has(key)
        || (pool !== null && (typeof pool !== 'string' || pool.length > 48))) continue;
      let r = this.replicas.get(key);
      if (!r || !r.vehicle.alive) {
        const v = this.find(key) ?? driveablesOf(this.w)?.spawn(kind, _at.set(p[0]!, p[1]!, p[2]!), p[3]!, { poolSlot: pool, captured: capturedKind(kind, p[12]!) });
        if (!v || v.def.id !== kind || v.occupied || v.remoteHidden) continue;
        this.link(key, kind, v.stickyCarrier);
        v.coopParkedReplica = true;
        v.applyParkedPose(p, 0);
        r = { vehicle: v, pose: p.slice(), target: p, stamp: list.at, missingSince: -1 };
        this.replicas.set(key, r);
      }
      r.target = p;
      r.stamp = list.at;
      r.missingSince = -1;
    }
    for (const r of this.replicas.values()) {
      if (r.stamp !== list.at && r.missingSince < 0 && !r.vehicle.occupied && !r.vehicle.remoteHidden) r.missingSince = now;
    }
  }

  private readonly push = (at: THREE.Vector3, radius: number, strength: number): void => {
    const vehicles = this.vehicles();
    if (!vehicles) return;
    for (const v of vehicles) {
      if (!v.alive || v.occupied || v.remoteHidden) continue;
      _impulse.subVectors(v.position, at);
      const d = _impulse.length();
      if (d >= radius) continue;
      _impulse.y = 0;
      if (_impulse.lengthSq() < 1e-4) _impulse.set(Math.sin(v.yaw), 0, Math.cos(v.yaw));
      const kick = Math.min(15, strength * 0.08 / Math.sqrt(v.def.mass)) * (1 - d / radius);
      v.velocity.addScaledVector(_impulse.normalize(), kick);
    }
  };

  dispose(): void {
    this.w.ctx.physics?.radialListeners?.delete(this.push);
    this.reset();
  }

  reset(): void {
    for (const link of this.links.values()) link.current = null;
    this.links.clear();
    this.driven.clear();
    this.replicas.clear();
    this.parts = new ListParts();
    this.next = 0;
    this.sentEmpty = 0;
  }
}

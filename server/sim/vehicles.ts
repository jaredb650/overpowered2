/**
 * Vehicles and Distraint Frames on the combined-arms maps (docs/proposals/pvp.md section 7.4).
 *
 * One vehicle a pad of `layout.vehiclePads`, plus the Frames that streaks drop. The server moves them: the driver's keys
 * and aim are the only thing a client sends, so a vehicle is where the server says it is for everybody.
 *
 *   pads        A team's pad serves that team. A pad linked to a control point (`requiredPointId`, `controlPoint`) serves
 *               whoever holds the point, and nobody while it is neutral: the Motor Pool's tanks, the Airfield's jets, the
 *               Mech Bay's Frames. In a mode that does not rule the points the link is waived.
 *   crews       Driver, gunners, passengers. Only one team in a vehicle at a time: an enemy cannot take an open seat.
 *   stealing    An empty vehicle that has left its pad is anybody's. An occupied one is hijacked by holding [E] beside it
 *               (1.2 s; at once on a quad or a bike), or by hitting it with the Gaff's harpoon: the crew is thrown out.
 *   armor       A hit to the front, side or rear is multiplied by the vehicle's own armor numbers.
 *   destruction Blows up (the crew dies with it, the kill is the attacker's), then is back on its pad after the pad's time.
 *   weapons     A seat's guns fire while its occupant holds fire (primary) or alt (secondary): instant rounds through the
 *               lag-compensated hit check, the rest as projectiles.
 *   AA turrets  `layout.aaTurrets` fire on enemy aircraft in sight. A pilot with a Signal Jammer on is not seen.
 *
 * The flight and driving models are plain kinematics (speed toward a target, a turn rate, the floor under the hull from
 * `physics.groundHeightAt`, a ray ahead for walls). They are for deciding where a vehicle is, not for how it feels.
 *
 * Bandwidth: a vehicle is 33 bytes in a snapshot. Past 8 vehicles a client is sent the ones that matter to it: its own,
 * then the occupied, moving or burning ones nearest to it, and the parked ones one a snapshot, each in its turn.
 */
import { Vector3 } from 'three';
import { FrameLaunch } from '../../src/frame/launch';
import { PvpFrameCombat } from '../../src/pvp/frameCombat';
import { armsOf, type FrameLoadout } from '../../src/frame/loadout';
import { PVP_BUTTON, type PvpVehicleEventKind } from '../../src/net/pvpWire';
import {
  PVP_FRAME, PVP_FRAME_ARM_CLASS, PVP_INSTAKILL_DAMAGE, PVP_WEAPON_STATS, pvpVehicleWeapon, pvpVehicleWeaponId, type PvpWeaponStats,
} from '../../src/pvp/balance';
import {
  PVP_VEHICLE_FLAG, type PvpDamageSourceId, type PvpMapLayout, type PvpTeam, type PvpVehicleSnapshot, type TurretPadDef, type VehiclePadDef,
} from '../../src/pvp/types';
import { DRIVE_VEHICLES } from '../../src/vehicles/drive/data';
import type { DriveVehicleDef, DriveVehicleId, VehicleCategory, VehicleSeatSpec, VehicleWeaponKind, VehicleWeaponSpec } from '../../src/vehicles/drive/types';
import type { HeadlessPhysics } from '../../src/world/kit/nullKit';
import { aimDir, type Vec3 } from './lagcomp';
import { projectileSpec, type BlastSpec, type ProjectileKind, type ProjectileSpec } from './projectiles';

export type VehicleKindId = DriveVehicleId | 'frame';

/** The most vehicles a server holds: a vehicle's id is 0..127 on the wire. */
export const MAX_VEHICLES = 127;
/** Frames from streaks that may stand at once. */
export const MAX_DROPPED_FRAMES = 12;
/** Past this many vehicles a snapshot carries a chosen few, not all. */
export const SNAPSHOT_VEHICLE_CAP = 8;
/** Metres from a hull's side a player may board from. */
export const BOARD_REACH_M = 3.5;
/** Seconds an abandoned vehicle stands empty away from its pad before the pad takes it back. */
export const ABANDON_SEC = 45;
/** Vehicles a player boards or hijacks with no hold. */
const OPEN_VEHICLES: readonly VehicleKindId[] = ['quad', 'moto'];
/** What a walking Frame is, to the code that moves vehicles. */
const FRAME_BODY = { halfWidth: 1.7, halfHeight: 2.6, halfLength: 1.7, maxSpeed: 9, turnRate: 2.4 } as const;
const AA_RANGE_M = 220;
/** Damage a second an AA turret does to an aircraft in its sights, by its kind. */
const AA_DPS: Readonly<Record<string, number>> = { flak: 90, sam: 60, ciws: 160 };
const GRAVITY = 22;

/** What the vehicles read and write of a player. The server's player record fits. */
export interface VehicleActor {
  readonly slot: number;
  team: PvpTeam;
  readonly alive: boolean;
  pos: number[];
  vel: number[];
  readonly yaw: number;
  readonly pitch: number;
  readonly buttons: number;
  readonly moveX: number;
  readonly moveZ: number;
  vehicleSlot: number;
  vehicleSeat: number;
  readonly spawnShieldUntilMs: number;
  readonly loadout: { frameLoadout: FrameLoadout };
}

export interface VehicleEvent {
  event: PvpVehicleEventKind;
  vehicle: number;
  kind: VehicleKindId;
  team: PvpTeam;
  slot: number;
  seat: number;
  pos: Vec3;
  timerMs: number;
}

export interface VehicleHit { attacker: number; source: PvpDamageSourceId; point: Vec3; dir: Vec3; armorPiercing: boolean }

export interface VehicleHost {
  readonly timeMs: number;
  readonly physics: HeadlessPhysics | null;
  readonly layout: PvpMapLayout;
  readonly bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number };
  /** Free-for-all: no teams, so nobody shares a vehicle. */
  readonly ffa: boolean;
  actors(): Iterable<VehicleActor>;
  actor(slot: number): VehicleActor | null;
  /** Who holds a control point. Null: the mode does not rule the points, and nothing is locked behind one. */
  pointOwner(id: string): PvpTeam | null;
  event(e: VehicleEvent): void;
  damagePlayer(slot: number, amount: number, hit: VehicleHit): void;
  explode(center: readonly number[], blast: BlastSpec): void;
  /** One instant round from a vehicle's gun: the server runs its lag-compensated hit check and pays the damage. */
  fireHitscan(vehicle: number, shooterSlot: number, origin: Vec3, dir: Vec3, range: number, stats: PvpWeaponStats, source: PvpDamageSourceId): void;
  spawnProjectile(
    spec: ProjectileSpec, origin: Vec3, dir: Vec3, ownerSlot: number, ownerTeam: PvpTeam,
    opts: { ownerVehicle: number; inherit?: readonly number[]; homing?: boolean },
  ): void;
  /** Streak score and the scoreboard, for whoever destroyed it. */
  score(slot: number, kind: 'vehicleKill' | 'mechKill'): void;
  /** A live Signal Jammer on this player: AA does not see what they fly. */
  jammerOn(slot: number): boolean;
}

export interface ServerVehicle {
  id: number;
  /** Its pad in `layout.vehiclePads`, or -1 for a Frame a streak dropped. */
  padIndex: number;
  kind: VehicleKindId;
  category: VehicleCategory | 'frame';
  /** Who it belongs to now: the crew's team, or the last crew's. 0: on its pad, never taken. */
  team: PvpTeam;
  hp: number;
  maxHp: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  /** Metres a second along the hull, backwards negative. */
  speed: number;
  turretYaw: number;
  turretPitch: number;
  /** The slot in each seat, or -1. Seat 0 drives. */
  seats: number[];
  destroyed: boolean;
  /** The server time it is back on its pad, while destroyed. */
  respawnAtMs: number;
  /** Off the ground, flying. */
  airborne: boolean;
  /** An aircraft still hanging where its airborne pad put it, waiting for a pilot. */
  parkedAir: boolean;
  firing: boolean;
  boosting: boolean;
  /** Upward speed while it falls or climbs. */
  vy: number;
  lastActiveMs: number;
  lastDamagedMs: number;
  emptySinceMs: number;
  halfWidth: number;
  halfHeight: number;
  halfLength: number;
  /** Seconds until each seat's primary and secondary may fire again. */
  cooldown: [number, number][];
  /** A Frame's parts: the claiming player's own. */
  frameLoadout: FrameLoadout | null;
  duel: PvpFrameCombat | null;
  /** Who is prying the driver out, and since when. */
  hijack: { slot: number; startMs: number } | null;
  /** Server time each player was last run over by it, so one pass is one hit. */
  ramAt: Map<number, number>;
  snap: PvpVehicleSnapshot;
}

interface Turret { def: TurretPadDef & { kind?: string; requiredPointId?: string }; target: number }

const PROJECTILE_OF: Readonly<Partial<Record<VehicleWeaponKind, ProjectileKind>>> = {
  cannon: 'cannon', agl: 'mgl', rocket: 'rocket', atgm: 'atgm', mortar: 'mortar', plasma: 'plasma', bomb: 'bomb',
};

const wrap = (a: number): number => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const toward = (v: number, target: number, step: number): number => (Math.abs(target - v) <= step ? target : v + Math.sign(target - v) * step);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const isAir = (c: ServerVehicle['category']): boolean => c === 'helicopter' || c === 'jet';

export class VehicleSystem {
  readonly vehicles: ServerVehicle[] = [];
  readonly pads: readonly (VehiclePadDef & { requiredPointId?: string; airborne?: boolean })[];
  private readonly turrets: Turret[];
  /** Turns over as snapshots are built, so each parked vehicle gets its turn. */
  private idleTurn = 0;
  private readonly launch = new FrameLaunch();
  private readonly feet = new Vector3();
  private readonly inherited = new Vector3();
  private readonly picked: ServerVehicle[] = [];
  private readonly activeList: { v: ServerVehicle; d: number }[] = [];
  private readonly idleList: ServerVehicle[] = [];

  constructor(private readonly host: VehicleHost) {
    this.pads = host.layout.vehiclesEnabled ? host.layout.vehiclePads ?? [] : [];
    this.turrets = (host.layout.vehiclesEnabled ? host.layout.aaTurrets ?? [] : []).map(def => ({ def, target: -1 }));
    this.reset();
  }

  /** A new match: every vehicle back on its pad, whole and empty. Frames that streaks dropped are gone. */
  reset(): void {
    for (const v of this.vehicles) for (const slot of v.seats) if (slot >= 0) this.unseat(slot);
    this.vehicles.length = 0;
    this.pads.slice(0, MAX_VEHICLES - MAX_DROPPED_FRAMES).forEach((pad, i) => this.vehicles.push(this.make(i, i, pad.vehicle, pad.pos, pad.yaw)));
  }

  private make(id: number, padIndex: number, kind: VehicleKindId, pos: readonly number[], yaw: number): ServerVehicle {
    const def: DriveVehicleDef | null = kind === 'frame' ? null : DRIVE_VEHICLES[kind];
    const pad = padIndex >= 0 ? this.pads[padIndex] : undefined;
    const seats = def ? def.seats.length : 1;
    const v: ServerVehicle = {
      id, padIndex, kind, category: def ? def.category : 'frame', team: 0, hp: def ? def.maxHealth : PVP_FRAME.hp, maxHp: def ? def.maxHealth : PVP_FRAME.hp,
      pos: [pos[0]!, pos[1]!, pos[2]!], vel: [0, 0, 0], yaw, pitch: 0, speed: 0, turretYaw: 0, turretPitch: 0,
      seats: new Array<number>(seats).fill(-1), destroyed: false, respawnAtMs: 0, airborne: pad?.airborne === true, parkedAir: pad?.airborne === true,
      firing: false, boosting: false, vy: 0, lastActiveMs: -1e9, lastDamagedMs: -1e9, emptySinceMs: this.host.timeMs,
      halfWidth: def ? def.halfWidth : FRAME_BODY.halfWidth, halfHeight: def ? def.halfHeight : FRAME_BODY.halfHeight,
      halfLength: def ? def.halfLength : FRAME_BODY.halfLength, cooldown: Array.from({ length: seats }, () => [0, 0] as [number, number]),
      frameLoadout: null, duel: kind === 'frame' ? new PvpFrameCombat() : null, hijack: null, ramAt: new Map(),
      snap: { id, kind, team: 0, flags: 0, hp: 0, pos: [0, 0, 0], vel: [0, 0, 0], quat: [0, 0, 0, 1], turretYaw: 0, turretPitch: 0 },
    };
    return v;
  }

  get(id: number): ServerVehicle | null {
    return this.vehicles.find(v => v.id === id) ?? null;
  }

  def(v: ServerVehicle): DriveVehicleDef | null {
    return v.kind === 'frame' ? null : DRIVE_VEHICLES[v.kind];
  }

  occupied(v: ServerVehicle): boolean {
    return v.seats.some(s => s >= 0);
  }

  // ---- pads: who a vehicle is for ----

  /** The team a pad serves now: 1 or 2, 'any', or 'none' while the point it hangs on is not held. */
  padTeam(padIndex: number): PvpTeam | 'any' | 'none' {
    const pad = this.pads[padIndex];
    if (!pad) return 'any';
    const link = pad.requiredPointId ?? pad.controlPoint;
    const owner = link ? this.host.pointOwner(link) : null;
    if (pad.team !== 0) return link && owner !== null && owner !== pad.team ? 'none' : pad.team;
    if (!link || owner === null) return 'any';
    return owner === 0 ? 'none' : owner;
  }

  /** May this player get into this vehicle? The reason they may not, or null. */
  whyNot(actor: VehicleActor, v: ServerVehicle): string | null {
    if (v.destroyed) return 'destroyed';
    if (!actor.alive) return 'dead';
    if (actor.vehicleSlot >= 0) return 'already aboard';
    const crew = v.seats.filter(s => s >= 0);
    if (crew.length > 0) {
      if (this.host.ffa || actor.team === 0) return 'occupied';
      const mate = this.host.actor(crew[0]!);
      if (!mate || mate.team !== actor.team) return 'enemy crew';
      if (crew.length >= v.seats.length) return 'full';
    } else if (v.team === 0 && v.padIndex >= 0) {
      // Never taken: the pad says whose it is. Once it has been driven off, an empty one is anybody's.
      const serves = this.padTeam(v.padIndex);
      if (serves === 'none') return 'locked: its facility is not held';
      if (serves !== 'any' && !this.host.ffa && actor.team !== serves) return 'the other team\'s pad';
    }
    if (!this.inReach(actor, v)) return 'too far';
    return null;
  }

  private inReach(actor: VehicleActor, v: ServerVehicle, extra = 0): boolean {
    const reach = Math.max(v.halfLength, v.halfWidth) + BOARD_REACH_M + extra;
    if (Math.hypot(actor.pos[0]! - v.pos[0], actor.pos[2]! - v.pos[2]) <= reach && Math.abs(actor.pos[1]! - v.pos[1]) <= v.halfHeight * 2 + 3) return true;
    if (!v.parkedAir) return false;
    // An aircraft waiting in the air is boarded from the team's own base: the pilot is put aboard.
    const base = actor.team === 2 ? this.host.layout.spawnsB : this.host.layout.spawnsA;
    return base.some(s => Math.hypot(s.pos[0] - actor.pos[0]!, s.pos[2] - actor.pos[2]!) <= 60);
  }

  // ---- getting in and out ----

  private emit(event: PvpVehicleEventKind, v: ServerVehicle, slot = 255, seat = 0, timerMs = 0): void {
    this.host.event({ event, vehicle: v.id, kind: v.kind, team: v.team, slot, seat, pos: [v.pos[0], v.pos[1], v.pos[2]], timerMs });
  }

  /** Boards a vehicle: the seat asked for if it is free, else the first that is. Returns the seat, or -1. */
  enter(slot: number, vehicleId: number, seat = 0): number {
    const actor = this.host.actor(slot), v = this.get(vehicleId);
    if (!actor || !v || this.whyNot(actor, v) !== null) return -1;
    let at = seat >= 0 && seat < v.seats.length && v.seats[seat] === -1 ? seat : v.seats.indexOf(-1);
    if (at < 0) return -1;
    // Nobody rides as a gunner in a vehicle nobody is driving, unless they asked for that seat.
    if (v.seats[0] === -1 && seat !== at) at = 0;
    this.seat(actor, v, at);
    this.emit('enter', v, slot, at);
    return at;
  }

  private seat(actor: VehicleActor, v: ServerVehicle, seat: number): void {
    v.seats[seat] = actor.slot;
    actor.vehicleSlot = v.id;
    actor.vehicleSeat = seat;
    v.team = actor.team;
    v.parkedAir = false;
    v.lastActiveMs = this.host.timeMs;
    if (v.kind === 'frame' && !v.frameLoadout) v.frameLoadout = actor.loadout.frameLoadout;
    if (seat === 0 && v.category === 'jet' && v.airborne && v.speed < 1) v.speed = (this.def(v)?.maxSpeed ?? 60) * 0.7;
  }

  private unseat(slot: number): void {
    const actor = this.host.actor(slot);
    if (!actor) return;
    actor.vehicleSlot = -1;
    actor.vehicleSeat = 0;
  }

  /** Launches from a Frame or steps out beside the hull. */
  exit(slot: number): boolean {
    const actor = this.host.actor(slot);
    if (!actor || actor.vehicleSlot < 0) return false;
    const v = this.get(actor.vehicleSlot);
    this.unseat(slot);
    if (!v) return true;
    const seat = v.seats.indexOf(slot);
    if (seat >= 0) v.seats[seat] = -1;
    const physics = this.host.physics;
    if (v.kind === 'frame' && physics) {
      const yaw = v.yaw + v.turretYaw;
      this.feet.fromArray(v.pos);
      if (!this.launch.plan({ physics }, this.feet, yaw, v.airborne ? this.inherited.fromArray(v.vel) : undefined)) {
        if (!this.launch.findExitSpot({ physics }, this.feet, yaw, !v.airborne, this.launch.start)) this.launch.start.copy(this.feet);
        this.launch.velocity.setScalar(0);
      }
      this.launch.start.toArray(actor.pos);
      this.launch.velocity.toArray(actor.vel);
    } else this.putBeside(actor, v, seat % 2 === 0 ? 1 : -1);
    if (!this.occupied(v)) v.emptySinceMs = this.host.timeMs;
    this.emit('exit', v, slot, Math.max(0, seat));
    return true;
  }

  private putBeside(actor: VehicleActor, v: ServerVehicle, side: number): void {
    // Out of the door on the left (or the right for the other seats), on whatever floor is there.
    const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
    const off = (v.halfWidth + 1.1) * -side;
    const x = v.pos[0] + rx * off, z = v.pos[2] + rz * off;
    const ground = this.host.physics?.groundHeightAt(x, z, v.pos[1] + 2.5, 80) ?? v.pos[1];
    actor.pos[0] = x;
    actor.pos[1] = v.airborne ? v.pos[1] : ground;
    actor.pos[2] = z;
    actor.vel[0] = v.vel[0]; actor.vel[1] = 0; actor.vel[2] = v.vel[2];
  }

  /** Moves to another seat of the vehicle they are in, if it is free. */
  changeSeat(slot: number, seat: number): boolean {
    const actor = this.host.actor(slot);
    const v = actor && actor.vehicleSlot >= 0 ? this.get(actor.vehicleSlot) : null;
    if (!actor || !v || seat < 0 || seat >= v.seats.length || v.seats[seat] !== -1) return false;
    const from = v.seats.indexOf(slot);
    if (from >= 0) v.seats[from] = -1;
    v.seats[seat] = slot;
    actor.vehicleSeat = seat;
    this.emit('seat', v, slot, seat);
    return true;
  }

  /** A player died or left: their seat is empty. */
  vacate(slot: number): void {
    for (const v of this.vehicles) {
      const seat = v.seats.indexOf(slot);
      if (seat < 0) continue;
      v.seats[seat] = -1;
      if (!this.occupied(v)) v.emptySinceMs = this.host.timeMs;
      if (v.hijack?.slot === slot) v.hijack = null;
    }
    this.unseat(slot);
  }

  /**
   * Asks to pull an enemy crew out. At once on an open vehicle; on anything armored it starts a hold that `step` finishes
   * after `PVP_FRAME.hijackHoldSec`, if the player stays beside the hull holding [E]. Returns 'done', 'started' or 'no'.
   */
  requestHijack(slot: number, vehicleId: number): 'done' | 'started' | 'no' {
    const actor = this.host.actor(slot), v = this.get(vehicleId);
    if (!actor || !v || v.destroyed || !actor.alive || actor.vehicleSlot >= 0) return 'no';
    const driver = v.seats.find(s => s >= 0);
    if (driver === undefined) return this.enter(slot, vehicleId, 0) >= 0 ? 'done' : 'no';
    const crew = this.host.actor(driver);
    if (crew && !this.host.ffa && crew.team === actor.team && actor.team !== 0) return 'no';
    if (!this.inReach(actor, v) || v.parkedAir || (v.airborne && isAir(v.category))) return 'no';
    if (OPEN_VEHICLES.includes(v.kind)) { this.hijack(actor, v); return 'done'; }
    if (v.hijack?.slot !== slot) v.hijack = { slot, startMs: this.host.timeMs };
    return 'started';
  }

  /** The Gaff's harpoon struck a vehicle: its shooter is hauled aboard and the crew thrown out. */
  gaffed(shooterSlot: number, vehicleId: number): boolean {
    const actor = this.host.actor(shooterSlot), v = this.get(vehicleId);
    if (!actor || !v || v.destroyed || !actor.alive || actor.vehicleSlot >= 0) return false;
    const driver = v.seats.find(s => s >= 0);
    if (driver !== undefined) {
      const crew = this.host.actor(driver);
      if (crew && !this.host.ffa && crew.team === actor.team && actor.team !== 0) return false;
    }
    if (Math.hypot(actor.pos[0]! - v.pos[0], actor.pos[1]! - v.pos[1], actor.pos[2]! - v.pos[2]) > 60) return false;
    this.hijack(actor, v);
    return true;
  }

  private hijack(actor: VehicleActor, v: ServerVehicle): void {
    v.seats.forEach((s, seat) => {
      if (s < 0) return;
      const crew = this.host.actor(s);
      v.seats[seat] = -1;
      if (crew) { this.unseat(s); this.putBeside(crew, v, seat % 2 === 0 ? -1 : 1); }
    });
    v.hijack = null;
    this.seat(actor, v, 0);
    this.emit('hijack', v, actor.slot, 0);
  }

  // ---- damage ----

  /** Is this player's team the one the vehicle belongs to (its crew's, or its pad's while it has none)? */
  private friendly(v: ServerVehicle, attacker: VehicleActor | null): boolean {
    if (!attacker || this.host.ffa || attacker.team === 0) return false;
    const owner = v.team !== 0 ? v.team : v.padIndex >= 0 ? this.pads[v.padIndex]!.team : 0;
    return owner !== 0 && owner === attacker.team;
  }

  /**
   * A hit on a hull. `hit.dir` is the way the round was travelling: a round coming at the nose meets the front armor, one
   * from behind the rear. A team's own vehicles take nothing from that team. Returns true if this destroyed it.
   */
  damage(id: number, amount: number, hit: VehicleHit): boolean {
    const v = this.get(id);
    if (!v || v.destroyed || !(amount > 0)) return false;
    const attacker = this.host.actor(hit.attacker);
    if (this.friendly(v, attacker)) return false;
    let mult = 1;
    const def = this.def(v);
    const len = Math.hypot(hit.dir[0], hit.dir[2]);
    if (def && len > 1e-3) {
      const facing = (-hit.dir[0] * -Math.sin(v.yaw) + -hit.dir[2] * -Math.cos(v.yaw)) / len;
      mult = facing > 0.5 ? def.armor.front : facing < -0.5 ? def.armor.rear : def.armor.side;
    }
    if (v.duel) {
      amount = v.duel.damage(amount, hit.source, v.yaw, hit.dir[0], hit.dir[2]);
      v.boosting = v.duel.boosting;
    }
    v.hp -= amount * mult;
    v.lastDamagedMs = this.host.timeMs;
    if (v.hp > 0) return false;
    this.destroy(v, hit.attacker, hit.source);
    return true;
  }

  /** Blows a vehicle up: its crew dies with it, whoever stands by is hurt, and its pad starts counting. */
  destroy(v: ServerVehicle, attackerSlot: number, source: PvpDamageSourceId): void {
    if (v.destroyed) return;
    const host = this.host;
    const attacker = host.actor(attackerSlot);
    // Worth points only if it was somebody's, and not the attacker's own side's.
    const hadEnemyOwner = v.team !== 0 && (!attacker || host.ffa || v.team !== attacker.team);
    v.destroyed = true;
    v.hp = 0;
    v.speed = 0;
    v.vel[0] = v.vel[1] = v.vel[2] = 0;
    v.hijack = null;
    const at: Vec3 = [v.pos[0], v.pos[1] + 1, v.pos[2]];
    const crew = v.seats.filter(s => s >= 0);
    v.seats.fill(-1);
    for (const slot of crew) {
      this.unseat(slot);
      host.damagePlayer(slot, PVP_INSTAKILL_DAMAGE, { attacker: attackerSlot, source, point: at, dir: [0, 1, 0], armorPiercing: true });
    }
    host.explode(at, {
      radius: 5 + v.halfLength, damage: 200, source, ownerSlot: attackerSlot, ownerTeam: attacker?.team ?? 0, vehicleMult: 0.5, skipVehicle: v.id,
    });
    if (attacker && hadEnemyOwner) host.score(attackerSlot, v.kind === 'frame' ? 'mechKill' : 'vehicleKill');
    this.emit('destroy', v, attackerSlot);
    const pad = this.pads[v.padIndex];
    // A dropped Frame has no pad to come back to: its wreck is cleared after a few seconds.
    v.respawnAtMs = host.timeMs + (pad ? pad.respawnSec : 8) * 1000;
    if (pad) this.emit('respawn_timer', v, 255, 0, pad.respawnSec * 1000);
  }

  private backOnPad(v: ServerVehicle): void {
    const pad = this.pads[v.padIndex]!;
    const fresh = this.make(v.id, v.padIndex, pad.vehicle, pad.pos, pad.yaw);
    Object.assign(v, fresh, { snap: v.snap });
    this.emit('spawn', v);
  }

  /** Lands a Distraint Frame a streak called. Returns its id, or -1 with no room for one more. */
  spawnFrame(pos: readonly number[], yaw: number, team: PvpTeam, _ownerSlot: number, loadout: FrameLoadout): number {
    const dropped = this.vehicles.filter(v => v.padIndex < 0).length;
    if (dropped >= MAX_DROPPED_FRAMES) return -1;
    let id = -1;
    for (let i = this.pads.length; i < MAX_VEHICLES; i++) if (!this.vehicles.some(v => v.id === i)) { id = i; break; }
    if (id < 0) return -1;
    const v = this.make(id, -1, 'frame', pos, yaw);
    v.team = team;
    v.frameLoadout = loadout;
    this.vehicles.push(v);
    this.emit('spawn', v);
    return id;
  }

  /** A team's free aircraft still waiting in the air, for a mode that spawns pilots straight into one. */
  freeAircraft(team: PvpTeam): ServerVehicle | null {
    return this.vehicles.find(v => v.parkedAir && !v.destroyed && !this.occupied(v) && (this.host.ffa || this.padTeam(v.padIndex) === team || this.padTeam(v.padIndex) === 'any')) ?? null;
  }

  /** Puts a player straight into the pilot's seat of a waiting aircraft. */
  spawnInto(slot: number, v: ServerVehicle): boolean {
    const actor = this.host.actor(slot);
    if (!actor || v.destroyed || v.seats[0] !== -1) return false;
    this.seat(actor, v, 0);
    this.emit('enter', v, slot, 0);
    return true;
  }

  // ---- every tick ----

  step(dtMs: number): void {
    const host = this.host;
    const dt = dtMs / 1000;
    const now = host.timeMs;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i]!;
      if (v.destroyed) {
        if (now < v.respawnAtMs) continue;
        if (v.padIndex >= 0) this.backOnPad(v); else this.vehicles.splice(i, 1);
        continue;
      }
      const driver = v.seats[0]! >= 0 ? host.actor(v.seats[0]!) : null;
      if (v.hijack) this.stepHijack(v);
      if (!v.parkedAir) this.move(v, driver, dt);
      if (v.destroyed) continue;
      this.carry(v);
      this.fire(v, dt);
      if (driver && Math.abs(v.speed) > 0.5) this.ram(v, driver);
      if (this.occupied(v) || Math.abs(v.speed) > 0.5) v.lastActiveMs = now;
      // Left empty away from its pad: the pad takes it back, so the next crew finds one there.
      const pad = this.pads[v.padIndex];
      if (pad && !this.occupied(v) && !v.parkedAir && now - v.emptySinceMs > ABANDON_SEC * 1000
        && Math.hypot(v.pos[0] - pad.pos[0], v.pos[2] - pad.pos[2]) > 6) this.backOnPad(v);
    }
    this.stepTurrets(dt);
  }

  private stepHijack(v: ServerVehicle): void {
    const h = v.hijack!;
    const actor = this.host.actor(h.slot);
    const held = actor && actor.alive && actor.vehicleSlot < 0 && (actor.buttons & PVP_BUTTON.use) !== 0 && this.inReach(actor, v, 1);
    if (!held || !this.occupied(v)) { v.hijack = null; return; }
    if (this.host.timeMs - h.startMs >= PVP_FRAME.hijackHoldSec * 1000) this.hijack(actor!, v);
  }

  private groundAt(x: number, z: number, fromY: number): number | null {
    const physics = this.host.physics;
    return physics ? physics.groundHeightAt(x, z, fromY, 400) : 0;
  }

  /** Is there a wall within `reach` metres of the hull's middle, along (dx, dz)? */
  private blocked(v: ServerVehicle, dx: number, dy: number, dz: number, reach: number): boolean {
    const physics = this.host.physics;
    if (!physics) return false;
    return physics.castRay({ x: v.pos[0], y: v.pos[1] + Math.max(0.9, v.halfHeight * 0.8), z: v.pos[2] }, { x: dx, y: dy, z: dz }, reach) !== null;
  }

  private move(v: ServerVehicle, driver: VehicleActor | null, dt: number): void {
    const def = this.def(v);
    const throttle = driver ? clamp(driver.moveZ, -1, 1) : 0;
    const steer = driver ? clamp(driver.moveX, -1, 1) : 0;
    v.boosting = !!driver && (driver.buttons & PVP_BUTTON.dash) !== 0 && throttle > 0;
    const b = this.host.bounds;
    const px = v.pos[0], py = v.pos[1], pz = v.pos[2];

    if (v.category === 'jet' && def) {
      const ground = this.groundAt(px, pz, py + 2) ?? b.y0;
      if (!v.airborne) {
        // On the ground: roll along the nose, and lift off at speed.
        v.speed = toward(v.speed, throttle > 0 ? def.maxSpeed : 0, (throttle > 0 ? def.accel : def.brake) * dt);
        v.yaw = wrap(v.yaw - steer * def.turnRate * 0.4 * Math.min(1, v.speed / 10) * dt);
        if (v.speed > def.maxSpeed * 0.45 && driver) { v.airborne = true; v.pitch = 0.2; }
        const f = aimDir(v.yaw, 0);
        if (v.speed > 0.1 && this.blocked(v, f[0], 0, f[2], v.speed * dt + v.halfLength)) return this.crash(v);
        v.pos[0] += f[0] * v.speed * dt; v.pos[2] += f[2] * v.speed * dt;
        v.pos[1] = this.groundAt(v.pos[0], v.pos[2], py + 2.5) ?? py;
      } else {
        const top = driver ? (v.boosting ? def.boostSpeed : def.maxSpeed) * (0.7 + 0.3 * Math.max(0, throttle)) : def.maxSpeed * 0.6;
        v.speed = toward(v.speed, top, def.accel * dt);
        if (driver) {
          v.yaw = wrap(v.yaw + clamp(wrap(driver.yaw - v.yaw), -def.turnRate * dt, def.turnRate * dt));
          v.pitch = toward(v.pitch, clamp(driver.pitch, -1.2, 1.2), def.turnRate * dt);
        } else v.pitch = Math.max(-1.2, v.pitch - 0.35 * dt);
        const f = aimDir(v.yaw, v.pitch);
        const step = v.speed * dt;
        if (this.blocked(v, f[0], f[1], f[2], step + v.halfLength) || v.pos[1] + f[1] * step < ground + 0.8) return this.crash(v);
        v.pos[0] += f[0] * step; v.pos[1] = Math.min(b.y1 - 4, v.pos[1] + f[1] * step); v.pos[2] += f[2] * step;
        // The edge of the map turns an aircraft back toward the middle.
        if (v.pos[0] < b.x0 + 10 || v.pos[0] > b.x1 - 10 || v.pos[2] < b.z0 + 10 || v.pos[2] > b.z1 - 10) {
          v.pos[0] = clamp(v.pos[0], b.x0 + 10, b.x1 - 10); v.pos[2] = clamp(v.pos[2], b.z0 + 10, b.z1 - 10);
          const home = Math.atan2(-((b.x0 + b.x1) / 2 - v.pos[0]), -((b.z0 + b.z1) / 2 - v.pos[2]));
          v.yaw = wrap(v.yaw + clamp(wrap(home - v.yaw), -2.5 * dt, 2.5 * dt));
        }
      }
      const f = aimDir(v.yaw, v.airborne ? v.pitch : 0);
      v.vel[0] = f[0] * v.speed; v.vel[1] = f[1] * v.speed; v.vel[2] = f[2] * v.speed;
      return;
    }

    if (v.category === 'helicopter' && def) {
      const ground = this.groundAt(px, pz, py + 2) ?? b.y0;
      if (driver) v.yaw = wrap(v.yaw + clamp(wrap(driver.yaw - v.yaw), -def.turnRate * dt, def.turnRate * dt));
      const f = aimDir(v.yaw, 0);
      const rx = -f[2], rz = f[0];
      const top = v.boosting ? def.boostSpeed : def.maxSpeed;
      const wx = (f[0] * throttle + rx * steer * 0.6) * top, wz = (f[2] * throttle + rz * steer * 0.6) * top;
      v.vel[0] = toward(v.vel[0], wx, def.accel * dt); v.vel[2] = toward(v.vel[2], wz, def.accel * dt);
      const climb = driver ? ((driver.buttons & PVP_BUTTON.jump) !== 0 ? def.climbRate : (driver.buttons & PVP_BUTTON.crouch) !== 0 ? -def.climbRate : 0) : -4;
      v.vel[1] = toward(v.vel[1], climb, 18 * dt);
      const hs = Math.hypot(v.vel[0], v.vel[2]);
      if (hs > 0.2 && this.blocked(v, v.vel[0] / hs, 0, v.vel[2] / hs, hs * dt + v.halfLength)) {
        if (hs > 14) this.selfDamage(v, hs * 12);
        v.vel[0] = v.vel[2] = 0;
      }
      v.pos[0] = clamp(px + v.vel[0] * dt, b.x0 + 4, b.x1 - 4);
      v.pos[2] = clamp(pz + v.vel[2] * dt, b.z0 + 4, b.z1 - 4);
      const ceiling = Math.min(b.y1 - 4, ground + (def.maxAltitude > 0 ? def.maxAltitude : 120));
      v.pos[1] = clamp(py + v.vel[1] * dt, ground, Math.max(ground, ceiling));
      if (v.pos[1] <= ground + 0.01 && v.vel[1] < 0) v.vel[1] = 0;
      v.airborne = v.pos[1] > ground + 1.2;
      v.speed = hs;
      return;
    }

    // Everything that stays on the ground: wheels, tracks, bikes, hover skiffs and the Frame.
    let mx: number, mz: number;
    if (v.duel) {
      const turn = FRAME_BODY.turnRate * dt;
      if (driver) v.yaw = wrap(v.yaw + clamp(wrap(driver.yaw - v.yaw), -turn, turn));
      v.duel.step(dt, driver?.yaw ?? v.yaw, steer, throttle, !!driver && !!(driver.buttons & PVP_BUTTON.dash));
      v.boosting = v.duel.boosting;
      mx = v.duel.vx * dt;
      mz = v.duel.vz * dt;
      v.speed = -v.duel.vx * Math.sin(v.yaw) - v.duel.vz * Math.cos(v.yaw);
    } else {
      const body = def!;
      const hurt = v.hp < v.maxHp * 0.3 ? 0.7 : 1;
      const want = throttle >= 0 ? throttle * (v.boosting ? body.boostSpeed : body.maxSpeed) * hurt : throttle * body.maxReverse;
      const slowing = Math.abs(want) < Math.abs(v.speed) || Math.sign(want) !== Math.sign(v.speed);
      v.speed = toward(v.speed, want, (slowing ? body.brake : body.accel) * dt);
      // Tracks and hover pads turn on the spot. Wheels need to roll and steer the other way in reverse.
      const pivot = v.category === 'tracked' || v.category === 'hover';
      const grip = pivot ? 1 : clamp(Math.abs(v.speed) / 6, 0, 1) * (v.speed < 0 ? -1 : 1);
      v.yaw = wrap(v.yaw - steer * body.turnRate * grip * dt);
      const f = aimDir(v.yaw, 0);
      mx = f[0] * v.speed * dt;
      mz = f[2] * v.speed * dt;
    }
    const ml = Math.hypot(mx, mz);
    if (ml > 1e-4) {
      if (this.blocked(v, mx / ml, 0, mz / ml, ml + v.halfLength)) {
        if (!v.duel && Math.abs(v.speed) > 14) this.selfDamage(v, Math.abs(v.speed) * 10);
        v.speed = 0;
        mx = mz = 0;
      }
      const nx = clamp(px + mx, b.x0 + 2, b.x1 - 2), nz = clamp(pz + mz, b.z0 + 2, b.z1 - 2);
      const ground = this.groundAt(nx, nz, py + 2.4);
      // A step up taller than the wheels can take is a wall.
      if (ground !== null && ground - py <= 1.3) { v.pos[0] = nx; v.pos[2] = nz; } else v.speed = 0;
    }
    const floor = (this.groundAt(v.pos[0], v.pos[2], v.pos[1] + 2.4) ?? b.y0) + clamp(def?.hoverHeight ?? 0, 0, 1.2);
    if (v.pos[1] > floor + 0.05) {
      v.vy -= GRAVITY * dt;
      v.pos[1] = Math.max(floor, v.pos[1] + v.vy * dt);
    } else { v.pos[1] = floor; v.vy = 0; }
    v.airborne = v.pos[1] > floor + 0.6;
    v.vel[0] = dt > 0 ? (v.pos[0] - px) / dt : 0; v.vel[1] = v.vy; v.vel[2] = dt > 0 ? (v.pos[2] - pz) / dt : 0;
    if (v.pos[1] < b.y0) this.destroy(v, 255, 'fall');
  }

  private selfDamage(v: ServerVehicle, amount: number): void {
    v.hp -= amount;
    v.lastDamagedMs = this.host.timeMs;
    if (v.hp <= 0) this.destroy(v, 255, 'world');
  }

  /** An aircraft flew into something. */
  private crash(v: ServerVehicle): void {
    this.destroy(v, 255, 'world');
  }

  /** The crew goes where the hull goes. */
  private carry(v: ServerVehicle): void {
    for (const slot of v.seats) {
      if (slot < 0) continue;
      const a = this.host.actor(slot);
      if (!a) continue;
      a.pos[0] = v.pos[0]; a.pos[1] = v.pos[1] + 0.4; a.pos[2] = v.pos[2];
      a.vel[0] = v.vel[0]; a.vel[1] = v.vel[1]; a.vel[2] = v.vel[2];
    }
    const gunner = v.seats.length > 1 && v.seats[1]! >= 0 ? this.host.actor(v.seats[1]!) : v.seats[0]! >= 0 ? this.host.actor(v.seats[0]!) : null;
    if (gunner) { v.turretYaw = wrap(gunner.yaw - v.yaw); v.turretPitch = clamp(gunner.pitch, -Math.PI / 2, Math.PI / 2); }
  }

  /** A point of the hull's own space (x right, y up, z toward the nose) in the world. */
  private local(v: ServerVehicle, x: number, y: number, z: number): Vec3 {
    const f = aimDir(v.yaw, 0);
    return [v.pos[0] + -f[2] * x + f[0] * z, v.pos[1] + y, v.pos[2] + f[0] * x + f[2] * z];
  }

  private fire(v: ServerVehicle, dt: number): void {
    v.firing = false;
    const def = this.def(v);
    for (let seat = 0; seat < v.seats.length; seat++) {
      const cd = v.cooldown[seat]!;
      cd[0] = Math.max(0, cd[0] - dt);
      cd[1] = Math.max(0, cd[1] - dt);
      const slot = v.seats[seat]!;
      const actor = slot >= 0 ? this.host.actor(slot) : null;
      if (!actor || !actor.alive) continue;
      const fire = (actor.buttons & PVP_BUTTON.fire) !== 0, alt = (actor.buttons & PVP_BUTTON.alt) !== 0;
      if ((!fire && !alt) || v.duel?.balance.stagger) continue;
      if (!def) {
        // A Frame: the right arm on fire, the left on alt.
        const arms = armsOf(v.frameLoadout ?? actor.loadout.frameLoadout);
        if (fire && cd[0] <= 0) cd[0] = this.fireFrame(v, actor, PVP_FRAME_ARM_CLASS[arms.right], 1.4);
        if (alt && cd[1] <= 0) cd[1] = this.fireFrame(v, actor, PVP_FRAME_ARM_CLASS[arms.left], -1.4);
        v.firing = true;
        continue;
      }
      const spec = def.seats[seat];
      if (!spec) continue;
      // A seat whose right button is its optic has its second gun on the trigger instead, while R is held.
      const second = spec.secondary && spec.secondary.kind !== 'none' ? spec.secondary : null;
      const swapped = !!second && spec.holdRToggleSecondary === true && (actor.buttons & PVP_BUTTON.reload) !== 0;
      if (fire && swapped) {
        if (cd[1] <= 0) { cd[1] = this.fireSeat(v, actor, spec, second!); v.firing = true; }
      } else if (fire && cd[0] <= 0 && spec.primary.kind !== 'none') { cd[0] = this.fireSeat(v, actor, spec, spec.primary); v.firing = true; }
      if (alt && cd[1] <= 0 && second && !spec.aimZooms) { cd[1] = this.fireSeat(v, actor, spec, second); v.firing = true; }
    }
  }

  /** One round from a seat's gun. Returns the seconds until its next. */
  private fireSeat(v: ServerVehicle, actor: VehicleActor, seat: VehicleSeatSpec, weapon: VehicleWeaponSpec): number {
    const stats = pvpVehicleWeapon(weapon);
    const source = pvpVehicleWeaponId(weapon.kind);
    if (!stats || !source) return 0.2;
    const m = seat.muzzleOffset;
    const origin = this.local(v, m[0], m[1] + 0.2, m[2]);
    // A fixed gun fires along the nose; a turret where its gunner looks, inside what the mount allows.
    const dir = weapon.boresight ? aimDir(v.yaw, v.pitch) : aimDir(actor.yaw, clamp(actor.pitch, Math.min(seat.pitchMin, -0.6), Math.max(seat.pitchMax, 0.6)));
    const kind = PROJECTILE_OF[weapon.kind];
    if (!kind || weapon.speed <= 0) this.host.fireHitscan(v.id, actor.slot, origin, dir, 600, stats, source);
    else {
      const spec = projectileSpec(kind, source, stats, { speed: weapon.speed, gravity: weapon.gravity, homingTurn: weapon.homing ? 2 : 0 });
      this.host.spawnProjectile(spec, origin, dir, actor.slot, actor.team, {
        ownerVehicle: v.id, ...(weapon.kind === 'bomb' ? { inherit: v.vel } : {}), ...(weapon.homing ? { homing: true } : {}),
      });
    }
    return Math.max(0.03, weapon.interval);
  }

  private fireFrame(v: ServerVehicle, actor: VehicleActor, cls: 'frame_light' | 'frame_heavy' | 'frame_missile' | 'frame_melee', side: number): number {
    const stats = PVP_WEAPON_STATS[cls];
    const origin = this.local(v, side, v.halfHeight * 1.3, 1.2);
    const dir = aimDir(actor.yaw, actor.pitch);
    if (cls === 'frame_light') this.host.fireHitscan(v.id, actor.slot, origin, dir, 400, stats, cls);
    else if (cls === 'frame_melee') this.host.fireHitscan(v.id, actor.slot, origin, dir, stats.maxRange, stats, cls);
    else this.host.spawnProjectile(projectileSpec(cls === 'frame_heavy' ? 'cannon' : 'rocket', cls, stats), origin, dir, actor.slot, actor.team, { ownerVehicle: v.id });
    return 60 / stats.rpm;
  }

  /** Running people over: an enemy on foot inside the hull's footprint while it moves at ramming speed. */
  private ram(v: ServerVehicle, driver: VehicleActor): void {
    const def = this.def(v);
    const ramSpeed = def ? def.ramSpeed : 4, ramDamage = def ? def.ramDamage : 160;
    if (Math.abs(v.speed) < ramSpeed || isAir(v.category)) return;
    const f = aimDir(v.yaw, 0);
    const now = this.host.timeMs;
    for (const a of this.host.actors()) {
      if (!a.alive || a.vehicleSlot >= 0 || a.slot === driver.slot || now < a.spawnShieldUntilMs) continue;
      if (!this.host.ffa && a.team === driver.team && driver.team !== 0) continue;
      const dx = a.pos[0]! - v.pos[0], dz = a.pos[2]! - v.pos[2];
      if (Math.abs(a.pos[1]! - v.pos[1]) > v.halfHeight * 2 + 1) continue;
      const along = dx * f[0] + dz * f[2], across = dx * -f[2] + dz * f[0];
      if (Math.abs(along) > v.halfLength + 0.5 || Math.abs(across) > v.halfWidth + 0.4) continue;
      if (now - (v.ramAt.get(a.slot) ?? -1e9) < 600) continue;
      v.ramAt.set(a.slot, now);
      const top = def ? def.maxSpeed : FRAME_BODY.maxSpeed;
      this.host.damagePlayer(a.slot, ramDamage * clamp(Math.abs(v.speed) / top, 0.4, 1), {
        attacker: driver.slot, source: 'roadkill', point: [a.pos[0]!, a.pos[1]! + 0.8, a.pos[2]!], dir: [f[0] * Math.sign(v.speed), 0.3, f[2] * Math.sign(v.speed)], armorPiercing: false,
      });
    }
  }

  private stepTurrets(dt: number): void {
    const host = this.host;
    for (const t of this.turrets) {
      const link = t.def.requiredPointId ?? t.def.controlPoint;
      const owner = link ? host.pointOwner(link) : null;
      let team: PvpTeam = t.def.team;
      if (link && owner !== null) {
        if (t.def.team === 0) team = owner; else if (owner !== t.def.team) continue;
      }
      if (team === 0) continue;
      const from = { x: t.def.pos[0], y: t.def.pos[1] + 2.2, z: t.def.pos[2] };
      let best: ServerVehicle | null = null, bestD = AA_RANGE_M;
      for (const v of this.vehicles) {
        if (v.destroyed || !v.airborne || !isAir(v.category) || v.team === 0 || v.team === team) continue;
        const pilot = v.seats[0]!;
        if (pilot < 0 || host.jammerOn(pilot)) continue;
        const d = Math.hypot(v.pos[0] - from.x, v.pos[1] - from.y, v.pos[2] - from.z);
        if (d >= bestD) continue;
        if (host.physics && !host.physics.hasLineOfSight(from, { x: v.pos[0], y: v.pos[1], z: v.pos[2] })) continue;
        bestD = d;
        best = v;
      }
      t.target = best ? best.id : -1;
      if (!best) continue;
      const dps = AA_DPS[t.def.kind ?? 'flak'] ?? AA_DPS.flak!;
      const d: Vec3 = [(best.pos[0] - from.x) / bestD, (best.pos[1] - from.y) / bestD, (best.pos[2] - from.z) / bestD];
      // The base's own gun: nobody is paid for what it shoots down.
      best.hp -= dps * dt;
      best.lastDamagedMs = host.timeMs;
      if (best.hp <= 0) this.destroy(best, 255, 'vehicle_hmg');
      void d;
    }
  }

  // ---- being shot at ----

  /** Metres along a unit ray to the first hull it meets, or null. `ignore` is a vehicle to pass through (the shooter's own). */
  raycast(origin: readonly number[], dir: readonly number[], range: number, ignore = -1): { id: number; dist: number } | null {
    let bestId = -1, best = range;
    for (const v of this.vehicles) {
      if (v.destroyed || v.id === ignore) continue;
      // Into the hull's own space: a box standing on its floor, its nose along +z.
      const f = aimDir(v.yaw, 0);
      const ox = origin[0]! - v.pos[0], oy = origin[1]! - v.pos[1], oz = origin[2]! - v.pos[2];
      const lx = ox * -f[2] + oz * f[0], lz = ox * f[0] + oz * f[2];
      const dx = dir[0]! * -f[2] + dir[2]! * f[0], dz = dir[0]! * f[0] + dir[2]! * f[2], dy = dir[1]!;
      let t0 = 0, t1 = best;
      const slab = (o: number, d: number, lo: number, hi: number): boolean => {
        if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
        let a = (lo - o) / d, b2 = (hi - o) / d;
        if (a > b2) { const s = a; a = b2; b2 = s; }
        if (a > t0) t0 = a;
        if (b2 < t1) t1 = b2;
        return t0 <= t1;
      };
      if (!slab(lx, dx, -v.halfWidth, v.halfWidth) || !slab(oy, dy, 0, v.halfHeight * 2) || !slab(lz, dz, -v.halfLength, v.halfLength)) continue;
      if (t0 < best) { best = t0; bestId = v.id; }
    }
    return bestId < 0 ? null : { id: bestId, dist: best };
  }

  /** Every living hull within `radius` of a point, with how far its skin is from it. */
  near(center: readonly number[], radius: number): { id: number; dist: number }[] {
    const out: { id: number; dist: number }[] = [];
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      const d = Math.hypot(center[0]! - v.pos[0], center[1]! - (v.pos[1] + v.halfHeight), center[2]! - v.pos[2]) - Math.max(v.halfWidth, v.halfLength);
      if (d < radius) out.push({ id: v.id, dist: Math.max(0, d) });
    }
    return out;
  }

  /** Enemy aircraft in flight, for a sentry. */
  airTargets(team: PvpTeam, ownerSlot: number): { id: number; pos: readonly number[] }[] {
    return this.vehicles
      .filter(v => !v.destroyed && v.airborne && isAir(v.category) && this.occupied(v) && !v.seats.includes(ownerSlot) && (this.host.ffa || v.team !== team) && !this.host.jammerOn(v.seats[0]!))
      .map(v => ({ id: v.id, pos: v.pos }));
  }

  // ---- snapshots ----

  private snapshot(v: ServerVehicle): PvpVehicleSnapshot {
    const s = v.snap;
    s.id = v.id; s.kind = v.kind; s.team = v.team;
    s.flags = (v.destroyed ? PVP_VEHICLE_FLAG.destroyed : 0) | (v.boosting ? PVP_VEHICLE_FLAG.boosting : 0) | (v.firing ? PVP_VEHICLE_FLAG.firing : 0)
      | (v.hp < v.maxHp * 0.3 && !v.destroyed ? PVP_VEHICLE_FLAG.burning : 0) | (v.airborne ? PVP_VEHICLE_FLAG.airborne : 0)
      | (v.destroyed ? 0 : v.duel?.flags ?? 0);
    s.hp = Math.max(0, Math.min(65535, Math.ceil(v.hp)));
    s.pos[0] = v.pos[0]; s.pos[1] = v.pos[1]; s.pos[2] = v.pos[2];
    s.vel[0] = v.vel[0]; s.vel[1] = v.vel[1]; s.vel[2] = v.vel[2];
    // Yaw about +y, then pitch about the hull's own right: the nose along aimDir(yaw, pitch).
    const cy = Math.cos(v.yaw / 2), sy = Math.sin(v.yaw / 2), cp = Math.cos(v.pitch / 2), sp = Math.sin(v.pitch / 2);
    s.quat[0] = cy * sp; s.quat[1] = sy * cp; s.quat[2] = -sy * sp; s.quat[3] = cy * cp;
    s.turretYaw = v.turretYaw; s.turretPitch = v.turretPitch;
    return s;
  }

  /** Does anything about it change from one snapshot to the next? */
  private busy(v: ServerVehicle): boolean {
    const now = this.host.timeMs;
    return this.occupied(v) || Math.abs(v.speed) > 0.3 || v.airborne && !v.parkedAir || now - v.lastDamagedMs < 3000 || now - v.lastActiveMs < 1000
      || (v.destroyed && now - v.lastDamagedMs < 3000);
  }

  /** Every vehicle's record, for a client that has just joined. */
  all(): PvpVehicleSnapshot[] {
    return this.vehicles.map(v => this.snapshot(v));
  }

  /**
   * The vehicles one client's snapshot carries, written into `out`. Up to `SNAPSHOT_VEHICLE_CAP` vehicles they all go,
   * `max` permitting. Past that: the viewer's own, then the busy ones nearest to the viewer, and one parked vehicle, each
   * in its turn. `max` is the room the snapshot has left for vehicles.
   */
  select(viewerPos: readonly number[], viewerVehicle: number, max: number, out: PvpVehicleSnapshot[]): PvpVehicleSnapshot[] {
    out.length = 0;
    const list = this.vehicles;
    const room = Math.max(0, Math.min(max, SNAPSHOT_VEHICLE_CAP));
    if (room === 0 || list.length === 0) return out;
    if (list.length <= room) {
      for (const v of list) out.push(this.snapshot(v));
      return out;
    }
    const active = this.activeList, idle = this.idleList;
    active.length = 0; idle.length = 0;
    for (const v of list) {
      if (v.id === viewerVehicle) { out.push(this.snapshot(v)); continue; }
      if (this.busy(v)) active.push({ v, d: (v.pos[0] - viewerPos[0]!) ** 2 + (v.pos[1] - viewerPos[1]!) ** 2 + (v.pos[2] - viewerPos[2]!) ** 2 });
      else idle.push(v);
    }
    active.sort((a, b) => a.d - b.d);
    // One place is kept for a parked vehicle while there are any, so none is ever starved by a busy battlefield. And one
    // is all they get: a parked vehicle changes nothing from one snapshot to the next, so each is sent in its turn.
    const forIdle = idle.length > 0 && room > out.length ? 1 : 0;
    for (const a of active) {
      if (out.length >= room - forIdle) break;
      out.push(this.snapshot(a.v));
    }
    if (forIdle > 0 && out.length < room) out.push(this.snapshot(idle[this.idleTurn % idle.length]!));
    return out;
  }

  /** Called once a snapshot round, after every client's has been built: the parked vehicles' turn moves on. */
  nextSnapshot(): void {
    this.idleTurn = (this.idleTurn + 1) % 0x7fffffff;
  }
}

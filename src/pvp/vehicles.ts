/**
 * ARBITRATION (PVP): vehicles and Distraint Frames as the server has them (docs/proposals/pvp.md section 7.4), on this
 * screen. The server owns every vehicle: where it is, whose it is, who sits where, how much is left of it. This file
 *
 *   - draws the ones other people drive, 100 ms behind the newest snapshot and moved between two of them, with the side's
 *     colour on the hull;
 *   - says what E would do to the one the player is standing at ("[E] BOARD", "[E] ENTER GUNNER", "[E] HIJACK"), and asks
 *     the server for it (`C2S_VEHICLE_REQ`: enter, exit, seat, hijack);
 *   - tells the game, through `PvpVehicleEngine`, when the local player has been given a seat or lost it, so Wave 3 can put
 *     them in the real `DriveableManager` vehicle or `FrameManager` Frame and take them out again.
 *
 * Firing a seat's gun is not a request of its own: the wire has none. A seated player's `C2S_INPUT` carries the fire and
 * alt buttons and the aim, and the server fires the seat's gun from those. `fireButtons()` gives the bits.
 *
 * The models here are stand-ins, one hull a category, bevelled and shared: enough to see what is coming and whose it is.
 * `PvpVehicleEngine.createModel` swaps in the game's own models; nothing else in this file changes when it does.
 *
 * Team rules, as the server enforces them and as the prompt reads them:
 *   - your side's vehicle, or nobody's: any free seat is yours;
 *   - the other side's with nobody in it: yours to take;
 *   - the other side's with a crew: no seat, but the driver can be pulled out. Open vehicles (quad, moto) at once; armor,
 *     aircraft and Frames after E is held for `PVP_FRAME.hijackHoldSec`.
 */
import * as THREE from 'three';
import { PVP_BUTTON, type PvpVehicleAction, type S2CSnapshot, type S2CVehicleEvent } from '../net/pvpWire';
import { DRIVE_VEHICLES } from '../vehicles/drive/data';
import type { DriveVehicleDef, DriveVehicleId, VehicleCategory } from '../vehicles/drive/types';
import { PVP_FRAME } from './balance';
import { PVP_INTERP_DELAY_MS, PVP_EXTRAP_MAX_MS, PVP_TEAM_LOOK } from './hitboxes';
import { PVP_NO_SLOT, PVP_VEHICLE_FLAG, type PvpPlayerSnapshot, type PvpTeam, type PvpVehicleSnapshot } from './types';

export type PvpVehicleKind = DriveVehicleId | 'frame';
type HullKind = VehicleCategory | 'frame';

const TRACK = 8;
/**
 * Milliseconds a vehicle may be missing from the snapshots before it is taken off the screen. The dedicated server holds a
 * snapshot to a size (server/sim/world.ts `SNAPSHOT_BUDGET_BYTES`): on a map with more vehicles than fit it sends the ones
 * in use nearest the player, and the parked ones one at a time, in turn (server/sim/vehicles.ts `select`). A vehicle that is
 * not in this snapshot is still where it was.
 */
const ABSENT_GRACE_MS = 8000;
/** Milliseconds a player may be missing from the snapshots (the far come in every other one) before their seat is taken as empty. */
const CREW_GRACE_MS = 1500;
/** Metres inside which the server sends every living player in every snapshot. Its own line is 90 (`NEAR_TIER_M`); this keeps clear of it. */
const CREW_NEAR_M = 80;
const REACH_M = 2.2;
const HOLD_SEC = PVP_FRAME.hijackHoldSec;
/** Open to the air: the rider comes off at once. */
const INSTANT_HIJACK: readonly PvpVehicleKind[] = ['quad', 'moto'];

/** A Frame is not in `DRIVE_VEHICLES`: what this file needs of one. */
const FRAME_DEF = { name: 'DISTRAINT FRAME', shortName: 'FRAME', halfWidth: 1.7, halfHeight: 2.7, halfLength: 1.5, maxHealth: PVP_FRAME.hp, seats: 1 } as const;

export const vehicleDef = (kind: PvpVehicleKind): DriveVehicleDef | null => (kind === 'frame' ? null : DRIVE_VEHICLES[kind] ?? null);
export const vehicleName = (kind: PvpVehicleKind): string => vehicleDef(kind)?.name ?? FRAME_DEF.name;
export const vehicleSeats = (kind: PvpVehicleKind): number => vehicleDef(kind)?.seats.length ?? FRAME_DEF.seats;
const hullOf = (kind: PvpVehicleKind): HullKind => (kind === 'frame' ? 'frame' : vehicleDef(kind)?.category ?? 'wheeled');

// ---------------------------------------------------------------------------------------------
// One vehicle
// ---------------------------------------------------------------------------------------------

export class PvpVehicleView {
  team: PvpTeam = 0;
  /** `PVP_VEHICLE_FLAG` bits. */
  flags = 0;
  hp = 0;
  readonly maxHp: number;
  /** Where it is drawn now. */
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  /** Seconds since a new pilot took the Frame. Negative while empty. */
  boarding = -1;
  private lastPilot = -1;

  /** Events and snapshots can arrive in either order. A hijack can replace
   * the pilot without a single empty frame in between. */
  advanceBoarding(dt: number): void {
    const pilot = this.crew[0] ?? -1;
    this.boarding = pilot < 0 ? -1 : pilot !== this.lastPilot ? 0 : this.boarding + dt;
    this.lastPilot = pilot;
  }

  turretYaw = 0;
  turretPitch = 0;
  /** Seat by seat: the player's slot, or -1. */
  readonly crew: number[];
  /** In a recent snapshot: the newest, or one within `ABSENT_GRACE_MS` of it (the server sends parked vehicles in turns). */
  present = false;
  /** @internal The server's clock at the newest snapshot that held this vehicle. */
  lastSeenMs = -1e9;
  /** The local player drives it: the game's own vehicle is the picture, and this one is hidden. */
  localDriven = false;
  model: THREE.Object3D | null = null;
  /** The part of the stand-in that wears the side's colour. */
  marking: THREE.Mesh | null = null;
  turret: THREE.Object3D | null = null;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** @internal */ readonly t = new Float64Array(TRACK);
  /** @internal pos 3, vel 3, quat 4, turret 2. */ readonly s = new Float32Array(TRACK * 12);
  /** @internal */ head = -1;
  /** @internal */ count = 0;

  constructor(readonly id: number, readonly kind: PvpVehicleKind) {
    const def = vehicleDef(kind);
    this.maxHp = def?.maxHealth ?? FRAME_DEF.maxHealth;
    this.halfLength = def?.halfLength ?? FRAME_DEF.halfLength;
    this.halfWidth = def?.halfWidth ?? FRAME_DEF.halfWidth;
    this.halfHeight = def?.halfHeight ?? FRAME_DEF.halfHeight;
    this.crew = new Array<number>(vehicleSeats(kind)).fill(-1);
  }

  get destroyed(): boolean { return (this.flags & PVP_VEHICLE_FLAG.destroyed) !== 0; }
  get occupied(): boolean { return this.crew.some(s => s >= 0); }
  get name(): string { return vehicleName(this.kind); }
  /** The first seat nobody is in, the driver's first; -1 when it is full. */
  freeSeat(): number { return this.crew.indexOf(-1); }
  seatOf(slot: number): number { return this.crew.indexOf(slot); }
  seatName(seat: number): string { return vehicleDef(this.kind)?.seats[seat]?.name ?? 'PILOT'; }
  seatRole(seat: number): string { return vehicleDef(this.kind)?.seats[seat]?.role ?? 'pilot'; }
}

/** What E would do to a vehicle, for a player on foot beside it. */
export interface PvpVehiclePrompt {
  vehicle: PvpVehicleView;
  action: PvpVehicleAction;
  seat: number;
  /** "BOARD", "ENTER GUNNER", "HIJACK". The HUD prints it after the key. */
  label: string;
  /** Seconds E must be held. 0: a press. */
  holdSec: number;
  /** 0..1 of the hold done. */
  progress: number;
}

/** What E does to this vehicle for a player of `team`, or null if there is nothing to do with it. */
export function vehiclePromptFor(v: PvpVehicleView, team: PvpTeam, ffa: boolean): Omit<PvpVehiclePrompt, 'progress'> | null {
  if (v.destroyed || !v.present) return null;
  const theirs = v.team !== 0 && (ffa || v.team !== team);
  if (theirs && v.occupied) {
    return { vehicle: v, action: 'hijack', seat: 0, label: 'HIJACK', holdSec: INSTANT_HIJACK.includes(v.kind) ? 0 : HOLD_SEC };
  }
  const seat = v.freeSeat();
  if (seat < 0) return null;
  const role = v.seatRole(seat);
  const label = seat > 0 && (role === 'gunner' || role === 'commander') ? 'ENTER GUNNER' : 'BOARD';
  return { vehicle: v, action: 'enter', seat, label, holdSec: 0 };
}

// ---------------------------------------------------------------------------------------------
// The seam to the game
// ---------------------------------------------------------------------------------------------

/**
 * What Wave 3 gives this file so the game's own vehicles and Frames follow the server. Every member is optional: with none
 * the replicas are stand-in hulls and seats change nothing but the prompt.
 */
export interface PvpVehicleEngine {
  /** The game's model for a vehicle that someone else drives. Null: the stand-in. The caller owns what it returns. */
  createModel?(kind: PvpVehicleKind, team: PvpTeam): THREE.Object3D | null;
  /** The vehicle changed sides: repaint the game's model. The stand-in repaints itself. */
  paintModel?(model: THREE.Object3D, team: PvpTeam): void;
  /** Aim the game's model's main turret, radians relative to the hull. */
  aimModel?(model: THREE.Object3D, yaw: number, pitch: number): void;
  poseFrame?(model: THREE.Object3D, vehicle: PvpVehicleView, dt: number): void;
  disposeModel?(model: THREE.Object3D): void;
  /** The server gave the local player this seat: board the real vehicle (`DriveableManager`) or Frame (`FrameManager`). */
  onLocalEnter?(vehicle: PvpVehicleView, seat: number): void;
  /** The local player moved to another seat of the same vehicle. */
  onLocalSeat?(vehicle: PvpVehicleView, seat: number): void;
  /** The local player is out: by choice, pulled out by an enemy, or because it blew up. */
  onLocalExit?(vehicle: PvpVehicleView | null, reason: 'exit' | 'hijacked' | 'destroyed'): void;
  /** A vehicle blew up: the wreck, the blast and the sound are the game's. */
  onDestroyed?(vehicle: PvpVehicleView): void;
  /** A vehicle came off its pad. */
  onSpawned?(vehicle: PvpVehicleView): void;
}

export interface PvpVehicleLocal {
  pos: { x: number; y: number; z: number };
  alive: boolean;
  /** E went down this frame. */
  usePressed: boolean;
  /** E is down. */
  useHeld: boolean;
}

export interface PvpVehicleReplicasOptions {
  engine?: PvpVehicleEngine;
  /** Sends `C2S_VEHICLE_REQ`. */
  request?: (action: PvpVehicleAction, vehicle: number, seat: number) => void;
  /** Shows "[E] BOARD" under the crosshair; an empty key clears it. */
  prompt?: (key: string, text: string) => void;
  localSlot?: number;
}

// ---------------------------------------------------------------------------------------------
// Stand-in hulls: one bevelled shape a category, two metres long and wide and tall, stretched to the vehicle's own size
// ---------------------------------------------------------------------------------------------

type Outline = readonly (readonly [number, number])[];
/** Side-on, nose to the right: x is along the hull (-1..1), y is up (0..1). */
const HULLS: Readonly<Record<HullKind, Outline>> = {
  wheeled: [[-1, 0.22], [-1, 0.62], [-0.55, 0.66], [-0.5, 1], [0.2, 1], [0.42, 0.66], [0.94, 0.58], [1, 0.3], [0.9, 0.2], [0.72, 0.2], [0.62, 0.36], [0.4, 0.36], [0.3, 0.2], [-0.4, 0.2], [-0.5, 0.36], [-0.72, 0.36], [-0.82, 0.2]],
  tracked: [[-1, 0.18], [-0.96, 0.5], [-0.6, 0.62], [0.55, 0.62], [1, 0.42], [0.92, 0.14], [0.7, 0], [-0.78, 0]],
  helicopter: [[-1, 0.62], [-0.98, 0.82], [-0.3, 0.7], [-0.2, 0.92], [0.3, 0.92], [0.62, 0.78], [0.96, 0.48], [1, 0.34], [0.78, 0.18], [0.1, 0.12], [-0.3, 0.3], [-0.4, 0.52]],
  hover: [[-1, 0.3], [-0.9, 0.62], [-0.2, 0.7], [0.1, 0.96], [0.4, 0.9], [1, 0.36], [0.9, 0.2], [-0.8, 0.14]],
  moto: [[-1, 0.3], [-0.7, 0.62], [-0.2, 0.7], [0.1, 1], [0.3, 0.98], [0.5, 0.7], [0.96, 0.5], [1, 0.3], [0.7, 0.1], [0.3, 0.28], [-0.4, 0.28], [-0.7, 0.1]],
  jet: [[-1, 0.4], [-0.94, 0.96], [-0.74, 0.96], [-0.5, 0.62], [0.2, 0.66], [0.45, 0.8], [0.62, 0.74], [1, 0.42], [0.6, 0.3], [-0.9, 0.3]],
  frame: [[-0.5, 0], [-0.62, 0.36], [-0.3, 0.42], [-0.7, 0.62], [-0.6, 0.92], [-0.1, 1], [0.5, 0.94], [0.8, 0.7], [0.66, 0.5], [0.3, 0.42], [0.62, 0.34], [0.5, 0], [0.16, 0], [0.2, 0.3], [-0.16, 0.3], [-0.2, 0]],
};
/** How much of the full width the hull's plate takes: a jet's body is a spine, a tank's is the whole thing. */
const HULL_WIDTH: Readonly<Record<HullKind, number>> = { wheeled: 0.92, tracked: 0.96, helicopter: 0.5, hover: 0.8, moto: 0.3, jet: 0.24, frame: 0.7 };

function hullGeometry(kind: HullKind): THREE.BufferGeometry {
  const pts = HULLS[kind];
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const depth = 2 * HULL_WIDTH[kind];
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2, steps: 1, curveSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  // Nose to -Z, the way everything in the game faces.
  geo.rotateY(Math.PI / 2);
  return geo;
}

const _q = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _v = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------
// The replicas
// ---------------------------------------------------------------------------------------------

export class PvpVehicleReplicas {
  readonly root = new THREE.Group();
  readonly vehicles = new Map<number, PvpVehicleView>();
  /** Milliseconds until a pad's next vehicle, by the vehicle's id (`respawn_timer` events), counted down here. */
  readonly padTimers = new Map<number, { kind: PvpVehicleKind; team: PvpTeam; pos: [number, number, number]; ms: number }>();
  localSlot: number;
  localTeam: PvpTeam = 0;
  ffa = false;
  /** The vehicle the server has the local player in, and the seat. */
  localVehicle: PvpVehicleView | null = null;
  localSeat = -1;
  /** What E would do right now, or null. */
  prompt: PvpVehiclePrompt | null = null;
  serverTimeMs = 0;

  private readonly engine: PvpVehicleEngine;
  private readonly options: PvpVehicleReplicasOptions;
  private readonly hulls = new Map<HullKind, THREE.BufferGeometry>();
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly steel: THREE.MeshStandardMaterial;
  private readonly dark: THREE.MeshStandardMaterial;
  private readonly blur: THREE.MeshBasicMaterial;
  private readonly paint: Record<PvpTeam, THREE.MeshStandardMaterial>;
  private readonly stripeGeo: THREE.BufferGeometry;
  private readonly turretGeo: THREE.BufferGeometry;
  private readonly barrelGeo: THREE.BufferGeometry;
  private readonly rotorGeo: THREE.BufferGeometry;
  private readonly wingGeo: THREE.BufferGeometry;
  private readonly promptSlot: PvpVehiclePrompt;
  /** The server's clock when each player was last in a snapshot, by slot. */
  private readonly crewSeenMs = new Map<number, number>();
  private hold = 0;
  private held: PvpVehicleView | null = null;
  private asked = 0;
  private clockSet = false;
  private promptShown = '';
  private time = 0;
  private disposed = false;

  constructor(readonly scene: THREE.Scene, options: PvpVehicleReplicasOptions = {}) {
    this.options = options;
    this.engine = options.engine ?? {};
    this.localSlot = options.localSlot ?? -1;
    this.root.name = 'pvp-vehicles';
    this.steel = new THREE.MeshStandardMaterial({ color: 0x46505c, roughness: 0.65, metalness: 0.2 });
    this.steel.name = 'pvp-vehicle-steel';
    this.dark = new THREE.MeshStandardMaterial({ color: 0x1b1f25, roughness: 0.7, metalness: 0.15 });
    this.dark.name = 'pvp-vehicle-dark';
    // A turning rotor is a blur, not a plate.
    this.blur = new THREE.MeshBasicMaterial({ color: 0x0c0f13, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
    this.blur.name = 'pvp-vehicle-rotor';
    const paint = (team: PvpTeam): THREE.MeshStandardMaterial => {
      const look = PVP_TEAM_LOOK[team];
      const m = new THREE.MeshStandardMaterial({ color: look.trim, roughness: 0.5, metalness: 0.2, emissive: look.trim, emissiveIntensity: team === 0 ? 0.05 : 0.4 });
      m.name = `pvp-vehicle-paint-${team}`;
      return m;
    };
    // Nobody's vehicle wears bare steel: the amber is for a free-for-all's players, not for an empty jeep.
    this.paint = { 0: paint(0), 1: paint(1), 2: paint(2) };
    this.paint[0].color.set(0x59636e);
    this.paint[0].emissive.set(0x000000);
    // The side's mark: a band across the top of the hull.
    const band = new THREE.Shape();
    band.moveTo(-1.03, -0.12); band.lineTo(1.03, -0.12); band.lineTo(1.03, 0.06); band.lineTo(-1.03, 0.06);
    band.closePath();
    this.stripeGeo = new THREE.ExtrudeGeometry(band, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, steps: 1 });
    this.stripeGeo.translate(0, 0, -0.25);
    // A turret: a low faceted dome, and a barrel with a muzzle collar.
    this.turretGeo = new THREE.LatheGeometry([[0.001, 0.34], [0.3, 0.32], [0.5, 0.2], [0.56, 0.04], [0.5, 0], [0.001, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
    this.barrelGeo = new THREE.LatheGeometry([[0.001, 0], [0.06, 0], [0.06, 0.9], [0.085, 0.92], [0.085, 1], [0.001, 1]].map(([r, y]) => new THREE.Vector2(r, y)), 8);
    this.barrelGeo.rotateX(-Math.PI / 2);
    // A rotor: a thin disc, seen as the blur of its blades.
    this.rotorGeo = new THREE.LatheGeometry([[0.001, 0.03], [0.1, 0.03], [1, 0.012], [1, 0], [0.001, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
    // A wing: a swept plate.
    const wing = new THREE.Shape();
    wing.moveTo(-1, -0.5); wing.lineTo(-0.2, -0.35); wing.lineTo(0.2, 0.35); wing.lineTo(1, 0.5); wing.lineTo(1, 0.3); wing.lineTo(0.25, 0); wing.lineTo(-0.25, 0); wing.lineTo(-1, -0.3);
    wing.closePath();
    this.wingGeo = new THREE.ExtrudeGeometry(wing, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, steps: 1 });
    this.wingGeo.rotateX(Math.PI / 2);
    this.parts.push(this.stripeGeo, this.turretGeo, this.barrelGeo, this.rotorGeo, this.wingGeo);
    this.promptSlot = { vehicle: null as unknown as PvpVehicleView, action: 'enter', seat: 0, label: '', holdSec: 0, progress: 0 };
    scene.add(this.root);
  }

  setLocal(slot: number, team: PvpTeam, ffa: boolean): void {
    this.localSlot = slot;
    this.localTeam = team;
    this.ffa = ffa;
  }

  get(id: number): PvpVehicleView | null {
    return this.vehicles.get(id) ?? null;
  }

  // ---- the stand-in model ----

  private standIn(v: PvpVehicleView): THREE.Object3D {
    const kind = hullOf(v.kind);
    let geo = this.hulls.get(kind);
    if (!geo) {
      geo = hullGeometry(kind);
      this.hulls.set(kind, geo);
    }
    const group = new THREE.Group();
    const hull = new THREE.Mesh(geo, this.steel);
    hull.scale.set(v.halfWidth, v.halfHeight * 2, v.halfLength);
    group.add(hull);
    const stripe = new THREE.Mesh(this.stripeGeo, this.paint[v.team]);
    stripe.scale.set(v.halfWidth * HULL_WIDTH[kind], 1, v.halfLength);
    stripe.position.set(0, v.halfHeight * 2 * (kind === 'tracked' ? 0.62 : kind === 'helicopter' ? 0.92 : kind === 'jet' ? 0.66 : 1) + 0.01, kind === 'tracked' ? v.halfLength * 0.55 : 0);
    if (kind === 'tracked') stripe.scale.z = v.halfLength * 0.3;
    group.add(stripe);
    v.marking = stripe;
    if (kind === 'tracked' || (kind === 'wheeled' && vehicleSeats(v.kind) > 1)) {
      const turret = new THREE.Group();
      const dome = new THREE.Mesh(this.turretGeo, this.steel);
      const s = v.halfWidth * (kind === 'tracked' ? 1.3 : 0.7);
      dome.scale.set(s, s * 1.2, s);
      const barrel = new THREE.Mesh(this.barrelGeo, this.dark);
      barrel.scale.set(kind === 'tracked' ? 1.6 : 0.8, kind === 'tracked' ? 1.6 : 0.8, v.halfLength * (kind === 'tracked' ? 1.1 : 0.5));
      barrel.position.set(0, s * 0.22, -s * 0.4);
      turret.add(dome, barrel);
      turret.position.set(0, v.halfHeight * 2 * (kind === 'tracked' ? 0.62 : 1), kind === 'tracked' ? 0 : v.halfLength * 0.35);
      turret.userData.barrel = barrel;
      group.add(turret);
      v.turret = turret;
    } else if (kind === 'helicopter') {
      const rotor = new THREE.Mesh(this.rotorGeo, this.blur);
      rotor.scale.set(v.halfLength * 1.05, 1, v.halfLength * 1.05);
      rotor.position.y = v.halfHeight * 2 + 0.2;
      rotor.userData.spin = true;
      group.add(rotor);
    } else if (kind === 'jet' || kind === 'hover') {
      const wing = new THREE.Mesh(this.wingGeo, this.steel);
      wing.scale.set(v.halfWidth, 1, v.halfLength * (kind === 'jet' ? 0.9 : 0.5));
      wing.position.y = v.halfHeight * (kind === 'jet' ? 0.9 : 0.6);
      group.add(wing);
    }
    group.name = `pvp-vehicle-${v.id}-${v.kind}`;
    return group;
  }

  private model(v: PvpVehicleView): THREE.Object3D {
    if (v.model) return v.model;
    const own = this.engine.createModel?.(v.kind, v.team) ?? null;
    const model = own ?? this.standIn(v);
    model.userData.pvpOwned = own !== null;
    v.model = model;
    this.root.add(model);
    return model;
  }

  private repaint(v: PvpVehicleView): void {
    if (!v.model) return;
    if (v.marking) v.marking.material = this.paint[v.team];
    else this.engine.paintModel?.(v.model, v.team);
  }

  private drop(v: PvpVehicleView): void {
    if (v.model) {
      this.root.remove(v.model);
      if (v.model.userData.pvpOwned) this.engine.disposeModel?.(v.model);
      v.model = null;
      v.marking = null;
      v.turret = null;
    }
  }

  // ---- the server's word ----

  /** A snapshot: every vehicle's pose and state, and from the players' records, who sits where. */
  applySnapshot(snap: S2CSnapshot): void {
    if (!this.clockSet || Math.abs(snap.timeMs - this.serverTimeMs) > 1000) {
      this.serverTimeMs = snap.timeMs;
      this.clockSet = true;
    } else {
      this.serverTimeMs += (snap.timeMs - this.serverTimeMs) * 0.1;
    }
    for (const s of snap.vehicles) this.take(s, snap.timeMs);
    // Who sits where, from the players this snapshot holds. The server leaves the far and the dead out of every other
    // snapshot (server/sim/world.ts `NEAR_TIER_M`), so only near the player does "not in this snapshot" mean "not in the
    // seat"; further off, a seat is emptied by its own player's record, or when they have not been heard of for a while.
    let mine: PvpVehicleView | null = null;
    let seat = -1;
    let own: PvpPlayerSnapshot | null = null;
    for (const p of snap.players) {
      this.crewSeenMs.set(p.slot, snap.timeMs);
      if (p.slot === this.localSlot) own = p;
      const v = p.vehicleSlot >= 0 ? this.vehicles.get(p.vehicleSlot) : undefined;
      const sits = !!v && p.vehicleSeat < v.crew.length;
      for (const other of this.vehicles.values()) {
        const at = other.seatOf(p.slot);
        if (at >= 0 && !(sits && other === v && at === p.vehicleSeat)) other.crew[at] = -1;
      }
      if (!v || !sits) continue;
      v.crew[p.vehicleSeat] = p.slot;
      if (p.slot === this.localSlot) { mine = v; seat = p.vehicleSeat; }
    }
    for (const v of this.vehicles.values()) {
      const o = v.head * 12;
      const near = !!own && v.count > 0 && Math.hypot(v.s[o]! - own.pos[0], v.s[o + 1]! - own.pos[1], v.s[o + 2]! - own.pos[2]) < CREW_NEAR_M;
      for (let i = 0; i < v.crew.length; i++) {
        const slot = v.crew[i]!;
        if (slot < 0) continue;
        const seenMs = this.crewSeenMs.get(slot) ?? -1e9;
        // Near: everyone alive is in every snapshot. Far: a player not heard of for a while has left the seat, or the server.
        if (near ? seenMs !== snap.timeMs : snap.timeMs - seenMs > CREW_GRACE_MS) v.crew[i] = -1;
      }
      // A vehicle the server has not sent for a long while is gone. The one the player is in is never dropped under them.
      if (snap.timeMs - v.lastSeenMs <= ABSENT_GRACE_MS || v === mine) continue;
      v.present = false;
      this.drop(v);
      this.vehicles.delete(v.id);
    }
    // The player's own record is in every snapshot the server sends them; one without it says nothing about their seat.
    if (own) this.seat(mine, seat, 'exit');
  }

  private take(s: PvpVehicleSnapshot, timeMs: number): void {
    let v = this.vehicles.get(s.id);
    if (v && v.kind !== s.kind) {
      // The id was handed to another vehicle.
      this.drop(v);
      v = undefined;
    }
    if (!v) {
      v = new PvpVehicleView(s.id, s.kind);
      this.vehicles.set(s.id, v);
    }
    const wasDestroyed = v.destroyed;
    v.present = true;
    v.lastSeenMs = timeMs;
    v.hp = s.hp;
    v.flags = s.flags;
    if (v.team !== s.team) {
      v.team = s.team;
      this.repaint(v);
    }
    if (v.destroyed && !wasDestroyed && v.count > 0) this.engine.onDestroyed?.(v);
    if (v.count && timeMs <= v.t[v.head]) return;
    v.head = (v.head + 1) % TRACK;
    if (v.count < TRACK) v.count++;
    const o = v.head * 12, a = v.s;
    v.t[v.head] = timeMs;
    a[o] = s.pos[0]; a[o + 1] = s.pos[1]; a[o + 2] = s.pos[2];
    a[o + 3] = s.vel[0]; a[o + 4] = s.vel[1]; a[o + 5] = s.vel[2];
    a[o + 6] = s.quat[0]; a[o + 7] = s.quat[1]; a[o + 8] = s.quat[2]; a[o + 9] = s.quat[3];
    a[o + 10] = s.turretYaw; a[o + 11] = s.turretPitch;
  }

  /** The local player's seat as the server has it. Tells the game when it changes. */
  private seat(vehicle: PvpVehicleView | null, seat: number, why: 'exit' | 'hijacked' | 'destroyed'): void {
    const was = this.localVehicle;
    if (was === vehicle && this.localSeat === seat) return;
    if (was && was !== vehicle) {
      was.localDriven = false;
      this.engine.onLocalExit?.(was, was.destroyed ? 'destroyed' : why);
    }
    this.localVehicle = vehicle;
    this.localSeat = vehicle ? seat : -1;
    if (!vehicle) return;
    // Seat 0 steers: the game runs that vehicle itself, and draws it.
    vehicle.localDriven = seat === 0;
    if (was === vehicle) this.engine.onLocalSeat?.(vehicle, seat);
    else this.engine.onLocalEnter?.(vehicle, seat);
  }

  /** `S2C_VEHICLE_EVENT`: the moments a snapshot cannot carry. */
  applyEvent(ev: S2CVehicleEvent): void {
    const v = this.vehicles.get(ev.vehicle) ?? null;
    switch (ev.event) {
      case 'spawn':
        this.padTimers.delete(ev.vehicle);
        if (v) this.engine.onSpawned?.(v);
        break;
      case 'destroy':
        if (v && !v.destroyed) {
          v.flags |= PVP_VEHICLE_FLAG.destroyed;
          this.engine.onDestroyed?.(v);
        }
        if (v && this.localVehicle === v) this.seat(null, -1, 'destroyed');
        break;
      case 'enter':
      case 'seat':
        if (v && ev.slot !== PVP_NO_SLOT && ev.seat < v.crew.length) {
          const from = v.seatOf(ev.slot);
          if (from >= 0) v.crew[from] = -1;
          v.crew[ev.seat] = ev.slot;
          if (ev.slot === this.localSlot) this.seat(v, ev.seat, 'exit');
        }
        break;
      case 'exit':
        if (v && ev.slot !== PVP_NO_SLOT) {
          const from = v.seatOf(ev.slot);
          if (from >= 0) v.crew[from] = -1;
        }
        if (ev.slot === this.localSlot) this.seat(null, -1, 'exit');
        break;
      case 'hijack':
        // `slot` is who took it. Whoever sat in `seat` is out on the ground.
        if (v) {
          const thrown = v.crew[ev.seat] ?? -1;
          if (thrown === this.localSlot && ev.slot !== this.localSlot) this.seat(null, -1, 'hijacked');
          if (ev.seat < v.crew.length) v.crew[ev.seat] = ev.slot === PVP_NO_SLOT ? -1 : ev.slot;
          if (v.team !== ev.team) {
            v.team = ev.team;
            this.repaint(v);
          }
          if (ev.slot === this.localSlot) this.seat(v, ev.seat, 'exit');
        }
        break;
      case 'respawn_timer':
        this.padTimers.set(ev.vehicle, { kind: ev.kind, team: ev.team, pos: [ev.pos[0], ev.pos[1], ev.pos[2]], ms: ev.timerMs });
        break;
    }
  }

  // ---- asking ----

  requestEnter(vehicle: number, seat: number): void { this.options.request?.('enter', vehicle, seat); }
  requestExit(): void { if (this.localVehicle) this.options.request?.('exit', this.localVehicle.id, Math.max(0, this.localSeat)); }
  /** Another seat of the vehicle the player is in. */
  requestSeat(seat: number): void { if (this.localVehicle) this.options.request?.('seat', this.localVehicle.id, seat); }
  requestHijack(vehicle: number): void { this.options.request?.('hijack', vehicle, 0); }
  /** The next free seat of the vehicle the player is in, wrapping round; -1 if there is none. */
  nextSeat(): number {
    const v = this.localVehicle;
    if (!v) return -1;
    for (let i = 1; i < v.crew.length; i++) {
      const seat = (this.localSeat + i) % v.crew.length;
      if (v.crew[seat] < 0) return seat;
    }
    return -1;
  }

  /**
   * A seated player's guns are fired by the server from their input: these are the `PVP_BUTTON` bits to put in
   * `C2S_INPUT.buttons` for the seat's primary and secondary. 0 when the player is in no vehicle.
   */
  fireButtons(primary: boolean, secondary: boolean): number {
    if (!this.localVehicle) return 0;
    return (primary ? PVP_BUTTON.fire : 0) | (secondary ? PVP_BUTTON.alt : 0);
  }

  // ---- the frame ----

  /**
   * Moves every replica, and works out the prompt for the player on foot. `local` null: no body to board anything with.
   * `serverNowMs`, if the caller keeps the server's clock, replaces this file's own.
   */
  update(dt: number, local: PvpVehicleLocal | null = null, serverNowMs?: number): void {
    if (this.disposed) return;
    this.time += dt;
    if (serverNowMs !== undefined) { this.serverTimeMs = serverNowMs; this.clockSet = true; }
    else if (this.clockSet) this.serverTimeMs += dt * 1000;
    const at = this.serverTimeMs - PVP_INTERP_DELAY_MS;
    for (const timer of this.padTimers.values()) timer.ms = Math.max(0, timer.ms - dt * 1000);
    this.asked = Math.max(0, this.asked - dt);

    let best: PvpVehicleView | null = null;
    let bestD = Infinity;
    for (const v of this.vehicles.values()) {
      if (!this.sample(v, at)) continue;
      if (v.kind === 'frame') v.advanceBoarding(dt);
      const show = !v.destroyed && !v.localDriven;
      if (show || v.model) {
        const model = this.model(v);
        model.visible = show;
        if (show) {
          model.position.copy(v.position);
          model.quaternion.copy(v.quaternion);
          if (v.kind === 'frame' && this.engine.poseFrame && model.userData.pvpOwned) {
            this.engine.poseFrame(model, v, dt);
          } else if (v.turret) {
            v.turret.rotation.y = v.turretYaw;
            const barrel = v.turret.userData.barrel as THREE.Object3D | undefined;
            if (barrel) barrel.rotation.x = v.turretPitch;
          } else if (model.userData.pvpOwned) this.engine.aimModel?.(model, v.turretYaw, v.turretPitch);
          for (const kid of model.children) if (kid.userData.spin) kid.rotation.y = this.time * 38;
        }
      }
      if (!local || !local.alive || this.localVehicle || v.destroyed) continue;
      // How far the player is from the hull's side, not from its middle: a tank is long.
      _v.set(local.pos.x, local.pos.y, local.pos.z).sub(v.position).applyQuaternion(_q.copy(v.quaternion).invert());
      const dx = Math.max(0, Math.abs(_v.x) - v.halfWidth), dz = Math.max(0, Math.abs(_v.z) - v.halfLength);
      const d = Math.hypot(dx, dz);
      const inReach = d < REACH_M || (v.kind === 'frame' && Math.hypot(_v.x, _v.z) <= 5.2);
      if (inReach && _v.y > -1.5 && _v.y < v.halfHeight * 2 + 1.5 && d < bestD) { best = v; bestD = d; }
    }

    const can = best ? vehiclePromptFor(best, this.localTeam, this.ffa) : null;
    if (!can || !local) {
      this.prompt = null;
      this.hold = 0;
      this.held = null;
      this.say('', '');
      // In a seat, E gets out.
      if (local && local.usePressed && this.localVehicle && this.asked <= 0) {
        this.asked = 0.3;
        this.requestExit();
      }
      return;
    }
    const p = this.promptSlot;
    p.vehicle = can.vehicle; p.action = can.action; p.seat = can.seat; p.label = can.label; p.holdSec = can.holdSec;
    if (this.held !== can.vehicle) { this.hold = 0; this.held = can.vehicle; }
    if (can.holdSec > 0) {
      this.hold = local.useHeld ? this.hold + dt : 0;
      p.progress = Math.min(1, this.hold / can.holdSec);
      if (p.progress >= 1 && this.asked <= 0) {
        this.asked = 0.5;
        this.hold = 0;
        this.options.request?.(can.action, can.vehicle.id, can.seat);
      }
    } else {
      p.progress = 0;
      if (local.usePressed && this.asked <= 0) {
        this.asked = 0.3;
        this.options.request?.(can.action, can.vehicle.id, can.seat);
      }
    }
    this.prompt = p;
    this.say('E', can.holdSec > 0 ? `HOLD TO ${can.label} · ${can.vehicle.name}` : `${can.label} · ${can.vehicle.name}`);
  }

  private say(key: string, text: string): void {
    const sig = `${key}|${text}`;
    if (sig === this.promptShown) return;
    this.promptShown = sig;
    this.options.prompt?.(key, text);
  }

  /** A vehicle's pose at `timeMs`: between two snapshots, or a little past the newest. False with no snapshot yet. */
  private sample(v: PvpVehicleView, timeMs: number): boolean {
    if (!v.count) return false;
    const a = v.s;
    let j = v.head;
    if (timeMs >= v.t[j]) {
      const o = j * 12;
      const s = Math.min(PVP_EXTRAP_MAX_MS, timeMs - v.t[j]) / 1000;
      v.position.set(a[o] + a[o + 3] * s, a[o + 1] + a[o + 4] * s, a[o + 2] + a[o + 5] * s);
      v.velocity.set(a[o + 3], a[o + 4], a[o + 5]);
      v.quaternion.set(a[o + 6], a[o + 7], a[o + 8], a[o + 9]).normalize();
      v.turretYaw = a[o + 10];
      v.turretPitch = a[o + 11];
      return true;
    }
    let i = j;
    for (let n = 1; n < v.count; n++) {
      i = (j - 1 + TRACK) % TRACK;
      if (v.t[i] <= timeMs) break;
      j = i;
    }
    const p = i * 12, n = j * 12;
    const span = v.t[j] - v.t[i];
    const k = i === j || span <= 0 || v.t[i] > timeMs ? 1 : (timeMs - v.t[i]) / span;
    v.position.set(a[p] + (a[n] - a[p]) * k, a[p + 1] + (a[n + 1] - a[p + 1]) * k, a[p + 2] + (a[n + 2] - a[p + 2]) * k);
    v.velocity.set(a[n + 3], a[n + 4], a[n + 5]);
    _qa.set(a[p + 6], a[p + 7], a[p + 8], a[p + 9]);
    _qb.set(a[n + 6], a[n + 7], a[n + 8], a[n + 9]);
    v.quaternion.copy(_qa).slerp(_qb, k).normalize();
    v.turretYaw = a[p + 10] + (a[n + 10] - a[p + 10]) * k;
    v.turretPitch = a[p + 11] + (a[n + 11] - a[p + 11]) * k;
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const v of this.vehicles.values()) this.drop(v);
    this.vehicles.clear();
    this.scene.remove(this.root);
    for (const g of this.hulls.values()) g.dispose();
    for (const g of this.parts) g.dispose();
    for (const m of [this.steel, this.dark, this.blur, this.paint[0], this.paint[1], this.paint[2]]) m.dispose();
  }
}

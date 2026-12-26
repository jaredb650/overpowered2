/**
 * Anything on wheels or tracks. It drives its road, stops, lets its men out, and fights: a roof gun with a man behind it, and on a tank a
 * main gun that has to be laid.
 *
 * The rhythm of the main gun is the whole fight with a tank. The turret comes round slowly, it stops on the mark with a laser up, and
 * there is a moment to get off that line before the round goes. Losing sight of the player does not stop it: it keeps laying on the last
 * place it saw him, so cover under a tank's gun does not stay cover. Shots at it change what it can do. A thrown track stops it, a burning
 * engine slows it and its loader, a jammed ring turns the turret into a slow thing the player can outrun.
 */
import * as THREE from 'three';
import { CG, type EmitterHandle, type LoopHandle, type PlayerSystem, type RayHit } from '../../core/contracts';
import type { EnemyId, ProjectileSpec } from '../../core/gameplay';
import { clamp, damp, dampAngle, rand, wrapAngle } from '../../core/math';
import { EngineSound } from '../../progression/callins/airframe';
import type { Gun, GunSpec } from '../../vehicles/guns';
import type { Enemy } from '../Enemy';
import { Crew, fling } from './crew';
import {
  DRIVER_HEALTH, ENGINE_FIRE_BLEED, ENGINE_FIRE_RELOAD, ENGINE_FIRE_SPEED, SOFT_FIRE_AT, SOFT_FIRE_SECONDS, type CannonDef, type GroundDef,
} from './data';
import type { Vec3 } from '../../campaign/types';
import { Driver, roadHeight, type RoutePoint } from './drive';
import type { GroundTargetResult, VehicleSystem } from './index';
import { CANNON_MUZZLE, PINTLE, PINTLE_GUN, TRUNNION, TURRET_RING, type GroundModel } from './models';
import { Mount } from './mount';
import { GROUND_ENGINES } from './sounds';
import { Vehicle, type PartState } from './vehicle';
import { Wreck, type Flung } from './wreck';
import { dentHull, releasePanels } from '../../vehicles/drive/panels';
import { FloorWatch } from '../../world/floorWatch';
import { cutAir, makeAirSpeaker, sayAir, type AirSpeaker } from '../outpost/chatter/airRadio';

/** What the mission or the lab asks for. */
export interface GroundOrder {
  x: number;
  y: number;
  z: number;
  route: readonly RoutePoint[];
  grade?: readonly Vec3[];
  tag: string | null;
  crew: readonly EnemyId[];
  crewTag: string | null;
  /** Drives the route tail first and fights from the end of it, facing `holdYaw` if that is a number. */
  holds: boolean;
  holdYaw: number;
  /** No one in it. It sits there. */
  parked: boolean;
  /** Optional simultaneous-hostile ceiling for dismounting crew (defaults to Outpost MAX_HOSTILE). */
  maxHostile?: number;
  /** When true, dismounting/spilling/writing-off passengers decrements `manager.queued` for endless waves. */
  waveQueued?: boolean;
  /** Keeps the vehicle planted where it landed: never drives, never shuffles, keeps `order.y` (resting on a drop pallet). */
  stationary?: boolean;
  /** Seconds after spawn before main gun and roof gun begin engaging (e.g. canopy cut-away delay). */
  dormantFor?: number;
  /** Custom minimum main-gun pitch (radians) for elevated stationary pads such as a car park roof. */
  gunMin?: number;
  /** Suppresses the default generic airInbound radio call when a scripted arrival exchange owns the net. */
  silentSpawn?: boolean;
}

/** Seconds between looks at the player, and between readings of the ground. */
const LOOK_EVERY = 0.22;
const GROUND_EVERY = 0.12;
/** Seconds a tank keeps laying on the place it last saw the player. */
const REMEMBERS = 8;
/** Radians off at which a laid gun counts as on. */
const LAID = 0.045;
const GUN_MIN = -0.14;
const GUN_MAX = 0.42;
const LASER_COLOR = 0xff2010;
const LASER_STRENGTH = 0.9;
/** Share of the laser's life that it follows before it locks. The last of it is the player's window. */
const LASER_TRACKS = 0.35;
const RECOIL = 0.62;
const RECOIL_RETURN = 5;
const SHELL_SHAKE = 0.5;
const TURRET_JAM = 0.22;
/** A locked gun reloads this much slower, and fires at whatever it happens to point at. */
const LOCKED_RELOAD = 2.5;
const _bore = new THREE.Vector3();
/** A tank that has stopped shifts along the road now and then, because the one thing it must not be is a fixture. */
const SHUFFLE_EVERY: readonly [number, number] = [11, 19];
const SHUFFLE_METRES: readonly [number, number] = [5, 11];
const STOPPED = 0.25;
/** Speed under which a bump only nudges. */
const RAM_FROM = 2.5;
const RAM_COOLDOWN = 0.9;
const PLAYER_RADIUS = 0.45;
/** Chance a tank's men live to climb out of it. */
const TANK_SURVIVOR = 0.35;

const _pivot = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _ramHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

const SHELL: ProjectileSpec = {
  origin: _muzzle, velocity: _vel, kind: 'shell', team: 'enemy', damage: 0, source: 'tank_cannon',
  explosion: { radius: 0, damage: 0, kind: 'enemy', playerPush: 20, scale: 1.3 }, trail: 'rings', tracer: 'heavy', lifetime: 4,
};

type GunStage = 'loading' | 'laying';

/** Flags in `GroundVehicle.wire`: what has broken or caught, whether there is a roof gun and whether it is firing. */
export const WIRE = { trackLeft: 1, trackRight: 2, engineFire: 4, fuelFire: 8, roofGun: 16, firing: 32 } as const;

/** Where a machine's roof gun swings from, for a model standing at `root` with its turret `turretYaw` off the hull. */
export function pintleOf(kind: 'humvee' | 'truck' | 'tank', root: THREE.Object3D, turretYaw: number, out: THREE.Vector3): THREE.Vector3 {
  const at = PINTLE[kind];
  if (kind === 'tank') {
    // The tank's gun rides on the turret, so it swings with it.
    return out.set(at[0], at[1] - TURRET_RING[1], at[2] - TURRET_RING[2]).applyAxisAngle(_up, turretYaw)
      .add(_p.set(TURRET_RING[0], TURRET_RING[1], TURRET_RING[2])).applyQuaternion(root.quaternion).add(root.position);
  }
  return out.set(at[0], at[1], at[2]).applyQuaternion(root.quaternion).add(root.position);
}

export class GroundVehicle extends Vehicle {
  readonly drive: Driver;
  private readonly mount: Mount | null;
  private readonly crew: Crew;
  private readonly engine: EngineSound;
  private y: number;
  /** The way it came along its road, which is the way it looks when it backs in to hold a place. */
  private readonly outward: number;
  private rider: Enemy | null = null;
  private driverHealth = DRIVER_HEALTH;
  private travelled = 0;
  private lookIn = 0;
  private groundIn = 0;
  private sees = false;
  /** Who it last looked for (`VehicleSystem.findGroundTarget` / `quarry`). */
  private quarry: PlayerSystem | null = null;
  private currentTarget: GroundTargetResult | null = null;
  private roofFriendlyCd = 0;
  private seenAt = -99;
  private readonly lastSeen = new THREE.Vector3();
  private clear = Infinity;
  private readonly launch = new THREE.Vector3();
  private lift = 0;
  private dodge = 0;
  private shuffleIn: number;
  private shuffleWay = -1;
  private readonly shuffleTo: RoutePoint[] = [{ x: 0, z: 0, hold: 0 }];
  private ramReady = 0;
  private ramWallIn = 0;
  private placed = false;
  private readonly floors = new FloorWatch();
  /** The roof it was told to stand on is gone: it follows the ground from here on. */
  private adrift = false;

  private stage: GunStage = 'loading';
  private reloadLeft = 1.5;
  private layLeft = 0;
  private laser = -1;
  private gunPitch = 0;
  private gunRecoil = 0;
  private readonly layAt = new THREE.Vector3();
  private turretLoop: LoopHandle | null = null;

  private fireLeft = -1;
  private engineFire = false;
  private turretJammed = false;
  /** A round in the turret ring: the main gun no longer turns. The roof gun still does. */
  private gunLocked = false;
  private dormantFor: number;
  private readonly smoke: EmitterHandle[] = [];
  private readonly tankSpeaker: AirSpeaker | null;

  constructor(sys: VehicleSystem, override readonly def: GroundDef, private readonly model: GroundModel, private readonly order: GroundOrder) {
    super(sys, def, order.tag);
    this.dormantFor = Math.max(0, order.dormantFor ?? 0);
    this.tankSpeaker = def.kind === 'tank' && !order.parked && !order.silentSpawn ? makeAirSpeaker('tank') : null;
    this.y = order.y;
    this.drive = new Driver(def.drive);
    const first = order.route[0] ?? { x: order.x, z: order.z + 1 };
    const second = order.route.find(p => Math.hypot(p.x - order.x, p.z - order.z) > 1) ?? first;
    const heading = Math.atan2(second.x - order.x, second.z - order.z);
    if (order.stationary) {
      const startYaw = !Number.isNaN(order.holdYaw) ? order.holdYaw : heading;
      this.outward = startYaw;
      this.drive.begin(order.x, order.z, startYaw, []);
      this.drive.halt();
    } else {
      this.outward = heading;
      this.drive.begin(order.x, order.z, order.holds ? heading + Math.PI : heading, order.route);
      if (order.holds) {
        this.drive.reversing = true;
        if (!Number.isNaN(order.holdYaw)) this.drive.face(order.holdYaw);
      }
    }
    this.shuffleIn = rand(SHUFFLE_EVERY[0], SHUFFLE_EVERY[1]);
    this.crew = new Crew(sys, order.crew, order.crewTag, order.maxHostile, order.waveQueued);
    this.engine = new EngineSound(sys.ctx, GROUND_ENGINES[def.kind as 'humvee' | 'truck' | 'tank']);
    for (const w of model.steered) w.rotation.order = 'YXZ';
    this.mount = order.parked ? null : this.fitGun();
    if (order.parked) this.drive.halt();
    else this.engine.start(1);
    this.pose(0);
    model.root.visible = true;
    this.collectMeshes(model.root);
    if (def.rider && !order.parked) this.seatRider();
    if (this.tankSpeaker) sayAir(sys.ctx, 'airInbound', this.tankSpeaker, { armor: true });
  }

  private fitGun(): Mount {
    const { sys, def } = this;
    const gun = sys.guns.get(PINTLE_GUN);
    const mount = new Mount(sys.ctx, def.mount, gun, `${def.kind}_gun`, 'mounted_gun', def.kind === 'tank' ? 1.1 : 1, this);
    mount.snap(this.order.stationary ? this.drive.yaw : this.drive.yaw + Math.PI, 0);
    return mount;
  }

  /** A real soldier on the gun: he can be shot off it, and it stops when he is. */
  private seatRider(): void {
    const e = this.sys.spawnRider(this.position);
    if (!e) return;
    this.rider = e;
    this.placeRider();
  }

  private pivot(out: THREE.Vector3): THREE.Vector3 {
    return pintleOf(this.def.kind as 'humvee' | 'truck' | 'tank', this.model.root, this.turretYaw, out);
  }

  /** The model's root: the wreck is made of it, so the co-op host can tell which vehicle a wreck was. */
  get modelRoot(): THREE.Group {
    return this.model.root;
  }

  /**
   * Co-op host: what a guest's copy is drawn from beyond where it stands and its turret (net/world/vehicles.ts), written into
   * `out`: speed along the road, the front wheels' angle, the body's pitch and roll on its springs, the main gun's lift, the roof
   * gun's world yaw and pitch, and `WIRE` flags.
   */
  wire(out: number[]): number[] {
    const { drive, model, mount } = this;
    out.length = 0;
    const off = (i: number): boolean => model.tracks[i]?.belt.visible === false;
    out.push(drive.speed, drive.wheel * this.def.drive.steer, drive.pitch, drive.roll, this.gunPitch, mount?.yaw ?? 0, mount?.pitch ?? 0,
      (off(0) ? WIRE.trackLeft : 0) | (off(1) ? WIRE.trackRight : 0) | (this.engineFire ? WIRE.engineFire : 0) | (this.fireLeft >= 0 ? WIRE.fuelFire : 0)
        | (mount ? WIRE.roofGun : 0) | (mount?.firing ? WIRE.firing : 0));
    return out;
  }

  private placeRider(): void {
    const { rider, mount, def } = this;
    if (!rider || !mount || !def.rider) return;
    this.pivot(_pivot);
    const back = def.rider[2];
    rider.position.set(_pivot.x + Math.sin(mount.yaw) * -back, _pivot.y + def.rider[1], _pivot.z + Math.cos(mount.yaw) * -back);
    rider.groundY = rider.position.y;
    rider.yaw = mount.yaw + Math.PI;
  }

  /** True while there is a man on the gun. One who has had enough gets off it, and it stops. */
  private get gunnerUp(): boolean {
    const { rider, def, sys } = this;
    if (!def.rider) return true;
    if (!rider) return false;
    if (rider.alive && rider.pinned && sys.steady(rider)) return true;
    if (rider.alive && rider.pinned) sys.unseat(rider);
    this.rider = null;
    return false;
  }

  /** Free road ahead, for the fleet's traffic pass. */
  setTraffic(clear: number, dodge: number): void {
    this.clear = clear;
    this.dodge = dodge;
  }

  get settled(): boolean {
    return this.drive.done && Math.abs(this.drive.speed) < STOPPED;
  }

  /** Passengers still inside the vehicle waiting to dismount. */
  get crewAboard(): number {
    return this.crew.aboard;
  }

  override retarget(): void {
    this.endLay();
    this.stage = 'loading';
    this.sees = false;
    this.seenAt = -99;
    this.currentTarget = null;
    this.quarry = null;
    this.lookIn = 0;
  }

  /** True while the vehicle is intact, mobile, and not crippled by lost tracks or coasting fire. */
  get canDrive(): boolean {
    return this.alive && !this.retired && !this.order.parked && !this.order.stationary && !this.drive.coasting
      && !this.broken('trackLeft') && !this.broken('trackRight');
  }

  /** Remaining seconds before a dropped stationary vehicle activates its weapons. */
  get dormantLeft(): number {
    return this.dormantFor;
  }

  /** True when the engine deck is burning (engine-fire damage or 1-canopy-shot hard landing). */
  get isEngineOnFire(): boolean {
    return this.engineFire;
  }

  /** Count of thrown/broken tracks (0, 1, or 2). */
  get tracksBroken(): number {
    return (this.broken('trackLeft') ? 1 : 0) + (this.broken('trackRight') ? 1 : 0);
  }

  getGunPitch(): number {
    return this.gunPitch;
  }

  getTurretYaw(): number {
    return this.turretYaw;
  }

  getMuzzle(out: THREE.Vector3): THREE.Vector3 {
    return this.muzzle(out);
  }

  /** Ignites the engine deck (used when a parachute-dropped tank lands hard with 1 canopy shot). */
  igniteEngine(point?: THREE.Vector3): void {
    if (!this.alive || this.engineFire) return;
    const at = point ?? this.position;
    const part = this.parts.find(p => p.def.id === 'engine');
    if (part) {
      part.pool = 0;
      part.broken = true;
      this.broke(part, at);
    } else {
      this.engineFire = true;
      this.drive.limit = ENGINE_FIRE_SPEED;
    }
  }

  /** Throws a track off (used when a parachute-dropped tank lands hard with 2 canopies shot). */
  loseTrack(side: 'left' | 'right', point?: THREE.Vector3): void {
    if (!this.alive) return;
    const id = side === 'left' ? 'trackLeft' : 'trackRight';
    if (this.broken(id)) return;
    const at = point ?? this.position;
    const part = this.parts.find(p => p.def.id === id);
    if (part) {
      part.pool = 0;
      part.broken = true;
      this.broke(part, at);
    }
  }

  /** Destroys this tank immediately into a burning wreck on impact (3 canopies shot). Caller owns score/feed. */
  wreckOnImpact(point?: THREE.Vector3): void {
    if (!this.alive) return;
    this.health = 0;
    this.destroy('', point ?? this.position);
  }

  /** Hit head-on by a charging Distraint Frame: shakes the hull and knocks the gunner off his lay. */
  stagger(seconds: number): void {
    this.endLay();
    this.stage = 'loading';
    this.reloadLeft = Math.max(this.reloadLeft, seconds);
    this.drive.speed *= -0.25;
  }

  /** Short, mass-dependent hop. Use the same collision and landing path as a boost kick. */
  shove(dir: THREE.Vector3, damage: number): void {
    const tank = this.def.kind === 'tank';
    const speed = Math.min(18, 5 + damage * 0.022) * (tank ? 0.65 : 1);
    if (damage >= 230) this.stagger(0.6);
    this.drive.speed = 0;
    this.launch.copy(dir).setY(0).normalize().multiplyScalar(speed);
    this.launch.y = (tank ? 1.6 : 2.4) + Math.max(0, dir.y) * 5 + speed * 0.13;
  }

  launchFromKick(forward: THREE.Vector3): void {
    this.stagger(1.25);
    this.drive.speed = 0;
    const speed = this.def.kind === 'tank' ? 16 : 24;
    this.launch.copy(forward).multiplyScalar(speed).setY(speed * 0.48);
  }

  /** Keep the driver's route intact while the hull is airborne. Re-probe and move even parked colliders. */
  private tossed(dt: number): void {
    const v = this.launch, d = this.drive;
    const distance = Math.hypot(v.x, v.z) * dt;
    if (distance > 0) {
      _dir.copy(v).setY(0).normalize();
      const along = Math.abs(Math.sin(d.yaw) * _dir.x + Math.cos(d.yaw) * _dir.z);
      const radius = this.def.halfLength * along + this.def.halfWidth * Math.sqrt(Math.max(0, 1 - along * along));
      _pivot.copy(this.position).y += 1.2;
      const hit = this.sys.ctx.physics.raycast(_pivot, _dir, radius + distance, CG.World,
        c => this.sys.colliders.get(c.handle)?.owner !== this);
      if (hit) v.x = v.z = 0;
      d.x += v.x * dt;
      d.z += v.z * dt;
    }
    this.lift = Math.max(0, this.lift + (v.y - 11 * dt) * dt);
    v.y -= 22 * dt;
    if (!this.lift) v.set(0, 0, 0);
    this.placed = false;
    this.groundIn = 0;
  }

  update(dt: number): void {
    const { drive, order } = this;
    if (!this.alive) return;
    if (this.dormantFor > 0) this.dormantFor = Math.max(0, this.dormantFor - dt);
    if (this.fireLeft >= 0) this.burn(dt);
    if (this.engineFire) this.take(ENGINE_FIRE_BLEED * dt, null, this.source, this.position);
    if (!this.alive) return;
    const airborne = this.lift > 0 || this.launch.y > 0;
    if (airborne) this.tossed(dt);
    if (order.parked && this.placed && Math.abs(drive.speed) <= 0.01 && Math.abs(drive.pitch) <= 0.001 && Math.abs(drive.roll) <= 0.001) return;
    this.look(dt);
    if (!order.stationary && !airborne) {
      drive.sidestep(this.dodge, dt);
      drive.update(dt, this.clear);
    }
    this.pose(dt);
    this.moved();
    if (order.parked) return;
    if (this.def.kind === 'tank' && Math.abs(drive.speed) > 2.2) {
      this.sys.ctx.progression?.driveables?.crushUnderTracks(this.position, drive.yaw, this.def, !this.allied);
    }
    if (!order.stationary) this.ramStructures(dt);
    if (this.dormantFor <= 0) {
      if (this.def.cannon) this.mainGun(dt, this.def.cannon);
      this.roofGun(dt);
    } else if (this.mount) {
      this.pivot(_pivot);
      this.mount.idle(dt, _pivot);
      this.placeRider();
    }
    this.disembark(dt);
    this.shuffle(dt);
    this.bump(dt);
    this.engine.update(this.position, 1, dt, undefined, 0.8 + 0.5 * Math.abs(drive.speed) / this.def.drive.top);
  }

  private ramStructures(dt: number): void {
    this.ramWallIn -= dt;
    if (this.ramWallIn > 0) return;
    this.ramWallIn = 0.14;
    const speed = Math.abs(this.drive.speed);
    if (speed < 2.4) return;
    const objects = this.sys.ctx.world?.objects;
    if (!objects?.tryVehicleRam) return;
    const sign = this.drive.speed >= 0 ? 1 : -1;
    const s = Math.sin(this.drive.yaw) * sign;
    const c = Math.cos(this.drive.yaw) * sign;
    _pivot.set(this.drive.x, this.y + 1.25, this.drive.z);
    _dir.set(s, 0, c);
    const reach = this.def.halfLength + 1.35;
    const physics = this.sys.ctx.physics;
    const hit = typeof physics.raycastInto === 'function'
      ? (physics.raycastInto(_pivot, _dir, reach, CG.World, _ramHit) ? _ramHit : null)
      : physics.raycast(_pivot, _dir, reach, CG.World);
    if (!hit?.collider || Math.abs(hit.normal.y) >= 0.55) return;
    const ramClass = this.def.kind === 'tank' ? 'heavy' : this.def.kind === 'truck' ? 'medium' : 'light';
    const res = objects.tryVehicleRam(hit.collider, ramClass, speed, hit.point, _dir);
    if (res.breached) {
      this.drive.speed *= res.speedRetain;
      this.sys.ctx.fx.dust(hit.point, _up, ramClass === 'heavy' ? 2.0 : 1.3);
      this.sys.ctx.audio.play('veh_hit_heavy', { position: hit.point, volume: 0.78, pitch: 0.85 });
    }
  }

  private look(dt: number): void {
    this.lookIn -= dt;
    if (this.lookIn > 0) return;
    this.lookIn = LOOK_EVERY;
    if (this.order.parked || this.dormantFor > 0) {
      this.sees = false;
      this.currentTarget = null;
      return;
    }
    const { now } = this.sys;
    this.pivot(_pivot);
    const range = this.def.cannon?.range ?? this.def.mount.range;
    const target = this.sys.findGroundTarget(_pivot, range, {
      requireLos: true,
      preferArmor: !!this.def.cannon,
      by: this,
    });
    this.currentTarget = target;
    this.quarry = target?.player ?? null;
    if (!target) {
      this.sees = false;
      return;
    }
    _aim.copy(target.position);
    _aim.y += target.aimLift;
    this.sees = true;
    this.lastSeen.copy(_aim);
    this.seenAt = now;
  }

  /** Told to stand still, on a roof that is no longer there. */
  private overNothing(): boolean {
    return this.sys.ctx.world.nav.groundHeight(this.drive.x, this.y, this.drive.z) < this.y - 1;
  }

  private pose(dt: number): void {
    const { drive, model, def } = this;
    if (this.adrift && !this.sys.ctx.world.lostFloors) {
      // The map was put back, and it with the roof it stood on.
      this.adrift = false;
      this.y = this.order.y;
    }
    const { grade } = this.order;
    let pitch = 0;
    if (grade?.length && def.drive.wheelbase > 0) {
      const half = def.drive.wheelbase / 2;
      const dx = Math.sin(drive.yaw) * half, dz = Math.cos(drive.yaw) * half;
      const front = roadHeight(grade, drive.x + dx, drive.z + dz);
      const rear = roadHeight(grade, drive.x - dx, drive.z - dz);
      this.y = (front + rear) / 2;
      pitch = Math.atan2(rear - front, def.drive.wheelbase);
    } else if ((this.adrift ||= this.floors.lost(this.sys.ctx.world) && this.overNothing()) || !this.order.stationary || this.lift > 0) {
      this.groundIn -= dt;
      if (this.groundIn <= 0) {
        this.groundIn = GROUND_EVERY;
        const ground = this.sys.ctx.world.nav.groundHeight(drive.x, this.y + 1.2, drive.z);
        // Anything far above the wheels is its own roof, read through a gap in the nav.
        if (!Number.isNaN(ground) && ground < this.y + 1.5) this.y = dt > 0 ? damp(this.y, ground, 9, GROUND_EVERY) : ground;
      }
    }
    model.root.position.set(drive.x, this.y + this.lift, drive.z);
    model.root.rotation.set(pitch + this.lift * 0.09, drive.yaw, -this.lift * 0.065, 'YXZ');
    model.body.rotation.set(drive.pitch, 0, drive.roll);
    model.body.position.y = Math.abs(drive.pitch) * def.halfLength * 0.4;
    this.position.copy(model.root.position);
    this.quaternion.copy(model.root.quaternion);
    const step = drive.speed * dt;
    this.travelled += step;
    for (const w of model.wheels) w.part.rotation.x += step / w.part.position.y;
    for (const w of model.steered) w.rotation.y = drive.wheel * def.drive.steer;
    const link = Math.floor(this.travelled / 0.25) & 1;
    for (const t of model.tracks) {
      if (!t.belt.visible) continue;
      t.links[0].visible = link === 0;
      t.links[1].visible = link === 1;
    }
    model.root.updateMatrixWorld();
  }

  /** A parked truck leaves its colliders alone: moving one is what wakes the broad phase. */
  private moved(): void {
    if (this.placed && Math.abs(this.drive.speed) <= 0.01 && !this.def.cannon) return;
    this.placeColliders();
    this.placed = true;
  }

  /** The target, with as much lead as this crew can manage. */
  private leadOn(c: CannonDef, from: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const vel = this.currentTarget?.velocity ?? (this.quarry ?? this.sys.ctx.player).velocity;
    const t = from.distanceTo(this.lastSeen) / c.speed;
    return out.copy(this.lastSeen).addScaledVector(vel, t * c.lead * (this.sees ? 1 : 0));
  }

  private mainGun(dt: number, c: CannonDef): void {
    const { sys, model, drive } = this;
    const { now } = sys;
    const turret = model.turret!;
    const barrel = model.barrel!;
    const engaged = now - this.seenAt < REMEMBERS;
    const reload = this.engineFire ? ENGINE_FIRE_RELOAD : 1;
    this.reloadLeft -= (dt / reload);
    this.muzzle(_muzzle);
    if (this.gunLocked) this.layAt.copy(_muzzle).addScaledVector(_bore.set(0, 0, 1).transformDirection(barrel.matrixWorld), c.range);
    else if (this.stage === 'laying') {
      const left = this.layLeft / c.lay;
      if (left > LASER_TRACKS && this.sees) this.leadOn(c, _muzzle, this.layAt);
    } else if (engaged) this.leadOn(c, _muzzle, this.layAt);

    // The turret and the gun chase the mark at their own slow rates.
    let error = 0;
    if (!this.gunLocked && (engaged || this.stage === 'laying')) {
      this.pivotRing(_pivot);
      const wanted = wrapAngle(Math.atan2(this.layAt.x - _pivot.x, this.layAt.z - _pivot.z) - drive.yaw);
      error = wrapAngle(wanted - this.turretYaw);
      const rate = c.traverse * (this.turretJammed ? TURRET_JAM : 1) * dt;
      this.turretYaw = wrapAngle(this.turretYaw + clamp(error, -rate, rate));
      const flat = Math.hypot(this.layAt.x - _pivot.x, this.layAt.z - _pivot.z);
      const gunMin = this.order.gunMin ?? GUN_MIN;
      const lift = clamp(Math.atan2(this.layAt.y - _pivot.y - TRUNNION[1], flat), gunMin, GUN_MAX);
      this.gunPitch += clamp(lift - this.gunPitch, -c.elevate * dt, c.elevate * dt);
    } else if (this.order.holds) {
      this.turretYaw = dampAngle(this.turretYaw, wrapAngle(this.outward - drive.yaw), 0.5, dt);
    }
    turret.rotation.y = this.turretYaw;
    this.gunRecoil = damp(this.gunRecoil, 0, RECOIL_RETURN, dt);
    barrel.rotation.x = -this.gunPitch;
    barrel.position.z = TRUNNION[2] - this.gunRecoil;
    this.whine(Math.abs(error) > 0.02);

    if (this.stage === 'loading') {
      // Locked, it still fires now and then, wherever it was left pointing.
      if (this.reloadLeft <= 0 && engaged && (this.gunLocked || Math.abs(error) < LAID)) this.beginLay(c);
      return;
    }
    this.layLeft -= dt;
    this.muzzle(_muzzle);
    sys.world.telegraphs.aimLaser(this.laser, _muzzle, this.layAt);
    if (this.layLeft <= 0) this.fire(c);
  }

  /** A round in the turret ring (a weak point, see data.ts): the main gun stays where it points. */
  lockGun(point: THREE.Vector3): void {
    if (this.gunLocked || !this.def.cannon) return;
    this.gunLocked = true;
    this.sys.ctx.audio.play('tank_turret_stop', { position: point });
    this.sys.callout(point, 'MAIN GUN LOCKED');
  }

  private pivotRing(out: THREE.Vector3): THREE.Vector3 {
    return out.set(TURRET_RING[0], TURRET_RING[1], TURRET_RING[2]).applyQuaternion(this.quaternion).add(this.position);
  }

  private beginLay(c: CannonDef): void {
    const { sys } = this;
    this.stage = 'laying';
    this.layLeft = c.lay;
    this.laser = sys.world.telegraphs.acquireLaser(LASER_COLOR, LASER_STRENGTH);
    sys.ctx.audio.play('tank_lay', { position: this.position });
    sys.ctx.coop?.world?.enemySound('tank_lay', this.position);
  }

  private endLay(): void {
    if (this.laser >= 0) this.sys.world.telegraphs.releaseLaser(this.laser);
    this.laser = -1;
  }

  private whine(on: boolean): void {
    const { audio } = this.sys.ctx;
    if (on && !this.turretLoop) this.turretLoop = audio.startLoop('tank_turret_loop', { position: this.position, fadeIn: 0.15 });
    else if (!on && this.turretLoop) {
      this.turretLoop.stop(0.2);
      this.turretLoop = null;
      audio.play('tank_turret_stop', { position: this.position });
    }
    this.turretLoop?.setPosition(this.position);
  }

  /** Writes the end of the main gun, valid from the last `pose`. */
  private muzzle(out: THREE.Vector3): THREE.Vector3 {
    const { model } = this;
    const barrel = model.barrel!;
    barrel.updateWorldMatrix(true, false);
    return out.set(CANNON_MUZZLE[0], CANNON_MUZZLE[1], CANNON_MUZZLE[2]).applyMatrix4(barrel.matrixWorld);
  }

  private fire(c: CannonDef): void {
    const { sys, drive } = this;
    const { audio, camera, combat, fx, player } = sys.ctx;
    this.endLay();
    this.stage = 'loading';
    this.reloadLeft = c.reload * (this.gunLocked ? LOCKED_RELOAD : 1);
    this.muzzle(_muzzle);
    _dir.subVectors(this.layAt, _muzzle).normalize();
    _vel.copy(_dir).multiplyScalar(c.speed);
    SHELL.damage = c.damage;
    SHELL.explosion!.radius = c.radius;
    SHELL.explosion!.damage = c.damage;
    // Scrambled: the shell is the player's side's. It bursts on the enemy and never throws or hurts the player (no push, no self damage).
    const allied = this.allied !== null;
    SHELL.team = allied ? 'player' : 'enemy';
    SHELL.source = allied ? 'scramble_tank_cannon' : 'tank_cannon';
    SHELL.explosion!.kind = allied ? 'rocket' : 'enemy';
    SHELL.explosion!.playerPush = allied ? 0 : 20;
    SHELL.explosion!.selfDamage = allied ? 0 : undefined;
    SHELL.shooter = allied ? null : this;
    combat.spawnProjectile(SHELL);
    // Deliver shell splash to friendly ground troops and AI armor on arrival (not when it is on their side).
    const travel = _muzzle.distanceTo(this.layAt) / Math.max(1, c.speed);
    if (!allied) sys.scheduleFriendlyBlast(this.layAt, c.radius, c.damage, travel, 'tank_cannon');
    // Through combat, so a co-op guest sees the flash too (it draws the same flash here).
    combat.enemyMuzzle(_muzzle, _dir, 'autocannon');
    fx.smoke(_muzzle, '#8a8478', 2.6, 1.6);
    _p.set(this.position.x, this.y + 0.1, this.position.z);
    fx.dust(_p.addScaledVector(_dir, 3), _up, 4);
    this.gunRecoil = RECOIL;
    // The whole machine rocks back on its springs: a gun this size moves forty tonnes.
    drive.shove(-Math.cos(this.turretYaw) * 0.55, Math.sin(this.turretYaw) * 0.4);
    audio.play('tank_cannon', { position: _muzzle });
    sys.ctx.coop?.world?.enemySound('tank_cannon', _muzzle);
    const near = clamp(1 - _muzzle.distanceTo(player.position) / 70);
    if (near > 0) camera.addTrauma(SHELL_SHAKE * near * near);
    if (this.tankSpeaker) sayAir(sys.ctx, 'airStrike', this.tankSpeaker, { mainGun: true });
  }

  private roofGun(dt: number): void {
    const { mount } = this;
    if (!mount) return;
    this.pivot(_pivot);
    mount.setAllied(this.allied !== null);
    const firing = this.gunnerUp && !this.broken('turret');
    if (!firing || (!this.sees && this.sys.now - this.seenAt > 2)) {
      mount.idle(dt, _pivot);
    } else {
      _aim.copy(this.lastSeen);
      mount.update(dt, _pivot, _aim, this.sees);
      if (mount.firing && this.sees && this.currentTarget && this.currentTarget.kind !== 'player') {
        this.roofFriendlyCd -= dt;
        if (this.roofFriendlyCd <= 0) {
          this.roofFriendlyCd = Math.max(0.18, 2.2 / Math.max(1, this.def.mount.rate));
          const t = this.currentTarget;
          if (t.kind === 'ally' && t.ally?.alive) {
            t.ally.shotAt(_pivot, this.def.mount.damage, 0.25, `${this.def.kind}_gun`);
          } else if (t.kind === 'friendly_vehicle' && t.vehicle?.alive) {
            t.vehicle.takeDamage(this.def.mount.damage, _pivot, `${this.def.kind}_gun`);
          }
        }
      }
    }
    this.placeRider();
  }

  private broken(id: string): boolean {
    for (const p of this.parts) if (p.def.id === id) return p.broken;
    return false;
  }

  /** Straight off the back from a tailgate, and out sideways from a door. */
  private readonly exit = (seat: number, at: THREE.Vector3, away: THREE.Vector3): void => {
    const { def, drive } = this;
    const e = def.exits[seat % def.exits.length]!;
    at.set(e[0], e[1], e[2]).applyQuaternion(this.quaternion).add(this.position);
    const c = Math.cos(drive.yaw);
    const s = Math.sin(drive.yaw);
    if (e[2] < -def.halfLength * 0.8) away.set(-s, 0, -c);
    else away.set(c * Math.sign(e[0]), 0, -s * Math.sign(e[0]));
  };

  ejectOccupants(drift: THREE.Vector3): void {
    const { def, order, sys } = this;
    const tank = def.kind === 'tank';
    const exit = (i: number, at: THREE.Vector3, away: THREE.Vector3): void => {
      this.exit(i, at, away);
      // Fan apart even from adjacent tailgate seats. The third hatch opens to the rear.
      if (away.lengthSq() < 0.01) away.set(-Math.sin(this.drive.yaw), 0, -Math.cos(this.drive.yaw));
      away.applyAxisAngle(_up, ((i % 3) - 1) * 0.52);
      at.y += tank ? 0.18 : 0.4;
    };
    this.crew.eject(exit, drift, tank ? 9 : 5);
    if (!order.parked) {
      if (tank && !order.crew.length) new Crew(sys, def.crew, null).eject(exit, drift, 9);
      if (!tank && this.driverHealth > 0) {
        new Crew(sys, ['trooper'], null).eject((_, at, away) => {
          exit(def.kind === 'truck' ? 3 : 0, at, away);
          at.y += 0.55;
        }, drift, 6);
      }
    }
    const gunner = this.rider;
    this.rider = null;
    if (gunner?.alive && gunner.pinned) {
      sys.unseat(gunner);
      fling(sys, gunner, new THREE.Vector3(-Math.cos(this.drive.yaw), 0, Math.sin(this.drive.yaw)), 8, 9, drift);
    }
  }

  private disembark(dt: number): void {
    const { crew, drive } = this;
    if (crew.aboard > 0 && (this.settled || (drive.coasting && Math.abs(drive.speed) < 1))) crew.dismount(dt, this.exit, this.y);
  }

  private shuffle(dt: number): void {
    const { drive, def, order } = this;
    if (!def.cannon || order.holds || order.stationary || !drive.done || this.broken('trackLeft') || this.broken('trackRight')) return;
    if (this.stage === 'laying') return;
    this.shuffleIn -= dt;
    if (this.shuffleIn > 0) return;
    this.shuffleIn = rand(SHUFFLE_EVERY[0], SHUFFLE_EVERY[1]);
    this.shuffleWay = -this.shuffleWay;
    const reach = rand(SHUFFLE_METRES[0], SHUFFLE_METRES[1]) * this.shuffleWay;
    const p = this.shuffleTo[0]!;
    p.x = drive.x + Math.sin(drive.yaw) * reach;
    p.z = drive.z + Math.cos(drive.yaw) * reach;
    drive.reroute(this.shuffleTo, this.shuffleWay < 0);
  }

  /** The player and a moving box. Nothing else stops him walking through one, and it would be no fun if it did nothing. */
  private bump(dt: number): void {
    this.ramReady -= dt;
    const world = this.sys.ctx.coop?.world;
    const everyone = world?.hostPlayers();
    if (!everyone || !world) {
      this.bumpOne(this.sys.ctx.player, true, this.ramReady <= 0);
      return;
    }
    // Co-op host: it runs over whoever is in its way. Only the host's own body is walked out of it here; a friend's is theirs to move.
    const ready = this.ramReady <= 0;
    for (let i = 0; i < everyone.length; i++) this.bumpOne(everyone[i]!, everyone[i] === world.me, ready);
  }

  /** One player against this box. `local` is the player at this screen; `ready` is whether it may ram this frame. */
  private bumpOne(player: PlayerSystem, local: boolean, ready: boolean): void {
    const { def, drive, sys } = this;
    const { audio, camera, fx } = sys.ctx;
    if (!player.alive || player.parked) return;
    const p = player.position;
    if (p.y > this.y + def.roof || p.y + 1.8 < this.y) return;
    const dx = p.x - drive.x;
    const dz = p.z - drive.z;
    const s = Math.sin(drive.yaw);
    const c = Math.cos(drive.yaw);
    const across = dx * c - dz * s;
    const along = dx * s + dz * c;
    const reachX = def.halfWidth + PLAYER_RADIUS;
    const reachZ = def.halfLength + PLAYER_RADIUS;
    if (Math.abs(across) >= reachX || Math.abs(along) >= reachZ) return;
    const speed = Math.abs(drive.speed);
    if (speed > RAM_FROM && ready && !this.allied && Math.sign(along) === Math.sign(drive.speed)) {
      this.ramReady = RAM_COOLDOWN;
      const share = speed / def.drive.top;
      player.takeDamage({ amount: def.ram.damage * share, from: this.position, type: 'crush', source: 'vehicle_ram' });
      const side = across >= 0 ? 1 : -1;
      _vel.set(s * Math.sign(drive.speed) + c * side * 0.8, 0.5, c * Math.sign(drive.speed) - s * side * 0.8).normalize().multiplyScalar(def.ram.throw * (0.5 + share * 0.5));
      player.launch(_vel);
      if (local) camera.addTrauma(0.5);
      audio.play('metal_clang', { position: p, pitch: 0.7 });
      sys.ctx.coop?.world?.enemySound('metal_clang', p, 1, 0.7);
      fx.dust(p, _up, 2);
    }
    if (!local) return;
    // Out by the shallower side, and never into the middle of it.
    if (reachX - Math.abs(across) < reachZ - Math.abs(along)) {
      const out = (reachX - Math.abs(across)) * (across >= 0 ? 1 : -1);
      p.x += c * out;
      p.z -= s * out;
    } else {
      const out = (reachZ - Math.abs(along)) * (along >= 0 ? 1 : -1);
      p.x += s * out;
      p.z += c * out;
    }
  }

  /** A bullet through the cab door. Only soft-skins get here. */
  shotDriver(amount: number, point: THREE.Vector3): void {
    if (this.driverHealth <= 0) return;
    this.driverHealth -= amount;
    if (this.driverHealth > 0) return;
    this.drive.coasting = true;
    this.sys.callout(point, 'DRIVER DOWN');
    this.sys.ctx.audio.play('vehicle_horn', { position: this.position });
  }

  /** A soft-skin past saving. It rolls to a stop on fire, the men get out if they are quick, and then the tank goes. */
  private burn(dt: number): void {
    this.fireLeft -= dt;
    if (this.fireLeft > 0) return;
    this.fireLeft = -1;
    this.destroy(this.source, this.position);
  }

  /** Called whenever health drops, to see if that was the moment it caught. */
  override take(amount: number, part: PartState | null, source: string, point: THREE.Vector3, contact = point): void {
    if (this.alive && this.model && amount >= 10 && contact !== this.position) {
      dentHull(this.sys.ctx, this.model, this.def, this.def.roof, this.def.armoured, contact, amount / (this.def.health * 0.16));
    }
    super.take(amount, part, source, point);
    if (!this.alive || this.def.armoured || this.fireLeft >= 0) return;
    if (this.health > this.def.health * SOFT_FIRE_AT) return;
    this.fireLeft = SOFT_FIRE_SECONDS;
    this.drive.coasting = true;
    const { fx } = this.sys.ctx;
    this.smoke.push(fx.attachEmitter(this.model.root, 'burning', _p.set(0, 1.5, this.def.halfLength * 0.6), SOFT_FIRE_SECONDS + 1));
    this.sys.ctx.audio.play('vehicle_fuel_leak', { position: this.position });
  }

  protected broke(part: PartState, point: THREE.Vector3): void {
    const { sys, drive, model } = this;
    const { fx, audio } = sys.ctx;
    fx.sparks(point, _up, 30, 0xffd080);
    audio.play('metal_groan', { position: point, volume: 0.9 });
    switch (part.def.id) {
      case 'trackLeft':
      case 'trackRight': {
        const side = model.tracks[part.def.id === 'trackLeft' ? 0 : 1]!;
        side.belt.visible = side.links[0].visible = side.links[1].visible = false;
        fx.chips(point, 0x2a2d2f, 30);
        drive.halt();
        audio.play('track_snap', { position: point });
        sys.callout(point, 'TRACK OFF');
        if (this.tankSpeaker) sayAir(sys.ctx, 'airEvade', this.tankSpeaker, { trackOut: true });
        break;
      }
      case 'engine':
        this.engineFire = true;
        drive.limit = ENGINE_FIRE_SPEED;
        this.smoke.push(fx.attachEmitter(model.root, 'burning', _p.set(0, 2.2, -3), 300));
        this.smoke.push(fx.attachEmitter(model.root, 'smokeTrail', _p.set(0, 2.4, -3.2), 300));
        sys.callout(point, 'ENGINE ON FIRE');
        if (this.tankSpeaker) sayAir(sys.ctx, 'airEvade', this.tankSpeaker, { engineHit: true });
        break;
      case 'turret':
        this.turretJammed = true;
        sys.callout(point, 'TURRET JAMMED');
        if (this.tankSpeaker) sayAir(sys.ctx, 'airEvade', this.tankSpeaker, { turretJam: true });
        break;
    }
  }

  protected destroy(source: string, point: THREE.Vector3): void {
    const { sys, def, model, order } = this;
    this.alive = false;
    this.retired = true;
    if (this.tankSpeaker && !cutAir(sys.ctx, this.tankSpeaker)) {
      sayAir(sys.ctx, 'airDown', this.tankSpeaker, { cookOff: true }, true);
    }
    this.teardown(1.2);
    if (this.rider?.alive) {
      // He was stood over a fuel tank.
      this.rider.pinned = false;
      this.sys.killMan(this.rider, source, this.position);
    }
    const crewPoint = _p.copy(this.position);
    crewPoint.y = this.y + 1;
    if (def.kind === 'tank') this.tankCrew(source);
    else this.crew.spill(crewPoint, source);
    const wreck = new Wreck(sys, model.root, this.releaseColliders(), def.wreck, def.halfWidth, def.halfLength, this.tag);
    sys.ctx.fx.ring(this.position, _up, 0xffa040, def.wreck.blastRadius);
    if (def.kind === 'tank') this.popTurret(wreck);
    sys.fleet.scorch(model.root);
    model.body.rotation.set(0.04, 0, rand(-0.07, 0.07));
    wreck.keep = order.holds;
    sys.bury(this, wreck, source, point);
  }

  /**
   * Cleanly seizes a live ground vehicle (humvee/truck/tank) so TIAMAT can lift it intact overhead
   * and hurl it at a helicopter without leaving ghost colliders, active engines, or stuck crew.
   */
  seizeForThrow(source: string): Wreck | null {
    if (!this.alive || this.retired) return null;
    const { sys, def, model } = this;
    this.alive = false;
    this.retired = true;
    this.teardown(0.15);
    if (this.rider?.alive) {
      this.rider.pinned = false;
      sys.killMan(this.rider, source, this.position);
    }
    const crewPoint = _p.copy(this.position);
    crewPoint.y = this.y + 1;
    if (def.kind === 'tank') this.tankCrew(source);
    else this.crew.spill(crewPoint, source);
    const wreck = new Wreck(sys, model.root, this.releaseColliders(), def.wreck, def.halfWidth, def.halfLength, this.tag, true);
    wreck.setCarried(true);
    sys.retireSeized(this, wreck, source);
    return wreck;
  }

  /** The turret is the part that leaves: sixty kilos of propellant under a lid. */
  private popTurret(wreck: Wreck): void {
    const { sys, model, def, drive } = this;
    const turret = model.turret!;
    const a = this.turretYaw + drive.yaw + rand(-0.8, 0.8);
    turret.getWorldPosition(_p);
    turret.getWorldQuaternion(_q);
    sys.ctx.render.scene.add(turret);
    turret.position.copy(_p);
    turret.quaternion.copy(_q);
    sys.fleet.scorch(turret);
    const part = this.parts.find(x => x.def.turns)!;
    const piece: Flung = {
      mesh: turret,
      velocity: new THREE.Vector3(Math.sin(a) * rand(2.5, 5), def.wreck.hop + rand(9, 13), Math.cos(a) * rand(2.5, 5)),
      spin: new THREE.Vector3(rand(-2.4, 2.4), rand(-1.6, 1.6), rand(-2.4, 2.4)),
      floor: this.y + 0.75,
      collider: part.collider,
      flying: true,
    };
    wreck.fling(piece);
    wreck.colliders.splice(wreck.colliders.indexOf(part.collider), 1);
  }

  private tankCrew(source: string): void {
    const { crew, order, def } = this;
    const on = _p.set(0, 3, 0).applyQuaternion(this.quaternion).add(this.position);
    if (order.crew.length > 0) {
      crew.spill(on, source);
      return;
    }
    const men = new Crew(this.sys, Math.random() < TANK_SURVIVOR ? [def.crew[0]!] : [], null);
    men.spill(on, source);
  }

  private teardown(fade: number): void {
    this.endLay();
    this.engine.stop(fade);
    this.turretLoop?.stop(0.1);
    this.turretLoop = null;
    for (const e of this.smoke) e.stop();
    this.smoke.length = 0;
    if (this.mount) {
      this.sys.guns.put(this.mount.gun);
    }
  }

  /** Becomes the wreck a beat opens on: the one that died before a restart, which the mission still has to climb over. */
  cold(): void {
    const { sys, def, model, order, drive } = this;
    this.alive = false;
    this.retired = true;
    // It never drives, so it never turns to its mark: without this the gate's wreck lies end on, and the gate is not jammed by anything.
    if (!Number.isNaN(order.holdYaw)) {
      drive.yaw = order.holdYaw;
      this.pose(0);
    }
    this.placeColliders();
    this.teardown(0);
    sys.fleet.scorch(model.root);
    const wreck = new Wreck(sys, model.root, this.releaseColliders(), def.wreck, def.halfWidth, def.halfLength, this.tag, true);
    wreck.keep = true;
    sys.keep(wreck);
  }

  /** A mission moved on, or a run ended. Nothing is scored. */
  remove(keepShell = false): void {
    const { sys, model } = this;
    if (this.retired) return;
    this.alive = false;
    this.retired = true;
    this.teardown(0.3);
    this.crew.writeOff();
    if (this.rider?.alive) {
      sys.manager.withdraw(this.rider);
      this.rider = null;
    }
    for (const c of this.releaseColliders()) sys.ctx.physics.world.removeCollider(c, true);
    if (!keepShell) releasePanels(model.root);
    model.root.removeFromParent();
  }
}

/** Guns are built once and go round again, because a Gun is a scene object with two merged meshes in it. */
export class GunRack {
  private readonly free = new Map<string, Gun[]>();

  constructor(private readonly build: (spec: GunSpec) => Gun) {}

  get(spec: GunSpec): Gun {
    return this.free.get(spec.name)?.pop() ?? this.build(spec);
  }

  put(gun: Gun): void {
    gun.hide();
    const name = gun.root.name;
    const list = this.free.get(name);
    if (list) list.push(gun);
    else this.free.set(name, [gun]);
  }
}

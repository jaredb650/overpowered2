/**
 * The spotter drone. When nobody has seen the player for a while, a squad's radio man kneels, puts a small quadcopter on the
 * floor in front of him and sends it up. Out of doors it climbs over the roofs and flies a widening search round where the player
 * was last known; indoors it goes from room to room along the soldiers' own routes, ducks under lintels, slows at a door and looks
 * left and right. What it sees goes to every squad with a living radio man, once a second, for as long as it sees it.
 *
 * It is an off switch the player can shoot: it has 40 health, no weapon, a lamp that shows where it looks and a beep that climbs
 * for 0.8 s before it is sure. Shot down it falls out of the air; kill the man who flies it and it hangs for a moment and drops.
 *
 *   SpotterDrones  who flies one and when; hits; co-op state; the pool (2 in the air, 3 wrecks)
 *   Drone          one drone's mind: search, see, follow, go home, fall
 *   spotterRig.ts  its body, lamp and sound
 *
 * Its hits come by the two roads every weapon takes to things that are not soldiers: `WorldObjects.colliderHitHandler` (rounds,
 * blades, boots, flame, whatever meets a collider) and `VehicleSystem.addExtra` (rockets that land on it, every blast). A round
 * takes both, one straight after the other, so the second is dropped (`twice`).
 *
 * Co-op: the host flies it. Guests draw copies from `rows()` ten times a second and send their hits (net/world/spotter.ts).
 */
import { livelySquads } from '../../core/coop';
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { ALLY_SOURCE } from '../../allies/data';
import { MISSION_ID } from '../../campaign/select';
import { isGuest } from '../../core/coop';
import { CG, type ExplosionKind, type RayHit } from '../../core/contracts';
import type { ExplosionSpec, MissileTarget } from '../../core/gameplay';
import { clamp, damp, dampAngle, rand, smoothstep, TAU, wrapAngle } from '../../core/math';
import type { AiWorld } from '../aiWorld';
import type { Behaviour } from '../brain';
import { ENEMIES } from '../data';
import type { Enemy } from '../Enemy';
import type { ExtraTarget } from '../vehicles';
import type { Outpost } from './index';
import { Route } from './routes';
import { pose, soldierOf, type Soldier } from './soldier';
import type { OutpostSquad } from './squad';
import { DroneRig, HULL_HALF, STAND, type DroneShow } from './spotterRig';

export const SPOTTER = {
  health: 40,
  fromWave: 3,
  /** From this wave on two may be up at once. */
  pairWave: 7,
  /** Seconds without a sighting before one goes up, and of plain contact before it goes home. */
  quiet: 7,
  contact: 12,
  /** Seconds after one is lost, or has come home, before the next. */
  relaunch: 35,
  rest: 12,
  flights: 2,
  spool: 1.2,
  /** Metres a second: searching, crossing from one place to the next, and through a door. */
  search: 5,
  cross: 7,
  door: 2.1,
  /** Metres over the floor indoors, the least it will duck to, and metres over the ground outside. */
  indoor: 2.35,
  duck: 1.05,
  high: 13.5,
  /** Cosine of half of 70 degrees, and how far it can tell a man from a crate. */
  cone: Math.cos((35 * Math.PI) / 180),
  sightLow: 26,
  sightHigh: 45,
  /** Seconds with him in view before it is sure, and out of view before it gives up. */
  lock: 0.8,
  lose: 4,
  tell: 1,
  /** Metres a squad with no radio still hears about it from one that has. */
  shout: 22,
  /** Seconds a drone nobody flies hangs in the air. */
  orphan: 1.5,
  wreck: 14,
  airborne: 2,
  wrecks: 3,
  reward: 50,
} as const;

/** The order is on the wire (`rows`): add at the end only. */
const PHASES = ['off', 'spool', 'search', 'track', 'home', 'orphan', 'fall', 'wreck'] as const;
export type SpotterPhase = (typeof PHASES)[number];
type Layer = 'low' | 'high' | 'down';

/** Set by net/world/spotter.ts. Null alone. */
export interface SpotterLink {
  /** Guest: my hit on the host's drone `id`. */
  hit(id: number, amount: number): void;
  /** Host: whose doing the hit being applied is (a lobby id), or null: the host's own. */
  who(): string | null;
  /** Host: that player brought one down. */
  pay(to: string): void;
}

/** One drone on the wire: [id, phase, x, y, z, vx, vy, vz, yaw, look x, y, z, lock 0..100, has a player 0/1]. */
export type SpotterRow = number[];
export const ROW_LENGTH = 14;

interface Place {
  at: THREE.Vector3;
  sky: boolean;
  /** Longest side, metres: a hall is looked at from another spot each time. */
  size: number;
  seen: boolean;
}

/** A player as the camera reads one. */
interface Quarry {
  position: THREE.Vector3;
  eye: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _t = new THREE.Vector3();
const _was = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** A lintel is a hand thick, so the ceiling is felt this often along the route, and far enough on to be under it in time. */
const DUCK_STEP = 0.2;
const DUCK_AHEAD = 1.7;
const DUCK_BEHIND = 0.5;
/** How hard it can stop, m/s². */
const BRAKES = 11;
const GIVE_UP = 0.9;
/** Seconds of the look round a room, and of one from the air. */
const ROOM_LOOK = 3;
const AIR_LOOK = 1.5;
const RINGS = 6;
const GOLDEN = 2.39996;
const GRAVITY = 16;
/** The player goes through it rather than stand on it: metres from the body at which the hit box steps aside. */
const BODY = 0.62;
/** Rays a second for sight, floors and what is ahead. */
const SIGHT_EVERY = 0.1;
const PROBE_EVERY = 0.1;

/** The men on their knees with one, and the way each has turned to have room for it in front of him. */
const launching = new Map<Enemy, number>();
/** Radians round from the way he faces that he tries for that room, in order. */
const TURNS = [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2, Math.PI] as const;
/** The one behaviour this adds to a man, for as long as he is on his knee with it: above his orders, below what happens to him. */
const LAUNCH: Behaviour = {
  name: 'launchDrone',
  score: e => (launching.has(e) ? 3.6 : 0),
  enter(e) {
    e.mode = 'hold';
    e.face = 'lock';
    pose(e, 'tend');
  },
  think(e) {
    pose(e, 'tend');
  },
  frame(e, _w, dt) {
    e.yaw = wrapAngle(dampAngle(e.yaw, launching.get(e) ?? e.yaw, 9, dt));
  },
  exit(e) {
    pose(e, 'stand');
  },
};

class Drone implements MissileTarget {
  id = 0;
  phase: SpotterPhase = 'off';
  hp = 0;
  op: Soldier | null = null;
  readonly rig: DroneRig;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly look = new THREE.Vector3(0, 0, 1);
  /** MissileTarget: a lock-on goes for the hull. */
  readonly center: THREE.Vector3;
  readonly paintRadius = HULL_HALF + 0.12;
  readonly show: DroneShow = { spin: 0, lock: 0, found: false, lost: false, lamp: false };
  yaw = 0;
  clock = 0;
  /** Seconds since it last had him in view, and when it last told the squads. */
  blindFor = 0;
  private toldAt = 0;
  private readonly lastSeen = new THREE.Vector3();
  private target: Quarry | null = null;
  private inView = false;
  private sightAt = 0;
  private beepAt = 0;

  private layer: Layer = 'low';
  private readonly route = new Route();
  private s = 0;
  private speed = 0;
  private floor = 0;
  /** The height it wants: the least there is room for from just behind it to `DUCK_AHEAD` metres on, felt every `DUCK_STEP` of the route. */
  private duckTo: number = SPOTTER.indoor;
  private readonly heads = new Float32Array(24);
  private felt = 0;
  private probeAt = 0;
  private slow = false;
  private blockedFor = 0;
  private blocked = false;
  /** Metres along the route past which it may not go: what is in the way, less its own hull. */
  private stopAt = Infinity;
  private ground = 0;
  private cruise = 0;
  private hasGoal = false;
  private readonly goal = new THREE.Vector3();
  private goalSky = false;
  /** Out of doors: away from whatever is close beside it, metres a second. */
  private readonly shy = new THREE.Vector3();
  private readonly entry = new THREE.Vector3();
  private hasEntry = false;
  /** Where it last came out under open sky: the way back in. */
  private readonly gate = new THREE.Vector3();
  private hasGate = false;
  private looking = 0;
  private lookYaw = 0;
  private misses = 0;
  private skyAt = 0;
  /** The search: round where the player was last known. */
  private readonly origin = new THREE.Vector3();
  private originSky = false;
  private originAt = -99;
  private atOrigin = false;
  private ring = 0;
  private place: Place | null = null;

  private readonly shove = new THREE.Vector3();
  private readonly shoveVel = new THREE.Vector3();
  private pitch = 0;
  private roll = 0;
  private readonly tip = new THREE.Vector3();
  private readonly tumble = new THREE.Vector3();
  private smokeAt = 0;
  private bounces = 0;
  /** A guest's copy: where the host's last word put it, and how long ago. */
  readonly net = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), look: new THREE.Vector3(0, 0, 1), yaw: 0, lock: 0, age: 0 };

  constructor(private readonly d: SpotterDrones) {
    this.rig = new DroneRig(d.w.ctx);
    this.center = this.rig.center;
  }

  get alive(): boolean {
    return this.phase === 'spool' || this.phase === 'search' || this.phase === 'track' || this.phase === 'home' || this.phase === 'orphan';
  }

  get down(): boolean {
    return this.phase === 'fall' || this.phase === 'wreck';
  }

  // ---- going up -------------------------------------------------------------------------------------------------------

  launch(id: number, op: Soldier): void {
    const { w } = this.d;
    const e = op.e;
    this.begin(id);
    this.op = op;
    this.phase = 'spool';
    _a.copy(e.position).setY(e.position.y + 0.4);
    let room = 0;
    for (const turn of TURNS) {
      const yaw = e.yaw + turn;
      _b.set(Math.sin(yaw), 0, Math.cos(yaw));
      const clear = w.ctx.physics.raycastInto(_a, _b, 1.2, CG.World, _hit) ? _hit.distance : 1.2;
      if (clear <= room + 0.05) continue;
      room = clear;
      this.yaw = wrapAngle(yaw);
      _d.copy(_b);
      if (room >= 1.1) break;
    }
    this.pos.copy(e.position).addScaledVector(_d, Math.max(0.3, Math.min(0.72, room - 0.35)));
    this.floor = e.position.y;
    this.pos.y = this.floor + STAND;
    this.look.copy(_d);
    this.show.lamp = false;
    this.rig.show();
    this.rig.setSolid(true);
    launching.set(e, this.yaw);
    if (!e.behaviours.includes(LAUNCH)) e.behaviours = [LAUNCH, ...e.behaviours];
    e.thinkAt = 0;
    w.ctx.audio.play('reload_mag_in', { position: this.pos, volume: 0.6, pitch: 1.35 });
  }

  /** A clean drone, on the host or on a guest's screen. */
  begin(id: number): void {
    this.id = id;
    this.hp = SPOTTER.health;
    this.op = null;
    this.clock = this.blindFor = this.toldAt = this.sightAt = this.beepAt = this.skyAt = 0;
    this.target = null;
    this.inView = false;
    this.layer = 'low';
    this.route.clear();
    this.s = this.speed = this.probeAt = this.blockedFor = this.misses = this.looking = this.bounces = 0;
    this.duckTo = SPOTTER.indoor;
    this.felt = this.probeAt = 0;
    this.stopAt = Infinity;
    this.blocked = false;
    this.slow = this.blocked = this.hasGoal = this.hasEntry = this.hasGate = this.atOrigin = false;
    this.originAt = -99;
    this.ring = 0;
    this.place = null;
    this.pitch = this.roll = 0;
    this.vel.set(0, 0, 0);
    this.shove.set(0, 0, 0);
    this.shoveVel.set(0, 0, 0);
    this.net.age = 0;
    Object.assign(this.show, { spin: 1, lock: 0, found: false, lost: false, lamp: true });
  }

  off(): void {
    this.release();
    this.phase = 'off';
    this.op = null;
    this.target = null;
    this.rig.hide();
  }

  /** The man on his knee has his hands back. */
  private release(): void {
    const e = this.op?.e;
    if (e) launching.delete(e);
  }

  // ---- one frame ------------------------------------------------------------------------------------------------------

  update(dt: number, now: number): void {
    this.clock += dt;
    _was.copy(this.pos);
    const { op } = this;
    if (this.phase !== 'orphan' && this.alive && (!op || !this.d.flies(op))) this.orphan();
    switch (this.phase) {
      case 'spool': this.spool(dt); break;
      case 'search':
      case 'track':
      case 'home': this.fly(dt, now); break;
      case 'orphan':
        this.pos.y += Math.sin(this.clock * 31) * 0.12 * dt;
        this.vel.multiplyScalar(Math.exp(-4 * dt));
        this.pos.addScaledVector(this.vel, dt);
        if (this.clock >= SPOTTER.orphan) {
          this.fall(false);
          this.d.lost();
        }
        break;
      case 'fall': this.drop(dt); return;
      case 'wreck':
        if (this.clock >= SPOTTER.wreck) this.off();
        return;
      default: return;
    }
    // `fall` may have begun above, and keeps the speed it has.
    if (dt > 0 && this.alive) this.vel.subVectors(this.pos, _was).divideScalar(dt);
    if (this.alive) this.draw(dt);
  }

  private spool(dt: number): void {
    const k = this.clock / SPOTTER.spool;
    // It lightens on its skids before it leaves them.
    this.pos.y = this.floor + STAND + (k > 0.8 ? (k - 0.8) * 0.12 : 0);
    if (this.clock < SPOTTER.spool) return;
    this.release();
    this.phase = 'search';
    this.clock = 0;
    this.show.lamp = true;
    this.ground = this.cruise = this.floor;
    this.d.outpost.comms.say('droneUp', this.op);
  }

  private orphan(): void {
    this.release();
    this.phase = 'orphan';
    this.clock = 0;
    this.show.lost = true;
    this.show.lamp = this.show.found = false;
    this.show.lock = 0;
    this.d.w.ctx.audio.play('electric_zap', { position: this.pos, volume: 0.35, pitch: 1.6 });
  }

  private fly(dt: number, now: number): void {
    if (this.phase === 'home') this.goHome(dt);
    else {
      this.see(dt, now);
      if (this.phase === 'track') this.follow(dt);
      else this.search(dt, now);
    }
    // Landing, or landed: nothing else moves it.
    if (!this.alive || !this.show.lamp) return;
    if (this.layer === 'high') this.soar(dt);
    else if (this.layer === 'down') this.sink(dt);
    else this.creep(dt);
  }

  // ---- seeing ---------------------------------------------------------------------------------------------------------

  /** In the cone, near enough, nothing between: any living player. The camera swings to whoever it catches. */
  private see(dt: number, now: number): void {
    const { d } = this;
    if (now >= this.sightAt) {
      this.sightAt = now + SIGHT_EVERY;
      const best = this.spot();
      this.inView = best !== null;
      if (best) this.target = best;
    }
    const { show } = this;
    if (this.inView && this.target) {
      this.lastSeen.copy(this.target.position);
      this.blindFor = 0;
      show.lock = Math.min(1, show.lock + dt / SPOTTER.lock);
      if (show.lock >= 1 && this.phase === 'search') {
        this.phase = 'track';
        show.found = true;
        this.toldAt = -99;
        this.route.clear();
        this.hasGoal = this.hasEntry = false;
        this.looking = 0;
        d.w.ctx.audio.play('drone_alert', { position: this.pos, volume: 0.8, pitch: 1.3 });
        d.outpost.comms.say('droneFound', this.op);
      }
      if (this.phase === 'track' && now - this.toldAt >= SPOTTER.tell) {
        this.toldAt = now;
        d.tell(this.lastSeen, now);
      }
    } else {
      this.blindFor += dt;
      if (this.phase !== 'track') show.lock = Math.max(0, show.lock - dt);
      else if (this.blindFor >= SPOTTER.lose) {
        this.phase = 'search';
        show.found = false;
        show.lock = 0;
        this.target = null;
        this.startFrom(this.lastSeen, now);
        d.outpost.comms.say('droneLost', this.op);
      }
      if (show.lock <= 0) this.target = null;
    }
    this.beep(now);
  }

  private spot(): Quarry | null {
    const { d } = this;
    const reach = this.layer === 'high' ? SPOTTER.sightHigh : SPOTTER.sightLow;
    let best: Quarry | null = null;
    let bestD = Infinity;
    const n = d.gather();
    for (let i = 0; i < n; i++) {
      const q = d.seen[i]!;
      const range = reach * d.scale[i]!;
      const far = this.rig.eye.distanceTo(q.eye);
      if (far > range || far >= bestD) continue;
      if (!this.clear(q.eye) && !this.clear(_t.copy(q.position).setY(q.position.y + 0.7))) continue;
      best = q;
      bestD = far;
    }
    return best;
  }

  /** In the cone and nothing of the world between the lens and `at`. */
  private clear(at: THREE.Vector3): boolean {
    const { w, outpost } = this.d;
    _d.subVectors(at, this.rig.eye);
    const len = _d.length();
    if (len < 0.5) return true;
    _d.multiplyScalar(1 / len);
    if (_d.dot(this.look) < SPOTTER.cone) return false;
    if (outpost.commander?.smoke?.blocks(this.rig.eye, at)) return false;
    // From the lens itself, or it would see through a door it hangs against; CG.Air passes its own hit box. A man in a cab or a
    // Frame stands behind his own armour: the last metres are his.
    const own = w.player.mount === 'foot' ? 0.12 : 3.2;
    return !w.ctx.physics.raycastInto(this.rig.eye, _d, Math.max(0.05, len - own), CG.World | CG.Air, _hit);
  }

  /** The tell: faster and higher as it makes up its mind, then one a second while it has him. */
  private beep(now: number): void {
    const { lock, found } = this.show;
    if (lock <= 0.02 || now < this.beepAt) return;
    this.beepAt = now + (found ? 1 : 0.26 - lock * 0.17);
    this.d.w.ctx.audio.play('stake_beep', { position: this.pos, volume: found ? 0.3 : 0.45, pitch: found ? 1.9 : 1 + lock * 0.8 });
  }

  // ---- where to look --------------------------------------------------------------------------------------------------

  private startFrom(at: THREE.Vector3, now: number): void {
    this.origin.copy(at);
    this.d.w.ctx.world.nav.nearest(at, 8, this.origin);
    this.originSky = this.d.sky(this.origin);
    this.originAt = now;
    this.atOrigin = false;
    this.ring = 0;
    this.hasGoal = false;
    this.looking = 0;
    this.place = null;
    this.route.clear();
    this.s = 0;
    for (const p of this.d.places) p.seen = false;
  }

  private search(dt: number, now: number): void {
    // Up to a working height before anything else.
    if (this.layer === 'low' && this.route.count === 0 && this.pos.y < this.floor + Math.min(1.3, this.duckTo - 0.1)) return;
    const { intel } = this.d.outpost;
    if (this.originAt < 0) this.startFrom(intel.position, now);
    else if (intel.at > this.originAt + 3 && intel.position.distanceToSquared(this.origin) > 64) this.startFrom(intel.position, now);
    // Something has moved in the picture: it stops and looks.
    if (this.show.lock > 0.02) return;
    if (this.looking > 0) {
      this.looking -= dt;
      if (this.looking <= 0) {
        this.hasGoal = false;
        if (this.place) this.place.seen = true;
        this.place = null;
      }
      return;
    }
    if (!this.hasGoal) this.pick();
    if (this.hasGoal && this.travel()) {
      this.looking = this.layer === 'high' ? AIR_LOOK : ROOM_LOOK;
      this.lookYaw = this.yaw;
      this.misses = 0;
    }
  }

  /** The next place: where he was last known, a widening ring if that is under the sky, then the nearest rooms and lanes not yet seen. */
  private pick(): void {
    const { places, w } = this.d;
    this.place = null;
    this.route.clear();
    this.s = 0;
    this.hasEntry = false;
    if (!this.atOrigin) {
      this.atOrigin = true;
      this.aim(this.origin, this.originSky);
      return;
    }
    if (this.originSky && this.ring < RINGS) {
      const a = this.ring * GOLDEN + this.id;
      const r = 9 + this.ring * 4.5;
      this.ring++;
      const b = w.ctx.world.bounds;
      _a.set(clamp(this.origin.x + Math.sin(a) * r, b.min.x + 3, b.max.x - 3), this.origin.y, clamp(this.origin.z + Math.cos(a) * r, b.min.z + 3, b.max.z - 3));
      this.aim(_a, true);
      return;
    }
    let best: Place | null = null;
    let bestScore = Infinity;
    for (const p of places) {
      if (p.seen) continue;
      const score = p.at.distanceTo(this.origin) + p.at.distanceTo(this.pos) * 0.6 + (p.sky === (this.layer === 'high') ? 0 : 9) + Math.abs(p.at.y - this.pos.y) * (this.layer === 'high' ? 0 : 2);
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (!best) {
      for (const p of places) p.seen = false;
      this.atOrigin = false;
      this.ring = 0;
      return;
    }
    this.place = best;
    _a.copy(best.at);
    if (best.size > 14) {
      const r = best.size * 0.25;
      _a.x += rand(-r, r);
      _a.z += rand(-r, r);
      if (!w.ctx.world.nav.nearest(_a, 4, _a)) _a.copy(best.at);
    }
    this.aim(_a, best.sky);
  }

  private aim(at: THREE.Vector3, sky: boolean): void {
    this.goal.copy(at);
    this.goalSky = sky;
    this.hasGoal = true;
  }

  /** Cannot get there: a shut door, a shutter, no way at all. Another place, and after a few of those a rest. */
  private miss(): void {
    this.hasGoal = this.hasEntry = false;
    this.route.clear();
    this.s = this.blockedFor = 0;
    this.blocked = false;
    if (this.place) this.place.seen = true;
    this.place = null;
    if (++this.misses < 4) return;
    this.misses = 0;
    this.looking = ROOM_LOOK;
    this.lookYaw = this.yaw;
  }

  /** One frame of the way to the goal. True once it is there. */
  private travel(): boolean {
    const { d } = this;
    if (this.layer === 'down') return false;
    if (this.layer === 'high') {
      if (this.goalSky) return this.flat(this.goal) < 2.4;
      if (!this.hasEntry && !this.findEntry()) return false;
      if (this.flat(this.entry) > 0.7) return false;
      this.layer = 'down';
      this.floor = this.entry.y;
      return false;
    }
    if (this.goalSky && d.w.now >= this.skyAt && d.open(this.pos)) {
      this.gate.copy(this.pos).setY(this.floor);
      this.hasGate = true;
      this.layer = 'high';
      this.route.clear();
      return false;
    }
    if (d.w.now >= this.skyAt) this.skyAt = d.w.now + 0.25;
    if (this.route.count === 0) {
      if (!d.outpost.takeRoute()) return false;
      _a.copy(this.pos).setY(this.floor);
      this.s = 0;
      this.felt = this.probeAt = 0;
      this.stopAt = Infinity;
      this.blocked = false;
      if (!d.outpost.routes.find(_a, this.goal, this.route)) {
        this.miss();
        return false;
      }
    }
    if (this.blockedFor > GIVE_UP) {
      this.miss();
      return false;
    }
    if (this.s < this.route.length - 0.1) return false;
    if (this.flat(this.goal) > 2.5) {
      // The route was cut short (routes.ts MAX_POINTS): ask again from here.
      this.route.clear();
      return false;
    }
    return true;
  }

  /** From the air to somewhere under a roof: a floor under open sky with a way in from it. */
  private findEntry(): boolean {
    const { d } = this;
    const { nav } = d.w.ctx.world;
    if (!d.outpost.takeRoute()) return false;
    for (let i = 0; i < 3; i++) {
      if (i === 0) {
        if (!this.hasGate) continue;
        _a.copy(this.gate);
      } else if (i === 1) _a.copy(this.pos).setY(d.surface(this.pos.x, this.pos.z, this.pos.y));
      else if (this.op) _a.copy(this.op.e.position);
      if (Number.isNaN(_a.y) || !nav.nearest(_a, 6, _a) || !d.open(_a) || !d.outpost.routes.find(_a, this.goal, this.route)) continue;
      this.route.clear();
      this.entry.copy(_a);
      return this.hasEntry = true;
    }
    this.miss();
    return false;
  }

  private flat(at: THREE.Vector3): number {
    return Math.hypot(at.x - this.pos.x, at.z - this.pos.z);
  }

  // ---- having him -----------------------------------------------------------------------------------------------------

  private follow(_dt: number): void {
    const { d } = this;
    if (this.layer === 'down') return;
    const far = this.flat(this.lastSeen);
    if (this.layer === 'high') {
      // Round him, never over him.
      const a = Math.atan2(this.pos.x - this.lastSeen.x, this.pos.z - this.lastSeen.z) + 0.55;
      this.goal.set(this.lastSeen.x + Math.sin(a) * 10, this.lastSeen.y, this.lastSeen.z + Math.cos(a) * 10);
      return;
    }
    if (far > 14 && this.d.w.now >= this.skyAt && d.open(this.pos) && d.sky(this.lastSeen)) {
      this.gate.copy(this.pos).setY(this.floor);
      this.hasGate = true;
      this.layer = 'high';
      this.route.clear();
      return;
    }
    // Indoors it hangs back in the room with him, and comes after him when he leaves it.
    if (this.inView ? far < 8 : this.blockedFor > GIVE_UP) {
      if (this.route.count > 0) this.route.clear();
      this.s = this.blockedFor = 0;
      return;
    }
    if (this.route.count > 0 && this.s < this.route.length - 0.2 && this.goal.distanceToSquared(this.lastSeen) < 9) return;
    if (!d.outpost.takeRoute()) return;
    this.goal.copy(this.lastSeen);
    _a.copy(this.pos).setY(this.floor);
    this.s = 0;
    this.felt = this.probeAt = 0;
    this.stopAt = Infinity;
    this.blocked = false;
    d.outpost.routes.find(_a, this.goal, this.route);
  }

  // ---- home -----------------------------------------------------------------------------------------------------------

  recall(): void {
    if (this.phase !== 'search' && this.phase !== 'track') return;
    this.phase = 'home';
    this.clock = 0;
    this.show.found = false;
    this.show.lock = 0;
    this.target = null;
    this.route.clear();
    this.s = this.blockedFor = this.looking = 0;
    this.hasEntry = false;
    this.hasGoal = false;
  }

  private goHome(dt: number): void {
    const { d, op } = this;
    if (!op) return;
    if (this.show.lamp && this.layer === 'low' && this.flat(op.e.position) < 1.4 || this.clock > 25) {
      // Down at his feet, and into its pouch.
      this.show.lamp = false;
      this.route.clear();
      this.layer = 'low';
    }
    if (!this.show.lamp) {
      // Its last hand's breadth it goes by the floor it has already found.
      const under = this.pos.y > this.floor + 0.5 ? d.surface(this.pos.x, this.pos.z, this.pos.y) : NaN;
      const floor = Number.isNaN(under) ? this.floor : under;
      this.floor = floor;
      this.pos.y = Math.max(floor + STAND, this.pos.y - Math.min(1.7, 0.35 + (this.pos.y - floor) * 1.6) * dt);
      if (this.pos.y > floor + STAND + 0.01) return;
      this.show.spin = 0;
      this.blindFor += dt;
      if (this.blindFor > 0.9) d.landed(this);
      return;
    }
    this.blindFor = 0;
    if (!this.hasGoal || (this.route.count === 0 && this.goal.distanceToSquared(op.e.position) > 9)) this.aim(op.e.position, d.sky(op.e.position) && this.layer === 'high' && this.flat(op.e.position) > 3);
    if (this.goalSky && this.layer === 'high' && this.flat(this.goal) < 1.2) {
      this.entry.copy(this.goal);
      this.layer = 'down';
      this.floor = this.goal.y;
      this.goalSky = false;
      return;
    }
    if (this.travel()) this.hasGoal = false;
  }

  // ---- flying ---------------------------------------------------------------------------------------------------------

  /** Indoors: along the soldiers' route, under what hangs over it, never off its line. */
  private creep(dt: number): void {
    const { route, d } = this;
    const moving = route.count > 0 && this.s < route.length && this.looking <= 0 && !(this.phase === 'search' && this.show.lock > 0.02);
    let want = 0;
    if (moving) {
      this.probeAt -= dt;
      if (this.probeAt <= 0) {
        this.probeAt = PROBE_EVERY;
        this.feelAhead();
        this.slow = this.duckTo < SPOTTER.indoor - 0.2 || d.atDoor(this.pos);
      }
      const left = route.length - this.s;
      want = this.slow ? SPOTTER.door : this.phase === 'home' ? SPOTTER.cross : SPOTTER.search;
      want = Math.min(want, 0.4 + Math.sqrt(2 * 5 * Math.max(0, left)));
      route.pointAt(this.s + 1, _p);
      const turn = Math.abs(wrapAngle(Math.atan2(_p.x - this.pos.x, _p.z - this.pos.z) - this.yaw));
      if (turn > 0.4) want *= clamp(1.35 - turn, 0.12, 1);
      if (this.blocked) want = 0;
    } else if (route.count === 0) {
      // Hanging still: what is over it now is what counts.
      this.probeAt -= dt;
      if (this.probeAt <= 0) {
        this.probeAt = PROBE_EVERY * 4;
        this.duckTo = this.headroom(this.pos.x, this.floor, this.pos.z, true);
      }
    }
    this.blockedFor = this.blocked && moving ? this.blockedFor + dt : 0;
    const rate = want > this.speed ? 5 : BRAKES;
    this.speed += clamp(want - this.speed, -rate * dt, rate * dt);
    if (route.count > 0) {
      this.s = Math.max(this.s, Math.min(route.length, this.stopAt, this.s + this.speed * dt));
      // The corner is cut by a hand's breadth, as a drone would and a grid would not.
      route.pointAt(Math.max(0, this.s - 0.28), _a);
      route.pointAt(Math.min(route.length, this.s + 0.28), _b);
      route.pointAt(this.s, _p);
      _t.copy(_a).add(_b).add(_p).multiplyScalar(1 / 3);
      const dx = _t.x - this.pos.x, dz = _t.z - this.pos.z;
      const far = Math.hypot(dx, dz);
      const step = Math.min(far, (this.speed + 1.5) * dt);
      if (far > 1e-4) {
        this.pos.x += (dx / far) * step;
        this.pos.z += (dz / far) * step;
      }
      this.floor = _t.y;
    }
    const y = this.floor + this.duckTo;
    const rise = clamp((y - this.pos.y) * 5, -4.5, this.speed > 1 ? 3 : 2.1);
    this.pos.y += rise * dt;
  }

  /** What is over the way ahead, and in it. */
  private feelAhead(): void {
    const { route, d } = this;
    const { physics } = d.w.ctx;
    const { heads } = this;
    // The first of a route starts clear of its own hull; before that it goes by the height it already had.
    const from = Math.max(this.felt, Math.ceil((this.s + HULL_HALF * 1.6) / DUCK_STEP));
    if (this.felt === 0) heads.fill(this.duckTo);
    const to = Math.floor(Math.min(route.length, this.s + DUCK_AHEAD) / DUCK_STEP);
    for (let n = from; n <= to; n++) {
      route.pointAt(n * DUCK_STEP, _p);
      heads[n % heads.length] = this.headroom(_p.x, _p.y, _p.z, false);
    }
    this.felt = Math.max(this.felt, to + 1);
    let low: number = SPOTTER.indoor;
    for (let n = Math.max(0, Math.floor((this.s - DUCK_BEHIND) / DUCK_STEP)); n <= to; n++) low = Math.min(low, heads[n % heads.length]!);
    this.duckTo = low;

    // As far as it needs to stop in, from its own middle, so that nothing thin can end up inside it unseen. The first ray passes its
    // hit box and small hanging things (CG.Air); the second, from the hull's edge, meets those too.
    const need = (this.speed * this.speed) / (2 * BRAKES) + this.speed * PROBE_EVERY + HULL_HALF + 0.3;
    route.pointAt(Math.min(route.length, this.s + Math.max(0.6, need)), _p);
    _d.set(_p.x - this.pos.x, 0, _p.z - this.pos.z);
    const len = _d.length();
    this.blocked = false;
    this.stopAt = Infinity;
    if (len < 0.3) return;
    _d.multiplyScalar(1 / len);
    // At the height it will have there: the lintel it is about to go under is not a wall.
    const y = Math.min(this.pos.y, this.floor + this.duckTo);
    const edge = HULL_HALF * 1.45;
    for (let k = 0; k < 2 && !this.blocked; k++) {
      const from = k === 0 ? 0 : edge;
      _a.copy(this.pos).setY(y).addScaledVector(_d, from);
      const reach = Math.max(len, HULL_HALF + 0.15) - from;
      if (reach <= 0.05 || !physics.raycastInto(_a, _d, reach, k === 0 ? CG.World | CG.Air : CG.World, _hit) || Math.abs(_hit.normal.y) > 0.6) continue;
      this.blocked = true;
      this.stopAt = this.s + Math.max(0, from + _hit.distance - HULL_HALF - 0.12);
    }
  }

  /** The height to fly at over this floor. `own`: from inside its own column, so its hull is left out by starting over it. */
  private headroom(x: number, y: number, z: number, own: boolean): number {
    const from = own ? Math.max(y + 0.9, this.pos.y + 0.16) : y + 0.9;
    _b.set(x, from, z);
    const met = this.d.w.ctx.physics.raycastInto(_b, UP, 2.4, CG.World, _hit);
    // Starting inside something: a shut door across the way, which is no ceiling. `blocked` is what stops it there.
    const room = met && _hit.distance > 0.03 ? from - y + _hit.distance : Infinity;
    return clamp(room - 0.36, SPOTTER.duck, SPOTTER.indoor);
  }

  /** Over the roofs. It climbs before it goes anywhere, and goes over what is in the way. */
  private soar(dt: number): void {
    const { d } = this;
    this.probeAt -= dt;
    if (this.probeAt <= 0) {
      this.probeAt = PROBE_EVERY * 1.5;
      let top = -Infinity;
      for (let k = 0; k < 3; k++) {
        const y = d.surface(this.pos.x + this.vel.x * k, this.pos.z + this.vel.z * k, Math.max(this.pos.y, this.ground + SPOTTER.high) + 24);
        if (y > top) top = y;
      }
      this.ground = this.originAt < 0 ? this.floor : this.origin.y;
      this.cruise = Math.max(this.ground + SPOTTER.high, top + 5);
      const v = Math.hypot(this.vel.x, this.vel.z);
      this.blocked = false;
      if (v > 0.5) {
        _d.set(this.vel.x / v, 0, this.vel.z / v);
        _a.copy(this.pos).addScaledVector(_d, HULL_HALF * 1.45);
        this.blocked = d.w.ctx.physics.raycastInto(_a, _d, 2 + v, CG.World | CG.Air, _hit);
      }
      // A wall or a mast beside it: it gives way.
      this.shy.set(0, 0, 0);
      for (let k = 0; k < 6; k++) {
        const a = (k * TAU) / 6 + this.clock;
        _d.set(Math.sin(a), 0, Math.cos(a));
        if (d.w.ctx.physics.raycastInto(this.pos, _d, 1.6, CG.World | CG.Air, _hit)) this.shy.addScaledVector(_hit.normal, (1.6 - _hit.distance) * 3.5);
      }
    }
    const top = this.blocked ? this.pos.y + 6 : this.cruise;
    const vy = clamp((top - this.pos.y) * 1.4, -3.5, 5.5);
    let want = 0;
    const to = this.hasEntry ? this.entry : this.goal;
    if ((this.hasGoal || this.phase === 'track') && this.looking <= 0) {
      const far = this.flat(to);
      if (far > 0.05) {
        want = far > 22 ? SPOTTER.cross : SPOTTER.search;
        want = Math.min(want, Math.sqrt(2 * 3.5 * Math.max(0, far - 0.2)));
        // Still low: up first.
        want *= smoothstep(this.cruise - 8, this.cruise - 3, this.pos.y);
        if (this.blocked) want = 0;
        _d.set((to.x - this.pos.x) / far, 0, (to.z - this.pos.z) / far).multiplyScalar(want);
      } else _d.set(0, 0, 0);
    } else _d.set(0, 0, 0);
    _d.x += this.shy.x;
    _d.z += this.shy.z;
    const pull = Math.min(1, (this.blocked || this.shy.lengthSq() > 0 ? 9 : 2.6) * dt);
    this.vel.x += (_d.x - this.vel.x) * pull;
    this.vel.z += (_d.z - this.vel.z) * pull;
    this.vel.y += (vy - this.vel.y) * Math.min(1, 4 * dt);
    this.pos.addScaledVector(this.vel, dt);
    this.floor = this.ground;
    this.speed = Math.hypot(this.vel.x, this.vel.z);
  }

  /** Straight down onto a floor it has seen the sky from. */
  private sink(dt: number): void {
    const stop = this.floor + SPOTTER.indoor;
    this.pos.x = damp(this.pos.x, this.entry.x, 3, dt);
    this.pos.z = damp(this.pos.z, this.entry.z, 3, dt);
    this.pos.y -= clamp((this.pos.y - stop) * 1.6, 0.4, 5) * dt;
    if (this.pos.y > stop + 0.06) return;
    this.layer = 'low';
    this.speed = this.s = 0;
    this.duckTo = SPOTTER.indoor;
    this.route.clear();
    this.hasEntry = false;
  }

  // ---- the body -------------------------------------------------------------------------------------------------------

  /** Where the camera points, how it leans, and the lot of it drawn. */
  private draw(dt: number): void {
    const { look, show } = this;
    if (this.phase === 'spool' || !show.lamp) _t.set(Math.sin(this.yaw), -0.05, Math.cos(this.yaw)).normalize();
    else if (this.target && show.lock > 0) _t.set(this.target.eye.x, this.target.eye.y - 0.35, this.target.eye.z).sub(this.rig.eye).normalize();
    else {
      let yaw = this.yaw, tilt: number;
      if (this.layer === 'high') {
        yaw += Math.sin(this.clock * 1.15) * 0.95;
        tilt = -0.92 + Math.sin(this.clock * 0.7) * 0.22;
      } else {
        yaw += Math.sin(this.clock * 1.9) * (this.looking > 0 ? 0.25 : 0.34);
        tilt = -0.24 + Math.sin(this.clock * 1.3) * 0.08;
      }
      _t.set(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt));
    }
    look.lerp(_t, 1 - Math.exp(-(show.lock > 0 ? 9 : 5) * dt)).normalize();

    // It faces the way it goes; in a room it turns left, then right; with a man in view it faces him.
    let face = this.yaw, rate = 3.4;
    if (this.target && show.lock > 0) face = Math.atan2(this.target.position.x - this.pos.x, this.target.position.z - this.pos.z);
    else if (this.looking > 0 && this.layer !== 'high') {
      const k = 1 - this.looking / ROOM_LOOK;
      face = this.lookYaw + Math.sin(k * TAU) * 1.9;
      rate = 6;
    } else if (this.layer === 'low' && this.route.count > 0) {
      this.route.pointAt(this.s + 1, _p);
      if (Math.hypot(_p.x - this.pos.x, _p.z - this.pos.z) > 0.15) face = Math.atan2(_p.x - this.pos.x, _p.z - this.pos.z);
      rate = 5;
    } else if (this.layer === 'high' && this.speed > 0.8) face = Math.atan2(this.vel.x, this.vel.z);
    this.yaw = wrapAngle(dampAngle(this.yaw, face, rate, dt));
    this.body(dt);
  }

  /** Lean from its speed, the lurch of a hit, and the rig put there. */
  private body(dt: number): void {
    const { vel, shove, shoveVel, show } = this;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const ahead = vel.x * s + vel.z * c, left = vel.x * c - vel.z * s;
    this.pitch = damp(this.pitch, clamp(ahead * 0.055, -0.42, 0.42), 6, dt);
    this.roll = damp(this.roll, clamp(-left * 0.06, -0.4, 0.4), 6, dt);
    shoveVel.addScaledVector(shove, -90 * dt).multiplyScalar(Math.exp(-7 * dt));
    shove.addScaledVector(shoveVel, dt);
    const flying = show.spin > 0 && this.phase !== 'spool';
    _p.copy(this.pos).add(shove);
    if (flying) _p.y += Math.sin(this.clock * 2.3 + this.id) * 0.018;
    const wild = this.phase === 'orphan' ? Math.sin(this.clock * 19) * 0.14 : 0;
    this.rig.setSolid(this.hittable && !this.d.bodyAt(_p, BODY));
    this.rig.pose(_p, this.yaw, this.pitch + shoveVel.z * 0.09 + wild, this.roll - shoveVel.x * 0.09 + wild * 0.7, this.look, show, dt);
  }

  private get hittable(): boolean {
    return this.alive;
  }

  /** A round went home: sparks, and it is thrown about in the air. */
  jolt(from: THREE.Vector3 | null, hard: number): void {
    const { fx } = this.d.w.ctx;
    _d.set(rand(-1, 1), rand(-0.2, 0.6), rand(-1, 1));
    if (from) _d.subVectors(this.center, from).normalize().addScaledVector(UP, 0.2);
    this.shoveVel.addScaledVector(_d, clamp(0.6 + hard * 0.05, 0.6, 2.6));
    _a.copy(this.center).addScaledVector(_d, -0.12);
    fx.sparks(_a, _d.negate(), 7, 0xffd9a0);
  }

  // ---- coming down ----------------------------------------------------------------------------------------------------

  /** Out of the air. `shot`: something hit it; else its man is gone and it simply stops. */
  fall(shot: boolean): void {
    const { audio, fx } = this.d.w.ctx;
    this.release();
    this.phase = 'fall';
    this.clock = this.smokeAt = this.bounces = 0;
    this.target = null;
    this.show.spin = 0;
    this.show.lamp = this.show.found = false;
    this.rig.dark();
    this.rig.quiet(0.12);
    this.rig.setSolid(false);
    this.pos.add(this.shove);
    this.shove.set(0, 0, 0);
    this.tip.set(this.pitch, this.yaw, this.roll);
    this.vel.x += shot ? this.shoveVel.x * 1.4 : 0;
    this.vel.z += shot ? this.shoveVel.z * 1.4 : 0;
    this.vel.y = shot ? 1.6 : 0;
    this.tumble.set(rand(4, 8) * (Math.random() < 0.5 ? -1 : 1), rand(-6, 6), rand(4, 8) * (Math.random() < 0.5 ? -1 : 1)).multiplyScalar(shot ? 1 : 0.45);
    if (!shot) return;
    fx.sparks(this.pos, UP, 26, 0xffc070);
    fx.smoke(this.pos, 0x2a2c30, 0.5, 1.1);
    audio.play('electric_zap', { position: this.pos, volume: 0.6, pitch: 1.35 });
    audio.play('metal_clang', { position: this.pos, volume: 0.5, pitch: 1.7 });
  }

  /** Tumbling, bouncing, still. Its own few lines of motion: a rigid body for one plastic toy would be the dearest thing in the room. */
  drop(dt: number): void {
    if (dt <= 0) return;
    const { audio, fx, physics } = this.d.w.ctx;
    const { vel, pos, tip, tumble } = this;
    vel.y -= GRAVITY * dt;
    vel.x *= Math.exp(-0.35 * dt);
    vel.z *= Math.exp(-0.35 * dt);
    this.smokeAt -= dt;
    if (this.smokeAt <= 0 && this.bounces === 0) {
      this.smokeAt = 0.06;
      fx.smoke(pos, 0x3a3d42, 0.22, 0.7);
    }
    const v = vel.length();
    _d.copy(vel).multiplyScalar(1 / Math.max(v, 1e-4));
    if (physics.raycastInto(pos, _d, v * dt + 0.09, CG.World, _hit)) {
      const into = -vel.dot(_hit.normal);
      pos.copy(_hit.point).addScaledVector(_hit.normal, 0.09);
      vel.addScaledVector(_hit.normal, into * 1.36).multiplyScalar(0.68);
      tumble.multiplyScalar(0.55).set(tumble.x + rand(-2, 2), tumble.y, tumble.z + rand(-2, 2));
      if (this.bounces === 0) {
        fx.sparks(_hit.point, _hit.normal, 22, 0xffb060);
        fx.smoke(pos, 0x24262a, 0.75, 1.6);
        audio.play('drone_crash', { position: pos, volume: 0.6, pitch: 1.45 });
      } else if (into > 1.2) {
        fx.sparks(_hit.point, _hit.normal, 5, 0xffb060);
        audio.play('metal_clang', { position: pos, volume: clamp(into * 0.09, 0.1, 0.4), pitch: 1.9 });
      }
      this.bounces++;
      if ((_hit.normal.y > 0.6 && Math.abs(into) < 1.1) || this.bounces > 14) return this.rest(_hit.normal);
    } else pos.addScaledVector(vel, dt);
    // Out of the world: gone.
    if (this.clock > 8 || pos.y < this.d.w.ctx.world.bounds.min.y - 20) return this.off();
    tip.addScaledVector(tumble, dt);
    this.rig.pose(pos, tip.y, tip.x, tip.z, this.look, this.show, dt);
  }

  /** On the floor, on its belly or its back, one arm up on what is left of a skid. */
  private rest(normal: THREE.Vector3): void {
    const back = Math.cos(this.tip.x) * Math.cos(this.tip.z) < 0;
    this.phase = 'wreck';
    this.clock = 0;
    this.vel.set(0, 0, 0);
    this.pos.y += back ? -0.035 : 0.005;
    // Upside down is half a turn of roll; either way it lies a few degrees off true, tipped with the ground.
    this.tip.set(0.16 - normal.z * 0.5, this.tip.y, (back ? Math.PI : 0) - 0.13 + normal.x * 0.5);
    this.rig.pose(this.pos, this.tip.y, this.tip.x, this.tip.z, this.look, this.show, 0.016);
  }

  // ---- a guest's copy -------------------------------------------------------------------------------------------------

  /** The host's word on it. */
  hear(row: SpotterRow): void {
    const phase = PHASES[row[1]!] ?? 'off';
    const { net } = this;
    net.pos.set(row[2]!, row[3]!, row[4]!);
    net.vel.set(row[5]!, row[6]!, row[7]!);
    net.yaw = row[8]!;
    net.look.set(row[9]!, row[10]!, row[11]!);
    net.lock = row[12]! / 100;
    net.age = 0;
    const found = row[13] === 1;
    const was = this.phase;
    if (this.down) return;
    if (was === 'off') {
      this.pos.copy(net.pos);
      this.vel.copy(net.vel);
      this.yaw = net.yaw;
      this.look.copy(net.look);
      this.rig.show();
      if (phase === 'wreck') {
        // It was down before this player came.
        this.show.spin = 0;
        this.rig.dark();
        this.tip.set(0, net.yaw, 0);
        this.pos.y -= 0.005;
        this.rest(UP);
        return;
      }
    }
    if (phase === 'fall' || phase === 'wreck') {
      this.vel.copy(net.vel);
      this.fall(was !== 'orphan');
      return;
    }
    if (found && !this.show.found) this.d.w.ctx.audio.play('drone_alert', { position: this.pos, volume: 0.8, pitch: 1.3 });
    if (phase === 'orphan' && was !== 'orphan') this.clock = 0;
    this.phase = phase;
    this.show.found = found;
    this.show.lost = phase === 'orphan';
    this.show.lamp = phase === 'search' || phase === 'track' || phase === 'home';
    this.show.spin = 1;
  }

  /** A guest's frame: after the host's drone, smoothed, with the same lamp, lean, beep and sound. */
  mirror(dt: number, now: number): void {
    this.clock += dt;
    if (this.phase === 'fall') return this.drop(dt);
    if (this.phase === 'wreck') {
      if (this.clock >= SPOTTER.wreck) this.off();
      return;
    }
    if (this.phase === 'off') return;
    const { net } = this;
    net.age += dt;
    _was.copy(this.pos);
    _t.copy(net.pos).addScaledVector(net.vel, Math.min(net.age, 0.25));
    if (_t.distanceToSquared(this.pos) > 36) this.pos.copy(_t);
    else this.pos.lerp(_t, 1 - Math.exp(-12 * dt));
    if (dt > 0) this.vel.lerp(_t.subVectors(this.pos, _was).divideScalar(dt), Math.min(1, 10 * dt));
    this.yaw = wrapAngle(dampAngle(this.yaw, net.yaw, 10, dt));
    this.look.lerp(net.look, 1 - Math.exp(-12 * dt)).normalize();
    this.show.lock = damp(this.show.lock, net.lock, 14, dt);
    this.beep(now);
    this.body(dt);
  }

  row(): SpotterRow {
    const { pos, vel, look } = this;
    return [this.id, PHASES.indexOf(this.phase), r2(pos.x), r2(pos.y), r2(pos.z), r2(vel.x), r2(vel.y), r2(vel.z), r2(this.yaw),
      r2(look.x), r2(look.y), r2(look.z), Math.round(this.show.lock * 100), this.show.found ? 1 : 0];
  }
}

export class SpotterDrones implements ExtraTarget {
  readonly w: AiWorld;
  /** Off in missions unless the mission turns it on. */
  enabled = !MISSION_ID;
  /** Co-op. */
  link: SpotterLink | null = null;
  readonly places: Place[] = [];
  /** The players worth looking for this frame, and how far each can be seen (1; less for a cloaked one). Filled by `gather`. */
  readonly seen: Quarry[] = [];
  readonly scale: number[] = [];
  private readonly drones: Drone[] = [];
  private readonly flown = new Map<number, number>();
  private serial = 0;
  private thinkAt = 0;
  private readyAt = 0;
  private quietSince = -1;
  private contactSince = -1;
  private plugged = false;
  private previousHit: ((collider: RAPIER.Collider, amount: number, source: string) => boolean) | null = null;
  private markAt = 0;
  /** `twice`: hits taken this frame by the first of the two roads, waiting for the second to be dropped. */
  private twiceAt = -1;
  private byCollider = 0;
  private byRound = 0;

  constructor(readonly outpost: Outpost) {
    this.w = outpost.w;
  }

  // ---- what Command wants to know --------------------------------------------------------------------------------------

  /** One is in the air, or on its way up. */
  get active(): boolean {
    for (const d of this.drones) if (d.alive) return true;
    return false;
  }

  /** Someone could still fly one, now or once the last one has been replaced. */
  get canFind(): boolean {
    if (!this.allowed) return false;
    for (const q of this.outpost.squads) if (this.pilotOf(q)) return true;
    return false;
  }

  /** For the lab and the proofs: every drone and wreck there is. */
  get all(): readonly Drone[] {
    return this.drones;
  }

  private get wave(): number {
    return Math.max(this.outpost.waves?.wave ?? 0, this.w.ctx.waves?.wave ?? 0);
  }

  private get allowed(): boolean {
    const o = this.outpost;
    return this.enabled && !o.isStealthMode && livelySquads(o.w?.ctx) && (!!MISSION_ID || this.wave >= SPOTTER.fromWave);
  }

  /** The man on the radio keeps it in the air: alive, on his feet, his nerve whole. */
  flies(s: Soldier): boolean {
    return s.e.alive && soldierOf(s.e) === s && s.fighting && !s.surrendered && s.state !== 'broken';
  }

  /** A squad's radio man, if he has a drone left to fly. */
  private pilotOf(q: OutpostSquad): Soldier | null {
    const s = q.radioman;
    if (!s || q.directed || q.eliteTeam || s.elite || !this.flies(s) || (this.flown.get(s.e.uid) ?? 0) >= SPOTTER.flights) return null;
    for (const d of this.drones) if (d.op === s && d.alive) return null;
    return s;
  }

  /** Can he take his hands off his rifle for a second? */
  private free(s: Soldier): boolean {
    const now = this.w.now;
    const e = s.e;
    return s.state !== 'panicked' && !s.sees && now - s.hitAt > 3 && e.pressure < 0.15 && !(e.stagger > 0) && !e.airborne && !e.pinned && e.maim.arms > 0
      && s.reloadUntil <= now && !s.patient && !s.throwKind && !s.injuries.concussed(now);
  }

  // ---- frame ------------------------------------------------------------------------------------------------------------

  update(dt: number, now: number): void {
    if (isGuest(this.w.ctx)) return;
    if (now >= this.thinkAt) {
      this.thinkAt = now + 0.25;
      this.command(now);
    }
    for (const d of this.drones) if (d.phase !== 'off') d.update(dt, now);
    this.plug();
  }

  /** When one goes up and when they come home. */
  private command(now: number): void {
    const o = this.outpost;
    let seenAt = -99, fighters = 0;
    for (const q of o.squads) {
      if (q.seenAt > seenAt) seenAt = q.seenAt;
      fighters += q.fighters();
    }
    if (fighters === 0) {
      this.quietSince = this.contactSince = -1;
      for (const d of this.drones) d.recall();
      return;
    }
    if (now - seenAt < 1.5) {
      this.quietSince = -1;
      if (this.contactSince < 0) this.contactSince = now;
      if (now - this.contactSince >= SPOTTER.contact) for (const d of this.drones) d.recall();
      return;
    }
    this.contactSince = -1;
    if (this.quietSince < 0) this.quietSince = Math.max(seenAt, now - 1.5);
    if (now - this.quietSince < SPOTTER.quiet || now < this.readyAt || o.intel.at < 0 || !this.allowed) return;
    let up = 0;
    for (const d of this.drones) if (d.alive) up++;
    if (up >= (this.wave >= SPOTTER.pairWave ? SPOTTER.airborne : 1)) return;
    let best: Soldier | null = null, bestD = Infinity;
    for (const q of o.squads) {
      const s = this.pilotOf(q);
      if (!s || !this.free(s)) continue;
      const far = s.e.position.distanceToSquared(o.intel.position);
      if (far < bestD) {
        bestD = far;
        best = s;
      }
    }
    if (best) this.send(best);
  }

  /** The lab's button, and a script's: one goes up now, from the best man there is, whatever the wave. False with nobody to fly it. */
  launchNow(): boolean {
    if (isGuest(this.w.ctx)) return false;
    const { squads, soldiers, intel } = this.outpost;
    let man: Soldier | null = null;
    for (const q of squads) man ??= this.pilotOf(q);
    for (const s of soldiers) if (!s.elite && this.flies(s) && !this.drones.some(d => d.alive && d.op === s)) man ??= s;
    if (!man) return false;
    if (intel.at < 0) intel.report(this.w.player.position, this.w.now, false);
    return this.send(man);
  }

  private send(s: Soldier): boolean {
    const d = this.take();
    if (!d) return false;
    this.survey();
    this.flown.set(s.e.uid, (this.flown.get(s.e.uid) ?? 0) + 1);
    // Two do not go up on the same breath.
    this.readyAt = Math.max(this.readyAt, this.w.now + 5);
    d.launch(++this.serial, s);
    this.plug();
    return true;
  }

  /** A body for a new flight: a spare one, or the oldest wreck. */
  private take(): Drone | null {
    let up = 0, spare: Drone | null = null, oldest: Drone | null = null;
    for (const d of this.drones) {
      if (d.alive) up++;
      else if (d.phase === 'off') spare ??= d;
      else if (!oldest || d.clock > oldest.clock) oldest = d;
    }
    if (up >= SPOTTER.airborne) return null;
    if (spare) return spare;
    if (this.drones.length < SPOTTER.airborne + SPOTTER.wrecks) {
      const d = new Drone(this);
      this.drones.push(d);
      return d;
    }
    oldest?.off();
    return oldest;
  }

  /** One body built with the map, so the first launch of a run costs no frame. */
  prepare(): void {
    if (this.enabled && this.drones.length === 0 && this.w.ctx.render?.scene) this.drones.push(new Drone(this));
  }

  reset(): void {
    for (const d of this.drones) d.off();
    launching.clear();
    this.flown.clear();
    this.places.length = 0;
    this.thinkAt = this.readyAt = 0;
    this.quietSince = this.contactSince = -1;
    this.plug();
  }

  /** A man has left the roster: his drone is told at once, not on its next look. */
  onDetach(s: Soldier): void {
    launching.delete(s.e);
    const list = s.e.behaviours;
    if (list?.includes(LAUNCH)) s.e.behaviours = list.filter(b => b !== LAUNCH);
  }

  // ---- what a drone asks ------------------------------------------------------------------------------------------------

  /** Every living player it could see: none who is a ghost, and a cloaked one only from near. */
  gather(): number {
    const { w, outpost, seen, scale } = this;
    let n = 0;
    const crowd = outpost.crowd?.players();
    if (!crowd) {
      const cloak = (w.ctx.player as { stealthScale?: number }).stealthScale ?? 1;
      if (w.player.alive && !w.player.ghost && cloak > 0) {
        seen[n] = w.player;
        scale[n++] = cloak;
      }
    } else for (let i = 0; i < crowd.length; i++) {
      const p = crowd[i]!.player;
      const cloak = (p as { stealthScale?: number }).stealthScale ?? 1;
      if (!p.alive || cloak <= 0 || w.ctx.coop?.world?.ghosted(p)) continue;
      seen[n] = crowd[i]!.own ? w.player : p;
      scale[n++] = cloak;
    }
    seen.length = scale.length = n;
    return n;
  }

  /** What a drone sees goes on the net: every squad with a radio man hears it, and one with none only from a neighbour that has. */
  tell(at: THREE.Vector3, now: number): void {
    const o = this.outpost;
    _a.copy(at).setY(at.y + 1);
    o.intel.report(_a, now, true);
    const reach = SPOTTER.shout * SPOTTER.shout;
    for (const q of o.squads) {
      const own = this.radioOf(q);
      let hears = own !== null;
      if (!hears) for (const other of o.squads) {
        const r = other === q ? null : this.radioOf(other);
        if (!r || !q.members.some(m => m.fighting && m.e.position.distanceToSquared(r.e.position) <= reach)) continue;
        hears = true;
        break;
      }
      if (hears) q.adopt(_a, now);
    }
  }

  private radioOf(q: OutpostSquad): Soldier | null {
    const r = q.radioman;
    return r && r.fighting && r.e.alive && q.members.includes(r) ? r : null;
  }

  landed(d: Drone): void {
    d.off();
    this.readyAt = Math.max(this.readyAt, this.w.now + SPOTTER.rest);
    this.plug();
  }

  /** Nothing over this floor but weather. The invisible lid round an open map is not a roof (CG.Air). */
  sky(at: THREE.Vector3): boolean {
    _b.set(at.x, at.y + 1.3, at.z);
    return !this.w.ctx.physics.raycastInto(_b, UP, 45, CG.World | CG.Air, _hit);
  }

  /** Sky over all of its hull, to climb out or come down by: no ledge, no lamp arm. */
  open(at: THREE.Vector3): boolean {
    if (!this.sky(at)) return false;
    for (let k = 0; k < 4; k++) if (!this.sky(_p.set(at.x + (k < 2 ? 0.5 : -0.5), at.y, at.z + (k % 2 ? 0.5 : -0.5)))) return false;
    return true;
  }

  /** The top of whatever stands here, seen from `from`. NaN over nothing. With CG.Air a ray meets no drone (DroneRig.setSolid). */
  surface(x: number, z: number, from: number): number {
    _b.set(x, from, z);
    return this.w.ctx.physics.raycastInto(_b, DOWN, 160, CG.World | CG.Air, _hit) ? _hit.point.y : NaN;
  }

  atDoor(at: THREE.Vector3): boolean {
    for (const d of this.outpost.doors) {
      const dx = d.x - at.x, dz = d.z - at.z;
      if (dx * dx + dz * dz < 2.2) return true;
    }
    return false;
  }

  /** Is this screen's player's body this near `at`? */
  bodyAt(at: THREE.Vector3, reach: number): boolean {
    const p = this.w.ctx.player.position;
    const dx = at.x - p.x, dy = at.y - clamp(at.y, p.y + 0.3, p.y + 1.6), dz = at.z - p.z;
    return dx * dx + dy * dy + dz * dz < reach * reach;
  }

  /** The map's rooms and lanes, each with the spot to look at it from. Once a run. */
  private survey(): void {
    if (this.places.length > 0) return;
    const { world } = this.w.ctx;
    const rooms = this.outpost.platoon?.graph?.rooms ?? [];
    for (const r of rooms) {
      const b = r.bounds;
      _a.set(r.center.x, b.min.y + 0.4, r.center.z);
      if (!world.nav.nearest(_a, Math.min(9, Math.max(3, (b.max.x - b.min.x) / 2)), _a)) continue;
      this.places.push({ at: _a.clone(), sky: this.sky(_a), size: Math.max(b.max.x - b.min.x, b.max.z - b.min.z), seen: false });
    }
    if (this.places.length >= 4) return;
    // A map with no rooms to its name: the spots its pickups lie on are spread over all of it.
    for (const p of world.pickupSpots ?? []) this.places.push({ at: p.clone(), sky: this.sky(p), size: 0, seen: false });
  }

  // ---- being shot -------------------------------------------------------------------------------------------------------

  /** In the way of weapons only while there is something to hit. */
  private plug(): void {
    const on = this.active;
    if (on === this.plugged) return;
    this.plugged = on;
    const vehicles = (this.w.ctx.enemies as { vehicles?: { addExtra?(x: ExtraTarget): void; removeExtra?(x: ExtraTarget): void } | null } | undefined)?.vehicles;
    const objects = this.w.ctx.world?.objects;
    if (on) {
      vehicles?.addExtra?.(this);
      if (objects && objects.colliderHitHandler !== this.onCollider) {
        this.previousHit = objects.colliderHitHandler ?? null;
        objects.colliderHitHandler = this.onCollider;
      }
    } else {
      vehicles?.removeExtra?.(this);
      if (objects && objects.colliderHitHandler === this.onCollider) objects.colliderHitHandler = this.previousHit;
    }
  }

  private of(collider: RAPIER.Collider): Drone | null {
    for (const d of this.drones) if (d.alive && d.rig.collider !== null && d.rig.collider.handle === collider.handle) return d;
    return null;
  }

  private frame(): void {
    const now = this.w.ctx.time.frame ?? this.w.ctx.time.elapsed;
    if (now === this.twiceAt) return;
    this.twiceAt = now;
    this.byCollider = this.byRound = 0;
  }

  private readonly onCollider = (collider: RAPIER.Collider, amount: number, source: string): boolean => {
    const d = this.of(collider);
    if (!d) return this.previousHit?.(collider, amount, source) ?? false;
    this.frame();
    if (this.byRound > 0) this.byRound--;
    else {
      this.byCollider++;
      this.hurt(d, amount, source, this.w.ctx.player.eye);
    }
    return true;
  };

  shot(collider: RAPIER.Collider, _point: THREE.Vector3, amount: number, source: string): boolean {
    const d = this.of(collider);
    if (!d) {
      // The round that has just brought it down asks again by the other road.
      this.frame();
      return this.byCollider > 0 && this.drones.some(x => x.rig.collider?.handle === collider.handle);
    }
    this.frame();
    if (this.byCollider > 0) this.byCollider--;
    else {
      this.byRound++;
      this.hurt(d, amount, source, this.w.ctx.player.eye);
    }
    return true;
  }

  direct(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, _kind: ExplosionKind, source: string): boolean {
    return this.shot(collider, point, Math.max(amount, SPOTTER.health), source);
  }

  /** A blast reaches it if nothing stands between. On a guest the host is told of the blast itself (vehicleHits.ts) and works it out here. */
  blast(center: THREE.Vector3, spec: ExplosionSpec): number {
    if (isGuest(this.w.ctx) || spec.team !== 'player') return 0;
    let n = 0;
    for (const d of this.drones) {
      if (!d.alive) continue;
      _d.subVectors(d.center, center);
      const far = Math.max(0, _d.length() - HULL_HALF);
      if (far > spec.radius) continue;
      if (far > 0.6 && !spec.ignoresCover) {
        _d.normalize();
        _b.copy(center).addScaledVector(_d, 0.05);
        if (this.w.ctx.physics.raycastInto(_b, _d, far - 0.15, CG.World, _hit)) continue;
      }
      this.hurt(d, spec.instakill ? Infinity : spec.damage * (1 - (far / spec.radius) * 0.7), spec.source, center);
      n++;
    }
    return n;
  }

  paintable(out: MissileTarget[]): void {
    for (const d of this.drones) if (d.alive && d.phase !== 'spool') out.push(d);
  }

  highlightMeshes(out: THREE.Object3D[]): void {
    for (const d of this.drones) if (d.alive) out.push(...d.rig.meshes);
  }

  private hurt(d: Drone, amount: number, source: string, from: THREE.Vector3): void {
    // The garrison's own rounds go past it.
    if (!(amount > 0) || Object.hasOwn(ENEMIES, source)) return;
    const { hud, audio, time } = this.w.ctx;
    const mine = !ALLY_SOURCE.test(source) && !this.link?.who();
    d.jolt(from, Math.min(amount, 60));
    if (isGuest(this.w.ctx)) {
      this.link?.hit(d.id, Math.min(amount, 1e4));
      if (time.elapsed >= this.markAt) {
        this.markAt = time.elapsed + 0.05;
        hud.hitMarker('body');
        audio.play('hit_marker');
      }
      return;
    }
    this.damage(d.id, amount, ALLY_SOURCE.test(source));
    if (!mine || (d.alive && time.elapsed < this.markAt)) return;
    this.markAt = time.elapsed + 0.05;
    hud.hitMarker(d.alive ? 'body' : 'kill');
    audio.play(d.alive ? 'hit_marker' : 'hit_marker_kill');
  }

  /** Host: `amount` off drone `id`. `free`: nobody is paid for it (an ally's round). False if there is no such drone. */
  damage(id: number, amount: number, free = false): boolean {
    const d = this.drones.find(x => x.id === id && x.alive);
    if (!d) return false;
    d.hp -= amount;
    if (d.hp > 0) return true;
    const { op } = d;
    d.fall(true);
    this.lost();
    if (op) this.outpost.comms.say('droneDown', op);
    if (free) return true;
    const who = this.link?.who() ?? null;
    if (who !== null) this.link!.pay(who);
    else this.pay(d.center);
    return true;
  }

  /** One is gone: the next is 35 s off, and their man on the ground is blind until then. */
  lost(): void {
    this.readyAt = this.w.now + SPOTTER.relaunch;
    this.quietSince = -1;
    this.plug();
  }

  /** This player's, for bringing one down. */
  pay(at: THREE.Vector3 | null): void {
    const { ctx } = this.w;
    ctx.progression?.award?.(SPOTTER.reward, 'SPOTTER DRONE', at ?? undefined);
    ctx.contracts?.wallet?.earn?.(SPOTTER.reward);
  }

  // ---- co-op ------------------------------------------------------------------------------------------------------------

  /** Host: everything there is to draw, wrecks too. */
  rows(): SpotterRow[] {
    const out: SpotterRow[] = [];
    for (const d of this.drones) if (d.phase !== 'off') out.push(d.row());
    return out;
  }

  /** Guest: the host's list. One no longer on it has gone home; one that is down here lies out its own time. */
  adopt(rows: readonly SpotterRow[]): void {
    for (const d of this.drones) if (d.alive && !rows.some(r => r[0] === d.id)) d.off();
    for (const row of rows) {
      let d = this.drones.find(x => x.id === row[0] && x.phase !== 'off') ?? null;
      if (!d) {
        // One that has already lain here and been cleared.
        if (row[0]! <= this.serial && (row[1] === PHASES.indexOf('wreck') || row[1] === PHASES.indexOf('fall')) && this.drones.some(x => x.id === row[0])) continue;
        d = this.take();
        if (!d) continue;
        d.begin(row[0]!);
        this.serial = Math.max(this.serial, row[0]!);
      }
      d.hear(row);
    }
    this.plug();
  }

  /** Guest: every frame. */
  updateGuest(dt: number, now: number): void {
    for (const d of this.drones) if (d.phase !== 'off') d.mirror(dt, now);
    this.plug();
  }
}

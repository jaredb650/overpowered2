/**
 * Anything on wheels, standing on the sand round Surplus.
 *
 * `GroundRide` holds one rigid unit (a truck, a bike, a tractor, its trailer) on `groundY`: its height, pitch and roll come from the
 * ground under its own axles, its body rides over them on a sprung mass, and it leaves the ground when the ground falls away faster
 * than it can fall. Nothing here touches the scene, so a test can drive it.
 *
 * Directions are the convoy's: yaw 0 looks down -Z, forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw).
 */
import * as THREE from 'three';
import { clamp } from '../../core/math';
import { groundY } from '../../world/map/desert/land';

const { atan2, cos, max, min, sin } = Math;

/** Where the wheels are, and how the body rides over them. */
export interface RideShape {
  /** Half the distance between the front and rear axles. */
  readonly half: number;
  /** Half the distance between the left and right wheels. A bike has none. */
  readonly track: number;
  /** Metres the body travels on its springs, up and down. */
  readonly travel: number;
}

export const RIDE_TRUCK: RideShape = { half: 1.55, track: 1.1, travel: 0.17 };
export const RIDE_QUAD: RideShape = { half: 0.72, track: 0.52, travel: 0.12 };
export const RIDE_BIKE: RideShape = { half: 0.75, track: 0, travel: 0.1 };

/** A little under real, so a crest gives a truck a moment of lightness. */
export const RIDE_GRAVITY = 11;
const SPRING = 118;
const DAMPING = 7.2;
/** The most the ground can shove the springs, m/s². */
const SHOVE = 26;
/** A landing or a squash harder than this is a thump: it is heard, and it kicks up sand. */
const THUMP_SPEED = 0.8;
const THUMP_GAP = 0.7;

const travelled = (shape: RideShape): number => shape.travel * 0.3;

export class GroundRide {
  /** Height of the wheels' own plane at the middle of the unit. */
  y = 0;
  pitch = 0;
  roll = 0;
  /** The body over its wheels: above 0 on a crest, below 0 in the squash after it. */
  bounce = 0;
  airborne = false;
  /** How hard this frame's thump was, 0 when there was none. Read it after `step`. */
  thump = 0;
  private fall = 0;
  private sprung = 0;
  private lastFloor = 0;
  private lastRise = 0;
  private quiet = 0;
  private floorPitch = 0;
  private floorRoll = 0;

  constructor(readonly shape: RideShape) {}

  private read(x: number, z: number, yaw: number): number {
    const { half, track } = this.shape;
    const s = sin(yaw), c = cos(yaw);
    const fx = -s * half, fz = -c * half;
    if (track <= 0) {
      const f = groundY(x + fx, z + fz), r = groundY(x - fx, z - fz);
      this.floorPitch = atan2(f - r, half * 2);
      this.floorRoll = 0;
      return (f + r) / 2;
    }
    const rx = c * track, rz = -s * track;
    const fl = groundY(x + fx - rx, z + fz - rz), fr = groundY(x + fx + rx, z + fz + rz);
    const rl = groundY(x - fx - rx, z - fz - rz), rr = groundY(x - fx + rx, z - fz + rz);
    this.floorPitch = atan2((fl + fr - rl - rr) / 2, half * 2);
    this.floorRoll = atan2((fr + rr - fl - rl) / 2, track * 2);
    return (fl + fr + rl + rr) / 4;
  }

  /** Puts it down where it stands, at rest. */
  snap(x: number, z: number, yaw: number): void {
    this.y = this.lastFloor = this.read(x, z, yaw);
    this.pitch = this.floorPitch;
    this.roll = this.floorRoll;
    this.bounce = this.sprung = this.fall = this.lastRise = this.thump = 0;
    this.airborne = false;
  }

  /** Off the ground, upwards, at this many m/s. A bike off the lip of a dune. */
  launch(up: number): void {
    this.airborne = true;
    this.fall = max(this.fall, up);
  }

  step(x: number, z: number, yaw: number, dt: number): void {
    this.thump = 0;
    if (dt <= 0) return;
    const floor = this.read(x, z, yaw);
    const rise = (floor - this.lastFloor) / dt;
    // Nothing drives this fast: it has been put somewhere else.
    if (Math.abs(rise) > 25) {
      this.snap(x, z, yaw);
      return;
    }
    this.quiet -= dt;
    let shove = 0;
    if (this.airborne) {
      this.fall -= RIDE_GRAVITY * dt;
      this.y += this.fall * dt;
      this.pitch += clamp(-this.pitch * 0.4 + this.fall * 0.03, -0.6, 0.6) * dt;
      if (this.y <= floor) {
        const hit = rise - this.fall;
        this.y = floor;
        this.airborne = false;
        this.sprung -= min(4.5, hit * 0.45);
        this.fall = clamp(rise, -7, 7);
        this.knock(hit);
      }
    } else {
      // Where it would be if the ground were not holding it up.
      const free = this.y + this.fall * dt - RIDE_GRAVITY * dt * dt;
      if (free > floor + 0.02) {
        this.airborne = true;
        this.fall -= RIDE_GRAVITY * dt;
        this.y = free;
      } else {
        this.y = floor;
        this.fall = clamp(rise, -7, 7);
        shove = clamp((rise - this.lastRise) / dt, -SHOVE, SHOVE);
      }
    }
    if (!this.airborne) {
      const k = min(1, dt * 24);
      this.pitch += (this.floorPitch - this.pitch) * k;
      this.roll += (this.floorRoll - this.roll) * k;
    }
    const { travel } = this.shape;
    const falling = this.sprung < 0;
    this.sprung += (-SPRING * this.bounce - DAMPING * this.sprung - shove * 1.5) * dt;
    this.bounce += this.sprung * dt;
    // The bottom of a squash, if it was a real one: the springs taking the weight again after a crest.
    if (falling && this.sprung >= 0 && this.bounce < -travelled(this.shape)) this.knock(-this.bounce * 22);
    if (this.bounce < -travel) {
      if (this.sprung < -THUMP_SPEED * 0.5) this.knock(-this.sprung * 1.4);
      this.bounce = -travel;
      this.sprung = max(0, this.sprung);
    } else if (this.bounce > travel * 1.3) {
      this.bounce = travel * 1.3;
      this.sprung = min(0, this.sprung);
    }
    this.lastFloor = floor;
    this.lastRise = rise;
  }

  private knock(speed: number): void {
    if (speed < THUMP_SPEED || this.quiet > 0) return;
    this.quiet = THUMP_GAP;
    this.thump = speed;
  }

  /** The unit's own rotation, for `root.quaternion` (its order must be YXZ). */
  pose(root: THREE.Object3D, x: number, z: number, yaw: number): void {
    root.position.set(x, this.y, z);
    root.rotation.set(this.pitch, yaw, this.roll, 'YXZ');
  }
}

/**
 * How far along a ray the sand is, or -1. The ground is a height field with no wall in it steeper than about 1 in 3, so a march and a
 * few halvings find it. The town is flat at 0.
 */
export function rayGround(from: THREE.Vector3, dir: THREE.Vector3, reach: number): number {
  let last = 0;
  if (from.y < groundY(from.x, from.z)) return 0;
  for (let t = 1.2, step = 1.2; ; t += step) {
    const at = min(t, reach);
    const y = from.y + dir.y * at;
    if (y > 9 && dir.y >= 0) return -1;
    if (y < groundY(from.x + dir.x * at, from.z + dir.z * at)) {
      let lo = last, hi = at;
      for (let i = 0; i < 9; i++) {
        const m = (lo + hi) / 2;
        if (from.y + dir.y * m < groundY(from.x + dir.x * m, from.z + dir.z * m)) hi = m;
        else lo = m;
      }
      return hi;
    }
    if (at >= reach) return -1;
    last = at;
    step = min(3, step * 1.15);
  }
}

/** The way the sand faces, for a scorch, a splash or a puff of it. */
export function sandNormal(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(groundY(x - 1, z) - groundY(x + 1, z), 2, groundY(x, z - 1) - groundY(x, z + 1)).normalize();
}

const _up = new THREE.Vector3(), _right = new THREE.Vector3(), _ahead = new THREE.Vector3();

/**
 * How far off the ground the middle of a thrown vehicle is when some part of it touches, whichever way it lies: on its wheels, on its
 * side, on its nose. `half` is its half width, half height and half length. `settlePitch` then says which way it falls.
 */
export function lyingHeight(q: THREE.Quaternion, half: { readonly x: number; readonly y: number; readonly z: number }): number {
  _up.set(0, 1, 0).applyQuaternion(q);
  _right.set(1, 0, 0).applyQuaternion(q);
  _ahead.set(0, 0, -1).applyQuaternion(q);
  return Math.abs(_up.y) * half.y + Math.abs(_right.y) * half.x + Math.abs(_ahead.y) * half.z;
}
/** Which way, about its own x, brings the last body asked about down flat: call straight after `lyingHeight`. */
export const settlePitch = (): number => -_ahead.y * (_up.y < 0 ? -1 : 1);

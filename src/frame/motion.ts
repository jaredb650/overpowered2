import type { Group, Vector3 } from 'three';
import { clamp, lerp, TAU, wrapAngle } from '../core/math';
import type { StandInOptions } from './cockpit';
import type { GaitKind, DriveKind } from './loadout';
import type { StrikePose } from './strike';

/** Filtered visual state only. Direction is relative to the feet, lean and nozzle vectors to the pilot. */
export class FrameMotion {
  gait: GaitKind = 'walker';
  drive: DriveKind = 'jets';
  dt = 0;
  stride = 0;
  walk = 0;
  speed = 0;
  moveX = 0;
  moveZ = -1;
  turnRate = 0;
  // Chassis displacement in the new leg frame, for keeping support pads in world space.
  stepX = 0;
  stepZ = 0;
  stepYaw = 0;
  dashDirX = 0;
  dashDirZ = 0;
  pitch = 0;
  bank = 0;
  twist = 0;
  lift = 0;
  air = 0;
  climb = 0;
  fall = 0;
  dive = 0;
  rush = 0;
  flight = 0;
  landing = 0;
  sweepTime = 1;
  pulseTime = 1;
  trim = 0;
  private clock = 0;
  inside = false;
  hovering = false;
  flying = false;
  charging = false;
  redline = 0;
  strike?: StrikePose;
  private previousYaw = 0;
  private momentumX = 0;
  private momentumZ = 0;
  private impactAge = 0;
  private previousY = 0;
  private initialized = false;

  sample(dt: number, stride: number, walk: number, yaw: number, view: number, feet: Vector3, last: Vector3, o?: StandInOptions): void {
    dt = Math.max(0, dt);
    const parked = !!o?.parked;
    // Ignore corrections larger than a full-speed blink could have traversed.
    const reset = !this.initialized || parked || last.distanceToSquared(feet) > clamp(60 * dt, 3, 30) ** 2;
    this.initialized = !parked;
    const inv = reset || dt <= 0 ? 0 : 1 / dt;
    const vx = o?.velocity?.x ?? (feet.x - last.x) * inv;
    const vz = o?.velocity?.z ?? (feet.z - last.z) * inv;
    const vy = o?.velocity?.y ?? (feet.y - last.y) * inv;
    const d = Math.hypot(vx, vz);
    const speed = parked ? 0 : o?.speed ?? (d || walk * 7);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cv = Math.cos(view), sv = Math.sin(view);
    this.stepX = reset ? 0 : (feet.x - last.x) * cy - (feet.z - last.z) * sy;
    this.stepZ = reset ? 0 : (feet.z - last.z) * cy + (feet.x - last.x) * sy;
    this.stepYaw = reset ? 0 : wrapAngle(yaw - this.previousYaw);
    const x = d > 0.01 ? (vx * cy - vz * sy) / d : 0;
    const z = d > 0.01 ? (vz * cy + vx * sy) / d : -1;
    const air = !parked && (o?.airborne ?? !!(o?.jets || o?.flying || o?.hover || o?.jetMode));
    const skid = this.gait === 'hover' || this.gait === 'treads' || this.gait === 'wheels';
    const charging = !!o?.charging && !parked;
    const running = charging && this.drive === 'diesel';
    const fast = reset ? 1 : 1 - Math.exp(-23 * dt);
    const smooth = reset ? 1 : 1 - Math.exp(-12 * dt);
    this.dt = dt;
    this.stride = stride;
    this.strike = undefined;
    this.flying = !parked && !!o?.flying;
    this.hovering = !parked && !!o?.hover;
    this.charging = charging;
    this.redline = o?.redline ?? 0;
    this.speed = speed;
    this.turnRate = lerp(this.turnRate, parked ? 0 : clamp(o?.turnRate ?? this.stepYaw * inv, -5, 5), smooth);
    this.previousYaw = yaw;
    // Resolve a dash as a vector. A zero component is meaningful when sliding across the sight.
    const dx = o?.dashDirX ?? 0, dz = o?.dashDirZ ?? 0;
    const directed = Math.hypot(dx, dz) > 0.01;
    const boost = charging && !running;
    const lateral = boost && directed ? dx : d > 0.01 ? (vx * cv - vz * sv) / d : 0;
    const ahead = boost && directed ? -dz : d > 0.01 ? -(vx * sv + vz * cv) / d : 1;
    if (reset || boost || speed > 0.01 || d > 0.01) {
      const angle = view - yaw;
      this.moveX = lerp(this.moveX, boost && directed ? dx * Math.cos(angle) + dz * Math.sin(angle) : x, fast);
      this.moveZ = lerp(this.moveZ, boost && directed ? dz * Math.cos(angle) - dx * Math.sin(angle) : z, fast);
    }

    // Lift smoothly on ignition. Replant on the exact frame of the ground contact.
    const landed = !reset && !air && this.air > 0;
    this.impactAge = landed ? 0 : this.impactAge + dt;
    this.landing = reset || air ? 0 : landed ? Math.max(this.dive, clamp(-this.previousY / 22))
      : this.landing * Math.exp(-10 * dt);
    this.previousY = vy;
    this.air = air ? lerp(this.air, 1, smooth) : 0;
    this.climb = lerp(this.climb, air ? clamp(vy / 9) : 0, fast);
    this.fall = lerp(this.fall, air ? clamp(-vy / 11) : 0, fast);
    this.dive = lerp(this.dive, air && o?.stomping ? 1 : 0, fast);
    this.flight = air ? lerp(this.flight, o?.jetMode ? 1 : 0, smooth) : 0;
    this.rush = lerp(this.rush, boost ? 1 : 0, fast);
    this.walk = parked || air ? 0 : clamp(walk) * (1 - this.rush) * (1 - this.landing);
    this.dashDirX = parked ? 0 : directed ? dx : boost ? lateral : lerp(this.dashDirX, 0, smooth);
    this.dashDirZ = parked ? 0 : directed ? dz : boost ? -ahead : lerp(this.dashDirZ, 0, smooth);

    // Subtract the velocity of the lagging mass in world space before projecting onto the pilot.
    // A dead stop keeps its braking direction, and a free look alone generates no acceleration.
    const forceX = reset ? 0 : vx - this.momentumX, forceZ = reset ? 0 : vz - this.momentumZ;
    this.momentumX = lerp(this.momentumX, vx, smooth);
    this.momentumZ = lerp(this.momentumZ, vz, smooth);
    const force = Math.hypot(forceX, forceZ);
    // Ease the deceleration lean during sustained thrust. Let the brakes bite on release.
    const weight = (1 - 0.75 * this.air) * (boost ? 1 - this.rush * 0.78 : 1) / Math.max(4, force);
    const shove = (forceX * cv - forceZ * sv) * weight;
    const surge = -(forceX * sv + forceZ * cv) * weight;
    const pace = clamp(speed / 8);
    const gait = skid ? 0 : this.walk * Math.sin(TAU * stride);
    // Two impacts per cycle. Load the strut just after contact and extend through toe-off.
    const load = skid ? 0 : this.walk * (0.5 + 0.5 * Math.cos(TAU * (2 * stride - 0.11))) ** 2;
    const lean = this.gait === 'heavy' ? 0.15 : this.gait === 'sprinter' || this.gait === 'hound' ? 0.28 : 0.2;
    const rushLean = this.drive === 'assault' ? 0.48 : this.drive === 'blink' ? 0.51 : 0.39;
    const targetPitch = -ahead * (lean * pace + 0.09 * this.air + load * 0.064) - surge * 0.24
      + rushLean * this.dashDirZ * this.rush + 0.17 * this.climb - 0.11 * this.fall - 0.25 * this.landing - 0.18 * this.dive;
    const targetBank = -lateral * (0.2 * pace + 0.11 * this.air) - 0.24 * shove - 0.36 * this.dashDirX * this.rush
      + this.turnRate * (0.061 + 0.06 * this.flight) + gait * 0.075;
    this.pitch = lerp(this.pitch, parked ? 0 : lerp(clamp(targetPitch, -0.74, 0.62), -0.75 + clamp(vy / 48, -0.52, 0.46), this.flight), fast);
    this.bank = lerp(this.bank, parked ? 0 : clamp(targetBank, -0.64, 0.64), fast);
    this.twist = gait * 0.146 - this.turnRate * 0.033 - this.rush * (0.26 * this.dashDirZ + 0.31 * this.dashDirX);
    this.clock = parked || reset ? 0 : this.clock + dt;
    this.sweepTime = parked ? 1 : Math.min(1, this.sweepTime + dt / 0.46);
    this.pulseTime = parked ? 1 : Math.min(1, this.pulseTime + dt / 0.42);
    const sweep = Math.sin(Math.PI * (1 - this.sweepTime) ** 2);
    const pulse = Math.sin(Math.PI * (1 - this.pulseTime) ** 3);
    const idle = Math.sin(2.9 * this.clock) * (1 - pace) * (1 - this.air);
    this.trim = this.air * (1 - this.dive) * Math.sin(4.7 * this.clock);
    this.twist -= 0.45 * sweep;
    const impact = this.landing * Math.cos(15 * this.impactAge);
    const spring = 4 * this.air * (1 - this.air) * this.climb;
    // Leave suspension travel for the outside leg on broad, short-stroke rigs.
    const squat = this.gait === 'heavy' ? 0.07 + 0.32 * Math.abs(this.moveX)
      : this.gait === 'spider' || this.gait === 'aeroQuad' ? 0.18 : 0;
    this.lift = -squat * this.walk - 0.37 * this.rush - 0.1 * this.flight - 0.32 * impact - 0.17 * spring
      - (this.gait === 'heavy' ? 0.21 : 0.16) * load - 0.13 * force * weight - 0.018 * Math.abs(this.turnRate)
      - 0.28 * sweep + 0.44 * pulse + 0.041 * idle + 0.063 * this.trim;
  }
}

/** A skid, axle or belt kicks by rearing on the rear suspension and driving its front edge out. */
export function braceHull(hull: Group, m: Partial<FrameMotion> | undefined, travel: number): void {
  const strike = m?.strike;
  const knee = strike?.knee ?? 0, boot = strike?.boot ?? 0;
  const air = m?.air ?? 0;
  const nose = 0.21 * knee + 0.125 * boot + 0.18 * (m?.climb ?? 0) - 0.2 * (m?.fall ?? 0);
  hull.position.x = (strike?.right ?? 0) * 0.46 + travel * boot;
  hull.position.z = 0.36 * knee - (strike?.forward ?? 0) * 0.33;
  hull.position.y += 0.56 * knee + 0.36 * boot + 0.28 * air;
  hull.rotation.y += (strike?.hips ?? 0) * 0.46;
  hull.rotation.x += nose + (strike?.pitch ?? 0) * 0.09;
  hull.rotation.z += (m?.bank ?? 0) * (0.25 + air * 0.38) + (strike?.bank ?? 0) * 0.32 + 0.19 * boot;
}

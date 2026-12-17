import type { Group, Vector3 } from 'three';
import { clamp, lerp, wrapAngle } from '../core/math';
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
  private previousSpeed = 0;
  private previousY = 0;
  private initialized = false;

  sample(dt: number, stride: number, walk: number, yaw: number, view: number, feet: Vector3, last: Vector3, o?: StandInOptions): void {
    const parked = !!o?.parked;
    const reset = !this.initialized || parked || last.distanceToSquared(feet) > 30 * 30;
    this.initialized = !parked;
    const inv = reset || dt <= 0 ? 0 : 1 / dt;
    const vx = o?.velocity?.x ?? (feet.x - last.x) * inv;
    const vz = o?.velocity?.z ?? (feet.z - last.z) * inv;
    const vy = o?.velocity?.y ?? (feet.y - last.y) * inv;
    const d = Math.hypot(vx, vz);
    const speed = parked ? 0 : o?.speed ?? (d || walk * 7);
    const x = d > 0.01 ? (vx * Math.cos(yaw) - vz * Math.sin(yaw)) / d : 0;
    const z = d > 0.01 ? (vz * Math.cos(yaw) + vx * Math.sin(yaw)) / d : -1;
    const lateral = d > 0.01 ? (vx * Math.cos(view) - vz * Math.sin(view)) / d : 0;
    const ahead = d > 0.01 ? -(vx * Math.sin(view) + vz * Math.cos(view)) / d : 1;
    const air = !parked && (o?.airborne ?? !!(o?.jets || o?.flying || o?.hover || o?.jetMode));
    const skid = this.gait === 'hover' || this.gait === 'treads' || this.gait === 'wheels';
    const charging = !!o?.charging && !parked;
    const running = charging && this.drive === 'diesel';
    const fast = reset ? 1 : 1 - Math.exp(-23 * dt);
    const smooth = reset ? 1 : 1 - Math.exp(-12 * dt);
    this.dt = dt;
    this.stride = stride;
    this.strike = undefined;
    this.flying = !!o?.flying;
    this.hovering = !!o?.hover;
    this.charging = charging;
    this.redline = o?.redline ?? 0;
    this.speed = speed;
    this.turnRate = lerp(this.turnRate, parked ? 0 : clamp(o?.turnRate ?? wrapAngle(yaw - this.previousYaw) * inv, -5, 5), smooth);
    this.previousYaw = yaw;
    this.moveX = lerp(this.moveX, x, fast);
    this.moveZ = lerp(this.moveZ, z, fast);
    // Lift smoothly on ignition. Replant on the exact frame of the ground contact.
    this.air = air ? lerp(this.air, 1, smooth) : 0;
    this.climb = lerp(this.climb, air ? clamp(vy / 9) : 0, fast);
    this.fall = lerp(this.fall, air ? clamp(-vy / 11) : 0, fast);
    this.dive = lerp(this.dive, o?.stomping ? 1 : 0, fast);
    this.flight = lerp(this.flight, o?.jetMode ? 1 : 0, smooth);
    this.rush = lerp(this.rush, charging && !running ? 1 : 0, fast);
    this.landing = reset || air ? 0 : Math.max(this.landing * Math.exp(-10 * dt), clamp(-this.previousY / 22));
    this.previousY = vy;
    this.walk = parked ? 0 : clamp(walk) * (1 - this.rush);
    this.dashDirX = o?.dashDirX || lateral * this.rush;
    this.dashDirZ = o?.dashDirZ || -ahead * this.rush;
    const pace = clamp(speed / 8);
    const accel = clamp((speed - this.previousSpeed) * inv / 45, -1, 1);
    this.previousSpeed = speed;
    const gait = skid ? 0 : this.walk * Math.sin(2 * Math.PI * stride);
    const lean = this.gait === 'heavy' ? 0.12 : this.gait === 'sprinter' || this.gait === 'hound' ? 0.28 : 0.18;
    const rushLean = this.drive === 'assault' ? 0.44 : this.drive === 'blink' ? 0.48 : 0.32;
    const targetPitch = -ahead * (lean * pace + accel * 0.15 + rushLean * this.rush + 0.12 * this.air)
      + 0.13 * this.climb - 0.12 * this.fall - 0.23 * this.landing - 0.13 * this.dive;
    const targetBank = -lateral * (0.17 * pace + 0.31 * this.rush + 0.12 * this.air)
      + this.turnRate * (0.029 + 0.075 * this.flight) + gait * 0.047;
    this.pitch = lerp(this.pitch, parked ? 0 : lerp(targetPitch, -0.75 + clamp(vy / 48, -0.52, 0.46), this.flight), fast);
    this.bank = lerp(this.bank, parked ? 0 : clamp(targetBank, -0.58, 0.58), fast);
    this.twist = gait * 0.108 + this.rush * (0.21 * ahead - 0.26 * lateral);
    this.clock = parked || reset ? 0 : this.clock + dt;
    this.sweepTime = parked ? 1 : Math.min(1, this.sweepTime + dt / 0.46);
    this.pulseTime = parked ? 1 : Math.min(1, this.pulseTime + dt / 0.42);
    const sweep = Math.sin(Math.PI * (1 - this.sweepTime) ** 2);
    const pulse = Math.sin(Math.PI * (1 - this.pulseTime) ** 3);
    const idle = Math.sin(2.9 * this.clock) * (1 - pace) * (1 - this.air);
    this.trim = this.air * (1 - this.dive) * Math.sin(4.7 * this.clock);
    this.twist -= 0.45 * sweep;
    this.lift = -0.23 * this.rush - 0.1 * this.flight - 0.12 * this.landing - 0.08 * Math.abs(gait)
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

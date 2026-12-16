import { Vector3 } from 'three';
import { CG, type PhysicsSystem, type RayHit } from '../../core/contracts';
import { clamp, smoothstep } from '../../core/math';

export type SupportHeight = (x: number, expectedY: number, z: number) => number;

const origin = new Vector3(), down = new Vector3(0, -1, 0);
const hit: RayHit = { point: new Vector3(), normal: new Vector3(), surface: 'concrete', distance: 0, collider: null };

/** The navigation mesh cannot see a crate that just crossed a swing.
 * Read the top of a real, walkable collider near the expected step. */
export function stepHeight(physics: PhysicsSystem, x: number, y: number, z: number): number {
  origin.set(x, y + 0.34, z);
  if (!physics.raycastInto(origin, down, 0.64, CG.World, hit) || hit.distance < 0.015 ||
      hit.normal.y < 0.82 || hit.collider?.isSensor()) return NaN;
  return hit.point.y;
}

/** Additional translation of a planted boot. The ordinary gait keeps
 * ownership of the plant time and endpoint. All state here is scalar so
 * the existing velocity sampler can restore an interrupted arc in full. */
export class RecoveryStep {
  x = 0;
  y = 0;
  z = 0;
  lift = 0;
  tried = false;
  checks = 0;
  private fromX = 0;
  private fromY = 0;
  private fromZ = 0;
  private toX = 0;
  private toY = 0;
  private toZ = 0;
  private rise = 0;
  private start = 0;
  private tx = 0;
  private ty = 0;
  private tz = 0;
  private clearance = 0;
  private liftAt = 0;
  private heading = 0;
  private aimX = 0;
  private aimZ = 0;
  private checkedAt = 0;
  private serial = -1;
  private priority = 0;

  begin(): void {
    this.fromX = this.x;
    this.fromY = this.y;
    this.fromZ = this.z;
    this.toX = this.toY = this.toZ = this.rise = this.start = this.lift = 0;
    this.tx = this.ty = this.tz = this.clearance = this.liftAt = this.checks = 0;
    this.serial = -1;
    this.checkedAt = this.priority = this.heading = this.aimX = this.aimZ = 0;
    this.tried = false;
  }

  redirect(phase: number, x: number, z: number, lift: number): void {
    // Retain the original lift-off curve when adding the first correction.
    this.start = phase;
    this.toX = x;
    this.toZ = z;
    this.rise = lift;
  }

  /** Keep both position and tangent across another impact. An overriding
   * correction starts at the current point of the previous Hermite arc. */
  private turn(phase: number, x: number, y: number, z: number, lift: number, over: number): void {
    const u = clamp((phase - this.start) / (1 - this.start));
    const dt = 1 - phase;
    const a = this.checks ? 6*u*(1-u) / (1-this.start) : 6*phase*(1-phase);
    const b = 6*u*(1-u) / (1-this.start);
    const old = (1-u)*(1-3*u) / (1-this.start);
    const extra = 32*u*(1-u)*(1-2*u) / (1-this.start);
    this.sample(phase);
    this.tx = (this.tx*old - this.fromX*a + this.toX*b)*dt;
    this.ty = (this.ty*old - this.fromY*a + this.toY*b + this.clearance*extra)*dt;
    this.tz = (this.tz*old - this.fromZ*a + this.toZ*b)*dt;
    this.fromX = this.x;
    this.fromY = this.y;
    this.fromZ = this.z;
    this.liftAt = this.lift;
    this.toY = y;
    this.clearance = over;
    this.redirect(phase, x, z, lift);
  }

  /** Once before landing, and sooner on a distinct interruption or
   * steering change. Hard cap even when every frame brings a new hit. */
  due(t: number, duration: number, id: number, x: number, z: number, yaw: number, height: number): boolean {
    if (this.checks >= 4 || (1-t)*duration < 0.064 || t >= 0.84) return false;
    if (!this.tried) return t < 0.67;
    if (!this.checks || t - this.checkedAt < 0.096) return false;
    if (t >= 0.68 && this.checkedAt < 0.68) return true;
    return this.checks < 3 && (id !== this.serial || Math.cos(this.heading-yaw) < 0.978 ||
      (x-this.aimX)**2 + (z-this.aimZ)**2 > (0.046*height)**2);
  }

  /** Choose the nearest safe tread. Require support under the heel and
   * toe as well as the ankle. Never reach further to escape a bad step.
   * A clear ground path needs three downward probes. */
  plan(floor: SupportHeight, phase: number, duration: number, id: number, height: number,
      aimX: number, ground: number, aimZ: number, yaw: number, dx: number, dz: number, lift: number): void {
    const oldX = this.toX, oldZ = this.toZ, oldY = this.toY;
    const reuse = this.checks !== 0 && (phase >= 0.68 || (this.serial === id && Math.cos(yaw-this.heading)>0.978));
    if (reuse) { dx = oldX; dz = oldZ; lift = this.rise; }
    this.tried = true;
    this.serial = id;
    this.aimX = aimX;
    this.aimZ = aimZ;
    this.heading = yaw;
    this.checkedAt = phase;
    const fwdX = Math.sin(yaw)*height, fwdZ = Math.cos(yaw)*height;
    let y = 0;
    let valid = false;
    for (let i = 0; i < 3; i++) {
      const r = i === 0 ? 1 : i === 1 ? 0.49 : 0;
      const x = aimX + dx*r, z = aimZ + dz*r;
      const h = floor(x,ground,z);
      if (!Number.isFinite(h) || Math.abs(h-ground)>0.105*height) continue;
      const toe = floor(x+0.065*fwdX,ground,z+0.065*fwdZ);
      if (!(Math.abs(toe-h) < 0.027*height)) continue;
      const heel = floor(x-0.027*fwdX,ground,z-0.027*fwdZ);
      if (!(Math.abs(heel-h) < 0.022*height)) continue;
      y = h-ground;
      dx *= r;
      dz *= r;
      valid = true;
      break;
    }
    if (!valid) { dx = dz = y = 0; lift = 0; }
    // Keep the existing arc on the final check of an unchanged tread.
    if (this.checks && Math.abs(oldX-dx)+Math.abs(oldZ-dz)+Math.abs(oldY-y)<0.003) {
      this.checks++;
      return;
    }
    const left = (1-phase)*duration;
    const delta = Math.hypot(dx-oldX, dz-oldZ);
    if (this.checks && valid && delta > left*1.6 && !reuse) {
      // The correction is now beyond reach. Check the original tread
      // before deciding to retain this plant instead of snapping sideways.
      const old = floor(aimX+oldX,ground,aimZ+oldZ);
      if (Math.abs(old-ground-oldY) < 0.025) { this.checks++; return; }
    }
    const extra = Math.min(height*0.033, Math.abs(y)*0.42) * smoothstep(0.08,0.2,left);
    this.turn(phase,dx,y,dz,lift,extra);
    this.checks++;
  }

  sample(phase: number): void {
    if (!this.tried && !this.fromX && !this.fromY && !this.fromZ) return;
    const u = clamp((phase-this.start)/(1-this.start));
    const leave = 1 - smoothstep(this.checks ? this.start : 0, 1, phase);
    const arrive = u*u*(3-2*u);
    const tangent = u*(1-u)*(1-u);
    this.x = this.fromX*leave + this.toX*arrive + this.tx*tangent;
    this.y = this.fromY*leave + this.toY*arrive + this.ty*tangent + this.clearance*16*u*tangent;
    this.z = this.fromZ*leave + this.toZ*arrive + this.tz*tangent;
    this.lift = this.liftAt + (this.rise-this.liftAt)*smoothstep(0, 0.26, phase-this.start);
  }

  clear(): void {
    this.x = this.y = this.z = 0;
    this.begin();
  }
}

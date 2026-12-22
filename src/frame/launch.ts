import * as THREE from 'three';
import type { Ctx, RayHit } from '../core/contracts';
import { clamp, smoothstep } from '../core/math';
import { MOVE } from '../player/tuning';

const down = new THREE.Vector3(0, -1, 0);
const hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const from = new THREE.Vector3(), to = new THREE.Vector3(), step = new THREE.Vector3();
/** Candidate local (right, forward) exit offsets around the mech when disembarking (metres). */
const EXIT_OFFSETS: readonly (readonly [number, number])[] = [
  [-3.2, 1.4], [3.2, 1.4], [3.5, 0], [-3.5, 0], [0, 3.6], [0, -3.6], [2.6, -2.4], [-2.6, -2.4],
];

const heights = [3.45, 1.45, 0.36];
const angles = [0, 0.64, -0.64, 1.26, -1.26];

/** Ballistic preview only. After the impulse the ordinary player controller
 * handles the whole flight, including steering, collision, dash and landing. */
export class FrameLaunch {
  readonly start = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  private age = -1;

  plan(ctx: Pick<Ctx, 'physics'>, feet: THREE.Vector3, yaw: number, inherit?: THREE.Vector3): boolean {
    const { physics } = ctx;
    const g = MOVE.gravity, half = MOVE.standHeight / 2, radius = MOVE.radius;
    for (const turn of angles) {
      const x = Math.sin(yaw + turn), z = Math.cos(yaw + turn);
      const distance = turn ? 3.18 : 3.62;
      this.start.set(feet.x + x * distance, feet.y + 5.2 - MOVE.eyeStand, feet.z + z * distance);
      from.copy(feet).y += 4.35;
      to.copy(this.start).y += half;
      if (physics.sweepCapsule(from, radius, half - radius, step.subVectors(to, from), MOVE.collisionMask)) continue;
      from.set(feet.x + x * 4.5, feet.y + 3.5, feet.z + z * 4.5);
      const floor = physics.raycastInto(from, down, 7, MOVE.collisionMask, hit);
      if (!inherit && (!floor || hit.normal.y < 0.66)) continue;
      const drop = this.start.y - (floor ? hit.point.y : feet.y);
      for (const height of heights) {
        const vy = Math.sqrt(2 * g * height);
        const flight = (vy + Math.sqrt(vy * vy + 2 * g * drop)) / g;
        const speed = (4.5 - distance) / flight;
        this.velocity.set(x * speed, vy, z * speed);
        if (inherit) this.velocity.add(inherit);
        from.copy(this.start).y += half;
        let clear = true;
        for (let i = 1; i <= 18; ++i) {
          const t = i / 18 * flight;
          to.copy(this.start).addScaledVector(this.velocity, t).y += half - g * t * t / 2 + 0.035;
          // A descending airborne Frame can contribute enough downward velocity
          // to touch the floor before the nominal stationary flight ends.
          if (inherit && this.velocity.y < g * t && to.y < feet.y + half) break;
          if (physics.sweepCapsule(from, radius, half - radius, step.subVectors(to, from), MOVE.collisionMask)) {
            clear = false;
            break;
          }
          from.copy(to);
        }
        if (clear) return true;
      }
    }
    return false;
  }

  /** Shared side exit when even the low arc will hit the ceiling. Keep the
   * walkable-floor probes and test the full standing capsule at the destination. */
  findExitSpot(ctx: Pick<Ctx, 'physics'>, feet: THREE.Vector3, yaw: number, grounded: boolean, out: THREE.Vector3): boolean {
    const { physics } = ctx;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const radius = MOVE.radius, half = MOVE.standHeight / 2;
    from.copy(feet).y += 1.5;
    for (const [right, forward] of EXIT_OFFSETS) {
      step.set(c * right - s * forward, 0, -s * right - c * forward);
      const distance = step.length();
      to.copy(feet).add(step);
      if (physics.raycastInto(from, step.normalize(), distance + 0.6, MOVE.collisionMask, hit)) continue;
      if (grounded) {
        to.y += 2.8;
        if (!physics.raycastInto(to, down, 6, MOVE.collisionMask, hit)
          || Math.abs(hit.point.y - feet.y) > 2.6 || hit.normal.y < 0.66) continue;
        to.y = hit.point.y + 0.05;
      } else to.y += 0.9;
      to.y += half;
      if (physics.overlapCapsule(to, radius, half - radius, MOVE.collisionMask)) continue;
      out.copy(to).y -= half;
      return true;
    }
    return false;
  }

  fire(ctx: Ctx, feet: THREE.Vector3, yaw: number, inherit?: THREE.Vector3): boolean {
    if (!this.plan(ctx, feet, yaw, inherit)) return false;
    ctx.player.teleport(this.start, yaw);
    ctx.player.launch(this.velocity, true);
    ctx.camera.addTrauma(0.29);
    ctx.weapons.setHolstered(false, 0.26);
    this.age = 0;
    return true;
  }

  reset(): void { this.age = -1; }

  follow(ctx: Ctx, dt: number, feet: THREE.Vector3, yaw: number): void {
    if (this.age < 0) return;
    const p = ctx.player, look = ctx.input.frameLook;
    this.age += dt;
    if (this.age > 1.08 || look.x || look.y || p.grounded || p.parked || !p.alive) {
      this.reset();
      return;
    }
    const dx = p.eye.x - feet.x - Math.sin(yaw) * 2.65;
    const dz = p.eye.z - feet.z - Math.cos(yaw) * 2.65;
    const aim = Math.atan2(feet.y + 4.74 - p.eye.y, Math.hypot(dx, dz));
    p.pitch = clamp(aim, -1.42, 0) * smoothstep(0, 0.15, this.age) * (1 - smoothstep(0.72, 1.08, this.age));
  }
}

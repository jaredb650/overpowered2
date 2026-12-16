import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import type { BladeContact } from './def';

/** Feed the opposing load through the forearms. Its input is the existing contact, never the start of a swing. */
export class GearResponse {
  private readonly pulses = Array.from({ length: 2 }, () => ({
    at: -Infinity, delay: 0, amount: 0, x: 0, y: 0, lead: 1, hard: false, caught: false,
  }));
  private next = 0;
  private readonly previous = new THREE.Vector3();
  private readonly motion = new THREE.Vector3();
  private readonly load = new THREE.Vector3();
  private tracking = false;

  reset(): void {
    this.tracking = false;
    this.motion.setScalar(0);
    for (const p of this.pulses) p.at = -Infinity;
  }

  track(at: THREE.Vector3, dt: number): void {
    if (dt <= 0) return;
    if (this.tracking && dt < 0.09 && at.distanceToSquared(this.previous) < 0.18 ** 2) {
      this.motion.subVectors(at, this.previous).multiplyScalar(1 / dt).clampLength(0, 1);
    } else this.motion.setScalar(0);
    this.previous.copy(at);
    this.tracking = true;
  }

  strike(now: number, kind: BladeContact): void {
    const p = this.pulses[this.next++ % 2]!;
    p.at = now;
    p.delay = 0;
    p.caught = false;
    p.hard = kind === 'hard';
    p.amount = p.hard ? 1.18 : kind === 'kill' ? 0.75 : 0.95;
    p.x = -this.motion.x;
    p.y = -this.motion.y;
    p.lead = 1;
  }

  /** A much lighter check as spray reaches the forward hand. */
  spray(now: number, direction: THREE.Vector3, amount: number, flight: number): void {
    const p = this.pulses[this.next++ % 2]!;
    p.at = now;
    p.delay = flight * 0.48;
    p.caught = false;
    p.hard = false;
    p.amount = Math.min(0.62, amount * 1.05);
    p.x = -direction.x;
    p.y = -direction.y;
    p.lead = -1;
  }

  /** A measured return puts the brief check at the catch, including the
   * case where a close encounter painted the base coat immediately. */
  landed(now: number, arrival: number): void {
    if (!this.next || !(arrival > now && arrival - now < 0.2)) return;
    const p = this.pulses[(this.next - 1) % 2]!;
    if (p.at !== now || p.lead !== -1) return;
    p.delay = arrival - now;
    p.amount = Math.min(0.88, p.amount * 1.48);
    p.caught = true;
  }

  /** Direction bias for the IK bend only. The wrist target, sockets and authored clocks never move. */
  bend(now: number, side: 1 | -1, grip: number): THREE.Vector3 | undefined {
    if (grip <= 0) return;
    const out = this.load.setScalar(0);
    for (const p of this.pulses) {
      const lead = p.lead === side;
      const t = now - p.at - p.delay - (lead ? 0 : 0.016);
      if (t <= 0 || t >= 0.204) continue;
      const peak = p.hard ? 0.022 : p.caught ? 0.026 : 0.038;
      const press = smoothstep(0, peak, t) * (1 - smoothstep(p.caught ? 0.043 : peak, 0.093, t));
      const recover = smoothstep(0.078, 0.12, t) * (1 - smoothstep(0.12, 0.204, t));
      const w = grip * p.amount * (lead ? 1 : 0.65) * (press - recover * (p.hard ? 0.41 : p.caught ? 0.32 : 0.23));
      out.x += (side * 0.141 + p.x * 0.095) * w;
      out.y += (-0.042 + p.y * 0.088) * w;
      out.z -= 0.073 * w;
    }
    return out.lengthSq() ? out.clampLength(0, 0.184) : undefined;
  }
}

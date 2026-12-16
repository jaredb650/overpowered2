import { Vector3 } from 'three';
import type { BloodField } from './blood';

/** A moving wet point lets go on braking or reversal. Keep one history per
 * nearby body. A constant run, a switched anchor or a teleport cannot shed. */
export class CastOff {
  private bone = -1;
  private start = -1;
  private time = -1;
  private next = 0;
  private left = 0;
  private readonly last = new Vector3();
  private readonly speed = new Vector3();
  private readonly current = new Vector3();
  private readonly launch = new Vector3();

  reset(): void {
    this.bone = -1;
    this.next = this.left = 0;
    this.speed.setScalar(0);
  }

  follow(blood: Pick<BloodField, 'shed'>, point: Vector3, bone: number, start: number, tier: number, now: number): void {
    const dt = now - this.time;
    if (this.bone !== bone || this.start !== start || dt > 0.075 || dt <= 0 || this.last.distanceToSquared(point) > 0.39 ** 2) {
      if (this.bone !== bone || this.start !== start) this.left = tier > 1 ? 2 : 1;
      this.bone = bone;
      this.start = start;
      this.speed.setScalar(0);
    } else if (this.left > 0) {
      const velocity = this.current.subVectors(point, this.last).divideScalar(dt);
      const v2 = this.speed.lengthSq();
      // Lose at least 40% of the old velocity along its own axis in about
      // one 60 Hz tick. A large turn counts even when speed stays constant.
      if (now >= this.next && v2 > 1.75 ** 2 && v2 < 10 ** 2 && velocity.lengthSq() < 12 ** 2 &&
          this.speed.dot(velocity) < v2 * (1 - Math.min(0.62, dt * 24))) {
        this.launch.copy(this.speed).multiplyScalar(0.52).clampLength(0, 2.45);
        this.next = now + 0.29;
        if (blood.shed(point, this.launch, tier > 1 ? 1.88 : 1.48)) this.left--;
      }
      this.speed.copy(velocity);
    }
    this.last.copy(point);
    this.time = now;
  }
}

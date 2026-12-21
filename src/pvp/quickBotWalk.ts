import type { PvpWorldQuery } from './p2pHost';

type V3 = [number, number, number];
interface Walker { pos: V3; vel: V3 }

const DOWN = [0, -1, 0] as const;
const UP = [0, 1, 0] as const;
const STEP = 0.55;
const DROP = 0.95;
const PROBE_Y = STEP + 0.02;

/** One short stride. A downward ray starting inside a wall returns zero, never a valid step up. */
function stride(world: PvpWorldQuery, pos: V3, dx: number, dz: number, length: number, radius: number): V3 | null {
  const [x, y, z] = pos;
  const nx = x + dx * length, nz = z + dz * length;
  if (!world.raycast) return [nx, y, nz];

  const dir = [dx, 0, dz];
  const from = [x, y + PROBE_Y, z];
  if (world.raycast(from, dir, length + radius) !== null) return null;
  from[1] = y + 1.6;
  if (world.raycast(from, dir, length + radius) !== null) return null;
  // Fan out from the centre to both shoulders. Parallel rays starting inside a corner could trap a bot there.
  from[1] = y + 1;
  const reach = Math.hypot(length, radius);
  for (const side of [-radius, radius]) {
    dir[0] = (dx * length - dz * side) / reach;
    dir[2] = (dz * length + dx * side) / reach;
    if (world.raycast(from, dir, reach) !== null) return null;
  }
  const floor = world.raycast([nx, y + PROBE_Y, nz], DOWN, PROBE_Y + DROP);
  if (floor === null || floor < PROBE_Y - STEP - 0.001) return null;
  const ny = y + PROBE_Y - floor;
  if (world.raycast([nx, ny + 0.05, nz], UP, 1.7) !== null) return null;
  return [nx, ny, nz];
}

/** Local steering for the browser host. Try at most two strides per tick, even in a blind alley. */
export class QuickBotWalk {
  private heading = 0;
  private detourUntil = 0;
  private checkAt = 0;
  private squeezeUntil = 0;
  private stuckChecks = 0;
  private checkX = 0;
  private checkZ = 0;

  constructor(private side: number) {}

  step(p: Walker, world: PvpWorldQuery, vx: number, vz: number, dt: number, now: number): void {
    const [x, y, z] = p.pos;
    const speed = Math.hypot(vx, vz);
    p.vel = [0, 0, 0];
    if (speed < 0.01 || dt <= 0) {
      this.detourUntil = this.checkAt = this.squeezeUntil = this.stuckChecks = 0;
      return;
    }
    // At 30 Hz a stride is under 20 cm. A delayed tick must still sample the floor, never skip a gap.
    const length = Math.min(speed * dt, 0.25);
    if (now >= this.checkAt) {
      // A corner can leave two individually legal steps cancelling each other. Back out, then try the other side.
      if (this.checkAt && Math.hypot(x - this.checkX, z - this.checkZ) < 0.9) {
        this.side = -this.side;
        // A narrow gap can leave both shoulders brushing walls. Tuck them in briefly while backing out.
        this.heading = Math.abs(vx) > Math.abs(vz) ? Math.atan2(0, -vx) : Math.atan2(-vz, 0);
        this.stuckChecks++;
        this.squeezeUntil = this.detourUntil = now + 650;
      } else {
        this.stuckChecks = 0;
      }
      this.checkX = x;
      this.checkZ = z;
      this.checkAt = now + 1100;
    }
    const squeezing = now < this.squeezeUntil;
    const direct = now >= this.detourUntil;
    if (direct) this.heading = Math.atan2(vz, vx);
    // If wedged on a ledge even after a first escape attempt, allow brushing the wall, still checking the whole stride.
    const radius = !squeezing ? 0.3 : this.stuckChecks > 1 ? 0.04 : 0.14;
    for (let attempt = 0; attempt < 2; attempt++) {
      const next = stride(world, p.pos, Math.cos(this.heading), Math.sin(this.heading), length, radius);
      if (next) {
        p.pos = next;
        p.vel = [(next[0] - x) / dt, (next[1] - y) / dt, (next[2] - z) / dt];
        return;
      }
      // Keep sweeping on the next tick if both probes fail. Commit to a clear heading long enough to pass cover.
      // Most buildings have square corners. Slide along the other axis towards the goal before turning away.
      if (direct && attempt === 0 && Math.min(Math.abs(vx), Math.abs(vz)) > 0.15 * speed) {
        this.heading = Math.abs(vx) < Math.abs(vz) ? Math.atan2(0, vx) : Math.atan2(vz, 0);
      } else {
        this.heading += this.side * (squeezing ? Math.PI / 2 : Math.PI / 4);
      }
      this.detourUntil = now + 420;
    }
  }
}

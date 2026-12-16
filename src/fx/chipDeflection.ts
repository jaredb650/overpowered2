import { Vector3, Vector4 } from 'three';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import type { InstanceRing } from './gpu/ring';

export const CHIP_EJECT = 0.09;
export const MAX_DEFLECTIONS = 8;
const start = new Vector3(), end = new Vector3(), velocity = new Vector3(), moving = new Vector3();
const flight = (age: number) => age + CHIP_EJECT * (1 - Math.exp(-30 * age));

class Candidate {
  ring?: InstanceRing;
  offset = 0;
  death = 0;
  frame = 0;
  readonly velocity = new Vector3();
  readonly origin = new Vector3();
}

/** A small watch list over the original GPU records. No copied particle,
 * second draw, extra impact event or lifetime change on a hit. */
export class ChipDeflection {
  readonly replies = Array.from({ length: MAX_DEFLECTIONS }, () => new Vector4());
  private readonly until = new Float64Array(MAX_DEFLECTIONS);
  private readonly watches = Array.from({ length: 24 }, () => new Candidate());
  private next = 0;
  private checks = 0;
  private previous = -Infinity;
  private active = 0;

  constructor(private readonly ctx: Ctx) {}

  clear(): void {
    this.previous = -Infinity;
    this.checks = this.next = this.active = 0;
    for (const c of this.watches) c.ring = undefined;
    this.until.fill(-Infinity);
  }

  watch(ring: InstanceRing, offset: number): void {
    if (this.checks >= 96) return;
    this.checks++;
    const { render, player, viewmodel, coop, time } = this.ctx;
    if (!viewmodel?.gearDeflect || !Gore6.deflect || !DevFlags.vmBlood || !DevFlags.closeSpatter || !DevFlags.returnSpray ||
        render.qualityLevel === 0 || render.dynamicResolution?.starved || !player?.eye || coop?.world?.notMine()) return;
    const d = ring.data;
    const size = d[offset + 11];
    if (size < 0.004 || size > 0.07 || d[offset + 14] < 0 || d[offset + 14] > 0.99) return;
    start.fromArray(d, offset).sub(player.eye);
    velocity.fromArray(d, offset + 4);
    if (start.lengthSq() > 3.1 ** 2 || start.dot(velocity) >= 0) return;
    const c = this.watches[this.next++ % this.watches.length];
    if (!c.ring) this.active++;
    c.ring = ring;
    c.frame = time.frame;
    c.offset = offset;
    c.velocity.copy(velocity);
    c.origin.fromArray(d, offset);
    c.death = ring.deaths[offset / ring.stride];
  }

  sync(now: number): void {
    this.checks = 0;
    if (!this.active) return;
    const gear = this.ctx.viewmodel?.gearDeflect;
    const previous = this.previous;
    this.previous = now;
    const continuous = gear?.begin(this.ctx) && now > previous && now - previous <= 0.06;
    let casts = 0, sent = 0;
    for (const c of this.watches) {
      const ring = c.ring;
      if (!ring) continue;
      const d = ring.data, o = c.offset;
      const age = now - d[o + 3];
      velocity.fromArray(d, o + 4);
      start.fromArray(d, o);
      // Slot was compacted, overwritten or killed. Its replacement must
      // never inherit the contact. A moved record keeps its ordinary arc.
      if (age > 0.48 || now >= c.death || ring.deaths[o / ring.stride] !== c.death ||
          !start.equals(c.origin) || !velocity.equals(c.velocity) || d[o + 14] < 0) {
        c.ring = undefined;
        this.active--;
        continue;
      }
      const age0 = previous - d[o + 3];
      if (!continuous || !gear || age0 < 0 || c.frame === this.ctx.time.frame || sent >= 2 || casts >= 8) continue;
      const t0 = flight(age0), t1 = flight(age), g = d[o + 12];
      start.addScaledVector(velocity, t0);
      end.fromArray(d, o).addScaledVector(velocity, t1);
      start.y += 0.5 * g * t0 * t0;
      end.y += 0.5 * g * t1 * t1;
      if (end.y <= d[o + 13] || end.distanceToSquared(this.ctx.player.eye) > 1.32 ** 2) continue;
      const shrink = Math.min(1, (1 - age / d[o + 7]) / Math.max(0.001, 1 - d[o + 19]));
      const radius = d[o + 11] * shrink * 0.72;
      if (radius < 0.002 || start.distanceToSquared(end) > 0.41 ** 2) continue;
      let i = 0;
      while (i < this.until.length && this.until[i] > now) i++;
      if (i === this.until.length) continue;
      casts++;
      const u = gear.cast(this.ctx, start, end, radius);
      if (u < 0) continue;
      const t = t0 + (t1 - t0) * u;
      velocity.y += g * t;
      // Use the shader's warped time for both velocities. Only
      // the normal component rebounds. The glove absorbs more of the hit.
      moving.copy(gear.motion).multiplyScalar(1 / (t1 - t0)).clampLength(0, 5);
      const relative = velocity.sub(moving);
      const closing = -gear.normal.dot(relative);
      if (closing < 0.32) continue;
      const slide = gear.glove ? 0.61 : 0.82;
      relative.multiplyScalar(slide).addScaledVector(gear.normal, closing * (slide + (gear.glove ? 0.34 : 0.58)));
      velocity.add(moving).clampLength(0, 12);
      this.replies[i].set(velocity.x, velocity.y, velocity.z, t);
      this.until[i] = c.death;
      // A negative restitution encodes one reply and keeps the original
      // floor bounce in the fractional part. This follows GPU compaction.
      d[o + 14] = -(i + 1 + d[o + 14]);
      ring.markDirty(o / ring.stride);
      sent++;
      c.ring = undefined;
      this.active--;
    }
  }
}

import type { Vector3 } from 'three';
import type { Ctx } from '../core/contracts';
import type { ShotSpec } from '../core/gameplay';

/** The regular whizz at quarter speed loses its high end. Give it a bounded
 * pitch in bullet time, retaining the closest point and any named sniper crack. */
export function nearMiss(ctx: Ctx, position: Vector3, sound = 'bullet_whizz', volume = 0.7): void {
  if (sound === 'bullet_whizz' && ctx.time.slowmo < 0.75) {
    ctx.audio.play(sound, { position, volume: volume * 1.35, pitch: 0.55 + 0.4 * ctx.time.slowmo,
      pitchJitter: 0.05, duration: 0.84, unaffectedByTime: true });
  } else {
    ctx.audio.play(sound, { position, volume, pitchJitter: 0.1 });
  }
}

/** One falling whistle just behind the report, even for a fan of pellets.
 * Use the real clock for spacing and slowmo for pitch so hit-stop alone stays quiet. */
export class BulletFlight {
  private last = -Infinity;

  reset(): void { this.last = -Infinity; }

  play(ctx: Ctx, spec: ShotSpec, from: Vector3, to: Vector3): void {
    const { realElapsed, slowmo } = ctx.time;
    if (slowmo >= 0.75 || slowmo <= 0 || realElapsed - this.last < 0.14
      || (spec.type && spec.type !== 'bullet' && spec.type !== 'pellet')
      || spec.tracer === 'plasma' || spec.tracer === 'rail' || spec.tracer === 'augerSpall'
      || from.distanceToSquared(ctx.player.eye) > 4 || from.distanceToSquared(to) < 9) return;
    this.last = realElapsed;
    const scatter = spec.type === 'pellet';
    ctx.audio.play('bullet_flyby', {
      delay: 0.045, pitch: (scatter ? 0.61 : 0.51) + slowmo * 0.42, pitchJitter: 0.07,
      volume: scatter ? 0.87 : 0.72, unaffectedByTime: true,
    });
  }
}

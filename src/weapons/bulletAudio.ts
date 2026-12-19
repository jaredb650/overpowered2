import type { Vector3 } from 'three';
import type { Ctx, RayHit } from '../core/contracts';
import type { ShotSpec } from '../core/gameplay';
import { SURFACE_SOUND } from './data';

type Round = Pick<ShotSpec, 'source' | 'type' | 'load' | 'tracer' | 'impactCaliber' | 'impactFx'>;

// Player and co-op shots carry the fitted caliber. AI and mounted guns usually only supply a source.
function caliber(shot: Round): ShotSpec['impactCaliber'] {
  if (shot.tracer === 'rail' || shot.tracer === 'plasma' || shot.source === 'lance'
    || shot.load === 'rubber' || shot.load === 'flash') return;
  if (shot.type && shot.type !== 'bullet' && shot.type !== 'pellet') return;
  if (shot.impactCaliber) return shot.impactCaliber;
  // Explosive fragments and AUGER spall use the pellet damage type too.
  if (shot.type === 'pellet') return;
  if (shot.impactFx === 'slug' || shot.tracer === 'snipe') return 'heavy';
  switch (shot.source) {
    case 'smg': case 'rivet': case 'autoraffica': case 'tacker': case 'sprig':
    case 'elite_smg': case 'ally_pistol': return 'light';
    case 'gunner': case 'elite_gunner': case 'ally_shotgun': return 'buck';
    case 'sabot': case 'piledriver': case 'furrow': case 'sniper': case 'elite_sniper':
    case 'ally_sniper': case 'emplacement': case 'enemy_emplacement': case 'frame_vulcan30_ap':
    case 'gunship_gun': case 'tank_gun': return 'heavy';
    default: return 'rifle';
  }
}

/** One positional report per entry. A penetration's exit keeps its quieter debris sound. */
export function bulletImpact(ctx: Ctx, wall: RayHit, shot: Round, volume = 1,
  door = ctx.world?.objects?.isWoodenDoor?.(wall.collider) === true): void {
  const { point: position, surface, collider } = wall;
  const size = caliber(shot);
  if (!size || surface === 'energy' || surface === 'lava' || surface === 'flesh') {
    if (!door) ctx.audio.play(SURFACE_SOUND[surface], { position, volume: volume * 0.9, pitchJitter: 0.06 });
    return;
  }
  const timber = door || ctx.world?.objects?.isWoodenStructure?.(collider) === true;
  const id = `impact_${size}_${timber ? 'wood' : surface}`;
  // Separate the crack from the muzzle report. Cap propagation time so a distant automatic burst stays responsive.
  const delay = Math.min(0.085, position.distanceTo(ctx.player.eye) / 343);
  ctx.audio.play(id, { position, volume, delay });
}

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

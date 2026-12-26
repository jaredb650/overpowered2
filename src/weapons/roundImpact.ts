import type { Vector3 } from 'three';
import { wallContact } from '../world/wallFinish';
import type { Ctx, ImpactSurface, RayHit } from '../core/contracts';
import type { ShotSpec } from '../core/gameplay';

export type Round = Pick<ShotSpec, 'source' | 'type' | 'load' | 'tracer' | 'impactCaliber' | 'impactFx'>;

// Player and co-op shots carry the fitted caliber. AI and mounted guns usually only supply a source.
export function caliber(shot: Round): ShotSpec['impactCaliber'] {
  if (shot.tracer === 'rail' || shot.tracer === 'plasma' || shot.source === 'lance'
    || shot.load === 'rubber' || shot.load === 'flash') return;
  if (shot.type && shot.type !== 'bullet' && shot.type !== 'pellet') return;
  if (shot.impactCaliber) return shot.impactCaliber;
  // Explosive fragments and AUGER spall use the pellet damage type too.
  if (shot.type === 'pellet') return;
  if (shot.impactFx === 'slug' || shot.tracer === 'snipe') return 'heavy';
  if (shot.source.endsWith('_hmg')) return 'heavy';
  switch (shot.source) {
    case 'smg': case 'rivet': case 'autoraffica': case 'tacker': case 'sprig':
    case 'elite_smg': case 'ally_pistol': return 'light';
    case 'gunner': case 'elite_gunner': case 'ally_shotgun': return 'buck';
    case 'sabot': case 'piledriver': case 'furrow': case 'sniper': case 'elite_sniper':
    case 'jackal_auto_turret': case 'ally_emplacement':
    case 'ally_sniper': case 'emplacement': case 'enemy_emplacement': case 'frame_vulcan30_ap':
    case 'gunship_gun': case 'tank_gun': return 'heavy';
    default: return 'rifle';
  }
}

// Use the fitted cartridge even when the gun has no impactScale or a perk changed
// the tracer. One pellet gets a small pit, regardless of the damage of the load.
export function bulletScale(shot: Round, scale: number): number {
  switch (caliber(shot)) {
    case 'buck': return Math.min(scale, 0.36);
    case 'light': return Math.min(scale, 0.55);
    case 'heavy': return Math.max(scale, 1.8);
    default: return scale;
  }
}

/** Write the visible contact to `at`. Destructible doors cut their own holes. */
export function bulletSurface(ctx: Ctx, wall: RayHit, dir: Vector3, at: Vector3): ImpactSurface | null {
  const finish = wallContact(wall.collider, wall.point, wall.normal, dir, at);
  const objects = ctx.world?.objects;
  if (!finish && objects?.isWoodenDoor?.(wall.collider)) return null;
  const known = objects?.finishAt?.(wall.collider, at, wall.normal) ?? finish;
  if (known) return known;
  return objects?.isWoodenStructure?.(wall.collider) ? 'wood' : wall.surface;
}

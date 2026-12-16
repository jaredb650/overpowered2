import type { Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import type { Enemy } from './Enemy';
import { soldierOf } from './outpost/soldier';

const NEAR = 12;
const CONTACT_MEMORY = 1.5;

type Contact = EnemyInstance & Partial<Pick<Enemy, 'nonHostile' | 'doomed' | 'quarry' | 'attackPhase' | 'hasLos'>>;

/** A personal sighting counts. Shared squad intel and hearing the finishing
 * shot do not turn everyone on the map into an eyewitness. */
export function threatensPlayer(ctx: Ctx, enemy: Contact): boolean {
  if (!enemy.alive || enemy.nonHostile || enemy.doomed || enemy.scriptedNpc) return false;
  const s = soldierOf(enemy);
  if (s && !s.fighting && !s.fake) return false;
  if (enemy.position.distanceToSquared(ctx.player.position) <= NEAR * NEAR) return true;
  if (enemy.quarry && enemy.quarry !== ctx.player) return false;
  if (s?.sees) return true;
  if (s?.foe?.alive) return false;
  if (enemy.attackPhase === 'windup' || enemy.attackPhase === 'active') return true;
  return s ? ctx.time.elapsed - Math.max(s.playerSeenAt, s.firedAt) < CONTACT_MEMORY : !!enemy.hasLos;
}

export function underThreat(ctx: Ctx, except?: EnemyInstance): boolean {
  for (const e of ctx.enemies.alive) if (e !== except && threatensPlayer(ctx, e)) return true;
  return false;
}

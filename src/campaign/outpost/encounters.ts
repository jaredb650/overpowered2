import { Box3, Vector3 } from 'three';
import type { Enemy } from '../../enemies/Enemy';

// Only these squads have to be found to advance. Keep the crew on the flat
// side of the berms and the indoor fights on their own floor. Doors to the
// kitchen, Sally Hall and the Stack are player routes out of these fights.
const apron = new Box3(new Vector3(-104, -3.5, 14), new Vector3(104, 6, 104));
export const CLEAR_FIGHTS: Readonly<Record<string, { tags: readonly string[]; bounds: Box3 }>> = {
  softskins: {
    tags: ['lz.rim', 'soft.first', 'soft.second'],
    bounds: apron,
  },
  mess: {
    tags: ['mess.floor', 'mess.west', 'mess.east'],
    bounds: new Box3(new Vector3(14, -0.5, -69), new Vector3(56, 4.6, -46)),
  },
  plates: {
    tags: ['plate.front', 'plate.back', 'plate.round'],
    bounds: new Box3(new Vector3(12, -0.5, -44), new Vector3(56, 4.6, -16)),
  },
};

const byTag = new Map(Object.values(CLEAR_FIGHTS).flatMap(f => f.tags.map(tag => [tag, f.bounds] as const)));

export function confineDefender(e: Enemy, tag: string): void {
  e.combatBounds = byTag.get(tag) ?? null;
  // A truck can be destroyed on the approach, before it crosses the
  // player barrier. Spill the crew onto the playable end of the same road.
  if (e.combatBounds === apron && Math.abs(e.position.x) > apron.max.x) {
    e.position.x = Math.sign(e.position.x) * (apron.max.x - 1);
    e.groundSampleAt.set(e.position.x, e.position.z);
    e.lastProgress.copy(e.position);
    e.windowStart.copy(e.position);
  }
}

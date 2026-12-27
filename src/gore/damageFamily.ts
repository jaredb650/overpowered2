import type { DamageInfo } from '../core/contracts';
import { woundSource } from './calibre';

/** Kept separate from damage, break and armour rules. These are visual responses. */
export const Family = {
  none: 0, rapid: 1, heavy: 2, spread: 3, blunt: 4, edge: 5, blast: 6, heat: 7, energy: 8, vehicle: 9,
} as const;
export type DamageFamily = typeof Family[keyof typeof Family];

const heavy = new Set([
  'judge', 'harrow', 'ultramag', 'awl', 'furrow', 'sabot', 'auger', 'autocannon', 'howitzer',
  'piledriver', 'buzzsaw', 'stakegun', 'gaff', 'mattock', 'billhook', 'ally_sniper', 'door_gun',
  'frame_rail', 'frame_vulcan30_ap', 'ally_tiamat_vulcan30', 'jackal_hmg', 'emplacement',
]);

/** The same source can send pellets and a slug, or a direct hit and a blast. */
export function damageFamily(d: Pick<DamageInfo, 'type' | 'source' | 'load' | 'vaporize' | 'armour' | 'shieldMode'>): DamageFamily {
  if (d.type === 'true' || d.load === 'rubber' || d.load === 'flash') return Family.none;
  if (d.type === 'shock' || d.vaporize || d.source === 'lance' || d.source === 'viper_lance') return Family.energy;
  switch (d.type) {
    case 'melee':
    case 'crush':
      return d.source.endsWith('_roadkill') || d.source === 'frame_foot' || d.source === 'frame_charge'
        || d.source === 'ally_tiamat_car_throw' ? Family.vehicle : Family.blunt;
    case 'slash': return Family.edge;
    case 'explosive': return Family.blast;
    case 'fire': return d.source === 'burn' ? Family.none : Family.heat;
    case 'pellet': return Family.spread;
    case 'bullet':
      if (d.source === 'ally_shotgun' || d.source === 'frame_shotgun' || d.source === 'shotgun'
        || d.source === 'deuce' || d.source === 'thresher' || d.source === 'quiver_flechette') return Family.spread;
      return heavy.has(woundSource(d)) || d.armour === 'heavy' ? Family.heavy : Family.rapid;
  }
}

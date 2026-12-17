import { isDart, type DamageInfo, type HeadOutcome } from '../core/contracts';

type HeadRound = Pick<DamageInfo, 'type' | 'source' | 'load' | 'vaporize'>;
export type HeadImpact = 'rifle' | 'heavyRifle' | 'slug' | 'buck';

/** A pellet can also be a fragment from a shell. Only the shotgun families
 * get the wide break. Darts and non-lethal loads keep their original hit. */
export function headImpact(d: HeadRound): HeadImpact | undefined {
  if (d.vaporize || isDart(d.load) || d.load === 'flash' || d.load === 'rubber') return;
  switch (d.source) {
    case 'shotgun': case 'thresher': case 'deuce': case 'mattock': case 'billhook':
      return d.type === 'pellet' ? 'buck' : d.type === 'bullet' ? 'slug' : undefined;
    case 'harrow': case 'gimlet': case 'flail': case 'shear': case 'ally_rifle': case 'ally_carbine':
      return d.type === 'bullet' ? 'rifle' : undefined;
    case 'awl': case 'furrow': case 'sabot': case 'auger': case 'ally_sniper':
      return d.type === 'bullet' ? 'heavyRifle' : undefined;
  }
}

/** One cosmetic roll, shared by the live kill and the corpse damage path.
 * "hole" keeps the fitted anatomy, including any break made by the exit.
 * A counted volley gets one roll at threshold, never one per pellet. */
export function roundTrauma(type: DamageInfo['type'], heavy: boolean, amount: number, fitted: boolean, roll: number,
  impact?: HeadImpact, pellets = 0): HeadOutcome {
  let attached: number, burst: number;
  if (impact === 'buck') {
    if (!heavy || pellets < 2) return 'hole';
    const load = Math.min(1, Math.max(0, (amount * pellets - 40) / 60 + (pellets - 2) * 0.15));
    attached = 0.23 - load * 0.14;
    burst = 0.08 + load * 0.16;
  } else if (impact === 'slug' || impact === 'heavyRifle') {
    attached = 0.09;
    burst = impact === 'slug' || amount >= 250 ? 0.33 : 0.19;
  } else if (impact === 'rifle') {
    const force = Math.min(1, Math.max(0, (amount - 25) / 40));
    attached = 0.37 - 0.21 * force;
    burst = 0.03 + 0.07 * force;
  } else {
    const extreme = amount >= 150;
    const volley = type === 'pellet';
    attached = volley ? 0.87 : extreme ? 0.8 : heavy ? 0.91 : 0.95;
    burst = volley ? 0.05 : extreme ? 0.08 : heavy ? 0.03 : 0.01;
  }
  if (roll < attached) return 'hole';
  // A rig without a fitted head keeps its surface wound on a partial roll.
  if (roll >= 1 - burst) return 'burst';
  return fitted ? 'partial' : impact ? 'hole' : 'burst';
}

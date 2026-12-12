import type { DamageInfo, HeadOutcome } from '../core/contracts';

/** One cosmetic roll, shared by the live kill and the corpse damage path. */
export function roundTrauma(type: DamageInfo['type'], heavy: boolean, amount: number, fitted: boolean, roll: number): HeadOutcome {
  const extreme = amount >= 150;
  const volley = type === 'pellet';
  const attached = volley ? 0.55 : extreme ? 0.2 : heavy ? 0.7 : 0.9;
  const burst = volley ? 0.1 : extreme ? 0.5 : heavy ? 0.05 : 0.01;
  if (roll < attached) return 'hole';
  return fitted && roll < 1 - burst ? 'partial' : 'burst';
}

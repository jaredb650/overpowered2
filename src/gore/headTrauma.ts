import type { DamageInfo, HeadOutcome } from '../core/contracts';

/** One cosmetic roll, shared by the live kill and the corpse damage path. */
export function roundTrauma(type: DamageInfo['type'], heavy: boolean, amount: number, fitted: boolean, roll: number): HeadOutcome {
  const extreme = amount >= 150;
  const volley = type === 'pellet';
  const attached = volley ? 0.87 : extreme ? 0.8 : heavy ? 0.91 : 0.95;
  const burst = volley ? 0.05 : extreme ? 0.08 : heavy ? 0.03 : 0.01;
  if (roll < attached) return 'hole';
  return fitted && roll < 1 - burst ? 'partial' : 'burst';
}

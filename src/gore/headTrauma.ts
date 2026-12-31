import { woundSource } from './calibre';
import { Vector3 } from 'three';
import { HumanoidBone as B } from '../characters/rig';
import { isDart, type CharacterInstance, type DamageInfo, type FaceFit, type HeadOutcome } from '../core/contracts';

type HeadRound = Pick<DamageInfo, 'type' | 'source' | 'load' | 'vaporize' | 'shieldMode'>;
export type HeadImpact = 'rifle' | 'heavyRifle' | 'slug' | 'buck';

/** Same lower bound for a fitted crossing and for the extra break on death. */
export const belowCranium = (fit: FaceFit, y: number): boolean => y < fit.eyeY - 0.015 * fit.scale;

const local = new Vector3();

/** The neck and jaw share the head's health pool. A fatal hit there keeps
 * the actual wounds (including a real exit and any broken facial parts)
 * without rolling those up into a missing skull or a replacement stump. */
export function localHeadOutcome(char: CharacterInstance, d: DamageInfo, outcome: HeadOutcome, point = d.point): HeadOutcome {
  if ((outcome !== 'partial' && outcome !== 'burst') || d.headBurst || d.vaporize ||
      (d.type !== 'bullet' && d.type !== 'pellet')) return outcome;
  const head = char.bones[B.head];
  if (!head || char.rig.bones[B.head]?.name !== 'head' || char.rig.bones[B.hips]?.name !== 'hips') return outcome;
  if (d.bone === B.neck) return 'hole';
  const fit = char.faceFit;
  const y = head.worldToLocal(local.copy(point)).y;
  // Reduced-detail humanoids can lack a fitted interior. Use the same
  // clearance below the centre of their head capsule in that case.
  const hit = char.rig.bones[B.head]!.hit;
  const low = fit ? belowCranium(fit, y) : hit && y < (hit.from[1] + hit.to[1]) * 0.5 - 0.015 * char.rig.height / 1.85;
  return low ? 'hole' : outcome;
}

/** A pellet can also be a fragment from a shell. Only the shotgun families
 * get the wide break. Darts and non-lethal loads keep their original hit. */
export function headImpact(d: HeadRound): HeadImpact | undefined {
  if (d.vaporize || isDart(d.load) || d.load === 'flash' || d.load === 'rubber') return;
  switch (woundSource(d)) {
    case 'shotgun': case 'thresher': case 'deuce': case 'mattock': case 'billhook':
      return d.type === 'pellet' ? 'buck' : d.type === 'bullet' ? 'slug' : undefined;
    case 'harrow': case 'gimlet': case 'flail': case 'shear': case 'ally_rifle': case 'ally_carbine':
      return d.type === 'bullet' ? 'rifle' : undefined;
    case 'awl': case 'furrow': case 'sabot': case 'auger': case 'ally_sniper':
      return d.type === 'bullet' ? 'heavyRifle' : undefined;
  }
}

/**
 * How a skull that is to break breaks, for any round at all. `headImpact` only names the guns whose odds it changes; the rest (the
 * magnums, the cannons, the submachine guns) got one of five ready-made broken heads put on in place of his own.
 */
export function breakShape(d: HeadRound & Pick<DamageInfo, 'amount'>): HeadImpact | undefined {
  const named = headImpact(d);
  if (named || d.vaporize || isDart(d.load) || d.load === 'flash' || d.load === 'rubber') return named;
  if (d.type === 'pellet') return 'buck';
  return d.type === 'bullet' ? d.amount >= 90 ? 'heavyRifle' : 'rifle' : undefined;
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

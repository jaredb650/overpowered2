/**
 * Maker Sets & Cross-Item Synergies (docs/proposals/implants-v2.md sections 5 & 6).
 * Pure queries over the currently fitted Implants (Streaks + Hardware) and Brain Chips,
 * zero Three.js dependencies, so Procurement, HUD, Progression, and Tests all share one truth.
 */
import { CHIPS, type ChipId } from '../contracts/chips';
import { IMPLANTS, MAKERS, MAKER_ORDER, type ImplantId, type MakerDef, type MakerId } from './implants';

export interface MakerStatus {
  maker: MakerDef;
  count: number;
  twoPiece: boolean;
  threePiece: boolean;
  members: (ImplantId | ChipId)[];
}

export type SynergyId =
  | 'scrambledTagged'
  | 'taggedBounty'
  | 'volatileDecoy'
  | 'arterialHarvest'
  | 'chainCookOff'
  | 'massDefection'
  | 'ghostLoop'
  | 'warpMomentum'
  | 'aerialRefuel'
  | 'flashFreeze'
  | 'revolvingCredit'
  | 'hotSwap'
  | 'tacticalNet';

export interface SynergyDef {
  id: SynergyId;
  name: string;
  requires: string;
  effect: string;
  /** Two implants that can be suggested to one another before either is bought. */
  pair?: readonly [ImplantId, ImplantId];
}

export const SYNERGIES: Readonly<Record<SynergyId, SynergyDef>> = {
  scrambledTagged: {
    id: 'scrambledTagged', name: 'Neural Audit', requires: 'Scramble (any loadout)',
    effect: 'Scrambled enemies are automatically Tagged (wall-penetrating HP/plates/vitals & +50% bounty).',
  },
  taggedBounty: {
    id: 'taggedBounty', name: 'Invoiced Kill', requires: 'Tag, Scramble, Bounty Lens or Executioner',
    effect: 'Killing any Tagged enemy pays +50% credits in Procurement & Defense shops.',
  },
  volatileDecoy: {
    id: 'volatileDecoy', name: 'Volatile Intern', requires: 'Decoy + Blast Boots or Blast Lining',
    effect: 'Decoy detonates for 160 explosive damage (7 m, 0 self-damage) when destroyed or expired.',
  },
  arterialHarvest: {
    id: 'arterialHarvest', name: 'Arterial Harvest', requires: 'Bloodhound + Butcher or Frenzy',
    effect: 'Limb severs during Bloodhound double bleed damage and heal +5 HP on bleeding kill.',
  },
  chainCookOff: {
    id: 'chainCookOff', name: 'Chain Cook-Off', requires: 'Cook Off + Chain Reaction',
    effect: 'Cook Off detonations count as explosion kills toward triggering Chain Reaction.',
  },
  massDefection: {
    id: 'massDefection', name: 'Hostile Takeover', requires: 'Dread + Voice Box',
    effect: 'Enemies panicked by Dread gain +35% surrender chance for immediate Voice Box recruitment.',
  },
  ghostLoop: {
    id: 'ghostLoop', name: 'Ghost Loop', requires: 'Phase + Unseen',
    effect: 'Kills made while breaking Phase trigger Unseen (+1.5 s Phase extension & +40% mag refill).',
  },
  warpMomentum: {
    id: 'warpMomentum', name: 'Warp Momentum', requires: 'Blink + Momentum',
    effect: 'Blinking during Momentum preserves full speed and adds +4 m/s forward exit impulse.',
  },
  aerialRefuel: {
    id: 'aerialRefuel', name: 'Aerial Refuel', requires: 'Jump Jet + Dive Bomber', pair: ['jumpJet', 'diveBomber'],
    effect: 'Airborne kills immediately refill 45% Jump Jet fuel and +1 air dash charge.',
  },
  flashFreeze: {
    id: 'flashFreeze', name: 'Flash Freeze', requires: 'Cold Front + Spring Heels', pair: ['coldFront', 'springHeels'],
    effect: 'During Cold Front, slide jumps, double jumps and wall jumps also release a freezing pulse.',
  },
  revolvingCredit: {
    id: 'revolvingCredit', name: 'Revolving Credit', requires: 'Repo Man + Salvage Coil', pair: ['repoMan', 'salvageCoil'],
    effect: 'Every pickup repairs 8 extra armour while Repo Man is active.',
  },
  hotSwap: {
    id: 'hotSwap', name: 'Hot Swap', requires: 'Switchback + Dash Loader', pair: ['switchback', 'dashLoader'],
    effect: 'During Switchback, dash reloads use no reserves.',
  },
  tacticalNet: {
    id: 'tacticalNet', name: 'Tactical Net', requires: 'Uplink + Sonar or Tag',
    effect: 'All Sonar dead/alive ragdoll readouts and Tag overlays replicate across every co-op screen.',
  },
};

/** Returns the Maker of any Implant or Brain Chip, or null for Off-Label units. */
export function makerOf(id: ImplantId | ChipId): MakerId | null {
  if (Object.hasOwn(IMPLANTS, id)) return IMPLANTS[id as ImplantId].maker;
  if (Object.hasOwn(CHIPS, id)) return CHIPS[id as ChipId].maker;
  return null;
}

/**
 * Counts fitted items per Maker across Streaks, Hardware, and Brain Chips.
 * Returns only Makers with >=1 fitted item, sorted highest count first then catalogue order.
 */
export function activeMakerSets(
  fittedImplants: Iterable<ImplantId>,
  fittedChips: Iterable<ChipId>,
): MakerStatus[] {
  const buckets = new Map<MakerId, (ImplantId | ChipId)[]>();
  for (const id of fittedImplants) {
    const m = IMPLANTS[id]?.maker;
    if (!m) continue;
    let list = buckets.get(m);
    if (!list) {
      list = [];
      buckets.set(m, list);
    }
    list.push(id);
  }
  for (const id of fittedChips) {
    const m = CHIPS[id]?.maker;
    if (!m) continue;
    let list = buckets.get(m);
    if (!list) {
      list = [];
      buckets.set(m, list);
    }
    list.push(id);
  }
  const out: MakerStatus[] = [];
  for (const id of MAKER_ORDER) {
    const members = buckets.get(id);
    if (!members || members.length === 0) continue;
    out.push({
      maker: MAKERS[id],
      count: members.length,
      twoPiece: members.length >= 2,
      threePiece: members.length >= 3,
      members,
    });
  }
  out.sort((a, b) => b.count - a.count);
  return out;
}

/** Fast lookup of how many fitted pieces belong to `maker`. */
export function makerCount(
  maker: MakerId,
  fittedImplants: Iterable<ImplantId>,
  fittedChips: Iterable<ChipId>,
): number {
  let n = 0;
  for (const id of fittedImplants) if (IMPLANTS[id]?.maker === maker) n++;
  for (const id of fittedChips) if (CHIPS[id]?.maker === maker) n++;
  return n;
}

export const hasMaker2 = (maker: MakerId, implants: Iterable<ImplantId>, chips: Iterable<ChipId>): boolean =>
  makerCount(maker, implants, chips) >= 2;

export const hasMaker3 = (maker: MakerId, implants: Iterable<ImplantId>, chips: Iterable<ChipId>): boolean =>
  makerCount(maker, implants, chips) >= 3;

/** Evaluates whether a named cross-item synergy is active for the current fitted loadout. */
export function hasSynergy(
  id: SynergyId,
  fittedImplants: ReadonlySet<ImplantId>,
  fittedChips: readonly ChipId[],
): boolean {
  const hasChip = (c: ChipId) => fittedChips.includes(c);
  switch (id) {
    case 'scrambledTagged': return hasChip('scramble');
    case 'taggedBounty': return hasChip('tag') || hasChip('scramble') || fittedImplants.has('bountyLens') || fittedImplants.has('executioner');
    case 'volatileDecoy': return hasChip('decoy') && (fittedImplants.has('blastBoots') || fittedImplants.has('blastLining'));
    case 'arterialHarvest': return hasChip('bloodhound') && (fittedImplants.has('butcher') || fittedImplants.has('frenzy'));
    case 'chainCookOff': return hasChip('cookOff') && fittedImplants.has('chainReaction');
    case 'massDefection': return hasChip('dread') && fittedImplants.has('voiceBox');
    case 'ghostLoop': return hasChip('phase') && fittedImplants.has('unseen');
    case 'warpMomentum': return hasChip('blink') && fittedImplants.has('momentum');
    case 'aerialRefuel':
    case 'flashFreeze':
    case 'revolvingCredit':
    case 'hotSwap':
      return SYNERGIES[id].pair!.every(item => fittedImplants.has(item));
    case 'tacticalNet': return hasChip('uplink') && (hasChip('sonar') || hasChip('tag'));
  }
}

/** Lists all currently active named cross-item synergies. */
export function activeSynergies(
  fittedImplants: ReadonlySet<ImplantId>,
  fittedChips: readonly ChipId[],
): SynergyDef[] {
  const out: SynergyDef[] = [];
  for (const def of Object.values(SYNERGIES)) {
    if (hasSynergy(def.id, fittedImplants, fittedChips)) out.push(def);
  }
  return out;
}

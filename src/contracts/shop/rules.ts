/**
 * The Crucible's shop as plain functions over a snapshot of the run (`ShopView`), as Outpost Defense's economy.ts is: what is
 * sold, at what price, and why a row cannot be had now. No three.js and no ctx. index.ts takes the snapshot and carries out.
 */
import type { ModId, WeaponId } from '../../core/gameplay';
import {
  HARDWARE_ORDER, HARDWARE_SLOT_WARES, HARDWARE_START_SLOTS, IMPLANTS, STREAK_ORDER,
  STREAK_SLOT_WARES, STREAK_START_SLOTS, upgradePrice, upgradeWave,
  type ImplantFamily, type ImplantId, type StreakTier,
} from '../../progression/implants';
import { CHIPS, CHIP_ORDER, CHIP_SLOT_WARES, CHIP_START_SLOTS, type ChipId } from '../chips';
import { inPlay } from '../../weapons/families';
import { MODS, MOD_ORDER } from '../../weapons/mods';
import { keepsAGun } from '../../weapons/handover';
import { ACTIVE } from '../select';
import { MOD_WARES, SUPPLY_ORDER, SUPPLY_WARES, WEAPON_WARES, WEAPON_WARE_ORDER, lockWave, type SupplyId, type Ware } from './data';

/** A ware from another module (implant, slot, chip) with its lock as this game releases it. */
const released = (w: Ware): Ware => ({ ...w, wave: lockWave(ACTIVE.def.id, w.wave) });

export type ShopAct =
  | { kind: 'weapon'; id: WeaponId } | { kind: 'mod'; id: ModId }
  /** A Streak or Hardware implant, a Mk II/III Streak upgrade, or a Streak/Hardware slot unlock. */
  | { kind: 'implant'; id: ImplantId }
  | { kind: 'upgrade'; id: ImplantId }
  | { kind: 'slot'; id: number; family?: ImplantFamily }
  /** A brain chip (contracts/chips.ts), or chip slot 3 / 4. */
  | { kind: 'chip'; id: ChipId } | { kind: 'chipSlot'; id: number }
  /** Resupply at the pod: ammunition, health or armour, as often as it is wanted. */
  | { kind: 'supply'; id: SupplyId };

export interface ShopView {
  credits: number;
  /** Between waves. Nothing is bought or fitted during one. */
  inBreak: boolean;
  /** The last wave cleared. */
  cleared: number;
  owned: ReadonlySet<WeaponId>;
  mods: ReadonlySet<ModId>;
  fitted: ReadonlySet<ModId>;
  /** Implants bought this run, fitted now, Streak slots open, Hardware slots open, and Streak Mk tiers. */
  implants: ReadonlySet<ImplantId>;
  implantsFitted: ReadonlySet<ImplantId>;
  slots: number;
  hardwareSlots?: number;
  implantTiers?: ReadonlyMap<ImplantId, StreakTier>;
  /** Brain chips bought this run, fitted now in slot order, and the chip slots open. */
  chips: ReadonlySet<ChipId>;
  chipsFitted: readonly ChipId[];
  chipSlots: number;
  /** The resupplies that would do nothing now: every reserve, the health or the armour already full. */
  full?: ReadonlySet<SupplyId>;
  /** Cheat: every wave lock in the shop (weapons, mods, implants, brain chips, slots, upgrades) is lifted. */
  wavesUnlocked?: boolean;
  /** The free shop (data.ts `SHOP_FREE`, The Sandbox): everything can be had with no credits, and nothing is charged. */
  free?: boolean;
}

export interface ShopOffer {
  act: ShopAct;
  ware: Ware;
  /** Owned already: a weapon in hand, or a mod/implant/chip bought (then the row fits or takes it off). */
  owned: boolean;
  /** A mod/implant/chip fitted now. */
  fitted: boolean;
  /** Shut until this wave has been cleared: the lock the menu shows. */
  locked: boolean;
  /** Why the row does nothing now, or null. */
  why: string | null;
  /** An implant: the fitted implant sharing its exclusiveGroup, which fitting replaces. */
  replaces?: ImplantId | null;
  /** A chip: the one in the last slot, which fitting this takes out when every slot is full. */
  replacesChip?: ChipId | null;
  /** Current Mk tier (1..3) on a streak implant, or target tier (2..3) on an upgrade row. */
  tier?: StreakTier;
  upgradeTo?: 2 | 3;
  /** A gun owned: what selling it back pays, and why it cannot be sold now, or null. */
  refund?: number;
  sell?: string | null;
}

const between = (v: ShopView): string | null => (v.inBreak ? null : 'Between waves only');
const afford = (price: number, v: ShopView): string | null => (!v.free && price > v.credits ? `Need ${price - v.credits} more` : null);
const lockOf = (w: Ware, v: ShopView): boolean => !v.wavesUnlocked && w.wave > v.cleared;
const lockLine = (w: Ware): string => `Released after wave ${w.wave}`;

/** Issued with every run, never sold: listed so the catalogue is the whole arsenal. */
export const issued = (w: Ware): boolean => w.price === 0;

/**
 * Every weapon a player can hold on this page, in the menu's order: the guns for sale and the issued ones. A weapon not in play
 * here (`?slot8=old`'s Piledriver, the melee four without `?melee=four`) is not listed.
 */
export const listedWeapons = (): WeaponId[] => WEAPON_WARE_ORDER.filter(inPlay);

export function weaponOffers(v: ShopView, wares = WEAPON_WARES): ShopOffer[] {
  return listedWeapons().map(id => {
    const ware = wares[id]!;
    const owned = v.owned.has(id);
    const locked = lockOf(ware, v);
    const why = owned ? (issued(ware) ? 'Issued' : 'Owned') : locked ? lockLine(ware) : between(v) ?? afford(ware.price, v);
    const sale = owned ? { refund: refundFor(id, v, wares), sell: sellWhy(id, v, wares) } : {};
    return { act: { kind: 'weapon', id }, ware, owned, fitted: false, locked, why, ...sale };
  });
}

/** A gun sold back pays this share of its price and of every mod held for it, which go with it. */
export const SELL_RATE = 0.5;

/** What selling `id` back pays now: half its price and half its mods', rounded down. An issued gun pays nothing. */
export function refundFor(id: WeaponId, v: ShopView, wares = WEAPON_WARES): number {
  let paid = wares[id]!.price;
  for (const m of MOD_ORDER) if (MODS[m].weapon === id && v.mods.has(m)) paid += MOD_WARES[m].price;
  return issued(wares[id]!) || v.free ? 0 : Math.floor(paid * SELL_RATE);
}

/** Why `id` cannot be sold back now, or null: it must be owned, bought (not issued), not the last gun, and in a break. */
export function sellWhy(id: WeaponId, v: ShopView, wares = WEAPON_WARES): string | null {
  if (!v.owned.has(id)) return 'Not yours';
  if (issued(wares[id]!)) return 'Issued: not yours to sell';
  if (!keepsAGun(v.owned, id)) return 'Your last gun';
  return between(v);
}

/** A mod bought is fitted or taken off with the same row, free. Either needs the gun, and a break. */
export function modOffers(v: ShopView): ShopOffer[] {
  return MOD_ORDER.map(id => {
    const ware = MOD_WARES[id];
    const owned = v.mods.has(id);
    const locked = !owned && lockOf(ware, v);
    const gun = v.owned.has(MODS[id].weapon);
    const why = !gun ? 'Needs its gun' : locked ? lockLine(ware) : between(v) ?? (owned ? null : afford(ware.price, v));
    return { act: { kind: 'mod', id }, ware, owned, fitted: v.fitted.has(id), locked, why };
  });
}

function familyImplantOffers(v: ShopView, family: ImplantFamily): ShopOffer[] {
  const slotWares = family === 'hardware' ? HARDWARE_SLOT_WARES : STREAK_SLOT_WARES;
  const startSlots = family === 'hardware' ? HARDWARE_START_SLOTS : STREAK_START_SLOTS;
  const openSlots = family === 'hardware' ? (v.hardwareSlots ?? HARDWARE_START_SLOTS) : v.slots;
  const order = family === 'hardware' ? HARDWARE_ORDER : STREAK_ORDER;

  let fittedCount = 0;
  for (const f of v.implantsFitted) if (IMPLANTS[f]?.family === family) fittedCount++;

  const slots: ShopOffer[] = [];
  for (let n = startSlots + 1; n <= slotWares.length; n++) {
    const ware = released(slotWares[n - 1]!);
    const owned = openSlots >= n;
    const locked = !owned && lockOf(ware, v);
    const why = owned ? 'Open' : locked ? lockLine(ware) : openSlots < n - 1 ? `Open slot ${n - 1} first` : between(v) ?? afford(ware.price, v);
    slots.push({ act: { kind: 'slot', id: n, family }, ware, owned, fitted: false, locked, why });
  }

  const items: ShopOffer[] = [];
  const upgrades: ShopOffer[] = [];
  for (const id of order) {
    const d = IMPLANTS[id];
    const ware = released({ price: d.price, wave: d.wave, lore: d.lore });
    const owned = v.implants.has(id);
    const fitted = v.implantsFitted.has(id);
    const locked = !owned && lockOf(ware, v);
    let replaces: ImplantId | null = null;
    if (d.exclusiveGroup) {
      for (const f of v.implantsFitted) if (f !== id && IMPLANTS[f]?.exclusiveGroup === d.exclusiveGroup) replaces = f;
    }
    const full = !fitted && !replaces && fittedCount >= openSlots;
    const why = locked ? lockLine(ware) : between(v) ?? (full ? 'No free slot' : owned ? null : afford(ware.price, v));
    const tier: StreakTier = family === 'streak' ? (v.implantTiers?.get(id) ?? 1) : 1;
    items.push({ act: { kind: 'implant', id }, ware, owned, fitted, locked, why, replaces, tier });

    // Owned Streak Implants below Mk III expose a Mk II / Mk III upgrade row.
    if (family === 'streak' && owned && tier < 3) {
      const next = (tier + 1) as 2 | 3;
      const uWare = released({
        price: upgradePrice(id, next),
        wave: upgradeWave(id, next),
        lore: `Upgrades ${d.name} to Mk ${next === 2 ? 'II' : 'III'}: +${next === 2 ? 25 : 50}% duration, ${next === 2 ? 25 : 20} s rearm, +${next === 2 ? 15 : 30}% effect magnitude.`,
      });
      const uLocked = lockOf(uWare, v);
      const uWhy = uLocked ? lockLine(uWare) : between(v) ?? afford(uWare.price, v);
      upgrades.push({
        act: { kind: 'upgrade', id }, ware: uWare, owned: false, fitted: false, locked: uLocked,
        why: uWhy, tier, upgradeTo: next,
      });
    }
  }
  return [...slots, ...items, ...upgrades];
}

/** Streak Implants page: Streak slots 3–4, all 20 Streak Implants, and Mk II/III upgrades for owned streaks. */
export function streakOffers(v: ShopView): ShopOffer[] {
  return familyImplantOffers(v, 'streak');
}

/** Hardware page: Hardware slots 2–4, all 15 Hardware units, and 3 Off-Label units. */
export function hardwareOffers(v: ShopView): ShopOffer[] {
  return familyImplantOffers(v, 'hardware');
}

/** Combined Streak + Hardware offers (used by Outpost Defense Infirmary and legacy callers). */
export function implantOffers(v: ShopView): ShopOffer[] {
  return [...streakOffers(v), ...hardwareOffers(v)];
}

/**
 * Brain Chips page: chip slots 3 & 4, then all 14 Brain Chips. A chip bought is fitted or taken out with the same row,
 * free; with every slot full it takes the last slot's place.
 */
export function chipOffers(v: ShopView): ShopOffer[] {
  const slots: ShopOffer[] = [];
  for (let n = CHIP_START_SLOTS + 1; n <= CHIP_SLOT_WARES.length; n++) {
    const slotWare = released(CHIP_SLOT_WARES[n - 1]!);
    const open = v.chipSlots >= n;
    const slotLocked = !open && lockOf(slotWare, v);
    const why = open ? 'Open' : slotLocked ? lockLine(slotWare) : v.chipSlots < n - 1 ? `Open slot ${n - 1} first` : between(v) ?? afford(slotWare.price, v);
    slots.push({ act: { kind: 'chipSlot', id: n }, ware: slotWare, owned: open, fitted: false, locked: slotLocked, why });
  }
  const chips = CHIP_ORDER.map((id): ShopOffer => {
    const d = CHIPS[id];
    const ware = released({ price: d.price, wave: d.wave, lore: d.lore });
    const owned = v.chips.has(id);
    const fitted = v.chipsFitted.includes(id);
    const locked = !owned && lockOf(ware, v);
    const replacesChip = fitted || v.chipsFitted.length < v.chipSlots ? null : v.chipsFitted[v.chipSlots - 1] ?? null;
    const why = locked ? lockLine(ware) : between(v) ?? (owned ? null : afford(ware.price, v));
    return { act: { kind: 'chip', id }, ware, owned, fitted, locked, why, replacesChip };
  });
  return [...slots, ...chips];
}

/** Ammunition, health and armour, at the head of the weapons page. Never owned: shut only while full, or out of a break. */
export function supplyOffers(v: ShopView): ShopOffer[] {
  return SUPPLY_ORDER.map(id => {
    const ware = SUPPLY_WARES[id];
    const why = between(v) ?? (v.full?.has(id) ? 'Full' : afford(ware.price, v));
    return { act: { kind: 'supply', id }, ware, owned: false, fitted: false, locked: false, why };
  });
}

/** The row for `act`, as the menu shows it. */
export function offerFor(act: ShopAct, v: ShopView): ShopOffer | undefined {
  const list = act.kind === 'supply' ? supplyOffers(v) : act.kind === 'weapon' ? weaponOffers(v) : act.kind === 'mod' ? modOffers(v)
    : act.kind === 'chip' || act.kind === 'chipSlot' ? chipOffers(v) : implantOffers(v);
  return list.find(o => {
    if (o.act.kind !== act.kind || o.act.id !== act.id) return false;
    if (act.kind === 'slot' && o.act.kind === 'slot') return (o.act.family ?? 'streak') === (act.family ?? 'streak');
    return true;
  });
}

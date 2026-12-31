/**
 * Pure logic for Procurement's slot catalogue (Mods page) and grouped Weapons page (docs/proposals/shop-redesign.md, path B).
 * No DOM and no three.js, so every grouping, preview, stat comparison and slot-angle rule is directly tested in catalogue.test.ts.
 */
import type { ModId, WeaponId } from '../../core/gameplay';
import type { ShopOffer } from '../../contracts/shop/rules';
import { WEAPONS as DEFS, WEAPON_ORDER, type WeaponDef } from '../../weapons/data';
import { MODS, MOD_ORDER, modsClash, type ModDef } from '../../weapons/mods';
import { standing } from './order';

/** Canonical display order for known mod slots. Unknown future slots sort alphabetically after these; Always on is last. */
const SLOT_ORDER: readonly string[] = [
  'sight', 'handle', 'chamber', 'ammo', 'barrel', 'length', 'muzzle', 'mag', 'loader',
  'trigger', 'choke', 'hammer', 'grip', 'stock', 'furniture', 'forend', 'shield', 'motor', 'bus', 'helix', 'capacitor', 'ball',
];

const SLOT_TITLES: Readonly<Record<string, string>> = {
  sight: 'Sight',
  handle: 'Carry handle',
  chamber: 'Calibre',
  ammo: 'Ammo',
  barrel: 'Barrel',
  length: 'Length',
  muzzle: 'Muzzle',
  mag: 'Magazine',
  loader: 'Loader',
  trigger: 'Trigger',
  choke: 'Choke',
  hammer: 'Hammer',
  grip: 'Grip',
  stock: 'Stock',
  furniture: 'Furniture',
  forend: 'Forend',
  shield: 'Shield',
  motor: 'Motor',
  bus: 'Bus',
  helix: 'Helix',
  capacitor: 'Capacitor',
  ball: 'Payload',
};

const cmp = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

/**
 * The gun's fitted mods with `mod` swapped in (matching `Weapons.fitMod`: mods that clash take each other off, `modsClash`:
 * the same slot, or a slot one shuts, as the Harrow's SD barrel shuts the muzzle; other mods stack; another gun's are ignored).
 * A hovered mod that is already fitted gives the gun's build as it is.
 */
export function previewMods(fittedOnGun: ReadonlySet<ModId>, mod: ModId): Set<ModId> {
  const weapon = MODS[mod].weapon;
  const out = new Set<ModId>();
  for (const m of fittedOnGun) {
    if (MODS[m]?.weapon !== weapon) continue;
    out.add(m);
  }
  if (out.has(mod)) return out;
  for (const m of out) if (modsClash(m, mod)) out.delete(m);
  out.add(mod);
  return out;
}

/** Every fitted mod on the same gun that fitting `mod` would take off (none if `mod` is already fitted), in `MOD_ORDER`. */
export function replacedMods(fittedOnGun: ReadonlySet<ModId>, mod: ModId): ModId[] {
  if (fittedOnGun.has(mod)) return [];
  return MOD_ORDER.filter(m => fittedOnGun.has(m) && modsClash(m, mod));
}

/** The first fitted mod that fitting `mod` would take off, or null if none (or if `mod` is already fitted). */
export function replacedMod(fittedOnGun: ReadonlySet<ModId>, mod: ModId): ModId | null {
  return replacedMods(fittedOnGun, mod)[0] ?? null;
}

/**
 * The shop's word when fitting `mod` takes off a mod of another slot (the SD barrel and a muzzle device), or null when every
 * mod it replaces shares its slot. The Harrow's integrated sight and Flat Top have words of their own.
 */
export function clashNote(mod: ModId, replaced: readonly ModId[]): string | null {
  const other = replaced.find(m => MODS[m].slot !== MODS[mod].slot);
  if (!other) return null;
  const shut = MODS[mod].excludes?.includes(MODS[other].slot!) ? mod : other;
  const device = shut === mod ? other : mod;
  if (MODS[device].slot === 'forend') return `The ${MODS[shut].name} brings its own shroud, so no ${MODS[device].name.toLowerCase()} goes over it.`;
  if (MODS[device].slot === 'handle') return `The ${MODS[shut].name.toLowerCase()} is built into the carry handle the ${MODS[device].name} removes.`;
  return `The ${MODS[shut].name} is its own suppressor and leaves no muzzle to attach a ${MODS[device].name.toLowerCase()} to. `
    + 'Procurement does not fit accessories to accessories.';
}

/** Fitted mods belonging only to `gun`. */
export function fittedForGun(gun: WeaponId, fitted: ReadonlySet<ModId>): Set<ModId> {
  const out = new Set<ModId>();
  for (const m of fitted) if (MODS[m]?.weapon === gun) out.add(m);
  return out;
}

/** The Quiver has no magazine and no stock: what its parts are called on it. */
const QUIVER_TITLES: Readonly<Record<string, string>> = { ammo: 'Warhead', loader: 'Pod', mag: 'Reload', stock: 'Rear vent', helix: 'Right click' };

/** Tiles a slot column holds before it folds in two (the Quiver's ten warheads), and how many columns wide it then is. */
export const FOLD_OVER = 6;
export const columnSpan = (tiles: number): 1 | 2 => (tiles > FOLD_OVER ? 2 : 1);

/** Human-readable column/slot title. A `sight` slot holding only Akimbo / Riot shield reads as "Off hand". */
export function slotTitle(slot: string | undefined, mods?: readonly ModId[]): string {
  if (!slot) return 'Always on';
  if (mods && mods.length > 0 && mods.every(id => MODS[id]?.weapon === 'quiver')) {
    const own = QUIVER_TITLES[slot];
    if (own) return own;
  }
  if (slot === 'ammo' && mods && mods.length > 0 && mods.every(id => MODS[id]?.weapon === 'satchel')) return 'Charge';
  if (slot === 'sight' && mods && mods.length > 0) {
    const offhandOnly = mods.every(id => {
      const p = MODS[id]?.patch;
      return Boolean(p?.akimbo || p?.shield);
    });
    if (offhandOnly) return 'Off hand';
    const hasOffhand = mods.some(id => Boolean(MODS[id]?.patch.akimbo || MODS[id]?.patch.shield));
    if (hasOffhand) return 'Sight / off hand';
  }
  return SLOT_TITLES[slot] ?? (slot.charAt(0).toUpperCase() + slot.slice(1));
}

/** Sort rank for a slot key (`undefined` = Always on, always last). */
export function slotRank(slot: string | undefined): number {
  if (!slot) return 9999;
  const idx = SLOT_ORDER.indexOf(slot);
  return idx >= 0 ? idx : 1000;
}

export interface SlotColumn {
  /** `ModDef.slot`, or `null` for the "Always on" stackable column. */
  slot: NonNullable<ModDef['slot']> | null;
  title: string;
  rule: 'one of these' | 'all of these stack';
  /** Fixed order: price ascending, then name, so nothing jumps after a purchase. */
  offers: ShopOffer[];
}

/**
 * Builds the slot columns for `gun` directly from `MODS`, `ModDef.slot` and `offers`.
 * Only slots the gun actually uses appear; order inside each slot is fixed (price ascending, then name).
 */
export function buildSlotColumns(gun: WeaponId, offers: readonly ShopOffer[]): SlotColumn[] {
  const buckets = new Map<string, { slot: NonNullable<ModDef['slot']> | null; offers: ShopOffer[] }>();
  for (const o of offers) {
    if (o.act.kind !== 'mod') continue;
    const def = MODS[o.act.id];
    if (def.weapon !== gun) continue;
    const key = def.slot ?? '__free__';
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { slot: def.slot ?? null, offers: [] };
      buckets.set(key, bucket);
    }
    bucket.offers.push(o);
  }
  const cols: SlotColumn[] = [...buckets.values()].map(b => {
    const sorted = [...b.offers].sort((a, c) =>
      a.ware.price - c.ware.price
      || cmp(MODS[a.act.id as ModId].name, MODS[c.act.id as ModId].name),
    );
    const modIds = sorted.map(o => o.act.id as ModId);
    return {
      slot: b.slot,
      title: slotTitle(b.slot ?? undefined, modIds),
      rule: b.slot ? 'one of these' : 'all of these stack',
      offers: sorted,
    };
  });
  cols.sort((a, b) =>
    slotRank(a.slot ?? undefined) - slotRank(b.slot ?? undefined)
    || cmp(a.title, b.title),
  );
  return cols;
}

export interface GunModSummary {
  total: number;
  fitted: number;
  owned: number;
  /** Unowned and currently unlocked mods available to buy. */
  toBuy: number;
  /** Unowned and still wave-locked mods. */
  locked: number;
  /** Lowest price among all mods for this gun, or null if it has no mods. */
  minPrice: number | null;
  /** Per-slot breakdown in canonical slot order. */
  slots: { title: string; count: number; stackable: boolean }[];
}

/** Counts and slot breakdown for one gun, built from the live mod offers. */
export function gunModSummary(gun: WeaponId, offers: readonly ShopOffer[]): GunModSummary {
  const cols = buildSlotColumns(gun, offers);
  let total = 0;
  let fitted = 0;
  let owned = 0;
  let toBuy = 0;
  let locked = 0;
  let minPrice: number | null = null;
  for (const c of cols) {
    for (const o of c.offers) {
      total++;
      if (o.fitted) fitted++;
      if (o.owned) owned++;
      else if (o.locked) locked++;
      else toBuy++;
      if (o.ware.price > 0 && (minPrice === null || o.ware.price < minPrice)) minPrice = o.ware.price; // a free mod is no price to start from
    }
  }
  return {
    total,
    fitted,
    owned,
    toBuy,
    locked,
    minPrice,
    slots: cols.map(c => ({ title: c.title, count: c.offers.length, stackable: c.slot === null })),
  };
}

/**
 * Short plain count for a gun's rail row on the Mods page: "4 fitted · 9 to buy", "0 fitted · 1 later" (mods still locked
 * until a later wave are counted apart from the ones you can buy now), "4 fitted · all bought".
 */
export function railCounts(sum: Pick<GunModSummary, 'total' | 'fitted' | 'toBuy' | 'locked'>): string {
  const parts = [`${sum.fitted} fitted`];
  if (sum.toBuy > 0) parts.push(`${sum.toBuy} to buy`);
  if (sum.locked > 0) parts.push(`${sum.locked} later`);
  if (sum.toBuy === 0 && sum.locked === 0) parts.push('all bought');
  return parts.join(' · ');
}

/** The guns the Mods rail lists: owned guns that have at least one mod in this contract (owned order kept). */
export function railGuns(ownedGuns: readonly WeaponId[], offers: readonly ShopOffer[]): WeaponId[] {
  return ownedGuns.filter(g => gunModSummary(g, offers).total > 0);
}

/** Owned weapons in canonical `WEAPON_ORDER` (key order), filtered to guns present in `weaponOffers`. */
export function ownedGunsInOrder(weaponOffers: readonly ShopOffer[]): WeaponId[] {
  const owned = new Set<WeaponId>();
  for (const o of weaponOffers) if (o.act.kind === 'weapon' && o.owned) owned.add(o.act.id);
  return WEAPON_ORDER.filter(id => owned.has(id));
}

/** Weapon kinds for the Weapons page, derived from `WeaponDef.slot` and `mode`. */
export type WeaponKind = 'Rifles' | 'Pistols' | 'Shotguns' | 'Precision' | 'Explosives' | 'Heavy' | 'Special' | 'Melee';

export const KIND_ORDER: readonly WeaponKind[] = ['Rifles', 'Shotguns', 'Pistols', 'Precision', 'Explosives', 'Heavy', 'Special', 'Melee'];

export function weaponKind(id: WeaponId): WeaponKind {
  const d = DEFS[id];
  if (d.mode === 'melee' || d.slot === 5) return 'Melee';
  switch (d.slot) {
    case 1: return 'Rifles';
    case 2: return 'Shotguns';
    case 3: return 'Explosives';
    case 4: return 'Precision';
    case 6: return 'Pistols';
    case 8: return 'Heavy';
    default: return 'Special';
  }
}

export interface WeaponsPageGroup {
  title: string;
  kind: 'yours' | 'resupply' | 'catalog';
  offers: ShopOffer[];
}

/**
 * Groups the Weapons page: your owned guns first (in key order), then Resupply in its own group,
 * then the remaining unowned guns grouped by kind (inside each kind: available, short of credits, locked; then price, then name).
 */
export function groupWeaponsPage(supply: readonly ShopOffer[], weapons: readonly ShopOffer[]): WeaponsPageGroup[] {
  const groups: WeaponsPageGroup[] = [];
  const orderIdx = new Map<WeaponId, number>(WEAPON_ORDER.map((id, i) => [id, i]));
  const yours = weapons
    .filter(o => o.act.kind === 'weapon' && o.owned)
    .sort((a, b) => (orderIdx.get(a.act.id as WeaponId) ?? 999) - (orderIdx.get(b.act.id as WeaponId) ?? 999));
  if (yours.length > 0) groups.push({ title: 'Yours', kind: 'yours', offers: yours });
  if (supply.length > 0) groups.push({ title: 'Resupply', kind: 'resupply', offers: [...supply] });

  const byKind = new Map<WeaponKind, ShopOffer[]>();
  for (const o of weapons) {
    if (o.act.kind !== 'weapon' || o.owned) continue;
    const k = weaponKind(o.act.id);
    const list = byKind.get(k) ?? [];
    list.push(o);
    byKind.set(k, list);
  }
  for (const k of KIND_ORDER) {
    const list = byKind.get(k);
    if (!list || list.length === 0) continue;
    list.sort((a, b) =>
      standing(a.why) - standing(b.why)
      || a.ware.price - b.ware.price
      || cmp(DEFS[a.act.id as WeaponId].name, DEFS[b.act.id as WeaponId].name),
    );
    groups.push({ title: k, kind: 'catalog', offers: list });
  }
  return groups;
}

/* --- Stat bars comparing current build against build after Enter (green gains, red losses) --- */

const log01 = (v: number, lo: number, hi: number): number =>
  Math.min(1, Math.max(0.04, Math.log(Math.max(lo * 0.5, v) / lo) / Math.log(hi / lo)));

const perPull = (d: WeaponDef): number => d.damage * Math.max(1, d.pellets);
const rpmOf = (d: WeaponDef): number => (60 / d.interval) * (d.akimbo ? 2 : 1);
const fmtSec = (s: number): string => {
  const two = s.toFixed(2);
  return `${two.endsWith('0') ? s.toFixed(1) : two} s`;
};

interface StatMetric {
  id: string;
  label: string;
  core: boolean;
  applies(a: WeaponDef, b: WeaponDef): boolean;
  /** Normalized 0..1 where higher is always better (faster reload/aim, tighter spread, lower recoil = higher bar). */
  bar(d: WeaponDef): number;
  text(d: WeaponDef): string;
  /** Raw numeric comparison used to detect meaningful change. */
  raw(d: WeaponDef): number;
  eps: number;
}

const METRICS: readonly StatMetric[] = [
  {
    id: 'damage', label: 'Damage', core: true, applies: () => true,
    bar: d => log01(perPull(d), 8, 1200),
    text: d => `${Math.round(perPull(d))}${d.pellets > 1 ? ` (${d.pellets}x)` : ''}`,
    raw: d => perPull(d), eps: 0.4,
  },
  {
    id: 'rate', label: 'Rate', core: true, applies: () => true,
    bar: d => log01(rpmOf(d), 40, 1800),
    text: d => `${Math.round(rpmOf(d))} rpm`,
    raw: d => rpmOf(d), eps: 0.5,
  },
  {
    id: 'mag', label: 'Magazine', core: true, applies: () => true,
    bar: d => (d.bottomless ? 1 : log01(Math.max(1, d.magSize), 1, 200)),
    text: d => (d.bottomless ? '∞' : String(d.magSize)),
    raw: d => (d.bottomless ? 9999 : d.magSize), eps: 0.1,
  },
  {
    id: 'reload', label: 'Reload', core: true, applies: (a, b) => !a.bottomless || !b.bottomless,
    bar: d => Math.max(0.06, Math.min(1, 1 - d.reloadTime / 3.4)),
    text: d => fmtSec(d.reloadTime),
    raw: d => -d.reloadTime, eps: 0.01,
  },
  {
    id: 'aim', label: 'Aim time', core: false, applies: (a, b) => Boolean(a.ads && b.ads),
    bar: d => Math.max(0.06, Math.min(1, 1 - (d.ads?.time ?? 0.25) / 0.42)),
    text: d => `${(d.ads?.time ?? 0).toFixed(2)} s`,
    raw: d => -(d.ads?.time ?? 0), eps: 0.002,
  },
  {
    id: 'zoom', label: 'Zoom', core: false, applies: (a, b) => Boolean(a.ads && b.ads),
    bar: d => Math.max(0.06, Math.min(1, (d.ads?.zoom ?? 0) / 0.8)),
    text: d => `${Math.round((d.ads?.zoom ?? 0) * 100)}%`,
    raw: d => d.ads?.zoom ?? 0, eps: 0.005,
  },
  {
    id: 'penetration', label: 'Penetration', core: false, applies: (a, b) => a.penetration > 0 || b.penetration > 0,
    bar: d => Math.max(0.04, Math.min(1, d.penetration / 3.2)),
    text: d => `${d.penetration.toFixed(1)} m`,
    raw: d => d.penetration, eps: 0.02,
  },
  {
    id: 'spread', label: 'Spread', core: false, applies: (a, b) => a.spread > 0 || b.spread > 0,
    bar: d => Math.max(0.06, Math.min(1, 1 - d.spread / 0.11)),
    text: d => `${((d.spread * 180) / Math.PI).toFixed(1)}°`,
    raw: d => -d.spread, eps: 0.001,
  },
  {
    id: 'recoil', label: 'Recoil', core: false, applies: (a, b) => a.kick > 0 || b.kick > 0,
    bar: d => Math.max(0.06, Math.min(1, 1 - d.kick / 0.085)),
    text: d => String(Math.round(d.kick * 1000)),
    raw: d => -d.kick, eps: 0.001,
  },
];

export interface StatRow {
  id: string;
  label: string;
  fromBar: number;
  toBar: number;
  fromText: string;
  toText: string;
  changed: boolean;
  /** Positive when `after` is better than `before`, negative when worse, 0 when unchanged. */
  sign: -1 | 0 | 1;
}

export interface StatComparison {
  rows: StatRow[];
  anyChanged: boolean;
}

/**
 * Compares `before` (current build) with `after` (build after Enter).
 * Returns all changed stats plus enough core stats to show at least 4 bars (up to 5 if many stats move).
 */
export function compareBuildStats(before: WeaponDef, after: WeaponDef): StatComparison {
  const all: (StatRow & { core: boolean })[] = [];
  for (const m of METRICS) {
    if (!m.applies(before, after)) continue;
    const rawDiff = m.raw(after) - m.raw(before);
    const fromText = m.text(before);
    const toText = m.text(after);
    const changed = Math.abs(rawDiff) > m.eps || fromText !== toText;
    const sign: -1 | 0 | 1 = !changed ? 0 : rawDiff > 0 ? 1 : rawDiff < 0 ? -1 : 0;
    all.push({
      id: m.id,
      label: m.label,
      fromBar: m.bar(before),
      toBar: m.bar(after),
      fromText,
      toText,
      changed,
      sign,
      core: m.core,
    });
  }
  const changedRows = all.filter(r => r.changed);
  const picked = new Set<string>(changedRows.slice(0, 5).map(r => r.id));
  for (const id of ['damage', 'rate', 'mag']) {
    if (picked.size >= 5) break;
    if (all.some(r => r.id === id) && !picked.has(id)) picked.add(id);
  }
  for (const r of all) {
    if (picked.size >= 4) break;
    if (r.core && !picked.has(r.id)) picked.add(r.id);
  }
  const rows: StatRow[] = all
    .filter(r => picked.has(r.id))
    .map(({ core: _core, ...row }) => row);
  return { rows, anyChanged: changedRows.length > 0 };
}

/**
 * Plain-English one-line summary for mods that move none of the shown stat bars (weapon light, suppressors,
 * red dot sights, riot shield, Quiver/Lance/Kiln special kits, alt ammo, etc.). Falls back to the catalogue lore.
 */
export function describeModEffect(mod: ModId, before: WeaponDef, after: WeaponDef, lore: string): string {
  const def = MODS[mod];
  const p = def.patch;
  const parts: string[] = [];

  if (mod.endsWith('Light')) return 'Projects a bright weapon light in dark rooms. Always on while fitted.';
  if (mod === 'swordEnergy') return 'Replaces the steel edge with a high-energy plasma blade.';
  if (p.muzzle === 'suppressed' || (before.muzzle !== after.muzzle && after.muzzle === 'suppressed')) {
    parts.push('Quiets the report and cuts muzzle flash');
  }
  if (p.shield) return 'Carries a ballistic shield on the off-arm; right click raises it to block frontal fire.';
  if (p.akimbo) return 'Wields a matched twin in the left hand for alternating fire.';
  if (p.launcher) return 'Mounts an underbarrel 40 mm grenade launcher (hold R to switch).';
  if (p.raufoss) return 'Fires explosive penetrator darts that burst on impact and through cover.';
  if (p.flak) return 'Proximity-fused air-burst shells that shred targets with a forward shrapnel cone.';
  if (p.wp) return 'Replaces standard rockets with white-phosphorus incendiary warheads.';
  if (p.cluster) return 'Adds cluster submunition shells (hold R to toggle).';
  if (p.altAmmo && !p.wp && !p.cluster) parts.push(`Adds ${p.altAmmo.label} alt ammo (hold R to toggle)`);
  if (p.load === 'api') parts.push('Armour-piercing rounds that ignite flesh on hit');
  else if (p.load === 'dragon') parts.push('Incendiary magnesium pellets that ignite targets on hit');
  else if (p.load === 'ap') parts.push('Punches through armour plates');
  else if (p.load === 'hp') parts.push('Heavy flesh damage; stopped by armour plates');
  else if (p.load === 'flechette') parts.push('Armour-piercing steel darts that cause bleeding');
  else if (p.load === 'needle') parts.push('High-velocity steel needles that cause bleeding; stopped by armour plates');
  if (p.breath) parts.push('Holds focus zoom 60% longer and cools down 30% faster');
  if (p.select) {
    const modes = p.select.modes.join(' / ');
    parts.push(`Changes fire selector to ${modes} (hold R)`);
  }
  if (p.shell) parts.push(`Faster shell velocity (${p.shell.speed} m/s) and ${p.shell.bossDamage} direct damage vs heavy targets`);

  const special = SPECIAL_EFFECT[mod];
  if (special) return special;
  if (def.weapon === 'quiver' && def.patch.quiver) {
    parts.push('Reconfigures the missile pod behaviour');
  }
  if (def.slot === 'sight' || mod.endsWith('Dot')) {
    if (def.name.toLowerCase().includes('acog') || def.name.includes('4x')) {
      parts.push('4x magnified optic for long-range precision');
    } else if (def.name.toLowerCase().includes('holo')) {
      parts.push('Wide holographic reticle for fast target acquisition');
    } else {
      parts.push('Clean illuminated dot sight for clear target tracking');
    }
  }

  if (parts.length > 0) return `${parts.join('. ')}.`;
  return lore;
}

const SPECIAL_EFFECT: Readonly<Record<string, string>> = {
  sabotHolo: 'Swaps the scope for a holographic ring you aim down the gun with. Quick, close, both eyes open.',
  augerScope: '6x scope with a range dial that turns to whatever you point at, and your rounds in the glass.',
  augerDirector: '4x scope that lights everyone the next shell\'s blast would take, and counts them.',
  augerTungsten: 'No explosion. 1,000 damage, 1,600 to bosses and vehicles, through 2.4 m of wall and six men.',
  augerScab: 'Bursts on the wall and blows the far side off it into whoever is behind.',
  augerHeavy: 'Goes through nothing. The blast is half as wide again and much stronger.',
  augerNear: 'A miss within 2 m still goes off beside him, in the open or behind cover.',
  augerFire: 'The blast sets men alight and leaves burning metal where it landed.',
  augerLate: 'The shell sticks in the man without killing him. A second later it goes off, big, wherever he has got to.',
  augerBrake: 'Every shot knocks down men within 5 m in front of you and to the sides. Fires 25% faster.',
  augerLong: '35% more damage and 0.8 m more wall. Fires slower and is slower to draw.',
  augerShort: 'Twice as quick to draw and aim, and each shot throws you back: aim down to jump. 20% less damage.',
  augerTray: '20 shells. The reload takes a third longer.',
  augerMotor: 'Full auto.',
  augerShield: 'Shots and blasts from the front do 60% less while the Auger is in your hands. You walk a little slower.',
  sabotLong: '12x, 24x and 40x on the wheel. Reads who is in the glass, his health, the darts he takes, and everyone in line behind him. Marks weak points on vehicles.',
  sabotReader: 'Scope that lights every man in it, through walls too. Amber: a dart gets to him. Blue: too much wall.',
  sabotPyro: 'Sets everyone the dart goes through on fire, and the far side of the wall too. 50% more against vehicles.',
  sabotFins: 'The dart bends through up to three more heads standing close to the first man. Aim, and its path is drawn.',
  sabotCoil: '900 damage, through 12 m of wall, and men barely slow it. Fires slower.',
  sabotBinary: 'Fires on the pull and again when you let go.',
  sabotBipod: 'Stand still and the legs drop: far less kick and a much faster rate until you move.',
  quiverCluster: 'Warheads split into cluster bomblets over the impact zone.',
  quiverTandem: 'Tandem shaped charge punches through heavy armour and boss plating.',
  quiverFuse: 'Delayed fuse burrows into targets before detonating for heavy internal blast.',
  quiverFlechette: 'Air-bursts a cone of high-velocity steel darts into groups.',
  quiverMirv: 'Splits each missile mid-flight into multiple warheads onto painted targets.',
  quiverWide: 'Widens the target-painting cone so you lock groups much faster.',
  quiverSpotter: 'Painted targets stay marked and take bonus damage from the salvo.',
  quiverSprint: 'High-thrust motor rockets straight to targets at much higher speed.',
  quiverLoiter: 'Missiles circle overhead and dive onto targets that step out of cover.',
  quiverTop: 'Climbs and plunges straight down onto targets, bypassing frontal shields and cover.',
  quiverOvercharge: 'Holding the paint overcharges the salvo for larger blasts and heavier damage.',
  quiverBraid: 'Right-click salvo becomes one huge breaching blast through the wall. Different with every warhead.',
  quiverAirburst: 'Right-click salvo goes off over their heads and behind cover. Different with every warhead.',
  quiverThermo: 'Fuel-air blast: a travelling wall of pressure that throws everyone it reaches. On the SAM it is absurd.',
  quiverNapalm: 'Bursts into burning pools that stay lit and set anyone near them on fire.',
  quiverArc: 'Lightning that jumps from man to man and leaves them dazed.',
  quiverCryo: 'Freezes everyone near it. Frozen men take triple damage and shatter.',
  quiverGravity: 'Drags everyone nearby into one point, then throws the pile back out.',
  quiverAcid: 'Eats straight through armour plates and leaves a burning pool.',
  quiverRing: 'Right-click salvo opens into a ring around the target and fires inward. Different with every warhead.',
  quiverLine: 'Right-click salvo walks a line of blasts onward from the target. Different with every warhead.',
  quiverSkim: 'Missiles hug the floor, hop low cover and strike from below, throwing men upward.',
  quiverRam: 'Missiles punch clean through two men on the way and still go off at the target.',
  quiverWire: 'Unlocked missiles steer to your crosshair in flight, right-click salvos too.',
  quiverRadar: 'Locks targets through walls out to 45 m. Pair it with Top attack.',
  quiverChain: 'Every missile that goes off throws a smaller one at the next man, twice.',
  quiverVolley: 'Fires every tube at once. Right click becomes two salvos back to back.',
  quiverFeed: 'Reloads any pod more than a third faster.',
  quiverScorch: 'Every launch burns whoever is standing behind you.',
  quiverKicker: 'Every missile kicks you the other way. Aim at the floor to jump.',
  kilnNozzle: 'Pressurised nozzle extends flame reach and tightens the jet.',
  kilnGel: 'Thickened gel sticks to floors, walls and targets, burning longer.',
  kilnThermite: 'Superheated thermite burns through armour plates, tanks, and vehicles at higher damage.',
  kilnTank: 'Draws fuel directly from one combined reserve pool (up to 750) with no reloading.',
  satchelDemo: 'For buildings: brings down walls, columns and whatever they hold up. A plain satchel only makes a hole.',
  satchelMine: 'Lies where it lands and goes off under the first man who steps on it. Takes the legs.',
  satchelClaymore: 'Stands facing the way you threw it and fires a fan of steel balls at anyone in front. Right click fires it too.',
  satchelShaped: 'Sticks anywhere with a trip beam, then sends a jet of copper down it. Kills a line of men or a tank. Little blast.',
  satchelIed: 'Hold fire to plant it, two at most. Right click pulls out the phone\'s antenna, right click again rings it. Be a street away: it kills out to 26 m.',
  satchelTankMine: 'Men walk over it. Vehicles and heavy machines do not: one kills a tank. Clamps on if thrown at a hull.',
  rocketThermo: 'Replaces standard rockets with fuel-air warheads that send out a fast 13 m shockwave.',
  rocketTandem: 'Replaces standard rockets with tandem warheads that strip shields/armour and destroy tanks in one direct hit.',
  rocketBunker: 'Replaces standard rockets with delay-fuzed penetrators that breach through one wall.',
  rocketTripwire: 'Replaces standard rockets with wall-sticking laser tripwire mines (up to 6 active).',
  rocketSiege: 'Spends three rockets on one slow, steerable giant with an 18 m blast. Works with every warhead.',
  rocketBooster: 'Counter-vents launch backblast behind the shoulder, cancelling firing knockback.',
  rocketAirburst: 'Hold fire to dial a mid-air detonation distance and rain shrapnel over cover.',
  lanceScope: 'Adds a magnified 4x optic with extended focus zoom.',
  lanceOvercharge: 'Capacitor holds a higher charge for devastating full-charge beams and balls.',
  lanceQuickCap: 'Rapid-charge capacitor reaches full charge much faster.',
  lancePrism: 'Splits the beam through a prism to sweep wider targets.',
  lanceStorage: 'Storage cell holds extra energy capacity for sustained firing.',
  lanceSticky: 'Plasma balls stick to surfaces and enemies before detonating.',
  lanceArc: 'Plasma balls arc lightning to nearby enemies in flight.',
  lanceImplosion: 'Plasma balls pull nearby enemies inward before imploding.',
  judgeHammer: 'Charges fan-fire locks 30% faster (0.28 s per bar).',
  judgeGrip: 'Raises fan-fire capacity from 3 locks to all 6 chambers.',
  trommelPack: 'Feeds directly from one combined reserve pool (up to 480, or 960 on the Twin) with no reloading; 8% slower movement while the Trommel is held.',
  trommelMotor: 'Spins the barrels faster: 32 rounds/s (up from 25) and 0.45 s spin-up (down from 0.7 s).',
  trommelSight: 'Wire-ring anti-aircraft sight that adds ADS to the Trommel; right click raises the sight and spins the barrels.',
  trommelHolo: 'Fist-sized holographic sight with a huge window and a ring-and-dot reticle; right click raises it and spins the barrels.',
  trommelGear: '25% more rounds a second on top of the motor, but every round scatters in a cone three times as wide.',
  trommelTracer: 'Every fifth round is a bright burning tracer, so you can see where you are shooting. Changes nothing else.',
  trommelAp: 'Most of each round goes through armour plates and on into a second man. 20% less damage to flesh. Stacks with the 12 mm.',
  trommelTwin: 'A second set of barrels: double the fire rate on top of every other mod, double the magazine and double the reserve.',
  harrow9mm: 'Rebuilds the rifle in 9 mm: faster, almost no kick, 30 rounds (40 extended). Weaker, and fades past 40 m.',
  harrow556: 'Rebuilds the rifle in 5.56: a black polymer receiver, faster and steadier, 30 rounds (40 extended). A lighter hit.',
  harrowForend: 'Swaps the handguard for a tall vented polymer one, cut to whichever barrel is fitted.',
  harrowSkeleton: 'Black hollow hinged stock with its own end cap. Handles as the walnut does.',
  harrowFlatTop: 'Removes the carry handle: optics sit low on the rifle, and flip-up backup sights take over without one.',
  gimletCarry: 'Adds a carry handle and front sight post; mounts optics on top for faster draw and aim.',
  gimletHeatShield: 'Perforated heat shield fitted to any barrel length; cuts recoil and muzzle climb.',
  gimletStock: 'Fixed polymer rifle stock; holds focus zoom 60% longer, cools 30% faster, and steadies recoil.',
};

/** Target turntable angles (`yaw` offset from side-on, `pitch` tilt toward viewer; roll is always 0) for each slot. */
export interface GunPose {
  yaw: number;
  pitch: number;
}

const SLOT_ANGLES: Readonly<Record<string, GunPose>> = {
  sight: { yaw: -0.26, pitch: 0.34 },
  handle: { yaw: -0.26, pitch: 0.34 },
  chamber: { yaw: 0.02, pitch: 0.10 },
  forend: { yaw: 0.16, pitch: 0.10 },
  muzzle: { yaw: 0.24, pitch: 0.08 },
  barrel: { yaw: 0.06, pitch: 0.10 },
  length: { yaw: 0.06, pitch: 0.10 },
  choke: { yaw: 0.06, pitch: 0.10 },
  mag: { yaw: -0.18, pitch: 0.03 },
  loader: { yaw: -0.18, pitch: 0.03 },
  capacitor: { yaw: -0.18, pitch: 0.03 },
  trigger: { yaw: -0.34, pitch: 0.14 },
  grip: { yaw: -0.34, pitch: 0.14 },
  hammer: { yaw: -0.34, pitch: 0.14 },
  stock: { yaw: -0.34, pitch: 0.14 },
  ammo: { yaw: -0.12, pitch: 0.18 },
  ball: { yaw: -0.12, pitch: 0.18 },
  motor: { yaw: 0.30, pitch: 0.22 },
  bus: { yaw: 0.30, pitch: 0.22 },
  helix: { yaw: 0.30, pitch: 0.22 },
  shield: { yaw: -0.30, pitch: 0.16 },
  free: { yaw: 0.28, pitch: 0.16 },
};

/**
 * Viewing angle for `GunStage` when hovering a mod of `slot` (or `'free'` for Always on).
 * Sights tilt slightly from above; muzzle and barrel show side-on; magazines and loaders sit low; no roll ever.
 */
export function slotViewAngle(slot: NonNullable<ModDef['slot']> | 'free'): GunPose {
  return SLOT_ANGLES[slot] ?? SLOT_ANGLES.free!;
}


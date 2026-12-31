/**
 * ARBITRATION (PVP): the loadout screen (docs/proposals/pvp.md sections 3 and 9). One screen, two places: full page from the
 * main menu and the server browser, and a compact form over the match while dead or in a spawn room (`inMatch`, key L).
 *
 *   new PvpLoadoutScreen(container).show({ onSave, onClose, inMatch })
 *
 * Five presets down the left, the kit in four tabs in the middle (Weapons, Implants and brain chip, Streaks, Distraint
 * Frame), and on the right a drawing of the gun or the Frame with what is fitted, its PVP numbers worked out live
 * (src/pvp/balance.ts), and the whole kit as a list.
 *
 * The owner's rules, as this screen shows them:
 *   - Mods are unlimited. Every mod that fits the gun can be on at once; there is no count and no budget. The one thing
 *     refused is two mods in the same physical slot (`ModDef.slot`): fitting the second takes the first off, and the
 *     screen says which one went. Nothing is ever dropped without a line saying so.
 *   - The Flail is a rifle. Key 4 cycles the full melee family, starting with the preset choice.
 *   - Two implants, one a class. A choice that cannot be made is greyed and says why.
 *   - Player text says "brain chip", never "chip". There is no Focus brain chip here: PVP has no slow motion.
 *
 * Saving: every change is kept at once (`savePresets`, `saveLoadout`), so nothing is lost if the page closes. `onSave` is
 * called with the loadout the player will spawn with when they press Save, and when they leave with changes not yet sent.
 * Revert puts back what the screen opened with.
 *
 * The rules themselves are plain functions at the top of this file (`toggleLoadoutMod`, `implantBlock`, ...), so the HUD
 * and the tests use them without a screen. DOM only: no three.js. It mounts into any element; its styles are
 * src/ui/css/pvp.css, every class `pvp-`.
 */
import type { ModId, WeaponId } from '../../core/gameplay';
import {
  FRAME_PARTS, FRAME_PRESETS, fitPart, frameStats, partsFor, sameLoadout, shoulderSlots,
  type FrameLoadout, type FramePart, type FramePartId, type FrameSlot,
} from '../../frame/loadout';
import { implantLabel } from '../../progression/data';
import { CLASS_NAMES, CLASS_REGION, IMPLANTS, type ImplantClass } from '../../progression/implants';
import {
  PVP_BRAIN_CHIPS, PVP_BRAIN_CHIP_ORDER, PVP_FRAME, PVP_FRAME_ARM_CLASS, PVP_FRAME_SHOULDER_CLASS, PVP_IMPLANTS, PVP_IMPLANT_ORDER,
  PVP_PLAYER_MAX_HP, PVP_STREAKS, PVP_STREAK_ORDER, PVP_WEAPON_STATS, computePvpDamage, pvpModdedStats, pvpShotsToKill,
  pvpTimeToKill, type PvpWeaponStats,
} from '../../pvp/balance';
import {
  PVP_MAX_IMPLANTS, PVP_MELEE, PVP_NAME_MAX, PVP_PISTOLS, PVP_PRESETS, PVP_RIFLES, PVP_SHOTGUNS, PVP_STREAK_TIERS, clonePvpLoadout,
  isPvpPistol, isPvpRifle, isPvpShotgun, loadLoadout, loadPresets, modConflict, modsFor, saveLoadout, savePresets,
  validateLoadout, validateWeaponMods,
} from '../../pvp/loadout';
import type { PvpBrainChipId, PvpImplantId, PvpLoadout, PvpMeleeId, PvpStarterWeaponId, PvpStreakId, PvpStreakTier } from '../../pvp/types';
import { WEAPONS } from '../../weapons/data';
import { MODS, moddedDef, modsClash } from '../../weapons/mods';
import { div, h, span, type Kid } from '../dom';
import { weaponProfile } from '../icons';
import '../css/pvp.css';

// ---------------------------------------------------------------------------------------------
// The rules, with no screen
// ---------------------------------------------------------------------------------------------

const meleeName = (w: PvpMeleeId): string => w === 'sword' ? 'Katana' : WEAPONS[w].name;
const MELEE_ROLE: Record<PvpMeleeId, string> = {
  sword: 'Fast cuts. Guard bullets or dash slash.',
  greatsword: 'Long reach. Guard bullets or charge a heavy cut.',
  fists: 'Quick jabs. Guard and parry melee only.',
  knife: 'Short reach. Fast cuts and a narrow thrust.',
  baton: 'Quick swings and a precise heavy jab.',
  crowbar: 'Blows punch through armor.',
  shovel: 'Wide swings. Heavy cuts can sever.',
};

export type PvpGunSlot = 'rifle' | 'shotgun' | 'pistol';
export type PvpLoadoutTab = 'weapons' | 'augments' | 'streaks' | 'frame';

export interface PvpGunSlotDef {
  slot: PvpGunSlot;
  /** The number key it is drawn with in a match. */
  key: string;
  label: string;
  pool: readonly PvpStarterWeaponId[];
}

/** The three guns a loadout picks. The Flail is in the rifle pool (owner's decision). */
export const PVP_GUN_SLOTS: readonly PvpGunSlotDef[] = [
  { slot: 'rifle', key: '1', label: 'Rifle', pool: PVP_RIFLES },
  { slot: 'shotgun', key: '2', label: 'Shotgun', pool: PVP_SHOTGUNS },
  { slot: 'pistol', key: '3', label: 'Pistol', pool: PVP_PISTOLS },
];

export const PVP_LOADOUT_TABS: readonly { id: PvpLoadoutTab; label: string }[] = [
  { id: 'weapons', label: 'Weapons' },
  { id: 'augments', label: 'Implants & brain chip' },
  { id: 'streaks', label: 'Streaks' },
  { id: 'frame', label: 'Distraint Frame' },
];

/** What the screen says under the brain chips. PVP has no slow motion of any kind. */
export const PVP_NO_SLOWMO_NOTE = 'Slow-motion disabled in Arbitration. The Focus brain chip is not issued.';

/** Where the preset in use is remembered, beside loadout.ts's own keys. */
export const PVP_ACTIVE_PRESET_KEY = 'op2.pvp.preset.v1';

/** One line a gun, for its card. No numbers here: the numbers on the card are worked out from balance.ts. */
const GUN_ROLE: Readonly<Record<PvpStarterWeaponId, string>> = {
  smg: 'Close-quarters shredder. Lightest handling; fades at range.',
  gimlet: 'Mid-range carbine. Holds its damage a long way out.',
  harrow: 'Battle rifle. Full damage at any range, through thin cover.',
  shear: 'Hyperburst rifle. Every pull opens with two rounds as one.',
  bodkin: 'Flechette bullpup. Its darts go past armor.',
  flail: 'Belt-fed machine gun. Slower on your feet while it fires.',
  shotgun: 'Pump action. One shell point-blank; loads a shell at a time.',
  thresher: 'Full-auto drum. Owns a corridor.',
  deuce: 'Double barrel. Right click fires both.',
  billhook: 'Semi-automatic. A fast second shell.',
  rivet: 'Fast draw, heavy headshots. The finisher.',
  judge: 'Six-shot revolver. Two to the body.',
  ultramag: 'Hand cannon. Two, if one is the head.',
  autoraffica: 'Machine pistol. Smart aim locks bodies only.',
  tacker: 'Full-auto machine pistol. Bullet hose up close.',
  sprig: 'Service pistol. Seventeen rounds, as fast as you can pull.',
};

export const gunOf = (l: PvpLoadout, slot: PvpGunSlot): PvpStarterWeaponId => l[slot];
export const gunModsOf = (l: PvpLoadout, slot: PvpGunSlot): ModId[] => l[`${slot}Mods`];

/** `l` with `gun` in `slot` wearing `mods`. A gun that does not belong in the slot changes nothing. */
export function withGun(l: PvpLoadout, slot: PvpGunSlot, gun: PvpStarterWeaponId, mods: readonly ModId[] = []): PvpLoadout {
  const next = clonePvpLoadout(l);
  const fitted = validateWeaponMods(gun, [...mods]).mods;
  if (slot === 'rifle' && isPvpRifle(gun)) { next.rifle = gun; next.rifleMods = fitted; }
  else if (slot === 'shotgun' && isPvpShotgun(gun)) { next.shotgun = gun; next.shotgunMods = fitted; }
  else if (slot === 'pistol' && isPvpPistol(gun)) { next.pistol = gun; next.pistolMods = fitted; }
  return next;
}

export interface ModToggle {
  loadout: PvpLoadout;
  /** Is the mod on after the toggle? */
  fitted: boolean;
  /** The mod it took the place of, when the slot was held. */
  replaced: ModId | null;
}

/**
 * Turns one mod on or off on the gun in `slot`. There is no limit on how many are on. Turning on a mod whose physical slot
 * already holds another takes that one off and names it in `replaced`; a mod made for another gun changes nothing.
 */
export function toggleLoadoutMod(l: PvpLoadout, slot: PvpGunSlot, mod: ModId): ModToggle {
  const gun = gunOf(l, slot);
  const mods = gunModsOf(l, slot);
  if (!Object.hasOwn(MODS, mod) || MODS[mod].weapon !== gun) return { loadout: l, fitted: mods.includes(mod), replaced: null };
  if (mods.includes(mod)) return { loadout: withGun(l, slot, gun, mods.filter(m => m !== mod)), fitted: false, replaced: null };
  const replaced = modConflict(mods, mod);
  return { loadout: withGun(l, slot, gun, [...mods.filter(m => !modsClash(m, mod)), mod]), fitted: true, replaced };
}

/** Every mod that fits the gun, on: what is already chosen stays, and each empty slot takes its first mod. */
export function fitEveryMod(l: PvpLoadout, slot: PvpGunSlot): PvpLoadout {
  const gun = gunOf(l, slot);
  return withGun(l, slot, gun, [...gunModsOf(l, slot), ...modsFor(gun)]);
}

type ModSlot = NonNullable<(typeof MODS)[ModId]['slot']>;
const SLOT_ORDER: readonly ModSlot[] = ['sight', 'handle', 'chamber', 'muzzle', 'barrel', 'length', 'choke', 'mag', 'loader', 'ammo', 'trigger', 'hammer', 'grip', 'stock', 'furniture', 'forend', 'motor', 'bus', 'helix', 'capacitor', 'ball'];
const SLOT_LABEL: Readonly<Record<ModSlot, string>> = {
  sight: 'Sight', handle: 'Carry handle', chamber: 'Calibre', muzzle: 'Muzzle', barrel: 'Barrel', length: 'Barrel length', choke: 'Choke', mag: 'Magazine', loader: 'Loading',
  ammo: 'Ammunition', trigger: 'Trigger group', hammer: 'Hammer', grip: 'Grip', motor: 'Motor', bus: 'MIRV bus', helix: 'Helix charge',
  capacitor: 'Capacitor', ball: 'Plasma ball', stock: 'Stock', furniture: 'Furniture', forend: 'Forend', shield: 'Shield',
};
const isOffHand = (mod: ModId): boolean => MODS[mod].patch.akimbo === true || MODS[mod].patch.shield === true;

export interface ModGroup {
  /** The physical slot its mods share, or null for the mods that have none and stack with everything. */
  slot: ModSlot | null;
  label: string;
  /** Only one of these can be on at a time. */
  exclusive: boolean;
  mods: ModId[];
}

/** A gun's mods by physical slot, the slots first and the free-fitting ones last. */
export function modGroups(weapon: WeaponId): ModGroup[] {
  const all = modsFor(weapon);
  const groups: ModGroup[] = [];
  for (const slot of SLOT_ORDER) {
    const mods = all.filter(m => MODS[m].slot === slot);
    if (!mods.length) continue;
    // On a pistol the "sight" slot is what the other hand carries: a second gun or a riot shield.
    const label = slot === 'sight' && mods.every(isOffHand) ? 'Off hand' : SLOT_LABEL[slot];
    groups.push({ slot, label, exclusive: mods.length > 1, mods });
  }
  const free = all.filter(m => !MODS[m].slot);
  if (free.length) groups.push({ slot: null, label: 'Free fit', exclusive: false, mods: free });
  return groups;
}

const pct = (now: number, was: number): string => {
  const p = Math.round((now / was - 1) * 100);
  return `${p > 0 ? '+' : '−'}${Math.abs(p)}%`;
};
const moved = (now: number, was: number): boolean => was > 0 && now > 0 && Math.abs(now / was - 1) >= 0.005;

/**
 * What one mod does in PVP, in a few words, worked out from the tables and never written by hand: its share of the PVP row
 * (`pvpModdedStats`) first, then what it changes in the gun's handling (`moddedDef`). 'Utility' when it changes neither.
 */
export function modEffect(mod: ModId): string {
  const gun = MODS[mod].weapon as PvpStarterWeaponId;
  if (!Object.hasOwn(PVP_WEAPON_STATS, gun)) return 'Utility';
  const out: string[] = [];
  const was = PVP_WEAPON_STATS[gun];
  const now = pvpModdedStats(gun, [mod]);
  if (moved(now.damage, was.damage)) out.push(`Damage ${pct(now.damage, was.damage)}`);
  if (now.pelletCount !== was.pelletCount) out.push(`${now.pelletCount} ${now.pelletCount === 1 ? 'slug' : 'pellets'}`);
  if (moved(now.rpm, was.rpm)) out.push(`Rate ${pct(now.rpm, was.rpm)}`);
  if (now.magSize !== was.magSize) out.push(`Mag ${now.magSize}`);
  if (moved(now.falloffStart, was.falloffStart)) out.push(`Range ${pct(now.falloffStart, was.falloffStart)}`);
  if (now.armorPiercing && !was.armorPiercing) out.push('Pierces armor');
  const stock = WEAPONS[gun];
  const fit = moddedDef(gun, new Set([mod]));
  if (fit.akimbo && !stock.akimbo) out.push('Two guns');
  if (fit.shield && !stock.shield) out.push('Riot shield on right click');
  if (fit.launcher && !stock.launcher) out.push('Grenade launcher, hold R');
  if (fit.muzzle === 'suppressed' && stock.muzzle !== 'suppressed') out.push('Suppressed');
  if (moved(fit.reloadTime, stock.reloadTime)) out.push(`Reload ${pct(fit.reloadTime, stock.reloadTime)}`);
  if (fit.ads && stock.ads && moved(fit.ads.time, stock.ads.time)) out.push(`Aim time ${pct(fit.ads.time, stock.ads.time)}`);
  if (fit.ads && fit.ads.zoom > (stock.ads?.zoom ?? 0) + 0.01) out.push('More zoom');
  if (fit.spread > 0 && stock.spread > 0 && moved(fit.spread, stock.spread)) out.push(fit.spread < stock.spread ? 'Tighter pattern' : 'Wider pattern');
  if (moved(fit.kick, stock.kick) && fit.kick < stock.kick) out.push('Less kick');
  if (fit.breath && !stock.breath) out.push('Longer focus zoom');
  if (fit.select && fit.select !== stock.select) out.push(fit.select.modes[0] === 'auto' ? 'Full auto' : fit.select.modes[0] === 'burst' ? 'Burst fire' : 'Fire selector');
  if (fit.load === 'dragon' || fit.load === 'api') out.push('Incendiary');
  if (fit.altFan && stock.altFan && fit.altFan !== stock.altFan) out.push(fit.altFan.bars !== stock.altFan.bars ? `Fan ${fit.altFan.bars} shots` : 'Faster fan');
  if (!out.length && /light$/i.test(mod)) out.push('Light, always on');
  if (!out.length && /sight|optic|acog/i.test(MODS[mod].name)) out.push('Optic');
  return out.length ? out.slice(0, 3).join(' · ') : 'Utility';
}

export interface PvpGunReadout {
  stats: PvpWeaponStats;
  /** Torso damage a second, every pellet landing. */
  dps: number;
  bodyDamage: number;
  headDamage: number;
  shotsBody: number;
  shotsHead: number;
  /** Seconds to kill a full-health player, body and head. */
  ttkBody: number;
  ttkHead: number;
  rpm: number;
  mag: number;
}

/** A gun's PVP numbers with these mods on, against a player at full health and no armor. */
export function gunReadout(gun: PvpStarterWeaponId, mods: Iterable<ModId> = []): PvpGunReadout {
  const stats = pvpModdedStats(gun, mods);
  const hit = (zone: 'torso' | 'head'): number => computePvpDamage(gun, 0, zone, { pellets: stats.pelletCount, stats });
  return {
    stats,
    dps: hit('torso') * stats.rpm / 60,
    bodyDamage: hit('torso'),
    headDamage: hit('head'),
    shotsBody: pvpShotsToKill(gun, 'torso', 0, PVP_PLAYER_MAX_HP, stats),
    shotsHead: pvpShotsToKill(gun, 'head', 0, PVP_PLAYER_MAX_HP, stats),
    ttkBody: pvpTimeToKill(gun, 'torso', 0, PVP_PLAYER_MAX_HP, stats),
    ttkHead: pvpTimeToKill(gun, 'head', 0, PVP_PLAYER_MAX_HP, stats),
    rpm: stats.rpm,
    mag: stats.magSize,
  };
}

const fittedImplants = (l: PvpLoadout): PvpImplantId[] => l.implants.filter((id): id is PvpImplantId => !!id);

/**
 * Why this implant cannot be fitted now, as one sentence for its card, or null if it can (or is already on, where a click
 * takes it off). One implant a class; two ports in all.
 */
export function implantBlock(l: PvpLoadout, id: PvpImplantId): string | null {
  const on = fittedImplants(l);
  if (on.includes(id)) return null;
  const cls = IMPLANTS[id].class;
  const holder = on.find(f => IMPLANTS[f].class === cls);
  if (holder) return `The ${CLASS_NAMES[cls]} port holds ${implantLabel(holder)}: one implant a class. Remove it to fit this one.`;
  if (on.length >= PVP_MAX_IMPLANTS) return `Both implant ports are in use (${on.length} of ${PVP_MAX_IMPLANTS}). Remove one to fit this.`;
  return null;
}

/** Fits the implant, or takes it off if it is on. `reason` is set, and nothing changes, when it cannot be fitted. */
export function toggleLoadoutImplant(l: PvpLoadout, id: PvpImplantId): { loadout: PvpLoadout; reason: string | null } {
  const on = fittedImplants(l);
  const reason = implantBlock(l, id);
  if (reason) return { loadout: l, reason };
  const next = clonePvpLoadout(l);
  next.implants = (on.includes(id) ? on.filter(f => f !== id) : [...on, id]) as [PvpImplantId?, PvpImplantId?];
  return { loadout: next, reason: null };
}

/** `l` with this streak on its own rung: one low, one mid, one high. */
export function withStreak(l: PvpLoadout, id: PvpStreakId): PvpLoadout {
  const next = clonePvpLoadout(l);
  next.streaks[PVP_STREAK_TIERS.indexOf(PVP_STREAKS[id].tier)] = id;
  return next;
}

export interface FrameSlotRow {
  /** Unique on the screen: 'leftArm', 'shoulder1', 'paint'. */
  key: string;
  slot: FrameSlot;
  /** Which shoulder mount, for a shoulder. */
  at: number;
  label: string;
  part: FramePartId;
}

const FRAME_SLOT_LABEL: Readonly<Record<FrameSlot, string>> = {
  leftArm: 'Left arm', rightArm: 'Right arm', shoulder: 'Shoulder', legs: 'Legs', cockpit: 'Chassis', head: 'Head', engine: 'Engine',
  expansion: 'Core expansion', paint: 'Livery',
};

/** The Frame's slots as rows, with as many shoulder mounts as its chassis has. */
export function frameSlotRows(f: FrameLoadout): FrameSlotRow[] {
  const one = (slot: Exclude<FrameSlot, 'shoulder'>): FrameSlotRow => ({ key: slot, slot, at: 0, label: FRAME_SLOT_LABEL[slot], part: f[slot] });
  const mounts = shoulderSlots(f);
  const shoulders: FrameSlotRow[] = [];
  for (let i = 0; i < mounts; i++) {
    shoulders.push({ key: `shoulder${i}`, slot: 'shoulder', at: i, label: mounts > 1 ? `Shoulder ${i + 1}` : 'Shoulder', part: f.shoulders[i] ?? 'pod6' });
  }
  return [one('leftArm'), one('rightArm'), ...shoulders, one('cockpit'), one('legs'), one('head'), one('engine'), one('expansion'), one('paint')];
}

const FRAME_CLASS_NAME = { frame_light: 'Light', frame_heavy: 'Heavy', frame_missile: 'Missile', frame_melee: 'Melee' } as const;

/** A Frame weapon's PVP class and what that class does to a player, or '' for a part that is not a weapon. */
export function framePartPvp(part: FramePart): string {
  const cls = part.arm ? PVP_FRAME_ARM_CLASS[part.arm] : part.shoulder ? PVP_FRAME_SHOULDER_CLASS[part.shoulder] : null;
  if (!cls) return '';
  const s = PVP_WEAPON_STATS[cls];
  const blast = s.splashRadius > 0 ? `, ${Math.round(s.splashDamage)} blast in ${s.splashRadius} m` : '';
  return `${FRAME_CLASS_NAME[cls]} class in Arbitration: ${Math.round(s.damage)} a hit at ${Math.round(s.rpm)} a minute${blast}.`;
}

/** One line of a loadout, for a button that opens this screen: "HARROW / SHOTGUN / JUDGE / Thermal brain chip". */
export function loadoutSummary(l: PvpLoadout): { rifle: string; shotgun: string; pistol: string; brainChip: string } {
  return { rifle: WEAPONS[l.rifle].name, shotgun: WEAPONS[l.shotgun].name, pistol: WEAPONS[l.pistol].name, brainChip: PVP_BRAIN_CHIPS[l.brainChip].label };
}

// ---------------------------------------------------------------------------------------------
// Small DOM pieces (the server browser, pvpBrowser.ts, uses the first three too)
// ---------------------------------------------------------------------------------------------

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const browserStore = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function button(cls: string, onClick: () => void, ...kids: Kid[]): HTMLButtonElement {
  const el = h('button', cls, ...kids);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

/** `replaceChildren` that skips what is not there, as `h` does for a new element. */
export function fill(el: Element, ...kids: Kid[]): void {
  el.replaceChildren(...kids.filter((k): k is Node | string => !!k));
}

export function mark<T extends Element>(el: T, attrs: Record<string, string | number | boolean>): T {
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svg(tag: string, attrs: Record<string, string | number> = {}, ...kids: (Element | string)[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const k of kids) el.append(k);
  return el;
}

function gunGlyph(id: WeaponId, cls: string): SVGElement {
  return svg('svg', { class: cls, viewBox: '0 0 96 32', 'aria-hidden': 'true' }, svg('path', { d: weaponProfile(id).d }));
}

const secs = (s: number): string => (Number.isFinite(s) ? `${s.toFixed(2)} s` : '—');
const shots = (n: number): string => (Number.isFinite(n) ? `${n} ${n === 1 ? 'shot' : 'shots'}` : 'cannot');
const whole = (n: number): string => Math.round(n).toLocaleString('en-US');
const mult = (n: number): string => `×${n.toFixed(2).replace(/\.?0+$/, '')}`;

/** Where on the 96 by 32 drawing each kind of mod sits, for its numbered marker. */
const SLOT_ANCHOR: Readonly<Record<ModSlot, readonly [number, number]>> = {
  sight: [44, 4], handle: [38, 7], chamber: [44, 14], muzzle: [93, 12], barrel: [80, 12], length: [72, 12], choke: [88, 12], mag: [50, 27], loader: [42, 22], ammo: [57, 23],
  trigger: [34, 19], hammer: [25, 8], grip: [28, 25], motor: [14, 12], bus: [60, 8], helix: [84, 20],
  capacitor: [48, 8], ball: [68, 12], stock: [6, 15], furniture: [28, 25], forend: [66, 19], shield: [58, 6],
};
function modAnchor(mod: ModId): readonly [number, number] {
  const slot = MODS[mod].slot;
  if (slot) return SLOT_ANCHOR[slot];
  if (/light$/i.test(mod)) return [68, 19];
  if (/lam$/i.test(mod)) return [63, 7];
  if (/can$|suppressor/i.test(mod)) return SLOT_ANCHOR.muzzle;
  if (/stock$/i.test(mod)) return [6, 15];
  if (/gl$/i.test(mod)) return [66, 21];
  if (/bolt$/i.test(mod)) return [37, 10];
  if (/dot$|acog$|holo$/i.test(mod)) return SLOT_ANCHOR.sight;
  if (/mag$|box$|tube$/i.test(mod)) return SLOT_ANCHOR.mag;
  if (/tape$/i.test(mod)) return SLOT_ANCHOR.loader;
  return [48, 14];
}

// ---------------------------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------------------------

export interface PvpLoadoutShowOptions {
  /** The loadout the player will spawn with, made legal. Called on Save, and on the way out if changes were not yet sent. */
  onSave(loadout: PvpLoadout): void;
  onClose(): void;
  /** True: the compact form over a match (dead, or in a spawn room). Save also closes it, and L closes it. */
  inMatch?: boolean;
  /** The preset to open on, 0 to 4. Default: the one last in use. */
  preset?: number;
  tab?: PvpLoadoutTab;
  /** Where presets are kept. Default: the browser's localStorage. Null: nowhere (they last until the page closes). */
  storage?: Store | null;
}

interface Swap { slot: PvpGunSlot; gun: WeaponId; fitted: ModId; replaced: ModId }

export class PvpLoadoutScreen {
  readonly el: HTMLElement;
  private opts: PvpLoadoutShowOptions | null = null;
  private presets: PvpLoadout[] = PVP_PRESETS.map(clonePvpLoadout);
  private active = 0;
  private tab: PvpLoadoutTab = 'weapons';
  private gunSlot: PvpGunSlot = 'rifle';
  private pickingMelee = false;
  private frameSlotKey = 'leftArm';
  private framePeek: FramePartId | null = null;
  private swap: Swap | null = null;
  private note = '';
  /** Changed since `onSave` last heard. */
  private unsent = false;
  private opened: { presets: PvpLoadout[]; active: number } = { presets: [], active: 0 };
  /** The mods each gun wore when it was swapped out, a preset at a time, so swapping back brings them back. */
  private readonly worn = new Map<string, ModId[]>();
  private shown = false;

  private readonly title = span('pvp-title');
  private readonly form = span('pvp-form');
  private readonly tabs = div('pvp-tabs');
  private readonly state = span('pvp-state');
  private readonly rail = div('pvp-rail');
  private readonly body = div('pvp-body');
  private readonly side = div('pvp-side');
  private readonly foot = span('pvp-foot-note');
  private readonly nameInput = h('input', 'pvp-input pvp-preset-name');
  /** Each preset button's name, to change as it is typed. */
  private presetLabels: HTMLElement[] = [];
  private readonly revertBtn: HTMLButtonElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly onKey = (e: KeyboardEvent): void => this.key(e);

  constructor(private readonly container: HTMLElement) {
    this.revertBtn = button('pvp-btn', () => this.revert(), 'Revert');
    this.saveBtn = button('pvp-btn pvp-btn--hot pvp-save', () => this.save(), 'Save loadout');
    this.closeBtn = button('pvp-btn pvp-close', () => this.close(), 'Close');
    this.nameInput.type = 'text';
    this.nameInput.maxLength = PVP_NAME_MAX;
    this.nameInput.spellcheck = false;
    this.nameInput.placeholder = 'Loadout';
    mark(this.nameInput, { 'aria-label': 'Preset name', autocomplete: 'off' });
    this.nameInput.addEventListener('input', () => this.rename(this.nameInput.value));
    this.el = div(
      'pvp-root pvp-lo',
      div(
        'pvp-lo-panel',
        div('pvp-head', div('pvp-head-id', this.form, this.title), this.tabs, div('pvp-head-actions', this.state, this.revertBtn, this.saveBtn, this.closeBtn)),
        div('pvp-lo-main', this.rail, this.body, this.side),
        div('pvp-foot', this.foot, span('pvp-foot-legal', 'The Council accepts no liability for the contents of this form or of the contractor.')),
      ),
    );
    mark(this.el, { role: 'dialog', 'aria-label': 'Arbitration loadout' });
    this.el.style.display = 'none';
    this.container.append(this.el);
  }

  get visible(): boolean {
    return this.shown;
  }

  /** The preset in use as it stands now, made legal: what `onSave` would be given. A copy: changing it changes nothing here. */
  get loadout(): PvpLoadout {
    return validateLoadout(this.presets[this.active]).loadout;
  }

  get activePreset(): number {
    return this.active;
  }

  show(opts: PvpLoadoutShowOptions): void {
    this.opts = opts;
    this.presets = loadPresets(opts.storage);
    this.active = this.startPreset(opts);
    this.opened = { presets: this.presets.map(clonePvpLoadout), active: this.active };
    this.tab = opts.tab ?? 'weapons';
    this.gunSlot = 'rifle';
    this.pickingMelee = false;
    this.frameSlotKey = 'leftArm';
    this.framePeek = null;
    this.swap = null;
    this.note = '';
    this.unsent = false;
    this.worn.clear();
    this.el.classList.toggle('pvp-lo--match', !!opts.inMatch);
    this.form.textContent = opts.inMatch ? 'Form 19-L · Applies at your next spawn' : 'Form 19-L · Section 19: Jurisdictional Dispute Resolution';
    this.title.textContent = opts.inMatch ? 'Respawn loadout' : 'Loadout declaration';
    this.el.style.display = '';
    if (!this.shown) globalThis.addEventListener?.('keydown', this.onKey as EventListener, true);
    this.shown = true;
    this.render();
  }

  hide(): void {
    if (this.shown) globalThis.removeEventListener?.('keydown', this.onKey as EventListener, true);
    this.shown = false;
    this.el.style.display = 'none';
  }

  destroy(): void {
    this.hide();
    this.opts = null;
    this.el.remove();
  }

  // ---- what the player can do; public so the HUD or a test can do it without the mouse ----

  selectPreset(i: number): void {
    if (!Number.isInteger(i) || i < 0 || i >= this.presets.length || i === this.active) return;
    this.active = i;
    this.swap = null;
    this.framePeek = null;
    this.changed(`Preset ${i + 1} in use: ${this.presetName(i)}.`);
  }

  /** The preset in use back to the game's own of that number. */
  resetPreset(): void {
    this.presets[this.active] = clonePvpLoadout(PVP_PRESETS[this.active]!);
    for (const key of [...this.worn.keys()]) if (key.startsWith(`${this.active}:`)) this.worn.delete(key);
    this.swap = null;
    this.changed(`Preset ${this.active + 1} is the issued ${PVP_PRESETS[this.active]!.name} again.`);
  }

  /** Everything back to how the screen opened. */
  revert(): void {
    this.presets = this.opened.presets.map(clonePvpLoadout);
    this.active = this.opened.active;
    this.worn.clear();
    this.swap = null;
    this.changed('Reverted to what this form opened with.');
  }

  rename(name: string): void {
    this.presets[this.active]!.name = name.slice(0, PVP_NAME_MAX);
    this.unsent = true;
    this.persist();
    // The field being typed in must not move in the page, or it loses the cursor: the rail is not redrawn, only the
    // preset's own label and the things outside the rail that show the name.
    const label = this.presetLabels[this.active];
    if (label) label.textContent = this.presetName(this.active);
    this.renderSide();
    this.renderState();
  }

  selectTab(tab: PvpLoadoutTab): void {
    if (tab === this.tab) return;
    this.tab = tab;
    this.framePeek = null;
    this.render();
  }

  private selectMelee(): void {
    this.tab = 'weapons';
    this.pickingMelee = true;
    this.render();
  }

  selectGunSlot(slot: PvpGunSlot): void {
    this.pickingMelee = false;
    this.tab = 'weapons';
    this.gunSlot = slot;
    this.render();
  }

  pickGun(slot: PvpGunSlot, gun: PvpStarterWeaponId): void {
    const l = this.presets[this.active]!;
    const old = gunOf(l, slot);
    this.gunSlot = slot;
    if (old === gun) return this.render();
    this.worn.set(`${this.active}:${old}`, [...gunModsOf(l, slot)]);
    const next = withGun(l, slot, gun, this.worn.get(`${this.active}:${gun}`) ?? []);
    if (gunOf(next, slot) !== gun) return;
    this.presets[this.active] = next;
    this.swap = null;
    const n = gunModsOf(next, slot).length;
    this.changed(`${WEAPONS[gun].name} issued in place of the ${WEAPONS[old].name}${n ? `, with the ${n} mods it wore before` : ', stock'}.`);
  }

  /** A mod on or off on the gun whose page is open. Any number may be on; a mod that shares a slot swaps, and says so. */
  toggleMod(mod: ModId, slot: PvpGunSlot = this.gunSlot): void {
    const l = this.presets[this.active]!;
    const gun = gunOf(l, slot);
    const result = toggleLoadoutMod(l, slot, mod);
    if (result.loadout === l) return;
    this.presets[this.active] = result.loadout;
    this.gunSlot = slot;
    const name = MODS[mod].name;
    if (result.replaced) {
      this.swap = { slot, gun, fitted: mod, replaced: result.replaced };
      const where = MODS[mod].slot ? `${modGroups(gun).find(g => g.slot === MODS[mod].slot)?.label ?? MODS[mod].slot} slot` : 'slot';
      this.changed(`${WEAPONS[gun].name}, ${where.toLowerCase()}: ${name} fitted in place of ${MODS[result.replaced].name}. They share the slot.`);
    } else {
      this.swap = null;
      this.changed(`${WEAPONS[gun].name}: ${name} ${result.fitted ? 'fitted' : 'removed'}. ${gunModsOf(result.loadout, slot).length} mods on.`);
    }
  }

  fitAllMods(): void {
    const l = this.presets[this.active]!;
    this.presets[this.active] = fitEveryMod(l, this.gunSlot);
    this.swap = null;
    this.changed(`${WEAPONS[gunOf(l, this.gunSlot)].name}: every mod that fits is on (${gunModsOf(this.presets[this.active]!, this.gunSlot).length}).`);
  }

  stripMods(): void {
    const l = this.presets[this.active]!;
    this.presets[this.active] = withGun(l, this.gunSlot, gunOf(l, this.gunSlot), []);
    this.swap = null;
    this.changed(`${WEAPONS[gunOf(l, this.gunSlot)].name}: stripped to stock.`);
  }

  toggleImplant(id: PvpImplantId): void {
    const l = this.presets[this.active]!;
    const result = toggleLoadoutImplant(l, id);
    if (result.reason) {
      this.note = result.reason;
      return this.renderFoot();
    }
    this.presets[this.active] = result.loadout;
    this.changed(`${implantLabel(id)} ${fittedImplants(result.loadout).includes(id) ? 'fitted' : 'removed'}. ${fittedImplants(result.loadout).length} of ${PVP_MAX_IMPLANTS} implant ports in use.`);
  }

  pickBrainChip(id: PvpBrainChipId): void {
    if (!Object.hasOwn(PVP_BRAIN_CHIPS, id) || this.presets[this.active]!.brainChip === id) return;
    this.presets[this.active] = { ...this.presets[this.active]!, brainChip: id };
    this.changed(`${PVP_BRAIN_CHIPS[id].label} fitted.`);
  }

  pickStreak(id: PvpStreakId): void {
    if (!Object.hasOwn(PVP_STREAKS, id) || this.presets[this.active]!.streaks.includes(id)) return;
    this.presets[this.active] = withStreak(this.presets[this.active]!, id);
    this.changed(`${PVP_STREAKS[id].name} is your ${PVP_STREAKS[id].tier} streak.`);
  }

  selectFrameSlot(key: string): void {
    this.frameSlotKey = key;
    this.framePeek = null;
    this.tab = 'frame';
    this.render();
  }

  /** Fits a Frame part in the slot that is open (a shoulder part in the open shoulder mount). */
  fitFramePart(id: FramePartId): void {
    const l = this.presets[this.active]!;
    const part = FRAME_PARTS[id];
    if (!part) return;
    const row = frameSlotRows(l.frameLoadout).find(r => r.key === this.frameSlotKey);
    const at = part.slot === 'shoulder' && row?.slot === 'shoulder' ? row.at : 0;
    const frame = fitPart(l.frameLoadout, id, at);
    if (sameLoadout(frame, l.frameLoadout)) return;
    this.presets[this.active] = { ...l, frameLoadout: frame };
    this.framePeek = null;
    const lost = shoulderSlots(l.frameLoadout) - shoulderSlots(frame);
    this.changed(`Distraint Frame: ${part.name} fitted (${FRAME_SLOT_LABEL[part.slot].toLowerCase()}).${lost > 0 ? ` This chassis has ${lost} fewer shoulder ${lost === 1 ? 'mount' : 'mounts'}: what was on ${lost === 1 ? 'it' : 'them'} came off.` : ''}`);
  }

  applyFramePreset(id: string): void {
    const preset = FRAME_PRESETS.find(p => p.id === id);
    if (!preset) return;
    const l = this.presets[this.active]!;
    this.presets[this.active] = validateLoadout({ ...l, frameLoadout: { ...preset.loadout, shoulders: [...preset.loadout.shoulders] } }).loadout;
    this.framePeek = null;
    this.changed(`Distraint Frame: the ${preset.name} build is fitted.`);
  }

  /** Tells the game what the player will spawn with. In a match it also closes the form. */
  save(): void {
    this.send();
    this.note = `Saved. You deploy as ${this.presetName(this.active)}.`;
    if (this.opts?.inMatch) return this.close();
    this.renderState();
    this.renderFoot();
  }

  /** Leaves. Changes not yet sent are sent first: closing never loses a loadout. */
  close(): void {
    if (this.unsent) this.send();
    const opts = this.opts;
    this.hide();
    opts?.onClose();
  }

  // ---- inside ----

  private startPreset(opts: PvpLoadoutShowOptions): number {
    const inRange = (i: number): boolean => Number.isInteger(i) && i >= 0 && i < this.presets.length;
    if (opts.preset !== undefined && inRange(opts.preset)) return opts.preset;
    const store = opts.storage === undefined ? browserStore() : opts.storage;
    try {
      const kept = Number(store?.getItem(PVP_ACTIVE_PRESET_KEY) ?? NaN);
      if (inRange(kept)) return kept;
    } catch { /* storage is blocked: fall through to the loadout itself */ }
    // No index kept: the preset that is the loadout last spawned with, if one is.
    const last = JSON.stringify(loadLoadout(opts.storage));
    const same = this.presets.findIndex(p => JSON.stringify(p) === last);
    return same >= 0 ? same : 0;
  }

  private presetName(i: number): string {
    return this.presets[i]!.name.trim() || 'Loadout';
  }

  private persist(): void {
    const storage = this.opts?.storage;
    savePresets(this.presets, storage);
    saveLoadout(this.presets[this.active]!, storage);
    try {
      (storage === undefined ? browserStore() : storage)?.setItem(PVP_ACTIVE_PRESET_KEY, String(this.active));
    } catch { /* storage is full or blocked: the choice lasts until the page closes */ }
  }

  private changed(note: string): void {
    this.note = note;
    this.unsent = true;
    this.persist();
    this.render();
  }

  private send(): void {
    this.persist();
    this.unsent = false;
    this.opts?.onSave(validateLoadout(this.presets[this.active]).loadout);
  }

  private key(e: KeyboardEvent): void {
    if (!this.shown) return;
    const typing = e.target instanceof Object && 'value' in e.target && (e.target as { tagName?: string }).tagName === 'INPUT';
    const used = (): void => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
    };
    if (e.code === 'Escape') {
      used();
      if (e.repeat) return;
      return this.close();
    }
    if (typing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    // The game must not act on keys pressed over this form.
    e.stopPropagation();
    if (e.code === 'KeyL' && this.opts?.inMatch) {
      used();
      return this.close();
    }
    if (e.code === 'Enter') {
      used();
      return this.save();
    }
    const digit = /^Digit([1-5])$/.exec(e.code);
    if (digit) {
      used();
      return this.selectPreset(Number(digit[1]) - 1);
    }
    if (e.code === 'KeyQ' || e.code === 'KeyE') {
      used();
      const at = PVP_LOADOUT_TABS.findIndex(t => t.id === this.tab);
      const n = PVP_LOADOUT_TABS.length;
      this.selectTab(PVP_LOADOUT_TABS[(at + (e.code === 'KeyE' ? 1 : n - 1)) % n]!.id);
    }
  }

  // ---- drawing ----

  private render(): void {
    this.renderTabs();
    this.renderRail();
    this.renderBody();
    this.renderSide();
    this.renderState();
    this.renderFoot();
    // Not while it is being typed in: `rename` never comes through here.
    this.nameInput.value = this.presets[this.active]!.name;
  }

  private renderTabs(): void {
    fill(this.tabs, ...PVP_LOADOUT_TABS.map(t => {
      const b = button(`pvp-tab${t.id === this.tab ? ' on' : ''}`, () => this.selectTab(t.id), t.label);
      return mark(b, { 'data-tab': t.id, 'aria-pressed': t.id === this.tab });
    }));
  }

  private renderState(): void {
    this.state.textContent = this.unsent ? 'Changed · not sent' : 'In effect';
    this.state.classList.toggle('on', this.unsent);
    this.saveBtn.textContent = this.opts?.inMatch ? 'Equip for next spawn' : 'Save loadout';
    this.closeBtn.textContent = this.opts?.inMatch ? 'Close [L]' : 'Close [Esc]';
  }

  private renderFoot(): void {
    this.foot.textContent = this.note || (this.opts?.inMatch
      ? '[1–5] preset · [Q] [E] page · [Enter] equip · [L] close'
      : '[1–5] preset · [Q] [E] page · [Enter] save · [Esc] close');
  }

  private renderRail(): void {
    const kids: Kid[] = [span('pvp-h', 'Presets')];
    this.presetLabels = this.presets.map((_, i) => span('pvp-preset-name-t', this.presetName(i)));
    this.presets.forEach((p, i) => {
      const sum = loadoutSummary(p);
      const b = button(
        `pvp-preset${i === this.active ? ' on' : ''}`, () => this.selectPreset(i),
        span('pvp-preset-n', `0${i + 1}`),
        this.presetLabels[i],
        span('pvp-preset-guns', `${sum.rifle} · ${sum.shotgun} · ${sum.pistol}`),
        span('pvp-preset-chip', sum.brainChip),
      );
      kids.push(mark(b, { 'data-preset': i, 'aria-pressed': i === this.active }));
    });
    const reset = mark(button('pvp-btn pvp-reset', () => this.resetPreset(), `Reset to issued ${PVP_PRESETS[this.active]!.name}`), { 'data-action': 'reset' });
    // The name field is one element for the life of the screen, so a redraw never takes the cursor out of it.
    fill(this.rail, ...kids, span('pvp-h pvp-h--sub', 'Designation'), this.nameInput, reset);
  }

  private renderBody(): void {
    mark(this.body, { 'data-tab': this.tab });
    const l = this.presets[this.active]!;
    if (this.tab === 'weapons') fill(this.body, ...this.weaponsPage(l));
    else if (this.tab === 'augments') fill(this.body, ...this.augmentsPage(l));
    else if (this.tab === 'streaks') fill(this.body, ...this.streaksPage(l));
    else fill(this.body, ...this.framePage(l));
  }

  private weaponsPage(l: PvpLoadout): Kid[] {
    const slotDef = PVP_GUN_SLOTS.find(s => s.slot === this.gunSlot)!;
    const gun = gunOf(l, this.gunSlot);
    const mods = gunModsOf(l, this.gunSlot);

    const slots = div('pvp-slots', ...PVP_GUN_SLOTS.map(s => {
      const id = gunOf(l, s.slot);
      const n = gunModsOf(l, s.slot).length;
      const b = button(
        `pvp-slot${!this.pickingMelee && s.slot === this.gunSlot ? ' on' : ''}`, () => this.selectGunSlot(s.slot),
        span('pvp-key', s.key), span('pvp-slot-k', s.label), gunGlyph(id, 'pvp-glyph'), span('pvp-slot-v', WEAPONS[id].name),
        span('pvp-slot-m', n ? `${n} ${n === 1 ? 'mod' : 'mods'}` : 'Stock'),
      );
      return mark(b, { 'data-slot': s.slot, 'aria-pressed': !this.pickingMelee && s.slot === this.gunSlot });
    }), mark(button(
      `pvp-slot${this.pickingMelee ? ' on' : ''}`, () => this.selectMelee(),
      span('pvp-key', '4'), span('pvp-slot-k', 'Melee'), gunGlyph(l.melee, 'pvp-glyph'), span('pvp-slot-v', meleeName(l.melee)), span('pvp-slot-m', 'First draw'),
    ), { 'data-slot': 'melee', 'aria-pressed': this.pickingMelee }));

    if (this.pickingMelee) {
      const choices = div('pvp-guns pvp-melee', ...PVP_MELEE.map(id => {
        const stats = PVP_WEAPON_STATS[id];
        return mark(button(`pvp-gun${id === l.melee ? ' on' : ''}`, () => {
          l.melee = id;
          this.changed(`Key 4 draws ${meleeName(id)} first. Press again to cycle.`);
        }, gunGlyph(id, 'pvp-glyph'), span('pvp-gun-n', meleeName(id)), span('pvp-gun-r', MELEE_ROLE[id]),
        span('pvp-gun-s', `${stats.damage} light · ${stats.altDamage} heavy`)), { 'data-melee': id, 'aria-pressed': id === l.melee });
      }));
      return [slots, div('pvp-sec-h', span('pvp-h', 'First draw'), span('pvp-sec-r', 'Press 4 to draw your pick. Press again to cycle through all seven. F kicks with any weapon.')), choices];
    }

    const guns = div('pvp-guns', ...slotDef.pool.map(id => {
      const r = gunReadout(id);
      const b = button(
        `pvp-gun${id === gun ? ' on' : ''}`, () => this.pickGun(this.gunSlot, id),
        gunGlyph(id, 'pvp-glyph'), span('pvp-gun-n', WEAPONS[id].name), span('pvp-gun-r', GUN_ROLE[id]),
        span('pvp-gun-s', `${shots(r.shotsBody)} · ${secs(r.ttkBody)}`),
      );
      return mark(b, { 'data-gun': id, 'aria-pressed': id === gun });
    }));

    const groups = modGroups(gun);
    const total = groups.reduce((n, g) => n + g.mods.length, 0);
    const head = div(
      'pvp-mods-head',
      span('pvp-h', `Mods · ${WEAPONS[gun].name}`),
      span('pvp-mods-count', `${mods.length} on of ${total}`),
      span('pvp-mods-rule', 'No limit. Fit as many as you like: only mods that share a slot take each other’s place.'),
      mark(button('pvp-btn pvp-btn--small', () => this.fitAllMods(), 'Fit all'), { 'data-action': 'fit-all' }),
      mark(button('pvp-btn pvp-btn--small', () => this.stripMods(), 'Strip'), { 'data-action': 'strip' }),
    );
    const swap = this.swap && this.swap.slot === this.gunSlot && this.swap.gun === gun ? this.swap : null;
    const swapNote = swap
      ? mark(div('pvp-swapnote', span('pvp-swapnote-k', 'Swapped'), `${MODS[swap.fitted].name} took the place of ${MODS[swap.replaced].name}: they share a slot.`), { role: 'status' })
      : null;
    const list = div('pvp-modgroups', ...groups.map(g => mark(div(
      `pvp-modgroup${g.exclusive ? ' pvp-modgroup--one' : ''}`,
      div('pvp-modgroup-h', span('pvp-modgroup-k', g.label), span('pvp-modgroup-r', g.slot === null ? 'All stack' : g.exclusive ? `One of ${g.mods.length}` : 'Its own slot')),
      ...g.mods.map(m => {
        const on = mods.includes(m);
        const cls = `pvp-mod${on ? ' on' : ''}${swap?.fitted === m ? ' pvp-swap-in' : ''}${swap?.replaced === m ? ' pvp-swap-out' : ''}`;
        const holder = on ? null : modConflict(mods, m);
        const b = button(cls, () => this.toggleMod(m), span('pvp-mod-box'), span('pvp-mod-n', MODS[m].name), span('pvp-mod-e', modEffect(m)));
        return mark(b, {
          'data-mod': m, 'aria-pressed': on,
          title: holder ? `Takes the place of ${MODS[holder].name}: they share the ${g.label.toLowerCase()} slot.` : on ? 'Fitted. Click to remove.' : 'Click to fit.',
        });
      }),
    ), { 'data-group': g.slot ?? 'free' })));
    return [slots, guns, head, swapNote, list];
  }

  private augmentsPage(l: PvpLoadout): Kid[] {
    const on = fittedImplants(l);
    const classes: readonly ImplantClass[] = ['gun', 'kill', 'move'];
    const implants = div('pvp-impl-cols', ...classes.map(cls => mark(div(
      'pvp-impl-col',
      div('pvp-col-h', span('pvp-col-k', CLASS_NAMES[cls]), span('pvp-col-r', CLASS_REGION[cls])),
      ...PVP_IMPLANT_ORDER.filter(id => IMPLANTS[id].class === cls).map(id => {
        const def = PVP_IMPLANTS[id];
        const fitted = on.includes(id);
        const why = implantBlock(l, id);
        const b = button(
          `pvp-card pvp-implant${fitted ? ' on' : ''}${why ? ' off' : ''}`, () => this.toggleImplant(id),
          span('pvp-card-n', implantLabel(id)),
          span('pvp-card-m', def.durationSec > 0 ? `${def.durationSec} s · re-arms in ${def.rearmSec} s` : 'Hardware · no timer'),
          span('pvp-card-t', def.trigger), span('pvp-card-d', def.does),
          why ? span('pvp-card-why', why) : null,
        );
        return mark(b, { 'data-implant': id, 'aria-pressed': fitted, 'aria-disabled': !!why, title: why ?? (fitted ? 'Fitted. Click to remove.' : `Worn on the ${CLASS_REGION[cls]}. Click to fit.`) });
      }),
    ), { 'data-class': cls })));

    const chips = div('pvp-chips', ...PVP_BRAIN_CHIP_ORDER.map(id => {
      const def = PVP_BRAIN_CHIPS[id];
      const fitted = l.brainChip === id;
      const meta = [
        def.durationSec > 0 ? `${def.durationSec} s` : 'Toggle', def.cooldownSec > 0 ? `${def.cooldownSec} s cooldown` : 'No cooldown',
        def.radiusM > 0 ? `${def.radiusM} m` : null, def.chargeSec > 0 ? `hold ${def.chargeSec} s` : null,
      ].filter(Boolean).join(' · ');
      const b = button(
        `pvp-card pvp-brainchip${fitted ? ' on' : ''}`, () => this.pickBrainChip(id),
        span('pvp-card-n', def.name), span('pvp-card-tag', 'Brain chip · key T'), span('pvp-card-m', meta), span('pvp-card-d', def.description),
      );
      return mark(b, { 'data-brain-chip': id, 'aria-pressed': fitted, title: def.label });
    }));

    return [
      div('pvp-sec-h', span('pvp-h', 'Cyber implants'), span('pvp-sec-count', `${on.length} of ${PVP_MAX_IMPLANTS} ports`), span('pvp-sec-r', 'Two ports. One implant a class: gun, kill, move.')),
      implants,
      div('pvp-sec-h', span('pvp-h pvp-brainchip-h', 'Brain chip'), span('pvp-sec-count', PVP_BRAIN_CHIPS[l.brainChip].label), span('pvp-sec-r', 'One brain chip, on key T.')),
      chips,
      div('pvp-note pvp-noslowmo', PVP_NO_SLOWMO_NOTE),
    ];
  }

  private streaksPage(l: PvpLoadout): Kid[] {
    const cols = div('pvp-streak-cols', ...PVP_STREAK_TIERS.map((tier: PvpStreakTier, i) => mark(div(
      'pvp-streak-col',
      div('pvp-col-h', span('pvp-col-k', `${tier} streak`), span('pvp-col-r', PVP_STREAKS[l.streaks[i]!].name)),
      ...PVP_STREAK_ORDER.filter(id => PVP_STREAKS[id].tier === tier).map(id => {
        const def = PVP_STREAKS[id];
        const fitted = l.streaks[i] === id;
        const b = button(
          `pvp-card pvp-streak${fitted ? ' on' : ''}`, () => this.pickStreak(id),
          span('pvp-card-n', def.name),
          span('pvp-cost', span('pvp-cost-n', whole(def.scoreCost)), span('pvp-cost-k', 'score'), span('pvp-cost-n', String(def.killCost)), span('pvp-cost-k', 'kills')),
          span(
            'pvp-tags',
            span(`pvp-tag${def.indoorAllowed ? '' : ' pvp-tag--warn'}`, def.indoorAllowed ? 'Indoors and outdoors' : 'Open sky only'),
            def.vehicleMapOnly ? span('pvp-tag pvp-tag--warn', 'Vehicle maps only') : null,
            def.counterable ? span('pvp-tag', def.hp > 0 ? `Can be destroyed · ${whole(def.hp)} HP` : 'Can be countered') : null,
          ),
          span('pvp-card-d', def.description),
        );
        return mark(b, { 'data-streak': id, 'aria-pressed': fitted });
      }),
    ), { 'data-tier': tier })));
    return [
      div('pvp-sec-h', span('pvp-h', 'Streaks'), span('pvp-sec-count', 'One of each rung'),
        span('pvp-sec-r', 'Paid for in score: kills, captures and vehicle kills all count. A server on Pure Killstreaks counts the kills instead.')),
      cols,
    ];
  }

  private framePage(l: PvpLoadout): Kid[] {
    const f = l.frameLoadout;
    const rows = frameSlotRows(f);
    const open = rows.find(r => r.key === this.frameSlotKey) ?? rows[0]!;
    this.frameSlotKey = open.key;
    const shown = FRAME_PARTS[this.framePeek && FRAME_PARTS[this.framePeek]?.slot === open.slot ? this.framePeek : open.part] ?? FRAME_PARTS[open.part];

    const presets = div('pvp-frame-presets', span('pvp-h pvp-h--sub', 'Quick builds'), ...FRAME_PRESETS.map(p => {
      const b = button(`pvp-btn pvp-btn--small${sameLoadout(validateLoadout({ ...l, frameLoadout: p.loadout }).loadout.frameLoadout, f) ? ' on' : ''}`, () => this.applyFramePreset(p.id), p.name);
      return mark(b, { 'data-frame-preset': p.id, title: p.summary });
    }));
    const slots = div('pvp-frame-slots', ...rows.map(r => {
      const b = button(`pvp-fslot${r.key === open.key ? ' on' : ''}`, () => this.selectFrameSlot(r.key), span('pvp-fslot-k', r.label), span('pvp-fslot-v', FRAME_PARTS[r.part]?.name ?? r.part));
      return mark(b, { 'data-frame-slot': r.key, 'aria-pressed': r.key === open.key });
    }));
    const choices = partsFor(open.slot);
    const detail = div('pvp-frame-detail');
    const paintDetail = (part: FramePart): void => {
      const pvp = framePartPvp(part);
      fill(
        detail,
        span('pvp-card-n', part.name), span('pvp-card-d', part.does), pvp ? span('pvp-card-t', pvp) : null, span('pvp-card-lore', part.lore),
      );
    };
    paintDetail(shown);
    const parts = div('pvp-frame-parts', div('pvp-col-h', span('pvp-col-k', open.label), span('pvp-col-r', `${choices.length} parts`)), div('pvp-partgrid', ...choices.map(p => {
      const b = button(`pvp-part${p.id === open.part ? ' on' : ''}`, () => this.fitFramePart(p.id), span('pvp-part-n', p.name));
      // What the pointer is over is described without a redraw, so the button under it stays the one that is clicked.
      b.addEventListener('pointerenter', () => {
        this.framePeek = p.id;
        paintDetail(p);
      });
      return mark(b, { 'data-part': p.id, 'aria-pressed': p.id === open.part, title: p.does });
    })));
    return [
      div('pvp-sec-h', span('pvp-h', 'Distraint Frame'), span('pvp-sec-count', `${whole(PVP_FRAME.hp)} HP in Arbitration`),
        span('pvp-sec-r', 'Yours when you call a Distraint Frame Drop, or board a Foundry Frame bay on a combined-arms map. It has weak spots, and you can be pulled out of it.')),
      presets,
      div('pvp-frame-cols', slots, parts, detail),
    ];
  }

  private renderSide(): void {
    const l = this.presets[this.active]!;
    const top = this.tab === 'frame' ? this.frameSheet(l.frameLoadout)
      : this.tab === 'weapons' && this.pickingMelee ? [
        div('pvp-side-h', span('pvp-h', meleeName(l.melee)), span('pvp-side-r', 'Key 4')),
        gunGlyph(l.melee, 'pvp-glyph'),
        span('pvp-sec-r', MELEE_ROLE[l.melee]),
        span('pvp-sec-r', ['sword', 'greatsword', 'fists'].includes(l.melee)
          ? 'Tap fire for a light strike. Hold and release for a heavy. Hold aim to guard and tap fire in guard to parry.'
          : 'Fire for a light swing. Use aim for a heavy strike.'),
      ] : this.gunSheet(l);
    fill(this.side, ...top, this.manifest(l));
  }

  /** The gun whose page is open, drawn side-on with a numbered marker for every mod on it, and its PVP numbers. */
  private gunSheet(l: PvpLoadout): Kid[] {
    const gun = gunOf(l, this.gunSlot);
    const mods = gunModsOf(l, this.gunSlot);
    const X = 12, Y = 9;
    const { d, width, height } = weaponProfile(gun);
    const left = X + (96 - width) / 2, right = left + width;
    const g = svg('svg', { class: 'pvp-bp', viewBox: '0 0 120 50', role: 'img', 'aria-label': `${WEAPONS[gun].name} with ${mods.length} mods fitted` });
    for (let x = 0; x <= 120; x += 10) g.append(svg('line', { class: 'pvp-bp-grid', x1: x, y1: 0, x2: x, y2: 50 }));
    for (let y = 0; y <= 50; y += 10) g.append(svg('line', { class: 'pvp-bp-grid', x1: 0, y1: y, x2: 120, y2: y }));
    g.append(
      svg('line', { class: 'pvp-bp-axis', x1: 4, y1: Y + 12.5, x2: 116, y2: Y + 12.5 }),
      svg('path', { class: 'pvp-bp-gun', d, transform: `translate(${X} ${Y})` }),
      svg('path', { class: 'pvp-bp-dim', d: `M${left} 46V44M${left} 45H${right}M${right} 46V44` }),
      svg('text', { class: 'pvp-bp-label', x: 4, y: 5 }, `${WEAPONS[gun].name} · KEY ${PVP_GUN_SLOTS.find(s => s.slot === this.gunSlot)!.key}`),
      svg('text', { class: 'pvp-bp-label pvp-bp-label--r', x: 116, y: 5, 'text-anchor': 'end' }, mods.length ? `${mods.length} FITTED` : 'STOCK'),
    );
    // A marker that would land on another steps back along the gun until it is clear.
    const placed: [number, number][] = [];
    mods.forEach((m, i) => {
      const [ax, ay] = modAnchor(m);
      // The model fills either the width or height of the icon. Fit the anchors to its actual bounds.
      let cx = left + (ax - 1) * width / 94;
      const cy = Y + 16 + (ay - 16) * height / 30;
      for (let tries = 0; tries < 16 && placed.some(([px, py]) => Math.hypot(px - cx, py - cy) < 5.4); tries++) cx -= 5.6;
      placed.push([cx, cy]);
      const cls = `pvp-bp-mark${this.swap?.fitted === m ? ' pvp-swap-in' : ''}`;
      g.append(mark(svg('g', { class: cls }, svg('circle', { cx, cy, r: 2.4 }), svg('text', { x: cx, y: cy + 1, 'text-anchor': 'middle' }, String(i + 1))), { 'data-bp-mod': m }));
    });
    const legend = div('pvp-bp-legend', ...(mods.length
      ? mods.map((m, i) => mark(div('pvp-bp-item', span('pvp-bp-i', String(i + 1).padStart(2, '0')), span('pvp-bp-n', MODS[m].name)), { 'data-legend-mod': m }))
      : [span('pvp-bp-none', 'No mods fitted. Stock.')]));

    const now = gunReadout(gun, mods);
    const was = gunReadout(gun);
    const row = (key: string, id: string, value: string, a: number, b: number, lowerIsBetter = false, fill = 0): HTMLElement => {
      const d = moved(a, b) ? pct(a, b) : '';
      const better = lowerIsBetter ? a < b : a > b;
      return mark(div(
        'pvp-stat',
        span('pvp-stat-k', key), span('pvp-stat-bar', mark(span('pvp-stat-fill'), { style: `transform:scaleX(${Math.min(1, Math.max(0, fill)).toFixed(3)})` })),
        span('pvp-stat-v', value), span(`pvp-stat-d${d ? (better ? ' pvp-up' : ' pvp-down') : ''}`, d),
      ), { 'data-stat': id });
    };
    const s = now.stats;
    const stats = div(
      'pvp-stats',
      row('Body DPS', 'dps', whole(now.dps), now.dps, was.dps, false, now.dps / 600),
      row(`TTK body · ${PVP_PLAYER_MAX_HP} HP`, 'ttk', `${secs(now.ttkBody)} · ${shots(now.shotsBody)}`, now.ttkBody + 0.001, was.ttkBody + 0.001, true, 1 - now.ttkBody / 1.2),
      row('TTK head', 'ttkHead', `${secs(now.ttkHead)} · ${shots(now.shotsHead)}`, now.ttkHead + 0.001, was.ttkHead + 0.001, true, 1 - now.ttkHead / 1.2),
      row('Headshot', 'head', `${whole(now.headDamage)} dmg`, now.headDamage, was.headDamage, false, now.headDamage / 260),
      row('Body hit', 'body', s.pelletCount > 1 ? `${whole(s.damage)} × ${s.pelletCount}` : `${whole(now.bodyDamage)} dmg`, now.bodyDamage, was.bodyDamage, false, now.bodyDamage / 260),
      row('RPM', 'rpm', whole(now.rpm), now.rpm, was.rpm, false, now.rpm / 2400),
      row('Mag size', 'mag', String(now.mag), now.mag, was.mag, false, now.mag / 200),
      row('Full damage to', 'range', `${whole(s.falloffStart)} m`, s.falloffStart, was.stats.falloffStart, false, s.falloffStart / 150),
    );
    const traits = div(
      'pvp-traits',
      s.armorPiercing ? span('pvp-tag pvp-tag--hot', 'Pierces armor') : null,
      s.fireMoveMult < 1 ? span('pvp-tag', `${Math.round((1 - s.fireMoveMult) * 100)}% slower while firing`) : null,
      s.pelletCount > 1 ? span('pvp-tag', 'Pellet spread: the gun’s own') : span('pvp-tag', 'No spread'),
    );
    return [div('pvp-side-h', span('pvp-h', 'Blueprint'), span('pvp-side-r', `${PVP_GUN_SLOTS.find(x => x.slot === this.gunSlot)!.label} · side elevation`)), g, legend, stats, traits];
  }

  /** The Frame from the front: a schematic, each slot labelled with what is in it, the open slot lit. */
  private frameSheet(f: FrameLoadout): Kid[] {
    const stats = frameStats(f);
    const rows = frameSlotRows(f);
    const name = (key: string): string => {
      const r = rows.find(x => x.key === key);
      return r ? (FRAME_PARTS[r.part]?.name ?? r.part) : '';
    };
    const lit = (key: string): string => (key === this.frameSlotKey ? ' on' : '');
    const g = svg('svg', { class: 'pvp-bp pvp-bp--frame', viewBox: '0 0 120 84', role: 'img', 'aria-label': 'Distraint Frame, front view' });
    for (let x = 0; x <= 120; x += 10) g.append(svg('line', { class: 'pvp-bp-grid', x1: x, y1: 0, x2: x, y2: 84 }));
    for (let y = 0; y <= 84; y += 12) g.append(svg('line', { class: 'pvp-bp-grid', x1: 0, y1: y, x2: 120, y2: y }));
    const shape = (key: string, d: string): SVGElement => mark(svg('path', { class: `pvp-bp-part${lit(key)}`, d }), { 'data-bp-slot': key });
    const arm = (key: string, x: number, part: FramePartId): SVGElement => {
      const kind = FRAME_PARTS[part]?.arm;
      const cls = kind ? PVP_FRAME_ARM_CLASS[kind] : 'frame_light';
      const d = cls === 'frame_melee' ? `M${x} 26h8v14h-3v22l-1 4l-1-4v-22h-3z`
        : cls === 'frame_heavy' ? `M${x - 1} 26h10v16h-2v20h-6v-20h-2z`
          : cls === 'frame_missile' ? `M${x - 1} 26h10v14h1v12h-12v-12h1z`
            : `M${x} 26h8v14h-1v18h-2v-18h-2v18h-2v-18h-1z`;
      return shape(key, d);
    };
    const legs = stats.gait === 'treads' ? 'M40 56h14v12h4v10h-22v-10h4zM66 56h14v12h4v10h-22v-10h4z'
      : stats.gait === 'wheels' ? 'M42 56h10v10h5l3 5l-3 6h-14l-3-6l3-5h-1zM68 56h10v10h1l3 5l-3 6h-14l-3-6l3-5h3z'
        : stats.gait === 'hover' || stats.gait === 'aeroQuad' ? 'M44 56h32l8 8h-48zM34 68h52l-4 6h-44z'
          : stats.gait === 'spider' ? 'M46 56h8l-14 10v12h-4v-14zM66 56h8l10 8v14h-4v-12zM52 58h4v20h-4zM64 58h4v20h-4z'
            : 'M44 56h10l-1 12h3v10h-12v-10l-2-2zM66 56h10l2 10l-2 2v10h-12v-10h3z';
    g.append(
      shape('legs', legs),
      shape('engine', 'M50 48h20v8h-20zM46 50h3v5h-3zM71 50h3v5h-3z'),
      shape('cockpit', 'M46 22h28l5 7v16l-5 4h-28l-5-4v-16z'),
      shape('expansion', 'M60 31l4 5l-4 5l-4-5z'),
      shape('head', 'M54 10h12l3 5v6h-18v-6z'),
      arm('leftArm', 28, f.leftArm), arm('rightArm', 84, f.rightArm),
    );
    const mounts: readonly (readonly [number, number])[] = [[30, 14], [80, 14], [55, 2]];
    for (let i = 0; i < stats.shoulders; i++) {
      const [x, y] = mounts[i]!;
      g.append(shape(`shoulder${i}`, `M${x} ${y}h10v9h-10zM${x + 2} ${y + 2}h2v2h-2zM${x + 6} ${y + 2}h2v2h-2zM${x + 2} ${y + 5}h2v2h-2zM${x + 6} ${y + 5}h2v2h-2z`));
    }
    g.append(mark(shape('paint', 'M4 76h10v4h-10z'), { 'data-paint': stats.paint }));
    // Each slot is named where it sits; what is in it is in the list beside the drawing.
    const label = (key: string, x: number, y: number, tx: number, ty: number, end = false): void => {
      const r = rows.find(row => row.key === key);
      if (!r) return;
      g.append(
        svg('path', { class: `pvp-bp-lead${lit(key)}`, d: `M${x} ${y}L${tx} ${ty}` }),
        svg('text', { class: `pvp-bp-label${lit(key)}`, x: tx + (end ? 1 : -1), y: ty + 1, 'text-anchor': end ? 'start' : 'end' }, (key === 'expansion' ? 'Core' : r.label).toUpperCase()),
      );
    };
    label('leftArm', 28, 40, 23, 40);
    label('rightArm', 92, 40, 97, 40, true);
    label('head', 54, 13, 44, 8);
    label('cockpit', 79, 30, 97, 28, true);
    label('legs', 44, 72, 30, 72);
    label('engine', 71, 53, 97, 56, true);
    label('expansion', 62, 38, 97, 66, true);
    label('paint', 14, 78, 16, 78, true);
    const mountLabel: readonly (readonly [number, number, number, number, boolean])[] = [[30, 18, 23, 18, false], [90, 18, 97, 18, true], [65, 5, 76, 5, true]];
    for (let i = 0; i < stats.shoulders; i++) {
      const [x, y, tx, ty, end] = mountLabel[i]!;
      label(`shoulder${i}`, x, y, tx, ty, end);
    }
    const row = (key: string, id: string, value: string): HTMLElement => mark(div('pvp-stat pvp-stat--plain', span('pvp-stat-k', key), span('pvp-stat-v', value)), { 'data-stat': id });
    return [
      div('pvp-side-h', span('pvp-h', 'Blueprint'), span('pvp-side-r', 'Distraint Frame · front elevation')),
      g,
      div(
        'pvp-stats',
        row('Hull in Arbitration', 'hp', `${whole(PVP_FRAME.hp)} HP`),
        row('Hijack hold', 'hijack', `${PVP_FRAME.hijackHoldSec} s`),
        row('Walk speed', 'walk', mult(stats.walk)),
        row('Dash', 'dash', mult(stats.dash)),
        row('Shoulder mounts', 'shoulders', String(stats.shoulders)),
        row('Gait · drive', 'gait', `${stats.gait} · ${stats.drive}`),
        row('Core expansion', 'expansion', name('expansion')),
      ),
    ];
  }

  /** The whole kit as a list. A line opens its page. */
  private manifest(l: PvpLoadout): HTMLElement {
    const line = (key: string, value: string, more: string, go: () => void, id: string): HTMLElement =>
      mark(button('pvp-man-row', go, span('pvp-man-k', key), span('pvp-man-v', value), span('pvp-man-m', more)), { 'data-manifest': id });
    const implants = fittedImplants(l);
    const frame = l.frameLoadout;
    return div(
      'pvp-manifest',
      div('pvp-side-h', span('pvp-h', 'Kit manifest'), span('pvp-side-r', this.presetName(this.active))),
      ...PVP_GUN_SLOTS.map(s => {
        const n = gunModsOf(l, s.slot).length;
        return line(`${s.key} ${s.label}`, WEAPONS[gunOf(l, s.slot)].name, n ? `${n} ${n === 1 ? 'mod' : 'mods'}` : 'stock', () => this.selectGunSlot(s.slot), s.slot);
      }),
      line('4 Melee', meleeName(l.melee), 'first draw', () => this.selectMelee(), 'melee'),
      line('Implants', implants.length ? implants.map(implantLabel).join(' + ') : 'None fitted', `${implants.length}/${PVP_MAX_IMPLANTS}`, () => this.selectTab('augments'), 'implants'),
      line('Brain chip', PVP_BRAIN_CHIPS[l.brainChip].name, 'key T', () => this.selectTab('augments'), 'brainChip'),
      line('Streaks', l.streaks.map(id => PVP_STREAKS[id].name).join(' / '), '', () => this.selectTab('streaks'), 'streaks'),
      line('Distraint Frame', [frame.cockpit, frame.leftArm, frame.rightArm].map(id => FRAME_PARTS[id]?.name ?? id).join(' · '), '', () => this.selectTab('frame'), 'frame'),
    );
  }
}

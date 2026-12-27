import {
  STARTERS, saveStarterMods, selectedStarterMods, starterGunMods, toggleStarterMod,
  type StarterGun,
} from '../../contracts/starter';
import { MISSION_MOD_WINS } from '../../contracts/unlocks';
import type { ModId } from '../../core/gameplay';
import { WEAPONS } from '../../weapons/data';
import { MODS } from '../../weapons/mods';
import { div, h, span } from '../dom';
import { weaponIcon } from '../icons';
import type { NavItem } from './nav';
import '../css/starter.css';

const SLOT_LABEL: Record<string, string> = {
  sight: 'SIGHT',
  handle: 'HANDLE',
  chamber: 'CALIBRE',
  ammo: 'AMMO',
  barrel: 'BARREL',
  muzzle: 'MUZZLE',
  mag: 'MAG',
  loader: 'LOADER',
  length: 'LENGTH',
  trigger: 'TRIGGER',
  choke: 'CHOKE',
  hammer: 'HAMMER',
  grip: 'GRIP',
  motor: 'MOTOR',
  bus: 'BUS',
  helix: 'HELIX',
};

const slotLabel = (mod: ModId): string => {
  const slot = MODS[mod].slot;
  return slot ? (SLOT_LABEL[slot] ?? slot.toUpperCase()) : 'OPEN';
};

function stockStatsLine(gun: StarterGun): string {
  const def = WEAPONS[gun];
  const suffix = gun === 'gimlet'
    ? ' · 4× + suppressor'
    : gun === 'smg'
      ? ' · weapon light'
      : gun === 'flail'
        ? ' · belt-fed LMG'
        : '';
  return `${def.damage} DMG · ${Math.round(60 / def.interval)} RPM · ${def.magSize} RDS${suffix}`;
}

/** Survival and co-op keep their starter picker. */
export function starterCards(selected: StarterGun | undefined, pick: (gun: StarterGun) => void): NavItem[] {
  const guns = STARTERS;
  const cards = guns.map(gun => {
    const def = WEAPONS[gun];
    const icon = span('starter-icon');
    icon.innerHTML = weaponIcon(gun);
    const el = h('button', 'starter-card', icon, div('starter-copy',
      span('starter-name', def.name), span('starter-stats', stockStatsLine(gun)),
    ));
    el.type = 'button';
    el.dataset.starter = gun;
    el.setAttribute('aria-label', `Starter: ${def.name}`);
    const activate = () => { paint(gun); pick(gun); };
    return { el, activate };
  });
  const paint = (gun: StarterGun | undefined) => cards.forEach((card, i) => {
    const on = guns[i] === gun;
    card.el.classList.toggle('selected', on);
    card.el.setAttribute('aria-pressed', String(on));
  });
  paint(selected);
  return cards;
}

/** Compact mod toggle strip for the co-op lobby when the picked mission has free mods unlocked on this browser. */
export function starterLobbyMods(gun: StarterGun, wins: number, onChange?: (mods: ModId[]) => void): HTMLElement {
  const all = starterGunMods(gun);
  let mods = selectedStarterMods(gun);
  const title = span(
    'nt-k',
    wins >= MISSION_MOD_WINS
      ? `${WEAPONS[gun].name} mods · cleared ${wins}× · all free, no limit`
      : `${WEAPONS[gun].name} mods · all free, no limit`,
  );
  const list = div('starter-lobby-grid');
  const buttons: { id: ModId; el: HTMLButtonElement }[] = [];

  const paint = () => {
    const fitted = new Set(mods);
    const bySlot = new Map<string, ModId>();
    for (const id of mods) {
      const slot = MODS[id].slot;
      if (slot) bySlot.set(slot, id);
    }
    for (const btn of buttons) {
      const on = fitted.has(btn.id);
      const slot = MODS[btn.id].slot;
      const conflict = !on && !!slot && bySlot.has(slot);
      btn.el.classList.toggle('fitted', on);
      btn.el.classList.toggle('conflict', conflict);
      btn.el.setAttribute('aria-pressed', String(on));
    }
  };

  for (const id of all) {
    const el = h('button', 'starter-lobby-pill', span('starter-pill-name', MODS[id].name), span('starter-pill-slot', slotLabel(id)));
    el.type = 'button';
    el.dataset.mod = id;
    el.addEventListener('click', () => {
      mods = toggleStarterMod(mods, gun, id);
      saveStarterMods(gun, mods);
      paint();
      onChange?.(mods);
    });
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
    buttons.push({ id, el });
    list.append(el);
  }
  paint();
  return div('starter-lobby-mods', title, list);
}

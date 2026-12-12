import { CUSTOM_LIMIT, encodeLoadout, savedLoadout, saveLoadout } from '../../contracts/customLoadout';
import { defaultStarterMods } from '../../contracts/starter';
import type { WeaponId } from '../../core/gameplay';
import { WEAPONS, WEAPON_ORDER } from '../../weapons/data';
import { div, h, span } from '../dom';
import { weaponIcon } from '../icons';
import type { Nav, NavItem } from './nav';
import { menuButton } from './parts';
import { weaponModConfig } from './starter';

/** The first pick is drawn on deploy. Number keys still follow the game's weapon families. */
export function customLoadout(nav: Nav, deploy: (starter: string) => void, back: () => void): HTMLElement {
  const kit = savedLoadout();
  let active = 0;
  const count = span('cl-count');
  const hint = span('cl-hint');
  hint.setAttribute('aria-live', 'polite');
  const slots = div('cl-slots');
  const editor = div('cl-editor');
  const actions = div('cl-actions');
  const go = menuButton('Deploy', () => { if (kit.length) deploy(encodeLoadout(kit)); });
  const cancel = menuButton('Back', back);

  function select(weapon: WeaponId): void {
    const index = kit.findIndex(pick => pick.weapon === weapon);
    if (index >= 0) active = index;
    else if (kit.length < CUSTOM_LIMIT) {
      active = kit.length;
      kit.push({ weapon, mods: defaultStarterMods(weapon) });
      saveLoadout(kit);
    } else {
      hint.textContent = 'Loadout full. Remove a weapon before adding another.';
      return;
    }
    render(WEAPON_ORDER.indexOf(weapon));
  }

  const weapons: NavItem[] = WEAPON_ORDER.map(weapon => {
    const def = WEAPONS[weapon];
    const icon = span('cl-icon');
    icon.innerHTML = weaponIcon(weapon);
    const el = h('button', 'cl-weapon', icon, div('cl-copy', span('cl-name', def.name), span('cl-key', `KEY ${def.slot}`)));
    el.type = 'button';
    el.dataset.weapon = weapon;
    return { el, activate: () => select(weapon) };
  });

  // Move across columns with Left/Right and through rows with Up/Down. Edges lead to the next group.
  function grid(items: NavItem[], columns: number): void {
    const move = (index: number) => {
      nav.focus((index + nav.items.length) % nav.items.length);
      nav.items[nav.index]!.el.scrollIntoView({ block: 'nearest' });
      return true;
    };
    items.forEach((item, i) => {
      item.adjust = dir => move(nav.index + dir);
      item.vertical = dir => {
        const row = i + dir * columns;
        if (row < 0) return move(nav.index - i - 1);
        if (row >= items.length) return move(nav.index - i + items.length);
        return move(nav.index + dir * columns);
      };
    });
  }
  grid(weapons, 3);

  function render(focus: number): void {
    const pick = kit[active];
    count.textContent = `${kit.length} / ${CUSTOM_LIMIT}`;
    hint.textContent = kit.length === CUSTOM_LIMIT
      ? 'Select a weapon in your loadout to edit or remove it.'
      : 'Choose up to three weapons. You start with the first one.';
    weapons.forEach(({ el }, i) => {
      const selected = kit.some(entry => entry.weapon === WEAPON_ORDER[i]);
      el.classList.toggle('selected', selected);
      el.classList.toggle('editing', pick?.weapon === WEAPON_ORDER[i]);
      el.setAttribute('aria-pressed', String(selected));
    });

    const sizes = kit.map(() => span('cl-key'));
    const updateCounts = () => kit.forEach(({ mods }, i) => {
      sizes[i]!.textContent = mods.length ? `${mods.length} MOD${mods.length === 1 ? '' : 'S'}` : 'STOCK';
    });
    updateCounts();
    const tabs = kit.map(({ weapon }, i) => {
      const el = h('button', 'cl-slot', span('cl-index', `0${i + 1}`),
        div('cl-copy', span('cl-name', WEAPONS[weapon].name), sizes[i]));
      el.type = 'button';
      el.classList.toggle('editing', i === active);
      el.setAttribute('aria-pressed', String(i === active));
      return { el, activate: () => { active = i; render(weapons.length + i); } };
    });
    slots.replaceChildren(...tabs.map(tab => tab.el));
    for (let i = kit.length; i < CUSTOM_LIMIT; i++) slots.append(div('cl-slot empty', span('cl-index', `0${i + 1}`), 'EMPTY'));

    const mods = pick && weaponModConfig(pick.weapon, pick.mods, `KEY ${WEAPONS[pick.weapon].slot}`, next => {
      pick.mods = next;
      saveLoadout(kit);
      updateCounts();
    });
    editor.scrollTop = 0;
    if (mods) editor.replaceChildren(mods.header, ...mods.items.map(item => item.el));
    else editor.replaceChildren(div('cl-empty', 'Choose a weapon to see its attachments.'));

    const buttons = [cancel];
    if (pick) {
      const remove = menuButton(`Remove ${WEAPONS[pick.weapon].name}`, () => {
        kit.splice(active, 1);
        active = Math.max(0, Math.min(active, kit.length - 1));
        saveLoadout(kit);
        render(WEAPON_ORDER.indexOf(pick.weapon));
      });
      buttons.push(remove, go);
    }
    actions.replaceChildren(...buttons.map(item => item.el));
    grid(tabs, CUSTOM_LIMIT);
    grid(mods?.items ?? [], 2);
    grid(buttons, buttons.length);
    nav.set([...weapons, ...tabs, ...(mods?.items ?? []), ...buttons], focus);
  }

  nav.back = back;
  nav.left = nav.right = null;
  render(0);
  return div('cl',
    div('cl-arsenal',
      div('cl-heading', span('cl-title', 'Arsenal'), span('cl-free', 'ALL UNLOCKED · NO BUDGET')),
      div('cl-grid', ...weapons.map(item => item.el))),
    div('cl-kit',
      div('cl-heading', span('cl-title', 'Your loadout'), count),
      hint, slots, editor, actions),
  );
}

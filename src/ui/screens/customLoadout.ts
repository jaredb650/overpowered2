import { CAMPAIGN_ARSENAL, CUSTOM_LIMIT, encodeLoadout, savedLoadout, saveLoadout } from '../../contracts/customLoadout';
import { MOD_WARES } from '../../contracts/shop/data';
import { defaultStarterMods, starterGunMods, toggleStarterMod } from '../../contracts/starter';
import type { ModId, WeaponId } from '../../core/gameplay';
import { WEAPONS } from '../../weapons/data';
import { MODS, moddedDef } from '../../weapons/mods';
import type { GunStage } from '../backdrop/gunstage';
import { div, h, span } from '../dom';
import { weaponIcon } from '../icons';
import type { Nav, NavItem } from './nav';
import { menuButton } from './parts';
import { KIND_ORDER, describeModEffect, slotRank, slotTitle, weaponKind } from './catalogue';
import { modTile, renderBars, showBuild } from './weaponPreview';

// Match Procurement's headings and keep the in-game cycling order within each group.
const GROUPS = KIND_ORDER.map(kind => ({
  kind, ids: CAMPAIGN_ARSENAL.filter(id => weaponKind(id) === kind),
})).filter(group => group.ids.length);
const order = GROUPS.flatMap(group => group.ids);

/** The first pick is drawn on deploy. Number keys still follow the game's weapon families. */
export function customLoadout(nav: Nav, stage: GunStage, deploy: (starter: string) => void, back: () => void) {
  const kit = savedLoadout();
  let active = 0;
  const count = span('cl-count');
  const hint = span('cl-hint');
  hint.setAttribute('aria-live', 'polite');
  const slots = div('cl-slots');
  const viewport = div('cl-stage');
  const title = span('cl-gun');
  const status = span('cl-status');
  const chips = div('cl-chips');
  const detail = span('pc-cat-cname');
  const role = div('pc-cat-crole');
  const stats = div('pc-cat-stats');
  const note = div('cl-note');
  const editor = div('cl-editor');
  const actions = div('cl-actions');
  const go = menuButton('Deploy', () => { if (kit.length) deploy(encodeLoadout(kit)); });
  const cancel = menuButton('Back', back);

  // Browsing an empty kit shows the issued build without adding it to the deployment.
  function inspect(gun: WeaponId, mods: ModId[], mod: ModId | null = null) {
    const current = new Set(mods);
    const { preview, replaces } = showBuild(stage, chips, gun, current, mod);
    const trying = mod !== null && !current.has(mod);
    const before = trying ? moddedDef(gun, current) : WEAPONS[gun];
    const after = moddedDef(gun, preview);
    title.textContent = WEAPONS[gun].name;
    status.textContent = !kit.length ? 'Arsenal preview' : trying ? 'Preview' : mods.length ? 'Fitted' : 'Stock';
    status.classList.toggle('preview', trying || !kit.length);
    detail.textContent = mod ? MODS[mod].name : weaponKind(gun);
    if (WEAPONS[gun].mode === 'melee') stats.replaceChildren();
    else renderBars(stats, before, after);
    if (mod) {
      role.textContent = replaces.length ? `Replaces ${replaces.map(id => MODS[id].name).join(' and ')}`
        : trying ? 'Select to fit' : 'Fitted · Select to remove';
      // The compact card has room for the effect or the catalogue's opening sentence.
      const summary = MOD_WARES[mod].lore.split(/(?<=[.!?])\s/, 1)[0];
      note.textContent = describeModEffect(mod, before, after, summary);
    } else {
      role.textContent = `Key ${WEAPONS[gun].slot} · ${mods.length} fitted`;
      note.textContent = !kit.length ? 'Select a weapon to add it to your loadout.'
        : starterGunMods(gun).length ? 'Hover or focus an attachment to preview it. Select to fit or remove it.'
        : 'This weapon has no attachments.';
    }
    return replaces;
  }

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
    render(order.indexOf(weapon));
  }

  const groups = GROUPS.map(({ kind, ids }) => {
    const key = WEAPONS[ids[0]!].slot;
    const shared = ids.every(id => WEAPONS[id].slot === key);
    const heading = div('cl-kind', span('', kind), shared && span('cl-key', `Key ${key}`));
    const items: NavItem[] = ids.map(weapon => {
      const def = WEAPONS[weapon];
      const icon = span('cl-icon');
      icon.innerHTML = weaponIcon(weapon);
      const el = h('button', 'cl-weapon', icon, span('cl-name', def.name), !shared && span('cl-key', `Key ${def.slot}`));
      el.type = 'button';
      el.dataset.weapon = weapon;
      return { el, activate: () => select(weapon), hover: true };
    });
    const el = div('cl-group', heading, ...items.map(item => item.el));
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', shared ? `${kind}, key ${key}` : kind);
    return { el, items };
  });
  const weapons = groups.flatMap(group => group.items);

  // Start a new row at each heading. On a short row, land on its last available column.
  function grid(sections: NavItem[][], columns: number): void {
    const move = (index: number) => {
      nav.focus((index + nav.items.length) % nav.items.length);
      nav.items[nav.index]!.el.scrollIntoView({ block: 'nearest' });
      return true;
    };
    const rows: NavItem[][] = [];
    for (const items of sections) {
      for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
    }
    rows.forEach((row, r) => row.forEach((item, col) => {
      item.adjust = dir => move(nav.index + dir);
      item.vertical = dir => {
        const next = rows[r + dir];
        if (!next) return move(nav.index - col + (dir < 0 ? -1 : row.length));
        return move(nav.items.indexOf(next[Math.min(col, next.length - 1)]!));
      };
    }));
  }
  grid(groups.map(group => group.items), 3);

  function render(focus: number): void {
    const pick = kit[active];
    count.textContent = `${kit.length} / ${CUSTOM_LIMIT}`;
    hint.textContent = kit.length === CUSTOM_LIMIT
      ? 'Select a weapon in your loadout to edit or remove it.'
      : 'Choose up to three weapons. You start with the first one.';
    weapons.forEach(({ el }, i) => {
      const selected = kit.some(entry => entry.weapon === order[i]);
      el.classList.toggle('selected', selected);
      el.classList.toggle('editing', pick?.weapon === order[i]);
      el.setAttribute('aria-pressed', String(selected));
    });

    const sizes = kit.map(() => span('cl-key'));
    const updateCounts = () => kit.forEach(({ mods }, i) => {
      sizes[i]!.textContent = mods.length ? `${mods.length} MOD${mods.length === 1 ? '' : 'S'}` : 'STOCK';
    });
    updateCounts();
    const tabs: NavItem[] = kit.map(({ weapon }, i) => {
      const el = h('button', 'cl-slot', span('cl-index', `0${i + 1}`),
        div('cl-copy', span('cl-name', WEAPONS[weapon].name), sizes[i]));
      el.type = 'button';
      el.classList.toggle('editing', i === active);
      el.setAttribute('aria-pressed', String(i === active));
      return { el, activate: () => { active = i; render(weapons.length + i); } };
    });
    slots.replaceChildren(...tabs.map(tab => tab.el));
    for (let i = kit.length; i < CUSTOM_LIMIT; i++) slots.append(div('cl-slot empty', span('cl-index', `0${i + 1}`), 'EMPTY'));

    const ids = pick ? starterGunMods(pick.weapon).sort((a, b) => slotRank(MODS[a].slot) - slotRank(MODS[b].slot)) : [];
    const tiles = ids.map(id => {
      const { el, foot } = modTile(id);
      el.setAttribute('aria-description', MOD_WARES[id].lore);
      const slot = MODS[id].slot;
      const state = span('pc-tile-v');
      foot.append(span('pc-tile-w', slotTitle(slot, ids.filter(other => MODS[other].slot === slot))), state);
      return { id, el, state };
    });

    let focused: ModId | null = null;
    const preview = (mod: ModId | null) => {
      if (!pick) return;
      focused = mod;
      const leaving = inspect(pick.weapon, pick.mods, mod);
      for (const { id, el, state } of tiles) {
        const fitted = pick.mods.includes(id);
        el.classList.toggle('fitted', fitted);
        el.classList.toggle('leaving', leaving.includes(id));
        el.setAttribute('aria-pressed', String(fitted));
        state.textContent = leaving.includes(id) ? 'Comes off' : fitted ? 'Fitted' : '';
      }
    };
    const clearPreview = () => { if (focused) preview(null); };
    const mods: NavItem[] = tiles.map(({ id, el }) => {
      // Nav retains focus on pointer exit. Preview once per visit, including a return to the same tile.
      let over = false;
      el.addEventListener('pointermove', () => {
        if (!over || (focused && focused !== id)) preview(id);
        over = true;
      });
      el.addEventListener('pointerleave', () => {
        over = false;
        if (focused === id) clearPreview();
      });
      return {
        el, focused: () => preview(id),
        activate: () => {
          pick.mods = toggleStarterMod(pick.mods, pick.weapon, id);
          saveLoadout(kit);
          updateCounts();
          preview(null);
        },
      };
    });
    editor.scrollTop = 0;
    editor.replaceChildren(...mods.map(item => item.el));
    const browse = (gun: WeaponId) => inspect(gun, defaultStarterMods(gun));
    weapons.forEach((item, i) => {
      item.focused = pick ? clearPreview : () => browse(order[i]!);
    });
    if (pick) preview(null);
    else browse(order[focus]!);

    const buttons = [cancel];
    if (pick) {
      const remove = menuButton(`Remove ${WEAPONS[pick.weapon].name}`, () => {
        kit.splice(active, 1);
        active = Math.max(0, Math.min(active, kit.length - 1));
        saveLoadout(kit);
        render(order.indexOf(pick.weapon));
      });
      buttons.push(remove, go);
    }
    actions.replaceChildren(...buttons.map(item => item.el));
    grid([tabs], CUSTOM_LIMIT);
    grid([mods], 4);
    grid([buttons], buttons.length);
    for (const item of [...tabs, ...buttons]) {
      item.hover = true;
      item.focused = clearPreview;
    }
    nav.set([...weapons, ...tabs, ...mods, ...buttons], focus);
  }

  nav.back = back;
  nav.left = nav.right = null;
  stage.active = true;
  render(kit[0] ? order.indexOf(kit[0].weapon) : 0);
  const el = div('cl',
    div('cl-arsenal',
      div('cl-heading', span('cl-title', 'Arsenal'), span('cl-free', 'FREE WEAPONS & ATTACHMENTS')),
      div('cl-grid', ...groups.map(group => group.el))),
    div('cl-kit',
      div('cl-heading', span('cl-title', 'Your loadout'), hint, count),
      slots,
      div('cl-showcase',
        div('cl-display', div('cl-heading', title, status), viewport),
        div('pc-cat-card', detail, role, stats, note)),
      chips, editor, actions),
  );

  let width = 0, height = 0;
  function update(dt: number): void {
    if (width !== innerWidth || height !== innerHeight) {
      width = innerWidth;
      height = innerHeight;
      const rect = viewport.getBoundingClientRect();
      stage.setArea({
        x: (rect.left + rect.width / 2) / width, y: (rect.top + rect.height / 2) / height,
        w: rect.width / width, h: rect.height / height, spanW: 0.96, spanH: 0.94,
      });
    }
    stage.update(dt);
  }
  function closed(): void {
    stage.focusSlot(null);
    stage.active = false;
  }
  return { el, update, closed };
}

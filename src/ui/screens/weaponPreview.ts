import type { ModId, WeaponId } from '../../core/gameplay';
import type { WeaponDef } from '../../weapons/data';
import { MODS, MOD_ORDER } from '../../weapons/mods';
import type { GunStage } from '../backdrop/gunstage';
import { div, h, span } from '../dom';
import { compareBuildStats, previewMods, replacedMods, type SlotColumn } from './catalogue';

export function modTile(id: ModId) {
  const foot = div('pc-tile-foot');
  const el = h('button', 'pc-tile', span('pc-tile-k', MODS[id].name), foot);
  el.type = 'button';
  el.dataset.mod = id;
  return { el, foot };
}

/** The model and its chips always show the same build. Only the shop lists unused slots. */
export function showBuild(
  stage: GunStage, container: HTMLElement, gun: WeaponId, current: ReadonlySet<ModId>,
  mod: ModId | null, columns: readonly SlotColumn[] = [],
) {
  const replaces = mod ? replacedMods(current, mod) : [];
  const preview = mod ? previewMods(current, mod) : current;

  stage.focusSlot(mod ? MODS[mod].slot ?? 'free' : null);
  stage.show(gun, preview);

  const chips: HTMLElement[] = [];
  if (mod && !current.has(mod)) {
    for (const r of replaces) chips.push(span('pc-chip out', MODS[r].name));
    chips.push(span('pc-chip new', `+ ${MODS[mod].name}`));
  }
  for (const m of MOD_ORDER) {
    if (!current.has(m) || !preview.has(m)) continue;
    chips.push(span('pc-chip fit', MODS[m].name));
  }
  for (const col of columns) {
    if (col.slot === null) continue;
    const occupied = [...preview].some(m => MODS[m]?.weapon === gun && MODS[m]?.slot === col.slot);
    // A slot another mod shuts (the SD barrel's muzzle) has nothing on it, not the stock part.
    const shut = occupied ? undefined : [...preview].find(m => MODS[m]?.weapon === gun && MODS[m]?.excludes?.includes(col.slot!));
    if (shut) chips.push(span('pc-chip', `${col.title}: none (${MODS[shut].name})`));
    else if (!occupied) chips.push(span('pc-chip', `${col.title}: stock`));
  }
  container.replaceChildren(...chips);
  return { preview, replaces };
}

/**
 * Renders stat comparison bars from `before` (current build) to `after` (build after Enter).
 * Gains are green (`.pc-gain`), losses are red (`.pc-loss`). If `plainLine` is given (when no bar moves),
 * renders the plain-English effect line alongside the build stats.
 */
export function renderBars(container: HTMLElement, before: WeaponDef, after: WeaponDef, plainLine?: string): void {
  const cmp = compareBuildStats(before, after);
  const nodes: HTMLElement[] = [];
  if (plainLine) nodes.push(div('pc-effect', plainLine));
  for (const r of cmp.rows) {
    const minP = Math.min(r.fromBar, r.toBar) * 100;
    const diffP = Math.abs(r.toBar - r.fromBar) * 100;
    const fill = span('pc-fill');
    fill.style.width = `${minP.toFixed(1)}%`;

    const barKids: HTMLElement[] = [fill];
    if (r.changed && r.sign > 0) {
      const gain = span('pc-gain');
      gain.style.left = `${minP.toFixed(1)}%`;
      gain.style.width = `${Math.max(2, diffP).toFixed(1)}%`;
      barKids.push(gain);
    } else if (r.changed && r.sign < 0) {
      const loss = span('pc-loss');
      loss.style.left = `${minP.toFixed(1)}%`;
      loss.style.width = `${Math.max(2, diffP).toFixed(1)}%`;
      barKids.push(loss);
    }

    const val = span('pc-stat-v');
    if (r.changed && r.fromText !== r.toText) {
      val.append(
        `${r.fromText} → `,
        span(r.sign > 0 ? 'pc-val-gain' : r.sign < 0 ? 'pc-val-loss' : '', r.toText),
      );
    } else {
      val.textContent = r.toText;
    }
    nodes.push(div('pc-stat', span('pc-stat-k', r.label), div('pc-bar', ...barKids), val));
  }
  container.replaceChildren(...nodes);
}

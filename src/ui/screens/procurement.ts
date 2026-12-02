/**
 * The Crucible's shop menu (contracts/shop), over a paused run in a break, as Outpost Defense's shops are. Three pages, weapons,
 * mods and implants, on the left; the gun in focus turns in a lit studio drawn in place of the world (backdrop/gunstage.ts), with
 * its card under it: name, role, stats bars, the catalogue's line, and the price or why not. A mod shows fitted on its gun, its bars
 * showing what it adds. On the implants page the contractor stands in the studio instead (backdrop/bodystage.ts), wearing the
 * loadout with the implant in focus put on him, and the slots and the standard-issue core are listed over the rows. The brain
 * chips for key T (contracts/chips.ts) are sold under the implants on the same page: they are hardware in the head too.
 *
 * Rows are in the shops' order (order.ts): what can be had now, then what wants more credits, then the rest greyed at the bottom,
 * each group by name. The mouse over a row selects it as the arrow keys do: the card and the model are always the row under it.
 *
 * A fourth tab, Frame, opens the Distraint Frame's loadout (frameLoadout.ts), whose Back comes back here.
 *
 * Keys: up and down pick a row, left and right turn the page (right from Implants is the Frame tab), Enter or a click asks to buy (confirm.ts: Enter again or Buy goes
 * ahead, Esc or a click outside does not) or fits and takes off what is bought already, X or Delete sells a gun owned back (twice:
 * the first asks), Esc, E or Close goes back to the fight.
 */
import type { Ctx } from '../../core/contracts';
import type { ModId, WeaponId } from '../../core/gameplay';
import { ACTIVE } from '../../contracts/select';
import { SHOP_COPY, SUPPLY_WARES, lockWave, type SupplyId } from '../../contracts/shop/data';
import { issued, type ShopAct, type ShopOffer } from '../../contracts/shop/rules';
import { WEAPONS as DEFS, type WeaponDef } from '../../weapons/data';
import { MODS, MOD_ORDER, moddedDef } from '../../weapons/mods';
import { PICKUP_LOOK, implantColor } from '../../progression/data';
import '../css/implants-v2.css';
import {
  CORE_COPY, FAMILY_NAMES, HARDWARE_SLOT_WARES, IMPLANTS, MAKERS, REGION_NAMES, STREAK_SLOT_WARES,
  tierDurationScale, tierEffectScale, tierRearm, type ImplantId, type MakerId, type StreakTier,
} from '../../progression/implants';
import { activeMakerSets, activeSynergies, makerCount } from '../../progression/synergies';
import { CHIPS, CHIP_SLOTS, CHIP_SLOT_WARES } from '../../contracts/chips';
import { BodyStage } from '../backdrop/bodystage';
import { GunStage } from '../backdrop/gunstage';
import { WEAPONS as INFO } from '../data';
import { Label, div, h, markup, span } from '../dom';
import type { Hud } from '../Hud';
import { weaponIcon } from '../icons';
import type { Nav, NavItem } from './nav';
import { ConfirmBox } from './confirm';
import { implantName, offerName, orderOffers, standing, type Standing } from './order';
import { menuButton } from './parts';
import type { Screen } from './Screens';

/** Co-op: seconds a wave must have been running under the open shop before the shop shuts itself. */
const SHUT_AFTER = 0.75;

type Page = 'weapons' | 'mods' | 'streaks' | 'hardware' | 'chips';
const PAGES: readonly Page[] = ['weapons', 'mods', 'streaks', 'hardware', 'chips'];
const isBodyPage = (p: Page): boolean => p === 'streaks' || p === 'hardware' || p === 'chips';

const MAKER_SHORT: Readonly<Record<MakerId, string>> = {
  abattoir: 'ABT', ironclad: 'IRC', vector: 'VEC', vernier: 'VRN', phantom: 'PHT',
  kiln: 'KLN', voltaic: 'VLT', cadence: 'CDN', commissar: 'CMR',
};
const TIER_ROMAN: Readonly<Record<StreakTier, string>> = { 1: 'Mk I', 2: 'Mk II', 3: 'Mk III' };

/** The headings over the three groups of rows (order.ts). */
const GROUP_NAMES: Readonly<Record<Standing, string>> = { 0: 'Available now', 1: 'Insufficient funds', 2: 'Not at this time' };

const sameAct = (a: ShopAct, b: ShopAct): boolean =>
  a.kind === b.kind && a.id === b.id && (a.kind !== 'slot' || b.kind !== 'slot' || a.family === b.family);

const LOCK_ICON = '<svg class="pc-lock" viewBox="0 0 12 14" aria-hidden="true"><path d="M3 6V4a3 3 0 0 1 6 0v2h1.5v8h-9V6Zm1.6 0h2.8V4a1.4 1.4 0 0 0-2.8 0Z"/></svg>';

const credits = (n: number): string => n.toLocaleString('en-US');
/** A resupply row's tag and its colour: the pickups' own. */
const SUPPLY_TAG: Readonly<Record<SupplyId, [string, string]>> = {
  ammo: ['Ammo', PICKUP_LOOK.ammo.color], heal: ['Health', PICKUP_LOOK.health.color], armor: ['Armour', PICKUP_LOOK.armor.color],
};
const log01 = (v: number, lo: number, hi: number): number => Math.min(1, Math.max(0.04, Math.log(v / lo) / Math.log(hi / lo)));

/** One bar: what it measures, how full, and the number on it. */
interface Stat {
  label: string;
  of(d: WeaponDef): number;
  text(d: WeaponDef): string;
}

const perPull = (d: WeaponDef): number => d.damage * Math.max(1, d.pellets);

const STATS: readonly Stat[] = [
  { label: 'Damage', of: d => log01(perPull(d), 8, 1200), text: d => `${Math.round(perPull(d))}${d.pellets > 1 ? ` (${d.pellets}x)` : ''}` },
  // Akimbo's two guns in turn: twice one gun's rate.
  { label: 'Rate', of: d => log01(60 / d.interval * (d.akimbo ? 2 : 1), 40, 1800), text: d => `${Math.round(60 / d.interval * (d.akimbo ? 2 : 1))} rpm` },
  { label: 'Magazine', of: d => log01(Math.max(1, d.magSize), 1, 200), text: d => String(d.magSize) },
  { label: 'Reload', of: d => Math.max(0.06, 1 - d.reloadTime / 2.6), text: d => `${d.reloadTime.toFixed(1)} s` },
];

export class ProcurementScreen implements Screen {
  readonly el: HTMLElement;
  private nav: Nav | null = null;
  private page: Page = 'weapons';
  private readonly stage: GunStage;
  private readonly body: BodyStage;
  private readonly list: HTMLElement;
  /** The implant pages' head: the active family's 4 slots, active Maker Sets/Synergies, and the core. */
  private readonly slotStrip: HTMLElement;
  private readonly makerStrip: HTMLElement;
  private readonly implantHead: HTMLElement;
  private readonly tabs: Record<Page, HTMLElement>;
  private readonly wallet: Label;
  private readonly phase: Label;
  private readonly note: Label;
  private readonly close: NavItem;
  private readonly card: {
    name: Label; role: Label; lore: Label; price: Label; state: Label; stats: HTMLElement; buy: HTMLElement;
  };
  private offers: ShopOffer[] = [];
  private focusAct: ShopOffer['act'] | null = null;
  /** The row in focus, and the gun whose Sell has been pressed once and waits for the second press. */
  private focused: ShopOffer | null = null;
  private sellArmed: WeaponId | null = null;
  private readonly sellBtn: HTMLButtonElement;
  private readonly confirm: ConfirmBox;

  constructor(private readonly ctx: Ctx, private readonly hud: Hud) {
    this.confirm = new ConfirmBox(id => this.ctx.audio.play?.(id));
    this.stage = new GunStage(ctx);
    this.body = new BodyStage(ctx);
    const tab = (p: Page, label: string): HTMLElement => {
      const t = h('button', 'tab pc-tab', label);
      t.type = 'button';
      t.addEventListener('click', () => this.turn(p));
      return t;
    };
    this.tabs = {
      weapons: tab('weapons', 'Weapons'), mods: tab('mods', 'Mods'),
      streaks: tab('streaks', 'Streaks'), hardware: tab('hardware', 'Hardware'), chips: tab('chips', 'Chips'),
    };
    // The Frame's loadout is its own screen (frameLoadout.ts); its Back comes back here.
    const frameTab = h('button', 'tab pc-tab', 'Frame');
    frameTab.type = 'button';
    frameTab.addEventListener('click', () => {
      this.ctx.audio.play?.('ui_hover');
      this.hud.screens.show('frame');
    });
    this.slotStrip = div('pc-slots pc-slots-4');
    this.makerStrip = div('pc-makers');
    this.implantHead = div('pc-imp-head', this.slotStrip, this.makerStrip, span('pc-core', CORE_COPY));
    const wallet = span('pc-cr-n');
    const phase = span('pc-phase');
    const note = span('pc-note');
    this.close = menuButton('Back to the fight', () => this.leave());
    this.close.el.classList.add('mi-small');
    this.list = div('pc-list');
    const name = span('pc-name');
    const role = span('pc-role');
    const lore = h('p', 'pc-lore');
    const price = span('pc-price');
    const state = span('pc-state');
    const stats = div('pc-stats');
    const buy = div('pc-buy', price, state);
    this.card = { name: new Label(name), role: new Label(role), lore: new Label(lore), price: new Label(price), state: new Label(state), stats, buy };
    this.sellBtn = h('button', 'pc-sell');
    this.sellBtn.type = 'button';
    this.sellBtn.addEventListener('click', () => this.sellFocused());
    this.el = div('scr scr-proc',
      div('pc-side',
        span('pc-form', SHOP_COPY.form),
        span('pc-title', SHOP_COPY.title),
        div('pc-cr', span('pc-cr-t', 'Credits'), wallet),
        phase,
        div('pc-tabs', this.tabs.weapons, this.tabs.mods, this.tabs.streaks, this.tabs.hardware, this.tabs.chips, frameTab),
        this.implantHead,
        this.list,
        note,
        span('pc-terms', SHOP_COPY.terms),
        this.close.el,
      ),
      div('pc-card', name, role, stats, lore, buy, this.sellBtn),
      this.confirm.el,
    );
    this.wallet = new Label(wallet);
    this.phase = new Label(phase);
    this.note = new Label(note);
    addEventListener('keydown', e => {
      if (this.hud.screens.name !== 'procurement' || e.repeat) return;
      // E opened it at the pod, so it shuts it too.
      if (e.code === 'KeyE') this.leave();
      if (e.code === 'KeyX' || e.code === 'Delete') this.sellFocused();
    });
  }

  /** Co-op: the wave started under the open shop and it has been told to shut; and how long a wave has been seen running. */
  private shut = false;
  private waveFor = 0;

  open(nav: Nav): void {
    this.nav = nav;
    this.shut = false;
    this.waveFor = 0;
    this.note.set('');
    nav.back = () => this.leave();
    const step = (by: number) => () => this.turn(PAGES[(PAGES.indexOf(this.page) + by + PAGES.length) % PAGES.length]!);
    nav.left = step(-1);
    // Right from the last page is the Frame tab, which is its own screen.
    nav.right = () => {
      if (this.page !== PAGES[PAGES.length - 1]) step(1)();
      else {
        this.ctx.audio.play?.('ui_hover');
        this.hud.screens.show('frame');
      }
    };
    this.studio(true);
    this.refresh(0);
  }

  closed(): void {
    this.confirm.close();
    this.studio(false);
  }

  /** The gun's studio or the contractor's, whichever the page wants, or neither. */
  private studio(on: boolean): void {
    // A resupply row shows the contractor, not a gun.
    const body = on && (isBodyPage(this.page) || this.focusAct?.kind === 'supply');
    const gun = on && !body;
    // Down first, so the one going up is the one the renderer keeps.
    if (!gun) this.stage.active = false;
    if (!body) this.body.active = false;
    this.stage.active = gun;
    this.body.active = body;
  }

  update(dt: number): void {
    this.stage.update(dt);
    this.body.update(dt);
    const waves = this.ctx.waves;
    const left = Math.max(0, Math.ceil(waves.nextWaveIn));
    const rest = this.ctx.coop?.world?.team.rest;
    if (!rest) {
      this.phase.set(`Break. Wave ${waves.wave + 1} in ${left} s, when you leave.`);
      return;
    }
    // Co-op: nothing waits under the shop. The clock is the team's and it is running; the key readies up from here too.
    const key = this.ctx.input.labelFor?.('nextWave') ?? 'L';
    const mine = this.ctx.coop?.lobby.me?.slot ?? -1;
    if (waves.phase === 'intermission') {
      this.waveFor = 0;
      this.phase.set(`Break. Wave ${waves.wave + 1} in ${left} s. The clock is running: ${rest.ready.length}/${rest.need} ready`
        + `${rest.ready.includes(mine) ? ', you among them.' : `. ${key}: ready up.`}`);
    } else if (!this.shut && (this.waveFor += dt) >= SHUT_AFTER) {
      // A guest reads the waves from two places (the wave's own event and the snapshots), which can disagree for a moment:
      // only a wave that has plainly been running shuts the shop.
      // The wave is in: the pod is gone, and nobody should be standing in a shop. Once: a browser that wants a click gets told.
      this.shut = true;
      this.phase.set(`Wave ${waves.wave} has started. The shop is shut.`);
      this.ctx.hud.callout?.(`WAVE ${waves.wave} · the shop is shut`);
      this.leave();
    }
  }

  private get shop() {
    return this.ctx.contracts.shop ?? null;
  }

  private turn(p: Page): void {
    if (p === this.page) return;
    this.confirm.close();
    this.page = p;
    this.ctx.audio.play?.('ui_hover');
    this.studio(true);
    this.refresh(0);
  }

  /**
   * Rebuilds the page's rows in the shops' order. `keep` is the row to land on; with `follow`, the row that sells `follow`
   * instead, if it is still in the same group as `wasIn` (a mod fitted stays put; a gun bought drops to the bottom, and the
   * focus stays where it was rather than chase it).
   */
  private refresh(keep: number, follow?: ShopAct, wasIn?: Standing): void {
    const shop = this.shop;
    if (!shop) return;
    for (const p of PAGES) this.tabs[p].classList.toggle('on', p === this.page);
    this.offers = orderOffers(
      this.page === 'weapons' ? [...shop.supplyOffers(), ...shop.weaponOffers()]
        : this.page === 'mods' ? shop.modOffers()
          : this.page === 'streaks' ? shop.streakOffers()
            : this.page === 'hardware' ? shop.hardwareOffers()
              : shop.chipOffers(),
    );
    this.implantHead.style.display = isBodyPage(this.page) ? '' : 'none';
    if (isBodyPage(this.page)) this.slots();
    const items: NavItem[] = [];
    const kids: HTMLElement[] = [];
    let group = -1;
    for (const o of this.offers) {
      const g = standing(o.why);
      if (g !== group) {
        group = g;
        kids.push(span('pc-group', GROUP_NAMES[g]));
      }
      const item = this.row(o);
      item.el.classList.toggle('shut', g === 2);
      item.hover = true;
      items.push(item);
      kids.push(item.el);
    }
    this.list.replaceChildren(...kids);
    items.push(this.close);
    this.wallet.set(credits(shop.credits));
    let at = Math.min(keep, this.offers.length - 1);
    if (follow) {
      const i = this.offers.findIndex(o => sameAct(o.act, follow));
      if (i >= 0 && standing(this.offers[i]!.why) === wasIn) at = i;
    }
    this.nav?.set(items, at);
    this.select(this.offers[at]!);
  }

  /** Active family's 4-slot strip + active Maker Set Bonuses & Cross-Item Synergies strip. */
  private slots(): void {
    const shop = this.shop!;
    const l = shop.loadout;
    const rack = shop.chips;
    const cleared = shop.view().cleared;

    if (this.page === 'chips') {
      this.slotStrip.replaceChildren(...Array.from({ length: CHIP_SLOTS }, (_, i) => {
        const id = rack.fitted[i];
        const open = i < rack.slots;
        const w = CHIP_SLOT_WARES[i]!;
        const wave = lockWave(ACTIVE.def.id, w.wave);
        const text = open ? (id ? CHIPS[id].name : 'Empty') : wave > cleared ? `Wave ${wave}` : credits(w.price);
        const box = div('pc-slot', span('pc-slot-n', `Chip ${i + 1}`), span('pc-slot-v', text));
        box.classList.toggle('open', open);
        box.classList.toggle('worn', !!id);
        if (id) box.style.setProperty('--imp', CHIPS[id].color);
        return box;
      }));
    } else {
      const fam = this.page === 'hardware' ? 'hardware' : 'streak';
      const wares = fam === 'hardware' ? HARDWARE_SLOT_WARES : STREAK_SLOT_WARES;
      const openCount = fam === 'hardware' ? l.hardwareSlots : l.streakSlots;
      const fitted = [...l.fitted].filter(id => IMPLANTS[id].family === fam);
      const prefix = fam === 'hardware' ? 'HW' : 'Streak';
      this.slotStrip.replaceChildren(...wares.map((w, i) => {
        const id = fitted[i];
        const open = i < openCount;
        const wave = lockWave(ACTIVE.def.id, w.wave);
        const text = open ? (id ? implantName(id) : 'Empty') : wave > cleared ? `Wave ${wave}` : credits(w.price);
        const box = div('pc-slot', span('pc-slot-n', `${prefix} ${i + 1}`), span('pc-slot-v', text));
        box.classList.toggle('open', open);
        box.classList.toggle('worn', !!id);
        if (id) box.style.setProperty('--imp', implantColor(id));
        return box;
      }));
    }

    const pills: HTMLElement[] = [];
    for (const s of activeMakerSets(l.fitted, rack.fitted)) {
      const cls = s.threePiece ? 'pc-maker-pill p3' : s.twoPiece ? 'pc-maker-pill p2' : 'pc-maker-pill';
      const badge = s.threePiece ? `${s.count}/3 · 3PC` : s.twoPiece ? `${s.count}/3 · 2PC` : `${s.count}/3`;
      const pill = div(cls, h('b', '', MAKER_SHORT[s.maker.id]), span('', badge));
      pill.title = `${s.maker.name}\n2pc: ${s.maker.bonus2}\n3pc: ${s.maker.bonus3}`;
      pills.push(pill);
    }
    for (const syn of activeSynergies(l.fitted, rack.fitted)) {
      const pill = div('pc-maker-pill syn', h('b', '', 'SYN'), span('', syn.name));
      pill.title = syn.effect;
      pills.push(pill);
    }
    this.makerStrip.replaceChildren(...pills);
  }

  private makerBlock(maker: MakerId | null): HTMLElement | null {
    if (!maker) return null;
    const def = MAKERS[maker];
    const shop = this.shop!;
    const n = makerCount(maker, shop.loadout.fitted, shop.chips.fitted);
    return div('pc-maker-card',
      h('b', '', `${def.name} (${n}/3 fitted)`),
      div(n >= 2 ? 'on' : '', `2pc: ${def.bonus2}`),
      div(n >= 3 ? 'on' : '', `3pc: ${def.bonus3}`),
    );
  }

  /** A brain chip's row or a chip slot's. */
  private chipRow(o: ShopOffer): NavItem {
    const chip = o.act.kind === 'chip' ? o.act.id : null;
    const right = o.fitted ? 'Fitted' : o.locked ? `Wave ${o.ware.wave}`
      : o.replacesChip && o.why === null ? `Replaces ${CHIPS[o.replacesChip].name}`
        : o.owned ? (chip ? 'Fit' : 'Open') : credits(o.ware.price);
    const makerTag = chip && CHIPS[chip].maker ? MAKER_SHORT[CHIPS[chip].maker!] : (chip ? 'Chip' : 'Slot');
    const ico = span('pc-ico pc-cls', makerTag);
    if (chip) ico.style.color = CHIPS[chip].color;
    const label = chip ? CHIPS[chip].name : `Brain chip slot ${o.act.id}`;
    const el = div('pc-row', ico, span('pc-k', label), span('pc-v', o.locked ? markup(LOCK_ICON) : null, right));
    el.classList.toggle('locked', o.locked);
    el.classList.toggle('owned', o.owned && !o.fitted);
    el.classList.toggle('fitted', o.fitted);
    el.classList.toggle('poor', standing(o.why) === 1);
    return { el, activate: () => this.choose(o), focused: () => this.select(o) };
  }

  /** A chip in focus: contractor as he is, and its card. */
  private selectChip(o: ShopOffer): void {
    const chip = o.act.kind === 'chip' ? o.act.id : null;
    this.body.show(this.shop!.loadout.fitted, null);
    const c = this.card;
    const line = (k: string, v: string) => div('pc-line', span('pc-stat-k', k), span('pc-line-v', v));
    const key = this.ctx.input.labelFor('sonar');
    if (chip) {
      const d = CHIPS[chip];
      const charges = d.charges ?? 1;
      c.name.set(d.name);
      c.role.set(`Brain chip, key ${key}. Tap to fire active chip, hold to switch.${d.maker ? ` Made by ${MAKERS[d.maker].name}.` : ''}`);
      const rows: HTMLElement[] = [line('Does', d.does)];
      const timing = charges > 1
        ? `${charges} charges · ${d.cooldown} s recharge`
        : d.duration > 0 ? `${d.duration} s active · ${d.cooldown} s cooldown` : `${d.cooldown} s cooldown`;
      rows.push(line('Timing', timing));
      if (d.recharge) rows.push(line('Charges', d.recharge));
      const mk = this.makerBlock(d.maker);
      if (mk) rows.push(mk);
      c.stats.replaceChildren(...rows);
    } else {
      c.name.set(`Brain chip slot ${o.act.id}`);
      c.role.set(`Opens brain chip slot ${o.act.id} of ${CHIP_SLOTS}. Tap ${key} to use the chip in hand, hold to cycle.`);
      c.stats.replaceChildren();
    }
    c.lore.set(o.ware.lore);
    const verb = o.fitted ? 'Take out' : o.replacesChip ? `${o.owned ? 'Fit' : 'Buy'}, replacing ${CHIPS[o.replacesChip].name}`
      : o.owned ? 'Fit' : chip ? 'Buy and fit' : 'Buy';
    c.price.set(o.owned ? (issued(o.ware) ? 'Issued' : chip ? 'Bought' : 'Open') : credits(o.ware.price));
    c.state.set(o.why ?? `Enter: ${verb}`);
    c.buy.classList.toggle('locked', o.locked);
    c.buy.classList.toggle('ready', o.why === null);
    c.buy.classList.toggle('poor', standing(o.why) === 1);
  }

  /** An implant, slot, or Mk II/III upgrade row. */
  private implantRow(o: ShopOffer): NavItem {
    const act = o.act;
    const isUp = act.kind === 'upgrade';
    const imp = act.kind === 'implant' || act.kind === 'upgrade' ? act.id : null;
    const def = imp ? IMPLANTS[imp] : null;
    const l = this.shop!.loadout;
    const curTier = imp && def?.family === 'streak' ? l.tierOf(imp) : 1;
    const nextTier = Math.min(3, curTier + 1) as 2 | 3;

    const labelNodes: (string | HTMLElement)[] = [];
    if (act.kind === 'upgrade') {
      labelNodes.push(`${implantName(act.id)} → ${TIER_ROMAN[nextTier]}`);
    } else if (imp) {
      labelNodes.push(implantName(imp));
      if (def?.family === 'streak' && o.owned && curTier > 1) labelNodes.push(span('pc-tier', TIER_ROMAN[curTier]));
    } else if (act.kind === 'slot') {
      labelNodes.push(`${act.family === 'hardware' ? 'Hardware' : 'Streak'} slot ${act.id}`);
    }

    const right = o.fitted ? 'Fitted' : o.locked ? `Wave ${o.ware.wave}`
      : o.replaces && o.why === null ? `Replaces ${implantName(o.replaces)}`
        : o.owned ? (imp ? (isUp ? 'Done' : 'Fit') : 'Open') : credits(o.ware.price);

    const tag = isUp ? TIER_ROMAN[nextTier]
      : def?.offLabel ? 'OFF-LBL'
        : def?.maker ? MAKER_SHORT[def.maker]
          : def ? FAMILY_NAMES[def.family].slice(0, 6)
            : 'Slot';
    const ico = span('pc-ico pc-cls', tag);
    if (imp && !isUp) ico.style.color = implantColor(imp);
    const el = div('pc-row', ico, span('pc-k', ...labelNodes), span('pc-v', o.locked ? markup(LOCK_ICON) : null, right));
    el.classList.toggle('locked', o.locked);
    el.classList.toggle('owned', o.owned && !o.fitted);
    el.classList.toggle('fitted', o.fitted);
    el.classList.toggle('offlabel', !!def?.offLabel && !isUp);
    el.classList.toggle('upgrade', isUp);
    el.classList.toggle('poor', standing(o.why) === 1);
    return { el, activate: () => this.choose(o), focused: () => this.select(o) };
  }

  /** A resupply row: its tag in the pickup's colour, and the price, or Full. */
  private supplyRow(id: SupplyId, o: ShopOffer): NavItem {
    const [tag, color] = SUPPLY_TAG[id];
    const ico = span('pc-ico pc-cls', tag);
    ico.style.color = color;
    const el = div('pc-row', ico, span('pc-k', SUPPLY_WARES[id].name), span('pc-v', o.why === 'Full' ? 'Full' : credits(o.ware.price)));
    el.classList.toggle('owned', o.why === 'Full');
    el.classList.toggle('poor', standing(o.why) === 1);
    return { el, activate: () => this.choose(o), focused: () => this.select(o) };
  }

  /** A resupply in focus: the contractor, what it does, and where he stands now. */
  private selectSupply(id: SupplyId, o: ShopOffer): void {
    this.body.show(this.shop!.loadout.fitted, null);
    const p = this.ctx.player;
    const c = this.card;
    const line = (k: string, v: string) => div('pc-line', span('pc-stat-k', k), span('pc-line-v', v));
    const short = [...this.ctx.weapons.owned].filter(g => { const a = this.ctx.weapons.ammo(g); return a.reserve < a.maxReserve; }).length;
    const now = id === 'heal' ? `${Math.ceil(p.health)} of ${p.maxHealth} health` : id === 'armor' ? `${Math.ceil(p.armor)} armour`
      : short === 0 ? 'Every reserve full' : `${short} gun${short === 1 ? '' : 's'} short of a full reserve`;
    c.name.set(SUPPLY_WARES[id].name);
    c.role.set('Resupply. Bought as often as it is needed, between waves.');
    c.stats.replaceChildren(line('Does', SUPPLY_WARES[id].does), line('Now', now));
    c.lore.set(o.ware.lore);
    c.price.set(credits(o.ware.price));
    c.state.set(o.why ?? 'Enter: Buy');
    c.buy.classList.toggle('locked', false);
    c.buy.classList.toggle('ready', o.why === null);
    c.buy.classList.toggle('poor', standing(o.why) === 1);
  }

  private row(o: ShopOffer): NavItem {
    if (o.act.kind === 'supply') return this.supplyRow(o.act.id, o);
    if (o.act.kind === 'chip' || o.act.kind === 'chipSlot') return this.chipRow(o);
    if (o.act.kind !== 'weapon' && o.act.kind !== 'mod') return this.implantRow(o);
    const gun = o.act.kind === 'weapon' ? o.act.id : MODS[o.act.id].weapon;
    const label = o.act.kind === 'weapon' ? INFO[o.act.id].name : MODS[o.act.id].name;
    const right = o.fitted ? 'Fitted' : o.owned ? (o.act.kind === 'mod' ? 'Fit' : issued(o.ware) ? 'Issued' : 'Owned')
      : o.locked ? `Wave ${o.ware.wave}` : credits(o.ware.price);
    const el = div('pc-row',
      span('pc-ico', markup(weaponIcon(gun))),
      span('pc-k', label),
      span('pc-v', o.locked ? markup(LOCK_ICON) : null, right),
    );
    el.classList.toggle('locked', o.locked);
    el.classList.toggle('owned', o.owned && !o.fitted);
    el.classList.toggle('fitted', o.fitted);
    el.classList.toggle('poor', standing(o.why) === 1);
    return { el, activate: () => this.choose(o), focused: () => this.select(o) };
  }

  /** An implant, slot, or Mk upgrade in focus: fitted on him in the studio, and its detail card. */
  private selectImplant(o: ShopOffer): void {
    const act = o.act;
    const imp = act.kind === 'implant' || act.kind === 'upgrade' ? act.id : null;
    const nextTier = (imp ? Math.min(3, this.shop!.loadout.tierOf(imp) + 1) : 2) as 2 | 3;
    this.body.show(this.shop!.loadout.fitted, imp);
    const c = this.card;
    const line = (k: string, v: string) => div('pc-line', span('pc-stat-k', k), span('pc-line-v', v));
    if (act.kind === 'upgrade' && imp) {
      const d = IMPLANTS[imp];
      const prev = (nextTier - 1) as StreakTier;
      c.name.set(`${implantName(imp)} · ${TIER_ROMAN[nextTier]}`);
      c.role.set(`Streak implant upgrade (${TIER_ROMAN[prev]} → ${TIER_ROMAN[nextTier]}). Permanent for this run.`);
      c.stats.replaceChildren(
        line('Duration', `${Math.round(tierDurationScale(prev) * 100)}% → ${Math.round(tierDurationScale(nextTier) * 100)}%`),
        line('Rearm', `${tierRearm(prev)} s → ${tierRearm(nextTier)} s`),
        line('Output', `${Math.round(tierEffectScale(prev) * 100)}% → ${Math.round(tierEffectScale(nextTier) * 100)}%`),
        line('Does', d.does),
      );
    } else if (imp) {
      const d = IMPLANTS[imp];
      const tier = this.shop!.loadout.tierOf(imp);
      const region = REGION_NAMES[d.region];
      const familyTag = d.offLabel ? 'Off-Label hardware' : FAMILY_NAMES[d.family];
      const excl = d.exclusiveGroup ? ` Mutually exclusive within the ${d.exclusiveGroup} group.` : '';
      c.name.set(d.family === 'streak' && o.owned && tier > 1 ? `${implantName(imp)} · ${TIER_ROMAN[tier]}` : implantName(imp));
      c.role.set(`${familyTag}, on the ${region}: ${d.part}.${excl}`);
      const rows: HTMLElement[] = [];
      if (d.family === 'streak') {
        rows.push(line('Trigger', d.trigger), line('Does', d.does), line('Rearms', `${tierRearm(tier)} s after it ends (${TIER_ROMAN[tier]})`));
      } else {
        rows.push(line('Passive', d.does));
        if (d.offLabel && d.costNote) rows.push(div('pc-offlabel-cost', `OFF-LABEL COST: ${d.costNote}`));
      }
      const mk = this.makerBlock(d.maker);
      if (mk) rows.push(mk);
      c.stats.replaceChildren(...rows);
    } else if (act.kind === 'slot') {
      const fam = act.family === 'hardware' ? 'Hardware' : 'Streak implant';
      c.name.set(`${fam} slot ${act.id}`);
      c.role.set(`Opens ${fam.toLowerCase()} slot ${act.id} of 4.`);
      c.stats.replaceChildren();
    }
    c.lore.set(o.ware.lore);
    const verb = act.kind === 'upgrade' ? `Upgrade to ${TIER_ROMAN[nextTier]}`
      : o.fitted ? 'Take off'
        : o.replaces ? `${o.owned ? 'Fit' : 'Buy'}, replacing ${implantName(o.replaces)}`
          : o.owned ? 'Fit' : imp ? 'Buy and fit' : 'Buy';
    c.price.set(o.owned ? (issued(o.ware) ? 'Issued' : imp ? 'Bought' : 'Open') : credits(o.ware.price));
    c.state.set(o.why ?? `Enter: ${verb}`);
    c.buy.classList.toggle('locked', o.locked);
    c.buy.classList.toggle('ready', o.why === null);
    c.buy.classList.toggle('poor', standing(o.why) === 1);
  }

  /** The row in focus: its gun on the turntable, and its card. */
  private select(o: ShopOffer): void {
    this.focusAct = o.act;
    this.focused = o;
    if (o.act.kind !== 'weapon' || o.act.id !== this.sellArmed) this.sellArmed = null;
    this.sellLine(o);
    this.studio(true);
    if (o.act.kind === 'supply') {
      this.selectSupply(o.act.id, o);
      return;
    }
    if (o.act.kind === 'implant' || o.act.kind === 'upgrade' || o.act.kind === 'slot') {
      this.selectImplant(o);
      return;
    }
    if (o.act.kind === 'chip' || o.act.kind === 'chipSlot') {
      this.selectChip(o);
      return;
    }
    const mod = o.act.kind === 'mod' ? o.act.id : null;
    const id: WeaponId = mod ? MODS[mod].weapon : (o.act.id as WeaponId);
    // A mod shows fitted on its gun; a gun shows as it would come to you, with what you have fitted on it.
    const fitted = new Set<ModId>(mod ? [mod] : [...(this.ctx.weapons.fitted ?? [])]);
    this.stage.show(id, fitted);
    const c = this.card;
    c.name.set(mod ? `${INFO[id].name}: ${MODS[mod].name}` : INFO[id].name);
    c.role.set(`Key ${DEFS[id].slot}. ${INFO[id].role}`);
    c.lore.set(o.ware.lore);
    this.bars(DEFS[id], mod ? moddedDef(id, new Set([mod])) : DEFS[id]);
    const verb = o.act.kind === 'mod' && o.owned ? (o.fitted ? 'Take off' : 'Fit') : 'Buy';
    c.price.set(o.owned ? (issued(o.ware) ? 'Issued' : o.act.kind === 'mod' ? 'Bought' : 'Owned') : credits(o.ware.price));
    c.state.set(o.why ?? `Enter: ${verb}`);
    c.buy.classList.toggle('locked', o.locked);
    c.buy.classList.toggle('ready', o.why === null);
    c.buy.classList.toggle('poor', standing(o.why) === 1);
  }

  /** The Sell button under a gun owned: what it pays, or why it cannot be sold. Hidden on any other row. */
  private sellLine(o: ShopOffer): void {
    const b = this.sellBtn;
    const show = o.act.kind === 'weapon' && o.owned;
    b.style.display = show ? '' : 'none';
    if (!show) return;
    const armed = this.sellArmed === o.act.id;
    const pay = credits(o.refund ?? 0);
    const held = (this.ctx.weapons as { mods?: ReadonlySet<ModId> }).mods;
    const mods = MOD_ORDER.filter(m => MODS[m].weapon === o.act.id && held?.has(m)).length;
    const with_ = mods ? ` with ${mods} mod${mods === 1 ? '' : 's'}` : '';
    b.textContent = o.sell ? `Cannot sell. ${o.sell}` : armed ? `Confirm: sell${with_} for ${pay}` : `X: Sell back${with_} for ${pay}`;
    b.disabled = !!o.sell;
    b.classList.toggle('armed', armed);
  }

  /** X, Delete or the button: the first press asks, the second sells the gun in focus back. */
  private sellFocused(): void {
    const o = this.focused;
    const shop = this.shop;
    if (!shop || !o || o.act.kind !== 'weapon' || !o.owned) return;
    const id = o.act.id;
    const name = INFO[id].name;
    if (o.sell) {
      this.note.set(o.sell);
      this.ctx.audio.play?.('ui_error');
      return;
    }
    const pay = credits(o.refund ?? 0);
    if (this.sellArmed !== id) {
      this.sellArmed = id;
      this.note.set(`Again to sell the ${name} for ${pay}.`);
      this.ctx.audio.play?.('ui_click');
      this.sellLine(o);
      return;
    }
    this.sellArmed = null;
    const why = shop.sell(id);
    this.note.set(why ?? `Sold: ${name}, +${pay}`);
    this.ctx.audio.play?.(why ? 'ui_error' : 'ui_confirm');
    this.refresh(Math.max(0, this.offers.indexOf(o)), o.act, standing(o.why));
  }

  /** The bars for `now`, with what it adds over `base` lit. */
  private bars(base: WeaponDef, now: WeaponDef): void {
    this.card.stats.replaceChildren(...STATS.map(s => {
      const from = s.of(base), to = s.of(now);
      const fill = span('pc-fill');
      fill.style.width = `${(Math.min(from, to) * 100).toFixed(1)}%`;
      const gain = span('pc-gain');
      gain.style.left = fill.style.width;
      gain.style.width = `${(Math.max(0, to - from) * 100).toFixed(1)}%`;
      return div('pc-stat', span('pc-stat-k', s.label), div('pc-bar', fill, gain), span('pc-stat-v', s.text(now)));
    }));
  }

  /**
   * Enter or a click on a row. Anything that costs credits asks first (confirm.ts); fitting or taking off what is bought already
   * is free and happens at once, and a row that cannot be had says why at once.
   */
  private choose(o: ShopOffer): void {
    if (o.why !== null || o.owned || o.ware.price <= 0) {
      this.buy(o);
      return;
    }
    const act = o.act;
    const what = act.kind === 'weapon' ? `the ${INFO[act.id].name}` : act.kind === 'mod' ? `${MODS[act.id].name} for the ${INFO[MODS[act.id].weapon].name}`
      : offerName(o);
    this.ctx.audio.play?.('ui_click');
    this.confirm.ask({ what, price: `${credits(o.ware.price)} credits`, yes: () => this.buy(o) });
  }

  private buy(o: ShopOffer): void {
    const shop = this.shop;
    if (!shop) return;
    const why = shop.buy(o.act);
    const act = o.act;
    const name = offerName(o);
    if (why) {
      this.note.set(why);
      this.ctx.audio.play?.('ui_error');
    } else {
      const fitted = act.kind === 'mod' ? this.ctx.weapons.fitted?.has(act.id) : act.kind === 'chip' ? shop.chips.fitted.includes(act.id)
        : act.kind === 'implant' && shop.loadout.fitted.has(act.id);
      const bought = act.kind === 'supply' || act.kind === 'weapon' || act.kind === 'slot' || act.kind === 'chipSlot';
      this.note.set(act.kind === 'upgrade' ? `Upgraded: ${name}` : bought ? `Bought: ${name}` : fitted ? `Fitted: ${name}` : `Taken off: ${name}`);
      this.ctx.audio.play?.('ui_confirm');
    }
    this.refresh(Math.max(0, this.offers.indexOf(o)), act, standing(o.why));
  }

  private leave(): void {
    this.studio(false);
    if (!this.hud.resume()) {
      this.studio(true);
      this.note.set('The browser wants a key or a click: press Enter on Back to the fight.');
    }
  }
}

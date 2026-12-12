/**
 * Procurement (contracts/shop): serves the Crucible, Endless Humans, Retraining and Endless War over a paused run in a break.
 * Three pages: Weapons (your guns first with real modded numbers, Resupply in its own group, then unowned guns grouped by kind
 * with their mod slots on each card), Mods (Path B slot catalogue: your guns on the left, slot columns on the right, live stacked
 * preview on the floating gun with chips and build-vs-after-Enter bars showing green gains and red losses), and Implants (the
 * contractor wearing implants and brain chips, untouched). A fourth tab, Frame, opens the Distraint Frame's loadout.
 *
 * Keys: Tab turns page; on Mods, [ and ] change gun, up/down move within a slot, left/right move between slots (left from the
 * first slot goes to the gun list); on Weapons and Implants, up/down pick a row and left/right turn page (right from Implants
 * opens Frame). Enter or a click acts (buying asks first via confirm.ts); X or Delete sells an owned gun back; Esc or E leaves.
 */
import '../css/procurement.css';
import '../css/implants-v2.css';
import type { Ctx } from '../../core/contracts';
import type { ModId, WeaponId } from '../../core/gameplay';
import { ACTIVE } from '../../contracts/select';
import { SHOP_COPY, SHOP_FREE, SUPPLY_WARES, lockWave, priceOf, type SupplyId } from '../../contracts/shop/data';
import { issued, type ShopAct, type ShopOffer } from '../../contracts/shop/rules';
import { WEAPONS as DEFS, type WeaponDef } from '../../weapons/data';
import { MODS, MOD_ORDER, moddedDef } from '../../weapons/mods';
import { PICKUP_LOOK, implantColor } from '../../progression/data';
import {
  CORE_COPY, FAMILY_NAMES, HARDWARE_SLOT_WARES, IMPLANTS, MAKERS, REGION_NAMES, STREAK_SLOT_WARES,
  tierDurationScale, tierEffectScale, tierRearm, type ImplantId, type MakerId, type StreakTier,
} from '../../progression/implants';
import { activeMakerSets, activeSynergies, makerCount } from '../../progression/synergies';
import { CHIPS, CHIP_SLOTS, CHIP_SLOT_WARES } from '../../contracts/chips';
import { BodyStage } from '../backdrop/bodystage';
import { GunStage, type StageArea } from '../backdrop/gunstage';
import { WEAPONS as INFO } from '../data';
import { Label, div, h, markup, span } from '../dom';
import type { Hud } from '../Hud';
import { weaponIcon } from '../icons';
import {
  buildSlotColumns,
  compareBuildStats,
  describeModEffect,
  fittedForGun,
  groupWeaponsPage,
  gunModSummary,
  ownedGunsInOrder,
  railCounts,
  railGuns,
  previewMods,
  clashNote,
  replacedMods,
  slotTitle,
  weaponKind,
  type SlotColumn,
} from './catalogue';
import { ConfirmBox } from './confirm';
import type { Nav, NavItem } from './nav';
import { implantName, offerName, orderOffers, standing, type Standing } from './order';
import { menuButton } from './parts';
import type { Screen } from './Screens';

/** Co-op: seconds a wave must have been running under the open shop before the shop shuts itself. */
const SHUT_AFTER = 0.75;

type Page = 'weapons' | 'mods' | 'streaks' | 'hardware' | 'chips';
const PAGES: readonly Page[] = ['weapons', 'mods', 'streaks', 'hardware', 'chips'];
const isImplantPage = (p: Page): boolean => p === 'streaks' || p === 'hardware' || p === 'chips';

/** The headings over the three groups of rows on the Implants pages (order.ts). */
const GROUP_NAMES: Readonly<Record<Standing, string>> = { 0: 'Available now', 1: 'Insufficient funds', 2: 'Not at this time' };

const WEAPONS_STAGE_AREA: StageArea = { x: 0.65, y: 0.33, w: 0.68, h: 0.56 };
const MODS_STAGE_FALLBACK: StageArea = { x: 0.445, y: 0.21, w: 0.44, h: 0.26 };

const sameAct = (a: ShopAct, b: ShopAct): boolean => {
  if (a.kind !== b.kind || a.id !== b.id) return false;
  if (a.kind === 'slot' && b.kind === 'slot') return a.family === b.family;
  return true;
};

const MAKER_SHORT: Readonly<Record<MakerId, string>> = {
  aetherlift: 'AETHR', abattoir: 'ABTTR', kiln: 'KILN', vernier: 'VRNR',
  compliance: 'CMPLY', rampart: 'RMPRT', nullform: 'NULL', kinesis: 'KNSIS', concordat: 'CNCRD',
};

const TIER_ROMAN: Readonly<Record<StreakTier, string>> = { 1: 'Mk I', 2: 'Mk II', 3: 'Mk III' };

const LOCK_ICON = '<svg class="pc-lock" viewBox="0 0 12 14" aria-hidden="true"><path d="M3 6V4a3 3 0 0 1 6 0v2h1.5v8h-9V6Zm1.6 0h2.8V4a1.4 1.4 0 0 0-2.8 0Z"/></svg>';

const credits = (n: number): string => n.toLocaleString('en-US');
/** Mod names joined for the shop's "replacing" lines: "A", "A and B". */
const names = (ids: readonly ModId[]): string => ids.map(m => MODS[m].name).join(' and ');

/** A resupply row's tag and its colour: the pickups' own. */
const SUPPLY_TAG: Readonly<Record<SupplyId, [string, string]>> = {
  ammo: ['Ammo', PICKUP_LOOK.ammo.color], heal: ['Health', PICKUP_LOOK.health.color], armor: ['Armour', PICKUP_LOOK.armor.color],
};

interface TileEntry {
  col: number;
  row: number;
  offer: ShopOffer;
  el: HTMLElement;
  foot: HTMLElement;
  navIndex: number;
}

interface GunRowEntry {
  gun: WeaponId;
  el: HTMLElement;
  navIndex: number;
}

export class ProcurementScreen implements Screen {
  readonly el: HTMLElement;
  private nav: Nav | null = null;
  private page: Page = 'weapons';
  private readonly stage: GunStage;
  private readonly body: BodyStage;
  private readonly list: HTMLElement;
  /** The implant pages' head: the active family's 4 slots, active maker sets / synergies, and the core line. */
  private readonly slotStrip: HTMLElement;
  private readonly makerStrip: HTMLElement;
  private readonly implantHead: HTMLElement;
  private readonly tabs: Record<Page, HTMLElement>;
  private readonly wallet: Label;
  private readonly phase: Label;
  private readonly note: Label;
  private readonly close: NavItem;
  private readonly card: {
    name: Label; role: Label; mods: HTMLElement; lore: Label; price: Label; state: Label; stats: HTMLElement; buy: HTMLElement;
  };
  /** Right pane for the Mods page (slot catalogue). */
  private readonly cat: {
    main: HTMLElement;
    stageBox: HTMLElement;
    gunName: Label;
    gunSub: Label;
    chips: HTMLElement;
    cardName: Label;
    cardRole: Label;
    cardStats: HTMLElement;
    cardLore: Label;
    cardPrice: Label;
    cardState: Label;
    cardBuy: HTMLElement;
    grid: HTMLElement;
  };
  private offers: ShopOffer[] = [];
  private modOffersCache: ShopOffer[] = [];
  private ownedGuns: WeaponId[] = [];
  private selectedGun: WeaponId | null = null;
  private slotCols: SlotColumn[] = [];
  private tileEntries: TileEntry[] = [];
  private gunRowEntries: GunRowEntry[] = [];
  private focusAct: ShopOffer['act'] | null = null;
  /** The row in focus, and the gun whose Sell has been pressed once and waits for the second press. */
  private focused: ShopOffer | null = null;
  private sellArmed: WeaponId | null = null;
  private readonly sellBtn: HTMLButtonElement;
  private readonly confirm: ConfirmBox;
  private lastLayoutW = 0;
  private lastLayoutH = 0;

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
      weapons: tab('weapons', 'Weapons'),
      mods: tab('mods', 'Mods'),
      streaks: tab('streaks', 'Streaks'),
      hardware: tab('hardware', 'Hardware'),
      chips: tab('chips', 'Brain chips'),
    };
    // The Frame's loadout is its own screen (frameLoadout.ts); its Back comes back here.
    const frameTab = h('button', 'tab pc-tab', 'Mech Garage');
    frameTab.type = 'button';
    frameTab.addEventListener('click', () => {
      this.ctx.audio.play?.('ui_hover');
      this.hud.screens.show('frame');
    });
    this.slotStrip = div('pc-slots four');
    this.makerStrip = div('pc-makers');
    this.implantHead = div('pc-imp-head', this.slotStrip, this.makerStrip, span('pc-core', CORE_COPY));
    const wallet = span('pc-cr-n');
    const phase = span('pc-phase');
    const note = span('pc-note');
    this.close = menuButton('Back to the fight', () => this.leave(true));
    this.close.el.classList.add('mi-small');
    this.list = div('pc-list');

    // Weapons & Implants card
    const name = span('pc-name');
    const role = span('pc-role');
    const gunMods = div('pc-gun-mods');
    gunMods.style.display = 'none';
    const lore = h('p', 'pc-lore');
    const price = span('pc-price');
    const state = span('pc-state');
    const stats = div('pc-stats');
    const buy = div('pc-buy', price, state);
    this.card = {
      name: new Label(name), role: new Label(role), mods: gunMods, lore: new Label(lore),
      price: new Label(price), state: new Label(state), stats, buy,
    };
    this.sellBtn = h('button', 'pc-sell');
    this.sellBtn.type = 'button';
    this.sellBtn.addEventListener('click', () => this.sellFocused());

    // Mods page: Path B slot catalogue right pane
    const catGunName = span('pc-cat-gn');
    const catGunSub = span('pc-cat-gs');
    const catChips = div('pc-chips-bar');
    const catStageBox = div('pc-cat-stage', catGunName, catGunSub, catChips);
    const catCardName = span('pc-cat-cname');
    const catCardRole = span('pc-cat-crole');
    const catCardStats = div('pc-cat-stats');
    const catCardLore = h('p', 'pc-cat-clore');
    const catCardPrice = span('pc-cat-price');
    const catCardState = span('pc-cat-state');
    const catCardBuy = div('pc-cat-buy', catCardPrice, catCardState);
    const catCard = div('pc-cat-card', catCardName, catCardRole, catCardStats, catCardLore, catCardBuy);
    const catGrid = div('pc-cat-grid');
    const legend = div('pc-legend',
      span('', span('pc-legend-sw fit'), 'fitted'),
      span('', span('pc-legend-sw out'), 'comes off if you go ahead'),
      span('pc-legend-lock', markup(LOCK_ICON), 'released after a wave'),
      div('pc-legend-keys',
        span('', h('b', '', '↑'), h('b', '', '↓'), 'in a slot'),
        span('', h('b', '', '←'), h('b', '', '→'), 'slot'),
        span('', h('b', '', '['), h('b', '', ']'), 'gun'),
        span('', h('b', '', 'Tab'), 'page'),
        span('', h('b', '', 'Esc'), 'back'),
      ),
    );
    const catMain = div('pc-cat-main', div('pc-cat-head', catStageBox, catCard), catGrid, legend);
    this.cat = {
      main: catMain,
      stageBox: catStageBox,
      gunName: new Label(catGunName),
      gunSub: new Label(catGunSub),
      chips: catChips,
      cardName: new Label(catCardName),
      cardRole: new Label(catCardRole),
      cardStats: catCardStats,
      cardLore: new Label(catCardLore),
      cardPrice: new Label(catCardPrice),
      cardState: new Label(catCardState),
      cardBuy: catCardBuy,
      grid: catGrid,
    };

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
      div('pc-card', name, role, gunMods, stats, lore, buy, this.sellBtn),
      catMain,
      this.confirm.el,
    );
    this.wallet = new Label(wallet);
    this.phase = new Label(phase);
    this.note = new Label(note);
    addEventListener('keydown', e => {
      if (this.hud.screens.name !== 'procurement' || e.repeat) return;
      if (this.confirm.open) return;
      if (e.code === 'Tab') {
        e.preventDefault();
        const dir = e.shiftKey ? -1 : 1;
        this.turn(PAGES[(PAGES.indexOf(this.page) + dir + PAGES.length) % PAGES.length]!);
        return;
      }
      if (this.page === 'mods' && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
        e.preventDefault();
        this.stepGun(e.code === 'BracketRight' ? 1 : -1);
        return;
      }
      // E opened it at the pod, so it shuts it too.
      if (e.code === 'KeyE') this.leave(true);
      if (e.code === 'KeyX' || e.code === 'Delete') this.sellFocused();
    });
    this.ctx.events.on('shop:refresh', () => {
      if (this.hud.screens.name !== 'procurement') return;
      this.confirm.close();
      this.refresh(this.nav?.index ?? 0);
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
    this.el.classList.toggle('pc-mode-mods', this.page === 'mods');
    this.studio(true);
    this.refresh(0);
    this.syncStageArea();
  }

  closed(): void {
    this.confirm.close();
    this.stage.focusSlot(null);
    this.studio(false);
  }

  /** The gun's studio or the contractor's, whichever the page wants, or neither. */
  private studio(on: boolean): void {
    // A resupply row shows the contractor, not a gun.
    const body = on && (isImplantPage(this.page) || (this.page === 'weapons' && this.focusAct?.kind === 'supply'));
    const gun = on && !body;
    // Down first, so the one going up is the one the renderer keeps.
    if (!gun) this.stage.active = false;
    if (!body) this.body.active = false;
    this.stage.active = gun;
    this.body.active = body;
  }

  /** Positions the 3D floating gun inside its current showcase area (Weapons right space vs Mods top-left box). */
  private syncStageArea(): void {
    if (this.page !== 'mods') {
      this.stage.setArea(WEAPONS_STAGE_AREA);
      return;
    }
    const vw = typeof innerWidth === 'number' && innerWidth > 0 ? innerWidth : 1440;
    const vh = typeof innerHeight === 'number' && innerHeight > 0 ? innerHeight : 900;
    const r = this.cat.stageBox.getBoundingClientRect();
    if (r.width > 40 && r.height > 40) {
      // Leave breathing room for the gun title at top and the build chips (1 or 2 rows) at bottom.
      const chipsH = this.cat.chips.getBoundingClientRect().height;
      const padTop = Math.max(r.height * 0.16, 60);
      const padBot = Math.max(r.height * 0.06, chipsH + 14);
      const innerH = Math.max(40, r.height - padTop - padBot);
      const cx = (r.left + r.width / 2) / vw;
      const cy = (r.top + padTop + innerH / 2) / vh;
      this.stage.setArea({ x: cx, y: cy, w: r.width / vw, h: innerH / vh, spanW: 0.92, spanH: 0.94 });
    } else {
      this.stage.setArea(MODS_STAGE_FALLBACK);
    }
  }

  update(dt: number): void {
    const vw = typeof innerWidth === 'number' ? innerWidth : 0;
    const vh = typeof innerHeight === 'number' ? innerHeight : 0;
    if (vw !== this.lastLayoutW || vh !== this.lastLayoutH) {
      this.lastLayoutW = vw;
      this.lastLayoutH = vh;
      this.syncStageArea();
    }
    this.stage.update(dt);
    this.body.update(dt);
    const waves = this.ctx.waves;
    const left = Math.max(0, Math.ceil(waves.nextWaveIn));
    const rest = this.ctx.coop?.world?.team.rest;
    if (!rest) {
      // The Sandbox before Wave Control starts anything: there is no wave to count down to.
      const idle = SHOP_FREE && (waves as { active?: boolean }).active !== true;
      this.phase.set(idle ? 'Waves on standby. Everything here is free of charge.' : `Break. Wave ${waves.wave + 1} in ${left} s, when you leave.`);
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

  private turn(p: Page, gun?: WeaponId): void {
    if (p === this.page && (!gun || gun === this.selectedGun)) return;
    this.confirm.close();
    this.page = p;
    if (gun) this.selectedGun = gun;
    this.el.classList.toggle('pc-mode-mods', p === 'mods');
    this.ctx.audio.play?.('ui_hover');
    if (p !== 'mods') this.stage.focusSlot(null);
    this.studio(true);
    this.refresh(0);
    this.syncStageArea();
  }

  /** `[` and `]` on the Mods page: step to the previous or next owned gun. */
  private stepGun(dir: -1 | 1): void {
    if (this.ownedGuns.length <= 1 || !this.selectedGun) return;
    const at = this.ownedGuns.indexOf(this.selectedGun);
    const next = this.ownedGuns[(at + dir + this.ownedGuns.length) % this.ownedGuns.length]!;
    this.selectedGun = next;
    this.ctx.audio.play?.('ui_hover');
    this.refreshMods();
  }

  /**
   * Rebuilds the active page. `keep` is the row to land on; with `follow`, the row that sells `follow` instead,
   * if it stays in the same group (or on Mods, always stays right on that mod tile because slot order is fixed).
   */
  private refresh(keep: number, follow?: ShopAct, wasIn?: Standing): void {
    const shop = this.shop;
    if (!shop) return;
    this.el.classList.toggle('pc-mode-mods', this.page === 'mods');
    for (const p of PAGES) this.tabs[p].classList.toggle('on', p === this.page);
    this.wallet.set(credits(shop.credits));
    this.modOffersCache = shop.modOffers();
    this.implantHead.style.display = isImplantPage(this.page) ? '' : 'none';
    // Reset any Mods-specific linear-grid overrides on Back button before rebuilding.
    this.close.vertical = undefined;
    this.close.adjust = undefined;

    if (this.page === 'mods') {
      this.refreshMods(follow);
      return;
    }
    if (this.page === 'weapons') {
      this.refreshWeapons(keep, follow);
      return;
    }
    this.refreshImplants(keep, follow, wasIn);
  }

  /** Weapons page: your owned guns first, Resupply in its own group, then unowned guns grouped by kind. */
  private refreshWeapons(keep: number, follow?: ShopAct): void {
    const shop = this.shop!;
    const groups = groupWeaponsPage(shop.supplyOffers(), shop.weaponOffers());
    this.offers = [];
    const items: NavItem[] = [];
    const kids: HTMLElement[] = [];
    for (const g of groups) {
      kids.push(span('pc-group', g.title));
      for (const o of g.offers) {
        this.offers.push(o);
        const item = this.row(o, g.kind === 'yours');
        item.el.classList.toggle('shut', g.kind !== 'yours' && standing(o.why) === 2);
        item.hover = true;
        items.push(item);
        kids.push(item.el);
      }
    }
    this.list.replaceChildren(...kids);
    items.push(this.close);
    let at = Math.min(keep, Math.max(0, this.offers.length - 1));
    if (follow) {
      const i = this.offers.findIndex(o => sameAct(o.act, follow));
      if (i >= 0) at = i;
    }
    this.nav?.set(items, at);
    if (this.offers[at]) this.select(this.offers[at]!);
  }

  /** Streaks, Hardware, or Chips page: 4-slot strip + active Maker Sets/Synergies + grouped offers. */
  private refreshImplants(keep: number, follow?: ShopAct, wasIn?: Standing): void {
    const shop = this.shop!;
    const raw = this.page === 'streaks' ? shop.streakOffers()
      : this.page === 'hardware' ? shop.hardwareOffers()
        : shop.chipOffers();
    this.offers = orderOffers(raw);
    this.slots();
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
    let at = Math.min(keep, Math.max(0, this.offers.length - 1));
    if (follow) {
      const i = this.offers.findIndex(o => sameAct(o.act, follow));
      if (i >= 0 && standing(this.offers[i]!.why) === wasIn) at = i;
    }
    this.nav?.set(items, at);
    if (this.offers[at]) this.select(this.offers[at]!);
  }

  /** Mods page (Path B slot catalogue): owned guns on the left, selected gun's slot columns on the right. */
  private refreshMods(follow?: ShopAct, focusLeftGun = false): void {
    const shop = this.shop!;
    const weaponOffers = shop.weaponOffers();
    // Guns with no mods at all in this contract stay off the rail.
    this.ownedGuns = railGuns(ownedGunsInOrder(weaponOffers), this.modOffersCache);
    const unownedCount = weaponOffers.filter(o => o.act.kind === 'weapon' && !o.owned).length;

    if (follow?.kind === 'mod') {
      const g = MODS[follow.id].weapon;
      if (this.ownedGuns.includes(g)) this.selectedGun = g;
    }
    if (!this.selectedGun || !this.ownedGuns.includes(this.selectedGun)) {
      const held = this.ctx.weapons.current;
      if (this.ownedGuns.includes(held) && gunModSummary(held, this.modOffersCache).total > 0) {
        this.selectedGun = held;
      } else {
        this.selectedGun = this.ownedGuns.find(g => gunModSummary(g, this.modOffersCache).total > 0) ?? this.ownedGuns[0] ?? null;
      }
    }

    const gun = this.selectedGun;
    this.slotCols = gun ? buildSlotColumns(gun, this.modOffersCache) : [];
    this.offers = [];
    this.gunRowEntries = [];
    this.tileEntries = [];

    const items: NavItem[] = [];
    const listKids: HTMLElement[] = [span('pc-gun-cap', 'Mods for')];
    const leftCount = this.ownedGuns.length + 1; // owned guns + Back button

    const moveInLeft = (from: number, dir: -1 | 1): boolean => {
      const next = (from + dir + leftCount) % leftCount;
      this.nav?.focus(next);
      this.nav?.items[next]?.el.scrollIntoView({ block: 'nearest' });
      return true;
    };
    const enterGrid = (): boolean => {
      const first = this.tileEntries[0];
      if (first) this.nav?.focus(first.navIndex);
      return true;
    };

    // Left column: owned guns only, with icons from src/ui/icons.ts and "N fitted · M to buy".
    for (let gIdx = 0; gIdx < this.ownedGuns.length; gIdx++) {
      const g = this.ownedGuns[gIdx]!;
      const sum = gunModSummary(g, this.modOffersCache);
      const subText = railCounts(sum);
      const el = div('pc-gun-row',
        span('pc-ico', markup(weaponIcon(g))),
        div('pc-gun-meta', span('pc-gun-name', INFO[g].name), span('pc-gun-sub', subText)),
      );
      el.classList.toggle('selected', g === gun);
      const navIndex = items.length;
      const item: NavItem = {
        el,
        hover: true,
        activate: () => {
          if (this.selectedGun !== g) {
            this.selectedGun = g;
            this.refreshMods();
          } else {
            enterGrid();
          }
        },
        focused: () => {
          if (this.selectedGun !== g) {
            this.selectedGun = g;
            this.refreshMods(undefined, true);
          } else {
            this.selectGunOverview(g);
          }
        },
        vertical: dir => moveInLeft(navIndex, dir),
        adjust: dir => (dir === 1 ? enterGrid() : true),
      };
      items.push(item);
      listKids.push(el);
      this.gunRowEntries.push({ gun: g, el, navIndex });
    }

    if (unownedCount > 0) {
      const other = div('pc-gun-other',
        span('pc-gun-tag', `+${unownedCount}`),
        span('pc-gun-other-k', 'Guns not owned'),
        span('pc-gun-other-s', 'on Weapons'),
      );
      other.addEventListener('click', () => this.turn('weapons'));
      listKids.push(other);
    }
    this.list.replaceChildren(...listKids);

    // Back button lives at the bottom of the left column (index = ownedGuns.length).
    const closeIdx = items.length;
    this.close.vertical = dir => moveInLeft(closeIdx, dir);
    this.close.adjust = dir => (dir === 1 ? enterGrid() : true);
    items.push(this.close);

    // Right column: one column per slot this gun uses, plus "Always on" for no-slot mods.
    const colEls: HTMLElement[] = [];
    if (this.slotCols.length === 0) {
      this.cat.grid.classList.remove('few', 'two-rows');
      this.cat.grid.style.removeProperty('--pc-cols');
      this.cat.grid.replaceChildren(div('pc-cat-empty', gun ? `No weapon mods for the ${INFO[gun].name}.` : 'No guns owned.'));
    } else {
      const colsPerRow = this.slotCols.length <= 7 ? this.slotCols.length : Math.ceil(this.slotCols.length / 2);
      this.cat.grid.style.setProperty('--pc-cols', String(colsPerRow));
      this.cat.grid.classList.toggle('few', this.slotCols.length <= 4);
      this.cat.grid.classList.toggle('two-rows', this.slotCols.length > 7);

      for (let cIdx = 0; cIdx < this.slotCols.length; cIdx++) {
        const col = this.slotCols[cIdx]!;
        const colTiles: HTMLElement[] = [];
        for (let rIdx = 0; rIdx < col.offers.length; rIdx++) {
          const o = col.offers[rIdx]!;
          const modId = o.act.id as ModId;
          const foot = div('pc-tile-foot');
          const tileEl = div('pc-tile', span('pc-tile-k', MODS[modId].name), foot);
          tileEl.dataset.mod = modId;
          this.paintTile(tileEl, foot, o, false);
          const navIndex = items.length;
          const entry: TileEntry = { col: cIdx, row: rIdx, offer: o, el: tileEl, foot, navIndex };
          this.tileEntries.push(entry);
          this.offers.push(o);

          const item: NavItem = {
            el: tileEl,
            hover: true,
            activate: () => this.choose(o),
            focused: () => this.selectModTile(o),
            vertical: dir => {
              const inCol = this.tileEntries.filter(t => t.col === cIdx);
              if (inCol.length <= 1) return true;
              const next = inCol[(rIdx + dir + inCol.length) % inCol.length]!;
              this.nav?.focus(next.navIndex);
              return true;
            },
            adjust: dir => {
              if (dir === -1 && cIdx === 0) {
                const gRow = this.gunRowEntries.find(e => e.gun === this.selectedGun) ?? this.gunRowEntries[0];
                if (gRow) this.nav?.focus(gRow.navIndex);
                return true;
              }
              const targetCol = cIdx + dir;
              if (targetCol < 0 || targetCol >= this.slotCols.length) return true;
              const inCol = this.tileEntries.filter(t => t.col === targetCol);
              const next = inCol[Math.min(rIdx, inCol.length - 1)];
              if (next) this.nav?.focus(next.navIndex);
              return true;
            },
          };
          items.push(item);
          colTiles.push(tileEl);
        }
        const colEl = div(col.slot === null ? 'pc-col free' : 'pc-col',
          div('pc-col-h', span('pc-col-t', col.title), span('pc-col-r', col.rule)),
          ...colTiles,
        );
        colEls.push(colEl);
      }
      this.cat.grid.replaceChildren(...colEls);
    }

    // Decide initial focus: follow bought/fitted mod, stay on gun row when browsing left rail, else first mod tile.
    let targetIdx = 0;
    if (follow?.kind === 'mod') {
      const hit = this.tileEntries.find(t => t.offer.act.kind === 'mod' && t.offer.act.id === follow.id);
      if (hit) targetIdx = hit.navIndex;
    } else if (focusLeftGun) {
      const gRow = this.gunRowEntries.find(e => e.gun === gun);
      targetIdx = gRow ? gRow.navIndex : 0;
    } else if (this.tileEntries.length > 0) {
      targetIdx = this.tileEntries[0]!.navIndex;
    } else {
      const gRow = this.gunRowEntries.find(e => e.gun === gun);
      targetIdx = gRow ? gRow.navIndex : 0;
    }

    this.nav?.set(items, targetIdx);
    this.syncStageArea();
    const landedTile = this.tileEntries.find(t => t.navIndex === targetIdx);
    if (landedTile) this.selectModTile(landedTile.offer);
    else if (gun) this.selectGunOverview(gun);
  }

  /** Renders one slot-catalogue tile's state badge (fitted, comes off, bought, affordable, short of credits, locked). */
  private paintTile(el: HTMLElement, foot: HTMLElement, o: ShopOffer, leaving: boolean): void {
    const poor = !o.owned && !o.locked && standing(o.why) === 1;
    el.classList.toggle('fitted', o.fitted);
    el.classList.toggle('bought', o.owned && !o.fitted);
    el.classList.toggle('locked', o.locked);
    el.classList.toggle('poor', poor);
    el.classList.toggle('leaving', leaving);

    if (leaving) {
      foot.replaceChildren(span('pc-tile-w', 'comes off'));
      return;
    }
    if (o.fitted) {
      foot.replaceChildren(span('pc-tile-v', 'Fitted'));
      return;
    }
    if (o.owned) {
      foot.replaceChildren(span('pc-tile-w', 'Bought: fitting is free'));
      return;
    }
    if (o.locked) {
      foot.replaceChildren(span('pc-tile-w', markup(LOCK_ICON), `After wave ${o.ware.wave} · ${credits(priceOf(o.ware))}`));
      return;
    }
    if (poor) {
      foot.replaceChildren(span('pc-tile-v', credits(priceOf(o.ware))), span('pc-tile-w', o.why ?? ''));
      return;
    }
    foot.replaceChildren(span('pc-tile-v', credits(priceOf(o.ware))));
  }

  /** Updates `.leaving` dashed outline across tiles whenever hover changes. */
  private markLeaving(replaces: readonly ModId[]): void {
    for (const t of this.tileEntries) {
      const leaving = t.offer.act.kind === 'mod' && replaces.includes(t.offer.act.id);
      this.paintTile(t.el, t.foot, t.offer, leaving);
    }
  }

  /** Renders the build chips under the floating gun on the Mods page. */
  private renderBuildChips(gun: WeaponId, current: ReadonlySet<ModId>, hoverMod: ModId | null, replaces: readonly ModId[], hoverFitted: boolean): void {
    const chips: HTMLElement[] = [];
    const preview = hoverMod ? previewMods(current, hoverMod) : current;

    if (hoverMod && !hoverFitted) {
      for (const r of replaces) chips.push(span('pc-chip out', MODS[r].name));
      chips.push(span('pc-chip new', `+ ${MODS[hoverMod].name}`));
    }
    for (const m of MOD_ORDER) {
      if (!current.has(m)) continue;
      if (!hoverFitted && replaces.includes(m)) continue;
      chips.push(span('pc-chip fit', MODS[m].name));
    }
    for (const col of this.slotCols) {
      if (col.slot === null) continue;
      const occupied = [...preview].some(m => MODS[m]?.weapon === gun && MODS[m]?.slot === col.slot);
      // A slot another mod shuts (the SD barrel's muzzle) has nothing on it, not the stock part.
      const shut = occupied ? undefined : [...preview].find(m => MODS[m]?.weapon === gun && MODS[m]?.excludes?.includes(col.slot!));
      if (shut) chips.push(span('pc-chip', `${col.title}: none (${MODS[shut].name})`));
      else if (!occupied) chips.push(span('pc-chip', `${col.title}: stock`));
    }
    this.cat.chips.replaceChildren(...chips);
    this.syncStageArea();
  }

  /** Gun row focused in left column on Mods page: shows whole fitted build, gentle drift, no swap. */
  private selectGunOverview(gun: WeaponId): void {
    this.focusAct = { kind: 'weapon', id: gun };
    this.focused = null;
    this.sellArmed = null;
    this.markLeaving([]);
    this.studio(true);
    const current = fittedForGun(gun, this.ctx.weapons.fitted ?? new Set());
    this.stage.focusSlot(null);
    this.stage.show(gun, current);
    const built = moddedDef(gun, current);
    const sum = gunModSummary(gun, this.modOffersCache);

    this.cat.gunName.set(INFO[gun].name);
    this.cat.gunSub.set(`${weaponKind(gun)} · key ${DEFS[gun].slot} · fitted build now`);
    this.renderBuildChips(gun, current, null, [], false);

    this.cat.cardName.set(INFO[gun].name);
    this.cat.cardRole.set(sum.total > 0
      ? `${sum.fitted} of ${sum.total} mods fitted${sum.toBuy > 0 ? `, ${sum.toBuy} to buy` : ''}${sum.locked > 0 ? `, ${sum.locked} later` : ''}. Press → or hover any slot to preview.`
      : `Key ${DEFS[gun].slot}. ${INFO[gun].role}`);
    this.renderBars(this.cat.cardStats, DEFS[gun], built);
    this.cat.cardLore.set(INFO[gun].note);
    this.cat.cardPrice.set(sum.fitted > 0 ? `${sum.fitted} fitted` : 'Stock');
    this.cat.cardState.set(sum.total > 0 ? 'Enter / →: Browse slots' : '');
    this.cat.cardBuy.classList.toggle('ready', sum.total > 0);
    this.cat.cardBuy.classList.toggle('poor', false);
    this.cat.cardBuy.classList.toggle('locked', false);
    this.cat.cardBuy.classList.toggle('fitted', sum.fitted > 0);
    this.cat.cardBuy.classList.toggle('bought', sum.fitted === 0);
  }

  /** Mod tile focused on Mods page: live stacked preview on gun, slot angle ease, chips, build-vs-after-Enter bars. */
  private selectModTile(o: ShopOffer): void {
    if (o.act.kind !== 'mod') return;
    const mod = o.act.id;
    const def = MODS[mod];
    const gun = def.weapon;
    this.focusAct = o.act;
    this.focused = o;
    this.sellArmed = null;
    this.studio(true);

    const current = fittedForGun(gun, this.ctx.weapons.fitted ?? new Set());
    const replaces = replacedMods(current, mod);
    const replacing = names(replaces);
    const preview = previewMods(current, mod);
    this.markLeaving(replaces);
    this.stage.show(gun, preview);
    this.stage.focusSlot(def.slot ?? 'free');

    this.cat.gunName.set(INFO[gun].name);
    this.cat.gunSub.set(`${weaponKind(gun)} · key ${DEFS[gun].slot} · ${o.fitted ? 'fitted now' : 'as it will be after Enter'}`);
    this.renderBuildChips(gun, current, mod, replaces, o.fitted);

    // Card header & slot rule
    const col = this.slotCols.find(c => c.slot === (def.slot ?? null));
    const slotLabel = col ? col.title : slotTitle(def.slot);
    let roleText = def.slot ? `${slotLabel} · one per gun.` : 'Always on · stacks with every other mod.';
    if (replaces.length) {
      roleText += replaces.length > 1
        ? ` Replaces ${replacing}, which stay bought: fitting them back is free.`
        : ` Replaces ${replacing}, which stays bought: fitting it back is free.`;
      const clash = clashNote(mod, replaces);
      if (clash) roleText += ` ${clash}`;
    } else if (o.fitted) {
      roleText += ' Fitted now. Taking it off keeps it bought: fitting it back is free.';
    } else if (o.owned) {
      roleText += ' Bought: fitting is free.';
    }
    this.cat.cardName.set(def.name);
    this.cat.cardRole.set(roleText);

    // Build now vs build after Enter
    const beforeDef = moddedDef(gun, current);
    const afterSet = o.fitted ? new Set([...current].filter(m => m !== mod)) : preview;
    const afterDef = moddedDef(gun, afterSet);
    const cmp = compareBuildStats(beforeDef, afterDef);
    this.renderBars(this.cat.cardStats, beforeDef, afterDef, cmp.anyChanged ? undefined : describeModEffect(mod, beforeDef, afterDef, o.ware.lore));
    this.cat.cardLore.set(o.ware.lore);

    // Price & action line
    const priceText = o.fitted ? 'Fitted' : o.owned ? 'Bought' : credits(priceOf(o.ware));
    let actionText: string;
    if (o.why !== null) {
      actionText = o.why;
    } else if (o.fitted) {
      actionText = 'Enter: Take off';
    } else if (o.owned) {
      actionText = replaces.length ? `Enter: Fit, replacing ${replacing}` : 'Enter: Fit';
    } else {
      actionText = replaces.length ? `Enter: Buy and fit, replacing ${replacing}` : 'Enter: Buy and fit';
    }
    this.cat.cardPrice.set(priceText);
    this.cat.cardState.set(actionText);
    this.cat.cardBuy.classList.toggle('locked', o.locked);
    this.cat.cardBuy.classList.toggle('ready', o.why === null);
    this.cat.cardBuy.classList.toggle('poor', !o.owned && !o.locked && standing(o.why) === 1);
    this.cat.cardBuy.classList.toggle('fitted', o.fitted);
    this.cat.cardBuy.classList.toggle('bought', o.owned && !o.fitted);
  }

  /** Active family's 4-slot strip + active Maker Set Bonuses & Cross-Item Synergies strip. */
  private slots(): void {
    const shop = this.shop!;
    const l = shop.loadout;
    const rack = shop.chips;
    const { cleared, wavesUnlocked } = shop.view();

    if (this.page === 'chips') {
      this.slotStrip.replaceChildren(...Array.from({ length: CHIP_SLOTS }, (_, i) => {
        const id = rack.fitted[i];
        const open = i < rack.slots;
        const w = CHIP_SLOT_WARES[i]!;
        const wave = lockWave(ACTIVE.def.id, w.wave);
        const text = open ? (id ? CHIPS[id].name : 'Empty') : !wavesUnlocked && wave > cleared ? `Wave ${wave}` : credits(priceOf(w));
        const box = div('pc-slot', span('pc-slot-n', `Brain chip ${i + 1}`), span('pc-slot-v', text));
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
        const text = open ? (id ? implantName(id) : 'Empty') : !wavesUnlocked && wave > cleared ? `Wave ${wave}` : credits(priceOf(w));
        const box = div('pc-slot', span('pc-slot-n', `${prefix} ${i + 1}`), span('pc-slot-v', text));
        box.classList.toggle('open', open);
        box.classList.toggle('worn', !!id);
        if (id) box.style.setProperty('--imp', implantColor(id));
        return box;
      }));
    }

    // Active Maker Set Bonuses & Synergies across all fitted implants and brain chips.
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

  /** Renders a Maker Set card block for an item's maker (if it belongs to one). */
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
        : o.owned ? (chip ? 'Fit' : 'Open') : credits(priceOf(o.ware));
    const makerTag = chip && CHIPS[chip].maker ? MAKER_SHORT[CHIPS[chip].maker!] : (chip ? 'Brain chip' : 'Slot');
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
    c.mods.style.display = 'none';
    const line = (k: string, v: string) => div('pc-line', span('pc-stat-k', k), span('pc-line-v', v));
    const key = this.ctx.input.labelFor('sonar');
    if (chip) {
      const d = CHIPS[chip];
      const charges = d.charges ?? 1;
      c.name.set(d.name);
      c.role.set(`Brain chip, key ${key}. Tap to fire active chip, hold to switch.${d.maker ? ` Made by ${MAKERS[d.maker].name}.` : ''}`);
      const rows: HTMLElement[] = [line('Does', d.does)];
      const timing = chip === 'thermal' || chip === 'headlamp'
        ? 'Toggle on / off (no cooldown)'
        : chip === 'focus'
          ? `${d.duration} s meter · 18 s refill`
          : charges > 1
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
    c.price.set(o.owned ? (issued(o.ware) ? 'Issued' : chip ? 'Bought' : 'Open') : credits(priceOf(o.ware)));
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
        : o.owned ? (imp ? (isUp ? 'Done' : 'Fit') : 'Open') : credits(priceOf(o.ware));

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
    const el = div('pc-row', ico, span('pc-k', SUPPLY_WARES[id].name), span('pc-v', o.why === 'Full' ? 'Full' : credits(priceOf(o.ware))));
    el.classList.toggle('owned', o.why === 'Full');
    el.classList.toggle('poor', standing(o.why) === 1);
    return { el, activate: () => this.choose(o), focused: () => this.select(o) };
  }

  /** A resupply in focus: the contractor, what it does, and where he stands now. */
  private selectSupply(id: SupplyId, o: ShopOffer): void {
    this.body.show(this.shop!.loadout.fitted, null);
    const p = this.ctx.player;
    const c = this.card;
    c.mods.style.display = 'none';
    const line = (k: string, v: string) => div('pc-line', span('pc-stat-k', k), span('pc-line-v', v));
    const short = [...this.ctx.weapons.owned].filter(g => { const a = this.ctx.weapons.ammo(g); return a.reserve < a.maxReserve; }).length;
    const now = id === 'heal' ? `${Math.ceil(p.health)} of ${p.maxHealth} health` : id === 'armor' ? `${Math.ceil(p.armor)} armour`
      : short === 0 ? 'Every reserve full' : `${short} gun${short === 1 ? '' : 's'} short of a full reserve`;
    c.name.set(SUPPLY_WARES[id].name);
    c.role.set('Resupply. Bought as often as it is needed, between waves.');
    c.stats.replaceChildren(line('Does', SUPPLY_WARES[id].does), line('Now', now));
    c.lore.set(o.ware.lore);
    c.price.set(credits(priceOf(o.ware)));
    c.state.set(o.why ?? 'Enter: Buy');
    c.buy.classList.toggle('locked', false);
    c.buy.classList.toggle('ready', o.why === null);
    c.buy.classList.toggle('poor', standing(o.why) === 1);
  }

  private row(o: ShopOffer, yours = false): NavItem {
    if (o.act.kind === 'supply') return this.supplyRow(o.act.id, o);
    if (o.act.kind === 'chip' || o.act.kind === 'chipSlot') return this.chipRow(o);
    if (o.act.kind !== 'weapon' && o.act.kind !== 'mod') return this.implantRow(o);
    const gun = o.act.kind === 'weapon' ? o.act.id : MODS[o.act.id].weapon;
    const label = o.act.kind === 'weapon' ? INFO[o.act.id].name : MODS[o.act.id].name;
    let right: string;
    let stockGun = false;
    if (yours && o.act.kind === 'weapon') {
      const sum = gunModSummary(gun, this.modOffersCache);
      if (sum.fitted > 0) {
        right = `${sum.fitted} fitted`;
      } else {
        stockGun = true;
        right = issued(o.ware) ? 'Issued' : 'Stock';
      }
    } else {
      right = o.fitted ? 'Fitted' : o.owned ? (o.act.kind === 'mod' ? 'Fit' : issued(o.ware) ? 'Issued' : 'Owned')
        : o.locked ? `Wave ${o.ware.wave}` : credits(priceOf(o.ware));
    }
    const el = div('pc-row',
      span('pc-ico', markup(weaponIcon(gun))),
      span('pc-k', label),
      span('pc-v', !yours && o.locked ? markup(LOCK_ICON) : null, right),
    );
    el.classList.toggle('yours', yours);
    el.classList.toggle('stock-gun', stockGun);
    el.classList.toggle('locked', !yours && o.locked);
    el.classList.toggle('owned', !yours && o.owned && !o.fitted);
    el.classList.toggle('fitted', o.fitted);
    el.classList.toggle('poor', !yours && standing(o.why) === 1);
    return {
      el,
      activate: () => {
        // Enter on an owned gun on the Weapons page jumps straight to its Mods catalogue.
        if (yours && o.act.kind === 'weapon' && gunModSummary(o.act.id, this.modOffersCache).total > 0) {
          this.turn('mods', o.act.id);
          return;
        }
        this.choose(o);
      },
      focused: () => this.select(o),
    };
  }

  /** An implant, slot, or Mk upgrade in focus: fitted on him in the studio, and its detail card. */
  private selectImplant(o: ShopOffer): void {
    const act = o.act;
    const imp = act.kind === 'implant' || act.kind === 'upgrade' ? act.id : null;
    const nextTier = (imp ? Math.min(3, this.shop!.loadout.tierOf(imp) + 1) : 2) as 2 | 3;
    this.body.show(this.shop!.loadout.fitted, imp);
    const c = this.card;
    c.mods.style.display = 'none';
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
    c.price.set(o.owned ? (issued(o.ware) ? 'Issued' : imp ? 'Bought' : 'Open') : credits(priceOf(o.ware)));
    c.state.set(o.why ?? `Enter: ${verb}`);
    c.buy.classList.toggle('locked', o.locked);
    c.buy.classList.toggle('ready', o.why === null);
    c.buy.classList.toggle('poor', standing(o.why) === 1);
  }

  /** The row in focus on the Weapons or Implant pages: its model in the studio, and its card. */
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
    if (o.act.kind === 'implant' || o.act.kind === 'slot' || o.act.kind === 'upgrade') {
      this.selectImplant(o);
      return;
    }
    if (o.act.kind === 'chip' || o.act.kind === 'chipSlot') {
      this.selectChip(o);
      return;
    }
    const id = o.act.id as WeaponId;
    const fitted = o.owned ? fittedForGun(id, this.ctx.weapons.fitted ?? new Set()) : new Set<ModId>();
    const built = moddedDef(id, fitted);
    const sum = gunModSummary(id, this.modOffersCache);

    this.stage.focusSlot(null);
    this.stage.show(id, fitted);

    const c = this.card;
    c.name.set(INFO[id].name);
    if (o.owned && fitted.size > 0) {
      c.role.set(`Key ${DEFS[id].slot} · ${weaponKind(id)} · ${sum.fitted} of ${sum.total} mods fitted. Numbers include your mods.`);
    } else {
      c.role.set(`Key ${DEFS[id].slot}. ${INFO[id].role}`);
    }

    // Mod-slot breakdown on unowned guns; fitted mod chips on owned guns.
    c.mods.style.display = '';
    if (o.owned) {
      if (fitted.size > 0) {
        const fittedNames = MOD_ORDER.filter(m => fitted.has(m)).map(m => span('pc-mtag fit', MODS[m].name));
        c.mods.replaceChildren(
          span('pc-gun-mods-h', `Fitted: ${sum.fitted} of ${sum.total}.${sum.toBuy + sum.locked > 0 ? ` ${sum.toBuy + sum.locked} more on the Mods page.` : ''}`),
          div('pc-gun-mods-tags', ...fittedNames),
        );
      } else if (sum.total > 0) {
        c.mods.replaceChildren(
          span('pc-gun-mods-h', `Stock · ${sum.total} mods across ${sum.slots.length} slot${sum.slots.length === 1 ? '' : 's'} (${sum.toBuy} ready to buy on the Mods page)`),
          div('pc-gun-mods-tags', ...sum.slots.map(s => span('pc-mtag', `${s.title} (${s.count})`))),
        );
      } else {
        c.mods.replaceChildren(span('pc-gun-mods-h', 'No weapon mods'));
      }
    } else if (sum.total > 0) {
      const fromText = sum.minPrice !== null ? ` · from ${credits(SHOP_FREE ? 0 : sum.minPrice)}` : '';
      c.mods.replaceChildren(
        span('pc-gun-mods-h', `${sum.total} mod${sum.total === 1 ? '' : 's'} across ${sum.slots.length} slot${sum.slots.length === 1 ? '' : 's'}${fromText} · buy gun to fit mods`),
        div('pc-gun-mods-tags', ...sum.slots.map(s => span('pc-mtag', `${s.title} (${s.count})`))),
      );
    } else {
      c.mods.replaceChildren(span('pc-gun-mods-h', 'No weapon mods'));
    }

    c.lore.set(o.ware.lore);
    this.renderBars(c.stats, DEFS[id], built);

    c.price.set(o.owned ? (issued(o.ware) ? 'Issued' : 'Owned') : credits(priceOf(o.ware)));
    const canConfigure = o.owned && sum.total > 0;
    c.state.set(canConfigure ? 'Enter: Configure mods' : (o.why ?? 'Enter: Buy'));
    c.buy.classList.toggle('locked', o.locked);
    c.buy.classList.toggle('ready', o.why === null || canConfigure);
    c.buy.classList.toggle('poor', !o.owned && standing(o.why) === 1);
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

  /**
   * Renders stat comparison bars from `before` (current build) to `after` (build after Enter).
   * Gains are green (`.pc-gain`), losses are red (`.pc-loss`). If `plainLine` is given (when no bar moves),
   * renders the plain-English effect line alongside the build stats.
   */
  private renderBars(container: HTMLElement, before: WeaponDef, after: WeaponDef, plainLine?: string): void {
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

  /**
   * Enter or a click on a row/tile. Anything that costs credits asks first (confirm.ts); fitting or taking off what is bought
   * already is free and happens at once, and a row that cannot be had says why at once.
   */
  private choose(o: ShopOffer): void {
    if (o.why !== null || o.owned || priceOf(o.ware) <= 0) {
      this.buy(o);
      return;
    }
    const act = o.act;
    const what = act.kind === 'weapon' ? `the ${INFO[act.id].name}` : act.kind === 'mod' ? `${MODS[act.id].name} for the ${INFO[MODS[act.id].weapon].name}`
      : offerName(o);
    let note: string | undefined;
    if (act.kind === 'mod') {
      const current = fittedForGun(MODS[act.id].weapon, this.ctx.weapons.fitted ?? new Set());
      const rep = replacedMods(current, act.id);
      if (rep.length) note = `Replaces ${names(rep)} (${rep.length > 1 ? 'they stay' : 'stays'} bought; fitting back is free).${clashNote(act.id, rep) ? ` ${clashNote(act.id, rep)}` : ''}`;
    }
    this.ctx.audio.play?.('ui_click');
    this.confirm.ask({ what, price: `${credits(priceOf(o.ware))} credits`, note, yes: () => this.buy(o) });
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

  private leave(fromGesture = false): void {
    if (!this.hud.resume(fromGesture)) {
      this.note.set('The browser wants a key or a click: press Enter on Back to the fight.');
    }
  }
}

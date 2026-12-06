/**
 * Main menu, over the live flythrough. A tree, one level on screen at a time:
 *
 *   Play > Campaign > the missions, in order
 *        > Training, the tutorial (docs/design/tutorial.md). A first launch's Play goes straight there; an invite link never does
 *        > Survival > a map > what plays on it
 *        > Multiplayer, the co-op lobby (coop.ts)
 *   Arbitration (PVP), the server browser: join a server or host a quick match (pvpScreens.ts)
 *   Frame, the Distraint Frame's loadout (frameLoadout.ts)
 *   Guide, Settings
 *
 * Esc, Backspace or Back goes up a level. A mission or mode shows the Council's notice for it while it has focus, and choosing
 * it plays it. One still shut can be read and not played.
 *
 * The Crucible's notice carries its rules on any survival map that plays it (only while Crucible mode is highlighted): a button
 * under it opens them, from any page, because they live in storage and Play takes them to the run's page. Never from pause: a run
 * keeps the rules it started with. Office also carries a Day/Night lighting toggle under its notice.
 */
import { storedRulesCustom } from '../../contracts/crucible';
import { activeOfficeTime, officeTimeNeedsReload, toggleOfficeTime } from '../../contracts/officeTime';
import { CONTRACTS, COUNCIL_OFFICE, NOTICE_FOOTER, NOTICE_TITLE, type ContractDef } from '../../contracts/data';
import { readHighScore } from '../../contracts/scores';
import { ACTIVE, contractSearch, playsOn } from '../../contracts/select';
import { isShut, missionModsUnlocked, missionWins } from '../../contracts/unlocks';
import { isFirstLaunch, markPlayed } from '../../contracts/firstLaunch';
import { INVITE } from './coop';
import { hasStarter, saveStarter, selectedStarter, starterModsAvailable, startersFor, type StarterGun } from '../../contracts/starter';
import { starterCards, starterModConfig, updateStarterCard } from './starter';
import { WEAPONS } from '../../weapons/data';
import type { Ctx } from '../../core/contracts';
import type { MapId } from '../../world/map/maps';
import { div, h, span } from '../dom';
import type { Hud } from '../Hud';
import type { Nav, NavItem } from './nav';
import { menuButton, wordmark } from './parts';
import type { Screen } from './Screens';

/** The campaign's missions, in the order they are played. */
export const CAMPAIGN: readonly ContractDef[] = CONTRACTS.filter(c => c.mission && !c.training && !c.hidden);

/** Retraining, the tutorial. */
export const TRAINING: ContractDef = CONTRACTS.find(c => c.training)!;

/** Survival's maps, in menu order. "Outpost" is the fort, Outpost Defense's map: the owner's name for it. */
export const SURVIVAL_MAPS: readonly { name: string; map: MapId }[] = [
  { name: 'Crucible', map: 'crucible' },
  { name: 'Kill House', map: 'killhouse' },
  { name: 'Rooftop', map: 'rooftop' },
  { name: 'Badlands', map: 'badlands' },
  { name: 'Endless War', map: 'endless_war' },
  { name: 'Dogfight', map: 'dogfight' },
  { name: 'Outpost', map: 'fort' },
  { name: 'Office', map: 'office' },
  { name: 'The Sandbox', map: 'proving_ground' },
];

/** The survival modes that play on a map: every contract there, or also there (`alsoOn`), that is not a mission. */
export const modesOn = (map: MapId): ContractDef[] => CONTRACTS.filter(c => !c.mission && playsOn(c, map));

/** A mode's name under a map: "The Crucible" is also a map, so its mode reads "Crucible mode" and never looks like a map. */
export const modeName = (c: ContractDef): string => `${c.id === 'crucible' ? 'Crucible' : c.name} mode`;

/** Which notice-footer action buttons should be shown for the current menu level and highlighted contract. */
export function briefButtonsFor(levelMap: MapId | undefined, shownContractId: string | null): { rules: boolean; officeTime: boolean } {
  return {
    rules: levelMap !== undefined && shownContractId === 'crucible',
    officeTime: levelMap === 'office',
  };
}

/** A contract on one of its maps: what a leaf of the tree plays. */
interface Mode { contract: ContractDef; map: MapId }
const mode = (contract: ContractDef, map: MapId = contract.map): Mode => ({ contract, map });
const sameContractMap = (m: Mode): boolean => m.contract === ACTIVE.def && m.map === ACTIVE.map;
const here = (m: Mode): boolean => sameContractMap(m) && !officeTimeNeedsReload(m.map);

const isCrucible = (contract: ContractDef | null): boolean => contract?.id === 'crucible';

interface Level {
  crumb: string;
  items: NavItem[];
  header?: HTMLElement;
  up: Level | null;
  /** The item focused when the player went down from here, to land on again coming back up. */
  at: number;
  /** Set on a survival map's mode-picker level (`Play / Survival / <Map>`). */
  map?: MapId;
  /** Index of the Crucible mode row inside `items`, if this map offers Crucible mode. */
  crucibleAt?: number;
  /** Lookup from contract id to its row inside `items`, so Left from a brief button returns to the highlighted mode. */
  modeItems?: Map<string, NavItem>;
}

export class MainMenu implements Screen {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private crumb: HTMLElement;
  private brief: HTMLElement;
  private notice: HTMLElement;
  private briefActions: HTMLElement;
  private rules: NavItem;
  private officeTime: NavItem;
  private officeTimeVal: HTMLElement;
  private root: Level;
  private level: Level;
  private shown: Mode | null = null;
  /** Every mission, mode and map button, to grey the ones with nothing open each time the menu opens. */
  private playable: { item: NavItem; contracts: ContractDef[] }[] = [];
  private nav: Nav | null = null;
  /** Back from the rules screen, so focus lands on the exact map menu that opened it. */
  private fromRules = false;
  private rulesReturn: { level: Level; mode: Mode } | null = null;
  private fromCoop = false;
  private playLevel!: Level;

  constructor(private readonly ctx: Ctx, private readonly hud: Hud) {
    const crucibleDef = CONTRACTS.find(isCrucible)!;
    this.rules = menuButton('Crucible rules', () => {
      this.rulesReturn = { level: this.level, mode: this.shown ?? mode(crucibleDef, this.level.map ?? crucibleDef.map) };
      this.fromRules = true;
      this.hud.screens.show('rules');
    });
    this.rules.el.classList.add('mi-small');
    this.rules.focused = () => this.show(mode(crucibleDef, this.level.map ?? crucibleDef.map));

    this.officeTimeVal = span('mm-val', '');
    const officeTimeEl = h('button', 'mi mi-small', span('mi-t', 'Time: ', this.officeTimeVal));
    officeTimeEl.type = 'button';
    officeTimeEl.tabIndex = -1;
    this.officeTime = {
      el: officeTimeEl,
      activate: () => {
        toggleOfficeTime();
        this.refreshOfficeTimeLabel();
        if (this.shown) this.paint(this.shown);
      },
    };
    this.refreshOfficeTimeLabel();

    this.root = this.makeLevel('', null, [
      [menuButton('Play', () => (!INVITE && isFirstLaunch() ? this.play(mode(TRAINING)) : this.enter(play))), null],
      // ARBITRATION (PVP): the server browser (pvpScreens.ts). Joining or hosting from it is a page load onto the match's map.
      [menuButton('Arbitration (PVP)', () => this.hud.screens.show('pvp')), null],
      [menuButton('Frame', () => this.hud.screens.show('frame')), null],
      [menuButton('Guide', () => this.hud.screens.show('guide')), null],
      [menuButton('Settings', () => this.hud.screens.show('settings')), null],
    ]);
    const play: Level = this.makeLevel('Play', this.root, []);
    this.playLevel = play;
    const campaign = this.makeLevel('Play / Campaign', play, CAMPAIGN.map((c, i) => [this.leaf(`${i + 1} ${c.name}`, mode(c)), mode(c)]));
    const survival = this.makeLevel('Play / Survival', play, []);
    const mapLevels: Level[] = [];
    for (const { name, map } of SURVIVAL_MAPS) {
      const modes = modesOn(map);
      const rows: [NavItem, Mode][] = modes.map(c => [this.leaf(modeName(c), mode(c, map)), mode(c, map)]);
      const level = this.makeLevel(`Play / Survival / ${name}`, survival, rows);
      level.map = map;
      const crucibleAt = modes.findIndex(isCrucible);
      if (crucibleAt >= 0) level.crucibleAt = crucibleAt;
      level.modeItems = new Map(rows.map(([row, m]) => [m.contract.id, row]));
      mapLevels.push(level);
      const item = menuButton(name, () => this.enter(level));
      this.playable.push({ item, contracts: modes });
      this.addItem(survival, item, modes[0] ? mode(modes[0], map) : null);
    }
    const multiplayer = menuButton('Multiplayer', () => this.hud.screens.show('coop'));
    for (const item of [menuButton('Campaign', () => this.enter(campaign)), menuButton('Survival', () => this.enter(survival)), multiplayer]) {
      this.addItem(play, item, null);
    }
    this.addItem(play, this.leaf('Training', mode(TRAINING)), mode(TRAINING));
    // Anything played at all is a returning player from then on (contracts/firstLaunch.ts).
    let played = false;
    ctx.events.on('game:state', e => {
      if (e.to !== 'playing' || played) return;
      played = true;
      markPlayed();
    });
    for (const level of [play, campaign, survival, ...mapLevels]) this.addItem(level, this.backButton(level), undefined);
    this.level = this.root;

    this.list = div('mm-list');
    this.crumb = div('mm-crumb');
    this.notice = div('nt');
    this.briefActions = div('mm-brief-actions', this.rules.el, this.officeTime.el);
    this.brief = div('mm-brief', this.notice, this.briefActions);
    this.el = div('scr scr-menu', this.crumb, this.list, this.brief, span('mm-sub', 'OVERDRIVE'), wordmark());
  }

  private refreshOfficeTimeLabel(): void {
    const day = activeOfficeTime() === 'day';
    this.officeTimeVal.textContent = day ? 'Day' : 'Night';
    this.officeTime.el.classList.toggle('is-day', day);
  }

  private makeLevel(crumb: string, up: Level | null, items: [NavItem, Mode | null][]): Level {
    const level: Level = { crumb, up, items: [], at: 0 };
    for (const [item, shows] of items) this.addItem(level, item, shows);
    return level;
  }

  /** Focus by keyboard or the mouse passing over shows the item's notice, or none. Undefined, as on Back, leaves the notice as it is. */
  private addItem(level: Level, item: NavItem, shows: Mode | null | undefined): void {
    if (shows !== undefined) {
      item.focused = () => this.show(shows);
      // pointermove, as Nav takes focus on it: a list redrawn under a resting mouse must not change the notice.
      item.el.addEventListener('pointermove', () => {
        if (this.level === level) this.show(shows);
      });
    }
    level.items.push(item);
  }

  private leaf(label: string, m: Mode): NavItem {
    const item = menuButton(label, () => this.play(m));
    this.playable.push({ item, contracts: [m.contract] });
    return item;
  }

  private backButton(level: Level): NavItem {
    const item = menuButton('Back', () => this.up(level));
    item.el.classList.add('mi-small');
    return item;
  }

  private up(level: Level): void {
    if (!level.up) return;
    this.level = level.up;
    this.paintLevel(level.up.at);
  }

  private enter(level: Level): void {
    this.level.at = this.nav?.index ?? 0;
    this.level = level;
    this.paintLevel(0);
  }

  /** Updates the visibility and keyboard order of the notice-footer buttons for the active level and highlighted mode. */
  private syncBrief(m: Mode | null): void {
    const level = this.level;
    const { rules, officeTime } = briefButtonsFor(level.map, m?.contract.id ?? null);
    this.rules.el.style.display = rules ? '' : 'none';
    this.officeTime.el.style.display = officeTime ? '' : 'none';
    this.briefActions.style.display = rules || officeTime ? '' : 'none';

    const nav = this.nav;
    if (!nav) return;

    const items = [...level.items];
    if (rules) {
      const at = level.crucibleAt !== undefined ? level.crucibleAt + 1 : Math.max(0, items.length - 1);
      items.splice(at, 0, this.rules);
    }
    if (officeTime) {
      items.splice(Math.max(0, items.length - 1), 0, this.officeTime);
    }

    const same = items.length === nav.items.length && items.every((item, i) => item === nav.items[i]);
    if (!same) {
      const cur = nav.items[nav.index];
      const keep = cur ? items.indexOf(cur) : -1;
      nav.set(items, keep >= 0 ? keep : 0);
    }

    const briefBtns = [rules ? this.rules : null, officeTime ? this.officeTime : null].filter((b): b is NavItem => b !== null);
    if (briefBtns.length > 0) {
      nav.right = () => {
        const cur = nav.items[nav.index];
        const bi = cur ? briefBtns.indexOf(cur) : -1;
        const target = bi >= 0 ? briefBtns[bi + 1] : briefBtns[0];
        if (!target) return;
        const ti = nav.items.indexOf(target);
        if (ti >= 0) nav.focus(ti);
      };
      nav.left = () => {
        const cur = nav.items[nav.index];
        const bi = cur ? briefBtns.indexOf(cur) : -1;
        if (bi < 0) return;
        const target = bi > 0
          ? briefBtns[bi - 1]
          : (this.shown ? level.modeItems?.get(this.shown.contract.id) : undefined) ?? level.items[0];
        if (!target) return;
        const ti = nav.items.indexOf(target);
        if (ti >= 0) nav.focus(ti);
      };
    } else {
      nav.left = nav.right = null;
    }
  }

  /** The level's buttons, its crumb, and the notice of whatever has focus. Back is Esc everywhere but the root. */
  private paintLevel(index: number): void {
    const level = this.level;
    this.shown = null;
    this.list.replaceChildren(...(level.header ? [level.header] : []), ...level.items.map(i => i.el));
    this.el.classList.toggle('mm-sublevel', level !== this.root);
    this.el.classList.toggle('mm-dense', level !== this.root && (level.items.length >= 6 || Boolean(level.header)));
    this.crumb.textContent = level.crumb;
    this.crumb.style.display = level.crumb ? '' : 'none';
    const nav = this.nav;
    if (!nav) return;
    nav.set([...level.items], index);
    nav.back = level.up ? () => this.up(level) : null;
    const focused = nav.items[nav.index];
    if (focused?.focused) focused.focused();
    else this.syncBrief(this.shown);
  }

  /** The record of the mode on screen. The one in play may be ahead of what storage holds. */
  private highScore(m: Mode): number {
    const live = this.ctx.progression.highScore;
    return sameContractMap(m) && typeof live === 'number' ? live : readHighScore(m.contract, m.map);
  }

  private show(m: Mode | null): void {
    this.shown = m;
    this.brief.style.display = m ? '' : 'none';
    if (m) this.paint(m);
    this.syncBrief(m);
  }

  private paint(m: Mode): void {
    const { contract } = m;
    const briefing = contract.alsoOn?.[m.map] ?? contract.briefing;
    const high = this.highScore(m);
    this.notice.replaceChildren(
      span('nt-office', COUNCIL_OFFICE),
      div('nt-head', span('nt-title', NOTICE_TITLE), span('nt-ref', briefing.ref)),
      div('nt-subject', briefing.subject),
      ...briefing.body.map(text => h('p', 'nt-p', text)),
      div('nt-terms', ...briefing.terms.flatMap(([key, value]) => [span('nt-k', key), span('nt-v', value)])),
      div('nt-foot', NOTICE_FOOTER),
    );
    if (high > 0) this.notice.append(div('nt-high', span('nt-high-k', 'High score'), span('nt-high-v', high.toLocaleString('en-US'))));
    if (isCrucible(contract) && storedRulesCustom()) this.notice.append(div('nt-rules', 'Custom rules are on. Runs on them are unranked and set no record.'));
    if (isShut(contract)) this.notice.append(div('nt-lock', 'Locked. Finish the Campaign to open this account.'));
    else if (sameContractMap(m) && officeTimeNeedsReload(m.map)) this.notice.append(div('nt-move', 'Starting it reloads the page to switch lighting.'));
    else if (!sameContractMap(m)) this.notice.append(div('nt-move', 'Starting it reloads the page to reach this site.'));
  }

  /** A contract's map cannot be built under a running world, so another contract means another page load. */
  private play(m: Mode): void {
    const { contract, map } = m;
    if (isShut(contract)) this.ctx.audio.play?.('ui_error');
    else if (hasStarter(contract.id)) {
      const guns = startersFor(contract.id);
      let gun = selectedStarter(contract.id);
      const deploy = () => {
        saveStarter(gun, contract.id);
        const params = new URLSearchParams(contractSearch(contract.id, location.search, map));
        params.set('starter', gun);
        location.search = params.toString();
      };
      const freeMods = Boolean(contract.mission && missionModsUnlocked(contract.id));
      const wins = freeMods ? missionWins(contract.id) : 0;
      const canMod = (g: StarterGun) => Boolean(contract.mission && starterModsAvailable(contract.id, g, freeMods));
      const anyMod = guns.some(canMod);
      const level = this.makeLevel(`${this.level.crumb} / Starter gun`, this.level, []);
      if (anyMod) {
        level.header = div(
          'starter-unlock-note',
          freeMods
            ? `Mission cleared ${wins}× · pick a gun to configure free mods`
            : 'Desert Raid default: Flail LMG · click Flail or Configure Flail mods to customize it for free',
        );
        let cards: NavItem[] = [];
        const openMods = (picked: StarterGun) => {
          gun = picked;
          saveStarter(gun, contract.id);
          const cfg = starterModConfig(gun, wins, () => {
            const idx = guns.indexOf(gun);
            if (idx >= 0) updateStarterCard(cards[idx]!.el, gun, canMod(gun));
          });
          const modLevel = this.makeLevel(`${level.crumb} / ${WEAPONS[gun].name} mods`, level, []);
          modLevel.header = cfg.header;
          modLevel.items.push(...cfg.items, menuButton('Deploy', deploy), this.backButton(modLevel));
          this.enter(modLevel);
          this.paint(m);
        };
        const selectCard = (picked: StarterGun) => {
          gun = picked;
          saveStarter(gun, contract.id);
          if (canMod(picked)) openMods(picked);
        };
        cards = starterCards(gun, selectCard, { guns, modsUnlocked: canMod });
        const modBtn = freeMods
          ? menuButton('Configure mods', () => openMods(gun))
          : menuButton('Configure Flail mods', () => {
              const target = canMod(gun) ? gun : guns.find(canMod)!;
              const idx = guns.indexOf(target);
              if (idx >= 0) {
                cards.forEach((c, i) => {
                  c.el.classList.toggle('selected', i === idx);
                  c.el.setAttribute('aria-pressed', String(i === idx));
                });
              }
              openMods(target);
            });
        level.items.push(...cards, modBtn, menuButton('Deploy', deploy), this.backButton(level));
      } else {
        const cards = starterCards(gun, picked => { gun = picked; saveStarter(gun, contract.id); }, { guns });
        level.items.push(...cards, menuButton('Deploy', deploy), this.backButton(level));
      }
      this.enter(level);
      this.paint(m);
    }
    else if (here(m)) this.hud.startRun();
    else location.search = contractSearch(contract.id, location.search, map);
  }

  returnToPlay(): void { this.fromCoop = true; }

  open(nav: Nav): void {
    for (const { item, contracts } of this.playable) item.el.classList.toggle('off', contracts.every(isShut));
    this.refreshOfficeTimeLabel();
    this.nav = nav;
    nav.left = nav.right = null;
    this.root.at = 0;
    if (this.fromRules && this.rulesReturn) {
      const saved = this.rulesReturn;
      this.fromRules = false;
      this.fromCoop = false;
      this.rulesReturn = null;
      this.level = saved.level;
      this.paintLevel(0);
      this.show(saved.mode);
      const ri = nav.items.indexOf(this.rules);
      if (ri >= 0) nav.focus(ri, true);
      return;
    }
    this.level = this.fromCoop ? this.playLevel : this.root;
    this.paintLevel(0);
    this.fromRules = false;
    this.fromCoop = false;
  }
}

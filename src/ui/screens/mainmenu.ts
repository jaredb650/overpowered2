/**
 * Main menu, over the live flythrough. A tree, one level on screen at a time:
 *
 *   Singleplayer > Training, Campaign, Survival and Sandbox
 *   Multiplayer > Co-op lobby or PvP server browser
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
import { hasStarter, saveStarter, selectedStarter, starterModsAvailable, startersFor, type StarterGun } from '../../contracts/starter';
import { customLoadout } from './customLoadout';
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

export const SANDBOX = CONTRACTS.find(c => c.id === 'proving_ground')!;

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

interface Help { title: string; description: string; tip?: string; caption?: string }
type Preview = Mode | Help;

interface Level {
  crumb: string;
  items: NavItem[];
  header?: HTMLElement;
  up: Level | null;
  /** The item focused when the player went down from here, to land on again coming back up. */
  at: number;
  /** Set on a survival map's mode-picker level (`Singleplayer / Survival / <Map>`). */
  map?: MapId;
  /** Index of the Crucible mode row inside `items`, if this map offers Crucible mode. */
  crucibleAt?: number;
  /** Lookup from contract id to its row inside `items`, so Left from a brief button returns to the highlighted mode. */
  modeItems?: Map<string, NavItem>;
}

export class MainMenu implements Screen {
  readonly el: HTMLElement;
  private loadout?: ReturnType<typeof customLoadout>;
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
  private multiplayer: Level;
  private returnMode: 'coop' | 'pvp' | null = null;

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

    this.root = this.makeLevel('', null, []);
    const solo = this.makeLevel('Singleplayer', this.root, []);
    this.multiplayer = this.makeLevel('Multiplayer', this.root, []);
    const campaign = this.makeLevel('Singleplayer / Campaign', solo, CAMPAIGN.map((c, i) => [this.leaf(`${i + 1} ${c.name}`, mode(c)), mode(c)]));
    const survival = this.makeLevel('Singleplayer / Survival', solo, []);
    const choice = (level: Level, label: string, action: () => void, help: Help) => {
      const item = menuButton(label, () => {
        level.at = level.items.indexOf(item);
        action();
      });
      if (help.caption) {
        item.el.setAttribute('data-caption', help.caption);
        item.el.setAttribute('aria-label', label);
      }
      item.el.setAttribute('aria-description', help.description);
      this.addItem(level, item, help);
      return item;
    };
    choice(this.root, 'Singleplayer', () => this.enter(solo), {
      title: 'Play on your own', description: 'Follow the story, survive waves of enemies or experiment in the Sandbox.',
      tip: 'New here? Choose Training to learn the controls.',
    });
    choice(this.root, 'Multiplayer', () => this.enter(this.multiplayer), {
      title: 'Play with others', description: 'Team up with friends in Co-op or compete against other players in PvP.',
      tip: 'Have a lobby code? Choose Co-op, then Join a lobby.',
    });
    choice(this.root, 'Guide', () => this.hud.screens.show('guide'), {
      title: 'How to play', description: 'Look up controls, movement, equipment and enemies. You can open the Guide during a game from the pause menu.',
    }).el.classList.add('mm-secondary');
    choice(this.root, 'Settings', () => this.hud.screens.show('settings'), {
      title: 'Game settings', description: 'Change controls, mouse sensitivity, sound and graphics.',
    }).el.classList.add('mm-secondary');

    const first = isFirstLaunch();
    const training = () => choice(solo, 'Training', () => this.play(mode(TRAINING)), {
      caption: first ? 'Start here' : undefined,
      title: 'Learn the basics', description: 'Start a guided practice session. Learn to move, aim and fight at your own pace.',
      tip: 'Recommended for new players. You can leave at any time.',
    });
    if (first) training();
    choice(solo, 'Campaign', () => this.enter(campaign), {
      title: 'Play the story', description: 'Choose a mission. Start with The Outpost to unlock more missions.',
    });
    choice(solo, 'Survival', () => this.enter(survival), {
      title: 'See how long you last', description: 'Choose a map and face waves of enemies. Each map has its own challenges and high score.',
    });
    choice(solo, 'Sandbox', () => this.play(mode(SANDBOX)), {
      title: 'Practice freely', description: 'Explore a testing ground, try vehicles and practice movement. Enemies only appear when you request them.',
      tip: 'No scores or unlocks are recorded here.',
    });
    if (!first) training();

    choice(this.multiplayer, 'Co-op', () => this.hud.screens.show('coop'), {
      caption: 'Play together', title: 'Fight together', description: 'Team up with up to three friends against computer-controlled enemies.',
      tip: 'Host a lobby to invite friends, or join with a code and password.',
    });
    choice(this.multiplayer, 'PvP', () => this.hud.screens.show('pvp'), {
      caption: 'Play against others', title: 'Player vs. player', description: 'Compete against other players. Join a server or host your own match.',
      tip: 'Choose Loadout to change your gear before joining.',
    });

    const mapLevels: Level[] = [];
    for (const { name, map } of SURVIVAL_MAPS) {
      const modes = modesOn(map);
      if (modes.length === 1) {
        const m = mode(modes[0]!, map);
        if (isCrucible(m.contract)) survival.crucibleAt = survival.items.length;
        this.addItem(survival, this.leaf(name, m), m);
        continue;
      }
      const rows: [NavItem, Mode][] = modes.map(c => [this.leaf(modeName(c), mode(c, map)), mode(c, map)]);
      const level = this.makeLevel(`Singleplayer / Survival / ${name}`, survival, rows);
      level.map = map;
      const crucibleAt = modes.findIndex(isCrucible);
      if (crucibleAt >= 0) level.crucibleAt = crucibleAt;
      level.modeItems = new Map(rows.map(([row, m]) => [m.contract.id, row]));
      mapLevels.push(level);
      const item = choice(survival, name, () => this.enter(level), {
        title: name, description: `Choose a mode on this map. Options include ${modes.map(modeName).join(' and ')}.`,
        tip: map === 'office' ? 'You can also switch between day and night.' : undefined,
      });
      this.playable.push({ item, contracts: modes });
    }
    // Anything played at all is a returning player from then on (contracts/firstLaunch.ts).
    let played = false;
    ctx.events.on('game:state', e => {
      if (e.to !== 'playing' || played) return;
      played = true;
      markPlayed();
    });
    for (const level of [solo, this.multiplayer, campaign, survival, ...mapLevels]) this.addItem(level, this.backButton(level), undefined);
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

  private makeLevel(crumb: string, up: Level | null, items: [NavItem, Preview][]): Level {
    const level: Level = { crumb, up, items: [], at: 0 };
    for (const [item, shows] of items) this.addItem(level, item, shows);
    return level;
  }

  private addItem(level: Level, item: NavItem, preview?: Preview): void {
    item.hover = true;
    if (preview) item.focused = () => {
      if ('contract' in preview) {
        this.show(preview);
        return;
      }
      this.shown = null;
      this.brief.style.display = '';
      this.notice.replaceChildren(
        div('nt-head', span('nt-title', preview.title)),
        h('p', 'nt-p mm-description', preview.description),
        ...(preview.tip ? [div('mm-tip', preview.tip)] : []),
      );
      this.syncBrief(null);
    };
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
    const current = this.nav?.items[this.nav.index];
    this.level.at = current ? Math.max(0, this.level.items.indexOf(current)) : 0;
    this.level = level;
    this.paintLevel(0);
  }

  /** Updates the visibility and keyboard order of the notice-footer buttons for the active level and highlighted mode. */
  private syncBrief(m: Mode | null): void {
    const level = this.level;
    const { rules, officeTime } = briefButtonsFor(level.map ?? (level.crucibleAt !== undefined ? m?.map : undefined), m?.contract.id ?? null);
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
          : (this.shown ? level.modeItems?.get(this.shown.contract.id) : undefined) ?? level.items[level.crucibleAt ?? 0];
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
    if (isShut(contract)) this.notice.append(div('nt-lock', 'Locked. Complete The Outpost, the first Campaign mission, to unlock this.'));
    else if (this.shown) this.notice.append(div('nt-move', hasStarter(contract.id) || CAMPAIGN.includes(contract)
      ? 'Select to choose your starting gear.' : 'Select to start playing.'));
  }

  /** A contract's map cannot be built under a running world, so another contract means another page load. */
  private play(m: Mode): void {
    const { contract, map } = m;
    if (isShut(contract)) this.ctx.audio.play?.('ui_error');
    else if (hasStarter(contract.id) || CAMPAIGN.includes(contract)) {
      const path = this.level.map ? this.level.crumb : `${this.level.crumb} / ${contract.name}`;
      const level = this.makeLevel(`${path} / ${hasStarter(contract.id) ? 'Starter gun' : 'Starting gear'}`, this.level, []);
      const launch = (starter?: string) => {
        const params = new URLSearchParams(contractSearch(contract.id, location.search, map));
        if (starter) params.set('starter', starter);
        location.search = params.toString();
      };
      if (contract.mission) {
        const custom = menuButton('Custom loadout', () => {
          const at = level.items.indexOf(custom);
          this.crumb.textContent = `${contract.name} / Custom loadout`;
          this.brief.style.display = 'none';
          this.loadout = customLoadout(this.nav!, this.hud.screens.gunStage, launch, () => {
            this.closed();
            this.paintLevel(at);
            this.show(m);
          });
          this.list.replaceChildren(this.loadout.el);
        });
        level.items.push(custom);
      }
      if (!hasStarter(contract.id)) {
        level.items.unshift(menuButton('Deploy with mission gear', () => launch()));
        level.items.push(this.backButton(level));
        this.enter(level);
        this.show(m);
        return;
      }
      const guns = startersFor(contract.id);
      let gun = selectedStarter(contract.id);
      const deploy = () => {
        saveStarter(gun, contract.id);
        launch(gun);
      };
      const freeMods = Boolean(contract.mission && missionModsUnlocked(contract.id));
      const wins = freeMods ? missionWins(contract.id) : 0;
      const canMod = (g: StarterGun) => Boolean(contract.mission && starterModsAvailable(contract.id, g, freeMods));
      const anyMod = guns.some(canMod);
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
          const modLevel = this.makeLevel(`${path} / ${WEAPONS[gun].name} mods`, level, []);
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
        level.items.unshift(...cards, modBtn);
      } else {
        const cards = starterCards(gun, picked => { gun = picked; saveStarter(gun, contract.id); }, { guns });
        level.items.unshift(...cards);
      }
      level.items.push(menuButton('Deploy', deploy), this.backButton(level));
      this.enter(level);
      this.paint(m);
    }
    else if (here(m)) this.hud.startRun();
    else location.search = contractSearch(contract.id, location.search, map);
  }

  returnToMultiplayer(mode: 'coop' | 'pvp'): void { this.returnMode = mode; }

  update(dt: number): void {
    this.loadout?.update(dt);
  }

  closed(): void {
    this.loadout?.closed();
    this.loadout = undefined;
  }

  open(nav: Nav): void {
    this.closed();
    for (const { item, contracts } of this.playable) item.el.classList.toggle('off', contracts.every(isShut));
    this.refreshOfficeTimeLabel();
    this.nav = nav;
    nav.left = nav.right = null;

    if (this.fromRules && this.rulesReturn) {
      const saved = this.rulesReturn;
      this.fromRules = false;
      this.rulesReturn = null;
      this.level = saved.level;
      this.paintLevel(0);
      this.show(saved.mode);
      const ri = nav.items.indexOf(this.rules);
      if (ri >= 0) nav.focus(ri, true);
      return;
    }
    if (this.returnMode) {
      this.root.at = 1;
      this.level = this.multiplayer;
      this.paintLevel(this.returnMode === 'coop' ? 0 : 1);
      this.returnMode = null;
    } else {
      this.level = this.root;
      this.paintLevel(this.root.at);
    }
  }
}

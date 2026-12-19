/**
 * Main menu over the helicopter or flythrough. A tree, one level on screen at a time:
 *
 *   Singleplayer > Training, Campaign, Survival and Sandbox
 *   Multiplayer > Co-op lobby or PvP server browser
 *   Guide, Settings, Quit
 *
 * Esc, Backspace or Back goes up a level. Focus previews even locked maps. The full Council notice is available
 * from the preview and gear screens.
 *
 * The Crucible's notice carries its rules on any survival map that plays it (only while Crucible mode is highlighted): a button
 * under it opens them, from any page, because they live in storage and Play takes them to the run's page. Never from pause: a run
 * keeps the rules it started with. Office also carries a Day/Night lighting toggle under its notice.
 */
import { storedRulesCustom } from '../../contracts/crucible';
import { CAMPAIGN_ARSENAL } from '../../contracts/customLoadout';
import { activeOfficeTime, officeTimeNeedsReload, toggleOfficeTime } from '../../contracts/officeTime';
import { CONTRACTS, COUNCIL_OFFICE, NOTICE_FOOTER, NOTICE_TITLE, type ContractDef } from '../../contracts/data';
import { readHighScore } from '../../contracts/scores';
import { ACTIVE, contractSearch, playsOn } from '../../contracts/select';
import { customLoadoutUnlocked, isShut } from '../../contracts/unlocks';
import { isFirstLaunch, markPlayed } from '../../contracts/firstLaunch';
import { hasStarter, saveStarter, selectedStarter } from '../../contracts/starter';
import { customLoadout } from './customLoadout';
import { starterCards } from './starter';
import { WEAPONS } from '../../weapons/data';
import { weaponIcon } from '../icons';
import type { WeaponId } from '../../core/gameplay';
import type { Ctx } from '../../core/contracts';
import type { MapId } from '../../world/map/maps';
import { div, h, span } from '../dom';
import type { Hud } from '../Hud';
import type { Nav, NavItem } from './nav';
import { mapImage, mapPreview } from './mapPreview';
import { menuButton, wordmark } from './parts';
import type { Screen } from './Screens';

/** The campaign's missions, in the order they are played. */
export const CAMPAIGN: readonly ContractDef[] = CONTRACTS.filter(c => c.mission && !c.training && !c.hidden);

// The briefing stays lightweight. mainmenu.test.ts checks these previews against the lazy mission files.
const OPENING_WEAPONS: Partial<Record<ContractDef['id'], readonly WeaponId[]>> = {
  campaign: ['smg', 'sprig', 'sword'],
  foreclosure: ['smg', 'shotgun', 'sword'],
  quiet_title: ['ultramag', 'gimlet', 'knife'],
  bank_run: ['smg', 'ultramag', 'satchel', 'knife'],
  desert_raid: ['flail', 'ultramag', 'satchel', 'knife'],
  crossfire: ['gimlet', 'shotgun', 'satchel', 'rivet', 'sword'],
  deprecation: ['smg', 'gaff', 'satchel', 'knife'],
  sump: ['harrow', 'shotgun', 'sword'],
};

function missionGear(contract: ContractDef, unlocked: boolean): HTMLElement {
  const weapons = (OPENING_WEAPONS[contract.id] ?? []).filter(id => CAMPAIGN_ARSENAL.includes(id)).map(id => {
    const icon = span('mg-icon');
    icon.innerHTML = weaponIcon(id);
    return div('mg-weapon', icon, span('', WEAPONS[id].name));
  });
  return div('mg',
    span('mg-title', 'Starting weapons'),
    div('mg-weapons', ...weapons),
    div('mg-tip', unlocked ? 'Custom loadout lets you pick up to three weapons and choose their attachments.'
      : 'Complete this mission to unlock Custom loadout. Then you can choose your weapons and attachments.'),
  );
}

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

interface Help { title: string; description: string; tip?: string; caption?: string; map?: MapId }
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
  picker?: 'campaign' | 'survival';
  gear?: Mode;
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
  private details: NavItem;
  private expanded = false;
  private previewRow?: NavItem;
  private progress = div('mm-progress');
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

    this.details = menuButton('Full briefing', () => this.toggleDetails());
    this.details.el.classList.add('mi-small');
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

    this.root = this.makeLevel(ctx.render?.softwareRendering ? 'Software rendering · Settings → Performance' : 'Main menu', null, []);
    const solo = this.makeLevel('Singleplayer', this.root, []);
    this.multiplayer = this.makeLevel('Multiplayer', this.root, []);
    const campaign = this.makeLevel('Singleplayer / Campaign', solo, CAMPAIGN.map((c, i) => [this.leaf(c.name, mode(c), i + 1), mode(c)]));
    campaign.picker = 'campaign';
    const survival = this.makeLevel('Singleplayer / Survival', solo, []);
    survival.picker = 'survival';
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
      tip: ctx.render?.softwareRendering
        ? 'Turn on browser graphics acceleration and restart the browser.'
        : 'Game running slowly? Open Performance to check frame times and settings.',
    }).el.classList.add('mm-secondary');

    choice(this.root, 'Quit', () => {
      // Public builds move the game to /play/. Local Vite keeps it at /.
      location.assign(/^\/play(?:\/index\.html|\/)?$/.test(location.pathname) ? '/' : '/landing/');
    }, {
      title: 'Quit to landing page', description: 'Leave the game and return to the Overpowered 2 home page.',
    }).el.classList.add('mm-secondary');

    const first = isFirstLaunch();
    const training = () => choice(solo, 'Training', () => this.play(mode(TRAINING)), {
      map: TRAINING.map, caption: first ? 'Start here' : undefined,
      title: 'Meridian training', description: 'Run the skyline, master your kit and pilot a Distraint Frame. Resume your last drill or use the course index to jump in anywhere.',
      tip: first ? 'Recommended for new players. Pause at any time for a hint, a retry or a different drill.'
        : 'Pause for the course index and field manual. Try weapons, implants and Frame builds without losing your place.',
    });
    if (first) training();
    choice(solo, 'Campaign', () => this.enter(campaign), {
      map: CAMPAIGN[0]!.map, title: 'Campaign', description: 'Storm The Outpost, raid a bank and take the fight into the skies.',
      tip: 'Clear a mission to replay it with your own loadout.',
    });
    choice(solo, 'Survival', () => this.enter(survival), {
      map: 'crucible', title: 'Survival', description: 'Hold the line against endless waves on foot, in a Frame or in the air. Each map tracks its own high score.',
    });
    choice(solo, 'Sandbox', () => this.play(mode(SANDBOX)), {
      map: SANDBOX.map, title: 'Practice freely', description: 'Explore a testing ground, try vehicles and practice movement. Enemies only appear when you request them.',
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
      mapLevels.push(level);
      const item = choice(survival, name, () => this.enter(level), {
        map, title: name, description: `Choose between ${modes.map(modeName).join(' and ')}.`,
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
    this.briefActions = div('mm-brief-actions', this.rules.el, this.officeTime.el, this.details.el);
    this.brief = div('mm-brief', this.notice, this.briefActions);
    this.el = div('scr scr-menu mm-main', this.crumb, this.progress, this.list, this.brief,
      span('mm-sub', 'OVERDRIVE'), wordmark(),
      div('mm-keys', h('kbd', '', '↑ ↓'), 'Navigate', h('kbd', '', 'Enter'), 'Select',
        span('mm-side-key', h('kbd', '', '→'), 'Options'), span('mm-back-key', h('kbd', '', 'Esc'), 'Back')));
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
      this.previewRow?.el.classList.remove('mm-current');
      this.previewRow = item;
      item.el.classList.add('mm-current');
      if ('contract' in preview) {
        this.show(preview);
        return;
      }
      this.expanded = false;
      this.notice.classList.remove('mm-document');
      this.shown = null;
      this.brief.style.display = '';
      this.notice.replaceChildren(
        ...(preview.map ? [mapImage(preview.map, preview.title)] : []),
        div('mm-help', div('nt-head', span('nt-title', preview.title)),
          h('p', 'nt-p mm-description', preview.description),
          preview.tip && div('mm-tip', preview.tip)),
      );
      this.syncBrief(null);
    };
    level.items.push(item);
  }

  private leaf(label: string, m: Mode, number?: number): NavItem {
    const item = menuButton(label, () => this.play(m));
    if (number) {
      const index = span('mm-number', number + ' ');
      if (number < 10) index.classList.add('mm-single');
      item.el.replaceChildren(index, span('mi-t', label));
    }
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
    this.details.el.style.display = m ? '' : 'none';
    this.briefActions.style.display = m ? '' : 'none';
    this.el.classList.toggle('mm-has-mode', !!m);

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

    // The briefing is a side action. Preserve Up/Down wrapping between the first row and Back.
    if (m) {
      items.push(this.details);
      const first = level.items[0]!;
      const back = level.items[level.items.length - 1]!;
      first.vertical = dir => {
        if (dir !== -1) return false;
        nav.focus(nav.items.indexOf(back));
        return true;
      };
      back.vertical = dir => {
        if (dir !== 1) return false;
        nav.focus(0);
        return true;
      };
    }

    const same = items.length === nav.items.length && items.every((item, i) => item === nav.items[i]);
    if (!same) {
      const cur = nav.items[nav.index];
      const keep = cur ? items.indexOf(cur) : -1;
      nav.set(items, keep >= 0 ? keep : 0);
    }

    const briefBtns = [rules ? this.rules : null, officeTime ? this.officeTime : null, m ? this.details : null].filter((b): b is NavItem => b !== null);
    if (briefBtns.length > 0) {
      let returnItem = this.previewRow ?? level.items[0]!;
      this.details.vertical = dir => {
        const rows = level.items;
        const next = rows[(rows.indexOf(returnItem) + dir + rows.length) % rows.length]!;
        nav.focus(nav.items.indexOf(next));
        return true;
      };
      nav.right = () => {
        const cur = nav.items[nav.index];
        const bi = cur ? briefBtns.indexOf(cur) : -1;
        if (bi < 0 && cur) returnItem = cur;
        const target = bi >= 0 ? briefBtns[bi + 1] : briefBtns[0];
        if (!target) return;
        const ti = nav.items.indexOf(target);
        if (ti >= 0) nav.focus(ti);
      };
      nav.left = () => {
        const cur = nav.items[nav.index];
        const bi = cur ? briefBtns.indexOf(cur) : -1;
        if (bi < 0) return;
        const target = bi > 0 ? briefBtns[bi - 1] : returnItem;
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
    this.previewRow?.el.classList.remove('mm-current');
    this.previewRow = undefined;
    this.el.classList.toggle('mm-picker', !!level.picker);
    this.el.classList.toggle('mm-modes', !!level.map);
    this.el.classList.toggle('mm-campaign', level.picker === 'campaign');
    this.list.replaceChildren(...(level.header ? [level.header] : []), ...level.items.map(i => i.el));
    this.el.classList.toggle('mm-sublevel', level !== this.root);
    this.crumb.textContent = level.crumb;
    this.crumb.style.display = level.crumb ? '' : 'none';
    const nav = this.nav;
    if (!nav) return;
    nav.set([...level.items], index);
    nav.back = level.up ? () => {
      if (this.expanded) this.toggleDetails();
      else this.up(level);
    } : null;
    const focused = nav.items[nav.index];
    if (focused?.focused) focused.focused();
    else this.show(level.gear ?? null);
  }

  /** The record of the mode on screen. The one in play may be ahead of what storage holds. */
  private highScore(m: Mode): number {
    const live = this.ctx.progression.highScore;
    return sameContractMap(m) && typeof live === 'number' ? live : readHighScore(m.contract, m.map);
  }

  private show(m: Mode | null): void {
    this.shown = m;
    this.expanded = false;
    this.brief.style.display = m ? '' : 'none';
    if (m) this.paint(m);
    this.syncBrief(m);
  }

  private toggleDetails(): void {
    if (!this.shown) return;
    this.expanded = !this.expanded;
    this.paint(this.shown);
  }

  private paint(m: Mode): void {
    const { contract, map } = m;
    this.details.el.textContent = this.expanded ? 'Map preview' : 'Full briefing';
    this.details.el.setAttribute('aria-expanded', String(this.expanded));
    this.notice.classList.toggle('mm-document', this.expanded);
    this.notice.scrollTop = 0;
    const briefing = contract.alsoOn?.[m.map] ?? contract.briefing;
    if (this.expanded) {
      this.notice.replaceChildren(
        span('nt-office', COUNCIL_OFFICE),
        div('nt-head', span('nt-title', NOTICE_TITLE), span('nt-ref', briefing.ref)),
        div('nt-subject', briefing.subject),
        ...briefing.body.map(text => h('p', 'nt-p', text)),
        div('nt-terms', ...briefing.terms.flatMap(([key, value]) => [span('nt-k', key), span('nt-v', value)])),
        div('nt-foot', NOTICE_FOOTER),
      );
      return;
    }
    const high = this.highScore(m);
    this.notice.replaceChildren(mapPreview(map, contract));
    if (high > 0) this.notice.append(div('nt-high', span('nt-high-k', 'High score'), span('nt-high-v', high.toLocaleString('en-US'))));
    if (isCrucible(contract) && storedRulesCustom()) this.notice.append(div('nt-rules', 'Custom rules are on. Runs on them are unranked and set no record.'));
    if (isShut(contract)) this.notice.append(div('nt-lock', 'Locked. Complete The Outpost in Campaign to unlock.'));
    else if (!this.level.gear) {
      const next = CAMPAIGN.includes(contract) ? 'Select to review your mission gear.'
        : hasStarter(contract.id) ? 'Select to choose your starting gear.' : 'Select to start playing.';
      this.notice.append(div('nt-move', next));
    }
  }

  /** A contract's map cannot be built under a running world, so another contract means another page load. */
  private play(m: Mode): void {
    const { contract, map } = m;
    if (isShut(contract)) this.ctx.audio.play?.('ui_error');
    else if (hasStarter(contract.id) || CAMPAIGN.includes(contract)) {
      const path = this.level.map ? this.level.crumb : `${this.level.crumb} / ${contract.name}`;
      const level = this.makeLevel(contract.mission ? path : `${path} / Starter gun`, this.level, []);
      level.gear = m;
      const launch = (starter?: string) => {
        const params = new URLSearchParams(contractSearch(contract.id, location.search, map));
        if (starter) params.set('starter', starter);
        else params.delete('starter');
        location.search = params.toString();
      };
      if (contract.mission) {
        const unlocked = customLoadoutUnlocked(contract.id);
        level.header = missionGear(contract, unlocked);
        level.items.push(menuButton(unlocked ? 'Start with mission gear' : 'Start mission', () => launch()));
        if (unlocked) {
          const custom = menuButton('Custom loadout', () => {
            this.crumb.textContent = `${contract.name} / Custom loadout`;
            this.brief.style.display = 'none';
            this.loadout = customLoadout(this.nav!, this.hud.screens.gunStage, launch, () => {
              this.closed();
              this.paintLevel(level.items.indexOf(custom));
            });
            this.list.replaceChildren(this.loadout.el);
          });
          level.items.push(custom);
        }
      } else {
        let gun = selectedStarter(contract.id);
        const cards = starterCards(gun, picked => { gun = picked; saveStarter(gun, contract.id); });
        level.items.push(...cards, menuButton('Deploy', () => {
          saveStarter(gun, contract.id);
          launch(gun);
        }));
      }
      level.items.push(this.backButton(level));
      this.enter(level);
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
    let cleared = 0;
    for (const { item, contracts } of this.playable) {
      const locked = contracts.every(isShut);
      const mission = contracts[0]!;
      const complete = !!mission.mission && customLoadoutUnlocked(mission.id);
      if (complete) cleared++;
      item.el.classList.toggle('off', locked);
      item.el.classList.toggle('mm-clear', complete);
      item.el.setAttribute('aria-disabled', String(locked));
      item.el.setAttribute('aria-description', locked ? 'Locked. Complete The Outpost to unlock.' : complete ? 'Cleared' : 'Available');
    }
    this.progress.textContent = `${cleared} / ${CAMPAIGN.length} cleared`;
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

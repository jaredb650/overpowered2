/**
 * ARBITRATION (PVP) in the game's menu: the server browser ('pvp') and the loadout form ('pvpLoadout') as two screens of
 * the stack (Screens.ts). The forms themselves are pvpBrowser.ts and pvpLoadout.ts, which know nothing of the game; these
 * two wrap them and say what their buttons do.
 *
 * A map cannot be swapped under a running world (contracts/select.ts), so Join and Launch are page loads. The address they
 * go to carries everything (src/pvp/urls.ts), and the page that loads starts the match itself (core/Game.ts `startGame`):
 *
 *   JOIN               ?map=<the server's map>&server=<url>&name=<callsign>&team=<team>
 *   LAUNCH QUICK HOST  ?map=<map>&pvp_quickhost=1&mode=<mode>&max=<seats>&bots=<0|1>&mutators=<csv>&name=<callsign>
 *
 * Join asks the server which map it is on first, so the game is loaded once and not twice. If the server does not answer,
 * the page is loaded without a map and asks again itself (src/pvp/bridge.ts `pvpPreflight`).
 */
import { isMapId } from '../../contracts/select';
import type { Ctx } from '../../core/contracts';
import { allowPageNavigation } from '../../input';
import { saveLoadout } from '../../pvp/loadout';
import type { PvpLoadout, PvpTeam } from '../../pvp/types';
import { pvpJoinSearch, pvpLeaveSearch, pvpQuickHostSearch } from '../../pvp/urls';
import { div } from '../dom';
import type { Hud } from '../Hud';
import type { Nav } from './nav';
import { PvpBrowserScreen, probeServer, type PvpQuickHostOptions } from './pvpBrowser';
import { PvpLoadoutScreen } from './pvpLoadout';
import type { Screen } from './Screens';

/** Loads another page of the game on purpose: the browser's "leave site?" question is not asked. */
export function pvpNavigate(search: string): void {
  allowPageNavigation(true);
  location.assign(`${location.pathname}${search}`);
}

/** The address Join goes to, with the server's map on it when the server said which. */
export async function pvpJoinAddress(serverUrl: string, name: string, team: PvpTeam | undefined, from: string, probe: typeof probeServer = probeServer): Promise<string> {
  let mapId: string | null = null;
  try {
    const answer = await probe(serverUrl, { timeoutMs: 3000 });
    if (answer.ok && isMapId(answer.info.mapId)) mapId = answer.info.mapId;
  } catch { /* no answer: the page that loads asks again */ }
  return pvpJoinSearch({ server: serverUrl, mapId, name, team: team ?? null }, from);
}

/** The address Launch quick host goes to. */
export function pvpHostAddress(opts: PvpQuickHostOptions, from: string): string {
  return pvpQuickHostSearch({ mapId: opts.mapId, mode: opts.modeId, maxPlayers: opts.maxPlayers, bots: opts.botBackfill, mutators: opts.mutators, name: opts.playerName }, from);
}

/** The server browser, as a screen of the menu. */
export class PvpBrowserWrap implements Screen {
  readonly el: HTMLElement;
  readonly browser: PvpBrowserScreen;
  private joining = false;

  constructor(private readonly ctx: Ctx, private readonly hud: Hud) {
    this.el = div('scr scr-pvp');
    this.browser = new PvpBrowserScreen(this.el);
    this.browser.hide();
  }

  open(nav: Nav): void {
    // The form has its own keys and its own buttons: the menu's list is emptied so Enter and the arrows do nothing behind it.
    nav.set([], 0);
    nav.back = nav.left = nav.right = null;
    this.joining = false;
    this.browser.show({
      onConnect: (serverUrl, playerName, preferredTeam) => {
        if (this.joining) return;
        this.joining = true;
        void pvpJoinAddress(serverUrl, playerName, preferredTeam, location.search).then(pvpNavigate, () => { this.joining = false; });
      },
      onQuickHost: opts => pvpNavigate(pvpHostAddress(opts, location.search)),
      onOpenLoadout: () => this.hud.screens.show('pvpLoadout'),
      onBack: () => {
        // The address stops asking for the browser, so a refresh on the menu is the menu.
        try { history.replaceState(null, '', `${location.pathname}${pvpLeaveSearch(location.search)}`); } catch { /* a test page */ }
        this.ctx.audio.play?.('ui_back');
        this.hud.screens.multiplayerMenu('pvp');
      },
    });
  }

  closed(): void {
    this.browser.hide();
  }
}

/** The loadout form, opened from the server browser. Over a match it is the bridge's own (src/pvp/bridge.ts `openLoadout`). */
export class PvpLoadoutWrap implements Screen {
  readonly el: HTMLElement;
  readonly form: PvpLoadoutScreen;

  constructor(private readonly ctx: Ctx, private readonly hud: Hud) {
    this.el = div('scr scr-pvp');
    this.form = new PvpLoadoutScreen(this.el);
    this.form.hide();
  }

  open(nav: Nav): void {
    nav.set([], 0);
    nav.back = nav.left = nav.right = null;
    this.form.show({
      onSave: (loadout: PvpLoadout) => {
        // What the next match is joined with (src/pvp/loadout.ts `loadLoadout`); a match that is on is told at once.
        saveLoadout(loadout);
        this.ctx.pvp?.session?.setLoadout(loadout);
      },
      onClose: () => this.hud.screens.show('pvp'),
    });
  }

  closed(): void {
    this.form.hide();
  }
}

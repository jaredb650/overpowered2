/** Screen stack: one visible at a time, hard cuts between them, and a return path for guide and settings. */
import type { Ctx } from '../../core/contracts';
import { GunStage } from '../backdrop/gunstage';
import { adoptLoading } from '../boot';
import { IS_DEMO } from '../demo';
import { div } from '../dom';
import type { Hud } from '../Hud';
import type { Regroup, Room } from '../../net';
import type { RoomNote } from '../../net/session';
import type { Settings } from '../settings';
import { Nav } from './nav';
import { AdaptivePrompt } from './adaptivePrompt';
import { Changelog } from './changelog';
import { GameOverScreen } from './gameover';
import { GuideScreen } from './guide';
import type { LoadingScreen } from './loading';
import { MainMenu } from './mainmenu';
import { MissionComplete } from './complete';
import { PauseScreen } from './pause';
import { RulesScreen } from './rules';
import { SettingsScreen } from './settingsScreen';
import { ShopScreen } from './shop';
import { ProcurementScreen } from './procurement';
import { OvertimeForm } from './overtime';
import { LoadoutScreen } from './loadout';
import type { ShopId } from '../../contracts/defense/data';
import { SplashScreen } from './splash';
import { CoopScreen } from './coop';
import { FrameLoadoutScreen } from './frameLoadout';
import { PvpBrowserWrap, PvpLoadoutWrap } from './pvpScreens';

/**
 * 'rules' is the Crucible's, reached only from the main menu, and its Back goes straight there. 'loadout' and 'shop' are
 * Outpost Defense's, over a paused run; 'procurement' is the Crucible's shop, the same way.
 */
export type ScreenName =
  | 'loading' | 'splash' | 'menu' | 'pause' | 'gameover' | 'complete' | 'guide' | 'settings' | 'rules' | 'loadout' | 'shop' | 'procurement' | 'coop'
  | 'frame'
  // Endless Humans: the Overtime form over the paused run, after the handover on round 10 (overtime.ts).
  | 'overtime'
  // ARBITRATION (PVP): the server browser and the loadout form (pvpScreens.ts).
  | 'pvp' | 'pvpLoadout'
  | 'none';

/** Screens opened over another that Back returns to: the guide, settings and the Frame's loadout. */
const ASIDE: readonly ScreenName[] = ['guide', 'settings', 'frame'];

export interface Screen {
  readonly el: HTMLElement;
  /** Sets up focus and fresh content each time the screen opens. */
  open(nav: Nav): void;
  update?(dt: number): void;
  /** Runs as another screen (or none) takes its place. */
  closed?(): void;
}

/** Input types that do not accept typed text (e.g. Frame paint color pickers) and must never block Escape or menu keys. */
const NON_TEXT_INPUT_TYPES = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  if (target.tagName === 'INPUT') {
    const type = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

export class Screens {
  readonly el: HTMLElement;
  readonly gunStage: GunStage;
  private screens: Record<Exclude<ScreenName, 'none'>, Screen>;
  private loadingScreen: LoadingScreen;
  private pauseScreen: PauseScreen;
  private shopScreen: ShopScreen;
  private nav: Nav;
  private readonly adaptive: AdaptivePrompt;
  private readonly changelog = IS_DEMO ? new Changelog() : null;
  private current: ScreenName = 'none';
  private returnStack: ScreenName[] = [];
  private returnCb: (() => void) | null = null;

  constructor(ctx: Ctx, hud: Hud, settings: Settings) {
    this.nav = new Nav(ctx);
    this.gunStage = new GunStage(ctx);
    this.loadingScreen = adoptLoading();
    this.pauseScreen = new PauseScreen(hud, () => !!ctx.coop, () => !!ctx.coop?.hosting, () => ctx.campaign?.training);
    this.shopScreen = new ShopScreen(ctx, hud);
    this.screens = {
      loading: this.loadingScreen,
      splash: new SplashScreen(ctx, hud),
      menu: new MainMenu(ctx, hud),
      pause: this.pauseScreen,
      gameover: new GameOverScreen(hud),
      complete: new MissionComplete(ctx, hud),
      guide: new GuideScreen(ctx, hud),
      settings: new SettingsScreen(ctx, hud, settings),
      rules: new RulesScreen(ctx, hud),
      loadout: new LoadoutScreen(ctx, hud),
      shop: this.shopScreen,
      procurement: new ProcurementScreen(ctx, hud, this.gunStage),
      overtime: new OvertimeForm(hud),
      coop: new CoopScreen(ctx, hud),
      frame: new FrameLoadoutScreen(ctx, hud),
      pvp: new PvpBrowserWrap(ctx, hud),
      pvpLoadout: new PvpLoadoutWrap(ctx, hud),
    };
    this.el = div('screens');
    for (const s of Object.values(this.screens)) {
      s.el.style.display = 'none';
      this.el.append(s.el);
    }
    this.adaptive = new AdaptivePrompt(hud.performance);
    this.el.append(this.adaptive.el);
    if (this.changelog) this.el.append(this.changelog.button, this.changelog.dialog);
    addEventListener('keydown', e => {
      if (this.adaptive.el.open || this.current === 'none' || this.current === 'loading' || e.repeat) return;
      // Typing in text fields must not drive the menu; Escape blurs a focused text field cleanly.
      if (isTextTarget(e.target)) {
        if (e.code === 'Escape') {
          (e.target as HTMLElement).blur();
          e.preventDefault();
        }
        return;
      }
      if (this.changelog?.key(e) || this.nav.key(e)) {
        e.preventDefault();
        // Clear any Input edges (e.g. Escape -> pause, Space -> jump) that ran on window before Screens handled this key.
        ctx.input.endFrame?.();
      }
    });
  }

  get name(): ScreenName {
    return this.current;
  }

  show(name: ScreenName): void {
    this.adaptive.close();
    this.changelog?.showFor(name);
    if (ASIDE.includes(name)) {
      if (this.current !== name) {
        this.returnStack.push(this.current === 'none' ? 'menu' : this.current);
      }
    } else {
      this.returnStack.length = 0;
      this.returnCb = null;
    }
    if (this.current !== 'none') {
      const prevEl = this.screens[this.current].el;
      if (document.activeElement instanceof HTMLElement && prevEl.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      prevEl.style.display = 'none';
      if (this.current !== name) this.screens[this.current].closed?.();
    }
    this.current = name;
    this.el.classList.toggle('live', name !== 'none');
    if (name === 'none') return;
    const screen = this.screens[name];
    screen.el.style.display = '';
    screen.open(this.nav);
    this.adaptive.offer(name);
  }

  /** Opens an aside screen (e.g. Frame loadout from a field terminal) and calls `onBack` when dismissed. */
  showAside(name: 'frame', onBack: () => void): void {
    this.show(name);
    this.returnCb = onBack;
  }

  multiplayerMenu(mode: 'coop' | 'pvp'): void {
    (this.screens.menu as MainMenu).returnToMultiplayer(mode);
    this.show('menu');
  }

  /** Out of a co-op match: back on the lobby page of the same room when it is still open, else Multiplayer with why. */
  coopEnded(message: string, room: Room | null = null): void {
    this.show('coop');
    const screen = this.screens.coop as CoopScreen;
    if (room) screen.adopt(room.lobby, room.code, room.password, message, room.match);
    else screen.showMessage(message);
  }

  /** The host is gone for good: everyone who was in the room meets again in a new lobby on the same code. */
  coopRegroup(plan: Regroup): void {
    this.show('coop');
    (this.screens.coop as CoopScreen).regroup(plan);
  }

  /** This page was reloaded while in a lobby, between matches: it walks back into the same room (net/session.ts `roomToRejoin`). */
  coopRejoin(note: RoomNote): void {
    this.show('coop');
    (this.screens.coop as CoopScreen).rejoin(note);
  }

  /** Outpost Defense's buy menu for one shop. */
  shop(id: ShopId): void {
    this.shopScreen.shop = id;
    this.show('shop');
  }

  /** Back out of guide, settings or the Frame's loadout to whichever screen opened it. */
  back(): void {
    if (this.returnCb) {
      const cb = this.returnCb;
      this.returnCb = null;
      this.returnStack.length = 0;
      this.show('none');
      cb();
      return;
    }
    const target = this.returnStack.pop() ?? 'menu';
    if (target !== 'none' && ASIDE.includes(target)) {
      // Unwind directly without pushing the screen we just left back onto the stack.
      const prev = this.current;
      if (prev !== 'none') {
        const prevEl = this.screens[prev].el;
        if (document.activeElement instanceof HTMLElement && prevEl.contains(document.activeElement)) {
          document.activeElement.blur();
        }
        prevEl.style.display = 'none';
        this.screens[prev].closed?.();
      }
      this.current = target;
      this.el.classList.toggle('live', true);
      const screen = this.screens[target];
      screen.el.style.display = '';
      screen.open(this.nav);
      return;
    }
    this.show(target);
  }

  loading(fraction: number, label: string): void {
    this.loadingScreen.set(fraction, label);
  }

  pauseHint(text: string): void {
    this.pauseScreen.hint(text);
  }

  holdInput(seconds: number): void {
    this.nav.hold(seconds);
  }

  update(dt: number): void {
    if (this.current === 'none') return;
    this.nav.update(dt);
    this.screens[this.current].update?.(dt);
  }
}

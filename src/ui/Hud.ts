/**
 * Root of the HUD and menus.
 *
 * Owns the run's UI flow, because Game.ts only knows states: splash to menu, menu to run, pausing on lost pointer
 * lock, the death beat, and game over. Widgets are plain objects updated from one HudState read per frame; anything
 * that can run on realDt does, so hit-stop and slow-mo never stutter the interface.
 */
import * as THREE from 'three';
import type { Ctx, GameState } from '../core/contracts';
import type { HudSystem, InstinctHudState, MapIcon, PickupKind, SeatPanel } from '../core/gameplay';
import { cheatsOn, onCheats } from '../core/cheats';
import { IS_DEMO, PUBLIC_VERSION } from './demo';
import { div, span } from './dom';
import { HudState } from './state';
import { RunReport } from './runreport';
import { applyQuality, applySettings, CHATTER_BUBBLES, CHATTER_OFF, loadSettings, type Settings } from './settings';
import { CALLINS, WEAPONS, sourceName } from './data';
import { pickupColor } from './icons';
import { Vitals } from './hud/vitals';
import { Arms } from './hud/arms';
import { Tach } from './hud/tach';
import { Tally } from './hud/tally';
import { Combo } from './hud/combo';
import { Perks } from './hud/perks';
import { CallIns } from './hud/callins';
import { CommsFeed, KillFeed, StyleLane } from './hud/feed';
import { Crosshair, type HitKind } from './hud/crosshair';
import { WorldLayer } from './hud/worldlayer';
import { Bubbles } from './hud/bubbles';
import { ChatterVoices } from './hud/voices';
import { BossBar } from './hud/boss';
import { Banner } from './hud/banner';
import { LowFrame, Scope, Targeting } from './hud/overlays';
import { SeekLine } from './hud/sabotScope';
import { DebugOverlays } from './hud/debug';
import { Minimap, type MinimapPoint } from './hud/minimap';
import { pickupIcon } from './hud/mapIcons';
import { Compass } from './hud/compass';
import { Scoreboard } from './hud/scoreboard';
import { SonarChip } from './hud/sonar';
import { TagHud } from './hud/tags';
import { Stragglers } from './hud/stragglers';
import { NowPlaying } from './hud/nowplaying';
import { Callout } from './hud/callout';
import { HoldRing } from './hud/holdRing';
import { GrenadeWarn } from './hud/grenadeWarn';
import { InstinctHud } from './hud/instinctHud';
import { Screens, type ScreenName } from './screens/Screens';
import { PerformanceGuide } from './performance';
import type { FrameSample } from '../core/frameHealth';
import { Flythrough } from './screens/flythrough';
import { MenuBackdrop } from './backdrop/MenuBackdrop';
import { backdropMode } from './backdrop/rhythm';
import { isTitanWave } from '../enemies/waves';
import type { CommsKind } from '../enemies/outpost/events';
import { MISSION_ID } from '../campaign/select';
import { crucibleRules, refreshRules } from '../contracts/crucible';
import { ACTIVE } from '../contracts/select';
import { CommanderHud } from './commander';
import { acceptOvertime, clockOut, isOvertimeRound, deathEnding, overtimeBanner, overtimeEndedBand, overtimeEndedLine, type OvertimeLoop } from './commander/overtime';
import type { Page } from './commander/pick';
import type { TheatreBreak } from './commander/theatre';
import { DefenseHud } from './hud/defense';
import { ShopHud } from './hud/shop';
import { SHOP_ON } from '../contracts/shop/data';
import type { ShopId } from '../contracts/defense/data';
import { heardRows, presentable, presented } from '../enemies/outpost/chatter/heard';
import { bladeNotShot } from '../weapons/bayonet';

/** The Sandbox (`proving_ground`): its terminals and its idle waves (src/proving, enemies/provingWaves.ts). */
const PROVING = ACTIVE.def.id === 'proving_ground';

/** What the HUD needs from core/Game.ts. Read lazily, because Game publishes itself after systems are built. */
export interface GameHost {
  state: GameState;
  setState(to: GameState): void;
  newRun(): void;
  clearRun(): void;
}

interface PickupSource {
  pickups?: readonly { kind: PickupKind; position: THREE.Vector3; active?: boolean; source?: string }[];
}

/** The screens that show the helicopter behind them. The rest of the menu keeps the map: the Crucible's rules are about it. */
const HELI_SCREENS: ReadonlySet<ScreenName> = new Set<ScreenName>(['splash', 'menu', 'guide', 'settings', 'coop']);
const MENU_BG = new URLSearchParams(location.search).get('menubg');
const REDUCED_MOTION = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/** Long enough to see what killed you, short enough to still be angry about it. */
const DEATH_BEAT = 1.5;
/** Long enough to read the band. */
const FULFILLED_BEAT = 2.6;
/** Seconds the Overtime form ignores presses after it opens. */
const FORM_HOLD = 0.6;
const MISSION_BEAT = 0.5;
/** Chrome refuses a lock for about 1.25 s after Esc, so a gesture resume keeps asking for a little longer than that. */
const LOCK_RETRY_FOR = 1.7;
const LOCK_RETRY_EVERY = 0.2;
/** Ignores rapid double-tap Esc right after closing Pause so muscle memory never bounces Pause straight back open. */
const TOUCH_ESC_DEBOUNCE_MS = 250;
/** A burst of fire or a jump press at the moment of death must not land on Run again before the report is read. */
const GAME_OVER_HOLD = 0.8;
/** Radio that has stopped being professional reads warm, so a breaking squad shows on the feed before anyone counts it. */
const COMMS_FEAR: ReadonlySet<CommsKind> = new Set<CommsKind>(['fear', 'panic', 'surrender', 'squadGone']);

export class Hud implements HudSystem {
  readonly state = new HudState();
  readonly settings: Settings = loadSettings();
  readonly performance: PerformanceGuide;
  readonly report: RunReport;
  readonly screens: Screens;

  private root: HTMLElement;
  private hud: HTMLElement;
  private vitals: Vitals;
  private arms: Arms;
  private tach: Tach;
  private tally: Tally;
  private combo: Combo;
  private perks: Perks;
  private callIns: CallIns;
  private feedLane: KillFeed;
  private styleLane: StyleLane;
  private comms: CommsFeed;
  private sonar: SonarChip;
  private tagHud: TagHud;
  private crosshair: Crosshair;
  private callouts: Callout;
  private holdRing = new HoldRing();
  private worldLayer: WorldLayer;
  private bubbles: Bubbles;
  private grenadeWarn: GrenadeWarn;
  private instinctHud: InstinctHud;
  private voices: ChatterVoices;
  /** This profile's heard chatter rows (null without storage). */
  private readonly heardRows = heardRows();
  private boss: BossBar;
  private bannerLanes: Banner;
  private scope: Scope;
  private seekLine: SeekLine;
  private targeting: Targeting;
  private lowFrame: LowFrame;
  private debug: DebugOverlays;
  private minimap: Minimap;
  private compass: Compass;
  private scoreboard: Scoreboard;
  private stragglers: Stragglers;
  private flythrough: Flythrough;
  /** The contractor in the helicopter, behind the first menu screens. `?menubg=map` puts the flythrough back. */
  readonly backdrop: MenuBackdrop;
  private nowPlaying = new NowPlaying();
  /** The Outpost's enemy has things to say. Null everywhere else. */
  private commander: CommanderHud | null;
  /** Outpost Defense's credits and shops. Null on every other contract. */
  private defense: DefenseHud | null;
  /** The Crucible shop's credits, where this page's Crucible sells its guns. */
  private shop: ShopHud | null;

  private seatPanel: SeatPanel | null = null;
  private pickupPoints: MinimapPoint[] = [];
  private deathClock = 0;
  private contractDone = false;
  /** Endless Humans, alone: the Commander is dead, so the contract is fulfilled whatever comes after (ui/commander/overtime.ts). */
  private won = false;
  /** The Overtime form is up and unanswered. */
  private offering = false;
  /** The round an Overtime run ended on by the contractor's death, for the end screen. 0: it did not. */
  private overtimeEnd = 0;
  /** Overtime was accepted on this run, or a dev jump started the run in it. */
  private overtime = false;
  private pauseGuard = 0;
  private lockClock = 0;
  private lockRetry = 0;
  private lockAfter: 'run' | 'resume' | null = null;
  private lockRetryOnReject = true;
  private lockFailSeen = 0;
  /** True while an external modal overlay (PvP loadout, field terminals) owns the cursor so lost lock never opens Pause behind it. */
  private externalModal = false;
  /** True while the last frame saw the lock, so any way of losing it can be noticed. */
  private lockHeld = false;
  private lockEverHeld = false;
  /**
   * Esc backed out of the pause menu or a shop, but the browser will not hand the mouse back without a click or a key: the menu
   * is gone and the run waits under a one-line prompt for the next click or key, which takes the mouse back. Esc there opens
   * the pause menu again after a short debounce. `touchArmed` keeps the press that got here from also answering it.
   */
  private touching = false;
  private touchArmed = false;
  private touchAt = -Infinity;
  private touchTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly touchHint: HTMLElement;
  private readonly curtain = div('curtain', span('touch-t', 'Restoring the premises'));

  constructor(private readonly ctx: Ctx) {
    // The renderer already resolved the stored preset or the first-run fallback.
    this.settings.quality = ctx.render?.qualityLevel ?? this.settings.quality;
    this.performance = new PerformanceGuide(ctx, this.settings);
    this.report = new RunReport(ctx);
    this.root = document.getElementById('ui') ?? document.body.appendChild(div());
    this.root.classList.add('op');

    this.worldLayer = new WorldLayer(ctx);
    this.bubbles = new Bubbles(ctx);
    this.grenadeWarn = new GrenadeWarn(ctx);
    this.instinctHud = new InstinctHud(ctx);
    this.voices = new ChatterVoices(ctx, this.settings);
    this.stragglers = new Stragglers(this.worldLayer);
    this.vitals = new Vitals(ctx);
    this.arms = new Arms(ctx);
    this.tach = new Tach();
    this.tally = new Tally();
    this.combo = new Combo();
    this.perks = new Perks();
    this.callIns = new CallIns(ctx);
    this.feedLane = new KillFeed();
    this.styleLane = new StyleLane();
    this.comms = new CommsFeed();
    this.sonar = new SonarChip(ctx);
    this.tagHud = new TagHud(ctx);
    this.crosshair = new Crosshair(ctx);
    this.crosshair.el.append(this.holdRing.el);
    this.callouts = new Callout();
    this.boss = new BossBar();
    this.bannerLanes = new Banner();
    this.scope = new Scope(ctx, this.settings);
    this.seekLine = new SeekLine(ctx);
    this.targeting = new Targeting(ctx);
    this.lowFrame = new LowFrame();
    this.debug = new DebugOverlays(ctx);
    this.minimap = new Minimap(ctx, this.worldLayer);
    this.compass = new Compass(ctx, this.worldLayer);
    this.scoreboard = new Scoreboard(this.report);
    this.commander = ACTIVE.def.ai === 'outpost' && !ACTIVE.def.noCommander && MISSION_ID !== 'outpost' ? new CommanderHud(ctx, this.settings) : null;
    this.defense = ACTIVE.def.economy ? new DefenseHud(ctx) : null;
    this.shop = SHOP_ON ? new ShopHud(ctx) : null;
    // A mission has an ending of its own to get through after he falls.
    if (this.commander) {
      this.commander.onFulfilled = () => { if (!MISSION_ID) this.fulfilled(); };
      this.commander.onOffer = () => this.offerOvertime();
    }

    // Top-center status tags: version on public builds, CHEATS while cheats are on (core/cheats.ts).
    const cheatTag = div('hud-tag hud-cheats', 'CHEATS');
    cheatTag.classList.toggle('on', cheatsOn());
    onCheats(on => cheatTag.classList.toggle('on', on));
    const demoTag = IS_DEMO ? div('hud-tag hud-demo on', PUBLIC_VERSION) : null;
    const hudTags = div('hud-tags', demoTag, cheatTag);
    // Tag every HUD widget with its visibility group so players can hide individual parts or the entire HUD.
    const tagPart = (el: HTMLElement | undefined, part: string) => { if (el) el.dataset.hudPart = part; };
    tagPart(this.crosshair.el, 'crosshair');
    tagPart(this.callouts.el, 'crosshair');
    tagPart(this.vitals.el, 'vitals');
    tagPart(this.lowFrame.el, 'vitals');
    tagPart(this.tach.el, 'vitals');
    tagPart(this.arms.el, 'weapons');
    tagPart(this.callIns.el, 'weapons');
    tagPart(this.perks.el, 'weapons');
    tagPart(this.minimap.el, 'minimap');
    tagPart(this.compass.el, 'minimap');
    tagPart(this.sonar.el, 'minimap');
    tagPart(this.tally.el, 'score');
    tagPart(this.combo.el, 'score');
    tagPart(this.styleLane.el, 'score');
    tagPart(this.boss.el, 'score');
    tagPart(this.bannerLanes.el, 'score');
    tagPart(this.defense?.el, 'score');
    tagPart(this.shop?.el, 'score');
    tagPart(this.commander?.el, 'score');
    tagPart(this.feedLane.el, 'feeds');
    tagPart(this.comms.el, 'feeds');
    tagPart(this.worldLayer.el, 'markers');
    tagPart(this.tagHud.el, 'markers');
    tagPart(this.bubbles.el, 'markers');
    tagPart(this.defense?.ring, 'markers');

    this.hud = div('hud',
      this.lowFrame.el,
      this.instinctHud.el,
      this.worldLayer.el,
      this.tagHud.el,
      this.bubbles.el,
      this.grenadeWarn.el,
      this.scope.el,
      this.seekLine.el,
      this.targeting.el,
      this.crosshair.el,
      this.callouts.el,
      this.defense?.ring,
      div('col-left',
        this.tally.el,
        this.defense?.el,
        this.shop?.el,
        this.perks.el,
        div('fill'),
        this.comms.el,
        this.sonar.el,
        this.callIns.el,
        this.vitals.el,
      ),
      div('col-right',
        this.minimap.el,
        this.feedLane.el,
        this.combo.el,
        this.styleLane.el,
        div('fill'),
        this.arms.el,
      ),
      this.compass.el,
      this.tach.el,
      this.boss.el,
      this.bannerLanes.el,
      this.scoreboard.el,
      this.commander?.el,
      this.debug.el,
      hudTags,
    );
    this.hud.style.display = 'none';
    this.applyHudSettings(this.settings);
    this.root.append(this.hud);

    this.flythrough = new Flythrough(ctx);
    this.backdrop = new MenuBackdrop(ctx);
    this.screens = new Screens(ctx, this, this.settings);
    this.root.append(this.screens.el);
    // Last, so the track name shows over the menu as well as the HUD.
    this.root.append(this.nowPlaying.el);
    this.screens.show('loading');
    this.touchHint = div('touch-hint', span('touch-t', 'Click or press any key to resume'), span('touch-s', 'Esc: pause menu'));
    this.touchHint.style.display = 'none';
    this.root.append(this.touchHint, this.curtain);

    addEventListener('resize', this.onResize);
    // Capture so the key that dismisses touchHint (e.g. Space, W, Escape) never leaks into Input on frame 1.
    addEventListener('keydown', e => {
      if (!this.touching || !this.touchArmed || e.repeat) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') {
        if (performance.now() - this.touchAt < TOUCH_ESC_DEBOUNCE_MS) return;
        this.endTouch();
        this.screens.show('pause');
        return;
      }
      this.pauseGuard = 2;
      this.ctx.input.endFrame?.();
      this.endTouch();
      this.requestLock('resume', true);
    }, true);
    // A click, not a mousedown: by the time the run is back the button is up, so the click cannot fire too.
    addEventListener('click', () => {
      if (!this.touching || !this.touchArmed) return;
      this.pauseGuard = 2;
      this.ctx.input.endFrame?.();
      this.endTouch();
      this.requestLock('resume', true);
    });
    // Production safety net: if the player is in play without pointer lock (no screen, no modal, no lab panel),
    // clicking the canvas always re-locks the pointer so the mouse can never get trapped dead.
    const canvas = document.getElementById('game');
    canvas?.addEventListener('mousedown', e => {
      if (e.button !== 0 || this.touching || this.externalModal) return;
      if (this.screens.name !== 'none' || this.ctx.input.locked) return;
      if (this.game?.state !== 'playing') return;
      if (document.querySelector('.lab-panel.open')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.ctx.input.requestLock?.();
    });
  }

  /** Game.ts publishes itself on window once systems exist. Sandboxes publish a stand-in the same way. */
  get game(): GameHost | null {
    return (window as unknown as { __op2?: { game?: GameHost } }).__op2?.game ?? null;
  }

  private onResize = (): void => {
    this.worldLayer.measure();
    this.instinctHud.measure();
    this.tagHud.measure();
    this.minimap.measure();
    this.compass.measure();
    this.bubbles.measure();
    this.crosshair.measure();
  };

  private readonly readPickupsBound = (): readonly MinimapPoint[] => this.readPickups();

  init(): void {
    const { events } = this.ctx;
    events.on('game:state', e => this.onState(e.from, e.to));
    events.on('run:start', () => this.onRunStart());
    events.on('player:damaged', e => {
      this.vitals.hit(e.amount);
      this.crosshair.damaged(e.amount, e.from);
    });
    events.on('player:died', () => this.onDeath());
    events.on('campaign:complete', () => this.fulfilled());
    events.on('commander:fulfilled', () => { if (!MISSION_ID && !this.ctx.coop?.world) this.won = true; });
    events.on('overtime:entered', () => { this.overtime = true; });
    // A bayonet's stab or charge is no shot to bloom the crosshair (weapons/bayonet.ts).
    events.on('weapon:fired', f => { if (!bladeNotShot(f)) this.crosshair.fired(); });
    events.on('weapon:unlocked', e => {
      this.arms.unlocked(e.weapon);
      this.arms.invalidate();
      this.bannerLanes.stamp(WEAPONS[e.weapon].name.toUpperCase(), `slot ${WEAPONS[e.weapon].key} unlocked`, 'var(--hot)');
    });
    events.on('wave:start', e => this.onWaveStart(e.wave, e.total, e.boss));
    events.on('wave:clear', e => this.onWaveClear(e.wave, e.bonus));
    events.on('callin:ready', e => {
      const info = CALLINS[e.id];
      this.bannerLanes.stamp(`${info.name.toUpperCase()} READY`, `press ${this.keyLabel(info.action)}`, info.color);
    });
    events.on('score:gain', e => {
      if (e.reason === 'kill' || e.reason === 'wave') return;
      this.styleLane.push(`+${e.points.toLocaleString('en-US')} ${e.reason}`, undefined);
    });
    events.on('music:track', e => this.nowPlaying.show(e.title, e.original));
    events.on('defense:open', e => this.openDefense(e.screen));
    events.on('shop:open', () => this.openDefense('procurement'));
    events.on('dogfight:modal', e => this.setDogfightModal(e.open));
    events.on('badlands:modal', e => this.setDogfightModal(e.open));
    events.on('pvp:modal', e => this.setDogfightModal(e.open, e.resume !== false));
    events.on('badlands:customize_frame', e => this.openFrameFromTerminal(e.onDone));
    events.on('proving:modal', e => this.setTerminalModal(e.open));
    events.on('comms:line', e => {
      const isAlly = e.kind === 'ally' || e.ally === true;
      // A once-ever gag this profile has heard is not shown or played again, whoever picked it (a co-op host who never heard it).
      // The Outpost's scripted channel owns both the captions and the audio. Keep hazard warnings below.
      const fresh = MISSION_ID !== 'outpost' && (isAlly || presentable(e.row)) && this.voices.canSpeak(e) && this.voices.near(e);
      const chatter = isAlly ? 0 : this.settings.chatter;
      let shown = false;
      if (fresh && chatter !== CHATTER_OFF) {
        const color = isAlly ? 'var(--friend)' : COMMS_FEAR.has(e.kind) ? 'var(--amber)' : 'var(--cold)';
        this.comms.push(e.text, color, e.speaker ?? e.squad, e.enemy ?? e.speaker);
        if (chatter === CHATTER_BUBBLES) this.bubbles.say(e, color);
        shown = true;
      }
      const played = fresh && (!isAlly || (e.row !== undefined && e.row >= 0) || Boolean(e.clip)) && this.voices.say(e);
      // Heard only when it reached the player, on the feed or in his ears (new lines first; a once-ever gag spent).
      if (!isAlly && (shown || played)) presented(e.row);
      // A critical warning gets a cue whatever the setting: the player has to act on it.
      if (e.kind === 'flash' && e.enemy) this.bubbles.warn(e.position, 'FLASH INCOMING');
      if (e.kind === 'fakeOut' && e.enemy) this.bubbles.warn(e.position, 'GRENADE', 1.4);
      this.debug.chatter(e);
    });
    events.on('comms:cut', e => {
      this.comms.cut(e.enemy ?? e.speaker, e.at, e.radio);
      this.voices.cut(e.enemy, e.speaker);
      if (e.enemy) this.bubbles.cut(e.enemy, e.at, e.radio);
    });
    applySettings(this.ctx, this.settings);
    applyQuality(this.ctx, this.settings);
  }

  dazzle(amount: number): void {
    this.hud.style.opacity = amount > 0 ? String(1 - amount) : '';
  }

  /** Applies master and per-part HUD visibility toggles from player settings. */
  applyHudSettings(s: Settings): void {
    this.hud.classList.toggle('hud-off', !s.hud);
    this.hud.classList.toggle('hud-no-crosshair', !s.hudCrosshair);
    this.hud.classList.toggle('hud-no-vitals', !s.hudVitals);
    this.hud.classList.toggle('hud-no-weapons', !s.hudWeapons);
    this.hud.classList.toggle('hud-no-minimap', !s.hudMinimap);
    this.hud.classList.toggle('hud-no-score', !s.hudScore);
    this.hud.classList.toggle('hud-no-feeds', !s.hudFeeds);
    this.hud.classList.toggle('hud-no-markers', !s.hudMarkers);
  }

  seat(panel: SeatPanel | null): void {
    this.seatPanel?.el.remove();
    this.seatPanel = panel;
    this.hud.classList.toggle('seated', panel !== null);
    if (panel) this.hud.append(panel.el);
  }

  private keyLabel(action: Parameters<Ctx['input']['isDown']>[0]): string {
    const input = this.ctx.input as unknown as { labelFor?: (a: string) => unknown };
    const label = typeof input.labelFor === 'function' ? input.labelFor(action) : '';
    return typeof label === 'string' ? label : '';
  }

  private onState(_from: GameState, to: GameState): void {
    if (this.performance.atRest(to)) applyQuality(this.ctx, this.settings);
    // The HUD hides for pause too: the stats table must not fight a dimmed copy of itself.
    this.hud.style.display = to === 'playing' ? '' : 'none';
    // The gun must not hang in the flythrough, or over the body on the game over screen.
    const view = this.ctx.render.viewScene;
    if (view instanceof THREE.Object3D) view.visible = to === 'playing' || to === 'paused';
    this.flythrough.active = to === 'menu';
    this.commander?.setPaused(to !== 'playing');
    if (to === 'gameover' || to === 'menu') this.voices.reset();
    if (to === 'playing') {
      this.screens.show('none');
      this.minimap.measure();
      this.compass.measure();
    }
  }

  private onRunStart(): void {
    this.state.read(this.ctx);
    // A checkpoint is the same mission going on, and the bill at the end is for all of it.
    if (this.ctx.campaign?.returning) this.report.killedBy = '';
    else this.report.begin(this.state.highScore, this.state.customRules);
    this.deathClock = 0;
    this.won = this.offering = this.overtime = false;
    this.overtimeEnd = 0;
    this.vitals.reset(this.state);
    this.tach.reset();
    this.tally.reset();
    this.tally.el.style.display = this.ctx.coop?.freeRoam ? 'none' : '';
    if (this.shop) this.shop.el.style.display = this.ctx.coop?.freeRoam ? 'none' : '';
    if (this.defense) this.defense.el.style.display = this.ctx.coop?.freeRoam ? 'none' : '';
    this.combo.reset();
    this.perks.reset();
    this.feedLane.clear();
    this.styleLane.clear();
    this.comms.clear();
    this.bubbles.reset();
    this.voices.reset();
    this.sonar.reset();
    this.tagHud.reset();
    this.crosshair.reset();
    this.worldLayer.reset();
    this.instinctHud.reset();
    this.boss.reset();
    this.bannerLanes.reset();
    this.minimap.reset();
    this.stragglers.reset();
    this.arms.invalidate();
    this.callIns.reset();
    this.scoreboard.setHeld(false);
    this.commander?.reset();
  }

  private onWaveStart(wave: number, total: number, boss: boolean): void {
    if (isOvertimeRound(ACTIVE.def.id, wave)) {
      const band = overtimeBanner(wave, total);
      this.bannerLanes.showBand(boss || band.boss ? 'boss' : 'hard', band.title, band.sub);
      return;
    }
    const hard = wave >= 10;
    // Co-op: the wave is the host's, and so is the boss the host's rules send (a guest's own saved rules may differ).
    const team = this.ctx.coop?.world?.team;
    const sub = boss ? `${(team ? team.titanWave : isTitanWave(wave, crucibleRules())) ? 'titan' : 'juggernaut'} inbound` : `${total} hostile`;
    this.bannerLanes.showBand(boss ? 'boss' : hard ? 'hard' : 'wave', `WAVE ${wave}`, sub);
  }

  private onWaveClear(wave: number, bonus: number): void {
    this.bannerLanes.showBand('clear', `WAVE ${wave} CLEAR`, bonus > 0 ? `+${bonus.toLocaleString('en-US')}` : '');
  }

  private onDeath(): void {
    if (this.ctx.coop?.world) return;
    // ARBITRATION (PVP): a death is the match's (a 3 s death cam and a respawn, src/pvp/bridge.ts), never the game over
    // screen, and never the death beat's slow motion.
    if (this.ctx.pvp?.active) return;
    if (this.deathClock > 0) return;
    this.deathClock = DEATH_BEAT;
    this.ctx.time.pushScale('hud-death', 0.3, 0.08, 0.2);
    // Endless Humans: once the Commander is dead the contract is fulfilled, and a death after it (in Overtime, or before the
    // form was answered) still keeps the win and the score.
    const end = deathEnding(this.won, this.overtime, ACTIVE.def.id, this.ctx.waves.wave);
    if (end.contractDone) this.contractDone = true;
    if (end.overtimeRound > 0) {
      const round = end.overtimeRound;
      this.overtimeEnd = round;
      const band = overtimeEndedBand(round);
      this.bannerLanes.showBand('dead', band.title, band.sub);
      this.ctx.events.emit('overtime:ended', { round, how: 'died' });
      return;
    }
    this.bannerLanes.showBand('dead', 'DEAD', this.report.killedBy ? `killed by ${this.killerName(this.report.killedBy)}` : '');
  }

  /**
   * The handover has been read: the Council's form goes up over the run, which waits under it as under the shop. Alone only
   * (overtime.ts `offersOvertime`); the co-op team keeps today's ending.
   */
  private offerOvertime(): void {
    const game = this.game;
    // A death in the last second of the handover is already on its way to the end screen, with the win on it.
    if (this.deathClock > 0) return;
    if (!game || (game.state !== 'playing' && game.state !== 'paused')) {
      this.fulfilled();
      return;
    }
    this.offering = true;
    game.setState('paused');
    this.lockAfter = null;
    this.ctx.input.releaseLock?.();
    this.scoreboard.setHeld(false);
    this.screens.show('overtime');
    // A player tapping E through the handover must not answer the form with the same finger.
    this.screens.holdInput(FORM_HOLD);
    this.ctx.events.emit('overtime:offered', {});
  }

  /** The form's answer. Accept: the 60 s break and then round 11. Clock out: the run ends as it did before Overtime. */
  answerOvertime(accepted: boolean): void {
    if (!this.offering) return;
    this.offering = false;
    const host = { events: this.ctx.events, waves: this.ctx.waves as unknown as OvertimeLoop };
    if (accepted) {
      this.overtime = true;
      acceptOvertime(host, null);
      if (!this.resume()) this.game?.setState('playing');
      return;
    }
    clockOut(host, null);
    // The ending runs live, as it always has: a short beat under the band, then the end screen.
    this.screens.show('none');
    this.game?.setState('playing');
    this.fulfilled();
  }

  /** The Commander is dead and the Council has signed it off. The run ends the way a death does, with a better headline. */
  private fulfilled(): void {
    // Co-op: a run only ever ends on the team's board (net/team.ts `finish`), never on the solo screens, and the world stays
    // live. The host says the contract is fulfilled; a mission's win reaches the team from `campaign:complete` itself.
    const coop = this.ctx.coop;
    if (coop?.world) {
      if (coop.hosting && !MISSION_ID) coop.world.team.finish('fulfilled');
      return;
    }
    if (this.deathClock > 0) return;
    this.contractDone = true;
    // A mission has already faded out on its own ending, and has a screen of its own to say so.
    this.deathClock = MISSION_ID ? MISSION_BEAT : FULFILLED_BEAT;
    if (!MISSION_ID) this.bannerLanes.showBand('clear', 'CONTRACT FULFILLED', '');
  }

  killerName(source: string): string {
    return sourceName(source).toLowerCase();
  }

  // --- Flow ----------------------------------------------------------------------------------------------------

  /** From a real click on Play or Run again. Starts immediately; the lock lands a moment later. */
  startRun(): void {
    const game = this.game;
    if (!game) return;
    this.ctx.audio.unlock?.();
    this.endTouch();
    this.externalModal = false;
    this.screens.show('none');
    // The press that chose this button must not also jump or fire on the first frame of the run.
    this.ctx.input.endFrame?.();
    this.requestLock('run', true);
    // Before the reset, so the score, the HUD and the waves all start the run on the same rules.
    refreshRules();
    game.newRun();
    this.pauseGuard = 2;
  }

  /** From the pause menu in a mission. The mouse comes back the way it does for a new run. */
  restartCheckpoint(): void {
    this.ctx.audio.unlock?.();
    this.endTouch();
    this.externalModal = false;
    this.screens.show('none');
    this.ctx.input.endFrame?.();
    this.requestLock('run', true);
    // Co-op: the host's alone, and the whole team goes back with it and is told (net/team.ts).
    const team = this.ctx.coop?.world?.team;
    if (team) team.restartCheckpoint();
    else this.ctx.campaign.restart();
    this.pauseGuard = 2;
  }

  /**
   * From Resume or Esc/Close out of a pause/shop/modal screen. Closes the menu immediately and requests pointer lock.
   * `fromGesture` is true when triggered by a click or non-Esc key (which can wait out Chrome's ~1.25 s post-Esc cooldown),
   * and false when triggered by Esc/non-gesture (where a browser refusal drops straight to the one-line click/key prompt).
   */
  resume(fromGesture = false): boolean {
    const game = this.game;
    if (!game || game.state !== 'paused') return false;
    this.pauseGuard = 2;
    this.externalModal = false;
    this.ctx.input.endFrame?.();
    // Always close the menu immediately so Esc or Resume never leaves a pause/shop screen stuck open.
    this.screens.show('none');
    // Chrome and Firefox do not count Esc as a gesture, and after the player's own Esc they want one to take the mouse back.
    // A lock the page let go itself (a shop opened with E) can come back without one on Chrome; on Firefox an immediate rejection
    // drops cleanly to `awaitTouch()` on the very next frame.
    if (!fromGesture && this.lockEverHeld && navigator.userActivation?.isActive === false && this.ctx.input.relockFree !== true) {
      this.awaitTouch();
      return true;
    }
    this.requestLock('resume', fromGesture);
    return true;
  }

  /**
   * There are buildings here to put back, and they are this player's alone: what breaks is not shared in co-op yet, and a
   * mission breaks some of its own on the way.
   */
  get canResetDestruction(): boolean {
    const { coop, pvp, world } = this.ctx;
    return !coop && !pvp?.active && !MISSION_ID && world.restorable === true;
  }

  /** "Reset destruction": the map as it was built and the run as it is. One long frame, behind a curtain. */
  resetDestruction(): void {
    if (!this.canResetDestruction) return;
    const { style } = this.curtain;
    style.transition = 'none';
    style.opacity = '1';
    this.resume(true);
    // The curtain has to be on the screen before the frame that takes the time.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      this.ctx.world.restore!();
      style.transition = 'opacity .6s .1s';
      style.opacity = '0';
    }));
  }

  /** The menu goes and the run waits for a click or a key (see `touching`). */
  private awaitTouch(): void {
    this.lockAfter = null;
    this.touching = true;
    this.touchArmed = false;
    this.touchAt = performance.now();
    if (this.touchTimer !== null) clearTimeout(this.touchTimer);
    this.touchTimer = setTimeout(() => {
      this.touchTimer = null;
      if (this.touching) this.touchArmed = true;
    }, 0);
    this.screens.show('none');
    this.touchHint.style.display = '';
  }

  private endTouch(): void {
    if (this.touchTimer !== null) {
      clearTimeout(this.touchTimer);
      this.touchTimer = null;
    }
    this.touching = this.touchArmed = false;
    this.touchHint.style.display = 'none';
  }

  /** Outpost Defense's loadout or a shop: the run waits under it, as under pause, and Resume brings it back. */
  private openDefense(screen: 'loadout' | ShopId | 'procurement'): void {
    // Co-op: each player's own shops and loadout, and none of them pauses (setState keeps a co-op world live).
    if (this.ctx.coop && !this.ctx.coop.world) return;
    const game = this.game;
    if (!game || this.deathClock > 0 || (game.state !== 'playing' && game.state !== 'paused')) return;
    game.setState('paused');
    this.lockAfter = null;
    this.lockHeld = false;
    this.externalModal = false;
    this.endTouch();
    this.ctx.input.releaseLock?.();
    this.scoreboard.setHeld(false);
    if (screen === 'loadout' || screen === 'procurement') this.screens.show(screen);
    else this.screens.shop(screen);
  }

  private setDogfightModal(open: boolean, shouldResume = true): void {
    const game = this.game;
    if (!game || this.deathClock > 0) return;
    if (open) {
      if (game.state !== 'playing' && game.state !== 'paused') return;
      this.externalModal = true;
      game.setState('paused');
      this.lockAfter = null;
      this.lockHeld = false;
      this.endTouch();
      this.ctx.input.releaseLock?.();
      this.scoreboard.setHeld(false);
      this.screens.show('none');
    } else {
      this.externalModal = false;
      if (shouldResume && game.state === 'paused') this.resume(false);
    }
  }

  /**
   * The Sandbox's terminals (src/proving): the mouse is let go for the menu and the run goes on under it (the world keeps moving;
   * the terminal itself keeps the player's keys and clicks away from the game). Closing takes the mouse back, as Resume does.
   */
  private setTerminalModal(open: boolean): void {
    const game = this.game;
    if (!game || this.deathClock > 0 || game.state !== 'playing') return;
    if (open) {
      this.lockAfter = null;
      this.lockHeld = false;
      this.ctx.input.releaseLock?.();
      this.scoreboard.setHeld(false);
    } else {
      this.requestLock('resume');
    }
  }

  private openFrameFromTerminal(onDone: () => void): void {
    const game = this.game;
    if (!game || this.deathClock > 0) return;
    if (game.state !== 'playing' && game.state !== 'paused') return;
    game.setState('paused');
    this.lockAfter = null;
    this.lockHeld = false;
    this.externalModal = false;
    this.endTouch();
    this.ctx.input.releaseLock?.();
    this.scoreboard.setHeld(false);
    this.screens.showAside('frame', onDone);
  }

  pause(): void {
    const game = this.game;
    // The death beat is already on its way to the game over screen, and external modals own the cursor themselves.
    if (!game || game.state !== 'playing' || this.deathClock > 0 || this.externalModal) return;
    this.lockAfter = null;
    this.lockHeld = false;
    this.endTouch();
    game.setState('paused');
    this.ctx.input.endFrame?.();
    this.ctx.input.releaseLock?.();
    this.scoreboard.setHeld(false);
    this.screens.show('pause');
  }

  quitToMenu(): void {
    this.lockAfter = null;
    this.lockHeld = false;
    this.externalModal = false;
    this.endTouch();
    this.voices.reset();
    this.ctx.input.releaseLock?.();
    // Co-op lands back in its lobby: the host ends the match for everyone, a guest steps out while the others play on.
    const room = this.ctx.coop?.leave(true) ?? null;
    this.game?.clearRun();
    this.ctx.coop = undefined;
    this.game?.setState('menu');
    this.screens.show('menu');
    if (room) this.screens.coopEnded('', room);
  }

  /** Co-op's own HUD (net/coopHud.ts) goes in with the rest, and hides with it. */
  mount(el: HTMLElement): void {
    this.hud.append(el);
  }

  commanderPages(pages: Page[], done?: () => void): void {
    this.commander?.say(pages, done);
  }

  commanderTheatre(b: TheatreBreak): void {
    this.commander?.theatre(b);
  }

  /**
   * Co-op: the run is over and the team's board is up (net/coopHud.ts). It goes over everything, the mouse is let go for its
   * buttons, and the world stays live under it: the co-op "paused" state releases controls and never stops the clock. No solo
   * ending can follow it.
   */
  teamBoard(el: HTMLElement): void {
    const game = this.game;
    this.root.append(el);
    this.deathClock = 0;
    this.contractDone = false;
    this.ctx.time.popScale('hud-death');
    this.lockAfter = null;
    this.lockHeld = false;
    this.externalModal = false;
    this.endTouch();
    if (game?.state === 'playing') game.setState('paused');
    this.ctx.input.releaseLock?.();
    this.scoreboard.setHeld(false);
    this.screens.show('none');
  }

  private requestLock(after: 'run' | 'resume', retry = true): void {
    this.lockAfter = after;
    this.lockRetryOnReject = retry;
    this.lockClock = LOCK_RETRY_FOR;
    this.lockRetry = LOCK_RETRY_EVERY;
    this.lockFailSeen = this.ctx.input.lockFailures ?? 0;
    this.ctx.input.requestLock?.();
  }

  private updateLock(dt: number): void {
    const { input } = this.ctx;
    const game = this.game;
    if (input.locked === true) {
      this.lockHeld = this.lockEverHeld = true;
      if (this.touching) this.endTouch();
      if (this.lockAfter === 'resume') game?.setState('playing');
      this.lockAfter = null;
      // A request still in flight when the player paused lands here, and a pause screen with no cursor is a trap.
      if (game && game.state !== 'playing') input.releaseLock?.();
      return;
    }
    if (this.lockHeld) {
      // Esc, Alt-Tab, a closed laptop: however the mouse went, the run stops.
      this.lockHeld = false;
      if (!this.externalModal) this.pause();
    }
    if (!this.lockAfter) return;
    const failNow = input.lockFailures ?? 0;
    const rejected = failNow !== this.lockFailSeen;
    if (rejected) this.lockFailSeen = failNow;
    // When Esc/modal closed a menu and the browser refused the lock (e.g. Firefox non-gesture Esc or Chrome cooldown),
    // show the one-line click/key prompt on the very next frame instead of freezing for 1.7 s.
    if (rejected && this.lockAfter === 'resume' && !this.lockRetryOnReject) {
      this.lockAfter = null;
      if (this.lockEverHeld) this.awaitTouch();
      else game?.setState('playing');
      return;
    }
    this.lockClock -= dt;
    this.lockRetry -= dt;
    if (this.lockClock <= 0) {
      const after = this.lockAfter;
      this.lockAfter = null;
      // A browser that will not hand over the mouse at all still gets a game; clicking the canvas re-locks anytime.
      if (!this.lockEverHeld) {
        if (after === 'resume') game?.setState('playing');
      } else {
        // Refused (Chrome's cooldown just after an Esc, or no gesture): wait for the next click or key rather than leave a menu up.
        if (after === 'run') this.pause();
        this.awaitTouch();
      }
      return;
    }
    if (this.lockRetry <= 0) {
      this.lockRetry = LOCK_RETRY_EVERY;
      input.requestLock?.();
    }
  }

  private updateDeath(dt: number): void {
    if (this.deathClock <= 0) return;
    this.deathClock -= dt;
    if (this.deathClock > 0) return;
    const game = this.game;
    this.ctx.time.popScale('hud-death');
    // A mission brings the player back at a checkpoint, and Endless War redeploys at FOB Vanguard while the FOB Core stands.
    if (this.ctx.campaign?.redeploy()) return;
    if ((this.ctx.waves as { redeploy?: () => boolean } | undefined)?.redeploy?.()) return;
    this.lockAfter = null;
    this.lockHeld = false;
    this.externalModal = false;
    this.endTouch();
    this.ctx.input.releaseLock?.();
    this.ctx.events.emit('run:end', { score: this.report.score, wave: this.report.wave, kills: this.report.kills });
    game?.setState('gameover');
    this.screens.show(this.contractDone && MISSION_ID ? 'complete' : 'gameover');
    this.screens.holdInput(GAME_OVER_HOLD);
    if (this.contractDone) {
      const by = this.screens.el.querySelector('.go-by');
      if (by) by.textContent = this.overtimeEnd > 0 ? overtimeEndedLine(this.overtimeEnd) : 'Contract fulfilled';
      this.contractDone = false;
    }
  }

  // --- Frame ---------------------------------------------------------------------------------------------------

  update(): void {
    const ctx = this.ctx;
    const dt = ctx.time.realDt;
    // Rows heard inside the write window reach storage once it has passed.
    this.heardRows?.update(dt);
    const game = this.game;
    const playing = game?.state === 'playing';

    this.updateBackdrop(dt, game?.state);
    this.flythrough.update(dt);
    this.screens.update(dt);
    this.updateLock(dt);
    // The prompt answers presses from the next frame on, and lapses if anything else took over (a death, a screen, the run back).
    if (this.touching) {
      if (game?.state !== 'paused' || this.screens.name !== 'none') this.endTouch();
      else this.touchArmed = true;
    }

    const input = ctx.input;
    if (input.pressed?.('debugFps') === true) this.debug.toggleFps();
    if (input.pressed?.('debugOverlay') === true) this.debug.toggleInfo();

    if (this.pauseGuard > 0) this.pauseGuard--;
    else if (playing && input.pressed?.('pause') === true) this.pause();

    if (game && game.state !== 'playing' && game.state !== 'paused') return;

    const s = this.state;
    if (!playing) {
      this.voices.update(dt, true);
      this.debug.update(s, dt);
      this.updateDeath(dt);
      return;
    }

    const camera = ctx.render.camera;
    // CameraRig updates the camera's world matrix right before the HUD during play; refresh only if stale.
    if (camera instanceof THREE.Camera && (ctx.time.paused || camera.matrixWorldNeedsUpdate)) camera.updateMatrixWorld();

    s.read(ctx);
    this.report.sample(dt, s.speed, s.multiplier, s.score, s.kills, s.wave);
    if (MISSION_ID) this.report.mission(ctx.campaign.runner?.beat?.title ?? '', ctx.campaign.runner?.deaths ?? 0);

    this.vitals.update(s, dt);
    this.arms.update(s, dt);
    this.tach.update(s, dt);
    this.tally.update(s, dt, this.overtime);
    // The Sandbox: no wave box until Wave Control starts waves (enemies/provingWaves.ts).
    if (PROVING) this.tally.showWaves((ctx.waves as { active?: boolean }).active === true);
    this.combo.update(s, dt);
    this.perks.update(s, dt);
    this.callIns.update(s, dt);
    // PvP can borrow an Outpost map. Its contract intro would otherwise play over the match.
    if (!this.ctx.pvp?.active) this.commander?.update(dt);
    this.feedLane.update(dt);
    this.styleLane.update(dt);
    this.comms.update(dt);
    this.sonar.update(s);
    this.crosshair.update(s, dt, this.combo.tier);
    this.holdRing.update(dt);
    this.seatPanel?.update();
    this.worldLayer.updateReveal(
      input.pressed?.('showMarkers') === true,
      input.isDown?.('showMarkers') === true,
      input.released?.('showMarkers') === true,
      dt,
    );
    this.worldLayer.update(dt);
    this.instinctHud.update(dt);
    this.tagHud.update();
    this.compass.update();
    this.bubbles.update(dt);
    this.grenadeWarn.update(true);
    this.voices.update(dt, false);
    this.boss.update(s, dt);
    this.commander?.nameBoss(this.boss.el);
    if (!ctx.coop?.freeRoam) {
      this.defense?.update();
      this.shop?.update();
    }
    this.bannerLanes.update(dt);
    this.scope.update(s, dt);
    this.seekLine.update();
    this.targeting.update(s, dt);
    this.lowFrame.update(s);
    this.debug.update(s, dt);
    const seen = s.enemies;
    if (this.commander) s.enemies = this.commander.radar(seen);
    this.minimap.update(s, dt, this.readPickupsBound);
    s.enemies = seen;
    // The Outpost mission marks just the squads blocking the current objective.
    if (MISSION_ID !== 'outpost') this.stragglers.update(s);
    this.scoreboard.update(input.isDown?.('scoreboard') === true, dt);
    this.updateDeath(dt);
  }

  prefetchMenu(): (() => Promise<void>) | undefined {
    const mode = backdropMode(MENU_BG, REDUCED_MOTION?.matches ?? false, this.settings.quality);
    if (mode === 'map') return;
    this.backdrop.prefetch();
    return () => this.backdrop.prepare(mode);
  }

  /** The helicopter on the first menu screens, the flythrough on the others, and neither in a run, which frees the helicopter. */
  private updateBackdrop(dt: number, state: GameState | undefined): void {
    if (state === 'playing' && !this.backdrop.built && !this.flythrough.active) return;
    const screen = this.screens.name;
    const menu = state === 'menu' && !this.screens.gunStage.active;
    const heli = menu && HELI_SCREENS.has(screen);
    const mode = backdropMode(MENU_BG, REDUCED_MOTION?.matches ?? false, this.settings.quality);
    // Loops can be armed on a suspended context. A click unlocks playback on browsers that require it.
    this.backdrop.update(dt, heli, mode, heli, screen === 'splash' ? 'splash' : 'menu');
    this.flythrough.active = menu && !(heli && mode !== 'map');
    if (state === 'playing' && this.backdrop.built) this.backdrop.dispose();
  }

  private readPickups(): readonly MinimapPoint[] {
    const out = this.pickupPoints;
    const source = (this.ctx.progression as unknown as PickupSource).pickups;
    if (!Array.isArray(source)) {
      out.length = 0;
      return out;
    }
    let n = 0;
    for (const p of source) {
      if (p.active === false || p.source === 'stash') continue;
      const point = out[n] ?? (out[n] = { x: 0, y: 0, z: 0, color: '', icon: 'powerup' });
      point.x = p.position.x;
      point.y = p.position.y;
      point.z = p.position.z;
      point.color = pickupColor(p.kind);
      point.icon = pickupIcon(p.kind);
      n++;
    }
    out.length = n;
    return out;
  }

  reset(): void {
    // Game.newRun resets every system before emitting run:start, which is where this HUD does its clearing.
  }

  // --- HudSystem -----------------------------------------------------------------------------------------------

  performanceSample(sample: FrameSample): void {
    const notice = this.performance.record(sample);
    if (notice) this.feed(notice, 'var(--amber)');
  }

  banner(text: string, subtext?: string, color?: string): void {
    if (/^WAVE\b/.test(text)) this.bannerLanes.showBand('wave', text, subtext, color);
    else this.bannerLanes.stamp(text, subtext, color);
  }

  feed(text: string, color?: string): void {
    this.feedLane.push(text, color);
  }

  hitMarker(kind: HitKind): void {
    if (!this.seatPanel?.hit?.(kind)) this.crosshair.hit(kind);
  }

  hold(fill: number): void {
    this.holdRing.ask(fill);
  }

  callout(text: string, tone?: 'gold' | 'bad'): void {
    this.callouts.show(text, tone);
  }

  floatText(position: THREE.Vector3, text: string, color?: string): void {
    this.worldLayer.float(position, text, color);
  }

  marker(position: THREE.Vector3, label: string, color?: string, persistent?: boolean, icon?: MapIcon): () => void {
    return this.worldLayer.marker(position, label, color, persistent, icon);
  }

  follow(target: THREE.Vector3, label: string, color?: string, tag?: boolean, persistent?: boolean, icon?: MapIcon): () => void {
    return this.worldLayer.follow(target, label, color, tag, persistent, icon);
  }

  loading(fraction: number, label: string): void {
    this.screens.loading(fraction, label);
  }

  showScreen(screen: ScreenName): void {
    this.screens.show(screen);
  }

  setInstinct(state: InstinctHudState | null): void {
    this.instinctHud.setState(state);
  }
}

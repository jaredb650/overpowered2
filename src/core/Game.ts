import { startPerformanceReports } from './performanceReports';
import { FrameHealth } from './frameHealth';
import { reportSolo } from './report';
import { createFrameGuard } from './capture';
import { loadingScreen, showLoading } from '../ui/boot';
import type { Crawl } from '../ui/screens/loading';
import { DEV_TOOLS, DevFlags, ON_RANGE } from './devflags';
import { EventBus } from './events';
import { GameTime } from './time';
import { cheatsOn, onCheats } from './cheats';
import { importRetry } from './chunkRetry';
import { clockDue, drawGate, proofSwitches } from './proofmode';
import type { Ctx, GameEvents, GameState, GameSystem } from './contracts';
import type { WeaponId } from './gameplay';
import type { Regroup, Room } from '../net';
import { forgetRoom, handoffUsed, reconnectMatch, resumeFailed, resumedLobby, resumedMatch, roomToRejoin } from '../net/session';
import { diagnostics } from './diagnostics';
import { captureFeedbackFrame } from '../ui/feedback';
import { ACTIVE, PVP } from '../contracts/select';

type Progress = (fraction: number, label: string, crawl?: Crawl) => void;

/**
 * Lets the loading screen paint between boot steps that would otherwise run back to back. A hidden tab never fires
 * animation frames, so a timer backs it up.
 */
const breathe = () => new Promise<void>(done => {
  const timer = setTimeout(done, 40);
  requestAnimationFrame(() => {
    clearTimeout(timer);
    setTimeout(done, 0);
  });
});

export class Game {
  readonly ctx: Ctx;
  state: GameState = 'boot';
  private ordered: GameSystem[] = [];
  private orderedSource: GameSystem[] | null = null;
  private orderedNames: string[] = [];
  private orderedRunners: (() => void)[] = [];
  private fps = 0;
  private deferredCoopInit: GameSystem[] = [];
  private cpuMs = 0;
  private guard = createFrameGuard();
  private readonly runPhysics: () => void;
  private readonly runCamera: () => void;
  private readonly runFx: () => void;
  private readonly runAudio: () => void;
  private readonly runHud: () => void;
  private readonly runCoop: () => void;
  private readonly runPvp: () => void;
  private readonly runSettle: () => void;
  private readonly runRender: () => void;
  private readonly runInput: () => void;
  private readonly runCoopClock: () => void;
  private readonly runFrameDraw: () => void;
  private readonly runFrameStep: () => void;
  /** Test pages only (core/proofmode.ts): decides which frames are drawn. Null on every real player's page. */
  readonly proof = drawGate();

  constructor(ctx: Ctx) {
    this.ctx = ctx;
    ctx.game = this;
    if (diagnostics) {
      for (const event of ['player:died', 'wave:start', 'wave:clear', 'campaign:complete', 'run:end'] as const) {
        ctx.events.on(event, () => diagnostics?.mark(event));
      }
    }
    this.runPhysics = () => this.ctx.physics.step(this.ctx.time.dt);
    this.runCamera = () => this.ctx.camera.update?.();
    this.runFx = () => this.ctx.fx.update?.();
    this.runAudio = () => this.ctx.audio.update?.();
    this.runHud = () => this.ctx.hud.update?.();
    this.runCoop = () => this.ctx.coop?.update();
    this.runPvp = () => this.ctx.pvp?.update();
    this.runSettle = () => this.ctx.render.settle?.();
    this.runRender = () => {
      if (!this.ctx.bulletCam?.draw()) this.ctx.render.render();
      captureFeedbackFrame(this.ctx.render.renderer?.domElement);
    };
    this.runInput = () => this.ctx.input.endFrame?.();
    this.runCoopClock = () => this.ctx.coop?.world?.clock();
    this.runFrameDraw = () => this.frame(true);
    this.runFrameStep = () => this.frame(false);
  }

  /** Update order from docs/DESIGN.md section 4. */
  private frameOrder(): GameSystem[] {
    const c = this.ctx;
    return [
      c.player, c.weapons, c.viewmodel, c.enemies, c.allies ?? {}, c.waves, c.combat, c.world, c.gore, c.progression, c.contracts, c.campaign, c.camera, c.fx, c.audio, c.hud,
    ];
  }

  async init(onProgress: Progress, opensMenu = false): Promise<void> {
    const c = this.ctx;
    const checkGraphics = () => {
      if (c.render.contextLost) throw new Error('WebGL context lost');
    };
    checkGraphics();
    this.ordered = this.frameOrder();
    // Kick off character .bin and atlas PNG fetches + off-thread createImageBitmap early so they overlap with wiring and world build.
    c.characters.prefetch?.();
    const pvpBodies = !c.coop && !!(PVP.quickHost || PVP.server || PVP.room);
    if (pvpBodies) c.characters.prefetch?.(['bailiff']);
    const drawMenu = opensMenu && !this.proof ? c.hud.prefetchMenu?.() : undefined;
    if (diagnostics) {
      diagnostics.info.role = c.pvp?.active ? 'pvp' : c.coop ? c.coop.hosting ? 'host' : 'guest' : 'solo';
      const size = c.render.renderSize?.() ?? c.render.renderer.domElement;
      Object.assign(diagnostics.info, { width: size.width, height: size.height });
    }
    diagnostics?.mark('systems');
    onProgress(BOOT.systems, 'Wiring the systems');
    await breathe();
    for (const sys of [c.render, c.physics, c.input, ...this.ordered]) {
      checkGraphics();
      if (!this.freeRoamSkips(sys)) await sys.init?.(c);
      else this.deferredCoopInit.push(sys);
    }
    diagnostics?.progress('world');
    onProgress(BOOT.world, 'Surveying the site');
    await breathe();
    const plan = c.campaign?.warmup;
    let prepared = false;
    const prepareArmy = async () => {
      checkGraphics();
      if (!plan) onProgress(BOOT.army, 'Waking the army', { to: BOOT.shaders, seconds: 2 });
      diagnostics?.mark('characters');
      await c.characters.load?.();
      // The co-op player is an on-request ally and is absent from the normal enemy cast.
      if (pvpBodies) await c.characters.load(['bailiff']);
      diagnostics?.mark('effects');
      await c.gore.warm?.(breathe);
      if (plan) c.enemies.prepareMap?.();
      // A direct launch can skip every menu idle callback. Prepare the starting kit and melee weapons.
      const weapons = plan?.weapons ?? new Set<WeaponId>([...(c.weapons.owned ?? []), 'fists', 'sword', 'greatsword']);
      for (const id of weapons) {
        await breathe();
        checkGraphics();
        c.viewmodel.warm?.(id);
      }
      prepared = true;
    };
    await c.world.build?.((f, label) => {
      checkGraphics();
      // World's fractions follow its steps, not the clock, and its last step takes the light bake.
      if (f < WORLD_LIGHT_STEP) onProgress(BOOT.world + (f / WORLD_LIGHT_STEP) * (BOOT.light - BOOT.world), label);
      else if (f < 1) onProgress(BOOT.light, label, { to: BOOT.army, seconds: LIGHT_SECONDS });
    }, prepareArmy);
    if (!prepared) await prepareArmy(); // Stand-in worlds may skip the map-ready callback.
    if (plan) onProgress(BOOT.army, 'Preparing the briefing');
    await breathe();
    checkGraphics();
    c.fx.warm?.();
    onProgress(BOOT.shaders, 'Preparing combat effects');
    diagnostics?.progress('shaders');
    await c.render.compileScene?.(true);
    // A real draw uploads the buffers and fills the static shadow cache. Keep it behind
    // the loading screen so a direct deployment doesn't pay for it in the opening shot.
    if (!this.proof) {
      diagnostics?.progress('first-draw');
      c.render.render();
      await breathe();
    }
    // Prepare the cabin alongside the remaining audio work, after the world has had its first draw.
    checkGraphics();
    diagnostics?.progress('menu-warm');
    const menu = drawMenu?.().then(breathe);
    const sounds = async () => {
      if (c.audio.ready) {
        // A stalled decoder must never hold a player or a co-op lobby indefinitely.
        onProgress(BOOT.sounds, 'Preparing sound effects', { to: menu ? BOOT.menu : 0.99, seconds: SOUND_WAIT_MS / 1000 });
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([c.audio.ready, new Promise<void>(done => { timer = setTimeout(done, SOUND_WAIT_MS); })]);
        } catch (error) {
          diagnostics?.warn('audio');
          console.warn('[audio] continuing without sound effects', error);
        } finally {
          clearTimeout(timer);
        }
      }
      if (menu) onProgress(BOOT.menu, 'Boarding the helicopter', { to: 0.99, seconds: 1.5 });
    };
    await Promise.all([sounds(), menu]);
    checkGraphics();
    diagnostics?.mark('connection');
    await c.coop?.init();
    checkGraphics();
    onProgress(1, 'Ready');
  }

  private freeRoamSkips(sys: GameSystem): boolean {
    const c = this.ctx;
    if (!c.coop) return false;
    // The shop and its credits are each player's own, so a world-running mode keeps its contract on every browser.
    // The allies are the host's: it runs them, and guests draw them (net/world.ts).
    // A mission runs on the host; a guest's campaign only draws what the host's mirrors to it (net/mission.ts).
    if ((sys === c.campaign && (c.coop.freeRoam || !c.coop.world)) || (sys === c.allies && (c.coop.freeRoam || !c.coop.hosting))
      || (sys === c.contracts && (c.coop.freeRoam || !c.coop.world))) return true;
    if (c.coop.freeRoam) return sys === c.enemies || sys === c.waves;
    return sys === c.waves && !c.coop.hosting;
  }

  /**
   * ARBITRATION (PVP): a match is on (src/pvp/bridge.ts). Single player's waves, enemies, allies, shop, perks and mission
   * are not run under it: there is nobody to fight but the other players, and nothing left that could ask for slow motion.
   */
  private pvpSkips(sys: GameSystem): boolean {
    const c = this.ctx;
    if (!c.pvp?.active) return false;
    return sys === c.waves || sys === c.enemies || sys === c.allies || sys === c.contracts || sys === c.campaign || sys === c.progression;
  }

  setState(to: GameState): void {
    const from = this.state;
    if (from === to) return;
    this.state = to;
    if (to === 'playing') diagnostics?.progress(to);
    else diagnostics?.mark(to);
    if (this.ctx.coop) this.ctx.coop.localPaused = to !== 'playing';
    // A co-op world and a PVP match are other people's too: the pause menu opens over a world that keeps running.
    this.ctx.time.paused = to !== 'playing' && !(to === 'paused' && (this.ctx.coop || this.ctx.pvp?.active));
    this.ctx.events.emit('game:state', { from, to });
  }

  /** Empties the map, so nothing a run left behind stands frozen in the menu's flythrough. */
  clearRun(): void {
    const c = this.ctx;
    c.time.clearScales();
    for (const sys of this.ordered) if (!this.freeRoamSkips(sys)) sys.reset?.();
    c.render.reset?.();
  }

  /** Starts a fresh run. */
  newRun(): void {
    const c = this.ctx;
    if (!c.coop) reportSolo();
    // A solo run after leaving co-op gets the normal systems, initialized once against the already-built map.
    if (!c.coop && this.deferredCoopInit.length) {
      for (const sys of this.deferredCoopInit) sys.init?.(c);
      this.deferredCoopInit.length = 0;
    }
    c.time.clearScales();
    for (const sys of this.ordered) if (!this.freeRoamSkips(sys)) sys.reset?.();
    c.events.emit('run:start', {});
    // Co-op's load barrier: the host's waves (and directors, which the waves drive) wait until every player is in (net/index.ts `holding`).
    // ARBITRATION (PVP): no waves at all. The other players are the fight.
    if (!c.pvp?.active && (!c.coop || (!c.coop.freeRoam && c.coop.hosting && !c.coop.holding))) c.waves.start?.();
    this.setState('playing');
  }

  /** Rebuilds cached guard names and runners whenever `ordered` is replaced (including in tests). */
  private syncOrderedCache(): void {
    const ordered = this.ordered;
    if (this.orderedSource === ordered && this.orderedNames.length === ordered.length) return;
    this.orderedSource = ordered;
    this.orderedNames.length = ordered.length;
    this.orderedRunners.length = ordered.length;
    for (let i = 0; i < ordered.length; i++) {
      const sys = ordered[i]!;
      this.orderedNames[i] = `system-${i}-${sys.constructor.name}`;
      this.orderedRunners[i] = () => sys.update?.();
    }
  }

  /** One world step. `draw` is false on the extra steps a co-op host takes to catch up on a long frame (time.ts `split`). */
  private frame(draw = true): void {
    const c = this.ctx;
    const pvp = c.pvp?.active === true;
    DevFlags.shared = pvp || !!c.coop;
    const flight = c.bulletCam?.advance();
    if (!flight && (this.state === 'playing' || (this.state === 'paused' && (c.coop || pvp)))) {
      this.syncOrderedCache();
      const ordered = this.ordered;
      const names = this.orderedNames;
      const runners = this.orderedRunners;
      for (let i = 0; i < ordered.length; i++) {
        const sys = ordered[i]!;
        if (this.freeRoamSkips(sys)) continue;
        if (pvp && this.pvpSkips(sys)) continue;
        // A PVP match under its pause menu: the world runs on, the local controls are let go.
        if (pvp && this.state === 'paused' && (sys === c.player || sys === c.weapons || sys === c.viewmodel)) continue;
        // The load barrier holds the host's mission too: its runner opens on the campaign's first update.
        if (sys === c.campaign && c.coop?.hosting && c.coop.holding) continue;
        // Menus release local controls while the room, bodies, world and physics keep ticking.
        if (this.state === 'paused' && c.coop
          && (sys === c.player || sys === c.weapons || sys === c.viewmodel || (!c.coop.world && (sys === c.combat || sys === c.progression)))) continue;
        if (sys === c.gore) this.guard('physics', this.runPhysics);
        this.guard(names[i]!, runners[i]!);
      }
      c.bulletCam?.resolve();
    } else if (!flight) {
      this.guard('camera', this.runCamera);
      this.guard('fx', this.runFx);
      this.guard('audio', this.runAudio);
      this.guard('hud', this.runHud);
    }
    this.guard('coop', this.runCoop);
    // ARBITRATION (PVP): the match's own tick, in every state of the game (a match does not stop for a menu).
    if (c.pvp) this.guard('pvp', this.runPvp);
    // Behind a screen nothing moves but a slow dolly, so a laptop sitting on the menu should not pay for full rate.
    // A screen with a moving picture of its own (the Crucible shop's turning gun) gets the menu's rate.
    const moving = (c.render as { backdrop?: { still: boolean } | null }).backdrop?.still === false;
    // A hidden co-op tab is ticked by a worker (run) and draws nothing: there is nobody to see it.
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (draw && !hidden && (this.state === 'playing' || c.coop || pvp || c.time.frame % (this.state === 'menu' || moving ? 2 : 4) === 0)) {
      // A proof page between its drawn frames: the scene is brought up to date for the game's own reads, and nothing is drawn.
      if (this.proof && !this.proof.due(c.time.realElapsed)) this.guard('settle', this.runSettle);
      else this.guard('render', this.runRender);
    }
    this.guard('input', this.runInput);
  }

  run(): void {
    const measure = this.proof ? undefined : startPerformanceReports(this.ctx);
    const health = !this.proof && this.ctx.hud?.performanceSample ? new FrameHealth() : undefined;
    if (health) document.addEventListener('visibilitychange', () => health.interrupt());
    let frameTime = 0;
    const checkPerformance = () => {
      if (!health) return;
      if (this.state !== 'playing' || document.hidden) return health.interrupt();
      const sample = health.update(this.ctx, frameTime, this.cpuMs);
      if (sample) this.ctx.hud.performanceSample?.(sample);
    };
    let last = performance.now();
    let windowStart = last;
    let frames = 0;
    const step = (now: number) => {
      if (this.ctx.render.contextLost) return;
      const raw = Math.max(0, (now - last) / 1000);
      last = Math.max(last, now);
      const t0 = performance.now();
      // One step, except on a co-op host below 20 fps: its world is everyone's, so a long frame is played out in several steps
      // and drawn once, instead of being clamped (which would run the world slow on every screen). The first step takes the
      // frame's input; `input.endFrame` at the end of each step leaves the later ones only what is still held.
      const steps = this.ctx.time.split(raw, this.cpuMs);
      for (let i = 1; i <= steps; i++) {
        // Co-op: the team's slow-mo, as the host has it, goes onto this screen's clock (net/world/clock.ts).
        this.guard('coop-clock', this.runCoopClock);
        this.ctx.time.tick(raw / steps);
        this.guard('frame', i === steps ? this.runFrameDraw : this.runFrameStep);
      }
      this.cpuMs = performance.now() - t0;
      frameTime = now;
      if (health) this.guard('frame-health', checkPerformance);
      measure?.(now, this.state === 'playing', this.cpuMs);
      frames++;
      if (now - windowStart >= 500) {
        this.fps = (frames * 1000) / (now - windowStart);
        if (diagnostics?.enabled()) {
          const r = this.ctx.render;
          const size = r.renderSize?.() ?? r.renderer.domElement;
          const beat = this.ctx.campaign?.runner?.beat?.id ?? '';
          if (beat !== diagnostics.info.beat && /^[\w-]{0,64}$/.test(beat)) {
            diagnostics.info.beat = beat;
            diagnostics.mark('mission');
          }
          Object.assign(diagnostics.info, { fps: Math.min(2000, Math.round(this.fps)), enemies: this.ctx.enemies.alive?.length ?? 0,
            draws: r.drawCalls?.() ?? 0, quality: r.qualityLevel ?? -1, width: size.width, height: size.height,
            textures: r.renderer.info.memory.textures, geometries: r.renderer.info.memory.geometries });
        }
        windowStart = now;
        frames = 0;
      }
    };
    // Test pages only (core/proofmode.ts): the loop on a timer, so a busy GPU process cannot hold it back. False for a player.
    const clocked = tickOnProofClock(proofSwitches()?.clock ?? 0, step);
    const tick = (now: number) => {
      if (this.ctx.render.contextLost) return;
      requestAnimationFrame(tick);
      if (!clocked) step(now);
    };
    requestAnimationFrame(tick);
    keepTickingWhenHidden(() => !!this.ctx.coop || this.ctx.pvp?.active === true, () => step(performance.now()));
  }

  stats(): Record<string, unknown> {
    const c = this.ctx;
    return {
      fps: Math.round(this.fps),
      cpuMs: Number(this.cpuMs.toFixed(2)),
      state: this.state,
      drawCalls: c.render.drawCalls?.(),
      triangles: c.render.triangles?.(),
      enemies: c.enemies.alive?.length,
    };
  }
}

/**
 * A hidden tab gets no animation frames, and its timers are throttled to once a second. In co-op that would freeze the
 * host's world for everyone (and a guest's body and pose for the others). A dedicated worker's timer is not throttled the
 * same way, and its messages wake the page, so while hidden in co-op the game steps at 30 Hz on them, without drawing.
 * Chosen over silent keep-alive audio (unreliable once the audio context suspends, and the game suspends it when hidden)
 * and over pausing everyone (the friends would sit frozen whenever the host alt-tabs).
 */
const HIDDEN_TICK_MS = 33;
function keepTickingWhenHidden(active: () => boolean, step: () => void): void {
  if (typeof document === 'undefined' || typeof Worker === 'undefined') return;
  let worker: Worker | null = null;
  /** When the last step ended. */
  let stepped = 0;
  const sync = () => {
    const want = document.hidden && active();
    if (want && !worker) {
      try {
        const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${HIDDEN_TICK_MS});`], { type: 'text/javascript' }));
        worker = new Worker(url);
        URL.revokeObjectURL(url);
        worker.onmessage = () => {
          if (!(document.hidden && active())) { sync(); return; }
          // A step that took longer than a tick leaves ticks queued behind it. Taking them all would run steps back to back
          // with no end, and the page would never reach its timers or its network (the match then drops as "lost"). The ones
          // that queued are skipped: the world's clock is the real one, so nothing is lost but the frames.
          if (performance.now() - stepped < HIDDEN_TICK_MS * 0.6) return;
          step();
          stepped = performance.now();
        };
      } catch { worker = null; }
    } else if (!want && worker) {
      worker.terminate();
      worker = null;
    }
  };
  document.addEventListener('visibilitychange', sync);
}

/**
 * A test page's loop clock (core/proofmode.ts): `step` runs `hz` times a second on a worker's timer instead of on animation
 * frames. A hidden tab is left to `keepTickingWhenHidden`, as on a player's page. False when not asked for or not possible.
 */
function tickOnProofClock(hz: number, step: (now: number) => void): boolean {
  if (!(hz > 0) || typeof document === 'undefined' || typeof Worker === 'undefined') return false;
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${1000 / hz});`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    let last = 0;
    worker.onmessage = () => {
      const now = performance.now();
      if (document.hidden || !clockDue(now, last, hz)) return;
      last = now;
      step(now);
    };
    return true;
  } catch {
    return false;
  }
}

/** Where each boot stage starts on the loading bar, sized from measured timings so the bar moves at a steady rate. */
const BOOT = { physics: 0.02, render: 0.06, audio: 0.24, gameplay: 0.27, systems: 0.28, world: 0.44, light: 0.65, army: 0.78, shaders: 0.92, sounds: 0.95, menu: 0.98 };
const SOUND_WAIT_MS = 4000;
/** World's progress value for its light bake, and how long that takes after multi-worker baking. Under load the bar waits at the end. */
const WORLD_LIGHT_STEP = 0.87;
const LIGHT_SECONDS = 1.6;

/**
 * Start imports together but consume each result in construction order. A fast failure can arrive while an earlier
 * system is still loading. Observe it immediately and let the original promise throw when its turn comes.
 */
function preload<T>(load: () => Promise<T>): Promise<T> {
  const ready = importRetry(load);
  void ready.catch(() => {});
  return ready;
}

export async function createCtx(canvas: HTMLCanvasElement, onProgress: Progress = () => {}): Promise<Ctx> {
  // Only game systems are entry points. Static import paths and factory names let tsc catch missing systems at build time.
  const physicsPromise = importRetry(() => import('../physics/Physics')).then(({ Physics }) => Physics.create());
  const renderer = preload(() => import('../render'));
  const inputs = preload(() => import('../input'));
  const audio = preload(() => import('../audio'));
  const fx = preload(() => import('../fx'));
  const world = preload(() => import('../world'));
  const characters = preload(() => import('../characters'));
  const gore = preload(() => import('../gore'));
  const player = preload(() => import('../player'));
  const weapons = preload(() => import('../weapons'));
  const viewmodels = preload(() => import('../weapons/viewmodels'));
  const enemies = preload(() => import('../enemies'));
  const allies = preload(() => import('../allies'));
  const progression = preload(() => import('../progression'));
  const contracts = preload(() => import('../contracts'));
  const ui = preload(() => import('../ui'));
  const campaign = preload(() => import('../campaign'));
  const coopPromise = resumedLobby && resumedMatch ? preload(() => import('../net')) : null;

  diagnostics?.mark('physics');
  onProgress(BOOT.physics, 'Loading the engine');
  const painted = breathe().then(() => onProgress(BOOT.render, 'Mixing materials'));
  const [physics, render, input] = await Promise.all([
    physicsPromise,
    painted.then(async () => (await renderer).createRenderSystem(canvas)),
    painted.then(async () => (await inputs).createInput(canvas)),
  ]);
  const ctx = {
    time: new GameTime(),
    events: new EventBus<GameEvents>(),
    physics,
    render,
    input,
  } as unknown as Ctx;

  if (render.contextLost) throw new Error('WebGL context lost');
  onProgress(BOOT.audio, 'Tuning the mix');
  ctx.audio = (await audio).createAudio(ctx);
  ctx.fx = (await fx).createFx(ctx);
  ctx.world = await (await world).createWorld(ctx);
  ctx.characters = (await characters).createCharacterLibrary(ctx);
  ctx.gore = (await gore).createGoreSystem(ctx);

  diagnostics?.mark('armoury');
  onProgress(BOOT.gameplay, 'Loading the armoury');
  ctx.player = (await player).createPlayer(ctx);
  ctx.camera = (await player).createCameraRig(ctx);
  ctx.combat = (await weapons).createCombat(ctx);
  ctx.viewmodel = (await viewmodels).createViewmodels(ctx);
  ctx.weapons = (await weapons).createWeapons(ctx);
  ctx.enemies = (await enemies).createEnemies(ctx);
  ctx.waves = (await enemies).createWaves(ctx);
  ctx.allies = (await allies).createAllies(ctx);
  ctx.progression = (await progression).createProgression(ctx);
  ctx.contracts = (await contracts).createContracts(ctx);
  ctx.hud = (await ui).createHud(ctx);
  ctx.campaign = await (await campaign).createCampaign(ctx);
  if (coopPromise && resumedLobby && resumedMatch) {
    const { CoopSession } = await coopPromise;
    ctx.coop = new CoopSession(ctx, resumedLobby, resumedMatch);
  }
  return ctx;
}

/**
 * URL flags: ?contract=<id> and ?map=<id> pick the game (contracts/select.ts, which lists the rest), ?autostart=1 skips the
 * menus, ?dev=1 adds the dev panel (the dev server has it on every page unless ?dev=0), ?map=range is the Test Range. Bots
 * read window.__op2.
 *
 * ARBITRATION (PVP), src/pvp/urls.ts: ?pvp=1 opens the server browser; ?server=wss://... joins that server (on a page that
 * is not on the server's map it first asks the server which map it is on and loads that one); ?pvp_quickhost=1 hosts a
 * quick match on this page's map. Tests read window.__OP2_PVP__ (src/pvp/bridge.ts).
 */
export async function startGame(params: URLSearchParams): Promise<void> {
  // The loading screen first: reconnecting the room can take seconds (the relay credentials, the relays themselves).
  if (diagnostics) Object.assign(diagnostics.info, { map: ACTIVE.map, contract: ACTIVE.def.id });
  diagnostics?.mark('reconnect');
  showLoading();
  await reconnectMatch();
  // A server to join that is on another map: that map's page is loaded instead of this one, before anything is built.
  const pvpWanted = PVP.wanted && !resumedLobby;
  if (pvpWanted && PVP.server) {
    const { pvpPreflight } = await importRetry(() => import('../pvp/bridge'));
    if (await pvpPreflight(PVP)) return;
  }
  const report: Progress = (f, label, crawl) => loadingScreen.set(f, label, crawl);
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ctx = await createCtx(canvas, report);
  if (!ctx.coop && !pvpWanted) {
    const { BulletDirector } = await importRetry(() => import('../player/bulletDirector'));
    ctx.bulletCam = new BulletDirector(ctx);
  }
  const game = new Game(ctx);
  const katanaIai = {
    get sheath() {
      return (ctx.weapons as { katanaSheath?: { state: string; bloody: boolean; idleCleanTime: number; autoSheathSeconds: number; timer: number } }).katanaSheath ?? null;
    },
    setAutoSheathSeconds(seconds: number) {
      const sh = this.sheath;
      if (sh) sh.autoSheathSeconds = seconds;
    },
    get instinct() {
      return ctx.weapons.instinctExec ?? null;
    },
  };
  (window as unknown as { __op2: unknown }).__op2 = { ctx, game, katanaIai, stats: () => game.stats(), ...(game.proof ? { proof: game.proof } : {}) };
  const direct = !!params.get('autostart') || ON_RANGE;
  const opensMenu = !ctx.coop && (!!resumeFailed || (!pvpWanted && !direct));
  await game.init(report, opensMenu);
  game.run();
  // The lab loads where dev tools are on, and on any page once Settings > Enable cheats has been unlocked (core/cheats.ts).
  let labLoaded = false;
  const loadLab = async () => {
    if (labLoaded) return;
    labLoaded = true;
    const { createLab } = await importRetry(() => import('../lab'));
    createLab(ctx, game);
  };
  if (DEV_TOOLS || cheatsOn()) await loadLab();
  onCheats(on => { if (on) loadLab().catch(() => { labLoaded = false; }); });
  if (ctx.coop) {
    const hud = ctx.hud as Ctx['hud'] & { startRun(): void; quitToMenu(): void;
      screens: { coopEnded(message: string, room: Room | null): void; coopRegroup(plan: Regroup): void } };
    ctx.coop.onEnded = (message, room, regroup) => {
      hud.quitToMenu();
      if (regroup) hud.screens.coopRegroup(regroup);
      else hud.screens.coopEnded(message, room);
    };
    // The world the host held while players loaded (newRun skipped it) starts now.
    ctx.coop.onGo = () => ctx.waves.start?.();
    // From here a reload of this page is a reload mid-match (net/session.ts).
    handoffUsed();
    // The map is up behind "Click to deploy": the click takes the mouse and starts this player's run, so nobody begins a
    // match in the pause menu, and the host's world waits for every player's click. A room that closed, or a match that
    // ended, during the load is told there with its real reason.
    game.setState('menu');
    ctx.hud.showScreen?.('none');
    ctx.coop.gate(() => hud.startRun());
  } else if (resumeFailed) {
    game.setState('menu');
    (ctx.hud as Ctx['hud'] & { screens: { coopEnded(message: string): void } }).screens.coopEnded(resumeFailed);
  } else if (pvpWanted) {
    // ARBITRATION (PVP): the match (or the server browser) the address asked for. Everything else is src/pvp/bridge.ts.
    const { installPvp } = await importRetry(() => import('../pvp/bridge'));
    installPvp(ctx, game, params).boot(params.get('autostart') === '1');
  } else if (direct) game.newRun();
  else if (!params.get('join') && roomToRejoin()) {
    // Reloaded on the lobby page, between matches: back into the same room (ui/screens/coop.ts `rejoin`).
    game.setState('menu');
    (ctx.hud as Ctx['hud'] & { screens: { coopRejoin(note: NonNullable<ReturnType<typeof roomToRejoin>>): void } }).screens.coopRejoin(roomToRejoin()!);
  } else {
    // An invite link to another lobby, or nothing kept: the tab is in no room.
    if (params.get('join')) forgetRoom();
    game.setState('menu');
    ctx.hud.showScreen?.('splash');
  }
}

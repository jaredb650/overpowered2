/**
 * Active campaign runtime: dynamically loaded only when a page actually runs a mission (`MISSION_ID != null`).
 * Each mission definition and its bespoke director are also imported on demand so only the active mission's code loads.
 */
import type { Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { ACTIVE } from '../contracts/select';
import { customLoadoutUnlocked, recordCampaignBeaten, recordMissionWin } from '../contracts/unlocks';
import { importRetry } from '../core/chunkRetry';
import { isGuest } from '../core/coop';
import type { RunReport } from '../ui/runreport';
import { setMissionCorpseCap } from '../ui/settings';
import type { CampaignSystem, CarriedTally, MissionResult } from './events';
import { outpostWarmup } from './outpost/warmup';
import { GameHost } from './host';
import { CampaignHud } from './hud';
import { MissionRunner } from './runner';
import { START_BEAT } from './select';
import { resumedMatch } from '../net/session';
import { missionForDeployment } from './starter';
import type { Mission, MissionHost } from './types';
import { validateMission } from './validate';

/** Starts the next run. Game publishes itself after the systems are built, so it is read when needed. */
interface GameHandle {
  newRun(): void;
}

interface MissionDirector {
  readonly bossHud?: CampaignSystem['bossHud'];
  readonly training?: CampaignSystem['training'];
  readonly carried?: CarriedTally | null;
  update(dt: number): void;
  ensureBuilt?(): void;
  clear?(): void;
  reset?(): void;
  wrapFrame?(host: GameHost): void;
}

const CROSSFIRE_IDS = new Set(['crossfire_airbase', 'crossfire_strait', 'crossfire_halcyon', 'crossfire_return']);
const SUMP_IDS = new Set(['sump_rim', 'sump_works', 'sump_deep', 'sump_kettle']);

const MISSION_LOADERS: Record<string, () => Promise<Mission>> = {
  stub: async () => (await importRetry(() => import('./missions/stub'))).STUB,
  outpost: async () => (await importRetry(() => import('./missions/outpost'))).OUTPOST,
  foreclosure: async () => (await importRetry(() => import('./missions/foreclosure'))).FORECLOSURE,
  quiet_title: async () => (await importRetry(() => import('./missions/quietTitle'))).QUIET_TITLE,
  bank_run: async () => (await importRetry(() => import('./missions/bankRun'))).BANK_RUN,
  desert_raid: async () => (await importRetry(() => import('./missions/desertRaid'))).DESERT_RAID,
  crossfire_airbase: async () => (await importRetry(() => import('./missions/crossfireAirbase'))).CROSSFIRE_AIRBASE,
  crossfire_strait: async () => (await importRetry(() => import('./missions/crossfireStrait'))).CROSSFIRE_STRAIT,
  crossfire_halcyon: async () => (await importRetry(() => import('./missions/crossfireHalcyon'))).CROSSFIRE_HALCYON,
  crossfire_return: async () => (await importRetry(() => import('./missions/crossfireReturn'))).CROSSFIRE_RETURN,
  deprecation: async () => (await importRetry(() => import('./missions/deprecation'))).DEPRECATION,
  retraining: async () => (await importRetry(() => import('./missions/retraining'))).RETRAINING,
  sump_rim: async () => (await importRetry(() => import('./sump/missions/rim'))).sumpRimMission,
  sump_works: async () => (await importRetry(() => import('./sump/missions/works'))).sumpWorksMission,
  sump_deep: async () => (await importRetry(() => import('./sump/missions/deep'))).sumpDeepMission,
  sump_kettle: async () => (await importRetry(() => import('./sump/missions/kettle'))).sumpKettleMission,
};

type DirectorFactory = (ctx: Ctx, runner: MissionRunner, ui: CampaignHud, host: GameHost) => MissionDirector;

async function loadDirectorFactory(id: string): Promise<DirectorFactory | null> {
  if (id === 'outpost') {
    const { OutpostDirector } = await importRetry(() => import('./outpost/director'));
    return (ctx, runner, ui, host) => {
      const op = new OutpostDirector(ctx, runner, ui);
      host.outpostCall = (name, arg) => op.call(name, arg);
      return op;
    };
  }
  if (id === 'retraining') {
    const { Retraining } = await importRetry(() => import('./retraining'));
    return (ctx, runner, ui, host) => {
      const tut = new Retraining(ctx, runner, ui);
      const call = host.call.bind(host);
      host.call = (name, arg) => (name.startsWith('tut.') ? tut.call(name, arg) : call(name, arg));
      return tut;
    };
  }
  if (id === 'foreclosure') {
    const { Foreclosure } = await importRetry(() => import('./foreclosure'));
    return (ctx, runner, ui, host) => {
      const fc = new Foreclosure(ctx, runner, ui);
      host.foreclosureCall = (name, arg) => fc.call(name, arg);
      return fc;
    };
  }
  if (id === 'quiet_title') {
    const { Chancery } = await importRetry(() => import('./chancery'));
    return (ctx, runner, ui, host) => {
      const ch = new Chancery(ctx, runner, ui);
      host.chanceryCall = (name, arg) => ch.call(name, arg);
      return ch;
    };
  }
  if (id === 'bank_run') {
    const { BankRun } = await importRetry(() => import('./bankRun'));
    return (ctx, runner, ui, host) => {
      const bk = new BankRun(ctx, runner, ui);
      host.bankRunCall = (name, arg) => bk.call(name, arg);
      return bk;
    };
  }
  if (id === 'desert_raid') {
    const { DesertRaid } = await importRetry(() => import('./desertRaid'));
    return (ctx, runner, ui, host) => {
      const dr = new DesertRaid(ctx, runner, ui);
      host.desertRaidCall = (name, arg) => dr.call(name, arg);
      return dr;
    };
  }
  if (CROSSFIRE_IDS.has(id)) {
    const { CrossfireDirector } = await importRetry(() => import('./crossfire/director'));
    return (ctx, runner, ui, host) => {
      const cf = new CrossfireDirector(ctx, runner, ui, () => host.film.playing);
      host.crossfireCall = (name, arg) => { cf.call(name, arg); };
      return cf;
    };
  }
  if (id === 'deprecation') {
    const { DeprecationDirector } = await importRetry(() => import('./deprecation/director'));
    return (ctx, runner, ui, host) => {
      const dp = new DeprecationDirector(ctx, runner, ui);
      host.deprecationCall = (name, arg) => dp.call(name, arg);
      return dp;
    };
  }
  if (SUMP_IDS.has(id)) {
    const { SumpDirector } = await importRetry(() => import('./sump/director'));
    return (ctx, runner, ui, host) => {
      const sp = new SumpDirector(ctx, runner, ui, () => host.film.playing, { squad: host.squadMen });
      host.sumpCall = (name, arg) => { sp.call(name, arg); };
      host.carriesOn = () => sp.carriesOn;
      return sp;
    };
  }
  return null;
}

export class Campaign implements CampaignSystem {
  readonly active = true;
  readonly warmup?: CampaignSystem['warmup'];
  readonly runner: MissionRunner;
  readonly ui: CampaignHud;
  readonly host: GameHost;
  /** Set between a run being rebuilt and its first frame, when every other system has finished clearing itself. */
  private opening: 'fresh' | 'redeploy' | null = null;
  private banked: ReturnType<GameHost['bank']> | null = null;
  private vehicles = 0;
  private readonly director: MissionDirector | null = null;
  private readonly resetViaClear: boolean;
  result: MissionResult | null = null;

  constructor(private readonly ctx: Ctx, source: Mission, makeDirector: DirectorFactory | null, refit: (mission: Mission) => Mission = m => m) {
    // The lobby handoff is available before Game constructs ctx.coop.
    const mission = refit(missionForDeployment(source, !!resumedMatch));
    for (const problem of validateMission(mission)) console.warn(`[campaign] ${mission.id}: ${problem}`);
    if (mission.id === 'outpost' || mission.id === 'foreclosure') this.warmup = outpostWarmup(mission);
    this.ui = new CampaignHud(ctx);
    this.host = new GameHost(ctx, this.ui, mission.calls, mission.fronts);
    this.runner = new MissionRunner(mission, this.host);
    this.host.runner = this.runner;
    this.director = makeDirector ? makeDirector(ctx, this.runner, this.ui, this.host) : null;
    // newRun resets the same director. Sump's final teardown disposes its lamp, visor and audio graph.
    this.resetViaClear = SUMP_IDS.has(mission.id) || mission.id === 'retraining' || mission.id === 'foreclosure';
    // A mission with friendly squads (Foreclosure, Desert Raid, Crossfire, The Sump) loads their bodies now.
    if (mission.id === 'desert_raid' || CROSSFIRE_IDS.has(mission.id) || SUMP_IDS.has(mission.id) || /"do":"(roster|battle)"/.test(JSON.stringify(mission.beats))) void ctx.allies?.preload();
  }

  init(): void {
    const { events } = this.ctx;
    document.querySelector('.hud')?.append(this.ui.el);
    document.querySelector('.hud .col-left > :first-child')?.after(this.ui.objectiveList);
    events.on('run:start', () => {
      this.opening ??= 'fresh';
    });
    // Co-op: one player down is the team's to revive; only everyone down goes back to the checkpoint (net/team.ts).
    events.on('player:died', () => { if (!this.ctx.coop?.world) this.runner.down(); });
    events.on('vehicle:destroyed', () => {
      this.vehicles++;
    });
    events.on('campaign:complete', () => this.complete());
    // Co-op: a menu over the live world stops nothing, so the radio keeps time with the other screens.
    events.on('game:state', e => this.ui.setPaused(e.to !== 'playing' && !(e.to === 'paused' && this.ctx.coop)));
    const page = (window as unknown as { __op2?: { campaign?: unknown } }).__op2;
    if (page) page.campaign = this;
  }

  provide(parts: Partial<MissionHost>): void {
    Object.assign(this.host, parts);
    if (parts.frame && this.director?.wrapFrame) this.director.wrapFrame(this.host);
  }

  signal(name: string): void {
    this.runner.signal(name);
  }

  unitGone(tag: string, killed: boolean, source: string): void {
    this.runner.unitGone(tag, killed, source);
  }

  enlist(body: EnemyInstance, tag: string): void {
    this.host.enlist(body, tag);
  }

  get bossHud() { return this.director?.bossHud ?? null; }
  get training() { return this.director?.training; }

  get returning(): boolean {
    return this.opening === 'redeploy';
  }

  get inCutscene(): boolean {
    return this.host.film.playing;
  }

  get talking(): boolean {
    return this.ui.talking;
  }

  redeploy(): boolean {
    if (this.runner.state !== 'down') return false;
    this.banked = this.host.bank();
    this.opening = 'redeploy';
    // Co-op: every screen rebuilds its run with the host's (net/mission.ts), before the host's own.
    this.ctx.coop?.world?.mission.restarting();
    (window as unknown as { __op2: { game: GameHandle } }).__op2.game.newRun();
    return true;
  }

  /**
   * Co-op, on a guest: the host has taken the team back to a checkpoint. This screen's run is rebuilt the way the host's is, with
   * the Council's cut out of this player's own score, and the mission host is cleared now, not on the next frame, so that what the
   * host mirrors next (doors, objectives, the kit) lands on a clean one.
   */
  follow(): void {
    this.banked = this.host.bank();
    this.opening = 'redeploy';
    (window as unknown as { __op2: { game: GameHandle } }).__op2.game.newRun();
    if (this.opening) this.open();
  }

  /** The mission's numbers so far, as the complete screen and the co-op board show them. */
  tally(): MissionResult {
    const { mission, elapsed, deaths } = this.runner;
    const up = this.director?.carried;
    return {
      title: up?.title ?? mission.title, seconds: elapsed + (up?.seconds ?? 0), deaths: deaths + (up?.deaths ?? 0),
      vehicles: this.vehicles + (up?.vehicles ?? 0), unlocked: false,
    };
  }

  restart(): boolean {
    this.runner.down();
    return this.redeploy();
  }

  /** A test that started halfway has beaten nothing. */
  private complete(): void {
    const { mission } = this.runner;
    const id = ACTIVE.def.id;
    const eligible = !START_BEAT && !ACTIVE.def.training && !customLoadoutUnlocked(id);
    if (!START_BEAT) {
      recordMissionWin(id);
      // The co-op lobby lists the chain by its first map, which no longer counts as won on the way down.
      if (id === 'sump_kettle') recordMissionWin('sump');
    }
    this.result = {
      ...this.tally(),
      unlocked: mission.unlocks === true && !START_BEAT && recordCampaignBeaten(),
      loadoutUnlocked: eligible && customLoadoutUnlocked(id),
    };
  }

  update(): void {
    const dt = this.ctx.time.dt;
    if (this.opening) this.open();
    this.host.update(dt);
    this.director?.update(dt);
    this.runner.update(dt);
    this.ui.beat(this.runner.beat?.title ?? '');
    this.ui.update(this.ctx.time.realDt);
  }

  private open(): void {
    const redeploying = this.opening === 'redeploy';
    this.opening = null;
    this.host.clear();
    this.director?.ensureBuilt?.();
    this.director?.clear?.();
    this.ui.reset();
    // Apply the mission's corpse cap for both hosts and co-op guests, and persist it so mid-run setting changes clamp to it.
    setMissionCorpseCap(this.runner.mission.corpses);
    // A co-op guest's mission is the host's (net/mission.ts): its own runner never starts.
    if (isGuest(this.ctx)) {
      if (redeploying && this.banked) this.ctx.progression.resume(this.banked.score, this.banked.kills, this.banked.headshots);
      return;
    }
    if (redeploying) {
      const { score, kills, headshots } = this.banked!;
      this.ctx.progression.resume(score, kills, headshots);
      this.runner.redeploy();
    } else {
      this.vehicles = 0;
      this.result = null;
      const up = this.director?.carried;
      if (up) {
        this.ctx.progression.resume(up.score, up.kills, up.headshots);
        (this.ctx.hud as unknown as { report?: RunReport }).report?.resume(up);
      }
      this.runner.start(this.training ? this.training.start(START_BEAT) : START_BEAT);
    }
  }

  reset(): void {
    this.runner.hush();
    this.host.clear();
    if (this.resetViaClear) this.director?.clear?.();
    else this.director?.reset?.();
    this.ui.reset();
  }
}

export async function createActiveCampaign(ctx: Ctx, id: string): Promise<Campaign> {
  const loadMission = MISSION_LOADERS[id];
  if (!loadMission) throw new Error(`no mission ${id}`);
  const [source, makeDirector] = await Promise.all([
    loadMission(),
    loadDirectorFactory(id),
    // A checkpoint can spawn its first cast on frame one. Wait for the on-demand rigs before starting.
    SUMP_IDS.has(id) && ctx.characters.load([
      'spitter', 'hound', 'butcher', 'bloater', 'clone_haywire', 'howler', 'lurker', 'turned_bailiff',
      ...(id === 'sump_works' ? ['misprint'] : []),
      ...(id === 'sump_rim' || id === 'sump_kettle' ? ['tiamat'] : []),
    ]),
  ]);
  if (SUMP_IDS.has(id)) {
    const { missionWithCarriedGuns } = await importRetry(() => import('./sump/kit'));
    return new Campaign(ctx, source, makeDirector, missionWithCarriedGuns);
  }
  return new Campaign(ctx, source, makeDirector);
}

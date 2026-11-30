/**
 * The campaign: a mission played as data over the game's own systems. Game.ts finds `createCampaign` by convention. On a page with no
 * mission this builds nothing and costs an empty call a frame.
 *
 *   types.ts        what a mission is made of
 *   runner.ts       plays one, touching only MissionHost
 *   watch.ts        triggers
 *   validate.ts     checks a mission for dangling names, before anyone plays it
 *   host.ts         MissionHost on the real game
 *   doors.ts, racks.ts, cutscene.ts, hud.ts   the parts of the host that are new
 *   missions/       the missions
 *
 * docs/campaign/MISSION.md has the plan, the map and how to use this.
 */
import type { Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { ACTIVE } from '../contracts/select';
import { missionModsUnlocked, recordCampaignBeaten, recordMissionWin } from '../contracts/unlocks';
import { selectedStarter, selectedStarterMods, starterModsAvailable } from '../contracts/starter';
import { missionWithStarter } from './starter';
import { setMissionCorpseCap } from '../ui/settings';
import type { CampaignSystem, MissionResult } from './events';
import './events';
import { BankRun } from './bankRun';
import { Chancery } from './chancery';
import { CrossfireDirector, isCrossfireMissionId } from './crossfire/director';
import { DeprecationDirector } from './deprecation/director';
import { DesertRaid } from './desertRaid';
import { Foreclosure } from './foreclosure';
import { GameHost } from './host';
import { CampaignHud } from './hud';
import { MISSIONS } from './missions';
import { OutpostDirector } from './outpost/director';
import { Retraining } from './retraining';
import { MissionRunner } from './runner';
import { MISSION_ID, START_BEAT } from './select';
import { SumpDirector, isSumpMissionId } from './sump/director';
import type { MissionHost } from './types';
import { validateMission } from './validate';
import { isGuest } from '../core/coop';

export type { CampaignSystem } from './events';

/** Starts the next run. Game publishes itself after the systems are built, so it is read when needed. */
interface GameHandle {
  newRun(): void;
}

class Idle implements CampaignSystem {
  readonly active = false;
  readonly runner = null;
  readonly returning = false;
  readonly result = null;
  readonly talking = false;
  provide(): void {}
  signal(): void {}
  unitGone(): void {}
  enlist(): void {}
  redeploy(): boolean {
    return false;
  }
  restart(): boolean {
    return false;
  }
}

/** What co-op reaches a running campaign through (net/mission.ts): its host and HUD, and the two steps of a team's checkpoint. */
export type { Campaign };

class Campaign implements CampaignSystem {
  readonly active = true;
  readonly runner: MissionRunner;
  readonly ui: CampaignHud;
  readonly host: GameHost;
  /** Set between a run being rebuilt and its first frame, when every other system has finished clearing itself. */
  private opening: 'fresh' | 'redeploy' | null = null;
  private banked: ReturnType<GameHost['bank']> | null = null;
  private vehicles = 0;
  /** The Outpost's bespoke Commander & Mk-IV Bastion Exo boss director (outpost/director.ts). */
  private readonly outpost: OutpostDirector | null = null;
  /** The tutorial's own parts (retraining.ts), on its page only. */
  private readonly retraining: Retraining | null = null;
  /** Foreclosure's set pieces (foreclosure.ts): FlakTower, Old Mother, Slip wreck/boot, sappers, surrender. */
  private readonly foreclosure: Foreclosure | null = null;
  /** Quiet Title's Chancery Estate runtime director (chancery.ts): stealth systems, Vane, bunker breach, QRF. */
  private readonly chancery: Chancery | null = null;
  /** Bank Run's Brine Central Reserve & Coastal Expressway runtime director (bankRun.ts). */
  private readonly bankRun: BankRun | null = null;
  /** Desert Raid's Surplus convoy, warren, water tower & Quist runtime director (desertRaid.ts). */
  private readonly desertRaid: DesertRaid | null = null;
  /** Crossfire's 4-part multi-map runtime director (crossfire/director.ts). */
  private readonly crossfire: CrossfireDirector | null = null;
  /** Deprecation's OpenMind HQ skyline, elevator, datacenter & ORION-0 runtime director (deprecation/director.ts). */
  private readonly deprecation: DeprecationDirector | null = null;
  /** The Sump's 4-map multi-part runtime director (sump/director.ts). */
  private readonly sump: SumpDirector | null = null;
  result: MissionResult | null = null;

  constructor(private readonly ctx: Ctx, id: string) {
    const source = MISSIONS[id];
    const starterContract = id === 'outpost' ? 'campaign' : id === 'foreclosure' ? 'foreclosure' : id === 'bank_run' ? 'bank_run' : id === 'desert_raid' ? 'desert_raid' : id === 'deprecation' ? 'deprecation' : id === 'sump_rim' ? 'sump' : null;
    const starterGun = starterContract ? selectedStarter(starterContract) : null;
    const starterMods = starterContract && starterGun && starterModsAvailable(starterContract, starterGun, missionModsUnlocked(starterContract)) ? selectedStarterMods(starterGun) : undefined;
    const mission = source && starterGun ? missionWithStarter(source, starterGun, starterMods) : source;
    if (!mission) throw new Error(`no mission ${id}`);
    for (const problem of validateMission(mission)) console.warn(`[campaign] ${mission.id}: ${problem}`);
    this.ui = new CampaignHud(ctx);
    this.host = new GameHost(ctx, this.ui, mission.calls, mission.fronts);
    this.runner = new MissionRunner(mission, this.host);
    this.host.runner = this.runner;
    if (mission.id === 'outpost') {
      const op = (this.outpost = new OutpostDirector(ctx, this.runner, this.ui));
      this.host.outpostCall = (name, arg) => op.call(name, arg);
    } else if (mission.id === 'retraining') {
      const tut = (this.retraining = new Retraining(ctx, this.runner, this.ui));
      const call = this.host.call.bind(this.host);
      this.host.call = (name, arg) => (name.startsWith('tut.') ? tut.call(name, arg) : call(name, arg));
    } else if (mission.id === 'foreclosure') {
      const fc = (this.foreclosure = new Foreclosure(ctx, this.runner, this.ui));
      this.host.foreclosureCall = (name, arg) => fc.call(name, arg);
    } else if (mission.id === 'quiet_title') {
      const ch = (this.chancery = new Chancery(ctx, this.runner, this.ui));
      this.host.chanceryCall = (name, arg) => ch.call(name, arg);
    } else if (mission.id === 'bank_run') {
      const bk = (this.bankRun = new BankRun(ctx, this.runner, this.ui));
      this.host.bankRunCall = (name, arg) => bk.call(name, arg);
    } else if (mission.id === 'desert_raid') {
      const dr = (this.desertRaid = new DesertRaid(ctx, this.runner, this.ui));
      this.host.desertRaidCall = (name, arg) => dr.call(name, arg);
    } else if (isCrossfireMissionId(mission.id)) {
      const cf = (this.crossfire = new CrossfireDirector(ctx, this.runner, this.ui, () => this.host.film.playing));
      this.host.crossfireCall = (name, arg) => { cf.call(name, arg); };
    } else if (mission.id === 'deprecation') {
      const dp = (this.deprecation = new DeprecationDirector(ctx, this.runner, this.ui));
      this.host.deprecationCall = (name, arg) => dp.call(name, arg);
    } else if (isSumpMissionId(mission.id)) {
      const sp = (this.sump = new SumpDirector(ctx, this.runner, this.ui, () => this.host.film.playing));
      this.host.sumpCall = (name, arg) => { sp.call(name, arg); };
      // Preload Sump onRequest archetypes (gracefully ignores any model not yet baked).
      void ctx.characters?.load?.(['tiamat', 'spitter', 'hound', 'butcher', 'bloater', 'clone_haywire', 'howler', 'lurker', 'turned_bailiff', 'misprint']).catch(() => {});
    }
    // A mission with friendly squads (Foreclosure, Desert Raid, Crossfire, The Sump) loads their bodies now.
    if (mission.id === 'desert_raid' || isCrossfireMissionId(mission.id) || isSumpMissionId(mission.id) || /"do":"(roster|battle)"/.test(JSON.stringify(mission.beats))) void ctx.allies?.preload();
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
    if (parts.frame && this.foreclosure) this.foreclosure.wrapFrame(this.host);
    if (parts.frame && this.deprecation) this.deprecation.wrapFrame(this.host);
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

  get returning(): boolean {
    return this.opening === 'redeploy';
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
    return { title: mission.title, seconds: elapsed, deaths, vehicles: this.vehicles, unlocked: false };
  }

  restart(): boolean {
    this.runner.down();
    return this.redeploy();
  }

  /** A test that started halfway has beaten nothing. */
  private complete(): void {
    const { mission } = this.runner;
    if (!START_BEAT) recordMissionWin(ACTIVE.def.id);
    this.result = { ...this.tally(), unlocked: mission.unlocks === true && !START_BEAT && recordCampaignBeaten() };
  }

  update(): void {
    const dt = this.ctx.time.dt;
    if (this.opening) this.open();
    this.host.update(dt);
    this.outpost?.update(dt);
    this.retraining?.update(dt);
    this.foreclosure?.update(dt);
    this.chancery?.update(dt);
    this.bankRun?.update(dt);
    this.desertRaid?.update(dt);
    this.crossfire?.update(dt);
    this.deprecation?.update(dt);
    this.sump?.update(dt);
    this.runner.update(dt);
    this.ui.beat(this.runner.beat?.title ?? '');
    this.ui.update(this.ctx.time.realDt);
  }

  private open(): void {
    const redeploying = this.opening === 'redeploy';
    this.opening = null;
    this.host.clear();
    this.outpost?.ensureBuilt();
    this.outpost?.clear();
    this.retraining?.clear();
    this.foreclosure?.ensureBuilt();
    this.foreclosure?.clear();
    this.chancery?.ensureBuilt();
    this.chancery?.clear();
    this.bankRun?.ensureBuilt();
    this.bankRun?.clear();
    this.desertRaid?.ensureBuilt();
    this.desertRaid?.clear();
    this.crossfire?.ensureBuilt();
    this.crossfire?.clear();
    this.deprecation?.ensureBuilt();
    this.deprecation?.clear();
    this.sump?.ensureBuilt();
    this.sump?.clear();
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
      this.runner.start(START_BEAT);
    }
  }

  reset(): void {
    this.runner.hush();
    this.host.clear();
    this.retraining?.clear();
    this.foreclosure?.clear();
    this.chancery?.reset();
    this.bankRun?.reset();
    this.desertRaid?.reset();
    this.crossfire?.reset();
    this.deprecation?.reset();
    this.sump?.reset();
    this.ui.reset();
  }
}

export function createCampaign(ctx: Ctx): CampaignSystem {
  return MISSION_ID ? new Campaign(ctx, MISSION_ID) : new Idle();
}

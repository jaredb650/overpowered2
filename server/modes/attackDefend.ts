/**
 * Attack / Defend ("Foreclosure"): the map is cut into stages, 1 then 2 then 3, each with one or more sectors. The attackers
 * take every sector of the open stage (in any order) to open the next; a sector once taken stays taken. Each one adds time.
 * The defenders win a half by running the clock out; the attackers win it by taking the last stage.
 *
 * Two halves. At halftime the sides swap: the other team attacks from the attackers' spawns. Whoever took more sectors as
 * attackers wins; level on sectors, whoever was faster; level on both, a draw. The second half ends the moment its attackers
 * pass what the first half's managed.
 *
 * `scoreA` and `scoreB` are the sectors each team took while attacking; `round` is the half.
 */
import { PVP_SCORE, PVP_VITALS } from '../../src/pvp/balance';
import type { PvpMapLayout, PvpModeId, PvpObjectiveState, PvpTeam, SpawnPoint } from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import {
  BaseMode, CapturePoint, capturePoints, otherTeam, v3, type BotGoal, type ModeHost, type ModeOptions, type ModePlayer,
} from './types';

export const AD_HALF_TIME_SEC = 240;
/** Seconds each sector taken adds. */
export const AD_CAPTURE_BONUS_SEC = 120;
export const AD_MAX_CLOCK_SEC = 600;
export const AD_ATTACK_WAVE_SEC = 5;
export const AD_DEFEND_WAVE_SEC = 8;

interface HalfResult { attackers: PvpTeam; sectors: number; usedMs: number; all: boolean }

/** The stages of a layout, each a list of its sectors, in the order they fall. */
export function adStages(layout: PvpMapLayout): { attackers: PvpTeam; stages: CapturePoint[][] } {
  const all = capturePoints(layout);
  const plan = (layout as { attackDefend?: { attackers: PvpTeam; stages: { id: string; points: string[] }[] } }).attackDefend;
  if (plan && plan.stages.length > 0) {
    const stages = plan.stages
      .map(s => s.points.map(id => all.find(p => p.id === id)).filter((p): p is CapturePoint => !!p))
      .filter(s => s.length > 0);
    if (stages.length > 0) return { attackers: plan.attackers === 2 ? 2 : 1, stages };
  }
  const byStage = new Map<number, CapturePoint[]>();
  for (const p of all) {
    if (p.def.stage === undefined) continue;
    const list = byStage.get(p.def.stage) ?? [];
    list.push(p);
    byStage.set(p.def.stage, list);
  }
  const stages = [...byStage.keys()].sort((x, y) => x - y)
    .map(k => byStage.get(k)!.sort((x, y) => (x.def.order ?? x.index) - (y.def.order ?? y.index)));
  return { attackers: 1, stages };
}

export class AttackDefendMode extends BaseMode {
  readonly id: PvpModeId = 'attack_defend';
  readonly stages: CapturePoint[][];
  /** The team that attacks in the first half, whose spawns in the layout are the attackers'. */
  readonly firstAttackers: PvpTeam;
  attackers: PvpTeam;
  /** The stage that is open, from 0. */
  stage = 0;
  half = 1;
  readonly results: HalfResult[] = [];
  private usedMs = 0;
  private taken = 0;

  constructor(layout: PvpMapLayout, opts: ModeOptions = {}) {
    const plan = adStages(layout);
    const total = plan.stages.reduce((n, s) => n + s.length, 0);
    super(layout, { ...opts, scoreLimit: opts.scoreLimit ?? Math.max(1, total) }, { scoreLimit: Math.max(1, total), timeLimitSec: AD_HALF_TIME_SEC });
    this.stages = plan.stages;
    this.firstAttackers = plan.attackers;
    this.attackers = plan.attackers;
  }

  get defenders(): PvpTeam { return otherTeam(this.attackers); }
  get totalSectors(): number { return this.stages.reduce((n, s) => n + s.length, 0); }

  protected override setup(): void {
    this.half = 1;
    this.attackers = this.firstAttackers;
    this.results.length = 0;
    this.resetHalf();
  }

  protected override onRoundStart(): void {
    this.resetHalf();
  }

  private resetHalf(): void {
    this.stage = 0;
    this.usedMs = 0;
    this.taken = 0;
    for (const s of this.stages) for (const p of s) p.reset(this.defenders);
    this.relock();
    this.objectivesDirty = true;
  }

  /** Only the attackers, only a sector of the open stage, only one they have not taken. */
  mayCapture(point: CapturePoint, team: PvpTeam): boolean {
    return team === this.attackers && point.owner !== team && (this.stages[this.stage]?.includes(point) ?? false);
  }

  private relock(): void {
    for (const s of this.stages) for (const p of s) p.locked = !this.mayCapture(p, this.attackers);
  }

  protected tickLive(dtMs: number, host: ModeHost): void {
    this.usedMs += dtMs;
    const open = this.stages[this.stage];
    if (!open) return;
    const players = host.players();
    for (const point of open) {
      if (point.owner === this.attackers) continue;
      const before = point.progress, wasContested = point.contested;
      const taker = point.step(dtMs / 1000, players, team => this.mayCapture(point, team));
      if (point.progress !== before || point.contested !== wasContested) this.objectivesDirty = true;
      if (taker === 0) continue;
      for (const slot of point.present[taker]) host.award(slot, 'capture', PVP_SCORE.capture);
      this.taken++;
      this.addScore(taker);
      this.timeLeftMs = Math.min(AD_MAX_CLOCK_SEC * 1000, this.timeLeftMs + AD_CAPTURE_BONUS_SEC * 1000);
      host.announce(`${point.def.name} foreclosed. ${AD_CAPTURE_BONUS_SEC} seconds added.`);
      this.objectivesDirty = true;
    }
    if (open.every(p => p.owner === this.attackers)) {
      this.stage++;
      this.relock();
      this.objectivesDirty = true;
      if (this.stage >= this.stages.length) return this.endHalf(true, host);
      host.announce(`Stage ${this.stage + 1} is open.`);
    }
    // The second half is over as soon as its attackers have taken more than the first half's did.
    const first = this.results[0];
    if (this.half === 2 && first && this.taken > first.sectors) this.endHalf(false, host);
  }

  /** The clock holds at zero while the attackers have a bar on a sector. */
  protected override overtime(): boolean {
    return (this.stages[this.stage] ?? []).some(p => p.owner !== this.attackers && (p.progress > 0 || p.present[this.attackers].length > 0));
  }

  protected onTimeUp(host: ModeHost): void {
    this.endHalf(false, host);
  }

  private endHalf(all: boolean, host: ModeHost): void {
    this.results.push({ attackers: this.attackers, sectors: this.taken, usedMs: this.usedMs, all });
    if (this.half === 1) {
      this.endRound(all ? this.attackers : this.defenders, host, true);
      return;
    }
    const [first, second] = this.results as [HalfResult, HalfResult];
    let winner: PvpTeam = 0;
    if (first.sectors !== second.sectors) winner = first.sectors > second.sectors ? first.attackers : second.attackers;
    else if (first.sectors > 0 && first.usedMs !== second.usedMs && first.all && second.all) winner = first.usedMs < second.usedMs ? first.attackers : second.attackers;
    this.endMatch(winner, PVP_NO_SLOT, host);
  }

  /** After halftime: the sides swap and the second half starts. */
  protected override nextRound(host: ModeHost): void {
    this.half = 2;
    this.round = 2;
    this.attackers = otherTeam(this.firstAttackers);
    this.timeLeftMs = this.timeLimitMs;
    this.goLive(host);
  }

  /** The attackers come in waves of 5 s, the defenders of 8 s. */
  override respawnDelayMs(player: ModePlayer, nowMs: number): number {
    const wave = (player.team === this.attackers ? AD_ATTACK_WAVE_SEC : AD_DEFEND_WAVE_SEC) * 1000;
    const least = PVP_VITALS.respawnSec * 1000;
    return Math.ceil((nowMs + least) / wave) * wave - nowMs;
  }

  /** The attackers use the spawns the layout gives its attacking team, whichever team is attacking this half. */
  override spawnPoints(team: PvpTeam): readonly SpawnPoint[] {
    const attackSide = this.firstAttackers === 1 ? this.layout.spawnsA : this.layout.spawnsB;
    const defendSide = this.firstAttackers === 1 ? this.layout.spawnsB : this.layout.spawnsA;
    const all = team === this.attackers ? attackSide : defendSide;
    const open = all.filter(s => !s.controlPoint || this.pointOwner(s.controlPoint) === team);
    return open.length > 0 ? open : all;
  }

  override pointOwner(id: string): PvpTeam | null {
    for (const s of this.stages) for (const p of s) if (p.id === id) return p.owner;
    return null;
  }

  override objectives(): PvpObjectiveState[] {
    return this.stages.flat().map(p => p.state());
  }

  /** Both sides go to a sector of the open stage that still stands. */
  override botGoal(player: ModePlayer): BotGoal | null {
    const open = (this.stages[this.stage] ?? []).filter(p => p.owner !== this.attackers);
    const point = open[player.slot % Math.max(1, open.length)];
    if (!point) return null;
    return { pos: v3(point.def.pos), radius: point.def.radius * 0.6, why: player.team === this.attackers ? 'capture' : 'defend' };
  }
}

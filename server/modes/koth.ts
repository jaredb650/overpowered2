/**
 * King of the Hill ("Priority Claim"): one hill is live at a time. A team alone on it runs its own clock; both teams on it
 * and neither clock moves. First to 180 seconds of hill time wins. The hill is the map's middle point, or it moves every
 * 90 seconds round the points the layout names for it (or every control point, with `kothRotate`).
 *
 * `scoreA` and `scoreB` are whole seconds held. The live hill is the one objective that is not locked.
 */
import type { PvpMapLayout, PvpModeId, PvpObjectiveState, PvpTeam } from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import { BaseMode, CapturePoint, capturePoints, v3, type BotGoal, type ModeHost, type ModeOptions, type ModePlayer } from './types';

export const KOTH_HOLD_SEC = 180;
export const KOTH_TIME_LIMIT_SEC = 900;
export const KOTH_ROTATE_SEC = 90;
/** Objective points a second for each player holding the hill, paid a whole second at a time. */
export const KOTH_SCORE_PER_SEC = 10;

/** The hills of a layout: the ones it names, else its middle control point. With `rotate`, every control point. */
export function kothHills(layout: PvpMapLayout, rotate = false): CapturePoint[] {
  const all = capturePoints(layout);
  if (rotate && all.length > 0) return all;
  const named = (layout as { koth?: readonly string[] }).koth;
  if (named && named.length > 0) {
    const hills = named.map(id => all.find(p => p.id === id)).filter((p): p is CapturePoint => !!p);
    if (hills.length > 0) return hills;
  }
  const ordered = all.filter(p => p.def.order !== undefined).sort((x, y) => x.def.order! - y.def.order!);
  const list = ordered.length > 0 ? ordered : all;
  return list.length > 0 ? [list[Math.floor(list.length / 2)]!] : [];
}

export class KothMode extends BaseMode {
  readonly id: PvpModeId = 'koth';
  readonly hills: CapturePoint[];
  /** Which of `hills` is live. */
  active = 0;
  /** Seconds each team has held, as fractions. Index 1 is Team A, 2 is Team B. */
  readonly held: [number, number, number] = [0, 0, 0];
  /** The team alone on the hill this tick, or 0. */
  holder: PvpTeam = 0;
  contested = false;
  private readonly rotateMs: number;
  private rotateLeftMs: number;
  /** Seconds each player has held since their last payout. */
  private readonly owed = new Map<number, number>();

  constructor(layout: PvpMapLayout, opts: ModeOptions = {}) {
    super(layout, opts, { scoreLimit: KOTH_HOLD_SEC, timeLimitSec: KOTH_TIME_LIMIT_SEC });
    this.hills = kothHills(layout, opts.kothRotate === true);
    this.rotateMs = Math.max(5, opts.kothRotateSec ?? KOTH_ROTATE_SEC) * 1000;
    this.rotateLeftMs = this.rotateMs;
  }

  get hill(): CapturePoint | null { return this.hills[this.active] ?? null; }

  protected override setup(): void {
    this.active = 0;
    this.held[1] = this.held[2] = 0;
    this.holder = 0;
    this.contested = false;
    this.rotateLeftMs = this.rotateMs;
    this.owed.clear();
  }

  protected tickLive(dtMs: number, host: ModeHost): void {
    const hill = this.hill;
    if (!hill) return;
    const players = host.players();
    const a: number[] = [], b: number[] = [];
    for (const p of players) if (hill.holds(p)) (p.team === 1 ? a : b).push(p.slot);
    const contested = a.length > 0 && b.length > 0;
    const holder: PvpTeam = contested ? 0 : a.length > 0 ? 1 : b.length > 0 ? 2 : 0;
    if (holder !== this.holder || contested !== this.contested) this.objectivesDirty = true;
    this.holder = holder;
    this.contested = contested;
    if (holder !== 0) {
      const dt = dtMs / 1000;
      this.held[holder] += dt;
      for (const slot of holder === 1 ? a : b) {
        const owed = (this.owed.get(slot) ?? 0) + dt;
        if (owed >= 1) host.award(slot, 'hill', KOTH_SCORE_PER_SEC);
        this.owed.set(slot, owed >= 1 ? owed - 1 : owed);
      }
      const before = this.scoreOf(holder);
      this.scoreA = Math.floor(this.held[1] + 1e-6);
      this.scoreB = Math.floor(this.held[2] + 1e-6);
      if (this.scoreOf(holder) !== before) this.objectivesDirty = true;
      if (this.held[holder] >= this.scoreLimit) {
        this.endMatch(holder, PVP_NO_SLOT, host);
        return;
      }
    }
    if (this.hills.length > 1) {
      this.rotateLeftMs -= dtMs;
      if (this.rotateLeftMs <= 0) {
        this.active = (this.active + 1) % this.hills.length;
        this.rotateLeftMs = this.rotateMs;
        this.holder = 0;
        this.contested = false;
        this.objectivesDirty = true;
        host.announce(`The claim moves to ${this.hill!.def.name}.`);
      }
    }
  }

  /** The clock holds at zero while the team behind is alone on the hill. */
  protected override overtime(): boolean {
    return this.holder !== 0 && this.holder !== this.leader() && this.leader() !== 0;
  }

  protected onTimeUp(host: ModeHost): void {
    this.endMatch(this.held[1] > this.held[2] ? 1 : this.held[2] > this.held[1] ? 2 : 0, PVP_NO_SLOT, host);
  }

  override objectives(): PvpObjectiveState[] {
    return this.hills.map((h, i) => ({
      id: h.index, kind: 'hill', owner: i === this.active ? this.holder : 0, capturer: i === this.active ? this.holder : 0,
      progress: i === this.active && this.holder !== 0 ? Math.min(1, this.held[this.holder] / this.scoreLimit) : 0,
      contested: i === this.active && this.contested, locked: i !== this.active, carrier: PVP_NO_SLOT,
      timerMs: i === this.active && this.hills.length > 1 ? Math.max(0, Math.round(this.rotateLeftMs)) : 0, pos: v3(h.def.pos),
    }));
  }

  override botGoal(_player: ModePlayer): BotGoal | null {
    const hill = this.hill;
    return hill ? { pos: v3(hill.def.pos), radius: hill.def.radius * 0.6, why: 'hill' } : null;
  }
}

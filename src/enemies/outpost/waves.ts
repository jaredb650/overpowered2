/**
 * The Outpost's wave loop. The swarm's `Waves` feeds packs from a roster and clears when the field is empty; this feeds
 * squads through the gates, one man at a time, and clears when nobody is left fighting, so prisoners do not hold it up.
 */
import type { Ctx } from '../../core/contracts';
import type { EnemyId, WavePhase, WaveSystem } from '../../core/gameplay';
import type { EnemyManager } from '../EnemyManager';
import { Commander } from '../commander';
import { composeOutpostWave, MAX_HOSTILE } from './doctrine';
import type { Outpost } from './index';
import { forcedOvertime } from './overtime/dev';
import { OT_BREAK_S, OvertimeLoop } from './overtime/loop';
import { FIRST_OT_ROUND } from './overtime/plan';

const INTERMISSION = 8;
const FIRST_WAVE_DELAY = 3;
const TICK_SECONDS = 3;
/** Between men walking through a gate, and between squads. Dread stretches the second: section 14.3, reinforcements hesitate. */
const MAN_GAP = 0.55;
const SQUAD_GAP = 3.5;

export class OutpostWaves implements WaveSystem {
  wave = 0;
  phase: WavePhase = 'intermission';
  nextWaveIn = 0;

  private queue: EnemyId[][] = [];
  private cursor = 0;
  private seat = 0;
  private clock = 0;
  private running = false;
  private lastTick = 0;
  /** Rounds 11 on (overtime/loop.ts). Built on first use, so a run that never reaches Overtime carries none of it. */
  private ot: OvertimeLoop | null = null;

  constructor(private readonly ctx: Ctx, private readonly o: Outpost, private readonly manager: EnemyManager) {}

  /** True once Overtime has begun this run. */
  get overtime(): boolean {
    return this.ot?.entered ?? false;
  }

  /** The Overtime loop, for the pieces that hook into it (stage 2's squads, the bosses, co-op) and for tests. */
  get overtimeLoop(): OvertimeLoop {
    return (this.ot ??= new OvertimeLoop(this.ctx, this.o, this.manager));
  }

  /**
   * 1A calls this once, when the player accepts Overtime on round 10's form. The Commander's things retire, and the break before
   * round 11 begins (60 s, with the supply pod). Every round after this is Overtime's.
   */
  enterOvertime(): void {
    const ot = this.overtimeLoop;
    if (ot.entered) return;
    this.running = true;
    this.phase = 'intermission';
    this.nextWaveIn = ot.enter();
    this.wave = Math.max(this.wave, FIRST_OT_ROUND - 1);
  }

  reset(): void {
    this.wave = 0;
    this.phase = 'intermission';
    this.nextWaveIn = 0;
    this.queue = [];
    this.cursor = this.seat = 0;
    this.running = false;
    this.manager.queued = 0;
    this.ot?.reset();
  }

  start(): void {
    this.reset();
    this.running = true;
    this.nextWaveIn = FIRST_WAVE_DELAY;
    this.ctx.audio.music('easy');
    const forced = Commander.forcedWave();
    // `?dev=1&cmdwave=20&ot=1`: straight into Overtime at that round, as if round 10's form had been accepted.
    if (forced >= FIRST_OT_ROUND && forcedOvertime()) this.enterOvertime();
    if (forced > 1) this.jumpTo(forced);
  }

  /** For tests: straight to a wave. */
  jumpTo(wave: number): void {
    this.running = true;
    this.wave = wave - 1;
    this.nextWaveIn = 0;
    this.phase = 'intermission';
  }

  update(): void {
    if (!this.running) return;
    const dt = this.ctx.time.dt;
    this.ot?.update(dt, this.phase !== 'intermission');
    if (this.phase === 'intermission') {
      this.nextWaveIn -= dt;
      const whole = Math.ceil(this.nextWaveIn);
      if (whole !== this.lastTick) {
        this.lastTick = whole;
        if (whole > 0 && whole <= TICK_SECONDS && this.wave > 0) this.ctx.audio.play('wave_tick');
      }
      if (this.nextWaveIn <= 0) this.begin(this.wave + 1);
      return;
    }
    if (this.phase === 'spawning') this.feed(dt);
    this.checkClear();
  }

  private begin(wave: number): void {
    const { ctx, manager } = this;
    if (this.ot?.entered && wave >= FIRST_OT_ROUND) {
      this.beginOvertime(wave);
      return;
    }
    this.wave = wave;
    manager.setWave(wave);
    this.queue = this.o.commander.compose(wave, composeOutpostWave(wave, Math.random));
    this.cursor = this.seat = 0;
    this.clock = 0.4;
    let total = 0;
    for (const squad of this.queue) total += squad.length;
    manager.queued = total;
    this.phase = 'spawning';
    if (wave >= 10) ctx.audio.music('hard');
    ctx.audio.play(wave >= 10 ? 'wave_start_hard' : 'wave_start');
    ctx.events.emit('wave:start', { wave, total, boss: false });
    this.o.onWaveStart();
  }

  private beginOvertime(wave: number): void {
    const { ctx } = this;
    this.wave = wave;
    this.queue = [];
    this.cursor = this.seat = 0;
    const total = this.ot!.begin(wave);
    this.phase = 'spawning';
    ctx.audio.music('hard');
    ctx.audio.play('wave_start_hard');
    ctx.events.emit('wave:start', { wave, total, boss: false });
    this.o.onWaveStart();
  }

  private feed(dt: number): void {
    if (this.ot?.entered && this.ot.round) {
      if (this.ot.allIn) this.phase = 'clearing';
      return;
    }
    if (this.cursor >= this.queue.length) {
      this.phase = 'clearing';
      return;
    }
    this.clock -= dt;
    if (this.clock > 0) return;
    const squad = this.queue[this.cursor]!;
    if (this.seat === 0) {
      // The rest of the wave waits outside the wire until there is room in the fight.
      if (this.o.hostile + squad.length > MAX_HOSTILE) return;
      this.o.formSquad(squad.length, undefined, squad);
      this.o.commander.onSquadFormed(this.cursor);
    }
    this.o.sendIn(squad[this.seat]!);
    this.manager.queued--;
    this.seat++;
    if (this.seat < squad.length) {
      this.clock = MAN_GAP;
      return;
    }
    this.seat = 0;
    this.cursor++;
    this.clock = SQUAD_GAP * this.o.dread.hesitation;
  }

  private checkClear(): void {
    const { ctx, manager } = this;
    const ot = this.ot;
    if (ot?.entered && ot.round && this.wave >= FIRST_OT_ROUND) {
      if (!ot.clear) return;
      ctx.audio.play('wave_clear');
      this.phase = 'intermission';
      ctx.events.emit('wave:clear', { wave: this.wave, bonus: ot.clearScore });
      ot.cleared(this.wave);
      this.nextWaveIn = OT_BREAK_S;
      return;
    }
    if (this.cursor < this.queue.length || manager.queued > 0 || this.o.hostile > 0 || this.o.commander.person.pending) return;
    const bonus = 500 + 150 * this.wave;
    ctx.audio.play('wave_clear');
    // The break begins before it is announced (as in enemies/waves.ts); its length is the villain's, set once he has heard the clear.
    this.phase = 'intermission';
    ctx.events.emit('wave:clear', { wave: this.wave, bonus });
    this.nextWaveIn = this.o.commander.intermission(this.wave, INTERMISSION);
  }
}

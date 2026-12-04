/**
 * Wave director for "The Sandbox" (`proving_ground`).
 *
 * Waves NEVER start automatically on run start. A later Phase 3 "Wave Control" terminal drives
 * `startWaves(rules)`, `stopWaves()`, and `setRules(rules)` (or emits `'proving:waves_control'`)
 * to start, stop, or change Crucible waves at runtime using the 8 exported survival-gate spawn points.
 */
import type { Ctx } from '../core/contracts';
import { crucibleRules } from '../contracts/crucible';
import type { CrucibleRules } from './rules';
import { Waves } from './waves';

declare module '../core/contracts' {
  interface GameEvents {
    /** Phase 3 Wave Control terminal hook: start, stop, or swap Crucible waves on The Sandbox. */
    'proving:waves_control':
      | { action: 'start'; rules?: CrucibleRules }
      | { action: 'stop'; clearAlive?: boolean }
      | { action: 'rules'; rules: CrucibleRules };
  }
}

export class ProvingGroundWaves extends Waves {
  private wavesArmed = false;
  private boundCtx: Ctx | null = null;

  override init(ctx: Ctx): void {
    super.init(ctx);
    this.boundCtx = ctx;
    ctx.events.on('proving:waves_control', msg => {
      if (msg.action === 'start') this.startWaves(msg.rules);
      else if (msg.action === 'stop') this.stopWaves(msg.clearAlive ?? false);
      else if (msg.action === 'rules') this.setRules(msg.rules);
    });
  }

  /** Whether the Wave Control terminal has armed active waves. */
  get active(): boolean {
    return this.wavesArmed;
  }

  /** No-op on automatic run start: waves stay idle until explicitly started by Wave Control. */
  override start(_rules?: CrucibleRules): void {
    this.wavesArmed = false;
    this.reset();
  }

  /** Explicit Wave Control hook: start Crucible waves from the 8 survival gates with optional custom rules. */
  startWaves(rules: CrucibleRules = crucibleRules()): void {
    this.wavesArmed = true;
    super.start(rules);
  }

  /** Explicit Wave Control hook: stop spawning waves immediately (optionally clearing live enemies). */
  stopWaves(clearAlive = false): void {
    this.wavesArmed = false;
    this.reset();
    if (clearAlive) this.boundCtx?.enemies?.killAll('lab');
  }

  /** Explicit Wave Control hook: replace active Crucible wave rules at runtime. */
  setRules(rules: CrucibleRules): void {
    if (this.wavesArmed) {
      super.start(rules);
    } else {
      this.adopt(rules);
    }
  }
}

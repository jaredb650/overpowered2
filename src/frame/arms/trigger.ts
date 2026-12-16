import type { ArmUpdateContext } from './types';

/** One queued tap per arm. Held fire never leaves a pending round on release. */
export class ArmTrigger {
  private remaining = 0;

  pull(dt: number, input: Pick<ArmUpdateContext, 'pressed' | 'held' | 'reloadPressed' | 'cyclePressed'>, ready: boolean): boolean {
    if (input.reloadPressed || input.cyclePressed) this.clear();
    else this.remaining = Math.max(0, this.remaining - dt);
    if (input.pressed) this.remaining = 0.115;
    if (!ready || (!input.held && !this.remaining)) return false;
    this.clear();
    return true;
  }

  clear(): void {
    this.remaining = 0;
  }
}

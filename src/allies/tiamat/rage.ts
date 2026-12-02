/**
 * Reusable low-health Rage state machine for TIAMAT (shared by ally TIAMAT and future Boss Phase 2).
 *
 * Ally defaults:
 *  - Enters rage at or below 30 % health (`enterFraction = 0.30`).
 *  - Exits rage once regenerated past 45 % health (`exitFraction = 0.45`, hysteresis avoids flicker).
 *  - A future story boss can pass `exitFraction: 1.1` to lock Phase 2 permanently once entered.
 *
 * Exposes flat, serializable state (`active`, `intensity`, `enteredAt`, `entries`) for co-op replication.
 */
import { clamp } from '../../core/math';

export interface TiamatRageConfig {
  /** Health fraction at or below which rage activates (default 0.30). */
  readonly enterFraction: number;
  /** Health fraction at or above which rage clears (default 0.45; set > 1 to lock Boss Phase 2). */
  readonly exitFraction: number;
  /** Multiplier on walk/charge movement speed while enraged. */
  readonly moveSpeedMult: number;
  /** Multiplier on body turn rate while enraged. */
  readonly turnRateMult: number;
  /** Multiplier on cooldown recovery rate while enraged (> 1 = shorter cooldowns). */
  readonly cooldownTickMult: number;
  /** Multiplier applied to `heavyRecovery` duration while enraged (< 1 = faster follow-up). */
  readonly heavyRecoveryMult: number;
  /** Visual ramp-up speed (units/s) for `intensity` when enraged. */
  readonly rampUpRate: number;
  /** Visual cool-down speed (units/s) for `intensity` when leaving rage. */
  readonly rampDownRate: number;
}

export const DEFAULT_TIAMAT_RAGE_CONFIG: TiamatRageConfig = {
  enterFraction: 0.30,
  exitFraction: 0.45,
  moveSpeedMult: 1.24,
  turnRateMult: 1.32,
  cooldownTickMult: 1.48,
  heavyRecoveryMult: 0.65,
  rampUpRate: 2.2,
  rampDownRate: 1.1,
};

export interface TiamatRageTransition {
  readonly entered: boolean;
  readonly exited: boolean;
}

const _NO_CHANGE: TiamatRageTransition = { entered: false, exited: false };
const _ENTERED: TiamatRageTransition = { entered: true, exited: false };
const _EXITED: TiamatRageTransition = { entered: false, exited: true };

export class TiamatRageState {
  active = false;
  /** Smoothed 0..1 visual rage drive (hotter weak spots, brighter crimson eyes, rage steam/embers). */
  intensity = 0;
  /** Clock timestamp (`ctx.time.elapsed`) of the most recent rage entry. */
  enteredAt = -1;
  /** Number of times rage has been entered in the current deployment. */
  entries = 0;
  /** When true, rage stays locked active regardless of health until cleared via `setForced(false, now)`. */
  forced = false;

  constructor(readonly config: TiamatRageConfig = DEFAULT_TIAMAT_RAGE_CONFIG) {}

  reset(): void {
    this.active = false;
    this.forced = false;
    this.intensity = 0;
    this.enteredAt = -1;
    this.entries = 0;
  }

  /**
   * Advances rage state from the current health fraction (`0..1`) and delta time `dt`.
   * Returns a pooled transition descriptor (zero heap allocations).
   */
  step(healthFraction: number, dt: number, now: number): TiamatRageTransition {
    const share = clamp(healthFraction, 0, 1);
    let transition = _NO_CHANGE;

    if (!this.forced) {
      if (!this.active && share > 0 && share <= this.config.enterFraction) {
        this.active = true;
        this.enteredAt = now;
        this.entries++;
        transition = _ENTERED;
      } else if (this.active && share >= this.config.exitFraction) {
        this.active = false;
        transition = _EXITED;
      }
    }

    const target = this.active ? 1 : 0;
    const rate = this.active ? this.config.rampUpRate : this.config.rampDownRate;
    if (this.intensity < target) {
      this.intensity = Math.min(target, this.intensity + rate * dt);
    } else if (this.intensity > target) {
      this.intensity = Math.max(target, this.intensity - rate * dt);
    }

    return transition;
  }

  /** Force rage on or off (for boss phase scripts, tests, or staged proofs). */
  setForced(on: boolean, now: number): TiamatRageTransition {
    this.forced = on;
    if (on && !this.active) {
      this.active = true;
      this.enteredAt = now;
      this.entries++;
      this.intensity = Math.max(this.intensity, 0.35);
      return _ENTERED;
    }
    if (!on && this.active) {
      this.active = false;
      return _EXITED;
    }
    return _NO_CHANGE;
  }

  get moveSpeedMult(): number {
    return this.active ? this.config.moveSpeedMult : 1;
  }

  get turnRateMult(): number {
    return this.active ? this.config.turnRateMult : 1;
  }

  get cooldownTickMult(): number {
    return this.active ? this.config.cooldownTickMult : 1;
  }

  get heavyRecoveryMult(): number {
    return this.active ? this.config.heavyRecoveryMult : 1;
  }
}

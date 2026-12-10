/**
 * Katana Iaido sheath state machine (pure, deterministic, testable without WebGL).
 *
 * Lifecycle:
 *   - Equipping the katana puts it in `sheathed` (left hip, in its saya).
 *   - First LMB or RMB click while `sheathed` plays the in-place draw slash (`drawing`), then enters `drawn`.
 *   - Shift (`dash`) + LMB/RMB click within `DASH_SLASH_WINDOW` (0.15 s) in either order while `sheathed`
 *     (or interrupting `sheathing`, or upgrading early `drawing`) triggers `dashSlashing`, then enters `drawn`.
 *   - While `drawn` and clean (no blood, no active swing/guard), after `autoSheathSeconds` (default 30 s) of
 *     inactivity the blade auto-sheathes (`sheathing` -> `sheathed`).
 *   - A bloody blade NEVER auto-sheathes. Pressing R (`reload`) while `drawn` plays the blood flick (`flicking`),
 *     clears the blood on the snap, then automatically transitions into `sheathing` -> `sheathed`.
 *   - Pressing R while `drawn` with a clean blade (or energy blade) goes straight into `sheathing` -> `sheathed`.
 *   - Attack clicks during `sheathing` draw again (or dash-slash if paired with dash); attack clicks during
 *     `flicking` cancel back to `drawn` so the click can attack immediately.
 */

export type KatanaSheathState =
  | 'sheathed'
  | 'drawing'
  | 'dashSlashing'
  | 'drawn'
  | 'flicking'
  | 'sheathing';

/** Seconds of clean inactivity before a drawn katana auto-sheathes. */
export const AUTO_SHEATH_SECONDS = 30;
/** Max seconds between Shift (dash) and click (either order) to trigger Dash Slash from the sheath. */
export const DASH_SLASH_WINDOW = 0.15;
/** Total duration of the in-place draw slash before returning to normal drawn stance. */
export const DRAW_SLASH_DURATION = 0.28;
/** Seconds into the in-place draw slash when the cut lands. */
export const DRAW_SLASH_IMPACT = 0.11;
/** Total duration of the Dash Slash motion (draw-cut during dash + brief follow-through stop). */
export const DASH_SLASH_DURATION = 0.34;
/** Total duration of the Jump-Jet Boost Slash motion (longer supersonic draw-cut + follow-through stop). */
export const BOOST_SLASH_DURATION = 0.42;
/** Seconds into Dash Slash when the blade clears the sheath mouth and begins cutting. */
export const DASH_SLASH_CLEAR_AT = 0.04;
/** Total duration of the blood flick (`katanaShake.ts`: wind 0.08, snap 0.10..0.167, drip 0.22, settle 0.27). */
export const FLICK_DURATION = 0.27;
export const FLICK_WHOOSH_AT = 0.15;
export const FLICK_CAST_AT = 0.17;
export const FLICK_DRIP_AT = 0.22;
/** Total duration of sheathing (`katanaDraw.ts` noto LIFT..HOME = 0.42 s + 0.10 s settle to HIP). */
export const SHEATH_DURATION = 0.52;
export const SHEATH_POINT_IN_AT = 0.26;
export const SHEATH_CLICK_AT = 0.42;

export interface SheathStepInput {
  dt: number;
  /** True on the frame LMB or RMB was pressed. */
  clickPressed: boolean;
  /** True on the frame Shift (`dash`) was pressed. */
  dashPressed: boolean;
  /** True on the frame R (`reload`) was pressed. */
  reloadPressed: boolean;
  /** True while a normal swing or guard is active in `drawn` state. */
  busy: boolean;
  /** True when `swordEnergy` mod is fitted (never bloody, no sheath). */
  energy: boolean;
  /** True when the player is committed to a cleave (cannot cancel into sheath). */
  committed?: boolean;
  /** True when the Jump Jet implant is equipped, upgrading Dash Slash into Boost Slash. */
  boost?: boolean;
}

export type SheathEvent =
  | 'startDrawSlash'
  | 'drawSlashImpact'
  | 'startDashSlash'
  | 'startFlick'
  | 'flickWhoosh'
  | 'flickClean'
  | 'flickDrip'
  | 'startSheath'
  | 'sheathSlide'
  | 'sheathClick'
  | 'interruptToAttack';

export class KatanaSheath {
  state: KatanaSheathState = 'sheathed';
  timer = 0;
  /** Elapsed player clock tracked locally for input-window comparisons. */
  clock = 0;
  /** Seconds the blade has sat idle and clean in `drawn`. */
  idleCleanTime = 0;
  /** Configurable auto-sheath timeout (defaults to 30 s; dev hook can shorten for tests/demos). */
  autoSheathSeconds = AUTO_SHEATH_SECONDS;
  /** True after a flesh hit with the steel blade until cleaned by the flick. */
  bloody = false;
  /** True if the current `sheathing` animation immediately followed a `flicking` blood shake. */
  sheathFromFlick = false;
  /** True while the active `dashSlashing` motion is a Jump-Jet Boost Slash. */
  dashIsBoost = false;

  private dashBufferedAt = -Infinity;
  private clickBufferedAt = -Infinity;
  /** True while an in-place draw slash was started from sheath and can still upgrade to Dash Slash on a late Shift. */
  private canUpgradeDrawToDash = false;
  private impactFired = false;
  private cueMask = 0;

  /** Reset on katana equip: starts sheathed at the left hip. Keeps existing `bloody` flag (BloodCoat persists). */
  onEquip(): void {
    this.state = 'sheathed';
    this.timer = 0;
    this.idleCleanTime = 0;
    this.sheathFromFlick = false;
    this.dashIsBoost = false;
    this.dashBufferedAt = -Infinity;
    this.clickBufferedAt = -Infinity;
    this.canUpgradeDrawToDash = false;
    this.impactFired = false;
    this.cueMask = 0;
  }

  /** Full run reset (new run / respawn). */
  reset(): void {
    this.onEquip();
    this.clock = 0;
    this.bloody = false;
  }

  /** Called on every flesh hit with the katana. Energy blade cauterizes and never bloodies. */
  markBloody(energy: boolean): void {
    if (energy) return;
    this.bloody = true;
    this.idleCleanTime = 0;
  }

  /** Resets clean idle timer when an attack, hit, or guard occurs. */
  noteActivity(): void {
    this.idleCleanTime = 0;
  }

  /** True when the regular Melee state machine should handle inputs (normal katana controls). */
  get isDrawn(): boolean {
    return this.state === 'drawn';
  }

  /** True when the Iaido viewmodel layer (`ExecHands`) should render the katana/sheath instead of the standard sword rig. */
  get ownsViewmodel(): boolean {
    return this.state !== 'drawn';
  }

  /** Immediately enters the in-place draw slash (`drawing`) from any sheath state without dash-upgrade (Knee Flurry). */
  forceDrawSlash(out: SheathEvent[] = []): SheathEvent[] {
    out.length = 0;
    this.dashBufferedAt = -Infinity;
    this.clickBufferedAt = -Infinity;
    this.sheathFromFlick = false;
    this.enterDrawSlash(out);
    this.canUpgradeDrawToDash = false;
    return out;
  }

  /** Immediately snaps the katana into `drawn` stance (used by shockwave ground slams so the blade slams visibly). */
  snapDrawn(): void {
    this.state = 'drawn';
    this.timer = 0;
    this.idleCleanTime = 0;
    this.sheathFromFlick = false;
    this.dashBufferedAt = -Infinity;
    this.clickBufferedAt = -Infinity;
    this.canUpgradeDrawToDash = false;
    this.impactFired = false;
    this.cueMask = 0;
  }

  /**
   * Advances the sheath state machine by `input.dt` and writes any events triggered this frame into `out`
   * (zero-allocation when caller passes a reusable array).
   */
  step(input: SheathStepInput, out: SheathEvent[] = []): SheathEvent[] {
    out.length = 0;
    const { dt, clickPressed, dashPressed, reloadPressed, busy, energy } = input;
    if (energy && this.bloody) this.bloody = false;
    this.clock += dt;

    if (dashPressed) this.dashBufferedAt = this.clock;
    if (clickPressed) this.clickBufferedAt = this.clock;

    const withinDashWindow =
      this.clock - this.dashBufferedAt <= DASH_SLASH_WINDOW &&
      this.clock - this.clickBufferedAt <= DASH_SLASH_WINDOW;

    switch (this.state) {
      case 'sheathed': {
        this.timer += dt;
        if (withinDashWindow && (clickPressed || dashPressed)) {
          this.enterDashSlash(out, input.boost === true);
        } else if (clickPressed) {
          this.enterDrawSlash(out);
        }
        break;
      }

      case 'drawing': {
        // Click-then-Shift within 0.15 s upgrades the nascent draw slash into a Dash Slash (or Boost Slash).
        if (this.canUpgradeDrawToDash && dashPressed && withinDashWindow) {
          this.enterDashSlash(out, input.boost === true);
          break;
        }
        this.timer += dt;
        if (!this.impactFired && this.timer >= DRAW_SLASH_IMPACT) {
          this.impactFired = true;
          this.canUpgradeDrawToDash = false;
          out.push('drawSlashImpact');
        }
        if (this.timer >= DRAW_SLASH_DURATION) {
          this.state = 'drawn';
          this.timer = 0;
          this.idleCleanTime = 0;
          this.canUpgradeDrawToDash = false;
        }
        break;
      }

      case 'dashSlashing': {
        this.timer += dt;
        const duration = this.dashIsBoost ? BOOST_SLASH_DURATION : DASH_SLASH_DURATION;
        if (this.timer >= duration) {
          this.state = 'drawn';
          this.timer = 0;
          this.idleCleanTime = 0;
          this.dashIsBoost = false;
        }
        break;
      }

      case 'drawn': {
        this.timer += dt;
        // Never allow sheath-only dash slash when already drawn.
        if (busy || this.bloody) {
          this.idleCleanTime = 0;
        } else {
          this.idleCleanTime += dt;
        }
        if (reloadPressed && !input.committed) {
          if (this.bloody && !energy) {
            this.enterFlick(out);
          } else {
            this.enterSheath(false, out);
          }
        } else if (!busy && !this.bloody && this.idleCleanTime >= this.autoSheathSeconds) {
          this.enterSheath(false, out);
        }
        break;
      }

      case 'flicking': {
        if (clickPressed) {
          this.state = 'drawn';
          this.timer = 0;
          this.idleCleanTime = 0;
          out.push('interruptToAttack');
          break;
        }
        this.timer += dt;
        if ((this.cueMask & 1) === 0 && this.timer >= FLICK_WHOOSH_AT) {
          this.cueMask |= 1;
          out.push('flickWhoosh');
        }
        if ((this.cueMask & 2) === 0 && this.timer >= FLICK_CAST_AT) {
          this.cueMask |= 2;
          this.bloody = false;
          out.push('flickClean');
        }
        if ((this.cueMask & 4) === 0 && this.timer >= FLICK_DRIP_AT) {
          this.cueMask |= 4;
          out.push('flickDrip');
        }
        if (this.timer >= FLICK_DURATION) {
          this.enterSheath(true, out);
        }
        break;
      }

      case 'sheathing': {
        if (withinDashWindow && (clickPressed || dashPressed)) {
          this.enterDashSlash(out, input.boost === true);
          break;
        }
        if (clickPressed) {
          this.enterDrawSlash(out);
          break;
        }
        this.timer += dt;
        if ((this.cueMask & 1) === 0 && this.timer >= SHEATH_POINT_IN_AT) {
          this.cueMask |= 1;
          out.push('sheathSlide');
        }
        if ((this.cueMask & 2) === 0 && this.timer >= SHEATH_CLICK_AT) {
          this.cueMask |= 2;
          out.push('sheathClick');
        }
        if (this.timer >= SHEATH_DURATION) {
          this.state = 'sheathed';
          this.timer = 0.2; // Already at HIP pose; skip initial raise from LOW.
          this.idleCleanTime = 0;
          this.sheathFromFlick = false;
        }
        break;
      }
    }

    return out;
  }

  private enterDrawSlash(out: SheathEvent[]): void {
    this.state = 'drawing';
    this.timer = 0;
    this.idleCleanTime = 0;
    this.dashIsBoost = false;
    this.impactFired = false;
    this.canUpgradeDrawToDash = true;
    this.cueMask = 0;
    out.push('startDrawSlash');
  }

  private enterDashSlash(out: SheathEvent[], boost: boolean): void {
    this.state = 'dashSlashing';
    this.timer = 0;
    this.idleCleanTime = 0;
    this.dashIsBoost = boost;
    this.canUpgradeDrawToDash = false;
    this.dashBufferedAt = -Infinity;
    this.clickBufferedAt = -Infinity;
    this.cueMask = 0;
    out.push('startDashSlash');
  }

  private enterFlick(out: SheathEvent[]): void {
    this.state = 'flicking';
    this.timer = 0;
    this.idleCleanTime = 0;
    this.cueMask = 0;
    out.push('startFlick');
  }

  private enterSheath(fromFlick: boolean, out: SheathEvent[]): void {
    this.state = 'sheathing';
    this.timer = 0;
    this.idleCleanTime = 0;
    this.sheathFromFlick = fromFlick;
    this.cueMask = 0;
    out.push('startSheath');
  }
}

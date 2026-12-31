/**
 * The flying-knee slow-motion beat (single player only, kill or not). Only for a knee that is part of a kick chain (owner,
 * 2026-12-31; `Kick.ts`), and 1.5 s only with the katana in hand; with a gun it is `KNEE_QUICK_HOLD_S`, the undo that much sooner.
 *
 * Timeline (real time from contact):
 *  - t = 0: play `knee_first_hit` (2D, exempt from slow-mo), snap world + player time to 0.01x (`kneeSlow`,
 *    fadeIn = 0, fadeOut = 0, slowPlayer = true). Mouse look stays live at real speed; the shockwave and flash
 *    run on real time. Replaces flying-knee hit-stop so there is no extra freeze on top.
 *  - t = 1.5 - UNDO_TRANSIENT_S (~1.15 s): start `knee_slowmo_undo` (2D, exempt) via `audio.playTracked`.
 *  - t = 1.5 s (timed from `AudioContext.currentTime` of the scheduled start + `UNDO_TRANSIENT_S`, falling back
 *    to `realDt` only when no audio clock is running): snap world + player time back (restoring Focus if active).
 *  - Re-trigger guard: another flying-knee hit during the hold or within 0.3 s after release does not restart
 *    the beat (only normal hit sounds play).
 *  - Abort: player death, cutscene start (parked/holstered), or leaving play immediately snaps time back and
 *    stops `knee_slowmo_undo`.
 *  - Co-op: no slow-mo (`ctx.coop` / `ctx.time.gate`). Plays `knee_first_hit` at contact and `knee_slowmo_undo`
 *    with its transient at ~0.4 s for the kicker; teammates hear `knee_land` (`knee_first_hit`) positionally.
 */
import { UNDO_TRANSIENT_S } from '../../audio/catalog';
import type { AudioPlayHandle, Ctx } from '../../core/contracts';

export const KNEE_SLOW_ID = 'kneeSlow';
export const KNEE_SLOW_SCALE = 0.01;
export const KNEE_HOLD_S = 1.5;
/** With no katana in hand (owner, 2026-12-31): "just do a quick slow-mo and then a launch". */
export const KNEE_QUICK_HOLD_S = 0.55;
export const KNEE_UNDO_AT_S = KNEE_HOLD_S - UNDO_TRANSIENT_S;
export const KNEE_COOLDOWN_S = 0.3;
export const KNEE_COOP_UNDO_AT_S = 0.4;

type BeatPhase = 'idle' | 'holding' | 'undoing';

export class KneeBeat {
  private phase: BeatPhase = 'idle';
  private elapsed = 0;
  /** This beat's length, seconds. */
  private hold = KNEE_HOLD_S;
  private cooldown = 0;
  private undoHandle: AudioPlayHandle | null = null;
  private undoReleaseAt = Number.NaN;
  private undoFallbackLeft = 0;
  private lastAudioClock = -1;

  /** Invoked immediately after the slow-mo beat releases naturally and snaps time back to 1x. */
  onRelease: (() => void) | null = null;
  /** Invoked when the beat is aborted (death, cutscene, holster, co-op, or reset). */
  onAbort: (() => void) | null = null;

  constructor(private readonly ctx: Ctx) {
    const events = ctx.events as Ctx['events'] | undefined;
    events?.on('player:died', () => this.abort());
    events?.on('execution:abort', () => this.abort());
    events?.on('game:state', e => {
      if (e.to !== 'playing') this.abort();
    });
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  /**
   * Called on flying-knee contact (once per swing's contact). Returns true when a single-player slow-mo beat is
   * active (so `Kick` skips its own hit-stop on top of the beat). `hold` is how long it lasts.
   */
  onContact(hold = KNEE_HOLD_S): boolean {
    const c = this.ctx;
    const coop = Boolean(c.coop || c.time.gate);
    if (coop) {
      c.audio.play('knee_first_hit', { unaffectedByTime: true, pitchJitter: 0 });
      const delay = Math.max(0, KNEE_COOP_UNDO_AT_S - UNDO_TRANSIENT_S);
      c.audio.play('knee_slowmo_undo', { delay, unaffectedByTime: true, pitchJitter: 0 });
      return false;
    }

    // Re-trigger guard: during the hold or within 0.3 s after release, do not restart the beat.
    if (this.phase !== 'idle' || this.cooldown > 0) {
      return this.phase !== 'idle';
    }
    if (c.player.alive === false || c.player.parked === true) return false;

    this.phase = 'holding';
    this.hold = hold;
    this.elapsed = 0;
    this.undoHandle = null;
    this.undoReleaseAt = Number.NaN;
    this.undoFallbackLeft = 0;
    this.lastAudioClock = c.audio.clock?.() ?? -1;

    c.audio.play('knee_first_hit', { unaffectedByTime: true, pitchJitter: 0 });
    c.time.pushScale(KNEE_SLOW_ID, KNEE_SLOW_SCALE, 0, 0, true);
    return true;
  }

  /**
   * Restarts the full 1.5 s slow-mo hold from now (called on Knee Flurry F press) and reschedules
   * `knee_slowmo_undo` so its transient lands on the new release.
   */
  restartHold(): void {
    if (this.phase === 'idle') return;
    if (this.undoHandle) {
      this.undoHandle.stop(0.02);
      this.undoHandle = null;
    }
    this.phase = 'holding';
    this.hold = KNEE_HOLD_S;
    this.elapsed = 0;
    this.undoReleaseAt = Number.NaN;
    this.undoFallbackLeft = 0;
    this.lastAudioClock = this.ctx.audio.clock?.() ?? -1;
  }

  /** Advances the beat on real wall time (`ctx.time.realDt`). Safe to call every frame even while dead/holstered. */
  update(realDt: number): void {
    const c = this.ctx;
    if (this.phase === 'idle') {
      if (this.cooldown > 0 && !c.time.paused) this.cooldown = Math.max(0, this.cooldown - realDt);
      return;
    }

    if (c.player.alive === false || c.player.parked === true || c.coop || c.time.gate) {
      this.abort();
      return;
    }
    const audioClock = c.audio.clock?.() ?? -1;
    if (c.time.paused) {
      this.lastAudioClock = audioClock;
      return;
    }

    let stepDt = realDt;
    if (audioClock >= 0) {
      if (this.lastAudioClock >= 0 && audioClock > this.lastAudioClock) {
        stepDt = Math.min(audioClock - this.lastAudioClock, 0.5);
      }
      this.lastAudioClock = audioClock;
    }

    if (this.phase === 'holding') {
      this.elapsed += stepDt;
      const undoAt = this.hold - UNDO_TRANSIENT_S;
      if (this.elapsed >= undoAt) {
        this.startUndo(this.elapsed - undoAt);
      }
      return;
    }

    // Phase: 'undoing' — release right on the transient using the Web Audio clock when available.
    const useAudio = Number.isFinite(this.undoReleaseAt) && audioClock >= 0;
    this.undoFallbackLeft -= stepDt;

    if (useAudio) {
      // `audioClock` is the Web Audio render clock (slightly ahead of speaker output by outputLatency, which roughly
      // matches GPU presentation latency). Releasing directly when `audioClock >= undoReleaseAt` lands the visual snap
      // right on the speaker transient (measured within ±1 frame on live capture).
      if (audioClock >= this.undoReleaseAt || this.undoFallbackLeft <= -0.25) {
        this.release();
      }
    } else if (this.undoFallbackLeft <= realDt * 0.5) {
      this.release();
    }
  }

  private startUndo(overshoot: number): void {
    const c = this.ctx;
    const opts = { unaffectedByTime: true, pitchJitter: 0 };
    const hasTracked = typeof c.audio.playTracked === 'function';
    const handle = hasTracked ? c.audio.playTracked!('knee_slowmo_undo', opts) : null;
    const audioClock = c.audio.clock?.() ?? -1;

    if (handle && Number.isFinite(handle.startedAt) && audioClock >= 0) {
      this.undoHandle = handle;
      this.undoReleaseAt = handle.startedAt + UNDO_TRANSIENT_S;
      this.undoFallbackLeft = UNDO_TRANSIENT_S;
    } else {
      if (!hasTracked) c.audio.play('knee_slowmo_undo', opts);
      this.undoHandle = null;
      this.undoReleaseAt = Number.NaN;
      this.undoFallbackLeft = Math.max(0, UNDO_TRANSIENT_S - overshoot);
    }
    this.phase = 'undoing';
  }

  private release(): void {
    this.ctx.time.popScale(KNEE_SLOW_ID);
    this.undoHandle = null;
    this.undoReleaseAt = Number.NaN;
    this.undoFallbackLeft = 0;
    this.elapsed = 0;
    this.phase = 'idle';
    this.cooldown = KNEE_COOLDOWN_S;
    this.onRelease?.();
  }

  /** Immediately snaps time back and stops `knee_slowmo_undo` (death, cutscene, state leave). */
  abort(): void {
    if (this.undoHandle) {
      this.undoHandle.stop(0.02);
      this.undoHandle = null;
    }
    if (this.phase !== 'idle') {
      this.ctx.time.popScale(KNEE_SLOW_ID);
    }
    this.phase = 'idle';
    this.elapsed = 0;
    this.undoReleaseAt = Number.NaN;
    this.undoFallbackLeft = 0;
    this.onAbort?.();
  }

  /** Full reset between runs/tests. */
  reset(): void {
    this.abort();
    this.cooldown = 0;
  }
}

import type { Ctx } from './contracts';
import { FrameWindow, ping } from './performanceReports';

/** Local evidence for the pause menu. No storage, network, or dependency on report consent. */
export type FrameIssue = 'graphics' | 'busy' | 'limit' | 'slow' | 'stutter' | 'smooth';
export type FrameSample = ReturnType<FrameWindow['take']> & {
  issue: FrameIssue;
  quality: number;
  width: number;
  height: number;
  ping: number;
  host: boolean;
  sustained: boolean;
  highPing: boolean;
};

/** Sample visible play once per displayed frame, even when a co-op host takes multiple simulation steps. */
export class FrameHealth {
  private frames = new FrameWindow();
  private last = -1;
  private warmUntil = 0;
  private reduced = 0;
  private slow = 0;
  private near30 = 0;
  private previous?: FrameSample;

  interrupt(): void {
    this.last = -1;
    this.frames.clear();
    this.reduced = this.slow = this.near30 = 0;
    this.previous = undefined;
  }

  update(ctx: Ctx, now: number, workMs: number): FrameSample | undefined {
    const dt = now - this.last;
    // Skip a new map's shader warmup, tab switches and long suspensions. Preserve ordinary hitches.
    if (this.last < 0 || dt >= 1500 || dt < 0) {
      this.interrupt();
      this.warmUntil = now + 2500;
    }
    this.last = now;
    if (now < this.warmUntil || dt <= 0) return;
    const r = ctx.render;
    const drs = r.dynamicResolution;
    if (drs?.enabled && drs.scale <= 0.78 && !drs.starved) this.reduced++;
    if (dt > 22) this.slow++;
    if (Math.abs(dt - 1000 / 30) < 1.5) this.near30++;
    this.frames.add(dt, workMs, r.drawCalls?.() ?? 0, ctx.enemies?.alive?.length ?? 0);
    if (!this.frames.due(4)) return;

    const sample = this.frames.take();
    const n = sample.frames;
    const size = r.renderSize?.();
    const quality = r.qualityLevel ?? 2;
    const latency = ping(ctx);
    // CPU time includes graphics submission and waiting. Neither that nor a low FPS proves the cause.
    const busy = sample.cpuMs >= 16 && sample.cpuMs >= 0.65 * sample.durationMs / n;
    let issue: FrameIssue = 'smooth';
    if (sample.fps < 46 && this.slow >= n * 0.45) {
      if (!busy && this.near30 > n * 0.9) issue = 'limit';
      else if (busy) issue = 'busy';
      else if (this.reduced >= n * 0.7) issue = 'graphics';
      else issue = 'slow';
    } else if (sample.spikes >= 4 || sample.worstMs >= 120) issue = 'stutter';
    this.slow = this.near30 = this.reduced = 0;
    const prev = this.previous;
    const result = {
      ...sample, issue, quality, width: size?.width ?? 0, height: size?.height ?? 0, ping: latency,
      host: !!ctx.coop?.hosting, highPing: latency >= 150 && (prev?.ping ?? 0) >= 150,
      sustained: prev?.issue === issue && prev.quality === quality,
    };
    this.previous = result;
    return result;
  }
}

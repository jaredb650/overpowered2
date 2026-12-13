import type { Ctx, GameState } from '../core/contracts';
import type { FrameSample } from '../core/frameHealth';
import { platform } from '../core/perfDevice';
import { ACTIVE } from '../contracts/select';
import { resetLoad } from '../gore/load';
import { PHYSICAL_BODY_COUNTS } from '../enemies/alwaysOn';
import { BUILD } from '../net/build';
import { graphicsProfile, type GraphicsProfile } from '../render/quality';
import { GORE_LEVELS, MESS_NAMES, QUALITY_LEVELS, type Settings } from './settings';

// Independent of saved graphics preferences. A pre-existing Auto preset is not consent.
const ADAPTIVE_KEY = 'op2.adaptive.v1';

/** Separate the browser's hints from observed trouble. This stays on the device. */
export class PerformanceGuide {
  readonly profile: GraphicsProfile;
  readonly browser = platform(navigator.userAgent);
  sample?: FrameSample;
  private autoLevel: number;
  private choice?: boolean;
  private warned = false;
  private sampledSettings = '';
  change = '';

  constructor(private readonly ctx: Ctx, private readonly settings: Settings) {
    this.profile = ctx.render?.graphicsProfile ?? graphicsProfile('Unknown');
    this.autoLevel = this.profile.level;
    try {
      const stored = localStorage.getItem(ADAPTIVE_KEY);
      if (stored !== null) this.choice = stored === 'on';
    } catch { /* Leave adaptation off when storage is blocked. */ }
    if (this.choice !== undefined) ctx.render?.setAdaptive?.(this.choice);
  }

  get adaptive(): boolean { return this.choice === true; }

  /** Claim the single offer before showing it. Escape, a reload, and closing the tab
   * all leave it declined. If we cannot remember a refusal, only offer the Settings switch. */
  claimOffer(): boolean {
    const s = this.sample;
    if (this.choice !== undefined || !s?.sustained || this.ctx.coop || this.ctx.pvp?.active) return false;
    if (s.issue !== 'graphics' && s.issue !== 'busy' && s.issue !== 'slow' && !(s.issue === 'stutter' && s.spikes >= 4)) return false;
    try {
      if (localStorage.getItem(ADAPTIVE_KEY) !== null) return false;
      localStorage.setItem(ADAPTIVE_KEY, 'off');
      this.choice = false;
      return true;
    } catch { return false; }
  }

  setAdaptive(enabled: boolean): void {
    this.choice = enabled;
    try { localStorage.setItem(ADAPTIVE_KEY, enabled ? 'on' : 'off'); } catch { /* Session only. */ }
    this.ctx.render?.setAdaptive?.(enabled);
    if (!enabled) {
      resetLoad();
      this.autoLevel = this.profile.level;
      if (this.settings.autoQuality) this.settings.quality = this.autoLevel;
      this.change = '';
    }
  }

  get recommended(): number {
    const s = this.sample;
    // Only try a lower preset after two bad windows despite substantial downscaling.
    // Never chase clock caps, busy game frames, a single hitch or a network problem.
    if (this.adaptive && s?.sustained && s.issue === 'graphics') {
      return Math.min(this.autoLevel, Math.max(0, s.quality - 1));
    }
    return this.autoLevel;
  }

  record(sample: FrameSample): string {
    this.change = '';
    this.sample = sample;
    this.sampledSettings = this.options();
    if (this.warned) return '';
    const notice = this.profile.gpu === 'Software' ? 'Software rendering'
      : sample.highPing ? 'High ping'
      : sample.sustained && sample.issue !== 'smooth' ? sample.issue === 'stutter' ? 'Frame stalls' : 'Low frame rate' : '';
    if (!notice) return '';
    this.warned = true;
    return notice + ' · Settings → Performance';
  }

  /** Rebuilding buffers and shaders during a fight makes the next frame worse. */
  atRest(state: GameState): boolean {
    const s = this.settings;
    if (!this.adaptive || !s.autoQuality || (state !== 'paused' && state !== 'menu') || this.ctx.coop || this.ctx.pvp?.active) return false;
    const level = this.recommended;
    if (level >= s.quality) return false;
    this.autoLevel = s.quality = level;
    this.change = 'Auto lowered graphics to ' + QUALITY_LEVELS[level] + ' after sustained low FPS.';
    return true;
  }

  chooseAuto(): void {
    this.autoLevel = this.settings.quality = this.recommended;
    this.settings.autoQuality = true;
    this.change = '';
  }

  reset(): void {
    if (this.adaptive) this.setAdaptive(false);
    this.sample = undefined;
    this.sampledSettings = '';
    this.autoLevel = this.settings.quality = this.profile.level;
    this.change = '';
    this.warned = false;
  }

  /** Optional one-click reduction. Never turn up a manually reduced effects setting. */
  lighter() {
    const s = this.settings;
    const low = this.recommended === 0 || this.sample?.issue === 'busy';
    return {
      bodies: Math.min(s.bodies, PHYSICAL_BODY_COUNTS.indexOf(low ? 4 : 6)),
      mess: Math.min(s.mess, low ? 0 : 1),
      gore: Math.min(s.gore, low ? 0 : 1),
    };
  }

  videoWarnings(): string[] {
    const s = this.settings;
    const lines: string[] = [];
    if (this.profile.gpu === 'Software') lines.push('Software rendering detected. Turn on browser graphics acceleration and restart the browser.');
    if (s.quality === 3) lines.push('Ultra uses 4× anti-aliasing and heavier reflections. Try High first if FPS drops.');
    else if (!s.autoQuality && s.quality > this.recommended) lines.push('Above the recommended preset. Try Auto · ' + QUALITY_LEVELS[this.recommended] + '.');
    if (PHYSICAL_BODY_COUNTS[s.bodies]! > 8) lines.push('More than 8 physical bodies adds CPU work in crowds. Try 4 or 6.');
    if (s.fov >= 110) lines.push('A wide field of view can draw more of the scene. Try 90° if fights slow down.');
    return lines;
  }

  goreWarnings(): string[] {
    const lines: string[] = [];
    if (this.settings.mess === 3) lines.push('Everything keeps up to 200 bodies. Try Clear at wave break if longer runs slow down.');
    if (this.settings.gore === 2) lines.push('Excessive adds blood and debris physics. Try Full if impacts stutter.');
    return lines;
  }

  get advice(): string {
    const s = this.sample;
    const lines: string[] = [];
    if (this.change) lines.push(this.change);
    if (s?.highPing) lines.push(s.host ? 'A guest has high ping. Check their connection.' : 'High ping. Check your connection and pause downloads.');
    if (s && s.issue !== 'smooth' && !this.change && this.profile.gpu !== 'Software') {
      if (s.issue === 'limit') lines.push('Frames are close to 30 FPS. Check frame limits and power saving.');
      if (s.issue === 'busy') lines.push('Long game frames. Try fewer physical bodies and close busy tabs.');
      if (s.issue === 'stutter') lines.push('Frame stalls detected. Check background apps and recording overlays.');
      if (s.issue === 'graphics') lines.push(s.quality ? 'FPS dropped at reduced resolution. Try a lower graphics preset.' : 'FPS dropped even on Low. Check the active GPU and power mode.');
      if (s.issue === 'slow') lines.push('Slow frames. Check power saving, other apps and browser limits.');
    }
    if (this.browser.browser === 'Opera' && (s?.highPing || (s && s.issue !== 'smooth'))) {
      lines.push(s.highPing ? 'In Opera GX, check the network limiter.' : 'In Opera GX, check the CPU and RAM limiters.');
    }
    if (this.browser.os === 'Windows' && /^Intel (?:HD|UHD|Iris)/i.test(this.profile.gpu)) {
      lines.push('Have a dedicated GPU? Select High performance for this browser in Windows graphics settings.');
    }
    return lines.join(' ');
  }

  private options(): string {
    const s = this.settings;
    return [(s.autoQuality ? 'Auto ' : '') + QUALITY_LEVELS[s.quality], this.adaptive ? 'Adaptive on' : 'Adaptive off', PHYSICAL_BODY_COUNTS[s.bodies] + ' physical bodies',
      'Mess ' + MESS_NAMES[s.mess], 'Gore ' + GORE_LEVELS[s.gore], 'FOV ' + s.fov].join(' · ');
  }

  /** The player can choose to copy this short report. No session IDs, raw user agent or URLs. */
  details(): string {
    const { browser, major, os } = this.browser;
    const s = this.sample;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const current = this.options();
    const parts = [
      'OP2 ' + BUILD, ACTIVE.def.id, ACTIVE.map, browser + ' ' + major, os, this.profile.gpu,
      (navigator.hardwareConcurrency || '?') + ' threads',
    ];
    if (memory) parts.push('RAM hint ~' + memory + ' GiB');
    parts.push(this.sampledSettings || current);
    if (s) {
      parts.push(s.width + '×' + s.height, s.fps + ' FPS', '1% low ' + s.low,
        s.spikes + ' frames ≥50 ms', 'worst ' + s.worstMs + ' ms', 'game ' + s.cpuMs + ' ms', s.draws + ' draws', s.enemies + ' enemies');
      if (s.ping >= 0) parts.push((s.host ? 'slowest guest ' : 'ping ') + s.ping + ' ms');
      if (this.sampledSettings !== current) parts.push('Changed since sample to ' + current);
    }
    return parts.join(' · ');
  }
}

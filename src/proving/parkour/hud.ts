import { div, Label, Shown, span } from '../../ui/dom';
import { PARKOUR_SPLITS, type ParkourTimer } from './timer';
import './parkour.css';

export const PARKOUR_RESTART_CODE = 'Backspace';
const RESTART_HINT = '[Backspace] Restart at Start';

const PAIRS = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0'));
const MILLIS = Array.from({ length: 1_000 }, (_, i) => String(i).padStart(3, '0'));

export function timeText(ms: number | null): string {
  if (ms === null) return '—';
  const minutes = Math.floor(ms / 60_000);
  return `${PAIRS[minutes] ?? minutes}:${PAIRS[Math.floor(ms / 1_000) % 60]}.${MILLIS[ms % 1_000]}`;
}

export function deltaText(ms: number, digits = 3): string {
  const sign = ms > 0 ? '+' : ms < 0 ? '−' : '';
  return `${sign}${(Math.abs(ms) / 1_000).toFixed(digits)} s`;
}

export function deltaClass(ms: number | null): string {
  return ms === null || ms === 0 ? '' : ms < 0 ? 'pk-faster' : 'pk-slower';
}

export class ParkourHud {
  private readonly minutes = document.createTextNode('00');
  private readonly seconds = document.createTextNode('00');
  private readonly millis = document.createTextNode('000');
  private readonly section = new Label(span('pk-section'));
  private readonly delta = new Label(span('pk-delta'));
  private readonly best = new Label(span('pk-best'));
  private readonly banner = new Label(div('pk-banner'));
  private readonly hint = new Shown(span('pk-hint', RESTART_HINT));
  private readonly wrap = div('op pk-hud',
    div('pk-hud-main', this.section.el,
      div('pk-clock', this.minutes, ':', this.seconds, '.', this.millis),
      this.delta.el),
    div('pk-hud-meta', this.best.el, this.hint.el),
    this.banner.el,
  );
  private readonly shown = new Shown(this.wrap);
  private lastMs = 0;
  private bestMs: number | null | undefined;
  private split = -1;
  private splitDelta: number | null = null;
  private finished: ParkourTimer['lastRun'] = null;

  constructor() {
    this.hide();
    this.wrap.setAttribute('aria-label', 'Parkour timer');
    document.body.appendChild(this.wrap);
  }

  update(timer: ParkourTimer, visible: boolean, restart: boolean): void {
    this.shown.set(visible);
    if (!visible) return;
    this.hint.set(restart);
    this.writeTime(timer.elapsedMs);
    if (timer.records.bestMs !== this.bestMs) {
      this.bestMs = timer.records.bestMs;
      this.best.set(`PB ${timeText(this.bestMs)}`);
    }
    const running = timer.status === 'Running';
    const finish = timer.status === 'Finished';
    const section = timer.sectionIndex;
    this.section.set(running ? PARKOUR_SPLITS[section].name : finish ? 'Finish' : 'Ready at Start Gate');
    const delta = running ? timer.splitDeltaMs : null;
    if (section !== this.split || delta !== this.splitDelta) {
      this.split = section;
      this.splitDelta = delta;
      this.delta.set(delta === null ? '' : `${PARKOUR_SPLITS[section - 1].name} ${deltaText(delta, 2)}`);
      this.delta.el.className = `pk-delta ${deltaClass(delta)}`;
    }
    const run = finish ? timer.lastRun : null;
    if (run !== this.finished) {
      this.finished = run;
      this.banner.set(run ? `RUN COMPLETE · ${timeText(run.timeMs)} · ${run.newBest ? 'NEW BEST!' : deltaText(run.deltaMs!)}` : '');
    }
  }

  /** Reuse the text nodes and preformatted sub-minute values on every running frame. */
  private writeTime(ms: number): void {
    if (ms === this.lastMs) return;
    const minute = Math.floor(ms / 60_000);
    if (minute !== Math.floor(this.lastMs / 60_000)) this.minutes.data = PAIRS[minute] ?? String(minute);
    const second = Math.floor(ms / 1_000) % 60;
    if (second !== Math.floor(this.lastMs / 1_000) % 60) this.seconds.data = PAIRS[second];
    const millisecond = ms % 1_000;
    if (millisecond !== this.lastMs % 1_000) this.millis.data = MILLIS[millisecond];
    this.lastMs = ms;
  }

  hide(): void { this.shown.set(false); }
  dispose(): void { this.wrap.remove(); }
}

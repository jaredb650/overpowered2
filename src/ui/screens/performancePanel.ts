import { performanceVisit } from '../../core/performanceReports';
import { PHYSICAL_BODY_LABELS } from '../../enemies/alwaysOn';
import { div, h, span } from '../dom';
import type { PerformanceGuide } from '../performance';
import { GORE_LEVELS, MESS_NAMES, QUALITY_LEVELS, type Settings } from '../settings';
import { menuButton } from './parts';
import type { NavItem } from './nav';

export function warningText() {
  const el = h('p', 'perf-warning');
  el.setAttribute('role', 'status');
  return el;
}

export function performancePanel(guide: PerformanceGuide, settings: Settings, controls: NavItem[], apply: () => void) {
  const info = span('gd-h');
  const readings = div('perf-readings');
  const warning = warningText();
  const summary = h('p', 'nt-p');
  const changes = h('p', 'nt-p');
  const note = h('p', 'nt-p');
  note.setAttribute('role', 'status');
  const fallback = h('textarea', 'perf-copy');
  fallback.hidden = true;
  fallback.readOnly = true;
  fallback.setAttribute('aria-label', 'Performance summary to copy');

  const reduce = menuButton('Reduce effects', () => {
    Object.assign(settings, guide.lighter());
    apply();
    note.textContent = 'Effects saved. Graphics quality is unchanged.';
  });
  const copy = menuButton('Copy performance summary', async () => {
    const text = guide.details();
    try {
      await navigator.clipboard.writeText(text);
      note.textContent = 'Copied. Paste the summary into your feedback.';
    } catch {
      note.textContent = 'Select and copy this summary.';
      fallback.value = text;
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
    }
  });
  for (const button of [reduce, copy]) button.el.classList.add('mi-small');

  const metric = (label: string, value: string) => div('perf-metric', span('', label), span('', value));
  const refresh = () => {
    const { profile, browser, sample } = guide;
    const visit = performanceVisit();
    info.textContent = [profile.gpu === 'Unknown' ? 'GPU hidden' : profile.gpu, browser.browser, browser.os, visit && 'Visit ' + visit].filter(Boolean).join('  ·  ');
    readings.replaceChildren(...(sample ? [
      metric('FPS', String(sample.fps)), metric('1% low', String(sample.low)),
      metric('Worst frame', sample.worstMs + ' ms'),
      metric(sample.host ? 'Guest ping' : 'Ping', sample.ping < 0 ? '—' : sample.ping + ' ms'),
    ] : [span('nt-p', 'Play for a few seconds, then pause to check frame rate and network delay.')]));
    const source = sample ? 'Recent play on ' + QUALITY_LEVELS[sample.quality] + ' · ' + sample.width + '×' + sample.height +
      ' · ' + sample.cpuMs + ' ms per frame in the game loop. ' : '';
    const reason = guide.recommended < profile.level ? 'Based on recent frame times.' : profile.reason;
    summary.textContent = source + 'Auto recommends ' + QUALITY_LEVELS[guide.recommended] + '. ' +
      (reason && profile.gpu !== 'Software' ? reason + ' ' : '') +
      (guide.adaptive ? 'Adaptive can scale resolution and effects. Auto can lower the preset at a solo pause or in the menu.'
        : 'Auto picks a starting preset. With adaptive optimization off, quality stays fixed during play.');
    warning.textContent = [guide.advice, ...guide.videoWarnings(), ...guide.goreWarnings()].filter(Boolean).join('\n');
    const next = guide.lighter();
    changes.textContent = 'Reduced effects · Physical bodies ' + PHYSICAL_BODY_LABELS[next.bodies] +
      ' · Mess ' + MESS_NAMES[next.mess] + ' · Gore ' + GORE_LEVELS[next.gore];
    note.textContent = '';
    fallback.hidden = true;
  };

  const el = div('gd-panel perf-panel',
    info, readings, summary, div('set-list', ...controls.map(item => item.el)), warning,
    div('perf-actions', reduce.el, copy.el), changes, note, fallback);
  return { el, rows: [...controls, reduce, copy], refresh };
}

import { div, h, Label, Num, span } from '../../ui/dom';
import { button } from '../menu';
import { registerTerminalPage } from '../registry';
import type { SandboxActions } from '../sandbox';
import { deltaClass, deltaText, timeText } from './hud';
import { PARKOUR_SPLITS } from './timer';

registerTerminalPage<SandboxActions>({
  terminal: 'parkour',
  id: 'parkour',
  title: 'Timer',
  render(host, api) {
    const { sandbox } = api;
    const timer = sandbox.parkour;
    const status = new Label(span('pk-status-value'));
    const last = new Label(span('pk-status-value'));
    const best = new Label(span('pk-status-value'));
    const count = new Num(span('pk-status-value'));
    const card = div('pk-status',
      stat('Status', status.el),
      stat('Last Run', last.el),
      stat('Personal Best', best.el),
      stat('Completed Runs', count.el),
    );
    const rows = PARKOUR_SPLITS.map(({ name }) => {
      const section = h('th', '', name);
      section.scope = 'row';
      const last = h('td');
      const best = h('td');
      const delta = h('td');
      return { row: h('tr', '', section, last, best, delta), last, best, delta };
    });
    const headers = ['Section', 'Last Split', 'Best Split', 'Delta'].map(name => {
      const header = h('th', '', name);
      header.scope = 'col';
      return header;
    });
    const table = h('table', 'pk-table', h('thead', '', h('tr', '', ...headers)), h('tbody', '', ...rows.map(r => r.row)));
    table.setAttribute('aria-label', 'Parkour section splits');

    const transit = button('Teleport to Start Gate', () => {
      const why = sandbox.teleportToParkourStart();
      if (why) api.note(why, 'warn');
    });
    const abort = button('Abort Run', () => {
      timer.abort();
      sync();
      api.note('Run aborted.');
    }, 'ghost');
    const reset = button('Reset Personal Best', () => {
      timer.resetPersonalBest();
      sync();
      api.note('Parkour records cleared.', 'ok');
    }, 'warn');
    reset.title = 'Clears the saved time, splits and completed run count.';

    host.append(
      card,
      table,
      div('pk-actions', transit, abort, reset),
      div('pt-lede', 'Fit the Jump Jet implant in Procurement to reach the final tower deck.'),
    );

    let lastRun: typeof timer.lastRun | undefined;
    let records: typeof timer.records | undefined;
    let state: typeof timer.status | undefined;
    function sync(): void {
      if (state !== timer.status) {
        state = timer.status;
        status.set(state);
        abort.hidden = state !== 'Running';
        transit.textContent = state === 'Running' ? 'Restart at Start Gate' : 'Teleport to Start Gate';
      }
      if (lastRun === timer.lastRun && records === timer.records) return;
      lastRun = timer.lastRun;
      records = timer.records;
      last.set(timeText(lastRun?.timeMs ?? null));
      best.set(timeText(records.bestMs));
      count.set(records.completedRuns);
      reset.disabled = records.completedRuns === 0 && records.bestMs === null && records.bestSplits.every(ms => ms === null);
      rows.forEach((r, i) => {
        const prev = lastRun?.splits[i] ?? null;
        const pb = timer.records.bestSplits[i];
        const delta = prev === null || pb === null ? null : prev - pb;
        r.last.textContent = timeText(prev);
        r.best.textContent = timeText(pb);
        r.delta.textContent = delta === null ? '—' : deltaText(delta);
        r.delta.className = deltaClass(delta);
      });
    }
    function tick(): void {
      if (!card.isConnected) return;
      sync();
      requestAnimationFrame(tick);
    }
    sync();
    requestAnimationFrame(tick);
  },
});

function stat(label: string, value: HTMLElement): HTMLElement {
  return div('', span('pk-status-label', label), value);
}

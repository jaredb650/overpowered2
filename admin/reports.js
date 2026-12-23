import { labels, preset, browser, matches, incidents, unfinishedStarts, stats, breakdown } from './report-data.js';

const pageSize = 20;
const num = n => n.toLocaleString();
const plural = (count, singular, multiple = singular + 's') => num(count) + ' ' + (count === 1 ? singular : multiple);
const one = n => n == null ? '—' : n.toFixed(1);
const duration = ms => ms < 60000 ? Math.round(ms / 1000) + 's' :
  (ms >= 3600000 ? Math.floor(ms / 3600000) + 'h ' : '') + Math.floor(ms / 60000) % 60 + 'm';
const when = at => new Date(at).toLocaleString(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
});
const join = values => values.filter(Boolean).join(' · ');
const shortId = row => row.session.slice(0, 8);
const context = row => join([row.map, row.beat || row.contract, row.role]);
const kindName = row => row.kind === 'ready' && row.stream === 'performance' ? 'Performance ready' : labels[row.kind];
const summary = row => row.kind === 'play' ? one(row.fps) + ' FPS · ' + duration(row.durationMs) :
  row.note || join([row.code, row.exception, row.stage, row.trail?.findLast(([,name]) => !/^(warn|error):/.test(name))?.[1], row.shader?.id]) || context(row);

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function pair(top, bottom) {
  const box = el('div');
  box.append(el('span', top), el('small', bottom));
  return box;
}
function card(title, value, hint) {
  const box = el('article');
  box.append(el('h3', title), el('strong', value), el('small', hint));
  return box;
}
function publicFields({ key, ...fields }) {
  return fields;
}

export function createReports({ $, request, table, button }) {
  const dialog = $('#record-dialog');
  const range = $('#range');
  const kind = $('#kind');
  const state = $('#state');
  const group = $('#group');
  const search = $('#search-records');
  const detailStatus = $('#detail-status');
  const streams = ['diagnostics', 'performance'];
  let bugs = false, started = false, loading = false, generation = 0;
  let page = 0, rows = [], filtered = [], cursors = {}, errors = {};
  let selected, saving = false;

  function select(name) {
    const active = name === 'bugs' || name === 'telemetry';
    $('#records').hidden = range.hidden = $('#report-summary').hidden = !active;
    if (!active) return;
    bugs = name === 'bugs';
    $('#record-title').textContent = bugs ? 'Issue inbox' : 'Event log';
    $('#record-info').textContent = bugs
      ? 'Player reports come from F8. Automatic events include errors, stalls and interruptions. Closing a tab can also interrupt a visit. Retries count once here.'
      : 'Includes all uploaded diagnostics and performance windows, including retries. Times are shown in your local time zone.';
    $('#status-filter').hidden = !bugs;
    $('#group-filter').hidden = bugs;
    kind.replaceChildren(new Option('All events', ''));
    for (const [value, label] of Object.entries(labels)) {
      if (!bugs || ['feedback', 'fatal', 'error', 'stall', 'interrupted'].includes(value)) kind.add(new Option(label, value));
    }
    if (!bugs) kind.add(new Option('Unfinished starts', 'unfinished'));
    state.value = '';
    page = 0;
    if (started) render();
    else refresh();
  }

  function refresh() {
    generation++;
    started = true;
    page = 0;
    rows = [];
    errors = {};
    cursors = { diagnostics: null, performance: null };
    return load();
  }
  const partial = () => streams.some(s => cursors[s] !== undefined);
  async function load() {
    const version = generation;
    const hours = Number(range.value);
    loading = true;
    errors = {};
    render();
    await Promise.all(streams.map(async stream => {
      // Bound automatic reads. Resume each stream independently on a partial failure.
      for (let i = 0; i < 8 && cursors[stream] !== undefined; i++) {
        try {
          const result = await request('/records', { stream, hours, cursor: cursors[stream] });
          if (version !== generation) return;
          rows.push(...result.rows);
          rows.sort((a, b) => b.at - a.at);
          cursors[stream] = result.cursor || undefined;
          render();
        } catch (e) {
          if (version === generation) errors[stream] = e.message;
          return;
        }
      }
    }));
    if (version !== generation) return;
    loading = false;
    render();
  }

  function renderSummary() {
    const box = $('#report-summary');
    const pending = !rows.length && (partial() || loading);
    const metric = (title, value, hint) => card(title, pending ? '—' : value, hint);
    if (bugs) {
      const n = test => filtered.filter(test).length;
      box.replaceChildren(
        metric('Needs attention', num(n(r => r.state === 'Open' || r.state === 'Investigating')), 'Open or investigating'),
        metric('Player reports', num(n(r => r.kind === 'feedback')), plural(n(r => r.hasImage), 'screenshot')),
        metric('Fatal errors', num(n(r => r.kind === 'fatal')), plural(n(r => r.kind === 'stall'), 'stall') + ' · ' + plural(n(r => r.kind === 'interrupted'), 'interruption')),
      );
    } else {
      const s = stats(filtered);
      box.replaceChildren(
        metric('Reporting visits', num(s.visits), plural(filtered.length, 'matching record')),
        metric('Sampled play', duration(s.ms), plural(s.windows, 'gameplay window')),
        metric('Average FPS', one(s.fps), s.ms ? one(s.hitches) + ' hitches per min' : 'No gameplay in selection'),
      );
    }
  }
  function renderComparison() {
    const show = !bugs && filtered.some(row => row.kind === 'play');
    $('#comparison').hidden = !show;
    if (!show) return;
    const label = group.selectedOptions[0].text;
    $('#compare-title').textContent = 'Performance by ' + label.toLowerCase();
    table('#breakdown', [label, 'Visits', 'Sampled', 'FPS', 'Worst 1% low', 'Hitches/min'],
      breakdown(filtered, group.value).map(s => [
        s.name, num(s.visits), duration(s.ms), one(s.fps), one(s.low), one(s.hitches),
      ]), 'No gameplay windows.');
  }

  function render() {
    const query = search.value.trim().toLowerCase();
    const unfinished = !bugs && kind.value === 'unfinished';
    const source = bugs ? incidents(rows) : unfinished ? unfinishedStarts(rows) : rows;
    filtered = source.filter(r => (unfinished || !kind.value || kind.value === r.kind) &&
      (!bugs || !state.value || state.value === r.state) && matches(r, query));
    const count = filtered.length;
    const pending = partial();
    const status = loading ? 'Loading…' : pending ? 'Partial results.' : 'Complete for this period.';
    $('#coverage').textContent = status + ' ' + plural(count, 'match', 'matches') + ' in ' + plural(rows.length, 'loaded record') + '.';
    const warnings = Object.entries(errors).map(([stream, error]) => stream + ' — ' + error);
    if (unfinished) warnings.push('Last checkpoint after three minutes of silence. Missing uploads can look like crashes.');
    $('#report-warning').textContent = warnings.join(' ');
    $('#load-older').hidden = loading || !pending;
    $('#load-older').textContent = Object.keys(errors).length ? 'Retry loading' : 'Load older records';
    $('#download').disabled = loading || !count;
    renderSummary();
    renderComparison();
    const pages = Math.ceil(count / pageSize);
    page = Math.max(0, Math.min(page, pages - 1));
    const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
    table('#events', [bugs ? 'Report' : 'Event', 'Visit / build', 'System', bugs ? 'Status' : 'Map / role', 'Received', ''],
      visible.map(r => {
        const label = pair(kindName(r) + (r.hasImage ? ' · Screenshot' : ''), summary(r));
        label.className = 'event-label ' + r.kind;
        const action = button('Inspect', () => inspect(r));
        action.setAttribute('aria-label', 'Inspect ' + kindName(r) + ' at ' + when(r.at));
        return [label, pair(shortId(r), r.build), pair(join([browser(r), r.os]), r.gpu),
          bugs ? el('span', r.state, 'badge ' + r.state) : pair(r.map || '—', r.role), when(r.at), action];
      }), loading ? 'Loading records…' : pending ? 'No matches in loaded records.' : 'No matching records for this period.');
    $('#page-actions').hidden = pages < 2;
    $('#page-number').textContent = 'Page ' + (page + 1) + ' of ' + pages;
    $('#previous').disabled = !page;
    $('#next').disabled = page + 1 >= pages;
    if (dialog.open) timeline();
  }

  function resetPage() { page = 0; render(); }
  function turn(delta) {
    page += delta;
    render();
    $('#events').scrollIntoView({ block: 'start' });
  }
  range.onchange = refresh;
  $('#load-older').onclick = load;
  search.oninput = kind.onchange = state.onchange = resetPage;
  group.onchange = renderComparison;
  $('#previous').onclick = () => turn(-1);
  $('#next').onclick = () => turn(1);
  $('#clear-records').onclick = () => {
    search.value = kind.value = state.value = '';
    resetPage();
  };
  $('#download').onclick = () => {
    const contents = { exportedAt: new Date().toISOString(), hours: Number(range.value), partial: partial(),
      view: bugs ? 'bugs' : 'telemetry', records: filtered.map(publicFields) };
    const blob = new Blob([JSON.stringify(contents, null, 2)], { type: 'application/json' });
    const link = el('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'op2-' + contents.view + '-' + contents.exportedAt.slice(0, 10) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  function timeline() {
    const visit = rows.filter(r => r.session === selected.session).reverse();
    $('#timeline-count').textContent = plural(visit.length, 'upload');
    $('#timeline-range').textContent = 'In order of receipt, across all filters in this period.' +
      (partial() ? ' More records may be available.' : '');
    $('#timeline').replaceChildren(...visit.map(row => {
      const item = button('', () => inspect(row));
      item.append(el('time', when(row.at)), el('span', kindName(row)), el('small', summary(row)));
      if (row.key === selected.key) item.setAttribute('aria-current', 'true');
      return item;
    }));
  }

  function addTriage(body, row) {
    const actions = el('div', null, 'triage');
    const choices = el('select');
    choices.setAttribute('aria-label', 'Report status');
    for (const value of ['Open', 'Investigating', 'Resolved', 'Dismissed']) choices.add(new Option(value, value));
    choices.value = row.state;
    const save = button('Save status', async () => {
      if (saving || choices.value === row.state) return;
      save.disabled = choices.disabled = saving = true;
      detailStatus.textContent = 'Saving…';
      try {
        const result = await request('/triage', { key: row.key, state: choices.value });
        if (selected !== row) return;
        for (const item of rows) {
          if (item.session === row.session && item.id === row.id && item.state) item.state = result.state;
        }
        render();
        $('#raw-fields').textContent = JSON.stringify(publicFields(row), null, 2);
        detailStatus.textContent = 'Status saved.';
      } catch (error) { detailStatus.textContent = error.message; }
      finally { saving = choices.disabled = false; save.disabled = choices.value === row.state; }
    });
    save.disabled = true;
    choices.onchange = () => { save.disabled = choices.value === row.state; detailStatus.textContent = ''; };
    actions.append(el('h3', 'Status'), choices, save);
    body.append(actions);
  }
  function addScreenshot(body, row) {
    const show = button('View screenshot', async () => {
      show.disabled = true;
      show.textContent = 'Loading screenshot…';
      try {
        const { image } = await request('/screenshot', { key: row.key });
        if (selected !== row || !dialog.open || !show.isConnected) return;
        const img = el('img');
        img.alt = 'Screenshot attached to this player report';
        img.onerror = () => { img.replaceWith(el('p', 'Could not display this screenshot.')); };
        img.src = image;
        show.replaceWith(img);
      } catch (error) {
        show.textContent = 'Retry screenshot';
        show.disabled = false;
        if (selected === row) detailStatus.textContent = error.message;
      }
    });
    body.append(show);
  }
  function inspect(row) {
    if (saving) return;
    selected = row;
    detailStatus.textContent = '';
    $('#delete-word').value = '';
    $('#delete-record').disabled = true;
    $('#delete-confirm').open = false;
    $('#detail-title').textContent = kindName(row);
    const body = $('#record-body');
    body.replaceChildren(el('p', join([when(row.at), row.stream, 'Build ' + row.build])));
    if (row.state) addTriage(body, row);
    if (row.note) body.append(el('blockquote', row.note));
    if (row.hasImage) addScreenshot(body, row);
    const facts = el('dl');
    function fact(label, value) {
      if (value !== '' && value != null) facts.append(el('dt', label), el('dd', value));
    }
    fact('Visit ID', row.session);
    fact('System', join([browser(row), row.os, row.gpu]));
    fact('Hardware', join([row.cores && row.cores + ' threads', row.ram && '~' + row.ram + ' GiB']));
    fact('Graphics', join([preset(row), row.width && row.width + ' × ' + row.height, row.safe && 'Safe mode']));
    fact('Game', join([row.map, row.contract, row.beat, row.role]));
    fact('Error', join([row.code, row.exception, row.stage]));
    fact('Asset', row.asset);
    if (row.shader) {
      const s = row.shader;
      const status = ok => ok == null ? 'unknown' : ok ? 'passed' : 'failed';
      fact('Shader', s.id);
      fact('Compile', join(['Vertex ' + status(s.vertexOK), 'Fragment ' + status(s.fragmentOK), 'Link ' + status(s.linked)]));
      fact('WebGL context', s.lost ? 'Lost' : 'Active');
    }
    if (row.ms != null) fact('Elapsed', (row.ms / 1000).toFixed(2) + 's');
    if (row.kind === 'play') {
      fact('Gameplay', join([duration(row.durationMs), one(row.fps) + ' FPS', one(row.low) + ' FPS at 1% low']));
      fact('Frame times', join([row.p95Ms != null && one(row.p95Ms) + ' ms at p95', one(row.worstMs) + ' ms worst', row.spikes + ' hitches']));
      fact('Workload', join([one(row.cpuMs) + ' ms CPU', num(row.draws) + ' draws', row.enemies + ' enemies']));
      if (row.ping >= 0) fact('Ping', row.ping + ' ms');
    }
    body.append(facts);
    if (row.shader) for (const [key, label] of [['vertex','Vertex shader'], ['fragment','Fragment shader'], ['program','Program linker']]) {
      if (row.shader[key]) body.append(el('h3', label), el('pre', row.shader[key]));
    }
    if (row.trail?.length) {
      body.append(el('h3', 'Recent game events'), el('p', row.trail.map(([ms, name]) =>
        (ms / 1000).toFixed(1) + 's ' + name).join(' → ')));
    }
    if (Array.isArray(row.frames) && row.frames.length) body.append(el('h3', 'Stack frames'), el('pre', row.frames.join('\n')));
    const raw = el('details');
    const fields = el('pre', JSON.stringify(publicFields(row), null, 2));
    fields.id = 'raw-fields';
    raw.append(el('summary', 'All recorded fields'), fields);
    body.append(raw);
    timeline();
    if (!dialog.open) dialog.showModal();
    $('#close-detail').focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }

  $('#delete-word').oninput = e => { $('#delete-record').disabled = saving || e.target.value !== 'DELETE'; };
  $('#delete-record').onclick = async () => {
    const row = selected;
    if (!row || saving || $('#delete-word').value !== 'DELETE') return;
    saving = $('#delete-record').disabled = true;
    detailStatus.textContent = 'Deleting…';
    try {
      await request('/delete-record', { key: row.key, confirm: 'DELETE' });
      rows = rows.filter(r => r.key !== row.key);
      dialog.close();
      render();
    } catch (error) {
      detailStatus.textContent = error.message;
      $('#delete-word').value = '';
    } finally { saving = false; }
  };
  dialog.oncancel = e => { if (saving) e.preventDefault(); };
  $('#close-detail').onclick = () => { if (!saving) dialog.close(); };
  dialog.onclose = () => {
    selected = null;
    $('#record-body').replaceChildren();
    $('#timeline').replaceChildren();
  };

  function clear() {
    generation++;
    dialog.close();
    selected = null;
    rows = filtered = [];
    search.value = '';
    for (const id of ['events', 'breakdown', 'timeline', 'record-body', 'report-summary']) $('#' + id).replaceChildren();
  }
  return { select, refresh, clear };
}

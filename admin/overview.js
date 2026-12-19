import { badge, icon } from './ui.js';

const formatDay = date => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const dayKey = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// Contact creation and opt-in are different events. Group creation dates in
// local calendar days, including today, even across daylight saving changes.
export function contactDays(contacts, count, today = new Date()) {
  const days = new Map();
  for (let i = count - 1; i >= 0; --i) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    days.set(day.getTime(), { day, value: 0 });
  }
  for (const contact of contacts) {
    const point = days.get(dayKey(new Date(contact.joined)));
    if (point) point.value++;
  }
  return [...days.values()];
}

export function contactChart($) {
  const period = $('#period'), plot = $('#plot'), trend = $('#trend'), note = $('#chart-note');
  let audience, days = [];

  function draw() {
    const width = plot.clientWidth, height = plot.clientHeight;
    if (!width || !height || !days.length) return;
    const max = Math.max(...days.map(p => p.value));
    const step = Math.max(1, Math.ceil(max / 4));
    const left = max > 999 ? 41 : 32, right = width - 26, base = height - 28;
    const dx = (right - left) / (days.length - 1);
    const x = i => left + i * dx;
    const y = value => base - (base - 12) * value / (4 * step);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    function element(tag, attrs, parent = svg) {
      const node = document.createElementNS(svg.namespaceURI, tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      parent.append(node);
      return node;
    }
    const grad = element('linearGradient', { id: 'wash', x1: 0, x2: 0, y1: 0, y2: 1 });
    element('stop', { offset: 0, 'stop-color': 'var(--chart)', 'stop-opacity': '.25' }, grad);
    element('stop', { offset: 1, 'stop-color': 'var(--chart)', 'stop-opacity': '.02' }, grad);
    for (let i = 0; i <= 4; i++) {
      const level = y(step * i);
      element('line', { x1: left, x2: right, y1: level, y2: level, stroke: 'var(--line)', 'stroke-dasharray': i ? '3 4' : '' });
      element('text', { x: left - 10, y: level + 4, 'text-anchor': 'end' }).textContent = i * step;
    }
    const ticks = Math.min(6, Math.max(2, Math.floor((right - left) / 75)));
    for (let i = 0; i <= ticks; i++) {
      const n = Math.round(i * (days.length - 1) / ticks);
      element('text', { x: x(n), y: height - 4, 'text-anchor': 'middle' }).textContent = formatDay(days[n].day);
    }

    const last = days.length - 1;
    let line = 'M' + left + ' ' + y(days[0].value);
    for (let i = 1; i < days.length; ++i) {
      const bend = dx * .36;
      line += ' C' + (x(i-1) + bend) + ' ' + y(days[i-1].value) + ' ' +
        (x(i) - bend) + ' ' + y(days[i].value) + ' ' + x(i) + ' ' + y(days[i].value);
    }
    element('path', { d: line + ' L' + right + ' ' + base + ' H' + left + 'Z', fill: 'url(#wash)' });
    element('path', { d: line, fill: 'none', stroke: 'var(--chart)', 'stroke-width': 2.5, 'stroke-linecap': 'round' });
    if (days.length <= 7) days.forEach((p,i) => element('circle', { cx: x(i), cy: y(p.value), r: 3, fill: 'var(--chart)' }));
    const cursor = element('line', { y1: 10, y2: base, stroke: 'var(--chart)', 'stroke-dasharray': '4 4' });
    const point = element('circle', { r: 5, stroke: 'var(--panel)', 'stroke-width': 2, fill: 'var(--chart)' });
    const info = document.createElement('output');
    const scrub = document.createElement('input');
    scrub.type = 'range';
    scrub.min = 0;
    scrub.max = last;
    scrub.value = last;
    scrub.setAttribute('aria-label', 'Daily new contacts');
    scrub.style.insetInline = (left - 8) + 'px ' + (width - right - 8) + 'px';
    function show(active) {
      const i = active ? Number(scrub.value) : last;
      const { day, value } = days[i];
      point.setAttribute('cx', x(i));
      point.setAttribute('cy', y(value));
      cursor.setAttribute('x1', x(i));
      cursor.setAttribute('x2', x(i));
      cursor.setAttribute('opacity', active ? '1' : '0');
      info.textContent = formatDay(day) + ' · ' + value + (value === 1 ? ' contact' : ' contacts');
      scrub.setAttribute('aria-valuetext', info.textContent);
      info.hidden = !active;
      if (active) {
        info.style.left = Math.min(width - info.offsetWidth, Math.max(0, x(i) - info.offsetWidth / 2)) + 'px';
        info.style.top = (y(value) - 42) + 'px';
      }
    }
    scrub.onpointermove = e => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      scrub.value = Math.round((e.clientX - plot.getBoundingClientRect().left - left) / dx);
      show(true);
    };
    scrub.onfocus = scrub.oninput = () => show(true);
    scrub.onpointerleave = scrub.onblur = () => show(scrub.matches(':focus-visible'));
    plot.replaceChildren(svg, scrub, info);
    show(false);
  }

  function update(data) {
    audience = data;
    period.disabled = !data;
    trend.replaceChildren();
    plot.replaceChildren();
    note.textContent = '';
    if (!data) {
      days = [];
      plot.textContent = 'Contact history unavailable. Refresh to try again.';
      return;
    }
    days = contactDays(data.contacts, Number(period.value));
    const count = days.reduce((n, day) => n + day.value, 0);
    const total = document.createElement('strong');
    total.textContent = count.toLocaleString() + (data.more ? '+' : '');
    trend.append(total, count === 1 ? ' contact added' : ' contacts added');
    note.textContent = data.more ? 'Based on the latest 2,000 contacts only.' : 'By creation date, including contacts who later opted out.';
    draw();
  }
  new ResizeObserver(draw).observe(plot);
  period.onchange = () => update(audience);
  return update;
}

export function recentDonations(container, rows, money, date) {
  container.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.append(icon('tips'), 'Paid tips will appear here.');
    container.append(empty);
  }
  for (const row of rows.slice(0, 3)) {
    const item = document.createElement('div');
    item.className = 'recent-row donation';
    const when = document.createElement('span');
    when.textContent = date(row.time * 1000);
    const amount = document.createElement('strong');
    amount.textContent = money(row.amount - row.refunded, row.currency);
    item.append(icon('tips'), amount, when, paymentStatus(row));
    container.append(item);
  }
}

export function paymentStatus(row) {
  if (row.disputed) return badge('Disputed', 'red');
  if (!row.refunded) return badge('Paid', 'green');
  return badge(row.amount === row.refunded ? 'Refunded' : 'Partial refund', 'amber');
}

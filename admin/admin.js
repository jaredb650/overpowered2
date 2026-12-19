import { badge, icon } from './ui.js';
import { contactChart, paymentStatus, recentDonations } from './overview.js';
import { setupNavigation, pageHeading } from './navigation.js';
import { createCampaigns } from './campaigns.js';
import { createReports } from './reports.js';

const $ = selector => document.querySelector(selector);
const api = 'https://op2-admin.jaredb650.workers.dev';
const number = n => n.toLocaleString();
const date = value => new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
let credential, audience;
const notice = message => { $('#notice').textContent = message; };

for (const root of [document, $('#preview-template').content]) {
  for (const item of root.querySelectorAll('[data-icon]')) item.replaceWith(icon(item.dataset.icon));
}
const updateChart = contactChart($);

function logout() {
  $('#palette').close();
  credential = null;
  campaigns.clear();
  reports.clear();
  $('main').hidden = true;
  window.google?.accounts.id.disableAutoSelect();
  location.reload();
}
$('#logout').onclick = logout;
window.addEventListener('pageshow', e => { if (e.persisted) logout(); });
async function request(route, data) {
  const headers = credential ? { Authorization: 'Bearer ' + credential } : {};
  if (data) headers['Content-Type'] = 'application/json';
  const response = await fetch(api + route, {
    method: data ? 'POST' : 'GET', headers, credentials: 'omit', redirect: 'error', cache: 'no-store',
    body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(30000),
  });
  if (response.status === 401 && !$('main').hidden) logout();
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Request failed. Try again.');
  return result;
}

// The login screen opens only after the server accepts the Google credential.
// Credentials stay in this tab's memory and never enter URLs or web storage.
async function signIn({ credential: token }) {
  if (!token || credential) return;
  $('#access').textContent = 'Checking access…';
  credential = token;
  try {
    campaigns.setDrafts(await request('/drafts'));
  } catch (e) {
    credential = null;
    $('#access').textContent = e.message;
    return;
  }
  $('#login').hidden = true;
  $('main').hidden = false;
  tab('home');
  // Only the verified token's expiry is used here. The API enforces authentication separately.
  const { exp } = JSON.parse(atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
  setTimeout(logout, Math.max(0, exp * 1000 - Date.now()));
  await refresh(false);
}

async function start() {
  if (window.top !== window.self) return;
  try {
    const { clientId } = await request('/config');
    if (!clientId) throw Error();
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    const google = window.google.accounts.id;
    google.initialize({ client_id: clientId, callback: signIn, auto_select: false });
    google.renderButton($('#google'), { theme: 'filled_black', size: 'large', shape: 'rectangular' });
    $('#access').textContent = 'Use the owner’s Google account to continue.';
  } catch {
    $('#access').textContent = 'Google sign-in is unavailable. Check your connection and try again.';
    $('#retry').hidden = false;
    $('#retry').onclick = () => location.reload();
  }
}

function button(text, click) {
  const el = document.createElement('button');
  el.textContent = text;
  el.onclick = click;
  return el;
}

function table(target, labels, rows, empty) {
  const container = $(target);
  if (!rows.length) {
    const message = document.createElement('p');
    message.className = 'empty';
    message.textContent = empty;
    container.replaceChildren(message);
    return;
  }
  const el = document.createElement('table');
  const head = el.createTHead().insertRow();
  for (const label of labels) {
    const th = document.createElement('th');
    th.textContent = label;
    head.append(th);
  }
  const body = el.createTBody();
  for (const data of rows) {
    const row = body.insertRow();
    data.forEach((item, i) => {
      const cell = row.insertCell();
      cell.dataset.label = labels[i];
      cell.append(item);
    });
  }
  container.replaceChildren(el);
}

const reports = createReports({ $, request, table, button });
function tab(name) {
  for (const section of document.querySelectorAll('.tab')) section.hidden = section.id !== name;
  if (name === 'people') showPeople();
  reports.select(name);
  pageHeading($, name);
  window.scrollTo(0, 0);
  $('#overview').focus({ preventScroll: true });
}

const campaigns = createCampaigns({ $, request, table, button, date, notice, tab });

setupNavigation({ $, tab, campaigns, logout });

function showPeople() {
  if (!audience) return;
  const filter = $('#filter').value.trim().toLowerCase();
  const contacts = audience.contacts.filter(c => c.email.toLowerCase().includes(filter));
  table('#subscribers', ['Email', 'Contact created', 'Status', ''], contacts.map(c => [
    c.email, date(c.joined), c.optedOut ? badge('Opted out', 'gray') : badge('Subscribed', 'green'), button('Remove', async e => {
      if (!confirm('Remove ' + c.email + ' from OP2 Updates? This keeps their other subscriptions intact.')) return;
      const el = e.currentTarget;
      el.disabled = true;
      try {
        await request('/remove', { id: c.id, confirm: 'REMOVE' });
        await loadAudience();
      } catch (error) { $('#people-status').textContent = error.message; }
      finally { el.disabled = false; }
    }),
  ]), filter ? 'No matching email addresses.' : 'No contacts yet.');
}
$('#filter').oninput = showPeople;
async function loadAudience() {
  audience = await request('/audience');
  $('#active').textContent = number(audience.contacts.filter(c => !c.optedOut).length) + (audience.more ? '+' : '');
  $('#pending').textContent = number(audience.pending);
  $('#growth').textContent = number(audience.confirmed) + ' confirmed in 30 days';
  $('#people-status').textContent = audience.more ? 'Showing the latest 2,000 contacts. Sending reaches the full subscribed segment.' : '';
  updateChart(audience);
  if (!$('#people').hidden) showPeople();
}
function money(amount, currency) {
  const fmt = new Intl.NumberFormat(undefined, { style: 'currency', currency });
  const divisor = fmt.resolvedOptions().maximumFractionDigits === 0 ? 1 : 100;
  return fmt.format(amount / divisor);
}
async function loadTips() {
  const result = await request('/tips');
  if (!result.configured) throw Error('Stripe read access is unavailable.');
  const sums = new Map();
  result.rows.sort((a, b) => b.time - a.time);
  const rows = result.rows.map(r => {
    const net = r.amount - r.refunded;
    sums.set(r.currency, (sums.get(r.currency) || 0) + net);
    return [date(r.time * 1000), money(r.amount, r.currency), money(r.refunded, r.currency),
      paymentStatus(r)];
  });
  $('#total').textContent = Array.from(sums, ([code, amount]) => money(amount, code)).join(' · ') || '$0.00';
  $('#tip-count').textContent = number(rows.length) + (rows.length === 1 ? ' payment' : ' payments') + (result.more ? ' · Latest 2,000 only' : ' · Before fees');
  recentDonations($('#recent-tips'), result.rows, money, date);
  table('#payments', ['Date', 'Tip', 'Refunded', 'Status'], rows, 'No paid tips yet.');
}

async function refresh(includeDrafts = true) {
  $('#reload').disabled = true;
  await Promise.all([
    includeDrafts && campaigns.reload(),
    loadAudience().catch(e => {
      audience = null;
      updateChart(null);
      $('#active').textContent = $('#pending').textContent = '—';
      $('#growth').textContent = 'Could not load subscribers';
      $('#people-status').textContent = e.message;
      $('#subscribers').replaceChildren();
    }),
    loadTips().catch(e => {
      $('#total').textContent = '—';
      $('#tip-count').textContent = 'Could not load tips';
      $('#recent-tips').textContent = $('#payments').textContent = e.message;
    }),
  ]);
  campaigns.syncAudience();
  $('#reload').disabled = false;
}
$('#reload').onclick = () => {
  if (!$('#records').hidden) return reports.refresh();
  notice('');
  refresh();
};
start();

import { createReports } from './reports.js';

const $ = selector => document.querySelector(selector);
const api = 'https://op2-admin.jaredb650.workers.dev';
const editor = $('#editor');
const preview = $('#preview');
const number = n => n.toLocaleString();
const date = value => new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
let credential, drafts = [], audience, current, dirty = false, busy = false;
const notice = message => { $('#notice').textContent = message; };

function logout() {
  credential = null;
  dirty = false;
  preview.close();
  reports.clear();
  $('main').hidden = true;
  window.google?.accounts.id.disableAutoSelect();
  location.reload();
}
$('#logout').onclick = logout;
window.addEventListener('pageshow', e => { if (e.persisted) logout(); });
window.addEventListener('beforeunload', e => {
  if (dirty) { e.preventDefault(); e.returnValue = true; }
});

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
    drafts = await request('/drafts');
  } catch (e) {
    credential = null;
    $('#access').textContent = e.message;
    return;
  }
  $('#login').hidden = true;
  $('main').hidden = false;
  // Only the verified token's expiry is used here. The API enforces authentication separately.
  const { exp } = JSON.parse(atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
  setTimeout(logout, Math.max(0, exp * 1000 - Date.now()));
  displayDrafts();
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
  reports.select(name);
  for (const link of document.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab === name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}
for (const link of document.querySelectorAll('[data-tab]')) link.onclick = () => tab(link.dataset.tab);

function displayDrafts() {
  table('#drafts', ['Subject', 'Updated', 'Status', ''], drafts.map(d => [
    d.subject, date(d.updated * 1000), d.state, button(d.state === 'draft' ? 'Edit' : 'View', () => edit(d)),
  ]), 'No newsletters yet. Write an update to get started.');
}

function edit(draft) {
  if (busy || (dirty && !confirm('Discard unsaved edits?'))) return;
  dirty = false;
  current = draft;
  const locked = draft && draft.state !== 'draft';
  tab('news');
  $('#drafts').hidden = true;
  editor.hidden = false;
  $('#edit-title').textContent = locked ? 'Newsletter history' : draft ? 'Edit draft' : 'New update';
  $('#editor-status').textContent = '';
  for (const field of editor.querySelectorAll('input, textarea')) {
    field.value = draft?.[field.name] || '';
    field.readOnly = !!locked;
  }
  $('#save').hidden = $('#review').hidden = !!locked;
  if (!locked) editor.elements.subject.focus();
}
function closeDraft() {
  dirty = false;
  current = null;
  editor.reset();
  editor.hidden = true;
  $('#drafts').hidden = false;
}
$('#new').onclick = () => edit(null);
$('#back').onclick = () => { if (!busy && (!dirty || confirm('Discard unsaved edits?'))) closeDraft(); };
editor.oninput = () => { dirty = true; $('#editor-status').textContent = 'Unsaved changes'; };
editor.onsubmit = async e => {
  e.preventDefault();
  if (busy) return;
  const review = e.submitter === $('#review');
  const values = Object.fromEntries(new FormData(editor));
  if (review && (!values.sender.trim() || !values.address.trim())) {
    $('#editor-status').textContent = 'Add a sender and business mailing address to review this newsletter.';
    return;
  }
  busy = true;
  for (const el of editor.elements) el.disabled = true;
  try {
    if (dirty || !current) {
      current = await request('/save', { ...values, id: current?.id, revision: current?.revision });
      drafts = [current, ...drafts.filter(item => item.id !== current.id)];
      displayDrafts();
      dirty = false;
    }
    $('#editor-status').textContent = 'Draft saved.';
    if (review) {
      await loadAudience();
      if (!audience.contacts.some(c => !c.optedOut) && !audience.more) throw Error('Draft saved. No active subscribers yet.');
      $('#subject').textContent = current.subject;
      $('#message').textContent = current.body;
      $('#signature').textContent = current.sender + '\n' + current.address;
      $('#recipients').textContent = 'OP2 Updates · ' + $('#active').textContent + ' active subscribers. Membership can change before delivery.';
      $('#confirm').value = '';
      $('#send').disabled = true;
      $('#send-status').textContent = '';
      preview.showModal();
    }
  } catch (error) { $('#editor-status').textContent = error.message; }
  finally {
    busy = false;
    for (const el of editor.elements) el.disabled = false;
  }
};
$('#cancel').onclick = () => preview.close();
preview.oncancel = e => { if (busy) e.preventDefault(); };
$('#confirm').oninput = () => { $('#send').disabled = $('#confirm').value !== 'SEND'; };
$('#send').onclick = async () => {
  if (busy || !current || dirty || $('#confirm').value !== 'SEND') return;
  busy = true;
  $('#cancel').disabled = $('#send').disabled = $('#confirm').disabled = true;
  $('#send-status').textContent = 'Submitting to Resend…';
  try {
    await request('/send', { id: current.id, revision: current.revision, confirm: $('#confirm').value });
    notice('Submitted to Resend. Open delivery reports to track the broadcast.');
  } catch (error) { notice(error.message + ' Check delivery reports before trying again.'); }
  finally {
    preview.close();
    closeDraft();
    $('#confirm').disabled = $('#cancel').disabled = false;
    busy = false;
    await loadDrafts();
  }
};

async function loadDrafts() {
  try { drafts = await request('/drafts'); displayDrafts(); }
  catch (e) { $('#drafts').textContent = e.message; }
}

function showPeople() {
  if (!audience) return;
  const filter = $('#filter').value.trim().toLowerCase();
  const contacts = audience.contacts.filter(c => c.email.toLowerCase().includes(filter));
  table('#subscribers', ['Email', 'Contact created', 'Status', ''], contacts.map(c => [
    c.email, date(c.joined), c.optedOut ? 'Opted out' : 'Subscribed', button('Remove', async e => {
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
  $('#growth').textContent = number(audience.confirmed) + ' confirmed in the last 30 days';
  $('#people-status').textContent = audience.more ? 'Showing the latest 2,000 contacts. Sending reaches the full subscribed segment.' : '';
  showPeople();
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
  const rows = result.rows.map(r => {
    const net = r.amount - r.refunded;
    sums.set(r.currency, (sums.get(r.currency) || 0) + net);
    return [date(r.time * 1000), money(r.amount, r.currency), money(r.refunded, r.currency),
      r.disputed ? 'Disputed' : r.refunded ? net ? 'Partial refund' : 'Refunded' : 'Paid'];
  });
  $('#total').textContent = Array.from(sums, ([code, amount]) => money(amount, code)).join(' · ') || '$0.00';
  $('#tip-count').textContent = number(rows.length) + ' payments · ' + (result.more ? 'Latest 2,000 checkouts only' : 'After refunds, before fees');
  table('#payments', ['Date', 'Tip', 'Refunded', 'Status'], rows, 'No paid tips yet.');
}

async function refresh(includeDrafts = true) {
  $('#reload').disabled = true;
  await Promise.all([
    includeDrafts && loadDrafts(),
    loadAudience().catch(e => {
      audience = null;
      $('#active').textContent = $('#pending').textContent = '—';
      $('#growth').textContent = 'Could not load subscribers';
      $('#people-status').textContent = e.message;
      $('#subscribers').replaceChildren();
    }),
    loadTips().catch(e => {
      $('#total').textContent = '—';
      $('#tip-count').textContent = 'Could not load tips';
      $('#payments').textContent = e.message;
    }),
  ]);
  $('#reload').disabled = false;
}
$('#reload').onclick = () => {
  if (!$('#records').hidden) return reports.refresh();
  if (busy || (dirty && !confirm('Discard unsaved edits and refresh?'))) return;
  closeDraft();
  notice('');
  refresh();
};
start();

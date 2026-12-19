import { badge, icon } from './ui.js';
import { buttons, categories, covers, defaults, renderNewsletter } from './newsletter.js';

function messagePane(root) {
  root.append(document.querySelector('#preview-template').content.cloneNode(true));
  const find = selector => root.querySelector(selector);
  const frame = find('iframe');
  const viewport = find('.viewport');
  const text = find('pre');
  const modes = root.querySelectorAll('[data-mode]');
  let mode = 'desktop';
  function resize() {
    if (!viewport.clientWidth || frame.hidden) return;
    const width = mode === 'mobile' ? 375 : 640;
    const scale = Math.min(1, viewport.clientWidth / width);
    frame.style.width = width + 'px';
    frame.style.height = Math.floor(viewport.clientHeight / scale) + 'px';
    frame.style.transform = 'scale(' + scale + ')';
    frame.style.left = Math.max(0, (viewport.clientWidth - width) / 2) + 'px';
  }
  new ResizeObserver(resize).observe(viewport);
  function select(value) {
    mode = value;
    for (const item of modes) item.setAttribute('aria-pressed', String(item.dataset.mode === mode));
    frame.hidden = mode === 'text';
    text.hidden = !frame.hidden;
    resize();
  }
  for (const item of modes) item.onclick = () => select(item.dataset.mode);
  function show(message) {
    find('.mail-from').textContent = message.from;
    find('.mail-reply').textContent = message.reply_to?.length ? 'Replies go to ' + message.reply_to.join(', ') : '';
    find('.mail-subject').textContent = message.subject || 'Subject line';
    find('.mail-preheader').textContent = message.preheader;
    text.textContent = message.text;
    // The scriptless sandbox allows the parent to restore the reading position.
    // Disable link navigation, including the recipient-specific unsubscribe link.
    const html = message.html.replace(/ href="[^"]*"/g, ' aria-disabled="true"');
    if (html !== frame.srcdoc) {
      const top = html && frame.srcdoc ? frame.contentWindow.scrollY : 0;
      frame.onload = () => frame.contentWindow.scrollTo(0, top);
      frame.srcdoc = html;
    }
    resize();
  }
  return { show, select, mode: () => mode, clear: () => show({ from: '', subject: '', preheader: '', text: '', html: '' }) };
}

function formatMessage(field, type) {
  const start = field.selectionStart, end = field.selectionEnd;
  const selected = field.value.slice(start, end);
  let replacement, from = start, to = end;
  if (type === 'bold') replacement = '**' + (selected || 'bold text') + '**';
  else if (type === 'link') {
    const url = prompt('Enter an HTTPS link', 'https://');
    if (!url) return;
    if (!/^https:\/\/[^\s<>"()]+$/i.test(url) || !URL.canParse(url)) return alert('Use a valid HTTPS address.');
    replacement = '[' + (selected || 'Link text') + '](' + url + ')';
  } else {
    from = field.value.lastIndexOf('\n', start - 1) + 1;
    to = field.value.indexOf('\n', end);
    if (to === -1) to = field.value.length;
    const prefix = type === 'heading' ? '## ' : '- ';
    const lines = field.value.slice(from, to).split('\n');
    const remove = lines.every(line => line.startsWith(prefix));
    replacement = lines.map(line => remove ? line.slice(prefix.length) : prefix + line.replace(/^(## |- )/, '')).join('\n');
  }
  if (field.value.length - (to - from) + replacement.length > field.maxLength) return;
  field.setRangeText(replacement, from, to, 'end');
  field.focus();
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

export function createCampaigns({ $, request, table, button, date, notice, tab }) {
  const form = $('#editor'), dialog = $('#preview');
  const live = messagePane($('#live-preview'));
  const final = messagePane($('#final-preview'));
  const status = $('#editor-status');
  let drafts = [], current, dirty = false, busy = false, settings, review, timer, signedIn = false;
  const reference = row => ({ id: row.id, revision: row.revision });
  const values = () => Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, value.trim()]));
  const campaignName = d => d.name || d.subject;
  for (const category of categories) form.elements.category.add(new Option(category, category));
  for (const [key, label] of Object.entries(covers)) form.elements.cover.add(new Option(label, key));
  for (const [key, [label]] of Object.entries(buttons)) form.elements.action.add(new Option(label, key));
  for (const tool of form.querySelectorAll('[data-format]')) tool.onclick = () => formatMessage($('#copy'), tool.dataset.format);

  function open(row) {
    return row.state === 'draft' ? edit(row) : history(row);
  }
  function campaignStatus(d) {
    if (d.state === 'draft') return d.tested ? badge('Tested draft', 'blue') : badge('Draft', 'amber');
    return badge(d.state[0].toUpperCase() + d.state.slice(1), d.state === 'submitted' ? 'green' : 'red');
  }
  function campaignTitle(d, recent) {
    const title = document.createElement('span');
    title.className = 'campaign-title';
    const text = document.createElement('span');
    text.textContent = campaignName(d);
    const sub = document.createElement('small');
    sub.textContent = recent ? date(d.updated * 1000) : d.name ? d.subject : d.category;
    text.append(sub);
    if (Object.hasOwn(covers, d.cover) && d.cover !== 'none') {
      const image = document.createElement('img');
      image.src = '/newsletter/' + d.cover + '.jpg';
      image.alt = '';
      image.loading = 'lazy';
      title.append(image);
    } else title.append(icon('news'));
    title.append(text);
    return title;
  }
  function overview() {
    const draftCount = drafts.filter(row => row.state === 'draft').length;
    $('#draft-total').textContent = $('#draft-count').textContent = draftCount;
    $('#draft-count').hidden = !draftCount;
    $('#draft-count').title = draftCount + ' saved drafts';
    $('#draft-summary').textContent = drafts.length === 100 ? 'In latest 100 campaigns' :
      draftCount ? 'Unsent campaigns' : 'No drafts in progress';
    const recent = $('#recent-campaigns');
    recent.replaceChildren();
    for (const row of drafts.slice(0, 3)) {
      const item = button('', () => open(row));
      item.className = 'recent-row';
      item.append(campaignTitle(row, true), campaignStatus(row), icon('chevron'));
      recent.append(item);
    }
    if (!drafts.length) {
      const action = button('Write your first update', () => edit(null));
      action.className = 'empty';
      action.prepend(icon('news'));
      recent.append(action);
    }
  }
  function list() {
    const query = $('#campaign-search').value.trim().toLowerCase();
    const state = $('#campaign-state').value;
    $('#campaign-filter').hidden = !drafts.length;
    const visible = drafts.filter(d => (!state || (d.state === 'draft') === (state === 'draft')) &&
      (d.name + ' ' + d.subject).toLowerCase().includes(query));
    table('#drafts', ['Campaign', 'Updated', 'Status', ''], visible.map(d => {
      const title = campaignTitle(d, false);
      const actions = document.createElement('div');
      actions.className = 'row-actions';
      const draft = d.state === 'draft';
      actions.append(button(draft ? 'Edit' : 'View email', () => open(d)),
        button('Duplicate', () => edit(d, true)));
      return [title, date(d.updated * 1000), campaignStatus(d), actions];
    }), drafts.length ? 'No matching campaigns.' : 'No campaigns yet. Write an update to preview it and send a test.');
  }
  $('#campaign-search').oninput = $('#campaign-state').onchange = list;
  function setDrafts(data) {
    drafts = data;
    signedIn = true;
    list();
    overview();
  }
  async function reload() {
    try { setDrafts(await request('/drafts')); }
    catch (e) {
      drafts = [];
      $('#draft-total').textContent = '—';
      $('#draft-count').hidden = $('#campaign-filter').hidden = true;
      $('#draft-summary').textContent = 'Could not load campaigns';
      $('#recent-campaigns').textContent = $('#drafts').textContent = e.message;
    }
  }
  function syncAudience() {
    const count = $('#active').textContent;
    $('#audience-note').textContent = 'OP2 Updates · ' + (count === '—' ? 'Checking subscribers during review' : count + ' active subscriber' + (count === '1' ? '' : 's')) +
      '. Unsubscribed and unconfirmed addresses are excluded.';
  }
  function paint() {
    const draft = values();
    const message = renderNewsletter({ ...draft, subject: draft.subject || 'Your headline goes here',
      body: draft.body || 'Your message will appear here as you type.' });
    live.show({ ...message, from: settings.from, reply_to: settings.reply_to, subject: draft.subject,
      preheader: draft.preheader || (draft.body ? message.preheader : '') });
    $('#target-url').textContent = buttons[draft.action][1];
    $('#tested').textContent = !dirty && current?.tested ? 'Test submitted ' + new Date(current.tested * 1000).toLocaleString() : '';
  }
  function markDirty() {
    dirty = true;
    status.textContent = 'Unsaved changes';
    clearTimeout(timer);
    timer = setTimeout(paint, 180);
  }
  form.oninput = markDirty;
  window.addEventListener('beforeunload', e => {
    if (dirty) { e.preventDefault(); e.returnValue = true; }
  });

  async function edit(source, duplicate = false) {
    if (busy) return;
    busy = true;
    notice('Opening editor…');
    try {
      settings = await request('/mail-settings');
      if (!signedIn) return;
      tab('news');
      notice('');
      current = duplicate ? null : source;
      dirty = duplicate;
      const initial = { ...defaults, sender: settings.sender || 'Overpowered 2', address: settings.address || '', ...source };
      if (duplicate) initial.name = ('Copy of ' + campaignName(source)).slice(0, 120);
      form.reset();
      for (const el of form.elements) if (el.name) el.value = initial[el.name] || '';
      $('#edit-title').textContent = current ? 'Edit campaign' : 'New campaign';
      $('#delete-draft').hidden = !current;
      $('#test-note').textContent = 'Tests go only to ' + settings.testTo + '. The unsubscribe link is disabled for tests.';
      $('#test').title = 'Send one test to ' + settings.testTo;
      status.textContent = dirty ? 'Unsaved copy' : current ? 'Saved' : '';
      $('main').classList.add('composing');
      $('#composer').hidden = false;
      syncAudience();
      live.select(window.innerWidth < 700 ? 'mobile' : 'desktop');
      paint();
      window.scrollTo(0, 0);
      form.elements.subject.focus({ preventScroll: true });
    } catch (error) { notice(error.message); }
    finally { busy = false; }
  }
  function close() {
    dirty = false;
    current = review = null;
    clearTimeout(timer);
    form.reset();
    live.clear();
    $('#composer').hidden = true;
    $('main').classList.remove('composing');
    $('#campaign-search').value = $('#campaign-state').value = '';
    list();
    $('#new').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  $('#new').onclick = () => edit(null);
  $('#back').onclick = () => { if (!busy && (!dirty || confirm('Discard unsaved edits?'))) close(); };
  const jump = $('#jump');
  new IntersectionObserver(([entry]) => {
    jump.textContent = entry.isIntersecting ? 'Edit ↑' : 'Preview ↓';
  }, { threshold: 0.35 }).observe($('#live-preview'));
  jump.onclick = () => {
    if (jump.textContent === 'Edit ↑') $('#copy').scrollIntoView({ block: 'center' });
    else $('#live-preview').scrollIntoView({ block: 'start' });
  };
  $('#delete-draft').onclick = async () => {
    if (busy || !current || !confirm('Permanently delete this draft and discard any unsaved edits?')) return;
    busy = true;
    try {
      await request('/delete-draft', { ...reference(current), confirm: 'DELETE' });
      drafts = drafts.filter(d => d.id !== current.id);
      overview();
      close();
      notice('Draft deleted.');
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; }
  };
  function lock(value) {
    busy = value;
    for (const el of form.elements) el.disabled = value;
  }
  function displayFinal(message, sent) {
    $('#review-title').textContent = sent ? 'Campaign history' : 'Review newsletter';
    $('#cancel').textContent = sent ? 'Close' : 'Keep editing';
    $('#history-details').hidden = !sent;
    $('#send-details').hidden = sent;
    $('#send-status').textContent = $('#confirm').value = '';
    $('#send').disabled = true;
    $('#confirm').disabled = !message.count;
    $('#confirm-row').hidden = !message.count;
    $('#recipients').textContent = message.count
      ? 'OP2 Updates · ' + message.count.toLocaleString() + ' active subscriber' + (message.count === 1 ? '' : 's') + '. Sending cannot be undone.'
      : 'No active subscribers yet. You can still send a test to the owner.';
    dialog.showModal();
    final.select(sent ? (window.innerWidth < 700 ? 'mobile' : 'desktop') : live.mode());
    final.show(message);
    dialog.scrollTop = 0;
  }
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const intent = e.submitter?.id || 'save';
    const draft = values();
    if (intent === 'test' && !confirm('Send a test email only to ' + settings.testTo + '?')) return;
    if (intent === 'review' && (!draft.sender || !draft.address)) {
      status.textContent = 'Add a sender and mailing address first.';
      form.elements[!draft.sender ? 'sender' : 'address'].focus();
      return;
    }
    clearTimeout(timer);
    paint();
    lock(true);
    try {
      if (dirty || !current) {
        status.textContent = 'Saving…';
        current = await request('/save', { ...draft, ...(current ? reference(current) : {}) });
        dirty = false;
        drafts = [current, ...drafts.filter(d => d.id !== current.id)];
        $('#delete-draft').hidden = false;
        $('#edit-title').textContent = 'Edit campaign';
        list();
        overview();
      }
      status.textContent = 'Draft saved';
      if (intent === 'test') {
        status.textContent = 'Sending test…';
        const { tested } = await request('/test', { ...reference(current), confirm: 'TEST' });
        current.tested = tested;
        status.textContent = 'Test submitted to Resend';
        list();
        overview();
      } else if (intent === 'review') {
        status.textContent = 'Verifying audience…';
        review = await request('/review', reference(current));
        status.textContent = 'Draft saved';
        displayFinal(review, false);
      }
    } catch (error) { status.textContent = error.message; }
    finally { lock(false); if (signedIn) paint(); }
  };

  async function history(row) {
    if (busy) return;
    busy = true;
    try {
      const email = await request('/history', reference(row));
      current = row;
      $('#history-info').textContent = row.state + ' · ' + email.count.toLocaleString() + ' eligible at review';
      $('#delivery-result').textContent = '';
      $('#bounces').replaceChildren();
      $('#delivery').hidden = !row.broadcast;
      displayFinal(email, true);
    } catch (error) { notice(error.message); }
    finally { busy = false; }
  }
  $('#delivery').onclick = async () => {
    $('#delivery').disabled = true;
    $('#delivery-result').textContent = 'Checking Resend…';
    $('#bounces').replaceChildren();
    const row = current;
    try {
      const data = await request('/delivery', reference(row));
      if (current !== row) return;
      const bounces = data.bounced === null ? 'Bounce details unavailable' :
        data.bounced.length + (data.more ? '+' : '') + ' bounced';
      $('#delivery-result').textContent = [data.status, data.sentAt && new Date(data.sentAt).toLocaleString(), bounces].filter(Boolean).join(' · ');
      if (data.bounced?.length) table('#bounces', ['Address', 'Bounce type'], data.bounced.map(r => [r.email, r.type || 'Unknown']), '');
    } catch (error) { if (current === row) $('#delivery-result').textContent = error.message; }
    finally { $('#delivery').disabled = false; }
  };
  $('#cancel').onclick = () => { if (!busy) dialog.close(); };
  dialog.oncancel = e => { if (busy) e.preventDefault(); };
  dialog.onclose = () => { final.clear(); review = null; if (current?.state !== 'draft') current = null; };
  $('#confirm').oninput = () => { $('#send').disabled = !review?.count || $('#confirm').value !== 'SEND'; };
  $('#send').onclick = async () => {
    if (busy || !current || dirty || !review?.count || $('#confirm').value !== 'SEND') return;
    busy = $('#cancel').disabled = $('#send').disabled = $('#confirm').disabled = true;
    $('#send-status').textContent = 'Rechecking the audience and submitting to Resend…';
    try {
      await request('/send', { ...reference(current), tag: review.tag, confirm: 'SEND' });
      notice('Submitted to Resend. View the campaign to check delivery.');
    } catch (error) { notice(error.message + ' Check the campaign status before trying again.'); }
    finally {
      dialog.close();
      close();
      $('#confirm').disabled = $('#cancel').disabled = false;
      await reload();
      busy = false;
    }
  };
  function clear() {
    signedIn = dirty = false;
    clearTimeout(timer);
    dialog.close();
    drafts = [];
    settings = current = review = null;
    form.reset();
    live.clear();
    final.clear();
  }
  return { setDrafts, reload, clear, syncAudience, all: () => drafts, open };
}

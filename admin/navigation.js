import { icon } from './ui.js';

const pages = {
  home: ['Overview'],
  news: ['Newsletter', 'Write updates and review past sends.'],
  people: ['Subscribers', 'Manage the OP2 Updates audience.'],
  tips: ['Donations', 'One-time contributions to development.'],
  bugs: ['Bug reports', 'Review player feedback and automatic diagnostics.'],
  telemetry: ['Telemetry', 'Compare visits and gameplay performance.'],
};

export function pageHeading($, name) {
  const [title, description] = pages[name];
  $('#overview').textContent = title;
  $('#subtitle').textContent = description || new Date().toLocaleDateString(undefined, {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  });
  document.title = title + ' · OP2 Admin';
  $('#new').hidden = !['home', 'news', 'people'].includes(name);
  $('#business').hidden = !['home', 'news', 'people', 'tips'].includes(name);
  for (const link of document.querySelectorAll('[data-tab], #mobile-nav [data-quick]')) {
    const active = link.dataset.tab ? link.dataset.tab === name : ['tips','telemetry'].includes(name);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

export function setupNavigation({ $, tab, campaigns, logout }) {
  const palette = $('#palette'), input = $('#palette input'), results = $('#results');
  const theme = $('#theme');
  const apple = /Mac|iPhone|iPad/.test(navigator.platform);
  if (apple) $('#quick kbd').textContent = '⌘ K';

  function changeTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    theme.replaceChildren(icon(dark ? 'sun' : 'moon'), dark ? 'Light mode' : 'Dark mode');
  }
  try { changeTheme(localStorage.getItem('op2-admin-theme') === 'dark'); }
  catch { changeTheme(false); }
  theme.onclick = () => {
    changeTheme(document.documentElement.dataset.theme !== 'dark');
    try { localStorage.setItem('op2-admin-theme', document.documentElement.dataset.theme); }
    catch { /* Rendering still works when storage is disabled. */ }
  };
  for (const link of document.querySelectorAll('[data-tab], [data-go]')) {
    link.onclick = () => {
      if (link.dataset.go === 'news') {
        $('#campaign-search').value = '';
        $('#campaign-state').value = link.id === 'see-drafts' ? 'draft' : '';
        $('#campaign-state').dispatchEvent(new Event('change'));
      }
      tab(link.dataset.tab || link.dataset.go);
    };
  }
  function render() {
    const q = input.value.trim().toLowerCase();
    results.replaceChildren();
    function add(name, label, action, search = '') {
      if (!(label + ' ' + search).toLowerCase().includes(q)) return;
      const row = document.createElement('button');
      row.append(icon(name), label);
      row.onclick = () => { palette.close(); action(); };
      results.append(row);
    }
    for (const [name, [title]] of Object.entries(pages)) add(name, title, () => tab(name));
    add('draft', 'Write update', () => $('#new').click());
    add('globe', 'View website', () => $('aside a').click());
    add('play', 'Launch demo', () => $('.game-art a').click());
    add(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', theme.textContent, () => theme.click());
    add('logout', 'Sign out', logout);
    for (const row of campaigns.all()) {
      add('news', row.name || row.subject, () => campaigns.open(row), row.subject);
    }
    if (!results.children.length) results.textContent = 'No matching pages or campaigns.';
  }
  function open(event) {
    input.value = '';
    render();
    // Keep the phone keyboard out of the way when opening the More menu.
    const menu = event?.currentTarget.closest('#mobile-nav');
    input.autofocus = !menu;
    $('#close-search').autofocus = !!menu;
    palette.showModal();
    results.scrollTop = 0;
    if (!menu) input.focus();
  }
  input.oninput = render;
  palette.onkeydown = e => {
    const items = [input, ...results.children];
    const index = items.indexOf(document.activeElement);
    if (e.key === 'Enter' && index === 0 && !e.isComposing) {
      e.preventDefault();
      results.firstElementChild?.click();
    }
    if (index >= 0 && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      items[(index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length].focus();
    }
  };
  $('#close-search').onclick = () => palette.close();
  for (const button of document.querySelectorAll('#quick,[data-quick]')) button.onclick = open;
  document.addEventListener('keydown', e => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k' ||
        $('main').hidden || $('main').classList.contains('composing') || $('dialog[open]')) return;
    e.preventDefault();
    open();
  });
}

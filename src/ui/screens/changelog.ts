import { PUBLIC_VERSION } from '../demo';
import { div, h, span } from '../dom';
import type { ScreenName } from './Screens';

export interface Release {
  version: string;
  date: string;
  changes: string[];
}

declare const __CHANGELOG__: Release[];

function releaseSection(release: Release, current: boolean): HTMLElement {
  const date = h('time', '', release.date || 'Local preview');
  if (release.date) date.dateTime = release.date;
  return h('section', 'release',
    h('h3', '', release.version, current && span('release-current', 'Current'), date),
    h('ul', '', ...release.changes.map(text => h('li', '', text))),
  );
}

/** Only the start, main and pause menus have room for a clickable badge. Other screens keep the small label. */
export class Changelog {
  readonly button = h('button', 'demo-sticker', span('demo-sticker-text', PUBLIC_VERSION), span('changelog-link', 'Changelog'));
  readonly dialog = h('dialog', 'changelog');
  private readonly list = div('changelog-list');

  constructor() {
    const title = h('h2', '', 'Changelog');
    title.id = 'changelog-title';
    const close = h('button', 'changelog-close', 'Close');
    this.button.type = close.type = 'button';
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.dialog.setAttribute('aria-labelledby', title.id);
    this.list.tabIndex = 0;
    this.dialog.append(div('changelog-head', title, close), this.list);
    this.button.onclick = () => {
      // Build the list once, on demand. Never interpret commit text as HTML.
      if (!this.list.childElementCount) this.list.append(...__CHANGELOG__.map((r, i) => releaseSection(r, i === 0)));
      this.dialog.showModal();
      this.list.scrollTop = 0;
      this.list.focus();
    };
    close.onclick = () => this.dialog.close();
    this.dialog.onclose = () => this.button.blur();

    // A keyboard click must not also select the highlighted menu item or start a run.
    this.button.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
    });
    this.dialog.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        this.dialog.close();
      }
    });
    this.dialog.addEventListener('wheel', e => e.stopPropagation());
  }

  /** Input binds Tab to the scoreboard and suppresses native tabbing, even while the menu is up. */
  key(e: KeyboardEvent): boolean {
    if (this.button.disabled) return false;
    if (document.activeElement === this.button) this.button.blur();
    else if (e.code === 'Tab') this.button.focus();
    return e.code === 'Tab';
  }

  showFor(screen: ScreenName): void {
    if (this.dialog.open) this.dialog.close();
    this.button.disabled = screen !== 'menu' && screen !== 'splash' && screen !== 'pause';
  }
}

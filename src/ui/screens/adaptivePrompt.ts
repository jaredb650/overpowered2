import { div, h } from '../dom';
import type { PerformanceGuide } from '../performance';
import type { ScreenName } from './Screens';

/** A native modal keeps clicks and tab focus away from the paused game behind it. */
export class AdaptivePrompt {
  readonly el = h('dialog', 'adaptive-prompt');

  constructor(private readonly guide: PerformanceGuide) {
    const keep = h('button', '', 'No thanks');
    const enable = h('button', '', 'Enable');
    keep.type = enable.type = 'button';
    keep.autofocus = true;
    const title = h('h2', '', 'Enable adaptive optimization?');
    title.id = 'adaptive-title';
    const body = h('p', '', 'Frame rates have been low. The game can reduce resolution and effects during play. With Auto graphics, it can also lower the preset when you pause or return to the menu.');
    body.id = 'adaptive-details';
    const note = h('p', 'adaptive-note', 'We won’t ask again. You can change this in Settings → Performance.');
    note.id = 'adaptive-note';
    this.el.setAttribute('aria-labelledby', title.id);
    this.el.setAttribute('aria-describedby', body.id + ' ' + note.id);
    this.el.append(title, body, note, div('adaptive-actions', keep, enable));
    keep.onclick = () => this.close();
    enable.onclick = () => {
      guide.setAdaptive(true);
      this.close();
    };
    // Keep the same Enter, arrow and Escape press from activating the menu beneath.
    this.el.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        this.close();
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        (document.activeElement === keep ? enable : keep).focus();
      }
    });
  }

  offer(screen: ScreenName): void {
    if (screen !== 'pause' && screen !== 'gameover' && screen !== 'complete' && screen !== 'menu') return;
    if (document.hidden || !this.el.isConnected || typeof this.el.showModal !== 'function') return;
    if (this.guide.claimOffer()) this.el.showModal();
  }

  close(): void {
    if (this.el.open) this.el.close();
  }
}

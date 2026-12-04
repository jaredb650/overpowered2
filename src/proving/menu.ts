/**
 * The Sandbox's terminal menu (docs/notes/proving-ground.md, "Terminals"): one DOM panel for every kiosk. Its tabs are the pages
 * registered for the kiosk (registry.ts), then Teleport. The panel covers the whole screen and keeps every click and wheel turn on
 * it from reaching the game (input listens on the window); the keys are kept by the controller (controller.ts).
 */
import '../ui/css/terminal.css';
import { div, h, span } from '../ui/dom';
import { PROVING_TERMINALS, type ProvingTerminalId } from '../world/map/proving/plan';
import { hasOwnPages, pagesFor, PENDING_LINE, type TerminalApi, type TerminalPage } from './registry';
import type { SandboxActions } from './sandbox';

/** A button for the pages: label, click, and an optional class (`ghost`, `big`, `on`, `warn`). */
export function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', `pt-btn${cls ? ` ${cls}` : ''}`, label);
  b.type = 'button';
  b.addEventListener('click', e => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/** One row: a name, a line under it, and its buttons on the right. */
export function row(name: string, detail: string, acts: readonly HTMLElement[], accent?: string): HTMLElement {
  const el = div('pt-row', div('', span('pt-name', name), detail ? span('pt-detail', detail) : null), div('pt-acts', ...acts));
  if (accent) el.style.setProperty('--row-accent', accent);
  return el;
}

const SWALLOW = ['mousedown', 'mouseup', 'wheel', 'contextmenu', 'pointerdown', 'pointerup'] as const;

export class TerminalMenu {
  open = false;
  terminal: ProvingTerminalId | null = null;
  private page = '';
  private readonly wrap: HTMLElement;
  private readonly form: HTMLElement;
  private readonly title: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private readonly noteEl: HTMLElement;
  private readonly api: TerminalApi<SandboxActions>;

  constructor(readonly sandbox: SandboxActions, private readonly onClose: (relock: boolean) => void) {
    this.form = span('pt-form');
    this.title = span('pt-title');
    this.tabs = div('pt-tabs');
    this.body = div('pt-body');
    this.noteEl = span('pt-note');
    const close = button('Close [Esc]', () => this.close(true), 'ghost');
    this.wrap = div('op pt-wrap',
      div('pt-panel',
        div('pt-head', div('', this.form, this.title), close),
        this.tabs,
        this.body,
        div('pt-foot', this.noteEl, span('pt-keys', 'E or Esc closes. The proving ground does not pause for paperwork.')),
      ),
    );
    this.wrap.setAttribute('data-proving-terminal', '');
    for (const type of SWALLOW) this.wrap.addEventListener(type, e => e.stopPropagation(), { passive: type !== 'contextmenu' });
    this.wrap.addEventListener('contextmenu', e => e.preventDefault());
    document.body.appendChild(this.wrap);
    const menu = this;
    this.api = {
      sandbox,
      get terminal() { return menu.terminal; },
      close: relock => this.close(relock ?? true),
      refresh: () => this.render(),
      note: (text, tone) => this.note(text, tone),
    };
  }

  /** Opens at `terminal` (null: the teleport list a pad opens) on `page`, or the kiosk's first tab. */
  show(terminal: ProvingTerminalId | null, page?: string): void {
    this.terminal = terminal;
    const list = pagesFor<SandboxActions>(terminal);
    this.page = page && list.some(p => p.id === page) ? page : list[0]?.id ?? '';
    const def = terminal ? PROVING_TERMINALS[terminal] : null;
    this.wrap.style.setProperty('--pt-accent', def?.color ?? '#38f2ff');
    this.form.textContent = def
      ? `Galactic Council · Proving Ground 01 · Console ${def.index} of 10`
      : 'Galactic Council · Proving Ground 01 · Transit pad';
    this.title.replaceChildren(...(def ? [span('pt-no', String(def.index)), def.title] : ['Transit network']));
    this.note('');
    this.open = true;
    this.wrap.classList.add('open');
    this.render();
  }

  /** Closes. `relock`: give the mouse back to the game (false when another screen, the shop, takes over). */
  close(relock = true): void {
    if (!this.open) return;
    this.open = false;
    this.wrap.classList.remove('open');
    this.body.replaceChildren();
    this.onClose(relock);
  }

  note(text: string, tone?: 'ok' | 'warn'): void {
    this.noteEl.textContent = text;
    this.noteEl.className = `pt-note${tone ? ` ${tone}` : ''}`;
  }

  /** The page now on show, for the proofs. */
  get pageId(): string {
    return this.page;
  }

  /** Switches tab (proofs, and the pages that send the player to another). */
  select(page: string): void {
    this.page = page;
    this.render();
  }

  render(): void {
    if (!this.open) return;
    const list = pagesFor<SandboxActions>(this.terminal);
    this.tabs.replaceChildren(...list.map(p => {
      const b = button(p.title, () => this.select(p.id));
      b.className = `pt-tab${p.id === this.page ? ' active' : ''}`;
      b.dataset.page = p.id;
      return b;
    }));
    this.body.replaceChildren();
    if (this.terminal && !hasOwnPages(this.terminal)) this.body.append(div('pt-pending', PENDING_LINE));
    const page: TerminalPage<SandboxActions> | undefined = list.find(p => p.id === this.page);
    page?.render(this.body, this.api);
  }

  dispose(): void {
    this.wrap.remove();
  }
}

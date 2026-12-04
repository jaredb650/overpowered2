/**
 * The Sandbox's terminal pages (docs/notes/proving-ground.md, "Terminals"). Every kiosk (`PROVING_TERMINALS`) opens a menu whose
 * tabs are the pages registered for it, then the Teleport page that every kiosk carries. A later job gives a kiosk its controls
 * by registering one object:
 *
 *   registerTerminalPage({ terminal: 'range', id: 'targets', title: 'Targets', render(host, api) { ... } });
 *
 * No DOM or three.js here, so the tests read it as the game does.
 */
import type { ProvingTerminalId } from '../world/map/proving/plan';

/** What a page can do while it is drawn. The menu hands one to `render`. */
export interface TerminalApi<Sandbox = unknown> {
  /** The Sandbox's own actions (src/proving/sandbox.ts `SandboxActions`): teleport, spawn, grant, the player switches. */
  readonly sandbox: Sandbox;
  /** The kiosk the menu was opened at, or null for the teleport list opened by stepping on a pad. */
  readonly terminal: ProvingTerminalId | null;
  /** Closes the menu and gives the mouse back to the game. `relock: false` leaves it free (another screen takes over). */
  close(relock?: boolean): void;
  /** Draws the current page again (after a switch changed, a count went up). */
  refresh(): void;
  /** One line in the menu's status bar: what just happened, or why not. */
  note(text: string, tone?: 'ok' | 'warn'): void;
}

export interface TerminalPage<Sandbox = unknown> {
  /** The kiosk this page belongs to, or `'*'` for a page on every kiosk (Teleport). */
  readonly terminal: ProvingTerminalId | '*';
  /** Unique among one kiosk's pages. */
  readonly id: string;
  /** The tab's label. */
  readonly title: string;
  /** Tabs run low to high, then in the order registered. A kiosk's own pages default to 0; Teleport is 100. */
  readonly order?: number;
  /** Fills `host` (emptied first) with the page. Called on every tab change and `refresh`. */
  render(host: HTMLElement, api: TerminalApi<Sandbox>): void;
}

const pages: TerminalPage<never>[] = [];

/** Adds a page. Returns a function that takes it out again (tests, hot reload). A second page with the same kiosk and id replaces the first. */
export function registerTerminalPage<S>(page: TerminalPage<S>): () => void {
  const same = pages.findIndex(p => p.terminal === page.terminal && p.id === page.id);
  const entry = page as unknown as TerminalPage<never>;
  if (same >= 0) pages[same] = entry;
  else pages.push(entry);
  return () => {
    const i = pages.indexOf(entry);
    if (i >= 0) pages.splice(i, 1);
  };
}

/** The tabs of `terminal`'s menu: its own pages, then those on every kiosk. `null` (a teleport pad) gets only the shared ones. */
export function pagesFor<S>(terminal: ProvingTerminalId | null): TerminalPage<S>[] {
  const list = pages
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.terminal === '*' || (terminal !== null && p.terminal === terminal));
  list.sort((a, b) => (a.p.order ?? 0) - (b.p.order ?? 0) || a.i - b.i);
  return list.map(({ p }) => p as unknown as TerminalPage<S>);
}

/** True when `terminal` has a page of its own. One that has none shows `PENDING_LINE` over its Teleport page. */
export function hasOwnPages(terminal: ProvingTerminalId): boolean {
  return pages.some(p => p.terminal === terminal);
}

/** What a kiosk with no page of its own says. */
export const PENDING_LINE = "This console's functions are pending Council approval. Transit remains available in the meantime.";

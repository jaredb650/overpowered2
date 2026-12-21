/** Friends join over the co-op transport. The host's own seat and bots never depend on it. */
import { S2C_ERROR, WIRE_FATAL_ERRORS, type S2CMessage } from '../net/pvpWire';
import type { NetRoom } from '../net/room';
import { openQuickHostRoom, PvpP2pClient, type PvpLink, type PvpP2pHost } from './p2pHost';
import { pvpInviteUrl } from './urls';

const JOIN_MS = 30_000;
const SILENCE_MS = 15_000;

/** Delay discovery until deployment, keeping the click that starts the game and locks the pointer synchronous. */
export function inviteGuest(code: string, name: string, failed: (reason: string, lostHost: boolean) => void, open = openQuickHostRoom): PvpLink {
  const handlers = new Set<(msg: S2CMessage) => void>();
  let client: PvpP2pClient | undefined;
  let room: NetRoom | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  let last = 0;
  function close(): void {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    handlers.clear();
    if (client) client.close();
    else room?.leave();
  }
  function fail(reason: string): void {
    if (closed) return;
    const lost = !!client?.welcome;
    close();
    failed(reason, lost);
  }
  async function join(): Promise<void> {
    try {
      const opened = await open(code);
      if (closed) return opened.leave();
      room = opened;
      room.onError(error => {
        // One guest failing to reach another is harmless. Give the host the full discovery window.
        if (!client?.ready && error === 'full') fail('The room is full.');
      });
      client = PvpP2pClient.overRoom(room, { hello: { name } });
      client.onMessage(msg => {
        last = performance.now();
        for (const handler of handlers) handler(msg);
        if (msg.op === S2C_ERROR && WIRE_FATAL_ERRORS.includes(msg.code)) fail(msg.message || msg.code);
      });
      client.connect();
    } catch {
      fail('Could not open the invite. Check your connection and try again.');
    }
  }
  return {
    get ready() { return client?.ready ?? false; },
    get slot() { return client?.slot ?? -1; },
    get welcome() { return client?.welcome ?? null; },
    get rttMs() { return client?.rttMs ?? 0; },
    serverNow: () => client?.serverNow() ?? performance.now(),
    connect() {
      if (closed || timer) return;
      last = performance.now();
      timer = setInterval(() => {
        room?.pump?.();
        const quiet = performance.now() - last;
        if (client?.state === 'closed' || (client?.ready && quiet >= SILENCE_MS)) fail('Lost contact with the host.');
        else if (!client?.ready && quiet >= JOIN_MS) fail('No host answered. Check your connection or ask for a new invite.');
      }, 500);
      void join();
    },
    close,
    send: (...args) => client?.send(...args) ?? false,
    onMessage(handler) { handlers.add(handler); return () => { handlers.delete(handler); }; },
  };
}

function roomCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** A keyboard hint stays visible when the game owns the pointer. Only a blocked clipboard needs the mouse. */
export class QuickHostInvite {
  private readonly hint = document.createElement('button');
  private opening?: Promise<boolean>;
  private disposed = false;
  private copying = false;
  private dialog?: HTMLDialogElement;
  private reset?: ReturnType<typeof setTimeout>;
  code: string | null = null;

  constructor(private host: PvpP2pHost, private modal: (open: boolean, resume: boolean) => void, resumeCode: string | null) {
    this.hint.type = 'button';
    this.hint.className = 'pvp-invite';
    this.hint.dataset.pvp = 'invite';
    this.hint.setAttribute('aria-live', 'polite');
    this.hint.onclick = () => void this.copy();
    this.status();
    document.body.append(this.hint);
    if (resumeCode) void this.start(resumeCode);
  }

  private status(text?: string, temporary = false): void {
    clearTimeout(this.reset);
    this.hint.textContent = text ?? (this.code ? '[I] Copy invite' : '[I] Invite friends');
    if (temporary) this.reset = setTimeout(() => this.status(), 4000);
  }

  private start(code: string): Promise<boolean> {
    this.code = code;
    this.status('Opening room…');
    return this.opening = openQuickHostRoom(code).then(room => {
      if (this.disposed) {
        room.leave();
        return false;
      }
      try {
        this.host.attachRoom(room);
        room.onError(error => {
          if (this.disposed) return;
          if (error === 'relays' && !room.status?.().relays) this.status('No relay · Check connection', true);
          if (error === 'connect') this.status('Friend could not connect', true);
        });
      } catch (error) {
        room.leave();
        throw error;
      }
      this.status();
      return true;
    }).catch(() => {
      this.code = null;
      this.opening = undefined;
      if (!this.disposed) this.status('Room unavailable · [I] Retry');
      return false;
    });
  }

  async copy(): Promise<void> {
    if (this.disposed || this.copying || this.dialog) return;
    this.copying = true;
    const opening = this.opening ?? this.start(roomCode());
    const url = pvpInviteUrl(location.href, this.host.authority.mapId, this.code!).href;
    // Start the clipboard write in the key/click event. Waiting for TURN first loses user activation on Safari.
    let copied = false;
    try { await navigator.clipboard.writeText(url); copied = true; } catch { /* show a selectable link */ }
    const ready = await opening;
    this.copying = false;
    if (!ready || this.disposed) return;
    if (copied) this.status('Invite copied', true);
    else {
      this.modal(true, false);
      this.dialog = inviteDialog('Copy this link to invite friends', 'Back to match', () => {
        this.dialog = undefined;
        if (!this.disposed) this.modal(false, true);
      }, url);
    }
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.reset);
    this.hint.remove();
    if (this.dialog) {
      this.dialog.remove();
      this.modal(false, false);
    }
    // Once attached, host.close owns the room.
  }
}

export function inviteDialog(message: string, label: string, done?: () => void, url?: string): HTMLDialogElement {
  const dialog = document.createElement('dialog');
  dialog.className = 'pvp-invite-dialog';
  dialog.textContent = message;
  const field = document.createElement('input');
  if (url) {
    field.readOnly = true;
    field.value = url;
    field.setAttribute('aria-label', 'Invite link');
    field.dataset.pvp = 'invite-link';
    field.onclick = () => field.select();
    dialog.append(field);
  }
  const button = document.createElement('button');
  button.textContent = label;
  button.onclick = () => dialog.close();
  dialog.onclose = () => { dialog.remove(); done?.(); };
  dialog.append(button);
  document.body.append(dialog);
  dialog.showModal();
  if (url) field.select();
  return dialog;
}

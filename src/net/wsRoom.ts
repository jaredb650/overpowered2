/**
 * ARBITRATION (PVP): the client's one connection to a dedicated server (docs/proposals/pvp.md section 8.2). A star, not a
 * mesh: every player holds one WebSocket to the server, so 32 players are 32 connections where the co-op mesh would need 496.
 *
 * It speaks src/net/pvpWire.ts and nothing else: binary frames, one message a frame. On top of the socket it does four
 * things the game should not have to think about:
 *
 *   the handshake   HELLO goes out the moment the socket opens; nothing else may be sent until WELCOME comes back.
 *   the clock       a PING every 2 s measures the round trip and the difference between this machine's clock and the
 *                   server's, so a snapshot's `timeMs` can be placed on the local timeline (`serverNow`).
 *   the reconnect   a connection that drops is opened again, waiting twice as long each time up to a limit, and the HELLO
 *                   carries the last WELCOME's token so the server can hand the same slot back. `close()` stops it for good,
 *                   and so does an error the server will not change its mind about (a wrong password, a full server).
 *   the guard       `send` is a no-op, and says so, unless the room is ready.
 *
 * It runs in a browser and in Node 22 alike: both have a global `WebSocket`. Not `NetRoom` (src/net/room.ts): that seam is
 * named lanes between peers, and this is typed messages to one server. A test hands it a fake socket through `WebSocket`.
 *
 * Clocks: `performance.now()` and timers are right here. This is the network's edge, not gameplay; the game reads what it
 * needs from it once a frame.
 */
import {
  C2S_HELLO, C2S_PING, PVP_PROTOCOL_VERSION, S2C_ERROR, S2C_PONG, S2C_WELCOME, WIRE_FATAL_ERRORS, decodeS2C, encodeC2S,
  type C2SMessage, type PvpErrorCode, type S2CError, type S2CMessage, type S2COp, type S2CWelcome,
} from './pvpWire';

/** The part of a WebSocket this file uses: the browser's, Node 22's, the `ws` package's, or a test's. */
export interface WebSocketLike {
  binaryType: string;
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: Uint8Array): void;
  close(code?: number, reason?: string): void;
}
export type WebSocketCtor = new (url: string) => WebSocketLike;

/** `WebSocket.OPEN`, which a fake socket need not define as a static. */
const OPEN = 1;

export interface WsReconnectOptions {
  enabled: boolean;
  /** Milliseconds before the first retry. */
  baseMs: number;
  /** The wait never grows past this. */
  maxMs: number;
  /** Each retry waits this many times the last. */
  factor: number;
  /** 0..1: each wait is moved by up to this share either way, so a server that restarts is not hit by everyone at once. */
  jitter: number;
  /** Retries in a row before giving up. A WELCOME starts the count again. */
  maxAttempts: number;
}

export const WS_RECONNECT_DEFAULTS: Readonly<WsReconnectOptions> = { enabled: true, baseMs: 500, maxMs: 15_000, factor: 2, jitter: 0.2, maxAttempts: Infinity };

export interface WsRoomOptions {
  /** `ws://` or `wss://`; `http://` and `https://` are read as those (`normalizeServerUrl`). */
  url: string;
  /** Who is joining. The protocol number and the resume token are filled in here. */
  hello: { name: string; build?: string; password?: string };
  /** Milliseconds between pings. Default 2000. */
  pingIntervalMs?: number;
  /** A connection with no PONG for this long is taken for dead and reopened. Default 10 000. */
  pongTimeoutMs?: number;
  /** A socket that has not reached WELCOME in this long is closed and retried. Default 8000. */
  handshakeTimeoutMs?: number;
  /** False: never reconnect. An object: the defaults with these changed. */
  reconnect?: boolean | Partial<WsReconnectOptions>;
  /** The socket to use. Default: the global `WebSocket`. */
  WebSocket?: WebSocketCtor;
  /** This machine's clock, milliseconds. Default `performance.now()`. */
  now?: () => number;
  /** 0..1, for the reconnect jitter. Default `Math.random`. */
  random?: () => number;
}

/**
 * idle: made, not yet connected. connecting: the socket is opening. handshake: HELLO sent, WELCOME awaited.
 * ready: in the game. reconnecting: the connection dropped and a retry is timed. closed: over, by `close()`, a fatal error
 * or too many retries.
 */
export type WsRoomState = 'idle' | 'connecting' | 'handshake' | 'ready' | 'reconnecting' | 'closed';

/** What a dropped connection reports. */
export interface WsCloseInfo {
  code: number;
  reason: string;
  /** Another attempt is timed. */
  willReconnect: boolean;
  /** Which retry it will be, from 1. 0 when there is none. */
  attempt: number;
  delayMs: number;
  /** The server's last ERROR on this connection, if it sent one. */
  error: PvpErrorCode | null;
}

type Handler<K extends S2COp> = (msg: Extract<S2CMessage, { op: K }>) => void;

/** Milliseconds to wait before retry number `attempt` (0 is the first). `random` is 0..1. */
export function reconnectDelay(attempt: number, options: WsReconnectOptions, random = 0.5): number {
  const base = Math.min(options.maxMs, options.baseMs * Math.pow(options.factor, Math.max(0, attempt)));
  const swing = Math.min(1, Math.max(0, options.jitter)) * (Math.min(1, Math.max(0, random)) * 2 - 1);
  return Math.max(0, Math.round(base * (1 + swing)));
}

/** This machine and the private IPv4 ranges: where a server has no certificate, so the address is ws://. */
const LOCAL_HOST = /^(localhost|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|\[::1\])(:|\/|$)/i;

/**
 * A server address as a WebSocket URL, or null if it is not one. `https://` becomes `wss://` and `http://` becomes `ws://`
 * (a tunnel prints its address as https). A bare host gets `wss://`, or `ws://` on this machine and the LAN, where there is
 * no certificate. Anything else (`javascript:`, `file:`) is refused.
 */
export function normalizeServerUrl(raw: string | null | undefined): string | null {
  let s = (raw ?? '').trim();
  if (!s) return null;
  if (/^https:\/\//i.test(s)) s = `wss://${s.slice(8)}`;
  else if (/^http:\/\//i.test(s)) s = `ws://${s.slice(7)}`;
  // No scheme: a bare host, with or without a port ('localhost:7777' is not a scheme called localhost).
  else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `${LOCAL_HOST.test(s) ? 'ws' : 'wss'}://${s}`;
  try {
    const url = new URL(s);
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return null;
    if (!url.hostname) return null;
    // A WebSocket URL may not carry a fragment: the constructor throws on one.
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

/** The server named by `?server=` in a page address (a Direct Connect invite link), as a WebSocket URL, or null. */
export function parseServerUrlFromLocation(search?: string): string | null {
  const query = search ?? (typeof location === 'undefined' ? '' : location.search);
  try {
    return normalizeServerUrl(new URLSearchParams(query).get('server'));
  } catch {
    return null;
  }
}

export class WsRoom {
  /** The address in use, normalised. */
  readonly url: string;
  state: WsRoomState = 'idle';
  /** The latest WELCOME: the slot, the team, what the server is running. Null until the first. */
  welcome: S2CWelcome | null = null;
  /** The round trip, milliseconds, smoothed over the last pings. 0 until the first PONG. */
  rttMs = 0;
  /** The newest single round trip. */
  lastRttMs = 0;
  /** Add this to the local clock for the server's: taken from the ping with the shortest trip of the last eight. */
  clockOffsetMs = 0;
  /** Retries made since the last WELCOME. */
  attempts = 0;
  /** The server's last ERROR, kept until the next WELCOME. */
  lastError: S2CError | null = null;
  /** Counters, for a bandwidth check: frames and bytes each way, and frames that would not decode. */
  readonly stats = { sent: 0, received: 0, bytesOut: 0, bytesIn: 0, badFrames: 0 };

  private readonly hello: WsRoomOptions['hello'];
  private readonly pingIntervalMs: number;
  private readonly pongTimeoutMs: number;
  private readonly handshakeTimeoutMs: number;
  private readonly reconnect: WsReconnectOptions;
  private readonly Socket: WebSocketCtor | undefined;
  private readonly now: () => number;
  private readonly random: () => number;

  private ws: WebSocketLike | null = null;
  private token = '';
  private closedByUser = false;
  private pingSeq = 0;
  private lastPongAt = 0;
  private readonly samples: { rtt: number; offset: number }[] = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly handlers = new Map<number, Set<(msg: S2CMessage) => void>>();
  private readonly anyHandlers = new Set<(msg: S2CMessage) => void>();
  private readonly stateHandlers = new Set<(state: WsRoomState, room: WsRoom) => void>();
  private readonly closeHandlers = new Set<(info: WsCloseInfo) => void>();

  constructor(options: WsRoomOptions) {
    const url = normalizeServerUrl(options.url);
    if (!url) throw new Error(`WsRoom: '${options.url}' is not a ws:// or wss:// address`);
    this.url = url;
    this.hello = options.hello;
    this.pingIntervalMs = options.pingIntervalMs ?? 2000;
    this.pongTimeoutMs = options.pongTimeoutMs ?? 10_000;
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? 8000;
    const r = options.reconnect;
    this.reconnect = r === false ? { ...WS_RECONNECT_DEFAULTS, enabled: false } : { ...WS_RECONNECT_DEFAULTS, ...(typeof r === 'object' ? r : {}) };
    this.Socket = options.WebSocket ?? ((globalThis as { WebSocket?: unknown }).WebSocket as WebSocketCtor | undefined);
    this.now = options.now ?? (() => performance.now());
    this.random = options.random ?? Math.random;
  }

  /** In the game: WELCOME has arrived and the socket is open. */
  get ready(): boolean {
    return this.state === 'ready';
  }

  /** The slot the server gave this client, or -1 before WELCOME. */
  get slot(): number {
    return this.welcome?.slot ?? -1;
  }

  /** The server's clock now, milliseconds, by this machine's reckoning. */
  serverNow(): number {
    return this.now() + this.clockOffsetMs;
  }

  /** Opens the connection. Does nothing if one is open, opening or timed; after `close()` it starts afresh. */
  connect(): void {
    if (this.state !== 'idle' && this.state !== 'closed') return;
    this.closedByUser = false;
    this.attempts = 0;
    this.lastError = null;
    this.open();
  }

  /** Leaves for good: no reconnect follows. Safe to call twice, and before `connect()`. */
  close(code = 1000, reason = 'client closed'): void {
    this.closedByUser = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      this.unhook(ws);
      try { ws.close(code, reason); } catch { /* already gone */ }
    }
    this.setState('closed');
  }

  /**
   * Sends one message. False, and nothing is sent, unless the room is ready: before WELCOME the server would drop it, and
   * with no connection there is nowhere for it to go. A message the codec cannot write (a slot of 99) throws: that is a bug
   * in the caller, not a state of the network.
   */
  send(msg: C2SMessage): boolean {
    if (this.state !== 'ready') return false;
    return this.write(msg);
  }

  /** Hears one kind of message, typed. Returns the function that stops it. */
  on<K extends S2COp>(op: K, handler: Handler<K>): () => void {
    const set = this.handlers.get(op) ?? new Set<(msg: S2CMessage) => void>();
    this.handlers.set(op, set);
    const h = handler as (msg: S2CMessage) => void;
    set.add(h);
    return () => { set.delete(h); };
  }

  /** Hears every message. Returns the function that stops it. */
  onMessage(handler: (msg: S2CMessage) => void): () => void {
    this.anyHandlers.add(handler);
    return () => { this.anyHandlers.delete(handler); };
  }

  /** Hears every change of `state`. */
  onState(handler: (state: WsRoomState, room: WsRoom) => void): () => void {
    this.stateHandlers.add(handler);
    return () => { this.stateHandlers.delete(handler); };
  }

  /** Hears every connection that ends, with whether another is coming. */
  onClose(handler: (info: WsCloseInfo) => void): () => void {
    this.closeHandlers.add(handler);
    return () => { this.closeHandlers.delete(handler); };
  }

  // ---- the socket ----

  private open(): void {
    const Socket = this.Socket;
    if (!Socket) {
      this.setState('closed');
      this.emitClose({ code: 0, reason: 'This runtime has no WebSocket.', willReconnect: false, attempt: 0, delayMs: 0, error: null });
      return;
    }
    this.setState('connecting');
    let ws: WebSocketLike;
    try {
      ws = new Socket(this.url);
    } catch (e) {
      this.dropped(null, 0, e instanceof Error ? e.message : 'The socket could not be opened.');
      return;
    }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.setState('handshake');
      this.write({
        op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: this.hello.name, build: this.hello.build ?? '',
        password: this.hello.password ?? '', token: this.token,
      });
    };
    ws.onmessage = event => {
      if (this.ws === ws) this.receive(event.data);
    };
    ws.onclose = event => {
      if (this.ws === ws) this.dropped(ws, event?.code ?? 1006, event?.reason ?? '');
    };
    // An error is always followed by a close, which is where the retry is decided.
    ws.onerror = () => {};
    this.handshakeTimer = setTimeout(() => {
      this.handshakeTimer = null;
      if (this.ws === ws && this.state !== 'ready') this.kill(ws, 4000, 'The server did not answer.');
    }, this.handshakeTimeoutMs);
  }

  private unhook(ws: WebSocketLike): void {
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
  }

  /** Closes a socket this side has given up on, and goes through the same door as one the far side dropped. */
  private kill(ws: WebSocketLike, code: number, reason: string): void {
    this.unhook(ws);
    try { ws.close(code, reason); } catch { /* already gone */ }
    this.dropped(ws, code, reason);
  }

  private write(msg: C2SMessage): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== OPEN) return false;
    const frame = encodeC2S(msg);
    try {
      ws.send(frame);
    } catch {
      return false;
    }
    this.stats.sent++;
    this.stats.bytesOut += frame.byteLength;
    return true;
  }

  private receive(data: unknown): void {
    const msg = decodeS2C(data);
    if (!msg) {
      this.stats.badFrames++;
      return;
    }
    this.stats.received++;
    this.stats.bytesIn += (data as { byteLength?: number }).byteLength ?? 0;
    if (msg.op === S2C_WELCOME) this.welcomed(msg);
    else if (msg.op === S2C_PONG) this.pong(msg.clientTime, msg.serverTime);
    else if (msg.op === S2C_ERROR) this.lastError = msg;
    const set = this.handlers.get(msg.op);
    if (set) for (const h of [...set]) h(msg);
    for (const h of [...this.anyHandlers]) h(msg);
  }

  private welcomed(msg: S2CWelcome): void {
    this.welcome = msg;
    this.token = msg.token;
    this.attempts = 0;
    this.lastError = null;
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
    this.handshakeTimer = null;
    // A first guess at the server's clock, half a trip out. The first PONG replaces it.
    if (this.samples.length === 0) this.clockOffsetMs = msg.serverTime - this.now();
    this.lastPongAt = this.now();
    this.setState('ready');
    this.ping();
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => this.ping(), this.pingIntervalMs);
  }

  // ---- the clock ----

  private ping(): void {
    const ws = this.ws;
    if (!ws || this.state !== 'ready') return;
    if (this.now() - this.lastPongAt > this.pongTimeoutMs) {
      this.kill(ws, 4001, 'The server stopped answering.');
      return;
    }
    this.pingSeq = (this.pingSeq + 1) & 0xffff;
    this.write({ op: C2S_PING, seq: this.pingSeq, clientTime: this.now() });
  }

  private pong(clientTime: number, serverTime: number): void {
    const now = this.now();
    const rtt = now - clientTime;
    // A PONG that answers nothing this client sent: from before a clock reset, or made up.
    if (!(rtt >= 0) || rtt > 60_000) return;
    this.lastPongAt = now;
    this.lastRttMs = rtt;
    this.rttMs = this.samples.length === 0 ? rtt : this.rttMs + (rtt - this.rttMs) * 0.2;
    // The server stamped its clock half a trip ago, give or take. The shorter the trip, the less there is to be wrong about.
    this.samples.push({ rtt, offset: serverTime + rtt / 2 - now });
    if (this.samples.length > 8) this.samples.shift();
    let best = this.samples[0]!;
    for (const s of this.samples) if (s.rtt < best.rtt) best = s;
    this.clockOffsetMs = best.offset;
  }

  // ---- dropping and coming back ----

  private clearTimers(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
    this.pingTimer = this.retryTimer = this.handshakeTimer = null;
  }

  private dropped(ws: WebSocketLike | null, code: number, reason: string): void {
    if (ws) this.unhook(ws);
    this.ws = null;
    this.clearTimers();
    // A new connection is a new path: the old round trips say nothing about it.
    this.samples.length = 0;
    const error = this.lastError?.code ?? null;
    const fatal = error !== null && WIRE_FATAL_ERRORS.includes(error);
    const retry = !this.closedByUser && !fatal && this.reconnect.enabled && this.attempts < this.reconnect.maxAttempts;
    if (!retry) {
      this.setState('closed');
      this.emitClose({ code, reason, willReconnect: false, attempt: 0, delayMs: 0, error });
      return;
    }
    const delayMs = reconnectDelay(this.attempts, this.reconnect, this.random());
    this.attempts++;
    this.setState('reconnecting');
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.closedByUser) this.open();
    }, delayMs);
    this.emitClose({ code, reason, willReconnect: true, attempt: this.attempts, delayMs, error });
  }

  private setState(state: WsRoomState): void {
    if (this.state === state) return;
    this.state = state;
    for (const h of [...this.stateHandlers]) h(state, this);
  }

  private emitClose(info: WsCloseInfo): void {
    for (const h of [...this.closeHandlers]) h(info);
  }
}

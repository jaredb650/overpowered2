/**
 * The PVP server's front door (docs/proposals/pvp.md, section 8.2): one HTTP port that answers `/health` and `/info`
 * and speaks WebSocket (RFC 6455) to the players. One connection a player, binary frames, TCP_NODELAY.
 *
 * Node 22 built-ins only: no `ws`, nothing to install. What a game server needs of the RFC is all here: the handshake,
 * masked client frames, the three payload lengths, fragmented messages, ping, pong and close, a cap on message size
 * and on clients, and a heartbeat that drops a client that has gone silent. Compression (permessage-deflate) is not
 * offered: the packets are small and already packed.
 *
 *   const ws = new WsServer({ getInfo: () => ({ name, map, players }) });
 *   ws.on('connection', client => { ... });
 *   ws.on('message', (client, data, isBinary) => { ... });
 *   ws.on('close', (client, code, reason) => { ... });
 *   const { port } = await ws.listen(8080, '0.0.0.0');
 *   ws.broadcast(snapshot);            // encoded once, written to everyone
 *   await ws.close();
 */
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const EMPTY = Buffer.alloc(0);

const OP_CONTINUATION = 0x0;
const OP_TEXT = 0x1;
const OP_BINARY = 0x2;
const OP_CLOSE = 0x8;
const OP_PING = 0x9;
const OP_PONG = 0xa;
/** A message in more pieces than this is refused: empty fragments would otherwise pile up without ever reaching the size cap. */
const MAX_FRAGMENTS = 1024;

/** The browser's numbers for a socket's state. A client is never seen CONNECTING: it is handed over open. */
export const WS_CONNECTING = 0;
export const WS_OPEN = 1;
export const WS_CLOSING = 2;
export const WS_CLOSED = 3;
export type WsReadyState = typeof WS_CONNECTING | typeof WS_OPEN | typeof WS_CLOSING | typeof WS_CLOSED;

/** Close codes this server sends on its own account. */
export const WS_CLOSE = {
  normal: 1000,
  goingAway: 1001,
  protocolError: 1002,
  badData: 1007,
  policy: 1008,
  tooBig: 1009,
  /** "Try again later": the server is full. */
  full: 1013,
  /** Reported, never sent: the connection dropped with no close frame. */
  abnormal: 1006,
} as const;

/** `Sec-WebSocket-Accept` for a client's `Sec-WebSocket-Key`. */
export function wsAcceptKey(key: string): string {
  return createHash('sha1').update(key + GUID).digest('base64');
}

/** One unmasked frame, server to client, header and payload in a single buffer so it leaves in one write. */
export function encodeFrame(opcode: number, payload: Uint8Array, fin = true): Buffer {
  const len = payload.length;
  const header = len < 126 ? 2 : len < 65536 ? 4 : 10;
  const frame = Buffer.allocUnsafe(header + len);
  frame[0] = (fin ? 0x80 : 0) | (opcode & 0x0f);
  if (header === 2) frame[1] = len;
  else if (header === 4) {
    frame[1] = 126;
    frame.writeUInt16BE(len, 2);
  } else {
    frame[1] = 127;
    frame.writeUInt32BE(Math.floor(len / 0x100000000), 2);
    frame.writeUInt32BE(len >>> 0, 6);
  }
  frame.set(payload, header);
  return frame;
}

/** A close frame's payload: the code, then as much of the reason as fits a control frame's 125 bytes. */
function closePayload(code: number, reason: string): Buffer {
  let text = Buffer.from(reason, 'utf8');
  for (let n = reason.length; text.length > 123; n--) text = Buffer.from(reason.slice(0, n - 1), 'utf8');
  const payload = Buffer.allocUnsafe(2 + text.length);
  payload.writeUInt16BE(code, 0);
  payload.set(text, 2);
  return payload;
}

/** Codes a close frame may carry on the wire (RFC 6455, 7.4). */
const validCloseCode = (code: number): boolean =>
  (code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006) || (code >= 3000 && code <= 4999);

const utf8 = new TextDecoder('utf-8', { fatal: true });
function isUtf8(bytes: Uint8Array): boolean {
  try {
    utf8.decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export interface WsClient {
  /** Counts up from 1 for the life of the server; never reused. */
  readonly id: number;
  readonly remoteAddress: string;
  readonly readyState: WsReadyState;
  /** WebSocket bytes on the wire, frame headers included (not TCP or TLS overhead). */
  readonly bytesSent: number;
  readonly bytesReceived: number;
  /** Bytes written and not yet taken by the network. */
  readonly bufferedAmount: number;
  /** Round trip of the last heartbeat ping in milliseconds, or -1 before the first answer. */
  readonly rttMs: number;
  /** A binary frame for bytes, a text frame for a string. False when the client is not open: nothing was sent. */
  send(data: Uint8Array | string): boolean;
  /** Starts the closing handshake. The 'close' event follows when the client has answered, or after the close timeout. */
  close(code?: number, reason?: string): void;
  /** Drops the connection at once, with no close frame. */
  terminate(): void;
}

export interface WsServerOptions {
  /** Most clients at once. One more is told 1013 "server full". Default 64. */
  maxClients?: number;
  /** Largest message taken from a client, in bytes, whole or in fragments. A bigger one closes it with 1009. Default 64 KB. */
  maxPayload?: number;
  /** A ping goes to every client this often. 0 turns the heartbeat off. Default 15 s. */
  pingIntervalMs?: number;
  /** A client that has sent nothing at all for this long (no pong, no data) is dropped. Default 45 s. */
  deadTimeoutMs?: number;
  /** How long a closing client has to answer before its socket is destroyed. Default 2 s. */
  closeTimeoutMs?: number;
  /** A client this far behind on what it has been sent is dropped: it is not reading. Default 4 MB. */
  maxBufferedBytes?: number;
  /** What `GET /info` answers, as JSON. May be async. */
  getInfo?: () => unknown;
  /** False refuses the handshake with 403: a ban list, an origin check. */
  verifyClient?: (request: IncomingMessage) => boolean;
  /** Extra HTTP routes. Return true when the request was answered. Runs before `/health` and `/info`. */
  onRequest?: (request: IncomingMessage, response: ServerResponse) => boolean;
  /**
   * Take the client's address from `CF-Connecting-IP`, `Fly-Client-IP` or `X-Forwarded-For`. Only for a server that
   * can be reached through its proxy alone (a Cloudflare tunnel, Fly.io): anyone else can write those headers.
   */
  trustProxy?: boolean;
}

export interface WsServerEvents {
  connection: [client: WsClient, request: IncomingMessage];
  /** A whole message. Text arrives as its UTF-8 bytes with `isBinary` false. */
  message: [client: WsClient, data: Uint8Array, isBinary: boolean];
  /** Once per client. 1006 when the connection dropped with no close frame. */
  close: [client: WsClient, code: number, reason: string];
  /** A socket error, or a listener that threw. Never thrown for want of a listener: it is logged instead. */
  error: [error: Error, client: WsClient | null];
}

interface Limits {
  maxPayload: number;
  maxBufferedBytes: number;
  closeTimeoutMs: number;
}

interface Host {
  readonly limits: Limits;
  onMessage(c: Connection, data: Uint8Array, isBinary: boolean): void;
  onGone(c: Connection, code: number, reason: string): void;
  onError(err: Error, c: Connection | null): void;
  count(sent: number, received: number): void;
}

class Connection implements WsClient {
  readyState: WsReadyState = WS_OPEN;
  bytesSent = 0;
  bytesReceived = 0;
  rttMs = -1;
  /** performance.now() of the last byte from the client. */
  lastSeen = performance.now();

  private pending: Buffer = EMPTY;
  private fragments: Buffer[] | null = null;
  private fragmentOpcode = 0;
  private fragmentBytes = 0;
  private sentClose = false;
  private gotClose = false;
  /** Set when this side failed the connection: whatever the client sends from then on is thrown away. */
  private discard = false;
  private failCode = 0;
  private peerCode = 0;
  private reason = '';
  private closeTimer: NodeJS.Timeout | null = null;
  private pingAt = 0;

  constructor(readonly id: number, readonly remoteAddress: string, private readonly socket: Socket, private readonly host: Host) {
    socket.setNoDelay(true);
    socket.setTimeout(0);
    socket.on('data', chunk => this.onData(chunk as Buffer));
    socket.on('end', () => socket.end());
    socket.on('error', err => {
      this.host.onError(err, this);
      socket.destroy();
    });
    socket.on('close', () => this.onSocketClosed());
  }

  get bufferedAmount(): number {
    return this.socket.writableLength;
  }

  send(data: Uint8Array | string): boolean {
    if (this.readyState !== WS_OPEN) return false;
    return typeof data === 'string'
      ? this.write(encodeFrame(OP_TEXT, Buffer.from(data, 'utf8')))
      : this.write(encodeFrame(OP_BINARY, data));
  }

  /** Writes a frame already encoded, so a broadcast encodes once. */
  sendFrame(frame: Buffer): boolean {
    return this.readyState === WS_OPEN && this.write(frame);
  }

  ping(): void {
    if (this.readyState !== WS_OPEN) return;
    this.pingAt = performance.now();
    this.write(encodeFrame(OP_PING, EMPTY));
  }

  close(code: number = WS_CLOSE.normal, reason = ''): void {
    if (!validCloseCode(code)) throw new RangeError(`WsClient.close: ${code} is not a close code`);
    if (this.readyState !== WS_OPEN) return;
    this.sendClose(code, reason);
  }

  terminate(why = ''): void {
    if (this.readyState === WS_CLOSED) return;
    if (why && !this.reason) this.reason = why;
    this.socket.destroy();
  }

  private write(frame: Buffer): boolean {
    if (!this.socket.writable) return false;
    this.socket.write(frame);
    this.bytesSent += frame.length;
    this.host.count(frame.length, 0);
    if (this.socket.writableLength > this.host.limits.maxBufferedBytes) {
      this.terminate('send buffer full');
      return false;
    }
    return true;
  }

  /** The close frame, then the wait for the client's own: it goes when that arrives, or when the timer runs out. */
  private sendClose(code: number, reason: string): void {
    if (this.sentClose) return;
    this.sentClose = true;
    this.write(encodeFrame(OP_CLOSE, closePayload(code, reason)));
    this.readyState = WS_CLOSING;
    this.closeTimer ??= setTimeout(() => this.socket.destroy(), this.host.limits.closeTimeoutMs);
  }

  /**
   * The client broke the protocol. It is told why and nothing more is read from it. The socket is ended, not
   * destroyed: destroying it with the rest of an oversized message still arriving would reset the connection, and
   * the client would never see the close frame.
   */
  private fail(code: number, reason: string): void {
    if (this.discard) return;
    this.discard = true;
    this.failCode = code;
    this.reason = reason;
    this.pending = EMPTY;
    this.fragments = null;
    this.sendClose(code, reason);
    this.socket.end();
  }

  private onData(chunk: Buffer): void {
    this.bytesReceived += chunk.length;
    this.host.count(0, chunk.length);
    this.lastSeen = performance.now();
    if (this.discard || this.gotClose) return;
    const buf = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    const max = this.host.limits.maxPayload;
    let at = 0;
    while (!this.discard && !this.gotClose) {
      const left = buf.length - at;
      if (left < 2) break;
      const b0 = buf[at]!, b1 = buf[at + 1]!;
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      if (b0 & 0x70) return this.fail(WS_CLOSE.protocolError, 'reserved bits set');
      if (!(b1 & 0x80)) return this.fail(WS_CLOSE.protocolError, 'client frames must be masked');
      let len = b1 & 0x7f;
      let header = 2;
      if (len === 126) {
        if (left < 4) break;
        len = buf.readUInt16BE(at + 2);
        header = 4;
      } else if (len === 127) {
        if (left < 10) break;
        // Anything with the high word set is far over any limit; it is never read as a length.
        if (buf.readUInt32BE(at + 2) !== 0) return this.fail(WS_CLOSE.tooBig, 'message too big');
        len = buf.readUInt32BE(at + 6);
        header = 10;
      }
      if (opcode >= 0x8) {
        if (!fin || len > 125) return this.fail(WS_CLOSE.protocolError, 'bad control frame');
      } else if (len + (opcode === OP_CONTINUATION ? this.fragmentBytes : 0) > max) {
        // Refused on the header alone: the payload is never buffered.
        return this.fail(WS_CLOSE.tooBig, 'message too big');
      }
      const total = header + 4 + len;
      if (left < total) break;
      const m0 = buf[at + header]!, m1 = buf[at + header + 1]!, m2 = buf[at + header + 2]!, m3 = buf[at + header + 3]!;
      const payload = Buffer.allocUnsafe(len);
      const from = at + header + 4;
      for (let i = 0; i + 3 < len; i += 4) {
        payload[i] = buf[from + i]! ^ m0;
        payload[i + 1] = buf[from + i + 1]! ^ m1;
        payload[i + 2] = buf[from + i + 2]! ^ m2;
        payload[i + 3] = buf[from + i + 3]! ^ m3;
      }
      for (let i = len & ~3; i < len; i++) payload[i] = buf[from + i]! ^ buf[at + header + (i & 3)]!;
      at += total;
      this.onFrame(opcode, fin, payload);
    }
    // A copy, so a few bytes of a split header do not keep the whole chunk they came in alive.
    this.pending = this.discard || this.gotClose || at >= buf.length ? EMPTY : Buffer.from(buf.subarray(at));
  }

  private onFrame(opcode: number, fin: boolean, payload: Buffer): void {
    switch (opcode) {
      case OP_TEXT:
      case OP_BINARY:
        if (this.fragments) return this.fail(WS_CLOSE.protocolError, 'new message inside a fragmented one');
        if (fin) return this.deliver(opcode, payload);
        this.fragments = [payload];
        this.fragmentOpcode = opcode;
        this.fragmentBytes = payload.length;
        return;
      case OP_CONTINUATION: {
        if (!this.fragments) return this.fail(WS_CLOSE.protocolError, 'continuation with nothing to continue');
        if (this.fragments.length >= MAX_FRAGMENTS) return this.fail(WS_CLOSE.policy, 'too many fragments');
        this.fragments.push(payload);
        this.fragmentBytes += payload.length;
        if (!fin) return;
        const whole = Buffer.concat(this.fragments, this.fragmentBytes);
        this.fragments = null;
        this.fragmentBytes = 0;
        return this.deliver(this.fragmentOpcode, whole);
      }
      case OP_PING:
        if (this.readyState === WS_OPEN) this.write(encodeFrame(OP_PONG, payload));
        return;
      case OP_PONG:
        if (this.pingAt) {
          this.rttMs = performance.now() - this.pingAt;
          this.pingAt = 0;
        }
        return;
      case OP_CLOSE:
        return this.onCloseFrame(payload);
      default:
        return this.fail(WS_CLOSE.protocolError, 'unknown opcode');
    }
  }

  private deliver(opcode: number, data: Buffer): void {
    // Once this side has asked to close, what the client was still sending is of no use to anyone.
    if (this.readyState !== WS_OPEN) return;
    if (opcode === OP_TEXT && !isUtf8(data)) return this.fail(WS_CLOSE.badData, 'text is not UTF-8');
    this.host.onMessage(this, data, opcode === OP_BINARY);
  }

  private onCloseFrame(payload: Buffer): void {
    if (payload.length === 1) return this.fail(WS_CLOSE.protocolError, 'bad close frame');
    let code = 0, reason = '';
    if (payload.length >= 2) {
      code = payload.readUInt16BE(0);
      const text = payload.subarray(2);
      if (!validCloseCode(code)) return this.fail(WS_CLOSE.protocolError, 'bad close code');
      if (!isUtf8(text)) return this.fail(WS_CLOSE.badData, 'close reason is not UTF-8');
      reason = text.toString('utf8');
    }
    this.gotClose = true;
    // 1005 is "no code given": said here, never sent.
    this.peerCode = code || 1005;
    if (!this.reason) this.reason = reason;
    this.sendClose(code || WS_CLOSE.normal, '');
    this.socket.end();
  }

  private onSocketClosed(): void {
    if (this.readyState === WS_CLOSED) return;
    this.readyState = WS_CLOSED;
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
    this.pending = EMPTY;
    this.fragments = null;
    this.host.onGone(this, this.failCode || this.peerCode || WS_CLOSE.abnormal, this.reason);
  }
}

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

function sendJson(req: IncomingMessage, res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    ...CORS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    ...extra,
  });
  res.end(req.method === 'HEAD' ? undefined : text);
}

const header = (req: IncomingMessage, name: string): string => {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v) ?? '';
};

export class WsServer extends EventEmitter<WsServerEvents> {
  readonly maxClients: number;
  readonly maxPayload: number;
  readonly pingIntervalMs: number;
  readonly deadTimeoutMs: number;
  /** Totals over the life of the server, clients that have left included. */
  bytesSent = 0;
  bytesReceived = 0;

  private readonly options: WsServerOptions;
  private readonly connections = new Map<number, Connection>();
  private readonly host: Host;
  private http: Server | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private nextId = 1;
  private startedAt = 0;
  private lastBeat = 0;
  private closing: Promise<void> | null = null;
  /** Set while closing: called when the last client has gone. */
  private onEmpty: (() => void) | null = null;

  constructor(options: WsServerOptions = {}) {
    super();
    this.options = options;
    this.maxClients = options.maxClients ?? 64;
    this.maxPayload = options.maxPayload ?? 64 * 1024;
    this.pingIntervalMs = options.pingIntervalMs ?? 15000;
    this.deadTimeoutMs = options.deadTimeoutMs ?? 45000;
    this.host = {
      limits: {
        maxPayload: this.maxPayload,
        maxBufferedBytes: options.maxBufferedBytes ?? 4 * 1024 * 1024,
        closeTimeoutMs: options.closeTimeoutMs ?? 2000,
      },
      onMessage: (c, data, isBinary) => this.safely(c, () => this.emit('message', c, data, isBinary)),
      onGone: (c, code, reason) => {
        this.connections.delete(c.id);
        this.safely(c, () => this.emit('close', c, code, reason));
        if (this.connections.size === 0) this.onEmpty?.();
      },
      onError: (err, c) => this.report(err, c),
      count: (sent, received) => {
        this.bytesSent += sent;
        this.bytesReceived += received;
      },
    };
  }

  /** The clients that are open or closing, by id. */
  get clients(): ReadonlyMap<number, WsClient> {
    return this.connections;
  }

  get clientCount(): number {
    return this.connections.size;
  }

  /** Port 0 takes any free port. Resolves with what was bound. */
  listen(port: number, host = '0.0.0.0'): Promise<{ port: number; host: string }> {
    if (this.http) return Promise.reject(new Error('WsServer: already listening'));
    const server = createServer((req, res) => this.onRequest(req, res));
    this.http = server;
    server.on('upgrade', (req, socket, head) => this.onUpgrade(req, socket as Socket, head));
    server.on('clientError', (_err, socket) => {
      if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    });
    return new Promise((resolve, reject) => {
      const failed = (err: Error) => {
        this.http = null;
        reject(err);
      };
      server.once('error', failed);
      server.listen(port, host, () => {
        server.off('error', failed);
        server.on('error', err => this.report(err, null));
        this.startedAt = this.lastBeat = performance.now();
        if (this.pingIntervalMs > 0) {
          this.heartbeat = setInterval(() => this.beat(), this.pingIntervalMs);
          this.heartbeat.unref();
        }
        const bound = server.address() as AddressInfo;
        resolve({ port: bound.port, host: bound.address });
      });
    });
  }

  /** One frame to every open client but `excludeId`. Returns how many it went to. */
  broadcast(data: Uint8Array | string, excludeId?: number): number {
    if (this.connections.size === 0) return 0;
    const frame = typeof data === 'string' ? encodeFrame(OP_TEXT, Buffer.from(data, 'utf8')) : encodeFrame(OP_BINARY, data);
    let sent = 0;
    for (const c of this.connections.values()) if (c.id !== excludeId && c.sendFrame(frame)) sent++;
    return sent;
  }

  /**
   * Stops taking connections, tells every client 1001 "going away", and resolves when the port is free. A client that
   * does not answer is dropped after the close timeout.
   */
  close(): Promise<void> {
    if (this.closing) return this.closing;
    const server = this.http;
    if (!server) return Promise.resolve();
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    // The HTTP server's own close does not wait for sockets that became WebSockets, so they are waited for here.
    const stopped = new Promise<void>(resolve => server.close(() => resolve()));
    const emptied = new Promise<void>(resolve => {
      if (this.connections.size === 0) resolve();
      else this.onEmpty = resolve;
    });
    for (const c of this.connections.values()) c.close(WS_CLOSE.goingAway, 'server shutting down');
    // Idle keep-alive connections from /health and /info would hold the port open; WebSockets are not touched by this.
    server.closeAllConnections();
    this.closing = Promise.all([stopped, emptied]).then(() => {
      this.http = null;
      this.closing = null;
      this.onEmpty = null;
    });
    return this.closing;
  }

  private beat(): void {
    const now = performance.now();
    // Silence only counts while the server was listening. When the server itself has hung (a map load, a long
    // collection) this timer fires late, and by as much as it is late nobody could have been heard.
    const late = now - this.lastBeat - this.pingIntervalMs;
    this.lastBeat = now;
    let suspects: Connection[] | null = null;
    for (const c of this.connections.values()) {
      if (late > 0) c.lastSeen += late;
      if (now - c.lastSeen > this.deadTimeoutMs) (suspects ??= []).push(c);
      else c.ping();
    }
    if (!suspects) return;
    // Judged after the sockets have been read once more: a timer fires before the data waiting in them is seen.
    const doubted = suspects;
    setImmediate(() => {
      const t = performance.now();
      for (const c of doubted) if (t - c.lastSeen > this.deadTimeoutMs) c.terminate('heartbeat timeout');
    });
  }

  private report(err: Error, c: Connection | null): void {
    if (this.listenerCount('error') > 0) this.emit('error', err, c);
    else console.error(`[ws] ${c ? `client ${c.id}: ` : ''}${err.message}`);
  }

  /** A listener that throws must not take the socket's data handler, and the server, down with it. */
  private safely(c: Connection, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      this.report(err instanceof Error ? err : new Error(String(err)), c);
    }
  }

  private onRequest(req: IncomingMessage, res: ServerResponse): void {
    if (req.method === 'OPTIONS') {
      // A page on https asking a server on a home network is also asked for this by Chrome (Private Network Access).
      const pna = header(req, 'access-control-request-private-network') ? { 'Access-Control-Allow-Private-Network': 'true' } : {};
      res.writeHead(204, {
        ...CORS,
        'Access-Control-Allow-Headers': header(req, 'access-control-request-headers') || '*',
        ...pna,
        'Content-Length': 0,
      });
      res.end();
      return;
    }
    if (this.options.onRequest?.(req, res)) return;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(req, res, 405, { ok: false, error: 'method not allowed' }, { Allow: 'GET, HEAD, OPTIONS' });
      return;
    }
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/health') {
      sendJson(req, res, 200, {
        ok: true,
        uptimeSec: Math.floor((performance.now() - this.startedAt) / 1000),
        clients: this.connections.size,
        maxClients: this.maxClients,
      });
    } else if (path === '/info') {
      Promise.resolve()
        .then(() => this.options.getInfo?.() ?? {})
        .then(info => sendJson(req, res, 200, info))
        .catch((err: unknown) => {
          this.report(err instanceof Error ? err : new Error(String(err)), null);
          if (!res.headersSent) sendJson(req, res, 500, { ok: false, error: 'info unavailable' });
        });
    } else if (path === '/') {
      sendJson(req, res, 200, { ok: true, websocket: true, endpoints: ['/health', '/info'] });
    } else {
      sendJson(req, res, 404, { ok: false, error: 'not found' });
    }
  }

  private onUpgrade(req: IncomingMessage, socket: Socket, head: Buffer): void {
    // Until a Connection owns it, an error on the socket has no one else to hear it.
    const quiet = (): void => {};
    socket.on('error', quiet);
    const refuse = (status: number, text: string, extra = ''): void => {
      socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n${extra}\r\n`);
    };
    const key = header(req, 'sec-websocket-key');
    if (
      req.method !== 'GET' || header(req, 'upgrade').toLowerCase() !== 'websocket'
      || !/(^|,)\s*upgrade\s*(,|$)/i.test(header(req, 'connection')) || !/^[+/0-9A-Za-z]{22}==$/.test(key)
    ) return refuse(400, 'Bad Request');
    if (header(req, 'sec-websocket-version') !== '13') return refuse(426, 'Upgrade Required', 'Sec-WebSocket-Version: 13\r\n');
    if (this.closing || !this.http) return refuse(503, 'Service Unavailable');
    if (this.options.verifyClient && !this.options.verifyClient(req)) return refuse(403, 'Forbidden');

    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${wsAcceptKey(key)}\r\n\r\n`,
    );
    if (this.connections.size >= this.maxClients) {
      // Shaken hands with and then turned away, so the game can say "server full" and not "could not connect".
      socket.write(encodeFrame(OP_CLOSE, closePayload(WS_CLOSE.full, 'server full')));
      socket.end();
      setTimeout(() => socket.destroy(), this.host.limits.closeTimeoutMs).unref();
      return;
    }
    socket.off('error', quiet);
    const connection = new Connection(this.nextId++, this.addressOf(req, socket), socket, this.host);
    this.connections.set(connection.id, connection);
    this.safely(connection, () => this.emit('connection', connection, req));
    // Frames that came in the same packet as the handshake.
    if (head.length > 0) socket.unshift(head);
  }

  private addressOf(req: IncomingMessage, socket: Socket): string {
    if (this.options.trustProxy) {
      const forwarded = header(req, 'cf-connecting-ip') || header(req, 'fly-client-ip') || header(req, 'x-forwarded-for').split(',')[0]!.trim();
      if (forwarded) return forwarded;
    }
    return socket.remoteAddress ?? '';
  }
}

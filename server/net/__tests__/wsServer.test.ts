/**
 * The PVP server's WebSocket gateway (server/net/wsServer.ts), talked to the two ways a client can: Node 22's own
 * `WebSocket` and `fetch`, as a browser would, and a bare TCP socket writing frames by hand for what a well-behaved
 * client never sends (fragments, pings, unmasked frames, bad opcodes, a client gone silent).
 */
import { connect, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeFrame, WS_CLOSED, WS_OPEN, wsAcceptKey, WsServer, type WsClient, type WsServerOptions } from '../wsServer';

// ---- helpers ---------------------------------------------------------------------------------------------------

const servers: WsServer[] = [];
const sockets: WebSocket[] = [];
const raws: Socket[] = [];

async function start(options: WsServerOptions = {}): Promise<{ server: WsServer; port: number; http: string; ws: string }> {
  const server = new WsServer(options);
  servers.push(server);
  const { port } = await server.listen(0, '127.0.0.1');
  return { server, port, http: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}` };
}

afterEach(async () => {
  for (const s of sockets.splice(0)) if (s.readyState <= 1) s.close();
  for (const s of raws.splice(0)) s.destroy();
  await Promise.all(servers.splice(0).map(s => s.close()));
});

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(5);
  }
}

function open(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  sockets.push(ws);
  return new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(ws), { once: true });
    ws.addEventListener('error', () => reject(new Error(`could not connect to ${url}`)), { once: true });
  });
}

const closed = (ws: WebSocket): Promise<CloseEvent> =>
  new Promise(resolve => ws.addEventListener('close', e => resolve(e), { once: true }));

const nextMessage = (ws: WebSocket): Promise<MessageEvent> =>
  new Promise(resolve => ws.addEventListener('message', e => resolve(e), { once: true }));

/** Bytes that differ along their length, so a shifted or wrongly unmasked payload cannot pass. */
function pattern(n: number, seed = 1): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  let x = (seed * 2654435761) >>> 0;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}

/** A client frame written by hand. `mask` false leaves it unmasked, which a client must never do. */
function clientFrame(opcode: number, payload: Uint8Array, o: { fin?: boolean; mask?: boolean; lengthBytes?: 0 | 2 | 8; rsv?: number } = {}): Buffer {
  const len = payload.length;
  const ext = o.lengthBytes ?? (len < 126 ? 0 : len < 65536 ? 2 : 8);
  const masked = o.mask !== false;
  const out = Buffer.alloc(2 + ext + (masked ? 4 : 0) + len);
  out[0] = ((o.fin ?? true) ? 0x80 : 0) | (o.rsv ?? 0) | opcode;
  out[1] = (masked ? 0x80 : 0) | (ext === 0 ? len : ext === 2 ? 126 : 127);
  if (ext === 2) out.writeUInt16BE(len, 2);
  if (ext === 8) out.writeBigUInt64BE(BigInt(len), 2);
  let at = 2 + ext;
  if (masked) {
    const key = [0x37, 0xfa, 0x21, 0x3d];
    for (let i = 0; i < 4; i++) out[at + i] = key[i]!;
    at += 4;
    for (let i = 0; i < len; i++) out[at + i] = payload[i]! ^ key[i & 3]!;
  } else out.set(payload, at);
  return out;
}

interface Frame { fin: boolean; opcode: number; payload: Buffer }

/** A bare TCP client: does the handshake itself and reads the server's frames. */
class Raw {
  readonly frames: Frame[] = [];
  /** The HTTP answer to the handshake, headers and all. */
  response = '';
  ended = false;
  private buf: Buffer = Buffer.alloc(0);
  private upgraded = false;

  private constructor(readonly socket: Socket) {
    socket.on('data', chunk => this.onData(chunk as Buffer));
    socket.on('close', () => { this.ended = true; });
    socket.on('error', () => {});
  }

  static async connect(port: number, headers: Record<string, string | null> = {}): Promise<Raw> {
    const socket = connect(port, '127.0.0.1');
    raws.push(socket);
    socket.setNoDelay(true);
    await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
    const raw = new Raw(socket);
    const all: Record<string, string | null> = {
      Host: `127.0.0.1:${port}`, Upgrade: 'websocket', Connection: 'Upgrade',
      'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version': '13', ...headers,
    };
    const lines = Object.entries(all).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`);
    socket.write(`GET / HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
    await until('the handshake answer', () => raw.response !== '' || raw.ended);
    return raw;
  }

  get status(): number {
    return Number(this.response.split(' ')[1]);
  }

  send(...frames: Buffer[]): void {
    for (const f of frames) this.socket.write(f);
  }

  async frame(opcode?: number): Promise<Frame> {
    let found: Frame | undefined;
    await until(`a frame${opcode === undefined ? '' : ` with opcode ${opcode}`}`, () => {
      const i = this.frames.findIndex(f => opcode === undefined || f.opcode === opcode);
      if (i < 0) return false;
      found = this.frames.splice(i, 1)[0];
      return true;
    });
    return found!;
  }

  /** The code of the close frame the server sends. */
  async closeCode(): Promise<number> {
    return (await this.frame(0x8)).payload.readUInt16BE(0);
  }

  private onData(chunk: Buffer): void {
    this.buf = Buffer.concat([this.buf, chunk]);
    if (!this.upgraded) {
      const end = this.buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      this.response = this.buf.subarray(0, end).toString('latin1');
      this.buf = this.buf.subarray(end + 4);
      this.upgraded = true;
    }
    for (;;) {
      if (this.buf.length < 2) return;
      let len = this.buf[1]! & 0x7f, head = 2;
      // The server never masks.
      if (this.buf[1]! & 0x80) throw new Error('the server sent a masked frame');
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); head = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); head = 10; }
      if (this.buf.length < head + len) return;
      this.frames.push({ fin: (this.buf[0]! & 0x80) !== 0, opcode: this.buf[0]! & 0x0f, payload: Buffer.from(this.buf.subarray(head, head + len)) });
      this.buf = this.buf.subarray(head + len);
    }
  }
}

/** What the server heard, kept in order. */
function record(server: WsServer) {
  const log = {
    connections: [] as WsClient[],
    messages: [] as { client: WsClient; data: Uint8Array; isBinary: boolean }[],
    closes: [] as { client: WsClient; code: number; reason: string }[],
    errors: [] as Error[],
  };
  server.on('connection', client => log.connections.push(client));
  server.on('message', (client, data, isBinary) => log.messages.push({ client, data, isBinary }));
  server.on('close', (client, code, reason) => log.closes.push({ client, code, reason }));
  server.on('error', err => log.errors.push(err));
  return log;
}

// ---- the pieces ------------------------------------------------------------------------------------------------

describe('handshake key and frame encoder', () => {
  it('computes the accept key of the RFC\'s own example', () => {
    expect(wsAcceptKey('dGhlIHNhbXBsZSBub25jZQ==')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  });

  it('writes 7-bit, 16-bit and 64-bit lengths, unmasked', () => {
    const small = encodeFrame(0x2, pattern(125));
    expect([small[0], small[1], small.length]).toEqual([0x82, 125, 127]);
    const mid = encodeFrame(0x2, pattern(126));
    expect([mid[0], mid[1], mid.readUInt16BE(2), mid.length]).toEqual([0x82, 126, 126, 130]);
    const edge = encodeFrame(0x2, pattern(65535));
    expect([edge[1], edge.readUInt16BE(2), edge.length]).toEqual([126, 65535, 65539]);
    const big = encodeFrame(0x2, pattern(65536));
    expect([big[1], Number(big.readBigUInt64BE(2)), big.length]).toEqual([127, 65536, 65546]);
    expect(Buffer.from(big.subarray(10)).equals(Buffer.from(pattern(65536)))).toBe(true);
    expect(encodeFrame(0x1, Buffer.from('hi'))[0]).toBe(0x81);
    expect(encodeFrame(0x9, Buffer.alloc(0))).toEqual(Buffer.from([0x89, 0]));
    expect(encodeFrame(0x2, Buffer.alloc(1), false)[0]).toBe(0x02);
  });
});

// ---- HTTP ------------------------------------------------------------------------------------------------------

describe('HTTP: /health, /info and CORS', () => {
  it('answers /health with the server\'s state, readable from any page', async () => {
    const { http, ws } = await start({ maxClients: 12 });
    await open(ws);
    const res = await fetch(`${http}/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json() as Record<string, unknown>;
    expect(body).toEqual({ ok: true, uptimeSec: expect.any(Number), clients: 1, maxClients: 12 });
    expect(body.uptimeSec).toBeGreaterThanOrEqual(0);
  });

  it('answers /info from the callback it was given, sync or async, with CORS', async () => {
    let players = 3;
    const { http } = await start({ getInfo: () => ({ name: 'Docket 2', map: 'killhouse', mode: 'tdm', players, maxPlayers: 16 }) });
    const res = await fetch(`${http}/info?probe=1`, { headers: { Origin: 'https://example.github.io' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toEqual({ name: 'Docket 2', map: 'killhouse', mode: 'tdm', players: 3, maxPlayers: 16 });
    players = 7;
    expect((await (await fetch(`${http}/info`)).json() as { players: number }).players).toBe(7);

    const later = await start({ getInfo: async () => { await sleep(5); return { ready: true }; } });
    expect(await (await fetch(`${later.http}/info`)).json()).toEqual({ ready: true });
    const bare = await start();
    expect(await (await fetch(`${bare.http}/info`)).json()).toEqual({});
  });

  it('answers the preflight a browser sends first', async () => {
    const { http } = await start();
    const res = await fetch(`${http}/info`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://example.github.io', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-probe', 'Access-Control-Request-Private-Network': 'true' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toContain('GET');
    expect(res.headers.get('access-control-allow-headers')).toBe('x-probe');
    expect(res.headers.get('access-control-allow-private-network')).toBe('true');
    expect(await res.text()).toBe('');
  });

  it('says what it is at /, 404 elsewhere, 405 to a POST, 500 when the info callback throws', async () => {
    const { http, server } = await start({ getInfo: () => { throw new Error('no info today'); } });
    const log = record(server);
    expect(await (await fetch(`${http}/`)).json()).toEqual({ ok: true, websocket: true, endpoints: ['/health', '/info'] });
    const missing = await fetch(`${http}/nope`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('access-control-allow-origin')).toBe('*');
    const post = await fetch(`${http}/health`, { method: 'POST', body: 'x' });
    expect(post.status).toBe(405);
    const head = await fetch(`${http}/health`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    const broken = await fetch(`${http}/info`);
    expect(broken.status).toBe(500);
    expect(log.errors.map(e => e.message)).toEqual(['no info today']);
  });

  it('lets the server add its own routes', async () => {
    const { http } = await start({
      onRequest: (req, res) => {
        if (req.url !== '/servers') return false;
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end('listed');
        return true;
      },
    });
    expect(await (await fetch(`${http}/servers`)).text()).toBe('listed');
    expect((await fetch(`${http}/health`)).status).toBe(200);
  });
});

// ---- WebSocket, as a browser speaks it -------------------------------------------------------------------------

describe('WebSocket with Node\'s own client', () => {
  it('binds the port it is given and reports it', async () => {
    const server = new WsServer();
    servers.push(server);
    const bound = await server.listen(0, '127.0.0.1');
    expect(bound.host).toBe('127.0.0.1');
    expect(bound.port).toBeGreaterThan(0);
    await expect(server.listen(0)).rejects.toThrow(/already listening/);
    const clash = new WsServer();
    await expect(clash.listen(bound.port, '127.0.0.1')).rejects.toThrow(/EADDRINUSE/);
    // The one that failed can be used again.
    servers.push(clash);
    expect((await clash.listen(0, '127.0.0.1')).port).toBeGreaterThan(0);
  });

  it('hands over a client with an id, an address and an open state', async () => {
    const { server, ws } = await start();
    const log = record(server);
    await open(ws);
    await open(ws);
    await until('two connections', () => log.connections.length === 2);
    const [a, b] = log.connections;
    expect(a!.id).toBe(1);
    expect(b!.id).toBe(2);
    expect(a!.remoteAddress).toBe('127.0.0.1');
    expect(a!.readyState).toBe(WS_OPEN);
    expect(a!.rttMs).toBe(-1);
    expect(server.clientCount).toBe(2);
    expect([...server.clients.keys()]).toEqual([1, 2]);
  });

  it.each([
    ['empty', 0], ['one byte', 1], ['small, the last 7-bit length', 125], ['the first 16-bit length', 126],
    ['medium, 1 KB', 1024], ['large, 16 KB', 16384], ['the last 16-bit length', 65535], ['the first 64-bit length', 65536],
    ['200 KB', 200000],
  ])('round-trips a binary message: %s', async (_name, size) => {
    const { server, ws } = await start({ maxPayload: 256 * 1024 });
    server.on('message', (client, data, isBinary) => {
      expect(isBinary).toBe(true);
      expect(client.send(data)).toBe(true);
    });
    const sock = await open(ws);
    const sent = pattern(size, size + 1);
    const reply = nextMessage(sock);
    sock.send(sent);
    const got = new Uint8Array((await reply).data as ArrayBuffer);
    expect(got.length).toBe(size);
    expect(Buffer.from(got).equals(Buffer.from(sent))).toBe(true);
  });

  it('round-trips text, and tells text from binary', async () => {
    const { server, ws } = await start();
    const log = record(server);
    server.on('message', (client, data, isBinary) => { if (!isBinary) client.send(Buffer.from(data).toString('utf8').toUpperCase()); });
    const sock = await open(ws);
    const reply = nextMessage(sock);
    sock.send('brain chip · arbitrage ✓');
    expect((await reply).data).toBe('BRAIN CHIP · ARBITRAGE ✓');
    expect(log.messages[0]!.isBinary).toBe(false);
  });

  it('counts the bytes on the wire, both ways', async () => {
    const { server, ws } = await start();
    const log = record(server);
    const sock = await open(ws);
    await until('the connection', () => log.connections.length === 1);
    const client = log.connections[0]!;
    expect(client.bytesSent).toBe(0);
    expect(client.bytesReceived).toBe(0);
    sock.send(pattern(100));
    await until('the message', () => log.messages.length === 1);
    // 2 bytes of header, 4 of mask, 100 of payload.
    expect(client.bytesReceived).toBe(106);
    const reply = nextMessage(sock);
    client.send(pattern(300));
    await reply;
    // 4 bytes of header (16-bit length), no mask, 300 of payload.
    expect(client.bytesSent).toBe(304);
    expect(client.bufferedAmount).toBe(0);
    expect(server.bytesSent).toBe(304);
    expect(server.bytesReceived).toBe(106);
  });

  it('serves 16 clients at once: each sends, each hears the other 15, all leave cleanly', async () => {
    const N = 16;
    const { server, ws, http } = await start();
    const log = record(server);
    // What one player sends goes to everyone else, as a pose would.
    server.on('message', (client, data) => {
      expect(server.broadcast(data, client.id)).toBe(N - 1);
    });
    const socks = await Promise.all(Array.from({ length: N }, () => open(ws)));
    await until('16 connections', () => log.connections.length === N);
    expect(server.clientCount).toBe(N);
    expect(new Set(log.connections.map(c => c.id)).size).toBe(N);
    expect((await (await fetch(`${http}/health`)).json() as { clients: number }).clients).toBe(N);

    const heard = socks.map(() => [] as number[]);
    let poses = true;
    socks.forEach((s, i) => s.addEventListener('message', e => {
      if (!poses) return;
      const bytes = new Uint8Array(e.data as ArrayBuffer);
      // Every packet is 64 bytes of one player's number: a torn or mixed frame would show.
      expect(bytes.length).toBe(64);
      expect(bytes.every(b => b === bytes[0])).toBe(true);
      heard[i]!.push(bytes[0]!);
    }));
    socks.forEach((s, i) => s.send(new Uint8Array(64).fill(i + 1)));
    await until('every client to hear the other 15', () => heard.every(h => h.length === N - 1));
    heard.forEach((h, i) => {
      const others = Array.from({ length: N }, (_, j) => j + 1).filter(n => n !== i + 1);
      expect([...h].sort((a, b) => a - b)).toEqual(others);
    });

    // And one from the server to all of them.
    poses = false;
    const all = socks.map(s => nextMessage(s));
    expect(server.broadcast(new Uint8Array([9, 9, 9]))).toBe(N);
    for (const m of await Promise.all(all)) expect(Array.from(new Uint8Array(m.data as ArrayBuffer))).toEqual([9, 9, 9]);

    const gone = socks.map(s => closed(s));
    socks.forEach(s => s.close(1000, 'bye'));
    for (const e of await Promise.all(gone)) {
      expect(e.code).toBe(1000);
      expect(e.wasClean).toBe(true);
    }
    await until('16 close events', () => log.closes.length === N);
    expect(log.closes.every(c => c.code === 1000 && c.reason === 'bye')).toBe(true);
    expect(log.closes.every(c => c.client.readyState === WS_CLOSED)).toBe(true);
    expect(server.clientCount).toBe(0);
    expect(server.broadcast(new Uint8Array(1))).toBe(0);
    expect(log.errors).toEqual([]);
  });

  it('refuses a message over the limit with 1009 and keeps serving the others', async () => {
    const { server, ws } = await start();
    expect(server.maxPayload).toBe(64 * 1024);
    const log = record(server);
    server.on('message', (client, data) => client.send(data));
    const big = await open(ws), fine = await open(ws);
    await until('both', () => log.connections.length === 2);
    const end = closed(big);
    big.send(pattern(64 * 1024 + 1));
    const e = await end;
    expect(e.code).toBe(1009);
    await until('the close', () => log.closes.length === 1);
    expect(log.closes[0]).toMatchObject({ code: 1009, reason: 'message too big' });
    expect(log.messages.length).toBe(0);
    // Exactly at the limit is fine, and the other client never noticed.
    const reply = nextMessage(fine);
    fine.send(pattern(64 * 1024));
    expect(((await reply).data as ArrayBuffer).byteLength).toBe(64 * 1024);
    expect(server.clientCount).toBe(1);
  });

  it('turns the client over the cap away with 1013 "server full"', async () => {
    const { server, ws } = await start({ maxClients: 2 });
    const log = record(server);
    const a = await open(ws);
    await open(ws);
    const third = new WebSocket(ws);
    sockets.push(third);
    const e = await closed(third);
    expect(e.code).toBe(1013);
    expect(e.reason).toBe('server full');
    expect(log.connections.length).toBe(2);
    expect(server.clientCount).toBe(2);
    // A place freed is a place to take.
    const left = closed(a);
    a.close();
    await left;
    await until('the place to free', () => server.clientCount === 1);
    await open(ws);
    await until('the newcomer', () => log.connections.length === 3);
  });

  it('closes a client from the server with a code and a reason', async () => {
    const { server, ws } = await start();
    const log = record(server);
    const sock = await open(ws);
    await until('the connection', () => log.connections.length === 1);
    const client = log.connections[0]!;
    const end = closed(sock);
    client.close(4001, 'kicked by the Office');
    expect(client.send(new Uint8Array(1))).toBe(false);
    const e = await end;
    expect(e.code).toBe(4001);
    expect(e.reason).toBe('kicked by the Office');
    expect(e.wasClean).toBe(true);
    await until('the close event', () => log.closes.length === 1);
    expect(log.closes[0]!.code).toBe(4001);
    expect(client.readyState).toBe(WS_CLOSED);
    expect(() => client.close(1005)).toThrow(RangeError);
    client.close();
    client.terminate();
  });

  it('refuses the handshake when verifyClient says no', async () => {
    const { ws, server } = await start({ verifyClient: req => req.url !== '/banned' });
    const log = record(server);
    await expect(open(`${ws}/banned`)).rejects.toThrow(/could not connect/);
    await open(`${ws}/welcome`);
    await until('the one allowed', () => log.connections.length === 1);
  });

  it('survives a listener that throws', async () => {
    const { server, ws } = await start();
    const errors: string[] = [];
    server.on('error', (err, client) => errors.push(`${client?.id}: ${err.message}`));
    let n = 0;
    server.on('message', (client, data) => {
      if (++n === 1) throw new Error('bug in the game');
      client.send(data);
    });
    const sock = await open(ws);
    sock.send(new Uint8Array([1]));
    const reply = nextMessage(sock);
    sock.send(new Uint8Array([2]));
    expect(Array.from(new Uint8Array((await reply).data as ArrayBuffer))).toEqual([2]);
    expect(errors).toEqual(['1: bug in the game']);
  });

  it('shuts down cleanly: every client told 1001, the port freed, twice is harmless', async () => {
    const { server, ws, http, port } = await start();
    const log = record(server);
    const socks = await Promise.all([open(ws), open(ws), open(ws)]);
    // A keep-alive HTTP connection must not hold the port open either.
    await (await fetch(`${http}/health`)).json();
    const ends = socks.map(s => closed(s));
    const first = server.close(), second = server.close();
    await Promise.all([first, second]);
    for (const e of await Promise.all(ends)) {
      expect(e.code).toBe(1001);
      expect(e.reason).toBe('server shutting down');
    }
    expect(log.closes.length).toBe(3);
    expect(server.clientCount).toBe(0);
    await expect(fetch(`${http}/health`)).rejects.toThrow();
    await expect(open(ws)).rejects.toThrow();
    await server.close();
    // The port is free for the next server.
    const next = new WsServer();
    servers.push(next);
    expect((await next.listen(port, '127.0.0.1')).port).toBe(port);
  });

  it('drops a closing client that never answers, after the close timeout', async () => {
    const { server, port } = await start({ closeTimeoutMs: 60 });
    const log = record(server);
    const raw = await Raw.connect(port);
    await until('the connection', () => log.connections.length === 1);
    const t0 = Date.now();
    await server.close();
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(await raw.closeCode()).toBe(1001);
    expect(log.closes[0]!.code).toBe(1006);
  });
});

// ---- WebSocket, frame by frame ---------------------------------------------------------------------------------

describe('RFC 6455 on a bare socket', () => {
  it('answers the handshake with 101 and the right accept key', async () => {
    const { port } = await start();
    const raw = await Raw.connect(port);
    expect(raw.status).toBe(101);
    expect(raw.response).toMatch(/^HTTP\/1\.1 101 Switching Protocols\r\n/);
    expect(raw.response).toMatch(/\r\nUpgrade: websocket(\r\n|$)/);
    expect(raw.response).toMatch(/\r\nConnection: Upgrade(\r\n|$)/);
    expect(raw.response).toMatch(/\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=(\r\n|$)/);
    // Compression is not offered, so none is agreed.
    expect(raw.response).not.toMatch(/Sec-WebSocket-Extensions/i);
  });

  it('refuses a handshake that is not one: wrong version 426, no key 400, bad key 400', async () => {
    const { port, server } = await start();
    const old = await Raw.connect(port, { 'Sec-WebSocket-Version': '8' });
    expect(old.status).toBe(426);
    expect(old.response).toMatch(/Sec-WebSocket-Version: 13/);
    expect((await Raw.connect(port, { 'Sec-WebSocket-Key': null })).status).toBe(400);
    expect((await Raw.connect(port, { 'Sec-WebSocket-Key': 'short' })).status).toBe(400);
    expect((await Raw.connect(port, { Upgrade: 'h2c' })).status).toBe(400);
    expect(server.clientCount).toBe(0);
  });

  it('reads masked frames of all three lengths', async () => {
    const { server, port } = await start({ maxPayload: 128 * 1024 });
    const log = record(server);
    const raw = await Raw.connect(port);
    const sizes = [5, 125, 126, 300, 65535, 65536, 70000];
    for (const n of sizes) raw.send(clientFrame(0x2, pattern(n, n)));
    await until('seven messages', () => log.messages.length === sizes.length);
    sizes.forEach((n, i) => expect(Buffer.from(log.messages[i]!.data).equals(Buffer.from(pattern(n, n)))).toBe(true));
    // A short payload in a longer length field than it needs is still a length.
    raw.send(clientFrame(0x2, pattern(5), { lengthBytes: 2 }), clientFrame(0x2, pattern(6), { lengthBytes: 8 }));
    await until('two more', () => log.messages.length === sizes.length + 2);
    expect(log.messages.slice(-2).map(m => m.data.length)).toEqual([5, 6]);
  });

  it('puts a fragmented message back together, with a ping answered in the middle of it', async () => {
    const { server, port } = await start();
    const log = record(server);
    const raw = await Raw.connect(port);
    const whole = pattern(3000, 7);
    raw.send(clientFrame(0x2, whole.subarray(0, 1000), { fin: false }));
    raw.send(clientFrame(0x9, Buffer.from('are you there')));
    raw.send(clientFrame(0x0, whole.subarray(1000, 1000), { fin: false }));
    raw.send(clientFrame(0x0, whole.subarray(1000, 2500), { fin: false }));
    const pong = await raw.frame(0xa);
    expect(pong.payload.toString()).toBe('are you there');
    expect(log.messages.length).toBe(0);
    raw.send(clientFrame(0x0, whole.subarray(2500)));
    await until('the whole message', () => log.messages.length === 1);
    expect(log.messages[0]!.isBinary).toBe(true);
    expect(Buffer.from(log.messages[0]!.data).equals(Buffer.from(whole))).toBe(true);
    // Text in pieces, cut in the middle of a character.
    const text = Buffer.from('Galactic Council · Section 19 ✓');
    raw.send(clientFrame(0x1, text.subarray(0, 18), { fin: false }), clientFrame(0x0, text.subarray(18)));
    await until('the text', () => log.messages.length === 2);
    expect(log.messages[1]!.isBinary).toBe(false);
    expect(Buffer.from(log.messages[1]!.data).toString()).toBe('Galactic Council · Section 19 ✓');
  });

  it('reads frames that arrive a byte at a time, and several in one packet', async () => {
    const { server, port } = await start();
    const log = record(server);
    const raw = await Raw.connect(port);
    const one = clientFrame(0x2, pattern(300, 3));
    for (const byte of one) {
      raw.socket.write(Buffer.from([byte]));
      if (byte % 16 === 0) await sleep(1);
    }
    await until('the slow frame', () => log.messages.length === 1);
    expect(Buffer.from(log.messages[0]!.data).equals(Buffer.from(pattern(300, 3)))).toBe(true);
    raw.socket.write(Buffer.concat([clientFrame(0x2, pattern(10, 1)), clientFrame(0x2, pattern(200, 2)), clientFrame(0x2, pattern(0))]));
    await until('three at once', () => log.messages.length === 4);
    expect(log.messages.slice(1).map(m => m.data.length)).toEqual([10, 200, 0]);
  });

  it('answers a ping with a pong carrying the same bytes, and takes a pong it never asked for', async () => {
    const { port, server } = await start();
    const raw = await Raw.connect(port);
    raw.send(clientFrame(0x9, pattern(125, 4)));
    expect((await raw.frame(0xa)).payload.equals(Buffer.from(pattern(125, 4)))).toBe(true);
    raw.send(clientFrame(0x9, Buffer.alloc(0)));
    expect((await raw.frame(0xa)).payload.length).toBe(0);
    raw.send(clientFrame(0xa, Buffer.from('unasked')));
    raw.send(clientFrame(0x9, Buffer.from('still here')));
    expect((await raw.frame(0xa)).payload.toString()).toBe('still here');
    expect(server.clientCount).toBe(1);
  });

  it('answers a close with a close and ends the connection', async () => {
    const { server, port } = await start();
    const log = record(server);
    const raw = await Raw.connect(port);
    const bye = Buffer.concat([Buffer.from([0x03, 0xe8]), Buffer.from('done')]);
    raw.send(clientFrame(0x8, bye));
    const reply = await raw.frame(0x8);
    expect(reply.payload.readUInt16BE(0)).toBe(1000);
    await until('the socket to end', () => raw.ended);
    await until('the close event', () => log.closes.length === 1);
    expect(log.closes[0]).toMatchObject({ code: 1000, reason: 'done' });

    // A close with no code at all is answered too, and reported as 1005.
    const bare = await Raw.connect(port);
    bare.send(clientFrame(0x8, Buffer.alloc(0)));
    expect(await bare.closeCode()).toBe(1000);
    await until('the second close event', () => log.closes.length === 2);
    expect(log.closes[1]!.code).toBe(1005);
  });

  it.each([
    ['an unmasked frame', () => clientFrame(0x2, pattern(10), { mask: false }), 1002],
    ['an unknown opcode', () => clientFrame(0x3, pattern(10)), 1002],
    ['a reserved bit', () => clientFrame(0x2, pattern(10), { rsv: 0x40 }), 1002],
    ['a continuation of nothing', () => clientFrame(0x0, pattern(10)), 1002],
    ['a ping in pieces', () => clientFrame(0x9, pattern(10), { fin: false }), 1002],
    ['a ping over 125 bytes', () => clientFrame(0x9, pattern(126)), 1002],
    ['a close with half a code', () => clientFrame(0x8, Buffer.from([0x03])), 1002],
    ['a close with a code no one may send', () => clientFrame(0x8, Buffer.from([0x03, 0xee])), 1002],
    ['text that is not UTF-8', () => clientFrame(0x1, Buffer.from([0xc3, 0x28])), 1007],
  ])('fails the connection on %s', async (_name, bad, code) => {
    const { server, port } = await start();
    const log = record(server);
    const raw = await Raw.connect(port);
    raw.send(clientFrame(0x2, pattern(4)));
    raw.send(bad());
    expect(await raw.closeCode()).toBe(code);
    // Nothing after it is listened to.
    raw.send(clientFrame(0x2, pattern(4)));
    raw.socket.end();
    await until('the close event', () => log.closes.length === 1);
    expect(log.closes[0]!.code).toBe(code);
    expect(log.messages.length).toBe(1);
    expect(server.clientCount).toBe(0);
  });

  it('fails a new message started inside a fragmented one', async () => {
    const { port } = await start();
    const raw = await Raw.connect(port);
    raw.send(clientFrame(0x2, pattern(10), { fin: false }), clientFrame(0x2, pattern(10)));
    expect(await raw.closeCode()).toBe(1002);
  });

  it('refuses an oversized message on its header alone, and one that grows too big in fragments', async () => {
    const { server, port } = await start({ maxPayload: 1000 });
    const log = record(server);
    // Only the 10 bytes that announce a 1 GB frame are ever sent.
    const liar = await Raw.connect(port);
    const header = Buffer.from([0x82, 0xff, 0, 0, 0, 0, 0x40, 0, 0, 0]);
    liar.send(header);
    expect(await liar.closeCode()).toBe(1009);
    // The high half of a 64-bit length, which no buffer could hold.
    const huge = await Raw.connect(port);
    huge.send(Buffer.from([0x82, 0xff, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));
    expect(await huge.closeCode()).toBe(1009);
    // 600 + 600 in two fragments is over a limit of 1000; 1000 exactly is not.
    const creeping = await Raw.connect(port);
    creeping.send(clientFrame(0x2, pattern(1000)));
    await until('the one that fits', () => log.messages.length === 1);
    creeping.send(clientFrame(0x2, pattern(600), { fin: false }), clientFrame(0x0, pattern(600)));
    expect(await creeping.closeCode()).toBe(1009);
    expect(log.messages.length).toBe(1);
  });

  it('refuses a message in endless empty fragments', async () => {
    const { port } = await start();
    const raw = await Raw.connect(port);
    const empty = clientFrame(0x0, Buffer.alloc(0), { fin: false });
    raw.send(clientFrame(0x2, Buffer.alloc(0), { fin: false }), Buffer.concat(Array.from({ length: 1100 }, () => empty)));
    expect(await raw.closeCode()).toBe(1008);
  });
});

// ---- heartbeat -------------------------------------------------------------------------------------------------

describe('heartbeat', () => {
  it('pings every client, measures the round trip, and drops the one that has gone silent', async () => {
    const { server, ws, port } = await start({ pingIntervalMs: 25, deadTimeoutMs: 250 });
    expect(server.pingIntervalMs).toBe(25);
    const log = record(server);
    // Node's client answers pings by itself, as a browser does. The bare socket never will.
    const alive = await open(ws);
    const silent = await Raw.connect(port);
    await until('both', () => log.connections.length === 2);
    const [living, dead] = log.connections;
    const ping = await silent.frame(0x9);
    expect(ping.payload.length).toBe(0);
    await until('the silent one to be dropped', () => log.closes.length === 1, 3000);
    expect(log.closes[0]!.client).toBe(dead);
    expect(log.closes[0]).toMatchObject({ code: 1006, reason: 'heartbeat timeout' });
    await until('its socket to go', () => silent.ended);
    // The one that answers is still here, well past the timeout, and its ping is known.
    await sleep(350);
    expect(alive.readyState).toBe(WebSocket.OPEN);
    expect(living!.readyState).toBe(WS_OPEN);
    expect(living!.rttMs).toBeGreaterThanOrEqual(0);
    expect(living!.rttMs).toBeLessThan(1000);
    expect(server.clientCount).toBe(1);
  });

  it('keeps a client that only ever sends data', async () => {
    const { server, port } = await start({ pingIntervalMs: 25, deadTimeoutMs: 250 });
    const log = record(server);
    const raw = await Raw.connect(port);
    for (let i = 0; i < 12; i++) {
      raw.send(clientFrame(0x2, pattern(8, i)));
      await sleep(50);
    }
    expect(log.closes.length).toBe(0);
    expect(log.messages.length).toBe(12);
    expect(server.clientCount).toBe(1);
  });

  it('can be turned off', async () => {
    const { server, port } = await start({ pingIntervalMs: 0, deadTimeoutMs: 20 });
    const raw = await Raw.connect(port);
    await sleep(120);
    expect(raw.frames.length).toBe(0);
    expect(server.clientCount).toBe(1);
  });

  it('does not take its own hang for everyone\'s silence', async () => {
    const { server, ws } = await start({ pingIntervalMs: 20, deadTimeoutMs: 150 });
    const log = record(server);
    const socks = await Promise.all([open(ws), open(ws), open(ws)]);
    await until('three', () => log.connections.length === 3);
    await sleep(60);
    // The server stops dead for longer than the timeout, as a map load would make it. The pongs are waiting when it wakes.
    const until0 = performance.now() + 400;
    while (performance.now() < until0) { /* busy */ }
    await sleep(150);
    expect(log.closes.length).toBe(0);
    expect(server.clientCount).toBe(3);
    expect(socks.every(s => s.readyState === WebSocket.OPEN)).toBe(true);
  });
});

describe('a client that does not read', () => {
  it('is dropped once it is too far behind, and the rest are not held up', async () => {
    const { server, port, ws } = await start({ maxBufferedBytes: 256 * 1024, pingIntervalMs: 0 });
    const log = record(server);
    const stuck = await Raw.connect(port);
    stuck.socket.pause();
    const fine = await open(ws);
    await until('both', () => log.connections.length === 2);
    let got = 0;
    fine.addEventListener('message', () => { got++; });
    const packet = pattern(32 * 1024);
    let rounds = 0;
    for (; rounds < 4000 && log.closes.length === 0; rounds++) {
      server.broadcast(packet);
      // One packet a turn of the loop, so the client that does read is never more than a packet behind.
      await new Promise<void>(r => setImmediate(r));
    }
    await until('the stuck client to be dropped', () => log.closes.length === 1);
    expect(log.closes[0]).toMatchObject({ code: 1006, reason: 'send buffer full' });
    expect(log.closes[0]!.client).toBe(log.connections[0]);
    await until('the other to have heard every packet', () => got === rounds, 10000);
    expect(server.clientCount).toBe(1);
  });
});

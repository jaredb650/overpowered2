/**
 * The PVP client's connection (src/net/wsRoom.ts): the address it accepts, the handshake, typed listeners, the ping and the
 * server clock, the reconnect with its growing wait, and that `close()` ends it. Most of it runs on a fake socket and fake
 * timers; the last block opens Node's real `WebSocket` against a small server written here, frames and all.
 */
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PVP_PRESETS } from '../../pvp/loadout';
import {
  C2S_CHAT, C2S_HELLO, C2S_INPUT, C2S_LOADOUT_SET, C2S_PING, PVP_PROTOCOL_VERSION, S2C_CHAT, S2C_ERROR, S2C_PONG, S2C_SNAPSHOT, S2C_WELCOME,
  decodeC2S, encodeS2C, type C2SMessage, type PvpErrorCode, type S2CMessage, type S2CSnapshot, type S2CWelcome,
} from '../pvpWire';
import {
  WS_RECONNECT_DEFAULTS, WsRoom, normalizeServerUrl, parseServerUrlFromLocation, reconnectDelay, type WebSocketLike, type WsCloseInfo,
  type WsRoomOptions, type WsRoomState,
} from '../wsRoom';

// ---- a socket that goes nowhere, driven by the test ----

class FakeSocket implements WebSocketLike {
  static all: FakeSocket[] = [];
  static get last(): FakeSocket { return FakeSocket.all.at(-1)!; }
  binaryType = 'blob';
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sent: Uint8Array[] = [];
  closedWith: { code?: number; reason?: string } | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: Uint8Array): void {
    if (this.readyState !== 1) throw new Error('InvalidStateError');
    this.sent.push(data);
  }
  close(code?: number, reason?: string): void {
    this.closedWith = { code, reason };
    this.readyState = 3;
  }
  // What the far side does.
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  /** A frame from the server, as a browser hands it over: an ArrayBuffer. */
  deliver(msg: S2CMessage): void {
    const bytes = encodeS2C(msg);
    this.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
  }
  raw(data: unknown): void {
    this.onmessage?.({ data });
  }
  drop(code = 1006, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
  get messages(): C2SMessage[] {
    return this.sent.map(frame => decodeC2S(frame)!);
  }
  of<K extends C2SMessage['op']>(op: K): Extract<C2SMessage, { op: K }>[] {
    return this.messages.filter((m): m is Extract<C2SMessage, { op: K }> => m.op === op);
  }
}

const welcome = (over: Partial<S2CWelcome> = {}): S2CWelcome => ({
  op: S2C_WELCOME, protocol: PVP_PROTOCOL_VERSION, slot: 5, team: 1, token: 'tok-A', serverTime: 50_000,
  info: {
    name: 'Test', mapId: 'killhouse', mode: 'tdm', players: 1, maxPlayers: 32, bots: 0, tickRate: 30, passworded: false, vehiclesEnabled: false,
    mutators: [], build: 'dev',
  },
  ...over,
});

const error = (code: PvpErrorCode): S2CMessage => ({ op: S2C_ERROR, code, message: code });

function room(over: Partial<WsRoomOptions> = {}): WsRoom {
  return new WsRoom({
    url: 'ws://localhost:7777', hello: { name: 'KESTREL', build: 'dev' }, WebSocket: FakeSocket, now: () => Date.now(),
    reconnect: { jitter: 0 }, ...over,
  });
}

/** Connects and gets as far as WELCOME. */
function joined(over: Partial<WsRoomOptions> = {}): { r: WsRoom; ws: FakeSocket } {
  const r = room(over);
  r.connect();
  const ws = FakeSocket.last;
  ws.open();
  ws.deliver(welcome());
  return { r, ws };
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('normalizeServerUrl', () => {
  it('keeps ws:// and wss://', () => {
    expect(normalizeServerUrl('ws://localhost:7777')).toBe('ws://localhost:7777/');
    expect(normalizeServerUrl('wss://arbitration.example.com/room/7')).toBe('wss://arbitration.example.com/room/7');
    expect(normalizeServerUrl('  WSS://Example.com  ')).toBe('wss://example.com/');
  });

  it('reads https:// as wss:// and http:// as ws://', () => {
    expect(normalizeServerUrl('https://quick-tunnel.trycloudflare.com')).toBe('wss://quick-tunnel.trycloudflare.com/');
    expect(normalizeServerUrl('http://192.168.1.20:7777/')).toBe('ws://192.168.1.20:7777/');
    expect(normalizeServerUrl('HTTPS://Example.com:8443/pvp?x=1')).toBe('wss://example.com:8443/pvp?x=1');
  });

  it('gives a bare host wss://, or ws:// on this machine and the LAN', () => {
    expect(normalizeServerUrl('op2.fly.dev')).toBe('wss://op2.fly.dev/');
    expect(normalizeServerUrl('op2.fly.dev:443')).toBe('wss://op2.fly.dev/');
    expect(normalizeServerUrl('localhost:7777')).toBe('ws://localhost:7777/');
    expect(normalizeServerUrl('127.0.0.1:7777')).toBe('ws://127.0.0.1:7777/');
    expect(normalizeServerUrl('192.168.0.12:7777')).toBe('ws://192.168.0.12:7777/');
    expect(normalizeServerUrl('10.0.0.4')).toBe('ws://10.0.0.4/');
    expect(normalizeServerUrl('172.20.1.9:7777')).toBe('ws://172.20.1.9:7777/');
    // Only real private addresses: a public name that starts with the same digits still gets a certificate.
    expect(normalizeServerUrl('10.example.com')).toBe('wss://10.example.com/');
    expect(normalizeServerUrl('localhost.example.com')).toBe('wss://localhost.example.com/');
    expect(normalizeServerUrl('172.99.1.1')).toBe('wss://172.99.1.1/');
  });

  it('drops a fragment, which a WebSocket may not carry', () => {
    expect(normalizeServerUrl('wss://example.com/#lobby')).toBe('wss://example.com/');
  });

  it('refuses anything that is not a server', () => {
    for (const bad of [null, undefined, '', '   ', 'javascript:alert(1)', 'file:///etc/passwd', 'ftp://example.com', 'data:text/html,x', 'wss://', 'http://', '://x', 'ws://exa mple.com']) {
      expect(normalizeServerUrl(bad), String(bad)).toBeNull();
    }
  });
});

describe('parseServerUrlFromLocation', () => {
  it('reads ?server= from an invite link', () => {
    expect(parseServerUrlFromLocation('?server=wss://op2.fly.dev')).toBe('wss://op2.fly.dev/');
    expect(parseServerUrlFromLocation('?map=range&server=ws://localhost:7777&dev=1')).toBe('ws://localhost:7777/');
    expect(parseServerUrlFromLocation('server=https://quick-tunnel.trycloudflare.com')).toBe('wss://quick-tunnel.trycloudflare.com/');
    expect(parseServerUrlFromLocation('?server=wss%3A%2F%2Fop2.fly.dev%3A8443%2Fa')).toBe('wss://op2.fly.dev:8443/a');
  });

  it('is null with no server, an empty one or a bad one', () => {
    for (const search of ['', '?', '?map=range', '?server=', '?server=javascript:alert(1)', '?serverx=wss://a.b']) {
      expect(parseServerUrlFromLocation(search), search).toBeNull();
    }
  });

  it('with nothing passed reads the page address, and is null where there is no page', () => {
    expect(parseServerUrlFromLocation()).toBeNull();
    vi.stubGlobal('location', { search: '?server=wss://from.the.page' });
    expect(parseServerUrlFromLocation()).toBe('wss://from.the.page/');
  });
});

describe('reconnectDelay', () => {
  it('doubles from half a second up to the limit', () => {
    const o = { ...WS_RECONNECT_DEFAULTS, jitter: 0 };
    expect([0, 1, 2, 3, 4, 5, 6, 20].map(n => reconnectDelay(n, o))).toEqual([500, 1000, 2000, 4000, 8000, 15_000, 15_000, 15_000]);
    expect(reconnectDelay(3, { ...o, baseMs: 100, factor: 3, maxMs: 1000 })).toBe(1000);
    expect(reconnectDelay(-4, o)).toBe(500);
  });

  it('moves each wait by the jitter at most, either way', () => {
    const o = { ...WS_RECONNECT_DEFAULTS, jitter: 0.2 };
    expect(reconnectDelay(1, o, 0)).toBe(800);
    expect(reconnectDelay(1, o, 0.5)).toBe(1000);
    expect(reconnectDelay(1, o, 1)).toBe(1200);
    for (let i = 0; i < 200; i++) {
      const d = reconnectDelay(2, o, Math.random());
      expect(d).toBeGreaterThanOrEqual(1600);
      expect(d).toBeLessThanOrEqual(2400);
    }
  });
});

describe('connecting', () => {
  it('opens the normalised address, asks for ArrayBuffers and says HELLO the moment the socket opens', () => {
    const r = room({ url: 'http://localhost:7777', hello: { name: 'KESTREL', build: 'a1b2c3d', password: 'hunter2' } });
    expect(r.state).toBe('idle');
    expect(FakeSocket.all).toHaveLength(0);
    r.connect();
    const ws = FakeSocket.last;
    expect(ws.url).toBe('ws://localhost:7777/');
    expect(r.url).toBe('ws://localhost:7777/');
    expect(ws.binaryType).toBe('arraybuffer');
    expect(r.state).toBe('connecting');
    expect(ws.sent).toHaveLength(0);
    ws.open();
    expect(r.state).toBe('handshake');
    expect(ws.messages).toEqual([{ op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: 'KESTREL', build: 'a1b2c3d', password: 'hunter2', token: '' }]);
  });

  it('is ready at WELCOME, with the slot the server gave', () => {
    const states: WsRoomState[] = [];
    const r = room();
    r.onState(s => states.push(s));
    expect(r.slot).toBe(-1);
    expect(r.ready).toBe(false);
    r.connect();
    FakeSocket.last.open();
    FakeSocket.last.deliver(welcome({ slot: 63, team: 2 }));
    expect(states).toEqual(['connecting', 'handshake', 'ready']);
    expect(r.ready).toBe(true);
    expect(r.slot).toBe(63);
    expect(r.welcome?.info.mapId).toBe('killhouse');
  });

  it('connect() twice opens one socket', () => {
    const r = room();
    r.connect();
    r.connect();
    FakeSocket.last.open();
    r.connect();
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('refuses an address that is not a server', () => {
    expect(() => room({ url: 'javascript:alert(1)' })).toThrow(/not a ws:\/\/ or wss:\/\/ address/);
    expect(() => room({ url: '' })).toThrow();
  });

  it('uses the global WebSocket when none is passed, as a browser and Node 22 both have', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const r = new WsRoom({ url: 'ws://localhost:1', hello: { name: 'A' } });
    r.connect();
    expect(FakeSocket.all).toHaveLength(1);
    expect(r.state).toBe('connecting');
  });

  it('closes with a reason, and does not throw, where there is no WebSocket at all', () => {
    vi.stubGlobal('WebSocket', undefined);
    const closes: WsCloseInfo[] = [];
    const r = new WsRoom({ url: 'ws://localhost:1', hello: { name: 'A' } });
    r.onClose(c => closes.push(c));
    expect(() => r.connect()).not.toThrow();
    expect(r.state).toBe('closed');
    expect(closes).toEqual([expect.objectContaining({ willReconnect: false, reason: expect.stringMatching(/no WebSocket/) })]);
  });

  it('retries when the socket cannot even be made', () => {
    let calls = 0;
    class Exploding extends FakeSocket {
      constructor(url: string) {
        if (calls++ === 0) throw new Error('SecurityError: insecure');
        super(url);
      }
    }
    const r = room({ WebSocket: Exploding });
    expect(() => r.connect()).not.toThrow();
    expect(r.state).toBe('reconnecting');
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(1);
    expect(r.state).toBe('connecting');
  });
});

describe('send', () => {
  const input: C2SMessage = {
    op: C2S_INPUT, seq: 1, tick: 2, buttons: 3, moveX: 0, moveZ: 1, pos: [1, 2, 3], vel: [0, 0, 0], yaw: 0, pitch: 0, flags: 1, weaponId: 'smg',
  };

  it('sends nothing until WELCOME, and says so', () => {
    const r = room();
    expect(r.send(input)).toBe(false);
    r.connect();
    expect(r.send(input)).toBe(false);
    FakeSocket.last.open();
    expect(r.send(input)).toBe(false);
    expect(FakeSocket.last.of(C2S_INPUT)).toHaveLength(0);
    FakeSocket.last.deliver(welcome());
    expect(r.send(input)).toBe(true);
    expect(FakeSocket.last.of(C2S_INPUT)).toEqual([input]);
  });

  it('sends each message as one binary frame the server can read', () => {
    const { r, ws } = joined();
    expect(r.send({ op: C2S_CHAT, channel: 'all', text: 'hello' })).toBe(true);
    expect(r.send({ op: C2S_LOADOUT_SET, preset: 1, loadout: PVP_PRESETS[1] })).toBe(true);
    expect(ws.sent.every(f => f instanceof Uint8Array)).toBe(true);
    expect(ws.of(C2S_CHAT)).toEqual([{ op: C2S_CHAT, channel: 'all', text: 'hello' }]);
    expect(ws.of(C2S_LOADOUT_SET)[0]!.loadout).toEqual(PVP_PRESETS[1]);
  });

  it('counts what goes out and what comes in', () => {
    const { r, ws } = joined();
    const before = { ...r.stats };
    r.send(input);
    expect(r.stats.sent).toBe(before.sent + 1);
    expect(r.stats.bytesOut).toBe(before.bytesOut + ws.sent.at(-1)!.byteLength);
    ws.deliver({ op: S2C_CHAT, from: 255, channel: 'all', text: 'hi' });
    expect(r.stats.received).toBe(before.received + 1);
    expect(r.stats.bytesIn).toBeGreaterThan(before.bytesIn);
  });

  it('is false once the connection has dropped, and after close()', () => {
    const { r, ws } = joined();
    ws.drop();
    expect(r.send(input)).toBe(false);
    const b = joined();
    b.r.close();
    expect(b.r.send(input)).toBe(false);
    expect(b.ws.of(C2S_INPUT)).toHaveLength(0);
  });

  it('is false, not an exception, when the socket refuses the frame', () => {
    const { r, ws } = joined();
    ws.send = () => { throw new Error('InvalidStateError'); };
    expect(r.send(input)).toBe(false);
    ws.readyState = 2;
    expect(r.send(input)).toBe(false);
  });

  it('throws on a message that cannot be written: that is the caller\'s bug', () => {
    const { r } = joined();
    expect(() => r.send({ op: 99 } as never)).toThrow(RangeError);
  });
});

describe('listening', () => {
  const snap: S2CSnapshot = { op: S2C_SNAPSHOT, tick: 9, timeMs: 100, ackSeq: 4, players: [], vehicles: [] };

  it('hands each message to the listeners of its kind, typed', () => {
    const { r, ws } = joined();
    const ticks: number[] = [];
    const chats: string[] = [];
    r.on(S2C_SNAPSHOT, m => ticks.push(m.tick));
    r.on(S2C_CHAT, m => chats.push(m.text));
    ws.deliver(snap);
    ws.deliver({ ...snap, tick: 10 });
    ws.deliver({ op: S2C_CHAT, from: 3, channel: 'team', text: 'B is open' });
    expect(ticks).toEqual([9, 10]);
    expect(chats).toEqual(['B is open']);
  });

  it('stops when told to, without disturbing the others', () => {
    const { r, ws } = joined();
    const a = vi.fn();
    const b = vi.fn();
    const stopA = r.on(S2C_SNAPSHOT, a);
    r.on(S2C_SNAPSHOT, b);
    ws.deliver(snap);
    stopA();
    stopA();
    ws.deliver(snap);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });

  it('a listener that removes itself mid-message does not skip the next one', () => {
    const { r, ws } = joined();
    const second = vi.fn();
    const stop = r.on(S2C_SNAPSHOT, () => stop());
    r.on(S2C_SNAPSHOT, second);
    ws.deliver(snap);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('onMessage hears everything, WELCOME included', () => {
    const r = room();
    const ops: number[] = [];
    const stop = r.onMessage(m => ops.push(m.op));
    r.connect();
    FakeSocket.last.open();
    FakeSocket.last.deliver(welcome());
    FakeSocket.last.deliver(snap);
    stop();
    FakeSocket.last.deliver(snap);
    expect(ops).toEqual([S2C_WELCOME, S2C_SNAPSHOT]);
  });

  it('reads a frame handed over as a Uint8Array or a Buffer, as Node libraries do', () => {
    const { r, ws } = joined();
    const got = vi.fn();
    r.on(S2C_SNAPSHOT, got);
    ws.raw(encodeS2C(snap));
    ws.raw(Buffer.from(encodeS2C(snap)));
    expect(got).toHaveBeenCalledTimes(2);
  });

  it('counts a frame it cannot read and carries on', () => {
    const { r, ws } = joined();
    const got = vi.fn();
    r.onMessage(got);
    for (const junk of ['text frame', new Uint8Array([200, 1, 2]), new ArrayBuffer(0), null, { blob: true }]) {
      expect(() => ws.raw(junk)).not.toThrow();
    }
    expect(r.stats.badFrames).toBe(5);
    expect(got).not.toHaveBeenCalled();
    ws.deliver(snap);
    expect(got).toHaveBeenCalledTimes(1);
  });
});

describe('the ping and the server clock', () => {
  it('pings at WELCOME and every two seconds after', () => {
    const { ws } = joined();
    expect(ws.of(C2S_PING)).toHaveLength(1);
    vi.advanceTimersByTime(1999);
    expect(ws.of(C2S_PING)).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(ws.of(C2S_PING)).toHaveLength(2);
    // Each answered, so the connection is never taken for dead.
    for (let i = 0; i < 5; i++) {
      const ping = ws.of(C2S_PING).at(-1)!;
      ws.deliver({ op: S2C_PONG, seq: ping.seq, clientTime: ping.clientTime, serverTime: 0 });
      vi.advanceTimersByTime(2000);
    }
    expect(ws.of(C2S_PING)).toHaveLength(7);
    const pings = ws.of(C2S_PING);
    expect(pings.map(p => p.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pings[1]!.clientTime - pings[0]!.clientTime).toBe(2000);
  });

  it('takes the interval it is given', () => {
    const { ws } = joined({ pingIntervalMs: 250 });
    vi.advanceTimersByTime(1000);
    expect(ws.of(C2S_PING)).toHaveLength(5);
  });

  it('measures the round trip and the difference between the two clocks', () => {
    const { r, ws } = joined();
    const SERVER_AHEAD = 5000;
    const ping = ws.of(C2S_PING)[0]!;
    // 20 ms out, 20 ms back: the server stamps its clock in the middle.
    vi.advanceTimersByTime(40);
    ws.deliver({ op: S2C_PONG, seq: ping.seq, clientTime: ping.clientTime, serverTime: ping.clientTime + 20 + SERVER_AHEAD });
    expect(r.lastRttMs).toBe(40);
    expect(r.rttMs).toBe(40);
    expect(r.clockOffsetMs).toBe(SERVER_AHEAD);
    expect(r.serverNow()).toBe(Date.now() + SERVER_AHEAD);
  });

  it('guesses the server clock from WELCOME until the first PONG', () => {
    const r = room();
    r.connect();
    FakeSocket.last.open();
    FakeSocket.last.deliver(welcome({ serverTime: Date.now() + 777 }));
    expect(r.clockOffsetMs).toBe(777);
  });

  it('trusts the ping with the shortest trip: a slow one does not move the clock', () => {
    const { r, ws } = joined();
    const answer = (tripMs: number, skewMs: number) => {
      const ping = ws.of(C2S_PING).at(-1)!;
      vi.advanceTimersByTime(tripMs);
      ws.deliver({ op: S2C_PONG, seq: ping.seq, clientTime: ping.clientTime, serverTime: ping.clientTime + tripMs / 2 + 5000 + skewMs });
      vi.advanceTimersByTime(2000 - tripMs);
    };
    answer(30, 0);
    expect(r.clockOffsetMs).toBe(5000);
    // A congested trip, all of the delay on the way back: its reading of the clock is 140 ms out.
    answer(300, 140);
    expect(r.lastRttMs).toBe(300);
    expect(r.clockOffsetMs).toBe(5000);
    expect(r.rttMs).toBeGreaterThan(30);
    expect(r.rttMs).toBeLessThan(300);
    // A shorter trip replaces it.
    answer(10, 2);
    expect(r.clockOffsetMs).toBe(5002);
  });

  it('ignores a PONG that answers nothing it sent', () => {
    const { r, ws } = joined();
    ws.deliver({ op: S2C_PONG, seq: 1, clientTime: Date.now() + 99_999, serverTime: 1 });
    ws.deliver({ op: S2C_PONG, seq: 1, clientTime: Date.now() - 600_000, serverTime: 1 });
    expect(r.lastRttMs).toBe(0);
    expect(r.rttMs).toBe(0);
  });

  it('takes a server that stops answering for dead, and reconnects', () => {
    const { r, ws } = joined();
    const closes: WsCloseInfo[] = [];
    r.onClose(c => closes.push(c));
    vi.advanceTimersByTime(10_000);
    expect(r.state).toBe('ready');
    vi.advanceTimersByTime(2000);
    expect(r.state).toBe('reconnecting');
    expect(ws.closedWith?.code).toBe(4001);
    expect(closes).toEqual([expect.objectContaining({ willReconnect: true, code: 4001 })]);
    const pingsThen = ws.of(C2S_PING).length;
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(2);
    expect(ws.of(C2S_PING)).toHaveLength(pingsThen);
  });

  it('stops pinging when the connection drops', () => {
    const { ws } = joined({ reconnect: false });
    ws.drop();
    vi.advanceTimersByTime(20_000);
    expect(ws.of(C2S_PING)).toHaveLength(1);
  });
});

describe('reconnecting', () => {
  it('opens again after half a second, then one, then two, up to the limit', () => {
    const r = room({ reconnect: { jitter: 0, maxMs: 4000 } });
    const closes: WsCloseInfo[] = [];
    r.onClose(c => closes.push(c));
    r.connect();
    const waits = [500, 1000, 2000, 4000, 4000, 4000];
    for (const [i, wait] of waits.entries()) {
      FakeSocket.last.drop(1006, 'gone');
      expect(r.state).toBe('reconnecting');
      expect(closes.at(-1)).toEqual({ code: 1006, reason: 'gone', willReconnect: true, attempt: i + 1, delayMs: wait, error: null });
      vi.advanceTimersByTime(wait - 1);
      expect(FakeSocket.all, `before ${wait} ms`).toHaveLength(i + 1);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.all, `after ${wait} ms`).toHaveLength(i + 2);
      expect(r.state).toBe('connecting');
    }
    expect(r.attempts).toBe(6);
  });

  it('starts the wait over once a WELCOME arrives', () => {
    const r = room();
    r.connect();
    FakeSocket.last.drop();
    vi.advanceTimersByTime(500);
    FakeSocket.last.drop();
    vi.advanceTimersByTime(1000);
    expect(r.attempts).toBe(2);
    FakeSocket.last.open();
    FakeSocket.last.deliver(welcome());
    expect(r.attempts).toBe(0);
    FakeSocket.last.drop();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(4);
  });

  it('a socket that opens and drops before WELCOME does not reset the wait', () => {
    const r = room();
    r.connect();
    for (const wait of [500, 1000, 2000]) {
      FakeSocket.last.open();
      FakeSocket.last.drop();
      vi.advanceTimersByTime(wait - 1);
      expect(r.state).toBe('reconnecting');
      vi.advanceTimersByTime(1);
      expect(r.state).toBe('connecting');
    }
  });

  it('asks for its old slot back with the token of the last WELCOME', () => {
    const { ws } = joined();
    expect(ws.of(C2S_HELLO)[0]!.token).toBe('');
    ws.drop();
    vi.advanceTimersByTime(500);
    const second = FakeSocket.last;
    expect(second).not.toBe(ws);
    second.open();
    expect(second.of(C2S_HELLO)[0]).toMatchObject({ name: 'KESTREL', token: 'tok-A' });
    second.deliver(welcome({ token: 'tok-B', slot: 5 }));
    second.drop();
    vi.advanceTimersByTime(500);
    FakeSocket.last.open();
    expect(FakeSocket.last.of(C2S_HELLO)[0]!.token).toBe('tok-B');
  });

  it('is ready again after the reconnect, and sends on the new socket only', () => {
    const { r, ws } = joined();
    ws.drop();
    vi.advanceTimersByTime(500);
    const second = FakeSocket.last;
    second.open();
    second.deliver(welcome());
    expect(r.ready).toBe(true);
    expect(r.send({ op: C2S_CHAT, channel: 'all', text: 'back' })).toBe(true);
    expect(second.of(C2S_CHAT)).toHaveLength(1);
    expect(ws.of(C2S_CHAT)).toHaveLength(0);
  });

  it('forgets the old connection\'s round trips', () => {
    const { r, ws } = joined();
    const ping = ws.of(C2S_PING)[0]!;
    vi.advanceTimersByTime(10);
    ws.deliver({ op: S2C_PONG, seq: ping.seq, clientTime: ping.clientTime, serverTime: ping.clientTime + 5 + 9000 });
    expect(r.clockOffsetMs).toBe(9000);
    ws.drop();
    vi.advanceTimersByTime(500);
    const second = FakeSocket.last;
    second.open();
    second.deliver(welcome({ serverTime: Date.now() + 100 }));
    const again = second.of(C2S_PING)[0]!;
    vi.advanceTimersByTime(200);
    second.deliver({ op: S2C_PONG, seq: again.seq, clientTime: again.clientTime, serverTime: again.clientTime + 100 + 100 });
    expect(r.clockOffsetMs).toBe(100);
  });

  it('ignores whatever an abandoned socket does afterwards', () => {
    const { r, ws } = joined();
    ws.drop();
    vi.advanceTimersByTime(500);
    const second = FakeSocket.last;
    second.open();
    second.deliver(welcome({ slot: 9 }));
    const got = vi.fn();
    r.onMessage(got);
    ws.deliver(welcome({ slot: 1 }));
    ws.drop();
    ws.open();
    expect(got).not.toHaveBeenCalled();
    expect(r.slot).toBe(9);
    expect(r.state).toBe('ready');
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('gives up after the attempts it was allowed', () => {
    const r = room({ reconnect: { jitter: 0, maxAttempts: 2 } });
    const closes: WsCloseInfo[] = [];
    r.onClose(c => closes.push(c));
    r.connect();
    FakeSocket.last.drop();
    vi.advanceTimersByTime(500);
    FakeSocket.last.drop();
    vi.advanceTimersByTime(1000);
    FakeSocket.last.drop();
    expect(r.state).toBe('closed');
    expect(closes.map(c => c.willReconnect)).toEqual([true, true, false]);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(3);
  });

  it('can be turned off', () => {
    for (const reconnect of [false, { enabled: false }] as const) {
      FakeSocket.all = [];
      const { r, ws } = joined({ reconnect });
      const closes: WsCloseInfo[] = [];
      r.onClose(c => closes.push(c));
      ws.drop(1001, 'going away');
      expect(r.state).toBe('closed');
      expect(closes).toEqual([{ code: 1001, reason: 'going away', willReconnect: false, attempt: 0, delayMs: 0, error: null }]);
      vi.advanceTimersByTime(60_000);
      expect(FakeSocket.all).toHaveLength(1);
    }
  });

  it('uses the jitter it is given', () => {
    const r = room({ reconnect: { jitter: 0.5 }, random: () => 1 });
    const closes: WsCloseInfo[] = [];
    r.onClose(c => closes.push(c));
    r.connect();
    FakeSocket.last.drop();
    expect(closes[0]!.delayMs).toBe(750);
    vi.advanceTimersByTime(749);
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('closes and retries a server that accepts the socket and never says WELCOME', () => {
    const r = room();
    r.connect();
    const ws = FakeSocket.last;
    ws.open();
    vi.advanceTimersByTime(7999);
    expect(r.state).toBe('handshake');
    vi.advanceTimersByTime(1);
    expect(ws.closedWith?.code).toBe(4000);
    expect(r.state).toBe('reconnecting');
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('the handshake limit does not fire once WELCOME has come', () => {
    const { r, ws } = joined({ pongTimeoutMs: 1e9 });
    vi.advanceTimersByTime(30_000);
    expect(r.state).toBe('ready');
    expect(ws.closedWith).toBeNull();
  });
});

describe('errors the server will not change its mind about', () => {
  it.each(['bad_password', 'server_full', 'bad_protocol', 'kicked', 'banned', 'shutdown', 'bad_name'] as const)('%s: no reconnect', code => {
    const r = room();
    const closes: WsCloseInfo[] = [];
    const errors: string[] = [];
    r.onClose(c => closes.push(c));
    r.on(S2C_ERROR, e => errors.push(e.code));
    r.connect();
    FakeSocket.last.open();
    FakeSocket.last.deliver(error(code));
    FakeSocket.last.drop(1008, 'refused');
    expect(errors).toEqual([code]);
    expect(r.state).toBe('closed');
    expect(r.lastError?.code).toBe(code);
    expect(closes).toEqual([{ code: 1008, reason: 'refused', willReconnect: false, attempt: 0, delayMs: 0, error: code }]);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it.each(['rate_limited', 'timeout', 'bad_message'] as const)('%s: reconnects', code => {
    const { r, ws } = joined();
    ws.deliver(error(code));
    ws.drop();
    expect(r.state).toBe('reconnecting');
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('a fatal error from a server that then holds the socket open still ends it', () => {
    const r = room();
    r.connect();
    FakeSocket.last.open();
    FakeSocket.last.deliver(error('bad_password'));
    vi.advanceTimersByTime(8000);
    expect(r.state).toBe('closed');
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('connect() after a refusal tries again from the start', () => {
    const r = room();
    r.connect();
    FakeSocket.last.open();
    FakeSocket.last.deliver(error('server_full'));
    FakeSocket.last.drop();
    expect(r.state).toBe('closed');
    r.connect();
    expect(FakeSocket.all).toHaveLength(2);
    expect(r.lastError).toBeNull();
    FakeSocket.last.open();
    FakeSocket.last.deliver(welcome());
    expect(r.ready).toBe(true);
  });
});

describe('close()', () => {
  it('closes the socket and never reconnects', () => {
    const { r, ws } = joined();
    const closes: WsCloseInfo[] = [];
    r.onClose(c => closes.push(c));
    r.close();
    expect(ws.closedWith).toEqual({ code: 1000, reason: 'client closed' });
    expect(r.state).toBe('closed');
    // The far side confirming the close, late, changes nothing.
    ws.drop(1000, 'bye');
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(closes).toEqual([]);
    expect(ws.of(C2S_PING)).toHaveLength(1);
  });

  it('cancels a reconnect that was already timed', () => {
    const { r, ws } = joined();
    ws.drop();
    expect(r.state).toBe('reconnecting');
    r.close();
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(r.state).toBe('closed');
  });

  it('cancels a connection still opening, and its handshake limit', () => {
    const r = room();
    r.connect();
    const ws = FakeSocket.last;
    r.close();
    ws.open();
    expect(ws.sent).toHaveLength(0);
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(r.state).toBe('closed');
  });

  it('is safe twice, and before connect()', () => {
    const r = room();
    expect(() => { r.close(); r.close(); }).not.toThrow();
    expect(r.state).toBe('closed');
    const j = joined();
    j.ws.close = () => { throw new Error('already closed'); };
    expect(() => { j.r.close(); j.r.close(); }).not.toThrow();
  });

  it('connect() after close() starts a new connection that reconnects again', () => {
    const { r } = joined();
    r.close();
    r.connect();
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.last.open();
    FakeSocket.last.deliver(welcome());
    expect(r.ready).toBe(true);
    FakeSocket.last.drop();
    expect(r.state).toBe('reconnecting');
  });
});

// ---- the real thing: Node's own WebSocket against a WebSocket server written out below ----

/** A WebSocket server in fifty lines (RFC 6455, binary frames under 64 KB, no extensions): what `ws` would do. */
function serve(onFrame: (frame: Uint8Array, send: (bytes: Uint8Array) => void, socket: Duplex) => void): Promise<{ server: Server; url: string; sockets: Duplex[] }> {
  const sockets: Duplex[] = [];
  const server = createServer();
  server.on('upgrade', (req, socket) => {
    sockets.push(socket);
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const send = (bytes: Uint8Array): void => {
      const head = bytes.byteLength < 126 ? Buffer.from([0x82, bytes.byteLength]) : Buffer.from([0x82, 126, bytes.byteLength >> 8, bytes.byteLength & 255]);
      socket.write(Buffer.concat([head, bytes]));
    };
    let pending: Buffer = Buffer.alloc(0);
    socket.on('error', () => {});
    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      for (;;) {
        if (pending.length < 2) return;
        const opcode = pending[0]! & 0x0f;
        let length = pending[1]! & 0x7f;
        let at = 2;
        if (length === 126) {
          if (pending.length < 4) return;
          length = pending.readUInt16BE(2);
          at = 4;
        }
        // A client always masks: four bytes of key, then the payload.
        if (pending.length < at + 4 + length) return;
        const key = pending.subarray(at, at + 4);
        const payload = Uint8Array.from(pending.subarray(at + 4, at + 4 + length), (b, i) => b ^ key[i % 4]!);
        pending = pending.subarray(at + 4 + length);
        if (opcode === 8) {
          socket.end(Buffer.from([0x88, 0]));
          return;
        }
        if (opcode === 2) onFrame(payload, send, socket);
      }
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    resolve({ server, url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, sockets });
  }));
}

const until = async (ok: () => boolean, what: string, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
};

describe.skipIf(typeof (globalThis as { WebSocket?: unknown }).WebSocket !== 'function')('over a real WebSocket (Node 22)', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it('joins, pings, sends, hears a snapshot, survives a dropped connection and leaves', async () => {
    const heard: C2SMessage[] = [];
    let joins = 0;
    const SERVER_AHEAD = 250_000;
    const { server, url, sockets } = await serve((frame, send) => {
      const msg = decodeC2S(frame);
      if (!msg) throw new Error('the server could not read a client frame');
      heard.push(msg);
      if (msg.op === C2S_HELLO) send(encodeS2C(welcome({ slot: 7 + joins++, token: `tok-${joins}`, serverTime: performance.now() + SERVER_AHEAD })));
      if (msg.op === C2S_PING) send(encodeS2C({ op: S2C_PONG, seq: msg.seq, clientTime: msg.clientTime, serverTime: performance.now() + SERVER_AHEAD }));
      if (msg.op === C2S_CHAT) {
        send(encodeS2C({
          op: S2C_SNAPSHOT, tick: 77, timeMs: 1234, ackSeq: 1, vehicles: [],
          players: Array.from({ length: 32 }, (_, slot) => ({
            slot, team: 1 as const, pos: [slot, 1.7, -slot] as [number, number, number], vel: [0, 0, 0] as [number, number, number], yaw: 1, pitch: 0,
            hp: 150, armor: 0, flags: 1, weaponId: 'flail' as const, vehicleSlot: -1, vehicleSeat: 0,
          })),
        }));
      }
    });
    const r = new WsRoom({ url, hello: { name: 'KESTREL', build: 'dev' }, pingIntervalMs: 40, reconnect: { baseMs: 30, jitter: 0 } });
    const snaps: S2CSnapshot[] = [];
    r.on(S2C_SNAPSHOT, s => snaps.push(s));
    try {
      r.connect();
      await until(() => r.ready, 'WELCOME');
      expect(r.slot).toBe(7);
      expect(heard[0]).toMatchObject({ op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: 'KESTREL', token: '' });

      await until(() => r.lastRttMs > 0 && heard.filter(m => m.op === C2S_PING).length >= 3, 'three pings');
      expect(r.rttMs).toBeGreaterThan(0);
      expect(r.rttMs).toBeLessThan(1000);
      // Both ends read the same clock in this test, so the measured difference is what the server added.
      expect(Math.abs(r.clockOffsetMs - SERVER_AHEAD)).toBeLessThan(50);

      expect(r.send({ op: C2S_CHAT, channel: 'all', text: 'snapshot please' })).toBe(true);
      await until(() => snaps.length === 1, 'a snapshot');
      expect(snaps[0]!.players).toHaveLength(32);
      expect(snaps[0]!.players[31]).toMatchObject({ slot: 31, weaponId: 'flail', pos: [31, 1.7, -31] });
      expect(r.stats.bytesIn).toBeGreaterThan(911);
      expect(r.stats.badFrames).toBe(0);

      // The server pulls the plug: the client comes back by itself and asks for its slot with the token.
      sockets[0]!.destroy();
      await until(() => r.state !== 'ready', 'the drop to be noticed');
      await until(() => r.ready, 'the reconnect');
      expect(r.slot).toBe(8);
      expect(heard.filter(m => m.op === C2S_HELLO)[1]).toMatchObject({ token: 'tok-1' });

      r.close();
      expect(r.state).toBe('closed');
      const hellos = heard.filter(m => m.op === C2S_HELLO).length;
      await new Promise(done => setTimeout(done, 150));
      expect(heard.filter(m => m.op === C2S_HELLO)).toHaveLength(hellos);
    } finally {
      r.close();
      for (const s of sockets) s.destroy();
      await new Promise(done => server.close(done));
    }
  }, 20_000);
});

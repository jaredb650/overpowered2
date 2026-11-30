/**
 * Thirty-two players on Iron Front (docs/proposals/pvp.md, phase 5: "32-player stress test").
 *
 * A real server on a port the system picks, and 32 real `WsRoom` clients on Node's own WebSocket, each sending its
 * movement 30 times a second and pulling the trigger a few times a second, as a person's game would. What is measured:
 *
 *   tick time    the mean under 10 ms and the 95th percentile under 15 ms, with all 32 in and firing
 *   bandwidth    what the server sends each client, under 25 KB a second at 20 snapshots a second: once with the two teams
 *                at their own ends of the map, and once with all 32 inside one another's near tier, the worst there is
 *   soundness    no frame either side could not read, no client dropped, nothing thrown
 *
 * A second test runs the same number of bots through a fight with no sockets at all, for what the AI costs a tick.
 *
 * The numbers are printed, so a run of this file says what they were.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { C2S_FIRE, C2S_INPUT, S2C_SNAPSHOT, snapshotBytes, type S2CSnapshot } from '../../src/net/pvpWire';
import { WsRoom } from '../../src/net/wsRoom';
import { PVP_PLAYER_FLAG } from '../../src/pvp/types';
import { makeConfig } from '../config';
import { startServer, type RunningServer } from '../index';
import { aimDir } from '../sim/lagcomp';
import { SNAPSHOT_VEHICLE_CAP } from '../sim/vehicles';
import { NEAR_TIER_M, PvpServerWorld, SNAPSHOT_BUDGET_BYTES } from '../sim/world';

const CLIENTS = 32;
/** Bytes a second: 25 KB/s. */
const BANDWIDTH_LIMIT = 25_000;
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

async function until(what: string, ok: () => boolean, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** One simulated player: a real client room, and a timer that plays for it. */
class Sim {
  readonly room: WsRoom;
  snapshots = 0;
  /** The largest snapshot seen, in players and in vehicles. */
  mostPlayers = 0;
  mostVehicles = 0;
  /** The heaviest snapshot seen, in bytes. */
  heaviest = 0;
  inputs = 0;
  shots = 0;
  private last: S2CSnapshot | null = null;
  private seq = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(url: string, readonly index: number) {
    this.room = new WsRoom({ url, hello: { name: `STRESS-${index}`, build: 'stress' }, reconnect: false });
    this.room.on(S2C_SNAPSHOT, s => {
      this.snapshots++;
      this.last = s;
      if (s.players.length > this.mostPlayers) this.mostPlayers = s.players.length;
      if (s.vehicles.length > this.mostVehicles) this.mostVehicles = s.vehicles.length;
      this.heaviest = Math.max(this.heaviest, snapshotBytes(s.players.length, s.vehicles.length));
    });
    this.room.connect();
  }

  /** Thirty inputs a second from where the server last said this player is, and a shot every third of a second. */
  play(): void {
    this.timer = setInterval(() => {
      const snap = this.last;
      if (!snap || !this.room.ready) return;
      const me = snap.players.find(p => p.slot === this.room.slot);
      if (!me) return;
      this.seq++;
      // A slow circle on the spot: every step is one the server can accept.
      const turn = (this.seq / 30) * Math.PI * 2 + this.index;
      const pos: [number, number, number] = [me.pos[0] + Math.cos(turn) * 0.05, me.pos[1], me.pos[2] + Math.sin(turn) * 0.05];
      const yaw = (turn * 0.3) % (Math.PI * 2);
      this.room.send({
        op: C2S_INPUT, seq: this.seq, tick: snap.tick, buttons: 0, moveX: Math.cos(turn), moveZ: Math.sin(turn), pos,
        vel: [Math.cos(turn) * 1.5, 0, Math.sin(turn) * 1.5], yaw: yaw < 0 ? yaw + Math.PI * 2 : yaw, pitch: 0, flags: 0, weaponId: 'smg',
      });
      this.inputs++;
      if (this.seq % 10 === this.index % 10 && (me.flags & PVP_PLAYER_FLAG.alive) !== 0) {
        const dir = aimDir(yaw, 0);
        this.room.send({ op: C2S_FIRE, seq: this.seq, tick: snap.tick, weaponId: 'smg', origin: [pos[0], pos[1] + 1.62, pos[2]], dir, pelletSeed: this.seq, alt: false, charge: 0 });
        this.shots++;
      }
    }, 1000 / 30);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.room.close();
  }
}

describe('32 players on Iron Front', () => {
  let server: RunningServer | null = null;
  const sims: Sim[] = [];
  const logs: string[] = [];

  afterAll(async () => {
    for (const s of sims) s.stop();
    await server?.close();
  });

  it('holds its tick time and its bandwidth with 32 clients moving and firing', async () => {
    server = await startServer(makeConfig({ port: 0, host: '127.0.0.1', mapId: 'frontline', modeId: 'conquest', maxPlayers: CLIENTS, modeOptions: { warmupSec: 0 } }), { log: l => logs.push(l) });
    const world = server.world;
    expect(world.layout.maxPlayers).toBe(32);
    expect(world.vehicles.vehicles.length).toBeGreaterThan(SNAPSHOT_VEHICLE_CAP);

    for (let i = 0; i < CLIENTS; i++) sims.push(new Sim(server.localUrl, i));
    await until('all 32 to be welcomed', () => sims.every(s => s.room.ready));
    expect(new Set(sims.map(s => s.room.slot)).size).toBe(CLIENTS);
    expect(world.humanCount).toBe(CLIENTS);
    expect(world.roster().filter(p => p.team === 1)).toHaveLength(16);
    expect(world.roster().filter(p => p.team === 2)).toHaveLength(16);
    await until('all 32 to spawn', () => world.roster().every(p => p.alive));
    for (const s of sims) s.play();
    await until('everyone to be playing', () => sims.every(s => s.inputs > 5));

    const sentBy = (): Map<number, number> => new Map([...server!.ws.clients].map(([id, c]) => [id, c.bytesSent]));
    /** Runs for `ms`, and gives what each client was sent a second and how the ticks went. */
    const measure = async (ms: number) => {
      world.resetTickStats();
      const before = sentBy(), tick0 = world.tick, snaps0 = sims.map(s => s.snapshots), started = performance.now();
      await sleep(ms);
      const seconds = (performance.now() - started) / 1000;
      const after = sentBy();
      const rates = [...after].map(([id, bytes]) => (bytes - (before.get(id) ?? 0)) / seconds);
      return {
        seconds, ticks: world.tick - tick0, stats: world.tickStats(), worst: Math.max(...rates), mean: rates.reduce((a, b) => a + b, 0) / rates.length,
        snapshotsPerSec: sims.map((s, i) => (s.snapshots - snaps0[i]!) / seconds),
      };
    };

    // 1. As the match starts: each team at its own end, 290 m apart. The far tier is doing its work.
    const spread = await measure(3200);

    // 2. The worst there is: all 32 in one courtyard, every one in every other's near tier.
    world.roster().forEach((p, i) => {
      p.pos[0] = -14 + (i % 8) * 4; p.pos[1] = 0; p.pos[2] = -126 + Math.floor(i / 8) * 4;
      p.vel.fill(0);
    });
    await sleep(250);
    const bunched = await measure(3200);

    console.log([
      '',
      `32 clients on frontline (conquest), ${world.config.tickRate} ticks a second, ${world.config.snapshotRate} snapshots a second`,
      `  spread out:  ${spread.ticks} ticks in ${spread.seconds.toFixed(2)} s, tick mean ${spread.stats.meanMs.toFixed(3)} ms, p95 ${spread.stats.p95Ms.toFixed(3)} ms, max ${spread.stats.maxMs.toFixed(2)} ms`,
      `               per client ${(spread.mean / 1000).toFixed(2)} KB/s mean, ${(spread.worst / 1000).toFixed(2)} KB/s worst`,
      `  all bunched: ${bunched.ticks} ticks in ${bunched.seconds.toFixed(2)} s, tick mean ${bunched.stats.meanMs.toFixed(3)} ms, p95 ${bunched.stats.p95Ms.toFixed(3)} ms, max ${bunched.stats.maxMs.toFixed(2)} ms`,
      `               per client ${(bunched.mean / 1000).toFixed(2)} KB/s mean, ${(bunched.worst / 1000).toFixed(2)} KB/s worst`,
      `  most in a snapshot: ${Math.max(...sims.map(s => s.mostPlayers))} players, ${Math.max(...sims.map(s => s.mostVehicles))} vehicles; heaviest snapshot ${Math.max(...sims.map(s => s.heaviest))} bytes; inputs ${sims.reduce((n, s) => n + s.inputs, 0)}, shots ${sims.reduce((n, s) => n + s.shots, 0)} (server took ${world.counters.shots})`,
      '',
    ].join('\n'));

    for (const run of [spread, bunched]) {
      // Sixty ticks and more, at the rate asked for.
      expect(run.ticks).toBeGreaterThanOrEqual(60);
      expect(run.ticks / run.seconds).toBeGreaterThan(24);
      expect(run.stats.meanMs).toBeLessThan(10);
      expect(run.stats.p95Ms).toBeLessThan(15);
      expect(run.worst).toBeLessThan(BANDWIDTH_LIMIT);
      // Twenty snapshots a second reached every client.
      for (const rate of run.snapshotsPerSec) {
        expect(rate).toBeGreaterThan(16);
        expect(rate).toBeLessThan(24);
      }
    }
    // Bunched is the dearer case, and still inside the budget a frame is held to.
    expect(bunched.mean).toBeGreaterThan(spread.mean);
    expect(Math.max(...sims.map(s => s.mostPlayers))).toBe(CLIENTS);
    // No snapshot any client was sent weighed more than the frame is held to.
    expect(Math.max(...sims.map(s => s.heaviest))).toBeLessThanOrEqual(SNAPSHOT_BUDGET_BYTES);
    expect(Math.max(...sims.map(s => s.mostVehicles))).toBeLessThanOrEqual(SNAPSHOT_VEHICLE_CAP);

    // Nothing was lost, nothing was unreadable, nothing was thrown.
    expect(sims.every(s => s.room.ready)).toBe(true);
    expect(sims.reduce((n, s) => n + s.room.stats.badFrames, 0)).toBe(0);
    expect(world.counters.badFrames).toBe(0);
    expect(world.counters.exceptions).toBe(0);
    expect(logs.filter(l => /^\[(tick|message|ws)/.test(l))).toEqual([]);
    expect(server.ws.clientCount).toBe(CLIENTS);
    expect(world.humanCount).toBe(CLIENTS);
    // The clients' shots were taken, and their moves were not refused wholesale.
    expect(world.counters.shots).toBeGreaterThan(CLIENTS * 5);
    const inputs = sims.reduce((n, s) => n + s.inputs, 0);
    expect(inputs).toBeGreaterThan(CLIENTS * 30 * 5);
    expect(world.counters.rejectedMoves).toBeLessThan(inputs * 0.1);
    // Every client is acknowledged up to an input it sent in the last moments.
    for (const p of world.roster()) expect(p.lastSeq).toBeGreaterThan(100);
  }, 90_000);
});

describe('32 bots with no sockets', () => {
  it('fights for a simulated minute inside the tick budget', async () => {
    const world = await PvpServerWorld.create(makeConfig({ mapId: 'frontline', modeId: 'conquest', maxPlayers: CLIENTS, bots: CLIENTS, modeOptions: { warmupSec: 0 } }));
    try {
      for (let i = 0; i < 45; i++) world.step();
      expect(world.botCount).toBe(CLIENTS);
      world.resetTickStats();
      const started = performance.now();
      const ticks = 60 * world.config.tickRate;
      for (let i = 0; i < ticks; i++) world.step();
      const wall = performance.now() - started;
      const stats = world.tickStats();
      console.log([
        '',
        `32 bots on frontline (conquest), no sockets: ${ticks} ticks (60 s of play) in ${(wall / 1000).toFixed(2)} s`,
        `  tick mean ${stats.meanMs.toFixed(3)} ms, p95 ${stats.p95Ms.toFixed(3)} ms, max ${stats.maxMs.toFixed(2)} ms; ${world.counters.shots} shots, ${world.counters.hits} hits, ${world.counters.kills} kills`,
        '',
      ].join('\n'));
      expect(stats.meanMs).toBeLessThan(10);
      expect(stats.p95Ms).toBeLessThan(15);
      expect(world.counters.exceptions).toBe(0);
      // They went somewhere: a minute in, the teams are no longer standing in their spawn yards.
      const moved = world.roster().filter(p => world.layout.spawnsA.concat(world.layout.spawnsB).every(s => Math.hypot(s.pos[0] - p.pos[0]!, s.pos[2] - p.pos[2]!) > 3));
      expect(moved.length).toBeGreaterThan(CLIENTS / 2);
      // And a snapshot of all of them still fits the frame it is held to.
      expect(snapshotBytes(CLIENTS, 3)).toBeLessThanOrEqual(SNAPSHOT_BUDGET_BYTES);
      expect(NEAR_TIER_M).toBe(90);
    } finally {
      await world.close();
    }
  }, 90_000);
});

/**
 * The ARBITRATION dedicated server, two ways.
 *
 *   End to end   A real server on a port the system picks, two real `WsRoom` clients on Node's own WebSocket: WELCOME, a
 *                loadout that is made legal, movement that is checked, power weapons picked up, a kill that only lands
 *                because the server rewinds its target, what the dead drop, a streak earned and called, a clean stop.
 *   By parts     Each simulation module on its own, with no sockets and no clock but the test's: the config, the map
 *                loader, lag compensation, projectiles, pickups, streaks and brain chips, vehicles, bots, and the world
 *                driven by `step()`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  C2S_FIRE, C2S_GADGET, C2S_HELLO, C2S_INPUT, C2S_LOADOUT_SET, C2S_MELEE, C2S_STREAK_REQ, C2S_VEHICLE_REQ, C2S_VOTE, PVP_BUTTON, PVP_HIT_FLAG,
  PVP_PROTOCOL_VERSION, S2C_CHAT, S2C_DAMAGE_TAKEN, S2C_DEATH_CAM, S2C_ERROR, S2C_HIT_CONFIRM, S2C_KILL_FEED, S2C_MATCH_STATE,
  S2C_PICKUP_STATE, S2C_SCOREBOARD, S2C_SNAPSHOT, S2C_STREAK_EVENT, S2C_VOTE_STATE, S2C_WELCOME, decodeS2C, encodeC2S, snapshotBytes,
  type C2SMessage, type S2CMessage, type S2COp,
} from '../../src/net/pvpWire';
import { WsRoom } from '../../src/net/wsRoom';
import { PVP_BRAIN_CHIPS, PVP_PICKUP_TIERS, PVP_PLAYER_MAX_HP, PVP_STREAKS, PVP_WEAPON_STATS } from '../../src/pvp/balance';
import { MOVE } from '../../src/player/tuning';
import { PVP_INTERP_DELAY_MS, intersectPlayerHitbox, stanceOf, type PvpBodyHit } from '../../src/pvp/hitboxes';
import { PVP_PRESETS, defaultPvpLoadout } from '../../src/pvp/loadout';
import { PVP_MAP_IDS, PVP_MAP_LAYOUTS } from '../../src/pvp/mapLayouts';
import { PVP_KILL_FLAG, PVP_NO_SLOT, PVP_PLAYER_FLAG, type PvpMapLayout, type PvpPickupState, type PvpTeam } from '../../src/pvp/types';
import { defaultLoadout as defaultFrame } from '../../src/frame/loadout';
import { createAdminHandler, runAdminCommand, sameSecret } from '../admin';
import { DEFAULT_CONFIG, makeConfig, parseArgv, parseMutators, parseServerConfig, normalizeMapId, normalizeModeId } from '../config';
import { heartbeatBody, startServer, type RunningServer } from '../index';
import { LOADABLE_MAP_IDS, loadPvpMap, pvpMapBounds, type LoadedPvpMap } from '../mapLoader';
import { BotNav, botsWanted, walkable } from '../sim/bots';
import {
  LAGCOMP_HISTORY_MS, LAGCOMP_SLOTS, LagCompensator, MAX_REWIND_MS, aimDir, eyeHeight, penetrationOf, rayVsBody, yawPitchOf,
  type LagPlayer,
} from '../sim/lagcomp';
import {
  DROPPED_WEAPON_SEC, ORBITAL_TELEGRAPH_SEC, PickupSystem, TIER2_FIRST_SEC, type PickupActor, type PickupHost,
} from '../sim/pickups';
import { ProjectileSystem, projectileSpec, type ProjectileDamage, type ProjectileHost, type ProjectileTarget } from '../sim/projectiles';
import {
  JAMMER_COUNTER_RECON_RADIUS_M, StreakSystem, type StreakActor, type StreakDamage, type StreakEvent, type StreakHost,
} from '../sim/streaks';
import { SNAPSHOT_VEHICLE_CAP, VehicleSystem, type VehicleActor, type VehicleEvent, type VehicleHost } from '../sim/vehicles';
import { PvpServerWorld, SNAPSHOT_BUDGET_BYTES, SPAWN_SHIELD_SEC, type ClientLink, type ServerPlayer } from '../sim/world';

const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

async function until(what: string, ok: () => boolean, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(5);
  }
}

/** A seeded 0..1, so a test that draws numbers draws the same ones every run. */
function seeded(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// =================================================================================================
// End to end: a real server, real sockets, real clients
// =================================================================================================

/** A `WsRoom` and everything it has been sent, by kind. */
class Client {
  readonly room: WsRoom;
  readonly got: S2CMessage[] = [];
  constructor(url: string, name: string) {
    this.room = new WsRoom({ url, hello: { name, build: 'test' }, reconnect: false, pingIntervalMs: 250 });
    this.room.onMessage(m => { this.got.push(m); });
    this.room.connect();
  }
  of<K extends S2COp>(op: K): Extract<S2CMessage, { op: K }>[] {
    return this.got.filter((m): m is Extract<S2CMessage, { op: K }> => m.op === op);
  }
  last<K extends S2COp>(op: K): Extract<S2CMessage, { op: K }> | undefined {
    return this.of(op).at(-1);
  }
  send(msg: C2SMessage): void {
    expect(this.room.send(msg)).toBe(true);
  }
  /** The newest snapshot's tick: what a client stamps on a shot. */
  get tick(): number { return this.last(S2C_SNAPSHOT)?.tick ?? 0; }
  pickups(): Map<string, PvpPickupState> {
    const now = new Map<string, PvpPickupState>();
    for (const m of this.of(S2C_PICKUP_STATE)) for (const p of m.pickups) now.set(`${p.kind}:${p.id}`, p);
    return now;
  }
}

describe('a dedicated server with two clients', () => {
  let server: RunningServer;
  let a: Client, b: Client;
  let pa: ServerPlayer, pb: ServerPlayer;
  const logs: string[] = [];
  // Two spots on the same floor of Docket 2 with a clear line between them, 18 m apart.
  const HERE: [number, number, number] = [-16, 0, -36], THERE: [number, number, number] = [-18, 0, -18];
  const layout = PVP_MAP_LAYOUTS.sandglass!;

  /** Puts a player somewhere, as an admin's hand would: the test's way round a walk across the map. */
  const place = (p: ServerPlayer, at: readonly number[]): void => { p.pos[0] = at[0]!; p.pos[1] = at[1]!; p.pos[2] = at[2]!; p.vel.fill(0); };

  beforeAll(async () => {
    server = await startServer(makeConfig({ port: 0, host: '127.0.0.1', name: 'Test Bench', mapId: 'sandglass', modeId: 'tdm', maxPlayers: 4, modeOptions: { warmupSec: 0 }, build: 'testbuild' }), { log: l => logs.push(l) });
  });

  afterAll(async () => {
    a?.room.close();
    b?.room.close();
    await server?.close();
  });

  it('answers /info and /health over HTTP on the same port', async () => {
    const info = await (await fetch(`http://127.0.0.1:${server.port}/info`)).json() as Record<string, unknown>;
    expect(info).toMatchObject({ name: 'Test Bench', mapId: 'sandglass', mode: 'tdm', players: 0, maxPlayers: 4, bots: 0, tickRate: 30, passworded: false, vehiclesEnabled: false, build: 'testbuild', protocol: PVP_PROTOCOL_VERSION });
    const health = await (await fetch(`http://127.0.0.1:${server.port}/health`)).json() as Record<string, unknown>;
    expect(health.ok).toBe(true);
    // No token was set: the admin door is shut, to everyone.
    const admin = await fetch(`http://127.0.0.1:${server.port}/admin`, { method: 'POST', body: 'status', headers: { Authorization: 'Bearer anything' } });
    expect(admin.status).toBe(403);
  });

  it('welcomes each client with a slot, a team, a token and what the server is running', async () => {
    a = new Client(server.localUrl, 'KESTREL');
    await until('A to be welcomed', () => a.room.ready);
    b = new Client(server.localUrl, 'MAGPIE');
    await until('B to be welcomed', () => b.room.ready);
    const wa = a.last(S2C_WELCOME)!, wb = b.last(S2C_WELCOME)!;
    expect(wa.protocol).toBe(PVP_PROTOCOL_VERSION);
    expect([wa.slot, wb.slot]).toEqual([0, 1]);
    // The second player is put on the other side.
    expect([wa.team, wb.team]).toEqual([1, 2]);
    expect(wa.token).toMatch(/^[0-9a-f]{24}$/);
    expect(wa.token).not.toBe(wb.token);
    expect(wa.info).toMatchObject({ name: 'Test Bench', mapId: 'sandglass', mode: 'tdm', maxPlayers: 4, tickRate: 30, vehiclesEnabled: false });
    expect(wb.info.players).toBe(2);
    pa = server.world.players[wa.slot]!;
    pb = server.world.players[wb.slot]!;
    expect([pa.name, pb.name]).toEqual(['KESTREL', 'MAGPIE']);
    // Each is told the match, every pad, and who is on.
    await until('the first state', () => !!a.last(S2C_MATCH_STATE) && a.pickups().size > 0 && !!a.last(S2C_SCOREBOARD));
    expect(a.last(S2C_MATCH_STATE)).toMatchObject({ mode: 'tdm', mapId: 'sandglass', scoreLimit: 75 });
    expect(a.pickups().size).toBe(layout.weaponPickups.length + layout.capsules.length);
    await until('both on the scoreboard', () => a.last(S2C_SCOREBOARD)!.rows.length === 2);
    expect(a.last(S2C_SCOREBOARD)!.rows.map(r => r.name)).toEqual(['KESTREL', 'MAGPIE']);
  });

  it('makes a loadout legal: the Flail is a rifle, every mod that fits stays, the Focus brain chip is refused', async () => {
    const mods = ['flailHolo', 'flailBox', 'flailHeavy', 'flailBolt', 'flailStock', 'flailApi', 'flailLam'];
    a.send({
      op: C2S_LOADOUT_SET, preset: 4,
      loadout: { ...defaultPvpLoadout(), name: 'Belt', rifle: 'flail', rifleMods: mods, brainChip: 'focus', implants: ['bloodthirst', 'hellfire', 'jumpJet'], streaks: ['procurement_pod', 'airstrike', 'orbital_lance'] },
    });
    await until('the loadout to be taken', () => (pa.nextLoadout ?? pa.loadout).rifle === 'flail');
    const worn = pa.nextLoadout ?? pa.loadout;
    expect(worn.rifle).toBe('flail');
    // Seven mods, none of them sharing a slot: all seven are kept. There is no cap.
    expect(worn.rifleMods).toEqual(mods);
    expect(worn.rifleMods.length).toBeGreaterThanOrEqual(5);
    // Focus is slow motion. PVP has none: Sonar is fitted in its place, and the player is told.
    expect(worn.brainChip).toBe('sonar');
    // Two implants, one a class: the second gun implant is dropped.
    expect(worn.implants).toEqual(['bloodthirst', 'jumpJet']);
    await until('the reasons', () => a.of(S2C_CHAT).some(c => /Focus/.test(c.text)));
    expect(a.of(S2C_CHAT).some(c => c.from === PVP_NO_SLOT && /slows time/.test(c.text))).toBe(true);
    // Rubbish is made into the default, not refused and not obeyed.
    b.send({ op: C2S_LOADOUT_SET, preset: 0, loadout: { rifle: 'rocket', shotgun: 42, pistol: 'lance', brainChip: 'timeWarp', rifleMods: 'all of them' } });
    await until('the bad loadout to be answered', () => b.of(S2C_CHAT).some(c => /Loadout:/.test(c.text)));
    const safe = pb.nextLoadout ?? pb.loadout;
    expect([safe.rifle, safe.shotgun, safe.pistol, safe.brainChip]).toEqual(['smg', 'shotgun', 'rivet', 'sonar']);
  });

  it('spawns both players shielded, and takes a move that is possible and not one that is not', async () => {
    await until('both to spawn', () => pa.alive && pb.alive);
    await until('a snapshot with both alive', () => {
      const s = a.last(S2C_SNAPSHOT);
      return !!s && s.players.length === 2 && s.players.every(p => (p.flags & PVP_PLAYER_FLAG.alive) !== 0);
    });
    const snap = a.last(S2C_SNAPSHOT)!;
    expect(snap.players.map(p => p.team)).toEqual([1, 2]);
    expect(snap.players.every(p => p.hp === PVP_PLAYER_MAX_HP)).toBe(true);
    expect(snap.vehicles).toEqual([]);
    // Each stands on one of their own team's spawns.
    const onSpawn = (p: ServerPlayer, spawns: PvpMapLayout['spawnsA']): boolean => spawns.some(s => Math.hypot(s.pos[0] - p.pos[0]!, s.pos[2] - p.pos[2]!) < 0.01);
    expect(onSpawn(pa, layout.spawnsA)).toBe(true);
    expect(onSpawn(pb, layout.spawnsB)).toBe(true);
    expect(pa.spawnShieldUntilMs).toBeGreaterThan(0);

    // A step of half a metre.
    const from = [...pa.pos];
    const step: [number, number, number] = [from[0]! + 0.5, from[1]!, from[2]!];
    a.send({ op: C2S_INPUT, seq: 1, tick: a.tick, buttons: 0, moveX: 0, moveZ: 1, pos: step, vel: [6, 0, 0], yaw: 1, pitch: 0.1, flags: PVP_PLAYER_FLAG.crouch, weaponId: 'smg' });
    await until('the step to be taken', () => Math.abs(pa.pos[0]! - step[0]) < 1e-3);
    expect(pa.yaw).toBeCloseTo(1, 3);
    await until('the acknowledgement', () => a.last(S2C_SNAPSHOT)!.ackSeq === 1);
    // Half a kilometre in one message: refused. The server keeps its own position, and the next snapshot says so.
    a.send({ op: C2S_INPUT, seq: 2, tick: a.tick, buttons: 0, moveX: 0, moveZ: 0, pos: [step[0] + 500, 0, step[2]], vel: [0, 0, 0], yaw: 0, pitch: 0, flags: 0, weaponId: 'smg' });
    await until('the bad move to be seen', () => pa.rejected === 1);
    expect(pa.pos[0]).toBeCloseTo(step[0], 3);
    // Through a wall: also refused. (Straight north out of the spawn court is its back wall.)
    a.send({ op: C2S_INPUT, seq: 3, tick: a.tick, buttons: 0, moveX: 0, moveZ: 0, pos: [step[0], 0, step[2] - 12], vel: [0, 0, 0], yaw: 0, pitch: 0, flags: 0, weaponId: 'smg' });
    await until('the move through the wall to be seen', () => pa.rejected === 2);
    expect(pa.pos[2]).toBeCloseTo(step[2], 3);
    await until('the snapshot to show where the server has them', () => Math.abs(a.last(S2C_SNAPSHOT)!.players[0]!.pos[0] - step[0]) < 0.02);
    expect(server.world.counters.rejectedMoves).toBe(2);
  });

  it('hands over a Tier 1, a Tier 2 and a Tier 3 weapon, and no more than two a player', async () => {
    const pads = layout.weaponPickups;
    const awl = pads.findIndex(p => p.weapon === 'awl'), rocket = pads.findIndex(p => p.weapon === 'rocket'), sabot = pads.findIndex(p => p.tier === 3);
    expect([pads[awl]!.tier, pads[rocket]!.tier, pads[sabot]!.tier]).toEqual([1, 2, 3]);
    const state = (c: Client, index: number): PvpPickupState => c.pickups().get(`${pads[index]!.tier === 3 ? 'orbital' : 'weapon'}:${index}`)!;
    // Tier 1 is on its pad from the start; Tier 2 comes later, and the Tier 3 pod is still two minutes out.
    expect(state(a, awl).state).toBe('ready');
    expect(state(a, rocket).state).toBe('respawning');
    expect(state(a, sabot)).toMatchObject({ kind: 'orbital', state: 'respawning', weapon: 'sabot' });
    expect(state(a, sabot).timerMs).toBeGreaterThan(100_000);

    // A walks on to the Awl.
    place(pa, pads[awl]!.pos);
    await until('A to hold the Awl', () => pa.carried.some(c => c.weapon === 'awl'));
    expect(pa.carried).toEqual([{ weapon: 'awl', mag: PVP_WEAPON_STATS.awl.magSize, reserve: PVP_WEAPON_STATS.awl.pvpPickupAmmo - PVP_WEAPON_STATS.awl.magSize }]);
    await until('the pad to be shown empty', () => state(b, awl).state === 'respawning');
    expect(state(b, awl).timerMs).toBeGreaterThan((PVP_PICKUP_TIERS[1].respawnSec - 2) * 1000);
    expect(state(b, awl).timerMs).toBeLessThanOrEqual(PVP_PICKUP_TIERS[1].respawnSec * 1000);

    // B takes the rocket launcher and the pod's Sabot (brought forward: nobody waits two minutes in a test).
    server.world.pickups.forceReady('weapon', rocket);
    server.world.pickups.forceReady('weapon', sabot);
    place(pb, pads[rocket]!.pos);
    await until('B to hold the rocket launcher', () => pb.carried.some(c => c.weapon === 'rocket'));
    place(pb, pads[sabot]!.pos);
    await until('B to hold the Sabot', () => pb.carried.some(c => c.weapon === 'sabot'));
    expect(pb.carried.map(c => c.weapon)).toEqual(['rocket', 'sabot']);
    await until('the pod to be shown taken', () => state(a, sabot).state === 'respawning');
    expect(state(a, sabot).timerMs).toBeGreaterThan(115_000);
    // Both hands full: a third is left where it is.
    server.world.pickups.forceReady('weapon', awl);
    place(pb, pads[awl]!.pos);
    await sleep(150);
    expect(pb.carried.map(c => c.weapon)).toEqual(['rocket', 'sabot']);
    expect(server.world.pickups.pads[awl]!.state).toBe('ready');
  });

  it('kills with a shot the server has to rewind for, and tells everyone what happened', async () => {
    place(pa, HERE);
    place(pb, THERE);
    // The spawn shield has to be down, and half a second of standing there has to be on record.
    await until('the shields to drop', () => server.world.timeMs > Math.max(pa.spawnShieldUntilMs, pb.spawnShieldUntilMs) + 400, 6000);
    expect(pb.hp).toBe(PVP_PLAYER_MAX_HP);
    const sawAt = a.tick;
    // B steps 2.6 m to the side. On the server, now, B is no longer where A is aiming.
    const moved: [number, number, number] = [THERE[0] - 2.6, THERE[1], THERE[2]];
    b.send({ op: C2S_INPUT, seq: 10, tick: b.tick, buttons: 0, moveX: -1, moveZ: 0, pos: moved, vel: [-8, 0, 0], yaw: 0, pitch: 0, flags: 0, weaponId: 'rocket' });
    await until('B to have moved', () => Math.abs(pb.pos[0]! - moved[0]) < 1e-3, 1000);
    const feedBefore = a.of(S2C_KILL_FEED).length;
    // A fires at the head B had when A last saw them, stamped with that tick.
    const eye: [number, number, number] = [HERE[0], HERE[1] + 1.62, HERE[2]];
    const head = [THERE[0], THERE[1] + 1.6, THERE[2]];
    const d = [head[0]! - eye[0], head[1]! - eye[1], head[2]! - eye[2]];
    const len = Math.hypot(d[0]!, d[1]!, d[2]!);
    const dir: [number, number, number] = [d[0]! / len, d[1]! / len, d[2]! / len];
    // The ray misses B as B stands now: it passes more than two metres from them.
    expect(rayVsBody(eye[0], eye[1], eye[2], dir[0], dir[1], dir[2], pb.pos[0]!, pb.pos[1]!, pb.pos[2]!, false, { zone: 'torso', dist: 0 })).toBe(false);
    a.send({ op: C2S_FIRE, seq: 77, tick: sawAt, weaponId: 'awl', origin: eye, dir, pelletSeed: 1, alt: false, charge: 0 });

    await until('the hit to be confirmed', () => a.of(S2C_HIT_CONFIRM).length > 0, 2000);
    const hit = a.last(S2C_HIT_CONFIRM)!;
    expect(hit).toMatchObject({ seq: 77, victim: pb.slot, source: 'awl', zone: 'head' });
    expect(hit.flags & PVP_HIT_FLAG.kill).toBeTruthy();
    expect(hit.flags & PVP_HIT_FLAG.headshot).toBeTruthy();
    expect(hit.damage).toBe(PVP_PLAYER_MAX_HP);
    expect(pb.alive).toBe(false);
    // Firing dropped A's own shield at once.
    expect(pa.spawnShieldUntilMs).toBe(0);

    await until('the kill feed', () => a.of(S2C_KILL_FEED).length > feedBefore && b.of(S2C_KILL_FEED).length > 0);
    const kill = b.last(S2C_KILL_FEED)!.kill;
    expect(kill).toMatchObject({ killer: pa.slot, victim: pb.slot, assist: PVP_NO_SLOT, source: 'awl', zone: 'head' });
    expect(kill.flags & PVP_KILL_FLAG.headshot).toBeTruthy();
    expect(kill.flags & PVP_KILL_FLAG.firstBlood).toBeTruthy();
    expect(kill.pos[0]).toBeCloseTo(moved[0], 1);

    await until('the damage and the death cam', () => b.of(S2C_DAMAGE_TAKEN).length > 0 && b.of(S2C_DEATH_CAM).length > 0);
    expect(b.last(S2C_DAMAGE_TAKEN)).toMatchObject({ attacker: pa.slot, source: 'awl', zone: 'head', hp: 0 });
    const cam = b.last(S2C_DEATH_CAM)!.info;
    expect(cam).toMatchObject({ killer: pa.slot, source: 'awl', killerHp: PVP_PLAYER_MAX_HP, brainChip: pa.loadout.brainChip });
    expect(cam.respawnMs).toBeGreaterThanOrEqual(3000);
    expect(cam.damage[0]).toMatchObject({ source: 'awl', hits: 1 });
    expect(cam.implants).toEqual(pa.loadout.implants);
    expect(cam.killerPos[0]).toBeCloseTo(HERE[0], 1);

    // One kill to Team A, on the scoreboard and in the match.
    await until('the score', () => a.last(S2C_MATCH_STATE)!.scoreA === 1 && a.last(S2C_SCOREBOARD)!.rows[0]!.kills === 1);
    expect(a.last(S2C_SCOREBOARD)!.rows.map(r => [r.kills, r.deaths, r.alive])).toEqual([[1, 0, true], [0, 1, false]]);
    expect(server.world.mode.scoreA).toBe(1);
  });

  it('leaves what the dead were carrying where they fell, with the rounds it had, for 25 seconds', async () => {
    await until('the dropped weapons', () => [...a.pickups().values()].filter(p => p.kind === 'dropped').length === 2);
    const dropped = [...a.pickups().values()].filter(p => p.kind === 'dropped');
    expect(dropped.map(p => p.weapon).sort()).toEqual(['rocket', 'sabot']);
    for (const d of dropped) {
      expect(d.state).toBe('ready');
      expect(d.ammo).toBe(PVP_WEAPON_STATS[d.weapon as 'rocket' | 'sabot'].pvpPickupAmmo);
      expect(d.timerMs).toBeGreaterThan((DROPPED_WEAPON_SEC - 3) * 1000);
      expect(d.timerMs).toBeLessThanOrEqual(DROPPED_WEAPON_SEC * 1000);
      expect(Math.hypot(d.pos[0] - (THERE[0] - 2.6), d.pos[2] - THERE[2])).toBeLessThan(1.5);
    }
    expect(pb.carried).toEqual([]);
    // A walks over and takes one: A had one power weapon, and may carry two.
    const rocket = dropped.find(p => p.weapon === 'rocket')!;
    place(pa, rocket.pos);
    await until('A to pick the rocket launcher up', () => pa.carried.some(c => c.weapon === 'rocket'));
    await until('it to be shown gone', () => a.pickups().get(`dropped:${rocket.id}`)!.state === 'gone');
    expect(pa.carried.map(c => c.weapon).sort()).toEqual(['awl', 'rocket']);
  });

  it('earns a streak with score, calls it in, and refuses one that was not earned', async () => {
    // 125 for the headshot kill. Two captures' worth more passes the Procurement Pod's 400.
    expect(server.world.streaks.progress(pa.slot)).toBe(125);
    expect(pa.loadout.streaks).toContain('procurement_pod');
    server.world.streaks.addScore(pa.slot, 'capture');
    server.world.streaks.addScore(pa.slot, 'capture');
    await until('the streak to be earned', () => a.of(S2C_STREAK_EVENT).some(e => e.event === 'earned'));
    expect(a.of(S2C_STREAK_EVENT).find(e => e.event === 'earned')).toMatchObject({ streak: 'procurement_pod', owner: pa.slot, team: 1 });
    expect(server.world.streaks.banked(pa.slot)).toEqual(['procurement_pod']);

    // Not earned: refused, and said so.
    a.send({ op: C2S_STREAK_REQ, streak: 'airstrike', target: [pa.pos[0]!, pa.pos[1]!, pa.pos[2]!], yaw: 0 });
    await until('the refusal', () => a.of(S2C_STREAK_EVENT).some(e => e.event === 'denied' && e.streak === 'airstrike'));

    place(pa, HERE);
    const marker: [number, number, number] = [HERE[0], HERE[1], HERE[2] + 5];
    a.send({ op: C2S_STREAK_REQ, streak: 'procurement_pod', target: marker, yaw: 0 });
    await until('the call', () => b.of(S2C_STREAK_EVENT).some(e => e.event === 'called' && e.streak === 'procurement_pod'));
    const called = b.of(S2C_STREAK_EVENT).find(e => e.event === 'called')!;
    expect(called).toMatchObject({ owner: pa.slot, team: 1 });
    expect(called.durationMs).toBeGreaterThan(2500);
    expect(server.world.streaks.banked(pa.slot)).toEqual([]);
    // Three seconds later it lands: a power weapon with 100 armor on it, for whoever gets there first.
    await until('the pod to land', () => a.of(S2C_STREAK_EVENT).some(e => e.event === 'active' && e.streak === 'procurement_pod'), 6000);
    await until('its crate', () => [...a.pickups().values()].some(p => p.kind === 'dropped' && p.capsule === 'armor' && p.state === 'ready'));
    const crate = [...a.pickups().values()].find(p => p.kind === 'dropped' && p.capsule === 'armor')!;
    expect([...PVP_PICKUP_TIERS[1].weapons, ...PVP_PICKUP_TIERS[2].weapons]).toContain(crate.weapon);
    expect(Math.hypot(crate.pos[0] - marker[0], crate.pos[2] - marker[2])).toBeLessThan(0.5);
    // It cannot be called twice.
    a.send({ op: C2S_STREAK_REQ, streak: 'procurement_pod', target: marker, yaw: 0 });
    await until('the second refusal', () => a.of(S2C_STREAK_EVENT).filter(e => e.event === 'denied').length === 2);
  });

  it('sets off the brain chip from the wire, and keeps its cooldown itself', async () => {
    expect(pa.loadout.brainChip).toBe('sonar');
    expect(server.world.streaks.chipReadyInMs(pa.slot)).toBe(0);
    a.send({ op: C2S_GADGET, seq: 5, tick: a.tick, kind: 'brain_chip', origin: [0, 0, 0], dir: [0, 0, -1], charge: 1 });
    await until('the brain chip to fire', () => server.world.streaks.chipReadyInMs(pa.slot) > 0);
    expect(server.world.streaks.chipReadyInMs(pa.slot)).toBeGreaterThan((PVP_BRAIN_CHIPS.sonar.cooldownSec - 1) * 1000);
  });

  it('stops cleanly: the clients are told, the port is freed, and nothing was thrown along the way', async () => {
    expect(server.world.counters.exceptions).toBe(0);
    expect(server.world.counters.badFrames).toBe(0);
    expect(a.room.stats.badFrames + b.room.stats.badFrames).toBe(0);
    expect(logs.filter(l => /^\[(tick|message)/.test(l))).toEqual([]);
    const stats = server.world.tickStats();
    expect(stats.ticks).toBeGreaterThan(60);
    expect(stats.meanMs).toBeLessThan(10);
    // Two players are 71 bytes a snapshot.
    expect(server.world.counters.snapshotBytes / server.world.counters.snapshots).toBeLessThanOrEqual(snapshotBytes(2));
    const port = server.port;
    await server.close();
    await until('the clients to be told', () => a.of(S2C_ERROR).some(e => e.code === 'shutdown') && b.of(S2C_ERROR).some(e => e.code === 'shutdown'));
    await until('the rooms to close', () => a.room.state === 'closed' && b.room.state === 'closed');
    await expect(fetch(`http://127.0.0.1:${port}/health`)).rejects.toThrow();
    // Closing twice is nothing.
    await server.close();
  });
});

describe('a server\'s front door', () => {
  it('refuses a wrong protocol, a wrong password and a full house, each with its reason', async () => {
    const server = await startServer(makeConfig({ port: 0, host: '127.0.0.1', mapId: 'killhouse', maxPlayers: 2, password: 'hunter2', rconToken: 'open-sesame-123' }), { log: () => {} });
    try {
      const refused = async (hello: { name: string; password?: string }): Promise<string> => {
        const room = new WsRoom({ url: server.localUrl, hello, reconnect: false });
        room.connect();
        await until('the answer', () => room.state === 'closed' || room.ready);
        const code = room.lastError?.code ?? (room.ready ? 'welcomed' : 'closed');
        if (!room.ready) room.close();
        return code;
      };
      expect(await refused({ name: 'NOPASS' })).toBe('bad_password');
      expect(await refused({ name: '   ', password: 'hunter2' })).toBe('bad_name');
      const one = new WsRoom({ url: server.localUrl, hello: { name: 'ONE', password: 'hunter2' }, reconnect: false });
      const two = new WsRoom({ url: server.localUrl, hello: { name: 'ONE', password: 'hunter2' }, reconnect: false });
      one.connect();
      await until('one', () => one.ready);
      two.connect();
      await until('two', () => two.ready);
      // Two players of one name are told apart.
      expect(server.world.everyone().map(p => p.name)).toEqual(['ONE', 'ONE (2)']);
      expect(one.welcome!.info.passworded).toBe(true);
      expect(await refused({ name: 'THREE', password: 'hunter2' })).toBe('server_full');

      // A raw socket that speaks another protocol number.
      const raw = new WebSocket(server.localUrl);
      raw.binaryType = 'arraybuffer';
      const frames: S2CMessage[] = [];
      raw.addEventListener('message', e => { const m = decodeS2C(e.data); if (m) frames.push(m); });
      await new Promise<void>(r => raw.addEventListener('open', () => r(), { once: true }));
      const hello = encodeC2S({ op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: 'OLD', build: '', password: 'hunter2', token: '' });
      hello[1] = 99;
      raw.send(new Uint8Array(hello));
      await until('the refusal', () => frames.length > 0);
      expect(frames[0]).toMatchObject({ op: S2C_ERROR, code: 'bad_protocol' });
      raw.close();

      // The admin door: shut without the token, open with it.
      const post = (token: string, body: string): Promise<Response> => fetch(`http://127.0.0.1:${server.port}/admin`, { method: 'POST', body, headers: { Authorization: `Bearer ${token}` } });
      expect((await post('wrong', 'status')).status).toBe(401);
      const status = await (await post('open-sesame-123', 'status')).json() as { ok: boolean; message: string };
      expect(status.ok).toBe(true);
      expect(status.message).toMatch(/tdm on killhouse, 2\/2/);
      expect((await (await post('open-sesame-123', JSON.stringify({ command: 'kick ONE' }))).json() as { message: string }).message).toMatch(/ONE was removed/);
      await until('the kick', () => one.state === 'closed');
      expect(one.lastError?.code).toBe('kicked');
      expect((await post('open-sesame-123', 'frobnicate')).status).toBe(400);
      two.close();
    } finally {
      await server.close();
    }
  });

  it('opens a tunnel and advertises itself when asked, and takes itself off the list on the way out', async () => {
    const calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method ?? 'GET', body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch;
    let stopped = 0;
    const lines: string[] = [];
    const server = await startServer(
      makeConfig({ port: 0, host: '127.0.0.1', mapId: 'killhouse', tunnel: true, advertiseUrl: 'https://list.example.com', name: 'Listed' }),
      {
        log: l => lines.push(l), fetch: fakeFetch, heartbeatMs: 40, realtime: false,
        startTunnel: async port => ({ httpUrl: `https://four-words-here-${port}.trycloudflare.com`, wsUrl: 'wss://four-words-here.trycloudflare.com', shareUrl: 'https://jaredb650.github.io/overpowered2/?server=wss://four-words-here.trycloudflare.com', stop: async () => { stopped++; } }),
      },
    );
    expect(server.publicUrl).toBe('wss://four-words-here.trycloudflare.com');
    expect(server.shareUrl).toMatch(/\?server=wss:\/\/four-words-here\.trycloudflare\.com$/);
    expect(await server.heartbeat()).toBe(true);
    await until('a timed heartbeat', () => calls.filter(c => c.method === 'POST').length >= 2);
    const beat = calls.find(c => c.method === 'POST')!;
    expect(beat.url).toBe('https://list.example.com/servers/heartbeat');
    expect(beat.body).toMatchObject({ url: 'wss://four-words-here.trycloudflare.com', name: 'Listed', mapId: 'killhouse', modeId: 'tdm', players: 0, maxPlayers: 16, tickRate: 30, passworded: false, vehiclesEnabled: false, bots: 0 });
    expect(String(beat.body.token)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(heartbeatBody(server.world, 'wss://x.example', 'tokentoken')).toMatchObject({ url: 'wss://x.example', token: 'tokentoken' });
    await server.close();
    const gone = calls.at(-1)!;
    expect([gone.method, gone.url]).toEqual(['DELETE', 'https://list.example.com/servers/heartbeat']);
    expect(gone.body).toMatchObject({ url: 'wss://four-words-here.trycloudflare.com', token: beat.body.token });
    expect(stopped).toBe(1);
    expect(lines.some(l => /Advertised on https:\/\/list\.example\.com/.test(l))).toBe(true);
  });

  it('still starts when cloudflared is missing, and says how to get it', async () => {
    const lines: string[] = [];
    const server = await startServer(makeConfig({ port: 0, host: '127.0.0.1', mapId: 'killhouse', tunnel: true }), {
      log: l => lines.push(l), realtime: false, startTunnel: () => Promise.reject(new Error('cloudflared is needed for --tunnel and was not found.')),
    });
    expect(server.publicUrl).toBe('');
    expect(lines.join('\n')).toMatch(/cloudflared is needed/);
    expect((await fetch(`http://127.0.0.1:${server.port}/health`)).status).toBe(200);
    await server.close();
  });
});

// =================================================================================================
// The config
// =================================================================================================

describe('server config', () => {
  it('has sensible defaults', () => {
    const { config, errors, warnings, help } = parseServerConfig([], {});
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(help).toBe(false);
    expect(config).toMatchObject({ port: 8080, host: '0.0.0.0', mapId: 'killhouse', modeId: 'tdm', maxPlayers: 16, tickRate: 30, snapshotRate: 20, bots: 0, tunnel: false, voteSec: 15, mutators: [] });
    expect(config.mapRotation).toEqual([{ mapId: 'killhouse', modeId: 'tdm' }]);
  });

  it('reads every flag', () => {
    const { config, errors } = parseServerConfig([
      '--port', '9000', '--host=127.0.0.1', '--map', 'faultline', '--mode', 'conquest', '--max-players', '24', '--tick-rate', '60', '--name', 'Salt Fault 24/7',
      '--mutators', 'instagib,no_streaks', '--bots', '6', '--tunnel', '--advertise', 'https://list.example.com/', '--rcon-token', 'tok', '--pure-killstreaks',
    ], {});
    expect(errors).toEqual([]);
    expect(config).toMatchObject({ port: 9000, host: '127.0.0.1', mapId: 'faultline', modeId: 'conquest', maxPlayers: 24, tickRate: 60, name: 'Salt Fault 24/7', bots: 6, tunnel: true, advertiseUrl: 'https://list.example.com', rconToken: 'tok' });
    expect(config.mutators).toEqual(['instagib', 'no_streaks', 'pure_killstreaks', 'bot_backfill']);
    expect(config.mapRotation[0]).toEqual({ mapId: 'faultline', modeId: 'conquest' });
  });

  it('reads the environment, and the command line wins over it', () => {
    const env = { PVP_PORT: '8080', PVP_HOST: '0.0.0.0', PVP_MAP: 'rooftop', PVP_MODE: 'ffa', PVP_MAX_PLAYERS: '8', PVP_NAME: 'From Env', PVP_MUTATORS: 'pure_killstreaks', PVP_BOTS: '4', PVP_ADVERTISE_URL: 'wss://pvp.example.com' };
    const fromEnv = parseServerConfig([], env);
    expect(fromEnv.errors).toEqual([]);
    expect(fromEnv.config).toMatchObject({ port: 8080, mapId: 'rooftop', modeId: 'ffa', maxPlayers: 8, name: 'From Env', bots: 4 });
    expect(fromEnv.config.mutators).toEqual(['pure_killstreaks', 'bot_backfill']);
    // A wss:// address there is the server's own, as server/fly.toml sets it; an https:// one is a list to post to.
    expect(fromEnv.config.publicUrl).toBe('wss://pvp.example.com');
    expect(fromEnv.config.advertiseUrl).toBe('');
    const both = parseServerConfig(['--map', 'bank', '--port', '7001', '--advertise', 'https://list.example.com'], env);
    expect(both.config).toMatchObject({ port: 7001, mapId: 'bank', modeId: 'ffa', advertiseUrl: 'https://list.example.com', publicUrl: 'wss://pvp.example.com' });
  });

  it('reads a JSON file, with the rotation, under the environment and the command line', () => {
    const file = JSON.stringify({
      name: 'From File', mapId: 'sandglass', modeId: 'demolish', maxPlayers: 10, tickRate: 60, password: 'pw', adminPassword: 'boss',
      mutators: { instagib: true, noStreaks: false, minBots: 6 }, modeOptions: { scoreLimit: 9, warmupSec: 3 },
      mapRotation: [{ mapId: 'sandglass', modeId: 'demolish' }, { map: 'abattoir', mode: 'koth' }, { mapId: 'atlantis', modeId: 'tdm' }, { mapId: 'spindle', modeId: '5cp' }],
    });
    const readFile = (path: string): string => { if (path !== '/etc/pvp.json') throw Object.assign(new Error('no such file'), { code: 'ENOENT' }); return file; };
    const { config, errors, warnings } = parseServerConfig(['--config', '/etc/pvp.json'], {}, { readFile });
    expect(errors).toEqual([]);
    expect(config).toMatchObject({ name: 'From File', mapId: 'sandglass', modeId: 'demolish', maxPlayers: 10, tickRate: 60, password: 'pw', adminPassword: 'boss', bots: 6, configPath: '/etc/pvp.json' });
    expect(config.mutators).toEqual(['instagib', 'bot_backfill']);
    expect(config.modeOptions).toEqual({ scoreLimit: 9, warmupSec: 3 });
    expect(config.mapRotation).toEqual([{ mapId: 'sandglass', modeId: 'demolish' }, { mapId: 'abattoir', modeId: 'koth' }, { mapId: 'spindle', modeId: 'cp5' }]);
    expect(warnings.some(w => /atlantis/.test(w))).toBe(true);
    // PVP_CONFIG names the same file; the environment and then the command line go over it.
    const over = parseServerConfig(['--max-players', '12'], { PVP_CONFIG: '/etc/pvp.json', PVP_MAP: 'abattoir', PVP_MODE: 'tdm' }, { readFile });
    expect(over.config).toMatchObject({ name: 'From File', mapId: 'abattoir', modeId: 'tdm', maxPlayers: 12 });
    // The start is always in the rotation, first.
    expect(over.config.mapRotation[0]).toEqual({ mapId: 'abattoir', modeId: 'tdm' });
    expect(over.config.mapRotation).toHaveLength(4);
  });

  it('forgives a config file the environment names that is not there, and not one the command line names', () => {
    const readFile = (): string => { throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }); };
    // The Docker image always sets PVP_CONFIG, whether or not a file was mounted.
    expect(parseServerConfig([], { PVP_CONFIG: '/app/config/server.config.json' }, { readFile }).errors).toEqual([]);
    expect(parseServerConfig(['--config', 'nope.json'], {}, { readFile }).errors).toHaveLength(1);
    expect(parseServerConfig(['--config', 'bad.json'], {}, { readFile: () => '{ not json' }).errors[0]).toMatch(/not JSON/);
  });

  it('says what is wrong with a bad setting and starts nothing on it', () => {
    const { errors } = parseServerConfig(['--map', 'atlantis', '--mode', 'capture-the-moon', '--port', '99999', '--advertise', 'ftp://x'], {});
    expect(errors).toHaveLength(4);
    expect(errors.some(e => /atlantis/.test(e))).toBe(true);
    expect(errors.some(e => /99999/.test(e))).toBe(true);
    const fixed = parseServerConfig(['--max-players', '500', '--tick-rate', '50', '--bots', '99', '--mutators', 'instagib,warp_speed', '--sideways'], {});
    expect(fixed.errors).toEqual([]);
    expect(fixed.config).toMatchObject({ maxPlayers: 64, tickRate: 60, bots: 64 });
    expect(fixed.warnings.length).toBeGreaterThanOrEqual(4);
    expect(parseServerConfig(['--help'], {}).help).toBe(true);
    expect(parseServerConfig(['-h'], {}).help).toBe(true);
  });

  it('knows a map and a mode by more than one spelling', () => {
    expect(normalizeModeId('5cp')).toBe('cp5');
    expect(normalizeModeId('attackDefend')).toBe('attack_defend');
    expect(normalizeModeId('Attack-Defend')).toBe('attack_defend');
    expect(normalizeModeId('elimination')).toBe('demolish');
    expect(normalizeModeId('zombies')).toBeNull();
    expect(normalizeMapId('endlessWar')).toBe('endless_war');
    expect(normalizeMapId('skyline')).toBe('skyline_pvp');
    expect(normalizeMapId('nowhere')).toBeNull();
    expect(parseMutators('instagib, noStreaks ,bots')).toEqual(['instagib', 'no_streaks', 'bot_backfill']);
    expect([...parseArgv(['--tunnel', '--bots', '4', '--name=A B'])]).toEqual([['tunnel', 'true'], ['bots', '4'], ['name', 'A B']]);
    expect(DEFAULT_CONFIG.voteSec).toBe(15);
    expect(makeConfig({ bots: 3 }).mutators).toEqual(['bot_backfill']);
  });
});

// =================================================================================================
// The map loader
// =================================================================================================

describe('the headless map loader', () => {
  it('builds every one of the 15 maps, with its layout, its bounds and a floor under its spawns', async () => {
    expect(LOADABLE_MAP_IDS).toEqual(PVP_MAP_IDS);
    expect(LOADABLE_MAP_IDS).toHaveLength(15);
    for (const id of LOADABLE_MAP_IDS) {
      const map = await loadPvpMap(id);
      try {
        expect(map.mapId).toBe(id);
        expect(map.layout).toBe(PVP_MAP_LAYOUTS[id]);
        expect(map.colliderCount, id).toBeGreaterThan(20);
        expect(map.colliderCount).toBe(map.physics.colliderCount());
        expect(map.colliderCount).toBeGreaterThanOrEqual(map.kitColliders);
        const b = map.bounds;
        expect(b.x1 - b.x0, id).toBeGreaterThan(40);
        expect(b.y1).toBeGreaterThan(b.y0);
        expect(pvpMapBounds(id)).toEqual(b);
        // Every spawn of both teams is inside the box and has a floor within a step of where the layout says.
        for (const s of [...map.layout.spawnsA, ...map.layout.spawnsB]) {
          expect(s.pos[0] >= b.x0 && s.pos[0] <= b.x1 && s.pos[2] >= b.z0 && s.pos[2] <= b.z1, `${id} spawn ${s.pos.join(',')}`).toBe(true);
          const floor = map.physics.groundHeightAt(s.pos[0], s.pos[2], s.pos[1] + 1.5, 6);
          expect(floor, `${id} spawn ${s.pos.join(',')}`).not.toBeNull();
          expect(Math.abs(floor! - s.pos[1]), `${id} spawn ${s.pos.join(',')}`).toBeLessThan(0.6);
        }
      } finally {
        map.dispose();
      }
      expect(map.physics.colliderCount()).toBe(0);
    }
  });

  it('adds the walls the browser adds after the map authors have run', async () => {
    const map = await loadPvpMap('holdfast');
    // Holdfast's town walls are structures, not kit geometry: the kit alone makes fewer colliders than the world holds.
    expect(map.colliderCount).toBeGreaterThan(map.kitColliders);
    // Its gateways stand open: the Main Gate is a sector to be fought through, not a wall to stop at.
    const gate = map.layout.controlPoints!.find(c => c.id === 'main_gate')!.pos;
    expect(map.physics.castRay({ x: gate[0], y: 1, z: gate[2] + 12 }, { x: 0, y: 0, z: -1 }, 24)).toBeNull();
    map.dispose();
    map.dispose();
    await expect(loadPvpMap('atlantis')).rejects.toThrow(RangeError);
    expect(pvpMapBounds('atlantis')).toBeNull();
  });
});

// =================================================================================================
// Lag compensation
// =================================================================================================

describe('lag compensation', () => {
  const players: LagPlayer[] = [{ slot: 0, team: 1, alive: true }, { slot: 1, team: 2, alive: true }, { slot: 2, team: 1, alive: true }];

  /** Slot 1 walks along +x at 6 m/s for a second, sampled 30 times a second. */
  function walking(): LagCompensator {
    const lag = new LagCompensator();
    for (let i = 0; i <= 30; i++) {
      const t = i * (1000 / 30);
      lag.record(0, t, [0, 0, 0], 0, 0, false, true);
      lag.record(1, t, [(t / 1000) * 6, 0, -10], i * 0.01, 0, false, true);
      lag.record(2, t, [0.4, 0, -5], 0, 0, false, true);
    }
    return lag;
  }

  it('keeps 64 samples a player and reads the last 500 ms of them', () => {
    expect(LAGCOMP_SLOTS).toBe(64);
    expect(LAGCOMP_HISTORY_MS).toBe(500);
    expect(MAX_REWIND_MS).toBe(250);
    const lag = walking();
    expect(lag.nowMs).toBeCloseTo(1000, 6);
    // 500 ms at 30 a second is 15 intervals: the 15 or 16 samples that fall inside it.
    expect([15, 16]).toContain(lag.samples(1));
    // The ring holds 64 and no more, however long it runs.
    for (let i = 31; i < 400; i++) lag.record(1, i * (1000 / 30), [0, 0, 0], 0, 0, false, true);
    expect([15, 16]).toContain(lag.samples(1));
    lag.clear(1);
    expect(lag.samples(1)).toBe(0);
    expect(lag.rewindPlayer(1, lag.nowMs)).toBeNull();
    expect(lag.rewindPlayer(99, 0)).toBeNull();
  });

  it('puts a player where they were, in a straight line between the samples either side', () => {
    const lag = walking();
    // At 900 ms they were at x = 5.4; at 910 ms (between two samples) at 5.46.
    expect(lag.rewindPlayer(1, 900)!.pos[0]).toBeCloseTo(5.4, 6);
    expect(lag.rewindPlayer(1, 910)!.pos[0]).toBeCloseTo(5.46, 6);
    expect(lag.rewindPlayer(1, 910)!.yaw).toBeCloseTo(0.273, 3);
    expect(lag.rewindPlayer(1, 1000)!.pos[0]).toBeCloseTo(6, 6);
    // The future is now.
    expect(lag.rewindPlayer(1, 5000)!.pos[0]).toBeCloseTo(6, 6);
    const out = { timestampMs: 0, pos: [0, 0, 0] as [number, number, number], yaw: 0, pitch: 0, stance: 'stand' as const, crouch: false, alive: false, vehicleSlot: 0 };
    expect(lag.rewindPlayer(1, 950, out)).toBe(out);
    expect(out.alive).toBe(true);
    expect(out.vehicleSlot).toBe(-1);
  });

  it('never goes back more than 250 ms, whatever a client claims', () => {
    const lag = walking();
    expect(lag.clampTime(0)).toBeCloseTo(750, 6);
    expect(lag.clampTime(Number.NaN)).toBeCloseTo(1000, 6);
    // 250 ms ago they were at x = 4.5. A claim of 900 ms ago gets that, not x = 0.6.
    expect(lag.rewindPlayer(1, 100)!.pos[0]).toBeCloseTo(4.5, 6);
    expect(lag.rewindPlayer(1, 750)!.pos[0]).toBeCloseTo(4.5, 6);
    expect(lag.rewindPlayer(1, -1e9)!.pos[0]).toBeCloseTo(4.5, 6);
  });

  it('does not charge a shot from before a respawn, shield expiry or slot change to the new life', () => {
    const lag = new LagCompensator();
    const shot = (x: number, t: number) => lag.testHitscanShot(0, [x, 1.6, 0], [0, 0, -1], 100, 'harrow', t, players, null);
    lag.record(1, 0, [0, 0, -10], 0, 0, 'stand', true);
    lag.record(1, 33, [0, 0, -10], 0, 0, 'stand', false);
    expect(shot(0, 33)).toBeNull();
    lag.record(1, 66, [2, 0, -10], 0, 0, 'stand', true);
    expect(shot(0, 0)).toBeNull();
    expect(shot(2, 65)).toBeNull();
    expect(lag.rewindPlayer(1, 65)?.alive).toBe(false);
    expect(shot(2, 66)).toMatchObject({ hitSlot: 1 });
    lag.clear(1);
    lag.record(1, 100, [2, 0, -10], 0, 0, 'stand', true);
    expect(shot(2, 66)).toBeNull();
    expect(shot(2, 100)).toMatchObject({ hitSlot: 1 });
    // Once the ring has wrapped even a shot older than the rewind cap still belongs to the previous occupant.
    for (let i = 1; i <= 80; i++) lag.record(1, 100 + i * 33, [2, 0, -10], 0, 0, 'stand', true);
    expect(shot(2, 66)).toBeNull();
    expect(shot(2, 100)).toMatchObject({ hitSlot: 1 });
  });

  it('snaps a diagonal teleport to the nearer pose just as the client does', () => {
    const lag = new LagCompensator();
    lag.record(1, 0, [0, 0, -10], 0, 0, 'stand', true);
    lag.record(1, 100, [7, 0, -17], 1, 0, 'slide', true);
    expect(lag.rewindPlayer(1, 49)).toMatchObject({ pos: [0, 0, -10], stance: 'stand', yaw: 0 });
    expect(lag.rewindPlayer(1, 50)).toMatchObject({ pos: [7, 0, -17], stance: 'slide', yaw: 1 });
    expect(lag.testHitscanShot(0, [3.5, 0.72, 0], [0, 0, -1], 100, 'harrow', 50, players, null)).toBeNull();
  });

  it('matches client and Quick Host zones and surface distances on grazing shots in every stance', () => {
    const lag = new LagCompensator();
    const client: PvpBodyHit = { zone: 'torso', dist: 0 };
    const side = Math.PI / 2;
    for (const [stance, yaw, x, y, zone] of [
      ['stand', 0, 0, 1.6, 'head'],
      ['stand', 0, 0.169, 1.6, 'head'],
      ['stand', 0, 0.171, 1.6, null],
      ['stand', 0, 0.269, 1.05, 'torso'],
      ['stand', 0, 0.271, 1.05, null],
      ['stand', 0, 0.37, 1.36, 'limb'],
      ['stand', 0, 0.37, 1.1, null],
      ['stand', 0, 0.15, 0.2, 'limb'],
      ['stand', 0, 0, 0.2, null],
      ['crouch', side, -0.3, 0.97, 'head'],
      ['crouch', side, -0.471, 0.97, null],
      ['crouch', 0, 0, 1.2, null],
      ['slide', side, 0.46, 0.72, 'head'],
      ['slide', side, -0.9, 0.2, 'limb'],
      ['slide', -side, 0.46, 0.72, null],
      ['slide', 0, 0, 1.05, null],
    ] as const) {
      lag.record(1, 1000, [0, 0, -10], yaw, 0, stance, true);
      const drawn = intersectPlayerHitbox(x, y, 0, 0, 0, -1, 100, 0, 0, -10, yaw, stance, client);
      const hit = lag.testHitscanShot(0, [x, y, 0], [0, 0, -1], 100, 'harrow', 1000, players, null);
      expect(drawn ? client.zone : null, [stance, yaw, x, y].join(' ')).toBe(zone);
      expect(hit?.zone ?? null).toBe(zone);
      if (drawn) {
        expect(hit!.dist).toBeCloseTo(client.dist, 8);
        expect(hit!.point[2]).toBeCloseTo(-client.dist, 8);
      }
    }
  });

  it('rewinds the slide and interpolates yaw across the wrap, with the nearer stance winning', () => {
    const lag = new LagCompensator();
    lag.record(1, 900, [0, 0, -10], Math.PI - 0.7, 0, 'crouch', true);
    lag.record(1, 1000, [0, 0, -10], -Math.PI + 0.7, 0, 'slide', true);
    lag.record(1, 1100, [1, 0, -10], 0, 0, 'stand', true);
    expect(lag.rewindPlayer(1, 949)?.stance).toBe('crouch');
    expect(lag.rewindPlayer(1, 950)).toMatchObject({ yaw: Math.PI, stance: 'slide', crouch: true });
    const shot = (t: number) => lag.testHitscanShot(0, [0, 0.72, 0], [0, 0, -1], 100, 'harrow', t, players, null);
    expect(shot(950)).toMatchObject({ hitSlot: 1, zone: 'head' });
    expect(shot(950)!.dist).toBeCloseTo(10 + 0.46 - 0.17, 6);
    expect(shot(1000)?.zone).not.toBe('head');
    expect(shot(1100)).toBeNull();
  });

  it('uses the same interpolation delay and eye heights as the game, including slide over crouch', () => {
    expect(DEFAULT_CONFIG.interpDelayMs).toBe(PVP_INTERP_DELAY_MS);
    expect(makeConfig({ interpDelayMs: 50 }).interpDelayMs).toBe(50);
    expect(eyeHeight(stanceOf(PVP_PLAYER_FLAG.alive))).toBe(MOVE.eyeStand);
    expect(eyeHeight(stanceOf(PVP_PLAYER_FLAG.crouch))).toBe(MOVE.eyeCrouch);
    expect(eyeHeight(stanceOf(PVP_PLAYER_FLAG.slide | PVP_PLAYER_FLAG.crouch))).toBe(MOVE.eyeSlide);
  });

  it('judges a shot against where the target was, not where they are', () => {
    const lag = walking();
    // Now the target is at x = 6. A shot at x = 4.8, where they were 200 ms ago, hits only if the clock is turned back.
    const at = (x: number, when: number) => lag.testHitscanShot(0, [x, 1.2, 0], [0, 0, -1], 100, 'harrow', when, players, null);
    expect(at(4.8, 1000)).toBeNull();
    expect(at(4.8, 800)).toMatchObject({ hitSlot: 1, zone: 'torso' });
    expect(at(6, 1000)).toMatchObject({ hitSlot: 1 });
    expect(at(6, 800)).toBeNull();
    // A shot at where they were 600 ms ago: too old. The clamp puts them at 250 ms ago, and it misses.
    expect(at(2.4, 400)).toBeNull();
    expect(at(4.5, 400)).toMatchObject({ hitSlot: 1 });
  });

  it('leaves team mates, the dead, the shooter and people in vehicles alone', () => {
    const lag = walking();
    // Slot 2 is the shooter's own side and stands in the line of fire: the round passes them.
    expect(lag.testHitscanShot(0, [0.4, 1.2, 0], [0, 0, -1], 100, 'harrow', 1000, players, null)).toBeNull();
    expect(lag.testHitscanShot(0, [0.4, 1.2, 0], [0, 0, -1], 100, 'harrow', 1000, players, null, { friendlyFire: true })).toMatchObject({ hitSlot: 2 });
    // In free-for-all (team 0) everybody is a target.
    const ffa: LagPlayer[] = players.map(p => ({ ...p, team: 0 as PvpTeam }));
    expect(lag.testHitscanShot(0, [0.4, 1.2, 0], [0, 0, -1], 100, 'harrow', 1000, ffa, null)).toMatchObject({ hitSlot: 2 });
    const dead: LagPlayer[] = [players[0]!, { slot: 1, team: 2, alive: false }];
    expect(lag.testHitscanShot(0, [6, 1.2, 0], [0, 0, -1], 100, 'harrow', 1000, dead, null)).toBeNull();
    lag.record(1, 1033, [6.2, 0, -10], 0, 0, false, true, 4);
    lag.record(0, 1033, [0, 0, 0], 0, 0, false, true);
    expect(lag.testHitscanShot(0, [6.2, 1.2, 0], [0, 0, -1], 100, 'harrow', 1033, players, null)).toBeNull();
    expect(lag.testHitscanShot(0, [6.2, 1.2, 0], [0, 0, -1], 100, 'harrow', 1033, players, null, { exposed: v => v === 4 })).toMatchObject({ hitSlot: 1 });
  });

  it('stops a round at a wall, lets a heavy one through a thin wall, and a flame only as far as it throws', async () => {
    const map = await loadPvpMap('sandglass');
    try {
      const lag = new LagCompensator();
      // Two players either side of the north court's back wall cannot shoot each other with an SMG.
      const physics = map.physics;
      const here: [number, number, number] = [-16, 0, -36], there: [number, number, number] = [-18, 0, -18];
      lag.record(0, 1000, here, 0, 0, false, true);
      lag.record(1, 1000, there, 0, 0, false, true);
      const two = players.slice(0, 2);
      const eye: [number, number, number] = [here[0], 1.2, here[2]];
      const to = [there[0] - here[0], 0, there[2] - here[2]];
      const world = { hit: false, dist: 0, point: [0, 0, 0] as [number, number, number] };
      // A clear line: the hit is before anything solid.
      expect(lag.testHitscanShot(0, eye, to, 200, 'smg', 1000, two, physics, { outWorld: world })).toMatchObject({ hitSlot: 1, zone: 'torso', wallbang: false });
      // The other way, the round meets the world.
      expect(lag.testHitscanShot(0, eye, [0, 0, -1], 200, 'smg', 1000, two, physics, { outWorld: world })).toBeNull();
      expect(world.hit).toBe(true);
      expect(world.dist).toBeLessThan(20);
      // Reach: the Kiln throws 20 m. At 18 m it lands; from 3 m further back it does not.
      expect(lag.testHitscanShot(0, eye, to, 200, 'kiln', 1000, two, physics)).toMatchObject({ hitSlot: 1 });
      const back: [number, number, number] = [eye[0] - (to[0]! / 18.1) * 3, 1.2, eye[2] - (to[2]! / 18.1) * 3];
      expect(lag.testHitscanShot(0, back, to, 200, 'kiln', 1000, two, null)).toBeNull();
      // Penetration: a wall between them stops an SMG round and lets through a round with the budget for it.
      const wall = physics.addStaticBox(-17, 1.5, -27, 3, 1.5, 0.2);
      physics.flushQueries();
      expect(lag.testHitscanShot(0, eye, to, 200, 'smg', 1000, two, physics, { penetrationM: 0 })).toBeNull();
      expect(lag.testHitscanShot(0, eye, to, 200, 'sabot', 1000, two, physics, { penetrationM: 1 })).toMatchObject({ hitSlot: 1, wallbang: true });
      expect(lag.testHitscanShot(0, eye, to, 200, 'sabot', 1000, two, physics, { penetrationM: 0.2 })).toBeNull();
      expect(penetrationOf('sabot')).toBeGreaterThan(penetrationOf('smg'));
      expect(penetrationOf('vehicle_mg')).toBe(0);
      void wall;
    } finally {
      map.dispose();
    }
  });

  it('cannot award a head behind cover using the nearer edge of a sliding torso', async () => {
    const map = await loadPvpMap('sandglass');
    try {
      const lag = new LagCompensator();
      lag.record(1, 900, [-16, 0, -26], 0, 0, 'slide', true);
      lag.record(1, 1000, [-15, 0, -26], 0, 0, 'stand', true);
      const shot = () => lag.testHitscanShot(0, [-16, 0.72, -36], [0, 0, 1], 100, 'smg', 900, players, map.physics, { penetrationM: 0 });
      expect(shot()?.zone).toBe('head');
      expect(shot()!.dist).toBeCloseTo(10 + 0.46 - 0.17, 6);
      map.physics.addStaticBox(-16, 1, -26, 1, 1, 0.05);
      map.physics.flushQueries();
      expect(shot()).toBeNull();
    } finally {
      map.dispose();
    }
  });

  it('turns an aim into a direction and back', () => {
    expect(aimDir(0, 0)).toEqual([-0, 0, -1]);
    expect(aimDir(Math.PI / 2, 0)[0]).toBeCloseTo(-1, 9);
    expect(aimDir(0, Math.PI / 2)[1]).toBeCloseTo(1, 9);
    for (const [yaw, pitch] of [[0.3, 0.2], [-2, -0.7], [3, 1.1]] as const) {
      const d = aimDir(yaw, pitch);
      const back = yawPitchOf(d[0], d[1], d[2]);
      expect(back.yaw).toBeCloseTo(yaw, 9);
      expect(back.pitch).toBeCloseTo(pitch, 9);
    }
  });
});

// =================================================================================================
// Projectiles
// =================================================================================================

describe('server projectiles', () => {
  interface T { slot: number; team: PvpTeam; alive: boolean; pos: number[]; crouch: boolean; vehicleSlot: number; hp: number }
  function rig(targets: T[], physics: LoadedPvpMap['physics'] | null = null) {
    const hits: { slot: number; amount: number; info: ProjectileDamage }[] = [];
    const vehicleHits: { id: number; amount: number }[] = [];
    const host: ProjectileHost = {
      physics,
      targets: () => targets as ProjectileTarget[],
      damagePlayer: (slot, amount, info) => { hits.push({ slot, amount, info }); const t = targets.find(x => x.slot === slot)!; t.hp -= amount; if (t.hp <= 0) t.alive = false; },
      vehicleSweep: (from, dir, dist) => {
        // One vehicle: a ball of 2 m at (0, 1, -40).
        const mx = from[0] - 0, my = from[1] - 1, mz = from[2] + 40;
        const b = mx * dir[0] + my * dir[1] + mz * dir[2], c = mx * mx + my * my + mz * mz - 4;
        const disc = b * b - c;
        if (disc < 0 || (c > 0 && b > 0)) return null;
        const t = Math.max(0, -b - Math.sqrt(disc));
        return t <= dist ? { id: 9, dist: t } : null;
      },
      vehiclesNear: (center, radius) => { const d = Math.hypot(center[0], center[1] - 1, center[2] + 40) - 2; return d < radius ? [{ id: 9, dist: Math.max(0, d) }] : []; },
      damageVehicle: (id, amount) => { vehicleHits.push({ id, amount }); },
    };
    return { system: new ProjectileSystem(host), hits, vehicleHits };
  }
  const man = (slot: number, team: PvpTeam, pos: number[]): T => ({ slot, team, alive: true, pos, crouch: false, vehicleSlot: -1, hp: 150 });
  const fly = (system: ProjectileSystem, seconds: number): void => { for (let t = 0; t < seconds; t += 1 / 30) system.step(1 / 30); };

  it('flies a rocket into a player: the direct hit, then the blast, and the kill is the shooter\'s', () => {
    const victim = man(1, 2, [0, 0, -20]), near = man(2, 2, [2.5, 0, -20]), far = man(3, 2, [9, 0, -20]), mate = man(4, 1, [-1.5, 0, -20]);
    const { system, hits } = rig([man(0, 1, [0, 0, 0]), victim, near, far, mate]);
    const rocket = projectileSpec('rocket', 'rocket', PVP_WEAPON_STATS.rocket);
    system.spawn(rocket, [0, 1.3, 0], [0, 0, -1], 0, 1, { seq: 12 });
    expect(system.active).toHaveLength(1);
    fly(system, 0.4);
    expect(system.active).toHaveLength(1);
    fly(system, 0.3);
    // 40 m/s: 20 m in half a second.
    expect(system.active).toHaveLength(0);
    expect(system.explosions).toBe(1);
    const direct = hits.find(h => h.slot === 1 && !h.info.splash)!;
    expect(direct.amount).toBe(100);
    expect(direct.info).toMatchObject({ attacker: 0, source: 'rocket', zone: 'torso', seq: 12, splash: false });
    // The blast too: 130 at the centre, less with distance, nothing at 5 m and beyond.
    const splash = (slot: number) => hits.find(h => h.slot === slot && h.info.splash);
    expect(splash(1)!.amount).toBeGreaterThan(110);
    expect(splash(2)!.amount).toBeGreaterThan(40);
    expect(splash(2)!.amount).toBeLessThan(splash(1)!.amount);
    expect(splash(3)).toBeUndefined();
    // No friendly fire: the team mate a step from the blast takes nothing.
    expect(splash(4)).toBeUndefined();
    expect(victim.alive).toBe(false);
  });

  it('hurts the one who fired it half as much, so a rocket jump costs something', () => {
    const me = man(0, 1, [0, 0, 0]);
    const { system, hits } = rig([me]);
    expect(system.explodeAt([0, 0.2, 0], { radius: 5, damage: 130, source: 'rocket', ownerSlot: 0, ownerTeam: 1 })).toBe(1);
    expect(hits[0]!.amount).toBeGreaterThan(40);
    expect(hits[0]!.amount).toBeLessThan(65.01);
  });

  it('drops a grenade under gravity, bounces it, and sets it off when its fuse is up', () => {
    const victim = man(1, 2, [0, 0, 0]);
    const { system, hits } = rig([man(0, 1, [50, 0, 50]), victim]);
    const frag = projectileSpec('frag', 'grenade', PVP_WEAPON_STATS.grenade);
    expect(frag.fuseSec).toBe(3);
    const p = system.spawn(frag, [0, 6, 3], [0, 0, -0.01], 0, 1);
    p.vel = [0, 0, 0];
    fly(system, 0.5);
    // Half a second of falling at 19 m/s²: about 2.4 m down.
    expect(p.pos[1]).toBeCloseTo(6 - 0.5 * 19 * 0.25, 0);
    fly(system, 2.3);
    expect(system.active).toHaveLength(1);
    expect(hits).toHaveLength(0);
    fly(system, 0.4);
    expect(system.active).toHaveLength(0);
    expect(system.explosions).toBe(1);
  });

  it('bounces off the real floor, and a wall or a roof shelters a player from a blast', async () => {
    const map = await loadPvpMap('sandglass');
    try {
      // -16,-36 and -18,-18 see each other; a point behind the north court's wall sees neither.
      const open = man(1, 2, [-17.5, 0, -23]), hidden = man(2, 2, [-16, 0, -44.5]);
      const { system, hits } = rig([man(0, 1, [-16, 0, -36]), open, hidden], map.physics);
      const frag = projectileSpec('frag', 'grenade', PVP_WEAPON_STATS.grenade);
      const p = system.spawn(frag, [-17, 1.4, -27], [0, 0, 1], 0, 1);
      p.vel = [0, 3, 2];
      // It falls, meets the floor, and comes back up off it rather than going through.
      let lowest = Infinity, bounced = false, fell = false;
      for (let t = 0; t < 2.5; t += 1 / 30) {
        system.step(1 / 30);
        lowest = Math.min(lowest, p.pos[1]);
        if (p.vel[1] < -1) fell = true;
        if (fell && p.vel[1] > 0.5) bounced = true;
      }
      expect(lowest).toBeGreaterThan(-0.05);
      expect(lowest).toBeLessThan(0.2);
      expect(bounced).toBe(true);
      fly(system, 1);
      expect(system.explosions).toBe(1);
      expect(hits.some(h => h.slot === 1 && h.info.splash)).toBe(true);
      // A blast right beside a wall: the player on the other side of it is not hurt.
      hits.length = 0;
      expect(map.physics.hasLineOfSight({ x: -16, y: 1, z: -41 }, { x: -16, y: 0.9, z: -44.5 })).toBe(false);
      system.explodeAt([-16, 1, -41], { radius: 9, damage: 600, source: 'howitzer', ownerSlot: 0, ownerTeam: 1 });
      expect(hits.some(h => h.slot === 2)).toBe(false);
    } finally {
      map.dispose();
    }
  });

  it('sticks a satchel where it lands and waits for its owner', () => {
    const victim = man(1, 2, [0, 0, -3]);
    const { system, hits } = rig([man(0, 1, [0, 0, 20]), victim]);
    const satchel = projectileSpec('satchel', 'satchel', PVP_WEAPON_STATS.satchel);
    const p = system.spawn(satchel, [0, 0.3, -2], [0, 0, -1], 0, 1);
    p.stuck = true;
    fly(system, 5);
    expect(system.active).toHaveLength(1);
    expect(hits).toHaveLength(0);
    // Somebody else's trigger does nothing.
    expect(system.detonateRemote(1)).toBe(0);
    expect(system.detonateRemote(0)).toBe(1);
    expect(hits[0]).toMatchObject({ slot: 1 });
    expect(hits[0]!.amount).toBeGreaterThan(150);
    // A charge whose owner has died is cleared without going off.
    const again = system.spawn(satchel, [0, 0.3, -2], [0, 0, -1], 0, 1);
    again.stuck = true;
    system.ownerGone(0);
    system.step(1 / 30);
    expect(system.active).toHaveLength(0);
    expect(system.explosions).toBe(1);
  });

  it('pins with a stake, kills outright with a howitzer shell, and steers a missile after its lock', () => {
    const victim = man(1, 2, [0, 0, -30]);
    let rigged = rig([man(0, 1, [0, 0, 0]), victim]);
    rigged.system.spawn(projectileSpec('stake', 'stakegun', PVP_WEAPON_STATS.stakegun), [0, 1.62, 0], [0, 0, -1], 0, 1);
    fly(rigged.system, 0.5);
    // A stake has no blast: one hit, to the head at that height, 2.5 times.
    expect(rigged.hits).toHaveLength(1);
    expect(rigged.hits[0]!.info.zone).toBe('head');
    expect(rigged.hits[0]!.amount).toBe(375);

    const second = man(1, 2, [0, 0, -30]);
    rigged = rig([man(0, 1, [0, 0, 0]), second]);
    rigged.system.spawn(projectileSpec('shell', 'howitzer', PVP_WEAPON_STATS.howitzer, { gravity: 0 }), [0, 1.2, 0], [0, 0, -1], 0, 1);
    fly(rigged.system, 0.4);
    expect(rigged.hits[0]!.amount).toBe(9999);
    expect(second.alive).toBe(false);

    // A missile fired straight ahead at a target well off to the side: it comes round on it.
    const runner = man(1, 2, [14, 0, -30]);
    const hits: { slot: number; amount: number; info: ProjectileDamage }[] = [];
    const system = new ProjectileSystem({
      physics: null, targets: () => [runner] as ProjectileTarget[], damagePlayer: (slot, amount, info) => { hits.push({ slot, amount, info }); },
      lockPoint: p => (p.lockSlot === 1 ? [runner.pos[0]!, runner.pos[1]! + 1, runner.pos[2]!] : null),
    });
    system.spawn(projectileSpec('missile', 'quiver', PVP_WEAPON_STATS.quiver), [0, 1.2, 0], [0, 0, -1], 0, 1, { lockSlot: 1 });
    system.spawn(projectileSpec('missile', 'quiver', PVP_WEAPON_STATS.quiver), [0, 1.2, 0], [0, 0, -1], 0, 1);
    fly(system, 1.5);
    expect(hits.filter(h => !h.info.splash)).toHaveLength(1);
    expect(hits[0]!.info.source).toBe('quiver');
  });

  it('hits a vehicle in full with the weapon\'s own multiplier, and can be shot out of the air', () => {
    const { system, vehicleHits, hits } = rig([man(0, 1, [0, 0, 0]), man(1, 2, [0, 0, -41])]);
    system.spawn(projectileSpec('rocket', 'rocket', PVP_WEAPON_STATS.rocket), [0, 1, 0], [0, 0, -1], 0, 1);
    fly(system, 1.2);
    // 100 direct, 2.5 times to a vehicle. The blast does not charge the same hull twice.
    expect(vehicleHits).toEqual([{ id: 9, amount: 250 }]);
    // The player crouched against the hull is inside the blast.
    expect(hits.some(h => h.slot === 1 && h.info.splash)).toBe(true);

    const frag = system.spawn(projectileSpec('frag', 'grenade', PVP_WEAPON_STATS.grenade), [5, 3, 5], [0, 1, 0], 0, 1);
    frag.vel = [0, 0, 0];
    const seen = system.rayHit([5, 3, 0], [0, 0, 1], 50);
    expect(seen?.projectile).toBe(frag);
    expect(seen!.dist).toBeCloseTo(4.7, 1);
    expect(system.rayHit([5, 9, 0], [0, 0, 1], 50)).toBeNull();
    expect(system.nearestFrag([5, 2, 5], 2)).toBe(frag);
    system.detonate(frag, { slot: 1, team: 2 });
    expect(frag.dead).toBe(true);
  });
});

// =================================================================================================
// Pickups
// =================================================================================================

describe('pickups', () => {
  const layout = PVP_MAP_LAYOUTS.sandglass!;
  type Actor = { -readonly [K in keyof PickupActor]: PickupActor[K] } & { grenades: number; refills: number };
  function rig(over: Partial<PvpMapLayout> = {}, opts = {}) {
    const actors: Actor[] = [];
    const lines: string[] = [];
    const host: PickupHost & { timeMs: number } = {
      timeMs: 0, actors: () => actors, announce: t => { lines.push(t); }, random: seeded(7),
      refillAmmo: a => { const x = a as Actor; if (x.grenades >= 2 && x.refills > 0) return false; x.refills++; x.grenades = Math.min(2, x.grenades + 1); return true; },
    };
    const system = new PickupSystem({ ...layout, ...over }, host, opts);
    const add = (slot: number, pos: readonly number[] = [900, 0, 900]): Actor => {
      const a: Actor = { slot, alive: true, pos: [pos[0]!, pos[1]!, pos[2]!], vel: [0, 0, 0], vehicleSlot: -1, weaponId: 'smg', hp: 150, armor: 0, carried: [], overchargeUntilMs: 0, speedUntilMs: 0, jumpPadAtMs: -1e9, grenades: 0, refills: 0 };
      actors.push(a);
      return a;
    };
    const run = (seconds: number, stepMs = 100): void => { for (let t = 0; t < seconds * 1000; t += stepMs) { host.timeMs += stepMs; system.step(stepMs); } };
    return { system, host, actors, lines, add, run };
  }
  const pad = (weapon: string): number => layout.weaponPickups.findIndex(p => p.weapon === weapon);

  it('brings a Tier 1 weapon back after 45 s and a Tier 2 after 75 s', () => {
    const { system, add, run } = rig();
    const awl = pad('awl'), rocket = pad('rocket');
    expect(system.pads[awl]!.state).toBe('ready');
    // Tier 2 is not there at the start of a match.
    expect(system.pads[rocket]!.state).toBe('respawning');
    run(TIER2_FIRST_SEC + 0.2);
    expect(system.pads[rocket]!.state).toBe('ready');
    const a = add(0, layout.weaponPickups[awl]!.pos);
    run(0.1);
    expect(a.carried.map(c => c.weapon)).toEqual(['awl']);
    expect(system.pads[awl]!.state).toBe('respawning');
    a.pos = [...layout.weaponPickups[rocket]!.pos];
    run(0.1);
    expect(a.carried.map(c => c.weapon)).toEqual(['awl', 'rocket']);
    a.pos = [900, 0, 900];
    run(44.5);
    expect(system.pads[awl]!.state).toBe('respawning');
    run(0.6);
    expect(system.pads[awl]!.state).toBe('ready');
    run(29);
    expect(system.pads[rocket]!.state).toBe('respawning');
    run(1.2);
    expect(system.pads[rocket]!.state).toBe('ready');
  });

  it('lands a Tier 3 pod every 120 s, and tells the whole map 15 s before it does', () => {
    const { system, lines, add, run } = rig();
    const pod = layout.weaponPickups.findIndex(p => p.tier === 3);
    expect(ORBITAL_TELEGRAPH_SEC).toBe(15);
    expect(system.pads[pod]).toMatchObject({ state: 'respawning', weapon: 'sabot' });
    run(104.5);
    expect(system.pads[pod]!.state).toBe('respawning');
    expect(lines).toEqual([]);
    run(1);
    // 15 seconds out: the beacon is up and the Council has said so.
    expect(system.pads[pod]!.state).toBe('telegraph');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/ORBITAL DROP: SABOT INBOUND \(1[45]s\)/);
    const told = system.drainChanged().find(p => p.kind === 'orbital' && p.id === pod)!;
    expect(told.state).toBe('telegraph');
    expect(told.timerMs).toBeGreaterThan(13_000);
    expect(told.timerMs).toBeLessThanOrEqual(15_000);
    // A player standing on the beacon gets nothing until it lands.
    const a = add(0, layout.weaponPickups[pod]!.pos);
    run(13);
    expect(a.carried).toEqual([]);
    expect(system.pads[pod]!.state).toBe('telegraph');
    run(2);
    expect(a.carried.map(c => c.weapon)).toEqual(['sabot']);
    expect(lines.some(l => /HAS LANDED/.test(l))).toBe(true);
    // And the next one is 120 s away, announced again at 15.
    expect(system.pads[pod]!.state).toBe('respawning');
    expect(system.pads[pod]!.timerMs).toBeGreaterThan(119_000);
    a.pos = [900, 0, 900];
    run(105.5);
    expect(system.pads[pod]!.state).toBe('telegraph');
    expect(lines.filter(l => /INBOUND/.test(l))).toHaveLength(2);
  });

  it('lets a player carry two power weapons, and swaps the one in hand on request', () => {
    const { system, add, run } = rig({}, { firstSec: { 1: 0, 2: 0, 3: 0 } });
    const a = add(0);
    for (const w of ['awl', 'mgl']) { a.pos = [...layout.weaponPickups[pad(w)]!.pos]; run(0.1); }
    expect(a.carried.map(c => c.weapon)).toEqual(['awl', 'mgl']);
    // A third pad: walking over it does nothing.
    const kiln = pad('kiln');
    a.pos = [...layout.weaponPickups[kiln]!.pos];
    run(0.3);
    expect(a.carried.map(c => c.weapon)).toEqual(['awl', 'mgl']);
    expect(system.pads[kiln]!.state).toBe('ready');
    // Asking for it drops the weapon in hand and takes the new one.
    (a as { weaponId: string }).weaponId = 'mgl';
    expect(system.request(a, 'weapon', kiln)).toBe(true);
    expect(a.carried.map(c => c.weapon)).toEqual(['awl', 'kiln']);
    expect(system.dropped.filter(d => !d.gone).map(d => [d.weapon, d.ammo])).toEqual([['mgl', PVP_WEAPON_STATS.mgl.pvpPickupAmmo]]);
    // The one who dropped it does not scoop it straight back up.
    run(0.5);
    expect(a.carried.map(c => c.weapon)).toEqual(['awl', 'kiln']);
    // Out of reach, a request is refused.
    a.pos = [900, 0, 900];
    expect(system.request(a, 'weapon', pad('stakegun'))).toBe(false);
    expect(system.request(a, 'capsule', 0)).toBe(false);
    expect(system.request(a, 'dropped', 12345)).toBe(false);
  });

  it('drops a dead carrier\'s weapons with the rounds they had left, for 25 s, and an ammo crate never fills one', () => {
    const { system, host, add, run } = rig({}, { firstSec: { 1: 0, 2: 0, 3: 0 } });
    const a = add(0, layout.weaponPickups[pad('rocket')]!.pos);
    run(0.1);
    a.pos = [...layout.weaponPickups[pad('sabot')]!.pos];
    run(0.1);
    // Two rockets fired, one sabot.
    a.carried[0]!.mag = 0; a.carried[0]!.reserve = 2;
    a.carried[1]!.mag = 3; a.carried[1]!.reserve = 0;
    // An ammo crate: it fills the loadout guns (the host's `refillAmmo`) and leaves the power weapons as they are.
    const crate = layout.capsules.findIndex(c => c.kind === 'ammo');
    a.pos = [...layout.capsules[crate]!.pos];
    run(0.1);
    expect(a.refills).toBe(1);
    expect(a.grenades).toBe(1);
    expect(a.carried.map(c => [c.weapon, c.mag + c.reserve])).toEqual([['rocket', 2], ['sabot', 3]]);
    expect(system.capsules[crate]!.state).toBe('respawning');

    a.alive = false;
    const ids = system.dropCarried(a, [10, 0, 10]);
    expect(ids).toHaveLength(2);
    expect(a.carried).toEqual([]);
    const lying = system.drainChanged().filter(p => p.kind === 'dropped');
    expect(lying.map(p => [p.weapon, p.ammo, p.state])).toEqual([['rocket', 2, 'ready'], ['sabot', 3, 'ready']]);
    expect(lying.every(p => p.timerMs === DROPPED_WEAPON_SEC * 1000)).toBe(true);
    expect(DROPPED_WEAPON_SEC).toBe(25);
    // Somebody with one hand free takes one, with what was left in it.
    const b = add(1, [10, 0, 10]);
    b.carried.push({ weapon: 'awl', mag: 5, reserve: 5 });
    run(0.1);
    expect(b.carried.map(c => [c.weapon, c.mag + c.reserve])).toEqual([['awl', 10], ['rocket', 2]]);
    b.pos = [900, 0, 900];
    // The other lies for 25 s and is then gone, and the clients are told once.
    run(24.5);
    expect(system.dropped.filter(d => !d.gone)).toHaveLength(1);
    run(0.6);
    expect(system.dropped.filter(d => !d.gone)).toHaveLength(0);
    const gone = system.drainChanged().filter(p => p.kind === 'dropped');
    expect(gone.some(p => p.weapon === 'sabot' && p.state === 'gone')).toBe(true);
    expect(system.dropped).toHaveLength(0);
    // An empty weapon is not worth dropping.
    const c = add(2);
    c.carried.push({ weapon: 'lance', mag: 0, reserve: 0 });
    expect(system.dropCarried(c)).toEqual([]);
    void host;
  });

  it('gives each capsule what it is for, and has no capsule that slows time', () => {
    const kinds = new Set<string>();
    for (const map of Object.values(PVP_MAP_LAYOUTS)) for (const c of map.capsules) kinds.add(c.kind);
    expect([...kinds].sort()).toEqual(['ammo', 'armor', 'health', 'overcharge', 'speed']);

    const { system, host, add, run } = rig();
    const at = (kind: string): number => layout.capsules.findIndex(c => c.kind === kind);
    const a = add(0);
    // Full health: the pack stays where it is.
    a.pos = [...layout.capsules[at('health')]!.pos];
    run(0.1);
    expect(system.capsules[at('health')]!.state).toBe('ready');
    a.hp = 60;
    run(0.1);
    expect(a.hp).toBe(100);
    expect(system.capsules[at('health')]!.state).toBe('respawning');
    a.pos = [...layout.capsules[at('armor')]!.pos];
    run(0.1);
    expect(a.armor).toBe(50);
    a.pos = [...layout.capsules[at('overcharge')]!.pos];
    run(0.1);
    expect(a.overchargeUntilMs - host.timeMs).toBeCloseTo(15_000, -2);
    a.pos = [...layout.capsules[at('speed')]!.pos];
    run(0.1);
    expect(a.speedUntilMs - host.timeMs).toBeCloseTo(15_000, -2);
    // Health is back after 15 s.
    a.pos = [900, 0, 900];
    run(14.5);
    expect(system.capsules[at('health')]!.state).toBe('respawning');
    run(1);
    expect(system.capsules[at('health')]!.state).toBe('ready');
    // The big ones: Mega Health goes past the top, Heavy Armor to 100.
    const big = rig({ capsules: [{ id: 'mega', pos: [0, 0, 0], kind: 'health', big: true } as never, { id: 'heavy', pos: [5, 0, 0], kind: 'armor', big: true } as never] });
    const m = big.add(0, [0, 0, 0]);
    big.run(0.1);
    expect(m.hp).toBe(250);
    m.pos = [5, 0, 0];
    big.run(0.1);
    expect(m.armor).toBe(100);
  });

  it('throws a player who steps on a jump pad, once a step', () => {
    const map = PVP_MAP_LAYOUTS.spindle!;
    const launches: string[] = [];
    const actors: PickupActor[] = [];
    const host: PickupHost & { timeMs: number } = { timeMs: 0, actors: () => actors, refillAmmo: () => false, announce: () => {}, random: seeded(3), onLaunch: (_a, pad) => { launches.push(pad.id); } };
    const system = new PickupSystem(map, host);
    const jp = map.jumpPads![0]!;
    const a: { -readonly [K in keyof PickupActor]: PickupActor[K] } = { slot: 0, alive: true, pos: [jp.pos[0], jp.pos[1], jp.pos[2]], vel: [0, 0, 0], vehicleSlot: -1, weaponId: 'smg', hp: 150, armor: 0, carried: [], overchargeUntilMs: 0, speedUntilMs: 0, jumpPadAtMs: -1e9 };
    actors.push(a);
    host.timeMs = 1000;
    system.step(33);
    expect(a.vel).toEqual([jp.velocity[0], jp.velocity[1], jp.velocity[2]]);
    expect(a.vel[1]).toBeGreaterThan(10);
    expect(a.jumpPadAtMs).toBe(1000);
    expect(launches).toEqual([jp.id]);
    // Still on it a tick later: not thrown twice.
    a.vel = [0, 0, 0];
    host.timeMs = 1033;
    system.step(33);
    expect(a.vel).toEqual([0, 0, 0]);
    // Off it and on again later: thrown again.
    host.timeMs = 2000;
    system.step(33);
    expect(launches).toHaveLength(2);
    // A player in a vehicle, or dead, is not thrown.
    a.vehicleSlot = 2;
    host.timeMs = 3000;
    system.step(33);
    expect(launches).toHaveLength(2);
  });

  it('holds no starter gun on any pad of any map, and hands out nothing under Instagib', () => {
    const starters = new Set(['smg', 'gimlet', 'harrow', 'shear', 'bodkin', 'flail', 'shotgun', 'thresher', 'deuce', 'billhook', 'rivet', 'judge', 'ultramag', 'autoraffica']);
    for (const map of Object.values(PVP_MAP_LAYOUTS)) for (const p of map.weaponPickups) expect(starters.has(p.weapon), `${map.mapId} ${p.id}`).toBe(false);
    const { system, add, run } = rig({}, { weapons: false });
    expect(system.pads.every(p => p.state === 'gone')).toBe(true);
    const a = add(0, layout.weaponPickups[0]!.pos);
    run(200);
    expect(a.carried).toEqual([]);
    expect(system.all().filter(p => p.kind !== 'capsule').every(p => p.state === 'gone')).toBe(true);
  });
});

// =================================================================================================
// Streaks and brain chips
// =================================================================================================

describe('streaks and brain chips', () => {
  type Actor = { -readonly [K in keyof StreakActor]: StreakActor[K] } & { hp: number };
  function rig(opts: { pure?: boolean; enabled?: boolean; vehicles?: boolean; ffa?: boolean; mechBay?: boolean } = {}) {
    const actors: Actor[] = [];
    const events: StreakEvent[] = [];
    const hurt: { slot: number; amount: number; info: StreakDamage }[] = [];
    const notes: { slot: number; text: string }[] = [];
    const lines: string[] = [];
    const blasts: { center: readonly number[]; radius: number; damage: number; source: string }[] = [];
    const shells: { source: string; origin: readonly number[]; dir: readonly number[] }[] = [];
    const drops: { weapon: string; pos: readonly number[]; armor: number }[] = [];
    const frames: { pos: readonly number[]; team: PvpTeam }[] = [];
    const ended: { team: PvpTeam; slot: number }[] = [];
    const aim = new Map<number, [number, number, number]>();
    const host: StreakHost & { timeMs: number } = {
      timeMs: 0, physics: null, layout: { ...PVP_MAP_LAYOUTS[opts.vehicles === false ? 'killhouse' : 'faultline']! }, bounds: { x0: -170, y0: -14, z0: -110, x1: 170, y1: 140, z1: 110 },
      rules: {
        enabled: opts.enabled !== false, pureKillstreaks: opts.pure === true, ffa: opts.ffa === true, allows: id => id !== 'warthog' || opts.vehicles !== false,
        scoreMult: team => (team === 2 ? 1.25 : 1), facilityHeld: () => opts.mechBay !== false,
      },
      actors: () => actors, actor: slot => actors.find(a => a.slot === slot) ?? null,
      damagePlayer: (slot, amount, info) => { hurt.push({ slot, amount, info }); const a = actors.find(x => x.slot === slot)!; a.hp -= amount; if (a.hp <= 0) a.alive = false; },
      explode: (center, blast) => { blasts.push({ center, radius: blast.radius, damage: blast.damage, source: blast.source }); },
      spawnProjectile: (spec, origin, dir) => { shells.push({ source: spec.source, origin, dir }); },
      dropWeapon: (weapon, _ammo, pos, o) => { drops.push({ weapon, pos, armor: o.armor }); },
      spawnFrame: (pos, _yaw, team) => { frames.push({ pos, team }); return frames.length > 2 ? -1 : 40 + frames.length; },
      aimPoint: slot => aim.get(slot) ?? null,
      event: e => { events.push(e); }, announce: t => { lines.push(t); }, notify: (slot, text) => { notes.push({ slot, text }); },
      endMatch: (team, slot) => { ended.push({ team, slot }); }, random: seeded(11),
    };
    const system = new StreakSystem(host);
    const add = (slot: number, team: PvpTeam, pos: number[], streaks: Actor['loadout']['streaks'] = ['recon_drone', 'airstrike', 'orbital_lance'], chip: Actor['loadout']['brainChip'] = 'sonar'): Actor => {
      const a: Actor = { slot, team, alive: true, pos, yaw: 0, pitch: 0, vehicleSlot: -1, spawnShieldUntilMs: 0, hp: 150, loadout: { streaks, brainChip: chip, pistol: 'rivet', frameLoadout: defaultFrame() } };
      actors.push(a);
      return a;
    };
    const run = (seconds: number, stepMs = 100): void => { for (let t = 0; t < seconds * 1000; t += stepMs) { host.timeMs += stepMs; system.step(stepMs); } };
    return { system, host, actors, events, hurt, notes, lines, blasts, shells, drops, frames, ended, aim, add, run };
  }
  const kinds = (events: StreakEvent[], streak: string): string[] => events.filter(e => e.streak === streak).map(e => e.event);

  it('prices the nine streaks as the balance table does', () => {
    expect(Object.keys(PVP_STREAKS)).toEqual(['recon_drone', 'procurement_pod', 'sentry', 'airstrike', 'warthog', 'distraint_drop', 'orbital_lance', 'ac130', 'tactical_nuke']);
    expect(Object.values(PVP_STREAKS).map(s => s.scoreCost)).toEqual([300, 400, 500, 600, 800, 1000, 1200, 1500, 2500]);
    expect(Object.values(PVP_STREAKS).map(s => s.killCost)).toEqual([3, 4, 5, 6, 8, 10, 12, 15, 25]);
  });

  it('adds up streak score from kills, headshots, assists and captures, and empties it on death', () => {
    const { system, events, add } = rig();
    const a = add(0, 1, [0, 0, 0]);
    system.addScore(0, 'kill');
    system.addScore(0, 'headshot');
    system.addScore(0, 'assist');
    expect(system.progress(0)).toBe(175);
    expect(system.banked(0)).toEqual([]);
    expect(system.addScore(0, 'kill')).toEqual([]);
    // 275, and a kill from the air is worth only 25: exactly 300.
    expect(system.addScore(0, 'aerialKill')).toEqual(['recon_drone']);
    expect(events.at(-1)).toMatchObject({ event: 'earned', streak: 'recon_drone', owner: 0, team: 1 });
    expect(system.addScore(0, 'capture')).toEqual([]);
    expect(system.addScore(0, 'vehicleKill')).toEqual(['airstrike']);
    expect(system.progress(0)).toBe(750);
    system.onDeath(0);
    // The score is gone. What was earned is still theirs to call.
    expect(system.progress(0)).toBe(0);
    expect(system.banked(0)).toEqual(['recon_drone', 'airstrike']);
    // The same streak can be earned again in the next life.
    for (let i = 0; i < 3; i++) system.addScore(0, 'kill');
    expect(events.filter(e => e.event === 'earned' && e.streak === 'recon_drone')).toHaveLength(2);
    // An Uplink's quarter more: Team B's 100 is 125.
    add(1, 2, [0, 0, 0]);
    system.addScore(1, 'kill');
    expect(system.progress(1)).toBe(125);
    void a;
  });

  it('counts only kills under pure killstreaks, and nothing at all with streaks off', () => {
    const pure = rig({ pure: true });
    pure.add(0, 1, [0, 0, 0]);
    pure.system.addScore(0, 'capture');
    pure.system.addScore(0, 'assist');
    pure.system.addScore(0, 'aerialKill');
    expect(pure.system.progress(0)).toBe(0);
    pure.system.addScore(0, 'kill');
    pure.system.addScore(0, 'kill');
    expect(pure.system.banked(0)).toEqual([]);
    expect(pure.system.addScore(0, 'kill')).toEqual(['recon_drone']);
    expect(pure.system.progress(0)).toBe(3);
    pure.system.onDeath(0);
    expect(pure.system.progress(0)).toBe(0);

    const off = rig({ enabled: false });
    off.add(0, 1, [0, 0, 0]);
    for (let i = 0; i < 30; i++) off.system.addScore(0, 'kill');
    expect(off.system.banked(0)).toEqual([]);
    off.system.grant(0, 'recon_drone');
    expect(off.system.request(0, 'recon_drone', [0, 0, 0], 0)).toMatchObject({ ok: false });
    expect(off.notes.at(-1)!.text).toMatch(/streaks are off/);
  });

  it('refuses a streak that was not earned, in the wrong place, or from the dead', () => {
    const { system, events, add } = rig({ vehicles: false });
    const a = add(0, 1, [0, 0, 0], ['recon_drone', 'distraint_drop', 'orbital_lance']);
    expect(system.request(0, 'recon_drone', [0, 0, 0], 0)).toMatchObject({ ok: false, reason: 'it has not been earned.' });
    expect(events.at(-1)).toMatchObject({ event: 'denied', streak: 'recon_drone' });
    system.grant(0, 'distraint_drop');
    // A Frame on a map with no vehicles.
    expect(system.request(0, 'distraint_drop', [0, 0, 0], 0).reason).toMatch(/no vehicles/);
    system.grant(0, 'warthog');
    expect(system.request(0, 'warthog', [0, 0, 0], 0).reason).toMatch(/not permitted/);
    system.grant(0, 'recon_drone');
    a.alive = false;
    expect(system.request(0, 'recon_drone', [0, 0, 0], 0).reason).toMatch(/dead/);
    expect(system.request(9, 'recon_drone', [0, 0, 0], 0).ok).toBe(false);
    // Still banked after every refusal.
    expect(system.banked(0)).toEqual(['distraint_drop', 'warthog', 'recon_drone']);
  });

  it('flies a recon drone for 12 s that the other side can shoot down, and a Signal Jammer hides from', () => {
    const { system, events, add, run } = rig();
    const a = add(0, 1, [0, 0, 0]), enemy = add(1, 2, [30, 0, 0]), hidden = add(2, 2, [60, 0, 0], undefined, 'jammer'), beside = add(3, 2, [60 + JAMMER_COUNTER_RECON_RADIUS_M - 1, 0, 0]);
    system.grant(0, 'recon_drone');
    expect(system.isRevealed(a, enemy.slot)).toBe(false);
    const res = system.request(0, 'recon_drone', [0, 0, 0], 0);
    expect(res.ok).toBe(true);
    run(0.1);
    expect(kinds(events, 'recon_drone')).toEqual(['called', 'active']);
    expect(system.reconActive(1)).toBe(true);
    expect(system.reconActive(2)).toBe(false);
    expect(system.isRevealed(a, enemy.slot)).toBe(true);
    // Its own side is never "revealed" to it, and the dead are not on the radar.
    expect(system.isRevealed(a, a.slot)).toBe(false);
    // The Signal Jammer: its wearer is off the radar, and so is the team mate standing within its reach.
    expect(system.isRevealed(a, hidden.slot)).toBe(true);
    expect(system.activateChip(hidden.slot).ok).toBe(true);
    expect(system.isJammed(hidden.slot)).toBe(true);
    expect(system.jammerOn(hidden.slot)).toBe(true);
    expect(system.isRevealed(a, hidden.slot)).toBe(false);
    expect(system.isJammed(beside.slot)).toBe(true);
    expect(system.jammerOn(beside.slot)).toBe(false);
    expect(system.isRevealed(a, beside.slot)).toBe(false);
    expect(system.isRevealed(a, enemy.slot)).toBe(true);
    // The drone hangs 18 m up, 120 HP. An enemy bullet finds it; a friendly one does not.
    const drone = system.instances[0]!;
    expect(drone.pos[1]).toBe(18);
    expect(system.raycast([0, 0, 0], [0, 1, 0], 50, { slot: 5, team: 1 })).toBeNull();
    const seen = system.raycast([0, 0, 0], [0, 1, 0], 50, { slot: enemy.slot, team: 2 });
    expect(seen).toMatchObject({ id: drone.id });
    expect(seen!.dist).toBeCloseTo(17.2, 1);
    expect(system.damageInstance(drone.id, 100, 'smg')).toBe(false);
    expect(system.damageInstance(drone.id, 30, 'smg')).toBe(true);
    expect(kinds(events, 'recon_drone').at(-1)).toBe('destroyed');
    expect(system.reconActive(1)).toBe(false);
    expect(system.isRevealed(a, enemy.slot)).toBe(false);
    // Left alone, one lasts its 12 s. (The first went down: there is a 20 s wait before another.)
    system.grant(0, 'recon_drone');
    expect(system.request(0, 'recon_drone', [0, 0, 0], 0).reason).toMatch(/cooling down/);
    run(20);
    expect(system.request(0, 'recon_drone', [0, 0, 0], 0).ok).toBe(true);
    run(11.5);
    expect(system.reconActive(1)).toBe(true);
    run(1);
    expect(system.reconActive(1)).toBe(false);
    expect(kinds(events, 'recon_drone').at(-1)).toBe('ended');
  });

  it('drops a Procurement Pod on the marker after 3 s, and a Distraint Frame after 4', () => {
    const { system, events, drops, frames, notes, add, run } = rig();
    add(0, 1, [0, 0, 0], ['procurement_pod', 'distraint_drop', 'orbital_lance']);
    system.grant(0, 'procurement_pod');
    system.request(0, 'procurement_pod', [12, 0, 4], 0);
    run(2.8);
    expect(drops).toEqual([]);
    run(0.4);
    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ pos: [12, 0, 4], armor: 100 });
    expect([...PVP_PICKUP_TIERS[1].weapons, ...PVP_PICKUP_TIERS[2].weapons]).toContain(drops[0]!.weapon);
    expect(kinds(events, 'procurement_pod')).toEqual(['called', 'active', 'ended']);

    system.grant(0, 'distraint_drop');
    system.request(0, 'distraint_drop', [20, 0, 0], 1);
    run(3.8);
    expect(frames).toEqual([]);
    run(0.4);
    expect(frames).toEqual([{ pos: [20, 0, 0], team: 1 }]);
    expect(kinds(events, 'distraint_drop')).toEqual(['called', 'active', 'ended']);
    // No room for a third: the streak comes back to be called again.
    for (let i = 0; i < 2; i++) { run(91); system.grant(0, 'distraint_drop'); system.request(0, 'distraint_drop', [20, 0, 0], 1); run(4.2); }
    expect(frames).toHaveLength(3);
    expect(system.banked(0)).toEqual(['distraint_drop']);
    expect(notes.at(-1)!.text).toMatch(/no room/);
    // Without the Mech Bay, on a map that has one: refused.
    const locked = rig({ mechBay: false });
    locked.add(0, 1, [0, 0, 0]);
    locked.system.grant(0, 'distraint_drop');
    expect(locked.system.request(0, 'distraint_drop', [0, 0, 0], 0).reason).toMatch(/Mech Bay/);
  });

  it('stands a sentry that fires on enemies in reach, and can be destroyed', () => {
    const { system, events, hurt, add, run } = rig();
    add(0, 1, [0, 0, 0], ['sentry', 'airstrike', 'orbital_lance']);
    const near = add(1, 2, [10, 0, 0]), far = add(2, 2, [40, 0, 0]), mate = add(3, 1, [5, 0, 0]), jammed = add(4, 2, [8, 0, 3], undefined, 'jammer');
    system.activateChip(jammed.slot);
    system.grant(0, 'sentry');
    expect(system.request(0, 'sentry', [3, 0, 0], 0).ok).toBe(true);
    const sentry = system.instances.find(i => i.streak === 'sentry')!;
    expect(sentry.pos).toEqual([3, 0, 0]);
    expect(sentry.hp).toBe(500);
    // It takes a moment to come round, then fires ten rounds a second.
    run(0.3);
    expect(hurt).toEqual([]);
    run(1);
    expect(hurt.length).toBeGreaterThan(5);
    expect(hurt.every(h => h.slot === near.slot && h.info.source === 'sentry' && h.info.attacker === 0 && !h.info.aerial)).toBe(true);
    void far; void mate;
    run(2);
    expect(near.alive).toBe(false);
    // The jammer runs out after 7 s: then it is seen too.
    hurt.length = 0;
    run(4.5);
    expect(hurt.some(h => h.slot === jammed.slot)).toBe(true);
    expect(system.damageInstance(sentry.id, 499, 'rocket')).toBe(false);
    expect(system.damageInstance(sentry.id, 1, 'rocket')).toBe(true);
    expect(kinds(events, 'sentry').at(-1)).toBe('destroyed');
    // Placed too far away: it goes down at the caller's feet instead.
    system.grant(0, 'sentry');
    run(31);
    system.request(0, 'sentry', [120, 0, 0], 0);
    expect(system.instances.find(i => i.streak === 'sentry')!.pos).toEqual([0, 0, 0]);
  });

  it('carpets a line with an airstrike after its warning, and strafes a lane with a Warthog', () => {
    const { system, shells, blasts, add, run } = rig();
    add(0, 1, [0, 0, 0], ['recon_drone', 'airstrike', 'orbital_lance']);
    system.grant(0, 'airstrike');
    // Yaw 0 looks down -z: the line of bombs runs along z through the marker.
    system.request(0, 'airstrike', [10, 0, -20], 0);
    run(2.4);
    expect(shells).toEqual([]);
    run(3);
    expect(shells).toHaveLength(8);
    expect(shells.every(s => s.source === 'airstrike' && s.dir[1] === -1 && Math.abs(s.origin[0]! - 10) < 1e-6 && s.origin[1]! > 60)).toBe(true);
    const zs = shells.map(s => s.origin[2]!).sort((x, y) => x - y);
    expect(zs[0]).toBeCloseTo(-20 - 24.5, 3);
    expect(zs[7]).toBeCloseTo(-20 + 24.5, 3);

    system.grant(0, 'warthog');
    system.request(0, 'warthog', [0, 0, 0], Math.PI / 2);
    run(1.9);
    expect(blasts).toEqual([]);
    run(2);
    // About 1.6 s at 60 rounds a second, along x (yaw a quarter turn looks down -x).
    expect(blasts.length).toBeGreaterThan(80);
    expect(blasts.every(b => b.source === 'warthog' && Math.abs(b.center[2]!) < 3 && Math.abs(b.center[0]!) < 40)).toBe(true);
    expect(Math.max(...blasts.map(b => b.center[0]!)) - Math.min(...blasts.map(b => b.center[0]!))).toBeGreaterThan(55);
  });

  it('stands an Orbital Lance pillar for 2.5 s, then burns whoever is under it and follows its caller\'s aim', () => {
    const { system, events, hurt, aim, add, run } = rig();
    add(0, 1, [0, 0, 0]);
    const under = add(1, 2, [50, 0, 0]), clear = add(2, 2, [58, 0, 0]);
    system.grant(0, 'orbital_lance');
    system.request(0, 'orbital_lance', [50, 0, 0], 0);
    expect(PVP_STREAKS.orbital_lance.warningSec).toBe(2.5);
    expect(events.at(-1)).toMatchObject({ event: 'called', streak: 'orbital_lance' });
    expect(events.at(-1)!.durationMs).toBe(8500);
    // Two and a half seconds of warning: nobody is hurt.
    run(2.4);
    expect(hurt).toEqual([]);
    run(0.6);
    expect(hurt.length).toBeGreaterThan(0);
    expect(hurt.every(h => h.slot === under.slot && h.info.source === 'orbital_lance' && h.info.aerial)).toBe(true);
    run(0.2);
    expect(under.alive).toBe(false);
    // The caller looks at the second enemy: the beam walks to them at 5 m/s. 8 m is under two seconds.
    aim.set(0, [58, 0, 0]);
    hurt.length = 0;
    run(0.8);
    expect(hurt).toEqual([]);
    run(1.4);
    expect(hurt.some(h => h.slot === clear.slot)).toBe(true);
    run(4);
    expect(kinds(events, 'orbital_lance').at(-1)).toBe('ended');
    expect(kinds(events, 'orbital_lance').filter(k => k === 'active').length).toBeGreaterThan(10);
  });

  it('flies below the Docket 2 lid, respects tunnel cover and can be shot from the court', async () => {
    const map = await loadPvpMap('sandglass');
    try {
      const { system, host, shells, add, run } = rig();
      Object.assign(host, { physics: map.physics, layout: map.layout, bounds: map.bounds });
      add(0, 1, [0, 0, 36], ['recon_drone', 'airstrike', 'ac130']);
      const enemy = add(1, 2, [-44, 0, 20]); // B tunnels
      system.grant(0, 'ac130');
      expect(system.request(0, 'ac130', [0, 0, 0], 0).ok).toBe(true);
      run(9);
      expect(shells).toHaveLength(0);

      enemy.pos = [0, 0, 36];
      for (let i = 0; i < 260 && !shells.length; i++) run(0.1);
      expect(shells.length).toBeGreaterThan(0);
      const ship = system.instances[0]!;
      const eye = { x: 0, y: 1.2, z: 36 };
      const [x, y, z] = ship.pos;
      expect(map.physics.hasLineOfSight(eye, { x, y, z })).toBe(true);
      const d = Math.hypot(x, y - eye.y, z - eye.z);
      expect(system.raycast([0, eye.y, 36], [x / d, (y - eye.y) / d, (z - eye.z) / d], d, enemy)?.id).toBe(ship.id);
    } finally {
      map.dispose();
    }
  });

  it('circles an AC-130 for 35 s that three Quiver hits bring down, and ends the match with a Tactical Nuke', () => {
    const { system, events, shells, hurt, ended, lines, add, run } = rig();
    add(0, 1, [0, 0, 0], ['recon_drone', 'airstrike', 'ac130']);
    const enemy = add(1, 2, [20, 0, 20]), mate = add(2, 1, [5, 0, 5]);
    system.grant(0, 'ac130');
    system.request(0, 'ac130', [0, 0, 0], 0);
    const ship = system.instances.find(i => i.streak === 'ac130')!;
    expect(ship.hp).toBe(1500);
    expect(ship.pos[1]).toBeGreaterThan(60);
    run(2.9);
    expect(shells).toEqual([]);
    run(8);
    // A 40 mm every 0.8 s and a 105 every 5, each at an enemy it can see.
    expect(shells.length).toBeGreaterThan(8);
    expect(shells.every(s => s.source === 'ac130')).toBe(true);
    for (const s of shells) {
      const t = -s.origin[1]! / s.dir[1]!;
      expect(Math.hypot(s.origin[0]! + s.dir[0]! * t - enemy.pos[0]!, s.origin[2]! + s.dir[2]! * t - enemy.pos[2]!)).toBeLessThan(4);
    }
    // Small arms barely scratch it. A Quiver missile takes a third.
    expect(system.damageInstance(ship.id, 40, 'smg')).toBe(false);
    expect(system.damageInstance(ship.id, 180, 'quiver')).toBe(false);
    expect(system.damageInstance(ship.id, 180, 'quiver')).toBe(false);
    expect(system.damageInstance(ship.id, 180, 'quiver')).toBe(true);
    expect(kinds(events, 'ac130').at(-1)).toBe('destroyed');

    system.grant(0, 'tactical_nuke');
    expect(system.request(0, 'tactical_nuke', [0, 0, 0], 0).ok).toBe(true);
    expect(lines.at(-1)).toMatch(/NOTICE OF SITE LIQUIDATION. 10 seconds/);
    expect(events.at(-1)).toMatchObject({ event: 'called', streak: 'tactical_nuke', durationMs: 10_000 });
    run(9.8);
    expect(ended).toEqual([]);
    hurt.length = 0;
    run(0.4);
    // Ten seconds: the other side is gone and the caller's side has the match.
    expect(ended).toEqual([{ team: 1, slot: 0 }]);
    expect(hurt.map(h => h.slot)).toEqual([enemy.slot]);
    expect(hurt[0]!.amount).toBe(9999);
    expect(mate.alive).toBe(true);
  });

  it('has four brain chips, none of them Focus, and keeps each one\'s cooldown', () => {
    expect(Object.keys(PVP_BRAIN_CHIPS)).toEqual(['sonar', 'thermal', 'kata', 'jammer']);
    expect(Object.keys(PVP_BRAIN_CHIPS)).not.toContain('focus');
    const { system, host, notes, hurt, add, run } = rig();
    const a = add(0, 1, [0, 0, 0], undefined, 'sonar');
    const close = add(1, 2, [0, 0, -20]), out = add(2, 2, [0, 0, -40]), mate = add(3, 1, [3, 0, 0]);
    // Sonar: 35 m, enemies only, each one told they were pinged.
    let res = system.activateChip(0);
    expect(res).toMatchObject({ ok: true, chip: 'sonar', pinged: [close.slot] });
    expect(notes).toEqual([{ slot: close.slot, text: 'SONAR PINGED' }]);
    expect(system.isRevealed(a, close.slot)).toBe(true);
    expect(system.isRevealed(a, out.slot)).toBe(false);
    void mate;
    expect(system.chipReadyInMs(0)).toBe(18_000);
    // Again at once: nothing.
    expect(system.activateChip(0)).toMatchObject({ ok: false, reason: 'cooldown' });
    run(2.6);
    expect(system.isRevealed(a, close.slot)).toBe(false);
    run(15.5);
    expect(system.activateChip(0).ok).toBe(true);

    // Thermal: on and off, no wait.
    const t = add(4, 1, [0, 0, 0], undefined, 'thermal');
    expect(system.thermalOn(t.slot)).toBe(false);
    expect(system.activateChip(t.slot).ok).toBe(true);
    expect(system.thermalOn(t.slot)).toBe(true);
    expect(system.activateChip(t.slot).ok).toBe(true);
    expect(system.thermalOn(t.slot)).toBe(false);

    // Gun Kata: charged, in front, within 14 m. 65 each, 25 s wait.
    const k = add(5, 1, [100, 0, 0], undefined, 'kata');
    const ahead = add(6, 2, [100, 0, -10]), behind = add(7, 2, [100, 0, 10]), beyond = add(8, 2, [100, 0, -20]);
    expect(system.activateChip(k.slot, 0.5)).toMatchObject({ ok: false, reason: 'not charged' });
    hurt.length = 0;
    res = system.activateChip(k.slot, 1);
    expect(res).toMatchObject({ ok: true, chip: 'kata', struck: [ahead.slot] });
    expect(hurt).toHaveLength(1);
    expect(hurt[0]).toMatchObject({ slot: ahead.slot, amount: 65 });
    expect(hurt[0]!.info.source).toBe('rivet');
    void behind; void beyond;
    expect(system.chipReadyInMs(k.slot)).toBe(25_000);

    // Signal Jammer: 7 s on, then 20 s before it can be used again. Sonar does not find its wearer.
    const j = add(9, 2, [0, 0, -10], undefined, 'jammer');
    expect(system.activateChip(j.slot).ok).toBe(true);
    expect(system.chipReadyInMs(j.slot)).toBe(27_000);
    run(18.1);
    host.timeMs += 0;
    const j2 = add(10, 2, [0, 0, -12], undefined, 'jammer');
    system.activateChip(j2.slot);
    notes.length = 0;
    expect(system.activateChip(0).pinged).not.toContain(j2.slot);
    run(7.1);
    expect(system.isJammed(j2.slot)).toBe(false);
    // Dying switches it off.
    const j3 = add(11, 2, [50, 0, 50], undefined, 'jammer');
    system.activateChip(j3.slot);
    system.onDeath(j3.slot);
    expect(system.isJammed(j3.slot)).toBe(false);
  });

  it('treats everyone as an enemy in free-for-all', () => {
    const { system, hurt, ended, add, run } = rig({ ffa: true });
    const a = add(0, 0, [0, 0, 0], ['sentry', 'airstrike', 'tactical_nuke']), b = add(1, 0, [8, 0, 0]);
    expect(system.activateChip(0).pinged).toEqual([b.slot]);
    system.grant(0, 'sentry');
    system.request(0, 'sentry', [1, 0, 0], 0);
    run(1.5);
    expect(hurt.some(h => h.slot === b.slot)).toBe(true);
    expect(hurt.some(h => h.slot === a.slot)).toBe(false);
    system.grant(0, 'tactical_nuke');
    system.request(0, 'tactical_nuke', [0, 0, 0], 0);
    run(10.2);
    expect(ended).toEqual([{ team: 0, slot: 0 }]);
  });
});

// =================================================================================================
// Vehicles
// =================================================================================================

describe('vehicles and Distraint Frames', () => {
  type Actor = { -readonly [K in keyof VehicleActor]: VehicleActor[K] } & { hp: number };
  function rig(mapId = 'frontline', owners: Record<string, PvpTeam> | null = {}) {
    const layout = PVP_MAP_LAYOUTS[mapId]!;
    const actors: Actor[] = [];
    const events: VehicleEvent[] = [];
    const hurt: { slot: number; amount: number; source: string; attacker: number }[] = [];
    const scores: { slot: number; kind: string }[] = [];
    const shots: { vehicle: number; shooter: number; source: string }[] = [];
    const shells: { source: string; vehicle: number }[] = [];
    const blasts: number[] = [];
    const jammers = new Set<number>();
    const host: VehicleHost & { timeMs: number; ffa: boolean } = {
      timeMs: 0, physics: null, layout, bounds: (layout as unknown as { bounds: VehicleHost['bounds'] }).bounds, ffa: false,
      actors: () => actors, actor: slot => actors.find(a => a.slot === slot) ?? null,
      pointOwner: id => (owners === null ? null : owners[id] ?? layout.controlPoints!.find(p => p.id === id)!.initialOwner),
      event: e => { events.push(e); },
      damagePlayer: (slot, amount, hit) => { hurt.push({ slot, amount, source: hit.source, attacker: hit.attacker }); const a = actors.find(x => x.slot === slot)!; a.hp -= amount; if (a.hp <= 0) a.alive = false; },
      explode: (_c, blast) => { blasts.push(blast.radius); },
      fireHitscan: (vehicle, shooter, _o, _d, _r, _s, source) => { shots.push({ vehicle, shooter, source }); },
      spawnProjectile: (spec, _o, _d, _slot, _team, o) => { shells.push({ source: spec.source, vehicle: o.ownerVehicle }); },
      score: (slot, kind) => { scores.push({ slot, kind }); },
      jammerOn: slot => jammers.has(slot),
    };
    const system = new VehicleSystem(host);
    const add = (slot: number, team: PvpTeam, pos: readonly number[]): Actor => {
      const a: Actor = { slot, team, alive: true, pos: [pos[0]!, pos[1]!, pos[2]!], vel: [0, 0, 0], yaw: 0, pitch: 0, buttons: 0, moveX: 0, moveZ: 0, vehicleSlot: -1, vehicleSeat: 0, spawnShieldUntilMs: 0, hp: 150, loadout: { frameLoadout: defaultFrame() } };
      actors.push(a);
      return a;
    };
    const run = (seconds: number, stepMs = 1000 / 30): void => { for (let t = 0; t < seconds * 1000 - 1e-6; t += stepMs) { host.timeMs += stepMs; system.step(stepMs); } };
    const pad = (id: string): number => system.pads.findIndex(p => p.id === id);
    return { system, host, layout, actors, events, hurt, scores, shots, shells, blasts, jammers, owners, add, run, pad };
  }

  it('stands one vehicle on each pad, and none on a map without vehicles', () => {
    const front = rig('frontline');
    expect(front.system.vehicles).toHaveLength(front.layout.vehiclePads!.length);
    expect(front.system.vehicles.length).toBeGreaterThan(SNAPSHOT_VEHICLE_CAP);
    const jackal = front.system.vehicles[front.pad('a_jackal_1')]!;
    expect(jackal).toMatchObject({ kind: 'jackal', team: 0, destroyed: false, hp: 950, maxHp: 950 });
    expect(jackal.seats).toEqual([-1, -1]);
    const frame = front.system.vehicles[front.pad('foundry_frame_1')]!;
    expect(frame).toMatchObject({ kind: 'frame', hp: 1800 });
    expect(frame.seats).toEqual([-1]);
    expect(rig('sandglass').system.vehicles).toEqual([]);
  });

  it('unlocks a pad by the facility it hangs on', () => {
    const { system, owners, add, pad } = rig('frontline');
    // A team's own pad with no link: that team's.
    expect(system.padTeam(pad('a_jackal_1'))).toBe(1);
    expect(system.padTeam(pad('b_jackal_1'))).toBe(2);
    // Nobody holds the Fuel Depot, the Hangar or the Foundry: their pads are dead, and so are the team pads that need them.
    for (const id of ['fuel_aegis', 'hangar_raptor', 'foundry_frame_1', 'a_bastion_fuel', 'b_aegis_fuel']) expect(system.padTeam(pad(id)), id).toBe('none');
    // A neutral pad with no link is anybody's.
    expect(system.padTeam(pad('bridge_moto_north'))).toBe('any');
    const a = add(0, 1, system.pads[pad('fuel_aegis')]!.pos), b = add(1, 2, system.pads[pad('fuel_aegis')]!.pos);
    const tank = system.vehicles[pad('fuel_aegis')]!;
    expect(system.whyNot(a, tank)).toMatch(/facility is not held/);
    expect(system.enter(a.slot, tank.id)).toBe(-1);
    // Team A takes the Fuel Depot: its tanks are Team A's, and the base pad that needed it wakes up.
    owners!.fuel_depot = 1;
    expect(system.padTeam(pad('fuel_aegis'))).toBe(1);
    expect(system.padTeam(pad('a_bastion_fuel'))).toBe(1);
    expect(system.padTeam(pad('b_aegis_fuel'))).toBe('none');
    expect(system.whyNot(b, tank)).toMatch(/other team/);
    expect(system.enter(a.slot, tank.id)).toBe(0);
    // The Mech Bay's Frames go to whoever holds the Foundry; the jets to whoever holds the Hangar.
    owners!.foundry = 2;
    owners!.hangar_bay = 2;
    expect(system.padTeam(pad('foundry_frame_1'))).toBe(2);
    expect(system.padTeam(pad('hangar_raptor'))).toBe(2);
    // In a mode that does not rule the points, nothing is locked.
    const free = rig('frontline', null);
    expect(free.system.padTeam(free.pad('fuel_aegis'))).toBe('any');
    expect(free.system.padTeam(free.pad('a_bastion_fuel'))).toBe(1);
    // Endless War has the same lock on its own points.
    const war = rig('endless_war');
    expect(war.system.padTeam(war.pad('a_bastion'))).toBe('none');
    war.owners!.south_road = 1;
    expect(war.system.padTeam(war.pad('a_bastion'))).toBe(1);
    expect(war.system.padTeam(war.pad('quad_south'))).toBe(1);
  });

  it('seats a crew of one team only, and lets an empty vehicle that has been driven be stolen', () => {
    const { system, events, add, pad } = rig('frontline');
    const at = system.pads[pad('a_jackal_1')]!.pos;
    const driver = add(0, 1, at), gunner = add(1, 1, at), enemy = add(2, 2, at), third = add(3, 1, at), far = add(4, 1, [at[0] + 40, 0, at[2]]);
    const jackal = system.vehicles[pad('a_jackal_1')]!;
    // The other team cannot take Team A's pad.
    expect(system.enter(enemy.slot, jackal.id)).toBe(-1);
    expect(system.whyNot(far, jackal)).toBe('too far');
    expect(system.enter(driver.slot, jackal.id)).toBe(0);
    expect([driver.vehicleSlot, driver.vehicleSeat, jackal.team]).toEqual([jackal.id, 0, 1]);
    // A team mate takes the gun; an enemy cannot take an open seat; a third finds it full.
    expect(system.enter(gunner.slot, jackal.id, 1)).toBe(1);
    expect(system.whyNot(enemy, jackal)).toBe('enemy crew');
    expect(system.enter(enemy.slot, jackal.id)).toBe(-1);
    expect(system.whyNot(third, jackal)).toBe('full');
    expect(events.filter(e => e.event === 'enter').map(e => [e.slot, e.seat])).toEqual([[0, 0], [1, 1]]);
    // Seats can be swapped only into an empty one.
    expect(system.changeSeat(gunner.slot, 0)).toBe(false);
    expect(system.exit(driver.slot)).toBe(true);
    expect(driver.vehicleSlot).toBe(-1);
    expect(Math.hypot(driver.pos[0]! - jackal.pos[0], driver.pos[2]! - jackal.pos[2])).toBeGreaterThan(2);
    expect(system.changeSeat(gunner.slot, 0)).toBe(true);
    expect(jackal.seats).toEqual([gunner.slot, -1]);
    system.exit(gunner.slot);
    // Empty now, and it has been used: anybody's.
    expect(system.whyNot(enemy, jackal)).toBeNull();
    expect(system.enter(enemy.slot, jackal.id)).toBe(0);
    expect(jackal.team).toBe(2);
    expect(system.exit(far.slot)).toBe(false);
  });

  it('pries a crew out of an armored vehicle after a 1.2 s hold, at once off a quad, and with the Gaff from a distance', () => {
    const { system, host, events, add, run, pad } = rig('frontline', null);
    const tankAt = system.pads[pad('a_aegis')]!.pos;
    const driver = add(0, 1, tankAt), thief = add(1, 2, [tankAt[0] + 3, 0, tankAt[2]]);
    const tank = system.vehicles[pad('a_aegis')]!;
    system.enter(driver.slot, tank.id);
    expect(system.requestHijack(thief.slot, tank.id)).toBe('started');
    // Lets go of [E] half way: nothing.
    thief.buttons = PVP_BUTTON.use;
    run(0.6);
    thief.buttons = 0;
    run(0.2);
    expect(tank.hijack).toBeNull();
    expect(tank.seats[0]).toBe(driver.slot);
    // Held all the way.
    expect(system.requestHijack(thief.slot, tank.id)).toBe('started');
    thief.buttons = PVP_BUTTON.use;
    run(1.1);
    expect(tank.seats[0]).toBe(driver.slot);
    run(0.2);
    expect(tank.seats[0]).toBe(thief.slot);
    expect(tank.team).toBe(2);
    expect(driver.vehicleSlot).toBe(-1);
    expect(driver.alive).toBe(true);
    expect(events.at(-1)).toMatchObject({ event: 'hijack', slot: thief.slot });
    // A team mate's vehicle is not hijacked.
    const mate = add(2, 2, [tank.pos[0] + 3, 0, tank.pos[2]]);
    expect(system.requestHijack(mate.slot, tank.id)).toBe('no');

    // A quad is open: no hold.
    const quadAt = system.pads[pad('a_quad')]!.pos;
    const rider = add(3, 1, quadAt), grabber = add(4, 2, [quadAt[0] + 2, 0, quadAt[2]]);
    const quad = system.vehicles[pad('a_quad')]!;
    system.enter(rider.slot, quad.id);
    expect(system.requestHijack(grabber.slot, quad.id)).toBe('done');
    expect(quad.seats[0]).toBe(grabber.slot);

    // The Gaff: from 30 m, straight into the driver's seat.
    const jeepAt = system.pads[pad('b_jackal_1')]!.pos;
    const jeepDriver = add(5, 2, jeepAt), harpooner = add(6, 1, [jeepAt[0] + 30, 0, jeepAt[2]]);
    const jeep = system.vehicles[pad('b_jackal_1')]!;
    system.enter(jeepDriver.slot, jeep.id);
    expect(system.gaffed(harpooner.slot, jeep.id)).toBe(true);
    expect(jeep.seats[0]).toBe(harpooner.slot);
    expect(jeepDriver.vehicleSlot).toBe(-1);
    expect(system.gaffed(jeepDriver.slot, jeep.id)).toBe(true);
    void host;
  });

  it('takes more from behind than from the front, blows up with its crew aboard, and is back on its pad after the pad\'s time', () => {
    const { system, events, hurt, scores, blasts, add, run, pad } = rig('frontline', null);
    const at = system.pads[pad('a_aegis')]!.pos;
    const driver = add(0, 1, at), gunner = add(1, 1, at), enemy = add(2, 2, [at[0], 0, at[2] + 50]), mate = add(3, 1, [at[0], 0, at[2] + 60]);
    const tank = system.vehicles[pad('a_aegis')]!;
    system.enter(driver.slot, tank.id);
    system.enter(gunner.slot, tank.id, 1);
    const def = system.def(tank)!;
    const f = aimDir(tank.yaw, 0);
    const hit = (dir: [number, number, number], attacker = enemy.slot): number => {
      const before = tank.hp;
      system.damage(tank.id, 100, { attacker, source: 'rocket', point: [0, 0, 0], dir, armorPiercing: false });
      return before - tank.hp;
    };
    // A round travelling against the nose meets the front; one travelling with it, the rear.
    expect(hit([-f[0], 0, -f[2]])).toBeCloseTo(100 * def.armor.front, 6);
    expect(hit([f[0], 0, f[2]])).toBeCloseTo(100 * def.armor.rear, 6);
    expect(hit([-f[2], 0, f[0]])).toBeCloseTo(100 * def.armor.side, 6);
    expect(def.armor.rear).toBeGreaterThan(def.armor.front);
    // Its own side cannot hurt it.
    expect(hit([f[0], 0, f[2]], mate.slot)).toBe(0);
    expect(system.damage(tank.id, 1e6, { attacker: enemy.slot, source: 'rocket', point: [0, 0, 0], dir: [f[0], 0, f[2]], armorPiercing: false })).toBe(true);
    expect(tank.destroyed).toBe(true);
    // The crew dies with it, to the one who destroyed it; the blast goes off; the kill is scored.
    expect(hurt.filter(h => h.amount === 9999).map(h => [h.slot, h.attacker, h.source])).toEqual([[driver.slot, enemy.slot, 'rocket'], [gunner.slot, enemy.slot, 'rocket']]);
    expect(driver.vehicleSlot).toBe(-1);
    expect(blasts).toHaveLength(1);
    expect(scores).toEqual([{ slot: enemy.slot, kind: 'vehicleKill' }]);
    expect(events.filter(e => e.vehicle === tank.id).map(e => e.event).slice(-2)).toEqual(['destroy', 'respawn_timer']);
    expect(events.at(-1)!.timerMs).toBe(75_000);
    // 75 s for a tank.
    run(74);
    expect(tank.destroyed).toBe(true);
    run(1.2);
    expect(tank).toMatchObject({ destroyed: false, hp: tank.maxHp, team: 0 });
    expect(tank.pos).toEqual([at[0], at[1], at[2]]);
    expect(events.at(-1)).toMatchObject({ event: 'spawn', vehicle: tank.id });
  });

  it('drives where its driver steers, fires its guns for whoever holds the trigger, and runs people over', () => {
    const { system, hurt, shots, shells, add, run, pad } = rig('frontline', null);
    const at = system.pads[pad('a_jackal_1')]!.pos;
    const driver = add(0, 1, at), gunner = add(1, 1, at);
    const jackal = system.vehicles[pad('a_jackal_1')]!;
    system.enter(driver.slot, jackal.id);
    system.enter(gunner.slot, jackal.id, 1);
    const f = aimDir(jackal.yaw, 0);
    // An enemy standing 12 m down the road.
    const victim = add(2, 2, [at[0] + f[0] * 12, 0, at[2] + f[2] * 12]);
    driver.moveZ = 1;
    run(2);
    const gone = Math.hypot(jackal.pos[0] - at[0], jackal.pos[2] - at[2]);
    expect(gone).toBeGreaterThan(20);
    expect(jackal.speed).toBeGreaterThan(20);
    expect(jackal.speed).toBeLessThanOrEqual(system.def(jackal)!.maxSpeed + 1e-6);
    // It went the way its nose points, and its crew went with it.
    expect((jackal.pos[0] - at[0]) * f[0] + (jackal.pos[2] - at[2]) * f[2]).toBeCloseTo(gone, 3);
    expect(driver.pos[0]).toBe(jackal.pos[0]);
    expect(gunner.pos[2]).toBe(jackal.pos[2]);
    expect(hurt.filter(h => h.slot === victim.slot && h.source === 'roadkill' && h.attacker === driver.slot)).toHaveLength(1);
    // Steering turns it; letting go stops it.
    const yaw = jackal.yaw;
    driver.moveX = 1;
    run(0.5);
    expect(jackal.yaw).not.toBeCloseTo(yaw, 2);
    driver.moveX = 0; driver.moveZ = 0;
    run(3);
    expect(Math.abs(jackal.speed)).toBeLessThan(0.01);
    // The driver's bumper guns and the gunner's turret, each on its own trigger.
    driver.buttons = PVP_BUTTON.fire;
    gunner.buttons = PVP_BUTTON.fire;
    run(1);
    expect(shots.filter(s => s.shooter === driver.slot && s.source === 'vehicle_mg').length).toBeGreaterThan(8);
    expect(shots.filter(s => s.shooter === gunner.slot && s.source === 'vehicle_hmg').length).toBeGreaterThan(3);
    // The gunner's right button is the optic; the grenade launcher is on the trigger while R is held.
    expect(shells).toEqual([]);
    gunner.buttons = PVP_BUTTON.fire | PVP_BUTTON.reload;
    run(1);
    expect(shells.some(s => s.source === 'vehicle_agl' && s.vehicle === jackal.id)).toBe(true);
    // Left empty away from its pad, the pad takes it back after 45 s.
    driver.buttons = gunner.buttons = 0;
    system.exit(driver.slot);
    system.exit(gunner.slot);
    run(44);
    expect(Math.hypot(jackal.pos[0] - at[0], jackal.pos[2] - at[2])).toBeGreaterThan(6);
    run(1.5);
    expect(jackal.pos).toEqual([at[0], at[1], at[2]]);
  });

  it('flies a helicopter up on the jump key, and base AA shoots down an aircraft unless its pilot is jammed', () => {
    const { system, layout, jammers, add, run, pad } = rig('frontline', null);
    const at = system.pads[pad('b_kestrel')]!.pos;
    const pilot = add(0, 2, at);
    const heli = system.vehicles[pad('b_kestrel')]!;
    expect(system.enter(pilot.slot, heli.id)).toBe(0);
    pilot.buttons = PVP_BUTTON.jump;
    run(3);
    expect(heli.pos[1]).toBeGreaterThan(at[1] + 8);
    expect(heli.airborne).toBe(true);
    // Flown over Team A's flak with the jammer on: not seen.
    const flak = layout.aaTurrets!.find(t => t.team === 1)!;
    heli.pos[0] = flak.pos[0]; heli.pos[2] = flak.pos[2] + 40; heli.pos[1] = 60;
    pilot.buttons = 0;
    jammers.add(pilot.slot);
    const full = heli.hp;
    run(2);
    expect(heli.hp).toBe(full);
    jammers.clear();
    run(2);
    expect(heli.hp).toBeLessThan(full - 100);
    // Its own team's flak never fires on it.
    const own = layout.aaTurrets!.find(t => t.team === 2)!;
    heli.pos[0] = own.pos[0]; heli.pos[2] = own.pos[2] + 40; heli.pos[1] = 60;
    const now = heli.hp;
    run(1);
    expect(heli.hp).toBe(now);
  });

  it('boosts across the sight and interrupts both arms during a PvP armor break', () => {
    const { system, add, run, shots, shells } = rig('frontline', null);
    const id = system.spawnFrame([100, 0, 0], 0, 1, 0, defaultFrame());
    const frame = system.get(id)!;
    const pilot = add(0, 1, [101, 0, 0]), enemy = add(1, 2, [100, 0, -60]);
    system.enter(pilot.slot, id);
    pilot.buttons = PVP_BUTTON.dash;
    pilot.moveX = 1;
    run(0.2);
    expect(frame.pos[0]).toBeGreaterThan(104);
    expect(frame.boosting).toBe(true);
    const hit = () => system.damage(id, 220, { attacker: enemy.slot, source: 'frame_heavy', point: [0, 0, 0], dir: [0, 0, 1], armorPiercing: true });
    hit();
    expect(frame.maxHp - frame.hp).toBeCloseTo(220 * 0.78);
    hit(); hit();
    expect(frame.boosting).toBe(false);
    expect(frame.duel?.balance.stagger).toBeGreaterThan(0);
    const before = frame.hp;
    hit();
    expect(before - frame.hp).toBeCloseTo(220 * 1.45);
    pilot.buttons |= PVP_BUTTON.fire | PVP_BUTTON.alt;
    run(0.5);
    expect(shots.length + shells.length).toBe(0);
    expect(frame.pos[2]).toBeGreaterThan(0);
    run(0.4);
    expect(shots.length + shells.length).toBeGreaterThan(1);
    expect(frame.duel?.balance.stagger).toBe(0);
  });

  it('drops a Frame a streak called, which fights with its arms and is worth more to destroy', () => {
    const { system, events, shots, shells, scores, add, run } = rig('frontline', null);
    const id = system.spawnFrame([100, 0, 0], 0, 1, 0, defaultFrame());
    expect(id).toBeGreaterThanOrEqual(system.pads.length);
    const frame = system.get(id)!;
    expect(frame).toMatchObject({ kind: 'frame', team: 1, hp: 1800, padIndex: -1 });
    expect(events.at(-1)).toMatchObject({ event: 'spawn', kind: 'frame', vehicle: id });
    const pilot = add(0, 1, [101, 0, 0]), enemy = add(1, 2, [100, 0, -60]);
    expect(system.enter(pilot.slot, id)).toBe(0);
    pilot.buttons = PVP_BUTTON.fire | PVP_BUTTON.alt;
    pilot.moveZ = 1;
    run(2);
    expect(shots.length + shells.length).toBeGreaterThan(2);
    expect(frame.pos[2]).toBeLessThan(-10);
    system.damage(id, 5000, { attacker: enemy.slot, source: 'lance', point: [0, 0, 0], dir: [0, 0, 1], armorPiercing: true });
    expect(scores).toEqual([{ slot: enemy.slot, kind: 'mechKill' }]);
    expect(pilot.alive).toBe(false);
    // No pad to go back to: the wreck is cleared.
    run(9);
    expect(system.get(id)).toBeNull();
    // Only so many at once.
    let made = 0;
    for (let i = 0; i < 20; i++) if (system.spawnFrame([0, 0, i * 5], 0, 1, 0, defaultFrame()) >= 0) made++;
    expect(made).toBe(12);
  });

  it('sends a client the vehicles that matter to it, and never more than eight', () => {
    const { system, add, run, pad } = rig('frontline', null);
    const total = system.vehicles.length;
    expect(total).toBe(26);
    const out: ReturnType<VehicleSystem['all']> = [];
    const at = system.pads[pad('a_jackal_1')]!.pos;
    const viewer = add(0, 1, at), other = add(1, 2, system.pads[pad('b_aegis')]!.pos);
    system.enter(viewer.slot, system.vehicles[pad('a_jackal_1')]!.id);
    system.enter(other.slot, system.vehicles[pad('b_aegis')]!.id);
    other.moveZ = 1;
    run(1);
    const seen = new Set<number>();
    const rounds = 40;
    for (let i = 0; i < rounds; i++) {
      system.select(viewer.pos, viewer.vehicleSlot, 8, out);
      expect(out.length).toBeLessThanOrEqual(SNAPSHOT_VEHICLE_CAP);
      // Its own first, the other one that is moving next, however far away.
      expect(out[0]!.id).toBe(viewer.vehicleSlot);
      expect(out.map(v => v.id)).toContain(other.vehicleSlot);
      for (const v of out) seen.add(v.id);
      system.nextSnapshot();
    }
    // Every parked vehicle had its turn within two seconds of snapshots.
    expect(seen.size).toBe(total);
    // With room for three, it is three; with room for none, none.
    expect(system.select(viewer.pos, viewer.vehicleSlot, 3, out)).toHaveLength(3);
    expect(out[0]!.id).toBe(viewer.vehicleSlot);
    expect(system.select(viewer.pos, viewer.vehicleSlot, 0, out)).toHaveLength(0);
    expect(system.all()).toHaveLength(total);
    // A map with eight or fewer sends them all.
    const small = rig('holdfast', null);
    expect(small.system.vehicles).toHaveLength(8);
    expect(small.system.select([0, 0, 0], -1, 8, out)).toHaveLength(8);
  });

  it('is hit by a ray that meets its hull, and felt by a blast beside it', () => {
    const { system, pad } = rig('frontline', null);
    const tank = system.vehicles[pad('a_aegis')]!;
    const up: [number, number, number] = [tank.pos[0], tank.pos[1] + 30, tank.pos[2]];
    const down = system.raycast(up, [0, -1, 0], 100);
    expect(down).toMatchObject({ id: tank.id });
    expect(down!.dist).toBeCloseTo(30 - tank.halfHeight * 2, 3);
    expect(system.raycast(up, [0, -1, 0], 100, tank.id)?.id).not.toBe(tank.id);
    expect(system.raycast(up, [0, 1, 0], 100)).toBeNull();
    expect(system.near([tank.pos[0] + 6, tank.pos[1] + 1, tank.pos[2]], 8).map(v => v.id)).toContain(tank.id);
    expect(system.near([tank.pos[0] + 60, 0, tank.pos[2] + 300], 8)).toEqual([]);
  });
});

// =================================================================================================
// Bots
// =================================================================================================

describe('bots', () => {
  it('wants enough bots to reach the floor, and none once people fill it', () => {
    expect(botsWanted(8, 0, 16)).toBe(8);
    expect(botsWanted(8, 3, 16)).toBe(5);
    expect(botsWanted(8, 8, 16)).toBe(0);
    expect(botsWanted(8, 12, 16)).toBe(0);
    expect(botsWanted(16, 14, 16)).toBe(2);
    expect(botsWanted(32, 0, 12)).toBe(12);
    expect(botsWanted(0, 0, 16)).toBe(0);
  });

  it('builds a graph of a map\'s floor joined by walkable lines, and finds a way across it', async () => {
    const map = await loadPvpMap('sandglass');
    try {
      const nav = new BotNav(map.layout, map.physics, map.killY, map.bounds);
      // The layout's own places and a grid over the floor, a few metres apart.
      expect(nav.nodes.length).toBeGreaterThan(400);
      expect(nav.spacing).toBeGreaterThanOrEqual(3.5);
      expect(nav.spacing).toBeLessThan(6);
      expect(nav.edges.reduce((n, e) => n + e.length, 0)).toBeGreaterThan(2000);
      expect(nav.buildMs).toBeLessThan(15_000);
      // A line across open floor can be walked; one through a wall cannot, nor one that ends below the kill line.
      expect(walkable(map.physics, [-16, 0, -36], [-18, 0, -18])).toBe(true);
      expect(walkable(map.physics, [-16, 0, -36], [-16, 0, -46])).toBe(false);
      expect(walkable(map.physics, [-16, 0, -36], [-18, 0, -18], 90, 0.5)).toBe(false);
      // From one team's spawn to the other's: a chain of places, each a walk from the last.
      const from = map.layout.spawnsA[0]!.pos, to = map.layout.spawnsB[0]!.pos;
      expect(walkable(map.physics, from, to, 200)).toBe(false);
      const path = nav.path(from, to);
      expect(path.length).toBeGreaterThan(4);
      expect(path.at(-1)).toEqual([to[0], to[1], to[2]]);
      expect(walkable(map.physics, from, path[0]!, 60), 'first leg').toBe(true);
      for (let i = 1; i < path.length - 1; i++) expect(walkable(map.physics, path[i - 1]!, path[i]!, 60), `leg ${i}`).toBe(true);
      // Every objective of the map has a way to it from a spawn.
      for (const target of [...map.layout.controlPoints!.map(c => c.pos), ...map.layout.bombSites!.map(b => b.pos)]) {
        const route = nav.path(from, target);
        expect(route.at(-1), `to ${target.join(',')}`).toEqual([target[0], target[1], target[2]]);
        // Either it is a straight walk, or there are places to walk through on the way.
        expect(route.length > 1 || walkable(map.physics, from, target, 200), `to ${target.join(',')}`).toBe(true);
      }
    } finally {
      map.dispose();
    }
  });

  it('knows the way on the big maps and up a tower by its jump pads', async () => {
    for (const id of ['frontline', 'holdfast']) {
      const map = await loadPvpMap(id);
      const nav = new BotNav(map.layout, map.physics, map.killY, map.bounds);
      const from = map.layout.spawnsA[0]!.pos;
      // Out of the base and to every point of the map, and to the other team's base.
      for (const c of map.layout.controlPoints!) expect(nav.path(from, c.pos).length, `${id} ${c.id}`).toBeGreaterThan(2);
      expect(nav.path(from, map.layout.spawnsB[0]!.pos).length, `${id} enemy base`).toBeGreaterThan(4);
      map.dispose();
    }
    const tower = await loadPvpMap('spindle');
    const nav = new BotNav(tower.layout, tower.physics, tower.killY, tower.bounds);
    expect(tower.killY).toBe(-7);
    expect(nav.padNodes.size).toBeGreaterThan(0);
    // No leg of a route crosses a pad by accident: a leg either keeps clear of them all, or starts or ends on one.
    const onPad = (p: readonly number[]): boolean => tower.layout.jumpPads!.some(j => Math.hypot(j.pos[0] - p[0]!, j.pos[2] - p[2]!) < 0.6 && Math.abs(j.pos[1] - p[1]!) < 2);
    const ground = nav.path(tower.layout.spawnsA[0]!.pos, tower.layout.flagSpawns!.b);
    expect(ground.length).toBeGreaterThan(3);
    for (let i = 1; i < ground.length; i++) expect(nav.clearOfPads(ground[i - 1]!, ground[i]!) || onPad(ground[i - 1]!) || onPad(ground[i]!), `leg ${i}`).toBe(true);
    // A point on an upper deck is reached by one: the route steps on to a pad and is next somewhere higher.
    const high = tower.layout.controlPoints!.filter(c => c.pos[1] > 6);
    expect(high.length).toBeGreaterThan(0);
    const reached = high.filter(c => {
      const route = nav.path(tower.layout.spawnsA[0]!.pos, c.pos);
      return route.some((p, i) => i > 0 && p[1] - route[i - 1]![1] > 4 && tower.layout.jumpPads!.some(j => Math.hypot(j.pos[0] - route[i - 1]![0], j.pos[2] - route[i - 1]![2]) < 0.6));
    });
    expect(reached.length).toBeGreaterThan(0);
    tower.dispose();
  });
});

// =================================================================================================
// The world, stepped by hand
// =================================================================================================

/** A connection that is a list: what the world sent, decoded. */
class Wire implements ClientLink {
  static next = 1000;
  readonly id = Wire.next++;
  readonly got: S2CMessage[] = [];
  closed: number | null = null;
  bytes = 0;
  constructor(private readonly world: PvpServerWorld, name: string) {
    world.connect(this);
    this.send2({ op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name, build: '', password: '', token: '' });
  }
  send(data: Uint8Array): boolean {
    this.bytes += data.byteLength;
    const m = decodeS2C(data);
    if (!m) throw new Error('the server sent a frame its own codec cannot read');
    this.got.push(m);
    return true;
  }
  close(code?: number): void { this.closed = code ?? 1000; }
  send2(msg: C2SMessage): void { this.world.receive(this.id, encodeC2S(msg)); }
  of<K extends S2COp>(op: K): Extract<S2CMessage, { op: K }>[] {
    return this.got.filter((m): m is Extract<S2CMessage, { op: K }> => m.op === op);
  }
  get slot(): number { return this.of(S2C_WELCOME)[0]?.slot ?? -1; }
  get player(): ServerPlayer { return this.world.players[this.slot]!; }
}

describe('the world, stepped by hand', () => {
  const worlds: PvpServerWorld[] = [];
  async function make(over: Parameters<typeof makeConfig>[0] = {}): Promise<PvpServerWorld> {
    const world = await PvpServerWorld.create(makeConfig({ mapId: 'sandglass', modeId: 'tdm', modeOptions: { warmupSec: 0 }, ...over }), { random: seeded(5) });
    worlds.push(world);
    return world;
  }
  const steps = (world: PvpServerWorld, seconds: number): void => { for (let i = 0; i < Math.round(seconds * world.config.tickRate); i++) world.step(); };
  /** Joins with three stock guns and no mods, so a test can count damage in whole bullets. Sent before the first spawn. */
  const stock = (world: PvpServerWorld, name: string): Wire => {
    const w = new Wire(world, name);
    w.send2({ op: C2S_LOADOUT_SET, preset: 0, loadout: { ...defaultPvpLoadout(), rifle: 'smg', rifleMods: [], shotgun: 'shotgun', shotgunMods: [], pistol: 'rivet', pistolMods: [], implants: [] } });
    return w;
  };
  afterAll(async () => { await Promise.all(worlds.map(w => w.close())); });

  it('ticks 30 times a second and sends 20 snapshots a second', async () => {
    const world = await make();
    const a = new Wire(world, 'ONE');
    expect(world.tickMs).toBeCloseTo(33.333, 2);
    steps(world, 3);
    expect(world.tick).toBe(90);
    expect(world.timeMs).toBeCloseTo(3000, 3);
    const snaps = a.of(S2C_SNAPSHOT);
    expect(snaps.length).toBe(60);
    expect(snaps.at(-1)!.tick).toBe(90);
    expect(snaps.at(-1)!.timeMs).toBe(3000);
    // The server's clock never runs faster or slower than its ticks.
    expect(world.clockMs()).toBeGreaterThanOrEqual(3000);
    expect(world.clockMs()).toBeLessThanOrEqual(3000 + world.tickMs);
    expect(world.counters.exceptions).toBe(0);
  });

  it.each([30, 60])('rewinds the recorded slide from the fire tick at %i Hz and fires from the sliding eye', async tickRate => {
    const world = await make({ tickRate });
    const a = stock(world, 'ONE'), b = stock(world, 'TWO');
    steps(world, SPAWN_SHIELD_SEC + 0.6);
    const pa = a.player, pb = b.player;
    pa.pos = [-16, 0, -36];
    pa.flags = pb.flags = PVP_PLAYER_FLAG.slide | PVP_PLAYER_FLAG.crouch;
    pb.pos = [-16.58, 0, -27];
    pb.yaw = Math.PI / 2;
    steps(world, 0.2);
    // B's head lined up with A's eye 100 ms before the snapshot, then B got up and moved.
    pb.pos[0] += 1;
    pb.yaw = 0;
    pb.flags = 0;
    steps(world, PVP_INTERP_DELAY_MS / 1000);
    const tick = world.tick;
    steps(world, 0.1);
    // A far-off origin forces the authoritative eye. Neither the crouch eye nor the standing eye hits this head.
    a.send2({ op: C2S_FIRE, seq: 11, tick, weaponId: 'smg', origin: [0, 0, 0], dir: [0, 0, 1], pelletSeed: 1, alt: false, charge: 0 });
    expect(a.of(S2C_HIT_CONFIRM).at(-1)).toMatchObject({ seq: 11, victim: pb.slot, zone: 'head' });
  });

  it('fills up with bots, and they give their seats to people', async () => {
    const world = await make({ bots: 6, maxPlayers: 8 });
    steps(world, 1.2);
    expect(world.botCount).toBe(6);
    expect(world.roster().filter(p => p.team === 1)).toHaveLength(3);
    expect(world.roster().filter(p => p.team === 2)).toHaveLength(3);
    expect(world.getServerInfo()).toMatchObject({ players: 6, bots: 6, mutators: ['bot_backfill'] });
    const people = [new Wire(world, 'ONE'), new Wire(world, 'TWO'), new Wire(world, 'THREE')];
    steps(world, 0.1);
    // Six seats' worth: three people, three bots.
    expect([world.humanCount, world.botCount]).toEqual([3, 3]);
    for (const n of ['FOUR', 'FIVE', 'SIX', 'SEVEN']) people.push(new Wire(world, n));
    steps(world, 0.1);
    expect([world.humanCount, world.botCount]).toEqual([7, 0]);
    // A full house of people and bots: the next person in still gets a seat, at a bot's cost.
    world.setBots(8);
    expect([world.humanCount, world.botCount]).toEqual([7, 1]);
    const eighth = new Wire(world, 'EIGHT');
    expect(eighth.slot).toBeGreaterThanOrEqual(0);
    expect([world.humanCount, world.botCount]).toEqual([8, 0]);
    expect(new Wire(world, 'NINE').of(S2C_ERROR)[0]).toMatchObject({ code: 'server_full' });
    // People leave: the bots come back.
    world.disconnect(people[0]!.id);
    world.disconnect(people[1]!.id);
    steps(world, 1.1);
    expect([world.humanCount, world.botCount]).toEqual([6, 2]);
    // Their flag in a snapshot says what they are.
    const snap = eighth.of(S2C_SNAPSHOT).at(-1)!;
    const bots = world.roster().filter(p => p.bot).map(p => p.slot);
    for (const r of snap.players) expect((r.flags & PVP_PLAYER_FLAG.bot) !== 0).toBe(bots.includes(r.slot));
  });

  it('lets bots find each other and fight a whole match of Team Deathmatch', async () => {
    const world = await make({ bots: 8, maxPlayers: 8, modeOptions: { warmupSec: 0, scoreLimit: 6 } });
    // Tick by tick: with nobody to vote, the next match starts the tick after this one ends.
    let ticks = 0;
    while (world.mode.phase !== 'postmatch' && ticks < 240 * 30) { world.step(); ticks++; }
    expect(world.mode.phase, `after ${ticks / 30} s: ${world.mode.scoreA} to ${world.mode.scoreB}`).toBe('postmatch');
    expect(Math.max(world.mode.scoreA, world.mode.scoreB)).toBe(6);
    expect(world.mode.winner).toBe(world.mode.scoreA > world.mode.scoreB ? 1 : 2);
    expect(world.counters.kills).toBeGreaterThanOrEqual(6);
    expect(world.counters.shots).toBeGreaterThan(world.counters.hits);
    expect(world.counters.hits).toBeGreaterThan(10);
    // They missed more than they hit, as a person does, but not everything.
    expect(world.counters.hits / world.counters.shots).toBeLessThan(0.6);
    // Nobody is standing where they started, and nobody has left the map or fallen through it.
    const b = world.map.bounds;
    for (const p of world.roster()) {
      expect(p.pos[0]! >= b.x0 && p.pos[0]! <= b.x1 && p.pos[2]! >= b.z0 && p.pos[2]! <= b.z1 && p.pos[1]! >= b.y0, `${p.name} at ${p.pos.join(',')}`).toBe(true);
      if (p.alive) expect(world.map.physics.groundHeightAt(p.pos[0]!, p.pos[2]!, p.pos[1]! + 1, 3), `${p.name} at ${p.pos.join(',')}`).not.toBeNull();
    }
    expect(world.counters.exceptions).toBe(0);
    const stats = world.tickStats();
    expect(stats.meanMs).toBeLessThan(10);
  });

  it('sends bots to the objective: a bomb is planted and a flag is run', async () => {
    const demo = await make({ modeId: 'demolish', bots: 6, maxPlayers: 6 });
    const bomb = (demo.mode as unknown as { bomb: { state: string } }).bomb;
    let planted = false, rounds = 0;
    for (let t = 0; t < 400 * 30 && !planted && rounds < 6; t++) { demo.step(); planted = bomb.state === 'planted'; rounds = demo.mode.scoreA + demo.mode.scoreB; }
    // Rounds are being decided, and in one of them the bomb went down.
    expect(planted || rounds >= 6, `planted ${planted}, ${rounds} rounds`).toBe(true);
    expect(planted).toBe(true);
    expect(demo.counters.exceptions).toBe(0);

    const ctf = await make({ mapId: 'spindle', modeId: 'ctf', bots: 6, maxPlayers: 6 });
    let taken = false;
    for (let t = 0; t < 240 * 30 && !taken; t++) { ctf.step(); taken = ctf.roster().some(p => ctf.mode.isCarrier(p.slot)) || ctf.mode.scoreA + ctf.mode.scoreB > 0; }
    expect(taken).toBe(true);
    expect(ctf.counters.exceptions).toBe(0);
  });

  it('resolves only equipped melee, blocks cover and replays, and broadcasts misses and the actual kill weapon', async () => {
    const world = await make();
    const a = stock(world, 'ONE'), b = stock(world, 'TWO');
    steps(world, SPAWN_SHIELD_SEC + 0.6);
    const pa = a.player, pb = b.player;
    pa.pos = [-16, 0, -36];
    pb.pos = [-16, 0, -34.6];
    steps(world, 0.4);
    const equip = (seq: number, weaponId: 'fists' | 'knife' | 'smg'): void => a.send2({
      op: C2S_INPUT, seq, tick: world.tick, pos: [-16, 0, -36], vel: [0, 0, 0], yaw: Math.PI, pitch: 0,
      flags: PVP_PLAYER_FLAG.blocking, buttons: PVP_BUTTON.melee, moveX: 0, moveZ: 0, weaponId,
    });
    const swing = (seq: number, weaponId: 'fists' | 'knife' | 'smg', kind: 'light' | 'heavy' | 'kick'): void =>
      a.send2({ op: C2S_MELEE, seq, tick: world.tick, weaponId, kind, origin: [99, 99, 99], dir: [0, 0, 1] });
    equip(1, 'smg');
    swing(1, 'knife', 'heavy');
    swing(2, 'smg', 'heavy');
    expect(pa.meleeSeq).toBe(0);
    equip(2, 'fists');
    const wall = world.map.physics.addStaticBox(-16, 1, -35.3, 1, 1.1, 0.1);
    world.map.physics.flushQueries();
    steps(world, 0.2);
    swing(3, 'fists', 'light');
    steps(world, 0.2);
    const record = a.of(S2C_SNAPSHOT).at(-1)!.players.find(x => x.slot === pa.slot)!;
    expect(record).toMatchObject({ weaponId: 'fists', meleeKind: 'light', meleeSeq: 1 });
    expect(record.flags & PVP_PLAYER_FLAG.blocking).toBe(0);
    expect(pb.hp).toBe(150);
    world.map.physics.world.removeCollider(wall, false);
    world.map.physics.flushQueries();
    steps(world, 0.25);
    swing(3, 'fists', 'light');
    expect(pb.hp).toBe(150);
    swing(4, 'fists', 'light');
    expect(pb.hp).toBe(110);
    equip(3, 'smg');
    swing(5, 'smg', 'kick');
    expect(pb.hp).toBe(110);
    steps(world, 0.25);
    swing(6, 'smg', 'kick');
    expect(pb.hp).toBe(65);
    expect(a.of(S2C_HIT_CONFIRM).at(-1)).toMatchObject({ source: 'kick', seq: 6 });
    steps(world, 0.6);
    equip(4, 'knife');
    swing(7, 'knife', 'heavy');
    expect(a.of(S2C_HIT_CONFIRM)).toHaveLength(3);
    const kill = b.of(S2C_KILL_FEED).at(-1)!.kill;
    expect(kill).toMatchObject({ source: 'knife', killer: pa.slot, victim: pb.slot });
    expect(kill.flags & PVP_KILL_FLAG.melee).toBeTruthy();
    expect(kill.flags & PVP_KILL_FLAG.sever).toBe(0);
  });

  it('judges a shotgun by its pellets, a guard by its meter and a grenade by its fuse', async () => {
    const world = await make();
    const a = stock(world, 'ONE'), b = stock(world, 'TWO');
    steps(world, SPAWN_SHIELD_SEC + 0.6);
    const pa = a.player, pb = b.player;
    expect([pa.loadout.shotgun, pa.loadout.shotgunMods]).toEqual(['shotgun', []]);
    const face = (metres: number): void => { pa.pos = [-16, 0, -36]; pb.pos = [-16, 0, -36 + metres]; pb.yaw = 0; steps(world, 0.5); };
    face(9);
    const eye: [number, number, number] = [-16, 1.3, -36];
    // One shell at 9 m: six pellets in a cone, some of them on the body, each worth less than it is point blank.
    a.send2({ op: C2S_FIRE, seq: 1, tick: world.tick, weaponId: 'shotgun', origin: eye, dir: [0, 0, 1], pelletSeed: 99, alt: false, charge: 0 });
    const first = a.of(S2C_HIT_CONFIRM).at(-1)!;
    expect(first).toMatchObject({ seq: 1, victim: pb.slot, source: 'shotgun' });
    const pellet = 26 * (1 - 0.7 * (3 / 16));
    expect(first.damage).toBeGreaterThanOrEqual(Math.floor(pellet));
    expect(first.damage).toBeLessThanOrEqual(Math.ceil(6 * pellet * 1.4));
    expect(first.flags & PVP_HIT_FLAG.kill).toBe(0);
    expect(pb.hp).toBeCloseTo(150 - first.damage, 0);
    expect(pa.ammo.get('shotgun')!.mag).toBe(5);
    // The pattern is the seed's: the same seed from the same place does the same damage.
    steps(world, 1);
    pb.hp = 150;
    a.send2({ op: C2S_FIRE, seq: 7, tick: world.tick, weaponId: 'shotgun', origin: eye, dir: [0, 0, 1], pelletSeed: 99, alt: false, charge: 0 });
    expect(a.of(S2C_HIT_CONFIRM).at(-1)).toMatchObject({ seq: 7, damage: first.damage, zone: first.zone });
    expect(pa.ammo.get('shotgun')!.mag).toBe(4);
    // Too soon after: the pump has not cycled. Nothing leaves the gun.
    a.send2({ op: C2S_FIRE, seq: 2, tick: world.tick, weaponId: 'shotgun', origin: eye, dir: [0, 0, 1], pelletSeed: 99, alt: false, charge: 0 });
    expect(pa.ammo.get('shotgun')!.mag).toBe(4);
    // A gun they do not have.
    a.send2({ op: C2S_FIRE, seq: 3, tick: world.tick, weaponId: 'lance', origin: eye, dir: [0, 0, 1], pelletSeed: 0, alt: false, charge: 0 });
    expect(a.of(S2C_HIT_CONFIRM)).toHaveLength(2);

    // B raises the katana, facing A (yaw 0 looks down -z, where A stands): rifle rounds are stopped, and the guard wears down.
    face(5);
    pb.hp = 150;
    b.send2({ op: C2S_INPUT, seq: 1, tick: world.tick, pos: [-16, 0, -31], vel: [0, 0, 0], yaw: 0, pitch: 0,
      flags: 0, buttons: 0, moveX: 0, moveZ: 0, weaponId: 'sword' });
    b.send2({ op: C2S_MELEE, seq: 1, tick: world.tick, weaponId: 'sword', kind: 'block_on', origin: [0, 0, 0], dir: [0, 0, -1] });
    expect(pb.blocking).toBe(true);
    const guard = pb.guard;
    a.send2({ op: C2S_FIRE, seq: 4, tick: world.tick, weaponId: 'smg', origin: eye, dir: [0, 0, 1], pelletSeed: 0, alt: false, charge: 0 });
    expect(pb.hp).toBe(150);
    expect(pb.guard).toBeLessThan(guard);
    // The guard cannot be held for ever: 2.5 s and it breaks.
    steps(world, 2.6);
    expect(pb.blocking).toBe(false);
    a.send2({ op: C2S_FIRE, seq: 5, tick: world.tick, weaponId: 'smg', origin: eye, dir: [0, 0, 1], pelletSeed: 0, alt: false, charge: 0 });
    expect(pb.hp).toBe(150 - 19);

    // A grenade at B's feet: three seconds, then the blast.
    pb.hp = 150;
    expect(pa.grenades).toBe(2);
    a.send2({ op: C2S_GADGET, seq: 6, tick: world.tick, kind: 'grenade', origin: eye, dir: [0, -0.4, 1], charge: 0 });
    expect(pa.grenades).toBe(1);
    steps(world, 2.5);
    expect(pb.hp).toBe(150);
    steps(world, 1);
    expect(pb.hp).toBeLessThan(150);
    expect(b.of(S2C_DAMAGE_TAKEN).at(-1)).toMatchObject({ source: 'grenade', attacker: pa.slot });
    expect(world.counters.exceptions).toBe(0);
  });

  it('shields a player for 2.5 s after they spawn, and drops the shield the moment they fire', async () => {
    const world = await make();
    const a = stock(world, 'ONE'), b = stock(world, 'TWO');
    steps(world, 0.2);
    const pa = a.player, pb = b.player;
    expect(pa.alive && pb.alive).toBe(true);
    pa.pos = [-16, 0, -36]; pb.pos = [-16, 0, -31];
    steps(world, 0.4);
    expect(a.of(S2C_SNAPSHOT).at(-1)!.players.every(p => (p.flags & PVP_PLAYER_FLAG.spawnShield) !== 0)).toBe(true);
    const eye: [number, number, number] = [-16, 1.3, -36];
    // A fires on the shielded B: no damage. But A fired, so A's own shield is gone at once.
    a.send2({ op: C2S_FIRE, seq: 1, tick: world.tick, weaponId: 'smg', origin: eye, dir: [0, 0, 1], pelletSeed: 0, alt: false, charge: 0 });
    expect(pb.hp).toBe(150);
    expect(a.of(S2C_HIT_CONFIRM)).toHaveLength(0);
    expect(pa.spawnShieldUntilMs).toBe(0);
    expect(pb.spawnShieldUntilMs).toBeGreaterThan(world.timeMs);
    // B shoots back a moment later and hits: A has no shield.
    steps(world, 0.2);
    b.send2({ op: C2S_FIRE, seq: 1, tick: world.tick, weaponId: 'smg', origin: [-16, 1.3, -31], dir: [0, 0, -1], pelletSeed: 0, alt: false, charge: 0 });
    expect(pa.hp).toBe(150 - 19);
    // 2.5 s after the spawn B's is down too.
    // B fired, so B's shield went the moment they did: A's next round lands.
    expect(pb.spawnShieldUntilMs).toBe(0);
    steps(world, 0.3);
    a.send2({ op: C2S_FIRE, seq: 2, tick: world.tick, weaponId: 'smg', origin: eye, dir: [0, 0, 1], pelletSeed: 0, alt: false, charge: 0 });
    expect(pb.hp).toBe(150 - 19);
    // Health comes back five seconds after the last hit.
    steps(world, 4.5);
    expect(pb.hp).toBe(150 - 19);
    steps(world, 1.5);
    expect(pb.hp).toBe(150);
  });

  it('brings a player back after the death cam, with the loadout they asked for', async () => {
    const world = await make();
    const a = new Wire(world, 'ONE'), b = new Wire(world, 'TWO');
    steps(world, SPAWN_SHIELD_SEC + 0.5);
    const pa = a.player, pb = b.player;
    b.send2({ op: C2S_LOADOUT_SET, preset: 2, loadout: PVP_PRESETS[2] });
    // Alive: it waits for the next spawn.
    expect(pb.loadout.rifle).toBe('smg');
    expect(pb.nextLoadout!.rifle).toBe('harrow');
    world.hurt(pb, 9999, { attacker: pa.slot, source: 'sword', zone: 'torso', armorPiercing: true, point: pb.pos, dir: [0, 0, 1], melee: true });
    expect(pb.alive).toBe(false);
    expect(b.of(S2C_DEATH_CAM)[0]!.info.respawnMs).toBe(3000);
    expect(a.of(S2C_KILL_FEED)[0]!.kill.flags & PVP_KILL_FLAG.melee).toBeTruthy();
    steps(world, 2.9);
    expect(pb.alive).toBe(false);
    steps(world, 0.2);
    expect(pb.alive).toBe(true);
    expect(pb.loadout.rifle).toBe('harrow');
    expect(pb.nextLoadout).toBeNull();
    // The Harrow with its extended magazine, as the mods say.
    expect(pb.ammo.get('harrow')!.mag).toBe(world.statsFor(pb, 'harrow')!.magSize);
    expect(world.statsFor(pb, 'harrow')!.armorPiercing).toBe(true);
    expect([pb.hp, pb.grenades, pb.stimCharges]).toEqual([150, 2, 1]);
    expect(pb.deaths).toBe(1);
    expect(pa.kills).toBe(1);
    expect(world.statsFor(pb, 'smg')).toBeNull();
  });

  it('votes on the next map for 15 s after a match, then loads the winner', async () => {
    const world = await make({ modeOptions: { warmupSec: 0, scoreLimit: 1 }, mapRotation: [{ mapId: 'sandglass', modeId: 'tdm' }, { mapId: 'abattoir', modeId: 'koth' }, { mapId: 'killhouse', modeId: 'ffa' }] });
    const a = new Wire(world, 'ONE'), b = new Wire(world, 'TWO'), c = new Wire(world, 'THREE');
    steps(world, SPAWN_SHIELD_SEC + 0.5);
    world.hurt(b.player, 9999, { attacker: a.slot, source: 'smg', zone: 'head', armorPiercing: false, point: b.player.pos, dir: [0, 0, 1] });
    steps(world, 0.1);
    expect(world.mode.phase).toBe('postmatch');
    expect(a.of(S2C_MATCH_STATE).at(-1)).toMatchObject({ phase: 'postmatch', winner: 1, scoreA: 1 });
    const vote = a.of(S2C_VOTE_STATE).at(-1)!;
    expect(vote.open).toBe(true);
    expect(vote.timeLeftMs).toBe(15_000);
    // Three cards: the rotation's next two, and one more.
    expect(vote.options.map(o => [o.mapId, o.mode])).toEqual([['abattoir', 'koth'], ['killhouse', 'ffa'], ['sandglass', 'tdm']]);
    a.send2({ op: C2S_VOTE, vote: vote.vote, choice: 1 });
    b.send2({ op: C2S_VOTE, vote: vote.vote, choice: 1 });
    c.send2({ op: C2S_VOTE, vote: vote.vote, choice: 0 });
    // A changed mind moves the vote; a vote for a card that is not there, or in another vote, counts for nothing.
    c.send2({ op: C2S_VOTE, vote: vote.vote, choice: 2 });
    c.send2({ op: C2S_VOTE, vote: vote.vote, choice: 7 });
    c.send2({ op: C2S_VOTE, vote: vote.vote + 1, choice: 0 });
    expect(a.of(S2C_VOTE_STATE).at(-1)!.options.map(o => o.votes)).toEqual([0, 2, 1]);
    // Nobody can be hurt after the match.
    expect(world.hurt(a.player, 50, { attacker: c.slot, source: 'smg', zone: 'torso', armorPiercing: false, point: [0, 0, 0], dir: [0, 0, 1] })).toBe(false);
    steps(world, 14.5);
    expect(world.config.mapId).toBe('sandglass');
    steps(world, 0.6);
    await world.settled();
    expect(a.of(S2C_VOTE_STATE).at(-1)).toMatchObject({ open: false });
    expect([world.config.mapId, world.config.modeId]).toEqual(['killhouse', 'ffa']);
    expect(world.map.mapId).toBe('killhouse');
    expect(world.mode.id).toBe('ffa');
    expect(a.of(S2C_MATCH_STATE).at(-1)).toMatchObject({ mapId: 'killhouse', mode: 'ffa', scoreA: 0 });
    // Free-for-all: nobody is on a team, and the scores are wiped.
    expect(world.roster().map(p => p.team)).toEqual([0, 0, 0]);
    expect(world.roster().map(p => p.kills)).toEqual([0, 0, 0]);
    steps(world, 2);
    expect(world.roster().every(p => p.alive)).toBe(true);
    const spawns = PVP_MAP_LAYOUTS.killhouse!.spawnsFfa;
    for (const p of world.roster()) expect(spawns.some(s => Math.hypot(s.pos[0] - p.pos[0]!, s.pos[2] - p.pos[2]!) < 0.01)).toBe(true);
    expect(world.counters.exceptions).toBe(0);
  });

  it('goes on to the next map by itself when nobody votes, and when nobody is there', async () => {
    const world = await make({ modeOptions: { warmupSec: 0, timeLimitSec: 10 }, mapRotation: [{ mapId: 'sandglass', modeId: 'tdm' }, { mapId: 'abattoir', modeId: 'tdm' }], bots: 2, maxPlayers: 4 });
    steps(world, 12);
    await world.settled();
    // The clock ran out, there was nobody to wait for: straight on to the next in the rotation.
    expect(world.config.mapId).toBe('abattoir');
    expect(world.mode.phase === 'warmup' || world.mode.phase === 'live').toBe(true);
    steps(world, 12);
    await world.settled();
    expect(world.config.mapId).toBe('sandglass');
    expect(world.botCount).toBe(2);
  });

  it('runs an admin\'s commands, from the console and from chat', async () => {
    const world = await make({ adminPassword: 'boss' });
    const a = new Wire(world, 'ONE'), b = new Wire(world, 'TWO');
    steps(world, 0.2);
    expect((await runAdminCommand(world, 'status')).message).toMatch(/tdm on sandglass, 2\/16/);
    expect((await runAdminCommand(world, '/bots 6')).ok).toBe(true);
    expect(world.botCount).toBe(4);
    expect((await runAdminCommand(world, 'bots 0')).ok).toBe(true);
    expect(world.botCount).toBe(0);
    expect(await runAdminCommand(world, 'map atlantis')).toMatchObject({ ok: false });
    expect(await runAdminCommand(world, 'mode 5cp')).toMatchObject({ ok: true });
    expect(world.mode.id).toBe('cp5');
    expect((await runAdminCommand(world, 'map abattoir koth')).ok).toBe(true);
    expect([world.map.mapId, world.mode.id]).toEqual(['abattoir', 'koth']);
    expect((await runAdminCommand(world, 'instagib on')).ok).toBe(true);
    expect(world.has('instagib')).toBe(true);
    expect((await runAdminCommand(world, 'say Stand by.')).ok).toBe(true);
    expect(a.of(S2C_CHAT).at(-1)).toMatchObject({ from: PVP_NO_SLOT, text: 'Stand by.' });
    // From chat: not without logging in.
    const said = (w: Wire): string => w.of(S2C_CHAT).at(-1)!.text;
    b.send2({ op: 13, channel: 'all', text: '/kick ONE' });
    await sleep(5);
    expect(said(b)).toMatch(/needs an admin/);
    b.send2({ op: 13, channel: 'all', text: '/login wrong' });
    expect(said(b)).toBe('Wrong password.');
    b.send2({ op: 13, channel: 'all', text: '/login boss' });
    expect(b.player.admin).toBe(true);
    // The password never reached the room.
    expect(a.of(S2C_CHAT).some(c => /boss|login/.test(c.text))).toBe(false);
    b.send2({ op: 13, channel: 'all', text: '/kick ONE' });
    await sleep(5);
    expect(world.everyone().map(p => p.name)).toEqual(['TWO']);
    expect(a.of(S2C_ERROR).at(-1)).toMatchObject({ code: 'kicked' });
    expect(a.closed).not.toBeNull();
    // Ordinary chat goes to the room.
    const c = new Wire(world, 'THREE');
    c.send2({ op: 13, channel: 'all', text: 'hello' });
    expect(b.of(S2C_CHAT).at(-1)).toMatchObject({ from: c.slot, text: 'hello' });
    // Four lines in five seconds is the most anyone may say: B has said theirs.
    b.send2({ op: 13, channel: 'all', text: 'one more' });
    expect(c.of(S2C_CHAT).some(m => m.text === 'one more')).toBe(false);
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
    expect(sameSecret('', '')).toBe(false);
    expect(createAdminHandler(() => world, 'x')({ url: '/info' } as never, {} as never)).toBe(false);
  });

  it('plays Instagib with one gun that kills in one hit and never runs dry', async () => {
    const world = await make({ mutators: ['instagib'] });
    const a = new Wire(world, 'ONE'), b = new Wire(world, 'TWO');
    steps(world, SPAWN_SHIELD_SEC + 0.6);
    const pa = a.player, pb = b.player;
    expect(pa.carried.map(c => c.weapon)).toEqual(['lance']);
    expect(world.pickups.pads.every(p => p.state === 'gone')).toBe(true);
    pa.pos = [-16, 0, -36]; pb.pos = [-18, 0, -18];
    steps(world, 0.5);
    const to = [-2, 0, 18], len = Math.hypot(2, 18);
    for (let i = 0; i < 6; i++) {
      a.send2({ op: C2S_FIRE, seq: i + 1, tick: world.tick, weaponId: 'lance', origin: [-16, 1.1, -36], dir: [to[0]! / len, 0, to[2]! / len], pelletSeed: 0, alt: false, charge: 0 });
      steps(world, 0.5);
    }
    // More shots than a Lance holds, and the first of them killed.
    expect(pa.kills).toBeGreaterThanOrEqual(1);
    expect(a.of(S2C_HIT_CONFIRM)[0]!.flags & PVP_HIT_FLAG.kill).toBeTruthy();
    expect(pa.carried[0]!.mag).toBe(PVP_WEAPON_STATS.lance.magSize);
  });

  it('drives a tank from the wire on a vehicle map, and keeps a snapshot inside its budget', async () => {
    const world = await make({ mapId: 'frontline', modeId: 'conquest', maxPlayers: 32 });
    const a = new Wire(world, 'ONE');
    steps(world, 0.3);
    const pa = a.player;
    expect(world.getServerInfo().vehiclesEnabled).toBe(true);
    // Combined arms: 25 armor at spawn.
    expect(pa.armor).toBe(25);
    const pad = world.vehicles.pads.findIndex(p => p.id === 'a_aegis');
    const tank = world.vehicles.vehicles[pad]!;
    pa.pos = [tank.pos[0] + 2, tank.pos[1], tank.pos[2]];
    a.send2({ op: C2S_VEHICLE_REQ, action: 'enter', vehicle: tank.id, seat: 0 });
    expect(pa.vehicleSlot).toBe(tank.id);
    expect(a.of(70).at(-1)).toMatchObject({ event: 'enter', vehicle: tank.id, kind: 'aegis', slot: pa.slot });
    const from = [...tank.pos];
    for (let i = 0; i < 90; i++) {
      a.send2({ op: C2S_INPUT, seq: i + 1, tick: world.tick, buttons: 0, moveX: 0, moveZ: 1, pos: [0, 0, 0], vel: [0, 0, 0], yaw: tank.yaw, pitch: 0, flags: 0, weaponId: null });
      world.step();
    }
    expect(Math.hypot(tank.pos[0] - from[0]!, tank.pos[2] - from[2]!)).toBeGreaterThan(10);
    // The driver is where the tank is, whatever position their client sent.
    expect(pa.pos[0]).toBe(tank.pos[0]);
    const snap = a.of(S2C_SNAPSHOT).at(-1)!;
    expect(snap.players[0]).toMatchObject({ vehicleSlot: tank.id, vehicleSeat: 0 });
    expect(snap.vehicles.length).toBeGreaterThan(0);
    expect(snap.vehicles.length).toBeLessThanOrEqual(SNAPSHOT_VEHICLE_CAP);
    expect(snap.vehicles[0]).toMatchObject({ id: tank.id, kind: 'aegis', team: 1 });
    expect(snapshotBytes(snap.players.length, snap.vehicles.length)).toBeLessThanOrEqual(SNAPSHOT_BUDGET_BYTES);
    // The locked pads stay locked: nobody holds the Fuel Depot.
    const locked = world.vehicles.vehicles[world.vehicles.pads.findIndex(p => p.id === 'a_bastion_fuel')]!;
    a.send2({ op: C2S_VEHICLE_REQ, action: 'exit', vehicle: 0, seat: 0 });
    expect(pa.vehicleSlot).toBe(-1);
    pa.pos = [locked.pos[0] + 2, locked.pos[1], locked.pos[2]];
    a.send2({ op: C2S_VEHICLE_REQ, action: 'enter', vehicle: locked.id, seat: 0 });
    expect(pa.vehicleSlot).toBe(-1);
    expect(world.counters.exceptions).toBe(0);
  });

  it('drops frames it cannot read, and a client that sends nothing but those', async () => {
    const world = await make();
    const a = new Wire(world, 'ONE');
    steps(world, 0.2);
    for (let i = 0; i < 39; i++) world.receive(a.id, new Uint8Array([200, 1, 2, 3]));
    expect(world.counters.badFrames).toBe(39);
    expect(a.closed).toBeNull();
    world.receive(a.id, new Uint8Array([200]));
    expect(a.closed).not.toBeNull();
    expect(a.of(S2C_ERROR).at(-1)).toMatchObject({ code: 'bad_message' });
    expect(world.everyone()).toHaveLength(0);
    // A socket whose first word is not HELLO is shown the door.
    const raw: ClientLink & { sent: Uint8Array[]; closed: boolean } = { id: 5, sent: [], closed: false, send(d) { this.sent.push(d); return true; }, close() { this.closed = true; } };
    world.connect(raw);
    world.receive(raw.id, encodeC2S({ op: 14, seq: 1, clientTime: 0 }));
    expect(raw.closed).toBe(true);
    expect(decodeS2C(raw.sent[0]!)).toMatchObject({ op: S2C_ERROR, code: 'bad_message' });
    expect(world.counters.exceptions).toBe(0);
  });

  it('gives a player who comes back with their token their score again', async () => {
    const world = await make();
    const a = new Wire(world, 'ONE'), b = new Wire(world, 'TWO');
    steps(world, SPAWN_SHIELD_SEC + 0.5);
    world.hurt(b.player, 9999, { attacker: a.slot, source: 'smg', zone: 'torso', armorPiercing: false, point: b.player.pos, dir: [0, 0, 1] });
    expect(a.player.kills).toBe(1);
    const token = a.of(S2C_WELCOME)[0]!.token;
    world.disconnect(a.id);
    expect(world.everyone().map(p => p.name)).toEqual(['TWO']);
    const back: Wire = Object.create(Wire.prototype) as Wire;
    Object.assign(back, { id: Wire.next++, got: [], closed: null, bytes: 0, world });
    world.connect(back);
    back.send2({ op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: 'ONE', build: '', password: '', token });
    expect(back.player.kills).toBe(1);
    expect(back.player.team).toBe(1);
    // A stranger with a made-up token starts from nothing.
    const c = new Wire(world, 'THREE');
    expect(c.player.kills).toBe(0);
  });
});
